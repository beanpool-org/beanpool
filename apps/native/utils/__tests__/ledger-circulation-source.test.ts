/**
 * The phone Wallet's Community Circulation box (PR #2020 fix round 1, as on the web): its figure is core's
 * monthlyCirculation, the ledger's own brackets, never a hand copy; and at or under the 200 Beans fee-free line it says
 * so in words instead of "0.00 per month → commons pool".
 *
 * Read from the source, as ledger-header-scrolls.test.ts does: the native suite draws no screens (vitest.config.ts).
 * The figure itself is pinned against the ledger in packages/beanpool-core/src/__tests__/circulation.test.ts.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { monthlyCirculation } from '@beanpool/core';

const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', '(tabs)', 'ledger.tsx'), 'utf8');
const box = src.slice(src.indexOf('{/* ── Community Circulation ── */}'), src.indexOf('{/* ── Project Pledges ── */}'));

describe("the phone Wallet's Community Circulation box", () => {
    it('reads the month from core and keeps no copy of the brackets', () => {
        // The balance in whole hundredths (getBalance's balance_c), as core's brackets are.
        expect(src).toMatch(/const monthly = monthlyCirculation\(balanceState\.balance_c\);/);
        expect(src).not.toMatch(/\{ m: 200, r: 0\.0 \}|maxInBracket|0\.025/);
        expect(src).not.toMatch(/CIRC_TICKS/);
    });

    it('says the month in core\'s one sentence, with the next run only when something goes', () => {
        expect(box.length).toBeGreaterThan(0);
        // core monthlyFeeLine: the amount above the line, and "None. You hold 200 Beans or less." at or under it.
        expect(box).toContain('{monthlyFeeLine(balanceState.balance_c)}');
        expect(box).toContain("testID={monthly > 0 ? 'ledger-circulation-fee' : 'ledger-circulation-free'}");
        expect(box).toMatch(/\{monthly > 0 && \(\s*<Text[^>]*>\s*\{tn\(daysUntil,/);
        // The amount is said once: no figure of its own beside the sentence.
        expect(box).not.toContain('<CurrencyDisplay');
    });

    it('is nothing for the example member (85 Beans) and at 200, something just above', () => {
        // Whole hundredths: 85 Beans is 8500; 100 Beans over the line at 1 % a month is exactly one Bean (100).
        expect(monthlyCirculation(8500)).toBe(0);
        expect(monthlyCirculation(20000)).toBe(0);
        expect(monthlyCirculation(30000)).toBe(100);
    });
});
