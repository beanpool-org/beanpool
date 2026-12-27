import { useEffect, useState } from 'react';

/** "Small", on both apps (the phone's market.tsx): the window's width divided by the text size is under this. */
export const SMALL_BELOW_PX = 360;

function readSmall(): boolean {
    if (typeof window === 'undefined') return false;
    const root = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const textScale = Number.isFinite(root) && root > 0 ? root / 16 : 1;
    return window.innerWidth / textScale < SMALL_BELOW_PX;
}

/**
 * Whether this is a small screen: 320 px at any text size, or 360 px with large text. There the search box says one word and
 * the floating add button is a round "+". Read before the first paint, and again when the window or the text size changes.
 */
export function useSmallScreen(): boolean {
    const [small, setSmall] = useState(readSmall);
    useEffect(() => {
        const update = () => setSmall(readSmall());
        update();
        window.addEventListener('resize', update);
        // The browser's text size says nothing when it changes; the page's own size does.
        const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
        watcher?.observe(document.documentElement);
        return () => { window.removeEventListener('resize', update); watcher?.disconnect(); };
    }, []);
    return small;
}
