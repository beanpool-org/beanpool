/**
 * Who sees a post: Everyone, or one group (DESIGN-market-small-screens-2612 §5.4, "Who sees it"). One rule for the phone's
 * and the web's New Post, for an Offer, a Need, a poll and an event:
 *
 *   THE POST GOES TO EXACTLY THE AUDIENCE THE ROW SHOWED.
 *
 * It fails closed. A group the member can't post to now (they left it, it closed, its list hasn't loaded or couldn't be read),
 * or that can't be named, is never read as Everyone: the form keeps its words, asks, and sends nothing until the member picks
 * ({@link mustAskAudience}). A group's post is for its members: it never travels to other communities, stands in a shop or goes to
 * the global community.
 */
import { word } from './words.js';
import type { Group } from './groups.js';

/** Who a post is for. A group whose id is '' is one that can't be named: never read as Everyone. */
export interface PostAudience {
    scope: 'public' | 'group';
    /** The group, '' for Everyone. */
    groupId: string;
}

export const EVERYONE: Readonly<PostAudience> = { scope: 'public', groupId: '' };

export const audienceOfGroup = (groupId: string): PostAudience => ({ scope: 'group', groupId });

export const sameAudience = (a: PostAudience, b: PostAudience): boolean =>
    a.scope === b.scope && (a.scope === 'public' || a.groupId === b.groupId);

/** Who a kept post was for, as read back: Everyone only when it says so; anything else is a group, named or not. */
export function keptAudience(v: unknown): PostAudience {
    const { scope, groupId } = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    return scope === 'public' ? EVERYONE : audienceOfGroup(scope === 'group' && typeof groupId === 'string' ? groupId : '');
}

/** The groups the row offers: those the node takes this member's post for (an observer reads, a closed group takes nothing new). */
export function groupsToPostTo<G extends Pick<Group, 'viewerRole' | 'viewerStatus'> & { closedAt?: string | null }>(groups: readonly G[]): G[] {
    return groups.filter((g) => g.viewerStatus === 'active' && (g.viewerRole === 'convenor' || g.viewerRole === 'member') && !g.closedAt);
}

/** Whether the row must ask: the post is for a group that isn't one of `groups`, those the member can post to now. */
export function mustAskAudience(audience: PostAudience, groups: ReadonlyArray<{ id: string }>): boolean {
    return audience.scope === 'group' && !groups.some((g) => g.id === audience.groupId);
}

/**
 * Whether an event's host (Post as) can host for this audience: an enterprise (`ent:<its key>`) for Everyone, a group
 * (`group:<its id>`) for itself, the member (`me`) for any. A host that can't is Me: the host says who posts the event, and
 * never who sees it, which is the row's alone.
 */
export const hostFits = (host: string, audience: PostAudience): boolean =>
    host.startsWith('ent:') ? audience.scope === 'public' : !host.startsWith('group:') || sameAudience(audience, audienceOfGroup(host.slice('group:'.length)));

/** The audience as the node is sent it. The one place a form turns what its row shows into the request. */
export function audienceSent(audience: PostAudience): { audienceScope: 'public' | 'group'; targetGroupId?: string } {
    return audience.scope === 'public' ? { audienceScope: 'public' } : { audienceScope: 'group', targetGroupId: audience.groupId };
}

/** The row's words, on both apps. */
export const AUDIENCE_WORDS = {
    label: word('Who sees it'),
    everyone: word('Everyone'),
    /** In the row's box while nothing is picked. */
    ask: word('Pick one'),
    /** Under it, why nothing is. */
    held: word('This may have been written for a group only. Pick who can see it before you post.'),
    /** An Offer ticked for the member's shop that is for a group: on the web in the form, on the phone once it is up. */
    notInShop: word("An Offer for a group doesn't go in your shop: a shop shows only what everyone can see."),
} as const;
