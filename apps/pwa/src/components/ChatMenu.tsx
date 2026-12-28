/**
 * The ⋮ of a chat on the web and the menu it opens, for every kind of chat (slice CH4, DESIGN-chat-whatsapp-2612-fable.md
 * §5.2; the phone's ChatMenuSheet): a bottom sheet on a phone-width screen, a small drop-down under the ⋮ from 768 px. The
 * chat hands it its rows, in the phone's order and words; nothing to offer, no ⋮.
 *
 * Opened, the keys go to its first row and stay inside (dialog-focus.ts); Escape, a press beside it and the browser's Back
 * (lib/chat-back.ts) close it without leaving the chat. The ⋮ has the keys again before a row acts, so whatever the row
 * opens (Report, Block, Leave) gives them back to the ⋮ too.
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
    /** What the row does, the menu closed with it. */
    onPress?: () => void;
    /** Or what it shows in the menu's place: how long to mute for, the key code. */
    view?: { title: string; body: (close: () => void) => ReactNode };
}

type MenuRows = ReadonlyArray<ChatMenuItem | false | null | undefined | ''>;

const ROW = 'w-full text-left min-h-[48px] py-2.5 px-3 rounded-xl text-sm font-semibold break-words hover:bg-nature-100 dark:hover:bg-nature-800 border-none bg-transparent cursor-pointer transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500';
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
                        <button key={c.key} type="button" onClick={() => { close(); onPick(c.key); }} className={`${ROW} ${PLAIN}`}>{t(c.label)}</button>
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

function ChatMenuBox({ anchor, rows, onClose }: { anchor: RefObject<HTMLButtonElement | null>; rows: ChatMenuItem[]; onClose: () => void }): ReactNode {
    useCoversScreen();
    const box = useRef<HTMLDivElement>(null);
    const [picked, setPicked] = useState<string | null>(null);
    const view = rows.find((r) => r.testId === picked)?.view ?? null;
    // Safari gives a pressed button no focus: the ⋮ is then named as where the keys go back to.
    useDialogFocus(box, onClose, {
        initialFocus: () => box.current?.querySelector<HTMLElement>('[data-chat-menu-row]'),
        fallback: () => anchor.current,
    });
    // The row pressed goes with the step: the keys move to the new heading, never to the page behind.
    useEffect(() => { if (view) box.current?.querySelector<HTMLElement>('h2')?.focus(); }, [!!view]);

    // Where the drop-down hangs: under the ⋮, its right edge on the ⋮'s. The sheet on a phone-width screen reads neither.
    const [at, setAt] = useState<CSSProperties>();
    useLayoutEffect(() => {
        const place = () => {
            const r = anchor.current?.getBoundingClientRect();
            if (r) setAt({ '--chat-menu-top': `${r.bottom + 4}px`, '--chat-menu-right': `${Math.max(8, document.documentElement.clientWidth - r.right)}px` } as CSSProperties);
        };
        place();
        window.addEventListener('resize', place);
        return () => window.removeEventListener('resize', place);
    }, [anchor]);

    const press = (row: ChatMenuItem) => {
        if (row.view) { setPicked(row.testId); return; }
        anchor.current?.focus();
        onClose();
        row.onPress?.();
    };

    return createPortal(
        <div className="fixed inset-0 z-[130] bg-black/60 md:bg-transparent animate-in fade-in duration-200 motion-reduce:animate-none" onClick={onClose}>
            <div
                ref={box}
                role="dialog"
                aria-modal="true"
                aria-labelledby="chat-menu-title"
                data-testid="chat-menu"
                tabIndex={-1}
                onClick={(e) => e.stopPropagation()}
                style={at}
                className={`fixed inset-x-0 bottom-0 max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-t-2xl px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 shadow-xl outline-none md:left-auto md:bottom-auto md:top-[var(--chat-menu-top)] md:right-[var(--chat-menu-right)] md:max-h-[calc(100dvh-var(--chat-menu-top)-1rem)] md:rounded-2xl md:p-2 ${view ? 'md:w-80' : 'md:w-72'}`}
            >
                {/* A drop-down needs no title or ✕ on it; what a row shows in its place has both. */}
                <div className={`flex items-center justify-between gap-2 pb-2 border-b border-nature-100 dark:border-nature-800 ${view ? 'md:pl-3' : 'md:p-0 md:border-0'}`}>
                    <h2 id="chat-menu-title" tabIndex={-1} className={`text-base font-bold text-nature-950 dark:text-white outline-none m-0 min-w-0 break-words ${view ? '' : 'md:sr-only'}`}>
                        {view ? view.title : t('Chat menu')}
                    </h2>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label={t('Close menu')}
                        className={`shrink-0 min-w-[44px] min-h-[44px] flex items-center justify-center p-1 rounded-xl text-text-muted hover:text-nature-700 dark:hover:text-white border-none bg-transparent cursor-pointer text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${view ? '' : 'md:hidden'}`}
                    >
                        ✕
                    </button>
                </div>
                {view ? <div className="md:px-3 md:pb-2">{view.body(onClose)}</div> : (
                    <div className="flex flex-col gap-1 pt-1 md:pt-0">
                        {rows.map((row) => (
                            <button key={row.testId} type="button" data-chat-menu-row data-testid={row.testId} disabled={row.disabled} onClick={() => press(row)}
                                className={`${ROW} ${row.danger ? 'text-bp-ink-danger' : PLAIN}`}>
                                {row.label}
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>,
        document.body,
    );
}
