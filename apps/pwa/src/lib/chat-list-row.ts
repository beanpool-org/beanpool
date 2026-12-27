/**
 * What the web chat list's second line can say of a chat's newest line (slice CH2, DESIGN-chat-whatsapp-2612-fable.md §4
 * rule 6). The node's list carries the line's type and not its words, which are sealed (CH10 opens them), so this says its
 * kind: a photo, a voice message or just a message. A deal's line is not sealed: the list carries its data too, so it says
 * what the chat says (a free deal holds no Beans and returns none).
 */
import { dealChatLine, t } from '@beanpool/core';
import type { Conversation } from './api';

/** The newest line's kind in the member's language, or null for a chat with no line yet. */
export function lastLineKindWords(conv: Pick<Conversation, 'lastMsgType' | 'lastSysType' | 'lastSysData'>, me: string): string | null {
    if (!conv.lastMsgType) return null;
    if (conv.lastMsgType === 'removed') return t('This message was deleted');
    if (conv.lastMsgType === 'image') return t('📷 Photo');
    if (conv.lastMsgType === 'voice') return t('🎤 Voice message');
    return dealChatLine(conv.lastSysType, conv.lastSysData, me) ?? t('Message');
}
