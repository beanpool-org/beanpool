/**
 * "Pay now": a member standing at a stall with the goods in hand takes up an Offer priced for each one and pays its seller in
 * one tap (scratch/fable-design/DESIGN-stall-consignment-fable.md §5.2 row a, §6 slice 6; Marty, 26 Nov 2026, question 7).
 * The node's door is POST /api/marketplace/posts/pay-now (#3420), which holds and releases in one request with every check
 * of the take-up and the release kept. One copy, read by the phone's item page and the web's: who sees the button, the one
 * sentence the take-up sheet gains, and the words for every refusal the door answers.
 *
 * The sale whose answer never came is kept in the same book as an enterprise's take-up (enterprise-take-up.ts
 * takeUpUnansweredBook), keyed by who pays: the member's own key here, the enterprise's there. So both doors send a lost sale
 * again under the same rule (core money-retry.ts, a day from the first sending, inside the node's REQUEST_ID_KEPT_DAYS).
 *
 * BeanPool moves Beans only: no cash figure or word anywhere here, and every amount is written "Beans", never a sign.
 *
 * Pure: no I/O, no Node built-ins (the barrel is bundled for the phone).
 */
import { t, tn, word, wordn, type WordKey } from './words.js';
import { beansAmount } from './money-words.js';
import { feeOf, formatHundredths, isHundredths } from './hundredths.js';
import { ITEM_TAKE_UP_REFUSALS, perItemOf, sellerReceives } from './per-item.js';
import type { ItemTakeUpSend } from './per-item-deal.js';
import { TAKE_UP_WORDS, moneyDoorRefusalText, takeUpAnswerOf, type TakeUpAnswer } from './enterprise-take-up.js';

export const PAY_NOW_WORDS = {
    /** The button, beside the member's own take-up. */
    button: word('Pay now'),
    /**
     * The take-up sheet's one extra sentence, in place of the member's own "into trust … when you release them", which Pay
     * now doesn't do. {net} and {fee} are core's sellerReceives and feeOf on the total the sheet shows. Counted by the fee,
     * so "1 Bean goes"; {net} comes with its own word (beansAmount).
     */
    sheet: wordn('This pays {seller} straight away: they get {net} and {fee} Bean goes to the Commons, so use it only with the goods in hand.',
        'This pays {seller} straight away: they get {net} and {fee} Beans go to the Commons, so use it only with the goods in hand.'),
    // The door's own refusals and the engine's, in the member's words. The first is the node's own sentence, the same words.
    eachOnly: word('Pay now is only for an Offer priced for each one. Take this one up and release it once you have what you paid for.'),
    dealOpen: word('You already have a deal under way on this Offer. Release it from Your deals once you have what you paid for.'),
    /** Anything the node refused without words of its own. Nothing was paid on a refusal. */
    fallback: word('Pay now didn’t go through, so nothing was paid.'),
    /** Held and not released, when the node said no words of its own: the node's own sentence, the same words. */
    held: word('Your Beans are held for this, but they aren’t released yet. Release them from Your deals.'),
    /** No answer came to a Confirm: the member may have paid already, so never "nothing was paid". Confirm sends it again. */
    lost: word('Your community’s server didn’t answer, so you may have paid {seller} already. Press Confirm again to find out: it is never paid twice.'),
    /** A sale whose answer never came, past a day: it is never sent again, so Confirm is a new payment (takeUpUnansweredBook `aged`). */
    aged: word('An earlier payment from here got no answer, so you may have paid {seller} for it already: Your deals show whether you did. Confirm makes a new payment.'),
} as const;

const W = PAY_NOW_WORDS;

// ── Who sees the button ──────────────────────────────────────────────────────────────────────────────────────────

/** Whether the node says it has the door (config/node-profile.ts `payNow`): an older node, or any switch off, says nothing. */
export function payNowOffered(features: { payNow?: unknown } | null | undefined): boolean {
    return features?.payNow === true;
}

/**
 * Whether "Pay now" shows beside the member's own take-up. The item page draws it only where it draws that take-up (the
 * reader can take this Offer up: deals on, no deal of theirs open on it, some left), and this says the rest:
 *  - the node says it has the door (`payNow`);
 *  - the reader is a member here, signed in (a visitor or a guest has no take-up to pay with);
 *  - the listing is an Offer priced for each one, active, not lent, with a price (a free Offer has nothing to pay, and keeps
 *    its own take-up);
 *  - it is a listing here, not another community's pulled copy (`originNode`, the phone's `origin_node`, the web's
 *    `_remoteNode`): the door refuses a copy;
 *  - it is not the reader's own Offer.
 * The listing may be the web's (`priceType`, `authorPublicKey`) or the phone's row (`price_type`, `author_pubkey`).
 */
export function payNowShown(args: {
    features: { payNow?: unknown } | null | undefined;
    listing: unknown;
    me: string | null | undefined;
    member: boolean;
}): boolean {
    if (!payNowOffered(args.features) || !args.member || !args.me) return false;
    const r = args.listing as Record<string, unknown> | null | undefined;
    if (!r || typeof r !== 'object' || r.type !== 'offer' || Boolean(r.lendable)) return false;
    if ((r.status ?? 'active') !== 'active') return false;
    if (r.originNode || r.origin_node || r._remoteNode) return false;
    const author = r.authorPublicKey ?? r.author_pubkey;
    if (typeof author !== 'string' || author === '' || author === args.me) return false;
    const p = perItemOf(r);
    return !!p && p.price_c > 0;
}

// ── The sheet's sentence ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * The sheet's one extra sentence for what the count picker will send (core itemTakeUpBox's `send`): the seller's share and the
 * Commons' from the total the node is told the screen showed (`expect_c`), by the two functions the node's release pays with.
 * Null while the box has nothing to send.
 */
export function payNowSentence(send: ItemTakeUpSend | null | undefined, seller: string): string | null {
    if (!send || !isHundredths(send.expect_c) || send.expect_c <= 0) return null;
    const fee_c = feeOf(send.expect_c);
    return tn(fee_c / 100, W.sheet.one, W.sheet.other, { seller, net: beansAmount(sellerReceives(send.expect_c)), fee: formatHundredths(fee_c) });
}

/** The sheet's line while a sale is kept unanswered: the member may have paid already, and Confirm finds out. */
export function payNowLostLine(seller: string): string {
    return t(W.lost, { seller });
}

/** The sheet's line over the count picker once a kept sale has aged: it may have gone through, and Confirm is a new payment. */
export function payNowAgedLine(seller: string): string {
    return t(W.aged, { seller });
}

// ── The answer, and every refusal ────────────────────────────────────────────────────────────────────────────────

/**
 * Every code POST /api/marketplace/posts/pay-now answers with, and the line the apps show for it: `line`, these words in
 * the member's language; `count`, core's per-item sentence with how many are left; `node`, the node's own sentence, which it
 * already writes in the member's language and which says something only it knows (when a daily limit lets up, which switch
 * is off). A refusal with no code (paused, on holiday, the buyer's room, the seller winding up, the member's own Offer) is
 * the node's own sentence too.
 */
export const PAY_NOW_REFUSALS: Readonly<Record<string, { line: WordKey } | 'count' | 'node'>> = Object.freeze({
    // The door's own (routes/take-up-and-release.ts, routes/marketplace.ts).
    pay_now_each_only: { line: W.eachOnly },
    pay_now_cancelled: { line: TAKE_UP_WORDS.cancelled },
    post_gone: { line: TAKE_UP_WORDS.gone },
    request_id_reused: { line: TAKE_UP_WORDS.tapReused },
    // The engine's (engine/escrow.ts acceptPost, routes/deal-refusals.ts).
    deal_open: { line: W.dealOpen },
    listing_copy: { line: TAKE_UP_WORDS.copy },
    lend_ask_first: 'node',
    ...Object.fromEntries(ITEM_TAKE_UP_REFUSALS.map((c) => [c, 'count' as const])),
    federation_settlement_disabled: 'node',
    COMMONS_POT_UNKNOWN: 'node',
    // The gates in front of the handler: a standby, a switch off, the buyer's daily money limits (a payment and a request).
    standby: 'node',
    feature_off: 'node',
    money_payments_day: 'node',
    money_new_recipients_day: 'node',
    money_requests_day: 'node',
});

/** What the sheet says when the door refused: the line for its code, else the node's own sentence, else ours. Nothing was paid. */
export function payNowRefusalText(e: unknown): string {
    return moneyDoorRefusalText(PAY_NOW_REFUSALS, e, t(W.fallback));
}

/** The door's answer once Beans are held (always 200): released only when the node says so; held says why. Never a false success. */
export function payNowAnswerOf(body: unknown): TakeUpAnswer {
    return takeUpAnswerOf(body, t(W.held));
}
