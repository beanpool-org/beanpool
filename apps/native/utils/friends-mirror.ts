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
