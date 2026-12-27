/**
 * The floating "+ ADD POST" button on Home (app/(tabs)/index.tsx) and the actions of the cards it floats over, at 320dp
 * with 1.3x text: the "one way back" card's (components/OneWayBackCard.tsx, PR #1452 re-review, finding 4), Find your
 * community's (components/home/FindCommunityBody.tsx; on the global Market's first view until H4 moved it to Home) and
 * every Home card's buttons, chips and trailing links (H2, components/home/HomeParts.tsx FabAware). The Market's own button
 * no longer floats over a card's actions: neither card is drawn there now.
 *
 * The button floats 32dp above the screen's bottom edge, about 58dp tall at the app's largest text. On a small screen the
 * card's two actions rest right there on the Market's first view, and the button then read as one of the card's own
 * buttons. The card keeps its actions full width, and the button steps aside while they are in its band: it is back as
 * soon as the feed scrolls them above it (or below the screen), or the card is put away.
 */

/** The button's bottom edge above the screen's bottom (its `bottom` style), where nothing of the system's is there. */
export const FAB_BOTTOM_DP = 32;
/** Clear air between Android's bar (or the home indicator) and the button. */
const FAB_GAP_DP = 8;

/**
 * The button's `bottom`: the screen runs under Android's bar, so it rides above `inset` (the safe area's bottom). At a fixed
 * 32 dp the oldest phone's 48 dp bar cut it flat (§3.4 rule 2).
 */
export function fabBottomDp(inset: number): number {
    return Math.max(FAB_BOTTOM_DP, inset + FAB_GAP_DP);
}
/** From the screen's bottom edge to a little above the button's top: the band the button covers. */
export const FAB_BAND_DP = 100;

/**
 * Where the card's actions were measured (window coordinates, dp), and the feed's scroll offset at that moment: the
 * actions move up one dp for every dp the feed scrolls on from there.
 */
export interface CardActionsAt {
    top: number;
    bottom: number;
    scrollY: number;
}

/**
 * Whether the button steps aside now: the card's actions, where the feed has moved them, overlap its band.
 * `windowHeight` is where the screen the button floats in ends, in window coordinates, the same ones the actions are
 * measured in (Home measures its own root view; the window's height is only the fallback before that first measure).
 */
export function fabStepsAside(actions: CardActionsAt | null, scrollY: number, windowHeight: number, inset = 0): boolean {
    if (!actions) return false;
    const moved = scrollY - actions.scrollY;
    const top = actions.top - moved;
    const bottom = actions.bottom - moved;
    const edge = fabBottomDp(inset);
    return bottom > windowHeight - (FAB_BAND_DP - FAB_BOTTOM_DP + edge) && top < windowHeight - edge;
}

/** Several cards' actions: the button steps aside while any of them is in its band, and is back once none is. */
export function fabStepsAsideAny(actions: Iterable<CardActionsAt | null>, scrollY: number, windowHeight: number, inset = 0): boolean {
    for (const at of actions) if (fabStepsAside(at, scrollY, windowHeight, inset)) return true;
    return false;
}

/** What every list under the button keeps free at its end at least (dp): the room the lists had before it followed the text size. */
export const FAB_CLEARANCE_MIN_DP = 110;
/** The button's own padding, top and bottom, and the "+" in it (fontSize 20, a line about 1.2 times that): its height is these, scaled. */
const FAB_PADDING_DP = 28;
const FAB_PLUS_DP = 20 * 1.2;
/** Clear air between the last content and the top of the button. */
const FAB_AIR_DP = 20;

/**
 * Room to keep under the last card (a list's bottom padding) so that, scrolled to its end, nothing rests under the
 * button. The button grows with the system text size (its "+" and its words scale, its padding does not), so a fixed
 * 100-110dp is enough at 1.3x and not at 2x: the bottom edge, its height at this scale, and a little air above.
 */
export function fabClearanceDp(fontScale: number, inset = 0): number {
    const scale = Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
    const height = FAB_PADDING_DP + FAB_PLUS_DP * scale;
    return Math.max(FAB_CLEARANCE_MIN_DP, Math.ceil(FAB_BOTTOM_DP + height + FAB_AIR_DP)) + (fabBottomDp(inset) - FAB_BOTTOM_DP);
}
