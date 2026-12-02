/**
 * On a standby, the routes that move Beans or step a trade answer 409 `standby` before any handler runs, and so do the
 * routes that write in-flight money and governance or members' devices and conveniences (STANDBY_WRITE_ROUTES).
 *
 * A standby makes no Bean move of its own (config/node-role.ts assertLedgerWritable): its ledger is its main server's
 * rows, verbatim, and members use the main server. The ledger primitives refuse underneath whoever calls, so this table
 * is the plain answer, not the guard, as routes/profile-feature-gate.ts is for a switch that is off. It is here so the
 * refusal comes before a handler writes anything else (a trade request's row, a vote), and as one status and code
 * whatever each handler's own catch would make of the engine's throw.
 *
 * Writes only: every read still answers. Not here, on purpose:
 * - `POST /api/local/admin/stranded-escrows/:id/write-off` answers its own 409 `standby` (engine/escrow-write-off.ts).
 * - Routes that write no Bean: a listing, a profile, an enterprise's settings or keepers, a Commons project's proposal.
 *   A zero-balance account row that comes with a new member's or enterprise's row isn't refused (config/node-role.ts).
 *   A keeper's binding or unbinding that would write a pledge (an approval with backing, a step-down, a removal) is
 *   refused by the engine under it (state-engine.ts assertPledgeWritable), and its route answers the same 409.
 */
import type { Context, Next } from 'koa';
import { getNodeRole, STANDBY_CODE, STANDBY_LEDGER_MESSAGE, STANDBY_WRITE_MESSAGE } from '../config/node-role.js';

export const STANDBY_LEDGER_ROUTES: readonly RegExp[] = [
    // A member's send.
    /^\/api\/ledger\/transfer\/?$/,
    // Every step of a trade: buying, asking, approving (the Beans go into escrow), completing or cancelling (they come
    // out), and turning a request down; Pay now (the hold and its release in one request); and an enterprise's, taken by a
    // keeper.
    /^\/api\/marketplace\/posts\/(accept|request|pay-now)\/?$/,
    /^\/api\/marketplace\/transactions\/(approve|reject|cancel-request|complete|cancel)\/?$/,
    // A standing deal's Stop and Extend (engine/standing-deals.ts): each writes the arrangement that bounds the node's
    // payments.
    /^\/api\/marketplace\/standing\/[^/]+\/(stop|extend)\/?$/,
    // Paying a bill (engine/bills.ts): one ledger row.
    /^\/api\/bills\/[^/]+\/pay\/?$/,
    // An enterprise's steps of a trade, taken by a keeper: approving, completing, turning down, and taking up a member's
    // offer (the hold and its release in one request, routes/treasury.ts).
    /^\/api\/(treasury|enterprise)\/[^/]+\/(approve|complete|reject|take-up)\/?$/,
    // An enterprise's sweep to the Commons, a pledge to it (a crowdfund's moves Beans), and its wind-up's final sweep.
    /^\/api\/(treasury|enterprise)\/[^/]+\/(sweep|pledge|wind-up\/finalise)\/?$/,
    // A keeper's backing pledged or released (every alias, and DELETE .../pledge above): a pledge makes the enterprise's
    // credit floor, and a standby writes none of its own (state-engine.ts assertPledgeWritable).
    /^\/api\/(treasury|enterprise)\/[^/]+\/(backing|release|pledge\/release|backing\/release)\/?$/,
    // A crowdfund pledge, and a crowdfund's delete, which refunds its backers.
    /^\/api\/crowdfund\/projects\/(delete|[^/]+\/pledge)\/?$/,
    // Decisions: a vote can carry one out, and a Decision can grant Beans from the Commons, write them off or remove a
    // member; an admin's halt or accelerate acts on one. The admin's list (POST /api/local/admin/decisions) is a read.
    /^\/api\/commons\/decisions(\/|$)/,
    /^\/api\/local\/admin\/decisions\/[^/]+\/(halt|accelerate)\/?$/,
    // A member's own delete (their balance goes to or comes from the Commons) and a re-key (it moves to the new key),
    // theirs or an operator's, and an operator's offboarding.
    /^\/api\/member\/(purge|re-enroll)\/?$/,
    /^\/api\/local\/admin\/members\/[^/]+\/(offboard|rekey\/complete)\/?$/,
    // An admin's prune, and a post's removal (by itself, in bulk, or from a report), which refunds what its trades hold.
    /^\/api\/local\/admin\/(users|branches)\/[^/]+\/prune\/?$/,
    /^\/api\/local\/admin\/posts\/([^/]+\/delete|bulk-delete)\/?$/,
    /^\/api\/local\/admin\/reports\/[^/]+\/action\/?$/,
    // A ruling on a disputed trade.
    /^\/api\/local\/admin\/disputes\/[^/]+\/resolve\/?$/,
    // Cross-community purchases and commissions.
    /^\/api\/federation\/(purchase|commission)(\/|$)/,
];

/**
 * The routes that write the plain tables (engine/replication-manifest.ts, design G3, G4): their
 * rows are the main server's, and a standby writes none of its own (config/node-role.ts assertPlainTablesWritable, which
 * the writers under these call too). Decisions and their ballots are above, with the Beans they can move.
 */
export const STANDBY_WRITE_ROUTES: readonly RegExp[] = [
    // A pin made or taken off (engine/pins.ts): counted against three on the main server's rows, and one written here would be
    // one no delta replaces.
    /^\/api\/marketplace\/posts\/[^/]+\/(pin|unpin)\/?$/,
    // An invite made, redeemed (a paper ticket's too), or made by answering a request to join with one.
    /^\/api\/invite\/(generate|redeem|redeem-offline)\/?$/,
    /^\/api\/admin\/seed-invite\/?$/,
    /^\/api\/join\/knocks\/[^/]+\/approve\/?$/,
    // An enterprise's keepers: a request to join and its answer, a removal and an objection to one, a step-down; and a
    // vote for a new lead.
    /^\/api\/(treasury|enterprise)\/[^/]+\/keepers\/(request|requests\/[^/]+\/(approve|decline)|[^/]+\/remove|changes\/[^/]+\/object|step-down)\/?$/,
    /^\/api\/(treasury|enterprise)\/[^/]+\/succession\/(propose|[^/]+\/vote)\/?$/,
    // A vote for a group's new convenor.
    /^\/api\/groups\/[^/]+\/succession\/(propose|[^/]+\/vote)\/?$/,
    // An admin's emergency suspension and its lift (a Decision, and the role it holds aside), and a replacement phone's code.
    /^\/api\/local\/admin\/users\/[^/]+\/(suspend|status)\/?$/,
    // A member's badge given or taken back (engine/badges.ts), and a member's known floor (config/known-floor.ts): each is a
    // row, a line in the log every owner and admin reads, and a notice to the member, all the main server's alone.
    /^\/api\/local\/admin\/users\/[^/]+\/tier\/?$/,
    /^\/api\/local\/admin\/known-floor\/exception\/?$/,
    // A hide or merge of a typed tag, or its clearing (engine/free-tags.ts): a row the main server's alone.
    /^\/api\/local\/admin\/free-tags\/[^/]+\/(hide|merge|clear)\/?$/,
    // A vote on removing a member: its case hidden as false, the member's reply taken down, or an owner deciding it when too
    // few can vote (decisions-engine.ts). No Beans move, so not with the halt above. Refused here, before its fresh proof
    // is asked: a code must not be spent on a server that can't write the decision.
    /^\/api\/local\/admin\/decisions\/[^/]+\/(hide-case|hide-reply|owner-decision)\/?$/,
    /^\/api\/local\/admin\/members\/[^/]+\/rekey\/(issue-code|cancel|proposals\/[^/]+\/decline)\/?$/,
    // A moderator's undo of a limit on sending message requests (engine/request-limits.ts).
    /^\/api\/local\/admin\/members\/[^/]+\/request-limit\/undo\/?$/,
    // A recovery fragment released: the log of which fragments left the community.
    /^\/api\/recovery\/collect\/hub\/?$/,
    // A restore that finds the account from the sign-in (engine/recovery-find.ts): a find makes copies findable in the main
    // server's rows and leads only to a release, so it is refused before the provider's sheet opens. The collect by its
    // hold, /api/recovery/collect, refuses in its handler (assertPlainTablesWritable), before the hold is touched.
    /^\/api\/recovery\/find(-nonce)?\/?$/,
    // A link's commissioning ceiling.
    /^\/api\/local\/federation\/links\/ceiling\/?$/,
    // Members' devices and conveniences (design G4): a phone registered or removed, a leave statement, a chat muted or
    // unmuted, and the pricing guide's items, prices and reports. A keeper's read mark on an enterprise thread is refused
    // by its route's engine call (the same route marks group chats read, conversation_participants).
    /^\/api\/push-tokens(\/leave\/[^/]+)?\/?$/,
    /^\/api\/messages\/mute\/?$/,
    /^\/api\/pricing-guide\/(report|reports\/[^/]+\/status|admin\/(item(\/[^/]+)?|pin|reset|aggregate))\/?$/,
    // A tool's private copy written or deleted, a member's own or an enterprise's by a keeper (engine/tool-state.ts).
    /^\/api\/(treasury\/[^/]+\/)?tools\/[^/]+\/?$/,
    // A shop opened, changed, paused, closed or filled, a member's own or an enterprise's by a keeper (engine/shops.ts).
    /^\/api\/(shops\/mine|treasury\/[^/]+\/shop)(\/(close|offers))?\/?$/,
    // A bill sent, declined or withdrawn (engine/bills.ts): its row, which a paid bill's ledger row is written beside.
    /^\/api\/bills\/?$/,
    /^\/api\/bills\/[^/]+\/(decline|withdraw)\/?$/,
    // The names list (engine/names-list.ts): an entry, the list's key, a confirmation, the owner's settings. Its reads are
    // refused on a standby too, by its own routes (routes/names-list.ts): a read writes the access log.
    /^\/api\/names(\/|$)/,
    // A member's locked contacts list saved or removed (engine/contact-copies.ts): its GET still answers from the copy kept.
    /^\/api\/contacts\/copy\/?$/,
    // A re-keyed member's old contacts list removed (engine/contact-copies.ts, contacts C6): its GET still answers too.
    /^\/api\/contacts\/former\/?$/,
];

/** What a standby answers this request here: a write to a route above, refused with its message; null when it goes on. */
export function standbyRefusal(path: string, method: string): string | null {
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;
    if (STANDBY_LEDGER_ROUTES.some((re) => re.test(path))) return STANDBY_LEDGER_MESSAGE;
    if (STANDBY_WRITE_ROUTES.some((re) => re.test(path))) return STANDBY_WRITE_MESSAGE;
    return null;
}

/** Would a standby refuse this request here: a write to a route that moves Beans, steps a trade, or writes a plain table. */
export function standbyRefuses(path: string, method: string): boolean {
    return standbyRefusal(path, method) !== null;
}

/** Koa middleware: on a standby, 409 `standby` for such a request. Mounted before the route modules (https-server.ts). */
export async function standbyLedgerGate(ctx: Context, next: Next): Promise<void> {
    const refusal = getNodeRole() === 'backup' ? standbyRefusal(ctx.path, ctx.method.toUpperCase()) : null;
    if (refusal === null) return next();
    ctx.status = 409;
    ctx.body = { error: refusal, code: STANDBY_CODE };
}
