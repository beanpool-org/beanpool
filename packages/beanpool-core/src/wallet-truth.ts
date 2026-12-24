/**
 * The Wallet tells the truth, on the phone and the web: one rule for both (bug sweep 23 Dec 2026, bundle B2: S11, S5 = P33).
 *
 * - **An action's line comes from that action's own answer.** Once the node has taken a send, the member reads
 *   "✓ Sent {amount} Beans to {name}" ({@link sentLine}). A read made after it (the balance, the list) that fails is a read
 *   that failed: it never stands in for the send, so the member is never led to send again.
 * - **A read that failed is never an empty list.** The transactions list is `null` until it has been read. A failed read keeps
 *   the last list there was and says it couldn't load, with Try again; "No transactions yet" is said only by a read that
 *   answered with none ({@link walletListView}).
 * - **A failed balance read leaves the last figure, and says so.** With a figure on screen (read before a send, say), a
 *   re-read that fails keeps that figure as the last one read and says it couldn't be updated, beside it, with Try again
 *   ({@link walletBalanceView}).
 *
 * Pure: no figure is worked out here; the amount is what the member sent, in whole hundredths of a Bean.
 */
import { formatHundredths, type Hundredths } from './hundredths.js';
import { t, word } from './words.js';

/** The words with no figure in them. Shown through t(). */
export const WALLET_TRUTH_WORDS = {
    /** A transactions read that failed: above the last list there was, or alone when there was none. */
    txnsFailed: word("Couldn't load your transactions."),
    /**
     * A balance read that failed while a balance is on screen (after a send, a gift, or any later read): beside that figure,
     * which is then the last one read, never presented as current (review of #3456). With none held yet the credit card says
     * the balance couldn't be read instead.
     */
    balanceStale: word("Couldn't update your balance."),
    /** Their button. */
    tryAgain: word('Try again'),
    /** The list before its first read has answered. */
    txnsWaiting: word('Loading…'),
} as const;

/** What the Wallet's transactions list draws (each app keeps its own empty sentence). */
export interface WalletListView {
    /** The rows: the last read's, kept when a later read failed. */
    rows: boolean;
    /** "Couldn't load your transactions." with Try again. */
    failed: boolean;
    /** The app's "No transactions yet": only from a read that answered with none, and never beside `failed`. */
    empty: boolean;
    /** Nothing read yet and nothing failed: a quiet wait, never a claim. */
    waiting: boolean;
}

/**
 * The list's view from what is held: `rows` is the last list a read answered (`null` before any has), `failed` whether the
 * latest read failed.
 */
export function walletListView(rows: readonly unknown[] | null, failed: boolean): WalletListView {
    const has = rows !== null && rows.length > 0;
    return {
        rows: has,
        failed,
        empty: rows !== null && rows.length === 0 && !failed,
        waiting: rows === null && !failed,
    };
}

/**
 * What the balance shows, from whether one is held (the last read that answered) and whether the latest read failed:
 * - `reading`: none held, none failed: the credit card's shape, no figure claimed;
 * - `unread`: none held and the read failed: the credit card says the balance couldn't be read, with Try again;
 * - `current`: the figure, as the latest read answered it;
 * - `stale`: the figure the last read answered, and a later one failed: {@link WALLET_TRUTH_WORDS}.balanceStale beside it,
 *   with Try again (review of #3456: after a send, a failed re-read left the pre-send figure with nothing saying so).
 */
export type WalletBalanceView = 'reading' | 'unread' | 'current' | 'stale';

export function walletBalanceView(held: boolean, failed: boolean): WalletBalanceView {
    if (!held) return failed ? 'unread' : 'reading';
    return failed ? 'stale' : 'current';
}

/** The line once the node has taken a send: "✓ Sent 20 Beans to Rob" (the name left out when the app holds none). */
export function sentLine(amount_c: Hundredths, name?: string | null): string {
    const amount = formatHundredths(amount_c);
    const who = name?.trim();
    return who ? t('✓ Sent {amount} Beans to {name}', { amount, name: who }) : t('✓ Sent {amount} Beans', { amount });
}
