/**
 * App Shell — Main layout with bottom navigation
 *
 * Handles:
 * - Identity gate (first-run → WelcomePage)
 * - Tab routing (Marketplace / Ledger)
 * - Persistent header with SyncStatus
 */

import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { loadIdentity, type BeanPoolIdentity } from './lib/identity';
import { withoutWords } from './lib/without-words';
import { beginAccountEpoch } from './lib/account-epoch';
import { openWithNodeName } from './lib/member-name';
import { connectToAnchor, onSyncActivity } from './lib/sync';
import { registerLivePostTie, openDealTie } from './lib/live-posts';
import { getMyUnread, getMyMarketplaceTransactions, getCommunityHealth, getNodeApiUrl, request, type CommunityInfo, type MarketplaceTransaction, type Group, type AppStoreVersions } from './lib/api';
import { healthFigures } from './lib/shared-figure';
import { GroupDetailModal } from './components/GroupDetailModal';
import { GroupVotesSheet, landOnGroup, routeLanding } from './components/GroupVotesSheet';
import { withJitter } from './lib/jitter';
import { useTheme } from './lib/useTheme';
import { useLanguage } from './lib/useLanguage';
import { useWebPushMember } from './lib/use-web-push-member';
import { knockLandingFor, takeKnockLanding } from './lib/knock-landing';
import { KNOCK_ROW_EVENT } from './lib/yes-bell';
import { goToNoticeTarget } from './components/NeedsYouIcons';
import { TELL_ME_WORDS } from './lib/web-push';
import { setTitleUnread } from './lib/page-words';
import type { ConversationTab } from './lib/conversation-tabs';
import { useOwnAvatar } from './lib/useOwnAvatar';
import { WelcomePage } from './pages/WelcomePage';
import { GuestLobby } from './pages/GuestLobby';
import { PeekPage } from './pages/PeekPage';
import { KnockWaitingPage } from './pages/KnockWaitingPage';
import { HandoffPage } from './pages/HandoffPage';
import { handoffAtLoad, takeHandoffParams } from './lib/handoff';
import { isKnockKey } from './lib/knock-key';
import { communityInfoOnce, joinInFlight } from './lib/visitor-lobby-gate';
import { forgetRecentLookups } from './lib/members-on-demand';
import { visitorsSeeListings, keepLinkedPost, takeKeptLinkedPost, takeAskParam, takeKeptAskedCommunity } from './lib/visitor-lobby';
import { setAccountHint } from './lib/community-card';
import { MarketplacePage } from './pages/MarketplacePage';
import type { PostType } from './lib/marketplace';
import { LedgerPage, type LedgerSendStart } from './pages/LedgerPage';
import { readsOwn, useCommunityInfo, useFeatureMode } from './lib/features';
import { onlyAdminsInvite, readInviteRole, roleReadRefused, mayInviteHere, takesKnocks, type InviteRole } from './lib/node-invites';
import { SettingsPage } from './pages/SettingsPage';
import { Suspense } from 'react';
import { lazyPage } from './lib/lazy-page';
import { webAppBehindServer } from './lib/app-version';
import { retryPendingReports, startBlocklist } from './lib/blocklist';
const MapPage = lazyPage(() => import('./pages/MapPage').then(m => ({ default: m.MapPage })));
// The tools' covered page is its own chunk, as each tool is (tools/index.ts): a member who never opens one never fetches it.
const ToolsPage = lazyPage(() => import('./pages/ToolsPage').then(m => ({ default: m.ToolsPage })), 'onClose');
import { parseToolTarget, type OpenTool } from './tools/route';
import { BACK_TO, itemDoorReturn, keptItemBack, newPostDoorReturn, wayBacksLetGoOn, type ItemReturn, type NewPostReturn, type Tab } from './lib/door-return';
import { parseCopyEventContext } from './lib/events';
import type { ComposerDraft } from './tools/builder';
import { PeoplePage } from './pages/PeoplePage';
import type { CreditStart } from './components/CreditPeoplePanel';
import type { CreditFilter } from './lib/credit-sight';
import { ChatTabPage } from './pages/ChatTabPage';
import { useOverChat } from './lib/chat-back';
import { useWideScreen } from './lib/useWideScreen';
import { onConversationRead } from './lib/conversation-read';
import { ProjectsPage } from './pages/ProjectsPage';
import { PulsePage } from './pages/PulsePage';
import { LearnPage, type LearnTarget } from './pages/LearnPage';
import { HomePage } from './pages/HomePage';
import { MobileHeader, SidebarStatus } from './components/AppHeader';
import { KNOWLEDGE_NAMES, MAIN_TABS, MAIN_TAB_ROUTES, dealsNeedingMe, forumDoorOfSearch, helpSheetFor, mainTabsFor, t, tourStepForTab, tourSteps, webHelpKey, word, type Guide, type HomeSearchSettings, type MainTabId, type WordKey } from '@beanpool/core';
import { takeKeptLinkedTopic } from './lib/forum-public';
import type { ForumDoor } from './pages/ForumPage';
import { TourBar } from './components/TourBar';
import { HelpDialog } from './components/HelpDialog';
import { DeleteRunDialog } from './components/DeleteRunDialog';
import { resumeDelete, useDeleteRun } from './lib/delete-run';
import { OPEN_HELP_EVENT, askTourAgain, endTour, moveTour, useTour } from './lib/tour-store';
import { getBundledGuide, loadBundledGuide, inShownLanguage } from './lib/guide';
import { InstallPrompt } from './components/InstallPrompt';
import { PublicProfilePage } from './pages/PublicProfilePage';
import { TreasuryDetailPage } from './pages/TreasuryDetailPage';
import { ProfileSetup } from './components/ProfileSetup';
import { MemberAvatar } from './components/MemberAvatar';
import { RecoveryAlertBanner } from './components/RecoveryAlertBanner';
import { OwnerWordsPrompt } from './components/OwnerWordsPrompt';
import { NewAccountCard } from './components/NewAccountCard';
import { captureAuthReturn, consumeCapturedAuthReturn } from './lib/web-join';
import { clearPendingLink, finishLink, isLinkReturn, type LinkResult } from './lib/link-signin';
import { ModerationPauseCard } from './components/ModerationPauseCard';
import { SystemAlerts, type ShownAlert } from './components/SystemAlerts';
import { FormerAddressBanner } from './components/FormerAddressBanner';
import { takeProfileFragment } from './lib/profile-link';
import { linkedPostAtLoad } from './lib/invite-and-share';
import { forgetKeptPeek, keepPeek, peekAtLoad, takePeekParam } from './lib/peek';
import { YourShopPage } from './pages/YourShopPage';
import { ShopDetailPage } from './pages/ShopDetailPage';
import { takeShopParam } from './lib/shop';
import { GiftMomentHost } from './components/GiftCard';
import { ReportNewsBar } from './components/ReportNewsBar';

// `pulse` and `learn` are pages with no entry in the nav: a card on Home, a line in the Market and a door open them. The type
// lives with the doors' way back (lib/door-return.ts).

// Bottom nav sizing for a 320px phone at 1.3x text (docs: the audience runs old, small Androids).
// Each tab's share of the row follows its label length, with a floor for the emoji above it.
// Measured (e2e/home-check.mjs): "Home" in extrabold, its H and m wide, is cut by a pixel on four shares at 320px; it
// takes the fifth the Pulse had before the Pulse became a card on Home.
const WIDER_THAN_ITS_LENGTH: Record<string, number> = { Home: 5 };
export function navTabWeight(label: string): number {
    return WIDER_THAN_ITS_LENGTH[label] ?? Math.max(4, label.length);
}
// A tab's name is sized by the screen, never by the text setting (px and vw, no rem), as the phone's tab bar is
// (apps/native/utils/tab-label.ts; DESIGN-looks-colour-roles §5.2): 11px at 320px, up to 13px on wider screens. Measured
// in headless Chrome at 320px: "Commons" in extrabold needs ~4.9px of row per px of font and gets ~54px.
export const NAV_LABEL_FONT_SIZE = 'clamp(11px, 3.4vw, 13px)';

/** The smallest a tab's name is drawn to fit its share of the row: 15 % off at most (see useFitNavLabels). */
export const NAV_LABEL_MIN_SCALE = 0.85;
/** And never under this many px, whatever the scale says (a tab's name is read at arm's length, DESIGN-looks §5.2). */
export const NAV_LABEL_MIN_PX = 11;
/** A name's drawn size: the screen's, scaled to fit its tab, never under the floor. */
export const NAV_LABEL_STYLE_SIZE = `max(${NAV_LABEL_MIN_PX}px, calc(${NAV_LABEL_FONT_SIZE} * var(--nav-label-scale, 1)))`;
/** No tab is narrower than a thumb's target (DESIGN-web-phone-parity §4.2): six of them fit a 320px row with room to share. */
export const NAV_TAB_MIN_WIDTH = 44;

/** The main tabs' names and icons on the web, in its own words (the list and its order are core's MAIN_TABS). */
const TAB_LOOK: Record<MainTabId, { label: WordKey; emoji: string }> = {
    home: { label: word('Home', 'tab'), emoji: '🏠' },
    market: { label: word('Market', 'tab'), emoji: '🤝' },
    map: { label: word('Map', 'tab'), emoji: '🗺️' },
    chat: { label: word('Chat', 'tab'), emoji: '💬' },
    commons: { label: word('Commons', 'tab'), emoji: '🌱' },
    ledger: { label: word('Ledger', 'tab'), emoji: '📊' },
};

/**
 * The room, in px, a name drawn smaller is left beside it. Letters don't shrink exactly with their size and the browser
 * lays boxes out in steps of 1/64 px: a name scaled to the exact room can still be a fraction over, and is then drawn
 * with "…".
 */
const NAV_LABEL_SPARE = 0.5;

/**
 * A tab name's own width and the room inside its chip, both as fractions of a px. `scrollWidth` and `clientWidth` are
 * whole numbers: a name a third of a pixel wider than its box reads as fitting by them, and is cut.
 */
function navLabelWidths(label: HTMLElement): { need: number; room: number } {
    const words = document.createRange();
    words.selectNodeContents(label);
    const chip = label.parentElement!;
    const { borderLeftWidth, borderRightWidth } = getComputedStyle(chip);
    return {
        // jsdom lays nothing out and has no Range rect: nothing there needs fitting.
        need: words.getBoundingClientRect?.().width ?? 0,
        room: chip.getBoundingClientRect().width - (parseFloat(borderLeftWidth) || 0) - (parseFloat(borderRightWidth) || 0),
    };
}

/**
 * A tab's name that doesn't fit its share of the row is drawn smaller until it does, down to NAV_LABEL_MIN_SCALE, as
 * the phone's tab strip shrinks a word to fit (adjustsFontSizeToFit); a name that fits is never touched, so English
 * reads as it always did. A name too long even then widens its own tab to hold it at that size, out of the others' room
 * (pt "Comuns" and ml "ആളുകൾ" at 320px), so no word is cut. Fitted again whenever the row or a name changes size, when a
 * font arrives, and when `drawn` changes: the language, the tabs on the row, or the tab that is lit (its name is bolder,
 * so wider). Returns the ref for the row (a callback: it mounts after loading).
 */
function useFitNavLabels(drawn: string): (nav: HTMLElement | null) => void {
    const [nav, setNav] = useState<HTMLElement | null>(null);
    useLayoutEffect(() => {
        if (!nav || typeof ResizeObserver === 'undefined') return;
        const fit = () => {
            const labels = [...nav.querySelectorAll<HTMLElement>('[data-nav-label]')];
            for (const label of labels) {
                label.style.removeProperty('--nav-label-scale');
                const button = label.closest('button');
                if (button) button.style.minWidth = `${NAV_TAB_MIN_WIDTH}px`;
            }
            // First the widest words take the room they need at the smallest size, measured at that size (the button
            // adds its own edge). That comes out of the others' room, which can put another word over, so look again
            // (a tab is widened once)…
            const widened = new Set<HTMLButtonElement>();
            for (let pass = 0; pass < labels.length; pass++) {
                const wider = labels.flatMap((label) => {
                    const button = label.closest('button');
                    if (!button || widened.has(button)) return [];
                    label.style.setProperty('--nav-label-scale', String(NAV_LABEL_MIN_SCALE));
                    const { need, room } = navLabelWidths(label);
                    label.style.removeProperty('--nav-label-scale');
                    if (room <= 0 || need <= room - NAV_LABEL_SPARE) return [];
                    return [{ button, width: Math.ceil(need + NAV_LABEL_SPARE + button.getBoundingClientRect().width - room) }];
                });
                if (wider.length === 0) break;
                for (const { button, width } of wider) {
                    button.style.minWidth = `${Math.max(NAV_TAB_MIN_WIDTH, width)}px`;
                    widened.add(button);
                }
            }
            // …then each name is drawn to fit the share it ended with: a little under it, and a step smaller again
            // while it is still over.
            for (const label of labels) {
                const { need, room } = navLabelWidths(label);
                if (!(room > 0) || need <= room) continue;
                for (let scale = (room - NAV_LABEL_SPARE) / need; ; scale -= 0.01) {
                    label.style.setProperty('--nav-label-scale', String(Math.max(NAV_LABEL_MIN_SCALE, scale)));
                    const now = navLabelWidths(label);
                    if (scale <= NAV_LABEL_MIN_SCALE || now.need <= now.room) break;
                }
            }
        };
        fit();
        // A frame later, not inside the observer: a label's own change of size would loop it.
        let frame = 0;
        const again = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(fit);
        };
        const observer = new ResizeObserver(again);
        observer.observe(nav);
        for (const label of nav.querySelectorAll('[data-nav-label]')) observer.observe(label);
        let live = true;
        document.fonts?.ready.then(() => live && fit());
        document.fonts?.addEventListener?.('loadingdone', again);
        return () => {
            live = false;
            observer.disconnect();
            document.fonts?.removeEventListener?.('loadingdone', again);
            cancelAnimationFrame(frame);
        };
    }, [nav, drawn]);
    return setNav;
}

// What the header reads out of GET /api/community/health. `online` is ours, not the
// node's: it records whether that call answered at all.
interface NodeHealthState {
    online: boolean;
    version?: string;
    minAppVersion?: string;
    appVersions?: AppStoreVersions;
    nodeName?: string;
    callsign?: string;
    memberCount?: number;
    postCount?: number;
    tree?: { totalMembers?: number };
    activity?: { totalPosts?: number };
}

/** Every screen, and over whichever is up a delete that has been asked for: no page, tab, link or Back takes it away. */
export function App() {
    return <><AppScreens /><DeleteRunDialog /></>;
}

function AppScreens() {
    // Every screen reads the new words the moment the language changes (lib/language.ts): App re-renders, and so does all of it.
    const [lang] = useLanguage();
    const deleteUp = !!useDeleteRun();
    // The app holds the account without its 12 words, one just made or brought back too: they are read at the tap that asks for
    // them (lib/without-words.ts, lib/identity.ts getMnemonic).
    const [identity, holdIdentity] = useState<BeanPoolIdentity | null>(null);
    const setIdentity = useCallback((account: BeanPoolIdentity | null) => holdIdentity(account && withoutWords(account)), []);
    const [loading, setLoading] = useState(true);
    /*
     * Waiting to be let in (DESIGN-shared-listing-door-fable.md §2.1, slice A1): the key this browser made when it asked
     * this community to let it in (lib/knock-key.ts), which no member has said yes to yet. It is never `identity`: every
     * member effect below keys on that, and the first one registers a key that is no member (lib/member-name.ts
     * openWithNodeName), which would let a stranger in without anyone's yes. The waiting page reads only the request's
     * own status. `knockYes`: a member said yes, and the welcome page redeems it with this key; `waitingDoor`: the
     * welcome page's invite form, which joins with this key too.
     */
    const [waitingKey, holdWaitingKey] = useState<BeanPoolIdentity | null>(null);
    const setWaitingKey = useCallback((account: BeanPoolIdentity | null) => holdWaitingKey(account && withoutWords(account)), []);
    const [knockYes, setKnockYes] = useState<{ invite: string; name: string } | null>(null);
    const [waitingDoor, setWaitingDoor] = useState<'invite' | null>(null);
    /*
     * `/app?door=handoff&n=<nonce>&from=<origin>` (DESIGN-global-yes-join-fable.md §2.1, slice Y1): the page that holds a
     * member's account in this browser opened this one to hand it over (pages/HandoffPage.tsx). Read once, at load, and taken
     * out of the address at once, so a reload or a later door never reads it again.
     */
    const [handoff, setHandoff] = useState(() => (typeof window !== 'undefined' ? handoffAtLoad(window.location.search, window.location.origin) : null));
    useEffect(() => { if (handoff) takeHandoffParams(); }, []); // once, at load
    // The hint the node reads at its bare address (front doors S15, lib/community-card.ts): with an account here `/`
    // opens this app as before; without one it shows a stranger the community's card. Said once the identity has loaded.
    // A browser waiting to be let in keeps it too, so `/` opens the waiting page rather than the card again.
    useEffect(() => {
        if (!loading) setAccountHint(!!identity || !!waitingKey);
    }, [loading, identity, waitingKey]);
    /*
     * With no identity: the global lobby (G9b) when the node shows visitors its listings and nothing is part way through
     * a join in this browser; otherwise the welcome page, as always. Decided once, from the node's own word; a node
     * that can't be asked gets the welcome page, which says so; a check for a join in flight that fails is taken as one
     * in flight (the welcome page reads it again), so nothing leaves the visitor on the loading screen.
     */
    const [visitorView, setVisitorView] = useState<{ kind: 'checking' } | { kind: 'welcome'; info: CommunityInfo | null } | { kind: 'lobby'; info: CommunityInfo }>({ kind: 'checking' });
    useEffect(() => {
        if (loading || identity || visitorView.kind !== 'checking') return;
        let cancelled = false;
        // `/app?door=ask` (a community's own Ask to join, A1) opens the welcome page's form, never the lobby.
        const askDoor = new URLSearchParams(window.location.search).get('door') === 'ask';
        Promise.all([communityInfoOnce().catch(() => null), joinInFlight().catch(() => true)])
            .then(([info, inFlight]) => {
                if (cancelled) return;
                setVisitorView(info && visitorsSeeListings(info) && !inFlight && !askDoor ? { kind: 'lobby', info } : { kind: 'welcome', info });
            });
        return () => { cancelled = true; };
    }, [loading, identity, visitorView.kind]);
    // Members land on Home (DESIGN-home-dashboard-fable.md §8): the Market is one tap away, and every link into it still opens it.
    const [activeTab, setActiveTab] = useState<Tab>('home');
    // Read by a door's callback that is made once (openComposerFromTool): the tab the door was on.
    const activeTabRef = useRef(activeTab);
    activeTabRef.current = activeTab;
    // Beans off here and the node shows previews (DESIGN-global-showcase-fable.md §4): the Ledger is Example Valley's.
    const beansMode = useFeatureMode('beans');
    const enterprisesMode = useFeatureMode('enterprises');
    const invitesMode = useFeatureMode('invites');
    // Whether this member may answer requests to join (front doors S2): the node takes knocks and the member may invite.
    const nodeInfo = useCommunityInfo();
    const doorAdmins = onlyAdminsInvite(nodeInfo);
    const [inviteRole, setInviteRole] = useState<InviteRole | undefined>(undefined);
    useEffect(() => {
        if (!doorAdmins || !identity) return;
        let alive = true;
        request<{ role?: unknown }>('GET', '/api/node-admin/me')
            .then((body) => { if (alive) setInviteRole(readInviteRole(body?.role)); })
            .catch((e) => { if (alive && roleReadRefused(e)) setInviteRole(null); });
        return () => { alive = false; };
    }, [doorAdmins, identity?.publicKey]);
    const canSeeKnocks = invitesMode !== 'preview' && takesKnocks(nodeInfo) && mayInviteHere(nodeInfo, inviteRole);
    const [projectsInitialStart, setProjectsInitialStart] = useState(false);
    const [peopleSubView, setPeopleSubView] = useState<'friends' | 'community' | 'invites'>('friends');
    const [peopleNavNonce, setPeopleNavNonce] = useState(0);
    // People → Community opened with Show credit on at a chip (the bell's ask, the Invites door): off again at the next visit.
    const [peopleCredit, setPeopleCredit] = useState<CreditStart | null>(null);
    useEffect(() => { if (activeTab !== 'people') setPeopleCredit(null); }, [activeTab]);
    // People → Invites was opened from the line "N people asked to join" (the Needs-you icon, Home's line): WantsToJoin says
    // so if they have all been answered by now, rather than showing nothing.
    const [peopleFromNotice, setPeopleFromNotice] = useState(false);
    const [showSettings, setShowSettings] = useState(false);
    const [settingsInitialMode, setSettingsInitialMode] = useState<'menu' | 'profile' | 'way-back' | 'guide' | 'area'>('menu');
    // Counts the openings: Settings stays up under a page over it, and an opening finds it at its index, or at the page it names,
    // wherever it was left. Every way in is this one (App.settingsOpenedAgain.test.tsx).
    const [settingsOpening, setSettingsOpening] = useState(0);
    const openSettings = (at: typeof settingsInitialMode = 'menu') => {
        setSettingsInitialMode(at);
        setSettingsOpening((n) => n + 1);
        setShowSettings(true);
    };
    // The guide page Settings opens at (Home's Tips card, Read more); null: the guide's front page.
    const [settingsGuidePage, setSettingsGuidePage] = useState<string | null>(null);
    // A sign-in added to an account made with 12 words (lib/link-signin.ts): what came of it, said in Settings.
    const [linkResult, setLinkResult] = useState<LinkResult | null>(null);
    // "Check now" on the owners' 12-words prompt opens Settings with that card open; closing Settings resets it.
    const [ownerWordsOpen, setOwnerWordsOpen] = useState(false);
    useEffect(() => { if (!showSettings) setOwnerWordsOpen(false); }, [showSettings]);
    // Where Settings opens is for that one open ("Show my 12 words" → Your way back in, Edit profile → the profile): closing
    // Settings, by any way, sets it back, so the next open from the header is the menu.
    useEffect(() => { if (!showSettings) { setSettingsInitialMode('menu'); setSettingsGuidePage(null); } }, [showSettings]);

    // ── The tour (DESIGN-getting-started-fable.md §2) and the "?" (§4) ──
    // Home starts the tour and owns what it writes (lib/tour-store.ts); the bar is drawn here, over the real tabs.
    const { run: tour, home: tourHomeNow, offered: tourOffered } = useTour();
    const tourRunning = !!tour && !!identity && tour.publicKey === identity.publicKey;

    // The member's copies on the global community come into step on load and when the tab comes back, as the phone's do when it
    // comes to the front: at most hourly, and only with a copy to tend (lib/show-on-global.ts). Loaded when used.
    useEffect(() => {
        if (!identity?.privateKey) return;
        const tend = () => {
            if (document.visibilityState === 'visible') void import('./lib/show-on-global').then((copies) => copies.tendCopiesSoon(identity)).catch(() => {});
        };
        tend();
        document.addEventListener('visibilitychange', tend);
        return () => document.removeEventListener('visibilitychange', tend);
    }, [identity]);
    const steps = tour ? tourSteps('web', tour.node) : [];
    const tourIndex = tour ? Math.min(tour.step, steps.length - 1) : 0;
    const tourTab = tourRunning ? steps[tourIndex]?.tab ?? null : null;
    // Each step shows its own tab (Settings and a page over the tabs close for it).
    useEffect(() => {
        if (!tourTab) return;
        setShowSettings(false);
        closePagesOver();
        // People is a pane of Chat: a member who opened it brought the tour to Chat's step, and stays where they went.
        setActiveTab((now) => (tourTab === 'messages' && now === 'people' ? now : tourTab as Tab));
    }, [tourTab, tourIndex]);
    // A tab the member opens during the tour moves the tour to that tab's step: it follows, never scolds.
    useEffect(() => {
        if (!tourRunning || activeTab === tourTab) return;
        // People is a pane of Chat: it belongs to Chat's step.
        const at = tourStepForTab(steps, activeTab === 'people' ? 'messages' : activeTab);
        if (at >= 0) moveTour(at);
    }, [activeTab]);
    const finishTour = (kind: 'done' | 'skipped') => {
        endTour(kind);
        setShowSettings(false);
        setActiveTab('home');
    };
    const [helpOpen, setHelpOpen] = useState(false);
    const [helpGuide, setHelpGuide] = useState<Guide | null>(() => {
        try { return getBundledGuide(); } catch { return null; }
    });
    useEffect(() => {
        const open = () => setHelpOpen(true);
        window.addEventListener(OPEN_HELP_EVENT, open);
        return () => window.removeEventListener(OPEN_HELP_EVENT, open);
    }, []);
    useEffect(() => {
        if (helpOpen && !helpGuide) {
            loadBundledGuide().then(setHelpGuide).catch(() => {});
        }
    }, [helpOpen, helpGuide]);
    const helpWords = helpSheetFor(helpGuide ? inShownLanguage(helpGuide) : null, webHelpKey({ tab: activeTab, settings: showSettings }));
    const [openConversationId, setOpenConversationId] = useState<string | null>(null);
    // Each arrival at the Chat tab from elsewhere (a notice, the bell, Home, a profile's Message): the tab shows Chats, not the
    // Forum side a member left it on (ChatTabPage). The tab's own button is not one of these.
    const [chatNavNonce, setChatNavNonce] = useState(0);
    // The tour's Chat step lands on Chats, as every arrival from elsewhere does, even when the member was already on the tab's
    // Forum side (T0's note); its words name both sides (core TOUR_WORDS.chatForum), so a switch during the step stays true.
    useEffect(() => { if (tourTab === 'messages') setChatNavNonce((n) => n + 1); }, [tourTab, tourIndex]);
    // Chat chosen in the menu (the side bar, or the bottom bar at phone width) while Chat already shows: the chat list again, on
    // the side the member picked, whatever was open over it (pages/ChatTabPage.tsx; Marty, 16 Nov). From another tab the page
    // is drawn afresh, at its list, so only a choice made on the tab itself counts.
    const [chatHomeNonce, setChatHomeNonce] = useState(0);
    // The one arrival that shows the Forum side instead: a forum notice, from the bell or a web push (slice F5).
    const [openChatForum, setOpenChatForum] = useState(false);
    // And the topic it opens on: a door to one topic (`/app?forumTopic=<id>`, or the one a visitor kept at Join to reply; slice F7).
    // Cleared with the flag once ChatTabPage takes them, so a later forum notice opens the Forum's list (#3228 review).
    const [openForumTopic, setOpenForumTopic] = useState<string | null>(null);
    // A door into the forum from elsewhere in the app (slice F9): a topic a listing, a group or a Learn page names, or the
    // "Start a community near you" section searched for a town. A new object each time, so the same door opens twice; taken
    // with the flag, as openForumTopic is (ChatTabPage keeps it only while that Forum stays picked).
    const [forumDoor, setForumDoor] = useState<ForumDoor | null>(null);
    useEffect(() => { if (activeTab !== 'messages') { setOpenChatForum(false); setOpenForumTopic(null); setForumDoor(null); } }, [activeTab]);
    // The Chat list's pane a way in names (`messages-groups`: the "your groups" rows; `messages-requests`: a request notice;
    // `messages`: the unread row), taken once by MessagesPage.
    const [openChatPane, setOpenChatPane] = useState<ConversationTab | null>(null);
    // Whether a chat is on the Chat tab's screen (MessagesPage onChatPage).
    const [chatOpen, setChatOpen] = useState(false);
    useEffect(() => { if (activeTab !== 'messages') setOpenChatPane(null); }, [activeTab]);
    // People is a pane of Chat, whose list stays mounted under it (ChatTabPage): a chat left open there is closed, as
    // choosing Chat's list would close it, so it is never read behind People.
    const tabBeforeRef = useRef(activeTab);
    useEffect(() => {
        const from = tabBeforeRef.current;
        tabBeforeRef.current = activeTab;
        if (from === 'messages' && activeTab === 'people') setChatHomeNonce(n => n + 1);
    }, [activeTab]);
    // Learn's "🫘 Thank {name}" (K8), and an enterprise's Send Beans (stall slice 3): the Ledger's Send form opens with the
    // recipient and the note filled in, taken once.
    const [ledgerSend, setLedgerSend] = useState<LedgerSendStart | null>(null);
    const clearLedgerSend = useCallback(() => setLedgerSend(null), []);
    const [openMarketPostId, setOpenMarketPostId] = useState<string | null>(null);
    // The deal a door named with its listing (Home, the header's needs-you icons): the listing opens at that deal (deals S4).
    const [openMarketTxId, setOpenMarketTxId] = useState<string | null>(null);
    // Whether the Market says so when that post can't be opened: yes for a member's own tap (navigateToTab), no for a link
    // the app arrived on (a shared /?post=, the lobby's kept listing), which lands quietly on the Market as before.
    // 'came-for': the listing a member came for from a copy on the global community (slice G4), whose line says so.
    const [openMarketPostSaysWhy, setOpenMarketPostSaysWhy] = useState<boolean | 'came-for'>(false);
    const [openMarketReviewTxId, setOpenMarketReviewTxId] = useState<string | null>(null);
    // A saved search's See more on Home: the words the Market's search opens with.
    const [openMarketSearch, setOpenMarketSearch] = useState<string | null>(null);
    const clearMarketSearch = useCallback(() => setOpenMarketSearch(null), []);
    // The calendar door on Home ("Calendar ›") and Market's calendar button: opens the calendar on MapPage.
    const [openMapCalendar, setOpenMapCalendar] = useState(false);
    const clearOpenMapCalendar = useCallback(() => setOpenMapCalendar(false), []);
    // The tab a door opened the calendar from: ✕ or Esc on the calendar returns the member there, as Back does on the phone.
    const [calendarReturnTab, setCalendarReturnTab] = useState<Tab | null>(null);
    const closeCalendarBack = useCallback(() => {
        if (calendarReturnTab) setActiveTab(calendarReturnTab);
        setCalendarReturnTab(null);
    }, [calendarReturnTab]);
    // Learn (local knowledge, slice K2): a page with no entry in the nav, as the Pulse is. A door names what to open (`learn`,
    // `learn-topic` + topic, `learn-search` + words, `learn-page` + id); "‹ Back" returns the member to the tab they came from.
    const [learnTarget, setLearnTarget] = useState<LearnTarget | null>(null);
    const clearLearnTarget = useCallback(() => setLearnTarget(null), []);
    const [learnReturnTab, setLearnReturnTab] = useState<Tab | null>(null);
    const closeLearnBack = useCallback(() => {
        setActiveTab(learnReturnTab ?? 'home');
        setLearnReturnTab(null);
    }, [learnReturnTab]);
    // Doors to the Market's filter (e.g. Home's "All events ›" opens the Events pill).
    const [openMarketFilter, setOpenMarketFilter] = useState<PostType | 'all' | 'for-you' | null>(null);
    const [pulseOpenItem, setPulseOpenItem] = useState<string | null>(null);
    const clearOpenMarketFilter = useCallback(() => setOpenMarketFilter(null), []);
    // Doors to Commons → Decide (lib/home-cards.ts DECIDE_DOOR: Home's Decide card, a vote in Needs you, the bell), taken once.
    const [openCommonsSection, setOpenCommonsSection] = useState<'decide' | null>(null);
    const clearOpenCommonsSection = useCallback(() => setOpenCommonsSection(null), []);
    // The Market's "Save this search to Home": the search Home opens the saved search's dialog with, taken once.
    const [saveSearchToHome, setSaveSearchToHome] = useState<HomeSearchSettings | null>(null);
    const clearSaveSearch = useCallback(() => setSaveSearchToHome(null), []);
    const [openNewPost, setOpenNewPost] = useState(false);
    // Where a door into New Post came from (lib/door-return.ts): the composer lives on the Map, and its ✕ takes the member back
    // there, as Back from the phone's new-listing does. Null for the Map's own +. Kept by THE INVARIANT (lib/door-return.ts):
    // the door's alone, used once, gone when its flow ends, untouched by a door raised over its composer.
    const [newPostReturn, setNewPostReturn] = useState<NewPostReturn<OpenTool> | null>(null);
    // The tab a door opened a Market item from, and that item (lib/door-return.ts itemDoorReturn): its Back returns there.
    const [itemReturn, setItemReturn] = useState<ItemReturn | null>(null);
    const [openNewPostGroupId, setOpenNewPostGroupId] = useState<string | undefined>(undefined);
    // Commons' Start something → Poll / Event, and First steps' "Ask for one thing you'd pay a neighbour for": the composer opens on
    // that kind ('map-post-poll' / 'map-post-event' / 'map-post-need').
    const [openNewPostType, setOpenNewPostType] = useState<'poll' | 'event' | 'need' | 'offer' | undefined>(undefined);
    // An event's "Show on map" (docs/events-on-the-map.md §3): the map centres on it.
    const [focusMapPostId, setFocusMapPostId] = useState<string | null>(null);
    const clearFocusMapPost = useCallback(() => setFocusMapPostId(null), []);
    // "Copy to a new date" from an event's host panel: the map owns the event create form, so the event id
    // travels there and MapPage fetches it signed (which is what carries the private note to its host).
    const [copyEventPostId, setCopyEventPostId] = useState<string | null>(null);
    const clearCopyEventPost = useCallback(() => setCopyEventPostId(null), []);
    // "Edit event" from an event's host panel: the map's event form opens in edit mode, filled from it.
    const [editEventPostId, setEditEventPostId] = useState<string | null>(null);
    const clearEditEventPost = useCallback(() => setEditEventPostId(null), []);
    const [openProfilePubkey, setOpenProfilePubkey] = useState<string | null>(null);
    const [openTreasuryPubkey, setOpenTreasuryPubkey] = useState<string | null>(null);
    const [openYourShop, setOpenYourShop] = useState(false);
    const [openShopId, setOpenShopId] = useState<string | null>(null);
    const [shopFromYourShop, setShopFromYourShop] = useState(false);
    const [openTreasuryTab, setOpenTreasuryTab] = useState<'page' | 'manage'>('page');
    // A chat group's info, opened over whatever is on screen: Home's vote line lands here (DESIGN-group-decisions S3).
    const [openGroup, setOpenGroup] = useState<Group | null>(null);
    // A group whose own read is refused, but whose votes still hold the reader (removed mid-vote from an invite-only group).
    const [openGroupVotes, setOpenGroupVotes] = useState<{ groupId: string; canVote: boolean } | null>(null);
    // The tools' covered page (DESIGN-tool-template-fable.md §1.3): the Tools screen (id null) or one tool at a screen.
    const [openTool, setOpenTool] = useState<OpenTool | null>(null);
    const openToolRef = useRef(openTool);
    openToolRef.current = openTool;
    // A tool's offer or need door: the composer opens with it filled in, and nothing is posted until the member taps Post.
    const [openDraft, setOpenDraft] = useState<ComposerDraft | null>(null);
    const clearOpenDraft = useCallback(() => setOpenDraft(null), []);
    // A tool's Home card, from its one offer: Home adds it as Add a card would, then lets go of it.
    const [addHomeCard, setAddHomeCard] = useState<string | null>(null);
    const clearAddHomeCard = useCallback(() => setAddHomeCard(null), []);
    const openComposerFromTool = useCallback((draft: ComposerDraft) => {
        // The composer's ✕ goes back where the draft came from: a forum topic, the tool (open again over its tab), or the tab. An
        // idea from the gift sheet over a refused Need is raised over the composer, and keeps its first door's (THE INVARIANT 4).
        const from = activeTabRef.current;
        const extra = { forumTopic: draft.forumTopicId ?? undefined, tool: openToolRef.current ?? undefined };
        setNewPostReturn(r => newPostDoorReturn(r, from, extra));
        setOpenTool(null);
        setShowSettings(false);
        setOpenDraft(draft);
        setActiveTab('map');
    }, []);
    // A member's profile, an enterprise's page, their shop or a tool: each drawn over the tabs, and over Settings (z-[110] to its 100).
    // On md+ the sidebar stays beside it, so its tabs and its cog can be tapped with one open.
    const otherPageOver = !!openTreasuryPubkey || !!openTool || (openYourShop && !!identity) || !!openShopId;
    const pageOver = !!openProfilePubkey || otherPageOver;
    // Below 768 px an open chat is the whole screen (slice CH3, the phone's own page): no app header, no bottom nav. From
    // 768 px the side bar stays beside it, as beside every page.
    const wideScreen = useWideScreen();
    const chatFullPage = chatOpen && !wideScreen && activeTab === 'messages' && !showSettings;
    const isBottomNavVisible = !pageOver && !chatFullPage;
    // A tab, from the sidebar or the bottom nav, is shown with nothing over it.
    const closePagesOver = () => {
        setOpenProfilePubkey(null);
        setOpenTreasuryPubkey(null);
        setOpenTreasuryTab('page');
        setOpenTool(null);
        setOpenYourShop(false);
        setOpenShopId(null);
        setShopFromYourShop(false);
    };
    // Opened from a chat's header and drawn over it: Back closes it first, and the chat is under it (lib/chat-back.ts).
    // A profile is on top of any other page, so the first Back is the profile's, whichever opened last.
    useOverChat(otherPageOver, () => (openProfilePubkey ? setOpenProfilePubkey(null) : closePagesOver()));
    useOverChat(!!openProfilePubkey, () => setOpenProfilePubkey(null));
    useOverChat(!!openGroup, () => setOpenGroup(null));
    useOverChat(!!openGroupVotes, () => setOpenGroupVotes(null));
    // The cog's, the sidebar's and the pill's: Settings as the member sees it. Opened, it closes a page over the tabs as a
    // tab does, or it opened under that page and nothing seemed to happen (tester, 23 Oct: from My profile the cog didn't
    // work, from Home it did); pressed only while Settings is what is on screen, so its tap closes only what is seen.
    // The Help dialog's ways into the guide open it so too: the sidebar's "?" is tapped with a page open beside it.
    const settingsSeen = showSettings && !pageOver;
    const setSettingsFromCog = (open: boolean) => {
        if (!open) { setShowSettings(false); return; }
        closePagesOver();
        openSettings();
    };

    useEffect(() => {
        if (typeof document !== 'undefined') {
            if (isBottomNavVisible) {
                document.documentElement.removeAttribute('data-bottom-nav');
                document.documentElement.classList.remove('bottom-nav-hidden');
                document.documentElement.style.removeProperty('--bottom-nav-height');
                document.documentElement.style.removeProperty('--bottom-nav-offset');
            } else {
                document.documentElement.setAttribute('data-bottom-nav', 'hidden');
                document.documentElement.classList.add('bottom-nav-hidden');
                document.documentElement.style.setProperty('--bottom-nav-height', '0px');
                document.documentElement.style.setProperty('--bottom-nav-offset', 'calc(env(safe-area-inset-bottom, 0px) + var(--tour-bar-height, 0px))');
            }
        }
        return () => {
            if (typeof document !== 'undefined') {
                document.documentElement.removeAttribute('data-bottom-nav');
                document.documentElement.classList.remove('bottom-nav-hidden');
                document.documentElement.style.removeProperty('--bottom-nav-height');
                document.documentElement.style.removeProperty('--bottom-nav-offset');
            }
        };
    }, [isBottomNavVisible]);
    const [theme, themePreference, setThemePreference] = useTheme();
    // Read again when a pause or its lift is shown (SystemAlerts): "Posting paused" follows it at once.
    const [standingKey, setStandingKey] = useState(0);
    const onAlertShown = useCallback((a: ShownAlert) => {
        if (a.kind === 'moderation_muted' || a.kind === 'moderation_unmuted') setStandingKey(k => k + 1);
    }, []);
    const [totalUnread, setTotalUnread] = useState(0);
    const [pendingDealsCount, setPendingDealsCount] = useState(0);
    const [myTransactions, setMyTransactions] = useState<MarketplaceTransaction[]>([]);
    // A listing the viewer has an open deal on is not applied from the live feed: its change can reject or cancel
    // the deal without a trade event of its own, so it rings the doorbell and this poll runs (lib/live-posts).
    // Set in the commit, not in a later effect, so a push landing in between is tested against these deals.
    const myTransactionsRef = useRef<MarketplaceTransaction[]>([]);
    useLayoutEffect(() => { myTransactionsRef.current = myTransactions; }, [myTransactions]);
    useEffect(() => registerLivePostTie(openDealTie(() => myTransactionsRef.current)), []);
    const [marketClickCount, setMarketClickCount] = useState(0);
    // null until the node has answered the membership check. The Market, Commons and Map pages wait for it
    // before asking for the viewer's balance, so a guest never sends that request; everything else reads
    // null as a member, as before.
    const [isGuest, setIsGuest] = useState<boolean | null>(null);
    // The sidebar's profile button shows the member's picture: asked once the node takes the key as a member (a guest
    // has no profile here), again after each save. With none, and one that fails to load: the ready-made one its key picks.
    const ownAvatar = useOwnAvatar(isGuest === false && identity ? identity.publicKey : null);
    const [showProfileSetup, setShowProfileSetup] = useState(false);
    // The install banner (rehearsal 14 Oct, B1) never sits on the tour or a screen drawn over the tabs, and a member is
    // first offered it once the tour has ended: while Home has not said, or says its Getting started card is up, it waits.
    const tourStillOffered = !!identity && isGuest === false && (tourOffered?.publicKey !== identity.publicKey || tourOffered.up);
    const installHeldBack = tourRunning || tourStillOffered || showSettings || showProfileSetup || !!openTreasuryPubkey || !!openProfilePubkey || !!openTool || openYourShop || !!openShopId;
    // "Your account is new" (G11-e): put away in this browser for this account; Settings keeps showing it.
    const [newAccountCardClosed, setNewAccountCardClosed] = useState(false);
    // The recent searches and "near you" answers (lib/members-on-demand) are kept by path alone: another account in this
    // tab asks afresh (#1965 review N5).
    useEffect(() => { forgetRecentLookups(); }, [identity?.publicKey]);
    useEffect(() => {
        try { setNewAccountCardClosed(!!identity?.publicKey && localStorage.getItem(`beanpool_new_account_card_closed_${identity.publicKey}`) === '1'); }
        catch { setNewAccountCardClosed(false); }
    }, [identity?.publicKey]);
    const closeNewAccountCard = useCallback(() => {
        setNewAccountCardClosed(true);
        try { if (identity?.publicKey) localStorage.setItem(`beanpool_new_account_card_closed_${identity.publicKey}`, '1'); } catch { /* private window */ }
    }, [identity?.publicKey]);
    const [showCommunityStatus, setShowCommunityStatus] = useState(false);
    const [communityHealth, setCommunityHealth] = useState<NodeHealthState | null>(null);
    // Each read of the node's health is numbered, and only the latest one's answer is kept: a slow read made before a
    // sign-in (no counts, where the node shares none) never lands on top of the member's read made after it.
    const healthReads = useRef(0);
    // The node's own version, once health has answered; the baked-in bundle version until then.
    const displayVersion = communityHealth?.version?.trim() || __APP_VERSION__;
    // A page left open across this server's upgrade: a reload loads the new one (lib/app-version.ts webAppBehindServer). Not
    // the phone app's floor, which no reload could meet: the web app is this server's own copy, and has no block.
    const serverVersionAhead = webAppBehindServer(__APP_VERSION__, communityHealth,
        !!getNodeApiUrl() && getNodeApiUrl() !== (typeof window !== 'undefined' ? window.location.origin : ''));

    const toggleCommunityStatus = () => {
        if (showCommunityStatus) {
            setShowCommunityStatus(false);
            return;
        }
        if (communityHealth?.online) {
            setShowCommunityStatus(true);
            return;
        }
        // Never loaded, or loaded offline: re-check, so a cold start or a dropped
        // connection recovers on a tap instead of needing a page reload.
        const read = ++healthReads.current;
        getCommunityHealth()
            .then(h => { if (read === healthReads.current) setCommunityHealth({ ...h, online: true }); setShowCommunityStatus(true); })
            .catch(() => { if (read === healthReads.current) setCommunityHealth(prev => ({ ...prev, online: false })); setShowCommunityStatus(true); });
    };

    // A member's web push (W2): kept at each open, and a click on a notification opened as the bell's tap, or refused once.
    const webPush = useWebPushMember(identity, isGuest === false, lang, (kind, data) => goToNoticeTarget(kind, data, navigateToTab));

    function navigateToTab(tab: string, contextId?: string, txId?: string) {
        // Home's Pulse card names the post tapped; the Pulse opens the row it is folded in (PulsePage openItemId).
        if (tab === 'pulse') setPulseOpenItem(contextId ?? null);
        if (tab === 'profile-setup') {
            setShowProfileSetup(true);
            return;
        }
        if (tab === 'map-post') {
            setNewPostReturn(r => newPostDoorReturn(r, activeTab));
            setActiveTab('map');
            setOpenNewPost(true);
            setOpenNewPostGroupId(contextId);
            return;
        }
        // `map-post-offer`: a bill's "Post an Offer" (components/Bills.tsx), the composer on an Offer as the phone opens it; and
        // the gift sheet's Something else, which over a refused Need on the Map keeps the first door's way back (THE INVARIANT 4).
        if (tab === 'map-post-poll' || tab === 'map-post-event' || tab === 'map-post-need' || tab === 'map-post-offer') {
            setNewPostReturn(r => newPostDoorReturn(r, activeTab));
            setActiveTab('map');
            setOpenNewPost(true);
            setOpenNewPostGroupId(undefined);
            setOpenNewPostType(tab === 'map-post-poll' ? 'poll' : tab === 'map-post-need' ? 'need' : tab === 'map-post-offer' ? 'offer' : 'event');
            return;
        }
        if (tab === 'map-event') {
            setActiveTab('map');
            if (contextId) setFocusMapPostId(contextId);
            return;
        }
        // An event's Copy and Edit, from its page in the Market: the form's ✕ goes back to that event, with the Back it had (the
        // door's way back only on the listing that door opened, keptItemBack).
        if (tab === 'map-copy-event' || tab === 'map-edit-event') {
            const eventId = activeTab === 'marketplace' && contextId ? parseCopyEventContext(contextId).id : null;
            const extra = eventId ? { postId: eventId, itemBack: keptItemBack(itemReturn, eventId) } : undefined;
            setNewPostReturn(r => newPostDoorReturn(r, activeTab, extra));
            setActiveTab('map');
            if (contextId) (tab === 'map-copy-event' ? setCopyEventPostId : setEditEventPostId)(contextId);
            return;
        }
        if (tab === 'map-calendar') {
            // The member asked for it from another tab: closing it takes them back there (Back, as on the phone). From the Map
            // itself the one standing is kept (THE INVARIANT 4; none once the Map has been left, 3).
            setCalendarReturnTab(r => activeTab === 'map' ? r : activeTab);
            setActiveTab('map');
            setOpenMapCalendar(true);
            return;
        }
        // Learn: the front, one topic, a search (the Market's "In Learn: 2 for …" line) or one page (a link, a bell line); and
        // (slice K4) the form (the New Post panel's fifth button, Home's first row), My suggestions and To check (a bell line).
        if (tab === 'learn' || tab === 'learn-topic' || tab === 'learn-search' || tab === 'learn-page'
            || tab === 'learn-suggest' || tab === 'learn-mine' || tab === 'learn-check') {
            setShowSettings(false);
            setLearnTarget(tab === 'learn-topic' ? { kind: 'topic', topic: contextId ?? '' }
                : tab === 'learn-search' ? { kind: 'search', q: contextId ?? '' }
                : tab === 'learn-page' && contextId ? { kind: 'page', id: contextId }
                : tab === 'learn-suggest' ? { kind: 'suggest' }
                : tab === 'learn-mine' ? { kind: 'mine' }
                : tab === 'learn-check' ? { kind: 'check' }
                : { kind: 'front' });
            // Asked for from another tab: Back returns there (from Learn itself, to where Learn was opened from).
            if (activeTab !== 'learn') setLearnReturnTab(activeTab);
            setActiveTab('learn');
            return;
        }
        // Commons' Start something → Poll or Event: the composer on that kind, its ✕ back on Commons (not through the Market).
        if (tab === 'marketplace' && (contextId === 'new-poll' || contextId === 'new-event')) {
            navigateToTab(contextId === 'new-poll' ? 'map-post-poll' : 'map-post-event');
            return;
        }
        if (tab === 'marketplace' && contextId === 'events') {
            setActiveTab('marketplace');
            setOpenMarketFilter('event');
            return;
        }
        // Home's "Asked near you" → See all Needs: the Market on its Needs pill.
        if (tab === 'marketplace' && contextId === 'needs') {
            setActiveTab('marketplace');
            setOpenMarketFilter('need');
            return;
        }
        // Home's Decide card → its polls line (lib/home-cards.ts POLLS_DOOR): the Market on its Polls pill, where polls live.
        if (tab === 'marketplace' && contextId === 'polls') {
            setActiveTab('marketplace');
            setOpenMarketFilter('poll');
            return;
        }
        // A Decision's door (DECIDE_DOOR): Commons on Decide, never on Groups, where no Decision is listed.
        if (tab === 'projects' && contextId === 'decide') {
            setActiveTab('projects');
            setOpenCommonsSection('decide');
            return;
        }
        if (tab === 'map') {
            setActiveTab('map');
            if (contextId) {
                setNewPostReturn(r => newPostDoorReturn(r, activeTab));
                setOpenNewPost(true);
                setOpenNewPostGroupId(contextId);
            }
            return;
        }
        // The Tools screen, or one tool: `<id>`, or `<id>?screen=<name>&key=<record>` (tools/route.ts).
        if (tab === 'tools' || tab === 'tool') {
            setShowSettings(false);
            setOpenTool(parseToolTarget(tab === 'tool' ? contextId : null));
            return;
        }
        if (tab === 'enterprise' || tab === 'treasury') {
            if (contextId) setOpenTreasuryPubkey(contextId);
            return;
        }
        // A bell row about a member (components/NeedsYouIcons.tsx goToNoticeTarget): their profile, over the page they are on.
        if (tab === 'member-profile') {
            if (contextId) setOpenProfilePubkey(contextId);
            return;
        }
        if (tab === 'shop-mine') {
            setOpenYourShop(true);
            return;
        }
        if (tab === 'shop') {
            if (contextId) setOpenShopId(contextId);
            else setOpenYourShop(true);
            return;
        }
        // A group's vote: the group's info, where its Decisions block is. Read first, so the sheet opens whole; a group
        // that can't be read now opens just its votes when they still hold the reader (#1784 review B1), else Commons.
        if (tab === 'group') {
            if (contextId) {
                landOnGroup(contextId).then(l => routeLanding(l, {
                    group: setOpenGroup, votes: setOpenGroupVotes, commons: () => setActiveTab('projects'),
                }));
            }
            return;
        }
        // From Home's cards: People's community list or its invites, and Settings at the profile.
        // The bell's `credit` row and the Invites door: Community with Show credit on at that chip (contextId: the chip, and for
        // a voucher's ask `vouchers:<their key>`). An unknown chip lands on All; a build without this screen lands on People.
        if (tab === 'people-credit') {
            const [chip, by] = (contextId ?? 'all').split(':');
            const chips: CreditFilter[] = ['all', 'no_credit', 'has_offers', 'mine', 'vouchers'];
            setPeopleCredit({ chip: chips.includes(chip as CreditFilter) ? (chip as CreditFilter) : 'all', by: by || undefined, nonce: Date.now() });
            setPeopleSubView('community');
            setPeopleFromNotice(false);
            setPeopleNavNonce(n => n + 1);
            setActiveTab('people');
            return;
        }
        if (tab === 'people-community' || tab === 'people-invites') {
            setPeopleCredit(null);
            setPeopleSubView(tab === 'people-invites' ? 'invites' : 'community');
            setPeopleFromNotice(tab === 'people-invites' && contextId === 'asked');
            setPeopleNavNonce(n => n + 1);
            setActiveTab('people');
            return;
        }
        if (tab === 'settings-profile') {
            openSettings('profile');
            return;
        }
        if (tab === 'settings-area') {
            openSettings('area');
            return;
        }
        // A chat's "Rate your partner": the Market with that trade's rating form open.
        if (tab === 'marketplace-review') {
            setActiveTab('marketplace');
            if (contextId) setOpenMarketReviewTxId(contextId);
            return;
        }
        // A saved search's See more: the Market with the words in its search.
        if (tab === 'marketplace-search') {
            setActiveTab('marketplace');
            setOpenMarketSearch(contextId ?? '');
            return;
        }
        // The Tips card's Read more: the members' guide in Settings, open at that page (Back walks to its front page).
        if (tab === 'guide') {
            setSettingsGuidePage(contextId ?? null);
            openSettings('guide');
            return;
        }
        // A forum door (slice F9): `forum-topic` + a topic's id ("Talked about in the forum", "Topics about this group", "From the
        // forum"), `forum-section` + a section's id (a group's own Topics row), or `forum-start-community` + a town, maybe '' (a
        // circle's card, the Find card): that section, searched for it.
        if (tab === 'forum-topic' || tab === 'forum-section' || tab === 'forum-start-community') {
            setOpenGroup(null);
            closePagesOver();
            setShowSettings(false);
            setActiveTab('messages');
            setChatNavNonce(n => n + 1);
            setOpenChatForum(true);
            setForumDoor(tab === 'forum-topic' ? { topic: contextId ?? null } : tab === 'forum-section' ? { section: contextId ?? '' } : { starter: 'start-community', q: contextId ?? '' });
            return;
        }
        // A forum notice (components/NeedsYouIcons.tsx goToNoticeTarget): the Chat tab on its Forum side.
        if (tab === 'messages-forum') {
            setActiveTab('messages');
            setChatNavNonce(n => n + 1);
            setOpenChatForum(true);
            return;
        }
        // The Chat tab on its Groups pane (the "your groups" rows), or on its requests (a request notice).
        if (tab === 'messages-groups' || tab === 'messages-requests') {
            setActiveTab('messages');
            setChatNavNonce(n => n + 1);
            setOpenChatPane(tab === 'messages-groups' ? 'groups' : 'requests');
            return;
        }
        setActiveTab(tab as Tab);
        if (tab === 'messages') setChatNavNonce(n => n + 1);
        if (tab === 'messages' && contextId) setOpenConversationId(contextId);
        else if (tab === 'messages') setOpenChatPane('messages');
        if (tab === 'marketplace' && contextId) { setOpenMarketPostSaysWhy(true); setOpenMarketPostId(contextId); setOpenMarketTxId(txId ?? null); }
        // An item a door opened from another tab: its Back returns there. Any other open of the Market has none: a bell row or a
        // web push tapped on the Map is its own door, and never takes the composer's way back (only an Edit's Save does,
        // openSavedEvent).
        if (tab === 'marketplace') {
            const back = itemDoorReturn(activeTab, contextId);
            setItemReturn(back && contextId ? { tab: back, postId: contextId } : null);
        }
        if (tab === 'projects' && contextId === 'start') setProjectsInitialStart(true);
    }

    // New Post's ✕ on a composer a door opened (MapPage onNewPostClosedBack): back where the door was (lib/door-return.ts).
    function closeNewPostBack() {
        const back = newPostReturn;
        setNewPostReturn(null);
        if (!back) return;
        if (back.forumTopic) { navigateToTab('forum-topic', back.forumTopic); return; }
        setActiveTab(back.tab);
        if (back.tool) setOpenTool(back.tool);
        if (back.tab === 'marketplace' && back.postId) {
            setOpenMarketPostSaysWhy(true);
            setOpenMarketPostId(back.postId);
            setOpenMarketTxId(null);
            setItemReturn(back.itemBack ? { tab: back.itemBack, postId: back.postId } : null);
        }
    }
    // An event's Edit saved (MapPage onEventSaved): back on that event in the Market, with the way back its Edit kept, and the
    // composer's way back used up (THE INVARIANT 2), so a later notice about the event takes none of it.
    function openSavedEvent(postId: string) {
        const back = newPostReturn;
        setNewPostReturn(null);
        navigateToTab('marketplace', postId);
        if (back?.postId === postId && back.itemBack) setItemReturn({ tab: back.itemBack, postId });
    }
    // The Map has taken the composer for its own (its + or the calendar's Start an event): a door's way back goes (3).
    const letGoNewPostReturn = useCallback(() => setNewPostReturn(null), []);
    // THE INVARIANT 3 (lib/door-return.ts): a change of tab, whatever made it (the nav, a bell row, a web push, a deep link, a
    // post made going on to the Market), ends every flow that lives on another tab, and its way back goes with it. A door sets
    // its way back and its tab together, so the door's own is kept.
    useEffect(() => {
        // One per way back (WAY_BACK_LIVES_ON's keys): a way back added there is not let go until it is named here too.
        const letGo: Record<ReturnType<typeof wayBacksLetGoOn>[number], () => void> = {
            newPost: () => setNewPostReturn(null),
            calendar: () => setCalendarReturnTab(null),
            item: () => setItemReturn(null),
            learn: () => setLearnReturnTab(null),
        };
        for (const wayBack of wayBacksLetGoOn(activeTab)) letGo[wayBack]();
    }, [activeTab]);
    // The Map's card, pin, list row and calendar open the item in the Market; its Back returns to the Map, which keeps its view.
    function openItemFromMap(postId: string) {
        navigateToTab('marketplace', postId);
        setItemReturn({ tab: 'map', postId });
    }
    // Back from the item a door opened: the tab the door was on.
    const itemBack = useCallback(() => {
        if (itemReturn) setActiveTab(itemReturn.tab);
        setItemReturn(null);
    }, [itemReturn]);
    // The Market has moved on from the door's listing (MarketplacePage backTo.onLetGo): its way back goes with it.
    const letGoItemReturn = useCallback(() => setItemReturn(null), []);
    const marketBackTo = itemReturn ? { label: t(BACK_TO[itemReturn.tab]), onBack: itemBack, onLetGo: letGoItemReturn } : null;

    // `/app#profile=<key>` (node Settings' "View my profile"): read once on load, opened once the identity has loaded.
    const [linkedProfile, setLinkedProfile] = useState<string | null>(null);
    useEffect(() => { setLinkedProfile(takeProfileFragment()); }, []);
    useEffect(() => {
        if (!identity || !linkedProfile) return;
        setOpenProfilePubkey(linkedProfile);
        setLinkedProfile(null);
    }, [identity, linkedProfile]);

    // `/?post=<id>` — a shared event (or any shared post). The same link the phone app claims, so one link
    // works for everyone; somebody who is not a member of this community never gets here, because the
    // identity gate shows them the join page instead, which is the right landing for them.
    const [linkedPost, setLinkedPost] = useState<string | null>(null);
    // `/?post=<id>&peek=<ticket>`: a post a member shared outside the community (front doors S6). Read before the post
    // param is taken, and the ticket taken out of the address: a stranger here reads that one post (pages/PeekPage.tsx);
    // a member opens it as any shared post, through `post` below.
    // Read in the initializer (which may run twice), taken out of the address in the effect, and kept for this tab so a
    // stranger who reloads is still on that post (lib/peek.ts keepPeek). A link with another query forgets it; so does an
    // account here, below, and taking a door.
    const [peekParam, setPeekParam] = useState(() => (typeof window !== 'undefined' ? peekAtLoad() : null));
    useEffect(() => {
        if (peekParam) keepPeek(peekParam);
        else if (window.location.search) forgetKeptPeek();
        takePeekParam();
        setLinkedPost(linkedPostAtLoad());
    }, []); // once, at load: what the address carried then
    useEffect(() => { if (identity) forgetKeptPeek(); }, [identity]);
    const clearLinkedPost = useCallback(() => setLinkedPost(null), []);

    // `/app?forumTopic=<id>` or `/app?forum=1`, the forum's public pages' Join to reply (slice F7; core forumDoorOfSearch): a
    // visitor reads it in the lobby's Forum tab, a member in the Chat tab's Forum, as does a visitor who joined from the lobby's
    // own Join to reply (the topic kept in this tab).
    const [linkedForum, setLinkedForum] = useState<{ topic: string | null } | null>(() => (typeof window !== 'undefined' ? forumDoorOfSearch(window.location.search) : null));
    useEffect(() => {
        if (!linkedForum) return;
        try {
            const params = new URLSearchParams(window.location.search);
            params.delete('forumTopic');
            params.delete('forum');
            const qs = params.toString();
            window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash || ''}`);
        } catch { /* the topic still opens; the parameter stays in the address bar */ }
    }, []); // once, at load
    const clearLinkedForum = useCallback(() => setLinkedForum(null), []);
    useEffect(() => {
        if (!identity) return;
        const kept = takeKeptLinkedTopic();
        const door = linkedForum ?? (kept ? { topic: kept } : null);
        if (!door) return;
        setLinkedForum(null);
        setActiveTab('messages');
        setOpenChatForum(true);
        setOpenForumTopic(door.topic);
    }, [identity, linkedForum]);

    // `/?ask=<host>`, from a local community's card (front doors S15): the lobby keeps it in this tab for after the
    // join, as it keeps a shared listing; a member lands on Home with the Find card on that community (above the cards
    // where Home draws no Find card).
    const [askParam] = useState(() => takeAskParam());
    const [askedCommunity, setAskedCommunity] = useState<string | null>(null);
    // Once per page, at the first identity: the identity object is replaced later (a profile saved), and that is no ask.
    const askTaken = useRef(false);
    useEffect(() => {
        if (!identity || askTaken.current) return;
        askTaken.current = true;
        const kept = takeKeptAskedCommunity();
        const asked = askParam ?? kept;
        if (!asked) return;
        setActiveTab('home');
        setAskedCommunity(asked);
    }, [identity, askParam]);
    const clearAskedCommunity = useCallback(() => setAskedCommunity(null), []);

    // `/app?knock=<host>#notice=…`, a click on a notice from a community this member asked from Home (global yes Y2,
    // lib/knock-landing.ts): taken out of the address as the page opens, before the member's own notice check reads the
    // fragment; then, at the first identity, Home with the Find card on that community's row, or for a forgery nothing
    // opened and the warning once.
    const [knockLanding] = useState(() => takeKnockLanding());
    const [knockRow, setKnockRow] = useState<string | null>(null);
    const [knockForged, setKnockForged] = useState(false);
    const knockTaken = useRef(false);
    useEffect(() => {
        if (!identity || !knockLanding || knockTaken.current) return;
        knockTaken.current = true;
        if (knockLandingFor(knockLanding, identity.publicKey) === 'forged') {
            setKnockForged(true);
            return;
        }
        setActiveTab('home');
        setKnockRow(knockLanding.origin);
    }, [identity, knockLanding]);
    const clearKnockRow = useCallback(() => setKnockRow(null), []);
    // The bell's row for a yes (global yes Y3, lib/yes-bell.ts): the same landing, from a tap.
    useEffect(() => {
        const land = (e: Event) => {
            const url = (e as CustomEvent<unknown>).detail;
            if (typeof url !== 'string') return;
            setActiveTab('home');
            setKnockRow(url);
        };
        window.addEventListener(KNOCK_ROW_EVENT, land);
        return () => window.removeEventListener(KNOCK_ROW_EVENT, land);
    }, []);

    // `/?shop=<id>` — a shared shop link.
    const [linkedShop, setLinkedShop] = useState<string | null>(null);
    useEffect(() => { setLinkedShop(takeShopParam()); }, []);
    useEffect(() => {
        if (!linkedShop) return;
        if (linkedShop === 'mine') {
            if (!identity) return;
            setOpenYourShop(true);
        } else {
            setOpenShopId(linkedShop);
        }
        setLinkedShop(null);
    }, [linkedShop, identity]);
    // On the global lobby a visitor reads the shared listing first; the lobby keeps it in this tab (a join by sign-in
    // leaves the page), and it opens here once, when they have joined. Before the address's own, so that one wins.
    // Or the listing a member came for from a copy on the global community (slice G4): the handoff's Join kept it for this
    // community, and it opens once, with a line if it has gone. The lobby's own kept listing is only read when there is none.
    useEffect(() => {
        if (!identity) return;
        const cameFor = takeKeptLinkedPost(Date.now(), window.location.host);
        const kept = cameFor ?? takeKeptLinkedPost();
        if (!kept) return;
        setActiveTab('marketplace');
        setItemReturn(null);
        setOpenMarketPostSaysWhy(cameFor ? 'came-for' : false);
        setOpenMarketPostId(kept);
    }, [identity]);
    useEffect(() => {
        if (!identity || !linkedPost) return;
        setActiveTab('marketplace');
        setItemReturn(null);
        setOpenMarketPostSaysWhy(false);
        setOpenMarketPostId(linkedPost);
        setLinkedPost(null);
    }, [identity, linkedPost]);

    // Load existing identity and initial community health on mount
    useEffect(() => {
        let mounted = true;

        loadIdentity()
            .then(id => {
                if (!mounted) return;
                // The key a request to join made, not let in yet: the waiting page, never the member app.
                if (id && isKnockKey(id)) setWaitingKey(id);
                else setIdentity(id);
            })
            .finally(() => { if (mounted) setLoading(false); });

        const read = ++healthReads.current;
        getCommunityHealth()
            .then(h => { if (mounted && read === healthReads.current) setCommunityHealth({ ...h, online: true }); })
            .catch(() => { if (mounted && read === healthReads.current) setCommunityHealth(prev => ({ ...prev, online: false })); });

        retryPendingReports().catch(() => {});
        const handleOnline = () => {
            retryPendingReports().catch(() => {});
        };
        window.addEventListener('online', handleOnline);
        // A community that was down with the network up says nothing when it is back.
        const reportsAgain = setInterval(handleOnline, 5 * 60 * 1000);

        return () => {
            mounted = false;
            clearInterval(reportsAgain);
            window.removeEventListener('online', handleOnline);
        };
    }, []);

    /*
     * Health again whenever the key this page signs with changes without a reload: a join, a sign-in, a sign-out, a re-key.
     * Where the owners share no counts (Share Member Count off), the node gives them only to a member's signed read, and the
     * page-load read above went as whoever this browser held then. The first identity after the load is that read's own
     * (lib/api.ts request() signs with the stored key), so it is not asked twice.
     */
    const healthReadAs = useRef<string | null | undefined>(undefined);
    useEffect(() => {
        if (loading) return;
        const key = identity?.publicKey ?? null;
        const before = healthReadAs.current;
        healthReadAs.current = key;
        if (before === undefined || before === key) return;
        const read = ++healthReads.current;
        getCommunityHealth()
            .then(h => { if (read === healthReads.current) setCommunityHealth({ ...h, online: true }); })
            .catch(() => { if (read === healthReads.current) setCommunityHealth(prev => ({ ...prev, online: false })); });
    }, [identity?.publicKey, loading]);

    /*
     * A member back from a provider (two-doors design §2.5): a sign-in this browser left to add to an account made with
     * 12 words. The answer is read and taken out of the address bar at once (captureAuthReturn), matched to the link this
     * browser started for this account, and finished; Settings opens with the result. A return nobody here started for
     * this account is dropped, and so is the link record: nothing else on a member's page takes a sign-in.
     */
    useEffect(() => {
        if (!identity) return;
        const ret = captureAuthReturn();
        if (!ret) return;
        consumeCapturedAuthReturn();
        if (!isLinkReturn(ret, identity)) {
            clearPendingLink();
            return;
        }
        let cancelled = false;
        finishLink(identity, ret).then((result) => {
            if (cancelled) return;
            setLinkResult(result);
            openSettings();
        });
        return () => { cancelled = true; };
    }, [identity]);

    // A delete asked for in this tab before the page was loaded again, whose answer it never heard (lib/delete-run.ts).
    useEffect(() => { if (identity) resumeDelete(identity); }, [identity]);

    // The account's block list, which the community keeps for it (lib/blocklist): read from the node now, again when the
    // node rings, and never kept in this browser. A list an older build kept here moves up to this account, once.
    useEffect(() => {
        if (!identity?.publicKey) return;
        return startBlocklist(identity.publicKey);
    }, [identity?.publicKey]);

    // Connect to BeanPool Node once identity is loaded
    useEffect(() => {
        if (!identity) return;

        // The node's alerts, live and kept for this member, are SystemAlerts' (below).
        connectToAnchor();
        // Membership for the guest/member UI, and the name: the node's name for this key is the member's, so this browser
        // takes it whenever the two differ (a join the node numbered or cut, a rename saved on the node and not here, a
        // restore while offline). A key that is no member is registered as before; a member never is, because that
        // register could only rename them back to this browser's copy (lib/member-name.ts).
        let cancelled = false;
        openWithNodeName(identity)
            .then(r => {
                if (cancelled) return;
                setIsGuest(!r.isMember);
                if (r.identity) setIdentity(r.identity);
            })
            // Unknown after a failed check: treat as a member so the pages waiting on it still load.
            .catch(() => { if (!cancelled) setIsGuest(prev => prev ?? false); });
        return () => { cancelled = true; };
    }, [identity]);

    // The identity in flight, read at await-resolution time rather than captured. The previous
    // guard compared `identity.publicKey !== currentPubkey` — both sides come from the same
    // closure, so it was always false and guarded nothing: a fetch resolving after a logout or an
    // account switch wrote the OLD account's transactions into the new one's view.
    const identityPubkeyRef = useRef<string | null>(null);
    useEffect(() => {
        identityPubkeyRef.current = identity?.publicKey ?? null;
        // Clear on switch or logout, so the next account never briefly renders the last one's
        // deals while its first fetch is still in flight.
        setMyTransactions([]);
        setPendingDealsCount(0);
        setTotalUnread(0);
    }, [identity?.publicKey]);

    const refreshTransactions = useCallback(async () => {
        if (!identity) return;
        const currentPubkey = identity.publicKey;
        try {
            // Deals in preview (the global node): Your deals is Example Valley's, and the member's own are never asked.
            if (!(await readsOwn('escrow'))) return;
            const txs = await getMyMarketplaceTransactions(currentPubkey);
            if (identityPubkeyRef.current !== currentPubkey) return;
            setMyTransactions(txs);
            setPendingDealsCount(dealsNeedingMe(txs, currentPubkey).length);
        } catch { /* offline */ }
    }, [identity?.publicKey]);

    // Poll unread message count and active deals
    useEffect(() => {
        if (!identity) return;
        let interval: ReturnType<typeof setInterval> | null = null;
        // Guards the awaits below: the effect re-runs on identity change, so without this a poll
        // started by the previous identity can resolve afterwards and write that member's counts
        // over the new one's — or set state on an unmounted tree.
        let cancelled = false;
        let lastPollTime = 0;
        const POLL_FLOOR_MS = 2000;
        let pollPromise: Promise<void> | null = null;

        const pollUnread = async () => {
            if (pollPromise) return pollPromise;
            const p = (async () => {
                try {
                    // Settled independently, not awaited in sequence. These were chained, so a failing
                    // /api/conversations threw out of the try before transactions were ever fetched —
                    // and since MarketplacePage stopped polling transactions itself and now reads them
                    // from here, one unrelated endpoint erroring starved the whole marketplace view.
                    // The member's own deals only where deals are not in preview (lib/features readsOwn): on the
                    // global node Your deals is Example Valley's, and null here leaves the counts as they are.
                    // The badge asks for its number and no more: the counts route, never the whole list. `requests` stays
                    // out of it: a message request makes no badge until it is accepted.
                    const [unreadResult, txResult] = await Promise.allSettled([
                        getMyUnread(identity.publicKey),
                        readsOwn('escrow').then((reads) => (reads ? getMyMarketplaceTransactions(identity.publicKey) : null)),
                    ]);
                    if (cancelled) return;

                    if (unreadResult.status === 'fulfilled') {
                        setTotalUnread(unreadResult.value.unread || 0);
                    }

                    if (txResult.status === 'fulfilled' && txResult.value) {
                        const txs = txResult.value;
                        setMyTransactions(txs);
                        setPendingDealsCount(dealsNeedingMe(txs, identity.publicKey).length);
                    }

                    // Both failing means nothing was refreshed, so this must NOT count as a
                    // poll: stamping it would start the cooldown and suppress the retry, and it
                    // must reject so the coordinator does not advance the delta cursor past data
                    // that never arrived. One of the two failing is tolerated on purpose — that
                    // is why they are settled independently rather than chained.
                    if (unreadResult.status === 'rejected' && txResult.status === 'rejected') {
                        throw unreadResult.reason;
                    }
                    lastPollTime = Date.now();
                } finally {
                    pollPromise = null;
                }
            })();
            pollPromise = p;
            return p;
        };

        // The number while the tab is hidden, when the title is all a member reads of it. The poll has stopped but the socket
        // stays open, so the activity that brings a line brings this read: the count alone, never the deals, and never inside
        // the poll's floor. Activity inside the floor waits it out instead of being dropped, because a hidden tab has no poll
        // to catch up later and the last line of a burst would never reach the number. Not held in `pollPromise`: a member's
        // return must still read the deals, and from then on that read owns the number, so this one's answer is dropped.
        // Throws as pollUnread does, so the coordinator does not advance the delta cursor past a read that failed.
        const readCountHidden = async (stampFloor = true) => {
            const floor = lastPollTime + POLL_FLOOR_MS - Date.now();
            if (floor > 0) await new Promise((resolve) => setTimeout(resolve, floor));
            if (cancelled || !document.hidden) return;
            const { unread } = await getMyUnread(identity.publicKey);
            if (cancelled || !document.hidden) return;
            setTotalUnread(unread || 0);
            if (stampFloor) lastPollTime = Date.now();
        };

        const startPolling = () => {
            if (!interval) {
                pollUnread().catch(() => {});
                interval = setInterval(() => {
                    pollUnread().catch(() => {});
                }, withJitter(300_000));
            }
        };

        const stopPolling = () => {
            if (interval) {
                clearInterval(interval);
                interval = null;
            }
        };

        const handleVisibilityChange = () => {
            if (document.hidden) {
                stopPolling();
                // What the tab leaves with is what it keeps until the next doorbell, so it leaves with the right number.
                readCountHidden(false).catch(() => {});
            } else {
                startPolling();
            }
        };

        if (!document.hidden) {
            startPolling();
        }

        document.addEventListener('visibilitychange', handleVisibilityChange);

        // Fast path: update unread counts immediately on WebSocket activity.
        // The promise is RETURNED, not fired and forgotten: the coordinator only advances the
        // delta cursor when every listener resolved, so a listener that swallows its own
        // completion makes that check meaningless and lets the cursor move past data that
        // never arrived.
        // Coalesces with visibilitychange / reconnect sync if already in-flight or polled within 2000ms.
        // `chats`: a run asked for only by new listings by someone else leaves it out (lib/sync-coordinator SyncScope).
        const unsubscribe = onSyncActivity(() => {
            if (pollPromise) return pollPromise;
            if (document.hidden) return readCountHidden();
            if (Date.now() - lastPollTime < POLL_FLOOR_MS) return;
            return pollUnread();
        }, { chats: true });

        // After a conversation's unread lines are marked read on the server:
        // App's count refreshes immediately. Must read after the mark has landed (the event only fires
        // once the mark has landed), bypasses the 2s cooldown, and if a poll is currently in-flight,
        // awaits it and runs a fresh poll so the count does not stay stale.
        let refreshQueued = false;
        const refreshAfterRead = async (): Promise<void> => {
            if (cancelled) return;
            if (pollPromise) {
                if (refreshQueued) return;
                refreshQueued = true;
                try {
                    await pollPromise;
                } catch {
                    /* in-flight poll failure is handled by pollUnread */
                }
                refreshQueued = false;
                if (cancelled) return;
                return refreshAfterRead();
            }
            try {
                await pollUnread();
            } catch {
                /* network failure: next scheduled poll will retry */
            }
        };

        const unsubRead = onConversationRead(() => {
            if (cancelled) return;
            void refreshAfterRead();
        });

        return () => {
            cancelled = true;
            stopPolling();
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            unsubscribe();
            unsubRead();
        };
    }, [identity]);

    // The browser tab shows the Chat badge's number, so a tab in the background still says a message is waiting.
    // The title is a words-layer sentence (lib/page-words.ts), so a language switch redraws it with the number still on it.
    useEffect(() => {
        setTitleUnread(totalUnread);
    }, [totalUnread]);

    // The six main tabs, the phone's and in its order (core's MAIN_TABS); People is a pane inside Chat, as on the phone.
    // The tabs' names are the phone's tab words (word(…, 'tab')), so one translation serves both.
    const tabOf = (id: MainTabId) => ({ id: MAIN_TAB_ROUTES[id].web as Tab, ...TAB_LOOK[id] });
    // The screen's own title; People shows Chat's, being one of its panes.
    const activeTabEntry = MAIN_TABS.map(tabOf).find(tb => tb.id === (activeTab === 'people' ? 'messages' : activeTab));
    // The tabs on the strips: a node with Beans off takes Ledger off (and Commons, where Decisions are off too) unless it
    // previews them, by core's one rule, which the phone's tab bar reads too. Only the strips change: the screens still
    // open from a link, and keep their header title (activeTabEntry). Before the node's info arrives, every tab is drawn.
    const STRIP_TABS = mainTabsFor(nodeInfo?.features).map(tabOf);
    // The bottom bar's names are fitted again when the words change, the tabs on the row do, or another tab is lit.
    const fitNavLabels = useFitNavLabels([lang, activeTab, showSettings, ...STRIP_TABS.map(tb => tb.id)].join(' '));
    // The side menu has its own Pulse, right after the Market (Marty's pick 2 of 14 Nov 2026, DESIGN-pulse-home-fable.md
    // question 2), and its own People, right after Chat (it has the room: DESIGN-web-phone-parity §4.2). The bottom bar has
    // neither: the Pulse's door is the Market's and People is a pane in Chat, and those tabs stay lit on them.
    const SIDE_TABS: { id: Tab; label: WordKey; emoji: string }[] = STRIP_TABS.flatMap(tb => (tb.id === 'marketplace'
        ? [tb, { id: 'pulse' as Tab, label: word('Pulse', 'tab'), emoji: '📡' }]
        : tb.id === 'messages'
            ? [tb, { id: 'people' as Tab, label: word('People', 'tab'), emoji: '👥' }]
            : [tb]));

    // The mobile header's title (none on the map, which shows the community's name); MobileHeader sends the sync chip to its
    // dot alone where the title wouldn't fit beside the chip's words.
    const headerTitle = activeTab !== 'map' || showSettings ? (activeTab === 'pulse' ? t('The Pulse') : activeTab === 'learn' ? t(KNOWLEDGE_NAMES.place) : activeTabEntry ? t(activeTabEntry.label) : '') : null;

    // The handoff's door, before anything else: it answers the page that opened it whether or not an account is held here.
    if (handoff && !loading) {
        return (
            <div className="page-wallpaper" data-testid="welcome-wallpaper">
                <HandoffPage
                    handoff={handoff}
                    onOpen={() => setHandoff(null)}
                    onJoin={({ account, invite, name }) => {
                        // The listing the member came for from a copy (slice G4), kept from this Join, never before it: it
                        // opens once they are in (the identity effect above).
                        if (handoff.listing) keepLinkedPost(handoff.listing, Date.now(), window.location.host);
                        // Kept as the waiting key (established); the welcome page redeems the yes with it (WelcomePage handleCreate).
                        setHandoff(null);
                        setWaitingDoor(null);
                        setKnockYes({ invite, name });
                        setWaitingKey(account);
                    }}
                    onMember={(member) => {
                        if (handoff.listing) keepLinkedPost(handoff.listing, Date.now(), window.location.host);
                        setHandoff(null);
                        beginAccountEpoch();
                        setWaitingKey(null);
                        setKnockYes(null);
                        setWaitingDoor(null);
                        setIdentity(member);
                    }}
                />
            </div>
        );
    }

    if (loading || (!identity && visitorView.kind === 'checking')) {
        return (
            <div style={{
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                minHeight: '100vh',
                color: '#888',
                fontSize: '1.1rem',
            }}>
                {t('Loading...')}
            </div>
        );
    }

    // First-run gate: the global lobby for a visitor with no key, where the node shows visitors its listings (G9b).
    if (!identity) {
        // Signed in here, with no reload: the account is this page's own from now (lib/account-epoch.ts), whatever
        // sign-out in another tab this page heard while it held no account.
        const signedInHere = (signedIn: BeanPoolIdentity) => {
            // The key a request to join made, which no community has let in: the waiting page, never the member app,
            // whichever screen handed it back (the welcome page's "this browser holds an account" screen offers the key
            // it holds; review 4508428601). Its mark goes only once a community has it as a member (enterAsInvited).
            if (isKnockKey(signedIn)) {
                setKnockYes(null);
                setWaitingDoor(null);
                setWaitingKey(signedIn);
                return;
            }
            beginAccountEpoch();
            setWaitingKey(null);
            setKnockYes(null);
            setWaitingDoor(null);
            setIdentity(signedIn);
        };
        // Sent from the shared post's page or the card's form: this browser now waits to be let in.
        const askedHere = (asker: BeanPoolIdentity) => {
            forgetKeptPeek();
            setPeekParam(null);
            setWaitingKey(asker);
        };
        const welcomeAt = (door: 'invite' | 'signin') => {
            try { window.history.replaceState(window.history.state, '', `${window.location.pathname}?door=${door}`); } catch { /* the page opens at its start */ }
        };
        if (waitingKey && !knockYes && !waitingDoor) {
            return (
                <KnockWaitingPage
                    identity={waitingKey}
                    onJoin={setKnockYes}
                    onInvite={() => { welcomeAt('invite'); setWaitingDoor('invite'); }}
                    onSignIn={() => { welcomeAt('signin'); setWaitingKey(null); }}
                    onForgotten={() => setWaitingKey(null)}
                />
            );
        }
        if (waitingKey) {
            // A yes to redeem with this key, or the invite form, which joins with it too (WelcomePage handleCreate).
            return (
                <div className="page-wallpaper" data-testid="welcome-wallpaper">
                    <WelcomePage
                        onComplete={signedInHere}
                        knockYes={knockYes ?? undefined}
                        onBackToRequest={() => { setKnockYes(null); setWaitingDoor(null); }}
                        initialInfo={visitorView.kind === 'welcome' ? visitorView.info ?? undefined : undefined}
                    />
                </div>
            );
        }
        if (visitorView.kind === 'lobby') {
            return <GuestLobby info={visitorView.info} health={communityHealth} onComplete={signedInHere} linkedPostId={linkedPost} onLinkedPostTaken={clearLinkedPost} askedCommunity={askParam} linkedForum={linkedForum} onLinkedForumTaken={clearLinkedForum} />;
        }
        // A stranger with a link a member shared outside: that one post first, then this community's doors. Its invite
        // form and its ways back are the welcome page's, which reads where to start from `?door=` (lib/community-card.ts).
        if (peekParam) {
            const toWelcome = (door: 'invite' | 'signin') => {
                forgetKeptPeek();
                try { window.history.replaceState(window.history.state, '', `${window.location.pathname}?door=${door}`); } catch { /* the page opens at its start */ }
                setPeekParam(null);
            };
            return <PeekPage postId={peekParam.postId} ticket={peekParam.ticket} onWelcome={toWelcome} onAsked={askedHere} />;
        }
        // The node's answer, read once above, so the welcome page doesn't ask again; with none it asks, and says so.
        return (
            <div className="page-wallpaper" data-testid="welcome-wallpaper">
                <FormerAddressBanner />
                <WelcomePage onComplete={signedInHere} onAsked={askedHere} initialInfo={visitorView.kind === 'welcome' ? visitorView.info ?? undefined : undefined} />
            </div>
        );
    }

    // The community's status, opened from the header's title (or, on the map, its name).
    const statusFigures = healthFigures(communityHealth);
    const communityStatus = showCommunityStatus && communityHealth && (
        <div 
            className="absolute top-full mt-2 bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-700 rounded-xl shadow-xl p-4 min-w-[220px] z-50 pointer-events-auto"
            onClick={e => e.stopPropagation()}
        >
            <div className="flex items-center gap-2 mb-3">
                <span className={`w-2.5 h-2.5 rounded-full ${communityHealth.online ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.6)]' : 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.6)]'}`} />
                <span className="font-bold text-sm text-nature-900 dark:text-white">
                    {communityHealth.online ? t('Online') : t('Offline')}
                </span>
            </div>
            <div className="space-y-1.5 text-xs text-nature-600 dark:text-nature-300">
                <div className="flex justify-between">
                    <span>{t('Node:')}</span>
                    <span className="font-mono font-semibold">{communityHealth.nodeName || communityHealth.callsign || t('Local')}</span>
                </div>
                {/* Each count only where the node gave it (lib/shared-figure.ts): a hidden one is left out, never shown as 0. */}
                {statusFigures.members !== null && (
                    <div className="flex justify-between" data-testid="community-status-members">
                        <span>{t('Members:')}</span>
                        <span className="font-mono font-semibold">{statusFigures.members}</span>
                    </div>
                )}
                {statusFigures.posts !== null && (
                    <div className="flex justify-between" data-testid="community-status-posts">
                        <span>{t('Active Posts:')}</span>
                        <span className="font-mono font-semibold">{statusFigures.posts}</span>
                    </div>
                )}
            </div>
            <button
                onClick={() => setShowCommunityStatus(false)}
                className="mt-3 w-full py-1 text-xs font-semibold text-center text-text-muted hover:text-nature-800 dark:hover:text-white transition-colors"
            >
                {t('Close')}
            </button>
        </div>
    );

    return (
        <div 
            className={`flex h-screen overflow-hidden text-text-primary ${!isBottomNavVisible ? 'bottom-nav-hidden' : ''}`}
            data-bottom-nav={isBottomNavVisible ? 'visible' : 'hidden'}
            style={{
                ...(!isBottomNavVisible ? {
                    '--bottom-nav-height': '0px',
                    '--bottom-nav-offset': 'calc(env(safe-area-inset-bottom, 0px) + var(--tour-bar-height, 0px))',
                } : {})
            } as React.CSSProperties}
        >
            {/* Desktop Left Sidebar (Visible on md and larger) */}
            <aside className="hidden md:flex flex-col w-64 shrink-0 bg-nature-50 dark:bg-nature-950 border-r border-nature-200 dark:border-nature-800 z-50">
                {/* Brand Logo Header */}
                <div className="p-4 border-b border-nature-200 dark:border-nature-800 flex items-center justify-between">
                    <div 
                        className="flex items-center gap-2 cursor-pointer"
                        onClick={() => {
                            setActiveTab('home');
                            setShowSettings(false);
                            closePagesOver();
                        }}
                    >
                        <img src="/bean.png" alt={t('BeanPool Icon')} className="w-9 h-9 object-contain drop-shadow-sm" />
                        <div className="flex flex-col">
                            <span className="font-extrabold text-xl tracking-tight text-rainbow brand-on-page">{t('BeanPool')}</span>
                            <span
                                className="text-[10px] font-bold text-amber-700 dark:text-amber-500 tracking-wider"
                                aria-label={t('Version {version}', { version: displayVersion })}
                            >{t('v{version}', { version: displayVersion })}</span>
                        </div>
                    </div>
                </div>

                {/* Navigation Tab Links */}
                <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
                    {SIDE_TABS.map((tab) => {
                        const isActive = activeTab === tab.id && !showSettings;
                        return (
                            <button
                                key={tab.id}
                                aria-current={isActive ? 'page' : undefined}
                                onClick={() => {
                                    if (tab.id === 'marketplace') setMarketClickCount(c => c + 1);
                                    if (tab.id === 'people' && activeTab !== 'people') { setPeopleSubView('friends'); setPeopleFromNotice(false); }
                                    if (tab.id === 'messages' && (activeTab === 'messages' || activeTab === 'people')) setChatHomeNonce(n => n + 1);
                                    setActiveTab(tab.id);
                                    setShowSettings(false);
                                    closePagesOver();
                                }}
                                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl font-bold text-sm transition-all duration-200 cursor-pointer ${
                                    isActive
                                        ? 'bg-nature-200 dark:bg-nature-800 text-nature-900 dark:text-white shadow-sm'
                                        : 'text-nature-600 dark:text-nature-400 hover:bg-nature-100 dark:hover:bg-nature-900 hover:text-nature-900 dark:hover:text-nature-200'
                                }`}
                            >
                                <div className="flex items-center gap-3">
                                    <span className="text-xl">{tab.emoji}</span>
                                    <span>{t(tab.label)}</span>
                                </div>
                                {tab.id === 'messages' && totalUnread > 0 && (
                                    <span className="bg-bp-cta-fill text-bp-cta-on text-xs font-black px-2 py-0.5 rounded-full shadow-sm">
                                        {totalUnread > 99 ? '99+' : totalUnread}
                                    </span>
                                )}
                                {tab.id === 'marketplace' && pendingDealsCount > 0 && (
                                    <span
                                        className="text-xs font-black px-2 py-0.5 rounded-full shadow-sm"
                                        style={{ background: 'var(--bp-danger-fill)', color: 'var(--bp-danger-on)' }}
                                    >
                                        {pendingDealsCount}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </nav>

                {/* Sidebar Footer Controls */}
                <div className="p-3 border-t border-nature-200 dark:border-nature-800 space-y-2 bg-nature-100/50 dark:bg-nature-900/50">
                    <SidebarStatus
                        isGuest={isGuest}
                        identityPubkey={identity?.publicKey}
                        activeTab={activeTab}
                        onNavigate={(tab, ctxId, txId) => {
                            closePagesOver();
                            navigateToTab(tab, ctxId, txId);
                        }}
                        settingsSeen={settingsSeen}
                        setShowSettings={setSettingsFromCog}
                    />

                    {identity && (
                        <button
                            onClick={() => setOpenProfilePubkey(identity.publicKey)}
                            className="w-full flex items-center gap-2.5 p-2 rounded-xl bg-white dark:bg-nature-950 border border-nature-200 dark:border-nature-800 hover:border-nature-400 dark:hover:border-nature-600 transition-colors cursor-pointer text-left"
                        >
                            {/* The member's own picture, at the size it is kept; while it loads, where there is none and where
                                it fails to load, the ready-made picture the key picks (MemberAvatar), never bare initials. */}
                            <div className="w-8 h-8 rounded-full bg-nature-200 dark:bg-nature-700 shrink-0 overflow-hidden">
                                <MemberAvatar avatarUrl={ownAvatar} pubkey={identity.publicKey} callsign={identity.callsign} size={32} alt={t('Your Photo')} />
                            </div>
                            <div className="flex flex-col truncate">
                                <span className="font-bold text-xs truncate text-nature-900 dark:text-white">{identity.callsign || t('Anonymous')}</span>
                                <span className="text-[10px] text-text-muted">{t('View Profile')}</span>
                            </div>
                        </button>
                    )}
                </div>
            </aside>

            {/* Main Content Viewport */}
            <div className="flex-1 flex flex-col h-full overflow-hidden relative">
                {/* A click on a notification this community did not sign for this account (web push W2): said once, nothing opened. */}
                {(webPush.forged || knockForged) && (
                    <div role="alert" data-testid="forged-notice" className="w-full bg-bp-gold-fill text-bp-gold-on px-3 sm:px-4 py-2.5 flex items-start justify-between gap-2 text-sm font-medium shrink-0 z-[120]">
                        <span className="leading-snug min-w-0">{t(TELL_ME_WORDS.forged)}</span>
                        <button type="button" onClick={() => { webPush.dismissForged(); setKnockForged(false); }} aria-label={t('Close')}
                            className="min-w-[48px] min-h-[48px] -my-2 -mr-2 flex items-center justify-center bg-transparent border-none cursor-pointer text-bp-gold-on text-lg shrink-0">✕</button>
                    </div>
                )}
                {/* A report of the member's that waits, or was given up on: said once (lib/blocklist.ts) */}
                <ReportNewsBar />
                {/* This page is older than the server it came from: Refresh loads the server's own (non-dismissible) */}
                {serverVersionAhead && (
                    <div
                        role="alert"
                        aria-live="assertive"
                        className="w-full bg-bp-gold-fill text-bp-gold-on px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-md z-[120] text-sm font-medium border-b border-bp-gold-fill shrink-0"
                    >
                        <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                            <span className="text-lg shrink-0" aria-hidden="true">⚠️</span>
                            <div className="leading-tight">
                                <span className="font-bold">{t('BeanPool has been updated:')} </span>
                                <span className="text-xs sm:text-sm">
                                    {t('this page is version {page} and your community now runs {node}. Refresh to load it.', { page: __APP_VERSION__, node: serverVersionAhead })}
                                </span>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => window.location.reload()}
                            className="px-3 py-1.5 bg-white text-amber-900 font-bold rounded-lg text-xs hover:bg-amber-50 active:scale-95 transition-all cursor-pointer border-none shadow-sm shrink-0"
                        >
                            {t('Refresh')}
                        </button>
                    </div>
                )}

                {/* Opened at a name this community had before: where it lives now (lost-name L4). */}
                <FormerAddressBanner signedIn isGuest={isGuest} />

                {/* Header with Premium Dynamic AI Banner (Mobile only) */}
                <MobileHeader
                    hidden={chatFullPage}
                    activeTab={activeTab}
                    showSettings={showSettings}
                    title={headerTitle}
                    isGuest={isGuest}
                    identityPubkey={identity?.publicKey}
                    communityStatus={communityStatus}
                    onTitleClick={toggleCommunityStatus}
                    settingsSeen={settingsSeen}
                    setShowSettings={setSettingsFromCog}
                    onOpenProfile={(pubkey) => setOpenProfilePubkey(pubkey)}
                    onNavigate={(tab, ctxId, txId) => {
                        closePagesOver();
                        navigateToTab(tab, ctxId, txId);
                    }}
                />

                {/* Main Scrollable Canvas */}
                <main style={{
                    flex: 1,
                    minHeight: 0,
                    overflowY: (activeTab === 'map' && !showSettings) ? 'hidden' : 'auto',
                    paddingBottom: (activeTab === 'map' && !showSettings) ? '0' : 'var(--bottom-nav-offset)',
                    position: 'relative',
                }} className="md:pb-0">
                    {showSettings && (
                        // zIndex 100 ties the mobile header and bottom nav, so DOM order decides: Settings
                        // (in <main>) draws over the header before it, keeping its own Back tappable, and
                        // under the bottom nav after it, which stays usable. At 60 Back sat under the header.
                        // .page-overlay (index.css) places the layer: full bleed on a phone, but starting past
                        // the w-64 sidebar on md+, where covering it left it visible and swallowing clicks.
                        // zIndex stays inline — the stacking above is what this mount is about.
                        <div data-testid="settings-overlay" className="page-overlay" style={{ zIndex: 100, overflowY: 'auto' }}>
                            <SettingsPage
                                identity={identity}
                                onIdentityUpdated={(updated) => { setIdentity(updated); setShowSettings(false); }}
                                onBack={() => { setShowSettings(false); setLinkResult(null); }}
                                themePreference={themePreference}
                                onThemePreferenceChange={setThemePreference}
                                initialMode={settingsInitialMode}
                                opening={settingsOpening}
                                initialGuidePage={settingsGuidePage}
                                linkResult={linkResult}
                                openOwnerWordsCheck={ownerWordsOpen}
                                covered={pageOver || helpOpen}
                                onReRunSetup={() => { setShowSettings(false); setShowProfileSetup(true); }}
                                nodeVersion={communityHealth?.version?.trim() || undefined}
                            />
                        </div>
                    )}

                    {showProfileSetup && (
                        // 110: above the mobile header and the bottom nav (both 100), or the last step's Back sits under the nav.
                        <div data-testid="profile-setup-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 110, overflowY: 'auto', background: 'var(--bg-primary)' }}>
                            <ProfileSetup
                                identity={identity}
                                onDone={() => setShowProfileSetup(false)}
                                onIdentityUpdated={(updated) => setIdentity(updated)}
                            />
                        </div>
                    )}

                    {/* Tab content — always mounted when not in settings */}
                    {!showSettings && (
                        <>
                            {activeTab !== 'map' && (
                                // With nothing to say it takes no room from a chat that is the whole screen.
                                <div className={`max-w-xl mx-auto px-4 pt-2${chatFullPage ? ' empty:hidden' : ''}`}>
                                    <RecoveryAlertBanner identity={identity} />
                                    <OwnerWordsPrompt
                                        publicKey={identity?.publicKey}
                                        identity={identity}
                                        onCheckNow={() => { setOwnerWordsOpen(true); openSettings(); }}
                                    />
                                    {/* A member only: a guest has no standing here to read. A pause is never put away. */}
                                    {isGuest === false && <ModerationPauseCard refreshKey={standingKey} />}
                                    {/* The new account's limits and One way back show on Home only (rehearsal 14 Oct, S1): above
                                        every tab they pushed the Market, Commons and Ledger below the first screen at 320 px. */}
                                    {isGuest === false && activeTab === 'home' && !newAccountCardClosed && (
                                        <NewAccountCard onClose={closeNewAccountCard} />
                                    )}
                                    {/* Joined with 12 words alone, One way back is Home's `safety` card, in its place among the
                                        cards (pages/HomePage.tsx), and not repeated above the other tabs. */}
                                </div>
                            )}
                            {activeTab === 'map' && (
                                <Suspense fallback={<div className="flex-1 flex items-center justify-center">{t('Loading map...')}</div>}>
                                    <MapPage
                                        identity={identity}
                                        openNewPost={openNewPost}
                                        initialGroupId={openNewPostGroupId}
                                        initialPostType={openNewPostType}
                                        onOpenNewPostHandled={() => { setOpenNewPost(false); setOpenNewPostGroupId(undefined); setOpenNewPostType(undefined); }}
                                        openDraft={openDraft}
                                        onDraftOpened={clearOpenDraft}
                                        onNavigate={(tab, ctxId) => navigateToTab(tab, ctxId)}
                                        onOpenTreasury={(pubkey) => setOpenTreasuryPubkey(pubkey)}
                                        isMember={isGuest === null ? null : !isGuest}
                                        covered={pageOver}
                                        focusPostId={focusMapPostId}
                                        onFocusPostHandled={clearFocusMapPost}
                                        copyEventPostId={copyEventPostId}
                                        onCopyEventHandled={clearCopyEventPost}
                                        editEventPostId={editEventPostId}
                                        onEditEventHandled={clearEditEventPost}
                                        openCalendar={openMapCalendar}
                                        onOpenCalendarHandled={clearOpenMapCalendar}
                                        onCalendarClosedBack={closeCalendarBack}
                                        onNewPostClosedBack={closeNewPostBack}
                                        onNewPostLetGo={letGoNewPostReturn}
                                        onEventSaved={openSavedEvent}
                                        onOpenItem={openItemFromMap}
                                    />
                                </Suspense>
                            )}
                            {activeTab === 'home' && (
                                <HomePage
                                    identity={identity}
                                    saveSearch={saveSearchToHome}
                                    onSaveSearchTaken={clearSaveSearch}
                                    addCardType={addHomeCard}
                                    onAddCardTaken={clearAddHomeCard}
                                    onNavigate={(tab, ctxId, txId) => navigateToTab(tab, ctxId, txId)}
                                    onComposer={openComposerFromTool}
                                    onSeeWords={() => openSettings('way-back')}
                                    askedCommunity={askedCommunity}
                                    onAskedCommunitySeen={clearAskedCommunity}
                                    knockRow={knockRow}
                                    onKnockRowSeen={clearKnockRow}
                                />
                            )}
                            {activeTab === 'marketplace' && (
                                <MarketplacePage
                                    identity={identity}
                                    marketClickCount={marketClickCount}
                                    openPostId={openMarketPostId}
                                    openTxId={openMarketTxId}
                                    onPostOpened={() => { setOpenMarketPostId(null); setOpenMarketTxId(null); }}
                                    sayWhenPostUnopened={openMarketPostSaysWhy}
                                    backTo={marketBackTo}
                                    openReviewTxId={openMarketReviewTxId}
                                    onReviewOpened={() => setOpenMarketReviewTxId(null)}
                                    openSearch={openMarketSearch}
                                    onSearchOpened={clearMarketSearch}
                                    openFilter={openMarketFilter}
                                    onFilterOpened={clearOpenMarketFilter}
                                    onSaveSearch={(settings) => { setSaveSearchToHome(settings); setActiveTab('home'); }}
                                    onComposer={openComposerFromTool}
                                    onNavigate={(tab, ctxId) => navigateToTab(tab, ctxId)}
                                    onOpenProfile={(pubkey) => setOpenProfilePubkey(pubkey)}
                                    transactions={myTransactions}
                                    onRefreshTransactions={refreshTransactions}
                                    isMember={isGuest === null ? null : !isGuest}
                                />
                            )}
                            {activeTab === 'pulse' && (
                                <PulsePage
                                    identity={identity}
                                    onOpenProfile={(pubkey) => setOpenProfilePubkey(pubkey)}
                                    profile={nodeInfo?.profile}
                                    onNavigate={(tab, ctxId) => navigateToTab(tab, ctxId)}
                                    openItemId={pulseOpenItem}
                                    onOpenItemTaken={() => setPulseOpenItem(null)}
                                />
                            )}
                            {activeTab === 'learn' && (
                                <LearnPage
                                    identity={identity}
                                    target={learnTarget}
                                    onTargetTaken={clearLearnTarget}
                                    onBack={closeLearnBack}
                                    onOpenProfile={(pubkey) => setOpenProfilePubkey(pubkey)}
                                    onNavigate={(tab, ctxId) => navigateToTab(tab, ctxId)}
                                    onNearYou={() => { closePagesOver(); setActiveTab('home'); }}
                                    onThank={beansMode === 'live' ? (send) => { setLedgerSend(send); setActiveTab('ledger'); } : undefined}
                                />
                            )}
                            {(activeTab === 'messages' || activeTab === 'people') && (
                                <ChatTabPage
                                    identity={identity}
                                    openConversationId={openConversationId}
                                    navNonce={chatNavNonce}
                                    homeNonce={chatHomeNonce}
                                    openForum={openChatForum}
                                    openForumTopic={openForumTopic}
                                    openForumDoor={forumDoor}
                                    onComposer={openComposerFromTool}
                                    onForumOpened={() => { setOpenChatForum(false); setOpenForumTopic(null); setForumDoor(null); }}
                                    onConversationOpened={() => setOpenConversationId(null)}
                                    onChatPage={setChatOpen}
                                    openPane={openChatPane}
                                    onPaneOpened={() => setOpenChatPane(null)}
                                    onNavigate={(tab, ctxId, txId) => navigateToTab(tab, ctxId, txId)}
                                    onOpenProfile={(pubkey) => setOpenProfilePubkey(pubkey)}
                                    onPeople={() => { setPeopleSubView('friends'); setPeopleFromNotice(false); setActiveTab('people'); }}
                                    onChatPane={(pane) => { setOpenChatPane(pane); setActiveTab('messages'); }}
                                    people={activeTab !== 'people' ? undefined : (
                                        <PeoplePage
                                            inChat
                                            identity={identity}
                                            initialView={peopleSubView}
                                            navNonce={peopleNavNonce}
                                            onViewChange={(v) => { setPeopleSubView(v); setPeopleFromNotice(false); }}
                                            fromNotice={peopleFromNotice}
                                            onNavigate={(tab, ctxId) => navigateToTab(tab, ctxId)}
                                            onOpenProfile={(pubkey) => setOpenProfilePubkey(pubkey)}
                                            preview={invitesMode === 'preview'}
                                            canSeeKnocks={canSeeKnocks}
                                            creditStart={peopleCredit}
                                            onNearYou={() => setActiveTab('home')}
                                            onGuide={(slug) => navigateToTab('guide', slug)}
                                        />
                                    )}
                                />
                            )}
                            {activeTab === 'ledger' && (
                                <LedgerPage identity={identity} onNavigate={navigateToTab} isMember={!isGuest} preview={beansMode === 'preview'} deals={myTransactions}
                                    sendStart={ledgerSend} onSendStartTaken={clearLedgerSend}
                                    onNearYou={() => setActiveTab('home')} onGuide={(slug) => navigateToTab('guide', slug)} />
                            )}
                            {activeTab === 'projects' && (
                                <ProjectsPage
                                    identity={identity}
                                    onOpenTreasury={(pubkey, tab) => {
                                        setOpenTreasuryTab(tab ?? 'page');
                                        setOpenTreasuryPubkey(pubkey);
                                    }}
                                    onNavigate={(tab, ctxId) => navigateToTab(tab, ctxId)}
                                    isMember={isGuest === null ? null : !isGuest}
                                    initialStart={projectsInitialStart}
                                    onStartOpened={() => setProjectsInitialStart(false)}
                                    openSection={openCommonsSection}
                                    onSectionOpened={clearOpenCommonsSection}
                                />
                            )}
                        </>
                    )}

                    {openGroup && (
                        <GroupDetailModal
                            group={openGroup}
                            isOpen
                            onClose={() => setOpenGroup(null)}
                            myPubkey={identity?.publicKey}
                            identity={identity}
                            onNavigate={(tab, ctxId) => navigateToTab(tab, ctxId)}
                        />
                    )}
                    {openGroupVotes && (
                        <GroupVotesSheet groupId={openGroupVotes.groupId} canVote={openGroupVotes.canVote} myPubkey={identity?.publicKey ?? null} onClose={() => setOpenGroupVotes(null)} />
                    )}

                    {/* The tools' covered page: the Tools screen or one tool, each tool its own chunk. */}
                    {openTool && identity && (
                        <Suspense fallback={<div className="page-overlay z-[110] flex items-center justify-center text-nature-600 dark:text-nature-300">{t('Loading...')}</div>}>
                            <ToolsPage
                                identity={identity}
                                open={openTool}
                                onOpen={setOpenTool}
                                onClose={() => setOpenTool(null)}
                                onComposer={openComposerFromTool}
                                onGuide={(slug) => { setOpenTool(null); navigateToTab('guide', slug); }}
                                onAddHomeCard={(type) => { setOpenTool(null); setAddHomeCard(type); setShowSettings(false); setActiveTab('home'); }}
                                onShop={() => { setOpenTool(null); setOpenYourShop(true); }}
                            />
                        </Suspense>
                    )}

                    {/* Treasury Detail Overlay */}
                    {openTreasuryPubkey && (
                        <TreasuryDetailPage
                            identity={identity}
                            isMember={!isGuest}
                            pubkey={openTreasuryPubkey}
                            initialTab={openTreasuryTab}
                            enterprisesPreview={enterprisesMode === 'preview'}
                            onNearYou={() => { closePagesOver(); setActiveTab('home'); }}
                            onGuide={(slug) => { closePagesOver(); navigateToTab('guide', slug); }}
                            onBack={() => {
                                setOpenTreasuryPubkey(null);
                                setOpenTreasuryTab('page');
                            }}
                            onNavigatePost={(postId) => {
                                closePagesOver();
                                navigateToTab('marketplace', postId);
                            }}
                            onOpenProfile={(pubkey) => setOpenProfilePubkey(pubkey)}
                            onMessage={(pubkey) => {
                                closePagesOver();
                                navigateToTab('messages', pubkey);
                            }}
                            onSendBeans={beansMode === 'live' ? (key) => {
                                closePagesOver();
                                setLedgerSend({ to: key, note: '', enterprise: true });
                                setActiveTab('ledger');
                            } : undefined}
                        />
                    )}
                    {/* Public Profile Overlay — after the enterprise page: both stack at z-[110], so document order puts a
                        profile opened from a keeper row on top, and Back returns to the enterprise page. Leaving the
                        profile for anywhere else closes the enterprise page too, and a tool the sidebar's profile button
                        opened it over (review, 22 Oct); so do the enterprise page's own ways out. */}
                    {openProfilePubkey && (
                        <PublicProfilePage
                            identity={identity}
                            pubkey={openProfilePubkey}
                            onBack={() => setOpenProfilePubkey(null)}
                            onOpenProfile={(pubkey) => setOpenProfilePubkey(pubkey)}
                            onOpenTreasury={(pubkey) => {
                                setOpenProfilePubkey(null);
                                setOpenTreasuryPubkey(pubkey);
                            }}
                            onMessage={(pubkey) => {
                                closePagesOver();
                                navigateToTab('messages', pubkey);
                            }}
                            onNavigatePost={(postId) => {
                                closePagesOver();
                                navigateToTab('marketplace', postId);
                            }}
                            onEditProfile={() => {
                                closePagesOver();
                                openSettings('profile');
                            }}
                            onNavigateTab={(tab, subView) => {
                                closePagesOver();
                                // The 🏘️ sheet's How it works: a guide page, as every other screen opens one.
                                if (tab === 'guide') { navigateToTab('guide', subView); return; }
                                if (tab === 'people' && subView) {
                                    setPeopleSubView(subView as any);
                                    setPeopleFromNotice(false);
                                }
                                setActiveTab(tab as any);
                                setShowSettings(false);
                            }}
                        />
                    )}

                    {/* Your shop Overlay */}
                    {openYourShop && identity && (
                        <YourShopPage
                            identity={identity}
                            onBack={() => setOpenYourShop(false)}
                            onOpenShop={(shopId: string) => {
                                setOpenYourShop(false);
                                setShopFromYourShop(true);
                                setOpenShopId(shopId);
                            }}
                            onOpenPost={(postId) => {
                                closePagesOver();
                                navigateToTab('marketplace', postId);
                            }}
                            onOpenTools={() => {
                                setOpenYourShop(false);
                                setOpenTool({ id: null, screen: 'main', key: null });
                            }}
                            onOpenDeals={() => {
                                closePagesOver();
                                navigateToTab('marketplace', 'deals_active');
                            }}
                        />
                    )}

                    {/* Shop Detail Overlay */}
                    {openShopId && (
                        <ShopDetailPage
                            id={openShopId}
                            identity={identity}
                            showsBeans={beansMode === 'live'}
                            onBack={() => {
                                setOpenShopId(null);
                                if (shopFromYourShop) {
                                    setShopFromYourShop(false);
                                    setOpenYourShop(true);
                                }
                            }}
                            onOpenYourShop={() => {
                                setOpenShopId(null);
                                setShopFromYourShop(false);
                                setOpenYourShop(true);
                            }}
                            onOpenEnterprise={(pubkey) => {
                                setOpenShopId(null);
                                setShopFromYourShop(false);
                                setOpenTreasuryPubkey(pubkey);
                            }}
                            onOpenProfile={(pubkey) => {
                                setOpenShopId(null);
                                setShopFromYourShop(false);
                                setOpenProfilePubkey(pubkey);
                            }}
                            onOpenPost={(postId) => {
                                closePagesOver();
                                navigateToTab('marketplace', postId);
                            }}
                            onMessage={(pubkey) => {
                                closePagesOver();
                                navigateToTab('messages', pubkey);
                            }}
                        />
                    )}

                </main>

                {/* Bottom nav — mobile only */}
                <nav 
                    // Visibility lives in the classes, never in `style`: an inline `display`
                    // beats `md:hidden`, which kept the bottom bar on screen next to the
                    // desktop sidebar at every width instead of swapping at 768px.
                    className={`relative bottom-nav-bar ${isBottomNavVisible ? 'flex' : 'hidden'} md:hidden`}
                    data-testid="mobile-bottom-nav"
                    ref={fitNavLabels}
                    style={{
                    position: 'fixed',
                    bottom: 0,
                    left: 0,
                    right: 0,
                    backgroundImage: 'var(--banner-image)',
                    backgroundSize: '150% auto',
                    backgroundPosition: 'center',
                    borderTop: '1px solid #111',
                    zIndex: 100,
                    padding: '0.2rem 4px calc(0.2rem + env(safe-area-inset-bottom, 0px))',
                }}>
                    <div className="absolute inset-0 bg-black/30 pointer-events-none" />
                    <div className="relative z-10 w-full flex gap-px sm:gap-1">
                    {STRIP_TABS.map((tab) => {
                        // The Pulse opens from the Market's door and People is a pane of Chat: that tab stays lit while either shows.
                        const isActive = (activeTab === tab.id || (tab.id === 'marketplace' && activeTab === 'pulse')
                            || (tab.id === 'messages' && activeTab === 'people')) && !showSettings;
                        return (
                        <button
                            key={tab.id}
                            onClick={() => {
                                if (tab.id === 'marketplace') {
                                    setMarketClickCount(c => c + 1);
                                }
                                if (tab.id === 'messages' && (activeTab === 'messages' || activeTab === 'people')) setChatHomeNonce(n => n + 1);
                                setActiveTab(tab.id);
                                setShowSettings(false);
                                closePagesOver();
                            }}
                            style={{
                                // Width follows label length (floor 4, the emoji's width), so "Commons"
                                // gets the room it needs instead of every tab shrinking to fit it.
                                flexGrow: navTabWeight(t(tab.label)),
                                flexShrink: 1,
                                flexBasis: 0,
                                minWidth: NAV_TAB_MIN_WIDTH,
                                padding: 0,
                                background: 'transparent',
                                border: 'none',
                                cursor: 'pointer',
                            }}
                        >
                            <div style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                margin: '0 auto',
                                width: '100%',
                                gap: '0.1rem',
                                padding: '0.15rem 0',
                                borderRadius: '10px',
                                background: 'rgba(0,0,0,0.45)',
                                border: '1px solid rgba(255,255,255,0.05)',
                                boxShadow: '0 2px 4px rgba(0,0,0,0.3)',
                                color: isActive ? undefined : '#fefefe',
                                transition: 'all 0.2s',
                            }}>
                                <span className="text-dark-aura" style={{ fontSize: '1.5rem', position: 'relative' }}>
                                    {tab.emoji}
                                    {tab.id === 'messages' && totalUnread > 0 && (
                                        <span style={{
                                            position: 'absolute',
                                            top: '-6px',
                                            right: '-10px',
                                            background: 'var(--bp-danger-fill)',
                                            color: 'var(--bp-danger-on)',
                                            fontSize: '0.6rem',
                                            fontWeight: 700,
                                            minWidth: '16px',
                                            height: '16px',
                                            borderRadius: '8px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            padding: '0 3px',
                                            lineHeight: 1,
                                            boxShadow: '0 0 6px var(--bp-danger-fill)',
                                            textShadow: 'none',
                                        }}>
                                            {totalUnread > 99 ? '99+' : totalUnread}
                                        </span>
                                    )}
                                    {tab.id === 'marketplace' && pendingDealsCount > 0 && (
                                        <span style={{
                                            position: 'absolute',
                                            top: '-6px',
                                            right: '-10px',
                                            background: 'var(--bp-danger-fill)',
                                            color: 'var(--bp-danger-on)',
                                            fontSize: '0.6rem',
                                            fontWeight: 700,
                                            minWidth: '16px',
                                            height: '16px',
                                            borderRadius: '8px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            padding: '0 3px',
                                            lineHeight: 1,
                                            boxShadow: '0 0 6px var(--bp-danger-fill)',
                                            textShadow: 'none',
                                        }}>
                                            {pendingDealsCount}
                                        </span>
                                    )}
                                </span>
                                {/* Sized by the screen (NAV_LABEL_FONT_SIZE): a text-scaled rem cut "Market" and
                                    "Commons" on a 320px phone at 1.3x. White on the dark chip, full strength on every tab. */}
                                <span data-nav-label className={`${isActive ? 'text-rainbow text-dark-aura font-extrabold' : 'text-dark-aura font-semibold'} truncate max-w-full text-center`} style={{ fontSize: NAV_LABEL_STYLE_SIZE, lineHeight: 1.1 }}>
                                    {t(tab.label)}
                                </span>
                            </div>
                        </button>
                        );
                    })}
                    </div>
                </nav>
            </div>

            {/* The node's alerts: live, and the moderation notices kept while the web app was closed. */}
            <SystemAlerts memberPubkey={identity?.publicKey} isGuest={isGuest} onShown={onAlertShown} held={deleteUp} />

            {/* The tour's bar over the real tabs, and the "?"'s dialog (DESIGN-getting-started-fable.md §2, §4). */}
            {tourRunning && (
                <TourBar
                    steps={steps}
                    index={tourIndex}
                    home={activeTab === 'home' ? tourHomeNow : null}
                    onNext={() => moveTour(tourIndex + 1)}
                    onSkip={() => finishTour('skipped')}
                    onDone={() => finishTour('done')}
                />
            )}
            {helpOpen && (
                <HelpDialog
                    sheet={helpWords}
                    tourOpen={tourRunning}
                    canTour={!!identity && !isGuest}
                    onClose={() => setHelpOpen(false)}
                    onReadPage={() => {
                        setHelpOpen(false);
                        setSettingsGuidePage(helpWords.slug);
                        closePagesOver();
                        openSettings('guide');
                    }}
                    onSearch={() => {
                        setHelpOpen(false);
                        setSettingsGuidePage(null);
                        closePagesOver();
                        openSettings('guide');
                    }}
                    onTour={() => {
                        setHelpOpen(false);
                        if (!identity || tourRunning) return;
                        // Take the tour again: Home opens it on the account (`open`) and puts its card back.
                        setShowSettings(false);
                        setActiveTab('home');
                        askTourAgain(identity.publicKey);
                    }}
                />
            )}

            {/* Credit someone gave them, over any screen (DESIGN-credit-unlock-offer-fable.md §2.6-§2.8): the spending sheet, the
                ideas it opens, and the thank-you after the Post that opened it (lib/gift-moment.ts). `beans`: every one of those
                moments comes from a node that runs Beans (a gift, a Need refused OFFER_FIRST, a bill's gift), so the ideas keep
                their prices. */}
            {identity && (
                <GiftMomentHost community={communityHealth?.nodeName ?? ''} me={identity.callsign ?? ''} beans
                    onComposer={openComposerFromTool} onNavigate={(tab, ctxId) => navigateToTab(tab, ctxId)} />
            )}

            {/* PWA Install Banner */}
            <InstallPrompt hidden={installHeldBack} />
        </div>
    );
}
