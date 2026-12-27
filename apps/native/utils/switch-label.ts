/**
 * The words on an in-page switch (Pulse's lanes, Chat's, People's pills, a profile's tabs, the Commons'), by
 * DESIGN-looks-colour-roles §5.2: they follow the member's text size. A name too long for one line drops its leading
 * emoji on a narrow screen, then wraps to two lines, and only then shrinks, by 15 % at most.
 *
 * Pulse's, Chat's Messages · Groups · People, People's and a profile's switches size each tab by its name (no equal
 * thirds) and let the row take a second line, before a name is wrapped or shrunk: a one-word name has no space to wrap
 * at, and in a third of a 320 dp screen several languages' words would be cut even at 15 % smaller. Chats · Forum and
 * the Commons' two keep equal halves, where every language fits.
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
export function switchLabel(label: string, narrow: boolean): string {
    const at = label.indexOf(' ');
    if (at < 0 || !isEmojiStart(label.slice(0, at))) return label;
    const name = label.slice(at).replace(/^ +/, '');
    return narrow ? name : `${label.slice(0, at)}\u00a0${name}`;
}

/** Two lines where the name has a space to wrap at. One word stays on one line, so it is shrunk and never cut in two. */
export const switchLines = (label: string): number => (label.trim().includes(' ') ? 2 : 1);
