/**
 * One row of the thread, in every kind of chat: the bubble, and the menu a tap or a press and hold on it opens (one sheet,
 * ChatMessageMenu.tsx). Nothing to press sits beside or under a line until then (DESIGN-chat-whatsapp-2612-fable.md §5.3).
 */

import React from 'react';
import { View } from 'react-native';
import { t } from '@beanpool/core';
import { hasAnyAction, type ChatMessage, type MessageActions, type ChatKind } from '../../utils/chat-actions';
import { ChatBubble, type ChatQuote, type BubbleAction } from './ChatBubble';
import type { ChatMarkState } from './ChatTick';
import { ChatMessageMenu, type ChatMenuHandlers } from './ChatMessageMenu';
import { useCopyMessage } from './useCopyMessage';
import type { ChatStyles } from './styles';

interface Props extends ChatMenuHandlers {
    item: ChatMessage;
    isMe: boolean;
    styles: ChatStyles;
    /** Which chat this is, for the bubble's tombstone wording. */
    kind: ChatKind;
    actions: MessageActions;
    /** This line's menu is open. */
    menuOpen: boolean;
    /** A tap or a hold on the bubble: the screen opens the menu (or a failed send's Resend or Discard). */
    onPressBubble: (event?: any) => void;
    onCloseMenu: () => void;
    /** Who the menu's quoting line says wrote it, when the bubble itself names nobody. */
    menuAuthor?: string | null;
    /** A sentence about the line, shown in its menu. */
    menuNote?: string | null;
    bottomInset?: number;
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
    item, isMe, styles, kind, actions, menuOpen, onPressBubble, onCloseMenu, menuAuthor, menuNote, bottomInset = 0,
    onReply, onEdit, onDelete, onRemove, onReport, onPickEmoji, onPressUrl,
    authorLabel, quote, about, attachment, mark, aboutSaid, noteSaid, footer, editing,
}: Props) {
    const { copy } = useCopyMessage(actions.copy ? item.text : undefined);
    // The same actions on the bubble itself, for a screen reader (design §5.3 point 7): the rows the menu would show.
    const readerActions: Array<BubbleAction & { run: () => void }> = [];
    const offer = (on: boolean | undefined, name: string, label: string, run: () => void) => { if (on) readerActions.push({ name, label, run }); };
    offer(actions.reply, 'reply', t('Reply'), onReply);
    offer(actions.react, 'react', t('React'), () => onPressBubble());
    offer(actions.copy, 'copyMessage', t('Copy message'), () => { void copy(); });
    offer(actions.edit, 'edit', t('Edit message'), onEdit);
    offer(actions.delete, 'delete', t('Delete message'), onDelete);
    offer(actions.remove, 'remove', t('Remove this message'), onRemove);
    offer(actions.report && !!onReport, 'report', t('Report message'), () => onReport?.());

    return (
        <View style={[styles.messageRowContainer, isMe ? styles.messageRowMe : styles.messageRowOther]}>
            <View style={[styles.lineRow, isMe && styles.lineRowMe]}>
                <ChatBubble
                    item={item}
                    isMe={isMe}
                    styles={styles}
                    kind={kind}
                    authorLabel={authorLabel}
                    quote={quote}
                    about={about}
                    onPress={onPressBubble}
                    onLongPress={onPressBubble}
                    // The sheet's own condition: a line removed under an open menu loses the outline with the sheet.
                    highlighted={menuOpen && hasAnyAction(actions)}
                    actions={readerActions.map(({ name, label }) => ({ name, label }))}
                    onAction={(name) => readerActions.find(a => a.name === name)?.run()}
                    onPressUrl={onPressUrl}
                    attachment={attachment}
                    mark={mark}
                    aboutSaid={aboutSaid}
                    noteSaid={noteSaid}
                    footer={footer}
                    editing={editing}
                />
            </View>
            {menuOpen && hasAnyAction(actions) && (
                <ChatMessageMenu
                    item={item}
                    author={isMe ? t('You') : (menuAuthor ?? authorLabel)}
                    note={menuNote}
                    actions={actions}
                    styles={styles}
                    bottomInset={bottomInset}
                    onClose={onCloseMenu}
                    onReply={onReply}
                    onEdit={onEdit}
                    onDelete={onDelete}
                    onRemove={onRemove}
                    onReport={onReport}
                    onPickEmoji={onPickEmoji}
                />
            )}
        </View>
    );
}
