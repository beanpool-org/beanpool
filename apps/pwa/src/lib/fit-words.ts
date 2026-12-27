import { useLayoutEffect, useState } from 'react';

/** The smallest a name is drawn before one of its words may break: the phone's own floor (native CategoryPickerSheet, minimumFontScale). */
export const FIT_MIN_SCALE = 0.7;

/**
 * Words wider than their box are drawn smaller until the longest one fits, down to FIT_MIN_SCALE; only a word still too wide there
 * may break. Words that fit are never touched, and several words still wrap between them. The label's own font size reads
 * `var(--fit-scale, 1)`.
 */
export function fitWords(label: HTMLElement): void {
    label.style.removeProperty('--fit-scale');
    label.style.removeProperty('overflow-wrap');
    const need = label.scrollWidth;
    const room = label.clientWidth;
    if (!(room > 0) || need <= room) return;
    // Letters don't shrink exactly with their size: from the size the sum gives, a step at a time until the word is whole.
    for (let scale = room / need; ; scale -= 0.02) {
        label.style.setProperty('--fit-scale', String(Math.max(FIT_MIN_SCALE, scale)));
        if (scale <= FIT_MIN_SCALE || label.scrollWidth <= label.clientWidth) break;
    }
    if (label.scrollWidth > label.clientWidth) label.style.setProperty('overflow-wrap', 'anywhere');
}

/**
 * Runs `fit` on the element when it is drawn, when `words` change (another language is another set of widths), when the window
 * is resized and when the font arrives. Returns the element's ref.
 */
export function useFit<E extends HTMLElement>(fit: (el: E) => void, words: string): (el: E | null) => void {
    const [el, setEl] = useState<E | null>(null);
    useLayoutEffect(() => {
        if (!el) return;
        fit(el);
        let live = true;
        const again = () => { if (live) fit(el); };
        window.addEventListener('resize', again);
        document.fonts?.ready.then(again);
        return () => { live = false; window.removeEventListener('resize', again); };
    }, [el, fit, words]);
    return setEl;
}
