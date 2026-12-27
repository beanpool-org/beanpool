/**
 * What the Report and Block sheets send (components/ReportBlockSheet.tsx), and what the member is told of it. Core's
 * planReportOrBlock says what goes; this sends it as the phone does: a block stands on this phone at once, and a report that
 * can't go now with it is kept and sent again (blocklist.ts). A report on its own is never kept: the sheet says why it did
 * not go, with the reason and the words still there. A report here is about the person and names no post.
 */
import { isChildSafetyReport, reportAgainLine, t, type ReportOrBlockSend } from '@beanpool/core';
import { blockAndReport, isUserBlocked, type BlockReportOutcome } from './blocklist';
import { reportAbuse } from './db';
import { childInDangerLine } from './reportReasons';

/** The block didn't happen. `reported`: the report that was asked for with it went. */
export class NotBlockedError extends Error {
    constructor(readonly reported: boolean) {
        super(reported ? 'Reported, not blocked' : 'Not blocked');
        this.name = 'NotBlockedError';
    }
}

const reasonIn = (sends: readonly ReportOrBlockSend[]): string | undefined => sends.flatMap((s) => (s.kind === 'report' ? [s.reason] : []))[0];

/**
 * Send `sends`, for the account `me` on this phone, about `target` (`name` as the screen has it, kept with a report that waits):
 * what became of the report. Throws what reportAbuse throws (the node's words) for a report alone, and {@link NotBlockedError}
 * for a block that isn't in place afterwards.
 */
export async function sendReportOrBlock(me: string, target: string, sends: readonly ReportOrBlockSend[], name?: string | null): Promise<BlockReportOutcome> {
    const reason = reasonIn(sends);
    if (!sends.some((s) => s.kind === 'block')) {
        if (reason === undefined) return 'none';
        await reportAbuse(me, target, reason);
        return 'sent';
    }
    const { made, report } = await blockAndReport(target, reason === undefined ? null : { reporterPubkey: me, reason, ...(name ? { name } : {}) });
    // Not made, and not on the list from before either: nothing says "blocked" over a block that didn't happen.
    if (!made && !(await isUserBlocked(target))) throw new NotBlockedError(report === 'sent');
    return report;
}

/**
 * After the sheet's own sentences, for a report asked for with a block that did not go: how long the phone keeps trying (core
 * report-retry.ts), or how to send it again; and for Child safety, whose alert has then not been raised, what to do now.
 */
export function reportNotGoneWords(report: BlockReportOutcome, sends: readonly ReportOrBlockSend[]): string[] {
    if (report === 'sent' || report === 'none') return [];
    const childSafety = isChildSafetyReport({ reason: reasonIn(sends) ?? '' });
    return [
        ...(report === 'not sent' ? [t('Your report could not be sent.'), reportAgainLine()]
            : [childSafety ? t('Your report has not gone yet. This phone keeps trying until it does.') : t('Your report has not gone yet. This phone keeps trying for 7 days.')]),
        ...(childSafety ? [childInDangerLine()] : []),
    ];
}
