import { HOLD_WORDS, t, type HoldPhase } from '@beanpool/core';
import { PAY_WORDS } from '../lib/debts';

/**
 * A held payment's lines on its form (lib/payment-hold.ts), as the phone's components/PaymentHeld.tsx draws them: the
 * lost-answer line (core PAY_UNANSWERED), then "Checking your Ledger…" while the node is read, or Check again once a read
 * got no answer. Drawn from the hold, never from the form's error, so it stays while the form is closed and opened again,
 * and the button that pays stays off under it.
 */
export function PaymentHeld({ phase, onCheckAgain, testId = 'payment-held' }: { phase: HoldPhase; onCheckAgain: () => void; testId?: string }) {
    if (phase === null) return null;
    return (
        <div data-testid={testId} aria-live="polite" className="rounded-xl p-3 mb-4 border bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-center break-words">
            <p role="alert" className="text-sm font-bold">{t(PAY_WORDS.unanswered)}</p>
            {phase === 'checking' ? (
                <p data-testid={`${testId}-checking`} className="mt-2 min-h-[44px] flex items-center justify-center gap-2 text-sm">
                    <span aria-hidden="true" className="w-4 h-4 shrink-0 rounded-full border-2 border-red-300 border-t-red-700 dark:border-red-800 dark:border-t-red-300 animate-spin" />
                    <span>{t(HOLD_WORDS.checking)}</span>
                </p>
            ) : (
                <button
                    type="button"
                    data-testid={`${testId}-check-again`}
                    onClick={onCheckAgain}
                    className="mt-2 min-h-[44px] px-3 bg-transparent border-none cursor-pointer text-[15px] font-extrabold underline text-red-700 dark:text-red-300"
                >
                    {t(HOLD_WORDS.checkAgain)}
                </button>
            )}
        </div>
    );
}
