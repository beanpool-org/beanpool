/**
 * "Ask to join" (global node G6, design §3.3): a knock on a local community that any of its members can answer with
 * an invite. The routes are routes/knocks.ts; this file owns the rules and what the node keeps (`join_requests`).
 *
 * Local communities stay invite-only, and anyone can invite (tiers gate nothing), so a knock creates no new authority:
 * a member who answers "Invite" makes an ordinary invite (`generateInvite`), for the applicant's key, and the
 * applicant's app redeems it through today's redeem path. Where the community has chosen that only its admins invite
 * (the door, config/door.ts), only an owner or admin answers, either way (`admins_only`), and only they read the list.
 * The global node plays no part: the app signs the knock with the applicant's own key (the same key on every node) and
 * sends it to the community itself.
 *
 * ## Who may knock
 *
 * The key that signed the request, in the member table's spelling (lower-case hex). Never a key this community knows
 * as a member (409: they are already in; a visitor's row, a key a member messaged or paid, is no member and knocks like
 * anyone new, its knock listed like theirs), nor one whose account here was closed (403: pruned by the community, or
 * deleted by its owner; a closed account's key can never be admitted again by an invite, so a knock would lead
 * nowhere), nor one a re-key replaced (403).
 *
 * ## Limits (design §3.3)
 *
 *   - One open knock per key (the partial unique index): another while it is open is 409 `knock_open`.
 *   - A decline blocks the key for KNOCK_RULES.declineBlockDays from the decline, and in that time the applicant is
 *     answered exactly as if the knock were still open (409 `knock_open`; status `pending`): a decline is never a
 *     message ("people are kinder when a no isn't a message").
 *   - KNOCK_RULES.perAddressPerDay knocks from one address in any 24 hours (429), counted over `ip_hash`, which is
 *     the open door's keyed hash with its own domain (engine/open-join.ts) and is cleared once a day old.
 *   - Node-wide, from every address together: KNOCK_RULES.perNodePerDay knocks made in any 24 hours, and
 *     KNOCK_RULES.openAtOnce open knocks (on the members' list) made in the last KNOCK_RULES.openCountedDays. A key
 *     costs nothing to make and neither does an address (a free IPv6 /48 is 65,536 /64s), so without these one machine
 *     could fill the disk. Over either, the answer is 429 `busy`, the same for both so a flood can't tell which: the
 *     community isn't taking new requests right now. It is not the address limit's answer, which blames the network:
 *     a genuine applicant turned away by a flood did nothing wrong. A reopened knock counts as a new one. The design's
 *     other brake, knocks from SSO-verified accounts only, can't be checked here: a local node gets a bare signed key.
 *     These ceilings, the photo limit and the tidy-up below stand in for it. What is left: while a flood keeps going,
 *     genuine knocks compete with it for the slots; once it stops, it holds them for at most openCountedDays (its
 *     knocks then stay on the members' list, uncounted, until they lapse), and nobody has to answer it to open the
 *     door again. Members can still decline, which frees a slot at once, and the operator can switch knocks off.
 *   - Photos: only the newest KNOCK_RULES.photosKept open knocks that sent one keep it (`keepNewestPhotos`, run by the
 *     knock that would make one too many, so the limit holds at every commit and in every copy). An older open knock
 *     keeps its name and message, and stays on the list without the picture.
 *
 * ## A knock lapses
 *
 * A knock is open for KNOCK_RULES.openDays. Unanswered by then, it leaves the members' list, the applicant's status
 * reads `none`, and they may ask again, which reopens the same row with what they now send. So a knock nobody answers
 * and a knock somebody declined both end the same way for the applicant, "no answer", then free to ask again; the
 * only difference is when (a decline blocks for its 30 days from the decline, a lapse ends 30 days after the knock).
 * An approved knock whose invite expired unused (invites last 30 days) also reads `none`, and the key may ask again.
 *
 * ## The invite admits the applicant's key and no other
 *
 * `generateInvite(approver, applicantKey)` writes an ordinary invite row, made by the approver, with the applicant's
 * key as `intended_for`, and the knock row keeps the code. `redeemInvite` (engine/invites.ts) looks every code up
 * here: a code that answers a knock is refused for any other key than the row's `pubkey`, and for a key a re-key
 * replaced, before anything is written. (`intended_for` alone enforces nothing: on every other invite it is a
 * free-text note for the inviter.)
 *
 * ## A re-key
 *
 * The lost-phone flow (`completeRekey`, engine/member-wizards.ts) moves a member's knocks, and their answers to other
 * people's, to the new key like every other row of theirs (`moveKnocks`). A member's knock is one they made before
 * they joined, by this knock or some other way. Left on the old key, it would be back on the members' list (no member
 * has that key any more) and an approval would let the replaced key in as a second member; a prune or self-deletion
 * would miss what they wrote; and an answer would name a key that is no member, so a standby would not make its invite.
 * The second lock: a key a re-key replaced (`invalidated_keys`) is refused wherever a knock is listed, answered, read or
 * redeemed, whatever put a knock on it.
 *
 * ## Who sees what
 *
 * Members only: the list, the callsign, message, avatar and `fromNode` the applicant sent. The applicant: their own
 * knock's status and, once approved, the invite. Nobody else, and nothing about knocks is in a public read or on the
 * global node. `fromNode` is what the applicant's app says it came from; the node does not check it.
 *
 * ## Where it came from (shared-listing door A3, DESIGN-shared-listing-door-fable.md §2.2)
 *
 * A knock may carry `peek`, the ticket of a link a member shared outside (engine/peek-tickets.ts). The route resolves it
 * (peekProvenance) when the knock is taken, and the row keeps the post and the member who shared it (`via_post_id`,
 * `via_sharer_pubkey`), never the ticket. A ticket that opens nothing leaves the knock plain: it is never refused for one.
 * The members who answer read one line under the request, the post's title as it is now and the sharer's name (`via`,
 * Marty 9 Nov: both), and only while both still read: the post still this community's own for everyone here (not taken
 * down, hidden by reports, a group's or a direct one), the sharer still a member here. The sharer
 * gets their own push instead of the plain one, with fixed words and no name, and their link's count goes up; the post's
 * author is told nothing. The applicant's status read, the card and the directory say nothing of it. It is cleared with
 * what the applicant sent, and a re-key moves the sharer's key with the rest of their rows.
 *
 * ## Forum posts (forums F11, DESIGN-forums-fable.md §13)
 *
 * A knock may carry up to three of the applicant's posts on the worldwide forum and their secret (routes/knocks.ts reads them;
 * engine/forum-ask-posts.ts makes each post's proof with the key that signed the knock). The row keeps the posts and the
 * proofs (`forum_posts`), never the secret, and the members who answer read them as `forum`. Nothing here calls another
 * server. Cleared with what the applicant sent.
 *
 * ## What is kept, and for how long
 *
 * The members' list is the only thing that reads what an applicant sent (the name, message, picture and node), and it
 * shows open knocks only: the applicant's status read returns the status and the invite, the operator's Settings a
 * count. So once a knock is off the list (answered either way, lapsed, or from a key that has since joined some other
 * way or been replaced), the tidy-up (`tidyKnocks`) clears those four, and who declined it. What stays is what the
 * rules still read: the key, the times, the status, and an approval's invite code and who made it.
 *
 * A row is deleted once it can change no answer:
 *   - declined: when its block is over (declineBlockDays after the decline);
 *   - approved: when its invite can be redeemed nowhere, 30 days after the approval, used or not. A standby's copy of
 *     the invite is never marked used (`mergeReplicatedKnocks`), so until then it is this row that keeps it to the
 *     applicant's key. A key that joined with it is a member: a knock from it is refused as one;
 *   - lapsed: KNOCK_RULES.lapsedKeptDays after it lapsed. Until then a late answer reads "lapsed" and the applicant's
 *     next knock reopens the row; after, the answer is "no such request", and a knock makes a new row.
 * So no row outlives 60 days from when it was made or reopened. With the ceilings above, whatever a flood sends, the
 * table holds at most photosKept photos (50 × 150 KB = 7.5 MB), a name, message and node on at most openAtOnce ×
 * openDays / openCountedDays open knocks (every 3 days of the open month let in at most 50 that stay listed: 500 ×
 * 1.45 KB = 0.73 MB), and 60 × perNodePerDay rows in all (1,800 × 0.4 KB = 0.72 MB): under 9 MB of data, about
 * 10.6 MB with SQLite's indexes and pages, on the main server, a standby and every backup (test-knock.ts §20 measures
 * it).
 *
 * It is housekeeping, not a request's job: no rule reads whether a row has been cleared (every answer comes from its
 * times and status), so no request needs it done first, and a node nobody knocks on must tidy too. So it runs on a
 * timer (`startTidyingKnocks`, every minute), beside the sweep that already clears these rows' address hashes
 * (engine/open-join.ts), and only on the main server: a standby takes the clearing and the deletions from the copy.
 * The photo limit is the one exception: a knock with a photo keeps it itself, or the disk bound would hold only once
 * a minute (the tidy-up keeps it too, which changes nothing unless a database came from somewhere else).
 *
 * Only the main server writes this table: a standby refuses a knock and an answer (503 `standby`, routes/knocks.ts).
 * A knock taken there would never be tidied (no clearing or tombstone comes for a row the main server never had), and
 * no member would see it.
 *
 * ## What travels
 *
 * File and sealed backups carry the table. A standby gets every row (SyncPayload.joinRequests), watermarked on
 * `updated_at`, which every write here stamps, the tidy-up's clearing included. The tidy-up's deletions travel as
 * `join_requests` tombstones keyed by the row's id, which is never used again, so a copied row this database has a
 * tombstone for stays deleted: a stale copy can't bring it back. A standby applies a copy's `join_requests` tombstones
 * before its rows (engine/sync.ts): a key's lapsed knock deleted and its next knock, a new row, can arrive in one copy,
 * and the new row fits the one-open index only once the old one is gone. `ip_hash` never leaves this database. The
 * invite an approved row names travels with the other invites (a plain table, design G3); only from a main server older
 * than that does a standby that merges an approved row make that invite itself (the same code, by the same member, for
 * the same key), or a server that takes over would tell the applicant about an invite it cannot redeem
 * (`mergeReplicatedKnocks`).
 */
import crypto from 'node:crypto';
import { db, deletePlainRows, writeTombstone, rethrowUnlessRowRefused } from '../db/db.js';
import { alreadyJoined, getMember, type SyncJoinRequest } from '@beanpool/engine';
import { generateInvite } from './invites.js';
import { addEntry, assertNamesAdmin, reconcileHolders } from './names-list.js';
import { mayInviteHere, getDoor } from '../config/door.js';
import { forgetOldJoinAddresses, knockAddressHash, openJoinKeyInvalidated } from './open-join.js';
import { getNodeRole } from './sync.js';
import { getProfileSwitches } from '../config/node-profile.js';
import { isMemberKeySpelling } from './member-key.js';
import { assertMayStorePhotoBytes, incomingPhotoBytes, recordStoredPhotoBytes } from './photo-upload-budget.js';
import { deliverPushNotices, dispatchPushNotification } from '../state-engine.js';
import { logger } from '../logger.js';
import { pushTtl } from '../services/web-push.js';
import { dropAskerSubscriptionsOf, dropLapsedMemberBrowsers } from './web-push-subscriptions.js';
import { knockForumOf } from './forum-ask-posts.js';
import { JOIN_NAME_MAX, type KnockForum } from '@beanpool/core';

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export const KNOCK_RULES = {
    /** An unanswered knock is open this long, then lapses (the applicant may ask again). */
    openDays: 30,
    /** A declined knock blocks the key this long from the decline, and reads as still open to the applicant. */
    declineBlockDays: 30,
    /**
     * A knock its applicant cancelled blocks the same key from asking again this long from the cancel (the guide's 24
     * hours), so asking, cancelling and asking again can't ring every admin's phone over and over.
     */
    cancelBlockHours: 24,
    /** Knocks from one address in any 24 hours. */
    perAddressPerDay: 3,
    /** Knocks made on this node in any 24 hours, from every address together. A reopened knock counts. */
    perNodePerDay: 30,
    /**
     * Open knocks (what the members' list shows) made in the last `openCountedDays`, on this node. An older open knock
     * stays on the list and no longer counts, so a flood that stops keeps the door shut for `openCountedDays` at most.
     */
    openAtOnce: 50,
    /** How far back `openAtOnce` counts. */
    openCountedDays: 3,
    /** Open knocks that keep their photo: the newest this many that sent one. Older ones keep the name and message. */
    photosKept: 50,
    /** A lapsed knock is kept this long after it lapsed, what was sent in it cleared, then deleted. */
    lapsedKeptDays: 30,
    /** The applicant's introduction, in characters (code points). */
    messageChars: 280,
    /** The name the applicant gives, as `/api/invite/redeem` caps a joining name (core JOIN_NAME_MAX). */
    callsignChars: JOIN_NAME_MAX,
    /** An avatar sent as a data URL: the app's are 512 px JPEGs, well under this. */
    avatarChars: 150_000,
} as const;

/** How long an invite lasts: `redeemInvite` refuses one older than this. */
const INVITE_LIFETIME_MS = 30 * DAY_MS;

/**
 * The TTL of the `join.answered` web push (DESIGN-web-notifications-fable.md §2.2): the seconds left on the invite, so a
 * browser shut for a week still hears of a yes it can use, and none it can't; capped by the push services (28 days).
 */
export function joinAnsweredTtl(inviteExpiresAt: number, now = Date.now()): number {
    return pushTtl((inviteExpiresAt - now) / 1000);
}

export type KnockStatus = 'pending' | 'approved' | 'declined' | 'cancelled';

interface KnockRow {
    id: string;
    pubkey: string;
    callsign: string;
    message: string;
    avatar: string | null;
    from_node: string | null;
    status: KnockStatus;
    created_at: string;
    decided_by: string | null;
    invite_code: string | null;
    decided_at: string | null;
    ip_hash: string | null;
    updated_at: string;
    via_post_id: string | null;
    via_sharer_pubkey: string | null;
    forum_posts: string | null;
}

const iso = (ms: number) => new Date(ms).toISOString();
const ageMs = (at: string | null, now: number) => now - Date.parse(at ?? '');

function latestKnock(pubkey: string): KnockRow | undefined {
    return db.prepare('SELECT * FROM join_requests WHERE pubkey = ? ORDER BY created_at DESC, id DESC LIMIT 1').get(pubkey) as KnockRow | undefined;
}

/** When the invite on an approved knock stops working, or null when this node has no such invite (or it is gone). */
function inviteExpiry(code: string | null): number | null {
    if (!code) return null;
    const invite = db.prepare('SELECT created_at FROM invite_codes WHERE code = ?').get(code) as { created_at: string } | undefined;
    if (!invite) return null;
    const created = Date.parse(invite.created_at);
    return Number.isFinite(created) ? created + INVITE_LIFETIME_MS : null;
}

/** Whether a pending knock is still open to members (it lapses `openDays` after it was made). */
function isOpen(row: Pick<KnockRow, 'status' | 'created_at'>, now: number): boolean {
    return row.status === 'pending' && ageMs(row.created_at, now) < KNOCK_RULES.openDays * DAY_MS;
}

/**
 * What the members' list shows, as SQL: open knocks from keys that are neither members here nor replaced by a re-key.
 * Its one parameter is the oldest `created_at` still open (`openSince`). "A member here" is the doors' test
 * (alreadyJoined, the engine's): a row that isn't a visitor's, or a closed one. A visitor's row (a member messaged them,
 * or sent them Beans) may knock (knockerRefusal), so its knock is listed, counted and kept like anyone new's.
 */
const LISTED = `status = 'pending' AND created_at >= ?
    AND NOT EXISTS (SELECT 1 FROM members m WHERE m.public_key = join_requests.pubkey AND (m.is_visitor = 0 OR m.status = 'pruned'))
    AND NOT EXISTS (SELECT 1 FROM invalidated_keys i WHERE i.public_key = join_requests.pubkey)`;
const openSince = (now: number) => iso(now - KNOCK_RULES.openDays * DAY_MS);

function listedCount(now: number): number {
    return (db.prepare(`SELECT COUNT(*) AS n FROM join_requests WHERE ${LISTED}`).get(openSince(now)) as { n: number }).n;
}

/**
 * What the applicant's latest knock means for them now:
 *   - `waiting`: open, or declined within its block (the applicant can't tell which), so no new knock;
 *   - `invited`: approved with an invite that still works, or that this key has already used;
 *   - `lapsed`: an open knock past `openDays` (the same row reopens on the next knock);
 *   - `cancelled`: taken back by its applicant within `cancelBlockHours` (no new knock yet; nothing open to read);
 *   - `free`: none, an expired decline or cancel block, or an invite that expired unused (a new row on the next knock).
 */
type Standing =
    | { kind: 'waiting'; row: KnockRow }
    | { kind: 'cancelled'; row: KnockRow }
    | { kind: 'invited'; row: KnockRow; expiresAt: number | null }
    | { kind: 'lapsed'; row: KnockRow }
    | { kind: 'free' };

function standingOf(row: KnockRow | undefined, now: number): Standing {
    if (!row) return { kind: 'free' };
    if (row.status === 'cancelled') {
        return ageMs(row.decided_at, now) < KNOCK_RULES.cancelBlockHours * HOUR_MS ? { kind: 'cancelled', row } : { kind: 'free' };
    }
    if (row.status === 'pending') return isOpen(row, now) ? { kind: 'waiting', row } : { kind: 'lapsed', row };
    if (row.status === 'declined') {
        return ageMs(row.decided_at, now) < KNOCK_RULES.declineBlockDays * DAY_MS ? { kind: 'waiting', row } : { kind: 'free' };
    }
    const expiresAt = inviteExpiry(row.invite_code);
    // Used, by this node's invite row, or by the member row (which replicates): a standby's copy of the invite is made
    // unused (mergeReplicatedKnocks), so after a take-over only the member row knows the applicant joined with it.
    const used = !!db.prepare('SELECT 1 FROM invite_codes WHERE code = ? AND used_by IS NOT NULL').get(row.invite_code)
        || !!db.prepare('SELECT 1 FROM members WHERE public_key = ? AND invite_code = ? COLLATE NOCASE').get(row.pubkey, row.invite_code);
    if (used || (expiresAt !== null && expiresAt > now)) return { kind: 'invited', row, expiresAt };
    return { kind: 'free' };
}

// ── The applicant ────────────────────────────────────────────────────────────────────────────────────────────────

/** `rate_limited`: this address's knocks today. `busy`: a node-wide ceiling, whichever (the applicant did nothing). */
export type KnockRefusal =
    'already_member' | 'account_closed' | 'key_invalidated' | 'knock_open' | 'knock_approved' | 'knock_cancelled' | 'rate_limited' | 'busy';

export interface KnockInput {
    /** The key that signed the knock, lower-case hex. Never a body field. */
    pubkey: string;
    callsign: string;
    message: string;
    avatar: string | null;
    fromNode: string | null;
    /** The limiter's key for the address it came from (client-ip.ts `clientLimiterKey`). */
    address: string;
    /** The post and the member whose shared link it came with (peek-tickets.ts peekProvenance), or null for a plain knock. */
    via?: { postId: string; sharer: string } | null;
    /** Its forum posts with their proofs, as `join_requests.forum_posts` keeps them (forum-ask-posts.ts knockForumPosts), or null. */
    forumPosts?: string | null;
}

export type KnockOutcome =
    | { ok: true; id: string; reopened: boolean }
    | { ok: false; reason: KnockRefusal };

/**
 * Why this key can't knock at all, whatever its knocks: already a member, a closed account, or a replaced key. A
 * visitor's row is no member (alreadyJoined): it knocks like anyone new, and the invite that answers it makes that row
 * a member's.
 */
export function knockerRefusal(pubkey: string): 'already_member' | 'account_closed' | 'key_invalidated' | null {
    const member = getMember(db, pubkey);
    if (member && alreadyJoined(db, pubkey)) return member.status === 'pruned' ? 'account_closed' : 'already_member';
    if (openJoinKeyInvalidated(pubkey)) return 'key_invalidated';
    return null;
}

let lastCeilingAlertUtcDay: string | null = null;

export function _resetKnockCeilingAlertForTests(): void {
    lastCeilingAlertUtcDay = null;
}

function maybeAlertKnockCeiling(now: number): void {
    const todayUtc = new Date(now).toISOString().slice(0, 10);
    if (lastCeilingAlertUtcDay === todayUtc) return;
    lastCeilingAlertUtcDay = todayUtc;
    const madeToday = (db.prepare('SELECT COUNT(*) AS n FROM join_requests WHERE created_at >= ?').get(iso(now - DAY_MS)) as { n: number }).n;
    const openRecently = (db.prepare(`SELECT COUNT(*) AS n FROM join_requests WHERE ${LISTED}`)
        .get(iso(now - KNOCK_RULES.openCountedDays * DAY_MS)) as { n: number }).n;
    const detail = `${madeToday} requests to join in the last 24 hours (ceiling ${KNOCK_RULES.perNodePerDay}), ${openRecently} open (cap ${KNOCK_RULES.openAtOnce}): new requests turned away as busy.`;
    logger.warn('SYS', `🚪 Requests to join ceiling reached: ${detail}`);
    void import('../services/alerts.js').then((alerts) => alerts.raiseOnce('knock.busy', detail)).catch(() => { });
}

/**
 * Record a knock, or say why not. Every check runs here in one transaction with the write, so two knocks from one key
 * at once can't both land (the partial unique index is the backstop).
 */
export function submitKnock(input: KnockInput, now = Date.now()): KnockOutcome {
    const pubkey = input.pubkey.toLowerCase();
    const incomingBytes = incomingPhotoBytes(input.avatar);
    if (incomingBytes > 0) assertMayStorePhotoBytes(pubkey, incomingBytes, now);
    forgetOldJoinAddresses(now);
    const ipHash = knockAddressHash(input.address);
    try {
        const res = db.transaction((): KnockOutcome => {
            const refusal = knockerRefusal(pubkey);
            if (refusal) return { ok: false, reason: refusal };
            const standing = standingOf(latestKnock(pubkey), now);
            if (standing.kind === 'waiting') return { ok: false, reason: 'knock_open' };
            if (standing.kind === 'invited') return { ok: false, reason: 'knock_approved' };
            if (standing.kind === 'cancelled') return { ok: false, reason: 'knock_cancelled' };
            const fromAddress = (db.prepare('SELECT COUNT(*) AS n FROM join_requests WHERE ip_hash = ? AND created_at >= ?')
                .get(ipHash, iso(now - DAY_MS)) as { n: number }).n;
            if (fromAddress >= KNOCK_RULES.perAddressPerDay) return { ok: false, reason: 'rate_limited' };
            // The node-wide ceilings, refused with one answer. A reopened knock is dated now, so it counts.
            const madeToday = (db.prepare('SELECT COUNT(*) AS n FROM join_requests WHERE created_at >= ?').get(iso(now - DAY_MS)) as { n: number }).n;
            const openRecently = (db.prepare(`SELECT COUNT(*) AS n FROM join_requests WHERE ${LISTED}`)
                .get(iso(now - KNOCK_RULES.openCountedDays * DAY_MS)) as { n: number }).n;
            if (madeToday >= KNOCK_RULES.perNodePerDay || openRecently >= KNOCK_RULES.openAtOnce) {
                return { ok: false, reason: 'busy' };
            }

            const at = iso(now);
            const viaPost = input.via?.postId ?? null;
            const viaSharer = input.via ? input.via.sharer.toLowerCase() : null;
            const forumPosts = input.forumPosts ?? null;
            if (standing.kind === 'lapsed') {
                db.prepare(`UPDATE join_requests SET callsign = ?, message = ?, avatar = ?, from_node = ?, created_at = ?, ip_hash = ?, updated_at = ?,
                                via_post_id = ?, via_sharer_pubkey = ?, forum_posts = ?
                            WHERE id = ? AND status = 'pending'`)
                    .run(input.callsign, input.message, input.avatar, input.fromNode, at, ipHash, at, viaPost, viaSharer, forumPosts, standing.row.id);
                if (input.avatar) keepNewestPhotos(now);
                return { ok: true, id: standing.row.id, reopened: true };
            }
            const id = crypto.randomUUID();
            db.prepare(`INSERT INTO join_requests (id, pubkey, callsign, message, avatar, from_node, status, created_at, ip_hash, updated_at, via_post_id, via_sharer_pubkey, forum_posts)
                        VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)`)
                .run(id, pubkey, input.callsign, input.message, input.avatar, input.fromNode, at, ipHash, at, viaPost, viaSharer, forumPosts);
            if (input.avatar) keepNewestPhotos(now);
            return { ok: true, id, reopened: false };
        })();
        if (!res.ok && res.reason === 'busy') {
            maybeAlertKnockCeiling(now);
        }
        if (res.ok && incomingBytes > 0) recordStoredPhotoBytes(pubkey, incomingBytes, now);
        return res;
    } catch (e: any) {
        // Another knock from this key landed between the check and the write.
        if (String(e?.code ?? '').startsWith('SQLITE_CONSTRAINT') && /join_requests\.pubkey/.test(String(e?.message))) {
            return { ok: false, reason: 'knock_open' };
        }
        throw e;
    }
}

/**
 * What the applicant's app reads (`GET /api/join/knock/status`). A decline in its block reads as `pending`. `member`:
 * the yes has been used, and the key is a member here now (DESIGN-global-yes-join-fable.md §2.1, slice Y1), so a page
 * that holds the account at another address, and the phone's Find card, can drop the yes. Beside `approved` only, and
 * never a new status value: an older app reads an unknown one as `pending`, and ignores the field.
 */
export type KnockStatusAnswer =
    | { status: 'none' }
    | { status: 'pending' }
    | { status: 'approved'; invite: string; expiresAt: string | null; member?: true };

export function knockStatusFor(pubkey: string, now = Date.now()): KnockStatusAnswer {
    const key = pubkey.toLowerCase();
    // A key a re-key replaced is told nothing, least of all an invite (the route refuses it before this).
    if (openJoinKeyInvalidated(key)) return { status: 'none' };
    const standing = standingOf(latestKnock(key), now);
    switch (standing.kind) {
        case 'waiting': return { status: 'pending' };
        case 'invited': {
            // A member here: a row that isn't a visitor's, and not a closed account (which joined once, and is no member).
            const member = getMember(db, key);
            const joined = !!member && member.status !== 'pruned' && alreadyJoined(db, key);
            return {
                status: 'approved', invite: standing.row.invite_code!, expiresAt: standing.expiresAt === null ? null : iso(standing.expiresAt),
                ...(joined ? { member: true as const } : {}),
            };
        }
        default: return { status: 'none' };
    }
}

/**
 * Whether this key may keep a browser for "Tell me when they answer" (routes/web-push.ts, DESIGN-web-notifications-fable.md
 * §2.2): `open`, a request members can still answer; `held`, a decline still in its block, which the applicant is answered
 * exactly as an open one (a no is never a message) and for which nothing is kept, since nothing will be sent; `none`,
 * anything else (no request, lapsed, cancelled, approved, a member, a closed account or a replaced key).
 */
export function askerStanding(pubkey: string, now = Date.now()): 'open' | 'held' | 'none' {
    const key = pubkey.toLowerCase();
    if (knockerRefusal(key)) return 'none';
    const standing = standingOf(latestKnock(key), now);
    if (standing.kind !== 'waiting') return 'none';
    return standing.row.status === 'pending' ? 'open' : 'held';
}

/**
 * The applicant takes back their request ("Cancel my request", POST /api/join/knock/cancel). An open one is closed:
 * members no longer see it, and the key may ask again `cancelBlockHours` after (standingOf). A declined one still in its
 * block is answered the same and left as it is: the applicant can't tell it from an open one (a decline is never a
 * message), Cancel doesn't tell them either, and the decline keeps its block. Anything else: nothing open to cancel.
 */
export function cancelKnock(pubkey: string, now = Date.now()): { ok: true } | { ok: false; reason: 'not_found' } {
    const standing = standingOf(latestKnock(pubkey.toLowerCase()), now);
    if (standing.kind !== 'waiting') return { ok: false, reason: 'not_found' };
    if (standing.row.status === 'pending') {
        const at = iso(now);
        db.prepare(`UPDATE join_requests SET status = 'cancelled', decided_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'`)
            .run(at, at, standing.row.id);
    }
    // The browser it asked to be told on goes with it (engine/web-push-subscriptions.ts), and its phone (W4).
    dropAskerSubscriptionsOf(standing.row.pubkey);
    dropAskerPhonesOf(standing.row.pubkey);
    return { ok: true };
}

/**
 * The phone of a key with no row here, gone (web push W4: the waiting phone registers its token under the key that asked;
 * routes/community.ts POST /api/push-tokens): its request was cancelled or declined, so nothing will be sent to it. Only
 * while the key has no row: a member's and a visitor's phones are theirs. Such rows never travel
 * (engine/replication-manifest.ts MEMBERS_OWN), so no tombstone is written. How many went.
 */
export function dropAskerPhonesOf(pubkey: string): number {
    return deletePlainRows('push_tokens', 'public_key = ? AND NOT EXISTS (SELECT 1 FROM members m WHERE m.public_key = push_tokens.public_key)',
        pubkey.toLowerCase());
}

// ── The members ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface OpenKnock {
    id: string;
    /** The applicant's key, which the invite will admit. */
    pubkey: string;
    callsign: string;
    message: string;
    avatar: string | null;
    fromNode: string | null;
    createdAt: string;
    /** The listing it came after and the member who shared it outside ("Where it came from", above), or null. */
    via: { title: string; sharer: string } | null;
    /** Up to three of their posts on the worldwide forum, each with the proof made of it ("Forum posts", above), or null. */
    forum: KnockForum | null;
}

/**
 * The line a knock's provenance reads as, or null: the post's title as it is now, only while it is still this community's
 * own post for everyone here (not taken down, hidden by reports, or a group's or a direct one), and the sharer's name,
 * only while they are still a member here (alreadyJoined: not a visitor's row, not closed). Anything else, and the line
 * goes: it names nothing a member could not see.
 */
function viaLine(r: Pick<KnockRow, 'via_post_id' | 'via_sharer_pubkey'>): { title: string; sharer: string } | null {
    if (!r.via_post_id || !r.via_sharer_pubkey) return null;
    const post = db.prepare(`SELECT title FROM posts WHERE id = ? AND active = 1 AND origin_node IS NULL AND hidden_by_reports_at IS NULL AND type != 'knowledge'
                               AND (audience_scope IS NULL OR audience_scope = 'public')`).get(r.via_post_id) as { title: string | null } | undefined;
    const title = post?.title?.trim();
    if (!title || !alreadyJoined(db, r.via_sharer_pubkey)) return null;
    const sharer = getMember(db, r.via_sharer_pubkey);
    const name = sharer && sharer.status !== 'pruned' ? sharer.callsign?.trim() : '';
    return name ? { title, sharer: name } : null;
}

/** Open knocks from keys that are neither members here nor replaced by a re-key: newest first, and how many in all. */
export function listOpenKnocks(limit: number, offset: number, now = Date.now()): { knocks: OpenKnock[]; total: number } {
    const total = listedCount(now);
    const rows = db.prepare(`SELECT * FROM join_requests WHERE ${LISTED} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
        .all(openSince(now), limit, offset) as KnockRow[];
    return {
        knocks: rows.map((r) => ({
            id: r.id, pubkey: r.pubkey, callsign: r.callsign, message: r.message, avatar: r.avatar, fromNode: r.from_node, createdAt: r.created_at,
            via: viaLine(r),
            forum: knockForumOf(r.forum_posts),
        })),
        total,
    };
}

/** How many knocks are open, for the operator's Settings (shown beside the switch, on or off). */
export function openKnockCount(now = Date.now()): number {
    return listOpenKnocks(0, 0, now).total;
}

/**
 * The open knocks someone can act on: none while the `knocks` switch is off, when every /api/join/knock route answers
 * 404 feature_off and no screen can list or answer them. The admin queue, Home's line, the manager's count and the
 * 7-day alert count these; only the operator's Settings, beside the switch, counts every open one (#2523 review).
 */
export function actionableKnockCount(now = Date.now()): number {
    return getProfileSwitches().knocks ? openKnockCount(now) : 0;
}

/** openKnocksWaitingDays, for the same callers: none while the `knocks` switch is off (see actionableKnockCount). */
export function actionableKnocksWaitingDays(minDays: number, now = Date.now()): number {
    return getProfileSwitches().knocks ? openKnocksWaitingDays(minDays, now) : 0;
}

/**
 * How many open knocks have been waiting for at least `minDays` (e.g. 3 days for members door, 7 days for alerts).
 */
export function openKnocksWaitingDays(minDays: number, now = Date.now()): number {
    const cutoff = iso(now - minDays * DAY_MS);
    const maxAge = iso(now - KNOCK_RULES.openDays * DAY_MS);
    return (db.prepare(`
        SELECT COUNT(*) AS n FROM join_requests
        WHERE status = 'pending' AND created_at <= ? AND created_at >= ?
        AND NOT EXISTS (SELECT 1 FROM members m WHERE m.public_key = join_requests.pubkey AND (m.is_visitor = 0 OR m.status = 'pruned'))
        AND NOT EXISTS (SELECT 1 FROM invalidated_keys i WHERE i.public_key = join_requests.pubkey)
    `).get(cutoff, maxAge) as { n: number }).n;
}

/**
 * How promptly the community answers requests to join, as the directory push carries it (design §5.6). A request is
 * judged once it has had its chance: answered (either way), or still open past `answerDays`. One only hours or days old
 * is neither an answer nor a miss yet, so a burst of new requests never marks a community that answers as one that
 * doesn't. Cancelled ones are never judged; nor is an open one whose key joined another way or was replaced (it can't be
 * answered).
 */
export const KNOCK_ANSWER_RULES = {
    /** How far back requests are judged. */
    windowDays: 90,
    /** Answered within this many days is answered on time; open past it, a miss. */
    answerDays: 7,
    /** An open request older than this says the community isn't answering. */
    staleOpenDays: 14,
    /** Nothing is said until this many requests have been judged. */
    minJudged: 3,
    /** 'week' when at least this share was answered on time (and none is stale). */
    weekShare: 0.8,
    /** 'none' when fewer than this share was answered at all (or one is stale). */
    noneShare: 0.5,
    /**
     * 'none' sorts the community after those that answer (directory-cache.ts listCommunities), so it is published only
     * once the measure has said it this long without a break; until then the push says 'slow' ("hasn't answered requests
     * lately" too, without the demotion). The operator page promises the 60 days.
     */
    noneHoldDays: 60,
} as const;

export type KnockAnswers = 'week' | 'slow' | 'none';

/**
 * This node's own measure, over its last {@link KNOCK_ANSWER_RULES}.windowDays: null until `minJudged` requests were
 * judged; 'none' when an open one is older than `staleOpenDays` or fewer than `noneShare` of those judged were answered;
 * 'week' when at least `weekShare` were answered within `answerDays`; else 'slow'. What the directory is told is
 * {@link knockAnswersForDirectory}, which holds 'none' back for `noneHoldDays`.
 */
export function measureKnockAnswers(now = Date.now()): KnockAnswers | null {
    const R = KNOCK_ANSWER_RULES;
    const rows = db.prepare(`
        SELECT created_at, status, decided_at FROM join_requests
        WHERE created_at >= ? AND status IN ('pending', 'approved', 'declined')
        AND NOT (
            status = 'pending' AND (
                EXISTS (SELECT 1 FROM members m WHERE m.public_key = join_requests.pubkey AND (m.is_visitor = 0 OR m.status = 'pruned'))
                OR EXISTS (SELECT 1 FROM invalidated_keys i WHERE i.public_key = join_requests.pubkey)
            )
        )
    `).all(iso(now - R.windowDays * DAY_MS)) as Pick<KnockRow, 'created_at' | 'status' | 'decided_at'>[];

    let judged = 0;
    let answered = 0;
    let onTime = 0;
    let stale = false;
    for (const r of rows) {
        if (r.status === 'pending') {
            const waited = ageMs(r.created_at, now);
            // Still within its chance: not judged.
            if (waited <= R.answerDays * DAY_MS) continue;
            judged++;
            if (waited > R.staleOpenDays * DAY_MS) stale = true;
            continue;
        }
        judged++;
        answered++;
        if (r.decided_at && Date.parse(r.decided_at) - Date.parse(r.created_at) <= R.answerDays * DAY_MS) onTime++;
    }
    if (judged < R.minJudged) return null;
    if (stale || answered / judged < R.noneShare) return 'none';
    if (onTime / judged >= R.weekShare) return 'week';
    return 'slow';
}

/** node_config: when this server's measure began saying 'none' without a break (ISO), or no row. */
export const KNOCK_ANSWERS_NONE_SINCE_KEY = 'knockAnswersNoneSince';

/**
 * What the directory push says ({@link measureKnockAnswers}, with 'none' held back): the first time the measure says
 * 'none' is written down, and until it has said so for `noneHoldDays` the push says 'slow'. Any other answer clears it,
 * so the hold starts again. Per server: a standby that takes over starts its own count, which only delays the demotion.
 */
export function knockAnswersForDirectory(now = Date.now()): KnockAnswers | null {
    const measured = measureKnockAnswers(now);
    const row = db.prepare('SELECT value FROM node_config WHERE key = ?').get(KNOCK_ANSWERS_NONE_SINCE_KEY) as { value: string } | undefined;
    if (measured !== 'none') {
        if (row) db.prepare('DELETE FROM node_config WHERE key = ?').run(KNOCK_ANSWERS_NONE_SINCE_KEY);
        return measured;
    }
    const since = row ? Date.parse(row.value) : NaN;
    if (!Number.isFinite(since) || since > now) {
        db.prepare('INSERT INTO node_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
            .run(KNOCK_ANSWERS_NONE_SINCE_KEY, iso(now));
        return 'slow';
    }
    return now - since >= KNOCK_ANSWER_RULES.noneHoldDays * DAY_MS ? 'none' : 'slow';
}

/**
 * Notifies active owners and admins (and opted-in members if door !== 'admins') of an incoming knock. `sharer`: the member
 * whose link shared outside it came with ("Where it came from", above), told by their own push instead, with fixed words
 * and no name, on any door (where only admins answer, they see the count only), and only while still an active member.
 * It is about a listing they shared, so it goes under their listings' switch (`marketplace`, on unless they turned it
 * off), not "Requests to join", which a member must opt in to; an owner or admin is told whatever their switch says, as
 * for any request (state-engine.ts dispatchPushNotification). The post's author is told nothing of it.
 */
export function notifyKnockReceived(_now = Date.now(), sharer: string | null = null): void {
    const adminRows = db.prepare(`
        SELECT nr.member_pubkey AS pk
        FROM node_roles nr
        JOIN members m ON m.public_key = nr.member_pubkey
        WHERE nr.role IN ('owner', 'admin') AND m.status = 'active' AND m.is_visitor = 0
    `).all() as { pk: string }[];
    const adminPks = adminRows.map(r => r.pk);

    let memberPks: string[] = [];
    if (getDoor() !== 'admins') {
        const memberRows = db.prepare(`
            SELECT mp.public_key AS pk
            FROM member_preferences mp
            JOIN members m ON m.public_key = mp.public_key
            WHERE mp.pref_key = 'notify_knocks' AND mp.pref_value = 'true' AND m.status = 'active' AND m.is_visitor = 0
        `).all() as { pk: string }[];
        memberPks = memberRows.map(r => r.pk);
    }

    const sharerKey = sharer
        && db.prepare(`SELECT 1 FROM members WHERE public_key = ? AND status = 'active' AND is_visitor = 0`).get(sharer.toLowerCase())
        ? sharer.toLowerCase() : null;
    let sharerTold = false;
    if (sharerKey) {
        try {
            sharerTold = deliverPushNotices([sharerKey], 'SYSTEM', 'BeanPool', 'Someone asked to join after a listing you shared.',
                { screen: 'shared-outside' }, 'marketplace', 'community.knock-shared').told > 0;
        } catch { }
    }

    // One notice per person for one request: a sharer told by their own has theirs, on their phone or, with no phone, on
    // their bell (web notifications W0). One whose wasn't kept (their listings' switch off) stays on the plain one if it
    // is theirs to get, as for any member.
    const recipients = Array.from(new Set([...adminPks, ...memberPks])).filter(pk => !(sharerTold && pk === sharerKey));
    if (recipients.length === 0) return;

    try {
        dispatchPushNotification(
            recipients,
            'SYSTEM',
            'BeanPool',
            'Someone asked to join your community.',
            { screen: 'people' },
            'knocks',
            'community.knock',
        );
    } catch { }
}

export type AnswerRefusal = 'not_found' | 'answered' | 'lapsed' | 'already_member' | 'key_invalidated' | 'admins_only';

export type AnswerOutcome =
    | { ok: true; knockId: string; status: 'approved'; invite: { code: string; expiresAt: string; vouchAmount?: number } }
    | { ok: true; knockId: string; status: 'declined' }
    | { ok: false; reason: AnswerRefusal };

/** The checks both answers make, on the row as it is inside the answer's transaction. */
function answerable(id: string, now: number): { row: KnockRow } | { reason: AnswerRefusal } {
    const row = db.prepare('SELECT * FROM join_requests WHERE id = ?').get(id) as KnockRow | undefined;
    if (!row) return { reason: 'not_found' };
    if (row.status !== 'pending') return { reason: 'answered' };
    if (!isOpen(row, now)) return { reason: 'lapsed' };
    // They joined some other way meanwhile (a member's invite): there is nothing left to answer. A visitor's row (a
    // member messaged them, or sent them Beans) hasn't joined.
    if (alreadyJoined(db, row.pubkey)) return { reason: 'already_member' };
    // A key a re-key replaced. A re-key moves the knock with the member (`moveKnocks`), so this is the second lock: an
    // invite for the old key would let it back in as a second member, the thing the re-key was for stopping.
    if (openJoinKeyInvalidated(row.pubkey)) return { reason: 'key_invalidated' };
    return { row };
}

/**
 * "Invite": `member` (the signer, a member here, checked by the route) makes an invite for the applicant's key, and
 * the knock records it and who. Both writes commit together or not at all.
 */
/**
 * What an admin's answer may add (community modes slice 3): `entry`, a names-list entry their phone sealed as slice 2 does
 * (id, ciphertext, key id: never the name), added and bound in the same step; or `entryId`, an entry already on the list.
 * The invite is then bound to it (engine/names-list.ts assertMayBindInvite), and redeeming it confirms the knocker.
 */
export interface KnockNamesBinding {
    entry?: { id?: unknown; ciphertext?: unknown; keyId?: unknown };
    entryId?: unknown;
}

/**
 * `vouchAmount`: a vouch the invite carries, from the answering member's own budget, as on any invite (engine/vouchers.ts;
 * amend2 §4, the design §2's "answering a request to join"); a refused vouch throws its VoucherError, and nothing commits.
 * An invite bound to a names-list entry carries it too (Marty, 8 Nov, amend3 Q1): confirmed on joining, they get the known
 * floor and the vouch, which add up on their floor.
 */
export function approveKnock(id: string, member: string, now = Date.now(), names?: KnockNamesBinding, vouchAmount?: unknown): AnswerOutcome {
    let asker: string | null = null;
    const outcome = db.transaction((): AnswerOutcome => {
        // Where only admins invite (config/door.ts), a member who is no owner or admin answers nothing, before the
        // knock is looked at: the invite below would be refused just the same.
        if (!mayInviteHere(member)) return { ok: false, reason: 'admins_only' };
        const found = answerable(id, now);
        if ('reason' in found) return { ok: false, reason: found.reason };
        // A binding asked for: the names list's own rules, each refusal a NamesListError thrown, so nothing commits (the
        // entry included). Holders reconciled first, as every names-list route does.
        let entryId: string | undefined;
        if (names?.entry !== undefined || names?.entryId !== undefined) {
            reconcileHolders();
            assertNamesAdmin(member);
            entryId = names.entry !== undefined ? addEntry(member, names.entry).id : String(names.entryId);
        }
        const invite = generateInvite(member, found.row.pubkey, undefined, entryId, vouchAmount);
        // generateInvite refuses only a key that isn't a member here (isNodeMember), which the route has ruled out. Thrown, so nothing commits.
        if (!invite) throw new Error('knock approval: the invite could not be made');
        db.prepare(`UPDATE join_requests SET status = 'approved', decided_by = ?, decided_at = ?, invite_code = ?, updated_at = ?
                    WHERE id = ? AND status = 'pending'`)
            .run(member, invite.createdAt, invite.code, invite.createdAt, id);
        asker = found.row.pubkey;
        const expires = Date.parse(invite.createdAt) + INVITE_LIFETIME_MS;
        // The vouch the invite carries, only when it carries one: the answer says what was made, never what was asked.
        return { ok: true, knockId: id, status: 'approved', invite: { code: invite.code, expiresAt: iso(expires), ...(invite.vouchAmount ? { vouchAmount: invite.vouchAmount } : {}) } };
    })();
    if (outcome.ok && outcome.status === 'approved' && asker) tellAskerAnswered(asker, member, Date.parse(outcome.invite.expiresAt));
    return outcome;
}

/**
 * After a yes is committed: `join.answered` to the browser the applicant asked to be told on (W1) and to the phone that
 * registered under the key while waiting (W4), if any, with the fixed sentence and a signed notice, for as long as the
 * invite works (joinAnsweredTtl). A decline sends nothing: it reads as waiting, by design. Never throws: the yes stands,
 * and the waiting page reads it anyway.
 */
function tellAskerAnswered(asker: string, member: string, inviteExpiresAt: number): void {
    try {
        dispatchPushNotification([asker], member, 'Your request to join was answered', '', { door: 'ask' }, 'knocks', 'join.answered', false,
            { ttlSeconds: joinAnsweredTtl(inviteExpiresAt) });
    } catch (e) {
        console.warn('[Knocks] Could not tell the applicant of the yes (it stands):', (e as Error)?.message || e);
    }
}

/** "Not now": declined, by `member`. Nothing reaches the applicant; their status reads `pending` for the block. */
export function declineKnock(id: string, member: string, now = Date.now()): AnswerOutcome {
    return db.transaction((): AnswerOutcome => {
        // "Not now" is an answer too: where only admins invite, only they give it (approveKnock).
        if (!mayInviteHere(member)) return { ok: false, reason: 'admins_only' };
        const found = answerable(id, now);
        if ('reason' in found) return { ok: false, reason: found.reason };
        const at = iso(now);
        db.prepare(`UPDATE join_requests SET status = 'declined', decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'`)
            .run(member, at, at, id);
        // Nothing will be sent to it now: the browser it asked to be told on goes (engine/web-push-subscriptions.ts), and
        // its phone (W4).
        dropAskerSubscriptionsOf(found.row.pubkey);
        dropAskerPhonesOf(found.row.pubkey);
        return { ok: true, knockId: id, status: 'declined' };
    })();
}

/**
 * A prune, or the member deleting their own account: what they wrote when they knocked goes (the name, the message,
 * the picture, where they came from). The record stays, so the invite it names still admits only their key. By the
 * member's key: a re-key has moved their knocks to it (`moveKnocks`).
 */
export function scrubKnocksOf(pubkey: string): void {
    // Knocks are kept under the one spelling of a key (engine/member-key.ts). A row a door stored under another spelling
    // before that rule (pruned by its exact key) has none, and lower-casing its key would scrub the knock of the member
    // whose key it is.
    if (!isMemberKeySpelling(pubkey) && db.prepare('SELECT 1 FROM members WHERE public_key = ?').get(pubkey)) return;
    db.prepare(`UPDATE join_requests SET callsign = 'Deleted Member', message = '', avatar = NULL, from_node = NULL,
                    via_post_id = NULL, via_sharer_pubkey = NULL, forum_posts = NULL, updated_at = ?
                WHERE pubkey = ? AND (callsign != 'Deleted Member' OR message != '' OR avatar IS NOT NULL OR from_node IS NOT NULL
                    OR via_post_id IS NOT NULL OR via_sharer_pubkey IS NOT NULL OR forum_posts IS NOT NULL)`)
        .run(iso(Date.now()), pubkey.toLowerCase());
}

/**
 * A re-key (`completeRekey`, engine/member-wizards.ts, inside its transaction): the member's knocks, and the knocks
 * they answered, move from the old key to the new one, stamped at `at` so a standby gets the move (see "A re-key",
 * above). One knock per key may be open: when the new key has an open one too (the new phone asked to join before the
 * operator re-keyed), the old key's is closed first, declined by nobody (no `decided_by`). The key is a member's now,
 * so neither is ever answered.
 */
export function moveKnocks(oldKey: string, newKey: string, at: string): void {
    const from = oldKey.toLowerCase();
    const to = newKey.toLowerCase();
    db.transaction(() => {
        db.prepare(`UPDATE join_requests SET status = 'declined', decided_at = ?, updated_at = ?
                    WHERE pubkey = ? AND status = 'pending' AND EXISTS (SELECT 1 FROM join_requests o WHERE o.pubkey = ? AND o.status = 'pending')`)
            .run(at, at, from, to);
        db.prepare('UPDATE join_requests SET pubkey = ?, updated_at = ? WHERE pubkey = ?').run(to, at, from);
        db.prepare('UPDATE join_requests SET decided_by = ?, updated_at = ? WHERE decided_by = ?').run(to, at, from);
        // A knock that came with a link the member shared outside names the sharer by the key they hold now.
        db.prepare('UPDATE join_requests SET via_sharer_pubkey = ?, updated_at = ? WHERE via_sharer_pubkey = ?').run(to, at, from);
    })();
}

// ── The tidy-up ──────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Something on a row that no screen and no rule will read again: anything the applicant sent (a prune's scrub leaves
 * the name 'Deleted Member', which is not theirs), and who declined it. Who approved one is read again: a standby
 * makes the invite in that member's name.
 */
const UNREAD = `(callsign NOT IN ('', 'Deleted Member') OR message != '' OR avatar IS NOT NULL OR from_node IS NOT NULL
    OR via_post_id IS NOT NULL OR via_sharer_pubkey IS NOT NULL OR forum_posts IS NOT NULL OR (status = 'declined' AND decided_by IS NOT NULL))`;

/**
 * The stamp for something taken off a row (by the tidy-up or the photo limit): later than the row's own stamp, even in
 * the millisecond it was written or answered, because a standby keeps its copy on a tie and would keep what went.
 */
function laterStamp(updatedAt: string, now: number): string {
    const stamped = Date.parse(updatedAt);
    return iso(Number.isFinite(stamped) && stamped >= now ? stamped + 1 : now);
}

/**
 * The photo limit (see "Limits", above): the newest KNOCK_RULES.photosKept open knocks with a photo, in the members'
 * list's order, keep it, and every other row's photo goes; the rest of the row stays. (A row off the list loses the
 * rest at the next tidy-up.) Stamped, so a standby's copy loses it too. Returns how many rows lost one.
 */
function keepNewestPhotos(now: number): number {
    const older = db.prepare(`SELECT id, updated_at FROM join_requests WHERE avatar IS NOT NULL AND id NOT IN (
                                  SELECT id FROM join_requests WHERE ${LISTED} AND avatar IS NOT NULL
                                  ORDER BY created_at DESC, id DESC LIMIT ?)`)
        .all(openSince(now), KNOCK_RULES.photosKept) as { id: string; updated_at: string }[];
    const drop = db.prepare('UPDATE join_requests SET avatar = NULL, updated_at = ? WHERE id = ?');
    for (const row of older) drop.run(laterStamp(row.updated_at, now), row.id);
    return older.length;
}

/**
 * See "What is kept", above: clear what was sent in every knock the members' list no longer shows, and delete every
 * row past each of its windows, with its tombstone, in one transaction; and keep the photo limit, which a knock keeps
 * already. On the main server only (`startTidyingKnocks`). `cleared` counts the rows that lost anything.
 */
export function tidyKnocks(now = Date.now()): { cleared: number; deleted: number } {
    const daysAgo = (days: number) => iso(now - days * DAY_MS);
    return db.transaction(() => {
        const past = db.prepare(`SELECT id FROM join_requests
                                 WHERE (status = 'pending' AND created_at < ?)
                                    OR (status = 'declined' AND decided_at < ?)
                                    OR (status = 'approved' AND decided_at < ?)
                                    OR (status = 'cancelled' AND decided_at < ?)`)
            .all(daysAgo(KNOCK_RULES.openDays + KNOCK_RULES.lapsedKeptDays), daysAgo(KNOCK_RULES.declineBlockDays), iso(now - INVITE_LIFETIME_MS), daysAgo(KNOCK_RULES.declineBlockDays)) as { id: string }[];
        const remove = db.prepare('DELETE FROM join_requests WHERE id = ?');
        for (const { id } of past) {
            remove.run(id);
            writeTombstone('join_requests', id);
        }
        const unread = db.prepare(`SELECT id, updated_at FROM join_requests WHERE ${UNREAD} AND NOT (${LISTED})`)
            .all(openSince(now)) as { id: string; updated_at: string }[];
        const clear = db.prepare(`UPDATE join_requests SET callsign = '', message = '', avatar = NULL, from_node = NULL,
                                      via_post_id = NULL, via_sharer_pubkey = NULL, forum_posts = NULL,
                                      decided_by = CASE WHEN status = 'approved' THEN decided_by END, updated_at = ?
                                  WHERE id = ?`);
        for (const row of unread) clear.run(laterStamp(row.updated_at, now), row.id);
        // "Tell me when they answer" (engine/web-push-subscriptions.ts): a browser whose key has neither a request members
        // can still answer, nor a yes whose invite still works, nor joined is let go (a lapse; a replaced key too).
        db.prepare(`DELETE FROM web_push_subscriptions WHERE kind = 'asker' AND (
                        EXISTS (SELECT 1 FROM invalidated_keys i WHERE i.public_key = web_push_subscriptions.public_key)
                        OR (NOT EXISTS (SELECT 1 FROM members m WHERE m.public_key = web_push_subscriptions.public_key AND m.is_visitor = 0 AND m.status != 'pruned')
                            AND NOT EXISTS (SELECT 1 FROM join_requests j WHERE j.pubkey = web_push_subscriptions.public_key
                                AND ((j.status = 'pending' AND j.created_at >= ?) OR (j.status = 'approved' AND j.decided_at >= ?)))))`)
            .run(openSince(now), iso(now - INVITE_LIFETIME_MS));
        // The waiting phone's token (web push W4) by the same rule: a key with no row here keeps it only while its request
        // is open or its yes still works (routes/community.ts POST /api/push-tokens). Those rows never travel: no tombstone.
        deletePlainRows('push_tokens', `NOT EXISTS (SELECT 1 FROM members m WHERE m.public_key = push_tokens.public_key)
                AND (EXISTS (SELECT 1 FROM invalidated_keys i WHERE i.public_key = push_tokens.public_key)
                    OR NOT EXISTS (SELECT 1 FROM join_requests j WHERE j.pubkey = push_tokens.public_key
                        AND ((j.status = 'pending' AND j.created_at >= ?) OR (j.status = 'approved' AND j.decided_at >= ?))))`,
            openSince(now), iso(now - INVITE_LIFETIME_MS));
        // A member's browsers (web push W2) go once the key is no member here (removed, replaced).
        dropLapsedMemberBrowsers();
        return { cleared: unread.length + keepNewestPhotos(now), deleted: past.length };
    })();
}

let tidyTimer: ReturnType<typeof setInterval> | null = null;

/**
 * The tidy-up on a timer, on the main server only: a standby takes the clearing and the deletions from its copy, and
 * one that takes over starts tidying at the next tick. Started by the HTTPS server beside the address sweep; calling it
 * again restarts it with the new period, which is how the test drives it.
 */
export function startTidyingKnocks(everyMs = 60_000): void {
    if (tidyTimer) clearInterval(tidyTimer);
    tidyTimer = setInterval(() => {
        if (getNodeRole() !== 'primary') return;
        try { tidyKnocks(); } catch (e) { console.warn('[Knocks] could not tidy the requests to join:', (e as Error)?.message || e); }
    }, everyMs);
    tidyTimer.unref?.();
}

// ── What travels ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface KnockMerge { written: number; kept: number; removed: number; invitesMade: number; invalid: number }

const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const isNullableText = (v: unknown, max: number) => v === null || v === undefined || isText(v, max);
const STATUSES = new Set<string>(['pending', 'approved', 'declined', 'cancelled']);

/**
 * The main server's knocks as a copy carries them (SyncPayload.joinRequests), merged into this standby's database in
 * one transaction, oldest change first (so a key's decided knock is written before the newer one that replaced it,
 * which the one-open-knock index needs). A row is written when it is new here or newer than the copy here. The invite an
 * approved row names comes as the main server's own row, with the rest of its invites (a plain table, engine/plain-tables.ts).
 * Only from a main server older than that (`invitesCopied` false) does the standby make it, when it has no such code:
 * the same code, by the member who approved it, for the applicant's key, dated at the approval, since a server that takes
 * over must not tell the applicant about an invite it cannot redeem. A row this database has a tombstone for was
 * deleted by the main server's tidy-up, and ids are never used again, so a copy that still carries it is older: it stays
 * deleted (`removed`). The import applies the copy's own `join_requests` tombstones before calling this
 * (engine/sync.ts), so a key's deleted knock is gone before its newer one arrives. A malformed row, or one this
 * database refuses, is left out and counted; it never fails the copy it came in.
 */
export function mergeReplicatedKnocks(rows: unknown, invitesCopied = false): KnockMerge {
    const merge: KnockMerge = { written: 0, kept: 0, removed: 0, invitesMade: 0, invalid: 0 };
    if (!Array.isArray(rows) || rows.length === 0) return merge;
    const current = db.prepare('SELECT updated_at FROM join_requests WHERE id = ?');
    const deleted = db.prepare("SELECT 1 FROM tombstones WHERE table_name = 'join_requests' AND row_key = ?");
    const upsert = db.prepare(`INSERT INTO join_requests (id, pubkey, callsign, message, avatar, from_node, status, created_at, decided_by, invite_code, decided_at, updated_at, via_post_id, via_sharer_pubkey, forum_posts)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                               ON CONFLICT(id) DO UPDATE SET
                                   pubkey = excluded.pubkey, callsign = excluded.callsign, message = excluded.message, avatar = excluded.avatar,
                                   from_node = excluded.from_node, status = excluded.status, created_at = excluded.created_at,
                                   decided_by = excluded.decided_by, invite_code = excluded.invite_code, decided_at = excluded.decided_at,
                                   updated_at = excluded.updated_at, via_post_id = excluded.via_post_id, via_sharer_pubkey = excluded.via_sharer_pubkey,
                                   forum_posts = excluded.forum_posts`);
    const memberExists = db.prepare('SELECT 1 FROM members WHERE public_key = ?');
    const makeInvite = db.prepare('INSERT OR IGNORE INTO invite_codes (code, created_by, created_at, intended_for) VALUES (?, ?, ?, ?)');
    const valid = (rows as unknown[]).filter((raw): raw is SyncJoinRequest => {
        const r = raw as Partial<SyncJoinRequest> | null;
        const ok = !!r && isText(r.id, 64) && isText(r.pubkey, 128) && typeof r.callsign === 'string' && r.callsign.length <= 64
            && typeof r.message === 'string' && r.message.length <= 2_000 && isNullableText(r.avatar, KNOCK_RULES.avatarChars)
            && isNullableText(r.fromNode, 300) && typeof r.status === 'string' && STATUSES.has(r.status)
            && isText(r.createdAt, 40) && isNullableText(r.decidedBy, 128) && isNullableText(r.inviteCode, 64)
            && isNullableText(r.decidedAt, 40) && isText(r.updatedAt, 40)
            && isNullableText(r.viaPostId, 100) && isNullableText(r.viaSharerPubkey, 128) && isNullableText(r.forumPosts, 2_000);
        if (!ok) merge.invalid++;
        return ok;
    });
    // At the same moment, a decided row before a pending one, then by id: a prune's scrub stamps all of a key's rows
    // with one time, and the old knock must leave the one-open index here before the key's newer open one arrives.
    valid.sort((a, b) => {
        if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? -1 : 1;
        if ((a.status === 'pending') !== (b.status === 'pending')) return a.status === 'pending' ? 1 : -1;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
    db.transaction(() => {
        for (const r of valid) {
            if (deleted.get(r.id)) { merge.removed++; continue; }
            const here = current.get(r.id) as { updated_at: string } | undefined;
            if (here && here.updated_at >= r.updatedAt) { merge.kept++; continue; }
            try {
                upsert.run(r.id, r.pubkey, r.callsign, r.message, r.avatar ?? null, r.fromNode ?? null, r.status, r.createdAt,
                    r.decidedBy ?? null, r.inviteCode ?? null, r.decidedAt ?? null, r.updatedAt, r.viaPostId ?? null, r.viaSharerPubkey ?? null,
                    r.forumPosts ?? null);
                merge.written++;
                if (!invitesCopied && r.status === 'approved' && r.inviteCode && r.decidedBy && memberExists.get(r.decidedBy)) {
                    merge.invitesMade += makeInvite.run(r.inviteCode, r.decidedBy, r.decidedAt ?? r.updatedAt, r.pubkey).changes;
                }
            } catch (e: any) {
                rethrowUnlessRowRefused(e);
                console.warn(`[Knocks] A copied request to join could not be stored here, left out: ${e?.message || e}`);
                merge.invalid++;
            }
        }
    })();
    return merge;
}
