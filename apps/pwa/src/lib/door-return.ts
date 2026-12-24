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
 *
 * THE INVARIANT (round 3 of #3454, every way back in App: newPostReturn, itemReturn, calendarReturnTab, learnReturnTab):
 *  1. A way back belongs to the door that set it (an item's, to that door's listing too: ItemReturn.postId).
 *  2. It is used at most once: the close that follows it clears it (✕ or the gate's close, an Edit's Save, Back).
 *  3. It is cleared when that door's flow ends any other way: a change of tab away from where the flow lives
 *     (WAY_BACK_LIVES_ON: the nav, a bell row, a web push, a deep link, a post made going on to the Market), the Market moving
 *     on from the door's listing (MarketplacePage backTo.onLetGo), the Map taking the composer for its own (its + or the
 *     calendar's Start an event: MapPage onNewPostLetGo).
 *  4. A door raised over its flow, on the tab that flow lives on (the gift sheet's Something else or an idea over a refused
 *     Need, while the Map is the tab), keeps the way back standing untouched: the first door's when its composer is open,
 *     none for the Map's own (newPostDoorReturn). MapPage keeps its own half the same way (newPostFromDoor).
 * Only the Save of an event's Edit reads the composer's way back on the way to the Market (App openSavedEvent): a bell row or
 * a web push tapped on the Map is a door of its own, and takes none.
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

/**
 * The composer's way back once a door into New Post has fired from `from`, with `current` the one standing (THE INVARIANT 4):
 * from another tab, that door's own (a forum topic's wins over its tab); from the Map itself the door is raised over the
 * composer the Map has, and `current` stands untouched: the first door's while its composer is open, none for the Map's own +.
 */
export function newPostDoorReturn<T>(current: NewPostReturn<T> | null, from: Tab, extra?: Omit<NewPostReturn<T>, 'tab'>): NewPostReturn<T> | null {
    if (from === 'map') return current;
    if (extra?.forumTopic) return { tab: 'messages', forumTopic: extra.forumTopic };
    return { tab: from, ...(extra ?? {}) };
}

/**
 * The tab each way back's flow lives on (THE INVARIANT 3): a way back outlives no change of tab away from it. The composer and
 * the calendar are the Map's, an item the Market's, Learn its own. App lets each go when the tab is another (one effect).
 */
export const WAY_BACK_LIVES_ON = {
    newPost: 'map',
    calendar: 'map',
    item: 'marketplace',
    learn: 'learn',
} as const satisfies Record<string, Tab>;

/** The way backs a change of tab to `tab` lets go (THE INVARIANT 3): every one whose flow lives on another tab. */
export function wayBacksLetGoOn(tab: Tab): Array<keyof typeof WAY_BACK_LIVES_ON> {
    return (Object.keys(WAY_BACK_LIVES_ON) as Array<keyof typeof WAY_BACK_LIVES_ON>).filter((k) => WAY_BACK_LIVES_ON[k] !== tab);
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
