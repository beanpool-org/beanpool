import { childInDangerLines, isBusyError, isChildSafetyReport, word } from '@beanpool/core';

/**
 * The reasons a member picks when reporting. "Child safety" is read by the server as it is picked (services/alerts.ts
 * pickedChildSafety): the owners and admins are told at once, urgent, by count only. Keep its words exactly: each reason
 * is sent as it is written here (English, the node's to read) and SHOWN through t(), as a word() key, in the member's
 * language (the same keys as the phone's utils/reportReasons.ts).
 */
export const CHILD_SAFETY_REASON = word('Child safety');
export const CHILD_SAFETY_HINT = word('A child at risk, or sexual content involving a minor.');

export const REPORT_REASONS = [word('Spam or scam'), word('Offensive content'), word('Misleading post'), CHILD_SAFETY_REASON, word('Other')];

/** Where the visitor's line leads: the website's safety page (who reviews reports, and how to write to us). */
export const VISITOR_REPORT_URL = 'https://beanpool.org/safety.html';

/** A report's words, shown with t(REPORT_WORDS.…) where they are read. */
export const REPORT_WORDS = {
    /**
     * Said where the report was made, once the node has taken it (rehearsal 14 Oct N3: it was a browser alert()). Never
     * before: a send that fails says why in the same place. The node's operator reviews reports (safety.html §2).
     */
    sent: word("Report sent. This community's operator will review it. Thank you for helping keep it safe."),
    /** A signed-out visitor has no report of their own (a report is a member's, signed); nothing here sends anything. */
    visitorLine: word('Something wrong here? Members report it from the listing.'),
    visitorLink: word('Without an account, tell us on our safety page.'),
    /** The line under the reasons: "Child safety: <what it is for>". */
    childSafety: CHILD_SAFETY_REASON,
    childSafetyHint: CHILD_SAFETY_HINT,
} as const;

/**
 * What a report that did not go says: the node's refusal, or the app's own error, as it stands; our own sentence (`fallback`)
 * for a network error (the fetch's TypeError) and for a gateway's page in the node's place (`unsaid`, api.ts refusalError).
 */
export function reportFailureText(e: unknown, fallback: string): string {
    const err = e as { message?: unknown; unsaid?: unknown } | null;
    if (e instanceof TypeError || (err?.unsaid === true && !isBusyError(e))) return fallback;
    return typeof err?.message === 'string' && err.message ? err.message : fallback;
}

/** The emergency line under a Child safety report that did not go (core report-retry.ts), as the chat's bar says it. */
export function reportUrgentLines(reason: string): string[] {
    return childInDangerLines([{ childSafety: isChildSafetyReport({ reason }) }]);
}
