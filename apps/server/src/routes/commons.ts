/**
 * Community Commons, Crowdfund Projects, and Community Decision routes.
 */

import { repaymentOf } from '../engine/names-debts.js';
import { REQUEST_ID_REUSED_CODE } from '../engine/money-requests.js';
import Router from '@koa/router';
import {
    createProject, updateProject, deleteProject,
    getProjects, getAllProjects,
    getCommonsBalance,
    adminRejectProject,
    createDecision, getDecision, decisionForReader, getAllDecisions, getOpenDecisions,
    castDecisionVote, tallyDecision,
    getDecisionVoiceCredits, getOwnDecisionVotes, getVoiceCredits, hasCompletedTrade,
    checkProposalStanding, isNodeMember,
    payToCommons, noticeProjectEndDateMoved,
    submitReport, findPendingReport, updatePendingReportReason, isReportRateLimited,
} from '../state-engine.js';
import { projectEndDate } from '../engine/unfunded-pledges.js';
import { NOT_A_MEMBER_ERROR, NOT_A_MEMBER_CODE } from '../engine/members.js';
import { FEATURE_OFF } from '../config/node-profile.js';
import { decisionsOn, madeWithoutVote, replyToRemovalCase, removalCaseReport, tallyForReader, juryForReader, answerJurySeat, isBranchVote } from '../decisions-engine.js';
import { noteNewReport } from '../services/alerts.js';
import {
    getCrowdfundProjects, getCrowdfundProject,
    createCrowdfundProject, updateCrowdfundProject,
    pledgeToProject, deleteCrowdfundProject, db,
    PROJECT_DEADLINE_PASSED_ERROR,
    isOperatorSwitchedOff, OPERATOR_SWITCHED_OFF_CREATE_ERROR, isMemberActive, INACTIVE_MEMBER_CREATE_ERROR,
    isAcceptableGoal, GOAL_AMOUNT_ERROR, PLEDGE_NOT_ACTIVE_ERROR,
} from '../db/db.js';
import { getThresholds } from '../config/local-config.js';
import { assertNotMuted } from '../engine/auto-moderation.js';
import { blockCrossNodeSettlement } from '../federation-settlement.js';
import { photosRefusal, routePhotosRefusal, photoRefusalText, AVATAR_FORMAT_ERROR } from '../engine/avatar.js';
import { respondProfileRefusal, respondIfMuted, isNote, respondIfNoteTooLong } from './profile-feature-gate.js';
import { assertEnterpriseText } from '../engine/enterprise-text.js';
import { EPOCH_HEADER, syncEpochHeaderValue } from '../services/identity-epoch.js';
import type { RouteDeps } from './types.js';
import { isServerFault, memberErrorText, SERVER_FAULT_TEXT } from './member-error-text.js';
import { AMOUNT_C_REQUIRED, AMOUNT_C_REQUIRED_TEXT, carriesOldMoneyKey, requirePositiveHundredths } from '../money-body.js';
import { readProjectDeadline } from './project-deadline.js';
import { answerPotPaused } from '../engine/audit.js';
import { isHundredths, isPastDeadline, word } from '@beanpool/core';

export function createCommonsRoutes(deps: RouteDeps): Router {
    const router = new Router();

// ===================== COMMUNITY COMMONS =====================

router.get('/api/commons/balance', async (ctx) => {
    ctx.body = { balance_c: getCommonsBalance() };
});

// Paying back a debt (community modes slice 5, design §4.2 (a)): a member sends Beans they hold to the Commons; an admin
// links the payment to the debt record (POST /api/names/debts/:id/settle). Only what they hold: never into debt.
router.post('/api/commons/pay', async (ctx) => {
    const actor = ctx.state.actor as string | undefined;
    if (!actor) { ctx.status = 401; ctx.body = { error: word('A signed request is required') }; return; }
    // `requestId` (engine/money-requests.ts): the app's id for this one payment, so a retry is never paid twice.
    // `amount_c`: whole hundredths (payToCommons refuses anything else, 400).
    const { amount_c, debtId, requestId } = (ctx as any).requestBody || {};
    try {
        ctx.body = payToCommons(actor, amount_c, debtId, requestId);
    } catch (e: any) {
        ctx.status = typeof e?.status === 'number' ? e.status : 400;
        ctx.body = { error: e?.message || word('Could not pay the Commons'), ...(e?.code === REQUEST_ID_REUSED_CODE || e?.code === AMOUNT_C_REQUIRED ? { code: e.code } : {}) };
    }
});

// A member working off a debt reads why their incoming Beans go to the Commons: what is owed and what is repaid, and the
// debt's id (their own pay-back code), so the apps' Pay the Commons pays it off at once rather than without the code.
// Their own only (repaymentOf the signed actor); no entry, no name.
router.get('/api/commons/repayment', async (ctx) => {
    const actor = ctx.state.actor as string | undefined;
    if (!actor) { ctx.status = 401; ctx.body = { error: word('A signed request is required') }; return; }
    ctx.set('Cache-Control', 'no-store');
    const r = repaymentOf(actor.toLowerCase());
    ctx.body = { repayment: r ? { debtId: r.id, amount_c: r.amount_c, repaid_c: r.repaid_c, left_c: r.amount_c - r.repaid_c } : null };
});

router.get('/api/commons/projects', async (ctx) => {
    ctx.body = { projects: getProjects() };
});

router.post('/api/commons/projects', async (ctx) => {
    const { proposerPubkey, title, description, requestedAmount_c: requestedAmount } = (ctx as any).requestBody || {};
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    // The amount asked is `requestedAmount_c`: an app from before whole hundredths sends it in Beans under its old name, refused with the code every money
    // body's refusal carries (money-body.ts), not read as missing.
    if (carriesOldMoneyKey((ctx as any).requestBody, ['requestedAmount'])) {
        ctx.status = 400;
        ctx.body = { error: AMOUNT_C_REQUIRED_TEXT, code: AMOUNT_C_REQUIRED };
        return;
    }
    if (!title || !requestedAmount) {
        ctx.status = 400;
        ctx.body = { error: 'proposerPubkey, title, and requestedAmount are required' };
        return;
    }
    if (!isMemberActive(actor)) {
        ctx.status = 403;
        ctx.body = { error: INACTIVE_MEMBER_CREATE_ERROR };
        return;
    }
    if (isOperatorSwitchedOff(actor)) {
        ctx.status = 403;
        ctx.body = { error: OPERATOR_SWITCHED_OFF_CREATE_ERROR };
        return;
    }
    // A muted member (G3) proposes nothing other members read.
    if (respondIfMuted(ctx, actor)) return;
    const project = createProject(actor, title, description || '', requestedAmount);
    if (!project) {
        ctx.status = 400;
        ctx.body = { error: word('Failed — must be a registered member, title/amount required') };
        return;
    }
    ctx.body = { success: true, project };
});

router.post('/api/commons/projects/update', async (ctx) => {
    const { proposerPubkey, projectId, title, description, requestedAmount_c: requestedAmount } = (ctx as any).requestBody || {};
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    // The amount asked is `requestedAmount_c`: an app from before whole hundredths sends it in Beans under its old name,
    // refused with the code every money body's refusal carries (money-body.ts), not read as missing.
    if (carriesOldMoneyKey((ctx as any).requestBody, ['requestedAmount'])) {
        ctx.status = 400;
        ctx.body = { error: AMOUNT_C_REQUIRED_TEXT, code: AMOUNT_C_REQUIRED };
        return;
    }
    if (!projectId || !title || !requestedAmount) {
        ctx.status = 400;
        ctx.body = { error: word('Missing fields') };
        return;
    }
    if (respondIfMuted(ctx, actor)) return;

    const success = updateProject(actor, projectId, title, description || '', requestedAmount);
    if (!success) {
        ctx.status = 400;
        ctx.body = { error: word('Failed to update project. It might not exist, you might not own it, or it is no longer in a proposed state.') };
        return;
    }
    ctx.body = { success: true };
});

router.post('/api/commons/projects/delete', async (ctx) => {
    const { proposerPubkey, projectId } = (ctx as any).requestBody || {};
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    if (!projectId) {
        ctx.status = 400;
        ctx.body = { error: word('Missing projectId') };
        return;
    }
    
    const projectExists = getProjects().some(p => p.id === projectId);
    if (!projectExists) {
        ctx.status = 404;
        ctx.body = { error: word('Project not found') };
        return;
    }

    try {
        const success = deleteProject(actor, projectId);
        if (!success) {
            ctx.status = 400;
            ctx.body = { error: word('Failed to delete project. You might not own it, or it is no longer in a proposed state.') };
            return;
        }
        ctx.body = { success: true };
    } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: memberErrorText(e, word('Failed to delete project')) };
    }
});

// ===================== COMMUNITY DECISIONS (§3.2–§3.8) =====================

// Ballots are secret (answer I): every response carries totals and the SIGNER's own vote only. Who voted
// how is never served — not in the list, the detail, or the decision_vote_cast broadcast.

/**
 * The signer's standing for pool (quadratic) votes: the number the server checks a vote's cost against
 * (qualifiedTradeValue), and whether they have ever completed a trade. Null for an unsigned caller.
 */
function myPoolVoting(actor: string | undefined): { voiceCredits: number; hasCompletedTrade: boolean } | null {
    if (!actor) return null;
    return { voiceCredits: getVoiceCredits(actor), hasCompletedTrade: hasCompletedTrade(actor) };
}

/**
 * Whether the app asking draws a branch's vote (removal by vote S5: decisions-engine pauseBranch), as it says with
 * `draws=branch` (a comma list; unknown names are ignored). An app from before it would draw that card as one member's
 * removal, without the list it decides on, so it is never given one: not in the list, nor by its id.
 */
function drawsBranchVotes(query: unknown): boolean {
    const raw = query && typeof query === 'object' ? (query as Record<string, unknown>).draws : undefined;
    const parts = (Array.isArray(raw) ? raw : [raw]).flatMap(v => typeof v === 'string' ? v.split(',') : []);
    return parts.map(v => v.trim()).includes('branch');
}

router.get('/api/commons/decisions', async (ctx) => {
    const status = ctx.query.status as any;
    // With formal Decisions switched off (the global node) nothing is open to a vote, so no open Decision is listed and
    // no app, however old, offers one (the header's vote icon reads ?status=open). Nor is an emergency suspension made
    // while they were off, once they are back on: nobody votes on it (madeWithoutVote). The history, and a Decision by
    // its id, still answer.
    const votes = decisionsOn();
    const drawsBranch = drawsBranchVotes(ctx.query);
    const decisions = getAllDecisions(status).filter(d => (d.status !== 'open' || (votes && !madeWithoutVote(d))) && (drawsBranch || !isBranchVote(d)));
    // Each card carries the signer's own vote (null if they haven't voted) — taken from authentication
    // only, never from a parameter, so the list never reveals how anyone else voted.
    const actor = (ctx.state as any)?.actor as string | undefined;
    const ownVotes = actor ? getOwnDecisionVotes(actor) : null;
    ctx.body = {
        decisions: decisions.map(d => ({
            // A member's balance recorded in a Decision about them goes to that Decision's voters only.
            ...decisionForReader(d, actor),
            tally: tallyForReader(d, tallyDecision(d.id)),
            myVote: ownVotes ? ownVotes.get(d.id) ?? null : null,
        })),
        myPoolVoting: myPoolVoting(actor),
        // Whether the signer may propose (a completed trade, or a node admin). The one-open-Decision limit is
        // left to the apps, which already know the signer's open Decisions.
        canPropose: actor && votes ? checkProposalStanding(actor).ok : false,
    };
});

router.get('/api/commons/decisions/:id', async (ctx) => {
    const decision = getDecision(ctx.params.id);
    // An enterprise's keepers' vote is read in that enterprise (routes/enterprise-decisions.ts), by its keepers only. A
    // branch's vote only by an app that draws it (drawsBranchVotes).
    if (!decision || decision.scopeKind !== 'community' || (isBranchVote(decision) && !drawsBranchVotes(ctx.query))) {
        ctx.status = 404;
        ctx.body = { error: word('Decision not found') };
        return;
    }
    const tally = tallyForReader(decision, tallyDecision(decision.id));
    // Voice credits are the signer's own: taken from authentication only, never from a query parameter.
    const actor = (ctx.state as any)?.actor as string | undefined;
    const voiceCredits = actor ? getDecisionVoiceCredits(decision.id, actor) : undefined;
    const myVote = actor ? getOwnDecisionVotes(actor, [decision.id]).get(decision.id) ?? null : null;
    ctx.body = { decision: decisionForReader(decision, actor), tally, voiceCredits, myVote };
});

// The jury of a vote a jury decides (DESIGN-removal-jury-fable.md §3, §8; decisions-engine juryForReader): the pool it was
// drawn from and the draw's facts, so a member can check it (@beanpool/core checkJuryDraw); once it closes, who voted, never
// which way, and who didn't serve, never why (DESIGN-removal-jury-j2-calls-fable.md call 2, J2a). A members' read (the
// ordinary gate in front of every route not on the public lists); the signer is the reader. 404 for a vote no jury decides,
// as for one that doesn't exist.
router.get('/api/commons/decisions/:id/jury', async (ctx) => {
    const actor = (ctx.state as any)?.actor as string | undefined;
    if (!actor) { ctx.status = 401; ctx.body = { error: word('A signed request is required') }; return; }
    const decision = getDecision(ctx.params.id);
    const jury = decision && decision.scopeKind === 'community' ? juryForReader(decision, actor) : null;
    if (!jury) { ctx.status = 404; ctx.body = { error: word('Decision not found') }; return; }
    ctx.body = { jury };
});

// A seated juror answers their seat (DESIGN-removal-jury-j2-calls-fable.md call 2 point 3, slice J2b; decisions-engine
// answerJurySeat): `serve`, and then vote, or `step_aside`, before voting, with no reason asked, and the next member of the
// draw is seated. The verified signer only. A member not seated is refused in the words a member not drawn is, whoever they
// are. Answers the signer's own read of the jury (juryForReader), as GET .../jury does.
router.post('/api/commons/decisions/:id/jury/answer', async (ctx) => {
    const actor = (ctx.state as any)?.actor as string | undefined;
    if (!actor) { ctx.status = 401; ctx.body = { error: word('A signed request is required') }; return; }
    const { answer } = (ctx as any).requestBody || {};
    const result = answerJurySeat(ctx.params.id, actor, answer);
    if (!result.success) {
        ctx.status = result.status;
        ctx.body = result.code === FEATURE_OFF ? { error: result.error, code: result.code, feature: 'decisions' } : { error: result.error };
        return;
    }
    const decision = getDecision(ctx.params.id);
    ctx.body = { success: true, jury: decision ? juryForReader(decision, actor) : null };
});

router.post('/api/commons/decisions', async (ctx) => {
    const { title, description, touches, effect, subject, params, closesAt } = (ctx as any).requestBody || {};
    const actor = (ctx.state as any)?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required to propose a decision') };
        return;
    }
    if (!title || typeof title !== 'string' || !title.trim() || !touches || !effect) {
        ctx.status = 400;
        ctx.body = { error: 'title, touches, and effect are required' };
        return;
    }
    // Validate description is a string before calling trim() to avoid runtime TypeError crash
    if (typeof description !== 'string' || description.trim().length < 10) {
        ctx.status = 400;
        ctx.body = { error: 'description must be at least 10 characters for governance accountability' };
        return;
    }
    const closesAtOverride = process.env.NODE_ENV === 'test' ? closesAt : undefined;
    try {
        // A muted member (G3) proposes nothing other members read; a vote carries no words and stays open.
        assertNotMuted(actor);
        const decision = createDecision({
            authorPubkey: actor,
            title: title.trim(),
            description: description.trim(),
            touches,
            effect,
            subject,
            params,
            closesAt: closesAtOverride,
        });
        ctx.body = { success: true, decision: decisionForReader(decision, actor) };
    } catch (err: any) {
        // A pool-money Decision with Beans off: 403 profile_no_beans (decisions-engine switchOffFor). Formal Decisions
        // switched off: 404 feature_off, as the feature gate in front of this route answers.
        if (respondProfileRefusal(ctx, err)) return;
        // A grant proposed while the Commons pot is unknown: 503, in the pause words (assertGrantWithinCap).
        if (answerPotPaused(ctx, err)) return;
        ctx.status = 400;
        ctx.body = { error: memberErrorText(err, SERVER_FAULT_TEXT) };
    }
});

router.post('/api/commons/decisions/:id/vote', async (ctx) => {
    const { support, voteCount, signature } = (ctx as any).requestBody || {};
    const actor = (ctx.state as any)?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required to vote') };
        return;
    }
    if (support === undefined) {
        ctx.status = 400;
        ctx.body = { error: 'support (boolean) is required' };
        return;
    }
    // An enterprise's keepers' vote is cast in that enterprise, never here: answered exactly as an id that doesn't exist.
    const result = castDecisionVote(ctx.params.id, actor, Boolean(support), Number(voteCount || 1), signature, 'community');
    if (!result.success) {
        // Formal Decisions switched off here: the same answer the feature gate gives in front of this route.
        if (result.code === FEATURE_OFF) {
            ctx.status = 404;
            ctx.body = { error: result.error, code: result.code, feature: 'decisions' };
            return;
        }
        ctx.status = 400;
        ctx.body = { error: result.error };
        return;
    }
    ctx.body = { success: true, creditsUsed: result.creditsUsed };
});

// The member a vote on removing them is about replies to its case (removal by vote, Amendment A point 2): their own
// words, shown beside the case to everyone who reads the vote. The verified signer only, a paused member included
// (decisions-engine replyToRemovalCase). Answers the Decision as the signer reads it.
router.post('/api/commons/decisions/:id/reply', async (ctx) => {
    const actor = (ctx.state as any)?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    const { reply } = (ctx as any).requestBody || {};
    const result = replyToRemovalCase(ctx.params.id, actor, reply);
    if (!result.success) {
        ctx.status = result.status;
        ctx.body = result.code === FEATURE_OFF ? { error: result.error, code: result.code, feature: 'decisions' } : { error: result.error };
        return;
    }
    const decision = getDecision(ctx.params.id);
    ctx.body = { success: true, decision: decision ? decisionForReader(decision, actor) : null };
});

// The member a vote on removing them is about reports its case as a false accusation (removal by vote, Amendment A point
// 4): a report about whoever brought it, in Reports with every other report (decisions-engine removalCaseReport). The
// verified signer only. The answer names nobody: an admin who paused is named on the card, never by key.
router.post('/api/commons/decisions/:id/report', async (ctx) => {
    const actor = (ctx.state as any)?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    const { words } = (ctx as any).requestBody || {};
    const about = removalCaseReport(ctx.params.id, actor, words);
    if (!about.success) {
        ctx.status = about.status;
        ctx.body = { error: about.error };
        return;
    }
    const pending = findPendingReport(actor, about.target);
    // This case on file already, as the reports route answers a repeat.
    if (pending && pending.reason.includes(about.ref)) {
        ctx.body = { success: true, duplicate: true };
        return;
    }
    // A report about whoever brought the case was waiting already, about something else: the member reported the admin,
    // and the admin paused them (the retaliation Amendment A point 4 is for). The queue keeps one report a member has
    // pending about one person, so this case goes on that report, and the owners and admins are told as of a new one. Not
    // a duplicate: something new is on file. The report keeps its own words first, as its kind is read from how they
    // start (core report-kind.ts), cut short if need be so the case fits in the 500 characters the queue keeps.
    if (pending) {
        const room = Math.max(0, 500 - about.reason.length - 2);
        const updated = updatePendingReportReason(pending.id, `${pending.reason.slice(0, room)}\n\n${about.reason}`);
        if (updated) {
            // Told by what is new on it, the case, not by the report it joined (a child-safety one would raise that again).
            noteNewReport(about.reason, actor).catch((e) => console.warn(`[Alerts] A report could not be told: ${e instanceof Error ? e.message : String(e)}`));
            ctx.body = { success: true };
            return;
        }
    }
    if (isReportRateLimited(actor)) {
        ctx.status = 429;
        // The reports route's own answer, as it words it: an app matches on these words (apps/pwa lib/web-join.ts), so they stay English.
        ctx.body = { error: 'rate_limited', message: 'You have sent a lot of reports recently. Please try again in an hour.' };
        return;
    }
    if (!submitReport(actor, about.target, about.reason)) {
        ctx.status = 400;
        ctx.body = { error: word('This report could not be made.') };
        return;
    }
    // The owners and admins hear of it (by kind and count, never who or what), not awaited, as the reports route tells them.
    noteNewReport(about.reason, actor).catch((e) => console.warn(`[Alerts] A new report could not be told: ${e instanceof Error ? e.message : String(e)}`));
    ctx.body = { success: true };
});

// Decisions close and execute on the periodic tickDecisions() in state-engine.ts, every 60 seconds. There is
// no route for it: the one that used to be here needed a signature AND node admin credentials at once, which
// no client ever sent, so it only ever duplicated the timer. A POST to /api/commons/decisions/tick now gets
// 405 from allowedMethods() — the GET :id route above still matches that path — and runs nothing;
// test-decisions-tick-route-gone.ts pins it over real HTTPS.

// ==========================================
// CROWDFUNDING API
// ==========================================

router.get('/api/crowdfund/projects', async (ctx) => {
    // A phone's delta read says which identity epoch answered it, as the posts sync read does (services/identity-epoch.ts).
    // The list itself is whole either way.
    if (ctx.query.updatedAfter) ctx.set(EPOCH_HEADER, syncEpochHeaderValue());
    ctx.body = {
        projects: getCrowdfundProjects(),
        maxProjectExpiryDays: getThresholds().maxProjectExpiryDays 
    };
});

router.get('/api/crowdfund/projects/:id', async (ctx) => {
    const project = getCrowdfundProject(ctx.params.id);
    if (!project) {
        ctx.status = 404;
        ctx.body = { error: word('Project not found') };
        return;
    }
    ctx.body = { project };
});

router.post('/api/crowdfund/projects', async (ctx) => {
    // The goal is whole hundredths, `goalAmount_c` (money-body.ts): an app from before them sends `goalAmount` in Beans, refused.
    const { id, creatorPubkey, title, description, photos, goalAmount_c: goalAmount, deadlineAt } = (ctx as any).requestBody || {};
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    // The goal is `goalAmount_c`: an app from before whole hundredths sends it in Beans under its old name, refused with the code every money
    // body's refusal carries (money-body.ts), not read as missing.
    if (carriesOldMoneyKey((ctx as any).requestBody, ['goalAmount'])) {
        ctx.status = 400;
        ctx.body = { error: AMOUNT_C_REQUIRED_TEXT, code: AMOUNT_C_REQUIRED };
        return;
    }
    // A project's id is its enterprise's key, its account's and its escrow's (`escrow_<id>`), so the server makes it and
    // never takes one: an id that named a member's key, an enterprise, the Commons or a deal's escrow had pledges paid
    // into that account, its status changed to funded, and its edits and deletion rename or prune it (db.ts
    // isFreshProjectId). No app sends one.
    if (id !== undefined) {
        ctx.status = 400;
        ctx.body = { error: word('A project\'s id is made by the server. Send the project without one.') };
        return;
    }
    if (!title || !goalAmount) {
        ctx.status = 400;
        ctx.body = { error: 'creatorPubkey, title, and goalAmount_c are required' };
        return;
    }

    // The one deadline check every project route shares (project-deadline.ts): a string in ISO 8601 form, not in the
    // past and at most maxProjectExpiryDays ahead, stored as toISOString().
    const deadline = readProjectDeadline(deadlineAt, getThresholds().maxProjectExpiryDays);
    if ('error' in deadline) {
        ctx.status = 400;
        ctx.body = { error: deadline.error };
        return;
    }

    if (photos !== undefined && photos !== null) {
        if (!Array.isArray(photos)) {
            ctx.status = 400;
            ctx.body = { error: 'photos must be an array' };
            return;
        }
        if (photos.length > 10) {
            ctx.status = 400;
            ctx.body = { error: word('A project can have at most 10 photos') };
            return;
        }
        // photos[0] becomes the enterprise's avatar (member_photos), served by /api/avatar/:pubkey. Every one is served,
        // and one the node cannot strip (G9a-3: a HEIC, a TIFF) would keep its GPS, so all are held to the photo rule
        // (#2082: own only): the project's JSON hands each one out as stored.
        const photoRefusal = routePhotosRefusal(photos);
        if (photoRefusal) {
            ctx.status = 400;
            ctx.body = { error: photoRefusalText(photoRefusal, AVATAR_FORMAT_ERROR) };
            return;
        }
    }

    const projectId = crypto.randomUUID();
    if (!isMemberActive(actor)) {
        ctx.status = 403;
        ctx.body = { error: INACTIVE_MEMBER_CREATE_ERROR };
        return;
    }
    if (isOperatorSwitchedOff(actor)) {
        ctx.status = 403;
        ctx.body = { error: OPERATOR_SWITCHED_OFF_CREATE_ERROR };
        return;
    }
    if (respondIfMuted(ctx, actor)) return;
    if (!isHundredths(goalAmount) || !isAcceptableGoal(goalAmount)) {
        ctx.status = 400;
        ctx.body = { error: GOAL_AMOUNT_ERROR };
        return;
    }
    // Its title is the enterprise's name and its description its purpose, each held to its limit (#1493).
    try { assertEnterpriseText(title, description || ''); } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: e.message };
        return;
    }
    try {
        createCrowdfundProject(projectId, actor, title, description || '', photos || [], goalAmount, deadline.deadline);
    } catch (e: any) {
        if (respondProfileRefusal(ctx, e)) return;
        ctx.status = 400;
        ctx.body = { error: memberErrorText(e, word('Failed to create project')) };
        return;
    }
    const project = getCrowdfundProject(projectId);
    deps.broadcast?.({ type: 'project_created', project });
    
    ctx.body = { success: true, project };
});

router.post('/api/crowdfund/projects/update', async (ctx) => {
    // The goal is whole hundredths, `goalAmount_c` (money-body.ts): an app from before them sends `goalAmount` in Beans, refused.
    const { id, creatorPubkey, title, description, photos, goalAmount_c: goalAmount, deadlineAt } = (ctx as any).requestBody || {};
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    // The goal is `goalAmount_c`: an app from before whole hundredths sends it in Beans under its old name, refused with the code
    // every money body's refusal carries (money-body.ts), not read as missing.
    if (carriesOldMoneyKey((ctx as any).requestBody, ['goalAmount'])) {
        ctx.status = 400;
        ctx.body = { error: AMOUNT_C_REQUIRED_TEXT, code: AMOUNT_C_REQUIRED };
        return;
    }
    if (!id || !title || !goalAmount) {
        ctx.status = 400;
        ctx.body = { error: 'id, creatorPubkey, title, and goalAmount_c are required' };
        return;
    }

    // As on a create (project-deadline.ts), and null or '' clears it as a create stores none. Left out, it is left as it
    // is (updateCrowdfundProject writes the deadline only when one is given).
    const deadline = deadlineAt === undefined ? undefined : readProjectDeadline(deadlineAt, getThresholds().maxProjectExpiryDays);
    if (deadline && 'error' in deadline) {
        ctx.status = 400;
        ctx.body = { error: deadline.error };
        return;
    }

    if (photos !== undefined && photos !== null) {
        if (!Array.isArray(photos)) {
            ctx.status = 400;
            ctx.body = { error: 'photos must be an array' };
            return;
        }
        if (photos.length > 10) {
            ctx.status = 400;
            ctx.body = { error: word('A project can have at most 10 photos') };
            return;
        }
        // photos[0] becomes the enterprise's avatar (member_photos), served by /api/avatar/:pubkey. Every one is served,
        // and one the node cannot strip (G9a-3: a HEIC, a TIFF) would keep its GPS, so all are held to the photo rule
        // (#2082: own only): the project's JSON hands each one out as stored.
        const photoRefusal = routePhotosRefusal(photos);
        if (photoRefusal) {
            ctx.status = 400;
            ctx.body = { error: photoRefusalText(photoRefusal, AVATAR_FORMAT_ERROR) };
            return;
        }
    }

    if (respondIfMuted(ctx, actor)) return;
    try {
        // Its end date before the change: moved in the week after it, while its pledges are held, the backers are told.
        const endDateBefore = projectEndDate(id);
        updateCrowdfundProject(id, actor, title, description || '', photos || [], goalAmount, deadline?.deadline);
        noticeProjectEndDateMoved(id, endDateBefore, actor);
        const project = getCrowdfundProject(id);
        deps.broadcast?.({ type: 'project_updated', project });
        ctx.body = { success: true, project };
    } catch (e: any) {
        if (respondProfileRefusal(ctx, e)) return;
        ctx.status = 400;
        ctx.body = { error: memberErrorText(e, word('Failed to update project')) };
    }
});

router.post('/api/crowdfund/projects/delete', async (ctx) => {
    const { id, creatorPubkey } = (ctx as any).requestBody || {};
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    if (!id) {
        ctx.status = 400;
        ctx.body = { error: 'id and creatorPubkey are required' };
        return;
    }

    try {
        deleteCrowdfundProject(id, actor);
        deps.broadcast?.({ type: 'project_deleted', projectId: id });
        ctx.body = { success: true };
    } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: memberErrorText(e, word('Failed to delete project')) };
    }
});

router.post('/api/crowdfund/projects/:id/pledge', async (ctx) => {
    const projectId = ctx.params.id;
    const { memo } = (ctx as any).requestBody || {};
    const actor = ctx.state.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('A signed request is required') };
        return;
    }
    // SECURITY (SRV-8): whole hundredths above 0 (money-body.ts), before anything moves: a negative or a float never
    // reaches the transactions CHECK (amount_c > 0).
    const parsedAmount = requirePositiveHundredths(ctx, (ctx as any).requestBody);
    if (parsedAmount === null) return;

    // Same defect as the ledger transfer route (#102): the guard here verified the
    // pledger's home balance and then pledged locally, so a visitor's pledge was minted
    // on this node. Refuse until charge-home settlement exists (#104).
    if (blockCrossNodeSettlement(ctx, actor)) return;
    // pledgeToProject moves the Beans itself, not through transfer(), so nothing below asks who the pledger is: a
    // pruned account, or the old key of a member being re-keyed (a lost or stolen phone), still holds its balance.
    if (!isNodeMember(actor)) {
        ctx.status = 403;
        ctx.body = { error: NOT_A_MEMBER_ERROR, code: NOT_A_MEMBER_CODE };
        return;
    }
    // isNodeMember admits a paused or suspended member ('disabled', 'suspended'), who keeps their balance: they pledge none
    // of it (security inventory 17 Nov, risk 13), as at the enterprise pledge door (routes/treasury.ts) and every send
    // (transfer's assertMemberActive). pledgeToProject refuses them too; this answers first, before anything is read.
    if (!isMemberActive(actor)) {
        ctx.status = 403;
        ctx.body = { error: PLEDGE_NOT_ACTIVE_ERROR };
        return;
    }
    // A note with a pledge is words the project's creator reads: a muted member (G3) pledges without one.
    if (respondIfNoteTooLong(ctx, memo)) return;
    if (isNote(memo) && respondIfMuted(ctx, actor)) return;

    const projRow = db.prepare('SELECT deadline_at FROM projects WHERE id = ?').get(projectId) as any;
    const memberRow = db.prepare('SELECT deadline_at FROM members WHERE public_key = ?').get(projectId) as any;
    const deadline = projRow?.deadline_at ?? memberRow?.deadline_at;
    if (isPastDeadline(deadline)) {
        ctx.status = 409;
        ctx.body = { error: PROJECT_DEADLINE_PASSED_ERROR, code: 'project_closed' };
        return;
    }

    try {
        const txId = crypto.randomUUID();
        pledgeToProject(txId, projectId, actor, parsedAmount, memo || 'Project Pledge', (ctx.state as any).authSig);
        const updatedProject = getCrowdfundProject(projectId);
        deps.broadcast?.({ type: 'project_updated', project: updatedProject });
        ctx.body = { success: true, txId };
    } catch (err: any) {
        ctx.status = err.status || 400;
        // A refusal's code (project_closed, standby), never a server fault's own (SQLITE_CONSTRAINT_TRIGGER: member-error-text.ts).
        ctx.body = { error: memberErrorText(err, SERVER_FAULT_TEXT), ...(!isServerFault(err) && typeof err.code === 'string' ? { code: err.code } : {}) };
    }
});

    return router;
}
