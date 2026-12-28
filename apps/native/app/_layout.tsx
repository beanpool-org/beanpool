import 'fast-text-encoding';
import { useEffect, useState, useRef, type ReactElement, type ReactNode } from 'react';
import { twoParagraphs } from '../utils/alert-words';
import { Stack, useNavigationContainerRef, useRouter, useSegments, useGlobalSearchParams, ErrorBoundary } from 'expo-router';

export { ErrorBoundary };
import * as Linking from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import { LogBox, AppState, AppStateStatus, View, TextInput, Platform, StyleSheet, DeviceEventEmitter, Keyboard, BackHandler, I18nManager } from 'react-native';
import { Alert } from '../utils/keyboard-alert';
import { MAX_FONT_SCALE } from '../constants/responsive';
import { registerPillarSync } from '../services/background-task';
import { forgetSyncCursors, requestSync } from '../services/pillar-sync';
import { startWebSocketSync, stopWebSocketSync } from '../services/ws-client';
import { askOtherCommunitiesNow, registerPushInPickedLanguage, retryPushRegistrations, setupNotificationResponseHandler, showBadgeSum } from '../services/push-notifications';
import { registerWhenNotificationsAllowed } from '../utils/notification-permission';
import { initDB, clearDB, redeemInvite, pushProfileToServer } from '../utils/db';
import { normaliseInviteCode, extractInviteToken, deepLinkNodeOrigin, isLinkWithoutInvite } from '../utils/invite-parser';
import { parseRekeyLink } from '../utils/rekey-redeem';
import { shouldBlockCleartextNodeUrl, UnsafeNodeAddressError } from '../utils/node-url';
import { followRekeyedBlocks, REPORTS_NOT_SENT_EVENT, retryPendingReports, syncBlocks } from '../utils/blocklist';
import { tellReportsNotSent } from '../utils/reports-not-sent';
import { loadIdentity } from '../utils/identity';
import { presentLeaveStatements } from '../utils/push-leave';
import { markNoticeShown } from '../utils/sync-notices';
import { PushNoticeWarning } from '../components/PushNoticeWarning';
import { IdentityProvider, useIdentity } from './IdentityContext';
import { NodeStatusProvider, useNodeStatus } from './NodeStatusContext';
import { getPendingOnboarding, subscribePendingOnboarding, wizardHold } from '../utils/onboarding-state';
import { forgetRetiredKeys } from '../utils/retired-keys';
import { holdInvite } from '../utils/held-invite';
import { forgetKnockKey } from '../utils/knock-key';
import { inviteLinkToWelcome } from '../utils/waiting-to-join';
import { listenForScannedInvites } from '../utils/scanned-invite';
import { postRoute, takePostAfterJoin } from '../utils/post-after-join';
import { setupRedirect, isAuthReturnLink } from '../utils/auth-return';
import { lookingAroundHere } from '../utils/look-around';
import { DEFAULT_MEMBER_LANDING, guestRedirect, memberRedirect, takeOpenAfterLanding } from '../utils/member-landing';
import { notRecognisedStays } from '../utils/mismatch-plan';
import { ThemeProvider, useTheme } from './ThemeContext';
import { DrawnAsSheetContext, SheetBar } from '../components/ChatStatusBar';
import { drawnAsSheet, sheetItself, type StackStateLike } from '../utils/screen-showing';
import { DrawnInLanguage, LanguageProvider, useWords, whenLanguagePicked } from '../components/LanguageProvider';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import appConfig from '../app.json';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import PatternBackground from '../components/PatternBackground';
import { ThemeProvider as NavThemeProvider, DefaultTheme as NavDefaultTheme, DarkTheme as NavDarkTheme } from '@react-navigation/native';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { appLockLocks } from '../utils/LocalAuth';
import { createReturnLock, unlockWithPhoneLock } from '../utils/return-lock';
import { setAppCovered, setAppLocked, setAppLockLaunchDecided, setAppUnlockAction, useAppLockScreen, whenAppShows } from '../utils/app-lock-screen';
import { AppLockSurface, installLockCovers } from '../components/AppLock';
import { installPopUpBars } from '../components/PopUpBar';
import { closeInAppBrowserForLock } from '../utils/app-lock-browser';
import { installNodeRequestSigning } from '../utils/node-request-signing';
import { sweepPrintedPdfs } from '../utils/recovery-kit';
import { sweepKeptBreakGlassCode } from '../utils/break-glass';
import { anchorUrl as getAnchorUrl } from '../utils/node-post';
import { appVersionHeaderValue } from '../utils/force-update';
import ForceUpdateBlock from '../components/ForceUpdateBlock';
import { communitySwitched } from '../utils/community-switch';
import { whileCommunityMoves, writeCommunityAddress } from '../utils/community-move-lock';
import { linkLanding } from '../utils/community-index';
import { communityRecordsReady } from '../utils/community-record';
import { switchPhoneTo } from '../utils/reconnect';
import { fetchMembership } from '../utils/membership-probe';
import { takeHoldsToShow, vaultHoldsAtOpen } from '../utils/vault';
import { loadPendingCommunityRestore } from '../utils/community-recovery';
import { retryCommunityRemovals } from '../utils/vault-move';
import { attestOwnRekeys, declineRekey, operatorContact, rekeyToAsk } from '../utils/key-succession';
import { isUnlockLink } from '../utils/takeover-unlock';
import { isPairLink } from '../utils/pair-link';
import { isPairInLink } from '../utils/pair-in';
import { isGlobalLink } from '../utils/global-link';
import { doorLinkFromSystemPath } from '../utils/open-door';
import { isCommunityCardPath } from '../utils/community-card-link';
import { isPeekPath } from '../utils/peek-link';
import { openPlace, openTab, startTabs } from '../utils/open-tab';
import { readRootStackFrom } from '../utils/root-stack';
import * as WebBrowser from 'expo-web-browser';
import { postIdFromInviteLink, requestsClearedNotice, t } from '@beanpool/core';
import { settingsLineWords } from '../components/settings/settings-lines';
import { welcomeLineWords } from '../components/welcome/welcome-lines';
import { failedTitle } from '../components/signed-request-lines';
import { rekeyPromptWords } from '../components/shell-lines';

// Complete any pending browser-based auth sessions (e.g. OAuth redirects)
try {
    WebBrowser.maybeCompleteAuthSession();
} catch {}

LogBox.ignoreLogs(['ProgressBarAndroid', 'Clipboard', 'PushNotificationIOS', 'has been extracted', 'No route named "apple-probe"', 'No route named "google-probe"']);

// Forward-compatible read signing (SRV-2/SRV-4): sign GET requests to the anchor
// node so read-auth can be enforced server-side later without another app-store
// release. Installed at module load, before any component renders or fetches.
// Every request to the anchor also names this build (X-BeanPool-App), so the community
// can count who runs what before it raises its floor (utils/force-update.ts).
installNodeRequestSigning({ appVersionHeader: appVersionHeaderValue(appConfig.expo.version, Platform.OS) });
// A member's pick of a language tells the community at once, for its pushes (services/push-notifications.ts).
whenLanguagePicked(registerPushInPickedLanguage);

// Left to right in every language until the RTL audit (translation design §2.5 rule 3): an Arabic, Urdu or Persian
// phone sees a straight app, not a half-mirrored one. plugins/withAppLanguages.js also turns Android's supportsRtl off,
// which holds from the first launch; this holds on iOS and from the next launch wherever it was on.
try { I18nManager.allowRTL(false); I18nManager.forceRTL(false); } catch { /* an older module: nothing mirrored */ }

// Cap OS font scaling app-wide so enlarged system fonts (common on low-end
// devices in our target markets) can't shatter row layouts.
//
// NOTE: React 19 removed `defaultProps` on functional components, and modern
// React Native Text/TextInput are plain functional components without a `.render`
// method, so legacy overrides are silent no-ops. We intercept the exports on
// the mutable `react-native` module object, wrapping them with `React.forwardRef`
// to automatically inject the `maxFontSizeMultiplier` prop unless overridden.
const RN = require('react-native');
const React = require('react');

const OriginalText = RN.Text;
const OriginalTextInput = RN.TextInput;

const PatchedText = React.forwardRef((props: any, ref: any) => {
    const maxFontSizeMultiplier = props.maxFontSizeMultiplier !== undefined
        ? props.maxFontSizeMultiplier
        : MAX_FONT_SCALE;
    return React.createElement(OriginalText, { ...props, ref, maxFontSizeMultiplier });
});
Object.assign(PatchedText, OriginalText);

const PatchedTextInput = React.forwardRef((props: any, ref: any) => {
    const maxFontSizeMultiplier = props.maxFontSizeMultiplier !== undefined
        ? props.maxFontSizeMultiplier
        : MAX_FONT_SCALE;
    return React.createElement(OriginalTextInput, { ...props, ref, maxFontSizeMultiplier });
});
Object.assign(PatchedTextInput, OriginalTextInput);

Object.defineProperty(RN, 'Text', {
    configurable: true,
    enumerable: true,
    get() {
        return PatchedText;
    }
});

Object.defineProperty(RN, 'TextInput', {
    configurable: true,
    enumerable: true,
    get() {
        return PatchedTextInput;
    }
});

// App Lock's lock screen inside every pop-up (Modal), each of which is its own window above this layout, and every
// Alert's buttons waiting for the unlock: components/AppLock.tsx. Same mechanism as Text above.
installLockCovers(RN);
// An iPhone's clock over a full-screen pop-up follows the drawn theme: components/PopUpBar.tsx. The same way.
installPopUpBars(RN);

// The wallpaper is drawn INSIDE every pushed screen, not only behind the navigator.
//
// It started out behind the navigator alone, with each screen left transparent so it could
// show through. That made screens see-through during a push as well: the chat list stayed
// visible underneath the chat opening over it (reported as "an overlap of the screens"),
// and drawing both at once made the push feel slow. Giving each screen its own copy of the
// wallpaper makes it opaque again -- the incoming screen hides the outgoing one -- while
// keeping the doodles on every page.
//
// Page sheets opt out: they are MEANT to reveal the screen below as they slide up, and they
// already fill themselves with the tile's ground colour (sheetOptions). Reading that off the
// resolved options rather than a list of route names keeps this in step on its own.
//
// Keep the branch keyed on something FIXED per route. The two arms return different trees, so a
// route that changed its presentation while mounted (a setOptions call on a later render) would
// remount and lose its state. Nothing does that today.
//
// Every screen draws App Lock's lock screen inside itself too (components/AppLock.tsx): on an
// iPhone a sheet, and any screen pushed from one, is presented above this layout's own, so the
// lock screen drawn around the navigator below never covered it.
function patternScreenLayout({ options, children, route, navigation }: {
    options: { presentation?: string };
    children: ReactNode;
    route: { key: string };
    navigation: { getState: () => StackStateLike | undefined };
}): ReactElement {
    if (options.presentation && options.presentation !== 'card') {
        // A sheet itself: on an iPhone its bar is over the dimmed screen behind, so light in every theme. The bar comes after
        // the screen, so it is over one the screen sets as it mounts.
        const ownSheet = Platform.OS === 'ios' && sheetItself(navigation.getState(), route.key);
        return (
            <AppLockSurface>
                <DrawnAsSheetContext.Provider value={ownSheet}>
                    {children}
                    {ownSheet && <SheetBar />}
                </DrawnAsSheetContext.Provider>
            </AppLockSurface>
        );
    }
    // A plain screen pushed over a sheet is a sheet too on an iPhone, and its status bar sits over the header behind: light
    // here, whether the screen sets a bar (components/ChatStatusBar.tsx reads this) or none. Android has no sheets.
    const asSheet = Platform.OS === 'ios' && drawnAsSheet(navigation.getState(), route.key);
    return (
        <AppLockSurface>
            <DrawnAsSheetContext.Provider value={asSheet}>
                <View style={{ flex: 1 }}>
                    <PatternBackground />
                    {children}
                </View>
                {asSheet && <SheetBar />}
            </DrawnAsSheetContext.Provider>
        </AppLockSurface>
    );
}

/** "Not me" on the re-key prompt: nothing is signed, and the admins' contact is offered when the owner publishes one. */
async function tellAdminsNotMe(nodeUrl: string): Promise<void> {
    const { email, phone } = await operatorContact(nodeUrl);
    Alert.alert(t('Nothing was confirmed'), t("If you didn't ask for a new key, tell this community's admins: someone else may have moved your account."), [
        { text: t('Close'), style: 'cancel' },
        ...(email ? [{ text: t('Email the admins'), onPress: () => { Linking.openURL(`mailto:${email}`).catch(() => {}); } }] : []),
        ...(phone ? [{ text: t('Call the admins'), onPress: () => { Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`).catch(() => {}); } }] : []),
    ]);
}

function RootLayoutNav() {
    const { identity, isLoading: identityLoading } = useIdentity();
    // Loading until the account AND the language are known: the navigator is drawn only once the language has settled
    // (DrawnInLanguage below), and nothing here routes or opens a link before it is there.
    const { settled: languageSettled } = useWords();
    const isLoading = identityLoading || !languageSettled;
    const { recognition, nodeUrl, recheck } = useNodeStatus();
    // The latest recheck, for a tapped notice that moves the phone to another community (services/push-notifications.ts).
    const recheckRef = useRef(recheck);
    recheckRef.current = recheck;
    const { theme, colors } = useTheme();
    const segments = useSegments();
    const router = useRouter();
    const [deepLinkUrl, setDeepLinkUrl] = useState<string | null>(null);
    const isComponentMounted = useRef(true);
    const returnLock = useRef<ReturnType<typeof createReturnLock> | null>(null);
    const recoveryNavPrompted = useRef(false); // NAT-20: one-shot guard for the recovery confirmation
    const recoveryPromptWait = useRef<(() => void) | null>(null); // it waits for the app to show (whenAppShows)
    // Each look of the guard with no identity: only the latest one's answer about looking around is acted on.
    const noKeyGuardTurn = useRef(0);

    // App Lock's lock screen and cover are one value for the whole app (utils/app-lock-screen.ts): every screen and pop-up
    // draws them inside itself, not only this layout.
    const lockScreen = useAppLockScreen();
    const [appLockChecked, setAppLockChecked] = useState(false);

    // null = not yet loaded; false = none; 'wizard' = a join wizard was interrupted after the
    // keypair was created but before the invite was redeemed. While set, the
    // identity is a stranger to every node BY DESIGN — route back into the
    // wizard, never to node-mismatch (see utils/onboarding-state.ts).
    // 'claim' = that wizard is a claim whose answer is not in (onboarding-state.ts claimInFlight): the claim screen
    // stays too, so the node can say whether the claim landed. 'door' = a join at another community's open door that has
    // not finished (onboarding-state.ts doorJoinOut): the door screen stays too, for the same reason.
    const [pendingOnboarding, setPendingOnboardingFlag] = useState<false | 'wizard' | 'claim' | 'door' | null>(null);
    // null = not yet read; true = no community in use (`beanpool_anchor_url`). With an identity and no wizard, that is an
    // account that is a member nowhere, waiting to be let in (utils/waiting-to-join.ts, slice S3): held on welcome's
    // waiting mode, never sent on to the tabs. Read with the record, again when the account changes and at every new
    // screen (a join or a wipe moves the community without telling the record), and once more before the guard moves a
    // screen for it.
    const [noCommunity, setNoCommunity] = useState<boolean | null>(null);
    const refreshHold = useRef<() => void>(() => {});
    useEffect(() => {
        let mounted = true;
        const refresh = () => {
            getPendingOnboarding().then((p) => {
                if (!mounted) return;
                setPendingOnboardingFlag(wizardHold(p));
            });
            AsyncStorage.getItem('beanpool_anchor_url')
                .then((anchor) => { if (mounted) setNoCommunity(!anchor); })
                .catch(() => { if (mounted) setNoCommunity(false); });
        };
        refreshHold.current = refresh;
        // Keys older builds left that nothing reads (conversion code, log row CUT3: utils/retired-keys.ts).
        void forgetRetiredKeys();
        refresh();
        const unsubscribe = subscribePendingOnboarding(refresh);
        return () => { mounted = false; unsubscribe(); };
    }, []);
    const rootSegment = (segments as string[])[0];
    useEffect(() => { refreshHold.current(); }, [identity?.publicKey, rootSegment]);
    // The phone has a community and no wizard part-way: a key a knock made has joined one, so its words are an established
    // account's from here, read behind the phone's lock (utils/knock-key.ts). Both read again here, never taken from the
    // flags alone: a knock from a phone that was looking around global removes the look's community as its key arrives,
    // and the flags catch up a moment later.
    useEffect(() => {
        if (!identity || noCommunity !== false || pendingOnboarding !== false) return;
        let alive = true;
        Promise.all([getPendingOnboarding(), AsyncStorage.getItem('beanpool_anchor_url')])
            .then(([record, anchor]) => { if (alive && anchor && !record) void forgetKnockKey(); })
            .catch(() => {});
        return () => { alive = false; };
    }, [identity?.publicKey, noCommunity, pendingOnboarding]);

    const triggerUnlock = async () => {
        const success = await unlockWithPhoneLock(t('Unlock BeanPool'));
        if (success) {
            setAppLocked(false);
        }
    };

    // Unlock App, on whichever screen or pop-up the member sees the lock screen.
    useEffect(() => {
        setAppUnlockAction(() => { triggerUnlock(); });
        return () => setAppUnlockAction(null);
    }, []);

    // With no account on the phone there is nothing to lock.
    useEffect(() => {
        if (!identity) setAppLocked(false);
    }, [identity]);

    // While the lock screen shows: the keyboard goes, so nothing typed lands in a field under it, and Android's back button
    // moves nothing behind it. Registered as it goes up, so it is asked before the navigator's own. An iPhone's in-app
    // browser (node Settings from Manage) sits above anything the app draws, so it is closed as the lock screen goes up;
    // never for the cover, so a short switch away keeps it open (utils/app-lock-browser.ts).
    useEffect(() => {
        if (lockScreen !== 'lock') return;
        closeInAppBrowserForLock();
        Keyboard.dismiss();
        const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
        return () => sub.remove();
    }, [lockScreen]);

    // Once at start: a recovery kit PDF left in expo-print's folder by an app killed mid-share (utils/recovery-kit.ts), and
    // the unlocked contacts file a Save a copy left in the cache the same way (utils/use-contacts.ts; loaded when used).
    useEffect(() => { void sweepPrintedPdfs(); }, []);
    useEffect(() => { void import('../utils/use-contacts').then((m) => m.sweepContactsFile()).catch(() => {}); }, []);

    // At start (and for a new identity): the copy of a break-glass code an older app offered to keep on this phone, which
    // nothing reads back and this app no longer makes (utils/break-glass.ts, #1531). Conversion code, log row CUT3.
    useEffect(() => {
        const publicKey = identity?.publicKey;
        if (!publicKey) return;
        void getAnchorUrl().then((url) => sweepKeptBreakGlassCode(url, publicKey)).catch(() => {});
    }, [identity?.publicKey]);

    // Check on startup
    useEffect(() => {
        async function checkAppLock() {
            const enabled = await appLockLocks();
            if (enabled && identity) {
                setAppLocked(true);
                const success = await unlockWithPhoneLock(t('Unlock BeanPool'));
                if (success) {
                    setAppLocked(false);
                }
            }
            setAppLockChecked(true);
            setAppLockLaunchDecided();
        }
        checkAppLock();
    }, [identity]);

    // Check when returning to foreground (15 seconds away). Time the phone's own lock prompt was open is not time away, so
    // a slow prompt is never followed by a second one: utils/return-lock.ts. It covers the app as it leaves, too, so the
    // app switcher shows nothing of the member's.
    useEffect(() => {
        if (!returnLock.current) returnLock.current = createReturnLock(setAppLocked, setAppCovered, () => t('Unlock BeanPool'));
        const onChange = returnLock.current;
        const sub = AppState.addEventListener('change', (next) => {
            onChange(next, !!identity);
        });
        return () => sub.remove();
    }, [identity]);

    // Set up deep-link listeners for both cold starts and warm starts
    useEffect(() => {
        let active = true;

        // 1. Cold start deep link
        Linking.getInitialURL().then(url => {
            if (active && url) {
                setDeepLinkUrl(url);
            }
        });

        // 2. Warm start deep link (app in background/foreground)
        const subscription = Linking.addEventListener('url', ({ url }) => {
            if (active && url) {
                setDeepLinkUrl(url);
            }
        });

        return () => {
            active = false;
            subscription.remove();
        };
    }, []);

    // 3. An invite scanned inside the app by a phone in a community (Find's Scan a code, utils/scanned-invite.ts): read
    // below as the same invite opened as a link is, "Switch Nodes?" and all, never put on welcome for the guard to drop.
    useEffect(() => listenForScannedInvites(url => setDeepLinkUrl(url)), []);

    // Process incoming deep links (multi-node support and onboarding redirects)
    useEffect(() => {
        if (isLoading || !deepLinkUrl) return;

        const currentUrl = deepLinkUrl;
        // Immediately clear state to prevent double execution or infinite loops
        setDeepLinkUrl(null);

        // Ignore OAuth authentication callback deep links (sign-in: utils/sso-signin.ts; the Pulse: pulse-oauth.ts).
        // Android's https://beanpool.org/auth/... returns too: read as an invite, Facebook's cancel was the code
        // INV-FACE-BOOK, which offered "Switch Nodes?" or put a new welcome over the screen waiting for the sign-in.
        if (isAuthReturnLink(currentUrl) || currentUrl.includes('/auth/instagram') || currentUrl.includes('/auth/tiktok')) {
            return;
        }
        // "Take over with this phone" (app/unlock-keys.tsx) is routed by expo-router. Not an invite: its server address
        // would otherwise make extractInviteToken read the path's last part ("unlock-keys") as an invite code.
        if (isUnlockLink(currentUrl)) return;
        // The web app's pairing QR opened from the camera app: routed to app/pair-device.tsx by +native-intent.ts. Not an
        // invite: its `node=` host could otherwise be read as one (extractInviteToken looks for BP-xxxx-xxxx anywhere).
        if (isPairLink(currentUrl)) return;
        // The other way's code (front doors S9, a browser bringing its account to this phone): routed to app/pair-in.tsx
        // by +native-intent.ts. Not an invite, for the same reason.
        if (isPairInLink(currentUrl)) return;
        // The global community's link (utils/global-link.ts): routed to a door by +native-intent.ts. Not an invite. One that
        // carries an invite is not this, and goes on below as an invite.
        if (isGlobalLink(currentUrl)) return;
        // A link to the door screen, `beanpool://join-open-door[?node=…]` (utils/open-door.ts): routed by +native-intent.ts,
        // which drops every param but the address. Not an invite: with an address in it, extractInviteToken would read the
        // route's name as one ("JOIN-OPEN-DOOR"), offer "Switch Nodes?" to the link's address, or put a welcome with that
        // "invite" over the first screen (PR #2131 review).
        if (doorLinkFromSystemPath(currentUrl)) return;
        // A community's card, its bare address or `beanpool://community-card?node=…` (utils/community-card-link.ts, front
        // doors S15): routed by +native-intent.ts. Not an invite: extractInviteToken reads the route's name as one
        // ("COMMUNITY-CARD"), as it did the door screen's.
        if (isCommunityCardPath(currentUrl)) return;
        // A post shared outside its community, `https://<community>/?post=…&peek=…` or `beanpool://peek?…` (utils/peek-link.ts,
        // front doors S6): routed by +native-intent.ts to the peek screen. Never an invite.
        if (isPeekPath(currentUrl)) return;

        // A re-key code's link (the dashboard's QR, `https://<node>/?rekey=RK-…`): its own screen, never an invite
        // (app/rekey-code.tsx; utils/rekey-redeem.ts parseRekeyLink refuses an address that isn't plain host[:port]).
        if (parseRekeyLink(currentUrl)?.community) {
            if (isComponentMounted.current) router.push({ pathname: '/rekey-code', params: { link: currentUrl } });
            return;
        }

        // Any other link that carries no invite (a chat's `beanpool://chat/<id>?community=…`, walk 147): never an invite.
        if (isLinkWithoutInvite(currentUrl)) return;

        const inviteToken = extractInviteToken(currentUrl);
        // Valid invite tokens must be present, and not be full HTTP URLs or paths
        if (!inviteToken || inviteToken.startsWith('http') || inviteToken.includes('/') || inviteToken.length < 5) {
            return;
        }
        const parsedCode = normaliseInviteCode(inviteToken);
        // The listing an invite-and-share link was sent from (core postIdFromInviteLink: an id, and only beside an invite), opened
        // once the friend has joined. Nothing about it is read, shown or asked before then.
        const linkPostId = postIdFromInviteLink(currentUrl);
        // Joined here with this tap: Home first, then the listing over it, as a shared listing opens. A post this member can't see
        // opens nothing (app/post/[id].tsx), with no error.
        const openLinkedPost = () => {
            const route = postRoute(linkPostId);
            if (route && isComponentMounted.current) router.push(route as any);
        };

        // Parse node origin / server address from deep link. An address that isn't plain host[:port] (a login, a
        // backslash: utils/node-url.ts) is refused outright: on iOS it reaches another host than it names, and every
        // signature the phone made there would be bound to the name, not to the host it went to.
        let extractedNodeOrigin: string | null;
        try {
            extractedNodeOrigin = deepLinkNodeOrigin(currentUrl, () => {
                const rawServer = Linking.parse(currentUrl).queryParams?.server;
                return typeof rawServer === 'string' ? rawServer : Array.isArray(rawServer) ? rawServer[0] : undefined;
            });
        } catch (e) {
            if (e instanceof UnsafeNodeAddressError) {
                // The phone's refusal of the address (utils/node-url.ts), in the member's language.
                Alert.alert(t('Invite not opened'), settingsLineWords(e.message));
                return;
            }
            throw e;
        }

        // NAT-21 / NAT-4: never act on a deep-link node origin that would be
        // cleartext to a PUBLIC host — a malicious `beanpool://` link (the scheme
        // is unverifiable/claimable by any app) could point us at an MITM-able
        // node. LAN/private cleartext origins are still allowed.
        if (extractedNodeOrigin && shouldBlockCleartextNodeUrl(extractedNodeOrigin)) {
            console.warn('[DeepLink] Ignoring cleartext-public node origin from deep link:', extractedNodeOrigin);
            extractedNodeOrigin = null;
        }

        const routeToWelcomeWithInvite = () => {
            if (!isComponentMounted.current) return;
            // Kept on the phone until it is redeemed (utils/held-invite.ts): a warm start's link opens a NEW welcome with no
            // params, after this has set them on the old one, and the code was lost (Damo, 9 Nov).
            void holdInvite(AsyncStorage, { invite: parsedCode, server: extractedNodeOrigin, post: linkPostId });
            const rootSegment = (segments as string[])[0];
            if (rootSegment === 'welcome') {
                router.setParams({
                    invite: parsedCode,
                    server: extractedNodeOrigin || undefined,
                    post: linkPostId || undefined,
                    t: Date.now().toString()
                });
            } else {
                router.replace({
                    pathname: '/welcome',
                    params: {
                        invite: parsedCode,
                        server: extractedNodeOrigin || undefined,
                        post: linkPostId || undefined,
                        t: Date.now().toString()
                    }
                });
            }
        };

        // Case 1: No active identity (New user onboarding or completely wiped DB)
        if (!identity) {
            routeToWelcomeWithInvite();
            return;
        }

        // Case 2: User has active identity (Logged in)
        AsyncStorage.getItem('beanpool_anchor_url').then(async current => {
            if (!isComponentMounted.current) return;

            // Half-finished join wizard: the identity exists on-device but was
            // never registered with any node, so a fresh invite should flow into
            // the wizard like a new user's — not the member node-switch dialogs.
            // So does a phone in no community (waiting to be let in, slice S3, or a wipe that kept the key): the invite step
            // joins with its key and the wizard shows the 12 words a knock's key has never shown (utils/waiting-to-join.ts).
            if (inviteLinkToWelcome({ record: await getPendingOnboarding(), anchorUrl: current })) {
                routeToWelcomeWithInvite();
                return;
            }

            // Any address of a community the phone has opens that community, at the address the phone uses for it (addresses
            // S5, §3.6): the community in front is no "switch", and another kept one gets no second row.
            await communityRecordsReady();
            const landing = extractedNodeOrigin ? linkLanding(extractedNodeOrigin, current) : null;
            const targetOrigin = landing?.kind === 'in-use' ? current : landing?.kind === 'kept' ? landing.using : (extractedNodeOrigin || current);
            if (!targetOrigin) return;

            if (current !== targetOrigin) {
                setTimeout(() => {
                    if (!isComponentMounted.current) return;
                    Alert.alert(
                        t('Switch Nodes?'),
                        t('You have been invited to a community node at {address}. Would you like to switch your active connection to this node and redeem your invite code?', { address: targetOrigin }),
                        [
                            { text: t('Cancel'), style: 'cancel' },
                            {
                                text: t('Switch & Join'),
                                onPress: () => {
                                    // The one switch (reconnect.ts switchPhoneTo: the move lock, the record, the copy, the
                                    // address, and the update screen's block, which was the community left's).
                                    switchPhoneTo(targetOrigin)
                                        .then(async () => {
                                            if (!isComponentMounted.current) return;
                                            
                                            // Redeem!
                                            const redeemRes: any = await redeemInvite(parsedCode, identity?.callsign || 'Unknown', identity);

                                            // Fetch and save new node details
                                            let joinedName = targetOrigin;
                                            try {
                                                const healthRes = await fetch(`${targetOrigin}/api/community/health`, { method: 'GET' });
                                                if (healthRes.ok) {
                                                    const healthData = await healthRes.json();
                                                    const remoteName = healthData.nodeName || healthData.name || targetOrigin;
                                                    joinedName = remoteName;
                                                    const cType = healthData.currency?.type || 'image';
                                                    const cVal = healthData.currency?.value || 'bean';
                                                    const { addSavedNode } = await import('../utils/nodes');
                                                    await addSavedNode(targetOrigin, remoteName, cType, cVal);
                                                }
                                            } catch (e) {
                                                console.warn('Failed to fetch node details for saving in deep link', e);
                                            }

                                            // A first local join by a tapped link: their listings can follow, as after any join (utils/bring-listings.ts).
                                            await import('../utils/bring-listings')
                                                .then((bring) => bring.noteBringOffer({ publicKey: identity.publicKey, from: current, to: targetOrigin, name: joinedName, alreadyMember: !!redeemRes?.alreadyMember }))
                                                .catch(() => {});

                                            if (redeemRes?.alreadyMember) {
                                                Alert.alert(t("You're already in! 🫘"), t('Switched active node to {address}. You are already a registered member!', { address: targetOrigin }));
                                            } else {
                                                Alert.alert(t('Success'), t('Node switched and invite redeemed successfully!'));
                                            }
                                            // Publish the profile to the newly-joined node up front. Its photo is this
                                            // community's own only: one picked for it that is still waiting. A picture
                                            // chosen in another community is never sent here (Profile S2), so the
                                            // marketplace asks for a photo in a fresh community, as it should.
                                            pushProfileToServer().catch(() => {});
                                            requestSync().catch(console.error);
                                            // Its DMs reach this phone from now on (utils/push-registrations.ts).
                                            void retryPushRegistrations();
                                            // Refresh membership for the new node before routing, so a stale
                                            // 'stranger' verdict can't bounce us to the wrong-node screen.
                                            await recheck();
                                            startTabs('/(tabs)');
                                            openLinkedPost();
                                        })
                                        .catch(err => {
                                            const errStr = err?.message || String(err);
                                            if (errStr.includes('already been used') || errStr.includes('already used')) {
                                                Alert.alert(
                                                    t('Invite Already Used'),
                                                    t('This invite code has already been redeemed. If you are setting up on a new device, would you like to recover your account using your seed phrase?'),
                                                    [
                                                        { text: t('Cancel'), style: 'cancel' },
                                                        {
                                                            text: t('Recover Account'),
                                                            onPress: () => router.replace({ pathname: '/welcome', params: { mode: 'recover' } })
                                                        }
                                                    ]
                                                );
                                            } else {
                                                // redeemInvite's own sentences in the member's language, as the invite join says
                                                // them; the node's words as given. A lost answer's line says they may have
                                                // joined: its title says no answer, never "Redemption Failed" (failedTitle).
                                                const line = welcomeLineWords(errStr);
                                                Alert.alert(failedTitle(line, t('Redemption Failed')), line);
                                            }
                                        });
                                }
                            }
                        ]
                    );
                }, 200);
            } else {
                // Same-node deep link check (Guest mode or stale launch URL)
                const showUnregisteredMemberDialog = () => {
                    setTimeout(() => {
                        if (!isComponentMounted.current) return;
                        Alert.alert(
                            t('Active Connection Invite'),
                            t('You scanned an invite for your active community ({address}). How would you like to proceed?', { address: targetOrigin }),
                            [
                                { text: t('Cancel'), style: 'cancel' },
                                {
                                    text: t('Wipe & Join Fresh'),
                                    style: 'destructive',
                                    onPress: () => {
                                        Alert.alert(
                                            t('Confirm Wipe'),
                                            t('This will permanently delete your local database and transaction cache for this community. Your key will be preserved, and you will be routed back to the welcome screen to register with this invite.'),
                                            [
                                                { text: t('Cancel'), style: 'cancel' },
                                                {
                                                    text: t('Wipe'),
                                                    style: 'destructive',
                                                    onPress: async () => {
                                                        try {
                                                            const { forgetCommunityPush } = await import('../utils/account-leaves-phone');
                                                            await forgetCommunityPush(identity, targetOrigin, async () => {
                                                                // A member move (utils/community-move-lock.ts): the copy cleared and the address taken off, in one move.
                                                                await whileCommunityMoves(async (held) => {
                                                                    await clearDB();
                                                                    // Its cursors go with the copy (a held posts read among them), so the rejoin reads it whole.
                                                                    await forgetSyncCursors();
                                                                    await writeCommunityAddress(held, null);
                                                                });
                                                                // No community on the phone: the update screen's block comes down.
                                                                communitySwitched();
                                                                const { removeSavedNode } = await import('../utils/nodes');
                                                                await removeSavedNode(targetOrigin);
                                                            });
                                                            router.replace({ pathname: '/welcome', params: { invite: parsedCode, server: targetOrigin, post: linkPostId || undefined } });
                                                        } catch (err: any) {
                                                            Alert.alert(t('Wipe Failed'), err.message);
                                                        }
                                                    }
                                                }
                                            ]
                                        );
                                    }
                                },
                                {
                                    text: t('Join Node'),
                                    onPress: () => {
                                        redeemInvite(parsedCode, identity?.callsign || 'Unknown', identity)
                                            .then(async (redeemRes: any) => {
                                                if (redeemRes?.alreadyMember) {
                                                    Alert.alert(t("You're already in! 🫘"), t('Your connection is active and registered.'));
                                                } else {
                                                    Alert.alert(t('Success'), t('Invite redeemed! Your connection is registered.'));
                                                }
                                                // Publish the profile to this node up front, as above: no photo chosen elsewhere.
                                                pushProfileToServer().catch(() => {});
                                                requestSync().catch(console.error);
                                                await recheck();
                                                startTabs('/(tabs)');
                                                openLinkedPost();
                                            })
                                            .catch(err => {
                                                const errStr = err?.message || String(err);
                                                if (errStr.includes('already been used') || errStr.includes('already used')) {
                                                    Alert.alert(
                                                        t('Invite Already Used'),
                                                        t('This invite code has already been redeemed. If you are setting up on a new device, would you like to recover your account using your seed phrase?'),
                                                        [
                                                            { text: t('Cancel'), style: 'cancel' },
                                                            {
                                                                text: t('Recover Account'),
                                                                onPress: () => router.replace({ pathname: '/welcome', params: { mode: 'recover' } })
                                                            }
                                                        ]
                                                    );
                                                } else {
                                                    // As above: redeemInvite's own sentences worded, the node's as given, and a
                                                    // lost answer's title says no answer (failedTitle).
                                                    const line = welcomeLineWords(errStr);
                                                    Alert.alert(failedTitle(line, t('Redemption Failed')), line);
                                                }
                                            });
                                    }
                                }
                            ]
                        );
                    }, 200);
                };

                // Signed by the key (utils/membership-probe.ts): the community answers only its own key.
                fetchMembership(targetOrigin, identity)
                    .then(res => res.ok ? res.json() : null)
                    .then(data => {
                        if (!isComponentMounted.current) return;
                        const isMember = !!(data && data.isMember);
                        if (isMember) {
                            console.log('[DeepLink] User is already an active member of current node.');
                            Alert.alert(t("You're already in! 🫘"), t('You are already an active, registered member of this community.'));
                            return;
                        }
                        showUnregisteredMemberDialog();
                    })
                    .catch(err => {
                        console.warn('Failed to check membership on same-node deep link', err);
                        if (!isComponentMounted.current) return;
                        // Active node already saved & connected locally - show already in toast
                        console.log('[DeepLink] Active node locally connected.');
                        Alert.alert(t("You're already in! 🫘"), t('You are already connected to this community.'));
                    });
            }
        });
    }, [deepLinkUrl, identity, isLoading]);

    useEffect(() => {
        if (isLoading) return;
        const root = (segments as string[])[0];
        // A look about looking around still out is for the screen before this one: its answer is dropped.
        const guardTurn = ++noKeyGuardTurn.current;

        // If we have no identity, the only screens that make sense are the
        // welcome flow and the guardian-recovery screen. Guardian recovery runs
        // on a fresh device that holds no local identity yet — the screen mints
        // the new identity itself at the "Submit Request" step — so it must be
        // reachable without one. So are the claim screen, whose claim makes the
        // account, and another community's open door, whose join makes it. Any
        // other route → back to welcome (utils/auth-return.ts, `setupRedirect`).
        // Unless the phone is looking around the global community as a
        // visitor, chosen on the first screen (slice S12, utils/look-around.ts):
        // then its screens stay, and one that needs a key opens the door, where
        // the key is made at Join. Another community's door and a community's
        // card stay ahead of that, looking around or not.
        if (!identity) {
            const to = setupRedirect(segments, { hasIdentity: false, pendingOnboarding: false });
            if (to) {
                setTimeout(() => {
                    void lookingAroundHere().then((looking) => {
                        // A later look of the guard (the screen moved, an account arrived) decides instead.
                        if (!isComponentMounted.current || guardTurn !== noKeyGuardTurn.current) return;
                        const where = looking ? setupRedirect(segments, { hasIdentity: false, pendingOnboarding: false, lookingAround: true }) : to;
                        if (!where) return;
                        // The door from the look is the only screen: its Back returns to the look (app/welcome.tsx).
                        if (where !== to && router.canDismiss()) router.dismissAll();
                        router.replace(where);
                    });
                }, 50);
            }
            return;
        }

        // Identity exists but the join wizard never finished (the invite is only
        // redeemed at the final step), so no node recognises this key yet. Send
        // the user back into the wizard to finish joining — a brand-new user on
        // node-mismatch ("this community doesn't recognise you") reads it as
        // "my account is gone". Don't route at all until the flag has loaded.
        if (pendingOnboarding === null) return;
        if (pendingOnboarding) {
            const to = setupRedirect(segments, {
                hasIdentity: true, pendingOnboarding: true, claimOut: pendingOnboarding === 'claim', doorOut: pendingOnboarding === 'door',
            });
            if (to) router.replace(to);
            return;
        }

        // An account that is a member nowhere: no community in use and no wizard (utils/waiting-to-join.ts, slice S3; a knock
        // from a phone with no account, or a wipe that kept the key). Its screens stay; every other one, the tabs among
        // them, goes to welcome, whose waiting mode is its home. Nothing below runs for it: there is no community to ask
        // whether it knows this key, so never the not-recognised screen, and never on to the tabs. The community is read
        // once more before a screen is moved: a join that has just set one (Find a community, a claim, another community's
        // door) is not sent back, and the flag catches up instead.
        if (noCommunity === null) return;
        if (noCommunity) {
            const to = setupRedirect(segments, { hasIdentity: true, pendingOnboarding: false, waiting: true });
            if (to) {
                void AsyncStorage.getItem('beanpool_anchor_url').then((anchor) => {
                    if (!isComponentMounted.current || guardTurn !== noKeyGuardTurn.current) return;
                    if (anchor) { refreshHold.current(); return; }
                    router.replace(to);
                }).catch(() => {});
            }
            return;
        }

        // Reset the one-shot recovery prompt whenever we're no longer in a
        // 'recovering' state, so a future genuine recovery alert can prompt again.
        if (recognition !== 'recovering') {
            recoveryNavPrompted.current = false;
            recoveryPromptWait.current?.();
            recoveryPromptWait.current = null;
        }

        if (recognition === 'recovering') {
            // NAT-20: the node's `isRecovering` claim is UNSIGNED — a malicious node
            // could use it to silently teleport a logged-in user into the recovery
            // screen (confusion / social-engineering). A user WITHOUT an identity
            // never reaches here (they go to /welcome above), so this is really an
            // "someone is recovering your account" alert, not a recovery flow. So
            // confirm once instead of force-navigating.
            //
            // Marked, and shown, only once the app itself shows (utils/app-lock-screen.ts `whenAppShows`): this is asked
            // at launch and on return, as App Lock's lock screen goes up, and an Alert behind it has a Review that does
            // nothing and would never come back this run.
            if (root !== 'recover-identity' && !recoveryNavPrompted.current && !recoveryPromptWait.current) {
                const cancel = whenAppShows(() => {
                    recoveryPromptWait.current = null;
                    if (!isComponentMounted.current) return;
                    recoveryNavPrompted.current = true;
                    Alert.alert(
                        t('Account recovery reported'),
                        t('The node you are connected to reports a recovery in progress for your account. Open Settings to review your account protection?'),
                        [
                            { text: t('Not now'), style: 'cancel' },
                            { text: t('Review'), onPress: () => { if (isComponentMounted.current) openTab({ pathname: '/(tabs)/settings', params: { section: 'protection' } }); } },
                        ],
                    );
                });
                recoveryPromptWait.current = recoveryNavPrompted.current ? null : cancel;
            }
            return;
        }

        // A key whose account the active community closed (403 `account_closed`: removed, or deleted by its owner) is told
        // so on the not-recognised screen's closed page, with its other communities (DESIGN-global-entry-fable.md §C.3),
        // instead of sitting on tabs that read every refusal as "trouble connecting". A definite answer, never a flaky
        // network, and never waived for a guest mark: a closed account isn't a visit. The same guards as 'stranger' below,
        // and one more: Settings stays, because its Delete account is the one request the community still takes from a
        // closed key, the only way left to erase the profile a removal keeps (utils/mismatch-plan.ts notRecognisedStays).
        // Nor is anyone diverted off a community's open door (join-global, join-open-door): the not-recognised screen's own
        // Join with this account opens it, for a key that is a stranger, or closed, where the phone is now (§C.1).
        if (recognition === 'closed') {
            if (!notRecognisedStays('closed', segments as string[])) {
                router.replace('/node-mismatch');
            }
            return;
        }

        // Identity present, but the active node is reachable and definitively does NOT
        // recognise us (wrong/typo'd node). Divert to the recovery screen — we keep the
        // identity; they just fix or switch the node. Only 'stranger' acts; 'unknown'
        // (unreachable / not yet checked) is left alone so a flaky network never diverts.
        if (recognition === 'stranger') {
            // Don't yank a user off the guardian-recovery screen: right after
            // they submit, the freshly-minted key probes as a 'stranger' for the
            // brief window before createRecoveryRequest lands and the node starts
            // reporting 'recovering'. They're on that screen on purpose.
            if (!notRecognisedStays('stranger', segments as string[])) {
                // Nor a deliberate guest. Browsing a community you haven't joined is a
                // real state, and it probes identically to a mistyped address — so it is
                // distinguished by recorded intent, not by the probe. Without this the
                // watcher ejects the member from the Register screen that would let them
                // join (the 2026-09-02 lockout).
                void (async () => {
                    try {
                        const anchor = await AsyncStorage.getItem('beanpool_anchor_url');
                        if (anchor) {
                            const { isGuestNode } = await import('../utils/nodes');
                            if (await isGuestNode(anchor)) return;
                        }
                    } catch {
                        // Fall through to the divert: node-mismatch is now escapable.
                    }
                    if (isComponentMounted.current) router.replace('/node-mismatch');
                })();
            } else if (root === 'welcome') {
                // A chosen guest a switch bounced through Welcome, as every switch does, lands where that screen asked
                // (utils/member-landing.ts guestRedirect; a guest visit to the global community asks for the tabs). Asked
                // nothing, a guest stays: on welcome to use an invite for this community, say.
                const publicKey = identity.publicKey;
                void (async () => {
                    try {
                        const anchor = await AsyncStorage.getItem('beanpool_anchor_url');
                        if (!anchor) return;
                        const { isGuestNode } = await import('../utils/nodes');
                        if (!(await isGuestNode(anchor))) return;
                    } catch {
                        return;
                    }
                    const landing = guestRedirect(segments as string[], publicKey);
                    if (landing && isComponentMounted.current) startTabs(landing);
                })();
            }
            return;
        }

        // Recognised again while sitting on the recovery screen → back into the app.
        if (recognition === 'member' && (root === 'node-mismatch' || root === 'recover-identity')) {
            startTabs('/(tabs)');
            return;
        }

        // Stuck on the welcome screen or root with a valid identity → into the secure area: the tabs' index, or the one
        // landing a screen asked for before it set the identity (utils/member-landing.ts). Then, over the tabs' index only,
        // the screen of a notice tapped from the community the phone has just moved to for it (utils/push-notice-switch.ts).
        const landing = memberRedirect(segments as string[], identity.publicKey);
        if (landing) startTabs(landing);
        const notice = landing === DEFAULT_MEMBER_LANDING ? takeOpenAfterLanding(identity.publicKey, nodeUrl) : null;
        if (notice) openPlace(notice);
        // Or the listing an invite-and-share link was sent from, held since the join (utils/post-after-join.ts), once.
        else if (landing === DEFAULT_MEMBER_LANDING) {
            // The community in use: the node status's, else the phone's own record of it (the status may not have answered yet, and
            // this landing is the only one the member gets).
            void (async () => {
                const community = nodeUrl ?? await AsyncStorage.getItem('beanpool_anchor_url').catch(() => null);
                const route = await takePostAfterJoin(community);
                if (route && isComponentMounted.current) router.push(route as any);
            })();
        }
    }, [identity, isLoading, segments, recognition, pendingOnboarding, noCommunity]);

    // When the phone allows notifications (e.g. Android <= 12, or a restored account on a device where permission was
    // already granted), silently register the push token for this identity without prompting: now, and on each return
    // to the app once the phone starts allowing them (Turn on → Open Settings → allow → back).
    useEffect(() => {
        if (!identity?.publicKey) return;
        const registerIfAllowed = registerWhenNotificationsAllowed(identity.publicKey);
        void registerIfAllowed();
        const sub = AppState.addEventListener('change', (next) => {
            if (next === 'active') void registerIfAllowed();
        });
        return () => sub.remove();
    }, [identity?.publicKey]);

    // Kick a sync whenever the active identity changes. The boot sync
    // (initDB().then(requestSync) above) is a one-shot mount effect, so a recovery /
    // login / account-switch that sets the identity LATER never triggered a fetch —
    // the marketplace then sat empty until the WebSocket connect or the 5-min poll,
    // long enough to trip the 12s "trouble connecting" retry (confirmed on-device:
    // ~19s with no sync after a wipe+recover). requestSync is debounced and
    // single-flighted, so the redundant call at boot collapses harmlessly.
    useEffect(() => {
        if (!identity?.publicKey) return;
        requestSync().catch(() => {});
    }, [identity?.publicKey]);

    // BeanPool's key vault (utils/vault.ts `vaultHoldsAtOpen`): at app open and at each return, in the background, is a
    // sign-in restore of this account waiting? Nothing waits for the answer, and a slow or unreachable vault shows
    // nothing. Each waiting restore is brought up once per run; Settings shows it with Stop and "Yes, it's me".
    useEffect(() => {
        if (!identity?.publicKey) return;
        let current = true;
        const waits = new Set<() => void>();
        // A bring-back this phone is waiting on at the key vault, for another account than the one it holds: it has no
        // welcome screen to come back through, and the wait outlives the code (utils/community-recovery.ts).
        // Once the app itself shows, as the alert below: never under App Lock's screen, or before the navigator is there.
        loadPendingCommunityRestore().then((waiting) => {
            if (current && waiting) waits.add(whenAppShows(() => { if (current) router.push('/rekey-code'); }));
        }).catch(() => {});
        const look = () => {
            vaultHoldsAtOpen(identity).then((holds) => {
                if (!current || holds.length === 0) return;
                // Marked only as the alert goes up, and that only once the app itself shows (utils/app-lock-screen.ts
                // `whenAppShows`): an answer for a layout that has gone keeps its hold's alert, and one that arrives
                // while App Lock's lock screen is up waits for the unlock, so its Review button works.
                waits.add(whenAppShows(() => {
                    if (!current || takeHoldsToShow(holds).length === 0) return;
                    // A short title: Android cuts an alert's title at two lines, and at 320 dp and 1.3x text a longer
                    // one was cut mid-word (measured on the emulator). The body says what happened.
                    Alert.alert(
                        t('Is this you?'),
                        holds.some(h => h.provider === 'community')
                            ? t("Someone is getting your account back on another device, with help from a community's admins. If it was you, you can let it through now. If not, stop it.")
                            : t('Someone used a linked sign-in to get back into your BeanPool account on another device. If it was you, you can let it through now. If not, stop it.'),
                        [
                            { text: t('Not now'), style: 'cancel' },
                            { text: t('Review'), onPress: () => openTab('/(tabs)/settings') },
                        ],
                    );
                }));
            }).catch(() => {});
        };
        look();
        const sub = AppState.addEventListener('change', (next) => {
            if (next === 'active') look();
        });
        return () => {
            current = false;
            sub.remove();
            waits.forEach((cancel) => cancel());
        };
    }, [identity?.publicKey]);

    // A community's copy the member asked to remove whose delete didn't land (the move card, or "Where your account can be
    // brought back from": utils/vault-move.ts `retryCommunityRemovals`): tried again at app open and at each return, in the
    // background, in any build. With none waiting it reads the phone's list and asks nobody; nothing waits for it.
    useEffect(() => {
        if (!identity?.publicKey) return;
        const tryAgain = () => { retryCommunityRemovals(identity).catch(() => {}); };
        tryAgain();
        const sub = AppState.addEventListener('change', (next) => {
            if (next === 'active') tryAgain();
        });
        return () => sub.remove();
    }, [identity?.publicKey]);

    // A re-key to this key nobody has confirmed (an admin-path re-key, or one an older app completed): asked once per run,
    // with §6's words (line-display design §5, §6; utils/key-succession.ts), only when the node lists exactly one, and never
    // about a re-key this run just did itself (rekeyToAsk waits for its own confirmation). "Yes, that was me" signs that one
    // statement, and the member's old group lines show under their name again; "Not me" signs nothing, is remembered so
    // the prompt doesn't come back, and offers the admins' contact.
    useEffect(() => {
        if (!identity?.publicKey) return;
        let current = true;
        let cancel: (() => void) | null = null;
        (async () => {
            const nodeUrl = await AsyncStorage.getItem('beanpool_anchor_url').catch(() => null);
            if (!nodeUrl || !current) return;
            const ask = await rekeyToAsk(nodeUrl, identity);
            if (!current || !ask) return;
            cancel = whenAppShows(() => {
                if (!current) return;
                const words = rekeyPromptWords(ask.at);
                Alert.alert(t('Was this you?'), words.text, [
                    { text: words.no, style: 'cancel', onPress: () => { declineRekey(nodeUrl, identity, ask).catch(() => {}); void tellAdminsNotMe(nodeUrl); } },
                    { text: words.yes, onPress: () => { attestOwnRekeys(nodeUrl, identity, [ask]).catch(() => {}); } },
                ]);
            });
        })().catch(() => {});
        return () => { current = false; cancel?.(); };
    }, [identity?.publicKey]);

    // What is open, for a press or a tapped notice that goes to a main tab (utils/open-tab.ts).
    const navigationRef = useNavigationContainerRef();
    useEffect(() => readRootStackFrom(navigationRef), [navigationRef]);

    // Set up notification deep-link handler
    useEffect(() => {
        const subscription = setupNotificationResponseHandler({ recheck: () => recheckRef.current() });
        return () => subscription.remove();
    }, []);

    if (isLoading || !appLockChecked) return null; // Or a splash screen

    const isDark = theme === 'dark';
    const sheetOptions = { presentation: 'modal' as const, contentStyle: { backgroundColor: colors.surface.chrome } };
    const navTheme = isDark
        ? { ...NavDarkTheme, colors: { ...NavDarkTheme.colors, background: 'transparent' } }
        : { ...NavDefaultTheme, colors: { ...NavDefaultTheme.colors, background: 'transparent' } };

    // A language picked in Settings or on the first screen draws the navigator again from scratch, so every screen, tab
    // label and header writes its words in it (components/LanguageProvider.tsx DrawnInLanguage). Only what is under here:
    // this layout's own work (deep links, App Lock, the recovery prompt) and the account above it are not done again.
    return (
        <DrawnInLanguage>
        <View style={{ flex: 1 }}>
            {/* A plain floor under the navigator, in case a transition ever leaves a strip no
                screen covers. It is deliberately NOT the tiled wallpaper: every screen now
                paints its own (patternScreenLayout), so a second tile here would be drawn on
                every frame and never seen -- the overdraw this change set out to remove. */}
            <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.surface.chrome }]} pointerEvents="none" />
            <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
            {/* native-stack merges the theme's background into each screen's contentStyle,
                UNDERNEATH the contentStyle below -- so with that opaque this value no longer
                decides anything. Left transparent so nothing here can reintroduce a colour of
                its own behind a screen. */}
            {/* App Lock's lock screen over the navigator; each screen and pop-up draws its own as well
                (components/AppLock.tsx). */}
            <AppLockSurface>
            <NavThemeProvider value={navTheme}>
            <Stack
                // Opaque, so a screen can no longer be seen through during a push. In practice
                // the screen's own wallpaper paints over this in the same commit, so the colour
                // is a floor rather than something the eye catches -- but it must not be
                // 'transparent', which is what let screens show through each other. Same token
                // as the sheets below: the tile's ground colour while the pattern is on.
                screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface.chrome } }}
                screenLayout={patternScreenLayout}
            >
                <Stack.Screen name="(tabs)" options={{ gestureEnabled: false }} />
                <Stack.Screen name="welcome" />
                <Stack.Screen name="node-mismatch" options={{ gestureEnabled: false }} />
                <Stack.Screen name="post/[id]" options={sheetOptions} />
                <Stack.Screen name="propose-project" options={sheetOptions} />
                <Stack.Screen name="treasury-post" options={sheetOptions} />
                <Stack.Screen name="suggest-change" options={sheetOptions} />
                <Stack.Screen name="owner-words-check" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="calendar" options={{ animation: 'slide_from_right' }} />
                {/* Learn, the reference shelf of Local knowledge: a stack screen with its own Back row, no tab (DESIGN-local-knowledge-fable.md amended §2.11). */}
                <Stack.Screen name="learn" options={{ animation: 'slide_from_right' }} />
                {/* Its form, My suggestions, and To check (slice K4), stack screens with their own Back row too. */}
                <Stack.Screen name="learn/new" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="learn/mine" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="learn/check" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="learn/check/[id]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="beanpool" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="find-community" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="community-card" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="peek" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="shared-outside" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="claim-community" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="rekey-code" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="pair-in" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="join-global" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="join-open-door" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="start-community" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="guide/[slug]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="guide/section/[id]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="public-profile" options={sheetOptions} />
                <Stack.Screen name="new-message" options={{ headerShown: false, animation: 'slide_from_right' }} />
                {/* The listing form, out of the map (MAP-FORM): its sheet over the screen that opened it, as it was over the map. */}
                <Stack.Screen name="new-listing" options={{ presentation: 'transparentModal', animation: 'fade', contentStyle: { backgroundColor: 'transparent' } }} />
                <Stack.Screen name="chat/[id]" />
                <Stack.Screen name="pulse-intake" options={sheetOptions} />
                <Stack.Screen name="apple-probe" />
                <Stack.Screen name="google-probe" />
                <Stack.Screen name="channels" />
            </Stack>
            </NavThemeProvider>
            {/* A tapped notification the phone can't trust: one calm line (utils/push-notice-check.ts). Inside the
                lock surface, so App Lock's lock screen and cover are drawn over it too. */}
            <PushNoticeWarning />
            </AppLockSurface>
        </View>
        </DrawnInLanguage>
    );
}

/** The member's copies on the global community come into step, at most hourly (utils/show-on-global.ts). Loaded when used. */
const tendGlobalCopies = () => loadIdentity().then(async (me) => (await import('../utils/show-on-global')).tendCopiesSoon(me)).catch(() => {});

/**
 * The member's private contacts list (utils/contacts-sync.ts): a change still waiting to leave the phone is set to go when its
 * wait is over, and, as the app starts (`ask`), the community in use is asked the number of the copy it keeps, so a list
 * saved from another phone comes in. Nothing is asked of a member's communities on a return: the rounds hear the others.
 */
const tendContacts = (ask: boolean) => loadIdentity().then(async (me) => {
    const sync = await import('../utils/contacts-sync');
    await sync.savePassWhenDue(me);
    if (ask) await sync.checkContactsHere(me);
}).catch(() => {});

export default function RootLayout() {
    const appState = useRef(AppState.currentState);

    useEffect(() => {
        async function handleAppUpgrade() {
            try {
                const lastRunVersion = await AsyncStorage.getItem('beanpool_last_run_version');
                const currentVersion = appConfig.expo.version;
                if (lastRunVersion !== currentVersion) {
                    // Dismissals are keyed by the STORE version, never by the app's own, so
                    // removing the key named after the version we just left cleared the wrong
                    // one and the right ones accumulated forever. After an update every stored
                    // dismissal is spent anyway, and each node's floor is re-sent within 30s.
                    const staleKeys = (await AsyncStorage.getAllKeys()).filter(
                        k => k.startsWith('beanpool_dismissed_update_') || k.startsWith('beanpool_min_app_version')
                    );
                    await AsyncStorage.multiRemove([
                        'beanpool_latest_known_version',
                        'beanpool_last_version_check_time',
                        ...staleKeys,
                    ]);
                    await AsyncStorage.setItem('beanpool_last_run_version', currentVersion);
                }
            } catch (e) {
                console.warn('[Upgrade] Failed to handle app upgrade cache clear:', e);
            }
        }
        handleAppUpgrade();

        // Start the real-time WebSocket connection manager
        startWebSocketSync();

        // Listen for system announcements from the WebSocket connection
        const wsSub = DeviceEventEmitter.addListener('ws_activity', (data) => {
            if (data?.type === 'system_announcement') {
                // The node's own words, as it sent them (slice S4); the phone's stand-in title in the member's language.
                // "Message requests cleared" is worded here in the member's language (core requests-cleared-words.ts).
                const own = requestsClearedNotice(data);
                const title = own?.title ?? (data.title || t('System Announcement'));
                const body = own?.body ?? (data.body || '');
                // The node's own title is any length (an owner's announcement takes 200 characters): it leads the message, under a
                // short title, as Home's kept copy does (Android cuts a title at two lines: utils/__tests__/alert-words-in-message.test.ts).
                Alert.alert(t('From your community'), body ? twoParagraphs(title, body) : title, [{ text: t('Acknowledge'), style: 'cancel' }]);
                // A notice the node keeps names its id: shown now, so the background sync never posts it again
                // (utils/sync-notices.ts).
                void markNoticeShown(data.noticeId, AsyncStorage);
            }
        });

        const notSentSub = DeviceEventEmitter.addListener(REPORTS_NOT_SENT_EVENT, () => { void tellReportsNotSent(); });

        initDB()
            .then(() => registerPillarSync())
            // Trigger Immediate foreground sync
            .then(() => requestSync())
            .then(() => {
                void import('../utils/working-style')
                    .then(({ firstRunWorkingStyle }) => firstRunWorkingStyle())
                    .catch(() => {});
            })
            .catch(err => {
                console.error('[Init DB] Error:', err);
                Alert.alert(t('DB Error'), String(err));
            });

        // An account that left this phone with no connection: its push alerts stop once each of its communities has
        // its leave statement (utils/push-leave.ts). Now, on each return, and with the 5-minute sync below.
        presentLeaveStatements();
        // The member's blocks reach every community this phone holds, the one in use first, side by side (utils/blocklist.ts
        // syncBlocks; slice S7a): the first run of this build sends the blocks the phone held before it. Now, on each return,
        // and with the 5-minute sync below; nothing is sent when nothing changed. Just before it, a block of someone since
        // re-keyed at any of them follows them to their new key (followRekeyedBlocks: one read at each, which also finds a
        // block made in the web app or on another device, slice S7b). The background sync sends what is still owed
        // (services/background-task.ts).
        void followRekeyedBlocks();
        void syncBlocks();
        // A report kept on the phone because its community couldn't be reached is tried again now, on each return, with the
        // 5-minute sync below and with the background sync: the member was told the phone keeps trying (utils/blocklist.ts
        // retryPendingReports). The owners hear of a Child safety report only once it arrives. One given up on is told to the
        // member after the retry (utils/reports-not-sent.ts, listened for above).
        void retryPendingReports();
        // A push registration that didn't land (no connection, no answer, an error), and any community on the phone that
        // was never asked, is tried on each return and with the 5-minute sync, until it lands (utils/push-registrations.ts
        // `registerWhereMissing`). At start, the account's own registrations go anyway (RootLayoutNav).
        // What waits at the phone's other communities: asked now, on each return and with the 5-minute sync, at most every
        // 5 minutes however often the member comes back (utils/other-communities-unread.ts).
        void askOtherCommunitiesNow();
        void tendContacts(true);

        // Set up foreground polling fallback every 5 minutes (safety net)
        const intervalId = setInterval(() => {
            if (appState.current === 'active') {
                requestSync();
                presentLeaveStatements();
                retryPushRegistrations();
                void followRekeyedBlocks();
                void syncBlocks();
                void retryPendingReports();
                void tendGlobalCopies();
                void askOtherCommunitiesNow();
            }
        }, 300000);

        // App state listener to trigger sync when returning to foreground
        const subscription = AppState.addEventListener('change', nextAppState => {
            if (appState.current.match(/inactive|background/) && nextAppState === 'active') {
                requestSync();
                void retryPendingReports();
                void followRekeyedBlocks();
                void syncBlocks();
                presentLeaveStatements();
                retryPushRegistrations();
                void tendGlobalCopies();
                // Clear app icon badge when user opens the app (only in custom client / standalone builds)
                if (Constants.executionEnvironment !== ExecutionEnvironment.StoreClient) {
                    try {
                        const Notif = require('expo-notifications');
                        Notif.setBadgeCountAsync(0).catch(() => {});
                    } catch {}
                }
                // Then what waits at the other communities goes back on it, and the round brings that up to date.
                void showBadgeSum();
                void askOtherCommunitiesNow();
                void tendContacts(false);
            }
            appState.current = nextAppState;
        });

        return () => {
            clearInterval(intervalId);
            subscription.remove();
            wsSub.remove();
            notSentSub.remove();
            // Stop and clean up the WebSocket connection
            stopWebSocketSync();
        };
    }, []);

    return (
        <SafeAreaProvider>
            <KeyboardProvider>
                <ThemeProvider>
                    <LanguageProvider>
                    <IdentityProvider>
                        <NodeStatusProvider>
                            <RootLayoutNav />
                            {/* "Update required", over everything and outside the sign-in: only at a safe moment (a
                                cold start, back after 5 minutes away, a switch of community), never mid-use
                                (utils/force-update.ts). Inside the identity for the member's 12 words and leaving the
                                community, which it does itself; inside the node status only to re-check the community
                                it switches TO. It shows with or without an account. */}
                            <ForceUpdateBlock />
                        </NodeStatusProvider>
                    </IdentityProvider>
                    </LanguageProvider>
                </ThemeProvider>
            </KeyboardProvider>
        </SafeAreaProvider>
    );
}
