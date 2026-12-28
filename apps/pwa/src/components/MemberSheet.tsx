/**
 * Reporting, blocking and unblocking a member: one sheet for every door on the web that names a person or an enterprise
 * (their profile, a chat with them, a listing, an event, an enterprise's page), in place of the browser's own confirm boxes
 * (scratch/fable-design/DESIGN-web-phone-parity-2612-fable.md §2.3, slice R2). The words, the reasons and the rule for what
 * goes are @beanpool/core's member-report.ts, the phone's too.
 *
 * - A block alone sends no report. A report goes only with a reason the member picked, names no post, and goes first.
 * - What failed is said on the sheet, in the community's words; the choice, the words and the tick stay, so a second tap
 *   sends what is left. A report the node took is not sent twice, unless the member changed it (to Child safety, say).
 * - Whether they help run this community is asked of the member directory as the sheet opens: until that answer, or without
 *   one, the sheet says who reads the report and promises nothing about what they see of it.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { blockSheet, cleanName, planReportOrBlock, reportSheet, seesReports, t } from '@beanpool/core';
import { reportAbuse } from '../lib/api';
import { afterBlockWords } from '../lib/blocked-here';
import { blockUser, isUserBlocked, unblockUser } from '../lib/blocklist';
import { memberKeysBatches, membersByKeys } from '../lib/members-on-demand';
import { useCoversScreen } from '../lib/screen-cover';
import { useDialogFocus } from './dialog-focus';
import { ReportReasons } from './ReportReasons';
import { reportFailureText, reportUrgentLines } from '../lib/reportReasons';

export type MemberSheetKind = 'report' | 'block' | 'unblock';

export interface MemberSheetProps {
    kind: MemberSheetKind;
    /** The signed-in member. */
    me: string;
    targetPubkey: string;
    /** Their name as the screen has it; with none, each sentence is a whole one without it. */
    name: string | null | undefined;
    onClose: () => void;
    /** Called once as the sheet closes, after the node took a block or an unblock: never before the member has read so. */
    onBlockChanged?: (blocked: boolean) => void;
    /** Where focus goes on close when what opened the sheet has gone (a menu's row). */
    focusBack?: () => HTMLElement | null | undefined;
}

/** Whether they can open the reports themselves (core seesReports), by their card in the member directory; null while not known. */
async function askSeesReports(pubkey: string): Promise<boolean | null> {
    const [batch] = memberKeysBatches([pubkey]);
    if (!batch) return null;
    return seesReports((await membersByKeys(batch)).find((c) => c.publicKey === pubkey));
}

// A word is never split: a button is at least as wide as its longest one, and the row wraps where both can't sit side by side.
const FOOT_BUTTON = 'grow basis-[min-content] max-w-full min-h-[44px] py-2.5 px-3 rounded-xl font-bold text-xs break-words break-keep border-none transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2';
const QUIET = `${FOOT_BUTTON} bg-nature-100 dark:bg-nature-800 text-nature-700 dark:text-nature-300 hover:bg-nature-200 dark:hover:bg-nature-700 dark:hover:text-nature-200 cursor-pointer focus-visible:ring-nature-400`;

export function MemberSheet({ kind, me, targetPubkey, name, onClose, onBlockChanged, focusBack }: MemberSheetProps): ReactNode {
    useCoversScreen();
    const card = useRef<HTMLDivElement>(null);
    const [alsoReport, setAlsoReport] = useState(false);
    const [alsoBlock, setAlsoBlock] = useState(false);
    const [reason, setReason] = useState('');
    const [words, setWords] = useState('');
    const [inQueue, setInQueue] = useState<boolean | null>(null);
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // The report the node has taken, as it was sent.
    const [reported, setReported] = useState<string | null>(null);
    // Everything asked for is done: the sentences that say so, in place of the form.
    const [done, setDone] = useState<string[] | null>(null);
    const changed = useRef<boolean | null>(null);
    // Child safety that did not go: the emergency line, over what says so.
    const [urgent, setUrgent] = useState<string[]>([]);
    const outcome = useRef<HTMLDivElement>(null);
    // Over a chat the browser's Back takes the sheet away mid-send (lib/chat-back.ts), though its own buttons don't.
    const up = useRef(false);
    useEffect(() => { up.current = true; return () => { up.current = false; }; }, []);
    // Already blocked: the Report sheet offers no second block.
    const [blockedAlready] = useState(() => kind === 'report' && isUserBlocked(targetPubkey));
    const who = cleanName(name);

    useEffect(() => {
        if (kind === 'unblock') return;
        let live = true;
        askSeesReports(targetPubkey).then((answer) => { if (live) setInQueue(answer); }).catch(() => { /* not known: nothing is promised */ });
        return () => { live = false; };
    }, [kind, targetPubkey]);

    const close = () => {
        if (sending) return;
        onClose();
        if (changed.current !== null) onBlockChanged?.(changed.current);
    };
    useDialogFocus(card, close, { fallback: focusBack });
    // The form goes once it is done: focus goes to the heading, which stays, never to the page behind.
    useEffect(() => { if (done) card.current?.querySelector<HTMLElement>('h2')?.focus(); }, [!!done]);

    // The tick asks for a reason: on a small screen the reasons open below the fold, so they are brought into view.
    const why = useRef<HTMLParagraphElement>(null);
    useEffect(() => { if (alsoReport) why.current?.scrollIntoView?.({ block: 'start' }); }, [alsoReport]);

    // What did not go is brought into view and focused: on a small screen it is drawn below the fold.
    useEffect(() => {
        if (!error) return;
        outcome.current?.scrollIntoView?.({ block: 'center' });
        outcome.current?.focus({ preventScroll: true });
    }, [error]);

    const block = blockSheet({ name, alsoReport, inQueue });
    const report = reportSheet({ name, inQueue });
    const reporting = kind === 'report' || (kind === 'block' && alsoReport);
    const plan = planReportOrBlock({ report: reporting, block: kind === 'block' || (kind === 'report' && alsoBlock), reason, words });
    const ready = kind === 'unblock' || plan.sends.length > 0;
    const title = kind === 'report' ? report.title : kind === 'block' ? block.title : who ? t('Unblock {name}?', { name: who }) : t('Unblock member');
    const note = kind === 'report' ? report.note : block.reportNote;

    async function go() {
        if (sending || !ready) return;
        setSending(true);
        setError(null);
        setUrgent([]);
        let failed = t('Failed to unblock. Please try again.');
        let reportAsked: string | null = null;
        const said: string[] = [];
        try {
            if (kind === 'unblock') {
                await unblockUser(targetPubkey);
                changed.current = false;
                said.push(who ? t('{name} has been unblocked.', { name: who }) : t('This member is not blocked any more.'));
            }
            for (const send of kind === 'unblock' ? [] : plan.sends) {
                if (send.kind === 'report') {
                    failed = t('Failed to submit report. Please try again.');
                    reportAsked = send.reason;
                    if (reported !== send.reason) await reportAbuse(me, targetPubkey, send.reason);
                    reportAsked = null;
                    setReported(send.reason);
                    said.push(report.done);
                } else {
                    failed = t('Failed to block user. Please try again.');
                    await blockUser(targetPubkey);
                    changed.current = true;
                    said.push(block.done);
                    // Where this block holds, and how to hold it everywhere (slice S7b, lib/blocked-here.ts): under it once read.
                    void afterBlockWords(block.done).then((all) => setDone((now) => now && now.map((line) => (line === block.done ? all : line))))
                        .catch(() => { /* the block is taken and said; only where else it holds is not */ });
                }
            }
            setDone(said);
        } catch (e) {
            const emergency = reportAsked !== null ? reportUrgentLines(reportAsked) : [];
            // The sheet has gone, so what did not go is said over whatever is there now, as ReportModal says it.
            if (!up.current) { window.alert([...emergency, reportFailureText(e, failed)].join('\n\n')); return; }
            setUrgent(emergency);
            setError(reportFailureText(e, failed));
        } finally {
            setSending(false);
        }
    }

    const tick = (checked: boolean, set: (on: boolean) => void, label: string, testId: string) => (
        // shrink-0: in a card taller than the window a long name's lines were squeezed into 44 px, over the sentence above.
        <label className="shrink-0 flex items-center gap-3 min-h-[44px] text-sm font-semibold text-nature-900 dark:text-white cursor-pointer">
            <input type="checkbox" data-testid={testId} checked={checked} disabled={sending} onChange={(e) => { set(e.target.checked); setError(null); }}
                className="w-5 h-5 shrink-0 accent-bp-danger-fill cursor-pointer" />
            <span className="min-w-0 break-words">{label}</span>
        </label>
    );

    // On document.body above the header, the tabs and the banner, its buttons fixed at the card's foot, as ReportModal is.
    return createPortal(
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div
                ref={card}
                role="dialog"
                aria-modal="true"
                aria-labelledby="member-sheet-title"
                data-testid={`member-sheet-${kind}`}
                tabIndex={-1}
                className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl w-full max-w-md max-h-full overflow-y-auto scroll-pb-24 p-5 sm:p-6 shadow-xl flex flex-col gap-3 outline-none text-left"
            >
                <h2 id="member-sheet-title" tabIndex={-1} className="m-0 text-base font-bold text-nature-950 dark:text-white outline-none break-words">{title}</h2>
                {done ? (
                    <>
                        <div role="status" data-testid="member-sheet-done" className="flex flex-col gap-2">
                            {done.map((line, i) => <p key={i} className="m-0 text-sm text-nature-800 dark:text-nature-100 whitespace-pre-line break-words">{line}</p>)}
                        </div>
                        <button type="button" onClick={close} className={QUIET}>{t('Done')}</button>
                    </>
                ) : (
                    <>
                        {kind === 'block' && <p data-testid="member-sheet-body" className="m-0 text-sm text-nature-700 dark:text-nature-200 break-words">{block.body}</p>}
                        {kind === 'block' && block.countLine && <p className="m-0 text-sm text-nature-700 dark:text-nature-200 break-words">{block.countLine}</p>}
                        {kind === 'block' && tick(alsoReport, setAlsoReport, block.alsoReport, 'also-report')}
                        {reporting && (
                            <>
                                <p ref={why} data-testid="member-sheet-note" className="m-0 text-sm text-nature-700 dark:text-nature-200 break-words">{note}</p>
                                <div role="group" aria-labelledby="member-sheet-why">
                                    <p id="member-sheet-why" className="m-0 mb-2 text-sm font-bold text-nature-900 dark:text-white">{report.why}</p>
                                    <ReportReasons picked={reason} onPick={(r) => { setReason(r); setError(null); }} />
                                </div>
                                <textarea
                                    rows={3}
                                    value={words}
                                    onChange={(e) => setWords(e.target.value)}
                                    disabled={sending}
                                    aria-label={report.fewWords}
                                    placeholder={report.fewWords}
                                    className="w-full p-3 rounded-xl bg-nature-50 dark:bg-nature-950 border border-nature-200 dark:border-nature-700 text-sm text-nature-900 dark:text-white placeholder:text-nature-600 dark:placeholder:text-nature-300 focus:outline-none focus:ring-2 focus:ring-red-500 resize-none"
                                />
                            </>
                        )}
                        {kind === 'report' && !blockedAlready && tick(alsoBlock, setAlsoBlock, report.alsoBlock, 'also-block')}
                        {/* The report went and the block didn't: both are said, and the tap that follows sends only what is left. */}
                        {error && reported && <p role="status" className="m-0 text-sm font-semibold text-bp-ink-success break-words">{report.done}</p>}
                        {error && (
                            <div ref={outcome} tabIndex={-1} role="alert" data-testid="member-sheet-error" className="flex flex-col gap-2 text-sm font-semibold text-bp-ink-danger break-words outline-none">
                                {urgent.map((line) => <p key={line} className="m-0">{line}</p>)}
                                <p className="m-0">{error}</p>
                            </div>
                        )}
                        <div data-testid="member-sheet-actions" className="sticky -bottom-5 sm:-bottom-6 -mx-5 sm:-mx-6 -mb-5 sm:-mb-6 px-5 sm:px-6 pb-5 sm:pb-6 pt-3 flex flex-wrap gap-2 bg-white dark:bg-nature-900 border-t border-nature-100 dark:border-nature-800 rounded-b-2xl">
                            <button type="button" onClick={close} disabled={sending} className={QUIET}>{t('Cancel')}</button>
                            <button
                                type="button"
                                data-testid="member-sheet-go"
                                onClick={() => void go()}
                                disabled={sending || !ready}
                                className={`${FOOT_BUTTON} ${!ready
                                    ? 'bg-bg-hover text-text-muted cursor-not-allowed'
                                    : kind === 'unblock'
                                        ? 'bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on disabled:opacity-60 cursor-pointer focus-visible:ring-nature-400'
                                        : 'bg-bp-danger-fill hover:bg-bp-danger-hover text-bp-danger-on disabled:opacity-60 cursor-pointer focus-visible:ring-red-500'}`}
                            >
                                {sending ? t('Sending…') : kind === 'unblock' ? t('Unblock') : kind === 'block' ? block.submit : report.submit}
                            </button>
                        </div>
                    </>
                )}
            </div>
        </div>,
        document.body,
    );
}
