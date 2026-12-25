/**
 * A payment whose answer was lost holds its form until the node has been read again, as on the phone
 * (apps/native/utils/payment-hold.ts; #3476): the Wallet's Send and Credit line gift, a pledge, a sweep to the Commons.
 * These carry no payment id, so a second press is a second payment. After a lost answer (lib/lost-answer.ts
 * writeAnswerLost) the form keeps what was typed and the button that pays stays off while the node is read: there, the form
 * says it went, as its own answer would have; not there after a read the node answered, the button comes back on with
 * core's HOLD_WORDS.notThere; no answer, it stays off with Check again (components/PaymentHeld.tsx). Each form's read is
 * core's (packages/beanpool-core/src/payment-hold.ts), the phone's own. The screens: pages/LedgerPage.tsx,
 * pages/TreasuryDetailPage.tsx.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { noteRowsSeen, rowsSeenNow, type HoldPhase, type HoldRead, type HoldSettle } from '@beanpool/core';

export interface PaymentHold {
    /** A payment is held: the button that pays is off, whatever else the form shows. */
    held: boolean;
    phase: HoldPhase;
    /** After a lost answer: hold the form and read the node now. `read` answers what that read says (a throw is no answer). */
    hold: (read: () => Promise<HoldRead>, settle: HoldSettle) => void;
    /** Read the node again for the payment held (the form's Check again). Nothing while a read is out, or nothing is held. */
    checkAgain: () => void;
    /**
     * The ids of every row the app has been handed (noteSeen, on any page), taken at a press: none of them is its payment.
     * Kept for the app (core rowsSeenNow), not the page: a page opened again still knows the rows it was handed.
     */
    seenNow: () => Set<string>;
    /** Keep the ids of rows the node handed back: a held payment's read, the Wallet's list, or a payment's own answer ([{ id }]). */
    noteSeen: (rows: readonly unknown[] | null | undefined) => void;
}

/**
 * The hold one form keeps. It lives as long as the page does: closing the form leaves it (the typed person and amount stay,
 * and so does the off button), and only a read of the node lets it go.
 */
export function usePaymentHold(): PaymentHold {
    const [phase, setPhase] = useState<HoldPhase>(null);
    const job = useRef<{ read: () => Promise<HoldRead>; settle: HoldSettle } | null>(null);
    // The hold whose read is out now: never two reads for one hold at once.
    const reading = useRef<object | null>(null);
    // Set again on each mount: StrictMode mounts, unmounts and mounts again in development.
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
