/**
 * Whether a screen in a stack can still be seen: it is the one on top, or only see-through screens are over it.
 *
 * components/ScreenStatusBar.tsx counts a screen's own status bar only while this is true. React Native keeps one stack of
 * status bar entries for the whole app, in mount order, the newest winning (StatusBar's pushStackEntry), and a screen under
 * another stays mounted: so a bar set for one screen's header otherwise stays on every screen opened over it that sets none
 * (WALK 3 phone, 17 Nov 2026: the tabs' light bar, made for their dark header, white on the guest chat's light page).
 */

/**
 * The root stack's screens drawn over the screen that opened them with that screen still showing around them (presentation
 * 'transparentModal' in app/_layout.tsx): the status bar sits over the opener's header, so the opener's bar stays.
 * status-bar-every-screen.test.ts holds this list to app/_layout.tsx's see-through screens.
 */
export const SEE_THROUGH_SCREENS: readonly string[] = ['new-listing'];

/** The part of a navigator's state this reads (React Navigation's NavigationState). */
export type StackStateLike = {
    type?: string;
    index: number;
    routes: ReadonlyArray<{ key: string; name: string }>;
};

/**
 * True while the route with `key` is the navigator's focused route, or it sits in a stack under nothing but see-through
 * screens. A state or a key it can't place keeps the bar, as it was before this check.
 */
export function screenShowing(state: StackStateLike | undefined | null, key: string | undefined): boolean {
    if (!state || !key) return true;
    const at = state.routes.findIndex((r) => r.key === key);
    if (at < 0) return true;
    if (at === state.index) return true;
    if (state.type !== 'stack' || at > state.index) return false;
    return state.routes.slice(at + 1, state.index + 1).every((r) => SEE_THROUGH_SCREENS.includes(r.name));
}

/**
 * The root stack's screens presented as iPhone sheets (presentation 'modal' or 'transparentModal' in app/_layout.tsx). A
 * plain screen pushed over one of them is drawn as a sheet too (@react-navigation/native-stack getModalRouteKeys).
 * status-bar-every-screen.test.ts holds this list to app/_layout.tsx.
 */
export const SHEET_SCREENS: readonly string[] = [
    'post/[id]', 'propose-project', 'treasury-post', 'suggest-change', 'public-profile', 'new-listing', 'pulse-intake',
];

/**
 * True where the route with `key` is itself one of those sheets, over another screen: an iPhone then leaves what is behind it,
 * dimmed, under the clock. Not a see-through one (it keeps the bar of the screen under it), nor the stack's first screen
 * (drawn full).
 */
export function sheetItself(state: StackStateLike | undefined | null, key: string | undefined): boolean {
    if (!state || !key) return false;
    const at = state.routes.findIndex((r) => r.key === key);
    if (at < 1) return false;
    const { name } = state.routes[at];
    return SHEET_SCREENS.includes(name) && !SEE_THROUGH_SCREENS.includes(name);
}

/**
 * True where the route with `key` has a sheet below it in the stack, so an iPhone draws it as a sheet as well. The stack's
 * first screen counts as one: it is drawn full itself, but native-stack's getModalRouteKeys reads every route's own
 * presentation, its own among them, so a plain page opened from a listing or a profile the app started on is a sheet too.
 */
export function drawnAsSheet(state: StackStateLike | undefined | null, key: string | undefined): boolean {
    if (!state || !key) return false;
    const at = state.routes.findIndex((r) => r.key === key);
    return at > 0 && state.routes.slice(0, at).some((r) => SHEET_SCREENS.includes(r.name));
}
