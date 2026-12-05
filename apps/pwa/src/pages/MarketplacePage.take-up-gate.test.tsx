/**
 * An open listing's take-up (sweep-20, two follow-ups from the #3416 review, 30 Nov):
 *
 * 1. Where deals are off and not previewed (core featureModeFor `hidden`: an owner turned them off, as on a local community
 *    with Beans off), the listing offers no take-up at all, as the phone's (app/post/[id].tsx `escrowOn`). Before, the web
 *    offered Accept there on core's canTakeUp alone, and its gate then asked for a photo the profile wizard rightly doesn't
 *    wait for on such a community: a loop. Deals count as on until the node's info says otherwise, as the phone counts an
 *    unknown switch.
 * 2. The gate Accept opens ("Finish your profile first", with Set up profile) shows on the open listing, where Accept is
 *    tapped. Before, only the Market's list drew it, so a tap with no photo showed nothing. ("Contribution Required" went
 *    with the old "Offer first" block, D1, 5 Dec 2026.)
 *
 * The listing's own blocks only: the cards, sheets and modals it draws are stubbed, as in MarketplacePage.deal-open.test.tsx,
 * except the profile gate, which is the real one, so its words and its Set up profile action are judged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NEED_ANSWER_WORDS } from '@beanpool/core';
import { MarketplacePage } from './MarketplacePage';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';
import { getProfileStatus } from '../lib/profile-status';
import { communityInfoOnce } from '../lib/visitor-lobby-gate';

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
const ACCEPT = '🤝 Accept Offer';

const lift = {
    id: 'offer-lift', type: 'offer', category: 'transport', title: 'Lift to the hall', description: 'Saturday morning', price_c: 500,
    priceType: 'fixed', status: 'active', active: true, authorPublicKey: 'ada-pk', authorCallsign: 'Ada', createdAt: TODAY,
};
const weeding = {
    id: 'need-weeding', type: 'need', category: 'labour', title: 'Weeding the beds', description: 'An hour on Sunday', price_c: 300,
    priceType: 'fixed', status: 'active', active: true, authorPublicKey: 'ada-pk', authorCallsign: 'Ada', createdAt: TODAY,
};

/** The node: its info (community/info's `features`), its listings, and the reader's balance. */
function stubNode(posts: unknown[], opts: { info?: unknown; blocked?: boolean } = {}) {
    if ('info' in opts) vi.mocked(communityInfoOnce).mockImplementation(async () => opts.info as any);
    vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (f?: any) =>
        (f?.id ? (posts as Array<{ id: string }>).filter(p => p.id === f.id) : f?.author ? [] : posts) as any);
    vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
    vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
    vi.spyOn(api, 'getTreasury').mockResolvedValue(null);
    vi.spyOn(api, 'getMembers').mockResolvedValue([]);
    vi.spyOn(api, 'getNodeInfo').mockResolvedValue({ peerNodes: [] } as any);
    vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
    vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 10000, isBlockedFromTrading: !!opts.blocked } as any);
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

async function openListing(id: string, title: RegExp, onNavigate = vi.fn()) {
    render(<MarketplacePage identity={identity} isMember={true} openPostId={id} onPostOpened={() => {}}
        transactions={[]} onRefreshTransactions={vi.fn()} onNavigate={onNavigate} />);
    await screen.findByRole('heading', { name: title });
    await settle();
    return onNavigate;
}

beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(communityInfoOnce).mockImplementation(async () => ({}) as any);
    vi.mocked(getProfileStatus).mockImplementation(async () => ({ complete: true, missingName: false, missingAvatar: false }) as any);
    localStorage.clear();
});
afterEach(() => { cleanup(); });

describe('no take-up where deals are off here (as the phone)', () => {
    /** A local community whose owner turned Beans and deals off, with no previews: core's featureModeFor says `hidden`. */
    const DEALS_OFF = { features: { beans: false, escrow: false } };

    it('deals off: an Offer has no Accept, and a Need no "I can do this"', async () => {
        stubNode([lift, weeding], { info: DEALS_OFF });
        await openListing('offer-lift', /Lift to the hall/);
        expect(screen.queryByText(ACCEPT)).toBeNull();
        cleanup();
        await openListing('need-weeding', /Weeding the beds/);
        expect(screen.queryByText(NEED_ANSWER_WORDS.button)).toBeNull();
    });

    it('deals on (the switch on, or not said): Accept and "I can do this" are offered, as before', async () => {
        stubNode([lift, weeding], { info: { features: { escrow: true } } });
        await openListing('offer-lift', /Lift to the hall/);
        expect(screen.getByText(ACCEPT)).toBeInTheDocument();
        cleanup();
        stubNode([lift, weeding], { info: { features: {} } });
        await openListing('need-weeding', /Weeding the beds/);
        expect(screen.getByText(NEED_ANSWER_WORDS.button)).toBeInTheDocument();
    });

    it('before the node\'s info arrives, deals count as on: Accept is offered, as the phone counts an unknown switch', async () => {
        stubNode([lift]);
        vi.mocked(communityInfoOnce).mockImplementation(() => new Promise(() => {}));
        await openListing('offer-lift', /Lift to the hall/);
        expect(screen.getByText(ACCEPT)).toBeInTheDocument();
    });
});

describe('the gates Accept opens show on the open listing', () => {
    it('no photo yet: "Finish your profile first", and Set up profile opens the wizard', async () => {
        stubNode([lift]);
        vi.mocked(getProfileStatus).mockImplementation(async () => ({ complete: false, missingName: false, missingAvatar: true }) as any);
        const onNavigate = await openListing('offer-lift', /Lift to the hall/);
        fireEvent.click(screen.getByText(ACCEPT));
        const gate = await screen.findByRole('dialog', { name: 'Finish your profile first' });
        expect(gate).toHaveTextContent("Your community likes to know who they're dealing with, so you need a photo before you can accept. It only takes a moment.");
        // Not the confirm box: the gate stops the take-up.
        expect(screen.queryByText('Accept this Offer?')).toBeNull();
        fireEvent.click(within(gate).getByRole('button', { name: 'Set up profile' }));
        expect(onNavigate).toHaveBeenCalledWith('profile-setup');
        expect(screen.queryByRole('dialog', { name: 'Finish your profile first' })).toBeNull();
    });

    // D1 (Marty, 5 Dec 2026): the old "Offer first" block went. Even an older node's isBlockedFromTrading gates nothing here: the
    // node decides at the take-up, and a gift waiting for a first Offer answers GIFT_WAITING, which opens the gift's sheet.
    it('an older node\'s "blocked from trading" no longer stops Accept: the confirm box opens (D1)', async () => {
        stubNode([lift], { blocked: true });
        await openListing('offer-lift', /Lift to the hall/);
        fireEvent.click(screen.getByText(ACCEPT));
        expect(await screen.findByText('Accept this Offer?')).toBeInTheDocument();
        expect(screen.queryByText('Contribution Required')).toBeNull();
    });
});
