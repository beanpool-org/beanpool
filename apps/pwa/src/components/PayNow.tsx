/**
 * "Pay now" on an Offer priced for each one (scratch/fable-design/DESIGN-stall-consignment-fable.md §5.2 row a, §6 slice 6): a
 * member with the goods in hand takes the Offer up and pays its seller at once (the node's door, POST
 * /api/marketplace/posts/pay-now, holds and releases in one request). Drawn beside the member's own take-up, which stays as
 * it is; a tap opens the same count picker (components/PerItemTakeUp) with one sentence under it in place of "into trust …
 * when you release them": it pays the seller straight away, so use it only with the goods in hand. The phone's
 * components/PayNow.tsx is the same, and every rule, figure and sentence is @beanpool/core pay-now.ts.
 *
 * Confirm sends exactly the total the sheet showed (`expect_c`) with a retry id. The sale is kept in the app's book of
 * unanswered sales (core takeUpUnansweredBook, keyed by the member's own key) from the moment it goes until the node
 * answers: an answer that never came says the member may have paid already, and Confirm sends that same sale again, which
 * the node answers with the first sale, so it is never paid twice. For a day at most from the first sending (core
 * MONEY_RESEND_HOURS, inside the days the node remembers the id); after that it is never sent again and one line says it may
 * have gone through. The node's own refusal stays in the sheet in plain words. Neutral greys, the commit green and the
 * warning ink only, so dark mode comes with them.
 */
import { useReducer, useState } from 'react';
import {
    ITEM_BOX_START, PAY_NOW_WORDS, itemTakeUpBox, payNowAgedLine, payNowAnswerOf, payNowLostLine, payNowRefusalText, payNowSentence,
    takeUpConfirm, takeUpListingMoved, takeUpOutcomeOf, takeUpSettle, takeUpUnansweredBook, t,
    type ItemBoxState, type TakeUpAnswer, type TakeUpBody, type TakeUpRequest, type TakeUpUnansweredBook,
} from '@beanpool/core';
import { PerItemTakeUp } from './PerItemTakeUp';
import { giftSheetFor } from '../lib/gift-moment';

/** Every Pay now sent whose answer hasn't come back, for as long as the page runs: a closed sheet or listing keeps them. */
const UNANSWERED = takeUpUnansweredBook();

export interface PayNowProps {
    /** The listing as the page holds it (core perItemOf reads the web's post). */
    listing: unknown;
    postId: string;
    /** The member's own key: who pays, and the book's key for their sales. */
    me: string;
    sellerName: string;
    disabled?: boolean;
    /** The member's own take-up's checks before its box opens (a name and a photo; a member able to trade): false keeps it shut. */
    beforeOpen?: () => Promise<boolean>;
    /** lib/api.ts payNowMarketplacePost: the node's answer, or a thrown refusal (its `code`, `unitsLeft`, `message`). */
    send: (body: TakeUpBody) => Promise<unknown>;
    /** The listing moved on (a count, a price, gone, a deal already open) or an answer was lost: read it again. */
    onListingMoved?: () => void;
    /** The node answered (released, or held with where to find it). */
    onDone: (answer: TakeUpAnswer) => void;
    /** The book of unanswered sales; the page's own unless a test hands one in. */
    unanswered?: TakeUpUnansweredBook;
}

const BUTTON = 'w-full min-h-[48px] py-2.5 px-3 rounded-lg border border-nature-300 dark:border-nature-600 bg-white dark:bg-nature-900 text-nature-900 dark:text-white font-bold text-sm break-words hover:bg-nature-100 dark:hover:bg-nature-800 disabled:opacity-60 disabled:cursor-not-allowed';
const LINE = 'm-0 mb-3 text-[13px] leading-snug font-semibold break-words';

export function PayNow({ listing, postId, me, sellerName, disabled = false, beforeOpen, send, onListingMoved, onDone, unanswered = UNANSWERED }: PayNowProps) {
    const [open, setOpen] = useState(false);
    const [state, setState] = useState<ItemBoxState>(ITEM_BOX_START);
    const [refusal, setRefusal] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [request, setRequest] = useState<TakeUpRequest | null>(null);
    // The book is the page's, not this sheet's: drawn again when a Confirm finds it changed since the last draw.
    const [, redraw] = useReducer((n: number) => n + 1, 0);

    const close = () => { setOpen(false); setState(ITEM_BOX_START); setRefusal(null); setRequest(null); };
    if (!open) {
        return (
            <button type="button" data-testid="pay-now" className={BUTTON} disabled={disabled || busy}
                onClick={async () => {
                    if (beforeOpen && !(await beforeOpen())) return;
                    setState(ITEM_BOX_START); setRefusal(null); setRequest(null); setOpen(true);
                }}>
                {t(PAY_NOW_WORDS.button)}
            </button>
        );
    }

    // A Pay now sent here whose answer hasn't come back: Confirm sends it again exactly, and the count picker waits.
    const kept = unanswered.get(me, postId);
    // One past its day is never sent again and never in the way: the picker shows the listing, and a line says it may have gone.
    const aged = kept ? null : unanswered.aged(me, postId);
    const box = kept ? null : itemTakeUpBox(listing, state, sellerName);
    // The one sentence says where the Beans go; the member's own "into trust … when you release them" does not apply.
    const shown = box ? { ...box, trust: null } : null;
    const fresh = payNowSentence(box?.send, sellerName);
    const sentence = kept ? kept.sentence : fresh;
    const canSend = !busy && !disabled && (!!kept || (!!box?.send && !!fresh));
    const confirm = async () => {
        if (busy) return;
        const go = takeUpConfirm({ book: unanswered, request, enterprise: me, postId, send: box?.send, sentence: fresh });
        if (!go) { redraw(); return; }
        setRequest(go.request);
        setBusy(true);
        setRefusal(null);
        // Kept from the moment it goes: a listing closed and opened again before the answer finds it, and sends it again.
        unanswered.keep(go.sale);
        let answer: TakeUpAnswer;
        try {
            answer = payNowAnswerOf(await send(go.sale.body));
        } catch (e) {
            const outcome = takeUpOutcomeOf(e);
            takeUpSettle(unanswered, go, outcome);
            // Credit someone gave them waits for a first Offer: the one sheet (DESIGN-credit-unlock-offer-fable.md §2.7), not a line.
            if (outcome === 'refused' && giftSheetFor(e)) { close(); return; }
            // A lost answer is never shown as a refusal: the kept sale's line says it may have gone through (drawn below).
            setRefusal(outcome === 'lost' ? null : payNowRefusalText(e));
            const dealOpen = (e as { code?: unknown } | null)?.code === 'deal_open';
            if (outcome === 'lost' || (outcome === 'refused' && (takeUpListingMoved(e) || dealOpen))) onListingMoved?.();
            return;
        } finally {
            setBusy(false);
        }
        // The node answered: forgotten here, outside the catch, so nothing the page does next can put it back as unanswered.
        takeUpSettle(unanswered, go, 'answered');
        close();
        onDone(answer);
    };
    return (
        <div data-testid="pay-now-sheet" className="bg-oat-50 dark:bg-nature-950 border border-nature-200 dark:border-nature-800 rounded-xl p-4 shadow-inner mt-1">
            <p className="font-bold text-nature-900 dark:text-white mb-2 text-center text-sm break-words">{box?.title ?? t(PAY_NOW_WORDS.button)}</p>
            {aged && !busy && <p data-testid="pay-now-aged" role="status" className={`${LINE} text-bp-ink-warning`}>{payNowAgedLine(sellerName)}</p>}
            {shown && (
                <PerItemTakeUp listing={listing} box={shown} state={state} disabled={busy}
                    onState={(next) => { setState(next); setRefusal(null); }} />
            )}
            {sentence && <p data-testid="pay-now-sentence" className="m-0 mb-3 text-[14px] leading-snug text-nature-900 dark:text-white break-words">{sentence}</p>}
            {kept && !busy && <p data-testid="pay-now-lost" role="status" className={`${LINE} text-bp-ink-warning`}>{payNowLostLine(sellerName)}</p>}
            {refusal && <p data-testid="pay-now-refusal" role="alert" className={`${LINE} text-bp-ink-danger`}>{refusal}</p>}
            <div className="flex gap-2">
                <button type="button" data-testid="pay-now-cancel" onClick={close} disabled={busy}
                    className="flex-1 min-h-[48px] py-2.5 rounded-lg border border-nature-200 dark:border-nature-700 text-nature-600 dark:text-nature-300 font-bold hover:bg-nature-100 dark:hover:bg-nature-800 transition-colors text-sm">
                    {t('Cancel')}
                </button>
                <button type="button" data-testid="pay-now-confirm" onClick={confirm} disabled={!canSend}
                    className="flex-1 min-h-[48px] py-2.5 rounded-lg font-bold text-bp-commit-on text-sm transition-all shadow-sm bg-bp-commit-fill hover:bg-bp-commit-hover disabled:cursor-not-allowed disabled:opacity-60">
                    {busy ? t('Processing...') : t('Confirm')}
                </button>
            </div>
        </div>
    );
}
