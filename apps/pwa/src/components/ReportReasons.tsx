import { REPORT_REASONS, REPORT_WORDS } from '../lib/reportReasons';
import { t } from '@beanpool/core';
import { Sentence } from './Sentence';

/**
 * The five reasons to pick from, and what "Child safety" is for: one drawing of them, for the report card (ReportModal) and
 * the member's sheets (MemberSheet). Each is picked as it is written in English, which the node reads, and shown through t().
 */
export function ReportReasons({ picked, onPick }: { picked: string; onPick: (reason: string) => void }) {
    return (
        <>
            <div className="flex flex-wrap gap-2">
                {REPORT_REASONS.map((reason, i) => {
                    const isSelected = picked === reason;
                    return (
                        <button
                            key={reason}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => onPick(reason)}
                            className={`min-h-[44px] px-3.5 py-2 rounded-full text-xs font-bold cursor-pointer transition-all motion-reduce:transition-none border flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                                isSelected
                                    ? 'bg-bp-danger-fill text-bp-danger-on border-bp-danger-fill shadow-sm'
                                    : 'bg-nature-50 dark:bg-nature-800 text-nature-700 dark:text-nature-300 border-nature-200 dark:border-nature-700 hover:bg-nature-100 dark:hover:bg-nature-700 dark:hover:text-nature-200'
                            }`}
                        >
                            {isSelected ? t('✓ {reason}', { reason: t(REPORT_REASONS[i]) }) : t(REPORT_REASONS[i])}
                        </button>
                    );
                })}
            </div>
            <p className="mt-2 text-xs text-text-muted dark:text-nature-300">
                <Sentence text={t('{reason}: {hint}', { hint: t(REPORT_WORDS.childSafetyHint) })} parts={{ reason: <span className="font-bold">{t(REPORT_WORDS.childSafety)}</span> }} />
            </p>
        </>
    );
}
