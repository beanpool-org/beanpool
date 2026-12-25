/**
 * Community Decisions Engine (docs/the-commons.md §3.2–§3.8, Slice 5).
 *
 * The binding half of commons governance:
 * - Typed by what the effect touches: member or pool (§3.6).
 * - Two franchises:
 *     - 1m1v (one member, one vote) for member decisions.
 *     - Quadratic on earned trade standing for pool/treasury decisions.
 * - Who votes: active members (a freeze moves no vote) who joined BEFORE the Decision opened (no mid-vote stacking).
 * - Ballots are secret: only totals and the caller's own vote are ever served; votes stay stored against
 *   keys for dedup and verification.
 * - Quorum: 30% of the Decision's electorate active in the last 30 days (any signed activity), floor 3
 *   (25% for member removal).
 * - Pass rules (§3.4):
 *     - 60% supermajority standard.
 *     - 66% supermajority for member removal.
 *     - Simple majority (> 50%) for restorations (unsuspend, unfreeze, reinstate).
 *     - Ties fail. Quorum failures expire as UNRESOLVED.
 * - Lifecycle:
 *     - Fixed 7-day voting window.
 *     - Closes and executes ON A TICK — no admin opens or closes it.
 * - Execution (§3.7):
 *     - Pre-flight assertions: subject alive, pool solvent, invariants intact.
 *     - Single BEGIN IMMEDIATE transaction (via conservingTransaction).
 *     - Provenance stamp: auth_signer = 'system:decision:<id>' on all ledger movements.
 *     - Effects sorted by reversibility:
 *         - Reversible state flips and money execute immediately on close.
 *         - Destructive actions (member prune) set a 7-day grace window (execution_pending_grace),
 *           immediately suspending the member, with automatic execution on expiry.
 *     - Funding queue: underfunded grants sit at passed_queued_for_funds (1 at a time, 90-day expiry).
 *     - Dead subjects halt permanently at execution_void.
 *     - Reinstatements cancel pending removals.
 *     - Admin brake: adminHaltDecision (requires public signed reason) or adminAccelerateDecision.
 * - Emergency suspension, the pause (removal by vote S2, scratch/fable-design/DESIGN-removal-by-vote-fable.md §3): an
 *   admin pauses a member at once and the node opens the community's 7-day vote on removing them ("Remove X?", a
 *   pause's own vote: isPauseVote) in the same transaction. Yes starts the removal's grace window; No, a tie or a missed
 *   quorum lift the pause on the tick that closes the vote. A pause never outlives its vote. A paused member keeps their
 *   vote on every other Decision; nobody votes on removing themselves. A "Keep this suspension?" vote (keep_suspension)
 *   opened before still ends under its own rule.
 * - A node with formal Decisions switched off (the `decisions` profile switch, off on the global node) opens,
 *   votes on and carries out none: see assertDecisionsOn. Its emergency suspensions open no vote and lift
 *   themselves after the same 7 days.
 */

import { debtRecord, forgiveDebt } from './engine/names-debts.js';
import crypto from 'node:crypto';
import * as engine from '@beanpool/engine';
import type { Member } from '@beanpool/engine';
import { DECISION_DESCRIPTION_LIMIT, DECISION_TITLE_LIMIT, GROUP_KIND_CIRCLE, fitsTextLimit, formatHundredths, isHundredths, isSyntheticAccount, personAccountSql, replaceLoneSurrogates, textTooLongMessage, word, wordsFor } from '@beanpool/core';
import { isNameableAccount } from './engine/member-key.js';
import { standingParts } from './engine/auto-moderation.js';
import { BURST } from './engine/burst-cleanup.js';
import { db, writeTombstone, noteKeeperLeftProject } from './db/db.js';
import { ledger } from './engine/ledger.js';
import { COMMONS_POT_PAUSED, CommonsPotUnknownError } from './engine/audit.js';
import { noteNodeRoleBack, type NodeRole, type RoleChangeBy } from './engine/node-roles.js';
import { unmutedRecipients } from './engine/chat-mutes.js';
import { keepNotice, keptNoticeDetails, type KeptNoticePushOptions } from './engine/kept-notices.js';
import { suspendedOnlyByRekeyCode } from './engine/member-wizards.js';
import {
    JURY_ANSWER_HOURS, JURY_LAST_DAY_AFTER_DAYS, JURY_LATE_SEAT_HOURS, JURY_REMINDER_HOURS, JURY_SERVE_AFTER_DAYS, PUSH_NOTICE_KINDS, PUSH_NOTICE_TITLE,
    juryDraw, juryOrder, juryPasses, juryRuleFor, jurySnapshotAt, jurySnapshotDate, type JuryRule, type PushNoticeKind,
} from '@beanpool/core';
import {
    addToJuryRoll, juryConflictsOf, juryCurrentKey, juryDrawnAs, juryHeldMs, juryHolds, juryPoolOf, juryRollOf, jurySeatsOf, noteJuryHold, noteJurorReminded,
    noteJurorServes, seatedJuror, unseatJuror, writeJuryRecords,
} from './engine/removal-jury.js';
import { deciderFor, removalDecider } from './config/removal-decider.js';
import { assertPlainTablesWritable } from './config/node-role.js';
import { noteTakeoverInputsChanged } from './services/takeover-signal.js';
import { noteSecurityEvent, OWNER_ALERT_WORDS } from './services/security-signal.js';
import { getProfileSwitches, BeansOffError, FeatureOffError, FEATURE_OFF, featureOffMessage, type ProfileSwitch } from './config/node-profile.js';
import {
    conservingTransaction,
    getCommonsBalanceExact,
    getBalance,
    getMember,
    getActingMember,
    setUserStatusRow,
    adminPruneUser,
    COMMUNITY_DECISION_ACTOR,
    isOwnerLevelActor,
    heldPrivilegedRole,
    removalInGraceOf,
    pruneNeedsOwner,
    inviteBranchOf,
    reportSuspensionTakesPrivilegedRole,
    reportSuspensionTakesRole,
    reportPauseNeedsOwner,
    broadcast,
    dispatchPushNotification,
    isNodeAdmin,
    isSoleOwner,
    SOLE_OWNER_SUSPEND_REFUSAL,
    persistDecayEvents,
    persistCommonsBalance,
    promoteOrPauseAfterLeadLeft,
    closePendingKeeperChangesFor,
    clearEnterpriseFloorCache,
    isDeletedByOwner,
    OWNER_DELETED_REFUSAL,
    transfer,
    keeperRemovalByVoteRefusal,
    removeKeeperByVote,
    replaceLeadByVote,
    getGroupLead,
    groupClosedAt,
    GROUP_CLOSED,
    setGroupRoleByVote,
    replaceGroupLeadByVote,
    removeGroupMemberByVote,
    setGroupJoinPolicyByVote,
    closeGroupByVote,
    afterGroupVote,
} from './state-engine.js';

/** A members row `m` that is a person, by the one rule (core personAccountSql): never the system account, an escrow, a project
 *  or a treasury. The removal votes' voters, jurors and the active count read it (walk of 25 Dec 2026, row 8). */
const PEOPLE_M = personAccountSql('m.public_key', 'm.is_treasury');

// A refusal with values in it, in English as a template literal wrote it, its sentence marked for the way out to find
// again in the member's language (member-words.ts).
const { t: tr, tn: trn } = wordsFor('en');

/** What a Decision touches: a member, the Commons pool, or only its own scope's things (an enterprise's account and keepers). */
export type DecisionTouch = 'member' | 'pool' | 'scope';

/**
 * Whose Decision it is (DESIGN-group-decisions §2.1): the whole community, one enterprise's keepers (`scopeId` = the
 * enterprise's pubkey), or one chat group's members and convenors (`scopeId` = the group's id, slice S3). A scoped
 * Decision's roll is frozen when it opens (decision_electors).
 */
export type DecisionScopeKind = 'community' | 'enterprise' | 'group';

export type DecisionFranchise = '1m1v' | 'quadratic_trade';

export type DecisionStatus =
    | 'open'
    | 'passed'
    | 'failed'
    | 'unresolved'
    | 'passed_queued_for_funds'
    | 'execution_pending_grace'
    | 'execution_blocked'
    | 'execution_void'
    | 'executed'
    | 'admin_halted';

export type DecisionEffect =
    // Member reversible
    | 'suspend_member'
    | 'unsuspend_member'
    | 'freeze_credit'
    | 'unfreeze_credit'
    | 'remove_lead_keeper'
    | 'reinstate_member'
    // Opened only by an admin's emergency suspension before removal by vote S2 (a pause opens remove_member since), never
    // proposed by a member; one still open ends under its own rule, and the node opens one now only as the record of a
    // pause where formal Decisions are off (madeWithoutVote)
    | 'keep_suspension'
    // Member destructive
    | 'remove_member'
    // Pool money
    | 'grant_enterprise'
    | 'grant_hardship'
    | 'write_off_deficit'
    // A departed member's debt (engine/names-debts.ts), written off: no Beans move (the Commons took it when they left)
    | 'forgive_debt'
    // An enterprise's keepers only (scope 'enterprise', DESIGN-group-decisions §2.3): pay Beans out of its own account,
    // remove a keeper, make another keeper the lead (an ongoing enterprise only, never a project)
    | 'pay_out'
    | 'remove_keeper'
    | 'replace_lead'
    // A chat group's members only (scope 'group', DESIGN-group-decisions §2.3, slice S3): make or unmake a convenor, choose
    // the lead convenor, remove someone from the group (never from the community), set who may join, close the group.
    // No money, no trust, no node role: a group holds none of them.
    | 'set_group_role'
    | 'replace_lead_convenor'
    | 'remove_group_member'
    | 'set_join_policy'
    | 'close_group';

/**
 * The effects that move Beans, all of them out of the Commons pot. Only these need the pot to be a finite number: while
 * it isn't (its COMMONS_POOL row holds text, NULL, a BLOB or ±Infinity), every conservingTransaction refuses at its
 * pre-flush, and no Beans move anywhere (#1465 review, NB-1). A removal moves Beans too, but at the end of its grace
 * window (adminPruneUser), so its start is not here: the suspension is a plain row change.
 */
const POT_EFFECTS: ReadonlySet<DecisionEffect> = new Set<DecisionEffect>(['grant_enterprise', 'grant_hardship', 'write_off_deficit']);

/** What a Decision waiting on an unknown pot says, to members and in the log. */
export const WAITING_FOR_POT = 'Waiting: payments are paused on this community while its admins fix a problem with its accounts. '
    + 'This is carried out once they are working again.';

function potIsUnknown(): boolean {
    return !Number.isFinite(getCommonsBalanceExact());
}

/**
 * A due Decision that needs the pot, while the pot is unknown: left in its status (passed, queued for funds, or a
 * removal's grace window), so the tick carries it out on its first run after the row is mended. It used to go to
 * execution_blocked, which the tick never retries: a vote the community passed was lost to a broken row, and a removal
 * left its member suspended for good (#1465 review, NB-1, measured on a real main server). Says so once, on the Decision
 * and in the log.
 */
function waitForPot(decision: { id: string; effect: string; executionReason?: string | null; execution_reason?: string | null }, now: string): void {
    const reason = decision.executionReason ?? decision.execution_reason ?? null;
    if (reason === WAITING_FOR_POT) return;
    db.prepare('UPDATE decisions SET execution_reason = ?, updated_at = ? WHERE id = ?').run(WAITING_FOR_POT, now, decision.id);
    console.warn(`[Decisions] ${decision.id} (${decision.effect}) waits: the Commons pot is not a number. It is carried out on the first `
        + 'tick after the COMMONS_POOL row is mended.');
    announceDecisionUpdated(decision.id);
}

/**
 * A removal whose grace window ended while payments were paused gets this many hours more once they work again, before it
 * is carried out. 24: the window exists so an admin can halt the removal, and the end of it fell in a pause the
 * admins were busy mending; one day after the mend is enough to see it on the next visit to Settings, and short
 * against the 7-day window the community already granted, so the vote's outcome isn't held up for long.
 */
export const REOPENED_GRACE_HOURS = 24;

/** What such a removal says while its reopened window runs. */
export const REOPENED_GRACE = `Payments were paused when the grace window ended, so it was reopened for ${REOPENED_GRACE_HOURS} hours `
    + 'after they worked again. An admin can still halt the removal until then.';

/** The log line when a Decision that waited on the pot is carried out after all. */
function noteCarriedOutAfterWait(decision: { id: string; effect: string; executionReason?: string | null; execution_reason?: string | null }): void {
    const reason = decision.executionReason ?? decision.execution_reason ?? null;
    if (reason === WAITING_FOR_POT || reason === REOPENED_GRACE) {
        console.log(`[Decisions] ${decision.id} (${decision.effect}) carried out now that the Commons pot is a number again.`);
    }
}

export interface Decision {
    id: string;
    authorPubkey: string;
    title: string;
    description: string;
    touches: DecisionTouch;
    effect: DecisionEffect;
    subject: string | null;
    params: any | null;
    franchise: DecisionFranchise;
    status: DecisionStatus;
    opensAt: string;
    closesAt: string;
    gracePeriodEndsAt: string | null;
    createdAt: string;
    executedAt: string | null;
    executionError: string | null;
    executionReason: string | null;
    adminHaltedAt: string | null;
    adminHaltedBy: string | null;
    adminHaltReason: string | null;
    updatedAt: string;
    scopeKind: DecisionScopeKind;
    /** The enterprise's pubkey for scope 'enterprise'; null for the community. */
    scopeId: string | null;
    /**
     * A vote on removing a member: their own reply to the case, in their words, and when they last wrote it (removal by
     * vote, Amendment A point 2: replyToRemovalCase). Shown beside the case to everyone who reads the vote; erased when
     * they delete their account (eraseRepliesOf), or when an admin takes it down (adminHideReply).
     */
    subjectReply: string | null;
    subjectRepliedAt: string | null;
    /**
     * A vote on removing a member whose case an admin hid as shown to be false (Amendment A point 4: adminHideCase), kept as
     * a halt is kept: when, which admin (never served to members, as adminHaltedBy isn't) and the public reason.
     */
    caseHiddenAt: string | null;
    caseHiddenBy: string | null;
    caseHiddenReason: string | null;
    /**
     * A vote on removing a member whose reply an admin took down (adminHideReply), kept as a hidden case is: when, which
     * admin (never served to members) and the public reason members read in the reply's place. The words are gone.
     */
    replyHiddenAt: string | null;
    replyHiddenBy: string | null;
    replyHiddenReason: string | null;
    /**
     * A pause's own vote too few members could vote on, which an owner decided (removal by vote S6, design §5 point 3:
     * ownerDecideTooFew): when, which owner (a key or the server's password, never served to members, as adminHaltedBy
     * isn't) and the public reason members read on the card. Carried out when the vote closes, if it is still too few
     * (ownerDecisionCarriedAt: when the tick did); otherwise the vote ended as any vote does.
     */
    ownerDecidedAt: string | null;
    ownerDecidedBy: string | null;
    ownerDecidedReason: string | null;
    ownerDecisionCarriedAt: string | null;
}

export interface DecisionVote {
    decisionId: string;
    voterPubkey: string;
    support: number; // 1 = yes, 0 = no
    weight: number;
    creditsUsed: number;
    signature?: string;
    createdAt: string;
    updatedAt: string;
}

export interface DecisionTally {
    decisionId: string;
    status: DecisionStatus;
    totalVoters: number;
    /** Members who could vote on this Decision and were active in the last 30 days — the turnout base. */
    electorate: number;
    /** Share of the electorate that must vote (0.30, or 0.25 for removing a member). */
    quorumRatio: number;
    quorumRequired: number;
    quorumMet: boolean;
    yesWeight: number;
    noWeight: number;
    totalWeight: number;
    supportRatio: number;
    thresholdRequired: number;
    passed: boolean;
    /** The fewest Yes votes that pass it, whatever the share: REMOVAL_MIN_YES on a vote removing a member (design §5 point 1). */
    minYes?: number;
    /**
     * A pause's own vote that fewer than QUORUM_FLOOR members could vote on, so its quorum can't be met (design §5 point 3):
     * the card says so, and an owner may decide it (ownerDecideTooFew).
     */
    tooFewToVote?: boolean;
    /** A vote a drawn jury decides (DESIGN-removal-jury-fable.md §5): its electorate is the jury, its quorum the jury's. */
    decider?: 'jury';
    /**
     * A jury's turnout in its own words (DESIGN-removal-jury-j2-calls-fable.md §5.5, J2a): how many jurors voted, how many
     * were seated, and how many must vote, served beside the turnout tally while it is open, so an app reads "12 jurors, 7
     * have voted" without working a share out of a split that isn't served. Never a placeholder Yes or No.
     */
    turnout?: { voted: number; size: number; mustVote: number };
}

// ── Helpers ─────────────────────────────────────────────────────────────

function rowToDecision(r: any): Decision {
    let parsedParams: any = null;
    if (r.params) {
        try {
            parsedParams = JSON.parse(r.params);
        } catch {
            parsedParams = r.params;
        }
    }
    return {
        id: r.id,
        authorPubkey: r.author_pubkey,
        title: r.title,
        description: r.description,
        touches: r.touches as DecisionTouch,
        effect: r.effect as DecisionEffect,
        subject: r.subject || null,
        params: parsedParams,
        franchise: r.franchise as DecisionFranchise,
        status: r.status as DecisionStatus,
        opensAt: r.opens_at,
        closesAt: r.closes_at,
        gracePeriodEndsAt: r.grace_period_ends_at || null,
        createdAt: r.created_at,
        executedAt: r.executed_at || null,
        executionError: r.execution_error || null,
        executionReason: r.execution_reason || null,
        adminHaltedAt: r.admin_halted_at || null,
        adminHaltedBy: r.admin_halted_by || null,
        adminHaltReason: r.admin_halt_reason || null,
        updatedAt: r.updated_at,
        scopeKind: (r.scope_kind || 'community') as DecisionScopeKind,
        scopeId: r.scope_id || null,
        subjectReply: r.subject_reply || null,
        subjectRepliedAt: r.subject_replied_at || null,
        caseHiddenAt: r.case_hidden_at || null,
        caseHiddenBy: r.case_hidden_by || null,
        caseHiddenReason: r.case_hidden_reason || null,
        replyHiddenAt: r.reply_hidden_at || null,
        replyHiddenBy: r.reply_hidden_by || null,
        replyHiddenReason: r.reply_hidden_reason || null,
        ownerDecidedAt: r.owner_decided_at || null,
        ownerDecidedBy: r.owner_decided_by || null,
        ownerDecidedReason: r.owner_decided_reason || null,
        ownerDecisionCarriedAt: r.owner_decision_carried_at || null,
    };
}

/**
 * Who brought a vote on removing a member, as its card names them (removal by vote, Amendment A point 3): the admin who
 * paused them (an owner included), by the name they had in this community when they did; an owner who paused them with the
 * server's password, which names nobody; or, for a removal a member proposed before proposing one closed (slice S3), that
 * member. `name` is null when it can't be known (an account gone from this community).
 */
export interface RemovalProposer {
    kind: 'admin' | 'owner' | 'password' | 'member';
    name: string | null;
}

/** A Decision as members see it: see publicDecision. */
export type PublicDecision = Omit<Decision, 'adminHaltedBy' | 'caseHiddenBy' | 'replyHiddenBy' | 'ownerDecidedBy'> & { proposer?: RemovalProposer };

/**
 * The params of a Decision that are a member's balance: a vote to remove someone records their balance and debt when it
 * opens (createDecision), so its voters can weigh them. Balances are private (Marty, 2026-09-28): those voters see them,
 * inside that Decision only (decisionForReader), and nobody else does. The keys are the ones removalBalanceParams writes:
 * whole hundredths, named `*_c`. A key here that the params don't carry hides nothing, so this list follows that function.
 */
const MEMBER_BALANCE_PARAMS = ['balance_c', 'debt_c'] as const;

function carriesMemberBalance(params: unknown): params is Record<string, unknown> {
    return !!params && typeof params === 'object'
        && (MEMBER_BALANCE_PARAMS.some(k => k in (params as object)) || 'branchDebt' in (params as object) || Array.isArray((params as any).branch));
}

/**
 * A branch vote's params with its balances left off (pauseBranch): each account's balance and debt, and their total, but
 * for `keepFor`'s own entry; and which admin took a reply down, which members never get. Everything else stays.
 */
function branchParamsWithout(params: Record<string, any>, keepFor: string | null): Record<string, any> {
    const { branchDebt: _total, ...rest } = params;
    const branch = (params.branch as BranchEntry[]).map(e => {
        if (!e || typeof e !== 'object') return e;
        const { balance_c, debt_c, replyHiddenBy: _by, ...kept } = e;
        return e.pubkey === keepFor ? { ...kept, balance_c, debt_c } : kept;
    });
    return { ...rest, branch };
}

/**
 * A Decision as members see it — every route and broadcast that is not admin-only. Which admin halted a vote, hid a case
 * or a reply, made an emergency suspension or paused a member, and which owner decided a vote too few could vote on, is an
 * admin key: members get the public reason on the card, not the key. A member's balance recorded in its params is left off too: decisionForReader gives it to the Decision's
 * voters. Admin routes (/api/local/admin/*) serve decisionForAdmin.
 *
 * A vote on removing a member also says who brought it (`proposer`, Amendment A point 3): the admin who paused them by
 * name, never by key. Once an admin has hidden its case (adminHideCase), the case is gone from what members read (the
 * description, the reason in its params, a member's own title, an owner's reason for deciding it) and the admin's public
 * reason stands in its place. A reply an admin took down (adminHideReply) is gone from the row itself; members read the
 * admin's reason (replyHiddenReason).
 */
export function publicDecision(decision: Decision): PublicDecision {
    const { adminHaltedBy: _haltedBy, caseHiddenBy: _hiddenBy, replyHiddenBy: _replyHiddenBy, ownerDecidedBy: _decidedBy, ...kept } = decision;
    // adminHideReply erased the words with the mark; a row that somehow holds both still never serves them.
    const rest = kept.replyHiddenAt ? { ...kept, subjectReply: null, subjectRepliedAt: null } : kept;
    let shown: PublicDecision = rest;
    if (rest.params && typeof rest.params === 'object'
        && ('suspendedBy' in rest.params || 'pausedBy' in rest.params || carriesMemberBalance(rest.params))) {
        const { suspendedBy: _suspendedBy, pausedBy: _pausedBy, balance_c: _balance, debt_c: _debt, ...params } = rest.params;
        shown = { ...rest, params: Array.isArray(params.branch) ? branchParamsWithout(params, null) : params };
    }
    if (decision.effect !== 'remove_member' || decision.scopeKind !== 'community') return shown;
    const proposer = removalProposer(decision);
    if (proposer) shown = { ...shown, proposer };
    return decision.caseHiddenAt ? withCaseHidden(decision, shown) : shown;
}

/**
 * A Decision's title as members read it (publicDecision), for a read that shows the title alone (Home's vote lines): a
 * member's own title on a removal whose case an admin hid gives way to the node's.
 */
export function titleForMembers(decision: Decision): string {
    return decision.caseHiddenAt ? publicDecision(decision).title : decision.title;
}

/** A member's name in this community, or null. */
function callsignOf(pubkey: unknown): string | null {
    if (typeof pubkey !== 'string' || !pubkey) return null;
    const row = db.prepare('SELECT callsign FROM members WHERE public_key = ?').get(pubkey) as { callsign?: string | null } | undefined;
    return row?.callsign || null;
}

/**
 * Who brought this vote on removing a member (RemovalProposer). A pause's own vote names the admin who paused, by the
 * name it recorded then (pauseMember's `pausedByName`; a vote opened before it recorded one, by their name now); a removal
 * a member proposed names its author. Null for none of these: the node itself opens nothing else on removing anyone.
 */
function removalProposer(decision: Decision): RemovalProposer | null {
    if (isPauseVote(decision)) {
        const by = decision.params?.pausedBy;
        if (by === 'owner:password') return { kind: 'password', name: null };
        const recorded = typeof decision.params?.pausedByName === 'string' && decision.params.pausedByName ? decision.params.pausedByName : null;
        if (decision.params?.secondPause) return { kind: 'owner', name: recorded ?? callsignOf(by) };
        return { kind: 'admin', name: recorded ?? callsignOf(by) };
    }
    if (decision.authorPubkey === SYSTEM_AUTHOR) return null;
    return { kind: 'member', name: callsignOf(decision.authorPubkey) };
}

/**
 * A vote on removing a member, as members read it once an admin has hidden its case (adminHideCase): the title the node
 * gives a removal ("Remove {name}?", so a member's own title, which may carry the accusation, goes too), the admin's
 * public reason in place of the description, and no reason in its params. An owner's reason for deciding it goes too (it
 * may repeat the accusation): the card says an owner decided, without it, and the admins' list keeps it. The member's
 * reply, who brought it and the tally stay.
 */
function withCaseHidden(decision: Decision, shown: PublicDecision): PublicDecision {
    const name = (typeof decision.params?.memberName === 'string' && decision.params.memberName) || (decision.subject || '').slice(0, 8);
    let params = shown.params;
    if (params && typeof params === 'object' && 'reason' in params) {
        const { reason: _reason, ...rest } = params;
        params = rest;
    }
    return {
        ...shown,
        title: isBranchVote(decision) ? branchVoteTitle(removalSubjects(decision).length) : tr('Remove {name}?', { name }),
        description: tr('An admin hid the case for this vote, as one shown to be false. Their reason: {reason}', { reason: decision.caseHiddenReason ?? '' }),
        params,
        ownerDecidedReason: null,
    };
}

/**
 * A Decision as `reader`, the verified signer, sees it: publicDecision, and for a Decision about a member that records
 * their balance, that balance and debt to those who may vote in it (checkVoterEligibility for this Decision: active,
 * joined before it opened; a freeze moves no vote) and to the member themselves. Nowhere else: not the list's other cards, not a
 * broadcast, not a visitor, a non-member or an unsigned reader.
 */
export function decisionForReader(decision: Decision, reader: string | null | undefined): PublicDecision {
    const shown = publicDecision(decision);
    if (!reader || !carriesMemberBalance(decision.params)) return shown;
    if (isBranchVote(decision)) {
        // A branch's: its voters see every account's, and an account on its list its own (branchParamsWithout). Its voters
        // as one member's vote has them (mayVoteOn): where a jury decides it, its seated jurors (J2c), nobody else.
        const full = { ...(shown.params || {}), branch: decision.params.branch, branchDebt: decision.params.branchDebt };
        if (mayVoteOn(reader, decision)) {
            return { ...shown, params: { ...full, branch: (decision.params.branch as BranchEntry[]).map(({ replyHiddenBy: _by, ...e }) => e) } };
        }
        if (branchEntryOf(decision, reader)) return { ...shown, params: branchParamsWithout(full, reader) };
        return shown;
    }
    if (reader !== decision.subject && !mayVoteOn(reader, decision)) return shown;
    const params: Record<string, unknown> = { ...(shown.params || {}) };
    for (const k of MEMBER_BALANCE_PARAMS) if (k in decision.params) params[k] = decision.params[k];
    return { ...shown, params };
}

/**
 * A Decision as an admin route (/api/local/admin/*) serves it to `reader`, the key of the admin's key session: the full
 * Decision, except a member's balance and debt recorded in its params. Those go only where decisionForReader sends them:
 * to an admin who may vote in this Decision, or is its subject. Being an admin or the owner is not a reason to see them.
 * The route passes no reader for a password session or an automation token (a token's actor is its maker's key, but a
 * token is not a voter), so neither ever does. balanceHidden says they were left off.
 */
export function decisionForAdmin(decision: Decision, reader: string | null | undefined): Decision & { balanceHidden?: true } {
    if (!carriesMemberBalance(decision.params)) return decision;
    if (reader && (reader === decision.subject || mayVoteOn(reader, decision))) return decision;
    if (isBranchVote(decision)) {
        // A branch's: every account's balance and debt, and their total, but the reader's own. Who took a reply down stays.
        const { branchDebt: _total, ...rest } = decision.params;
        const branch = (decision.params.branch as BranchEntry[]).map(e => {
            if (!e || typeof e !== 'object' || e.pubkey === reader) return e;
            const { balance_c: _b, debt_c: _d, ...kept } = e;
            return kept;
        });
        return { ...decision, params: { ...rest, branch }, balanceHidden: true };
    }
    const params: Record<string, unknown> = { ...decision.params };
    for (const k of MEMBER_BALANCE_PARAMS) delete params[k];
    return { ...decision, params, balanceHidden: true };
}

/**
 * Maps what a decision touches to its mandatory franchise (§3.6):
 * - pool -> quadratic on earned trade
 * - member -> 1m1v
 */
export function franchiseForTouch(touches: DecisionTouch): DecisionFranchise {
    if (touches === 'pool') return 'quadratic_trade';
    return '1m1v';
}

export const TOUCHES_FOR_EFFECT: Record<DecisionEffect, DecisionTouch> = {
    grant_enterprise: 'pool',
    grant_hardship: 'pool',
    write_off_deficit: 'pool',
    forgive_debt: 'pool',
    suspend_member: 'member',
    unsuspend_member: 'member',
    freeze_credit: 'member',
    unfreeze_credit: 'member',
    remove_member: 'member',
    reinstate_member: 'member',
    remove_lead_keeper: 'member',
    keep_suspension: 'member',
    pay_out: 'scope',
    remove_keeper: 'scope',
    replace_lead: 'scope',
    set_group_role: 'scope',
    replace_lead_convenor: 'scope',
    remove_group_member: 'scope',
    set_join_policy: 'scope',
    close_group: 'scope',
};

/** The effects only a scoped Decision carries out (TOUCHES_FOR_EFFECT 'scope'); a community Decision never does. */
export const SCOPED_EFFECTS: ReadonlySet<DecisionEffect> = new Set<DecisionEffect>([
    'pay_out', 'remove_keeper', 'replace_lead',
    'set_group_role', 'replace_lead_convenor', 'remove_group_member', 'set_join_policy', 'close_group',
]);
/** The effects an enterprise's keepers' vote carries out (slice S1). */
export const ENTERPRISE_EFFECTS: ReadonlySet<DecisionEffect> = new Set<DecisionEffect>(['pay_out', 'remove_keeper', 'replace_lead']);
/** The effects a chat group's vote carries out (slice S3). */
export const GROUP_EFFECTS: ReadonlySet<DecisionEffect> = new Set<DecisionEffect>([
    'set_group_role', 'replace_lead_convenor', 'remove_group_member', 'set_join_policy', 'close_group',
]);

/** Effects the node opens by itself; a member can never propose one. */
const SYSTEM_ONLY_EFFECTS: ReadonlySet<DecisionEffect> = new Set<DecisionEffect>(['keep_suspension']);

/**
 * "The node admin cannot be voted out — say so plainly" (docs/the-commons.md §3.8). An owner or an admin holds the
 * server itself, and any admin can halt an open vote — the subject included — so a Decision that removed or suspended
 * one would be theatre: it worked only on an admin who did not notice, and a faction with the quorum could strip the
 * people running the node one by one. Neither effect names an owner or an admin, one whose role a suspension holds
 * aside included (heldPrivilegedRole: a suspended owner is still an owner). An owner takes the role away first, and
 * then they are a member like any other. Moderators are members with a job, and a vote can still remove one.
 */
const NODE_OPERATOR_EFFECTS: ReadonlySet<DecisionEffect> = new Set<DecisionEffect>(['remove_member', 'suspend_member']);
export const NODE_OPERATOR_VOTE_REFUSAL = word("A community vote can't remove or suspend an owner or admin of this community's server: they run the server itself. An owner can take that role away first; after that, they are a member like any other.");

/**
 * Why nobody proposes a vote on removing a member (removal by vote S3; Amendment A of scratch/fable-design/
 * DESIGN-removal-by-vote-fable.md, point 1, Marty 24 Oct): it opens only when an admin pauses them (pauseMember), so an
 * admin has looked first, usually at a report, and still can't remove anyone alone. A group can't start one on a made-up
 * accusation without an admin going along.
 */
export const REMOVAL_FOLLOWS_A_PAUSE = word('A vote on removing a member opens only when an admin pauses them, so nobody proposes one. To ask for it, report the member.');

/**
 * The node profile switch an effect needs (config/node-profile.ts), or null. Every effect needs `decisions`: with
 * formal Decisions off nothing a vote decides is carried out. The pool effects pay Beans out of the Commons, outside
 * transfer(), so they are refused here when Beans are off: at the proposal, and again at execution.
 */
function switchOffFor(effect: DecisionEffect): ProfileSwitch | null {
    const s = getProfileSwitches();
    if (!s.decisions) return 'decisions';
    if ((TOUCHES_FOR_EFFECT[effect] === 'pool' || effect === 'pay_out') && !s.beans) return 'beans';
    if ((effect === 'remove_lead_keeper' || ENTERPRISE_EFFECTS.has(effect)) && !(s.enterprises && s.treasuries)) return 'enterprises';
    return null;
}

/** Whether this node runs formal Decisions at all (the `decisions` switch). */
export function decisionsOn(): boolean {
    return getProfileSwitches().decisions;
}

/**
 * For every path that opens, votes on or carries out a Decision: throws FeatureOffError('decisions') (404
 * `feature_off`, with the plain sentence) when formal Decisions are switched off here. The routes are refused before
 * this by routes/profile-feature-gate.ts; this is the guard underneath, whoever calls.
 */
export function assertDecisionsOn(): void {
    if (!decisionsOn()) throw new FeatureOffError('decisions');
}

/** Why a Decision whose vote closed is not carried out, on a node with formal Decisions off. */
export const DECISIONS_OFF_NOT_CARRIED_OUT = 'Community votes are switched off on this node, so what this vote decided is not carried out';

/** Why an emergency suspension ended, on a node with formal Decisions off. */
export const NO_VOTE_SUSPENSION_ENDED = 'Community votes are switched off on this node, so an emergency suspension lasts '
    + '7 days and nobody votes to keep it';

/** Why an emergency suspension made with formal Decisions off ended, after they were switched back on. */
export const NO_VOTE_SUSPENSION_MADE_ENDED = 'Community votes were switched off on this node when this suspension was made, '
    + 'so it lasts 7 days and nobody votes to keep it';

/** Why a pause's own vote (isPauseVote) closed without being carried out, on a node whose formal Decisions went off. */
export const NO_VOTE_PAUSE_ENDED = word('Community votes are switched off on this node, so no vote removes anyone here, and the pause ends with its vote');

/**
 * An emergency suspension made while formal Decisions were off (adminEmergencySuspend's `noVote`). It said it lasts 7
 * days and nobody votes on it, and stays so if the switch goes back on before it ends: no vote is taken on it, members
 * are not shown it as one, and it lifts at its end whatever votes it holds.
 */
export function madeWithoutVote(decision: Pick<Decision, 'effect' | 'params'>): boolean {
    return decision.effect === 'keep_suspension' && decision.params?.noVote === true;
}

/**
 * The `rule` a pause's own vote carries in its params (removal by vote S2, design §7): how a vote the node opened for a
 * pause is told from a removal a member proposed. A pause made before it opened a "Keep …'s suspension?" vote
 * (keep_suspension), which keeps its own rule to its end.
 */
export const PAUSE_VOTE_RULE = 2;

/** The marks the node gives a pause's own vote (pauseMember): a member's proposal never carries them (createDecision). */
const PAUSE_VOTE_MARKS = ['rule', 'pausedBy', 'pausedAt', 'pausedByName'] as const;

/**
 * A pause's own vote (removal by vote S2, design §3.2): the community's vote on removing a member, which the node opens
 * the moment an admin pauses them (pauseMember): its author is the node, its params carry `rule: 2` and who paused. It
 * is decided as any removal is, and its pause never outlives it: one that does not pass, or can't be carried out, lifts
 * the pause (closeUnkeptSuspension); one that passes starts the removal's grace window, the member still paused.
 */
export function isPauseVote(decision: Pick<Decision, 'effect' | 'authorPubkey' | 'params'>): boolean {
    return decision.effect === 'remove_member' && decision.authorPubkey === SYSTEM_AUTHOR && decision.params?.rule === PAUSE_VOTE_RULE;
}

/** One account a branch's vote names (pauseBranch): who, what they owed when it opened, and their own reply to its case. */
export interface BranchEntry {
    pubkey: string;
    name: string;
    balance_c?: number;
    debt_c?: number;
    reply?: string;
    repliedAt?: string;
    replyHiddenAt?: string;
    replyHiddenReason?: string;
    /** Which admin took the reply down: never served to members (publicDecision). */
    replyHiddenBy?: string;
}

/**
 * A branch's vote (removal by vote S5, design §3.5): one pause's own vote on removing every account an owner paused in
 * one invite branch (pauseBranch). Its `subject` is null and its params list them (`branch`), so a path that reads the
 * subject alone never acts on part of it.
 */
export function isBranchVote(decision: Pick<Decision, 'effect' | 'params'> & { authorPubkey?: string }): boolean {
    return decision.effect === 'remove_member' && Array.isArray(decision.params?.branch)
        && (decision.authorPubkey === undefined || decision.authorPubkey === SYSTEM_AUTHOR);
}

/** The accounts a vote on removing members names: a branch vote's list, or its one subject. */
export function removalSubjects(decision: Pick<Decision, 'effect' | 'subject' | 'params'> & { authorPubkey?: string }): string[] {
    if (isBranchVote(decision)) {
        return (decision.params.branch as BranchEntry[]).map(e => e?.pubkey).filter((pk): pk is string => typeof pk === 'string' && !!pk);
    }
    return decision.subject ? [decision.subject] : [];
}

/** This account's entry on a branch vote's list, or null. */
export function branchEntryOf(decision: Pick<Decision, 'effect' | 'params'>, pubkey: string | null | undefined): BranchEntry | null {
    if (!pubkey || !isBranchVote(decision)) return null;
    return (decision.params.branch as BranchEntry[]).find(e => e?.pubkey === pubkey) ?? null;
}

/**
 * SQL: the decision row `d` names the member key `pk` (an SQL expression): as its subject, or, on a branch vote, on its list.
 * Not one taken off the list (`lifted`): the vote no longer holds nor removes them. Only the chain rules read that too
 * (liftedFromBranchSql).
 */
export function namesMemberSql(d: string, pk: string): string {
    return `(${d}.subject = ${pk} OR (${d}.subject IS NULL AND ${d}.effect = 'remove_member' AND EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(${d}.params) THEN ${d}.params ELSE '{}' END, '$.branch') bm
        WHERE json_extract(bm.value, '$.pubkey') = ${pk})))`;
}

/**
 * SQL: the branch vote row `d` took the member key `pk` (an SQL expression) off its list (dropFromBranch: an admin lifted
 * their pause by hand, or the community's own vote brought them back), so its `lifted` names them. Read by the chain rules
 * alone (votesEndedWithoutRemoving, thirdPauseRefused): that pause, and its end for them, stay on their record. Never where
 * a vote holds someone (namesMemberSql): it holds them no more.
 */
function liftedFromBranchSql(d: string, pk: string): string {
    return `(${d}.subject IS NULL AND ${d}.effect = 'remove_member' AND EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(${d}.params) THEN ${d}.params ELSE '{}' END, '$.lifted') bl
        WHERE json_extract(bl.value, '$.pubkey') = ${pk}))`;
}

/**
 * This account's newest entry in a branch vote's `lifted` (dropFromBranch), or null: it never left that list. One with no
 * readable time is still theirs (its `at` reads NaN), so a reader drops that vote rather than read the vote's own end.
 */
function liftedEntryOf(decision: Pick<Decision, 'effect' | 'params'>, pubkey: string): BranchLifted | null {
    if (!isBranchVote(decision) || !Array.isArray(decision.params.lifted)) return null;
    const mine = (decision.params.lifted as BranchLifted[]).filter(l => l?.pubkey === pubkey);
    const timed = mine.filter(l => Number.isFinite(parseDbTime(l.at)));
    return timed.length ? timed.reduce((a, b) => (parseDbTime(b.at) > parseDbTime(a.at) ? b : a)) : mine[0] ?? null;
}

function assertEffectAllowedHere(effect: DecisionEffect): void {
    const off = switchOffFor(effect);
    if (off === 'beans') {
        throw new BeansOffError(effect === 'pay_out'
            ? word('Beans are switched off on this node, so an enterprise has nothing to pay out.')
            : word('Beans are switched off on this node, so the Commons has nothing to grant or write off.'));
    }
    if (off) throw new FeatureOffError(off);
}

/** The node's impersonal voice: author of Decisions it opens by itself (emergency-suspension ratification). */
export const SYSTEM_AUTHOR = 'SYSTEM';

export const NO_TRADE_POOL_VOTE_ERROR = word('Voting on community money opens after your first completed trade.');
export const JOINED_AFTER_OPEN_ERROR = word('Only members who joined before this Decision opened can vote on it.');
/** Nobody votes on removing themselves (checkVoterEligibility). */
export const OWN_REMOVAL_VOTE_ERROR = word("You can't vote on a Decision about removing you.");

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Parse a stored timestamp. Rows written by the code are ISO-8601 with a Z; rows written by SQLite's
 * datetime() are 'YYYY-MM-DD HH:MM:SS' with no zone, which Date.parse would read as LOCAL time.
 * Both are UTC.
 */
export function parseDbTime(value: string | null | undefined): number {
    if (!value) return NaN;
    const s = String(value);
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) return Date.parse(s.replace(' ', 'T') + 'Z');
    return Date.parse(s);
}

/**
 * Returns required pass threshold per §3.4:
 * - remove_member: 66% (0.66)
 * - restorations (unsuspend_member, unfreeze_credit, reinstate_member): simple majority (> 0.50)
 * - pool / member actions: 60% (0.60)
 */
export function thresholdForEffect(effect: DecisionEffect, _touches?: DecisionTouch): number {
    if (effect === 'remove_member') return 0.66;
    if (
        effect === 'unsuspend_member' ||
        effect === 'unfreeze_credit' ||
        effect === 'reinstate_member'
    ) {
        return 0.50;
    }
    return 0.60;
}

/**
 * Returns quorum ratio per §3.4:
 * - remove_member: 25% (0.25)
 * - others: 30% (0.30)
 */
export function quorumRatioForEffect(effect: DecisionEffect, _touches?: DecisionTouch): number {
    if (effect === 'remove_member') return 0.25;
    return 0.30;
}

/** The fewest votes any community Decision's quorum asks (getQuorumRequired's K_min). */
export const QUORUM_FLOOR = 3;

/**
 * At least this many Yes votes remove a member, whatever the share of votes cast (removal by vote S6, design §5 point 1;
 * Marty 23 Oct "Accept all", Q8): two neighbours can't remove a third. A small community's 66% is two Yes to one No; with
 * it, castlemaine's six others need three Yes, and a family of four needs all three others. Only removal: reinstating
 * someone stays a simple majority with no floor, the cheaper direction (docs/the-commons.md §3.4).
 */
export const REMOVAL_MIN_YES = 3;

/**
 * SQL: the member row `m` is paused and held by nothing but its open pause vote (removal by vote S2, design §3.3):
 * 'disabled', with an open pause vote naming them (isPauseVote), and neither a removal of them in its grace window nor a
 * suspension a vote carried out since that pause began (the holds liftEmergencySuspensionRow leaves in place). Such a
 * member keeps their vote, and their place in the electorate, on every Decision but the one about them, so pausing
 * someone can't move a vote. A member a vote suspended, one in a removal's grace window and one paused under a "Keep …'s
 * suspension?" vote from before votes on nothing.
 */
function pausedOnlyByOpenVoteSql(m: string): string {
    return `(${m}.status = 'disabled' AND EXISTS (
        SELECT 1 FROM decisions pv
        WHERE ${namesMemberSql('pv', `${m}.public_key`)} AND pv.status = 'open' AND pv.effect = 'remove_member' AND pv.author_pubkey = '${SYSTEM_AUTHOR}'
          AND (CASE WHEN json_valid(pv.params) THEN json_extract(pv.params, '$.rule') END) = ${PAUSE_VOTE_RULE}
          AND NOT EXISTS (
              SELECT 1 FROM decisions o
              WHERE ${namesMemberSql('o', `${m}.public_key`)} AND o.id != pv.id AND (
                  (o.effect = 'remove_member' AND o.status = 'execution_pending_grace')
                  OR (o.effect = 'suspend_member' AND o.status = 'executed' AND julianday(o.executed_at) >= julianday(pv.opens_at))
              )
          )
    ))`;
}

/** Whether this member is paused and held by nothing but its open pause vote (pausedOnlyByOpenVoteSql). */
function pausedOnlyByOpenVote(pubkey: string): boolean {
    return !!db.prepare(`SELECT 1 FROM members m WHERE m.public_key = ? AND ${pausedOnlyByOpenVoteSql('m')}`).get(pubkey);
}

/**
 * Who may serve on a removal jury drawn on `snapshotDate` (DESIGN-removal-jury-fable.md §2), sorted, `exclude` left out
 * (the subject, or on a branch's vote every account its card names: drawRemovalJury). Public facts only, so a member can
 * hold the pool the node serves against the People list: a member who could vote (active, or paused and held by nothing
 * but their own pause's vote, who keeps their place in every electorate but that one, design §3.3, so pausing someone
 * can't shape a jury either), not an enterprise or a visitor's row, and joined at least JURY_SERVE_AFTER_DAYS before the
 * snapshot (00:00 UTC that day), so members invited since can't pack it. No activity, trade or standing test: removal is
 * one member one vote, and a juror who doesn't answer is replaced (slice J2). Nothing private either
 * (DESIGN-removal-jury-j2-calls-fable.md call 1, J2a): a member whose credit an admin froze is in it, since a freeze is
 * private and any admin's, and leaving them out let an admin freeze a few members for a minute, pause, and unfreeze to
 * pick the jury; and the admin who paused is in it too, stood aside at the walk instead (drawRemovalJury), so which admin
 * pauses moves nothing. Who stands aside is private and decided after (juryConflictsOf).
 */
export function removalJuryPool(snapshotDate: string, exclude: ReadonlyArray<string | null | undefined>): string[] {
    const cutoff = new Date(jurySnapshotAt(snapshotDate) - JURY_SERVE_AFTER_DAYS * DAY_MS).toISOString();
    const out = new Set(exclude.filter((k): k is string => !!k));
    const rows = db.prepare(`
        SELECT m.public_key FROM members m
        WHERE (m.status = 'active' OR ${pausedOnlyByOpenVoteSql('m')})
          AND ${PEOPLE_M}
          AND m.is_visitor = 0
          AND m.public_key != 'COMMONS_POOL'
          AND m.joined_at IS NOT NULL AND julianday(m.joined_at) <= julianday(@cutoff)
    `).all({ cutoff }) as Array<{ public_key: string }>;
    return rows.map(r => r.public_key).filter(k => !out.has(k)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * What a vote a jury decides records when it opens (pauseMember, pauseBranch): the draw's public facts, and the jury's
 * rule (§5). `subject` is the key the draw was made for, as it was then (DESIGN-removal-jury-j2-calls-fable.md §5.1, J2a):
 * a re-key moves the vote's subject to the member's new key (engine/key-move.ts) and never this, so Check the draw still
 * seeds with the key it was drawn from. A vote opened before J2a has none, and its subject is the vote's own. A branch's
 * vote has no subject of its own, and is drawn for its root's key (call 4, J2c): that key, as it was, is this.
 */
export interface JuryParams extends JuryRule { snapshotDate: string; rosterHash: string; poolSize: number; subject?: string }

/** The jury of a vote a jury decides (params.decider 'jury'), or null for any other vote. */
export function juryOf(decision: Pick<Decision, 'effect' | 'scopeKind' | 'params'>): JuryParams | null {
    if (decision.effect !== 'remove_member' || decision.scopeKind !== 'community' || decision.params?.decider !== 'jury') return null;
    const j = decision.params.jury;
    return j && typeof j === 'object' && Number.isInteger(j.size) && Number.isInteger(j.mustVote) && Number.isInteger(j.minYes) ? j as JuryParams : null;
}

/** Whether `reader` may vote on this Decision: the eligibility test, and on a vote a jury decides, the juror's test. */
function mayVoteOn(reader: string, decision: Decision): boolean {
    return (juryOf(decision) ? checkJurorEligibility(reader, decision) : checkVoterEligibility(reader, decision)).ok;
}

/**
 * Whether `voter` may vote on a vote a jury decides (DESIGN-removal-jury-j2-calls-fable.md call 1, J2a): a member's account
 * that could vote (active, or paused and held by nothing but its own pause's vote), not its subject, and seated on it now.
 * Not the freeze: a juror serves whatever their credit, or a freeze made after the draw would pass them over in all but
 * name. Not "joined before it opened" either: the pool already asked 30 days of every juror (removalJuryPool). The account's
 * own standing is asked first and the seat last, so a member passed over is refused in exactly the words a member not
 * drawn is.
 */
function checkJurorEligibility(voter: string, decision: Decision): { ok: boolean; error?: string } {
    const member = getActingMember(voter);
    if (!member) return { ok: false, error: word('Member not found') };
    if (removalSubjects(decision).includes(voter)) return { ok: false, error: OWN_REMOVAL_VOTE_ERROR };
    if (member.status !== 'active' && !(member.status === 'disabled' && pausedOnlyByOpenVote(voter))) {
        return { ok: false, error: word('Voter account is not active') };
    }
    if (member.isTreasury) return { ok: false, error: word('Enterprise accounts cannot vote') };
    if (!seatedJuror(decision.id, voter)) return { ok: false, error: JURY_ONLY_VOTE_ERROR };
    return { ok: true };
}

/** A member not seated on the jury a vote is decided by, voting on it (castDecisionVote). */
export const JURY_ONLY_VOTE_ERROR = word("A jury of members drawn at random decides this vote. You weren't drawn, so you can't vote on it.");

/**
 * The turnout base (§3.4, answer K): members who could vote and were ACTIVE in the 30 days before
 * `asOfTime` — any signed activity, not only trades.
 *
 * "Could vote" is the same test checkVoterEligibility applies: active, or paused and held by nothing but their pause's
 * own vote (pausedOnlyByOpenVoteSql); not an enterprise, not a visitor's row (a freeze moves no vote); when `joinedBefore` is given (a
 * Decision's opensAt) joined before the Decision opened; and not `notCounting`, a removal's subject, who never votes on it.
 *
 * Activity signal: `members.last_active_at`, stamped from the verified signer of every signed write
 * (https-server requireSignature → recordActivity). It is NOT carried by delta backup (the members touch
 * trigger deliberately skips it, so a heartbeat doesn't resend the row), so on a node restored from a delta
 * replica it can lag. The durable records of signed actions that DO travel with every backup — ledger
 * payments the member signed, marketplace trades, posts — and local Decision votes are therefore counted too,
 * so a restored node never under-counts a member who was plainly active.
 *
 * Ledger rows count by `auth_signer`, never `from_pubkey`: the node writes rows FROM a member that the member
 * never signed (the daily circulation fee, engine/audit.ts), and those must not make an idle member active.
 */
export function getActiveMembersCount30d(asOfTime?: number, joinedBefore?: string | null, notCounting?: string | readonly string[] | null): number {
    const asOf = asOfTime ?? Date.now();
    const cutoff = new Date(asOf - 30 * DAY_MS).toISOString();
    const joinedBeforeIso = joinedBefore ? new Date(parseDbTime(joinedBefore)).toISOString() : null;

    const row = db.prepare(`
        SELECT COUNT(*) AS count FROM members m
        WHERE (m.status = 'active' OR ${pausedOnlyByOpenVoteSql('m')})
          AND m.public_key NOT IN (SELECT value FROM json_each(@notCounting))
          AND ${PEOPLE_M}
          AND m.is_visitor = 0
          AND m.public_key != 'COMMONS_POOL'
          AND (@joinedBefore IS NULL OR (m.joined_at IS NOT NULL AND julianday(m.joined_at) < julianday(@joinedBefore)))
          AND (
                julianday(m.last_active_at) >= julianday(@cutoff)
             OR EXISTS (SELECT 1 FROM transactions t
                        WHERE t.auth_signer = m.public_key AND julianday(t.timestamp) >= julianday(@cutoff))
             OR EXISTS (SELECT 1 FROM marketplace_transactions mt
                        WHERE mt.buyer_pubkey = m.public_key AND julianday(mt.created_at) >= julianday(@cutoff))
             OR EXISTS (SELECT 1 FROM marketplace_transactions mt
                        WHERE mt.seller_pubkey = m.public_key AND julianday(mt.created_at) >= julianday(@cutoff))
             OR EXISTS (SELECT 1 FROM posts p
                        WHERE p.author_pubkey = m.public_key AND julianday(p.created_at) >= julianday(@cutoff))
             OR EXISTS (SELECT 1 FROM decision_votes dv
                        WHERE dv.voter_pubkey = m.public_key AND julianday(dv.updated_at) >= julianday(@cutoff))
          )
    `).get({ cutoff, joinedBefore: joinedBeforeIso, notCounting: JSON.stringify(notCounting == null ? [] : typeof notCounting === 'string' ? [notCounting] : notCounting) }) as any;

    return row?.count || 0;
}

/** When a Decision's turnout is measured: now while it is open, its closing moment once closed. */
function electorateAsOf(decision: { closesAt?: string }, asOfTime?: number): number {
    const at = asOfTime ?? Date.now();
    const closes = parseDbTime(decision.closesAt);
    return Number.isFinite(closes) ? Math.min(at, closes) : at;
}

/**
 * The electorate a Decision's turnout is measured against: members who could vote on it (joined before it
 * opened) and were active in the 30 days before it closes (or now, while it is open). A removal's subject is not in
 * it: nobody votes on removing themselves (design §5 point 2), nor, on a branch's vote, anyone on its list.
 */
export function getDecisionElectorate(decision: { opensAt?: string; closesAt?: string; effect?: string; subject?: string | null; params?: any }, asOfTime?: number): number {
    const notCounting = decision.effect === 'remove_member'
        ? removalSubjects({ effect: 'remove_member', subject: decision.subject ?? null, params: decision.params ?? null }) : null;
    return getActiveMembersCount30d(electorateAsOf(decision, asOfTime), decision.opensAt ?? null, notCounting);
}

/**
 * Computes required quorum for a decision:
 * quorum = max( K_min, ceil(ratio * electorate) ), K_min = QUORUM_FLOOR (3).
 */
export function getQuorumRequired(decision: Decision | { effect: DecisionEffect; touches: DecisionTouch; opensAt?: string; closesAt?: string }, asOfTime?: number, activeMembersCount?: number): number {
    const ratio = quorumRatioForEffect(decision.effect, decision.touches);
    const active = activeMembersCount !== undefined ? activeMembersCount : getDecisionElectorate(decision, asOfTime);
    return Math.max(QUORUM_FLOOR, Math.ceil(ratio * active));
}

/**
 * Check if a member is eligible to author a decision (§3.2, §10):
 * - Active member, not frozen, not treasury.
 * - Qualified trade value > 0, or node admin. A trust badge (members.earned_credit_c) is no standing: badges unlock nothing.
 * - Max 1 open community decision per author; an enterprise's keepers' vote is that enterprise's, not this (§2.1).
 */
export function checkCanProposeDecision(authorPubkey: string): { ok: boolean; error?: string } {
    const standing = checkProposalStanding(authorPubkey);
    if (!standing.ok) return standing;

    const openCount = (db.prepare(
        "SELECT COUNT(*) AS c FROM decisions WHERE author_pubkey = ? AND status = 'open' AND scope_kind = 'community'"
    ).get(authorPubkey) as any)?.c || 0;
    if (openCount >= 1) {
        return { ok: false, error: word('Member already has an open decision (limit 1)') };
    }

    return { ok: true };
}

/**
 * Whether a member may propose at all — every rule of checkCanProposeDecision except the one-open-Decision
 * limit. The Decisions list serves it (canPropose) so the apps gate the Propose button on the node's rule.
 */
export function checkProposalStanding(authorPubkey: string): { ok: boolean; error?: string } {
    // A visitor's row proposes nothing, as a key with no row proposes nothing (getActingMember).
    const member = getActingMember(authorPubkey);
    if (!member) return { ok: false, error: word('Member not found') };
    if (member.status !== 'active') return { ok: false, error: word('Member is not active') };
    const frozenRow = db.prepare("SELECT COALESCE(credit_frozen, 0) as credit_frozen FROM members WHERE public_key = ?").get(authorPubkey) as any;
    if (frozenRow?.credit_frozen === 1) return { ok: false, error: word('Member credit is frozen') };
    if (member.isTreasury) return { ok: false, error: word('Enterprises cannot propose decisions') };

    // A trading record, as qualifiedTradeValue counts it, or a node admin. Not a trust badge (engine/badges.ts, which an
    // admin or a genesis invite gives): badges are recognition and unlock nothing (Marty, 23 Oct).
    const tradeVal = engine.qualifiedTradeValue(db, authorPubkey);
    const isAdmin = isNodeAdmin(authorPubkey);
    if (tradeVal <= 0 && !isAdmin) {
        return { ok: false, error: word('You can propose a Decision once you have completed a trade') };
    }
    return { ok: true };
}

/**
 * Check if a member is eligible to vote on decisions (§3.3, answer J):
 * - Account active, not an enterprise (a freeze moves no vote: it is about Beans, not citizenship). Paused, and held by nothing but their pause's own vote, counts as
 *   active (removal by vote S2, design §3.3): a paused member keeps their vote on every Decision but the one about them,
 *   so pausing someone can't move a vote (pausedOnlyByOpenVoteSql).
 * - Never the subject of a vote on removing them, a pause's or one a member proposed (design §5 point 2).
 * - Joined BEFORE the Decision opened (pass the Decision) — a block of members invited mid-vote can't
 *   swing it. No 14-day or vouch rule at launch.
 *
 * joined_at is written once at registration and never overwritten: the backup importer copies it on insert
 * and leaves it alone on update, and a full-file restore carries the row as-is (test-decisions-voting-answers).
 */
export function checkVoterEligibility(
    voterPubkey: string,
    decision?: { opensAt: string; effect?: string; subject?: string | null; params?: any } | null,
): { ok: boolean; error?: string } {
    // A visitor's row votes on nothing, as a key with no row votes on nothing (getActingMember).
    const member = getActingMember(voterPubkey);
    if (!member) return { ok: false, error: word('Member not found') };
    if (decision?.effect === 'remove_member'
        && removalSubjects({ effect: 'remove_member', subject: decision.subject ?? null, params: decision.params ?? null }).includes(voterPubkey)) {
        return { ok: false, error: OWN_REMOVAL_VOTE_ERROR };
    }
    if (member.status !== 'active' && !(member.status === 'disabled' && pausedOnlyByOpenVote(voterPubkey))) {
        return { ok: false, error: word('Voter account is not active') };
    }
    // A freeze is about Beans, not citizenship (DESIGN-removal-jury-j2-calls-fable.md, Call 1, RV-S7): it stops no vote.
    const row = db.prepare("SELECT joined_at FROM members WHERE public_key = ?").get(voterPubkey) as any;
    if (member.isTreasury) return { ok: false, error: word('Enterprise accounts cannot vote') };
    if (decision) {
        const joined = parseDbTime(row?.joined_at);
        const opened = parseDbTime(decision.opensAt);
        if (!Number.isFinite(joined) || !Number.isFinite(opened) || joined >= opened) {
            return { ok: false, error: JOINED_AFTER_OPEN_ERROR };
        }
    }
    return { ok: true };
}

/** Has this member ever completed a marketplace trade (either side)? */
export function hasCompletedTrade(pubkey: string): boolean {
    return !!db.prepare(
        "SELECT 1 FROM marketplace_transactions WHERE status = 'completed' AND (buyer_pubkey = ? OR seller_pubkey = ?) AND buyer_pubkey != seller_pubkey LIMIT 1"
    ).get(pubkey, pubkey);
}

/**
 * Voice credits for pool Decisions (answer H): the number the server checks a quadratic vote against —
 * qualifiedTradeValue, rounded to cents. A fresh allowance on every pool Decision, never a shared budget.
 */
export function getVoiceCredits(pubkey: string): number {
    // Voice credits are a count of Beans of value traded (vote weights, decision_votes.credits_used), never money: the
    // value is whole hundredths, so its Beans are it over 100. Casting N votes costs N², as before.
    return engine.qualifiedTradeValue(db, pubkey) / 100;
}

/**
 * Get available voice credits for a voter in a quadratic decision.
 * Voice credits = qualifiedTradeValue(pubkey). Casting N votes costs N².
 */
export function getDecisionVoiceCredits(decisionId: string, voterPubkey: string): {
    totalCredits: number;
    usedCredits: number;
    availableCredits: number;
} {
    const totalCredits = getVoiceCredits(voterPubkey);
    // Credits used by this voter on this decision
    const voteRow = db.prepare(
        'SELECT credits_used FROM decision_votes WHERE decision_id = ? AND voter_pubkey = ?'
    ).get(decisionId, voterPubkey) as any;
    const currentCreditsUsed = voteRow?.credits_used || 0;

    return {
        totalCredits,
        usedCredits: currentCreditsUsed,
        availableCredits: Math.max(0, totalCredits - currentCreditsUsed),
    };
}

// ── Grant cap (Marty, card grant-cap, 2026-09-27: "Cap it when proposed") ──

/** The two effects that pay a stated amount out of the Commons. A write-off's size is the enterprise's debt, not asked for. */
const GRANT_EFFECTS: ReadonlySet<DecisionEffect> = new Set<DecisionEffect>(['grant_enterprise', 'grant_hardship']);

export const GRANT_CAP_WINDOW_DAYS = 30;

export const GRANT_AMOUNT_ERROR = word('A grant needs an amount in Beans above 0.');

let grantCapClock: () => number = () => Date.now();

/** Tests: the clock the 30-day inflow window is measured by. A Decision's own open and close times keep the real clock. */
export function setGrantCapClockForTests(now: (() => number) | null): void {
    grantCapClock = now ?? (() => Date.now());
}

export interface CommonsGrantCap {
    /** What the Commons holds now, in whole cents (negative when it is in deficit). */
    heldCents: number;
    /** What flowed into the Commons over the last 30 days, in whole cents. */
    inflowCents: number;
    /** The biggest grant that can be proposed now: held + inflow, in whole cents. */
    capCents: number;
}

/** A figure in these English words (whole hundredths, never below 0 shown as negative): formatHundredths. */
function beansText(cents: number): string {
    return formatHundredths(Math.abs(cents), 'en');
}

/**
 * What the Commons could plausibly pay a grant proposed now: what it holds plus what flowed into it over the last 30
 * days. A bigger grant is refused before anyone votes, because if it passed it would sit in the one-slot funding queue
 * for up to 90 days and every other grant that passed short of funds would be refused ("Funding queue is full").
 *
 * The inflow is measured from the ledger, over `transactions` rows timestamped in (asOf − 30 days, asOf]:
 *   - `amount` of every row whose to_pubkey is COMMONS_POOL: the circulation fee (engine/audit.ts persistDecayEvents,
 *     ids demurrage_*) and every moveToCommons (an enterprise's surplus over its ceiling, a treasury's sweep, the
 *     cross-node fee, a pruned member's balance);
 *   - plus `tax_fee` on every row: the 1.5% market fee on a completed trade, which ledger.transfer credits straight to
 *     the pot while the row itself is written to the seller.
 * Nothing paid OUT of the Commons is subtracted: the figure is what came in, as decided. Float dust an escrow gives up
 * (under a millionth of a Bean, ledger.ts #160) writes no row and is not counted.
 */
export function commonsGrantCap(asOfMs: number = grantCapClock()): CommonsGrantCap {
    const asOf = new Date(asOfMs);
    const cutoff = new Date(asOfMs - GRANT_CAP_WINDOW_DAYS * DAY_MS);
    // The date-only prefix lets SQLite use idx_transactions_timestamp; julianday() then reads both stored forms exactly
    // (the code's ISO-8601, and SQLite datetime()'s 'YYYY-MM-DD HH:MM:SS', see parseDbTime).
    const row = db.prepare(`
        SELECT
            COALESCE(SUM(CASE WHEN to_pubkey = 'COMMONS_POOL' THEN amount_c ELSE 0 END), 0) AS into_pool,
            COALESCE(SUM(COALESCE(fee_c, 0)), 0) AS fees
        FROM transactions
        WHERE timestamp >= @cutoffDay
          AND julianday(timestamp) > julianday(@cutoff)
          AND julianday(timestamp) <= julianday(@asOf)
    `).get({
        cutoffDay: cutoff.toISOString().slice(0, 10),
        cutoff: cutoff.toISOString(),
        asOf: asOf.toISOString(),
    }) as { into_pool: number; fees: number };
    // Whole hundredths already: the pot and every row's amount_c and fee_c.
    const heldCents = getCommonsBalanceExact();
    const inflowCents = Number(row.into_pool) + Number(row.fees);
    return { heldCents, inflowCents, capCents: heldCents + inflowCents };
}

/** What a member reads when the Commons figures aren't numbers, so there is no cap to quote. */
export const GRANT_CAP_UNKNOWN = word("Grants can't be proposed until the Commons figures are fixed. Nothing has moved.");

/** The sentence a member sees when their grant is over the cap. */
export function grantCapRefusal(cap: CommonsGrantCap): string {
    // A cap that isn't a finite number has no figure to quote ("Infinity Beans"); say what is wrong instead.
    if (!Number.isFinite(cap.capCents)) return GRANT_CAP_UNKNOWN;
    const figures = { held: beansText(cap.heldCents), inflow: beansText(cap.inflowCents), days: GRANT_CAP_WINDOW_DAYS, most: beansText(Math.max(0, cap.capCents)) };
    return cap.heldCents < 0
        ? tr('This grant is bigger than the Commons could pay: it owes {held} Beans and took in {inflow} Beans over the last {days} days, so the most you can ask for now is {most} Beans.', figures)
        : tr('This grant is bigger than the Commons could pay: it holds {held} Beans and took in {inflow} Beans over the last {days} days, so the most you can ask for now is {most} Beans.', figures);
}

/**
 * A grant proposal's amount against the cap. Throws the member's sentence; writes nothing. A grant with no usable amount
 * could never be paid (preflightAssert blocks it), so it gets its plain answer here instead of a vote. A cap of 0 or
 * less refuses every grant outright: the 1e-6 float allowance would otherwise let a sliver of a Bean through, to be
 * queued unpayable on a new node's empty Commons. To the cent, as every payment a member makes is (LED-05): a part of a
 * cent would be paid as it is and land in a hardship shield rounded to a cent (state-engine.ts sweepRepayment).
 */
function assertGrantWithinCap(params: any): void {
    // Whole hundredths above 0 (the params' amount_c): anything else could never be paid.
    const amount = params?.amount_c;
    if (!isHundredths(amount) || amount <= 0) throw new Error(GRANT_AMOUNT_ERROR);
    // While the pot is unknown there is no cap to measure against: NaN or Infinity made both tests below false, and a
    // grant of any size was opened for a vote (#1465 re-review, NB-1). Refused in the pause words, and nothing is written.
    if (potIsUnknown()) throw new CommonsPotUnknownError();
    const cap = commonsGrantCap();
    // Fails closed: a cap that isn't a finite number refuses, never lets through.
    if (!isHundredths(cap.capCents) || cap.capCents <= 0 || amount > cap.capCents) throw new Error(grantCapRefusal(cap));
}

// ── Decision Lifecycle ──────────────────────────────────────────────────

/** A Decision's title or description over its limit, in the words both apps show (#1493). */
export const DECISION_TITLE_TOO_LONG = textTooLongMessage("A Decision's title", DECISION_TITLE_LIMIT);
export const DECISION_DESCRIPTION_TOO_LONG = textTooLongMessage("A Decision's description", DECISION_DESCRIPTION_LIMIT);

/**
 * What a vote on removing this member records when it opens (pauseMember; a member's proposal recorded it too, before
 * removal by vote S3), so its voters can weigh it: their name, balance and any debt, and what the Commons holds, from the
 * ledger. The balance and the debt go to those voters and the member only (decisionForReader).
 */
export function removalBalanceParams(subjectPubkey: string, nameGiven?: any): { memberName: any; debt_c: number; commonsPool_c: number; balance_c: number } {
    const member = getMember(subjectPubkey);
    const accRow = db.prepare("SELECT balance_c FROM accounts WHERE public_key = ?").get(subjectPubkey) as { balance_c: number } | undefined;
    const memberBalance = accRow !== undefined ? accRow.balance_c : (getBalance(subjectPubkey)?.balance_c ?? 0);
    return {
        memberName: member?.callsign || nameGiven || subjectPubkey.slice(0, 8),
        debt_c: memberBalance < 0 ? Math.abs(memberBalance) : 0, // Authoritatively computed from ledger, whole hundredths
        commonsPool_c: getCommonsBalanceExact(), // Authoritatively computed from ledger, whole hundredths
        balance_c: memberBalance,
    };
}

export interface CreateDecisionOptions {
    authorPubkey: string;
    title: string;
    description: string;
    touches: DecisionTouch;
    effect: DecisionEffect;
    subject?: string | null;
    params?: any;
    closesAt?: string; // Optional override for tests; defaults to 7 days
}

/**
 * Propose a new Community Decision.
 * Enforces:
 * - Author standing and single-open limit.
 * - Mandatory franchise alignment with what it touches.
 * - Fixed 7-day duration (closes on tick).
 */
export function createDecision(opts: CreateDecisionOptions): Decision {
    assertPlainTablesWritable();
    // First: a node with formal Decisions off opens none, whatever the effect (an unknown one included). Then a
    // Decision this node can't carry out gets the plain answer, whoever proposes it. An unknown effect falls through
    // to the checks below as before.
    assertDecisionsOn();
    if (Object.prototype.hasOwnProperty.call(TOUCHES_FOR_EFFECT, opts.effect)) assertEffectAllowedHere(opts.effect);
    const check = checkCanProposeDecision(opts.authorPubkey);
    if (!check.ok) {
        throw new Error(check.error || 'Cannot propose decision');
    }
    // The list of Decisions sends every one's title and description whole, unpaged (#1493): each held to its limit.
    const title = typeof opts.title === 'string' ? replaceLoneSurrogates(opts.title) : opts.title;
    if (typeof title === 'string' && !fitsTextLimit(title, DECISION_TITLE_LIMIT)) throw new Error(DECISION_TITLE_TOO_LONG);
    const description = typeof opts.description === 'string' ? replaceLoneSurrogates(opts.description) : opts.description;
    if (typeof description === 'string' && !fitsTextLimit(description, DECISION_DESCRIPTION_LIMIT)) {
        throw new Error(DECISION_DESCRIPTION_TOO_LONG);
    }

    if (!Object.prototype.hasOwnProperty.call(TOUCHES_FOR_EFFECT, opts.effect)) {
        throw new Error(`Unknown decision effect '${opts.effect}'`);
    }
    if (SYSTEM_ONLY_EFFECTS.has(opts.effect)) {
        throw new Error(`'${opts.effect}' Decisions are opened by the node when an admin suspends someone, not proposed`);
    }
    // An enterprise's own vote is opened in that enterprise (createScopedDecision), never as a community Decision.
    if (SCOPED_EFFECTS.has(opts.effect)) throw new Error(SCOPED_EFFECT_NOT_COMMUNITY);

    if (opts.touches !== TOUCHES_FOR_EFFECT[opts.effect]) {
        throw new Error(`Invalid touch '${opts.touches}' for effect '${opts.effect}'. Expected '${TOUCHES_FOR_EFFECT[opts.effect]}'.`);
    }
    // An account its owner deleted can't be brought back (Marty's card removed-member-delete, 2026-09-27): they rejoin with
    // a new invite. A vote already open when they deleted it closes without doing anything (preflightAssert).
    if (opts.effect === 'reinstate_member' && opts.subject && isDeletedByOwner(opts.subject)) {
        throw new Error(OWNER_DELETED_REFUSAL);
    }
    // Refused before anyone votes on it, not after (NODE_OPERATOR_EFFECTS). One whose role comes after it opens is
    // caught when it would be carried out (preflightAssert).
    if (NODE_OPERATOR_EFFECTS.has(opts.effect) && opts.subject && heldPrivilegedRole(opts.subject)) {
        throw new Error(NODE_OPERATOR_VOTE_REFUSAL);
    }
    // A vote on removing a member opens only with an admin's pause (pauseMember), never from a proposal, a member's or an
    // admin's (REMOVAL_FOLLOWS_A_PAUSE). One proposed before then still ends as any Decision does.
    if (opts.effect === 'remove_member') throw new Error(REMOVAL_FOLLOWS_A_PAUSE);

    // A debt is forgiven only while it is open (design §4.2 (c)); its subject is the record's id, never a name.
    // Its params are the record's own figures, whatever the proposer sent: both apps draw the Decision's title and
    // description from them in each voter's language (core names-list-debts.ts decisionShownWords; sweep B18 T6).
    let debtFigures: { owed_c: number; repaid_c: number } | null = null;
    if (opts.effect === 'forgive_debt') {
        const debt = typeof opts.subject === 'string' ? debtRecord(opts.subject) : undefined;
        if (!debt || debt.status !== 'open') throw new Error(word('Name an open debt record to forgive.'));
        debtFigures = { owed_c: debt.amount_c, repaid_c: debt.repaid_c };
    }

    // Before anything is written: a grant bigger than the Commons could pay is refused now, not after a vote.
    if (GRANT_EFFECTS.has(opts.effect)) assertGrantWithinCap(opts.params);

    const id = crypto.randomUUID();
    const franchise = franchiseForTouch(opts.touches);
    const now = new Date();
    const opensAt = now.toISOString();
    const closesAt = opts.closesAt || new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const finalParams = debtFigures ? { ...debtFigures } : opts.params !== undefined && opts.params !== null ? { ...opts.params } : opts.params;
    // A pause's own vote is the node's alone (isPauseVote): a member's proposal never carries its marks.
    if (finalParams && typeof finalParams === 'object') {
        for (const mark of PAUSE_VOTE_MARKS) delete finalParams[mark];
    }
    const serializedParams = finalParams !== undefined && finalParams !== null ? JSON.stringify(finalParams) : null;

    db.prepare(`
        INSERT INTO decisions (
            id, author_pubkey, title, description, touches, effect, subject, params,
            franchise, status, opens_at, closes_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)
    `).run(
        id,
        opts.authorPubkey,
        title,
        description,
        opts.touches,
        opts.effect,
        opts.subject || null,
        serializedParams,
        franchise,
        opensAt,
        closesAt,
        opensAt,
        opensAt
    );

    const decision = getDecision(id)!;
    broadcast({ type: 'decision_created', decision: publicDecision(decision) });
    return decision;
}

export function getDecision(id: string): Decision | null {
    const row = db.prepare('SELECT * FROM decisions WHERE id = ?').get(id);
    return row ? rowToDecision(row) : null;
}

/**
 * The community's Decisions, newest first. A scoped one (an enterprise's keepers' vote) is never here: its readers are
 * its keepers (getScopedDecisions), and an app from before scopes shows nothing it can't place.
 */
export function getAllDecisions(status?: DecisionStatus): Decision[] {
    if (status) {
        const rows = db.prepare("SELECT * FROM decisions WHERE status = ? AND scope_kind = 'community' ORDER BY created_at DESC").all(status);
        return rows.map(rowToDecision);
    }
    const rows = db.prepare("SELECT * FROM decisions WHERE scope_kind = 'community' ORDER BY created_at DESC").all();
    return rows.map(rowToDecision);
}

export function getOpenDecisions(): Decision[] {
    return getAllDecisions('open');
}

/**
 * Cast or update a vote on an open Decision.
 * - 1m1v: 1 vote, cost = 1.
 * - Quadratic: voteCount votes in support or opposition, cost = voteCount².
 */
export function castDecisionVote(
    decisionId: string,
    voterPubkey: string,
    support: boolean,
    voteCount = 1,
    signature?: string,
    /** The scope the calling route serves: a Decision of any other scope is answered as one that doesn't exist. */
    scope?: Decision['scopeKind'],
): { success: boolean; creditsUsed: number; error?: string; code?: typeof FEATURE_OFF } {
    assertPlainTablesWritable();
    // A node with formal Decisions off takes no vote, on any Decision, open or not (routes answer 404 feature_off).
    if (!decisionsOn()) return { success: false, creditsUsed: 0, error: featureOffMessage('decisions'), code: FEATURE_OFF };
    const decision = getDecision(decisionId);
    if (!decision || (scope && decision.scopeKind !== scope)) return { success: false, creditsUsed: 0, error: word('Decision not found') };
    if (madeWithoutVote(decision)) {
        return {
            success: false,
            creditsUsed: 0,
            error: tr('Nobody votes on this suspension: community votes were switched off on this node when it was made, so it lifts by itself on {date}, or sooner if a moderator lifts it',
                { date: decision.closesAt.slice(0, 10) }),
        };
    }
    if (decision.status !== 'open') return { success: false, creditsUsed: 0, error: tr('Decision is {status}', { status: decision.status }) };
    if (parseDbTime(decision.closesAt) <= Date.now()) {
        return { success: false, creditsUsed: 0, error: word('Voting window has closed') };
    }

    if (decision.scopeKind !== 'community') return castScopedVote(decision, voterPubkey, support, signature);

    // A vote a jury decides takes its jurors' votes only (DESIGN-removal-jury-fable.md §8): everyone else reads the card.
    // And a juror's whatever their credit (checkJurorEligibility).
    const elig = juryOf(decision) ? checkJurorEligibility(voterPubkey, decision) : checkVoterEligibility(voterPubkey, decision);
    if (!elig.ok) return { success: false, creditsUsed: 0, error: elig.error };

    const num = Number(voteCount);
    if (!Number.isFinite(num) || num < 1) {
        return { success: false, creditsUsed: 0, error: 'voteCount must be a positive finite integer' };
    }
    const count = Math.floor(num);
    let weight = 1;
    let creditCost = 1;

    if (decision.franchise === 'quadratic_trade') {
        creditCost = count * count;
        weight = count;
        const credits = getVoiceCredits(voterPubkey);
        if (credits <= 0 && !hasCompletedTrade(voterPubkey)) {
            return { success: false, creditsUsed: 0, error: NO_TRADE_POOL_VOTE_ERROR };
        }
        if (creditCost > credits) {
            return {
                success: false,
                creditsUsed: 0,
                error: `${count} ${count === 1 ? 'vote costs' : 'votes cost'} ${creditCost} voice credits, and you have ${Math.floor(credits)}.`,
            };
        }
    }

    const now = new Date().toISOString();
    db.prepare(`
        INSERT INTO decision_votes (
            decision_id, voter_pubkey, support, weight, credits_used, signature, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(decision_id, voter_pubkey) DO UPDATE SET
            support = excluded.support,
            weight = excluded.weight,
            credits_used = excluded.credits_used,
            signature = excluded.signature,
            updated_at = excluded.updated_at
    `).run(
        decisionId,
        voterPubkey,
        support ? 1 : 0,
        weight,
        creditCost,
        signature || null,
        now,
        now
    );

    // Secret ballot (answer I): the announcement says only that the tally moved. Who voted, which way and
    // with what weight never leave the node; clients refetch the totals.
    broadcast({ type: 'decision_vote_cast', decisionId });

    return { success: true, creditsUsed: creditCost };
}

export interface OwnDecisionVote {
    support: boolean;
    /** Votes cast: always 1 for one-member-one-vote; the chosen count on a quadratic pool Decision. */
    voteCount: number;
    creditsUsed: number;
    updatedAt: string;
}

/**
 * One voter's own votes, keyed by decision id. Callers pass the authenticated actor only —
 * this is how a member sees their own vote without the list exposing anyone else's.
 */
export function getOwnDecisionVotes(voterPubkey: string, decisionIds?: string[]): Map<string, OwnDecisionVote> {
    const rows = db.prepare(
        'SELECT decision_id, support, weight, credits_used, updated_at FROM decision_votes WHERE voter_pubkey = ?'
    ).all(voterPubkey) as any[];
    const wanted = decisionIds ? new Set(decisionIds) : null;
    const out = new Map<string, OwnDecisionVote>();
    for (const r of rows) {
        if (wanted && !wanted.has(r.decision_id)) continue;
        out.set(r.decision_id, {
            support: r.support === 1,
            voteCount: r.weight,
            creditsUsed: r.credits_used,
            updatedAt: r.updated_at,
        });
    }
    return out;
}

export function getDecisionVotes(decisionId: string): DecisionVote[] {
    const rows = db.prepare('SELECT * FROM decision_votes WHERE decision_id = ? ORDER BY created_at ASC').all(decisionId) as any[];
    return rows.map(r => ({
        decisionId: r.decision_id,
        voterPubkey: r.voter_pubkey,
        support: r.support,
        weight: r.weight,
        creditsUsed: r.credits_used,
        signature: r.signature || undefined,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
    }));
}

/**
 * Tally votes for a decision.
 *
 * A vote on removing a member (removal by vote S6, design §5): its subject's own vote is never counted, nor them in its
 * electorate (getDecisionElectorate), whatever a row says (castDecisionVote refuses it; a vote cast before that rule, or a
 * row a restore carried, would otherwise still count); it passes only with at least REMOVAL_MIN_YES Yes votes; and a
 * pause's own vote too few could vote on says so (`tooFewToVote`: fewer than QUORUM_FLOOR in its electorate, so its
 * quorum can't be met).
 */
export function tallyDecision(decisionId: string, asOfTime?: number): DecisionTally {
    const decision = getDecision(decisionId);
    if (!decision) throw new Error(`Decision ${decisionId} not found`);
    if (decision.scopeKind !== 'community') return tallyScopedDecision(decision);

    const jury = juryOf(decision);
    if (jury) return tallyJury(decision, jury);
    const removal = decision.effect === 'remove_member';
    // On a branch's vote, nobody on its list (removalSubjects).
    const subjects = new Set(removal ? removalSubjects(decision) : []);
    const votes = getDecisionVotes(decisionId).filter(v => !subjects.has(v.voterPubkey));
    const totalVoters = votes.length;
    const electorate = getDecisionElectorate(decision, asOfTime);
    const quorumRatio = quorumRatioForEffect(decision.effect, decision.touches);
    const quorumRequired = getQuorumRequired(decision, asOfTime, electorate);
    const quorumMet = totalVoters >= quorumRequired;

    let yesWeight = 0;
    let noWeight = 0;
    let yesVotes = 0;
    for (const v of votes) {
        if (v.support === 1) { yesWeight += v.weight; yesVotes++; }
        else noWeight += v.weight;
    }
    const totalWeight = yesWeight + noWeight;
    const supportRatio = totalWeight > 0 ? yesWeight / totalWeight : 0;
    const thresholdRequired = thresholdForEffect(decision.effect, decision.touches);
    const minYes = removal ? REMOVAL_MIN_YES : 0;

    // Ties fail (§3.4). Quorum failures expire as unresolved. A removal needs its Yes floor too (design §5 point 1).
    const passed = quorumMet && totalWeight > 0 && supportRatio >= thresholdRequired && yesWeight > noWeight && yesVotes >= minYes;

    return {
        decisionId,
        status: decision.status,
        totalVoters,
        electorate,
        quorumRatio,
        quorumRequired,
        quorumMet,
        yesWeight,
        noWeight,
        totalWeight,
        supportRatio,
        thresholdRequired,
        passed,
        ...(removal ? { minYes, tooFewToVote: isPauseVote(decision) && !quorumMet && electorate < QUORUM_FLOOR } : {}),
    };
}

/**
 * The tally of a vote a jury decides (DESIGN-removal-jury-fable.md §5), over its roll only: a vote counts while its juror is
 * seated (`on`), never one of a member passed over, gone silent or gone (slice J2 writes those), nor anyone not drawn, nor
 * an account it is on (its subject, or a branch's every one), whatever a row says. It passes with at least `mustVote` cast,
 * two-thirds of them Yes, at least `minYes` Yes, and more Yes than No (juryPasses); fewer cast is a missed quorum, which
 * lifts the pause as any removal's does.
 */
function tallyJury(decision: Decision, jury: JuryParams): DecisionTally {
    const rows = countedJuryVotes(decision);
    const yes = rows.filter(r => r.support === 1).length;
    const no = rows.length - yes;
    return {
        decisionId: decision.id,
        status: decision.status,
        totalVoters: rows.length,
        electorate: jury.size,
        quorumRatio: jury.mustVote / jury.size,
        quorumRequired: jury.mustVote,
        quorumMet: rows.length >= jury.mustVote,
        yesWeight: yes,
        noWeight: no,
        totalWeight: rows.length,
        supportRatio: rows.length > 0 ? yes / rows.length : 0,
        thresholdRequired: 2 / 3,
        passed: juryPasses(yes, no, jury),
        minYes: jury.minYes,
        tooFewToVote: false,
        decider: 'jury',
        turnout: { voted: rows.length, size: jury.size, mustVote: jury.mustVote },
    };
}

/**
 * The votes a jury's tally counts (tallyJury), by voter: each of a juror seated (`on`) now, never one of an account the vote
 * is on (removalSubjects: its subject, or every account on a branch's list, whose subject is null: J2c), whatever a row says.
 */
function countedJuryVotes(decision: Decision): Array<{ voter: string; support: number }> {
    return db.prepare(`
        SELECT v.voter_pubkey AS voter, v.support FROM decision_votes v
        JOIN decision_electors e ON e.decision_id = v.decision_id AND e.member_pubkey = v.voter_pubkey
             AND e.role_at_open = 'juror' AND e.status = 'on'
        WHERE v.decision_id = ? AND v.voter_pubkey NOT IN (SELECT value FROM json_each(?))
    `).all(decision.id, JSON.stringify(removalSubjects(decision))) as Array<{ voter: string; support: number }>;
}

/** A tally with which way the votes went left off: how many voted, and what it needs. */
export type TurnoutTally = Omit<DecisionTally, 'yesWeight' | 'noWeight' | 'totalWeight' | 'supportRatio' | 'passed'>;

/**
 * The tally as members read it. While a vote a jury decides is open, how many have voted and nothing of which way
 * (DESIGN-removal-jury-fable.md §8: "12 jurors, 7 have voted", never the split), so no juror is pressed by a running score;
 * once it closes, the totals. Every other vote's tally as it is.
 */
export function tallyForReader(decision: Decision, tally: DecisionTally): DecisionTally | TurnoutTally {
    if (!juryOf(decision) || decision.status !== 'open') return tally;
    const { yesWeight: _y, noWeight: _n, totalWeight: _t, supportRatio: _s, passed: _p, ...turnout } = tally;
    return turnout;
}

/**
 * When a seated juror's answer, Serve or Step aside, is due (slice J2b): JURY_ANSWER_HOURS after their seat, not counting
 * the time formal Decisions were off since (juryHeldMs, as settleOpenJuries counts it), or the vote's close if that comes
 * first; null once they answered Serve. A vote answers too (settleOpenJuries), and the app knows of one from the reader's
 * own `myVote`; it moves nothing here, so two jurors seated together read the same whoever voted.
 */
function jurorAnswerBy(decision: Decision, juror: string): string | null {
    const seat = jurySeatsOf(decision.id).find(s => s.key === juror);
    if (!seat || seat.answeredAt) return null;
    const seatedAt = parseDbTime(seat.seatedAt);
    const due = seatedAt + JURY_ANSWER_HOURS * HOUR_MS + juryHeldMs(seatedAt, Date.now());
    return new Date(Math.min(due, parseDbTime(decision.closesAt))).toISOString();
}

/**
 * What a member reads of a jury (GET /api/commons/decisions/:id/jury; DESIGN-removal-jury-fable.md §3, §8): the pool it was
 * drawn from, sorted as hashed, each with their name here now, so anyone can recompute the hash and the draw (@beanpool/core
 * checkJuryDraw) and hold the pool against the People list; the draw's public facts, its `subject` the key it was drawn
 * for (JuryParams.subject); and where the reader stands on it, in neutral words (DESIGN-removal-jury-j2-calls-fable.md
 * call 2 point 4, J2a): `seated`, with when their answer is due (`answerBy`, slice J2b); `not_seated` for a juror who was
 * seated and is no longer (gone silent or gone, J2b); or null. A member passed over at the draw reads null, as a member not
 * drawn does, so nothing they read says the node knows of a link between them and the member; and so does one who stepped
 * aside (J2b writes them as the walk writes one passed over, answerJurySeat).
 *
 * While it is open nobody else on it is named. Once it closes, two lists and no more (call 2 point 2): `voted`, the seated
 * jurors whose votes are the tally, never which way; and `didNotServe`, everyone else the walk reached, passed over at the
 * draw, stepped aside, gone silent, gone, or seated and not voting, never which of those or when. Both in draw order, each
 * entry the same shape: the key now, the name now, and `drawnAs`, the key it was drawn as (juryDrawnAs, the same unless a
 * re-key moved it since), so Check the draw runs over the two lists together. Null for a vote no jury decides.
 *
 * A branch's vote (call 4, J2c) is on several accounts and has no one subject: `subject` is null, `root` the key its draw
 * was made for (the branch's root, as it was when the vote opened, JuryParams.subject: Check the draw seeds with it), and
 * `branch` the accounts it is on now (its card's list, each as a pool entry is). The pool leaves out every account the card
 * names (drawRemovalJury): those on its list when it opened (`branch`, and `lifted` since) and the established ones left off.
 */
export function juryForReader(decision: Decision, reader: string): Record<string, unknown> | null {
    const jury = juryOf(decision);
    const pool = jury ? juryPoolOf(decision.id) : null;
    if (!jury || !pool) return null;
    const drawnFor = jury.subject ?? decision.subject ?? '';
    const roll = juryRollOf(decision.id);
    const mine = roll.find(r => r.key === reader)?.status;
    const ofBranch = isBranchVote(decision)
        ? { subject: null, root: drawnFor, branch: removalSubjects(decision).map(k => ({ publicKey: k, callsign: callsignOf(k) })) }
        : { subject: drawnFor };
    const facts = {
        decisionId: decision.id, ...ofBranch, snapshotDate: jury.snapshotDate, rosterHash: jury.rosterHash,
        poolSize: jury.poolSize, size: jury.size, mustVote: jury.mustVote, minYes: jury.minYes,
        pool: pool.map(k => ({ publicKey: k, callsign: callsignOf(k) })),
        you: mine === 'on' ? 'seated' : mine === 'silent' || mine === 'left' ? 'not_seated' : null,
        // A seated juror's own answer is due by then (slice J2b): null once they answered Serve. Nobody else's is told.
        ...(mine === 'on' && decision.status === 'open' ? { answerBy: jurorAnswerBy(decision, reader) } : {}),
    };
    if (decision.status === 'open') return facts;
    const drawnAs = juryDrawnAs(roll.map(r => r.key), new Set(pool));
    const rank = new Map(juryOrder(pool, drawnFor, jury.snapshotDate).order.map((k, i) => [k, i]));
    const place = (k: string) => rank.get(drawnAs.get(k) ?? k) ?? Number.MAX_SAFE_INTEGER;
    const inOrder = roll.map(r => r.key).sort((a, b) => place(a) - place(b) || (a < b ? -1 : a > b ? 1 : 0));
    const counted = new Set(countedJuryVotes(decision).map(v => v.voter));
    const entry = (k: string) => ({ publicKey: k, callsign: callsignOf(k), drawnAs: drawnAs.get(k) ?? k });
    return {
        ...facts,
        voted: inOrder.filter(k => counted.has(k)).map(entry),
        didNotServe: inOrder.filter(k => !counted.has(k)).map(entry),
    };
}

// ── Execution Engine (§3.7) ─────────────────────────────────────────────

/**
 * Pre-flight assertion for a decision.
 * Returns:
 * - 'ok': assertions pass, ready to execute.
 * - 'void': subject is dead/deleted -> transition to execution_void.
 * - 'insufficient_funds': pool has insufficient funds -> transition to passed_queued_for_funds.
 * - 'blocked': invalid state/parameters -> transition to execution_blocked.
 */
export function preflightAssert(decision: Decision): {
    status: 'ok' | 'void' | 'insufficient_funds' | 'blocked' | 'wait';
    reason?: string;
} {
    if (decision.scopeKind !== 'community') return preflightScoped(decision);
    // 0. A switch this node runs with off: nothing to execute (config/node-profile.ts).
    const off = switchOffFor(decision.effect);
    if (off === 'decisions') return { status: 'blocked', reason: DECISIONS_OFF_NOT_CARRIED_OUT };
    if (off) return { status: 'blocked', reason: `${off} is switched off on this node` };

    // 1. Check subject existence
    if (decision.touches === 'member') {
        if (!decision.subject) return { status: 'blocked', reason: 'Missing member subject' };
        const member = getMember(decision.subject);
        if (decision.effect !== 'reinstate_member' && (!member || member.status === 'pruned')) {
            return { status: 'void', reason: 'Subject member does not exist or was already pruned' };
        }
        if (decision.effect === 'reinstate_member' && !member) {
            return { status: 'void', reason: 'Subject member does not exist' };
        }
        // Its owner deleted the account while the vote was open: nothing brings it back (createDecision refuses a new one).
        if (decision.effect === 'reinstate_member' && isDeletedByOwner(decision.subject)) {
            return { status: 'void', reason: OWNER_DELETED_REFUSAL };
        }
    }

    if (NODE_OPERATOR_EFFECTS.has(decision.effect)) {
        if (!decision.subject) return { status: 'blocked', reason: 'Missing member subject' };
        // An owner or admin now, whatever they were when it opened: the sole owner, a co-owner, an admin (§3.8).
        if (heldPrivilegedRole(decision.subject)) {
            return { status: 'blocked', reason: `${NODE_OPERATOR_VOTE_REFUSAL} (§3.8)` };
        }
    }

    if (decision.effect === 'grant_enterprise') {
        if (!decision.subject) return { status: 'blocked', reason: 'Missing enterprise subject' };
        const enterprise = getMember(decision.subject);
        if (!enterprise || !enterprise.isTreasury) {
            return { status: 'void', reason: 'Subject enterprise does not exist or was archived' };
        }
        const amount = decision.params?.amount_c;
        if (!isHundredths(amount) || amount <= 0) {
            return { status: 'blocked', reason: 'Invalid grant amount' };
        }
        if (getCommonsBalanceExact() < amount) {
            return { status: 'insufficient_funds', reason: `Insufficient pool funds: requires ${formatHundredths(amount, 'en')}, available ${formatHundredths(getCommonsBalanceExact(), 'en')}` };
        }
    }

    if (decision.effect === 'grant_hardship') {
        if (!decision.subject) return { status: 'blocked', reason: 'Missing hardship grant recipient' };
        const recipient = getMember(decision.subject);
        if (!recipient || recipient.status === 'pruned' || recipient.isTreasury) {
            return { status: 'void', reason: 'Invalid or missing hardship recipient member' };
        }
        const amount = decision.params?.amount_c;
        if (!isHundredths(amount) || amount <= 0) {
            return { status: 'blocked', reason: 'Invalid hardship grant amount' };
        }
        if (getCommonsBalanceExact() < amount) {
            return { status: 'insufficient_funds', reason: `Insufficient pool funds: requires ${formatHundredths(amount, 'en')}, available ${formatHundredths(getCommonsBalanceExact(), 'en')}` };
        }
    }

    if (decision.effect === 'forgive_debt') {
        const debt = decision.subject ? debtRecord(decision.subject) : undefined;
        if (!debt) return { status: 'void', reason: 'The debt record is gone' };
        if (debt.status !== 'open') return { status: 'void', reason: `The debt is ${debt.status} already` };
    }

    if (decision.effect === 'write_off_deficit') {
        if (!decision.subject) return { status: 'blocked', reason: 'Missing enterprise subject' };
        const enterprise = getMember(decision.subject);
        if (!enterprise || !enterprise.isTreasury) {
            return { status: 'void', reason: 'Subject enterprise does not exist or was archived' };
        }
        const entAccount = ledger.getAccount(decision.subject);
        const deficit = entAccount && entAccount.balance_c < 0 ? Math.abs(entAccount.balance_c) : 0;
        // A deficit that isn't a finite number is a corrupted balance, not one to queue and wait on for 90 days.
        if (!isHundredths(deficit)) {
            return { status: 'blocked', reason: 'Invalid enterprise deficit' };
        }
        if (deficit > 0 && getCommonsBalanceExact() < deficit) {
            return { status: 'insufficient_funds', reason: `Insufficient pool funds: requires ${formatHundredths(deficit, 'en')}, available ${formatHundredths(getCommonsBalanceExact(), 'en')}` };
        }
    }

    return { status: 'ok' };
}

/**
 * Executes a passed decision inside a single conservingTransaction (BEGIN IMMEDIATE).
 * Reversible flips and money execute immediately.
 * Destructive removal sets 7-day grace period and suspends member.
 */
export function executeDecision(decisionId: string): { success: boolean; status: DecisionStatus; error?: string } {
    assertPlainTablesWritable();
    const decision = getDecision(decisionId);
    if (!decision) return { success: false, status: 'execution_blocked', error: word('Decision not found') };

    // Idempotency: if already executed or void, return current status
    if (decision.status === 'executed' || decision.status === 'execution_void') {
        return { success: true, status: decision.status };
    }

    if (decision.status === 'admin_halted' || decision.status === 'failed' || decision.status === 'unresolved') {
        return { success: false, status: decision.status, error: tr('Cannot execute decision in status {status}', { status: decision.status }) };
    }

    const now = new Date().toISOString();
    // Keeping an emergency suspension is the one effect a block would turn into a sanction with no end: with formal
    // Decisions off nothing keeps it, so it lifts, as a vote that did not pass would. So does one made while they were
    // off, whatever the switch says now (madeWithoutVote). A pause's own vote is the same: no vote removes anyone with
    // them off, and its pause never outlives it.
    const pauseVote = isPauseVote(decision);
    if (((decision.effect === 'keep_suspension' && (!decisionsOn() || madeWithoutVote(decision))) || (pauseVote && !decisionsOn()))
        && (decision.status === 'open' || decision.status === 'passed')) {
        const why = pauseVote ? NO_VOTE_PAUSE_ENDED : decisionsOn() ? NO_VOTE_SUSPENSION_MADE_ENDED : NO_VOTE_SUSPENSION_ENDED;
        closeUnkeptSuspension(decision, 'unresolved', why, now, { actor: 'SYSTEM', how: 'the suspension ended' });
        return { success: false, status: 'unresolved', error: why };
    }

    // Needs the pot, and the pot is unknown: waits in its status, before the preflight (which reads the pot) and before
    // anything is written. Retried by the tick. A Decision that moves no Beans goes on below whatever the pot is.
    if ((POT_EFFECTS.has(decision.effect) || decision.effect === 'pay_out') && potIsUnknown()) {
        waitForPot(decision, now);
        return { success: false, status: decision.status, error: WAITING_FOR_POT };
    }

    // A branch's vote that passed (or an owner decided, too few being able to vote): its own grace window (startBranchGrace).
    if (pauseVote && isBranchVote(decision)) return startBranchGrace(decision, now);

    const preflight = preflightAssert(decision);

    if (preflight.status === 'void') {
        db.prepare(
            "UPDATE decisions SET status = 'execution_void', executed_at = ?, execution_reason = ?, updated_at = ? WHERE id = ?"
        ).run(now, preflight.reason || 'Subject dead', now, decisionId);
        announceDecisionUpdated(decisionId);
        return { success: false, status: 'execution_void', error: preflight.reason };
    }

    if (preflight.status === 'insufficient_funds') {
        const existingQueued = (db.prepare(
            "SELECT COUNT(*) as c FROM decisions WHERE status = 'passed_queued_for_funds' AND id != ?"
        ).get(decisionId) as any)?.c || 0;

        if (existingQueued >= 1) {
            db.prepare(
                "UPDATE decisions SET status = 'execution_blocked', execution_error = 'Funding queue full: maximum 1 queued grant permitted per §3.7', updated_at = ? WHERE id = ?"
            ).run(now, decisionId);
            announceDecisionUpdated(decisionId);
            return { success: false, status: 'execution_blocked', error: word('Funding queue is full (max 1 queued grant per §3.7)') };
        }

        db.prepare(
            "UPDATE decisions SET status = 'passed_queued_for_funds', execution_reason = ?, updated_at = ? WHERE id = ?"
        ).run(preflight.reason || 'Queued for pool funds', now, decisionId);
        announceDecisionUpdated(decisionId);
        return { success: true, status: 'passed_queued_for_funds' };
    }

    // An enterprise an admin suspended or disabled: a keepers' vote outlives a temporary brake (§2.6). It stays passed and
    // the tick retries it, until 90 days after it closed.
    if (preflight.status === 'wait') {
        if (Date.now() - parseDbTime(decision.closesAt) > SCOPED_WAIT_DAYS * DAY_MS) {
            db.prepare(
                "UPDATE decisions SET status = 'execution_void', executed_at = ?, execution_reason = ?, updated_at = ? WHERE id = ?"
            ).run(now, `${preflight.reason}. It waited ${SCOPED_WAIT_DAYS} days, so it is not carried out.`, now, decisionId);
            announceDecisionUpdated(decisionId);
            return { success: false, status: 'execution_void', error: preflight.reason };
        }
        if (decision.executionReason !== preflight.reason) {
            db.prepare("UPDATE decisions SET execution_reason = ?, updated_at = ? WHERE id = ?").run(preflight.reason, now, decisionId);
            announceDecisionUpdated(decisionId);
        }
        return { success: false, status: decision.status, error: preflight.reason };
    }

    if (preflight.status === 'blocked') {
        // A pause never outlives its vote (design §3.2): one whose removal can't be carried out (its subject holds an owner
        // or admin role, which no vote removes, §3.8) lifts the pause, as a vote that did not pass would.
        if (pauseVote) {
            closeUnkeptSuspension(decision, 'execution_blocked', preflight.reason || 'Preflight blocked', now, { actor: COMMUNITY_DECISION_ACTOR, how: 'the suspension lifted' });
            return { success: false, status: 'execution_blocked', error: preflight.reason };
        }
        db.prepare(
            "UPDATE decisions SET status = 'execution_blocked', execution_error = ?, updated_at = ? WHERE id = ?"
        ).run(preflight.reason || 'Preflight blocked', now, decisionId);
        announceDecisionUpdated(decisionId);
        return { success: false, status: 'execution_blocked', error: preflight.reason };
    }

    // Handle Destructive removal: 7-day grace window (§3.7, §3.8). A pause's own vote that passed starts it the same way:
    // the role its pause held aside stays under the same id (nothing is left in node_roles to hold again), for a halt in
    // the window to give back.
    if (decision.effect === 'remove_member') {
        const graceEndsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        // A removal too few could vote on, which an owner decided (removal by vote S6: ownerDecideTooFew, which the tick
        // passes here as the vote closes): the vote itself did not pass, so it is the owner's. Its record says so, as the
        // design words it, and owner_decision_carried_at marks it, in the same transaction as the grace window it opens: a
        // decision that is blocked or void here was never carried out, and its card never says it was.
        const byOwner = pauseVote && !!decision.ownerDecidedAt && !tallyDecision(decision.id).passed;
        const graceReason = `${byOwner ? `${DECIDED_BY_OWNER}. ` : ''}Member suspended. 7-day grace period active before destructive removal.`;
        try {
            // A plain transaction, not a conservingTransaction: the suspension moves no Beans, so it must not wait on the
            // pot's pre-flush (#1465 review, NB-1). The Beans move at the end of the grace window (adminPruneUser).
            db.transaction(() => {
                // Hold the member's node role aside before the suspension deletes it, so halting the removal
                // in its grace window gives it back exactly (as an emergency suspension does).
                db.prepare(`
                    INSERT INTO suspended_node_roles (decision_id, member_pubkey, role, granted_at, granted_by, session_epoch, break_glass_hash)
                    SELECT ?, member_pubkey, role, granted_at, granted_by, session_epoch, break_glass_hash
                    FROM node_roles WHERE member_pubkey = ?
                `).run(decisionId, decision.subject!);
                // Immediately suspend and freeze member
                setUserStatusRow(decision.subject!, 'disabled', { actor: COMMUNITY_DECISION_ACTOR, how: 'suspended for removal' });
                db.prepare('UPDATE members SET credit_frozen = 1 WHERE public_key = ?').run(decision.subject!);
                db.prepare(`
                    UPDATE decisions SET
                        status = 'execution_pending_grace',
                        grace_period_ends_at = ?,
                        execution_reason = ?,
                        owner_decision_carried_at = CASE WHEN ? THEN ? ELSE owner_decision_carried_at END,
                        updated_at = ?
                    WHERE id = ?
                `).run(graceEndsAt, graceReason, byOwner ? 1 : 0, now, now, decisionId);
            })();
            broadcast({ type: 'profile_updated', publicKey: decision.subject! });
            announceDecisionUpdated(decisionId);
            return { success: true, status: 'execution_pending_grace' };
        } catch (e: any) {
            // A pause's grace window that can't start leaves no pause behind: nothing would end it.
            if (pauseVote) {
                try {
                    closeUnkeptSuspension(decision, 'execution_blocked', e?.message || String(e), now, { actor: COMMUNITY_DECISION_ACTOR, how: 'the suspension lifted' });
                    return { success: false, status: 'execution_blocked', error: e?.message };
                } catch { /* recorded as any removal that can't start */ }
            }
            db.prepare(
                "UPDATE decisions SET status = 'execution_blocked', execution_error = ?, updated_at = ? WHERE id = ?"
            ).run(e?.message || String(e), now, decisionId);
            return { success: false, status: 'execution_blocked', error: e?.message };
        }
    }

    // Reversible state flips and money movements: single atomic commit
    try {
        let alreadyExecuted = false;
        const cancelledDecisionIds: string[] = [];
        const touchedEnterprises: string[] = [];
        const touchedProfiles: string[] = [];
        // A chat group's vote: the chat's lines and the group's live updates, once the change has committed.
        const afterCommit: Array<() => void> = [];

        // Beans move only for POT_EFFECTS, which need the pot's pre-flush and the in-memory unwind. Every other effect is
        // row changes alone, so it runs in a plain transaction and is carried out whatever the pot is (#1465 review, NB-1).
        const inTransaction = POT_EFFECTS.has(decision.effect) || decision.effect === 'pay_out'
            ? (fn: () => void) => conservingTransaction(fn)
            : (fn: () => void) => db.transaction(fn)();
        inTransaction(() => {
            // Re-verify status under write lock to guard against concurrent execution
            const current = db.prepare("SELECT status FROM decisions WHERE id = ?").get(decision.id) as { status: DecisionStatus } | undefined;
            if (!current || current.status === 'executed' || current.status === 'execution_void') {
                alreadyExecuted = true;
                return;
            }

            const authSigner = `system:decision:${decision.id}`;

            switch (decision.effect) {
                case 'suspend_member': {
                    setUserStatusRow(decision.subject!, 'disabled', { actor: COMMUNITY_DECISION_ACTOR, how: 'suspended' });
                    break;
                }
                case 'unsuspend_member':
                case 'reinstate_member': {
                    setUserStatusRow(decision.subject!, 'active');
                    db.prepare('UPDATE members SET credit_frozen = 0 WHERE public_key = ?').run(decision.subject!);
                    // A branch's vote that lists them (its subject null: pauseBranch), still open or in its grace window:
                    // they leave its list, its record naming this vote (dropFromBranch), and it runs on for the others, so it
                    // never removes them. Their last account, it is cancelled as one member's removal is, below; an open one
                    // ends now, so the chain rules read when it ended (votesEndedWithoutRemoving reads its closes_at).
                    const branchRemovals = (db.prepare(`
                        SELECT * FROM decisions d
                        WHERE d.subject IS NULL AND ${namesMemberSql('d', '@pk')} AND d.status IN ('open', 'execution_pending_grace')
                    `).all({ pk: decision.subject! }) as any[]).map(rowToDecision).filter(d => isBranchVote(d));
                    for (const b of branchRemovals) {
                        cancelledDecisionIds.push(b.id);
                        if (dropFromBranch(b, decision.subject!, now, decision.id)) continue;
                        db.prepare(`
                            UPDATE decisions SET status = 'failed', execution_reason = 'Cancelled by member reinstatement decision',
                                closes_at = CASE WHEN status = 'open' THEN ? ELSE closes_at END, updated_at = ?
                            WHERE id = ? AND status IN ('open', 'execution_pending_grace')
                        `).run(now, now, b.id);
                    }
                    // Cancel any pending removal grace periods for this subject
                    const cancelledDecisions = db.prepare(
                        "SELECT id FROM decisions WHERE subject = ? AND effect = 'remove_member' AND status = 'execution_pending_grace'"
                    ).all(decision.subject!) as any[];

                    db.prepare(`
                        UPDATE decisions SET
                            status = 'failed',
                            execution_reason = 'Cancelled by member reinstatement decision',
                            updated_at = ?
                        WHERE subject = ? AND effect = 'remove_member' AND status = 'execution_pending_grace'
                    `).run(now, decision.subject!);

                    for (const cd of cancelledDecisions) {
                        cancelledDecisionIds.push(cd.id);
                        // The community reinstated them: the role the removal held aside comes back too.
                        restoreSuspendedNodeRole(cd.id, { actor: COMMUNITY_DECISION_ACTOR, how: 'reinstated' });
                    }
                    break;
                }
                case 'freeze_credit': {
                    db.prepare('UPDATE members SET credit_frozen = 1 WHERE public_key = ?').run(decision.subject!);
                    break;
                }
                case 'unfreeze_credit': {
                    db.prepare('UPDATE members SET credit_frozen = 0 WHERE public_key = ?').run(decision.subject!);
                    break;
                }
                case 'keep_suspension': {
                    // The admin's emergency suspension is already in force; passing keeps it. The node role it
                    // held aside is gone for good — the community kept the suspension.
                    dropSuspendedNodeRole(decision.id);
                    break;
                }
                case 'remove_lead_keeper': {
                    // Answer G (2026-09-19): the removed lead's place goes at once to the longest-serving remaining
                    // active keeper, who may then be replaced by the other keepers' succession without the 30-day
                    // wait. No active keeper left: the enterprise pauses, and its next step is wind-up.
                    const leadPubkey = decision.params?.leadPubkey || decision.subject!;
                    const named = decision.params?.enterprisePubkey;
                    const enterprises: string[] = named && named !== leadPubkey
                        ? [named]
                        : (db.prepare("SELECT treasury_pubkey FROM treasury_operators WHERE member_pubkey = ? AND role = 'lead'").all(leadPubkey) as any[])
                            .map(r => r.treasury_pubkey);
                    for (const entPubkey of enterprises) {
                        const removed = db.prepare(
                            "DELETE FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ? AND role = 'lead'"
                        ).run(entPubkey, leadPubkey);
                        if (removed.changes === 0) continue;
                        engine.keepersChanged(db, entPubkey);
                        // A project's maker no longer stands in for its cancel once a keeper has left it (db.ts mayCancelProject).
                        noteKeeperLeftProject(entPubkey);
                        closePendingKeeperChangesFor(entPubkey, leadPubkey, 'The community removed this lead keeper');
                        const { promoted } = promoteOrPauseAfterLeadLeft(entPubkey, `decision:${decision.id}`);
                        touchedEnterprises.push(entPubkey);
                        if (promoted) touchedProfiles.push(promoted);
                    }
                    const left = db.prepare("SELECT COUNT(*) AS c FROM treasury_operators WHERE member_pubkey = ?").get(leadPubkey) as any;
                    if (!left?.c) db.prepare("UPDATE members SET can_operate = 0 WHERE public_key = ?").run(leadPubkey);
                    break;
                }
                case 'grant_enterprise': {
                    const amount = Number(decision.params.amount_c);
                    const entPubkey = decision.subject!;
                    if (!ledger.deductFromCommons(amount)) {
                        throw new Error('Insufficient commons funds during grant execution');
                    }
                    const account = ledger.getAccount(entPubkey);
                    account.balance_c += amount;
                    db.prepare(`
                        INSERT INTO accounts (public_key, balance_c, last_demurrage_epoch, last_updated_at)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT(public_key) DO UPDATE SET
                            balance_c = excluded.balance_c,
                            last_demurrage_epoch = excluded.last_demurrage_epoch,
                            last_updated_at = excluded.last_updated_at
                    `).run(entPubkey, account.balance_c, account.lastDemurrageEpoch, now);

                    db.prepare(`
                        INSERT INTO transactions (id, from_pubkey, to_pubkey, amount_c, memo, timestamp, auth_signer)
                        VALUES (?, 'COMMONS_POOL', ?, ?, ?, ?, ?)
                    `).run(crypto.randomUUID(), entPubkey, amount, `Commons grant: ${decision.title.slice(0, 80)}`, now, authSigner);

                    persistDecayEvents();
                    persistCommonsBalance();
                    break;
                }
                case 'grant_hardship': {
                    const amount = Number(decision.params.amount_c);
                    const memberPubkey = decision.subject!;
                    if (!ledger.deductFromCommons(amount)) {
                        throw new Error('Insufficient commons funds during hardship execution');
                    }
                    const account = ledger.getAccount(memberPubkey);
                    account.balance_c += amount;
                    db.prepare(`
                        INSERT INTO accounts (public_key, balance_c, last_demurrage_epoch, last_updated_at)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT(public_key) DO UPDATE SET
                            balance_c = excluded.balance_c,
                            last_demurrage_epoch = excluded.last_demurrage_epoch,
                            last_updated_at = excluded.last_updated_at
                    `).run(memberPubkey, account.balance_c, account.lastDemurrageEpoch, now);

                    db.prepare(`
                        INSERT INTO transactions (id, from_pubkey, to_pubkey, amount_c, memo, timestamp, auth_signer)
                        VALUES (?, 'COMMONS_POOL', ?, ?, ?, ?, ?)
                    `).run(crypto.randomUUID(), memberPubkey, amount, `Hardship grant: ${decision.title.slice(0, 80)}`, now, authSigner);
                    // A member working off a debt keeps the grant: the next payment they receive sweeps only what it
                    // brought (state-engine.ts sweepRepayment), not this.
                    db.prepare(`UPDATE names_debts SET hardship_held_c = ROUND(hardship_held_c + ?, 2) WHERE repaying_pubkey = ? AND status = 'open'`)
                        .run(amount, memberPubkey);

                    persistDecayEvents();
                    persistCommonsBalance();
                    break;
                }
                case 'forgive_debt': {
                    forgiveDebt(authSigner, decision.subject!, { ref: decision.id });
                    break;
                }
                case 'write_off_deficit': {
                    const entPubkey = decision.subject!;
                    const entAccount = ledger.getAccount(entPubkey);
                    if (entAccount && entAccount.balance_c < 0) {
                        const deficit = Math.abs(entAccount.balance_c);
                        if (!ledger.deductFromCommons(deficit)) {
                            throw new Error('Insufficient commons funds to write off deficit');
                        }
                        entAccount.balance_c = 0;
                        db.prepare(`
                            INSERT INTO accounts (public_key, balance_c, last_demurrage_epoch, last_updated_at)
                            VALUES (?, 0, ?, ?)
                            ON CONFLICT(public_key) DO UPDATE SET balance_c = 0, last_updated_at = excluded.last_updated_at
                        `).run(entPubkey, entAccount.lastDemurrageEpoch, now);
                        db.prepare(`
                            INSERT INTO transactions (id, from_pubkey, to_pubkey, amount_c, memo, timestamp, auth_signer)
                            VALUES (?, 'COMMONS_POOL', ?, ?, ?, ?, ?)
                        `).run(crypto.randomUUID(), entPubkey, deficit, `Deficit write-off: ${decision.title.slice(0, 80)}`, now, authSigner);
                        persistDecayEvents();
                        persistCommonsBalance();
                    }
                    break;
                }
                case 'pay_out': {
                    // Out of the enterprise's own account only, through transfer() at floor 0 (a direct send never
                    // reaches its credit line), with the trade fee; the ledger line carries this Decision's signer.
                    const ent = decision.scopeId!;
                    const to = decision.subject!;
                    const amount = Number(decision.params.amount_c);
                    const wage = isEnterpriseKeeper(ent, to);
                    const txn = transfer(ent, to, amount, decision.title, 'direct', false, { signer: authSigner, decisionPayOut: true });
                    if (!txn) throw new Error(`The enterprise could not pay ${beansText(amount)} Beans now`);
                    // A wage comes out of earned surplus (Rules 5 and 6), as a deferred wage claim's does.
                    if (wage) {
                        db.prepare('UPDATE members SET earned_surplus_c = COALESCE(earned_surplus_c, 0) - ? WHERE public_key = ?').run(amount, ent);
                    }
                    touchedEnterprises.push(ent);
                    touchedProfiles.push(to);
                    break;
                }
                case 'remove_keeper': {
                    const ent = decision.scopeId!;
                    removeKeeperByVote(ent, decision.subject!, authSigner);
                    touchedEnterprises.push(ent);
                    break;
                }
                case 'replace_lead': {
                    const ent = decision.scopeId!;
                    replaceLeadByVote(ent, decision.subject!);
                    touchedEnterprises.push(ent);
                    break;
                }
                case 'set_group_role': {
                    const gid = decision.scopeId!;
                    const subject = decision.subject!;
                    const role = decision.params?.role === 'convenor' ? 'convenor' : 'member';
                    setGroupRoleByVote(gid, subject, role);
                    afterCommit.push(() => afterGroupVote(gid, { kind: 'role', target: subject,
                        text: `By the group's vote, ${nameOf(subject)} is now ${role === 'convenor' ? 'a convenor' : 'a member'}` }));
                    break;
                }
                case 'replace_lead_convenor': {
                    const gid = decision.scopeId!;
                    const subject = decision.subject!;
                    replaceGroupLeadByVote(gid, subject);
                    afterCommit.push(() => afterGroupVote(gid, { kind: 'lead', target: subject,
                        text: `By the group's vote, ${nameOf(subject)} is now the group's lead convenor` }));
                    break;
                }
                case 'remove_group_member': {
                    const gid = decision.scopeId!;
                    const subject = decision.subject!;
                    removeGroupMemberByVote(gid, subject);
                    afterCommit.push(() => afterGroupVote(gid, { kind: 'removed', target: subject,
                        text: `By the group's vote, ${nameOf(subject)} was removed from the group` }));
                    break;
                }
                case 'set_join_policy': {
                    const gid = decision.scopeId!;
                    setGroupJoinPolicyByVote(gid, decision.params.policy as engine.JoinPolicy);
                    afterCommit.push(() => afterGroupVote(gid, { kind: 'policy', text: '' }));
                    break;
                }
                case 'close_group': {
                    const gid = decision.scopeId!;
                    const cancelledPosts = closeGroupByVote(gid, decision.id);
                    // Every other open vote on the group is void: nothing is left to act on (§2.6).
                    const others = db.prepare(`
                        SELECT id FROM decisions WHERE scope_kind = 'group' AND scope_id = ? AND id != ?
                          AND status IN ('open', 'passed', 'execution_pending_grace', 'passed_queued_for_funds')
                    `).all(gid, decision.id) as Array<{ id: string }>;
                    for (const o of others) {
                        db.prepare("UPDATE decisions SET status = 'execution_void', executed_at = ?, execution_reason = ?, updated_at = ? WHERE id = ?")
                            .run(now, GROUP_CLOSED_VOID, now, o.id);
                        cancelledDecisionIds.push(o.id);
                    }
                    afterCommit.push(() => afterGroupVote(gid, { kind: 'closed', text: GROUP_CLOSED_LINE, cancelledPosts }));
                    break;
                }
                default:
                    throw new Error(`Unsupported effect: ${decision.effect}`);
            }

            db.prepare(`
                UPDATE decisions SET
                    status = 'executed',
                    executed_at = ?,
                    execution_reason = 'Executed successfully',
                    updated_at = ?
                WHERE id = ?
            `).run(now, now, decisionId);
        });

        if (alreadyExecuted) {
            const current = getDecision(decisionId);
            return { success: true, status: current?.status || 'executed' };
        }
        noteCarriedOutAfterWait(decision);
        for (const fn of afterCommit) fn();

        for (const ent of touchedEnterprises) {
            clearEnterpriseFloorCache(ent);
            broadcast({ type: 'profile_updated', publicKey: ent });
        }
        for (const pk of touchedProfiles) broadcast({ type: 'profile_updated', publicKey: pk });
        for (const cid of cancelledDecisionIds) {
            announceDecisionUpdated(cid);
        }

        if (decision.subject) {
            broadcast({ type: 'profile_updated', publicKey: decision.subject });
        }
        announceDecisionUpdated(decisionId);
        return { success: true, status: 'executed' };
    } catch (e: any) {
        db.prepare(
            "UPDATE decisions SET status = 'execution_blocked', execution_error = ?, updated_at = ? WHERE id = ?"
        ).run(e?.message || String(e), now, decisionId);
        announceDecisionUpdated(decisionId);
        return { success: false, status: 'execution_blocked', error: e?.message };
    }
}

// ── Admin Governance Controls (§3.7, §3.8) ──────────────────────────────

/**
 * Admin brake: halt a decision in grace period or execution.
 * Requires an authenticated admin pubkey and a signed, public reason (§3.7).
 */
export function adminHaltDecision(decisionId: string, adminPubkey: string, reason: string): { success: boolean; error?: string; status?: number } {
    assertPlainTablesWritable();
    if (getDecision(decisionId)?.scopeKind === 'enterprise') {
        return { success: false, status: 403, error: SCOPED_NO_ADMIN_HALT };
    }
    if (getDecision(decisionId)?.scopeKind === 'group') {
        return { success: false, status: 403, error: GROUP_NO_ADMIN_HALT };
    }
    if (!isAdminActor(adminPubkey)) {
        return { success: false, status: 403, error: word('Unauthorized: admin required to halt decision') };
    }
    if (!reason || reason.trim().length < 10) {
        return { success: false, error: word('A signed public reason (min 10 characters) is required to halt a decision') };
    }

    const decision = getDecision(decisionId);
    if (!decision) return { success: false, error: word('Decision not found') };
    if (decision.status !== 'execution_pending_grace' && decision.status !== 'open') {
        return { success: false, error: tr('Cannot halt decision with status {status}', { status: decision.status }) };
    }
    // Halting a removal in its grace window, or the vote on an emergency suspension, gives the member back
    // the node role held aside for it — and only an owner may grant an owner or admin role.
    if (haltRestoresRole(decision) && !isOwnerLevelActor(adminPubkey)) {
        const held = heldRoleFor([decisionId]);
        if (held) return { success: false, status: 403, error: roleRestoreRefusal(held) };
    }

    const now = new Date().toISOString();
    // A plain transaction: a halt moves no Beans (the Decision's status, the member's status and credit_frozen, the held
    // role), so it must not wait on the pot's pre-flush. While the pot was unknown no Decision could be halted, not even a
    // removal in its grace window (#1465 re-review, NB-2), as adminLiftSuspension and closeUnkeptSuspension already do.
    db.transaction(() => {
        db.prepare(`
            UPDATE decisions SET
                status = 'admin_halted',
                admin_halted_at = ?,
                admin_halted_by = ?,
                admin_halt_reason = ?,
                updated_at = ?
            WHERE id = ?
        `).run(now, adminPubkey, reason.trim(), now, decisionId);

        // If member was suspended in grace window, restore them. Only while they are: one who deleted their account in it
        // ('pruned', isDeletedByOwner) stays closed, and the halt still stops the removal.
        if (decision.status === 'execution_pending_grace' && isBranchVote(decision)) {
            // A branch's: every account on its list still waiting for it is back (pauseBranch held no role aside).
            for (const pk of removalSubjects(decision)) {
                if (getMember(pk)?.status !== 'disabled' || heldByAnotherVote(pk, decision)) continue;
                setUserStatusRow(pk, 'active');
                db.prepare('UPDATE members SET credit_frozen = 0 WHERE public_key = ?').run(pk);
            }
        } else if (decision.status === 'execution_pending_grace' && decision.effect === 'remove_member' && decision.subject
            && getMember(decision.subject)?.status === 'disabled') {
            setUserStatusRow(decision.subject, 'active');
            db.prepare('UPDATE members SET credit_frozen = 0 WHERE public_key = ?').run(decision.subject);
            restoreSuspendedNodeRole(decision.id, { actor: adminPubkey, how: 'a removal halted' });
        }
        // Halting the ratifying vote takes away the only thing that could keep an emergency suspension,
        // so it lifts — an admin can't park a suspension forever by stopping its vote. Nor a pause, by halting its own vote
        // while it is open (in its grace window it is the removal's halt above).
        if (decision.effect === 'keep_suspension' || (decision.status === 'open' && isPauseVote(decision))) {
            liftEmergencySuspensionRow(decision, { actor: adminPubkey, how: "the suspension's vote halted" });
        }
    })();

    for (const pk of removalSubjects(decision)) broadcast({ type: 'profile_updated', publicKey: pk });
    broadcast({ type: 'decision_halted', decisionId, reason });
    return { success: true };
}

/**
 * Admin accelerate: fires a pending grace removal immediately (§3.7).
 */
export function adminAccelerateDecision(decisionId: string, adminPubkey: string): { success: boolean; error?: string; status?: number } {
    assertPlainTablesWritable();
    if (getDecision(decisionId)?.scopeKind === 'enterprise') {
        return { success: false, status: 403, error: SCOPED_NO_ADMIN_HALT };
    }
    if (getDecision(decisionId)?.scopeKind === 'group') {
        return { success: false, status: 403, error: GROUP_NO_ADMIN_HALT };
    }
    if (!isAdminActor(adminPubkey)) {
        return { success: false, status: 403, error: word('Unauthorized: admin required to accelerate decision') };
    }
    // Completing a removal carries out a vote. With formal Decisions off an admin halts it or removes the member.
    if (!decisionsOn()) return { success: false, status: 404, error: featureOffMessage('decisions') };

    const decision = getDecision(decisionId);
    if (!decision) return { success: false, error: word('Decision not found') };
    if (decision.status !== 'execution_pending_grace') {
        return { success: false, error: tr('Decision is not in grace window ({status})', { status: decision.status }) };
    }
    if (decision.effect !== 'remove_member' || (!decision.subject && !isBranchVote(decision))) {
        return { success: false, error: word('Only pending member removals can be accelerated') };
    }
    // A branch's: each account removed as its vote decided, as the tick would at the window's end (pruneBranchVote).
    if (isBranchVote(decision)) {
        if (potIsUnknown()) return { success: false, status: 503, error: COMMONS_POT_PAUSED };
        pruneBranchVote(decision, new Date().toISOString(), 'Accelerated by admin');
        return { success: true };
    }
    if (!decision.subject) return { success: false, error: word('Only pending member removals can be accelerated') };
    // The prune below acts for the community, but speeding it up takes away the grace window in which an owner
    // could halt the removal of an owner or admin — so only an owner may speed that one up.
    const held = heldPrivilegedRole(decision.subject);
    if (held && !isOwnerLevelActor(adminPubkey)) {
        return {
            success: false,
            status: 403,
            // One sentence per role, never the role's English word inside a translated sentence.
            error: held === 'owner'
                ? word('This member held the owner role, and only an owner can cut short the grace window on removing an owner or admin. Ask an owner to do this')
                : word('This member held the admin role, and only an owner can cut short the grace window on removing an owner or admin. Ask an owner to do this'),
        };
    }

    // The prune moves Beans: refused in plain words while the pot is unknown, and the removal stays in its grace window.
    if (potIsUnknown()) return { success: false, status: 503, error: COMMONS_POT_PAUSED };

    const now = new Date().toISOString();
    try {
        adminPruneUser(decision.subject, COMMUNITY_DECISION_ACTOR);
        db.prepare(`
            UPDATE decisions SET
                status = 'executed',
                executed_at = ?,
                execution_reason = 'Accelerated by admin',
                updated_at = ?
            WHERE id = ?
        `).run(now, now, decisionId);
        announceDecisionUpdated(decisionId);
        return { success: true };
    } catch (e: any) {
        return { success: false, error: e?.message || String(e) };
    }
}

/** Why a removal the community voted for was completed before its grace window ended (closeRemovalSettledEarly). */
export const SETTLED_BY_OFFBOARDING = "Completed early: an admin settled the member's Beans with the offboarding wizard";

/**
 * A removal the community voted for, completed early by the offboarding wizard (removal by vote S3, design §2 row 5, §10
 * Q6): member-wizards.ts executeOffboard settles the member's Beans as the admin chose and removes them as the community's
 * vote (COMMUNITY_DECISION_ACTOR), and the Decision closes here as Accelerate closes one. Rows only: call inside that
 * transaction, after the removal; announceDecisionUpdated tells everyone once it has committed.
 */
export function closeRemovalSettledEarly(decisionId: string, nowIso: string): void {
    // A branch's removal closes only once every account on its list is gone: settling one leaves the others in the window,
    // still paused, for the tick to remove at its end (pruneBranchVote passes over one already removed).
    const decision = getDecision(decisionId);
    if (decision && isBranchVote(decision) && removalSubjects(decision).some(pk => {
        const status = getMember(pk)?.status;
        return !!status && status !== 'pruned';
    })) return;
    db.prepare(`
        UPDATE decisions SET status = 'executed', executed_at = ?, execution_reason = ?, updated_at = ?
        WHERE id = ? AND effect = 'remove_member' AND status = 'execution_pending_grace'
    `).run(nowIso, SETTLED_BY_OFFBOARDING, nowIso, decisionId);
}

// ── Emergency Suspension (§3.8, answer L) ───────────────────────────────

/**
 * Who may use the admin brake and emergency suspension: a node admin or owner (node_roles), or the
 * password — which only owners hold, so a password-authenticated admin route acts as 'owner:password'.
 * Routes pass the authenticated actor only, never one read from a request body.
 */
export function isAdminActor(actor: string | null | undefined): boolean {
    if (!actor) return false;
    return actor === 'owner:password' || isNodeAdmin(actor);
}

export const EMERGENCY_SUSPENSION_DAYS = 7;

/** An enterprise's account is not paused (pauseMember): its keepers pause it, or an admin does (state-engine.ts pauseEnterprise). */
export const ENTERPRISE_NOT_PAUSED = 'An enterprise account cannot be suspended this way';

/**
 * The owner or admin role held aside for any of these Decisions, if one is — what lifting them would restore.
 */
function heldRoleFor(decisionIds: string[]): 'owner' | 'admin' | null {
    if (decisionIds.length === 0) return null;
    const rows = db.prepare(
        `SELECT role FROM suspended_node_roles WHERE decision_id IN (${decisionIds.map(() => '?').join(',')}) AND role IN ('owner', 'admin')`
    ).all(...decisionIds) as { role: 'owner' | 'admin' }[];
    if (rows.some(r => r.role === 'owner')) return 'owner';
    return rows.length ? 'admin' : null;
}

/** One sentence per role (a words key each), never the role's English word inside a translated sentence. */
function roleRestoreRefusal(role: 'owner' | 'admin'): string {
    return role === 'owner'
        ? word('This member held the owner role, which comes back with them, and only an owner can give back an owner or admin role. Ask an owner to do this')
        : word('This member held the admin role, which comes back with them, and only an owner can give back an owner or admin role. Ask an owner to do this');
}

/** Halting this Decision gives the member back the node role held aside for it (adminHaltDecision). */
function haltRestoresRole(decision: Pick<Decision, 'status' | 'effect' | 'authorPubkey' | 'params'>): boolean {
    return (decision.status === 'execution_pending_grace' && decision.effect === 'remove_member')
        || decision.effect === 'keep_suspension'
        || (decision.status === 'open' && isPauseVote(decision));
}

/**
 * The open votes that hold a pause: its own vote (isPauseVote), or a "Keep this suspension?" row (one opened before
 * removal by vote S2, or the record of a pause where formal Decisions are off). This member's, or every member's.
 * Lifting the pause by hand closes them (adminLiftSuspension); the admin queue counts them (engine/admin-queue.ts).
 */
export function openPauseVotes(subjectPubkey?: string): Decision[] {
    const rows = subjectPubkey === undefined
        ? db.prepare("SELECT * FROM decisions WHERE status = 'open' AND effect IN ('keep_suspension', 'remove_member')").all()
        : db.prepare(`SELECT * FROM decisions d WHERE ${namesMemberSql('d', '@pk')} AND d.status = 'open' AND d.effect IN ('keep_suspension', 'remove_member')`)
            .all({ pk: subjectPubkey });
    return (rows as any[]).map(rowToDecision).filter(d => d.effect === 'keep_suspension' || isPauseVote(d));
}

export type OwnerOnlyAdminAction = 'suspend' | 'lift' | 'halt' | 'accelerate' | 'prune' | 'prune-branch' | 'report-suspend' | 'rekey' | 'freeze';

/**
 * Whether this admin action on this member (suspend, lift, prune, prune-branch: its root), Decision (halt,
 * accelerate) or report (report-suspend: actioning it with suspendUser, whose pause holds the subject's role aside) is one only an
 * owner may make: the conditions on which the engine refuses it to an admin
 * (adminEmergencySuspend, adminLiftSuspension, adminHaltDecision, adminAccelerateDecision, state-engine assertMayPrune
 * for adminPruneUser, adminPruneBranch and member-wizards executeOffboard, member-wizards assertMayRekey for rekey,
 * state-engine creditFreezeRefusal for freeze: an owner's credit line, frozen or unfrozen),
 * whoever is acting. A re-key of an owner or admin is asked even of themselves: the code it answers binds a key of the
 * caller's choosing to that role. A pause (suspend, report-suspend) is one too while the chain rules keep it for an owner,
 * within 30 days of a vote on removing its member that ended without removing them (repauseNeedsOwner, the window
 * pauseChainRefusal refuses it to an admin in). No role gate sees these,
 * since they turn on the target, so the routes ask the phone's step-up on exactly these (routes/admin.ts
 * stepUpIfOwnerOnly), and an owner's fresh proof on those that remove or suspend an owner (adminActionRemovesOwner). `actor` is the authenticated actor, as the engine is given it (a member may prune themselves).
 */
export function adminActionNeedsOwner(action: OwnerOnlyAdminAction, target: string, actor = ''): boolean {
    if (!target) return false;
    // An owner, whose role acts or whose key waits on a re-key code (adminEmergencySuspend's own test); or a member only
    // an owner may pause again (pauseChainRefusal's re-pause rule).
    if (action === 'suspend') return heldPrivilegedRole(target) === 'owner' || repauseNeedsOwner(target);
    if (action === 'prune') return pruneNeedsOwner(target, actor);
    if (action === 'prune-branch') return inviteBranchOf(target).some(pk => pruneNeedsOwner(pk, actor));
    if (action === 'report-suspend') return reportSuspensionTakesPrivilegedRole(target) || reportPauseNeedsOwner(target);
    if (action === 'rekey') return !!heldPrivilegedRole(target);
    // Freezing or unfreezing an owner's credit line (state-engine creditFreezeRefusal refuses it to an admin).
    if (action === 'freeze') return heldPrivilegedRole(target) === 'owner';
    if (action === 'lift') return !!heldRoleFor(openPauseVotes(target).map(k => k.id));
    const decision = getDecision(target);
    if (!decision) return false;
    if (action === 'halt') return haltRestoresRole(decision) && !!heldRoleFor([target]);
    return decision.effect === 'remove_member' && !!decision.subject && !!heldPrivilegedRole(decision.subject);
}

/**
 * Whether this admin action takes an owner's role away or holds it aside (an owner, or an owner suspended with the role
 * held aside): emergency-suspending one, suspending one through a report, pruning or offboarding one ('prune'), a branch
 * with one in it, or cutting short one's removal. Each is one of adminActionNeedsOwner's, on an owner. The routes ask an
 * owner's fresh proof on exactly these (routes/admin.ts ownerRemovalProof; Marty, 15 Oct, #1984 confirmation N-1), so a
 * stolen session can't strip the other owners; on an admin or a member they ask what adminActionNeedsOwner asks.
 */
export function adminActionRemovesOwner(action: OwnerOnlyAdminAction, target: string, actor = ''): boolean {
    if (!target) return false;
    const removesOwner = (pk: string) => pruneNeedsOwner(pk, actor) && heldPrivilegedRole(pk) === 'owner';
    if (action === 'suspend') return heldPrivilegedRole(target) === 'owner';
    if (action === 'prune') return removesOwner(target);
    if (action === 'prune-branch') return inviteBranchOf(target).some(removesOwner);
    if (action === 'report-suspend') return reportSuspensionTakesRole(target) === 'owner';
    if (action !== 'accelerate') return false;
    const decision = getDecision(target);
    return !!decision && decision.effect === 'remove_member' && !!decision.subject && heldPrivilegedRole(decision.subject) === 'owner';
}

/**
 * A role a Decision held aside, no longer held: its row goes, and its tombstone takes the delete to a standby
 * (suspended_node_roles is a plain table, engine/replication-manifest.ts).
 */
function dropSuspendedNodeRole(decisionId: string): void {
    if (db.prepare('DELETE FROM suspended_node_roles WHERE decision_id = ?').run(decisionId).changes > 0) {
        writeTombstone('suspended_node_roles', decisionId);
    }
}

/**
 * Give back the node role a suspension (emergency, or a removal's grace window) held aside — the same role, grant record and break-glass
 * hash. The session epoch moves on by one, so admin sessions opened before the suspension stay dead and the
 * member signs in again. Call inside a transaction, after the member is active again. The owners are told, as by `by`.
 */
function restoreSuspendedNodeRole(decisionId: string, by: RoleChangeBy): void {
    const held = db.prepare('SELECT * FROM suspended_node_roles WHERE decision_id = ?').get(decisionId) as {
        member_pubkey: string; role: string; granted_at: string | null; granted_by: string | null;
        session_epoch: number; break_glass_hash: string | null;
    } | undefined;
    dropSuspendedNodeRole(decisionId);
    if (!held) return;
    const back = db.prepare(`
        INSERT INTO node_roles (member_pubkey, role, granted_at, granted_by, session_epoch, break_glass_hash)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(member_pubkey) DO NOTHING
    `).run(held.member_pubkey, held.role, held.granted_at, held.granted_by, held.session_epoch + 1, held.break_glass_hash);
    if (back.changes > 0) noteNodeRoleBack(held.member_pubkey, held.role as NodeRole, by);
    noteTakeoverInputsChanged(`${held.role} role given back`);
}

/**
 * Lift an emergency suspension whose ratifying Decision did not pass. Call inside a transaction.
 * The member stays suspended if something else holds them there: a pending community removal, or a
 * suspend_member Decision that passed after this suspension began. Lifted, they get back exactly the node
 * role they held. Held by a pending removal, the role moves to that removal, so halting it gives the role
 * back; held by a passed suspension, the community has acted and the role stays gone.
 */
function liftEmergencySuspensionRow(decision: Decision, by: RoleChangeBy): boolean {
    // A branch's vote lifts each account on its list that nothing else holds (pauseBranch held no role aside).
    if (isBranchVote(decision)) {
        let lifted = false;
        for (const pk of removalSubjects(decision)) {
            if (getMember(pk)?.status !== 'disabled' || heldByAnotherVote(pk, decision)) continue;
            setUserStatusRow(pk, 'active');
            lifted = true;
        }
        return lifted;
    }
    if (!decision.subject) return false;
    const row = db.prepare('SELECT status FROM members WHERE public_key = ?').get(decision.subject) as { status: string } | undefined;
    const heldElsewhere = row?.status === 'disabled' && heldByAnotherVote(decision.subject, decision);
    if (!row || row.status !== 'disabled' || heldElsewhere) {
        // A pending community removal took them while this suspension held their role, so it had nothing to
        // hold itself. Hand the role over to the removal: an owner who halts it gives the member back with it.
        const pendingRemoval = row?.status === 'disabled' ? db.prepare(`
            SELECT id FROM decisions WHERE subject = ? AND effect = 'remove_member' AND status = 'execution_pending_grace'
            ORDER BY created_at DESC LIMIT 1
        `).get(decision.subject) as { id: string } | undefined : undefined;
        const removalHolds = pendingRemoval
            && db.prepare('SELECT 1 FROM suspended_node_roles WHERE decision_id = ?').get(pendingRemoval.id);
        if (pendingRemoval && !removalHolds) {
            // The row's key moves, so the old key's row goes on a standby with a tombstone (a plain table).
            const moved = db.prepare('UPDATE suspended_node_roles SET decision_id = ? WHERE decision_id = ?').run(pendingRemoval.id, decision.id);
            if (moved.changes > 0) writeTombstone('suspended_node_roles', decision.id);
        } else {
            dropSuspendedNodeRole(decision.id);
        }
        return false;
    }
    setUserStatusRow(decision.subject, 'active');
    restoreSuspendedNodeRole(decision.id, by);
    return true;
}

/**
 * Whether another vote holds this member 'disabled': a removal of them in its grace window (a branch's included), or a
 * suspension a vote carried out since `decision` began.
 */
function heldByAnotherVote(pubkey: string, decision: Pick<Decision, 'id' | 'opensAt'>): boolean {
    return !!db.prepare(`
        SELECT 1 FROM decisions d
        WHERE ${namesMemberSql('d', '@pk')} AND d.id != @id AND (
            (d.effect = 'remove_member' AND d.status = 'execution_pending_grace')
            OR (d.effect = 'suspend_member' AND d.status = 'executed' AND julianday(d.executed_at) >= julianday(@opensAt))
        )
        LIMIT 1
    `).get({ pk: pubkey, id: decision.id, opensAt: decision.opensAt });
}

/** What the record of a pause's own vote says when it lifted the pause (closeUnkeptSuspension). */
export const PAUSE_LIFTED = word('The pause has been lifted.');

/**
 * Close a "Keep this suspension?" Decision that did not pass, or a pause's own vote that did not pass or can't be carried
 * out (`execution_blocked`, the reason also as its error), and lift the pause, atomically.
 */
function closeUnkeptSuspension(decision: Decision, status: 'failed' | 'unresolved' | 'execution_blocked', why: string, nowIso: string, by: RoleChangeBy): void {
    let lifted = false;
    db.transaction(() => {
        lifted = liftEmergencySuspensionRow(decision, by);
        const after = !lifted ? 'The member was already restored or is held by another Decision.'
            : isPauseVote(decision) ? PAUSE_LIFTED : 'The suspension has been lifted.';
        db.prepare(`
            UPDATE decisions SET status = ?, execution_reason = ?, execution_error = COALESCE(?, execution_error), updated_at = ? WHERE id = ?
        `).run(status, `${why}. ${after}`, status === 'execution_blocked' ? why : null, nowIso, decision.id);
    })();
    if (lifted) for (const pk of removalSubjects(decision)) broadcast({ type: 'profile_updated', publicKey: pk });
    announceDecisionUpdated(decision.id);
}

export interface EmergencySuspendResult {
    success: boolean;
    error?: string;
    status?: number;
    /** The code of a pause the chain rules refuse (pauseChainRefusal): REMOVAL_COOL_DOWN_CODE, THIRD_PAUSE_CODE, …. */
    code?: string;
    decision?: Decision;
}

/**
 * What is wrong with an emergency suspension's reason, in the words an owner reads, or null. The route asks it before the
 * fresh proof, so a short reason does not spend a 2FA code (#2018 review NB1); adminEmergencySuspend asks it again.
 */
export function suspendReasonProblem(reason: unknown): string | null {
    const clean = String(typeof reason === 'string' ? reason : '').trim();
    if (clean.length < 10) return 'A reason members can read (at least 10 characters) is required to suspend someone';
    if (clean.length > 1000) return 'Reason is too long (1000 characters at most)';
    return null;
}

/**
 * Whether this member may be paused now (pauseMember): an account that is active, or one only a re-key code holds
 * 'suspended' (member-wizards.ts suspendedOnlyByRekeyCode: suspended by nobody, and the pause's 'disabled' outlasts the
 * code's cancel or completion). Not one already paused or held ('disabled'), nor closed, nor a report's suspension from
 * before the pause.
 */
export function mayBePaused(member: { publicKey: string; status?: string | null }): boolean {
    return member.status === 'active' || (member.status === 'suspended' && suspendedOnlyByRekeyCode(member.publicKey));
}

/**
 * Pause a member (removal by vote, slice S1: scratch/fable-design/DESIGN-removal-by-vote-fable.md §3): the one act an
 * admin's emergency suspension and a report actioned with a suspension both make (adminEmergencySuspend, state-engine.ts
 * actionReport). Call inside the caller's transaction, after its own guards (who may pause whom, mayBePaused, the reason).
 * In it:
 *  - the member's node role is held aside under the record's id (suspended_node_roles), so a pause that ends gives it back
 *    exactly (liftEmergencySuspensionRow, adminLiftSuspension) and a removal it ends in takes it with them;
 *  - the account is 'disabled', the one status of a pause: it reads what a non-member reads (@beanpool/engine
 *    readsAsMember), does only what a suspension leaves it (close its open deals, answer its messages, take its own
 *    things down, delete itself), brings nobody in (mayBringSomeoneIn), and its listings are off the board (engine
 *    posts.ts ENTERPRISE_ON_BOARD_SQL) until the account is active again, with nothing written to them; it keeps its vote
 *    on every other Decision (checkVoterEligibility);
 *  - the record everyone sees opens, with the reason: the community's 7-day vote on removing them, "Remove …?" (slice
 *    S2, design §3.2: a pause's own vote, isPauseVote), decided as any removal is (one member one vote, 25% turnout,
 *    66%), with their balance, debt and the pot recorded for its voters. Yes starts the removal's grace window (the
 *    member still paused); anything else lifts the pause on the tick that closes it. A member who holds an owner or admin
 *    role (held aside included) is removed by no vote (§3.8): their vote says so, and ends the pause whatever it decides.
 *    With formal Decisions off (the global node) the moderators decide, not a vote: a "Keep …'s suspension?"
 *    (keep_suspension) row records it, titled as a suspension rather than a question, nobody can vote on it, and the tick
 *    lifts it when the 7 days end (executeDecision); its params carry `noVote`, so it stays so if the switch goes back on
 *    before it ends (madeWithoutVote).
 * Moves no Beans: nothing here touches an account's balance, so it runs in the caller's plain transaction. Returns the
 * record; announcePause tells everyone once the caller's transaction has committed.
 *
 * The chain rules (removal by vote S4, design §3.4) are enforced here, the one act every pause makes, before anything is
 * written: pauseChainRefusal refuses with PauseRefusedError, which takes the caller's transaction with it. `freshProof`
 * says the route asked the owner's fresh proof (the tripwire). A pause made again within 30 days of a vote that ended
 * without removing them (an owner's, with a new reason) says so on its card (`secondPause`). The owners are told of every
 * pause, how many in the day and who acted (an admin, an owner, the server), never whom (notePauseForOwners).
 */
export function pauseMember(subject: Member, actor: string | null, reason: string, by: RoleChangeBy, opts: { freshProof?: boolean } = {}): Decision {
    const refusal = pauseChainRefusal(subject.publicKey, actor, reason, opts);
    if (refusal) throw new PauseRefusedError(refusal);
    const id = crypto.randomUUID();
    const now = new Date();
    const opensAt = now.toISOString();
    const closesAt = new Date(now.getTime() + EMERGENCY_SUSPENSION_DAYS * DAY_MS).toISOString();
    const memberName = subject.callsign || subject.publicKey.slice(0, 8);
    let effect: DecisionEffect;
    let params: Record<string, unknown>;
    let title: string;
    let description: string;
    let draw: RemovalJuryDraw | null = null;
    if (decisionsOn()) {
        const serverRole = heldPrivilegedRole(subject.publicKey);
        // Who paused, by the name they have here now (Amendment A point 3): the card names them, as the case's proposer.
        const pausedByName = actor && actor !== 'owner:password' ? callsignOf(actor) : null;
        const secondPause = secondPauseOf(subject.publicKey, now.getTime());
        effect = 'remove_member';
        draw = chooseRemovalDecider({ kind: 'member', subject: subject.publicKey, actor, atMs: now.getTime() }).draw;
        params = {
            ...removalBalanceParams(subject.publicKey), memberName, pausedAt: opensAt, pausedBy: actor, rule: PAUSE_VOTE_RULE, reason,
            ...(pausedByName ? { pausedByName } : {}),
            ...(serverRole ? { serverRole } : {}),
            ...(secondPause ? { secondPause } : {}),
            ...(draw ? { decider: 'jury', jury: draw.params } : { decider: 'everyone' }),
        };
        title = tr('Remove {name}?', { name: memberName });
        // What each answer does is the card's to say, not these words': it turns on how many can vote by then, which these
        // can't know (pauseVoteBody). Only a server role's stays here, since no vote and no owner changes that.
        description = serverRole
            ? (secondPause
                ? tr("An owner paused {name} on {date}. {name} holds the {role} role on this community's server, and no community vote removes an owner or admin, so whatever this vote decides, the pause ends when it closes. Reason given: {reason}",
                    { name: memberName, date: opensAt.slice(0, 10), role: serverRole, reason })
                : tr("An admin paused {name} on {date}. {name} holds the {role} role on this community's server, and no community vote removes an owner or admin, so whatever this vote decides, the pause ends when it closes. Reason given: {reason}",
                    { name: memberName, date: opensAt.slice(0, 10), role: serverRole, reason }))
            : (secondPause
                ? tr('An owner paused {name} on {date}. Reason given: {reason}', { name: memberName, date: opensAt.slice(0, 10), reason })
                : tr('An admin paused {name} on {date}. Reason given: {reason}', { name: memberName, date: opensAt.slice(0, 10), reason }));
        if (secondPause) description = `${secondPauseSentence(secondPause)} ${description}`;
    } else {
        effect = 'keep_suspension';
        params = { memberName, suspendedAt: opensAt, ...(actor ? { suspendedBy: actor } : {}), reason, noVote: true };
        title = `${memberName} is suspended until ${closesAt.slice(0, 10)}`;
        description = `An admin suspended ${memberName} on ${opensAt.slice(0, 10)}. Community votes are switched off on this node, so `
            + `the suspension lifts by itself on ${closesAt.slice(0, 10)}, or sooner if a moderator lifts it. Reason given: ${reason}`;
    }
    // Hold the member's node role aside before the pause deletes it, so a pause that ends gives it back exactly.
    const heldRole = db.prepare(`
        INSERT INTO suspended_node_roles (decision_id, member_pubkey, role, granted_at, granted_by, session_epoch, break_glass_hash)
        SELECT ?, member_pubkey, role, granted_at, granted_by, session_epoch, break_glass_hash
        FROM node_roles WHERE member_pubkey = ?
    `).run(id, subject.publicKey).changes > 0;
    setUserStatusRow(subject.publicKey, 'disabled', by);
    db.prepare(`
        INSERT INTO decisions (
            id, author_pubkey, title, description, touches, effect, subject, params,
            franchise, status, opens_at, closes_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'member', ?, ?, ?, '1m1v', 'open', ?, ?, ?, ?)
    `).run(id, SYSTEM_AUTHOR, title, description, effect, subject.publicKey, JSON.stringify(params), opensAt, closesAt, opensAt, opensAt);
    if (draw) writeJuryRecords(id, draw.pool, draw.jury, draw.stoodAside, opensAt);
    notePauseForOwners(id, actor, heldRole);
    return getDecision(id)!;
}

interface RemovalJuryDraw { params: JuryParams; pool: string[]; jury: string[]; stoodAside: string[] }

/** A removal vote opening (chooseRemovalDecider): one member's pause, or an owner's pause of a whole invite branch. */
type RemovalVoteOpening =
    | { kind: 'member'; subject: string; actor: string | null; atMs: number }
    | {
        kind: 'branch';
        /** The member the owner chose, whose invite subtree it is. Always on the list (branchPauseSelection). */
        root: string;
        /** The accounts the vote is on (its card's `branch`). */
        listed: readonly string[];
        /**
         * The established accounts in the subtree left off the list, which its card names too (`established`). Not the
         * other accounts left off (a role holder, one already paused): the card doesn't name those, so they stay in the pool.
         */
        established: readonly string[];
        actor: string;
        atMs: number;
    };

/**
 * Who decides a removal vote as it opens, chosen here and nowhere else (pauseMember, pauseBranch); everything after goes by
 * what the vote records (params.decider, juryOf). Both go by the community's rule, Who decides a removal (drawRemovalJury: a
 * jury drawn at or over its line, else everyone), since a branch's vote removes members too and the rule says who decides a
 * removal (DESIGN-removal-jury-j2-calls-fable.md call 4, J2c; under Everyone, or below the line, the whole community decides
 * it as removal by vote S5 built). A branch's vote is one case, so one jury for the whole of it, drawn as a member's is:
 *  - for the root's key (the seed's subject, and the vote's `params.jury.subject`);
 *  - from the day's pool without every account its card names, the listed and the established left off: `include` only
 *    moves an account from one of those to the other, so which ones an owner names never moves the roster or the order;
 *  - passing over every member with a conflict with any account on the list (juryConflictsOf, which takes in the root's
 *    inviter), everyone else still in the root's invite subtree (a role holder, an account already paused: in the pool,
 *    and not on the card), and the owner pausing them.
 */
function chooseRemovalDecider(vote: RemovalVoteOpening): { decider: 'everyone'; draw: null } | { decider: 'jury'; draw: RemovalJuryDraw } {
    const draw = vote.kind === 'member'
        ? drawRemovalJury({ seed: vote.subject, named: [vote.subject], judged: [vote.subject], actor: vote.actor, atMs: vote.atMs })
        : drawRemovalJury({
            seed: vote.root,
            named: [...vote.listed, ...vote.established],
            judged: vote.listed,
            alsoAside: () => inviteBranchOf(vote.root),
            actor: vote.actor,
            atMs: vote.atMs,
        });
    return draw ? { decider: 'jury', draw } : { decider: 'everyone', draw: null };
}

/**
 * The jury for a removal vote opening at `atMs`, or null when everyone decides it (DESIGN-removal-jury-fable.md §2–§6). The
 * pool is that day's (00:00 UTC), without every account the vote's card names (`named`: the subject, or a branch's
 * accounts); the community's rule and that pool's size say whether a jury decides (config/removal-decider.ts deciderFor);
 * the draw is @beanpool/core juryDraw for `seed` (the subject's key, or a branch's root's), with every member who has a
 * conflict with an account it judges passed over (juryConflictsOf over `judged`), anyone `alsoAside` names, and whoever
 * is pausing them. A pool that can't seat a whole jury once they are passed over is decided by everyone, as a pool under
 * the line is. Reads only: pauseMember and pauseBranch write what it returns.
 */
function drawRemovalJury(vote: {
    seed: string;
    named: readonly string[];
    judged: readonly string[];
    alsoAside?: () => Iterable<string>;
    actor: string | null;
    atMs: number;
}): RemovalJuryDraw | null {
    const snapshotDate = jurySnapshotDate(vote.atMs);
    const pool = removalJuryPool(snapshotDate, vote.named);
    if (deciderFor(removalDecider(), pool.length) !== 'jury') return null;
    const rule = juryRuleFor(pool.length);
    const conflicts = juryConflictsOf(vote.judged, vote.atMs);
    for (const k of vote.alsoAside?.() ?? []) conflicts.add(k);
    // The admin who paused stands aside at the walk, as the inviter does, rather than leaving the pool: so the roster is the
    // day's and the subject's alone, whichever admin pauses (DESIGN-removal-jury-j2-calls-fable.md call 1, J2a). The admin
    // password has no key, and is in no pool.
    if (vote.actor) conflicts.add(vote.actor);
    const drawn = juryDraw({ pool, subject: vote.seed, snapshotDate, size: rule.size, standsAside: k => conflicts.has(k) });
    if (drawn.jury.length < rule.size) return null;
    return {
        params: { snapshotDate, rosterHash: drawn.rosterHash, poolSize: drawn.poolSize, subject: vote.seed, ...rule },
        pool,
        jury: drawn.jury,
        stoodAside: drawn.stoodAside,
    };
}

/**
 * A pause, told once its transaction has committed (a broadcast can't be rolled back): the member's standing changed, so
 * their open sockets are asked again on it and stop getting the member feed (state-engine.ts deliverBroadcast), and a
 * vote is announced: to every open app, and by push to everyone who may vote on it and to the member it is about
 * (noticeRemovalVoteOpened). Their listings' doorbell went with the status (state-engine.ts setUserStatusRow).
 */
export function announcePause(decision: Decision): void {
    broadcast({ type: 'profile_updated', publicKey: decision.subject });
    // Only a vote is announced: with formal Decisions off there is nothing for members to open or vote on.
    if (!madeWithoutVote(decision)) {
        broadcast({ type: 'decision_created', decision: publicDecision(decision) });
        noticeRemovalVoteOpened(decision);
    }
}

/**
 * An admin pauses a member at once (answer L; pauseMember). The reason is shown to members on the record, so they can
 * judge it. A moderator who wants the member kept out longer than a vote that lapses pauses them again, or removes the
 * account, as the chain rules allow (pauseChainRefusal). `freshProof`: the route asked the owner's fresh proof, for the
 * tripwire.
 */
export function adminEmergencySuspend(subjectPubkey: string, adminActor: string, reason: string, opts: { freshProof?: boolean } = {}): EmergencySuspendResult {
    assertPlainTablesWritable();
    // Guards first, outside any transaction.
    const refusal = emergencySuspendRefusal(subjectPubkey, adminActor, reason, opts);
    if (refusal) return { success: false, ...refusal };
    const member = getMember(subjectPubkey)!;
    const cleanReason = String(reason || '').trim();

    let decision!: Decision;
    try {
        db.transaction(() => {
            decision = pauseMember(member, adminActor, cleanReason, { actor: adminActor, how: 'suspended' }, opts);
        })();
    } catch (e) {
        if (e instanceof PauseRefusedError) return { success: false, status: e.status, error: e.message, code: e.code };
        throw e;
    }
    announcePause(decision);
    return { success: true, decision };
}

/**
 * Why adminEmergencySuspend would refuse this pause, or null: who may pause whom, the reason, the member's state, and last
 * the chain rules (pauseChainRefusal). Writes nothing. The suspend route asks it before the tripwire's fresh proof, so a
 * code is spent only on a pause that would then be made.
 */
export function emergencySuspendRefusal(
    subjectPubkey: string, adminActor: string, reason: string, opts: { freshProof?: boolean } = {},
): { status: number; error: string; code?: string } | null {
    if (!isAdminActor(adminActor)) return { status: 403, error: word('Only a node admin can suspend a member') };
    const cleanReason = String(reason || '').trim();
    const reasonProblem = suspendReasonProblem(cleanReason);
    if (reasonProblem) return { status: 400, error: reasonProblem };
    if (!subjectPubkey || subjectPubkey === SYSTEM_AUTHOR) return { status: 400, error: word('Member not found') };
    const member = getMember(subjectPubkey);
    if (!member) return { status: 404, error: word('Member not found') };
    if (member.isTreasury) return { status: 400, error: ENTERPRISE_NOT_PAUSED };
    if (!mayBePaused(member)) {
        // A person's pause is 'disabled' (or 'suspended' by more than a re-key code): one words key. Any other status is an
        // account's stored code, said as it is stored and left English whole (the refusals baseline), never inside a
        // translated sentence.
        return {
            status: 409,
            error: member.status === 'disabled' || member.status === 'suspended' ? word('Member is already suspended') : `Member is already ${member.status}`,
        };
    }
    if (isSoleOwner(subjectPubkey)) return { status: 400, error: SOLE_OWNER_SUSPEND_REFUSAL };
    if (adminActor === subjectPubkey) return { status: 400, error: word('You cannot suspend yourself') };
    // node_roles: only an owner may take away an owner's role, and suspending removes it. A plain admin
    // who thinks an owner must go asks another owner: no community vote removes an owner (§3.8, NODE_OPERATOR_EFFECTS).
    // An owner whose key waits on a re-key code is one too (heldPrivilegedRole reads their role row): the code made them
    // 'suspended', not an admin (the deciding review of #1992, BLOCKING 1).
    if (heldPrivilegedRole(subjectPubkey) === 'owner' && !isOwnerLevelActor(adminActor)) {
        return { status: 403, error: word('Only an owner can suspend an owner') };
    }
    // The chain rules, the cool-down first (Amendment A point 5; removal by vote S4): asked before the transaction, and by
    // pauseMember again inside it.
    return pauseChainRefusal(subjectPubkey, adminActor, cleanReason, opts);
}

/** Why a pause's own vote closed when an admin lifted the pause by hand (adminLiftSuspension). */
export const PAUSE_LIFTED_BY_ADMIN = word('An admin lifted the pause before the vote closed');
/** Why a removal an owner decided, too few being able to vote, isn't lifted by hand (adminLiftSuspension): no vote passed it. */
export const LIFT_OWNER_DECIDED_REMOVAL = 'Too few members could vote, so an owner decided to remove this member; halt that Decision instead';

/**
 * An admin lifts a suspension by hand. An open vote holding it (the pause's own vote, or a "Keep this suspension?" vote
 * from before) has nothing left to decide, so it closes as halted, with the lift recorded as the reason.
 *
 * It lifts a pause, an admin's or a report's (pauseMember), and a Decision's 'disabled', each with its listings back on
 * the board and its invites (the status decides both), and a report's 'suspended' from before its suspension was a pause:
 * a cancelled re-key code leaves a member a report may have suspended 'suspended', and tells the admin to lift it here
 * (member-wizards.ts cancelRekeyCode). Not that 'suspended' while a re-key code holds their key: its cancel decides their
 * status, and a lift under it would be undone by the code (the code is cancelled first).
 */
export function adminLiftSuspension(subjectPubkey: string, adminActor: string): { success: boolean; error?: string; status?: number } {
    assertPlainTablesWritable();
    if (!isAdminActor(adminActor)) return { success: false, status: 403, error: word('Only a node admin can lift a suspension') };
    const member = getMember(subjectPubkey);
    if (!member) return { success: false, status: 404, error: word('Member not found') };
    if (member.status !== 'disabled' && member.status !== 'suspended') return { success: false, status: 409, error: word('Member is not suspended') };
    if (member.status === 'suspended'
        && db.prepare("SELECT 1 FROM invalidated_keys WHERE public_key = ? AND reason = 'rekey_pending' AND rekeyed_to IS NULL").get(subjectPubkey)) {
        // An expired code can't be cancelled (member-wizards.ts cancelRekeyCode): a new code over its hold can.
        const latest = db.prepare('SELECT status, expires_at FROM rekey_requests WHERE old_pubkey = ? ORDER BY created_at DESC, id DESC LIMIT 1')
            .get(subjectPubkey) as { status: string; expires_at: string } | undefined;
        const ranOut = latest?.status === 'expired' || (latest?.status === 'pending' && new Date(latest.expires_at).getTime() < Date.now());
        return {
            success: false, status: 409,
            error: ranOut
                ? word('Their key is held for a re-key code that has run out: make a new code on Re-Key and cancel it, then lift the suspension if they are still suspended')
                : word('Their key is held for a re-key: cancel the code on Re-Key first, then lift the suspension'),
        };
    }
    const pendingRemoval = removalInGraceOf(subjectPubkey);
    if (pendingRemoval) {
        return {
            success: false, status: 409,
            error: pendingRemoval.decidedByOwner ? LIFT_OWNER_DECIDED_REMOVAL : word('The community voted to remove this member; halt that Decision instead'),
        };
    }
    const nowIso = new Date().toISOString();
    const openKeeps = openPauseVotes(subjectPubkey);
    // Lifting gives back the role the suspension held aside; only an owner may give back an owner or admin role.
    if (!isOwnerLevelActor(adminActor)) {
        const held = heldRoleFor(openKeeps.map(k => k.id));
        if (held) return { success: false, status: 403, error: roleRestoreRefusal(held) };
    }
    db.transaction(() => {
        setUserStatusRow(subjectPubkey, 'active');
        for (const k of openKeeps) {
            // A branch's vote runs on for the others on its list: this member leaves it (dropFromBranch).
            if (isBranchVote(k) && dropFromBranch(k, subjectPubkey, nowIso)) continue;
            restoreSuspendedNodeRole(k.id, { actor: adminActor, how: 'the suspension lifted' });
            db.prepare(`
                UPDATE decisions SET status = 'admin_halted', admin_halted_at = ?, admin_halted_by = ?,
                    admin_halt_reason = ?, updated_at = ?
                WHERE id = ?
            `).run(nowIso, adminActor, isPauseVote(k) ? PAUSE_LIFTED_BY_ADMIN : 'An admin lifted the suspension before the vote closed', nowIso, k.id);
        }
    })();
    broadcast({ type: 'profile_updated', publicKey: subjectPubkey });
    for (const k of openKeeps) announceDecisionUpdated(k.id);
    return { success: true };
}

/** What a branch's vote records for an account that left its list (dropFromBranch): their name, when, and which vote if one did. */
export interface BranchLifted {
    pubkey: string;
    name: string;
    at: string;
    /** The community's own vote that brought them back (unsuspend_member / reinstate_member), while this vote was open or in its window. */
    byVote?: string;
}

/**
 * An account leaves a branch's list: an admin lifted its pause on the open vote (adminLiftSuspension), or the community's
 * own vote brought it back while it was open or in its grace window (executeDecision's unsuspend_member / reinstate_member,
 * `byVote`). Its vote
 * no longer names them nor removes them, and its record keeps their name and when (`lifted`), which the chain rules still
 * count as that pause of them, ended then (liftedFromBranchSql). What the list owes is counted
 * again, and the title and description say the count left. The vote runs on for the others; returns false when nobody is
 * left on it, writing nothing, for the caller to close it. Rows only, inside the caller's transaction.
 */
function dropFromBranch(decision: Decision, pubkey: string, nowIso: string, byVote?: string): boolean {
    const branch = (decision.params.branch as BranchEntry[]).filter(e => e?.pubkey !== pubkey);
    if (!branch.length) return false;
    const gone = branchEntryOf(decision, pubkey);
    const lifted: BranchLifted[] = [...(Array.isArray(decision.params.lifted) ? decision.params.lifted : []),
        { pubkey, name: gone?.name || pubkey.slice(0, 8), at: nowIso, ...(byVote ? { byVote } : {}) }];
    const params = { ...decision.params, branch, lifted, branchDebt: branchDebtOf(branch) };
    // Its title and description say the count on the list now: a voter never reads 4 for a vote that removes 3.
    const { title, description } = branchVoteWords(params);
    db.prepare('UPDATE decisions SET params = ?, title = ?, description = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(params), title, description, nowIso, decision.id);
    return true;
}

/** A branch's vote's title, for the count of accounts on its list now. */
function branchVoteTitle(count: number): string {
    return trn(count, 'Remove this account?', 'Remove these {n} accounts?');
}

/**
 * A branch's vote's title and description (pauseBranch), from its params: the count on its list now (`branch`), so one
 * lifted out of it (dropFromBranch) leaves both saying the count the vote decides on. Through the words layer, plural and all.
 */
function branchVoteWords(params: Record<string, any>): { title: string; description: string } {
    const count = Array.isArray(params.branch) ? params.branch.length : 0;
    const values = {
        name: typeof params.root?.name === 'string' ? params.root.name : '',
        date: typeof params.pausedAt === 'string' ? params.pausedAt.slice(0, 10) : '',
        reason: typeof params.reason === 'string' ? params.reason : '',
    };
    return {
        title: branchVoteTitle(count),
        description: trn(count,
            'An owner paused the invite branch of {name} on {date}. This vote is on the one account still paused in it. Reason given: {reason}',
            'An owner paused the invite branch of {name} on {date}. This vote is on the {n} accounts still paused in it. Reason given: {reason}',
            values),
    };
}

/** What the accounts on a branch's list owe together: what the Commons would absorb if the vote removes them. */
function branchDebtOf(branch: BranchEntry[]): number {
    return branch.reduce((sum, e) => sum + (typeof e?.debt_c === 'number' && Number.isSafeInteger(e.debt_c) ? e.debt_c : 0), 0);
}

// ── Pause branch (removal by vote S5: design §3.5, §2 row 7, Q5) ────────────────────────────────

/** Why a branch pause is refused, to the owner: answered with its HTTP status and words, nothing paused. */
export interface BranchPauseRefusal { status: number; error: string; code?: string }

/** One account in the branch, and whether the pause lists it (branchPauseSelection). */
export interface BranchSelectionAccount {
    pubkey: string;
    name: string;
    standing: number;
    established: boolean;
    /** On the list: paused, and named by the vote. */
    listed: boolean;
    /** Why one is left off: established (unless the owner names it), a node role (no vote removes one), already paused or held, an enterprise. */
    leftOff?: 'established' | 'role' | 'paused' | 'enterprise';
}

/** The root of a branch pause holds a node role, which no vote removes (§3.8). */
export const BRANCH_ROOT_HOLDS_ROLE = "This member holds an owner or admin role on this community's server, and no community vote removes one. "
    + 'Take that role away first; after that, their branch can be paused.';
/** A branch pause that would list one account: that is a pause of one member, made from their own page. */
export const BRANCH_OF_ONE = 'Only one account in this branch would be paused, so pause that member on their own instead.';

/**
 * The accounts an owner's branch pause lists (pauseBranch): the member chosen (`root`) and everyone in their invite subtree
 * (state-engine inviteBranchOf) still here, but for these, left off the list and not paused:
 *  - an established account (standing BURST.establishedStanding or more, as engine/burst-cleanup.ts judges it, a post hidden
 *    for review counting as kept), unless the owner names it in `include`: real people do get invited by someone who later
 *    turns out bad (design §3.5). The card names them separately (`params.established`). The root is the owner's own choice,
 *    so it is listed whatever its standing;
 *  - an owner or admin of this server (a role a pause held aside included): no vote removes one (§3.8);
 *  - an account already paused, held or closed (mayBePaused): its own vote, or none, decides it;
 *  - an enterprise's account or a visitor's row, which are nobody's membership.
 * Reads only. `refusal` says why nothing would be paused: the root can't be listed, or one account would be.
 */
export function branchPauseSelection(rootPubkey: string, include: readonly string[] = [], now: number = Date.now()):
    { accounts: BranchSelectionAccount[]; refusal: BranchPauseRefusal | null } {
    const accounts: BranchSelectionAccount[] = [];
    const named = new Set(include);
    for (const pubkey of inviteBranchOf(rootPubkey)) {
        if (!isNameableAccount(pubkey)) continue;
        const member = getMember(pubkey);
        if (!member || member.status === 'pruned' || isVisitorRow(pubkey)) continue;
        const parts = standingParts(pubkey, now, { hiddenCountsAsKept: true });
        const established = parts.total >= BURST.establishedStanding;
        const account: BranchSelectionAccount = {
            pubkey, name: member.callsign || pubkey.slice(0, 8), standing: parts.total, established, listed: false,
        };
        if (member.isTreasury) account.leftOff = 'enterprise';
        else if (heldPrivilegedRole(pubkey)) account.leftOff = 'role';
        else if (!mayBePaused(member)) account.leftOff = 'paused';
        else if (established && pubkey !== rootPubkey && !named.has(pubkey)) account.leftOff = 'established';
        else account.listed = true;
        accounts.push(account);
    }
    const root = accounts.find(a => a.pubkey === rootPubkey);
    let refusal: BranchPauseRefusal | null = null;
    if (!root) refusal = { status: 404, error: word('Member not found') };
    else if (root.leftOff === 'role') refusal = { status: 400, error: BRANCH_ROOT_HOLDS_ROLE };
    else if (root.leftOff) refusal = { status: 409, error: `${root.name} is already paused or held, or is an enterprise, so no branch can be paused from them` };
    else if (accounts.filter(a => a.listed).length < 2) refusal = { status: 409, error: BRANCH_OF_ONE };
    return { accounts, refusal };
}

/** A visitor's row (a member of another community, seen here): nobody's membership here. */
function isVisitorRow(pubkey: string): boolean {
    return !!(db.prepare('SELECT COALESCE(is_visitor, 0) AS v FROM members WHERE public_key = ?').get(pubkey) as { v: number } | undefined)?.v;
}

export interface PauseBranchOptions {
    /** Established accounts in the branch the owner names, to list them too (design §3.5). */
    include?: readonly string[];
    /** The route asked the owner's fresh proof: always, for a branch. */
    freshProof?: boolean;
}

/**
 * Why pauseBranch would refuse, or null, with the selection it would make. Writes nothing; the route asks it before the
 * owner's fresh proof is spent. Where the community votes only; by an owner-level actor (an owner's key, or the server's
 * password); with a pause's reason; the selection (branchPauseSelection); and each listed account through the chain rules
 * (pauseChainRefusal: the cool-down, a third pause in 90 days, a second within 30 days with the last reason), so a branch
 * never takes in someone a pause of their own could not. One refused account refuses the whole branch, named.
 */
export function pauseBranchRefusal(rootPubkey: string, actor: string, reason: string, opts: PauseBranchOptions = {}):
    { refusal: BranchPauseRefusal | null; accounts: BranchSelectionAccount[] } {
    if (!decisionsOn()) return { refusal: { status: 404, error: featureOffMessage('decisions'), code: FEATURE_OFF }, accounts: [] };
    if (!isOwnerLevelActor(actor)) return { refusal: { status: 403, error: word('Only an owner of this node can pause a whole invite branch') }, accounts: [] };
    const reasonProblem = suspendReasonProblem(reason);
    if (reasonProblem) return { refusal: { status: 400, error: reasonProblem }, accounts: [] };
    const { accounts, refusal } = branchPauseSelection(rootPubkey, opts.include ?? []);
    if (refusal) return { refusal, accounts };
    const cleanReason = String(reason).trim();
    for (const a of accounts.filter(x => x.listed)) {
        const chain = pauseChainRefusal(a.pubkey, actor, cleanReason, { freshProof: opts.freshProof });
        if (chain) return { refusal: { status: chain.status, error: chain.error, code: chain.code }, accounts };
    }
    return { refusal: null, accounts };
}

/**
 * An owner pauses a whole invite branch at once (removal by vote S5; design §3.5): the sybil case of a community whose door
 * is its invites, where one member brought in a crowd of fakes. Every listed account (branchPauseSelection) is paused, as
 * pauseMember pauses one ('disabled': reads as a non-member, posts nothing, brings nobody in, listings off the board, keeps
 * its vote on every other Decision), and ONE vote opens on removing them all, "Remove these N accounts?": a pause's own
 * vote (isPauseVote) whose params list them (isBranchVote: `branch`, each with the Beans it owes, `branchDebt` their total
 * the Commons would absorb, `commonsPool`) and name the established accounts left off (`established`). Decided as any
 * removal is, by whoever Who decides a removal says (chooseRemovalDecider): the whole community, or, under a jury rule, one
 * jury for the whole branch, drawn for its root's key, its pool and roll kept as a member's are (DESIGN-removal-jury-j2-calls-
 * fable.md call 4, J2c). Yes starts one grace window for every account on the list (startBranchGrace) and removes each at
 * its end (pruneBranchVote); No, a tie or a missed quorum lifts every pause on the tick that closes it. Nobody on the list
 * votes on it, nor counts in its electorate or sits on its jury. Each may reply to its case (replyToRemovalCase). The
 * owners are told, as of every pause. Moves no Beans. Returns the vote, or the refusal; nothing is written when refused.
 */
export function pauseBranch(rootPubkey: string, actor: string, reason: string, opts: PauseBranchOptions = {}):
    { success: true; decision: Decision; leftOff: BranchSelectionAccount[] } | ({ success: false } & BranchPauseRefusal) {
    assertPlainTablesWritable();
    const { refusal, accounts } = pauseBranchRefusal(rootPubkey, actor, reason, opts);
    if (refusal) return { success: false, ...refusal };
    const cleanReason = String(reason).trim();
    const listed = accounts.filter(a => a.listed);
    const id = crypto.randomUUID();
    const now = new Date();
    const opensAt = now.toISOString();
    const closesAt = new Date(now.getTime() + EMERGENCY_SUSPENSION_DAYS * DAY_MS).toISOString();
    const rootName = accounts.find(a => a.pubkey === rootPubkey)!.name;
    const pausedByName = actor !== 'owner:password' ? callsignOf(actor) : null;
    let decision!: Decision;
    try {
        db.transaction(() => {
            // Again inside the transaction, as pauseMember asks its chain rules there: nothing is paused if one now refuses.
            for (const a of listed) {
                const chain = pauseChainRefusal(a.pubkey, actor, cleanReason, { freshProof: opts.freshProof });
                if (chain) throw new PauseRefusedError(chain);
            }
            const branch: BranchEntry[] = listed.map(a => {
                const { balance_c, debt_c } = removalBalanceParams(a.pubkey);
                return { pubkey: a.pubkey, name: a.name, balance_c, debt_c };
            });
            const established = accounts.filter(a => a.leftOff === 'established');
            // Who decides it, by the community's rule, as one member's removal (chooseRemovalDecider): under a jury rule, one
            // jury for the whole branch (J2c), drawn before anyone in it is paused.
            const draw = chooseRemovalDecider({
                kind: 'branch', root: rootPubkey, listed: listed.map(a => a.pubkey), established: established.map(a => a.pubkey),
                actor, atMs: now.getTime(),
            }).draw;
            const params = {
                rule: PAUSE_VOTE_RULE, pausedBy: actor, pausedAt: opensAt, ...(pausedByName ? { pausedByName } : {}), reason: cleanReason,
                ...(draw ? { decider: 'jury', jury: draw.params } : { decider: 'everyone' }),
                root: { pubkey: rootPubkey, name: rootName },
                branch,
                branchDebt: branchDebtOf(branch),
                commonsPool_c: getCommonsBalanceExact(),
                established: established.map(a => ({ pubkey: a.pubkey, name: a.name })),
            };
            for (const a of listed) setUserStatusRow(a.pubkey, 'disabled', { actor, how: 'suspended' });
            const { title, description } = branchVoteWords(params);
            db.prepare(`
                INSERT INTO decisions (
                    id, author_pubkey, title, description, touches, effect, subject, params,
                    franchise, status, opens_at, closes_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, 'member', 'remove_member', NULL, ?, '1m1v', 'open', ?, ?, ?, ?)
            `).run(id, SYSTEM_AUTHOR, title, description, JSON.stringify(params), opensAt, closesAt, opensAt, opensAt);
            if (draw) writeJuryRecords(id, draw.pool, draw.jury, draw.stoodAside, opensAt);
            notePauseForOwners(id, actor, false, listed.length);
            decision = getDecision(id)!;
        })();
    } catch (e) {
        if (e instanceof PauseRefusedError) return { success: false, status: e.status, error: e.message, code: e.code };
        throw e;
    }
    for (const a of listed) broadcast({ type: 'profile_updated', publicKey: a.pubkey });
    // No decision_created broadcast: an app from before the branch vote would be handed a card it can't draw. Apps read it
    // from the list, which serves it only to one that says it draws it (routes/commons.ts `draws=branch`).
    noticeRemovalVoteOpened(decision);
    return { success: true, decision, leftOff: accounts.filter(a => !a.listed) };
}

/**
 * A branch's vote passed (or, too few being able to vote, an owner decided it): every account still on its list and still
 * paused waits out one 7-day grace window, its credit frozen, as one removal does (executeDecision); an admin may halt it
 * (all of them back) or speed it up. An account that deleted itself meanwhile is gone already. Moves no Beans.
 */
function startBranchGrace(decision: Decision, now: string): { success: boolean; status: DecisionStatus; error?: string } {
    const graceEndsAt = new Date(Date.now() + 7 * DAY_MS).toISOString();
    const byOwner = !!decision.ownerDecidedAt && !tallyDecision(decision.id).passed;
    const graceReason = `${byOwner ? `${DECIDED_BY_OWNER}. ` : ''}Members suspended. 7-day grace period active before destructive removal.`;
    const waiting = removalSubjects(decision).filter(pk => getMember(pk)?.status === 'disabled');
    db.transaction(() => {
        for (const pk of waiting) db.prepare('UPDATE members SET credit_frozen = 1 WHERE public_key = ?').run(pk);
        db.prepare(`
            UPDATE decisions SET status = 'execution_pending_grace', grace_period_ends_at = ?, execution_reason = ?,
                owner_decision_carried_at = CASE WHEN ? THEN ? ELSE owner_decision_carried_at END, updated_at = ?
            WHERE id = ?
        `).run(graceEndsAt, graceReason, byOwner ? 1 : 0, now, now, decision.id);
    })();
    for (const pk of waiting) broadcast({ type: 'profile_updated', publicKey: pk });
    announceDecisionUpdated(decision.id);
    return { success: true, status: 'execution_pending_grace' };
}

/**
 * A branch's removal carried out (the tick at the end of its grace window, or an admin's Accelerate): adminPruneUser for
 * each account on its list as the community's vote, each in its own transaction, as the owner's prune branch did. One that
 * fails (a confiscation refused) stays paused, and the Decision's reason names it, for an admin to lift or remove by hand;
 * the others are removed. One already gone (deleted itself) counts as removed.
 */
function pruneBranchVote(decision: Decision, now: string, how: string): void {
    const notRemoved: string[] = [];
    const notPaused: string[] = [];
    for (const pk of removalSubjects(decision)) {
        const member = getMember(pk);
        if (!member || member.status === 'pruned') continue;
        // No longer paused (brought back by a way that left them on the list): this vote holds them no more, so it removes
        // nobody who walks free, and its record names them.
        if (member.status !== 'disabled') {
            notPaused.push(branchEntryOf(decision, pk)?.name || pk.slice(0, 8));
            continue;
        }
        try {
            adminPruneUser(pk, COMMUNITY_DECISION_ACTOR);
        } catch (e: any) {
            const name = branchEntryOf(decision, pk)?.name || pk.slice(0, 8);
            notRemoved.push(`${name} (${e?.message || String(e)})`);
            console.warn(`[Decisions] ${decision.id}: a branch removal of ${pk.slice(0, 8)} failed: ${e?.message || e}`);
        }
    }
    // Those the community's own vote brought back in the window left the list (dropFromBranch `byVote`): named too.
    const broughtBack = (Array.isArray(decision.params.lifted) ? decision.params.lifted as BranchLifted[] : [])
        .filter(l => l && typeof l.byVote === 'string').map(l => l.name);
    const reason = [
        how,
        ...(broughtBack.length ? [`Brought back by a community vote, so not removed: ${broughtBack.join('; ')}`] : []),
        ...(notPaused.length ? [`No longer paused, so not removed: ${notPaused.join('; ')}`] : []),
        ...(notRemoved.length ? [`Not removed, still paused: ${notRemoved.join('; ')}`] : []),
    ].join('. ');
    db.prepare(`
        UPDATE decisions SET status = 'executed', executed_at = ?, execution_reason = ?, updated_at = ? WHERE id = ?
    `).run(now, reason, now, decision.id);
    announceDecisionUpdated(decision.id);
}

// ── Fair removal votes (removal by vote, Amendment A points 2–5) ────────────────────────────────

/** What the fair-vote calls answer: a refusal carries its HTTP status, and its code where it has one. */
export type FairVoteResult = { success: true } | { success: false; status: number; error: string; code?: string };

/** The community's vote on removing a member with this id, or null: a scoped vote, another effect, or no such id. */
function communityRemovalVote(decisionId: string): Decision | null {
    const d = getDecision(decisionId);
    return d && d.scopeKind === 'community' && d.effect === 'remove_member' ? d : null;
}

/** How long the member's reply may be: as long as the case it answers may be (suspendReasonProblem). */
export const REMOVAL_REPLY_MAX_CHARS = 1000;
export const REPLY_ONLY_BY_SUBJECT = word('Only the member this vote is about can reply to its case.');
export const REPLY_AFTER_CLOSE = word('This vote has closed, so the reply to its case stays as it is.');
export const REPLY_EMPTY = word('Write your reply first.');
export const REPLY_TOO_LONG = word('A reply can be at most 1,000 characters. Please shorten it.');
export const REPLY_TAKEN_DOWN = word('An admin took down your reply to this case, so it stays down for this vote.');

/**
 * The member a vote on removing them is about replies to its case (Amendment A point 2), in their own words, shown beside
 * the case to everyone who reads the vote. While the vote is open, when it can still change a vote; written again, it
 * replaces the last, and once the vote closes it stays as it was. Only the member themself, signed: a paused member
 * included, since a pause's own vote is always about one. The words go on the Decision and nowhere else: no log, no push,
 * no alert. They go with the member's account when they delete it (eraseRepliesOf). Once an admin has taken a reply down
 * (adminHideReply) the member can't write another on that vote: a new one would put back what was taken down. On a vote
 * a jury decides, the first answer on it pushes every seated juror, naming nobody (design §7, slice J2b:
 * noticeJuryOfReply); a rewrite pushes nobody.
 */
export function replyToRemovalCase(decisionId: string, actor: string, reply: unknown, push: RemovalVotePush = dispatchPushNotification): FairVoteResult {
    assertPlainTablesWritable();
    if (!decisionsOn()) return { success: false, status: 404, error: featureOffMessage('decisions'), code: FEATURE_OFF };
    const decision = communityRemovalVote(decisionId);
    if (!decision) return { success: false, status: 404, error: word('Decision not found') };
    const entry = branchEntryOf(decision, actor);
    if (!actor || (actor !== decision.subject && !entry)) return { success: false, status: 403, error: REPLY_ONLY_BY_SUBJECT };
    if (entry ? entry.replyHiddenAt : decision.replyHiddenAt) return { success: false, status: 409, error: REPLY_TAKEN_DOWN };
    if (decision.status !== 'open' || parseDbTime(decision.closesAt) <= Date.now()) {
        return { success: false, status: 409, error: REPLY_AFTER_CLOSE };
    }
    const text = typeof reply === 'string' ? replaceLoneSurrogates(reply).trim() : '';
    if (!text) return { success: false, status: 400, error: REPLY_EMPTY };
    if (text.length > REMOVAL_REPLY_MAX_CHARS) return { success: false, status: 400, error: REPLY_TOO_LONG };
    const now = new Date().toISOString();
    // The vote's first answer, of anyone it is about: the one a jury is told of.
    const answeredBefore = !!decision.subjectRepliedAt
        || (isBranchVote(decision) && (decision.params.branch as BranchEntry[]).some(e => !!e?.repliedAt));
    if (entry) {
        // On a branch's vote each account on its list replies for itself, on its own entry (BranchEntry).
        updateBranchEntry(decision, actor, e => ({ ...e, reply: text, repliedAt: now }), now);
    } else {
        db.prepare('UPDATE decisions SET subject_reply = ?, subject_replied_at = ?, updated_at = ? WHERE id = ? AND reply_hidden_at IS NULL')
            .run(text, now, now, decisionId);
    }
    announceDecisionUpdated(decisionId);
    if (!answeredBefore && juryOf(decision)) noticeJuryOfReply(decision, push);
    return { success: true };
}

/** Rewrite one account's entry on a branch's list, read again inside the write. Returns whether it was there. */
function updateBranchEntry(decision: Pick<Decision, 'id'>, pubkey: string, change: (e: BranchEntry) => BranchEntry, nowIso: string): boolean {
    let changed = false;
    db.transaction(() => {
        const fresh = getDecision(decision.id);
        if (!fresh || !isBranchVote(fresh)) return;
        const branch = (fresh.params.branch as BranchEntry[]).map(e => {
            if (e?.pubkey !== pubkey) return e;
            changed = true;
            return change(e);
        });
        if (changed) db.prepare('UPDATE decisions SET params = ?, updated_at = ? WHERE id = ?').run(JSON.stringify({ ...fresh.params, branch }), nowIso, fresh.id);
    })();
    return changed;
}

/**
 * A member deletes their account (state-engine purgeMemberSelf), and their replies go with it, as every message they wrote
 * does: on each vote about them, open or closed (a member the vote removed deletes after it), the words and when they
 * wrote them. Stamped, so a standby's next copy drops them too. Inside the caller's transaction. Returns the votes it
 * changed, for announceDecisionUpdated once that has committed.
 */
export function eraseRepliesOf(subjectPubkey: string, at: string): string[] {
    const ids = (db.prepare('SELECT id FROM decisions WHERE subject = ? AND (subject_reply IS NOT NULL OR subject_replied_at IS NOT NULL)')
        .all(subjectPubkey) as { id: string }[]).map(r => r.id);
    const erase = db.prepare('UPDATE decisions SET subject_reply = NULL, subject_replied_at = NULL, updated_at = ? WHERE id = ?');
    for (const id of ids) erase.run(at, id);
    // A branch's vote keeps each account's reply on its own entry.
    const branchVotes = (db.prepare(`SELECT * FROM decisions d WHERE d.subject IS NULL AND ${namesMemberSql('d', '@pk')}`).all({ pk: subjectPubkey }) as any[])
        .map(rowToDecision).filter(d => { const e = branchEntryOf(d, subjectPubkey); return !!e && (e.reply !== undefined || e.repliedAt !== undefined); });
    for (const d of branchVotes) {
        updateBranchEntry(d, subjectPubkey, ({ reply: _r, repliedAt: _a, ...rest }) => rest, at);
        ids.push(d.id);
    }
    return ids;
}

/** The fewest characters of an admin's public reason for hiding a case, as for a halt (adminHaltDecision). */
export const HIDE_CASE_REASON_MIN_CHARS = 10;
/** The admin a vote on removing them is about never hides its case (adminHideCase). */
export const HIDE_OWN_CASE = "This vote is about you, so you can't hide its case. Another admin can.";

/**
 * An admin hides the case of a vote on removing a member, as one shown to be false (Amendment A point 4), with a reason
 * members read in its place (publicDecision). Kept as a halt is kept: when, which admin (members never get the key) and
 * why. Any admin, as the brake is any admin's (design §10 Q12), but never the one the vote is about: an owner or admin a
 * pause's vote is about has their role back once it closes (no vote removes them, §3.8), and would be judging the case
 * against them, as they may not vote on it (OWN_REMOVAL_VOTE_ERROR). Another admin can. The server's password is shared,
 * so who signs in with it can't be told apart (the operators' page says so). It hides words and changes nothing else: an
 * open vote runs on (halting it, which lifts the pause, is the brake's), and a removal its vote carried still completes.
 * At any status, since a case stays readable after its vote, which is when it is most often shown false. Once hidden it
 * stays hidden.
 */
export function adminHideCase(decisionId: string, adminActor: string, reason: unknown): FairVoteResult {
    assertPlainTablesWritable();
    if (!isAdminActor(adminActor)) return { success: false, status: 403, error: word('Only a node admin can hide a case') };
    const clean = typeof reason === 'string' ? replaceLoneSurrogates(reason).trim() : '';
    if (clean.length < HIDE_CASE_REASON_MIN_CHARS) {
        return { success: false, status: 400, error: word('A public reason (at least 10 characters) is required to hide a case') };
    }
    if (clean.length > 1000) return { success: false, status: 400, error: 'Reason is too long (1000 characters at most)' };
    const decision = communityRemovalVote(decisionId);
    if (!decision) return { success: false, status: 404, error: word('Only a vote on removing a member has a case to hide') };
    if (removalSubjects(decision).includes(adminActor)) return { success: false, status: 403, error: HIDE_OWN_CASE };
    if (decision.caseHiddenAt) return { success: false, status: 409, error: word('This case is already hidden') };
    const now = new Date().toISOString();
    db.prepare(`
        UPDATE decisions SET case_hidden_at = ?, case_hidden_by = ?, case_hidden_reason = ?, updated_at = ?
        WHERE id = ? AND case_hidden_at IS NULL
    `).run(now, adminActor, clean, now, decisionId);
    announceDecisionUpdated(decisionId);
    return { success: true };
}

/**
 * An admin takes down the member's reply to the case of a vote on removing them, with a public reason members read in its
 * place: for a reply that harms someone else, an address or a phone number, a threat (the deciding review of #2585). As a
 * case is hidden (adminHideCase): any admin or owner, never a moderator; a reason of HIDE_CASE_REASON_MIN_CHARS or more;
 * at any status, since a reply stays on the closed vote; once. Kept as a hidden case is kept: when, which admin (members
 * never get the key) and why. Unlike a case, the words themselves go, from the vote's row and so from a standby's next
 * copy, as when the member deletes their account (eraseRepliesOf): what a reply is taken down for is what it says about
 * someone else, and the case stays the record of what was alleged. The member is told (noticeReplyTakenDown), and can't
 * write another on that vote (replyToRemovalCase). The vote itself is unchanged.
 */
export function adminHideReply(decisionId: string, adminActor: string, reason: unknown, push: RemovalVotePush = dispatchPushNotification, member?: unknown): FairVoteResult {
    assertPlainTablesWritable();
    if (!isAdminActor(adminActor)) return { success: false, status: 403, error: word('Only a node admin can take down a reply') };
    const clean = typeof reason === 'string' ? replaceLoneSurrogates(reason).trim() : '';
    if (clean.length < HIDE_CASE_REASON_MIN_CHARS) {
        return { success: false, status: 400, error: word('A public reason (at least 10 characters) is required to take down a reply') };
    }
    if (clean.length > 1000) return { success: false, status: 400, error: 'Reason is too long (1000 characters at most)' };
    const decision = communityRemovalVote(decisionId);
    if (!decision) return { success: false, status: 404, error: word('Only a vote on removing a member has a reply to take down') };
    // A branch's vote: one account's reply, named by `member` (BranchEntry).
    if (isBranchVote(decision)) {
        const entry = typeof member === 'string' ? branchEntryOf(decision, member) : null;
        if (!entry) return { success: false, status: 400, error: word('Name the account on this vote whose reply to take down') };
        if (entry.replyHiddenAt) return { success: false, status: 409, error: word('This reply is already taken down') };
        if (!entry.reply) return { success: false, status: 409, error: word('The member has written no reply on this vote') };
        const now = new Date().toISOString();
        updateBranchEntry(decision, entry.pubkey, ({ reply: _r, repliedAt: _a, ...rest }) =>
            ({ ...rest, replyHiddenAt: now, replyHiddenBy: adminActor, replyHiddenReason: clean }), now);
        announceDecisionUpdated(decisionId);
        noticeReplyTakenDown(entry.pubkey, push);
        return { success: true };
    }
    if (decision.replyHiddenAt) return { success: false, status: 409, error: word('This reply is already taken down') };
    if (!decision.subjectReply) return { success: false, status: 409, error: word('The member has written no reply on this vote') };
    const now = new Date().toISOString();
    const taken = db.prepare(`
        UPDATE decisions SET subject_reply = NULL, subject_replied_at = NULL,
            reply_hidden_at = ?, reply_hidden_by = ?, reply_hidden_reason = ?, updated_at = ?
        WHERE id = ? AND reply_hidden_at IS NULL AND subject_reply IS NOT NULL
    `).run(now, adminActor, clean, now, decisionId);
    if (taken.changes === 0) return { success: false, status: 409, error: word('This reply is already taken down') };
    announceDecisionUpdated(decisionId);
    if (decision.subject) noticeReplyTakenDown(decision.subject, push);
    return { success: true };
}

export const REPORT_CASE_ONLY_BY_SUBJECT = word('Only the member this vote is about can report its case as false.');
export const REPORT_CASE_NAMES_NOBODY = word("This case was brought with the server's password, so it names nobody to report.");

/**
 * Whom the member a vote on removing them is about reports, reporting its case as a false accusation (Amendment A point
 * 4), and the report's reason: whoever brought it (the admin who paused them, or the member who proposed it), named in
 * Reports with every other report for the admins and owners to judge, with the member's own words if they give any. Any
 * status: a case can be shown false after its vote. Only the member: they know whether it is false, and it is one report
 * a case, not a pile-on. A case brought with the server's password names nobody to report.
 */
export function removalCaseReport(decisionId: string, reporter: string, words: unknown):
    { success: true; target: string; reason: string; ref: string } | { success: false; status: number; error: string } {
    const decision = communityRemovalVote(decisionId);
    if (!decision) return { success: false, status: 404, error: word('Decision not found') };
    const entry = branchEntryOf(decision, reporter);
    if (!reporter || (reporter !== decision.subject && !entry)) return { success: false, status: 403, error: REPORT_CASE_ONLY_BY_SUBJECT };
    const target = isPauseVote(decision) ? decision.params?.pausedBy : decision.authorPubkey;
    if (typeof target !== 'string' || target === SYSTEM_AUTHOR || !getMember(target)) {
        return { success: false, status: 409, error: REPORT_CASE_NAMES_NOBODY };
    }
    const name = entry?.name || (typeof decision.params?.memberName === 'string' && decision.params.memberName) || reporter.slice(0, 8);
    const own = typeof words === 'string' ? replaceLoneSurrogates(words).trim().slice(0, 300) : '';
    const ref = decision.id.slice(0, 8);
    const said = tr('A false accusation, in the vote on removing {name} ({ref})', { name, ref });
    // `ref` is how the reason names the vote, in any language: the route finds a report already about it by it.
    return { success: true, target, reason: own ? `${said}: ${own}` : said, ref: `(${ref})` };
}

/**
 * How long after a vote on removing a member ends without removing them whoever brought it may not bring another on them
 * (Amendment A point 5): 90 days, the window of the design's re-pause rule (§3.4).
 */
export const REMOVAL_COOL_DOWN_DAYS = 90;

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Why `actor` may not pause `subjectPubkey` now (Amendment A point 5), or null: a vote on removing them that `actor`
 * brought (paused them for it, or proposed it before proposing a removal closed) ended without removing them less than
 * REMOVAL_COOL_DOWN_DAYS ago. Ended so: the community said No or tied ('failed'), too few voted ('unresolved'), or it was
 * stopped before it closed, by a halt or by lifting the pause ('admin_halted' with no grace window begun), or, a branch's
 * vote, it took them off its list (a hand lift, or the community's vote to bring them back). Not a removal the
 * community passed that an admin then halted in its grace window, nor one that passed and couldn't be carried out
 * ('execution_blocked'): the community agreed with that case. Another admin may still pause them, under the usual rules.
 * Only where the community votes: with votes off a pause opens no vote, and the moderators decide (design §10 Q11). The
 * same proposer is the same actor: an admin's key, or the server's password (an owner). pauseChainRefusal asks it first,
 * so adminEmergencySuspend, actionReport and pauseMember refuse a pause with it, and the routes ask it before any fresh
 * proof. Its last sentence says who else may pause them now, as the chain rules allow: another admin; or, while a vote
 * on them ended less than REPAUSE_NEEDS_OWNER_DAYS ago, an owner with a new reason (another owner, to an owner or the
 * password: they are refused here too); or, with a third pause refused to everyone, nobody, which it then leaves unsaid.
 */
export function removalCoolDownRefusal(subjectPubkey: string | null | undefined, actor: string | null | undefined, now: number = Date.now()): string | null {
    if (!actor || !subjectPubkey || !decisionsOn()) return null;
    const ended = votesEndedWithoutRemoving(subjectPubkey).filter(v => broughtBy(v.decision) === actor).map(v => v.endedAt);
    if (!ended.length) return null;
    const last = Math.max(...ended);
    const until = last + REMOVAL_COOL_DOWN_DAYS * DAY_MS;
    if (now >= until) return null;
    const name = callsignOf(subjectPubkey) || subjectPubkey.slice(0, 8);
    const values = { name, ended: dayOf(last), until: dayOf(until) };
    if (thirdPauseRefused(subjectPubkey, now)) {
        return tr("A vote you brought on removing {name} ended on {ended} without removing them, so you can't pause {name} again until {until}.", values);
    }
    if (repauseWindow(subjectPubkey, now)) {
        return isOwnerLevelActor(actor)
            ? tr("A vote you brought on removing {name} ended on {ended} without removing them, so you can't pause {name} again until {until}. Another owner can, with a new reason.", values)
            : tr("A vote you brought on removing {name} ended on {ended} without removing them, so you can't pause {name} again until {until}. An owner can, with a new reason.", values);
    }
    return tr("A vote you brought on removing {name} ended on {ended} without removing them, so you can't pause {name} again until {until}. Another admin can.", values);
}

/** The code a cool-down refusal answers with (removalCoolDownRefusal), so an admin's app can tell it from other refusals. */
export const REMOVAL_COOL_DOWN_CODE = 'removal_cool_down';

// ── Pause chains (removal by vote S4: design §3.4, "Abuse case: a pause chain") ─────────────────────────────────

/**
 * After a vote on removing a member ends without removing them (votesEndedWithoutRemoving), pausing them again within this
 * many days is an owner's, with a reason that is not that vote's (design §3.4 rule 2; Marty 23 Oct "Accept all", 24 Oct).
 */
export const REPAUSE_NEEDS_OWNER_DAYS = 30;
/** A third pause of the same member within this many days of the first is refused to everyone (design §3.4 rule 3). */
export const THIRD_PAUSE_DAYS = 90;
/** One admin with this many pauses whose votes are still open makes another only with the owner's fresh proof (§3.4). */
export const OPEN_PAUSES_BEFORE_PROOF = 5;

/** What a pause the chain rules refuse answers with (pauseChainRefusal), so an admin's app can tell each from the others. */
export const REPAUSE_NEEDS_OWNER_CODE = 'repause_needs_owner';
export const REPAUSE_SAME_REASON_CODE = 'repause_same_reason';
export const THIRD_PAUSE_CODE = 'third_pause';
export const OPEN_PAUSES_PROOF_CODE = 'open_pauses_need_proof';
/** Every code a pause refusal carries, the cool-down's included: the report route answers each with its code. */
export const PAUSE_REFUSAL_CODES: ReadonlySet<string> = new Set([
    REMOVAL_COOL_DOWN_CODE, REPAUSE_NEEDS_OWNER_CODE, REPAUSE_SAME_REASON_CODE, THIRD_PAUSE_CODE, OPEN_PAUSES_PROOF_CODE,
]);

/** A pause refused (pauseChainRefusal): its HTTP status, the words an admin reads, and its code. */
export interface PauseRefusal { status: number; error: string; code: string }

/** pauseMember's refusal, thrown inside its caller's transaction so nothing written before it stays. */
export class PauseRefusedError extends Error {
    readonly status: number;
    readonly code: string;
    constructor(refusal: PauseRefusal) {
        super(refusal.error);
        this.name = 'PauseRefusedError';
        this.status = refusal.status;
        this.code = refusal.code;
    }
}

/** Who brought a vote on removing a member: the admin whose pause opened it, or the member who proposed it before S3. */
function broughtBy(decision: Decision): unknown {
    return isPauseVote(decision) ? decision.params?.pausedBy : decision.authorPubkey;
}

/** A vote on removing a member that ended without removing them (votesEndedWithoutRemoving): when, and how it is told. */
interface VoteEndedWithoutRemoving { decision: Decision; endedAt: number; after: SecondPauseAfter }

/**
 * The community's votes on removing this member that ended without removing them, newest first, each with when it ended:
 * the community said No or tied ('failed', at its close), too few voted ('unresolved', at its close), or it was stopped
 * before it closed, by a halt or by lifting the pause ('admin_halted' with no grace window begun, when it was stopped). Not
 * a removal the community passed that an admin then halted in its grace window, nor one that passed and couldn't be carried
 * out ('execution_blocked'): the community agreed with that case. A branch's vote that took them off its list
 * (liftedFromBranchSql) ended for them then, whatever it went on to decide for the others: told as one member's vote is
 * when it ends so, a bring-back vote's as cancelled ('failed'), a hand lift's as stopped. The cool-down
 * (removalCoolDownRefusal) reads the ones a given admin brought, and the re-pause rule (repauseWindow) the newest of all.
 */
function votesEndedWithoutRemoving(subjectPubkey: string): VoteEndedWithoutRemoving[] {
    return (db.prepare(`
        SELECT * FROM decisions d
        WHERE d.effect = 'remove_member' AND d.scope_kind = 'community' AND (
            (${namesMemberSql('d', '@pk')}
              AND (d.status IN ('failed', 'unresolved') OR (d.status = 'admin_halted' AND d.grace_period_ends_at IS NULL)))
            OR ${liftedFromBranchSql('d', '@pk')})
    `).all({ pk: subjectPubkey }) as any[]).map(rowToDecision)
        .map(decision => endedWithoutRemoving(decision, subjectPubkey))
        .filter(v => Number.isFinite(v.endedAt))
        .sort((a, b) => b.endedAt - a.endedAt);
}

/** When and how a vote votesEndedWithoutRemoving found ended for this member: their leaving its list first, if they did. */
function endedWithoutRemoving(decision: Decision, pubkey: string): VoteEndedWithoutRemoving {
    const left = liftedEntryOf(decision, pubkey);
    if (left) return { decision, endedAt: parseDbTime(left.at), after: left.byVote ? 'no' : 'stopped' };
    const { status, executionReason } = decision;
    if (status === 'admin_halted') return { decision, endedAt: parseDbTime(decision.adminHaltedAt), after: 'stopped' };
    const after = status === 'unresolved' ? 'too_few' : executionReason?.startsWith(YES_FLOOR_RECORD) ? 'too_few_yes' : 'no';
    return { decision, endedAt: parseDbTime(decision.closesAt), after };
}

/**
 * The vote whose end makes pausing this member again an owner's act with a new reason (design §3.4 rule 2), and the moment
 * that stops: the newest vote that ended without removing them, while it ended less than REPAUSE_NEEDS_OWNER_DAYS ago.
 */
function repauseWindow(subjectPubkey: string, now: number): (VoteEndedWithoutRemoving & { until: number }) | null {
    const last = votesEndedWithoutRemoving(subjectPubkey)[0];
    if (!last) return null;
    const until = last.endedAt + REPAUSE_NEEDS_OWNER_DAYS * DAY_MS;
    return now < until ? { ...last, until } : null;
}

/**
 * Whether the chain rules speak to a pause of this member (pauseChainRefusal, repauseNeedsOwner): only where the community
 * votes, since with votes off a pause opens no vote and the moderators decide (design §10 Q11), and only on a member a
 * pause would be made on. Anyone else is refused by the guards before them, in their own words.
 */
function chainRulesApply(subjectPubkey: string): boolean {
    if (!subjectPubkey || !decisionsOn()) return false;
    const member = getMember(subjectPubkey);
    return !!member && !member.isTreasury && mayBePaused(member);
}

/**
 * Whether pausing this member now is an owner's act (design §3.4 rule 2): inside the window pauseChainRefusal refuses the
 * pause to an admin in (its rule 3). adminActionNeedsOwner asks it for a suspension and a report's pause, so the routes
 * ask that pause what they ask every owner-only one (routes/admin.ts stepUpIfOwnerOnly): an automation token, which acts
 * for an owner at admin level, is refused it, and the phone's Manage hand-off is asked its unlock again.
 */
export function repauseNeedsOwner(subjectPubkey: string, now: number = Date.now()): boolean {
    return chainRulesApply(subjectPubkey) && !!repauseWindow(subjectPubkey, now);
}

/**
 * Whether pausing this member again would be a third pause within THIRD_PAUSE_DAYS of the first (design §3.4 rule 3): two
 * pauses opened in that time, whatever their votes decided. Each pause opens its own vote (isPauseVote), so they are counted
 * by their votes' opening: a branch's vote too, and one that took them off its list since (liftedFromBranchSql) as well.
 */
function thirdPauseRefused(subjectPubkey: string, now: number): boolean {
    const since = now - THIRD_PAUSE_DAYS * DAY_MS;
    return (db.prepare(`
        SELECT * FROM decisions d WHERE (${namesMemberSql('d', '@pk')} OR ${liftedFromBranchSql('d', '@pk')})
          AND d.effect = 'remove_member' AND d.author_pubkey = @system AND d.scope_kind = 'community'
    `).all({ pk: subjectPubkey, system: SYSTEM_AUTHOR }) as any[]).map(rowToDecision)
        .filter(d => isPauseVote(d) && parseDbTime(d.opensAt) > since).length >= 2;
}

/** How many pauses this admin (a key, or the server's password) made whose votes are still open: the tripwire's count. */
export function openPausesBy(actor: string): number {
    return (db.prepare(`
        SELECT * FROM decisions WHERE status = 'open' AND effect = 'remove_member' AND author_pubkey = ? AND scope_kind = 'community'
    `).all(SYSTEM_AUTHOR) as any[]).map(rowToDecision)
        .filter(d => isPauseVote(d) && d.params?.pausedBy === actor).length;
}

/** The case a vote on removing a member was brought with: a pause's reason, or a member's proposal's own words. */
function caseOf(decision: Decision): string {
    return typeof decision.params?.reason === 'string' ? decision.params.reason : decision.description || '';
}

/**
 * Why `actor` may not pause this member now with `reason`, or null (removal by vote S4: design §3.4, "Abuse case: a pause
 * chain"; Marty 23 Oct "Accept all" and 24 Oct). One rule set, enforced where every pause is made: pauseMember refuses with
 * it, inside its caller's transaction, so no path that pauses gets past it. adminEmergencySuspend and actionReport ask it
 * before any write, and both routes before a fresh proof is spent. Only where the community votes: with votes off a pause
 * opens no vote, and the moderators decide (design §10 Q11). In order:
 *  1. The cool-down (Amendment A point 5, removalCoolDownRefusal): whoever brought a vote on removing them that ended
 *     without removing them waits 90 days.
 *  2. A third pause within THIRD_PAUSE_DAYS of the first is refused to everyone, an owner and the server's password too:
 *     the community has decided twice, and repeated conduct is for a Decision members propose (suspend_member), which
 *     stays open to them.
 *  3. Within REPAUSE_NEEDS_OWNER_DAYS of a vote that ended without removing them, only an owner (or the server's password,
 *     which only owners hold) pauses them again, and with a reason that is not that vote's case (not equal once both are
 *     trimmed: cheap, and enough to make the second reason a visible act). That pause's card says so (secondPauseOf). An
 *     admin's refusal says how that vote ended: the community decided (No), too few voted, or it was stopped. The routes
 *     ask that pause what they ask every owner-only one (repauseNeedsOwner, through adminActionNeedsOwner).
 *  4. The tripwire: an admin with OPEN_PAUSES_BEFORE_PROOF pauses whose votes are still open makes another only with the
 *     owner's fresh proof, which the routes ask (`freshProof`), so a plain admin is refused and an owner proves it.
 */
export function pauseChainRefusal(
    subjectPubkey: string, actor: string | null | undefined, reason: string, opts: { freshProof?: boolean; now?: number } = {},
): PauseRefusal | null {
    if (!chainRulesApply(subjectPubkey)) return null;
    const now = opts.now ?? Date.now();
    const coolDown = removalCoolDownRefusal(subjectPubkey, actor, now);
    if (coolDown) return { status: 403, error: coolDown, code: REMOVAL_COOL_DOWN_CODE };
    const name = callsignOf(subjectPubkey) || subjectPubkey.slice(0, 8);
    if (thirdPauseRefused(subjectPubkey, now)) {
        return { status: 403, code: THIRD_PAUSE_CODE, error: tr('{name} has been paused twice in 90 days already. A third time needs the community: propose a Decision.', { name }) };
    }
    const window = repauseWindow(subjectPubkey, now);
    if (window) {
        const values = { name, date: dayOf(window.endedAt), until: dayOf(window.until) };
        if (!isOwnerLevelActor(actor)) {
            // Told as that vote ended, as the card of an owner's second pause tells it (secondPauseSentence).
            return {
                status: 403, code: REPAUSE_NEEDS_OWNER_CODE,
                error: window.after === 'stopped'
                    ? tr('A vote on {name} was stopped on {date} without removing them. Only an owner can pause them again before {until}.', values)
                    : window.after === 'too_few'
                        ? tr('Too few members voted on {name} by {date}. Only an owner can pause them again before {until}.', values)
                        : tr('The community decided on {name} on {date}. Only an owner can pause them again before {until}.', values),
            };
        }
        if (caseOf(window.decision).trim() === reason.trim()) {
            return {
                status: 400, code: REPAUSE_SAME_REASON_CODE,
                error: tr('The last pause of {name} gave this same reason. Pausing them again before {until} needs a new one.', values),
            };
        }
    }
    const open = actor && !opts.freshProof ? openPausesBy(actor) : 0;
    if (open >= OPEN_PAUSES_BEFORE_PROOF) {
        return {
            status: 403, code: OPEN_PAUSES_PROOF_CODE,
            error: tr("You have {n} pauses whose votes are still open, so another needs an owner's fresh proof.", { n: open }),
        };
    }
    return null;
}

/** How the vote before a second pause ended: its `params.secondPause.after`, which both apps' secondPauseLine read. */
type SecondPauseAfter = 'no' | 'too_few_yes' | 'too_few' | 'stopped';

/**
 * What a pause made again within REPAUSE_NEEDS_OWNER_DAYS of a vote that ended without removing them records for its card
 * (design §3.4 rule 1: "Second pause in 30 days. The last vote said No."): how that vote ended and when, or null for any
 * other pause. A vote only the Yes floor stopped did not say No (design §5 point 1), so it has its own `after`, which an
 * app from before shows no line for (the stored description still says it). Read in pauseMember, after pauseChainRefusal
 * let it through: an owner's, with a new reason.
 */
export function secondPauseOf(subjectPubkey: string, now: number): { after: SecondPauseAfter; endedAt: string } | null {
    const window = repauseWindow(subjectPubkey, now);
    if (!window) return null;
    return { after: window.after, endedAt: new Date(window.endedAt).toISOString() };
}

/** The sentence a second pause's record opens with, in the node's English (the apps say it in the member's language). */
function secondPauseSentence(second: { after: SecondPauseAfter }): string {
    if (second.after === 'no') return tr('Second pause in 30 days. The last vote said No.');
    if (second.after === 'too_few_yes') return tr('Second pause in 30 days. The last vote had fewer than 3 Yes votes.');
    if (second.after === 'too_few') return tr('Second pause in 30 days. Too few members voted on the last one.');
    return tr('Second pause in 30 days. The last vote was stopped before it closed.');
}

/**
 * The owners are told of every pause (design §3.4 rule 4), on the channel that carries an admin's removals: one sec.members
 * line a day counting them, in the words of who acted ("by an admin", "by an owner", "by the server itself"), never whom,
 * nor why (services/security-signal.ts), under the actor's own bound as a removal is. A pause that held a role aside is
 * told by its role line alone ("A moderator lost that role, suspended by an admin": dropNodeRoleRow, sec.role, pushed),
 * so one pause is one line in the admin's hour. Called inside the pause's transaction: the alert book tells it once that is
 * over, and only if the record is there (a rolled-back pause paused nobody).
 */
function notePauseForOwners(decisionId: string, actor: string | null, heldRole: boolean, branchOf = 0): void {
    if (heldRole) return;
    // 'owner:password' counts as an owner here (isOwnerLevelActor): only owners ever held that password, and no sign-in
    // makes the actor since it went (Marty, 11 Nov 2026: key sign-in only). A key session, an owner's automation token and a
    // break-glass code each carry the owner's key (admin-auth.ts), and resolveAdminActor refuses one with no live role.
    const actorRole = !actor ? 'server' : isOwnerLevelActor(actor) ? 'owner' : 'admin';
    const how = { server: 'by the server itself', owner: 'by an owner', admin: 'by an admin' }[actorRole];
    noteSecurityEvent({
        key: 'sec.members', detail: '',
        // A branch's pause (pauseBranch) is one line of its own: one act, however many accounts it paused.
        perDay: branchOf > 1 ? OWNER_ALERT_WORDS.branchesPaused(how) : OWNER_ALERT_WORDS.membersPaused(how), actor: actor || 'SYSTEM', actorRole,
        stillTrue: () => !!db.prepare('SELECT 1 FROM decisions WHERE id = ?').get(decisionId),
    });
}

/**
 * Everyone who may vote on this removal now, as checkVoterEligibility judges each: an account active, or paused and held
 * by nothing but its own pause's vote (pausedOnlyByOpenVoteSql); not an enterprise, not a visitor's row (a freeze moves no
 * vote); joined before the vote opened; never its subject. Not only those active in the last 30 days, whom its turnout is measured
 * against: anyone who may vote is told.
 */
function removalVoters(decision: Decision): string[] {
    // A vote a jury decides is its jurors' to cast: they, not everyone, are told it opened (DESIGN-removal-jury-fable.md §7).
    if (juryOf(decision)) return juryRollOf(decision.id).filter(r => r.status === 'on').map(r => r.key);
    const rows = db.prepare(`
        SELECT m.public_key FROM members m
        WHERE (m.status = 'active' OR ${pausedOnlyByOpenVoteSql('m')})
          AND m.public_key NOT IN (SELECT value FROM json_each(@subjects))
          AND ${PEOPLE_M}
          AND m.is_visitor = 0
          AND m.public_key != 'COMMONS_POOL'
          AND m.joined_at IS NOT NULL AND julianday(m.joined_at) < julianday(@opensAt)
    `).all({ subjects: JSON.stringify(removalSubjects(decision)), opensAt: new Date(parseDbTime(decision.opensAt)).toISOString() }) as Array<{ public_key: string }>;
    return rows.map(r => r.public_key);
}

/** What sends a removal vote's pushes (state-engine dispatchPushNotification); a suite passes a spy. */
export type RemovalVotePush = (
    targets: string[], actor: string, title: string, body: string, data: Record<string, any>,
    category: 'chat' | 'recovery', kind: 'decision.removal' | 'account.removal-vote' | 'account.reply-taken-down' | JuryPushKind,
    /** Never set here: a removal vote's pushes are real. */
    rehearsal?: boolean,
    /** A kept notice's push names its kept copy (keptNoticeDetails), so the bell's row and the alert clear together. */
    options?: KeptNoticePushOptions,
) => unknown;

/**
 * The pushes a removal jury's members get (slice J2b; @beanpool/core PUSH_NOTICE_KINDS holds their words): seated, seated
 * with less than two days left, the answer reminder, the last day's, and the member answering the case. Sent by pushJury.
 */
const JURY_PUSH_KINDS = [
    'decision.jury',
    'decision.jury-late',
    'decision.jury-reminder',
    'decision.jury-last-day',
    'decision.jury-reply',
] as const satisfies readonly PushNoticeKind[];
export type JuryPushKind = typeof JURY_PUSH_KINDS[number];

/** What the member a vote on removing them is about is told at once (noticeRemovalVoteOpened): no case, no name. */
export const REMOVAL_VOTE_NOTICE_TITLE = 'A vote about your account';
export function removalVoteNoticeBody(closesAt: string): string {
    return `An admin paused your account here, and the community is voting until ${closesAt.slice(0, 10)} on whether you stay. `
        + 'Open Commons, then Decide, to read why and to reply.';
}

/**
 * A vote on removing a member opened (a pause's own vote): one push to everyone who may vote on it (removalVoters), and
 * the member it is about is told at once (Amendment A: "removal votes push a notification to everyone who may vote, and
 * to the member"; point 2). Each lock screen shows its push kind's fixed words, naming nobody: not the member, the admin,
 * the case nor the community, since a push leaves the trust boundary of the device and anyone reads a lock screen. Its
 * details say only where it opens: Commons, Decide, where the case, who brought it and the member's reply sit side by
 * side. The voters' push keeps to each one's own notify_chat switch, as a vote opening in a group does. The member's is
 * an alert about their account, which always comes through ('recovery', as a re-key's), and is also kept for them and
 * sent live, as a moderation notice is (engine/moderation-notices.ts tell): the web app, which has no push, shows it when
 * it next opens. The admin who paused is not told (the dispatcher drops the actor). On a vote a jury decides, its voters are
 * the seated jurors (removalVoters), and theirs is the jury's own push (slice J2b, pushJurySeated): they were drawn, and
 * answer within three days. Call once the pause's transaction has committed; a notice that fails never undoes the vote.
 */
export function noticeRemovalVoteOpened(decision: Decision, push: RemovalVotePush = dispatchPushNotification): void {
    if (!isPauseVote(decision)) return;
    const subjects = removalSubjects(decision);
    if (!subjects.length) return;
    const actor = typeof decision.params?.pausedBy === 'string' ? decision.params.pausedBy : SYSTEM_AUTHOR;
    // A vote a jury decides: its jurors are told they were drawn, and asked to answer (slice J2b, pushJurySeated).
    if (juryOf(decision)) {
        pushJurySeated(decision, removalVoters(decision), push, parseDbTime(decision.opensAt));
    } else {
        try {
            push(removalVoters(decision), actor, 'A vote on removing a member opened', 'Open Commons, then Decide, to read the case and vote.',
                { screen: 'decide' }, 'chat', 'decision.removal');
        } catch (err) {
            console.warn('[Decisions] the removal vote push to its voters failed:', err);
        }
    }
    const body = removalVoteNoticeBody(decision.closesAt);
    // Each account it names is told, a branch's every one (removalSubjects).
    const kept: { to: string; id: string | null }[] = [];
    for (const member of subjects) {
        try {
            const noticeId = keepNotice(member, REMOVAL_VOTE_NOTICE_TITLE, body, { kind: 'removal_vote', screen: 'decide' });
            kept.push({ to: member, id: noticeId });
            broadcast({ type: 'system_announcement', title: REMOVAL_VOTE_NOTICE_TITLE, body, severity: 'info', kind: 'removal_vote', ...(noticeId ? { noticeId } : {}) },
                [member]);
        } catch (err) {
            console.warn('[Decisions] the removal vote notice to its member failed:', err);
        }
    }
    try {
        push(subjects, SYSTEM_AUTHOR, REMOVAL_VOTE_NOTICE_TITLE, body, { screen: 'decide' }, 'recovery', 'account.removal-vote', false, keptNoticeDetails(kept));
    } catch (err) {
        console.warn('[Decisions] the removal vote push to its member failed:', err);
    }
}

/** What the member is told when an admin takes down their reply (noticeReplyTakenDown): no reason, no name. */
export const REPLY_TAKEN_DOWN_NOTICE_TITLE = 'Your reply on a vote was taken down';
export const REPLY_TAKEN_DOWN_NOTICE_BODY = 'An admin took down your reply to the case on the vote about your account. '
    + 'Open Commons, then Decide, to read their reason.';

/**
 * An admin took down the member's reply (adminHideReply): the member is told as they were told the vote opened
 * (noticeRemovalVoteOpened), a notice kept and sent live, and a push of its own kind that always comes through
 * ('recovery'). Neither says the reason or who: the card does, beside the case. Nobody else is told; the vote's card
 * changes for them (announceDecisionUpdated). A member the vote removed can hold no notice here (keepNotice). Call once
 * the takedown is written; a notice that fails never undoes it.
 */
function noticeReplyTakenDown(member: string, push: RemovalVotePush): void {
    let noticeId: string | null = null;
    try {
        noticeId = keepNotice(member, REPLY_TAKEN_DOWN_NOTICE_TITLE, REPLY_TAKEN_DOWN_NOTICE_BODY, { kind: 'reply_taken_down', screen: 'decide' });
        broadcast({
            type: 'system_announcement', title: REPLY_TAKEN_DOWN_NOTICE_TITLE, body: REPLY_TAKEN_DOWN_NOTICE_BODY, severity: 'info', kind: 'reply_taken_down',
            ...(noticeId ? { noticeId } : {}),
        }, [member]);
    } catch (err) {
        console.warn('[Decisions] the notice of a reply taken down failed:', err);
    }
    try {
        push([member], SYSTEM_AUTHOR, REPLY_TAKEN_DOWN_NOTICE_TITLE, REPLY_TAKEN_DOWN_NOTICE_BODY, { screen: 'decide' }, 'recovery', 'account.reply-taken-down',
            false, keptNoticeDetails([{ to: member, id: noticeId }]));
    } catch (err) {
        console.warn('[Decisions] the push of a reply taken down failed:', err);
    }
}

// ── Too few to vote (removal by vote S6: design §5 point 3, Q7) ─────────────────────────────────

export const OWNER_DECISION_ONLY_OWNER = 'Only an owner can decide a vote too few members could vote on';
export const OWNER_DECISION_NOT_PAUSE_VOTE = 'Only a vote on removing a member, opened when an admin paused them, is decided this way';
export const OWNER_DECISION_CLOSED = 'This vote has closed, so it ends as it stands';
export const OWNER_DECISION_ALREADY = 'An owner has already decided this vote';
export const OWNER_DECISION_ENOUGH_VOTERS = 'Enough members can vote on this, so the community decides it, not an owner';
export const OWNER_DECISION_CASE_HIDDEN = "An admin hid this vote's case as false, so an owner can't decide it: no member could read why. Halt the vote to lift the pause now.";
export const OWNER_DECISION_REASON_MIN_CHARS = 10;
export const OWNER_DECISION_REASON_MAX_CHARS = 1000;

/** What the record of a removal an owner decided says, and the card's closing line (design §5 point 3, word for word). */
export const DECIDED_BY_OWNER = 'Decided by the owner: too few members to vote';

/** What is wrong with an owner's public reason for deciding a vote too few could vote on, or null (as a pause's is asked). */
export function ownerDecisionReasonProblem(reason: unknown): string | null {
    const clean = typeof reason === 'string' ? replaceLoneSurrogates(reason).trim() : '';
    if (clean.length < OWNER_DECISION_REASON_MIN_CHARS) return 'A reason members can read (at least 10 characters) is required to decide this vote';
    if (clean.length > OWNER_DECISION_REASON_MAX_CHARS) return 'Reason is too long (1000 characters at most)';
    return null;
}

/**
 * Why `actor` may not decide this vote as its owner now (ownerDecideTooFew), or null: its HTTP status and the words an
 * owner reads. Writes nothing. The route asks it, the reason included, before the fresh proof, so a code is spent only on a
 * decision that would then be made. A vote past its closing time is closed, as it is to a voter and to the member's reply,
 * though its status waits for the tick. A case an admin hid as false takes the owner's reason with it (withCaseHidden), so a
 * decision made then would remove a member with no reason any member can read: the owner's path is "with a public reason"
 * (design §5 point 3).
 */
export function ownerDecisionRefusal(decisionId: string, actor: string | null | undefined, reason: unknown): { status: number; error: string } | null {
    if (!decisionsOn()) return { status: 404, error: featureOffMessage('decisions') };
    const decision = communityRemovalVote(decisionId);
    if (!decision) return { status: 404, error: word('Decision not found') };
    if (!isPauseVote(decision)) return { status: 400, error: OWNER_DECISION_NOT_PAUSE_VOTE };
    if (!actor || !isOwnerLevelActor(actor)) return { status: 403, error: OWNER_DECISION_ONLY_OWNER };
    if (decision.status !== 'open' || parseDbTime(decision.closesAt) <= Date.now()) return { status: 409, error: OWNER_DECISION_CLOSED };
    if (decision.ownerDecidedAt) return { status: 409, error: OWNER_DECISION_ALREADY };
    if (decision.caseHiddenAt) return { status: 409, error: OWNER_DECISION_CASE_HIDDEN };
    // No vote removes an owner or admin (§3.8), so no owner's decision does: the pause ends with its vote, whatever it says.
    if (decision.subject && heldPrivilegedRole(decision.subject)) return { status: 403, error: NODE_OPERATOR_VOTE_REFUSAL };
    const reasonProblem = ownerDecisionReasonProblem(reason);
    if (reasonProblem) return { status: 400, error: reasonProblem };
    if (!tallyDecision(decision.id).tooFewToVote) return { status: 409, error: OWNER_DECISION_ENOUGH_VOTERS };
    return null;
}

/**
 * An owner decides a pause's own vote that too few members can vote on (removal by vote S6, design §5 point 3; Q7, Marty
 * 23 Oct "Accept all"): fewer than QUORUM_FLOOR others could vote, so its quorum can't be met and, left alone, it would
 * lift the pause whatever they think. A community of three is its owner. Only an owner (an owner's key, or the server's
 * password; never an admin), with the fresh proof the route asks (routes/admin.ts), with a public reason members read on
 * the card beside the case, and only while the vote is open, too few and its case not hidden: it records the decision, and
 * the tick carries it out when the vote closes, if it is still too few then (tickDecisions: the removal's grace window
 * opens, its record saying DECIDED_BY_OWNER). So the vote still runs its 7 days, a pause still never outlives its vote, the
 * member reads the owner's reason and can answer it before the vote closes, and if enough members vote by then, they
 * decide, not the owner.
 * Any admin can still halt the removal in its grace window, with a public reason. The member is told at once, as when the
 * vote opened; the owners are told on their alert channel, who acted and never whom (as every pause is, notePauseForOwners).
 */
export function ownerDecideTooFew(decisionId: string, actor: string, reason: unknown, push: RemovalVotePush = dispatchPushNotification): FairVoteResult {
    assertPlainTablesWritable();
    const refusal = ownerDecisionRefusal(decisionId, actor, reason);
    if (refusal) return { success: false, ...refusal };
    const clean = replaceLoneSurrogates(String(reason)).trim();
    const now = new Date().toISOString();
    const written = db.prepare(`
        UPDATE decisions SET owner_decided_at = ?, owner_decided_by = ?, owner_decided_reason = ?, updated_at = ?
        WHERE id = ? AND status = 'open' AND owner_decided_at IS NULL
    `).run(now, actor, clean, now, decisionId).changes > 0;
    if (!written) return { success: false, status: 409, error: OWNER_DECISION_ALREADY };
    // Only an owner decides (ownerDecisionRefusal), so the line says so; 'owner:password' too, which no sign-in makes now
    // (notePauseForOwners).
    noteSecurityEvent({
        key: 'sec.members', detail: '', perDay: OWNER_ALERT_WORDS.removalsDecidedByOwner('by an owner'),
        actor, actorRole: 'owner',
    });
    console.log(`[Decisions] ${decisionId}: too few members could vote on this removal, so an owner decided it (carried out when the vote `
        + 'closes if it is still too few)');
    announceDecisionUpdated(decisionId);
    noticeOwnerDecided(getDecision(decisionId)!, push);
    return { success: true };
}

/** What the member is told when an owner decides the vote about them (noticeOwnerDecided): no reason, no name. */
export const OWNER_DECIDED_NOTICE_BODY = 'Too few members can vote on whether you stay here, so an owner decided. Unless more of them vote, '
    + 'you are removed 7 days after the vote closes. Open Commons, then Decide, to read their reason and to reply.';

/**
 * An owner decided the vote about this member (ownerDecideTooFew): they are told as they were told the vote opened
 * (noticeRemovalVoteOpened), a notice kept and sent live, and a push of that same kind, which always comes through. Neither
 * says the reason or who: the card does, beside the case. Call once the decision is written; a notice that fails never
 * undoes it.
 */
function noticeOwnerDecided(decision: Decision, push: RemovalVotePush): void {
    // Each account the vote names: a branch's every one (removalSubjects).
    const members = removalSubjects(decision);
    if (!members.length) return;
    const kept: { to: string; id: string | null }[] = [];
    for (const member of members) {
        try {
            const noticeId = keepNotice(member, REMOVAL_VOTE_NOTICE_TITLE, OWNER_DECIDED_NOTICE_BODY, { kind: 'removal_vote', screen: 'decide' });
            kept.push({ to: member, id: noticeId });
            broadcast({
                type: 'system_announcement', title: REMOVAL_VOTE_NOTICE_TITLE, body: OWNER_DECIDED_NOTICE_BODY, severity: 'info', kind: 'removal_vote',
                ...(noticeId ? { noticeId } : {}),
            }, [member]);
        } catch (err) {
            console.warn('[Decisions] the notice of an owner deciding a removal vote failed:', err);
        }
    }
    try {
        push(members, SYSTEM_AUTHOR, REMOVAL_VOTE_NOTICE_TITLE, OWNER_DECIDED_NOTICE_BODY, { screen: 'decide' }, 'recovery', 'account.removal-vote',
            false, keptNoticeDetails(kept));
    } catch (err) {
        console.warn('[Decisions] the push of an owner deciding a removal vote failed:', err);
    }
}

/**
 * Whether an owner's decision on this pause's vote (ownerDecideTooFew) is carried out as it closes with `tally`: the vote
 * did not pass by itself and is still too few to vote, and whoever decided is still an owner (a key whose owner role was
 * taken away since decides nothing: being removed can't be undone, so this fails towards the pause lifting).
 */
function ownerDecisionStands(decision: Decision, tally: DecisionTally): boolean {
    if (!isPauseVote(decision) || !decision.ownerDecidedAt || tally.passed || !tally.tooFewToVote) return false;
    return isOwnerLevelActor(decision.ownerDecidedBy);
}

// ── A removal jury's seats (slice J2b) ──────────────────────────────────

const HOUR_MS = 60 * 60 * 1000;

/** What a seated juror answers (answerJurySeat). */
export type JuryAnswer = 'serve' | 'step_aside';
export const JURY_ANSWER_UNKNOWN = word('Answer serve or step_aside.');
export const JURY_STEP_ASIDE_AFTER_VOTE = word("You have voted, so you serve on this jury. You can change your vote until it closes.");

/**
 * A seated juror answers their seat (DESIGN-removal-jury-j2-calls-fable.md call 2 point 3, slice J2b): `serve`, and then
 * vote (a vote answers too), or `step_aside`, before voting, with no reason asked ("Step aside if you know them too well to
 * judge, or can't give it the time. Nobody is told why"). Stepping aside is put to every juror as an ordinary answer, so a
 * name among those who didn't serve is as likely someone busy as someone with a link. The seat then goes on down the draw
 * at once (topUpJury) and the member seated is told. A juror who stepped aside is listed after close as one passed over is,
 * and reads as one (juryForReader: null). Asked of a vote a jury decides, while it is open, by the juror themself: the
 * account checks first and the seat last (checkJurorEligibility), so a member passed over is refused in exactly the words a
 * member not drawn is.
 */
export function answerJurySeat(decisionId: string, actor: string, answer: unknown, push: RemovalVotePush = dispatchPushNotification): FairVoteResult {
    assertPlainTablesWritable();
    if (!decisionsOn()) return { success: false, status: 404, error: featureOffMessage('decisions'), code: FEATURE_OFF };
    const decision = getDecision(decisionId);
    if (!decision || decision.scopeKind !== 'community' || !juryOf(decision)) return { success: false, status: 404, error: word('Decision not found') };
    if (answer !== 'serve' && answer !== 'step_aside') return { success: false, status: 400, error: JURY_ANSWER_UNKNOWN };
    if (decision.status !== 'open' || parseDbTime(decision.closesAt) <= Date.now()) {
        return { success: false, status: 409, error: word('Voting window has closed') };
    }
    const elig = checkJurorEligibility(actor, decision);
    if (!elig.ok) return { success: false, status: 403, error: elig.error ?? JURY_ONLY_VOTE_ERROR };
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    if (answer === 'serve') {
        noteJurorServes(decision.id, actor, nowIso);
        return { success: true };
    }
    if (db.prepare('SELECT 1 FROM decision_votes WHERE decision_id = ? AND voter_pubkey = ?').get(decision.id, actor)) {
        return { success: false, status: 409, error: JURY_STEP_ASIDE_AFTER_VOTE };
    }
    const seated = db.transaction((): string[] => (unseatJuror(decision.id, actor, 'stood_aside', nowIso) ? topUpJury(decision, nowMs) : []))();
    pushJurySeated(decision, seated, push, nowMs);
    return { success: true };
}

/**
 * Seat the next members of the draw until the jury is whole again (slice J2b): the walk goes on from where the roll ends,
 * in draw order, as it went at the draw, so the roll stays the head of the draw and Check the draw still checks out over
 * it. A member it reaches is passed over (`stood_aside`) when they have a conflict with an account the vote is on, as of
 * now (juryConflictsOf over removalSubjects: the member, or every account on a branch's list), or are the admin who
 * paused, or, on a branch's vote, anyone else still in its root's invite subtree, as at the draw (chooseRemovalDecider,
 * J2c); or when they can't take a seat now (mayTakeJurySeat). One is seated under the key they hold now (juryCurrentKey),
 * which juryDrawnAs maps back to the pool. Stops when `size` are seated or the draw runs out: then fewer serve, and fewer
 * votes than `mustVote` miss the quorum, which lifts the pause. Inside the caller's transaction. Returns who was seated.
 */
function topUpJury(decision: Decision, nowMs: number): string[] {
    const jury = juryOf(decision);
    const pool = jury ? juryPoolOf(decision.id) : null;
    if (!jury || !pool) return [];
    const roll = juryRollOf(decision.id);
    let open = jury.size - roll.filter(r => r.status === 'on').length;
    if (open <= 0) return [];
    const nowIso = new Date(nowMs).toISOString();
    const onRoll = new Set(roll.map(r => r.key));
    const reached = new Set(juryDrawnAs([...onRoll], new Set(pool)).values());
    const subjects = removalSubjects(decision);
    let conflicts: Set<string> | null = null;
    const seated: string[] = [];
    for (const drawn of juryOrder(pool, jury.subject ?? decision.subject ?? '', jury.snapshotDate).order) {
        if (open <= 0) break;
        if (reached.has(drawn)) continue;
        const key = juryCurrentKey(drawn);
        if (onRoll.has(key)) continue;
        if (!conflicts) {
            conflicts = juryConflictsOf(subjects, nowMs);
            // A branch's (J2c): the root's whole subtree, whose accounts the card doesn't name (a role holder, one already
            // paused) in the pool, as the draw passes them over. The root's key now: a re-key moves params.root (key-move.ts).
            const root = isBranchVote(decision) ? decision.params?.root?.pubkey : null;
            if (typeof root === 'string' && root) for (const k of inviteBranchOf(root)) conflicts.add(k);
            if (typeof decision.params?.pausedBy === 'string') conflicts.add(decision.params.pausedBy);
        }
        const takes = !subjects.includes(key) && !conflicts.has(key) && mayTakeJurySeat(key);
        addToJuryRoll(decision.id, key, takes ? 'on' : 'stood_aside', nowIso);
        onRoll.add(key);
        reached.add(drawn);
        if (takes) { seated.push(key); open--; }
    }
    return seated;
}

/**
 * Whether this account can take a seat on a removal jury now (topUpJury): a member here whose account could vote on it
 * (checkJurorEligibility's account test: active, or paused and held by nothing but its own open vote; not an enterprise or
 * a visitor's row), or one an admin's re-key code holds while they move to a new phone, who votes once they have. The
 * pool already asked 30 days of every member in it.
 */
function mayTakeJurySeat(key: string): boolean {
    const m = db.prepare('SELECT status, is_treasury, is_visitor FROM members WHERE public_key = ?').get(key) as
        { status: string | null; is_treasury: number | null; is_visitor: number | null } | undefined;
    if (!m || m.is_treasury || m.is_visitor) return false;
    if (m.status === 'active') return true;
    if (m.status === 'suspended') return suspendedOnlyByRekeyCode(key);
    return m.status === 'disabled' && pausedOnlyByOpenVote(key);
}

/**
 * Whether a seated juror still serves (settleOpenJuries): their account is here and could vote on the jury, as when they
 * were seated (mayTakeJurySeat), and nobody paused them since. A juror paused after the walk seated them leaves (design
 * §4: "A juror who leaves, is paused or removed is `left`"); one already paused when it seated them stays, since the pool
 * keeps a paused member and the walk may seat one. Gone from this community, removed, suspended, or in a removal's grace
 * window, they leave too.
 */
function jurorServesStill(key: string, seatedAt: string): boolean {
    if (!mayTakeJurySeat(key)) return false;
    return !db.prepare(`
        SELECT 1 FROM decisions pv
         WHERE ${namesMemberSql('pv', '@k')} AND pv.status = 'open' AND pv.effect = 'remove_member'
           AND julianday(pv.opens_at) > julianday(@seatedAt)
    `).get({ k: key, seatedAt });
}

/**
 * The tick's step for removal juries (DESIGN-removal-jury-fable.md §4; DESIGN-removal-jury-j2-calls-fable.md call 2 point
 * 3 and §5.2–§5.4, slice J2b), for each vote a jury decides that is still open:
 *  1. A seated juror who no longer serves (jurorServesStill) is `left`, and their vote stops counting: the tally counts
 *     seated jurors' votes only (tallyJury), as an enterprise's roll drops a keeper's.
 *  2. One with no answer JURY_ANSWER_HOURS after being seated (no Serve, no vote) is `silent`. One who answered Serve
 *     keeps the seat until the vote closes.
 *  3. The jury is made whole from the draw (topUpJury), and each member seated is told (pushJurySeated): with less than
 *     JURY_LATE_SEAT_HOURS of the vote left, that it closes soon. Nothing extends the vote's 7 days.
 *  4. Reminders, each once a seat (reminded_at): a juror with no answer JURY_REMINDER_HOURS after being seated; and every
 *     juror seated before the vote's last day who hasn't voted, once it has been open JURY_LAST_DAY_AFTER_DAYS. At most one
 *     push a tick, the last day's first.
 * Each vote's changes are one transaction, its pushes after it; a push that fails changes nothing. A seat ends once (only a
 * seat still `on` changes) and a seat taken is filled once (only up to `size`), however often the tick runs.
 *
 * With formal Decisions off, nobody can see the vote or answer it (castDecisionVote, answerJurySeat: `feature_off`), so
 * none of that happens: no seat ends, none is filled, nobody is reminded or pushed. The tick notes the time instead
 * (noteJuryHold), and a seat's hours, 48 to the reminder and 72 to silence, leave it out once they are back on
 * (juryHeldMs): each juror has the 72 hours of seat the design gives, counted from where they stood. The vote's own days
 * don't stop (nothing extends them): its last day and its close come when they would.
 */
export function settleOpenJuries(nowMs: number, push: RemovalVotePush = dispatchPushNotification): void {
    const nowIso = new Date(nowMs).toISOString();
    const open = db.prepare(`
        SELECT * FROM decisions
         WHERE status = 'open' AND effect = 'remove_member' AND COALESCE(scope_kind, 'community') = 'community' AND closes_at > ?
           AND json_valid(params) AND json_extract(params, '$.decider') = 'jury'
    `).all(nowIso) as any[];
    const on = decisionsOn();
    noteJuryHold(on, nowMs, open.length ? Math.min(...open.map(r => parseDbTime(r.opens_at))) : null);
    if (!on) return;
    const holds = juryHolds();
    /** How long a seat has waited, Decisions on: the time since it was taken, less the holds since. */
    const waited = (seatedAt: string) => {
        const at = parseDbTime(seatedAt);
        return nowMs - at - juryHeldMs(at, nowMs, holds);
    };
    for (const r of open) {
        const decision = rowToDecision(r);
        if (!juryOf(decision)) continue;
        try {
            const reminders = new Map<JuryPushKind, string[]>();
            const seated = db.transaction((): string[] => {
                for (const seat of jurySeatsOf(decision.id)) {
                    if (!jurorServesStill(seat.key, seat.seatedAt)) unseatJuror(decision.id, seat.key, 'left', nowIso);
                    else if (!seat.answeredAt && !seat.voted && waited(seat.seatedAt) >= JURY_ANSWER_HOURS * HOUR_MS) {
                        unseatJuror(decision.id, seat.key, 'silent', nowIso);
                    }
                }
                const filled = topUpJury(decision, nowMs);
                const lastDay = parseDbTime(decision.opensAt) + JURY_LAST_DAY_AFTER_DAYS * DAY_MS;
                for (const seat of jurySeatsOf(decision.id)) {
                    if (seat.voted) continue;
                    const seatedAt = parseDbTime(seat.seatedAt);
                    const reminded = seat.remindedAt ? parseDbTime(seat.remindedAt) : null;
                    const kind: JuryPushKind | null =
                        nowMs >= lastDay && seatedAt < lastDay && (reminded === null || reminded < lastDay) ? 'decision.jury-last-day'
                        : !seat.answeredAt && reminded === null && waited(seat.seatedAt) >= JURY_REMINDER_HOURS * HOUR_MS ? 'decision.jury-reminder'
                        : null;
                    if (!kind) continue;
                    noteJurorReminded(decision.id, seat.key, nowIso);
                    reminders.set(kind, [...(reminders.get(kind) ?? []), seat.key]);
                }
                return filled;
            })();
            pushJurySeated(decision, seated, push, nowMs);
            for (const [kind, keys] of reminders) pushJury(push, keys, kind);
        } catch (err) {
            console.warn(`[Decisions] A removal jury's seats could not be settled (${decision.id}):`, err);
        }
    }
}

/**
 * The member a jury decides about answered the case (design §7, slice J2b): every seated juror is told, once a vote, at the
 * first answer; the push names nobody. A rewrite of it tells nobody again: the card shows it.
 */
function noticeJuryOfReply(decision: Decision, push: RemovalVotePush): void {
    pushJury(push, juryRollOf(decision.id).filter(r => r.status === 'on').map(r => r.key), 'decision.jury-reply');
}

/** Members just seated on a jury are told (slice J2b): with less than JURY_LATE_SEAT_HOURS of the vote left, so. */
function pushJurySeated(decision: Decision, keys: string[], push: RemovalVotePush, nowMs: number): void {
    const late = parseDbTime(decision.closesAt) - nowMs < JURY_LATE_SEAT_HOURS * HOUR_MS;
    pushJury(push, keys, late ? 'decision.jury-late' : 'decision.jury');
}

/**
 * One push of a jury's kind to these members. Its words are the kind's (@beanpool/core PUSH_NOTICE_KINDS), on each lock
 * screen in its phone's language; its details, kept for each one, say only where it opens: Commons, Decide. Each keeps to
 * the member's own notify_chat switch, as the push of any vote opening does. Never throws. Nothing with formal Decisions
 * off: a push would ask a juror to answer a vote they can't see.
 */
function pushJury(push: RemovalVotePush, targets: string[], kind: JuryPushKind): void {
    if (targets.length === 0 || !decisionsOn()) return;
    try {
        push(targets, SYSTEM_AUTHOR, PUSH_NOTICE_TITLE, PUSH_NOTICE_KINDS[kind].body, { screen: 'decide' }, 'chat', kind);
    } catch (err) {
        console.warn(`[Decisions] A removal jury's push (${kind}) failed:`, err);
    }
}

// ── Tick Engine ─────────────────────────────────────────────────────────

/** How the record of a removal only the Yes floor stopped opens (notPassedWhy); no other failed vote's does (secondPauseOf). */
const YES_FLOOR_RECORD = 'Fewer than ';

/**
 * Why a vote that met its quorum did not pass, for its record: its share short of the threshold, a tie, or, on a removal
 * whose share would pass, fewer Yes votes than REMOVAL_MIN_YES (design §5 point 1).
 */
function notPassedWhy(tally: DecisionTally): string {
    const shareWouldPass = tally.totalWeight > 0 && tally.supportRatio >= tally.thresholdRequired && tally.yesWeight > tally.noWeight;
    if (shareWouldPass && tally.minYes) return `${YES_FLOOR_RECORD}${tally.minYes} Yes votes (${tally.yesWeight})`;
    return `Threshold not met (${(tally.supportRatio * 100).toFixed(1)}% < ${(tally.thresholdRequired * 100).toFixed(1)}%)`;
}

/**
 * Tick-driven close, queue evaluation, and grace expiration.
 * No admin opens or closes rounds (§3.4, §3.7).
 */
export function tickDecisions(asOfTime?: number): {
    evaluated: number;
    executed: number;
    graceExpired: number;
    queuedEvaluated: number;
} {
    assertPlainTablesWritable();
    const nowIso = asOfTime ? new Date(asOfTime).toISOString() : new Date().toISOString();
    let evaluated = 0;
    let executed = 0;
    let graceExpired = 0;
    let queuedEvaluated = 0;

    // 0. A keepers' vote closes early the moment its result can no longer change, and is void once its enterprise winds up.
    settleOpenScopedDecisions(nowIso);
    // 0b. A removal jury's seats (slice J2b): jurors gone or silent replaced from the draw, and reminders. With formal
    // Decisions off, none of it, and the time off is left out of every seat's hours.
    settleOpenJuries(Date.parse(nowIso));

    // 1. Close open decisions whose window expired, or retry stranded passed decisions
    const openExpired = db.prepare(
        "SELECT * FROM decisions WHERE status IN ('open', 'passed') AND closes_at <= ? ORDER BY closes_at ASC"
    ).all(nowIso) as any[];

    for (const r of openExpired) {
        evaluated++;
        try {
            const now = nowIso;

            if (r.status === 'passed') {
                const res = executeDecision(r.id);
                if (res.success && res.status === 'executed') {
                    executed++;
                }
                continue;
            }

            // Formal Decisions off: an emergency suspension ends with its 7 days, whatever votes it held before the
            // switch went off (executeDecision lifts it). So does one made while they were off, never tallied even if
            // the switch is back on (madeWithoutVote), and a pause's own vote (isPauseVote). Anything else that closes is
            // not carried out: it passes to executeDecision below, which blocks it.
            const pauseVote = isPauseVote(rowToDecision(r));
            if ((r.effect === 'keep_suspension' && (!decisionsOn() || madeWithoutVote(rowToDecision(r)))) || (pauseVote && !decisionsOn())) {
                executeDecision(r.id);
                continue;
            }

            const tally = tallyDecision(r.id, asOfTime);

            // Too few could vote, and an owner decided (removal by vote S6, design §5 point 3): carried out as the vote
            // closes, as a Yes would be, the removal's grace window saying who decided. Not if enough members could vote by
            // now, nor if whoever decided is no owner any more: then it ends below as any vote that didn't pass.
            if (pauseVote && ownerDecisionStands(rowToDecision(r), tally)) {
                db.prepare("UPDATE decisions SET status = 'passed', updated_at = ? WHERE id = ?").run(now, r.id);
                const res = executeDecision(r.id);
                if (res.success && res.status === 'executed') executed++;
                continue;
            }

            // A pause never outlives its vote (design §3.2): No, a tie, a missed quorum or no votes at all lift it now.
            if ((r.effect === 'keep_suspension' || pauseVote) && !tally.passed) {
                const why = !tally.quorumMet ? `Quorum not met (${tally.totalVoters}/${tally.quorumRequired})` : notPassedWhy(tally);
                closeUnkeptSuspension(getDecision(r.id)!, tally.quorumMet ? 'failed' : 'unresolved', why, now,
                    { actor: COMMUNITY_DECISION_ACTOR, how: 'the suspension not kept' });
                continue;
            }

            if (!tally.quorumMet) {
                db.prepare(`
                    UPDATE decisions SET
                        status = 'unresolved',
                        execution_reason = ?,
                        updated_at = ?
                    WHERE id = ?
                `).run(`Quorum not met (${tally.totalVoters}/${tally.quorumRequired})`, now, r.id);
                announceDecisionUpdated(r.id);
                continue;
            }

            if (!tally.passed) {
                db.prepare(`
                    UPDATE decisions SET
                        status = 'failed',
                        execution_reason = ?,
                        updated_at = ?
                    WHERE id = ?
                `).run(notPassedWhy(tally), now, r.id);
                announceDecisionUpdated(r.id);
                continue;
            }

            // Passed! Mark passed and execute
            db.prepare("UPDATE decisions SET status = 'passed', updated_at = ? WHERE id = ?").run(now, r.id);
            const res = executeDecision(r.id);
            if (res.success && res.status === 'executed') {
                executed++;
            }
        } catch (err: any) {
            const now = nowIso;
            console.error(`[Decisions] Failed to evaluate decision ${r.id}:`, err);
            db.prepare(`
                UPDATE decisions SET
                    status = 'execution_blocked',
                    execution_error = ?,
                    updated_at = ?
                WHERE id = ?
            `).run(err?.message || String(err), now, r.id);
            announceDecisionUpdated(r.id);
        }
    }

    // 2. Check pending grace periods that reached expiration (§3.7)
    const graceDue = db.prepare(
        "SELECT * FROM decisions WHERE status = 'execution_pending_grace' AND grace_period_ends_at <= ? ORDER BY grace_period_ends_at ASC"
    ).all(nowIso) as any[];

    // Formal Decisions off: a removal voted before the switch went off is not completed. It stays in its grace window,
    // the member suspended, until a moderator halts it (which gives the member back) or removes the member.
    for (const r of decisionsOn() ? graceDue : []) {
        graceExpired++;
        const now = nowIso;
        const asDecision = rowToDecision(r);
        if (isBranchVote(asDecision)) {
            // The prunes settle balances with the Commons: they wait for an unknown pot, as one removal does below.
            if (potIsUnknown()) { waitForPot(r, now); continue; }
            if (r.execution_reason === WAITING_FOR_POT) {
                const endsAt = new Date(Date.parse(nowIso) + REOPENED_GRACE_HOURS * 3600_000).toISOString();
                db.prepare('UPDATE decisions SET grace_period_ends_at = ?, execution_reason = ?, updated_at = ? WHERE id = ?')
                    .run(endsAt, REOPENED_GRACE, now, r.id);
                announceDecisionUpdated(r.id);
                continue;
            }
            noteCarriedOutAfterWait(r);
            pruneBranchVote(asDecision, now, 'Pruned automatically after 7-day grace window');
            continue;
        }
        if (r.effect === 'remove_member' && r.subject) {
            const member = getMember(r.subject);
            if (!member || member.status === 'pruned') {
                db.prepare(`
                    UPDATE decisions SET
                        status = 'executed',
                        executed_at = ?,
                        execution_reason = 'Member was already pruned',
                        updated_at = ?
                    WHERE id = ?
                `).run(now, now, r.id);
                continue;
            }

            // The prune settles the member's balance with the Commons, so it waits for an unknown pot, still in its grace
            // window with the member suspended, and completes on the first tick after the row is mended. It went to
            // execution_blocked, which nothing retries or halts: the member stayed suspended for good (#1465 review, NB-1).
            if (potIsUnknown()) {
                waitForPot(r, now);
                continue;
            }
            // The pot is a number again, and this removal's grace window ended while it wasn't: the brake gets a fresh
            // window of REOPENED_GRACE_HOURS before the removal is carried out, because the first tick after a mend runs
            // 30 s after boot, which no admin could use (#1465 re-review, NB-2).
            if (r.execution_reason === WAITING_FOR_POT) {
                const endsAt = new Date(Date.parse(nowIso) + REOPENED_GRACE_HOURS * 3600_000).toISOString();
                db.prepare('UPDATE decisions SET grace_period_ends_at = ?, execution_reason = ?, updated_at = ? WHERE id = ?')
                    .run(endsAt, REOPENED_GRACE, now, r.id);
                console.log(`[Decisions] ${r.id} (remove_member): payments work again; the grace window reopens until ${endsAt} so an admin `
                    + 'can still halt it.');
                announceDecisionUpdated(r.id);
                continue;
            }
            try {
                adminPruneUser(r.subject, COMMUNITY_DECISION_ACTOR);
                noteCarriedOutAfterWait(r);
                db.prepare(`
                    UPDATE decisions SET
                        status = 'executed',
                        executed_at = ?,
                        execution_reason = 'Pruned automatically after 7-day grace window',
                        updated_at = ?
                    WHERE id = ?
                `).run(now, now, r.id);
                announceDecisionUpdated(r.id);
            } catch (e: any) {
                db.prepare(`
                    UPDATE decisions SET
                        status = 'execution_blocked',
                        execution_error = ?,
                        updated_at = ?
                    WHERE id = ?
                `).run(e?.message || String(e), now, r.id);
                announceDecisionUpdated(r.id);
            }
        }
    }

    // 3. Check funding queue (§3.7): 1 grant at a time, 90-day expiry
    const queuedGrants = db.prepare(
        "SELECT * FROM decisions WHERE status = 'passed_queued_for_funds' ORDER BY closes_at ASC"
    ).all() as any[];

    if (queuedGrants.length > 0) {
        const top = queuedGrants[0];
        queuedEvaluated++;
        const now = asOfTime ? new Date(asOfTime) : new Date();
        const closesAtDate = new Date(top.closes_at);
        const ageDays = (now.getTime() - closesAtDate.getTime()) / (1000 * 60 * 60 * 24);

        // What the queued Decision needs from the pot, and why it can't be waited on if it can't.
        let requiredAmount: number;
        let unusable: string | null = null;
        if (top.effect === 'write_off_deficit' && top.subject) {
            const entAccount = ledger.getAccount(top.subject);
            // No deficit left is 0: the write-off completes without moving anything.
            requiredAmount = entAccount && entAccount.balance_c < 0 ? Math.abs(entAccount.balance_c) : 0;
            // The same question preflight asks (isHundredths): a deficit that isn't whole hundredths is a corrupted balance,
            // handed to preflight to block now rather than held in the one slot waiting for funds.
            if (!isHundredths(requiredAmount)) unusable = `deficit ${requiredAmount}`;
        } else {
            let parsed: any = {};
            try {
                parsed = JSON.parse(top.params || '{}');
            } catch (e: any) {
                unusable = `params unreadable: ${e?.message || e}`;
            }
            requiredAmount = Number(parsed?.amount_c);
            if (!unusable && !(isHundredths(parsed?.amount_c) && requiredAmount > 0)) {
                unusable = `amount_c ${String(parsed?.amount_c).slice(0, 40)}`;
            }
        }

        // Funding is tried BEFORE the 90-day expiry (#1465 re-review, NB-5): the days the pot was unknown counted
        // towards the 90, and at the first tick after a mend a grant the mended pot covered was failed with "expired
        // ... without sufficient pool funds", which was false. Only a finite amount above 0 is worth waiting for.
        // Anything else goes straight to executeDecision, whose preflight blocks it and frees the one slot. Left here,
        // it would hold the slot for 90 days while every other underfunded grant was turned away as "Funding queue is full".
        if (unusable) {
            console.warn(`[Decisions] Queued decision ${top.id} can't be funded as stored (${unusable}); handing it to preflight`);
        }
        if (unusable || requiredAmount === 0 || getCommonsBalanceExact() >= requiredAmount) {
            const res = executeDecision(top.id);
            if (res.success && res.status === 'executed') {
                executed++;
            }
        } else if (ageDays > 90 && !potIsUnknown()) {
            // Expired after 90 days. Never while the pot is unknown: then it waited for a broken row, not for funds.
            db.prepare(`
                UPDATE decisions SET
                    status = 'failed',
                    execution_reason = 'Queued grant expired after 90 days without sufficient pool funds',
                    updated_at = ?
                WHERE id = ?
            `).run(nowIso, top.id);
            announceDecisionUpdated(top.id);
        }
    }

    return { evaluated, executed, graceExpired, queuedEvaluated };
}

// ── Scoped Decisions: an enterprise's keepers (DESIGN-group-decisions §2, slice S1) ─────────────────

/** Why a scoped effect is refused as a community Decision. */
export const SCOPED_EFFECT_NOT_COMMUNITY = word("That is decided by an enterprise's keepers, in that enterprise, not by the whole community.");
/** A roll of one holds no vote (§2.2): arithmetic, not a gate. */
export const ROLL_OF_ONE = word('Nobody else keeps this enterprise, so there is nobody to vote.');
export const NOT_ENOUGH_LEFT = 'Not enough people left to decide';
export const WINDING_UP_VOID = 'The enterprise is winding up';
export const SCOPED_ALREADY_VOTED = word("You have already voted on this. A keepers' vote can't be changed.");
export const NOT_ON_ROLL = word("Only the keepers on this vote's roll can vote on it.");
export const SCOPED_NO_ADMIN_HALT = "An enterprise's keepers' vote has no admin halt: an admin may pause the enterprise or unbind a keeper instead.";
export const PROJECT_LEADER_STAYS = word("A project's leader can't be voted out by its collaborators: the project is the leader's goal.");
export const PAY_SELF_REFUSAL = word("You can't propose paying yourself. Another keeper can propose it.");
export const SCOPED_ONE_OPEN = word('You already have an open vote in this enterprise. Wait for it to close first.');
/** A replace_lead or remove_keeper subject off the roll at execution (§2.3): suspended, barred from operating, or a visitor. */
export const SUBJECT_OFF_ROLL = 'They are not on this enterprise’s roll now (their account is not active, or they may not act for it)';
/** A pay-out to an enterprise that has wound up (its account is closed: state-engine transfer refuses it). */
export const RECIPIENT_WOUND_UP = word('That enterprise has wound up and its account is closed, so it can’t be paid.');
export const WAGE_NEEDS_SURPLUS = 'Paying a keeper is a wage, and a wage comes only out of what the enterprise has earned above its costs (its earned surplus)';
/** How long a passed vote waits on an enterprise an admin suspended or disabled before it is void (§2.6). */
export const SCOPED_WAIT_DAYS = 90;

/** A thrown refusal the routes answer as missing (404): the reader may not know the enterprise or the vote exists. */
export class ScopedNotFoundError extends Error {
    status = 404;
    constructor() { super('Not found'); }
}

interface EnterpriseRow { public_key: string; is_treasury: number; status: string; lifecycle: string | null; earned_surplus_c: number | null }

function enterpriseRow(pubkey: string): EnterpriseRow | null {
    const r = db.prepare('SELECT public_key, is_treasury, status, lifecycle, earned_surplus_c FROM members WHERE public_key = ?').get(pubkey) as EnterpriseRow | undefined;
    return r && r.is_treasury ? r : null;
}

function isEnterpriseKeeper(enterprisePubkey: string, memberPubkey: string): boolean {
    return !!db.prepare('SELECT 1 FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?').get(enterprisePubkey, memberPubkey);
}

/**
 * An enterprise's roll now (§2.2): its keepers, the lead included, whose account is active, who may operate, and who is
 * no visitor (the isActiveKeeperOf test). The enterprise itself never votes; a keeper votes once as a person.
 */
export function enterpriseRollNow(enterprisePubkey: string): Array<{ pubkey: string; role: string }> {
    return (db.prepare(`
        SELECT o.member_pubkey AS pubkey, o.role AS role FROM treasury_operators o
        JOIN members m ON m.public_key = o.member_pubkey
        WHERE o.treasury_pubkey = ? AND COALESCE(m.can_operate, 0) = 1 AND m.status = 'active' AND m.is_visitor = 0
          AND COALESCE(m.is_treasury, 0) = 0
        ORDER BY o.granted_at ASC
    `).all(enterprisePubkey) as Array<{ pubkey: string; role: string }>);
}

/**
 * The roll of a scoped Decision as it stands: the electors frozen at opening who are still 'on' and whose account is
 * active. One who stepped down is 'left' (state-engine dropFromOpenScopedRolls); one whose account is suspended counts
 * as gone while it is (settleOpenScopedDecisions writes it down). One removed by the lead or a vote stays on.
 */
function liveRoll(decisionId: string): Set<string> {
    const rows = db.prepare(`
        SELECT e.member_pubkey AS pubkey FROM decision_electors e
        JOIN members m ON m.public_key = e.member_pubkey
        WHERE e.decision_id = ? AND e.status = 'on' AND m.status = 'active'
    `).all(decisionId) as Array<{ pubkey: string }>;
    return new Set(rows.map(r => r.pubkey));
}

/**
 * Who may see an enterprise's votes (§2.5): its keepers now see every one of them. Anyone else sees only the votes whose
 * roll they were on, matched by the vote, never by the enterprise: a keeper who stepped down, was unbound or was removed
 * took part in those, and sees nothing opened after they left.
 */
function keepsEnterpriseNow(enterprisePubkey: string, reader: string): boolean {
    return enterpriseRollNow(enterprisePubkey).some(k => k.pubkey === reader);
}

/** An enterprise's votes, newest first, as `reader` may see them; a reader who may see none gets ScopedNotFoundError. */
export function getScopedDecisions(enterprisePubkey: string, reader: string | null | undefined): Decision[] {
    if (!reader || !enterpriseRow(enterprisePubkey)) throw new ScopedNotFoundError();
    if (keepsEnterpriseNow(enterprisePubkey, reader)) {
        return (db.prepare("SELECT * FROM decisions WHERE scope_kind = 'enterprise' AND scope_id = ? ORDER BY created_at DESC")
            .all(enterprisePubkey) as any[]).map(rowToDecision);
    }
    const theirs = db.prepare(`
        SELECT d.* FROM decisions d JOIN decision_electors e ON e.decision_id = d.id AND e.member_pubkey = ?
        WHERE d.scope_kind = 'enterprise' AND d.scope_id = ? ORDER BY d.created_at DESC
    `).all(reader, enterprisePubkey) as any[];
    if (theirs.length === 0) throw new ScopedNotFoundError();
    return theirs.map(rowToDecision);
}

/** One of an enterprise's votes, as `reader` may see it; anything else is ScopedNotFoundError (never a refusal). */
export function getScopedDecision(enterprisePubkey: string, decisionId: string, reader: string | null | undefined): Decision {
    const d = getDecision(decisionId);
    if (!reader || !d || d.scopeKind !== 'enterprise' || d.scopeId !== enterprisePubkey || !enterpriseRow(enterprisePubkey)) throw new ScopedNotFoundError();
    if (keepsEnterpriseNow(enterprisePubkey, reader)) return d;
    if (!db.prepare('SELECT 1 FROM decision_electors WHERE decision_id = ? AND member_pubkey = ?').get(d.id, reader)) throw new ScopedNotFoundError();
    return d;
}

/**
 * The pass rule for a roll of 2–10 (§2.4): more than half the roll must vote, floor 2; 60% yes for money and a removal,
 * a simple majority to replace the lead; ties fail. One member, one vote.
 */
export function scopedQuorum(rollSize: number): number {
    return Math.max(2, Math.floor(rollSize / 2) + 1);
}

/** A simple majority puts someone in or sets a rule; money and a removal or a closing need 60% (§2.4). */
const SCOPED_MAJORITY_EFFECTS: ReadonlySet<DecisionEffect> = new Set<DecisionEffect>([
    'replace_lead', 'set_group_role', 'replace_lead_convenor', 'set_join_policy',
]);

export function scopedThreshold(effect: DecisionEffect): number {
    return SCOPED_MAJORITY_EFFECTS.has(effect) ? 0.50 : 0.60;
}

function scopedCounts(decision: Decision): { roll: Set<string>; yes: number; no: number; voters: number } {
    const roll = liveRoll(decision.id);
    let yes = 0;
    let no = 0;
    for (const v of getDecisionVotes(decision.id)) {
        if (!roll.has(v.voterPubkey)) continue; // left the roll: their vote is dropped
        if (v.support === 1) yes++;
        else no++;
    }
    return { roll, yes, no, voters: yes + no };
}

function passes(yes: number, no: number, voters: number, quorum: number, threshold: number): boolean {
    const total = yes + no;
    return voters >= quorum && total > 0 && yes / total >= threshold && yes > no;
}

function tallyScopedDecision(decision: Decision): DecisionTally {
    const { roll, yes, no, voters } = scopedCounts(decision);
    const quorumRequired = scopedQuorum(roll.size);
    const thresholdRequired = scopedThreshold(decision.effect);
    const total = yes + no;
    return {
        decisionId: decision.id,
        status: decision.status,
        totalVoters: voters,
        electorate: roll.size,
        quorumRatio: 0.5,
        quorumRequired,
        quorumMet: voters >= quorumRequired,
        yesWeight: yes,
        noWeight: no,
        totalWeight: total,
        supportRatio: total > 0 ? yes / total : 0,
        thresholdRequired,
        passed: roll.size >= 2 && passes(yes, no, voters, quorumRequired, thresholdRequired),
    };
}

/**
 * Whether a scoped vote's result can no longer change (§2.4, the group-succession rule): it passes even if everyone yet
 * to vote says no, or it can't pass even if they all say yes. A roll that has all voted is decided.
 */
export function scopedOutcomeSettled(decision: Decision): boolean {
    const { roll, yes, no, voters } = scopedCounts(decision);
    const outstanding = Math.max(0, roll.size - voters);
    const quorum = scopedQuorum(roll.size);
    const threshold = scopedThreshold(decision.effect);
    if (passes(yes, no + outstanding, voters, quorum, threshold)) return true;
    return !passes(yes + outstanding, no, voters + outstanding, quorum, threshold);
}

/**
 * What a member's turnout card may show while a scoped vote is open (§2.5, Marty's pick 3): how many of the roll have
 * voted, never the split; Yes and No once it has closed. A closed vote's split is the tally's.
 */
export function scopedTallyForReader(decision: Decision): { voted: number; roll: number; quorumRequired: number; yes?: number; no?: number; thresholdRequired: number } {
    const t = tallyScopedDecision(decision);
    const base = { voted: t.totalVoters, roll: t.electorate, quorumRequired: t.quorumRequired, thresholdRequired: t.thresholdRequired };
    return decision.status === 'open' ? base : { ...base, yes: t.yesWeight, no: t.noWeight };
}

export interface CreateScopedDecisionOptions {
    scopeKind: 'enterprise' | 'group';
    scopeId: string;
    authorPubkey: string;
    title: string;
    description: string;
    effect: DecisionEffect;
    subject?: string | null;
    params?: any;
}

/**
 * Opens an enterprise's keepers' vote (§2.1–§2.4). The proposer is a keeper on its roll (no earned-standing gate inside a
 * scope); the roll, frozen now, needs two people; one open vote per proposer per enterprise; 7 days, closing early.
 * A refusal a non-keeper could learn from is ScopedNotFoundError.
 */
/** What sends a push (state-engine dispatchPushNotification); a suite passes a spy (test-decisions-scoped-push). */
export type ScopedVotePush = (
    targets: string[], actor: string, title: string, body: string, data: Record<string, any>, category: 'chat', kind: 'decision.open',
) => unknown;

/**
 * A vote opened: one push to each keeper on its roll but the proposer (the dispatcher drops the actor), in one batch
 * (DESIGN-group-decisions §2.8). The push names nobody: the lock screen shows the kind's fixed words, and the notice's
 * details carry the enterprise's name and nothing about the vote (not its title, whom it pays or whom it removes),
 * since a push leaves the trust boundary of the device. The details (only the recipient reads them) name the
 * enterprise's screen, so a tap lands on it (the app's noticeRoute). The member's own notify_chat setting applies, and a
 * keeper who muted the enterprise's chat (the thread keyed by its key) isn't told: the vote waits on Home's Needs-you line.
 */
export function noticeScopedVoteOpened(d: Decision, electors: string[], push: ScopedVotePush): void {
    const name = (db.prepare('SELECT callsign FROM members WHERE public_key = ?').get(d.scopeId) as { callsign?: string } | undefined)?.callsign
        || 'Your enterprise';
    try {
        const told = unmutedRecipients(d.scopeId ?? '', electors);
        if (!told.some(pk => pk !== d.authorPubkey)) return;
        push(told, d.authorPubkey, `🗳️ ${name}`, 'A vote opened. Open the enterprise to see it.', { screen: 'enterprise', publicKey: d.scopeId }, 'chat', 'decision.open');
    } catch (err) {
        // A push that fails never undoes the vote it announces.
        console.warn('[Decisions] vote-opened push failed:', err);
    }
}

export function createScopedDecision(opts: CreateScopedDecisionOptions, push: ScopedVotePush = dispatchPushNotification): Decision {
    assertPlainTablesWritable();
    assertDecisionsOn();
    if (opts.scopeKind === 'group') return createGroupDecision(opts, push);
    if (opts.scopeKind !== 'enterprise') throw new Error('Unknown scope');
    const ent = enterpriseRow(opts.scopeId);
    if (!ent) throw new ScopedNotFoundError();
    const roll = enterpriseRollNow(opts.scopeId);
    if (!roll.some(k => k.pubkey === opts.authorPubkey)) throw new ScopedNotFoundError();
    if (!SCOPED_EFFECTS.has(opts.effect)) throw new Error(`Unknown decision effect '${opts.effect}'`);
    assertEffectAllowedHere(opts.effect);
    if (ent.status === 'winding_up' || ent.status === 'completed') throw new Error(word('The enterprise is winding up, so it takes no new votes.'));
    if (ent.status !== 'active') throw new Error(word('This enterprise is not active, so it takes no new votes.'));
    if (roll.length < 2) throw new Error(ROLL_OF_ONE);

    const title = typeof opts.title === 'string' ? replaceLoneSurrogates(opts.title).trim() : '';
    const description = typeof opts.description === 'string' ? replaceLoneSurrogates(opts.description).trim() : '';
    if (!title) throw new Error(word('A vote needs a title.'));
    if (description.length < 10) throw new Error(word('Say why, in at least 10 characters.'));
    if (!fitsTextLimit(title, DECISION_TITLE_LIMIT)) throw new Error(DECISION_TITLE_TOO_LONG);
    if (!fitsTextLimit(description, DECISION_DESCRIPTION_LIMIT)) throw new Error(DECISION_DESCRIPTION_TOO_LONG);

    let subject: string | null = null;
    let params: Record<string, unknown> | null = null;
    if (opts.effect === 'pay_out') {
        const to = typeof opts.params?.to === 'string' ? opts.params.to : '';
        // Whole hundredths only (amount_c): "4000", 40.5, true or [5] is the wrong shape, never read as one.
        const cents = isHundredths(opts.params?.amount_c) ? opts.params.amount_c : NaN;
        if (!Number.isFinite(cents) || cents <= 0) throw new Error(word('A pay-out needs an amount in Beans above 0.'));
        if (!to || isSyntheticAccount(to) || !isNameableAccount(to) || to === opts.scopeId) throw new Error(word('Name a member or an enterprise of this community to pay.'));
        const recipient = getMember(to);
        if (!recipient || recipient.status === 'pruned' || isDeletedByOwner(to)) throw new Error(word('Name a member or an enterprise of this community to pay.'));
        if (recipient.status === 'completed') throw new Error(RECIPIENT_WOUND_UP);
        if (to === opts.authorPubkey) throw new Error(PAY_SELF_REFUSAL);
        const held = getBalance(opts.scopeId).balance_c;
        if (cents > held) throw new Error(`The enterprise holds ${beansText(Math.max(0, held))} Beans, so it can't pay ${beansText(cents)}.`);
        if (isEnterpriseKeeper(opts.scopeId, to) && cents > Math.max(0, Number(ent.earned_surplus_c) || 0)) {
            throw new Error(tr('Paying a keeper is a wage, and a wage comes only out of what the enterprise has earned above its costs (its earned surplus): {surplus} Beans now.',
                { surplus: beansText(Math.max(0, Number(ent.earned_surplus_c) || 0)) }));
        }
        const memo = typeof opts.params?.memo === 'string' ? replaceLoneSurrogates(opts.params.memo).slice(0, 280) : '';
        // The recipient is the subject, so a re-key mid-vote moves it with every other subject (engine/key-move.ts).
        subject = to;
        params = { amount_c: cents, ...(memo ? { memo } : {}) };
    } else {
        subject = typeof opts.subject === 'string' ? opts.subject : null;
        if (!subject || !roll.some(k => k.pubkey === subject)) throw new Error(word('Name a keeper on this enterprise’s roll.'));
        if (opts.effect === 'remove_keeper') {
            if (subject === opts.authorPubkey) throw new Error(word('To leave, step down instead.'));
            const why = keeperRemovalByVoteRefusal(opts.scopeId, subject);
            if (why) throw new Error(why);
        } else {
            if (ent.lifecycle === 'bounded') throw new Error(PROJECT_LEADER_STAYS);
            if (roll.find(k => k.pubkey === subject)!.role === 'lead') throw new Error(word('They are already the lead keeper.'));
        }
    }

    if (db.prepare("SELECT 1 FROM decisions WHERE author_pubkey = ? AND status = 'open' AND scope_kind = 'enterprise' AND scope_id = ?")
        .get(opts.authorPubkey, opts.scopeId)) {
        throw new Error(SCOPED_ONE_OPEN);
    }

    const decision = insertScopedDecision('enterprise', opts.scopeId, opts.authorPubkey, title, description, opts.effect, subject, params, roll);
    noticeScopedVoteOpened(decision, roll.map(k => k.pubkey), push);
    return decision;
}

/** The row and its roll, frozen now, in one transaction; told to the roll alone (§2.5). 7 days, closing early. */
function insertScopedDecision(
    kind: 'enterprise' | 'group', scopeId: string, author: string, title: string, description: string, effect: DecisionEffect,
    subject: string | null, params: Record<string, unknown> | null, roll: Array<{ pubkey: string; role: string }>,
): Decision {
    const id = crypto.randomUUID();
    const opensAt = new Date().toISOString();
    const closesAt = new Date(Date.now() + 7 * DAY_MS).toISOString();
    db.transaction(() => {
        db.prepare(`
            INSERT INTO decisions (
                id, author_pubkey, title, description, touches, effect, subject, params,
                franchise, status, opens_at, closes_at, created_at, updated_at, scope_kind, scope_id
            ) VALUES (?, ?, ?, ?, 'scope', ?, ?, ?, '1m1v', 'open', ?, ?, ?, ?, ?, ?)
        `).run(id, author, title, description, effect, subject, params ? JSON.stringify(params) : null,
            opensAt, closesAt, opensAt, opensAt, kind, scopeId);
        const elector = db.prepare(
            "INSERT INTO decision_electors (decision_id, member_pubkey, role_at_open, status, created_at, updated_at) VALUES (?, ?, ?, 'on', ?, ?)"
        );
        for (const k of roll) elector.run(id, k.pubkey, k.role, opensAt, opensAt);
    })();

    const decision = getDecision(id)!;
    broadcast({ type: 'decision_created', decision: publicDecision(decision), scopeKind: kind, scopeId }, roll.map(k => k.pubkey));
    return decision;
}

/**
 * A keeper's vote on their enterprise's open vote: only from someone on its roll (frozen at opening; a keeper who stepped
 * down or whose account is suspended is off it), one vote each, and final. A replay of the same vote counts once.
 */
function castScopedVote(decision: Decision, voterPubkey: string, support: boolean, signature?: string): { success: boolean; creditsUsed: number; error?: string } {
    if (!liveRoll(decision.id).has(voterPubkey)) {
        return { success: false, creditsUsed: 0, error: decision.scopeKind === 'group' ? GROUP_NOT_ON_ROLL : NOT_ON_ROLL };
    }
    const now = new Date().toISOString();
    const wrote = db.prepare(`
        INSERT INTO decision_votes (decision_id, voter_pubkey, support, weight, credits_used, signature, created_at, updated_at)
        VALUES (?, ?, ?, 1, 0, ?, ?, ?)
        ON CONFLICT(decision_id, voter_pubkey) DO NOTHING
    `).run(decision.id, voterPubkey, support ? 1 : 0, signature || null, now, now);
    if (wrote.changes === 0) return { success: false, creditsUsed: 0, error: decision.scopeKind === 'group' ? GROUP_ALREADY_VOTED : SCOPED_ALREADY_VOTED };
    broadcast({ type: 'decision_vote_cast', decisionId: decision.id }, electorsOf(decision.id));
    return { success: true, creditsUsed: 0 };
}

/**
 * Whether `reader` may vote on this scoped vote now, as castScopedVote will judge it: it is open, and they are on its roll as
 * it was frozen when it opened (§2.6) with their account active. Someone a convenor removed or made an observer since is still
 * on it; someone who joined since never is. The apps draw Yes / No from this, never from who is in the group now.
 */
export function canVoteOnScoped(d: Decision, reader: string): boolean {
    return decisionsOn() && d.scopeKind !== 'community' && d.status === 'open' && parseDbTime(d.closesAt) > Date.now()
        && !madeWithoutVote(d) && liveRoll(d.id).has(reader);
}

/** Who hears a scoped vote's live changes: its electors, less those who left its roll (they read it, unannounced). */
function electorsOf(decisionId: string): string[] {
    return (db.prepare("SELECT member_pubkey FROM decision_electors WHERE decision_id = ? AND status != 'left'").all(decisionId) as Array<{ member_pubkey: string }>)
        .map(r => r.member_pubkey);
}

/**
 * A Decision's change, announced: a community one to everyone, as before; a scoped one only to its roll (§2.5), so
 * nobody else learns it exists.
 */
export function announceDecisionUpdated(decisionId: string): void {
    const d = getDecision(decisionId);
    if (!d) return;
    if (d.scopeKind === 'community') broadcast({ type: 'decision_updated', decision: publicDecision(d) });
    else broadcast({ type: 'decision_updated', decision: publicDecision(d), scopeKind: d.scopeKind, scopeId: d.scopeId }, electorsOf(d.id));
}

/**
 * Before a scoped Decision is carried out (§2.3, §2.6): only its own enterprise's account and keepers, never past them.
 * 'wait' while an admin has the enterprise suspended or disabled.
 */
function preflightScoped(decision: Decision): { status: 'ok' | 'void' | 'blocked' | 'wait'; reason?: string } {
    const off = switchOffFor(decision.effect);
    if (off === 'decisions') return { status: 'blocked', reason: DECISIONS_OFF_NOT_CARRIED_OUT };
    if (off) return { status: 'blocked', reason: `${off} is switched off on this node` };
    if (decision.scopeKind === 'group') return preflightGroup(decision);
    const ent = decision.scopeId ? enterpriseRow(decision.scopeId) : null;
    if (!ent || ent.status === 'pruned' || ent.status === 'deleted') return { status: 'void', reason: 'The enterprise no longer exists' };
    if (ent.status === 'winding_up' || ent.status === 'completed') return { status: 'void', reason: WINDING_UP_VOID };
    if (ent.status === 'suspended' || ent.status === 'disabled') {
        return { status: 'wait', reason: 'Waiting: an admin has paused this enterprise’s account, so this is carried out once it is back' };
    }
    if (decision.effect === 'pay_out') {
        const to = decision.subject || '';
        const recipient = to ? getMember(to) : null;
        // A suspended recipient is paid: their balance is theirs (as a hardship grant behaves).
        if (!recipient || recipient.status === 'pruned' || isDeletedByOwner(to)) return { status: 'void', reason: 'The member to be paid no longer has an account here' };
        // Here, not by transfer's throw inside the conserving transaction (validation before the transaction).
        if (recipient.status === 'completed') return { status: 'void', reason: RECIPIENT_WOUND_UP };
        if (to === decision.authorPubkey) return { status: 'blocked', reason: PAY_SELF_REFUSAL };
        const cents = isHundredths(decision.params?.amount_c) ? decision.params.amount_c : NaN;
        if (!Number.isFinite(cents) || cents <= 0) return { status: 'blocked', reason: 'Invalid pay-out amount' };
        const held = getBalance(decision.scopeId!).balance_c;
        if (held < cents) return { status: 'blocked', reason: `The enterprise holds ${beansText(Math.max(0, held))} Beans now, less than the ${beansText(cents)} voted` };
        if (isEnterpriseKeeper(decision.scopeId!, to) && cents > Math.max(0, Number(ent.earned_surplus_c) || 0)) {
            return { status: 'blocked', reason: WAGE_NEEDS_SURPLUS };
        }
        return { status: 'ok' };
    }
    const subject = decision.subject || '';
    if (!isEnterpriseKeeper(decision.scopeId!, subject)) return { status: 'void', reason: 'They no longer keep this enterprise' };
    // The subject is on the roll at execution, by the roll's own test (§2.3): a suspension mid-vote voids it. It is the
    // brake pick 6 counts on in place of an admin halt.
    if (!enterpriseRollNow(decision.scopeId!).some(k => k.pubkey === subject)) return { status: 'void', reason: SUBJECT_OFF_ROLL };
    if (decision.effect === 'remove_keeper') {
        const why = keeperRemovalByVoteRefusal(decision.scopeId!, subject);
        if (why) return { status: why.startsWith('Not yet') ? 'blocked' : 'void', reason: why };
        return { status: 'ok' };
    }
    if (ent.lifecycle === 'bounded') return { status: 'blocked', reason: PROJECT_LEADER_STAYS };
    const role = (db.prepare('SELECT role FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?').get(decision.scopeId!, subject) as any)?.role;
    if (role === 'lead') return { status: 'void', reason: 'They are already the lead keeper' };
    return { status: 'ok' };
}

/** Why an enterprise's open votes can no longer be carried out (it winds up or is gone), or null. */
function enterpriseGoneReason(scopeId: string | null): string | null {
    const ent = scopeId ? enterpriseRow(scopeId) : null;
    if (!ent || ent.status === 'pruned' || ent.status === 'deleted') return 'The enterprise no longer exists';
    if (ent.status === 'winding_up' || ent.status === 'completed') return WINDING_UP_VOID;
    return null;
}

/**
 * The tick's first step for scoped votes (§2.4, §2.6): a member whose account is suspended leaves the roll and their vote
 * is dropped; a vote on an enterprise winding up is void; a roll below two closes unresolved; a vote whose result can no
 * longer change closes now (its closes_at is brought forward, and step 1 tallies and carries it out).
 */
function settleOpenScopedDecisions(nowIso: string): void {
    const open = db.prepare("SELECT * FROM decisions WHERE status = 'open' AND scope_kind != 'community'").all() as any[];
    for (const r of open) {
        const d = rowToDecision(r);
        db.prepare(`
            UPDATE decision_electors SET status = 'left', updated_at = ?
            WHERE decision_id = ? AND status = 'on'
              AND member_pubkey NOT IN (SELECT public_key FROM members WHERE status = 'active')
        `).run(nowIso, d.id);
        const gone = d.scopeKind === 'group' ? groupGoneReason(d.scopeId) : enterpriseGoneReason(d.scopeId);
        if (gone) {
            db.prepare("UPDATE decisions SET status = 'execution_void', executed_at = ?, execution_reason = ?, updated_at = ? WHERE id = ?")
                .run(nowIso, gone, nowIso, d.id);
            announceDecisionUpdated(d.id);
            continue;
        }
        if (liveRoll(d.id).size < 2) {
            db.prepare("UPDATE decisions SET status = 'unresolved', execution_reason = ?, updated_at = ? WHERE id = ?")
                .run(NOT_ENOUGH_LEFT, nowIso, d.id);
            announceDecisionUpdated(d.id);
            continue;
        }
        if (parseDbTime(d.closesAt) > parseDbTime(nowIso) && scopedOutcomeSettled(d)) {
            db.prepare('UPDATE decisions SET closes_at = ?, updated_at = ? WHERE id = ?').run(nowIso, nowIso, d.id);
        }
    }
}

/**
 * The open scoped votes `member` is on the live roll of (home's Needs-you line and Decide card, routes/home-answer.ts):
 * nobody off the roll ever has one counted, so the count tells them nothing about an enterprise they don't keep.
 */
export function openScopedDecisionsFor(member: string): Decision[] {
    return (db.prepare(`
        SELECT d.* FROM decisions d
        JOIN decision_electors e ON e.decision_id = d.id AND e.member_pubkey = ? AND e.status = 'on'
        JOIN members m ON m.public_key = e.member_pubkey AND m.status = 'active'
        WHERE d.status = 'open' AND d.scope_kind != 'community'
        ORDER BY d.closes_at ASC
    `).all(member) as any[]).map(rowToDecision);
}

// ── Scoped Decisions: a chat group's members (DESIGN-group-decisions §2.2–§2.6, slice S3) ───────────────────────────

/** A group's vote has no admin halt (§5, pick 6): node admins hold no power over groups. */
export const GROUP_NO_ADMIN_HALT = "A group's vote has no admin halt: node admins hold no power over groups.";
export const GROUP_ROLL_OF_ONE = word('Nobody else in this group can vote, so there is nobody to vote with.');
/** Off a group vote's roll: an observer, someone who joined after it opened, or who left during it. */
export const GROUP_NOT_ON_ROLL = word("Only the group's members and convenors on this vote's roll can vote on it. Observers watch.");
export const GROUP_ALREADY_VOTED = word("You have already voted on this. A group's vote can't be changed.");
export const GROUP_OBSERVER_NO_VOTE = word('Observers watch a group’s votes. Only its members and convenors vote.');
export const GROUP_ONE_OPEN = word('You already have an open vote in this group. Wait for it to close first.');
export const GROUP_CLOSED_VOID = 'The group is closed';
/** The line a group's chat takes when its members close it by a vote. */
export const GROUP_CLOSED_LINE = 'The group was closed by its members’ vote. Its chat stays to read.';
export const GROUP_GONE = 'The group no longer exists';
export const GROUP_SUBJECT_OFF_ROLL = 'They are not a member or convenor of this group now';
export const GROUP_LEAD_UNTOUCHED = word('This vote never changes the lead convenor’s role. To choose a new lead, vote for one.');
const JOIN_POLICIES = new Set(['open', 'request_to_join', 'invite_only']);

function nameOf(pubkey: string): string {
    return getMember(pubkey)?.callsign || 'A member';
}

function groupExists(groupId: string | null | undefined): boolean {
    return !!groupId && !!db.prepare('SELECT 1 FROM groups WHERE id = ?').get(groupId);
}

function groupGoneReason(groupId: string | null): string | null {
    if (!groupExists(groupId)) return GROUP_GONE;
    if (groupClosedAt(groupId!)) return GROUP_CLOSED_VOID;
    return null;
}

/**
 * A chat group's roll now (§2.2): its active members and convenors, the lead included, whose account is active and who is
 * no visitor. Observers watch and are off it (the group poll rule, engine/posts.ts). The lead's role reads 'lead'.
 */
export function groupRollNow(groupId: string): Array<{ pubkey: string; role: string }> {
    const lead = getGroupLead(groupId);
    return (db.prepare(`
        SELECT gm.member_pubkey AS pubkey, gm.role AS role FROM group_members gm
        JOIN members m ON m.public_key = gm.member_pubkey
        WHERE gm.group_id = ? AND gm.status = 'active' AND gm.role IN ('convenor', 'member')
          AND m.status = 'active' AND m.is_visitor = 0 AND COALESCE(m.is_treasury, 0) = 0
        ORDER BY gm.joined_at ASC
    `).all(groupId) as Array<{ pubkey: string; role: string }>).map(r => (r.pubkey === lead ? { ...r, role: 'lead' } : r));
}

/** Whether `reader` is in the group now, any role: they see every one of its votes (the post-sight rule, §2.5). */
/** In the group now, as engine/group-thread.ts asks it: a visitor key has no group, whatever seat it holds from before. */
function inGroupNow(groupId: string, reader: string): boolean {
    return !!db.prepare(`
        SELECT 1 FROM group_members gm JOIN members m ON m.public_key = gm.member_pubkey
        WHERE gm.group_id = ? AND gm.member_pubkey = ? AND gm.status = 'active' AND m.status = 'active' AND m.is_visitor = 0
    `).get(groupId, reader);
}

/**
 * Everyone a vote may name (the propose form's pickers, #1784 review N2): in the group now, any role, account active and no
 * visitor. A suspended member is on no roll and can be named in no vote, so the apps never offer one.
 */
export function groupNameableNow(groupId: string): string[] {
    return (db.prepare(`
        SELECT gm.member_pubkey AS pubkey FROM group_members gm JOIN members m ON m.public_key = gm.member_pubkey
        WHERE gm.group_id = ? AND gm.status = 'active' AND m.status = 'active' AND m.is_visitor = 0
        ORDER BY gm.joined_at ASC
    `).all(groupId) as Array<{ pubkey: string }>).map(r => r.pubkey);
}

/** An observer of the group now: they watch its votes. Whether they vote on one is that vote's roll (canVoteOnScoped). */
export function observesGroupNow(groupId: string, reader: string): boolean {
    return !!db.prepare(`
        SELECT 1 FROM group_members gm JOIN members m ON m.public_key = gm.member_pubkey
        WHERE gm.group_id = ? AND gm.member_pubkey = ? AND gm.status = 'active' AND gm.role = 'observer'
          AND m.status = 'active' AND m.is_visitor = 0
    `).get(groupId, reader);
}

/**
 * A group's votes, newest first, as `reader` may see them. Its members now (observers included) see them all; anyone else
 * only the votes whose roll they were on, matched by the vote: someone who left or was removed sees nothing opened after.
 */
export function getGroupDecisions(groupId: string, reader: string | null | undefined): Decision[] {
    if (!reader || !groupExists(groupId)) throw new ScopedNotFoundError();
    if (inGroupNow(groupId, reader)) {
        return (db.prepare("SELECT * FROM decisions WHERE scope_kind = 'group' AND scope_id = ? ORDER BY created_at DESC")
            .all(groupId) as any[]).map(rowToDecision);
    }
    const theirs = db.prepare(`
        SELECT d.* FROM decisions d JOIN decision_electors e ON e.decision_id = d.id AND e.member_pubkey = ?
        WHERE d.scope_kind = 'group' AND d.scope_id = ? ORDER BY d.created_at DESC
    `).all(reader, groupId) as any[];
    if (theirs.length === 0) throw new ScopedNotFoundError();
    return theirs.map(rowToDecision);
}

/** One of a group's votes, as `reader` may see it; anything else is ScopedNotFoundError (never a refusal). */
export function getGroupDecision(groupId: string, decisionId: string, reader: string | null | undefined): Decision {
    const d = getDecision(decisionId);
    if (!reader || !d || d.scopeKind !== 'group' || d.scopeId !== groupId || !groupExists(groupId)) throw new ScopedNotFoundError();
    if (inGroupNow(groupId, reader)) return d;
    if (!db.prepare('SELECT 1 FROM decision_electors WHERE decision_id = ? AND member_pubkey = ?').get(d.id, reader)) throw new ScopedNotFoundError();
    return d;
}

/**
 * A group's vote opened: one push to each person on its roll but the proposer, unless they muted the group's chat (its
 * conversation id is the group's id). The push names nobody; the details name the group's screen and nothing about the vote.
 */
export function noticeGroupVoteOpened(d: Decision, electors: string[], push: ScopedVotePush): void {
    const name = (db.prepare('SELECT name FROM groups WHERE id = ?').get(d.scopeId) as { name?: string } | undefined)?.name || 'Your group';
    try {
        const told = unmutedRecipients(d.scopeId ?? '', electors);
        if (!told.some(pk => pk !== d.authorPubkey)) return;
        push(told, d.authorPubkey, `🗳️ ${name}`, 'A vote opened. Open the group to see it.', { screen: 'group', groupId: d.scopeId }, 'chat', 'decision.open');
    } catch (err) {
        console.warn('[Decisions] group vote-opened push failed:', err);
    }
}

/**
 * Opens a chat group's vote (§2.2–§2.4): the proposer is on its roll (an observer watches and proposes nothing); the roll,
 * frozen now, needs two people; one open vote per proposer per group; a closed group takes none. Anyone not in the group
 * is answered as if it were missing.
 */
function createGroupDecision(opts: CreateScopedDecisionOptions, push: ScopedVotePush): Decision {
    const groupId = opts.scopeId;
    if (!groupExists(groupId) || !inGroupNow(groupId, opts.authorPubkey)) throw new ScopedNotFoundError();
    const roll = groupRollNow(groupId);
    if (!roll.some(k => k.pubkey === opts.authorPubkey)) throw new Error(GROUP_OBSERVER_NO_VOTE);
    if (!GROUP_EFFECTS.has(opts.effect)) throw new Error(`Unknown decision effect '${opts.effect}'`);
    assertEffectAllowedHere(opts.effect);
    if (groupClosedAt(groupId)) throw new Error(GROUP_CLOSED);
    if (roll.length < 2) throw new Error(GROUP_ROLL_OF_ONE);

    const title = typeof opts.title === 'string' ? replaceLoneSurrogates(opts.title).trim() : '';
    const description = typeof opts.description === 'string' ? replaceLoneSurrogates(opts.description).trim() : '';
    if (!title) throw new Error(word('A vote needs a title.'));
    if (description.length < 10) throw new Error(word('Say why, in at least 10 characters.'));
    if (!fitsTextLimit(title, DECISION_TITLE_LIMIT)) throw new Error(DECISION_TITLE_TOO_LONG);
    if (!fitsTextLimit(description, DECISION_DESCRIPTION_LIMIT)) throw new Error(DECISION_DESCRIPTION_TOO_LONG);

    const lead = getGroupLead(groupId);
    let subject: string | null = null;
    let params: Record<string, unknown> | null = null;
    const onRoll = (pk: string | null) => !!pk && roll.some(k => k.pubkey === pk);
    switch (opts.effect) {
        case 'set_group_role': {
            subject = typeof opts.subject === 'string' ? opts.subject : null;
            const role = opts.params?.role;
            if (role !== 'convenor' && role !== 'member') throw new Error(word('Choose convenor or member.'));
            if (!onRoll(subject)) throw new Error(word('Name a member or convenor of this group.'));
            if (subject === lead) throw new Error(GROUP_LEAD_UNTOUCHED);
            if (roll.find(k => k.pubkey === subject)!.role === role) throw new Error(role === 'convenor' ? 'They are already a convenor.' : 'They are already a member.');
            params = { role };
            break;
        }
        case 'replace_lead_convenor': {
            subject = typeof opts.subject === 'string' ? opts.subject : null;
            if (!onRoll(subject)) throw new Error(word('Name a member or convenor of this group.'));
            if (subject === lead) throw new Error(word('They already lead this group.'));
            break;
        }
        case 'remove_group_member': {
            subject = typeof opts.subject === 'string' ? opts.subject : null;
            if (!subject || !inGroupNow(groupId, subject)) throw new Error(word('Name someone in this group.'));
            if (subject === opts.authorPubkey) throw new Error(word('To leave, leave the group instead.'));
            if (subject === lead) throw new Error(word('The lead convenor is replaced, not removed. Vote for a new lead first.'));
            break;
        }
        case 'set_join_policy': {
            // A circle's door is the node's rule, not its members': a vote can't open what its convenor can't (engine/place-circles.ts rule 3).
            if ((db.prepare('SELECT kind FROM groups WHERE id = ?').get(groupId) as { kind: string | null } | undefined)?.kind === GROUP_KIND_CIRCLE) throw new Error(engine.CIRCLE_WORDS_FIXED);
            const policy = opts.params?.policy;
            if (typeof policy !== 'string' || !JOIN_POLICIES.has(policy)) throw new Error(word('Choose open, ask to join, or invite only.'));
            const now = (db.prepare('SELECT join_policy FROM groups WHERE id = ?').get(groupId) as { join_policy: string }).join_policy;
            if (now === policy) throw new Error(word('The group already has that join policy.'));
            params = { policy };
            break;
        }
        case 'close_group':
            break;
    }

    if (db.prepare("SELECT 1 FROM decisions WHERE author_pubkey = ? AND status = 'open' AND scope_kind = 'group' AND scope_id = ?")
        .get(opts.authorPubkey, groupId)) {
        throw new Error(GROUP_ONE_OPEN);
    }

    const decision = insertScopedDecision('group', groupId, opts.authorPubkey, title, description, opts.effect, subject, params, roll);
    noticeGroupVoteOpened(decision, roll.map(k => k.pubkey), push);
    return decision;
}

/**
 * Before a group's vote is carried out (§2.3, §2.6): only the group's own rows. The subject must be where the vote left
 * them, by the roll's own test; the lead is never unmade by a role vote; a closed or missing group voids it.
 */
function preflightGroup(decision: Decision): { status: 'ok' | 'void' | 'blocked'; reason?: string } {
    const gid = decision.scopeId!;
    const gone = groupGoneReason(gid);
    if (gone) return { status: 'void', reason: gone };
    const subject = decision.subject || '';
    const lead = getGroupLead(gid);
    const roll = groupRollNow(gid);
    switch (decision.effect) {
        case 'set_group_role': {
            const now = roll.find(k => k.pubkey === subject);
            if (!now) return { status: 'void', reason: GROUP_SUBJECT_OFF_ROLL };
            if (subject === lead) return { status: 'void', reason: GROUP_LEAD_UNTOUCHED };
            if (now.role === decision.params?.role) return { status: 'void', reason: 'They already hold that role' };
            return { status: 'ok' };
        }
        case 'replace_lead_convenor':
            if (!roll.some(k => k.pubkey === subject)) return { status: 'void', reason: GROUP_SUBJECT_OFF_ROLL };
            if (subject === lead) return { status: 'void', reason: 'They already lead this group' };
            return { status: 'ok' };
        case 'remove_group_member':
            if (!db.prepare("SELECT 1 FROM group_members WHERE group_id = ? AND member_pubkey = ? AND status = 'active'").get(gid, subject)) {
                return { status: 'void', reason: 'They are no longer in this group' };
            }
            if (subject === lead) return { status: 'void', reason: 'They lead the group now; the lead is replaced, not removed' };
            return { status: 'ok' };
        case 'set_join_policy': {
            const policy = decision.params?.policy;
            if (typeof policy !== 'string' || !JOIN_POLICIES.has(policy)) return { status: 'blocked', reason: 'Invalid join policy' };
            return { status: 'ok' };
        }
        case 'close_group':
            return { status: 'ok' };
        default:
            return { status: 'blocked', reason: 'That is not a group’s vote' };
    }
}
