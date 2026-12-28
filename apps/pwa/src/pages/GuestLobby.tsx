/**
 * The global node's lobby in a web browser (design G9a §7, "PWA lobby (G9b)"; G11 screen 0 and §2.7): a visitor with
 * no key looks at the Market and the Map before joining. App shows it in place of the welcome page when the node says
 * visitors see its listings (`features.guestListingsOnly`) and nothing is part way through a join in this browser.
 *
 * - The same header as a member's, with **Join** where Settings sits, and three tabs: Home, Market and Map. Home is the
 *   visitor's Home (DESIGN-home-dashboard-fable.md §5.3, slice H3): the Join card, then what's near from the public
 *   cards of GET /api/home (communities near, a few listings and events without people, the community's counts).
 * - The Market and the Map with no identity: the node's guest view of each listing (no name, face, tier or exact
 *   place), and nothing to write with. The Market's list starts with a Join card, with "Already have BeanPool?".
 * - Join opens screen 1 of the browser join over the lobby ("Have you used BeanPool before?"), "Already have
 *   BeanPool?" its ways back; ← Back returns to the listings. Once joined, App draws the member's app.
 * - On a phone's browser at the community the BeanPool app's link opens, the Join card offers **Open in the BeanPool
 *   app** first and the browser join second (lib/global-entry.ts); the header keeps Join (DESIGN-global-entry §B.3).
 *   At a self-hoster's open community the same offer is the app at THAT community's own address, with the store's
 *   listing beside it (issue #2563): the link carries that address and nothing signed or of ours.
 * - It asks for nothing a visitor couldn't already read: the visitors' Home (GET /api/home, unsigned), the guest list
 *   read, the socket's doorbells (unsigned, so nothing else), and `/api/community/info`, which App read once to decide
 *   on the lobby and hands down.
 */

import { LanguageSwitch } from '../components/LanguageSwitch';
import { Suspense, useEffect, useState } from 'react';
import { lazyPage } from '../lib/lazy-page';
import type { BeanPoolIdentity } from '../lib/identity';
import type { AppStoreVersions, CommunityInfo } from '../lib/api';
import { connectToAnchor, reconnectToAnchor } from '../lib/sync';
import { browserKeyProblem } from '../lib/web-join';
import { beansOn, keepAskedCommunity, keepLinkedPost } from '../lib/visitor-lobby';
import { MarketplacePage } from './MarketplacePage';
import { HomePage } from './HomePage';
import { WelcomePage } from './WelcomePage';
import { LedgerPage } from './LedgerPage';
import { keyProblemSentence, joinTakes } from '../components/WebJoin';
import { FormerAddressBanner } from '../components/FormerAddressBanner';
import { modeFor } from '../lib/features';
import { APP_GLOBAL_LINK, isAppsGlobal, lobbyJoinWays, openDoorAppDoors, usePhoneBrowser } from '../lib/global-entry';
import { webAppHost } from '../lib/former-address';
import { getNodeApiUrl } from '../lib/api';
import { askedElsewhereLine, joinHeading, useAskedCommunityName, useOwnCommunityName } from '../lib/join-names';

const MapPage = lazyPage(() => import('./MapPage').then(m => ({ default: m.MapPage })));

import { FORUM_HOME_WORDS, forumPublicOn, helpSheetFor, t, webHelpKey, word, type WordKey } from '@beanpool/core';
import { ForumVisitorPage } from './ForumVisitorPage';
import { HelpDialog } from '../components/HelpDialog';
import { LobbyHeader, LobbyHelpButton, LobbyJoin } from '../components/LobbyHeader';
import { MemberGuide } from '../components/MemberGuide';
import { loadBundledGuide, getBundledGuide, inShownLanguage } from '../lib/guide';
import type { Guide } from '@beanpool/core';

type LobbyTab = 'home' | 'marketplace' | 'map' | 'forum' | 'ledger';

/** The tabs' names are the phone's tab words (word(…, 'tab')), so one translation serves both. */
const TABS: { id: LobbyTab; label: WordKey; emoji: string }[] = [
    { id: 'home', label: word('Home', 'tab'), emoji: '🏠' },
    { id: 'marketplace', label: word('Market', 'tab'), emoji: '🤝' },
    { id: 'map', label: word('Map', 'tab'), emoji: '🗺️' },
];
/** The Ledger, when the node previews Beans: a visitor sees mutual exchange before any door (design §5, pick 4). */
const LEDGER_TAB: { id: LobbyTab; label: WordKey; emoji: string } = { id: 'ledger', label: word('Ledger', 'tab'), emoji: '📊' };
/** The forum, read only, where anyone may read it (the global community; slice F7): Join to reply is its door. */
const FORUM_TAB: { id: LobbyTab; label: WordKey; emoji: string } = { id: 'forum', label: FORUM_HOME_WORDS.name, emoji: '💬' };

interface Props {
    /** `/api/community/info`, as App read it to choose the lobby. */
    info: CommunityInfo;
    /** `/api/community/health`, read by App on boot: carries appVersions for the store-availability gates (S14). */
    health?: { appVersions?: AppStoreVersions | null } | null;
    /** Joined, or an account brought back: App draws the member's app. */
    onComplete: (identity: BeanPoolIdentity) => void;
    /** `/?post=<id>`, a shared listing: opened in the lobby's Market, and kept for after the join. */
    linkedPostId?: string | null;
    onLinkedPostTaken?: () => void;
    /** `/?ask=<host>`, from a local community's card (front doors S15): kept for after the join, when Home's Find card opens on it. */
    askedCommunity?: string | null;
    /** `/app?forumTopic=<id>` or `?forum=1`, a public page's Join to reply (slice F7): the Forum tab, on that topic, read only. */
    linkedForum?: { topic: string | null } | null;
    onLinkedForumTaken?: () => void;
}

export function GuestLobby({ info, health, onComplete, linkedPostId = null, onLinkedPostTaken, askedCommunity = null, linkedForum = null, onLinkedForumTaken }: Props) {
    const [tab, setTab] = useState<LobbyTab>('home');
    const forumTab = forumPublicOn(info.features);
    const tabs = [...TABS, ...(forumTab ? [FORUM_TAB] : []), ...(modeFor('beans', info) === 'preview' ? [LEDGER_TAB] : [])];
    // The forum topic open in the Forum tab (null: its list).
    const [topic, setTopic] = useState<string | null>(null);
    // The "?" (DESIGN-getting-started-fable.md §4–§5): help for the lobby's tab; its guide opens over the lobby.
    const [helpOpen, setHelpOpen] = useState(false);
    const [helpGuide, setHelpGuide] = useState<Guide | null>(() => {
        try { return getBundledGuide(); } catch { return null; }
    });
    useEffect(() => {
        if (helpOpen && !helpGuide) {
            loadBundledGuide().then(setHelpGuide).catch(() => {});
        }
    }, [helpOpen, helpGuide]);
    const [guideAt, setGuideAt] = useState<string | null | undefined>(undefined);
    const helpWords = helpSheetFor(helpGuide ? inShownLanguage(helpGuide) : null, webHelpKey({ tab, lobby: true }));
    const helpButton = (className: string) => <LobbyHelpButton onClick={() => setHelpOpen(true)} className={className} />;
    const [marketClickCount, setMarketClickCount] = useState(0);
    const [openPostId, setOpenPostId] = useState<string | null>(null);
    // The browser join over the lobby: where it opens ('guard' from Join, 'restore' from "Already have BeanPool?";
    // unset for its own first screen, which says when this browser can't hold a key).
    const [join, setJoin] = useState<{ start?: 'guard' | 'restore' } | null>(null);
    // Every way in ends with this browser holding a key (G11-d's check): Join waits for the answer, and a browser that
    // can't hold one is told so instead of being offered a Join that can't finish.
    const [canHoldKey, setCanHoldKey] = useState<boolean | null>(null);
    const [keyProblemText, setKeyProblemText] = useState(keyProblemSentence('old'));
    useEffect(() => {
        let cancelled = false;
        browserKeyProblem().then((problem) => {
            if (cancelled) return;
            setKeyProblemText(keyProblemSentence(problem));
            setCanHoldKey(problem === null);
        });
        return () => { cancelled = true; };
    }, []);

    // The doorbell socket: with no key it gets only `{ type }` doorbells, and each has the lists read again.
    useEffect(() => { connectToAnchor(); }, []);

    // A shared listing: opened here, and kept in this tab so the visitor lands on it again once they have joined, even
    // by a sign-in that leaves the page (App takes it when the identity is set).
    useEffect(() => {
        if (!linkedPostId) return;
        setTab('marketplace');
        setOpenPostId(linkedPostId);
        keepLinkedPost(linkedPostId);
        onLinkedPostTaken?.();
    }, [linkedPostId, onLinkedPostTaken]);

    // A door to the forum or one topic: opened read only in the Forum tab (where the forum is public; elsewhere Home, as before).
    useEffect(() => {
        if (!linkedForum) return;
        if (forumTab) { setTab('forum'); setTopic(linkedForum.topic); }
        onLinkedForumTaken?.();
    }, [linkedForum, onLinkedForumTaken, forumTab]);

    // A community the visitor came to ask to join: kept in this tab, as the shared listing is, so a join by a sign-in
    // that leaves the page still lands on the Find card on that community (App takes it when the identity is set).
    useEffect(() => {
        if (askedCommunity) keepAskedCommunity(askedCommunity);
    }, [askedCommunity]);

    const doorOpen = info.profile === 'global' && info.features?.openJoin === true;
    const beans = beansOn(info);
    // On a phone's browser at the community the BeanPool app's link opens: the app first, the browser second (design
    // DESIGN-global-entry-fable.md §B.3, decision 3), so a phone keeps one account in the app. Anywhere else, as before.
    const phone = usePhoneBrowser();
    const appsGlobal = isAppsGlobal(info, webAppHost());
    // A self-hoster's open community (issue #2563): the app at this community's OWN address (the one this page is served
    // from), never a link into ours. Only where the door is open and this isn't the app's global; the store beside it.
    const ownDoor = phone && doorOpen && !appsGlobal ? openDoorAppDoors(getNodeApiUrl() || window.location.origin) : null;
    const appFirst = lobbyJoinWays({
        phone,
        appsGlobal,
        doorOpen,
        ownDoorLink: !!ownDoor,
        appVersions: health?.appVersions,
    })[0] === 'app';
    // Which community the Join card joins (join names N1): the global community's own words at ours, else this community's
    // name from its public card (its address until that answers). And, only at ours, when a community's card sent the
    // visitor here (?ask=), the line that says this is not that community.
    const ownName = useOwnCommunityName(!appsGlobal);
    const askedName = useAskedCommunityName(appsGlobal ? askedCommunity : null);

    function openJoin(start: 'guard' | 'restore') {
        setJoin({ start: start === 'guard' && canHoldKey === false ? undefined : start });
    }

    function joined(identity: BeanPoolIdentity) {
        // The socket was opened with no key: opened again, signed by the member's, it carries the member's feed.
        reconnectToAnchor();
        onComplete(identity);
    }

    function navigate(to: string, contextId?: string) {
        if (to === 'marketplace') {
            setTab('marketplace');
            if (contextId) setOpenPostId(contextId);
        } else if (to === 'map') {
            setTab('map');
        } else if (to === 'ledger' && tabs.includes(LEDGER_TAB)) {
            setTab('ledger');
        } else if (to === 'home') {
            setTab('home');
        } else if (to === 'forum' && forumTab) {
            // From Home's "From the forum": a topic, or the list.
            setTab('forum');
            setTopic(contextId ?? null);
        } else if (to === 'guide' && contextId) {
            // How it works, from a 🏘️ sheet: the guide page, over the lobby until Back (the "?"'s own overlay).
            setGuideAt(contextId);
        }
        // Nothing else is open to a visitor. Home and a guide page are where a 🏘️ sheet's ways lead.
    }

    function selectTab(id: LobbyTab) {
        if (id === 'marketplace') setMarketClickCount((c) => c + 1);
        // Forum chosen in the menu: its topic list, from a topic or from another tab, as a member's Chat in the menu goes back to
        // its list (ChatTabPage's homeNonce; Marty, 16 Nov). Home's "From the forum" (navigate) and a door (linkedForum) still
        // open their topic: neither comes through here.
        if (id === 'forum') setTopic(null);
        setTab(id);
    }

    const joinCard = (
        <section data-testid="lobby-join-card"
            className="mb-3 px-4 py-3 rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50/90 dark:bg-blue-950/60 text-center">
            {askedName && (
                <p data-testid="lobby-asked-elsewhere" role="note" dir="auto"
                    className="m-0 mb-2 text-sm font-semibold text-nature-900 dark:text-white leading-snug break-words">
                    {askedElsewhereLine(askedName)}
                </p>
            )}
            <h2 dir="auto" className="m-0 mb-1 text-lg font-extrabold text-nature-950 dark:text-white break-words">{joinHeading(appsGlobal, ownName)}</h2>
            <p className="m-0 mb-3 text-sm text-nature-700 dark:text-nature-200 leading-snug">
                {/* What joining takes is WebJoin's sentence (the join screens' sweep, W4), given here whole. */}
                {doorOpen
                    ? t('Post what you can offer and what you need, and talk with the people here. {joinTakes}', { joinTakes: joinTakes(info.features?.wordsDoor === true) })
                    : t('This community takes new members with an invite from one of them.')}
            </p>
            {appFirst && (
                <a href={appsGlobal ? APP_GLOBAL_LINK : ownDoor!.app} data-testid="lobby-open-app"
                    className="mb-2 flex items-center justify-center w-full min-h-[48px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-base no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2">
                    {t('Open in the BeanPool app')}
                </a>
            )}
            {/* The app's own listing, for a phone without it (a scheme link to no app opens nothing on an iPhone): at a
                self-hoster's community only; the global's smart link leads to the store itself. */}
            {appFirst && !appsGlobal && ownDoor && (
                <a href={ownDoor.store} target="_blank" rel="noopener noreferrer" data-testid="lobby-get-app"
                    className="mb-2 flex items-center justify-center w-full min-h-[44px] px-2 text-center text-sm font-semibold leading-snug text-nature-700 dark:text-nature-200 underline">
                    {ownDoor.platform === 'ios' ? t('Download on the App Store') : t('Get it on Google Play')}
                </a>
            )}
            {canHoldKey === false ? (
                <p role="alert" data-testid="lobby-too-old" className="m-0 mb-2 text-sm font-semibold text-nature-900 dark:text-white">{keyProblemText}</p>
            ) : appFirst ? (
                <button type="button" data-testid="lobby-join" disabled={canHoldKey === null} onClick={() => openJoin('guard')}
                    className="w-full min-h-[48px] px-3 rounded-xl border-2 border-blue-600 dark:border-blue-400 bg-white/70 dark:bg-transparent hover:bg-white dark:hover:bg-blue-900/40 disabled:opacity-60 text-blue-800 dark:text-blue-100 font-bold text-base cursor-pointer">
                    {t('or join here in your browser')}
                </button>
            ) : (
                <button type="button" data-testid="lobby-join" disabled={canHoldKey === null} onClick={() => openJoin('guard')}
                    className="w-full min-h-[48px] rounded-xl border-0 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-bold text-base cursor-pointer">
                    {t('Join')}
                </button>
            )}
            <button type="button" data-testid="lobby-have-account" onClick={() => openJoin('restore')}
                className="mt-1 min-h-[44px] px-2 bg-transparent border-0 text-sm font-semibold text-text-muted dark:text-nature-300 underline cursor-pointer">
                {t('Already have BeanPool?')}
            </button>
            {/* What the global community is, in members' words (DESIGN-global-mothership-fable.md §2.5, pick 1): at the
                global community only, under its ways in, so no button moves. A self-hoster's open community has the global
                profile too, but isn't "the global community" (issue #2563): it says nothing of the kind. */}
            {info.profile === 'global' && appsGlobal && (
                <p data-testid="lobby-one-among-many" className="m-0 mt-2 text-sm text-nature-700 dark:text-nature-200 leading-snug">
                    {t('The global community is one community among many. Your own community runs on its own server and never needs it.')}
                </p>
            )}
        </section>
    );

    const headerJoin = (className: string) => <LobbyJoin onClick={() => openJoin('guard')} disabled={canHoldKey === null} className={className} />;

    // The tab's own name: at 320 px with 1.3x text "Marketplace" runs under the Join button.
    const title = tab === 'home' ? t('Home', undefined, 'tab') : tab === 'marketplace' ? t('Market', undefined, 'tab') : tab === 'ledger' ? t('Ledger', undefined, 'tab') : tab === 'forum' ? t(FORUM_HOME_WORDS.name) : t('Map', undefined, 'tab');

    return (
        <div className="flex h-screen overflow-hidden text-text-primary" data-testid="guest-lobby">
            {/* Desktop left sidebar, as a member's: the two tabs, and Join where Settings sits. */}
            <aside className="hidden md:flex flex-col w-64 shrink-0 bg-nature-50 dark:bg-nature-950 border-r border-nature-200 dark:border-nature-800 z-50">
                <div className="p-4 border-b border-nature-200 dark:border-nature-800 flex items-center gap-2">
                    <img src="/bean.png" alt={t('BeanPool Icon')} className="w-9 h-9 object-contain drop-shadow-sm" />
                    <span className="font-extrabold text-xl tracking-tight text-rainbow brand-on-page">{t('BeanPool')}</span>
                </div>
                <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
                    {tabs.map((tb) => (
                        <button key={tb.id} type="button" onClick={() => selectTab(tb.id)} aria-current={tab === tb.id ? 'page' : undefined}
                            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-bold text-sm transition-all duration-200 cursor-pointer ${
                                tab === tb.id
                                    ? 'bg-nature-200 dark:bg-nature-800 text-nature-900 dark:text-white shadow-sm'
                                    : 'text-nature-600 dark:text-nature-400 hover:bg-nature-100 dark:hover:bg-nature-900 hover:text-nature-900 dark:hover:text-nature-200'
                            }`}>
                            <span className="text-xl" aria-hidden="true">{tb.emoji}</span>
                            <span>{t(tb.label)}</span>
                        </button>
                    ))}
                </nav>
                <div className="p-3 border-t border-nature-200 dark:border-nature-800 bg-nature-100/50 dark:bg-nature-900/50 flex items-center gap-2">
                    {helpButton('shrink-0 min-w-[44px] min-h-[44px] rounded-xl text-bp-ink-warning hover:bg-nature-200/60 dark:hover:bg-nature-800/60')}
                    {headerJoin('w-full min-h-[44px] rounded-xl text-sm')}
                </div>
            </aside>

            <div className="flex-1 flex flex-col h-full overflow-hidden relative">
                {/* Opened at a name this community had before: where it lives now (lost-name L4). */}
                <FormerAddressBanner isGuest />
                {/* The mobile header, as a member's: the page's name in the middle, Join where Settings sits. */}
                <LobbyHeader tab={tab} title={title} onHelp={() => setHelpOpen(true)} onJoin={() => openJoin('guard')} joinDisabled={canHoldKey === null} />
                {helpOpen && (
                    <HelpDialog
                        sheet={helpWords}
                        tourOpen={false}
                        canTour={false}
                        onClose={() => setHelpOpen(false)}
                        onReadPage={() => { setHelpOpen(false); setGuideAt(helpWords.slug); }}
                        onSearch={() => { setHelpOpen(false); setGuideAt(null); }}
                        onTour={() => setHelpOpen(false)}
                    />
                )}
                {guideAt !== undefined && (
                    <div className="fixed inset-0 overflow-y-auto bg-white dark:bg-nature-950" style={{ zIndex: 1100 }} data-testid="lobby-guide">
                        <MemberGuide onBack={() => setGuideAt(undefined)} initialPage={guideAt ?? undefined} feedbackLive={false} />
                    </div>
                )}

                <main style={{
                    flex: 1,
                    minHeight: 0,
                    overflowY: tab === 'map' ? 'hidden' : 'auto',
                    paddingBottom: tab === 'map' ? '0' : 'var(--bottom-nav-offset)',
                    position: 'relative',
                }} className="md:pb-0">
                    {tab === 'home' && (
                        <>
                            {/* The language, at the top of the first screen: a switch, never a step (director amendment 2). */}
                            <div className="flex justify-end px-4 pt-3">
                                <LanguageSwitch />
                            </div>
                            <HomePage identity={null} visitor={{ joinCard, beans }} onNavigate={navigate} />
                        </>
                    )}
                    {tab === 'marketplace' && (
                        <MarketplacePage
                            identity={null}
                            isMember={false}
                            visitor={{ joinCard, onJoin: () => openJoin('guard'), beans }}
                            marketClickCount={marketClickCount}
                            openPostId={openPostId}
                            onPostOpened={() => setOpenPostId(null)}
                            onNavigate={navigate}
                        />
                    )}
                    {tab === 'forum' && (
                        <ForumVisitorPage topicId={topic} onTopic={setTopic} onJoin={() => openJoin('guard')} />
                    )}
                    {tab === 'ledger' && (
                        <LedgerPage identity={null} isMember={false} preview onNavigate={navigate} onNearYou={() => selectTab('home')} onGuide={(slug) => navigate('guide', slug)} />
                    )}
                    {tab === 'map' && (
                        <Suspense fallback={<div className="flex-1 flex items-center justify-center">{t('Loading map...')}</div>}>
                            <MapPage identity={null} isMember={false} visitor onNavigate={navigate} covered={!!join} />
                        </Suspense>
                    )}
                </main>

                {/* Bottom nav, mobile only: the lobby's two tabs. */}
                <nav className="relative bottom-nav-bar flex md:hidden" data-testid="lobby-bottom-nav" style={{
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
                    <div className="relative z-10 w-full flex gap-1">
                        {tabs.map((tb) => {
                            const isActive = tab === tb.id;
                            return (
                                <button key={tb.id} type="button" onClick={() => selectTab(tb.id)} aria-current={isActive ? 'page' : undefined}
                                    style={{ flex: '1 1 0', minWidth: 0, padding: 0, background: 'transparent', border: 'none', cursor: 'pointer' }}>
                                    <div style={{
                                        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                                        gap: '0.1rem', padding: '0.15rem 0', borderRadius: '10px', background: 'rgba(0,0,0,0.45)',
                                        border: '1px solid rgba(255,255,255,0.05)', boxShadow: '0 2px 4px rgba(0,0,0,0.3)',
                                        color: isActive ? undefined : '#fefefe',
                                    }}>
                                        <span className="text-dark-aura" style={{ fontSize: '1.5rem' }} aria-hidden="true">{tb.emoji}</span>
                                        <span className={`${isActive ? 'text-rainbow text-dark-aura font-extrabold' : 'text-dark-aura font-semibold'} truncate max-w-full text-center`}
                                            style={{ fontSize: '0.75rem', lineHeight: 1.1 }}>
                                            {t(tb.label)}
                                        </span>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </nav>
            </div>

            {/* The browser join, over the lobby: screen 1 from Join, the ways back from "Already have BeanPool?". */}
            {join && (
                <div data-testid="lobby-join-overlay" className="fixed inset-0 overflow-y-auto" style={{ zIndex: 300, background: 'var(--bg-primary)' }}>
                    <WelcomePage onComplete={joined} start={join.start} onBack={() => setJoin(null)} initialInfo={info} />
                </div>
            )}
        </div>
    );
}
