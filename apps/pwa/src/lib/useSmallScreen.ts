import { useSyncExternalStore } from 'react';

/** "Small", on both apps (the phone's market.tsx): the window's width divided by the text size is under this. */
export const SMALL_BELOW_PX = 360;

function readSmall(): boolean {
    if (typeof window === 'undefined') return false;
    const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const textScale = Number.isFinite(root) && root > 0 ? root / 16 : 1;
    return window.innerWidth / textScale < SMALL_BELOW_PX;
}

// One watcher for however many ask: the Market's list asks once for every card it draws.
const listeners = new Set<() => void>();
let small = false;
let stop: (() => void) | null = null;

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    if (!stop) {
        const update = () => {
            small = readSmall();
            listeners.forEach(tell => tell());
        };
        small = readSmall();
        window.addEventListener('resize', update);
        // The browser's text size says nothing when it changes; the page's own size does.
        const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
        watcher?.observe(document.documentElement);
        stop = () => { window.removeEventListener('resize', update); watcher?.disconnect(); };
    }
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0) { stop?.(); stop = null; }
    };
}

/** While someone watches, the answer kept current by the watcher; before that, read now (the first paint). */
const snapshot = () => (stop ? small : readSmall());

/**
 * Whether this is a small screen: 320 px at any text size, or 360 px with large text. There the search box says one word, the
 * floating add button is a round "+" and the Market's list cards are the short ones. Read before the first paint, and again
 * when the window or the text size changes.
 */
export function useSmallScreen(): boolean {
    return useSyncExternalStore(subscribe, snapshot, () => false);
}
