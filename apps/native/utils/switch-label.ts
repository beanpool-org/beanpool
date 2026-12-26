/**
 * The words on an in-page switch (Pulse's lanes, Chat's, People's pills, a profile's tabs, the Commons'), by
 * DESIGN-looks-colour-roles §5.2: they follow the member's text size. A name too long for one line drops its leading
 * emoji on a narrow screen, then wraps to two lines, and only then shrinks, by 15 % at most.
 */
export const SWITCH_LABEL_MIN_SCALE = 0.85;

/** A screen this narrow for its text size has no room for the emoji beside the name. */
export const narrowForSwitch = (screenWidth: number, fontScale: number): boolean => screenWidth / fontScale < 360;

const isEmojiStart = (word: string): boolean => {
    const c = word.codePointAt(0) ?? 0;
    return c >= 0x1f000 || (c >= 0x2600 && c <= 0x27bf);
};

/**
 * The name as the switch draws it. A leading emoji is left out when `narrow`, and otherwise kept on the first word's line
 * (a no-break space), so it is never alone above a cut word.
 */
export function switchLabel(text: string, narrow: boolean): string {
    const at = text.indexOf(' ');
    if (at < 0 || !isEmojiStart(text.slice(0, at))) return text;
    const name = text.slice(at).replace(/^ +/, '');
    return narrow ? name : `${text.slice(0, at)}\u00a0${name}`;
}

/** Two lines where the name has a space to wrap at. One word stays on one line, so it is shrunk and never cut in two. */
export const switchLines = (label: string): number => (label.trim().includes(' ') ? 2 : 1);
