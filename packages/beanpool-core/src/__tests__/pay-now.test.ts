/**
 * "Pay now", core (DESIGN-stall-consignment-fable.md §5.2 row a, §5.6, §6 slice 6): who sees the button, the sheet's one
 * sentence and its figures against the fee function, the retry id through the take-up's book (keyed by the member), every
 * refusal the door answers, and the answer read. Both apps draw exactly these. Each check names the change that turns it red.
 */
import { describe, expect, it } from 'vitest';
import {
    PAY_NOW_REFUSALS, PAY_NOW_WORDS, payNowAgedLine, payNowAnswerOf, payNowLostLine, payNowOffered, payNowRefusalText, payNowSentence,
    payNowShown,
} from '../pay-now';
import { TAKE_UP_REFUSALS, TAKE_UP_WORDS, takeUpConfirm, takeUpRefusalText, takeUpSettle, takeUpUnansweredBook } from '../enterprise-take-up';
import { ITEM_BOX_START, itemTakeUpBox, type ItemBoxState } from '../per-item-deal';
import { EACH, ITEM_TAKE_UP_REFUSALS, itemTakeUpRefusalText, sellerReceives } from '../per-item';
import { feeOf, formatHundredths } from '../hundredths';
import { beansAmount } from '../money-words';
import { MONEY_RESEND_HOURS } from '../money-retry';
import { t, tn } from '../words';

const c = (beans: number) => Math.round(beans * 100);
const ON = { payNow: true };
const KIM = 'kim-key', ALICE = 'alice-key';
const apples = (over: Record<string, unknown> = {}) => ({ id: 'p1', type: 'offer', priceType: EACH, price_c: c(20), unitsLeft: 5, status: 'active', authorPublicKey: ALICE, title: 'Apples', ...over });
const shown = (over: Partial<Parameters<typeof payNowShown>[0]> = {}) =>
    payNowShown({ features: ON, listing: apples(), me: KIM, member: true, ...over });

describe('who sees "Pay now" (§6 slice 6: only where the node has the door)', () => {
    it('a member, on someone else\'s Offer priced for each one, where the node says payNow', () => {
        expect(shown()).toBe(true);
        expect(t(PAY_NOW_WORDS.button)).toBe('Pay now');
    });

    // (case) -> shown. Each row names the change that turns it red.
    const rows: Array<[string, Partial<Parameters<typeof payNowShown>[0]>, boolean]> = [
        ['the phone\'s row shape (price_type, author_pubkey, units_left) (red if only the web\'s names are read)',
            { listing: { id: 'p1', type: 'offer', price_type: EACH, price_c: c(20), units_left: 5, status: 'active', author_pubkey: ALICE } }, true],
        ['the reader\'s own Offer: no (red if the author is not compared)', { me: ALICE }, false],
        ['the reader\'s own Offer, phone shape: no', { me: ALICE, listing: { type: 'offer', price_type: EACH, price_c: c(20), units_left: 5, author_pubkey: ALICE } }, false],
        ['a one-off price (Total): no (the door answers pay_now_each_only; a one-off keeps its hold)', { listing: apples({ priceType: 'fixed', unitsLeft: undefined }) }, false],
        ['an hourly price: no', { listing: apples({ priceType: 'hourly' }) }, false],
        ['a Need priced each: no (red if the type is not asked)', { listing: apples({ type: 'need' }) }, false],
        ['an event: no', { listing: apples({ type: 'event' }) }, false],
        ['a lent Offer: no (the lender says yes first)', { listing: apples({ lendable: 1 }) }, false],
        ['a sold-out or finished listing: no (red if status is not asked)', { listing: apples({ status: 'completed' }) }, false],
        ['a free Offer priced each: no, there is nothing to pay (red if the price is not asked)', { listing: apples({ price_c: 0 }) }, false],
        ['another community\'s pulled copy (web originNode): no (the door refuses a copy)', { listing: apples({ originNode: 'node-b' }) }, false],
        ['a peer browse (web _remoteNode): no', { listing: apples({ _remoteNode: 'https://riverside.example' }) }, false],
        ['a copy on the phone (origin_node): no', { listing: apples({ origin_node: 'node-b' }) }, false],
        ['payNow off (the node says nothing: an older node, deals or Beans off): no (red if the button ignores the door)', { features: {} }, false],
        ['the node says false: no', { features: { payNow: false } }, false],
        ['the node says the string "true": no (red if truthiness is enough)', { features: { payNow: 'true' } }, false],
        ['no features read: no', { features: null }, false],
        ['a guest or a visitor (not a member here): no (red if membership is not asked)', { member: false }, false],
        ['nobody signed in: no', { me: '' }, false],
        ['no key at all: no', { me: null }, false],
        ['no listing: no', { listing: null }, false],
        ['an enterprise\'s own Offer priced each, to a member: yes (the node pays it to the enterprise)', { listing: apples({ authorPublicKey: 'stall-key' }) }, true],
    ];
    it.each(rows)('%s', (_label, over, want) => {
        expect(shown(over)).toBe(want);
    });

    it('payNowOffered reads only a true payNow', () => {
        expect([payNowOffered({ payNow: true }), payNowOffered({ payNow: 1 }), payNowOffered(undefined), payNowOffered({ enterpriseTakeUp: true } as never)])
            .toEqual([true, false, false, false]);
    });
});

describe('the sheet\'s one sentence: figures from the fee function, never re-derived', () => {
    it('3 of 5 at 20 Beans: Alice gets 59.10 Beans, 0.90 go to the Commons (the node\'s own figures, test-pay-now §1)', () => {
        const box = itemTakeUpBox(apples(), { option: 'each', count: '3' }, 'Alice')!;
        expect(box.send).toEqual({ hours: 3, itemOption: 'each', expect_c: c(60) });
        expect(payNowSentence(box.send, 'Alice')).toBe('This pays Alice straight away: they get 59.10 Beans and 0.90 Beans go to the Commons, so use it only with the goods in hand.');
    });

    // Odd prices at counts 1 and 3, as the node's suite pays them: the sentence's two figures are core's feeOf and
    // sellerReceives on the total the box sends, and they add up to it. Red if either is worked out any other way.
    const prices = [0.01, 0.66, 0.67, 12.35, 19.99];
    const cases = prices.flatMap((p) => [1, 3].map((n) => [p, n] as const));
    it.each(cases)('price %s Beans, count %s', (price, n) => {
        const state: ItemBoxState = { option: 'each', count: String(n) };
        const box = itemTakeUpBox(apples({ price_c: c(price) }), state, 'Alice')!;
        const total = box.send!.expect_c;
        expect(total).toBe(c(price) * n);
        const fee = feeOf(total), net = sellerReceives(total);
        expect(net + fee).toBe(total);
        expect(payNowSentence(box.send, 'Alice')).toBe(tn(fee / 100, PAY_NOW_WORDS.sheet.one, PAY_NOW_WORDS.sheet.other, { seller: 'Alice', net: beansAmount(net), fee: formatHundredths(fee) }));
    });

    it('the price for all: the figures of the lot\'s own total', () => {
        const lot = apples({ lot: { units: 5, price_c: c(90) } });
        const box = itemTakeUpBox(lot, { option: 'lot', count: '5' }, 'Alice')!;
        expect(box.send).toEqual({ hours: 5, itemOption: 'lot', expect_c: c(90) });
        expect(payNowSentence(box.send, 'Alice')).toContain(`${formatHundredths(sellerReceives(c(90)))} Beans and ${formatHundredths(feeOf(c(90)))} Beans`);
    });

    it('nothing to send, or nothing to pay: no sentence (red if a 0 Beans sentence is drawn)', () => {
        expect(payNowSentence(null, 'Alice')).toBeNull();
        expect(payNowSentence({ hours: 1, itemOption: 'each', expect_c: 0 }, 'Alice')).toBeNull();
        expect(itemTakeUpBox(apples(), { option: 'each', count: '9' }, 'Alice')!.send).toBeNull();
    });

    it('Beans as a word, never a sign; no cash word in any line (§5.6)', () => {
        const lines = [
            payNowSentence({ hours: 2, itemOption: 'each', expect_c: c(40) }, 'Alice')!, payNowLostLine('Alice'), payNowAgedLine('Alice'),
            ...Object.values(PAY_NOW_WORDS).flatMap((w) => (typeof w === 'string' ? [t(w)] : [t(w.one), t(w.other)])),
        ];
        for (const line of lines) {
            expect(line).not.toMatch(/[$€£¥Ʀ]|\bcash\b|\bdollars?\b|\bmoney\b/i);
        }
    });
});

describe('the retry id: the take-up\'s book, keyed by the member', () => {
    const send = { hours: 2, itemOption: 'each' as const, expect_c: c(40) };
    const sentence = payNowSentence(send, 'Alice')!;
    let n = 0;
    const make = () => `id-${++n}`;

    it('a lost answer keeps the sale; Confirm sends the very same body and id again, even with another count on the box', () => {
        const book = takeUpUnansweredBook(() => 1_000);
        const first = takeUpConfirm({ book, request: null, enterprise: KIM, postId: 'p1', send, sentence, make })!;
        book.keep(first.sale);
        takeUpSettle(book, first, 'lost');
        const again = takeUpConfirm({ book, request: first.request, enterprise: KIM, postId: 'p1', send: { ...send, hours: 3, expect_c: c(60) }, sentence, make })!;
        expect(again.resent).toBe(true);
        expect(again.sale.body).toEqual(first.sale.body);
        expect(again.sale.body.requestId).toBe(first.sale.body.requestId);
        expect(Object.keys(first.sale.body).sort()).toEqual(['expect_c', 'hours', 'itemOption', 'postId', 'requestId']);
    });

    it('the node\'s own refusal forgets it: the same sale again keeps its id (nothing recorded), another count gets a new one', () => {
        const book = takeUpUnansweredBook(() => 1_000);
        const first = takeUpConfirm({ book, request: null, enterprise: KIM, postId: 'p1', send, sentence, make })!;
        book.keep(first.sale);
        takeUpSettle(book, first, 'refused');
        expect(book.get(KIM, 'p1')).toBeNull();
        const same = takeUpConfirm({ book, request: first.request, enterprise: KIM, postId: 'p1', send, sentence, make })!;
        expect(same.sale.body.requestId).toBe(first.sale.body.requestId);
        const other = takeUpConfirm({ book, request: first.request, enterprise: KIM, postId: 'p1', send: { ...send, hours: 3, expect_c: c(60) }, sentence, make })!;
        expect(other.sale.body.requestId).not.toBe(first.sale.body.requestId);
    });

    it('a member\'s Pay now and an enterprise\'s take-up of the same listing never share a kept sale (the book is keyed by who pays)', () => {
        const book = takeUpUnansweredBook(() => 1_000);
        const mine = takeUpConfirm({ book, request: null, enterprise: KIM, postId: 'p1', send, sentence, make })!;
        book.keep(mine.sale);
        expect(book.get('stall-key', 'p1')).toBeNull();
        expect(book.get(KIM, 'p1')).not.toBeNull();
    });

    it(`sent again for ${MONEY_RESEND_HOURS} h from the first sending, then aged: never sent again, a new id`, () => {
        const clock = { now: 1_000 };
        const book = takeUpUnansweredBook(() => clock.now);
        const first = takeUpConfirm({ book, request: null, enterprise: KIM, postId: 'p1', send, sentence, make })!;
        book.keep(first.sale);
        clock.now += MONEY_RESEND_HOURS * 3_600_000;
        expect(book.get(KIM, 'p1')).toBeNull();
        expect(book.aged(KIM, 'p1')).not.toBeNull();
        const next = takeUpConfirm({ book, request: first.request, enterprise: KIM, postId: 'p1', send, sentence, make })!;
        expect(next.resent).toBe(false);
        expect(next.sale.body.requestId).not.toBe(first.sale.body.requestId);
    });
});

describe('every refusal the door answers has one plain line', () => {
    // Every code POST /api/marketplace/posts/pay-now can answer (routes/marketplace.ts, routes/take-up-and-release.ts, the
    // engine's acceptPost and the gates in front). Red if the table gains or loses a code without this list following.
    const CODES = [
        'pay_now_each_only', 'pay_now_cancelled', 'post_gone', 'request_id_reused', 'deal_open', 'listing_copy', 'lend_ask_first',
        ...ITEM_TAKE_UP_REFUSALS, 'federation_settlement_disabled', 'COMMONS_POT_UNKNOWN', 'standby', 'feature_off',
        'money_payments_day', 'money_new_recipients_day', 'money_requests_day',
    ];
    it('the table is exactly the door\'s codes', () => {
        expect(Object.keys(PAY_NOW_REFUSALS).sort()).toEqual([...CODES].sort());
    });

    const NODE = 'The node said this, in your language.';
    const lines: Array<[string, Record<string, unknown>, string]> = [
        ['pay_now_each_only', {}, t(PAY_NOW_WORDS.eachOnly)],
        ['pay_now_cancelled', {}, t(TAKE_UP_WORDS.cancelled)],
        ['post_gone', {}, t(TAKE_UP_WORDS.gone)],
        ['request_id_reused', {}, t(TAKE_UP_WORDS.tapReused)],
        ['deal_open', { transactionId: 'tx-1' }, t(PAY_NOW_WORDS.dealOpen)],
        ['listing_copy', {}, t(TAKE_UP_WORDS.copy)],
        ['units_gone', { unitsLeft: 2 }, itemTakeUpRefusalText({ code: 'units_gone', count: 2 })],
        ['units_gone', {}, itemTakeUpRefusalText({ code: 'units_gone' })],
        ['price_changed', {}, itemTakeUpRefusalText({ code: 'price_changed' })],
        ['count_refused', {}, itemTakeUpRefusalText({ code: 'count_refused' })],
        ['lend_ask_first', {}, NODE],
        ['standby', {}, NODE],
        ['feature_off', {}, NODE],
        ['money_payments_day', {}, NODE],
        ['money_requests_day', {}, NODE],
        ['COMMONS_POT_UNKNOWN', {}, NODE],
    ];
    it.each(lines)('%s %j', (code, extra, want) => {
        expect(payNowRefusalText({ code, message: NODE, ...extra })).toBe(want);
    });

    it('a line for every code in the table (red if a code is left with no words)', () => {
        for (const code of CODES) {
            const text = payNowRefusalText({ code, message: NODE, unitsLeft: 1 });
            expect(text.trim().length, code).toBeGreaterThan(0);
        }
    });

    it('no code: the node\'s own sentence (paused, holiday, the buyer\'s room, the seller winding up, the reader\'s own Offer)', () => {
        expect(payNowRefusalText({ message: 'Cannot accept your own post' })).toBe('Cannot accept your own post');
        expect(payNowRefusalText({ message: 'CONTRIBUTION_REQUIRED: Spend room passed.' })).toBe('Spend room passed.');
    });

    it('no words at all: ours, which never says it went through', () => {
        expect(payNowRefusalText({})).toBe(t(PAY_NOW_WORDS.fallback));
        expect(payNowRefusalText(null)).toBe(t(PAY_NOW_WORDS.fallback));
    });

    it('the take-up keeps its own lines (red if the shared reader mixes the two tables)', () => {
        expect(takeUpRefusalText({ code: 'deal_open', message: NODE })).toBe(t(TAKE_UP_WORDS.dealOpen));
        expect(takeUpRefusalText({})).toBe(t(TAKE_UP_WORDS.fallback));
        expect(TAKE_UP_REFUSALS.pay_now_each_only).toBeUndefined();
    });
});

describe('the answer: never a false success', () => {
    it('released only when the node says released: true', () => {
        expect(payNowAnswerOf({ success: true, released: true })).toEqual({ released: true, held: null });
        expect(payNowAnswerOf({ success: true, released: 'true' })).toEqual({ released: false, held: t(PAY_NOW_WORDS.held) });
        expect(payNowAnswerOf({ success: true })).toEqual({ released: false, held: t(PAY_NOW_WORDS.held) });
        expect(payNowAnswerOf(null)).toEqual({ released: false, held: t(PAY_NOW_WORDS.held) });
    });

    it('held: the node\'s own words, which say where (Your deals)', () => {
        const said = 'Your Beans are held for this, but they aren’t released yet. Release them from Your deals.';
        expect(payNowAnswerOf({ success: true, released: false, error: said })).toEqual({ released: false, held: said });
        expect(t(PAY_NOW_WORDS.held)).toBe(said);
        expect(t(PAY_NOW_WORDS.held)).toContain('Your deals');
    });

    it('the sheet opens as the member\'s own box does: at one', () => {
        expect(ITEM_BOX_START).toEqual({ option: 'each', count: '1' });
    });
});
