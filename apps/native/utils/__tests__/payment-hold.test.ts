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
    COMMONS_ACCOUNT, HOLD_CLOCK_SLACK_MS, giftInOffer, offerAfterGift, rowIds, sweepInLedger, transferInRows, usePaymentHold,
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
        ['sweep: the spend an earlier read handed this screen (a sweep held, then found)', () => sweepInLedger({ amount_c: 4000, pressedAt: PRESSED, seen: new Set(['s']) }, [{ id: 's', direction: 'spend', amount_c: 4000, counterparty: COMMONS_ACCOUNT, timestamp: at(-500) }]), 'notThere'],
        ['sweep: a new spend beside one read before', () => sweepInLedger({ amount_c: 4000, pressedAt: PRESSED, seen: new Set(['s']) }, [{ id: 's', direction: 'spend', amount_c: 4000, counterparty: COMMONS_ACCOUNT, timestamp: at(-500) }, { id: 's2', direction: 'spend', amount_c: 4000, counterparty: COMMONS_ACCOUNT, timestamp: at(500) }]), 'went'],
    ];
    it.each(rows)('%s', (_form, read, want) => {
        expect(read()).toBe(want);
    });
});

// The class of review of #3476 (ledger.tsx:653): a held payment's "before" must be from after every earlier payment of the
// screen, or an earlier payment of the same amount reads as the held one, and a payment that never went says it went. Each
// row: two payments in turn, the first gone, the second's answer lost and NOT gone; what the second's read says.
describe('a second payment held after a first one that went: the first never reads as the second', () => {
    const OFFER = { offered: true, max: 10_000, room: 10_000, canGive: 10_000, why: null };
    // [the way, the second's read] → never 'went': the second payment did not go.
    const rows: Array<[string, () => HoldRead]> = [
        // Gift: the room before the second gift is the node's figure after the first (its answer's room), not the old read.
        ['gift: the first answered (room from its answer)', () => giftInOffer(offerAfterGift(OFFER, { amount: 1000, room: 9_000, canGive: 9_000 })!.room, 500, { room: 9_000 })],
        ['gift: the first held, then found (room from that read)', () => giftInOffer({ ...OFFER, room: 9_000 }.room, 500, { room: 9_000 })],
        // Send: the first's row is among the rows the screen was handed before the second press (its answer, or its read).
        ['Send: the first answered (its answer\'s row)', () => {
            const seen = new Set(rowIds([{ id: 'first' }]));
            return transferInRows({ from: ME, to: [MIA], amount_c: 100, pressedAt: PRESSED, seen }, [{ id: 'first', from_pubkey: ME, to_pubkey: MIA, amount_c: 100, timestamp: at(-30_000) }]);
        }],
        ['Send: the first held, then found (the rows its read was handed)', () => {
            const seen = new Set(rowIds([{ id: 'first', from_pubkey: ME, to_pubkey: MIA, amount_c: 100 }, { id: 'older' }]));
            return transferInRows({ from: ME, to: [MIA], amount_c: 100, pressedAt: PRESSED, seen }, [{ id: 'first', from_pubkey: ME, to_pubkey: MIA, amount_c: 100, timestamp: at(-30_000) }]);
        }],
        // Pledge: the first's answer names its row ({ txId }); the copy never holds a pledge's row.
        ['pledge: the first answered (its txId)', () => transferInRows({ from: ME, to: [`escrow_${PROJECT}`, PROJECT], amount_c: 2500, pressedAt: PRESSED, seen: new Set(['tx-first']) }, [{ id: 'tx-first', from_pubkey: ME, to_pubkey: `escrow_${PROJECT}`, amount_c: 2500, timestamp: at(-30_000) }])],
        // Sweep: the first held, then found (the entries its read was handed).
        ['sweep: the first held, then found', () => sweepInLedger({ amount_c: 4000, pressedAt: PRESSED, seen: new Set(['sweep-first']) }, [{ id: 'sweep-first', direction: 'spend', amount_c: 4000, counterparty: COMMONS_ACCOUNT, timestamp: at(-30_000) }])],
    ];
    it.each(rows)('%s', (_way, read) => {
        expect(read()).toBe('notThere');
    });

    // The offer after a gift's answer: the node's figures when they are whole hundredths; otherwise nothing to give until
    // the node is read again (never a room from before the gift).
    const offers: Array<[string, unknown, { room: number; canGive: number } | null]> = [
        ['the node\'s answer', { amount: 1000, room: 9_000, canGive: 8_000 }, { room: 9_000, canGive: 8_000 }],
        ['all of it given', { amount: 10_000, room: 0, canGive: 0 }, { room: 0, canGive: 0 }],
        ['a figure that isn\'t whole hundredths', { amount: 1000, room: 90.5, canGive: 90 }, { room: 10_000, canGive: 0 }],
        ['a figure as a string', { amount: 1000, room: '9000', canGive: 9000 }, { room: 10_000, canGive: 0 }],
        ['no figures (an older node)', { success: true }, { room: 10_000, canGive: 0 }],
        ['no answer body', null, { room: 10_000, canGive: 0 }],
    ];
    it.each(offers)('the offer after a gift: %s', (_way, answer, want) => {
        const after = offerAfterGift(OFFER, answer);
        expect(after && { room: after.room, canGive: after.canGive }).toEqual(want);
        expect(after?.offered).toBe(true);
    });
    it('no offer held: none after either', () => {
        expect(offerAfterGift(null, { room: 1, canGive: 1 })).toBeNull();
    });
    it('rowIds: only string ids, from rows that are objects', () => {
        expect(rowIds([{ id: 'a' }, { id: 7 }, null, 'b', { id: '' }, { id: 'c', x: 1 }])).toEqual(['a', 'c']);
        expect(rowIds(null)).toEqual([]);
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

    it('the rows a screen was handed: kept for every later press, never for a press taken before them', async () => {
        const atFirstPress = hold.seenNow();
        hold.noteSeen([{ id: 'r1' }, { id: 'r2' }, { nope: true }]);
        hold.noteSeen(null);
        const atSecondPress = hold.seenNow();
        hold.noteSeen([{ id: 'r3' }]);
        expect([...atFirstPress]).toEqual([]);
        expect([...atSecondPress].sort()).toEqual(['r1', 'r2']);
        expect([...hold.seenNow()].sort()).toEqual(['r1', 'r2', 'r3']);
    });

    // Review of #3477 (the web's TreasuryDetailPage.tsx:598): a press counts only rows the form knows, and it knows them all
    // only once a read of the member's own rows has answered that began after its last lost answer (core FormRows). Until
    // then a press reads them first. [the case, what happens in turn, whether the rows are known after it]
    type Step = (h: PaymentHold, later: Array<(rows: unknown[] | null) => void>) => Promise<unknown> | void;
    const readNow = (rows: unknown[] | null): Step => (h) => h.readOwnRows(() => Promise.resolve(rows));
    // A read that begins now and answers when the case says: `answers(n, rows)`, the n-th read begun (from 0).
    const readBegins: Step = (h, later) => { void h.readOwnRows(() => new Promise((resolve) => { later.push(resolve); })); };
    const answers = (n: number, rows: unknown[] | null): Step => (_h, later) => { later[n](rows); };
    const lostAnswer: Step = (h) => { h.hold(() => new Promise<HoldRead>(() => {}), { went() {}, notThere() {} }); };
    const KNOWN: Array<[string, Step[], boolean]> = [
        ['a form as it opens (a page loaded again, a new tab, a screen after a restart): nothing known', [], false],
        ['its read of the member\'s rows answered', [readNow([{ id: 'r1' }])], true],
        ['its read answered with none: the member has no rows, all known', [readNow([])], true],
        ['its read got no answer', [readNow(null)], false],
        ['its read threw', [(h) => h.readOwnRows(() => Promise.reject(new Error('Network request failed')))], false],
        ['known, then a payment\'s answer naming its row', [readNow([]), (h) => h.answered({ id: 'tx-1' })], true],
        ['known, then a payment\'s answer naming no row', [readNow([]), (h) => h.answered({ success: true })], false],
        ['known, then a lost answer', [readNow([]), lostAnswer], false],
        ['a lost answer, then a read that began after it answered', [readNow([]), lostAnswer, readNow([])], true],
        ['a read began, a lost answer came, then that read answered: it may not hold the lost payment', [readBegins, lostAnswer, answers(0, [{ id: 'r1' }])], false],
        ['the same, with a read begun after the lost answer still out', [readBegins, lostAnswer, readBegins, answers(0, [])], false],
        ['the same, then the read begun after the lost answer answered', [readBegins, lostAnswer, readBegins, answers(0, []), answers(1, [])], true],
        ['a read begun after the lost answer answered, then the one begun before it: still known', [readBegins, lostAnswer, readBegins, answers(1, []), answers(0, [])], true],
    ];
    it.each(KNOWN)('known: %s', async (_case, steps, want) => {
        const later: Array<(rows: unknown[] | null) => void> = [];
        for (const step of steps) {
            await act(async () => { await step(hold, later); });
            await flush();
        }
        expect(hold.rowsKnown()).toBe(want);
    });

    it('every row a read hands back is kept, known or not, and a payment\'s own row with it', async () => {
        await act(async () => { await hold.readOwnRows(() => Promise.resolve([{ id: 'r1' }, { nope: true }])); });
        const atPress = hold.seenNow();
        await act(async () => { hold.answered({ id: 'tx-1' }); hold.answered(null); });
        expect([...atPress]).toEqual(['r1']);
        expect([...hold.seenNow()].sort()).toEqual(['r1', 'tx-1']);
    });

    it('the rows are the form\'s own: a form opened again starts knowing none of them', async () => {
        await act(async () => { await hold.readOwnRows(() => Promise.resolve([{ id: 'r1' }])); });
        expect(hold.rowsKnown()).toBe(true);
        act(() => root.unmount());
        root = createRoot(host);
        await act(async () => { root.render(createElement(Probe) as any); });
        expect(hold.rowsKnown()).toBe(false);
        expect([...hold.seenNow()]).toEqual([]);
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
        // Its "before" is from after every earlier payment of the screen (review of #3476, ledger.tsx:653): a gift's room is
        // the node's figure from the last gift's answer or read; every other form takes the rows the screen was handed at
        // the press, and keeps the rows each read hands it.
        const handler = src.slice(src.lastIndexOf(`if (${hold}.held) return;`, call), done);
        if (fn === 'giveCreditLine') {
            expect(handler).toMatch(/setGiftOffer\(\(offer\) => offerAfterGift\(offer, answer\)\)/);
            expect(handler).toMatch(/if \(after && seq === giftOfferSeq\.current\) setGiftOffer\(after\)/);
        } else if (fn === 'treasurySweep') {
            expect(handler).toContain(`${hold}.seenNow()`);
            expect(handler).toMatch(new RegExp(`${hold}\\.noteSeen\\(entries\\)`));
        } else {
            // A Send or a pledge (review of #3477, the web's TreasuryDetailPage.tsx:598): before its press takes the rows the
            // form was handed, every row of the member's from before it is known, or read now (core FormRows); its answer's
            // row is kept, and the hold's read is a read of the member's own rows.
            const press = handler.slice(0, handler.indexOf(`await ${fn}(`));
            const known = press.indexOf(`if (!${hold}.rowsKnown())`) >= 0 ? press.indexOf(`if (!${hold}.rowsKnown())`) : press.indexOf(`if (!${hold}.rowsKnown() &&`);
            expect(known, 'the press checks the rows are known').toBeGreaterThan(-1);
            expect(press.indexOf(`${hold}.readOwnRows(() => readNodeTransactions(`, known), 'and reads them if not').toBeGreaterThan(known);
            expect(press.indexOf(`${hold}.seenNow()`), 'before it takes the rows seen').toBeGreaterThan(known);
            expect(handler).toMatch(new RegExp(`${hold}\\.answered\\(`));
            expect(catchBlock).toMatch(new RegExp(`${hold}\\.readOwnRows\\(\\(\\) => readNodeTransactions\\(`));
            // And the form reads them as it opens: the Wallet through its list read, a project's page once its form shows.
            if (fn === 'sendTransfer') expect(src).toContain('onNodeRows: payHold.ownRowsReading()');
            else expect(src).toMatch(/if \(!pledgeFormShows \|\| !myPubkey \|\| pledgerRowsKnown\(\)\) return;\s*void readPledgerRows\(\(\) => readNodeTransactions\(myPubkey\)\);/);
        }
    });
});
