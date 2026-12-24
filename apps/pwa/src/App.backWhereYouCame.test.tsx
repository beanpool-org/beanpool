import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { App } from './App';

/**
 * THE RULE (23 Dec sweep, W8 and W9; lib/door-return.ts): closing New Post, or Back from an item, returns the member to the
 * tab and place they came from, as the phone's stack does. One table walks every door into New Post from another tab and
 * every door into an item, and what its ✕ or Back lands on.
 *
 * The pages are stood in for by their doors, each calling onNavigate (or onComposer, onOpenItem) the way the real page
 * does. The real pages pin their own half: MapPage.test.tsx (its ✕ calls onNewPostClosedBack only for a door's composer,
 * its cards call onOpenItem) and MarketplacePage.test.tsx (Back on the door's listing calls backTo.onBack, with its words).
 */

if (typeof window !== 'undefined') {
    window.matchMedia = window.matchMedia || vi.fn().mockImplementation(() => ({
        matches: false, media: '', onchange: null,
        addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
    }));
}

// The notice a bell row or a web push names (a post), and App's web push handler, caught as the real hook is handed it.
const h = vi.hoisted(() => ({ noticePost: 'post-bell', pushOpen: null as null | ((kind: string, data: Record<string, unknown>) => void) }));

vi.mock('./components/InstallPrompt', () => ({ InstallPrompt: () => null }));
// A bell row opens what its notice names through the real goToNoticeTarget, as the header's icons do (drawn on every tab).
vi.mock('./components/NeedsYouIcons', async (orig) => {
    const real = await orig<typeof import('./components/NeedsYouIcons')>();
    return {
        ...real,
        NeedsYouIcons: ({ onNavigate }: any) => (
            <button data-testid="bell-row" onClick={() => real.goToNoticeTarget('event.update', { screen: 'post', postId: h.noticePost }, onNavigate)}>A notice</button>
        ),
    };
});
// A web push tapped: App's own handler (goToNoticeTarget into navigateToTab), as the hook would call it.
vi.mock('./lib/use-web-push-member', () => ({
    useWebPushMember: (_identity: unknown, _member: unknown, _lang: unknown, onOpen: (kind: string, data: Record<string, unknown>) => void) => {
        h.pushOpen = onOpen;
        return { forged: false, dismissForged: () => {} };
    },
}));
// The gift sheet, drawn by App over every screen: its idea (onComposer), Something else ('map-post-offer') and the thank-you's
// See my Offer. Over the Map it stands over a refused Need's composer; on Home it is Home's own "More ideas".
vi.mock('./components/GiftCard', async (orig) => ({
    ...(await orig<typeof import('./components/GiftCard')>()),
    GiftMomentHost: ({ onComposer, onNavigate }: any) => (
        <div data-testid="gift-sheet">
            <button data-testid="gift-something-else" onClick={() => onNavigate('map-post-offer')}>Something else</button>
            <button data-testid="gift-idea" onClick={() => onComposer(IDEA)}>An hour in the garden</button>
            <button data-testid="gift-see-offer" onClick={() => onNavigate('marketplace', 'post-offer')}>See my Offer</button>
        </div>
    ),
}));
vi.mock('./components/SyncStatus', () => ({ SyncStatus: () => null }));
vi.mock('./components/ProfileSetup', () => ({ ProfileSetup: () => null }));

vi.mock('./lib/identity', () => ({
    loadIdentity: vi.fn(async () => ({ publicKey: 'my-user-pubkey', privateKey: 'my-user-privkey', callsign: 'Alice' })),
    updateCallsign: vi.fn(),
}));

vi.mock('./lib/sync', () => ({
    connectToAnchor: vi.fn(),
    onSyncActivity: vi.fn(() => () => {}),
    onSystemAnnouncement: vi.fn(() => () => {}),
    onSocketOpen: vi.fn(() => () => {}),
}));

vi.mock('./lib/api', () => ({
    getNodeApiUrl: vi.fn(() => ''),
    registerMember: vi.fn(async () => ({ ok: true })),
    checkMembership: vi.fn(async () => ({ isMember: true })),
    getMyUnread: vi.fn(async () => ({ unread: 0, requests: 0, asOf: '2026-11-01T00:00:00.000Z' })),
    getMyMarketplaceTransactions: vi.fn(async () => []),
    getCommunityHealth: vi.fn(async () => ({ online: true, version: '1.2.30' })),
    getMyActiveRecoveryCollections: vi.fn(async () => ({ count: 0, collections: [] })),
    getUnseenNotices: vi.fn(async () => []),
    markNoticesSeen: vi.fn(async () => ({ success: true, marked: 0 })),
    getMemberProfile: vi.fn(async () => ({ publicKey: 'my-user-pubkey', avatar: null, bio: '', contact: null })),
}));

const IDEA = { type: 'offer', title: 'Lemons', description: 'A bag', category: 'food', credits: null };

vi.mock('./pages/HomePage', () => ({
    HomePage: ({ onNavigate, onComposer }: any) => (
        <div data-testid="home-page">
            <button data-testid="home-first-post" onClick={() => onNavigate('map-post')}>Post something</button>
            <button data-testid="home-first-need" onClick={() => onNavigate('map-post-need')}>Ask for one thing</button>
            <button data-testid="home-idea" onClick={() => onComposer(IDEA)}>An idea</button>
            <button data-testid="home-card" onClick={() => onNavigate('marketplace', 'post-home')}>A listing</button>
            <button data-testid="home-deals" onClick={() => onNavigate('marketplace', 'deals_active')}>Your deals</button>
            <button data-testid="home-tool" onClick={() => onNavigate('tool', 'lemon-swap?screen=list')}>A tool</button>
            <button data-testid="home-calendar" onClick={() => onNavigate('map-calendar')}>Calendar ›</button>
        </div>
    ),
}));

// The Market: its own list, a door's listing (openPostId) with Back as the real page draws it (backTo's words and way back
// on the door's listing only), + ADD POST, Your deals' Post an Offer, and an event's Edit and Change this date only. As the
// real page does, its tab tapped again shows the list (marketClickCount), and once no door is opening a listing and the door's
// listing is not the one open, it lets App's way back go (backTo.onLetGo).
vi.mock('./pages/MarketplacePage', () => ({
    MarketplacePage: ({ onNavigate, openPostId, onPostOpened, backTo, marketClickCount }: any) => {
        const [open, setOpen] = React.useState<{ id: string; door: boolean } | null>(null);
        React.useEffect(() => { if (marketClickCount > 0) setOpen(null); }, [marketClickCount]);
        React.useEffect(() => {
            if (!openPostId) return;
            if (openPostId !== 'deals_active') setOpen({ id: openPostId, door: true });
            onPostOpened?.();
        }, [openPostId, onPostOpened]);
        const out = open?.door ? backTo : null;
        const backLeft = !!backTo && !openPostId && !out;
        React.useEffect(() => { if (backLeft) backTo.onLetGo?.(); }, [backLeft]);
        return (
            <div data-testid="marketplace-page" data-open={open?.id ?? ''}>
                <button data-testid="market-add-post" onClick={() => onNavigate('map-post')}>+ ADD POST</button>
                <button data-testid="market-deals-post-offer" onClick={() => onNavigate('map-post-offer')}>Post an Offer</button>
                <button data-testid="market-calendar" onClick={() => onNavigate('map-calendar')}>Calendar</button>
                <button data-testid="market-list-item" onClick={() => setOpen({ id: 'post-list', door: false })}>A tile</button>
                <button data-testid="market-list-home-listing" onClick={() => setOpen({ id: 'post-home', door: false })}>The Home card's listing, in the list</button>
                {open && (
                    <div data-testid="market-detail">
                        <button data-testid="market-back" onClick={() => { setOpen(null); out?.onBack(); }}>← {out ? out.label : 'Back to Market'}</button>
                        <button data-testid="event-edit" onClick={() => onNavigate('map-edit-event', open.id)}>Edit event</button>
                        <button data-testid="event-copy-moved" onClick={() => onNavigate('map-copy-event', `${open.id}#moved`)}>Change this date only</button>
                    </div>
                )}
            </div>
        );
    },
}));

// The Map keeps what the real one does (MapPage.test.tsx pins each): a door's composer (openNewPost, a draft, an event's Copy or
// Edit) is the door's, and its ✕ calls back; a door raised over the open composer leaves it whose it was; the page's own + and
// the calendar's Start an event are the Map's, and let any door's way back go. A card or the calendar opens its item through
// onOpenItem; a post made goes on to the Market; an Edit saved goes on through onEventSaved. A door's calendar closes back.
vi.mock('./pages/MapPage', () => ({
    MapPage: (p: any) => {
        const [open, setOpen] = React.useState(false);
        const openRef = React.useRef(false);
        openRef.current = open;
        const fromDoor = React.useRef(false);
        const editing = React.useRef<string | null>(null);
        const [calendar, setCalendar] = React.useState(false);
        const calendarFromDoor = React.useRef(false);
        const door = (taken?: () => void) => { if (!openRef.current) fromDoor.current = true; setOpen(true); taken?.(); };
        const forMap = () => { fromDoor.current = false; p.onNewPostLetGo?.(); setOpen(true); };
        React.useEffect(() => { if (p.openNewPost) door(p.onOpenNewPostHandled); }, [p.openNewPost]);
        React.useEffect(() => { if (p.openDraft) door(p.onDraftOpened); }, [p.openDraft]);
        React.useEffect(() => { if (p.copyEventPostId) door(p.onCopyEventHandled); }, [p.copyEventPostId]);
        React.useEffect(() => { if (p.editEventPostId) { editing.current = p.editEventPostId; door(p.onEditEventHandled); } }, [p.editEventPostId]);
        React.useEffect(() => { if (p.openCalendar) { calendarFromDoor.current = true; setCalendar(true); p.onOpenCalendarHandled?.(); } }, [p.openCalendar]);
        return (
            <div data-testid="map-page">
                <button data-testid="map-plus" onClick={forMap}>+</button>
                <button data-testid="map-card" onClick={() => p.onOpenItem('post-map')}>A pin's card</button>
                <button data-testid="map-calendar-button" onClick={() => { calendarFromDoor.current = false; setCalendar((c) => !c); }}>Calendar</button>
                {calendar && (
                    <div data-testid="map-calendar">
                        <button data-testid="calendar-close" onClick={() => {
                            setCalendar(false);
                            if (calendarFromDoor.current) p.onCalendarClosedBack?.();
                            calendarFromDoor.current = false;
                        }}>✕</button>
                        <button data-testid="calendar-event" onClick={() => { calendarFromDoor.current = false; p.onOpenItem('post-cal'); }}>An event</button>
                        <button data-testid="calendar-start" onClick={() => { calendarFromDoor.current = false; setCalendar(false); forMap(); }}>Start an event</button>
                    </div>
                )}
                {open && (
                    <div data-testid="map-new-post-panel">
                        <button data-testid="new-post-close" onClick={() => {
                            setOpen(false);
                            if (fromDoor.current) { fromDoor.current = false; p.onNewPostClosedBack?.(); }
                        }}>✕</button>
                        {/* An Offer or a Need posted: on to the Market's Your deals (MapPage handlePost). */}
                        <button data-testid="new-post-post" onClick={() => { setOpen(false); p.onNavigate('marketplace', 'deals_active'); }}>Post</button>
                        <button data-testid="new-post-create-event" onClick={() => { setOpen(false); p.onNavigate('marketplace', 'ev-made'); }}>Create Event</button>
                        {/* Save changes on an Edit: the real page goes on to the event it saved (MapPage handleSaveEvent, onEventSaved). */}
                        <button data-testid="new-post-save-edit" onClick={() => {
                            setOpen(false);
                            if (p.onEventSaved) p.onEventSaved(editing.current);
                            else p.onNavigate('marketplace', editing.current);
                        }}>Save changes</button>
                    </div>
                )}
            </div>
        );
    },
}));

vi.mock('./pages/ProjectsPage', () => ({
    ProjectsPage: ({ onNavigate }: any) => (
        <div data-testid="projects-page">
            <button data-testid="commons-new-poll" onClick={() => onNavigate('marketplace', 'new-poll')}>Poll</button>
            <button data-testid="commons-new-event" onClick={() => onNavigate('marketplace', 'new-event')}>Event</button>
            <button data-testid="commons-group-post" onClick={() => onNavigate('map-post', 'g1')}>Post here</button>
        </div>
    ),
}));

vi.mock('./pages/ChatTabPage', () => ({
    ChatTabPage: ({ onNavigate, onComposer, openForumDoor }: any) => (
        <div data-testid="chat-page" data-forum-topic={openForumDoor?.topic ?? ''}>
            <button data-testid="chat-view-post" onClick={() => onNavigate('marketplace', 'post-chat')}>View Post</button>
            <button data-testid="forum-make-need" onClick={() => onComposer({ ...IDEA, type: 'need', forumTopicId: 'topic-7' })}>Make this a Need</button>
        </div>
    ),
}));

vi.mock('./pages/ToolsPage', () => ({
    ToolsPage: ({ open, onComposer }: any) => (
        <div data-testid="tools-page" data-tool={`${open?.id}:${open?.screen}`}>
            <button data-testid="tool-offer" onClick={() => onComposer(IDEA)}>Offer this</button>
        </div>
    ),
}));
vi.mock('./pages/MessagesPage', () => ({ MessagesPage: () => <div data-testid="messages-page" /> }));
vi.mock('./pages/PeoplePage', () => ({ PeoplePage: () => <div data-testid="people-page" /> }));

const sidebar = () => document.querySelector('aside') as HTMLElement;
const tap = async (id: string) => { await act(async () => { fireEvent.click(await screen.findByTestId(id)); }); };
const goTo = async (tab: RegExp) => { await act(async () => { fireEvent.click(within(sidebar()).getByRole('button', { name: tab })); }); };
/** The one tab page drawn now. */
const onPage = () => ['home-page', 'marketplace-page', 'map-page', 'projects-page', 'chat-page'].filter((id) => screen.queryByTestId(id));

type NewPostDoor = { name: string; from: () => Promise<void>; door: string; lands: string; check?: () => void };
const NEW_POST_DOORS: NewPostDoor[] = [
    { name: "the Market's + ADD POST (W8)", from: () => goTo(/Market/), door: 'market-add-post', lands: 'marketplace-page' },
    { name: "Your deals' Post an Offer (Market)", from: () => goTo(/Market/), door: 'market-deals-post-offer', lands: 'marketplace-page' },
    { name: "Home's first post", from: async () => {}, door: 'home-first-post', lands: 'home-page' },
    { name: "Home's first Need", from: async () => {}, door: 'home-first-need', lands: 'home-page' },
    { name: "an idea's draft on Home", from: async () => {}, door: 'home-idea', lands: 'home-page' },
    { name: "Commons' Start something → Poll (not through the Market)", from: () => goTo(/Commons/), door: 'commons-new-poll', lands: 'projects-page' },
    { name: "Commons' Start something → Event", from: () => goTo(/Commons/), door: 'commons-new-event', lands: 'projects-page' },
    { name: "a group's Post here (Commons)", from: () => goTo(/Commons/), door: 'commons-group-post', lands: 'projects-page' },
    {
        name: "a forum topic's Make this a Need", from: () => goTo(/Chat/), door: 'forum-make-need', lands: 'chat-page',
        check: () => expect(screen.getByTestId('chat-page')).toHaveAttribute('data-forum-topic', 'topic-7'),
    },
    {
        name: "a tool's offer (the tool opens again over Home)", from: () => tap('home-tool'), door: 'tool-offer', lands: 'home-page',
        check: () => expect(screen.getByTestId('tools-page')).toHaveAttribute('data-tool', 'lemon-swap:list'),
    },
    {
        name: "an event's Edit, from its page in the Market (back on the event)",
        from: async () => { await goTo(/Market/); await tap('market-list-item'); }, door: 'event-edit', lands: 'marketplace-page',
        check: () => expect(screen.getByTestId('marketplace-page')).toHaveAttribute('data-open', 'post-list'),
    },
    {
        name: "an event's Change this date only (back on the event, not '#moved')",
        from: async () => { await goTo(/Market/); await tap('market-list-item'); }, door: 'event-copy-moved', lands: 'marketplace-page',
        check: () => expect(screen.getByTestId('marketplace-page')).toHaveAttribute('data-open', 'post-list'),
    },
];

describe('App: closing New Post returns the member to where the door was (W8)', () => {
    beforeEach(() => { vi.clearAllMocks(); h.noticePost = 'post-bell'; });

    it.each(NEW_POST_DOORS)('$name: New Post opens on the Map, and ✕ lands back there', async ({ from, door, lands, check }) => {
        render(<App />);
        await screen.findByTestId('home-page');
        await from();
        await tap(door);
        expect(await screen.findByTestId('map-new-post-panel')).toBeInTheDocument();
        expect(screen.queryByTestId('tools-page')).toBeNull();

        await tap('new-post-close');
        expect(await screen.findByTestId(lands)).toBeInTheDocument();
        expect(onPage()).toEqual([lands]);
        check?.();
    });

    it("the Map's own + is the Map's: ✕ leaves the member on the Map", async () => {
        render(<App />);
        await screen.findByTestId('home-page');
        await goTo(/Map/);
        await tap('map-plus');
        await tap('new-post-close');
        expect(onPage()).toEqual(['map-page']);
    });

    it('a door used once does not send a later + back: the Map\'s + after a Market door closes on the Map', async () => {
        render(<App />);
        await screen.findByTestId('home-page');
        await goTo(/Market/);
        await tap('market-add-post');
        await tap('new-post-close');
        expect(onPage()).toEqual(['marketplace-page']);
        await goTo(/Map/);
        await tap('map-plus');
        await tap('new-post-close');
        expect(onPage()).toEqual(['map-page']);
    });
});

type ItemDoor = { name: string; from: () => Promise<void>; door: string; words: string; lands: string };
const ITEM_DOORS: ItemDoor[] = [
    { name: "a map card (W9)", from: () => goTo(/Map/), door: 'map-card', words: 'Back to Map', lands: 'map-page' },
    { name: 'a Home card', from: async () => {}, door: 'home-card', words: 'Back to Home', lands: 'home-page' },
    { name: "a chat's View Post", from: () => goTo(/Chat/), door: 'chat-view-post', words: 'Back to Chat', lands: 'chat-page' },
    { name: "the Market's own list", from: () => goTo(/Market/), door: 'market-list-item', words: 'Back to Market', lands: 'marketplace-page' },
    {
        name: 'a post made from the Map\'s composer (where the new post is; no way back to the Map)',
        from: async () => { await goTo(/Map/); await tap('map-plus'); }, door: 'new-post-create-event', words: 'Back to Market', lands: 'marketplace-page',
    },
];

describe('App: Back from an item returns the member to where the door was (W9)', () => {
    beforeEach(() => { vi.clearAllMocks(); });

    it.each(ITEM_DOORS)('$name: the item opens in the Market, its Back says "$words" and lands there', async ({ from, door, words, lands }) => {
        render(<App />);
        await screen.findByTestId('home-page');
        await from();
        await tap(door);
        const back = await screen.findByTestId('market-back');
        expect(back.textContent).toBe(`← ${words}`);

        await act(async () => { fireEvent.click(back); });
        expect(await screen.findByTestId(lands)).toBeInTheDocument();
        expect(onPage()).toEqual([lands]);
    });

    it.each([['✕', 'new-post-close'], ['Save changes', 'new-post-save-edit']])("an event opened from a map card, then Edit and %s: back on the event, whose Back still goes to the Map", async (_way, leave) => {
        render(<App />);
        await screen.findByTestId('home-page');
        await goTo(/Map/);
        await tap('map-card');
        await tap('event-edit');
        await tap(leave);
        expect(screen.getByTestId('marketplace-page')).toHaveAttribute('data-open', 'post-map');
        const back = screen.getByTestId('market-back');
        expect(back.textContent).toBe('← Back to Map');
        await act(async () => { fireEvent.click(back); });
        expect(onPage()).toEqual(['map-page']);
    });
});

/**
 * A way back belongs to the listing its door opened (review of #3454 at c528e843): once the Market has moved on from that
 * listing, by itself or by its tab, an event's Edit or Copy opened later takes no way back from it. The event lands back
 * open with the Back it had when Edit was tapped.
 */
type EditWalk = { name: string; walk: () => Promise<void>; opens: string; words: string; lands: string };
const EDIT_WALKS: EditWalk[] = [
    {
        name: 'a Home card\'s event, edited there (its way back kept)',
        walk: () => tap('home-card'), opens: 'post-home', words: 'Back to Home', lands: 'home-page',
    },
    {
        name: 'a Home card, then the Market opens another listing itself (a tag, Your deals, a Pulse chip)',
        walk: async () => { await tap('home-card'); await tap('market-list-item'); }, opens: 'post-list', words: 'Back to Market', lands: 'marketplace-page',
    },
    {
        name: 'a Home card, then the Market\'s tab, then a listing from its list',
        walk: async () => { await tap('home-card'); await goTo(/Market/); await tap('market-list-item'); }, opens: 'post-list', words: 'Back to Market', lands: 'marketplace-page',
    },
    {
        name: 'a Home card, then another tab, then the Market by its tab and a listing from its list',
        walk: async () => { await tap('home-card'); await goTo(/Commons/); await goTo(/Market/); await tap('market-list-item'); },
        opens: 'post-list', words: 'Back to Market', lands: 'marketplace-page',
    },
    {
        name: 'a Home card, then the Market\'s tab, then the same listing again from its list (the Market\'s now, not the door\'s)',
        walk: async () => { await tap('home-card'); await goTo(/Market/); await tap('market-list-home-listing'); }, opens: 'post-home', words: 'Back to Market', lands: 'marketplace-page',
    },
];

describe('App: an event\'s Edit takes only the way back of the listing its door opened (review of #3454)', () => {
    beforeEach(() => { vi.clearAllMocks(); });

    it.each(EDIT_WALKS.flatMap((w) => [['✕', 'new-post-close'], ['Save changes', 'new-post-save-edit']].map(([way, leave]) => ({ ...w, way, leave }))))(
        '$name; Edit and $way: back on the event, its Back says "$words"', async ({ walk, opens, words, lands, leave }) => {
            render(<App />);
            await screen.findByTestId('home-page');
            await walk();
            await tap('event-edit');
            await tap(leave);
            expect(screen.getByTestId('marketplace-page')).toHaveAttribute('data-open', opens);
            const back = screen.getByTestId('market-back');
            expect(back.textContent).toBe(`← ${words}`);
            await act(async () => { fireEvent.click(back); });
            expect(onPage()).toEqual([lands]);
        });

    it('the same for Change this date only: a Home card, then the Market\'s tab and a listing from its list, then ✕', async () => {
        render(<App />);
        await screen.findByTestId('home-page');
        await tap('home-card');
        await goTo(/Market/);
        await tap('market-list-item');
        await tap('event-copy-moved');
        await tap('new-post-close');
        expect(screen.getByTestId('marketplace-page')).toHaveAttribute('data-open', 'post-list');
        expect(screen.getByTestId('market-back').textContent).toBe('← Back to Market');
    });
});

/*
 * THE INVARIANT (round 3 of #3454; lib/door-return.ts): a way back belongs to the door that set it; it is used at most once;
 * it is cleared when that door's flow ends (Save, ✕, Back, a tab change, an open by a bell row, a web push or a deep link);
 * and a door raised over an open composer keeps the first door's way back. One table: every door, by every ending, and where
 * ✕ or Back then lands. The review's probe walks (5af21f30) and round 1's walk (c528e843) are named rows at its end.
 */
type Landing = { page: string; open?: string; words?: string; check?: () => void };
const sidebarTap = (tab: RegExp) => goTo(tab);
const tapBell = async () => { await act(async () => { fireEvent.click(screen.getAllByTestId('bell-row')[0]); }); };
const tapPush = async () => { await act(async () => { h.pushOpen!('event.update', { screen: 'post', postId: h.noticePost }); }); };
async function landed(l: Landing) {
    expect(await screen.findByTestId(l.page)).toBeInTheDocument();
    expect(onPage()).toEqual([l.page]);
    if (l.open !== undefined) expect(screen.getByTestId('marketplace-page')).toHaveAttribute('data-open', l.open);
    if (l.words) expect(screen.getByTestId('market-back').textContent).toBe(`← ${l.words}`);
    l.check?.();
}
/** Back from the item open in the Market, and where it lands. */
async function backTo(page: string) {
    await tap('market-back');
    await landed({ page });
}
/** Another tab than `page`'s, to leave by. */
const awayFrom = (page: string) => (page === 'projects-page' ? /Home/ : /Commons/);
/**
 * Nothing left behind (THE INVARIANT 2, 3): on the Map no composer is open, its own + (with the gift sheet raised over it)
 * closes on the Map, its own calendar closes on the Map, and a notice tapped there opens its item with Back to Market.
 */
async function nothingStale() {
    await sidebarTap(/Map/);
    expect(screen.queryByTestId('map-new-post-panel')).toBeNull();
    expect(screen.queryByTestId('map-calendar')).toBeNull();
    await tap('map-plus');
    await tap('gift-something-else');
    await tap('new-post-close');
    await landed({ page: 'map-page' });
    await tap('map-calendar-button');
    await tap('calendar-close');
    await landed({ page: 'map-page' });
    h.noticePost = 'post-home';
    await tapBell();
    await landed({ page: 'marketplace-page', open: 'post-home', words: 'Back to Market' });
    await backTo('marketplace-page');
}

type ComposerDoor = {
    name: string; open: () => Promise<void>; lands: Landing;
    /** How it posts: an Offer or a Need, a new event, or an event's Edit saved (back on the event). */
    save: 'post' | 'event' | 'edit';
    /** An event's Edit or Copy: the event's form, which no refused Need stands over. */
    eventForm?: boolean;
    /** Where Back from the event then lands (an Edit or a Copy). */
    itemBack?: string;
};
const COMPOSER_DOORS: ComposerDoor[] = [
    { name: "Home's first post", open: () => tap('home-first-post'), lands: { page: 'home-page' }, save: 'post' },
    { name: "Home's first Need", open: () => tap('home-first-need'), lands: { page: 'home-page' }, save: 'post' },
    { name: "Home's idea", open: () => tap('home-idea'), lands: { page: 'home-page' }, save: 'post' },
    { name: "the gift sheet's Something else, on Home", open: () => tap('gift-something-else'), lands: { page: 'home-page' }, save: 'post' },
    { name: "the gift sheet's idea, on Home", open: () => tap('gift-idea'), lands: { page: 'home-page' }, save: 'post' },
    { name: "the Market's + ADD POST (W8)", open: async () => { await sidebarTap(/Market/); await tap('market-add-post'); }, lands: { page: 'marketplace-page' }, save: 'post' },
    { name: "Your deals' Post an Offer", open: async () => { await sidebarTap(/Market/); await tap('market-deals-post-offer'); }, lands: { page: 'marketplace-page' }, save: 'post' },
    { name: "Commons' Start something → Poll", open: async () => { await sidebarTap(/Commons/); await tap('commons-new-poll'); }, lands: { page: 'projects-page' }, save: 'post' },
    { name: "Commons' Start something → Event", open: async () => { await sidebarTap(/Commons/); await tap('commons-new-event'); }, lands: { page: 'projects-page' }, save: 'event' },
    { name: "a group's Post here", open: async () => { await sidebarTap(/Commons/); await tap('commons-group-post'); }, lands: { page: 'projects-page' }, save: 'post' },
    {
        name: "a forum topic's Make this a Need", open: async () => { await sidebarTap(/Chat/); await tap('forum-make-need'); }, save: 'post',
        lands: { page: 'chat-page', check: () => expect(screen.getByTestId('chat-page')).toHaveAttribute('data-forum-topic', 'topic-7') },
    },
    {
        name: "a tool's offer", open: async () => { await tap('home-tool'); await tap('tool-offer'); }, save: 'post',
        lands: { page: 'home-page', check: () => expect(screen.getByTestId('tools-page')).toHaveAttribute('data-tool', 'lemon-swap:list') },
    },
    {
        name: "an event's Edit, on a listing the Market opened", open: async () => { await sidebarTap(/Market/); await tap('market-list-item'); await tap('event-edit'); },
        lands: { page: 'marketplace-page', open: 'post-list', words: 'Back to Market' }, save: 'edit', eventForm: true, itemBack: 'marketplace-page',
    },
    {
        name: "an event's Edit, on a Home card's event", open: async () => { await tap('home-card'); await tap('event-edit'); },
        lands: { page: 'marketplace-page', open: 'post-home', words: 'Back to Home' }, save: 'edit', eventForm: true, itemBack: 'home-page',
    },
    {
        name: "an event's Edit, on a map card's event", open: async () => { await sidebarTap(/Map/); await tap('map-card'); await tap('event-edit'); },
        lands: { page: 'marketplace-page', open: 'post-map', words: 'Back to Map' }, save: 'edit', eventForm: true, itemBack: 'map-page',
    },
    {
        name: "an event's Copy (Change this date only), on a Home card's event", open: async () => { await tap('home-card'); await tap('event-copy-moved'); },
        lands: { page: 'marketplace-page', open: 'post-home', words: 'Back to Home' }, save: 'event', eventForm: true, itemBack: 'home-page',
    },
    { name: "the Map's own +", open: async () => { await sidebarTap(/Map/); await tap('map-plus'); }, lands: { page: 'map-page' }, save: 'post' },
    {
        name: "the calendar's Start an event (the Map's)", open: async () => { await sidebarTap(/Map/); await tap('map-calendar-button'); await tap('calendar-start'); },
        lands: { page: 'map-page' }, save: 'event',
    },
];
type ComposerEnding = { name: string; applies?: (d: ComposerDoor) => boolean; run: (d: ComposerDoor) => Promise<void> };
const COMPOSER_ENDINGS: ComposerEnding[] = [
    {
        name: '✕', run: async (d) => {
            await tap('new-post-close');
            await landed(d.lands);
            if (d.itemBack) await backTo(d.itemBack);
        },
    },
    {
        name: 'Save', run: async (d) => {
            if (d.save === 'edit') {
                // Back on the event, with the Back it had; the composer's way back used up there.
                await tap('new-post-save-edit');
                await landed(d.lands);
                await backTo(d.itemBack!);
            } else {
                // A post made goes on to the Market, where it is: no way back, and none left behind.
                await tap(d.save === 'event' ? 'new-post-create-event' : 'new-post-post');
                await landed({ page: 'marketplace-page' });
                if (d.save === 'event') await landed({ page: 'marketplace-page', open: 'ev-made', words: 'Back to Market' });
            }
            await nothingStale();
        },
    },
    {
        name: 'a tab change', run: async (d) => {
            await sidebarTap(awayFrom(d.lands.page));
            await nothingStale();
        },
    },
    {
        name: "a second door over it: the gift sheet's Something else", applies: (d) => !d.eventForm, run: async (d) => {
            await tap('gift-something-else');
            expect(screen.getByTestId('map-new-post-panel')).toBeInTheDocument();
            await tap('new-post-close');
            await landed(d.lands);
        },
    },
    {
        name: "a second door over it: the gift sheet's idea", applies: (d) => !d.eventForm, run: async (d) => {
            await tap('gift-idea');
            expect(screen.getByTestId('map-new-post-panel')).toBeInTheDocument();
            await tap('new-post-close');
            await landed(d.lands);
        },
    },
    {
        name: 'a bell row tapped over it (its own door)', run: async () => {
            h.noticePost = 'post-later';
            await tapBell();
            await landed({ page: 'marketplace-page', open: 'post-later', words: 'Back to Market' });
            await backTo('marketplace-page');
            await nothingStale();
        },
    },
    {
        name: 'a web push tapped over it (its own door)', run: async () => {
            h.noticePost = 'post-later';
            await tapPush();
            await landed({ page: 'marketplace-page', open: 'post-later', words: 'Back to Market' });
            await backTo('marketplace-page');
            await nothingStale();
        },
    },
];

type TableItemDoor = { name: string; before?: () => void; start?: string; open: () => Promise<void>; id: string; words: string; lands: string };
const notice = (id: string) => () => { h.noticePost = id; };
const ITEM_DOORS_ALL: TableItemDoor[] = [
    { name: 'a Home card', open: () => tap('home-card'), id: 'post-home', words: 'Back to Home', lands: 'home-page' },
    { name: 'a map card (W9)', open: async () => { await sidebarTap(/Map/); await tap('map-card'); }, id: 'post-map', words: 'Back to Map', lands: 'map-page' },
    {
        name: "the Map's calendar's event", open: async () => { await sidebarTap(/Map/); await tap('map-calendar-button'); await tap('calendar-event'); },
        id: 'post-cal', words: 'Back to Map', lands: 'map-page',
    },
    { name: "a chat's View Post", open: async () => { await sidebarTap(/Chat/); await tap('chat-view-post'); }, id: 'post-chat', words: 'Back to Chat', lands: 'chat-page' },
    { name: "the Market's own list", open: async () => { await sidebarTap(/Market/); await tap('market-list-item'); }, id: 'post-list', words: 'Back to Market', lands: 'marketplace-page' },
    { name: 'a bell row on Home', before: notice('post-bell'), open: tapBell, id: 'post-bell', words: 'Back to Home', lands: 'home-page' },
    { name: 'a bell row on the Map', before: notice('post-bell'), open: async () => { await sidebarTap(/Map/); await tapBell(); }, id: 'post-bell', words: 'Back to Market', lands: 'marketplace-page' },
    { name: 'a bell row in the Market', before: notice('post-bell'), open: async () => { await sidebarTap(/Market/); await tapBell(); }, id: 'post-bell', words: 'Back to Market', lands: 'marketplace-page' },
    { name: 'a web push on Commons', before: notice('post-bell'), open: async () => { await sidebarTap(/Commons/); await tapPush(); }, id: 'post-bell', words: 'Back to Commons', lands: 'projects-page' },
    { name: 'a web push on the Map', before: notice('post-bell'), open: async () => { await sidebarTap(/Map/); await tapPush(); }, id: 'post-bell', words: 'Back to Market', lands: 'marketplace-page' },
    {
        name: 'a deep link the app opened on (/?post=)', before: () => { window.history.replaceState(null, '', '/?post=post-link'); }, start: 'marketplace-page',
        open: async () => { await waitForOpen('post-link'); }, id: 'post-link', words: 'Back to Market', lands: 'marketplace-page',
    },
    {
        name: "a post made from the Map's composer", open: async () => { await sidebarTap(/Map/); await tap('map-plus'); await tap('new-post-create-event'); },
        id: 'ev-made', words: 'Back to Market', lands: 'marketplace-page',
    },
    { name: "the gift sheet's See my Offer, on the Map", open: async () => { await sidebarTap(/Map/); await tap('gift-see-offer'); }, id: 'post-offer', words: 'Back to Market', lands: 'marketplace-page' },
];
async function waitForOpen(id: string) {
    const market = await screen.findByTestId('marketplace-page');
    await act(async () => {});
    expect(market).toHaveAttribute('data-open', id);
}
const ITEM_ENDINGS: Array<{ name: string; run: (d: TableItemDoor) => Promise<void> }> = [
    { name: 'Back', run: async (d) => { await backTo(d.lands); } },
    {
        name: 'a tab change, then a listing from the Market\'s list', run: async (d) => {
            await sidebarTap(awayFrom(d.lands));
            await sidebarTap(/Market/);
            await landed({ page: 'marketplace-page', open: '' });
            await tap('market-list-item');
            await landed({ page: 'marketplace-page', open: 'post-list', words: 'Back to Market' });
            await backTo('marketplace-page');
        },
    },
    {
        name: 'Edit, then ✕', run: async (d) => {
            await tap('event-edit');
            await tap('new-post-close');
            await landed({ page: 'marketplace-page', open: d.id, words: d.words });
            await backTo(d.lands);
        },
    },
    {
        name: 'Edit, then Save', run: async (d) => {
            await tap('event-edit');
            await tap('new-post-save-edit');
            await landed({ page: 'marketplace-page', open: d.id, words: d.words });
            await backTo(d.lands);
        },
    },
    {
        // Review of #3454 at 5af21f30, finding 1, for every door: a saved Edit leaves no way back for a notice tapped later.
        name: 'Edit, then Save, then the Map and a notice about it', run: async (d) => {
            await tap('event-edit');
            await tap('new-post-save-edit');
            await sidebarTap(/Map/);
            h.noticePost = d.id;
            await tapBell();
            await landed({ page: 'marketplace-page', open: d.id, words: 'Back to Market' });
            await backTo('marketplace-page');
        },
    },
    {
        name: 'a second door over it: the Market opens another listing itself', run: async () => {
            await tap('market-list-item');
            await landed({ page: 'marketplace-page', open: 'post-list', words: 'Back to Market' });
            await backTo('marketplace-page');
        },
    },
    {
        name: 'a second door over it: a bell row', run: async () => {
            h.noticePost = 'post-later';
            await tapBell();
            await landed({ page: 'marketplace-page', open: 'post-later', words: 'Back to Market' });
            await backTo('marketplace-page');
        },
    },
    {
        name: 'a second door over it: a web push', run: async () => {
            h.noticePost = 'post-later';
            await tapPush();
            await landed({ page: 'marketplace-page', open: 'post-later', words: 'Back to Market' });
            await backTo('marketplace-page');
        },
    },
];

type CalendarDoor = { name: string; open: () => Promise<void>; lands: string };
const CALENDAR_DOORS: CalendarDoor[] = [
    { name: "Home's Calendar ›", open: () => tap('home-calendar'), lands: 'home-page' },
    { name: "the Market's calendar", open: async () => { await sidebarTap(/Market/); await tap('market-calendar'); }, lands: 'marketplace-page' },
    { name: "the Map's own calendar button", open: async () => { await sidebarTap(/Map/); await tap('map-calendar-button'); }, lands: 'map-page' },
];
const CALENDAR_ENDINGS: Array<{ name: string; run: (d: CalendarDoor) => Promise<void> }> = [
    { name: '✕', run: async (d) => { await tap('calendar-close'); await landed({ page: d.lands }); } },
    {
        name: 'an event from it, then Back', run: async () => {
            await tap('calendar-event');
            await landed({ page: 'marketplace-page', open: 'post-cal', words: 'Back to Map' });
            await backTo('map-page');
            await nothingStale();
        },
    },
    { name: "its Start an event, then ✕ (the Map's composer)", run: async () => { await tap('calendar-start'); await tap('new-post-close'); await landed({ page: 'map-page' }); await nothingStale(); } },
    { name: 'a tab change', run: async (d) => { await sidebarTap(awayFrom(d.lands)); await nothingStale(); } },
    {
        name: 'a bell row tapped over it (its own door)', run: async () => {
            h.noticePost = 'post-later';
            await tapBell();
            await landed({ page: 'marketplace-page', open: 'post-later', words: 'Back to Market' });
            await backTo('marketplace-page');
            await nothingStale();
        },
    },
];

type Row = { name: string; before?: () => void; start?: string; walk: () => Promise<void> };
const NAMED_ROWS: Row[] = [
    ...(['new-post-close', 'new-post-save-edit'] as const).map((leave): Row => ({
        name: `round 1's walk (c528e843): a Home card, the Market's tab, a listing from its list, Edit, then ${leave === 'new-post-close' ? '✕' : 'Save'}: Back to Market`,
        walk: async () => {
            await tap('home-card');
            await sidebarTap(/Market/);
            await tap('market-list-item');
            await tap('event-edit');
            await tap(leave);
            await landed({ page: 'marketplace-page', open: 'post-list', words: 'Back to Market' });
            await backTo('marketplace-page');
        },
    })),
    ...([['a bell row', tapBell], ['a web push', tapPush]] as const).map(([how, open]): Row => ({
        name: `review probe 1 (5af21f30, finding 1): a Home card's event E, Edit, Save, the Map's tab, then ${how} about E: Back to Market`,
        walk: async () => {
            await tap('home-card');
            await tap('event-edit');
            await tap('new-post-save-edit');
            await landed({ page: 'marketplace-page', open: 'post-home', words: 'Back to Home' });
            await sidebarTap(/Map/);
            h.noticePost = 'post-home';
            await open();
            await landed({ page: 'marketplace-page', open: 'post-home', words: 'Back to Market' });
            await backTo('marketplace-page');
        },
    })),
    {
        name: "review probe 1's control: a Home card's event E, the Map's tab, then a bell row about E: Back to Market",
        walk: async () => {
            await tap('home-card');
            await sidebarTap(/Map/);
            h.noticePost = 'post-home';
            await tapBell();
            await landed({ page: 'marketplace-page', open: 'post-home', words: 'Back to Market' });
        },
    },
    {
        name: "review probe 2 (5af21f30, finding 2): Home's first Need, refused, the gift sheet's Something else, then ✕: back on Home",
        walk: async () => { await tap('home-first-need'); await tap('gift-something-else'); await tap('new-post-close'); expect(onPage()).toEqual(['home-page']); },
    },
    {
        name: "review probe 3 (5af21f30, finding 2): the Market's + ADD POST, a Need refused, the gift sheet's Something else, then ✕: back in the Market",
        walk: async () => {
            await sidebarTap(/Market/);
            await tap('market-add-post');
            await tap('gift-something-else');
            await tap('new-post-close');
            expect(onPage()).toEqual(['marketplace-page']);
        },
    },
    {
        name: "review finding 2's forum topic: Make this a Need, refused, the gift sheet's idea, then ✕: back on the topic",
        walk: async () => {
            await sidebarTap(/Chat/);
            await tap('forum-make-need');
            await tap('gift-idea');
            await tap('new-post-close');
            await landed({ page: 'chat-page', check: () => expect(screen.getByTestId('chat-page')).toHaveAttribute('data-forum-topic', 'topic-7') });
        },
    },
];

const TABLE: Row[] = [
    ...COMPOSER_DOORS.flatMap((d) => COMPOSER_ENDINGS.filter((e) => e.applies?.(d) ?? true).map((e): Row => ({
        name: `New Post by ${d.name} × ${e.name}`, walk: async () => { await d.open(); expect(screen.getByTestId('map-new-post-panel')).toBeInTheDocument(); await e.run(d); },
    }))),
    ...ITEM_DOORS_ALL.flatMap((d) => ITEM_ENDINGS.map((e): Row => ({
        name: `an item by ${d.name} × ${e.name}`, before: d.before, start: d.start,
        walk: async () => { await d.open(); await landed({ page: 'marketplace-page', open: d.id, words: d.words }); await e.run(d); },
    }))),
    ...CALENDAR_DOORS.flatMap((d) => CALENDAR_ENDINGS.map((e): Row => ({
        name: `the calendar by ${d.name} × ${e.name}`, walk: async () => { await d.open(); expect(screen.getByTestId('map-calendar')).toBeInTheDocument(); await e.run(d); },
    }))),
    ...NAMED_ROWS,
];

describe('App: THE INVARIANT, every door × every ending (round 3 of #3454, lib/door-return.ts)', () => {
    beforeEach(() => { vi.clearAllMocks(); h.noticePost = 'post-bell'; window.history.replaceState(null, '', '/'); });

    it.each(TABLE)('$name', async ({ before, start, walk }) => {
        before?.();
        render(<App />);
        await screen.findByTestId(start ?? 'home-page');
        await walk();
    });
});
