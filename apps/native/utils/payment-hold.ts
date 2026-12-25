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
 * Each form's read is core's (packages/beanpool-core/src/payment-hold.ts), the same for the web's hold
 * (apps/pwa/src/lib/payment-hold.ts), as a pure function over what the node answered, so one table test holds them all
 * (utils/__tests__/payment-hold.test.ts). The screens: app/(tabs)/ledger.tsx, app/treasury-detail.tsx,
 * app/treasury-manage.tsx. A payment with an id of its own (Pay the Commons, a bill, a kept sale) is not held: sending the
 * same id again is never a second payment, and those screens already say so.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { formRows, type HoldPhase, type HoldRead, type HoldSettle } from '@beanpool/core';

export {
    COMMONS_ACCOUNT, HOLD_CLOCK_SLACK_MS, HOLD_WORDS, giftInOffer, offerAfterGift, rowIds, sweepInLedger, transferInRows,
    type EnterpriseEntryLike, type HeldTransfer, type HoldPhase, type HoldRead, type HoldSettle, type NodeTransactionLike,
} from '@beanpool/core';

export interface PaymentHold {
    /** A payment is held: the button that pays is off, whatever else the form shows. */
    held: boolean;
    phase: HoldPhase;
    /** After a lost answer: hold the form and read the node now. `read` answers what that read says (a throw is no answer). */
    hold: (read: () => Promise<HoldRead>, settle: HoldSettle) => void;
    /** Read the node again for the payment held (the form's Check again). Nothing while a read is out, or nothing is held. */
    checkAgain: () => void;
    /**
     * The ids of the rows this form has been handed since it opened (core FormRows), taken at a press: none of them is its
     * payment. Kept by the form, not the app, and read on its opening (readOwnRows): on a screen opened again, after a
     * reload or a restart, the member's own rows are read afresh, so an earlier payment of the same amount is never taken
     * for a later one held after a lost answer (review of #3477, the web's TreasuryDetailPage.tsx:598).
     */
    seenNow: () => Set<string>;
    /** Keep the ids of rows the node handed back: a sweep's read of its enterprise's ledger. */
    noteSeen: (rows: readonly unknown[] | null | undefined) => void;
    /** A payment's own answer, its row ({ id }): kept. One that names no row leaves the rows unknown until a read. */
    answered: (row: unknown) => void;
    /**
     * Read the member's own latest rows (`read`: null or a throw is no answer) and keep them; answers the rows, or null.
     * The form's opening read, a press's read when the rows aren't known, and a held Send's or pledge's read all go here.
     */
    readOwnRows: (read: () => Promise<readonly unknown[] | null>) => Promise<readonly unknown[] | null>;
    /** A read of the member's own rows that runs elsewhere begins (the Wallet's list: db.ts getTransactions' node answer): hand it its answer. */
    ownRowsReading: () => (rows: readonly unknown[] | null | undefined) => void;
    /**
     * Whether the rows kept hold every row of the member's that landed before now: a read of them answered since the form
     * opened and since its last lost answer. Until then a press reads them first (readOwnRows) and pays only once it answers.
     */
    rowsKnown: () => boolean;
}

/**
 * The hold one form keeps. It lives as long as the screen does: closing the form leaves it (the typed person and amount
 * stay, and so does the off button), and only a read of the node lets it go.
 */
export function usePaymentHold(): PaymentHold {
    const [phase, setPhase] = useState<HoldPhase>(null);
    const job = useRef<{ read: () => Promise<HoldRead>; settle: HoldSettle } | null>(null);
    // The member's rows as this form knows them (core FormRows): as long as the form, as the hold.
    const rows = useRef(formRows()).current;
    // The hold whose read is out now: never two reads for one hold at once.
    const reading = useRef<object | null>(null);
    const mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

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
        // A lost answer: a row may have landed that nothing handed back, so the rows are unknown until a read answers.
        rows.lost();
        job.current = { read, settle };
        void run();
    }, [run, rows]);

    const checkAgain = useCallback(() => { void run(); }, [run]);
    const readOwnRows = useCallback(async (read: () => Promise<readonly unknown[] | null>) => {
        const done = rows.reading();
        let got: readonly unknown[] | null = null;
        try {
            const answer = await read();
            if (Array.isArray(answer)) got = answer;
        } catch {
            // A throw is no answer.
        }
        done(got);
        return got;
    }, [rows]);

    return {
        held: phase !== null, phase, hold, checkAgain,
        seenNow: rows.seenNow, noteSeen: rows.noteSeen, answered: rows.answered, readOwnRows, ownRowsReading: rows.reading, rowsKnown: rows.known,
    };
}
