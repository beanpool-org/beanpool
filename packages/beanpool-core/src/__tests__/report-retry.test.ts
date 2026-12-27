/** A report that waits to be sent (report-retry.ts): how long it is tried, what ends it, and what the member is told. */
import { afterEach, describe, expect, it } from 'vitest';
import { REPORT_REASONS } from '../member-report.js';
import { reportRefusedForGood, reportStillTried, reportsNotSentWords, REPORT_TRIED_FOR_MS } from '../report-retry.js';
import { PSEUDO_LANG, setLanguage } from '../words.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 27);

afterEach(() => { setLanguage('en'); });

describe('how long a report is tried', () => {
    it('7 days for every reason but Child safety, which is tried for as long as it takes', () => {
        expect(REPORT_TRIED_FOR_MS).toBe(7 * DAY);
        for (const reason of REPORT_REASONS) {
            const child = reason === 'Child safety';
            for (const [age, tried] of [[0, true], [7 * DAY - 1, true], [7 * DAY, child], [400 * DAY, child]] as const) {
                expect(reportStillTried({ reason, timestamp: NOW - age }, NOW), `${reason} at ${age / DAY} days`).toBe(tried);
            }
        }
        // Said in the words, under another reason: the node reads it as Child safety, and so does this.
        expect(reportStillTried({ reason: 'Other: sexual abuse of a child', timestamp: NOW - 30 * DAY }, NOW)).toBe(true);
    });
});

describe('what ends it', () => {
    it("only the node's own refusal, by its error or its code, and only where asking again can't change it", () => {
        const refused: Array<{ status?: unknown; error?: unknown; code?: unknown }> = [
            { status: 404, error: 'not_found' },
            { status: 400, error: 'own_item' },
            { status: 400, error: 'Failed — must be a registered member, cannot report yourself' },
            // The same refusal in the member's language: its code says it.
            { status: 400, error: 'Échec : il faut être membre', code: 'report_refused' },
            { status: 403, error: 'Only members of this community can do this.', code: 'not_a_member' },
            { status: 403, error: 'x', code: 'members_only' },
            { status: 403, error: 'x', code: 'account_closed' },
            { status: 403, error: 'x', code: 'account_retired' },
            { status: 403, error: 'x', code: 'key_invalidated' },
        ];
        for (const answer of refused) expect(reportRefusedForGood(answer), JSON.stringify(answer)).toBe(true);
        const triedAgain: Array<{ status?: unknown; error?: unknown; code?: unknown }> = [
            {}, { status: 0 }, { error: 'not_found' }, { status: 403 }, { status: 404, error: 'Not Found' }, { status: 404, error: 'something_new' },
            { status: 426, error: 'x', code: 'app_too_old' }, { status: 421, error: 'x', code: 'wrong_community' }, { status: 502, error: 'not_found' },
            ...[401, 408, 425, 429].map((status) => ({ status, error: 'not_found', code: 'not_a_member' })),
        ];
        for (const answer of triedAgain) expect(reportRefusedForGood(answer), JSON.stringify(answer)).toBe(false);
    });
});

describe('what the member is told once it is given up on', () => {
    const HOW = "To send a report again, open the member's profile, tap ⋯ (More options), then Report.";
    const DANGER = 'If a child is in danger right now, call your local emergency number first.';

    it('that it did not go, how to send it again, and for Child safety what to do now', () => {
        expect(reportsNotSentWords([{ name: 'Sam', childSafety: false }])).toEqual({ title: 'Report not sent', lines: ['Your report about Sam did not go.', HOW] });
        expect(reportsNotSentWords([{ name: ' Sam ', childSafety: true }]).lines).toEqual(['Your report about Sam did not go.', HOW, DANGER]);
        // No name: a whole sentence without one, never a gap.
        for (const name of [undefined, null, '', '  ']) {
            expect(reportsNotSentWords([{ name, childSafety: false }]).lines).toEqual(['Your report about a member did not go.', HOW]);
        }
    });

    it('several at once: each named, the rest said once', () => {
        expect(reportsNotSentWords([{ name: 'Sam', childSafety: false }, { name: 'Kit', childSafety: true }, { name: 'Sam', childSafety: false }]).lines)
            .toEqual(['Your report about Sam did not go.', 'Your report about Kit did not go.', HOW, DANGER]);
    });

    it('every sentence is translated', () => {
        const english = reportsNotSentWords([{ name: 'Sam', childSafety: true }, { childSafety: false }]);
        setLanguage(PSEUDO_LANG);
        const other = reportsNotSentWords([{ name: 'Sam', childSafety: true }, { childSafety: false }]);
        expect(other.title).not.toBe(english.title);
        other.lines.forEach((line, i) => expect(line).not.toBe(english.lines[i]));
    });
});
