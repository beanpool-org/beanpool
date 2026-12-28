/**
 * The ⋮ of a chat on the web and the menu it opens, for every kind of chat (slice CH4, DESIGN-chat-whatsapp-2612-fable.md
 * §5.2; the phone's ChatMenuSheet): a bottom sheet on a phone-width screen, a small drop-down under the ⋮ from 768 px. The
 * chat hands it its rows, in the phone's order and words; nothing to offer, no ⋮.
 *
 * Opened, the keys go to its first row and stay inside (dialog-focus.ts); Escape, a press beside it and the browser's Back
 * (lib/chat-back.ts) close it without leaving the chat. The ⋮ has the keys again before a row acts, so whatever the row
 * opens (Report, Block, Leave) gives them back to the ⋮ too.
 *
 * A message's menu is the same box (ChatMessageMenu.tsx): the message's arrow is its ⋮, a line quoting the message its title.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { t } from '@beanpool/core';
import { useOverChat } from '../lib/chat-back';
import { MUTE_CHOICES, type MuteDuration } from '../lib/chat-mute';
import { useCoversScreen } from '../lib/screen-cover';
import { useDialogFocus } from './dialog-focus';

export interface ChatMenuItem {
    testId: string;
    label: string;
    /** Red: Block and Unblock. */
    danger?: boolean;
    disabled?: boolean;
    /** A row that can't be pressed now, and why, under its label. Tab still stops on it, so the reason is heard. */
    why?: string;
    /** What the row does, the menu closed with it. */
    onPress?: () => void;
    /** `onPress` hands the keys on itself (Reply and Edit: to the message box), so they don't go back to what opened the menu. */
    movesFocus?: boolean;
    /** The menu stays open, for the row to say how it went (Copy). */
    stays?: boolean;
    /** Or what it shows in the menu's place: how long to mute for, the key code. */
    view?: { title: string; body: (close: () => void) => ReactNode };
}

type MenuRows = ReadonlyArray<ChatMenuItem | false | null | undefined | ''>;

const ROW = 'w-full text-left min-h-[48px] py-2.5 px-3 rounded-xl text-sm font-semibold break-words border-none bg-transparent transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500';
/** Not on a greyed row: nothing happens there, and its muted words are under 4.5:1 on the hover's shade. */
const PRESS = 'cursor-pointer hover:bg-nature-100 dark:hover:bg-nature-800';
const PLAIN = 'text-nature-900 dark:text-white';

/** Mute notifications, which asks for how long, or Unmute: the same row in every chat this community's server mutes. */
export function muteItem(muted: boolean, onPick: (duration: MuteDuration) => void, hint?: string): ChatMenuItem {
    if (muted) return { testId: 'chat-menu-mute', label: t('Unmute'), onPress: () => onPick('off') };
    return {
        testId: 'chat-menu-mute',
        label: t('Mute notifications'),
        view: {
            title: t('Mute notifications'),
            body: (close) => (
                <div className="flex flex-col gap-1 pt-1">
                    {MUTE_CHOICES.map((c) => (
                        <button key={c.key} type="button" onClick={() => { close(); onPick(c.key); }} className={`${ROW} ${PRESS} ${PLAIN}`}>{t(c.label)}</button>
                    ))}
                    {hint && <p className="m-0 pt-2 text-xs text-text-muted text-center">{hint}</p>}
                </div>
            ),
        },
    };
}

export function ChatMenu({ testId, items, buttonRef }: {
    testId: string;
    items: MenuRows;
    /** The ⋮ itself, for a chat that gives it the keys back later: its search, closed. */
    buttonRef?: RefObject<HTMLButtonElement | null>;
}): ReactNode {
    const own = useRef<HTMLButtonElement>(null);
    const button = buttonRef ?? own;
    const [open, setOpen] = useState(false);
    const rows = items.filter((i): i is ChatMenuItem => !!i);
    const shown = open && rows.length > 0;
    const close = () => setOpen(false);
    useOverChat(shown, close);
    if (rows.length === 0) return null;
    return (
        <>
            <button
                ref={button}
                type="button"
                data-testid={testId}
                onClick={() => setOpen(true)}
                aria-label={t('Chat menu')}
                aria-haspopup="dialog"
                aria-expanded={shown}
                className="min-w-[44px] min-h-[48px] inline-flex items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                style={{ background: 'none', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', fontSize: '1.25rem', minWidth: '44px', padding: 0, flexShrink: 0 }}
            >
                <span aria-hidden="true">⋮</span>
            </button>
            {shown && <ChatMenuBox anchor={button} rows={rows} onClose={close} />}
        </>
    );
}

/** A message's menu: what its box has that the ⋮'s hasn't. */
export interface MessageMenuTop {
    /** The line quoting the message, the menu's title. */
    quote: string;
    /** Between the title and the rows: the seven reactions. */
    reactions: ReactNode;
    /** Where the message was pressed, in the window: the small menu of a wide screen opens there. Null: under the arrow. */
    at: { x: number; y: number } | null;
}

export function ChatMenuBox({ anchor, rows, onClose, message }: { anchor: RefObject<HTMLButtonElement | null>; rows: ChatMenuItem[]; onClose: () => void; message?: MessageMenuTop }): ReactNode {
    useCoversScreen();
    const box = useRef<HTMLDivElement>(null);
    const keepFocus = useRef(false);
    const [picked, setPicked] = useState<string | null>(null);
    const view = rows.find((r) => r.testId === picked)?.view ?? null;
    // Safari gives a pressed button no focus: the ⋮ is then named as where the keys go back to.
    useDialogFocus(box, onClose, {
        initialFocus: () => box.current?.querySelector<HTMLElement>('[data-chat-menu-row]'),
        fallback: () => anchor.current,
        keepFocus,
    });
    // The row pressed goes with the step: the keys move to the new heading, never to the page behind.
    useEffect(() => { if (view) box.current?.querySelector<HTMLElement>('h2')?.focus(); }, [!!view]);

    // Where the drop-down hangs: under the ⋮, its right edge on the ⋮'s. The sheet on a phone-width screen reads neither.
    const [at, setAt] = useState<CSSProperties>();
    const pressedAt = message?.at ?? null;
    const byMessage = !!message;
    useLayoutEffect(() => {
        const place = () => {
            const r = anchor.current?.getBoundingClientRect();
            const el = box.current;
            if (!r || !el) return;
            const { clientWidth: wide, clientHeight: high } = document.documentElement;
            // The chat's own column: from 768 px the side menu stands to its left, and no menu of a chat's is drawn over that.
            const column = anchor.current?.closest('main')?.getBoundingClientRect();
            const [from, to] = column?.width ? [column.left, column.right] : [0, wide];
            let top = r.bottom + 4;
            let right = wide - r.right;
            if (byMessage) {
                // By a message, which can be anywhere: under the press, or above it where there is no room under. Its arrow can be
                // scrolled out of the window, off either end; the menu never is: 16 px or more from the top and from the bottom.
                const tall = Math.min(el.scrollHeight + 2, high - 32);
                const lowest = high - tall - 16;
                const above = (pressedAt?.y ?? r.top) - tall - 4;
                top = pressedAt?.y ?? top;
                if (top > lowest && above >= 16) top = above;
                top = Math.max(16, Math.min(top, lowest));
                if (pressedAt) right = wide - pressedAt.x - el.offsetWidth;
            }
            right = Math.min(right, wide - from - el.offsetWidth - 8);
            setAt({ '--chat-menu-top': `${top}px`, '--chat-menu-right': `${Math.max(wide - to + 8, right)}px` } as CSSProperties);
        };
        place();
        window.addEventListener('resize', place);
        return () => window.removeEventListener('resize', place);
    }, [anchor, byMessage, pressedAt]);

    const press = (row: ChatMenuItem) => {
        if (row.why) return;
        if (row.view) { setPicked(row.testId); return; }
        if (row.stays) { row.onPress?.(); return; }
        if (!row.movesFocus) anchor.current?.focus({ preventScroll: true });
        onClose();
        row.onPress?.();
        // Only where the row did hand them on: with no message box to take them, they go back as ever.
        const now = document.activeElement;
        keepFocus.current = !!row.movesFocus && !!now && now !== document.body && !box.current?.contains(now);
    };

    return createPortal(
        <div className="fixed inset-0 z-[130] bg-black/60 md:bg-transparent animate-in fade-in duration-200 motion-reduce:animate-none" onClick={onClose}>
            <div
                ref={box}
                role="dialog"
                aria-modal="true"
                aria-labelledby="chat-menu-title"
                data-testid={message ? 'message-menu' : 'chat-menu'}
                tabIndex={-1}
                onClick={(e) => e.stopPropagation()}
                style={at}
                className={`fixed inset-x-0 bottom-0 max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-t-2xl px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 shadow-xl outline-none md:left-auto md:bottom-auto md:top-[var(--chat-menu-top)] md:right-[var(--chat-menu-right)] md:max-h-[calc(100dvh-var(--chat-menu-top)-1rem)] md:rounded-2xl md:p-2 ${message ? 'select-none md:w-[21rem]' : view ? 'md:w-80' : 'md:w-72'}`}
            >
                {/* A drop-down needs no title or ✕ on it; what a row shows in its place has both. */}
                <div className={`flex items-center justify-between gap-2 ${message ? 'md:px-3 md:py-2' : `pb-2 border-b border-nature-100 dark:border-nature-800 ${view ? 'md:pl-3' : 'md:p-0 md:border-0'}`}`}>
                    {message ? (
                        <h2 id="chat-menu-title" data-testid="message-menu-quote" dir="auto" tabIndex={-1} className="text-sm font-normal text-text-muted outline-none m-0 min-w-0 truncate">
                            {message.quote}
                        </h2>
                    ) : (
                        <h2 id="chat-menu-title" tabIndex={-1} className={`text-base font-bold text-nature-950 dark:text-white outline-none m-0 min-w-0 break-words ${view ? '' : 'md:sr-only'}`}>
                            {view ? view.title : t('Chat menu')}
                        </h2>
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label={t('Close menu')}
                        className={`shrink-0 min-w-[44px] min-h-[44px] flex items-center justify-center p-1 rounded-xl text-text-muted hover:text-nature-900 dark:hover:text-white border-none bg-transparent cursor-pointer text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${view ? '' : 'md:hidden'}`}
                    >
                        ✕
                    </button>
                </div>
                {message?.reactions}
                {view ? <div className="md:px-3 md:pb-2">{view.body(onClose)}</div> : (
                    <div className="flex flex-col gap-1 pt-1 md:pt-0">
                        {rows.map((row) => (
                            <button key={row.testId} type="button" data-chat-menu-row data-testid={row.testId} disabled={row.disabled} aria-disabled={row.why ? true : undefined} onClick={() => press(row)}
                                className={`${ROW} ${row.why ? 'cursor-default text-text-muted' : row.danger ? `${PRESS} text-bp-ink-danger` : `${PRESS} ${PLAIN}`}`}>
                                {row.label}{row.why && ' '}
                                {row.why && <span className="block text-xs font-normal">{row.why}</span>}
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>,
        document.body,
    );
}
