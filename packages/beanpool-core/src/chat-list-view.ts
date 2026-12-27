/**
 * What a chat list shows and in what order, the same on both apps (DESIGN-chat-whatsapp-2612-fable.md §4, slice CH2):
 * the time on a row, the "Filter and sort" choices, and the search. The order by newest line is chat-list-order.ts.
 *
 * Pure: no screen, no storage.
 */
import { newestChatsFirst } from './chat-list-order.js';
import type { DealRow } from './deal-step.js';
import { formatDate, word, type WordKey } from './words.js';

export type ChatListPane = 'messages' | 'groups';

/** The panes of the chat list, the same words on both apps (the phone adds People, the web's own tab). */
export const CHAT_LIST_PANES: ReadonlyArray<{ readonly id: ChatListPane; readonly label: WordKey }> = Object.freeze([
    Object.freeze({ id: 'messages' as const, label: word('Messages', 'talk pane') }),
    Object.freeze({ id: 'groups' as const, label: word('Groups', 'talk pane') }),
]);

/** "14:05" today, "Tue" this week, "12 Sep" before that. Empty for an unreadable timestamp. */
export function rowTime(iso: string | null | undefined, now: Date = new Date()): string {
    if (!iso) return '';
    const at = new Date(iso);
    if (isNaN(at.getTime())) return '';
    if (at.toDateString() === now.toDateString()) return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
    const ageDays = (now.getTime() - at.getTime()) / 86_400_000;
    return formatDate(at, ageDays >= 0 && ageDays < 6 ? 'weekday' : 'day-month');
}

export type ChatListSort = 'recent' | 'unread' | 'credits_desc' | 'credits_asc';

export interface ChatListFilters {
    sort: ChatListSort;
    unreadOnly: boolean;
    friendsOnly: boolean;
}

export const NO_CHAT_LIST_FILTERS: Readonly<ChatListFilters> = { sort: 'recent', unreadOnly: false, friendsOnly: false };

/** How many choices are away from their defaults: the number on the "Filter and sort" button. */
export function chatListFiltersOn(filters: ChatListFilters): number {
    return (filters.sort !== 'recent' ? 1 : 0) + (filters.unreadOnly ? 1 : 0) + (filters.friendsOnly ? 1 : 0);
}

/** The sort to keep: a Beans sort goes back to Recent on a community with Beans off, where no chip offers it. */
export function chatListSortAllowed<S extends string>(sort: S, beansOn: boolean): S | 'recent' {
    return !beansOn && (sort === 'credits_desc' || sort === 'credits_asc') ? 'recent' : sort;
}

/** Whether a row passes "Unread only" and "Friends only". `peerKey`: the other person's key; a row with none is no friend. */
export function chatListKeeps(
    row: { unread?: number | null; peerKey?: string | null },
    filters: Pick<ChatListFilters, 'unreadOnly' | 'friendsOnly'>,
    friends: ReadonlySet<string>,
): boolean {
    if (filters.unreadOnly && !((row.unread ?? 0) > 0)) return false;
    if (filters.friendsOnly && !(row.peerKey && friends.has(row.peerKey))) return false;
    return true;
}

/** Whether a row's words (name, listing title, last line) hold what is typed. Nothing typed matches every row. */
export function chatListMatches(query: string, words: ReadonlyArray<string | null | undefined>): boolean {
    const q = query.toLowerCase().trim();
    return q === '' || words.some((w) => (w || '').toLowerCase().includes(q));
}

/** What two people hold in trust between them: whole hundredths of a Bean, and the titles of the listings it is for. */
export interface HeldDeals {
    beans_c: number;
    titles: string[];
}

/**
 * What I hold in trust with each other person, by their key: every pending deal of the pair, whichever side I am on, for
 * the Beans sorts and the search by listing title. By person, never by a chat's listing: a chat is one per pair and the
 * node names no listing on it. A standing deal's row holds nothing, whatever its status says (deal-step.ts dealMoves).
 */
export function heldDealsByPeer(
    deals: ReadonlyArray<Pick<DealRow, 'buyerPublicKey' | 'sellerPublicKey' | 'status' | 'standingId' | 'amount_c' | 'postTitle'>>,
    me: string,
): Map<string, HeldDeals> {
    const byPeer = new Map<string, HeldDeals>();
    for (const tx of deals) {
        if (tx.status !== 'pending' || tx.standingId) continue;
        const peer = tx.buyerPublicKey === me ? tx.sellerPublicKey : tx.sellerPublicKey === me ? tx.buyerPublicKey : null;
        if (!peer || peer === me) continue;
        const held = byPeer.get(peer) ?? { beans_c: 0, titles: [] };
        held.beans_c += tx.amount_c ?? 0;
        if (tx.postTitle) held.titles.push(tx.postTitle);
        byPeer.set(peer, held);
    }
    return byPeer;
}

/** What the order reads of a row. */
export interface ChatListRowRead<T> {
    /** When it last moved (chat-list-order.ts chatMovedAt). */
    movedAt: (row: T) => number;
    unread: (row: T) => number;
    /** Whole hundredths of a Bean the row is about, 0 for none. */
    beans: (row: T) => number;
}

/**
 * The rows in the order drawn under `sort`: newest first; `unread` puts the unread ones first and a Beans sort orders by
 * the figure, newest first within each. Never sorts `rows` itself.
 */
export function sortChatRows<T>(rows: readonly T[], sort: ChatListSort, read: ChatListRowRead<T>): T[] {
    const newest = newestChatsFirst(rows, read.movedAt);
    if (sort === 'recent') return newest;
    const key = (row: T): number => {
        if (sort === 'unread') return read.unread(row) > 0 ? 0 : 1;
        // Compared exactly, in hundredths: High is the most first, Low the least.
        return sort === 'credits_desc' ? -read.beans(row) : read.beans(row);
    };
    // Array sort is stable, so equal keys keep the newest-first order.
    return newest.map((row) => ({ row, key: key(row) })).sort((a, b) => a.key - b.key).map((e) => e.row);
}
