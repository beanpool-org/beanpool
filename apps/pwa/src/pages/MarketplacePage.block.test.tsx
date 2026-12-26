/**
 * Block on a listing, beside its Report (DESIGN-web-phone-parity-2612-fable.md §2.3, slice R2): the phone's post page had it
 * and the web's did not. The cards, sheets and modals the page draws are stubbed, as in MarketplacePage.copy.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { pickedChildSafety } from '@beanpool/core';
import { MarketplacePage } from './MarketplacePage';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';
import { blockUser, getBlockedUsers } from '../lib/blocklist';
import { childSafetyGoesAtOnce } from '../member-sheet.test-support';

vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../lib/blocklist', () => ({
    getBlockedUsers: vi.fn(() => []), onBlocklistUpdated: vi.fn(() => () => {}), isUserBlocked: vi.fn(() => false),
    blockUser: vi.fn(async () => true), unblockUser: vi.fn(async () => true),
}));
vi.mock('../lib/geo', () => ({
    loadRadiusSettings: vi.fn(() => null), saveRadiusSettings: vi.fn(), clearRadiusSettings: vi.fn(), haversineDistance: vi.fn(() => 0),
}));
vi.mock('../lib/peer-prefs', () => ({ loadEnabledPeers: vi.fn(() => new Set()), togglePeer: vi.fn() }));
vi.mock('../lib/profile-status', async (orig) => ({
    ...(await orig<typeof import('../lib/profile-status')>()),
    getProfileStatus: vi.fn(async () => ({ complete: true, missingName: false, missingAvatar: false })),
}));
vi.mock('../lib/visitor-lobby-gate', () => ({ communityInfoOnce: vi.fn(async () => ({})), joinInFlight: vi.fn(async () => false) }));
vi.mock('../components/MarketplaceCard', () => ({ MarketplaceCard: ({ post }: { post: { title: string } }) => <div data-testid="card-stub">{post.title}</div> }));
vi.mock('../components/PollCard', () => ({ PollCard: () => null }));
vi.mock('../components/YourEvents', () => ({ YourEvents: () => null }));
vi.mock('../components/CategoryPickerModal', () => ({ CategoryPickerModal: () => null }));
vi.mock('../components/MyDealsModal', () => ({ MyDealsModal: () => null }));
vi.mock('../components/PricingGuideModal', () => ({ PricingGuideModal: () => null }));
vi.mock('../components/ActivityWaterfall', () => ({ ActivityWaterfall: () => null }));
vi.mock('../components/ExampleListings', () => ({ ExampleListings: () => null }));
vi.mock('../components/ImageLightbox', () => ({ ImageLightbox: () => null }));

const ME = 'me-pk';
const DAMO = 'damo-pk';
const identity: BeanPoolIdentity = { publicKey: ME, privateKey: 'k', callsign: 'Mia', createdAt: '2026-09-17T00:00:00.000Z' };
const loaves = {
    id: 'plain-1', type: 'offer', category: 'food', title: 'Plain loaves', description: 'Fresh this morning', price_c: 1200, priceType: 'fixed',
    status: 'active', active: true, repeatable: false, authorPublicKey: DAMO, authorCallsign: 'Damo', createdAt: new Date().toISOString(),
};

let reports: Mock;
async function open(post: Record<string, unknown> = loaves, isMember: boolean | null = true) {
    vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (f?: any) => (f?.id ? (f.id === post.id ? [post] : []) : f?.author ? [] : [post]) as any);
    render(<MarketplacePage identity={identity} isMember={isMember} openPostId={post.id as string} onPostOpened={() => {}} transactions={[]} />);
    await screen.findByRole('heading', { name: post.title as string });
    await act(async () => { await new Promise(r => setTimeout(r, 30)); });
}
const isOpen = () => screen.queryByRole('heading', { name: 'Plain loaves' }) !== null;

beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    vi.mocked(blockUser).mockClear().mockResolvedValue(true as any);
    vi.mocked(getBlockedUsers).mockReturnValue([]);
    vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
    vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
    vi.spyOn(api, 'getTreasury').mockResolvedValue(null);
    vi.spyOn(api, 'getMembers').mockResolvedValue([]);
    vi.spyOn(api, 'getNodeInfo').mockResolvedValue({ peerNodes: [] } as any);
    vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
    vi.spyOn(api, 'getBalance').mockResolvedValue({ balance: 100, isBlockedFromTrading: false } as any);
    vi.spyOn(api, 'getGroups').mockResolvedValue([]);
    vi.spyOn(api, 'getCommissionCapacity').mockResolvedValue({ links: [] });
    vi.spyOn(api, 'getCommunityMe').mockResolvedValue({ publicKey: ME } as any);
    vi.spyOn(api, 'getMemberProfile').mockResolvedValue({ avatar: null, bio: '' } as any);
    vi.spyOn(api, 'getMemberRatings').mockResolvedValue({ ratings: [], average: 0, count: 0 } as any);
    vi.spyOn(api, 'getRatingsGiven').mockResolvedValue({ ratings: [] });
    vi.spyOn(api, 'getMyMarketplaceTransactions').mockResolvedValue([]);
    reports = vi.spyOn(api, 'reportAbuse').mockResolvedValue({ success: true } as any) as unknown as Mock;
});
afterEach(cleanup);

describe('Block on a listing', () => {
    it('beside Report, 48 px; it blocks its author, sends no report, and leaves the listing once Done is tapped', async () => {
        await open();
        const button = screen.getByTestId('block-author');
        expect(button.textContent).toBe('Block Damo');
        expect(button.className).toContain('min-h-[48px]');
        expect(button.parentElement).toBe(screen.getByTestId('listing-report').parentElement);
        fireEvent.click(button);
        fireEvent.click(screen.getByTestId('member-sheet-go'));
        await screen.findByTestId('member-sheet-done');
        expect(vi.mocked(blockUser).mock.calls).toEqual([[DAMO]]);
        expect(reports).not.toHaveBeenCalled();
        expect(isOpen()).toBe(true);
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        await waitFor(() => expect(isOpen()).toBe(false));
    });

    it('Escape closes the sheet and stays on the listing; a second Escape leaves it', async () => {
        await open();
        fireEvent.click(screen.getByTestId('block-author'));
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(screen.queryByTestId('member-sheet-block')).toBeNull();
        expect(isOpen()).toBe(true);
        fireEvent.keyDown(window, { key: 'Escape' });
        await waitFor(() => expect(isOpen()).toBe(false));
    });

    it('Child safety from its Block sheet, and from its own report form, reaches the owners at once', async () => {
        await open();
        fireEvent.click(screen.getByTestId('block-author'));
        await childSafetyGoesAtOnce('block', DAMO, reports, vi.mocked(blockUser) as unknown as Mock);
        cleanup();
        reports.mockClear();
        await open();
        fireEvent.click(screen.getByTestId('listing-report'));
        fireEvent.change(screen.getByDisplayValue('Select a reason...'), { target: { value: 'Child safety' } });
        fireEvent.click(screen.getByRole('button', { name: 'Submit report' }));
        await waitFor(() => expect(reports).toHaveBeenCalledTimes(1));
        expect(pickedChildSafety(reports.mock.calls[0][2])).toBe(true);
    });

    it('offers Unblock on the listing of someone blocked, and nothing to its author or to someone not a member', async () => {
        vi.mocked(getBlockedUsers).mockReturnValue([DAMO]);
        await open();
        expect(screen.getByTestId('block-author').textContent).toBe('Unblock Damo');
        cleanup();
        await open({ ...loaves, authorPublicKey: ME, authorCallsign: 'Mia' });
        expect(screen.queryByTestId('block-author')).toBeNull();
        cleanup();
        await open(loaves, false);
        expect(screen.queryByTestId('block-author')).toBeNull();
    });

    it('is not offered to a keeper on their own enterprise\'s listing, as on the phone and on the enterprise\'s page; Report stays', async () => {
        const enterprise = 'bakery-enterprise-pk';
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 10000, isBlockedFromTrading: false, keeperOf: [enterprise] } as any);
        await open({ ...loaves, authorPublicKey: enterprise, authorCallsign: 'Riverside Bakery' });
        await waitFor(() => expect(screen.queryByTestId('block-author')).toBeNull());
        expect(screen.getByTestId('listing-report')).toBeTruthy();
        cleanup();
        // Another member's listing, read by the same keeper.
        await open();
        expect(screen.getByTestId('block-author').textContent).toBe('Block Damo');
    });
});

describe('Block on an event, from its page in the Market', () => {
    const start = Date.now() + 7 * 24 * 3600_000;
    const fair = {
        id: 'ev-1', type: 'event', category: 'community', title: 'Riverside fair', description: 'Food and music', price_c: 0, priceType: 'fixed',
        status: 'active', active: true, repeatable: false, authorPublicKey: DAMO, authorCallsign: 'Damo', createdAt: new Date().toISOString(), lat: 1, lng: 1,
        eventStartAt: new Date(start).toISOString(), eventEndAt: new Date(start + 3600_000).toISOString(), eventState: 'scheduled', goingCount: 0, interestedCount: 0,
    };

    it('a member blocks its host, and the page leaves the event once Done is tapped', async () => {
        await open(fair);
        fireEvent.click(screen.getByTestId('block-author'));
        fireEvent.click(screen.getByTestId('member-sheet-go'));
        await screen.findByTestId('member-sheet-done');
        expect(vi.mocked(blockUser).mock.calls).toEqual([[DAMO]]);
        fireEvent.click(screen.getByRole('button', { name: 'Done' }));
        await waitFor(() => expect(screen.queryByRole('heading', { name: 'Riverside fair' })).toBeNull());
    });

    it('someone not a member here, whom the node tells of no host, is offered none', async () => {
        await open({ ...fair, authorPublicKey: 'hidden', authorCallsign: '' }, false);
        expect(screen.getByTestId('event-report')).toBeTruthy();
        expect(screen.queryByTestId('block-author')).toBeNull();
    });
});
