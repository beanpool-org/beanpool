/**
 * Keys and focus for Home's dialogs (components/AddCardDialog.tsx): focus into the
 * dialog's heading, Tab and Shift+Tab kept inside, Escape closes it.
 *
 * - **Only the dialog in front has the keys.** A dialog drawn over another (a card's settings over the picker) is
 *   the last `[aria-modal]` on the page: the one under it leaves Escape and Tab alone, so Escape closes only the one in
 *   front and Tab goes round its own controls (review of #1701, finding 2).
 * - **Focus on close** goes back to what opened the dialog. When that went with the same step (a menu's Settings… item,
 *   the picker's row behind its settings), to `fallback`, never to the page's `<body>`
 *   (finding 3). Nowhere while `keepFocus` is set: the page sends it on (after an add, to the new card).
 */
import { useEffect, useRef, type RefObject } from 'react';

/** Drawn at this width. `md:hidden` takes a control off the screen, and the browser gives such a control no focus. */
function drawn(el: Element): boolean {
    for (let at: Element | null = el; at; at = at.parentElement) if (getComputedStyle(at).display === 'none') return false;
    return getComputedStyle(el).visibility !== 'hidden';
}

/**
 * Every control Tab stops at inside a dialog, in order: the one rule for every focus trap in the app (dialog-focus.test.tsx
 * holds each to it). One that is disabled or not drawn is never the first or the last: focus() does nothing on it, and the
 * keys would leave the dialog for the page behind or stay stuck at its end (review of #3552).
 */
export function tabStops(box: Element): HTMLElement[] {
    return Array.from(box.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]'))
        .filter((el) => !el.matches(':disabled') && el.tabIndex >= 0 && drawn(el));
}

export interface DialogFocusOptions {
    keepFocus?: RefObject<boolean>;
    /** Where focus goes on close when the opener has gone. */
    fallback?: () => HTMLElement | null | undefined;
    /** Where focus goes on open (defaults to the dialog's h2). */
    initialFocus?: () => HTMLElement | null | undefined;
}

export function useDialogFocus(dialog: RefObject<HTMLDivElement | null>, onClose: () => void, opts: DialogFocusOptions = {}) {
    const opener = useRef<Element | null>(typeof document !== 'undefined' ? document.activeElement : null);
    const closeRef = useRef(onClose);
    closeRef.current = onClose;
    const fallbackRef = useRef(opts.fallback);
    fallbackRef.current = opts.fallback;
    const initialFocusRef = useRef(opts.initialFocus);
    initialFocusRef.current = opts.initialFocus;
    const keepFocus = opts.keepFocus;
    useEffect(() => {
        const back = opener.current as HTMLElement | null;
        if (initialFocusRef.current) {
            initialFocusRef.current()?.focus();
        } else {
            dialog.current?.querySelector<HTMLElement>('h2')?.focus();
        }
        const onKeyDown = (e: KeyboardEvent) => {
            const box = dialog.current;
            // Not drawn (the picker while its card's settings are open in its place), or another dialog is in front.
            if (!box) return;
            const modals = document.querySelectorAll('[aria-modal="true"]');
            if (modals[modals.length - 1] !== box) return;
            if (e.key === 'Escape') {
                e.preventDefault();
                closeRef.current();
                return;
            }
            if (e.key !== 'Tab') return;
            const items = tabStops(box);
            if (!items.length) return;
            const first = items[0];
            const last = items[items.length - 1];
            const active = document.activeElement;
            // Outside, or on something inside that isn't a Tab stop (the heading or the box focused on open, tabIndex -1):
            // the browser's own Shift+Tab would leave the dialog from there. A select or textarea is a Tab stop: left alone.
            if (!box.contains(active) || (active as HTMLElement).tabIndex < 0) {
                e.preventDefault();
                (e.shiftKey ? last : first).focus();
            } else if (e.shiftKey && active === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && active === last) {
                e.preventDefault();
                first.focus();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            if (keepFocus?.current) return;
            // What opened it is where it was, so the page behind stays where it was too: a message's menu opens from words whose
            // arrow may be scrolled out of view above them, and focus() would scroll the chat to it.
            if (back && back !== document.body && back.isConnected) back.focus?.({ preventScroll: true });
            else fallbackRef.current?.()?.focus?.();
        };
    }, [dialog, keepFocus]);
}
