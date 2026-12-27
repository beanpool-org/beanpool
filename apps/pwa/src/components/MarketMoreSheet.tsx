import { useRef, useState, type ReactNode } from 'react';
import { t, word } from '@beanpool/core';
import { useDialogFocus } from './dialog-focus';

const WORDS = {
    title: word('More filters'),
    beans: word('Beans only'),
    beansLine: word('Hide listings that also need cash'),
    newcomers: word('New members'),
    newcomersLine: word('People still waiting for a first trade'),
    everyone: word('Everyone and my groups'),
    pickGroup: word('Or pick one group'),
    guide: word('Pricing Guide'),
    guideLine: word('What things usually cost here'),
    clear: word('Clear all'),
    done: word('Done'),
} as const;

const ROW = 'w-full min-h-[56px] py-1.5 flex items-center gap-3 border-0 border-t border-solid border-border-primary bg-transparent text-start cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-bp-accent-fill';

function RowWords({ title, line }: { title: string; line: string }) {
    return (
        <span className="flex-1 min-w-0">
            <span className="block text-sm font-extrabold text-text-primary break-words">{title}</span>
            <span className="block text-xs text-text-secondary leading-snug break-words">{line}</span>
        </span>
    );
}

function SwitchRow({ icon, title, line, on, onChange, testId }: { icon: ReactNode; title: string; line: string; on: boolean; onChange: (on: boolean) => void; testId: string }) {
    return (
        <button type="button" role="switch" aria-checked={on} data-testid={testId} onClick={() => onChange(!on)} className={ROW}>
            <span aria-hidden="true" className="w-8 shrink-0 flex justify-center text-xl">{icon}</span>
            <RowWords title={title} line={line} />
            <span aria-hidden="true" className={`shrink-0 w-[46px] h-[28px] p-[3px] rounded-full flex ${on ? 'justify-end bg-bp-commit-fill' : 'justify-start bg-bp-chip-quiet-tint'}`}>
                <span className={`w-[22px] h-[22px] rounded-full ${on ? 'bg-bp-commit-on' : 'bg-bp-chip-quiet-ink'}`} />
            </span>
        </button>
    );
}

export interface MarketMoreFilters {
    /** Absent where the row does not belong (Beans that live in another community, a visitor, Events). */
    beansOnly?: { on: boolean; onChange: (on: boolean) => void };
    newMembers?: { on: boolean; onChange: (on: boolean) => void };
    /** Only for a member in a group. `chosen` is 'all' or a group's id. */
    groups?: { chosen: string; list: readonly { id: string; name: string }[]; onChange: (id: string) => void };
    onPricingGuide?: () => void;
}

/** How many of the sheet's filters are on: the number on the Market's More chip. */
export function moreFiltersOn({ beansOnly, newMembers, groups }: MarketMoreFilters): number {
    return Number(!!beansOnly?.on) + Number(!!newMembers?.on) + Number(!!groups && groups.chosen !== 'all');
}

/** Whether the sheet would hold anything: without a row there is no More chip. */
export function hasMoreFilters({ beansOnly, newMembers, groups, onPricingGuide }: MarketMoreFilters): boolean {
    return !!(beansOnly || newMembers || groups || onPricingGuide);
}

/**
 * The Market's More sheet (DESIGN-market-small-screens-2612-fable.md §3.1): every filter that is not Category or Distance, and
 * the way to the Pricing Guide. Each choice takes effect at once. It covers the bottom bar, so its last row is never under it.
 */
export function MarketMoreSheet({ filters, onClose }: { filters: MarketMoreFilters; onClose: () => void }) {
    const dialog = useRef<HTMLDivElement | null>(null);
    useDialogFocus(dialog, onClose);
    const [pickingGroup, setPickingGroup] = useState(false);
    const { beansOnly, newMembers, groups, onPricingGuide } = filters;
    const chosenGroup = groups?.list.find((g) => g.id === groups.chosen);
    const clear = () => { beansOnly?.onChange(false); newMembers?.onChange(false); groups?.onChange('all'); };
    return (
        <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/50" onClick={onClose}>
            <div
                ref={dialog}
                role="dialog"
                aria-modal="true"
                aria-labelledby="market-more-title"
                data-testid="market-more-sheet"
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-bg-card border border-border-primary shadow-2xl px-4 pt-2"
                style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}
            >
                <div className="flex items-center gap-2">
                    {/* Focused as the sheet opens, to be read out; it is no control, so no ring. Inline: index.css colours a class's outline in dark. */}
                    <h2 id="market-more-title" tabIndex={-1} style={{ outline: 'none' }} className="flex-1 min-w-0 m-0 text-lg font-extrabold text-text-primary break-words">{t(WORDS.title)}</h2>
                    <button type="button" onClick={onClose} aria-label={t('Close')}
                        className="shrink-0 w-[44px] h-[44px] rounded-full border-0 bg-transparent text-text-secondary text-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill">
                        ✕
                    </button>
                </div>
                {beansOnly && (
                    // The bean the app ships, not the emoji: that one is newer than the oldest phones can draw (design §0).
                    <SwitchRow testId="market-more-beans" icon={<img src="/assets/bean.png" alt="" className="w-[22px] h-[22px] object-contain" />}
                        title={t(WORDS.beans)} line={t(WORDS.beansLine)} on={beansOnly.on} onChange={beansOnly.onChange} />
                )}
                {newMembers && (
                    <SwitchRow testId="market-more-new-members" icon="🌱"
                        title={t(WORDS.newcomers)} line={t(WORDS.newcomersLine)} on={newMembers.on} onChange={newMembers.onChange} />
                )}
                {groups && (<>
                    <button type="button" data-testid="market-more-groups" aria-expanded={pickingGroup} onClick={() => setPickingGroup((v) => !v)} className={ROW}>
                        <span aria-hidden="true" className="w-8 shrink-0 text-center text-xl">👥</span>
                        <RowWords title={chosenGroup?.name ?? t(WORDS.everyone)} line={t(WORDS.pickGroup)} />
                        <span aria-hidden="true" className="shrink-0 text-text-secondary">{pickingGroup ? '▴' : '▾'}</span>
                    </button>
                    {pickingGroup && (
                        <div role="group" aria-label={t('Filter feed by group')} className="ps-11 pb-2 flex flex-col">
                            {[{ id: 'all', name: t(WORDS.everyone) }, ...groups.list].map((g) => (
                                <button key={g.id} type="button" aria-pressed={groups.chosen === g.id}
                                    onClick={() => { groups.onChange(g.id); setPickingGroup(false); }}
                                    className={`min-h-[44px] px-3 py-1.5 rounded-xl border-0 text-start text-sm font-bold break-words cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill ${groups.chosen === g.id ? 'bg-bp-chip-ok-tint text-bp-chip-ok-ink' : 'bg-transparent text-text-primary'}`}>
                                    {g.name}
                                </button>
                            ))}
                        </div>
                    )}
                </>)}
                {onPricingGuide && (
                    <button type="button" data-testid="market-more-pricing-guide" onClick={onPricingGuide} className={ROW}>
                        <span aria-hidden="true" className="w-8 shrink-0 text-center text-xl">💡</span>
                        <RowWords title={t(WORDS.guide)} line={t(WORDS.guideLine)} />
                        <span aria-hidden="true" className="shrink-0 text-text-secondary text-lg rtl:-scale-x-100">›</span>
                    </button>
                )}
                <div className="flex flex-wrap gap-2 pt-3">
                    {moreFiltersOn(filters) > 0 && (
                        <button type="button" data-testid="market-more-clear" onClick={clear}
                            className="grow min-h-[48px] px-4 rounded-xl border border-solid border-border-primary bg-transparent text-sm font-extrabold text-text-primary cursor-pointer break-words">
                            {t(WORDS.clear)}
                        </button>
                    )}
                    <button type="button" data-testid="market-more-done" onClick={onClose}
                        className="grow min-h-[48px] px-4 rounded-xl border-0 bg-bp-commit-fill hover:bg-bp-commit-hover text-sm font-extrabold text-bp-commit-on cursor-pointer break-words">
                        {t(WORDS.done)}
                    </button>
                </div>
            </div>
        </div>
    );
}
