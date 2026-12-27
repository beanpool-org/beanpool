/**
 * How many days away a poll's or a vote's close is: one count, days on the reader's calendar (closing-days.ts; the owed phone
 * walk of 25 Dec 2026, Also seen 4: Home "closes in 49 days", the poll's card "Closes in 48d").
 *
 * The invariant: every line that says in days when a poll or a vote closes gives the number of days from today to the day it
 * closes on the reader's own calendar, whatever the time of day either falls at, and across a clock change. Walked here as a
 * table of time zones, times of day and clock changes, with what whole 24 hours and part days rounded up said instead; and the
 * poll's card on both apps (pollClosesWords), Commons' Decide on both (decisionTimeLeft) and a group's or an enterprise's vote
 * (scopedClosesWords) say that same number. Home's lines are each app's own words over this count:
 * apps/native/utils/__tests__/closing-days-agree.test.ts and apps/pwa/src/lib/closing-days-agree.test.ts.
 *
 * Fails before the fix: closingDaysAway, pollClosesWords and decisionTimeLeft did not exist (each app had its own card rule,
 * whole 24 hours, and its own Decide rule, part days up), and scopedClosesWords counted whole 24 hours (the walk's row said 48).
 *
 * Since 27 Dec 2026 (DESIGN-market-small-screens-2612 §3.3) the poll's card says the day itself, "Closes 12 Feb": the day `days`
 * days on from today, so it still names the day Home and Decide count to. Fails before that: the card said "Closes in 49d".
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closingDaysAway, decisionTimeLeft, pollClosesWords } from '../closing-days.js';
import { scopedClosesWords } from '../scoped-decision.js';
import { formatDate, setLanguage } from '../words.js';

const savedTz = process.env.TZ;
beforeEach(() => setLanguage('en'));
afterEach(() => {
    if (savedTz === undefined) delete process.env.TZ; else process.env.TZ = savedTz;
    setLanguage('en');
});

type At = [number, number, number, number, number];
/** A moment on the reader's own clock (process.env.TZ), as ms. */
const local = ([y, m, d, h, mi]: At) => new Date(y, m - 1, d, h, mi).getTime();
const HOUR = 60 * 60 * 1000;
/** "12 Feb": the day `days` days on from the day `now` falls on, on the reader's calendar. */
const dayOn = (now: number, days: number) => {
    const d = new Date(now);
    return formatDate(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days), 'day-month');
};

// [what it is, time zone, now on the reader's clock, the close on it, days on the calendar, whole 24 hours, part days up].
const CLOSING_ROWS: Array<[string, string, At, At, number, number, number]> = [
    ["the walk's poll", 'Australia/Sydney', [2026, 12, 25, 10, 0], [2027, 2, 12, 9, 0], 49, 48, 49],
    ['later in the day it closes', 'Australia/Sydney', [2026, 12, 25, 10, 0], [2026, 12, 29, 11, 0], 4, 4, 5],
    ['late at night, closing just after midnight', 'America/New_York', [2026, 11, 3, 23, 30], [2026, 11, 6, 0, 30], 3, 2, 3],
    ['the first minutes of a day, closing in its last', 'UTC', [2026, 10, 1, 0, 5], [2026, 10, 11, 23, 55], 10, 10, 11],
    ['across clocks going forward', 'Europe/Berlin', [2027, 3, 26, 12, 0], [2027, 3, 30, 11, 30], 4, 3, 4],
    ['across clocks going back', 'Australia/Sydney', [2027, 4, 2, 12, 0], [2027, 4, 9, 11, 30], 7, 7, 8],
    ['UTC+14 over the new year', 'Pacific/Kiritimati', [2026, 12, 31, 20, 0], [2027, 1, 3, 8, 0], 3, 2, 3],
    ['UTC-11 over the new year', 'Pacific/Pago_Pago', [2026, 12, 31, 22, 0], [2027, 1, 2, 23, 0], 2, 2, 3],
];

describe('days until a close are days on the reader\'s calendar', () => {
    for (const [what, zone, now, closes, days, wholeDays, partDaysUp] of CLOSING_ROWS) {
        it(`${zone}: ${what}`, () => {
            process.env.TZ = zone;
            const n = local(now), at = local(closes);
            // What each line said before, so the row shows the disagreement it closes.
            expect(Math.floor((at - n) / (24 * HOUR)), 'whole 24 hours (the poll card, a group vote)').toBe(wholeDays);
            expect(Math.ceil((at - n) / (24 * HOUR)), 'part days up (Decide)').toBe(partDaysUp);

            expect(closingDaysAway(new Date(at).toISOString(), n)).toBe(days);
            expect(closingDaysAway(at, n), 'as ms').toBe(days);
            expect(closingDaysAway(new Date(at), n), 'as a Date').toBe(days);
            // The poll's card names the day, Decide and a group's or an enterprise's vote count to it (every row is two days or more away).
            const iso = new Date(at).toISOString();
            expect(pollClosesWords(iso, false, n), "the poll's card").toBe(`Closes ${dayOn(n, days)}`);
            expect(decisionTimeLeft(iso, n), 'Decide').toBe(`${days} days left`);
            expect(scopedClosesWords(iso, n), "a group's vote").toBe(`closes in ${days} days`);
        });
    }

    it("each line's hours stay its own: the card under a day, Decide and a group's vote under two", () => {
        process.env.TZ = 'Australia/Sydney';
        const n = local([2026, 12, 25, 22, 0]);
        // 26 hours on, the day after tomorrow on the calendar: the card says that day, the others hours.
        const soon = new Date(local([2026, 12, 27, 0, 0])).toISOString();
        expect(closingDaysAway(soon, n)).toBe(2);
        expect(pollClosesWords(soon, false, n)).toBe('Closes 27 Dec');
        expect(decisionTimeLeft(soon, n)).toBe('26h left');
        expect(scopedClosesWords(soon, n)).toBe('closes in 26 hours');
        expect(pollClosesWords(new Date(local([2026, 12, 26, 3, 0])).toISOString(), false, n), 'one date style, under a day too').toBe('Closes 26 Dec');
        expect(pollClosesWords('soon', false, n), 'no moment named').toBe('Active');
        expect(pollClosesWords(soon, true, n), 'closed').toBe('Closed');
        expect(pollClosesWords(null, false, n), 'no end').toBe('Active');
        expect(pollClosesWords(new Date(n - 1).toISOString(), false, n), 'past its close').toBe('Closed');
        expect(decisionTimeLeft(new Date(n + 5 * 60_000).toISOString(), n)).toBe('5m left');
        expect(decisionTimeLeft(new Date(n).toISOString(), n)).toBe('Closing now');
    });

    it('a day with a clock change still names the day it closes', () => {
        // Sydney's clocks go back at 03:00 on 4 Apr 2027: 24 hours after 00:30 is 23:30 the same day.
        process.env.TZ = 'Australia/Sydney';
        const n = local([2027, 4, 4, 0, 30]);
        const at = new Date(n + 24 * 60 * 60 * 1000 + 60_000).toISOString();
        expect(closingDaysAway(at, n)).toBe(0);
        expect(pollClosesWords(at, false, n)).toBe('Closes 4 Apr');
    });

    it('today is 0, tomorrow 1, yesterday -1; a time that names no moment is NaN', () => {
        process.env.TZ = 'Australia/Sydney';
        const n = local([2026, 12, 25, 10, 0]);
        expect(closingDaysAway(local([2026, 12, 25, 23, 59]), n)).toBe(0);
        expect(closingDaysAway(local([2026, 12, 26, 0, 1]), n)).toBe(1);
        expect(closingDaysAway(local([2026, 12, 24, 23, 0]), n)).toBe(-1);
        expect(closingDaysAway('soon', n)).toBeNaN();
        expect(closingDaysAway(local([2026, 12, 26, 0, 1]), Number.NaN)).toBeNaN();
    });
});
