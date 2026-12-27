/**
 * EventChat — the chat every event carries (docs/events-on-the-map.md §2.1, §3 "Chat entry", slice 4).
 *
 * The host and everyone marked Going; the node can read it, and the footer says so in one line rather than
 * pretending otherwise. The host's note for people going is pinned at the top as a card the list scrolls
 * under — it is never a message, so editing the note never leaves a stale copy behind. The host may remove a
 * message, as a keeper may in an enterprise thread. When the event ends or is cancelled the composer goes and
 * the banner says which.
 *
 * Built for 320px at 130% text: the header truncates, every button is at least 48px and nothing wraps under
 * the composer.
 */

import { useCallback, useEffect, useRef, useState, Fragment } from 'react';
import { formatDate, messageActions, t, type ChatViewer } from '@beanpool/core';
import { chatLineWords } from '../lib/chat-line-words';
import {
    getEventChat, postEventChatMessage, removeEventChatMessage,
    type EventThreadMessage, type EventThreadView,
} from '../lib/api';
import { MemberAvatar } from './MemberAvatar';
import { FoldedChatText } from './FoldedChatText';
import { CopyMessageButton } from './CopyMessageButton';
import { copyableChatText } from '../lib/copy-chat-text';
import { imageFromTransfer, dragCarriesFile, NODE_READABLE_NO_PHOTOS_TEXT } from '../lib/chat-image-transfer';
import type { BeanPoolIdentity } from '../lib/identity';
import { sendRouteOf, GROUP_HOLD_EVENT_TEXT, GROUP_HOLD_UNREAD_TEXT } from '../lib/group-hold';
import { blankedWithAccount } from '../lib/chat-tombstone';
import { eventChatWaitingText, eventChatSystemText, isWaitingForHost } from '../lib/events';
import { useGrowingComposer } from '../lib/use-growing-composer';
import { draftKey, draftSent, useKeptDraft } from '../lib/chat-drafts';
import { chatDayStarts } from '../lib/chat-days';
import { ChatDayPill, ChatLineTime } from './ChatLineTimes';

/**
 * Messages are stored base64 `plaintext-v1`: node-readable by design, not end-to-end encrypted. A removed one is the
 * host's removal, or its author's own delete when they deleted their account (lib/chat-tombstone.ts: its
 * ACCOUNT_DELETED_TEXT, here in the reader's language). Called where the line is drawn.
 */
export function decodeEventChatText(ciphertext: string, type: string, metadata?: string): string {
    if (type === 'removed') return blankedWithAccount(metadata) ? t('This message was deleted') : t('removed by the host');
    try {
        const binString = atob(ciphertext);
        const bytes = Uint8Array.from(binString, (m) => m.charCodeAt(0));
        return new TextDecoder().decode(bytes);
    } catch {
        return ciphertext;
    }
}

export const EVENT_CHAT_MESSAGE_MAX = 2000;

/** "9:00", in the reader's language: the day is the pill above (slice CH3, as the phone's event chat). */
function formatTime(iso: string): string {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : formatDate(d, 'time');
}

interface Props {
    /** The event's post id — which is also the conversation's id. */
    postId: string;
    identity: BeanPoolIdentity | null;
    onBack?: () => void;
    /**
     * Opens the event's own page. The chat is often the only way back to an event that has left the feed —
     * after it ends, or after the host cancels it — so the header always carries the way to it.
     */
    onOpenEvent?: () => void;
    /** The node took a line of the member's: the chat list puts this chat at the top at once (lib/chat-list-order.ts). */
    onSent?: () => void;
    /** Poll interval while the chat is open; 0 turns it off (tests). */
    refreshMs?: number;
}

export function EventChat({ postId, identity, onBack, onOpenEvent, onSent, refreshMs = 12000 }: Props) {
    const [view, setView] = useState<EventThreadView | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [draft, setDraft] = useState('');
    const [posting, setPosting] = useState(false);
    const [postError, setPostError] = useState<string | null>(null);
    const [removingId, setRemovingId] = useState<string | null>(null);
    // An event chat carries no photos: the node refuses them. A paste or a drop
    // says so in one line here rather than failing silently or in an alert().
    const [imageNotice, setImageNotice] = useState<string | null>(null);
    const bottomRef = useRef<HTMLDivElement | null>(null);
    // The box grows with the draft up to five lines, then scrolls (lib/use-growing-composer.ts).
    const draftRef = useRef<HTMLTextAreaElement | null>(null);
    useGrowingComposer(draftRef);
    // Words left unsent here wait in the box while the page is open (lib/chat-drafts.ts): Back, or Chat in the menu, keeps them.
    const boxKey = draftKey(identity?.publicKey, 'event', postId);
    useKeptDraft(boxKey, draft, setDraft);

    const load = useCallback(async () => {
        try {
            const res = await getEventChat(postId);
            setView(res);
            setLoadError(null);
        } catch (e: any) {
            // Going, and the host hasn't let them in: said as that, never as "only the host and people going".
            setLoadError(isWaitingForHost(e) ? eventChatWaitingText() : (e?.message || t('Could not open this event chat.')));
        }
    }, [postId]);

    useEffect(() => { load(); }, [load]);

    // Moving to another event's chat drops the line the last one left behind.
    useEffect(() => { setImageNotice(null); }, [postId]);

    // Paused while the tab is hidden, as every other poller in this app is (MessagesPage, SyncStatus,
    // RecoveryAlertBanner). An event chat left open in a background tab used to keep pulling a page of
    // messages every twelve seconds for as long as the browser stayed open; most of our members pay for
    // that data. Coming back loads once, straight away, rather than waiting out an interval.
    useEffect(() => {
        if (!refreshMs) return;
        let timer: ReturnType<typeof setInterval> | null = null;

        /** `immediate` is false only at mount, where the effect above has already done the first read. */
        const startPolling = (immediate: boolean) => {
            if (!timer) {
                if (immediate) load();
                timer = setInterval(load, refreshMs);
            }
        };

        const stopPolling = () => {
            if (timer) {
                clearInterval(timer);
                timer = null;
            }
        };

        const handleVisibilityChange = () => {
            if (document.hidden) stopPolling();
            else startPolling(true);
        };

        if (!document.hidden) startPolling(false);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => {
            stopPolling();
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [load, refreshMs]);

    useEffect(() => {
        // jsdom has no layout, so scrollIntoView is not always there to call.
        bottomRef.current?.scrollIntoView?.({ block: 'end' });
    }, [view?.messages.length]);

    // The one way a message goes: the Send button and the Enter key share it,
    // so they share its guard against an empty draft and a send already in flight.
    const submitDraft = async () => {
        const text = draft.trim();
        if (!text || posting) return;
        // This chat's key, taken now: the member may have left it when the answer lands (lib/chat-drafts.ts draftSent).
        const sentFrom = boxKey;
        setPosting(true);
        setPostError(null);
        try {
            // This screen sends readable: never for a group held locked here, nor while the record of those can't be read
            // (lib/group-hold.ts; review of #1816, findings 2 and 3).
            const route = identity ? await sendRouteOf(identity.publicKey, postId) : 'refuse';
            if (route !== 'as-typed') {
                setPostError(route === 'group' ? GROUP_HOLD_EVENT_TEXT : GROUP_HOLD_UNREAD_TEXT);
                return;
            }
            await postEventChatMessage(postId, text);
            // The line went: this chat goes to the top of the list (onSent, the closure taken at Send, so it lifts this chat
            // even if the member has moved on), and its words are not this chat's draft any more, wherever the member is now;
            // a box showing another chat is left be.
            onSent?.();
            draftSent(sentFrom, text);
            setImageNotice(null);
            await load();
        } catch (err: any) {
            setPostError(err?.message || t('Could not send that message.'));
        } finally {
            setPosting(false);
        }
    };

    const send = async (e: React.FormEvent) => {
        e.preventDefault();
        await submitDraft();
    };

    const remove = async (m: EventThreadMessage) => {
        if (removingId) return;
        if (!window.confirm(t('Remove this message from the event chat?'))) return;
        setRemovingId(m.id);
        setPostError(null);
        try {
            await removeEventChatMessage(postId, m.id);
            await load();
        } catch (err: any) {
            setPostError(err?.message || t('Could not remove that message.'));
        } finally {
            setRemovingId(null);
        }
    };

    if (loadError && !view) {
        return (
            <div data-testid="event-chat" className="h-full w-full flex flex-col">
                <ChatHeader title={t('Event chat')} onBack={onBack} onOpenEvent={onOpenEvent} />
                <p role="alert" data-testid="event-chat-error" className="m-4 text-sm text-nature-700 dark:text-nature-300">
                    {loadError}
                </p>
            </div>
        );
    }

    if (!view) {
        return (
            <div data-testid="event-chat" className="h-full w-full flex flex-col">
                <ChatHeader title={t('Event chat')} onBack={onBack} onOpenEvent={onOpenEvent} />
                <p className="m-4 text-sm text-nature-500 dark:text-nature-400">{t('Opening the chat…')}</p>
            </div>
        );
    }

    const canPost = view.canPost && !!identity;
    // Who this member is here, for core's rule on what a message offers (the phone's EventChatView says the same).
    const viewer: ChatViewer = { kind: 'event', myPubkey: identity?.publicKey ?? null, canPost, isModerator: view.isHost };
    const dayStarts = chatDayStarts(view.messages.map(m => ({ id: m.id, at: m.timestamp })));
    // One list for each day, its pill above it: the lists hold messages only.
    const days: { key: string; label?: string; messages: EventThreadMessage[] }[] = [];
    for (const m of view.messages) {
        const label = dayStarts.get(m.id);
        if (label !== undefined || days.length === 0) days.push({ key: m.id, label, messages: [] });
        days[days.length - 1].messages.push(m);
    }

    return (
        <div data-testid="event-chat" className="h-full max-w-4xl mx-auto w-full flex flex-col min-w-0">
            <ChatHeader title={view.title} onBack={onBack} onOpenEvent={onOpenEvent} />

            {view.privateNote && (
                <div
                    data-testid="event-chat-pinned-note"
                    className="flex-shrink-0 mx-3 mt-3 p-3 rounded-xl bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-800"
                >
                    <p className="m-0 mb-1 text-xs font-black uppercase tracking-wide text-violet-800 dark:text-violet-300">
                        <span aria-hidden="true">📌</span> {t('Note for people who are going')}
                    </p>
                    <p dir="auto" className="m-0 text-sm text-nature-900 dark:text-nature-100 whitespace-pre-wrap break-words">
                        {view.privateNote}
                    </p>
                </div>
            )}

            {view.readOnly && (
                <p
                    data-testid="event-chat-readonly"
                    className="flex-shrink-0 m-3 p-3 rounded-xl bg-nature-100 dark:bg-nature-800/60 text-sm italic text-nature-700 dark:text-nature-300 text-center"
                >
                    {view.readOnlyReason}
                </p>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2">
                {view.messages.length === 0 ? (
                    <p className="m-0 py-4 text-sm italic text-nature-500 dark:text-nature-400">
                        {view.readOnly ? t('Nothing was said here.') : t('No messages yet. Say hello.')}
                    </p>
                ) : (
                    days.map(day => <Fragment key={day.key}>
                    {day.label && <div className="flex justify-center"><ChatDayPill label={day.label} /></div>}
                    <ul className="m-0 p-0 list-none divide-y divide-nature-100 dark:divide-nature-800">
                        {day.messages.map(m => {
                            // The node's own line (the host opened the chat to everyone going): small, grey and centred, as
                            // the phone draws it, with no author and nothing to remove.
                            if (m.type === 'system' || m.authorPubkey === 'SYSTEM') {
                                return (
                                    <li key={m.id} data-testid="event-chat-system-line" className="py-2 text-center text-xs text-nature-500 dark:text-nature-400 break-words">
                                        {eventChatSystemText(m.systemType, m.ciphertext)}
                                        <ChatLineTime at={m.timestamp} inside />
                                    </li>
                                );
                            }
                            const isRemoved = m.type === 'removed';
                            const author = m.authorCallsign || m.authorPubkey?.slice(0, 8) || t('Member');
                            // The words as drawn; nothing to copy on a removed line.
                            const copyWords = copyableChatText(decodeEventChatText(m.ciphertext, m.type, m.metadata), { removed: isRemoved });
                            const actions = messageActions({
                                senderId: m.authorPubkey, text: copyWords, type: m.type, systemType: m.systemType, metadata: m.metadata, rawTimestamp: m.timestamp,
                            }, viewer);
                            return (
                                <li key={m.id} className="py-3 flex items-start gap-2 min-w-0">
                                    <MemberAvatar avatarUrl={m.authorAvatar} pubkey={m.authorPubkey} callsign={author} size={32} alt="" className="flex-shrink-0 bg-nature-100 dark:bg-nature-800" />
                                    <div className="flex-1 min-w-0">
                                        <div className="flex flex-wrap items-baseline gap-x-2 min-w-0">
                                            <span className="flex-1 min-w-[5rem] truncate text-sm font-bold text-nature-900 dark:text-white">{author}</span>
                                            <span data-testid="event-chat-time" className="flex-shrink-0 text-[11px] text-nature-700 dark:text-nature-400">{formatTime(m.timestamp)}</span>
                                        </div>
                                        <p dir="auto" className={`m-0 mt-1 text-sm leading-relaxed whitespace-pre-wrap break-words select-text ${isRemoved ? 'italic text-nature-400 dark:text-nature-400' : 'text-nature-800 dark:text-nature-200'}`}>
                                            <FoldedChatText text={decodeEventChatText(m.ciphertext, m.type, m.metadata)} enabled={!isRemoved} display="block" links={copyWords !== null} />
                                        </p>
                                        {(actions.copy || actions.remove) && (
                                            <div className="flex flex-wrap items-center -ml-2">
                                                {actions.copy && copyWords !== null && (
                                                    <CopyMessageButton
                                                        text={copyWords}
                                                        className="mt-1 min-h-[48px] px-2 bg-transparent border-0 text-xs font-bold text-nature-700 dark:text-nature-300 cursor-pointer"
                                                    />
                                                )}
                                                {actions.remove && (
                                                    <button
                                                        type="button"
                                                        onClick={() => remove(m)}
                                                        disabled={removingId === m.id}
                                                        aria-label={t('Remove message from {name}', { name: author })}
                                                        className="mt-1 min-h-[48px] px-2 bg-transparent border-0 text-xs font-bold text-rose-600 dark:text-rose-400 cursor-pointer disabled:opacity-50"
                                                    >
                                                        {removingId === m.id ? t('Removing…') : t('Remove')}
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                    </Fragment>)
                )}
                <div ref={bottomRef} />
            </div>

            {postError && (
                <p role="alert" className="flex-shrink-0 m-0 px-3 pb-1 text-xs text-red-600 dark:text-red-400">{chatLineWords(postError)}</p>
            )}

            {imageNotice && (
                <div
                    role="status"
                    data-testid="event-chat-image-notice"
                    className="flex-shrink-0 flex items-center gap-2 px-3 pb-1 min-w-0"
                >
                    <span className="flex-1 min-w-0 text-xs text-nature-600 dark:text-nature-300 break-words">
                        {chatLineWords(imageNotice)}
                    </span>
                    <button
                        type="button"
                        onClick={() => setImageNotice(null)}
                        aria-label={t('Dismiss')}
                        className="flex-shrink-0 min-h-[48px] px-3 -mr-1 bg-transparent border-0 text-sm text-nature-500 dark:text-nature-400 cursor-pointer"
                    >
                        ✕
                    </button>
                </div>
            )}

            {canPost && (
                <form
                    onSubmit={send}
                    className="flex-shrink-0 flex items-end gap-2 px-3 py-1 md:py-3 border-t border-nature-200 dark:border-nature-800"
                    onDragOver={e => { if (dragCarriesFile(e.dataTransfer)) e.preventDefault(); }}
                    onDrop={e => {
                        // Text dropped into the textarea is the browser's own
                        // business. A file is only here because onDragOver took
                        // it, so this drop has to be prevented whatever the file
                        // is — left to itself the browser navigates the tab to
                        // it, taking the chat and the unsent draft.
                        if (!dragCarriesFile(e.dataTransfer)) return;
                        e.preventDefault();
                        if (!imageFromTransfer(e.dataTransfer)) return;
                        // The node reads this chat by design, so it takes no photo (DESIGN-group-chat-photos-fable.md §4).
                        setImageNotice(NODE_READABLE_NO_PHOTOS_TEXT);
                    }}
                >
                    <textarea
                        ref={draftRef}
                        value={draft}
                        onChange={e => setDraft(e.target.value.slice(0, EVENT_CHAT_MESSAGE_MAX))}
                        onPaste={e => {
                            if (!imageFromTransfer(e.clipboardData)) return;
                            e.preventDefault();
                            setImageNotice(NODE_READABLE_NO_PHOTOS_TEXT);
                        }}
                        onKeyDown={e => {
                            // An input method is mid-word — Japanese, Chinese, Korean and
                            // the rest. Enter is how the person picks the characters they
                            // are composing, so it is never a send.
                            if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                            // Enter sends; Shift+Enter inserts a newline.
                            if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                void submitDraft();
                            }
                        }}
                        rows={1}
                        maxLength={EVENT_CHAT_MESSAGE_MAX}
                        placeholder={t('Message everyone going…')}
                        aria-label={t('Message everyone going')}
                        className="flex-1 min-w-0 min-h-[48px] resize-none placeholder:truncate rounded-xl border border-nature-300 dark:border-nature-700 bg-white dark:bg-nature-900 px-3 py-3 text-sm text-nature-900 dark:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                    />
                    <button
                        type="submit"
                        disabled={posting || !draft.trim()}
                        className="flex-shrink-0 min-h-[48px] px-4 rounded-xl bg-violet-700 text-white font-bold text-sm disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-1"
                    >
                        {posting ? t('Sending…') : t('Send')}
                    </button>
                </form>
            )}

            <p data-testid="event-chat-notice" className="flex-shrink-0 m-0 px-3 py-1 md:pt-2 md:pb-3 text-[11px] text-nature-500 dark:text-nature-400 break-words">
                {view.notice}
            </p>
        </div>
    );
}

// Under 768 px the chat's rows sit close (py-0.5, py-1): the messages get 400 px at 320 × 569 with 1.3x text.
function ChatHeader({ title, onBack, onOpenEvent }: { title: string; onBack?: () => void; onOpenEvent?: () => void }) {
    return (
        <div className="flex-shrink-0 flex items-center gap-2 px-3 py-0.5 md:py-2 border-b border-nature-200 dark:border-nature-800 min-w-0">
            {onBack && (
                // Its own 44 x 48 target, the arrow centred in it (it was the arrow's width and 16 px: Marty, 16 Nov, "the tiny
                // back arrow"). An event chat opens only inside Chat, so Back always lands on the chat list.
                <button
                    type="button"
                    data-testid="chat-back"
                    onClick={onBack}
                    aria-label={t('Back to chats')}
                    className="flex-shrink-0 inline-flex items-center justify-center min-w-[44px] min-h-[48px] p-0 rounded-lg bg-transparent border-0 text-violet-700 dark:text-violet-300 text-base cursor-pointer"
                >
                    <span aria-hidden="true">←</span>
                </button>
            )}
            <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-base font-extrabold text-nature-950 dark:text-white">{title}</p>
                <p className="m-0 text-[11px] font-semibold text-violet-700 dark:text-violet-300">{t('Event chat')}</p>
            </div>
            {onOpenEvent && (
                <button
                    type="button"
                    data-testid="event-chat-open-event"
                    onClick={onOpenEvent}
                    className="min-w-0 max-w-[40%] min-h-[48px] px-3 rounded-xl border border-violet-300 dark:border-violet-800 bg-transparent text-sm font-bold leading-tight break-words text-violet-800 dark:text-violet-200 cursor-pointer"
                >
                    {t('View event')}
                </button>
            )}
        </div>
    );
}
