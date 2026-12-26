/**
 * The Wallet's Send and Credit line gift after a lost answer, on the web (lib/payment-hold.ts), as the phone's #3476
 * (apps/native utils/__tests__/payment-hold.test.ts, ledger-wallet-truth.test.ts, ledger-credit-gift.test.ts). Neither
 * carries a payment id, so a second press is a second payment: after a lost answer the form keeps what was typed and both
 * tabs' buttons stay off until a fresh read of the node decides. One table over the two and each way it ends:
 *  - answered: the node's answer, said as before;
 *  - lost, went: the read finds it, and the form says it went as its answer would have;
 *  - lost, not there: a read the node answered doesn't hold it: the button comes back on, the typed amount kept, with
 *    core's HOLD_WORDS.notThere;
 *  - lost, the read fails: still held, the lost-answer line and Check again, the button off; Check again reads again.
 * And the class of review of #3476 (ledger.tsx:653): a payment that answered never reads as a second one that was lost.
 */
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { LedgerPage } from './LedgerPage';
import type { BeanPoolIdentity } from '../lib/identity';
import { getBalance, getMembers, getTransactions, request, sendTransfer } from '../lib/api';
import { forgetRecentLookups } from '../lib/members-on-demand';

vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../components/CommonsInfoModal', () => ({ CommonsInfoModal: () => null }));
vi.mock('../lib/blocklist', () => ({ getBlockedUsers: vi.fn(() => []), onBlocklistUpdated: vi.fn(() => () => {}) }));
vi.mock('../lib/api', () => ({
    getBalance: vi.fn(),
    getMyVouching: vi.fn(async () => null),
    getTransactions: vi.fn(async () => []),
    getMembers: vi.fn(async () => []),
    getMemberCards: vi.fn(async () => []),
    sendTransfer: vi.fn(),
    saveHomePreferences: vi.fn(async () => ({ success: true })),
    getCommunityMe: vi.fn(async () => ({ features: null })),
    request: vi.fn(),
}));
vi.mock('../lib/identity', async (orig) => ({
    ...(await orig<typeof import('../lib/identity')>()),
    loadIdentity: vi.fn(async () => ({ publicKey: 'viewer-pubkey', privateKey: 'viewer-private-key', callsign: 'Visitor', createdAt: '2026-09-17T00:00:00.000Z' })),
}));
vi.mock('../lib/visitor-lobby-gate', () => ({
    communityInfoOnce: vi.fn(async () => ({ profile: 'local', features: {} })),
    resetCommunityInfoOnce: vi.fn(),
}));
import { resetReaderFeaturesOnce } from '../lib/features';

const ME = 'viewer-pubkey';
const identity: BeanPoolIdentity = { publicKey: ME, privateKey: 'viewer-private-key', callsign: 'Visitor', createdAt: '2026-09-17T00:00:00.000Z' };
const DANA = 'd'.repeat(64);
const LOST_LINE = 'Your community’s server didn’t answer, so this payment may have gone through. Check your Ledger before you pay again.';
const NOT_THERE = 'Your Ledger doesn’t show this payment, so it didn’t go through. You can pay again now.';
const lost = () => new TypeError('Failed to fetch');

/** What the node does: the write's answers in turn ('lost' throws as no answer), and each held read's answer in turn. */
const node = vi.hoisted(() => ({
    writes: [] as Array<'ok' | 'lost'>,
    sends: 0,
    gifts: 0,
    /** The gift offer the node gives (GET /api/credit/gift): what the held read sees. */
    offer: null as any,
    /** The member's latest transactions for a held read (getTransactions with 20); 'fail' throws, 'wait' never settles yet. */
    rows: [] as unknown[] | 'fail',
    reads: 0,
    offerFails: false,
    /** A lost write that the node did before its answer was lost (the gift's room falls). */
    lostLands: false,
    /** After a lost write, the node's offer reads get no answer. */
    readsFailAfterLost: false,
    pending: null as null | { resolve: (v: unknown) => void; reject: (e: unknown) => void },
    holdNextRead: false,
    /** This case's row ids (tx-<serial>-…): the node's are never reused, and the rows a page was handed are kept for the app. */
    serial: 0,
}));
const nextWrite = (): 'ok' | 'lost' => node.writes.shift() ?? 'ok';

beforeEach(() => {
    vi.clearAllMocks();
    forgetRecentLookups();
    resetReaderFeaturesOnce();
    node.writes = [];
    node.sends = 0;
    node.gifts = 0;
    node.offer = { offered: true, max: 10000, room: 10000, canGive: 10000, why: null };
    node.rows = [];
    node.reads = 0;
    node.offerFails = false;
    node.lostLands = false;
    node.readsFailAfterLost = false;
    node.pending = null;
    node.holdNextRead = false;
    node.serial += 1;
    vi.mocked(getBalance).mockResolvedValue({ balance_c: 10000, earnedCredit_c: 200, floor_c: 0, commonsBalance_c: 0, callsign: 'Visitor', tier: { name: 'Newcomer' } } as any);
    vi.mocked(getMembers).mockResolvedValue([{ publicKey: DANA, callsign: 'Dana' }] as any);
    vi.mocked(getTransactions).mockImplementation((async (_key: string, limit?: number) => {
        if (limit !== 20) return []; // the Wallet's own list
        node.reads += 1;
        if (node.holdNextRead) {
            node.holdNextRead = false;
            return new Promise((resolve, reject) => { node.pending = { resolve, reject }; });
        }
        if (node.rows === 'fail') throw Object.assign(new Error('Couldn’t reach your community.'), { offline: true });
        return node.rows;
    }) as any);
    vi.mocked(sendTransfer).mockImplementation(async (_from, to, amount_c) => {
        node.sends += 1;
        if (nextWrite() === 'lost') throw lost();
        return { success: true, transaction: { id: `tx-${node.serial}-${node.sends}`, from: ME, to, amount_c, memo: '', timestamp: new Date().toISOString() } };
    });
    vi.mocked(request).mockImplementation(async (method: string, path: string, body?: unknown) => {
        if (path !== '/api/credit/gift') throw Object.assign(new Error('not found'), { status: 404 });
        if (method === 'GET') {
            if (node.offerFails) throw Object.assign(new Error('Couldn’t reach your community.'), { offline: true });
            return node.offer;
        }
        node.gifts += 1;
        const amount = (body as { amount_c: number }).amount_c;
        const fall = () => { node.offer = { ...node.offer, room: node.offer.room - amount, canGive: node.offer.canGive - amount }; };
        if (nextWrite() === 'lost') {
            if (node.lostLands) fall();
            if (node.readsFailAfterLost) node.offerFails = true;
            throw lost();
        }
        fall();
        return { amount_c: amount, room: node.offer.room, canGive: node.offer.canGive };
    });
});

async function openSend(kind: 'beans' | 'credit') {
    if (!screen.queryByRole('button', { name: /Wallet/ })) {
        render(<LedgerPage identity={identity} isMember={true} />);
        await waitFor(() => expect(getMembers).toHaveBeenCalled());
        await waitFor(() => expect(request).toHaveBeenCalledWith('GET', '/api/credit/gift'));
    }
    fireEvent.click(await screen.findByRole('button', { name: /Wallet/ }));
    if (!screen.queryByTestId('send-kind-tabs')) fireEvent.click(await screen.findByRole('button', { name: /Send Beans/ }));
    fireEvent.click(await screen.findByTestId(`send-kind-${kind}`));
    // The recipient, unless the form kept them (a held payment keeps what was typed).
    const picker = screen.queryByRole('button', { name: /Select recipient/ });
    if (picker) {
        fireEvent.click(picker);
        fireEvent.click(await screen.findByText('Dana'));
    }
}
const amountBox = (kind: 'beans' | 'credit') => (kind === 'credit' ? screen.getByLabelText('Credit line to give') : screen.getByPlaceholderText('Amount in Beans')) as HTMLInputElement;
const payButton = (kind: 'beans' | 'credit') => screen.getByTestId(kind === 'credit' ? 'gift-confirm' : 'send-confirm') as HTMLButtonElement;
async function pay(kind: 'beans' | 'credit', amount = '20') {
    await openSend(kind);
    fireEvent.change(amountBox(kind), { target: { value: amount } });
    await act(async () => { fireEvent.click(payButton(kind)); });
}
/** The words that say it went: "✓ Sent 20 Beans to Dana" where the form was, or "✓ Given!" in it. */
const wentWords = (kind: 'beans' | 'credit') => (kind === 'credit'
    ? screen.queryByTestId('credit-gift-note')?.textContent ?? ''
    : screen.queryByTestId('ledger-sent-note')?.textContent ?? '');

type Ending = 'answered' | 'lost, went' | 'lost, not there' | 'lost, the read fails';
const KINDS = ['beans', 'credit'] as const;
const ENDINGS: Ending[] = ['answered', 'lost, went', 'lost, not there', 'lost, the read fails'];

describe('Send and gift after a lost answer: held until the node is read (web, as the phone)', () => {
    const TABLE = KINDS.flatMap((kind) => ENDINGS.map((ending) => [kind, ending] as const));
    it.each(TABLE)('%s: %s', async (kind, ending) => {
        node.writes = [ending === 'answered' ? 'ok' : 'lost'];
        // What the held read finds.
        if (kind === 'beans') {
            node.rows = ending === 'lost, went' ? [{ id: `tx-${node.serial}-new`, from: ME, to: DANA, amount_c: 2000, memo: '', timestamp: new Date().toISOString() }]
                : ending === 'lost, the read fails' ? 'fail' : [];
        } else {
            // The gift's write is lost: the node did it first (its offer read after shows the room fallen), or didn't, or
            // its offer reads get no answer after.
            node.lostLands = ending === 'lost, went';
            node.readsFailAfterLost = ending === 'lost, the read fails';
        }

        await pay(kind);

        if (ending === 'answered') {
            await waitFor(() => expect(wentWords(kind)).toMatch(kind === 'credit' ? /✓ Given!/ : /✓ Sent 20 Beans to Dana/));
            expect(screen.queryByTestId('send-held')).toBeNull();
            expect(node.reads).toBe(0);
            return;
        }
        if (ending === 'lost, went') {
            // Red if a lost answer the node shows went is said as anything but gone.
            await waitFor(() => expect(wentWords(kind)).toMatch(kind === 'credit' ? /✓ Given!/ : /✓ Sent 20 Beans to Dana/));
            expect(screen.queryByTestId('send-held')).toBeNull();
            expect(screen.queryByTestId('send-not-there')).toBeNull();
            return;
        }
        if (ending === 'lost, not there') {
            // Red if it says it went, or the button stays off after a read that answered.
            await waitFor(() => expect(screen.getByTestId('send-not-there')).toHaveTextContent(NOT_THERE));
            expect(wentWords(kind)).not.toMatch(/✓/);
            expect(screen.queryByTestId('send-held')).toBeNull();
            expect(amountBox(kind).value).toBe('20');
            expect(payButton(kind)).not.toBeDisabled();
            return;
        }
        // The read fails: held, the lost-answer line and Check again; the button off; never "went".
        await waitFor(() => expect(screen.getByTestId('send-held-check-again')).toBeInTheDocument());
        expect(screen.getByTestId('send-held')).toHaveTextContent(LOST_LINE);
        expect(payButton(kind)).toBeDisabled();
        expect(wentWords(kind)).not.toMatch(/✓/);
        expect(screen.queryByTestId('send-not-there')).toBeNull();
        // A press that slips past does nothing: no second payment.
        await act(async () => { fireEvent.click(payButton(kind)); });
        expect(kind === 'credit' ? node.gifts : node.sends).toBe(1);
        // Check again reads again, and with no answer still holds.
        const readsBefore = kind === 'credit' ? vi.mocked(request).mock.calls.filter(([m]) => m === 'GET').length : node.reads;
        await act(async () => { fireEvent.click(screen.getByTestId('send-held-check-again')); });
        await waitFor(() => expect(screen.getByTestId('send-held-check-again')).toBeInTheDocument());
        const readsAfter = kind === 'credit' ? vi.mocked(request).mock.calls.filter(([m]) => m === 'GET').length : node.reads;
        expect(readsAfter).toBeGreaterThan(readsBefore);
        expect(payButton(kind)).toBeDisabled();
    });

    it('never back on while a read is out: "Checking your Ledger…" and the button off, on both tabs', async () => {
        node.writes = ['lost'];
        node.holdNextRead = true;
        await pay('beans');
        await waitFor(() => expect(screen.getByTestId('send-held-checking')).toHaveTextContent('Checking your Ledger…'));
        expect(screen.getByTestId('send-held')).toHaveTextContent(LOST_LINE);
        expect(payButton('beans')).toBeDisabled();
        // The other tab's button is the same payment's door: off too.
        fireEvent.click(screen.getByTestId('send-kind-credit'));
        fireEvent.change(amountBox('credit'), { target: { value: '5' } });
        expect(payButton('credit')).toBeDisabled();
        expect(screen.getByTestId('send-held')).toBeInTheDocument();
        // Closed and opened again, it is still held.
        fireEvent.click(screen.getByRole('button', { name: /Cancel/ }));
        fireEvent.click(await screen.findByRole('button', { name: /Send Beans/ }));
        expect(screen.getByTestId('send-held-checking')).toBeInTheDocument();
        // The read answers: not there, and the buttons come back.
        await act(async () => { node.pending!.resolve([]); });
        await waitFor(() => expect(screen.getByTestId('send-not-there')).toBeInTheDocument());
        expect(screen.queryByTestId('send-held')).toBeNull();
    });
});

describe('a payment that answered never reads as a second one that was lost (review of #3476, ledger.tsx:653)', () => {
    it('Send: the first answered (its row from its answer); the second, lost, finds only that row: not there', async () => {
        node.writes = ['ok', 'lost'];
        await pay('beans');
        await waitFor(() => expect(wentWords('beans')).toMatch(/✓ Sent 20 Beans to Dana/));
        // The node's latest rows hold the first send, stamped a moment ago, of the same amount to the same member.
        node.rows = [{ id: `tx-${node.serial}-1`, from: ME, to: DANA, amount_c: 2000, memo: '', timestamp: new Date().toISOString() }];
        await pay('beans');
        // Red if the first send's row reads as the second's.
        await waitFor(() => expect(screen.getByTestId('send-not-there')).toHaveTextContent(NOT_THERE));
        expect(node.sends).toBe(2);
    });

    it('gift: the first answered (the room from its answer); the second, lost, sees that room unchanged: not there', async () => {
        node.writes = ['ok', 'lost'];
        await pay('credit');
        await waitFor(() => expect(wentWords('credit')).toMatch(/✓ Given!/));
        // The form closes on its own after "✓ Given!"; the second gift of the same amount loses its answer and never went.
        await waitFor(() => expect(screen.queryByTestId('send-kind-tabs')).toBeNull(), { timeout: 3000 });
        await pay('credit');
        // Red if the first gift's fall reads as the second's ("✓ Given!").
        await waitFor(() => expect(screen.getByTestId('send-not-there')).toHaveTextContent(NOT_THERE));
        expect(wentWords('credit')).not.toMatch(/✓/);
        expect(node.gifts).toBe(2);
    });
});

// Review of #3477 (TreasuryDetailPage.tsx:598), its class on the Wallet's Send: every row of the member's from before a press
// is known before it pays (core FormRows). The Wallet's list read makes them known; after a reload whose list read got no
// answer, the press reads them first, so an earlier Send of the same amount (made before the reload, its answer handed to
// a page that is gone) is never taken for this one.
describe('the Wallet\'s list read got no answer: the press reads the member\'s rows before it sends', () => {
    const NOT_READ = 'Your community’s server didn’t answer, so nothing was sent. Try again when you have signal.';
    type Then = 'notThere' | 'went' | 'notRead';
    // [the case, the press's read answers, this Send went, what the form says, reads of the latest 20]
    const CASES: Array<[string, boolean, boolean, Then, number]> = [
        ['the press\'s read answers; the Send is lost and never went', true, false, 'notThere', 2],
        ['the press\'s read answers; the Send is lost and went', true, true, 'went', 2],
        ['the press\'s read gets no answer: nothing is sent', false, false, 'notRead', 1],
    ];
    it.each(CASES)('%s', async (_case, pressReadAnswers, wentToo, want, reads) => {
        node.writes = ['lost'];
        const now = Date.now();
        // Sent before the reload: stamped a minute ago, the same amount to the same member.
        const earlier = { id: `tx-${node.serial}-before-reload`, from: ME, to: DANA, amount_c: 2000, memo: '', timestamp: new Date(now - 60_000).toISOString() };
        const mine = { id: `tx-${node.serial}-mine`, from: ME, to: DANA, amount_c: 2000, memo: '', timestamp: new Date(now).toISOString() };
        vi.mocked(getTransactions).mockImplementation((async (_key: string, limit?: number) => {
            // The Wallet's own list: no answer.
            if (limit !== 20) throw Object.assign(new Error('Couldn’t reach your community.'), { offline: true });
            node.reads += 1;
            if (node.sends === 0) {
                if (!pressReadAnswers) throw Object.assign(new Error('Couldn’t reach your community.'), { offline: true });
                return [earlier];
            }
            return wentToo ? [mine, earlier] : [earlier];
        }) as any);
        await pay('beans');
        if (want === 'notRead') {
            // No read of the member's rows answered: nothing went to the node, and the words say nothing was sent.
            await waitFor(() => expect(screen.getByText(NOT_READ)).toBeInTheDocument());
            expect(node.sends).toBe(0);
            expect(screen.queryByTestId('send-held')).toBeNull();
            expect(amountBox('beans').value).toBe('20');
            expect(payButton('beans')).not.toBeDisabled();
        } else if (want === 'went') {
            await waitFor(() => expect(wentWords('beans')).toMatch(/✓ Sent 20 Beans to Dana/));
            expect(node.sends).toBe(1);
        } else {
            // Red if the earlier Send's row reads as this one: "✓ Sent" for a Send that never went.
            await waitFor(() => expect(screen.getByTestId('send-not-there')).toHaveTextContent(NOT_THERE));
            expect(wentWords('beans')).not.toMatch(/✓/);
            expect(node.sends).toBe(1);
        }
        expect(node.reads, 'reads of the member\'s latest 20').toBe(reads);
    });
});
