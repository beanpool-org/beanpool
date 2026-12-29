/**
 * Exactly one Bean reads "1 Bean" (deal-one-bean.test.ts holds a deal's life to it; this holds the rest of core's sentences
 * that take an amount): bills, standing deals, where credit stands, the vouchers block and the weight box. Each takes a whole
 * amount from beansAmount(), so the plural lives in one place.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { billLines } from '../bills.js';
import { madeVoucherWords, makeVoucherBudgetWords } from '../vouchers-block.js';
import { weightTakeUpLine } from '../deal-step.js';
import { standingLines, standingNeedsLine, type StandingDealRow } from '../standing-deal.js';
import { setLanguage, type Catalog } from '../words.js';

/** A "1 Beans" that is one Bean, not the end of 11, 0.01 or 1,001. */
const ONE_BEANS = /(?<![\d.,])1(\.00)? Beans/;
const ONE = 100;
const day = (iso: string) => iso.slice(0, 10);

const short: StandingDealRow = {
    id: 'tx', standingId: 's', standingPhase: 'short', standingUnit: 'month', standingStartsAt: '2026-11-01T00:00:00.000Z',
    standingShortSince: '2026-12-01T00:00:00.000Z', periodNo: 1, standingBeans_c: ONE, standingDueBeans_c: ONE,
    buyerPublicKey: 'payer', sellerPublicKey: 'payee', buyerCallsign: 'Kim', sellerCallsign: 'Rob', postTitle: 'Room',
} as StandingDealRow;
const needs = (me: string, at: string) => standingNeedsLine(short, me, Date.parse(at), day)!.label;

const units = ['week', 'month'] as const;
const each = (name: string, of: (unit: 'week' | 'month') => string): Array<[string, () => string]> =>
    units.map((unit) => [`${name}, ${unit}`, () => of(unit)]);

const TABLE: Array<[string, () => string]> = [
    ['a bill: the amount', () => billLines.amountBeans(ONE)],
    ['a bill: pay', () => billLines.pay(ONE)],
    ['a bill: confirm', () => billLines.payConfirmTitle('Ann', ONE)],
    ['a bill: from what you hold', () => billLines.holds(ONE, 0)],
    ['a bill: on credit', () => billLines.onCredit(ONE, 500)],
    ['a bill: first bill', () => billLines.firstBillHeldOnly(ONE, '2 Dec')],
    ['a bill: nothing to pay with', () => billLines.nothingToPay(ONE, '2 Dec')],
    ['a bill: arrived', () => billLines.arrived('Ann', 'Eggs', ONE)],
    ['a bill: needs you, known', () => billLines.needsKnown('Ann', 'Eggs', ONE)],
    ['a bill: needs you, stranger', () => billLines.needsStranger('Ann', 'Eggs', ONE)],
    ['a bill: paid to its sender', () => billLines.paidToSender('Ann', 'Eggs', ONE)],
    ['a bill: paid', () => billLines.paid('Ann', ONE)],
    ['a bill: not paid', () => billLines.sentNotPaid('Ann', 'Eggs', ONE, '2 Dec')],
    ['a bill: expired', () => billLines.sentExpired('Ann', 'Eggs', ONE)],
    ['a bill: withdrawn', () => billLines.sentWithdrawn('Ann', 'Eggs', ONE)],
    ['a bill: with an invite', () => billLines.sentAwaitingJoin('Eggs', ONE)],
    ...each('standing: the listing line', (u) => standingLines.takeUpSummary(u, 'Room', ONE, 'Rob')),
    ...each('standing: the first period', (u) => standingLines.paidNow(u, ONE, 'Rob', '1 Nov', '30 Nov')),
    ...each('standing: since', (u) => standingLines.since(u, '1 Nov', ONE)),
    ...each('standing: the payer, paid', (u) => standingLines.paidPayer(u, ONE, 'Rob', '1 Nov', '1 Dec')),
    ...each('standing: the payee, paid', (u) => standingLines.paidPayee(u, 'Kim', ONE, '1 Nov', '1 Dec')),
    ...each('standing: short', (u) => standingLines.shortPayer(u, ONE, '3 Dec')),
    ...each('standing: stop now', (u) => standingLines.stopNowConfirmPayer(u, ONE, 'Rob', '1 Dec')),
    ...each('standing: stopped now', (u) => standingLines.stopNowConfirmPayee(u, ONE, '1 Dec')),
    ...each('standing: due, the payer', (u) => standingLines.duePayer(u, 'Room', ONE, 'Rob', '3 Dec')),
    ...each('standing: due, the payee', (u) => standingLines.duePayee(u, 'Kim', ONE, 'Room', '3 Dec')),
    ...each('standing: covered, the payer', (u) => standingLines.coveredPayer(u, 'Room', ONE, 'Rob')),
    ...each('standing: covered, the payee', (u) => standingLines.coveredPayee(u, 'Kim', ONE, 'Room')),
    ...each('standing: came in', (u) => standingLines.paidIn(u, ONE, 'Room', 'Kim', 2)),
    ...each('standing: chat, due', (u) => standingLines.chatDue(u, 'Kim', ONE, 'Room', '3 Dec')),
    ...each('standing: chat, covered', (u) => standingLines.chatCovered(u, 'Kim', ONE, 'Room', 'Rob')),
    ...each('standing: ask about', (u) => standingLines.askAbout(u, 'Room', '1 Dec', ONE)),
    ...each('standing: asked', (u) => standingLines.askOpenPayer(u, ONE, '1 Dec', 'Rob')),
    ...each('standing: asked of you', (u) => standingLines.askOpenPayee(u, 'Kim', ONE, '1 Dec')),
    ...each('standing: asked, notice', (u) => standingLines.askedNotice(u, 'Kim', ONE, 500, '1 Dec', 'Room')),
    ...each('standing: said yes', (u) => standingLines.saidYes(u, 'Rob', '1 Dec', 'Room', ONE, 500)),
    ...each('standing: said no', (u) => standingLines.saidNo(u, 'Rob', '1 Dec', 'Room', ONE)),
    ...each('standing: lowered', (u) => standingLines.loweredBy(u, 'Kim', '1 Dec', 'Room', ONE)),
    ['standing: agree and pay', () => standingLines.agree(ONE)],
    ['standing: no room', () => standingLines.noRoom(ONE, 0)],
    ['standing: needs you, payer, due today', () => needs('payer', '2026-12-01T01:00:00.000Z')],
    ['standing: needs you, payee, due today', () => needs('payee', '2026-12-01T01:00:00.000Z')],
    ['standing: needs you, payer, overdue', () => needs('payer', '2026-12-04T01:00:00.000Z')],
    ['standing: needs you, payee, overdue', () => needs('payee', '2026-12-04T01:00:00.000Z')],
    ['a voucher: the budget', () => makeVoucherBudgetWords(ONE)],
    ['a voucher: made', () => madeVoucherWords('Ann', ONE)],
    ['a weight: one Bean a kilo', () => weightTakeUpLine(ONE, { ok: true, value: 1 } as Parameters<typeof weightTakeUpLine>[1])!],
];

describe('one Bean in every sentence that takes an amount', () => {
    afterEach(() => setLanguage('en'));

    it.each(TABLE)('%s', (_name, say) => {
        const said = say();
        expect(said).not.toMatch(ONE_BEANS);
        expect(said).toMatch(/(?<![\d.,])1 Bean(?![A-Za-z])/);
    });

    it("a language with its own forms gets the amount from that language's one place", () => {
        const catalog: Catalog = {
            '{n} Bean|{n} Beans': { one: '{n} боб', few: '{n} боба', many: '{n} бобов', other: '{n} боба' },
            'Pay {n}': 'Заплатить {n}',
        };
        setLanguage('ru', [catalog]);
        expect([100, 200, 500, 2100, 250].map((c) => billLines.pay(c))).toEqual(
            ['Заплатить 1 боб', 'Заплатить 2 боба', 'Заплатить 5 бобов', 'Заплатить 21 боб', 'Заплатить 2,5 боба']);
    });
});
