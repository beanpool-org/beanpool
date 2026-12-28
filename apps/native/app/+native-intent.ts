import * as WebBrowser from 'expo-web-browser';
import { DeviceEventEmitter, Platform } from 'react-native';
import { linkRoutePath, isReturnFromSettings } from '../utils/settings-return';
import { postIdFromLink } from '../utils/event-extras';
import { isAuthReturnLink } from '../utils/auth-return';
import { linkCarriesInvite } from '../utils/welcome-invite';
import { claimRouteFromSystemPath } from '../utils/claim-link';
import { hallRouteFromSystemPath } from '../utils/hall-link';
import { pairRouteFromSystemPath } from '../utils/pair-link';
import { pairInRouteFromSystemPath } from '../utils/pair-in';
import { holdStartUpLinkRoute } from '../utils/member-landing';
import { globalLinkRoute, isGlobalLink, isGlobalPath, type PhoneAtLink } from '../utils/global-link';
import { doorLinkFromSystemPath, doorLinkRoute, type DoorLink } from '../utils/open-door';
import { cardRouteFromSystemPath, isCommunityCardPath } from '../utils/community-card-link';
import { isPeekPath, peekRouteFromSystemPath } from '../utils/peek-link';
import { forumLinkFromSystemPath, forumLinkRoute, isForumPath, type ForumPhone } from '../utils/forum-link';
import { isMainTab, openScreens, tabOpened, TABS } from '../utils/root-stack';

/**
 * What the global community's link needs to know about the phone: whether it keeps a key, whether a join wizard was left
 * half done, and what the global community last answered about the key (its standing kept under a day, and whether it
 * closed the account), as the one rule reads them (utils/global-entry.ts). Read from the phone only, when such a link
 * arrives; the modules load then, not with the router.
 */
async function phoneAtLink(): Promise<PhoneAtLink> {
    const [{ loadIdentity }, { getPendingOnboarding }, { readGlobalStanding }, { accountClosedAtGlobal }] = await Promise.all([
        import('../utils/identity'),
        import('../utils/onboarding-state'),
        import('../utils/global-entry'),
        import('../utils/global-join-existing'),
    ]);
    const [identity, pending] = await Promise.all([
        loadIdentity().catch(() => null),
        getPendingOnboarding().catch(() => null),
    ]);
    const publicKey = identity?.publicKey ?? null;
    const [standing, closedHere] = await Promise.all([
        readGlobalStanding(publicKey).catch(() => 'unknown' as const),
        accountClosedAtGlobal(publicKey).catch(() => false),
    ]);
    return { account: !!identity, wizardPending: !!pending, standing, closedHere };
}

/**
 * The global community's link (utils/global-link.ts): the door for the phone as it is. Tests pass their own phone. A phone
 * that can't be read opens as from the icon (cold) or stays where it is (warm): never a guess at which door.
 */
export async function routeGlobalLink(
    initial: boolean, readPhone: () => Promise<PhoneAtLink> = phoneAtLink, nowMs: () => number = Date.now,
): Promise<string | null> {
    let phone: PhoneAtLink;
    try {
        phone = await readPhone();
    } catch {
        return initial ? '/' : null;
    }
    return globalLinkRoute(phone, initial, nowMs());
}

/**
 * A link to a door screen (utils/open-door.ts): the global community's as its own link; another community's door, with or
 * without an account, its work held for the member's tap. Read as {@link routeGlobalLink} reads the phone.
 */
export async function routeDoorLink(
    link: DoorLink, initial: boolean, readPhone: () => Promise<PhoneAtLink> = phoneAtLink, nowMs: () => number = Date.now,
): Promise<string | null> {
    let phone: PhoneAtLink;
    try {
        phone = await readPhone();
    } catch {
        return initial ? '/' : null;
    }
    return doorLinkRoute(link, phone, initial, nowMs());
}

/**
 * What a forum link needs to know about the phone (utils/forum-link.ts): the community in use, and whether the phone reads it
 * as a visitor (a guest there whose forum anyone may read: utils/forum-public.ts visitorForumHere) or as a member (a key, and
 * not a guest there), and whether a join wizard is half done (utils/onboarding-state.ts: its key and no guest mark would read as
 * a member's). Read from the phone only, when such a link arrives; the modules load then, not with the router.
 */
async function phoneAtForumLink(): Promise<ForumPhone> {
    const [{ anchorUrl }, { isGuestNode }, { loadIdentity }, { visitorForumHere }, { getPendingOnboarding }] = await Promise.all([
        import('../utils/node-post'),
        import('../utils/nodes'),
        import('../utils/identity'),
        import('../utils/forum-public'),
        import('../utils/onboarding-state'),
    ]);
    const wizardPending = !!(await getPendingOnboarding());
    const anchor = await anchorUrl();
    if (!anchor) return { anchor: null, reader: 'elsewhere', wizardPending };
    if (await isGuestNode(anchor)) return { anchor, reader: (await visitorForumHere()) ? 'visitor' : 'elsewhere', wizardPending };
    return { anchor, reader: (await loadIdentity().catch(() => null)) ? 'member' : 'elsewhere', wizardPending };
}

/**
 * A forum link, or any other path into a forum screen (utils/forum-link.ts): the named community's forum when it is the one in
 * use, else nothing new. Read as {@link routeGlobalLink} reads the phone: one that can't be read opens nothing new either.
 */
export async function routeForumLink(
    path: string, initial: boolean, readPhone: () => Promise<ForumPhone> = phoneAtForumLink,
): Promise<string | null> {
    const link = forumLinkFromSystemPath(path);
    if (!link) return initial ? '/' : null;
    let phone: ForumPhone;
    try {
        phone = await readPhone();
    } catch {
        return initial ? '/' : null;
    }
    const route = forumLinkRoute(link, phone, initial);
    if (initial && route && route !== '/') holdStartUpLinkRoute();
    return route;
}

/**
 * Intercept incoming native deep links before Expo Router matches routes: where each goes is {@link routeSystemPath}'s.
 *
 * The router opens a main tab's link on the tabs already there, whatever is over them. With no tabs open at all (a link or a
 * notice opened the app on its own screen, and nothing has left it yet) it would put them over that screen, on iOS inside its
 * sheet, so that one is opened here (utils/open-tab.ts) and the router told there is nothing new.
 */
export function redirectSystemPath(link: { path: string; initial: boolean }): string | null | Promise<string | null> {
    const overNoTabs = (route: string | null) => {
        // A link taken as it came still has its scheme (`beanpool://settings`).
        const tab = route?.replace(/^beanpool:\/\/+/, '/');
        if (link.initial || !tab || !isMainTab(tab)) return route;
        if (openScreens()?.includes(TABS) !== false) { tabOpened(tab); return route; }
        return import('../utils/open-tab').then(({ openTab }) => { openTab(tab); return null; });
    };
    const route = routeSystemPath(link);
    return route instanceof Promise ? route.then(overNoTabs) : overNoTabs(route);
}

/**
 * Hands OAuth callbacks (e.g. Google, Facebook) to the waiting sign-in without navigating, and prevents unmatched route errors.
 */
function routeSystemPath({ path, initial }: { path: string; initial: boolean }): string | null | Promise<string | null> {
    // A no-op link whose only job is to bring the app to the front, backgrounding an Android
    // Custom Tab that nothing else can close (`WebBrowser.dismissBrowser` is iOS-only).
    //
    // Normalised rather than compared literally: Android intent resolvers and deep-link
    // normalisers add trailing slashes and query strings freely, and an exact match that missed
    // would fall through and navigate to a route that does not exist — an Unmatched Route screen
    // in place of the screen the member was on, which is worse than the problem being solved.
    const foregroundPath = linkRoutePath(path);

    // Node Settings' "Back to the BeanPool app" and "View my profile" (utils/settings-return.ts). On iOS
    // Settings is an SFSafariViewController presented inside the app, which would stay on top of wherever the
    // link lands; close it. (Android: our activity coming forward already backgrounds the Custom Tab.)
    if (Platform.OS === 'ios' && isReturnFromSettings(path)) {
        WebBrowser.dismissBrowser().catch(() => {});
    }

    if (foregroundPath === 'foreground') {
        // `null` cancels navigation, which keeps the member where they were — but only makes sense
        // once something is mounted. On a cold start there is no current route to stay on, so send
        // them home rather than leaving the stack with nothing.
        return initial ? '/' : null;
    }

    // Legacy project screens deleted in Fable 5.1 §5 S6: deep links land on Commons (/(tabs)/projects).
    if (foregroundPath === 'project-detail' || foregroundPath === 'edit-project') {
        if (initial) holdStartUpLinkRoute();
        return '/(tabs)/projects';
    }

    // The web app's pairing QR, scanned with the phone's camera app (utils/pair-link.ts): the pairing screen, given the
    // whole link to read as a scan would. Before the sign-in checks below, so a pair link is never taken for a
    // provider's return. Cold start and warm alike: the screen is pushed over wherever the member is, or opens on it. On a
    // cold start the root guard is told, so its first look, before the router reports the route, doesn't land the member
    // on the tabs over it (utils/member-landing.ts holdStartUpLinkRoute).
    const pairRoute = pairRouteFromSystemPath(path);
    if (pairRoute) {
        if (initial) holdStartUpLinkRoute();
        return pairRoute;
    }
    // The other way (front doors S9): a browser's "bring my account to the phone" code opened from the camera app. The
    // screen reads the whole link with its own strict grammar and sends nothing before the member's tap (utils/pair-in.ts).
    const pairInRoute = pairInRouteFromSystemPath(path);
    if (pairInRoute) {
        if (initial) holdStartUpLinkRoute();
        return pairInRoute;
    }

    // The global community's smart link, `https://beanpool.org/global` or `beanpool://global` (utils/global-link.ts): the
    // first screen's door with no account; for one, what the phone's one rule for the global community offers it (the
    // door, the BeanPool sheet for a member, nothing for an account it closed); nothing new while a join wizard is half
    // done. It only opens a screen: the door asks before anything is signed or sent. One that carries an invite is the
    // invite's: the root layout and the first screen read the invite from the link as from any other, and the app opens
    // as from its icon (cold) or stays where it is (warm), never on a route that doesn't exist.
    if (isGlobalPath(path)) {
        if (!isGlobalLink(path)) return initial ? '/' : null;
        return routeGlobalLink(initial);
    }

    // A link straight to the door screen, `beanpool://join-open-door[?node=…]` (utils/open-door.ts): it only opens the screen.
    // With no node, or the global community's, it goes as the global link does; another community's opens its door, for an
    // account or a phone with none (whose account the door makes at Join), with the signed work held until the member taps
    // (`from=link`), never with any other param a link carried.
    const doorLink = doorLinkFromSystemPath(path);
    if (doorLink) return routeDoorLink(doorLink, initial);

    // The forum's public pages' "Open in the app", `beanpool://forum?node=…[&topic=…]` (utils/forum-link.ts, slice F7), and any
    // other path into a forum screen: never handed on, where it would open whatever sits at that path on the community in use.
    // The named community's forum when it is the one in use (a visitor's topic or tab, a member's topic or list); else nothing
    // new. Before the sign-in checks: a forum link is never a provider's return.
    if (isForumPath(path)) return routeForumLink(path, initial);

    const isAuthCallback =
        path.includes('auth/facebook') ||
        path.includes('auth/google') ||
        path.includes('auth/tiktok') ||
        path.includes('auth/instagram') ||
        path.startsWith('/auth/') ||
        path.startsWith('auth/');

    if (isAuthCallback) {
        try {
            let fullUrl = path;
            if (!path.startsWith('http://') && !path.startsWith('https://') && !path.startsWith('beanpool://')) {
                fullUrl = `https://beanpool.org${path.startsWith('/') ? '' : '/'}${path}`;
            }
            DeviceEventEmitter.emit('SSO_AUTH_CALLBACK', fullUrl);
            // `maybeCompleteAuthSession` is web-only (@platform web) and takes no url — on Android the
            // deep link broadcast above is what actually completes the sign-in. Kept for the PWA.
            WebBrowser.maybeCompleteAuthSession({ skipRedirectCheck: true });
        } catch (e) {
            console.warn('[NativeIntent] Failed to complete auth session:', e);
        }
    }

    // A sign-in provider's return (utils/auth-return.ts). The waiting sign-in takes it from the Linking event this
    // arrived on, or from the broadcast above; nothing more is needed. Navigating to app/auth/<provider> as well put a
    // screen over the one waiting for the sign-in, and every screen that reacts to navigation got a chance to disturb
    // it. So this works like the foreground link: the member stays where they are. On a cold start no sign-in can be
    // waiting, because the process that started it is gone, so the app opens as it does from its icon.
    if (isAuthReturnLink(path)) {
        return initial ? '/' : null;
    }

    // Lights-out H2: the hall poster's `beanpool://hall?at=…&for=…` (utils/hall-link.ts): the hall screen, with only the
    // fields that passed their checks. The screen asks the laptop nothing until the member taps Join.
    const hallRoute = hallRouteFromSystemPath(path);
    if (hallRoute) {
        if (initial) holdStartUpLinkRoute();
        return hallRoute;
    }

    // `beanpool://claim?node=…[&id=…][&code=…]` (utils/claim-link.ts): the claim screen, with only the fields that passed
    // their checks. The screen itself offers the claim only when that node answers that it has no owner.
    const claimRoute = claimRouteFromSystemPath(path);
    if (claimRoute) return claimRoute;

    // A post shared outside its community (front doors S6, utils/peek-link.ts): `https://<community>/?post=<id>&peek=<t>`, or
    // `beanpool://peek?node=…&post=…&peek=…` from the node's share page. The peek screen reads that one post as a visitor
    // (a member of that community on this phone is sent on to the post itself). Before the shared post below, which would
    // open it as a member's read. A `beanpool://peek` that names nothing this phone may read opens as from the icon (cold)
    // or stays where it is (warm); an https one falls through to the shared post, as before.
    const peekRouteFound = peekRouteFromSystemPath(path);
    if (peekRouteFound) {
        if (initial) holdStartUpLinkRoute();
        return peekRouteFound;
    }
    if (isPeekPath(path) && !/^https:\/\//i.test(path.trim())) return initial ? '/' : null;

    // A shared event: `https://<node>/?post=<id>` (apps/native/utils/event-extras.ts). Path "/" is what the
    // app links claim on every node host, so a link a member sends from the event screen opens the event
    // here rather than the home tab. Last, and only when `post=` is actually in the URL, so the foreground
    // link, a Settings return, an invite and an OAuth callback all keep the behaviour they had.
    // Never one that carries an invite (invite-and-share, `/?invite=…&post=…`): that link is the invite's. The friend is no member
    // yet, so it opens no post; the root layout and the first screen read the invite, and the listing opens after the join.
    const sharedPostId = linkCarriesInvite(path) ? null : postIdFromLink(path);
    if (sharedPostId) return `/post/${encodeURIComponent(sharedPostId)}`;

    // A community's bare address, `https://<community>/`, or `beanpool://community-card?node=…` from its card's Ask to join
    // (utils/community-card-link.ts, front doors S15): that community's card, member or not. Before, the bare address
    // opened the member's own Home whichever community it named. After the shared post, so a root with `?post=` (or an
    // invite) keeps its own landing. One that names no community this phone may read opens as from the icon (cold) or
    // stays where it is (warm).
    if (isCommunityCardPath(path)) {
        const cardRoute = cardRouteFromSystemPath(path);
        if (!cardRoute) return initial ? '/' : null;
        if (initial) holdStartUpLinkRoute();
        return cardRoute;
    }

    return path;
}
