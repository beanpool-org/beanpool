import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    MONEY_RESEND_HOURS, PAY_NOW_WORDS, beansAmount, busyError, feeOf, formatHundredths, payNowRefusalText, sellerReceives, t, tn, takeUpListingMoved, takeUpOutcomeOf,
    takeUpUnansweredBook,
} from '@beanpool/core';
import { PayNow } from './PayNow';

/**
 * "Pay now" on the web (DESIGN-stall-consignment-fable.md §6 slice 6): components/PayNow.tsx draws the button, the member's own
 * count picker with one sentence in place of "into trust … when you release them", and sends exactly what the sheet showed with a
 * retry id kept in the take-up's book (the same id on a retry, a new one for another sale); the node's answer is shown, never a
 * false success; refusals show core's words. Who sees the button, the sheet's figures and every refusal's words are core's
 * (packages/beanpool-core pay-now.test.ts); the phone's twin is apps/native/utils/__tests__/pay-now.test.ts. Each check names the
 * change that turns it red.
 */
const ME = 'kim-key';
// The web's post of a member's Offer: 20 Beans each, 3 left.
const APPLES = { id: 'p1', type: 'offer', priceType: 'each', price_c: 2000, unitsLeft: 3, status: 'active', authorPublicKey: 'alice-key', title: 'Apples' };
const SENTENCE = (total: number) => tn(feeOf(total) / 100, PAY_NOW_WORDS.sheet.one, PAY_NOW_WORDS.sheet.other, { seller: 'Alice', net: beansAmount(sellerReceives(total)), fee: formatHundredths(feeOf(total)) });
const LOST_LINE = 'Your community’s server didn’t answer, so you may have paid Alice already. Press Confirm again to find out: it is never paid twice.';

afterEach(cleanup);

function draw(props: Partial<Parameters<typeof PayNow>[0]> = {}) {
    const send = props.send ?? vi.fn(async () => ({ success: true, released: true }));
    const onDone = props.onDone ?? vi.fn();
    const onListingMoved = props.onListingMoved ?? vi.fn();
    const r = render(<PayNow listing={APPLES} postId="p1" me={ME} sellerName="Alice" send={send} onDone={onDone} onListingMoved={onListingMoved}
        unanswered={takeUpUnansweredBook()} {...props} />);
    return { send, onDone, onListingMoved, ...r };
}
const tap = async (id: string) => { await act(async () => { fireEvent.click(screen.getByTestId(id)); }); };

describe('components/PayNow.tsx: the button, the count picker, the one sentence', () => {
    it('a button "Pay now"; a tap opens the member\'s own picker at one, with the one sentence from the fee function', async () => {
        draw();
        expect(screen.getByTestId('pay-now').textContent).toBe('Pay now');
        await tap('pay-now');
        expect(screen.getByTestId('each-take-up')).toBeTruthy();
        expect((screen.getByTestId('each-count') as HTMLInputElement).value).toBe('1');
        // The member's own "into trust … when you release them" is not what Pay now does (red if it shows here).
        expect(screen.queryByTestId('each-trust')).toBeNull();
        expect(screen.getByTestId('pay-now-sentence').textContent).toBe('This pays Alice straight away: they get 19.70 Beans and 0.30 Beans go to the Commons, so use it only with the goods in hand.');
        await tap('each-more');
        await tap('each-more');
        expect(screen.getByTestId('pay-now-sentence').textContent).toBe(SENTENCE(6000));
        expect(screen.getByTestId('each-total').textContent).toContain('60');
    });

    it('the checks before the box opens: a refused gate keeps it shut (red if Pay now skips the take-up\'s profile or trading checks)', async () => {
        const beforeOpen = vi.fn(async () => false);
        draw({ beforeOpen });
        await tap('pay-now');
        expect(beforeOpen).toHaveBeenCalledTimes(1);
        expect(screen.queryByTestId('pay-now-sheet')).toBeNull();
    });

    it('Confirm sends the total the sheet showed, the count, the way and a retry id, no key; released -> onDone(released)', async () => {
        const { send, onDone } = draw();
        await tap('pay-now');
        await tap('each-more');
        await tap('pay-now-confirm');
        expect(send).toHaveBeenCalledTimes(1);
        const [body] = (send as any).mock.calls[0];
        expect(body).toMatchObject({ postId: 'p1', hours: 2, itemOption: 'each', expect_c: 4000 });
        expect(body.requestId).toMatch(/^[A-Za-z0-9_-]{8,128}$/);
        expect(Object.keys(body).sort()).toEqual(['expect_c', 'hours', 'itemOption', 'postId', 'requestId']);
        expect(onDone).toHaveBeenCalledWith({ released: true, held: null });
        expect(screen.queryByTestId('pay-now-sheet')).toBeNull();
    });

    it('held, not released: onDone carries the node\'s words, which say Your deals (never a false success)', async () => {
        const said = 'Your Beans are held for this, but they aren’t released yet. Release them from Your deals.';
        const { onDone } = draw({ send: vi.fn(async () => ({ success: true, released: false, error: said })) });
        await tap('pay-now');
        await tap('pay-now-confirm');
        expect(onDone).toHaveBeenCalledWith({ released: false, held: said });
    });

    it('the node\'s own refusal, then Confirm again on the same sale: the same id; another count: a new id', async () => {
        const refused = () => Object.assign(new Error('Cannot accept your own post'), { status: 400 });
        const send = vi.fn().mockRejectedValueOnce(refused()).mockRejectedValueOnce(refused()).mockResolvedValue({ success: true, released: true });
        draw({ send });
        await tap('pay-now');
        await tap('pay-now-confirm');
        expect(screen.getByTestId('pay-now-refusal').textContent).toBe('Cannot accept your own post');
        await tap('pay-now-confirm');
        const ids = send.mock.calls.map((c: any[]) => c[0].requestId);
        expect(ids[1]).toBe(ids[0]);
        await tap('each-more');
        await tap('pay-now-confirm');
        expect(send.mock.calls[2][0].requestId).not.toBe(ids[0]);
    });

    it('dark mode and 320 px: every line of the sheet has its dark ink and wraps (red if a line is light-only or can overflow)', async () => {
        draw({ send: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { status: 409, code: 'pay_now_cancelled' })) });
        expect(screen.getByTestId('pay-now').className).toMatch(/dark:bg-/);
        expect(screen.getByTestId('pay-now').className).toContain('break-words');
        await tap('pay-now');
        for (const id of ['pay-now-sheet', 'pay-now-sentence']) expect(screen.getByTestId(id).className).toMatch(/dark:(bg|text)-/);
        expect(screen.getByTestId('pay-now-sentence').className).toContain('break-words');
        await tap('pay-now-confirm');
        expect(screen.getByTestId('pay-now-refusal').className).toContain('break-words');
        expect(screen.getByTestId('pay-now-refusal').className).toContain('text-bp-ink-danger');
    });
});

describe('every shape an answer comes back in: lost keeps the sale, a refusal says why (core takeUpOutcomeOf)', () => {
    const err = (message: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(message), extra);
    const SHAPES: Array<[string, () => unknown]> = [
        ['Failed to fetch', () => new TypeError('Failed to fetch')],
        ['an abort', () => Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })],
        ['a gateway 502, no JSON', () => err('Bad Gateway', { status: 502, unsaid: true })],
        ['the busy network\'s 429', () => busyError(null)],
        ['pay_now_each_only', () => err('Pay now is only for…', { status: 400, code: 'pay_now_each_only' })],
        ['pay_now_cancelled', () => err('That sale was cancelled…', { status: 409, code: 'pay_now_cancelled' })],
        ['deal_open', () => err('You already have a deal under way.', { status: 409, code: 'deal_open', transactionId: 'tx-1' })],
        ['units_gone', () => err('Only 1 left.', { status: 409, code: 'units_gone', unitsLeft: 1 })],
        ['price_changed', () => err('The price changed.', { status: 409, code: 'price_changed' })],
        ['post_gone', () => err('Post not found or not active', { status: 400, code: 'post_gone' })],
        ['request_id_reused', () => err('That request id was used for something else.', { status: 409, code: 'request_id_reused' })],
        ['money_payments_day', () => err('You can make 20 payments in any 24 hours.', { status: 429, code: 'money_payments_day' })],
    ];
    for (const [name, thrown] of SHAPES) {
        const outcome = takeUpOutcomeOf(thrown());
        it(`${name} (${outcome}): the sheet does what core says, and Cancel then Confirm ${outcome === 'lost' ? 'sends the SAME sale' : 'is a sale of its own'}`, async () => {
            const send = vi.fn().mockRejectedValueOnce(thrown()).mockResolvedValue({ success: true, released: true, replay: true });
            const { onListingMoved, onDone } = draw({ send });
            await tap('pay-now');
            await tap('each-more');
            await tap('pay-now-confirm');
            const first = send.mock.calls[0][0];
            expect(screen.queryByTestId('pay-now-lost')?.textContent ?? null).toBe(outcome === 'lost' ? LOST_LINE : null);
            expect(screen.queryByTestId('pay-now-refusal')?.textContent ?? null).toBe(outcome === 'lost' ? null : payNowRefusalText(thrown()));
            const code = (thrown() as { code?: string }).code;
            expect(onListingMoved).toHaveBeenCalledTimes(outcome === 'lost' || (outcome === 'refused' && (takeUpListingMoved(thrown()) || code === 'deal_open')) ? 1 : 0);
            expect(onDone).not.toHaveBeenCalled();
            await tap('pay-now-cancel');
            await tap('pay-now');
            expect(screen.queryByTestId('each-take-up') === null).toBe(outcome === 'lost'); // the picker waits on a kept sale
            await tap('pay-now-confirm');
            const second = send.mock.calls[1][0];
            if (outcome === 'lost') expect(second).toEqual(first);
            else expect([second.requestId === first.requestId, second.hours]).toEqual([false, 1]);
            expect(onDone).toHaveBeenCalledWith({ released: true, held: null });
        });
    }

    it('the listing closed and opened again (the sheet unmounted): the kept sale is still sent again, not a new one', async () => {
        const book = takeUpUnansweredBook();
        const send = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue({ success: true, released: true, replay: true });
        const first = draw({ send, unanswered: book });
        await tap('pay-now');
        await tap('pay-now-confirm');
        first.unmount();
        draw({ send, unanswered: book });
        await tap('pay-now');
        expect(screen.getByTestId('pay-now-lost').textContent).toBe(LOST_LINE);
        expect(screen.getByTestId('pay-now-lost').className).toContain('text-bp-ink-warning');
        await tap('pay-now-confirm');
        expect(send.mock.calls[1][0]).toEqual(send.mock.calls[0][0]);
    });

    it(`past ${MONEY_RESEND_HOURS} h: the aged line, the picker, and Confirm sends a new sale with a new id (red if the old one is sent)`, async () => {
        const clock = { now: 1_000_000 };
        const book = takeUpUnansweredBook(() => clock.now);
        const send = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue({ success: true, released: true });
        const first = draw({ send, unanswered: book });
        await tap('pay-now');
        await tap('pay-now-confirm');
        first.unmount();
        clock.now += MONEY_RESEND_HOURS * 3_600_000;
        draw({ send, unanswered: book });
        await tap('pay-now');
        expect(screen.queryByTestId('pay-now-lost')).toBeNull();
        expect(screen.getByTestId('pay-now-aged').textContent).toBe(t(PAY_NOW_WORDS.aged, { seller: 'Alice' }));
        expect(screen.getByTestId('each-take-up')).toBeTruthy();
        await tap('pay-now-confirm');
        expect(send.mock.calls[1][0].requestId).not.toBe(send.mock.calls[0][0].requestId);
    });
});

describe('the item page and the request (pins)', () => {
    const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, rel), 'utf-8');

    it('the component\'s own book is core\'s, made once for the page (the retry-door table in test-enterprise-take-up names this line)', () => {
        expect(read('./PayNow.tsx')).toContain('const UNANSWERED = takeUpUnansweredBook();');
    });

    it('the item page shows Pay now by core\'s rule, beside the member\'s own take-up, with its checks, and shows the node\'s answer', () => {
        const page = read('../pages/MarketplacePage.tsx');
        expect(page).toContain("payNowShown({ features: communityInfo?.features, listing: selectedPost, me: identity?.publicKey, member: !isVisitor && isMember !== false && isMember !== null })");
        // Drawn in the same branch as the take-up button, right after it (red if it moves outside the take-up's own rules).
        const accept = page.indexOf("t('🤝 Accept Offer')");
        const payNow = page.indexOf('<PayNow ');
        expect(accept).toBeGreaterThan(0);
        expect(payNow).toBeGreaterThan(accept);
        expect(page.slice(accept, payNow)).not.toContain(') : (');
        expect(page).toContain('beforeOpen={payNowGate} send={payNowMarketplacePost}');
        expect(page).toMatch(/const afterPayNow = \(answer: TakeUpAnswer\) => \{\n\s+afterDealStep\(\);\n\s+if \(answer\.released\)/);
    });

    it('lib/api.ts sends the body unchanged to the Pay now door (red if a key field is added or the path changes)', () => {
        expect(read('../lib/api.ts')).toContain("return request('POST', '/api/marketplace/posts/pay-now', body);");
    });
});
