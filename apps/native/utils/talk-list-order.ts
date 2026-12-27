/**
 * Talk → Messages' order (core chat-list-order.ts, the web's rule too; Marty, 16 Nov 2026): every chat by its newest line,
 * newest first, the member's own included; a chat with no line yet by when it was made; a chat with someone in another
 * community among them by its newest line. Unread is the row's badge and bold, never the order, unless the member picks
 * the ✉ Unread sort themselves (the drawer's choice, as Beans: High and Low are): then unread first, newest first within.
 *
 * A line the member sends is a row in this phone's own store at once (utils/db.ts insertMessage writes it before the node
 * answers; a chat with another community, utils/outside-chat-store.ts addMine), so its chat is first at the next read of
 * the list, with no wait for a sync. Groups, events and enterprises are Talk → Groups (utils/your-groups-store.ts).
 *
 * Pure, so it is unit tested.
 */
import { chatMovedAt, sortChatRows, type ChatListSort } from '@beanpool/core';

export type TalkSort = ChatListSort;

/** What the order reads of a row of the list (utils/db.ts getConversations, or a chat with another community). */
export interface TalkRowTimes {
    /** Its newest line's time, null while it has none. */
    rawTimestamp?: string | null;
    /** When the chat was made. */
    createdAt?: string | null;
    unread?: number;
    /** What its two people hold in trust between them (utils/db.ts getConversations). */
    pendingAmount_c?: number | null;
}

/** A row's time: its newest line, else when it was made. */
export function talkRowMovedAt(row: TalkRowTimes): number {
    return chatMovedAt(row.rawTimestamp, row.createdAt);
}

/** Whole hundredths of a Bean a row is about: what its deals hold. */
const beansOf = (row: TalkRowTimes) => row.pendingAmount_c ?? 0;

/** The rows in the order Talk → Messages draws them under `sortBy` (core sortChatRows). Never sorts `rows` itself. */
export function orderTalkRows<T extends TalkRowTimes>(rows: readonly T[], sortBy: TalkSort): T[] {
    return sortChatRows(rows, sortBy, { movedAt: talkRowMovedAt, unread: (row) => row.unread ?? 0, beans: beansOf });
}
