/**
 * The way to a main tab (Home, Market, Chats, People, Settings …) from any screen of the root Stack (app/_layout.tsx), and from any part drawn on one.
 *
 * Never `router.push`, `navigate` or a bare `replace` from there. The tabs are one screen of that Stack, under whatever is open
 * over them, and a push puts a SECOND set of tabs on top. iOS draws what follows a sheet inside that sheet, and the tabs take no
 * swipe back, so the whole app sat in a pop-up with no way out but closing it (a member's report, 28 Dec 2026: My Profile, Edit).
 * Measured on expo-router 55 from a sheet over the tabs (utils/__tests__/tabs-over-a-sheet.test.ts): push and navigate put the
 * second set in the sheet; replace leaves a second set over the first, and in the sheet where another sheet is under it;
 * dismissTo goes back to the tabs already there, but does nothing at all from a tab, and with no tabs under it leaves them over
 * whatever else is.
 *
 * utils/__tests__/tab-doors-source.test.ts reads every such call in the app and fails on one that doesn't come through here.
 */
import { router, type Href } from 'expo-router';
import { isMainTab, openScreens, TABS } from './root-stack';

/** Opens a main tab: back to the tabs already there, whatever is open over them, with the tab's own params. */
export function openTab(href: Href): void {
    const open = openScreens();
    // On the tabs already (this part is drawn on one too), or nothing over them yet: an ordinary move between tabs.
    if (!open || open[open.length - 1] === TABS) router.navigate(href);
    else if (open.includes(TABS)) router.dismissTo(href);
    else {
        // Opened by a link or a notice with no tabs under it: they take its place, Home first, so Android's Back lands there.
        if (open.length > 1) router.dismissAll();
        router.replace(href, { withAnchor: true });
    }
}

/** A place known only as it is opened (a notice's): a main tab as {@link openTab} opens it, any other screen on top. */
export function openPlace(href: Href): void {
    if (isMainTab(href)) openTab(href);
    else router.push(href);
}

/**
 * The tabs from the start, alone: at the app's start, or after the phone's account or community changed. They are new ones, as a
 * switch of community makes them (utils/use-communities.ts): a tab reads its community as it mounts. Through Welcome, as there,
 * but in the one move, so Welcome is never drawn.
 */
export function startTabs(href: Href): void {
    const open = openScreens();
    if (open && open.length > 1) router.dismissAll();
    // Tabs already there, under something or alone on the screen, go by way of Welcome: from a tab a bare replace only moves
    // within them (an invite link tapped there, then Switch & Join).
    if (open && (open.length > 1 || open[0] === TABS)) router.replace('/welcome');
    router.replace(href);
}

/** The root Stack's sheets (app/_layout.tsx's presentations): on an iPhone what is pushed over one is drawn inside it. Pinned by tabs-over-a-sheet.test.ts. */
export const SHEET_SCREENS: readonly string[] = ['post/[id]', 'propose-project', 'treasury-post', 'suggest-change', 'public-profile', 'new-listing', 'pulse-intake'];

/** Opens a full page (a chat) from a sheet: the sheets close first, so the page is a page, never inside the pop-up. */
export function openPage(href: Href): void {
    const open = openScreens();
    const sheet = open ? open.findIndex((name) => SHEET_SCREENS.includes(name)) : -1;
    if (open && sheet > 0) router.dismiss(open.length - sheet);
    // A link opened the app on the sheet, nothing under it: Chats takes its place first, so the chat is a page and Back lands there.
    if (open && sheet === 0) openTab('/(tabs)/chats');
    router.push(href);
}
