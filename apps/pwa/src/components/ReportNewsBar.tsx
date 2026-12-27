/**
 * What the member is told of a report that did not go when they made it (lib/blocklist.ts reportNews): that it waits, since it
 * goes with this page, and, once, that it was given up on and how to send it again (core report-retry.ts). Over every page,
 * under the header, until it is closed; the phone says the same in a dialog (utils/reports-not-sent.ts).
 */
import { useEffect, useReducer } from 'react';
import { childInDangerLines, cleanName, reportsNotSentWords, t, type ReportNotSent } from '@beanpool/core';
import { REPORT_NEWS_EVENT, reportNews, reportNewsRead } from '../lib/blocklist';

/** One whole sentence for a report that waits, by name where the page has one. */
function waitingLine({ name }: ReportNotSent): string {
    const who = cleanName(name);
    return who
        ? t('Your report about {name} has not gone yet. Keep this page open and it is tried again. If you close it, report them again.', { name: who })
        : t('Your report about a member has not gone yet. Keep this page open and it is tried again. If you close it, report them again.');
}

export function ReportNewsBar() {
    const [, readAgain] = useReducer((n: number) => n + 1, 0);
    useEffect(() => {
        window.addEventListener(REPORT_NEWS_EVENT, readAgain);
        return () => window.removeEventListener(REPORT_NEWS_EVENT, readAgain);
    }, []);
    const { waiting, notSent } = reportNews();
    if (waiting.length === 0 && notSent.length === 0) return null;
    // The emergency line first: on a small screen the bar scrolls, and that line is never the one out of view.
    const lines = [...new Set([
        ...childInDangerLines([...notSent, ...waiting]),
        ...(notSent.length > 0 ? reportsNotSentWords(notSent).lines : []),
        ...waiting.map(waitingLine),
    ])];
    return (
        <div role="alert" data-testid="report-news" className="w-full max-h-[40vh] overflow-y-auto bg-bp-gold-fill text-bp-gold-on px-3 sm:px-4 py-2.5 flex items-start justify-between gap-2 text-sm font-medium shrink-0 z-[120]">
            <div className="min-w-0 flex flex-col gap-1.5">
                {lines.map((line) => <p key={line} className="m-0 leading-snug break-words">{line}</p>)}
            </div>
            <button type="button" onClick={reportNewsRead} aria-label={t('Close')}
                className="sticky top-0 min-w-[48px] min-h-[48px] -my-2 -mr-2 flex items-center justify-center bg-transparent border-none cursor-pointer text-bp-gold-on text-lg shrink-0">✕</button>
        </div>
    );
}
