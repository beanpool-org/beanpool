/**
 * A pledge and a sweep to the Commons after a lost answer, on the web (lib/payment-hold.ts), as the phone's #3476
 * (apps/native app/treasury-detail.tsx, app/treasury-manage.tsx). Neither carries a payment id, so a second press is a
 * second payment: after a lost answer the amount stays and the button stays off until a fresh read of the node decides.
 * One table over the two and each way it ends (answered / lost, went / lost, not there / lost, the read fails), and the
 * page opened again after a pledge that answered (review of #3476, treasury-detail.tsx:649): the first pledge's row never
 * reads as a lost second one.
 */
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { TreasuryDetailPage } from './TreasuryDetailPage';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';

vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../lib/blocklist', () => ({
    getBlockedUsers: vi.fn(() => []),
    onBlocklistUpdated: vi.fn(() => () => {}),
    isUserBlocked: vi.fn(() => false),
    blockUser: vi.fn(async () => true),
    unblockUser: vi.fn(async () => true),
}));
vi.mock('../components/EnterpriseDecisions', () => ({ EnterpriseDecisions: () => null }));

const ENT = 'c'.repeat(64);
const KEEPER = 'b'.repeat(64);
const MEMBER = 'a'.repeat(64);
const who = (publicKey: string, callsign: string): BeanPoolIdentity => ({ publicKey, privateKey: 'k', callsign, createdAt: '2026-09-01T00:00:00.000Z' });
const LOST_LINE = 'Your community’s server didn’t answer, so this payment may have gone through. Check your Ledger before you pay again.';
const NOT_THERE = 'Your Ledger doesn’t show this payment, so it didn’t go through. You can pay again now.';
const lost = () => new TypeError('Failed to fetch');

function detail(over: Record<string, unknown> = {}) {
    return {
        publicKey: ENT, name: 'Riverside stall', purpose: 'A market stall for members\' goods', about: 'Saturdays by the river.',
        since: '2026-09-01T00:00:00.000Z', offerCategories: ['food'], status: 'active', paused: false, lifecycle: 'ongoing',
        goalAmount_c: null, balance_c: 5000, keepers: [{ publicKey: KEEPER, callsign: 'Kim', role: 'keeper' }],
        shop: { id: 'shop-riverside', category: 'food', howToDeal: 'Pay at the table' }, posts: [],
        ...over,
    };
}
const PROJECT = { lifecycle: 'bounded', goalAmount_c: 50_000, currentAmount_c: 0, deadlineAt: '2027-06-01T00:00:00.000Z' };

/** What the node does: each write's answer in turn ('lost' throws as no answer), and what each held read finds. */
let writes: Array<'ok' | 'lost'>;
let held: unknown[] | 'fail';
let heldReads: number;
let pledges: number;
let sweeps: number;
/** This case's pledge ids (tx-<serial>-1, -2): the node's are never reused. */
let pledgeSerial = '';
/** A held read is a read of the last few minutes: the member's latest 20, or the enterprise's ledger since the press. */
const recent = (since?: string) => !!since && Date.parse(since) > Date.now() - 60 * 60_000;

beforeEach(() => {
    vi.restoreAllMocks();
    writes = [];
    held = [];
    heldReads = 0;
    pledges = 0;
    sweeps = 0;
    pledgeSerial = `${Date.now()}-${++rowSerial}`;
    vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
    vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([] as any);
    vi.spyOn(api, 'getEnterpriseThread').mockResolvedValue({ conversation: null, readOnly: false, messages: [] } as any);
    vi.spyOn(api, 'getEnterpriseLedger').mockImplementation(async (_t, opts) => {
        if (!recent(opts?.since)) return { enterprise: { publicKey: ENT }, period: {}, summary: {}, entries: [] } as any;
        heldReads += 1;
        if (held === 'fail') throw Object.assign(new Error('Couldn’t reach your community.'), { offline: true });
        return { enterprise: { publicKey: ENT }, period: {}, summary: {}, entries: held } as any;
    });
    vi.spyOn(api, 'getTransactions').mockImplementation(async (_key, limit) => {
        if (limit !== 20) return [];
        heldReads += 1;
        if (held === 'fail') throw Object.assign(new Error('Couldn’t reach your community.'), { offline: true });
        return held as any;
    });
    vi.spyOn(api, 'treasuryPledge').mockImplementation(async () => {
        pledges += 1;
        if ((writes.shift() ?? 'ok') === 'lost') throw lost();
        return { success: true, txId: `tx-${pledgeSerial}-${pledges}` };
    });
    vi.spyOn(api, 'treasurySweep').mockImplementation(async () => {
        sweeps += 1;
        if ((writes.shift() ?? 'ok') === 'lost') throw lost();
        return { success: true, swept_c: 2000, balance_c: 3000 };
    });
});
afterEach(() => { vi.restoreAllMocks(); });

type Kind = 'pledge' | 'sweep';
async function openPage(kind: Kind) {
    const me = kind === 'pledge' ? who(MEMBER, 'Ada') : who(KEEPER, 'Kim');
    vi.spyOn(api, 'getTreasury').mockResolvedValue(detail(kind === 'pledge' ? PROJECT : { isLeadOrSoleKeeperOrAdmin: true }) as any);
    vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 10_000, keeperOf: kind === 'sweep' ? [ENT] : [] } as any);
    const page = render(<TreasuryDetailPage identity={me} isMember={true} pubkey={ENT} onBack={() => {}} />);
    await waitFor(() => expect(screen.getAllByText('Riverside stall').length).toBeGreaterThan(0));
    if (kind === 'sweep') fireEvent.click(await screen.findByRole('tab', { name: 'Manage' }));
    await screen.findByTestId(`${kind}-confirm`);
    return page;
}
const amountBox = (kind: Kind) => screen.getByPlaceholderText(kind === 'pledge' ? 'Amount (🫘)' : 'Sweep surplus…') as HTMLInputElement;
const payButton = (kind: Kind) => screen.getByTestId(`${kind}-confirm`) as HTMLButtonElement;
async function pay(kind: Kind) {
    fireEvent.change(amountBox(kind), { target: { value: '20' } });
    await act(async () => { fireEvent.click(payButton(kind)); });
}
const WENT: Record<Kind, string> = { pledge: 'Successfully pledged 20 🫘 to Riverside stall!', sweep: 'Successfully swept 20 🫘 to the shared Commons pool.' };
/**
 * The row a held read finds when it went: the member's pledge to the project's escrow, or the sweep's spend to the Commons.
 * Each a new id, as the node's are: the rows a page was handed are kept for the app (core rowsSeenNow), across these cases.
 */
let rowSerial = 0;
const freshId = () => `tx-new-${++rowSerial}`;
const wentRow = (kind: Kind, id = freshId(), at = Date.now()) => (kind === 'pledge'
    ? { id, from: MEMBER, to: `escrow_${ENT}`, amount_c: 2000, memo: '', timestamp: new Date(at).toISOString() }
    : { id, direction: 'spend', amount_c: 2000, counterparty: 'COMMONS_POOL', timestamp: new Date(at).toISOString() });

type Ending = 'answered' | 'lost, went' | 'lost, not there' | 'lost, the read fails';
const TABLE = (['pledge', 'sweep'] as const).flatMap((kind) => (['answered', 'lost, went', 'lost, not there', 'lost, the read fails'] as Ending[]).map((e) => [kind, e] as const));

describe('a pledge and a sweep after a lost answer: held until the node is read (web, as the phone)', () => {
    it.each(TABLE)('%s: %s', async (kind, ending) => {
        writes = [ending === 'answered' ? 'ok' : 'lost'];
        held = ending === 'lost, went' ? [wentRow(kind)] : ending === 'lost, the read fails' ? 'fail' : [];
        await openPage(kind);
        await pay(kind);

        if (ending === 'answered' || ending === 'lost, went') {
            // Red if an answer, or a lost answer the node shows went, is said as anything but gone.
            expect(await screen.findByText(WENT[kind])).toBeInTheDocument();
            expect(screen.queryByTestId(`${kind}-held`)).toBeNull();
            expect(screen.queryByTestId(`${kind}-not-there`)).toBeNull();
            expect(heldReads).toBe(ending === 'answered' ? 0 : 1);
            return;
        }
        if (ending === 'lost, not there') {
            // Red if it says it went, or the button stays off after a read that answered.
            await waitFor(() => expect(screen.getByTestId(`${kind}-not-there`)).toHaveTextContent(NOT_THERE));
            expect(screen.queryByText(WENT[kind])).toBeNull();
            expect(screen.queryByTestId(`${kind}-held`)).toBeNull();
            expect(amountBox(kind).value).toBe('20');
            expect(payButton(kind)).not.toBeDisabled();
            return;
        }
        // The read fails: held, the lost-answer line and Check again, the button off, never "went".
        await waitFor(() => expect(screen.getByTestId(`${kind}-held-check-again`)).toBeInTheDocument());
        expect(screen.getByTestId(`${kind}-held`)).toHaveTextContent(LOST_LINE);
        expect(payButton(kind)).toBeDisabled();
        expect(screen.queryByText(WENT[kind])).toBeNull();
        // A submit that slips past (Enter in the box) does nothing: no second payment.
        await act(async () => { fireEvent.submit(amountBox(kind).closest('form')!); });
        expect(kind === 'pledge' ? pledges : sweeps).toBe(1);
        // Check again reads again; with no answer, still held.
        await act(async () => { fireEvent.click(screen.getByTestId(`${kind}-held-check-again`)); });
        await waitFor(() => expect(heldReads).toBe(2));
        await waitFor(() => expect(screen.getByTestId(`${kind}-held-check-again`)).toBeInTheDocument());
        expect(payButton(kind)).toBeDisabled();
    });
});

describe('the page opened again after a pledge that answered (review of #3476, treasury-detail.tsx:649)', () => {
    it.each([['never went: only the first pledge\'s row', false], ['went: its own row beside the first\'s', true]] as const)('a second pledge of the same amount, lost: %s', async (_case, wentToo) => {
        writes = ['ok', 'lost'];
        const first = await openPage('pledge');
        await pay('pledge');
        expect(await screen.findByText(WENT.pledge)).toBeInTheDocument();
        // Left and opened again: a fresh page.
        first.unmount();
        const firstId = `tx-${pledgeSerial}-1`;
        // The clock read once, each row its own time: the second pledge's row now, the first's a minute before.
        const now = Date.now();
        held = wentToo ? [wentRow('pledge', freshId(), now), wentRow('pledge', firstId, now - 60_000)] : [wentRow('pledge', firstId, now - 60_000)];
        await openPage('pledge');
        await pay('pledge');
        if (wentToo) {
            expect(await screen.findByText(WENT.pledge)).toBeInTheDocument();
        } else {
            // Red if the first pledge's row (its id from its answer) reads as the second.
            await waitFor(() => expect(screen.getByTestId('pledge-not-there')).toHaveTextContent(NOT_THERE));
            expect(screen.queryByText(WENT.pledge)).toBeNull();
        }
        expect(pledges).toBe(2);
    });
});
