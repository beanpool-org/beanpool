// Pledges to a project that ended short of its goal, back to their backers a week after its end date (Marty, board,
// 27 Oct 2026: "Return them a week after the end date", unless the leader moves the date in that week; backers are told
// either way).
//
// WHY. An unfunded project's pledges stayed in its escrow after its end date until its leader cancelled it (db.ts
// deleteCrowdfundProject) or moved the date, so a leader who walked away left the backers' Beans held for good.
//
// WHICH. A project still ACTIVE (it never reached its goal: the pledge that reaches it marks it FUNDED and sweeps the escrow
// to the enterprise, db.ts pledgeToProject) whose escrow holds more than dust, once its end date is a week gone: core's
// isPledgeReturnDue, the deadline's instant + 7 days. That is #2500's day rule: a deadline is a day starting at its instant,
// over a day later, when pledges stop (isPastDeadline); the return falls at the start of the end date + 7, the day both apps'
// project page names. The end date is the one pledgeToProject reads: the project's row's, else its enterprise's. A node that
// was off on the day returns them at its first tick after it. An enterprise winding up or paused changes nothing: the Beans
// are the backers'. One whose rows say it reached its goal (its raised figure, or its enterprise's status) is left alone.
//
// WHO GETS WHAT. Exactly what the stranded-pledges return works out (engine/stranded-pledges.ts attributeProjectEscrow): the
// escrow's own history, replayed; each backer is owed the sum of their own pledges since it last stood at 0. Any doubt (a
// history that does not add up, a Bean in it that is not a member's pledge, a backer who can't be paid here) leaves that
// project exactly as it is, with a log line once a process for the operator, and every one of its backers waits: all or
// nothing, as there.
//
// A CLOSED ACCOUNT (Marty, board, 27 Oct 2026: "To the Commons"). A backer whose account is closed for good (stranded-
// pledges.ts isClosedAccount: deleted by its owner or removed by the community, 'pruned'; or an enterprise that has wound
// up, 'completed') can't be paid here, and must not stop everyone else's return: their exact share goes to the Commons, as
// account deletion moved the rest of their balance there (state-engine.ts purgeMemberSelf, moveToCommons), in the same
// transaction as the other backers' Beans, out of the escrow through moveToCommons (the escrow floor), the row stamped with
// the project and a memo that names nobody. The escrow still ends at 0. Nobody is told of it: the leader's notice counts the
// backers who were paid. Still left for the operator: a backer with no member's row, a live visitor's row, or a key a re-key
// invalidated whose rows did not move to its successor (one whose rows moved is paid under the new key, as anyone is). The
// leader's cancel sends a closed account's share of the pledges it holds to the Commons the same way, by the same function
// (closedPledgeToCommons; db.ts deleteCrowdfundProject): until then it credited the closed account (#2599's deciding pass).
//
// HOW. As the stranded return does: transfer() from the escrow to each backer (the escrow floor, fee-exempt, the backer's
// demurrage settled before the credit), all of a project's payments inside ONE conservingTransaction, each row stamped with
// the project, its raised figure set to 0: all of it went back. The leader's cancel (db.ts deleteCrowdfundProject) sends the
// same pledges back to the same backers, but by raw balance SQL and a resync before it deletes the project, which the ledger
// rules keep out of anything new; and this keeps the project, whose page says what happened. Every decision is made before
// the transaction opens (guards outside, mutation inside); inside it only a transfer the ledger refuses can throw, and that
// unwinds the whole project.
//
// ONCE. The escrow empties in the commit that pays the backers, so the project is not found again. A crash before the commit
// leaves nothing moved, and the next tick (or the next boot's) returns it all. Never on a standby (its ledger is its main
// server's, and the main server's return reaches it with the next copy), nor where this node's Beans are switched off. The
// project stays ACTIVE, so its leader can still cancel it, or move its date and take pledges again: the cancel refunds only
// the pledges its escrow still holds (db.ts HELD_PLEDGES_SQL), never one that went back here.
//
// TOLD. Each backer and the leader. Their copies are kept (engine/kept-notices.ts) in the same transaction as the money, so
// the web app shows them at its next open and the phone's background sync posts them, whatever happens after the commit.
// Once committed, each goes live to its member's own sockets with that copy's id, and out as a push of kind community.notice
// on the escrow category ("Held in Trust & System"), whose words are only "Your community has a notice for you". The notices
// name the project; the leader's counts the backers and the Beans and names nobody. The leader's end date moved in that week
// (POST /api/crowdfund/projects/update) tells the backers too (noticeEndDateMoved), each once a day at most.

import { beansAmount, formatHundredths, isPastDeadline, isPledgeReturnDue, pledgeReturnAt, wordsFor, type PushNoticeKind } from '@beanpool/core';
import { db, getCrowdfundProject } from '../db/db.js';
import { getNodeRole } from '../config/node-role.js';
import { getProfileSwitches } from '../config/node-profile.js';
import { keepNotice, keptNoticeDetails, type KeptNoticePushOptions } from './kept-notices.js';
import {
    attributeProjectEscrow, isClosedAccount, owedFromProjectEscrow, type StrandedPledgeLedger, type StrandedPledgeReturn, type StrandedProjectEscrow,
} from './stranded-pledges.js';

// The notices are kept in English, as every kept notice is, each sentence marked for the catalogs.
const { t: tr, tn: trn } = wordsFor('en');

/** What the return needs of the node besides the ledger: a member's live notice and the push (state-engine.ts passes its own). */
export interface UnfundedPledgeHooks extends StrandedPledgeLedger {
    /** state-engine.ts moveToCommons: a closed account's share, out of the escrow into the Commons pot, recorded. */
    moveToCommons: (from: string, amount: number, memo: string) => { id: string } | null;
    broadcast: (event: any, recipients?: string[]) => unknown;
    dispatchPushNotification: (
        targetPubkeys: string[], actorPubkey: string, title: string, body: string, data: Record<string, any>,
        categoryId: 'chat' | 'marketplace' | 'escrow' | 'recovery', kind: PushNoticeKind, rehearsal?: boolean, options?: KeptNoticePushOptions,
    ) => unknown;
}

/** A project whose pledges are due back, with who is owed what or why nobody can be paid, its end date and its leader. */
export type UnfundedProjectDue = StrandedProjectEscrow & { deadline: string; leader: string | null };

interface ProjectRow {
    id: string;
    title: string | null;
    status: string | null;
    goal_amount_c: number | null;
    current_amount_c: number | null;
    creator_pubkey: string | null;
    deadline: string | null;
    enterprise: string;
    enterprise_status: string | null;
    balance_c: number | null;
}

/** A project's rows as the return reads them: its end date as pledgeToProject reads it (its own row's, else its enterprise's). */
const PROJECT_SQL = `
    SELECT p.id, p.title, p.status, p.goal_amount_c, p.current_amount_c, p.creator_pubkey,
           COALESCE(p.deadline_at, m.deadline_at) AS deadline,
           COALESCE(NULLIF(p.enterprise_pubkey, ''), p.id) AS enterprise, m.status AS enterprise_status,
           a.balance_c
    FROM projects p
    LEFT JOIN members m ON m.public_key = COALESCE(NULLIF(p.enterprise_pubkey, ''), p.id)
    LEFT JOIN accounts a ON a.public_key = 'escrow_' || p.id`;

/** The project's lead keeper (its leader), else the member who made it. */
function leaderOf(projectId: string, creator: string | null): string | null {
    const lead = db.prepare("SELECT member_pubkey FROM treasury_operators WHERE treasury_pubkey = ? AND role = 'lead' LIMIT 1").get(projectId) as
        { member_pubkey: string } | undefined;
    return lead?.member_pubkey ?? creator ?? null;
}

/** Whether its rows say it reached its goal: whole hundredths compared exactly, as pledgeToProject decides it, or its enterprise's row says so. */
function readsFunded(p: ProjectRow): boolean {
    const goal = Number(p.goal_amount_c || 0);
    return goal <= 0 || Number(p.current_amount_c || 0) >= goal || p.enterprise_status === 'funded';
}

/**
 * Every ACTIVE project whose escrow holds more than dust and whose pledges are due back at `now`, each with who is owed what
 * or why nobody can be paid. Reads only.
 */
export function findUnfundedProjectsDue(now: number = Date.now()): UnfundedProjectDue[] {
    const rows = db.prepare(`${PROJECT_SQL} WHERE p.status = 'ACTIVE' AND a.balance_c > 0 ORDER BY p.id`).all() as ProjectRow[];
    return rows.filter((p) => isPledgeReturnDue(p.deadline, now)).map((p) => {
        const extra = { deadline: p.deadline as string, leader: leaderOf(p.id, p.creator_pubkey) };
        if (readsFunded(p)) {
            return {
                projectId: p.id, title: p.title ?? '', status: p.status ?? '', escrow: `escrow_${p.id}`, held: Number(p.balance_c), ok: false as const,
                reason: `its rows say it reached its goal (raised ${formatHundredths(p.current_amount_c, 'en')} of ${formatHundredths(p.goal_amount_c, 'en')} Beans, its enterprise ${p.enterprise_status}), so nothing goes back`,
                ...extra,
            };
        }
        return { ...attributeProjectEscrow(p.id, p.title ?? '', p.status ?? '', Number(p.balance_c), { closedToCommons: true }), ...extra };
    });
}

/** A project's name as a notice quotes it, cut to a line. */
function named(title: string): string {
    const t = (title || '').trim();
    return t.length > 80 ? `${t.slice(0, 79)}…` : t;
}

/** A figure (whole hundredths) as a notice writes it, in English (formatHundredths). */
const beans = (c: number) => formatHundredths(c, 'en');

/** The memo of a closed account's share moved to the Commons: it names nobody (the row names the project). */
export const CLOSED_ACCOUNT_PLEDGE_MEMO = 'Pledge from a closed account, returned to the Commons';

/**
 * A closed account's share of a project's pledges, out of its escrow into the Commons (A CLOSED ACCOUNT above): one row,
 * naming the project and nobody. Inside the caller's conservingTransaction; throws when the ledger refuses, which unwinds
 * it. The return below and the leader's cancel (db.ts deleteCrowdfundProject, through the hook state-engine registers)
 * both send a closed account's share this way.
 */
export function closedPledgeToCommons(hooks: Pick<UnfundedPledgeHooks, 'moveToCommons'>, escrow: string, projectId: string, amount: number): void {
    const txn = hooks.moveToCommons(escrow, amount, CLOSED_ACCOUNT_PLEDGE_MEMO);
    if (!txn) throw new Error(`the ledger refused to move ${amount} of a closed account's pledge to the Commons`);
    db.prepare('UPDATE transactions SET project_id = ? WHERE id = ?').run(projectId, txn.id);
}

interface Notice { to: string; title: string; body: string; id: string | null }

/** Each project left for the operator, by what was logged for it: once a process, as the tick runs every minute. */
const logged = new Map<string, string>();
let loggedBeansOff = false;

function leaveForOperator(projectId: string, line: string): void {
    if (logged.get(projectId) === line) return;
    logged.set(projectId, line);
    console.error(`[Pledges] LEFT FOR THE OPERATOR: ${line}`);
}

/**
 * Give the backers of every unfunded project whose pledges are due back their Beans, and tell them and its leader. On a main
 * server, from its minute tick (state-engine.ts returnUnfundedProjectPledges). Never throws: a project whose return the
 * ledger refuses is rolled back and logged, and the next is tried.
 */
export function returnUnfundedPledges(hooks: UnfundedPledgeHooks, now: number = Date.now()): { returned: number; left: number } {
    if (getNodeRole() === 'backup') return { returned: 0, left: 0 };
    let due: UnfundedProjectDue[];
    try {
        due = findUnfundedProjectsDue(now);
    } catch (e) {
        console.warn('[Pledges] Could not look for unfunded projects whose pledges are due back:', e);
        return { returned: 0, left: 0 };
    }
    if (due.length === 0) return { returned: 0, left: 0 };
    if (!getProfileSwitches().beans) {
        if (!loggedBeansOff) {
            loggedBeansOff = true;
            console.warn(`[Pledges] ${due.length} unfunded project(s) have pledges due back to their backers; Beans are switched off here, so they stay where they are.`);
        }
        return { returned: 0, left: due.length };
    }

    let returned = 0;
    let left = 0;
    for (const s of due) {
        if (!s.ok) {
            left++;
            leaveForOperator(s.projectId, `${s.escrow} (project ${s.projectId}, ended ${s.deadline}) holds ${formatHundredths(s.held, 'en')} Beans of pledges due back, not returned: ${s.reason}.`);
            continue;
        }
        if (returnOne(hooks, s)) returned++;
        else left++;
    }
    return { returned, left };
}

function returnOne(hooks: UnfundedPledgeHooks, s: UnfundedProjectDue & { ok: true; returns: StrandedPledgeReturn[]; toCommons?: StrandedPledgeReturn[] }): boolean {
    const project = named(s.title);
    const total = s.returns.reduce((sum, o) => sum + o.amount_c, 0);
    const toCommons = s.toCommons ?? [];
    const toCommonsTotal = toCommons.reduce((sum, o) => sum + o.amount_c, 0);
    const memo = `Pledge returned: "${project}" didn't reach its goal by its end date`;
    const data = { kind: 'pledges_returned', enterprise: s.projectId };
    // The leader hears it once, in their own words, whether or not they backed it too.
    const backers = s.returns.map((o) => o.backer).filter((pk) => pk !== s.leader);
    const backerTitle = tr('Your pledge came back');
    const backerBody = tr('"{project}" didn\'t reach its goal by its end date, so the Beans you pledged to it went back to you.', { project });
    const leaderTitle = tr('Pledges went back to their backers');
    const leaderBody = trn(s.returns.length,
        '"{project}" didn\'t reach its goal by its end date, so the pledge of its {n} backer went back to them: {amount}.',
        '"{project}" didn\'t reach its goal by its end date, so the pledges of its {n} backers went back to them: {amount} in all.',
        { project, amount: beansAmount(total) });

    let told: Notice[] = [];
    try {
        hooks.conservingTransaction(() => {
            for (const o of s.returns) {
                const txn = hooks.transfer(s.escrow, o.backer, o.amount_c, memo, 'escrow', true);
                if (!txn) throw new Error(`the ledger refused to return ${o.amount_c} to a backer`);
                // The row names the project, as the delete path's refunds and the stranded return's do: its history shows it went back.
                db.prepare('UPDATE transactions SET project_id = ? WHERE id = ?').run(s.projectId, txn.id);
            }
            // A closed account's share, to the Commons (A CLOSED ACCOUNT above): one row each, naming the project, not them.
            for (const o of toCommons) closedPledgeToCommons(hooks, s.escrow, s.projectId, o.amount_c);
            // An ACTIVE project's raised figure is what its escrow holds (pledgeToProject adds each pledge to both), and the escrow
            // has just paid all of it out: 0. Not the figure less `total`: SQLite adds the pledges up in the order they came and
            // this adds them up backer by backer, so for amounts not exact in binary (0.1, 0.3, 0.2, 0.6, 0.7) the difference was
            // 2.2e-16, which the leader's update read as pledges received and the page as Beans held. Review of #2525.
            db.prepare('UPDATE projects SET current_amount_c = 0 WHERE id = ?').run(s.projectId);
            // Kept with the money: a crash after the commit still leaves every one of them to read.
            told = [
                ...backers.map((to) => ({ to, title: backerTitle, body: backerBody, id: keepNotice(to, backerTitle, backerBody, data) })),
                // Only when a backer was paid: the notice counts them. A project all of whose backers closed their accounts
                // tells nobody (its page still says its Beans went back).
                ...(s.leader && s.returns.length > 0 ? [{ to: s.leader, title: leaderTitle, body: leaderBody, id: keepNotice(s.leader, leaderTitle, leaderBody, data) }] : []),
            ];
        });
    } catch (e: any) {
        leaveForOperator(s.projectId, `returning the pledges held in ${s.escrow} (project ${s.projectId}) failed and was rolled back: ${e?.message || e}`);
        return false;
    }
    logged.delete(s.projectId);
    console.log(`[Pledges] Returned the pledges held for project ${s.projectId}, which didn't reach its goal by its end date (${s.deadline}): `
        + `${s.returns.length} backer(s), ${beans(total)} Beans`
        + (toCommons.length > 0 ? `; ${toCommons.length} closed account(s)' ${beans(toCommonsTotal)} Beans to the Commons.` : '.'));
    tell(hooks, told, data);
    try {
        hooks.broadcast({ type: 'project_updated', project: getCrowdfundProject(s.projectId) });
    } catch (e: any) {
        console.warn('[Pledges] Could not announce the project after its return:', e?.message || e);
    }
    return true;
}

/** Live to each member's own sockets, with their kept copy's id, then one push for each wording to all who have it. */
function tell(hooks: Pick<UnfundedPledgeHooks, 'broadcast' | 'dispatchPushNotification'>, notices: Notice[], data: Record<string, unknown>): void {
    for (const n of notices) {
        try {
            hooks.broadcast({ type: 'system_announcement', title: n.title, body: n.body, severity: 'info', ...data, ...(n.id ? { noticeId: n.id } : {}) }, [n.to]);
        } catch (e: any) {
            console.warn('[Pledges] A live notice failed:', e?.message || e);
        }
    }
    const byWords = new Map<string, Notice[]>();
    for (const n of notices) {
        const key = `${n.title}\n${n.body}`;
        byWords.set(key, [...(byWords.get(key) ?? []), n]);
    }
    for (const group of byWords.values()) {
        try {
            // Each push notice names its member's kept copy: the alert acknowledged takes the bell's row off, and the other way round.
            hooks.dispatchPushNotification(group.map((n) => n.to), 'SYSTEM', group[0].title, group[0].body, data, 'escrow', 'community.notice',
                false, keptNoticeDetails(group));
        } catch (e: any) {
            console.warn('[Pledges] A push failed:', e?.message || e);
        }
    }
}

/** A project's end date as pledgeToProject and the return read it, or null for none: read it before a change to compare after. */
export function projectEndDate(projectId: string): string | null {
    const p = db.prepare(`${PROJECT_SQL} WHERE p.id = ?`).get(projectId) as ProjectRow | undefined;
    return p?.deadline ?? null;
}

/** How soon a backer told that a project's end date moved (or was taken off) can be told the same again. */
const END_DATE_TOLD_EVERY_MS = 24 * 60 * 60 * 1000;

/** Whether a member has a kept notice, from `since` on, that this project's end date moved ('moved') or was taken off ('off'). */
function toldOfEndDateSince(recipient: string, projectId: string, endDate: 'moved' | 'off', since: string): boolean {
    return !!db.prepare(`SELECT 1 FROM moderation_notices WHERE recipient = ? AND created_at >= ?
                           AND CASE WHEN json_valid(data) THEN json_extract(data, '$.kind') = 'project_end_date_moved'
                               AND json_extract(data, '$.enterprise') = ? AND json_extract(data, '$.endDate') = ? ELSE 0 END
                         LIMIT 1`).get(recipient, since, projectId, endDate);
}

/**
 * The leader moved a project's end date (POST /api/crowdfund/projects/update), `before` being the one it had. When that end
 * date was over and its pledges still held, in the week before they would go back, each backer is told, and nothing goes back
 * on the old day: the return reads the new one. Not `actor`, who moved it. Before its end date is over a move is an ordinary
 * edit, and nobody is told. A backer is told the same (moved, or taken off) once a day at most. Returns how many it told.
 * Never throws.
 */
export function noticeEndDateMoved(
    hooks: Pick<UnfundedPledgeHooks, 'broadcast' | 'dispatchPushNotification'>, projectId: string, before: string | null, actor: string | null,
    now: number = Date.now(),
): number {
    try {
        if (getNodeRole() === 'backup') return 0;
        const p = db.prepare(`${PROJECT_SQL} WHERE p.id = ?`).get(projectId) as ProjectRow | undefined;
        if (!p || p.status !== 'ACTIVE' || (p.deadline ?? null) === (before ?? null)) return 0;
        if (!isPastDeadline(before, now) || !(Number(p.balance_c) > 0)) return 0;
        const owed = owedFromProjectEscrow(p.id, p.title ?? '', p.status, Number(p.balance_c));
        if (!owed.ok) {
            console.warn(`[Pledges] The end date of project ${projectId} moved, but who holds its pledges can't be worked out, so nobody was told: ${owed.reason}.`);
            return 0;
        }
        const project = named(p.title ?? '');
        const endDate = p.deadline ? 'moved' : 'off';
        const title = tr('A project you backed changed its end date');
        const body = p.deadline
            ? tr('"{project}" didn\'t reach its goal by its end date, and its leader has moved the date. Your pledge stays with it: if the goal isn\'t reached by the new date, your Beans go back to you a week after it.', { project })
            : tr('"{project}" didn\'t reach its goal by its end date, and its leader has taken the end date off. Your pledge stays with it until the goal is reached or the project is cancelled.', { project });
        const data = { kind: 'project_end_date_moved', enterprise: projectId, endDate };
        // Once a day: the notice names no date, so another the same day only repeats it, and the page names the new one.
        // Without this a leader who kept moving an end date that was over, to another over or a moment from over (the route
        // takes a date back to 36 hours ago), told every backer again at each request, and each copy kept pushed one of
        // their other notices out (kept-notices.ts KEPT_NOTICES.perMember). Review of #2525.
        const since = new Date(now - END_DATE_TOLD_EVERY_MS).toISOString();
        // Not a closed account (its share goes to the Commons when the pledges go back).
        const backers = [...new Set(owed.returns.map((o) => o.backer))]
            .filter((pk) => pk !== actor && !isClosedAccount(pk) && !toldOfEndDateSince(pk, projectId, endDate, since));
        const told = backers.map((to) => ({ to, title, body, id: keepNotice(to, title, body, data, now) }));
        tell(hooks, told, data);
        return told.length;
    } catch (e: any) {
        console.warn(`[Pledges] Could not tell the backers of project ${projectId} that its end date moved:`, e?.message || e);
        return 0;
    }
}

/**
 * When the node gave a project's backers their Beans back for its present end date, for its page (GET /api/treasury/:id):
 * the latest row out of its escrow to anyone but its enterprise, at or after that end date's return (pledgeReturnAt: the end
 * date + 7 days, when this return first runs for it). Only this return writes such a row for a project still ACTIVE (one
 * that reached its goal is FUNDED, and the leader's cancel deletes the project). Null when it hasn't, and again once its end
 * date moves, even to the return's own day, until the new one has its own (review of #2525: against the end date itself, a
 * move to that day kept "went back" on a page taking pledges again).
 */
export function pledgesReturnedAt(projectId: string): string | null {
    const p = db.prepare(`${PROJECT_SQL} WHERE p.id = ?`).get(projectId) as ProjectRow | undefined;
    if (!p || p.status !== 'ACTIVE' || !p.deadline) return null;
    const at = (db.prepare('SELECT MAX(timestamp) AS at FROM transactions WHERE from_pubkey = ? AND project_id = ? AND to_pubkey != ?')
        .get(`escrow_${projectId}`, projectId, p.enterprise) as { at: string | null } | undefined)?.at ?? null;
    if (!at) return null;
    const atMs = Date.parse(at);
    const dueMs = pledgeReturnAt(p.deadline);
    return Number.isFinite(atMs) && Number.isFinite(dueMs) && atMs >= dueMs ? at : null;
}
