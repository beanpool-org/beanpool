/**
 * The events the phone's calendar draws (app/calendar.tsx), from the phone's copy of the posts (utils/db.ts getPosts).
 *
 * What a member hid stays hidden (bug + UX sweep, 23 Dec 2026, B7/P5): an event by someone they blocked is never drawn,
 * as the Market leaves it out (market-filters.ts feedPostVisible) and the web's calendar does (MapPage hands MapCalendar
 * the posts without them). `blocked` is the account's list as utils/blocklist.ts getBlockedUsers gives it: every key of
 * each person they blocked, so a re-keyed person's events go too.
 *
 * Otherwise the calendar's rule is as it was: events alone, live (active, pending or completed), never cancelled, never
 * one switched off (`active` 0). Pure, so a test walks it beside the Market's (utils/__tests__/blocked-authors-hidden.test.ts).
 */
import { eventStateOf } from './events';

/** The statuses the calendar draws an event in. */
const CALENDAR_STATUSES: ReadonlySet<string> = new Set(['active', 'pending', 'completed']);

export function calendarEvents<T extends { type?: string | null; status?: string | null; active?: unknown; author_pubkey?: string | null }>(
    rows: readonly T[] | null | undefined,
    blocked: ReadonlyArray<string>,
): T[] {
    const hidden = new Set(blocked);
    return (rows || []).filter(p => {
        if ((p.type || '').toLowerCase() !== 'event') return false;
        if (p.status === 'cancelled' || eventStateOf(p) === 'cancelled') return false;
        if (!CALENDAR_STATUSES.has(p.status ?? '')) return false;
        if (p.active === 0 || p.active === false) return false;
        if (p.author_pubkey && hidden.has(p.author_pubkey)) return false;
        return true;
    });
}
