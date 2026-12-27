/**
 * The web Wallet tells the truth (bug sweep 23 Dec 2026, bundle B2; core wallet-truth.ts, the phone's
 * apps/native/utils/__tests__/ledger-wallet-truth.test.tsx):
 * - S11: once the node has taken a send, "✓ Sent {n} Beans to {name}" shows, and a read after it that fails (the balance, the
 *   list) never shows as the send's error, so a member is never led to send twice. The same for a credit-line gift.
 * - S5: a failed transactions read is never "No transactions yet": it keeps the last list and says so, with Try again.
 * - S audit U2: the read after a send is a fresh one, never the answer of a read already in flight before the node took it.
 * - Review of #3456: a balance re-read that fails leaves the figure from before, and says so beside it ("Couldn't update your
 *   balance.", with Try again), never presenting it as current.
 * One table walks every case: the send's answer × the balance re-read × the transactions re-read.
 */
import { render, screen, waitFor, fireEvent, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { LedgerPage } from './LedgerPage';
import type { BeanPoolIdentity } from '../lib/identity';
import { getBalance, getMembers, getTransactions, sendTransfer, request } from '../lib/api';
import { forgetRecentLookups } from '../lib/members-on-demand';
import { communityInfoOnce } from '../lib/visitor-lobby-gate';

vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../components/CommonsInfoModal', () => ({ CommonsInfoModal: () => null }));
vi.mock('../lib/blocklist', () => ({ getBlockedUsers: vi.fn(() => []), onBlocklistUpdated: vi.fn(() => () => {}) }));
vi.mock('../lib/api', () => ({
    getBalance: vi.fn(),
    getMyVouching: vi.fn(async () => null),
    getTransactions: vi.fn(),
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

const identity: BeanPoolIdentity = { publicKey: 'viewer-pubkey', privateKey: 'viewer-private-key', callsign: 'Visitor', createdAt: '2026-09-17T00:00:00.000Z' };
const DANA = 'd'.repeat(64);
const balanceOf = (balance_c: number) => ({ balance_c, earnedCredit_c: 200, floor_c: 0, commonsBalance_c: 0, callsign: 'Visitor', tier: { name: 'Newcomer' } }) as any;
const OLD_ROW = { id: 'old', from: DANA, to: 'viewer-pubkey', amount_c: 500, memo: 'Eggs from last week', timestamp: '2026-12-01T09:00:00.000Z' };
const NEW_ROW = { id: 'new', from: 'viewer-pubkey', to: DANA, amount_c: 2000, memo: 'Thanks for the lift', timestamp: '2026-12-23T09:00:00.000Z' };
const NONE_YET = 'No transactions yet. Start trading on the Marketplace!';
const FAILED_LIST = "Couldn't load your transactions.";
const REFUSAL = 'You can only send to an active member.';
const STALE = "Couldn't update your balance.";

const gift = vi.hoisted(() => ({ refuse: null as string | null }));

beforeEach(() => {
    vi.clearAllMocks();
    forgetRecentLookups();
    resetReaderFeaturesOnce();
    gift.refuse = null;
    vi.mocked(getBalance).mockResolvedValue(balanceOf(10000));
    vi.mocked(getTransactions).mockResolvedValue([OLD_ROW] as any);
    vi.mocked(getMembers).mockResolvedValue([{ publicKey: DANA, callsign: 'Dana' }] as any);
    vi.mocked(request).mockImplementation(async (method: string, path: string, body?: unknown) => {
        if (path !== '/api/credit/gift') throw Object.assign(new Error('not found'), { status: 404 });
        if (method === 'GET') return { offered: true, max: 10000, room: 10000, canGive: 10000, why: null };
        if (gift.refuse) throw new Error(gift.refuse);
        return { amount_c: (body as any).amount_c, room: 5000, canGive: 5000 };
    });
});

async function openWallet() {
    render(<LedgerPage identity={identity} isMember={true} />);
    await waitFor(() => expect(getMembers).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole('button', { name: /Wallet/ }));
}
/** Opens Send Beans, picks Dana and types 20. */
async function fillSend() {
    fireEvent.click(await screen.findByRole('button', { name: /Send Beans/ }));
    fireEvent.click(screen.getByRole('button', { name: /Select recipient/ }));
    fireEvent.click(await screen.findByText('Dana'));
    fireEvent.change(screen.getByPlaceholderText('Amount in Beans'), { target: { value: '20' } });
}
const confirm = async () => { await act(async () => { fireEvent.click(screen.getByTestId('send-confirm')); }); };
/** Lets the reads after an action land. */
const settle = async () => { await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

describe('the Wallet after Send: every case of the send\'s answer and the reads after it', () => {
    type Outcome = 'ok' | 'fails';
    // [the send, the balance read after it, the transactions read after it] → what the member reads.
    // `figure`: the balance on screen; `stale`: "Couldn't update your balance." beside it (the figure is the one from before).
    const cases: Array<{ send: 'taken' | 'refused'; balance: Outcome; list: Outcome; want: { sent: boolean; error: string | null; listFailed: boolean; newRow: boolean; figure: string; stale: boolean } }> = [
        { send: 'taken', balance: 'ok', list: 'ok', want: { sent: true, error: null, listFailed: false, newRow: true, figure: '+80', stale: false } },
        { send: 'taken', balance: 'fails', list: 'ok', want: { sent: true, error: null, listFailed: false, newRow: true, figure: '+100', stale: true } },
        { send: 'taken', balance: 'ok', list: 'fails', want: { sent: true, error: null, listFailed: true, newRow: false, figure: '+80', stale: false } },
        { send: 'taken', balance: 'fails', list: 'fails', want: { sent: true, error: null, listFailed: true, newRow: false, figure: '+100', stale: true } },
        { send: 'refused', balance: 'ok', list: 'ok', want: { sent: false, error: REFUSAL, listFailed: false, newRow: false, figure: '+100', stale: false } },
    ];
    for (const c of cases) {
        it(`send ${c.send}, balance re-read ${c.balance}, transactions re-read ${c.list}`, async () => {
            await openWallet();
            expect(await screen.findByText('Eggs from last week')).toBeInTheDocument();
            await fillSend();
            if (c.send === 'refused') vi.mocked(sendTransfer).mockRejectedValueOnce(new Error(REFUSAL));
            else vi.mocked(sendTransfer).mockResolvedValueOnce({ success: true, transaction: NEW_ROW } as any);
            if (c.balance === 'fails') vi.mocked(getBalance).mockRejectedValue(new Error('503'));
            else vi.mocked(getBalance).mockResolvedValue(balanceOf(8000));
            if (c.list === 'fails') vi.mocked(getTransactions).mockRejectedValue(new Error('503'));
            else vi.mocked(getTransactions).mockResolvedValue([NEW_ROW, OLD_ROW] as any);

            await confirm();
            await settle();

            const sent = screen.queryByTestId('ledger-sent-note');
            if (c.want.sent) {
                expect(sent).toHaveTextContent('✓ Sent 20 Beans to Dana');
                expect(sent).toHaveAttribute('role', 'status');
                // The send's form is gone: nothing to tap twice.
                expect(screen.queryByTestId('send-confirm')).toBeNull();
            } else {
                expect(sent).toBeNull();
            }
            // A read that failed after a send the node took is never the send's error.
            expect(screen.queryByText('Failed to load balance')).toBeNull();
            if (c.want.error) expect(screen.getByText(c.want.error)).toBeInTheDocument();
            expect(!!screen.queryByTestId('ledger-txns-failed')).toBe(c.want.listFailed);
            // A failed list read keeps the last list, and never says there is none.
            expect(screen.getByText('Eggs from last week')).toBeInTheDocument();
            expect(!!screen.queryByText('Thanks for the lift')).toBe(c.want.newRow);
            expect(screen.queryByText(NONE_YET)).toBeNull();
            // The figure is the latest read's; when that read failed, the one from before says it is, beside it.
            expect(screen.getByTestId('ledger-balance')).toHaveTextContent(c.want.figure);
            const stale = screen.queryByTestId('ledger-balance-stale');
            expect(!!stale).toBe(c.want.stale);
            if (c.want.stale) {
                expect(stale).toHaveTextContent(STALE);
                expect(stale).toHaveAttribute('role', 'alert');
            }
        });
    }

    it('the balance\'s Try again reads it again: when the node answers, the new figure, and the line goes', async () => {
        await openWallet();
        await fillSend();
        vi.mocked(sendTransfer).mockResolvedValueOnce({ success: true, transaction: NEW_ROW } as any);
        vi.mocked(getBalance).mockRejectedValue(new Error('503'));
        await confirm();
        await settle();
        const stale = await screen.findByTestId('ledger-balance-stale');
        expect(screen.getByTestId('ledger-balance')).toHaveTextContent('+100');
        vi.mocked(getBalance).mockResolvedValue(balanceOf(8000));
        await act(async () => { fireEvent.click(within(stale).getByRole('button', { name: 'Try again' })); });
        await settle();
        expect(screen.getByTestId('ledger-balance')).toHaveTextContent('+80');
        expect(screen.queryByTestId('ledger-balance-stale')).toBeNull();
    });

    it('Send opened again takes the Sent line away (it said what was sent, not what is typed now)', async () => {
        await openWallet();
        await fillSend();
        vi.mocked(sendTransfer).mockResolvedValueOnce({ success: true, transaction: NEW_ROW } as any);
        await confirm();
        expect(await screen.findByTestId('ledger-sent-note')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /Send Beans/ }));
        expect(screen.queryByTestId('ledger-sent-note')).toBeNull();
    });

    it('the read after a send is a fresh one: a read in flight before the node took it is not the balance shown (U2)', async () => {
        // The list fails at open, so its Try again is there to start a read by hand.
        vi.mocked(getTransactions).mockRejectedValue(new Error('503'));
        await openWallet();
        await screen.findByTestId('ledger-txns-failed');
        await fillSend();
        // A read starts and is answered only after the send, with the balance and list from before it.
        let answerOld: (v: ReturnType<typeof balanceOf>) => void = () => {};
        vi.mocked(getBalance).mockImplementationOnce(() => new Promise(r => { answerOld = r; }));
        vi.mocked(getTransactions).mockResolvedValueOnce([OLD_ROW] as any);
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
        const before = vi.mocked(getBalance).mock.calls.length;
        // The node takes the send while that read is in flight; what it holds now is 80 Beans and the new line.
        vi.mocked(sendTransfer).mockResolvedValueOnce({ success: true, transaction: NEW_ROW } as any);
        vi.mocked(getBalance).mockResolvedValue(balanceOf(8000));
        vi.mocked(getTransactions).mockResolvedValue([NEW_ROW, OLD_ROW] as any);
        await confirm();
        await act(async () => { answerOld(balanceOf(10000)); });
        await settle();
        await settle();
        expect(vi.mocked(getBalance).mock.calls.length).toBeGreaterThan(before);
        expect(screen.getByTestId('ledger-balance')).toHaveTextContent('+80');
        expect(screen.getByTestId('ledger-balance')).not.toHaveTextContent('+100');
        expect(screen.getByText('Thanks for the lift')).toBeInTheDocument();
    });
});

describe('the Wallet\'s list when its read fails (S5)', () => {
    it('the first read fails: "Couldn\'t load your transactions." with Try again, never "No transactions yet"; Try again reads it', async () => {
        vi.mocked(getTransactions).mockRejectedValue(new Error('503'));
        await openWallet();
        expect(await screen.findByTestId('ledger-txns-failed')).toHaveTextContent(FAILED_LIST);
        expect(screen.queryByText(NONE_YET)).toBeNull();
        vi.mocked(getTransactions).mockResolvedValue([OLD_ROW] as any);
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Try again' })); });
        expect(await screen.findByText('Eggs from last week')).toBeInTheDocument();
        expect(screen.queryByTestId('ledger-txns-failed')).toBeNull();
    });

    it('a read that answers with none says "No transactions yet", and nothing failed', async () => {
        vi.mocked(getTransactions).mockResolvedValue([]);
        await openWallet();
        expect(await screen.findByText(NONE_YET)).toBeInTheDocument();
        expect(screen.queryByTestId('ledger-txns-failed')).toBeNull();
    });

    it('before the first read has answered: a quiet wait, never "No transactions yet"', async () => {
        vi.mocked(getTransactions).mockImplementation(() => new Promise(() => {}));
        await openWallet();
        expect(await screen.findByTestId('ledger-txns-waiting')).toBeInTheDocument();
        expect(screen.queryByText(NONE_YET)).toBeNull();
    });
});

describe('the balance when its read fails with none held yet (no figure to call old)', () => {
    it('the first read fails: the credit card says it couldn\'t be read, and no "Couldn\'t update" line beside a figure never read', async () => {
        vi.mocked(getBalance).mockRejectedValue(new Error('503'));
        await openWallet();
        expect(await screen.findByTestId('credit-card-unread')).toBeInTheDocument();
        expect(screen.queryByTestId('ledger-balance-stale')).toBeNull();
    });
});

describe('a guest, for whom nothing is read', () => {
    it('reads no list and says none, never a wait that does not end', async () => {
        render(<LedgerPage identity={identity} isMember={false} />);
        fireEvent.click(await screen.findByRole('button', { name: /Wallet/ }));
        expect(await screen.findByText(NONE_YET)).toBeInTheDocument();
        expect(screen.queryByTestId('ledger-txns-waiting')).toBeNull();
        expect(getTransactions).not.toHaveBeenCalled();
        expect(screen.queryByTestId('ledger-balance-stale')).toBeNull();
    });
});

describe('the Credit line gift after the node took it (the same rule as Send)', () => {
    it('a balance read after it that fails leaves "✓ Given!", never a refusal', async () => {
        await openWallet();
        fireEvent.click(await screen.findByRole('button', { name: /Send Beans/ }));
        fireEvent.click(await screen.findByTestId('send-kind-credit'));
        fireEvent.click(screen.getByRole('button', { name: /Select recipient/ }));
        fireEvent.click(await screen.findByText('Dana'));
        fireEvent.change(screen.getByLabelText('Credit line to give'), { target: { value: '50' } });
        vi.mocked(getBalance).mockRejectedValue(new Error('503'));
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Give credit line' })); });
        await settle();
        expect(screen.getByTestId('credit-gift-note')).toHaveTextContent('✓ Given!');
        expect(screen.getByTestId('credit-gift-note')).toHaveAttribute('role', 'status');
        expect(screen.queryByText('Failed to load balance')).toBeNull();
    });
});

describe('no balance read is never 0 Beans (owed web walk, 25 Dec 2026, Also seen 1)', () => {
    // [what the balance read answers] → the big figure, and what Send says. A member offline at open held 9.85 and had a
    // completed trade: the page read "+0B" and "🔒 Send Beans (needs 1 completed trade)", with a pink box saying the same.
    const cases: Array<{ name: string; read: 'fails' | number; earned: number; figure: string; send: RegExp; unreadCard: boolean; why?: string }> = [
        { name: 'offline at open: a dash, Send waits with no reason', read: 'fails', earned: 200, figure: '—', send: /^Send Beans$/, unreadCard: true },
        { name: 'read: 9.85 held and a trade done', read: 985, earned: 200, figure: '+9.85', send: /Send Beans/, unreadCard: false },
        { name: 'read: nothing held, no trade yet (the lock is true)', read: 0, earned: 0, figure: '0', send: /^Send Beans$/, unreadCard: false, why: 'You can send Beans after your first trade in the Market.' },
    ];
    for (const c of cases) {
        it(c.name, async () => {
            if (c.read === 'fails') vi.mocked(getBalance).mockRejectedValue(new TypeError('Failed to fetch'));
            else vi.mocked(getBalance).mockResolvedValue({ ...balanceOf(c.read), earnedCredit_c: c.earned });
            vi.mocked(request).mockImplementation(async () => { throw Object.assign(new Error('not found'), { status: 404 }); });
            await openWallet();
            await waitFor(() => expect(screen.queryByTestId('credit-card-reading')).toBeNull());
            expect(screen.getByTestId('ledger-balance').textContent).toBe(c.figure);
            if (c.read === 'fails') {
                expect(screen.getByTestId('ledger-balance').textContent).not.toMatch(/\d/);
                // One line says it, where the balance is, with Try again: never a second pink box saying the same.
                expect(screen.queryByText('Failed to load balance')).toBeNull();
            }
            expect(!!screen.queryByTestId('credit-card-unread')).toBe(c.unreadCard);
            const send = screen.getByTestId('ledger-send');
            expect(send.textContent?.trim()).toMatch(c.send);
            // Why it waits is one line under it: never for a standing that was not read, and never while it can send.
            expect(screen.queryByTestId('ledger-send-why')?.textContent ?? null).toBe(c.why ?? null);
            expect((send as HTMLButtonElement).disabled).toBe(c.read === 'fails' || !!c.why);
        });
    }
});

describe('a received row reads what arrived (owed web walk, 25 Dec 2026, Also seen 3)', () => {
    it('a "+1 trust payout" that brought 0.99 reads +0.99 with its fee in small words; a send reads what left', async () => {
        const PAYOUT = { id: 'payout', from: 'escrow_deal-1', to: 'viewer-pubkey', amount_c: 100, fee_c: 1, memo: 'trust payout', timestamp: '2026-12-25T01:18:00.000Z' };
        const SENT = { id: 'sent', from: 'viewer-pubkey', to: DANA, amount_c: 50, fee_c: 0, memo: 'walk test', timestamp: '2026-12-25T01:19:00.000Z' };
        vi.mocked(getTransactions).mockResolvedValue([SENT, PAYOUT] as any);
        vi.mocked(getBalance).mockResolvedValue(balanceOf(49));
        await openWallet();
        // The payout's row, by its name: a hold's row with no deal held reads "Market deal", with no line from the node's note.
        await screen.findByText('Market deal');
        // Each row's figure (a <p> beside its note); the big balance above is a <span>.
        const rows = Array.from(document.querySelectorAll('p.text-lg.font-mono')).map(n => n.textContent?.replace(/\s+/g, ' ').trim());
        expect(rows).toEqual(['−0.50 Beans', '+0.99 Beans']);
        expect(screen.getAllByTestId('ledger-row-fee').map(n => n.textContent)).toEqual(['0.01 fee to the Commons']);
        // The fee is a line of its own under the row, never in the figure's column, where its words took the note's width and
        // wrapped it to four short lines at 320 px (re-walk of 26 Dec 2026, Also seen 5).
        const fee = screen.getByTestId('ledger-row-fee');
        expect(fee).toHaveClass('basis-full');
        expect(fee.parentElement).toHaveClass('flex-wrap');
        expect(fee.parentElement?.contains(screen.getByText('Market deal'))).toBe(true);
    });
});

describe('an unread standing is never 0 and never a level (re-walk of 26 Dec 2026, Also seen 1)', () => {
    // Offline at open the trust card read "Level 1 of 4 · credit line 0 Beans · 200 more trust to 🏠 Resident" and the Wallet
    // tiles "Credit line 0 · ≈ 0.0 hrs capacity" and "Commons Pool 0" beside the dash, for a member holding a credit line of
    // 3.83; a Steward would have read as a Newcomer. [the figure, how it is read] → unread, and read as a Steward.
    const STEWARD = { balance_c: 985, earnedCredit_c: 70000, floor_c: -383, commonsBalance_c: 16, tier: { name: 'Steward' }, tierCredit_c: 70000,
        qualifiedValue: 12000, avgRating: 4.5, reviewCount: 2, trustStats: { uniquePartners: 3 }, callsign: 'Visitor' } as any;
    const text = (id: string) => screen.queryByTestId(id)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const LEVELS: Array<[string, () => string | null, string | null, string | null]> = [
        ['the header badge', () => text('ledger-level-badge'), null, '🏛️Steward'],
        ["the trust card's level", () => text('ledger-level-name'), '—', 'Steward'],
        ["the trust card's line", () => text('ledger-level-line'), null, 'Level 3 of 4'],
        ['the trust points', () => text('ledger-trust-points'), null, '700 trust points'],
        ['the way to the next level', () => text('ledger-trust-to-go'), null, '700 more to ⛰️ Elder'],
        ['"You are here"', () => text('level-here'), null, 'You are here'],
        ['the next level card', () => screen.queryByText(/^To reach/)?.textContent ?? null, null, 'To reach ⛰️ Elder'],
        ['the trust builders', () => text('ledger-trust-builders')?.replace(/Trust points grow quickly.*$/, '') ?? null,
            'What builds your trust pointsTraded in the Market—People you have traded with—Your reviews—', null],
    ];
    const TILES: Array<[string, string, string | null, string]> = [
        ['the Credit line tile', 'ledger-tile-credit-line', '— Beans', '3.83 Beans'],
        ['its size in help', 'ledger-tile-hours', null, 'about 5 minutes of help'],
        ['the Commons tile', 'ledger-tile-commons', '— Beans', '0.16 Beans'],
    ];
    // The whole page, less the one place that lists every level by name as a catalogue (the four levels),
    // names no level while the standing is unread: a level claimed anywhere else (a header, a card, a line added later) fails
    // here, not only the ones listed above (deciding review of #3475, which found the phone's header chip so).
    const LEVEL_NAME = /Newcomer|Resident|Steward|Elder/;
    const claims = () => {
        const copy = document.body.cloneNode(true) as HTMLElement;
        for (const id of ['levels-list']) copy.querySelector(`[data-testid="${id}"]`)?.remove();
        return copy.textContent ?? '';
    };
    for (const read of ['unread', 'read'] as const) {
        it(`${read === 'unread' ? 'offline at open: every figure a dash, no level claimed anywhere on the page' : 'read as a Steward: every figure is the node\'s'}`, async () => {
            if (read === 'unread') vi.mocked(getBalance).mockRejectedValue(new TypeError('Failed to fetch'));
            else vi.mocked(getBalance).mockResolvedValue(STEWARD);
            vi.mocked(request).mockImplementation(async () => { throw Object.assign(new Error('not found'), { status: 404 }); });
            render(<LedgerPage identity={identity} isMember={true} />);
            await waitFor(() => expect(getMembers).toHaveBeenCalled());
            await waitFor(() => expect(screen.queryByTestId('credit-card-reading')).toBeNull());
            fireEvent.click(screen.getByRole('button', { name: /Levels/ }));
            for (const [what, get, unread, steward] of LEVELS) {
                const got = get();
                if (read === 'unread') expect(got, what).toBe(unread);
                else if (steward !== null) expect(got, what).toBe(steward);
            }
            expect(screen.queryByTestId('levels-list'), 'the list is drawn (so the whole-page check is not vacuous)').toBeTruthy();
            if (read === 'unread') {
                expect(screen.queryByText(/more to /)).toBeNull();
                expect(text('ledger-trust-card')).not.toMatch(/Newcomer|credit line \d|\b0 Beans/);
                expect(claims(), 'the Levels tab, outside the list of levels').not.toMatch(LEVEL_NAME);
            } else {
                expect(claims(), 'the Levels tab claims the level read').toMatch(/Steward/);
            }
            fireEvent.click(screen.getByRole('button', { name: /Wallet/ }));
            for (const [what, id, unread, steward] of TILES) expect(text(id), what).toBe(read === 'unread' ? unread : steward);
            if (read === 'unread') expect(claims(), 'the Wallet tab').not.toMatch(LEVEL_NAME);
            else expect(text('ledger-level-badge'), 'the header badge stays on the Wallet tab').toBe('🏛️Steward');
        });
    }
});

describe('How Beans work at the Wallet\'s foot (DESIGN-money-words §2.5)', () => {
    it('is a quiet door, shut until tapped; "More in the guide ›" opens the guide\'s page', async () => {
        const onNavigate = vi.fn();
        render(<LedgerPage identity={identity} isMember={true} onNavigate={onNavigate} />);
        await waitFor(() => expect(getMembers).toHaveBeenCalled());
        fireEvent.click(await screen.findByRole('button', { name: /Wallet/ }));
        const door = await screen.findByTestId('ledger-how-beans');
        expect(door).toHaveTextContent('How Beans work ›');
        expect(screen.queryByTestId('how-beans-sheet')).toBeNull();
        fireEvent.click(door);
        const sheet = screen.getByRole('dialog', { name: 'How Beans work' });
        expect(within(sheet).getByTestId('how-beans-held')).toHaveTextContent("Held in trust.In a deal, the buyer's Beans are held in trust");
        fireEvent.click(screen.getByTestId('how-beans-more'));
        expect(onNavigate).toHaveBeenCalledWith('guide', 'how-it-works');
        expect(screen.queryByTestId('how-beans-sheet')).toBeNull();
    });

    it.each([
        ['deals off: no "Held in trust."', { beans: true, escrow: false }, true],
        ['Beans off: no door', { beans: false, escrow: false }, false],
    ])('%s', async (_what, features, offered) => {
        vi.mocked(communityInfoOnce).mockResolvedValue({ profile: 'local', features } as any);
        await openWallet();
        if (!offered) {
            await waitFor(() => expect(getTransactions).toHaveBeenCalled());
            await settle();
            expect(screen.queryByTestId('ledger-how-beans')).toBeNull();
            return;
        }
        fireEvent.click(await screen.findByTestId('ledger-how-beans'));
        expect(screen.queryByTestId('how-beans-held')).toBeNull();
        expect(screen.getByTestId('how-beans-offer')).toBeInTheDocument();
    });
});

describe('the hours under the credit line are worked from the credit line, never the balance (sweep W17, 23 Dec 2026)', () => {
    // At 40 Beans an hour. [the balance, the floor the node sends] → the line under the Credit line tile.
    const cases: Array<[number, number, string | null]> = [
        [0, -2500, 'about 40 minutes of help'],
        [-2000, -2500, 'about 40 minutes of help'],
        [99900, -2500, 'about 40 minutes of help'],
        [99900, 0, null],
        [0, -50000, 'about 13 hours of help'],
    ];
    for (const [balance_c, floor_c, want] of cases) {
        it(`balance ${balance_c}, floor ${floor_c}: ${want ?? 'no line'}`, async () => {
            vi.mocked(getBalance).mockResolvedValue({ ...balanceOf(balance_c), floor_c });
            await openWallet();
            await waitFor(() => expect(screen.getByTestId('ledger-tile-credit-line')).not.toHaveTextContent('—'));
            expect(screen.queryByTestId('ledger-tile-hours')?.textContent ?? null).toBe(want);
        });
    }
});
