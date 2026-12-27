/**
 * One enterprise or project on the Commons, as the list draws it (ProjectsPage), and Example Valley's in the Commons
 * preview (ShowcasePreviews CommonsPreview): the same card fed the sample, `sample` adding the 🏘️ Local community pill.
 */
import { useState } from 'react';
import { deadlineDaysRemaining, formatHundredths, t, tn } from '@beanpool/core';
import type { Treasury } from '../lib/api';
import { resolveAvatarUrl } from '../lib/avatar';
import { takesPledges } from '../lib/enterprise-pledge';
import { LocalCommunityPill } from './LocalCommunityMark';
import { Sentence } from './Sentence';
import { CategoryTile } from './CategoryTile';

/** Energy Balance sentence (docs/the-commons.md §2.2), from whole hundredths of a Bean. */
function energySentence(energyBalance_c: number): string {
    const owed = Math.abs(energyBalance_c);
    if (owed === 0) return t('Square — nothing owed either way');
    const n = { n: formatHundredths(owed) };
    return energyBalance_c > 0
        ? tn(owed / 100, 'We owe them {n} bean of work', 'We owe them {n} beans of work', n)
        : tn(owed / 100, 'They owe us {n} bean of work', 'They owe us {n} beans of work', n);
}

function getDaysRemaining(deadline: string | null | undefined): { text: string; expired: boolean } | null {
    if (!deadline) return null;
    const days = deadlineDaysRemaining(deadline);
    if (days < 0) return { text: t('Expired'), expired: true };
    if (days === 0) return { text: t('Ends today'), expired: false };
    return { text: tn(days, '{n} day left', '{n} days left'), expired: false };
}

export function EnterpriseCard({ treasury, onOpen, sample = false }: { treasury: Treasury; onOpen?: (publicKey: string) => void; sample?: boolean }) {
    // Avatar URLs that failed to load; the card shows the no-avatar placeholder instead of alt text.
    const [failedAvatars, setFailedAvatars] = useState<ReadonlySet<string>>(() => new Set());
    // Whole hundredths of a Bean, each (the node's `*_c` fields).
    const hasGoal = treasury.goalAmount_c != null && treasury.goalAmount_c > 0;
    const currentRaised = treasury.currentAmount_c != null ? treasury.currentAmount_c : Math.max(0, treasury.balance_c);
    const goal = treasury.goalAmount_c || 1;
    const progress = Math.min(100, (currentRaised / goal) * 100);
    const isFunded = hasGoal && (currentRaised >= goal || treasury.status === 'funded' || treasury.status === 'completed');
    const daysRemaining = getDaysRemaining(treasury.deadlineAt);
    const resolvedAvatar = resolveAvatarUrl(treasury.avatar || treasury.avatarUrl, treasury.publicKey);
    const fallbackAvatar = resolveAvatarUrl(null, treasury.publicKey);
    const avatarSrc = (resolvedAvatar && !failedAvatars.has(resolvedAvatar))
        ? resolvedAvatar
        : (fallbackAvatar && !failedAvatars.has(fallbackAvatar))
            ? fallbackAvatar
            : null;
    // The line under the name: its handle and two facts, each whole in the member's language.
    const liveOffers = treasury.liveOffers ?? 0;
    const stateText = treasury.status === 'completed'
        ? t('Completed · Closed')
        : treasury.status === 'winding_up'
            ? t('Winding up')
            : treasury.paused
                ? t('Paused for season')
                : tn(liveOffers, '{n} live offer', '{n} live offers');
    const keeperCount = treasury.keepers?.length ?? 0;
    const keeperText = keeperCount > 0 ? tn(keeperCount, '{n} keeper', '{n} keepers') : null;
    const meta = [treasury.callsign ? `@${treasury.callsign}` : null, stateText, keeperText].filter(Boolean).join(' · ');

    return (
        <div
            role="button"
            tabIndex={0}
            data-testid={sample ? 'sample-enterprise-card' : undefined}
            onClick={() => onOpen?.(treasury.publicKey)}
            onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpen?.(treasury.publicKey);
                }
            }}
            className="bg-white dark:bg-nature-900 border border-border-primary hover:border-emerald-500/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-2xl p-5 transition-all cursor-pointer shadow-sm hover:shadow-md flex flex-col justify-between group"
        >
            <div className="space-y-3">
                {/* Example Valley's: the pill on its own row, the card's full width (beside the name it ran past the card at 320 px). */}
                {sample && <div><LocalCommunityPill /></div>}
                {/* Top row: Avatar + Name + Lifecycle Tag */}
                <div className="flex items-start gap-3">
                    <div className="w-12 h-12 rounded-xl overflow-hidden shrink-0 flex items-center justify-center">
                        {avatarSrc ? (
                            <img
                                src={avatarSrc}
                                alt={treasury.name}
                                onError={() => setFailedAvatars(prev => new Set(prev).add(avatarSrc))}
                                className="w-full h-full object-cover"
                            />
                        ) : (
                            <CategoryTile category="general" size="thumb" />
                        )}
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            {/* The sample's whole name, wrapped: at 320 px with 1.3x text one line held "Example …". A local card keeps
                                its one cut line, as before (review opus-2063-confirm1 NB1). */}
                            <h3 className={`font-bold text-base text-text-primary dark:text-white group-hover:text-bp-ink-success transition-colors ${sample ? 'break-words min-w-0' : 'truncate'}`}>
                                {treasury.name}
                            </h3>
                            {treasury.paused && treasury.status !== 'winding_up' && treasury.status !== 'completed' && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-bp-chip-warn-tint text-bp-chip-warn-ink border-transparent dark:bg-amber-500/20 dark:text-amber-400 dark:border-amber-500/40">
                                    {t('⏸️ Paused')}
                                </span>
                            )}
                            {treasury.status === 'winding_up' && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-bp-chip-danger-tint text-bp-chip-danger-ink border-transparent dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/40">
                                    {t('⏳ Winding up')}
                                </span>
                            )}
                            {treasury.status === 'completed' && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-bp-chip-quiet-tint text-bp-chip-quiet-ink border-transparent dark:bg-stone-700 dark:text-stone-300 dark:border-stone-600">
                                    {t('Closed', undefined, 'an enterprise')}
                                </span>
                            )}
                            {isFunded ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-bp-chip-ok-tint text-bp-chip-ok-ink border-transparent dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60">
                                    {t('🎉 Funded')}
                                </span>
                            ) : hasGoal || treasury.lifecycle === 'bounded' ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-bp-chip-warn-tint text-bp-chip-warn-ink border-transparent dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60">
                                    {t('🌱 Project')}
                                </span>
                            ) : (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-bp-chip-info-tint text-bp-chip-info-ink border-transparent dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/60">
                                    {t('🏛️ Enterprise')}
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-text-muted mt-0.5">
                            {meta}
                        </p>
                    </div>
                </div>

                {/* Purpose statement (docs/the-commons.md §2.1): the keepers' own words, shown as written. */}
                <p className="text-xs text-text-secondary dark:text-nature-300 line-clamp-2 leading-relaxed">
                    {treasury.purpose || treasury.description || t('Community enterprise')}
                </p>

                {/* Energy Balance sentence (docs/the-commons.md §2.2) */}
                {treasury.balance_c != null && (
                    <p className="text-[11px] text-text-muted italic">
                        {energySentence(treasury.balance_c)}
                    </p>
                )}

                {/* Financial Ceiling indicator if surplus exists */}
                {treasury.earnedSurplus_c != null && treasury.earnedSurplus_c > 0 && (
                    <div className="flex items-center gap-1 text-[11px] text-bp-ink-success">
                        <span aria-hidden="true">📈</span>
                        <span>{t('Earned Surplus: {amount} 🫘', { amount: formatHundredths(treasury.earnedSurplus_c) })}</span>
                    </div>
                )}
            </div>

            <div className="mt-4 pt-3 border-t border-border-primary space-y-2">
                {/* Balance Row */}
                <div className="flex justify-between items-center text-xs">
                    <div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
                            {t('Balance')}
                        </div>
                        {treasury.balance_c < 0 && (
                            <div className="text-[11px] font-bold text-bp-ink-warning">
                                {t('in deficit (keepers eat last)')}
                            </div>
                        )}
                    </div>
                    <div className={`font-black text-sm ${treasury.balance_c < 0 ? 'text-bp-ink-warning' : 'text-bp-ink-success'}`}>
                        {formatHundredths(treasury.balance_c)} 🫘
                    </div>
                </div>

                {/* Funding progress if Bounded Project */}
                {hasGoal && (
                    <div className="space-y-1.5 pt-1">
                        <div className="flex justify-between items-end text-xs">
                            {/* One sentence for the translator: the amount raised is its bold part. */}
                            <span className="font-normal text-text-muted">
                                <Sentence
                                    text={t('{amount} raised of {goal} 🫘', { goal: formatHundredths(treasury.goalAmount_c ?? 0) })}
                                    parts={{ amount: <span className={`font-bold ${isFunded ? 'text-bp-ink-success' : 'text-text-primary dark:text-white'}`}>{formatHundredths(currentRaised)} 🫘</span> }}
                                />
                            </span>
                            {daysRemaining && (
                                <span className={`text-[11px] font-bold ${daysRemaining.expired ? 'text-bp-ink-danger' : 'text-text-muted'}`}>
                                    <span aria-hidden="true">⏳ </span>{daysRemaining.text}
                                </span>
                            )}
                        </div>
                        <div className="w-full bg-nature-200 dark:bg-nature-800 h-2 rounded-full overflow-hidden">
                            <div
                                className={`h-full rounded-full transition-all ${isFunded ? 'bg-bp-commit-fill dark:bg-emerald-500' : 'bg-bp-commit-fill dark:bg-emerald-600'}`}
                                style={{ width: `${progress}%` }}
                            />
                        </div>

                        {/* Primary CTA if has goal, not funded, and the enterprise still takes pledges. Core's rule reads the old
                            names; it only compares raised with goal, so the hundredths go in as they are. */}
                        {takesPledges({ goalAmount: treasury.goalAmount_c, currentAmount: treasury.currentAmount_c, balance: treasury.balance_c, status: treasury.status, lifecycle: treasury.lifecycle, deadlineAt: treasury.deadlineAt }) && (
                            <div
                                aria-hidden="true"
                                className="w-full mt-2 py-2 px-3 rounded-xl bg-bp-commit-fill text-bp-commit-on font-bold text-xs shadow-sm flex items-center justify-center gap-1.5 pointer-events-none"
                            >
                                <span aria-hidden="true">🌱</span> {t('Pledge Beans')}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
