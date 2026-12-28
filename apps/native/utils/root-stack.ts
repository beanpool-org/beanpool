/**
 * What is open in the root Stack (app/_layout.tsx), and which hrefs are a main tab's: what utils/open-tab.ts decides by.
 *
 * No imports, so the link router (app/+native-intent.ts) can ask too, before expo-router is up.
 */

/** The paths of the tabs, as `usePathname()` gives them (`index` is `/`). Pinned to app/(tabs) by people-visit.test.ts. */
export const TAB_PATHS: readonly string[] = ['/', '/market', '/map', '/chats', '/visitor-forum', '/people', '/pulse', '/projects', '/ledger', '/settings'];

/** The tabs' own screen in the root Stack. */
export const TABS = '(tabs)';

interface NavigatorState { index?: number; routeNames?: readonly string[]; routes: ReadonlyArray<{ name: string; state?: NavigatorState }> }
/** What is needed of expo-router's `useNavigationContainerRef()`. */
interface Navigator { isReady(): boolean; getRootState(): unknown }

let navigator: Navigator | null = null;

/** The root layout hands over the app's navigator, so a press can ask what is open. Returns the way to stop. */
export function readRootStackFrom(ref: Navigator): () => void {
    navigator = ref;
    return () => { if (navigator === ref) navigator = null; };
}

/** The root Stack's open screens, the lowest first; null before the navigator is up. */
export function openScreens(): string[] | null {
    let state = navigator?.isReady() ? navigator.getRootState() as NavigatorState | undefined : undefined;
    while (state && !state.routeNames?.includes(TABS)) state = state.routes[state.index ?? 0]?.state;
    return state ? state.routes.slice(0, (state.index ?? 0) + 1).map((r) => r.name) : null;
}

/** Whether an href is a main tab's, with or without the group in it (`/pulse` is one). `/` is not: it is the app's start. */
export function isMainTab(href: string | { pathname: string }): boolean {
    const path = (typeof href === 'string' ? href : href.pathname).split(/[?#]/)[0].replace(/(.)\/+$/, '$1');
    return path === `/${TABS}` || path.startsWith(`/${TABS}/`) || (path !== '/' && TAB_PATHS.includes(path));
}
