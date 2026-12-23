/**
 * The form that starts a project, one rule for both apps (the web's ProjectsPage, the phone's propose-project; sweep of
 * 23 Dec 2026, bundle B16: P40, S13):
 *
 * - Its goal is Beans to whole hundredths, read in the member's own language (parseHundredths): 2.50 is 250, fr "2,5" is
 *   250. The web's number box took whole Beans only (step 1), and the phone's six characters could not hold 1000.50.
 * - Its deadline is a day on the calendar of the member who chose it. Each app sends the start of that day in the
 *   device's own zone, as an instant (toISOString). Core's day rule (enterprise-pledge.ts) reads a deadline as the day
 *   that starts at its instant, so the project shows the day picked and takes pledges until that day is over where it was
 *   picked. The web sent UTC midnight (a day early west of UTC: 31 Dec in New York showed as 30 Dec, and closed at 19:00
 *   on the 31st), and the phone the time of day its picker opened (closed at that time the next day).
 * - The deadline is today at the earliest and at most the community's maxProjectExpiryDays ahead, both counted in days on
 *   the member's calendar. The node holds the same limits (apps/server/src/routes/project-deadline.ts).
 *
 * Nothing about money is decided here: the node still takes any goal in whole hundredths above 0, and the pledge, close
 * and return rules are enterprise-pledge.ts's, unchanged.
 */
import { amountRefusalWords, isAmbiguousAmount } from './amount-input.js';
import { localDay } from './home-tips.js';
import { isHundredths, parseHundredths, type Hundredths } from './hundredths.js';
import { t, type UiLang } from './words.js';

/**
 * The node's own longest project, in days, until the app has read its community's (maxProjectExpiryDays, which
 * GET /api/crowdfund/projects carries beside the list; apps/server/src/config/local-config.ts has the same default).
 */
export const DEFAULT_PROJECT_EXPIRY_DAYS = 365;

/** The goal box holds this many characters on both apps: "999999.99", six whole digits and two decimals. */
export const PROJECT_GOAL_MAX_CHARS = 9;

export type ProjectGoal = { ok: true; value: Hundredths } | { ok: false; words: string | null };

/**
 * The goal box's text as whole hundredths above 0, in `lang` (the device's language when absent). When it is refused,
 * `words` is the sentence that says why for a figure that could mean two numbers or has a third decimal (core's
 * amountRefusalWords); null for an empty box, letters, 0 or below, where each form says it in its own words.
 */
export function readProjectGoal(text: string, lang?: UiLang): ProjectGoal {
    const read = parseHundredths(text, lang);
    if (read.ok) return isHundredths(read.value) && read.value > 0 ? { ok: true, value: read.value } : { ok: false, words: null };
    const explained = isAmbiguousAmount(read.refusal) || read.refusal === 'too-many-decimals';
    return { ok: false, words: explained ? amountRefusalWords(read.refusal) : null };
}

const DAY_TEXT = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The local midnight that starts `day` (YYYY-MM-DD), or null when it names no real day (31 Feb, 2026-13-01, 'soon'). */
function startOfLocalDay(day: string): Date | null {
    const m = DAY_TEXT.exec(day);
    if (!m) return null;
    const year = Number(m[1]), month = Number(m[2]) - 1, date = Number(m[3]);
    // setFullYear, not new Date(y, m, d), which reads years 0-99 as 1900-1999.
    const at = new Date(2000, 0, 1);
    at.setFullYear(year, month, date);
    at.setHours(0, 0, 0, 0);
    if (at.getFullYear() !== year || at.getMonth() !== month || at.getDate() !== date) return null;
    return at;
}

/** `day` plus `days` days on the device's calendar (YYYY-MM-DD), whatever the clock does in between. */
function addLocalDays(at: Date, days: number): string {
    return localDay(new Date(at.getFullYear(), at.getMonth(), at.getDate() + days));
}

/**
 * What a project's deadline is sent as: the instant `day` (YYYY-MM-DD, a day on this device's calendar) starts in the
 * device's own zone, as an ISO string. Null when `day` names no real day. Where midnight is skipped by a clock change, the
 * day starts at the first time it has (01:00).
 */
export function projectDeadlineAt(day: string): string | null {
    return startOfLocalDay(day)?.toISOString() ?? null;
}

/** The community's limit as a whole number of days; the node default for a value that is none (an unread or bad copy). */
function limitOf(maxDays: number): number {
    return Number.isFinite(maxDays) && maxDays >= 0 ? Math.floor(maxDays) : DEFAULT_PROJECT_EXPIRY_DAYS;
}

/** The days a new project may end on, on this device's calendar: today, and `maxDays` days from today. YYYY-MM-DD. */
export function projectDeadlineDays(maxDays: number, now: Date = new Date()): { first: string; last: string } {
    return { first: localDay(now), last: addLocalDays(now, limitOf(maxDays)) };
}

/**
 * Why `day` can't be a new project's deadline, in the device's language, or null when it can: no real day, before today,
 * or more than `maxDays` days from today (as the node says them). The days are compared as days on the calendar, never
 * as instants, so the last day the date field offers is always taken.
 */
export function projectDeadlineRefusal(day: string, maxDays: number, now: Date = new Date()): string | null {
    if (!startOfLocalDay(day)) return t("A project's deadline must be a day on the calendar.");
    const { first, last } = projectDeadlineDays(maxDays, now);
    if (day < first) return t("A project's deadline can't be in the past.");
    if (day > last) return t("A project's deadline can be at most {n} days away.", { n: limitOf(maxDays) });
    return null;
}
