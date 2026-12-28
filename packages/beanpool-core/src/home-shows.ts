/**
 * What Home shows at first, decided once for the server and both apps (scratch/fable-design/
 * DESIGN-market-small-screens-2612-fable.md §6, slice SM7): which Needs "Asked near you" still lists, and which chips
 * "What are you into?" draws before More.
 */

/** "Asked near you" leaves out a Need asked longer ago than this (sweep W3). The Need itself stays in the Market. */
export const ASKED_SHOWN_DAYS = 30;

const DAY_MS = 86_400_000;

/**
 * Whether a Need asked at `createdAt` is still listed at `now`: up to and on its thirtieth day. A time that doesn't read
 * is listed, as nothing says it is old.
 */
export function askedStillShown(createdAt: string, now: number): boolean {
    const asked = Date.parse(createdAt);
    return !Number.isFinite(asked) || now - asked <= ASKED_SHOWN_DAYS * DAY_MS;
}

/** The chips "What are you into?" draws before More. */
export const INTEREST_CHIPS_FIRST = 8;

/**
 * The chips drawn at once (`shown`) and those More opens (`rest`). `first` are the stars the card opened with: they lead,
 * and the picker's order fills to {@link INTEREST_CHIPS_FIRST}. A chip starred now (`starred`) is always shown, wherever
 * it stands, so nothing a member picked is hidden. `first` is kept apart from `starred` so that a tap stars a chip
 * without moving it from under the finger; each part keeps the picker's order.
 */
export function foldInterestChips<T extends { readonly id: string }>(
    chips: readonly T[], first: readonly string[], starred: readonly string[] = first,
): { shown: T[]; rest: T[] } {
    const led = [...chips.filter(c => first.includes(c.id)), ...chips.filter(c => !first.includes(c.id))];
    const shown: T[] = [];
    const rest: T[] = [];
    led.forEach((c, i) => (i < INTEREST_CHIPS_FIRST || starred.includes(c.id) ? shown : rest).push(c));
    return { shown, rest };
}
