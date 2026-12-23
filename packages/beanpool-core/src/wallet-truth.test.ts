/**
 * The Wallet's one rule for both apps (bug sweep 23 Dec 2026, B2): a failed read is never "No transactions yet", and a send the
 * node took says so, with its amount and who it went to.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { walletListView, walletBalanceView, sentLine, WALLET_TRUTH_WORDS } from './wallet-truth.js';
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
