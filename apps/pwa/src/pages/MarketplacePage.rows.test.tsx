/**
 * The Market's three rows, More, "Filters on · Clear" and the first view (DESIGN-market-small-screens-2612-fable.md §3.1, slice SM1;
 * Marty's yes to every pick, 27 Dec 2026). What each row measures on a 320 px phone is e2e/market-rows-320.mjs, in a real browser.
 */
import { render, screen, act, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { MarketplacePage } from './MarketplacePage';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';
import { wideWindow } from '../wide-window.test-support';

vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../lib/blocklist', () => ({ getBlockedUsers: vi.fn(() => []), onBlocklistUpdated: vi.fn(() => () => {}) }));
vi.mock('../lib/geo', () => ({ loadRadiusSettings: vi.fn(() => null), saveRadiusSettings: vi.fn(), clearRadiusSettings: vi.fn(), haversineDistance: vi.fn(() => 0) }));
vi.mock('../lib/peer-prefs', () => ({ loadEnabledPeers: vi.fn(() => new Set()), togglePeer: vi.fn() }));
vi.mock('../lib/profile-status', () => ({ getProfileStatus: vi.fn(async () => ({ complete: true })), describeMissing: vi.fn(() => '') }));
vi.mock('../components/ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../components/ActivityWaterfall', () => ({ ActivityWaterfall: ({ isFullView }: { isFullView: boolean }) => <div data-testid="live-pulse" data-full={String(isFullView)} /> }));
// The node's /api/community/info: what the page and the feature modes read.
const info = vi.hoisted(() => ({ value: { profile: 'local', features: {} } as Record<string, unknown> }));
vi.mock('../lib/visitor-lobby-gate', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/visitor-lobby-gate')>()),
    communityInfoOnce: vi.fn(async () => info.value),
}));

const identity: BeanPoolIdentity = { publicKey: 'viewer-pubkey', privateKey: 'mock-private-key-hex', callsign: 'Viewer', createdAt: '2026-09-17T00:00:00.000Z' };
const posts = [
    { id: 'p-new', title: 'Bicycle Repair', description: 'Fix gears', type: 'offer', category: 'services', credits: 0, status: 'active', active: true,
        authorPublicKey: 'member-david', authorCallsign: 'David', createdAt: '2026-09-15T00:00:00Z', authorFoundingNeeded: true },
    { id: 'p-old', title: 'Sourdough starter', description: 'A jar', type: 'offer', category: 'food', credits: 0, cashAlsoNeeded: true, status: 'active', active: true,
        authorPublicKey: 'member-ana', authorCallsign: 'Ana', createdAt: '2026-09-14T00:00:00Z', authorFoundingNeeded: false },
];

beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    wideWindow(false);
    vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue(posts as any);
    vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
    vi.spyOn(api, 'getMembers').mockResolvedValue([]);
    vi.spyOn(api, 'getNodeInfo').mockResolvedValue({ peerNodes: [] } as any);
    vi.spyOn(api, 'getBalance').mockResolvedValue({ balance: 0, isBlockedFromTrading: false } as any);
});
afterEach(() => { info.value = { profile: 'local', features: {} }; });

const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });

async function open(props: Partial<React.ComponentProps<typeof MarketplacePage>> = {}) {
    const view = render(<MarketplacePage identity={identity} isMember {...props} />);
    await screen.findByText('Bicycle Repair');
    await settle();
    return view;
}
const tap = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const kind = (name: string) => within(screen.getByTestId('feed-type-filter')).getByRole('button', { name });
const viewButton = () => screen.getByRole('button', { name: /^Switch to (List|Compact|Card) View$/ });
const groups = [{ id: 'g-1', name: 'Gardeners', viewerStatus: 'active' }, { id: 'g-2', name: 'Tool library', viewerStatus: 'active' }];

describe('the Market\'s first view', () => {
    it('opens as a list on a phone\'s width, and as the grid from 768 px', async () => {
        const phone = await open();
        expect(viewButton()).toHaveAccessibleName('Switch to Card View');
        phone.unmount();
        wideWindow();
        await open();
        expect(viewButton()).toHaveAccessibleName('Switch to Compact View');
        // Nobody chose: nothing is kept.
        expect(localStorage.getItem('marketplace_view_mode')).toBeNull();
    });

    it('one cycle, list, grid, compact, and the member\'s choice is kept at every width', async () => {
        const phone = await open();
        await tap(viewButton());
        expect(localStorage.getItem('marketplace_view_mode')).toBe('grid');
        await tap(viewButton());
        expect(localStorage.getItem('marketplace_view_mode')).toBe('compact');
        await tap(viewButton());
        expect(localStorage.getItem('marketplace_view_mode')).toBe('list');
        phone.unmount();
        wideWindow();
        await open();
        expect(viewButton()).toHaveAccessibleName('Switch to Card View');
    });
});

describe('the search', () => {
    const width = window.innerWidth;
    const windowIs = (px: number) => { Object.defineProperty(window, 'innerWidth', { value: px, configurable: true }); };
    afterEach(() => { windowIs(width); });

    it.each([[320, 'Search'], [1280, 'Search marketplace...']])('at %i px it says "%s", and is read out as the sentence every language has', async (px, says) => {
        windowIs(px);
        wideWindow(px >= 768);
        await open();
        expect(screen.getByRole('textbox', { name: 'Search marketplace...' })).toHaveAttribute('placeholder', says);
    });
});

describe('the kinds', () => {
    it('are the phone\'s words with a drawn dot beside Offers and Needs', async () => {
        await open();
        const pills = Array.from(screen.getByTestId('feed-type-filter').querySelectorAll('button'));
        expect(pills.map(b => b.textContent)).toEqual(['All', '★ For You', 'Offers', 'Needs', 'Events', 'Polls']);
        expect(pills.filter(b => b.querySelector('[data-kind-dot]')).map(b => b.textContent)).toEqual(['Offers', 'Needs']);
    });

    it('the lit one tapped again changes nothing; All is the way back', async () => {
        await open();
        await tap(kind('Offers'));
        await tap(kind('Offers'));
        expect(kind('Offers')).toHaveAttribute('aria-pressed', 'true');
        await tap(kind('All'));
        expect(kind('All')).toHaveAttribute('aria-pressed', 'true');
    });

    it('under Polls there is no Category; under Events neither Category nor Distance', async () => {
        await open();
        await tap(kind('Polls'));
        expect(screen.queryByTestId('market-category-chip')).toBeNull();
        expect(screen.getByTestId('market-distance-chip')).toBeInTheDocument();
        await tap(kind('Events'));
        expect(screen.queryByTestId('market-category-chip')).toBeNull();
        expect(screen.queryByTestId('market-distance-chip')).toBeNull();
    });
});

describe('More', () => {
    it('holds Beans only, New members and the Pricing Guide, and counts what is on', async () => {
        await open();
        const chip = screen.getByTestId('market-more-chip');
        expect(chip).toHaveTextContent(/^More▾$/);
        await tap(chip);
        const sheet = screen.getByRole('dialog', { name: 'More filters' });
        expect(within(sheet).queryByTestId('market-more-groups')).toBeNull();
        expect(within(sheet).getByTestId('market-more-pricing-guide')).toBeInTheDocument();
        // The bean the app ships, never the emoji an old phone draws as an empty box.
        expect(sheet.textContent).not.toContain('🫘');
        await tap(within(sheet).getByRole('switch', { name: /Beans only/ }));
        await tap(within(sheet).getByRole('switch', { name: /New members/ }));
        expect(chip).toHaveTextContent('More · 2');
        expect(localStorage.getItem('bp_beans_only')).toBe('true');
        await tap(within(sheet).getByTestId('market-more-clear'));
        expect(chip).toHaveTextContent(/^More▾$/);
        expect(localStorage.getItem('bp_beans_only')).toBe('false');
        await tap(within(sheet).getByTestId('market-more-done'));
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('a member in a group picks everyone or one group, under Events too', async () => {
        vi.spyOn(api, 'getGroups').mockResolvedValue(groups as any);
        await open();
        await tap(kind('Events'));
        await tap(screen.getByTestId('market-more-chip'));
        const sheet = screen.getByRole('dialog');
        // Beans only, New members and the Pricing Guide are about listings, not events.
        expect(within(sheet).queryByRole('switch')).toBeNull();
        await tap(within(sheet).getByTestId('market-more-groups'));
        const options = within(sheet).getByRole('group', { name: 'Filter feed by group' });
        expect(within(options).getAllByRole('button').map(b => b.textContent)).toEqual(['Everyone and my groups', 'Gardeners', 'Tool library']);
        await tap(within(options).getByRole('button', { name: 'Gardeners' }));
        expect(within(sheet).getByTestId('market-more-groups')).toHaveTextContent('Gardeners');
        expect(vi.mocked(api.getMarketplacePosts).mock.calls.some(([f]) => (f as any)?.targetGroupId === 'g-1')).toBe(true);
    });

    it('is not there when it would hold nothing: Events, for a member in no group', async () => {
        await open();
        await tap(kind('Events'));
        expect(screen.queryByTestId('market-more-chip')).toBeNull();
    });
});

describe('"Filters on · Clear"', () => {
    it('shows above the cards for a Beans only kept from last time, and Clear puts everything back', async () => {
        localStorage.setItem('bp_beans_only', 'true');
        await open();
        const line = screen.getByTestId('market-filters-on');
        expect(line).toHaveTextContent('Filters on·Clear');
        const card = screen.getByText('Bicycle Repair');
        expect(line.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
        await tap(screen.getByTestId('market-filters-clear'));
        expect(screen.queryByTestId('market-filters-on')).toBeNull();
        expect(localStorage.getItem('bp_beans_only')).toBe('false');
    });

    it('shows for a category, not for a kind alone, and Clear keeps the kind', async () => {
        await open();
        await tap(kind('Offers'));
        expect(screen.queryByTestId('market-filters-on')).toBeNull();
        await tap(screen.getByTestId('market-category-chip'));
        await tap(within(screen.getByTestId('market-category-panel')).getByRole('button', { name: /Services/ }));
        await settle();
        expect(screen.queryByTestId('market-category-panel')).toBeNull();
        expect(screen.getByTestId('market-category-chip')).toHaveTextContent('Services');
        await tap(screen.getByTestId('market-filters-clear'));
        expect(screen.getByTestId('market-category-chip')).toHaveTextContent('Category');
        expect(kind('Offers')).toHaveAttribute('aria-pressed', 'true');
    });
});

describe('an empty list under a filter is not an empty Market (the deciding review of #3504)', () => {
    /** Every filter the node itself narrows by, so its answer is empty while the Market is not. */
    const answered = (narrowedBy: (f: any) => boolean) => vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (f) => (narrowedBy(f ?? {}) ? [] : posts) as any);
    const pickGroup = async () => {
        await tap(screen.getByTestId('market-more-chip'));
        await tap(screen.getByTestId('market-more-groups'));
        await tap(screen.getByRole('button', { name: 'Gardeners' }));
        await tap(screen.getByTestId('market-more-done'));
    };
    const pickCategory = async () => {
        await tap(screen.getByTestId('market-category-chip'));
        await tap(within(screen.getByTestId('market-category-panel')).getByRole('button', { name: /Tools/ }));
    };
    const pickBeansOnly = async () => {
        await tap(screen.getByTestId('market-more-chip'));
        await tap(screen.getByRole('switch', { name: /Beans only/ }));
        await tap(screen.getByTestId('market-more-done'));
    };

    it.each([
        ['a group with no posts', (f: any) => !!f.targetGroupId, pickGroup],
        ['a category with no posts', (f: any) => f.category === 'tools', pickCategory],
        ['Beans only with none', (f: any) => !!f.beansOnly, pickBeansOnly],
        ['Needs with none', (f: any) => f.type === 'need', () => tap(kind('Needs'))],
    ])('%s: "No items found", and Clear filters brings the posts back', async (_name, narrowedBy, pick) => {
        vi.spyOn(api, 'getGroups').mockResolvedValue(groups as any);
        answered(narrowedBy);
        await open();
        await pick();
        await settle();
        expect(screen.queryByText('Bicycle Repair')).toBeNull();
        expect(screen.queryByText('Nothing here yet. Be the first:')).toBeNull();
        expect(screen.getByText('No items found')).toBeInTheDocument();
        await tap(screen.getByTestId('market-empty-clear-filters'));
        await settle();
        expect(screen.getByText('Bicycle Repair')).toBeInTheDocument();
        expect(screen.queryByTestId('market-empty-clear-filters')).toBeNull();
    });

    it('a visitor\'s too: a category with no posts is not "Nothing posted here yet"', async () => {
        answered((f: any) => f.category === 'tools');
        await open({ identity: null, isMember: false, visitor: { joinCard: null, onJoin: vi.fn(), beans: true } });
        await pickCategory();
        await settle();
        expect(screen.queryByText('Nothing posted here yet')).toBeNull();
        expect(screen.getByText('No items found')).toBeInTheDocument();
        await tap(screen.getByTestId('market-empty-clear-filters'));
        await settle();
        expect(screen.getByText('Bicycle Repair')).toBeInTheDocument();
    });
});

describe('Escape on a listing', () => {
    it.each([
        ['with nothing else open', async () => {}],
        ['opened under the category tiles, which leave the screen with the list', () => tap(screen.getByTestId('market-category-chip'))],
        ['opened while More was open', () => tap(screen.getByTestId('market-more-chip'))],
    ])('closes it %s', async (_name, before) => {
        await open();
        await before();
        await tap(screen.getByText('Bicycle Repair'));
        await settle();
        expect(screen.getByTestId('listing-type-chip')).toBeInTheDocument();
        await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }); });
        expect(screen.queryByTestId('listing-type-chip')).toBeNull();
        expect(screen.getByTestId('feed-type-filter')).toBeInTheDocument();
    });
});

describe('the Live Pulse strip and the add button', () => {
    it('no strip above a feed that has posts; the whole of it stays in the empty Market', async () => {
        const full = await open();
        expect(screen.queryByTestId('live-pulse')).toBeNull();
        full.unmount();
        vi.mocked(api.getMarketplacePosts).mockResolvedValue([]);
        render(<MarketplacePage identity={identity} isMember />);
        expect(await screen.findByTestId('live-pulse')).toHaveAttribute('data-full', 'true');
    });

    it('the add button opens New Post, and is away while the category tiles are open', async () => {
        const onNavigate = vi.fn();
        await open({ onNavigate });
        fireEvent.click(screen.getByTestId('market-add-post'));
        expect(onNavigate).toHaveBeenCalledWith('map-post');
        await tap(screen.getByTestId('market-category-chip'));
        expect(screen.queryByTestId('market-add-post')).toBeNull();
        await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }); });
        expect(screen.getByTestId('market-add-post')).toBeInTheDocument();
    });
});
