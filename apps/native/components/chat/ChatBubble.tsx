/**
 * One message bubble, for every kind of chat.
 *
 * Lifted out of app/chat/[id].tsx unchanged in behaviour: the quoted reply, tappable links, the reaction
 * badge, "edited · 12:14", and, on a line of mine, its mark (ChatTick.tsx: a clock, ticks, or "! not delivered"). A DM
 * adds a photo through `attachment`; a group chat adds the author's name through `authorLabel`. A deleted or removed
 * message renders as a tombstone with nothing to tap.
 *
 * Words that run past twelve lines fold with a "…more" button (ChatFold.tsx; the rule is core's chat-fold.ts). A folded
 * message moves its time and status out of the words, to the line with the button, or the clamp would cut them off.
 */

import React from 'react';
import { View, Text, Pressable } from 'react-native';
import type { ChatMessage, ChatKind, ChatRemovedRun } from '../../utils/chat-actions';
import { isTombstone, messageTime, tombstoneWords, reactionSummary, removedRunLineText } from '../../utils/chat-actions';
import { chatLineWords } from '../../utils/chat-line-words';
import { CHAT_FOLD_LINES, splitTextWithLinks, t, tn } from '@beanpool/core';
import { useChatFold } from './ChatFold';
import { BubbleHold } from './bubbleHold';
import { ChatMark, chatMarkWords, type ChatMarkState } from './ChatTick';
import type { ChatStyles } from './styles';

export interface ChatQuote {
    author: string;
    text: string;
    /** The quoted line's own mark (utils/chat-actions.ts dmQuoteFor), shown with it. */
    note?: string | null;
    onPress?: () => void;
}

interface Props {
    item: ChatMessage;
    isMe: boolean;
    styles: ChatStyles;
    /** Which chat this is. A tombstone's words depend on it — see tombstoneText. */
    kind: ChatKind;
    /** Who said it, above the words. Only set where the chat shows names — see showsAuthorName. */
    authorLabel?: string | null;
    quote?: ChatQuote | null;
    /** The listing this message is about (ChatAbout.tsx), drawn at the top of the bubble. */
    about?: React.ReactNode;
    onPress?: (event: any) => void;
    /** Press and hold: opens what a tap opens (WhatsApp's way in). */
    onLongPress?: (event: any) => void;
    /** The line's menu is open: the bubble is outlined. */
    highlighted?: boolean;
    /** What a screen reader offers on the bubble itself, and what runs one. */
    actions?: BubbleAction[];
    onAction?: (name: string) => void;
    /** Left out, a link reads as its words and nothing opens: a chat that is still a message request (R1). */
    onPressUrl?: (url: string) => void;
    /** A DM photo, drawn above the words. */
    attachment?: React.ReactNode;
    /** A line of mine: its state, drawn trailing the time and said in the bubble's label. */
    mark?: ChatMarkState | null;
    /** What `about` says, for that label: a card handed in as a node has no words the bubble can read. */
    aboutSaid?: string | null;
    /** What `footer` says besides the time and the mark, for that label. */
    noteSaid?: string | null;
    /** Under the bubble when there are no words to trail (a photo on its own). */
    footer?: React.ReactNode;
    /** The member is editing this message: it shows whole, never folded. */
    editing?: boolean;
}

// `onLongPress`: a link is its own touch target, so a hold that lands on one must reach the bubble's hold as well, or a
// link someone sent could not be copied.
function renderTextWithLinks(text: string, linkStyle: any, onPressUrl?: (url: string) => void, onLongPress?: (event: any) => void) {
    if (!text || !onPressUrl) return text;
    return splitTextWithLinks(text).map((run, i) =>
        run.isUrl
            ? <Text key={i} style={linkStyle} onPress={() => onPressUrl(run.text)} onLongPress={onLongPress}>{run.text}</Text>
            : run.text,
    );
}

export interface BubbleAction { name: string; label: string }

export function ChatBubble({ item, isMe, styles, kind, authorLabel, quote, about, onPress, onLongPress, highlighted, actions, onAction, onPressUrl, attachment, mark, aboutSaid, noteSaid, footer, editing }: Props) {
    const removed = isTombstone(item);
    const fold = useChatFold(item.id, item.text ?? '', !removed && !editing);
    const { emojis, total } = removed ? { emojis: [] as string[], total: 0 } : reactionSummary(item.metadata);
    const textStyle = isMe ? styles.messageTextMe : styles.messageTextOther;
    const timeStyle = isMe ? styles.messageTimeMe : styles.messageTimeOther;
    const timeWords = item.edited ? t('edited · {time}', { time: messageTime(item) }) : messageTime(item);
    const reactionWords = total > 0 ? tn(total, '{n} reaction: {emojis}', '{n} reactions: {emojis}', { emojis: emojis.join(' ') }) : null;
    // A screen reader hears the bubble as one thing, and React Native drops a label on an icon inside its words. So a line
    // with a mark gives the bubble a label of its own: everything it holds, and the mark. Without one, the platform reads
    // the bubble's words as they are.
    const spoken = mark && !removed ? [
        authorLabel,
        authorLabel && item.authorHint ? chatLineWords(item.authorHint) : null,
        aboutSaid,
        quote ? t('Replying to {name}. Show the message.', { name: quote.author }) : null,
        attachment ? (item.type === 'voice' ? t('🎤 Voice message') : t('Photo message')) : null,
        item.text,
        timeWords,
        chatMarkWords(mark),
        noteSaid,
        reactionWords,
    ].filter(Boolean).join('. ') : undefined;

    return (
        <Pressable
            accessibilityRole={removed ? 'text' : 'button'}
            accessibilityLabel={spoken}
            onPress={removed ? undefined : onPress}
            onLongPress={removed ? undefined : onLongPress}
            // A screen reader's own menu for the bubble: each action without opening the sheet first.
            accessibilityActions={!removed && actions?.length ? actions : undefined}
            onAccessibilityAction={!removed && actions?.length ? (e: any) => onAction?.(e?.nativeEvent?.actionName) : undefined}
            disabled={removed}
            style={[
                styles.messageBubble,
                isMe ? styles.messageMe : styles.messageOther,
                { position: 'relative', zIndex: 1 },
                total > 0 ? { paddingBottom: 24 } : null,
            ]}
        >
            <BubbleHold.Provider value={removed ? undefined : onLongPress}>
                {!!authorLabel && !removed && (
                    <Text style={styles.messageAuthor} numberOfLines={1}>{authorLabel}</Text>
                )}
                {/* Its own line, free to wrap: the name's one line may be cut, the mark never is. */}
                {!!authorLabel && !removed && !!item.authorHint && (
                    <Text style={styles.messageAuthorHint}>{chatLineWords(item.authorHint)}</Text>
                )}

                {!removed && about}

                {!!quote && !removed && (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('Replying to {name}. Show the message.', { name: quote.author })}
                        onPress={quote.onPress}
                        onLongPress={onLongPress}
                        style={[styles.quoteContainer, isMe ? styles.quoteMe : styles.quoteOther]}
                    >
                        <Text style={[styles.quoteAuthor, isMe ? styles.quoteAuthorMe : styles.quoteAuthorOther]}>{quote.author}</Text>
                        <Text style={[styles.quoteText, isMe ? styles.quoteTextMe : styles.quoteTextOther]} numberOfLines={1}>{quote.text}</Text>
                        {quote.note ? (
                            <Text style={[styles.quoteText, isMe ? styles.quoteTextMe : styles.quoteTextOther, { fontStyle: 'italic', fontSize: 11 }]}>⚠️ {quote.note}</Text>
                        ) : null}
                    </Pressable>
                )}

                {!removed && attachment}

                {removed ? (
                    <Text style={[styles.messageText, timeStyle, styles.messageRemoved]}>
                        {tombstoneWords(item, kind)}
                        {'  '}
                        <Text style={[styles.messageTime, timeStyle]}>{messageTime(item)}</Text>
                    </Text>
                ) : (!!item.text || !attachment) ? (
                    fold.long ? (
                        <>
                            <Text style={[styles.messageText, textStyle, attachment ? { marginTop: 6 } : null]} numberOfLines={fold.open ? undefined : CHAT_FOLD_LINES}>
                                {renderTextWithLinks(item.text, isMe ? styles.linkMe : styles.linkOther, onPressUrl, onLongPress)}
                            </Text>
                            <View style={styles.foldRow}>
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityHint={fold.open ? t('Show less') : t('Show the whole message')}
                                    accessibilityState={{ expanded: fold.open }}
                                    onPress={fold.toggle}
                                    onLongPress={onLongPress}
                                    style={styles.foldButton}
                                >
                                    <Text style={[styles.foldText, isMe ? styles.foldTextMe : styles.foldTextOther]}>
                                        {fold.open ? t('less', undefined, 'folds a long message again') : t('…more', undefined, 'shows the rest of a long message')}
                                    </Text>
                                </Pressable>
                                <Text style={[styles.messageTime, timeStyle, styles.foldTime]}>
                                    {timeWords}
                                    {mark ? <ChatMark state={mark} /> : null}
                                </Text>
                            </View>
                        </>
                    ) : (
                        <Text style={[styles.messageText, textStyle, attachment ? { marginTop: 6 } : null]} {...fold.measure}>
                            {renderTextWithLinks(item.text, isMe ? styles.linkMe : styles.linkOther, onPressUrl, onLongPress)}
                            {'  '}
                            <Text style={[styles.messageTime, timeStyle]}>
                                {timeWords}
                            </Text>
                            {mark ? <ChatMark state={mark} /> : null}
                        </Text>
                    )
                ) : null}

                {!removed && footer}

                {total > 0 && (
                    <View style={[
                        styles.reactionBadgeContainer,
                        isMe ? styles.reactionBadgeMe : styles.reactionBadgeOther,
                        total === 1 ? { width: 28, paddingHorizontal: 0, justifyContent: 'center' } : {},
                    ]}>
                        <Text
                            accessibilityLabel={reactionWords!}
                            style={[
                                styles.reactionBadgeText,
                                total === 1 ? { fontSize: 14, lineHeight: 14, marginTop: 1.5, marginLeft: 3.5 } : { marginTop: -1 },
                            ]}
                        >
                            {emojis.join(' ')} {total > 1 ? total : ''}
                        </Text>
                    </View>
                )}
                {highlighted && <View testID="bubble-highlight" pointerEvents="none" style={styles.messageHighlight} />}
            </BubbleHold.Provider>
        </Pressable>
    );
}

/**
 * Two or more removed lines in a row, as one line ("11 messages removed by a convenor"): a removed line's own look, in
 * the middle, because the run may hold anyone's lines and names nobody. Nothing to tap, like a single removed line.
 */
export function ChatRemovedRunLine({ run, styles }: { run: ChatRemovedRun; styles: ChatStyles }) {
    return (
        <View accessibilityRole="text" style={[styles.messageBubble, styles.messageOther, { alignSelf: 'center' }]}>
            <Text style={[styles.messageText, styles.messageTimeOther, styles.messageRemoved]}>
                {removedRunLineText(run)}
                {'  '}
                <Text style={[styles.messageTime, styles.messageTimeOther]}>{run.timestamp}</Text>
            </Text>
        </View>
    );
}

/** The WhatsApp-style day pill between two calendar days. */
export function ChatDaySeparator({ label, styles }: { label: string; styles: ChatStyles }) {
    return (
        <View style={styles.daySeparatorRow}>
            <View style={styles.daySeparatorPill}>
                <Text style={styles.daySeparatorText}>{label}</Text>
            </View>
        </View>
    );
}
