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
import { noteRowsSeen, rowsSeenNow, type HoldPhase, type HoldRead, type HoldSettle } from '@beanpool/core';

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
     * The ids of every row the app has been handed (noteSeen, on any screen), taken at a press. Each was there before that
     * press, so none of them is its payment: a Send held and then found isn't in the phone's copy until the Wallet reads
     * again, and a pledge's row (its answer's txId) isn't until then either, so without this a second payment of the same
     * amount, held after a lost answer, would read the first as itself. Kept for the app (core rowsSeenNow), not for the
     * screen: a project opened again after its first pledge still knows that pledge's row (review of #3476,
     * treasury-detail.tsx:649).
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
        job.current = { read, settle };
        void run();
    }, [run]);

    const checkAgain = useCallback(() => { void run(); }, [run]);
    const seenNow = useCallback(() => rowsSeenNow(), []);
    const noteSeen = useCallback((rows: readonly unknown[] | null | undefined) => { noteRowsSeen(rows); }, []);

    return { held: phase !== null, phase, hold, checkAgain, seenNow, noteSeen };
}
