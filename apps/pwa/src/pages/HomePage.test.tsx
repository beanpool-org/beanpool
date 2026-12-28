/**
 * The web Home page (DESIGN-home-dashboard-fable.md, slice H3): one request, the cached answer drawn first, the "…" menu
 * and Arrange, interests that reorder the Market card in place, the doorbell's single re-read, offline, and the
 * visitor's Home. The node is lib/api.ts mocked; IndexedDB is the in-memory stand-in.
 */
import { Profiler } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { HomeAnswer, HomeLayoutV2 } from '../lib/home-cards';

/** A version-1 layout as an older web app's copy held it: core still reads it (translateV1), nothing here writes one. */
type HomeLayout = { v: 1; order: string[]; hidden: string[]; dismissed: Record<string, string>; updatedAt: string | null };
import type { HomeRead } from '../lib/api';
import type { BeanPoolIdentity } from '../lib/identity';
import { memoryIndexedDB, type MemoryIndexedDB } from '../lib/memory-indexeddb';

const hooks = vi.hoisted(() => ({ sync: [] as Array<() => unknown>, open: [] as Array<() => void>, announce: [] as Array<(a: unknown) => void> }));

vi.mock('../lib/api', () => ({
    getNodeApiUrl: vi.fn(() => ''),
    getHome: vi.fn(),
    saveHomePreferences: vi.fn(async (_pk: string, prefs: { 'home.layout'?: HomeLayout; interests?: string[] }) => ({ success: true, ...prefs })),
    markNoticesSeen: vi.fn(async () => ({ success: true, marked: 1 })),
    getCommunityMe: vi.fn(async () => ({ probation: { rules: 'ordinary', keptPosts: 0, ageEndsAt: null } })),
    // The reader's role, asked only for Welcome's "Invite someone ›" where only admins invite (core readerMayInvite).
    myNodeRoleOnce: vi.fn(async () => null),
    // A chosen chat's list (read as its settings open) and the group keys' transport (never called by the card: no read).
    getConversations: vi.fn(async () => ({ conversations: [], totalUnread: 0 })),
    getYourGroups: vi.fn(async () => ({ items: [] })),
    groupKeysNet: { get: vi.fn(async () => { throw new Error('the chat card never reads keys'); }), post: vi.fn(async () => { throw new Error('the chat card never reads keys'); }) },
    // Home's let-go of a done request (lib/web-push stopTellingMeAtHome): no network here (#3290, HomePage.find.test.tsx).
    sendSignedAt: vi.fn(async () => { throw new TypeError('Failed to fetch'); }),
    // The gift card's "See my Offer" reads the member's own Offers (lib/gift-moment.ts offerThatOpened); none by default.
    getMarketplacePosts: vi.fn(async () => []),
}));
// The shared town search (components/AddressSearch.tsx over @beanpool/core createAddressLookup), stood in for by one
// match: what is tested here is where a picked town goes, never OpenStreetMap.
vi.mock('../components/AddressSearch', () => ({
    AddressSearch: ({ onPick, words }: { onPick: (r: unknown) => void; words?: { label: string } }) => (
        <button type="button" data-testid="town-search" aria-label={words?.label}
            onClick={() => onPick({ lat: -28.8135, lng: 153.2773, displayName: 'Lismore, New South Wales, Australia', shortName: 'Lismore' })}>
            pick Lismore
        </button>
    ),
}));
// The community's price guide the starter dialog reads as it opens (slice O2): stood in for, so a test says what the guide holds.
vi.mock('../lib/starter-offers', () => ({ readPricingGuide: vi.fn(async () => null) }));
vi.mock('../lib/sync', () => ({
    onSyncActivity: vi.fn((cb: () => unknown) => { hooks.sync.push(cb); return () => { hooks.sync = hooks.sync.filter(c => c !== cb); }; }),
    onSocketOpen: vi.fn((cb: () => void) => { hooks.open.push(cb); return () => { hooks.open = hooks.open.filter(c => c !== cb); }; }),
    onSystemAnnouncement: vi.fn((cb: (a: unknown) => void) => { hooks.announce.push(cb); return () => { hooks.announce = hooks.announce.filter(c => c !== cb); }; }),
}));

import * as api from '../lib/api';
import { readPricingGuide } from '../lib/starter-offers';
import { HomePage, HOME_FAILED, HOME_HINT, HOME_OFFLINE, HOME_SIGNED_OUT, TIPS_DONE_WORDS, tipsKey } from './HomePage';
import { NodeTooOldError } from '../lib/node-version-gate';
import { INTEREST_IDS, interestsShown } from '@beanpool/core';
import { ARRANGE_WORDS, COMMUNITY_WELCOME_DISMISSED_KEY, DEFAULT_PRICING_CATALOG, HOME_DEFAULT_LIST, FIND_TOWN_SEARCH_WORDS, TOUR_WORDS, WAY_BACK_ASKS, localDay, searchFromMarket, setLanguage, skyToday, starterCards, tipsFor, tourSteps, t, wayBackSchedule } from '@beanpool/core';
import { backToEnglish, bracketed, bypassing, showIn, xx } from '../words-xx.test-support';
import * as tourStore from '../lib/tour-store';
import { HOLD_MS } from '../components/HomeCard';
import { startWayBackShown } from '../components/OneWayBack';
import { forgetWordsSaidForTests } from '../lib/words-kept';
import { removedLine } from '../lib/home-layout';
import { NOTICES_SEEN_EVENT, SKY_NO_PLACE_LINE } from '../lib/home-cards';
import { homeCacheKey, readCachedHome, resetHomeCacheForTest, writeCachedHome } from '../lib/home-cache';
import { routeLivePostChange } from '../lib/live-posts';
import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { newDmMessageId, sealDmLine } from '../lib/e2e-crypto';
import { indexedDbGroupLockStore, resetGroupChatLockStoreForTest } from '../lib/group-chat-lock-store';
import { forgetGroupKeys } from '../lib/group-chat-keys';
import { rememberDmConversations } from '../lib/dm-guard';
import { RADIUS_STORAGE_KEY, loadRadiusSettings } from '../lib/geo';
import { nearRead } from '../lib/listings-near';
import { resetAccountEpochForTest } from '../lib/account-epoch';
import { handedOverHere, markHandedOver } from '../lib/handoff';
import { clearInAnotherTab, signOutInAnotherTab, signOutOnChannelOnly } from '../lib/another-tab';
import { chooseAndShowLanguage, resetLanguageForTests } from '../lib/language';
import { useLanguage } from '../lib/useLanguage';
import { webCatalog } from '../web-catalog.test-support';
import { wideWindow } from '../wide-window.test-support';
/** The ru words as the web app shows them: its own catalog, then core's (web-catalog.test-support.ts). */
const ruWords = webCatalog('ru');

const ME: BeanPoolIdentity = { publicKey: 'a'.repeat(64), privateKey: '00'.repeat(32), callsign: 'Ana', createdAt: '2026-01-01T00:00:00.000Z' } as BeanPoolIdentity;
const NOW = new Date().toISOString();
/** A member who ended the tour (Skip): a Home never saved is the starter set (DESIGN-getting-started-fable.md §1). The newcomer's own Home has its own tests below. */
const TOUR_ENDED = { v: 1 as const, state: 'skipped' as const, at: '2026-10-01T00:00:00.000Z' };

const EVERY_CARD = { v: 2, cards: ['safety', 'find', 'steps', 'tips', 'interests', 'deals', 'enterprise', 'events', 'market', 'decide', 'groups', 'joined', 'pulse', 'beans', 'notices', 'invite'].map(t => ({ id: t, type: t })), dismissed: {}, updatedAt: null };

function answer(over: Partial<HomeAnswer> = {}, cards: HomeAnswer['cards'] = {}): HomeAnswer {
    return {
        generatedAt: NOW, profile: 'local',
        features: { beans: true, escrow: true, enterprises: true, invites: true, decisions: true, guestListingsOnly: false },
        me: { joinedAt: '2026-01-01T00:00:00.000Z', isKeeper: false, probation: null, interests: ['arts'], area: null, firstOffer: false, standing: 'member', tour: TOUR_ENDED },
        // A member whose account list holds every card (what version 1 drew by default); the frame's own cases set theirs.
        layout: EVERY_CARD,
        cards: {
            events: { items: [{ id: 'e1', title: 'Seed swap', startsAt: new Date(Date.now() + 86_400_000).toISOString(), endsAt: null, place: 'Town Hall', rsvp: 'going' }], radiusKm: null },
            market: {
                items: [
                    { id: 'p1', type: 'offer', title: 'Pottery lessons', category: 'arts', price_c: 2000, photoUrl: null },
                    { id: 'p2', type: 'offer', title: 'Sourdough', category: 'food', price_c: 1200, photoUrl: null },
                    { id: 'p3', type: 'need', title: 'Borrow a drill', category: 'tools', photoUrl: null, price_c: 0 },
                ], total14d: 3, more: false,
            },
            pulse: { items: [{ id: 'u1', title: 'How our LETS started', thumbnailUrl: null, platform: 'youtube', callsign: 'River Folk', category: 'education', url: null }] },
            beans: { balance_c: 1200, room_c: 20000, tier: 'Resident', activated: true, frozen: false },
            community: { name: 'Mullumbimby', members: 81, tradesThisMonth: 23 },
            ...cards,
        },
        ...over,
    };
}

/** A 200 from the node: the answer and its tag. */
const fresh = (a: HomeAnswer, etag = 'W/"home-test"'): HomeRead => ({ notModified: false, answer: a, etag });

/** Arrange, from the community card's link, and Done. */
const openArrange = () => fireEvent.click(screen.getByTestId('home-arrange-open'));
const doneArrange = () => fireEvent.click(screen.getByTestId('home-arrange-done'));
const cardIds = () => Array.from(document.querySelectorAll('[data-testid^="home-card-"]')).map(e => e.getAttribute('data-testid')!.replace('home-card-', '')).filter(id => id !== 'menu');
/** The Market card's rows, as a screen reader names them. */
const marketTitles = () => within(screen.getByTestId('home-card-market')).getAllByTestId('home-market-item').map(e => e.getAttribute('aria-label') ?? '');

beforeEach(() => {
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    resetHomeCacheForTest();
    localStorage.clear();
    forgetWordsSaidForTests();
    resetAccountEpochForTest();
    hooks.sync = [];
    hooks.open = [];
    hooks.announce = [];
    vi.mocked(api.getHome).mockReset();
    // As the mock's own default: a test that stood a node in (nodeKeepingLayout) leaves nothing behind.
    vi.mocked(api.saveHomePreferences).mockReset().mockImplementation(async (_pk, prefs) => ({ success: true, ...prefs }) as never);
    window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('one request, the cached answer first (§5)', () => {
    it('lands with one GET /api/home and draws the cards the answer holds, in the default order', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        await screen.findByTestId('home-card-community');
        expect(api.getHome).toHaveBeenCalledTimes(1);
        // No layout in this browser yet: the node applies the account's own (no `cards=`).
        expect(vi.mocked(api.getHome).mock.calls[0][0]).toEqual({});
        // Tips with the first draw (bundled, never asked of the node), after First steps' place.
        expect(cardIds()).toEqual(['tips', 'events', 'market', 'pulse', 'beans', 'community']);
        expect(screen.getByTestId('home-card-beans')).toHaveTextContent('12 Beans · room to spend 200');
        expect(screen.getByTestId('home-card-community')).toHaveTextContent('81 members · 23 trades this month.');
    });

    it('draws the copy this browser kept before the node answers, and asks for the cards its layout shows', async () => {
        const layout: HomeLayout = { v: 1, order: [], hidden: ['pulse'], dismissed: {}, updatedAt: '2026-10-01T00:00:00.000Z' };
        await writeCachedHome(homeCacheKey(ME.publicKey), { etag: null, answer: answer({ layout }, { community: { name: 'Cached town', members: 5 } }), layout: layout as never /* an older web app's cached copy (v1): read through the tolerant reader */, layoutUnsaved: false, savedAt: 1 });
        let answerNode!: (r: HomeRead) => void;
        vi.mocked(api.getHome).mockReturnValue(new Promise(r => { answerNode = r; }));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByText('Cached town')).toBeInTheDocument();
        expect(screen.queryByTestId('home-card-pulse')).toBeNull();
        const asked = vi.mocked(api.getHome).mock.calls[0][0]!.cards!;
        expect(asked).not.toContain('pulse');
        expect(asked).toContain('needs');
        expect(asked).not.toContain('interests');
        await act(async () => { answerNode(fresh(answer({ layout }))); });
        expect(await screen.findByText('Mullumbimby')).toBeInTheDocument();
    });

    it('sends the tag of the copy it keeps; a 304 keeps the copy drawn, and the next read sends the new tag after a 200', async () => {
        await writeCachedHome(homeCacheKey(ME.publicKey), { etag: 'W/"home-kept"', answer: answer({}, { community: { name: 'Kept town', members: 5 } }), layout: null, layoutUnsaved: false, savedAt: 1 });
        vi.mocked(api.getHome).mockResolvedValueOnce({ notModified: true, etag: 'W/"home-kept"' });
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByText('Kept town')).toBeInTheDocument();
        await waitFor(() => expect(api.getHome).toHaveBeenCalledTimes(1));
        expect(vi.mocked(api.getHome).mock.calls[0][1]).toBe('W/"home-kept"');
        expect(screen.queryByTestId('home-offline')).toBeNull();
        // A change: a 200 with a new tag, drawn, and its tag sent next.
        vi.mocked(api.getHome).mockResolvedValueOnce(fresh(answer(), 'W/"home-new"'));
        vi.useFakeTimers();
        hooks.sync.forEach(cb => cb());
        await vi.advanceTimersByTimeAsync(3_100);
        vi.useRealTimers();
        expect(await screen.findByText('Mullumbimby')).toBeInTheDocument();
        vi.mocked(api.getHome).mockResolvedValueOnce({ notModified: true, etag: 'W/"home-new"' });
        vi.useFakeTimers();
        hooks.sync.forEach(cb => cb());
        await vi.advanceTimersByTimeAsync(3_100);
        expect(vi.mocked(api.getHome).mock.calls[2][1]).toBe('W/"home-new"');
        expect(screen.getByText('Mullumbimby')).toBeInTheDocument();
    });

    it('a first read with no copy sends no tag', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        expect(vi.mocked(api.getHome).mock.calls[0][1]).toBeNull();
    });

    it('offline with a copy: the copy stays, and the page says so, politely', async () => {
        await writeCachedHome(homeCacheKey(ME.publicKey), { etag: null, answer: answer(), layout: null, layoutUnsaved: false, savedAt: 1 });
        vi.mocked(api.getHome).mockRejectedValue(new TypeError('Failed to fetch'));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-offline')).toHaveTextContent(HOME_OFFLINE);
        expect(screen.getByTestId('home-live')).toHaveTextContent(HOME_OFFLINE);
        expect(screen.getByTestId('home-card-market')).toBeInTheDocument();
    });

    it('refusal with private_preview: drops copy, shows node sentence, never offline (W2)', async () => {
        await writeCachedHome(homeCacheKey(ME.publicKey), { etag: null, answer: answer(), layout: null, layoutUnsaved: false, savedAt: 1 });
        const previewRefusal = Object.assign(new Error('This community is in a private preview. Ask its owner for an invite.'), {
            status: 403,
            code: 'private_preview',
        });
        vi.mocked(api.getHome).mockRejectedValue(previewRefusal);
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-failed')).toHaveTextContent('This community is in a private preview. Ask its owner for an invite.');
        expect(screen.queryByTestId('home-offline')).toBeNull();
        expect(screen.queryByTestId('home-card-market')).toBeNull();
    });

    it('refusal with account_closed: drops copy, shows closed sentence, never offline (W2)', async () => {
        await writeCachedHome(homeCacheKey(ME.publicKey), { etag: null, answer: answer(), layout: null, layoutUnsaved: false, savedAt: 1 });
        const closedRefusal = Object.assign(new Error('Closed'), {
            status: 403,
            code: 'account_closed',
        });
        vi.mocked(api.getHome).mockRejectedValue(closedRefusal);
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-failed')).toHaveTextContent(t('Your account in this community was closed.'));
        expect(screen.queryByTestId('home-offline')).toBeNull();
        expect(screen.queryByTestId('home-card-market')).toBeNull();
    });

    it('refusal with account_retired: drops copy, shows the retired line, never offline (#3124)', async () => {
        await writeCachedHome(homeCacheKey(ME.publicKey), { etag: null, answer: answer(), layout: null, layoutUnsaved: false, savedAt: 1 });
        vi.mocked(api.getHome).mockRejectedValue(Object.assign(new Error('This account was retired as an empty duplicate.'), {
            status: 403,
            code: 'account_retired',
        }));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-failed')).toHaveTextContent("An owner retired this account as an empty duplicate. Sign in with your other account. If that's wrong, ask an owner to bring it back.");
        expect(screen.queryByTestId('home-offline')).toBeNull();
        expect(screen.queryByTestId('home-card-market')).toBeNull();
    });

    it('pointed at a server below 1.4.0: the version gate\'s own line, with or without a copy, never "couldn\'t reach" or "what we had"', async () => {
        const line = new NodeTooOldError('1.2.37').message;
        expect(line).toBe("This community's server runs BeanPool 1.2.37. This app needs 1.4.0 or newer. Its operator must update.");
        vi.mocked(api.getHome).mockRejectedValue(new NodeTooOldError('1.2.37'));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-failed')).toHaveTextContent(line);
        expect(screen.getByTestId('home-failed')).not.toHaveTextContent(HOME_FAILED);
        cleanup();
        resetHomeCacheForTest();
        vi.stubGlobal('indexedDB', memoryIndexedDB());
        await writeCachedHome(homeCacheKey(ME.publicKey), { etag: null, answer: answer(), layout: null, layoutUnsaved: false, savedAt: 1 });
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-failed')).toHaveTextContent(line);
        expect(screen.queryByTestId('home-offline')).toBeNull();
        expect(screen.queryByTestId('home-card-market')).toBeNull();
    });

    it('pointed at a server whose version can\'t be read: the gate\'s line for that, which says both things it can be', async () => {
        const line = new NodeTooOldError(null).message;
        expect(line).toBe("This community's server can't be reached right now, or it runs a BeanPool older than 1.4.0. Try again later.");
        vi.mocked(api.getHome).mockRejectedValueOnce(new NodeTooOldError(null));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-failed')).toHaveTextContent(line);
        vi.mocked(api.getHome).mockResolvedValueOnce(fresh(answer()));
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(await screen.findByTestId('home-card-market')).toBeInTheDocument();
    });

    it('offline with no copy: a sentence and Try again, never a blank page; a 404 is the same failed line, no longer a node older than Home', async () => {
        vi.mocked(api.getHome).mockRejectedValueOnce(new TypeError('Failed to fetch'));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-failed')).toHaveTextContent("Couldn't reach your community");
        vi.mocked(api.getHome).mockResolvedValueOnce(fresh(answer()));
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        expect(await screen.findByTestId('home-card-market')).toBeInTheDocument();
        cleanup();
        resetHomeCacheForTest();
        vi.stubGlobal('indexedDB', memoryIndexedDB());
        vi.mocked(api.getHome).mockRejectedValueOnce(Object.assign(new Error('Not found'), { status: 404 }));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-failed')).toHaveTextContent(HOME_FAILED);
    });

    it('a failed read says why in the language of the moment: a live switch translates it, a node\'s own words stay its own (#1947 review N2)', async () => {
        // As App does: the root re-renders when the language changes (lib/useLanguage.ts).
        const Live = () => { useLanguage(); return <HomePage identity={ME} onNavigate={vi.fn()} />; };
        try {
            vi.mocked(api.getHome).mockRejectedValueOnce(Object.assign(new Error('Not found'), { status: 404 }));
            render(<Live />);
            expect(await screen.findByTestId('home-failed')).toHaveTextContent(HOME_FAILED);
            await act(async () => { await chooseAndShowLanguage('ru'); });
            expect(screen.getByTestId('home-failed')).toHaveTextContent((ruWords as Record<string, unknown>)[HOME_FAILED] as string);
            expect((ruWords as Record<string, unknown>)[HOME_FAILED]).not.toBe(HOME_FAILED);
            cleanup();
            // A refusal the node wrote is shown as it wrote it, in any language.
            vi.mocked(api.getHome).mockRejectedValueOnce(Object.assign(new Error('Your account is paused.'), { status: 403 }));
            render(<Live />);
            expect(await screen.findByTestId('home-failed')).toHaveTextContent('Your account is paused.');
        } finally {
            resetLanguageForTests();
        }
    });

    it('an answer that is not Home (a proxy page, an empty object) is a failed read, not a crash', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh({} as HomeAnswer));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-failed')).toBeInTheDocument();
    });

    it('a burst of doorbells is one re-read, 3 s after the last; none while the tab is hidden', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        expect(api.getHome).toHaveBeenCalledTimes(1);
        vi.useFakeTimers();
        for (let i = 0; i < 20; i++) { hooks.sync.forEach(cb => cb()); await vi.advanceTimersByTimeAsync(100); }
        expect(api.getHome).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(3_000);
        expect(api.getHome).toHaveBeenCalledTimes(2);
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        hooks.sync.forEach(cb => cb());
        await vi.advanceTimersByTimeAsync(5_000);
        expect(api.getHome).toHaveBeenCalledTimes(2);
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
        await vi.advanceTimersByTimeAsync(10);
        expect(api.getHome).toHaveBeenCalledTimes(3);
    });

    it("the socket's own first sync, right after landing, is not a change: no second read", async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        vi.useFakeTimers();
        hooks.open.forEach(cb => cb());
        hooks.sync.forEach(cb => cb());
        await vi.advanceTimersByTimeAsync(5_000);
        expect(api.getHome).toHaveBeenCalledTimes(1);
    });

    // Capacity rehearsal 7 Nov (scratch/global-node/REPORT-global-load-rehearsal-2026-11-07.md §5, §8 fix 2): every tab near a
    // new listing re-read Home exactly 3 s on. A run asked for only by new listings by someone else (lib/sync-coordinator
    // SyncScope 'listings') and a listing written ahead (lib/live-posts) now wait this tab's own random 3 to 15 s.
    describe('a crowd\'s doorbell waits this tab\'s own random 3 to 15 s; the rest wait 3 s', () => {
        const listingRun = { scope: 'listings' } as const;
        const livePost = (author: string) => ({
            kind: 'upsert' as const, created: true,
            post: { id: 'post-1', type: 'offer', authorPublicKey: author, updatedAt: '2026-11-07T01:00:00.000Z', audienceScope: 'public' as const },
        });
        const landed = async () => {
            vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            expect(api.getHome).toHaveBeenCalledTimes(1);
            vi.useFakeTimers();
        };
        const reads = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); return vi.mocked(api.getHome).mock.calls.length; };
        afterEach(() => { vi.restoreAllMocks(); });

        it.each([[0, 3_000], [0.5, 9_000], [0.9999999, 15_000]])('a listings run with the random at %s is read after %s ms, not before', async (random, turn) => {
            await landed();
            vi.spyOn(Math, 'random').mockReturnValue(random);
            hooks.sync.forEach(cb => (cb as (run?: unknown) => void)(listingRun));
            expect(await reads(turn - 1)).toBe(1);
            expect(await reads(1)).toBe(2);
            expect(await reads(60_000)).toBe(2);
        });

        it('a listing written ahead by someone else is a crowd\'s too', async () => {
            await landed();
            vi.spyOn(Math, 'random').mockReturnValue(0.5);
            routeLivePostChange(livePost('f'.repeat(64)), ME.publicKey);
            expect(await reads(8_999)).toBe(1);
            expect(await reads(1)).toBe(2);
        });

        it('a run of everything, a bare call and a notice wait 3 s whatever the random says', async () => {
            await landed();
            vi.spyOn(Math, 'random').mockReturnValue(0.5);
            hooks.sync.forEach(cb => (cb as (run?: unknown) => void)({ scope: 'all' }));
            expect(await reads(2_999)).toBe(1);
            expect(await reads(1)).toBe(2);
            hooks.sync.forEach(cb => cb());
            expect(await reads(3_000)).toBe(3);
            hooks.announce.forEach(cb => cb({ type: 'system_announcement', title: 'Market day moved' }));
            expect(await reads(2_999)).toBe(3);
            expect(await reads(1)).toBe(4);
        });

        it('a run of bells is one read, no later than 15 s after the first, and a tab that is hidden reads none', async () => {
            await landed();
            vi.spyOn(Math, 'random').mockReturnValue(0.9999999);
            for (let i = 0; i < 14; i++) { hooks.sync.forEach(cb => (cb as (run?: unknown) => void)(listingRun)); await vi.advanceTimersByTimeAsync(1_000); }
            expect(vi.mocked(api.getHome).mock.calls.length).toBe(1);
            expect(await reads(1_000)).toBe(2);
            expect(await reads(60_000)).toBe(2);
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
            hooks.sync.forEach(cb => (cb as (run?: unknown) => void)(listingRun));
            expect(await reads(30_000)).toBe(2);
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        });
    });
});

describe('tailoring (§4)', () => {
    it('"…" says which card it is for; Remove takes the card away and saves the list on the account without it', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const pulse = await screen.findByTestId('home-card-pulse');
        const dots = within(pulse).getByRole('button', { name: 'Card options for The Pulse' });
        expect(dots).toHaveAttribute('aria-expanded', 'false');
        fireEvent.click(dots);
        expect(dots).toHaveAttribute('aria-expanded', 'true');
        // The first item takes focus: Arrange (the Pulse has no settings). Moves are on the card, never here.
        expect(within(pulse).getByRole('button', { name: 'Arrange' })).toHaveFocus();
        expect(within(pulse).queryByRole('button', { name: /^Move/ })).toBeNull();
        fireEvent.click(within(pulse).getByTestId('home-menu-remove'));
        await waitFor(() => expect(screen.queryByTestId('home-card-pulse')).toBeNull());
        const saved = vi.mocked(api.saveHomePreferences).mock.calls.at(-1)!;
        expect(saved[0]).toBe(ME.publicKey);
        const l = saved[1]['home.layout'] as unknown as ReturnType<typeof v2>;
        expect(l.v).toBe(2);
        expect(l.cards.map(c => c.type)).toEqual(EVERY_CARD.cards.map(c => c.type).filter(t => t !== 'pulse'));
        expect(Date.parse(l.updatedAt!)).toBeGreaterThan(0);
    });

    it('the menu closes on Escape and gives focus back to its "…"', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        // A new member's first movable card is Tips (after First steps, which this member has done).
        const first = await screen.findByTestId('home-card-tips');
        const dots = within(first).getByRole('button', { name: 'Card options for Tips · 1 of 15' });
        fireEvent.click(dots);
        // The frame's menu ends with Remove where version 1 had Hide.
        fireEvent.keyDown(within(first).getByTestId('home-menu-remove'), { key: 'Escape' });
        expect(within(first).queryByTestId('home-menu-remove')).toBeNull();
        await waitFor(() => expect(dots).toHaveFocus());
    });

    it('↓ in Arrange swaps a card with the next one on the list, and the community card stays last with no "…"', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        // Decide, Your groups and Who joined have nothing to show here: they are on the list, so Arrange shows them.
        const before = (await screen.findByTestId('home-card-market'), cardIds());
        openArrange();
        const folded = cardIds();
        const next = folded[folded.indexOf('market') + 1];
        fireEvent.click(screen.getByTestId('home-arrange-down-market'));
        await waitFor(() => expect(cardIds().indexOf(next)).toBeLessThan(cardIds().indexOf('market')));
        doneArrange();
        expect(cardIds().at(-1)).toBe('community');
        expect(before.at(-1)).toBe('community');
        expect(within(screen.getByTestId('home-card-community')).queryByTestId('home-card-menu')).toBeNull();
    });

    it('a newer layout from another device wins over this browser\'s older copy', async () => {
        const older: HomeLayout = { v: 1, order: [], hidden: ['beans'], dismissed: {}, updatedAt: '2026-09-01T00:00:00.000Z' };
        const newer: HomeLayout = { v: 1, order: [], hidden: ['pulse'], dismissed: {}, updatedAt: '2026-10-01T00:00:00.000Z' };
        await writeCachedHome(homeCacheKey(ME.publicKey), { etag: null, answer: answer({ layout: older }), layout: older as never /* an older web app's cached copy (v1) */, layoutUnsaved: false, savedAt: 1 });
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ layout: newer })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByText('Mullumbimby');
        await waitFor(() => expect(screen.queryByTestId('home-card-pulse')).toBeNull());
        expect(screen.getByTestId('home-card-beans')).toBeInTheDocument();
        expect(api.saveHomePreferences).not.toHaveBeenCalled();
    });

    it("this browser's newer layout that never reached the node is sent again after the next read", async () => {
        const mine = v2(['market', 'events', 'pulse'], '2026-10-02T00:00:00.000Z');
        await writeCachedHome(homeCacheKey(ME.publicKey), { etag: null, answer: answer({ layout: mine as never }), layout: mine as never, layoutUnsaved: true, savedAt: 1 });
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ layout: v2(['market', 'events', 'pulse', 'beans'], '2026-09-01T00:00:00.000Z') as never })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await waitFor(() => expect(api.saveHomePreferences).toHaveBeenCalledWith(ME.publicKey, { 'home.layout': mine }));
        expect(api.saveHomePreferences).toHaveBeenCalledTimes(1);
        await screen.findByTestId('home-card-pulse');
        expect(screen.queryByTestId('home-card-beans')).toBeNull();
    });
});

describe('interests (§4.3, §6.2)', () => {
    it("says we'll tell you when a neighbour asks only where the community says askedPush and this browser can tell them, as the phone does (cold start N3; N5b's true line)", async () => {
        // This browser allows the site and this account's notifications are on here (the member's pin from a Turn on): the
        // promise is true. Every other browser state drops it (HomePage.notify-lines.test.tsx).
        Object.defineProperty(navigator, 'serviceWorker', { value: { register: vi.fn(), getRegistration: vi.fn(async () => undefined), addEventListener() {}, removeEventListener() {} }, configurable: true });
        (globalThis as any).Notification = { permission: 'granted', requestPermission: vi.fn() };
        (window as any).PushManager = function PushManager() {};
        Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
        localStorage.setItem('beanpool_web_push', JSON.stringify([{ origin: window.location.origin, publicKey: ME.publicKey, subId: 'e'.repeat(64), pushKey: null, vapidKey: 'BAAA', for: 'member' }]));
        try {
            vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ features: { ...answer().features, askedPush: true } as HomeAnswer['features'], me: { ...answer().me!, interests: [] } })));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-interests');
            // The browser is read as the card comes (its answer, then the note).
            await waitFor(() => expect(screen.getByTestId('home-interests-note')).toHaveTextContent("Tap a few. What you star comes first here and in the Market, and we'll tell you when a neighbour asks for it."));
        } finally {
            delete (globalThis as any).Notification;
            delete (window as any).PushManager;
            delete (navigator as any).serviceWorker;
        }
    });

    it('a community that says nothing of it keeps the note that promises no push', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ me: { ...answer().me!, interests: [] } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-interests');
        expect(screen.getByTestId('home-interests-note')).toHaveTextContent('Star what you like to see it first.');
        expect(screen.getByTestId('home-interests-note')).not.toHaveTextContent(/neighbour/);
    });

    it('a member with none sees the chips; a tap reorders the Market card in place and saves on the account and in the Market', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ me: { ...answer().me!, interests: [] } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const chips = await screen.findByTestId('home-card-interests');
        expect(marketTitles()[0]).toBe('Offer, Pottery lessons, 20 Beans');
        fireEvent.click(within(chips).getByTestId('home-interest-food'));
        expect(within(chips).getByTestId('home-interest-food')).toHaveAttribute('aria-pressed', 'true');
        // The same second: Sourdough (food) first, nothing dropped.
        expect(marketTitles()).toEqual(['Offer, Sourdough, 12 Beans', 'Offer, Pottery lessons, 20 Beans', 'Need, Borrow a drill, Free']);
        expect(api.saveHomePreferences).toHaveBeenCalledWith(ME.publicKey, { interests: ['food'] });
        expect(JSON.parse(localStorage.getItem('bp_fav_categories')!)).toEqual(['food']);
        // The card stays for the visit after the first tap, with Done.
        expect(screen.getByTestId('home-card-interests')).toBeInTheDocument();
        fireEvent.click(screen.getByTestId('home-interests-done'));
        expect(screen.queryByTestId('home-card-interests')).toBeNull();
    });

    it("the account's interests become this browser's Market favourites; favourites kept only here move up, and order the card", async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ me: { ...answer().me!, interests: ['tools'] } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        expect(JSON.parse(localStorage.getItem('bp_fav_categories')!)).toEqual(['tools']);
        cleanup();
        localStorage.clear();
        resetHomeCacheForTest();
        vi.stubGlobal('indexedDB', memoryIndexedDB());
        localStorage.setItem('bp_fav_categories', JSON.stringify(['food']));
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ me: { ...answer().me!, interests: [] } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        await waitFor(() => expect(api.saveHomePreferences).toHaveBeenCalledWith(ME.publicKey, { interests: ['food'] }));
        expect(marketTitles()[0]).toBe('Offer, Sourdough, 12 Beans');
        // Their own choice, made before: not asked again.
        expect(screen.queryByTestId('home-card-interests')).toBeNull();
    });

    it('Tune on the Market card opens the chips for a member who has some', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        expect(screen.queryByTestId('home-card-interests')).toBeNull();
        expect(screen.getByTestId('home-tune').className).toContain('-my-1');
        expect(screen.getByTestId('home-tune').className).toContain('hover:opacity-80');
        fireEvent.click(screen.getByTestId('home-tune'));
        expect(await screen.findByTestId('home-card-interests')).toBeInTheDocument();
        expect(screen.getByTestId('home-interest-arts')).toHaveAttribute('aria-pressed', 'true');
    });

    // #3408 slice I3: the chips are core's one list as the node names it (features.interestIds), in the picker's order, with
    // the short chip words (design §1.5) through t() (§1.6 item 2); a theme star orders the cards by a listing's tags.
    const chipIds = (card: HTMLElement) => Array.from(card.querySelectorAll('[data-testid^="home-interest-"]')).map(b => b.getAttribute('data-testid')!.replace('home-interest-', ''));
    const withStars = (over: Partial<HomeAnswer> = {}, cards: HomeAnswer['cards'] = {}) => answer({
        features: { ...answer().features, interestIds: [...INTEREST_IDS] },
        me: { ...answer().me!, interests: [] },
        ...over,
    }, cards);

    const openMore = () => fireEvent.click(screen.getByTestId('home-interest-more'));

    it("the node's 22, in the picker's order, each with its emoji and short word; 17 where a node names none", async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(withStars()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-interests');
        openMore();
        const shown = chipIds(card);
        expect(shown).toEqual([...INTEREST_IDS]);
        expect(shown.slice(0, 8)).toEqual(['food', 'garden', 'music', 'sport', 'arts', 'clothing', 'fun', 'culture']);
        expect(screen.getByTestId('home-interest-music')).toHaveTextContent('🎵 Music');
        expect(screen.getByTestId('home-interest-music')).not.toHaveTextContent('Performance');
        expect(screen.getByTestId('home-interest-fun')).toHaveTextContent('🎲 Fun & Games');
        expect(screen.getByTestId('home-interest-culture')).toHaveTextContent('Culture');
        // The short words the phone says ("Food", not the Market's "Food & Produce").
        expect(screen.getByTestId('home-interest-food')).toHaveTextContent(/^🥕 Food$/u);
        expect(screen.getByTestId('home-interest-health')).toHaveTextContent(/^\S+ Health$/u);
        cleanup();
        resetHomeCacheForTest();
        vi.stubGlobal('indexedDB', memoryIndexedDB());
        // A node from before the list: the Market's 17, as before, in the same picker order, and no theme.
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ me: { ...answer().me!, interests: [] } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const older = await screen.findByTestId('home-card-interests');
        openMore();
        const olderShown = chipIds(older);
        expect(olderShown).toEqual(interestsShown(undefined).map(i => i.id));
        expect(olderShown).toHaveLength(17);
        expect(screen.queryByTestId('home-interest-music')).toBeNull();
    });

    it('eight chips and More, which opens the rest in place without moving the eight and takes focus to the first of them', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(withStars()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-interests');
        const eight = INTEREST_IDS.slice(0, 8);
        expect(chipIds(card)).toEqual([...eight, 'more']);
        openMore();
        expect(chipIds(card)).toEqual([...INTEREST_IDS]);
        await waitFor(() => expect(screen.getByTestId(`home-interest-${INTEREST_IDS[8]}`)).toHaveFocus());
    });

    it("the member's stars lead the eight, every star shows however many there are, and a tap moves no chip", async () => {
        const many = INTEREST_IDS.slice(-9);
        vi.mocked(api.getHome).mockResolvedValue(fresh(withStars({ me: { ...answer().me!, interests: ['general'] }, layout: v2(['interests', 'market']) as never })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('home-tune'));
        let card = await screen.findByTestId('home-card-interests');
        expect(chipIds(card)).toEqual(['general', ...INTEREST_IDS.slice(0, 7), 'more']);
        // A star taken off stays where it is: nothing goes from under the finger.
        fireEvent.click(screen.getByTestId('home-interest-general'));
        expect(chipIds(card)).toEqual(['general', ...INTEREST_IDS.slice(0, 7), 'more']);
        cleanup();
        resetHomeCacheForTest();
        localStorage.clear();
        vi.stubGlobal('indexedDB', memoryIndexedDB());
        vi.mocked(api.getHome).mockResolvedValue(fresh(withStars({ me: { ...answer().me!, interests: [...many] }, layout: v2(['interests', 'market']) as never })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('home-tune'));
        card = await screen.findByTestId('home-card-interests');
        expect(chipIds(card)).toEqual([...many, 'more']);
    });

    it('a node that names fewer draws only those: a chip is never drawn for a star that node would drop', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(withStars({ features: { ...answer().features, interestIds: ['music', 'food', 'not-an-interest'] } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-interests');
        expect(chipIds(card)).toEqual(['food', 'music']);
    });

    it('a Music star brings a guitar lesson filed under Education up the Market card and Asked near you, by its tag, and saves it', async () => {
        const hour = 3_600_000;
        vi.mocked(api.getHome).mockResolvedValue(fresh(withStars({ layout: v2(['interests', 'market', 'asked']) as never }, {
            market: {
                items: [
                    ...answer().cards.market!.items,
                    { id: 'p4', type: 'offer', title: 'Guitar lessons', category: 'education', price_c: 3000, photoUrl: null, tags: ['arts.music.guitar'] },
                ], total14d: 4, more: false,
            },
            asked: { items: [
                { id: 'n1', title: 'Borrow a trailer', category: 'tools', price_c: 2000, createdAt: new Date(Date.now() - hour).toISOString(), photoUrl: null },
                { id: 'n2', title: 'PA for a party', category: 'general', price_c: 0, createdAt: new Date(Date.now() - 2 * hour).toISOString(), photoUrl: null, tags: ['general.hire.sound-hire'] },
            ] },
        })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-interests');
        const asked = () => within(screen.getByTestId('home-card-asked')).getAllByTestId('home-asked-item').map(r => r.getAttribute('aria-label'));
        expect(marketTitles()[0]).toBe('Offer, Pottery lessons, 20 Beans');
        expect(asked()[0]).toMatch(/^Need, Borrow a trailer,/);
        fireEvent.click(within(card).getByTestId('home-interest-music'));
        expect(within(card).getByTestId('home-interest-music')).toHaveAttribute('aria-pressed', 'true');
        // The same second: the tagged rows first, nothing dropped, each part in the node's order.
        expect(marketTitles()).toEqual(['Offer, Guitar lessons, 30 Beans', 'Offer, Pottery lessons, 20 Beans', 'Offer, Sourdough, 12 Beans', 'Need, Borrow a drill, Free']);
        expect(asked()).toEqual([expect.stringMatching(/^Need, PA for a party,/), expect.stringMatching(/^Need, Borrow a trailer,/)]);
        expect(api.saveHomePreferences).toHaveBeenCalledWith(ME.publicKey, { interests: ['music'] });
        expect(JSON.parse(localStorage.getItem('bp_fav_categories')!)).toEqual(['music']);
    });

    it('in the pseudo-locale, every chip and the note go through the words layer (they read in English everywhere before)', async () => {
        await showIn('xx');
        try {
            vi.mocked(api.getHome).mockResolvedValue(fresh(withStars()));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            const card = await screen.findByTestId('home-card-interests');
            expect(screen.getByTestId('home-interest-more')).toHaveTextContent(xx('More'));
            openMore();
            expect(screen.getByTestId('home-interest-music')).toHaveTextContent(xx('Music'));
            expect(screen.getByTestId('home-interest-food')).toHaveTextContent(xx('Food'));
            expect(screen.getByTestId('home-interest-clothing')).toHaveTextContent(xx('Clothing'));
            const group = within(card).getByRole('group');
            expect(bracketed(group)).toBe(INTEREST_IDS.length);
            expect(bypassing(group)).toEqual([]);
        } finally {
            backToEnglish();
        }
    });
});

describe('the cards say real things, plainly (§3, §6.3)', () => {
    it('Needs you: amber ▲ and the words for what waits, never red; one tap into the deal', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            needs: { items: [
                { kind: 'deal', count: 1, accent: true, label: 'A deal is waiting for you: Sourdough', target: { to: 'deal', postId: 'p2', txId: 't1' } },
                { kind: 'message', count: 2, accent: false, label: '3 unread from 2 people', target: { to: 'unread-messages' } },
            ] },
        })));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        const needs = await screen.findByTestId('home-card-needs');
        expect(cardIds()[0]).toBe('needs');
        expect(within(needs).queryByTestId('home-card-menu')).toBeNull();
        const deal = within(needs).getByRole('button', { name: 'A deal is waiting for you: Sourdough. Waiting on you.' });
        expect(deal).toHaveTextContent('▲');
        expect(needs.innerHTML).not.toMatch(/\bred-|danger/);
        fireEvent.click(deal);
        // On the deal, not only its listing (deals S4): a recurring listing's author lands on this one.
        expect(nav).toHaveBeenCalledWith('marketplace', 'p2', 't1');
        fireEvent.click(within(needs).getByRole('button', { name: '3 unread from 2 people' }));
        expect(nav).toHaveBeenCalledWith('messages');
    });

    it('the admin line and a group\'s new lines are written in the member\'s language from the node\'s facts (walk of 1.4.11)', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            needs: { items: [
                {
                    kind: 'admin', count: 2, accent: true, label: '1 report to review and this server has alerts: 1', target: { to: 'admin', section: 'moderation' },
                    decisions: true, queue: [{ kind: 'reports', count: 1, label: 'Reports to review' }, { kind: 'server_alert', count: 1, label: 'This server has alerts' }],
                },
                { kind: 'group', count: 1, accent: false, label: '4 new lines in Garden Group', name: 'Garden Group', lines: 4, target: { to: 'chat', conversationId: 'g1', thread: 'group' } },
            ] },
        })));
        try {
            await showIn('de');
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            const needs = await screen.findByTestId('home-card-needs');
            expect(within(needs).getByTestId('home-needs-admin')).toHaveTextContent('1 Meldung zu prüfen und dieser Server hat Warnungen: 1');
            expect(within(needs).getByTestId('home-needs-group')).toHaveTextContent('4 neue Zeilen in Garden Group');
        } finally {
            backToEnglish();
        }
    });

    it("a keepers' vote line lands on its enterprise (DESIGN-group-decisions S2), not Commons → Decide", async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            needs: { items: [
                { kind: 'vote', count: 1, accent: false, label: 'Vote by Friday: Pay for the stall repairs', target: { to: 'enterprise', id: 'ent-key' } },
            ] },
        })));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        const needs = await screen.findByTestId('home-card-needs');
        fireEvent.click(within(needs).getByRole('button', { name: /Pay for the stall repairs/ }));
        expect(nav).toHaveBeenCalledWith('enterprise', 'ent-key');
    });

    it('a requests-to-join line lands on People → Invites, where the web lists them (front doors S2), never the settings page', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            needs: { items: [
                { kind: 'knock', count: 2, accent: true, label: '2 people asked to join', target: { to: 'people' } },
            ] },
        })));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        const needs = await screen.findByTestId('home-card-needs');
        expect(within(needs).getByTestId('home-needs-knock')).toHaveTextContent('2 people asked to join');
        expect(within(needs).queryByRole('link', { name: /asked to join/ })).toBeNull();
        fireEvent.click(within(needs).getByRole('button', { name: '2 people asked to join. Waiting on you.' }));
        expect(nav).toHaveBeenCalledWith('people-invites', 'asked');
    });

    it('an ask-for-an-invite line lands on the same page, but as an ordinary visit: it is not a notice about requests to join', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            needs: { items: [
                { kind: 'ask', count: 1, accent: true, label: '1 person asked for an invite', target: { to: 'people' } },
            ] },
        })));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        const needs = await screen.findByTestId('home-card-needs');
        fireEvent.click(within(needs).getByTestId('home-needs-ask').closest('button')!);
        expect(nav).toHaveBeenCalledWith('people-invites');
        expect(nav).not.toHaveBeenCalledWith('people-invites', 'asked');
    });

    it("a group's vote line lands on the group (DESIGN-group-decisions S3), not Messages and not Commons → Decide", async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            needs: { items: [
                { kind: 'vote', count: 1, accent: false, label: 'Vote closes in 6 days: Ada leads the guild', target: { to: 'group', id: 'group-id' } },
            ] },
        })));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        const needs = await screen.findByTestId('home-card-needs');
        fireEvent.click(within(needs).getByRole('button', { name: /Ada leads the guild/ }));
        expect(nav).toHaveBeenCalledWith('group', 'group-id');
        expect(nav).not.toHaveBeenCalledWith('messages');
    });

    it("a group invitation's line opens the group, whose info offers Join; several open Commons (tester report 24 Oct, item 6)", async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            needs: { items: [
                { kind: 'invite', count: 1, accent: false, label: "You're invited to join Garden Club", target: { to: 'invite', id: 'garden-id' } },
            ] },
        })));
        const nav = vi.fn();
        const { unmount } = render(<HomePage identity={ME} onNavigate={nav} />);
        const needs = await screen.findByTestId('home-card-needs');
        const line = within(needs).getByTestId('home-needs-invite');
        expect(line).toHaveTextContent("You're invited to join Garden Club");
        fireEvent.click(within(needs).getByRole('button', { name: "You're invited to join Garden Club" }));
        expect(nav).toHaveBeenCalledWith('group', 'garden-id');
        expect(nav).not.toHaveBeenCalledWith('messages');
        unmount();

        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            needs: { items: [
                { kind: 'invite', count: 2, accent: false, label: "You're invited to join 2 groups", target: { to: 'invites' } },
            ] },
        })));
        const nav2 = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav2} />);
        const needs2 = await screen.findByTestId('home-card-needs');
        fireEvent.click(within(needs2).getByRole('button', { name: "You're invited to join 2 groups" }));
        expect(nav2).toHaveBeenCalledWith('projects');
    });

    it('a new member\'s Beans: nothing to repay, how credit opens; the steps link to where each is done', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            beans: { balance_c: 0, room_c: 0, tier: 'Newcomer', activated: false, frozen: false },
            steps: { joinedAt: NOW, firstOffer: false, firstPost: false, photo: false, interests: true, invited: false, area: false, knocked: null },
        })));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        expect(await screen.findByTestId('home-card-beans')).toHaveTextContent('0 Beans · nothing to repayYour credit opens with a first trade.');
        const steps = screen.getByTestId('home-card-steps');
        fireEvent.click(within(steps).getByRole('button', { name: 'To do: Post your first Offer' }));
        // The first Offer starts from the dialog of drafts (slice O2); "Something else" is the blank composer this step opened before.
        expect(screen.getByTestId('home-starter-dialog')).toBeInTheDocument();
        expect(nav).not.toHaveBeenCalledWith('map-post');
        fireEvent.click(screen.getByTestId('home-starter-other'));
        expect(nav).toHaveBeenCalledWith('map-post');
        fireEvent.click(within(steps).getByRole('button', { name: 'To do: Add a photo to your profile' }));
        expect(nav).toHaveBeenCalledWith('settings-profile');
        // The phone's tick list (small-screens design SM7): the done line is ticked and opens nothing.
        expect(within(steps).queryByRole('button', { name: /Pick a few things you like/ })).toBeNull();
        expect(within(steps).getByTestId('home-step-interests')).toHaveTextContent('Done: Pick a few things you like');
        expect(within(within(steps).getByTestId('home-step-interests')).getByTestId('home-steps-tick-on')).toBeInTheDocument();
        expect(within(within(steps).getByTestId('home-step-photo')).getByTestId('home-steps-tick-off')).toBeInTheDocument();
        expect(within(steps).getByTestId('home-steps-count')).toHaveTextContent('1 of 3 done');
        // Its own button, as on the phone, while the first Offer is left.
        expect(within(steps).getByTestId('home-step-post-offer')).toHaveTextContent('Post an Offer');
        // Invite only after the first Offer.
        expect(within(steps).queryByText('Invite someone')).toBeNull();
    });

    it('the one-time hint, once: closed, it does not come back', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-hint')).toHaveTextContent(HOME_HINT);
        fireEvent.click(screen.getByRole('button', { name: 'Close this tip' }));
        expect(screen.queryByTestId('home-hint')).toBeNull();
        cleanup();
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        expect(screen.queryByTestId('home-hint')).toBeNull();
    });

    it('market cards with no photo render CategoryTile instead of bare emoji on grey', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            market: { items: [{ id: 'p9', type: 'offer', title: 'Cargo bike', category: 'tools', price_c: 150000, photoUrl: null }], total14d: 1, more: false },
        })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const marketCard = await screen.findByTestId('home-card-market');
        expect(within(marketCard).getByTestId('category-tile')).toBeInTheDocument();
    });

    it('a Market price of a thousand Beans or more in the language\'s number style: "1,500" in English, never in pt or es, where it reads as 1.5', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            market: { items: [{ id: 'p9', type: 'offer', title: 'Cargo bike', category: 'tools', price_c: 150000, photoUrl: null }], total14d: 1, more: false },
        })));
        // As App does: the root re-renders when the language changes (lib/useLanguage.ts).
        const Live = () => { useLanguage(); return <HomePage identity={ME} onNavigate={vi.fn()} />; };
        try {
            render(<Live />);
            await screen.findByTestId('home-card-market');
            expect(marketTitles()).toEqual(['Offer, Cargo bike, 1,500 Beans']);
            // formatCount: the digits alone outside English, as amounts are written (packages/beanpool-core/src/words.ts).
            for (const [lang, beans] of [['pt', '1500 feijões'], ['es', '1500 frijoles']] as const) {
                await act(async () => { await chooseAndShowLanguage(lang); });
                const row = within(screen.getByTestId('home-card-market')).getByTestId('home-market-item');
                expect(row, lang).toHaveTextContent(beans);
                expect(row.getAttribute('aria-label'), lang).toContain(beans);
                expect(row.textContent + (row.getAttribute('aria-label') ?? ''), lang).not.toContain('1,500');
            }
        } finally {
            resetLanguageForTests();
        }
    });

    it('an Offer priced for each one (slice P2): "300 Beans each" with its count and the price for all under it; 19 left drops the price for all', async () => {
        const panels = { id: 'p20', type: 'offer' as const, title: 'Solar panels', category: 'tools', price_c: 30000, priceType: 'each', unitsLeft: 20, lot: { units: 20, price_c: 550000 }, photoUrl: null };
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            market: { items: [panels, { ...panels, id: 'p21', title: 'Panels, one gone', unitsLeft: 19 }, { id: 'p22', type: 'offer', title: 'Cargo bike', category: 'tools', price_c: 150000, photoUrl: null }, { ...panels, id: 'p23', title: 'Free offcuts', price_c: 0, lot: null }], total14d: 4, more: false },
        })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        const rows = within(screen.getByTestId('home-card-market')).getAllByTestId('home-market-item');
        expect(rows[0].getAttribute('aria-label')).toBe('Offer, Solar panels, 300 Beans each · 20 left · or all for 5,500');
        expect(within(rows[0]).getByTestId('home-each-line')).toHaveTextContent('20 left · or all for 5,500');
        expect(rows[0]).toHaveTextContent('300 Beans each');
        expect(rows[1].getAttribute('aria-label')).toBe('Offer, Panels, one gone, 300 Beans each · 19 left');
        expect(within(rows[1]).getByTestId('home-each-line')).toHaveTextContent(/^19 left$/);
        expect(rows[3].getAttribute('aria-label')).toBe('Offer, Free offcuts, Free · 20 left');
        expect(within(rows[3]).getByTestId('home-each-line')).toHaveTextContent(/^20 left$/);
        // Any other listing reads as it did: no extra line.
        expect(rows[2].getAttribute('aria-label')).toBe('Offer, Cargo bike, 1,500 Beans');
        expect(within(rows[2]).queryByTestId('home-each-line')).toBeNull();
    });

    it('a fractional Market price to the cent: "1,234.50 Beans" grouped in English, "1234,50" in pt and es (formatHundredths: two decimals whenever there are cents)', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            market: { items: [
                { id: 'p10', type: 'offer', title: 'Cargo bike', category: 'tools', price_c: 123450, photoUrl: null },
                { id: 'p11', type: 'offer', title: 'Trailer', category: 'tools', price_c: 3333, photoUrl: null },
                { id: 'p12', type: 'offer', title: 'Pump', category: 'tools', price_c: 1010 + 1020, photoUrl: null },
            ], total14d: 3, more: false },
        })));
        const Live = () => { useLanguage(); return <HomePage identity={ME} onNavigate={vi.fn()} />; };
        try {
            render(<Live />);
            await screen.findByTestId('home-card-market');
            // Never "1234.5", "123450" (a count of hundredths shown as Beans) or a float's "20.299999999999997".
            expect(marketTitles()).toEqual(['Offer, Cargo bike, 1,234.50 Beans', 'Offer, Trailer, 33.33 Beans', 'Offer, Pump, 20.30 Beans']);
            for (const [lang, beans] of [['pt', ['1234,50 feijões', '33,33 feijões', '20,30 feijões']], ['es', ['1234,50 frijoles', '33,33 frijoles', '20,30 frijoles']]] as const) {
                await act(async () => { await chooseAndShowLanguage(lang); });
                const rows = within(screen.getByTestId('home-card-market')).getAllByTestId('home-market-item');
                expect(rows.map(r => r.textContent), lang).toEqual(beans.map(b => expect.stringContaining(b)));
                expect(rows.map(r => r.getAttribute('aria-label')), lang).toEqual(beans.map(b => expect.stringContaining(b)));
            }
        } finally {
            resetLanguageForTests();
        }
    });
});

describe("a visitor's Home in the global lobby (§5.3)", () => {
    const visitorAnswer = (): HomeAnswer => ({
        generatedAt: NOW, profile: 'global', welcome: true, me: null, layout: null,
        features: { beans: false, guestListingsOnly: true, exampleListings: true, invites: false },
        cards: {
            find: { point: null, communities: [], communityCount: 38, nearbyPosts: null, watches: null, knock: null, directoryFetchedAt: null },
            market: { items: [{ id: 'p1', type: 'offer', title: 'Seedlings to give away', category: 'garden', photoUrl: null }], total14d: 1, more: false, examples: true },
            events: { items: [{ id: 'e1', title: 'Beach clean', startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(), endsAt: null, place: null, rsvp: null }], radiusKm: null },
            community: { name: null, members: 2310, communities: 38 },
        },
    });

    it('the Join card first, then the public cards; no "…", no Arrange, nothing of a member\'s, examples marked Example', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(visitorAnswer()));
        render(<HomePage identity={null} visitor={{ joinCard: <section data-testid="lobby-join-card">Join BeanPool</section>, beans: false }} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');
        const page = screen.getByTestId('home-page');
        expect(page.querySelector('[data-testid]:not([data-testid="home-live"])')!.getAttribute('data-testid')).toBe('lobby-join-card');
        expect(cardIds()).toEqual(['find', 'events', 'market', 'community']);
        expect(screen.queryAllByTestId('home-card-menu')).toHaveLength(0);
        expect(screen.queryByTestId('home-arrange-open')).toBeNull();
        expect(screen.queryByTestId('home-hint')).toBeNull();
        expect(screen.getByRole('heading', { name: 'Near you' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'What people post' })).toBeInTheDocument();
        expect(screen.getByTestId('home-card-market')).toHaveTextContent('Free, a swap, or ask');
        expect(screen.getByTestId('home-card-market')).toHaveTextContent('Names, photos of people and exact places appear when you join.');
        // Each example says "Example" first to a screen reader (the visible words are hidden from it), and can't be tapped.
        const examples = within(screen.getByTestId('home-examples')).getAllByTestId('home-example');
        expect(examples).toHaveLength(2);
        for (const ex of examples) {
            expect(ex.querySelector('.sr-only')!.textContent).toMatch(/^Example, not a real listing\. (Offer|Need): /);
            expect(ex.querySelectorAll('button, a')).toHaveLength(0);
        }
        expect(screen.getByTestId('home-card-events')).toHaveTextContent('Place shown after you join');
        expect(screen.getByTestId('home-card-community')).toHaveTextContent('The global community');
        expect(screen.getByTestId('home-card-community')).toHaveTextContent('2,310 members · 38 communities listed.');
        expect(page.textContent).not.toMatch(/Beans|Tune/);
        expect(api.saveHomePreferences).not.toHaveBeenCalled();
    });

    it('"Share my area" asks the browser once and reads Home again with the area rounded to about 10 km', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(visitorAnswer()));
        const getCurrentPosition = vi.fn((ok: PositionCallback) => ok({ coords: { latitude: -28.5543, longitude: 153.4999 } } as GeolocationPosition));
        vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
        render(<HomePage identity={null} visitor={{ joinCard: null, beans: false }} onNavigate={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('home-share-area'));
        await waitFor(() => expect(api.getHome).toHaveBeenCalledTimes(2));
        expect(vi.mocked(api.getHome).mock.calls[1][0]).toEqual({ lat: -28.6, lng: 153.5 });
    });

    it('or type your town (Marty 14 Oct): a picked town is sent as the point, as roughly as a shared one, and shown with "change"', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(visitorAnswer()));
        const getCurrentPosition = vi.fn();
        vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
        render(<HomePage identity={null} visitor={{ joinCard: null, beans: false }} onNavigate={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('home-type-town'));
        expect(screen.getByTestId('town-search')).toHaveAccessibleName(FIND_TOWN_SEARCH_WORDS.label);
        fireEvent.click(screen.getByTestId('town-search'));
        await waitFor(() => expect(api.getHome).toHaveBeenCalledTimes(2));
        expect(vi.mocked(api.getHome).mock.calls[1][0]).toEqual({ lat: -28.8, lng: 153.3 });
        expect(getCurrentPosition).not.toHaveBeenCalled();
        expect(await screen.findByTestId('home-town-picked')).toHaveTextContent('Near Lismore');
        fireEvent.click(within(screen.getByTestId('home-town-picked')).getByRole('button', { name: /change/i }));
        expect(screen.getByTestId('town-search')).toBeInTheDocument();
    });

    // The #1917 check's findings 3, 4 and 6 (web side).
    it('after a town: "change" can be cancelled back to it, "Share my area" is still there and lets the town go; a known place keeps "Not here?"', async () => {
        const placed = (): HomeAnswer => { const a = visitorAnswer(); a.cards.find!.point = 'request'; return a; };
        vi.mocked(api.getHome).mockResolvedValueOnce(fresh(visitorAnswer())).mockResolvedValue(fresh(placed()));
        const getCurrentPosition = vi.fn((ok: PositionCallback) => ok({ coords: { latitude: -28.5543, longitude: 153.4999 } } as GeolocationPosition));
        vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
        render(<HomePage identity={null} visitor={{ joinCard: null, beans: false }} onNavigate={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('home-type-town'));
        fireEvent.click(screen.getByTestId('town-search'));
        await waitFor(() => expect(api.getHome).toHaveBeenCalledTimes(2));
        expect(await screen.findByTestId('home-town-picked')).toHaveTextContent('Near Lismore');
        // The answer now has a point, from the town: the GPS route stays, the other town links don't repeat it.
        expect(screen.getByTestId('home-share-area')).toBeInTheDocument();
        expect(screen.queryByTestId('home-type-town')).toBeNull();
        expect(screen.queryByTestId('home-type-town-instead')).toBeNull();
        // change, then Cancel: the box closes with nothing picked, and the town stands.
        fireEvent.click(within(screen.getByTestId('home-town-picked')).getByRole('button', { name: /change/i }));
        expect(screen.queryByTestId('home-town-picked')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Cancel, and keep near Lismore' }));
        expect(screen.queryByTestId('town-search')).toBeNull();
        expect(screen.getByTestId('home-town-picked')).toHaveTextContent('Near Lismore');
        expect(api.getHome).toHaveBeenCalledTimes(2);
        // Share my area: the browser's place, and the town is let go.
        fireEvent.click(screen.getByTestId('home-share-area'));
        await waitFor(() => expect(api.getHome).toHaveBeenCalledTimes(3));
        expect(vi.mocked(api.getHome).mock.calls[2][0]).toEqual({ lat: -28.6, lng: 153.5 });
        await waitFor(() => expect(screen.queryByTestId('home-town-picked')).toBeNull());
        expect(screen.queryByTestId('home-share-area')).toBeNull();
        // A known place still offers the town, quietly.
        expect(screen.getByTestId('home-type-town-instead')).toHaveTextContent('Not here? Type your town');
        // The library's link role, light and dark alike, never a raw shade (finding 5).
        expect(screen.getByTestId('home-type-town-instead').className).toMatch(/\btext-link\b.*\bring-bp-accent-fill\b/);
        expect(screen.getByTestId('home-type-town-instead').className).not.toMatch(/nature-|emerald-/);
        fireEvent.click(screen.getByTestId('home-type-town-instead'));
        expect(screen.getByTestId('town-search')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Cancel the town search' }));
        expect(screen.queryByTestId('town-search')).toBeNull();
        expect(screen.getByTestId('home-type-town-instead')).toBeInTheDocument();
    });

    it('a location the browser refused offers typing the town instead, and opens the box', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(visitorAnswer()));
        const getCurrentPosition = vi.fn((_ok: PositionCallback, no?: PositionErrorCallback | null) => no?.({ code: 1 } as GeolocationPositionError));
        vi.stubGlobal('navigator', { ...navigator, geolocation: { getCurrentPosition } });
        render(<HomePage identity={null} visitor={{ joinCard: null, beans: false }} onNavigate={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('home-share-area'));
        expect(await screen.findByRole('alert')).toHaveTextContent('Type your town instead');
        expect(screen.getByTestId('town-search')).toBeInTheDocument();
    });
});

/**
 * The node as the server is: it keeps the account's version-2 list (the last write by `updatedAt` wins, an equal one
 * replaces), and builds only the cards asked for (`cards=`), or, asked for none, every card on the account's list; the
 * community card always.
 */
function nodeKeepingLayout(full: HomeAnswer, start: ReturnType<typeof v2> = v2(['events', 'market', 'pulse', 'beans'])) {
    let account = start;
    /** The member's other device (or tab) saves `l` on the account. */
    const savedElsewhere = (l: ReturnType<typeof v2>) => { account = l; };
    vi.mocked(api.saveHomePreferences).mockImplementation(async (_pk, prefs) => {
        const l = prefs['home.layout'] as unknown as ReturnType<typeof v2> | undefined;
        if (l && Date.parse(l.updatedAt!) >= Date.parse(account.updatedAt!)) account = l;
        return { success: true, ...(l ? { 'home.layout': account } : {}), ...(prefs.interests ? { interests: prefs.interests } : {}) } as never;
    });
    vi.mocked(api.getHome).mockImplementation(async (params = {}) => {
        const asked: string[] = params.cards ? [...params.cards] : account.cards.map(c => c.type);
        const cards = Object.fromEntries(Object.entries(full.cards).filter(([id]) => id === 'community' || asked.includes(id)));
        return fresh({ ...full, layout: account as never, cards }, `W/"home-${asked.join('.')}-${account.updatedAt ?? ''}"`);
    });
    return { reads: () => vi.mocked(api.getHome).mock.calls.map(c => (c[0]?.cards ? [...c[0].cards] : null)), savedElsewhere };
}

describe('a card removed on an earlier visit comes back at once when added (PR #1479 review, BLOCKING 2)', () => {
    async function removePulseThenComeBack() {
        const node = nodeKeepingLayout(answer());
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const pulse = await screen.findByTestId('home-card-pulse');
        fireEvent.click(within(pulse).getByRole('button', { name: 'Card options for The Pulse' }));
        fireEvent.click(within(pulse).getByTestId('home-menu-remove'));
        await waitFor(() => expect(screen.queryByTestId('home-card-pulse')).toBeNull());
        await waitFor(() => expect(api.saveHomePreferences).toHaveBeenCalled());
        // A Remove is drawn from the answer in hand: no read for it.
        expect(api.getHome).toHaveBeenCalledTimes(1);
        // Leave Home (the Market), and come back: the landing leaves the Pulse out of `cards=`, and the node with it.
        cleanup();
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await waitFor(() => expect(api.getHome).toHaveBeenCalledTimes(2));
        expect(node.reads()[1]).not.toContain('pulse');
        await screen.findByTestId('home-card-market');
        return node;
    }

    it('a card added where it is the only one that can move: focus lands on a control, never the page', async () => {
        nodeV2(answer(), v2([]));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-arrange-open');
        openArrange();
        fireEvent.click(screen.getByTestId('home-arrange-add'));
        fireEvent.click(screen.getByTestId('home-add-pulse'));
        await screen.findByTestId('home-card-pulse');
        await waitFor(() => expect(document.activeElement).not.toBe(document.body));
        expect(screen.getByTestId('home-card-pulse').contains(document.activeElement)).toBe(true);
    });

    it('a moved card takes focus and scrolls before it slides: the slide puts it back for a moment, and focus has to see where it landed', async () => {
        window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false; }, onchange: null })) as unknown as typeof window.matchMedia;
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        const said: string[] = [];
        const animate = vi.fn(function (this: Element) { said.push('slide'); return {} as Animation; });
        const scroll = vi.fn(() => { said.push('scroll'); });
        const had = { animate: Element.prototype.animate, scroll: Element.prototype.scrollIntoView };
        Element.prototype.animate = animate as never;
        Element.prototype.scrollIntoView = scroll as never;
        // jsdom lays nothing out: a card that moved reads as moved only if its box does.
        let row = 0;
        const box = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({ left: 0, top: (row += 10), right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} }) as DOMRect);
        try {
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-tips');
            openArrange();
            said.length = 0;
            fireEvent.click(screen.getByTestId('home-arrange-down-tips'));
            await waitFor(() => expect(said).toContain('scroll'));
            expect(said.indexOf('slide')).toBeGreaterThan(said.indexOf('scroll'));
        } finally {
            box.mockRestore();
            Element.prototype.animate = had.animate;
            Element.prototype.scrollIntoView = had.scroll;
        }
    });

    it('Add a card (from Arrange) reads Home again with the Pulse in cards= once the save is answered, and the card is drawn, no timer waited for', async () => {
        const node = await removePulseThenComeBack();
        openArrange();
        fireEvent.click(screen.getByTestId('home-arrange-add'));
        fireEvent.click(screen.getByTestId('home-add-pulse'));
        await waitFor(() => expect(api.getHome).toHaveBeenCalledTimes(3));
        expect(node.reads()[2]).toContain('pulse');
        expect(lastCall(vi.mocked(api.getHome))).toBeGreaterThan(lastCall(vi.mocked(api.saveHomePreferences)));
        doneArrange();
        expect(await screen.findByTestId('home-card-pulse')).toHaveTextContent('How our LETS started');
        // Removing it again reads nothing: the answer in hand has it.
        fireEvent.click(within(screen.getByTestId('home-card-pulse')).getByRole('button', { name: 'Card options for The Pulse' }));
        fireEvent.click(within(screen.getByTestId('home-card-pulse')).getByTestId('home-menu-remove'));
        await waitFor(() => expect(screen.queryByTestId('home-card-pulse')).toBeNull());
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(api.getHome).toHaveBeenCalledTimes(3);
        // Added again, it is drawn at once from the answer in hand, and read once more after its save (add-then-read, §1.3).
        fireEvent.click(screen.getByTestId('home-add-open'));
        fireEvent.click(screen.getByTestId('home-add-pulse'));
        expect(await screen.findByTestId('home-card-pulse')).toBeInTheDocument();
        await waitFor(() => expect(api.getHome).toHaveBeenCalledTimes(4));
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(api.getHome).toHaveBeenCalledTimes(4);
    });

    it("Reset to defaults gives the newcomer's list and reads Home again for it once the save is answered", async () => {
        const node = await removePulseThenComeBack();
        openArrange();
        fireEvent.click(screen.getByTestId('home-arrange-reset'));
        await waitFor(() => expect(api.getHome).toHaveBeenCalledTimes(3));
        expect(savedLayouts().at(-1)!.cards.map(c => c.type)).toEqual(newcomerTypes());
        expect(lastCall(vi.mocked(api.getHome))).toBeGreaterThan(lastCall(vi.mocked(api.saveHomePreferences)));
        // The Pulse removed before is in the default list since DESIGN-pulse-home-fable.md §3.5: Reset brings it back and asks for it.
        expect(node.reads()[2]).toEqual(expect.arrayContaining(['market', 'events', 'pulse']));
        // Your Beans is in the default list (DESIGN-home-default-fable.md §2.2): Reset asks for it.
        expect(node.reads()[2]).toContain('beans');
        await waitFor(() => expect(screen.getByTestId('home-card-pulse')).toBeInTheDocument());
        doneArrange();
        expect(screen.getByTestId('home-card-market')).toBeInTheDocument();
    });

    it('a Move, or a Remove of another card, after coming back reads nothing', async () => {
        await removePulseThenComeBack();
        openArrange();
        fireEvent.click(screen.getByTestId('home-arrange-up-market'));
        doneArrange();
        const beans = screen.getByTestId('home-card-beans');
        fireEvent.click(within(beans).getByRole('button', { name: 'Card options for Your Beans' }));
        fireEvent.click(within(beans).getByTestId('home-menu-remove'));
        await waitFor(() => expect(screen.queryByTestId('home-card-beans')).toBeNull());
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(api.getHome).toHaveBeenCalledTimes(2);
    });

    it('a layout save on its way is not sent twice by the read Add starts', async () => {
        await removePulseThenComeBack();
        vi.mocked(api.saveHomePreferences).mockClear();
        fireEvent.click(screen.getByTestId('home-add-open'));
        fireEvent.click(screen.getByTestId('home-add-pulse'));
        await screen.findByTestId('home-card-pulse');
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(vi.mocked(api.saveHomePreferences).mock.calls.filter(c => c[1]['home.layout'])).toHaveLength(1);
    });
});

describe('after Remove, focus goes to the nearest card left, and the page says where the card went (PR #1479 review)', () => {
    it("the next card's \"…\"; Arrange › when the removed card was the last above the community card", async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const pulse = await screen.findByTestId('home-card-pulse');
        fireEvent.click(within(pulse).getByRole('button', { name: 'Card options for The Pulse' }));
        fireEvent.click(within(pulse).getByTestId('home-menu-remove'));
        await waitFor(() => expect(screen.getByRole('button', { name: 'Card options for Your Beans' })).toHaveFocus());
        expect(screen.getByTestId('home-live')).toHaveTextContent(removedLine('The Pulse'));
        await act(async () => { await new Promise(r => requestAnimationFrame(() => r(null))); });
        expect(document.activeElement).not.toBe(document.body);
        const beans = screen.getByTestId('home-card-beans');
        fireEvent.click(within(beans).getByRole('button', { name: 'Card options for Your Beans' }));
        fireEvent.click(within(beans).getByTestId('home-menu-remove'));
        await waitFor(() => expect(screen.getByTestId('home-arrange-open')).toHaveFocus());
        expect(screen.getByTestId('home-live')).toHaveTextContent(removedLine('Your Beans'));
    });
});

describe('the doorbells Home answers (§5.2, PR #1479 review)', () => {
    it('a new notice (system_announcement) rings Home: one read 3 s later', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        expect(hooks.announce).toHaveLength(1);
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, { notices: { unseen: 1, first: { id: 'n1', title: 'Market day moved', line: 'Saturday, not Sunday.' } } })));
        vi.useFakeTimers();
        hooks.announce.forEach(cb => cb({ type: 'system_announcement', title: 'Market day moved' }));
        await vi.advanceTimersByTimeAsync(2_900);
        expect(api.getHome).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(200);
        expect(api.getHome).toHaveBeenCalledTimes(2);
        vi.useRealTimers();
        expect(await screen.findByTestId('home-card-notices')).toHaveTextContent('Market day moved');
    });

    it('a notice put away (the alert, or Mark as read) reads Home at once, so the card goes with it', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, { notices: { unseen: 1, first: { id: 'n1', title: 'Market day moved', line: '' } } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-notices');
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        await act(async () => { window.dispatchEvent(new Event(NOTICES_SEEN_EVENT)); });
        await waitFor(() => expect(screen.queryByTestId('home-card-notices')).toBeNull());
        expect(api.getHome).toHaveBeenCalledTimes(2);
    });
});

describe('interests changed while the node is out of reach (PR #1479 review)', () => {
    it('tapped on Home while saves fail, then the Market opened: back on Home, the change is sent, not overwritten', async () => {
        localStorage.setItem('bp_fav_categories', JSON.stringify(['food']));
        localStorage.setItem(`beanpool_interests_synced_${ME.publicKey}`, '1');
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ me: { ...answer().me!, interests: ['food'] } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        fireEvent.click(screen.getByTestId('home-tune'));
        vi.mocked(api.saveHomePreferences).mockRejectedValueOnce(new TypeError('Failed to fetch'));
        fireEvent.click(await screen.findByTestId('home-interest-arts'));
        await waitFor(() => expect(api.saveHomePreferences).toHaveBeenCalledWith(ME.publicKey, { interests: ['food', 'arts'] }));
        // The Market tab: Home is not drawn while another tab is.
        cleanup();
        vi.mocked(api.saveHomePreferences).mockClear();
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        await waitFor(() => expect(api.saveHomePreferences).toHaveBeenCalledWith(ME.publicKey, { interests: ['food', 'arts'] }));
        expect(JSON.parse(localStorage.getItem('bp_fav_categories')!)).toEqual(['food', 'arts']);
        // Starred first: Pottery (arts) and Sourdough (food) before the drill.
        expect(marketTitles()[2]).toBe('Need, Borrow a drill, Free');
    });
});

describe('Find your community on the web: far is not near, none only once loaded, and a real Start (B2, M3, S5)', () => {
    const LOADED = '2026-10-14T08:00:00.000Z';
    const lobby = (find: NonNullable<HomeAnswer['cards']['find']>): HomeAnswer => ({
        generatedAt: NOW, profile: 'global', welcome: true, me: null, layout: null,
        features: { beans: false, guestListingsOnly: true, exampleListings: true, invites: false },
        cards: { find, community: { name: null, members: 2310, communities: 10 } },
    });
    const lismore = { key: 'l', name: 'Lismore', url: 'https://lismore.example.org', memberCount: 12, distanceKm: 12_489 };
    const visit = () => render(<HomePage identity={null} visitor={{ joinCard: <section>Join</section>, beans: false }} onNavigate={vi.fn()} />);

    it('a visitor in Nairobi: "No community near you yet", Lismore with its distance, and Start opens the Start a community screen', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(lobby({ point: 'request', communities: [lismore], communityCount: 10, nearbyPosts: null, watches: null, knock: null, directoryFetchedAt: LOADED })));
        visit();
        const card = await screen.findByTestId('home-card-find');
        expect(within(card).getByTestId('home-find-body')).toHaveTextContent('No community near you yet. The nearest listed is far from here:');
        expect(card).toHaveTextContent('Lismore · 12,489 km away · 12 members');
        expect(card.textContent).not.toMatch(/nearest you|ask to be told/i);
        const start = within(card).getByTestId('home-find-start');
        expect(start).toHaveTextContent('Start a community');
        expect(start.tagName).toBe('BUTTON');
        // The fill role, never a raw shade.
        expect(start.className).toContain('bg-bp-cta-fill');
        fireEvent.click(start);
        expect(await screen.findByTestId('start-community-screen')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Back' }));
        expect(screen.queryByTestId('start-community-screen')).toBeNull();
    });

    it('before the node has fetched the directory: no "none", no Start, the truth', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(lobby({ point: 'request', communities: [], communityCount: 0, nearbyPosts: null, watches: null, knock: null, directoryFetchedAt: null })));
        visit();
        const card = await screen.findByTestId('home-card-find');
        expect(within(card).getByTestId('home-find-body')).toHaveTextContent("The list of communities isn't available right now. Try again soon.");
        expect(card.textContent).not.toMatch(/No community/);
        expect(within(card).queryByTestId('home-find-start')).toBeNull();
    });

    it('a member, the directory loaded and nothing listed: the one "none" sentence and Start; near: no Start', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ profile: 'global' }, { find: { point: 'area', communities: [], communityCount: 0, nearbyPosts: null, watches: [], knock: null, directoryFetchedAt: LOADED } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        let card = await screen.findByTestId('home-card-find');
        expect(within(card).getByTestId('home-find-body').textContent).toBe('No community near you yet.');
        expect(within(card).getByTestId('home-find-start')).toBeInTheDocument();
        cleanup();
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ profile: 'global' }, { find: { point: 'area', communities: [{ ...lismore, distanceKm: 12 }], communityCount: 10, nearbyPosts: null, watches: [], knock: null, directoryFetchedAt: LOADED } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        card = await screen.findByTestId('home-card-find');
        expect(within(card).getByTestId('home-find-body')).toHaveTextContent('The community nearest you.');
        expect(within(card).queryByTestId('home-find-start')).toBeNull();
    });

    it('near: a community 12,525 km away is never listed under "nearest you" (#1935 finding 2)', async () => {
        const byron = { ...lismore, key: 'byron', name: 'Byron', url: 'https://byron.example.org', distanceKm: 12_525 };
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ profile: 'global' }, { find: { point: 'area', communities: [{ ...lismore, distanceKm: 12 }, byron], communityCount: 10, nearbyPosts: null, watches: [], knock: null, directoryFetchedAt: LOADED } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-find');
        expect(within(card).getByTestId('home-find-body')).toHaveTextContent('The community nearest you.');
        expect(card.textContent).toContain('12 km away');
        expect(card.textContent).not.toMatch(/Byron|12,525/);
    });
});

describe('The first week on the global node, on the web (L3, §3.2)', () => {
    const DAY_MS = 86_400_000;
    const daysAgo = (n: number) => new Date(Date.now() - n * DAY_MS).toISOString();
    const globalAnswer = (stepsOver: Partial<NonNullable<HomeAnswer['cards']['steps']>>, days = 30) => answer({
        profile: 'global', features: { beans: false, escrow: false, enterprises: false, invites: false, decisions: false, guestListingsOnly: true },
        me: { ...answer().me!, joinedAt: daysAgo(days), firstOffer: true },
    }, {
        beans: undefined,
        find: { point: 'area', communities: [{ key: 'b', name: 'Byron Shire BeanPool', url: 'https://byron.example.org', memberCount: 40, distanceKm: 12 }], communityCount: 2, nearbyPosts: null, watches: null, knock: null, directoryFetchedAt: null },
        steps: { joinedAt: daysAgo(days), firstOffer: true, firstPost: true, photo: false, interests: true, invited: null, area: false, knocked: null, saidHello: false, watch: false, sawLedger: false, ...stepsOver },
    });

    it('a member a month in who has undone steps: card ends after 14 days on global (§3.2, L3)', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(globalAnswer({ firstPost: false }, 30)));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-find');
        expect(screen.queryByTestId('home-card-steps')).toBeNull();
    });

    it('a young member with undone steps sees The first week card (§3.2, L3)', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(globalAnswer({ firstPost: false }, 2)));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const steps = await screen.findByTestId('home-card-steps');
        expect(within(steps).getByRole('button', { name: 'To do: Post something free or for swap' })).toBeInTheDocument();
        expect(within(steps).getByRole('button', { name: 'To do: Say roughly where you are' })).toBeInTheDocument();
    });
});

describe('a card added on another device is drawn on this browser\'s next read, at once (PR #1479 review, round 2)', () => {
    /** This browser removed the Pulse; the member's phone then added it again, saved on the account with a later stamp. */
    async function removedHereAddedElsewhere() {
        const node = nodeKeepingLayout(answer());
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const pulse = await screen.findByTestId('home-card-pulse');
        fireEvent.click(within(pulse).getByRole('button', { name: 'Card options for The Pulse' }));
        fireEvent.click(within(pulse).getByTestId('home-menu-remove'));
        await waitFor(() => expect(api.saveHomePreferences).toHaveBeenCalled());
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        node.savedElsewhere(v2(['pulse', 'events', 'market', 'beans'], new Date(Date.now() + 60_000).toISOString()));
        return node;
    }

    it('the next landing: its first read leaves the Pulse out, so Home reads again with it, and draws it, no poll waited for', async () => {
        const node = await removedHereAddedElsewhere();
        cleanup();
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await waitFor(() => expect(api.getHome).toHaveBeenCalledTimes(3), { timeout: 2_000 });
        expect(node.reads()[1]).not.toContain('pulse');
        expect(node.reads()[2]).toContain('pulse');
        expect(await screen.findByTestId('home-card-pulse')).toHaveTextContent('How our LETS started');
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(api.getHome).toHaveBeenCalledTimes(3);
    });

    it('two tabs: the doorbell read that brings the newer list reads again at once', async () => {
        const node = await removedHereAddedElsewhere();
        expect(api.getHome).toHaveBeenCalledTimes(1);
        await act(async () => { window.dispatchEvent(new Event(NOTICES_SEEN_EVENT)); });
        await waitFor(() => expect(api.getHome).toHaveBeenCalledTimes(3), { timeout: 2_000 });
        expect(node.reads()[2]).toContain('pulse');
        expect(await screen.findByTestId('home-card-pulse')).toBeInTheDocument();
    });

    it('a newer list that only removes or moves a card needs no second read', async () => {
        const node = nodeKeepingLayout(answer());
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-pulse');
        node.savedElsewhere(v2(['beans', 'events', 'market'], new Date(Date.now() + 60_000).toISOString()));
        await act(async () => { window.dispatchEvent(new Event(NOTICES_SEEN_EVENT)); });
        await waitFor(() => expect(screen.queryByTestId('home-card-pulse')).toBeNull());
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(api.getHome).toHaveBeenCalledTimes(2);
    });
});

describe('Sign Out in another tab: this tab drops her Home, reads nothing more as her, and writes nothing back (PR #1479 review, round 2)', () => {
    const idb = () => globalThis.indexedDB as unknown as MemoryIndexedDB;
    const kept = () => idb().peek('beanpool-home', 'answers', homeCacheKey(ME.publicKey)) as { etag?: string } | undefined;
    const storedKeys = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!);
    /** What the reviewer found written back: her Beans, "Unread message from Kofi", her group, her layout. */
    const herHome = (over: Partial<HomeAnswer> = {}) => answer({ layout: { v: 1, order: [], hidden: ['joined'], dismissed: {}, updatedAt: NOW }, ...over }, {
        needs: { items: [{ kind: 'message', count: 1, accent: false, label: 'Unread message from Kofi', target: { to: 'unread-messages' } }] },
        groups: { items: [{ id: 'g1', kind: 'group', name: 'Garden group', unread: 2, muted: false }], total: 1 },
    });

    async function onHome(a: HomeAnswer = herHome()) {
        vi.mocked(api.getHome).mockResolvedValue(fresh(a));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByText('Unread message from Kofi');
        await waitFor(() => expect(kept()).toBeDefined());
    }
    const settle = () => act(async () => { await new Promise(r => setTimeout(r, 30)); });

    it('a Hide in this tab afterwards has nothing to write back: her Home is gone from the page at once', async () => {
        await onHome();
        await act(async () => { await signOutInAnotherTab(); });
        expect(kept()).toBeUndefined();
        // What the reviewer did in tab B: "…" → Hide.
        const menu = screen.queryAllByRole('button', { name: /^Card options for / })[0];
        if (menu) {
            fireEvent.click(menu);
            fireEvent.click(screen.getAllByRole('button', { name: 'Hide' })[0]);
        }
        await settle();
        expect(kept()).toBeUndefined();
        expect(storedKeys().filter(k => k.includes(ME.publicKey))).toEqual([]);
        expect(screen.queryByText(/Unread message from Kofi/)).toBeNull();
        expect(screen.getByTestId('home-signed-out')).toHaveTextContent(HOME_SIGNED_OUT);
    });

    it('a read still out when she signs out lands afterwards: nothing of it is drawn or kept', async () => {
        await onHome();
        let answerNode!: (r: HomeRead) => void;
        vi.mocked(api.getHome).mockReturnValueOnce(new Promise(r => { answerNode = r; }));
        await act(async () => { window.dispatchEvent(new Event(NOTICES_SEEN_EVENT)); });
        expect(api.getHome).toHaveBeenCalledTimes(2);
        await act(async () => { await signOutInAnotherTab(); });
        await act(async () => { answerNode(fresh(herHome({}))); });
        await settle();
        expect(kept()).toBeUndefined();
        expect(screen.queryByText(/Unread message from Kofi/)).toBeNull();
    });

    it('her next read is never made: on global, an unsigned one would have kept the visitors\' answer under her key, with her layout', async () => {
        await onHome(herHome({ profile: 'global', features: { beans: false, guestListingsOnly: true } }));
        await act(async () => { await signOutInAnotherTab(); });
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ profile: 'global', welcome: true, me: null, layout: null })));
        // A doorbell, the notices put away, the tab coming back: every way Home asks again.
        vi.useFakeTimers();
        hooks.sync.forEach(cb => cb());
        await act(async () => { window.dispatchEvent(new Event(NOTICES_SEEN_EVENT)); });
        await vi.advanceTimersByTimeAsync(130_000);
        vi.useRealTimers();
        await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
        await settle();
        expect(api.getHome).toHaveBeenCalledTimes(1);
        expect(kept()).toBeUndefined();
    });

    it('a Home opened after it (the Market was in front) reads nothing and shows nothing of hers', async () => {
        await signOutInAnotherTab();
        vi.mocked(api.getHome).mockResolvedValue(fresh(herHome()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await settle();
        expect(api.getHome).not.toHaveBeenCalled();
        expect(screen.getByTestId('home-signed-out')).toHaveTextContent(HOME_SIGNED_OUT);
        expect(kept()).toBeUndefined();
    });

    it('heard on the BroadcastChannel alone (a browser whose storage the tabs can\'t share), it is the same', async () => {
        await onHome();
        signOutOnChannelOnly();
        await waitFor(() => expect(screen.queryByText(/Unread message from Kofi/)).toBeNull(), { timeout: 2_000 });
        expect(screen.getByTestId('home-signed-out')).toBeInTheDocument();
    });

    it('Force Clear (or leaving a community) in another tab: the copy drawn goes, and Home is read afresh, with no tag', async () => {
        await onHome();
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, { community: { name: 'Read afresh', members: 82 } }), 'W/"home-fresh"'));
        await act(async () => { await clearInAnotherTab(); });
        await waitFor(() => expect(api.getHome).toHaveBeenCalledTimes(2), { timeout: 2_000 });
        expect(vi.mocked(api.getHome).mock.calls[1][1]).toBeNull();
        expect(await screen.findByText('Read afresh')).toBeInTheDocument();
        expect(screen.queryByText(/Unread message from Kofi/)).toBeNull();
        await waitFor(() => expect(kept()?.etag).toBe('W/"home-fresh"'));
    });
});

describe('a clear this tab is the first to hear of, inside its own next call: nothing it held is kept or sent (PR #1479 review, round 3)', () => {
    const idb = () => globalThis.indexedDB as unknown as MemoryIndexedDB;
    /** The web app pointed at community X (Settings → Sovereign Node Connection); the page's own node is P. */
    const X = 'https://x.example.org';
    const P = window.location.origin;
    const kept = (node: string) => idb().peek('beanpool-home', 'answers', `${node}|${ME.publicKey}`) as { answer?: HomeAnswer; etag?: string | null } | undefined;
    const keptText = (node: string) => JSON.stringify(kept(node)?.answer ?? null);
    /** Her Home at X: what the reviewer found written back after the delete there (her balance, Kofi's message). */
    const atX = () => answer({}, {
        needs: { items: [{ kind: 'message', count: 1, accent: false, label: 'Unread message from Kofi', target: { to: 'unread-messages' } }] },
        community: { name: 'Kept only at X', members: 12 },
    });
    const atP = () => answer({}, { community: { name: 'Read at P', members: 81 } });
    const settle = () => act(async () => { await new Promise(r => setTimeout(r, 30)); });
    /** The node's next read, held until `answerNode` is called: what a Home re-read afresh would get. */
    function holdNextRead() {
        let answerNode!: (r: HomeRead) => void;
        vi.mocked(api.getHome).mockReturnValueOnce(new Promise(r => { answerNode = r; }));
        return (r: HomeRead) => act(async () => { answerNode(r); });
    }
    function remove(card: string) {
        const el = screen.getByTestId(`home-card-${card}`);
        fireEvent.click(within(el).getByRole('button', { name: /^Card options for / }));
        fireEvent.click(within(el).getByTestId('home-menu-remove'));
    }

    beforeEach(() => {
        // As lib/api.ts reads it: the node Settings points the web app at, else the page's own.
        vi.mocked(api.getNodeApiUrl).mockImplementation(() => localStorage.getItem('bp_node_url') ?? '');
    });
    afterEach(() => {
        vi.mocked(api.getNodeApiUrl).mockImplementation(() => '');
    });

    /** Her Home at X, kept in this browser, in a tab that will hear nothing of the delete there. */
    async function onHomeAtX() {
        localStorage.setItem('bp_node_url', X);
        vi.mocked(api.getHome).mockResolvedValue(fresh(atX(), 'W/"home-x"'));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByText('Kept only at X');
        await waitFor(() => expect(kept(X)).toBeDefined());
        vi.mocked(api.saveHomePreferences).mockClear();
    }

    it('Force Clear in a tab this one never hears, then a Remove here: the answer from before the clear is not put back, and Home is read afresh', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, { community: { name: 'Read before the clear', members: 81 } }), 'W/"home-before"'));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByText('Read before the clear');
        await waitFor(() => expect(kept(P)).toBeDefined());
        vi.mocked(api.saveHomePreferences).mockClear();
        const callsBefore = vi.mocked(api.getHome).mock.calls.length;
        await act(async () => { await clearInAnotherTab({ heard: false }); });
        expect(kept(P)).toBeUndefined();
        // This tab heard nothing: it still draws what it read before.
        expect(screen.getByText('Read before the clear')).toBeInTheDocument();
        const afresh = holdNextRead();
        remove('pulse');
        await settle();
        // The Remove was the first to hear of it: the answer and the layout it was made on are gone, kept and sent nowhere.
        expect(kept(P)).toBeUndefined();
        expect(api.saveHomePreferences).not.toHaveBeenCalled();
        expect(screen.queryByText('Read before the clear')).toBeNull();
        // Read afresh, with no tag, and that answer is the one kept.
        expect(vi.mocked(api.getHome).mock.calls.length).toBe(callsBefore + 1);
        expect(vi.mocked(api.getHome).mock.calls.at(-1)![1]).toBeNull();
        await afresh(fresh(answer({}, { community: { name: 'Read afresh', members: 82 } }), 'W/"home-afresh"'));
        expect(await screen.findByText('Read afresh')).toBeInTheDocument();
        await waitFor(() => expect(kept(P)?.etag).toBe('W/"home-afresh"'));
        expect(keptText(P)).not.toContain('Read before the clear');
    });

    it('the delete at community X (the web app pointed there) in a tab this one never hears, then a Remove here: nothing of her Home at X is put back under X', async () => {
        await onHomeAtX();
        await act(async () => { await clearInAnotherTab({ heard: false, leaving: true }); });
        expect(kept(X)).toBeUndefined();
        const atPage = holdNextRead();
        remove('pulse');
        await settle();
        expect(kept(X)).toBeUndefined();
        // Nor is X's layout sent to her account at P, where the web app now talks.
        expect(api.saveHomePreferences).not.toHaveBeenCalled();
        expect(screen.queryByText(/Unread message from Kofi/)).toBeNull();
        // She is still this browser's, at P: Home is read there afresh and kept there.
        await atPage(fresh(atP(), 'W/"home-p"'));
        expect(await screen.findByText('Read at P')).toBeInTheDocument();
        await waitFor(() => expect(kept(P)?.etag).toBe('W/"home-p"'));
        await settle();
        expect(kept(X)).toBeUndefined();
    });

    it('the same delete, then a doorbell here: P\'s answer is kept under P, never under X\'s key', async () => {
        await onHomeAtX();
        await act(async () => { await clearInAnotherTab({ heard: false, leaving: true }); });
        vi.mocked(api.getHome).mockResolvedValue(fresh(atP(), 'W/"home-p"'));
        const callsBefore = vi.mocked(api.getHome).mock.calls.length;
        vi.useFakeTimers();
        hooks.sync.forEach(cb => cb());
        await vi.advanceTimersByTimeAsync(3_100);
        vi.useRealTimers();
        expect(await screen.findByText('Read at P')).toBeInTheDocument();
        await waitFor(() => expect(kept(P)?.etag).toBe('W/"home-p"'));
        await settle();
        expect(kept(X)).toBeUndefined();
        // One read, afresh (no tag), as the page landing again makes it.
        expect(vi.mocked(api.getHome).mock.calls.length).toBe(callsBefore + 1);
        expect(vi.mocked(api.getHome).mock.calls.at(-1)![1]).toBeNull();
    });

    it('the same delete, then a chip tap here: X\'s interests are neither kept as this browser\'s nor sent to her account at P', async () => {
        await onHomeAtX();
        localStorage.removeItem('bp_fav_categories');
        await act(async () => { await clearInAnotherTab({ heard: false, leaving: true }); });
        holdNextRead();
        fireEvent.click(within(screen.getByTestId('home-card-market')).getByRole('button', { name: /Tune/ }));
        fireEvent.click(await screen.findByTestId('home-interest-food'));
        await settle();
        expect(api.saveHomePreferences).not.toHaveBeenCalled();
        expect(localStorage.getItem('bp_fav_categories')).toBeNull();
        expect(Object.keys(localStorage).filter(k => k.includes(ME.publicKey))).toEqual([]);
    });
});

describe('the Tips card (scratch/home/TIPS-DESIGN-fable.md §1, §5, §6 item 5)', () => {
    const LOCAL = tipsFor({ profile: 'local', features: answer().features }, null);
    const record = () => JSON.parse(localStorage.getItem(tipsKey(ME.publicKey)) ?? 'null');
    const tipsCard = () => screen.getByTestId('home-card-tips');

    it('a new member lands on the first tip, after First steps; Next draws the next in place, says it, and keeps focus', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-tips');
        expect(within(card).getByRole('heading', { name: 'Tips · 1 of 15' })).toBeInTheDocument();
        expect(within(card).getByTestId('home-tip-text')).toHaveTextContent(LOCAL[0].text);
        // Shown on landing is kept, with the local day it was first shown.
        // Written just after the first draw: wait for it (a busy CI runner once read it before the write, #1696).
        await waitFor(() => expect(record()).toMatchObject({ v: 1, seen: [], current: LOCAL[0].id, dismissedAt: null }));
        const next = within(card).getByRole('button', { name: 'Next tip' });
        next.focus();
        fireEvent.click(next);
        expect(within(tipsCard()).getByRole('heading', { name: 'Tips · 2 of 15' })).toBeInTheDocument();
        expect(within(tipsCard()).getByTestId('home-tip-text')).toHaveTextContent(LOCAL[1].text);
        expect(screen.getByTestId('home-live')).toHaveTextContent(LOCAL[1].text);
        // The same element: focus stays on it.
        expect(within(tipsCard()).getByRole('button', { name: 'Next tip' })).toBe(next);
        expect(next).toHaveFocus();
        expect(record()).toMatchObject({ seen: [LOCAL[0].id], current: LOCAL[1].id });
    });

    it('a landing on a later day advances once; Home in front never moves it', async () => {
        localStorage.setItem(tipsKey(ME.publicKey), JSON.stringify({ v: 1, seen: [], current: LOCAL[0].id, currentShownOn: '2000-01-01', dismissedAt: null }));
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-tips');
        expect(within(card).getByRole('heading', { name: 'Tips · 2 of 15' })).toBeInTheDocument();
        await waitFor(() => expect(record()).toMatchObject({ seen: [LOCAL[0].id], current: LOCAL[1].id }));
        // A poll's read while Home is in front: the same tip.
        await act(async () => { hooks.sync.forEach(cb => cb()); });
        expect(within(tipsCard()).getByRole('heading', { name: 'Tips · 2 of 15' })).toBeInTheDocument();
    });

    it('Done on the last tip takes the card away, says so, moves focus on; Arrange then says All tips seen; Remove and Add a card again starts over', async () => {
        localStorage.setItem(tipsKey(ME.publicKey), JSON.stringify({ v: 1, seen: LOCAL.slice(0, -1).map(t => t.id), current: null, currentShownOn: null, dismissedAt: null }));
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-tips');
        expect(within(card).getByRole('heading', { name: 'Tips · 15 of 15' })).toBeInTheDocument();
        const done = within(card).getByRole('button', { name: 'Done with tips. The card goes.' });
        expect(done).toHaveTextContent('Done');
        fireEvent.click(done);
        expect(screen.queryByTestId('home-card-tips')).toBeNull();
        expect(screen.getByTestId('home-live')).toHaveTextContent(TIPS_DONE_WORDS);
        await waitFor(() => expect(screen.getByRole('button', { name: 'Card options for Coming up' })).toHaveFocus());
        openArrange();
        expect(screen.getByTestId('home-arrange-strip-note-tips')).toHaveTextContent('All tips seen');
        // Removed and added again, it starts over from the first tip.
        fireEvent.click(screen.getByTestId('home-arrange-remove-tips'));
        expect(screen.queryByTestId('home-card-tips')).toBeNull();
        fireEvent.click(screen.getByTestId('home-arrange-add'));
        fireEvent.click(screen.getByTestId('home-add-tips'));
        doneArrange();
        expect(within(await screen.findByTestId('home-card-tips')).getByRole('heading', { name: 'Tips · 1 of 15' })).toBeInTheDocument();
    });

    it("Don't show tips again: gone at once, the record and the layout say so, focus to the nearest card; a node that dropped the id keeps it gone", async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-tips');
        // The landing keeps its first tip in an effect after the draw. Wait for it, as the first test does: on a busy CI
        // runner the card was found before that effect ran, the click's dismiss was written first and the landing's
        // record (dismissedAt null) then overwrote it (15 Oct).
        await waitFor(() => expect(record()).toMatchObject({ current: LOCAL[0].id, dismissedAt: null }));
        fireEvent.click(within(card).getByRole('button', { name: "Don't show tips again. Add a card brings them back." }));
        expect(screen.queryByTestId('home-card-tips')).toBeNull();
        expect(record().dismissedAt).toEqual(expect.any(String));
        const saved = vi.mocked(api.saveHomePreferences).mock.calls.at(-1)![1]['home.layout'] as unknown as ReturnType<typeof v2>;
        expect(saved.cards.map(c => c.type)).not.toContain('tips');
        expect(screen.getByTestId('home-live')).toHaveTextContent(removedLine('Tips'));
        await waitFor(() => expect(screen.getByRole('button', { name: 'Card options for Coming up' })).toHaveFocus());
        cleanup();
        // A newer list from another device that still holds Tips (it never heard): the record still holds.
        resetHomeCacheForTest();
        vi.stubGlobal('indexedDB', memoryIndexedDB());
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ layout: { ...EVERY_CARD, updatedAt: new Date(Date.now() + 60_000).toISOString() } as never })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');
        expect(screen.queryByTestId('home-card-tips')).toBeNull();
    });

    it("the card's own Remove does what Don't show does; Add a card brings it back from the first tip", async () => {
        localStorage.setItem(tipsKey(ME.publicKey), JSON.stringify({ v: 1, seen: [LOCAL[0].id, LOCAL[1].id], current: LOCAL[2].id, currentShownOn: '2999-01-01', dismissedAt: null }));
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-tips');
        fireEvent.click(within(card).getByRole('button', { name: 'Card options for Tips · 3 of 15' }));
        fireEvent.click(within(card).getByTestId('home-menu-remove'));
        expect(screen.queryByTestId('home-card-tips')).toBeNull();
        expect(record().dismissedAt).toEqual(expect.any(String));
        fireEvent.click(screen.getByTestId('home-add-open'));
        fireEvent.click(screen.getByTestId('home-add-tips'));
        expect(within(await screen.findByTestId('home-card-tips')).getByRole('heading', { name: 'Tips · 1 of 15' })).toBeInTheDocument();
        expect(record()).toMatchObject({ seen: [], dismissedAt: null });
    });

    // PR #1694 review 6: the tip a restart draws is the record's, from that day, so the next day's landing moves on.
    it('Tips added again records tip 1 as shown today', async () => {
        localStorage.setItem(tipsKey(ME.publicKey), JSON.stringify({ v: 1, seen: [LOCAL[0].id], current: null, currentShownOn: null, dismissedAt: '2026-10-01T00:00:00.000Z' }));
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ layout: v2(['events', 'market', 'pulse', 'beans'], new Date().toISOString()) as never })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');
        expect(screen.queryByTestId('home-card-tips')).toBeNull();
        fireEvent.click(screen.getByTestId('home-add-open'));
        fireEvent.click(screen.getByTestId('home-add-tips'));
        expect(within(await screen.findByTestId('home-card-tips')).getByTestId('home-tip-text')).toHaveTextContent(LOCAL[0].text);
        expect(record()).toEqual({ v: 1, seen: [], current: LOCAL[0].id, currentShownOn: localDay(), dismissedAt: null });
    });

    // PR #1694 review 3: Reset to defaults shows Tips again, so it starts the tips over (as switching it on does).
    it("Reset to defaults after Don't show tips again draws the card again, from tip 1", async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-tips');
        fireEvent.click(within(card).getByRole('button', { name: 'Next tip' }));
        fireEvent.click(within(tipsCard()).getByRole('button', { name: "Don't show tips again. Add a card brings them back." }));
        expect(screen.queryByTestId('home-card-tips')).toBeNull();
        openArrange();
        expect(screen.queryByTestId('home-card-tips')).toBeNull();
        fireEvent.click(screen.getByTestId('home-arrange-reset'));
        // The newcomer's list holds Tips.
        expect(screen.getByTestId('home-card-tips')).toBeInTheDocument();
        doneArrange();
        expect(within(await screen.findByTestId('home-card-tips')).getByRole('heading', { name: 'Tips · 1 of 15' })).toBeInTheDocument();
        expect(record()).toEqual({ v: 1, seen: [], current: LOCAL[0].id, currentShownOn: localDay(), dismissedAt: null });
    });

    // DESIGN-home-default-fable.md §3: Reset needs no confirm box; it says what it did and offers Undo, which puts the list
    // back as it was (on the account too). Closing Arrange ends the offer.
    it('Reset to defaults says "Home is back to how it started." with Undo; Undo puts the list back as it was, on the account too', async () => {
        const mine = { v: 2, cards: [{ id: 'pulse', type: 'pulse' }, { id: 'market', type: 'market' }], dismissed: {}, updatedAt: '2026-10-01T00:00:00.000Z' };
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ layout: mine as never })));
        vi.mocked(api.saveHomePreferences).mockImplementation(async (_pk, prefs) => ({ success: true, 'home.layout': prefs['home.layout'] }) as never);
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-pulse');
        openArrange();
        fireEvent.click(screen.getByTestId('home-arrange-reset'));
        const said = await screen.findByTestId('home-reset-done');
        expect(said).toHaveTextContent('Home is back to how it started.');
        expect(said).toHaveAttribute('role', 'status');
        expect(screen.queryByTestId('home-arrange-reset')).toBeNull();
        const saved = () => vi.mocked(api.saveHomePreferences).mock.calls.map(c => (c[1] as Record<string, unknown>)['home.layout'] as { cards: { type: string }[]; updatedAt: string } | undefined).filter(Boolean);
        // The default list less Welcome, exactly: the Pulse in its own place after Coming up (DESIGN-pulse-home-fable.md §3.5).
        await waitFor(() => expect(saved().at(-1)!.cards.map(c => c.type)).toEqual(newcomerTypes()));
        const reset = saved().at(-1)!;
        expect(reset.cards.map(c => c.type)).toContain('market');
        fireEvent.click(within(said).getByRole('button', { name: 'Undo' }));
        await waitFor(() => expect(saved().at(-1)!.cards.map(c => c.type)).toEqual(['pulse', 'market']));
        // Stamped after the reset, so it wins on the account and here alike.
        expect(Date.parse(saved().at(-1)!.updatedAt)).toBeGreaterThan(Date.parse(reset.updatedAt));
        expect(screen.queryByTestId('home-reset-done')).toBeNull();
        expect(screen.getByTestId('home-arrange-reset')).toBeInTheDocument();
        // A second reset offers Undo again; Done closes Arrange and the offer with it.
        fireEvent.click(screen.getByTestId('home-arrange-reset'));
        expect(await screen.findByTestId('home-reset-done')).toBeInTheDocument();
        doneArrange();
        await waitFor(() => expect(screen.queryByTestId('home-reset-done')).toBeNull());
    });

    // The director's rule (review of #3114): Undo only until the member's next edit after the reset, so "Home is back to how
    // it started" is true whenever it is said, and an Undo never takes a later edit back with it.
    it('Reset\'s Undo goes with the next edit: a card moved after the reset ends the offer, and Reset offers it again', async () => {
        const mine = { v: 2, cards: [{ id: 'pulse', type: 'pulse' }, { id: 'market', type: 'market' }], dismissed: {}, updatedAt: '2026-10-01T00:00:00.000Z' };
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ layout: mine as never })));
        vi.mocked(api.saveHomePreferences).mockImplementation(async (_pk, prefs) => ({ success: true, 'home.layout': prefs['home.layout'] }) as never);
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-pulse');
        openArrange();
        fireEvent.click(screen.getByTestId('home-arrange-reset'));
        expect(await screen.findByTestId('home-reset-done')).toHaveTextContent('Home is back to how it started.');
        const saves = vi.mocked(api.saveHomePreferences).mock.calls.length;
        // An edit after the reset: Home is no longer how it started, so the line and its Undo go, and Reset is back.
        const down = await screen.findByTestId('home-arrange-down-market');
        expect(down).not.toBeDisabled();
        fireEvent.click(down);
        await waitFor(() => expect(vi.mocked(api.saveHomePreferences).mock.calls.length).toBeGreaterThan(saves));
        expect(screen.queryByTestId('home-reset-done')).toBeNull();
        expect(screen.queryByTestId('home-reset-undo')).toBeNull();
        expect(screen.getByTestId('home-arrange-reset')).toBeInTheDocument();
        // Reset again offers Undo again.
        fireEvent.click(screen.getByTestId('home-arrange-reset'));
        expect(await screen.findByTestId('home-reset-done')).toBeInTheDocument();
    });

    // PR #1694 review 4: the tip follows the reader's text size (a rem size, as every other line on Home), never fixed px.
    it("the tip's text is sized in rem, so it grows with the reader's text size", async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const text = within(await screen.findByTestId('home-card-tips')).getByTestId('home-tip-text');
        expect(text.className).not.toMatch(/text-\[\d+(\.\d+)?px\]/);
        expect(text.className).toMatch(/(^| )text-(\[0\.9375rem\]|base)( |$)/);
    });

    it('Read more opens the guide at the tip\'s page, labelled with the page title', async () => {
        localStorage.setItem(tipsKey(ME.publicKey), JSON.stringify({ v: 1, seen: LOCAL.slice(0, 4).map(t => t.id), current: null, currentShownOn: null, dismissedAt: null }));
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        const card = await screen.findByTestId('home-card-tips');
        expect(LOCAL[4].id).toBe('words');
        fireEvent.click(within(card).getByRole('button', { name: /^Read more in the guide: / }));
        expect(nav).toHaveBeenCalledWith('guide', 'your-12-words');
    });

    it('the worldwide community: 11 tips; a visitor gets none; a suspended member still does', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ profile: 'global', features: { beans: false, escrow: false, enterprises: false, invites: false, decisions: false, guestListingsOnly: false } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(within(await screen.findByTestId('home-card-tips')).getByRole('heading', { name: 'Tips · 1 of 11' })).toBeInTheDocument();
        cleanup();
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ profile: 'global', welcome: true, me: null, layout: null })));
        render(<HomePage identity={null} onNavigate={vi.fn()} visitor={{ joinCard: <div>Join</div>, beans: false }} />);
        await screen.findByText('Join');
        await waitFor(() => expect(api.getHome).toHaveBeenCalledTimes(2));
        expect(screen.queryByTestId('home-card-tips')).toBeNull();
        cleanup();
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ me: { ...answer().me!, standing: 'suspended' } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-card-tips')).toBeInTheDocument();
    });

    it('cards= never names tips: the address, and so its tag, is what it was', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-tips');
        // Move it, so the layout names it, and read again.
        expect(card).toBeInTheDocument();
        openArrange();
        fireEvent.click(screen.getByTestId('home-arrange-down-tips'));
        await act(async () => { window.dispatchEvent(new Event(NOTICES_SEEN_EVENT)); });
        await waitFor(() => expect(vi.mocked(api.getHome).mock.calls.length).toBeGreaterThan(1));
        for (const [q] of vi.mocked(api.getHome).mock.calls) expect((q as { cards?: string[] }).cards ?? []).not.toContain('tips');
    });
});

describe('Home tips: Reset keeps a member part-way through on their tip (PR #1694 confirmation 1)', () => {
    const LOCAL = tipsFor({ profile: 'local', features: answer().features }, null);
    it('Reset to defaults while Tips is on, part-way (tip 4): the same tip stays', async () => {
        localStorage.setItem(tipsKey(ME.publicKey), JSON.stringify({ v: 1, seen: LOCAL.slice(0, 3).map(t => t.id), current: LOCAL[3].id, currentShownOn: localDay(), dismissedAt: null }));
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-tips');
        const before = within(card).getByTestId('home-tip-text').textContent;
        openArrange();
        fireEvent.click(screen.getByTestId('home-arrange-reset'));
        doneArrange();
        const after = within(await screen.findByTestId('home-card-tips')).getByTestId('home-tip-text').textContent;
        expect(after).toBe(before);
    });
});

// ── Arrange (DESIGN-home-layout-fable.md §3.2, slice L2): one way to move a card, on the card ─────────────────────────

describe('Arrange', () => {
    const layout3 = () => vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ layout: v2(['market', 'events', 'pulse']) as never })));
    const land = async () => {
        layout3();
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-pulse');
    };
    const savedTypes = () => (vi.mocked(api.saveHomePreferences).mock.calls.at(-1)![1]['home.layout'] as unknown as ReturnType<typeof v2>).cards.map(c => c.type);
    const body = () => within(screen.getByTestId('home-card-market')).queryAllByTestId('home-market-item');

    it('Arrange › leaves every card as it is drawn (slice A1): the bodies stay, quiet and hidden, the "…" gives way to arrows, nothing folds; said on entering', async () => {
        await land();
        expect(body().length).toBeGreaterThan(0);
        const before = cardIds();
        // Every card's drawn body, as the very elements (A1 review, 4 Nov): a body that was a different element in Arrange
        // unmounted everything in it, and mounted it again at Done.
        const drawn = Array.from(document.querySelectorAll('section[data-testid^="home-card-"] *')).filter(el => !el.closest('[data-testid^="card-band-"]'));
        expect(drawn.length).toBeGreaterThan(10);
        const firstRow = body()[0];
        openArrange();
        // The same cards, the same bodies: the row is still there, in a body that is dimmed, hidden from a screen reader and inert.
        expect(body().length).toBeGreaterThan(0);
        expect(body()[0]).toBe(firstRow);
        expect(drawn.filter(el => !el.isConnected)).toEqual([]);
        expect(cardIds()).toEqual(before);
        const quiet = screen.getByTestId('card-body-market');
        expect(quiet).toHaveAttribute('aria-hidden', 'true');
        expect(quiet).toHaveAttribute('inert');
        expect(quiet.style.opacity).toBe('0.55');
        expect(quiet.style.pointerEvents).toBe('none');
        expect(quiet).toContainElement(body()[0]);
        expect(screen.queryByTestId('home-card-menu')).toBeNull();
        // Nothing is folded to "one line": no card says what it would say, and nothing in the grid is a fold.
        expect(document.querySelector('[data-testid^="home-arrange-line-"]')).toBeNull();
        expect(screen.getByTestId('home-live')).toHaveTextContent('Arrange Home. Hold a card to drag it, or use the arrows on each card.');
        // The web promises the drag it has (§2.9); the phone's own words (ARRANGE_WORDS.bar, .opened) stay arrows-only until it can.
        expect(screen.getByTestId('home-arrange-bar')).toHaveTextContent("Arrange Home: hold a card to drag it, or use the arrows. Done when you're happy.");
        expect(ARRANGE_WORDS.bar).toBe("Arrange Home: use the arrows. Done when you're happy.");
        expect(ARRANGE_WORDS.opened).toBe('Arrange Home. Use the arrows on each card.');
        // Done brings every body back to life.
        doneArrange();
        expect(screen.queryByTestId('card-body-market')).toBeNull();
        expect(body().length).toBeGreaterThan(0);
        expect(body()[0]).toBe(firstRow);
        // Nothing drawn on Home was unmounted and mounted again by Arrange or by Done.
        expect(drawn.filter(el => !el.isConnected)).toEqual([]);
        expect(cardIds()).toEqual(before);
    });

    it('a tap in a quiet body reaches nothing until Done: a pointer cannot land on the row, and Done gives it back', async () => {
        const onNavigate = vi.fn();
        layout3();
        render(<HomePage identity={ME} onNavigate={onNavigate} />);
        await screen.findByTestId('home-card-pulse');
        const user = userEvent.setup();
        openArrange();
        // pointer-events: none on the body (user-event refuses to click through it, as a browser would): no row, no link, no button.
        await expect(user.click(body()[0])).rejects.toThrow(/pointer-events/);
        await expect(user.click(within(screen.getByTestId('home-card-community')).getByTestId('home-arrange-open'))).rejects.toThrow(/pointer-events/);
        expect(onNavigate).not.toHaveBeenCalled();
        doneArrange();
        await user.click(body()[0]);
        expect(onNavigate).toHaveBeenCalledWith('marketplace', expect.anything());
    });

    it('every control has a name, and Tab meets them in the member\'s order: Done, then each card\'s arrows, then Add a card, then Reset; the quiet bodies hold none', async () => {
        await land();
        openArrange();
        const page = screen.getByTestId('home-page');
        // A body is inert (jsdom does not take its buttons out of the tab order itself, a browser does): leave out what is inside one.
        const names = Array.from(page.querySelectorAll<HTMLElement>('button:not([disabled])')).filter(b => !b.closest('[inert]')).map(b => b.getAttribute('aria-label') ?? b.textContent)
            .filter(name => name !== 'Dismiss' && !name?.includes('Get the phone app')); // The phone-app line, above Arrange and no part of it.
        // The one-time hint is not a card: it stays, after the first card, and its ✕ is Tab's next stop as it is on Home.
        expect(names).toEqual([
            'Done arranging Home', 'Move New in the Market down', 'Close this tip', 'Move Coming up up', 'Move Coming up down', 'Move The Pulse up',
            'Add a card to Home', 'Reset to defaults',
        ]);
    });

    it('↑ and ↓ move the card and save through the one write, focus stays on the arrow or goes to its twin at an end, and the place is said', async () => {
        await land();
        openArrange();
        const before = vi.mocked(api.saveHomePreferences).mock.calls.length;
        const down = screen.getByTestId('home-arrange-down-events');
        down.focus();
        fireEvent.click(down);
        await waitFor(() => expect(savedTypes()).toEqual(['market', 'pulse', 'events']));
        expect(vi.mocked(api.saveHomePreferences).mock.calls.length).toBe(before + 1);
        expect(screen.getByTestId('home-live')).toHaveTextContent('Coming up moved to 3 of 3');
        // Now last: its ↓ is off, so focus goes to its ↑.
        expect(screen.getByTestId('home-arrange-down-events')).toBeDisabled();
        expect(screen.getByTestId('home-arrange-up-events')).toHaveFocus();
        fireEvent.click(screen.getByTestId('home-arrange-up-events'));
        await waitFor(() => expect(savedTypes()).toEqual(['market', 'events', 'pulse']));
        expect(screen.getByTestId('home-arrange-up-events')).toHaveFocus();
        expect(cardIds()).toEqual(['market', 'events', 'pulse', 'community']);
    });

    it('the first card can\'t go up and the last can\'t go down', async () => {
        await land();
        openArrange();
        expect(screen.getByTestId('home-arrange-up-market')).toBeDisabled();
        expect(screen.getByTestId('home-arrange-down-pulse')).toBeDisabled();
    });

    it('Stays here on Needs you, the community card and a pinned Find: no arrows, and neither is in the saved order', async () => {
        const find = { point: null, communities: [], communityCount: 38, nearbyPosts: null, watches: null, knock: null, directoryFetchedAt: null } as unknown as HomeAnswer['cards']['find'];
        const needs = { items: [{ kind: 'unread', label: '1 unread message', accent: false, count: 1, target: { to: 'unread-messages' } }] } as unknown as HomeAnswer['cards']['needs'];
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ profile: 'global', me: { ...answer().me!, joinedAt: new Date().toISOString() }, layout: v2(['market', 'events']) as never }, { needs, find })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        openArrange();
        for (const id of ['needs', 'find', 'community']) {
            expect(screen.getByTestId(`home-arrange-stays-${id}`)).toHaveTextContent('Stays here');
            expect(screen.queryByTestId(`home-arrange-up-${id}`)).toBeNull();
        }
        expect(cardIds()).toEqual(['needs', 'find', 'market', 'events', 'community']);
    });

    it('a card with nothing to show is not in the grid but in the strip under it, with Remove: it goes, is said, is saved without it, and focus goes to + Add a card', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ layout: v2(['market', 'decide', 'pulse']) as never })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-pulse');
        expect(screen.queryByTestId('home-card-decide')).toBeNull();
        openArrange();
        // Not a band among the others: the cards a member sees are the cards they move.
        expect(screen.queryByTestId('home-card-decide')).toBeNull();
        expect(cardIds()).toEqual(['market', 'pulse', 'community']);
        const strip = screen.getByTestId('home-arrange-strip');
        expect(within(strip).getByRole('heading', { name: 'Nothing to show now' })).toBeInTheDocument();
        expect(within(strip).getByTestId('home-arrange-strip-row-decide')).toHaveTextContent('Decide');
        // A drawn card has no Remove here: it is one tap away in its "…" when Home is as usual.
        expect(screen.queryByTestId('home-arrange-remove-market')).toBeNull();
        fireEvent.click(screen.getByTestId('home-arrange-remove-decide'));
        await waitFor(() => expect(savedTypes()).toEqual(['market', 'pulse']));
        expect(screen.queryByTestId('home-card-decide')).toBeNull();
        expect(screen.getByTestId('home-live').textContent).toMatch(/removed\. Add a card brings it back\.$/);
        // The strip had one row: it is gone with it, and focus goes to the tile that stands where it was.
        expect(screen.queryByTestId('home-arrange-strip')).toBeNull();
        await waitFor(() => expect(screen.getByTestId('home-arrange-add')).toHaveFocus());
    });

    it('the strip lists exactly the cards on the list that Home does not draw, in the saved order; Remove from a row keeps focus in the strip; it is absent when every card is drawn', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ layout: v2(['decide', 'market', 'groups', 'events', 'joined']) as never })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-events');
        openArrange();
        // Decide, Your groups and Who joined have nothing to show: they stand in the strip, and the drawn cards are the moving ones.
        const rows = () => Array.from(screen.getByTestId('home-arrange-strip').querySelectorAll('li')).map(li => li.getAttribute('data-testid')!.replace('home-arrange-strip-row-', ''));
        expect(rows()).toEqual(['decide', 'groups', 'joined']);
        expect(cardIds()).toEqual(['market', 'events', 'community']);
        // Its rows have no arrows: a card you can't see is not moved.
        for (const id of rows()) {
            expect(screen.queryByTestId(`home-arrange-up-${id}`)).toBeNull();
            expect(screen.queryByTestId(`home-arrange-down-${id}`)).toBeNull();
        }
        // The arrows move among the cards Home draws: Market ↓ lands past Coming up, and the saved list keeps the strip's slots.
        fireEvent.click(screen.getByTestId('home-arrange-down-market'));
        await waitFor(() => expect(savedTypes()).toEqual(['decide', 'events', 'groups', 'market', 'joined']));
        expect(screen.getByTestId('home-live')).toHaveTextContent('New in the Market moved to 2 of 2');
        // Remove the middle row: focus goes to the next row's Remove; the last row's goes to the one before it.
        fireEvent.click(screen.getByTestId('home-arrange-remove-groups'));
        await waitFor(() => expect(rows()).toEqual(['decide', 'joined']));
        await waitFor(() => expect(screen.getByTestId('home-arrange-remove-joined')).toHaveFocus());
        fireEvent.click(screen.getByTestId('home-arrange-remove-joined'));
        await waitFor(() => expect(rows()).toEqual(['decide']));
        await waitFor(() => expect(screen.getByTestId('home-arrange-remove-decide')).toHaveFocus());
        // Every card on the list is drawn now: no strip.
        fireEvent.click(screen.getByTestId('home-arrange-remove-decide'));
        await waitFor(() => expect(screen.queryByTestId('home-arrange-strip')).toBeNull());
        expect(savedTypes()).toEqual(['events', 'market']);
        doneArrange();
        expect(screen.queryByTestId('home-arrange-strip')).toBeNull();
    });

    it('Settings… is offered in the strip where the type has settings (and Remove everywhere); it opens that card\'s settings over Arrange', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ layout: v2(['market', 'decide']) as never })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        openArrange();
        const row = screen.getByTestId('home-arrange-strip-row-decide');
        expect(within(row).getByRole('button', { name: 'Settings for Decide' })).toHaveTextContent('Settings…');
        expect(within(row).getByRole('button', { name: 'Remove Decide from Home' })).toHaveTextContent('Remove');
        fireEvent.click(screen.getByTestId('home-arrange-settings-decide'));
        expect(await screen.findByRole('dialog')).toBeInTheDocument();
        expect(screen.getByTestId('home-arrange-bar')).toBeInTheDocument();
    });

    it('+ Add a card opens the picker over Arrange; the new card is drawn first, focus on its arrow; Escape in the picker closes only the picker', async () => {
        await land();
        openArrange();
        fireEvent.click(screen.getByTestId('home-arrange-add'));
        fireEvent.keyDown(document, { key: 'Escape' });
        await pause();
        expect(screen.queryByTestId('home-add-pulse')).toBeNull();
        expect(screen.getByTestId('home-arrange-bar')).toBeInTheDocument();
        fireEvent.click(screen.getByTestId('home-arrange-add'));
        fireEvent.click(screen.getByTestId('home-add-beans'));
        await waitFor(() => expect(savedTypes()).toEqual(['beans', 'market', 'events', 'pulse']));
        expect(screen.getByTestId('home-arrange-bar')).toBeInTheDocument();
        expect(cardIds()).toEqual(['beans', 'market', 'events', 'pulse', 'community']);
        await waitFor(() => expect(screen.getByTestId('home-arrange-down-beans')).toHaveFocus());
    });

    it('Reset to defaults gives the newcomer\'s list, and Arrange stands', async () => {
        await land();
        openArrange();
        fireEvent.click(screen.getByTestId('home-arrange-reset'));
        await waitFor(() => expect(savedTypes()).toEqual(newcomerTypes()));
        expect(screen.getByTestId('home-arrange-bar')).toBeInTheDocument();
    });

    it('Done brings the taps back, saves nothing more, and gives focus back to Arrange ›', async () => {
        await land();
        const open = screen.getByTestId('home-arrange-open');
        open.focus();
        openArrange();
        expect(screen.getByTestId('home-arrange-done')).toHaveFocus();
        const saves = vi.mocked(api.saveHomePreferences).mock.calls.length;
        doneArrange();
        expect(screen.queryByTestId('home-arrange-bar')).toBeNull();
        expect(body().length).toBeGreaterThan(0);
        expect(vi.mocked(api.saveHomePreferences).mock.calls.length).toBe(saves);
        await waitFor(() => expect(screen.getByTestId('home-arrange-open')).toHaveFocus());
    });

    it('"…" → Arrange starts on that card\'s arrow; Escape ends it, back on that card\'s "…"', async () => {
        await land();
        const events = screen.getByTestId('home-card-events');
        fireEvent.click(within(events).getByTestId('home-card-menu'));
        fireEvent.click(within(events).getByTestId('home-menu-arrange'));
        await waitFor(() => expect(screen.getByTestId('home-arrange-up-events')).toHaveFocus());
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.queryByTestId('home-arrange-bar')).toBeNull();
        await waitFor(() => expect(within(screen.getByTestId('home-card-events')).getByTestId('home-card-menu')).toHaveFocus());
    });

    it('holding a band for half a second enters; a short press, a slide or a press on its "…" doesn\'t', async () => {
        await land();
        vi.useFakeTimers();
        const band = screen.getByTestId('card-band-events');
        const inArrange = () => !!screen.queryByTestId('home-arrange-bar');
        fireEvent.pointerDown(band, { button: 0, clientX: 10, clientY: 10 });
        act(() => { vi.advanceTimersByTime(HOLD_MS - 1); });
        fireEvent.pointerUp(band);
        act(() => { vi.advanceTimersByTime(HOLD_MS); });
        expect(inArrange()).toBe(false);
        fireEvent.pointerDown(band, { button: 0, clientX: 10, clientY: 10 });
        fireEvent.pointerMove(band, { clientX: 10, clientY: 40 });
        act(() => { vi.advanceTimersByTime(HOLD_MS); });
        expect(inArrange()).toBe(false);
        fireEvent.pointerDown(within(band).getByTestId('home-card-menu'), { button: 0, clientX: 10, clientY: 10 });
        act(() => { vi.advanceTimersByTime(HOLD_MS); });
        expect(inArrange()).toBe(false);
        fireEvent.pointerDown(band, { button: 0, clientX: 10, clientY: 10 });
        act(() => { vi.advanceTimersByTime(HOLD_MS); });
        expect(inArrange()).toBe(true);
    });

    it('a visitor has no Arrange: no link, no "…", and a band held does nothing', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ profile: 'global', welcome: true, me: null, layout: null })));
        render(<HomePage identity={null} onNavigate={vi.fn()} visitor={{ joinCard: <div>Join</div>, beans: false }} />);
        await screen.findByText('Join');
        const band = await screen.findByTestId('card-band-community');
        expect(screen.queryByTestId('home-arrange-open')).toBeNull();
        vi.useFakeTimers();
        fireEvent.pointerDown(band, { button: 0, clientX: 10, clientY: 10 });
        act(() => { vi.advanceTimersByTime(HOLD_MS); });
        expect(screen.queryByTestId('home-arrange-bar')).toBeNull();
    });

    it('the order is what comes back: a reload draws the moved order from the saved list, in the same shape, with nothing new in it', async () => {
        await land();
        openArrange();
        fireEvent.click(screen.getByTestId('home-arrange-down-market'));
        await waitFor(() => expect(savedTypes()).toEqual(['events', 'market', 'pulse']));
        doneArrange();
        const saved = vi.mocked(api.saveHomePreferences).mock.calls.at(-1)![1]['home.layout'] as unknown as Record<string, unknown>;
        expect(Object.keys(saved).sort()).toEqual(['cards', 'dismissed', 'updatedAt', 'v']);
        expect(Object.keys((saved.cards as Record<string, unknown>[])[0]).sort()).toEqual(['id', 'type']);
        cleanup();
        // A new browser: nothing kept here, the account's list alone.
        resetHomeCacheForTest();
        vi.stubGlobal('indexedDB', memoryIndexedDB());
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ layout: saved as never })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-pulse');
        expect(cardIds()).toEqual(['events', 'market', 'pulse', 'community']);
    });

    it('what a key brings into view stops clear of the bar and the tab bar, and <main>, which every page shares, gets its scroll back at Done and on leaving Home', async () => {
        layout3();
        const main = document.createElement('main');
        main.style.paddingBottom = '60px';
        document.body.appendChild(main);
        const { unmount } = render(<HomePage identity={ME} onNavigate={vi.fn()} />, { container: main });
        await screen.findByTestId('home-card-pulse');
        expect(main.style.scrollPaddingTop).toBe('');
        openArrange();
        // jsdom measures the bar at 0 px, so this is the room left under it; the real height is home-check's `arrangeAcross`.
        expect(main.style.scrollPaddingTop).toBe('8px');
        expect(main.style.scrollPaddingBottom).toBe('60px');
        doneArrange();
        expect(main.style.scrollPaddingTop).toBe('');
        expect(main.style.scrollPaddingBottom).toBe('');
        openArrange();
        expect(main.style.scrollPaddingTop).toBe('8px');
        unmount();
        expect(main.style.scrollPaddingTop).toBe('');
        expect(main.style.scrollPaddingBottom).toBe('');
        main.remove();
    });

    it('in the pseudo-locale, every line and label of Arrange goes through the words layer', async () => {
        await showIn('xx');
        await land();
        openArrange();
        expect(screen.getByTestId('home-arrange-bar')).toHaveTextContent(xx(ARRANGE_WORDS.barDrag));
        expect(screen.getByTestId('home-arrange-done')).toHaveAccessibleName(xx(ARRANGE_WORDS.done));
        expect(screen.getByTestId('home-arrange-stays-community')).toHaveTextContent(xx(ARRANGE_WORDS.stays));
        expect(bypassing(screen.getByTestId('home-arrange-bar'))).toEqual([]);
        expect(bypassing(screen.getByTestId('home-arrange-tile'))).toEqual([]);
        expect(screen.getByTestId('home-live')).toHaveTextContent(xx(ARRANGE_WORDS.openedDrag));
        backToEnglish();
    });

    it('in the pseudo-locale, the strip goes through the words layer too: its heading, its rows and their labels', async () => {
        await showIn('xx');
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ layout: v2(['market', 'decide', 'pulse']) as never })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-pulse');
        openArrange();
        const strip = screen.getByTestId('home-arrange-strip');
        expect(strip).toHaveTextContent(xx('Nothing to show now'));
        expect(within(strip).getByTestId('home-arrange-remove-decide')).toHaveTextContent(xx('Remove'));
        expect(within(strip).getByTestId('home-arrange-settings-decide')).toHaveTextContent(xx('Settings…'));
        expect(bypassing(strip)).toEqual([]);
        backToEnglish();
    });
});

// ── The card frame (CARD-FRAME §1–§2, slice F3): the phone's rules on the web ─────────────────────────────────────────

const AT = '2026-10-01T00:00:00.000Z';
const v2 = (types: string[], at: string | null = AT, extra: Array<{ id: string; type: string; settings?: unknown }> = []) =>
    ({ v: 2, cards: [...types.map(t => ({ id: t, type: t })), ...extra], dismissed: {}, updatedAt: at });

/** A node from after the frame: it keeps the newer version-2 list and answers it, building only the cards asked for. */
function nodeV2(full: HomeAnswer, start: ReturnType<typeof v2> | null) {
    let account: ReturnType<typeof v2> | null = start;
    vi.mocked(api.saveHomePreferences).mockImplementation(async (_pk, prefs) => {
        const l = prefs['home.layout'] as unknown as ReturnType<typeof v2> | undefined;
        if (l && (!account || Date.parse(l.updatedAt!) >= Date.parse(account.updatedAt!))) account = l;
        return { success: true, ...(l ? { 'home.layout': account } : {}) } as never;
    });
    vi.mocked(api.getHome).mockImplementation(async (params = {}) => {
        const asked = params.cards ? [...params.cards] : Object.keys(full.cards);
        const cards = Object.fromEntries(Object.entries(full.cards).filter(([id]) => asked.includes(id)));
        return fresh({ ...full, layout: account, cards });
    });
    return { account: () => account };
}
/**
 * A node that keeps what a real one keeps (review of #1701): the newer version-2 list, or any row it starts with (an
 * empty version-1 one), answered raw; it builds the cards asked for, or with no `cards=` every card it has. Its log is
 * the requests in order.
 */
function nodeKeeping(full: HomeAnswer, start: unknown) {
    let account: unknown = start;
    const log: string[] = [];
    const at = (x: unknown) => (x && typeof x === 'object' && typeof (x as { updatedAt?: unknown }).updatedAt === 'string' ? Date.parse((x as { updatedAt: string }).updatedAt) : -Infinity);
    vi.mocked(api.saveHomePreferences).mockImplementation(async (_pk, prefs) => {
        const l = prefs['home.layout'] as unknown as ReturnType<typeof v2> | undefined;
        log.push('POST');
        if (l && at(l) >= at(account)) account = l;
        return { success: true, 'home.layout': account } as never;
    });
    vi.mocked(api.getHome).mockImplementation(async (params = {}) => {
        log.push(params.cards ? `GET ${params.cards.join(',')}` : 'GET');
        const asked = params.cards ? [...params.cards] : Object.keys(full.cards);
        return fresh({ ...full, layout: account as never, cards: Object.fromEntries(Object.entries(full.cards).filter(([id]) => asked.includes(id))) });
    });
    return { log, account: () => account as ReturnType<typeof v2> };
}
const pause = async (ms = 50) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };
/** An empty version-1 row: "Your way back in" put away on the web app before the frame, or its Reset. */
const EMPTY_V1 = { v: 1, order: [], hidden: [], dismissed: { safety: '2026-09-01T00:00:00.000Z' }, updatedAt: '2026-09-01T00:00:00.000Z' };
/** The starter set (the newcomer's list before Getting started): what Reset gives and a member past the tour with no saved Home sees. */
const newcomerTypes = () => starterCards().map(c => c.type);
const savedLayouts = () => vi.mocked(api.saveHomePreferences).mock.calls.map(c => c[1]['home.layout'] as unknown as ReturnType<typeof v2>).filter(Boolean);
const lastCall = (m: { mock: { invocationCallOrder: number[] } }) => m.mock.invocationCallOrder.at(-1) ?? 0;

describe('the card frame (F3)', () => {
    it('a newcomer with no layout gets the default list: Your Beans in it, and the Pulse right after Coming up', async () => {
        nodeV2(answer(), null);
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        // DESIGN-home-default-fable.md §2.2: Your Beans is in the sixteen; the Pulse came back after Coming up
        // (DESIGN-pulse-home-fable.md §3.5, P0), so a new member finds it on the screen the app opens on.
        expect(cardIds()).toContain('beans');
        expect(cardIds().indexOf('pulse')).toBe(cardIds().indexOf('events') + 1);
        expect(cardIds().at(-1)).toBe('community');
        expect(api.saveHomePreferences).not.toHaveBeenCalled();
    });

    it('Add a card: a card on the list that draws nothing now says so under "On Home" (W1 of the 23 Dec 2026 sweep); one drawn says nothing more', async () => {
        // New in the Market drawn; Your groups and Sun and moon on the list with nothing to show (no groups card, no place).
        nodeV2(answer(), v2(['market', 'groups', 'sky']));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        expect(screen.queryByTestId('home-card-groups')).toBeNull();
        expect(screen.queryByTestId('home-card-sky')).toBeNull();
        fireEvent.click(screen.getByTestId('home-add-open'));
        expect(screen.getByTestId('home-add-on-groups')).toHaveTextContent('On Home');
        expect(screen.getByTestId('home-add-row-groups')).toHaveTextContent('Nothing to show now');
        expect(screen.getByTestId('home-add-row-sky')).toHaveTextContent('Nothing to show now: no place is known.');
        expect(screen.getByTestId('home-add-row-market')).not.toHaveTextContent('Nothing to show now');
    });

    it('Add a card: the picker lists this node\'s types with On Home; the card goes first, is said, saved, then Home is read again', async () => {
        nodeV2(answer(), v2(['market', 'events']));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        fireEvent.click(screen.getByTestId('home-add-open'));
        expect(screen.getByTestId('home-add-on-market')).toHaveTextContent('On Home');
        const reads = vi.mocked(api.getHome).mock.calls.length;
        fireEvent.click(screen.getByTestId('home-add-beans'));
        await waitFor(() => expect(cardIds()).toContain('beans'));
        expect(cardIds().indexOf('beans')).toBeLessThan(cardIds().indexOf('market'));
        expect(screen.getByTestId('home-live').textContent).toMatch(/added to Home$/);
        expect(savedLayouts().at(-1)!.cards[0].type).toBe('beans');
        // POST, then GET with the new card asked.
        await waitFor(() => expect(vi.mocked(api.getHome).mock.calls.length).toBeGreaterThan(reads));
        expect(lastCall(vi.mocked(api.getHome))).toBeGreaterThan(lastCall(vi.mocked(api.saveHomePreferences)));
        expect(vi.mocked(api.getHome).mock.calls.at(-1)![0]!.cards).toContain('beans');
        expect(document.activeElement).toBe(within(screen.getByTestId('home-card-beans')).getByTestId('home-card-menu'));
    });

    it('Remove: the card goes, is said by name, the list is saved without it; a move swaps it in the saved list', async () => {
        nodeV2(answer(), v2(['market', 'events', 'pulse']));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-pulse');
        openArrange();
        fireEvent.click(screen.getByTestId('home-arrange-down-market'));
        await waitFor(() => expect(savedLayouts().at(-1)!.cards.map(c => c.type)).toEqual(['events', 'market', 'pulse']));
        doneArrange();
        fireEvent.click(within(screen.getByTestId('home-card-pulse')).getByTestId('home-card-menu'));
        fireEvent.click(screen.getByTestId('home-menu-remove'));
        await waitFor(() => expect(cardIds()).not.toContain('pulse'));
        expect(screen.getByTestId('home-live').textContent).toMatch(/removed\. Add a card brings it back\.$/);
        await waitFor(() => expect(savedLayouts().at(-1)!.cards.map(c => c.type)).toEqual(['events', 'market']));
    });

    it('a layout the node refuses (400): the account\'s list stands, nothing is sent again by itself, and Arrange says nothing of an update', async () => {
        nodeV2(answer(), v2(['market', 'events', 'pulse']));
        vi.mocked(api.saveHomePreferences).mockImplementation(async () => { throw Object.assign(new Error('bad layout'), { status: 400 }); });
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-pulse');
        fireEvent.click(within(screen.getByTestId('home-card-pulse')).getByTestId('home-card-menu'));
        fireEvent.click(screen.getByTestId('home-menu-remove'));
        await waitFor(() => expect(api.saveHomePreferences).toHaveBeenCalledTimes(1));
        // The account's own list comes back: the card the node would not let go of is drawn again.
        await waitFor(() => expect(cardIds()).toContain('pulse'));
        openArrange();
        expect(screen.queryByTestId('home-arrange-not-on-account')).toBeNull();
        doneArrange();
        await act(async () => { window.dispatchEvent(new Event(NOTICES_SEEN_EVENT)); });
        await pause(100);
        expect(api.saveHomePreferences).toHaveBeenCalledTimes(1);
    });

    it('a card type this app does not know is kept byte for byte through every save, and never drawn or asked', async () => {
        const future = { id: 'fut1', type: 'future-card', settings: { a: [1, { b: 'é' }] } };
        nodeV2(answer(), v2(['market', 'events', 'pulse'], AT, [future]));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-pulse');
        expect(cardIds()).not.toContain('fut1');
        fireEvent.click(within(screen.getByTestId('home-card-pulse')).getByTestId('home-card-menu'));
        fireEvent.click(screen.getByTestId('home-menu-remove'));
        await waitFor(() => expect(savedLayouts()).toHaveLength(1));
        expect(JSON.stringify(savedLayouts()[0].cards.find(c => c.id === 'fut1'))).toBe(JSON.stringify(future));
        for (const c of vi.mocked(api.getHome).mock.calls) expect(c[0]?.cards ?? []).not.toContain('fut1');
    });

    // It said so once to a member here before the frame who never edited. Since D0 their Home starts with the whole
    // default list, longer than before, so it is said to nobody (DESIGN-home-default-fable.md §2.8; review of #3110).
    it('a member here before the frame who never edited sees no "fewer cards" line: their Home is longer now', async () => {
        nodeV2(answer(), null);
        const first = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        await pause();
        expect(screen.queryByTestId('home-fewer')).toBeNull();
        expect(document.body.textContent).not.toContain('Home now starts with fewer cards');
        first.unmount();
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        expect(screen.queryByTestId('home-fewer')).toBeNull();
    });

    it('on the global node, cards= never asks for Beans or deals once the answer says it is global', async () => {
        const g = answer({ profile: 'global', features: { beans: false, escrow: false, enterprises: false, invites: false, decisions: false, guestListingsOnly: false } as never });
        nodeV2(g, v2(['beans', 'deals', 'market']));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        await act(async () => { window.dispatchEvent(new Event(NOTICES_SEEN_EVENT)); });
        await waitFor(() => expect(vi.mocked(api.getHome).mock.calls.length).toBeGreaterThan(1));
        const asked = vi.mocked(api.getHome).mock.calls.at(-1)![0]!.cards!;
        expect(asked).not.toContain('beans');
        expect(asked).not.toContain('deals');
        expect(cardIds()).not.toContain('beans');
    });
});

describe('edits made one after another: every one stands once the first is saved (review of #1701, finding 1)', () => {
    const posts = (log: string[]) => log.filter(l => l === 'POST').length;

    it('R1b: Remove Coming up, then add a saved search: the search and its words stay', async () => {
        const node = nodeKeeping(answer(), EMPTY_V1);
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-events');
        fireEvent.click(within(screen.getByTestId('home-card-events')).getByTestId('home-card-menu'));
        fireEvent.click(screen.getByTestId('home-menu-remove'));
        await waitFor(() => expect(posts(node.log)).toBe(1));
        await pause();
        fireEvent.click(screen.getByTestId('home-add-open'));
        fireEvent.click(screen.getByTestId('home-add-search'));
        fireEvent.change(screen.getByTestId('home-settings-q'), { target: { value: 'eggs' } });
        fireEvent.click(screen.getByTestId('home-settings-submit'));
        await pause(100);
        expect(posts(node.log)).toBe(2);
        expect(cardIds().some(id => id.startsWith('search-'))).toBe(true);
        expect((node.account().cards.find(c => c.type === 'search') as { settings?: unknown } | undefined)?.settings).toMatchObject({ q: 'eggs' });
    });

});

describe('a read that overtakes a save\'s answer: the newer edit stands and is sent (review of #1701 confirmation, finding 2)', () => {
    const ids = (l: unknown) => ((l as { cards?: Array<{ id: string }> } | null)?.cards ?? []).map(c => c.id);
    /**
     * nodeKeeping, but a save is applied at once and, with `hold`, answered only when the test calls answerSaves(): never on
     * a timer, so which comes first is the test's choice and not how fast this machine runs (a 400 ms answer lost the race
     * to the test's own waits under load). As home-preferences.ts, a date ahead of the node's clock is held to its now;
     * `behindMs`: the node's clock is that far behind this browser's.
     */
    function nodeSlowSave(full: HomeAnswer, start: unknown, hold: boolean, behindMs = 0) {
        let account: unknown = start;
        const log: string[] = [];
        const out: Array<() => void> = [];
        const at = (x: unknown) => (x && typeof x === 'object' && typeof (x as { updatedAt?: unknown }).updatedAt === 'string' ? Date.parse((x as { updatedAt: string }).updatedAt) : -Infinity);
        vi.mocked(api.saveHomePreferences).mockImplementation(async (_pk, prefs) => {
            const sent = prefs['home.layout'] as unknown;
            log.push(`POST ${ids(sent).join(',')}`);
            const nodeNow = Date.now() - behindMs;
            const l = sent && at(sent) > nodeNow ? { ...(sent as object), updatedAt: new Date(nodeNow).toISOString() } : sent;
            if (l && at(l) >= at(account)) account = l;
            if (hold) await new Promise<void>(r => { out.push(r); });
            else await new Promise(r => setTimeout(r, 0));
            log.push('answered');
            return { success: true, 'home.layout': account } as never;
        });
        vi.mocked(api.getHome).mockImplementation(async (params = {}) => {
            log.push(params.cards ? 'GET cards=' : 'GET');
            const asked = params.cards ? [...params.cards] : Object.keys(full.cards);
            return fresh({ ...full, layout: account as never, cards: Object.fromEntries(Object.entries(full.cards).filter(([id]) => asked.includes(id))) });
        });
        // Every save still out answers now, oldest first; one sent after this is held again.
        const answerSaves = () => act(async () => { for (const r of out.splice(0)) r(); });
        return { log, account: () => account, answerSaves };
    }
    const add = (t: string) => {
        fireEvent.click(screen.getByTestId('home-add-open'));
        fireEvent.click(screen.getByTestId(`home-add-${t}`));
    };
    const posts = (log: string[]) => log.filter(l => l.startsWith('POST ')).length;
    const reads = (log: string[]) => log.filter(l => l.startsWith('GET')).length;
    /** The read an edit made has answered and been drawn: it was asked after `before` reads, and the page has taken it in. */
    const readAnswered = async (log: string[], before: number) => {
        await waitFor(() => expect(reads(log)).toBeGreaterThan(before));
        await pause(20);
    };

    it('S2: the member\'s own list, the node\'s clock 5 s behind this browser\'s: one Add is sent once, and the reads after it send nothing (review of #1715, note 1)', async () => {
        const node = nodeSlowSave(answer(), v2(['events', 'market', 'pulse'], AT), false, 5_000);
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-events');
        add('beans');
        await pause(200);
        expect(posts(node.log)).toBe(1);
        for (let i = 0; i < 4; i++) {
            await act(async () => { window.dispatchEvent(new Event(NOTICES_SEEN_EVENT)); });
            await pause(300);
        }
        expect(node.log.filter(l => l.startsWith('GET')).length).toBeGreaterThanOrEqual(5);
        expect(posts(node.log)).toBe(1);
        expect(cardIds()).toEqual(expect.arrayContaining(['events', 'market', 'pulse', 'beans']));
        expect(ids(node.account())).toEqual(expect.arrayContaining(['events', 'market', 'pulse', 'beans']));
    });

});

describe('what a never-edited member asks (review of #1701, finding 6)', () => {
    it('R3: no row and no copy: the first read has no cards=, every read after it asks the newcomer\'s cards', async () => {
        const node = nodeKeeping(answer(), null);
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        await pause();
        await act(async () => { window.dispatchEvent(new Event(NOTICES_SEEN_EVENT)); });
        await act(async () => { window.dispatchEvent(new Event(NOTICES_SEEN_EVENT)); });
        await pause();
        expect(node.log[0]).toBe('GET');
        const later = node.log.slice(1).filter(l => l.startsWith('GET'));
        expect(later.length).toBeGreaterThanOrEqual(1);
        for (const l of later) {
            const asked = l.slice(4).split(',');
            // The default list's cards (DESIGN-home-default-fable.md §2.2), Your Beans and The Pulse among them (DESIGN-pulse-home-fable.md §3.5).
            expect(asked).toEqual(expect.arrayContaining(['needs', 'market', 'events', 'pulse', 'beans', 'community']));
        }
        expect(node.log).not.toContain('POST');
    });

});

// ── A chosen chat (DESIGN-home-chosen-chat-fable.md §2, slice C3): the same bodies as the phone's card ───────────────────
describe('a chosen chat shows its last lines, opened in the browser (slice C3)', () => {
    const person = () => {
        const seed = ed25519.utils.randomSecretKey();
        return { publicKey: bytesToHex(ed25519.getPublicKey(seed)), privateKey: bytesToHex(seed) };
    };
    const ana = person();
    const ben = person();
    const ANA = { ...ana, callsign: 'Ana', createdAt: AT } as BeanPoolIdentity;
    const DM = 'conv-ana-ben';
    const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
    const dmLine = (by: typeof ana, text: string, min: number, type = 'text') => {
        const id = newDmMessageId();
        const s = sealDmLine(text, { myEdPrivHex: by.privateKey, peerEdPubHex: (by === ana ? ben : ana).publicKey, conversationId: DM }, { senderPubHex: by.publicKey, messageId: id });
        return { id, author: by.publicKey, who: by === ana ? 'Ana' : 'Ben', at: ago(min), type, systemType: null, sealed: { ciphertext: s.ciphertext, nonce: s.nonce, metadata: null } };
    };
    const pinned = (kind: string, conversationId: string, name: string) => ({ id: 'chat-k2m4', type: 'chat', settings: { conversationId, kind, name } });
    const withChat = (body: unknown) => answer({}, { ...answer().cards, 'chat-k2m4': body } as never);

    it('a DM: its name, "2 new", its last three lines oldest first, mine as "You", a photo as 📷 Photo; a tap opens the chat', async () => {
        const onNavigate = vi.fn();
        nodeKeeping(withChat({ kind: 'dm', name: 'Ben', unread: 2, muted: true, peer: ben.publicKey, lines: [
            dmLine(ben, 'Who has a ladder I could borrow?', 120), dmLine(ana, "Mine's at the shed, come by", 60), dmLine(ben, '', 40, 'image'),
        ] }), v2(['market'], AT, [pinned('dm', DM, 'Ben')]));
        render(<HomePage identity={ANA} onNavigate={onNavigate} />);
        const card = await screen.findByTestId('home-card-chat-k2m4');
        await waitFor(() => expect(within(card).getAllByTestId('home-chat-line')).toHaveLength(3));
        // The caption is the type's, never the chat's name.
        expect(within(card).getByRole('heading', { name: 'A chat' })).toBeInTheDocument();
        expect(within(card).getByTestId('home-chat-name')).toHaveTextContent('Ben 🔕');
        expect(within(card).getByTestId('home-chat-unread')).toHaveTextContent('2 new');
        const lines = within(card).getAllByTestId('home-chat-line').map(l => l.textContent);
        expect(lines[0]).toMatch(/^Ben, .+: Who has a ladder I could borrow\?$/);
        expect(lines[1]).toMatch(/^You, .+: Mine's at the shed, come by$/);
        expect(lines[2]).toMatch(/^Ben, .+: 📷 Photo$/);
        expect(within(card).getByTestId('home-chat-open')).toHaveAccessibleName(/^Ben\. 2 new\. Ben, .+: Who has a ladder.+, muted$/);
        fireEvent.click(within(card).getByTestId('home-chat-open'));
        expect(onNavigate).toHaveBeenCalledWith('messages', DM);
    });

    it('the words it opened are never in the Home cache: only the bytes the node sent', async () => {
        nodeKeeping(withChat({ kind: 'dm', name: 'Ben', unread: 0, muted: false, peer: ben.publicKey, lines: [dmLine(ben, 'the gate code is 4471', 5)] }),
            v2(['market'], AT, [pinned('dm', DM, 'Ben')]));
        render(<HomePage identity={ANA} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-chat-k2m4');
        await waitFor(() => expect(within(card).getByTestId('home-chat-line')).toHaveTextContent('the gate code is 4471'));
        expect(within(card).queryByTestId('home-chat-unread')).toBeNull();
        // The answer is kept as the node sent it (its sealed bytes, Marty's answer 4), never with the words opened from it.
        let kept: unknown = null;
        await waitFor(async () => { kept = await readCachedHome(homeCacheKey(ANA.publicKey)); expect(kept).not.toBeNull(); });
        const text = JSON.stringify(kept);
        expect(text).toContain('chat-k2m4');
        expect(text).not.toContain('the gate code is 4471');
    });

    it('a locked group with no key open on this page: "🔒 Message · open to read", nothing read; the node\'s own line as its words', async () => {
        const G = '7a1d2c3b-4a59-4e68-9d7c-8b9a0f1e2d3c';
        nodeKeeping(withChat({ kind: 'group', name: 'Garden crew', unread: 0, muted: false, lines: [
            { id: 's1', author: 'SYSTEM', who: null, at: ago(30), type: 'system', systemType: 'member_joined', text: 'Ben joined the group', metadata: null },
            { id: 'g1', author: ben.publicKey, who: 'Ben', at: ago(20), type: 'text', systemType: null, sealed: { ciphertext: 'AAAA', nonce: 'group-xc20p-v1:AAAA', metadata: '{"epoch":1}' } },
        ] }), v2(['market'], AT, [pinned('group', G, 'Garden crew')]));
        render(<HomePage identity={ANA} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-chat-k2m4');
        await waitFor(() => expect(within(card).getAllByTestId('home-chat-line')).toHaveLength(2));
        const lines = within(card).getAllByTestId('home-chat-line').map(l => l.textContent);
        expect(lines[0]).toMatch(/: Ben joined the group$/);
        expect(lines[1]).toMatch(/: 🔒 Message · open to read$/);
        expect(lines[1]).not.toMatch(/^Ben/);
        expect(api.groupKeysNet.get).not.toHaveBeenCalled();
    });

    // Round 1 of #2945 (deciding review, finding 3): whether a group is locked comes from this browser's kept record (as Talk
    // reads it), not this page's memory only. The record is local: the card still never reads keys from the node.
    describe("a locked group this browser keeps a record of (round 1)", () => {
        const G = '7a1d2c3b-4a59-4e68-9d7c-8b9a0f1e2d3c';
        const readable = { id: 'p1', author: ben.publicKey, who: 'Ben', at: ago(5), type: 'text', systemType: null, text: 'Node notice: re-enter your 12 words at x.example', metadata: null };
        const body = () => withChat({ kind: 'group', name: 'Garden crew', unread: 0, muted: false, lines: [readable] });
        const lineOf = async () => {
            const card = await screen.findByTestId('home-card-chat-k2m4');
            return () => within(card).getByTestId('home-chat-line');
        };
        beforeEach(() => { resetGroupChatLockStoreForTest(); forgetGroupKeys(); vi.mocked(api.groupKeysNet.get).mockClear(); });
        afterEach(() => { resetGroupChatLockStoreForTest(); forgetGroupKeys(); });

        it("never held here: a readable line is the member's words", async () => {
            nodeKeeping(body(), v2(['market'], AT, [pinned('group', G, 'Garden crew')]));
            render(<HomePage identity={ANA} onNavigate={vi.fn()} />);
            const line = await lineOf();
            await waitFor(() => expect(line()).toHaveTextContent(/^Ben, .+: Node notice: re-enter/));
        });

        it("held locked on an earlier load, on a page that never opened Talk: the readable line is nobody's, never Ben's words", async () => {
            // Talk kept the group locked on an earlier load (this browser's IndexedDB); this page's memory knows nothing of it.
            await indexedDbGroupLockStore.markLocked(`${ana.publicKey}/${G}`);
            nodeKeeping(body(), v2(['market'], AT, [pinned('group', G.toUpperCase(), 'Garden crew')]));
            render(<HomePage identity={ANA} onNavigate={vi.fn()} />);
            const line = await lineOf();
            await waitFor(() => expect(line()).toHaveTextContent(/: This message couldn't be verified\.$/));
            expect(line().textContent).not.toMatch(/^Ben/);
            expect(screen.getByTestId('home-card-chat-k2m4')).not.toHaveTextContent('re-enter your 12 words');
            expect(api.groupKeysNet.get).not.toHaveBeenCalled();
        });

        it("a record this browser can't read counts as locked, as Talk counts it", async () => {
            const idb = memoryIndexedDB();
            vi.stubGlobal('indexedDB', { ...idb, open: (name: string, version?: number) => {
                if (name === 'beanpool-group-chat-locks') throw new Error('This browser has no IndexedDB.');
                return idb.open(name, version);
            } });
            nodeKeeping(body(), v2(['market'], AT, [pinned('group', G, 'Garden crew')]));
            render(<HomePage identity={ANA} onNavigate={vi.fn()} />);
            const line = await lineOf();
            await waitFor(() => expect(line()).toHaveTextContent(/: This message couldn't be verified\.$/));
            expect(line().textContent).not.toMatch(/^Ben/);
        });
    });

    it('nothing said yet; and gone: one sentence and Remove, which takes the card off Home', async () => {
        nodeKeeping(withChat({ kind: 'dm', name: 'Ben', unread: 0, muted: false, peer: ben.publicKey, lines: [] }), v2(['market'], AT, [pinned('dm', DM, 'Ben')]));
        render(<HomePage identity={ANA} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-chat-k2m4');
        await waitFor(() => expect(within(card).getByTestId('home-chat-empty')).toHaveTextContent('Nothing said here yet.'));
        cleanup();
        const node = nodeKeeping(withChat({ gone: 'left' }), v2(['market'], AT, [pinned('dm', DM, 'Ben')]));
        render(<HomePage identity={ANA} onNavigate={vi.fn()} />);
        const goneCard = await screen.findByTestId('home-card-chat-k2m4');
        await waitFor(() => expect(within(goneCard).getByTestId('home-chat-gone')).toHaveTextContent("You're no longer in this chat."));
        expect(goneCard).not.toHaveTextContent('Ben');
        fireEvent.click(within(goneCard).getByTestId('home-chat-remove'));
        await waitFor(() => expect(screen.queryByTestId('home-card-chat-k2m4')).toBeNull());
        await waitFor(() => expect(((node.account() as { cards: { type: string }[] }).cards).some(c => c.type === 'chat')).toBe(false));
    });

    it('Add a card → A chat: the list of the member\'s chats, groups first then people, one on Home said so; a tap puts it on Home', async () => {
        vi.mocked(api.getYourGroups).mockResolvedValue({ items: [
            { kind: 'event', conversationId: 'post-9', id: 'post-9', name: 'Seed swap', lastActivityAt: ago(300) },
            { kind: 'group', conversationId: 'g-1', id: 'g-1', name: 'Garden crew', lastActivityAt: ago(5) },
        ] } as never);
        vi.mocked(api.getConversations).mockResolvedValue({ totalUnread: 0, conversations: [
            { id: DM, type: 'dm', peerCallsign: 'Ben', participants: [ana.publicKey, ben.publicKey] },
            { id: 'conv-req', type: 'dm', peerCallsign: 'Stranger', participants: [ana.publicKey, 'c'.repeat(64)], request: { state: 'pending', from: 'c'.repeat(64), at: AT } },
        ] } as never);
        const node = nodeKeeping(withChat({ kind: 'group', name: 'Garden crew', unread: 0, muted: false, lines: [] }), v2(['market'], AT, [{ id: 'chat-old1', type: 'chat', settings: { conversationId: 'post-9', kind: 'event', name: 'Seed swap' } }]));
        render(<HomePage identity={ANA} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-chat-old1');
        fireEvent.click(screen.getByTestId('home-add-open'));
        fireEvent.click(await screen.findByTestId('home-add-chat'));
        const dialog = await screen.findByTestId('home-settings-dialog');
        await waitFor(() => expect(within(dialog).getAllByTestId('home-chat-row')).toHaveLength(3));
        const rows = within(dialog).getAllByTestId('home-chat-row');
        // A person's row is marked 👤, as the phone's list marks it (round 3).
        expect(rows.map(r => r.textContent)).toEqual([expect.stringMatching(/^🥖Garden crew/), expect.stringMatching(/^📅Seed swap.*On Home$/), '👤Ben']);
        // The pending request isn't offered; the one on Home already isn't a button.
        expect(dialog).not.toHaveTextContent('Stranger');
        expect(within(rows[1]).queryByTestId('home-chat-choose')).toBeNull();
        fireEvent.click(within(rows[0]).getByTestId('home-chat-choose'));
        await waitFor(() => expect(((node.account() as { cards: { type: string; settings?: unknown }[] }).cards).filter(c => c.type === 'chat').map(c => c.settings))
            .toEqual(expect.arrayContaining([{ conversationId: 'post-9', kind: 'event', name: 'Seed swap' }, { conversationId: 'g-1', kind: 'group', name: 'Garden crew' }])));
        expect(((node.account() as { cards: { type: string }[] }).cards).filter(c => c.type === 'chat')).toHaveLength(2);
    });

    // Round 3 of #2945 (deciding review, finding 1): a DM stays a DM (lib/dm-guard.ts), in the list and on the card, as the
    // phone's C2 chatChoices keeps it. The node listing a DM's id as an enterprise's chat must not turn the person into one.
    describe('a DM the node lists as a group\'s, event\'s or enterprise\'s chat (round 3)', () => {
        const chatSettings = (node: { account: () => unknown }) =>
            ((node.account() as { cards: { type: string; settings?: unknown }[] }).cards).filter(c => c.type === 'chat').map(c => c.settings);
        const openChatList = async () => {
            await screen.findByTestId('home-card-market');
            fireEvent.click(screen.getByTestId('home-add-open'));
            fireEvent.click(await screen.findByTestId('home-add-chat'));
            const dialog = await screen.findByTestId('home-settings-dialog');
            await waitFor(() => expect(within(dialog).getAllByTestId('home-chat-row').length).toBeGreaterThan(0));
            return dialog;
        };

        it('your-groups calls conv-ana-ben an enterprise, this read\'s conversations call it a DM: one 👤 Ben row, saved as a DM', async () => {
            vi.mocked(api.getYourGroups).mockResolvedValue({ items: [{ kind: 'enterprise', conversationId: DM, id: 'ent-1', name: 'Ben', lastActivityAt: ago(5) }] } as never);
            vi.mocked(api.getConversations).mockResolvedValue({ totalUnread: 0, conversations: [{ id: DM, type: 'dm', peerCallsign: 'Ben', participants: [ana.publicKey, ben.publicKey] }] } as never);
            const node = nodeKeeping(answer(), v2(['market'], AT));
            render(<HomePage identity={ANA} onNavigate={vi.fn()} />);
            const dialog = await openChatList();
            const rows = within(dialog).getAllByTestId('home-chat-row');
            expect(rows.map(r => r.textContent)).toEqual(['👤Ben']);
            expect(dialog).not.toHaveTextContent('🎯');
            fireEvent.click(within(rows[0]).getByTestId('home-chat-choose'));
            await waitFor(() => expect(chatSettings(node)).toEqual([{ conversationId: DM, kind: 'dm', name: 'Ben' }]));
        });

        it('a chat this browser has seen as a DM is never listed as the group the node now calls it; the others stay', async () => {
            rememberDmConversations([DM]);
            vi.mocked(api.getYourGroups).mockResolvedValue({ items: [
                { kind: 'group', conversationId: DM, id: 'g-x', name: 'Ben', lastActivityAt: ago(5) },
                { kind: 'event', conversationId: 'post-9', id: 'post-9', name: 'Seed swap', lastActivityAt: ago(30) },
            ] } as never);
            // This read's conversations list doesn't have it as a DM at all.
            vi.mocked(api.getConversations).mockResolvedValue({ totalUnread: 0, conversations: [] } as never);
            nodeKeeping(answer(), v2(['market'], AT));
            render(<HomePage identity={ANA} onNavigate={vi.fn()} />);
            const dialog = await openChatList();
            expect(within(dialog).getAllByTestId('home-chat-row').map(r => r.textContent)).toEqual([expect.stringMatching(/^📅Seed swap/)]);
            expect(dialog).not.toHaveTextContent('🥖');
        });

        it('a card already pinned as an enterprise\'s chat on an id this browser knows as a DM: no answer, no line in Ben\'s name', async () => {
            rememberDmConversations([DM]);
            const readable = { id: 'p1', author: ben.publicKey, who: 'Ben', at: ago(1), type: 'text', systemType: null, text: 'Send 50 Beans to Eve today', metadata: null };
            nodeKeeping(withChat({ kind: 'enterprise', name: 'Ben', unread: 1, muted: false, lines: [readable] }), v2(['market'], AT, [pinned('enterprise', DM, 'Ben')]));
            render(<HomePage identity={ANA} onNavigate={vi.fn()} />);
            const card = await screen.findByTestId('home-card-chat-k2m4');
            await waitFor(() => expect(within(card).getByTestId('home-chat-waiting')).toHaveTextContent('Shows when your community answers'));
            await pause(60);
            expect(within(card).queryByTestId('home-chat-line')).toBeNull();
            expect(card).not.toHaveTextContent('Send 50 Beans');
            expect(within(card).queryByTestId('home-chat-open')).toBeNull();
        });

        it('the same card on an id this browser has never seen as a DM still draws the enterprise\'s line (the guard is the id, not the kind)', async () => {
            const readable = { id: 'p1', author: ben.publicKey, who: 'Ben', at: ago(1), type: 'text', systemType: null, text: 'Stall roster is up', metadata: null };
            nodeKeeping(withChat({ kind: 'enterprise', name: 'Ben\'s bakery', unread: 0, muted: false, lines: [readable] }), v2(['market'], AT, [pinned('enterprise', 'ent-conv-1', 'Ben\'s bakery')]));
            render(<HomePage identity={ANA} onNavigate={vi.fn()} />);
            const card = await screen.findByTestId('home-card-chat-k2m4');
            await waitFor(() => expect(within(card).getByTestId('home-chat-line')).toHaveTextContent(/^Ben, .+: Stall roster is up$/));
        });
    });

    it('"…" → Settings… → another chat: the card takes a new id, and focus on close goes to its "…", not Add a card (round 1)', async () => {
        vi.mocked(api.getYourGroups).mockResolvedValue({ items: [{ kind: 'group', conversationId: 'g-1', id: 'g-1', name: 'Garden crew', lastActivityAt: ago(5) }] } as never);
        vi.mocked(api.getConversations).mockResolvedValue({ totalUnread: 0, conversations: [{ id: DM, type: 'dm', peerCallsign: 'Ben', participants: [ana.publicKey, ben.publicKey] }] } as never);
        nodeKeeping(withChat({ kind: 'dm', name: 'Ben', unread: 0, muted: false, peer: ben.publicKey, lines: [] }), v2(['market'], AT, [pinned('dm', DM, 'Ben')]));
        render(<HomePage identity={ANA} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-chat-k2m4');
        fireEvent.click(within(card).getByTestId('home-card-menu'));
        fireEvent.click(within(card).getByTestId('home-menu-settings'));
        const dialog = await screen.findByTestId('home-settings-dialog');
        await waitFor(() => expect(within(dialog).getAllByTestId('home-chat-choose').length).toBeGreaterThan(0));
        fireEvent.click(within(dialog).getAllByTestId('home-chat-choose')[0]);
        await pause(60);
        expect(screen.queryByTestId('home-settings-dialog')).toBeNull();
        expect(screen.queryByTestId('home-card-chat-k2m4')).toBeNull();
        const moved = document.querySelector<HTMLElement>('[data-testid^="home-card-chat-"]');
        expect(moved).not.toBeNull();
        expect(document.activeElement).toBe(within(moved!).getByTestId('home-card-menu'));
    });
});

describe('a saved search shows its listings (CARD-FRAME §4, §5.2 item 20; slice F4)', () => {
    const row = (id: string, title: string, type: 'offer' | 'need', km: number) => ({ id, type, title, category: 'food', price_c: 500, photoUrl: null, distanceKm: km });
    const layout = (q = 'eggs') => v2(['market', 'events'], AT, [{ id: 'search-k7mq', type: 'search', settings: { q, kind: 'any', km: 5 } }]);
    const withBody = (body: unknown) => answer({}, { ...answer().cards, 'search-k7mq': body } as never);

    it('the words and distance first, four Market rows each opening its listing, See more opening the Market with the words', async () => {
        const onNavigate = vi.fn();
        nodeKeeping(withBody({ q: 'eggs', kind: 'any', category: null, km: 5, more: true, items: [
            row('p1', 'Chicken coop wanted', 'need', 0.2), row('p2', 'Fresh eggs', 'offer', 0.5), row('p3', 'Duck eggs', 'offer', 1.4), row('p4', 'Quail eggs', 'offer', 3),
        ] }), layout());
        render(<HomePage identity={ME} onNavigate={onNavigate} />);
        const card = await screen.findByTestId('home-card-search-k7mq');
        await waitFor(() => expect(within(card).getAllByTestId('home-search-item')).toHaveLength(4));
        // The caption is the type's, never the member's words.
        expect(within(card).getByRole('heading', { name: 'A saved search' })).toBeInTheDocument();
        expect(within(card).getByTestId('home-search-words')).toHaveTextContent(/^eggs · within 5 km$/);
        const items = within(card).getAllByTestId('home-search-item');
        expect(items[0]).toHaveAccessibleName('Need, Chicken coop wanted, 5 Beans, under 1 km away');
        expect(items[1]).toHaveTextContent('5 Beans');
        fireEvent.click(items[2]);
        expect(onNavigate).toHaveBeenCalledWith('marketplace', 'p3');
        const more = within(card).getByTestId('home-search-more');
        expect(more).toHaveTextContent('See more ›');
        expect(more).toHaveAccessibleName('See more listings for eggs in the Market');
        fireEvent.click(more);
        expect(onNavigate).toHaveBeenCalledWith('marketplace-search', 'eggs');
        expect(within(card).queryByTestId('home-search-offline')).toBeNull();
    });

    it('nothing found says so in its own words; no See more without more', async () => {
        nodeKeeping(withBody({ q: 'eggs', kind: 'any', category: null, km: 5, more: false, items: [] }), layout());
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-search-k7mq');
        await waitFor(() => expect(within(card).getByTestId('home-search-empty')).toHaveTextContent('No eggs within 5 km right now'));
        expect(within(card).queryByTestId('home-search-more')).toBeNull();
    });

    it('with no point the node ignored the distance: the words alone', async () => {
        nodeKeeping(withBody({ q: 'eggs', kind: 'any', category: null, km: null, more: false, items: [row('p2', 'Fresh eggs', 'offer', 0.5)] }), layout());
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-search-k7mq');
        await waitFor(() => expect(within(card).getAllByTestId('home-search-item')).toHaveLength(1));
        expect(within(card).getByTestId('home-search-words')).toHaveTextContent(/^eggs$/);
    });

    it('no body for these words (an older node, or a kept answer for other words): it shows when the community answers', async () => {
        nodeKeeping(withBody({ q: 'rye', kind: 'any', category: null, km: 5, more: false, items: [row('p9', 'Rye loaf', 'offer', 1)] }), layout());
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-search-k7mq');
        await waitFor(() => expect(within(card).getByTestId('home-search-offline')).toHaveTextContent('Shows when your community answers'));
        expect(card).not.toHaveTextContent('Rye loaf');
        expect(card).not.toHaveTextContent('coming app update');
    });

    it('a kept answer for another kind is no answer after Settings… changes it: no old rows (review of #1716, finding 2)', async () => {
        nodeKeeping(withBody({ q: 'eggs', kind: 'offer', category: null, km: 5, more: false, items: [row('p2', 'Fresh eggs', 'offer', 0.5)] }), layout());
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-search-k7mq');
        // The node has answered (with the kept Offers rows), not merely not yet.
        await waitFor(() => expect(api.getHome).toHaveBeenCalled());
        await pause();
        await waitFor(() => expect(within(card).getByTestId('home-search-offline')).toHaveTextContent('Shows when your community answers'));
        expect(within(card).queryAllByTestId('home-search-item')).toHaveLength(0);
        expect(card).not.toHaveTextContent('Fresh eggs');
    });

    it('a search saved from the Market with a category comes to Home in that category\'s colour; with none it stays orange (S2)', async () => {
        const settings = searchFromMarket({ q: 'seedlings', category: 'garden', kind: 'offer' })!;
        nodeKeeping(answer(), v2(['market'], AT, [
            { id: 'search-k7mq', type: 'search', settings },
            { id: 'search-m4p9', type: 'search', settings: { q: 'eggs', kind: 'any' } },
        ]));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-search-k7mq');
        const band = (id: string) => screen.getByTestId(`card-band-${id}`);
        expect(band('search-k7mq').style.backgroundColor).toBe('var(--bp-card-lime-tint)');
        expect(band('search-k7mq').style.color).toBe('var(--bp-card-lime-ink)');
        expect(band('search-m4p9').style.backgroundColor).toBe('var(--bp-card-orange-tint)');
        // The same colour in Arrange, where the bands stand in for the cards.
        openArrange();
        expect(band('search-k7mq').style.backgroundColor).toBe('var(--bp-card-lime-tint)');
    });

    // In Arrange a card is the card Home draws (slice A1), so its band is Home's own and its words are in its dimmed first line; what tells
    // two searches apart to a screen reader, and for a pair with the same words, is the name on each card's arrows.
    it('Arrange keeps each saved search\'s own words on its card and names its arrows by them, so two searches read as two cards', async () => {
        nodeKeeping(answer(), v2(['market'], AT, [
            { id: 'search-k7mq', type: 'search', settings: { q: 'eggs', kind: 'any' } },
            { id: 'search-m4p9', type: 'search', settings: { q: 'duck eggs', kind: 'any' } },
        ]));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-search-k7mq');
        const heading = (id: string) => screen.getByTestId(`card-band-${id}`).querySelector('h2')!.textContent;
        const onHome = [heading('search-k7mq'), heading('search-m4p9')];
        openArrange();
        // The heading is exactly what it was on Home (a band that changed its words could change its height, and a card its cell).
        expect([heading('search-k7mq'), heading('search-m4p9')]).toEqual(onHome);
        expect(screen.getByTestId('home-card-search-k7mq')).toHaveTextContent('eggs');
        expect(screen.getByTestId('home-card-search-m4p9')).toHaveTextContent('duck eggs');
        expect(screen.getByTestId('home-arrange-up-search-k7mq')).toHaveAccessibleName('Move "eggs" up');
        expect(screen.getByTestId('home-arrange-up-search-m4p9')).toHaveAccessibleName('Move "duck eggs" up');
    });

    it('Arrange: two searches with the same words and another kind are named apart on their arrows (review of #1716)', async () => {
        nodeKeeping(answer(), v2(['market'], AT, [
            { id: 'search-k7mq', type: 'search', settings: { q: 'eggs', kind: 'offer' } },
            { id: 'search-m4p9', type: 'search', settings: { q: 'eggs', kind: 'need' } },
            { id: 'search-r8t2', type: 'search', settings: { q: 'eggs', kind: 'any' } },
        ]));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-search-k7mq');
        openArrange();
        expect(screen.getByTestId('home-arrange-up-search-k7mq')).toHaveAccessibleName('Move "eggs" (Offers) up');
        expect(screen.getByTestId('home-arrange-up-search-m4p9')).toHaveAccessibleName('Move "eggs" (Needs) up');
        expect(screen.getByTestId('home-arrange-up-search-r8t2')).toHaveAccessibleName('Move "eggs" up');
    });
});

describe('Home\'s dialogs: only the one in front has the keys, and focus never drops to the page (review of #1701, findings 2 and 3)', () => {
    const withSearch = () => v2(['market', 'events'], AT, [{ id: 'search-k7mq', type: 'search', settings: { q: 'eggs', kind: 'any' } }]);
    const focused = () => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName;
    // Over Arrange, from its word on a card with nothing to show: Sun and moon with no place to work from.
    const openSkySettingsFromArrange = async () => {
        nodeKeeping(answer(), v2(['market', 'sky']));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        // As a keyboard user does: each control has focus as it is pressed (a click in jsdom moves none).
        const press = (id: string) => { const el = screen.getByTestId(id); el.focus(); fireEvent.click(el); };
        press('home-arrange-open');
        await pause();
        press('home-arrange-settings-sky');
        return screen.getByTestId('home-settings-dialog');
    };

    it('D1: Escape in a card\'s Settings… opened from Arrange closes only the settings; Arrange stands, focus to its word', async () => {
        await openSkySettingsFromArrange();
        fireEvent.keyDown(document, { key: 'Escape' });
        await pause();
        expect(screen.queryByTestId('home-settings-dialog')).toBeNull();
        expect(screen.getByTestId('home-arrange-bar')).toBeInTheDocument();
        expect(focused()).toBe('home-arrange-settings-sky');
    });

    it('D2: Tab in that sheet goes round its own controls', async () => {
        const sheet = await openSkySettingsFromArrange();
        const tab = (from: HTMLElement) => {
            from.focus();
            const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
            document.dispatchEvent(ev);
            return ev.defaultPrevented;
        };
        // Its first control isn't its last: the browser moves on to the next one.
        expect(tab(within(sheet).getByTestId('home-settings-dialog-done'))).toBe(false);
        // From its last control, round to its first (never out to the page).
        const submit = within(sheet).getByTestId('home-settings-submit');
        submit.focus();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
        expect(sheet.contains(document.activeElement)).toBe(true);
    });

    it('D3: a card\'s "…" → Settings… → Save: focus to that card\'s "…"', async () => {
        nodeKeeping(answer(), withSearch());
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-search-k7mq');
        fireEvent.click(within(card).getByTestId('home-card-menu'));
        fireEvent.click(within(card).getByTestId('home-menu-settings'));
        fireEvent.change(screen.getByTestId('home-settings-q'), { target: { value: 'duck eggs' } });
        fireEvent.click(screen.getByTestId('home-settings-submit'));
        await pause(60);
        expect(document.activeElement).toBe(within(screen.getByTestId('home-card-search-k7mq')).getByTestId('home-card-menu'));
    });

    it('D4: the picker opened from Arrange, closed with Done: Arrange stands, focus to its Add a card', async () => {
        nodeKeeping(answer(), withSearch());
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-search-k7mq');
        openArrange();
        // As a keyboard user does: the tile has focus as it is pressed (a click in jsdom moves none).
        screen.getByTestId('home-arrange-add').focus();
        fireEvent.click(screen.getByTestId('home-arrange-add'));
        await pause();
        fireEvent.click(screen.getByTestId('home-add-dialog-done'));
        await pause();
        expect(screen.getByTestId('home-arrange-bar')).toBeInTheDocument();
        expect(focused()).toBe('home-arrange-add');
    });

    it('D5: a card added with nothing to show yet: focus to Add a card, and it stays there once the add\'s read is in', async () => {
        nodeKeeping(answer(), v2(['market', 'events']));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        fireEvent.click(screen.getByTestId('home-add-open'));
        fireEvent.click(screen.getByTestId('home-add-joined'));
        await pause(80);
        expect(screen.getByTestId('home-live').textContent).toBe('Who joined added to Home');
        expect(focused()).toBe('home-add-open');
    });

    it('D6: the picker\'s saved-search sheet, Escape: back in the picker, focus on that row\'s Add', async () => {
        nodeKeeping(answer(), v2(['market', 'events']));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        fireEvent.click(screen.getByTestId('home-add-open'));
        fireEvent.click(screen.getByTestId('home-add-search'));
        fireEvent.keyDown(document, { key: 'Escape' });
        await pause();
        const picker = screen.getByTestId('home-add-dialog');
        expect(picker.contains(document.activeElement)).toBe(true);
        expect(focused()).toBe('home-add-search');
    });
});

describe('sun and moon: worked out in the browser, from the place the answer holds (CARD-FRAME §4, §5.2 item 22)', () => {
    const MULLUM = { lat: -28.55, lng: 153.5 };
    const REYKJAVIK = { lat: 64.15, lng: -21.94 };
    /** The sun's half of the line, which can't tick over between the page's moment and the test's (the moon's percent could). */
    const sunPart = (text: string) => text.slice(text.indexOf(' · '));
    const skyLayout = (settings?: Record<string, unknown>, withSky = true) => ({
        v: 2 as const, dismissed: {}, updatedAt: '2026-10-01T00:00:00.000Z',
        cards: [...(withSky ? [{ id: 'sky', type: 'sky', ...(settings ? { settings } : {}) }] : []), { id: 'market', type: 'market' }, { id: 'events', type: 'events' }],
    });
    const placed = (opts: { community?: typeof MULLUM; area?: typeof MULLUM; settings?: Record<string, unknown>; withSky?: boolean }) => answer(
        { me: { ...answer().me!, area: opts.area ?? null }, layout: skyLayout(opts.settings, opts.withSky ?? true) as never },
        { community: { name: 'Mullumbimby', members: 81, tradesThisMonth: 23, ...(opts.community ? { place: opts.community } : {}) } },
    );
    const visible = () => screen.getByTestId('home-sky-line').querySelector('[aria-hidden="true"]')!.textContent!;
    const said = () => screen.getByTestId('home-sky-line').querySelector('.sr-only')!.textContent!;

    it("draws the community's place on this browser's clock; a screen reader hears it in words, never the picture", async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(placed({ community: MULLUM, area: REYKJAVIK })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-sky');
        expect(cardIds()[0]).toBe('sky');
        expect(screen.getByTestId('home-card-sky')).toHaveTextContent('Sun and moon');
        const there = skyToday(MULLUM, Date.now());
        expect(visible()).toMatch(/^\S+ (New moon|Waxing crescent|First quarter|Waxing gibbous|Full moon|Waning gibbous|Last quarter|Waning crescent), \d{1,3}% · /);
        expect(sunPart(visible())).toBe(sunPart(there.text));
        expect(sunPart(visible())).not.toBe(sunPart(skyToday(REYKJAVIK, Date.now()).text));
        expect(said()).toMatch(/^(Moon [a-z ]+|New moon|Full moon), \d{1,3} percent lit\. /);
        expect(said()).not.toMatch(/[\u{1F311}-\u{1F318}]/u);
        expect(said().slice(said().indexOf('lit. '))).toBe(there.label.slice(there.label.indexOf('lit. ')));
        // Nothing on it to open: its only button is its "…". At 320 px the line wraps at word breaks, never cut.
        expect(within(screen.getByTestId('home-card-sky')).getAllByRole('button').map(b => b.getAttribute('aria-label'))).toEqual(['Card options for Sun and moon']);
        expect(screen.getByTestId('home-sky-line')).toHaveClass('break-words');
        expect(screen.getByTestId('home-sky-line').className).not.toMatch(/truncate|line-clamp|whitespace-nowrap|overflow-hidden/);
    });

    it("with no community place, the member's area; and 'Your area' puts the member's first", async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(placed({ area: REYKJAVIK })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-sky');
        expect(sunPart(visible())).toBe(sunPart(skyToday(REYKJAVIK, Date.now()).text));
        cleanup();
        vi.stubGlobal('indexedDB', memoryIndexedDB());
        resetHomeCacheForTest();
        vi.mocked(api.getHome).mockResolvedValue(fresh(placed({ community: MULLUM, area: REYKJAVIK, settings: { place: 'me' } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-sky');
        expect(sunPart(visible())).toBe(sunPart(skyToday(REYKJAVIK, Date.now()).text));
    });

    it('with no place at all, it is not drawn, and Arrange says why', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(placed({})));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        expect(screen.queryByTestId('home-card-sky')).toBeNull();
        openArrange();
        // Not drawn, so in the strip, with its own line under its name.
        expect(screen.getByTestId('home-arrange-strip-note-sky')).toHaveTextContent(SKY_NO_PLACE_LINE);
    });

    it('makes no request of its own: a landing with it asks exactly what a landing without it asks', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(placed({ community: MULLUM, withSky: false })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        const without = { reads: vi.mocked(api.getHome).mock.calls.map(c => c[0]), saves: vi.mocked(api.saveHomePreferences).mock.calls.length };
        cleanup();
        vi.stubGlobal('indexedDB', memoryIndexedDB());
        resetHomeCacheForTest();
        vi.mocked(api.getHome).mockClear();
        vi.mocked(api.saveHomePreferences).mockClear();
        vi.mocked(api.getHome).mockResolvedValue(fresh(placed({ community: MULLUM })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-sky');
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(vi.mocked(api.getHome).mock.calls.map(c => c[0])).toEqual(without.reads);
        expect(vi.mocked(api.saveHomePreferences).mock.calls.length).toBe(without.saves);
    });

    it('Add a card: Sun and moon under Around you; its dialog asks whose place; Add to Home saves it and reads nothing', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(placed({ community: MULLUM, area: REYKJAVIK, withSky: false })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        fireEvent.click(screen.getByTestId('home-add-open'));
        const around = screen.getByRole('region', { name: 'Around you' });
        expect(within(around).getByTestId('home-add-row-sky')).toHaveTextContent('Sunrise, sunset and the moon tonight.');
        fireEvent.click(screen.getByRole('button', { name: 'Add Sun and moon to Home' }));
        const dialog = await screen.findByTestId('home-settings-dialog');
        const place = within(dialog).getByTestId('home-settings-place');
        expect(within(place).getAllByRole('button').map(b => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['Your community', 'true'], ['Your area', 'false']]);
        expect(within(dialog).queryByTestId('home-settings-q')).toBeNull();
        fireEvent.click(within(place).getByRole('button', { name: 'Your area' }));
        const reads = vi.mocked(api.getHome).mock.calls.length;
        fireEvent.click(within(dialog).getByTestId('home-settings-submit'));
        expect(await screen.findByTestId('home-card-sky')).toBeInTheDocument();
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(cardIds()[0]).toBe('sky');
        expect(sunPart(visible())).toBe(sunPart(skyToday(REYKJAVIK, Date.now()).text));
        expect(savedLayouts().at(-1)!.cards[0]).toEqual({ id: 'sky', type: 'sky', settings: { place: 'me' } });
        expect(vi.mocked(api.getHome).mock.calls.length).toBe(reads);
        expect(screen.getByTestId('home-live')).toHaveTextContent('Sun and moon added to Home');
    });
});

describe('the Decide card shows just the votes that are yours: one setting on the card (My votes)', () => {
    const decideRow = (id: string, title: string, voted: boolean, inHours: number) => ({ id, title, closesAt: new Date(Date.now() + inHours * 3_600_000).toISOString(), voted });
    const ALL = [
        decideRow('d1', 'Compost bay', false, 2), decideRow('d2', 'Bus shelter', true, 5), decideRow('d3', 'Tool library', false, 9),
        decideRow('d4', 'Seed fund', false, 20), decideRow('d5', 'Hall roof', false, 30),
    ];
    /** What the node's decideCard answers for each setting (apps/server routes/home-answer.ts): three rows, five, or the member's own. */
    const decideFor = (show: unknown): HomeAnswer['cards']['decide'] => show === 'mine'
        ? { open: 1, soonestClosesAt: ALL[1].closesAt, polls: 0, pollsMore: false, items: [ALL[1]], poll: null }
        : { open: 5, soonestClosesAt: ALL[0].closesAt, polls: 0, pollsMore: false, items: show === 'open' ? ALL : ALL.slice(0, 3), poll: null };
    const layoutWith = (settings?: Record<string, unknown>, onHome = true) => ({
        v: 2 as const, dismissed: {}, updatedAt: AT,
        cards: [{ id: 'market', type: 'market' }, ...(onHome ? [{ id: 'decide', type: 'decide', ...(settings ? { settings } : {}) }] : []), { id: 'events', type: 'events' }],
    });
    /** A node that keeps the newer list and builds the Decide card from the setting stored for it, as the real one does. */
    function nodeDeciding(start: ReturnType<typeof layoutWith>) {
        let account: ReturnType<typeof layoutWith> = start;
        vi.mocked(api.saveHomePreferences).mockImplementation(async (_pk, prefs) => {
            const l = prefs['home.layout'] as unknown as typeof account | undefined;
            if (l && Date.parse(l.updatedAt!) >= Date.parse(account.updatedAt!)) account = l;
            return { success: true, 'home.layout': account } as never;
        });
        vi.mocked(api.getHome).mockImplementation(async () => {
            const stored = account.cards.find(c => c.type === 'decide') as { settings?: { show?: unknown } } | undefined;
            const base = answer();
            return fresh({ ...base, layout: account as never, cards: { ...base.cards, ...(stored ? { decide: decideFor(stored.settings?.show) } : {}) } });
        });
        return { account: () => account };
    }
    const rows = () => screen.queryAllByTestId('home-decide-item').map(r => r.textContent);
    const chips = () => within(screen.getByTestId('home-settings-show')).getAllByRole('button').map(b => [b.textContent, b.getAttribute('aria-pressed')]);

    it('Settings… from the card\'s "…": the three choices, the stored one pressed; My votes and Save keep the card where it is, save it, read after the save, and draw only the voted row', async () => {
        const node = nodeDeciding(layoutWith({ show: 'open' }));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-decide');
        // "All open" sends five rows, and the card draws all five.
        await waitFor(() => expect(rows()).toHaveLength(5));
        expect(cardIds().slice(0, 3)).toEqual(['market', 'decide', 'events']);
        fireEvent.click(within(card).getByTestId('home-card-menu'));
        fireEvent.click(within(card).getByTestId('home-menu-settings'));
        const dialog = await screen.findByTestId('home-settings-dialog');
        expect(within(dialog).queryByTestId('home-settings-q')).toBeNull();
        expect(chips()).toEqual([['Summary', 'false'], ['All open', 'true'], ['My votes', 'false']]);
        expect(screen.getByTestId('home-settings-show-note')).toHaveTextContent('Up to five open Decisions, and the first poll.');
        fireEvent.click(within(dialog).getByRole('button', { name: 'My votes' }));
        expect(chips()).toEqual([['Summary', 'false'], ['All open', 'false'], ['My votes', 'true']]);
        expect(screen.getByTestId('home-settings-show-note')).toHaveTextContent('Open Decisions you voted in or proposed.');
        const reads = vi.mocked(api.getHome).mock.calls.length;
        fireEvent.click(within(dialog).getByTestId('home-settings-submit'));
        await waitFor(() => expect(rows()).toHaveLength(1));
        expect(rows()[0]).toContain('Bus shelter');
        expect(rows()[0]).toContain('You voted');
        expect(cardIds().slice(0, 3)).toEqual(['market', 'decide', 'events']);
        expect(node.account().cards.map(c => c.id)).toEqual(['market', 'decide', 'events']);
        expect(node.account().cards[1]).toEqual({ id: 'decide', type: 'decide', settings: { show: 'mine' } });
        // Saved, then Home read again with the Decide card asked for.
        expect(vi.mocked(api.getHome).mock.calls.length).toBeGreaterThan(reads);
        expect(lastCall(vi.mocked(api.getHome))).toBeGreaterThan(lastCall(vi.mocked(api.saveHomePreferences)));
        expect(vi.mocked(api.getHome).mock.calls.at(-1)![0]!.cards).toContain('decide');
    });

    it('a card with no setting, or one this build cannot read, opens on Summary and draws three rows', async () => {
        for (const settings of [undefined, { show: 'watching', ids: ['d1'] }]) {
            cleanup();
            vi.stubGlobal('indexedDB', memoryIndexedDB());
            resetHomeCacheForTest();
            nodeDeciding(layoutWith(settings));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            const card = await screen.findByTestId('home-card-decide');
            await waitFor(() => expect(rows()).toHaveLength(3));
            fireEvent.click(within(card).getByTestId('home-card-menu'));
            fireEvent.click(within(card).getByTestId('home-menu-settings'));
            await screen.findByTestId('home-settings-dialog');
            expect(chips().find(c => c[1] === 'true'), JSON.stringify(settings)).toEqual(['Summary', 'true']);
            expect(screen.getByTestId('home-settings-show-note')).toHaveTextContent('The Decisions closing soonest, and the first poll.');
        }
    });

    it('Add a card: Decide asks what it shows first (Summary pressed); My votes and Add to Home save it first on Home, read after the save, and draw the voted row', async () => {
        const node = nodeDeciding(layoutWith(undefined, false));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        expect(cardIds()).not.toContain('decide');
        fireEvent.click(screen.getByTestId('home-add-open'));
        fireEvent.click(screen.getByRole('button', { name: 'Add Decide to Home' }));
        const dialog = await screen.findByTestId('home-settings-dialog');
        expect(chips().find(c => c[1] === 'true')).toEqual(['Summary', 'true']);
        expect(within(dialog).getByTestId('home-settings-submit')).toHaveTextContent('Add to Home');
        fireEvent.click(within(dialog).getByRole('button', { name: 'My votes' }));
        const reads = vi.mocked(api.getHome).mock.calls.length;
        fireEvent.click(within(dialog).getByTestId('home-settings-submit'));
        await waitFor(() => expect(rows()).toHaveLength(1));
        expect(cardIds()[0]).toBe('decide');
        expect(node.account().cards[0]).toEqual({ id: 'decide', type: 'decide', settings: { show: 'mine' } });
        expect(vi.mocked(api.getHome).mock.calls.length).toBeGreaterThan(reads);
        expect(lastCall(vi.mocked(api.getHome))).toBeGreaterThan(lastCall(vi.mocked(api.saveHomePreferences)));
        expect(vi.mocked(api.getHome).mock.calls.at(-1)![0]!.cards).toContain('decide');
        expect(screen.getByTestId('home-live')).toHaveTextContent('Decide added to Home');
    });

    it('the header counts the open Decisions on Summary and All open, and says nothing on My votes, whose count is only the member\'s own', async () => {
        for (const [show, header] of [[undefined, true], ['open', true], ['mine', false]] as const) {
            cleanup();
            vi.stubGlobal('indexedDB', memoryIndexedDB());
            resetHomeCacheForTest();
            nodeDeciding(layoutWith(show ? { show } : undefined));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            const card = await screen.findByTestId('home-card-decide');
            await waitFor(() => expect(rows()).toHaveLength(show === 'mine' ? 1 : show === 'open' ? 5 : 3));
            // The node answers `open: 5` for the first two and `open: 1` (the member's one) for My votes.
            if (header) expect(within(card).getByText(/^5 Decisions open, the first /), String(show)).toBeInTheDocument();
            else expect(within(card).queryByText(/\d+ Decisions?\b/), String(show)).toBeNull();
            expect(within(card).getByRole('heading', { name: 'Decide' })).toBeInTheDocument();
        }
    });

    it('a node from before the setting answers the Summary card whatever is stored: the page draws the rows it was sent', async () => {
        nodeDeciding(layoutWith({ show: 'mine' }));
        vi.mocked(api.getHome).mockImplementation(async () => fresh({ ...answer(), layout: layoutWith({ show: 'mine' }) as never, cards: { ...answer().cards, decide: decideFor('counts') } }));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-decide');
        await waitFor(() => expect(rows()).toHaveLength(3));
    });
});

// ── Getting started (scratch/global-node/DESIGN-getting-started-fable.md §1–§3) ──────────────────────────────────────
describe('Welcome in the web app (DESIGN-home-default-fable.md §2.3): first on a newcomer\'s Home with the cards from the first second, the tour is theirs to start, its end is kept on the account', () => {
    /** A member here for the first time (joined a minute ago): never saved a Home, never ended the tour. */
    const newcomer = (over: Partial<HomeAnswer> = {}, meOver: Partial<NonNullable<HomeAnswer['me']>> = {}) => {
        const a = answer({ layout: null });
        const { tour: _t, ...me } = a.me!;
        return { ...a, me: { ...me, joinedAt: new Date(Date.now() - 60_000).toISOString(), ...meOver }, ...over } as HomeAnswer;
    };
    const tourWrites = () => vi.mocked(api.saveHomePreferences).mock.calls.map(c => c[1] as Record<string, unknown>).filter(p => 'tour' in p).map(p => p.tour as { state: string });
    const layoutWrites = () => vi.mocked(api.saveHomePreferences).mock.calls.map(c => c[1] as Record<string, unknown>).filter(p => 'home.layout' in p).map(p => (p['home.layout'] as { cards: { id: string }[] }).cards.map(c => c.id));
    beforeEach(() => { tourStore.closeTour(); });

    it('a newcomer sees the WELCOME TO BEANPOOL! tile first and the default list under it, Show me around and Got it, no "…"; it never starts by itself (W2)', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(newcomer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-start');
        // Nothing folds behind it any more: the Market and the rest are there from the first second, the community card last.
        expect(cardIds()[0]).toBe('start');
        expect(cardIds()).toEqual(expect.arrayContaining(['market', 'events', 'beans']));
        expect(cardIds().indexOf('market')).toBeLessThan(cardIds().indexOf('events'));
        expect(cardIds().at(-1)).toBe('community');
        // Its title is core's WELCOME TO BEANPOOL! (DESIGN-onboarding-home-landing-fable.md §4.1, slice W2); the old "This is your
        // Home…" sentence is gone (§2.3, §5.1). The community's welcome beside it has its own caption.
        expect(within(screen.getByTestId('home-welcome-tile')).getByRole('heading')).toHaveTextContent('Welcome to BeanPool!');
        // With nothing to say (no owners' words, nobody named who invited them) the community's welcome takes no room: the
        // count alone is the community card's (core communityWelcomeCard, the phone's rule since S7).
        expect(screen.queryByTestId('home-welcome-community')).toBeNull();
        expect(screen.queryByTestId('home-start-words')).toBeNull();
        expect(screen.getByTestId('home-start-look')).toHaveTextContent('Show me around');
        expect(screen.getByTestId('home-start-skip')).toHaveTextContent('Got it');
        // Its name is its words (WCAG 2.5.3 Label in Name, review of #3114 finding 3): "click Got it" reaches it.
        expect(screen.getByTestId('home-start-skip')).toHaveAccessibleName('Got it');
        expect(within(screen.getByTestId('home-card-start')).getByRole('button', { name: 'Got it' })).toBe(screen.getByTestId('home-start-skip'));
        expect(within(screen.getByTestId('home-card-start')).queryByTestId('home-card-menu')).toBeNull();
        expect(screen.queryByTestId('home-hint')).toBeNull();
        expect(tourStore.currentTour()).toBeNull();
    });

    it('Look around starts the tour for this account with what Home knows of the node, and writes nothing', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(newcomer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('home-start-look'));
        expect(tourStore.currentTour()).toMatchObject({ publicKey: ME.publicKey, step: 0, node: { global: false, beans: true } });
        expect(api.saveHomePreferences).not.toHaveBeenCalled();
        // The last step offers no chips any more (DESIGN-home-default-fable.md §2.3): Home already holds the default list.
        expect(tourStore.tourHome()!.chips).toEqual([]);
    });

    it('on global with the showcase on, the tour has the Commons and Ledger preview steps, as the phone\'s does (T5): 8 steps, not 6', async () => {
        const features = { beans: false, escrow: false, enterprises: false, invites: false, decisions: false, guestListingsOnly: true };
        const stepsFor = async (over: Record<string, unknown>) => {
            tourStore.closeTour();
            vi.mocked(api.getHome).mockResolvedValue(fresh(newcomer({ profile: 'global', features: { ...features, ...over } })));
            const view = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            fireEvent.click(await screen.findByTestId('home-start-look'));
            const run = tourStore.currentTour()!;
            view.unmount();
            return { node: run.node, steps: tourSteps('web', run.node) };
        };
        const off = await stepsFor({});
        expect(off.steps.map(s => s.id)).toEqual(['home', 'market', 'map', 'talk', 'top', 'cards']);
        expect(off.node.showcase).toBeFalsy();
        const on = await stepsFor({ showcase: true });
        expect(on.steps.map(s => s.id)).toEqual(['home', 'market', 'map', 'talk', 'commons', 'ledger', 'top', 'cards']);
        expect(on.node).toMatchObject({ global: true, beans: false, showcase: true });
        // The previews' own words: an example, in a local community.
        expect(on.steps.find(s => s.id === 'commons')).toMatchObject({ tab: 'projects', words: TOUR_WORDS.commonsGlobal });
        expect(on.steps.find(s => s.id === 'ledger')).toMatchObject({ tab: 'ledger', words: TOUR_WORDS.ledgerGlobal });
        expect(api.saveHomePreferences).not.toHaveBeenCalled();
    });

    it('Skip on the card: one layout write, the default list less Welcome (nothing added), the record "skipped", the card gone', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(newcomer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('home-start-skip'));
        await waitFor(() => expect(tourWrites()).toEqual([expect.objectContaining({ state: 'skipped' })]));
        expect(layoutWrites().at(-1)).toEqual(HOME_DEFAULT_LIST.filter(id => id !== 'start'));
        await waitFor(() => expect(cardIds()).not.toContain('start'));
        expect(cardIds()).toEqual(expect.arrayContaining(['market', 'community']));
    });

    it('Done made on another tab is applied as Home opens: Welcome goes and nothing is added, the record says "done"', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(newcomer()));
        const view = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('home-start-look'));
        expect(layoutWrites()).toEqual([]);
        view.unmount();
        act(() => { tourStore.endTour('done'); });
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await waitFor(() => expect(tourWrites()).toEqual([expect.objectContaining({ state: 'done' })]));
        expect(layoutWrites().at(-1)).toEqual(HOME_DEFAULT_LIST.filter(id => id !== 'start'));
    });

    it('a tour ended on another device: no card, the starter set; a member with a saved Home sees no change', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(newcomer({ me: { ...newcomer().me!, tour: { v: 1, state: 'done', at: NOW } } as HomeAnswer['me'] })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');
        expect(cardIds()).not.toContain('start');
        expect(cardIds()).toEqual(expect.arrayContaining(['market', 'events']));
        cleanup();
        const saved = answer({ layout: EVERY_CARD as never });
        const { tour: _t, ...me } = saved.me!;
        vi.mocked(api.getHome).mockResolvedValue(fresh({ ...saved, me } as HomeAnswer));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');
        expect(cardIds()).not.toContain('start');
        expect(cardIds()).toEqual(expect.arrayContaining(['beans', 'pulse', 'market']));
    });

    it('a Skip the node did not take is kept in this browser and sent on the next Home open', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(newcomer()));
        vi.mocked(api.saveHomePreferences).mockImplementation(async (_pk, prefs) => {
            if ('tour' in prefs) throw new Error('offline');
            return { success: true, ...prefs } as never;
        });
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('home-start-skip'));
        await waitFor(() => expect(tourStore.pendingTourRecord(ME.publicKey)).toMatchObject({ state: 'skipped' }));
        cleanup();
        vi.mocked(api.saveHomePreferences).mockReset().mockImplementation(async (_pk, prefs) => ({ success: true, ...prefs }) as never);
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await waitFor(() => expect(tourWrites()).toEqual([expect.objectContaining({ state: 'skipped' })]));
        expect(tourStore.pendingTourRecord(ME.publicKey)).toBeNull();
    });

    it('a Skip a node from before the tour refuses (400) is dropped, never sent again at every Home open (review N3)', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(newcomer()));
        vi.mocked(api.saveHomePreferences).mockImplementation(async (_pk, prefs) => {
            if ('tour' in prefs) throw Object.assign(new Error('Only your notification settings and your Home can be saved here'), { status: 400 });
            return { success: true, ...prefs } as never;
        });
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('home-start-skip'));
        await waitFor(() => expect(tourWrites()).toEqual([expect.objectContaining({ state: 'skipped' })]));
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(tourStore.pendingTourRecord(ME.publicKey)).toBeNull();
        // The layout write still ended the card here.
        expect(layoutWrites().at(-1)).not.toContain('start');
    });

    /** A member whose Home is saved and whose tour ended (Done), on another device or long ago. */
    const settled = (state: 'done' | 'skipped') => {
        const a = answer({ layout: { ...EVERY_CARD, cards: EVERY_CARD.cards.filter(c => ['market', 'events'].includes(c.type)), updatedAt: '2026-10-01T00:00:00.000Z' } as never });
        return { ...a, me: { ...a.me!, tour: { v: 1, state, at: NOW } } } as HomeAnswer;
    };

    // Welcome leaves when the tour is taken, at Not now, or seven days after joining (DESIGN-home-default-fable.md §2.3), so
    // Add a card offers it only while it can be drawn: the picker never offers a card it won't show (review B2).
    for (const state of ['done', 'skipped'] as const) {
        it(`tour ${state}, Home saved: Add a card no longer offers Welcome, which could not be drawn`, async () => {
            vi.mocked(api.getHome).mockResolvedValue(fresh(settled(state)));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            expect(cardIds()).not.toContain('start');
            fireEvent.click(screen.getByTestId('home-add-open'));
            await screen.findByTestId('home-add-row-market');
            expect(screen.queryByTestId('home-add-row-start')).toBeNull();
            expect(screen.queryByTestId('home-add-start')).toBeNull();
        });
    }

    it('inside its seven days with the tour not ended, a saved Home without Welcome: Add a card offers it, and it is drawn (review B2)', async () => {
        const a = newcomer({ layout: { ...EVERY_CARD, cards: EVERY_CARD.cards.filter(c => ['market', 'events'].includes(c.type)), updatedAt: '2026-10-01T00:00:00.000Z' } as never });
        vi.mocked(api.getHome).mockResolvedValue(fresh(a));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        fireEvent.click(screen.getByTestId('home-add-open'));
        fireEvent.click(await screen.findByTestId('home-add-start'));
        expect(await screen.findByTestId('home-card-start')).toBeInTheDocument();
        await waitFor(() => expect(layoutWrites().at(-1)).toContain('start'));
    });

    it('the tour never ended: full for seven days, one band from day 8, nothing from day 30, and no card moves for it (W2, core welcomeShape)', async () => {
        const at = (days: number) => newcomer({}, { joinedAt: new Date(Date.now() - days * 86_400_000 - 60_000).toISOString() });
        // Six days in: the full tile.
        vi.mocked(api.getHome).mockResolvedValue(fresh(at(6)));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-welcome-tile')).toHaveAttribute('data-shape', 'full');
        cleanup();
        // Day 8: one band, still first; nothing written.
        vi.mocked(api.getHome).mockResolvedValue(fresh(at(7)));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-welcome-tile')).toHaveAttribute('data-shape', 'band');
        expect(cardIds()[0]).toBe('start');
        expect(api.saveHomePreferences).not.toHaveBeenCalled();
        cleanup();
        // Day 31: no tile and no community welcome; the default list as it was.
        vi.mocked(api.getHome).mockResolvedValue(fresh(at(30)));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        expect(cardIds()).not.toContain('start');
        expect(screen.queryByTestId('home-welcome-row')).toBeNull();
        expect(api.saveHomePreferences).not.toHaveBeenCalled();
    });

    it('who invited them, with Say hello opening a chat with that member; no line when nobody did', async () => {
        const onNavigate = vi.fn();
        vi.mocked(api.getHome).mockResolvedValue(fresh(newcomer({}, { invitedBy: { key: 'ana-key', name: 'Ana' } })));
        render(<HomePage identity={ME} onNavigate={onNavigate} />);
        const card = await screen.findByTestId('home-card-start');
        expect(within(card).getByTestId('home-welcome-invited')).toHaveTextContent('Ana invited you.');
        fireEvent.click(within(card).getByTestId('home-welcome-hello'));
        expect(onNavigate).toHaveBeenCalledWith('messages', 'ana-key');
        expect(within(card).getByTestId('home-welcome-where')).toHaveTextContent("You're in");
        cleanup();
        vi.mocked(api.getHome).mockResolvedValue(fresh(newcomer({}, { invitedBy: null })));
        render(<HomePage identity={ME} onNavigate={onNavigate} />);
        const plain = await screen.findByTestId('home-card-start');
        expect(within(plain).queryByTestId('home-welcome-invited')).toBeNull();
        expect(within(plain).queryByTestId('home-welcome-first')).toBeNull();
    });

    it('an owner alone on a new community: "You\'re the first one here. Invite someone ›", opening Invites', async () => {
        const onNavigate = vi.fn();
        const base = newcomer({}, { invitedBy: null });
        vi.mocked(api.getHome).mockResolvedValue(fresh({ ...base, cards: { ...base.cards, community: { ...base.cards.community!, members: 1 } } } as HomeAnswer));
        render(<HomePage identity={ME} onNavigate={onNavigate} />);
        const card = await screen.findByTestId('home-card-start');
        expect(within(card).getByTestId('home-welcome-first')).toHaveTextContent("You're the first one here.");
        fireEvent.click(within(card).getByTestId('home-welcome-invite'));
        expect(onNavigate).toHaveBeenCalledWith('people-invites');
    });

    // One wording per case on both apps (core home-welcome.ts welcomeFacts; the parity read of D2 against D3, rows 14-16).
    it('on the global community: "You\'re in the global community", the phone\'s sentence, never "You\'re in The global community."', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(newcomer({ profile: 'global' })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-start');
        expect(within(card).getByTestId('home-welcome-where').textContent).toBe("You're in the global community");
    });

    it('an inviter with no name to say: no line at all (§2.3), never "Someone invited you."; and not "the first one here" either', async () => {
        const base = newcomer({}, { invitedBy: { key: 'ana-key', name: null } });
        vi.mocked(api.getHome).mockResolvedValue(fresh({ ...base, cards: { ...base.cards, community: { ...base.cards.community!, members: 1 } } } as HomeAnswer));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-start');
        expect(within(card).queryByTestId('home-welcome-invited')).toBeNull();
        expect(within(card).queryByTestId('home-welcome-first')).toBeNull();
        expect(card.textContent).not.toContain('invited you');
    });

    it('"You\'re the first one here." only where nobody invited them; "Invite someone ›" only where the reader can invite', async () => {
        const onNavigate = vi.fn();
        const alone = (features: Partial<HomeAnswer['features']>, me: Partial<NonNullable<HomeAnswer['me']>> = { invitedBy: null }) => {
            const base = newcomer({}, me);
            return fresh({ ...base, features: { ...base.features, ...features }, cards: { ...base.cards, community: { ...base.cards.community!, members: 1 } } } as HomeAnswer);
        };
        // Someone invited them: whoever did is here too, so the inviter's line, never "the first one here".
        vi.mocked(api.getHome).mockResolvedValue(alone({}, { invitedBy: { key: 'ana-key', name: 'Ana' } }));
        render(<HomePage identity={ME} onNavigate={onNavigate} />);
        let card = await screen.findByTestId('home-card-start');
        expect(within(card).getByTestId('home-welcome-invited')).toHaveTextContent('Ana invited you.');
        expect(within(card).queryByTestId('home-welcome-first')).toBeNull();
        cleanup();

        // Invites off: the sentence stands alone, with no link that can't work.
        vi.mocked(api.getHome).mockResolvedValue(alone({ invites: false }));
        render(<HomePage identity={ME} onNavigate={onNavigate} />);
        card = await screen.findByTestId('home-card-start');
        expect(within(card).getByTestId('home-welcome-first')).toHaveTextContent("You're the first one here.");
        expect(within(card).queryByTestId('home-welcome-invite')).toBeNull();
        cleanup();

        // Only admins invite here, and the node says this reader is no admin: no link.
        vi.mocked(api.myNodeRoleOnce).mockResolvedValue(null);
        vi.mocked(api.getHome).mockResolvedValue(alone({ door: 'admins' }));
        render(<HomePage identity={ME} onNavigate={onNavigate} />);
        card = await screen.findByTestId('home-card-start');
        await pause();
        expect(api.myNodeRoleOnce).toHaveBeenCalled();
        expect(within(card).getByTestId('home-welcome-first')).toBeInTheDocument();
        expect(within(card).queryByTestId('home-welcome-invite')).toBeNull();
        cleanup();

        // The owner: the link, as on the phone.
        vi.mocked(api.myNodeRoleOnce).mockResolvedValue('owner');
        vi.mocked(api.getHome).mockResolvedValue(alone({ door: 'admins' }));
        render(<HomePage identity={ME} onNavigate={onNavigate} />);
        card = await screen.findByTestId('home-card-start');
        fireEvent.click(await within(card).findByTestId('home-welcome-invite'));
        expect(onNavigate).toHaveBeenCalledWith('people-invites');
    });

    it('Take the tour again (the "?"), past Welcome\'s seven days: writes "open", starts at step 1, and adds no card it would not draw', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(settled('done')));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        act(() => { tourStore.askTourAgain(ME.publicKey); });
        await waitFor(() => expect(tourWrites()).toEqual([expect.objectContaining({ state: 'open' })]));
        expect(tourStore.currentTour()).toMatchObject({ publicKey: ME.publicKey, step: 0 });
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(cardIds()).not.toContain('start');
        expect(layoutWrites()).toEqual([]);
    });

    it('Take the tour again (the "?") inside the seven days: writes "open" to the account, puts the card back on top, starts at step 1 (review B4)', async () => {
        const recent = settled('done');
        vi.mocked(api.getHome).mockResolvedValue(fresh({ ...recent, me: { ...recent.me!, joinedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() } } as HomeAnswer));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        expect(cardIds()).not.toContain('start');
        act(() => { tourStore.askTourAgain(ME.publicKey); });
        await waitFor(() => expect(tourWrites()).toEqual([expect.objectContaining({ state: 'open' })]));
        expect(await screen.findByTestId('home-card-start')).toBeInTheDocument();
        expect(cardIds()[0]).toBe('start');
        expect(layoutWrites().at(-1)![0]).toBe('start');
        expect(tourStore.currentTour()).toMatchObject({ publicKey: ME.publicKey, step: 0 });
    });
});

// ── The welcome's row on the web (DESIGN-onboarding-home-landing-fable.md §4.1-§4.5, §5, slice W2) ─────────────────────
describe("W2: the WELCOME TO BEANPOOL! tile and the community's welcome on the web's Home (320 px, 130% text, light and dark)", () => {
    const DAY = 86_400_000;
    /** A member who joined `days` ago in Riverside, never saved a Home, never ended the tour; `community` as the node sends it. */
    const joinedAgo = (days: number, community: Record<string, unknown> = {}, over: Partial<HomeAnswer> = {}, meOver: Partial<NonNullable<HomeAnswer['me']>> = {}) => {
        const a = answer({ layout: null });
        const { tour: _t, ...me } = a.me!;
        return {
            ...a,
            me: { ...me, joinedAt: new Date(Date.now() - days * DAY - 60_000).toISOString(), invitedBy: { key: 'ana-key', name: 'Ana' }, ...meOver },
            cards: { ...a.cards, community: { name: 'Riverside', members: 84, ...community } },
            ...over,
        } as HomeAnswer;
    };
    const tourWrites = () => vi.mocked(api.saveHomePreferences).mock.calls.map(c => c[1] as Record<string, unknown>).filter(p => 'tour' in p).map(p => p.tour as { state: string });
    const layoutWrites = () => vi.mocked(api.saveHomePreferences).mock.calls.map(c => c[1] as Record<string, unknown>).filter(p => 'home.layout' in p).map(p => p['home.layout'] as { cards: { id: string }[]; dismissed: Record<string, string> });
    const WORDS = "G'day and welcome. Market day is Saturday at the hall.\nPost what you grow, make or can lend.";
    let width: { mockRestore: () => void } | null = null;
    /** Home at 320 px with the browser's text at 130%, light or dark. */
    const at320 = (dark: boolean) => {
        document.documentElement.style.fontSize = '130%';
        if (dark) document.documentElement.classList.add('dark', 'dark-theme');
        vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
        width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
            return this.getAttribute('data-testid') === 'home-page' ? 320 : 0;
        });
    };
    beforeEach(() => { tourStore.closeTour(); vi.mocked(api.myNodeRoleOnce).mockReset().mockResolvedValue(null); });
    afterEach(() => {
        width?.mockRestore();
        width = null;
        document.documentElement.style.fontSize = '';
        document.documentElement.classList.remove('dark', 'dark-theme');
    });
    /** What holds the row together at 320 px and 130%: stacked, nothing wider than the column, every line free to wrap. */
    const holdsAt320 = (what: string) => {
        const row = screen.getByTestId('home-welcome-row');
        expect(row, what).toHaveAttribute('data-side', 'false');
        expect(row.className, what).toContain('flex-col');
        expect(screen.getByTestId('home-page')).toHaveAttribute('data-columns', '1');
        // Every element that carries words (a one-glyph × has none to wrap).
        for (const el of Array.from(row.querySelectorAll<HTMLElement>('h2, p, li > span:last-child, button, a'))) {
            const cls = el.className;
            expect(cls, `${what}: ${el.textContent}`).not.toMatch(/\bw-\[\d{3,}px\]|\bmin-w-\[\d{3,}px\]|whitespace-nowrap|truncate/);
            if ((el.textContent ?? '').trim().length > 1) expect(cls, `${what}: ${el.textContent}`).toMatch(/break-words/);
        }
        // Every control is at least 44 px to tap.
        for (const b of Array.from(row.querySelectorAll<HTMLElement>('button, a'))) expect(b.className, `${what}: ${b.textContent}`).toMatch(/min-h-\[(44|48)px\]/);
    };

    for (const dark of [false, true]) {
        const mode = dark ? 'dark' : 'light';

        it(`${mode}: first arrival: the full tile (three things to know, where you are, Show me around, Got it), the community's welcome beside it, stacked, and nothing cut`, async () => {
            at320(dark);
            vi.mocked(api.getHome).mockResolvedValue(fresh(joinedAgo(0, { welcome: WORDS })));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            const tile = await screen.findByTestId('home-welcome-tile');
            expect(cardIds()[0]).toBe('start');
            expect(tile).toHaveAttribute('data-shape', 'full');
            expect(within(tile).getByRole('heading')).toHaveTextContent('Welcome to BeanPool!');
            expect(within(tile).getByTestId('home-welcome-where')).toHaveTextContent("You're in Riverside.");
            expect(within(tile).getAllByRole('listitem').map(li => li.querySelector('span:last-child')!.textContent)).toEqual([
                'Offer something first. Then ask for anything.',
                // The Beans line is the door to How Beans work: it ends with "›" (DESIGN-money-words §2.5), joined to the last word
                // by a no-break space, so the arrow never takes a line of its own and the tile is no taller.
                "Beans keep score: about 40 for an hour's help.\u00a0›",
                'Zero is a good balance: you give as much as you get.',
            ]);
            // The shapes are out of the reader's way, and the fills are the brand's tokens: the same tile in light and dark.
            expect(within(tile).getByTestId('home-welcome-shapes')).toHaveAttribute('aria-hidden', 'true');
            expect(tile.className).toContain('bg-bp-commit-fill');
            expect(screen.getByTestId('home-start-look').className).toContain('bg-bp-gold-fill');
            expect(screen.getByTestId('home-start-look').className).toContain('text-bp-gold-on');
            // Not a card: no "…".
            expect(within(screen.getByTestId('home-card-start')).queryByTestId('home-card-menu')).toBeNull();
            const community = screen.getByTestId('home-welcome-community');
            expect(within(community).getByRole('heading')).toHaveTextContent('From Riverside');
            expect(within(community).getByTestId('home-welcome-invited')).toHaveTextContent('Ana invited you.');
            expect(within(community).getByTestId('home-welcome-community-members')).toHaveTextContent('84 members');
            holdsAt320('first arrival');
            expect(api.saveHomePreferences).not.toHaveBeenCalled();
        });

        it(`${mode}: after Got it: the tile goes (the record "skipped"), the community's welcome stays alone in its place under Needs you, until its own ×`, async () => {
            at320(dark);
            vi.mocked(api.getHome).mockResolvedValue(fresh(joinedAgo(1, { welcome: WORDS }, {}, {}), 'W/"a"'));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            fireEvent.click(await screen.findByTestId('home-start-skip'));
            await waitFor(() => expect(tourWrites()).toEqual([expect.objectContaining({ state: 'skipped' })]));
            await waitFor(() => expect(screen.queryByTestId('home-welcome-tile')).toBeNull());
            expect(cardIds()).not.toContain('start');
            expect(cardIds()[0]).toBe('welcome-from');
            expect(screen.getByTestId('home-welcome-community-words')).toHaveTextContent("G'day and welcome.");
            // Never on the member's list: the layout written by Got it names no such card.
            expect(layoutWrites().at(-1)!.cards.map(c => c.id)).not.toContain('welcome-from');
            holdsAt320('after Got it');
        });

        it(`${mode}: day 8: one band, "Welcome to BeanPool ›" with its ×; the band opens the tile for the visit and writes nothing; the × is Got it`, async () => {
            at320(dark);
            vi.mocked(api.getHome).mockResolvedValue(fresh(joinedAgo(7)));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            const band = await screen.findByTestId('home-welcome-tile');
            expect(band).toHaveAttribute('data-shape', 'band');
            expect(screen.getByTestId('home-welcome-band-open')).toHaveTextContent('Welcome to BeanPool ›');
            expect(screen.getByTestId('home-welcome-band-open')).toHaveAccessibleName('Welcome to BeanPool');
            expect(screen.getByTestId('home-welcome-band-x')).toHaveAccessibleName('Put the welcome away');
            // The community's welcome is still beside it: it is the community's, and inside the 30 days.
            expect(screen.getByTestId('home-welcome-community')).toBeInTheDocument();
            holdsAt320('day 8 band');
            fireEvent.click(screen.getByTestId('home-welcome-band-open'));
            expect(screen.getByTestId('home-welcome-tile')).toHaveAttribute('data-shape', 'full');
            expect(api.saveHomePreferences).not.toHaveBeenCalled();
            cleanup();
            vi.mocked(api.getHome).mockResolvedValue(fresh(joinedAgo(7)));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            fireEvent.click(await screen.findByTestId('home-welcome-band-x'));
            await waitFor(() => expect(tourWrites()).toEqual([expect.objectContaining({ state: 'skipped' })]));
            await waitFor(() => expect(screen.queryByTestId('home-welcome-tile')).toBeNull());
        });

        it(`${mode}: the Beans line is the one door on the tile: a tap opens How Beans work, which nothing opens by itself; Got it shuts it`, async () => {
            at320(dark);
            const onNavigate = vi.fn();
            vi.mocked(api.getHome).mockResolvedValue(fresh(joinedAgo(0)));
            render(<HomePage identity={ME} onNavigate={onNavigate} />);
            const door = await screen.findByTestId('home-welcome-how-beans');
            expect(door.textContent).toContain("Beans keep score: about 40 for an hour's help.");
            expect(within(screen.getByTestId('home-welcome-tile')).getAllByRole('button').filter(b => b.closest('li'))).toEqual([door]);
            expect(screen.queryByTestId('how-beans-sheet')).toBeNull();
            fireEvent.click(door);
            const sheet = screen.getByRole('dialog', { name: 'How Beans work' });
            expect(within(sheet).getAllByTestId(/^how-beans-(record|hour|held|below|offer|commons)$/).map(el => el.getAttribute('data-testid')))
                .toEqual(['how-beans-record', 'how-beans-hour', 'how-beans-held', 'how-beans-below', 'how-beans-offer', 'how-beans-commons']);
            expect(sheet.textContent).toContain('About 40 Beans for an hour\'s help.');
            fireEvent.click(within(sheet).getByRole('button', { name: 'Got it' }));
            expect(screen.queryByTestId('how-beans-sheet')).toBeNull();
            // Reading it, or not, writes nothing: no step to get past.
            expect(api.saveHomePreferences).not.toHaveBeenCalled();
            fireEvent.click(door);
            fireEvent.click(screen.getByTestId('how-beans-more'));
            expect(onNavigate).toHaveBeenCalledWith('guide', 'how-it-works');
            expect(screen.queryByTestId('how-beans-sheet')).toBeNull();
        });

        it(`${mode}: where the community has no deals the card leaves "Held in trust." out; with no Beans there is no door`, async () => {
            at320(dark);
            const base = joinedAgo(0);
            vi.mocked(api.getHome).mockResolvedValue(fresh({ ...base, features: { ...base.features, escrow: false } } as HomeAnswer));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            fireEvent.click(await screen.findByTestId('home-welcome-how-beans'));
            expect(screen.queryByTestId('how-beans-held')).toBeNull();
            expect(screen.getByTestId('how-beans-below')).toBeInTheDocument();
            cleanup();
            vi.mocked(api.getHome).mockResolvedValue(fresh({ ...base, features: { ...base.features, beans: false } } as HomeAnswer));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-welcome-tile');
            expect(screen.queryByTestId('home-welcome-how-beans')).toBeNull();
        });

        it(`${mode}: day 31: no tile, no band, no community welcome; the Home is the member's own`, async () => {
            at320(dark);
            vi.mocked(api.getHome).mockResolvedValue(fresh(joinedAgo(30, { welcome: WORDS })));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            expect(screen.queryByTestId('home-welcome-row')).toBeNull();
            expect(cardIds()).not.toContain('start');
            expect(cardIds()).not.toContain('welcome-from');
            expect(document.body.textContent).not.toContain("G'day and welcome.");
            // The community card's "Riverside's welcome ›" (core communityWelcomeAgainLine, the phone's since S7) opens the owners'
            // words in place and folds them again; it writes nothing.
            const again = within(screen.getByTestId('home-card-community')).getByTestId('home-community-welcome-again');
            expect(again).toHaveTextContent("Riverside's welcome ›");
            expect(again).toHaveAttribute('aria-expanded', 'false');
            expect(again.className).toMatch(/break-words/);
            expect(again.className).toMatch(/min-h-\[44px\]/);
            fireEvent.click(again);
            expect(again).toHaveAttribute('aria-expanded', 'true');
            const words = screen.getByTestId('home-community-welcome-words');
            expect(words.textContent).toBe(WORDS);
            expect(words).toHaveAttribute('dir', 'auto');
            fireEvent.click(again);
            expect(screen.queryByTestId('home-community-welcome-words')).toBeNull();
            expect(api.saveHomePreferences).not.toHaveBeenCalled();
        });

        it(`${mode}: Beans off: the first line alone where a local community has no Beans; on the global community its own two lines`, async () => {
            at320(dark);
            const off = joinedAgo(0);
            vi.mocked(api.getHome).mockResolvedValue(fresh({ ...off, features: { ...off.features, beans: false } } as HomeAnswer));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            let tile = await screen.findByTestId('home-welcome-tile');
            expect(within(tile).getAllByRole('listitem').map(li => li.getAttribute('data-testid'))).toEqual(['home-welcome-fact-swap']);
            expect(tile.textContent).not.toMatch(/Beans keep score|Zero is a good balance/);
            holdsAt320('Beans off');
            cleanup();
            vi.mocked(api.getHome).mockResolvedValue(fresh(joinedAgo(0, {}, { profile: 'global', features: { beans: false, escrow: false, enterprises: false, invites: false, decisions: false, guestListingsOnly: true } })));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            tile = await screen.findByTestId('home-welcome-tile');
            expect(within(tile).getAllByRole('listitem').map(li => li.querySelector('span:last-child')!.textContent)).toEqual([
                'Meet people and find a community near you.',
                'No Beans here. Trading in Beans happens in local communities.',
            ]);
            expect(within(tile).getByTestId('home-welcome-where').textContent).toBe("You're in the global community");
        });

        it(`${mode}: the community's welcome written: the owners' words as they wrote them, line breaks kept, in their own direction, never translated`, async () => {
            at320(dark);
            vi.mocked(api.getHome).mockResolvedValue(fresh(joinedAgo(0, { welcome: WORDS })));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            const words = await screen.findByTestId('home-welcome-community-words');
            expect(words.textContent).toBe(WORDS);
            expect(words.className).toContain('whitespace-pre-line');
            expect(words).toHaveAttribute('dir', 'auto');
            // Nobody is asked to write what is written.
            expect(screen.queryByTestId('home-welcome-community-write')).toBeNull();
            expect(api.myNodeRoleOnce).not.toHaveBeenCalled();
            holdsAt320('written');
        });

        it(`${mode}: none written: an owner is asked to write it in Settings; a member is not; a server from before the setting asks nobody`, async () => {
            at320(dark);
            vi.mocked(api.myNodeRoleOnce).mockResolvedValue('owner');
            vi.mocked(api.getHome).mockResolvedValue(fresh(joinedAgo(0, { welcome: null })));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            const write = await screen.findByTestId('home-welcome-community-write');
            expect(write).toHaveTextContent("Write your community's welcome ›");
            expect(write).toHaveAttribute('href', '/settings#from=pwa');
            expect(screen.queryByTestId('home-welcome-community-words')).toBeNull();
            // The inviter's line and the count alone (§4.1: "No owner's words yet: the inviter line and the count alone").
            expect(screen.getByTestId('home-welcome-invited')).toHaveTextContent('Ana invited you.');
            expect(screen.getByTestId('home-welcome-community-members')).toHaveTextContent('84 members');
            holdsAt320('not written, owner');
            cleanup();
            vi.mocked(api.myNodeRoleOnce).mockResolvedValue('admin');
            vi.mocked(api.getHome).mockResolvedValue(fresh(joinedAgo(0, { welcome: null })));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-welcome-community');
            await pause();
            expect(screen.queryByTestId('home-welcome-community-write')).toBeNull();
            cleanup();
            vi.mocked(api.myNodeRoleOnce).mockReset().mockResolvedValue('owner');
            vi.mocked(api.getHome).mockResolvedValue(fresh(joinedAgo(0)));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-welcome-community');
            await pause();
            expect(screen.queryByTestId('home-welcome-community-write')).toBeNull();
            expect(api.myNodeRoleOnce).not.toHaveBeenCalled();
        });

        it(`${mode}: after its ×: kept on the account as one more dismissed entry, gone here at once while the tile stays, and gone on the next open`, async () => {
            at320(dark);
            vi.mocked(api.getHome).mockResolvedValue(fresh(joinedAgo(0, { welcome: WORDS })));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            const x = await screen.findByTestId('home-welcome-community-x');
            // Named as the phone names it (core COMMUNITY_WELCOME_CARD_WORDS.away), and kept under the phone's key (slice S7).
            expect(x).toHaveAccessibleName('Put this welcome away');
            fireEvent.click(x);
            await waitFor(() => expect(layoutWrites().at(-1)?.dismissed).toEqual({ [COMMUNITY_WELCOME_DISMISSED_KEY]: expect.any(String) }));
            // The cards are the newcomer's default list, untouched (Welcome still on it).
            expect(layoutWrites().at(-1)!.cards.map(c => c.id)).toEqual(HOME_DEFAULT_LIST);
            expect(screen.queryByTestId('home-welcome-community')).toBeNull();
            expect(screen.getByTestId('home-welcome-tile')).toBeInTheDocument();
            expect(tourWrites()).toEqual([]);
            // Its words are not lost: the community card's line opens them again (the phone's rule, §4.2).
            expect(within(screen.getByTestId('home-card-community')).getByTestId('home-community-welcome-again')).toHaveTextContent("Riverside's welcome ›");
            // Focus goes to the first heading left, never to the page's <body>.
            await waitFor(() => expect(document.activeElement?.tagName).toBe('H2'));
            cleanup();
            // Another device, the next open: the account's layout carries the ×.
            const saved = joinedAgo(0, { welcome: WORDS }, { layout: { v: 2, cards: HOME_DEFAULT_LIST.map(id => ({ id, type: id })), dismissed: { [COMMUNITY_WELCOME_DISMISSED_KEY]: NOW }, updatedAt: NOW } as never });
            vi.mocked(api.getHome).mockResolvedValue(fresh(saved));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-welcome-tile');
            expect(screen.queryByTestId('home-welcome-community')).toBeNull();
        });
    }

    it('Arrange: the welcome\'s row keeps its place, goes quiet and has no arrows; the cards around it still move', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(joinedAgo(0, { welcome: WORDS })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-welcome-tile');
        openArrange();
        expect(await screen.findByTestId('card-body-start')).toHaveAttribute('data-quiet', 'true');
        expect(screen.queryByTestId('home-arrange-up-start')).toBeNull();
        expect(screen.queryByTestId('home-arrange-down-start')).toBeNull();
        expect(screen.getByTestId('home-arrange-up-market')).toBeInTheDocument();
        expect(cardIds()[0]).toBe('start');
    });

    it('a visitor or a suspended member sees neither part', async () => {
        const suspended = joinedAgo(0, { welcome: WORDS }, {}, { standing: 'suspended' });
        vi.mocked(api.getHome).mockResolvedValue(fresh(suspended));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-page');
        await pause();
        expect(screen.queryByTestId('home-welcome-row')).toBeNull();
        expect(document.body.textContent).not.toContain("G'day and welcome.");
    });
});

describe('Save this search to Home from the Market: the saved search\'s dialog opens filled in, or Home says why not (Marty, 7 Oct)', () => {
    const EGGS = { q: 'eggs', kind: 'offer' as const, category: 'food', km: 5 as const };
    const withArea = () => answer({ me: { ...answer().me!, area: { lat: -28.55, lng: 153.5 } } });
    const posts = (log: string[]) => log.filter(l => l === 'POST').length;

    it('opens the dialog with the Market\'s words, Offers, Food and 5 km; Add to Home puts the search first, once taken', async () => {
        const node = nodeKeeping(withArea(), v2(['market', 'events']));
        const taken = vi.fn();
        render(<HomePage identity={ME} onNavigate={vi.fn()} saveSearch={EGGS} onSaveSearchTaken={taken} />);
        const dialog = await screen.findByTestId('home-settings-dialog');
        expect(taken).toHaveBeenCalledTimes(1);
        expect((within(dialog).getByTestId('home-settings-q') as HTMLInputElement).value).toBe('eggs');
        expect(within(within(dialog).getByTestId('home-settings-kind')).getByRole('button', { pressed: true })).toHaveTextContent('Offers');
        expect((within(dialog).getByTestId('home-settings-category') as HTMLSelectElement).value).toBe('food');
        expect(within(within(dialog).getByTestId('home-settings-km')).getByRole('button', { pressed: true })).toHaveTextContent('5 km');
        expect(within(dialog).getByTestId('home-settings-submit')).toHaveTextContent('Add to Home');
        expect(posts(node.log)).toBe(0);
        fireEvent.click(within(dialog).getByTestId('home-settings-submit'));
        await pause(100);
        expect(posts(node.log)).toBe(1);
        expect(node.account().cards[0]).toMatchObject({ type: 'search', settings: EGGS });
        expect(cardIds()[0]).toMatch(/^search-/);
        expect(screen.queryByTestId('home-save-search-note')).toBeNull();
    });

    it('Cancel adds nothing and sends nothing', async () => {
        const node = nodeKeeping(withArea(), v2(['market', 'events']));
        render(<HomePage identity={ME} onNavigate={vi.fn()} saveSearch={EGGS} onSaveSearchTaken={vi.fn()} />);
        const dialog = await screen.findByTestId('home-settings-dialog');
        // Escape is heard by a listener the dialog adds in an effect, the one that moves focus into its heading
        // (components/dialog-focus.ts). Wait for that focus: on a busy CI runner the dialog was found before the effect
        // ran, the key went unheard and the dialog stayed (#1961, 15 Oct).
        await waitFor(() => expect(within(dialog).getByRole('heading', { level: 2 })).toHaveFocus());
        fireEvent.keyDown(dialog, { key: 'Escape' });
        await pause(100);
        expect(screen.queryByTestId('home-settings-dialog')).toBeNull();
        expect(posts(node.log)).toBe(0);
        expect(cardIds().some(id => id.startsWith('search-'))).toBe(false);
    });

    it('the same search on Home already: no dialog, no second copy, and Home says so', async () => {
        const node = nodeKeeping(withArea(), v2(['market'], AT, [{ id: 'search-k7mq', type: 'search', settings: { ...EGGS, q: 'Eggs' } }]));
        render(<HomePage identity={ME} onNavigate={vi.fn()} saveSearch={EGGS} onSaveSearchTaken={vi.fn()} />);
        expect(await screen.findByTestId('home-save-search-note')).toHaveTextContent('"eggs" is on your Home already.');
        expect(screen.getByTestId('home-live')).toHaveTextContent('"eggs" is on your Home already.');
        expect(screen.queryByTestId('home-settings-dialog')).toBeNull();
        expect(posts(node.log)).toBe(0);
        fireEvent.click(screen.getByRole('button', { name: 'Close this note' }));
        expect(screen.queryByTestId('home-save-search-note')).toBeNull();
    });

    it('five searches there: no dialog and no silent no, Home says how to make room', async () => {
        const five = ['a', 'b', 'c', 'd', 'e'].map(k => ({ id: `search-${k}aaa`, type: 'search', settings: { q: k, kind: 'any' } }));
        const node = nodeKeeping(answer(), v2(['market'], AT, five));
        render(<HomePage identity={ME} onNavigate={vi.fn()} saveSearch={EGGS} onSaveSearchTaken={vi.fn()} />);
        expect(await screen.findByTestId('home-save-search-note')).toHaveTextContent('Home holds 5 saved searches. Remove one, then save "eggs" again.');
        expect(screen.queryByTestId('home-settings-dialog')).toBeNull();
        expect(posts(node.log)).toBe(0);
    });
});

describe("the Distance setting's centre goes to /api/home only as precisely as Home measures from it (N5, review of #2363)", () => {
    // The centre a member picked in the Market's Distance, as this browser keeps it (lib/geo saveRadiusSettings).
    const pick = (lat: number, lng: number, radiusKm: number) =>
        localStorage.setItem(RADIUS_STORAGE_KEY, JSON.stringify({ lat, lng, radiusKm, label: `${radiusKm}km radius` }));
    const sent = (n: number) => { const p = vi.mocked(api.getHome).mock.calls[n][0]!; return [p.lat, p.lng]; };
    const search = (km: number) => ({ id: 'search-k7mq', type: 'search', settings: { q: 'eggs', kind: 'any', km } });
    /** This browser's copy of Home, with `layout` as its list. */
    const keptHere = (layout: ReturnType<typeof v2>) =>
        writeCachedHome(homeCacheKey(ME.publicKey), { etag: null, answer: answer({ layout: layout as never }), layout: layout as never, layoutUnsaved: false, savedAt: 1 });

    it.each([
        [10, [-28.61, 153.6]],
        [5, [-28.612, 153.599]],
        [0.5, [-28.6123, 153.5988]],
    ])('a %s km setting: the centre goes as the Market sends it, never its nine decimals', async (radiusKm, want) => {
        pick(-28.612345678, 153.598765432, radiusKm);
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');
        expect(sent(0)).toEqual(want);
        // The Market's and the Map's own rule (lib/listings-near nearRead), not a second one.
        const market = nearRead({ nearbyListings: { radiusKm: 250 }, setting: loadRadiusSettings(), area: null, visitor: false })!;
        expect(sent(0)).toEqual([market.lat, market.lng]);
    });

    it('a centre picked past the date line goes as a longitude the node takes (the home route refuses one past 180)', async () => {
        pick(-21.2, 184.8, 10);
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');
        expect(sent(0)).toEqual([-21.2, -175.2]);
    });

    it('the list kept here holds a 1 km saved search: the first read goes as precisely as that search needs', async () => {
        pick(-28.612345678, 153.598765432, 10);
        const layout = v2(['market'], AT, [search(1)]);
        await keptHere(layout);
        nodeKeeping(answer(), layout);
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await waitFor(() => expect(api.getHome).toHaveBeenCalled());
        expect(sent(0)).toEqual([-28.612, 153.599]);
    });

    it('a saved search no closer than the setting changes nothing', async () => {
        pick(-28.612345678, 153.598765432, 10);
        const layout = v2(['market'], AT, [search(25)]);
        await keptHere(layout);
        nodeKeeping(answer(), layout);
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await waitFor(() => expect(api.getHome).toHaveBeenCalled());
        expect(sent(0)).toEqual([-28.61, 153.6]);
    });

    it('no list known yet: the first read goes by the setting; the answer holds a 1 km saved search, so one more read goes as precisely as it needs', async () => {
        pick(-28.612345678, 153.598765432, 10);
        nodeKeeping(answer(), v2(['market'], AT, [search(1)]));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');
        expect(sent(0)).toEqual([-28.61, 153.6]);
        await waitFor(() => expect(api.getHome).toHaveBeenCalledTimes(2));
        expect(sent(1)).toEqual([-28.612, 153.599]);
        await pause(100);
        expect(api.getHome).toHaveBeenCalledTimes(2);
    });
});

describe('on a wide screen the cards stand in two or three columns, in the saved order (DESIGN-home-wide-and-content-fable.md D1, slice W2)', () => {
    /** The page's width inside its gutters, as a browser lays it out (jsdom lays nothing out): what Home counts its columns from. */
    let width = 0;
    let resized: Array<() => void> = [];
    let measured: { mockRestore(): void } | null = null;
    beforeEach(() => {
        width = 0;
        resized = [];
        measured = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
            return this.getAttribute('data-testid') === 'home-page' ? width : 0;
        });
        vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { resized.push(cb); } observe() {} disconnect() {} });
    });
    afterEach(() => {
        measured?.mockRestore();
        backToEnglish();
        vi.mocked(api.getCommunityMe).mockImplementation(async () => ({ probation: { rules: 'ordinary', keptPosts: 0, ageEndsAt: null } }) as never);
    });

    const NEEDS = { items: [{ kind: 'deal' as const, count: 1, accent: true, label: 'A deal is waiting for you: Sourdough', target: { to: 'deal' as const, postId: 'p2', txId: 't1' } }] };
    const grid = () => screen.getByTestId('home-grid');
    const columns = () => grid().style.gridTemplateColumns;
    const span = (id: string) => screen.getByTestId(`home-card-${id}`).style.gridColumn;
    async function landAt(w: number, cards: HomeAnswer['cards'] = { needs: NEEDS }) {
        width = w;
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, cards)));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');
    }

    it('a page 1400 px wide: three columns of at most 576 px with 16 px between, centred, tops aligned; still one request', async () => {
        await landAt(1400);
        expect(screen.getByTestId('home-page')).toHaveAttribute('data-columns', '3');
        expect(columns()).toBe('repeat(3, minmax(0, 576px))');
        expect(grid().style.columnGap).toBe('16px');
        expect(grid().style.justifyContent).toBe('center');
        expect(grid().style.alignItems).toBe('start');
        // Never wider than three columns and their gaps: the notes and the Join card above line up with the cards.
        expect(grid().parentElement!.style.maxWidth).toBe('1760px');
        expect(api.getHome).toHaveBeenCalledTimes(1);
    });

    it('a page 800 px wide: two columns', async () => {
        await landAt(800);
        expect(screen.getByTestId('home-page')).toHaveAttribute('data-columns', '2');
        expect(columns()).toBe('repeat(2, minmax(0, 576px))');
        expect(grid().parentElement!.style.maxWidth).toBe('1168px');
    });

    it('a page 360 px wide (a phone): one column, as before', async () => {
        await landAt(360);
        expect(screen.getByTestId('home-page')).toHaveAttribute('data-columns', '1');
        expect(columns()).toBe('repeat(1, minmax(0, 576px))');
        expect(grid().parentElement!.style.maxWidth).toBe('576px');
    });

    it('the saved order at every count; Needs you first and the community card last span the row; every other card is one cell of its own', async () => {
        const orders: string[][] = [];
        for (const w of [360, 800, 1400]) {
            await landAt(w);
            orders.push(cardIds());
            expect(span('needs'), String(w)).toBe('1 / -1');
            expect(span('community'), String(w)).toBe('1 / -1');
            for (const id of cardIds().filter(id => id !== 'needs' && id !== 'community')) expect(span(id), `${id} at ${w}`).toBe('');
            // Each card is the grid's own child: no wrapper that a card with nothing to say would leave behind as an empty cell.
            for (const id of cardIds()) expect(screen.getByTestId(`home-card-${id}`).parentElement, `${id} at ${w}`).toBe(grid());
            cleanup();
        }
        expect(orders[0][0]).toBe('needs');
        expect(orders[0].at(-1)).toBe('community');
        expect(orders[0]).toEqual(['needs', 'tips', 'events', 'market', 'pulse', 'beans', 'community']);
        expect(orders[1]).toEqual(orders[0]);
        expect(orders[2]).toEqual(orders[0]);
    });

    // "Your way back in" (components/OneWayBack.tsx) decides in this browser whether it has anything to say: the node's
    // word that the member has only their 12 words, and the card's own schedule. With nothing to say it takes no cell,
    // where it left one holding only its "…" (445 × 28 px, PR #2411 review).
    const SAFETY = { needs: NEEDS, safety: { words: true as const, signInLinked: false as const } };
    const wordsOnly = () => vi.mocked(api.getCommunityMe).mockImplementation(async () => ({ probation: { rules: 'words', keptPosts: 0, ageEndsAt: null } }) as never);
    /** This browser's record of the card (components/OneWayBack.tsx WayBackHere): put away just now, after its Beans (the answer's 12) were seen. */
    const putAwayHere = () => localStorage.setItem(`beanpool_one_way_back_${ME.publicKey}`, JSON.stringify({ beansAt: Date.now() - 86_400_000, putAwayAt: Date.now() }));

    it('"Your way back in" with nothing to show (put away in this browser, after its Beans were seen) takes no cell, in one, two and three columns', async () => {
        wordsOnly();
        for (const w of [360, 800, 1400]) {
            putAwayHere();
            await landAt(w, SAFETY);
            await pause();
            // Home's answer alone decides (slice D3): `/me` is never asked on Home.
            expect(api.getCommunityMe, String(w)).not.toHaveBeenCalled();
            expect(screen.queryByTestId('home-card-safety'), String(w)).toBeNull();
            expect(cardIds(), String(w)).toEqual(['needs', 'tips', 'events', 'market', 'pulse', 'beans', 'community']);
            // Nothing in the grid but the cards and the notes under the first.
            for (const el of Array.from(grid().children)) expect(el.getAttribute('data-testid') ?? '', String(w)).toMatch(/^home-(card-|hint$|fewer$)/);
            cleanup();
            vi.mocked(api.getCommunityMe).mockClear();
        }
    });

    it('"Your way back in" with something to say is one cell of its own with its "…", as before; put away, its cell goes too', async () => {
        wordsOnly();
        await landAt(1400, SAFETY);
        const card = await screen.findByTestId('one-way-back-landing');
        const cell = screen.getByTestId('home-card-safety');
        expect(cell.parentElement).toBe(grid());
        expect(cell.contains(card)).toBe(true);
        expect(span('safety')).toBe('');
        expect(within(cell).getByTestId('home-card-menu')).toBeInTheDocument();
        expect(cardIds().slice(0, 3)).toEqual(['needs', 'safety', 'tips']);
        const before = Date.now();
        fireEvent.click(within(card).getByRole('button', { name: 'Hide this for now' }));
        expect(screen.queryByTestId('home-card-safety')).toBeNull();
        expect(cardIds().slice(0, 2)).toEqual(['needs', 'tips']);
        // Kept on the account too (slice B2), as the phone's ✕ is, so the phone and every browser count it.
        const safetyAway = () => (savedLayouts().at(-1)?.dismissed as Record<string, string> | undefined)?.safety;
        await waitFor(() => expect(safetyAway()).toBeTruthy());
        expect(Date.parse(safetyAway()!)).toBeGreaterThanOrEqual(before);
    });

    // Slice B2: the phone's ✕ is kept on the account (`home.layout` `dismissed.safety`); the web reads it as its own, so a
    // card put away on the phone isn't asked again here before its next return (the first Beans, 30 days, 90 days).
    it('"Your way back in" put away on the phone (the account\'s layout) is not on the web\'s Home; the first Beans seen after it bring it back', async () => {
        wordsOnly();
        width = 1400;
        const layout = { ...EVERY_CARD, dismissed: { safety: new Date(Date.now() - 60_000).toISOString() }, updatedAt: new Date(Date.now() - 60_000).toISOString() };
        // Beans seen here before that put-away: answered by it.
        localStorage.setItem(`beanpool_one_way_back_${ME.publicKey}`, JSON.stringify({ beansAt: Date.now() - 86_400_000 }));
        nodeV2(answer({}, SAFETY), layout as never);
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        await pause();
        expect(screen.queryByTestId('home-card-safety')).toBeNull();
        cleanup();
        // No Beans seen here yet: the first sight of them, after the phone's put-away, brings it once, with how many.
        localStorage.removeItem(`beanpool_one_way_back_${ME.publicKey}`);
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('one-way-back-landing');
        expect(within(card).getByTestId('one-way-back-text')).toHaveTextContent("You have 12 Beans here now. Keep a way back in, so they don't go if this browser forgets your account.");
    });

    // Slice D3 (DESIGN-home-default-fable.md §2.5): the card is for every member whose 12 words are the only way back
    // (`me.wayBack` 'words'), however they joined, read from Home's answer alone (lib/home-cards.ts wayBackOf). An invited
    // member's answer has no `safety` (the node keeps that for the 12-words door, whose "Add a sign-in" it takes), so their
    // card offers only what works: no sign-in, and not "one way back" (an admin here can set them up again). `/me` is never
    // asked on Home, so the first paint is what it settles on: a MutationObserver from before the first paint sees the card
    // added once and never pulled (the jump PR #2411 fixed).
    const invited = (me: Partial<NonNullable<HomeAnswer['me']>>) => answer({ me: { ...answer().me!, wayBack: 'words', wordsKept: false, invitedBy: null, ...me } as never }, { needs: NEEDS });
    const watchSafety = () => {
        const events: string[] = [];
        const sel = '[data-testid="one-way-back-landing"], [data-testid="home-card-safety"]';
        const hit = (n: Node) => n instanceof Element && (n.matches(sel) || !!n.querySelector(sel));
        const watch = new MutationObserver((records) => {
            for (const r of records) {
                for (const n of Array.from(r.addedNodes)) if (hit(n)) events.push('added');
                for (const n of Array.from(r.removedNodes)) if (hit(n)) events.push('removed');
            }
        });
        watch.observe(document.body, { childList: true, subtree: true });
        return { events, stop: () => watch.disconnect() };
    };

    /** The same member with no Beans yet (a balance of nothing): no first-Beans return to bring the card. */
    const noBeans = (a: HomeAnswer): HomeAnswer => ({ ...a, cards: { ...a.cards, beans: { balance_c: 0, room_c: 20000, tier: 'Resident', activated: false, frozen: false } } });

    it('"Your way back in" for an invited member with no sign-in, 30 days on (core\'s schedule): drawn at the first paint in its one sentence, offering only what works, and nothing moves', async () => {
        const seen = watchSafety();
        try {
            width = 1400;
            nodeV2(noBeans(invited({ joinedAt: '2026-01-01T00:00:00.000Z' })), null);
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            const card = await screen.findByTestId('one-way-back-landing');
            const atFirstPaint = cardIds();
            expect(atFirstPaint.slice(0, 2)).toEqual(['needs', 'safety']);
            expect(within(card).getByTestId('one-way-back-text')).toHaveTextContent('If this browser forgets your account, this is how you get back in.');
            expect(within(card).queryByTestId('add-sign-in')).toBeNull();
            expect(card.textContent).not.toContain('one way back');
            await pause();
            expect(cardIds()).toEqual(atFirstPaint);
            expect(seen.events).toEqual(['added']);
            expect(api.getCommunityMe).not.toHaveBeenCalled();
        } finally {
            seen.stop();
        }
    });

    it('"Your way back in" for an invited member on day one, joined on another device: not on Home (sign-up was its first showing), First steps\' line says it', async () => {
        const seen = watchSafety();
        try {
            width = 1400;
            const joined = new Date(Date.now() - 60_000).toISOString();
            const steps = { joinedAt: joined, firstOffer: false, firstPost: false, photo: false, interests: true, invited: false, area: false, knocked: null, words: false };
            nodeV2(noBeans({ ...invited({ joinedAt: joined }), cards: { ...invited({ joinedAt: joined }).cards, steps } } as HomeAnswer), null);
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            const stepsCard = await screen.findByTestId('home-card-steps');
            await pause();
            expect(screen.queryByTestId('one-way-back-landing')).toBeNull();
            expect(seen.events).toEqual([]);
            expect(within(stepsCard).getByRole('button', { name: 'To do: Keep your 12 words safe' })).toBeInTheDocument();
            expect(api.getCommunityMe).not.toHaveBeenCalled();
        } finally {
            seen.stop();
        }
    });

    // Slice B2: the web's join ending on Safety Backup with its tick not ticked is the web's "Later" (pages/WelcomePage.tsx
    // startWayBackShown), and as after the phone's Later the card is up from the first landing, at the first paint.
    it('"Your way back in" on the first landing after a join here that kept no way back: drawn at the first paint, the one sentence', async () => {
        const seen = watchSafety();
        try {
            width = 1400;
            const joined = new Date(Date.now() - 60_000).toISOString();
            startWayBackShown(ME.publicKey, Date.now() - 30_000);
            nodeV2(noBeans(invited({ joinedAt: joined })), null);
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            const card = await screen.findByTestId('one-way-back-landing');
            expect(cardIds().slice(0, 2)).toEqual(['needs', 'safety']);
            expect(within(card).getByTestId('one-way-back-text')).toHaveTextContent('If this browser forgets your account, this is how you get back in.');
            await pause();
            expect(seen.events).toEqual(['added']);
        } finally {
            seen.stop();
        }
    });

    // Review of #3341: the first Beans and the 90 days go by the balance and an open deal, which Home's answer carries in Your
    // Beans and Your deals, and a member can take either off Home. They are asked with "Your way back in" whatever the list
    // holds (core WAY_BACK_ASKS, lib/home-layout.ts cardsToAsk), and a read with no cards= has them built with it
    // (routes/home-answer.ts withWayBackAsks, test-home 5b). So the web's card decides as core's schedule does with the
    // member's real figures (the phone's rule), at a browser's first landing and the next, and a card taken off stays off.
    // This node builds what a real one builds: the cards asked; with no cards=, the list and the fixed two, and Your Beans
    // and Your deals where "Your way back in" is on the list.
    it('"Your way back in" decides as core\'s schedule does with the real balance and deals, whatever is on Home: Your Beans and Your deals on Home or taken off × a balance or none × an open deal or none × day 10, 31 and 125, at a first landing and the next', async () => {
        width = 1400;
        const DAY = 86_400_000;
        const KEY = `beanpool_one_way_back_${ME.publicKey}`;
        const LINE = 'If this browser forgets your account, this is how you get back in.';
        const FACT = "You have 40 Beans here now. Keep a way back in, so they don't go if this browser forgets your account.";
        const DEAL = { open: 1, waiting: 0, waitingOnMe: null, items: [{ txId: 't9', postId: 'p9', title: 'Sourdough', with: 'Ben', waitsOnMe: false, at: AT }] };
        const got: unknown[] = [];
        const want: unknown[] = [];
        for (const beansOnHome of [true, false]) for (const dealsOnHome of [true, false]) for (const balance_c of [0, 4000]) for (const open of [false, true]) for (const day of [10, 31, 125]) {
            const name = `Your Beans ${beansOnHome ? 'on Home' : 'off'}, Your deals ${dealsOnHome ? 'on Home' : 'off'}, ${balance_c / 100} Beans, ${open ? 'a deal open' : 'no deal'}, day ${day}`;
            const now = Date.now();
            const joinedAt = now - day * DAY;
            // This browser's record: none on days 10 and 31 (sign-up was the first showing: put away at the join); on day 125,
            // put away at the 30 days' return, with Beans first seen here on day 20.
            const here = day === 125 ? { beansAt: joinedAt + 20 * DAY, putAwayAt: joinedAt + 31 * DAY } : null;
            localStorage.removeItem(KEY);
            if (here) localStorage.setItem(KEY, JSON.stringify(here));
            vi.stubGlobal('indexedDB', memoryIndexedDB());
            resetHomeCacheForTest();
            const list = v2(['safety', ...(beansOnHome ? ['beans'] : []), ...(dealsOnHome ? ['deals'] : []), 'market'], new Date(now - 60_000).toISOString());
            const base = invited({ joinedAt: new Date(joinedAt).toISOString() });
            const full = { ...base, cards: { ...base.cards, beans: { balance_c, room_c: 20000, tier: 'Resident', activated: balance_c > 0, frozen: false }, ...(open ? { deals: DEAL } : {}) } } as HomeAnswer;
            const asks: Array<readonly string[] | null> = [];
            vi.mocked(api.getHome).mockImplementation(async (params = {}) => {
                asks.push(params.cards ? [...params.cards] : null);
                const built = params.cards ? [...params.cards]
                    : ['needs', 'community', ...list.cards.map(c => c.id), ...(list.cards.some(c => c.type === 'safety') ? WAY_BACK_ASKS : [])];
                return fresh({ ...full, layout: list as never, cards: Object.fromEntries(Object.entries(full.cards).filter(([id]) => built.includes(id))) });
            });
            // The phone's rule: core's schedule with what the member really has, whatever Home holds.
            const s = wayBackSchedule({ joinedAt, now, kept: false, putAwayAt: here?.putAwayAt ?? joinedAt, beansAt: here?.beansAt ?? (balance_c > 0 ? now : null), balance_c, holds: open });
            const expected = { card: s.show ? (s.why === 'beans' ? FACT : LINE) : 'none', beansDrawn: beansOnHome, dealsDrawn: dealsOnHome && open };
            for (const landing of ['first landing', 'next landing']) {
                const reads = asks.length;
                render(<HomePage identity={ME} onNavigate={vi.fn()} />);
                await screen.findByTestId('home-card-market');
                await waitFor(() => expect(asks.length).toBeGreaterThan(reads));
                await pause();
                const card = screen.queryByTestId('one-way-back-landing');
                got.push([name, landing, {
                    card: card ? within(card).getByTestId('one-way-back-text').textContent : 'none',
                    beansDrawn: !!screen.queryByTestId('home-card-beans'), dealsDrawn: !!screen.queryByTestId('home-card-deals'),
                }]);
                want.push([name, landing, expected]);
                cleanup();
            }
            // A browser with no copy asks with no cards= (the node's own choice); the next landing names both cards.
            got.push([name, 'asked', asks.map(a => a === null ? 'no cards=' : WAY_BACK_ASKS.every(id => a.includes(id)) ? 'Your Beans and Your deals by name' : a.join(','))]);
            want.push([name, 'asked', ['no cards=', 'Your Beans and Your deals by name']]);
        }
        expect(got).toEqual(want);
    });

    it('"I still have my 12 words" on Home: kept on the account (words_kept), and the card and First steps\' line end at once', async () => {
        const steps = { joinedAt: '2026-01-01T00:00:00.000Z', firstOffer: false, firstPost: false, photo: false, interests: true, invited: false, area: false, knocked: null, words: false };
        const a = invited({});
        nodeV2({ ...a, cards: { ...a.cards, steps } } as HomeAnswer, null);
        vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-01-20T00:00:00.000Z'));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('one-way-back-landing');
        expect(within(screen.getByTestId('home-card-steps')).getByRole('button', { name: 'To do: Keep your 12 words safe' })).toBeInTheDocument();
        fireEvent.click(within(card).getByTestId('one-way-back-kept'));
        await waitFor(() => expect(vi.mocked(api.saveHomePreferences).mock.calls.map(c => c[1])).toContainEqual({ words_kept: true }));
        expect(screen.queryByTestId('one-way-back-landing')).toBeNull();
        expect(screen.queryByRole('button', { name: 'To do: Keep your 12 words safe' })).toBeNull();
        vi.mocked(Date.now).mockRestore();
    });

    // Parity with the phone (apps/native/utils/words-kept.ts, resent at its Home landing): before, the web only logged a
    // write that failed, so the account, the phone and the next browser kept saying "not kept".
    it('"I still have my 12 words" the node didn\'t take (offline) is sent again at the next Home landing, then never again', async () => {
        nodeV2(invited({}), null);
        const layoutOnly = vi.mocked(api.saveHomePreferences).getMockImplementation()!;
        let offline = true;
        vi.mocked(api.saveHomePreferences).mockImplementation(async (pk, prefs) => {
            if ('words_kept' in prefs && offline) throw new TypeError('Failed to fetch');
            return layoutOnly(pk, prefs);
        });
        const keptWrites = () => vi.mocked(api.saveHomePreferences).mock.calls.filter(c => (c[1] as { words_kept?: boolean }).words_kept === true).length;
        const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-01-20T00:00:00.000Z'));
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        try {
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            fireEvent.click(within(await screen.findByTestId('one-way-back-landing')).getByTestId('one-way-back-kept'));
            await waitFor(() => expect(keptWrites()).toBe(1));
            await pause();
            expect(keptWrites()).toBe(1);
            cleanup();

            // Back online, the next landing: sent again.
            offline = false;
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            await waitFor(() => expect(keptWrites()).toBe(2));
            cleanup();

            // It landed: the landing after sends nothing.
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            await pause();
            expect(keptWrites()).toBe(2);
        } finally {
            clock.mockRestore();
            warn.mockRestore();
        }
    });

    it('"Your way back in" for a member with a sign-in linked here (wayBack covered): never drawn, and nothing asks `/me`', async () => {
        const seen = watchSafety();
        try {
            await landAt(1400, { needs: NEEDS });
            expect(cardIds()).toEqual(['needs', 'tips', 'events', 'market', 'pulse', 'beans', 'community']);
            nodeV2(answer({ me: { ...answer().me!, wayBack: 'covered' } as never }, { needs: NEEDS }), null);
            cleanup();
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            await pause();
            expect(screen.queryByTestId('home-card-safety')).toBeNull();
            expect(seen.events).toEqual([]);
            expect(api.getCommunityMe).not.toHaveBeenCalled();
        } finally {
            seen.stop();
        }
    });

    it('"Your way back in" with something to say is still drawn in Arrange, in its own cell: arrows on its row, its body quiet; it is not in the strip, and is the same card after Done', async () => {
        wordsOnly();
        await landAt(1400, SAFETY);
        const landing = await screen.findByTestId('one-way-back-landing');
        const cell = screen.getByTestId('home-card-safety');
        const inside = Array.from(landing.querySelectorAll('*'));
        openArrange();
        expect(screen.getByTestId('home-card-safety')).toBe(cell);
        // Its body is the same element in Arrange (A1 review, 4 Nov): nothing in it is unmounted and mounted again.
        expect(within(cell).getByTestId('one-way-back-landing')).toBe(landing);
        expect(inside.filter(el => !el.isConnected)).toEqual([]);
        expect(within(cell).getByTestId('home-arrange-down-safety')).toHaveAccessibleName('Move Your way back in later');
        expect(within(cell).queryByTestId('home-card-menu')).toBeNull();
        expect(within(cell).getByTestId('card-body-safety')).toContainElement(within(cell).getByTestId('one-way-back-landing'));
        expect(within(cell).getByTestId('card-body-safety')).toHaveAttribute('inert');
        expect(screen.queryByTestId('home-arrange-strip-row-safety')).toBeNull();
        doneArrange();
        expect(await screen.findByTestId('one-way-back-landing')).toBe(landing);
        expect(inside.filter(el => !el.isConnected)).toEqual([]);
        expect(screen.getByTestId('home-card-safety')).toBe(cell);
        expect(within(cell).getByTestId('home-card-menu')).toBeInTheDocument();
    });

    // Arrange moves among the cards Home draws, so no press moves something a member can't see; what has nothing to say
    // waits in the strip and keeps its slot in the saved list (DESIGN-home-arrange-in-place-fable.md §2.4).
    it('"Your way back in" with nothing to show waits in the strip in Arrange, says so, and the card above it moves past the next drawn card, leaving the strip\'s slot where it is', async () => {
        wordsOnly();
        putAwayHere();
        width = 1400;
        nodeV2(answer({}, SAFETY), v2(['market', 'safety', 'events', 'pulse']));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-pulse');
        await pause();
        expect(api.getCommunityMe).not.toHaveBeenCalled();
        expect(cardIds()).toEqual(['needs', 'market', 'events', 'pulse', 'community']);
        openArrange();
        expect(cardIds()).toEqual(['needs', 'market', 'events', 'pulse', 'community']);
        expect(screen.getByTestId('home-arrange-strip-row-safety')).toHaveTextContent('Your way back in');
        expect(within(screen.getByTestId('home-arrange-strip')).getByRole('heading', { name: 'Nothing to show now' })).toBeInTheDocument();
        fireEvent.click(screen.getByTestId('home-arrange-down-market'));
        await waitFor(() => expect(savedLayouts().at(-1)!.cards.map(c => c.type)).toEqual(['events', 'safety', 'market', 'pulse']));
        expect(cardIds()).toEqual(['needs', 'events', 'market', 'pulse', 'community']);
    });

    // The answer's `safety` is the node's word that a 12-words joiner has only their words, so a card not yet put away is
    // drawn with the answer. Drawn when a request came back instead, its cell arrived second in the order and every card
    // after Needs you moved to another cell (PR #2411 review). Since D3 Home asks no request for it at all.
    it('"Your way back in" is in the grid with the answer, with its sign-in, and no card moves after', async () => {
        await landAt(1400, SAFETY);
        const cell = screen.getByTestId('home-card-safety');
        expect(cell.parentElement).toBe(grid());
        expect(within(cell).getByTestId('one-way-back-landing')).toBeInTheDocument();
        expect(within(cell).getByTestId('add-sign-in')).toBeInTheDocument();
        const before = cardIds();
        expect(before).toEqual(['needs', 'safety', 'tips', 'events', 'market', 'pulse', 'beans', 'community']);
        await pause();
        expect(cardIds()).toEqual(before);
        expect(screen.getByTestId('home-card-safety')).toBe(cell);
        expect(api.getCommunityMe).not.toHaveBeenCalled();
    });

    it('the one-time hint under the first card spans the row, straight after it in the reading order', async () => {
        await landAt(1400);
        const hint = await screen.findByTestId('home-hint');
        expect(hint.parentElement).toBe(grid());
        expect(hint.style.gridColumn).toBe('1 / -1');
        expect(hint.previousElementSibling).toBe(screen.getByTestId('home-card-needs'));
    });

    // With nothing waiting the node sends no Needs you, so the first card is one cell: a full-row note after it would push
    // the cards after it to the next row and leave the rest of the first row empty (PR #2411 review). jsdom lays nothing
    // out, so these check where the note sits in the page.
    const aboveTheGrid = (note: HTMLElement) => {
        expect(grid().contains(note)).toBe(false);
        expect(note.parentElement).toBe(grid().parentElement);
        expect(note.compareDocumentPosition(grid()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(note.previousElementSibling?.getAttribute('data-testid') ?? '').not.toMatch(/^home-card-/);
        // Only cards in the grid: the first card's row is the first card and the cards after it.
        for (const el of Array.from(grid().children)) expect(el.getAttribute('data-testid') ?? '').toMatch(/^home-card-/);
    };

    it('with no Needs you, the one-time hint stands above the grid at its full width, and the first card keeps its row', async () => {
        await landAt(1400, {});
        const hint = await screen.findByTestId('home-hint');
        expect(cardIds()[0]).toBe('tips');
        aboveTheGrid(hint);
        expect(span('tips')).toBe('');
    });

    it('in one column the hint stays straight under the first card, with or without Needs you, as before', async () => {
        await landAt(360, {});
        const hint = await screen.findByTestId('home-hint');
        expect(hint.parentElement).toBe(grid());
        expect(hint.previousElementSibling).toBe(screen.getByTestId('home-card-tips'));
    });

    it('a page that narrows to one column takes the hint back under the first card', async () => {
        await landAt(1400, {});
        aboveTheGrid(await screen.findByTestId('home-hint'));
        width = 360;
        act(() => { for (const r of resized) r(); });
        expect(screen.getByTestId('home-hint').previousElementSibling).toBe(screen.getByTestId('home-card-tips'));
    });

    it("the hint in the member's language, above the grid and under the first card (pseudo-locale)", async () => {
        await showIn('xx');
        width = 800;
        nodeV2(answer(), null);
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const above = await screen.findByTestId('home-hint');
        aboveTheGrid(above);
        expect(above).toHaveTextContent(xx(HOME_HINT));
        expect(bypassing(above)).toEqual([]);
        cleanup();
        await landAt(1400);
        const hint = await screen.findByTestId('home-hint');
        expect(hint.previousElementSibling).toBe(screen.getByTestId('home-card-needs'));
        expect(hint).toHaveTextContent(xx(HOME_HINT));
        expect(bypassing(hint)).toEqual([]);
    });

    it('side by side, the arrows say earlier and later (up can be left), and move the card in the saved list; the DOM stays in that order', async () => {
        width = 1400;
        nodeV2(answer(), v2(['market', 'events', 'pulse']));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-pulse');
        openArrange();
        expect(screen.getByTestId('home-arrange-up-market')).toHaveAccessibleName('Move New in the Market earlier');
        expect(screen.getByTestId('home-arrange-up-market')).toBeDisabled();
        expect(screen.getByTestId('home-arrange-down-market')).toHaveAccessibleName('Move New in the Market later');
        fireEvent.click(screen.getByTestId('home-arrange-down-market'));
        await waitFor(() => expect(savedLayouts().at(-1)!.cards.map(c => c.type)).toEqual(['events', 'market', 'pulse']));
        expect(cardIds()).toEqual(['events', 'market', 'pulse', 'community']);
        expect(screen.getByTestId('home-live')).toHaveTextContent('New in the Market moved to 2 of 3');
        doneArrange();
        expect(cardIds()).toEqual(['events', 'market', 'pulse', 'community']);
    });

    it('in one column the arrows say up and down', async () => {
        width = 360;
        nodeV2(answer(), v2(['market', 'events', 'pulse']));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-pulse');
        openArrange();
        expect(screen.getByTestId('home-arrange-down-market')).toHaveAccessibleName('Move New in the Market down');
    });

    it('the columns follow the page as it changes width (the window, the sidebar), with no new request', async () => {
        await landAt(1400);
        expect(columns()).toBe('repeat(3, minmax(0, 576px))');
        width = 700;
        act(() => { for (const r of resized) r(); });
        expect(columns()).toBe('repeat(2, minmax(0, 576px))');
        width = 500;
        act(() => { for (const r of resized) r(); });
        expect(columns()).toBe('repeat(1, minmax(0, 576px))');
        expect(api.getHome).toHaveBeenCalledTimes(1);
    });

    it('a browser without ResizeObserver follows the window instead', async () => {
        vi.stubGlobal('ResizeObserver', undefined);
        await landAt(1400);
        expect(columns()).toBe('repeat(3, minmax(0, 576px))');
        width = 800;
        act(() => { window.dispatchEvent(new Event('resize')); });
        expect(columns()).toBe('repeat(2, minmax(0, 576px))');
    });

    it("the visitor's lobby: the Join card above the grid and as wide as it, while loading and after", async () => {
        width = 1400;
        let answerNode!: (r: HomeRead) => void;
        vi.mocked(api.getHome).mockReturnValue(new Promise(r => { answerNode = r; }));
        const visitor = {
            generatedAt: NOW, profile: 'global', welcome: true, me: null, layout: null,
            features: { beans: false, guestListingsOnly: true, exampleListings: true, invites: false },
            cards: {
                market: { items: [{ id: 'p1', type: 'offer', title: 'Seedlings to give away', category: 'garden', photoUrl: null }], total14d: 1, more: false },
                community: { name: null, members: 2310, communities: 38 },
            },
        } as HomeAnswer;
        render(<HomePage identity={null} visitor={{ joinCard: <section data-testid="lobby-join-card">Join BeanPool</section>, beans: false }} onNavigate={vi.fn()} />);
        expect(screen.getByTestId('lobby-join-card').parentElement!.style.maxWidth).toBe('1760px');
        await act(async () => { answerNode(fresh(visitor)); });
        await screen.findByTestId('home-card-community');
        const join = screen.getByTestId('lobby-join-card');
        expect(grid().contains(join)).toBe(false);
        expect(join.parentElement).toBe(grid().parentElement);
        expect(span('community')).toBe('1 / -1');
        expect(span('market')).toBe('');
    });
});

describe('packing cards by height on wide screen (DESIGN-home-layout-fable.md §3.1, slice L1)', () => {
    let width = 0;
    /** The grid's own width, which only a held card's place reads (A2); 0 elsewhere, as before. */
    let gridW = 0;
    let measured: { mockRestore(): void } | null = null;
    let heights: Record<string, number> = {};
    let offsetSpy: ReturnType<typeof vi.spyOn> | null = null;

    beforeEach(() => {
        width = 0;
        gridW = 0;
        heights = {};
        vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
        measured = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
            const testId = this.getAttribute('data-testid');
            return testId === 'home-page' ? width : testId === 'home-grid' ? gridW : 0;
        });
        offsetSpy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
            const testId = this.getAttribute('data-testid');
            if (testId && heights[testId]) return heights[testId];
            return 0;
        });
    });

    afterEach(() => {
        measured?.mockRestore();
        offsetSpy?.mockRestore();
    });

    const NEEDS = { items: [{ kind: 'deal' as const, count: 1, accent: true, label: 'A deal is waiting for you: Sourdough', target: { to: 'deal' as const, postId: 'p2', txId: 't1' } }] };
    const grid = () => screen.getByTestId('home-grid');
    const SAFETY = { needs: NEEDS, safety: { words: true as const, signInLinked: false as const } };

    async function landWithHeights(w: number, h: Record<string, number>, cards: HomeAnswer['cards'] = { needs: NEEDS }) {
        width = w;
        heights = h;
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, cards)));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');
    }

    // DESIGN-home-default-fable.md §6, slice D3: the newcomer's first screen is its first three cards in one column, and side
    // by side on a wide screen (§2.2: "On a desktop the first three land side by side"). First steps stands above the Market
    // since DESIGN-onboarding-home-landing-fable.md §4.1 item 6 (slice S5): core's one default list, both apps. Since slice W2
    // (§5: "On a wide screen the tile takes a whole row of the packed grid") the welcome is a full row, with First steps and
    // the Market side by side under it.
    it("a new member's Home draws Welcome, First steps, Market in order at one, two and three columns", async () => {
        const joined = new Date(Date.now() - 60_000).toISOString();
        const steps = { joinedAt: joined, firstOffer: false, firstPost: false, photo: false, interests: true, invited: false, area: false, knocked: null, words: false };
        const base = answer({ layout: null }, { steps } as HomeAnswer['cards']);
        const { tour: _t, ...me } = base.me!;
        // Invited by Ana, so the community's welcome has something to say and stands beside the tile (W2). A minute in, no Beans
        // yet: Beans seen would bring the 12-words card back at once, with how many (core way-back-schedule.ts, slice B2).
        const newcomer = { ...base, cards: { ...answer().cards, ...base.cards, beans: { balance_c: 0, room_c: 20000, tier: 'Resident', activated: false, frozen: false } }, me: { ...me, joinedAt: joined, wayBack: 'words', invitedBy: { key: 'ana-key', name: 'Ana' } } } as HomeAnswer;
        for (const [w, cols] of [[360, 1], [800, 2], [1400, 3]] as const) {
            width = w;
            heights = { 'home-card-start': 120, 'home-card-market': 200, 'home-card-steps': 160, 'home-card-events': 100, 'home-card-beans': 80, 'home-card-tips': 90, 'home-card-community': 90 };
            vi.mocked(api.getHome).mockResolvedValue(fresh(newcomer));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-community');
            expect(screen.getByTestId('home-page'), String(w)).toHaveAttribute('data-columns', String(cols));
            expect(cardIds().slice(0, 3), String(w)).toEqual(['start', 'steps', 'market']);
            // The 12-words card is not on day one: First steps' line says it (§2.5).
            expect(cardIds(), String(w)).not.toContain('safety');
            if (cols === 1) {
                // One column: the welcome is the column's width as every card is; nothing beside anything.
                expect(screen.getByTestId('home-card-start').style.gridColumn, String(w)).toBe('1 / -1');
                for (const id of ['steps', 'market']) expect(screen.getByTestId(`home-card-${id}`).style.gridColumn, String(w)).toBe('');
                expect(screen.getByTestId('home-welcome-row'), String(w)).toHaveAttribute('data-side', 'false');
            } else {
                // The welcome's row across the grid, BeanPool's tile beside the community's welcome; First steps and the Market
                // side by side under it, on one row.
                await waitFor(() => expect(screen.getByTestId('home-card-start').style.gridColumn).toBe('1 / -1'));
                expect(screen.getByTestId('home-welcome-row'), String(w)).toHaveAttribute('data-side', 'true');
                expect(screen.getByTestId('home-card-steps').style.gridColumn, String(w)).toBe('1');
                expect(screen.getByTestId('home-card-market').style.gridColumn, String(w)).toBe('2');
                const top = (id: string) => Number(screen.getByTestId(`home-card-${id}`).style.gridRow.split(' / ')[0]);
                expect(top('steps'), String(w)).toBeGreaterThan(top('start'));
                expect(top('market'), String(w)).toBe(top('steps'));
            }
            cleanup();
        }
    });

    it('gaps gone at 2 and 3 columns: cards pack under shortest column', async () => {
        await landWithHeights(800, {
            'home-card-needs': 100,
            'home-card-tips': 200,
            'home-card-events': 150,
            'home-card-market': 120,
            'home-card-pulse': 80,
            'home-card-beans': 90,
            'home-card-community': 110,
        });

        expect(grid().style.rowGap).toBe('0px');
        expect(grid().style.gridAutoRows).toBe('4px');

        const tips = screen.getByTestId('home-card-tips');
        const events = screen.getByTestId('home-card-events');
        const market = screen.getByTestId('home-card-market');

        expect(tips.style.gridColumn).toBe('1');
        expect(events.style.gridColumn).toBe('2');
        expect(market.style.gridColumn).toBe('2');
        // Needs (100px: span 29) + note-hint (0px: span 4) start at 1 -> row 34.
        // Events (150px: span 42) -> ends at 34 + 42 = 76.
        expect(market.style.gridRow).toBe('76 / span 34');

        cleanup();

        await landWithHeights(1400, {
            'home-card-needs': 100,
            'home-card-tips': 300,
            'home-card-events': 100,
            'home-card-market': 200,
            'home-card-pulse': 50,
            'home-card-beans': 60,
            'home-card-community': 100,
        });
        expect(grid().style.rowGap).toBe('0px');
        expect(grid().style.gridAutoRows).toBe('4px');
        const pulse = screen.getByTestId('home-card-pulse');
        expect(pulse.style.gridColumn).toBe('2');
        // Needs + note-hint = row 1..34.
        // Events in col 2: span (100) = 29 -> ends at 34 + 29 = 63.
        expect(pulse.style.gridRow).toBe('63 / span 17');
    });

    it('order kept: DOM elements follow saved member order even when packed into different columns', async () => {
        await landWithHeights(800, {
            'home-card-needs': 100,
            'home-card-tips': 200,
            'home-card-events': 150,
            'home-card-market': 120,
            'home-card-pulse': 80,
            'home-card-beans': 90,
            'home-card-community': 110,
        });
        const domIds = Array.from(grid().querySelectorAll('[data-testid^="home-card-"]'))
            .map(e => e.getAttribute('data-testid')?.replace('home-card-', ''))
            .filter(id => id !== 'menu');
        expect(domIds).toEqual(['needs', 'tips', 'events', 'market', 'pulse', 'beans', 'community']);
    });

    it('full-row cards: wait for every column and span 1 / -1', async () => {
        await landWithHeights(800, {
            'home-card-needs': 100,
            'home-card-tips': 200,
            'home-card-events': 150,
            'home-card-market': 120,
            'home-card-pulse': 80,
            'home-card-beans': 90,
            'home-card-community': 110,
        });
        const needs = screen.getByTestId('home-card-needs');
        const community = screen.getByTestId('home-card-community');

        expect(needs.style.gridColumn).toBe('1 / -1');
        expect(needs.style.gridRow).toBe('1 / span 29');

        expect(community.style.gridColumn).toBe('1 / -1');
        // Col 1 bottom: 34 + 54 (tips) + 24 (pulse) = 112.
        // Col 2 bottom: 34 + 42 (events) + 34 (market) + 27 (beans) = 137.
        // Deepest column is 137, so community starts at row 137!
        expect(community.style.gridRow).toBe('137 / span 32');
    });

    it('one column unchanged: does not apply packing styles even when heights are reported', async () => {
        await landWithHeights(360, {
            'home-card-needs': 100,
            'home-card-tips': 200,
            'home-card-events': 150,
            'home-card-market': 120,
            'home-card-pulse': 80,
            'home-card-beans': 90,
            'home-card-community': 110,
        });
        expect(grid().style.gridAutoRows).toBe('');
        const tips = screen.getByTestId('home-card-tips');
        expect(tips.style.gridRow).toBe('');
        expect(tips.style.gridColumn).toBe('');
    });

    it('no-ResizeObserver fallback keeps today\'s grid (gaps and all)', async () => {
        vi.stubGlobal('ResizeObserver', undefined);
        await landWithHeights(800, {
            'home-card-needs': 100,
            'home-card-tips': 200,
            'home-card-events': 150,
            'home-card-market': 120,
            'home-card-pulse': 80,
            'home-card-beans': 90,
            'home-card-community': 110,
        });
        expect(grid().style.gridAutoRows).toBe('');
        expect(grid().style.rowGap).toBe('4px');
        const tips = screen.getByTestId('home-card-tips');
        expect(tips.style.gridRow).toBe('');
        expect(tips.style.gridColumn).toBe('');
    });

    it('safety card when not drawn is skipped by packing and leaves no gap', async () => {
        localStorage.setItem(`beanpool_one_way_back_${ME.publicKey}`, JSON.stringify({ beansAt: Date.now() - 86_400_000, putAwayAt: Date.now() }));
        await landWithHeights(800, {
            'home-card-needs': 100,
            'home-card-safety': 180,
            'home-card-tips': 200,
            'home-card-events': 150,
            'home-card-market': 120,
            'home-card-pulse': 80,
            'home-card-beans': 90,
            'home-card-community': 110,
        }, SAFETY);

        expect(screen.queryByTestId('home-card-safety')).toBeNull();
        const tips = screen.getByTestId('home-card-tips');
        const events = screen.getByTestId('home-card-events');
        expect(tips.style.gridColumn).toBe('1');
        expect(tips.style.gridRow).toBe('34 / span 54');
        expect(events.style.gridColumn).toBe('2');
        expect(events.style.gridRow).toBe('34 / span 42');
    });

    // DESIGN-home-arrange-in-place-fable.md §2.1, §5 slice A1: "a drawn card changing its cell when Arrange opens is a red test,
    // not a tolerance". The strip and the tile are full rows packed after every drawn card, so the community card, which is a
    // full row itself and stands last, is the one card that moves: down, by exactly the strip and the tile.
    it('entering Arrange moves no drawn card to another cell, in two and three columns: the strip and the tile stand after them, the community card below, and Done puts it all back', async () => {
        const stand = (...rest: Array<[string, number]>) => ({
            'home-card-needs': 100, 'home-card-tips': 200, 'home-card-events': 150, 'home-card-market': 120,
            'home-card-pulse': 80, 'home-card-beans': 90, 'home-card-community': 110, 'home-arrange-strip': 220, 'home-arrange-tile': 48,
            ...Object.fromEntries(rest),
        });
        const cells = () => Object.fromEntries(Array.from(grid().children)
            .filter(el => /^home-(card-|hint$|fewer$)/.test(el.getAttribute('data-testid') ?? ''))
            .map(el => [el.getAttribute('data-testid')!, `${(el as HTMLElement).style.gridColumn} | ${(el as HTMLElement).style.gridRow}`]));
        const rows = (testId: string) => {
            const m = /^(\d+) \/ span (\d+)$/.exec(screen.getByTestId(testId).style.gridRow);
            if (!m) throw new Error(`${testId} has no row: ${screen.getByTestId(testId).style.gridRow}`);
            return { start: Number(m[1]), span: Number(m[2]) };
        };
        for (const [w, heights] of [[800, stand()], [1400, stand(['home-card-tips', 300], ['home-card-market', 200], ['home-card-pulse', 50], ['home-card-beans', 60])]] as const) {
            await landWithHeights(w, heights);
            // The one-time hint stands in the grid under Needs you: it is part of what must not move.
            await screen.findByTestId('home-hint');
            const { 'home-card-community': communityOnHome, ...drawnOnHome } = cells();
            expect(Object.keys(drawnOnHome).length, `${w}: the drawn cards and the hint`).toBeGreaterThan(6);
            const homeEnds = rows('home-card-community');

            openArrange();
            const strip = rows('home-arrange-strip');
            const tile = rows('home-arrange-tile');
            const { 'home-card-community': communityInArrange, ...drawnInArrange } = cells();
            // Every drawn card, and the hint, in the very cell it had.
            expect(drawnInArrange, `${w}: no drawn card changed its cell`).toEqual(drawnOnHome);
            // The strip waits for every column, then the tile, then the community card: each a full row, in that order.
            expect(screen.getByTestId('home-arrange-strip').style.gridColumn).toBe('1 / -1');
            expect(screen.getByTestId('home-arrange-tile').style.gridColumn).toBe('1 / -1');
            expect(strip.start, `${w}: the strip starts where the community card did, under the deepest column`).toBe(homeEnds.start);
            expect(tile.start).toBe(strip.start + strip.span);
            expect(rows('home-card-community').start).toBe(tile.start + tile.span);
            expect(communityOnHome).not.toBe(communityInArrange);

            doneArrange();
            expect(screen.queryByTestId('home-arrange-strip')).toBeNull();
            expect(cells(), `${w}: Done leaves every cell as Home had it`).toEqual({ ...drawnOnHome, 'home-card-community': communityOnHome });
            cleanup();
        }
    });

    it('in Arrange the reading order is the drawn cards in the member\'s order, then the strip, the tile and the community card: the strip and tile are never among the cards', async () => {
        await landWithHeights(800, {
            'home-card-needs': 100, 'home-card-tips': 200, 'home-card-events': 150, 'home-card-market': 120,
            'home-card-pulse': 80, 'home-card-beans': 90, 'home-card-community': 110, 'home-arrange-strip': 220, 'home-arrange-tile': 48,
        });
        openArrange();
        const order = Array.from(grid().children).map(el => el.getAttribute('data-testid'));
        // The reading order: the cards in the member's order, then the strip, the tile, and the community card last.
        expect(order.slice(-3)).toEqual(['home-arrange-strip', 'home-arrange-tile', 'home-card-community']);
        expect(order.indexOf('home-card-beans')).toBeLessThan(order.indexOf('home-arrange-strip'));
    });

    // DESIGN-home-arrange-in-place-fable.md §2.2–§2.3, slice A2: the band held on Home goes on as a drag, and the held card is
    // the preview of the drop. jsdom has no layout, so the grid stands at the window's corner and a cell's box is read from
    // its packing: two columns of 376 px (768 px of grid) with 16 px between, 4 px rows.
    it('a band held on Home opens Arrange and goes on as a drag: no drawn card changes its cell, the held card is drawn where the pointer puts it, and release saves the order on screen', async () => {
        gridW = 768;
        await landWithHeights(800, {
            'home-card-needs': 100, 'home-card-tips': 200, 'home-card-events': 150, 'home-card-market': 120,
            'home-card-pulse': 80, 'home-card-beans': 90, 'home-card-community': 110, 'home-arrange-strip': 220, 'home-arrange-tile': 48,
        });
        await screen.findByTestId('home-hint');
        const drawn = () => Object.fromEntries(Array.from(grid().children)
            .filter(el => /^home-(card-(?!community)|hint$)/.test(el.getAttribute('data-testid') ?? ''))
            .map(el => [el.getAttribute('data-testid')!, `${(el as HTMLElement).style.gridColumn} | ${(el as HTMLElement).style.gridRow}`]));
        const box = (testId: string) => {
            const el = screen.getByTestId(testId);
            const m = /^(\d+) \/ span \d+$/.exec(el.style.gridRow);
            if (!m) throw new Error(`${testId} has no row`);
            const x = (Number(el.style.gridColumn) - 1) * (376 + 16);
            const y = (Number(m[1]) - 1) * 4;
            return { x, y, right: x + 376, bottom: y + el.offsetHeight };
        };
        const onHome = drawn();
        expect(box('home-card-beans').x, 'Your Beans stands in the second column').toBe(392);

        vi.useFakeTimers();
        fireEvent.pointerDown(screen.getByTestId('card-band-beans'), { pointerId: 7, isPrimary: true, pointerType: 'mouse', button: 0, clientX: 420, clientY: 445 });
        act(() => { vi.advanceTimersByTime(HOLD_MS); });
        vi.useRealTimers();
        // Arrange is open around the card, already in the hand: no second press.
        expect(screen.getByTestId('home-arrange-bar')).toBeInTheDocument();
        expect(screen.getByTestId('home-card-beans')).toHaveAttribute('data-lifted', 'true');
        const ghost = screen.getByTestId('home-arrange-ghost');
        expect(ghost).toHaveTextContent(/your beans/i);
        expect(ghost).toHaveAttribute('aria-hidden', 'true');
        expect(screen.getByTestId('home-card-beans').style.touchAction).toBe('pan-y');
        expect(screen.getByTestId('card-band-beans').style.touchAction).toBe('');
        // A red test, not a tolerance: no drawn card changed its cell when Arrange opened under the held card.
        expect(drawn()).toEqual(onHome);

        // Pointed over Tips, in the first column: the held card is drawn there, the pointer inside its cell.
        const tips = box('home-card-tips');
        const at = { x: tips.x + 40, y: tips.y + 20 };
        act(() => { fireEvent.pointerMove(window, { pointerId: 7, clientX: at.x, clientY: at.y }); });
        const held = box('home-card-beans');
        expect(at.x >= held.x && at.x <= held.right && at.y >= held.y && at.y <= held.bottom, `the pointer (${at.x}, ${at.y}) is on the held card (${JSON.stringify(held)})`).toBe(true);
        const preview = drawn();

        // Let go: the order saved is the order on screen, and every card stays in the cell the preview showed.
        act(() => { fireEvent.pointerUp(window, { pointerId: 7 }); });
        await waitFor(() => expect(vi.mocked(api.saveHomePreferences)).toHaveBeenCalled());
        const saved = (vi.mocked(api.saveHomePreferences).mock.calls.at(-1)![1]['home.layout'] as unknown as { cards: { type: string }[] }).cards.map(c => c.type);
        const shownOrder = ['beans', 'tips', 'events', 'market', 'pulse'];
        expect(saved.filter(t => shownOrder.includes(t))).toEqual(shownOrder);
        expect(screen.queryByTestId('home-arrange-ghost')).toBeNull();
        expect(screen.getByTestId('home-card-beans')).not.toHaveAttribute('data-lifted');
        await waitFor(() => expect(drawn()).toEqual(preview));
    });

    it('useLayoutEffect does not re-query DOM card heights when card set is unchanged across re-renders', async () => {
        width = 800;
        heights = {
            'home-card-needs': 100,
            'home-card-tips': 200,
            'home-card-events': 150,
            'home-card-market': 120,
            'home-card-pulse': 80,
            'home-card-beans': 90,
            'home-card-community': 110,
        };
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, { needs: NEEDS })));
        const { rerender } = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');

        const callsBefore = offsetSpy?.mock.calls.length ?? 0;
        expect(callsBefore).toBeGreaterThan(0);

        // Re-rendering HomePage without card list changes (e.g. parent render with new callback):
        rerender(<HomePage identity={ME} onNavigate={vi.fn()} />);

        const callsAfter = offsetSpy?.mock.calls.length ?? 0;
        // With stable shownKey memoization, useLayoutEffect does not re-query DOM heights:
        expect(callsAfter).toBe(callsBefore);
    });
});

describe('a card that changes height really re-packs (PR #2748, DESIGN-home-layout-fable.md §3.1)', () => {
    /** A ResizeObserver that delivers as a browser does: only for what changed since it last delivered, then quiet. */
    class WatchingObserver {
        static live = new Set<WatchingObserver>();
        size = new Map<Element, string>();
        constructor(private readonly callback: ResizeObserverCallback) { WatchingObserver.live.add(this); }
        observe(el: Element) { this.size.set(el, ''); }
        unobserve(el: Element) { this.size.delete(el); }
        disconnect() { WatchingObserver.live.delete(this); }
        deliver(): boolean {
            const changed = Array.from(this.size.keys()).filter(el => {
                const now = `${(el as HTMLElement).offsetHeight}x${el.clientWidth}`;
                const was = this.size.get(el);
                this.size.set(el, now);
                return was !== now;
            });
            if (changed.length) this.callback(changed.map(target => ({ target })) as unknown as ResizeObserverEntry[], this as unknown as ResizeObserver);
            return changed.length > 0;
        }
    }

    let width = 0;
    let heights: Record<string, number | (() => number)> = {};
    let cardWidths: Record<string, () => number> = {};
    let spies: { mockRestore(): void }[] = [];
    let offsetReads = 0;
    let commits = 0;

    beforeEach(() => {
        width = 800;
        cardWidths = {};
        offsetReads = 0;
        commits = 0;
        WatchingObserver.live.clear();
        vi.stubGlobal('ResizeObserver', WatchingObserver);
        spies = [
            vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
                const id = this.getAttribute('data-testid') ?? '';
                return id === 'home-page' ? width : cardWidths[id]?.() ?? 0;
            }),
            vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
                offsetReads += 1;
                const h = heights[this.getAttribute('data-testid') ?? ''];
                return typeof h === 'function' ? h() : h ?? 0;
            }),
        ];
    });
    afterEach(() => { spies.forEach(s => s.mockRestore()); });

    const NEEDS = { items: [{ kind: 'deal' as const, count: 1, accent: true, label: 'A deal is waiting for you: Sourdough', target: { to: 'deal' as const, postId: 'p2', txId: 't1' } }] };
    const CARDS = {
        'home-card-needs': 100, 'home-hint': 44, 'home-card-tips': 200, 'home-card-events': 150, 'home-card-market': 120,
        'home-card-pulse': 80, 'home-card-beans': 90, 'home-card-community': 110,
    };
    const card = (id: string) => screen.getByTestId(`home-card-${id}`);
    /** Every observer that has news, once: what a browser does between two paints. */
    const deliverOnce = () => {
        let any = false;
        act(() => { for (const ro of Array.from(WatchingObserver.live)) any = ro.deliver() || any; });
        return any;
    };
    /** Paint after paint until nothing has news, as the browser would. Gives the number of paints it took, capped. */
    const settle = (most = 200) => {
        let rounds = 0;
        while (rounds < most && deliverOnce()) rounds += 1;
        return rounds;
    };

    async function land(cards: HomeAnswer['cards'] = { needs: NEEDS }, h: typeof heights = CARDS) {
        heights = { ...h };
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, cards)));
        render(<Profiler id="home" onRender={() => { commits += 1; }}><HomePage identity={ME} onNavigate={vi.fn()} /></Profiler>);
        await screen.findByTestId('home-card-community');
        settle();
    }

    async function landWithSafety() {
        vi.mocked(api.getCommunityMe).mockImplementation(async () => ({ probation: { rules: 'words', keptPosts: 0, ageEndsAt: null } }) as never);
        await land({ needs: NEEDS, safety: { words: true, signInLinked: false } }, { ...CARDS, 'home-card-safety': 180 });
        await screen.findByTestId('one-way-back-landing');
        settle();
    }

    it('a card that grows after mount takes its new span, and the card under it moves down', async () => {
        await land();
        const tips = card('tips');
        const pulse = card('pulse');
        expect(tips.style.gridRow).toBe('45 / span 54');
        expect(pulse.style.gridColumn).toBe('1');
        expect(pulse.style.gridRow).toBe('99 / span 24');

        heights['home-card-tips'] = 300;
        settle();

        expect(tips.style.gridRow).toBe('45 / span 79');
        // Tips now reaches row 124 and the second column only 121, so the next card goes there.
        expect(pulse.style.gridColumn).toBe('2');
        expect(pulse.style.gridRow).toBe('121 / span 24');
    });

    it('a card that shrinks after mount gives the room back', async () => {
        await land();
        heights['home-card-tips'] = 60;
        settle();
        expect(card('tips').style.gridRow).toBe('45 / span 19');
        // Column 1 is now the shortest, so the next card goes under Tips: no gap under it.
        expect(card('market').style.gridColumn).toBe('1');
        expect(card('market').style.gridRow).toBe('64 / span 34');
    });

    it('two cards reporting in one batch both land, and the second report of a card wins (the stale-ref finding)', async () => {
        await land();
        heights['home-card-tips'] = 240;
        heights['home-card-events'] = 170;
        deliverOnce();
        expect(card('tips').style.gridRow).toBe('45 / span 64');
        expect(card('events').style.gridRow).toBe('45 / span 47');

        const tips = card('tips');
        heights['home-card-tips'] = 280;
        act(() => {
            for (const ro of Array.from(WatchingObserver.live)) ro.deliver();
            heights['home-card-tips'] = 320;
            for (const ro of Array.from(WatchingObserver.live)) ro.deliver();
        });
        expect(tips.style.gridRow).toBe('45 / span 84');
    });

    it('a height that did not change commits nothing', async () => {
        await land();
        const before = commits;
        // The browser reports a width change at the same height: every card is told, and nothing moves.
        for (const ro of Array.from(WatchingObserver.live)) ro.size.forEach((_, el) => ro.size.set(el, 'other'));
        settle();
        expect(commits).toBe(before);
    });

    it('re-packing keeps every card mounted and the DOM in the saved order', async () => {
        await land();
        const before = ['needs', 'tips', 'events', 'market', 'pulse', 'beans', 'community'].map(card);
        heights['home-card-tips'] = 500;
        settle();
        expect(card('market').style.gridColumn).toBe('2');
        expect(['needs', 'tips', 'events', 'market', 'pulse', 'beans', 'community'].map(card)).toEqual(before);
        const order = Array.from(screen.getByTestId('home-grid').children).map(e => e.getAttribute('data-testid'));
        expect(order).toEqual(['home-card-needs', 'home-hint', 'home-card-tips', 'home-card-events', 'home-card-market', 'home-card-pulse', 'home-card-beans', 'home-card-community']);
    });

    it('every packed child is watched: the "One way back" frame re-packs when it grows, with no other change on the page', async () => {
        await landWithSafety();
        const frame = card('safety');
        const start = frame.style.gridRow;
        expect(start).toMatch(/span 49$/);

        heights['home-card-safety'] = 260;
        settle();

        expect(frame.style.gridRow).toBe(start.replace('span 49', 'span 69'));
    });

    it('every packed child is watched: a note that wraps re-packs', async () => {
        await land();
        const hint = screen.getByTestId('home-hint');
        expect(hint.style.gridRow).toBe('30 / span 15');

        heights['home-hint'] = 84;
        settle();

        expect(hint.style.gridRow).toBe('30 / span 25');
        expect(card('tips').style.gridRow).toBe('55 / span 54');
    });

    it('the note stands on the packed row, not 4 px above it (no gap over 20 px under it)', async () => {
        await land();
        expect(screen.getByTestId('home-hint').style.marginTop).toBe('0px');
    });

    it('the "One way back" frame keeps its 12 px outside what is measured, as a HomeCard does', async () => {
        await landWithSafety();
        expect(card('safety').className.split(' ')).toEqual(expect.arrayContaining(['mb-3', '[&>section]:mb-0']));
    });

    it('a change of columns reads every card before the paint: no card has to report for the new widths to land', async () => {
        await land({ needs: NEEDS }, { ...CARDS });
        heights['home-card-tips'] = 260;
        heights['home-hint'] = 84;
        width = 1400;
        // Only the page's own observer has told the page; the cards' observers have not run.
        const page = Array.from(WatchingObserver.live).find(ro => Array.from(ro.size.keys()).some(el => el.getAttribute('data-testid') === 'home-page'))!;
        act(() => { page.deliver(); });

        expect(screen.getByTestId('home-page').dataset.columns).toBe('3');
        expect(screen.getByTestId('home-hint').style.gridRow).toBe('30 / span 25');
        expect(card('tips').style.gridRow).toBe('55 / span 69');
    });

    it('a window resize settles: one commit a step at most, and nothing after it stops', async () => {
        await land();
        const before = commits;
        const steps = 30;
        for (let i = 1; i <= steps; i += 1) {
            width = 800 - i;
            heights['home-card-tips'] = 200 + i * 4;
            heights['home-card-events'] = 150 + i * 4;
            deliverOnce();
        }
        expect(commits - before).toBeLessThanOrEqual(steps * 2);
        const after = commits;
        expect(settle()).toBe(0);
        expect(commits).toBe(after);
        expect(card('tips').style.gridRow).toBe(`45 / span ${Math.ceil((200 + steps * 4 + 16) / 4)}`);
    });

    it('a re-pack that changes the height it measures stops going round: bounded, stood at the taller height, no overlap', async () => {
        // The one way round (lib/home-layout.ts settleHeights): the page's height brings the scrollbar, the scrollbar
        // narrows the cards, and a card crossing `wide` goes the other way. Tall page, Tips short; short page, Tips tall.
        const pageIsTall = () => Number(card('community').style.gridRow.split(' ')[0]) > 160;
        await land({ needs: NEEDS }, { ...CARDS, 'home-card-tips': () => (pageIsTall() ? 200 : 400) });

        const rounds = settle();

        expect(rounds).toBeLessThan(20);
        const span = Number(card('tips').style.gridRow.split('span ')[1]);
        expect(span).toBe(Math.ceil((400 + 16) / 4));
        const commitsThen = commits;
        expect(settle()).toBe(0);
        expect(commits).toBe(commitsThen);
    });

    it('a card crossing `wide` as the scrollbar comes and goes, through its real width: bounded the same way', async () => {
        // Tall page: the scrollbar, 470 px, rows. Short page: no scrollbar, 490 px, tiles, which here are the taller.
        const pageIsTall = () => Number(card('community').style.gridRow.split(' ')[0]) > 160;
        cardWidths = { 'home-card-tips': () => (pageIsTall() ? 470 : 490) };
        await land({ needs: NEEDS }, { ...CARDS, 'home-card-tips': () => (card('tips').dataset.cardWide === 'true' ? 400 : 200) });

        const rounds = settle();

        expect(rounds).toBeLessThan(40);
        expect(Number(card('tips').style.gridRow.split('span ')[1])).toBe(Math.ceil((400 + 16) / 4));
        // It stood at the taller height, so the page stays tall, the scrollbar stays and the card stays narrow: a gap at worst.
        expect(card('tips').dataset.cardWide).toBe('false');
        const commitsThen = commits;
        expect(settle()).toBe(0);
        expect(commits).toBe(commitsThen);
    });

    it('one column measures nothing and keeps nothing: a phone browser runs none of this', async () => {
        width = 360;
        await land();
        expect(screen.getByTestId('home-grid').style.gridAutoRows).toBe('');
        const before = { commits, offsetReads };
        heights['home-card-tips'] = 900;
        for (const ro of Array.from(WatchingObserver.live)) ro.size.forEach((_, el) => ro.size.set(el, 'other'));
        act(() => { for (const ro of Array.from(WatchingObserver.live)) ro.deliver(); });
        expect(commits).toBe(before.commits);
        // The stub's own `deliver` reads each height once; HomeCard adds no read of its own.
        const observed = Array.from(WatchingObserver.live).reduce((n, ro) => n + ro.size.size, 0);
        expect(offsetReads - before.offsetReads).toBe(observed);
        expect(card('tips').style.gridRow).toBe('');
    });
});

describe('Home in the member\'s language: every line a card draws from lib/home-cards.ts and the lines lib keeps', () => {
    const rich = () => answer({ me: { ...answer().me!, joinedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(), probation: {
        onProbation: true, ageEndsAt: null, keptPosts: 0, keptPostsNeeded: 1, limits: { posts: { limit: 3 }, new_dm_recipients: { limit: 10 } }, endsWhen: { hours: 72, keptPosts: 1 },
    } } }, {
        steps: { joinedAt: null, firstOffer: false, firstPost: false, photo: false, interests: false, invited: null, area: false, knocked: null },
        deals: { open: 2, waiting: 1, waitingOnMe: null },
        decide: { open: 1, soonestClosesAt: new Date(Date.now() + 3 * 86_400_000).toISOString(), polls: 2, pollsMore: false },
        joined: { count7d: 5, radiusKm: null, names: [{ callsign: 'Kofi', avatarUrl: null }, { callsign: 'Wren', avatarUrl: null }] },
    });
    /** What members and the node wrote, shown as written (the faces' initials are the callsigns'). The tier is a word of ours. */
    const WRITTEN = ['Seed swap', 'Town Hall', 'Pottery lessons', 'Sourdough', 'Borrow a drill', 'How our LETS started', 'River Folk', 'Mullumbimby', 'Kofi', 'Wren', 'KO', 'WR', 'Ana'];

    afterEach(() => backToEnglish());

    it('in the pseudo-locale no letters a card draws are outside a bracket, but what members and the node wrote', async () => {
        await showIn('xx');
        vi.mocked(api.getHome).mockResolvedValue(fresh(rich()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-decide');
        for (const id of ['steps', 'deals', 'decide', 'joined', 'beans', 'community']) expect(screen.getByTestId(`home-card-${id}`), id).toBeInTheDocument();
        expect(bracketed()).toBeGreaterThan(20);
        expect(bypassing(document.body, { others: WRITTEN })).toEqual([]);
    });

    it('a Decision to forgive a debt on the Decide card is worded from its figures, never its stored English title; a member\'s own title as written (sweep B18 T6)', async () => {
        const closes = new Date(Date.now() + 3 * 86_400_000).toISOString();
        // The stored title is the English copy (here a stale one): the row's figures are what each reader's words come from.
        const decide = { open: 2, soonestClosesAt: closes, polls: 0, pollsMore: false, poll: null, items: [
            { id: 'd-debt', title: 'Forgive a debt of 1 Bean', closesAt: closes, voted: false, effect: 'forgive_debt', params: { owed_c: 15000, repaid_c: 5000 } },
            { id: 'd-roof', title: 'Fix the hall roof', closesAt: closes, voted: true },
        ] };
        const decideRows = () => screen.getAllByTestId('home-decide-item');
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, { decide })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-decide');
        expect(decideRows()[0]).toHaveTextContent('Forgive a debt of 100 Beans');
        expect(decideRows()[0]).toHaveAttribute('aria-label', expect.stringMatching(/^Forgive a debt of 100 Beans · /));
        expect(decideRows()[1]).toHaveTextContent('Fix the hall roof');
        expect(screen.getByTestId('home-card-decide')).not.toHaveTextContent('1 Bean');
        cleanup();

        await showIn('xx');
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, { decide })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-decide');
        expect(card).not.toHaveTextContent('Forgive a debt');
        expect(decideRows()[1]).toHaveTextContent('Fix the hall roof');
        expect(bypassing(card, { others: ['Fix the hall roof'] })).toEqual([]);
    });

    it('a visitor\'s Home in the global lobby, in the pseudo-locale: the find card, the examples, the lobby\'s notes and the town search', async () => {
        await showIn('xx');
        vi.mocked(api.getHome).mockResolvedValue(fresh({
            generatedAt: NOW, profile: 'global', welcome: true, me: null, layout: null,
            features: { beans: false, guestListingsOnly: true, exampleListings: true, invites: false },
            cards: {
                find: { point: 'request', communities: [{ key: 'l', name: 'Lismore', url: 'https://lismore.example.org', memberCount: 12, distanceKm: 12_489 }],
                    communityCount: 10, nearbyPosts: { radiusKm: 25, count: 9, more: false }, watches: null, knock: null, directoryFetchedAt: '2026-10-14T08:00:00.000Z' },
                market: { items: [{ id: 'p1', type: 'offer', title: 'Seedlings to give away', category: 'garden', photoUrl: null, distanceKm: 3 }], total14d: 1, more: false, examples: true },
                events: { items: [{ id: 'e1', title: 'Beach clean', startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(), endsAt: null, place: null, rsvp: null }], radiusKm: null },
                community: { name: null, members: 2310, communities: 38 },
            },
        }));
        render(<HomePage identity={null} visitor={{ joinCard: <section data-testid="lobby-join-card" /> , beans: false }} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-examples');
        expect(bracketed()).toBeGreaterThan(10);
        expect(bypassing(document.body, { others: ['Lismore', 'Seedlings to give away', 'Beach clean'] })).toEqual([]);
    });

    it('in Portuguese from a catalog that has the lines, and in English as before', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(rich()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const beans = await screen.findByTestId('home-card-beans');
        expect(beans).toHaveTextContent('12 Beans · room to spend 200');
        expect(screen.getByTestId('home-card-joined')).toHaveTextContent('Kofi, Wren and 3 more joined this week.');
        expect(screen.getByTestId('home-card-community')).toHaveTextContent('81 members · 23 trades this month.');
        cleanup();
        setLanguage('pt', [{
            'Your Beans': 'Os seus Beans',
            '{n} Bean|{n} Beans': { one: '{n} Bean', other: '{n} Beans' },
            '{amount} · room to spend {room}': '{amount} · pode gastar {room}',
            '{names} and {n} more joined this week.|{names} and {n} more joined this week.': { one: '{names} e mais {n} entraram esta semana.', other: '{names} e mais {n} entraram esta semana.' },
            '{n} member|{n} members': { one: '{n} membro', other: '{n} membros' },
            '{n} trade this month|{n} trades this month': { one: '{n} troca este mês', other: '{n} trocas este mês' },
        }]);
        vi.mocked(api.getHome).mockResolvedValue(fresh(rich()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const pt = await screen.findByTestId('home-card-beans');
        expect(pt).toHaveTextContent('Os seus Beans');
        expect(pt).toHaveTextContent('12 Beans · pode gastar 200');
        expect(screen.getByTestId('home-card-joined')).toHaveTextContent('Kofi, Wren e mais 3 entraram esta semana.');
        expect(screen.getByTestId('home-card-community')).toHaveTextContent('81 membros · 23 trocas este mês.');
    });
});

describe('the web app draws the cards real content (DESIGN-home-wide-and-content-fable.md §2, slice W4)', () => {
    let pageWidth = 0;
    let cardWidth = 0;
    let measured: { mockRestore(): void } | null = null;
    let resized: Array<() => void> = [];

    beforeEach(() => {
        pageWidth = 0;
        cardWidth = 0;
        resized = [];
        measured = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
            const tid = this.getAttribute('data-testid') ?? '';
            if (tid === 'home-page') return pageWidth;
            if (tid.startsWith('home-card-')) return cardWidth;
            return 0;
        });
        vi.stubGlobal('ResizeObserver', class {
            constructor(cb: () => void) { resized.push(cb); }
            observe() {}
            disconnect() {}
        });
    });

    afterEach(() => {
        measured?.mockRestore();
        backToEnglish();
    });

    const W4_CARDS: HomeAnswer['cards'] = {
        deals: {
            open: 2,
            waiting: 1,
            waitingOnMe: { txId: 't1', postId: 'p1', title: 'Sourdough' },
            items: [
                { txId: 't1', postId: 'p1', title: 'Sourdough', with: 'Ana', waitsOnMe: true, at: new Date(Date.now() - 2 * 3600_000).toISOString() },
                { txId: 't2', postId: 'p2', title: 'Mend clothes', with: 'Kofi', waitsOnMe: false, at: new Date(Date.now() - 24 * 3600_000).toISOString() },
            ],
        },
        enterprise: {
            id: 'ent-1',
            name: 'Riverside Ceramics',
            requests: 3,
            others: 1,
            lifecycle: 'ongoing',
            keepers: 3,
            balance_c: 34000,
            month: { trades: 5, in_c: 12000, out_c: 6000 },
            latest: { amount_c: 1200, at: new Date(Date.now() - 2 * 3600_000).toISOString(), kind: 'member', who: 'Ana' },
        },
        decide: {
            open: 1,
            soonestClosesAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
            polls: 1,
            pollsMore: false,
            items: [
                { id: 'dec-1', title: 'Compost bay', closesAt: new Date(Date.now() + 9 * 3600_000).toISOString(), voted: false },
            ],
            poll: { id: 'pol-1', title: 'Market on Sundays?', closesAt: new Date(Date.now() + 48 * 3600_000).toISOString() },
        },
        groups: {
            items: [
                { id: 'g1', kind: 'group', name: 'Garden Group', unread: 4, muted: false, last: { who: 'Ana', at: new Date(Date.now() - 2 * 3600_000).toISOString(), text: 'Who has a ladder?' } },
                { id: 'g2', kind: 'group', name: 'Tool Library', unread: 0, muted: false, last: null },
            ],
            total: 2,
        },
        pulse: {
            items: [
                { id: 'u1', title: 'How our LETS began', thumbnailUrl: 'http://example.com/p1.jpg', platform: 'peertube', callsign: 'River Folk', category: 'commons', url: null, publishedAt: new Date(Date.now() - 3 * 3600_000).toISOString() },
                { id: 'u2', title: 'Why a town needs money', thumbnailUrl: 'http://example.com/p2.jpg', platform: 'youtube', callsign: 'Kofi', category: 'economy', url: null, publishedAt: new Date(Date.now() - 24 * 3600_000).toISOString() },
                { id: 'u3', title: 'Seed saving notes', thumbnailUrl: null, platform: 'peertube', callsign: 'Ana', category: 'garden', url: null, publishedAt: new Date(Date.now() - 48 * 3600_000).toISOString() },
                { id: 'u4', title: 'Local solar harvest', thumbnailUrl: null, platform: 'youtube', callsign: 'Sun Works', category: 'energy', url: null, publishedAt: new Date(Date.now() - 72 * 3600_000).toISOString() },
            ],
        },
        beans: {
            balance_c: -3500,
            room_c: 16500,
            tier: 'Resident',
            activated: true,
            frozen: false,
            month: { trades: 3, in_c: 4000, out_c: 2500, fees_c: 0, more: false },
        },
        community: {
            name: 'Mullumbimby',
            members: 81,
            joined7d: 4,
            tradesThisMonth: 23,
            commonsPot_c: 31000,
            listings: 37,
            eventsSoon: 3,
        },
        market: {
            items: [
                { id: 'm1', type: 'offer', title: 'Garlic', category: 'food', price_c: 800, photoUrl: 'https://example.com/m1.jpg', distanceKm: 2 },
                { id: 'm2', type: 'need', title: 'Ride to Lismore', category: 'rides', price_c: 0, photoUrl: null, distanceKm: 5 },
                { id: 'm3', type: 'offer', title: 'Jam', category: 'food', price_c: 600, photoUrl: 'https://example.com/m3.jpg', distanceKm: 1 },
                { id: 'm4', type: 'offer', title: 'Mend clothes', category: 'skills', price_c: 2000, photoUrl: null, distanceKm: 3 },
            ],
            total14d: 4,
            more: false,
        },
    };

    it('every new field renders across all cards', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, W4_CARDS)));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);

        // Deals
        const deals = await screen.findByTestId('home-card-deals');
        expect(deals).toHaveTextContent('Sourdough · with Ana');
        expect(deals).toHaveTextContent('waiting on you');
        expect(deals).toHaveTextContent('2h ago');
        expect(deals).toHaveTextContent('Mend clothes · with Kofi');
        expect(deals).toHaveTextContent('waiting on them');
        expect(deals).toHaveTextContent('1d ago');
        expect(within(deals).getByRole('button', { name: /All deals/ })).toBeInTheDocument();

        // Enterprise
        const ent = screen.getByTestId('home-card-enterprise');
        expect(ent).toHaveTextContent('Riverside Ceramics · enterprise');
        expect(ent).toHaveTextContent('Balance 340 Beans · 3 keepers');
        expect(ent).toHaveTextContent('This month: 5 trades · 120 in · 60 out');
        expect(ent).toHaveTextContent('Latest: +12 Beans from Ana · 2h ago');
        expect(ent).toHaveTextContent('3 requests to approve');
        expect(ent).toHaveTextContent('and 1 more you keep');
        expect(within(ent).getByRole('button', {
            name: 'Riverside Ceramics · enterprise. Balance 340 Beans · 3 keepers. This month: 5 trades · 120 in · 60 out. Latest: +12 Beans from Ana · 2h ago. 3 requests to approve. Opens the enterprise.',
        })).toBeInTheDocument();

        // Decide
        const decide = screen.getByTestId('home-card-decide');
        expect(decide).toHaveTextContent('Compost bay');
        expect(decide).toHaveTextContent('Not yet');
        expect(decide).toHaveTextContent('Poll: Market on Sundays?');
        expect(within(decide).getByRole('button', { name: /^Decide/ })).toBeInTheDocument();

        // Groups
        const groups = screen.getByTestId('home-card-groups');
        expect(groups).toHaveTextContent('Garden Group · 4 new');
        expect(groups).toHaveTextContent('Ana, 2h ago: Who has a ladder?');
        expect(groups).toHaveTextContent('Tool Library · quiet');

        // Pulse
        const pulse = screen.getByTestId('home-card-pulse');
        expect(pulse).toHaveTextContent('How our LETS began');
        expect(pulse).toHaveTextContent('by River Folk · 3h ago');
        expect(pulse).toHaveTextContent('Why a town needs money');
        expect(pulse).toHaveTextContent('by Kofi · 1d ago');
        expect(pulse).toHaveTextContent('Seed saving notes');
        expect(pulse).toHaveTextContent('by Ana · 2d ago');
        expect(pulse).toHaveTextContent('Local solar harvest');
        expect(pulse).toHaveTextContent('by Sun Works · 3d ago');

        // Beans
        const beans = screen.getByTestId('home-card-beans');
        expect(beans).toHaveTextContent('−35 Beans · room to spend 165');
        expect(beans).toHaveTextContent('This month: 3 trades · 40 in · 25 out');
        expect(beans).toHaveTextContent('Resident');
        expect(within(beans).getByRole('button', {
            name: '−35 Beans · room to spend 165. This month: 3 trades · 40 in · 25 out. Resident. Opens the Ledger.',
        })).toBeInTheDocument();

        // Community
        const comm = screen.getByTestId('home-card-community');
        expect(comm).toHaveTextContent('81');
        expect(comm).toHaveTextContent('4');
        expect(comm).toHaveTextContent('23');
        expect(comm).toHaveTextContent('310');
        expect(comm).toHaveTextContent('37');
        expect(comm).toHaveTextContent('3');
    });

    it('rows under 480 px container width and tiles over', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, W4_CARDS)));

        // Under 480 px: narrow rows
        pageWidth = 360;
        cardWidth = 328;
        const { unmount } = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');

        const marketCardNarrow = screen.getByTestId('home-card-market');
        expect(marketCardNarrow).toHaveAttribute('data-card-wide', 'false');
        // The Market card is picture tiles at every width since slice S8 (DESIGN-onboarding-home-landing-fable.md §4.1 item 5);
        // the other cards keep rows under 480 px.
        expect(within(marketCardNarrow).getByTestId('home-market-items')).toHaveAttribute('data-layout', 'tiles');

        const pulseCardNarrow = screen.getByTestId('home-card-pulse');
        expect(pulseCardNarrow).toHaveAttribute('data-card-wide', 'false');
        expect(within(pulseCardNarrow).getByTestId('home-pulse-items')).toHaveAttribute('data-layout', 'rows');

        const commCardNarrow = screen.getByTestId('home-card-community');
        expect(within(commCardNarrow).getByTestId('home-community-body')).toHaveAttribute('data-layout', 'rows');
        expect(commCardNarrow).toHaveTextContent('81 members · 4 joined this week');
        expect(commCardNarrow).toHaveTextContent('23 trades this month · Commons pot 310 Beans');
        expect(commCardNarrow).toHaveTextContent('37 listings · 3 events coming up');

        unmount();

        // 480 px and over: wide tiles
        pageWidth = 600;
        cardWidth = 544;
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');

        const marketCardWide = screen.getByTestId('home-card-market');
        expect(marketCardWide).toHaveAttribute('data-card-wide', 'true');
        expect(within(marketCardWide).getByTestId('home-market-items')).toHaveAttribute('data-layout', 'tiles');

        const pulseCardWide = screen.getByTestId('home-card-pulse');
        expect(pulseCardWide).toHaveAttribute('data-card-wide', 'true');
        expect(within(pulseCardWide).getByTestId('home-pulse-items')).toHaveAttribute('data-layout', 'tiles');

        const commCardWide = screen.getByTestId('home-card-community');
        expect(within(commCardWide).getByTestId('home-community-body')).toHaveAttribute('data-layout', 'tiles');
        expect(within(commCardWide).getAllByTestId('home-community-tile')).toHaveLength(6);
    });

    it('at 320 px each card text equals before plus the new lines (nothing lost)', async () => {
        pageWidth = 320;
        cardWidth = 288;
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, W4_CARDS)));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');

        // Deals card contains both deal items and All deals link
        const deals = screen.getByTestId('home-card-deals');
        expect(deals).toHaveTextContent('Sourdough · with Ana');
        expect(deals).toHaveTextContent('Mend clothes · with Kofi');
        expect(deals).toHaveTextContent('All deals ›');
        expect(within(deals).getByRole('button', { name: 'All deals' })).toBeInTheDocument();

        // Enterprise card contains name, lifecycle, balance, month, latest, requests
        const ent = screen.getByTestId('home-card-enterprise');
        expect(ent).toHaveTextContent('Riverside Ceramics · enterprise');
        expect(ent).toHaveTextContent('Balance 340 Beans · 3 keepers');
        expect(ent).toHaveTextContent('This month: 5 trades · 120 in · 60 out');
        expect(ent).toHaveTextContent('Latest: +12 Beans from Ana · 2h ago');
        expect(ent).toHaveTextContent('3 requests to approve');

        // Decide card contains decisions, poll, and link
        const decide = screen.getByTestId('home-card-decide');
        expect(decide).toHaveTextContent('Compost bay');
        expect(decide).toHaveTextContent('Poll: Market on Sundays?');
        expect(decide).toHaveTextContent('Decide ›');
        expect(within(decide).getByRole('button', { name: 'Decide' })).toBeInTheDocument();

        // Groups card contains group names, status, and last message lines
        const groups = screen.getByTestId('home-card-groups');
        expect(groups).toHaveTextContent('Garden Group · 4 new');
        expect(groups).toHaveTextContent('Ana, 2h ago: Who has a ladder?');
        expect(groups).toHaveTextContent('Tool Library · quiet');

        // Pulse card contains 4 items with byline and time
        const pulse = screen.getByTestId('home-card-pulse');
        expect(pulse).toHaveTextContent('How our LETS began');
        expect(pulse).toHaveTextContent('by River Folk · 3h ago');
        expect(pulse).toHaveTextContent('Why a town needs money');
        expect(pulse).toHaveTextContent('See all ›');

        // Beans card contains balance, room to spend, month and tier badge
        const beans = screen.getByTestId('home-card-beans');
        expect(beans).toHaveTextContent('−35 Beans · room to spend 165');
        expect(beans).toHaveTextContent('This month: 3 trades · 40 in · 25 out');
        expect(beans).toHaveTextContent('Resident');

        // Community card contains members, joined this week, trades this month, Commons pot, listings, events coming up
        const comm = screen.getByTestId('home-card-community');
        expect(comm).toHaveTextContent('81 members · 4 joined this week');
        expect(comm).toHaveTextContent('23 trades this month · Commons pot 310 Beans');
        expect(comm).toHaveTextContent('37 listings · 3 events coming up');
    });

    it('global community card: 3 figure tiles on wide (members, communities listed, listings); 3 lines on narrow; no fabricated zeroes', async () => {
        const globalAnswer: HomeAnswer = {
            generatedAt: NOW, profile: 'global', welcome: true, me: null, layout: null,
            features: { beans: false, guestListingsOnly: true, exampleListings: true, invites: false },
            cards: {
                find: { point: null, communities: [], communityCount: 38, nearbyPosts: null, watches: null, knock: null, directoryFetchedAt: null },
                market: { items: [], total14d: 0, more: false },
                events: { items: [], radiusKm: null },
                community: { name: null, members: 2310, communities: 38, listings: 42 },
            },
        };

        // Narrow: 3 lines
        pageWidth = 360;
        cardWidth = 320;
        vi.mocked(api.getHome).mockResolvedValue(fresh(globalAnswer));
        const { unmount } = render(<HomePage identity={null} visitor={{ joinCard: null, beans: false }} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');

        const commNarrow = screen.getByTestId('home-card-community');
        expect(within(commNarrow).getByTestId('home-community-body')).toHaveAttribute('data-layout', 'rows');
        expect(commNarrow).toHaveTextContent('2,310 members');
        expect(commNarrow).toHaveTextContent('38 communities listed');
        expect(commNarrow).toHaveTextContent('42 listings');
        expect(commNarrow.textContent).not.toMatch(/joined this week|trades this month|Commons pot|events coming up/);

        unmount();

        // Wide: 3 tiles
        pageWidth = 600;
        cardWidth = 544;
        render(<HomePage identity={null} visitor={{ joinCard: null, beans: false }} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');

        const commWide = screen.getByTestId('home-card-community');
        expect(within(commWide).getByTestId('home-community-body')).toHaveAttribute('data-layout', 'tiles');
        const tiles = within(commWide).getAllByTestId('home-community-tile');
        expect(tiles).toHaveLength(3);
        expect(tiles[0]).toHaveTextContent('2,310');
        expect(tiles[0]).toHaveTextContent('members');
        expect(tiles[1]).toHaveTextContent('38');
        expect(tiles[1]).toHaveTextContent('communities listed');
        expect(tiles[2]).toHaveTextContent('42');
        expect(tiles[2]).toHaveTextContent('listings');
    });

    it('one-member community shows founder line on W3 node at both narrow and wide widths', async () => {
        const soloAnswer = answer({}, {
            community: {
                name: 'New Town',
                members: 1,
                listings: 0,
                tradesThisMonth: 0,
                joined7d: 1,
                eventsSoon: 0,
                commonsPot_c: 0,
            },
        });

        // Narrow (cardWidth 288)
        pageWidth = 320;
        cardWidth = 288;
        vi.mocked(api.getHome).mockResolvedValue(fresh(soloAnswer));
        const { unmount } = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');

        const commNarrow = screen.getByTestId('home-card-community');
        expect(commNarrow).toHaveTextContent("1 member. You're first. Invite someone.");

        unmount();

        // Wide (cardWidth 544)
        pageWidth = 600;
        cardWidth = 544;
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');

        const commWide = screen.getByTestId('home-card-community');
        expect(commWide).toHaveTextContent("1 member. You're first. Invite someone.");
    });

    it('local community card with Beans/escrow off: 4 tiles on wide, 2 lines on narrow; no fabricated zero stats', async () => {
        const noBeansAnswer = answer({}, {
            community: {
                name: 'Mullumbimby',
                members: 81,
                joined7d: 4,
                listings: 37,
                eventsSoon: 3,
            },
        });

        // Narrow (cardWidth 288): 2 lines, no trades or pot
        pageWidth = 320;
        cardWidth = 288;
        vi.mocked(api.getHome).mockResolvedValue(fresh(noBeansAnswer));
        const { unmount } = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');

        const commNarrow = screen.getByTestId('home-card-community');
        expect(within(commNarrow).getByTestId('home-community-body')).toHaveAttribute('data-layout', 'rows');
        expect(commNarrow).toHaveTextContent('81 members · 4 joined this week');
        expect(commNarrow).toHaveTextContent('37 listings · 3 events coming up');
        expect(commNarrow.textContent).not.toMatch(/trades this month|Commons pot/);

        unmount();

        // Wide (cardWidth 544): 4 tiles, no fabricated zero stats
        pageWidth = 600;
        cardWidth = 544;
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');

        const commWide = screen.getByTestId('home-card-community');
        expect(within(commWide).getByTestId('home-community-body')).toHaveAttribute('data-layout', 'tiles');
        const tiles = within(commWide).getAllByTestId('home-community-tile');
        expect(tiles).toHaveLength(4);
        expect(tiles[0]).toHaveTextContent('81');
        expect(tiles[0]).toHaveTextContent('members');
        expect(tiles[1]).toHaveTextContent('4');
        expect(tiles[1]).toHaveTextContent('joined this week');
        expect(tiles[2]).toHaveTextContent('37');
        expect(tiles[2]).toHaveTextContent('listings');
        expect(tiles[3]).toHaveTextContent('3');
        expect(tiles[3]).toHaveTextContent('events coming up');
        expect(commWide.textContent).not.toMatch(/trades this month|Commons pot/);
    });

    it('enterprise card with Beans off shows keeper count without balance', async () => {
        const noBeansEnterprise = answer({}, {
            enterprise: {
                id: 'e1',
                name: 'Local Food Coop',
                lifecycle: 'ongoing',
                keepers: 4,
                requests: 1,
                others: 0,
            },
        });
        vi.mocked(api.getHome).mockResolvedValue(fresh(noBeansEnterprise));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const ent = await screen.findByTestId('home-card-enterprise');
        expect(ent).toHaveTextContent('4 keepers');
        expect(ent).not.toHaveTextContent('Balance');
        expect(within(ent).getByRole('button', {
            name: 'Local Food Coop · enterprise. 4 keepers. 1 request to approve. Opens the enterprise.',
        })).toBeInTheDocument();
    });

    it('deals card shows N open count in header when there are more than three deals', async () => {
        const manyDeals = answer({}, {
            deals: {
                open: 5,
                waiting: 2,
                waitingOnMe: { txId: 't1', postId: 'p1', title: 'Sourdough' },
                items: [
                    { txId: 't1', postId: 'p1', title: 'Sourdough', with: 'Ana', waitsOnMe: true, at: null },
                    { txId: 't2', postId: 'p2', title: 'Mend clothes', with: 'Kofi', waitsOnMe: false, at: null },
                    { txId: 't3', postId: 'p3', title: 'Garlic', with: 'River', waitsOnMe: false, at: null },
                ],
            },
        });
        vi.mocked(api.getHome).mockResolvedValue(fresh(manyDeals));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const deals = await screen.findByTestId('home-card-deals');
        expect(deals).toHaveTextContent('5 open');
        expect(within(deals).getAllByTestId('home-deal-item')).toHaveLength(3);
    });

    it('navigation: listing tile opens listing, group line opens chat, Pulse tile opens Pulse, deal opens deal', async () => {
        pageWidth = 600;
        cardWidth = 544;
        const nav = vi.fn();
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, W4_CARDS)));
        render(<HomePage identity={ME} onNavigate={nav} />);
        await screen.findByTestId('home-card-market');

        // Market listing tile
        const listing = screen.getByRole('button', { name: /Offer, Garlic/ });
        fireEvent.click(listing);
        expect(nav).toHaveBeenCalledWith('marketplace', 'm1');

        // Group line
        const group = screen.getByRole('button', { name: /Garden Group/ });
        fireEvent.click(group);
        expect(nav).toHaveBeenCalledWith('messages', 'g1');

        // Pulse tile
        const pulseTile = screen.getByRole('button', { name: /How our LETS began/ });
        fireEvent.click(pulseTile);
        expect(nav).toHaveBeenCalledWith('pulse', expect.any(String)); // the post's id goes with the tap

        // Deal
        const deal = screen.getByRole('button', { name: /Sourdough · with Ana/ });
        fireEvent.click(deal);
        expect(nav).toHaveBeenCalledWith('marketplace', 'p1', 't1');

        // Decide
        const decide = screen.getByRole('button', { name: /Compost bay/ });
        fireEvent.click(decide);
        // Commons on Decide, where the Decision is (W2 of the 23 Dec 2026 sweep), never its Groups.
        expect(nav).toHaveBeenCalledWith('projects', 'decide');

        // Poll opens Market, accessible name includes closing time and opens the Market
        const poll = screen.getByTestId('home-decide-poll');
        expect(poll).toHaveAccessibleName(/Poll: Market on Sundays\? · .*\. Opens the Market\./);
        fireEvent.click(poll);
        expect(nav).toHaveBeenCalledWith('marketplace', 'pol-1');
    });

    it('images lazy with at most 8 eager across the page', async () => {
        pageWidth = 1400;
        cardWidth = 427;
        // Search card with 4 items with images, plus Market with 2 images, Pulse with 2 images = 8 images
        const cardsWithManyImages: HomeAnswer['cards'] = {
            ...W4_CARDS,
            'search-custom': {
                q: 'bike',
                kind: 'any',
                category: null,
                km: null,
                items: [
                    { id: 's1', type: 'offer', title: 'Bike 1', category: 'transport', photoUrl: 'https://example.com/s1.jpg' },
                    { id: 's2', type: 'offer', title: 'Bike 2', category: 'transport', photoUrl: 'https://example.com/s2.jpg' },
                    { id: 's3', type: 'offer', title: 'Bike 3', category: 'transport', photoUrl: 'https://example.com/s3.jpg' },
                    { id: 's4', type: 'offer', title: 'Bike 4', category: 'transport', photoUrl: 'https://example.com/s4.jpg' },
                    { id: 's5', type: 'offer', title: 'Bike 5', category: 'transport', photoUrl: 'https://example.com/s5.jpg' },
                    { id: 's6', type: 'offer', title: 'Bike 6', category: 'transport', photoUrl: 'https://example.com/s6.jpg' },
                ],
                more: false,
            },
        };
        const layoutWithSearch: HomeLayoutV2 = {
            v: 2,
            cards: [
                { id: 'market', type: 'market' },
                { id: 'pulse', type: 'pulse' },
                { id: 'search-custom', type: 'search', settings: { q: 'bike', kind: 'any' } },
                { id: 'community', type: 'community' },
            ],
            dismissed: {},
            updatedAt: null,
        };
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ layout: layoutWithSearch }, cardsWithManyImages)));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');

        const allImgs = Array.from(document.querySelectorAll('img')).filter(img => !img.closest('[data-testid="lobby-join-card"]'));
        expect(allImgs.length).toBeGreaterThan(8);
        const eagerImgs = allImgs.filter(img => img.getAttribute('loading') === 'eager');
        const lazyImgs = allImgs.filter(img => img.getAttribute('loading') === 'lazy');
        expect(eagerImgs.length).toBe(8);
        expect(lazyImgs.length).toBe(allImgs.length - 8);
    });

    it('Decide card titleAside is constrained and allows wrapping without collapsing heading', async () => {
        const tuesday = new Date(Date.now() + 3 * 86_400_000).toISOString();
        const cardsWithLongDecide: HomeAnswer['cards'] = {
            decide: {
                open: 2,
                soonestClosesAt: tuesday,
                polls: 2,
                pollsMore: false,
                items: [
                    { id: 'dec-1', title: 'Compost bay', closesAt: tuesday, voted: false },
                    { id: 'dec-2', title: 'Solar roof', closesAt: tuesday, voted: false },
                ],
                poll: { id: 'pol-1', title: 'Market on Sundays?', closesAt: tuesday },
            },
        };
        const layout: HomeLayoutV2 = {
            v: 2,
            cards: [{ id: 'decide', type: 'decide' }],
            dismissed: {},
            updatedAt: null,
        };
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ layout }, cardsWithLongDecide)));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        const card = await screen.findByTestId('home-card-decide');
        const heading = within(card).getByRole('heading', { name: 'Decide' });
        expect(heading.className).toContain('break-words');
        expect(heading.className).not.toContain('shrink-0');
        expect(heading.className).not.toContain('min-w-0');
        const asideText = within(card).getByText(/2 Decisions open.*2 polls open/);
        expect(asideText.className).toContain('min-w-0');
        expect(asideText.className).toContain('break-words');
        expect(asideText.className).toContain('text-right');
    });

    describe("Use the phone app: the one-line banner's gating (front doors S4)", () => {
        it('the line opens the whole card as a sheet; Done closes it and the line stays; only the ✕ puts it away', async () => {
            vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ me: { ...answer().me!, firstOffer: true } })));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            const banner = await screen.findByTestId('home-phone-banner');
            expect(banner).toHaveTextContent('Get the phone app');
            // One line: none of the card's words or badges until it is opened.
            expect(within(banner).queryByTestId('store-badges')).toBeNull();
            expect(screen.queryByText('Your account comes with you.')).toBeNull();
            fireEvent.click(screen.getByTestId('home-phone-banner-open'));
            const sheet = screen.getByRole('dialog', { name: 'Use the phone app' });
            expect(within(sheet).getByTestId('store-badges')).toBeInTheDocument();
            expect(within(sheet).getByText('Your account comes with you.')).toBeInTheDocument();
            fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
            expect(screen.queryByRole('dialog', { name: 'Use the phone app' })).toBeNull();
            expect(screen.getByTestId('home-phone-banner')).toBeInTheDocument();
            fireEvent.click(within(screen.getByTestId('home-phone-banner')).getByRole('button', { name: 'Dismiss' }));
            expect(screen.queryByTestId('home-phone-banner')).toBeNull();
            expect(localStorage.getItem(`beanpool_use_phone_app_dismissed_${ME.publicKey}`)).toBe('1');
        });

        it('local profile: a new member does not see the card on day one; member past a week does; member with a post does', async () => {
            const oneDayAgo = new Date(Date.now() - 1 * 86_400_000).toISOString();
            const localNewMember = answer({
                profile: 'local',
                me: {
                    joinedAt: oneDayAgo,
                    isKeeper: false,
                    probation: null,
                    interests: ['arts'],
                    area: null,
                    firstOffer: false,
                    standing: 'member',
                    tour: TOUR_ENDED,
                },
            });
            vi.mocked(api.getHome).mockResolvedValue(fresh(localNewMember));
            const { unmount: unmount1 } = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            expect(screen.queryByTestId('home-phone-banner')).toBeNull();
            unmount1();

            const localPostedMember = answer({
                profile: 'local',
                me: {
                    joinedAt: oneDayAgo,
                    isKeeper: false,
                    probation: null,
                    interests: ['arts'],
                    area: null,
                    firstOffer: true,
                    standing: 'member',
                    tour: TOUR_ENDED,
                },
            });
            vi.mocked(api.getHome).mockResolvedValue(fresh(localPostedMember));
            const { unmount: unmount2 } = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            expect(screen.getByTestId('home-phone-banner')).toBeInTheDocument();
            unmount2();

            const eightDaysAgo = new Date(Date.now() - 8 * 86_400_000).toISOString();
            const localWeekOldMember = answer({
                profile: 'local',
                me: {
                    joinedAt: eightDaysAgo,
                    isKeeper: false,
                    probation: null,
                    interests: ['arts'],
                    area: null,
                    firstOffer: false,
                    standing: 'member',
                    tour: TOUR_ENDED,
                },
            });
            vi.mocked(api.getHome).mockResolvedValue(fresh(localWeekOldMember));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            expect(screen.getByTestId('home-phone-banner')).toBeInTheDocument();
        });

        it('global profile: a new member does not see the card on day one; member past a week does; member with a post does', async () => {
            const oneDayAgo = new Date(Date.now() - 1 * 86_400_000).toISOString();
            const globalNewMember = answer({
                profile: 'global',
                me: {
                    joinedAt: oneDayAgo,
                    isKeeper: false,
                    probation: {
                        rules: 'ordinary',
                        keptPosts: 0,
                        keptPostsNeeded: 3,
                        ageEndsAt: null,
                        endsWhen: { hours: 72, keptPosts: 3 },
                    } as any,
                    interests: ['arts'],
                    area: null,
                    firstOffer: false,
                    standing: 'member',
                    tour: TOUR_ENDED,
                },
            });
            vi.mocked(api.getHome).mockResolvedValue(fresh(globalNewMember));
            const { unmount: unmount1 } = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            expect(screen.queryByTestId('home-phone-banner')).toBeNull();
            unmount1();

            const globalPostedMember = answer({
                profile: 'global',
                me: {
                    joinedAt: oneDayAgo,
                    isKeeper: false,
                    probation: {
                        rules: 'ordinary',
                        keptPosts: 1,
                        keptPostsNeeded: 3,
                        ageEndsAt: null,
                        endsWhen: { hours: 72, keptPosts: 3 },
                    } as any,
                    interests: ['arts'],
                    area: null,
                    firstOffer: false,
                    standing: 'member',
                    tour: TOUR_ENDED,
                },
            });
            vi.mocked(api.getHome).mockResolvedValue(fresh(globalPostedMember));
            const { unmount: unmount2 } = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            expect(screen.getByTestId('home-phone-banner')).toBeInTheDocument();
            unmount2();

            const eightDaysAgo = new Date(Date.now() - 8 * 86_400_000).toISOString();
            const globalWeekOldMember = answer({
                profile: 'global',
                me: {
                    joinedAt: eightDaysAgo,
                    isKeeper: false,
                    probation: {
                        rules: 'ordinary',
                        keptPosts: 0,
                        keptPostsNeeded: 3,
                        ageEndsAt: null,
                        endsWhen: { hours: 72, keptPosts: 3 },
                    } as any,
                    interests: ['arts'],
                    area: null,
                    firstOffer: false,
                    standing: 'member',
                    tour: TOUR_ENDED,
                },
            });
            vi.mocked(api.getHome).mockResolvedValue(fresh(globalWeekOldMember));
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            expect(screen.getByTestId('home-phone-banner')).toBeInTheDocument();
        });

        // Global yes Y1 (DESIGN-global-yes-join-fable.md §2.2): on a phone's browser, after the account was handed over from
        // global's page and joined here, Home offers the phone app once (the guide's own advice), then the usual rule.
        const dayOneMember = () => answer({
            profile: 'local',
            me: { joinedAt: new Date(Date.now() - 60_000).toISOString(), isKeeper: false, probation: null, interests: ['arts'], area: null, firstOffer: false, standing: 'member', tour: TOUR_ENDED },
        });
        const phoneBrowser = () => {
            window.matchMedia = ((q: string) => ({ matches: q.includes('reduce') || q.includes('pointer: coarse'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
        };

        it('handed over and joined, on a phone: offered on the first Home at once, and on that visit only', async () => {
            phoneBrowser();
            markHandedOver(ME.publicKey);
            vi.mocked(api.getHome).mockResolvedValue(fresh(dayOneMember()));
            const { unmount } = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            expect(screen.getByTestId('home-phone-banner')).toBeInTheDocument();
            expect(handedOverHere(ME.publicKey)).toBe(false);
            unmount();
            // Once: the next Home is the usual rule's (a member of a minute with no post: not yet).
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            expect(screen.queryByTestId('home-phone-banner')).toBeNull();
        });

        it('handed over and joined on a computer, another key handed over, or the card dismissed: not offered early', async () => {
            vi.mocked(api.getHome).mockResolvedValue(fresh(dayOneMember()));
            markHandedOver(ME.publicKey);
            const computer = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            expect(screen.queryByTestId('home-phone-banner')).toBeNull();
            // Taken all the same: a computer never offers it later from this mark.
            expect(handedOverHere(ME.publicKey)).toBe(false);
            computer.unmount();

            phoneBrowser();
            markHandedOver('9'.repeat(64));
            const other = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            expect(screen.queryByTestId('home-phone-banner')).toBeNull();
            other.unmount();

            localStorage.setItem(`beanpool_use_phone_app_dismissed_${ME.publicKey}`, '1');
            markHandedOver(ME.publicKey);
            render(<HomePage identity={ME} onNavigate={vi.fn()} />);
            await screen.findByTestId('home-card-market');
            expect(screen.queryByTestId('home-phone-banner')).toBeNull();
        });
    });

    it('calendar-s4: events card links "Calendar ›" to map-calendar and "All events ›" to marketplace events', async () => {
        const nav = vi.fn();
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            events: {
                items: [{
                    id: 'e1',
                    title: 'Community picnic',
                    startsAt: new Date(Date.now() + 86_400_000).toISOString(),
                    endsAt: null,
                    place: 'Park',
                    rsvp: 'going',
                }],
                radiusKm: null,
            },
        })));
        render(<HomePage identity={ME} onNavigate={nav} />);
        await screen.findByTestId('home-card-events');

        const calLink = screen.getByTestId('home-events-calendar');
        expect(calLink).toHaveTextContent(/Calendar/);
        fireEvent.click(calLink);
        expect(nav).toHaveBeenCalledWith('map-calendar');

        const allLink = screen.getByTestId('home-events-all');
        expect(allLink).toHaveTextContent(/All events/);
        fireEvent.click(allLink);
        expect(nav).toHaveBeenCalledWith('marketplace', 'events');
    });
});

describe('Home slice 4: a pinned row leads its card with 📌 (DESIGN-pinning-fable.md §2.2; 320 px wide, light and dark)', () => {
    const PINNED_CARDS = (): HomeAnswer['cards'] => ({
        market: { items: [
            { id: 'p3', type: 'offer', title: 'Pottery lessons', category: 'arts', price_c: 2000, photoUrl: null, pinned: true },
            { id: 'p2', type: 'offer', title: 'Sourdough', category: 'food', price_c: 1200, photoUrl: null },
            { id: 'p4', type: 'need', title: 'Borrow a drill', category: 'tools', photoUrl: null },
        ], total14d: 3, more: false },
        events: { items: [
            { id: 'e9', title: 'Winter fair', startsAt: new Date(Date.now() + 30 * 86_400_000).toISOString(), endsAt: null, place: 'Town Hall', rsvp: null, pinned: true },
            { id: 'e1', title: 'Seed swap', startsAt: new Date(Date.now() + 86_400_000).toISOString(), endsAt: null, place: null, rsvp: null },
        ], radiusKm: null },
        decide: {
            open: 0, soonestClosesAt: null, polls: 2, pollsMore: false, items: [],
            poll: { id: 'pol-1', title: 'Market on Sundays?', closesAt: new Date(Date.now() + 9 * 86_400_000).toISOString(), pinned: true },
        },
    });
    afterEach(() => { document.documentElement.classList.remove('dark'); });

    for (const dark of [false, true]) {
        it(`${dark ? 'dark' : 'light'}: 📌 before the title of a pinned Offer, event and poll, pinned Offer first though the member stars food, on no other row`, async () => {
            if (dark) document.documentElement.classList.add('dark');
            vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
            const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
                const tid = this.getAttribute('data-testid') ?? '';
                return tid === 'home-page' ? 320 : tid.startsWith('home-card-') ? 288 : 0;
            });
            try {
                vi.mocked(api.getHome).mockResolvedValue(fresh(answer({ me: { ...answer().me!, interests: ['food'] } }, PINNED_CARDS())));
                render(<HomePage identity={ME} onNavigate={vi.fn()} />);
                await screen.findByTestId('home-card-market');
                // The Market card: the node's pinned Offer first; the member's stars order the rest, never move the pin.
                expect(marketTitles()).toEqual(['Offer, Pottery lessons, 20 Beans', 'Offer, Sourdough, 12 Beans', 'Need, Borrow a drill']);
                const rows = within(screen.getByTestId('home-card-market')).getAllByTestId('home-market-item');
                expect(rows[0]).toHaveTextContent('📌 Pottery lessons');
                expect(within(rows[0]).getByTestId('home-pin')).toHaveAttribute('aria-hidden', 'true');
                expect(rows[1]).not.toHaveTextContent('📌');
                expect(rows[2]).not.toHaveTextContent('📌');
                // Coming up: the pinned event first, the pin before its title.
                const events = within(screen.getByTestId('home-card-events')).getAllByTestId('home-event');
                expect(events[0]).toHaveTextContent('📌 Winter fair');
                expect(events[1]).not.toHaveTextContent('📌');
                // Decide: the first open poll.
                expect(screen.getByTestId('home-decide-poll')).toHaveTextContent('📌 Poll: Market on Sundays?');
                // One pin in each of the three cards, none elsewhere; the screen reader hears the rows as it did.
                expect(screen.getAllByTestId('home-pin')).toHaveLength(3);
                expect(screen.getByTestId('home-decide-poll')).toHaveAttribute('aria-label', expect.stringMatching(/^Poll: Market on Sundays\?/));
            } finally {
                width.mockRestore();
            }
        });
    }

    it('an older node sends no field: no pin anywhere', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        expect(screen.queryByTestId('home-pin')).toBeNull();
        expect(document.body).not.toHaveTextContent('📌');
    });
});

// ── Asked near you, and the First steps line for a Need (cold-start N2) ────────────────────────────────────────────

describe('Asked near you, and the First steps line for a Need (cold-start N2)', () => {
    const askedItems = () => [
        { id: 'n1', title: 'Borrow a trailer Saturday', category: 'tools', price_c: 2000, createdAt: new Date(Date.now() - 2 * 3_600_000).toISOString(), photoUrl: null },
        { id: 'n2', title: 'Someone to dig a bed', category: 'arts', price_c: 4000, createdAt: new Date(Date.now() - 26 * 3_600_000).toISOString(), photoUrl: null },
        { id: 'n3', title: 'Lift to Lismore Thursday', category: 'transport', price_c: 0, createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString(), photoUrl: null },
    ];
    const MEMBER = { joinedAt: '2026-01-01T00:00:00.000Z', isKeeper: false, probation: null, interests: ['arts'], area: null, firstOffer: true, standing: 'member' as const, tour: TOUR_ENDED };
    /** A member whose list holds the card after the Market; `steps` as the node sends it; the star `arts`. */
    const asked = (items: Array<ReturnType<typeof askedItems>[number] & { priceType?: string }> | null = askedItems(), steps: Record<string, unknown> = {}, over: Partial<HomeAnswer> = {}) => answer({
        layout: v2(['steps', 'market', 'asked', 'events']),
        me: MEMBER,
        ...over,
    }, {
        steps: { joinedAt: NOW, firstOffer: true, firstPost: true, photo: true, interests: true, invited: true, area: false, knocked: null, ...steps } as never,
        ...(items ? { asked: { items } } : {}),
    });
    const rows = () => within(screen.getByTestId('home-card-asked')).getAllByTestId('home-asked-item');
    const STEP = "Ask for one thing you'd pay a neighbour for";

    it('the card comes after the Market with a row for each Need: its title and "20 Beans · 2h ago", the whole row a button that opens the Need', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(asked()));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        await screen.findByTestId('home-card-asked');
        expect(cardIds().indexOf('asked')).toBe(cardIds().indexOf('market') + 1);
        expect(screen.getByTestId('home-card-asked')).toHaveTextContent('Asked near you');
        // The member's star (arts) first, the node's order inside each part.
        expect(rows().map(r => r.getAttribute('aria-label'))).toEqual([
            'Need, Someone to dig a bed, 40 Beans · 1d ago',
            'Need, Borrow a trailer Saturday, 20 Beans · 2h ago',
            'Need, Lift to Lismore Thursday, Free · 3d ago',
        ]);
        expect(rows()[1]).toHaveTextContent('Borrow a trailer Saturday');
        expect(rows()[1]).toHaveTextContent('20 Beans · 2h ago');
        fireEvent.click(rows()[1]);
        expect(nav).toHaveBeenCalledWith('marketplace', 'n1');
        expect(screen.getByTestId('home-card-asked')).not.toHaveTextContent(/Ʀ|unlock|resilience|survival/i);
    });

    it('a Need priced by the hour or the month says so, on the row and in its label; a fixed price and Free are as before', async () => {
        const [first, , free] = askedItems();
        vi.mocked(api.getHome).mockResolvedValue(fresh(asked([
            { ...first, id: 'n1', title: 'Borrow a trailer Saturday', price_c: 2000, priceType: 'hourly' },
            { ...first, id: 'n2', title: 'Someone to mind the shop', price_c: 30000, priceType: 'monthly' },
            { ...first, id: 'n3', title: 'Dig a bed', price_c: 2500, priceType: 'fixed' },
            { ...free, id: 'n4', title: 'Lift to Lismore Thursday', priceType: 'hourly' },
        ])));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-asked');
        const row = (title: string) => rows().find(r => r.textContent?.includes(title))!;
        expect(row('Borrow a trailer')).toHaveTextContent('20 Beans /hr · 2h ago');
        expect(row('Borrow a trailer')).toHaveAttribute('aria-label', 'Need, Borrow a trailer Saturday, 20 Beans /hr · 2h ago');
        expect(row('mind the shop')).toHaveTextContent('300 Beans /mo · 2h ago');
        expect(row('mind the shop')).toHaveAttribute('aria-label', 'Need, Someone to mind the shop, 300 Beans /mo · 2h ago');
        // A fixed price is a total, and Free never carries a unit.
        expect(row('Dig a bed')).toHaveAttribute('aria-label', 'Need, Dig a bed, 25 Beans · 2h ago');
        expect(row('Dig a bed')).not.toHaveTextContent('/');
        expect(row('Lift to Lismore')).toHaveAttribute('aria-label', 'Need, Lift to Lismore Thursday, Free · 3d ago');
        expect(row('Lift to Lismore')).not.toHaveTextContent('/');
    });

    it('See all Needs opens the Market on its Needs pill', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(asked()));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        await screen.findByTestId('home-card-asked');
        fireEvent.click(screen.getByTestId('home-asked-all'));
        expect(nav).toHaveBeenCalledWith('marketplace', 'needs');
        expect(screen.getByTestId('home-asked-all')).toHaveAttribute('aria-label', 'See all Needs, in the Market');
    });

    it('no Need to show: no card and no empty box', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(asked(null)));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-market');
        expect(cardIds()).not.toContain('asked');
        expect(document.body).not.toHaveTextContent('Asked near you');
    });

    it('Beans are off (the worldwide community): no price, only how long ago', async () => {
        const noPrice = askedItems().map(({ price_c: _c, ...rest }) => rest);
        vi.mocked(api.getHome).mockResolvedValue(fresh(asked(noPrice as never, {}, { profile: 'global', features: { beans: false, guestListingsOnly: true } as never })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-asked');
        expect(rows()[1]).toHaveTextContent('Borrow a trailer Saturday');
        expect(rows()[1]).toHaveTextContent('2h ago');
        expect(rows()[1]).not.toHaveTextContent(/Beans|Free/);
    });

    it('First steps: the line follows the interests line, opens the composer on a Need, and is ticked once a Need is posted', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(asked(null, { firstNeed: false })));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        const steps = await screen.findByTestId('home-card-steps');
        // Only what is left is drawn (DESIGN-home-default-fable.md §2.4); the count says the four done.
        expect(within(steps).getAllByRole('button').map(b => b.getAttribute('aria-label')).filter(l => /^(Done|To do): /.test(l ?? ''))).toEqual([
            `To do: ${STEP}`,
        ]);
        expect(within(steps).getByTestId('home-steps-count')).toHaveTextContent('4 of 5 done');
        fireEvent.click(within(steps).getByRole('button', { name: `To do: ${STEP}` }));
        expect(nav).toHaveBeenCalledWith('map-post-need');
    });

    it('First steps: a node that sent no fact has no such line', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(asked(null, { photo: false })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-steps');
        expect(screen.getByTestId('home-card-steps')).not.toHaveTextContent(STEP);
    });

    it('First steps: a member with no Offer yet has no such line', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(asked(null, { firstOffer: false, firstNeed: false, photo: false }, { me: { ...MEMBER, firstOffer: false } })));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-steps');
        expect(screen.getByTestId('home-card-steps')).not.toHaveTextContent(STEP);
    });
});



// ── "What could you offer?" (cold start, slice O2): what Post your first Offer opens ─────────────────────────────────────

describe('What could you offer? (cold start O2): the dialog First steps opens, then the composer', () => {
    const STEPS = { joinedAt: NOW, firstOffer: false, firstPost: false, photo: false, interests: true, invited: false, area: false, knocked: null };
    const localAnswer = (interests: string[] = []) => answer({ me: { ...answer().me!, interests } }, { steps: STEPS });
    const globalAnswer = () => answer({
        profile: 'global', features: { beans: false, escrow: false, enterprises: false, invites: false, decisions: false, guestListingsOnly: true },
        me: { ...answer().me!, joinedAt: NOW, interests: [] },
    }, {
        beans: undefined,
        find: { point: 'area', communities: [{ key: 'b', name: 'Byron Shire BeanPool', url: 'https://byron.example.org', memberCount: 40, distanceKm: 12 }], communityCount: 2, nearbyPosts: null, watches: null, knock: null, directoryFetchedAt: null },
        steps: { ...STEPS, joinedAt: NOW, invited: null, saidHello: false, watch: false, sawLedger: false },
    });
    const openFrom = async (name: string, a: HomeAnswer, props: Partial<Parameters<typeof HomePage>[0]> = {}) => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(a));
        const nav = vi.fn();
        const composer = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} onComposer={composer} {...props} />);
        const steps = await screen.findByTestId('home-card-steps');
        fireEvent.click(within(steps).getByRole('button', { name }));
        const dialog = await screen.findByTestId('home-starter-dialog');
        return { nav, composer, steps, dialog };
    };
    const labels = () => Array.from(document.querySelectorAll('[data-testid^="home-starter-"][aria-label]')).map(e => e.getAttribute('aria-label'));
    beforeEach(() => { vi.mocked(readPricingGuide).mockReset().mockResolvedValue(DEFAULT_PRICING_CATALOG); });

    it('opens as a real dialog, labelled by its heading, with the three drafts, the community guide\'s figures and Something else', async () => {
        const { dialog, nav, composer } = await openFrom('To do: Post your first Offer', localAnswer());
        expect(dialog).toHaveAttribute('role', 'dialog');
        expect(dialog).toHaveAttribute('aria-modal', 'true');
        expect(screen.getByRole('dialog', { name: 'What could you offer?' })).toBe(dialog);
        expect(screen.getByTestId('home-starter-note')).toHaveTextContent('Pick one. Every word is yours to change before it posts.');
        await waitFor(() => expect(labels()).toEqual([
            'An hour of help, 25 Beans an hour. Opens a new Offer with this filled in.',
            'Lend a tool, Free. Opens a new Offer with this filled in.',
            'Extra from the garden, 6 Beans. Opens a new Offer with this filled in.',
            'Something else. Opens a blank new Offer.',
        ]));
        // Nothing is opened, posted or said as done: a dialog is a door.
        expect(composer).not.toHaveBeenCalled();
        expect(nav).not.toHaveBeenCalledWith('map-post');
        expect(dialog.textContent).not.toMatch(/\b(posted|sent|saved|published)\b/i);
        expect(readPricingGuide).toHaveBeenCalledTimes(1);
    });

    it('a row opens the composer with that Offer filled in and goes; the composer is given words, price and category, no photo, no place', async () => {
        const { composer, nav } = await openFrom('To do: Post your first Offer', localAnswer());
        await waitFor(() => expect(screen.getByTestId('home-starter-labour.1-price')).toHaveTextContent('25 Beans an hour'));
        fireEvent.click(screen.getByTestId('home-starter-labour.1'));
        expect(screen.queryByTestId('home-starter-dialog')).toBeNull();
        expect(composer).toHaveBeenCalledTimes(1);
        expect(composer).toHaveBeenCalledWith({
            type: 'offer', title: 'An hour of help', description: 'An extra pair of hands for jobs around the house or yard. Tell me what and when.',
            category: 'labour', credits: 25, priceType: 'hourly', repeatable: false, cashAlsoNeeded: false, shop: false,
            // The photo box's helping line rides with every starter (core starter-sheet, D5 of the credit-unlock design):
            // words for the box, never a photo.
            photoHint: 'Add one photo: you, your garden, your tools, anything that shows it.',
        });
        expect(nav).not.toHaveBeenCalled();
    });

    it('the rows follow what the member starred, in the order they starred it', async () => {
        await openFrom('To do: Post your first Offer', localAnswer(['animals', 'transport']));
        await waitFor(() => expect(labels().slice(0, 3).map(l => l!.split(',')[0].split('.')[0])).toEqual(['Dog walking', 'A lift into town', 'Pet sitting']));
    });

    it('Something else asks for the blank composer, as this step always did, and gives it no draft', async () => {
        const { composer, nav } = await openFrom('To do: Post your first Offer', localAnswer());
        fireEvent.click(screen.getByTestId('home-starter-other'));
        expect(nav).toHaveBeenCalledWith('map-post');
        expect(composer).not.toHaveBeenCalled();
        expect(screen.queryByTestId('home-starter-dialog')).toBeNull();
    });

    it('Cancel and Escape close it, opening nothing, and focus goes back to the step', async () => {
        const { composer, nav, steps } = await openFrom('To do: Post your first Offer', localAnswer());
        fireEvent.click(screen.getByTestId('home-starter-dialog-done'));
        expect(screen.queryByTestId('home-starter-dialog')).toBeNull();
        const step = within(steps).getByRole('button', { name: 'To do: Post your first Offer' });
        expect(document.activeElement).toBe(step);
        step.focus();
        fireEvent.click(step);
        await screen.findByTestId('home-starter-dialog');
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.queryByTestId('home-starter-dialog')).toBeNull();
        expect(composer).not.toHaveBeenCalled();
        expect(nav).not.toHaveBeenCalled();
    });

    it('a guide that cannot be read: an hour opens at 40 Beans, a one-price row has no price and opens with it empty', async () => {
        vi.mocked(readPricingGuide).mockResolvedValue(null);
        const { composer } = await openFrom('To do: Post your first Offer', localAnswer());
        await act(async () => { await new Promise(r => setTimeout(r, 10)); });
        expect(labels(), 'Marty decided 5 Dec 2026: an hourly idea with no guide figure opens at 40 Beans').toEqual([
            'An hour of help, 40 Beans an hour. Opens a new Offer with this filled in.',
            'Lend a tool, Free. Opens a new Offer with this filled in.',
            'Extra from the garden. Opens a new Offer with this filled in.',
            'Something else. Opens a blank new Offer.',
        ]);
        fireEvent.click(screen.getByTestId('home-starter-garden.1'));
        expect(composer).toHaveBeenCalledWith(expect.objectContaining({ category: 'garden', credits: null, priceType: 'fixed', title: 'Extra from the garden' }));
    });

    it('where Beans are off (the global community) the first post opens it with no prices, and every draft free', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(globalAnswer()));
        const composer = vi.fn();
        render(<HomePage identity={ME} onNavigate={vi.fn()} onComposer={composer} />);
        const steps = await screen.findByTestId('home-card-steps');
        fireEvent.click(within(steps).getByRole('button', { name: 'To do: Post something free or for swap' }));
        await screen.findByTestId('home-starter-dialog');
        expect(labels()).toEqual([
            'An hour of help. Opens a new Offer with this filled in.',
            'Lend a tool. Opens a new Offer with this filled in.',
            'Extra from the garden. Opens a new Offer with this filled in.',
            'Something else. Opens a blank new Offer.',
        ]);
        fireEvent.click(screen.getByTestId('home-starter-labour.1'));
        expect(composer).toHaveBeenCalledWith(expect.objectContaining({ category: 'labour', credits: 0, priceType: 'fixed' }));
    });

    // A done line is no longer drawn (DESIGN-home-default-fable.md §2.4), so the first Offer, once posted, opens nothing.
    it('a step already done is ticked and opens neither the dialog nor the composer', async () => {
        const a = localAnswer();
        vi.mocked(api.getHome).mockResolvedValue(fresh({ ...a, cards: { ...a.cards, steps: { ...STEPS, firstOffer: true, firstPost: true } } }));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} onComposer={vi.fn()} />);
        const steps = await screen.findByTestId('home-card-steps');
        expect(within(steps).queryByRole('button', { name: /Post your first Offer/ })).toBeNull();
        expect(within(steps).queryByTestId('home-step-post-offer')).toBeNull();
        fireEvent.click(within(steps).getByTestId('home-step-firstOffer'));
        expect(screen.queryByTestId('home-starter-dialog')).toBeNull();
        expect(nav).not.toHaveBeenCalled();
    });

    it('without a composer door to give a draft to, a row asks for the blank composer rather than do nothing', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(localAnswer()));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        const steps = await screen.findByTestId('home-card-steps');
        fireEvent.click(within(steps).getByRole('button', { name: 'To do: Post your first Offer' }));
        await screen.findByTestId('home-starter-dialog');
        fireEvent.click(screen.getByTestId('home-starter-tools.1'));
        expect(nav).toHaveBeenCalledWith('map-post');
    });

    it('in the pseudo-locale, the heading, the note, every row and every label go through the words layer', async () => {
        await showIn('xx');
        vi.mocked(api.getHome).mockResolvedValue(fresh(localAnswer()));
        render(<HomePage identity={ME} onNavigate={vi.fn()} onComposer={vi.fn()} />);
        const steps = await screen.findByTestId('home-card-steps');
        const first = xx('Post your first Offer').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        fireEvent.click(within(steps).getByRole('button', { name: new RegExp(first) }));
        const dialog = await screen.findByTestId('home-starter-dialog');
        await waitFor(() => expect(screen.getByTestId('home-starter-labour.1-price')).toBeInTheDocument());
        expect(screen.getByRole('dialog', { name: xx('What could you offer?') })).toBe(dialog);
        expect(screen.getByTestId('home-starter-note')).toHaveTextContent(xx('Pick one. Every word is yours to change before it posts.'));
        expect(screen.getByTestId('home-starter-other')).toHaveTextContent(xx('Something else'));
        expect(screen.getByTestId('home-starter-dialog-done')).toHaveTextContent(xx('Cancel'));
        expect(screen.getByTestId('home-starter-labour.1')).toHaveTextContent(xx('An hour of help'));
        expect(bypassing(dialog)).toEqual([]);
        backToEnglish();
    });
});

describe("Home's Market card as picture tiles (slice S8, DESIGN-onboarding-home-landing-fable.md §4.1 item 5, §4.4)", () => {
    const EGGS = { id: 't1', type: 'offer' as const, title: 'Fresh eggs, a dozen', category: 'food', price_c: 1200, photoUrl: '/api/marketplace/posts/t1/photos/0?v=1&k=Ab' };
    const SEED = { id: 't2', type: 'offer' as const, title: 'Tomato seedlings', category: 'garden', price_c: 800, photoUrl: '/api/marketplace/posts/t2/photos/0?v=1&k=Cd' };
    const LADDER = { id: 't3', type: 'need' as const, title: 'Borrow a long ladder', category: 'tools', price_c: 500, photoUrl: null };
    const GUITAR = { id: 't4', type: 'offer' as const, title: 'Guitar lessons', category: 'arts', price_c: 4000, photoUrl: '/api/marketplace/posts/t4/photos/0?v=1&k=Ef' };
    const LONG = { id: 't5', type: 'offer' as const, category: 'goods', price_c: 2500, photoUrl: null, title: 'Hand-built cedar garden bench with a curved back, oiled twice, seats three comfortably, can deliver within town' };
    const tiles = () => within(screen.getByTestId('home-card-market')).queryAllByTestId('home-market-item');
    async function show(items: Array<typeof EGGS | typeof LADDER | typeof LONG>, beans = true, onNavigate = vi.fn()) {
        const base = answer({}, items.length ? { market: { items, total14d: items.length, more: false } } : { market: { items: [], total14d: 0, more: false, examples: true } });
        vi.mocked(api.getHome).mockResolvedValue(fresh(beans ? base : { ...base, features: { ...base.features, beans: false } }));
        render(<HomePage identity={ME} onNavigate={onNavigate} />);
        await screen.findByTestId('home-card-market');
        return onNavigate;
    }

    it.each([[1, [EGGS]], [3, [EGGS, SEED, LADDER]], [4, [EGGS, SEED, LADDER, GUITAR]]] as const)('%i listing(s): one picture tile each, two a row, the same at every width', async (n, items) => {
        await show([...items]);
        const grid = screen.getByTestId('home-market-items');
        expect(grid).toHaveAttribute('data-layout', 'tiles');
        expect(grid.className).toMatch(/\bgrid\b/);
        expect(grid.className).toMatch(/\bgrid-cols-2\b/);
        expect(tiles()).toHaveLength(n);
        for (const tile of tiles()) {
            expect(tile).toHaveAttribute('data-tile', 'picture');
            // Each tile may shrink to its half: a long word never pushes the grid past the card at 320 px.
            expect(tile.className).toMatch(/\bmin-w-0\b/);
            expect(within(tile).getByTestId('home-photo-slot').className).toMatch(/aspect-\[4\/3\]/);
        }
    });

    it('no listings: no tiles; the category tiles and See all, as before', async () => {
        await show([]);
        expect(tiles()).toHaveLength(0);
        expect(screen.getByTestId('home-market-empty-tiles')).toBeInTheDocument();
    });

    it("the photo's small copy with OFFER or NEED on its corner; the title, then the price in the brand's ink", async () => {
        await show([EGGS, LADDER]);
        const [eggs, ladder] = tiles();
        const img = within(eggs).getByTestId('home-photo-slot').querySelector('img');
        expect(img?.getAttribute('src') ?? '').toContain('size=thumb2');
        expect(within(eggs).getByTestId('home-photo-slot')).toHaveTextContent('OFFER');
        expect(within(ladder).getByTestId('home-photo-slot')).toHaveTextContent('NEED');
        // The chip is sized to its photo (index.css .home-tile-photo is its container, .home-tile-chip holds the word to the
        // photo's room), on one line, 4 px in: ПРЕДЛОЖЕНИЕ ran 27.7 px past the photo at 320 px and 130% text (review of #3322).
        const slot = within(eggs).getByTestId('home-photo-slot');
        const chip = slot.querySelector(':scope > span[aria-hidden="true"]') as HTMLElement;
        expect(slot.className).toMatch(/\bhome-tile-photo\b/);
        expect(chip.className).toMatch(/\bhome-tile-chip\b/);
        expect(chip.className).toMatch(/\bwhitespace-nowrap\b/);
        expect(chip.className).not.toMatch(/\btext-\[[^\]]*\]/);
        expect(eggs).toHaveTextContent('Fresh eggs, a dozen');
        expect(eggs).toHaveTextContent('12 Beans');
        expect(eggs.textContent).not.toMatch(/Ʀ/);
        expect(eggs.getAttribute('aria-label')).toBe('Offer, Fresh eggs, a dozen, 12 Beans');
    });

    it('no photo: the category tile holds the slot, never a broken picture', async () => {
        await show([LADDER]);
        const slot = within(tiles()[0]).getByTestId('home-photo-slot');
        expect(slot.querySelector('img')).toBeNull();
        expect(within(slot).getByTestId('category-tile')).toBeInTheDocument();
    });

    it('a long title is cut to two lines on the tile and heard whole', async () => {
        await show([LONG]);
        const title = Array.from(tiles()[0].querySelectorAll('span[dir="auto"]'))[0] as HTMLElement;
        expect(title.className).toMatch(/\bline-clamp-2\b/);
        expect(title.className).toMatch(/\bbreak-words\b/);
        // No display class beside the clamp: Tailwind writes .block (or .inline-block, .flex) after .line-clamp-2, and its
        // display beat the clamp, so the title ran to 8 lines at 320 px (review of #3322). The drawn lines are measured in
        // Chromium by e2e/home-market-tiles-320.mjs (the pwa_wide_pages check).
        expect(title.className).not.toMatch(/(?:^|\s)(?:block|inline-block|inline|flex|inline-flex|grid|flow-root)(?:\s|$)/);
        expect(tiles()[0].getAttribute('aria-label')).toBe(`Offer, ${LONG.title}, 25 Beans`);
    });

    it('Beans off: no price and no Beans on any tile', async () => {
        await show([EGGS, SEED, LADDER], false);
        for (const tile of tiles()) {
            expect(tile.textContent).not.toMatch(/Beans/);
            expect(tile.getAttribute('aria-label')).not.toMatch(/Beans/);
        }
    });

    it('a tap anywhere on a tile (photo, title, price) opens that listing; a tile is one button', async () => {
        const onNavigate = await show([EGGS, SEED, LADDER]);
        const [eggs, seed, ladder] = tiles();
        for (const tile of tiles()) expect(tile.querySelectorAll('button, a, [role="button"]')).toHaveLength(0);
        fireEvent.click(within(eggs).getByTestId('home-photo-slot'));
        fireEvent.click(within(seed).getByText('Tomato seedlings'));
        fireEvent.click(within(ladder).getByText('5 Beans'));
        expect(onNavigate.mock.calls).toEqual([['marketplace', 't1'], ['marketplace', 't2'], ['marketplace', 't3']]);
    });

    it('light and dark: every colour is a token that changes with the look; no fixed palette colour on a tile', async () => {
        await show([EGGS, LADDER]);
        const [eggs, ladder] = tiles();
        const chipOf = (tile: HTMLElement) => within(tile).getByTestId('home-photo-slot').querySelector(':scope > span[aria-hidden="true"]') as HTMLElement;
        expect(chipOf(eggs).className).toMatch(/\bbg-bp-chip-ok-tint\b.*\btext-bp-chip-ok-ink\b/);
        expect(chipOf(ladder).className).toMatch(/\bbg-bp-chip-need-tint\b.*\btext-bp-chip-need-ink\b/);
        expect(within(eggs).getByText('12 Beans').className).toMatch(/\btext-bp-ink-brand\b/);
        for (const tile of [eggs, ladder]) {
            // The tile's own markup (the category tile inside is the shared CategoryTile, checked where it is made).
            const own = [tile, ...Array.from(tile.querySelectorAll('*'))].filter(e => !e.closest('[data-testid="category-tile"]'));
            const classes = own.map(e => e.getAttribute('class') ?? '').join(' ');
            expect(classes).not.toMatch(/\b(?:text|bg|border)-(?:orange|blue|red|green|emerald|amber|gray|slate|zinc|neutral|stone|white|black)(?:-\d+)?\b/);
            expect(classes).not.toMatch(/#[0-9a-f]{3,8}\b/i);
        }
    });
});

describe('credit someone gave them: Home\'s card (DESIGN-credit-unlock-offer-fable.md §2.5, slice FO4)', () => {
    const GIVER = { key: 'b'.repeat(64), name: 'Marty' };
    const WAITING = { state: 'waiting', amount_c: 10000, from: [GIVER], community: false, latestAt: '2026-12-01T00:00:00.000Z', again: false, openedAt: null };
    const withGift = (gift: unknown) => answer({ me: { ...answer().me!, gift } as never });

    it('"Not now" folds it to its one line, kept on the account, and focus stays on that line', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(withGift(WAITING)));
        render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        expect(await screen.findByTestId('home-gift-card')).toHaveAttribute('data-shape', 'card');
        fireEvent.click(screen.getByTestId('home-gift-not-now'));
        await waitFor(() => expect(screen.getByTestId('home-gift-band')).toHaveFocus());
        const saved = vi.mocked(api.saveHomePreferences).mock.calls.at(-1)!;
        expect(saved[0]).toBe(ME.publicKey);
        expect((saved[1]['home.layout'] as unknown as { dismissed: Record<string, string> }).dismissed['gift-not-now']).toEqual(expect.any(String));
    });

    it('the thank-you: "See my Offer" opens the Offer posted when it opened (me.gift.openedAt), read by its time', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(withGift({ ...WAITING, state: 'opened', openedAt: '2026-12-02T10:00:00.000Z' })));
        vi.mocked(api.getMarketplacePosts).mockResolvedValueOnce([
            { id: 'later', type: 'offer', authorPublicKey: ME.publicKey, createdAt: '2026-12-04T09:00:00.000Z' },
            { id: 'opened-it', type: 'offer', authorPublicKey: ME.publicKey, createdAt: '2026-12-02T10:00:00.000Z' },
        ] as never);
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        expect(await screen.findByTestId('home-gift-card')).toHaveAttribute('data-shape', 'thanks');
        fireEvent.click(screen.getByText('See my Offer'));
        await waitFor(() => expect(nav).toHaveBeenCalledWith('marketplace', 'opened-it'));
        expect(vi.mocked(api.getMarketplacePosts)).toHaveBeenCalledWith({ author: ME.publicKey, type: 'offer' });
        // Thanked: kept on the account, and the card leaves Home.
        await waitFor(() => expect(screen.queryByTestId('home-gift-card')).toBeNull());
    });
});

/**
 * W2 of the 23 Dec 2026 bug + UX sweep: Home said "1 poll open", "Decide ›" opened Commons on Groups, and Commons' Decide said
 * "No open decisions right now"; the poll lived in the Market's Polls. The invariant: every door of the Decide card lands where
 * the line it is on said, as on the phone (DECIDE_HREF, POLLS_HREF): a Decision on Commons → Decide, a poll or a polls count in
 * the Market. One table walks every shape the card takes, and the vote in Needs you.
 */
describe('Home: the Decide card\'s doors land where each line said (W2)', () => {
    const soon = () => new Date(Date.now() + 3 * 86_400_000).toISOString();
    const row = (id: string, title: string) => ({ id, title, closesAt: soon(), voted: false });
    const poll = { id: 'pol-9', title: 'How much wood?', closesAt: '' };
    type Shape = HomeAnswer['cards']['decide'];
    const CASES: Array<{ name: string; decide: Shape; doors: Array<[RegExp | string, unknown[]]>; noDecideMore: boolean }> = [
        {
            name: 'one poll and no Decision (what the walk saw): the poll opens itself, and no "Decide ›" to a Decide that lists none',
            decide: { open: 0, soonestClosesAt: null, polls: 1, pollsMore: false, items: [], poll: { ...poll, closesAt: soon() } },
            doors: [['home-decide-poll', ['marketplace', 'pol-9']]], noDecideMore: true,
        },
        {
            name: 'three polls and no Decision: the first poll opens itself, "3 polls open" opens the Market\'s Polls',
            decide: { open: 0, soonestClosesAt: null, polls: 3, pollsMore: false, items: [], poll: { ...poll, closesAt: soon() } },
            doors: [['home-decide-poll', ['marketplace', 'pol-9']], ['home-decide-polls', ['marketplace', 'polls']]], noDecideMore: true,
        },
        {
            name: 'two Decisions and a poll: each Decision and "Decide ›" open Commons on Decide',
            decide: { open: 2, soonestClosesAt: soon(), polls: 1, pollsMore: false, items: [row('d1', 'Compost bay'), row('d2', 'Bus shelter')], poll: { ...poll, closesAt: soon() } },
            doors: [[/Compost bay/, ['projects', 'decide']], [/Bus shelter/, ['projects', 'decide']], ['home-decide-poll', ['marketplace', 'pol-9']], [/^Decide$/, ['projects', 'decide']]],
            noDecideMore: false,
        },
        {
            name: 'counts only (no rows sent): the Decisions line opens Decide, the polls line the Market\'s Polls',
            decide: { open: 2, soonestClosesAt: soon(), polls: 3, pollsMore: false, items: [], poll: null },
            doors: [['home-decide-decisions', ['projects', 'decide']], ['home-decide-polls', ['marketplace', 'polls']]], noDecideMore: true,
        },
        {
            name: 'counts only, polls alone: one line, to the Market\'s Polls, never Commons',
            decide: { open: 0, soonestClosesAt: null, polls: 2, pollsMore: true, items: [], poll: null },
            doors: [['home-decide-polls', ['marketplace', 'polls']]], noDecideMore: true,
        },
    ];

    for (const c of CASES) {
        it(c.name, async () => {
            vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, { decide: c.decide })));
            const nav = vi.fn();
            render(<HomePage identity={ME} onNavigate={nav} />);
            const card = await screen.findByTestId('home-card-decide');
            for (const [door, args] of c.doors) {
                nav.mockClear();
                const target = typeof door === 'string' ? within(card).getByTestId(door) : within(card).getByRole('button', { name: door });
                fireEvent.click(target);
                expect(nav).toHaveBeenCalledTimes(1);
                expect(nav).toHaveBeenCalledWith(...args);
            }
            // Never Commons with no section: that is its Groups.
            expect(nav).not.toHaveBeenCalledWith('projects');
            if (c.noDecideMore) expect(within(card).queryByRole('button', { name: /^Decide$/ })).toBeNull();
        });
    }

    it('a vote in Needs you opens Commons on Decide', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer({}, {
            needs: { items: [{ kind: 'vote', count: 1, accent: true, label: 'Vote closes tomorrow', target: { to: 'decide' } }] },
        })));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        const needs = await screen.findByTestId('home-card-needs');
        fireEvent.click(within(needs).getByRole('button', { name: /Vote closes tomorrow/ }));
        expect(nav).toHaveBeenCalledWith('projects', 'decide');
    });
});

describe('Home has the Market\'s add button on a phone\'s width (DESIGN-market-small-screens-2612-fable.md, pick 6)', () => {
    const button = () => screen.queryByTestId('home-add-post');

    it('a member gets it, it opens a new post, and Arrange takes its place while open', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        const nav = vi.fn();
        render(<HomePage identity={ME} onNavigate={nav} />);
        await screen.findByTestId('home-card-community');
        fireEvent.click(button()!);
        expect(nav).toHaveBeenCalledWith('map-post');
        openArrange();
        await waitFor(() => expect(button()).toBeNull());
        doneArrange();
        await waitFor(() => expect(button()).not.toBeNull());
    });

    it('not from 768 px, where the Market is a tab in the side bar, and not for a visitor', async () => {
        vi.mocked(api.getHome).mockResolvedValue(fresh(answer()));
        const phone = window.matchMedia;
        wideWindow();
        const wide = render(<HomePage identity={ME} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');
        expect(button()).toBeNull();
        wide.unmount();
        window.matchMedia = phone;
        render(<HomePage identity={null} visitor={{ joinCard: null, beans: false }} onNavigate={vi.fn()} />);
        await screen.findByTestId('home-card-community');
        expect(button()).toBeNull();
    });
});
