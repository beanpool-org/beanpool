/**
 * jsdom reads no Tailwind, so to it a control marked `md:hidden` is on the screen at every width. This takes off the screen
 * what Tailwind's `sm:hidden`, `md:hidden`, `lg:hidden` and `xl:hidden` do in a window this wide. Returns the way back.
 */
export function hiddenAtWidth(width: number): () => void {
    const style = document.createElement('style');
    style.textContent = Object.entries({ sm: 640, md: 768, lg: 1024, xl: 1280 })
        .filter(([, from]) => width >= from).map(([name]) => `.${name}\\:hidden { display: none; }`).join('\n');
    document.head.append(style);
    return () => style.remove();
}
