// Stateful deal workflows & escrow ledger transactions.
//
// Extracted from apps/server/src/state-engine.ts.

import {
    isSyntheticAccount, isBeanAmount, isPriceUnit, formatHundredths, halves, isPerItem, loanDays, perItemLines, priceUnitDealKind, priceUnitTakesQuantity, shareOf, standingLines, type ItemOption, type ItemTakeUp,
    type ItemTakeUpIn, type PriceUnit, type PushNoticeKind, word, wordsFor,
} from '@beanpool/core';
import { db, memberHasPhoto } from '../db/db.js';
import { heldPrivilegedRole } from './node-roles.js';
import { recordActivity } from '../db/activity-feed-db.js';
import { adminActorName } from './admin-actor-name.js';
import { assertLocalSettlement, assertTradableHere } from '../federation-settlement.js';
import { assertFeatureOn } from '../config/node-profile.js';
import { assertNodeMember } from './members.js';
import { postOutOfSight, marketplacePostOutOfSight } from './post-sight.js';
import { isDealQuantity, DEAL_QUANTITY_ERROR, dealAmountFor, quantityHundredths } from './post-fields.js';
import { hasBlocked } from './member-blocks.js';
import { assertItemStock, assertNotAskedForItems, isItemDeal, itemTakeUpFor, itemTakeUpRefusal, reserveUnits, settleItemDeal } from './per-item.js';
import { checkStandingStart, firstPeriodOf, insertStandingDeal, type CheckedStandingStart, type StandingStart } from './standing-deals.js';
import type { KeptNoticePushOptions } from './kept-notices.js';
import crypto from 'node:crypto';
import {
    getMember,
    getPosts,
    isVisitorKey,
    getMarketplaceTransaction,
    type MarketplaceTransaction,
    unauthorized,
} from '@beanpool/engine';
// A refusal with values in it, in English as a template literal wrote it, its sentence marked for the way out to find
// again in the member's language (member-words.ts).
const { t: tr } = wordsFor('en');

type BroadcastFn = (event: any, recipients?: string[], opts?: { othersGetDoorbell?: boolean }) => void;
type TransferFn = (from: string, to: string, amount: number, memo: string, method?: 'direct' | 'escrow', isFeeExempt?: boolean, auth?: { signer: string; signature?: string; payload?: string }) => any;
type EnsureConvFn = (postId: string, buyerPubkey: string, sellerPubkey: string) => string;
type SystemMsgFn = (postId: string, type: any, payload: any, senderPubkey: string, recipientPubkey: string) => any;
type PushFn = (targetPubkeys: string[], actorPubkey: string, title: string, body: string, data: Record<string, any>, categoryId: 'chat' | 'marketplace' | 'escrow', kind: PushNoticeKind,
    rehearsal?: boolean, options?: KeptNoticePushOptions) => void;

export interface EscrowCallbacks {
    broadcast: BroadcastFn;
    transfer: TransferFn;
    ensureTransactionConversation: EnsureConvFn;
    injectSystemMessage: SystemMsgFn;
    dispatchPushNotification: PushFn;
    /** The balance answer (state-engine.ts BalanceAnswer): every money field whole hundredths, `*_c`. */
    getBalance: (publicKey: string) => { balance_c: number; floor_c: number; usableFloor_c: number };
    /**
     * The one credit rule's check before a hold (engine/credit-unlock.ts assertCanSpend): throws GIFT_WAITING, FLOOR_LOCKED
     * or the door's own "not enough" sentence to the payer, and only "{name} can't pay for this just now." to anyone else.
     */
    assertCanSpend: (payer: string, amount: number, reader: string, opts: { insufficient: string; read?: { balance_c: number; floor_c: number; usableFloor_c: number } }) => void;
    SystemMessageType: any;
    canOperateTreasury: (operator: string, treasury: string) => boolean;
    conservingTransaction: <T>(fn: () => T) => T;
    processDeferredWageClaims?: (enterprisePubkey: string) => number;
    sweepEnterpriseCeiling?: (enterprisePubkey: string) => number;
}

export function recordDeferredWageClaim(
    enterprisePubkey: string,
    keeperPubkey: string,
    amount: number,
    postId?: string,
    transactionId?: string
): string {
    let existing: any = null;
    if (transactionId) {
        existing = db.prepare("SELECT id FROM deferred_wage_claims WHERE transaction_id = ? AND status IN ('pending', 'paid')").get(transactionId) as any;
    } else if (postId) {
        existing = db.prepare("SELECT id FROM deferred_wage_claims WHERE enterprise_pubkey = ? AND keeper_pubkey = ? AND post_id = ? AND status = 'pending'").get(enterprisePubkey, keeperPubkey, postId) as any;
    }
    if (existing) return existing.id;
    const id = crypto.randomUUID();
    db.prepare(`
        INSERT INTO deferred_wage_claims (id, enterprise_pubkey, keeper_pubkey, post_id, transaction_id, amount_c, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'pending', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    `).run(id, enterprisePubkey, keeperPubkey, postId || null, transactionId || null, amount);
    return id;
}

/**
 * May this signer act for this enterprise in a deal? Only canOperateTreasury answers that: it applies the
 * operator switch and the signer's account status as well as the binding. There is no fallback to a bare
 * treasury_operators lookup, which would let a suspended or switched-off keeper approve and pay out; without
 * the callback the answer is no.
 */
function signerKeepsEnterprise(cb: EscrowCallbacks, signer: string, enterprisePubkey: string): boolean {
    if (typeof cb.canOperateTreasury !== 'function') return false;
    return cb.canOperateTreasury(signer, enterprisePubkey);
}

/**
 * Who a trade's live events go to: the buyer and the seller, and for an enterprise side the keepers who may
 * act for it (canOperateTreasury — the same test that lets them approve and complete its deals). A trade names
 * both parties, the amount and the listing, so it never goes to the whole feed.
 */
function tradeRecipients(cb: EscrowCallbacks, tx: { buyerPublicKey: string; sellerPublicKey: string }): string[] {
    const out = new Set<string>([tx.buyerPublicKey, tx.sellerPublicKey]);
    for (const side of [tx.buyerPublicKey, tx.sellerPublicKey]) {
        const keepers = db.prepare('SELECT member_pubkey FROM treasury_operators WHERE treasury_pubkey = ?').all(side) as { member_pubkey: string }[];
        for (const k of keepers) if (signerKeepsEnterprise(cb, k.member_pubkey, side)) out.add(k.member_pubkey);
    }
    return [...out];
}

const HOLIDAY_MODE_ERROR = 'HOLIDAY_MODE: turn off holiday mode in Settings before trading.';

/**
 * The one who acts on a trade has a member's row here, open. A visitor's row (members.is_visitor) is refused in the same
 * words as a key with no row: it trades with nobody.
 */
function assertMemberActive(publicKey: string): void {
    assertAccountOpen(publicKey);
    if (!isSyntheticAccount(publicKey) && isVisitorKey(db, publicKey)) throw new Error(word('Member not found'));
}

/**
 * A listing's author has a row here, open. A visitor's row may be one (a listing pulled from a peer, whose own guard,
 * assertTradableHere, then says why it can't be traded here).
 */
function assertAccountOpen(publicKey: string): void {
    if (isSyntheticAccount(publicKey)) return;
    const member = db.prepare("SELECT status FROM members WHERE public_key = ?").get(publicKey) as any;
    if (!member) throw new Error(word('Member not found'));
    if (member.status === 'disabled') throw new Error(word('Account is disabled'));
    if (member.status === 'pruned') throw new Error(word('Account has been pruned'));
    if (member.status === 'completed') throw new Error(word('Enterprise has wound up — account closed'));
}

function assertProfileComplete(publicKey: string): void {
    const member = db.prepare("SELECT callsign FROM members WHERE public_key = ?").get(publicKey) as any;
    if (!member) return;
    // See the identical gate in engine/posts.ts: an avatar the node serves, moved or still inline (db.ts memberHasPhoto).
    if (!memberHasPhoto(publicKey)) {
        throw new Error('Please set a profile photo before using the marketplace. Tap your profile to add one.');
    }
    if (!member.callsign || member.callsign.trim().length < 2) {
        throw new Error(word('Please set a display name before using the marketplace.'));
    }
}

function isOnHoliday(publicKey: string): boolean {
    const row = db.prepare("SELECT pref_value FROM member_preferences WHERE public_key = ? AND pref_key = 'holiday_mode'").get(publicKey) as any;
    return row?.pref_value === 'true';
}

function assertNotOnHoliday(publicKey: string): void {
    if (isOnHoliday(publicKey)) throw new Error(HOLIDAY_MODE_ERROR);
}

/**
 * A post hidden by reports (G3) is not there for anyone but its author, here as when read by id (getPosts): a
 * request or an accept would start a deal, and put Beans in escrow, on a post waiting for a moderator (most likely
 * one reported as a scam), and its answer would name the post. So the trade routes answer as for an id nobody has.
 */
function hiddenFromCaller(hiddenAt: string | null | undefined, authorPubkey: string, caller: string): boolean {
    return !!hiddenAt && authorPubkey !== caller;
}

/**
 * A deal's price is a finite number of Beans, 0 or more, or no Beans move for it (review F1/F6, 2026-10-01). A listing
 * row whose price was stored as text ("abc", before the edit route checked it) or a quantity of Infinity made NaN, and
 * every `<` guard reads NaN as "fine". Asked at every door before a conservingTransaction opens, so it is a plain
 * refusal and not a rollback; core's ledger refuses it again.
 */
function assertDealAmount(credits: unknown): asserts credits is number {
    if (!isBeanAmount(credits)) throw new Error(word('This listing has no valid price — ask the seller to edit it'));
}

/**
 * The same check on a deal row that already holds an amount that is not a number of Beans (one struck from a text
 * price before this fix). Editing the listing can't mend it: an open deal keeps the price it was struck at (#1374).
 * The message names what does clear it. A request: the listing's author declines it, the requester withdraws it, or
 * the listing is removed. A deal in escrow: it can't be completed, cancelled or disputed, and the seller can't remove
 * a listing with a deal in escrow, so only a moderator removing the listing closes it (adminDeletePost).
 */
function assertDealRowAmount(credits: unknown, stage: 'requested' | 'pending'): asserts credits is number {
    if (isBeanAmount(credits)) return;
    throw new Error(stage === 'requested'
        ? "This request holds an amount that isn't a valid number of Beans, so it can't be approved. Decline it, or remove the listing, to clear it."
        : "This deal holds an amount that isn't a valid number of Beans, so it can't be completed, cancelled or disputed. Ask a moderator to remove the listing to clear it.");
}

/**
 * Approving a request opens an escrow, funded (on an Offer) by a requester the post is now hidden from. The author
 * knows it is hidden, so they are told why; the request waits, and either side can still back out of it.
 */
function postHiddenNoNewDeal(): Error {
    return Object.assign(
        new Error(word('This post is hidden while a moderator looks at reports about it, so no new deal can start on it. You can approve this request once it is restored.')),
        { status: 409, statusCode: 409, code: 'post_hidden' },
    );
}

// LENDABLE OFFERS (scratch/tools/DESIGN-tool-library-fable.md §2.4-2.5; DESIGN-shops-and-tools-fable.md §12 S3). A loan is
// an ordinary deal on a lendable Offer: one borrower at a time (the listing is `pending` while it is out, as a one-off
// Offer is under its deal), and back to `active` when the deal is done, called off or ruled on, never `completed`. A Free
// loan is a deal of 0 Beans, which every door already allows; the 1.5% to the Commons is taken at the payout as on every
// deal. A loan is always asked for, and the lender says yes first (Marty, 2026-10-21): acceptPost refuses a lendable Offer
// before anything is held, so approvePostRequest is the one door a loan opens at (one at a time). The places that put it
// back on the board after: completePostTransaction and resolveEscrowDispute's release and split. cancelPostTransaction
// and the refund ruling put every listing back already.

/** The refusal to anyone who asks for a lendable Offer while it is out. */
export const LOAN_OUT_ERROR = word("It's out on loan right now. Ask again when it's back.");
/** The refusal to a one-step accept of a lendable Offer, from any app or the API: it is asked for, never taken. */
export const LEND_ASK_FIRST_ERROR = word('Ask to borrow it: the lender says yes first.');
export const LEND_ASK_FIRST_CODE = 'lend_ask_first';
/**
 * The codes beside a trade step's refusal that means it moved on since the app showed it: the post was taken or changed
 * (acceptPost, requestPost), the deal was closed or is not this member's (cancelling it). The apps say so in their own words and
 * refresh (apps/native/utils/changed-elsewhere.ts), so the sentence beside the code is free to be translated.
 */
export const POST_GONE_CODE = 'post_gone';
export const TRANSACTION_GONE_CODE = 'transaction_gone';
/** A loan's length (its deal's quantity, @beanpool/core loanDays) below a day. */
export const LOAN_TOO_SHORT_ERROR = word('A loan is for at least 1 day.');
/** A loan longer than its lender's longest (posts.lend_max_days). */
export function loanTooLongError(maxDays: number): string {
    return `This can be borrowed for up to ${maxDays} day${maxDays === 1 ? '' : 's'}.`;
}

function loanOut(): Error {
    return Object.assign(new Error(LOAN_OUT_ERROR), { status: 409, statusCode: 409, code: 'loan_out' });
}

function lendAskFirst(): Error {
    return Object.assign(new Error(LEND_ASK_FIRST_ERROR), { status: 409, statusCode: 409, code: LEND_ASK_FIRST_CODE });
}

// ONE OPEN DEAL PER MEMBER PER LISTING (scratch/fable-design/DESIGN-deals-fable.md §0.2 D, S2; Marty, 25 Oct: "I shouldn't be able
// to buy twice — but it should let me know"). A recurring listing stays on the board while its deals run, so nothing else stopped
// the same member taking it up again while their first deal was still asked for or held in trust. One open deal, not one deal
// ever: once it is released, cancelled or declined, the member may take it up again at once. A one-off listing comes off the
// board once its deal is held, so a second accept there is refused as gone (POST_GONE_CODE) before this is asked. The member's
// deal is named beside the code, so an app can open it in place of the step it was refused.

/** The refusal to a member who already has a deal under way on a listing: asked for, or held in trust. */
export const DEAL_OPEN_ERROR = word('You already have a deal under way on this. Finish or cancel it first.');
export const DEAL_OPEN_CODE = 'deal_open';

function dealOpen(transactionId: string): Error {
    return Object.assign(new Error(DEAL_OPEN_ERROR), { status: 409, statusCode: 409, code: DEAL_OPEN_CODE, transactionId });
}

/** A listing row that takes one deal at a time: a one-off Offer or Need, and a lendable Offer (which is repeatable too). */
function oneDealAtATime(post: { repeatable?: unknown; lendable?: unknown }): boolean {
    return !post.repeatable || post.lendable === 1;
}

/** A listing row that goes back on the board when its deal is done: a repeatable one, and a lendable Offer. */
function backOnBoardAfterDeal(post: { repeatable?: unknown; lendable?: unknown }): boolean {
    return !!post.repeatable || post.lendable === 1;
}

/**
 * A loan's length, at the doors that start one: at least a day, and no longer than the lender's longest when they set one.
 * A loan asked for with no quantity on one fee (an app that predates lending sends none there) has no length to check.
 */
function assertLoanLength(priceType: string | null | undefined, maxDays: unknown, units: number | undefined): void {
    const days = loanDays(priceType, units);
    if (days === null) return;
    if (days < 1) throw new Error(LOAN_TOO_SHORT_ERROR);
    if (typeof maxDays === 'number' && days > maxDays) throw new Error(loanTooLongError(maxDays));
}

/**
 * The others who were waiting to borrow a lendable Offer, told when it goes out to someone else: their requests are closed
 * with the loan's own words (design §2.4), so they know to ask again when it is back.
 */
function tellWaitingBorrowers(cb: EscrowCallbacks, waiting: Array<{ buyer_pubkey: string }>, lender: string, post: { id: string; title?: string }): void {
    for (const w of waiting) {
        cb.dispatchPushNotification(
            [w.buyer_pubkey],
            lender,
            '📦 Out on loan',
            `"${post.title || 'This'}" is out on loan now. Ask again when it's back.`,
            { screen: 'post', postId: post.id },
            'marketplace',
            'market.answer'
        );
    }
}

/**
 * How often a new deal from the same member on the same listing pushes the listing's author: a request, or a 1-step
 * accept, cancelled by its maker and made again, over and over, is one push an hour, not one each time (the push audit's
 * item 2: 100 pushes in 0.7 s to an author who had blocked nobody, before the 100 a day stopped it; with a 1-step accept
 * and its cancel, two a turn). Anyone could, and a block made in the phone app may not have reached the node yet. The
 * deal itself is as any other's: in the author's deals, with its SYSTEM lines and its escrow. Kept in memory, as the
 * host's "people are waiting" push is (engine/posts.ts): a restart may send one more.
 */
export const REPEAT_DEAL_PUSH_EVERY_MS = 60 * 60 * 1000;
const dealPushSentAt = new Map<string, number>();
/** Deals whose start pushed nobody (repeatDealPushDue): their buyer's cancel pushes nobody either. */
const quietDeals = new Set<string>();
/** When each member last cancelled their own deal on each listing (`<post id>|<member>`): only a deal made after one folds. */
const dealCancelledAt = new Map<string, number>();
/** The maker of a deal cancelled it: their next one on this listing within the hour of the last push is a repeat. */
function noteDealCancelled(postId: string, maker: string): void {
    if (dealCancelledAt.size >= 10_000) {
        const now = Date.now();
        for (const [k, t] of dealCancelledAt) if (now - t >= REPEAT_DEAL_PUSH_EVERY_MS) dealCancelledAt.delete(k);
    }
    dealCancelledAt.set(`${postId}|${maker}`, Date.now());
}

/** For a suite: forget when each author was last told, as a restart does. */
export function resetRepeatDealPushes(): void {
    dealPushSentAt.clear();
    quietDeals.clear();
    dealCancelledAt.clear();
}

/**
 * Whether a deal just made by `from` on `postId` pushes the listing's author now. A 1-step accept passes its `txId`: when
 * not, it is a quiet deal, and its buyer's cancel is quiet too. A request never is: it reaches cancelPostTransaction only
 * after its author has approved it, and that cancel is news to the other side (on a Need, the author is the one cancelling).
 */
function repeatDealPushDue(postId: string, from: string, txId?: string): boolean {
    const now = Date.now();
    const key = `${postId}|${from}`;
    const last = dealPushSentAt.get(key);
    const cancelled = dealCancelledAt.get(key);
    if (last !== undefined && now - last < REPEAT_DEAL_PUSH_EVERY_MS && cancelled !== undefined && cancelled >= last) {
        if (txId) {
            if (quietDeals.size >= 10_000) quietDeals.clear();
            quietDeals.add(txId);
        }
        return false;
    }
    if (dealPushSentAt.size >= 10_000) {
        for (const [k, t] of dealPushSentAt) if (now - t >= REPEAT_DEAL_PUSH_EVERY_MS) dealPushSentAt.delete(k);
    }
    dealPushSentAt.set(key, now);
    return true;
}

/** A deal asked of a member's copy (engine/event-copy.ts): 409 with this code, from every door. */
export const LISTING_COPY_CODE = 'listing_copy';

/**
 * A copy's price is words, and nobody here can pay it or take it up: its deal is at home. Asked before anything of its author
 * is read, so a refusal says nothing about them. It holds on any node: one with Beans on and a directory has copies too,
 * and the Beans switch alone wouldn't stop a deal there.
 */
function assertNoDealOnCopy(shownFromHost: string | null | undefined): void {
    if (shownFromHost != null) throw Object.assign(new Error(word("This is shown from another community, so it can't be bought or taken here.")), { code: LISTING_COPY_CODE, status: 409 });
}

/**
 * Taking up a listing priced per kilo with no weight: the words an app that never asks for one (a build from before per
 * kilo was a unit) shows its member, so the node never holds one kilo for a weight nobody said. Marked for the member's
 * language (member-words.ts).
 */
export const WEIGHT_REQUIRED_ERROR = word('This listing is priced per kilo, so say how many kilos you want. If your BeanPool app does not ask, update it and try again.');

/** A per-kilo take-up must say its weight (requestPost, acceptPost): refused in plain words when it says none. */
function assertWeightGiven(priceType: PriceUnit, hours: number | undefined): void {
    if (priceType === 'per_kg' && hours == null) throw new Error(WEIGHT_REQUIRED_ERROR);
}

/**
 * A suspended member's ask (on an Offer or a Need), and their own yes to one (requestHoldChecks): refused in the words the
 * one-step buy, Pay now and a seller's yes give a suspended buyer (state-engine assertMemberActive, at the hold), as the 400
 * they answer.
 */
export const SUSPENDED_ASK_ERROR = word('Account is suspended or disabled');

/**
 * A member whose account is 'suspended' (a report's suspension from before reports paused, which a re-key keeps:
 * engine/member-wizards.ts) asks for nothing and says yes to nothing (Marty, 5 Dec 2026). The ask moves no Bean, but the deal
 * it asks for must not happen: on an Offer the seller's yes would hold the asker's Beans, which the hold refuses, leaving the
 * seller a request they can never accept; on a Need the author's yes would hold Beans for a suspended helper. The yes
 * (requestHoldChecks, for approvePostRequest) starts a deal, so it is refused in the same words. Only the ask and the yes: this
 * module's assertMemberActive lets 'suspended' through on purpose, so a suspended member still closes their own trades.
 */
function assertNotSuspended(publicKey: string): void {
    const row = db.prepare('SELECT status FROM members WHERE public_key = ?').get(publicKey) as { status?: string } | undefined;
    if (row?.status === 'suspended') throw new Error(SUSPENDED_ASK_ERROR);
}

/**
 * A yes that would hold or pay Beans for a member who can't take a deal on now: the one who says yes (a Need's author, a
 * keeper for an enterprise, a buyer taking up an Offer) reads why, and nothing has moved (Marty, 5 Dec 2026).
 */
export const PAYEE_CANT_TAKE_ON_ERROR = word('This member can’t take this on right now. No Beans have moved.');

/**
 * The one a new deal pays (the helper on a Need, the seller of an Offer taken up) can take it on: not 'suspended' (a re-key
 * code holds their key, or a report's suspension from before the pause), and not paused ('disabled') or removed ('pruned').
 * Before, a helper who asked while active and was suspended or paused after had Beans held for them by the author's yes
 * (requestHoldChecks asked about the author and the payer, never the payee), and a suspended seller's Offer could be taken up.
 * Only a new deal: a release and a ruling still pay them, as they close what was agreed before; a standing deal's next period
 * asks assertScheduledPayee instead.
 */
function assertPayeeMayTakeOn(payee: string): void {
    const row = db.prepare('SELECT status FROM members WHERE public_key = ?').get(payee) as { status?: string } | undefined;
    if (row?.status === 'suspended' || row?.status === 'disabled' || row?.status === 'pruned') throw new Error(PAYEE_CANT_TAKE_ON_ERROR);
}

/**
 * A standing deal's next period, at its payee: the one check, on an Offer and on a Need alike (requestHoldChecks and
 * offerHoldChecks, `scheduled`; Marty, 6 Dec 2026, from the #3427 review). Before, a Need's period read no payee status at
 * all, so a helper paused or removed after the first period was paid every period after; an Offer's ended at
 * assertAccountOpen. Now a period holds and pays nothing to a payee whose account is paused ('disabled'), removed
 * ('pruned') or wound up, on either side, and the refusal ends the standing deal (standing-deals.ts endReasonOf:
 * 'account_closed', the same notice to both). A 'suspended' payee (a report's suspension from before the pause, or the old
 * key a re-key code holds) is passed over for this period only (isPayeeAwayRefusal): nothing moves, and the deal carries
 * on to its next period, as #3427 refused them a new deal and left them their old ones.
 */
function assertScheduledPayee(payee: string): void {
    assertAccountOpen(payee);
    const row = db.prepare('SELECT status FROM members WHERE public_key = ?').get(payee) as { status?: string } | undefined;
    if (row?.status === 'suspended') throw Object.assign(new Error(PAYEE_CANT_TAKE_ON_ERROR), { payeeAway: true });
}

/** A scheduled period refused because its payee is suspended (assertScheduledPayee): passed over, the deal carries on. */
export function isPayeeAwayRefusal(e: unknown): boolean {
    return !!(e && typeof e === 'object' && (e as any).payeeAway === true);
}

export function requestPost(
    cb: EscrowCallbacks,
    postId: string,
    requesterPublicKey: string,
    hours?: number
): MarketplaceTransaction {
    // Every escrow starts at one of the three doors (request, approve, accept); each refuses when escrow is off
    // on this node (config/node-profile.ts), before a row is written. The routes answer 404 before this.
    assertFeatureOn('escrow');
    assertMemberActive(requesterPublicKey);
    // The module's own test above passes the old key of a member being re-keyed (a lost or stolen phone): its row
    // is 'suspended', which that test lets trade. assertNodeMember refuses the invalidated key.
    assertNodeMember(requesterPublicKey);
    // After assertNodeMember, so that old key keeps its own answer; before anything of the listing is read.
    assertNotSuspended(requesterPublicKey);
    assertProfileComplete(requesterPublicKey);
    assertNotOnHoliday(requesterPublicKey);
    const post = db.prepare(`SELECT * FROM posts WHERE id=?`).get(postId) as any;
    // A group or direct post this caller can't see in any feed is an id nobody has (engine/post-sight.ts): "Must be an
    // active member of the group" told a non-member holding the id that it was a group's, an invite-only one included,
    // and "This direct post is not addressed to you" that it was someone's direct post.
    if (!post || postOutOfSight(post, requesterPublicKey)
        || hiddenFromCaller(post.hidden_by_reports_at, post.author_pubkey, requesterPublicKey)) {
        throw Object.assign(new Error(word('Post not found')), { code: POST_GONE_CODE });
    }
    assertNoDealOnCopy(post.shown_from_host);
    // A listing priced for each one is taken up in one step, never asked for: nothing waits unfunded against its count
    // (engine/per-item.ts, 409 each_accept_only).
    assertNotAskedForItems(post);
    // A lendable Offer that is out says so, to anyone who may see it: the second borrower is told to ask again later.
    if (post.lendable === 1 && post.status === 'pending') throw loanOut();
    if (post.status !== 'active') throw Object.assign(new Error(word('Post is not active')), { code: POST_GONE_CODE });
    assertAccountOpen(post.author_pubkey);
    const authorMember = db.prepare('SELECT is_treasury, paused, status FROM members WHERE public_key=?').get(post.author_pubkey) as any;
    if (authorMember?.is_treasury) {
        if (authorMember.paused === 1) throw new Error(word('Enterprise is paused — cannot request posts while paused'));
        if (authorMember.status === 'winding_up') throw new Error(word('Enterprise is winding up — cannot accept new requests'));
        if (authorMember.status === 'completed') throw new Error(word('Enterprise has wound up — trading closed'));
    }
    const requesterMember = db.prepare('SELECT is_treasury, paused, status FROM members WHERE public_key=?').get(requesterPublicKey) as any;
    if (requesterMember?.is_treasury) {
        if (requesterMember.paused === 1) throw new Error(word('Enterprise is paused — cannot request posts while paused'));
        if (requesterMember.status === 'winding_up') throw new Error(word('Enterprise is winding up — cannot place new requests'));
        if (requesterMember.status === 'completed') throw new Error(word('Enterprise has wound up — trading closed'));
    }
    if (post.author_pubkey === requesterPublicKey) throw new Error(word('You cannot request your own post'));
    if (isOnHoliday(post.author_pubkey)) throw new Error(word('This member is away (holiday mode) and not trading right now.'));

    // NOTE: post is a raw DB row here (snake_case), not a MarketplacePost (camelCase).
    // acceptPost uses getPosts() which returns camelCase. Support both for resilience.
    const audienceScope = post.audience_scope ?? post.audienceScope;
    const targetGroupId = post.target_group_id ?? post.targetGroupId;
    const targetPubkey = post.target_pubkey ?? post.targetPubkey;
    const assignedTo = post.assigned_to ?? post.assignedTo;
    const authorPubkey = post.author_pubkey ?? post.authorPublicKey;

    if (audienceScope === 'group' && targetGroupId) {
        const isMem = db.prepare(
            "SELECT 1 FROM group_members WHERE group_id = ? AND member_pubkey = ? AND status = 'active' AND role IN ('convenor', 'member')"
        ).get(targetGroupId, requesterPublicKey);
        if (!isMem && authorPubkey !== requesterPublicKey) {
            throw new Error(unauthorized(word('Must be an active member of the group to request this post')));
        }
    }
    if (audienceScope === 'direct') {
        const isTarget = targetPubkey === requesterPublicKey || assignedTo === requesterPublicKey || authorPubkey === requesterPublicKey;
        if (!isTarget) {
            throw new Error(unauthorized(word('This direct post is not addressed to you')));
        }
    }

    const author = getMember(db, post.author_pubkey);
    if (post.type === 'poll' || post.type === 'event' || post.type === 'knowledge') {
        // Local knowledge is a page, never a listing (DESIGN-local-knowledge-fable.md §2.3): refused by name, never read as a Need.
        throw new Error(post.type === 'event' ? 'Events cannot be requested or transacted' : post.type === 'knowledge' ? 'Local knowledge cannot be requested or transacted' : 'Polls cannot be requested or transacted');
    }

    const isOffer = post.type === 'offer';
    // One open deal per member per listing: a request while the requester's deal on it is held in trust (on a recurring Need,
    // approved and not yet released) is refused, before the checks that would name another reason. A request still waiting
    // is answered with itself, below.
    const underWay = db.prepare(`SELECT id FROM marketplace_transactions WHERE post_id=? AND buyer_pubkey=? AND seller_pubkey=? AND status='pending' ORDER BY created_at DESC LIMIT 1`)
        .get(post.id, isOffer ? requesterPublicKey : post.author_pubkey, isOffer ? post.author_pubkey : requesterPublicKey) as { id: string } | undefined;
    if (underWay) throw dealOpen(underWay.id);
    // A standing deal between the two still running on it, between its periods too (engine/standing-deals.ts).
    const standingUnderWay = liveStandingOn(post.id, isOffer ? requesterPublicKey : post.author_pubkey, isOffer ? post.author_pubkey : requesterPublicKey);
    if (standingUnderWay) throw dealOpen(standingUnderWay);

    const priceType = post.price_type || 'fixed';
    if (!isPriceUnit(priceType)) throw new Error(`Unknown price type: ${priceType}`);
    const takesQuantity = priceUnitDealKind(priceType) === 'quantity';
    // Finite and in range (F6): `hours > 0` alone passed Infinity, and 0 × Infinity is NaN. A fixed price ignores an
    // absent quantity, but one that is given and isn't one (Infinity, a negative, text) is refused there too, not ignored
    // (F3). A quantity given and out of range (below POST_HOURS_MIN too: 5e-324 hours rounded the deal's rate) gets the
    // quantity's own words, on a priced-per-unit listing as on a fixed one. A per-kilo listing's quantity is the weight in
    // kilos, asked for as an hourly one's hours are (Marty, 25 Nov 2026); one taken up with none is refused in plain words
    // (assertWeightGiven), never held at one kilo.
    if (hours != null && !isDealQuantity(hours)) throw new Error(DEAL_QUANTITY_ERROR);
    assertWeightGiven(priceType, hours);
    if (takesQuantity && !isDealQuantity(hours)) {
        throw new Error(`Must provide a valid quantity for a ${priceType} post`);
    }
    // A loan's days are kept on its deal whatever the fee (on one fee they move no Beans): they say when it is due back.
    const lendable = post.lendable === 1;
    if (lendable) assertLoanLength(priceType, post.lend_max_days, hours);
    const keptHours = takesQuantity || (lendable && hours != null) ? hours : undefined;

    const requester = getMember(db, requesterPublicKey);
    const finalCredits = takesQuantity ? dealAmountFor(post.price_c, hours!) : post.price_c;
    assertDealAmount(finalCredits);

    const payerPubkey = isOffer ? requesterPublicKey : post.author_pubkey;
    // #102: on a Need the payer is the post's author, NOT the requester — which is exactly why this
    // check belongs at the draw point instead of the route's actor.
    assertLocalSettlement(payerPubkey);
    // #143 step 4 fallout: a PULLED listing is on this board but belongs to a peer. Raw row here, so the
    // column name rather than the mapped field. The payee is the other side of the same swap as the payer.
    assertTradableHere({ originNode: post.origin_node }, isOffer ? post.author_pubkey : requesterPublicKey);
    // The one credit rule (engine/credit-unlock.ts): on a Need the helper asking is not the payer, so they read only
    // "{name} can't pay for this just now.", never the asker's reason (DESIGN-credit-unlock-offer-fable.md §1.3).
    cb.assertCanSpend(payerPubkey, finalCredits, requesterPublicKey, { insufficient: word('Insufficient balance to request this post.') });

    const buyerPublicKey = isOffer ? requesterPublicKey : post.author_pubkey;
    const sellerPublicKey = isOffer ? post.author_pubkey : requesterPublicKey;
    const buyerCallsign = isOffer ? (requester?.callsign || 'Anonymous') : (author?.callsign || 'Anonymous');
    const sellerCallsign = isOffer ? (author?.callsign || 'Anonymous') : (requester?.callsign || 'Anonymous');

    const existingReq = db.prepare(`SELECT * FROM marketplace_transactions WHERE post_id=? AND buyer_pubkey=? AND seller_pubkey=? AND status='requested'`).get(postId, buyerPublicKey, sellerPublicKey) as any;
    if (existingReq) {
        const existingTx = getMarketplaceTransaction(db, existingReq.id);
        if (existingTx) return existingTx;
    }

    const tx: MarketplaceTransaction = {
        id: crypto.randomUUID(),
        postId: post.id,
        postTitle: post.title,
        buyerPublicKey,
        buyerCallsign,
        sellerPublicKey,
        sellerCallsign,
        amount_c: finalCredits,
        hours: keptHours,
        status: 'requested',
        createdAt: new Date().toISOString()
    };

    db.prepare(`INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, amount_c, hours, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'requested', ?)`).run(tx.id, tx.postId, tx.buyerPublicKey, tx.sellerPublicKey, tx.amount_c, tx.hours ?? null, tx.createdAt);

    cb.broadcast({ type: 'transaction_requested', transaction: tx }, tradeRecipients(cb, tx));

    // A request from someone the listing's author has blocked (engine/member-blocks.ts) waits in their deals with no push:
    // it holds no Beans and carries no words of the requester's, and refusing it would tell the requester they are blocked.
    // So does the requester's next one within the hour (repeatDealPushDue).
    cb.dispatchPushNotification(
        hasBlocked(post.author_pubkey, requesterPublicKey) || !repeatDealPushDue(post.id, requesterPublicKey) ? [] : [post.author_pubkey],
        requesterPublicKey,
        isOffer ? '📩 New Request' : '🤝 Help Offered',
        `${requester?.callsign || 'A member'} ${isOffer ? 'requested' : 'offered to help with'} "${post.title}"`,
        { screen: 'post', postId: post.id, txId: tx.id },
        'marketplace',
        'market.request'
    );

    return tx;
}

/** Who pays and who is paid on a hold, and the rules the pay of a keeper of the paying enterprise falls under (Rules 5, 6). */
export interface HoldParties {
    payer: string;
    payee: string;
    isEnterprisePayer: boolean;
    isPayeeKeeper: boolean;
}

/**
 * A refusal that means the payer's Beans can't cover the hold right now (the floor, a credit line frozen, an enterprise's
 * Rules 5 and 6), as opposed to one that means the deal can't go on at all. Only the standing deal's scheduled payment asks
 * (engine/standing-deals.ts): it tries a short payer again until the period's grace ends (DESIGN-standing-deals-upfront).
 */
export function isShortRefusal(e: unknown): boolean {
    return !!(e && typeof e === 'object' && (e as any).holdShort === true);
}
const short = <E extends Error>(e: E): E => Object.assign(e, { holdShort: true });

/**
 * Whether the payer can fund `amount` now: the keeper-pay rules when the payee keeps the paying enterprise (Rules 5 and 6,
 * docs/the-commons.md §2.4, a refusal recording a deferred wage claim, as it always did), else the floor and the usable
 * floor. The one copy of these checks, for every hold (acceptPost, approvePostRequest, the standing deal's scheduled hold).
 * Every refusal it throws is a short one (isShortRefusal).
 */
function assertHoldFunded(cb: EscrowCallbacks, p: HoldParties, amount: number, opts: {
    payerName: string;
    insufficient: string;
    claim: { postId: string; transactionId?: string } | null;
    /** Who reads a refusal: the payer (or a keeper for the paying enterprise) reads the reason; anyone else does not. */
    reader: string;
}): void {
    const { balance_c: balance, floor_c: floor, usableFloor_c: uFloor } = cb.getBalance(p.payer);
    if (p.isPayeeKeeper) {
        const trow = db.prepare('SELECT earned_surplus_c FROM members WHERE public_key = ?').get(p.payer) as any;
        const earnedSurplus = Number(trow?.earned_surplus_c) || 0;
        const name = opts.payerName;

        // Rule 5: credit buys inputs, profit pays people (docs/the-commons.md §2.4).
        // An enterprise may borrow from the community to buy things. It may NOT borrow
        // from the community to pay itself. Keepers eat last: paid only while
        // balance - amount >= 0. NEVER into credit.
        if (balance - amount < 0) {
            if (opts.claim) recordDeferredWageClaim(p.payer, p.payee, amount, opts.claim.postId, opts.claim.transactionId);
            const msg = balance <= 0
                ? `${name} is in deficit and cannot borrow to pay its keepers — credit buys inputs, but keepers can only be paid from profit.`
                : `${name} cannot borrow into credit to pay its keepers — credit buys inputs, but keepers can only be paid from profit.`;
            const err: any = new Error(msg);
            err.status = 403;
            err.statusCode = 403;
            throw short(err);
        }

        // Rule 6: keeper pay is capped by EARNED SURPLUS (docs/the-commons.md §2.4).
        // A positive balance is not profit: grants, pledges and gifts raise balance
        // but cannot become wages.
        if (amount > earnedSurplus) {
            if (opts.claim) recordDeferredWageClaim(p.payer, p.payee, amount, opts.claim.postId, opts.claim.transactionId);
            const msg = `${name} has insufficient earned surplus (${formatHundredths(earnedSurplus, 'en')} Beans) to pay keeper wages (${formatHundredths(amount, 'en')} Beans) — grants and pledges cannot become wages, only genuine trading profit.`;
            const err: any = new Error(msg);
            err.status = 403;
            err.statusCode = 403;
            throw short(err);
        }
    } else {
        try {
            cb.assertCanSpend(p.payer, amount, opts.reader, { insufficient: opts.insufficient, read: { balance_c: balance, floor_c: floor, usableFloor_c: uFloor } });
        } catch (e) {
            throw short(e as Error);
        }
    }
}

/** A deal row to hold Beans for: a new one (acceptPost) or a request approved. */
export interface HoldOpening {
    txId: string;
    postId: string;
    parties: HoldParties;
    amount_c: number;
    hours?: number | null;
    memo: string;
    /** The ledger row's auth columns (an enterprise's keeper). */
    auth?: { signer: string; payload?: string };
    /** A new row to write ('insert'), or a request to move on to held ('approve'). */
    row: 'insert' | 'approve';
    createdAt: string;
    /** The listing comes off the board under this deal (one deal at a time): the words when it is no longer there. */
    takeListing: { gone: string } | null;
    /**
     * A deal on a listing priced for each one (engine/per-item.ts): which way it was taken up, on its row beside `hours` (how
     * many). Its count was lowered in the same transaction (reserveUnits) and is settled where the deal ends (settleItemDeal).
     */
    itemOption?: ItemOption | null;
}

/**
 * Hold a deal's Beans: the one copy of the hold for every door that holds (acceptPost, approvePostRequest; a standing deal
 * holds nothing, payStandingPeriod). INSIDE the caller's conservingTransaction: any throw here unwinds the row, the
 * listing and the ledger together. The payer's Beans go into the deal's own escrow account through transfer(), fee-exempt
 * (the 1.5% is taken at the release), which checks the payer's floor again; a keeper's pay comes off the enterprise's earned
 * surplus with it (Rule 6).
 */
export function openHold(cb: EscrowCallbacks, h: HoldOpening): void {
    if (h.row === 'approve') {
        const res = db.prepare(`UPDATE marketplace_transactions SET status='pending' WHERE id=? AND status='requested'`).run(h.txId);
        if (res.changes === 0) throw new Error(word('Transaction is no longer in requested state'));
    }

    if (h.takeListing) {
        // Off the board under this deal.
        const updated = db.prepare(`UPDATE posts SET status='pending', accepted_by=?, accepted_at=?, pending_transaction_id=?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id=? AND status='active'`)
            .run(h.parties.payer, h.createdAt, h.txId, h.postId);
        if (updated.changes === 0) throw new Error(h.takeListing.gone);

        db.prepare(`UPDATE marketplace_transactions SET status='rejected', completed_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE post_id=? AND id!=? AND status='requested'`)
          .run(h.postId, h.txId);
    }

    db.prepare(`INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)`).run(`escrow_${h.txId}`);

    const escrowResult = cb.transfer(h.parties.payer, `escrow_${h.txId}`, h.amount_c, h.memo, 'escrow', true, h.auth);
    if (!escrowResult) {
        throw short(new Error(h.row === 'approve'
            ? word('Failed to lock funds in escrow')
            : word('Failed to lock funds in escrow — insufficient balance or ledger error')));
    }

    if (h.parties.isPayeeKeeper) {
        db.prepare('UPDATE members SET earned_surplus_c = COALESCE(earned_surplus_c, 0) - ? WHERE public_key = ?')
            .run(h.amount_c, h.parties.payer);
    }

    if (h.row === 'insert') {
        db.prepare(`INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, amount_c, hours, status, created_at, item_option) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`)
            .run(h.txId, h.postId, h.parties.payer, h.parties.payee, h.amount_c, h.hours ?? null, h.createdAt, h.itemOption ?? null);
    }
}

/** One period of a standing deal to pay: a new row (the take-up of an Offer, every later period) or a Need's request approved. */
export interface StandingPayment {
    txId: string;
    postId: string;
    parties: HoldParties;
    standingId: string;
    periodNo: number;
    amount_c: number;
    memo: string;
    /** The ledger row's auth columns: the authorisation's signer and `standing:<id>:<n>`. */
    auth: { signer: string; payload: string };
    /** A new row to write ('insert'), or a Need's request to move on to paid ('approve'). */
    row: 'insert' | 'approve';
    paidAt: string;
    /** A one-off listing is off the board under the standing deal's latest period while it runs. */
    takeListing: boolean;
}

/**
 * Pay one period of a standing deal, at its start (DESIGN-standing-deals-upfront-fable §1): the period's row written
 * `completed` (completed_at its created_at, standing_id, period_no; the UNIQUE (standing_id, period_no) index refuses a
 * second), and ONE ledger row, transfer(payer, payee, amount, memo, 'escrow', not exempt): the one combination that takes
 * the 1.5% to the Commons, as every release does, and re-checks the payer's usable floor and the enterprise floor itself.
 * Nothing is held in trust and no escrow account is made. A refused transfer throws a short refusal (isShortRefusal).
 * INSIDE the caller's conservingTransaction: any throw unwinds the row, the listing and the ledger together. Returns what a
 * release returns, for afterRelease.
 */
export function payStandingPeriod(cb: EscrowCallbacks, p: StandingPayment): { releaseResult: any; releaseCredits: number } {
    if (p.row === 'approve') {
        // The helper's request becomes period 1, paid now; when they asked (created_at) stays as it was.
        const res = db.prepare(`UPDATE marketplace_transactions SET status='completed', completed_at=?, amount_c=?, hours=NULL, standing_id=?, period_no=?
                                WHERE id=? AND status='requested'`).run(p.paidAt, p.amount_c, p.standingId, p.periodNo, p.txId);
        if (res.changes === 0) throw new Error(word('Transaction is no longer in requested state'));
    } else {
        db.prepare(`INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, amount_c, hours, status, created_at, completed_at, standing_id, period_no)
                    VALUES (?, ?, ?, ?, ?, NULL, 'completed', ?, ?, ?, ?)`)
            .run(p.txId, p.postId, p.parties.payer, p.parties.payee, p.amount_c, p.paidAt, p.paidAt, p.standingId, p.periodNo);
    }
    if (p.takeListing) {
        // A one-off listing stays off the board under the standing deal's latest period (design §3): taken at the first,
        // moved on to each later one, back when the standing deal ends (standing-deals.ts listingBack).
        const updated = db.prepare(`UPDATE posts SET status='pending', accepted_by=?, accepted_at=COALESCE(accepted_at, ?), pending_transaction_id=?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                                    WHERE id=? AND (status='active' OR (status='pending' AND pending_transaction_id IN (SELECT id FROM marketplace_transactions WHERE standing_id = ?)))`)
            .run(p.parties.payer, p.paidAt, p.txId, p.postId, p.standingId);
        if (updated.changes === 0) throw new Error(word('Post is no longer available'));
        db.prepare(`UPDATE marketplace_transactions SET status='rejected', completed_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE post_id=? AND id!=? AND status='requested'`)
            .run(p.postId, p.txId);
    }
    // A period lowered to 0 by agreement (DESIGN-getting-paid-fable §5): its deal row only. Nothing moves, so there is no
    // Ledger row and no fee, and transfer() is never called.
    if (p.amount_c === 0) return { releaseResult: null, releaseCredits: 0 };
    const releaseResult = cb.transfer(p.parties.payer, p.parties.payee, p.amount_c, p.memo, 'escrow', false, p.auth);
    if (!releaseResult) throw short(new Error(word('Insufficient balance to accept this offer')));
    return { releaseResult, releaseCredits: p.amount_c };
}

/**
 * After a standing deal's period of 0 Beans is written (DESIGN-getting-paid-fable §5): the deal row's change, live to both
 * sides and their keepers, as a release's is. Nothing moved, so no earned surplus, no activity, no chat line and no push.
 */
export function afterZeroPeriod(cb: EscrowCallbacks, txId: string): void {
    const tx = getMarketplaceTransaction(db, txId);
    if (tx) cb.broadcast({ type: 'transaction_completed', transaction: tx }, tradeRecipients(cb, tx));
}

/** A request's deal as approvePostRequest's checks read it: a requested row, or a standing deal's next period on a Need. */
export interface RequestDeal {
    id: string;
    post_id: string;
    buyer_pubkey: string;
    seller_pubkey: string;
    amount_c: number;
}

/**
 * Every check approvePostRequest makes before it holds, once the request's row and its listing are read: the one copy, run
 * again by a standing deal's scheduled hold on a Need (`scheduled`, engine/standing-deals.ts; DESIGN-standing-deals-fable §0:
 * a scheduled hold re-runs every guard). Scheduled, the payee may be on holiday (§2.5) and a one-off listing already under
 * the standing deal is still its own. Returns who pays and who is paid; throws the refusal (isShortRefusal for one that
 * means the payer is short), or null when the caller is not the listing's author (the route's 400).
 */
export function requestHoldChecks(
    cb: EscrowCallbacks,
    row: RequestDeal,
    post: any,
    authorPublicKey: string,
    opts: { authSigner?: string; scheduled?: { standingId: string }; standing?: boolean },
): (HoldParties & { oneAtATime: boolean }) | null {
    assertNoDealOnCopy(post.shown_from_host);

    const isOffer = post.type === 'offer';
    const expectedAuthorRole = isOffer ? row.seller_pubkey : row.buyer_pubkey;
    if (expectedAuthorRole !== authorPublicKey) return null;
    if (post.hidden_by_reports_at) throw postHiddenNoNewDeal();
    assertDealRowAmount(row.amount_c, 'requested');

    // Two-person rule (docs/the-commons.md §2.3 and docs/admin-surface.md §6):
    // When an enterprise authors a Need, the acting operator approving the bid
    // must NOT be the counterparty being paid (self-dealing prevention).
    const buyerMember = db.prepare('SELECT is_treasury, paused, status, callsign FROM members WHERE public_key=?').get(row.buyer_pubkey) as any;
    const isEnterpriseNeed = !isOffer && Boolean(buyerMember?.is_treasury);
    if (isEnterpriseNeed && opts?.authSigner && opts.authSigner === row.seller_pubkey) {
        const name = buyerMember?.callsign?.trim() || 'this enterprise';
        const err: any = new Error(tr('Another keeper of {name} needs to approve this — you cannot approve a job you are being paid for.', { name }));
        err.status = 403;
        err.statusCode = 403;
        err.code = 'TWO_PERSON_RULE';
        throw err;
    }

    assertMemberActive(authorPublicKey);
    // Approving locks the requester's Beans into escrow: never on the word of a re-keyed phone's old key.
    assertNodeMember(authorPublicKey);
    if (!opts.scheduled) {
        // The yes (after assertNodeMember, so a re-keyed phone's old key keeps its own answer): a suspended author says yes to
        // nothing, and a yes holds or pays nothing for a helper who can't take it on (on an Offer the payee is the author).
        assertNotSuspended(authorPublicKey);
        if (row.seller_pubkey !== authorPublicKey) assertPayeeMayTakeOn(row.seller_pubkey);
    }
    assertNotOnHoliday(authorPublicKey);
    // A standing deal's payee may go on holiday while it runs (DESIGN-standing-deals-fable §2.5): its payer may not.
    if (opts.scheduled ? isOnHoliday(row.buyer_pubkey) : (isOnHoliday(row.buyer_pubkey) || isOnHoliday(row.seller_pubkey))) {
        throw new Error(word('Trading is paused while a member is in holiday mode.'));
    }

    const authorMember = db.prepare('SELECT is_treasury, paused, status FROM members WHERE public_key=?').get(authorPublicKey) as any;
    if (authorMember?.is_treasury) {
        if (authorMember.paused === 1) throw new Error(word('Enterprise is paused — cannot approve bids while paused'));
        if (authorMember.status === 'winding_up') throw new Error(word('Enterprise is winding up — cannot accept new orders'));
        if (authorMember.status === 'completed') throw new Error(word('Enterprise has wound up — trading closed'));
    }
    if (buyerMember?.is_treasury) {
        if (buyerMember.paused === 1) throw new Error(word('Enterprise is paused — cannot approve bids while paused'));
        if (buyerMember.status === 'winding_up') throw new Error(word('Enterprise is winding up — cannot accept new orders'));
        if (buyerMember.status === 'completed') throw new Error(word('Enterprise has wound up — trading closed'));
    }

    // #102: the approver is the post author, but the money moves from the BUYER on this row.
    assertLocalSettlement(row.buyer_pubkey);
    // #143 step 4 fallout. Checked again here and not only in `requestPost`, because a row created before
    // this guard existed — or on a listing whose author has migrated away since — reaches its draw point
    // through THIS function. The escrow is funded below either way, so this is a draw point in its own right.
    const originRow = db.prepare('SELECT origin_node FROM posts WHERE id = ?').get(row.post_id) as any;
    assertTradableHere({ originNode: originRow?.origin_node }, row.seller_pubkey);

    // Enterprise needs require an authenticated keeper signature (docs/admin-surface.md §6). Before the funding checks
    // below, not after: a keeper's pay the enterprise can't afford yet is RECORDED there as a deferred wage claim, and paid
    // later with no further step (state-engine.ts processDeferredWageClaims), so it may only be recorded on a keeper's
    // say-so. Both routes check the keeper before calling this; now the engine refuses any other caller the same way
    // (FABLE-sec-money LOW 3).
    if (isEnterpriseNeed) {
        if (!opts?.authSigner) {
            const err: any = new Error(word('Enterprise approval requires an authenticated keeper signature.'));
            err.status = 401;
            err.statusCode = 401;
            throw err;
        }
        const isKeeper = signerKeepsEnterprise(cb, opts.authSigner, row.buyer_pubkey);
        if (!isKeeper) {
            const err: any = new Error(word('Signer is not an authorized keeper of this enterprise.'));
            err.status = 403;
            err.statusCode = 403;
            throw err;
        }
    }

    const isEnterprisePayer = Boolean(buyerMember?.is_treasury);
    const isPayeeKeeper = isEnterprisePayer && Boolean(
        db.prepare('SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?')
            .get(row.buyer_pubkey, row.seller_pubkey)
    );
    // A standing deal never pays a keeper of the enterprise that pays it (DESIGN-standing-deals-fable §1.5): Rules 5 and 6
    // are a person's yes each time, not a schedule's.
    if ((opts.standing || opts.scheduled) && isPayeeKeeper) {
        throw Object.assign(new Error(standingLines.keeperPayee()), { status: 403, statusCode: 403, code: 'standing_keeper' });
    }
    const parties: HoldParties = { payer: row.buyer_pubkey, payee: row.seller_pubkey, isEnterprisePayer, isPayeeKeeper };
    // A standing deal's next period, at its payee (the helper): after every refusal that means it can't go on, before the
    // funding, so a period passed over for a suspended helper never reads as the payer being short.
    if (opts.scheduled) assertScheduledPayee(parties.payee);

    // A standing deal's period lowered to 0 (DESIGN-getting-paid-fable §5) moves nothing, so there is nothing to fund.
    if (!(opts.scheduled && row.amount_c === 0)) {
        assertHoldFunded(cb, parties, row.amount_c, {
            payerName: buyerMember?.callsign || 'This enterprise',
            insufficient: word('Buyer has insufficient balance to cover escrow'),
            claim: opts.scheduled ? null : { postId: row.post_id, transactionId: row.id },
            // The post's author says yes: on an Offer that is the seller, who never reads the buyer's reason; on a Need it
            // is the payer. A scheduled period's refusal goes to the payer.
            reader: opts.scheduled ? row.buyer_pubkey : authorPublicKey,
        });
    }

    // One deal at a time (a one-off listing, or a lendable Offer): refused here, before the escrow opens, when the listing
    // is no longer on the board, rather than by the update below, inside it (a throw there unwinds the ledger). A standing
    // deal's later period: a one-off listing it holds is still its own.
    const oneAtATime = oneDealAtATime(post);
    if (oneAtATime && post.status !== 'active' && !(opts.scheduled && listingHeldByStanding(post, opts.scheduled.standingId))) {
        throw post.lendable === 1 && post.status === 'pending' ? loanOut() : new Error(word('Post is no longer available'));
    }
    return { ...parties, oneAtATime };
}

/** A one-off listing taken off the board by one of this standing deal's periods (its raw row). */
function listingHeldByStanding(post: any, standingId: string): boolean {
    const pendingTx = post.pending_transaction_id ?? post.pendingTransactionId;
    if (post.status !== 'pending' || !pendingTx) return false;
    return !!db.prepare('SELECT 1 FROM marketplace_transactions WHERE id = ? AND standing_id = ?').get(pendingTx, standingId);
}

export function approvePostRequest(
    cb: EscrowCallbacks,
    transactionId: string,
    authorPublicKey: string,
    opts?: { authSigner?: string; standing?: StandingStart }
): MarketplaceTransaction | null {
    assertFeatureOn('escrow');
    const row = db.prepare("SELECT * FROM marketplace_transactions WHERE id=? AND status='requested'").get(transactionId) as any;
    if (!row) return null;

    const post = db.prepare(`SELECT * FROM posts WHERE id=?`).get(row.post_id) as any;
    if (!post || post.type === 'poll' || post.type === 'event' || post.type === 'knowledge') return null;

    // A standing deal on a Need (DESIGN-standing-deals-upfront-fable §1): the author pays, and signs as they approve. What
    // they signed must be this listing, this helper and its price per period; the period's Beans are what is paid. Read
    // after the checks that say the request is not this caller's to approve, as for any approval.
    assertNoDealOnCopy(post.shown_from_host);
    if ((post.type === 'offer' ? row.seller_pubkey : row.buyer_pubkey) !== authorPublicKey) return null;
    // No request waits on a listing priced for each one (requestPost refuses it, and the unit can't change under one,
    // engine/posts.ts assertPriceNotFrozen); one there all the same is never approved: its hold would not move the count.
    assertNotAskedForItems(post);
    const standing = opts?.standing
        ? checkStandingStart(cb, opts.standing, { postId: post.id, priceType: post.price_type, price: post.price_c, payer: row.buyer_pubkey, payee: row.seller_pubkey, signer: opts.authSigner })
        : null;
    const deal: RequestDeal = standing ? { ...row, amount_c: standing.auth.beansPerPeriod_c } : row;

    const parties = requestHoldChecks(cb, deal, post, authorPublicKey, { authSigner: opts?.authSigner, standing: !!standing });
    if (!parties) return null;
    const waitingBorrowers = parties.oneAtATime && post.lendable === 1
        ? db.prepare(`SELECT buyer_pubkey FROM marketplace_transactions WHERE post_id=? AND id!=? AND status='requested'`).all(post.id, row.id) as Array<{ buyer_pubkey: string }>
        : [];

    cb.ensureTransactionConversation(row.post_id, row.buyer_pubkey, row.seller_pubkey);
    if (standing) {
        // A standing deal on a Need: the author pays the helper the first period now, nothing held (design §1).
        const tx = startStanding(cb, standing, { txId: row.id, row: 'approve', post, parties, actor: authorPublicKey });
        tellWaitingBorrowers(cb, waitingBorrowers, authorPublicKey, post);
        return tx;
    }

    cb.conservingTransaction(() => {
        openHold(cb, {
            txId: row.id,
            postId: post.id,
            parties,
            amount_c: deal.amount_c,
            memo: `Escrow hold for approved deal ${row.post_id}`,
            // Only attribute authSigner when the debited account is the enterprise itself (Need listings).
            auth: (parties.isEnterprisePayer && opts?.authSigner) ? { signer: opts.authSigner } : undefined,
            row: 'approve',
            createdAt: new Date().toISOString(),
            takeListing: parties.oneAtATime ? { gone: word('Post is no longer available') } : null,
        });
    });

    const tx = getMarketplaceTransaction(db, transactionId)!;
    // The listing is now pending on everyone's board: the others get a bare doorbell to re-fetch it.
    cb.broadcast({ type: 'post_accepted', postId: post.id, transaction: tx }, tradeRecipients(cb, tx), { othersGetDoorbell: true });

    try {
        cb.injectSystemMessage(post.id, cb.SystemMessageType.ESCROW_FUNDED, {
            amount_c: deal.amount_c,
            postId: post.id,
            transactionId: row.id,
            actorPubkey: authorPublicKey,
            buyerPubkey: row.buyer_pubkey,
            sellerPubkey: row.seller_pubkey
        }, row.buyer_pubkey, row.seller_pubkey);
    } catch (e) {
        console.warn('[Marketplace] ESCROW_FUNDED system message failed:', e);
    }

    const isOffer = post.type === 'offer';
    const requesterPubkey = isOffer ? row.buyer_pubkey : row.seller_pubkey;
    cb.dispatchPushNotification(
        [requesterPubkey],
        authorPublicKey,
        '✅ Request Approved',
        `Your request for "${post.title}" was approved!`,
        { screen: 'post', postId: row.post_id, txId: row.id },
        'marketplace',
        'market.answer'
    );
    tellWaitingBorrowers(cb, waitingBorrowers, authorPublicKey, post);

    return tx;
}

export function rejectPostRequest(
    cb: EscrowCallbacks,
    transactionId: string,
    authorPublicKey: string
): MarketplaceTransaction | null {
    const row = db.prepare("SELECT * FROM marketplace_transactions WHERE id=? AND status='requested'").get(transactionId) as any;
    if (!row) return null;

    const post = db.prepare(`SELECT * FROM posts WHERE id=?`).get(row.post_id) as any;
    if (!post || post.type === 'poll' || post.type === 'event' || post.type === 'knowledge') return null;

    const isOffer = post.type === 'offer';
    const expectedAuthorRole = isOffer ? row.seller_pubkey : row.buyer_pubkey;
    if (expectedAuthorRole !== authorPublicKey) return null;
    // Closing a trade answers with the other party: a pruned account or a re-keyed phone's old key closes nothing.
    assertNodeMember(authorPublicKey);

    const res = db.prepare(`UPDATE marketplace_transactions SET status='rejected', completed_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id=? AND status='requested'`).run(transactionId);
    if (res.changes === 0) return null;
    db.prepare("UPDATE deferred_wage_claims SET status = 'cancelled' WHERE transaction_id = ? AND status = 'pending'").run(transactionId);
    
    const tx = getMarketplaceTransaction(db, transactionId)!;
    cb.broadcast({ type: 'transaction_rejected', transaction: tx }, tradeRecipients(cb, tx));

    const requesterPubkey = isOffer ? row.buyer_pubkey : row.seller_pubkey;
    cb.dispatchPushNotification(
        [requesterPubkey],
        authorPublicKey,
        '❌ Request Declined',
        `Your request for "${post.title}" was declined`,
        { screen: 'post', postId: row.post_id, txId: row.id },
        'marketplace',
        'market.answer'
    );

    return tx;
}

export function cancelPostRequest(
    cb: EscrowCallbacks,
    transactionId: string,
    requesterPublicKey: string
): MarketplaceTransaction | null {
    const row = db.prepare("SELECT * FROM marketplace_transactions WHERE id=? AND status='requested'").get(transactionId) as any;
    if (!row) return null;

    const post = db.prepare(`SELECT * FROM posts WHERE id=?`).get(row.post_id) as any;
    if (!post || post.type === 'poll' || post.type === 'event' || post.type === 'knowledge') return null;

    const isOffer = post.type === 'offer';
    const expectedRequesterRole = isOffer ? row.buyer_pubkey : row.seller_pubkey;
    if (expectedRequesterRole !== requesterPublicKey) return null;
    assertNodeMember(requesterPublicKey);

    db.prepare(`UPDATE marketplace_transactions SET status='cancelled', completed_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id=?`).run(transactionId);
    db.prepare("UPDATE deferred_wage_claims SET status = 'cancelled' WHERE transaction_id = ? AND status = 'pending'").run(transactionId);
    noteDealCancelled(row.post_id, requesterPublicKey);
    
    const tx = getMarketplaceTransaction(db, transactionId)!;
    cb.broadcast({ type: 'transaction_cancelled', transaction: tx }, tradeRecipients(cb, tx));
    return tx;
}

/** The buyer's own standing, at every door that holds their Beans for an Offer (acceptPost, a standing deal's next period). */
export function assertBuyerMayTrade(buyerPublicKey: string): void {
    assertMemberActive(buyerPublicKey);
    assertNodeMember(buyerPublicKey);
    assertNotOnHoliday(buyerPublicKey);
}

/**
 * Every check acceptPost makes of an Offer and its buyer before it holds, once the post is found and in the buyer's sight:
 * the one copy, run again by a standing deal's scheduled hold on an Offer (`scheduled`, engine/standing-deals.ts;
 * DESIGN-standing-deals-fable §0: a scheduled hold re-runs every guard acceptPost runs). Scheduled, the payee may be on
 * holiday (§2.5), and the open-deal rule is the standing deal itself. `price` works the amount out at the point acceptPost
 * always did (after the open-deal and contribution checks, so their words come first). Returns who pays and who is paid;
 * throws the refusal (isShortRefusal for one that means the payer is short).
 */
export function offerHoldChecks(
    cb: EscrowCallbacks,
    post: any,
    buyerPublicKey: string,
    price: () => number,
    opts: { authSigner?: string; scheduled?: { standingId: string }; standing?: boolean },
): HoldParties & { amount_c: number; buyerCallsign?: string } {
    assertNoDealOnCopy(post.shownFromHost);
    // A lendable Offer is asked for: the lender says yes first (requestPost, then approvePostRequest). Refused here, to anyone
    // who may see it, before anything is held, whoever they are: a member the lender has blocked is told the same words, and
    // their request waits unanswered as any blocked member's does.
    if (post.lendable) throw lendAskFirst();
    assertAccountOpen(post.authorPublicKey);
    // A take-up (the one-step buy, Pay now, an enterprise's take-up, a standing deal's start) is the buyer's yes: it holds or
    // pays nothing for a suspended seller. A standing deal's next period is not a new yes: assertScheduledPayee, below.
    if (!opts.scheduled) assertPayeeMayTakeOn(post.authorPublicKey);
    const authorMember = db.prepare('SELECT is_treasury, paused, status FROM members WHERE public_key=?').get(post.authorPublicKey) as any;
    if (authorMember?.is_treasury) {
        if (authorMember.paused === 1) throw new Error(word('Enterprise is paused — cannot transact while paused'));
        if (authorMember.status === 'winding_up') throw new Error(word('Enterprise is winding up — cannot accept new orders'));
        if (authorMember.status === 'completed') throw new Error(word('Enterprise has wound up — trading closed'));
    }
    const buyerMember = db.prepare('SELECT is_treasury, paused, status, callsign FROM members WHERE public_key=?').get(buyerPublicKey) as any;
    if (buyerMember?.is_treasury) {
        if (buyerMember.paused === 1) throw new Error(word('Enterprise is paused — cannot transact while paused'));
        if (buyerMember.status === 'winding_up') throw new Error(word('Enterprise is winding up — cannot accept new orders'));
        if (buyerMember.status === 'completed') throw new Error(word('Enterprise has wound up — trading closed'));
    }

    // NOTE: post comes from getPosts() which returns camelCase MarketplacePost.
    // Support both camelCase and snake_case for resilience across refactors.
    const audienceScope = post.audienceScope ?? (post as any).audience_scope;
    const targetGroupId = post.targetGroupId ?? (post as any).target_group_id;
    const targetPubkey = post.targetPubkey ?? (post as any).target_pubkey;
    const assignedTo = post.assignedTo ?? (post as any).assigned_to;

    if (audienceScope === 'group' && targetGroupId) {
        const isMem = db.prepare(
            "SELECT 1 FROM group_members WHERE group_id = ? AND member_pubkey = ? AND status = 'active' AND role IN ('convenor', 'member')"
        ).get(targetGroupId, buyerPublicKey);
        if (!isMem) {
            throw new Error(unauthorized(word('Must be an active member of the group to accept this offer')));
        }
    }
    if (audienceScope === 'direct') {
        const isTarget = targetPubkey === buyerPublicKey || assignedTo === buyerPublicKey;
        if (!isTarget) {
            throw new Error(unauthorized(word('This direct offer is not addressed to you')));
        }
    }
    if (post.authorPublicKey === buyerPublicKey) throw new Error(word('Cannot accept your own post'));
    // A standing deal's payee may go on holiday while it runs (DESIGN-standing-deals-fable §2.5).
    if (!opts.scheduled && isOnHoliday(post.authorPublicKey)) throw new Error(word('This member is away (holiday mode) and not trading right now.'));

    if (post.type === 'poll' || post.type === 'event' || post.type === 'knowledge') {
        // Local knowledge is a page, never a listing (DESIGN-local-knowledge-fable.md §2.3): refused by name, never read as a Need.
        throw new Error(post.type === 'event' ? 'Events cannot be requested or transacted' : post.type === 'knowledge' ? 'Local knowledge cannot be requested or transacted' : 'Polls cannot be requested or transacted');
    }

    if (post.type !== 'offer') {
        throw new Error(word('Only Offers can be 1-step accepted'));
    }

    // One open deal per member per listing: refused before the member's own checks below (a second deal's quantity, its
    // balance), which would name the wrong reason, and before the keeper-pay branch, which records a deferred wage claim as
    // it refuses. Outside conservingTransaction: a refusal is plain, never a rollback and ledger resync (and nothing between
    // here and the hold yields, so no second accept can run in between). A standing deal still running on it is one too,
    // between its periods as well (engine/standing-deals.ts); its own scheduled hold is the deal itself.
    if (!opts.scheduled) {
        const openDeal = db.prepare(`SELECT id FROM marketplace_transactions WHERE post_id=? AND buyer_pubkey=? AND status IN ('requested','pending') ORDER BY created_at DESC LIMIT 1`).get(post.id, buyerPublicKey) as { id: string } | undefined;
        if (openDeal) throw dealOpen(openDeal.id);
        const live = liveStandingOn(post.id, buyerPublicKey);
        if (live) throw dealOpen(live);
    }

    const finalCredits = price();
    assertDealAmount(finalCredits);

    // #102: a visitor's beans live on their home ledger, so this node cannot fund escrow for them.
    // Guarded here rather than only at the route because the PAYER is not always the actor.
    assertLocalSettlement(buyerPublicKey);
    // #143 step 4 fallout, and the call site the live bug came through: this is the one-step accept, so the
    // payee is always the post's author — a visitor, on a pulled listing.
    assertTradableHere(post, post.authorPublicKey);

    const isEnterprisePayer = Boolean(buyerMember?.is_treasury);

    // Two-person rule (docs/the-commons.md §2.3 and docs/admin-surface.md §6):
    // When an enterprise accepts an Offer, the acting keeper cannot accept their own personal offer on behalf of the enterprise.
    if (isEnterprisePayer && opts?.authSigner && opts.authSigner === post.authorPublicKey) {
        const name = buyerMember?.callsign?.trim() || 'this enterprise';
        const err: any = new Error(tr('Another keeper of {name} needs to approve this — you cannot approve a job you are being paid for.', { name }));
        err.status = 403;
        err.statusCode = 403;
        err.code = 'TWO_PERSON_RULE';
        throw err;
    }

    const isPayeeKeeper = isEnterprisePayer && Boolean(
        db.prepare('SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?')
            .get(buyerPublicKey, post.authorPublicKey)
    );
    // A standing deal never pays a keeper of the enterprise that pays it (DESIGN-standing-deals-fable §1.5).
    if ((opts.standing || opts.scheduled) && isPayeeKeeper) {
        throw Object.assign(new Error(standingLines.keeperPayee()), { status: 403, statusCode: 403, code: 'standing_keeper' });
    }
    const parties: HoldParties = { payer: buyerPublicKey, payee: post.authorPublicKey, isEnterprisePayer, isPayeeKeeper };
    // A standing deal's next period, at its payee (the seller), as on a Need: the same place, the same check.
    if (opts.scheduled) assertScheduledPayee(parties.payee);

    // A standing deal's period lowered to 0 (DESIGN-getting-paid-fable §5) moves nothing, so there is nothing to fund.
    if (!(opts.scheduled && finalCredits === 0)) {
        assertHoldFunded(cb, parties, finalCredits, {
            payerName: buyerMember?.callsign || 'This enterprise',
            insufficient: word('Insufficient balance to accept this offer'),
            // A listing priced for each one is refused with no claim (DESIGN-per-item-price-fable.md §4.5: nothing waits
            // unfunded against its count). A claim is paid later with no further step (state-engine.ts
            // processDeferredWageClaims), for items the count never gave up: another buyer could take and pay for them too.
            claim: opts.scheduled || isPerItem(post) ? null : { postId: post.id },
            // The buyer takes it up, or a keeper for the buying enterprise: both read the payer's own reason.
            reader: buyerPublicKey,
        });
    }
    return { ...parties, amount_c: finalCredits, buyerCallsign: buyerMember?.callsign };
}

/** The standing deal still running (any phase but ended) that `payer` has on a listing: its current period's row, or its id. */
export function liveStandingOn(postId: string, payer: string, payee?: string): string | null {
    const sd = (payee
        ? db.prepare(`SELECT id, current_tx_id FROM standing_deals WHERE post_id = ? AND payer_pubkey = ? AND payee_pubkey = ? AND phase != 'ended' LIMIT 1`).get(postId, payer, payee)
        : db.prepare(`SELECT id, current_tx_id FROM standing_deals WHERE post_id = ? AND payer_pubkey = ? AND phase != 'ended' LIMIT 1`).get(postId, payer)) as
        { id: string; current_tx_id: string | null } | undefined;
    return sd ? (sd.current_tx_id ?? sd.id) : null;
}

export function acceptPost(
    cb: EscrowCallbacks,
    postId: string,
    buyerPublicKey: string,
    hours?: number,
    opts?: {
        authSigner?: string;
        standing?: StandingStart;
        /**
         * The take-up of a listing priced for each one, raw from the body (design §3): how many (`n`, the body's `hours`
         * unread, so "3" is refused there and never read as 3), which way, and the total the buyer's screen showed.
         */
        item?: ItemTakeUpIn;
    }
): MarketplaceTransaction {
    assertFeatureOn('escrow');
    assertBuyerMayTrade(buyerPublicKey);
    const post = getPosts(db, { id: postId, status: 'active', includeAllScopes: true })[0];
    // As requestPost: a group or direct post this caller can't see is an id nobody has.
    if (!post || marketplacePostOutOfSight(post, buyerPublicKey)
        || hiddenFromCaller(post.hiddenByReportsAt, post.authorPublicKey, buyerPublicKey)) {
        // A lendable Offer that is out says so, to anyone who may see it (as requestPost).
        const out = post ? null : db.prepare("SELECT * FROM posts WHERE id = ? AND lendable = 1 AND status = 'pending' AND active = 1").get(postId) as any;
        if (out && !postOutOfSight(out, buyerPublicKey) && !hiddenFromCaller(out.hidden_by_reports_at, out.author_pubkey, buyerPublicKey)) throw loanOut();
        throw Object.assign(new Error(word('Post not found or not active')), { code: POST_GONE_CODE });
    }
    // A listing priced for each one (DESIGN-per-item-price-fable.md §4.1; engine/per-item.ts): taken up for a number of them or
    // all of them, with the total the buyer saw.
    const perItem = isPerItem(post);

    // A standing deal (DESIGN-standing-deals-upfront-fable; Marty, 10 Nov 2026): a listing priced per week or per month,
    // taken up with the payer's signed authorisation. What they signed must be this listing, its author and its price per
    // period; the first period is paid now, and the period is the deal's quantity. Without `standing` the accept is today's.
    const standing = opts?.standing
        ? checkStandingStart(cb, opts.standing, { postId: post.id, priceType: post.priceType, price: post.price_c, payer: buyerPublicKey, payee: post.authorPublicKey, signer: opts.authSigner })
        : null;

    let keptHours: number | undefined;
    let item: ItemTakeUp | null = null;
    const parties = offerHoldChecks(cb, post, buyerPublicKey, () => {
        if (standing) return standing.auth.beansPerPeriod_c;
        if (perItem) {
            // How many, which way, and what that comes to at the listing's own figures, which must be the total the buyer
            // saw (price_changed, count_refused). Never the hourly path's 0.01 fractions (F2): whole numbers only.
            item = itemTakeUpFor(post, opts?.item);
            // Still there, as the listing was read: a plain refusal, before the funding check below, so a buyer asking for
            // more than are left is told how many are, not whether they could pay for more (that check records no wage
            // claim for a listing priced for each one: offerHoldChecks). No count moves until every guard has passed; the
            // guarded write inside the hold is the authority.
            assertItemStock(post, item);
            keptHours = item.n;
            return item.amount_c;
        }
        const priceType = post.priceType || 'fixed';
        if (!isPriceUnit(priceType)) throw new Error(`Unknown price type: ${priceType}`);
        const takesQuantity = priceUnitDealKind(priceType) === 'quantity';
        if (hours != null && !isDealQuantity(hours)) throw new Error(DEAL_QUANTITY_ERROR);   // as in requestPost (F3)
        assertWeightGiven(priceType, hours);
        if (takesQuantity && !isDealQuantity(hours)) {
            throw new Error(`Must provide a valid quantity for a ${priceType} post`);
        }
        keptHours = takesQuantity ? hours : undefined;
        return takesQuantity ? dealAmountFor(post.price_c, hours!) : post.price_c;
    }, { authSigner: opts?.authSigner, standing: !!standing });
    const finalCredits = parties.amount_c;
    // A take-up that says how a listing priced for each one is taken, of one that is not (its seller changed the unit while
    // the buyer's screen was open), is refused, never paid at what it costs now; and a total the buyer's screen showed, sent
    // with any other take-up, holds it to that total too. Asked after the listing's own refusals (a copy, a Need, a loan).
    // null is none, as absent is (a body's JSON null for "no way", "no total").
    if (!perItem && opts?.item && (opts.item.option != null
        || (!standing && opts.item.expect_c != null && opts.item.expect_c !== finalCredits))) {
        throw itemTakeUpRefusal({ code: 'price_changed' });
    }
    if (standing) {
        cb.ensureTransactionConversation(post.id, buyerPublicKey, post.authorPublicKey);
        return startStanding(cb, standing, { txId: crypto.randomUUID(), row: 'insert', post, parties: { ...parties, oneAtATime: !post.repeatable }, actor: buyerPublicKey });
    }
    // (Set inside the price callback above, which the type checker does not follow.)
    const taken = item as ItemTakeUp | null;

    const tx: MarketplaceTransaction = {
        id: crypto.randomUUID(),
        postId: post.id,
        postTitle: post.title,
        buyerPublicKey,
        buyerCallsign: parties.buyerCallsign || 'Anonymous',
        sellerPublicKey: post.authorPublicKey,
        sellerCallsign: post.authorCallsign,
        amount_c: finalCredits,
        hours: keptHours,
        status: 'pending',
        createdAt: new Date().toISOString(),
        ...(taken ? { itemOption: taken.option } : {}),
    };

    cb.ensureTransactionConversation(post.id, buyerPublicKey, post.authorPublicKey);

    cb.conservingTransaction(() => {
        // The count and the Beans in one transaction (design D1): two buyers can never hold Beans for the same last one.
        if (taken) reserveUnits(post.id, post.price_c, taken, tx.createdAt);
        openHold(cb, {
            txId: tx.id,
            postId: post.id,
            parties,
            amount_c: finalCredits,
            hours: keptHours,
            memo: `Escrow hold for offer ${post.id}`,
            auth: (parties.isEnterprisePayer && opts?.authSigner) ? { signer: opts.authSigner } : undefined,
            row: 'insert',
            createdAt: tx.createdAt,
            // A listing priced for each one stays on the board under its deals: its count says what is left (D3).
            takeListing: taken ? null : !post.repeatable ? { gone: word('Post is no longer available — it is already committed to another deal') } : null,
            itemOption: taken?.option ?? null,
        });
    });
    const held = tx;

    // The listing is now pending on everyone's board: the others get a bare doorbell to re-fetch it.
    cb.broadcast({ type: 'post_accepted', postId: post.id, transaction: held }, tradeRecipients(cb, held), { othersGetDoorbell: true });

    try {
        cb.injectSystemMessage(post.id, cb.SystemMessageType.ESCROW_FUNDED, {
            amount_c: finalCredits,
            postId: post.id,
            transactionId: tx.id,
            actorPubkey: buyerPublicKey,
            buyerPubkey: buyerPublicKey,
            sellerPubkey: post.authorPublicKey,
            // A per-item deal's trust line carries how many and which way, as its push does (design §2.3).
            ...(taken ? { itemOption: taken.option, count: taken.n } : {}),
        }, buyerPublicKey, post.authorPublicKey);
    } catch (e) {
        console.warn('[Marketplace] ESCROW_FUNDED system message failed:', e);
    }

    // A 1-step accept by someone the seller has blocked (engine/member-blocks.ts) comes with no push, as their request
    // does: with the buyer's own cancel it could be repeated at will to push the seller (#1403 review). The deal itself,
    // its escrow and its SYSTEM lines are as for anyone, and the seller sees it in their deals.
    // And the buyer's next one on this listing within the hour, whoever they are (repeatDealPushDue).
    cb.dispatchPushNotification(
        hasBlocked(post.authorPublicKey, buyerPublicKey) || !repeatDealPushDue(post.id, buyerPublicKey, tx.id) ? [] : [post.authorPublicKey],
        buyerPublicKey,
        '🛒 Offer Accepted',
        // A per-item deal says how many it took, in core's words (design §2.3): 'Dana took 3 of "Solar Panels". 900 Beans are
        // held in trust.' The node writes the English, as it does for every push.
        taken
            ? perItemLines.pushTook(taken.option, tx.buyerCallsign || 'A member', taken.n, post.title, finalCredits)
            : `${tx.buyerCallsign || 'A member'} accepted "${post.title}" — ${formatHundredths(finalCredits, 'en')} Beans are now in escrow.`,
        { screen: 'post', postId: post.id, txId: tx.id },
        'marketplace',
        'market.request'
    );

    return held;
}

/**
 * A standing deal taken up (acceptPost on an Offer, approvePostRequest on a Need): its row and its first period paid to the
 * payee now, in one conservingTransaction (DESIGN-standing-deals-upfront-fable §1), then what a release does after its
 * commit, with the payee's push saying what came in. Nothing is held, so there is no escrow line and no hold's push.
 */
function startStanding(cb: EscrowCallbacks, v: CheckedStandingStart, d: {
    txId: string; row: 'insert' | 'approve'; post: any; parties: HoldParties & { oneAtATime: boolean }; actor: string;
}): MarketplaceTransaction {
    const title = String(d.post.title || '');
    const first = firstPeriodOf(v, title);
    let paid: { releaseResult: any; releaseCredits: number } | null = null;
    cb.conservingTransaction(() => {
        insertStandingDeal(v, d.txId);
        paid = payStandingPeriod(cb, {
            txId: d.txId, postId: d.post.id, parties: d.parties, standingId: v.auth.standingId, ...first,
            row: d.row, paidAt: new Date().toISOString(), takeListing: d.parties.oneAtATime,
        });
    });
    const row = db.prepare('SELECT * FROM marketplace_transactions WHERE id = ?').get(d.txId) as any;
    const payerName = (db.prepare('SELECT callsign FROM members WHERE public_key = ?').get(v.payer) as { callsign?: string } | undefined)?.callsign || 'A member';
    return afterRelease(cb, row, d.post, paid!, d.actor, {
        title: standingLines.noticeTitle(), body: standingLines.paidIn(v.auth.unit, v.auth.beansPerPeriod_c, title, payerName, 1),
    });
}

/**
 * Release a held deal to its payee (completePostTransaction). INSIDE the caller's conservingTransaction. The row goes from
 * pending to completed, exactly one row or it throws (a second release of the same deal, from any door, finds none);
 * `adjust` then runs (a deal struck for a time and confirmed for another: the top-up or the refund) and returns what is
 * released; the payee is paid that, less the 1.5% to the Commons (the one transfer here that is not fee-exempt); and the
 * listing comes off the board for good, or back on it for a repeatable one or a loan.
 */
export function releaseHeld(cb: EscrowCallbacks, row: any, post: any, opts: {
    completedAt: string;
    amount_c: number;
    authSigner?: string;
    adjust?: () => number;
}): { releaseResult: any; releaseCredits: number } {
    const updateRes = db.prepare(`UPDATE marketplace_transactions SET status = 'completed', completed_at = ? WHERE id = ? AND status = 'pending'`).run(opts.completedAt, row.id);
    if (updateRes.changes !== 1) throw new Error(word('Deal was already completed or cancelled'));

    const releaseCredits = opts.adjust ? opts.adjust() : opts.amount_c;

    // The 1.5% community fee is charged HERE — the seller receives (amount − fee), the fee goes to
    // the Commons. Holds, adjustments and refunds stay exempt; this is the one transfer where value
    // settles to a real member's account. Cross-node settlement handles its own fee separately
    // (federation-settlement-exchange.ts § commitOutboundSettlement → moveToCommons).
    const releaseResult = cb.transfer(`escrow_${row.id}`, row.seller_pubkey, releaseCredits, `Escrow payout for completed post ${row.post_id}`, 'escrow', false, opts.authSigner ? { signer: opts.authSigner } : undefined);
    if (!releaseResult) throw new Error(word('Failed to release escrow funds'));

    if (isItemDeal(row)) {
        // A per-item deal: sold, nothing goes back; the listing closes once none are left and nothing else is held on it.
        settleItemDeal(row, 'sold', opts.completedAt);
    } else if (post) {
        if (!backOnBoardAfterDeal(post)) {
            db.prepare(`UPDATE posts SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?`).run(opts.completedAt, opts.completedAt, row.post_id);
        } else {
            // Repeatable, or a loan that is back. Not a listing a prune cancelled under an open trade (adminPruneUser): it
            // stays down.
            db.prepare(`UPDATE posts SET status = 'active', accepted_by = NULL, accepted_at = NULL, pending_transaction_id = NULL, updated_at = ? WHERE id = ? AND status != 'cancelled'`).run(opts.completedAt, row.post_id);
        }
    }
    return { releaseResult, releaseCredits };
}

/**
 * After a release's commit: the enterprise's earned surplus and the sweeps (Rules 6 and 7, docs/the-commons.md §2.4), the
 * live event, the activity feed, the chat line and the payee's push. The one copy, for completePostTransaction and each
 * period a standing deal pays (engine/standing-deals.ts; `actor` 'SYSTEM' from the tick: none of it needs a signer), whose
 * push says what came in (`push`), or none (null: a period covered in its grace, told by its own notice).
 */
export function afterRelease(cb: EscrowCallbacks, row: any, post: any, released: { releaseResult: any; releaseCredits: number }, actor: string,
    push?: { title: string; body: string } | null): MarketplaceTransaction {
    const { releaseResult, releaseCredits } = released;
    // Rule 6 & 7: Earned surplus tracking, deferred wage claims, and working capital ceiling sweep (docs/the-commons.md §2.4).
    const sellerMember = db.prepare('SELECT is_treasury FROM members WHERE public_key = ?').get(row.seller_pubkey) as any;
    if (sellerMember?.is_treasury === 1) {
        const isBuyerKeeper = Boolean(
            db.prepare('SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?')
                .get(row.seller_pubkey, row.buyer_pubkey)
        );
        // Rule 6: Only genuine external sales count toward earned surplus (exclude wash trades with own keepers)
        if (!isBuyerKeeper) {
            db.prepare('UPDATE members SET earned_surplus_c = COALESCE(earned_surplus_c, 0) + ? WHERE public_key = ?')
                .run(releaseCredits, row.seller_pubkey);
        }
        // Process any deferred wage claims now that the enterprise has earned surplus and balance
        if (cb.processDeferredWageClaims) {
            cb.processDeferredWageClaims(row.seller_pubkey);
        }
        // Sweep any surplus above the working capital ceiling to Commons
        if (cb.sweepEnterpriseCeiling) {
            cb.sweepEnterpriseCeiling(row.seller_pubkey);
        }
    }

    const tx = getMarketplaceTransaction(db, row.id)!;
    // The listing's status and the members' activity feed change for everyone: a bare doorbell for the others.
    cb.broadcast({ type: 'transaction_completed', transaction: tx }, tradeRecipients(cb, tx), { othersGetDoorbell: true });
    try {
        recordActivity('trade_completed', row.seller_pubkey, row.buyer_pubkey, {
            postId: row.post_id,
            postTitle: post?.title,
            amount_c: releaseCredits,
        });
    } catch (e) {
        console.warn('[ActivityFeed] Could not record trade_completed:', e);
    }

    const netPayout = releaseCredits - (releaseResult?.fee_c ?? 0);
    try {
        cb.injectSystemMessage(row.post_id, cb.SystemMessageType.ESCROW_RELEASED, {
            amount_c: netPayout,
            grossAmount_c: releaseCredits,
            fee_c: releaseResult?.fee_c ?? 0,
            postId: row.post_id,
            transactionId: row.id,
            actorPubkey: actor,
            buyerPubkey: row.buyer_pubkey,
            sellerPubkey: row.seller_pubkey,
            txHash: releaseResult?.id
        }, row.buyer_pubkey, row.seller_pubkey);
    } catch (e) {
        console.warn('[Marketplace] ESCROW_RELEASED system message failed:', e);
    }

    if (push !== null) {
        cb.dispatchPushNotification(
            [row.seller_pubkey],
            actor,
            push?.title ?? '🎉 Deal Completed!',
            push?.body ?? `Payment of ${formatHundredths(netPayout, 'en')} Beans was released for "${post?.title || 'your post'}"`,
            { screen: 'post', postId: row.post_id, txId: row.id },
            'escrow',
            'trade.update'
        );
    }
    return tx;
}

export function completePostTransaction(
    cb: EscrowCallbacks,
    transactionId: string,
    confirmerPublicKey: string,
    finalHours?: number,
    opts?: { authSigner?: string }
): MarketplaceTransaction & { alreadyCompleted?: boolean } | null {
    const row = db.prepare("SELECT * FROM marketplace_transactions WHERE id=? AND status='pending'").get(transactionId) as any;

    if (!row) {
        const completedRow = db.prepare("SELECT * FROM marketplace_transactions WHERE id=? AND status='completed'").get(transactionId) as any;
        if (completedRow && completedRow.buyer_pubkey === confirmerPublicKey) {
            // The replay answer names the seller too.
            assertNodeMember(confirmerPublicKey);
            const existing = getMarketplaceTransaction(db, transactionId);
            if (existing) return { ...existing, alreadyCompleted: true };
        }
        return null;
    }

    if (row.buyer_pubkey !== confirmerPublicKey) return null;
    assertNodeMember(confirmerPublicKey);

    // Two-person rule (docs/the-commons.md §2.3 and docs/admin-surface.md §6):
    // When an enterprise authors a Need, the acting operator completing the deal
    // and releasing payment must NOT be the counterparty being paid, must provide an
    // authenticated keeper signature, and must be an authorized keeper of the enterprise.
    const buyerMember = db.prepare('SELECT is_treasury, callsign FROM members WHERE public_key=?').get(row.buyer_pubkey) as any;
    const isEnterpriseBuyer = Boolean(buyerMember?.is_treasury);
    if (isEnterpriseBuyer) {
        if (!opts?.authSigner) {
            const err: any = new Error(word('Enterprise completion requires an authenticated keeper signature.'));
            err.status = 401;
            err.statusCode = 401;
            throw err;
        }
        const isKeeper = signerKeepsEnterprise(cb, opts.authSigner, row.buyer_pubkey);
        if (!isKeeper) {
            const err: any = new Error(word('Signer is not an authorized keeper of this enterprise.'));
            err.status = 403;
            err.statusCode = 403;
            throw err;
        }
        if (opts.authSigner === row.seller_pubkey) {
            const name = buyerMember?.callsign?.trim() || 'this enterprise';
            const err: any = new Error(tr('Another keeper of {name} needs to complete this — you cannot complete a job you are being paid for.', { name }));
            err.status = 403;
            err.statusCode = 403;
            err.code = 'TWO_PERSON_RULE';
            throw err;
        }

        const isPayeeKeeper = Boolean(
            db.prepare('SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?')
                .get(row.buyer_pubkey, row.seller_pubkey)
        );
        const trow = db.prepare('SELECT paused FROM members WHERE public_key = ?').get(row.buyer_pubkey) as any;
        if (trow?.paused === 1 && isPayeeKeeper) {
            const err: any = new Error(word('Enterprise is paused — wage payments to keepers cannot be made while paused.'));
            err.status = 403;
            err.statusCode = 403;
            throw err;
        }
    }

    const post = db.prepare(`SELECT * FROM posts WHERE id=?`).get(row.post_id) as any;
    if (post && (post.type === 'poll' || post.type === 'event' || post.type === 'knowledge')) return null;
    // A per-item deal pays what it holds (design D5): never re-rated, so a buyer can't "confirm 1" on a deal for 5. A final
    // quantity other than its own is refused, in words that say what to do instead; its own, or none, releases the hold.
    const itemDeal = isItemDeal(row);
    if (itemDeal && finalHours != null && finalHours !== Number(row.hours)) {
        throw itemTakeUpRefusal({ code: 'deal_count_fixed', count: Number(row.hours) });
    }
    // The rate is the one the deal was struck at: this row's own credits for its own hours, both written when the deal
    // was asked for or accepted (requestPost, acceptPost), and nowhere else. Never the listing's live price: its author
    // could change that after the escrow was funded, and the buyer was then topped up at the new rate, or the helper paid
    // at it (FABLE-sec-money MEDIUM 2). A row with no hours (a fixed price, or an old row that never stored them) pays what
    // it holds, whatever hours are confirmed.
    const bookedHours = Number(row.hours);
    // A loan for one fee (a Free loan included) keeps its days on the deal to say when it is due back, not to price it: it
    // pays what it holds, whatever days are confirmed, as every deal on a fixed price does. The listing's price and its
    // lending hold while the deal is open (engine/posts.ts assertPriceNotFrozen, lendColumnsOnEdit), so what they say
    // here is what the deal was struck under.
    const postPriceType = post?.price_type || 'fixed';
    const isHourly = Number.isFinite(bookedHours) && bookedHours > 0 && !itemDeal && priceUnitTakesQuantity(postPriceType);

    // A final quantity that is given and isn't a finite one in range is refused, not ignored, on a fixed deal as on an
    // hourly one: Infinity (F6), and a negative, 0 or text, which used to pay the booked hours (F3). None given pays them.
    if (finalHours != null && !isDealQuantity(finalHours)) {
        throw new Error(DEAL_QUANTITY_ERROR.replace(/^The quantity/, 'The final quantity'));
    }
    assertDealRowAmount(row.amount_c, 'pending');
    const unitNoun = (pt: PriceUnit): string => {
        switch (pt) {
            case 'hourly': return 'hours';
            case 'daily': return 'days';
            case 'weekly': return 'weeks';
            case 'monthly': return 'months';
            case 'yearly': return 'years';
            case 'per_kg': return 'kilos';
            case 'fixed':
            case 'each':
                return 'units';
            default: {
                const _exhaustive: never = pt;
                return _exhaustive;
            }
        }
    };
    const units = isPriceUnit(postPriceType) ? unitNoun(postPriceType) : 'units';
    // Each refusal below names the way out that works in the only states that reach it (#1445 re-review, measured):
    // a booked quantity outside 0.01–10000 is itself refused as a final quantity, and neither app can confirm a per-unit
    // deal with none, so only the cancel works there; a row whose credits were set near the largest number by hand can't
    // be completed or cancelled (its escrow holds what was really paid), and only a moderator's removal clears it.
    let releaseCredits = row.amount_c;
    if (isHourly && typeof finalHours === 'number' && Number.isFinite(finalHours) && finalHours > 0 && finalHours !== bookedHours) {
        // The rate must be one the row really holds (#1445 review, BLOCKING 2): its booked quantity a real one (a row from
        // before POST_HOURS_MIN, or written by hand, may hold 5e-324, and then credits / hours had rounded to a whole
        // number of Beans, or to 0), the rate finite, and the rate times the booked quantity the credits again. Otherwise
        // nothing is paid at it: a wrong amount would move for good.
        // Whole hundredths: what was held times the confirmed quantity over the booked one, truncated once (the buyer keeps
        // a part below a hundredth). Both quantities counted in hundredths of a unit, so nothing here is a float.
        if (!isDealQuantity(bookedHours)) {
            throw new Error(`This deal's rate per ${units.replace(/s$/, '')} can't be worked out from what it holds, so nothing has moved. `
                + 'Cancel the deal, and the Beans held for it go back.');
        }
        // A product past what a number holds exactly (a hand-edited row near the largest amount) is no amount at all: NaN,
        // so the refusal below says what happened, never shareOf's RangeError surfacing as "Escrow release failed".
        const confirmed = quantityHundredths(finalHours);
        releaseCredits = Number.isSafeInteger(row.amount_c * confirmed) ? shareOf(row.amount_c, confirmed, quantityHundredths(bookedHours)) : NaN;
    }
    // A row whose rate times the confirmed hours is more than any number can hold (a hand-edited row's credits near the
    // largest number). Its escrow holds what was really paid, which can't cover what the row says, so a cancel is refused
    // as well (measured in test-money-followups, #1445 re-review): the words say it can be neither completed nor cancelled,
    // and that a moderator's removal of the listing clears it and the Beans held go back to whoever paid them (sync check
    // F2). Nothing moves here.
    if (!isBeanAmount(releaseCredits)) {
        throw new Error(`Paying for ${finalHours} ${units} at this deal's rate comes to more Beans than one payment can carry, so nothing has moved. `
            + "This deal holds an amount the Beans held for it can't cover, so it can't be completed or cancelled. "
            + 'Ask a moderator to remove the listing to clear it: the Beans held for it go back to whoever paid them.');
    }

    const completedAt = new Date().toISOString();
    let released: { releaseResult: any; releaseCredits: number } = { releaseResult: null, releaseCredits };

    cb.conservingTransaction(() => {
        released = releaseHeld(cb, row, post, {
            completedAt,
            amount_c: releaseCredits,
            authSigner: opts?.authSigner,
            adjust: !(isHourly && releaseCredits !== row.amount_c) ? undefined : () => {
                const diff = releaseCredits - row.amount_c;
                if (diff > 0) {
                    const buyerMember = db.prepare('SELECT is_treasury, callsign FROM members WHERE public_key=?').get(row.buyer_pubkey) as any;
                    const isEnterprisePayer = Boolean(buyerMember?.is_treasury);
                    const isPayeeKeeper = isEnterprisePayer && Boolean(
                        db.prepare('SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?')
                            .get(row.buyer_pubkey, row.seller_pubkey)
                    );
                    const { balance_c: balance, floor_c: floor, usableFloor_c: uFloor } = cb.getBalance(row.buyer_pubkey);
                    if (isPayeeKeeper) {
                        const trow = db.prepare('SELECT earned_surplus_c FROM members WHERE public_key = ?').get(row.buyer_pubkey) as any;
                        const earnedSurplus = Number(trow?.earned_surplus_c) || 0;
                        if (balance - diff < 0 || diff > earnedSurplus) {
                            // Extra hours cannot be funded from balance or earned surplus.
                            // Record deferred wage claim for the difference (diff), release the base hold
                            // (row.amount_c) already secured in escrow to the keeper, and avoid stranding funds.
                            recordDeferredWageClaim(row.buyer_pubkey, row.seller_pubkey, diff, row.post_id, transactionId);
                            releaseCredits = row.amount_c;
                        } else {
                            db.prepare('UPDATE members SET earned_surplus_c = COALESCE(earned_surplus_c, 0) - ? WHERE public_key = ?')
                                .run(diff, row.buyer_pubkey);
                            // THROW, don't ignore. The release below pays the seller `releaseCredits`, which is
                            // the base hold PLUS this top-up. If the top-up silently fails the escrow is short by
                            // `diff` and the seller is paid beans that were never held — the escrow ends at -diff
                            // and the node stops summing to zero. We are inside the enclosing conservingTransaction,
                            // so a throw unwinds the status update, the earned_surplus debit and the ledger together.
                            const toppedUp = cb.transfer(row.buyer_pubkey, `escrow_${row.id}`, diff, `Adjust escrow for ${finalHours} hours`, 'escrow', true, opts?.authSigner ? { signer: opts.authSigner } : undefined);
                            if (!toppedUp) throw new Error(word('Failed to top up escrow for the extra hours'));
                        }
                    } else {
                        cb.assertCanSpend(row.buyer_pubkey, diff, confirmerPublicKey === row.seller_pubkey ? row.seller_pubkey : row.buyer_pubkey,
                            { insufficient: word('Insufficient balance to cover extra hours'), read: { balance_c: balance, floor_c: floor, usableFloor_c: uFloor } });
                        // Same reasoning as the keeper branch above: an ignored failure here pays the seller out
                        // of an escrow that never received the top-up. The floor checks on the two lines above
                        // are a pre-flight, not the authority — `transfer()` re-checks and can still refuse.
                        const toppedUp = cb.transfer(row.buyer_pubkey, `escrow_${row.id}`, diff, `Adjust escrow for ${finalHours} hours`, 'escrow', true, opts?.authSigner ? { signer: opts.authSigner } : undefined);
                        if (!toppedUp) throw new Error(word('Failed to top up escrow for the extra hours'));
                    }
                } else if (diff < 0) {
                    const buyerMember = db.prepare('SELECT is_treasury FROM members WHERE public_key=?').get(row.buyer_pubkey) as any;
                    const isEnterprisePayer = Boolean(buyerMember?.is_treasury);
                    const isPayeeKeeper = isEnterprisePayer && Boolean(
                        db.prepare('SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?')
                            .get(row.buyer_pubkey, row.seller_pubkey)
                    );
                    if (isPayeeKeeper) {
                        db.prepare('UPDATE members SET earned_surplus_c = COALESCE(earned_surplus_c, 0) + ? WHERE public_key = ?')
                            .run(Math.abs(diff), row.buyer_pubkey);
                    }
                    // The mirror case, and it was ignored too: fewer hours than booked, so the unearned part goes back
                    // to the buyer before the rest is released. A silent failure here strands `|diff|` in an escrow
                    // that the release then closes, and the buyer never sees their change.
                    const refunded = cb.transfer(`escrow_${row.id}`, row.buyer_pubkey, Math.abs(diff), `Refund unearned escrow for ${finalHours} hours`, 'escrow', true, opts?.authSigner ? { signer: opts.authSigner } : undefined);
                    if (!refunded) throw new Error(word('Failed to refund the unearned escrow hours'));
                }
                db.prepare(`UPDATE marketplace_transactions SET amount_c=?, hours=? WHERE id=?`).run(releaseCredits, finalHours, transactionId);
                return releaseCredits;
            },
        });
    });

    return afterRelease(cb, row, post, released, confirmerPublicKey);
}

export function cancelPostTransaction(
    cb: EscrowCallbacks,
    transactionId: string,
    cancellerPublicKey: string
): MarketplaceTransaction | null {
    const row = db.prepare("SELECT * FROM marketplace_transactions WHERE id=? AND status='pending'").get(transactionId) as any;
    if (!row) return null;
    if (row.buyer_pubkey !== cancellerPublicKey && row.seller_pubkey !== cancellerPublicKey) return null;
    assertNodeMember(cancellerPublicKey);
    assertDealRowAmount(row.amount_c, 'pending');

    const post = db.prepare(`SELECT * FROM posts WHERE id=?`).get(row.post_id) as any;
    if (post && (post.type === 'poll' || post.type === 'event' || post.type === 'knowledge')) return null;
    const completedAt = new Date().toISOString();

    cb.conservingTransaction(() => {
        const updateRes = db.prepare(`UPDATE marketplace_transactions SET status = 'cancelled', completed_at = ? WHERE id = ? AND status = 'pending'`).run(completedAt, transactionId);
        if (updateRes.changes === 0) throw new Error(word('Deal was already completed or cancelled'));

        const refundResult = cb.transfer(`escrow_${row.id}`, row.buyer_pubkey, row.amount_c, `Escrow refund for cancelled post ${row.post_id}`, 'escrow', true);
        if (!refundResult) throw new Error(word('Failed to refund escrow funds'));

        const buyerMember = db.prepare('SELECT is_treasury FROM members WHERE public_key=?').get(row.buyer_pubkey) as any;
        if (buyerMember?.is_treasury === 1) {
            // Cancel any pending deferred wage claim associated with this transaction
            db.prepare("UPDATE deferred_wage_claims SET status = 'cancelled' WHERE transaction_id = ? AND status = 'pending'")
                .run(transactionId);
            const isPayeeKeeper = Boolean(
                db.prepare('SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?')
                    .get(row.buyer_pubkey, row.seller_pubkey)
            );
            if (isPayeeKeeper) {
                db.prepare('UPDATE members SET earned_surplus_c = COALESCE(earned_surplus_c, 0) + ? WHERE public_key = ?')
                    .run(row.amount_c, row.buyer_pubkey);
            }
        }

        if (isItemDeal(row)) {
            // A per-item deal: its count goes back, and the listing's status stays as it is (a paused one stays paused).
            settleItemDeal(row, 'returned', completedAt);
        } else if (post) {
            // Back on the board, unless a prune cancelled the listing under this trade (adminPruneUser leaves its
            // open trades for the other party to close): a pruned member's listing stays down.
            db.prepare(`UPDATE posts SET status = 'active', accepted_by = NULL, accepted_at = NULL, pending_transaction_id = NULL, updated_at = ? WHERE id = ? AND status != 'cancelled'`).run(completedAt, row.post_id);
        }
    });

    const tx = getMarketplaceTransaction(db, transactionId)!;
    // The listing is back to active on everyone's board: a bare doorbell for the others.
    cb.broadcast({ type: 'transaction_cancelled', transaction: tx }, tradeRecipients(cb, tx), { othersGetDoorbell: true });

    try {
        cb.injectSystemMessage(row.post_id, cb.SystemMessageType.ESCROW_CANCELLED, {
            amount_c: row.amount_c,
            postId: row.post_id,
            transactionId: row.id,
            actorPubkey: cancellerPublicKey,
            buyerPubkey: row.buyer_pubkey,
            sellerPubkey: row.seller_pubkey
        }, row.buyer_pubkey, row.seller_pubkey);
    } catch (e) {
        console.warn('[Marketplace] ESCROW_CANCELLED system message failed:', e);
    }

    const otherParty = cancellerPublicKey === row.buyer_pubkey ? row.seller_pubkey : row.buyer_pubkey;
    // The buyer's cancel tells a seller who has blocked them nothing, as their accept didn't (#1403 review): the deal is
    // back on the seller's board, refunded, with its SYSTEM line in their chat. A seller's cancel always tells the buyer.
    // Nor a buyer's cancel of a deal that started with no push (repeatDealPushDue).
    const silenced = cancellerPublicKey === row.buyer_pubkey && (hasBlocked(row.seller_pubkey, row.buyer_pubkey) || quietDeals.has(row.id));
    quietDeals.delete(row.id);
    if (cancellerPublicKey === row.buyer_pubkey) noteDealCancelled(row.post_id, row.buyer_pubkey);
    cb.dispatchPushNotification(
        silenced ? [] : [otherParty],
        cancellerPublicKey,
        '🚫 Deal Cancelled',
        `Deal for "${post?.title || 'the post'}" was cancelled — escrow funds refunded.`,
        { screen: 'post', postId: row.post_id, txId: row.id },
        'escrow',
        'trade.update'
    );

    return tx;
}

export type EscrowDisputeAction = 'release_to_seller' | 'refund_to_buyer' | 'split';

/**
 * An admin may not arbitrate a dispute they are a party to: the buyer, the seller, or a keeper of an
 * enterprise that is either. The password cannot show which owner is acting, so it is refused when an owner
 * is a party — another admin resolves it from their own signed-in session. An owner whose key waits on a re-key code,
 * or whose role a suspension holds aside, is one (node-roles heldPrivilegedRole; the deciding review of #1992 and its
 * confirmation, NB 1): the password may be theirs.
 */
function assertNotPartyToDispute(row: { buyer_pubkey: string; seller_pubkey: string }, adminSigner: string): void {
    const parties = new Set<string>([row.buyer_pubkey, row.seller_pubkey]);
    for (const side of [row.buyer_pubkey, row.seller_pubkey]) {
        const keepers = db.prepare('SELECT member_pubkey FROM treasury_operators WHERE treasury_pubkey = ?').all(side) as { member_pubkey: string }[];
        for (const k of keepers) parties.add(k.member_pubkey);
    }
    const refuse = (message: string) => {
        const err: any = new Error(message);
        err.status = 403;
        throw err;
    };
    if (parties.has(adminSigner)) {
        refuse('You are a party to this dispute (the buyer, the seller, or a keeper of one of them), so you cannot resolve it. Ask another admin to do this');
    }
    if (adminSigner === 'owner:password' && [...parties].some(pk => heldPrivilegedRole(pk) === 'owner')) {
        refuse('An owner is a party to this dispute, and the password cannot show which owner is acting. Another admin must resolve it from their own signed-in session');
    }
}

export function resolveEscrowDispute(
    cb: EscrowCallbacks,
    transactionId: string,
    action: EscrowDisputeAction,
    adminSigner: string,
    opts?: { reason?: string }
): MarketplaceTransaction {
    if (!['release_to_seller', 'refund_to_buyer', 'split'].includes(action)) {
        throw new Error("Invalid dispute resolution action. Must be 'release_to_seller', 'refund_to_buyer', or 'split'.");
    }

    if (!adminSigner || typeof adminSigner !== 'string' || !adminSigner.trim()) {
        throw new Error('Missing admin authSigner for escrow dispute resolution');
    }

    const row = db.prepare("SELECT * FROM marketplace_transactions WHERE id=? AND status='pending'").get(transactionId) as any;
    if (!row) {
        throw new Error('Transaction not found or not in pending escrow');
    }
    assertDealRowAmount(row.amount_c, 'pending');

    assertNotPartyToDispute(row, adminSigner.trim());

    const post = db.prepare('SELECT * FROM posts WHERE id=?').get(row.post_id) as any;
    const authSigner = adminSigner.trim();
    const completedAt = new Date().toISOString();
    const reasonText = opts?.reason ? ` (Reason: ${opts.reason})` : '';
    // Members read who ruled in words; the signer itself stays on the audit columns (dispute_resolved_by,
    // the ledger rows' auth_signer) and never reaches a memo, a chat line or a push.
    const resolverName = adminActorName(authSigner);

    const buyerMember = db.prepare('SELECT is_treasury, callsign FROM members WHERE public_key=?').get(row.buyer_pubkey) as any;
    const sellerMember = db.prepare('SELECT is_treasury, callsign FROM members WHERE public_key=?').get(row.seller_pubkey) as any;

    let buyerShare = 0;
    let sellerShare = 0;

    if (action === 'release_to_seller') {
        sellerShare = row.amount_c;
    } else if (action === 'refund_to_buyer') {
        buyerShare = row.amount_c;
    } else if (action === 'split') {
        // Whole hundredths (core halves): the buyer's half truncated, the seller's the rest, so the two always drain the
        // escrow exactly: 1235 → 617 + 618, 1 → 0 + 1. Never a second rounding that could pay out what nobody put in.
        [buyerShare, sellerShare] = halves(row.amount_c);
    }

    cb.conservingTransaction(() => {
        const updateStatus = action === 'refund_to_buyer' ? 'cancelled' : 'completed';
        const updateRes = db.prepare(`
            UPDATE marketplace_transactions
            SET status = ?, completed_at = ?, dispute_resolution = ?, dispute_resolved_at = ?, dispute_resolved_by = ?
            WHERE id = ? AND status = 'pending'
        `).run(updateStatus, completedAt, action, completedAt, authSigner, transactionId);

        if (updateRes.changes === 0) {
            throw new Error('Transaction is no longer in pending state');
        }

        // Ledger transfers carrying auth_signer
        if (action === 'release_to_seller') {
            const releaseResult = cb.transfer(
                `escrow_${row.id}`,
                row.seller_pubkey,
                sellerShare,
                `Dispute arbitrated by ${resolverName}: released to seller for ${row.post_id}${reasonText}`,
                'escrow',
                false,
                { signer: authSigner }
            );
            if (!releaseResult) throw new Error('Failed to release escrow funds to seller');

            if (sellerMember?.is_treasury === 1) {
                const isBuyerKeeper = Boolean(
                    db.prepare('SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?')
                        .get(row.seller_pubkey, row.buyer_pubkey)
                );
                if (!isBuyerKeeper) {
                    db.prepare('UPDATE members SET earned_surplus_c = COALESCE(earned_surplus_c, 0) + ? WHERE public_key = ?')
                        .run(sellerShare, row.seller_pubkey);
                }
            }

            if (isItemDeal(row)) {
                // A per-item deal, released by the ruling: sold, as completePostTransaction's release is.
                settleItemDeal(row, 'sold', completedAt);
            } else if (post && !backOnBoardAfterDeal(post)) {
                db.prepare(`UPDATE posts SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?`).run(completedAt, completedAt, row.post_id);
            } else if (post) {
                // Repeatable, or a loan. Not a listing a prune cancelled under this deal, as in completePostTransaction: it
                // stays down.
                db.prepare(`UPDATE posts SET status = 'active', accepted_by = NULL, accepted_at = NULL, pending_transaction_id = NULL, updated_at = ? WHERE id = ? AND status != 'cancelled'`).run(completedAt, row.post_id);
            }
        } else if (action === 'refund_to_buyer') {
            const refundResult = cb.transfer(
                `escrow_${row.id}`,
                row.buyer_pubkey,
                buyerShare,
                `Dispute arbitrated by ${resolverName}: refunded to buyer for ${row.post_id}${reasonText}`,
                'escrow',
                true,
                { signer: authSigner }
            );
            if (!refundResult) throw new Error('Failed to refund escrow funds to buyer');

            if (buyerMember?.is_treasury === 1) {
                db.prepare("UPDATE deferred_wage_claims SET status = 'cancelled' WHERE transaction_id = ? AND status = 'pending'")
                    .run(transactionId);
                const isPayeeKeeper = Boolean(
                    db.prepare('SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?')
                        .get(row.buyer_pubkey, row.seller_pubkey)
                );
                if (isPayeeKeeper) {
                    db.prepare('UPDATE members SET earned_surplus_c = COALESCE(earned_surplus_c, 0) + ? WHERE public_key = ?')
                        .run(row.amount_c, row.buyer_pubkey);
                }
            }

            if (isItemDeal(row)) {
                // A per-item deal, refunded by the ruling: its count goes back, as a cancel's does; the status stays.
                settleItemDeal(row, 'returned', completedAt);
            } else if (post) {
                // Back on the board, unless a prune cancelled the listing under this deal (as in cancelPostTransaction): a
                // removed member's listing stays down when an admin refunds the buyer.
                db.prepare(`UPDATE posts SET status = 'active', accepted_by = NULL, accepted_at = NULL, pending_transaction_id = NULL, updated_at = ? WHERE id = ? AND status != 'cancelled'`).run(completedAt, row.post_id);
            }
        } else if (action === 'split') {
            // Buyer refund half (fee-exempt)
            if (buyerShare > 0) {
                const refundRes = cb.transfer(
                    `escrow_${row.id}`,
                    row.buyer_pubkey,
                    buyerShare,
                    `Dispute arbitrated by ${resolverName}: 50% split refund to buyer for ${row.post_id}${reasonText}`,
                    'escrow',
                    true,
                    { signer: authSigner }
                );
                if (!refundRes) throw new Error('Failed to execute buyer refund half of split');
            }

            // Seller payout half (standard fee)
            if (sellerShare > 0) {
                const payoutRes = cb.transfer(
                    `escrow_${row.id}`,
                    row.seller_pubkey,
                    sellerShare,
                    `Dispute arbitrated by ${resolverName}: 50% split payout to seller for ${row.post_id}${reasonText}`,
                    'escrow',
                    false,
                    { signer: authSigner }
                );
                if (!payoutRes) throw new Error('Failed to execute seller payout half of split');

                if (sellerMember?.is_treasury === 1) {
                    const isBuyerKeeper = Boolean(
                        db.prepare('SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?')
                            .get(row.seller_pubkey, row.buyer_pubkey)
                    );
                    if (!isBuyerKeeper) {
                        db.prepare('UPDATE members SET earned_surplus_c = COALESCE(earned_surplus_c, 0) + ? WHERE public_key = ?')
                            .run(sellerShare, row.seller_pubkey);
                    }
                }
            }

            if (buyerMember?.is_treasury === 1) {
                db.prepare("UPDATE deferred_wage_claims SET status = 'cancelled' WHERE transaction_id = ? AND status = 'pending'")
                    .run(transactionId);
                const isPayeeKeeper = Boolean(
                    db.prepare('SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?')
                        .get(row.buyer_pubkey, row.seller_pubkey)
                );
                if (isPayeeKeeper) {
                    db.prepare('UPDATE members SET earned_surplus_c = COALESCE(earned_surplus_c, 0) + ? WHERE public_key = ?')
                        .run(buyerShare, row.buyer_pubkey);
                }
            }

            if (isItemDeal(row)) {
                // A per-item deal, split by the ruling: the items went (sold), and nothing comes back to the count.
                settleItemDeal(row, 'sold', completedAt);
            } else if (post && !backOnBoardAfterDeal(post)) {
                db.prepare(`UPDATE posts SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ?`).run(completedAt, completedAt, row.post_id);
            } else if (post) {
                // Repeatable, or a loan. Not a listing a prune cancelled under this deal, as in completePostTransaction: it
                // stays down.
                db.prepare(`UPDATE posts SET status = 'active', accepted_by = NULL, accepted_at = NULL, pending_transaction_id = NULL, updated_at = ? WHERE id = ? AND status != 'cancelled'`).run(completedAt, row.post_id);
            }
        }
    });

    // Wage claims and ceiling sweep executed outside conservingTransaction to prevent nested transactions
    if (sellerMember?.is_treasury === 1 && (action === 'release_to_seller' || (action === 'split' && sellerShare > 0))) {
        if (cb.processDeferredWageClaims) cb.processDeferredWageClaims(row.seller_pubkey);
        if (cb.sweepEnterpriseCeiling) cb.sweepEnterpriseCeiling(row.seller_pubkey);
    }

    const tx = getMarketplaceTransaction(db, transactionId)!;
    // The parties and the admin who ruled get the ruling; the listing and the activity feed change for everyone
    // else, who get a bare doorbell (other admins' dispute lists re-fetch on it too).
    const disputeRecipients = tradeRecipients(cb, tx);
    if (authSigner && !disputeRecipients.includes(authSigner)) disputeRecipients.push(authSigner);
    // The ruling names who ruled in words: the parties' sockets never carry the admin's key or 'owner:password'.
    cb.broadcast({ type: 'dispute_resolved', transactionId, action, resolvedBy: resolverName, transaction: tx }, disputeRecipients, { othersGetDoorbell: true });

    // Public record on both parties' activity views
    try {
        recordActivity('dispute_resolved', authSigner, row.buyer_pubkey, {
            postId: row.post_id,
            postTitle: post?.title,
            transactionId: row.id,
            resolution: action,
            amount_c: row.amount_c,
            counterpartyPubkey: row.seller_pubkey,
            counterpartyCallsign: sellerMember?.callsign || 'counterparty',
            role: 'buyer',
            authSigner,
            reason: opts?.reason
        });
        recordActivity('dispute_resolved', authSigner, row.seller_pubkey, {
            postId: row.post_id,
            postTitle: post?.title,
            transactionId: row.id,
            resolution: action,
            amount_c: row.amount_c,
            counterpartyPubkey: row.buyer_pubkey,
            counterpartyCallsign: buyerMember?.callsign || 'counterparty',
            role: 'seller',
            authSigner,
            reason: opts?.reason
        });
    } catch (e) {
        console.warn('[ActivityFeed] Could not record dispute_resolved:', e);
    }

    // Chat context system message
    try {
        cb.injectSystemMessage(row.post_id, cb.SystemMessageType.ESCROW_DISPUTE_RESOLVED, {
            postId: row.post_id,
            transactionId: row.id,
            resolution: action,
            amount_c: row.amount_c,
            resolvedByName: resolverName,
            buyerPubkey: row.buyer_pubkey,
            sellerPubkey: row.seller_pubkey,
            reason: opts?.reason
        }, row.buyer_pubkey, row.seller_pubkey);
    } catch (e) {
        console.warn('[Marketplace] ESCROW_DISPUTE_RESOLVED system message failed:', e);
    }

    // Push notification to both parties
    const actionLabel = action === 'release_to_seller'
        ? 'released to seller'
        : action === 'refund_to_buyer'
        ? 'refunded to buyer'
        : 'split 50/50';

    cb.dispatchPushNotification(
        [row.buyer_pubkey, row.seller_pubkey],
        authSigner,
        '⚖️ Escrow Dispute Resolved',
        `Dispute arbitrated by ${resolverName}: ${actionLabel} for "${post?.title || 'deal'}"`,
        { screen: 'post', postId: row.post_id, txId: row.id },
        'escrow',
        'trade.update'
    );

    return tx;
}
