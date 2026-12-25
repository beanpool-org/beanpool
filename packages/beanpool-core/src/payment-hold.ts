/**
 * A payment whose answer was lost holds its form until the node has been read again: the same rule on both apps (walk of
 * 26 Dec 2026, "Also seen" 2: after "…may have gone through", the Send form kept Ollie and "1" filled in and "Give credit
 * line" stayed live, one tap from a second gift). The phone's hook is apps/native/utils/payment-hold.ts, the web's
 * apps/pwa/src/lib/payment-hold.ts; each form's read of the node is here, as a pure function over what the node answered,
 * so one table test holds them all for both apps (payment-hold.test.ts).
 *
 * These writes carry no payment id (the Wallet's Send and Credit line gift, a pledge, a sweep to the Commons), so a second
 * press is a second payment. After a lost answer (PAY_UNANSWERED) the form keeps what was typed and the button that pays
 * stays off while the node is read:
 *  - the payment is there (`went`): the form says it went, as its own answer would have, and closes or clears;
 *  - a read the node answered doesn't hold it (`notThere`): the button comes back on, with words that say so;
 *  - no answer (`unread`): the button stays off, the lost-answer line stays, and Check again reads it again.
 * A payment with an id of its own (Pay the Commons, a bill, a kept sale) is not held: sending the same id again is never a
 * second payment, and those screens already say so.
 */
import { isHundredths } from './hundredths.js';
import { word } from './words.js';

/** What a read of the node says about a held payment. */
export type HoldRead = 'went' | 'notThere' | 'unread';

/** Where a held form is: the node being read, or a read that got no answer (Check again). null: nothing held. */
export type HoldPhase = 'checking' | 'unread' | null;

/** The words a held form adds under the lost-answer line, and the line once a read shows the payment never landed. */
export const HOLD_WORDS = {
    checking: word('Checking your Ledger…'),
    checkAgain: word('Check again'),
    notThere: word('Your Ledger doesn’t show this payment, so it didn’t go through. You can pay again now.'),
    // A press reads the member's Ledger before it pays when the form doesn't know their rows yet (FormRows): no answer, and
    // nothing was sent.
    notRead: word('Your community’s server didn’t answer, so nothing was sent. Try again when you have signal.'),
} as const;

/**
 * How far before the press a row may be stamped and still be this payment: the node stamps it by its own clock, which may
 * be behind the device's. A row the form already held at the press is never this payment, whatever its stamp.
 */
export const HOLD_CLOCK_SLACK_MS = 10 * 60_000;

/** A Send or a pledge, as it was pressed: a row from `from` to one of `to`, of `amount_c`, that the form didn't hold. */
export interface HeldTransfer {
    from: string;
    /** The keys its row may name as the other side: the recipient; for a pledge, the project and its escrow. */
    to: readonly string[];
    /** Whole hundredths of a Bean, as the node stores the row's amount. */
    amount_c: number;
    /** Date.now() at the press. */
    pressedAt: number;
    /** The ids of the rows the form held at the press (FormRows; on the phone, its copy's too): none is this payment. */
    seen: ReadonlySet<string>;
}

/** A row of the member's transactions as the node sends them (GET /api/ledger/transactions), names old and new. */
export interface NodeTransactionLike {
    id?: unknown;
    from_pubkey?: unknown;
    from?: unknown;
    to_pubkey?: unknown;
    to?: unknown;
    amount_c?: unknown;
    timestamp?: unknown;
}

/** The node's stamp in ms, or null when there is none to read. */
function stampMs(at: unknown): number | null {
    if (typeof at !== 'string') return null;
    const ms = Date.parse(at);
    return Number.isNaN(ms) ? null : ms;
}

/**
 * A Send or a pledge: whether the node's latest transactions (null: no answer) hold it. A row counts when it is from the
 * sender, to one of the keys it may name, of the amount pressed, not among the rows the form held at the press, and not
 * stamped before the press by more than the clock's slack (a row with no stamp counts: never a payment missed for a field).
 */
export function transferInRows(held: HeldTransfer, rows: readonly unknown[] | null): HoldRead {
    if (!Array.isArray(rows)) return 'unread';
    const found = rows.some((row) => {
        if (!row || typeof row !== 'object') return false;
        const r = row as NodeTransactionLike;
        const from = r.from_pubkey ?? r.from;
        const to = r.to_pubkey ?? r.to;
        if (from !== held.from || typeof to !== 'string' || !held.to.includes(to) || r.amount_c !== held.amount_c) return false;
        if (typeof r.id === 'string' && held.seen.has(r.id)) return false;
        const at = stampMs(r.timestamp);
        return at === null || at >= held.pressedAt - HOLD_CLOCK_SLACK_MS;
    });
    return found ? 'went' : 'notThere';
}

/**
 * A credit-line gift: the giver's room (the credit line someone gave them, which every gift is taken from: the node's
 * engine/credit-gift.ts) fell by at least the gift since the press. `after`: the node's offer read now (null: no answer).
 * A gift someone else made them in those seconds would hide the fall; the node records no gift row a member can read.
 */
export function giftInOffer(roomBefore: number, amount_c: number, after: { room: number } | null): HoldRead {
    if (!after || typeof after.room !== 'number') return 'unread';
    return after.room <= roomBefore - amount_c ? 'went' : 'notThere';
}

/**
 * The gift offer once a gift has answered: the node's own `room` and `canGive` from that answer (engine/credit-gift.ts
 * answers both), so the next gift's room before is the node's figure, not the read from before this gift (review of
 * #3476, ledger.tsx:653: gift 1 answered, then gift 2 held, lost and not gone, read gift 1's fall as its own and said
 * "✓ Given!"). An answer whose figures aren't whole hundredths is never taken as one: the offer then gives nothing
 * (`canGive` 0) until the node is read again, so no gift is pressed against a room from before this one.
 */
export function offerAfterGift<O extends { room: number; canGive: number }>(offer: O | null, answer: unknown): O | null {
    if (!offer) return offer;
    const a = (answer && typeof answer === 'object' ? answer : {}) as { room?: unknown; canGive?: unknown };
    if (isHundredths(a.room) && isHundredths(a.canGive)) return { ...offer, room: a.room, canGive: a.canGive };
    return { ...offer, canGive: 0 };
}

/** The ids of the rows a read handed back (a row with no id of its own names nothing). */
export function rowIds(rows: readonly unknown[] | null | undefined): string[] {
    if (!Array.isArray(rows)) return [];
    const ids: string[] = [];
    for (const row of rows) {
        const id = row && typeof row === 'object' ? (row as { id?: unknown }).id : undefined;
        if (typeof id === 'string' && id) ids.push(id);
    }
    return ids;
}

/** A row of an enterprise's ledger as the node sends it (GET /api/enterprise/:key/ledger), only what a sweep's read uses. */
export interface EnterpriseEntryLike {
    id?: unknown;
    direction?: unknown;
    amount_c?: unknown;
    counterparty?: unknown;
    timestamp?: unknown;
}

/** The account a sweep pays into (the node's moveToCommons writes its row to it). */
export const COMMONS_ACCOUNT = 'COMMONS_POOL';

/**
 * A sweep to the Commons: whether the enterprise's ledger (null: no answer) holds a spend of the amount to the Commons,
 * stamped no earlier than the press less the clock's slack, and not among the entries the form had already read before
 * the press (`seen`). (The ledger names who signed a row by their name, not their key, so the signer is not matched:
 * another keeper's sweep of the same amount in those minutes reads as this one, and so does an earlier sweep whose answer
 * came, since that answer names no entry. That errs towards "swept", which sends nothing; the other way would let a
 * second sweep go.)
 */
export function sweepInLedger(held: { amount_c: number; pressedAt: number; seen?: ReadonlySet<string> }, entries: readonly EnterpriseEntryLike[] | null): HoldRead {
    if (!Array.isArray(entries)) return 'unread';
    const found = entries.some((e) => {
        if (!e || typeof e !== 'object') return false;
        if (e.direction !== 'spend' || e.amount_c !== held.amount_c || e.counterparty !== COMMONS_ACCOUNT) return false;
        if (typeof e.id === 'string' && held.seen?.has(e.id)) return false;
        const at = stampMs(e.timestamp);
        return at === null || at >= held.pressedAt - HOLD_CLOCK_SLACK_MS;
    });
    return found ? 'went' : 'notThere';
}

/** What a held form does when its read ends: it went (say so, clear, close), or it isn't there (the button back on). */
export interface HoldSettle {
    went: () => void;
    notThere: () => void;
}

/**
 * The member's own rows as one form knows them (a Send, a pledge; a sweep keeps its enterprise's entries here too): the ids
 * of the rows it has been handed since it opened, and whether those hold every row of the member's that landed before now.
 * Kept by the form, not the app: on the web every load, new tab or restart starts afresh, and so does the phone after a
 * restart, so ids kept for the app said nothing of a pledge made before (review of #3477, TreasuryDetailPage.tsx:598: a
 * lost second pledge read the first pledge's row as itself after a reload and said "Successfully pledged").
 *
 * The rows are known once a read of the member's own latest rows (GET /api/ledger/transactions, the hold's read) has
 * answered that began after the form's last lost answer: every row that landed before that read is in it, and every one
 * after is a payment's own answer, which the form keeps (`answered`), or another lost answer, which makes them unknown
 * again (`lost`). A read that began before a lost answer may not hold its row, so it never makes them known. Until they are
 * known a press reads them first (`known`), so no row from before the press is ever taken for its payment. (Another
 * device's payment in the seconds between that read and the press is not seen: the hold's own words still say to check.)
 */
export interface FormRows {
    /** The ids the form has been handed so far, taken at a press: a copy, so rows noted after the press never count for it. */
    seenNow(): Set<string>;
    /** Keep the ids of rows the node handed back (rowIds): a sweep's read of its enterprise's ledger. */
    noteSeen(rows: readonly unknown[] | null | undefined): void;
    /** A payment's own answer, its row ({ id }): kept. An answer that names no row leaves the rows unknown until a read. */
    answered(row: unknown): void;
    /** A read of the member's own latest rows begins: hand its answer (null: none came) to the function this returns. */
    reading(): (rows: readonly unknown[] | null | undefined) => void;
    /** A payment's answer was lost: a row of the member's may have landed that nothing handed back. */
    lost(): void;
    /** Whether the ids kept hold every row of the member's that landed before now (see FormRows). */
    known(): boolean;
}

/** A form's FormRows, as it opens: nothing seen, nothing known. */
export function formRows(): FormRows {
    const seen = new Set<string>();
    const keep = (rows: readonly unknown[] | null | undefined) => { for (const id of rowIds(rows)) seen.add(id); };
    // Lost answers so far, and how many there had been when the latest read that makes the rows known began (-1: none yet).
    let lostCount = 0;
    let knownAt = -1;
    return {
        seenNow: () => new Set(seen),
        noteSeen: keep,
        answered: (row) => {
            const ids = rowIds([row]);
            if (ids.length) keep([row]);
            else lostCount += 1;
        },
        reading: () => {
            const since = lostCount;
            return (rows) => {
                if (!Array.isArray(rows)) return;
                keep(rows);
                if (since === lostCount) knownAt = since;
            };
        },
        lost: () => { lostCount += 1; },
        known: () => knownAt === lostCount,
    };
}
