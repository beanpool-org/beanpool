/**
 * A chat line's mark (chat slice CH1, DESIGN-chat-whatsapp §6): a clock while it is going, one tick when it is sent, two
 * blue ticks when it is read. One drawing each, the same marks as the web's (apps/pwa/src/components/ChatTick.tsx). The
 * red "! not delivered" is NotDeliveredMark.
 *
 * In a Text of its own, so it can trail a message's words and time or sit in a row beside the time. Its colours are the
 * library's `bubble.meta` and `bubble.read`: a tick is only ever drawn on your own bubble.
 */
import React from 'react';
import { Text } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { t } from '@beanpool/core';
import { useTheme } from '../../app/ThemeContext';

export type ChatTickState = 'sending' | 'sent' | 'read';

/** 14 dp: taller than the 11 sp time beside it, so two ticks are told from one. */
const SIZE = 14;

export function ChatTick({ state }: { state: ChatTickState }) {
    const { colors } = useTheme();
    const icon = state === 'sending' ? 'clock-outline' : state === 'read' ? 'check-all' : 'check';
    const label = state === 'sending' ? t('Sending…') : state === 'read' ? t('Read by recipient') : t('Sent', undefined, 'message status');
    return (
        <Text>
            {' '}
            <MaterialCommunityIcons
                testID={`chat-tick-${state}`}
                name={icon}
                size={SIZE}
                color={state === 'read' ? colors.chat.tickRead : colors.chat.tickUnread}
                accessibilityLabel={label}
            />
        </Text>
    );
}
