/**
 * A payment whose answer was lost holds its form until the node has been read again (walk of 26 Dec 2026, "Also seen" 2:
 * after "…may have gone through", the Send form kept Ollie and "1" filled in and "Give credit line" stayed live, one tap
 * from a second gift).
 *
 * These writes carry no payment id (components/signed-request-lines.ts paymentFailedWords: the Wallet's Send and Credit
 * line gift, a pledge, a sweep to the Commons), so a second press is a second payment. After a lost answer (core
 * PAY_UNANSWERED) the form keeps what was typed and the button that pays stays off while the node is read:
 *  - the payment is there (`went`): the form says it went, as its own answer would have, and closes or clears;
 *  - a read the node answered doesn't hold it (`notThere`): the button comes back on, with words that say so;
 *  - no answer (`unread`): the button stays off, the lost-answer line stays, and Check again reads it again.
 * Each form's read is here, as a pure function over what the node answered, so one table test holds them all
 * (utils/__tests__/payment-hold.test.ts). The screens: app/(tabs)/ledger.tsx, app/treasury-detail.tsx,
 * app/treasury-manage.tsx. A payment with an id of its own (Pay the Commons, a bill, a kept sale) is not held: sending the
 * same id again is never a second payment, and those screens already say so.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { isHundredths, word } from '@beanpool/core';

/** What a read of the node says about a held payment. */
export type HoldRead = 'went' | 'notThere' | 'unread';

/** Where a held form is: the node being read, or a read that got no answer (Check again). null: nothing held. */
export type HoldPhase = 'checking' | 'unread' | null;

/** The words a held form adds under the lost-answer line, and the line once a read shows the payment never landed. */
export const HOLD_WORDS = {
    checking: word('Checking your Ledger…'),
    checkAgain: word('Check again'),
    notThere: word('Your Ledger doesn’t show this payment, so it didn’t go through. You can pay again now.'),
} as const;

/**
 * How far before the press a row may be stamped and still be this payment: the node stamps it by its own clock, which may
 * be behind the phone's. A row the phone's copy already held at the press is never this payment, whatever its stamp.
 */
export const HOLD_CLOCK_SLACK_MS = 10 * 60_000;

/** A Send or a pledge, as it was pressed: a row from `from` to one of `to`, of `amount_c`, that the copy didn't hold. */
export interface HeldTransfer {
    from: string;
    /** The keys its row may name as the other side: the recipient; for a pledge, the project and its escrow. */
    to: readonly string[];
    /** Whole hundredths of a Bean, as the node stores the row's amount. */
    amount_c: number;
    /** Date.now() at the press. */
    pressedAt: number;
    /** The ids of the sender's rows in this phone's copy at the press: none of them is this payment. */
    seen: ReadonlySet<string>;
}

/** A row of the member's transactions as the node sends them (utils/db.ts readNodeTransactions), names old and new. */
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
 * sender, to one of the keys it may name, of the amount pressed, not among the rows the copy held at the press, and not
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

/** A row of an enterprise's ledger as the node sends it (utils/db.ts EnterpriseLedgerEntry), only what a sweep's read uses. */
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
 * stamped no earlier than the press less the clock's slack, and not among the entries this screen had already read before
 * the press (`seen`). (The ledger names who signed a row by their name, not their key, so the signer is not matched:
 * another keeper's sweep of the same amount in those minutes reads as this one, and so does an earlier sweep of this
 * screen's whose answer came, since that answer names no entry. That errs towards "swept", which sends nothing; the other
 * way would let a second sweep go.)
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

export interface PaymentHold {
    /** A payment is held: the button that pays is off, whatever else the form shows. */
    held: boolean;
    phase: HoldPhase;
    /** After a lost answer: hold the form and read the node now. `read` answers what that read says (a throw is no answer). */
    hold: (read: () => Promise<HoldRead>, settle: HoldSettle) => void;
    /** Read the node again for the payment held (the form's Check again). Nothing while a read is out, or nothing is held. */
    checkAgain: () => void;
    /**
     * The ids of every row this screen has been handed (noteSeen), taken at a press. Each was there before that press, so
     * none of them is its payment: a Send held and then found isn't in the phone's copy until the Wallet reads again, and a
     * pledge's row (its answer's txId) never is, so without this a second payment of the same amount, held after a lost
     * answer, would read the first as itself.
     */
    seenNow: () => Set<string>;
    /** Keep the ids of rows the node handed back: a held payment's read, or a payment's own answer ([{ id }]). */
    noteSeen: (rows: readonly unknown[] | null | undefined) => void;
}

/**
 * The hold one form keeps. It lives as long as the screen does: closing the form leaves it (the typed person and amount
 * stay, and so does the off button), and only a read of the node lets it go.
 */
export function usePaymentHold(): PaymentHold {
    const [phase, setPhase] = useState<HoldPhase>(null);
    const job = useRef<{ read: () => Promise<HoldRead>; settle: HoldSettle } | null>(null);
    // The hold whose read is out now: never two reads for one hold at once.
    const reading = useRef<object | null>(null);
    // The rows this screen has been handed (seenNow, noteSeen): as long as the screen, as the hold.
    const seen = useRef(new Set<string>());
    const mounted = useRef(true);
    useEffect(() => () => { mounted.current = false; }, []);

    const run = useCallback(async () => {
        const held = job.current;
        if (!held || reading.current === held) return;
        reading.current = held;
        setPhase('checking');
        let said: HoldRead;
        try {
            said = await held.read();
        } catch {
            said = 'unread';
        }
        if (reading.current === held) reading.current = null;
        if (!mounted.current || job.current !== held) return;
        if (said === 'unread') { setPhase('unread'); return; }
        job.current = null;
        setPhase(null);
        if (said === 'went') held.settle.went();
        else held.settle.notThere();
    }, []);

    const hold = useCallback((read: () => Promise<HoldRead>, settle: HoldSettle) => {
        job.current = { read, settle };
        void run();
    }, [run]);

    const checkAgain = useCallback(() => { void run(); }, [run]);
    const seenNow = useCallback(() => new Set(seen.current), []);
    const noteSeen = useCallback((rows: readonly unknown[] | null | undefined) => {
        for (const id of rowIds(rows)) seen.current.add(id);
    }, []);

    return { held: phase !== null, phase, hold, checkAgain, seenNow, noteSeen };
}
