/**
 * The phone's friends list against the community's (applyDelta in utils/db.ts, with GET /api/friends/<me>). The
 * community's list is the truth, so a removal made anywhere sticks: on the web, on this phone, or while a sync was reading.
 *
 * - On the community's list and not here: written here (added on the web, or before this phone held the account).
 * - Here and not on the community's list: taken off here (removed on the web, or a removal that landed while this sync
 *   read). Never sent back to the community as an add: that brought every friend removed elsewhere back, and told them
 *   "added you" again.
 * - The one exception is an add this phone made while it couldn't reach the community (addFriendLocal keeps it, marked
 *   in friend_adds_unsent): kept here, written again if a re-sync dropped it, and sent again.
 * - An unsent add the community now has is no longer unsent.
 *
 * Pure: the keys in, what to do out. Each list comes back in the order of its source, each key once.
 */
export interface FriendsAfterNodeList {
    /** Keys to write into this phone's list. */
    write: string[];
    /** Keys to take off this phone's list. */
    drop: string[];
    /** Unsent adds to send to the community again. */
    resend: string[];
    /** Unsent adds the community now has: their marks go. */
    settled: string[];
}

export function friendsAfterNodeList(here: readonly string[], node: readonly string[], unsent: readonly string[]): FriendsAfterNodeList {
    const hereSet = new Set(here);
    const nodeSet = new Set(node);
    const unsentSet = new Set(unsent);
    const once = (keys: string[]) => [...new Set(keys)];
    const resend = once(unsent.filter(k => !nodeSet.has(k)));
    return {
        write: once([...node, ...resend].filter(k => !hereSet.has(k))),
        drop: once(here.filter(k => !nodeSet.has(k) && !unsentSet.has(k))),
        resend,
        settled: once(unsent.filter(k => nodeSet.has(k))),
    };
}

/**
 * The codes POST /api/friends/add marks a refusal final with (apps/server/src/routes/community.ts): `blocked`, the member
 * blocked them, and `not_member`, the community holds no member row for that key (it never joined, or a re-key moved its
 * row to a new key; one who left keeps their row, and an add of them is taken, as a visitor's is). Sent again, such an
 * add is refused again, so an add this phone made off-grid that the community answers with one is not sent any more: it
 * leaves this phone's list and is said once on the Friends view (components/FriendAddsRefusedLines.tsx). Any other
 * answer (past the day's adds, a busy community) and no answer at all leave it unsent, for the next sync to send again.
 */
export const FRIEND_ADD_FINAL_CODES = ['blocked', 'not_member'] as const;
export type FriendAddFinalCode = typeof FRIEND_ADD_FINAL_CODES[number];

/** The final code of a refused add (the signed request's error: the node's own `code`, `nodeAnswered`), or null. */
export function friendAddRefusedFor(err: unknown): FriendAddFinalCode | null {
    const e = err as { nodeAnswered?: unknown; code?: unknown } | null;
    if (!e || e.nodeAnswered !== true || typeof e.code !== 'string') return null;
    return (FRIEND_ADD_FINAL_CODES as readonly string[]).includes(e.code) ? e.code as FriendAddFinalCode : null;
}

/** Emitted when an off-grid add was refused for good: the Friends view's line reads them again. */
export const FRIEND_ADDS_REFUSED_EVENT = 'friend_adds_refused';
