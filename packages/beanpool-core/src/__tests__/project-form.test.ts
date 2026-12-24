/**
 * The form that starts a project, one rule on both apps (sweep of 23 Dec 2026, bundle B16: P40, S13; project-form.ts).
 *
 * The invariant: a project's goal is Beans to whole hundredths, and its deadline is a day on the calendar of the member who
 * chose it. The project shows that day, takes pledges until the end of that day where it was chosen, and the day is today
 * at the earliest and maxProjectExpiryDays ahead at the latest. It is walked here as a table: each time zone a member may
 * be in, each way an app picks the day (the web's date field gives YYYY-MM-DD, the phone's picker a Date at whatever time
 * of day it opened), and what each part of the app then says.
 *
 * Before this, the web sent `new Date('2026-12-31').toISOString()`, UTC midnight: in New York the project showed 30 Dec
 * and closed at 19:00 on the 31st. The phone sent the picker's Date as it was: the project closed at that time of day on
 * the 1st, a day late.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deadlineDaysRemaining, isPastDeadline, pledgeReturnAt, takesPledges } from '../enterprise-pledge.js';
import { localDay } from '../home-tips.js';
import {
    DEFAULT_PROJECT_EXPIRY_DAYS, PROJECT_GOAL_MAX_CHARS, projectDeadlineAt, projectDeadlineDays, projectDeadlineRefusal, readProjectGoal,
} from '../project-form.js';
import { formatDate, setLanguage } from '../words.js';

const savedTz = process.env.TZ;
beforeEach(() => setLanguage('en'));
afterEach(() => {
    if (savedTz === undefined) delete process.env.TZ; else process.env.TZ = savedTz;
    setLanguage('en');
});

/** A moment on the member's own clock (process.env.TZ), as ms. */
const local = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();
const MINUTE = 60 * 1000;
/** The badge's number, -0 read as 0 (Math.ceil of a part day gone is -0, and toBe tells them apart). */
const badge = (deadline: string, now: number) => deadlineDaysRemaining(deadline, now) + 0;

/** An open project with a goal, as both apps' cards read it, ending on `deadlineAt`. */
const project = (deadlineAt: string) => ({ goalAmount: 50000, currentAmount: 1000, status: 'active', lifecycle: 'bounded', deadlineAt });

// [time zone, the day picked, what the project shows in English]. No clock change falls on these days.
const DAYS: Array<[string, string, string]> = [
    ['America/New_York', '2026-12-31', '31 Dec 2026'],      // UTC-5: the sweep's case
    ['America/Los_Angeles', '2026-07-15', '15 Jul 2026'],   // UTC-7, summer time
    ['Pacific/Pago_Pago', '2026-12-31', '31 Dec 2026'],     // UTC-11
    ['UTC', '2026-12-31', '31 Dec 2026'],
    ['Europe/Berlin', '2027-03-01', '1 Mar 2027'],          // UTC+1
    ['Australia/Sydney', '2026-12-31', '31 Dec 2026'],      // UTC+11, summer time
    ['Australia/Brisbane', '2026-06-30', '30 Jun 2026'],    // UTC+10
    ['Pacific/Kiritimati', '2026-12-31', '31 Dec 2026'],    // UTC+14
];

describe('a deadline is the day picked, in every time zone, on both apps', () => {
    for (const [zone, day, shown] of DAYS) {
        it(`${zone}: picking ${day}`, () => {
            process.env.TZ = zone;
            const [y, m, d] = day.split('-').map(Number);
            const sent = projectDeadlineAt(day)!;
            expect(sent, 'the web sends an instant').toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

            // The phone's picker gives a Date at the time of day it opened: every time of day sends what the web sends.
            for (const [h, mi] of [[0, 0], [0, 30], [9, 15], [12, 0], [23, 59]]) {
                expect(projectDeadlineAt(localDay(new Date(y, m - 1, d, h, mi))), `phone at ${h}:${mi}`).toBe(sent);
            }

            // It shows the day picked, as both apps write a date.
            expect(formatDate(new Date(sent), 'day-month-year'), 'shown').toBe(shown);
            expect(localDay(new Date(sent)), 'its day').toBe(day);

            // The badge: a day to go the day before, "Ends today" all through the day.
            expect(badge(sent, local(y, m, d - 1, 12)), 'the day before').toBe(1);
            expect(badge(sent, local(y, m, d, 0, 1)), 'its first minute').toBe(0);
            expect(badge(sent, local(y, m, d, 23, 59)), 'its last minute').toBe(0);

            // Pledges: taken until the end of that day on the member's clock, and not a minute after.
            expect(isPastDeadline(sent, local(y, m, d, 23, 59)), 'open at 23:59').toBe(false);
            expect(takesPledges(project(sent), local(y, m, d, 23, 59)), 'takes pledges at 23:59').toBe(true);
            expect(isPastDeadline(sent, local(y, m, d + 1, 0, 0)), 'closed at midnight').toBe(true);
            expect(takesPledges(project(sent), local(y, m, d + 1, 0, 1)), 'no pledges after the day').toBe(false);

            // Unfunded pledges go back at the start of the end date + 7, on the member's calendar.
            expect(pledgeReturnAt(sent), 'the return day').toBe(local(y, m, d + 7));
        });
    }

    it('a clock change on the day itself moves the close by its hour (core counts a day as 24 hours)', () => {
        // Sydney's clocks go back an hour on 5 Apr 2026 (a 25-hour day) and forward on 4 Oct 2026 (a 23-hour day). The node
        // has no zone of its own to count a calendar day in, so a deadline is the 24 hours from its start: shown on the right
        // day either way, closing an hour early on the long day and an hour late on the short one.
        process.env.TZ = 'Australia/Sydney';
        const long = projectDeadlineAt('2026-04-05')!;
        expect(formatDate(new Date(long), 'day-month-year')).toBe('5 Apr 2026');
        expect(isPastDeadline(long, local(2026, 4, 5, 22, 59))).toBe(false);
        expect(isPastDeadline(long, local(2026, 4, 5, 23, 0))).toBe(true);
        const short = projectDeadlineAt('2026-10-04')!;
        expect(formatDate(new Date(short), 'day-month-year')).toBe('4 Oct 2026');
        expect(isPastDeadline(short, local(2026, 10, 5, 0, 59))).toBe(false);
        expect(isPastDeadline(short, local(2026, 10, 5, 1, 0))).toBe(true);
    });

    it('a day whose midnight a clock change skips starts at its first hour, and is still that day', () => {
        // Chile moves its clocks forward at midnight (6 Sep 2026): there is no 00:00.
        process.env.TZ = 'America/Santiago';
        const sent = projectDeadlineAt('2026-09-06')!;
        expect(localDay(new Date(sent))).toBe('2026-09-06');
        expect(formatDate(new Date(sent), 'day-month-year')).toBe('6 Sep 2026');
    });

    it('text that names no real day is no deadline to send', () => {
        process.env.TZ = 'UTC';
        for (const day of ['', 'soon', '2026-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '2026-12-31T00:00:00Z', '31/12/2026']) {
            expect(projectDeadlineAt(day), day).toBeNull();
        }
        expect(projectDeadlineAt('2028-02-29'), 'a leap day').not.toBeNull();
        expect(projectDeadlineAt('0099-06-01'), 'year 99 is year 99, not 1999').toBe('0099-06-01T00:00:00.000Z');
    });
});

describe('the days a new project may end on: today to maxProjectExpiryDays ahead, on the member calendar', () => {
    // [time zone, now on the member's clock, maxDays, first, last]
    const RANGES: Array<[string, [number, number, number, number, number], number, string, string]> = [
        ['America/New_York', [2026, 12, 23, 21, 0], 365, '2026-12-23', '2027-12-23'],    // 02:00 UTC on the 24th
        ['Australia/Sydney', [2026, 12, 24, 8, 0], 365, '2026-12-24', '2027-12-24'],     // 21:00 UTC on the 23rd
        ['Pacific/Kiritimati', [2026, 12, 31, 23, 59], 30, '2026-12-31', '2027-01-30'],
        ['UTC', [2028, 2, 29, 12, 0], 365, '2028-02-29', '2029-02-28'],
        ['Europe/Berlin', [2026, 3, 28, 12, 0], 1, '2026-03-28', '2026-03-29'],          // the 29th is 23 hours long
    ];
    for (const [zone, [y, mo, d, h, mi], maxDays, first, last] of RANGES) {
        it(`${zone} at ${y}-${mo}-${d} ${h}:${mi}, ${maxDays} days`, () => {
            process.env.TZ = zone;
            const now = new Date(local(y, mo, d, h, mi));
            expect(projectDeadlineDays(maxDays, now)).toEqual({ first, last });
            expect(projectDeadlineRefusal(first, maxDays, now), 'today').toBeNull();
            expect(projectDeadlineRefusal(last, maxDays, now), 'the last day').toBeNull();
            const before = localDay(new Date(y, mo - 1, d - 1));
            const after = localDay(new Date(Number(last.slice(0, 4)), Number(last.slice(5, 7)) - 1, Number(last.slice(8)) + 1));
            expect(projectDeadlineRefusal(before, maxDays, now), 'yesterday').toBe("A project's deadline can't be in the past.");
            expect(projectDeadlineRefusal(after, maxDays, now), 'a day past the last').toBe(`A project's deadline can be at most ${maxDays} days away.`);
            expect(projectDeadlineRefusal('2026-02-30', maxDays, now), 'no such day').toBe("A project's deadline must be a day on the calendar.");

            // What the node is sent for today and the last day is inside the node's own window (routes/project-deadline.ts:
            // no earlier than 36 hours ago, no later than maxDays days and one day ahead).
            const nowMs = now.getTime();
            for (const day of [first, last]) {
                const sent = Date.parse(projectDeadlineAt(day)!);
                expect(sent, `${day} not past for the node`).toBeGreaterThanOrEqual(nowMs - 36 * 60 * MINUTE);
                expect(sent - nowMs, `${day} not too far for the node`).toBeLessThanOrEqual(maxDays * 24 * 60 * MINUTE + 24 * 60 * MINUTE);
            }
        });
    }

    it('no limit read yet is the node default, 365 days', () => {
        process.env.TZ = 'UTC';
        const now = new Date(Date.UTC(2026, 11, 23, 12));
        expect(DEFAULT_PROJECT_EXPIRY_DAYS).toBe(365);
        expect(projectDeadlineDays(Number.NaN, now)).toEqual({ first: '2026-12-23', last: '2027-12-23' });
    });
});

describe('the goal: Beans to whole hundredths, in the member language, on both apps', () => {
    // [language, typed, whole hundredths or null when refused, the refusal says why]
    const GOALS: Array<[('en' | 'fr' | 'de'), string, number | null, boolean]> = [
        ['en', '500', 50000, false],
        ['en', '2.50', 250, false],        // P40: the web's step="1" refused this
        ['en', '2.5', 250, false],
        ['en', '0.01', 1, false],
        ['en', '1000.50', 100050, false],  // seven characters: the phone's box held six
        ['en', '999999.99', 99999999, false],
        ['fr', '2,5', 250, false],
        ['de', '1000,50', 100050, false],
        ['en', '', null, false],
        ['en', '0', null, false],
        ['en', '0.00', null, false],
        ['en', '-5', null, false],
        ['en', 'abc', null, false],
        ['en', '2.505', null, true],       // a third decimal
        ['en', '1,000', null, true],       // a thousand, or one?
        ['fr', '1.000', null, true],
        ['en', '1.2.3', null, true],
    ];
    for (const [lang, typed, value, explained] of GOALS) {
        it(`${lang} "${typed}"`, () => {
            setLanguage(lang);
            const read = readProjectGoal(typed);
            if (value === null) {
                expect(read.ok).toBe(false);
                expect(!read.ok && read.words !== null, 'says why').toBe(explained);
            } else {
                expect(read).toEqual({ ok: true, value });
            }
            expect(readProjectGoal(typed, lang), 'the same in its own language, given').toEqual(read);
        });
    }

    it('the goal box on both apps holds the longest goal it takes', () => {
        expect('999999.99'.length).toBeLessThanOrEqual(PROJECT_GOAL_MAX_CHARS);
    });
});
