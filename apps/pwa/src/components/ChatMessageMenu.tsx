/**
 * A chat message and its menu, in every kind of chat on the web (slice CH8, DESIGN-chat-whatsapp-2612-fable.md §5.3; the
 * phone's components/chat/ChatMessageMenu.tsx, in the same order and words). Nothing to press shows on a message until its
 * menu is open: a hold or a tap opens it on a touch screen, a right-click or the arrow with a mouse (lib/message-press.ts).
 * The arrow is a real button, drawn while the mouse is over the message or the keyboard is on it (index.css .bp-line-arrow).
 *
 * The menu is ChatMenu.tsx's box: a sheet on a phone-width screen, a small menu by the message from 768 px. On top a line
 * quoting the message, then the seven reactions across the width, then Reply, Copy, Edit, Delete, Remove, Report. The rows
 * are exactly those in `actions`, core's answer for the chat: this adds none. The one thing drawn that is not an action is a
 * greyed Edit with its reason, once the 15 minutes have passed.
 *
 * Closed, the keys are on the arrow again and the thread stays where it was (dialog-focus.ts).
 */
import { useEffect, useId, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { OUTSIDE_REACTIONS, hasAnyAction, t, type MessageActions } from '@beanpool/core';
import { useOverChat } from '../lib/chat-back';
import { copyChatText } from '../lib/copy-chat-text';
import { clickPoint, useMessagePress, type PressPoint } from '../lib/message-press';
import { ChatMenuBox, type ChatMenuItem } from './ChatMenu';

/** How long "Copied" shows on its row before the menu goes: the phone's. */
export const COPIED_CLOSE_MS = 700;

export interface MessageMenu {
    actions: MessageActions;
    /** Who said it and what, for the line on top. */
    author?: string | null;
    words: string;
    /** What Copy puts on the clipboard. */
    copy?: string | null;
    /** The member's own reaction. */
    reaction?: string | null;
    onReact?: (emoji: string) => void;
    /** Reply and Edit put the cursor in the message box themselves. */
    onReply?: () => void;
    onEdit?: () => void;
    /** Delete and Remove ask first; Report opens its own reason step. */
    onDelete?: () => void;
    onRemove?: () => void;
    onReport?: () => void;
}

export function ChatMessage({ menu, after, className = '', style, testId, children }: {
    menu: MessageMenu;
    /** Under the bubble, and the click that opens the menu from there: the reactions' badge. The menu opens by it. */
    after?: (open: (e: MouseEvent) => void) => ReactNode;
    className?: string;
    style?: CSSProperties;
    testId?: string;
    children: ReactNode;
}): ReactNode {
    const arrow = useRef<HTMLButtonElement>(null);
    const said = useId();
    const [open, setOpen] = useState<{ at: PressPoint | null } | null>(null);
    const any = hasAnyAction(menu.actions);
    // A line deleted under its open menu has nothing left to offer: the menu goes with it.
    const shown = any && open !== null;
    const close = () => setOpen(null);
    const openAt = (at: PressPoint | null) => {
        if (!any || open) return;
        // The keys leave the message box, whose keyboard would sit over the sheet, and come back here when the menu closes.
        arrow.current?.focus({ preventScroll: true });
        setOpen({ at });
    };
    useOverChat(shown, close);
    const press = useMessagePress(openAt);
    return (
        <>
            <div {...(any ? press : {})} className={`relative min-w-0 max-w-full ${any ? 'bp-line' : ''}`}>
                <div id={said} data-testid={testId} className={className} style={{ ...style, ...(shown ? { outline: '2px solid var(--bp-accent-fill)', outlineOffset: '1px' } : {}) }}>
                    {children}
                </div>
                {any && (
                    <button
                        ref={arrow}
                        type="button"
                        data-message-arrow
                        data-testid="message-menu-toggle"
                        onClick={() => openAt(null)}
                        aria-label={t('Message menu')}
                        aria-describedby={said}
                        aria-haspopup="dialog"
                        aria-expanded={shown}
                        className="bp-line-arrow"
                    >
                        <svg aria-hidden="true" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 4l4 4 4-4" /></svg>
                    </button>
                )}
            </div>
            {after?.((e) => openAt(clickPoint(e)))}
            {shown && <OpenMenu menu={menu} anchor={arrow} at={open.at} onClose={close} />}
        </>
    );
}

function OpenMenu({ menu, anchor, at, onClose }: { menu: MessageMenu; anchor: React.RefObject<HTMLButtonElement | null>; at: PressPoint | null; onClose: () => void }): ReactNode {
    const { actions: can } = menu;
    const [copied, setCopied] = useState<'copied' | 'failed' | null>(null);
    const latest = useRef(onClose);
    latest.current = onClose;
    useEffect(() => {
        if (copied !== 'copied') return;
        const timer = setTimeout(() => latest.current(), COPIED_CLOSE_MS);
        return () => clearTimeout(timer);
    }, [copied]);
    const answer = copied === 'copied' ? t('Copied') : copied === 'failed' ? t('Could not copy') : '';

    const rows: Array<ChatMenuItem | false | undefined> = [
        can.reply && { testId: 'message-menu-reply', label: t('Reply'), onPress: menu.onReply, movesFocus: true },
        can.copy && !!menu.copy && {
            testId: 'message-menu-copy', label: answer || t('Copy', undefined, 'button: copy a message'), stays: true,
            onPress: () => { void copyChatText(menu.copy!).then((ok) => setCopied(ok ? 'copied' : 'failed')); },
        },
        can.edit && { testId: 'message-menu-edit', label: t('Edit', undefined, 'button: edit a message'), onPress: menu.onEdit, movesFocus: true },
        !can.edit && can.editClosed && {
            testId: 'message-menu-edit-closed', label: t('Edit', undefined, 'button: edit a message'), why: t('You can edit a message for 15 minutes after sending it.'),
        },
        can.delete && { testId: 'message-menu-delete', label: t('Delete'), danger: true, onPress: menu.onDelete },
        can.remove && { testId: 'message-menu-remove', label: t('Remove'), danger: true, onPress: menu.onRemove },
        can.report && { testId: 'message-menu-report', label: t('Report', undefined, 'button: report a message'), danger: true, onPress: menu.onReport },
    ];
    return (
        <ChatMenuBox
            anchor={anchor}
            rows={rows.filter((r): r is ChatMenuItem => !!r)}
            onClose={onClose}
            message={{
                quote: menu.author ? `${menu.author}: ${menu.words}` : menu.words,
                at,
                reactions: (
                    <>
                        {can.react && (
                            // Seven across the whole width: 45 px each on a 320 px screen.
                            <div data-testid="message-menu-reactions" className="flex -mx-4 border-y border-nature-100 dark:border-nature-800 md:-mx-2">
                                {OUTSIDE_REACTIONS.map((emoji) => (
                                    <button
                                        key={emoji}
                                        type="button"
                                        onClick={() => { anchor.current?.focus({ preventScroll: true }); onClose(); menu.onReact?.(emoji); }}
                                        aria-label={t('React with {emoji}', { emoji })}
                                        aria-pressed={menu.reaction === emoji}
                                        className={`flex-1 min-w-0 min-h-[48px] p-0 flex items-center justify-center text-2xl leading-none cursor-pointer rounded-xl border-2 border-solid focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 ${menu.reaction === emoji ? 'bg-nature-100 dark:bg-nature-800 border-bp-accent-fill' : 'bg-transparent border-transparent hover:bg-nature-100 dark:hover:bg-nature-800'}`}
                                    >
                                        {emoji}
                                    </button>
                                ))}
                            </div>
                        )}
                        <span role="status" className="sr-only">{answer}</span>
                    </>
                ),
            }}
        />
    );
}
