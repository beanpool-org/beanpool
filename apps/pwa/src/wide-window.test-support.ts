/**
 * jsdom's window is 1024 px wide and has no media queries to ask, so lib/useWideScreen.ts answers "a phone". This gives it the
 * answer a real 1024 px window gives: the Market then opens on the grid. `false` is a phone's width again.
 */
export function wideWindow(wide = true): void {
    window.matchMedia = ((query: string) => ({
        matches: wide && query === '(min-width: 768px)', media: query, onchange: null,
        addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    })) as typeof window.matchMedia;
}
