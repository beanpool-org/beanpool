/**
 * A message's menu: one sheet with words, the same in a DM, a group chat, an enterprise thread and an event chat
 * (DESIGN-chat-whatsapp-2612-fable.md §5.3, slice CH7). On top, a line quoting the message; then the seven reactions across
 * the width; then a row for each action, in this order: Reply, Copy, Edit, Delete, Remove, Report.
 *
 * The rows are exactly what core's messageActions answers (utils/chat-actions.ts): this adds none. The one thing drawn that
 * is not an action is a greyed Edit with its reason, once the 15 minutes have passed.
 */

import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, Modal, ScrollView, Platform } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { t } from '@beanpool/core';
import { useTheme } from '../../app/ThemeContext';
import { CHAT_REACTION_EMOJIS, type ChatMessage, type MessageActions } from '../../utils/chat-actions';
import { useAfterDismiss } from '../../utils/screen-presented';
import { useCopyMessage } from './useCopyMessage';
import type { ChatStyles } from './styles';

/** How long "Copied" shows on its row before the sheet goes. */
export const COPIED_CLOSE_MS = 700;

export interface ChatMenuHandlers {
    onReply: () => void;
    onEdit: () => void;
    /** Delete and Remove ask first; Report opens its own reason step. */
    onDelete: () => void;
    onRemove: () => void;
    onReport?: () => void;
    onPickEmoji: (emoji: string) => void;
}

interface Props extends ChatMenuHandlers {
    item: ChatMessage;
    /** Who said it, for the quoting line; left out, the words alone. */
    author?: string | null;
    /** A sentence about the line itself (its integrity note), under the quoting line. */
    note?: string | null;
    actions: MessageActions;
    styles: ChatStyles;
    /** The screen's bottom inset: the sheet clears the navigation bar. */
    bottomInset: number;
    onClose: () => void;
}

export function ChatMessageMenu({ item, author, note, actions, styles, bottomInset, onClose, onReply, onEdit, onDelete, onRemove, onReport, onPickEmoji }: Props) {
    const { colors } = useTheme();
    const { answer, copy } = useCopyMessage(actions.copy ? item.text : undefined);
    useEffect(() => {
        if (answer !== 'copied') return;
        const timer = setTimeout(onClose, COPIED_CLOSE_MS);
        return () => clearTimeout(timer);
    }, [answer, onClose]);

    // Delete, Remove and Report each open a window of their own. iOS drops one opened while this sheet is still going, so
    // there the sheet goes first and the step runs once it has (utils/screen-presented.ts useAfterDismiss).
    const [leaving, setLeaving] = useState(false);
    const after = useAfterDismiss<() => void>((run) => run());
    const then = (run: () => void) => () => {
        const step = () => { onClose(); run(); };
        if (Platform.OS !== 'ios') { step(); return; }
        after.hold(step);
        setLeaving(true);
    };
    const now = (run: () => void) => () => { onClose(); run(); };

    const words = item.text
        || (item.type === 'image' ? t('🔒 Photo') : item.type === 'voice' ? t('🎤 Voice message') : '');

    const row = (name: string, icon: string, label: string, onPress: () => void, danger = false) => {
        const ink = danger ? colors.feedback.danger.fg : colors.text.body;
        return (
            <Pressable key={name} testID={`message-menu-${name}`} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.messageMenuRow}>
                <MaterialCommunityIcons name={icon as any} size={22} color={ink} />
                <Text style={[styles.messageMenuLabel, { color: ink }]}>{label}</Text>
            </Pressable>
        );
    };

    return (
        // Android's Back reaches a Modal only through onRequestClose: it closes the sheet, never the chat under it.
        <Modal visible={!leaving} transparent animationType="fade" onRequestClose={onClose} onDismiss={after.release}>
            <View style={styles.messageMenuFrame}>
                {/* Beside the sheet, not around it: a parent Pressable would read the whole sheet as one button. */}
                <Pressable accessibilityRole="button" accessibilityLabel={t('Close menu')} onPress={onClose} style={styles.messageMenuBackdrop} />
                <View testID="message-menu" accessibilityViewIsModal style={[styles.messageMenuSheet, { paddingBottom: Math.max(bottomInset, 12) }]}>
                    <Text testID="message-menu-quote" style={styles.messageMenuQuote} numberOfLines={1}>
                        {author ? `${author}: ${words}` : words}
                    </Text>
                    {!!note && <Text style={styles.messageMenuNote}>{note}</Text>}
                    {actions.react && (
                        <View style={styles.messageMenuReactions}>
                            {CHAT_REACTION_EMOJIS.map(emoji => (
                                <Pressable
                                    key={emoji}
                                    accessibilityRole="button"
                                    accessibilityLabel={t('React with {emoji}', { emoji })}
                                    style={styles.messageMenuReaction}
                                    onPress={now(() => onPickEmoji(emoji))}
                                >
                                    <Text style={styles.messageMenuEmoji}>{emoji}</Text>
                                </Pressable>
                            ))}
                        </View>
                    )}
                    {/* Scrolls when a short phone or large text leaves the rows less than they need: none is ever cut off. */}
                    {/* "handled": on Android before 11 a box that still holds the cursor would otherwise have the first tap on a row. */}
                    <ScrollView testID="message-menu-rows" style={styles.messageMenuRows} keyboardShouldPersistTaps="handled">
                        {actions.reply && row('reply', 'reply', t('Reply'), now(onReply))}
                        {actions.copy && row(
                            'copy', answer === 'copied' ? 'check' : 'content-copy',
                            answer === 'copied' ? t('Copied') : answer === 'failed' ? t('Could not copy') : t('Copy'),
                            () => { void copy(); },
                        )}
                        {actions.edit && row('edit', 'pencil', t('Edit'), now(onEdit))}
                        {!actions.edit && actions.editClosed && (
                            <View testID="message-menu-edit-closed" accessible accessibilityState={{ disabled: true }} style={styles.messageMenuRow}>
                                <MaterialCommunityIcons name="pencil-off-outline" size={22} color={colors.text.muted} />
                                <View style={styles.messageMenuClosed}>
                                    <Text style={[styles.messageMenuLabel, styles.messageMenuClosedLabel]}>{t('Edit')}</Text>
                                    <Text style={styles.messageMenuClosedWhy}>{t('You can edit a message for 15 minutes after sending it.')}</Text>
                                </View>
                            </View>
                        )}
                        {actions.delete && row('delete', 'delete-outline', t('Delete'), then(onDelete), true)}
                        {actions.remove && row('remove', 'close-octagon-outline', t('Remove'), then(onRemove), true)}
                        {actions.report && onReport && row('report', 'flag-outline', t('Report'), then(onReport), true)}
                    </ScrollView>
                </View>
            </View>
        </Modal>
    );
}
