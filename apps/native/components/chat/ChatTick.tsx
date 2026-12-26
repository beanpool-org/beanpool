/**
 * A chat line's mark (chat slice CH1, DESIGN-chat-whatsapp §6): a clock while it is going, one tick when it is sent, two
 * blue ticks when it is read, or the red "! not delivered" (NotDeliveredMark). One drawing each, the same marks as the
 * web's (apps/pwa/src/components/ChatTick.tsx).
 *
 * In a Text of its own, so it can trail a message's words and time or sit in a row beside the time. Its colours are the
 * library's `bubble.meta` and `bubble.read`: a tick is only ever drawn on your own bubble. The icon grows with the member's
 * text size, as the time beside it does.
 *
 * The icon carries no accessibility label: it is always inside a Text, where React Native drops one. A screen reader hears
 * the state from the bubble's own label (ChatBubble), in the words of chatMarkWords.
 */
import React from 'react';
import { Text } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { t } from '@beanpool/core';
import { useTheme } from '../../app/ThemeContext';
import { NotDeliveredMark } from './NotDeliveredMark';

export type ChatTickState = 'sending' | 'sent' | 'read';
export type ChatMarkState = ChatTickState | 'failed';

/** 14 dp at 1x: taller than the 11 sp time beside it, so two ticks are told from one. */
const SIZE = 14;

/** What a screen reader says for each mark. */
export function chatMarkWords(state: ChatMarkState): string {
    if (state === 'failed') return t('! not delivered');
    if (state === 'sending') return t('Sending…');
    return state === 'read' ? t('Read by recipient') : t('Sent', undefined, 'message status');
}

export function ChatTick({ state }: { state: ChatTickState }) {
    const { colors } = useTheme();
    const icon = state === 'sending' ? 'clock-outline' : state === 'read' ? 'check-all' : 'check';
    return (
        <Text>
            {' '}
            <MaterialCommunityIcons
                testID={`chat-tick-${state}`}
                name={icon}
                size={SIZE}
                allowFontScaling
                color={state === 'read' ? colors.chat.tickRead : colors.chat.tickUnread}
            />
        </Text>
    );
}

/** The mark for any state of a line of mine. */
export function ChatMark({ state }: { state: ChatMarkState }) {
    const { colors } = useTheme();
    return state === 'failed' ? <NotDeliveredMark color={colors.feedback.danger.fg} /> : <ChatTick state={state} />;
}
