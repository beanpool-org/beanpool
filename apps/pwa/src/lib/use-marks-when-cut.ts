import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Whether a one-line row shows its buttons as marks in place of their words: the words would leave the name (or the line
 * under it) cut. Decided by the room the row has left, not by the screen's width, so it holds in every language, text size
 * and window.
 *
 * The row is first drawn with its words and measured: every element marked `data-fits` that doesn't show all of itself
 * turns the buttons to marks before anything is painted. When the row's width or the text size changes, or the words
 * themselves (`content`: everything the row writes), it is drawn with words and measured again.
 */
export function useMarksWhenCut(content: string) {
    const ref = useRef<HTMLDivElement>(null);
    // A new room (width, text size, a web font landing): measure again.
    const [round, setRound] = useState(0);
    const key = `${round}\u0000${content}`;
    const [cutUnder, setCutUnder] = useState<string | null>(null);
    const marks = cutUnder === key;

    useLayoutEffect(() => {
        if (marks) return;
        const parts = ref.current?.querySelectorAll<HTMLElement>('[data-fits]') ?? [];
        if ([...parts].some((part) => part.scrollWidth > part.clientWidth + 1)) setCutUnder(key);
    }, [key, marks]);

    useEffect(() => {
        const row = ref.current;
        if (!row || typeof ResizeObserver === 'undefined') return;
        // The text size changes the row's height, not its width, so the root's font size is read with it.
        const room = () => `${row.clientWidth}:${getComputedStyle(document.documentElement).fontSize}`;
        let last = room();
        const seen = new ResizeObserver(() => {
            const now = room();
            if (now === last) return;
            last = now;
            setRound((n) => n + 1);
        });
        seen.observe(row);
        let live = true;
        // A web font that lands after the first measure changes how wide the words are.
        void document.fonts?.ready.then(() => { if (live) setRound((n) => n + 1); });
        return () => { live = false; seen.disconnect(); };
    }, []);

    return { ref, marks };
}
