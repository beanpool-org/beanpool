/**
 * How many days away a poll's or a vote's close is, one count for every line that says it in days on both apps (the owed
 * phone walk of 25 Dec 2026, Also seen 4: Home said a poll "closes in 49 days" while the poll's own card said "Closes in 48d").
 *
 * The count is days on the reader's own calendar, from today to the day it closes: 0 is today, 1 tomorrow, 49 the 49th day
 * from today, whatever the time of day either falls at. Home's "closes tomorrow" and "closes in 4 days" always counted this
 * way; the poll's card and grid tile counted whole 24 hours (a poll closing at 09:00 in 49 days was "48d" at 10:00 today),
 * Commons' Decide list rounded part days up, and a group's or an enterprise's vote counted whole 24 hours.
 *
 * Each line still chooses when to say hours instead (under a day on the card, under two days in Decide); the count is only
 * the number of days once it says days. A clock change between today and that day doesn't move it: a day is a date here,
 * never 24 hours.
 */
import { t, tn } from './words.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The local midnight that starts the day `at` falls on, as ms. */
function startOfLocalDay(at: Date): number {
    return new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
}

/**
 * The days from today to the day `closesAt` falls on, on the device's calendar: 0 today, 1 tomorrow, below 0 a day gone.
 * NaN for a time that names no moment.
 */
export function closingDaysAway(closesAt: string | number | Date, now: number = Date.now()): number {
    const at = closesAt instanceof Date ? closesAt : new Date(closesAt);
    if (!Number.isFinite(at.getTime()) || !Number.isFinite(now)) return NaN;
    // Rounded: a day with a clock change is 23 or 25 hours long, and midnights are whole days apart all the same.
    return Math.round((startOfLocalDay(at) - startOfLocalDay(new Date(now))) / DAY_MS);
}

/**
 * A poll's quiet status on its card, its grid tile and its page, on both apps: Closed, Active (no end), "Closes in 5h" under a
 * day, then "Closes in 49d" in calendar days (closingDaysAway), as Home says them. At least 1 past a day: a day with a clock
 * change can hold 24 hours. `isClosed` is the card's own reading (a completed poll, or one past its close).
 */
export function pollClosesWords(closesAt: string | null | undefined, isClosed: boolean, now: number = Date.now()): string {
    if (isClosed) return t('Closed', undefined, 'poll');
    if (!closesAt) return t('Active', undefined, 'poll');
    const diffMs = new Date(closesAt).getTime() - now;
    if (diffMs <= 0) return t('Closed', undefined, 'poll');
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    if (diffHours < 24) return t('Closes in {n}h', { n: diffHours });
    return t('Closes in {n}d', { n: Math.max(1, closingDaysAway(closesAt, now)) });
}

/**
 * An open Decision's time left on its card in Commons' Decide, on both apps: minutes under the hour, hours under two days, then
 * calendar days (closingDaysAway), so it says the same number as Home's "closes in 4 days". "{n}m" and "{n}h" read the same
 * for every count; days say "1 day left" for one.
 */
export function decisionTimeLeft(closesAt: string, now: number = Date.now()): string {
    const diffMs = new Date(closesAt).getTime() - now;
    if (diffMs <= 0) return t('Closing now');
    const mins = Math.floor(diffMs / 60000);
    if (mins < 60) return tn(mins, '{n}m left', '{n}m left');
    const hours = Math.floor(diffMs / 3600000);
    if (hours < 48) return tn(hours, '{n}h left', '{n}h left');
    return tn(Math.max(1, closingDaysAway(closesAt, now)), '{n} day left', '{n} days left');
}
