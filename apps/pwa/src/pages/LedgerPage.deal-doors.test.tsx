import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { LedgerPage } from './LedgerPage';
import type { BeanPoolIdentity } from '../lib/identity';
import { getBalance, getTransactions, type MarketplaceTransaction } from '../lib/api';
import { forgetRecentLookups } from '../lib/members-on-demand';
import { resetReaderFeaturesOnce } from '../lib/features';

// The Ledger's doors to deals (deals S6, scratch/fable-design/DESIGN-deals-fable.md §2.2 and §5): what is held in trust
// opens Your deals on In Progress, and a hold's row opens its deal. Both go through the app's own onNavigate, to the
// Market: 'deals_active' is the Market's own word for the sheet on In Progress; a deal opens as its listing (the page that
// shows the member's deal on it), as every other door on the web does.

beforeEach(() => { forgetRecentLookups(); resetReaderFeaturesOnce(); });

vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../components/CommonsInfoModal', () => ({ CommonsInfoModal: () => null }));
vi.mock('../lib/blocklist', () => ({ getBlockedUsers: vi.fn(() => []), onBlocklistUpdated: vi.fn(() => () => {}) }));
vi.mock('../lib/api', () => ({
    getBalance: vi.fn(),
    // V3: the Ledger asks whether this member is a voucher (null = not one), beside the gift offer.
    getMyVouching: vi.fn(async () => null),
    getTransactions: vi.fn(async () => []),
    getMembers: vi.fn(async () => []),
    getMemberCards: vi.fn(async () => []),
    sendTransfer: vi.fn(),
    saveHomePreferences: vi.fn(async () => ({ success: true })),
    getCommunityMe: vi.fn(async () => ({ features: null })),
}));
vi.mock('../lib/identity', async (orig) => ({
    ...(await orig<typeof import('../lib/identity')>()),
    loadIdentity: vi.fn(async () => ({ publicKey: 'viewer-pubkey', privateKey: 'viewer-private-key', callsign: 'Visitor', createdAt: '2026-09-17T00:00:00.000Z' })),
}));
vi.mock('../lib/visitor-lobby-gate', () => ({
    communityInfoOnce: vi.fn(async () => ({ profile: 'local', features: {} })),
    resetCommunityInfoOnce: vi.fn(),
}));

const ME = 'viewer-pubkey';
const MIA = 'm'.repeat(64);
const identity: BeanPoolIdentity = { publicKey: ME, privateKey: 'viewer-private-key', callsign: 'Visitor', createdAt: '2026-09-17T00:00:00.000Z' };

const LISTING = '123e4567-e89b-12d3-a456-426614174000';
const OTHER_LISTING = '223e4567-e89b-12d3-a456-426614174001';

/** A deal of `amount_c` whole hundredths of a Bean. */
const deal = (id: string, postId: string, status: MarketplaceTransaction['status'], amount_c: number, side: { buyer?: string; seller?: string } = {}): MarketplaceTransaction => ({
    id, postId, postTitle: 'Fix the gate', buyerPublicKey: side.buyer ?? ME, buyerCallsign: 'Visitor', sellerPublicKey: side.seller ?? MIA, sellerCallsign: 'Mia',
    amount_c, status, createdAt: '2026-10-16T09:00:00.000Z',
});
/** A ledger line of `amount_c` whole hundredths. */
const line = (id: string, from: string, to: string, memo: string, amount_c = 3000) =>
    ({ id, from, to, amount_c, fee_c: 0, memo, timestamp: '2026-10-16T10:00:00.000Z' });

async function wallet(deals: MarketplaceTransaction[], onNavigate = vi.fn()) {
    render(<LedgerPage identity={identity} isMember={true} onNavigate={onNavigate} deals={deals} />);
    await waitFor(() => expect(getTransactions).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole('button', { name: /Wallet/ }));
    return onNavigate;
}

describe('a row with an enterprise names it, never by its key', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getBalance).mockResolvedValue({ balance_c: 500, floor_c: 0, commonsBalance_c: 0, callsign: 'Visitor', tier: { name: 'Newcomer' } } as any);
    });
    const KEY = '7d566ff8'.padEnd(64, 'a');
    it.each([
        ['active', [ME, KEY], { name: 'Riverside Eggs' }, '↑ Sent to Riverside Eggs'],
        ['paying the member', [KEY, ME], { name: 'Riverside Eggs' }, '↓ Received from Riverside Eggs'],
        ['wound up, whose name the node still gives', [ME, KEY], { name: 'Old Mill' }, '↑ Sent to Old Mill'],
        ['with no name', [ME, KEY], { name: null }, '↑ Sent to an enterprise'],
        ['no enterprise: a member', [ME, MIA], null, '↑ Sent'],
        ['no enterprise: a removed member', [KEY, ME], null, '↓ Received'],
        ["no enterprise: a project's wallet", [ME, `project_${KEY}`], null, '↑ Sent'],
        ['from a node that does not say', [ME, KEY], undefined, '↑ Sent'],
    ] as Array<[string, [string, string], { name: string | null } | null | undefined, string]>)('%s', async (_who, [from, to], enterprise, want) => {
        vi.mocked(getTransactions).mockResolvedValue([{ ...line('t1', from, to, 'For the eggs', 10), enterprise }] as any);
        await wallet([]);
        expect(await screen.findByText(want, { exact: true })).toBeInTheDocument();
        expect(document.body.textContent).not.toContain('7d566ff8');
    });
});

describe('the Ledger opens the deals behind what is held in trust (deals S6)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getBalance).mockResolvedValue({ balance_c: 500, floor_c: 0, commonsBalance_c: 0, callsign: 'Visitor', tier: { name: 'Newcomer' } } as any);
    });

    it('the Held in trust total is a button, at least 44 px, that opens Your deals on In Progress', async () => {
        // Two deals held as the payer (30 + 12.50), a request (holds nothing), a deal held from the other side, and a finished one.
        const onNavigate = await wallet([
            deal('d1', LISTING, 'pending', 3000),
            deal('d2', OTHER_LISTING, 'pending', 1250),
            deal('d3', LISTING, 'requested', 9900),
            deal('d4', LISTING, 'pending', 7000, { buyer: MIA, seller: ME }),
            deal('d5', LISTING, 'completed', 800),
        ]);
        const total = await screen.findByTestId('ledger-in-escrow');
        expect(total.tagName).toBe('BUTTON');
        expect(total).toHaveClass('min-h-[44px]');
        expect(total).toHaveTextContent('Held in trust');
        expect(total).toHaveTextContent('42.50');
        expect(total).toHaveTextContent('Your deals in progress');

        fireEvent.click(total);
        // 'deals_active' is how the Market is told to open its deals sheet on In Progress (MarketplacePage openPostId).
        expect(onNavigate).toHaveBeenCalledExactlyOnceWith('marketplace', 'deals_active');
    });

    it('nothing held, no total and no door', async () => {
        await wallet([deal('d1', LISTING, 'requested', 3000), deal('d2', LISTING, 'completed', 3000), deal('d3', LISTING, 'pending', 3000, { buyer: MIA, seller: ME })]);
        await screen.findByTestId('ledger-tile-commons');
        expect(screen.queryByTestId('ledger-in-escrow')).not.toBeInTheDocument();
    });

    it('a hold whose deal the member has is one button, at least 44 px, that opens the deal\'s listing', async () => {
        vi.mocked(getTransactions).mockResolvedValue([line('t1', ME, 'escrow_d1', `Escrow hold for offer ${LISTING}`)] as any);
        const onNavigate = await wallet([deal('d1', LISTING, 'pending', 3000)]);
        const held = await screen.findByTestId('ledger-held-row');
        expect(held.tagName).toBe('BUTTON');
        expect(held).toHaveClass('min-h-[44px]');
        // Its name is what happened, from the deal's state, and what it does; no line made from the node's note.
        expect(held).toHaveTextContent('Held in trust: Fix the gate (for Mia)');
        expect(held).toHaveTextContent('Opens the deal');
        expect(held.textContent).not.toMatch(/escrow|for offer/i);
        expect(screen.getByRole('button', { name: /Held in trust: Fix the gate \(for Mia\).*Opens the deal/ })).toBe(held);

        fireEvent.click(held);
        expect(onNavigate).toHaveBeenCalledExactlyOnceWith('marketplace', LISTING);
    });

    it('the row is the one door: no listing id and no View Offer link inside the button', async () => {
        vi.mocked(getTransactions).mockResolvedValue([line('t1', ME, 'escrow_d1', `Escrow hold for offer ${LISTING}`)] as any);
        await wallet([deal('d1', LISTING, 'pending', 3000)]);
        const held = await screen.findByTestId('ledger-held-row');
        expect(held.textContent).not.toContain(LISTING);
        expect(within(held).queryByText('View Offer')).not.toBeInTheDocument();
        expect(within(held).queryAllByRole('button')).toHaveLength(0);
    });

    it("finds the deal by the account's deal id, not the listing the note names: the payout and an older hold keyed by the listing too", async () => {
        vi.mocked(getTransactions).mockResolvedValue([
            line('t1', 'escrow_d2', ME, 'Escrow payout for completed post (none)', 1250),
            line('t2', ME, `escrow_${LISTING}`, 'Escrow hold', 800),
        ] as any);
        const onNavigate = await wallet([deal('d2', OTHER_LISTING, 'completed', 1250), deal('d9', LISTING, 'pending', 800)]);
        const rows = await screen.findAllByTestId('ledger-held-row');
        expect(rows).toHaveLength(2);
        fireEvent.click(rows[0]);
        expect(onNavigate).toHaveBeenLastCalledWith('marketplace', OTHER_LISTING);
        fireEvent.click(rows[1]);
        expect(onNavigate).toHaveBeenLastCalledWith('marketplace', LISTING);
    });

    it("a hold the member's deals don't have falls back to the listing its note names; with neither it is just a row", async () => {
        vi.mocked(getTransactions).mockResolvedValue([
            line('t1', ME, 'escrow_gone', `Escrow hold for offer ${LISTING}`),
            line('t2', ME, 'escrow_gone2', 'Adjust escrow for 3 hours', 500),
            line('t3', MIA, ME, `Paid for ${LISTING} thanks`, 4000),
        ] as any);
        const onNavigate = await wallet([]);
        const rows = await screen.findAllByTestId('ledger-held-row');
        expect(rows).toHaveLength(1);
        fireEvent.click(rows[0]);
        expect(onNavigate).toHaveBeenCalledExactlyOnceWith('marketplace', LISTING);
        // With no deal held, both read "Market deal"; the adjustment names no listing either: a plain row, not a button.
        const [door, plain] = screen.getAllByText('Market deal');
        expect(door.closest('button')).toBe(rows[0]);
        expect(plain.closest('button')).toBeNull();
        // Beans from a member that name a listing keep the inline link.
        expect(screen.getByRole('button', { name: 'View Offer' })).toBeInTheDocument();
    });

    it("an id in a note that is not a listing's is never a door or a link: another community's purchase, its Beans back, a sale to it, a pledge", async () => {
        const KEY = '33333333-3333-4333-8333-333333333333';
        vi.mocked(getTransactions).mockResolvedValue([
            line('t1', ME, `escrow_xn-${KEY}`, `Cross-community purchase hold (xn-${KEY})`),
            line('t2', `escrow_xn-${KEY}`, ME, `Released cross-community hold (xn-${KEY})`),
            line('t3', 'bridge_peer', ME, `Cross-community sale (xn-${KEY})`),
            line('t4', 'COMMONS_POOL', ME, `Refunded cross-community fee (xn-${KEY})`),
            line('t5', ME, 'escrow_a-project', `Like ${LISTING}`),
        ] as any);
        await wallet([]);
        for (const name of ['Purchase in another community', 'Sent back to you: Purchase in another community', 'Another community', 'The Commons', 'Pledge to a project']) {
            // The row's own name (the Wallet's Commons tile is a button too, and says "The Commons").
            expect((await screen.findByText(name, { selector: 'span.font-bold, p.font-bold' })).closest('button'), name).toBeNull();
        }
        expect(screen.queryByTestId('ledger-held-row')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'View Offer' })).not.toBeInTheDocument();
        expect(document.body.textContent).not.toContain(KEY);
    });

    it('a Ledger drawn without a way to navigate has no doors', async () => {
        vi.mocked(getTransactions).mockResolvedValue([line('t1', ME, 'escrow_d1', `Escrow hold for offer ${LISTING}`)] as any);
        render(<LedgerPage identity={identity} isMember={true} deals={[deal('d1', LISTING, 'pending', 3000)]} />);
        await waitFor(() => expect(getTransactions).toHaveBeenCalled());
        fireEvent.click(await screen.findByRole('button', { name: /Wallet/ }));
        await screen.findByTestId('ledger-tile-commons');
        expect(screen.queryByTestId('ledger-in-escrow')).not.toBeInTheDocument();
        expect(screen.queryByTestId('ledger-held-row')).not.toBeInTheDocument();
    });
});

describe("each Ledger row says what happened, from the deal's state (design 2.8, sweep A7)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getBalance).mockResolvedValue({ balance_c: 500, floor_c: 0, commonsBalance_c: 0, callsign: 'Visitor', tier: { name: 'Newcomer' } } as any);
    });

    it('one row each: the name, no node note on a deal row, and a cancelled pair quiet', async () => {
        vi.mocked(getTransactions).mockResolvedValue([
            line('t1', ME, 'escrow_d1', `Escrow hold for offer ${LISTING}`),
            line('t2', 'escrow_d2', ME, `Escrow payout for completed post ${LISTING}`),
            line('t3', ME, 'escrow_d3', `Escrow hold for offer ${LISTING}`),
            line('t4', 'escrow_d3', ME, `Escrow refund for cancelled post ${LISTING}`),
            line('t5', ME, 'escrow_a-project', 'Project Pledge'),
            line('t6', ME, 'COMMONS_POOL', 'Paid to the Commons'),
            line('t7', ME, MIA, 'Thanks for the lemons'),
        ] as any);
        await wallet([
            deal('d1', LISTING, 'completed', 3000),
            deal('d2', LISTING, 'completed', 3000, { buyer: MIA, seller: ME }),
            deal('d3', LISTING, 'cancelled', 3000),
        ]);
        const WANT: Array<[string, boolean]> = [
            ['Paid Mia: Fix the gate', false],
            ['Visitor paid you: Fix the gate', false],
            ['Held, then sent back: Fix the gate', true],
            ['Sent back to you: Fix the gate', true],
            ['Pledge to a project', false],
            ['The Commons', false],
        ];
        for (const [name, quiet] of WANT) {
            const title = await screen.findByText(name, { selector: 'span.font-bold, p.font-bold' });
            expect(title.className.includes('text-nature-500'), `${name} quiet`).toBe(quiet);
        }
        // A row between two people is as it was: the way the Beans went, and the member's note.
        expect(screen.getByText('↑ Sent')).toBeInTheDocument();
        expect(screen.getByText('Thanks for the lemons')).toBeInTheDocument();
        expect(document.body.textContent).not.toMatch(/Escrow|Held in trust: Fix/);
    });
});
