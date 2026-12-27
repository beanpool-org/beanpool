/**
 * On the web, Home names the day a poll closes and the poll's own card counts the days to it: the same day (the owed phone
 * walk of 25 Dec 2026, Also seen 4, checked on the web too). Commons' Decide and a group's or an enterprise's vote count the
 * same days.
 *
 * The invariant: every line on the web that says when a poll or a vote closes in days counts days on the member's calendar,
 * core's one count (closingDaysAway): Home's "closes tomorrow", "closes Fri" or "closes 12 Feb" is that many days from today,
 * and the card, Decide and a group's vote are core's own words (pollClosesWords, decisionTimeLeft, scopedClosesWords). One
 * table: each row x each line. Then the screens: each says it through core, with no day count of its own.
 *
 * Fails before the fix: the card (components/PollCard.tsx) counted whole 24 hours and Decide (components/DecideSection.tsx)
 * rounded part days up, each with its own rule (the source rows): the walk's row was "Closes in 48d" beside Home's 12 Feb,
 * 49 days on.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { closingDaysAway, decisionTimeLeft, formatDate, pollClosesWords, scopedClosesWords, setLanguage } from '@beanpool/core';
import { closesIn } from './home-cards';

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
    ['a fortnight, at UTC-11', 'Pacific/Pago_Pago', [2026, 12, 20, 22, 0], [2027, 1, 3, 23, 0], 14],
];

describe("Home's day and the card's count agree, and Decide and a group vote count the same", () => {
    for (const [what, zone, now, closes, days] of ROWS) {
        it(`${zone}: ${what}`, () => {
            process.env.TZ = zone;
            const n = local(now);
            const at = new Date(local(closes));
            const iso = at.toISOString();
            expect(closingDaysAway(iso, n)).toBe(days);
            // Home names the day itself: its weekday within the week, its date after.
            expect(closesIn(iso, n), "Home's Decide card").toBe(days < 7 ? `closes ${formatDate(at, 'weekday')}` : `closes ${formatDate(at, 'day-month')}`);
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
        expect(closesIn(iso, n)).toBe('closes tomorrow');
        expect(pollClosesWords(iso, false, n)).toBe('Closes 26 Dec');
    });
});

describe('each screen says it through core, with no day count of its own', () => {
    const src = (rel: string) => readFileSync(resolve(__dirname, '..', rel), 'utf8');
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
        expect(src('pages/HomePage.tsx')).toMatch(/const pollCloses = pollClosesWords\(d\.poll\.closesAt, false, now\)/);
    });
    it("Home's lines", () => {
        const home = src('lib/home-cards.ts');
        expect(home.match(/const days = closingDaysAway\(at, now\)/g)?.length).toBe(2);
        expect(home).not.toMatch(/dayStart\(/);
    });
});
