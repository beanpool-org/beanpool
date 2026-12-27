import { useState } from 'react';
import { decisionShownWords, decisionTimeLeft, formatDate, isJuryVote, juryTurnoutLine, juryTurnoutOf, t, tn, upperCase, word, type WordKey, formatHundredths, pollsOpenLine } from '@beanpool/core';
import {
    castDecisionVote,
    replyToRemovalCase,
    reportRemovalCase,
    type DecisionWithTally,
    type MyPoolVoting,
} from '../lib/api';
import { type BeanPoolIdentity } from '../lib/identity';
import { ownVoteSummary, startingVoteCount, voteButtonStates } from '../lib/decision-own-vote';
import {
    DECISION_CARD_WORDS, NO_TRADE_POOL_VOTE_MESSAGE, caseHiddenLine, electorateLine, isOwnRemoval, isPauseVote, keepSuspensionHeadline, minYesLine,
    notExecutedLine, ownerDecisionLine, pauseVoteBody, pauseVoteHeadline, poolVoteBlocker, proposedByLine, replyHeading, replyTakenDownLine, secondPauseLine, turnoutLine,
    voiceCreditsLine,
} from '../lib/decision-card';
import { LocalCommunityAction, LocalCommunityStrip, type LocalCommunityWays } from './LocalCommunityMark';
import { SampleHeader, samplePoolVoting } from './ShowcasePreviews';
import { Sentence } from './Sentence';
import { JuryPanel, JuryTurnoutBox } from './JuryPanel';
import { ReadFailed } from './ReadFailed';

/**
 * What a Decision does, what it touches, where it ended and the history's filters, as the node names them: word() keys
 * (the phone's, components/DecideSection.tsx), shown through t(). A name this build doesn't know is shown as the node
 * wrote it (an effect title-cased, a status as its code words, as always). The tables' own names only.
 */
const EFFECT_WORDS: Readonly<Record<string, WordKey>> = {
    suspend_member: word('Suspend Member'), unsuspend_member: word('Unsuspend Member'), freeze_credit: word('Freeze Credit'),
    unfreeze_credit: word('Unfreeze Credit'),
    remove_lead_keeper: word('Remove Lead Keeper'), reinstate_member: word('Reinstate Member'), keep_suspension: word('Keep Suspension?'),
    remove_member: word('Remove Member'), grant_enterprise: word('Grant Enterprise'), grant_hardship: word('Grant Hardship'),
    write_off_deficit: word('Write Off Deficit'), forgive_debt: word('Forgive Debt'),
};
const TOUCH_WORDS: Readonly<Record<string, WordKey>> = { member: word('member', 'what a Decision touches'), pool: word('pool', 'what a Decision touches') };
/** The web writes a status in small letters (its badge's CSS puts it in capitals). */
const STATUS_WORDS: Readonly<Record<string, WordKey>> = {
    open: word('open', 'Decision status'), passed: word('passed', 'Decision status'), failed: word('failed', 'Decision status'),
    unresolved: word('unresolved', 'Decision status'), passed_queued_for_funds: word('passed queued for funds', 'Decision status'),
    execution_pending_grace: word('execution pending grace', 'Decision status'), execution_blocked: word('execution blocked', 'Decision status'),
    execution_void: word('execution void', 'Decision status'), executed: word('executed', 'Decision status'), admin_halted: word('admin halted', 'Decision status'),
};
const HISTORY_FILTER_WORDS: Readonly<Record<'all' | 'executed' | 'failed' | 'void', WordKey>> = {
    all: word('All'), executed: word('Executed', 'Decision history filter'), failed: word('Failed', 'Decision history filter'), void: word('Void', 'Decision history filter'),
};
const own = (table: object, name: string) => Object.prototype.hasOwnProperty.call(table, name);
// The card's lines (turnout, electorate, the suspension question, voice credits, the own vote, the buttons) are
// lib/decision-card.ts's and lib/decision-own-vote.ts's, in the member's language with the phone's keys.

interface Props extends LocalCommunityWays {
    decisions: DecisionWithTally[];
    /** The signer's voice credits for money votes; null for a guest or before it loads. */
    myPoolVoting?: MyPoolVoting | null;
    identity: BeanPoolIdentity | null;
    commonsBalance: number;
    onRefresh: () => Promise<void>;
    onOpenPropose: () => void;
    canPropose: boolean;
    hasOpenDecision: boolean;
    activeView: 'open' | 'history';
    onChangeView: (view: 'open' | 'history') => void;
    /** How many polls are open, and the way to them: they live in the Market, so Decide points and lists none. */
    polls?: { count: number; more: boolean } | null;
    onOpenPolls?: () => void;
    /** In preview mode (the global node): actions open the sheet, sample data is shown. */
    preview?: boolean;
    /** The list's read failed: it says so with Try again (onRefresh), and no "No open decisions" card stands in for it. */
    readFailed?: boolean;
}

export function DecideSection({
    decisions,
    myPoolVoting = null,
    identity,
    commonsBalance,
    onRefresh,
    onOpenPropose,
    canPropose,
    hasOpenDecision,
    activeView,
    onChangeView,
    polls,
    onOpenPolls,
    preview = false,
    readFailed = false,
    onNearYou,
    onGuide,
}: Props) {
    const ways: LocalCommunityWays = { onNearYou, onGuide };
    const [votingId, setVotingId] = useState<string | null>(null);
    const [selectedVoteCount, setSelectedVoteCount] = useState<Record<string, number>>({});
    const [historyFilter, setHistoryFilter] = useState<'all' | 'executed' | 'failed' | 'void'>('all');
    const [voteError, setVoteError] = useState<string | null>(null);
    // The member's own reply to the case for removing them (removal by vote, Amendment A point 2): a draft per vote, and
    // whether they are changing one they sent.
    const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
    const [replyEditing, setReplyEditing] = useState<Record<string, boolean>>({});
    const [replySendingId, setReplySendingId] = useState<string | null>(null);
    // Votes whose case the member has reported as false (Amendment A point 4).
    const [reportedCases, setReportedCases] = useState<Record<string, boolean>>({});

    const openDecisions = decisions.filter(d => d.status === 'open');
    const pastDecisions = decisions.filter(d => d.status !== 'open');

    const filteredPastDecisions = pastDecisions.filter(d => {
        if (historyFilter === 'executed') return d.status === 'executed' || d.status === 'passed';
        if (historyFilter === 'failed') return d.status === 'failed' || d.status === 'unresolved';
        if (historyFilter === 'void') return d.status === 'execution_void' || d.status === 'execution_blocked' || d.status === 'admin_halted';
        return true;
    });

    const formatEffectLabel = (effect: string) => {
        if (own(EFFECT_WORDS, effect)) return t(EFFECT_WORDS[effect]);
        return effect
            .split('_')
            .map(word => word.charAt(0).toUpperCase() + word.slice(1))
            .join(' ');
    };

    const touchesWords = (touches: string) => t('Touches: {what}', { what: own(TOUCH_WORDS, touches) ? t(TOUCH_WORDS[touches]) : touches });

    const handleVote = async (decision: DecisionWithTally, support: boolean) => {
        if (!identity?.publicKey) {
            setVoteError(t('You must be logged in to vote.'));
            return;
        }

        // The node checks the cost of a quadratic vote against this Decision; its refusal shows as voteError.
        const count = startingVoteCount(selectedVoteCount[decision.id], decision.myVote);

        setVotingId(decision.id);
        setVoteError(null);
        try {
            const res = await castDecisionVote(decision.id, {
                voterPubkey: identity.publicKey,
                support,
                voteCount: count,
            });

            if (res.success) {
                await onRefresh();
            } else {
                const refusal: string | undefined = (res as any).error;
                setVoteError(refusal === NO_TRADE_POOL_VOTE_MESSAGE ? t(DECISION_CARD_WORDS.noTradePoolVote) : refusal || t('Failed to record vote'));
            }
        } catch (err: any) {
            setVoteError(err.message || t('Failed to cast vote'));
        } finally {
            setVotingId(null);
        }
    };

    const handleReply = async (decision: DecisionWithTally) => {
        const text = (replyDrafts[decision.id] ?? '').trim();
        if (!text) return;
        setReplySendingId(decision.id);
        setVoteError(null);
        try {
            await replyToRemovalCase(decision.id, text);
            setReplyEditing(prev => ({ ...prev, [decision.id]: false }));
            await onRefresh();
        } catch (err: any) {
            setVoteError(err?.message || t('Your reply could not be sent.'));
        } finally {
            setReplySendingId(null);
        }
    };

    const handleReportCase = async (decision: DecisionWithTally) => {
        if (!window.confirm(t('Report this case as a false accusation? The admins and owners see your report, and who brought the case.'))) return;
        setVoteError(null);
        try {
            await reportRemovalCase(decision.id);
            setReportedCases(prev => ({ ...prev, [decision.id]: true }));
        } catch (err: any) {
            setVoteError(err?.message || t('Your report could not be sent.'));
        }
    };

    /**
     * A vote on removing a member, beside its case (removal by vote, Amendment A): who proposed it (a member's own, from
     * before; a pause's names its admin in its box), the member's reply or, once an admin took it down, their reason in its
     * place, and to the member themself the way to reply while it is open (not after a takedown) and to report the case as
     * false. Nothing for any other Decision.
     */
    const removalCaseParts = (item: DecisionWithTally, open: boolean) => {
        if (item.effect !== 'remove_member') return null;
        const mine = !preview && isOwnRemoval(item, identity?.publicKey);
        const proposedBy = proposedByLine(item);
        const takenDown = !!item.replyHiddenAt;
        const editing = mine && open && !takenDown && (!item.subjectReply || !!replyEditing[item.id]);
        const draft = replyDrafts[item.id] ?? '';
        const name = item.subject?.slice(0, 8) || t('a member');
        return (
            <>
                {proposedBy && <p className="text-xs text-text-muted" data-testid="removal-proposed-by">{proposedBy}</p>}
                {takenDown && (
                    <p className="text-sm text-bp-ink-warning dark:text-amber-200 leading-relaxed break-words" data-testid="removal-reply-taken-down">
                        {replyTakenDownLine(item.params, name, mine, item.replyHiddenReason)}
                    </p>
                )}
                {item.subjectReply && !editing && (
                    <div className="bg-sky-500/10 border border-sky-500/30 rounded-xl p-3 space-y-1" data-testid="removal-reply">
                        <div className="text-xs font-bold text-bp-ink-info dark:text-sky-200">{replyHeading(item.params, name, mine)}</div>
                        <p className="text-sm text-text-secondary whitespace-pre-wrap break-words">{item.subjectReply}</p>
                        {mine && open && (
                            <button
                                type="button"
                                onClick={() => {
                                    setReplyDrafts(prev => ({ ...prev, [item.id]: item.subjectReply ?? '' }));
                                    setReplyEditing(prev => ({ ...prev, [item.id]: true }));
                                }}
                                className="text-xs font-bold text-bp-ink-info dark:text-sky-300 underline min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded"
                            >
                                {t('Change your reply')}
                            </button>
                        )}
                    </div>
                )}
                {editing && (
                    <div className="bg-sky-500/10 border border-sky-500/30 rounded-xl p-3 space-y-2" data-testid="removal-reply-form">
                        <label htmlFor={`removal-reply-${item.id}`} className="block text-xs font-bold text-bp-ink-info dark:text-sky-200">
                            {item.subjectReply ? t('Change your reply') : t('Reply to this case')}
                        </label>
                        <p className="text-xs text-text-secondary dark:text-nature-300">{t('Everyone who reads this vote sees your reply beside the case.')}</p>
                        <textarea
                            id={`removal-reply-${item.id}`}
                            value={draft}
                            maxLength={1000}
                            rows={4}
                            onChange={(e) => setReplyDrafts(prev => ({ ...prev, [item.id]: e.target.value }))}
                            className="w-full rounded-xl bg-white dark:bg-nature-950 border border-border-input dark:border-nature-700 text-sm text-text-primary dark:text-white p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => handleReply(item)}
                                disabled={!draft.trim() || replySendingId === item.id}
                                className="py-2.5 px-4 rounded-xl bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on font-bold text-sm disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                            >
                                {replySendingId === item.id ? t('Sending...') : t('Send reply')}
                            </button>
                            {item.subjectReply && (
                                <button
                                    type="button"
                                    onClick={() => setReplyEditing(prev => ({ ...prev, [item.id]: false }))}
                                    className="py-2.5 px-4 rounded-xl bg-nature-200 dark:bg-nature-800 text-text-secondary font-semibold text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                                >
                                    {t('Cancel')}
                                </button>
                            )}
                        </div>
                    </div>
                )}
                {mine && item.proposer?.kind !== 'password' && (
                    reportedCases[item.id] ? (
                        <p className="text-xs font-semibold text-bp-ink-success dark:text-emerald-300" data-testid="removal-case-reported">
                            {t('Reported. The admins and owners will look at it.')}
                        </p>
                    ) : (
                        <button
                            type="button"
                            onClick={() => handleReportCase(item)}
                            className="text-xs font-semibold text-bp-ink-danger underline min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 rounded"
                            data-testid="removal-case-report"
                        >
                            {t('Report this case as false')}
                        </button>
                    )
                )}
            </>
        );
    };

    return (
        <div className="space-y-4" data-testid={preview ? 'decide-preview' : undefined}>
            {preview && <LocalCommunityStrip feature="decisions" {...ways} />}
            {preview && <SampleHeader />}
            {preview && (
                <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-xl p-3" data-testid="voice-credits-card">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-nature-600 dark:text-nature-300">
                        {t('Voice credits')}
                    </div>
                    <div className="text-base sm:text-lg font-black text-nature-950 dark:text-white mt-1 truncate">
                        {Math.floor(samplePoolVoting().voiceCredits)}
                    </div>
                    <div className="text-[10px] text-nature-600 dark:text-nature-300 mt-0.5 leading-snug">
                        {t('For money votes · from completed trades · N votes cost N×N')}
                    </div>
                </div>
            )}
            {readFailed && <ReadFailed onRetry={() => void onRefresh()} testId="decide-failed" />}
            {voteError && !preview && (
                <div className="bg-red-50 dark:bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300 text-sm p-3 rounded-xl flex items-center justify-between">
                    <span>{voteError}</span>
                    <button type="button" onClick={() => setVoteError(null)} aria-label={t('Dismiss error')} className="text-red-700 dark:text-red-400 hover:text-red-900 dark:hover:text-white p-1 min-w-[44px] min-h-[44px] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 rounded-lg">✕</button>
                </div>
            )}

            {/* View Switcher: Open Decisions vs History */}
            <div role="tablist" aria-label={t('Decisions view')} className="flex gap-2">
                <button
                    type="button"
                    role="tab"
                    id="tab-open-decisions"
                    aria-selected={activeView === 'open'}
                    aria-controls="panel-open-decisions"
                    onClick={() => onChangeView('open')}
                    className={`flex-1 min-w-0 py-2.5 px-1.5 rounded-xl border text-sm font-bold flex flex-wrap items-center justify-center gap-1 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                        activeView === 'open'
                            ? 'bg-emerald-50 dark:bg-emerald-500/20 border-emerald-500 text-emerald-800 dark:text-emerald-300 shadow-sm'
                            : 'bg-white dark:bg-nature-900 border-border-primary text-text-muted hover:border-nature-300 dark:hover:border-nature-700'
                    }`}
                >
                    {/* A longer language wraps inside the tab rather than pushing the other tab off a 320 px screen. The words start
                        at their longest word's width, so where that and the count cannot sit side by side the count goes under them. */}
                    <span className="min-w-0 basis-[min-content] grow break-words text-center"><span aria-hidden="true">🗳️ </span>{t('Open Decisions')}</span>
                    {openDecisions.length > 0 && (
                        <span className="bg-bp-commit-fill text-bp-commit-on text-xs px-2 py-0.5 rounded-full font-extrabold">
                            {openDecisions.length}
                        </span>
                    )}
                </button>

                <button
                    type="button"
                    role="tab"
                    id="tab-history-decisions"
                    aria-selected={activeView === 'history'}
                    aria-controls="panel-history-decisions"
                    onClick={() => onChangeView('history')}
                    className={`flex-1 min-w-0 py-2.5 px-1.5 rounded-xl border text-sm font-bold flex items-center justify-center gap-1 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                        activeView === 'history'
                            ? 'bg-emerald-50 dark:bg-emerald-500/20 border-emerald-500 text-emerald-800 dark:text-emerald-300 shadow-sm'
                            : 'bg-white dark:bg-nature-900 border-border-primary text-text-muted hover:border-nature-300 dark:hover:border-nature-700'
                    }`}
                >
                    <span className="min-w-0 break-words text-center"><span aria-hidden="true">📜 </span>{t('Decisions History')}</span>
                </button>
            </div>

            {/* OPEN DECISIONS VIEW */}
            {activeView === 'open' && (
                <div role="tabpanel" id="panel-open-decisions" aria-labelledby="tab-open-decisions" className="space-y-4">
                    {/* Propose Action Banner */}
                    <div className="bg-white dark:bg-nature-900 border border-border-primary rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
                        <div>
                            <div className="flex items-center gap-2">
                                <h3 className="text-text-primary dark:text-white font-bold text-base"><span aria-hidden="true">🌱 </span>{t('Propose Community Action')}</h3>
                                <span className="text-xs text-text-muted font-medium">{t('No bond required')}</span>
                            </div>
                            <p className="text-text-muted text-xs sm:text-sm mt-1 max-w-xl">
                                {t('Binding decisions execute automatically upon passing (§3.7). Open to members who have completed a trade, and to node admins.')}
                            </p>
                            {!preview && !canPropose && (
                                <p className="text-bp-ink-warning text-xs font-semibold mt-1">
                                    <span aria-hidden="true">⚠️ </span>{t('You can propose once you have completed a trade.')}
                                </p>
                            )}
                            {!preview && canPropose && hasOpenDecision && (
                                <p className="text-bp-ink-info dark:text-sky-400 text-xs font-semibold mt-1">
                                    <span aria-hidden="true">ℹ️ </span>{t('You already have an open decision (limit 1 open per author).')}
                                </p>
                            )}
                        </div>

                        {preview ? (
                            <LocalCommunityAction feature="decisions" label={t('+ Propose Decision')} className="w-full sm:w-auto" {...ways} />
                        ) : (
                            <button
                                type="button"
                                onClick={onOpenPropose}
                                disabled={!canPropose || hasOpenDecision}
                                className={`w-full sm:w-auto py-2.5 px-5 rounded-xl font-bold text-sm shadow-md transition-all active:scale-95 break-words sm:whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                                    canPropose && !hasOpenDecision
                                        ? 'bg-bp-sage-fill hover:bg-bp-sage-hover text-bp-sage-on'
                                        : 'bg-nature-100 dark:bg-nature-800 text-text-muted dark:text-nature-500 cursor-not-allowed border border-border-primary dark:border-nature-700/50'
                                }`}
                            >
                                {t('+ Propose Decision')}
                            </button>
                        )}
                    </div>

                    {polls && polls.count > 0 && (
                        <button
                            type="button"
                            onClick={onOpenPolls}
                            data-testid="decide-polls"
                            className="w-full min-h-[44px] flex items-center justify-between gap-2 px-4 py-3 rounded-2xl bg-white dark:bg-nature-900 border border-border-primary text-left text-sm font-bold text-text-primary dark:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                        >
                            <span className="min-w-0 break-words">{pollsOpenLine(polls.count, polls.more)}</span>
                            <span aria-hidden="true">›</span>
                        </button>
                    )}

                    {/* Decisions List */}
                    {openDecisions.length === 0 ? (
                        readFailed ? null : <div className="bg-white dark:bg-nature-900 border border-border-primary rounded-2xl p-8 text-center text-text-muted flex flex-col items-center gap-2">
                            <span className="text-4xl opacity-40" aria-hidden="true">🗳️</span>
                            <div className="text-text-primary dark:text-white font-bold text-base mt-2">{t('No open decisions right now')}</div>
                            <div className="text-sm max-w-md">
                                {t('Decisions appear here when members propose community actions. Propose one or check back later.')}
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {openDecisions.map(item => {
                                const { tally } = item;
                                const quorumPct = Math.min(100, Math.round((tally.totalVoters / Math.max(1, tally.quorumRequired)) * 100));
                                const supportPct = Math.round(tally.supportRatio * 100);
                                const thresholdPct = Math.round(tally.thresholdRequired * 100);
                                const currentCount = startingVoteCount(selectedVoteCount[item.id], item.myVote);
                                const isQuadratic = item.franchise === 'quadratic_trade';
                                const myVoteLine = ownVoteSummary(item.myVote, isQuadratic);
                                const buttons = voteButtonStates(item.myVote, isQuadratic, currentCount);
                                const blocker = isQuadratic ? poolVoteBlocker(myPoolVoting) : null;
                                const creditsLine = isQuadratic ? voiceCreditsLine(myPoolVoting) : null;
                                // A vote a drawn jury decides (removal jury J3): the node sends no split while it is open, and
                                // only a seated juror votes (JuryPanel asks the node for the reader's seat).
                                const jury = isJuryVote(item);
                                const voteButtons = (
                                    <div className="flex flex-wrap gap-3">
                                        {/* Not min-w-0: a button keeps its longest word whole (max-w-full lets a word wider than the card
                                            still break), and flex-wrap puts No under Yes when both cannot fit side by side. */}
                                        <button
                                            type="button"
                                            onClick={() => handleVote(item, true)}
                                            disabled={votingId === item.id || buttons.yes.disabled || !!blocker}
                                            className="flex-1 max-w-full py-2.5 px-4 rounded-xl bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on font-extrabold text-sm shadow transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                                        >
                                            <span aria-hidden="true">👍</span>
                                            <span className="min-w-0 break-words">{votingId === item.id ? t('Recording...') : buttons.yes.label}</span>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => handleVote(item, false)}
                                            disabled={votingId === item.id || buttons.no.disabled || !!blocker}
                                            className="flex-1 max-w-full py-2.5 px-4 rounded-xl bg-bp-danger-fill hover:bg-bp-danger-hover text-bp-danger-on font-extrabold text-sm shadow transition-all active:scale-95 disabled:opacity-50 flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                                        >
                                            <span aria-hidden="true">👎</span>
                                            <span className="min-w-0 break-words">{votingId === item.id ? t('Recording...') : buttons.no.label}</span>
                                        </button>
                                    </div>
                                );

                                // §3.8 Removal ballot debt line
                                const targetName = item.params?.memberName || item.subject?.slice(0, 8) || t('Member');
                                // The node sends the member's balance and debt only to those who can vote in it (and to the member):
                                // balances are private (2026-09-28). Anyone else is told so, never shown a made-up 0.
                                // The node's removal params are whole hundredths: debt_c, balance_c, commonsPool_c (decisions-engine.ts removalBalanceParams).
                                const knowsDebt = typeof item.params?.debt_c === 'number' || typeof item.params?.balance_c === 'number';
                                const debtAmount = typeof item.params?.debt_c === 'number' ? Math.abs(item.params.debt_c) : (typeof item.params?.balance_c === 'number' ? Math.abs(Math.min(0, item.params.balance_c)) : 0);
                                // Whole hundredths, each (the Decision's figures and the pot): counted in Beans for the plural, written as every figure is.
                                const poolAmount = Math.round(item.params?.commonsPool_c ?? commonsBalance ?? 0);
                                const debtWriteOffLine = !knowsDebt
                                    ? tn(poolAmount / 100, "Balances are private: only the members who can vote in this see {name}'s balance and any debt. The Commons pool holds {n} bean.", "Balances are private: only the members who can vote in this see {name}'s balance and any debt. The Commons pool holds {n} beans.", { name: targetName, n: formatHundredths(poolAmount) })
                                    : debtAmount > 0
                                        ? tn(debtAmount / 100, "{name}'s balance is \u2212{n} bean. Removing them charges that {n} to the Commons pool, which currently holds {pool}.", "{name}'s balance is \u2212{n} beans. Removing them charges that {n} to the Commons pool, which currently holds {pool}.", { name: targetName, n: formatHundredths(debtAmount), pool: formatHundredths(poolAmount) })
                                        : t('{name} has no debt. Removing them charges nothing to the Commons pool, which currently holds {pool}.', { name: targetName, pool: formatHundredths(poolAmount) });

                                return (
                                    <div
                                        key={item.id}
                                        className="bg-white dark:bg-nature-900 border border-border-primary rounded-2xl p-5 shadow-sm space-y-3"
                                        data-testid={preview ? 'sample-decision' : undefined}
                                    >
                                        {/* Card Header: Touches, Effect, Franchise, Time Left */}
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="bg-bp-chip-ok-tint text-bp-chip-ok-ink dark:bg-emerald-500/20 dark:text-emerald-300 text-xs font-bold px-2.5 py-1 rounded-lg uppercase tracking-wider">
                                                    {touchesWords(item.touches)}
                                                </span>
                                                <span className="bg-bp-chip-quiet-tint text-bp-chip-quiet-ink text-xs font-semibold px-2.5 py-1 rounded-lg border border-transparent dark:border-nature-700/60">
                                                    {formatEffectLabel(item.effect)}
                                                </span>
                                                <span className="bg-bp-chip-quiet-tint text-bp-chip-quiet-ink text-xs font-semibold px-2.5 py-1 rounded-lg border border-transparent dark:border-nature-700/60">
                                                    {item.franchise === 'quadratic_trade' ? t('Quadratic on Trade') : t('1 Member 1 Vote')}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1.5 bg-bp-chip-warn-tint text-bp-chip-warn-ink dark:bg-amber-500/15 dark:text-amber-300 text-xs font-bold px-2.5 py-1 rounded-lg border border-transparent dark:border-amber-500/20">
                                                <span aria-hidden="true">⏱️</span>
                                                <span>{decisionTimeLeft(item.closesAt)}</span>
                                            </div>
                                        </div>

                                        {/* Title & Description; a case an admin hid as false, in its place (Amendment A point 4) */}
                                        <div>
                                            <h4 className="text-text-primary dark:text-white font-extrabold text-lg tracking-tight">
                                                {decisionShownWords(item).title}
                                            </h4>
                                            {item.caseHiddenAt ? (
                                                <p className="text-bp-ink-warning dark:text-amber-200 text-sm mt-1 leading-relaxed" data-testid="removal-case-hidden">
                                                    {caseHiddenLine(item.caseHiddenReason)}
                                                </p>
                                            ) : (
                                                <p className="text-text-secondary dark:text-nature-300 text-sm mt-1 leading-relaxed">
                                                    {decisionShownWords(item).description}
                                                </p>
                                            )}
                                        </div>

                                        {/* Emergency suspension: the node opened this vote when an admin suspended someone (answer L) */}
                                        {item.effect === 'keep_suspension' && (
                                            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 my-2 space-y-1" data-testid="keep-suspension-box">
                                                <div className="text-sm font-bold text-bp-ink-warning dark:text-amber-200">
                                                    {keepSuspensionHeadline(item.params, item.subject?.slice(0, 8) || t('a member'))}
                                                </div>
                                                <div className="text-xs text-text-secondary dark:text-nature-300">
                                                    {t("Vote Yes to keep it. If this vote doesn't pass, the suspension lifts by itself.")}
                                                </div>
                                            </div>
                                        )}

                                        {/* A pause's own vote: the node opened it when an admin paused someone (removal by vote S2) */}
                                        {isPauseVote(item) && (
                                            <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 my-2 space-y-1" data-testid="pause-vote-box">
                                                <div className="text-sm font-bold text-bp-ink-warning dark:text-amber-200">
                                                    {pauseVoteHeadline(item.params, item.subject?.slice(0, 8) || t('a member'), item.proposer)}
                                                </div>
                                                {/* A second pause within 30 days of a vote that didn't remove them (removal by vote S4) */}
                                                {secondPauseLine(item.params) && (
                                                    <div className="text-sm font-bold text-bp-ink-warning dark:text-amber-200" data-testid="second-pause-line">
                                                        {secondPauseLine(item.params)}
                                                    </div>
                                                )}
                                                {pauseVoteBody(item.params, item.subject?.slice(0, 8) || t('a member'), tally) && (
                                                    <div className="text-xs text-text-secondary dark:text-nature-300">
                                                        {pauseVoteBody(item.params, item.subject?.slice(0, 8) || t('a member'), tally)}
                                                    </div>
                                                )}
                                                {/* Too few can vote: the owner decides when it closes (removal by vote S6) */}
                                                {ownerDecisionLine(item, tally, item.subject?.slice(0, 8) || t('a member')) && (
                                                    <div className="text-sm font-bold text-bp-ink-warning dark:text-amber-200 break-words" data-testid="owner-decision-line">
                                                        {ownerDecisionLine(item, tally, item.subject?.slice(0, 8) || t('a member'))}
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {removalCaseParts(item, true)}

                                        {/* §3.8 Removal Ballot Debt Write-Off Warning Box */}
                                        {item.effect === 'remove_member' && (
                                            <div
                                                className="bg-red-500/10 border border-red-500/30 rounded-xl p-3 my-2"
                                                data-testid="removal-debt-write-off-box"
                                            >
                                                <div className="text-xs font-bold text-bp-ink-danger uppercase tracking-wider mb-0.5">
                                                    {t('Mandatory Debt Disclosure (§3.8)')}
                                                </div>
                                                <div
                                                    className="text-sm font-semibold text-bp-ink-danger dark:text-red-200"
                                                    data-testid="removal-debt-write-off-line"
                                                >
                                                    {debtWriteOffLine}
                                                </div>
                                            </div>
                                        )}

                                        {/* Metrics: Quorum Progress and Tally; a jury's count of jurors, never a split */}
                                        {jury ? (
                                            <div className="bg-nature-100 dark:bg-nature-800/40 border border-border-primary dark:border-nature-700/50 rounded-xl p-3.5 space-y-3">
                                                <JuryTurnoutBox decision={item} name={targetName} />
                                            </div>
                                        ) : (
                                        <div className="bg-nature-100 dark:bg-nature-800/40 border border-border-primary dark:border-nature-700/50 rounded-xl p-3.5 space-y-3">
                                            {/* Quorum */}
                                            <div>
                                                <div className="flex justify-between text-xs font-semibold mb-1">
                                                    <span className="text-text-muted dark:text-nature-300">
                                                        {t('Turnout: {line}', { line: turnoutLine(tally) })}
                                                    </span>
                                                    <span className={tally.quorumMet ? 'text-bp-ink-success' : 'text-text-muted dark:text-nature-300'}>
                                                        {tally.quorumMet ? t('Quorum Met ✅') : t('Pending Quorum')}
                                                    </span>
                                                </div>
                                                <div
                                                    role="progressbar"
                                                    aria-valuenow={Math.min(100, quorumPct)}
                                                    aria-valuemin={0}
                                                    aria-valuemax={100}
                                                    aria-label={t('Quorum progress')}
                                                    className="h-2 bg-nature-200 dark:bg-nature-800 rounded-full overflow-hidden"
                                                >
                                                    <div
                                                        className={`h-full rounded-full transition-all duration-300 ${tally.quorumMet ? 'bg-bp-commit-fill dark:bg-emerald-500' : 'bg-bp-ink-info dark:bg-sky-500'}`}
                                                        style={{ width: `${quorumPct}%` }}
                                                    />
                                                </div>
                                                <div className="text-xs text-text-secondary dark:text-nature-300 mt-1">{electorateLine(tally)}</div>
                                            </div>

                                            {/* Tally & Support */}
                                            <div>
                                                <div className="flex justify-between text-xs font-semibold mb-1">
                                                    <span className="text-text-secondary dark:text-nature-300">
                                                        {t('Tally: Yes {yes} ({pct}%) · No {no}', { yes: tally.yesWeight, pct: supportPct, no: tally.noWeight })}
                                                    </span>
                                                    <span className="text-text-muted dark:text-nature-300">
                                                        {t('Threshold required: {pct}%', { pct: thresholdPct })}
                                                    </span>
                                                </div>
                                                <div
                                                    role="progressbar"
                                                    aria-valuenow={Math.min(100, supportPct)}
                                                    aria-valuemin={0}
                                                    aria-valuemax={100}
                                                    aria-label={t('Support progress')}
                                                    className="h-2 bg-nature-200 dark:bg-nature-800 rounded-full overflow-hidden"
                                                >
                                                    <div
                                                        className={`h-full rounded-full transition-all duration-300 ${tally.passed ? 'bg-bp-commit-fill dark:bg-emerald-500' : 'bg-bp-ink-warning dark:bg-amber-500'}`}
                                                        style={{ width: `${supportPct}%` }}
                                                    />
                                                </div>
                                                {minYesLine(tally) && <div className="text-xs text-text-secondary dark:text-nature-300 mt-1" data-testid="min-yes-line">{minYesLine(tally)}</div>}
                                            </div>
                                        </div>
                                        )}

                                        {/* Voting Action Section */}
                                        <div className="pt-2 border-t border-border-primary flex flex-col gap-2.5">
                                            {item.franchise === 'quadratic_trade' && (
                                                <div className="flex items-center justify-between bg-nature-100 dark:bg-nature-800/60 border border-border-primary dark:border-nature-700/60 rounded-xl px-3 py-2 text-xs">
                                                    <span className="text-text-secondary dark:text-nature-300 font-medium">
                                                        <Sentence
                                                            text={t('Vote Count: {count} (Cost: {cost})')}
                                                            parts={{
                                                                count: <strong className="text-text-primary dark:text-white">{currentCount}</strong>,
                                                                // "1 credit" for one, "credits" for more; a language with more forms has them.
                                                                cost: <strong className="text-bp-ink-success">{tn(currentCount * currentCount, '{n} credit', '{n} credits')}</strong>,
                                                            }}
                                                        />
                                                    </span>
                                                    <div className="flex items-center gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedVoteCount(prev => ({
                                                                ...prev,
                                                                [item.id]: Math.max(1, startingVoteCount(prev[item.id], item.myVote) - 1),
                                                            }))}
                                                            className="w-11 h-11 rounded-xl text-base bg-bg-card border border-border-input text-text-primary hover:bg-nature-200 dark:border-0 dark:bg-nature-700 dark:text-white dark:hover:bg-nature-600 font-bold flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                                            aria-label={t('Decrease votes')}
                                                        >
                                                            -
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setSelectedVoteCount(prev => ({
                                                                ...prev,
                                                                [item.id]: startingVoteCount(prev[item.id], item.myVote) + 1,
                                                            }))}
                                                            className="w-11 h-11 rounded-xl text-base bg-bg-card border border-border-input text-text-primary hover:bg-nature-200 dark:border-0 dark:bg-nature-700 dark:text-white dark:hover:bg-nature-600 font-bold flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                                            aria-label={t('Increase votes')}
                                                        >
                                                            +
                                                        </button>
                                                    </div>
                                                </div>
                                            )}

                                            {blocker && (
                                                <p className="text-sm font-semibold text-bp-ink-warning dark:text-amber-300" data-testid="pool-vote-blocker">{blocker}</p>
                                            )}
                                            {!blocker && creditsLine && (
                                                <p className="text-xs text-text-muted">{creditsLine}</p>
                                            )}

                                            {myVoteLine && (
                                                <p className="text-sm font-bold text-bp-ink-success dark:text-emerald-300 flex items-center gap-1.5">
                                                    <span aria-hidden="true">✓</span>
                                                    <span>{myVoteLine}</span>
                                                </p>
                                            )}

                                            {preview ? (
                                                <div className="flex flex-col sm:flex-row gap-3">
                                                    <LocalCommunityAction feature="decisions" label={t('👍 Vote YES')} className="flex-1" {...ways} />
                                                    <LocalCommunityAction feature="decisions" label={t('👎 Vote NO')} className="flex-1" {...ways} />
                                                </div>
                                            ) : isOwnRemoval(item, identity?.publicKey) ? (
                                                <>
                                                    <p className="text-sm font-semibold text-bp-ink-warning dark:text-amber-300" data-testid="own-removal-note">
                                                        {t("This vote is about you, so you can't vote on it.")}
                                                    </p>
                                                    {jury && <JuryPanel decision={item} open me={identity?.publicKey} name={targetName} onRefresh={onRefresh} />}
                                                </>
                                            ) : jury ? (
                                                <JuryPanel decision={item} open me={identity?.publicKey} name={targetName} voteButtons={voteButtons} onRefresh={onRefresh} />
                                            ) : (
                                                voteButtons
                                            )}
                                            <p className="text-[11px] text-text-muted" data-testid="secret-ballot-note">
                                                {preview ? t('Secret ballot: members see the totals, never who voted how.') : t('🔒 Secret ballot: members see the totals, never who voted how.')}
                                            </p>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* DECISIONS HISTORY VIEW */}
            {activeView === 'history' && (
                <div role="tabpanel" id="panel-history-decisions" aria-labelledby="tab-history-decisions" className="space-y-4">
                    {/* Filters */}
                    <div className="flex flex-wrap gap-2">
                        {(['all', 'executed', 'failed', 'void'] as const).map(f => (
                            <button
                                type="button"
                                key={f}
                                onClick={() => setHistoryFilter(f)}
                                className={`py-1.5 px-3 rounded-xl text-xs font-bold border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                                    historyFilter === f
                                        ? 'bg-bp-commit-fill text-bp-commit-on border-bp-commit-fill'
                                        : 'bg-white dark:bg-nature-900 text-text-muted border-border-primary hover:border-nature-300 dark:hover:border-nature-700'
                                }`}
                            >
                                {upperCase(t(HISTORY_FILTER_WORDS[f]))}
                            </button>
                        ))}
                    </div>

                    {filteredPastDecisions.length === 0 ? (
                        readFailed ? null : <div className="bg-white dark:bg-nature-900 border border-border-primary rounded-2xl p-8 text-center text-text-muted">
                            <span className="text-3xl opacity-40" aria-hidden="true">📜</span>
                            <div className="text-text-primary dark:text-white font-bold text-base mt-2">{t('No history records found')}</div>
                            <div className="text-sm mt-1">
                                {t('Past decisions, tallies, and executed effect provenances will be listed here.')}
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {filteredPastDecisions.map(item => {
                                const { tally } = item;
                                const supportPct = Math.round(tally.supportRatio * 100);
                                // A closed jury vote counts its jurors (removal jury J3), and its panel says how it ended.
                                const juryTurnout = isJuryVote(item) ? juryTurnoutOf(tally) : null;
                                const turnoutWords = juryTurnout ? juryTurnoutLine(juryTurnout) : turnoutLine(tally);

                                let badgeColor = 'bg-bp-chip-danger-tint text-bp-chip-danger-ink border-transparent dark:bg-red-500/20 dark:text-red-300 dark:border-red-500/40';
                                if (item.status === 'executed' || item.status === 'passed') {
                                    badgeColor = 'bg-bp-chip-ok-tint text-bp-chip-ok-ink border-transparent dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/40';
                                } else if (item.status === 'execution_pending_grace') {
                                    badgeColor = 'bg-bp-chip-info-tint text-bp-chip-info-ink border-transparent dark:bg-indigo-500/20 dark:text-indigo-300 dark:border-indigo-500/40';
                                } else if (item.status === 'execution_void' || item.status === 'admin_halted') {
                                    badgeColor = 'bg-bp-chip-warn-tint text-bp-chip-warn-ink border-transparent dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40';
                                }

                                return (
                                    <div
                                        key={item.id}
                                        className="bg-white dark:bg-nature-900 border border-border-primary rounded-2xl p-5 shadow-sm space-y-3"
                                    >
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-2">
                                                <span className="bg-bp-chip-quiet-tint text-bp-chip-quiet-ink text-xs font-semibold px-2.5 py-1 rounded-lg border border-transparent dark:border-nature-700/60">
                                                    {touchesWords(item.touches)}
                                                </span>
                                                <span className="bg-bp-chip-quiet-tint text-bp-chip-quiet-ink text-xs font-semibold px-2.5 py-1 rounded-lg border border-transparent dark:border-nature-700/60">
                                                    {formatEffectLabel(item.effect)}
                                                </span>
                                            </div>
                                            <span className={`text-xs font-extrabold px-2.5 py-1 rounded-lg border uppercase tracking-wider ${badgeColor}`}>
                                                {own(STATUS_WORDS, item.status) ? t(STATUS_WORDS[item.status]) : item.status.replace(/_/g, ' ')}
                                            </span>
                                        </div>

                                        <div>
                                            <h4 className="text-text-primary dark:text-white font-extrabold text-base">
                                                {decisionShownWords(item).title}
                                            </h4>
                                            {item.caseHiddenAt ? (
                                                <p className="text-bp-ink-warning dark:text-amber-200 text-xs sm:text-sm mt-0.5 leading-relaxed" data-testid="removal-case-hidden">
                                                    {caseHiddenLine(item.caseHiddenReason)}
                                                </p>
                                            ) : (
                                                <p className="text-text-secondary dark:text-nature-300 text-xs sm:text-sm mt-0.5 leading-relaxed">
                                                    {decisionShownWords(item).description}
                                                </p>
                                            )}
                                        </div>

                                        {removalCaseParts(item, false)}

                                        {/* Final Tally */}
                                        <div className="bg-nature-100 dark:bg-nature-800/40 border border-border-primary dark:border-nature-700/50 rounded-xl p-3 text-xs text-text-secondary dark:text-nature-300 flex justify-between items-center">
                                            <span>
                                                {tally.quorumMet ? t('Turnout: {line} (Met ✅)', { line: turnoutWords }) : t('Turnout: {line} (Unmet ❌)', { line: turnoutWords })}
                                            </span>
                                            <span className="font-semibold">
                                                {t('Yes: {yes} ({pct}%) · No: {no}', { yes: tally.yesWeight, pct: supportPct, no: tally.noWeight })}
                                            </span>
                                        </div>

                                        {isJuryVote(item) && (
                                            <JuryPanel
                                                decision={item}
                                                open={false}
                                                me={identity?.publicKey}
                                                name={item.params?.memberName || item.subject?.slice(0, 8) || t('Member')}
                                                onRefresh={onRefresh}
                                            />
                                        )}

                                        {/* Who Authorised Each Executed Effect (§3.7, §3.8) */}
                                        <div className="bg-nature-100 dark:bg-nature-800/60 border border-border-primary dark:border-nature-700/60 rounded-xl p-3 text-xs space-y-1">
                                            <div className="text-xs font-bold uppercase tracking-wider text-text-muted dark:text-nature-300">
                                                {t('Authorisation & Provenance')}
                                            </div>
                                            {/* Too few could vote, and an owner decided it (removal by vote S6): not the community's vote */}
                                            {item.ownerDecisionCarriedAt && (
                                                <div className="text-bp-ink-warning dark:text-amber-300 font-semibold break-words" data-testid="owner-decision-line">
                                                    {ownerDecisionLine(item, tally, item.subject?.slice(0, 8) || t('a member'))}
                                                </div>
                                            )}
                                            {item.status === 'executed' && (
                                                <>
                                                    {!item.ownerDecisionCarriedAt && (
                                                        <div className="text-bp-ink-success dark:text-emerald-300 font-semibold">
                                                            {t('Authorised by: Community Vote ({ref})', { ref: `system:decision:${item.id.slice(0, 8)}` })}
                                                        </div>
                                                    )}
                                                    <div className="text-text-muted dark:text-nature-300 font-mono text-[11px]">
                                                        {t('Provenance: {ref} · {reason}', { ref: `system:decision:${item.id}`, reason: item.executionReason || t('Executed successfully') })}
                                                    </div>
                                                </>
                                            )}
                                            {item.status === 'admin_halted' && (
                                                <div className="text-bp-ink-warning dark:text-amber-300 font-semibold">
                                                    {t('Halted by an admin — Reason: {reason}', { reason: item.adminHaltReason ?? '' })}
                                                </div>
                                            )}
                                            {item.status === 'execution_pending_grace' && (
                                                <div className="text-bp-chip-info-ink dark:text-indigo-300 font-semibold">
                                                    {t('In 7-day Grace Window: Scheduled for removal on {date}', { date: formatDate(new Date(item.gracePeriodEndsAt!), 'day-month-year') })}
                                                </div>
                                            )}
                                            {item.status === 'execution_void' && (
                                                <div className="text-bp-ink-warning dark:text-amber-300">
                                                    {t('Void: {reason}', { reason: item.executionReason || t('Subject no longer exists or was pruned') })}
                                                </div>
                                            )}
                                            {item.status === 'failed' && (
                                                <div className="text-bp-ink-danger">
                                                    {notExecutedLine(tally, item)}
                                                </div>
                                            )}
                                            {item.status === 'unresolved' && (
                                                <div className="text-text-muted dark:text-nature-300">
                                                    {t('Expired unresolved: Quorum not reached')}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
