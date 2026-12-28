/**
 * What is open in the root Stack (app/_layout.tsx), and which hrefs are a main tab's: what utils/open-tab.ts decides by.
 *
 * No imports, so the link router (app/+native-intent.ts) can ask too, before expo-router is up.
 */

/** The paths of the tabs, as `usePathname()` gives them (`index` is `/`). Pinned to app/(tabs) by people-visit.test.ts. */
export const TAB_PATHS: readonly string[] = ['/', '/market', '/map', '/chats', '/visitor-forum', '/people', '/pulse', '/projects', '/ledger', '/settings'];

/** The tabs' own screen in the root Stack. */
export const TABS = '(tabs)';

interface NavigatorState { index?: number; routeNames?: readonly string[]; history?: readonly unknown[]; routes: ReadonlyArray<{ name: string; state?: NavigatorState }> }
/** What is needed of expo-router's `useNavigationContainerRef()`. */
interface Navigator { isReady(): boolean; getRootState(): unknown }

let navigator: Navigator | null = null;

/** The root layout hands over the app's navigator, so a press can ask what is open. Returns the way to stop. */
export function readRootStackFrom(ref: Navigator): () => void {
    navigator = ref;
    return () => { if (navigator === ref) navigator = null; };
}

/** The root Stack's own state; undefined before the navigator is up. */
function rootStack(): NavigatorState | undefined {
    let state = navigator?.isReady() ? navigator.getRootState() as NavigatorState | undefined : undefined;
    while (state && !state.routeNames?.includes(TABS)) state = state.routes[state.index ?? 0]?.state;
    return state;
}

/** The root Stack's open screens, the lowest first; null before the navigator is up. */
export function openScreens(): string[] | null {
    const state = rootStack();
    return state ? state.routes.slice(0, (state.index ?? 0) + 1).map((r) => r.name) : null;
}

/**
 * How many steps Back the main tabs hold: each move from one tab to another adds one (app/(tabs)/_layout.tsx backBehavior), and
 * only Back takes one off. So a tab in front again at the count it was left at was come back to. Null before the tabs are up.
 */
export function tabSteps(): number | null {
    return rootStack()?.routes.filter((r) => r.name === TABS).at(-1)?.state?.history?.length ?? null;
}

const tabListeners = new Set<(tab: string) => void>();
const pathOf = (href: string | { pathname: string }) => (typeof href === 'string' ? href : href.pathname).split(/[?#]/)[0].replace(/(.)\/+$/, '$1');

/** Said by utils/open-tab.ts `openTab` as it opens a main tab, the one already in front too, which gets no focus from it. */
export function tabOpened(href: string | { pathname: string }): void {
    const tab = pathOf(href).replace(`/${TABS}`, '') || '/';
    for (const listener of [...tabListeners]) listener(tab);
}

/** Calls `listener` each time {@link tabOpened} says a tab (one of TAB_PATHS) is being opened. Returns the way to stop. */
export function onTabOpened(listener: (tab: string) => void): () => void {
    tabListeners.add(listener);
    return () => { tabListeners.delete(listener); };
}

/** Whether an href is a main tab's, with or without the group in it (`/pulse` is one). `/` is not: it is the app's start. */
export function isMainTab(href: string | { pathname: string }): boolean {
    const path = pathOf(href);
    return path === `/${TABS}` || path.startsWith(`/${TABS}/`) || (path !== '/' && TAB_PATHS.includes(path));
}
