/**
 * Clean-up by burst (global two-doors design §4.4, slice S9): from one account, the moderators see the others that joined
 * through the open door from the same connection within a day of it, and hide all their posts, or remove them, together.
 * A spam wave from one network is then undone in one action instead of one post at a time.
 *
 * ## "The same connection within a day", and all anyone is shown of it
 *
 * The door gives each join a connection label (`open_joins.join_cohort`, engine/open-join.ts joinCohortFor): a random
 * label shared by the joins from one internet address (an IPv6 /64) within a day of the first of them. Never the address,
 * and not derived from it. A burst is the accounts that share one. Nothing here reads the address hash, and no answer
 * carries the label or anything about the network: only which accounts share one, which the screens say as "joined from
 * the same connection within a day". A member who deleted their own account has no label any more (releaseOpenJoin), so
 * they are in nobody's burst; a member who came by invite, or joined before labels, has none either.
 *
 * ## Who
 *
 * It exists where the door does (`openJoin`, the global profile's): elsewhere every route answers 404 to whoever signs
 * in to Settings, so a local community has none of it. Owners, admins and moderators see a burst, hide its posts and
 * undo a hide. A moderator, whose screen is the reports and nothing else, sees
 * the burst of an account with an open report filed by someone else (about them, or one of their posts: a report on a
 * post is about its author, never the member a reporter named) or of one in a burst the digest lists
 * (`BURST.digestMinAccounts` or more, the first of them in the last `BURST.digestDays` days); owners and admins see any
 * account's, as they see the members. Removing is the removal there already is (state-engine adminPruneUser, the caller's
 * `prune`), with its rules: owners and admins only, as for one member; the removed key is refused from then on, and the
 * sign-in it joined with can't join again (engine/open-join.ts openJoinTaken keeps the row of a removed member).
 *
 * ## The guard: one click can't take out a real crowd
 *
 * A carrier's shared address can put real people in one burst. So an action names exactly the accounts it acts on and
 * says how many (`count`), and the screens show each one's standing before asking. Every account named must be in the
 * burst and still here; none may hold a node role (which also keeps out whoever is acting: they hold one, or act with the
 * password and are no account). An established account (standing `BURST.establishedStanding` or more:
 * engine/auto-moderation.ts standingParts) is named only with `includeEstablished`, which the screens send only after
 * saying so. Its standing counts a post hidden for review as kept, so a hide never makes an established account
 * removable without that. A refusal does nothing at all. An account that joined after the list was read is never
 * reached: it was not named.
 *
 * ## A hide, and its undo
 *
 * A hide sets `posts.hidden_by_reports_at`, one stamp for the whole action, on every post of the named accounts that is
 * not already hidden or cancelled: the hidden-for-review state reports put a post in, so everything that keeps such a post
 * from everyone but its author and the moderators applies (the listings, search, the map, the feed, a standby's copy),
 * and a moderator can still restore or remove each one as it is. Each author is told once, without why or by whom. The
 * action is recorded (`burst_actions`, `burst_action_posts`), and every socket hears one doorbell for it, never one per
 * post. Its undo un-hides each of its posts that still carries its stamp, unless reports from enough independent circles
 * would hide it now, weighed with the whole hide undone (engine/auto-moderation.ts hideTally), and tells each author once. A post restored, removed, re-hidden or taken down by an assistant (engine/agent-takedowns.ts) meanwhile is left as it is; a takedown put back returns this hide's stamp, and the undo reaches the post again. The record is this
 * server's (a standby never copies it): after a take-over the posts stay hidden, and are restored one at a time. Records
 * go after `BURST.keepActionsDays` days, and a member who deletes their own account, and so their label, leaves them
 * (`forgetBurstActionsOf`).
 *
 * Forum posts too (the forum's slice F2; DESIGN-forums-fable.md §5, "forum posts included"): a hide sets
 * `forum_posts.hidden_by_reports_at` with the same stamp on every forum post of theirs still up and not hidden, recorded in
 * `burst_action_forum_posts`, counted in the action's posts and the author's notice. Its undo shows each again that still
 * carries the stamp, unless reports would hide it now (forumHideTally), in one pass: a forum post adds nothing to standing,
 * so showing one moves no other's bar.
 *
 * ## The digest
 *
 * `burstDigest`: one line per recent burst of `BURST.digestMinAccounts` or more (how many, how many are still here, how
 * many were removed or reported, how many of their posts are hidden), and one per action taken in the last
 * `BURST.keepActionsDays` days. The moderators' signal; it refuses nobody.
 */
import crypto from 'node:crypto';
import { db } from '../db/db.js';
import { getProfileSwitches } from '../config/node-profile.js';
import { provenKeySpelling } from './member-key.js';
import { bumpActivityVersion, bumpPostsVersion } from './versions.js';
import { forumHideTally, hideTally, standingParts } from './auto-moderation.js';
import { notifyPostsBack, notifyPostsHiddenForReview, type ModerationNoticeCallbacks } from './moderation-notices.js';
import { word } from '@beanpool/core';

const DAY_MS = 24 * 60 * 60 * 1000;
const iso = (ms: number) => new Date(ms).toISOString();

export const BURST = {
    /**
     * Standing (points: engine/auto-moderation.ts, a post hidden for review counted as kept) from which an account is
     * established: a month as a member, or a week and kept posts.
     */
    establishedStanding: 4,
    /** The digest lists a burst of at least this many accounts... */
    digestMinAccounts: 5,
    /** ...whose first join was within this many days. */
    digestDays: 7,
    /** The most bursts the digest lists, newest first. */
    digestMaxLines: 50,
    /** One action names at most this many accounts. */
    maxAccountsPerAction: 500,
    /** An action's record (and so a hide's undo) is kept this long. */
    keepActionsDays: 30,
    /** An undo weighs its posts at most this many rounds (undoBurstHide says why there is a bound, and what then). */
    undoMaxRounds: 25,
} as const;

/** Where the door labels joins. Everywhere else every burst route is 404. */
export function burstCleanupOn(): boolean {
    return getProfileSwitches().openJoin;
}

export type BurstActorRole = 'owner' | 'admin' | 'moderator';

export interface BurstAccount {
    publicKey: string;
    callsign: string | null;
    /** When they joined through the door. */
    joinedAt: string;
    status: 'active' | 'suspended' | 'removed';
    standing: number;
    standingParts: { weeks: number; keptPosts: number; dealPartners: number };
    /** Standing BURST.establishedStanding or more: an action names them only with `includeEstablished`. */
    established: boolean;
    /** Their posts up for everyone (not hidden, not cancelled). */
    postsUp: number;
    /** Their posts hidden for review, by reports or a moderator. */
    postsHidden: number;
    /** Open reports about them or one of their posts. */
    openReports: number;
    /** They hold a node role (owner, admin, moderator): never named in an action. */
    holdsRole: boolean;
}

export interface Burst {
    account: BurstAccount;
    /** False for a member who came another way (an invite, the genesis) or joined before the door labelled joins. */
    joinedThroughDoor: boolean;
    /** The rest of the burst still here (active or suspended), oldest join first. */
    others: BurstAccount[];
    /** How many of the rest were removed. */
    removedAlready: number;
}

interface JoinRow { member_pubkey: string; joined_at: string; callsign: string | null; status: string | null }

/** An admin's suspension writes 'disabled', a report's (state-engine actionReport) 'suspended': both are suspended. */
const statusWord = (s: string | null): BurstAccount['status'] =>
    (s === 'pruned' ? 'removed' : s === 'disabled' || s === 'suspended' ? 'suspended' : 'active');

function labelOf(pubkey: string): string | null {
    return (db.prepare('SELECT join_cohort FROM open_joins WHERE member_pubkey = ?').get(pubkey) as { join_cohort: string | null } | undefined)?.join_cohort ?? null;
}

function burstRows(label: string): JoinRow[] {
    return db.prepare(`
        SELECT oj.member_pubkey, oj.joined_at, m.callsign, m.status
          FROM open_joins oj JOIN members m ON m.public_key = oj.member_pubkey
         WHERE oj.join_cohort = ?
         ORDER BY oj.joined_at, oj.member_pubkey
    `).all(label) as JoinRow[];
}

const OPEN_REPORT = "(ar.status = 'pending' OR ar.status IS NULL)";

/**
 * Open reports about this member: about them (no post), or about a post they wrote. A report on someone else's post
 * that names them is not one: a report on a post is about its author, whatever key the reporter sent (POST /api/reports
 * sets it from the post now; one filed before may name anyone). `notBy`: leave out the reports this key filed, so a
 * moderator's own report never opens a group to them.
 */
function openReportsOn(pubkey: string, notBy: string | null = null): number {
    return (db.prepare(`
        SELECT COUNT(*) AS c FROM abuse_reports ar
         WHERE ${OPEN_REPORT}
           AND ar.reporter_pubkey IS NOT ?
           AND (((ar.target_post_id IS NULL OR ar.target_pulse_item_id IS NOT NULL) AND ar.target_pubkey = ?)
                OR (ar.target_pulse_item_id IS NULL AND ar.target_post_id IN (SELECT id FROM posts WHERE author_pubkey = ?)))
    `).get(notBy, pubkey, pubkey) as { c: number }).c;
}

export function holdsRole(pubkey: string): boolean {
    return !!db.prepare('SELECT 1 FROM node_roles WHERE member_pubkey = ? UNION ALL SELECT 1 FROM suspended_node_roles WHERE member_pubkey = ? LIMIT 1')
        .get(pubkey, pubkey);
}

function describe(row: JoinRow, now: number): BurstAccount {
    const pk = row.member_pubkey;
    // A post hidden for review counts as kept here: hiding an account's posts must not lower the bar that guards it.
    const parts = standingParts(pk, now, { hiddenCountsAsKept: true });
    const posts = db.prepare(`
        SELECT COALESCE(SUM(CASE WHEN hidden_by_reports_at IS NULL THEN 1 ELSE 0 END), 0) AS up,
               COALESCE(SUM(CASE WHEN hidden_by_reports_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS hidden
          FROM posts WHERE author_pubkey = ? AND origin_node IS NULL AND status != 'cancelled'
    `).get(pk) as { up: number; hidden: number };
    return {
        publicKey: pk,
        callsign: row.callsign,
        joinedAt: row.joined_at,
        status: statusWord(row.status),
        standing: parts.total,
        standingParts: { weeks: parts.weeks, keptPosts: parts.keptPosts, dealPartners: parts.dealPartners },
        established: parts.total >= BURST.establishedStanding,
        postsUp: posts.up,
        postsHidden: posts.hidden,
        openReports: openReportsOn(pk),
        holdsRole: holdsRole(pk),
    };
}

/** The member's row, for an account the door has no record of. */
function memberRow(pubkey: string): JoinRow | null {
    const m = db.prepare('SELECT public_key, callsign, status, joined_at FROM members WHERE public_key = ? AND COALESCE(is_treasury, 0) = 0 AND COALESCE(is_visitor, 0) = 0')
        .get(pubkey) as { public_key: string; callsign: string | null; status: string | null; joined_at: string | null } | undefined;
    return m ? { member_pubkey: m.public_key, joined_at: m.joined_at ?? '', callsign: m.callsign, status: m.status } : null;
}

/** Whether this key is a member's row here (any status), not an enterprise's or a visitor's: an account a burst opens from. */
export function isBurstAccount(pubkey: string): boolean {
    return memberRow(pubkey) !== null;
}

/** A key as the member table spells it, or null when it is no key. */
export function burstKey(raw: unknown): string | null {
    return provenKeySpelling(raw);
}

/** The burst of this member, or null when the key is no member here. */
export function readBurst(pubkey: string, now: number = Date.now()): Burst | null {
    const self = memberRow(pubkey);
    if (!self) return null;
    const label = labelOf(pubkey);
    if (!label) return { account: describe(self, now), joinedThroughDoor: false, others: [], removedAlready: 0 };
    const rows = burstRows(label);
    const mine = rows.find(r => r.member_pubkey === pubkey) ?? self;
    const rest = rows.filter(r => r.member_pubkey !== pubkey);
    return {
        account: describe(mine, now),
        joinedThroughDoor: true,
        others: rest.filter(r => r.status !== 'pruned').map(r => describe(r, now)),
        removedAlready: rest.filter(r => r.status === 'pruned').length,
    };
}

/** Whether the digest lists this burst: enough accounts, the first of them recently. */
function listedInDigest(rows: { joined_at: string }[], now: number): boolean {
    if (rows.length < BURST.digestMinAccounts) return false;
    const first = Math.min(...rows.map(r => Date.parse(r.joined_at)).filter(Number.isFinite));
    return Number.isFinite(first) && first >= now - BURST.digestDays * DAY_MS;
}

/**
 * Whether a moderator may open this account's burst: one with an open report about them or one of their posts, filed by
 * someone other than this moderator (`actor`, their member key), or one in a burst the digest lists. Owners and admins
 * may open any. A moderator with a second account can still file one: this limit leaves a record (the report names its
 * reporter), it is not a wall.
 */
export function moderatorMayOpen(pubkey: string, actor: string | null, now: number = Date.now()): boolean {
    if (openReportsOn(pubkey, actor) > 0) return true;
    const label = labelOf(pubkey);
    return !!label && listedInDigest(burstRows(label), now);
}

export interface BurstSelectionInput {
    members?: unknown;
    count?: unknown;
    includeEstablished?: unknown;
}

export type BurstRefusal = { ok: false; status: number; code: string; error: string; established?: string[] };
export type BurstSelection = { ok: true; keys: string[] } | BurstRefusal;

const refuse = (status: number, code: string, error: string, extra: { established?: string[] } = {}): BurstRefusal =>
    ({ ok: false, status, code, error, ...extra });

/**
 * The guard (the file header): the accounts an action may act on, exactly as named, or why not. Reads the burst as it is
 * now, so a list read earlier can't reach an account that has since joined or been removed.
 */
export function checkBurstSelection(anchor: string, input: BurstSelectionInput, now: number = Date.now()): BurstSelection {
    const raw = input?.members;
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > BURST.maxAccountsPerAction) {
        return refuse(400, 'bad_selection', `Name the accounts to act on: between 1 and ${BURST.maxAccountsPerAction} of them.`);
    }
    const keys = raw.map(burstKey);
    if (keys.some(k => k === null)) return refuse(400, 'bad_selection', 'Each account is named by its key.');
    if (new Set(keys).size !== keys.length) return refuse(400, 'bad_selection', 'An account is named more than once.');
    if (input.count !== keys.length) {
        return refuse(400, 'bad_selection', `Say how many accounts this acts on: ${keys.length} are named.`);
    }
    const burst = readBurst(anchor, now);
    const inBurst = new Map<string, BurstAccount>();
    if (burst?.joinedThroughDoor) {
        for (const a of [burst.account, ...burst.others]) if (a.status !== 'removed') inBurst.set(a.publicKey, a);
    }
    const chosen = keys as string[];
    if (chosen.some(k => !inBurst.has(k))) {
        return refuse(409, 'not_in_burst', 'Some of these accounts did not join from the same connection within a day as this one, or were removed since. Load the list again.');
    }
    if (chosen.some(k => inBurst.get(k)!.holdsRole)) {
        return refuse(403, 'holds_role', 'One of these accounts holds a role here (owner, admin or moderator). Take the role away first, or leave them out.');
    }
    const established = chosen.filter(k => inBurst.get(k)!.established);
    if (established.length > 0 && input.includeEstablished !== true) {
        return refuse(409, 'established', `${established.length === 1 ? 'One of these accounts is' : `${established.length} of these accounts are`} established here (standing ${BURST.establishedStanding} or more). Check them, and confirm you mean them too.`, { established });
    }
    return { ok: true, keys: chosen };
}

export interface BurstActionSummary { id: string; kind: 'hide' | 'remove'; accounts: number; posts: number }

function pruneOldActions(now: number): void {
    const cutoff = iso(now - BURST.keepActionsDays * DAY_MS);
    db.transaction(() => {
        db.prepare('DELETE FROM burst_action_posts WHERE action_id IN (SELECT id FROM burst_actions WHERE at < ?)').run(cutoff);
        db.prepare('DELETE FROM burst_action_forum_posts WHERE action_id IN (SELECT id FROM burst_actions WHERE at < ?)').run(cutoff);
        db.prepare('DELETE FROM burst_actions WHERE at < ?').run(cutoff);
    })();
}

/**
 * Hidden (`post_removed`) or visible again (`post_updated`): every copy anyone holds has to change. One bare doorbell
 * for the whole action, to every socket, never one per post (state-engine ringListingDoorbell's rule, which can't be used
 * as is: it skips the member-feed sockets). Each app reads the listings again on it (a frame with no id or post is no
 * listing, @beanpool/core livePostChange), and its catch-up sync gets what it may see: the author and the moderators the
 * posts, everyone else their absence. The versions move first, so that read is never answered 304.
 */
function announce(cb: ModerationNoticeCallbacks, type: 'post_removed' | 'post_updated', posts: number): void {
    if (posts === 0) return;
    bumpPostsVersion();
    bumpActivityVersion();
    try { cb.broadcast({ type }); } catch (e: any) { console.warn('[Burst] Doorbell failed:', e?.message || e); }
}

/**
 * Hide every post of these accounts (already checked: `checkBurstSelection`) that is not hidden or cancelled, in one
 * action with one stamp, and tell each author once.
 */
export function hideBurstPosts(cb: ModerationNoticeCallbacks, anchor: string, keys: string[], byRole: BurstActorRole, now: number = Date.now()): BurstActionSummary {
    pruneOldActions(now);
    const at = iso(now);
    const id = crypto.randomUUID();
    const hidden: { id: string; author: string }[] = [];
    db.transaction(() => {
        const select = db.prepare(`SELECT id FROM posts
                                    WHERE author_pubkey = ? AND origin_node IS NULL AND hidden_by_reports_at IS NULL AND status != 'cancelled'`);
        const hide = db.prepare('UPDATE posts SET hidden_by_reports_at = ?, updated_at = ? WHERE id = ? AND hidden_by_reports_at IS NULL');
        const record = db.prepare('INSERT INTO burst_action_posts (action_id, post_id) VALUES (?, ?)');
        for (const author of keys) {
            for (const p of select.all(author) as { id: string }[]) {
                if (hide.run(at, at, p.id).changes === 0) continue;
                record.run(id, p.id);
                hidden.push({ id: p.id, author });
            }
        }
        // Their forum posts still up, with the same stamp; an opening post's topic is touched so every list's tag moves.
        const selectForum = db.prepare('SELECT id, topic_id, number FROM forum_posts WHERE writer_pubkey = ? AND removed_by IS NULL AND hidden_by_reports_at IS NULL');
        const hideForum = db.prepare('UPDATE forum_posts SET hidden_by_reports_at = ? WHERE id = ? AND hidden_by_reports_at IS NULL');
        const recordForum = db.prepare('INSERT INTO burst_action_forum_posts (action_id, post_id) VALUES (?, ?)');
        const touchTopic = db.prepare('UPDATE forum_topics SET updated_at = ? WHERE id = ?');
        for (const author of keys) {
            for (const p of selectForum.all(author) as { id: string; topic_id: string; number: number }[]) {
                if (hideForum.run(at, p.id).changes === 0) continue;
                recordForum.run(id, p.id);
                if (p.number === 1) touchTopic.run(at, p.topic_id);
                hidden.push({ id: p.id, author });
            }
        }
        db.prepare('INSERT INTO burst_actions (id, kind, at, by_role, anchor_pubkey, accounts, posts) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(id, 'hide', at, byRole, anchor, keys.length, hidden.length);
    })();
    announce(cb, 'post_removed', hidden.length);
    const perAuthor = new Map<string, number>();
    for (const h of hidden) perAuthor.set(h.author, (perAuthor.get(h.author) ?? 0) + 1);
    for (const [author, n] of perAuthor) notifyPostsHiddenForReview(cb, author, n);
    console.log(`🛡️ Burst hide ${id}: ${hidden.length} post(s) of ${keys.length} account(s) that joined from one connection within a day, by a ${byRole}.`);
    return { id, kind: 'hide', accounts: keys.length, posts: hidden.length };
}

export type UndoOutcome =
    | { ok: true; restored: number; keptHidden: number }
    | { ok: false; status: number; code: string; error: string };

/**
 * Undo a hide: un-hide each post it hid that still carries its stamp, unless reports would hide it now (engine/
 * auto-moderation.ts hideTally, enough independent circles), and tell each author once. A post restored, removed or
 * hidden again on its own since is left alone.
 *
 * "Would hide it now" is weighed first as if the whole hide were undone: every post of the action is un-hidden, so an
 * author's other posts count as kept in their standing, as they did before the hide. Then rounds: each round weighs
 * EVERY post of the action that has an open report against the posts as the last round left them, all against the same
 * state, so the order they are weighed in changes nothing; a post reports would hide goes back, with the action's stamp,
 * and one they no longer would comes up again. It ends at the first round that changes nothing, where every post is as
 * hideTally weighs it right after. Both directions matter: a post going back lowers its author's standing, which lowers
 * the bar for their other posts (one more may go back), and also makes that author's own reports count for less, or
 * not at all once it puts them back on probation (one they reported may come up again).
 *
 * Does it end? Not of itself: because of that second effect, a ring of members who reported each other's posts, all
 * in the action, could flip back and forth for ever. So it stops after BURST.undoMaxRounds rounds; then a post hidden in
 * either of the last two rounds stays hidden, with its reports open in the moderators' queue as the hide left it, for a
 * moderator to restore or remove. Everything else settles in two or three rounds.
 *
 * All in one transaction, so nobody ever reads the posts in between, and a post that goes back gets its own
 * `updated_at` back too: it ends exactly as it was before the undo.
 */
export function undoBurstHide(cb: ModerationNoticeCallbacks, actionId: string, now: number = Date.now()): UndoOutcome {
    pruneOldActions(now);
    const action = db.prepare('SELECT id, kind, at, undone_at FROM burst_actions WHERE id = ?').get(actionId) as
        { id: string; kind: string; at: string; undone_at: string | null } | undefined;
    if (!action) return { ok: false, status: 404, code: 'not_found', error: word('There is no such action here (an action is kept for 30 days).') };
    if (action.kind !== 'hide') return { ok: false, status: 409, code: 'not_a_hide', error: word('Only a hide can be undone. A removal stays.') };
    if (action.undone_at) return { ok: false, status: 409, code: 'already_undone', error: word('This hide was already undone.') };
    const reportsHide = getProfileSwitches().autoHideReports;
    const back: { id: string; author: string | null; live: boolean }[] = [];
    let keptHidden = 0;
    const at = iso(now);
    const done = db.transaction((): boolean => {
        // Claimed first, so two undos at once can't both run.
        if (db.prepare('UPDATE burst_actions SET undone_at = ? WHERE id = ? AND undone_at IS NULL').run(at, actionId).changes === 0) return false;
        const posts = db.prepare(`SELECT p.id, p.author_pubkey, p.active, p.status, p.updated_at, m.status AS author_status
                                    FROM burst_action_posts bp JOIN posts p ON p.id = bp.post_id
                                    LEFT JOIN members m ON m.public_key = p.author_pubkey
                                   WHERE bp.action_id = ? AND p.hidden_by_reports_at = ?
                                     AND NOT (p.removed_by_moderator_at IS NOT NULL AND p.active = 1 AND p.status != 'cancelled')`)
            .all(actionId, action.at) as { id: string; author_pubkey: string | null; active: number; status: string; updated_at: string | null; author_status: string | null }[];
        // Every post of the action un-hidden first. This write moves updated_at (schema.sql posts_touch_updated_at): the
        // posts that come back keep a new one below, the ones that go back get their old one back.
        const unhide = db.prepare('UPDATE posts SET hidden_by_reports_at = NULL WHERE id = ? AND hidden_by_reports_at = ?');
        const mine = posts.filter(p => unhide.run(p.id, action.at).changes > 0);
        // A post going back has the action's stamp and its own updated_at again, as it was before the undo: nothing about
        // it changed, so no phone, standby or board is sent it again or sees it lifted to the top of a feed sorted by
        // updated_at. Written explicitly, so the touch trigger (which fires only when updated_at is not written) leaves it.
        const rehide = db.prepare('UPDATE posts SET hidden_by_reports_at = ?, updated_at = ? WHERE id = ? AND hidden_by_reports_at IS NULL');
        // Only a post with an open report on it can be hidden by reports: the rest are never weighed.
        const reported = db.prepare(`SELECT 1 FROM abuse_reports WHERE target_post_id = ? AND target_pulse_item_id IS NULL
                                        AND (status = 'pending' OR status IS NULL) LIMIT 1`);
        const weighed = reportsHide ? mine.filter(p => !!reported.get(p.id)) : [];
        const reportsWouldHide = (postId: string) => { const t = hideTally(postId, now); return t.circles.length >= t.circlesNeeded; };
        let stays = new Set<string>();
        const settle = (next: Set<string>) => {
            for (const p of weighed) {
                if (next.has(p.id) && !stays.has(p.id)) rehide.run(action.at, p.updated_at, p.id);
                else if (!next.has(p.id) && stays.has(p.id)) unhide.run(p.id, action.at);
            }
            stays = next;
        };
        for (let round = 1; ; round++) {
            const next = new Set(weighed.filter(p => reportsWouldHide(p.id)).map(p => p.id));
            if (next.size === stays.size && [...next].every(id => stays.has(id))) break;
            if (round > BURST.undoMaxRounds) {
                settle(new Set([...stays, ...next]));
                console.warn(`[Burst] Undo of ${actionId} did not settle in ${BURST.undoMaxRounds} rounds: ${stays.size} post(s) stay hidden for a moderator.`);
                break;
            }
            settle(next);
        }
        keptHidden = stays.size;
        const touched = db.prepare('UPDATE posts SET updated_at = ? WHERE id = ?');
        for (const p of mine) {
            if (stays.has(p.id)) continue;
            touched.run(at, p.id);
            back.push({ id: p.id, author: p.author_status === 'pruned' ? null : p.author_pubkey, live: p.active === 1 && p.status !== 'cancelled' });
        }
        // Its forum posts that still carry its stamp: shown again, unless reports would hide one now (the header). Not one an
        // assistant took down since (engine/forum-takedowns.ts): that waits for a person, whose Put back weighs this undo then.
        const forumPosts = db.prepare(`SELECT fp.id, fp.topic_id, fp.number, fp.writer_pubkey, fp.removed_by, m.status AS author_status
                                         FROM burst_action_forum_posts bp JOIN forum_posts fp ON fp.id = bp.post_id
                                         LEFT JOIN members m ON m.public_key = fp.writer_pubkey
                                        WHERE bp.action_id = ? AND fp.hidden_by_reports_at = ? AND (fp.taken_down_at IS NULL OR fp.removed_by IS NOT NULL)`)
            .all(actionId, action.at) as { id: string; topic_id: string; number: number; writer_pubkey: string; removed_by: string | null; author_status: string | null }[];
        const reportedForum = db.prepare(`SELECT 1 FROM abuse_reports WHERE target_forum_post_id = ? AND (status = 'pending' OR status IS NULL) LIMIT 1`);
        const showForum = db.prepare('UPDATE forum_posts SET hidden_by_reports_at = NULL WHERE id = ? AND hidden_by_reports_at = ?');
        const touchTopic = db.prepare('UPDATE forum_topics SET updated_at = ? WHERE id = ?');
        for (const p of forumPosts) {
            if (reportsHide && reportedForum.get(p.id)) {
                const t = forumHideTally(p.id, now);
                if (t.circles.length >= t.circlesNeeded) { keptHidden++; continue; }
            }
            if (showForum.run(p.id, action.at).changes === 0) continue;
            if (p.number === 1) touchTopic.run(at, p.topic_id);
            back.push({ id: p.id, author: p.author_status === 'pruned' ? null : p.writer_pubkey, live: !p.removed_by });
        }
        return true;
    })();
    if (!done) return { ok: false, status: 409, code: 'already_undone', error: word('This hide was already undone.') };
    announce(cb, 'post_updated', back.length);
    const perAuthor = new Map<string, number>();
    for (const b of back) if (b.author && b.live) perAuthor.set(b.author, (perAuthor.get(b.author) ?? 0) + 1);
    for (const [author, n] of perAuthor) notifyPostsBack(cb, author, n);
    console.log(`🛡️ Burst hide ${actionId} undone: ${back.length} post(s) back, ${keptHidden} kept hidden by reports.`);
    return { ok: true, restored: back.length, keptHidden };
}

export interface BurstRemoval {
    action: BurstActionSummary;
    removed: number;
    /** Accounts the removal refused, each with why: the rest were removed. */
    failed: { publicKey: string; error: string }[];
}

/**
 * Remove these accounts (already checked: `checkBurstSelection`), each by `prune`, the removal there already is
 * (state-engine adminPruneUser with the authenticated actor), and record the action.
 */
export function removeBurst(prune: (pubkey: string) => void, anchor: string, keys: string[], byRole: BurstActorRole, now: number = Date.now()): BurstRemoval {
    pruneOldActions(now);
    let removed = 0;
    const failed: { publicKey: string; error: string }[] = [];
    for (const k of keys) {
        try { prune(k); removed++; } catch (e: any) { failed.push({ publicKey: k, error: e?.message || word('Could not remove this account') }); }
    }
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO burst_actions (id, kind, at, by_role, anchor_pubkey, accounts, posts) VALUES (?, ?, ?, ?, ?, ?, 0)')
        .run(id, 'remove', iso(now), byRole, anchor, removed);
    console.log(`🛡️ Burst removal ${id}: ${removed} account(s) that joined from one connection within a day removed by a ${byRole}${failed.length ? `, ${failed.length} refused` : ''}.`);
    return { action: { id, kind: 'remove', accounts: removed, posts: 0 }, removed, failed };
}

export interface BurstDigestLine {
    accounts: number;
    stillHere: number;
    removed: number;
    /** Accounts with an open report about them or one of their posts. */
    reported: number;
    postsHidden: number;
    firstJoinAt: string;
    lastJoinAt: string;
    /** The account to open it from: the first reported one still here, else the first still here; null when none is. */
    open: { publicKey: string; callsign: string | null } | null;
}

export interface BurstActionLine {
    id: string;
    kind: 'hide' | 'remove';
    at: string;
    by: BurstActorRole;
    accounts: number;
    posts: number;
    undoneAt: string | null;
    /** The account the burst was opened from, while it is a member here. */
    account: { publicKey: string; callsign: string | null } | null;
}

export interface BurstDigest {
    bursts: BurstDigestLine[];
    actions: BurstActionLine[];
    minAccounts: number;
    days: number;
}

/** The digest (the file header): recent bursts big enough to list, and the actions taken lately, newest first. */
export function burstDigest(now: number = Date.now()): BurstDigest {
    pruneOldActions(now);
    const since = iso(now - BURST.digestDays * DAY_MS);
    // A label spans at most a day, so every row of a burst whose first join is in the window joined after `since`.
    const labels = db.prepare(`
        SELECT join_cohort AS label FROM open_joins
         WHERE join_cohort IS NOT NULL AND joined_at >= ?
         GROUP BY join_cohort HAVING COUNT(*) >= ?
         ORDER BY MIN(joined_at) DESC LIMIT ?
    `).all(since, BURST.digestMinAccounts, BURST.digestMaxLines) as { label: string }[];
    const bursts: BurstDigestLine[] = [];
    for (const { label } of labels) {
        const rows = burstRows(label);
        if (!listedInDigest(rows, now)) continue;
        const here = rows.filter(r => r.status !== 'pruned');
        const reported = here.filter(r => openReportsOn(r.member_pubkey) > 0);
        const opener = reported[0] ?? here[0] ?? null;
        const postsHidden = here.length === 0 ? 0 : (db.prepare(`SELECT COUNT(*) AS c FROM posts
              WHERE author_pubkey IN (${here.map(() => '?').join(',')}) AND origin_node IS NULL AND hidden_by_reports_at IS NOT NULL AND status != 'cancelled'`)
            .get(...here.map(r => r.member_pubkey)) as { c: number }).c;
        bursts.push({
            accounts: rows.length,
            stillHere: here.length,
            removed: rows.length - here.length,
            reported: reported.length,
            postsHidden,
            firstJoinAt: rows[0].joined_at,
            lastJoinAt: rows[rows.length - 1].joined_at,
            open: opener ? { publicKey: opener.member_pubkey, callsign: opener.callsign } : null,
        });
    }
    const actions = (db.prepare(`
        SELECT a.id, a.kind, a.at, a.by_role, a.accounts, a.posts, a.undone_at, a.anchor_pubkey, m.callsign, m.status
          FROM burst_actions a LEFT JOIN members m ON m.public_key = a.anchor_pubkey
         ORDER BY a.at DESC, a.rowid DESC
    `).all() as { id: string; kind: 'hide' | 'remove'; at: string; by_role: BurstActorRole; accounts: number; posts: number; undone_at: string | null; anchor_pubkey: string | null; callsign: string | null; status: string | null }[])
        .map((a): BurstActionLine => ({
            id: a.id, kind: a.kind, at: a.at, by: a.by_role, accounts: a.accounts, posts: a.posts, undoneAt: a.undone_at,
            account: a.anchor_pubkey && a.status ? { publicKey: a.anchor_pubkey, callsign: a.callsign } : null,
        }));
    return { bursts, actions, minAccounts: BURST.digestMinAccounts, days: BURST.digestDays };
}

/**
 * A member deleting their own account, and with it their connection label (state-engine purgeMemberSelf, engine/open-join.ts
 * releaseOpenJoin), leaves every burst record: their posts go from the hides that hid them, and their key from any action
 * opened from them. Who joined alongside them is nobody's business now.
 */
export function forgetBurstActionsOf(publicKey: string): void {
    db.prepare('DELETE FROM burst_action_posts WHERE post_id IN (SELECT id FROM posts WHERE author_pubkey = ?)').run(publicKey);
    db.prepare('UPDATE burst_actions SET anchor_pubkey = NULL WHERE anchor_pubkey = ?').run(publicKey);
}
