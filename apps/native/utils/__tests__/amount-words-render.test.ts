// @vitest-environment jsdom
/**
 * How an amount is drawn on the phone (components/CurrencyDisplay.tsx; money words §2.2): a number and the word, always, the
 * word from core with its plural form and its place in the language, small beside a card's figure. No picture stands for the
 * unit, and zero has no sign. The web's twin is apps/pwa/src/components/BeansAmount.test.tsx.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => {
    const el = (tag: string) => ({ children, testID }: { children?: unknown; testID?: string }) => createElement(tag, testID ? { 'data-testid': testID } : null, children as any);
    const flatten = (s: unknown) => Object.assign({}, ...[s].flat(4).filter((x) => x && typeof x === 'object'));
    return { Platform: { OS: 'android' }, StyleSheet: { create: <T,>(s: T) => s, flatten }, View: el('div'), Text: el('span'), Image: el('img') };
});
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}) } }));
vi.mock('../nodes', () => ({ getSavedNodes: async () => [] }));

import { formatHundredths, setLanguage } from '@beanpool/core';
import { CurrencyDisplay } from '../../components/CurrencyDisplay';

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; setLanguage('en'); });

function draw(props: Record<string, unknown>): HTMLElement {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(createElement(CurrencyDisplay, props as any) as any));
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

    it('nothing read is a dash and the word, never 0', () => {
        expect(draw({ amount: '—' }).textContent).toBe('— Beans');
    });
});
