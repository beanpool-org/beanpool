// @vitest-environment jsdom
/**
 * How an amount is drawn on the phone (components/CurrencyDisplay.tsx; money words §2.2): a number and the word, always, the
 * word from core with its plural form and its place in the language, small beside a card's figure. No picture stands for the
 * unit, and zero has no sign. The web's twin is apps/pwa/src/components/BeansAmount.test.tsx.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readdirSync, readFileSync } from 'node:fs';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => {
    const flatten = (s: unknown) => Object.assign({}, ...[s].flat(4).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => ({ children, testID, style }: { children?: unknown; testID?: string; style?: unknown }) =>
        createElement(tag, { 'data-testid': testID, 'data-font': flatten(style).fontSize }, children as any);
    return { Platform: { OS: 'android' }, StyleSheet: { create: <T,>(s: T) => s, flatten }, View: el('div'), Text: el('span'), Image: el('img') };
});
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) } }));
vi.mock('../nodes', () => ({ getSavedNodes: async () => [] }));

import { beansAmount, formatHundredths, setLanguage, type UiLang } from '@beanpool/core';
import { CurrencyDisplay } from '../../components/CurrencyDisplay';
import { ListingPrice } from '../../components/ListingPrice';

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; setLanguage('en'); });

function draw(props: Record<string, unknown>, component: unknown = CurrencyDisplay): HTMLElement {
    act(() => root?.unmount());
    host?.remove();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(createElement(component as any, props as any) as any));
    expect(host.querySelector('img'), 'no picture stands for the unit').toBeNull();
    return host;
}
const words = (el: HTMLElement) => Array.from(el.querySelectorAll('[data-testid="amount-word"]')).map((e) => e.textContent);
const amount = (amount_c: number, extra: Record<string, unknown> = {}) => ({ amount: formatHundredths(amount_c), amount_c, ...extra });

describe('an amount on the phone is a number and the word', () => {
    it.each([
        [0, '0 Beans'], [1, '0.01 Beans'], [100, '1 Bean'], [1500, '15 Beans'], [1478, '14.78 Beans'], [-5000, '−50 Beans'],
    ])('%i hundredths: "%s"', (amount_c, shown) => {
        expect(draw(amount(amount_c)).textContent).toBe(shown);
    });

    it('a signed figure keeps its sign beside the word', () => {
        expect(draw({ amount: '+120', amount_c: 12000 }).textContent).toBe('+120 Beans');
    });

    it('a figure that is one Bean with no hundredths handed over still reads "1 Bean"', () => {
        expect(draw({ amount: '−1' }).textContent).toBe('−1 Bean');
    });

    it('on a card the word is its own small text beside the large figure', () => {
        const el = draw(amount(1500, { small: true, style: { fontSize: 20 } }));
        expect(el.textContent).toBe('15 Beans');
        expect(words(el)).toEqual([' Beans']);
    });

    it('a rate is said in words', () => {
        expect(draw(amount(2000, { per: 'hourly' })).textContent).toBe('20 Beans an hour');
    });

    it.each([[100, 'боб'], [200, 'боба'], [500, 'бобов'], [2100, 'боб']])('the plural form is the language\'s own: %i hundredths, "%s"', (amount_c, word) => {
        setLanguage('ru', [JSON.parse(readFileSync(`${__dirname}/../../../../packages/beanpool-core/words/ru.json`, 'utf8'))]);
        expect(draw(amount(amount_c)).textContent).toBe(`${formatHundredths(amount_c)} ${word}`);
    });

    // Arabic writes one and two Beans without a digit: the sign, handed over with the digit, was lost with it (#3519 r2).
    const WORDS = `${__dirname}/../../../../packages/beanpool-core/words`;
    const EVERY = ['en', ...readdirSync(WORDS).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -'.json'.length))] as UiLang[];
    it.each(EVERY)('one and two Beans keep their sign in every language: %s', (lang) => {
        setLanguage(lang, lang === 'en' ? [] : [JSON.parse(readFileSync(`${WORDS}/${lang}.json`, 'utf8'))]);
        for (const c of [100, 200]) for (const sign of ['+', '−']) for (const small of [true, false]) {
            const says = draw({ amount: `${sign}${formatHundredths(c)}`, amount_c: sign === '−' ? -c : c, small }).textContent!;
            const plain = beansAmount(c);
            const figure = formatHundredths(c);
            expect(says, `${sign}${c}`).toBe(plain.includes(figure) ? plain.replace(figure, `${sign}${figure}`) : `${sign}${plain}`);
        }
    });

    it('nothing read is a dash and the word, never 0', () => {
        expect(draw({ amount: '—' }).textContent).toBe('— Beans');
    });
});

describe("a listing's price on a card: the word is small beside the figure, for each one too (rule 5)", () => {
    const PANELS = { type: 'offer', price_c: 30000, price_type: 'each', units_left: 20, lot_units: 20, lot_price_c: 550000 };
    const price = (over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => {
        const p: Record<string, any> = { ...PANELS, ...over };
        return draw({ price_c: p.price_c, type: p.type, per: p.price_type, style: { fontSize: 16 }, listing: p, ...extra }, ListingPrice);
    };
    const small = (el: HTMLElement) => Array.from(el.querySelectorAll('[data-testid="amount-word"]')).map((e) => [e.textContent, Number(e.getAttribute('data-font'))]);

    it.each([
        ['a price', { price_type: 'fixed' }, '300 Beans', ' Beans'],
        ['an hour', { price_type: 'hourly' }, '300 Beans an hour', ' Beans an hour'],
        ['each', {}, '300 Beans each', ' Beans each'],
    ])('%s: the figure at the card\'s size, the words at 11', (_kind, over, says, word) => {
        const el = price(over);
        expect(el.textContent).toBe(says);
        expect(small(el)).toEqual([[word, 11]]);
    });

    it('the price for all, on its line: its own figure, its words no larger than it', () => {
        const el = price({}, { showAll: true });
        const all = el.querySelector('[data-testid="listing-price-all"]')!;
        expect(all.textContent!.trim()).toBe('all 5,500 Beans');
        expect(small(all as HTMLElement).map(([w]) => w)).toEqual(['all ', ' Beans']);
        for (const [, size] of small(el)) expect(size as number).toBeLessThanOrEqual(13);
    });

    it('Free is words and no figure', () => {
        expect(price({ price_c: 0, price_type: 'fixed' }).textContent).toBe('Free');
    });
});
