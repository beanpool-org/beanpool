// A member's key replaced by a re-key (engine/member-wizards.ts completeRekey): every row that names the old key names the
// new one, on the main server when the re-key completes, and on its standby when the copy that carries it arrives.
//
// A leaf module (the database, the listing pushes' area map and the table of preferences, nothing else), so the standby's
// import (engine/sync.ts) and the re-key share one list.

import { UNNAMED_COPY_SQL } from '@beanpool/engine';
import { db, deletePlainRows } from '../db/db.js';
import { refreshMemberAreas } from './member-area.js';
import { rekeyedPreference } from './rekey-preferences.js';

// ── both ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Whether a table has an `updated_at` stamp, by table. The schema is fixed once the boot's migrations have run. */
const stamped = new Map<string, boolean>();
function hasStamp(table: string): boolean {
    let has = stamped.get(table);
    if (has === undefined) {
        has = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === 'updated_at');
        stamped.set(table, has);
    }
    return has;
}

/**
 * Every row that names the old key names the new one: the whole re-key but the old key's own `invalidated_keys` row,
 * the re-key's bookkeeping, and what the main server moves by rules of its own (the recovery copies, which it wraps
 * again; place watches, knocks, kept notices and block lists), each stamped there so a standby's copy carries the move.
 *
 * On the main server (`keepStamps: false`), inside completeRekey's conservingTransaction: each row is stamped as any
 * change is (the touch triggers, db/schema.sql), so a standby's next copy carries the move. `at` stamps the member's own
 * row and their open-door record. The one exception is a copy of an event (engine/event-copy.ts), which keeps its stamp
 * here too: see the posts, below.
 *
 * On a standby following its main server's re-key (`keepStamps: true`, {@link followReplicatedRekeys}), inside the
 * import's transaction: each moved row keeps the stamp it had. The main server's own rows, stamped by its move, come in
 * the same copy and win, with whatever else changed on them there. Stamped here with this server's clock, a row would
 * outrank every change the main server made to it before that time (a delta copy keeps the newer stamp), and the copy
 * would keep this one. The rows the main server does not stamp when it moves them (transactions, ratings, votes,
 * RSVPs, settlements, channels…) no copy ever sends again: the move here is the only one they get.
 *
 * Moves no Beans: `accounts` changes key, never balance, so conservation holds as it did.
 */
export function moveMemberKeyRows(oldKey: string, newKey: string, at: string, opts: { keepStamps: boolean }): void {
    const keepStamps = opts.keepStamps;
    /**
     * The rows of `table` that `cond` (SQL, the old key its one parameter) picks get `set` (SQL, the new key its one). Those
     * `keptAnyway` (SQL, no parameters) also picks keep their stamp on the main server too.
     */
    const rewrite = (table: string, set: string, cond: string, keptAnyway?: string): void => {
        const update = db.prepare(`UPDATE ${table} SET ${set} WHERE ${cond}`);
        const kept = keepStamps ? cond : keptAnyway ? `(${cond}) AND (${keptAnyway})` : null;
        if (!kept || !hasStamp(table)) {
            update.run(newKey, oldKey);
            return;
        }
        // The touch triggers stamp any row an UPDATE leaves `updated_at` alone on, so each stamp is put back after. An
        // UPDATE of `updated_at` to another value fires none of them (`WHEN NEW.updated_at IS OLD.updated_at`), and the
        // members one fires only for its listed columns, which `updated_at` is not.
        const before = db.prepare(`SELECT rowid AS r, updated_at AS u FROM ${table} WHERE ${kept}`).all(oldKey) as { r: number; u: string | null }[];
        update.run(newKey, oldKey);
        const restore = db.prepare(`UPDATE ${table} SET updated_at = ? WHERE rowid = ? AND updated_at IS NOT ?`);
        for (const b of before) restore.run(b.u, b.r, b.u);
    };
    /** `table.column` from the old key to the new, on the rows `where` (SQL, no parameters) also picks. */
    const move = (table: string, column: string, where?: string): void =>
        rewrite(table, `${column} = ?`, where ? `${column} = ? AND (${where})` : `${column} = ?`);

    // (a) members row itself - update primary key and restore active status, unless the member is
    // suspended ('disabled'): a new key does not lift a suspension
    if (keepStamps) {
        const stamp = (db.prepare('SELECT updated_at FROM members WHERE public_key = ?').get(oldKey) as { updated_at: string | null } | undefined)?.updated_at ?? null;
        db.prepare("UPDATE members SET public_key = ?, status = CASE WHEN status = 'disabled' THEN 'disabled' ELSE 'active' END WHERE public_key = ?").run(newKey, oldKey);
        db.prepare('UPDATE members SET updated_at = ? WHERE public_key = ?').run(stamp, newKey);
    } else {
        db.prepare("UPDATE members SET public_key = ?, status = CASE WHEN status = 'disabled' THEN 'disabled' ELSE 'active' END, updated_at = ? WHERE public_key = ?").run(newKey, at, oldKey);
    }
    // The member's area went with the row: once the transaction commits, the listing pushes' map (member-area.ts) has
    // it on the new key and nothing on the old, so the new phone hears the listings near it before any restart.
    refreshMemberAreas([oldKey, newKey]);

    // (a2) their avatar, out of the row (member_photos): it goes where the row goes. The row's avatar_ref names it, and
    // its URL is made under the new key.
    move('member_photos', 'public_key');

    // (b) members foreign keys (referrals)
    move('members', 'invited_by');

    // (c) accounts (ledger balance & epochs)
    move('accounts', 'public_key');

    // (d) transactions - preserve immutable cryptographic authorship
    move('transactions', 'from_pubkey');
    move('transactions', 'to_pubkey');
    // Note: auth_signer is left untouched because auth_signature was produced by the old key's private key

    // (e) marketplace_transactions
    move('marketplace_transactions', 'buyer_pubkey');
    move('marketplace_transactions', 'seller_pubkey');
    move('marketplace_transactions', 'dispute_resolved_by');

    // (f) posts. A copy of an event shows no author, and this move stamps a member's rows at one instant: a copy stamped with
    // them would read beside a listing that names them, with the same time to the millisecond (engine/event-copy.ts). So it
    // keeps its stamp, and no delta sends it again: a standby makes this same move itself (followReplicatedRekeys). One that
    // takes questions names them anyway, and its readers need the new key to write to.
    const movePost = (column: string): void => rewrite('posts', `${column} = ?`, `${column} = ?`, UNNAMED_COPY_SQL.replace(/\bp\./g, ''));
    movePost('author_pubkey');
    movePost('accepted_by');
    movePost('created_by');
    // Who may read a post addressed to one member, and who does a task (engine/posts.ts): left on the old key, the
    // member could read neither on the new one.
    movePost('target_pubkey');
    movePost('assigned_to');

    // (g) poll_votes
    move('poll_votes', 'voter_pubkey');
    move('event_rsvps', 'member_pubkey');
    // The host who let a member in (DESIGN-global-member-privacy-fable.md §2.4).
    move('event_rsvps', 'let_in_by');

    // (h) conversations & participants
    move('conversations', 'created_by');
    move('conversation_participants', 'public_key');

    // (i) messages, and what the member sent to someone who had blocked them, kept for them alone (engine/withheld-lines.ts;
    // never copied, so on a standby there are none). A conversation of theirs that would name the same two people as one
    // already there (it can't, as the new key is new) is left to go with the old key.
    move('messages', 'author_pubkey');
    move('withheld_lines', 'author_pubkey');
    move('withheld_overlays', 'author_pubkey');
    db.prepare('UPDATE OR IGNORE withheld_conversations SET owner_pubkey = ? WHERE owner_pubkey = ?').run(newKey, oldKey);
    db.prepare('UPDATE OR IGNORE withheld_conversations SET other_pubkey = ? WHERE other_pubkey = ?').run(newKey, oldKey);
    db.prepare('DELETE FROM withheld_conversations WHERE owner_pubkey = ? OR other_pubkey = ?').run(oldKey, oldKey);
    // Their message requests, made and waiting for them (engine/dm-requests.ts): keyed by the conversation, which keeps its id.
    move('dm_requests', 'from_pubkey');
    move('dm_requests', 'to_pubkey');
    move('dm_requests', 'accepted_by');
    // A limit on sending them follows the person (engine/request-limits.ts).
    move('request_limits', 'sender_pubkey');

    // (j) friends & ratings
    move('friends', 'owner_pubkey');
    move('friends', 'friend_pubkey');
    move('ratings', 'target_pubkey');
    move('ratings', 'rater_pubkey');

    // (k) abuse_reports
    move('abuse_reports', 'reporter_pubkey');
    move('abuse_reports', 'target_pubkey');

    // (l) projects / enterprises
    move('projects', 'creator_pubkey');
    move('projects', 'enterprise_pubkey');

    // (m) invite_codes
    move('invite_codes', 'created_by');
    move('invite_codes', 'used_by');

    // (n) push_tokens (Purge old device tokens as device was lost), and the details of the pushes sent to them, each
    // signed for the old key (engine/push-notices.ts: this server's own, never copied)
    db.prepare('DELETE FROM push_tokens WHERE public_key = ?').run(oldKey);
    db.prepare('DELETE FROM push_notices WHERE recipient = ?').run(oldKey);
    // Its browsers too (engine/web-push-subscriptions.ts, this server's own): the new key's web app subscribes again.
    db.prepare('DELETE FROM web_push_subscriptions WHERE public_key = ?').run(oldKey);

    // (o) member_preferences: each as engine/rekey-preferences.ts says. What was said of the old key's 12 words stays behind,
    // so the account asks about the new ones. They carry no stamp of their own: they travel in the member's row, stamped above.
    const preferences = db.prepare('SELECT pref_key, pref_value FROM member_preferences WHERE public_key = ?').all(oldKey) as { pref_key: string; pref_value: string }[];
    db.prepare('DELETE FROM member_preferences WHERE public_key = ?').run(oldKey);
    const keepPreference = db.prepare('INSERT INTO member_preferences (public_key, pref_key, pref_value) VALUES (?, ?, ?)');
    for (const p of preferences) {
        const value = rekeyedPreference(p.pref_key, p.pref_value);
        if (value !== null) keepPreference.run(newKey, p.pref_key, value);
    }
    move('chat_mutes', 'member_pubkey');
    // Their asks that an admin invite someone (engine/invite-asks.ts), still theirs to read and take back.
    move('invite_asks', 'asker_pubkey');
    // Their suggestions of Local knowledge, still theirs to read and take back, who answered one, and their "This helped"
    // taps (engine/knowledge-drafts.ts).
    move('knowledge_drafts', 'member_pubkey');
    move('knowledge_drafts', 'answered_by');
    move('knowledge_helped', 'member_pubkey');
    // Their forum topics and posts, their told stamp and their proof secret (engine/forum.ts, engine/forum-ask-posts.ts): still
    // theirs to edit and remove, and each public post's proof follows them to the new key.
    move('forum_topics', 'writer_pubkey');
    move('forum_posts', 'writer_pubkey');
    move('forum_members', 'member_pubkey');
    // What they showed beside their name on a public forum (engine/membership-note.ts, slice F10) is NOT moved: their
    // community's note was for the old key, so the new key shows no community until their app brings a note for it. The main
    // server deletes it with its tombstone; a standby's copy carries that delete, and a row it still holds names a key no
    // writer has, so it draws nothing meanwhile.
    if (!keepStamps) deletePlainRows('forum_labels', 'member_pubkey = ?', oldKey);
    // A first topic of theirs waiting for a moderator's look (engine/forum-first-look.ts): still theirs to withdraw, and OK
    // makes the topic in the key they hold then.
    move('forum_waiting', 'writer_pubkey');
    // The topics they follow or muted (engine/forum-notices.ts): still theirs, unread dots and all.
    move('forum_follows', 'member_pubkey');
    // Their tools' private copies (engine/tool-state.ts): the new phone gets them back from here.
    move('member_tool_state', 'public_key');
    // Their shop (engine/shops.ts): the same front window, under the new key. Keyed by its own id, so its listings and its
    // tombstones need nothing more.
    move('shops', 'owner_pubkey');
    // And the copies they switched off, each a tombstone `<key>|<tool>` for its 30 days: left on the old key, the new key's
    // read says none was removed (routes/tools.ts deletedAt), and the new phone sends back the copy the member switched
    // off. Each keeps its time, so it goes when it would have. One for a tool the new key now holds, as a copy (its own,
    // or the one just moved, which is newer) or a removal of its own, says nothing more, and goes. A standby makes the same
    // move as it follows the re-key: a delta carries a tombstone by its time, so one the standby already holds never comes
    // again under the new key.
    const toolTombstonesOf = "table_name = 'member_tool_state' AND row_key >= @old || '|' AND row_key < @old || '}'";
    db.prepare(`UPDATE OR IGNORE tombstones SET row_key = @new || substr(row_key, length(@old) + 1) WHERE ${toolTombstonesOf}
                AND NOT EXISTS (SELECT 1 FROM member_tool_state WHERE public_key = @new AND tool = substr(tombstones.row_key, length(@old) + 2))`)
        .run({ old: oldKey, new: newKey });
    db.prepare(`DELETE FROM tombstones WHERE ${toolTombstonesOf}`).run({ old: oldKey });
    db.prepare('UPDATE OR IGNORE thread_read_cursors SET member_pubkey = ? WHERE member_pubkey = ?').run(newKey, oldKey);
    db.prepare('DELETE FROM thread_read_cursors WHERE member_pubkey = ?').run(oldKey);

    // (o2) Commons groups: membership (and so the group's chat), the lead convenor, and convenor votes.
    // groups.lead_pubkey and groups.created_by both decide authorisation (the lead is the stored pointer
    // while it names an active convenor, and the creator is the backfill branch behind it). Leave either on
    // the invalidated key and a lead who recovers on a new key silently stops being the lead: the next
    // reconcile writes somebody else in for good, and the hand-over has been reversed by nobody's decision.
    move('groups', 'lead_pubkey');
    move('groups', 'created_by');
    move('groups', 'circle_starter');
    move('group_members', 'member_pubkey');
    move('group_members', 'invited_by');
    // A declined invitation (engine/group-invitations.ts): the person who declined, and the member who made the invitation,
    // whose "Declined" line it is.
    move('group_invite_declines', 'invitee_pubkey');
    move('group_invite_declines', 'invited_by');
    // A guest from another community (engine/group-guests.ts): the convenor who invited them. A guest's own key is no member
    // here, so a re-key never moves it.
    move('group_guests', 'invited_by');
    // A group chat's wraps for the old key stay (DESIGN-group-history-after-rekey-fable.md §3, Marty's pick 3 of 13 Oct):
    // only the old key's seed opens them, so the member's phone can bring the history back with their old 12 words
    // (GET …/keys/former). The old key has no group_members row now, so it is never listed or topped up; the member
    // shows in …/keys/missing under the new key, from their unchanged from_epoch.
    move('group_convenor_proposals', 'convenor_pubkey');
    move('group_convenor_proposals', 'candidate_pubkey');
    move('group_convenor_proposals', 'proposer_pubkey');
    move('group_convenor_votes', 'voter_pubkey');

    // (p) recovery collections / releases (the recovery copies themselves: completeRekey, and on a standby
    // dropMovedRecoveryCopies)
    move('recovery_collections', 'owner_pubkey');
    move('recovery_releases', 'released_by');
    move('recovery_releases', 'owner_pubkey');
    // The sign-in account the member joined with through the open door (engine/open-join.ts). Left on the
    // invalidated key, deleting the account would free nothing and a removal would read as still joined.
    // Stamped on the main server, so the move replicates (engine/open-join.ts).
    if (keepStamps) {
        move('open_joins', 'member_pubkey');
    } else {
        db.prepare('UPDATE open_joins SET member_pubkey = ?, updated_at = ? WHERE member_pubkey = ?').run(newKey, at, oldKey);
    }

    // (q) treasury_operators (Keeperships)
    move('treasury_operators', 'member_pubkey');
    move('treasury_operators', 'treasury_pubkey');
    move('treasury_operators', 'granted_by');

    // (r) node_roles (Governance: Owner, Admin, Moderator)
    move('node_roles', 'member_pubkey');
    move('node_roles', 'granted_by');
    // A role held aside while the member is suspended moves with the key, or lifting the suspension
    // would restore it to a key nobody holds.
    move('suspended_node_roles', 'member_pubkey');
    move('suspended_node_roles', 'granted_by');

    // (s) deferred_wage_claims
    move('deferred_wage_claims', 'keeper_pubkey');
    move('deferred_wage_claims', 'enterprise_pubkey');

    // (s2) standing_deals (engine/standing-deals.ts): a standing deal carries on under the new key (DESIGN-standing-deals-fable
    // §1.5). Its authorisation stays as it was signed (auth_signer, and the payee its text names): the node reads a key that
    // was re-keyed to the one on the row as the same member (standing-deals.ts sameMember).
    move('standing_deals', 'payer_pubkey');
    move('standing_deals', 'payee_pubkey');
    move('standing_deals', 'stopped_by');
    // A period lowered, an ask and its answer (DESIGN-getting-paid-fable.md §5): who made and who answered each.
    move('standing_period_changes', 'asked_by');
    move('standing_period_changes', 'answered_by');
    // (s3) bills (engine/bills.ts): a bill waits on, or is owed to, the person, whichever key they hold.
    move('bills', 'biller_pubkey');
    move('bills', 'sent_by');
    move('bills', 'payer_pubkey');

    // (t) settlements
    move('settlements', 'buyer_pubkey');
    move('settlements', 'seller_pubkey');

    // (u) federation_links
    // KNOWN LIMITATION (federation key propagation):
    // Remote peer nodes retain the member's former public key in their cached member tables
    // and federation_links until peer-to-peer key rotation gossip is implemented. Consequently,
    // cross-village trust validation and settlements will fail verification against the new key.
    // Trades with other villages will need re-linking on peer nodes.
    move('federation_links', 'treasury_pubkey');
    move('federation_link_treasuries', 'treasury_pubkey');

    // (v) activity_feed
    move('activity_feed', 'actor_pubkey');
    move('activity_feed', 'target_pubkey');

    // (w) pricing_reports
    move('pricing_reports', 'reporter_pubkey');

    // (x) creator_channels & pulse_items
    move('creator_channels', 'owner_pubkey');
    move('pulse_items', 'owner_pubkey');

    // (y) decisions & votes - update subject for member proposals, pool hardship grants and a scoped vote's subject (a
    //     keeper, or a pay-out's recipient)
    move('decisions', 'author_pubkey');
    move('decisions', 'admin_halted_by');
    move('decisions', 'case_hidden_by');
    move('decisions', 'reply_hidden_by');
    // Left on the old key, an owner's decision on a vote too few could vote on would name no owner when the vote closes, so a
    // phone move would undo it (decisions-engine ownerDecisionStands).
    move('decisions', 'owner_decided_by');
    // A pause's own vote names who paused in its params, not in a column (decisions-engine pauseMember `pausedBy`), and the
    // cool-down and a report of its case read it there (removalCoolDownRefusal, removalCaseReport). Left on the old key, the
    // admin could pause the member again at once from the new one, and the member's report of the case would name nobody.
    rewrite('decisions', "params = json_set(params, '$.pausedBy', ?)",
        "effect = 'remove_member' AND (CASE WHEN json_valid(params) THEN json_extract(params, '$.pausedBy') END) = ?");
    // A branch's vote (decisions-engine pauseBranch) names its accounts in its params, its subject null: each on its list
    // (`branch[].pubkey`, and the admin who took a reply down, `replyHiddenBy`), its root, the established accounts left off
    // and those lifted out of it. Left on the old key, a re-keyed account drops off the list mid-vote or mid-grace: its new
    // key stays paused with no vote to end it, and on Yes it is never removed while the record says every account was.
    for (const r of db.prepare(`
        SELECT id, params, updated_at AS u FROM decisions
        WHERE subject IS NULL AND effect = 'remove_member' AND json_valid(params) AND instr(params, ?) > 0
    `).all(oldKey) as { id: string; params: string; u: string | null }[]) {
        const params = JSON.parse(r.params);
        if (!moveBranchKeys(params, oldKey, newKey)) continue;
        db.prepare('UPDATE decisions SET params = ? WHERE id = ?').run(JSON.stringify(params), r.id);
        if (keepStamps && hasStamp('decisions')) db.prepare('UPDATE decisions SET updated_at = ? WHERE id = ? AND updated_at IS NOT ?').run(r.u, r.id, r.u);
    }
    move('decisions', 'subject', "touches = 'member' OR touches = 'pool' OR touches = 'scope'");
    move('decision_votes', 'voter_pubkey');
    move('decision_electors', 'member_pubkey');

    // (z) enterprise_pledges
    move('enterprise_pledges', 'keeper');
    move('enterprise_pledges', 'enterprise');

    // (z2) enterprise governance (docs/the-commons.md §2.3, §2.6): lead succession, keeper requests and keeper changes.
    // Left on the old key, a lead back on a new one could not close the vote to replace them (recordActivity finds it by
    // lead_pubkey), the vote would run on as if they never came back, and a member who had voted could vote again.
    move('enterprise_succession_proposals', 'enterprise_pubkey');
    move('enterprise_succession_proposals', 'lead_pubkey');
    move('enterprise_succession_proposals', 'candidate_pubkey');
    move('enterprise_succession_proposals', 'proposer_pubkey');
    move('enterprise_succession_votes', 'voter_pubkey');
    move('enterprise_keeper_requests', 'enterprise_pubkey');
    move('enterprise_keeper_requests', 'member_pubkey');
    move('enterprise_keeper_requests', 'decided_by');
    move('enterprise_keeper_changes', 'enterprise_pubkey');
    move('enterprise_keeper_changes', 'member_pubkey');
    move('enterprise_keeper_changes', 'proposed_by');
    move('enterprise_keeper_changes', 'resolved_by');

    // (z3) the names list (engine/names-list.ts): a member's confirmation moves with them (design §4.1, "Re-key"), and so do
    // the admins named on entries, confirmations and the access log. Not the key history or a share
    // (`names_generations.maker`, `names_shares` from and to): each is signed by, or sealed to, the old key, and the
    // phones check it against that key (@beanpool/core names-list-trust.ts). The old key stops being an admin here, so the
    // main server marks it as no longer holding the current key at its next names-list request (reconcileHolders), and
    // the list takes a new key without it, since a lost phone may still hold the old one. The new key is checked in
    // person once before any phone sends it the keys.
    move('confirmations', 'member_pubkey');
    move('confirmations', 'confirmed_by');
    move('confirmations', 'seconded_by');
    move('confirmations', 'revoked_by');
    move('names_entries', 'created_by');
    move('names_entries', 'updated_by');
    move('names_access_log', 'actor_pubkey');
    move('names_access_log', 'subject_pubkey');
    move('known_floor_exceptions', 'member_pubkey');
    move('known_floor_exceptions', 'set_by');
    move('names_debts', 'repaying_pubkey');
    move('health_access_log', 'actor_pubkey');
    move('health_access_log', 'subject_pubkey');
    move('known_consent_log', 'member_pubkey');
    move('names_debts', 'settled_by');
    move('names_debt_payments', 'payer_pubkey');
    move('money_requests', 'payer_pubkey');
    move('known_floor_log', 'actor_pubkey');
    move('known_floor_log', 'member_pubkey');
    // Who looked at whose credit (engine/credit-looks.ts): both keys, so the owners and admins still read a re-keyed member's
    // looks, and the looks they took. The new key of a re-key is no member before it, so no line already names it.
    move('credit_look_log', 'actor_pubkey');
    move('credit_look_log', 'subject_pubkey');
    // A member's badge (engine/badges.ts) and the badges an owner or admin gave: recognition follows the person.
    move('member_badges', 'member_pubkey');
    move('member_badges', 'set_by');
    // A hide or merge of a typed tag an owner or admin set (engine/free-tags.ts): the rule stays theirs.
    move('free_tag_rules', 'set_by');
    // A retired empty duplicate stays retired under its new key, and the owner who retired one is named by theirs.
    move('retired_accounts', 'member_pubkey');
    move('retired_accounts', 'retired_by');
    // A voucher's budget, the lines that wrote it, and the credit line each vouch or gift gave, beside invited_by (engine/vouchers.ts):
    // the budget and the room follow the person.
    move('vouchers', 'member_pubkey');
    move('vouchers', 'made_by');
    move('vouchers', 'stopped_by');
    move('voucher_allocations', 'member_pubkey');
    move('voucher_allocations', 'actor');
    move('room_gifts', 'from_pubkey');
    move('room_gifts', 'to_pubkey');
    move('room_gifts', 'root_pubkey');
    move('community_settings_log', 'actor_pubkey');
    // The old key's locked copy of its names-list record (engine/names-list.ts): sealed to the old key, so the new one
    // can't open it; it goes, never moves. On the main server with a tombstone; a standby drops it here as well.
    if (keepStamps) db.prepare('DELETE FROM names_copies WHERE owner_pubkey = ?').run(oldKey);
    else deletePlainRows('names_copies', 'owner_pubkey = ?', oldKey);
    // The old key's locked contacts list (engine/contact-copies.ts): locked under the old key, so the new one can't open it,
    // and only the old 12 words can. Kept a year beside the new key instead (contact_copies_former; contacts design §6.2,
    // slice C6), at most one: the old key's current copy, or else the former one it held, moved with its year as it was.
    // On the main server the old key's rows go with tombstones and the kept one is written under the new key, stamped, so
    // a standby's copy brings it; a standby drops the old key's rows here and writes none of its own.
    moveContactCopies(oldKey, newKey, at, keepStamps);
}

/** How long a re-keyed member's old contacts list is kept (engine/contact-copies.ts CONTACT_FORMER_KEEP_MS): a year. */
const CONTACT_FORMER_KEEP_MS = 365 * 24 * 60 * 60 * 1000;

/** The contacts copies of a re-key (see {@link moveMemberKeyRows}, at its end). */
function moveContactCopies(oldKey: string, newKey: string, at: string, keepStamps: boolean): void {
    if (keepStamps) {
        db.prepare('DELETE FROM contact_copies WHERE owner_pubkey = ?').run(oldKey);
        db.prepare('DELETE FROM contact_copies_former WHERE owner_pubkey = ?').run(oldKey);
        return;
    }
    type Copy = { seq: number; padded_size: number; saved_at: string; nonce: string; sealed: string; digest: string; header: string; signature: string };
    const current = db.prepare('SELECT seq, padded_size, saved_at, nonce, sealed, digest, header, signature FROM contact_copies WHERE owner_pubkey = ?').get(oldKey) as Copy | undefined;
    const former = db.prepare(`SELECT former_pubkey, seq, padded_size, saved_at, nonce, sealed, digest, header, signature, kept_until
                               FROM contact_copies_former WHERE owner_pubkey = ?`).get(oldKey) as (Copy & { former_pubkey: string; kept_until: string }) | undefined;
    const from = Number.isFinite(Date.parse(at)) ? Date.parse(at) : Date.now();
    const kept = current ? { ...current, former_pubkey: oldKey, kept_until: new Date(from + CONTACT_FORMER_KEEP_MS).toISOString() } : former;
    deletePlainRows('contact_copies', 'owner_pubkey = ?', oldKey);
    deletePlainRows('contact_copies_former', 'owner_pubkey = ?', oldKey);
    if (!kept) return;
    db.prepare(`INSERT INTO contact_copies_former (owner_pubkey, former_pubkey, seq, padded_size, saved_at, nonce, sealed, digest, header, signature, kept_until)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(newKey, kept.former_pubkey, kept.seq, kept.padded_size, kept.saved_at, kept.nonce, kept.sealed, kept.digest, kept.header, kept.signature, kept.kept_until);
}

/**
 * A branch vote's params (decisions-engine pauseBranch) with the old key moved to the new wherever they name it: an entry on
 * its list (`branch`, its `pubkey` and `replyHiddenBy`), its `root`, an established account left off (`established`), one
 * lifted out of it (`lifted`). Changes `params` in place; returns whether anything moved.
 */
function moveBranchKeys(params: unknown, oldKey: string, newKey: string): boolean {
    if (!params || typeof params !== 'object') return false;
    const p = params as Record<string, unknown>;
    let moved = false;
    const swap = (e: unknown, field: string): void => {
        if (!e || typeof e !== 'object' || (e as Record<string, unknown>)[field] !== oldKey) return;
        (e as Record<string, unknown>)[field] = newKey;
        moved = true;
    };
    for (const list of ['branch', 'established', 'lifted']) {
        if (Array.isArray(p[list])) for (const e of p[list] as unknown[]) swap(e, 'pubkey');
    }
    if (Array.isArray(p.branch)) for (const e of p.branch as unknown[]) swap(e, 'replyHiddenBy');
    swap(p.root, 'pubkey');
    return moved;
}

// ── on a standby ─────────────────────────────────────────────────────────────────────────────────────────────────

/** A completed re-key a copy carries: the key replaced, the key that replaced it, and when (its `invalidated_at`). */
export interface ReplicatedRekey { oldKey: string; newKey: string; at: string }

export interface ReplacedKeyMerge { written: number; kept: number; invalid: number; rekeys: ReplicatedRekey[] }

const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const NEW_KEY = /^[0-9a-f]{64}$/;

/**
 * The main server's replaced keys as a copy carries them (SyncPayload.invalidatedKeys), merged into this standby's
 * `invalidated_keys` inside the import's transaction (engine/sync.ts), before anything else in the copy. The newer
 * `invalidated_at` wins (a re-key's completion over its start, and on a tie too: both steps in one millisecond stamp
 * alike, and a start kept over its completion would leave no key that replaced the old one), and the main server's row is
 * taken as it is. Keys are written in lower case, as both writers on the main server write them. A row that is malformed
 * is left out and counted: it never fails the copy it came in.
 *
 * Returns the completed re-keys the copy carries (reason 'rekeyed', with the key that replaced it), oldest first, for
 * {@link followReplicatedRekeys}: each of them, not only the ones written now, since following is decided by what this
 * database holds.
 */
export function mergeReplicatedInvalidatedKeys(rows: unknown): ReplacedKeyMerge {
    const merge: ReplacedKeyMerge = { written: 0, kept: 0, invalid: 0, rekeys: [] };
    if (!Array.isArray(rows) || rows.length === 0) return merge;
    const current = db.prepare('SELECT invalidated_at, reason FROM invalidated_keys WHERE public_key = ?');
    const upsert = db.prepare(`INSERT INTO invalidated_keys (public_key, reason, invalidated_at, rekeyed_to) VALUES (?, ?, ?, ?)
                               ON CONFLICT(public_key) DO UPDATE SET
                                   reason = excluded.reason, invalidated_at = excluded.invalidated_at, rekeyed_to = excluded.rekeyed_to`);
    // The succession statement (line-display design §5) is set once and never cleared: a row that carries one sets it here
    // when this row has none and names the same new key it was signed for; a row without one leaves this row's alone.
    const attest = db.prepare(`UPDATE invalidated_keys SET succession_sig = ?, succession_at = ?, succession_stored_at = ?
                               WHERE public_key = ? AND succession_sig IS NULL AND rekeyed_to = ?`);
    for (const raw of rows) {
        const r = raw as { publicKey?: unknown; reason?: unknown; invalidatedAt?: unknown; rekeyedTo?: unknown;
                           successionSig?: unknown; successionAt?: unknown; successionStoredAt?: unknown } | null;
        const key = isText(r?.publicKey, 128) ? r.publicKey.toLowerCase() : null;
        const rekeyedTo = typeof r?.rekeyedTo === 'string' ? r.rekeyedTo.toLowerCase() : r?.rekeyedTo ?? null;
        if (!r || !key || /\s/.test(key) || !isText(r.reason, 64) || !isText(r.invalidatedAt, 40)
            || !Number.isFinite(Date.parse(r.invalidatedAt))
            || (rekeyedTo !== null && (typeof rekeyedTo !== 'string' || !NEW_KEY.test(rekeyedTo) || rekeyedTo === key))) {
            merge.invalid++;
            continue;
        }
        if (r.reason === 'rekeyed' && typeof rekeyedTo === 'string') merge.rekeys.push({ oldKey: key, newKey: rekeyedTo, at: r.invalidatedAt });
        const here = current.get(key) as { invalidated_at: string; reason: string } | undefined;
        if (here && (here.invalidated_at > r.invalidatedAt
            || (here.invalidated_at === r.invalidatedAt && (here.reason === 'rekeyed' || r.reason !== 'rekeyed')))) {
            merge.kept++;
        } else {
            upsert.run(key, r.reason, r.invalidatedAt, rekeyedTo);
            merge.written++;
        }
        if (r.reason === 'rekeyed' && typeof rekeyedTo === 'string' && isText(r.successionSig, 128) && isText(r.successionAt, 40)
            && Number.isFinite(Date.parse(r.successionAt))) {
            attest.run(r.successionSig, r.successionAt, isText(r.successionStoredAt, 40) ? r.successionStoredAt : r.invalidatedAt, key, rekeyedTo);
        }
    }
    merge.rekeys.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    return merge;
}

let bothKeysWarned = false;

/**
 * This standby follows each re-key its main server completed, in the order they happened, with the same move
 * ({@link moveMemberKeyRows}, keeping stamps): the old key's member row becomes the new key's, and every row that named
 * the old key names the new one, as on the main server. Inside the import's transaction, before the members: the copy's
 * row for the new key then updates the moved row instead of being inserted beside the old one, which the members'
 * callsign index refused (UNIQUE constraint failed: index 'idx_members_callsign_unique'), and with it the whole copy,
 * every pull after it, until a force-resync.
 *
 * A re-key is followed only while this database holds the old key's member row and none for the new key: so twice is
 * nothing, and a standby that never had the old key (it joined and was re-keyed between two pulls) takes the new row as
 * any new member's. Both rows here is a copy an older version let diverge (the member renamed between the re-key and
 * the pull); moving would refuse on the new key's row, so it is left, logged, for a force-resync: the old key is refused
 * everywhere all the same, since its `invalidated_keys` row is here.
 *
 * `beforeMove` runs just before each re-key it follows, for what the main server did under the old key before it
 * re-keyed: the import applies there the copy's tombstones that name the old key (engine/sync.ts), or they would match
 * no row once the move is made and the deleted rows would be back under the new key.
 *
 * Returns the re-keys it followed, for {@link dropMovedRecoveryCopies} once the copy's recovery rows are in.
 */
export function followReplicatedRekeys(rekeys: ReplicatedRekey[], beforeMove?: (rekey: ReplicatedRekey) => void): ReplicatedRekey[] {
    const followed: ReplicatedRekey[] = [];
    const member = db.prepare('SELECT callsign FROM members WHERE public_key = ?');
    for (const r of rekeys) {
        const old = member.get(r.oldKey) as { callsign: string } | undefined;
        if (!old) continue;
        if (member.get(r.newKey)) {
            if (!bothKeysWarned) {
                bothKeysWarned = true;
                console.warn(`[Sync] ⚠️ The main server re-keyed ${old.callsign} (${r.oldKey.slice(0, 10)}… → ${r.newKey.slice(0, 10)}…), `
                    + 'and this standby holds a member row for both keys, so it cannot follow the re-key. The old key is refused all the '
                    + 'same. A force-resync makes this copy exact.');
            }
            continue;
        }
        beforeMove?.(r);
        moveMemberKeyRows(r.oldKey, r.newKey, r.at, { keepStamps: true });
        followed.push(r);
        console.log(`[Sync] Followed the main server's re-key of ${old.callsign}: ${r.oldKey.slice(0, 10)}… → ${r.newKey.slice(0, 10)}…`);
    }
    return followed;
}

/**
 * The recovery copies of a re-key this standby followed: the ones the main server moved to the new key go from the old
 * one here. The main server renames the copies the member keeps for someone else (engine/recovery-shares.ts
 * moveKeeperCopiesToNewKey) and stamps them, so the copy brings the moved rows; the rows under the old key would stay
 * beside them, a second copy of a replaced key's recovery. The copies the member owns, it deletes with a tombstone
 * (completeRekey), which the import applies; an older main server re-wrapped them for the new key instead, and this
 * still drops the old rows of such a move. So a row
 * here goes once the copy has brought its moved counterpart, by the key the table is unique on, with the owner and a
 * keeper ref that named the old key naming the new one. One the main server left under the old key (locked with another
 * key, which it could not open) has no counterpart, and stays here as it stays there. After the copy's recovery rows,
 * inside the import's transaction; the connection deletes securely (db.ts).
 *
 * The counterpart is looked for under every key that came after: the copy brings each row as the main server holds it
 * now, after all the re-keys between two pulls. One member re-keyed twice (K1 → K2 → K3) has theirs under K3 alone; a
 * keeper and the owner of the copy they keep, both re-keyed, have it under both new keys.
 *
 * A member who was re-keyed and then deleted their copies (engine/recovery-shares.ts deleteAllShares), between two pulls,
 * leaves no counterpart: the copy brings a tombstone for the new key instead, which the import has applied by now. So a
 * row the member owns also goes when a later key of theirs has a tombstone here for its generation or a newer one,
 * stamped no earlier than the row (the tombstone's own rule, engine/sync.ts). A row the main server left under the old
 * key, of that same generation, goes with them; it is one no key on that server opens.
 */
export function dropMovedRecoveryCopies(followed: ReplicatedRekey[]): number {
    const next = new Map(followed.map((r) => [r.oldKey, r.newKey]));
    /** A key and each key that replaced it in turn, as this standby followed them. */
    const keysOf = (key: string): string[] => {
        const keys = [key];
        for (let k = next.get(key); k !== undefined && !keys.includes(k); k = next.get(k)) keys.push(k);
        return keys;
    };
    const named = db.prepare(`SELECT id, owner_pubkey, holder_type, holder_ref, generation, updated_at FROM recovery_shares
                              WHERE owner_pubkey = ? OR (holder_type = 'member' AND holder_ref = ?)`);
    const counterpart = db.prepare(`SELECT 1 FROM recovery_shares
                                    WHERE owner_pubkey = ? AND generation = ? AND holder_type = ? AND holder_ref = ? AND id != ?`);
    // The recovery tombstones for an owner: `<owner>|<generation>` (engine/recovery-shares.ts recoveryTombstoneKey).
    const deletions = db.prepare(`SELECT row_key, deleted_at FROM tombstones WHERE table_name = 'recovery_shares' AND substr(row_key, 1, ?) = ?`);
    const deletedThere = (owner: string, generation: number, stamp: string | null): boolean =>
        (deletions.all(owner.length + 1, `${owner}|`) as { row_key: string; deleted_at: string }[]).some((t) => {
            const g = Number(t.row_key.slice(owner.length + 1));
            return Number.isSafeInteger(g) && g >= generation && (stamp === null || stamp <= t.deleted_at);
        });
    const drop = db.prepare('DELETE FROM recovery_shares WHERE id = ?');
    let dropped = 0;
    for (const oldKey of next.keys()) {
        const rows = named.all(oldKey, oldKey) as { id: number; owner_pubkey: string; holder_type: string; holder_ref: string; generation: number; updated_at: string | null }[];
        for (const o of rows) {
            const owners = keysOf(o.owner_pubkey);
            const holders = o.holder_type === 'member' ? keysOf(o.holder_ref) : [o.holder_ref];
            // One row at a time, against what is here now: of two rows that could each pass for the other's
            // counterpart (a chain that loops back, which no main server writes), the second finds the first gone.
            const moved = owners.some((owner) => holders.some((holder) => (owner !== o.owner_pubkey || holder !== o.holder_ref)
                && counterpart.get(owner, o.generation, o.holder_type, holder, o.id)))
                || owners.some((owner) => owner !== o.owner_pubkey && deletedThere(owner, o.generation, o.updated_at));
            if (moved) dropped += drop.run(o.id).changes;
        }
    }
    return dropped;
}

/**
 * node_config: this standby's replaced keys are its main server's. Written when a copy first carries them; 'copied' once
 * a whole copy has. Until then the keys the main server replaced before this standby's cursor (before either server had
 * this version) are missing here, and no delta brings them: its puller asks for one whole copy
 * ({@link replacedKeysWantWholeCopy}), as for the visitors' marks (db.ts).
 */
const REPLACED_KEYS = 'replicated_invalidated_keys_v1';
const BEFORE_WHOLE_COPY = 'copied, whole copy to come';

/** A standby's import, when its main server's copy carries its replaced keys. */
export function noteReplacedKeysFromMainServer(): void {
    db.prepare('INSERT OR IGNORE INTO node_config (key, value) VALUES (?, ?)').run(REPLACED_KEYS, BEFORE_WHOLE_COPY);
}

/** A standby's puller, before a pull: whether it still wants a whole copy of its main server's replaced keys. */
export function replacedKeysWantWholeCopy(): boolean {
    const row = db.prepare('SELECT value FROM node_config WHERE key = ?').get(REPLACED_KEYS) as { value: string } | undefined;
    return row?.value === BEFORE_WHOLE_COPY;
}

/** A standby's puller, after importing a whole copy that carried its main server's replaced keys: every one is here. */
export function noteWholeCopyOfReplacedKeys(): void {
    db.prepare("INSERT INTO node_config (key, value) VALUES (?, 'copied') ON CONFLICT(key) DO UPDATE SET value = 'copied'").run(REPLACED_KEYS);
}
