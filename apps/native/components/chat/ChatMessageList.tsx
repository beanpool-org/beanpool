/**
 * The message list every chat uses: inverted, so the newest message is on screen from the first frame and
 * stays above the composer when the keyboard opens.
 *
 * The group and event chats used a top-down list that only scrolled on content-size change — which is why
 * "new message in group is hidden behind kb" and "when you click send it doesn't follow the message down"
 * (Damo, 2026-09-23). Inverting it is the fix, and the reasons the DM screen gives for inverting (no jerky
 * ride to the bottom on open, no scrollToEnd after every render batch) apply just as much there.
 *
 * Also here, because every chat needs them and only the DM screen had them:
 *  - day separators between calendar days (built by utils/chat-actions.buildChatListItems);
 *  - following the keyboard frame by frame as it opens, and keeping the thread's place as it goes;
 *  - growing the history window when the oldest loaded message comes into view (onEndReached).
 *
 * onEndReached is wired by the DM screen only. A DM reads its messages out of this phone's own database, so it
 * grows one window; a group, enterprise or event chat reads the node, and all three of those routes cap `limit`
 * at 100 and page with `offset` — so past 100 messages the DM's grow-the-window move stalls and those chats
 * need offset paging (fetch the older page, merge it under the live poll's window, know when history ends).
 * That design is not decided yet, so they still open on their most recent page and stop there, as they did
 * before this component existed.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Platform, type GestureResponderEvent, type NativeSyntheticEvent, type NativeScrollEvent } from 'react-native';
import { useKeyboardHandler } from 'react-native-keyboard-controller';
import { scheduleOnRN } from 'react-native-worklets';
import { isAtBottom, isDaySeparator, isRemovedRun, type ChatListItem } from '../../utils/chat-actions';
import { ChatDaySeparator, ChatRemovedRunLine } from './ChatBubble';
import { ChatFoldProvider } from './ChatFold';
import type { ChatStyles } from './styles';

/** The list is inverted, so "the bottom" is offset 0. */
export function scrollChatToBottom(listRef: React.RefObject<FlatList<any> | null>, animated: boolean) {
    listRef.current?.scrollToOffset({ offset: 0, animated });
}

/** The thread's place while a line's menu opens and closes: made by useMessageMenu, given to the list by every chat screen. */
export interface KeepPlace {
    /** Up while the thread must not follow the keyboard to the newest line. */
    current: boolean;
    /** The list's own: said just before the menu closes the keyboard, maybe with the finger that held the line still down. */
    keyboardCloses?: () => void;
}

interface Props {
    listRef: React.RefObject<FlatList<any> | null>;
    /** Already reversed and interleaved with day pills — see buildChatListItems. */
    items: ChatListItem[];
    styles: ChatStyles;
    renderMessage: (item: any) => React.ReactElement | null;
    /** Up while a line's menu closes the keyboard, and while Reply or Edit brings it back (useMessageMenu): neither move may take the thread off that line. */
    keepPlaceRef?: KeepPlace;
    /**
     * Up while a window with a text box of its own lies over the chat (a report, a rating, a group's page). The library tells
     * the chat of that keyboard too (Android forwards a Modal's to the main window; an iPhone's notices are the whole app's),
     * and it is not the chat's: the thread stays where the member left it.
     */
    covered?: boolean;
    onAtBottomChange?: (atBottom: boolean) => void;
    /** The oldest loaded message came into view: grow the window by a page. */
    onEndReached?: () => void;
    ListEmptyComponent?: React.ComponentType<any> | React.ReactElement | null;
    /** Inverted: the FOOTER is what renders at the visual top, above the oldest message. */
    ListFooterComponent?: React.ComponentType<any> | React.ReactElement | null;
    contentContainerStyle?: any;
}

export function ChatMessageList({
    listRef, items, styles, renderMessage, keepPlaceRef, covered, onAtBottomChange,
    onEndReached, ListEmptyComponent, ListFooterComponent, contentContainerStyle,
}: Props) {
    const scrollToBottom = useCallback((animated: boolean) => {
        if (keepPlaceRef?.current || covered) return;
        scrollChatToBottom(listRef, animated);
    }, [listRef, keepPlaceRef, covered]);

    // Only a keyboard that comes up takes the thread to the newest line. One that goes leaves it where it is: the list grows
    // upwards over its last line, so a member reading older messages keeps their place (walk of 28 Dec 2026). The height says
    // which way it goes, and a word that changes no height moves nothing. Android's library repeats its last one each time a
    // window over the chat closes (a line's menu, a report, a photo seen whole: ModalAttachedWatcher.kt, on dismiss). An
    // iPhone says the keyboard is coming, at the height it has already, as a member starts to type (measured, iOS 26.5).
    // The one exception is a start with the keyboard up because the cursor has moved to another box.
    const keyboardAt = useRef(0);
    const comingUp = useRef(false);
    const cursorIn = useRef<number | undefined>(undefined);
    const keyboardStarts = useCallback((to: number, box: number | undefined) => {
        // Android says a start at the same height for a moved cursor only; an iPhone's names the box it is in.
        const moved = Platform.OS === 'android' || box !== cursorIn.current;
        cursorIn.current = box;
        comingUp.current = to > keyboardAt.current || (to > 0 && to === keyboardAt.current && moved);
    }, []);
    const followKeyboard = useCallback((height: number, ended: boolean) => {
        if (height !== keyboardAt.current) comingUp.current = height > keyboardAt.current;
        keyboardAt.current = height;
        const follow = comingUp.current;
        if (ended) comingUp.current = false;
        if (follow) scrollToBottom(false);
    }, [scrollToBottom]);

    // Keep the newest messages pinned to the bottom as the keyboard slides in, following it frame by frame
    // (WhatsApp-style) instead of a single delayed jump that lands before the avoid-view padding has settled.
    useKeyboardHandler({
        onStart: (e) => {
            'worklet';
            scheduleOnRN(keyboardStarts, e.height, e.target);
        },
        onMove: (e) => {
            'worklet';
            scheduleOnRN(followKeyboard, e.height, false);
        },
        onEnd: (e) => {
            'worklet';
            scheduleOnRN(followKeyboard, e.height, true);
        },
    }, [keyboardStarts, followKeyboard]);

    // Android: the finger that holds a line is often still down as its menu closes the keyboard. The list grows under it, and
    // the scroll view takes that for a drag: the thread slid up to a keyboard's height towards the newest line. So it takes
    // no drag from then until that finger is lifted. After a tap no finger is down, and nothing changes.
    const fingerDown = useRef(false);
    const [noDrag, setNoDrag] = useState(false);
    useEffect(() => {
        if (!keepPlaceRef || Platform.OS !== 'android') return;
        keepPlaceRef.keyboardCloses = () => { if (fingerDown.current) setNoDrag(true); };
        return () => { keepPlaceRef.keyboardCloses = undefined; };
    }, [keepPlaceRef]);
    const onFinger = useCallback((e: GestureResponderEvent) => {
        fingerDown.current = e.nativeEvent.touches.length > 0;
        if (!fingerDown.current) setNoDrag(false);
    }, []);

    const renderItem = useCallback(({ item }: { item: ChatListItem }) => {
        if (isDaySeparator(item)) return <ChatDaySeparator label={item.label} styles={styles} />;
        if (isRemovedRun(item)) return <ChatRemovedRunLine run={item} styles={styles} />;
        return renderMessage(item);
    }, [renderMessage, styles]);

    const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
        onAtBottomChange?.(isAtBottom(e.nativeEvent.contentOffset.y));
    }, [onAtBottomChange]);

    return (
        <ChatFoldProvider>
            <FlatList
                ref={listRef}
                data={items}
                keyExtractor={(item: any) => item.id}
                renderItem={renderItem}
                contentContainerStyle={contentContainerStyle ?? styles.listContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                inverted
                scrollEnabled={!noDrag}
                onTouchStart={onFinger}
                onTouchEnd={onFinger}
                onTouchCancel={onFinger}
                initialNumToRender={15}
                windowSize={9}
                onScroll={onAtBottomChange ? onScroll : undefined}
                scrollEventThrottle={onAtBottomChange ? 100 : undefined}
                // Inverted list: "end" = the oldest loaded message (visual top).
                onEndReachedThreshold={0.8}
                onEndReached={onEndReached}
                ListEmptyComponent={ListEmptyComponent}
                ListFooterComponent={ListFooterComponent}
            />
        </ChatFoldProvider>
    );
}
