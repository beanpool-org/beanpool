// @vitest-environment jsdom
/**
 * A payment whose answer was lost holds its form until the node has been read again (walk of 26 Dec 2026, "Also seen" 2;
 * utils/payment-hold.ts). The class: every write that moves Beans or credit line with no payment id (the Wallet's Send and
 * Credit line gift, a pledge, a sweep), whose screens payment-lost-answer.test.ts lists.
 * - each form's read of the node → went / not there / no answer (one table over all four);
 * - the hold itself: off while it reads; went and not there let it go; no answer keeps it off with Check again;
 * - every screen that calls one of those writes holds its form on a lost answer, and its pay button is off while held
 *   (read from source, the same table as payment-lost-answer.test.ts, so a new caller fails here too).
 * The Send and the gift are rendered for real in ledger-wallet-truth.test.ts and ledger-credit-gift.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
    COMMONS_ACCOUNT, HOLD_CLOCK_SLACK_MS, giftInOffer, sweepInLedger, transferInRows, usePaymentHold,
    type HeldTransfer, type HoldRead, type PaymentHold,
} from '../payment-hold';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const ME = 'a'.repeat(64);
const MIA = 'b'.repeat(64);
const PROJECT = 'c'.repeat(64);
const PRESSED = Date.parse('2026-12-26T10:00:00.000Z');
const at = (msFromPress: number) => new Date(PRESSED + msFromPress).toISOString();

describe("each form's read of the node: went, not there, or no answer", () => {
    const send: HeldTransfer = { from: ME, to: [MIA], amount_c: 100, pressedAt: PRESSED, seen: new Set(['old-1']) };
    const pledge: HeldTransfer = { from: ME, to: [`escrow_${PROJECT}`, PROJECT], amount_c: 2500, pressedAt: PRESSED, seen: new Set() };
    const row = (o: Record<string, unknown>) => ({ id: 'new-1', from_pubkey: ME, to_pubkey: MIA, amount_c: 100, timestamp: at(2_000), ...o });

    // [form, what the node answered, what it means]
    const rows: Array<[string, () => HoldRead, HoldRead]> = [
        // Send (the Wallet's Send Beans): the member's latest transactions.
        ['Send: no answer', () => transferInRows(send, null), 'unread'],
        ['Send: its row, new since the press', () => transferInRows(send, [row({})]), 'went'],
        ['Send: its row, named the old way (from, to)', () => transferInRows(send, [{ id: 'new-1', from: ME, to: MIA, amount_c: 100, timestamp: at(1_000) }]), 'went'],
        ['Send: its row stamped by a node clock a few minutes behind', () => transferInRows(send, [row({ timestamp: at(-4 * 60_000) })]), 'went'],
        ['Send: its row with no stamp', () => transferInRows(send, [row({ timestamp: null })]), 'went'],
        ['Send: an empty list', () => transferInRows(send, []), 'notThere'],
        ['Send: the same payment the copy already held (an earlier one)', () => transferInRows(send, [row({ id: 'old-1' })]), 'notThere'],
        ['Send: the same amount to someone else', () => transferInRows(send, [row({ to_pubkey: PROJECT })]), 'notThere'],
        ['Send: another amount to them', () => transferInRows(send, [row({ amount_c: 1000 })]), 'notThere'],
        ['Send: a payment to the member, not from them', () => transferInRows(send, [row({ from_pubkey: MIA, to_pubkey: ME })]), 'notThere'],
        ['Send: one stamped well before the press', () => transferInRows(send, [row({ timestamp: at(-HOLD_CLOCK_SLACK_MS - 1) })]), 'notThere'],
        // Pledge: the member's row to the project's escrow (the node's pledgeToProject).
        ['pledge: no answer', () => transferInRows(pledge, null), 'unread'],
        ['pledge: the row to the project\'s escrow', () => transferInRows(pledge, [row({ to_pubkey: `escrow_${PROJECT}`, amount_c: 2500 })]), 'went'],
        ['pledge: no such row', () => transferInRows(pledge, [row({})]), 'notThere'],
        // Credit line gift: the giver's room fell by the gift.
        ['gift: no answer', () => giftInOffer(10_000, 500, null), 'unread'],
        ['gift: the room fell by the gift', () => giftInOffer(10_000, 500, { room: 9_500 }), 'went'],
        ['gift: the room fell by more (another gift of theirs too)', () => giftInOffer(10_000, 500, { room: 9_000 }), 'went'],
        ['gift: the room is as it was', () => giftInOffer(10_000, 500, { room: 10_000 }), 'notThere'],
        // Sweep: a spend of the amount to the Commons on the enterprise's ledger.
        ['sweep: no answer', () => sweepInLedger({ amount_c: 4000, pressedAt: PRESSED }, null), 'unread'],
        ['sweep: its spend to the Commons', () => sweepInLedger({ amount_c: 4000, pressedAt: PRESSED }, [{ id: 's', direction: 'spend', amount_c: 4000, counterparty: COMMONS_ACCOUNT, timestamp: at(500) }]), 'went'],
        ['sweep: a spend of the amount to someone else', () => sweepInLedger({ amount_c: 4000, pressedAt: PRESSED }, [{ id: 's', direction: 'spend', amount_c: 4000, counterparty: MIA, timestamp: at(500) }]), 'notThere'],
        ['sweep: income of the amount', () => sweepInLedger({ amount_c: 4000, pressedAt: PRESSED }, [{ id: 's', direction: 'income', amount_c: 4000, counterparty: COMMONS_ACCOUNT, timestamp: at(500) }]), 'notThere'],
        ['sweep: an older sweep', () => sweepInLedger({ amount_c: 4000, pressedAt: PRESSED }, [{ id: 's', direction: 'spend', amount_c: 4000, counterparty: COMMONS_ACCOUNT, timestamp: at(-HOLD_CLOCK_SLACK_MS - 1) }]), 'notThere'],
        ['sweep: an empty ledger', () => sweepInLedger({ amount_c: 4000, pressedAt: PRESSED }, []), 'notThere'],
    ];
    it.each(rows)('%s', (_form, read, want) => {
        expect(read()).toBe(want);
    });
});

describe('the hold: off while it reads, let go by went or not there, kept with Check again by no answer', () => {
    let host: HTMLDivElement;
    let root: Root;
    let hold: PaymentHold;
    function Probe() { hold = usePaymentHold(); return null; }
    beforeEach(async () => {
        host = document.createElement('div');
        document.body.appendChild(host);
        root = createRoot(host);
        await act(async () => { root.render(createElement(Probe) as any); });
    });
    afterEach(() => { act(() => root.unmount()); host.remove(); });
    const flush = async () => { for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve(); }); };

    // [the read's answers, in turn] → after each: [held, phase], and what was said at the end.
    const cases: Array<[string, HoldRead[], Array<[boolean, string | null]>, 'went' | 'notThere' | null]> = [
        ['went at once', ['went'], [[false, null]], 'went'],
        ['not there at once', ['notThere'], [[false, null]], 'notThere'],
        ['no answer, then Check again finds it', ['unread', 'went'], [[true, 'unread'], [false, null]], 'went'],
        ['no answer twice, then Check again: not there', ['unread', 'unread', 'notThere'], [[true, 'unread'], [true, 'unread'], [false, null]], 'notThere'],
    ];
    for (const [name, answers, after, said] of cases) {
        it(name, async () => {
            const queue = [...answers];
            let settled: string | null = null;
            let release: (() => void) | null = null;
            const read = () => new Promise<HoldRead>((resolve) => { const next = queue.shift()!; release = () => resolve(next); });
            await act(async () => { hold.hold(read, { went: () => { settled = 'went'; }, notThere: () => { settled = 'notThere'; } }); });
            for (let i = 0; i < after.length; i++) {
                // While the node is read: held, "checking".
                expect(hold.held).toBe(true);
                expect(hold.phase).toBe('checking');
                await act(async () => { release!(); });
                await flush();
                expect([hold.held, hold.phase]).toEqual(after[i]);
                if (hold.phase === 'unread') await act(async () => { hold.checkAgain(); });
            }
            expect(settled).toBe(said);
        });
    }

    it('a read that throws is no answer: the hold stays, with Check again', async () => {
        await act(async () => { hold.hold(() => Promise.reject(new Error('Could not reach the node.')), { went() {}, notThere() {} }); });
        await flush();
        expect([hold.held, hold.phase]).toEqual([true, 'unread']);
    });

    it('Check again while a read is out asks nothing more', async () => {
        let reads = 0;
        await act(async () => { hold.hold(() => { reads++; return new Promise<HoldRead>(() => {}); }, { went() {}, notThere() {} }); });
        await act(async () => { hold.checkAgain(); hold.checkAgain(); });
        expect(reads).toBe(1);
    });
});

describe('every screen that calls a write that moves Beans with no payment id holds its form on a lost answer', () => {
    const ROOT = path.resolve(__dirname, '../..');
    const source = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
    // payment-lost-answer.test.ts's table: [screen, write, its hold, its pay button's testID].
    const TABLE: Array<[string, string, string, string]> = [
        ['app/(tabs)/ledger.tsx', 'giveCreditLine', 'payHold', 'send-confirm'],
        ['app/(tabs)/ledger.tsx', 'sendTransfer', 'payHold', 'send-confirm'],
        ['app/treasury-detail.tsx', 'treasuryPledge', 'pledgeHold', 'pledge-confirm'],
        ['app/treasury-manage.tsx', 'treasurySweep', 'sweepHold', 'sweep-confirm'],
    ];
    it.each(TABLE)('%s: %s holds its form (%s) and its button is off while held', (file, fn, hold, button) => {
        const src = source(file);
        expect(src).toContain(`const ${hold} = usePaymentHold();`);
        const call = src.indexOf(`await ${fn}(`);
        const caught = src.indexOf('} catch', call);
        const done = src.indexOf('} finally', caught);
        const catchBlock = src.slice(caught, done);
        // A lost answer holds, before any other words are set; everything else keeps its words (paymentFailedWords).
        expect(catchBlock).toMatch(new RegExp(`paymentAnswerLost\\(e\\)\\)? ?\\{\\s*(?:\\/\\/[^\\n]*\\n\\s*)*${hold}\\.hold\\(`));
        expect(catchBlock.indexOf(`${hold}.hold(`)).toBeLessThan(catchBlock.indexOf('paymentFailedWords('));
        // The pay button: off while held, on the press and in what it tells a screen reader.
        const at = src.indexOf(`testID="${button}"`);
        expect(at, 'its button').toBeGreaterThan(0);
        const open = src.lastIndexOf('<Pressable', at);
        const tag = src.slice(open, src.indexOf('>', at) + 1);
        if (button === 'send-confirm') {
            // The Send form works its off out once, above the button.
            expect(src).toMatch(/const off = sending \|\| payHold\.held \|\|/);
            expect(tag).toContain('disabled={off}');
        } else {
            expect(tag).toMatch(new RegExp(`disabled=\\{[^}]*${hold}\\.held`));
        }
        // A press that slips past (a fast double tap) is refused in the handler too.
        expect(src).toContain(`if (${hold}.held) return;`);
        // And the held lines are drawn from the hold.
        expect(src).toContain(`<PaymentHeld phase={${hold}.phase} onCheckAgain={${hold}.checkAgain}`);
    });
});
