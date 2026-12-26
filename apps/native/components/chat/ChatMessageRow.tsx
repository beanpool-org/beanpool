/**
 * One row of the thread: the bubble, the action buttons beside it (or under it, when the two don't fit) and the emoji
 * picker above it.
 *
 * The layout is the DM screen's — buttons on the inside of the bubble (left of my own, right of someone
 * else's; on a line of their own under a line too wide for them, #3307), the picker overflowing the row by
 * 45dp — and it is here so a group chat gets exactly the same gestures rather than an approximation of them.
 */

import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { t } from '@beanpool/core';
import { useTheme } from '../../app/ThemeContext';
import type { ChatMessage, MessageActions, ChatKind } from '../../utils/chat-actions';
import { ChatBubble, type ChatQuote } from './ChatBubble';
import type { ChatMarkState } from './ChatTick';
import { ChatEmojiPicker, ChatMessageActions } from './ChatMessageActions';
import { useCopyMessage } from './useCopyMessage';
import type { ChatStyles } from './styles';

interface Props {
    item: ChatMessage;
    isMe: boolean;
    styles: ChatStyles;
    /** Which chat this is, for the bubble's tombstone wording. */
    kind: ChatKind;
    actions: MessageActions;
    showActions: boolean;
    showEmojiPicker: boolean;
    pickerPosition: 'top' | 'bottom';
    onPressBubble: (event: any) => void;
    onReply: () => void;
    onToggleEmojiPicker: () => void;
    onEdit: () => void;
    onDelete: () => void;
    onRemove: () => void;
    /** Report this message (a locked group chat's line): only where actions.report offers it. */
    onReport?: () => void;
    onPickEmoji: (emoji: string) => void;
    /** Left out in a chat that is still a message request: its links don't open (ChatBubble). */
    onPressUrl?: (url: string) => void;
    authorLabel?: string | null;
    quote?: ChatQuote | null;
    /** The listing this message is about (ChatAbout.tsx). */
    about?: React.ReactNode;
    attachment?: React.ReactNode;
    /** A line of mine: its state (ChatBubble draws it and says it). */
    mark?: ChatMarkState | null;
    /** What `about` and `footer` say, for the bubble's label (ChatBubble). */
    aboutSaid?: string | null;
    noteSaid?: string | null;
    footer?: React.ReactNode;
    /** The member is editing this message: its bubble shows it whole. */
    editing?: boolean;
}

export function ChatMessageRow({
    item, isMe, styles, kind, actions, showActions, showEmojiPicker, pickerPosition,
    onPressBubble, onReply, onToggleEmojiPicker, onEdit, onDelete, onRemove, onReport, onPickEmoji, onPressUrl,
    authorLabel, quote, about, attachment, mark, aboutSaid, noteSaid, footer, editing,
}: Props) {
    // Report and Copy sit under the line, so a line that offers only those draws no round-button bar beside it.
    const hasRoundButtons = actions.reply || actions.react || actions.edit || actions.delete || actions.remove;
    const actionBar = showActions && hasRoundButtons ? (
        <ChatMessageActions
            actions={actions}
            isMe={isMe}
            styles={styles}
            emojiPickerOpen={showEmojiPicker}
            onReply={onReply}
            onToggleEmojiPicker={onToggleEmojiPicker}
            onEdit={onEdit}
            onDelete={onDelete}
            onRemove={onRemove}
        />
    ) : null;
    const { colors } = useTheme();
    // Copy: one hold or tap away from the bubble, in every kind of chat (utils/chat-actions canCopyMessage).
    const { answer: copyAnswer, copy } = useCopyMessage(actions.copy ? item.text : undefined);
    const copyShown = copyAnswer === 'copied' ? t('Copied') : copyAnswer === 'failed' ? t('Could not copy') : t('Copy message');

    return (
        <View style={[styles.messageRowContainer, isMe ? styles.messageRowMe : styles.messageRowOther]}>
            {showEmojiPicker && (
                <ChatEmojiPicker isMe={isMe} styles={styles} position={pickerPosition} onPick={onPickEmoji} />
            )}
            {/* The round buttons beside the line, or, when the two don't fit (a wide line at 320 dp), on their own line under
                it, mine and theirs alike, over Copy: the line keeps its width and stays whole (emulator walk 147, 20 Nov 2026:
                Reply, React, Edit and Delete pushed my line past the screen's edge, its words cut). Mine stay at the right. */}
            <View style={[styles.lineRow, isMe && styles.lineRowMe]}>
                {isMe && actionBar}
                <ChatBubble
                    item={item}
                    isMe={isMe}
                    styles={styles}
                    kind={kind}
                    authorLabel={authorLabel}
                    quote={quote}
                    about={about}
                    onPress={onPressBubble}
                    // Press and hold opens what a tap opens, never closes it: a second hold must not hide the Copy button.
                    onLongPress={(event: any) => { if (!showActions) onPressBubble(event); }}
                    onCopy={actions.copy ? () => { void copy(); } : undefined}
                    onPressUrl={onPressUrl}
                    attachment={attachment}
                    mark={mark}
                    aboutSaid={aboutSaid}
                    noteSaid={noteSaid}
                    footer={footer}
                    editing={editing}
                />
                {!isMe && actionBar}
            </View>
            {showActions && actions.editClosed && (
                <View style={[styles.editClosedBacking, isMe && { alignSelf: 'flex-end' }]}>
                    <Text style={styles.editClosedText}>
                        {t('You can edit a message for 15 minutes after sending it.')}
                    </Text>
                </View>
            )}
            {/* Under the line, not another round button: beside a wide bubble at 320dp those already reach the edge. */}
            {showActions && actions.copy && (
                <Pressable
                    accessibilityRole="button"
                    // The name is the words the button shows (WCAG 2.5.3), "Copied" included.
                    accessibilityLabel={copyShown}
                    onPress={() => { void copy(); }}
                    style={[styles.copyLineButton, isMe && { alignSelf: 'flex-end' }]}
                >
                    <MaterialCommunityIcons name={copyAnswer === 'copied' ? 'check' : 'content-copy'} size={18} color={colors.text.body} />
                    <Text style={styles.copyLineText}>{copyShown}</Text>
                </Pressable>
            )}
            {showActions && actions.report && onReport && (
                <Pressable accessibilityRole="button" accessibilityLabel={t('Report message')} onPress={onReport} style={[styles.reportLineButton, isMe && { alignSelf: 'flex-end' }]}>
                    <MaterialCommunityIcons name="flag-outline" size={18} color={colors.text.body} />
                    <Text style={styles.reportLineText}>{t('Report message')}</Text>
                </Pressable>
            )}
        </View>
    );
}
