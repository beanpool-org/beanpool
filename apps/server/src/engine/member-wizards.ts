/**
 * Member Re-Keying & Offboarding Wizards Engine
 *
 * Implements docs/settings-ia.md §5 items 1 & 4 (Item 9b):
 *
 * (1) Lost Phone / Re-Keying:
 *     - Operator-assisted in-person verification flow
 *     - Immediately invalidates old device public key
 *     - Issues a secure one-time re-enrolment code
 *     - Atomic transfer of every database row keyed by the old pubkey across all consumers
 *     - Preserves balance, trade history, trust badges, node roles, and keeperships
 *     - In-memory ledger reconciliation & conservation asserted
 *     - Comprehensive audit records
 *
 * (2) Offboarding:
 *     - Wizard for departing members holding positive or negative balances
 *     - Positive balance: Donate to Commons Pool OR Gift to another active member
 *     - Two-person rule enforcement: Actor cannot gift departing balance to themselves
 *     - Negative balance: Formal write-off against the Commons pool using the existing prune path,
 *       with upfront calculation of community cost
 *     - Status set to pruned, conservation asserted
 */

import crypto from 'node:crypto';
import { db, deletePlainRows, writeTombstone } from '../db/db.js';
import { dropWebPushSubscriptionsOf } from './web-push-subscriptions.js';
import { getNodeRole, assertPlainTablesWritable } from '../config/node-role.js';
import {
    conservingTransaction,
    moveToCommons,
    transfer,
    getMember,
    adminPruneUser,
    assertMayPrune,
    isSoleOwner,
    heldPrivilegedRole,
    isOwnerLevelActor,
    broadcast,
    getBalance,
    getCommonsBalanceExact,
    reconcileLedgerFromDb,
    countOpenTrades,
    dispatchPushNotification,
    removalInGraceOf,
    COMMUNITY_DECISION_ACTOR,
    REMOVAL_IS_THE_VOTE_CODE,
    // Through state-engine, which imports group-keys: importing it from here starts group-keys before group-thread, which
    // reads one of its words as it loads.
    markGroupEpochsStaleFor,
} from '../state-engine.js';
import { getProfileSwitches } from '../config/node-profile.js';
import { personAccountSql } from '@beanpool/core';
import { announceDecisionUpdated, closeRemovalSettledEarly } from '../decisions-engine.js';
import { ledger } from './ledger.js';
import { isMemberKeySpelling } from './member-key.js';
import { logger, sanitizeMessage } from '../logger.js';
import { revokeAllMemberSessions, purgeMemberSessions } from '../admin-key-auth.js';
import { noteTakeoverInputsChanged } from '../services/takeover-signal.js';
import { movePlaceWatches } from './place-watches.js';
import { deleteAllShares, moveKeeperCopiesToNewKey } from './recovery-shares.js';
import { communityCopyStatus, deleteCommunityCopy, type CommunityCopyStatus } from './community-copy.js';
import { moveKnocks } from './knocks.js';
import { moveKeptNotices } from './kept-notices.js';
import { moveBlocks } from './member-blocks.js';
import { moveBlockNotice } from './blocked-by-count.js';
import { moveMemberKeyRows } from './key-move.js';
import { roleKeyReplacedAlert, accountMovedAlert, noteListedRoleStatus } from './node-roles.js';
import { escapeLike } from '@beanpool/engine';

// ===================== TYPES =====================

export interface RekeyRequestRow {
    id: number;
    code: string;
    old_pubkey: string;
    new_pubkey: string | null;
    operator_pubkey: string;
    status: 'pending' | 'completed' | 'cancelled' | 'expired';
    created_at: string;
    expires_at: string;
    completed_at: string | null;
    /** The member's status before the code suspended them (cancelRekeyCode); null on a code made before it was kept. */
    prior_status?: string | null;
    /** 'rekey' (a new key), or 'bring_back' (engine/bring-back.ts: the same key, from the member's community copy). */
    kind?: 'rekey' | 'bring_back';
}

export interface RekeyAuditLogRow {
    id: number;
    old_pubkey: string;
    new_pubkey: string;
    reenrollment_code: string;
    operator_pubkey: string;
    performed_at: string;
    completed_at: string | null;
    details: string | null;
}

export interface InvalidatedKeyRow {
    public_key: string;
    reason: string;
    invalidated_at: string;
    rekeyed_to: string | null;
}

export interface OffboardPreview {
    member: {
        publicKey: string;
        callsign: string;
        status: string;
        joinedAt: string;
    };
    /** Whole hundredths, as every money figure here (`*_c`). */
    balance_c: number;
    commonsBalance_c: number;
    costToCommunity_c: number;
    projectedCommonsBalance_c: number;
    pendingEscrowsCount: number;
    isSoleOwner: boolean;
    activeMembers: Array<{
        publicKey: string;
        callsign: string;
    }>;
    /**
     * Where the community votes, the removal this offboarding settles (removalToSettle): one it voted for, or one an owner
     * decided because too few could vote (`decidedByOwner`, removal by vote S6). Null where votes are off.
     */
    settlesRemoval: { decisionId: string; gracePeriodEndsAt: string | null; decidedByOwner: boolean } | null;
}

export interface OffboardOptions {
    resolution: 'donate_to_commons' | 'gift_to_member' | 'write_off_commons' | 'prune_zero_balance';
    giftRecipientPubkey?: string;
}

export const REKEY_CODE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/** A key whose ask on this code the admins declined (completeRekey). */
export const REKEY_DECLINED_PHONE = 'That phone was declined for this code, so it can’t be bound with it. Make a new code with the member there.';
/** issueRekeyCode's refusal of a code on the operator's own key (only an owner re-keys an owner or admin: assertMayRekey). */
export const REKEY_OWN_KEY = 'You can’t make a re-key code for your own account: it would end your session, and nobody would be left to confirm your new phone. To move to a new phone while you still have this one, restore your 12 words on it (Settings shows them). If your key is lost or exposed, ask another owner to make the code.';

/** completeRekey's refusal for an account deleted or removed after its code was issued. */
export const REKEY_ACCOUNT_GONE = 'This account was deleted or removed from this community, so it can’t be moved to a new key.';

// ===================== KEY INVALIDATION HELPERS =====================

/**
 * Checks if a public key has been explicitly invalidated (e.g. lost phone, re-keyed).
 */
export function isKeyInvalidated(publicKey: string): boolean {
    if (!publicKey) return false;
    try {
        const row = db.prepare('SELECT 1 FROM invalidated_keys WHERE public_key = ?').get(publicKey);
        return !!row;
    } catch {
        return false;
    }
}

/**
 * Retrieves the invalidation details for a given public key if invalidated.
 */
export function getInvalidatedKeyInfo(publicKey: string): InvalidatedKeyRow | null {
    if (!publicKey) return null;
    try {
        return (db.prepare('SELECT * FROM invalidated_keys WHERE public_key = ?').get(publicKey) as InvalidatedKeyRow) || null;
    } catch {
        return null;
    }
}

// ===================== RE-KEYING FLOW =====================

/**
 * Generates an 8-character human-friendly one-time re-enrolment code (e.g. RK-A1B2-C3D4).
 */
export function generateRekeyCode(): string {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    return `RK-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

/**
 * Step 1 of Re-keying: Operator initiates re-keying for a verified member.
 * - Invalidates old key in `invalidated_keys` immediately
 * - Suspends member account to prevent old device actions
 * - Issues a secure one-time re-enrolment code
 * - Revokes any active admin sessions for the old key
 */
const MISSPELT_ROW_ERROR = 'This row’s key isn’t written the way this community keeps keys, so it isn’t the member whose key it is. Remove it in People instead.';

/**
 * The wizards below lower-case the key an operator names, so a member's key in capitals still finds that member. Not
 * when that exact spelling has a row of its own: a row a door stored under another spelling before the one-spelling
 * rule (engine/member-key.ts reportMisspeltMemberKeys), which is not the member whose key it is. Lower-cased, it would
 * re-key or offboard that member instead. Such a row is removed (People → Remove), which takes its exact key. Bring back's
 * code asks it too (engine/bring-back.ts issueBringBackCode).
 */
export function assertNotMisspeltRow(key: string | null | undefined): void {
    if (!key || isMemberKeySpelling(key)) return;
    if (db.prepare('SELECT 1 FROM members WHERE public_key = ?').get(key)) throw new Error(MISSPELT_ROW_ERROR);
}

/** A key as a log line names it: its first 10 characters. Anything else (`owner:password`) as it is. */
function shortKey(key: string): string {
    return /^[0-9a-f]{64}$/i.test(key) ? `${key.slice(0, 10)}...` : key;
}

/**
 * A re-key moves the member's node role to the new key, and only an owner may change an owner's or admin's role
 * (node-roles): an owner's or admin's re-key (a role held aside while suspended counts) by anyone but an owner, the
 * password or the member themselves is refused, 403, before any write. Both steps ask it: a code an owner issued is
 * no licence for an admin to bind the new key. An admin re-keying a member or a moderator is untouched. A bring-back
 * (engine/bring-back.ts) is held to the same rule, and its refusal says bring back (`flow`), as its window does.
 */
export function assertMayRekey(cleanOld: string, cleanOperator: string, flow: 'rekey' | 'bring_back' = 'rekey'): void {
    if (!heldPrivilegedRole(cleanOld) || cleanOperator === cleanOld || isOwnerLevelActor(cleanOperator)) return;
    const err: any = new Error(flow === 'bring_back' ? 'Only an owner can bring back an owner or admin' : 'Only an owner can re-key an owner or admin');
    err.status = 403;
    throw err;
}

export function issueRekeyCode(
    oldPublicKey: string,
    operatorPubkey: string,
    opts?: { ttlMs?: number }
): { code: string; oldPubkey: string; callsign: string; expiresAt: string } {
    assertPlainTablesWritable();
    assertNotMisspeltRow(oldPublicKey);
    const cleanOld = oldPublicKey ? oldPublicKey.trim().toLowerCase() : '';
    const cleanOperator = operatorPubkey ? operatorPubkey.trim().toLowerCase() : 'owner:password';
    const member = getMember(cleanOld);
    if (!member) {
        throw new Error('Member not found');
    }
    if (member.status === 'pruned') {
        throw new Error('Cannot re-key a pruned member');
    }
    assertMayRekey(cleanOld, cleanOperator);
    // Never a code on the operator's own key. Since #1768 a phone's ask binds nothing: an operator who may binds the number
    // it shows. The code ends this operator's sessions and suspends them, so nobody would be left to bind it, and their
    // account would be held until it expired (24 h). A phone they still have moves by restoring its 12 words on the new
    // one; a lost or exposed key is re-keyed by another owner (assertMayRekey; REKEY_OWN_KEY says the same).
    if (cleanOperator === cleanOld) throw refusal(409, REKEY_OWN_KEY);
    if (isKeyInvalidated(cleanOld)) {
        const info = getInvalidatedKeyInfo(cleanOld);
        if (info?.rekeyed_to) {
            throw new Error(`This key was already re-keyed to ${info.rekeyed_to}`);
        }
    }

    const ttl = opts?.ttlMs || REKEY_CODE_TTL_MS;
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + ttl).toISOString();
    const code = generateRekeyCode();

    // Atomic issuance & invalidation
    db.transaction(() => {
        // The status a cancel puts back (cancelRekeyCode). A code made while an earlier one still holds the member
        // suspended (pending, or expired with its key still 'rekey_pending') keeps that earlier code's: the 'suspended'
        // the earlier code wrote is not the member's own.
        const stillHeld = getInvalidatedKeyInfo(cleanOld)?.reason === 'rekey_pending';
        const earlier = stillHeld
            ? (db.prepare(`
                SELECT prior_status FROM rekey_requests WHERE old_pubkey = ? AND status IN ('pending', 'expired') AND kind = 'rekey'
                ORDER BY created_at DESC, id DESC LIMIT 1
            `).get(cleanOld) as { prior_status: string | null } | undefined)
            : undefined;
        const priorStatus = earlier ? earlier.prior_status : (member.status || 'active');

        // Cancel any existing pending requests for this member
        db.prepare("UPDATE rekey_requests SET status = 'cancelled' WHERE old_pubkey = ? AND status = 'pending'").run(cleanOld);

        // Record in invalidated_keys
        db.prepare(`
            INSERT INTO invalidated_keys (public_key, reason, invalidated_at)
            VALUES (?, 'rekey_pending', ?)
            ON CONFLICT(public_key) DO UPDATE SET reason = 'rekey_pending', invalidated_at = excluded.invalidated_at
        `).run(cleanOld, nowIso);
        // The held key leaves each of their groups' chat roster (group-keys.ts groupKeyRoster reads isNodeMember): the
        // chat's epoch goes stale and the roster goes to the guests' homes, as at any roster change. A key an earlier
        // code still holds is out already: nothing changes.
        if (!stillHeld) markGroupEpochsStaleFor(cleanOld);

        // Suspend member row so assertMemberActive rejects operations from old device. A member already
        // suspended by an admin or the community (status 'disabled') stays 'disabled': the invalidated key
        // already stops the old device, and overwriting it would let a rekey end the suspension.
        const wasActive = (db.prepare('SELECT status FROM members WHERE public_key = ?').get(cleanOld) as { status: string | null } | undefined)?.status === 'active';
        db.prepare("UPDATE members SET status = 'suspended', updated_at = ? WHERE public_key = ? AND status != 'disabled'").run(nowIso, cleanOld);
        // Out of 'active': a role holder's listed role goes while the code holds them (listNodeRoles), so the next members
        // delta carries the card. Not from an earlier code's hold, which took it already.
        if (wasActive) noteListedRoleStatus(cleanOld);

        // Insert new pending rekey request
        db.prepare(`
            INSERT INTO rekey_requests (code, old_pubkey, operator_pubkey, status, created_at, expires_at, prior_status)
            VALUES (?, ?, ?, 'pending', ?, ?, ?)
        `).run(code, cleanOld, cleanOperator, nowIso, expiresAtIso, priorStatus);

        // Write system log: that a code was made, for whom and when, never the code (FABLE-sec-errors M1). It binds any
        // new key to this member for a day; the operator who made it has it in the answer, and a log is read by other
        // admins, a standby's replication token and whoever holds the host's Docker log or a copy of the database. In
        // this transaction, so the record lands with the code; through the sanitizer, as every logger line is.
        db.prepare(`
            INSERT INTO system_logs (timestamp, level, category, message, metadata)
            VALUES (?, 'INFO', 'AUTH', ?, ?)
        `).run(
            nowIso,
            sanitizeMessage(`Re-enrolment code issued for member ${member.callsign} (${shortKey(cleanOld)}) by operator ${shortKey(cleanOperator)}`),
            // Short key prefixes: the sanitizer blanks a whole 64-hex key. rekey_requests keeps both keys whole.
            sanitizeMessage(JSON.stringify({ member: shortKey(cleanOld), operator: shortKey(cleanOperator), issuedAt: nowIso, expiresAt: expiresAtIso }))
        );
    })();

    // Revoke any web admin sessions for old key
    try {
        revokeAllMemberSessions(cleanOld);
        purgeMemberSessions(cleanOld);
    } catch {
        // Ignored if member is not an admin
    }

    // The old key is suspended, so an owner re-keying drops out of the take-over lock until the new key is bound.
    noteTakeoverInputsChanged('member re-key started');

    broadcast({ type: 'profile_updated', publicKey: cleanOld });
    logger.info('AUTH', `[Rekey] Re-enrolment code issued for ${member.callsign} (${shortKey(cleanOld)}) by ${shortKey(cleanOperator)}, valid until ${expiresAtIso}`);

    // The old phone hears it, while its push tokens are still here (the move deletes them): an admin acting without the
    // member is seen (design DESIGN-rekey-redeem-fable.md §3, Marty's pick 4). The push's words are fixed by its kind;
    // the details kept for the old key name no code, ever.
    try {
        dispatchPushNotification(
            [cleanOld],
            cleanOperator,
            'Your account is being moved to a new phone',
            'An admin started moving your account to a new phone. If you still have this phone and didn’t ask for this, tell an owner now.',
            { screen: 'settings', kind: 'rekey_started' },
            'recovery',
            'account.rekey-started',
        );
    } catch (e) {
        logger.warn('AUTH', `[Rekey] could not tell the old phone: ${(e as Error)?.message || e}`);
    }

    return {
        code,
        oldPubkey: cleanOld,
        callsign: member.callsign,
        expiresAt: expiresAtIso,
    };
}

/**
 * Step 2 of Re-keying: Atomic transfer of all rows keyed by oldPubkey to newPubkey.
 * Enumerates all 32 consumers of members.public_key across the schema.
 */
export function completeRekey(
    oldPublicKey: string,
    newPublicKey: string,
    code: string,
    operatorPubkey: string
): { success: boolean; oldPubkey: string; newPubkey: string; callsign: string; signInCopiesRemoved: number } {
    assertPlainTablesWritable();
    const cleanOld = oldPublicKey.trim().toLowerCase();
    const cleanNew = newPublicKey.trim().toLowerCase();

    if (!/^[0-9a-f]{64}$/.test(cleanNew)) {
        throw new Error('Invalid new public key: must be a 64-character hex string');
    }
    if (cleanNew === cleanOld) {
        throw new Error('New public key must be different from old public key');
    }
    if (isKeyInvalidated(cleanNew)) {
        throw new Error('New public key has been previously invalidated');
    }
    const existingNew = getMember(cleanNew);
    if (existingNew) {
        throw new Error('New public key is already registered to a member');
    }

    const req = db.prepare('SELECT * FROM rekey_requests WHERE code = ? AND old_pubkey = ?').get(code, cleanOld) as RekeyRequestRow | undefined;
    if (!req) {
        throw new Error('Invalid or unrecognised re-enrolment code');
    }
    if (req.status !== 'pending') {
        throw new Error(`Re-enrolment code is no longer active (status: ${req.status})`);
    }
    // A bring-back code gives the member's own key back (engine/bring-back.ts) and never moves the account to another: it
    // is confirmed only by the number on the phone it is released to (bindRekeyByMatch), never by a pasted key.
    if (req.kind === 'bring_back') throw refusal(409, 'A bring-back is confirmed by the number on their new phone, never by a pasted key.');
    // A phone the admins said is not the member's (declineRekeyProposal) is never bound with this code, by its number or
    // by a pasted key: a stale card on a second dashboard or a second admin can't undo a decline, and the declined phone
    // has already let its key go (#1783 review N1).
    if (db.prepare('SELECT 1 FROM rekey_proposals WHERE code = ? AND new_pubkey = ? AND declined_at IS NOT NULL').get(req.code, cleanNew)) {
        throw refusal(409, REKEY_DECLINED_PHONE);
    }
    // The operator as this call names it: the admin route's session, or the issuer the member's own completion reads
    // from the code (routes/community.ts), which is the old key itself when a member re-keyed themselves.
    assertMayRekey(cleanOld, (operatorPubkey || '').trim().toLowerCase());
    // An account deleted by its owner (purgeMemberSelf) or removed (adminPruneUser, by an admin or a community vote)
    // since the code was issued stays that way: issueRekeyCode refuses a pruned member, and this is its other half.
    // Completing used to set the row back to 'active' and hand it to the new key: a deleted account came back emptied
    // ("Deleted Member", no Beans), and a removed one came back with no decision after the removal. The way back from a
    // removal is the community's reinstate_member vote, after which a re-key works as usual. Refused before any write.
    if (getMember(cleanOld)?.status === 'pruned') {
        throw new Error(REKEY_ACCOUNT_GONE);
    }
    if (new Date(req.expires_at).getTime() < Date.now()) {
        db.prepare("UPDATE rekey_requests SET status = 'expired' WHERE id = ?").run(req.id);
        throw new Error('Re-enrolment code has expired; please request a new code from the operator');
    }

    const member = getMember(cleanOld);
    if (!member) {
        throw new Error('Old member record not found');
    }

    // A suspension the code didn't make (a report's from before it was a pause, before or while it waited) stays on the
    // new key. A pause, 'disabled', moves with the key as it is (engine/key-move.ts). The key move
    // makes the new key 'active' unless 'disabled', which is right only for the code's own 'suspended'.
    const keepSuspended = member.status === 'suspended' && !suspendedOnlyByRekeyCode(cleanOld);
    const nowIso = new Date().toISOString();
    /** The members whose block lists the re-key changed (moveBlocks), told after the commit. */
    let blockListsMoved: string[] = [];
    // An owner's or admin's role moves to the new key: the owners hear of it once this commits (sec.keys). Any other
    // account moved is counted for them instead, a line a day (sec.members), never both. Read now.
    const privileged = heldPrivilegedRole(cleanOld);
    const operator = (operatorPubkey || '').trim().toLowerCase();
    const tellOwners = privileged ? roleKeyReplacedAlert(privileged, cleanOld, operator) : accountMovedAlert(operator);
    /** The member's own recovery copies deleted (they hold the replaced seed). */
    let signInCopiesRemoved = 0;
    /** Their community copy deleted (vault rethink VR3), kept in the move's record. */
    let communityCopyRemoved = 0;

    // Atomic execution inside conservingTransaction
    conservingTransaction(() => {
        // 1. Invalidate old key permanently with rekeyed_to link
        db.prepare(`
            INSERT INTO invalidated_keys (public_key, reason, invalidated_at, rekeyed_to)
            VALUES (?, 'rekeyed', ?, ?)
            ON CONFLICT(public_key) DO UPDATE SET
                reason = 'rekeyed',
                invalidated_at = excluded.invalidated_at,
                rekeyed_to = excluded.rekeyed_to
        `).run(cleanOld, nowIso, cleanNew);

        // 2. Enumerate and transfer ALL 32 consumers of members.public_key (engine/key-move.ts, which a standby's copy
        // follows with too), each row but a copy of an event stamped so the standby's next copy carries the move.
        moveMemberKeyRows(cleanOld, cleanNew, nowIso, { keepStamps: false });
        // The member directory (GET /api/members) lists them under the new key now: a card that moved, so a phone's delta
        // read (joined_at or profile_updated_at after its cursor) must carry the row, as a node role's change does
        // (node-roles.ts noteRoleChanged). It didn't: a phone kept only the old key's card until its hourly full read, and a
        // DM with the member, its "key changed" line included, named them by the conversation's id (walk of #3263).
        // Here, never in moveMemberKeyRows: a standby's follow keeps the main server's stamps.
        db.prepare('UPDATE members SET profile_updated_at = ? WHERE public_key = ?').run(nowIso, cleanNew);
        // The new key joins each of their groups' chat roster: stale, and the roster to the guests' homes. Here, never in
        // moveMemberKeyRows, which a standby's follow runs too, and a standby queues nothing (group-guests.ts queueToHome).
        markGroupEpochsStaleFor(cleanNew);
        if (keepSuspended) db.prepare("UPDATE members SET status = 'suspended', updated_at = ? WHERE public_key = ?").run(nowIso, cleanNew);

        // What the main server moves by rules of its own, each stamped so the move replicates.
        // (n2) place watches (G5): the places the member watches are theirs, whatever device holds the key.
        movePlaceWatches(cleanOld, cleanNew);
        // (p) recovery shares. The member's own sign-in copies rebuild the OLD seed (recovery-model: seed = A ⊕ B), so
        // moved to the new key, a sign-in restore would land on the key just replaced: they go, with a tombstone so a
        // standby drops them too, and the member links their sign-in again from the new phone (design
        // DESIGN-rekey-redeem-fable.md §4, Marty's pick 2, 2026-10-11). Nothing is opened, so no seal key is needed.
        // The copies they keep for someone else are that person's, and only renamed to the new key.
        signInCopiesRemoved = deleteAllShares(cleanOld);
        // (p1) The member's community copy (engine/community-copy.ts) holds the replaced seed too: it goes, with a tombstone,
        // and the member turns "Your community's admins" on again from the new phone (Account Protection shows it off).
        // Not a sign-in, so never counted as one: the phone's "Link your sign-in again" is about sign-ins only.
        communityCopyRemoved = deleteCommunityCopy(cleanOld);
        moveKeeperCopiesToNewKey(cleanOld, cleanNew);
        // (p2) Requests to join (G6): a knock the member made before they joined, and the knocks they answered. Left on
        // the invalidated key, the old knock would be back on the members' list and an approval would let that key in
        // as a second member; deleting the account would miss what they wrote. Stamped, so the move replicates
        // (engine/knocks.ts).
        moveKnocks(cleanOld, cleanNew, nowIso);
        // (p3) The moderation notices kept for them (engine/kept-notices.ts): what they have not seen yet is theirs on the
        // new key. Stamped, so the move replicates.
        moveKeptNotices(cleanOld, cleanNew);
        // (p4) Block lists (engine/member-blocks.ts): the member's own list is theirs on the new key, and every member who
        // blocked the old key has the new one blocked, so a re-key never unblocks anyone. Stamped, so the move replicates.
        blockListsMoved = moveBlocks(cleanOld, cleanNew);
        // And the mark that the owners were told several members blocked them, so a re-key brings no second notice.
        moveBlockNotice(cleanOld, cleanNew);

        // 3. Mark rekey request completed
        db.prepare("UPDATE rekey_requests SET status = 'completed', new_pubkey = ?, completed_at = ? WHERE id = ?").run(cleanNew, nowIso, req.id);

        // 4. Record permanent rekey audit entry
        db.prepare(`
            INSERT INTO rekey_audit_log (old_pubkey, new_pubkey, reenrollment_code, operator_pubkey, completed_at, details)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(
            cleanOld,
            cleanNew,
            code,
            operatorPubkey,
            nowIso,
            JSON.stringify({
                callsign: member.callsign,
                operatorPubkey,
                completedAt: nowIso,
                // Kept with the move, so the phone that asks again is told to link a sign-in only when one was removed.
                signInCopiesRemoved,
                communityCopyRemoved,
            })
        );

        // 5. System log entry
        db.prepare(`
            INSERT INTO system_logs (timestamp, level, category, message, metadata)
            VALUES (?, 'INFO', 'AUTH', ?, ?)
        `).run(
            nowIso,
            `Member ${member.callsign} re-keyed: ${cleanOld.slice(0, 10)}... -> ${cleanNew.slice(0, 10)}... bound to new key by operator ${operatorPubkey}`,
            // No code: spent by now, but a log is not where codes go (M1).
            JSON.stringify({ oldPubkey: cleanOld, newPubkey: cleanNew, operatorPubkey })
        );
    });

    // 6. Resync the in-memory LedgerManager from SQLite accounts after transaction commit succeeds
    reconcileLedgerFromDb();

    // Revoke any residual sessions for old key
    try {
        revokeAllMemberSessions(cleanOld);
        purgeMemberSessions(cleanOld);
    } catch {
        // Ignored
    }

    // node_roles.member_pubkey moved to the new key above: an owner's take-over lock must follow it now, not at the
    // next periodic check (sealed-keys.md §4).
    noteTakeoverInputsChanged('member re-keyed');
    tellOwners();

    broadcast({ type: 'profile_updated', publicKey: cleanNew });
    broadcast({ type: 'member_rekeyed', oldPublicKey: cleanOld, newPublicKey: cleanNew });
    // Each member whose block list changed hears it on their own sockets only, as a bare doorbell: their app reads its own list
    // again (routes/blocks.ts). Nobody else is told anything about anyone's blocks.
    for (const owner of blockListsMoved) broadcast({ type: 'blocklist_updated' }, [owner]);
    logger.info('AUTH', `[Rekey] Completed atomic transfer for ${member.callsign}: ${cleanOld} -> ${cleanNew}`);

    return {
        success: true,
        oldPubkey: cleanOld,
        newPubkey: cleanNew,
        callsign: member.callsign,
        signInCopiesRemoved,
    };
}

/**
 * For a code made before codes kept the member's earlier status: whether a report may have suspended this member. A
 * report's action records whether it suspended them (abuse_reports.suspended_member, state-engine.ts actionReport): one
 * that did counts, one that didn't doesn't, and one actioned before that was kept isn't known, so it counts. Its member
 * is read as actionReport's reportSubjectOf reads it, more widely: the reported key, a reported post's author or a
 * reported Pulse item's owner.
 */
function reportMaySuspend(publicKey: string): boolean {
    return !!db.prepare(`
        SELECT 1 FROM abuse_reports r
        WHERE r.status = 'actioned' AND (r.suspended_member IS NULL OR r.suspended_member = 1)
          AND (r.target_pubkey = ?
               OR r.target_post_id IN (SELECT id FROM posts WHERE author_pubkey = ?)
               OR r.target_pulse_item_id IN (SELECT id FROM pulse_items WHERE owner_pubkey = ?))
        LIMIT 1
    `).get(publicKey, publicKey, publicKey);
}

/**
 * Whether a member's 'suspended' is a re-key code's alone: their key is held for the re-key (a code waiting, or expired
 * with the hold left), and the status the code recorded from before it isn't a report's 'suspended' (for a code made
 * before that was kept, no report may have suspended them, reportMaySuspend). A pause may be made over it, an admin's or
 * a report's (decisions-engine.ts mayBePaused): its 'disabled' replaces the code's 'suspended', and a cancel leaves it
 * alone.
 */
export function suspendedOnlyByRekeyCode(publicKey: string): boolean {
    const cleanPub = publicKey.trim().toLowerCase();
    const member = db.prepare('SELECT status FROM members WHERE public_key = ?').get(cleanPub) as { status: string } | undefined;
    if (member?.status !== 'suspended') return false;
    if (!db.prepare("SELECT 1 FROM invalidated_keys WHERE public_key = ? AND reason = 'rekey_pending' AND rekeyed_to IS NULL").get(cleanPub)) return false;
    const req = db.prepare(`
        SELECT prior_status FROM rekey_requests WHERE old_pubkey = ? AND status IN ('pending', 'expired') AND kind = 'rekey'
        ORDER BY created_at DESC, id DESC LIMIT 1
    `).get(cleanPub) as { prior_status: string | null } | undefined;
    if (!req) return false;
    return req.prior_status === null ? !reportMaySuspend(cleanPub) : req.prior_status !== 'suspended';
}

/** cancelRekeyCode for a bring-back code: it suspended nobody and held no key, so only the code stops. */
function cancelBringBackCode(req: RekeyRequestRow, cleanOld: string, cleanOperator: string):
    { cancelled: true; oldPubkey: string; callsign: string; status: string } {
    const member = getMember(cleanOld);
    if (!member) throw refusal(404, 'Member not found');
    assertMayRekey(cleanOld, cleanOperator, 'bring_back');
    const live = req.status === 'pending' && new Date(req.expires_at).getTime() >= Date.now();
    if (!live || db.prepare("UPDATE rekey_requests SET status = 'cancelled' WHERE id = ? AND status = 'pending'").run(req.id).changes !== 1) {
        throw refusal(409, 'There is no bring-back code waiting for this member to cancel.');
    }
    logger.info('AUTH', `[BringBack] Code for ${member.callsign} (${shortKey(cleanOld)}) cancelled by ${shortKey(cleanOperator)}`);
    return { cancelled: true, oldPubkey: cleanOld, callsign: member.callsign, status: member.status || 'active' };
}

/** A refusal with the HTTP status its route answers. */
function refusal(status: number, message: string): Error {
    const err: any = new Error(message);
    err.status = status;
    return err;
}

/**
 * Undoes issueRekeyCode for a code nobody has used: the code is cancelled, the member's key is no longer stopped
 * ('rekey_pending' row gone), and the member's status is what it was before the code (rekey_requests.prior_status).
 * Who may make the code may cancel it (assertMayRekey: an owner for an owner's or admin's). A code made before the
 * prior status was kept puts the member back to 'active' only if the code is what suspended them ('suspended' with the
 * key held for the re-key) and no report on them may have (reportMaySuspend), and the answer says so. A member a report
 * suspended before its suspension was a pause, before or while the code waited, stays suspended (the answer says why),
 * and Lift suspension on their page lifts it (decisions-engine.ts adminLiftSuspension); a pause, an admin's or a
 * report's, is 'disabled', which the cancel leaves as it is. The sessions issue ended stay ended; the key signs in again.
 *
 * One transaction, and each write must touch exactly the rows it expects, or nothing is changed. A used ('completed')
 * or expired code is refused: there is nothing waiting to cancel.
 */
export function cancelRekeyCode(
    oldPublicKey: string,
    operatorPubkey: string,
): { cancelled: true; oldPubkey: string; callsign: string; status: string; note?: string } {
    assertPlainTablesWritable();
    assertNotMisspeltRow(oldPublicKey);
    const cleanOld = oldPublicKey ? oldPublicKey.trim().toLowerCase() : '';
    const cleanOperator = operatorPubkey ? operatorPubkey.trim().toLowerCase() : 'owner:password';
    const req = db.prepare(`
        SELECT * FROM rekey_requests WHERE old_pubkey = ? ORDER BY created_at DESC, id DESC LIMIT 1
    `).get(cleanOld) as RekeyRequestRow | undefined;
    // A bring-back code (engine/bring-back.ts) held nothing: cancelling one only stops it, while it waits.
    if (req?.kind === 'bring_back') return cancelBringBackCode(req, cleanOld, cleanOperator);
    // Asked before the member: a used code moved the member’s row to the new key.
    if (req?.status === 'completed') {
        throw refusal(409, 'This code was already used: the member has moved to their new key, so it can’t be cancelled.');
    }
    const member = getMember(cleanOld);
    if (!member) throw refusal(404, 'Member not found');
    assertMayRekey(cleanOld, cleanOperator);
    if (!req) throw refusal(404, 'There is no re-key code for this member to cancel.');
    if (req.status === 'pending' && new Date(req.expires_at).getTime() < Date.now()) {
        db.prepare("UPDATE rekey_requests SET status = 'expired' WHERE id = ?").run(req.id);
        req.status = 'expired';
    }
    // An expired code's hold stays until a new code replaces it (which inherits the status recorded before it), so the
    // way out is that new code's cancel (review 4176372949).
    if (req.status === 'expired') {
        throw refusal(409, 'This code has expired, so it can’t be cancelled, and their key is still held for it. Make a new code on Re-Key, then cancel it: that frees their key and puts back their status from before the first code.');
    }
    if (req.status !== 'pending') throw refusal(409, 'This code was already cancelled.');

    const nowIso = new Date().toISOString();
    let restored = member.status || 'active';
    let note: string | undefined;
    db.transaction(() => {
        const exactly = (changed: number, what: string) => {
            if (changed !== 1) throw refusal(409, `Nothing was changed: ${what}. Open the member again and check.`);
        };
        exactly(db.prepare("UPDATE rekey_requests SET status = 'cancelled' WHERE id = ? AND status = 'pending'").run(req.id).changes,
            'the code is no longer waiting');
        exactly(db.prepare("DELETE FROM invalidated_keys WHERE public_key = ? AND reason = 'rekey_pending' AND rekeyed_to IS NULL").run(cleanOld).changes,
            'the member’s key isn’t held for this re-key');
        // A standby only adds replaced keys, so the hold's delete reaches it as a tombstone (engine/sync.ts
        // applyTombstoneLocally), and a server that takes over lets the key in, as this one now does.
        writeTombstone('invalidated_keys', cleanOld);
        // The key is back in each of their groups' chat roster: stale, and the roster to the guests' homes.
        markGroupEpochsStaleFor(cleanOld);
        // issueRekeyCode wrote 'suspended' unless the member was 'disabled'; only that 'suspended' is put back. A report's
        // suspension wrote the same 'suspended' before it was a pause, and recorded it on a waiting code's prior_status,
        // so the recorded status is the answer: a report's action that suspended nobody changes nothing. Any other
        // suspension (a pause, an admin's or a report's since, a Decision's, an offboarding) writes another status, which
        // is left alone. A code made before prior_status was kept has only the reports to go on (reportMaySuspend), and
        // on doubt the member stays suspended, which Lift suspension lifts.
        const now = (db.prepare('SELECT status FROM members WHERE public_key = ?').get(cleanOld) as { status: string } | undefined)?.status;
        let target: string | null = req.prior_status ?? null;
        if (now === 'suspended' && target === 'suspended') {
            target = null;
            note = 'They stay suspended: a report suspended them, before or while the code waited. Lift the suspension on their page if that’s no longer right.';
        } else if (now === 'suspended' && target === null && reportMaySuspend(cleanOld)) {
            note = 'They stay suspended: this code was made before the node kept the member’s earlier status, and a report actioned on them may have suspended them. Lift the suspension on their page if that’s no longer right.';
        } else if (target === null && now === 'suspended') {
            target = 'active';
            note = 'This code was made before the node kept the member’s earlier status, so they are back to active.';
        }
        if (now === 'suspended' && target && target !== 'suspended') {
            exactly(db.prepare('UPDATE members SET status = ?, updated_at = ? WHERE public_key = ? AND status = \'suspended\'').run(target, nowIso, cleanOld).changes,
                'the member’s status changed meanwhile');
            restored = target;
            // Back to 'active': a role holder's listed role shows again (listNodeRoles), and the next members delta carries it.
            if (target === 'active') noteListedRoleStatus(cleanOld);
        }
        exactly(db.prepare(`
            INSERT INTO system_logs (timestamp, level, category, message, metadata)
            VALUES (?, 'INFO', 'AUTH', ?, ?)
        `).run(
            nowIso,
            sanitizeMessage(`Re-enrolment code cancelled for member ${member.callsign} (${shortKey(cleanOld)}) by operator ${shortKey(cleanOperator)}; status ${restored}`),
            sanitizeMessage(JSON.stringify({ member: shortKey(cleanOld), operator: shortKey(cleanOperator), cancelledAt: nowIso, status: restored })),
        ).changes, 'the log line wasn’t written');
    })();

    noteTakeoverInputsChanged('member re-key cancelled');
    broadcast({ type: 'profile_updated', publicKey: cleanOld });
    logger.info('AUTH', `[Rekey] Re-enrolment code cancelled for ${member.callsign} (${shortKey(cleanOld)}) by ${shortKey(cleanOperator)}`);
    return { cancelled: true, oldPubkey: cleanOld, callsign: member.callsign, status: restored, ...(note ? { note } : {}) };
}

/**
 * A pending re-key as the status answer gives it: the code only to whoever may have it (getRekeyStatus). Without it,
 * `codeNeedsStepUp` says the viewer may read it after Manage again (the phone's step-up).
 */
export type RekeyRequestView = Omit<RekeyRequestRow, 'code'> & { code?: string; codeNeedsStepUp?: true };
/**
 * A phone that asked on the pending code (engine/rekey-redeem.ts): its key (the card shows a prefix, and "Not theirs"
 * names it) and when it asked. Never its digits: the admin types the number on the member's phone and the node finds the
 * phone (bindRekeyByMatch), so a card can't be bound by a press (#1783 review B2).
 */
export interface RekeyProposalRow { newPubkey: string; proposedAt: string }
/** A finished re-key as the status answer gives it: its spent code stays in the audit log. */
export type RekeyAuditLogView = Omit<RekeyAuditLogRow, 'reenrollment_code'>;

/**
 * Gets the current rekey status for a member, as `viewer` (the admin route's session actor) may read it.
 *
 * A pending code is the whole credential on /api/member/re-enroll, which binds the new key with the code's issuer as
 * operator. For a member who holds or has held aside an owner or admin role, the code goes only to its issuer (the
 * manager's RekeyMemberWizard re-shows it from here) or an owner, who could re-key them anyway: given to any admin, it
 * let them finish an owner's re-key with a key they chose and hold the owner role (confirm 3, 4172310632). For any other
 * member, any admin may re-key them, so their code is read as before. Each answer is an explicit field list.
 *
 * Reading such a code is as strong as completing the re-key, which a phone session past its step-up window is asked to
 * confirm (routes/admin.ts stepUpIfOwnerOnly 'rekey'). So with `viewerStepUpDue` (the route's ctx.state.phoneStepUpDue)
 * that code is left out too, and `codeNeedsStepUp` is set: the wizard asks for Manage again and reads it then (#1534,
 * confirm 4 of #1530, 4172426084). Everything else in the answer is unchanged.
 */
export function getRekeyStatus(publicKey: string, viewer?: string, opts: { viewerStepUpDue?: boolean } = {}): {
    isInvalidated: boolean;
    invalidatedInfo: InvalidatedKeyRow | null;
    pendingRequest: RekeyRequestView | null;
    /** The phones waiting on the pending code, oldest first: only beside the code itself, to a viewer who may read it. */
    proposals: RekeyProposalRow[];
    /** Wrong numbers typed on the pending code so far (bindRekeyByMatch stops it at REKEY_MATCH_TRIES); beside the code only. */
    wrongNumbers: number;
    history: RekeyAuditLogView[];
    /**
     * Whether the member keeps a community copy here that this server can open (engine/community-copy.ts): Bring back is
     * offered only then. One it keeps but can't open is `unopenable`, with why, and is never `kept`.
     */
    communityCopy: CommunityCopyStatus;
    /** This server's bring-backs of the member, newest first: who and when (bring_back_log). Never the code or the copy. */
    bringBacks: { operatorPubkey: string; releasedAt: string }[];
} {
    const cleanPub = publicKey.trim().toLowerCase();
    const isInvalidated = isKeyInvalidated(cleanPub);
    const invalidatedInfo = getInvalidatedKeyInfo(cleanPub);

    const pending = (db.prepare(`
        SELECT id, code, old_pubkey, new_pubkey, operator_pubkey, status, created_at, expires_at, completed_at, kind
        FROM rekey_requests WHERE old_pubkey = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1
    `).get(cleanPub) as RekeyRequestRow | undefined) || null;

    let pendingRequest: RekeyRequestView | null = null;
    if (pending && new Date(pending.expires_at).getTime() < Date.now()) {
        // Marked on a main server. A standby's codes are its main server's (config/node-role.ts assertPlainTablesWritable):
        // it answers one past its time as none, and writes nothing.
        if (getNodeRole() !== 'backup') db.prepare("UPDATE rekey_requests SET status = 'expired' WHERE id = ?").run(pending.id);
    } else if (pending) {
        const { code, ...rest } = pending;
        const cleanViewer = (viewer || '').trim().toLowerCase();
        const privileged = !!heldPrivilegedRole(cleanPub);
        const mayReadCode = !privileged || (!!cleanViewer && cleanViewer === pending.operator_pubkey) || isOwnerLevelActor(cleanViewer);
        if (mayReadCode && privileged && opts.viewerStepUpDue) pendingRequest = { ...rest, codeNeedsStepUp: true };
        else pendingRequest = mayReadCode ? { ...rest, code } : rest;
    }
    // The phones that asked, for the wizard's "Bind this phone" cards: to whoever reads the code, as binding asks the same.
    const proposals: RekeyProposalRow[] = pendingRequest?.code
        ? (db.prepare('SELECT new_pubkey, proposed_at FROM rekey_proposals WHERE code = ? AND declined_at IS NULL ORDER BY proposed_at, new_pubkey')
            .all(pendingRequest.code) as { new_pubkey: string; proposed_at: string }[])
            .map((p) => ({ newPubkey: p.new_pubkey, proposedAt: p.proposed_at }))
        : [];
    const wrongNumbers = pendingRequest?.code
        ? ((db.prepare('SELECT wrong_matches FROM rekey_requests WHERE id = ?').get(pending!.id) as { wrong_matches: number | null } | undefined)?.wrong_matches ?? 0)
        : 0;

    const history = (db.prepare(`
        SELECT id, old_pubkey, new_pubkey, operator_pubkey, performed_at, completed_at, details
        FROM rekey_audit_log WHERE old_pubkey = ? OR new_pubkey = ? ORDER BY performed_at DESC
    `).all(cleanPub, cleanPub) as RekeyAuditLogView[]) || [];

    const bringBacks = (db.prepare('SELECT operator_pubkey, released_at FROM bring_back_log WHERE member_pubkey = ? ORDER BY id DESC LIMIT 20')
        .all(cleanPub) as { operator_pubkey: string; released_at: string }[])
        .map((r) => ({ operatorPubkey: r.operator_pubkey, releasedAt: r.released_at }));

    return {
        isInvalidated,
        invalidatedInfo,
        pendingRequest,
        proposals,
        wrongNumbers,
        history,
        communityCopy: communityCopyStatus(cleanPub),
        bringBacks,
    };
}

// ===================== OFFBOARDING FLOW =====================

/** Why an offboarding is refused where the community votes and has not voted to remove the member (removalToSettle). */
export const OFFBOARD_SETTLES_A_REMOVAL = "Offboarding settles a removal the community voted for, in its 7-day grace window, "
    + "and no removal of this member has passed. Removing a member is the community's vote here: pause them instead, and that opens the vote.";
/** The same refusal for an owner or an admin, whom no vote removes (state-engine REMOVAL_OF_A_ROLE_HOLDER; review 4397436971). */
export const OFFBOARD_A_ROLE_HOLDER = "Offboarding settles a removal the community voted for, in its 7-day grace window, "
    + "and no vote removes an owner or admin of this community's server. An owner can take that role away first; after that, they are a member like any other, and pausing them opens the vote.";

/**
 * The removal this offboarding settles (removal by vote S3: scratch/fable-design/DESIGN-removal-by-vote-fable.md §2 row 5,
 * §10 Q6). Where the community votes, the wizard is the last step of a removal it voted for, run in that removal's grace
 * window: the admin answers the Beans question there, and the removal completes now, as Accelerate completes one. It is
 * never a removal of its own there: refused 400 in words when no removal of the member waits out its grace window. Null
 * where votes are off, where the offboarding is the admins' own removal, as before (Q11).
 */
export function removalToSettle(publicKey: string): { id: string; gracePeriodEndsAt: string | null; decidedByOwner: boolean } | null {
    if (!getProfileSwitches().decisions) return null;
    const removal = removalInGraceOf(publicKey);
    if (removal) return removal;
    const err: any = new Error(heldPrivilegedRole(publicKey) ? OFFBOARD_A_ROLE_HOLDER : OFFBOARD_SETTLES_A_REMOVAL);
    err.status = 400;
    err.statusCode = 400;
    err.code = REMOVAL_IS_THE_VOTE_CODE;
    throw err;
}

/**
 * The refusal executeOffboard would give for this member because the community votes and has voted no removal of them
 * (removalToSettle), or null: the route asks it before an owner's fresh proof is spent. Everything executeOffboard answers
 * before that, in its order, is left to it: a row under another spelling of a key, a key with no member here, one already
 * removed (a retry after a lost answer, given its first result), the only owner.
 */
export function offboardRefusalFirst(publicKey: string): Error | null {
    try {
        assertNotMisspeltRow(publicKey);
    } catch {
        return null;
    }
    const member = getMember(publicKey.trim().toLowerCase());
    if (!member || member.status === 'pruned' || isSoleOwner(member.publicKey)) return null;
    try {
        removalToSettle(member.publicKey);
        return null;
    } catch (e) {
        return e as Error;
    }
}

/**
 * Computes preview data for offboarding a member:
 * - Current balance
 * - Commons pool balance
 * - Community cost for negative debt write-off
 * - Projected Commons pool after write-off or donation
 * - Active members for gifting
 * - Check for pending escrows
 * - Where the community votes, the removal it settles: refused (removalToSettle) for a member with none, before their
 *   balance is read, so the route logs no look at it
 */
export function getOffboardPreview(publicKey: string): OffboardPreview {
    assertNotMisspeltRow(publicKey);
    const cleanPub = publicKey.trim().toLowerCase();
    const member = getMember(cleanPub);
    if (!member) {
        throw new Error('Member not found');
    }
    const settles = removalToSettle(cleanPub);

    const balanceInfo = getBalance(cleanPub);
    const balance = balanceInfo.balance_c;
    const commonsBalance = getCommonsBalanceExact();
    const isOwner = isSoleOwner(cleanPub);

    const pendingEscrows = countOpenTrades(cleanPub);

    // The people their Beans can go to, by the one rule (core personAccountSql): never the system account, a wallet or a treasury.
    const activeMembers = db.prepare(
        `SELECT public_key as publicKey, callsign FROM members WHERE status = 'active' AND public_key != ? AND ${personAccountSql()} ORDER BY callsign COLLATE NOCASE ASC`
    ).all(cleanPub) as Array<{ publicKey: string; callsign: string }>;

    let costToCommunity = 0;
    let projectedCommonsBalance = commonsBalance;

    if (balance < 0) {
        costToCommunity = Math.abs(balance);
        projectedCommonsBalance = commonsBalance - costToCommunity;
    } else if (balance > 0) {
        // If donated to commons
        projectedCommonsBalance = commonsBalance + balance;
    }

    return {
        member: {
            publicKey: cleanPub,
            callsign: member.callsign,
            status: member.status || 'active',
            joinedAt: member.joinedAt || new Date().toISOString(),
        },
        balance_c: balance,
        commonsBalance_c: commonsBalance,
        costToCommunity_c: costToCommunity,
        projectedCommonsBalance_c: projectedCommonsBalance,
        pendingEscrowsCount: pendingEscrows,
        isSoleOwner: isOwner,
        activeMembers,
        settlesRemoval: settles ? { decisionId: settles.id, gracePeriodEndsAt: settles.gracePeriodEndsAt, decidedByOwner: settles.decidedByOwner } : null,
    };
}

function getPreviousOffboardResult(
    cleanPub: string,
    callsign: string,
    requestedResolution: string
): { success: boolean; memberPubkey: string; callsign: string; resolution: string; balanceSettled: number } {
    try {
        const row = db.prepare(`
            SELECT metadata FROM system_logs
            WHERE category = 'ADMIN'
              AND (
                  json_extract(metadata, '$.memberPubkey') = ?
                  OR message LIKE ? ESCAPE '\\'
              )
            ORDER BY timestamp DESC LIMIT 1
        `).get(cleanPub, `%Member ${escapeLike(callsign)}%offboarded%`) as { metadata?: string } | undefined;

        if (row?.metadata) {
            const meta = JSON.parse(row.metadata);
            return {
                success: true,
                memberPubkey: cleanPub,
                callsign,
                resolution: meta.resolution || requestedResolution,
                balanceSettled: typeof meta.balanceSettled === 'number' ? meta.balanceSettled : 0,
            };
        }
    } catch {
        // Fall back to default
    }

    return {
        success: true,
        memberPubkey: cleanPub,
        callsign,
        resolution: requestedResolution,
        balanceSettled: 0,
    };
}

/**
 * Executes member offboarding:
 * - Where the community votes, only in a removal it voted for, waiting out its grace window (removalToSettle): the prune
 *   is that vote's (COMMUNITY_DECISION_ACTOR) and its Decision closes, as Accelerate closes one
 * - Positive balance: Donate to Commons OR Gift to active member
 *   * Two-person rule: Actor cannot gift to themselves
 * - Negative balance: Formally write off against Commons using adminPruneUser
 * - Prune member record and assert ledger conservation
 */
export function executeOffboard(
    publicKey: string,
    options: OffboardOptions,
    operatorPubkey: string
): { success: boolean; memberPubkey: string; callsign: string; resolution: string; balanceSettled: number } {
    assertNotMisspeltRow(publicKey);
    const cleanPub = publicKey.trim().toLowerCase();
    const cleanOperator = operatorPubkey ? operatorPubkey.trim().toLowerCase() : 'owner:password';

    const member = getMember(cleanPub);
    if (!member) {
        throw new Error('Member not found');
    }
    if (member.status === 'pruned') {
        // Idempotent: already pruned member is a no-op that returns the first result
        return getPreviousOffboardResult(cleanPub, member.callsign, options.resolution);
    }
    if (isSoleOwner(cleanPub)) {
        throw new Error('Cannot offboard the sole node owner; appoint another owner first');
    }
    // Before any money moves: where the community votes, the removal it voted for that this settles (400 in words when
    // there is none); and only an owner may offboard an owner or admin (403 otherwise).
    const settles = removalToSettle(cleanPub);
    assertMayPrune(cleanPub, cleanOperator, settles ? 'settles-removal' : 'direct');

    // Guard against pending escrows or open trade requests before pruning
    const openTrades = countOpenTrades(cleanPub);
    if (openTrades > 0) {
        throw new Error('Cannot offboard member with active deals in escrow or open trade requests. Resolve or cancel pending trades first.');
    }

    const resolution = options.resolution;
    let balanceSettled = 0;
    let idempotentResult: { success: boolean; memberPubkey: string; callsign: string; resolution: string; balanceSettled: number } | null = null;

    // Execute in conservingTransaction to guarantee SUM(balances) + COMMONS_POOL = 0
    conservingTransaction(() => {
        const liveMember = getMember(cleanPub);
        if (liveMember?.status === 'pruned') {
            idempotentResult = getPreviousOffboardResult(cleanPub, member.callsign, resolution);
            return;
        }

        // Read balance INSIDE conservingTransaction so that any concurrent mutations are captured.
        //
        // TWO FIGURES, on purpose. What MOVES is the exact ledger balance. `getBalance()` rounds to 2dp for
        // display, and settling that figure fails whenever the two differ, which is routine: the 1.5% fee on
        // a 7-Bean sale leaves the seller 6.895, shown as 6.90, and debiting 6.90 from 6.895 breaks the
        // floor of 0, so the donation below was refused and the whole offboarding aborted; the gift was
        // refused the same way. Where the exact figure is the larger one, the rounded amount went through
        // and the prune confiscated the remainder, short-changing a gift's recipient.
        //
        // The ROUNDED figure still decides which resolution this member needs, because it is the one the
        // wizard showed the operator and picked the resolution from: a balance shown as 0.00 is sent as
        // prune_zero_balance. The two can only disagree about the sign when the shown figure is 0.00, i.e.
        // under half a cent either way, and that dust is left to `adminPruneUser`, which settles the exact
        // balance itself.
        const shownBalance = getBalance(cleanPub).balance_c;
        const balance = ledger.getAccount(cleanPub).balance_c;
        balanceSettled = balance;

        if (shownBalance > 0) {
            if (resolution === 'donate_to_commons') {
                // Refusal must abort the offboarding, not be ignored: the member is marked 'pruned' below,
                // so a swallowed null leaves their balance stranded on an account nobody can sign for and
                // the node no longer sums to zero. Inside the enclosing conservingTransaction.
                const donated = moveToCommons(cleanPub, balance, `Donation to Commons on member offboarding: ${member.callsign.trim()}`, {
                    allowMemberDebit: true,
                });
                if (!donated) throw new Error('Could not move the departing balance to the Commons — offboarding aborted');
            } else if (resolution === 'gift_to_member') {
                if (!cleanOperator || cleanOperator === 'owner:password') {
                    const err: any = new Error('Two-person rule requires signed key-based admin authentication to gift offboarding funds.');
                    err.status = 403;
                    err.statusCode = 403;
                    err.code = 'KEY_AUTH_REQUIRED';
                    throw err;
                }
                const recipientPub = options.giftRecipientPubkey?.trim().toLowerCase();
                if (!recipientPub) {
                    throw new Error('Recipient member must be specified for gifting offboarding balance');
                }
                if (recipientPub === cleanPub) {
                    throw new Error('Cannot gift offboarding balance to the departing member themselves');
                }

                // Two-person rule enforcement (docs/the-commons.md §2.3 and item 9b):
                // If the acting operator benefits from the gift, reject.
                if (cleanOperator === recipientPub) {
                    const err: any = new Error(
                        'Two-person rule violation: You cannot gift a departing member\'s balance to yourself. Another operator must execute this offboarding.'
                    );
                    err.status = 403;
                    err.statusCode = 403;
                    err.code = 'TWO_PERSON_RULE';
                    throw err;
                }

                const recipient = getMember(recipientPub);
                if (!recipient || recipient.status !== 'active') {
                    throw new Error('Selected gift recipient is not an active member');
                }

                const txRes = transfer(
                    cleanPub,
                    recipientPub,
                    balance,
                    `Offboarding gift from ${member.callsign.trim()}`,
                    'direct',
                    false,
                    { signer: cleanOperator, offboardOverride: true }
                );
                if (!txRes) {
                    throw new Error('Failed to transfer offboarding balance to recipient');
                }
            } else {
                throw new Error('Positive balance requires either donating to Commons or gifting to a member');
            }
        } else if (shownBalance < 0) {
            if (resolution !== 'write_off_commons') {
                throw new Error('Negative balance must be formally written off against Commons');
            }
            // Handled inside adminPruneUser below via payFromCommons(..., allowDeficit: true)
        }

        // Execute the formal prune path (scrubs roles, channels, cancels posts, sets status pruned). Settling a removal the
        // community voted for, it is that vote's, and the vote's Decision closes with it.
        const nowIso = new Date().toISOString();
        if (settles) {
            adminPruneUser(cleanPub, COMMUNITY_DECISION_ACTOR);
            closeRemovalSettledEarly(settles.id, nowIso);
        } else {
            adminPruneUser(cleanPub, cleanOperator);
        }

        // Purge device push tokens to prevent leaked notifications, with a tombstone each so a standby drops them too
        // (a plain table, design G4)
        try {
            deletePlainRows('push_tokens', 'public_key = ?', cleanPub);
        } catch {
            // Non-blocking
        }
        // And their browsers (engine/web-push-subscriptions.ts, this server's own: no tombstone).
        try {
            dropWebPushSubscriptionsOf(cleanPub);
        } catch {
            // Non-blocking: the tidy-up lets a removed member's browsers go too
        }

        // Full audit record in system_logs
        db.prepare(`
            INSERT INTO system_logs (timestamp, level, category, message, metadata)
            VALUES (?, 'INFO', 'ADMIN', ?, ?)
        `).run(
            nowIso,
            // No balance in the message: every admin reads this log (routes/admin.ts /logs, which answers without the
            // metadata's balanceSettled too). It stays in the metadata for the idempotent retry (getPreviousOffboardResult).
            `Member ${member.callsign} (${cleanPub.slice(0, 10)}...) offboarded with resolution '${resolution}' by operator ${cleanOperator}`,
            JSON.stringify({
                memberPubkey: cleanPub,
                callsign: member.callsign,
                operatorPubkey: cleanOperator,
                resolution,
                balanceSettled: balance,
                giftRecipient: options.giftRecipientPubkey || null,
            })
        );
    });

    if (idempotentResult) {
        return idempotentResult;
    }

    logger.info('ADMIN', `[Offboard] Offboarded member ${member.callsign} (${cleanPub}) with resolution ${resolution}`);
    // The removal it settled closed with it: told once it has committed, as Accelerate tells its own.
    if (settles) announceDecisionUpdated(settles.id);

    return {
        success: true,
        memberPubkey: cleanPub,
        callsign: member.callsign,
        resolution,
        balanceSettled,
    };
}
