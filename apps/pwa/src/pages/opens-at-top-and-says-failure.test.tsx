/**
 * Sweep B22 (23 Dec 2026), the web's two rules for the screens it names, case by case:
 *
 * 1. A part that opens in place opens at its top (W31 = N13): Settings' subpages, the Pulse's Your channels and Add to
 *    Pulse, Contacts' Add. The box the page scrolls in (Settings' overlay, the app's <main>) kept the scroll of the part
 *    before, so Notification Preferences opened at its bottom. Back to the list puts it where the member left it.
 * 2. An action shows it is busy, then says a failure, never nothing (S12, S14, B22's ChannelsPage): Contacts' Unblock, the
 *    Pulse's Load more and a chip tapped while another loads, a channel's Remove and Make main.
 *
 * jsdom lays nothing out, so the box's scroll is a number the test keeps (scrollBox) and a scroll event says it moved.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { newContactId, putContact, readContactsCopy, toEd25519Pkcs8, type ContactsCopyWire } from '@beanpool/core';
import * as api from '../lib/api';
import * as features from '../lib/features';
import * as blocklist from '../lib/blocklist';
import { memoryIndexedDB } from '../lib/memory-indexeddb';
import { importIdentity, type BeanPoolIdentity } from '../lib/identity';
import { changeContacts, resetContactsStoreForTest } from '../lib/contacts-store';
import { SettingsPage } from './SettingsPage';
import { openSettingsSection } from '../lib/settings-nav.test-support';
import type { SettingsSection } from '../lib/settings-sections';
import { PulsePage } from './PulsePage';
import { ChannelsPage } from './ChannelsPage';
import { ContactsPage } from './ContactsPage';

vi.mock('../lib/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/api')>()),
    getNotificationPreferences: vi.fn(async () => ({})),
    updateNotificationPreferences: vi.fn(async () => ({ success: true })),
    getMemberPreferences: vi.fn(async () => ({})),
    getMemberProfile: vi.fn(async () => ({})),
    getNodeStats: vi.fn(async () => null),
    getCommunityHealth: vi.fn(async () => ({})),
    getFriends: vi.fn(async () => []),
    getPulseFeed: vi.fn(),
    getMemberChannels: vi.fn(async () => ({ channels: [] })),
    getPulseNudges: vi.fn(async () => ({ nudges: [] })),
    updateMemberChannel: vi.fn(),
    deleteMemberChannel: vi.fn(),
    getMyInvites: vi.fn(async () => ({ invites: [] })),
}));
vi.mock('../lib/features', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/features')>()),
    useCommunityInfo: vi.fn(() => ({ profile: 'local', features: { beans: true } })),
}));
vi.mock('../lib/blocklist', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/blocklist')>()),
    isUserBlocked: vi.fn(() => false),
    unblockUser: vi.fn(),
    loadBlocklist: vi.fn(async () => []),
}));
vi.mock('./PulseIntakePage', () => ({ PulseIntakePage: () => <div data-testid="pulse-intake-page" /> }));

const seed = ed25519.utils.randomSecretKey();
const me: BeanPoolIdentity = { publicKey: bytesToHex(ed25519.getPublicKey(seed)), privateKey: bytesToHex(toEd25519Pkcs8(seed)), callsign: 'ana', createdAt: '2026-11-12T00:00:00.000Z' };
const sam = 'ab'.repeat(32);

// The community's contacts copy, enough for the store to save and read (as ContactsPage.test.tsx's).
let kept: ContactsCopyWire | null = null;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
function community(url: string, init: RequestInit = {}): Response {
    if (!url.endsWith('/api/contacts/copy')) return json(404, { code: 'no_former' });
    if ((init.method ?? 'GET') === 'GET') return kept ? json(200, kept) : json(404, { code: 'no_copy' });
    const body = JSON.parse(String(init.body)) as ContactsCopyWire;
    const read = readContactsCopy(body);
    if (!read.ok) return json(400, { code: 'bad_copy' });
    kept = body;
    return json(200, { seq: read.copy.seq });
}

/** The box the page scrolls in, with a scroll the test can set and read. */
function scrollBox() {
    const box = screen.getByTestId('box');
    let at = 0;
    Object.defineProperty(box, 'scrollTop', { configurable: true, get: () => at, set: (n: number) => { at = n; } });
    return {
        get top() { return at; },
        scrollTo(n: number) { at = n; box.dispatchEvent(new Event('scroll')); },
    };
}
const inBox = (page: ReactNode) => render(<div data-testid="box" style={{ overflowY: 'auto' }}>{page}</div>);

/** A promise the test settles by hand, to see the busy state while it waits. */
function held<T>() {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}

const channel = (over: Partial<api.MemberCreatorChannel>): api.MemberCreatorChannel => ({
    id: 'c1', platform: 'youtube', url: 'https://youtube.com/@riverside', handle: '@riverside', category: 'food',
    isPrimaryVideo: true, supportsAutolist: true, oauthVerifiedAt: null, syndicateToNode: true, ...over,
});
// Each post from its own member: these tests are about pages kept, not about one person's run folding (PulsePage.fold.test.tsx).
const feedItem = (id: string, title: string): api.PulseFeedItem => ({
    id, ownerPubkey: `owner-${id}`, url: `https://youtube.com/watch?v=${id}`, platform: 'youtube', category: 'food', title,
    thumbnailUrl: null, callsign: 'GreenThumb', avatarUrl: null, source: 'user', isVerified: false, publishedAt: null,
} as api.PulseFeedItem);

async function linkedContact(key: string) {
    await changeContacts(me, (l) => putContact(l, {
        id: newContactId(), name: 'Sam Jones', phones: [], emails: [], note: '', invite: null,
        links: [{ key, community: api.nodeAddress(), callsign: 'sam', how: 'profile', at: '2026-11-12T01:00:00.000Z' }],
    }));
}

beforeEach(async () => {
    kept = null;
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => community(url, init)));
    resetContactsStoreForTest();
    await importIdentity(me);
    vi.mocked(api.getPulseFeed).mockReset().mockResolvedValue({ items: [], nextCursor: null } as any);
    vi.mocked(api.getMemberChannels).mockReset().mockResolvedValue({ channels: [] } as any);
    vi.mocked(blocklist.isUserBlocked).mockReset().mockReturnValue(false);
    vi.mocked(blocklist.unblockUser).mockReset();
    vi.mocked(features.useCommunityInfo).mockReturnValue({ profile: 'local', features: { beans: true } } as any);
});
afterEach(() => {
    cleanup();
    resetContactsStoreForTest();
    vi.unstubAllGlobals();
});

// ── 1. A part that opens in place opens at its top; Back puts the list back where it was ───────────────────────────
type OpensCase = { name: string; page: () => ReactNode; ready: () => Promise<unknown>; first?: () => void; open: () => void; opened: () => Promise<unknown>; back?: () => void };
const settings = () => <SettingsPage identity={me} onIdentityUpdated={() => {}} onBack={() => {}} themePreference="system" onThemePreferenceChange={() => {}} />;
/** A Settings row, by its button's name (the row's words, its line under them and any emoji before them). */
const rowButton = (row: string) => ({ name: new RegExp(row.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')) });
const settingsRow = (section: SettingsSection, row: string, heading: RegExp): OpensCase => ({
    name: `Settings › ${row}`,
    page: settings,
    first: () => openSettingsSection(section),
    ready: () => screen.findByRole('button', rowButton(row)),
    open: () => fireEvent.click(screen.getByRole('button', rowButton(row))),
    opened: () => screen.findByRole('heading', { name: heading }),
    back: () => fireEvent.click(screen.getByText('← Back to Settings')),
});
const OPENS: OpensCase[] = [
    settingsRow('app', 'Notification Preferences', /Notification Preferences/),
    settingsRow('system', 'Database Health & Stats', /Database/),
    settingsRow('system', 'Advanced / Subsystem', /Advanced/),
    settingsRow('legal', 'Manage Blocked Members', /Blocked/),
    {
        name: 'Pulse › Your channels',
        page: () => <PulsePage identity={me} onOpenProfile={() => {}} />,
        ready: () => screen.findByRole('button', { name: 'Manage your channels' }),
        open: () => fireEvent.click(screen.getByRole('button', { name: 'Manage your channels' })),
        opened: () => screen.findByRole('heading', { name: 'Channels & Showcase' }),
        back: () => fireEvent.click(screen.getByRole('button', { name: 'Go back' })),
    },
    {
        name: 'Pulse › Add to Pulse',
        page: () => <PulsePage identity={me} onOpenProfile={() => {}} />,
        ready: () => screen.findByTestId('pulse-add-quiet'),
        open: () => fireEvent.click(screen.getByTestId('pulse-add-quiet')),
        opened: () => screen.findByTestId('pulse-intake-page'),
    },
    {
        name: 'Contacts › Add',
        page: () => <ContactsPage identity={me} onBack={() => {}} onMessage={() => {}} />,
        ready: () => screen.findByText('＋ Add'),
        open: () => fireEvent.click(screen.getByText('＋ Add')),
        opened: () => screen.findByRole('button', { name: 'Add' }),
        back: () => fireEvent.click(screen.getByText('← Back')),
    },
];

describe('a part that opens in place opens at its top (W31 = N13)', () => {
    it.each(OPENS)('$name', async (c) => {
        inBox(c.page());
        c.first?.();
        await c.ready();
        const box = scrollBox();
        box.scrollTo(900);
        await act(async () => { c.open(); });
        await c.opened();
        expect(box.top).toBe(0);
        if (!c.back) return;
        await act(async () => { c.back!(); });
        await c.ready();
        expect(box.top).toBe(900);
    });

    it('Settings, two steps in and out: the index, a section and its page each open at their top, and each Back finds its own place', async () => {
        inBox(settings());
        const box = scrollBox();
        box.scrollTo(120);
        await act(async () => { openSettingsSection('app'); });
        expect(box.top).toBe(0);
        box.scrollTo(640);
        await act(async () => { fireEvent.click(screen.getByRole('button', rowButton('Notification Preferences'))); });
        expect(box.top).toBe(0);
        const back = () => act(async () => { fireEvent.click(screen.getByText('← Back to Settings')); });
        await back();
        expect(box.top).toBe(640);
        await back();
        expect(box.top).toBe(120);
        // Another visit starts at the section's top, and so does the way back to it when nothing was scrolled.
        await act(async () => { openSettingsSection('app'); });
        expect(box.top).toBe(0);
        await act(async () => { fireEvent.click(screen.getByRole('button', rowButton('Notification Preferences'))); });
        await back();
        expect(box.top).toBe(0);
    });
});

describe('Back on the Pulse feed keeps its posts on screen while it reads again', () => {
    it('so the scroll it comes back to is still there: no page spinner, the refresh turns', async () => {
        vi.mocked(api.getPulseFeed).mockResolvedValueOnce({ items: [feedItem('p1', 'Seed saving at the hall')], nextCursor: null } as any);
        const again = held<any>();
        vi.mocked(api.getPulseFeed).mockReturnValueOnce(again.promise);
        inBox(<PulsePage identity={me} onOpenProfile={() => {}} />);
        await screen.findByText('Seed saving at the hall');
        const box = scrollBox();
        box.scrollTo(900);
        fireEvent.click(screen.getByRole('button', { name: 'Manage your channels' }));
        await screen.findByRole('heading', { name: 'Channels & Showcase' });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Go back' })); });
        expect(screen.getByText('Seed saving at the hall')).toBeInTheDocument();
        expect(screen.queryByText('Loading community feed…')).toBeNull();
        expect(screen.getByRole('button', { name: 'Refresh feed' })).toBeDisabled();
        expect(box.top).toBe(900);
        await act(async () => { again.resolve({ items: [feedItem('p1', 'Seed saving at the hall'), feedItem('p2', 'A new one')], nextCursor: null }); });
        expect(screen.getByText('A new one')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Refresh feed' })).toBeEnabled();
    });

    // Review of #3462: the read that lands must not drop the pages Load more had added, or the page shrinks to its first
    // page and the place Back put the member at is cut to that page's end. jsdom lays nothing out, so the test holds what
    // keeps the place: every post still on the page once the read lands, and Load more going on from the last of them.
    /** The feed with two pages loaded (Load more tapped once) and the member gone to Your channels. */
    async function twoPagesThenChannels() {
        vi.mocked(api.getPulseFeed)
            .mockResolvedValueOnce({ items: [feedItem('p1', 'Seed saving at the hall'), feedItem('p2', 'Bread swap')], nextCursor: 'c1' } as any)
            .mockResolvedValueOnce({ items: [feedItem('p3', 'Mending night')], nextCursor: 'c2' } as any);
        inBox(<PulsePage identity={me} onOpenProfile={() => {}} />);
        const more = await screen.findByRole('button', { name: 'Load more posts' });
        await act(async () => { fireEvent.click(more); });
        await screen.findByText('Mending night');
        const box = scrollBox();
        box.scrollTo(900);
        fireEvent.click(screen.getByRole('button', { name: 'Manage your channels' }));
        await screen.findByRole('heading', { name: 'Channels & Showcase' });
        vi.mocked(api.getPulseFeed).mockClear();
        return box;
    }

    it('with two pages loaded, the read goes on down the cursor until it has as many posts: none is dropped', async () => {
        const box = await twoPagesThenChannels();
        // A post came in meanwhile: the first page now ends one post sooner, and the read goes on from there.
        vi.mocked(api.getPulseFeed)
            .mockResolvedValueOnce({ items: [feedItem('p0', 'A new one'), feedItem('p1', 'Seed saving at the hall')], nextCursor: 'c1b' } as any)
            .mockResolvedValueOnce({ items: [feedItem('p2', 'Bread swap'), feedItem('p3', 'Mending night')], nextCursor: 'c2b' } as any);
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Go back' })); });
        await waitFor(() => expect(screen.getByText('A new one')).toBeInTheDocument());
        for (const title of ['Seed saving at the hall', 'Bread swap', 'Mending night']) expect(screen.getByText(title)).toBeInTheDocument();
        expect(box.top).toBe(900);
        const reads = vi.mocked(api.getPulseFeed).mock.calls.map(([o]) => ({ cursor: o?.cursor ?? null, limit: o?.limit }));
        expect(reads).toEqual([{ cursor: null, limit: 20 }, { cursor: 'c1b', limit: 50 }]);
        vi.mocked(api.getPulseFeed).mockResolvedValueOnce({ items: [], nextCursor: null } as any);
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Load more posts' })); });
        expect(vi.mocked(api.getPulseFeed).mock.calls[2]?.[0]?.cursor, 'Load more goes on from the last post on the page').toBe('c2b');
    });

    it('a later page of that read that does not come back leaves the list as it was, and says so', async () => {
        const box = await twoPagesThenChannels();
        vi.mocked(api.getPulseFeed)
            .mockResolvedValueOnce({ items: [feedItem('p0', 'A new one'), feedItem('p1', 'Seed saving at the hall')], nextCursor: 'c1b' } as any)
            .mockRejectedValueOnce(new Error('Network request failed'));
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Go back' })); });
        await screen.findByText('Network request failed');
        for (const title of ['Seed saving at the hall', 'Bread swap', 'Mending night']) expect(screen.getByText(title)).toBeInTheDocument();
        expect(screen.queryByText('A new one')).toBeNull();
        expect(box.top).toBe(900);
        expect(screen.getByRole('button', { name: 'Refresh feed' })).toBeEnabled();
    });
});

// ── 2. Each action shows it is busy, then says a failure ────────────────────────────────────────────────────────────
type BusyCase = { name: string; run: () => Promise<void> };
const BUSY: BusyCase[] = [
    {
        name: 'Contacts › Unblock (S12): Unblocking… while the community answers, then its sentence on the row',
        run: async () => {
            await linkedContact(sam);
            vi.mocked(blocklist.isUserBlocked).mockImplementation((k: string) => k === sam);
            const ask = held<boolean>();
            vi.mocked(blocklist.unblockUser).mockReturnValue(ask.promise);
            inBox(<ContactsPage identity={me} onBack={() => {}} onMessage={() => {}} />);
            fireEvent.click(await screen.findByRole('button', { name: 'Unblock' }));
            const waiting = await screen.findByRole('button', { name: 'Unblocking…' });
            expect(waiting).toBeDisabled();
            fireEvent.click(waiting);
            expect(blocklist.unblockUser).toHaveBeenCalledTimes(1);
            await act(async () => { ask.reject(new blocklist.BlocklistError('Couldn’t reach your community, so they are still blocked. Check your connection and try again.')); });
            expect(screen.getByTestId('contact-unblock-failed').textContent).toBe('Couldn’t reach your community, so they are still blocked. Check your connection and try again.');
            expect(screen.getByRole('button', { name: 'Unblock' })).toBeEnabled();
        },
    },
    {
        name: 'Pulse › Load more (S14): a page that did not come back is said, with the button to try again',
        run: async () => {
            vi.mocked(api.getPulseFeed).mockResolvedValueOnce({ items: [feedItem('p1', 'Seed saving at the hall')], nextCursor: 'more' } as any);
            const more = held<any>();
            vi.mocked(api.getPulseFeed).mockReturnValueOnce(more.promise);
            inBox(<PulsePage identity={me} onOpenProfile={() => {}} />);
            fireEvent.click(await screen.findByRole('button', { name: 'Load more posts' }));
            expect(screen.getByRole('button', { name: 'Loading more posts…' })).toBeDisabled();
            await act(async () => { more.reject(new Error('Network request failed')); });
            expect(screen.getByTestId('pulse-more-failed').textContent).toBe("Couldn't load more posts.");
            expect(screen.getByRole('button', { name: 'Load more posts' })).toBeEnabled();
        },
    },
    {
        name: 'Pulse › a chip tapped while another loads (S14): the earlier answer neither ends the wait nor shows its posts',
        run: async () => {
            vi.mocked(api.getPulseFeed).mockResolvedValueOnce({ items: [feedItem('p0', 'Everything at once')], nextCursor: null } as any);
            const food = held<any>();
            const art = held<any>();
            vi.mocked(api.getPulseFeed).mockReturnValueOnce(food.promise).mockReturnValueOnce(art.promise);
            inBox(<PulsePage identity={me} onOpenProfile={() => {}} />);
            await screen.findByText('Everything at once');
            const chips = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'false');
            await act(async () => { fireEvent.click(chips[0]); });
            await act(async () => { fireEvent.click(chips[1]); });
            expect(screen.queryByText('Everything at once')).toBeNull();
            await act(async () => { food.resolve({ items: [feedItem('p1', 'From the first chip')], nextCursor: null }); });
            expect(screen.getByText('Loading community feed…')).toBeInTheDocument();
            expect(screen.queryByText('From the first chip')).toBeNull();
            await act(async () => { art.resolve({ items: [feedItem('p2', 'From the second chip')], nextCursor: null }); });
            expect(screen.getByText('From the second chip')).toBeInTheDocument();
            expect(screen.queryByText('Loading community feed…')).toBeNull();
        },
    },
    {
        name: 'Pulse › a chip tapped while a refresh reads (review of #3462): the new chip shows its spinner, never "No posts", and Refresh comes back',
        run: async () => {
            vi.mocked(api.getPulseFeed).mockResolvedValueOnce({ items: [feedItem('p0', 'Everything at once')], nextCursor: null } as any);
            const again = held<any>();
            const art = held<any>();
            vi.mocked(api.getPulseFeed).mockReturnValueOnce(again.promise).mockReturnValueOnce(art.promise);
            inBox(<PulsePage identity={me} onOpenProfile={() => {}} />);
            await screen.findByText('Everything at once');
            await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Refresh feed' })); });
            const chips = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'false');
            await act(async () => { fireEvent.click(chips[0]); });
            expect(screen.getByText('Loading community feed…')).toBeInTheDocument();
            expect(screen.queryByText('No posts in this category yet')).toBeNull();
            await act(async () => { again.resolve({ items: [feedItem('p1', 'The refresh, late')], nextCursor: null }); });
            expect(screen.queryByText('The refresh, late')).toBeNull();
            expect(screen.getByText('Loading community feed…')).toBeInTheDocument();
            await act(async () => { art.resolve({ items: [feedItem('p2', 'From the chip')], nextCursor: null }); });
            expect(screen.getByText('From the chip')).toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'Refresh feed' })).toBeEnabled();
        },
    },
    {
        name: 'Pulse › chip B, then back to A while A’s old refresh still reads (Sonnet on #3462): only the newest read shows or ends the wait',
        run: async () => {
            vi.mocked(api.getPulseFeed).mockResolvedValueOnce({ items: [feedItem('p0', 'Everything at once')], nextCursor: null } as any);
            const old = held<any>();
            const food = held<any>();
            const fresh = held<any>();
            vi.mocked(api.getPulseFeed).mockReturnValueOnce(old.promise).mockReturnValueOnce(food.promise).mockReturnValueOnce(fresh.promise);
            inBox(<PulsePage identity={me} onOpenProfile={() => {}} />);
            await screen.findByText('Everything at once');
            await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Refresh feed' })); });
            const all = screen.getAllByRole('button').find((b) => b.getAttribute('aria-pressed') === 'true')!;
            const other = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'false')[0];
            await act(async () => { fireEvent.click(other); });
            await act(async () => { fireEvent.click(all); });
            expect(all.getAttribute('aria-pressed')).toBe('true');
            expect(vi.mocked(api.getPulseFeed)).toHaveBeenCalledTimes(4);
            // The refresh began under A before B was tapped: it is not the read A asked for when it came back.
            await act(async () => { old.resolve({ items: [feedItem('p1', 'The old refresh, late')], nextCursor: null }); });
            expect(screen.queryByText('The old refresh, late')).toBeNull();
            expect(screen.getByText('Loading community feed…')).toBeInTheDocument();
            await act(async () => { food.resolve({ items: [feedItem('p2', 'From chip B')], nextCursor: null }); });
            expect(screen.queryByText('From chip B')).toBeNull();
            expect(screen.getByText('Loading community feed…')).toBeInTheDocument();
            await act(async () => { fresh.resolve({ items: [feedItem('p3', 'A, read again')], nextCursor: null }); });
            expect(screen.getByText('A, read again')).toBeInTheDocument();
            expect(screen.queryByText('Loading community feed…')).toBeNull();
            expect(screen.getByRole('button', { name: 'Refresh feed' })).toBeEnabled();
        },
    },
    {
        name: 'Pulse › a Load more begun under A lands after B and back to A: its page is not added to A’s new list',
        run: async () => {
            vi.mocked(api.getPulseFeed).mockResolvedValueOnce({ items: [feedItem('p0', 'Everything at once')], nextCursor: 'more' } as any);
            const more = held<any>();
            const food = held<any>();
            const fresh = held<any>();
            vi.mocked(api.getPulseFeed).mockReturnValueOnce(more.promise).mockReturnValueOnce(food.promise).mockReturnValueOnce(fresh.promise);
            inBox(<PulsePage identity={me} onOpenProfile={() => {}} />);
            fireEvent.click(await screen.findByRole('button', { name: 'Load more posts' }));
            const all = screen.getAllByRole('button').find((b) => b.getAttribute('aria-pressed') === 'true')!;
            const other = screen.getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'false')[0];
            await act(async () => { fireEvent.click(other); });
            await act(async () => { fireEvent.click(all); });
            await act(async () => { fresh.resolve({ items: [feedItem('p3', 'A, read again')], nextCursor: null }); });
            expect(screen.getByText('A, read again')).toBeInTheDocument();
            await act(async () => { more.resolve({ items: [feedItem('p9', 'Page two of the old list')], nextCursor: 'older' }); });
            expect(screen.queryByText('Page two of the old list')).toBeNull();
            expect(screen.queryByRole('button', { name: 'Load more posts' }), 'the new list has no more pages').toBeNull();
            await act(async () => { food.resolve({ items: [feedItem('p2', 'From chip B')], nextCursor: null }); });
            expect(screen.queryByText('From chip B')).toBeNull();
        },
    },
    {
        name: 'Channels › Remove: Removing… on its card, then the failure on that card',
        run: async () => {
            vi.mocked(api.getMemberChannels).mockResolvedValue({ channels: [channel({})] } as any);
            const gone = held<any>();
            vi.mocked(api.deleteMemberChannel).mockReturnValue(gone.promise);
            inBox(<ChannelsPage identity={me} onBack={() => {}} onViewFeed={() => {}} onSharePost={() => {}} />);
            fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
            const sure = screen.getByText('Remove this channel?').closest('div')!.parentElement!;
            await act(async () => { fireEvent.click(within(sure).getByRole('button', { name: 'Remove' })); });
            expect(screen.getByRole('button', { name: 'Removing…' })).toBeDisabled();
            await act(async () => { gone.reject(new Error("Couldn't reach your community. Check your connection.")); });
            expect(screen.getByTestId('channel-card-error').textContent).toBe("Couldn't reach your community. Check your connection.");
            expect(screen.getByRole('button', { name: 'Remove' })).toBeEnabled();
        },
    },
    {
        name: 'Channels › Make main: Saving… on its card, then the failure on that card',
        run: async () => {
            vi.mocked(api.getMemberChannels).mockResolvedValue({ channels: [channel({}), channel({ id: 'c2', platform: 'facebook', handle: 'Riverside', isPrimaryVideo: false })] } as any);
            const made = held<any>();
            vi.mocked(api.updateMemberChannel).mockReturnValue(made.promise);
            inBox(<ChannelsPage identity={me} onBack={() => {}} onViewFeed={() => {}} onSharePost={() => {}} />);
            fireEvent.click(await screen.findByRole('button', { name: 'Make main' }));
            expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
            await act(async () => { made.reject(new Error('The community said no.')); });
            expect(screen.getByTestId('channel-card-error').textContent).toBe('The community said no.');
            expect(screen.getByRole('button', { name: 'Make main' })).toBeEnabled();
        },
    },
];

describe('each action shows it is busy, then says a failure (S12, S14, Channels)', () => {
    it.each(BUSY)('$name', async (c) => { await c.run(); });
});

describe('Channels: one Add button (W21)', () => {
    it('with no channel yet, the empty card asks and the one "+ Add a channel" sits under it', async () => {
        inBox(<ChannelsPage identity={me} onBack={() => {}} onViewFeed={() => {}} onSharePost={() => {}} />);
        await screen.findByText('Already posting your work somewhere?');
        await waitFor(() => expect(screen.getAllByRole('button', { name: '+ Add a channel' })).toHaveLength(1));
    });
});
