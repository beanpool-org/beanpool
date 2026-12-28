import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import React from 'react';
import { DEAL_WORDS } from '@beanpool/core';
import { MarketplacePage } from './MarketplacePage';
import { PublicProfilePage } from './PublicProfilePage';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';

// Every rating form draws a star you have not chosen hollow, so the shape says how many are picked, not the colour
// (the phone's ReviewModal does the same). And what a take-up for an enterprise says once it is released.

vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../lib/blocklist', () => ({
    getBlockedUsers: vi.fn(() => []), onBlocklistUpdated: vi.fn(() => () => {}),
    isUserBlocked: vi.fn(() => false), blockUser: vi.fn(async () => {}), unblockUser: vi.fn(async () => {}),
}));
vi.mock('../lib/geo', () => ({
    loadRadiusSettings: vi.fn(() => null), saveRadiusSettings: vi.fn(), clearRadiusSettings: vi.fn(), haversineDistance: vi.fn(() => 0),
}));
vi.mock('../lib/peer-prefs', () => ({ loadEnabledPeers: vi.fn(() => new Set()), togglePeer: vi.fn() }));
vi.mock('../lib/profile-status', () => ({ getProfileStatus: vi.fn(async () => ({ complete: true })), describeMissing: vi.fn(() => '') }));
vi.mock('../components/ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../components/ActivityWaterfall', () => ({ ActivityWaterfall: () => null }));
vi.mock('../components/ReportModal', () => ({ ReportModal: () => null }));
vi.mock('../components/ChannelChips', () => ({ ChannelChips: () => null }));

const identity: BeanPoolIdentity = { publicKey: 'my-pubkey', privateKey: 'k', callsign: 'Alice', createdAt: '2026-09-17T00:00:00.000Z' };
const STALL = 'stall-key';
const listing = (over: Record<string, unknown> = {}) => ({
    id: 'post-1', title: 'Sourdough loaf', description: 'Fresh', type: 'offer', category: 'services', priceType: 'each', price_c: 2000, unitsLeft: 3,
    status: 'active', authorPublicKey: 'peer-pubkey', authorCallsign: 'Bob', createdAt: '2026-09-15T00:00:00Z', ...over,
});
const finished = listing({ id: 'post-done', status: 'completed', pendingTransactionId: 'tx-b', acceptedBy: 'my-pubkey' });
const trade: api.MarketplaceTransaction = {
    id: 'tx-b', postId: 'post-done', postTitle: 'Sourdough loaf', buyerPublicKey: 'my-pubkey', buyerCallsign: 'Alice',
    sellerPublicKey: 'peer-pubkey', sellerCallsign: 'Bob', amount_c: 500, status: 'completed',
    createdAt: '2026-10-14T00:00:00Z', completedAt: '2026-10-14T00:00:00Z', ratedByBuyer: false, ratedBySeller: false,
};
let open = listing();
const said: string[] = [];

beforeEach(() => {
    vi.restoreAllMocks();
    said.length = 0;
    vi.spyOn(window, 'alert').mockImplementation((m?: unknown) => { said.push(String(m)); });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
    vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (filter?: any) =>
        (filter?.id === 'post-done' ? [finished] : filter?.id ? [open] : []) as any);
    vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
    vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [{ publicKey: STALL, name: 'Riverside stall', paused: false, status: 'active' }] } as any);
    vi.spyOn(api, 'getCommunityInfo').mockResolvedValue({ features: { enterpriseTakeUp: true } } as any);
    vi.spyOn(api, 'getMembers').mockResolvedValue([]);
    vi.spyOn(api, 'getNodeInfo').mockResolvedValue({ peerNodes: [] } as any);
    vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, isBlockedFromTrading: false, keeperOf: [STALL] } as any);
    vi.spyOn(api, 'getMyMarketplaceTransactions').mockResolvedValue([]);
    vi.spyOn(api, 'getMemberProfile').mockResolvedValue({ publicKey: identity.publicKey, callsign: 'Alice' } as any);
    vi.spyOn(api, 'getMemberRatings').mockResolvedValue({ average: 0, count: 0, ratings: [] } as any);
    vi.spyOn(api, 'getRatingsGiven').mockResolvedValue({ ratings: [] } as any);
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

/** The five buttons of the form on screen, as the glyphs they draw. */
const stars = () => [1, 2, 3, 4, 5].map((n) => screen.getByRole('button', { name: `Rate ${n} star${n === 1 ? '' : 's'}` }));
const drawn = () => stars().map((b) => b.textContent).join('');
const picked = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);

const forms: { form: string; start: number; show: () => Promise<void> }[] = [
    {
        form: 'the rating under a finished listing',
        start: 0,
        show: async () => {
            render(<MarketplacePage identity={identity} openPostId="post-done" />);
            fireEvent.click(await screen.findByRole('button', { name: /Rate Bob as/ }));
        },
    },
    {
        form: 'the Deal Complete box',
        start: 5,
        show: async () => {
            render(<MarketplacePage identity={identity} transactions={[trade]} openReviewTxId="tx-b" />);
            await screen.findByRole('dialog', { name: 'Deal Complete!' });
        },
    },
    {
        form: 'Edit Your Review',
        start: 4,
        show: async () => {
            vi.mocked(api.getRatingsGiven).mockResolvedValue({ ratings: [{ id: 'r1', stars: 4, comment: '', target_callsign: 'Dan', transactionId: 'tx1', targetPubkey: 'dan-pk', createdAt: '2026-08-01T00:00:00Z' }] } as any);
            vi.spyOn(api, 'getFriends').mockResolvedValue([]);
            vi.spyOn(api, 'getPublicChannels').mockResolvedValue({ channels: [] } as any);
            vi.spyOn(api, 'getMyVouching').mockResolvedValue(null as any);
            render(<PublicProfilePage identity={identity} pubkey={identity.publicKey} onBack={() => {}} onMessage={() => {}} onNavigatePost={() => {}} onEditProfile={() => {}} onNavigateTab={() => {}} />);
            fireEvent.click(await screen.findByText('Given (1)'));
            fireEvent.click(await screen.findByText('✏️ Edit Review'));
        },
    },
];

describe('a rating form: as many filled stars as are chosen, the rest hollow', () => {
    it.each(forms)('$form', async ({ start, show }) => {
        await show();
        expect(drawn()).toBe(picked(start));
        for (const n of [1, 2, 3, 4, 5, 2]) {
            fireEvent.click(stars()[n - 1]);
            expect(drawn()).toBe(picked(n));
        }
    });

    it('the table holds every rating form the web has', () => {
        const src = path.resolve(__dirname, '..');
        const count = (dir: string): number => fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, e) => {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) return sum + count(p);
            if (!/\.tsx$/.test(e.name) || /\.test\.tsx$/.test(e.name)) return sum;
            return sum + (fs.readFileSync(p, 'utf8').match(/'Rate \{n\} star'/g)?.length ?? 0);
        }, 0);
        expect(count(src)).toBe(forms.length);
    });
});

describe('a take-up for an enterprise that is released at once', () => {
    it.each([
        { what: 'a free Offer', price_c: 0, words: DEAL_WORDS.free },
        { what: 'a priced Offer', price_c: 2000, words: 'Payment released successfully!' },
    ])('$what says "$words"', async ({ price_c, words }) => {
        open = listing({ price_c });
        const send = vi.spyOn(api, 'treasuryTakeUp').mockResolvedValue({ success: true, released: true });
        render(<MarketplacePage identity={identity} openPostId="post-1" />);
        fireEvent.click(await screen.findByTestId(`take-up-${STALL}`));
        fireEvent.click(within(screen.getByTestId('take-up-sheet')).getByTestId('take-up-confirm'));
        await vi.waitFor(() => expect(said).toEqual([words]));
        expect(send).toHaveBeenCalledTimes(1);
    });
});
