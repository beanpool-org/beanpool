// @vitest-environment jsdom
/**
 * "Pay now" on the phone (DESIGN-stall-consignment-fable.md §6 slice 6): the phone hears the node's `payNow`,
 * components/PayNow.tsx draws the button, the member's own count picker with one sentence in place of "into trust … when you
 * release them", and sends exactly what the sheet showed with a retry id kept in the take-up's book (the same id on a retry, a
 * new one for another sale); the node's answer is shown, never a false success; refusals show core's words; the item page is
 * wired to core's rule. Who sees the button, the sheet's figures and every refusal's words are core's
 * (packages/beanpool-core/src/__tests__/pay-now.test.ts); the web's twin is apps/pwa/src/components/PayNow.test.tsx. Each check
 * names the change that turns it red.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const theme = vi.hoisted(() => ({ dark: false }));
vi.mock('react-native', async () => {
    const { createElement: h } = await import('react');
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, testID, value, onChangeText, disabled, accessibilityRole, style } = props;
        const attrs: Record<string, unknown> = { 'data-style': JSON.stringify(style ?? null) };
        if (testID) attrs['data-testid'] = testID;
        if (accessibilityRole) attrs['data-role'] = accessibilityRole;
        if (disabled) attrs['data-disabled'] = 'true';
        if (onPress && !disabled) attrs.onClick = () => onPress();
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        return h(tag, attrs, children);
    };
    return {
        View: el('div'), Text: el('span'), Pressable: el('button'), TextInput: el('input'),
        StyleSheet: { create: (s: unknown) => s },
    };
});
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors, darkColors } = await import('../../constants/colors');
    return { useTheme: () => ({ theme: theme.dark ? 'dark' : 'light', colors: theme.dark ? darkColors : lightColors }) };
});
vi.mock('../../components/signed-request-lines', () => ({ signedRequestWords: (s: string) => s }));
vi.mock('expo-crypto', () => ({ getRandomBytes: vi.fn((len: number) => new Uint8Array(len)) }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) },
}));

import { PayNow } from '../../components/PayNow';
import { readNodeProfile } from '../node-profile';
import {
    MONEY_RESEND_HOURS, PAY_NOW_WORDS, beansAmount, busyError, feeOf, formatHundredths, payNowRefusalText, payNowShown, sellerReceives, t, tn, takeUpListingMoved,
    takeUpOutcomeOf, takeUpUnansweredBook,
} from '@beanpool/core';
import { lightColors, darkColors } from '../../constants/colors';

const read = (rel: string) => fs.readFileSync(path.resolve(__dirname, rel), 'utf-8');
const ME = 'kim-key';
// The phone's row of a member's Offer: 20 Beans each, 3 left.
const APPLES = { id: 'p1', type: 'offer', price_type: 'each', price_c: 2000, units_left: 3, status: 'active', author_pubkey: 'alice-key', title: 'Apples' };
const SENTENCE = (total: number) => tn(feeOf(total) / 100, PAY_NOW_WORDS.sheet.one, PAY_NOW_WORDS.sheet.other, { seller: 'Alice', net: beansAmount(sellerReceives(total)), fee: formatHundredths(feeOf(total)) });
const LOST_LINE = 'Your community’s server didn’t answer, so you may have paid Alice already. Press Confirm again to find out: it is never paid twice.';

let root: Root | null = null;
let host: HTMLDivElement | null = null;
const unmount = () => { act(() => root?.unmount()); host?.remove(); root = null; host = null; };
afterEach(() => { unmount(); theme.dark = false; });

function draw(props: Partial<Parameters<typeof PayNow>[0]> = {}) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const send = props.send ?? vi.fn(async () => ({ success: true, released: true }));
    const onDone = props.onDone ?? vi.fn();
    const onListingMoved = props.onListingMoved ?? vi.fn();
    act(() => root!.render(createElement(PayNow, {
        listing: APPLES, postId: 'p1', me: ME, sellerName: 'Alice', send, onDone, onListingMoved, unanswered: takeUpUnansweredBook(), ...props,
    } as Parameters<typeof PayNow>[0]) as any));
    return { send, onDone, onListingMoved };
}
const q = (id: string) => host!.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const tap = async (id: string) => { await act(async () => { q(id)!.click(); }); };

describe('the phone hears the node say it has the door', () => {
    const args = { listing: APPLES, me: ME, member: true };
    it('`payNow: true` is kept (red if the key leaves the phone\'s FEATURE_KEYS)', () => {
        expect(payNowShown({ ...args, features: readNodeProfile({ profile: 'local', features: { beans: true, escrow: true, payNow: true } })!.features })).toBe(true);
    });
    it('a node that says nothing, false or a string: no Pay now (red if an older node shows it)', () => {
        for (const features of [{ beans: true }, { beans: true, payNow: false }, { beans: true, payNow: 'true' }]) {
            expect(payNowShown({ ...args, features: readNodeProfile({ profile: 'local', features })!.features })).toBe(false);
        }
    });
    it('the phone\'s row: the reader\'s own Offer, another community\'s copy (origin_node), a free one: no Pay now', () => {
        const on = { features: { payNow: true }, member: true };
        expect(payNowShown({ ...on, listing: APPLES, me: 'alice-key' })).toBe(false);
        expect(payNowShown({ ...on, listing: { ...APPLES, origin_node: 'riverside.example' }, me: ME })).toBe(false);
        expect(payNowShown({ ...on, listing: { ...APPLES, price_c: 0 }, me: ME })).toBe(false);
        expect(payNowShown({ ...on, listing: { ...APPLES, price_type: 'fixed' }, me: ME })).toBe(false);
    });
});

describe('components/PayNow.tsx: the button, the count picker, the one sentence', () => {
    it('a button "Pay now"; a tap opens the member\'s own picker at one, with the one sentence from the fee function', async () => {
        draw();
        expect(q('pay-now')!.textContent).toBe('Pay now');
        await tap('pay-now');
        expect(q('each-take-up')).not.toBeNull();
        expect(q('each-trust')).toBeNull(); // the member's own "into trust … when you release" is not what Pay now does
        expect(q('pay-now-sentence')!.textContent).toBe('This pays Alice straight away: they get 19.70 Beans and 0.30 Beans go to the Commons, so use it only with the goods in hand.');
        await tap('each-more');
        expect(q('pay-now-sentence')!.textContent).toBe(SENTENCE(4000));
    });

    it('the checks before the box opens: a refused gate keeps it shut (red if Pay now skips the take-up\'s profile or trading checks)', async () => {
        const beforeOpen = vi.fn(async () => false);
        draw({ beforeOpen });
        await tap('pay-now');
        expect(beforeOpen).toHaveBeenCalledTimes(1);
        expect(q('pay-now-sheet')).toBeNull();
    });

    it('Confirm sends the total the sheet showed, the count, the way and a retry id, no key; released -> onDone(released)', async () => {
        const { send, onDone } = draw();
        await tap('pay-now');
        await tap('each-more');
        await tap('pay-now-confirm');
        expect(send).toHaveBeenCalledTimes(1);
        const [body] = (send as any).mock.calls[0];
        expect(body).toMatchObject({ postId: 'p1', hours: 2, itemOption: 'each', expect_c: 4000 });
        expect(typeof body.requestId).toBe('string');
        expect(Object.keys(body).sort()).toEqual(['expect_c', 'hours', 'itemOption', 'postId', 'requestId']);
        expect(onDone).toHaveBeenCalledWith({ released: true, held: null });
        expect(q('pay-now-sheet')).toBeNull();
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
        expect(q('pay-now-refusal')!.textContent).toBe('Cannot accept your own post');
        await tap('pay-now-confirm');
        const ids = send.mock.calls.map((c: any[]) => c[0].requestId);
        expect(ids[1]).toBe(ids[0]);
        await tap('each-more');
        await tap('pay-now-confirm');
        expect(send.mock.calls[2][0].requestId).not.toBe(ids[0]);
    });

    it('light and dark: the button, the sheet and its lines are drawn in the theme\'s own roles (red if a colour is hard-coded)', async () => {
        for (const dark of [false, true]) {
            theme.dark = dark;
            const colors = dark ? darkColors : lightColors;
            draw({ send: vi.fn().mockRejectedValue(Object.assign(new Error('x'), { status: 409, code: 'pay_now_cancelled' })) });
            expect(JSON.parse(q('pay-now')!.getAttribute('data-style')!)[0].backgroundColor).toBe(colors.surface.card);
            await tap('pay-now');
            expect(JSON.parse(q('pay-now-sentence')!.getAttribute('data-style')!).color).toBe(colors.text.body);
            expect(JSON.parse(q('pay-now-sheet')!.getAttribute('data-style')!).backgroundColor).toBe(colors.surface.app);
            await tap('pay-now-confirm');
            expect(JSON.parse(q('pay-now-refusal')!.getAttribute('data-style')!).color).toBe(colors.feedback.danger.fg);
            unmount();
        }
    });
});

describe('every shape an answer comes back in: lost keeps the sale, a refusal says why (core takeUpOutcomeOf)', () => {
    const err = (message: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(message), extra);
    // The phone's request layer (utils/db.ts _signedRequest): no status on a dropped signal, `nodeAnswered: false` on a proxy.
    const SHAPES: Array<[string, () => unknown]> = [
        ['Network request failed', () => new TypeError('Network request failed')],
        ['a gateway 502', () => err('Bad Gateway', { status: 502, nodeAnswered: false })],
        ['the busy network\'s 429', () => busyError(null)],
        ['pay_now_each_only', () => err('Pay now is only for…', { status: 400, code: 'pay_now_each_only' })],
        ['pay_now_cancelled', () => err('That sale was cancelled…', { status: 409, code: 'pay_now_cancelled' })],
        ['deal_open', () => err('You already have a deal under way.', { status: 409, code: 'deal_open', transactionId: 'tx-1' })],
        ['units_gone', () => err('Only 1 left.', { status: 409, code: 'units_gone', unitsLeft: 1 })],
        ['post_gone', () => err('Post not found or not active', { status: 400, code: 'post_gone' })],
        ['request_id_reused', () => err('That request id was used for something else.', { status: 409, code: 'request_id_reused' })],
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
            expect(q('pay-now-lost')?.textContent ?? null).toBe(outcome === 'lost' ? LOST_LINE : null);
            expect(q('pay-now-refusal')?.textContent ?? null).toBe(outcome === 'lost' ? null : payNowRefusalText(thrown()));
            const code = (thrown() as { code?: string }).code;
            expect(onListingMoved).toHaveBeenCalledTimes(outcome === 'lost' || (outcome === 'refused' && (takeUpListingMoved(thrown()) || code === 'deal_open')) ? 1 : 0);
            expect(onDone).not.toHaveBeenCalled();
            await tap('pay-now-cancel');
            await tap('pay-now');
            expect(q('each-take-up') === null).toBe(outcome === 'lost'); // the picker waits on a kept sale
            await tap('pay-now-confirm');
            const second = send.mock.calls[1][0];
            if (outcome === 'lost') expect(second).toEqual(first);
            else expect([second.requestId === first.requestId, second.hours]).toEqual([false, 1]);
            expect(onDone).toHaveBeenCalledWith({ released: true, held: null });
        });
    }

    it('the page left and opened again: the kept sale is still sent again, in the warning ink, light and dark', async () => {
        for (const dark of [false, true]) {
            theme.dark = dark;
            const book = takeUpUnansweredBook();
            const send = vi.fn().mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValue({ success: true, released: true, replay: true });
            draw({ send, unanswered: book });
            await tap('pay-now');
            await tap('pay-now-confirm');
            unmount();
            draw({ send, unanswered: book });
            await tap('pay-now');
            expect(q('pay-now-lost')!.textContent).toBe(LOST_LINE);
            expect(JSON.parse(q('pay-now-lost')!.getAttribute('data-style')!).color).toBe((dark ? darkColors : lightColors).feedback.warning.fg);
            await tap('pay-now-confirm');
            expect(send.mock.calls[1][0]).toEqual(send.mock.calls[0][0]);
            unmount();
        }
    });

    it(`past ${MONEY_RESEND_HOURS} h: the aged line, the picker, and Confirm sends a new sale with a new id (red if the old one is sent)`, async () => {
        const clock = { now: 1_000_000 };
        const book = takeUpUnansweredBook(() => clock.now);
        const send = vi.fn().mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValue({ success: true, released: true });
        draw({ send, unanswered: book });
        await tap('pay-now');
        await tap('pay-now-confirm');
        unmount();
        clock.now += MONEY_RESEND_HOURS * 3_600_000;
        draw({ send, unanswered: book });
        await tap('pay-now');
        expect(q('pay-now-lost')).toBeNull();
        expect(q('pay-now-aged')!.textContent).toBe(t(PAY_NOW_WORDS.aged, { seller: 'Alice' }));
        expect(q('each-take-up')).not.toBeNull();
        await tap('pay-now-confirm');
        expect(send.mock.calls[1][0].requestId).not.toBe(send.mock.calls[0][0].requestId);
    });
});

describe('the item page and the request (pins)', () => {
    const page = read('../../app/post/[id].tsx');

    it('the component\'s own book is core\'s, made once for the app (the retry-door table in test-enterprise-take-up names this line)', () => {
        const src = read('../../components/PayNow.tsx');
        expect(src).toContain('const UNANSWERED = takeUpUnansweredBook();');
        expect(src).not.toMatch(/new Map|AsyncStorage|SecureStore/);
    });

    it('the item page shows Pay now by core\'s rule, where deals are on, beside the member\'s own take-up, with its checks', () => {
        expect(page).toContain('const payNowHere = escrowOn && payNowShown({ features: nodeProfile?.features, listing: post, me, member: !!identity });');
        const accept = page.indexOf("t('🤝 Accept Offer')");
        const payNow = page.indexOf('<PayNow ');
        expect(accept).toBeGreaterThan(0);
        expect(payNow).toBeGreaterThan(accept);
        expect(page.slice(accept, payNow)).not.toContain(') : (');
        expect(page).toContain('beforeOpen={payNowGate} send={payNowMarketplacePost}');
    });

    it('held, not released: the node\'s words, and a way to Your deals, where Release is', () => {
        expect(page).toContain("Alert.alert(t('Your deals'), answer.held ?? t(PAY_NOW_WORDS.held), [");
        expect(page).toContain("{ text: t('Your deals'), onPress: () => router.replace({ pathname: '/(tabs)/market', params: { tab: 'deals', dealsTab: 'pending' } }) },");
    });

    it('db.ts sends the body unchanged to the Pay now door (red if a key field is added or the path changes)', () => {
        expect(read('../db.ts')).toContain("return _signedRequest('/api/marketplace/posts/pay-now', body);");
    });
});
