/**
 * Every member route that moves Beans out of an account or starts a deal, whose account it counts against, and what it
 * counts (engine/money-limits.ts; the numbers are config/writer-limits.ts MONEY_LIMITS). One table in front of the
 * handlers, as routes/standby-ledger-gate.ts is, so an alias can't be missed; mounted after the feature and standby gates
 * (https-server.ts), whose 404 and 409 answer first.
 *
 * The account is the signer's own, or the enterprise the PATH names when the signer keeps it (enterpriseActingFor): never a
 * key in the body. An enterprise's acts also count against the signing keeper's enterprise work, across every enterprise
 * they keep (engine/money-limits.ts, ENTERPRISE WORK), and both must have room; once the enterprise's own day is spent,
 * they count against the keeper's own limits instead (engine/money-limits.ts, ONCE AN ENTERPRISE'S DAY IS SPENT). A request here is checked, and its acts recorded, before the handler runs, outside any ledger
 * transaction; when the handler then answers 4xx or 5xx (it refused: not a keeper, a bad body, a deal already actioned) the
 * acts are taken back, so only what happened counts. A refused request moves nothing: the handler never runs.
 *
 * What each counts (P payment, with who it pays; R marketplace request; L pledge change):
 *   POST /api/ledger/transfer                               P to `to`                       the sender
 *   POST /api/marketplace/posts/accept                      P to the seller, R              the buyer (a one-step buy of an offer)
 *   POST /api/marketplace/posts/pay-now                     P to the seller, R              the buyer (Pay now: a one-step buy
 *                                                                                           of an offer priced for each one,
 *                                                                                           released at once); nothing for a
 *                                                                                           retry whose request id is answered
 *   POST /api/marketplace/posts/request                     P to the seller on an offer, R  the one asking: on an offer the
 *                                                                                           buyer, whose Beans go into escrow
 *                                                                                           when the seller says yes (the
 *                                                                                           seller's act, which counts nothing
 *                                                                                           of the buyer's); on a need the
 *                                                                                           helper, who is paid, so R only;
 *                                                                                           nothing when the same ask is
 *                                                                                           still waiting (asked again)
 *   POST /api/marketplace/transactions/approve              R, and P to the helper on the   the listing's author
 *                                                           author's own need
 *   POST /api/(treasury|enterprise)/:id/approve             R, and P to the helper on its   the enterprise, and the
 *                                                           need                            keeper's enterprise work
 *   POST /api/treasury/:id/take-up                          P to the seller, R              the enterprise, and the
 *                                                                                           keeper's enterprise work (a
 *                                                                                           one-step buy of a member's offer
 *                                                                                           for it); nothing for a retry
 *                                                                                           whose request id is answered
 *   POST /api/(treasury|enterprise)/:id/sweep               P (to the Commons: nobody new)  the enterprise, and the
 *                                                                                           keeper's enterprise work
 *   POST /api/(treasury|enterprise)/:id/pledge              L, and P when it is a crowdfund the member (pledges are a
 *                                                           pledge (pledgeDispatchKind)     member's act)
 *   POST /api/(treasury|enterprise)/:id/backing             L                               the member
 *   POST /api/(treasury|enterprise)/:id/keepers/request     L when it carries a pledge      the applicant (the pledge is
 *                                                                                           their backing once the lead
 *                                                                                           says yes)
 *   POST .../release, .../pledge/release, .../backing/release, DELETE .../pledge, .../backing
 *                                                           L                               the member
 *   POST /api/crowdfund/projects/:id/pledge                 P (into its escrow), L          the member
 *   POST /api/bills/:id/pay                                 P to the bill's sender          the payer (engine/bills.ts); nothing
 *                                                                                           for a bill not waiting on them, so a
 *                                                                                           retry of one paid counts nothing
 *   POST /api/federation/purchase, /api/federation/commission: checked in the route itself, just before the settlement
 *     escrows the Beans (a purchase: the buyer; a commission: the link's enterprise, known only once the route has found
 *     the listing's link, and the keeper's enterprise work), and counted from the settlements row that escrow writes (a
 *     commission's keeper, from the row recordSettlementKeeper writes beside it).
 *
 * Not counted, on purpose:
 *   - completing a trade (/api/marketplace/transactions/complete, /api/(treasury|enterprise)/:id/complete): it pays out of
 *     the escrow the buyer's step above already counted, and refusing it would hold back a seller's earned Beans;
 *   - turning a request down or cancelling (reject, cancel-request, cancel): Beans come back, which is receiving;
 *   - a member deleting their own account (/api/member/purge) or moving it to a new key (/api/member/re-enroll), and an
 *     enterprise's wind-up (/api/(treasury|enterprise)/:id/wind-up/finalise): each closes an account once, and is never
 *     put off for a day's count;
 *   - Decisions (/api/commons/decisions): the Commons pays by a community's vote, not an account's act;
 *   - the admin surface (/api/local/admin/*): an operator's act, under its own limiter;
 *   - receiving, anywhere.
 *
 * AN ID IS TEXT OR IT IS REFUSED. A plan reads a key or an id from the body (`to`, `postId`, `transactionId`: each route's
 * `ids`). The apps send each as text. Any other value that is sent (a list, an object, a number, true, null, or '') is
 * answered 400 before anything is counted: the handlers accept some of them (SQLite binds `[id]` as `id`, and
 * `String(...)` turns a list into its one element), where the plan would read no listing or request and count no payment.
 * The other body fields a plan reads are read by the handler through the same code (pledgeDispatchKind: `type`, `memo`),
 * so the two can't disagree.
 */
import type { Context, Next } from 'koa';
import { canOperateTreasury } from '../state-engine.js';
import { db } from '../db/db.js';
import { getNodeRole } from '../config/node-role.js';
import { admitMoneyActs, assertMoneyActsAllowed, MoneyLimitError, type MoneyAct, type MoneyActHold, type MoneyActsCheck } from '../engine/money-limits.js';
import { pledgeDispatchKind, TAKE_UP_ROUTE } from './treasury.js';
import { PAY_NOW_ROUTE } from './marketplace.js';
import { positiveHundredthsOf } from '../money-body.js';

/** The account whose acts they are, and `keeper` when that is an enterprise the signer keeps (their enterprise work). */
type Plan = { account: string; keeper?: string; acts: MoneyAct[] } | null;

interface MoneyRoute {
    method: 'POST' | 'DELETE';
    path: RegExp;
    /** The body fields the plan reads an id from: each, when sent, must be text that isn't empty (see the header). */
    ids?: readonly string[];
    /** The account and its acts, or null when this request counts nothing (the handler refuses it). */
    plan: (actor: string, match: RegExpMatchArray, body: Record<string, unknown>) => Plan;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

/** A path segment as the router hands it to the handler (decoded), or null when it can't be. */
function segment(raw: string): string | null {
    try { return decodeURIComponent(raw); } catch { return null; }
}

/**
 * The enterprise a signed request acts for by its path (`/api/treasury/:id/…`, `/api/enterprise/:id/…`,
 * `/api/enterprises/:id/…`): a real enterprise, still running (not wound up, pruned, disabled or suspended), that the
 * signer keeps (canOperateTreasury). Null for anything else: a made-up id, another's enterprise, one wound up. What such
 * a request writes is then counted against the signer, as any request of theirs (the gateway's day budget).
 */
export function enterpriseActingFor(actor: string | null | undefined, path: string): string | null {
    if (!actor) return null;
    const m = /^\/api\/(?:treasury|enterprise|enterprises)\/([^/]+)(?:\/|$)/.exec(path);
    const id = m ? segment(m[1]) : null;
    if (!id) return null;
    const row = db.prepare('SELECT is_treasury, status FROM members WHERE public_key = ?').get(id) as { is_treasury: number | null; status: string | null } | undefined;
    if (row?.is_treasury !== 1 || ['completed', 'pruned', 'disabled', 'suspended'].includes(row.status ?? '')) return null;
    return canOperateTreasury(actor, id) ? id : null;
}

/** A listing's author and kind, for a request or a one-step buy. None for a member's copy: no deal starts on one, and its author isn't read. */
function listing(postId: unknown): { author: string; type: string } | null {
    const id = str(postId);
    if (!id) return null;
    return (db.prepare("SELECT author_pubkey AS author, type FROM posts WHERE id = ? AND shown_from_host IS NULL AND type != 'knowledge'").get(id) as { author: string; type: string } | undefined) ?? null;
}

/**
 * Is `actor`'s ask for this listing still waiting (the same post, buyer and seller)? requestPost then returns that request
 * and writes nothing, so asking again (a double tap, a retry after a timeout) counts nothing.
 */
function askedAlready(postId: string, post: { author: string; type: string }, actor: string): boolean {
    const [buyer, seller] = post.type === 'offer' ? [actor, post.author] : [post.author, actor];
    return !!db.prepare(`SELECT 1 FROM marketplace_transactions WHERE post_id = ? AND buyer_pubkey = ? AND seller_pubkey = ? AND status = 'requested'`)
        .get(postId, buyer, seller);
}

/** A request waiting on its listing's author: who would pay (the buyer) and who would be paid (the seller). */
function waiting(transactionId: unknown): { buyer: string; seller: string } | null {
    const id = str(transactionId);
    if (!id) return null;
    return (db.prepare(`SELECT buyer_pubkey AS buyer, seller_pubkey AS seller FROM marketplace_transactions WHERE id = ? AND status = 'requested'`)
        .get(id) as { buyer: string; seller: string } | undefined) ?? null;
}

/** Approving a request on `account`'s listing: a request, and a payment when `account` is the buyer (its own need). */
function approval(account: string, transactionId: unknown): MoneyAct[] {
    const tx = waiting(transactionId);
    return tx?.buyer === account ? [{ kind: 'request' }, { kind: 'payment', recipient: tx.seller }] : [{ kind: 'request' }];
}

const ENTERPRISE = '/api/(?:treasury|enterprise)/([^/]+)';
const at = (tail: string) => new RegExp(`^${ENTERPRISE}/${tail}/?$`);
const pledge = (actor: string): Plan => ({ account: actor, acts: [{ kind: 'pledge' }] });

export const MONEY_ROUTES: readonly MoneyRoute[] = [
    { method: 'POST', path: /^\/api\/ledger\/transfer\/?$/, ids: ['to'], plan: (actor, _m, b) => ({ account: actor, acts: [{ kind: 'payment', recipient: str(b.to) }] }) },
    {
        method: 'POST', path: /^\/api\/marketplace\/posts\/accept\/?$/, ids: ['postId'],
        plan: (actor, _m, b) => ({ account: actor, acts: [{ kind: 'payment', recipient: listing(b.postId)?.author ?? null }, { kind: 'request' }] }),
    },
    {
        // Pay now (routes/marketplace.ts): what the accept above counts, against the buyer. A retry whose request id is
        // already answered pays nothing more (the route answers the first sale), so it counts nothing, as the take-up's doesn't.
        method: 'POST', path: /^\/api\/marketplace\/posts\/pay-now\/?$/, ids: ['postId'],
        plan: (actor, _m, b) => {
            if (typeof b.requestId === 'string' && db.prepare('SELECT 1 FROM money_requests WHERE payer_pubkey = ? AND request_id = ? AND route = ?').get(actor, b.requestId, PAY_NOW_ROUTE)) return null;
            return { account: actor, acts: [{ kind: 'payment', recipient: listing(b.postId)?.author ?? null }, { kind: 'request' }] };
        },
    },
    {
        method: 'POST', path: /^\/api\/marketplace\/posts\/request\/?$/, ids: ['postId'],
        plan: (actor, _m, b) => {
            const post = listing(b.postId);
            if (post && askedAlready(b.postId as string, post, actor)) return null;
            return { account: actor, acts: post?.type === 'offer' ? [{ kind: 'payment', recipient: post.author }, { kind: 'request' }] : [{ kind: 'request' }] };
        },
    },
    { method: 'POST', path: /^\/api\/marketplace\/transactions\/approve\/?$/, ids: ['transactionId'], plan: (actor, _m, b) => ({ account: actor, acts: approval(actor, b.transactionId) }) },
    {
        method: 'POST', path: at('approve'), ids: ['transactionId'],
        plan: (actor, m, b) => {
            const ent = enterpriseActingFor(actor, m[0]);
            return ent ? { account: ent, keeper: actor, acts: approval(ent, b.transactionId) } : null;
        },
    },
    {
        // An enterprise's take-up of a member's offer (routes/treasury.ts): what the accept above counts, against the enterprise
        // and the keeper's enterprise work, as its approve is. A retry whose request id is already answered pays nothing more
        // (the route answers the first take-up), so it counts nothing, as a paid bill's retry doesn't.
        method: 'POST', path: at('take-up'), ids: ['postId'],
        plan: (actor, m, b) => {
            const ent = enterpriseActingFor(actor, m[0]);
            if (!ent) return null;
            if (typeof b.requestId === 'string' && db.prepare('SELECT 1 FROM money_requests WHERE payer_pubkey = ? AND request_id = ? AND route = ?').get(ent, b.requestId, TAKE_UP_ROUTE)) return null;
            return { account: ent, keeper: actor, acts: [{ kind: 'payment', recipient: listing(b.postId)?.author ?? null }, { kind: 'request' }] };
        },
    },
    {
        method: 'POST', path: at('sweep'),
        plan: (actor, m) => {
            const ent = enterpriseActingFor(actor, m[0]);
            return ent ? { account: ent, keeper: actor, acts: [{ kind: 'payment', recipient: null }] } : null;
        },
    },
    {
        method: 'POST', path: at('pledge'),
        plan: (actor, m, b) => {
            const ent = segment(m[1]);
            if (!ent) return null;
            return pledgeDispatchKind(ent, b) === 'crowdfund'
                ? { account: actor, acts: [{ kind: 'payment', recipient: null }, { kind: 'pledge' }] }
                : pledge(actor);
        },
    },
    { method: 'POST', path: at('backing'), plan: (actor) => pledge(actor) },
    {
        // Read as the handler reads it (routes/treasury.ts: `pledgedBacking_c`, whole hundredths): a zero pledge, which the
        // apps send when there is none, is no pledge, and so is a figure the handler refuses (400 amount_c_required, nothing
        // stored); a pledge the handler would take counts (and is given back when it refuses it for another reason).
        method: 'POST', path: at('keepers/request'),
        plan: (actor, _m, b) => (positiveHundredthsOf(b, 'pledgedBacking_c') === null ? null : pledge(actor)),
    },
    { method: 'POST', path: at('(?:release|pledge/release|backing/release)'), plan: (actor) => pledge(actor) },
    { method: 'DELETE', path: at('(?:pledge|backing)'), plan: (actor) => pledge(actor) },
    {
        method: 'POST', path: /^\/api\/crowdfund\/projects\/[^/]+\/pledge\/?$/,
        plan: (actor) => ({ account: actor, acts: [{ kind: 'payment', recipient: null }, { kind: 'pledge' }] }),
    },
    {
        // Paying a bill is a payment to its sender (DESIGN-getting-paid-fable §4.4), counted only while the bill waits on the
        // signer: a retry of one already paid answers the first payment and counts nothing.
        method: 'POST', path: /^\/api\/bills\/([^/]+)\/pay\/?$/,
        plan: (actor, m) => {
            const id = segment(m[1]);
            const bill = id ? db.prepare(`SELECT biller_pubkey FROM bills WHERE id = ? AND payer_pubkey = ? AND state = 'sent'`).get(id, actor) as { biller_pubkey: string } | undefined : undefined;
            return bill ? { account: actor, acts: [{ kind: 'payment', recipient: bill.biller_pubkey }] } : null;
        },
    },
];

/** The money route a request is, with its path's match, or null. */
function moneyRouteFor(method: string, path: string): { route: MoneyRoute; match: RegExpMatchArray } | null {
    for (const route of MONEY_ROUTES) {
        if (route.method !== method) continue;
        const match = path.match(route.path);
        if (match) return { route, match };
    }
    return null;
}

/** The first of `route`'s id fields sent as anything but text that isn't empty, or null when every one is fine. */
export function malformedMoneyId(route: Pick<MoneyRoute, 'ids'>, body: Record<string, unknown>): string | null {
    for (const field of route.ids ?? []) {
        if (body[field] !== undefined && str(body[field]) === null) return field;
    }
    return null;
}

/** What this request counts, and against whom: null when it counts nothing. */
export function moneyPlanFor(method: string, path: string, actor: string | null | undefined, body: Record<string, unknown>): Plan {
    if (!actor) return null;
    const found = moneyRouteFor(method, path);
    return found ? found.route.plan(actor, found.match, body) : null;
}

/** Answer a money limit's refusal: 429, its code, its words and when it lets up. True when `e` was one. */
export function respondMoneyLimit(ctx: { status: number; body: unknown; set?: (field: string, value: string) => void }, e: unknown): boolean {
    if (!(e instanceof MoneyLimitError)) return false;
    ctx.status = e.status;
    ctx.body = { error: e.message, code: e.code, resetsAt: e.resetsAt };
    ctx.set?.('Retry-After', String(Math.max(1, Math.ceil((Date.parse(e.resetsAt) - Date.now()) / 1000))));
    return true;
}

/**
 * For the two federation routes: what the money limits make of `acts` for `account` now (done by `keeper`, for a
 * commission: their enterprise work too, or their own limits once the enterprise's day is spent), or null once their
 * refusal is answered. Checks only: the settlement the route goes on to open is the record.
 */
export function checkMoneyLimits(ctx: { status: number; body: unknown; set?: (field: string, value: string) => void }, account: string, acts: readonly MoneyAct[], keeper: string | null = null): MoneyActsCheck | null {
    try {
        return assertMoneyActsAllowed(account, acts, Date.now(), keeper);
    } catch (e) {
        if (respondMoneyLimit(ctx, e)) return null;
        throw e;
    }
}

/** checkMoneyLimits, as true when it refused (and answered). */
export function refuseOverMoneyLimits(ctx: { status: number; body: unknown; set?: (field: string, value: string) => void }, account: string, acts: readonly MoneyAct[], keeper: string | null = null): boolean {
    return checkMoneyLimits(ctx, account, acts, keeper) === null;
}

/** Koa middleware: the money limits for the routes above, on a main server. Mounted after requireSignature (the actor). */
export async function moneyLimitsGate(ctx: Context, next: Next): Promise<void> {
    // A standby makes no money move of its own and has refused these already (standbyLedgerGate): it counts nothing.
    if (getNodeRole() === 'backup') return next();
    const actor = ctx.state?.actor as string | undefined;
    const found = actor ? moneyRouteFor(ctx.method.toUpperCase(), ctx.path) : null;
    if (!actor || !found) return next();
    const raw = (ctx as any).requestBody;
    const body = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    // Before the plan: an id that isn't text is refused here, so nothing it could slip past is ever counted or run.
    const bad = malformedMoneyId(found.route, body);
    if (bad) {
        ctx.status = 400;
        ctx.body = { error: `${bad} must be an id, sent as text.` };
        return;
    }
    const plan = found.route.plan(actor, found.match, body);
    if (!plan) return next();
    let hold: MoneyActHold;
    try {
        hold = admitMoneyActs(plan.account, plan.acts, Date.now(), plan.keeper ?? null);
    } catch (e) {
        if (respondMoneyLimit(ctx, e)) return;
        throw e;
    }
    let happened = false;
    try {
        await next();
        happened = ctx.status < 400;
    } finally {
        if (!happened) hold.release();
    }
}
