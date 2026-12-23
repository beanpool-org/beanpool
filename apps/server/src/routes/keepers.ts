/**
 * Keyholder fragment routes — the HTTP surface for the split (ONBOARDING Part 5).
 *
 * Everything the keeper system needs to be *reachable*: deposit a generation, read a member's
 * keeper types, and drop the lot. Collection and release (D6/D7) are deliberately not here — the
 * release rules need state this PR does not add, and half a release path is worse than none.
 *
 * ## The one rule this file exists to enforce
 *
 * `POST /api/recovery/shares` REFUSES any `sso` fragment.
 *
 * `putShareGeneration` will happily store an sso fragment with whatever `ssoLookupHash` the caller
 * supplies. That is correct for a storage primitive and catastrophic as an HTTP endpoint: the
 * lookup hash is what a restore searches on, so a client-supplied one indexes a fragment under
 * somebody else's Google account, and #220 exists precisely to make the node derive it from a
 * token it verified. Exposing the primitive raw would route around that in one line of client
 * code — the guard would still be there, in a function nobody had to call.
 *
 * So the sign-in path is a separate endpoint that cannot be reached without a verified token, and
 * the general one refuses the fragment type outright rather than silently dropping the field. A
 * client sending it has misunderstood something, and a 400 says so while a silent strip does not.
 *
 * ## Why the owner is never a body field
 *
 * `ownerPubkey` is always `ctx.state.actor` — the key that signed the request. The signature
 * middleware's spoof guard only inspects TOP-LEVEL body fields, and every fragment here is nested
 * inside `shares[]`, so a body-supplied owner would sail past it. Taking it from the actor means
 * the question never arises.
 *
 * ## Nothing here is public
 *
 * Every route here answers its signed member alone (activeSigner), and none answers for a name: the public keeper
 * summary by callsign went with keeper recovery, and a restore finds its account from a verified sign-in
 * (routes/recovery-collect.ts), never from a typed name.
 */

import Router from '@koa/router';
import { TWO_LAYER_THRESHOLD, isSingleBlobSso, word, wordsFor } from '@beanpool/core';

import { getActingMember } from '../state-engine.js';
import {
    putShareGeneration,
    listKeeperTypes,
    countCurrentShares,
    getCurrentGeneration,
    getCurrentShares,
    canRemoveKeeper,
    deleteAllShares,
    RecoveryShareError,
    type KeeperShareInput,
    type KeeperType,
    type StoredKeeperShare,
} from '../engine/recovery-shares.js';
import { depositSsoKeeperGeneration, KeeperDepositError, type SsoKeeperResult } from '../engine/keeper-deposit.js';
import { RecoverySealKeyMissing, RecoverySealUnopenable } from '../services/recovery-seal-key.js';
import { keepsNoCopies, NO_COPIES_HERE, NO_COPIES_HERE_MESSAGE } from '../config/recovery-copies.js';
import {
    CommunityCopyRefusal,
    communityCopiesOffered,
    communityCopyStatus,
    communityHalvesOffered,
    deleteCommunityCopy,
    parseCommunityCopy,
    parseCommunityHalf,
    putCommunityCopy,
    putCommunityHalf,
} from '../engine/community-copy.js';
import { nodeKeyHex } from '../services/node-voucher.js';
import { assertPlainTablesWritable, StandbyLedgerError } from '../config/node-role.js';
import {
    issueNonce,
    signInCredentialFrom,
    SsoProviderUnavailableError,
    SsoVerificationError,
    SSO_PROVIDERS,
    isSsoProvider,
    webClientIds,
    type SsoProvider,
} from '../sso.js';
import type { RouteDeps } from './types.js';

/** English's own t(): a refusal with values, found again by its catalog sentence on the way out (member-words.ts). */
const { t: tr } = wordsFor('en');

/** Mirrors the CHECK constraint on `recovery_shares.holder_type`. */
const KEEPER_TYPES: readonly KeeperType[] = ['hub', 'member', 'sso'];

/**
 * The layer two Shamir threshold is TWO_LAYER_THRESHOLD (= 2). The hub is XOR-mandatory and
 * sits outside layer two. Total fragments needed for recovery:
 *   SSO tier:     hub + 1 sealed whole  = 2 total (TWO_LAYER_THRESHOLD)
 *   Non-SSO tier: hub + 2 friend shares = 3 total (TWO_LAYER_THRESHOLD + 1)
 */
function memberThreshold(hasSso: boolean): number {
    return hasSso ? TWO_LAYER_THRESHOLD : TWO_LAYER_THRESHOLD + 1;
}

/**
 * Upper bound on fragments in one generation.
 *
 * The Shamir x-coordinate is a byte, so 255 is the mathematical ceiling and the engine already
 * enforces it. 32 is the useful ceiling: a member with 32 keepers has a social graph problem, not
 * a recovery one, and every fragment past the threshold is another row inserted inside a single
 * transaction on a 1-CPU VM. The 2 MB body cap bounds the total bytes either way — this bounds
 * the row count, which is the part the body cap does not.
 */
const MAX_KEEPERS = 32;

/**
 * Ceiling on each base64 field.
 *
 * A fragment of a 12-word phrase is ~50-100 bytes, so ~150 base64 characters. 4096 is far past any
 * legitimate value and still small enough that 32 of them cannot be used to park megabytes in a
 * table nothing prunes.
 */
const MAX_FIELD_CHARS = 4096;

/** holder_ref is a member pubkey (64 hex), a provider name, or 'self'. */
const MAX_HOLDER_REF_CHARS = 128;

export class BadRequest extends Error {}

function requireString(value: unknown, field: string, max: number): string {
    if (typeof value !== 'string' || !value.length) {
        throw new BadRequest(`'${field}' is required.`);
    }
    if (value.length > max) {
        throw new BadRequest(`'${field}' is longer than ${max} characters.`);
    }
    return value;
}

function optionalString(value: unknown, field: string, max: number): string | null {
    if (value === undefined || value === null || value === '') return null;
    return requireString(value, field, max);
}

/**
 * Validate the wire shape of one generation.
 *
 * Deliberately strict about the fragment *envelope* and silent about its contents: the node cannot
 * decrypt any of this and must not pretend to. What it can check is that the set is structurally
 * capable of being recombined later, which is what the engine's own checks then finish.
 */
export function parseShares(raw: unknown): KeeperShareInput[] {
    if (!Array.isArray(raw)) throw new BadRequest("'shares' must be an array of fragments.");
    if (raw.length === 0) throw new BadRequest('No recovery fragments were supplied.');
    if (raw.length > MAX_KEEPERS) {
        throw new BadRequest(`A split may have at most ${MAX_KEEPERS} keepers, got ${raw.length}.`);
    }

    return raw.map((entry, i) => {
        if (!entry || typeof entry !== 'object') {
            throw new BadRequest(`Fragment ${i} is not an object.`);
        }
        const s = entry as Record<string, unknown>;

        const holderType = s.holderType;
        if (typeof holderType !== 'string' || !KEEPER_TYPES.includes(holderType as KeeperType)) {
            throw new BadRequest(
                `Fragment ${i} has an unknown keeper type. Expected one of: ${KEEPER_TYPES.join(', ')}.`,
            );
        }

        const shareIndex = s.shareIndex;
        if (!Number.isInteger(shareIndex)) {
            throw new BadRequest(`Fragment ${i} has a non-integer share index.`);
        }

        return {
            holderType: holderType as KeeperType,
            holderRef: requireString(s.holderRef, `shares[${i}].holderRef`, MAX_HOLDER_REF_CHARS),
            // Range (1-255) and uniqueness are the engine's to enforce — it is the layer that knows
            // why, and duplicating the rule here would let the two drift.
            shareIndex: shareIndex as number,
            encryptedShare: requireString(s.encryptedShare, `shares[${i}].encryptedShare`, MAX_FIELD_CHARS),
            shareIv: requireString(s.shareIv, `shares[${i}].shareIv`, MAX_FIELD_CHARS),
            shareTag: requireString(s.shareTag, `shares[${i}].shareTag`, MAX_FIELD_CHARS),
            ephemeralPubkey: optionalString(s.ephemeralPubkey, `shares[${i}].ephemeralPubkey`, MAX_FIELD_CHARS),
            ssoLookupHash: optionalString(s.ssoLookupHash, `shares[${i}].ssoLookupHash`, MAX_FIELD_CHARS),
            ssoLookupSalt: optionalString(s.ssoLookupSalt, `shares[${i}].ssoLookupSalt`, MAX_FIELD_CHARS),
            // Read only so a deposit that sends one is refused (engine/keeper-deposit.ts): the node derives it.
            ssoFindHash: optionalString(s.ssoFindHash, `shares[${i}].ssoFindHash`, MAX_FIELD_CHARS),
            kdfParams: optionalString(s.kdfParams, `shares[${i}].kdfParams`, MAX_FIELD_CHARS),
        };
    });
}

/**
 * What a client is told after a sign-in keeper is stored: by `POST /api/recovery/shares/sso`, and by
 * `POST /api/join` when the joiner enrols the same sign-in in the same request.
 */
export function ssoDepositBody(owner: string, result: SsoKeeperResult) {
    const currentShares = getCurrentShares(owner);
    const isSingle = currentShares.some(s => s.holderType === 'sso' && isSingleBlobSso(s.kdfParams));
    return {
        generation: result.generation,
        provider: result.provider,
        email: result.email,
        shareCount: result.shareCount,
        threshold: isSingle ? 1 : TWO_LAYER_THRESHOLD,
        keepers: listKeeperTypes(owner),
        enrolledSso: currentShares.filter(s => s.holderType === 'sso').map(s => s.holderRef),
        // As `/api/recovery/shares/status` says it: so a Refresh (the same Connect) shows the sign-in findable at once.
        findableSso: findableSignIns(currentShares),
    };
}

/**
 * Statuses that cannot hold recovery fragments.
 *
 * DELIBERATELY NARROWER than `assertMemberActive`, which also blocks 'disabled' and 'suspended'
 * (CR asked whether the divergence was intentional — it is, and here is the reason it was not
 * written down before).
 *
 * Every other write path in this codebase moves value or reaches other members, so a sanctioned
 * account is stopped. Nothing here does either: each endpoint touches only the caller's OWN
 * fragments, and the fragments are opaque to the node. A suspended member re-splitting their
 * keepers harms nobody.
 *
 * What blocking them WOULD do is make a temporary sanction permanent by accident. A suspended
 * member who cannot add a keeper, and then loses their phone, has lost the account outright —
 * moderation turning into confiscation, which Principle 8 exists to prevent ("loss degrades the
 * system; it does not cost anyone an account"). Recovery is the last thing that should switch off
 * when someone is in trouble.
 *
 * 'migrated' and 'pruned' are different in kind: both are tombstones, not sanctions. The account
 * is gone, and a pruned member's callsign is explicitly reusable — `idx_members_callsign_unique`
 * excludes those rows — so fragments filed against one would sit under a name that now belongs to
 * somebody else.
 */
const CANNOT_HOLD_FRAGMENTS = new Set(['migrated', 'pruned']);

/**
 * The signer, if they are a member of this node whose account still exists.
 *
 * A valid signature only proves possession of *some* keypair (SRV-2/SRV-4). `owner_pubkey` is a
 * foreign key into `members`, so an anonymous key would fail at the database with a constraint
 * error rather than a sentence.
 */
function activeSigner(ctx: any): string | null {
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) return null;
    // A visitor's row holds no account here to recover, as a key with no row holds none (getActingMember).
    const member = getActingMember(actor);
    if (!member || CANNOT_HOLD_FRAGMENTS.has(String(member.status))) return null;
    return actor;
}

function unauthenticated(ctx: any): void {
    ctx.status = 401;
    ctx.body = { error: word('This request must be signed by an active member of this node.') };
}

/**
 * A sign-in that did not work, on the keeper and recovery routes: 503 when the provider could not be asked
 * (its keys failed or could not be reached: the member did nothing wrong and should try again, in
 * the open door's shape), 400 when the sign-in itself did not check out. The outage is tested first because
 * SsoProviderUnavailableError is also an SsoVerificationError. Anything else is a bug and is left to the
 * error handler.
 */
export function signInFailure(ctx: any, e: unknown): void {
    if (e instanceof SsoProviderUnavailableError) {
        ctx.status = 503;
        ctx.body = { error: e.message, code: 'sign_in_unavailable' };
        return;
    }
    if (e instanceof SsoVerificationError) {
        ctx.status = 400;
        ctx.body = { error: e.message };
        return;
    }
    throw e;
}

/**
 * This server cannot open members' sign-in copies: its recovery-seal key is missing (or is not a key), or the copy was
 * locked with a key it does not have (services/recovery-seal-key.ts). 503: the member did nothing wrong, nothing was
 * stored, and the sentence says why. Returns false for any other error, which the caller handles.
 */
export function recoverySealFailure(ctx: any, e: unknown): boolean {
    if (!(e instanceof RecoverySealKeyMissing || e instanceof RecoverySealUnopenable)) return false;
    ctx.status = 503;
    ctx.body = { error: e.message, code: e.code };
    return true;
}

/**
 * The member's sign-ins whose current copy a restore here finds from the sign-in alone (recovery S4; scratch design
 * DESIGN-recovery-no-callsign-fable.md §8): those whose copy holds its find hash (engine/recovery-find.ts). A copy made
 * before the find hash has none until its member's first restore heals it, or until the member connects that sign-in again
 * (Account Protection's Refresh); so does one only a key a take-over replaced opens (engine/recovery-shares.ts rowToShare
 * reads it without, as the start's relock will leave it). Provider names only, of the member's own copies: never a hash,
 * and nothing a stranger could test a sign-in against. Read from the replicated column, so a standby answers the same.
 */
export function findableSignIns(currentShares: readonly StoredKeeperShare[]): string[] {
    return currentShares.filter(s => s.holderType === 'sso' && !!s.ssoFindHash).map(s => s.holderRef);
}

/**
 * This community keeps no copies (config/recovery-copies.ts `none`): 409, nothing stored and no nonce issued, with the
 * sentence an app shows. Only where a copy would be made; a member's status, delete and restore work under every rule.
 */
function noCopiesHere(ctx: any): void {
    ctx.status = 409;
    ctx.body = { error: NO_COPIES_HERE_MESSAGE, code: NO_COPIES_HERE };
}

export function createKeeperRoutes(deps: RouteDeps): Router {
    const router = new Router();
    const { rateLimit } = deps;

    /**
     * A sign-in nonce, bound to the caller.
     *
     * Node-issued rather than client-chosen, because a nonce the client picks is a nonce an
     * attacker picks: the whole anti-replay property is that this node knows it minted the value
     * for this member and has not seen it come back yet. Every node in the federation accepts the
     * same provider audiences, so without it a token obtained at one node is replayable at every
     * other one.
     */
    router.post('/api/recovery/sso-nonce', async (ctx) => {
        const owner = activeSigner(ctx);
        if (!owner) return unauthenticated(ctx);
        // Refused before a nonce is issued, so the provider's sheet never opens for a copy this community won't keep.
        if (keepsNoCopies()) return noCopiesHere(ctx);
        // Rate-limited even though it is signed: issuing is cheap but unbounded issuing grows the
        // in-memory nonce map, and the sweep that bounds it is throttled to once a minute.
        if (!rateLimit(ctx, 'sign-in-recovery')) return;

        ctx.status = 200;
        ctx.body = {
            nonce: issueNonce(owner),
            // The client needs this to know when to stop waiting on a sign-in sheet, not to
            // enforce anything — expiry is checked here.
            expiresInSeconds: 600,
            providers: SSO_PROVIDERS,
            // The id a browser puts in its request to each provider it leaves the page for (sso.ts webClientId).
            clientIds: webClientIds(),
        };
    });

    /**
     * Upload a generation that includes exactly one sign-in fragment.
     *
     * Separate from the route above because the fragment cannot be stored until a provider token
     * has been verified, and the lookup hash is derived from the `sub` inside it. The client sends
     * the whole new generation, not just the sign-in piece: fragments from two different splits
     * cannot be recombined, so "add Google as a keeper" is really "re-split and store the new set".
     */
    /**
     * Hand the owner back their own hub fragment.
     *
     * Needed because adding a SECOND sign-in provider must split the seed against the SAME `A`
     * the first provider's fragment was split from. Only the member's device holds the seed, so
     * only it can produce the new `B` — and it cannot do that without `A`. Without this, a client
     * splits afresh and `depositSsoKeeperGeneration` refuses the deposit (correctly) rather than
     * silently stranding the first provider.
     *
     * Releasing `A` to this caller gives away nothing. The hub fragment is stored in the clear on
     * purpose (see `recordShareForHub`), it is a one-time-pad half that is useless alone, and the
     * request is signed — so the caller has already proven possession of the private key, which
     * IS the seed this fragment helps reconstruct. `/api/recovery/collect/hub` hands the same
     * bytes to a device holding no key at all, under a collect session.
     *
     * POST, not GET, for the reason given on `/api/recovery/shares/status`: `ctx.state.actor` is
     * only populated for GETs when ENFORCE_READ_AUTH is on, and an operator can turn it off.
     */
    router.post('/api/recovery/shares/hub-fragment', async (ctx) => {
        const owner = activeSigner(ctx);
        if (!owner) return unauthenticated(ctx);

        let hub;
        try {
            hub = getCurrentShares(owner).find(s => s.holderType === 'hub');
        } catch (e) {
            if (recoverySealFailure(ctx, e)) return;
            throw e;
        }
        ctx.status = 200;
        ctx.body = hub
            ? {
                  hubFragment: hub.encryptedShare,
                  shareIv: hub.shareIv,
                  shareTag: hub.shareTag,
                  kdfParams: hub.kdfParams ?? null,
              }
            : { hubFragment: null };
    });

    router.post('/api/recovery/shares/sso', async (ctx) => {
        const owner = activeSigner(ctx);
        if (!owner) return unauthenticated(ctx);
        // A nonce issued before the rule changed still finds nothing to keep it: refused before the sign-in is checked.
        if (keepsNoCopies()) return noCopiesHere(ctx);
        // Rate-limited because this reaches the provider's JWKS and runs an scrypt on success.
        if (!rateLimit(ctx, 'sign-in-recovery')) return;

        const body = (ctx as any).requestBody || {};
        let shares: KeeperShareInput[];
        try {
            shares = parseShares(body.shares);
        } catch (e) {
            if (e instanceof BadRequest) { ctx.status = 400; ctx.body = { error: e.message }; return; }
            throw e;
        }

        try {
            const result = await depositSsoKeeperGeneration({
                // Passed through unvalidated on purpose: depositSsoKeeperGeneration checks it
                // against the provider table before it can become a stored holder_ref, and one
                // gate is easier to keep correct than two that must agree.
                provider: body.provider,
                ownerPubkey: owner,
                shares,
                ...signInCredentialFrom(body),
                nonce: typeof body.nonce === 'string' ? body.nonce : '',
            });
            ctx.status = 200;
            ctx.body = ssoDepositBody(owner, result);
        } catch (e) {
            // A provider that could not be asked is 503, try again (signInFailure); nothing was stored.
            // So is a server that cannot lock the copy (recoverySealFailure): refused before the sign-in was checked.
            // Otherwise 400 rather than 401/403 throughout: none of these mean "you are not signed in" —
            // the caller is a verified member — they mean the sign-in they attached did not check out.
            if (recoverySealFailure(ctx, e)) return;
            if (e instanceof SsoVerificationError) return signInFailure(ctx, e);
            if (e instanceof KeeperDepositError || e instanceof RecoveryShareError) {
                ctx.status = 400;
                ctx.body = { error: e.message };
                return;
            }
            throw e;
        }
    });

    /**
     * Drop every fragment — "stop protecting my account this way".
     *
     * NOT how a single keeper is removed. Removing one keeper is a re-split uploaded through
     * `POST /api/recovery/shares` without them, because deleting a row revokes nothing: the
     * departing keeper still physically holds their bytes, and a bare delete would take a member
     * from "protected by 4" to "protected by 3, one of whom is someone they just removed". The
     * `canRemoveKeeper` flag below is what lets a client refuse the request before the user
     * believes it worked.
     *
     * Requires an explicit confirmation string because it is irreversible from the server's side
     * and leaves the member on the 12 words alone.
     */
    router.delete('/api/recovery/shares', async (ctx) => {
        const owner = activeSigner(ctx);
        if (!owner) return unauthenticated(ctx);

        const body = (ctx as any).requestBody || {};
        if (body.confirm !== 'delete-my-recovery-keepers') {
            ctx.status = 400;
            ctx.body = {
                error: word('Deleting every recovery fragment needs an explicit confirmation.'),
                expected: { confirm: 'delete-my-recovery-keepers' },
                currentShareCount: countCurrentShares(owner),
            };
            return;
        }

        const removed = deleteAllShares(owner);
        ctx.status = 200;
        ctx.body = { removed, generation: getCurrentGeneration(owner), keepers: [] };
    });

    /**
     * Disconnect a single SSO provider from this member's recovery set.
     */
    router.delete('/api/recovery/shares/sso/:provider', async (ctx) => {
        const owner = activeSigner(ctx);
        if (!owner) return unauthenticated(ctx);

        const provider = ctx.params.provider as SsoProvider;
        if (!isSsoProvider(provider)) {
            ctx.status = 400;
            ctx.body = { error: `'${provider}' is not a valid sign-in provider.` };
            return;
        }

        let current;
        try {
            current = getCurrentShares(owner);
        } catch (e) {
            if (recoverySealFailure(ctx, e)) return;
            throw e;
        }
        const ssoShares = current.filter(s => s.holderType === 'sso');
        const targetShare = ssoShares.find(s => s.holderRef === provider);
        if (!targetShare) {
            ctx.status = 404;
            ctx.body = { error: tr("Provider '{provider}' is not connected for this account.", { provider }) };
            return;
        }

        const remainingSso = ssoShares.filter(s => s.holderRef !== provider);
        const hubShare = current.find(s => s.holderType === 'hub');

        if (remainingSso.length === 0) {
            deleteAllShares(owner);
            ctx.status = 200;
            ctx.body = {
                removed: provider,
                generation: 0,
                enrolledSso: [],
                keepers: [],
            };
            return;
        }

        let nextIndex = 1;
        const newShares: KeeperShareInput[] = [];
        if (hubShare) {
            newShares.push({
                holderType: 'hub',
                holderRef: hubShare.holderRef,
                shareIndex: nextIndex++,
                encryptedShare: hubShare.encryptedShare,
                shareIv: hubShare.shareIv,
                shareTag: hubShare.shareTag,
                // Carried, not dropped. Omitting this rewrote the stored hub fragment without its
                // scheme, and `readHubShare` refuses a fragment whose kdfParams will not parse —
                // so a single disconnect made EVERY later enrolment fail with "the existing hub
                // fragment could not be read". The sso branch below always copied it; the hub
                // branch did not. MEASURED 2026-08-28 on device.
                // `||` not `??`: a row stripped by the old handler carries null, and copying that
                // forward would perpetuate the damage through every future generation. The scheme
                // is known — hub fragments are always plaintext-v1 — so heal it here.
                kdfParams: hubShare.kdfParams || JSON.stringify({ alg: 'plaintext-v1' }),
            });
        }
        for (const s of remainingSso) {
            newShares.push({
                holderType: 'sso',
                holderRef: s.holderRef,
                shareIndex: nextIndex++,
                encryptedShare: s.encryptedShare,
                shareIv: s.shareIv,
                shareTag: s.shareTag,
                ssoLookupHash: s.ssoLookupHash,
                ssoLookupSalt: s.ssoLookupSalt,
                // Carried, so the sign-in that stays is still found by a restore (engine/recovery-find.ts).
                ssoFindHash: s.ssoFindHash,
                kdfParams: s.kdfParams,
            });
        }

        try {
            const nextGen = putShareGeneration(owner, newShares);
            ctx.status = 200;
            ctx.body = {
                removed: provider,
                generation: nextGen,
                enrolledSso: remainingSso.map(s => s.holderRef),
                keepers: listKeeperTypes(owner),
            };
        } catch (e) {
            if (recoverySealFailure(ctx, e)) return;
            if (e instanceof RecoveryShareError) {
                ctx.status = 400;
                ctx.body = { error: e.message };
                return;
            }
            throw e;
        }
    });

    /**
     * Whether the caller could drop one keeper and still be recoverable.
     *
     * Signed POST rather than a GET because `ctx.state.actor` is only populated for GETs when
     * ENFORCE_READ_AUTH is on, and an operator can turn that off — a GET here would silently have no
     * caller to answer about on such a node, which is the kind of auth hole that reads as working.
     * The owner's full keeper list needs a signed read that does not depend on that flag, and is
     * deferred with the rest of the keeper status UI rather than half-built here.
     */
    // ── "Your community's admins can bring you back" (vault rethink VR3, engine/community-copy.ts) ─────────────────────────
    // The member's own copy, sealed by their app under a random key, and that key: kept here under the recovery seal, for
    // an admin's Bring back (engine/bring-back.ts). Every route is signed by the member's own key and answers for it alone.

    /** A refusal of the community copy's routes, in the shape the apps read: the sentence and a short code. */
    const copyRefused = (ctx: any, e: unknown): boolean => {
        if (recoverySealFailure(ctx, e)) return true;
        if (e instanceof CommunityCopyRefusal) {
            ctx.status = e.status;
            ctx.body = { error: e.message, code: e.code };
            return true;
        }
        if (e instanceof StandbyLedgerError) {
            ctx.status = 503;
            ctx.body = { error: e.message, code: 'standby' };
            return true;
        }
        return false;
    };

    /**
     * Turn it on (or make the copy again): `{ copy, copyKey }`. Only where the community keeps copies itself and anyone
     * can't walk in (communityCopiesOffered); refused with nothing stored when this server can't lock it. `since` is when.
     */
    router.post('/api/recovery/community-copy', async (ctx) => {
        const owner = activeSigner(ctx);
        if (!owner) return unauthenticated(ctx);
        if (keepsNoCopies()) return noCopiesHere(ctx);
        if (!rateLimit(ctx, 'sign-in-recovery')) return;
        try {
            const { since } = putCommunityCopy(owner, parseCommunityCopy((ctx as any).requestBody));
            ctx.set('Cache-Control', 'private, no-store');
            ctx.status = 200;
            ctx.body = { kept: true, since };
        } catch (e) {
            if (copyRefused(ctx, e)) return;
            throw e;
        }
    });

    /**
     * The shared placement (vault rethink VR4): `{ half, copy }`, this server's half of the copy the member's phone has
     * just given the key vault, and that copy's digest. Only where the community's rule is the key vault and anyone can't
     * walk in (communityHalvesOffered); refused with nothing stored when this server can't lock it.
     */
    router.post('/api/recovery/community-copy/half', async (ctx) => {
        const owner = activeSigner(ctx);
        if (!owner) return unauthenticated(ctx);
        if (keepsNoCopies()) return noCopiesHere(ctx);
        if (!rateLimit(ctx, 'sign-in-recovery')) return;
        try {
            const { since } = putCommunityHalf(owner, parseCommunityHalf((ctx as any).requestBody));
            ctx.set('Cache-Control', 'private, no-store');
            ctx.status = 200;
            ctx.body = { kept: true, since };
        } catch (e) {
            if (copyRefused(ctx, e)) return;
            throw e;
        }
    });

    /**
     * Whether this server keeps the member's community copy, since when, and whether the community offers it now. `kept`
     * only for a copy it can open; one it keeps but can't is `unopenable: { since, reason }` (engine/community-copy.ts).
     * `offered` is the whole copy, which the web app can make too; `sharedOffered` the shared placement, which needs a phone
     * with a key vault (VR4), so nothing changes for an app from before it. `nodeKey` is the key this server's vouchers
     * are signed with, which the member's phone names in its deposit at the vault: public, and only asked for at turn-on.
     */
    router.post('/api/recovery/community-copy/status', async (ctx) => {
        const owner = activeSigner(ctx);
        if (!owner) return unauthenticated(ctx);
        ctx.set('Cache-Control', 'private, no-store');
        ctx.status = 200;
        ctx.body = { ...communityCopyStatus(owner), offered: communityCopiesOffered(), sharedOffered: communityHalvesOffered(), nodeKey: nodeKeyHex() };
    });

    /** Turn it off: the copy and its key are deleted here (a standby drops them by the tombstone). Under every rule. */
    router.delete('/api/recovery/community-copy', async (ctx) => {
        const owner = activeSigner(ctx);
        if (!owner) return unauthenticated(ctx);
        try {
            assertPlainTablesWritable();
            const removed = deleteCommunityCopy(owner);
            ctx.status = 200;
            ctx.body = { removed, kept: false };
        } catch (e) {
            if (copyRefused(ctx, e)) return;
            throw e;
        }
    });

    router.post('/api/recovery/shares/status', async (ctx) => {
        const owner = activeSigner(ctx);
        if (!owner) return unauthenticated(ctx);

        const keepers = listKeeperTypes(owner);
        const total = countCurrentShares(owner);
        // A copy this server cannot open is answered as such (503, the sentence), never counted as protection.
        let currentShares;
        try {
            currentShares = getCurrentShares(owner);
        } catch (e) {
            if (recoverySealFailure(ctx, e)) return;
            throw e;
        }
        const enrolledSso = currentShares.filter(s => s.holderType === 'sso').map(s => s.holderRef);
        // Which of those a restore here finds from the sign-in alone (S4): Account Protection offers Refresh for the rest
        // (@beanpool/core signInsToRefresh). A new field, so an app from before it reads every other field as it did.
        const findableSso = findableSignIns(currentShares);
        const countOf = (t: KeeperType) => keepers.find(k => k.holderType === t)?.count ?? 0;

        // How many pieces the member can get WITHOUT another person choosing to help.
        //
        // This is the number that tells the truth, and `canAffordToLose` does not. A member with
        // phone + hub + inviter has "3 of 3, you can afford to lose 0" — which is accurate and far
        // too gentle, because it does not say that the one they cannot lose is a person they may
        // have met once. Their real position is two unattended pieces and a conversation.
        //
        //   sso     yes
        //   hub     yes, after 24h unattended, or instantly once a human approves (D7)
        //   member  NO — a specific person has to choose to
        //
        // Deliberately optimistic: the client knows, and must correct this
        // downwards rather than repeat it — which is why the field is named for what it counts
        // rather than presented as a verdict.
        const unattendedPieces = countOf('sso') + countOf('hub');
        const humanKeepers = countOf('member');
        const ssoShares = currentShares.filter(s => s.holderType === 'sso');
        const isSingle = ssoShares.some(s => isSingleBlobSso(s.kdfParams));
        const legacySso = ssoShares.some(s => !isSingleBlobSso(s.kdfParams));
        const threshold = isSingle ? 1 : memberThreshold(keepers.some(k => k.holderType === 'sso'));
        const effectiveTotal = (isSingle && !legacySso) ? ssoShares.length : total;
        // The member's community copy here (vault rethink VR3, engine/community-copy.ts), so "Where your account can be
        // brought back from" lists it beside the sign-ins' copies, wherever it was turned on. `communityCopy` only for a
        // copy this server can open; one it can't is `communityCopyUnopenable`, which no app counts as a way back (an app
        // from before it reads that field not at all, so it sees no copy: never a way back that isn't one).
        const copy = communityCopyStatus(owner);

        ctx.status = 200;
        ctx.body = {
            generation: getCurrentGeneration(owner),
            keepers,
            enrolledSso,
            findableSso,
            communityCopy: copy.kept ? { since: copy.since, placement: copy.placement, copy: copy.copy } : null,
            communityCopyUnopenable: copy.unopenable,
            // Which of the vault's community copies is this community's (the member's phone derives its own label from it).
            nodeKey: nodeKeyHex(),
            total,
            threshold,
            canAffordToLose: Math.max(0, effectiveTotal - threshold),
            canRemoveKeeper: canRemoveKeeper(owner),
            recoverable: total >= threshold,
            unattendedPieces,
            humanKeepers,
            // True when getting back in REQUIRES a particular person to agree. With human keepers
            // deleted, no surviving path does: SSO and the hub fragment are both unattended, so
            // this is now always false and is derived from the count rather than hardcoded, so it
            // stays honest if a holder type is ever added back. It was previously
            // `unattendedPieces < threshold`, which reported TRUE for a member with no SSO
            // enrolled — telling them recovery depended on a person who can no longer exist.
            dependsOnPeople: humanKeepers > 0,
        };
    });

    return router;
}
