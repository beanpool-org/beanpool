/**
 * A take-up of an Offer priced for each one and its release, in one request (DESIGN-stall-consignment-fable.md §6): an
 * enterprise's take-up of a member's Offer by one keeper's tap (POST /api/treasury/:treasury/take-up, slice 1,
 * routes/treasury.ts) and a member's Pay now at the table (POST /api/marketplace/posts/pay-now, slice 6,
 * routes/marketplace.ts). One copy of the flow, so both doors read the listing, refuse, hold, record their retry id and
 * release the same way, and answer every refusal as the accept route does.
 *
 * Every refusal is answered before anything is written and outside any ledger transaction. The engine does the rest, and
 * nothing of it is repeated here: the two-person rule, Rules 5 and 6, the payer's room, the count, one open deal, holiday,
 * paused, wound up, a copy, a loan, the payer's own listing (engine/escrow.ts acceptPost, completePostTransaction).
 */
import { acceptPost, completePostTransaction, getMarketplaceTransaction } from '../state-engine.js';
import { db } from '../db/db.js';
import { LEND_ASK_FIRST_CODE, POST_GONE_CODE } from '../engine/escrow.js';
import { marketplacePostOutOfSight } from '../engine/post-sight.js';
import { priorAnswer, recordAnswer, type MoneyRequest } from '../engine/money-requests.js';
import { answerPotPaused } from '../engine/audit.js';
import { creditRefusalFields, respondSettlementAware, SETTLEMENT_REFUSED_CODE } from '../federation-settlement.js';
import { respondCopyNoDeal, respondDealOpen, respondItemTakeUpRefusal } from './deal-refusals.js';
import { isServerFault, memberErrorText, SERVER_FAULT_TEXT } from './member-error-text.js';
import { isPerItem, word } from '@beanpool/core';
import { getPosts, type MarketplaceTransaction } from '@beanpool/engine';

/** What a door's request id records (engine/money-requests.ts): the deal it made. */
type TakeUpAnswer = { transactionId: string };

/** One door's own: who pays and who signed, its retry id, and its words and codes. */
export interface TakeUpDoor {
    /** Who pays: the enterprise (slice 1) or the member themselves (Pay now). The deal's buyer, and who releases it. */
    payer: string;
    /** Who signed the request: the keeper, or the member. The engine's auth signer on the hold and on the release. */
    signer: string;
    /** The accept route's own fields, each passed to the engine unread. */
    postId: string;
    hours: unknown;
    itemOption: unknown;
    expect_c: unknown;
    /**
     * The door's retry id (moneyRequestOf, with the door's own route named where the door is), or undefined when the body
     * carries none. Called here, so an id that isn't one is answered as every other refusal is.
     */
    requestOf: () => MoneyRequest | undefined;
    /** Anything but an Offer priced for each one, refused before the engine is called. */
    eachOnly: { error: string; code: string };
    /** A retry whose deal its seller has since cancelled: nothing more moves on that id. */
    cancelled: { error: string; code: string };
    /** The words when the Beans are held and the release did not happen, and how it can still be released. */
    heldText: string;
    /** The words for a refusal the engine gave no words of its own. */
    refusedText: string;
    /** Names the door in the log. */
    logTag: string;
}

/**
 * The answer once a door's Beans are held: the release (unless `release` is false), then 200 with the deal as it now stands
 * (getMarketplaceTransaction). Never a 4xx or 5xx once Beans are held: the money limits take a refused request's acts back,
 * and this request did hold them. Never a false success: `released` is the deal's own status read back after the release,
 * and when it is not released the answer says why, in the member's words. A deal already released answers itself
 * (alreadyCompleted).
 */
function answerHeld(ctx: any, door: TakeUpDoor, txId: string, opts: { replay: boolean; release: boolean }): void {
    let why: string | null = null;
    if (opts.release) {
        try {
            if (!completePostTransaction(txId, door.payer, undefined, { authSigner: door.signer })) why = door.heldText;
        } catch (e) {
            why = memberErrorText(e, door.heldText);
        }
    }
    let transaction: MarketplaceTransaction | null = null;
    try {
        transaction = getMarketplaceTransaction(txId);
    } catch (e) {
        console.error(`[${door.logTag}] ${txId}: the deal could not be read back:`, (e as Error)?.message ?? e);
    }
    const released = transaction?.status === 'completed';
    ctx.status = 200;
    ctx.body = { success: true, transaction, released, ...(opts.replay ? { replay: true } : {}), ...(released ? {} : { error: why ?? door.heldText }) };
}

/**
 * The engine's refusal of a take-up, as the accept route answers it (routes/marketplace.ts POST /api/marketplace/posts/accept):
 * a loan asked for first, a copy, the count's refusals with how many are left, a listing gone, the deal already open with its
 * id; otherwise the status and code the engine put on it (403 TWO_PERSON_RULE; Rules 5 and 6 with their own words), in the
 * member's words. Nothing was held: every one of these is thrown before the hold, or rolls it back.
 */
function respondTakeUpRefusal(ctx: any, err: any, fallback: string): void {
    if (err?.code === LEND_ASK_FIRST_CODE) { ctx.status = 409; ctx.body = { error: err.message, code: LEND_ASK_FIRST_CODE }; return; }
    if (respondCopyNoDeal(ctx, err)) return;
    if (respondItemTakeUpRefusal(ctx, err, fallback)) return;
    if (err?.code === POST_GONE_CODE) { ctx.status = 400; ctx.body = { error: err.message, code: POST_GONE_CODE }; return; }
    if (respondDealOpen(ctx, err)) return;
    if (err?.code === SETTLEMENT_REFUSED_CODE) { respondSettlementAware(ctx, err, fallback); return; }
    if (answerPotPaused(ctx, err)) return;
    const fault = isServerFault(err);
    const s = err?.status ?? err?.statusCode;
    ctx.status = fault ? 500 : typeof s === 'number' && Number.isInteger(s) && s >= 400 && s <= 599 ? s : 400;
    // The credit rule's refusal carries its gift beside the code, for the payer only (federation-settlement.ts creditRefusalFields).
    ctx.body = { error: memberErrorText(err, fault ? SERVER_FAULT_TEXT : fallback), ...(!fault && typeof err?.code === 'string' ? { code: err.code } : {}), ...(!fault ? creditRefusalFields(err) : {}) };
}

/** The door's flow: its retry first, then the listing, then the hold, its id, and the release. */
export function takeUpAndRelease(ctx: any, door: TakeUpDoor): void {
    // A retry of a take-up already made is answered before the listing is read: the sale of the last one leaves the listing
    // sold out, and its retry must get that sale back, not "not found". The id is the payer's, so a prior answer can only
    // name a deal this payer already holds or held; it tells nobody anything about a listing they may not see.
    let request: MoneyRequest | undefined;
    let prior: TakeUpAnswer | undefined;
    try {
        request = door.requestOf();
        prior = request ? priorAnswer<TakeUpAnswer>(request) : undefined;
    } catch (e: any) {
        ctx.status = typeof e?.status === 'number' ? e.status : 400;
        ctx.body = { error: memberErrorText(e, SERVER_FAULT_TEXT), ...(typeof e?.code === 'string' ? { code: e.code } : {}) };
        return;
    }
    if (prior) {
        const deal = getMarketplaceTransaction(prior.transactionId);
        if (!deal || (deal.status !== 'pending' && deal.status !== 'completed')) {
            // Its seller cancelled it (or a ruling ended it): nothing more moves on this id.
            ctx.status = 409;
            ctx.body = { error: door.cancelled.error, code: door.cancelled.code };
            return;
        }
        answerHeld(ctx, door, prior.transactionId, { replay: true, release: true });
        return;
    }

    // The listing as the engine reads it, in the payer's sight first (engine/escrow.ts acceptPost): a group's or a direct
    // post the payer can't see, or one hidden by reports, is an id nobody has, and nothing else is said of it.
    const post = getPosts(db, { id: door.postId, status: 'active', includeAllScopes: true })[0];
    if (!post || marketplacePostOutOfSight(post, door.payer) || (!!post.hiddenByReportsAt && post.authorPublicKey !== door.payer)) {
        ctx.status = 400;
        ctx.body = { error: word('Post not found or not active'), code: POST_GONE_CODE };
        return;
    }
    // Only an Offer priced for each one, refused here and never by calling the engine. For a one-off price the engine
    // RECORDS a deferred wage claim when an enterprise can't pay a keeper seller yet (assertHoldFunded), and that claim is
    // paid later with no further tap; for a listing priced for each one it records none. And a one-off deal keeps its
    // hold so the buyer can check before releasing (Pay now, slice 6).
    if (post.type !== 'offer' || !isPerItem(post)) {
        ctx.status = 400;
        ctx.body = { error: door.eachOnly.error, code: door.eachOnly.code };
        return;
    }

    let held: MarketplaceTransaction;
    try {
        held = acceptPost(door.postId, door.payer, undefined, { authSigner: door.signer, item: { n: door.hours, option: door.itemOption, expect_c: door.expect_c } });
    } catch (err: any) {
        respondTakeUpRefusal(ctx, err, door.refusedText);
        return;
    }
    // The very next statement, nothing awaited between: the id is written straight after the hold. It can't go inside
    // the hold's own transaction without changing engine/escrow.ts, and it need not: if the node dies between the hold
    // and this write, the retry meets the engine's one open deal per buyer per listing (escrow.ts acceptPost) and is
    // answered 409 deal_open with this deal's id, so there is never a second sale; the deal is then released as any held
    // deal is (an enterprise's from its deals, POST /api/treasury/:treasury/complete; a member's from Your deals,
    // POST /api/marketplace/transactions/complete). Should the write itself fail, the deal is left held, not released,
    // for the same reason: a released deal with no id written would let a retry buy again.
    let recorded = true;
    if (request) {
        try { recordAnswer(request, { transactionId: held.id } satisfies TakeUpAnswer); } catch (e) {
            recorded = false;
            console.error(`[${door.logTag}] ${held.id}: its request id was not written, so it is left held:`, (e as Error)?.message ?? e);
        }
    }
    answerHeld(ctx, door, held.id, { replay: false, release: recorded });
}
