/**
 * Pillar Sync Engine — Delta-Only Background Sync
 *
 * This is the core of the Pillar Toggle. It runs as a background task
 * and performs incremental MST (Merkle Search Tree) comparison with
 * the BeanPool node.
 *
 * Rules:
 * 1. FAIL FAST — Each request has its own time budget (requestTimeouts), started when it starts.
 * 2. DELTA ONLY — Compare hashes first, only pull changed data.
 * 3. PRUNING — Keep only current state + last ~1,000 transactions.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { BeanPoolMerkleTree, LIVE_POST_TYPES, isHundredths, t, type LivePostChange } from '@beanpool/core';
import { applyDelta, communityCachesRenamed, copyForRead, copyGenerationNow, fetchFriendsFromServer, getDb, localPostTies, newCopyGeneration, readMembersOnDemandWorld, readNearbyHeld, readNearbyTag } from '../utils/db';
import { absentAfter, cardsToDrop, isMembersOnDemandRefusal, membersKeysPath, planMembersCycle, readAbsent, recheckCursor } from '../utils/members-on-demand';
import { getDatabaseFilenameForNode } from '../utils/nodes';
import { EVENT_TYPES_QUERY, SYNC_TYPES_QUERY } from '../utils/events';
import { shouldBlockCleartextNodeUrl, isPlainNodeAddress } from '../utils/node-url';
import { postsViewRefusal } from '../utils/posts-view';
import { isMembersOnlyAnswer, noteAfterPreview, noteRefusal, refusalOf, type Refusal } from '../utils/members-only-listings';
import { refusalLines } from '../utils/market-empty-state';
import { fetchNodeProfile, getCachedNodeProfile, membersByKey, nodeProfileIsFresh, noteMembersOnDemand, type NodeProfile } from '../utils/node-profile';
import { readerFeaturesHeld, readerFeaturesKey, readsOwnWith } from '../utils/reads-own';
import { nearbyIdReads, nearbyLastSet, nearbyPageOf, type NearbyPage } from '../utils/posts-nearby';
import { nearbySetHash } from '../utils/nearby-hash';
import { moveCommunityAddress } from '../utils/community-move-lock';
import {
    nextNearbyAreaCopy, readNearbyAreaCopy, sameArea, storeNearbyAreaCopy, NEARBY_AREA_RECHECK_MS, type NearbyArea, type NearbyAreaCopy,
} from '../utils/nearby-area';

/**
 * How long a sync waits to read this phone's key once more when the first read found none (performSync). At a cold
 * start, as just after an update, the key can be slow to read for a moment: a cycle that went on without it read a
 * members-only community unsigned, was refused (401 `members_only`), and the Market's first sync failed, so it said
 * "Having trouble connecting" (Android 1.2.66, 18 Oct). It is the same read of this phone's own key, never another; a
 * phone that holds no key waits this once a cycle and reads as before.
 */
export const KEY_READ_AGAIN_MS = 500;
/**
 * The node's key for the next page of a posts sync read, while the one it answers is full (apps/server
 * routes/marketplace.ts, paged by key). None: the read is complete. A node from before it sends none, so its one page
 * is the whole read, as it always was.
 */
export const POSTS_NEXT_HEADER = 'X-Posts-Next';
/**
 * The most pages one cycle reads (200 listings each). A read with more stops there and is held (HeldPostsRead): the
 * cursor doesn't move past what it didn't read, and the next cycle carries on from the page it stopped at.
 */
export const POSTS_PAGE_CAP = 50;

/** Where a posts read cut short is held (HeldPostsRead), one per community's copy (getSyncCursorKey). */
const POSTS_HELD_READ = 'posts_held_read';

/**
 * How many cycles in a row may ask the node for a held read's page and get no further (it fails, isn't a list, or is a
 * 304 each time: one bad row deep in the order). The next one logs it and starts the read again from its first page,
 * so new listings still come; held again at that page, it starts over again after as many more (review of PR #1719, NB7).
 */
export const POSTS_HELD_TRIES = 5;

/**
 * A posts read cut short: the cursor it reads from ('' a whole read), the key of its next page, when it began, and how
 * many cycles have asked the node for that page since (POSTS_HELD_TRIES).
 */
interface HeldPostsRead {
    since: string;
    after: string;
    startedAt: number;
    tries: number;
}

function heldPostsRead(raw: string | null): HeldPostsRead | null {
    try {
        const h = raw ? JSON.parse(raw) : null;
        return h && typeof h.since === 'string' && typeof h.after === 'string' && h.after !== '' && Number.isFinite(h.startedAt)
            ? { since: h.since, after: h.after, startedAt: h.startedAt, tries: Number.isFinite(h.tries) ? h.tries : 0 } : null;
    } catch {
        return null;
    }
}

function nextPageKeyOf(res: { headers?: { get?(name: string): string | null } } | null | undefined): string | null {
    const raw = res?.headers?.get?.(POSTS_NEXT_HEADER);
    return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : null;
}
const MAX_STORED_TRANSACTIONS = 1000;
const StorageKeysConfig = {
    MERKLE_ROOT: 'merkle-root',
    LAST_SYNC: 'last-sync',
    ACCOUNTS: 'accounts',
    TRANSACTIONS: 'transactions',
    SYNC_CHECKPOINT: 'checkpoint',
    IDENTITY_EPOCH: 'identity-epoch',
    // When the last sync cycle completed, for display only (getLastSyncTime).
    LAST_CYCLE: 'last-cycle',
};

/**
 * The node's identity epoch, which its sync reads carry (apps/server services/identity-epoch.ts). A take-over raises
 * it, and the promoted server never had what the old main server wrote after its standby's last copy (up to a minute):
 * a listing made then would stay on this phone's Market for good, since no tombstone will ever come, and an edit made
 * then would stay until the listing next changed. So when the epoch changes, this node's cursors and fingerprints go
 * and the cycle is a whole sync: the posts pulled whole replace the cache (utils/db.ts `dropPostsTheNodeNoLongerHas`),
 * and the directory is fetched whole, which already drops anyone the node no longer has. No header (a node from
 * before this) changes nothing.
 */
export const EPOCH_HEADER = 'X-BeanPool-Epoch';

/** The epoch a response says answered it, or null when it says none. */
export function epochOf(res: { headers?: { get?(name: string): string | null } } | null | undefined): string | null {
    const raw = res?.headers?.get?.(EPOCH_HEADER);
    const epoch = typeof raw === 'string' ? raw.trim() : '';
    return /^\d+$/.test(epoch) ? epoch : null;
}

/** The referenced keys a community that says `membersOnDemand` answered no card for lately (utils/members-on-demand.ts). */
const MEMBERS_ABSENT = 'members_absent';

// The own card first (scratch/fable-design/DESIGN-per-community-profile-fable.md §2.5, slice S1). On a community that says
// `membersOnDemand` it is one of up to 1,000 held cards, re-checked only when its turn among the 100 fetched longest ago
// came round: a photo or name changed on the web or a paired phone never reached this phone's header, and after a switch
// it waited behind every other card. So the sync's by-key reads ask for it first: once on each community it moves to
// (and at each start), and again whenever the node says this member's card changed (ownCardChanged).
/** The community the last cycle ran for: a cycle on any other one wants the own card again. */
let ownCardCommunity: string | null = null;
/** Bumped by each reason to read the own card again; `ownCardHad` is the bump the last read of it answered. */
let ownCardWants = 0;
let ownCardHad = -1;

/** The node said this member's card changed (`profile_updated` naming them, services/ws-client.ts): read it first again. */
export function ownCardChanged(): void {
    ownCardWants++;
}

export async function getSyncCursorKey(keyId: string): Promise<string> {
    // Never read before the phone's copies and their cursors have their new names (utils/cache-file-migration.ts): a
    // cursor read under the new name before its file moved would start a whole sync for nothing.
    await communityCachesRenamed();
    const url = await AsyncStorage.getItem('beanpool_anchor_url');
    return `pillar_sync_${getDatabaseFilenameForNode(url)}_${keyId}`;
}

/**
 * Every sync cursor of one community's copy, by its file name (utils/nodes.ts getDatabaseFilenameForNode): what a reset
 * or a wipe of that copy removes, so its next sync reads it whole, from its first page. The held posts read is one: a
 * whole read carried on after a reset resumes below its key and never reads the newest listings above it again
 * (review of PR #1719, B1). The identity epoch is not: it says which server the phone last read, not what it holds.
 */
export function syncCursorKeysOf(dbFilename: string): string[] {
    return [StorageKeysConfig.LAST_SYNC, StorageKeysConfig.SYNC_CHECKPOINT, 'members_last_sync', 'members_held_since', POSTS_HELD_READ, StorageKeysConfig.LAST_CYCLE, MEMBERS_ABSENT]
        .map(id => `pillar_sync_${dbFilename}_${id}`);
}

/**
 * The key of one community copy's main cursor (one of syncCursorKeysOf): kept once a sync of that copy has run, and gone with
 * a wipe, a reset or a clear of it. A held copy's chats show only while it is there (utils/db.ts getHeldConversations): an
 * emptied copy reads as no chats at all.
 */
export function syncedCursorKeyOf(dbFilename: string): string {
    return `pillar_sync_${dbFilename}_${StorageKeysConfig.LAST_SYNC}`;
}

/** Forget the sync cursors of the community the phone is on (syncCursorKeysOf): for a wipe of its copy. */
export async function forgetSyncCursors(): Promise<void> {
    await communityCachesRenamed();
    await AsyncStorage.multiRemove(syncCursorKeysOf(getDatabaseFilenameForNode(await AsyncStorage.getItem('beanpool_anchor_url'))));
}

export interface SyncResult {
    success: boolean;
    merkleRoot: string | null;
    deltaCount: number;
    durationMs: number;
    aborted: boolean;
    errorMessage?: string;
    /**
     * A private preview's or a closed account's refusal of the listings, as this sync noted it for the Market (errorMessage
     * is then its code). Absent when a preview's refusal left this key's standing unclear (noteForPreview).
     */
    refusal?: Exclude<Refusal, { code: 'members_only' }>;
}

/**
 * Discover the BeanPool node URL.
 * Tries beanpool.local first, then falls back to saved address.
 */
async function discoverAnchor(): Promise<string | null> {
    const candidates: string[] = [];
    
    // Explicit saved anchor takes absolute priority
    try {
        const savedAnchor = await AsyncStorage.getItem('beanpool_anchor_url');
        if (savedAnchor) {
            // Block insecure cleartext HTTP connections to public nodes
            if (shouldBlockCleartextNodeUrl(savedAnchor)) {
                console.warn('[Pillar Sync] 🚫 Blocked cleartext public node URL:', savedAnchor);
                return null;
            }
            // NEVER fallback to a different community if an explicit anchor has been set via Invite.
            return savedAnchor;
        }
    } catch (e) {}

    if (__DEV__) {
        candidates.push(
            // Local development (Highest Priority)
            'https://beanpool.local:8443',
            'http://beanpool.local:8080',
            'http://localhost:8080',
            'http://127.0.0.1:8080',
            'http://10.0.2.2:8080',
            'https://localhost:8443',
            'https://127.0.0.1:8443',
            'https://10.0.2.2:8443',
            'http://localhost:8080',
            'http://127.0.0.1:8080',
            'http://10.0.2.2:8080',
        );

        // Attempt to derive Expo LAN IP for physical dev devices
        const hostUri = Constants.expoConfig?.hostUri;
        if (hostUri) {
            // hostUri is usually something like "192.168.1.100:8081"
            const match = hostUri.match(/([0-9.]+):/);
            if (match && match[1]) {
                candidates.push(`https://${match[1]}:8443`);
                candidates.push(`http://${match[1]}:8080`);
            }
        }
    }

    // Clear saved node address temporarily to force Azure discovery
    await AsyncStorage.removeItem('pillar:anchor-url');

    const safeCandidates = candidates.filter(url => !shouldBlockCleartextNodeUrl(url) && isPlainNodeAddress(url));

    if (safeCandidates.length === 0) {
        return null;
    }

    const controllers: AbortController[] = [];
    try {
        const winningUrl = await Promise.any(
            safeCandidates.map(async (url) => {
                const controller = new AbortController();
                controllers.push(controller);
                const timeoutId = setTimeout(() => controller.abort(), 3000);
                try {
                    const res = await fetch(`${url}/api/community/health`, {
                        method: 'GET',
                        headers: { 'Accept': 'application/json' },
                        signal: controller.signal
                    });
                    if (res.ok) {
                        return url;
                    }
                    throw new Error(`Health check failed with status ${res.status}`);
                } finally {
                    clearTimeout(timeoutId);
                }
            })
        );

        // Any 200 OK response from /api/community/health means the node is BeanPool aware.
        // Cache the successful URL
        await moveCommunityAddress(winningUrl);
        return winningUrl;
    } catch (e) {
        // Promise.any rejects with AggregateError when all candidates fail
        return null;
    } finally {
        controllers.forEach((c) => c.abort());
    }
}

let isSyncing = false;

// ===================== LIVE LISTING CHANGES =====================
//
// The node sends the whole listing with `new_post` / `post_updated` (and the id with `post_removed`). A public
// offer or need is written straight into the cache here instead of running a catch-up sync for it: one new
// listing used to send every open phone back to the node for every pillar below. The rule for what qualifies
// is @beanpool/core `livePostChange`; services/ws-client.ts routes to this.
//
// A pushed change never moves the sync cursor — the next real sync still asks for everything since the last
// real one, and reconciles anything a push missed. The catch-up sync remains the backstop on reconnect, on
// foreground and on its periodic tick.

// Changes applied, in order, so a cycle in flight can replay the ones that landed after it began — only into the
// database they were written to. Bounded: a cycle that outlives this many pushes leaves the rest to the next cycle.
const LIVE_LOG_MAX = 500;
let liveSeq = 0;
const liveLog: Array<{ seq: number; dbName: string; change: LivePostChange }> = [];

function liveChangesSince(mark: number, dbName: string): { liveChanges?: LivePostChange[] } {
    const changes = liveLog.filter(e => e.seq > mark && e.dbName === dbName).map(e => e.change);
    return changes.length > 0 ? { liveChanges: changes } : {};
}

/**
 * After a private preview refused the listings: what to note, from the membership probe signed with this phone's key
 * (utils/members-only-listings.ts noteAfterPreview). Undefined, the note left as it was, without the key or an answer.
 * Loaded here, as the identity is: only a preview's refusal asks.
 */
async function noteForPreview(
    anchorUrl: string, signer: { publicKey: string; privateKey: string } | null, preview: Refusal & { code: 'private_preview' },
): Promise<Refusal | undefined> {
    if (!signer) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const { fetchMembership } = await import('../utils/membership-probe');
        const res = await fetchMembership(anchorUrl, signer, controller.signal);
        return noteAfterPreview(preview, res.status, await res.json().catch(() => null));
    } catch {
        return undefined;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * On a community that syncs listings by area (its profile's `nearbyListings`), what every write of its listings keeps
 * (utils/db.ts applyDelta `postsNearby`): at most `max` others besides the member's own and tied ones, nearest the area
 * this phone holds for them (utils/nearby-area.ts). Null anywhere else, and without the phone's key.
 */
async function nearbyKeepFor(anchorUrl: string, selfPubkey: string | null): Promise<{ area: NearbyArea | null; max: number } | null> {
    const limits = (await getCachedNodeProfile(anchorUrl))?.features.nearbyListings;
    if (!limits || !selfPubkey) return null;
    return { area: (await readNearbyAreaCopy(anchorUrl, selfPubkey))?.area ?? null, max: limits.max };
}

/**
 * The member's area on a by-area community, for this cycle: this phone's copy, asked again of the node once it is an hour
 * old (or there is none). A copy that moved is marked whole (utils/nearby-area.ts): the posts read is then whole. Null
 * when there is no copy and the node can't be asked: the read is as usual, and the prune keeps the newest.
 */
async function nearbyAreaForSync(
    anchorUrl: string, pubKey: string, signer: { publicKey: string; privateKey: string } | null,
): Promise<NearbyAreaCopy | null> {
    let copy = await readNearbyAreaCopy(anchorUrl, pubKey);
    const now = Date.now();
    if (signer && (!copy || now - copy.checkedAt >= NEARBY_AREA_RECHECK_MS || copy.checkedAt > now)) {
        // Loaded here, as the identity is: only a by-area community's cycle needs the signed read.
        const { readMemberArea } = await import('../utils/member-area');
        const said = await readMemberArea(anchorUrl, signer);
        if (said !== undefined) {
            copy = nextNearbyAreaCopy(copy, pubKey, said ? { lat: said.lat, lng: said.lng } : null, now);
            try {
                await storeNearbyAreaCopy(anchorUrl, copy);
            } catch (e) {}
        }
    }
    return copy;
}

/**
 * Write a pushed listing change into this phone's cache, through applyDelta. Returns false — and writes
 * nothing — when the change should go through the full catch-up sync as it always did:
 *   - the socket's node is no longer the active one (the cache belongs to another community now);
 *   - it is this member's own listing, one they accepted, one they have an open deal on or a conversation
 *     about: one person, not a crowd, and their deals, chats and offer gate need the sync, not just the row;
 *   - a removal of a cached event or poll, whose removal means more than a cancelled row (an event's chat
 *     goes read-only; the rule for pushes is offers and needs only).
 * A removal of a page of Local knowledge is written here: the page is not in `posts`, so no tie above holds it, and the write
 * takes it out of Learn's copy at once (utils/db.ts applyLivePostRow).
 * Throws only if the write itself fails; the caller then rings the doorbell instead.
 */
export async function applyLivePostChange(
    change: LivePostChange,
    ctx: { anchorUrl: string | null; selfPubkey: string | null },
): Promise<boolean> {
    if (!ctx.anchorUrl) return false;
    const expectedDbName = getDatabaseFilenameForNode(ctx.anchorUrl);
    const activeAnchor = await AsyncStorage.getItem('beanpool_anchor_url');
    if (getDatabaseFilenameForNode(activeAnchor) !== expectedDbName) return false;

    const self = ctx.selfPubkey;
    const postId = change.kind === 'upsert' ? change.post.id : change.id;
    if (change.kind === 'upsert' && self && (change.post.authorPublicKey === self || change.post.acceptedBy === self)) return false;
    const ties = await localPostTies(postId);
    if (ties.openDeal || ties.conversation) return false;
    if (self && ties.authorPubkey === self) return false;
    if (change.kind === 'remove' && ties.type !== null && !LIVE_POST_TYPES.has(ties.type)) return false;

    liveLog.push({ seq: ++liveSeq, dbName: expectedDbName, change });
    if (liveLog.length > LIVE_LOG_MAX) liveLog.splice(0, liveLog.length - LIVE_LOG_MAX);
    // On a by-area community a push adds a row between reads: the phone keeps itself to its `max` after it.
    const nearby = await nearbyKeepFor(ctx.anchorUrl, self);
    await applyDelta({ liveChanges: [change], ...(nearby ? { postsNearby: nearby } : {}) }, expectedDbName);
    return true;
}

/** DeviceEventEmitter event fired when a performSync cycle ends, with `{ success: boolean }`. */
export const PILLAR_SYNC_ENDED = 'pillar_sync_ended';

/** performSync's answer while another cycle is running: it ran nothing. */
export const ALREADY_SYNCING = 'Already syncing';
/** performSync's answer when the copy it was writing was cleared under it (copyGeneration): it stored nothing. */
export const COPY_CLEARED = 'The local copy was cleared during the sync';
/** performSync's answer when this phone holds no copy of the node's profile and the node didn't answer for one: it read
 *  nothing, so a community that syncs by area is never read whole. The next sync asks again. */
export const PROFILE_UNREAD = "The community's profile could not be read";
/** How long a Force Resync waits for a cycle already running to end before it runs its own (performSyncWhenFree). */
export const RESYNC_WAIT_MS = 90_000;

// Resolved as the running cycle ends, when PILLAR_SYNC_ENDED is emitted; null while none runs.
let cycleEnd: Promise<void> | null = null;

/**
 * performSync for a reset that needs a cycle of its own on the copy it has just cleared (Force Resync). A cycle already
 * running answered 'Already syncing', and Force Resync said "Success" over a copy nothing was refilling: the running
 * cycle writes nothing into a cleared copy (copyGeneration). So that cycle is waited out, up to `waitMs`, and this one
 * runs after it. Still refused after that, the answer stays ALREADY_SYNCING, never a success.
 */
export async function performSyncWhenFree(
    onProgress?: (step: number, total: number, stage: string) => void,
    waitMs = RESYNC_WAIT_MS,
): Promise<SyncResult> {
    const until = Date.now() + waitMs;
    for (;;) {
        const result = await performSync(onProgress);
        const left = until - Date.now();
        if (result.errorMessage !== ALREADY_SYNCING || left <= 0) return result;
        onProgress?.(1, 5, 'Waiting for the sync already running to finish...');
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([cycleEnd ?? Promise.resolve(), new Promise<void>(resolve => { timer = setTimeout(resolve, left); })]);
        clearTimeout(timer);
    }
}

/**
 * What Force Resync tells the member once its own sync has answered (performSyncWhenFree): "Success" only when the copy
 * it cleared was read again; otherwise that it was cleared and will fill with the next sync, and why not yet. A refusal
 * about this key's standing (members only, a private preview, a closed account) refuses the next sync too: the notice
 * says the node's sentence instead, or nothing more when a preview's refusal left the standing unclear.
 */
export function forceResyncNotice(result: Pick<SyncResult, 'success' | 'errorMessage' | 'refusal'>): { title: string; message: string } {
    if (result.success) return { title: t('Success'), message: t('Local database rebuilt, ratings restored, and re-synced from the node.') };
    if (result.errorMessage === 'members_only') {
        return { title: t('Local copy cleared'), message: t('This community shows its listings to members only, so none were downloaded.') };
    }
    if (result.refusal) {
        const lines = refusalLines(result.refusal);
        return { title: t('Local copy cleared'), message: [lines.title, lines.body].filter(Boolean).join('\n\n') };
    }
    if (result.errorMessage === 'private_preview' || result.errorMessage === 'account_closed') {
        return { title: t('Local copy cleared'), message: '' };
    }
    const message = result.errorMessage === ALREADY_SYNCING
        ? t('A sync that was already running has not finished yet. Your community downloads again with the next sync, which the app runs on its own.')
        : t('The download did not finish. Your community downloads again with the next sync, which the app runs on its own.');
    return { title: t('Local copy cleared'), message };
}

/** When the last cycle started (0 before any): a wide doorbell's deferred sync is dropped when one started after it (ws-client.ts). */
let lastCycleStartedAt = 0;
export function lastPillarSyncStartedAt(): number {
    return lastCycleStartedAt;
}

/**
 * True while a sync is queued (debounce window, or a trailing sync's cooldown) or running. The market uses it so a sync
 * that is still downloading on a slow connection is not reported as "trouble connecting".
 */
export function isPillarSyncActive(): boolean {
    return isSyncing || syncPromise !== null || debounceTimeoutId !== null || trailingTimeoutId !== null;
}

// The copy the last cycle that landed (pillar_sync_done) wrote: its node's file and the copy generation (copyForRead).
let landedCopy: { dbName: string; generation: number } | null = null;

/**
 * Whether a sync cycle has landed on the copy this phone holds now: not one cleared since (copyGeneration), nor another
 * community's. The Market asks as it mounts. The boot sync can end before it listens, and once it landed the Market reads
 * what it wrote, instead of asking the node for a whole sync more over the phone's data each time it mounts (review of PR
 * #2127). In memory: false at each start, until a cycle lands.
 */
export async function syncLandedOnThisCopy(): Promise<boolean> {
    if (!landedCopy) return false;
    try {
        const now = await copyForRead();
        return now.dbName === landedCopy.dbName && now.generation === landedCopy.generation;
    } catch {
        return false;
    }
}

/**
 * Perform the delta-only sync.
 * Returns immediately if hashes match (0 bytes transferred).
 */
export async function performSync(onProgress?: (step: number, total: number, stage: string) => void): Promise<SyncResult> {
    if (isSyncing) return { success: false, merkleRoot: null, deltaCount: 0, durationMs: 0, aborted: true, errorMessage: ALREADY_SYNCING };
    // The copy this cycle writes to (utils/db.ts copyGeneration). Cleared under it, the cycle writes and stores nothing
    // more; a cursor, hold, epoch or cycle time is stored only if the copy is still this one as the write is made.
    const copyGen = copyGenerationNow();
    const sameCopy = () => copyGenerationNow() === copyGen;
    const storeForCopy = (key: string, value: string): Promise<void> => (sameCopy() ? AsyncStorage.setItem(key, value) : Promise.resolve());
    isSyncing = true;
    let endCycle = () => {};
    cycleEnd = new Promise<void>(resolve => { endCycle = resolve; });
    const startTime = Date.now();
    lastCycleStartedAt = startTime;
    // Pushed listing changes applied after this point are replayed over this cycle's writes (liveChangesSince).
    const liveMark = liveSeq;

    onProgress?.(1, 5, 'Discovering Node Connection...');

    const result: SyncResult = {
        success: false,
        merkleRoot: null,
        deltaCount: 0,
        durationMs: 0,
        aborted: false,
    };

    try {
        // Step 1: Discover BeanPool Node
        console.log('[Pillar Sync] Discovering anchor node...');
        const anchorUrl = await discoverAnchor();
        if (!anchorUrl) {
            console.warn('[Pillar Sync] ❌ No anchor found — all candidates failed');
            result.durationMs = Date.now() - startTime;
            result.errorMessage = 'All node URLs failed the health check connection.';
            return result;
        }
        console.log(`[Pillar Sync] ✅ Anchor discovered: ${anchorUrl}`);
        // Pin this sync to the node it started on. Everything fetched below
        // belongs to `anchorUrl`; if the user switches communities mid-sync we
        // must NOT apply it to the newly-active node's local DB.
        const expectedDbName = getDatabaseFilenameForNode(anchorUrl);
        if (ownCardCommunity !== anchorUrl) {
            ownCardCommunity = anchorUrl;
            ownCardWants++;
        }

        // Step 2: Fetch Posts and Balance directly via standard REST APIs
        // Through the identity module, the one reader of the stored key (and a seam a test can stand in for).
        let pubKey = '';
        // The key that signs the by-area community's area read (nearbyAreaForSync).
        let signer: { publicKey: string; privateKey: string } | null = null;
        try {
            const { loadIdentity } = await import('../utils/identity');
            let identity = await loadIdentity();
            // None found: read once more a moment later before the cycle goes on without it (KEY_READ_AGAIN_MS).
            if (!identity?.publicKey || !identity?.privateKey) {
                await new Promise(resolve => setTimeout(resolve, KEY_READ_AGAIN_MS));
                identity = await loadIdentity();
            }
            pubKey = identity?.publicKey || '';
            signer = identity?.publicKey && identity?.privateKey ? { publicKey: identity.publicKey, privateKey: identity.privateKey } : null;
        } catch (e) {
            console.error('[Pillar Sync] Failed to get identity from SecureStore', e);
        }

        if (pubKey) {
            try {
                // Heal offline profile edits BEFORE downloading old state from server.
                // This is the recovery path behind the "saved locally, will publish when you
                // reconnect" promise, so failures are logged loudly (not silently swallowed)
                // and we confirm the node actually stored the avatar before clearing the flag.
                // Only the change waiting for THIS cycle's community (utils/pending-profile-sync.ts): one made in
                // another waits for that one, and is never sent here.
                const waiting = await import('../utils/pending-profile-sync');
                if (await waiting.pendingProfileChange(anchorUrl, pubKey)) {
                    try {
                        // Delegate to the single publisher: it verifies the node actually
                        // stored the avatar before clearing the flag, and sends only what
                        // THIS community holds for the member (a photo chosen in another
                        // community is never sent here: Profile S2).
                        // Pinned to this cycle's community: if the phone switched meanwhile, nothing goes.
                        const { pushProfileToServer } = await import('../utils/db');
                        const ok = await pushProfileToServer({ community: anchorUrl });
                        console.log(ok
                            ? '[Pillar Sync] Successfully healed pending profile sync'
                            : '[Pillar Sync] Profile heal deferred — will retry next sync');
                    } catch (healErr) {
                        console.warn('[Pillar Sync] Profile heal attempt failed (will retry next sync):', healErr);
                    }
                } else if ((await waiting.waitingArchetype(anchorUrl, pubKey)) || (await waiting.waitingRemoval(anchorUrl, pubKey))) {
                    // A quiz taken in another community, or a removal: this one's turn, and only the result (or the null) goes (utils/working-style.ts).
                    const { pushWaitingArchetype } = await import('../utils/db');
                    await pushWaitingArchetype({ community: anchorUrl }).catch((healErr: unknown) => {
                        console.warn('[Pillar Sync] Working style heal failed (will retry next sync):', healErr);
                    });
                }
            } catch (e) {}
        }

        // What kind of node this is, known before anything is read. A phone with no copy of the profile (a restore on a
        // fresh install, a first boot whose tab strip hasn't asked yet) read a community that syncs by area the old way:
        // every listing, 2.16 MB and 10,000 listings a cycle, and no members at all (scratch/global-node/
        // REPORT-1792-first-sync-2026-10-16.md, result 3). So with no copy the node is asked (one small read), and with
        // no answer the cycle ends here, having read nothing; the next one (the socket, the app's return, the 5-minute
        // timer) asks again, and the app shows what it holds meanwhile. Without the phone's key nothing reads by area.
        // A copy an hour old or more (NODE_PROFILE_FRESH_MS) is asked again too, at most one small read an hour: a copy
        // from before the node turned listings or members by area on read the whole board once more (review of #1999,
        // NB1: 60 requests, 2.16 MB gz, 10,000 listings). That copy is used only when the node doesn't answer.
        let profile: NodeProfile | null = null;
        if (pubKey) {
            const held = await getCachedNodeProfile(anchorUrl);
            profile = held && nodeProfileIsFresh(held) ? held : ((await fetchNodeProfile(anchorUrl)) ?? held);
            if (!profile) {
                console.warn(`[Pillar Sync] ${anchorUrl} didn't say what kind of community it is; nothing read this cycle.`);
                result.errorMessage = PROFILE_UNREAD;
                result.durationMs = Date.now() - startTime;
                return result;
            }
        }

        // The reader's own balance, ledger and deals are not asked where their feature is in preview (utils/reads-own.ts;
        // the global node, whose Ledger and Your deals are Example Valley's): from the node's profile just read and the
        // account's own set as last answered. Everywhere else, as before.
        const readerSet = pubKey ? readerFeaturesHeld.get(readerFeaturesKey(anchorUrl, pubKey))?.features ?? null : null;
        const readsOwnHere = (feature: 'beans' | 'escrow') => readsOwnWith(feature, profile?.features, readerSet);

        onProgress?.(2, 5, 'Synchronizing Members & Profiles...');
        const kLastSync = await getSyncCursorKey(StorageKeysConfig.LAST_SYNC);
        const kEpoch = await getSyncCursorKey(StorageKeysConfig.IDENTITY_EPOCH);
        let lastSyncParam = '';
        let incrementalSinceIso = '';
        try {
            const lastSync = await AsyncStorage.getItem(kLastSync);
            if (lastSync) {
                // Incorporate a 5-minute time buffer to account for clock drift between client and server
                const driftAdjusted = Math.max(0, parseInt(lastSync, 10) - 300_000);
                // Convert numeric timestamp to ISO-8601 string for SQLite comparison
                incrementalSinceIso = new Date(driftAdjusted).toISOString();
                lastSyncParam = `&updatedAfter=${encodeURIComponent(incrementalSinceIso)}`;
            }
        } catch (e) {}

        const kLastMembersSync = await getSyncCursorKey('members_last_sync');
        const lastMembersSync = await AsyncStorage.getItem(kLastMembersSync);
        // The members delta's own cursor, set only while it trails kLastSync: a members delta that did not land (the node
        // busy, a network error, an answer this phone did not apply) leaves it where that read asked from, and the next
        // sync asks again from there. A delta from before the node's avatarKeysSince is answered with the whole directory
        // (the faces heal, engine/avatar-keys.ts on the server) under the heavy-read cap, which may answer 503
        // heavy_read_busy: moving on past it got the phone a plain delta, and its faces stayed broken until the hourly
        // whole read (review of PR #1656). Only the members delta waits: kLastSync is the posts cursor too, and a photo
        // heal's next page (engine/photo-keys.ts) comes only to a newer one. Unset, a sync asks what it always did.
        const kMembersHeld = await getSyncCursorKey('members_held_since');
        let membersHeld = await AsyncStorage.getItem(kMembersHeld);
        // Set below by this cycle's members reads: the cursor of a delta that did not land, or that one landed.
        let membersHoldAt = '';
        let membersLanded = false;

        let localMembersCount = 0;
        try {
            const database = await getDb();
            const membersRow = await database.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM members');
            localMembersCount = membersRow?.count || 0;
        } catch (e) {
            console.error('[Pillar Sync] Failed to query local members count', e);
        }

        // A community that says `membersOnDemand` or `openMembership` (the worldwide one, DESIGN-global-members-by-area
        // §2.2; node-profile.ts membersByKey): this phone never reads its directory whole nor asks for everyone who changed.
        // It holds the cards it has a reason to show and asks for those by key once the cycle has landed
        // (syncMembersOnDemand). Anywhere else, every request is as it was. A node that refuses the whole read as
        // `members_on_demand` turns it on below (a copy from before its switch).
        let membersOnDemand = membersByKey(profile?.features);

        let shouldFetchMembers = !lastMembersSync ||
                                   (Date.now() - parseInt(lastMembersSync, 10)) > 3600_000 ||
                                   localMembersCount === 0;

        // If the local posts cache is empty (fresh install, recovery/restore, or a wipe
        // that left the sync cursor behind), an incremental `updatedAfter` fetch would
        // return only recently-changed posts and the market would look empty/incomplete.
        // Force a full re-pull in that case so a wiped cache heals in one sync — this also
        // re-enables the fast-first-paint below. Steady state (posts present) stays incremental.
        // The local count only matters when we already hold a sync cursor or a held read; without either it's a
        // full pull regardless, so skip the extra COUNT query on every cursor-less cycle.
        // A posts read the page cap cut short (POSTS_PAGE_CAP) carries on where it stopped, from the cursor it read from:
        // only a read that reaches its last page moves kLastSync, and to the time it began, so a listing that changed
        // while it paged (it moves to the top of the node's order, above every page key) is in the next delta.
        const kPostsHeld = await getSyncCursorKey(POSTS_HELD_READ);
        const postsHeldRaw = await AsyncStorage.getItem(kPostsHeld);
        let postsHeld = heldPostsRead(postsHeldRaw);
        let localPostsCount = 0;
        if (lastSyncParam || postsHeld) {
            try {
                const database = await getDb();
                const postsRow = await database.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM posts');
                localPostsCount = postsRow?.count || 0;
            } catch (e) {}
        }
        let postsIsIncremental = !!lastSyncParam && localPostsCount > 0;
        // A held read whose cache has been emptied since (Force Resync, a wipe, the members-only drop) starts again whole,
        // from its first page: carried on below its key, a whole read would never read the listings above it again. So
        // does a held delta with no cursor to be a delta of. The stored hold goes with it, so no later cycle resumes it
        // (and moves the cursor back to when it began).
        if (postsHeld && (localPostsCount === 0 || (postsHeld.since !== '' && !postsIsIncremental))) postsHeld = null;
        if (postsHeld && postsHeld.tries >= POSTS_HELD_TRIES) {
            console.warn(`[Pillar Sync] The posts read has been held at one page for ${postsHeld.tries} syncs; reading it again from its first page.`);
            // A whole read starts again whole. A kLastSync stored beside it (one left with an emptied copy, which is why
            // the read was whole) made it a delta from that cursor, and the listings below the held key never came
            // (review of PR #1719 fix round 1, NB-2: R8). A held delta starts again from kLastSync, where it began.
            if (postsHeld.since === '') postsIsIncremental = false;
            postsHeld = null;
        }
        // A community that syncs listings by area (utils/posts-nearby.ts, the node's profile `nearbyListings`): the posts
        // read says `nearby=1` and gets its member's set. Anywhere else, and without the phone's key, every request below is
        // as it always was.
        const nearbyLimits = profile?.features.nearbyListings ?? null;
        let nearbyArea: NearbyAreaCopy | null = null;
        // The set this phone holds, the `tied` the node hashed with it, and the node's hash of them: the read sends the hash
        // back (`setHash`), and while that is still the set the node names none, only echoes the hash; once it moved, a node
        // that knows `setDiff=1` names what changed, which this phone applies and checks against the new hash before it
        // writes it (utils/posts-nearby.ts nearbyLastSet).
        let nearbyHeld: { set: string[]; tied: string[]; hash: string } | null = null;
        // The tag of the last read that landed whole: sent with a delta, it is answered 304 while nothing in the set changed,
        // whatever the cursor (the node's tag leaves it out: REPORT-geosync-load-B, item 3).
        let nearbyTag: string | null = null;
        if (nearbyLimits) {
            nearbyArea = await nearbyAreaForSync(anchorUrl, pubKey, signer);
            nearbyHeld = await readNearbyHeld();
            nearbyTag = await readNearbyTag();
            // No held read: the set is a few pages, and each of them names all of it.
            postsHeld = null;
            // A first read by area, or an area that moved: the new neighbourhood, whole.
            if (nearbyArea?.whole) postsIsIncremental = false;
        }
        if (postsHeldRaw !== null && !postsHeld) await AsyncStorage.removeItem(kPostsHeld);
        if (postsHeld) postsIsIncremental = postsHeld.since !== '';
        let postsSyncParam = postsHeld
            ? (postsHeld.since ? `&updatedAfter=${encodeURIComponent(postsHeld.since)}` : '')
            : postsIsIncremental ? lastSyncParam : '';
        let postsSinceIso = postsHeld ? postsHeld.since : postsIsIncremental ? incrementalSinceIso : '';
        let postsReadStartedAt = postsHeld ? postsHeld.startedAt : Date.now();
        // Set below when this cycle's read stops before its last page: where the next one carries on.
        let postsHoldAt: HeldPostsRead | null = null;
        // A 304 to the read: nothing to write, and nothing that moves the cursor.
        let postsNotModified = false;
        // False when a take-over's read changed under it and the rows that changed could not all be read: its rows are
        // written, but nothing is dropped, and the epoch stays as held, so the next cycle replaces again.
        let postsReplaceSafe = true;
        // The ids the take-over's catch-up read carried and its pull didn't: they count as the node's, never as part of
        // the pull's answer (utils/posts-replace.ts `sentOnly`).
        let postsSentOnly: string[] = [];
        // A by-area read that stopped before its last page: what it read is written and reconciled, but the cursor stays.
        let postsCursorStays = false;

        // Each request gets its own 30s budget (extended for heavy initial payloads), started when
        // THAT request starts. Two controllers armed at the top of the cycle used to be shared by
        // every fetch below, so on a slow connection a 29s posts download spent the whole budget and
        // balance, members, projects and both transaction fetches were aborted by us within a second
        // (measured on the emulator, 2026-09-18) — the market then waited for another full cycle.
        const timeouts = requestTimeouts();

        // Tables whose change-status was already decided from the RAW response text
        // this cycle — the stringify gate before applyDelta must not re-hash them.
        const rawGated = new Set<string>();

        let postsData: any;
        // The node's identity epoch as this pull found it, and as this phone last stored it (EPOCH_HEADER).
        let epochNow: string | null = null;
        let epochHeld: string | null = null;
        let takenOver = false;
        // Tables applied THIS cycle OUTSIDE the batch (the early fast-paint write, below).
        // If the batch below fails we must invalidate these fingerprints too —
        // otherwise a write that recorded its fingerprint but didn't durably land
        // (e.g. applyDelta's node-switch contamination guard returned early) would be
        // treated as applied and skipped forever.
        const earlyApplied = new Set<string>();
        // Whether the whole pull after a take-over has replaced the posts cache (utils/db.ts `postsReplace`).
        let postsReplaced = false;
        // Whether an early write wrote nothing (the member switched community while it waited for the sync lock,
        // and maybe back): the cycle goes on for the other tables, but its cursor stays, so the next cycle reads those
        // posts again, and their fingerprints go, so it writes them.
        let postsUnwritten = false;
        // Whether the posts this read carries were written by the early write, not the cycle's batch.
        let postsWrittenEarly = false;
        // The end of a cycle whose copy was cleared under it (copyGeneration): what it recorded as applied is forgotten
        // and nothing is stored, so the next cycle reads the fresh copy whole.
        const copyCleared = (tables: string[] = []): SyncResult => {
            console.warn(`[Pillar Sync] The local copy of ${anchorUrl} was cleared during the sync; nothing more is written or stored.`);
            timeouts.clear();
            forgetCycleFingerprints(anchorUrl, [...tables, ...rawGated, 'posts', 'membersDelta', ...earlyApplied]);
            result.aborted = true;
            result.errorMessage = COPY_CLEARED;
            result.durationMs = Date.now() - startTime;
            return result;
        };
        // Fast first paint: on the FIRST (full) sync for this node the marketplace is
        // still showing its loading spinner, and the remaining pillars below (balance,
        // members, crowdfund, transactions, ratings) can add several seconds on a slow
        // node before the single end-of-cycle applyDelta runs. Write the posts to SQLite
        // and tell the marketplace to render NOW, then drop them from the batch so we
        // don't re-write the same rows (the double-apply that historically starved the
        // sync lock). Runs only on a FULL posts fetch (first sync, or a healed empty cache)
        // — steady-state incremental cycles keep the single batched apply untouched.
        // False when the write threw: the posts go with the batch.
        const writePostsEarly = async (posts: any[]): Promise<boolean> => {
            let done = false;
            try {
                const wrote = await applyDelta({ posts, ...(takenOver && postsReplaceSafe ? { postsReplace: true, postsSentOnly } : {}), ...liveChangesSince(liveMark, expectedDbName) }, expectedDbName, copyGen);
                // Not written (the member switched community while this batch waited for the sync lock, or the copy was
                // cleared): the epoch stays as held, so the next cycle replaces the cache again.
                postsReplaced = takenOver && postsReplaceSafe && wrote;
                if (wrote === false) {
                    postsUnwritten = true;
                    forgetCycleFingerprints(anchorUrl, ['posts']);
                }
                earlyApplied.add('posts');
                rawGated.delete('posts');
                done = true;
                if (wrote !== false) {
                    const { DeviceEventEmitter } = require('react-native');
                    DeviceEventEmitter.emit('sync_data_updated');
                }
            } catch (e) {
                console.warn('[Pillar Sync] Early posts apply failed (will apply in batch):', e);
            }
            return done;
        };
        try {
            // `types=` opts in to events (docs/events-on-the-map.md §2.6). Without it the node leaves them out, which
            // is what keeps builds that predate events from ever caching one. This read names Local knowledge too
            // (SYNC_TYPES_QUERY): its pages are kept in their own table, never in `posts` (utils/db.ts writeKnowledgePost).
            // `paged=1` asks for the read paged by key (POSTS_NEXT_HEADER), `pageAfter` for the page below a key. By area,
            // `setOnce=1`: the node names the member's set on the read's last page only (utils/posts-nearby.ts nearbyPageOf),
            // and with `setHash` not at all while the set this phone holds is still the set; with `setDiff=1` beside it, as what
            // changed once it moved (a node before it ignores it and names the set whole).
            const nearbyQuery = () => `limit=200&sync=true&nearby=1&setOnce=1${nearbyHeld ? `&setHash=${encodeURIComponent(nearbyHeld.hash)}&setDiff=1` : ''}`;
            // `tag`: this phone's own If-None-Match (a by-area delta's first page), where the platform cache knows no URL it
            // never asked; the platform passes its 304 through as one.
            const pullPosts = (cursor: string, after: string | null = null, tag: string | null = null) => fetch(`${anchorUrl}/api/marketplace/posts?${nearbyLimits ? nearbyQuery() : 'limit=1000&sync=true'}&${SYNC_TYPES_QUERY}${cursor}&${after ? `pageAfter=${encodeURIComponent(after)}` : 'paged=1'}`, {
                method: 'GET',
                headers: { 'Accept': 'application/json', ...(tag ? { 'If-None-Match': tag } : {}) },
                signal: timeouts.signal(30000)
            });
            // A page's rows, or null for a body that isn't a list: never a throw, which would end the cycle after the first
            // page's fingerprint was recorded, and the next cycle would skip that page as applied.
            const rowsOf = async (res: { text(): Promise<string> }): Promise<any[] | null> => {
                try {
                    const rows = JSON.parse(await res.text());
                    return Array.isArray(rows) ? rows : null;
                } catch {
                    return null;
                }
            };
            // The pages after one, while the node hands out a next key, up to POSTS_PAGE_CAP pages in all. A page that
            // doesn't come (a failure, a refusal, another server answering, the visitors' view, a body that isn't a list)
            // stops the read where it is: what came is written, and `stoppedAt` is the key the next cycle asks for.
            // With `writePage`, each page is handed to it as it comes and not kept; one it didn't write stops the read
            // at that page too.
            const laterPages = async (cursor: string, next: string | null, pagesRead: number, writePage: ((rows: any[]) => Promise<boolean>) | null = null) => {
                const rows: any[] = [];
                let pages = pagesRead;
                while (next) {
                    if (pages >= POSTS_PAGE_CAP) return { rows, stoppedAt: next, pages };
                    const res = await pullPosts(cursor, next).catch(() => null);
                    if (!res || !res.ok || epochOf(res) !== epochNow || await postsViewRefusal(res, anchorUrl, pubKey)) return { rows, stoppedAt: next, pages };
                    const page = await rowsOf(res);
                    if (!page) return { rows, stoppedAt: next, pages };
                    if (!writePage) rows.push(...page);
                    else if (!(await writePage(page))) return { rows, stoppedAt: next, pages };
                    pages++;
                    next = nextPageKeyOf(res);
                }
                return { rows, stoppedAt: null as string | null, pages };
            };
            // A by-area delta carries the tag of the last read that landed whole; a whole read never does (it holds nothing to
            // confirm: a first read, a moved area, an emptied copy).
            let postsRes = await pullPosts(postsSyncParam, postsHeld?.after ?? null, nearbyLimits && postsIsIncremental ? nearbyTag : null);
            // The node answered the held page (whatever it said): one more cycle that asked for it. Stored now, so a cycle
            // the answer ends counts too.
            if (postsHeld) {
                postsHeld = { ...postsHeld, tries: postsHeld.tries + 1 };
                await storeForCopy(kPostsHeld, JSON.stringify(postsHeld));
            }
            epochNow = epochOf(postsRes);
            epochHeld = epochNow === null ? null : await AsyncStorage.getItem(kEpoch);
            takenOver = epochNow !== null && epochHeld !== null && epochHeld !== epochNow;
            if (takenOver) {
                // Another server took over this node. Its cursors and fingerprints describe the old one: they go,
                // and the rest of this cycle is a whole sync. The new epoch is stored only once that has landed.
                console.warn(`[Pillar Sync] ${anchorUrl} answers identity epoch ${epochNow}, not ${epochHeld}: another server took over. Syncing it whole.`);
                await AsyncStorage.removeItem(kLastSync);
                await AsyncStorage.removeItem(kLastMembersSync);
                await AsyncStorage.removeItem(kMembersHeld);
                await AsyncStorage.removeItem(kPostsHeld);
                membersHeld = null;
                forgetFingerprintsOf(anchorUrl);
                lastSyncParam = '';
                incrementalSinceIso = '';
                shouldFetchMembers = true;
                if (postsIsIncremental || postsHeld) {
                    // A delta, or a held read carrying on below a key: the whole read starts from its first page.
                    postsIsIncremental = false;
                    postsHeld = null;
                    postsSyncParam = '';
                    postsSinceIso = '';
                    postsReadStartedAt = Date.now();
                    // A take-over's whole read is named its set in full: the replace never rests on a hash from before.
                    nearbyHeld = null;
                    postsRes = await pullPosts('');
                    // The epoch stored is that of the server whose whole pull replaces the cache. If the old one
                    // answered it (the address flipping back), that is its own epoch, and the next cycle does this again.
                    epochNow = epochOf(postsRes);
                }
            }
            if (!postsRes.ok && postsRes.status !== 304) {
                // A local community refuses its listings to a phone whose key is no member there (2026-09-28): noted for
                // the Market, which says so with the way to the global community (utils/members-only-listings.ts). So are
                // a private preview's refusal and a closed account's, each with its code: an answer, not a lost connection.
                const answer = postsRes.status === 401 || postsRes.status === 403 ? await postsRes.json().catch(() => null) : null;
                const membersOnly = isMembersOnlyAnswer(postsRes.status, answer);
                const refusal = refusalOf(postsRes.status, answer);
                // A 401 (an unsigned read) leaves the note as it was: it says nothing about membership, and the Market's
                // members-only card must never show a member for it (PR #1286). A key-holding phone always signs, so a
                // real non-member gets the 403. A preview's 403 is the same for an unsigned read, so what it notes is the
                // membership probe's word, signed with this phone's key (noteAfterPreview).
                const note = postsRes.status === 401 ? undefined
                    : refusal?.code === 'private_preview' ? await noteForPreview(anchorUrl, signer, refusal)
                    : refusal;
                // Said in the log, never a quiet end: the cycle fails, and the Market's wait asks for one more (market.tsx).
                // In the node's own words: a signed read is refused 401 too, its timestamp stale on a phone whose clock is
                // off (apps/server/src/engine/member-signature.ts), which no second try clears. Unsigned only when this
                // phone had no key to sign with, the one thing it knows (review of PR #2127).
                if (postsRes.status === 401) {
                    const said = typeof answer?.error === 'string' ? `: "${answer.error.slice(0, 200)}"` : '';
                    console.warn(`[Pillar Sync] ${anchorUrl} refused the posts read (401${said})${signer ? '' : '; this phone could not read its key, so it went unsigned'}.`);
                }
                if (note !== undefined) await noteRefusal(anchorUrl, note);
                // Only a 403 drops: the node checked this phone's signature and says its key is no member here. A 401 means
                // only that the read went unsigned (a locked iPhone can't read its key in a background sync; a community
                // switch in flight), which says nothing about membership: the cache stays (PR #1286 review 4125870399).
                if (membersOnly && postsRes.status === 403) {
                    // What this phone cached of the community's listings before it was refused them (its key is no
                    // member there) is not its to keep showing: it goes, never another community's and never the phone's
                    // own posts (utils/db.ts applyDelta `postsRefused`), and the Market shows the members-only card. The
                    // cursor and fingerprints go with it, so the sync after the phone may read them again is a whole one.
                    const { DeviceEventEmitter } = require('react-native');
                    try {
                        if (await applyDelta({ postsRefused: true }, expectedDbName)) {
                            await AsyncStorage.removeItem(kLastSync);
                            await AsyncStorage.removeItem(kPostsHeld);
                            forgetFingerprintsOf(anchorUrl);
                            DeviceEventEmitter.emit('sync_data_updated');
                        }
                    } catch (e) {
                        console.warn('[Pillar Sync] Could not drop the listings of a community that keeps them for its members:', e);
                    }
                    DeviceEventEmitter.emit('members_only_listings');
                }
                timeouts.clear();
                result.durationMs = Date.now() - startTime;
                // A preview's or a closed account's refusal is said by its code, with the note the Market shows, so Force
                // Resync says it too and never promises a download with the next sync (forceResyncNotice).
                result.errorMessage = membersOnly ? 'members_only' : refusal ? refusal.code : `Posts fetch failed with status: ${postsRes.status}`;
                if (note && note.code !== 'members_only') result.refusal = note;
                return result;
            }
            await noteRefusal(anchorUrl, null);
            // The visitors' view reaching a member (G9c, utils/posts-view.ts) goes the same way as a failed
            // fetch: nothing written, the cursor not moved, and the next sync asks again.
            const viewRefusal = await postsViewRefusal(postsRes, anchorUrl, pubKey);
            if (viewRefusal) {
                timeouts.clear();
                result.durationMs = Date.now() - startTime;
                result.errorMessage = viewRefusal;
                return result;
            }
            // A by-area community's answer carries its member's set (utils/posts-nearby.ts), read below on its own. A bare
            // list (the node's switch went off since this phone heard its profile) is read as any other. Anything else is
            // an answer this phone can't read: a failed read, so the cursor stays and the next cycle asks again, never a
            // plain read that writes nothing and moves the cursor past what changed (the review of #1778, finding 6). So is
            // a read's last page that names no set: the first page here when the node hands out no next key. One that names
            // what changed but doesn't check out (nearbyLastSet) also forgets the set this phone holds, with its hash, `tied` and
            // tag, so the next read sends no hash and is named the set whole: never a silently wrong set.
            let nearbyFirst: NearbyPage | null = null;
            let nearbyPlain: any;
            if (nearbyLimits && postsRes.status !== 304) {
                const body = JSON.parse(await postsRes.text());
                nearbyFirst = nearbyPageOf(body);
                if (nearbyFirst && !nextPageKeyOf(postsRes) && !nearbyLastSet(nearbyFirst, nearbyHeld, nearbySetHash)) {
                    if (nearbyFirst.diff) await applyDelta({ postsNearby: { forget: true } }, expectedDbName, copyGen).catch(() => false);
                    nearbyFirst = null;
                }
                if (!nearbyFirst && !Array.isArray(body)) {
                    timeouts.clear();
                    result.durationMs = Date.now() - startTime;
                    result.errorMessage = 'The listings answer by area was not one this phone can read';
                    return result;
                }
                if (!nearbyFirst) nearbyPlain = body;
            }
            if (postsRes.status === 304) {
                // Nothing changed since the copy this URL last fetched. The read stops at its first page, and the cursor
                // stays where it is, as a held read does.
                postsNotModified = true;
            } else if (nearbyLimits && nearbyFirst) {
                // The member's set, paged by key until the node hands out no next key. Each page is written as it comes, and
                // the last one names the whole set (a node before `setOnce` names it on each): that is the set this phone
                // keeps. Then what it holds outside the set goes (never the member's own or tied), what it lacks comes by
                // `ids=`, and it keeps at most `max` others. After a take-over this is the replace: exact, where
                // utils/posts-replace.ts's recency rule guesses. A last page that names no set but echoes the hash this phone
                // sent ends the read with the set it holds; one that does neither cuts the read short (nearbyLastSet).
                const keep = { area: nearbyArea?.area ?? null, max: nearbyLimits.max };
                const writeNear = async (delta: any): Promise<boolean> => {
                    const wrote = await applyDelta({ ...delta, ...liveChangesSince(liveMark, expectedDbName) }, expectedDbName, copyGen);
                    if (wrote === false) {
                        postsUnwritten = true;
                        forgetCycleFingerprints(anchorUrl, ['posts']);
                    }
                    return wrote !== false;
                };
                const changed = () => {
                    try {
                        const { DeviceEventEmitter } = require('react-native');
                        DeviceEventEmitter.emit('sync_data_updated');
                    } catch (e) {}
                };
                // The latest set a page named (a node before `setOnce` names it on each), for a read cut short.
                let named = nearbyLastSet(nearbyFirst, null);
                let last = nearbyFirst;
                let rows = nearbyFirst.posts.length;
                // The tag a read leaves goes with its first write, and is stored again once every row of its set is held. Only
                // a tag every page of the read carried: each page's tag describes the set as it stood then, and a listing
                // changed after page 1 moves above every key this read hands out, so a later page's tag names a version this
                // phone doesn't hold, and the next delta would be answered 304 over it (review of #1805, finding 1).
                let lastTag = postsRes.headers.get('etag');
                let complete = await writeNear({ posts: nearbyFirst.posts, ...(nearbyTag ? { postsNearby: { tag: null } } : {}) });
                if (complete) changed();
                let next = complete ? nextPageKeyOf(postsRes) : null;
                let pages = 1;
                while (complete && next) {
                    const res = pages < POSTS_PAGE_CAP ? await pullPosts(postsSyncParam, next).catch(() => null) : null;
                    const page = res && res.ok && epochOf(res) === epochNow && !(await postsViewRefusal(res, anchorUrl, pubKey))
                        ? nearbyPageOf(await res.json().catch(() => null)) : null;
                    if (!res || !page || !(await writeNear({ posts: page.posts }))) {
                        complete = false;
                        break;
                    }
                    named = nearbyLastSet(page, null) ?? named;
                    last = page;
                    if (res.headers.get('etag') !== lastTag) lastTag = null;
                    rows += page.posts.length;
                    pages++;
                    next = nextPageKeyOf(res);
                }
                const ended = complete ? nearbyLastSet(last, nearbyHeld, nearbySetHash) : null;
                // Every page came, and the last named what changed but it doesn't check out against the set held: that set
                // goes (set, hash, `tied`, tag) and the cursor stays, so the next read sends no hash and is named the set whole.
                if (complete && !ended && last.diff) await writeNear({ postsNearby: { forget: true } });
                if (!ended) complete = false;
                const read = ended ?? named;
                let fetched = 0;
                // A read cut short before any page named the set: only the cap's prune, nothing dropped by a set.
                if (!postsUnwritten && !read) await writeNear({ postsNearby: keep });
                // The node's set is stored with its hash; one whose `tied` this phone can't read is stored without (the next
                // read is named it in full). The set held, echoed, is reconciled with as it stands.
                const storeHeld = read?.named ? { setHash: read.tied ? read.setHash : null } : {};
                if (!postsUnwritten && read && await writeNear({ postsNearby: { set: read.set, ...(read.tied ? { tied: read.tied } : {}), ...storeHeld, ...keep } })) {
                    // The set's listings this phone lacks: one that came into it without changing (a nearer one went), or one
                    // on a page this read didn't reach. NEARBY_IDS_PER_READ a read, NEARBY_ID_READS_PER_CYCLE reads a cycle;
                    // the rest come next cycle. One the node won't hand out is left out, and nothing else changes for it.
                    const held = new Set((await (await getDb()).getAllAsync<{ id: string }>('SELECT id FROM posts')).map(r => r.id));
                    const missing = [...new Set(read.set)].filter(id => !held.has(id));
                    for (const ids of nearbyIdReads(missing)) {
                        const res = await fetch(`${anchorUrl}/api/marketplace/posts?ids=${ids.map(encodeURIComponent).join(',')}&sync=true&${EVENT_TYPES_QUERY}`, {
                            method: 'GET',
                            headers: { 'Accept': 'application/json' },
                            signal: timeouts.signal(30000),
                        }).catch(() => null);
                        const answer = res && res.ok && epochOf(res) === epochNow ? await res.json().catch(() => null) : null;
                        if (!Array.isArray(answer)) break;
                        const asked = new Set(ids);
                        const theirs = answer.filter(p => asked.has(String(p?.id)));
                        if (theirs.length > 0 && !(await writeNear({ posts: theirs, postsNearby: keep }))) break;
                        fetched += theirs.length;
                    }
                    // Every row of the set held: the read's tag describes what this phone holds, so the next delta sends it.
                    if (complete && fetched === missing.length && lastTag) await writeNear({ postsNearby: { tag: lastTag } });
                    if (takenOver) postsReplaced = complete;
                    // The whole read the area's move asked for has landed: the next ones are deltas again.
                    if (complete && !postsIsIncremental && nearbyArea?.whole) {
                        const now = await readNearbyAreaCopy(anchorUrl, pubKey);
                        if (now && sameArea(now.area, nearbyArea.area)) await storeNearbyAreaCopy(anchorUrl, { ...now, whole: false }).catch(() => {});
                    }
                    changed();
                }
                if (!complete) postsCursorStays = true;
                postsWrittenEarly = true;
                console.log(`[Pillar Sync] Received ${rows} listing(s) of this member's set of ${read ? read.set.length : '?'}${ended && !ended.named ? ' (unchanged)' : ''} in ${pages} page(s), ${fetched} more by id${complete ? '' : '; the read stopped, the cursor stays'}`);
            } else {
                postsData = nearbyLimits ? nearbyPlain : await parseIfChanged(postsRes, anchorUrl, 'posts', rawGated);
                // A whole read that isn't a take-over's is written as it comes (review of PR #1719, NB3): its first page
                // now, so the Market draws it while the rest pages in, then each later page in its own write, so no write
                // of up to POSTS_PAGE_CAP pages holds the sync lock. A take-over's needs every page before its replace
                // drops anything, and a delta's goes with the cycle's batch, as they always have.
                let asItComes = !postsIsIncremental && !takenOver;
                if (asItComes && Array.isArray(postsData) && postsData.length > 0) {
                    postsWrittenEarly = await writePostsEarly(postsData);
                    asItComes = postsWrittenEarly;
                }
                let laterWritten = 0;
                const writePage = async (rows: any[]): Promise<boolean> => {
                    try {
                        const wrote = await applyDelta({ posts: rows, ...liveChangesSince(liveMark, expectedDbName) }, expectedDbName, copyGen);
                        if (wrote === false) {
                            postsUnwritten = true;
                            forgetCycleFingerprints(anchorUrl, ['posts']);
                            return false;
                        }
                        laterWritten += rows.length;
                        return true;
                    } catch (e) {
                        console.warn('[Pillar Sync] A page of posts could not be written; the read is held at it:', e);
                        return false;
                    }
                };
                // Nothing more is read for a community the member has just left (the first page went unwritten).
                const rest = await laterPages(postsSyncParam, postsUnwritten ? null : nextPageKeyOf(postsRes), 1, asItComes ? writePage : null);
                if (laterWritten > 0) {
                    try {
                        const { DeviceEventEmitter } = require('react-native');
                        DeviceEventEmitter.emit('sync_data_updated');
                    } catch (e) {}
                }
                if (rest.stoppedAt) postsHoldAt = { since: postsSinceIso, after: rest.stoppedAt, startedAt: postsReadStartedAt, tries: 0 };
                // A take-over's whole read in more than one page is no longer one moment of the node: a listing that
                // changed while it paged moved above every key and isn't in it, and the replace would drop it. So the
                // listings changed since it began are read too, and written after it.
                if (takenOver && rest.pages > 1) {
                    const sinceStart = `&updatedAfter=${encodeURIComponent(new Date(Math.max(0, postsReadStartedAt - 300_000)).toISOString())}`;
                    const first = await pullPosts(sinceStart).catch(() => null);
                    const firstRows = first?.ok && epochOf(first) === epochNow ? await rowsOf(first) : null;
                    const changed = firstRows ? await laterPages(sinceStart, nextPageKeyOf(first), 1) : null;
                    if (firstRows && changed && !changed.stoppedAt) {
                        const pulled = new Set([...(Array.isArray(postsData) ? postsData : []), ...rest.rows].map(p => String(p?.id)));
                        const caughtUp = [...firstRows, ...changed.rows];
                        postsSentOnly = caughtUp.map(p => String(p?.id)).filter(id => !pulled.has(id));
                        rest.rows.push(...caughtUp);
                    } else postsReplaceSafe = false;
                }
                if (rest.rows.length > 0) postsData = [...(Array.isArray(postsData) ? postsData : []), ...rest.rows];
                if (postsData !== undefined || laterWritten > 0) {
                    console.log(`[Pillar Sync] Received ${Array.isArray(postsData) ? postsData.length + laterWritten : 'non-array'} posts from server in ${rest.pages} page(s)${rest.stoppedAt ? ', the rest held for the next sync' : ''}`);
                }
            }
        } catch (e: any) {
            timeouts.clear();
            result.durationMs = Date.now() - startTime;
            result.errorMessage = `Posts fetch exception: ${e.message || e}`;
            return result;
        }
        // Cleared while the posts were read (a Force Resync, a wipe): the read stopped at the first page it couldn't
        // write, and nothing else of this cycle is fetched for a copy that is gone.
        if (!sameCopy()) return copyCleared();

        // Tables are added to the delta ONLY when their payload actually changed —
        // applyDelta skips absent tables, so an unchanged fetch costs no parse, no
        // lock and no re-apply.
        const delta: any = {
            accounts: []
        };
        if (Array.isArray(postsData) && !postsWrittenEarly) delta.posts = postsData;

        // The early write of a whole read not written as it came: a take-over's, once every page is in (its replace
        // needs them all), or one whose first early write threw.
        if (!postsIsIncremental && !postsWrittenEarly && Array.isArray(postsData) && (postsData.length > 0 || takenOver)) {
            if (await writePostsEarly(postsData)) delete delta.posts;
        }

        // Fetch balance
        if (pubKey && readsOwnHere('beans')) {
            try {
                const balanceRes = await fetch(`${anchorUrl}/api/ledger/balance/${pubKey}`, {
                    method: 'GET',
                    headers: { 'Accept': 'application/json' },
                    signal: timeouts.signal(30000)
                });
                if (balanceRes.ok) {
                    const balData = await balanceRes.json();
                    // The node's balance is whole hundredths of a Bean (`balance_c`); an answer without one keeps the copy's
                    // last figure rather than writing a guessed 0 over it.
                    if (isHundredths(balData?.balance_c)) {
                        delta.accounts.push({
                            public_key: pubKey,
                            balance_c: balData.balance_c,
                            last_demurrage_epoch: balData.last_demurrage_epoch || 0
                        });
                    }
                }
            } catch (e) {
                console.warn('[Pillar Sync] Balance fetch failed:', e);
            }
        }

        // Fetch directory (members)
        if (membersOnDemand) {
            // No directory read: the cards come by key after the cycle lands (syncMembersOnDemand), never `membersComplete`.
        } else if (shouldFetchMembers) {
            try {
                const directoryRes = await fetch(`${anchorUrl}/api/members`, {
                    method: 'GET',
                    headers: { 'Accept': 'application/json' },
                    signal: timeouts.signal(30000)
                });
                if (directoryRes && directoryRes.ok) {
                    const dirData = await parseIfChanged(directoryRes, anchorUrl, 'members', rawGated);
                    if (dirData !== undefined && Array.isArray(dirData)) {
                        delta.members = dirData;
                        // This /api/members fetch returns the FULL directory (no cursor), so it's
                        // safe for applyDelta to garbage-collect local members absent from it.
                        // applyDelta only GCs when this flag is set — a partial member list never
                        // triggers deletion.
                        delta.membersComplete = true;
                    }
                    // An unchanged directory still counts as a completed hourly check.
                    await storeForCopy(kLastMembersSync, String(Date.now()));
                    // Every member as they are now: no held delta needs to ask again.
                    if (dirData === undefined || Array.isArray(dirData)) membersLanded = true;
                } else if (directoryRes && await refusedAsOnDemand(directoryRes, anchorUrl)) {
                    membersOnDemand = true;
                }
            } catch (e) {
                console.warn('[Pillar Sync] Members fetch failed:', e);
            }
        } else if (incrementalSinceIso) {
            // Incremental member delta — runs every sync cycle the full snapshot above does NOT,
            // so new members and avatar/profile changes propagate within seconds (the WebSocket
            // already triggers a sync on member_joined/profile_updated). This is a PARTIAL list,
            // so we must NOT set membersComplete — otherwise applyDelta would garbage-collect
            // every local member absent from this small delta.
            const membersSinceIso = membersHeld && membersHeld < incrementalSinceIso ? membersHeld : incrementalSinceIso;
            try {
                const deltaRes = await fetch(`${anchorUrl}/api/members?updatedAfter=${encodeURIComponent(membersSinceIso)}`, {
                    method: 'GET',
                    headers: { 'Accept': 'application/json' },
                    signal: timeouts.signal(30000)
                });
                if (deltaRes && deltaRes.ok) {
                    // Separate fingerprint key from the full directory (different payload
                    // shape); usually returns [] which the raw gate skips outright. No
                    // rawGated entry — small payloads go through the stringify gate.
                    const deltaData = await parseIfChanged(deltaRes, anchorUrl, 'membersDelta');
                    if (deltaData !== undefined && Array.isArray(deltaData) && deltaData.length > 0) {
                        delta.members = deltaData;
                        // membersComplete intentionally left unset (partial list → no GC).
                    }
                    // The same answer as the last one applied (undefined), or a list.
                    membersLanded = deltaData === undefined || Array.isArray(deltaData);
                } else if (deltaRes && await refusedAsOnDemand(deltaRes, anchorUrl)) {
                    membersOnDemand = true;
                    // Nothing to hold back for: this node is never asked for everyone who changed again.
                    membersLanded = true;
                }
            } catch (e) {
                console.warn('[Pillar Sync] Incremental members fetch failed:', e);
            }
            if (!membersLanded) {
                // Asked again from this cursor at the next sync, whose answer is read afresh: a body read here and not
                // applied (no list in it) must not pass for applied when it comes again.
                membersHoldAt = membersSinceIso;
                forgetCycleFingerprints(anchorUrl, ['membersDelta']);
            }
        }

        onProgress?.(3, 5, 'Synchronizing Active Posts & Projects...');
        // Fetch projects
        try {
            const projectsRes = await fetch(`${anchorUrl}/api/crowdfund/projects?limit=1000${lastSyncParam}`, {
                method: 'GET',
                headers: { 'Accept': 'application/json' },
                signal: timeouts.signal(30000)
            });
            if (projectsRes && projectsRes.ok) {
                const projData = await projectsRes.json();
                if (projData && Array.isArray(projData.projects)) {
                    delta.projects = projData.projects;
                    if (projData.maxProjectExpiryDays) {
                        await AsyncStorage.setItem('beanpool_max_expiry_days', String(projData.maxProjectExpiryDays));
                    }
                } else if (Array.isArray(projData)) {
                    delta.projects = projData;
                }
            }
        } catch (e) {
            console.warn('[Pillar Sync] Projects fetch failed:', e);
        }

        // Fetch transactions
        if (pubKey && readsOwnHere('beans')) {
            try {
                const txRes = await fetch(`${anchorUrl}/api/ledger/transactions?publicKey=${pubKey}&limit=1000`, {
                    method: 'GET',
                    headers: { 'Accept': 'application/json' },
                    signal: timeouts.signal(30000)
                });
                if (txRes && txRes.ok) {
                    const txData = await parseIfChanged(txRes, anchorUrl, 'transactions', rawGated);
                    if (txData !== undefined && Array.isArray(txData)) {
                        delta.transactions = txData;
                    }
                }
            } catch (e) {
                console.warn('[Pillar Sync] Transactions fetch failed:', e);
            }
        }

        // Fetch marketplace transactions
        if (pubKey && readsOwnHere('escrow')) {
            try {
                const mkptxRes = await fetch(`${anchorUrl}/api/marketplace/transactions?publicKey=${pubKey}&limit=50`, {
                    method: 'GET',
                    headers: { 'Accept': 'application/json' },
                    signal: timeouts.signal(30000)
                });
                if (mkptxRes && mkptxRes.ok) {
                    // The heaviest payload of the sync (measured 9.8MB with embedded
                    // cover images) — skipping the parse when unchanged is the
                    // difference between a frozen UI and a no-op.
                    const mkptxData = await parseIfChanged(mkptxRes, anchorUrl, 'marketplaceTransactions', rawGated);
                    if (mkptxData !== undefined) {
                        console.log(`[Pillar Sync] Fetched ${mkptxData?.length} marketplaceTransactions from server`);
                    }
                    if (Array.isArray(mkptxData)) {
                        delta.marketplaceTransactions = mkptxData;
                    }
                } else if (mkptxRes && !mkptxRes.ok) {
                    console.warn(`[Pillar Sync] market transactions fetch failed: status ${mkptxRes.status}`);
                }
            } catch (e) {
                console.warn('[Pillar Sync] Marketplace transactions fetch failed:', e);
            }
        }

        // Fetch friends
        if (pubKey) {
            try {
                const friendsData = await fetchFriendsFromServer(pubKey);
                if (Array.isArray(friendsData)) {
                    delta.friends = friendsData;
                }
            } catch (e) {
                console.warn('[Pillar Sync] Friends fetch failed:', e);
            }
        }

        onProgress?.(4, 5, 'Synchronizing Transactions, Ratings & Reviews...');

        // Fetch ratings (preserves review status across database resets)
        if (pubKey) {
            try {
                const [receivedRes, givenRes] = await Promise.all([
                    fetch(`${anchorUrl}/api/ratings/${pubKey}`),
                    fetch(`${anchorUrl}/api/ratings/${pubKey}?direction=given`)
                ]);
                const rList: any[] = [];
                if (receivedRes && receivedRes.ok) {
                    const data = await receivedRes.json();
                    if (Array.isArray(data?.ratings)) rList.push(...data.ratings);
                }
                if (givenRes && givenRes.ok) {
                    const data = await givenRes.json();
                    if (Array.isArray(data?.ratings)) rList.push(...data.ratings);
                }
                if (rList.length > 0) {
                    delta.ratings = rList;
                }
            } catch (e) {
                console.warn('[Pillar Sync] Ratings fetch failed:', e);
            }
        }

        timeouts.clear();

        // Abort if the user switched communities while this sync was in flight:
        // everything fetched belongs to `anchorUrl`, and applying it now would
        // contaminate the newly-active node's local DB. Bail BEFORE advancing the
        // per-table fingerprints so this node re-syncs cleanly on its next cycle.
        // The raw fingerprints this cycle recorded as it read each body go too (parseIfChanged records one before the
        // cycle is known to succeed): otherwise the next cycle, sent the same page for the same cursor, finds it
        // "already applied", writes nothing, and moves the cursor past a page it never wrote (a photo heal's page,
        // engine/photo-keys.ts on the server; review of fe4c27ce, finding 2). The member delta's is kept outside rawGated
        // (see its read above), so it is named here and at the two forgets below.
        const activeAnchorNow = await AsyncStorage.getItem('beanpool_anchor_url');
        if (getDatabaseFilenameForNode(activeAnchorNow) !== expectedDbName) {
            console.warn(`[Pillar Sync] Node switched mid-sync (${anchorUrl} → ${activeAnchorNow}); discarding fetched delta to avoid cross-node contamination.`);
            forgetCycleFingerprints(anchorUrl, [...rawGated, 'membersDelta', ...earlyApplied]);
            result.aborted = true;
            result.errorMessage = 'Node switched during sync';
            result.durationMs = Date.now() - startTime;
            return result;
        }
        if (!sameCopy()) return copyCleared();

        // Gate applyDelta per table: skip any table whose fetched payload is identical
        // to what we last applied. applyDelta rewrites every row it's given inside one
        // lock-held transaction, and re-applying unchanged data on every WS-triggered
        // cycle was the main writer starving the sync lock (2026-07-18 on-device logs
        // showed 24-minute queue waits). Cheap string hash — worst case on a collision
        // is one skipped no-op apply.
        const gatedDelta: any = {};
        for (const [table, payload] of Object.entries(delta)) {
            if (payload === undefined || table === 'membersComplete') continue;
            // Raw-gated tables were already proven changed from the response text —
            // re-serializing a multi-MB payload here would block the JS thread.
            if (rawGated.has(table)) {
                gatedDelta[table] = payload;
                continue;
            }
            const fp = _fingerprint(JSON.stringify(payload));
            if (_lastAppliedFingerprints[`${anchorUrl}:${table}`] !== fp) {
                gatedDelta[table] = payload;
                _lastAppliedFingerprints[`${anchorUrl}:${table}`] = fp;
            }
        }
        // The full-directory GC flag must travel with the members table it describes.
        if (gatedDelta.members && delta.membersComplete) gatedDelta.membersComplete = true;
        // So must the take-over's replace, when the early write above did not land and the posts come in the batch.
        if (gatedDelta.posts && takenOver && postsReplaceSafe) {
            gatedDelta.postsReplace = true;
            gatedDelta.postsSentOnly = postsSentOnly;
        }
        // Listings the node pushed while this cycle was in flight. Its posts pull may have left before them, and
        // applyDelta writes these after `posts`, so a push is never undone by the older copy this cycle carries.
        // Not a table: never fingerprinted, never a reason to tell the screens something changed.
        Object.assign(gatedDelta, liveChangesSince(liveMark, expectedDbName));
        // On a by-area community those pushes added rows: the phone keeps itself to its `max` after them.
        if (nearbyLimits && gatedDelta.liveChanges) gatedDelta.postsNearby = { area: nearbyArea?.area ?? null, max: nearbyLimits.max };

        onProgress?.(5, 5, 'Finalizing Local SQLite Database Cache...');
        // Apply physical updates to local Native device SQLite Matrix
        // False when the batch wrote nothing: the member switched community between the check above and its lock.
        let landed = true;
        if (Object.keys(gatedDelta).length > 0) {
            try {
                const wrote = await applyDelta(gatedDelta, expectedDbName, copyGen);
                if (gatedDelta.postsReplace && wrote) postsReplaced = true;
                if (wrote === false) landed = false;
            } catch (applyErr) {
                // parseIfChanged / the stringify gate already recorded these payloads'
                // fingerprints as "applied". If the write actually failed (e.g. a DB
                // closing mid wipe/restore), leaving those fingerprints in place makes
                // the NEXT sync treat the unchanged payload as up-to-date and skip it
                // forever — the marketplace then stays permanently empty despite the
                // server having posts. Invalidate the fingerprints for every table we
                // tried to write this cycle — the batch AND the early fast-paint apply
                // — so the next sync re-fetches and re-applies.
                forgetCycleFingerprints(anchorUrl, [...Object.keys(gatedDelta), 'membersDelta', ...earlyApplied]);
                throw applyErr;
            }
        }
        // Cleared before the batch took the lock, or after it wrote into the copy that is gone now.
        if (!sameCopy()) return copyCleared(Object.keys(gatedDelta));
        if (!landed) {
            // As a switch found above: nothing counts as applied, and the cursor stays, so the next cycle on this
            // community asks again and writes what it is sent.
            console.warn(`[Pillar Sync] Node switched mid-sync (${anchorUrl}); nothing written, the cursor stays.`);
            forgetCycleFingerprints(anchorUrl, [...Object.keys(gatedDelta), ...rawGated, 'membersDelta', ...earlyApplied]);
            result.aborted = true;
            result.errorMessage = 'Node switched during sync';
            result.durationMs = Date.now() - startTime;
            return result;
        }

        // Notify active screens to re-render only when something actually changed —
        // an unconditional emit here made every mounted screen reload every cycle.
        // A take-over's replace changes the listings even when the node answered none (it removed them all). The friends
        // list is the community's whole list, and it is in the gated delta only when it changed (the stringify gate above),
        // so an EMPTY list there is a change too: the last friend went, and an open Friends tab must say so now.
        if (gatedDelta.postsReplace || gatedDelta.posts?.length > 0 ||gatedDelta.projects?.length > 0 || gatedDelta.accounts?.length > 0 || gatedDelta.transactions?.length > 0 || gatedDelta.marketplaceTransactions?.length > 0 || gatedDelta.members?.length > 0 || Array.isArray(gatedDelta.friends)) {
            try {
                const { DeviceEventEmitter } = require('react-native');
                DeviceEventEmitter.emit('sync_data_updated');
            } catch (e) {}
        }

        // Step 3: Success — save timestamp
        const kCheckpoint = await getSyncCursorKey(StorageKeysConfig.SYNC_CHECKPOINT);
        // The members delta's cursor (kMembersHeld above): held where a delta that did not land asked from, let go once a
        // members read lands. A cycle that never gets here moves neither cursor. Written before kLastSync, so a phone killed
        // between the two writes never has kLastSync moved past a hold it didn't store.
        if (membersHoldAt) {
            if (membersHoldAt !== membersHeld) await storeForCopy(kMembersHeld, membersHoldAt);
        } else if (membersLanded && membersHeld !== null) {
            await AsyncStorage.removeItem(kMembersHeld);
        }
        // The posts cursor: held where a read cut short stopped (kPostsHeld), or, once a read reached its last page, moved
        // to when that read began. A 304 or a write that didn't land moves neither.
        if (!postsUnwritten && !postsNotModified && !postsCursorStays) {
            if (postsHoldAt) {
                await storeForCopy(kPostsHeld, JSON.stringify(postsHoldAt));
            } else {
                if (postsHeld) await AsyncStorage.removeItem(kPostsHeld);
                await storeForCopy(kLastSync, String(postsReadStartedAt));
            }
        }
        await AsyncStorage.removeItem(kCheckpoint);
        // The cycle completed (getLastSyncTime): whether its read finished, was held or was a 304. Not when its posts
        // went unwritten (the member switched community), as the cursor before it.
        if (!postsUnwritten) await storeForCopy(await getSyncCursorKey(StorageKeysConfig.LAST_CYCLE), String(Date.now()));
        // The epoch this phone now holds the node as: the first one it sees, or the new one once the whole sync after
        // a take-over has replaced the cache. Until then the next cycle sees the change again and does it again.
        if (epochNow !== null && epochNow !== epochHeld && (!takenOver || postsReplaced)) {
            await storeForCopy(kEpoch, epochNow);
        }

        // The cards this phone has a reason to show, by key, on a community that says `membersOnDemand`. After the cursors,
        // so a members read that fails never holds the cycle back; its own failures leave every card where it was.
        if (membersOnDemand && pubKey && sameCopy()) await syncMembersOnDemand(anchorUrl, pubKey, expectedDbName, copyGen);

        // A completed pillar cycle means the marketplace posts have actually been fetched
        // and written — the true "the market has loaded" signal, as opposed to a fast
        // messages/balance sync that also fires 'sync_data_updated'. Emitted unconditionally
        // on success so the marketplace dismisses its spinner even when the market is
        // genuinely empty. Kept separate from 'sync_data_updated' (which fires only when
        // data changed and drives list refreshes).
        try {
            const { DeviceEventEmitter } = require('react-native');
            DeviceEventEmitter.emit('pillar_sync_done');
        } catch (e) {}
        // Not when its posts went unwritten (the member switched community) or the copy was cleared under it.
        if (!postsUnwritten && sameCopy()) landedCopy = { dbName: expectedDbName, generation: copyGen };

        result.success = true;
        result.deltaCount = (delta.posts?.length || 0) + (delta.accounts?.length || 0);
        result.durationMs = Date.now() - startTime;
        return result;

    } catch (err: any) {
        console.log('[Pillar Sync] Offline or Sync Error:', err.message || err);
        result.durationMs = Date.now() - startTime;
        result.errorMessage = String(err?.message || err);
        return result;
    } finally {
        isSyncing = false;
        cycleEnd = null;
        endCycle();
        // Every finished cycle, success or not, so a screen waiting on the first sync can tell
        // "still working on a slow connection" from "this cycle failed". Emitted after isSyncing
        // is cleared.
        try {
            const { DeviceEventEmitter } = require('react-native');
            DeviceEventEmitter.emit(PILLAR_SYNC_ENDED, { success: result.success });
        } catch (e) {}
    }
}

/**
 * When this community's last sync cycle completed, for display: SyncStatus, the header's "synced recently"
 * (GlobalHeader), the communities list. Not the posts cursor (kLastSync), which is when the last finished read BEGAN
 * and doesn't move while a read is held or on a 304: read here, a read longer than 90 s or a held one showed a stale
 * time, and two failed health pings the offline banner while syncs were succeeding (review of PR #1719, NB6). Until a
 * cycle has recorded one, the cursor.
 */
export async function getLastSyncTime(): Promise<number | null> {
    const raw = await AsyncStorage.getItem(await getSyncCursorKey(StorageKeysConfig.LAST_CYCLE))
        ?? await AsyncStorage.getItem(await getSyncCursorKey(StorageKeysConfig.LAST_SYNC));
    return raw ? Number(raw) : null;
}

/**
 * Get cached accounts for offline display.
 */
export async function getCachedAccounts(): Promise<any[]> {
    const kAccounts = await getSyncCursorKey(StorageKeysConfig.ACCOUNTS);
    const raw = await AsyncStorage.getItem(kAccounts);
    return raw ? JSON.parse(raw) : [];
}

/**
 * Get cached transactions (pruned to ~1,000).
 */
export async function getCachedTransactions(): Promise<any[]> {
    const kTransactions = await getSyncCursorKey(StorageKeysConfig.TRANSACTIONS);
    const raw = await AsyncStorage.getItem(kTransactions);
    return raw ? JSON.parse(raw) : [];
}

// Per-node, per-table hash of the last payload handed to applyDelta (see the gate
// in performSync). In-memory only — first sync after a cold start always applies.
const _lastAppliedFingerprints: Record<string, number> = {};

/**
 * Reset all in-memory payload fingerprints, and start a new copy generation (utils/db.ts copyGeneration): a cycle in
 * flight writes and stores nothing more. Must be called when clearing or resetting
 * the local SQLite database so the subsequent sync doesn't skip applying payloads. The own card is read first again too.
 */
export function resetSyncFingerprints() {
    newCopyGeneration();
    ownCardWants++;
    for (const key of Object.keys(_lastAppliedFingerprints)) {
        delete _lastAppliedFingerprints[key];
    }
}

/** Forget what this cycle recorded as applied for `tables` of one node: both gates, raw and stringified. */
function forgetCycleFingerprints(anchorUrl: string, tables: Iterable<string>): void {
    for (const table of new Set(tables)) {
        delete _lastAppliedFingerprints[`raw:${anchorUrl}:${table}`];
        delete _lastAppliedFingerprints[`${anchorUrl}:${table}`];
    }
}

/** Forget one node's fingerprints, so its next payloads apply whatever they hold (a take-over, EPOCH_HEADER). */
function forgetFingerprintsOf(anchorUrl: string): void {
    for (const key of Object.keys(_lastAppliedFingerprints)) {
        if (key.startsWith(`${anchorUrl}:`) || key.startsWith(`raw:${anchorUrl}:`)) delete _lastAppliedFingerprints[key];
    }
}

function _fingerprint(s: string): number {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; // djb2
    return h;
}

// Parse a fetch response only when its RAW text differs from the last payload we
// applied for this table. Hashing the raw string costs ~10ms/MB; JSON.parse of a
// multi-MB payload freezes the phone's JS thread for seconds — which is what
// delayed the send button and dropped typed characters in chat. Returns undefined
// when unchanged (caller leaves the table out of the delta). Keys are namespaced
// 'raw:' so they never collide with the stringify-gate keys; tables verified here
// are added to `rawGated` so the stringify gate doesn't re-hash the same payload.
async function parseIfChanged(res: { text(): Promise<string> }, anchorUrl: string, table: string, rawGated?: Set<string>): Promise<any | undefined> {
    const raw = await res.text();
    const key = `raw:${anchorUrl}:${table}`;
    const fp = _fingerprint(raw);
    if (_lastAppliedFingerprints[key] === fp) return undefined;
    _lastAppliedFingerprints[key] = fp;
    rawGated?.add(table);
    return JSON.parse(raw);
}

/**
 * Whether a members read was refused as `members_on_demand` (members-on-demand.ts isMembersOnDemandRefusal): this phone's
 * copy of the profile is from before the node's switch. Noted (node-profile.ts noteMembersOnDemand), so this cycle and
 * every later one reads the members by key instead of holding none. Never throws.
 */
async function refusedAsOnDemand(res: { status: number; json(): Promise<any> }, anchorUrl: string): Promise<boolean> {
    if (res.status !== 403) return false;
    const body = await res.json().catch(() => null);
    if (!isMembersOnDemandRefusal(res.status, body)) return false;
    console.warn(`[Pillar Sync] ${anchorUrl} reads members by key; switching to that.`);
    await noteMembersOnDemand(anchorUrl);
    return true;
}

/**
 * One cycle's members reads on a community that says `membersOnDemand` (DESIGN-global-members-by-area §2.2; the plan is
 * utils/members-on-demand.ts): the referenced cards this phone lacks, `keys=` at most 100 at a time and at most 3
 * requests (the rest next cycle), then the 100 held cards fetched longest ago, re-checked with `updatedAfter` = the
 * oldest of their stamps, then past 1,000 cards the oldest that nothing references dropped. A read the node refuses
 * (503 `heavy_read_busy`, a timeout, anything but a list) ends the reads for this cycle and drops nothing for it: the
 * cards held stay held and the ones missing are asked for again next cycle. Never throws.
 */
async function syncMembersOnDemand(anchorUrl: string, ownKey: string, expectedDbName: string, copyGen: number): Promise<void> {
    const timeouts = requestTimeouts();
    try {
        const world = await readMembersOnDemandWorld(ownKey);
        if (!world || copyGenerationNow() !== copyGen) return;
        const now = Date.now();
        const kAbsent = await getSyncCursorKey(MEMBERS_ABSENT);
        const absentRaw = await AsyncStorage.getItem(kAbsent);
        const absent = readAbsent(absentRaw, now);
        const ownWanted = ownCardHad !== ownCardWants ? ownCardWants : null;
        const plan = planMembersCycle(ownKey, world.referenced.filter(k => !absent.has(k)), world.held, ownWanted !== null);
        const rows: any[] = [];
        const asked: string[] = [];
        const read = async (path: string): Promise<any[] | null> => {
            try {
                const res = await fetch(`${anchorUrl}${path}`, {
                    method: 'GET',
                    headers: { 'Accept': 'application/json' },
                    signal: timeouts.signal(30000),
                });
                if (!res || !res.ok) return null;
                const body = await res.json();
                return Array.isArray(body) ? body : null;
            } catch (e) {
                console.warn('[Pillar Sync] Members by key failed:', e);
                return null;
            }
        };
        // Only the rows for keys this read named: a row nobody asked for is not a card this phone has a reason to hold
        // (review of #1859, NB4), and could carry it past the bound.
        const named = (got: any[], keys: readonly string[]) => {
            const want = new Set(keys);
            return got.filter(r => want.has(r?.publicKey ?? r?.public_key));
        };
        let refused = false;
        for (const batch of plan.missing) {
            const got = await read(membersKeysPath(batch));
            if (!got) { refused = true; break; }
            rows.push(...named(got, batch));
            asked.push(...batch);
        }
        const rechecked: string[] = [];
        if (!refused && plan.revalidate) {
            const got = await read(membersKeysPath(plan.revalidate.keys, recheckCursor(plan.revalidate.since)));
            if (got) {
                rows.push(...named(got, plan.revalidate.keys));
                rechecked.push(...plan.revalidate.keys);
            }
        }
        const answered = new Set<string>(rows.map(r => r?.publicKey ?? r?.public_key).filter((k: unknown): k is string => typeof k === 'string'));
        const fetchedAt = new Date(now).toISOString();
        const fetched = [...asked.filter(k => answered.has(k)), ...rechecked];
        const fetchedSet = new Set(fetched);
        const heldKeys = new Set(world.held.map(c => c.key));
        const heldAfter = [
            ...world.held.map(c => (fetchedSet.has(c.key) ? { key: c.key, fetchedAt } : c)),
            ...[...answered].filter(k => !heldKeys.has(k)).map(key => ({ key, fetchedAt })),
        ];
        const drop = cardsToDrop(ownKey, world.referenced, heldAfter);
        if (copyGenerationNow() !== copyGen) return;
        if (rows.length > 0 || fetched.length > 0 || drop.length > 0) {
            const wrote = await applyDelta({ members: rows, membersByKey: true, membersFetched: { keys: fetched, at: fetchedAt }, membersDrop: drop }, expectedDbName, copyGen);
            if (wrote === false) return;
        }
        // Asked and written (or the node holds none for it): not asked first again until something says it changed.
        if (ownWanted !== null && asked.includes(ownKey)) ownCardHad = ownWanted;
        if (asked.length > 0 || absent.size > 0 || absentRaw) {
            const next = absentAfter(absent, asked, answered, now);
            if (next !== absentRaw && copyGenerationNow() === copyGen) await AsyncStorage.setItem(kAbsent, next);
        }
        if (rows.length > 0 || drop.length > 0) {
            try {
                const { DeviceEventEmitter } = require('react-native');
                DeviceEventEmitter.emit('sync_data_updated');
            } catch (e) {}
        }
    } catch (e) {
        console.warn('[Pillar Sync] Members on demand failed:', e);
    } finally {
        timeouts.clear();
    }
}

/**
 * Per-request abort timers for one sync cycle. A timer starts when its request starts and is left
 * running until `clear()`, so it also bounds reading that request's body; firing after the request
 * has finished aborts nothing.
 */
function requestTimeouts() {
    const timers: ReturnType<typeof setTimeout>[] = [];
    return {
        signal(ms: number): AbortSignal {
            const controller = new AbortController();
            timers.push(setTimeout(() => controller.abort(), ms));
            return controller.signal;
        },
        clear() {
            timers.forEach(clearTimeout);
            timers.length = 0;
        },
    };
}

let syncPromise: Promise<SyncResult> | null = null;
let needsAnotherSync = false;
// `ReturnType<typeof setTimeout>` rather than `NodeJS.Timeout`: React Native's own types return
// a number here, Node's return a Timeout object, and which one wins depends on whether anything
// in the workspace has pulled @types/node into scope. Adding a test runner to this app did
// exactly that. This spelling is correct under either.
let debounceTimeoutId: ReturnType<typeof setTimeout> | null = null;
// Every caller waiting on the pending debounce: a call inside the window replaces the timer, not the promise the one before
// it handed out, which settles with the replacing call's (the first run of the working style hangs off the boot call's).
let debounceWaiters: (() => void)[] = [];
// The trailing sync's cooldown (requestSync), pending. A sync asked for as a cycle ends (the Market's second try, heard on
// PILLAR_SYNC_ENDED) waits it out before its debounce: counted as queued, or the Market read ~2 s of nothing running and
// said "Having trouble connecting" with that sync still to come (review of PR #2127).
let trailingTimeoutId: ReturnType<typeof setTimeout> | null = null;

/**
 * Coordinated request wrapper. Ensures that only one performSync executes at a time,
 * and debounces rapid consecutive calls (e.g. WebSocket updates) with a 150ms window.
 * If another sync is requested while one is already running, it queues a single trailing
 * sync to execute after the current sync finishes, ensuring no events are missed. A call replaced in the 150ms window
 * settles with the call that replaced it.
 */
export async function requestSync(): Promise<void> {
    if (syncPromise) {
        needsAnotherSync = true;
        return;
    }

    if (debounceTimeoutId) {
        clearTimeout(debounceTimeoutId);
        debounceTimeoutId = null;
    }

    return new Promise<void>((resolve) => {
        debounceWaiters.push(resolve);
        debounceTimeoutId = setTimeout(() => {
            debounceTimeoutId = null;
            const waiters = debounceWaiters;
            debounceWaiters = [];
            const settle = () => waiters.forEach(done => done());

            if (syncPromise) {
                needsAnotherSync = true;
                settle();
                return;
            }

            console.log('[Sync Queue] Starting debounced sync...');
            syncPromise = performSync().catch(err => {
                console.error('[Sync Queue] Sync failed:', err);
                return { success: false, merkleRoot: null, deltaCount: 0, durationMs: 0, aborted: false, errorMessage: String(err) };
            }).finally(() => {
                syncPromise = null;
                if (needsAnotherSync) {
                    needsAnotherSync = false;
                    // Protective 2000ms cooldown delay to prevent infinite consecutive trailing sync loops
                    trailingTimeoutId = setTimeout(() => {
                        trailingTimeoutId = null;
                        requestSync();
                    }, 2000);
                }
            });

            syncPromise.then(settle);
        }, 150);
    });
}

