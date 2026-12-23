/**
 * Where a door between the web app's tabs takes the member back to (the 23 Dec sweep, W8, W9).
 *
 * THE RULE: closing New Post, or Back from an item, returns the member to the tab and place they came from, as the phone's
 * stack does (new-listing and post/<id> are pushed over the screen the door was on, and Back pops to it). On the web the
 * composer lives on the Map and an item opens in the Market, so a door from another tab switches tabs, and App keeps where
 * it came from:
 *  - New Post (`map-post`, `map-post-*`, a group's post here, a tool's or an idea's draft, an event's Copy and Edit): the
 *    composer's ✕, or the profile gate's close when it stands in the composer's place, goes back (App closeNewPostBack).
 *  - An item (`marketplace` + a listing's id from any other tab; on the Map, its card, pin, list row and calendar): Back from
 *    that item goes back, and says where (BACK_TO). The Map keeps its own view and its list or calendar for the way back.
 * A post made from the composer goes on to the Market as before: that is where the member's new post is, not a way back.
 */
import { word, type WordKey } from '@beanpool/core';
import { BILL_DOOR } from './bill-door';

export type Tab = 'home' | 'map' | 'marketplace' | 'pulse' | 'learn' | 'messages' | 'people' | 'ledger' | 'projects';

/** The Market doors that open no listing: Your deals (`deals_active`), a bill (`bill:`), and Commons' new poll or event. */
const NOT_A_LISTING = new Set(['deals_active', 'new-poll', 'new-event']);

/**
 * The tab Back from the item a `marketplace` door opened returns to: the tab the door was on, or null where Back stays in the
 * Market (a door from the Market itself, one that opens no listing). The Map's doors are not read here: a post made from its
 * composer also lands on the Market by this route, and that is no door, so the Map names its own (App's openItemFromMap).
 */
export function itemDoorReturn(from: Tab, contextId: string | undefined): Tab | null {
    if (!contextId || from === 'marketplace' || from === 'map') return null;
    if (NOT_A_LISTING.has(contextId) || contextId.startsWith(BILL_DOOR)) return null;
    return from;
}

/**
 * The way back from an item a door opened: the tab, and the listing it belongs to. It is that listing's alone: the Market lets
 * it go once it has moved on (MarketplacePage `backTo.onLetGo`), and no other listing takes it (keptItemBack).
 */
export interface ItemReturn {
    tab: Tab;
    postId: string;
}

/**
 * The way back an event's Copy or Edit keeps for when its form closes: the item's, only when the event is the listing the
 * door opened. Any other event opened in the Market has Back to Market (null), as it had when Copy or Edit was tapped.
 */
export function keptItemBack(itemReturn: ItemReturn | null, eventId: string): Tab | null {
    return itemReturn && itemReturn.postId === eventId ? itemReturn.tab : null;
}

/** Where the composer's ✕ takes the member: a tab, the listing it was opened on, a forum topic, or a tool over a tab. */
export interface NewPostReturn<ToolTarget = unknown> {
    tab: Tab;
    /** An event's Copy or Edit, from its page in the Market: back on that event. */
    postId?: string;
    /** That event's own way back, kept so its Back still returns where the event was opened from. */
    itemBack?: Tab | null;
    /** A forum topic's "Make this a Need": back on the topic. */
    forumTopic?: string;
    /** A tool's offer or need door: the tool, open again over its tab. */
    tool?: ToolTarget;
}

/** The return for a door into New Post from `from`: none from the Map itself, where the composer simply closes. */
export function newPostDoorReturn<T>(from: Tab, extra?: Omit<NewPostReturn<T>, 'tab'>): NewPostReturn<T> | null {
    if (extra?.forumTopic) return { tab: 'messages', forumTopic: extra.forumTopic };
    if (from === 'map') return null;
    return { tab: from, ...(extra ?? {}) };
}

/** Back's words on an item a door opened: where it goes (shown as t(BACK_TO[tab]), a table's word() key). */
export const BACK_TO: Record<Tab, WordKey> = {
    home: word('Back to Home'),
    map: word('Back to Map'),
    marketplace: word('Back to Market'),
    projects: word('Back to Commons'),
    messages: word('Back to Chat'),
    people: word('Back to People'),
    ledger: word('Back to Ledger'),
    pulse: word('Back to Pulse'),
    learn: word('Back to Learn'),
};
