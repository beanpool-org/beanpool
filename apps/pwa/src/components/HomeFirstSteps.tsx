/**
 * First steps as a tick list, the phone's card (apps/native/components/home/HomeCardBodies.tsx StepsBody; small-screens
 * design §6, slice SM7): a ring beside "3 of 6 done" on top, then one round tick a line. A line left opens its action and
 * a line done is ticked and opens nothing. It reminds and never blocks, and pays no Beans.
 */
import { t } from '@beanpool/core';
import { HomeLine } from './HomeCard';

export interface FirstStepLine {
    key: string;
    text: string;
    done: boolean;
    href?: string;
    /** Where a line left leads. */
    go?: () => void;
}

const RADIUS = 15;
const ROUND = 2 * Math.PI * RADIUS;

/** How far along, drawn: the words beside it say it, so a screen reader is told nothing here. */
function Ring({ done, of }: { done: number; of: number }) {
    return (
        <svg aria-hidden="true" viewBox="0 0 36 36" className="shrink-0 w-9 h-9 -rotate-90" fill="none" strokeWidth="6">
            <circle cx="18" cy="18" r={RADIUS} stroke="currentColor" className="text-nature-200 dark:text-nature-700" />
            <circle cx="18" cy="18" r={RADIUS} stroke="currentColor" className="text-bp-commit-fill" strokeDasharray={`${of ? (done / of) * ROUND : 0} ${ROUND}`} />
        </svg>
    );
}

function Tick({ on }: { on: boolean }) {
    return (
        <span aria-hidden="true" data-testid={on ? 'home-steps-tick-on' : 'home-steps-tick-off'}
            className={`shrink-0 w-6 h-6 rounded-full border-2 flex items-center justify-center text-sm font-black leading-none ${on
                ? 'bg-bp-commit-fill border-bp-commit-fill text-bp-commit-on'
                : 'border-nature-500 dark:border-nature-400'}`}>
            {on ? '✓' : ''}
        </span>
    );
}

export function FirstStepsList({ lines, count }: { lines: FirstStepLine[]; count: string }) {
    return (
        <>
            <div className="flex items-center gap-3 mb-1">
                <Ring done={lines.filter(l => l.done).length} of={lines.length} />
                <p className="m-0 min-w-0 flex-1 text-base font-extrabold break-words text-nature-900 dark:text-white" data-testid="home-steps-count">{count}</p>
            </div>
            {lines.map(l => {
                const words = <span className="min-w-0 flex-1 break-words">{l.text}</span>;
                if (l.done) {
                    return (
                        <div key={l.key} data-testid={`home-step-${l.key}`} className="min-h-[44px] flex items-center gap-3 py-1.5 text-sm text-text-primary min-w-0">
                            <Tick on />
                            <span className="sr-only">{t('Done: {text}', { text: l.text })}</span>
                            <span aria-hidden="true" className="min-w-0 flex-1 break-words">{l.text}</span>
                        </div>
                    );
                }
                return (
                    <HomeLine key={l.key} onClick={l.go} href={l.href} external={!!l.href} label={t('To do: {text}', { text: l.text })} testId={`home-step-${l.key}`}>
                        <Tick on={false} />
                        {words}
                        <span aria-hidden="true" className="shrink-0 text-lg text-text-secondary">›</span>
                    </HomeLine>
                );
            })}
        </>
    );
}
