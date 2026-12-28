/**
 * A lost answer to Accept or Ask (walk of 27 Dec, also seen 3): the community may have made the deal, so the page says it
 * could not confirm it and to look in Your deals, never the browser's "Failed to fetch", and reads the deals again. The node
 * refuses a second deal by the same member on a listing (`deal_open`), so pressing again never makes a second one.
 *
 * The listing's own words only: the cards, sheets and modals it draws are stubbed, as in MarketplacePage.deal-open.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MarketplacePage } from './MarketplacePage';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';
import { NO_ANSWER_WORDS } from '../lib/no-answer';
import { getProfileStatus } from '../lib/profile-status';
import { backToEnglish, showIn, xx } from '../words-xx.test-support';

vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../lib/blocklist', () => ({ getBlockedUsers: vi.fn(() => []), onBlocklistUpdated: vi.fn(() => () => {}) }));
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
vi.mock('../components/EventCard', () => ({ EventCard: () => null, EventDetail: () => null }));
vi.mock('../components/YourEvents', () => ({ YourEvents: () => null }));
vi.mock('../components/CategoryPickerModal', () => ({ CategoryPickerModal: () => null }));
vi.mock('../components/MyDealsModal', () => ({ MyDealsModal: () => null }));
vi.mock('../components/PricingGuideModal', () => ({ PricingGuideModal: () => null }));
vi.mock('../components/ActivityWaterfall', () => ({ ActivityWaterfall: () => null }));
vi.mock('../components/ExampleListings', () => ({ ExampleListings: () => null }));
vi.mock('../components/ImageLightbox', () => ({ ImageLightbox: () => null }));

const ME = 'me-pk';
const identity: BeanPoolIdentity = { publicKey: ME, privateKey: 'k', callsign: 'Mia', createdAt: '2026-09-17T00:00:00.000Z' };
const TODAY = new Date().toISOString();
const LOST = 'Your community’s server didn’t answer, so we couldn’t confirm this. Look in Your deals before you try again: a second one is never made.';

/** A recurring Offer: on the board while its deals run. */
const course = {
    id: 'offer-course', type: 'offer', category: 'education', title: 'Pottery course', description: 'Six weeks on the wheel', price_c: 4500,
    priceType: 'fixed', status: 'active', active: true, repeatable: true, authorPublicKey: 'damo-pk', authorCallsign: 'Damo', createdAt: TODAY,
};
/** A recurring Need of Ada's. */
const stall = {
    id: 'need-stall', type: 'need', category: 'labour', title: 'Help at the market stall', description: 'Saturday mornings', price_c: 2000,
    priceType: 'fixed', status: 'active', active: true, repeatable: true, authorPublicKey: 'ada-pk', authorCallsign: 'Ada', createdAt: TODAY,
};
const said: string[] = [];

function stubNode(posts: unknown[]) {
    vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (f?: any) =>
        (f?.id ? (posts as Array<{ id: string }>).filter(p => p.id === f.id) : f?.author ? [] : posts) as any);
    vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
    vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
    vi.spyOn(api, 'getTreasury').mockResolvedValue(null);
    vi.spyOn(api, 'getMembers').mockResolvedValue([]);
    vi.spyOn(api, 'getNodeInfo').mockResolvedValue({ peerNodes: [] } as any);
    vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
    vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 10000, isBlockedFromTrading: false } as any);
    vi.spyOn(api, 'getGroups').mockResolvedValue([]);
    vi.spyOn(api, 'getCommissionCapacity').mockResolvedValue({ links: [] });
    vi.spyOn(api, 'getCommunityMe').mockResolvedValue({ publicKey: ME } as any);
    vi.spyOn(api, 'getMemberProfile').mockResolvedValue({ avatar: null, bio: '' } as any);
    vi.spyOn(api, 'getMemberRatings').mockResolvedValue({ ratings: [], average: 0, count: 0 } as any);
    vi.spyOn(api, 'getRatingsGiven').mockResolvedValue({ ratings: [] });
    vi.spyOn(api, 'getMyMarketplaceTransactions').mockResolvedValue([]);
}

async function settle() {
    await act(async () => { await new Promise(r => setTimeout(r, 30)); });
}

beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    said.length = 0;
    vi.spyOn(window, 'alert').mockImplementation((m?: unknown) => { said.push(String(m)); });
});
afterEach(() => { cleanup(); backToEnglish(); });


async function open(postId: string, title: RegExp, button: string) {
    const onRefreshTransactions = vi.fn();
    render(<MarketplacePage identity={identity} isMember={true} openPostId={postId} onPostOpened={() => {}}
        transactions={[]} onRefreshTransactions={onRefreshTransactions} />);
    await screen.findByRole('heading', { name: title });
    await settle();
    fireEvent.click(screen.getByText(button));
    return onRefreshTransactions;
}

describe('a lost answer to Accept or Ask', () => {
    it('Accept: we could not confirm it, look in Your deals, and the deals are read again', async () => {
        stubNode([course]);
        vi.spyOn(api, 'acceptMarketplacePost').mockRejectedValue(new TypeError('Failed to fetch'));
        const refreshed = await open('offer-course', /Pottery course/, '🤝 Accept Offer');
        fireEvent.click(await screen.findByText('Confirm'));
        await waitFor(() => expect(said).toEqual([LOST]));
        expect(refreshed).toHaveBeenCalled();
    });

    it('an offer to help with a Need: the same', async () => {
        stubNode([stall]);
        vi.spyOn(api, 'requestMarketplacePost').mockRejectedValue(new TypeError('Failed to fetch'));
        const refreshed = await open('need-stall', /Help at the market stall/, '✋ I can do this');
        fireEvent.click(await screen.findByText('Confirm'));
        await waitFor(() => expect(said).toEqual([LOST]));
        expect(refreshed).toHaveBeenCalled();
    });

    it("a gateway's error is no answer either", async () => {
        stubNode([course]);
        vi.spyOn(api, 'acceptMarketplacePost').mockRejectedValue(Object.assign(new Error('Bad Gateway'), { status: 502 }));
        await open('offer-course', /Pottery course/, '🤝 Accept Offer');
        fireEvent.click(await screen.findByText('Confirm'));
        await waitFor(() => expect(said).toEqual([LOST]));
    });

    it("the node's own refusal keeps its words, and nothing is read again", async () => {
        stubNode([course]);
        vi.spyOn(api, 'acceptMarketplacePost').mockRejectedValue(Object.assign(new Error('The node said not now'), { status: 400 }));
        const refreshed = await open('offer-course', /Pottery course/, '🤝 Accept Offer');
        fireEvent.click(await screen.findByText('Confirm'));
        await waitFor(() => expect(said).toEqual(['The node said not now']));
        expect(refreshed).not.toHaveBeenCalled();
    });

    it("in the member's language: the words come through t()", async () => {
        stubNode([course]);
        vi.spyOn(api, 'acceptMarketplacePost').mockRejectedValue(new TypeError('Failed to fetch'));
        await showIn('xx');
        await open('offer-course', /Pottery course/, xx('🤝 Accept Offer'));
        fireEvent.click(await screen.findByText(xx('Confirm')));
        await waitFor(() => expect(said).toEqual([xx(LOST)]));
    });

    it('with no connection before the tap: Accept says so, never that a photo is missing, and opens nothing (walk of 28 Dec, row 3)', async () => {
        stubNode([course]);
        vi.mocked(getProfileStatus).mockResolvedValueOnce({ complete: false, missingName: false, missingAvatar: false, notRead: true });
        await open('offer-course', /Pottery course/, '🤝 Accept Offer');
        const gate = await screen.findByRole('dialog', { name: NO_ANSWER_WORDS.line });
        expect(gate.textContent).not.toMatch(/photo|Finish your profile|Set up profile/);
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Close' })); });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.getByRole('button', { name: '🤝 Accept Offer' })).toBeEnabled();
    });
});
