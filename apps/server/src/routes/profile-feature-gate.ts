/**
 * The routes a node profile switch turns off (config/node-profile.ts): 404 `feature_off`, before any handler runs. It
 * runs after the signature middleware, so a signed request a key may not make at all (a replaced key, a closed
 * account) is refused for that first; the two invite redeems and the admin surface skip that middleware and meet this.
 *
 * One table rather than a check in each handler, so a route added under one of these prefixes is off with its
 * feature without anyone remembering to say so. Reads stay 404 too: the apps treat a failed treasury or crowdfund
 * read as "none" (native `getTreasuries`, `pillar-sync`), and a node doesn't serve what it doesn't do.
 *
 * Not here, on purpose:
 * - `POST /api/ledger/transfer` answers 403 `profile_no_beans` itself (routes/community.ts): a send is refused, not
 *   missing. Posts with a Beans price and pool-money Decisions are refused in the engine, with the same code.
 * - `GET /api/marketplace/transactions`, `GET /api/ledger/transactions`, `GET /api/ledger/balance/:pk` and
 *   `GET /api/commons/balance` answer as always: a member's own history and balance, which on a node with Beans off
 *   are empty and 0. The apps read them on every sync, and an empty list is the truth.
 *
 * Underneath every route, the ledger primitives refuse on their own (transfer, moveToCommons, payFromCommons, the
 * crowdfund pledge, the escrow engine's request/accept/approve), so this table is the plain answer, not the guard.
 */
import type { Context, Next } from 'koa';
import {
    getProfileSwitches, featureOffMessage, BeansOffError, FeatureOffError, FEATURE_OFF,
    type ProfileSwitch, type ProfileSwitches,
} from '../config/node-profile.js';
import { StandbyLedgerError } from '../config/node-role.js';
import { READER_CACHE_CONTROL } from '../guest-cache.js';
import { ProbationLimitError } from '../engine/probation.js';
import { WriterLimitError } from '../engine/writer-bounds.js';
import { MutedError, assertNotMuted } from '../engine/auto-moderation.js';
import { DoorClosedError } from '../config/door.js';
import { PhotoBudgetExceededError, StorageNearlyFullError } from '../engine/photo-upload-budget.js';
import { CallsignNotANameError } from '../engine/members.js';
import { BEANS_NOTE_LIMIT, fitsTextLimit, textTooLongMessage } from '@beanpool/core';

interface GatedRoutes {
    /** On only while every one of these switches is on. */
    needs: ProfileSwitch[];
    /** Matched against the path, any method unless `writesOnly`. */
    paths: RegExp[];
    /** Only requests that change something (every method but GET and HEAD) are off: reads still answer. */
    writesOnly?: boolean;
}

export const PROFILE_GATED_ROUTES: readonly GatedRoutes[] = [
    // Opening, funding, settling, refunding or ruling on an escrow. With escrow off none can exist (the ledger lock
    // keeps escrow on wherever one ever did), so there is nothing to complete, cancel or dispute either.
    {
        needs: ['escrow'],
        paths: [
            // Pay now holds Beans in trust as the accept does, and releases them in the same request (routes/marketplace.ts).
            /^\/api\/marketplace\/posts\/(accept|request|pay-now)\/?$/,
            /^\/api\/marketplace\/transactions\/(approve|reject|cancel-request|complete|cancel)\/?$/,
            /^\/api\/local\/admin\/(disputes|stranded-escrows)(\/|$)/,
            // An enterprise's take-up of a member's offer holds Beans in trust as the accept above does (routes/treasury.ts),
            // so it is off with deals held in trust too, not only with enterprises.
            /^\/api\/(treasury|enterprise)\/[^/]+\/take-up\/?$/,
        ],
    },
    // Treasuries and enterprises are one construct under two names in this build (routes/treasury.ts serves both
    // from the same handlers), so they are on only while both switches are.
    {
        needs: ['enterprises', 'treasuries'],
        paths: [
            /^\/api\/(treasury|treasuries|enterprise|enterprises)(\/|$)/,
            /^\/api\/map\/enterprises\/?$/,
            /^\/api\/local\/admin\/treasury(\/|$)/,
            /^\/api\/local\/admin\/users\/[^/]+\/operator\/?$/,
        ],
    },
    // Crowdfunds, and Commons projects (a project proposal IS a bounded enterprise raising Beans, state-engine
    // createProject).
    {
        needs: ['crowdfund'],
        paths: [
            /^\/api\/crowdfund(\/|$)/,
            /^\/api\/commons\/projects(\/|$)/,
            /^\/api\/local\/admin\/commons\/(projects|reject)\/?$/,
        ],
    },
    // Cross-community purchases and commissions move Beans between two ledgers.
    {
        needs: ['beans'],
        paths: [/^\/api\/federation\/(purchase|commission)(\/|$)/],
    },
    // The communities directory, place watches and the landing card (G5, routes/global-directory.ts) stand on the
    // mirror: a node that doesn't keep one (every local community) has none of them.
    {
        needs: ['directoryMirror'],
        paths: [/^\/api\/global(\/|$)/],
    },
    // Local knowledge, read in Learn (routes/knowledge.ts): every route, reads included. Off on the global community, which
    // previews Learn from the sample community instead. The posts read leaves it out there whatever is asked (marketplace.ts).
    {
        needs: ['knowledge'],
        paths: [/^\/api\/knowledge(\/|$)/],
    },
    // The forum (routes/forum.ts): every route, reads included, while its owners have it switched off. Its topics are kept for
    // when it is on again.
    {
        needs: ['forum'],
        paths: [/^\/api\/forum(\/|$)/],
    },
    // The forum for anyone on the web (slice F7, routes/forum-public.ts): only where it is public too, the global community.
    // A local community's forum is for its members.
    {
        needs: ['forum', 'forumPublic'],
        paths: [/^\/api\/forum\/(public|photos)(\/|$)/],
    },
    // "Ask to join" (G6, routes/knocks.ts): the applicant's knock and status, and the members' list and answers. Off on
    // the global node, and wherever the operator opted out. Not the operator's count (/api/local/admin/knocks), which
    // Settings shows beside the switch that turns them back on. A knock is answered with an invite, so where invites
    // are off (the global node) the answer is theirs, which says how to join instead.
    {
        needs: ['invites', 'knocks'],
        paths: [/^\/api\/join\/knocks?(\/|$)/],
    },
    // Not /api/web-push (routes/web-push.ts): members' browsers are told whatever the switches (web push W2); an applicant's
    // "Tell me when they answer" is refused there with the requests to join (`feature_off`, as this table would).
    // Invites (engine/invites.ts): making one (a member's code, an owner's or admin's seed invite) and joining with one
    // (a code, an offline ticket, and the pre-flight that checks either). Off on the global node, where the open door is
    // the only way in. The engine refuses underneath. A member's own invites and the invite tree still read: they make
    // nobody a member.
    {
        needs: ['invites'],
        paths: [
            /^\/api\/invite\/(generate|redeem|redeem-offline|check)\/?$/,
            // A member's ask that an admin invite someone (routes/invite-asks.ts): answered with an invite.
            /^\/api\/invite\/asks(\/|$)/,
            /^\/api\/admin\/seed-invite\/?$/,
        ],
    },
    // Formal Decisions: proposing and voting (every write under /api/commons/decisions, so a write route added there
    // later is off with them), and an admin cutting short a removal's grace window, which carries out a vote. Reads of
    // existing Decisions still answer, and so does the admin brake (halt), which only ever stops one.
    {
        needs: ['decisions'],
        writesOnly: true,
        paths: [
            /^\/api\/commons\/decisions(\/|$)/,
            // An enterprise's keepers' votes (routes/enterprise-decisions.ts): the same engine, scoped.
            /^\/api\/enterprise\/[^/]+\/decisions(\/|$)/,
            /^\/api\/local\/admin\/decisions\/[^/]+\/accelerate\/?$/,
        ],
    },
];

/**
 * The switch that has this request off right now, or null when it is served. Reads the switches only for a gated
 * path. Without a method, only the groups that are off for every method are asked.
 */
export function featureOffFor(path: string, switches?: ProfileSwitches, method?: string): ProfileSwitch | null {
    const reads = method === undefined || method === 'GET' || method === 'HEAD';
    for (const group of PROFILE_GATED_ROUTES) {
        if (group.writesOnly && reads) continue;
        if (!group.paths.some((re) => re.test(path))) continue;
        switches ??= getProfileSwitches();
        const off = group.needs.find((k) => !switches![k]);
        if (off) return off;
    }
    return null;
}

/** Koa middleware: 404 `feature_off` for a route whose switch is off. Mounted before the route modules (https-server.ts). */
export async function profileFeatureGate(ctx: Context, next: Next): Promise<void> {
    if (!ctx.path.startsWith('/api/')) return next();
    const off = featureOffFor(ctx.path, undefined, ctx.method.toUpperCase());
    if (!off) return next();
    // Never kept by a shared cache: a switch turned back on answers at once.
    ctx.set('Cache-Control', READER_CACHE_CONTROL);
    ctx.status = 404;
    ctx.body = { error: featureOffMessage(off), code: FEATURE_OFF, feature: off };
}

/**
 * For a route's catch: answers a Beans-off or feature-off refusal, a probation limit (429, with `Retry-After`), a
 * moderation mute (403), a standby's refusal of a Bean move (409 `standby`, config/node-role.ts), a writer limit
 * (429 or 413, engine/writer-bounds.ts) or a member's invite where only admins invite (403 `admins_only`,
 * config/door.ts) with its own status and code. True when it did.
 */
export function respondProfileRefusal(ctx: { status: number; body: unknown; set?: (field: string, value: string) => void }, e: unknown): boolean {
    if (e instanceof DoorClosedError) {
        ctx.status = e.status;
        ctx.body = { error: e.message, code: e.code };
        return true;
    }
    if (e instanceof StandbyLedgerError) {
        ctx.status = e.status;
        ctx.body = { error: e.message, code: e.code };
        return true;
    }
    if (e instanceof BeansOffError || e instanceof FeatureOffError) {
        ctx.status = e.status;
        ctx.body = e instanceof FeatureOffError
            ? { error: e.message, code: e.code, feature: e.feature }
            : { error: e.message, code: e.code };
        return true;
    }
    if (e instanceof ProbationLimitError) {
        ctx.status = e.status;
        ctx.body = { error: e.message, code: e.code, limit: e.limit, resetsAt: e.resetsAt };
        const seconds = Math.max(1, Math.ceil((Date.parse(e.resetsAt) - Date.now()) / 1000));
        ctx.set?.('Retry-After', String(seconds));
        return true;
    }
    if (e instanceof MutedError) {
        ctx.status = e.status;
        ctx.body = { error: e.message, code: e.code, mutedUntil: e.until };
        return true;
    }
    // A writer limit (W-main, engine/writer-bounds.ts): 429, or 413 for a DM line too long, with when it lets up.
    if (e instanceof WriterLimitError) {
        ctx.status = e.status;
        ctx.body = e.resetsAt ? { error: e.message, code: e.code, resetsAt: e.resetsAt } : { error: e.message, code: e.code };
        if (e.resetsAt) ctx.set?.('Retry-After', String(Math.max(1, Math.ceil((Date.parse(e.resetsAt) - Date.now()) / 1000))));
        return true;
    }
    // Photo upload daily budget (P7): 429 with Retry-After and resetsAt.
    if (e instanceof PhotoBudgetExceededError) {
        ctx.status = e.status;
        ctx.body = { error: e.message, message: e.message, code: e.code, resetsAt: e.resetsAt };
        if (e.retryAfterSeconds) ctx.set?.('Retry-After', String(e.retryAfterSeconds));
        return true;
    }
    // A new name that is an invite or a web address (engine/members.ts): 400 `callsign_link`, its one line in both.
    if (e instanceof CallsignNotANameError) {
        ctx.status = e.status;
        ctx.body = { error: e.message, message: e.message, code: e.code };
        return true;
    }
    // Free disk space floor (P7): 507 Insufficient Storage.
    if (e instanceof StorageNearlyFullError) {
        ctx.status = e.status;
        ctx.body = { error: e.message, message: e.message, code: e.code };
        return true;
    }
    return false;
}

/**
 * For a route that writes something other members read and has no catch of its own for it: answers 403
 * `moderation_muted` while this member is muted (G3), with the body respondProfileRefusal gives. True when it did.
 */
export function respondIfMuted(ctx: { status: number; body: unknown }, pubkey: string | null | undefined): boolean {
    try {
        assertNotMuted(pubkey);
        return false;
    } catch (e) {
        if (respondProfileRefusal(ctx, e)) return true;
        throw e;
    }
}

/**
 * Is this memo, sent with Beans or a pledge, a note the other side will read? Anything non-empty, whatever its JSON
 * type: the ledger stores a number as text, so `412345678` is a phone number like `'412345678'` is. For the mute
 * check (G3) on the three routes that take one; a memo of any type is still accepted from everyone else.
 */
export function isNote(memo: unknown): boolean {
    return memo != null && String(memo).trim() !== '';
}

/** The refusal of a note over BEANS_NOTE_LIMIT, in the words both apps show. */
export const BEANS_NOTE_TOO_LONG = textTooLongMessage('A note with Beans', BEANS_NOTE_LIMIT);

/**
 * For the three routes that take a note with Beans or a pledge: answers 400 when the note is over BEANS_NOTE_LIMIT (#1493).
 * The note is the ledger line's memo, which the payer's and the payee's ledger lists send whole on every line, and the
 * request body (2 MB) was its only bound. True when it did. Before anything moves.
 */
export function respondIfNoteTooLong(ctx: { status: number; body: unknown }, memo: unknown): boolean {
    if (!isNote(memo) || fitsTextLimit(String(memo), BEANS_NOTE_LIMIT)) return false;
    ctx.status = 400;
    ctx.body = { error: BEANS_NOTE_TOO_LONG };
    return true;
}
