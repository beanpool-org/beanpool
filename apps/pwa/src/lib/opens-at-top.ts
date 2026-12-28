/**
 * A page that swaps one part for another in place (Settings' subpages, the Pulse's Your channels, Contacts' views) opens the
 * new part at its top (sweep 23 Dec 2026, W31 = N13). The part is drawn inside a box that scrolls (Settings' overlay, the
 * app's <main>), and that box kept the scroll of the part before: Notification Preferences opened scrolled to its bottom on
 * a desktop, with "On this device · Turn on" above the screen, and halfway down on a phone.
 *
 * `useOpensAtTop(part, home)` returns a ref for an element at the top of the page. Each time `part` changes it scrolls the
 * box that element scrolls in to its top. Coming back to `home` (Settings' list) puts the box back where the member left
 * it, so Back lands on the row they opened. The first draw scrolls nothing: the box is where the member put it.
 * `lists` are parts between the two (Settings' sections): each opens at its top from home, and a page opened from one comes
 * back to where the member left it.
 */
import { useLayoutEffect, useRef } from 'react';

const NONE: readonly never[] = [];

/** The nearest box above `el` that scrolls (overflow-y auto or scroll), else the page's own. */
export function scrollBoxOf(el: Element | null): Element | null {
    for (let at = el?.parentElement ?? null; at; at = at.parentElement) {
        const overflowY = window.getComputedStyle(at).overflowY;
        if (overflowY === 'auto' || overflowY === 'scroll') return at;
    }
    return document.scrollingElement ?? document.documentElement;
}

/** `lists` must be the same array at every draw (a constant). */
export function useOpensAtTop<T extends HTMLElement, P>(part: P, home?: P, lists: readonly P[] = NONE) {
    const top = useRef<T | null>(null);
    const was = useRef(part);
    // Where the member had home, and each list, scrolled, noted as they scroll it: by the time the new part is drawn the box
    // has already shrunk to it, and its scroll with it.
    const leftAt = useRef(new Map<P, number>());
    useLayoutEffect(() => {
        if (Object.is(was.current, part)) return;
        const from = was.current;
        was.current = part;
        const back = home !== undefined && (Object.is(part, home) || (lists.includes(part) && !Object.is(from, home)));
        const y = back ? leftAt.current.get(part) ?? 0 : 0;
        leftAt.current.set(part, y);
        const box = scrollBoxOf(top.current);
        if (box) box.scrollTop = y;
    }, [part, home, lists]);
    useLayoutEffect(() => {
        if (home === undefined || !(Object.is(part, home) || lists.includes(part))) return;
        const box = scrollBoxOf(top.current);
        if (!box) return;
        const target: EventTarget = box === document.scrollingElement ? window : box;
        const note = () => { leftAt.current.set(part, box.scrollTop); };
        target.addEventListener('scroll', note, { passive: true });
        return () => target.removeEventListener('scroll', note);
    }, [part, home, lists]);
    return top;
}
