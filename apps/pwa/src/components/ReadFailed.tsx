import { t } from '@beanpool/core';

/**
 * A read that failed, said as one (B4 of the 23 Dec sweep): never an empty list, a "Loading..." that never ends or a pool
 * of 0. The screen keeps what it already had under it; "Try again" asks again. The phone's twin is
 * apps/native/components/ReadFailed.tsx, with the same words. `asking`: the question is out, and the button says so.
 */
export function ReadFailed({ onRetry, message, testId = 'read-failed', asking = false }: { onRetry: () => void; message?: string; testId?: string; asking?: boolean }) {
    return (
        <div role="alert" data-testid={testId} className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-700 dark:text-red-300">
            <p className="m-0 mb-2 break-words">{message ?? t("Couldn't reach your community. Check your connection and try again.")}</p>
            <button type="button" onClick={onRetry} aria-disabled={asking || undefined} className="min-h-[44px] px-3 rounded-lg border border-red-300 dark:border-red-700 font-bold">
                {asking ? t('Checking…') : t('Try again')}
            </button>
        </div>
    );
}
