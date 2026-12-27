/**
 * Every listing price unit, taken up and released on the web Market (#3378): MarketplacePage rendered for real, its node
 * calls spied, so each row of the table says what a member SEES (the box over the quantity, the sentence with the total)
 * and what the page SENDS (the quantity on the wire, `hours`). The weight a per-kilo listing asks for is entered as an
 * hourly one's hours are (Marty, 25 Nov 2026: "yes ask for the weight like hours"): any decimals in the member's own decimal
 * mark (core parseAmount), Confirm off for nothing, 0 or a negative, and a weight past what a deal can be for refused in the
 * node's own words (engine/post-fields.ts DEAL_QUANTITY_ERROR, as an hourly listing's hours are).
 *
 * Its node-side twin is apps/server/src/test-price-units.ts (every unit × Offer/Need × create/edit × deal amount and
 * release), its phone twin the "every price unit, taken up on the phone" table in
 * apps/native/utils/__tests__/post-detail-words-render.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PRICE_UNITS, dealAmountFor, formatHundredths, needAnswerLine, releaseAmount, type PriceUnit, feeOf } from '@beanpool/core';
import { MarketplacePage } from './MarketplacePage';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';
import { estimatedLabel, actualWorkedLabel } from '../lib/price-unit-words';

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
vi.mock('../lib/visitor-lobby-gate', () => ({ communityInfoOnce: vi.fn(async () => ({ features: { priceUnitsKgYear: true } })), joinInFlight: vi.fn(async () => false) }));
vi.mock('../lib/features', async (orig) => ({
    ...(await orig<typeof import('../lib/features')>()),
    useFeatureMode: () => 'live',
}));
vi.mock('../components/MarketplaceCard', () => ({ MarketplaceCard: ({ post }: { post: { title: string } }) => <div data-testid="card-stub">{post.title}</div> }));
vi.mock('../components/EventCard', () => ({ EventCard: () => null, EventDetail: () => null }));
vi.mock('../components/YourEvents', () => ({ YourEvents: () => null }));
vi.mock('../components/CategoryPickerModal', () => ({ CategoryPickerModal: () => null }));
vi.mock('../components/MyDealsModal', () => ({ MyDealsModal: () => null }));
vi.mock('../components/PricingGuideModal', () => ({ PricingGuideModal: () => null }));
vi.mock('../components/ActivityWaterfall', () => ({ ActivityWaterfall: () => null }));
vi.mock('../components/ExampleListings', () => ({ ExampleListings: () => null }));
vi.mock('../components/ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../components/MembersOnlyListings', async (orig) => ({
    ...(await orig<typeof import('../components/MembersOnlyListings')>()),
    MembersOnlyListings: () => null,
}));
vi.mock('../components/ProfileGateModal', () => ({ ProfileGateModal: () => null }));

const ME = 'me-pk';
const identity: BeanPoolIdentity = { publicKey: ME, privateKey: 'k', callsign: 'Mia', createdAt: '2026-09-17T00:00:00.000Z' };
const TODAY = new Date().toISOString();
/** 7.50 Beans a unit, whole hundredths. */
const PRICE = 750;

const listingOf = (kind: 'offer' | 'need', unit: PriceUnit, extra: Record<string, unknown> = {}) => ({
    id: `l-${kind}-${unit}`, type: kind, category: 'food', title: `Thing ${kind} ${unit}`, description: 'For the table test', price_c: PRICE,
    priceType: unit, status: 'active', active: true, authorPublicKey: 'david-pk', authorCallsign: 'David', createdAt: TODAY,
    audienceScope: 'public', ...(unit === 'each' ? { unitsLeft: 9, lot: null } : {}), ...extra,
});

function stubNode(posts: unknown[]) {
    vi.spyOn(api, 'getMarketplacePosts').mockImplementation(async (f?: any) =>
        (f?.id ? (posts as Array<{ id: string }>).filter(p => p.id === f.id) : f?.author ? [] : posts) as any);
    vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
    vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
    vi.spyOn(api, 'getTreasury').mockResolvedValue(null);
    vi.spyOn(api, 'getMembers').mockResolvedValue([]);
    vi.spyOn(api, 'getNodeInfo').mockResolvedValue({ peerNodes: [] } as any);
    vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
    vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 100_000, isBlockedFromTrading: false } as any);
    vi.spyOn(api, 'getGroups').mockResolvedValue([] as any);
    vi.spyOn(api, 'getCommissionCapacity').mockResolvedValue({ links: [] });
    vi.spyOn(api, 'getCommunityMe').mockResolvedValue({ publicKey: ME, area: { lat: -28.5, lng: 153.5 } } as any);
    vi.spyOn(api, 'getMemberProfile').mockResolvedValue({ avatar: null, bio: '', contact: null } as any);
    vi.spyOn(api, 'getMemberRatings').mockResolvedValue({ ratings: [], average: 0, count: 0, asProvider: { average: 0, count: 0 }, asReceiver: { average: 0, count: 0 } });
    vi.spyOn(api, 'getRatingsGiven').mockResolvedValue({ ratings: [] });
    vi.spyOn(api, 'getMyMarketplaceTransactions').mockResolvedValue([]);
    vi.spyOn(api, 'createConversationApi').mockResolvedValue({ conversation: { id: 'c1' } } as any);
}

const settle = async () => { await act(async () => { await new Promise(r => setTimeout(r, 30)); }); };
const said: string[] = [];
let accept: MockInstance<typeof api.acceptMarketplacePost>;
let request: MockInstance<typeof api.requestMarketplacePost>;

beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    said.length = 0;
    vi.spyOn(window, 'alert').mockImplementation((m?: unknown) => { said.push(String(m)); });
    accept = vi.spyOn(api, 'acceptMarketplacePost').mockResolvedValue({ success: true, transaction: { id: 'tx-new' } } as any);
    request = vi.spyOn(api, 'requestMarketplacePost').mockResolvedValue({ success: true, transaction: { id: 'tx-new' } } as any);
});
afterEach(() => { cleanup(); });

async function openListing(post: ReturnType<typeof listingOf>, transactions?: api.MarketplaceTransaction[]) {
    stubNode([post]);
    const view = render(<MarketplacePage identity={identity} isMember={true} openPostId={post.id} onPostOpened={() => {}} {...(transactions ? { transactions } : {})} />);
    await screen.findByRole('heading', { name: new RegExp(post.title) });
    await settle();
    return view;
}
const takeUpButton = (kind: 'offer' | 'need') => screen.getByRole('button', { name: kind === 'offer' ? '🤝 Accept Offer' : '✋ I can do this' });
const confirmButton = () => screen.getByRole('button', { name: 'Confirm' }) as HTMLButtonElement;
/** The quantity box in the take-up panel: the one text box drawn under its label. */
const quantityBox = (unit: PriceUnit) => screen.getByText(estimatedLabel(unit)).parentElement!.querySelector('input') as HTMLInputElement;

/**
 * What each unit's take-up is on the web, by the rules the node holds it to (core priceUnitDealKind, standingUnitForListing):
 * `box` the quantity is asked for under a label of its own; `standing` a week's or a month's price taken up period by period
 * (DESIGN-standing-deals-fable §2.2: no quantity box; a Need's helper offers one period); `each` the per-item box
 * (pages/MarketplacePage.per-item tests); `none` the posted price, nothing asked.
 */
const TAKE_UP: Record<PriceUnit, 'none' | 'each' | 'box' | 'standing'> = {
    fixed: 'none', each: 'each', hourly: 'box', daily: 'box', weekly: 'standing', monthly: 'standing', yearly: 'box', per_kg: 'box',
};

describe('every price unit × Offer and Need, taken up on the web: what is shown and what is sent', () => {
    it('the table covers every unit the node knows', () => {
        expect(Object.keys(TAKE_UP)).toEqual([...PRICE_UNITS]);
    });

    for (const unit of PRICE_UNITS) {
        for (const kind of ['offer', 'need'] as const) {
            if (unit === 'each' && kind === 'need') continue; // a Need is never priced each (the node refuses it: test-price-units)
            const how = TAKE_UP[unit];
            it(`${kind} priced ${unit}: ${how}`, async () => {
                const post = listingOf(kind, unit);
                await openListing(post);
                fireEvent.click(takeUpButton(kind));
                await settle();
                const sent = kind === 'offer' ? accept : request;

                if (how === 'box') {
                    // The box names the unit, starts at 1, and takes any decimals in the member's decimal mark.
                    expect(screen.getByText(estimatedLabel(unit))).toBeInTheDocument();
                    const box = quantityBox(unit);
                    expect(box.value).toBe('1');
                    fireEvent.change(box, { target: { value: '2.5' } });
                    const held = dealAmountFor(PRICE, 2.5);
                    expect(held).toBe(1875);
                    if (kind === 'offer') {
                        expect(screen.getByText(/^You pay/).textContent).toBe(
                            `You pay ${formatHundredths(held)} Beans. They are held in trust until you say the job is done. Then David gets ${formatHundredths(held - feeOf(held))} Beans. The 1.5% market fee goes to the Commons.`);
                    } else {
                        expect(screen.getByText(needAnswerLine(held, 'David'))).toBeInTheDocument();
                    }
                    // Per kilo, the kilos and what they come to, both sides (core weightTakeUpLine); no other unit has the line.
                    const weightLine = screen.queryByTestId('weight-take-up-line');
                    if (unit === 'per_kg') expect(weightLine?.textContent).toBe('2.5 kilos at 7.50 Beans a kilo comes to 18.75 Beans.');
                    else expect(weightLine).toBeNull();
                    await act(async () => { fireEvent.click(confirmButton()); });
                    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
                    expect(sent).toHaveBeenCalledWith(post.id, ME, 2.5);
                } else if (how === 'standing') {
                    // No quantity box: an Offer signs a standing deal's authorisation (components/StandingDeal), a Need's helper
                    // offers one period, sent as a quantity of 1.
                    expect(screen.queryByText(estimatedLabel(unit))).toBeNull();
                    if (kind === 'need') {
                        await act(async () => { fireEvent.click(confirmButton()); });
                        await waitFor(() => expect(request).toHaveBeenCalledWith(post.id, ME, 1));
                    } else {
                        expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull();
                        expect(accept).not.toHaveBeenCalled();
                    }
                } else if (how === 'each') {
                    // The per-item box, never the quantity box (its own suite judges the count and the lot).
                    expect(screen.queryByText(estimatedLabel(unit))).toBeNull();
                    expect(screen.queryByText(/ESTIMATED/)).toBeNull();
                } else {
                    // A total: nothing asked, the posted price held and sent with no quantity.
                    expect(screen.queryByText(/ESTIMATED|WEIGHT/)).toBeNull();
                    if (kind === 'offer') {
                        expect(screen.getByText(/^You pay/).textContent).toContain(`You pay ${formatHundredths(PRICE)} Beans. They are held in trust`);
                    } else {
                        expect(screen.getByText(needAnswerLine(PRICE, 'David'))).toBeInTheDocument();
                    }
                    await act(async () => { fireEvent.click(confirmButton()); });
                    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
                    expect(sent).toHaveBeenCalledWith(post.id, ME, undefined);
                }
            });
        }
    }
});

// The inline comment on #3503: with the quantity box empty or 0, a priced Offer's confirm read "This one is free. No Beans move."
describe('an Offer is called free only when its price is 0, never because no quantity is typed yet', () => {
    const boxUnits = PRICE_UNITS.filter(u => TAKE_UP[u] === 'box');
    const FREE = /This one is free/;

    for (const unit of boxUnits) {
        it(`priced ${unit}: an empty box, 0 or a negative names no figure and never says free, and a quantity brings the price back`, async () => {
            await openListing(listingOf('offer', unit));
            fireEvent.click(takeUpButton('offer'));
            await settle();
            const box = quantityBox(unit);
            for (const typed of ['', '0', '-1', '0.00']) {
                fireEvent.change(box, { target: { value: typed } });
                expect(screen.queryByText(FREE), `"${typed}"`).toBeNull();
                expect(screen.getByTestId('accept-hold-line').textContent, `"${typed}"`).toBe('The Beans are held in trust when you confirm.');
                expect(confirmButton().disabled, `"${typed}"`).toBe(true);
            }
            fireEvent.change(box, { target: { value: '2' } });
            expect(screen.getByTestId('accept-hold-line').textContent).toMatch(/^You pay 15 Beans\./);
        });

        it(`priced ${unit} at 0: it is free, quantity typed or not`, async () => {
            await openListing(listingOf('offer', unit, { price_c: 0 }));
            fireEvent.click(takeUpButton('offer'));
            await settle();
            for (const typed of ['1', '', '0']) {
                fireEvent.change(quantityBox(unit), { target: { value: typed } });
                expect(screen.getByText(FREE), `"${typed}"`).toBeInTheDocument();
            }
        });
    }

    for (const kind of ['offer', 'need'] as const) {
        it(`${kind}: a price and a quantity that come to under 0.01 Beans is not called free, and says nothing`, async () => {
            await openListing(listingOf(kind, 'hourly', { price_c: 1 }));
            fireEvent.click(takeUpButton(kind));
            await settle();
            fireEvent.change(quantityBox('hourly'), { target: { value: '0.5' } });
            expect(screen.queryByText(FREE)).toBeNull();
            expect(screen.queryByText(/for free/)).toBeNull();
            expect(screen.queryByTestId('accept-hold-line')).toBeNull();
        });
    }
});

describe('a per-kilo take-up refuses what the hours box refuses, on both sides', () => {
    for (const kind of ['offer', 'need'] as const) {
        it(`${kind}: nothing, 0 or a negative weight leaves Confirm off and sends nothing; a decimal comma reads in the member's mark`, async () => {
            await openListing(listingOf(kind, 'per_kg'));
            fireEvent.click(takeUpButton(kind));
            await settle();
            const box = quantityBox('per_kg');
            for (const typed of ['', '0', '-2', '0.00']) {
                fireEvent.change(box, { target: { value: typed } });
                expect(confirmButton().disabled, `"${typed}"`).toBe(true);
                expect(screen.queryByTestId('weight-take-up-line'), `"${typed}"`).toBeNull();
            }
            fireEvent.click(confirmButton());
            expect(accept).not.toHaveBeenCalled();
            expect(request).not.toHaveBeenCalled();
            fireEvent.change(box, { target: { value: '0.25' } });
            expect(confirmButton().disabled).toBe(false);
            expect(screen.getByTestId('weight-take-up-line').textContent).toBe('0.25 kilos at 7.50 Beans a kilo comes to 1.87 Beans.');
        });

        it(`${kind}: a weight past what a deal can be for is refused in the node's words, as an hourly box's hours are`, async () => {
            const words = 'The quantity must be a number from 0.01 to 10000';
            (kind === 'offer' ? accept : request).mockRejectedValueOnce(new Error(words));
            await openListing(listingOf(kind, 'per_kg'));
            fireEvent.click(takeUpButton(kind));
            await settle();
            fireEvent.change(quantityBox('per_kg'), { target: { value: '10001' } });
            await act(async () => { fireEvent.click(confirmButton()); });
            await waitFor(() => expect(said).toContain(words));
            expect(kind === 'offer' ? accept : request).toHaveBeenCalledWith(`l-${kind}-per_kg`, ME, 10001);
        });
    }
});

describe('a per-kilo deal released on the web: the weight confirmed, the figure the node pays, and what is sent', () => {
    it('the payer confirms the kilos (any decimals): the line moves with them and Release sends them', async () => {
        const complete = vi.spyOn(api, 'completeMarketplaceTransaction').mockResolvedValue({ success: true } as any);
        const held = dealAmountFor(PRICE, 2.5);
        const post = listingOf('offer', 'per_kg', { status: 'pending', pendingTransactionId: 'tx-1' });
        const tx = {
            id: 'tx-1', postId: post.id, postTitle: post.title, buyerPublicKey: ME, buyerCallsign: 'Mia', sellerPublicKey: 'david-pk',
            sellerCallsign: 'David', amount_c: held, hours: 2.5, status: 'pending', createdAt: TODAY,
        } as unknown as api.MarketplaceTransaction;
        await openListing(post, [tx]);
        fireEvent.click(screen.getByText('✅ Release Beans'));
        expect(screen.getByText(actualWorkedLabel('per_kg'))).toBeInTheDocument();
        expect(actualWorkedLabel('per_kg')).toBe('ACTUAL WEIGHT (KILOS)');
        const box = screen.getByText('ACTUAL WEIGHT (KILOS)').parentElement!.querySelector('input') as HTMLInputElement;
        expect(box.value).toBe('2.5');
        expect(screen.getByText(`Releasing ${formatHundredths(held)} Beans to David`)).toBeInTheDocument();
        fireEvent.change(box, { target: { value: '3' } });
        const paid = releaseAmount({ amount_c: held, hours: 2.5 }, 3, { priceType: 'per_kg' });
        expect(paid).toBe(2250);
        expect(screen.getByText(`Releasing ${formatHundredths(paid)} Beans to David`)).toBeInTheDocument();
        fireEvent.change(box, { target: { value: '0' } });
        expect((screen.getByRole('button', { name: 'Release Beans' }) as HTMLButtonElement).disabled).toBe(true);
        fireEvent.change(box, { target: { value: '3' } });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Release Beans' })); });
        await waitFor(() => expect(complete).toHaveBeenCalledWith('tx-1', ME, 3));
    });
});

// The deciding review of #3512, findings 2 and 3, as on the phone (its twin is the same table in
// apps/native/utils/__tests__/post-listing-states-render.test.ts): one rule for what is held, over the price, the quantity box
// and the read of the deal (core heldFigure, takeUpFigure, offerStepWords).
describe('what is held, and how much: never said where nothing is, never a figure the deal does not hold', () => {
    const FREE = 'This one is free. No Beans move.';
    const PRICES = [
        { how: 'free, by the hour', price_c: 0, unit: 'hourly', deal_c: 0, whole: true },
        { how: 'a fixed price', price_c: 4000, unit: 'fixed', deal_c: 4000, whole: true },
        { how: 'by the hour', price_c: 4000, unit: 'hourly', deal_c: 12000, whole: false },
        { how: 'by the kilo', price_c: 4000, unit: 'per_kg', deal_c: 12000, whole: false },
    ] as const;
    const paid = (n: string, net: string) => `You pay ${n} Beans. They are held in trust until you say the job is done. Then David gets ${net} Beans. The 1.5% market fee goes to the Commons.`;
    /** The deal as the app holds it, or no row at all: still loading, or its read failed (App passes what it has). */
    const dealOn = (postId: string, over: Record<string, unknown>) => ({
        id: 'tx-1', postId, postTitle: 'Thing', buyerPublicKey: 'david-pk', buyerCallsign: 'David', sellerPublicKey: ME, sellerCallsign: 'Mia',
        amount_c: 12000, hours: 3, status: 'pending', createdAt: '2026-10-24T10:00:00.000Z', ...over,
    }) as unknown as api.MarketplaceTransaction;

    for (const { how, price_c, unit, deal_c, whole } of PRICES) {
        it(`taking an Offer up, ${how}: the quantity unread, emptied and typed`, async () => {
            await openListing(listingOf('offer', unit, { price_c }));
            fireEvent.click(takeUpButton('offer'));
            await settle();
            for (const typed of unit === 'fixed' ? [null] : ['abc', '', '0', '3']) {
                if (typed !== null) fireEvent.change(quantityBox(unit), { target: { value: typed } });
                const line = !price_c ? FREE : whole ? paid('40', '39.40') : typed === '3' ? paid('120', '118.20') : 'The Beans are held in trust when you confirm.';
                expect(screen.getByTestId('accept-hold-line').textContent, `"${typed}"`).toBe(line);
                if (!price_c) expect(document.body.textContent, `"${typed}"`).not.toMatch(/held in trust/i);
            }
        });

        for (const read of ['loaded', 'loading', 'failed'] as const) {
            it(`a helper waiting for a Need's author to release, ${how}, the deal ${read}`, async () => {
                const asked = vi.spyOn(window, 'confirm').mockReturnValue(false);
                const post = listingOf('need', unit, { price_c, status: 'pending', acceptedBy: ME, pendingTransactionId: 'tx-1' });
                await openListing(post, read === 'loaded' ? [dealOn(post.id, { amount_c: deal_c })] : read === 'failed' ? [] : undefined);
                // A free deal holds nothing, so nothing is released: it is marked done (walk of 27 Dec, also seen 4).
                expect(screen.getByText(price_c ? '⏳ Pending Release by David' : 'Waiting on David to mark it done')).toBeInTheDocument();
                const ask = 'Do what you agreed, then ask David to release the Beans.';
                expect(screen.getByText(!price_c ? FREE
                    : read === 'loaded' && !whole ? `${ask} After the 1.5% market fee you get 118.20 Beans.`
                        : whole ? `${ask} After the 1.5% market fee you get 39.40 Beans.` : ask)).toBeInTheDocument();
                // The price of one unit is never what a deal for three of them pays.
                if (!whole) expect(document.body.textContent).not.toContain('39.40');
                fireEvent.click(screen.getByRole('button', { name: 'Cancel deal' }));
                expect(asked).toHaveBeenCalledWith(price_c ? `Cancel this deal? The Beans held in trust go back to ${read === 'loaded' ? 'David' : 'the buyer'}.` : 'Cancel this deal? It is free, so no Beans move.');
                if (!price_c) expect(document.body.textContent).not.toMatch(/held in trust/i);
            });
        }
    }

    it('one who took a free Offer up is told when, never "0 Beans held in trust"', async () => {
        const post = listingOf('offer', 'fixed', { price_c: 0, status: 'pending' });
        await openListing(post, [dealOn(post.id, { amount_c: 0, buyerPublicKey: ME, sellerPublicKey: 'david-pk' })]);
        expect(screen.getByTestId('taker-line').textContent).toBe('✅ You took this up on 24 Oct');
        expect(document.body.textContent).not.toMatch(/held in trust/i);
        // It says whose step it is; that no Beans move is the confirm box's answer, said once (review of #3535).
        expect(screen.getByText('Waiting on you: mark it done')).toBeInTheDocument();
        expect(screen.queryAllByText(FREE)).toHaveLength(0);
        fireEvent.click(screen.getByRole('button', { name: '✅ Mark as done' }));
        expect(screen.getAllByText(FREE)).toHaveLength(1);
    });

    it("the yes to a free request is \"Approve\", to a paid one \"Approve and hold in trust\"", async () => {
        for (const amount_c of [0, 4000]) {
            const post = listingOf('need', 'fixed', { price_c: amount_c, authorPublicKey: ME, authorCallsign: 'Mia' });
            const view = await openListing(post, [dealOn(post.id, { amount_c, status: 'requested', buyerPublicKey: ME, buyerCallsign: 'Mia', sellerPublicKey: 'kofi-pk', sellerCallsign: 'Kofi' })]);
            expect(screen.getByRole('button', { name: amount_c ? 'Approve and hold in trust' : 'Approve' })).toBeInTheDocument();
            view.unmount();
        }
    });
});
