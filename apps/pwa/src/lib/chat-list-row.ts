/**
 * What the web chat list's second line can say of a chat's newest line (slice CH2, DESIGN-chat-whatsapp-2612-fable.md §4
 * rule 6). The node's list carries the line's type and not its words, which are sealed (CH10 opens them), so this says its
 * kind: a photo, a voice message, a deal's line or just a message.
 */
import { dealChatLine, t } from '@beanpool/core';
import type { Conversation } from './api';

/** The newest line's kind in the member's language, or null for a chat with no line yet. */
export function lastLineKindWords(conv: Pick<Conversation, 'lastMsgType' | 'lastSysType'>, me: string): string | null {
    if (!conv.lastMsgType) return null;
    if (conv.lastMsgType === 'removed') return t('This message was deleted');
    if (conv.lastMsgType === 'image') return t('📷 Photo');
    if (conv.lastMsgType === 'voice') return t('🎤 Voice message');
    // A deal's line from its type alone: no figure, and "to the provider" where the data would say "to you".
    return dealChatLine(conv.lastSysType, undefined, me) ?? t('Message');
}
