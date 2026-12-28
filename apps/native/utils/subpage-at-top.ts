/**
 * The phone's Settings draws every subpage in the one scroll view under the identity card, as the web's does, so a subpage
 * opened from far down the list kept the list's scroll: the shorter page showed its bottom (sweep 23 Dec 2026, W31 = N13,
 * the web's apps/pwa/src/lib/opens-at-top.ts). `useSubpageAtTop(part, home)` gives the scroll view's ref and onScroll:
 * each new part opens at its top, and coming back to `home` puts the list where the member left it, or where a page's
 * link said (`landHomeAt`: the delete page's Holiday Mode).
 */
import { useCallback, useEffect, useRef, type RefObject } from 'react';

type Scrollable = { scrollTo: (to: { y: number; animated?: boolean }) => void };
type ScrollEvent = { nativeEvent: { contentOffset: { y: number } } };

export function useSubpageAtTop<R extends Scrollable, P>(part: P, home: P) {
    const ref = useRef<R | null>(null);
    // The part on screen, as drawn: a scroll the shorter page causes as it lands is not taken for the list's.
    const drawn = useRef(part);
    drawn.current = part;
    const was = useRef(part);
    const homeY = useRef(0);
    const onScroll = useCallback((e: ScrollEvent) => {
        if (Object.is(drawn.current, home)) homeY.current = e.nativeEvent.contentOffset.y;
    }, [home]);
    useEffect(() => {
        if (Object.is(was.current, part)) return;
        was.current = part;
        const y = Object.is(part, home) ? homeY.current : 0;
        ref.current?.scrollTo({ y, animated: false });
        if (y <= 0) return;
        // The list is laid out again first: once more on the next frame, so a longer list is not cut short to the page's height.
        const next = requestAnimationFrame(() => ref.current?.scrollTo({ y, animated: false }));
        return () => cancelAnimationFrame(next);
    }, [part, home]);
    const landHomeAt = useCallback((y: number) => { homeY.current = Math.max(0, y); }, []);
    return { ref, onScroll, landHomeAt };
}

/**
 * A page whose words change in place, its part the same (the sign-out sheet, then its question): the new words kept the scroll
 * their button was tapped at, their title under the header (walk of 1.4.12, A8). Each new `step` scrolls to where `topOf` says
 * its words begin, or stays for null. Not to 0: the identity card is there, and on a small phone it fills the screen.
 */
export function useStepAtTop<S>(view: RefObject<Scrollable | null>, step: S, topOf: (step: S) => number | null) {
    const was = useRef(step);
    const top = useRef(topOf);
    top.current = topOf;
    useEffect(() => {
        if (Object.is(was.current, step)) return;
        was.current = step;
        const y = top.current(step);
        if (y !== null) view.current?.scrollTo({ y: Math.max(0, y), animated: false });
    }, [view, step]);
}
