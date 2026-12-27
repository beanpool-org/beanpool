/**
 * How an amount is drawn on the web (components/BeansAmount.tsx; money words §2.2): a number and the word, always, the word
 * from core with its plural form and its place in the language, small beside the figure. No picture stands for the unit, and
 * zero has no sign. The phone's twin is apps/native/utils/__tests__/amount-words-render.test.ts.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { formatHundredths, setLanguage } from '@beanpool/core';
import { BeansAmount } from './BeansAmount';

afterEach(() => { cleanup(); setLanguage('en'); });

function draw(props: Parameters<typeof BeansAmount>[0]) {
    const { container } = render(<BeansAmount {...props} />);
    expect(container.querySelector('img'), 'no picture stands for the unit').toBeNull();
    return container;
}
const words = (el: HTMLElement) => Array.from(el.querySelectorAll('[data-amount-word]')).map((e) => e.textContent);

describe('an amount on the web is a number and the word', () => {
    it.each([
        [0, '0 Beans'], [1, '0.01 Beans'], [100, '1 Bean'], [1478, '14.78 Beans'], [150000, '1,500 Beans'], [-5000, '−50 Beans'],
    ])('%i hundredths: "%s"', (amount_c, shown) => {
        expect(draw({ amount_c }).textContent).toBe(shown);
    });

    it('a row of Beans moving wears its sign; zero never does', () => {
        expect(draw({ amount_c: 1000, sign: '+' }).textContent).toBe('+10 Beans');
        cleanup();
        expect(draw({ amount_c: 1000, sign: '−' }).textContent).toBe('−10 Beans');
        cleanup();
        expect(draw({ amount_c: 0, sign: '−' }).textContent).toBe('0 Beans');
    });

    it('the word is small beside the figure', () => {
        const el = draw({ amount_c: 1500 });
        expect(words(el)).toEqual([' Beans']);
    });

    it('a rate is said in words, never "/hr"', () => {
        expect(draw({ amount_c: 2000, per: 'hourly' }).textContent).toBe('20 Beans an hour');
        cleanup();
        expect(draw({ amount_c: 100, per: 'per_kg' }).textContent).toBe('1 Bean a kilo');
        cleanup();
        expect(draw({ amount_c: 2000, per: 'fixed' }).textContent).toBe('20 Beans');
    });

    it.each([[100, 'боб'], [200, 'боба'], [500, 'бобов']])('the plural form is the language\'s own: %i hundredths, "%s"', (amount_c, word) => {
        setLanguage('ru', [JSON.parse(readFileSync(path.resolve(__dirname, '../../../../packages/beanpool-core/words/ru.json'), 'utf8'))]);
        expect(draw({ amount_c }).textContent).toBe(`${formatHundredths(amount_c)} ${word}`);
    });

    it.each([[-100, '−'], [-200, '−'], [100, ''], [200, '']])('Arabic writes one and two Beans without a digit, and the sign stays in front: %i hundredths', (amount_c, sign) => {
        setLanguage('ar', [JSON.parse(readFileSync(path.resolve(__dirname, '../../../../packages/beanpool-core/words/ar.json'), 'utf8'))]);
        const plain = draw({ amount_c: Math.abs(amount_c) }).textContent;
        expect(plain).not.toMatch(/[\d+−]/);
        cleanup();
        expect(draw({ amount_c }).textContent).toBe(`${sign}${plain}`);
        cleanup();
        expect(draw({ amount_c: Math.abs(amount_c), sign: '+' }).textContent).toBe(`+${plain}`);
    });

    it('where there is no figure: what was handed over, or a dash, and the word', () => {
        expect(draw({ amount_c: undefined, unknown: '?' }).textContent).toBe('? Beans');
        cleanup();
        expect(draw({ amount_c: null }).textContent).toBe('— Beans');
    });
});
