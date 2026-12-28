/**
 * The phone's Settings draws every subpage in the one scroll view, as the web's does, so a subpage opened from far down the
 * list kept the list's scroll: the shorter page showed its bottom (sweep 23 Dec 2026, W31 = N13, the web's
 * apps/pwa/src/lib/opens-at-top.ts). `useSubpageAtTop(part, home, lists)` gives the scroll view's ref and onScroll: each new
 * part opens at its top, and coming back to `home` puts the list where the member left it. `lists` are parts between the two
 * (Settings' sections): each opens at its top from home, and a page opened from one comes back to where the member left it.
 * `scrollTo` goes to a row of the part on screen (the delete page's link to Holiday Mode).
 */
import { useCallback, useEffect, useRef, type RefObject } from 'react';

type Scrollable = { scrollTo: (to: { y: number; animated?: boolean }) => void };
type ScrollEvent = { nativeEvent: { contentOffset: { y: number } } };

const NONE: readonly never[] = [];

/** `lists` must be the same array at every draw (a constant). */
export function useSubpageAtTop<R extends Scrollable, P>(part: P, home: P, lists: readonly P[] = NONE) {
    const ref = useRef<R | null>(null);
    // The part on screen, as drawn: a scroll the shorter page causes as it lands is not taken for the list's.
    const drawn = useRef(part);
    drawn.current = part;
    const was = useRef(part);
    const leftAt = useRef(new Map<P, number>());
    const onScroll = useCallback((e: ScrollEvent) => { leftAt.current.set(drawn.current, e.nativeEvent.contentOffset.y); }, []);
    const next = useRef(0);
    const scrollTo = useCallback((y: number) => { cancelAnimationFrame(next.current); ref.current?.scrollTo({ y: Math.max(0, y), animated: false }); }, []);
    useEffect(() => {
        if (Object.is(was.current, part)) return;
        const from = was.current;
        was.current = part;
        const back = Object.is(part, home) || (lists.includes(part) && !Object.is(from, home));
        const y = back ? leftAt.current.get(part) ?? 0 : 0;
        leftAt.current.set(part, y);
        scrollTo(y);
        if (y <= 0) return;
        // The list is laid out again first: once more on the next frame, so a longer list is not cut short to the page's height.
        next.current = requestAnimationFrame(() => scrollTo(y));
        return () => cancelAnimationFrame(next.current);
    }, [part, home, lists, scrollTo]);
    return { ref, onScroll, scrollTo };
}

/**
 * A page whose words change in place, its part the same (the sign-out sheet, then its question): the new words kept the scroll
 * their button was tapped at, their title under the header (walk of 1.4.12, A8). Each new `step` scrolls to where `topOf` says
 * its words begin, or stays for null.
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
