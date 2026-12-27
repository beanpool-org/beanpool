/**
 * The main tabs, one list for both apps (DESIGN-web-phone-parity §4, slice N1): Home, Market, Map, Chat, Commons, Ledger,
 * in that order, on the phone's bar ((tabs)/_layout.tsx), the web's bottom bar and, with Pulse and People as rows of their
 * own, the web's side menu. People has no tab: it is a pane inside Chat on both apps.
 *
 * Which of them a community takes off is hiddenTabsFor's one rule (features.ts). Each app keeps its own names and icons, in
 * its own words layer.
 *
 * Pure: no I/O and no Node built-ins (the barrel is bundled for the phone).
 */
import { hiddenTabsFor, type TabFeatures } from './features.js';

export type MainTabId = 'home' | 'market' | 'map' | 'chat' | 'commons' | 'ledger';

export const MAIN_TABS: readonly MainTabId[] = Object.freeze(['home', 'market', 'map', 'chat', 'commons', 'ledger']);

/** Each tab's own name in each app: the phone's route under (tabs), and the web App's tab. */
export const MAIN_TAB_ROUTES = Object.freeze({
    home: Object.freeze({ phone: 'index', web: 'home' }),
    market: Object.freeze({ phone: 'market', web: 'marketplace' }),
    map: Object.freeze({ phone: 'map', web: 'map' }),
    chat: Object.freeze({ phone: 'chats', web: 'messages' }),
    commons: Object.freeze({ phone: 'projects', web: 'projects' }),
    ledger: Object.freeze({ phone: 'ledger', web: 'ledger' }),
} as const) satisfies Readonly<Record<MainTabId, { phone: string; web: string }>>;

/** The tabs this community shows, in order. Before its features are known, all six. */
export function mainTabsFor(features: TabFeatures | null | undefined): MainTabId[] {
    const hidden: readonly string[] = hiddenTabsFor(features);
    return MAIN_TABS.filter((id) => !hidden.includes(MAIN_TAB_ROUTES[id].web));
}
