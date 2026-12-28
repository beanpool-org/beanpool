/**
 * Delete account in the web app, by the phone's rule (Marty, 2026-09-29; apps/native/utils/delete-here.ts): delete here,
 * keep the key for the member's other communities, and wipe it only at their last one.
 *
 * The web app keeps no list of communities. Its copy of the key lives in this web address's own storage (identity.ts:
 * IndexedDB is kept per web address), and serves the one community this web app talks to: the node that served the
 * page, or the one Advanced → Sovereign Node Connection points it at (`bp_node_url`, api.ts `getNodeApiUrl`). So the
 * only other community this copy can serve is the page's own node, while the web app is pointed at another
 * ({@link otherCommunityOfThisBrowser}). The phone app's copy, and the copy each other community's web address keeps,
 * are never touched by a delete here.
 *
 * - Pointed at another node, and the page's own node keeps the key (it says the key is a member there, or it can't be
 *   asked, so a poor connection never costs the key): the node deletes the account, then the web app goes back to the
 *   page's own node ({@link leaveThisCommunity}). The key stays.
 * - Otherwise this is the last community this copy serves: the delete wipes it, as before.
 *
 * BeanPool's key vault is never asked from here (measured 14 Oct): the web app has no vault client and puts no copy
 * there (its sign-in copies stay at the community, whose delete takes them: server state-engine.ts `purgeMemberSelf`).
 * A copy the phone app put there belongs to the phone's key, which a delete here leaves, so the panel says where to
 * remove it ({@link WEB_VAULT_COPY_LINE}); the phone app removes it at its own last community (native delete-here.ts).
 */
import type { DeleteAskNotDone } from '@beanpool/core';
import { fetchMembershipAt, getNodeApiUrl, purgeAccountApi, setNodeApiUrl } from './api';
import { clearHomeCache } from './home-cache';
import { heldAs, loadIdentityStrict, STORE_WOULD_NOT_OPEN_SENTENCE, type AccountHeld, type BeanPoolIdentity } from './identity';
import { isNodeTooOldError } from './node-version-gate';
import { clearOutsideChatsAt } from './outside-chat-store';

/** How long the page's own node has to answer, as the phone waits for each community. */
export const MEMBERSHIP_TIMEOUT_MS = 8000;

const NODE_URL_KEY = 'bp_node_url';

/**
 * What a community answered about the key. 'stranger' only when it said so plainly (`isMember: false` and not
 * recovering); no answer, an error, a timeout or an answer that isn't the membership route's is 'unreachable'. So is a
 * community whose server is not known to run 1.4.0, below it or its version unread (lib/node-version-gate.ts): it is not
 * asked, and counts as one the key may still serve, so a delete here never costs the key there.
 */
export type Membership = 'member' | 'stranger' | 'unreachable';

export type WebDeletePlan =
    /** The page's own node keeps the key: the delete leaves the node the web app is pointed at, and goes back to it. */
    | { kind: 'this-one'; here: string; keeps: { url: string; membership: 'member' | 'unreachable' } }
    /** The last community this browser's copy of the key serves: the delete wipes it. */
    | { kind: 'last'; here: string };

/** An address's origin, or null for one that isn't an http(s) address. */
function originOf(url: string | null | undefined): string | null {
    if (!url) return null;
    try {
        const u = new URL(url);
        return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null;
    } catch {
        return null;
    }
}

/** The host a member recognises: `mullum.beanpool.org`. */
export function hostOf(url: string): string {
    try {
        return new URL(url).host || url;
    } catch {
        return url;
    }
}

/**
 * The page's own node, when Advanced → Sovereign Node Connection points this web app at another (the member's setting
 * in this browser, not a build's fixed address): the one other community this browser's copy of the key can serve.
 * Null otherwise.
 */
export function otherCommunityOfThisBrowser(): string | null {
    let pointed: string | null;
    try {
        pointed = localStorage.getItem(NODE_URL_KEY);
    } catch {
        return null;
    }
    const there = originOf(pointed);
    const page = originOf(typeof window !== 'undefined' ? window.location.origin : null);
    return there && page && there !== page ? page : null;
}

/** The node this web app deletes at, as api.ts sends it the purge: the one it is pointed at, or the page's own. */
function thisCommunity(): string {
    return getNodeApiUrl() || (typeof window !== 'undefined' ? window.location.origin : '');
}

/**
 * GET /api/community/membership/<key> at `community`, as the phone asks it: signed by the key, which is the only one a
 * community answers (api.ts fetchMembershipAt). Never throws; gives up at `timeoutMs`.
 */
export async function membershipAt(community: string, publicKey: string, timeoutMs: number = MEMBERSHIP_TIMEOUT_MS): Promise<Membership> {
    const base = originOf(community);
    if (!base) return 'unreachable';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetchMembershipAt(base, publicKey, controller.signal);
        if (!res.ok) return 'unreachable';
        const data: unknown = await res.json();
        if (!data || typeof data !== 'object') return 'unreachable';
        const { isMember, isRecovering } = data as { isMember?: unknown; isRecovering?: unknown };
        if (isMember === true || isRecovering === true) return 'member';
        return isMember === false ? 'stranger' : 'unreachable';
    } catch {
        return 'unreachable';
    } finally {
        clearTimeout(timer);
    }
}

/** What Delete account will do in this browser, asked as the member opens it so the screen can say it. Never throws. */
export async function planWebDelete(publicKey: string, timeoutMs: number = MEMBERSHIP_TIMEOUT_MS): Promise<WebDeletePlan> {
    const here = thisCommunity();
    const other = otherCommunityOfThisBrowser();
    if (!other) return { kind: 'last', here };
    const membership = await membershipAt(other, publicKey, timeoutMs);
    return membership === 'stranger' ? { kind: 'last', here } : { kind: 'this-one', here, keeps: { url: other, membership } };
}

/** Whether the web app still talks to the community `plan` names. An address that isn't http(s) is compared as written. */
export function stillAt({ here }: Pick<WebDeletePlan, 'here'>): boolean {
    const now = thisCommunity();
    return (originOf(now) ?? now) === (originOf(here) ?? here);
}

/** Whose account this browser holds now, read at the call, never from what a page loaded. Throws when the store won't open. */
export async function accountHere(publicKey: string): Promise<AccountHeld> {
    return heldAs(await loadIdentityStrict(), publicKey);
}

/** Nothing was sent, and `why`. */
class NotAsked extends Error {
    constructor(readonly why: DeleteAskNotDone) { super(why.kind); }
}

/** The dialog is about one account in one community: throws NotAsked unless this browser still holds that one and talks to it. */
async function stillAsked(identity: BeanPoolIdentity, plan: WebDeletePlan): Promise<void> {
    // A store that won't open may hold another account: nothing is sent on a guess.
    const held = await accountHere(identity.publicKey).catch(() => { throw new NotAsked({ kind: 'not-sent', reason: STORE_WOULD_NOT_OPEN_SENTENCE }); });
    if (held !== 'same') throw new NotAsked({ kind: held === 'none' ? 'signed-out' : 'other-account' });
    if (!stillAt(plan)) throw new NotAsked({ kind: 'moved' });
}

/** How long the node has to answer Delete account before the web app stops waiting, as the phone (node-post.ts). */
export const PURGE_TIMEOUT_MS = 20_000;

/**
 * The delete of `identity`'s account at {@link WebDeletePlan} `here`, as the panel named it, and what its answer means
 * (@beanpool/core readDeleteAnswer, the phone's reading too). Only `deleted` lets anything in this browser change; otherwise
 * core's notDoneWords says what is known (PR #1303):
 * - this browser holds another account by now, or none, or the web app talks to another node than `plan.here` (another tab
 *   can change each; 4128122372): nothing is sent. Asked first, and again as the request goes, after every other wait.
 *   Whatever slips past that, the request is signed by `identity`, so no other account can be deleted;
 * - a server this app won't talk to (lib/node-version-gate.ts) is sent nothing either;
 * - no answer within `timeoutMs`, or a request that failed on the way, is no answer (4128119830): it may have arrived.
 */
export async function purgeHere(
    identity: BeanPoolIdentity, plan: WebDeletePlan, timeoutMs: number = PURGE_TIMEOUT_MS,
): Promise<{ kind: 'deleted' } | DeleteAskNotDone> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const check = () => stillAsked(identity, plan);
        await check();
        const answer = await purgeAccountApi(identity, controller.signal, check);
        // A wait that ran out while the body was read is no answer.
        return answer.kind === 'unreadable' && controller.signal.aborted ? { kind: 'no-answer' } : answer;
    } catch (e) {
        if (e instanceof NotAsked) return e.why;
        return isNodeTooOldError(e) ? { kind: 'not-sent', reason: e.message } : { kind: 'no-answer' };
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Once the node at `here` has deleted the account ({@link WebDeletePlan} 'this-one'): the web app goes back to the page's
 * own node. `here` is the plan's, never the address as it stands by now: another tab may have pointed the web app at a third
 * community while the delete was out, whose chats, tool records and address are that community's and stay.
 * The key, its 12 words and the browser's settings stay. Home's kept answers go (the
 * deleted account's Beans, messages and groups at that community among them), and a Home still open in another tab
 * drops what it holds and reads the page's own community's afresh; the page's own Home is read again. The chats with
 * people in other communities kept for that community go too (lib/outside-chat-store.ts, its mail id and kept home among
 * them): the account there is gone, and a round still running for it stops when the address moves (lib/outside-mail.ts).
 */
export async function leaveThisCommunity(here: string): Promise<void> {
    if (stillAt({ here })) setNodeApiUrl(null);
    const outside = clearOutsideChatsAt(here);
    try {
        const { clearToolRecordsFor } = await import('../tools/store');
        await clearToolRecordsFor(here);
    } catch { /* best effort */ }
    await outside;
    await clearHomeCache('cleared');
}

// ── What the web app says beside core's words (@beanpool/core delete-account.ts) ─────────────────────────────────

/**
 * At the last community: a copy at BeanPool's key vault, which only the phone app makes, stays. It is removed in
 * the phone app's "Where your account can be brought back from", whose list asks the vault whatever the community's rule
 * (apps/native/utils/delete-here.ts VAULT_COPIES_REMOVE_PATH, review of #3369): "Your way back in"'s Disconnect reaches the
 * vault's copy only at a community whose rule is the vault's. Each step is the phone's own word for it.
 */
export const WEB_VAULT_COPY_LINE =
    "If the phone app put a copy of your key in BeanPool's key vault, when you linked a sign-in there, deleting here " +
    "doesn't remove it. Remove it in the phone app first: Settings → Your way back in → Where your account can be " +
    'brought back from → Remove.';
