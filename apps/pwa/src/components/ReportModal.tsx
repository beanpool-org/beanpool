import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { reportAbuse } from '../lib/api';
import { useCoversScreen } from '../lib/screen-cover';
import { REPORT_WORDS, reportFailureText, reportUrgentLines } from '../lib/reportReasons';
import { t } from '@beanpool/core';
import { ReportReasons } from './ReportReasons';

interface Props {
    isOpen: boolean;
    onClose: () => void;
    reporterPubkey: string;
    targetPubkey: string;
    targetName: string;
    targetPostId?: string;
    /** Reporting a Pulse item: the node resolves the reported member from the item's owner. */
    targetPulseItemId?: string;
    onReported?: () => void;
    /**
     * Sends the report another way than POST /api/reports, with the reason as it goes to the node: one line of a locked group
     * chat, with its key (MessagesPage, lib/group-chat-lines.ts reportSealedGroupLine). Throws the node's refusal. Resolves
     * with a sentence when it is done but the report did not go as asked (a message request's deleted line): that sentence is
     * said in place of the form, as a sent report's is.
     */
    onSubmitReason?: (reason: string) => Promise<void | string>;
    /** The card's title in place of "Report {name}". */
    title?: string;
    /** One sentence under the title: what the moderators get with this report. */
    note?: string;
}

export function ReportModal({
    isOpen,
    onClose,
    reporterPubkey,
    targetPubkey,
    targetName,
    targetPostId,
    targetPulseItemId,
    onReported,
    onSubmitReason,
    title,
    note,
}: Props) {
    useCoversScreen(isOpen);
    // Nothing is picked until the member chooses: a pre-picked "Spam or scam" let a hurried tap send the wrong reason
    // (review of #1912). Submit stays off until then, as on the phone's report screens.
    const [selectedReason, setSelectedReason] = useState('');
    const [details, setDetails] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // Child safety that did not go: the emergency line, beside what says so.
    const [urgent, setUrgent] = useState<string[]>([]);
    // It is done: the card says so in place of the form, and Done closes (rehearsal 14 Oct N3, was an alert()). The sentence
    // is the sent one, or what onSubmitReason resolved with.
    const [sent, setSent] = useState<string | null>(null);
    // That sentence says the report did not go as asked: never in the success green.
    const [notAsAsked, setNotAsAsked] = useState(false);
    const modalCardRef = useRef<HTMLDivElement>(null);
    // Which opening of the card this is: the browser's Back closes it mid-send (lib/chat-back.ts), though its own buttons don't.
    const opening = useRef(0);
    useEffect(() => {
        opening.current += 1;
        return () => { opening.current += 1; };
    }, [isOpen]);
    // What became of a send: brought into view and focused, so a small screen never keeps it above the fold.
    const outcomeRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!sent && !error) return;
        outcomeRef.current?.scrollIntoView?.({ block: 'center' });
        outcomeRef.current?.focus({ preventScroll: true });
    }, [sent, error]);

    // Reset draft state and errors cleanly whenever modal opens, and establish focus
    useEffect(() => {
        if (isOpen) {
            setSelectedReason('');
            setDetails('');
            setSubmitting(false);
            setError(null);
            setUrgent([]);
            setSent(null);
            setNotAsAsked(false);
            const timer = setTimeout(() => {
                // Only when nothing in the card has the focus yet: a quick send's sentence keeps it.
                const el = modalCardRef.current;
                if (el && !el.contains(document.activeElement)) el.focus();
            }, 50);
            return () => clearTimeout(timer);
        }
    }, [isOpen]);

    // Handle Escape key to dismiss
    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !submitting) {
                e.preventDefault();
                close();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, submitting, onClose, onReported, sent]);

    if (!isOpen) return null;

    /** After a sent report the caller hears of it as the card closes, so it can't unmount the sentence first. */
    function close() {
        if (sent) onReported?.();
        onClose();
    }

    async function handleSubmit() {
        if (!selectedReason || submitting) return;
        setSubmitting(true);
        setError(null);
        setUrgent([]);
        const finalReason = details.trim()
            ? `${selectedReason}: ${details.trim()}`
            : selectedReason;
        const sentFrom = opening.current;
        const gone = () => sentFrom !== opening.current;
        // The card has gone, so there is nowhere on it to say that the report didn't go: said over whatever is there now.
        const sayItAnyway = (words: string) => window.alert([...reportUrgentLines(finalReason), words].join('\n\n'));
        try {
            let said: void | string = undefined;
            if (onSubmitReason) said = await onSubmitReason(finalReason);
            else await reportAbuse(reporterPubkey, targetPubkey, finalReason, targetPostId, targetPulseItemId);
            if (gone()) { if (said) sayItAnyway(said); return; }
            // A sentence of its own says the report did not go as asked.
            if (said) setUrgent(reportUrgentLines(finalReason));
            setNotAsAsked(!!said);
            setSent(said || t(REPORT_WORDS.sent));
        } catch (e) {
            const words = reportFailureText(e, t('Failed to submit report. Please try again.'));
            if (gone()) { sayItAnyway(words); return; }
            // The choice and the words stay, so the member can send again without retyping.
            setUrgent(reportUrgentLines(finalReason));
            setError(words);
        } finally {
            if (!gone()) setSubmitting(false);
        }
    }

    // On document.body, above the app's own header and tabs (zIndex 100, App.tsx) and its banner (z-[120]): drawn inside a
    // tab's page, as in a chat, the card sat under them, its title and its Submit cut at 320 px with 130% text.
    return <>{createPortal(
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-modal-title"
            className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
        >
            <div
                ref={modalCardRef}
                tabIndex={-1}
                className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl w-full max-w-md max-h-full overflow-y-auto scroll-pb-24 p-5 sm:p-6 shadow-xl flex flex-col gap-4 outline-none"
            >
                <div className="flex items-center justify-between border-b border-nature-100 dark:border-nature-800 pb-3">
                    <h3 id="report-modal-title" className="min-w-0 break-words text-base font-bold text-nature-950 dark:text-white flex items-center gap-2">
                        <span aria-hidden="true">🚩</span> {title ?? t('Report {name}', { name: targetName })}
                    </h3>
                    <button
                        type="button"
                        onClick={close}
                        disabled={submitting}
                        aria-label={t('Close report dialog')}
                        className="min-w-[44px] min-h-[44px] w-11 h-11 flex items-center justify-center text-text-muted hover:text-nature-900 dark:hover:text-white bg-transparent border-none text-lg cursor-pointer p-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                    >
                        ✕
                    </button>
                </div>

                {note && !sent && (
                    <p data-testid="report-note" className="m-0 text-xs text-nature-700 dark:text-nature-300">{note}</p>
                )}
                {sent ? (
                    <>
                        <div ref={outcomeRef} tabIndex={-1} role="status" data-testid="report-sent" className={`flex flex-col gap-2 text-sm font-semibold outline-none ${notAsAsked ? 'text-bp-ink-warning' : 'text-bp-ink-success'}`}>
                            {urgent.map((line) => <p key={line} className="m-0 text-bp-ink-danger">{line}</p>)}
                            <p className="m-0">{sent}</p>
                        </div>
                        <button
                            type="button"
                            onClick={close}
                            className="w-full min-h-[44px] py-2.5 px-4 rounded-xl font-bold text-xs bg-nature-100 dark:bg-nature-800 text-nature-700 dark:text-nature-300 hover:bg-nature-200 dark:hover:bg-nature-700 dark:hover:text-nature-200 border-none cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nature-400"
                        >
                            {t('Done')}
                        </button>
                    </>
                ) : (<>
                {error && (
                    <div ref={outcomeRef} tabIndex={-1} role="alert" data-testid="report-error" className="flex flex-col gap-2 p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-bp-ink-danger dark:text-red-400 font-medium outline-none focus-visible:ring-2 focus-visible:ring-red-500">
                        {urgent.map((line) => <p key={line} className="m-0 font-bold">{line}</p>)}
                        <p className="m-0">{error}</p>
                    </div>
                )}

                <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-2">
                        {t('Select reason')}
                    </label>
                    <ReportReasons picked={selectedReason} onPick={setSelectedReason} />
                </div>

                <div>
                    <label htmlFor="report-details" className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-2">
                        {t('Additional details (optional)')}
                    </label>
                    <textarea
                        id="report-details"
                        rows={3}
                        value={details}
                        onChange={e => setDetails(e.target.value)}
                        placeholder={t('Provide any additional context or comments for moderators...')}
                        disabled={submitting}
                        className="w-full p-3 rounded-xl bg-nature-50 dark:bg-nature-950 border border-nature-200 dark:border-nature-800 text-xs font-medium text-nature-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500 resize-none"
                    />
                </div>

                {/*
                  * Cancel and Submit stay at the card's foot while it scrolls (the review of #1895, finding 6: at 320 px
                  * with 130% text the card ended at the hint, with no sign that Submit was below it). The chips and Submit
                  * fade to their picked colours, at once where the member asks for less motion (walk 2, 15 Nov: caught
                  * mid-fade, a picked reason's Submit read as still off).
                  */}
                <div data-testid="report-actions" className="sticky -bottom-5 sm:-bottom-6 -mx-5 sm:-mx-6 -mb-5 sm:-mb-6 px-5 sm:px-6 pb-5 sm:pb-6 pt-3 flex flex-wrap gap-2 bg-white dark:bg-nature-900 border-t border-nature-100 dark:border-nature-800 rounded-b-2xl">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={submitting}
                        className="grow basis-[min-content] max-w-full break-words break-keep min-h-[44px] py-2.5 px-4 rounded-xl font-bold text-xs bg-nature-100 dark:bg-nature-800 text-nature-700 dark:text-nature-300 hover:bg-nature-200 dark:hover:bg-nature-700 dark:hover:text-nature-200 border-none cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nature-400"
                    >
                        {t('Cancel')}
                    </button>
                    <button
                        type="button"
                        onClick={handleSubmit}
                        disabled={submitting || !selectedReason}
                        className={`grow basis-[min-content] max-w-full break-words break-keep min-h-[44px] py-2.5 px-4 rounded-xl font-bold text-xs border-none transition-all motion-reduce:transition-none flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                            selectedReason
                                ? 'bg-bp-danger-fill hover:bg-bp-danger-hover text-bp-danger-on disabled:opacity-60 cursor-pointer shadow-sm'
                                : 'bg-bg-hover text-text-muted cursor-not-allowed'
                        }`}
                    >
                        {submitting ? t('Sending…') : t('Submit report')}
                    </button>
                </div>
                </>)}
            </div>
        </div>,
        document.body,
    )}</>;
}
