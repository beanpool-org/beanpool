/**
 * The Wallet's one rule for both apps (bug sweep 23 Dec 2026, B2): a failed read is never "No transactions yet", and a send the
 * node took says so, with its amount and who it went to.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { walletListView, walletBalanceView, sentLine, WALLET_TRUTH_WORDS, walletFigure, WALLET_NO_FIGURE, walletSendGate, walletSendPill, walletRowAmount, walletRowFeeLine, standingFigure, creditLineOf } from './wallet-truth.js';
import { setLanguage, t } from './words.js';

const ROW = { id: 'tx1' };

describe('walletListView: every case of what is held and whether the latest read failed', () => {
    // [what is held, latest read failed] → what the list draws. "empty" is the app's "No transactions yet".
    const cases: Array<[string, readonly unknown[] | null, boolean, { rows: boolean; failed: boolean; empty: boolean; waiting: boolean }]> = [
        ['not read yet', null, false, { rows: false, failed: false, empty: false, waiting: true }],
        ['the first read failed', null, true, { rows: false, failed: true, empty: false, waiting: false }],
        ['read: none', [], false, { rows: false, failed: false, empty: true, waiting: false }],
        ['read none, then a re-read failed', [], true, { rows: false, failed: true, empty: false, waiting: false }],
        ['read: some', [ROW], false, { rows: true, failed: false, empty: false, waiting: false }],
        ['read some, then a re-read failed: kept, and said', [ROW], true, { rows: true, failed: true, empty: false, waiting: false }],
    ];
    for (const [name, rows, failed, want] of cases) {
        it(name, () => expect(walletListView(rows, failed)).toEqual(want));
    }

    it('never says "none" beside a failed read, and never with nothing read', () => {
        for (const rows of [null, [], [ROW]] as const) {
            for (const failed of [false, true]) {
                const v = walletListView(rows, failed);
                if (v.empty) {
                    expect(failed).toBe(false);
                    expect(rows).toEqual([]);
                }
                // Exactly one of: rows, empty, waiting, or failed alone.
                expect([v.rows, v.empty, v.waiting].filter(Boolean).length).toBeLessThanOrEqual(1);
                expect(v.rows || v.empty || v.waiting || v.failed).toBe(true);
            }
        }
    });
});

describe('walletBalanceView: every case of a balance held and whether the latest read failed (review of #3456)', () => {
    // [a balance held, the latest read failed] → what the balance shows.
    const cases: Array<[string, boolean, boolean, ReturnType<typeof walletBalanceView>]> = [
        ['not read yet: the card\'s shape, no figure claimed', false, false, 'reading'],
        ['the first read failed: the card says it couldn\'t be read', false, true, 'unread'],
        ['read: the figure, current', true, false, 'current'],
        ['read, then a re-read failed (after a send): the old figure, said to be old', true, true, 'stale'],
    ];
    for (const [name, held, failed, want] of cases) {
        it(name, () => expect(walletBalanceView(held, failed)).toBe(want));
    }

    it('a failed read is never shown as current, held or not', () => {
        for (const held of [false, true]) {
            expect(walletBalanceView(held, true)).not.toBe('current');
            expect(walletBalanceView(held, true)).not.toBe('reading');
        }
    });
});

describe('sentLine: what the member reads once the node has taken a send', () => {
    afterEach(() => setLanguage('en'));

    it('names the amount, in Beans, and who it went to', () => {
        expect(sentLine(2000, 'Rob')).toBe('✓ Sent 20 Beans to Rob');
        expect(sentLine(1250, 'Dana')).toBe('✓ Sent 12.50 Beans to Dana');
    });

    it('one Bean is a Bean, in English and in a language that draws the two apart (walk of 27 Dec, also seen 2)', () => {
        expect(sentLine(100, 'Rob')).toBe('✓ Sent 1 Bean to Rob');
        expect(sentLine(100)).toBe('✓ Sent 1 Bean');
        expect(sentLine(101, 'Rob')).toBe('✓ Sent 1.01 Beans to Rob');
    });

    it('leaves the name out, never "to undefined", when the app holds none', () => {
        expect(sentLine(500, null)).toBe('✓ Sent 5 Beans');
        expect(sentLine(500, '  ')).toBe('✓ Sent 5 Beans');
        expect(sentLine(500)).toBe('✓ Sent 5 Beans');
    });

    it('its fixed words are keys, in English as written', () => {
        expect(t(WALLET_TRUTH_WORDS.txnsFailed)).toBe("Couldn't load your transactions.");
        expect(t(WALLET_TRUTH_WORDS.tryAgain)).toBe('Try again');
        expect(t(WALLET_TRUTH_WORDS.balanceStale)).toBe("Couldn't update your balance.");
    });
});

describe('walletFigure: no balance read is never 0 Beans (owed web walk, 25 Dec 2026)', () => {
    // [what is held] → the big figure.
    const cases: Array<[string, number | null | undefined, string]> = [
        ['not read yet', null, WALLET_NO_FIGURE],
        ['its read failed, none held', undefined, WALLET_NO_FIGURE],
        ['a figure that is no number', Number.NaN, WALLET_NO_FIGURE],
        ['read: 9.85 held', 985, '+9.85'],
        ['read: none held', 0, '0'],
        ['read: in credit by 1', -100, '−1'],
    ];
    for (const [name, held, want] of cases) {
        it(name, () => expect(walletFigure(held as number | null)).toBe(want));
    }

    it('a dash is never a figure: no digit in it', () => {
        expect(WALLET_NO_FIGURE).not.toMatch(/\d/);
    });
});

describe('standingFigure and creditLineOf: an unread standing is a dash, never 0 (re-walk of 26 Dec 2026, Also seen 1)', () => {
    // [what was read] → the figure drawn.
    const figures: Array<[unknown, string]> = [
        [null, WALLET_NO_FIGURE], [undefined, WALLET_NO_FIGURE], [Number.NaN, WALLET_NO_FIGURE], [Infinity, WALLET_NO_FIGURE],
        [0, '0'], [383, '3.83'], [16, '0.16'], [50000, '500'],
    ];
    for (const [read, want] of figures) it(`${String(read)} → ${want}`, () => expect(standingFigure(read as number | null)).toBe(want));

    // [the node's floor] → the credit line: a figure, never below zero; null when no floor was read.
    const lines: Array<[unknown, number | null]> = [
        [undefined, null], [null, null], ['-383', null], [Number.NaN, null],
        [0, 0], [-383, 383], [-50000, 50000], [100, 0],
    ];
    for (const [floor, want] of lines) it(`floor ${JSON.stringify(floor)} → ${String(want)}`, () => expect(creditLineOf(floor)).toBe(want));

    it('an unread floor is drawn as the dash, never as a credit line of 0', () => {
        expect(standingFigure(creditLineOf(undefined))).toBe(WALLET_NO_FIGURE);
        expect(standingFigure(creditLineOf(-383))).toBe('3.83');
    });
});

describe('walletSendGate: every case of a standing read, or not', () => {
    // [standing last read] → the gate. Only a standing read can say "needs a trade" or "needs a balance".
    const cases: Array<[string, { balance_c?: unknown; earnedCredit_c?: unknown } | null | undefined, ReturnType<typeof walletSendGate>]> = [
        ['not read', null, 'unread'],
        ['its read failed', undefined, 'unread'],
        ['an answer with no balance in it', { earnedCredit_c: 300 }, 'unread'],
        ['held and traded', { balance_c: 985, earnedCredit_c: 300 }, 'open'],
        ['held, no trade yet', { balance_c: 985, earnedCredit_c: 0 }, 'needsTrade'],
        ['held, no earned figure sent', { balance_c: 985 }, 'needsTrade'],
        ['traded, none held', { balance_c: 0, earnedCredit_c: 300 }, 'needsBalance'],
        ['traded, in credit', { balance_c: -100, earnedCredit_c: 300 }, 'needsBalance'],
        ['nothing held, no trade', { balance_c: 0, earnedCredit_c: 0 }, 'needsTrade'],
    ];
    for (const [name, standing, want] of cases) {
        it(name, () => expect(walletSendGate(standing)).toBe(want));
    }
});

describe('walletSendPill: every gate, with part of the credit line open to give or not (review of #3467)', () => {
    // [gate, giftOpen, what the pill says]. The credit line comes before an unread standing: the press opens its form.
    const cases: Array<[ReturnType<typeof walletSendGate>, boolean, ReturnType<typeof walletSendPill>]> = [
        ['open', false, 'send'],
        ['open', true, 'send'],
        ['unread', false, 'send'],
        ['unread', true, 'gift'],
        ['needsTrade', false, 'needsTrade'],
        ['needsTrade', true, 'gift'],
        ['needsBalance', false, 'needsBalance'],
        ['needsBalance', true, 'gift'],
    ];
    for (const [gate, giftOpen, want] of cases) {
        it(`${gate}, ${giftOpen ? 'part of the credit line open' : 'no credit line to give'}: ${want}`, () => expect(walletSendPill(gate, giftOpen)).toBe(want));
    }
});

describe('walletRowAmount: what a row moved on this member\'s own account', () => {
    // [what, incoming, the node's amount_c, its fee_c] → what the row says, and the fee it names.
    const cases: Array<[string, boolean, number, unknown, { amount_c: number; fee_c: number }]> = [
        ['a trust payout of 1 that brought 0.99', true, 100, 1, { amount_c: 99, fee_c: 1 }],
        ['a payout of 10 that brought 9.85', true, 1000, 15, { amount_c: 985, fee_c: 15 }],
        ['received with no fee (a refund)', true, 100, 0, { amount_c: 100, fee_c: 0 }],
        ['received, no fee sent', true, 100, undefined, { amount_c: 100, fee_c: 0 }],
        ['received, a fee that is no whole hundredth', true, 100, 0.5, { amount_c: 100, fee_c: 0 }],
        ['sent: the whole amount left, whatever the fee', false, 100, 1, { amount_c: 100, fee_c: 0 }],
        ['sent, no fee', false, 50, 0, { amount_c: 50, fee_c: 0 }],
    ];
    for (const [name, incoming, amount, fee, want] of cases) {
        it(name, () => expect(walletRowAmount(incoming, amount, fee)).toEqual(want));
    }

    it("the walk's list adds up to the balance: +1 payout (fee 0.01), −0.50, −0.49 is 0", () => {
        const rows: Array<[boolean, number, number]> = [[true, 100, 1], [false, 50, 0], [false, 49, 0]];
        const sum = rows.reduce((s, [incoming, a, f]) => s + (incoming ? 1 : -1) * walletRowAmount(incoming, a, f).amount_c, 0);
        expect(sum).toBe(0);
    });

    it('the fee line, only with a fee', () => {
        expect(walletRowFeeLine(1)).toBe('0.01 fee to the Commons');
        expect(walletRowFeeLine(15)).toBe('0.15 fee to the Commons');
        expect(walletRowFeeLine(0)).toBeNull();
    });
});
