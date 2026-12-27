import { tn } from './fresh-proof';

/**
 * "Blocked by 3 members", on a member's row and on a report (server engine/blocked-by-count.ts): how many, never who. Null for
 * none, and for no number at all, which is what the person signed in gets about themself: the two look the same.
 */
export function blockedByLine(count: unknown): string | null {
    return Number.isSafeInteger(count) && (count as number) > 0
        ? tn(count as number, 'Blocked by {n} member', 'Blocked by {n} members')
        : null;
}
