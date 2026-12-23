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

vi.mock('./components/InstallPrompt', () => ({ InstallPrompt: () => null }));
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

// The Map keeps what the real one does: a door's composer (openNewPost, a draft, an event's Copy or Edit) is the door's, and its
// ✕ calls back; the page's own + is the Map's. A card opens its item through onOpenItem; a post made goes on to the Market.
vi.mock('./pages/MapPage', () => ({
    MapPage: (p: any) => {
        const [open, setOpen] = React.useState(false);
        const fromDoor = React.useRef(false);
        const editing = React.useRef<string | null>(null);
        const door = (taken?: () => void) => { fromDoor.current = true; setOpen(true); taken?.(); };
        React.useEffect(() => { if (p.openNewPost) door(p.onOpenNewPostHandled); }, [p.openNewPost]);
        React.useEffect(() => { if (p.openDraft) door(p.onDraftOpened); }, [p.openDraft]);
        React.useEffect(() => { if (p.copyEventPostId) door(p.onCopyEventHandled); }, [p.copyEventPostId]);
        React.useEffect(() => { if (p.editEventPostId) { editing.current = p.editEventPostId; door(p.onEditEventHandled); } }, [p.editEventPostId]);
        return (
            <div data-testid="map-page">
                <button data-testid="map-plus" onClick={() => { fromDoor.current = false; setOpen(true); }}>+</button>
                <button data-testid="map-card" onClick={() => p.onOpenItem('post-map')}>A pin's card</button>
                {open && (
                    <div data-testid="map-new-post-panel">
                        <button data-testid="new-post-close" onClick={() => {
                            setOpen(false);
                            if (fromDoor.current) { fromDoor.current = false; p.onNewPostClosedBack?.(); }
                        }}>✕</button>
                        <button data-testid="new-post-create-event" onClick={() => { setOpen(false); p.onNavigate('marketplace', 'ev-made'); }}>Create Event</button>
                        {/* Save changes on an Edit: the real page goes on to the event it saved (MapPage handleSaveEvent). */}
                        <button data-testid="new-post-save-edit" onClick={() => { setOpen(false); p.onNavigate('marketplace', editing.current); }}>Save changes</button>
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
    beforeEach(() => { vi.clearAllMocks(); });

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
