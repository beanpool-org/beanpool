import { useCallback, useEffect, useRef, useState } from 'react';
import { useSmallScreen } from '../lib/useSmallScreen';

/** What a member can tap or type in, a video among them. A feed's whole card is marked `data-whole-card`: see `controlUnder`. */
const CONTROL = 'a[href], button, input, select, textarea, summary, video, iframe, [role="button"], [role="switch"], [role="checkbox"], [role="radio"]';
/** How far apart the points looked at are: closer than any control is small. */
const STEP_PX = 14;

/**
 * Whether this control is drawn over the page the button is on: in a layer pinned to the window that the button is not in (the bell's
 * list, a sheet, a dialog, Settings). It is over the button, not under it, and nothing tells the button when it goes.
 */
function overThePage(control: Element, self: Element | null): boolean {
    for (let at: Element | null = control; at && !at.contains(self); at = at.parentElement) {
        if (getComputedStyle(at).position === 'fixed') return true;
    }
    return false;
}

/**
 * Whether something a member can tap rests under this box (design §3.4 rule 3). A feed's whole card does not count: it opens
 * wherever else it is tapped, and the Market's list is nothing but cards. Anything inside a card that does its own thing does.
 */
export function controlUnder(box: { left: number; top: number; right: number; bottom: number }, self: Element | null): boolean {
    if (typeof document.elementsFromPoint !== 'function') return false;
    const nx = Math.max(1, Math.ceil((box.right - box.left) / STEP_PX));
    const ny = Math.max(1, Math.ceil((box.bottom - box.top) / STEP_PX));
    for (let i = 0; i <= nx; i++) {
        for (let j = 0; j <= ny; j++) {
            const x = box.left + 1 + ((box.right - box.left - 2) * i) / nx;
            const y = box.top + 1 + ((box.bottom - box.top - 2) * j) / ny;
            for (const el of document.elementsFromPoint(x, y)) {
                if (self?.contains(el)) continue;
                const control = el.closest(CONTROL);
                if (control && !control.hasAttribute('data-whole-card') && !overThePage(control, self)) return true;
            }
        }
    }
    return false;
}

/**
 * The floating add button of the Market, Home and the Pulse (design §3.4; the phone's is utils/fab-band.ts's). On a small screen a
 * round "+" with its words read out; elsewhere the words show. It sits whole above the bottom bar, and steps aside while
 * something to tap rests under it: back as soon as the page scrolls that clear.
 *
 * z-40: under every dialog, so an open one dims it and takes the tap (the Pulse's own rule).
 */
export function AddButton({ words, name, onAdd, testId }: {
    /** The words beside the "+" where there is room, in the member's language. */
    words: string;
    /** What a screen reader says for the round one. */
    name: string;
    onAdd: () => void;
    testId: string;
}) {
    const round = useSmallScreen();
    const button = useRef<HTMLButtonElement | null>(null);
    const [aside, setAside] = useState(false);
    const frame = useRef(0);
    const look = useCallback(() => {
        if (frame.current) return;
        frame.current = requestAnimationFrame(() => {
            frame.current = 0;
            const el = button.current;
            if (el) setAside(controlUnder(el.getBoundingClientRect(), el));
        });
    }, []);
    // The page draws this button again whenever its list changes, so each draw looks again.
    useEffect(look);
    useEffect(() => {
        // Capture: the page scrolls inside <main>, and a scroll event does not bubble.
        document.addEventListener('scroll', look, { capture: true, passive: true });
        window.addEventListener('resize', look);
        // A picture that arrives or a card that opens moves what is under the button without a scroll.
        const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(look) : null;
        if (button.current?.parentElement) watcher?.observe(button.current.parentElement);
        return () => {
            document.removeEventListener('scroll', look, { capture: true });
            window.removeEventListener('resize', look);
            watcher?.disconnect();
            cancelAnimationFrame(frame.current);
            frame.current = 0;
        };
    }, [look]);
    return (
        <button
            ref={button}
            type="button"
            data-testid={testId}
            data-aside={aside ? 'true' : undefined}
            aria-label={round ? name : undefined}
            onClick={onAdd}
            className={`fixed right-4 z-40 flex items-center justify-center gap-1.5 rounded-full bg-bp-cta-fill hover:bg-bp-cta-hover text-bp-cta-on font-bold shadow-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill ${
                round ? 'w-[56px] h-[56px] text-[30px] leading-none' : 'min-h-[48px] max-w-[calc(100%-2rem)] px-4 py-3 text-sm'
            }`}
            // Hidden, not gone: its place on the screen is still what is looked under.
            style={{ bottom: 'calc(var(--bottom-nav-offset) + 16px)', visibility: aside ? 'hidden' : undefined }}
        >
            <span aria-hidden="true">+</span>
            {!round && words}
        </button>
    );
}
