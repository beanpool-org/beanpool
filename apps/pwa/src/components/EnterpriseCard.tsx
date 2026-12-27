/**
 * One enterprise or project on the Commons, as the list draws it (ProjectsPage), and Example Valley's in the Commons
 * preview (ShowcasePreviews CommonsPreview): the same card fed the sample, `sample` adding the 🏘️ Local community pill.
 */
import { useState } from 'react';
import { enterpriseCardView, type EnterpriseBadgeId, type EnterpriseCardLine, type EnterpriseLineTone } from '@beanpool/core';
import type { Treasury } from '../lib/api';
import { resolveAvatarUrl } from '../lib/avatar';
import { LocalCommunityPill } from './LocalCommunityMark';
import { CategoryTile } from './CategoryTile';

/** A badge's colours by what it says. */
const BADGE_CLASS: Record<EnterpriseBadgeId, string> = {
    paused: 'bg-bp-chip-warn-tint text-bp-chip-warn-ink border-transparent dark:bg-amber-500/20 dark:text-amber-400 dark:border-amber-500/40',
    winding_up: 'bg-bp-chip-danger-tint text-bp-chip-danger-ink border-transparent dark:bg-rose-500/20 dark:text-rose-300 dark:border-rose-500/40',
    closed: 'bg-bp-chip-quiet-tint text-bp-chip-quiet-ink border-transparent dark:bg-stone-700 dark:text-stone-300 dark:border-stone-600',
    funded: 'bg-bp-chip-ok-tint text-bp-chip-ok-ink border-transparent dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
    project: 'bg-bp-chip-warn-tint text-bp-chip-warn-ink border-transparent dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
    enterprise: 'bg-bp-chip-info-tint text-bp-chip-info-ink border-transparent dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/60',
};

const TONE_CLASS: Record<EnterpriseLineTone, string> = {
    plain: 'text-text-secondary dark:text-nature-300',
    muted: 'text-text-muted',
    good: 'text-bp-ink-success',
    warning: 'text-bp-ink-warning',
    danger: 'text-bp-ink-danger',
};

export function EnterpriseCard({ treasury, onOpen, sample = false }: { treasury: Treasury; onOpen?: (publicKey: string) => void; sample?: boolean }) {
    // Avatar URLs that failed to load; the card shows the no-avatar placeholder instead of alt text.
    const [failedAvatars, setFailedAvatars] = useState<ReadonlySet<string>>(() => new Set());
    // What the card says, and in what order, is core's (enterpriseCardView), the same as the phone's card. This draws it.
    const { badges, lines, progress, funded } = enterpriseCardView(treasury);
    const resolvedAvatar = resolveAvatarUrl(treasury.avatar || treasury.avatarUrl, treasury.publicKey);
    const fallbackAvatar = resolveAvatarUrl(null, treasury.publicKey);
    const avatarSrc = (resolvedAvatar && !failedAvatars.has(resolvedAvatar))
        ? resolvedAvatar
        : (fallbackAvatar && !failedAvatars.has(fallbackAvatar))
            ? fallbackAvatar
            : null;
    const meta = lines.find(l => l.id === 'meta');
    const bar = lines.findIndex(l => l.id === 'raised');
    const line = (l: EnterpriseCardLine) => {
        const testId = `enterprise-line-${l.id}`;
        if (l.id === 'purpose') {
            // The keepers' own words, shown as written.
            return <p key={l.id} data-testid={testId} className={`text-xs line-clamp-2 leading-relaxed ${TONE_CLASS[l.tone]}`}>{l.text}</p>;
        }
        if (l.id === 'balance') {
            return (
                <div key={l.id} className="flex flex-wrap justify-between items-center gap-x-2 text-xs pt-2 border-t border-border-primary">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted">{l.label}</span>
                    <span data-testid={testId} className={`font-black text-sm ${TONE_CLASS[l.tone]}`}>{l.text}</span>
                </div>
            );
        }
        if (l.id === 'pledge') {
            return (
                <div key={l.id} aria-hidden="true" className="w-full py-2 px-3 rounded-xl bg-bp-commit-fill text-bp-commit-on font-bold text-xs shadow-sm flex items-center justify-center gap-1.5 pointer-events-none">
                    <span aria-hidden="true">🌱</span> <span data-testid={testId}>{l.text}</span>
                </div>
            );
        }
        // The hourglass is a mark, not a word: a screen reader skips it.
        return <p key={l.id} data-testid={testId} className={`text-[11px] font-bold ${TONE_CLASS[l.tone]}`}>{l.id === 'deadline' && <span aria-hidden="true">⏳ </span>}{l.text}</p>;
    };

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
                            {/* A long name wraps to a second line rather than being cut at one (design §4.3). */}
                            <h3 className="font-bold text-base text-text-primary dark:text-white group-hover:text-bp-ink-success transition-colors break-words line-clamp-2 min-w-0">
                                {treasury.name}
                            </h3>
                            {badges.map(badge => (
                                <span key={badge.id} data-testid={`enterprise-badge-${badge.id}`} className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${BADGE_CLASS[badge.id]}`}>
                                    {badge.text}
                                </span>
                            ))}
                        </div>
                        {meta && <p data-testid="enterprise-line-meta" className="text-xs text-text-muted mt-0.5">{meta.text}</p>}
                    </div>
                </div>

                {lines.filter((l, i) => l.id !== 'meta' && (bar < 0 || i <= bar)).map(line)}
                {progress !== null && (
                    <div className="w-full bg-nature-200 dark:bg-nature-800 h-2 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full transition-all ${funded ? 'bg-bp-commit-fill dark:bg-emerald-500' : 'bg-bp-commit-fill dark:bg-emerald-600'}`} style={{ width: `${progress}%` }} />
                    </div>
                )}
                {bar >= 0 && lines.slice(bar + 1).map(line)}
            </div>
        </div>
    );
}
