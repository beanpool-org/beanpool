/**
 * A page that swaps one part for another in place (Settings' subpages, the Pulse's Your channels, Contacts' views) opens the
 * new part at its top (sweep 23 Dec 2026, W31 = N13). The part is drawn inside a box that scrolls (Settings' overlay, the
 * app's <main>), and that box kept the scroll of the part before: Notification Preferences opened scrolled to its bottom on
 * a desktop, with "On this device · Turn on" above the screen, and halfway down on a phone.
 *
 * `useOpensAtTop(part, home)` returns a ref for an element at the top of the page. Each time `part` changes it scrolls the
 * box that element scrolls in to its top. Coming back to `home` (Settings' list) puts the box back where the member left
 * it, so Back lands on the row they opened. The first draw scrolls nothing: the box is where the member put it.
 */
import { useLayoutEffect, useRef } from 'react';

/** The nearest box above `el` that scrolls (overflow-y auto or scroll), else the page's own. */
export function scrollBoxOf(el: Element | null): Element | null {
    for (let at = el?.parentElement ?? null; at; at = at.parentElement) {
        const overflowY = window.getComputedStyle(at).overflowY;
        if (overflowY === 'auto' || overflowY === 'scroll') return at;
    }
    return document.scrollingElement ?? document.documentElement;
}

export function useOpensAtTop<T extends HTMLElement, P>(part: P, home?: P) {
    const top = useRef<T | null>(null);
    const was = useRef(part);
    // Where the member had home scrolled, noted as they scroll it: by the time the new part is drawn the box has already
    // shrunk to it, and its scroll with it.
    const homeAt = useRef(0);
    useLayoutEffect(() => {
        if (Object.is(was.current, part)) return;
        was.current = part;
        const box = scrollBoxOf(top.current);
        if (box) box.scrollTop = home !== undefined && Object.is(part, home) ? homeAt.current : 0;
    }, [part, home]);
    useLayoutEffect(() => {
        if (home === undefined || !Object.is(part, home)) return;
        const box = scrollBoxOf(top.current);
        if (!box) return;
        const target: EventTarget = box === document.scrollingElement ? window : box;
        const note = () => { homeAt.current = box.scrollTop; };
        target.addEventListener('scroll', note, { passive: true });
        return () => target.removeEventListener('scroll', note);
    }, [part, home]);
    return top;
}
