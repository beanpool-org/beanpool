/**
 * The scripts the browser is told to fetch ahead (`modulepreload`; vite.config.ts asks this while building, the app never
 * does): those of the first page, as Vite has it, and none for a page or panel opened later (`import()`).
 *
 * WebKit, so every browser on an iPhone, remembers a preload that failed, even across a reload: a Map opened once with no
 * connection couldn't be opened again, and "Try again" (lib/lazy-page.tsx) brought back the same box (second review of
 * #3555, 28 Dec 2026). Such a page's scripts come one step later the first time it is opened. Its stylesheet is still
 * fetched ahead: Vite keeps those out of this list.
 */
export function preloadedScripts(_file: string, scripts: string[], { hostType }: { hostType: 'html' | 'js' }): string[] {
    return hostType === 'html' ? scripts : [];
}
