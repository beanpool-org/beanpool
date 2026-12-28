import type { BrandSet } from '@beanpool/core';

/**
 * The reviewed exceptions to the phone's button-contrast check (utils/button-contrast.ts, run as `native_dark_contrast`
 * by scripts/test-all.sh).
 *
 * The check fails when a piece of words sits on a background the same screen sets, and the two reach less than 4.5:1
 * (3:1 for words of 24px, or 18.66px and bold) in any colour set (light, Classic dark, Dark). An entry here excuses ONE such pair, in one file:
 * the words' colour written at `wordsLine` over the background written at `backgroundLine`. Every element that draws
 * that one pair is excused (the report's "also drawn at" lines); the same two colours written anywhere else in the file
 * are another pair, and still fail until they have their own entry. It is meant to stay short: a pair
 * that reads badly is fixed in the screen (fill under words is brand.fill with text.onBrand, never text.heading with
 * text.inverse - they are the same white in dark), not listed.
 *
 * An entry needs all of:
 *   file            the screen or component, relative to apps/native (as the check prints it)
 *   words           the words' colour expression exactly as the screen writes it, e.g. `colors.text.inverse`
 *   wordsLine       the line that expression is written on: the number in the report's `words ... (file:LINE)`
 *   background      the nearest background's expression exactly as written, e.g. `colors.text.heading`
 *   backgroundLine  the line that expression is written on: the number in the report's `background ... (file:LINE)`
 *   theme           one colour set only ('light', 'dark' = Classic, 'night' = Dark); leave out for every set
 *   reason          why the pair is not a defect (at least 30 characters): what else makes the words readable, or why
 *                   the element is never drawn that way. A bare "false positive" is refused.
 *
 * An entry that no longer excuses a failing pair is itself a failure ("stale"): delete it in the change that fixed
 * the pair, so the list only ever holds live exceptions. Lines move when the file is edited above them; the failure then
 * says where the pair is now, and the entry is renumbered.
 */
export interface ContrastException {
    file: string;
    words: string;
    wordsLine: number;
    background: string;
    backgroundLine: number;
    theme?: BrandSet;
    reason: string;
}

// The header draws the leafy banner picture under a half-black wash, over the card fill of its own wrapper
// (components/GlobalHeader.tsx, the absoluteFill View): the scanner reads the wrapper's fill and can't see the picture, so
// its white icons read as white on Light's white card. GlobalHeader is a protected file.
const OVER_BANNER = 'Drawn over the header\'s banner picture and its half-black wash, not on the card fill under them.';
const header = (words: string, wordsLine: number): ContrastException =>
    ({ file: 'components/GlobalHeader.tsx', words, wordsLine, background: 'colors.surface.card', backgroundLine: 58, theme: 'light', reason: OVER_BANNER });

export const BUTTON_CONTRAST_EXCEPTIONS: readonly ContrastException[] = [
    header('"#ffffff"', 444),
    header('"#ffffff"', 457),
    header('colors.feedback.warning.solid', 476),
    header("'#ffffff'", 476),
    // The bell's pressed wash, in the same header.
    { file: 'components/NeedsYouIcons.tsx', words: 'NEUTRAL', wordsLine: 400, background: "'rgba(255,255,255,0.15)'", backgroundLine: 512, theme: 'light', reason: OVER_BANNER },
];
