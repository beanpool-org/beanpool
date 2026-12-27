/**
 * What a deal's notices say of its Beans: the one place the node writes it (a member's bell and push, and the English copy
 * kept beside a chat line). A free deal holds nothing, so nothing of it is ever held, released or sent back: its notices say
 * that no Beans move. Everything here is the deal's own amount in whole hundredths, 0 for a free one.
 *
 * The node writes a notice once, in English, and keeps it; the apps draw a chat line in the reader's language themselves
 * (@beanpool/core deal-chat-lines.ts). test-deal-notice-words.ts walks every one of these, free and paid.
 */
import { formatHundredths } from '@beanpool/core';
import type { EscrowDisputeAction } from './escrow.js';

/** A chat line's data and sendPushNotification's may leave the figure out; formatHundredths then writes its dash. */
type Amount = number | undefined;

/** Exactly one Bean is "1 Bean", and it "is" held: the only figure English says in the singular. */
const beans = (amount_c: Amount): string => `${formatHundredths(amount_c, 'en')} ${amount_c === 100 ? 'Bean' : 'Beans'}`;
const beansAreHeld = (amount_c: Amount): string => `${beans(amount_c)} ${amount_c === 100 ? 'is' : 'are'} held in trust`;
/** Known to be free: a caller that knows no amount gets the words of a deal in Beans. */
const isFree = (amount_c: Amount): boolean => amount_c === 0;

export const dealNotice = {
    /** An Offer taken up at once: what its price did. */
    accepted: (who: string, title: string, amount_c: Amount): string =>
        `${who} accepted "${title}". ${isFree(amount_c) ? 'It is free, so no Beans move.' : `${beansAreHeld(amount_c)}.`}`,
    /** `amount_c`: what the deal held. `paid_c`: what reached the seller, after the fee (0 too where a few cents an hour were confirmed for minutes). */
    released: (title: string, amount_c: Amount, paid_c: Amount): string => (isFree(amount_c)
        ? `The deal for "${title}" is done. It was free, so no Beans moved.`
        : isFree(paid_c)
        ? `The deal for "${title}" is done. The Beans held in trust went back to the buyer.`
        : `Payment of ${beans(paid_c)} was released for "${title}"`),
    cancelled: (title: string, amount_c: Amount): string =>
        `Deal for "${title}" was cancelled. ${isFree(amount_c) ? 'It was free, so no Beans moved.' : 'Any Beans held in trust went back to the buyer.'}`,
    ruled: (by: string, action: EscrowDisputeAction, title: string, amount_c: Amount): string => (isFree(amount_c)
        ? `Dispute arbitrated by ${by}: the deal for "${title}" is ${ruledEnd(action)}. It was free, so no Beans moved.`
        : `Dispute arbitrated by ${by}: ${ruledBeans(action)} for "${title}"`),
    /** The two of state-engine.ts sendPushNotification, which knows a line's amount only. */
    held: (title: string, amount_c: Amount): string => (isFree(amount_c)
        ? `The deal for "${title}" is under way. It is free, so no Beans move.` : `${beansAreHeld(amount_c)} for "${title}"`),
    paidOut: (title: string, paid_c: Amount): string => (isFree(paid_c) ? `The deal for "${title}" is done.` : `Payment of ${beans(paid_c)} released for "${title}"`),
    /** The buyer's nudge about a deal still open after `days` (a loan has its own: state-engine.ts loanNudgeBody). */
    stillOpen: (title: string | null | undefined, days: number, amount_c: Amount): string =>
        `"${title || 'A deal'}" has been under way for over ${days} days. ${isFree(amount_c) ? 'Say it is done, or cancel the deal.' : 'Release the Beans to the seller, or cancel the deal.'}`,
};

/** The English copy stored beside each of a deal's chat lines. */
export const dealChatCopy = {
    held: (amount_c: Amount): string => (isFree(amount_c) ? 'This one is free. No Beans move.' : `${beans(amount_c)} held in trust.`),
    /** `paid_c` is all the line's data has: what reached the seller, after the fee. */
    released: (paid_c: Amount): string => (isFree(paid_c) ? 'The deal is done.' : `Payment of ${beans(paid_c)} released to the seller.`),
    cancelled: (amount_c: Amount): string => (isFree(amount_c) ? 'Deal cancelled. It was free, so no Beans moved.' : 'Deal cancelled. Any Beans held in trust went back to the buyer.'),
    ruled: (by: string, action: string | undefined, amount_c: Amount, reason?: string): string =>
        `Dispute arbitrated by ${by}: ${isFree(amount_c) ? `the deal is ${ruledEnd(action)}, and it was free, so no Beans moved` : ruledBeans(action)}${reason ? ` — ${reason}` : ''}.`,
};

/** How a ruling leaves the deal (engine/escrow.ts resolveEscrowDispute: a refund cancels it, the other two complete it). */
const ruledEnd = (action: string | undefined): string => (action === 'refund_to_buyer' ? 'cancelled' : 'done');
const ruledBeans = (action: string | undefined): string => (action === 'release_to_seller' ? 'Beans released to the seller'
    : action === 'refund_to_buyer' ? 'Beans sent back to the buyer' : 'Beans split 50/50');
