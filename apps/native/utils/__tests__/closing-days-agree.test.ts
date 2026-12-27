/**
 * Home and the poll's own card say the same number of days until a poll closes, and so do Commons' Decide and a group's or an
 * enterprise's vote (the owed phone walk of 25 Dec 2026, Also seen 4: Home "closes in 49 days", the poll's page "Closes in 48d").
 *
 * The invariant: every line on the phone that says in days when a poll or a vote closes counts days on the member's calendar,
 * core's one count (closingDaysAway), and the card, Decide and a group's vote are core's own words (pollClosesWords,
 * decisionTimeLeft, scopedClosesWords). One table: each row x each line -> the same number. Then the screens: each says it
 * through core, with no day count of its own.
 *
 * Fails before the fix: the card (components/PollCard.tsx) counted whole 24 hours and Decide (components/DecideSection.tsx)
 * rounded part days up, each with its own rule (the source rows), and the walk's row read 48 on the card.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { closingDaysAway, decisionTimeLeft, formatDate, pollClosesWords, scopedClosesWords, setLanguage } from '@beanpool/core';
import { closesInWords } from '../needs-you';

const savedTz = process.env.TZ;
beforeEach(() => setLanguage('en'));
afterEach(() => {
    if (savedTz === undefined) delete process.env.TZ; else process.env.TZ = savedTz;
    setLanguage('en');
});

type At = [number, number, number, number, number];
const local = ([y, m, d, h, mi]: At) => new Date(y, m - 1, d, h, mi).getTime();

// [what it is, time zone, now on the member's clock, the close on it, days on the calendar]. All two days or more away.
const ROWS: Array<[string, string, At, At, number]> = [
    ["the walk's poll", 'Australia/Sydney', [2026, 12, 25, 10, 0], [2027, 2, 12, 9, 0], 49],
    ['later in the day it closes', 'Australia/Sydney', [2026, 12, 25, 10, 0], [2026, 12, 29, 11, 0], 4],
    ['late at night, closing just after midnight', 'America/New_York', [2026, 11, 3, 23, 30], [2026, 11, 6, 0, 30], 3],
    ['across clocks going forward', 'Europe/Berlin', [2027, 3, 26, 12, 0], [2027, 3, 30, 11, 30], 4],
    ['UTC+14 over the new year', 'Pacific/Kiritimati', [2026, 12, 31, 20, 0], [2027, 1, 3, 8, 0], 3],
];

describe('Home, the poll card, Decide and a group vote count the same days', () => {
    for (const [what, zone, now, closes, days] of ROWS) {
        it(`${zone}: ${what}`, () => {
            process.env.TZ = zone;
            const n = local(now);
            const iso = new Date(local(closes)).toISOString();
            expect(closingDaysAway(iso, n)).toBe(days);
            expect(closesInWords(iso, n), "Home's poll and vote lines").toBe(`closes in ${days} days`);
            // The card names the day itself (one date style, "Closes 12 Feb"): the day `days` days on, the one Home counts to.
            const from = new Date(n);
            expect(pollClosesWords(iso, false, n), "the poll's card, grid tile and page")
                .toBe(`Closes ${formatDate(new Date(from.getFullYear(), from.getMonth(), from.getDate() + days), 'day-month')}`);
            expect(decisionTimeLeft(iso, n), "Commons' Decide").toBe(`${days} days left`);
            expect(scopedClosesWords(iso, n), "a group's or an enterprise's vote").toBe(`closes in ${days} days`);
        });
    }

    it('tomorrow is tomorrow on Home and the next day on the card', () => {
        process.env.TZ = 'Australia/Sydney';
        const n = local([2026, 12, 25, 10, 0]);
        const iso = new Date(local([2026, 12, 26, 13, 0])).toISOString();
        expect(closesInWords(iso, n)).toBe('closes tomorrow');
        expect(pollClosesWords(iso, false, n)).toBe('Closes 26 Dec');
    });
});

describe('each screen says it through core, with no day count of its own', () => {
    const src = (rel: string) => readFileSync(resolve(__dirname, '../..', rel), 'utf8');
    it("the poll's card (and its grid tile, which takes the card's words)", () => {
        const card = src('components/PollCard.tsx');
        expect(card).toMatch(/return pollClosesWords\(/);
        expect(card).not.toMatch(/Closes in \{n\}d/);
        expect(src('components/PollGridTile.tsx')).toMatch(/pollStatusWords\(/);
    });
    it("Commons' Decide", () => {
        const decide = src('components/DecideSection.tsx');
        expect(decide).toMatch(/decisionTimeLeft\(item\.closesAt\)/);
        expect(decide).not.toMatch(/Math\.ceil\(diffMs/);
    });
    it("Home's poll line is the card's own words", () => {
        expect(src('components/home/HomeCardBodies.tsx')).toMatch(/sub=\{pollClosesWords\(card\.poll\.closesAt, false, now\)\}/);
    });
    it("Home's lines", () => {
        expect(src('utils/needs-you.ts')).toMatch(/const days = closingDaysAway\(closes, now\)/);
    });
});
