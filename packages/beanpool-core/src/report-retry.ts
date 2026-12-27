/**
 * A report that could not go at once and is tried again: how long, which answers end it, and what the member is told when it
 * is given up on. One rule and one set of words for the phone (utils/blocklist.ts, kept on the phone) and the web
 * (lib/blocklist.ts, kept in the page's memory).
 *
 * A Child safety report is tried until the community takes or refuses it: nobody is alerted until it arrives. Any other is
 * tried for 7 days. One that is given up on is never dropped in silence: the member is told once that it did not go, and how to
 * send it again (the deciding review of #3509).
 */
import { cleanName } from './name-line.js';
import { reportKind } from './report-kind.js';
import { t } from './words.js';

/** How long a report that is not about Child safety is tried again. */
export const REPORT_TRIED_FOR_MS = 7 * 24 * 60 * 60 * 1000;

/** Whether the node reads the report as Child safety: picked, or said in its words. */
export function isChildSafetyReport(report: { reason: string }): boolean {
    return reportKind(report.reason) === 'child safety';
}

/** Whether a report made at `timestamp` that has not gone is still tried again. */
export function reportStillTried(report: { reason: string; timestamp: number }, now: number = Date.now()): boolean {
    return isChildSafetyReport(report) || now - report.timestamp < REPORT_TRIED_FOR_MS;
}

/**
 * The refusals that asking again can't change, as the node names them in its `error` or its `code`: the report route's own
 * (apps/server/src/routes/community.ts, POST /api/reports), and those of an account the community no longer takes anything
 * from (https-server.ts, routes/viewer.ts). Anything not listed here is not known to be the node's answer.
 */
const REFUSED_FOR_GOOD: ReadonlySet<unknown> = new Set([
    'not_found',
    'own_item',
    'pulse_report_names_a_post',
    'targetPostId must be a string',
    'targetPulseItemId must be a non-empty string',
    'reporterPubkey, targetPubkey, and a non-empty string reason are required',
    // The sentence goes out in the member's language, so its code is what every language matches.
    'report_refused',
    'Failed — must be a registered member, cannot report yourself',
    'key_invalidated',
    'account_closed',
    'account_retired',
    'not_a_member',
    'members_only',
]);

/**
 * Whether the community itself refused a report for good. Only the node's own answer counts: a 4xx (not 401, a clock that is
 * off, nor 408, 425 or 429, a timeout and the hourly limit) naming one of the refusals above. A 4xx from something in front of
 * the node (Cloudflare's HTML 403, a tunnel's bare 404, a stranger's server at an old address) clears once the name is fixed,
 * so the report is tried again, as after a 5xx or no answer.
 */
export function reportRefusedForGood(answer: { status?: unknown; error?: unknown; code?: unknown }): boolean {
    const { status } = answer;
    if (typeof status !== 'number' || status < 400 || status >= 500 || [401, 408, 425, 429].includes(status)) return false;
    return REFUSED_FOR_GOOD.has(answer.error) || REFUSED_FOR_GOOD.has(answer.code);
}

/** A report that was given up on, as the member is told of it: never its reason or their words. */
export interface ReportNotSent {
    /** The reported member's name as the screen had it, when there was one. */
    name?: string | null;
    childSafety: boolean;
}

/** What to do now about a child at risk, on every screen that says a Child safety report has not gone: none when no report of `reports` is one. */
export function childInDangerLines(reports: readonly { childSafety: boolean }[]): string[] {
    return reports.some((r) => r.childSafety) ? [t('If a child is in danger right now, call your local emergency number first.')] : [];
}

/** How to send a report again: on every screen that says one will not go. */
export function reportAgainLine(): string {
    return t("To send a report again, open the member's profile, tap ⋯ (More options), then Report.");
}

/** What the member is told, once, of the reports that were given up on: which, how to send one again, and the emergency line. */
export function reportsNotSentWords(reports: readonly ReportNotSent[]): { title: string; lines: string[] } {
    const which = reports.map((r) => {
        const who = cleanName(r.name);
        return who ? t('Your report about {name} did not go.', { name: who }) : t('Your report about a member did not go.');
    });
    return {
        title: t('Report not sent'),
        lines: [
            ...new Set(which),
            reportAgainLine(),
            ...childInDangerLines(reports),
        ],
    };
}
