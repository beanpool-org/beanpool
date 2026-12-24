/**
 * A friend's removal, read the same way on both apps (the phone's utils/db.ts removeFriendOnNode, the web's People and
 * Settings → Blocked). The community removes first and the app's list follows: a removal it took, or one it had no such
 * friend for, takes them off; anything else leaves them listed and is said.
 *
 * POST /api/friends/remove answers a pair it holds no friendship for with this refusal (apps/server/src/routes/community.ts):
 * nothing is left to remove there, so the removal is done, as for one it took. Its English is the node's own, not a
 * translated sentence, so the test is stable; friend-removal.test.ts reads it from the route.
 */
export const FRIEND_NOT_THERE = /friend relationship not found/i;

/** True when the community's answer to a removal says it holds no such friend: the removal is done. */
export function friendRemovalNoneThere(message: unknown): boolean {
    return typeof message === 'string' && FRIEND_NOT_THERE.test(message);
}
