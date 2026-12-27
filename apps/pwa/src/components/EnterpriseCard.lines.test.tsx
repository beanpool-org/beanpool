/**
 * The web's card draws core's lines (enterpriseCardView, design §4.3), in core's order, and adds no words of its own but
 * the enterprise's name. The phone's twin is apps/native/utils/__tests__/enterprise-card-lines-render.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { beans, enterpriseCardView } from '@beanpool/core';
import { EnterpriseCard } from './EnterpriseCard';
import type { Treasury } from '../lib/api';

const NOW = Date.parse('2026-12-27T09:00:00.000Z');
const base: Treasury = {
    publicKey: 'e'.repeat(64), name: 'Tool Library', callsign: 'toollibrary', purpose: 'Share tools across town',
    balance_c: 0, creditLine_c: 0, liveOffers: 2, status: 'active', lifecycle: 'ongoing',
    keepers: [{ publicKey: 'k1', callsign: 'keeper1' }],
};
const CASES: Array<[string, Treasury]> = [
    ['zero', base],
    ['owed', { ...base, balance_c: beans(5) }],
    ['owing', { ...base, balance_c: -beans(5) }],
    ['funded', { ...base, lifecycle: 'bounded', goalAmount_c: beans(100), currentAmount_c: beans(100), status: 'completed', earnedSurplus_c: beans(3) }],
    ['paused', { ...base, paused: true }],
    ['raising', { ...base, lifecycle: 'bounded', goalAmount_c: beans(500), currentAmount_c: beans(200), deadlineAt: new Date(NOW + 3 * 86400000).toISOString() }],
];

/** What a member reads: the card's text without the decorative marks a screen reader skips. */
function read(el: HTMLElement, squeeze = true): string {
    const copy = el.cloneNode(true) as HTMLElement;
    for (const hidden of copy.querySelectorAll('span[aria-hidden="true"]')) hidden.remove();
    return squeeze ? copy.textContent!.replace(/\s+/g, '') : copy.textContent!;
}

describe('The web Commons card draws core\'s lines and no others', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); });
    afterEach(() => { vi.useRealTimers(); });

    it.each(CASES)('%s', (_name, treasury) => {
        const view = enterpriseCardView(treasury, NOW);
        const { getByRole } = render(<EnterpriseCard treasury={treasury} />);
        const card = getByRole('button');

        const drawn = [...card.querySelectorAll('[data-testid^="enterprise-line-"]')]
            .map(n => `${n.getAttribute('data-testid')!.replace('enterprise-line-', '')}: ${read(n as HTMLElement, false)}`);
        expect(drawn).toEqual(view.lines.map(l => `${l.id}: ${l.text}`));
        expect([...card.querySelectorAll('[data-testid^="enterprise-badge-"]')].map(n => n.textContent)).toEqual(view.badges.map(b => b.text));

        // Name, badges, then each line (a row's label before its figure): nothing else is read.
        const [meta, ...rest] = view.lines;
        const words = [treasury.name, ...view.badges.map(b => b.text), meta.text, ...rest.map(l => (l.label ?? '') + l.text)];
        expect(read(card)).toBe(words.join('').replace(/\s+/g, ''));
    });

    // Design §4.3 keeps the colours: in the two dark looks a reached goal's bar is the lighter green.
    it.each([['funded', 'dark:bg-emerald-500'], ['raising', 'dark:bg-emerald-600']])('%s: the bar is %s in the dark looks', (name, shade) => {
        const treasury = CASES.find(c => c[0] === name)![1];
        const { getByRole } = render(<EnterpriseCard treasury={treasury} />);
        const bar = getByRole('button').querySelector<HTMLElement>('[style*="width"]')!;
        expect([...bar.classList].filter(c => c.startsWith('dark:bg-'))).toEqual([shade]);
        expect(bar.classList).toContain('bg-bp-commit-fill');
    });
});
