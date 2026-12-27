// The chat list's two panes, the phone's Talk → Messages and Groups (slice CH2; core CHAT_LIST_PANES): Messages is the chats
// between two people, Groups the group, enterprise and event chats. Requests, where the community holds a stranger's first
// message as a request (PR #2392), lists the requests waiting for the member (components/MessageRequests.tsx): no chat of
// theirs sits under it.

import type { ChatListPane } from '@beanpool/core';
import type { Conversation } from './api';

export type ConversationTab = ChatListPane | 'requests';

/** A chat for some people rather than two: a Commons group's, an enterprise's or an event's. */
export function isGroupLikeChat(conv: Pick<Conversation, 'type'>): boolean {
    return conv.type !== 'dm';
}

/** Whether a conversation belongs under a pane. */
export function inConversationTab(conv: Pick<Conversation, 'type'>, tab: ConversationTab): boolean {
    if (tab === 'requests') return false;
    return tab === 'groups' ? isGroupLikeChat(conv) : !isGroupLikeChat(conv);
}

/** A chat's mute as the node's conversation list gives it (engine/chat-mutes.ts ChatMute); null when not muted. */
export interface ConversationMute {
    mutedUntil: string | null;
    always: boolean;
}

/** Muted now: for good, or until a time still ahead (the phone's utils/your-groups.ts isMuted). */
export function isMutedNow(mute: ConversationMute | null | undefined, now: Date = new Date()): boolean {
    if (!mute) return false;
    if (mute.always || mute.mutedUntil === null) return true;
    const until = new Date(mute.mutedUntil).getTime();
    return !isNaN(until) && until > now.getTime();
}

/**
 * The Groups pane's count, the phone's Groups switch total (decision 12, WhatsApp's rule): every unread line in the
 * group-like chats, except in a chat muted (on either app; the mute is the account's, kept by the node).
 */
export function groupsUnreadCount(
    convs: ReadonlyArray<Pick<Conversation, 'type' | 'unreadCount'> & { mute?: ConversationMute | null }>,
    now: Date = new Date(),
): number {
    return convs.reduce((sum, c) => sum + (isGroupLikeChat(c) && !isMutedNow(c.mute, now) ? Math.max(0, c.unreadCount || 0) : 0), 0);
}
