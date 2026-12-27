/**
 * The Wallet tells the truth, on the phone and the web: one rule for both (bug sweep 23 Dec 2026, bundle B2: S11, S5 = P33).
 *
 * - **An action's line comes from that action's own answer.** Once the node has taken a send, the member reads
 *   "✓ Sent {amount} to {name}" ({@link sentLine}; the amount carries "Bean" or "Beans"). A read made after it (the balance, the list) that fails is a read
 *   that failed: it never stands in for the send, so the member is never led to send again.
 * - **A read that failed is never an empty list.** The transactions list is `null` until it has been read. A failed read keeps
 *   the last list there was and says it couldn't load, with Try again; "No transactions yet" is said only by a read that
 *   answered with none ({@link walletListView}).
 * - **A failed balance read leaves the last figure, and says so.** With a figure on screen (read before a send, say), a
 *   re-read that fails keeps that figure as the last one read and says it couldn't be updated, beside it, with Try again
 *   ({@link walletBalanceView}).
 * - **No balance read is never 0 Beans** (owed web walk, 25 Dec 2026: offline the Ledger read "+0B" for members holding
 *   Beans). With none read, the big figure is a dash ({@link walletFigure}), and Send names no reason it cannot know: never
 *   "needs 1 completed trade" for a member whose standing simply wasn't read ({@link walletSendGate}).
 * - **A row says what moved on this member's own account** ({@link walletRowAmount}): Beans received arrive less the fee
 *   that went to the Commons, so a "+1 trust payout" that brought 0.99 reads +0.99, the list adds up to the balance, and
 *   it agrees with Home's month line, which nets the fee too.
 *
 * Pure: no figure is worked out here; the amount is what the member sent, in whole hundredths of a Bean.
 */
import { formatHundredths, type Hundredths } from './hundredths.js';
import { beansAmount } from './money-words.js';
import { PROTOCOL_CONSTANTS } from './protocol.js';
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
    /** Under a received row whose fee went to the Commons, in small words: "0.01 fee to the Commons". */
    rowFee: word('{fee} fee to the Commons'),
} as const;

/** The big figure when no balance has been read: a dash, never 0. */
export const WALLET_NO_FIGURE = '—';

/**
 * The Wallet's big figure from the balance last read, in whole hundredths: "+9.85", "0", "−1" (core's true minus); a dash
 * ({@link WALLET_NO_FIGURE}) when none has been read, whether it is still being read or its read failed.
 */
export function walletFigure(balance_c: Hundredths | null | undefined): string {
    if (typeof balance_c !== 'number' || !Number.isFinite(balance_c)) return WALLET_NO_FIGURE;
    return `${balance_c > 0 ? '+' : ''}${formatHundredths(balance_c)}`;
}

/**
 * A figure the Ledger draws from the member's standing (the balance answer), in whole hundredths: written as the node's
 * figure, or the dash ({@link WALLET_NO_FIGURE}) when no standing has been read, never 0 (re-walk of 26 Dec 2026, Also seen
 * 1: offline at open the trust card read "credit line 0 Beans · 200 more trust to 🏠 Resident" and the Wallet tiles "Credit
 * line 0" and "Commons Pool 0" beside the new dash, for a member holding a credit line of 3.83). Each app passes null for
 * every figure, and claims no level, while its member's standing is unread.
 */
export function standingFigure(c: Hundredths | null | undefined): string {
    return typeof c === 'number' && Number.isFinite(c) ? formatHundredths(c) : WALLET_NO_FIGURE;
}

/** The credit line from the node's floor, as a figure (500, never −500); null when no floor has been read, never 0. */
export function creditLineOf(floor_c: unknown): Hundredths | null {
    if (typeof floor_c !== 'number' || !Number.isFinite(floor_c)) return null;
    return Math.max(0, PROTOCOL_CONSTANTS.CREDIT_BASE_FLOOR - floor_c);
}

/**
 * Whether Send can go, from the member's standing last read (`null` when none has been read):
 * - `open`: Beans held above 0 and at least one completed trade (earned credit above 0);
 * - `needsTrade`: no completed trade yet; `needsBalance`: a trade done, nothing held to send;
 * - `unread`: no standing read, so no reason is known: Send waits, and says nothing about trades or balances.
 */
export type WalletSendGate = 'open' | 'needsTrade' | 'needsBalance' | 'unread';

export function walletSendGate(standing: { balance_c?: unknown; earnedCredit_c?: unknown } | null | undefined): WalletSendGate {
    if (!standing || typeof standing.balance_c !== 'number' || !Number.isFinite(standing.balance_c)) return 'unread';
    const earned = typeof standing.earnedCredit_c === 'number' && Number.isFinite(standing.earnedCredit_c) ? standing.earnedCredit_c : 0;
    if (earned <= 0) return 'needsTrade';
    return standing.balance_c > 0 ? 'open' : 'needsBalance';
}

/**
 * What the Wallet's small Send pill says, on the phone and the web, from Send's gate and whether part of the credit line can
 * be given now: Send when Beans can go; the credit line when part of it can, before anything an unread standing says,
 * because the pill's press then opens the Credit line form (review of #3467: it read "Send Beans" and opened the credit
 * line); Send with no reason when the standing wasn't read; else the reason Send waits.
 */
export type WalletSendPill = 'send' | 'gift' | 'needsTrade' | 'needsBalance';

export function walletSendPill(gate: WalletSendGate, giftOpen: boolean): WalletSendPill {
    if (gate === 'open') return 'send';
    if (giftOpen) return 'gift';
    return gate === 'unread' ? 'send' : gate;
}

/**
 * What a Wallet row moved on this member's own account, from the node's line (`amount_c` left the payer; `amount_c − fee_c`
 * reached the payee, the fee to the Commons): sent, the whole amount; received, the amount less its fee, with the fee to
 * say in small words ({@link walletRowFeeLine}). A fee that isn't a whole number of hundredths above 0 is none.
 */
export function walletRowAmount(incoming: boolean, amount_c: Hundredths, fee_c?: unknown): { amount_c: Hundredths; fee_c: Hundredths } {
    if (!incoming) return { amount_c, fee_c: 0 };
    const fee = typeof fee_c === 'number' && Number.isInteger(fee_c) && fee_c > 0 ? Math.min(fee_c, amount_c) : 0;
    return { amount_c: amount_c - fee, fee_c: fee };
}

/** The small line under a received row whose fee went to the Commons: "0.01 fee to the Commons"; none without a fee. */
export function walletRowFeeLine(fee_c: Hundredths): string | null {
    return fee_c > 0 ? t(WALLET_TRUTH_WORDS.rowFee, { fee: formatHundredths(fee_c) }) : null;
}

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

/** The line once the node has taken a send: "✓ Sent 20 Beans to Rob", "✓ Sent 1 Bean to Rob" (the name left out when the app holds none). */
export function sentLine(amount_c: Hundredths, name?: string | null): string {
    const amount = beansAmount(amount_c);
    const who = name?.trim();
    return who ? t('✓ Sent {amount} to {name}', { amount, name: who }) : t('✓ Sent {amount}', { amount });
}
