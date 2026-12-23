/**
// Groups and Convenor Moderation routes.
// Docs: docs/the-commons.md §9 (Item 10)
//
// A group is an audience scope and NOTHING else:
// - It holds no money, grants no trust, confers no node role, and is never linked to an enterprise.
// - Separate role table: group_members (convenor | member | observer).
// - Join policies: open | request_to_join | invite_only.
*/

import Router from '@koa/router';
import { chatRateLimit } from '../chat-rate-limit.js';
import crypto from 'node:crypto';
import {
    createGroup,
    getGroup,
    groupClosedAt,
    groupClosedAtMany,
    listGroups,
    getGroupMembers,
    getGroupMember,
    joinGroup,
    setMemberRole,
    removeGroupMember,
    withdrawGroupInvitation,
    handOverGroupLead,
    updateGroup,
    updateGroupPolicy,
    approveGroupMember,
    inviteGroupMember,
    deleteGroupPost,
    getGroupsVersion,
    isGroupConvenor,
    isActingGroupConvenor,
    getGroupThread,
    postGroupThreadMessage,
    removeGroupThreadMessage,
    proposeGroupConvenor,
    voteGroupConvenor,
    getGroupSuccession,
    listYourChats,
} from '../state-engine.js';
import { groupChatRefusal, visibleGroup, GROUP_NOT_FOUND, type VisibleGroup } from '../engine/group-thread.js';
import { circleCardFor } from '../engine/place-circles.js';
import { pendingGroupInvites } from '../engine/group-invites.js';
import { groupInvitationsFor } from '../engine/group-invitations.js';
import { GROUP_GUESTS_MAX, GroupGuestError, groupGuestsOn, inviteGroupGuest, listGroupGuests, removeGroupGuest } from '../engine/group-guests.js';
import {
    GroupKeyError, GROUP_CHAT_UPDATE_APP, GROUP_KEYS_PAGE, getFormerGroupWraps, getGroupEpochWraps, getGroupKeys, getMissingGroupWraps, rejectGroupWrap,
    rotateGroupEpoch, storeGroupTopUp,
} from '../engine/group-keys.js';
import { CONVENOR_POWERS_PAUSED, INVITATION_ALREADY_JOINED, INVITATION_NOT_OPEN, unauthorized } from '@beanpool/engine';
import { assertNotMuted } from '../engine/auto-moderation.js';
import { respondProfileRefusal } from './profile-feature-gate.js';
import { assertMayStartGroupToday } from '../engine/writer-bounds.js';
import { db } from '../db/db.js';
import { getAvatarService, routePhotoValueRefusal, photoRefusalText, AVATAR_FORMAT_ERROR } from '../engine/avatar.js';
import { avatarKeysRequired, groupPictureKeyMatches } from '../engine/avatar-keys.js';
import { membersOnlyHere } from './viewer.js';
import { getProfileSwitches } from '../config/node-profile.js';
import type { RouteDeps } from './types.js';
import { isServerFault, memberErrorText } from './member-error-text.js';
import { heavyRead, heavyReadKey, LIGHT_BYTES } from '../heavy-reads.js';
import { getMembersVersion } from '../engine/versions.js';
import { sendMembersSnapshot, SNAPSHOT_SEND_WEIGHT, snapshotSendWeight } from '../members-snapshot.js';
import { noteRosterSent, rosterSlot, rosterSnapshotKey, rosterSnapshotSize, storeRosterSnapshot, usableRosterSnapshot, type RosterSnapshot, type RosterView } from '../roster-snapshots.js';
import { formerKeysReader } from '../engine/key-succession.js';
import { accountsDeletedAmong } from '../engine/message-tombstone.js';
import { word } from '@beanpool/core';
import {
    GroupLineReportError, checkGroupLineReport, submitGroupLineReport,
} from '../engine/group-chat-report.js';
import { tellHomeOf } from '../engine/relay-complaint.js';
import { fileMessageReport } from './message-report.js';
import { logger } from '../logger.js';

/**
 * Each active row gains `formerKeys`: the keys a re-key replaced with the member's, each with the succession statement
 * their new key signed, newest first (engine/key-succession.ts; line-display design §5). An app names an old line's
 * signer by that chain, verified, never by the node's word. A row with none, or a node from before, serves `[]` or nothing.
 *
 * A member who deleted their account serves `[]`, as a DM does (key-succession.ts withDmFormerKeys; #1898 review finding
 * 2): their row stays active, but the deletion took these keys out of the logs and push notices, and their group lines
 * are blanked, so no app has a line to name by them.
 */
function withFormerKeys<T extends { memberPubkey: string; status?: string }>(rows: T[]): (T & { formerKeys?: unknown[] })[] {
    if (!rows.some((r) => r.status === 'active')) return rows;
    const formerKeysOf = formerKeysReader();
    const chains = rows.map((r) => (r.status === 'active' ? formerKeysOf(r.memberPubkey) : null));
    const deleted = new Set(accountsDeletedAmong(rows.filter((_, i) => chains[i]?.length).map((r) => r.memberPubkey)));
    return rows.map((r, i) => (chains[i] ? { ...r, formerKeys: deleted.has(r.memberPubkey) ? [] : chains[i] } : r));
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createGroupRoutes(deps: RouteDeps): Router {
    const router = new Router();
    const { clampLimit, clampOffset } = deps;

    function requireAuth(ctx: any): string | null {
        const actor = ctx.state?.actor as string | undefined;
        if (!actor) {
            ctx.status = 401;
            ctx.body = { error: word('Authentication required') };
            return null;
        }
        // A group names its people: its members and convenors by name and face, who said what in its chat. The group
        // tests read group_members only, and a pruned account keeps those rows, a convenor's too. On a node that shows
        // guests the listings and not the people, only a member of this node acts in a group.
        if (!membersOnlyHere(ctx)) return null;
        return actor;
    }

    /**
     * Refuse someone who is not an active member of the group. An invite-only group answers 404, exactly as if it
     * did not exist, unless the caller has a live relationship with it (an invitation, a request) — the #828 rule
     * that invite-only groups stay hidden from outsiders. Returns true when the caller may go on.
     */
    function requireGroupMember(ctx: any, groupId: string, actor: string): boolean {
        const refusal = groupChatRefusal(groupId, actor);
        if (!refusal) return true;
        ctx.status = refusal.status;
        ctx.body = { error: refusal.error };
        return false;
    }

    /**
     * The #828 rule on every route that names a group: an invite-only group the caller has no live row in (not a
     * member, not invited, not asking; removed counts as none) answers 404 with the same words as an id nobody has,
     * so no route can be used to learn that it exists. The actor is the authenticated one or nobody. Returns the
     * group when the caller may go on.
     */
    function requireVisibleGroup(ctx: any, actor: string | undefined, opts: { byIdOnly?: boolean } = { byIdOnly: true }): VisibleGroup | null {
        const group = visibleGroup(ctx.params.id, actor, opts);
        if (!group) {
            ctx.status = 404;
            ctx.body = { error: GROUP_NOT_FOUND };
        }
        return group;
    }

    /** A refusal from the group keys (engine/group-keys.ts): its status, its code, and for a 409 the epoch and roster. True if it was one. */
    function respondGroupKeyError(ctx: any, e: unknown): boolean {
        if (!(e instanceof GroupKeyError)) return false;
        ctx.status = e.status;
        ctx.body = { error: e.message, code: e.code, ...e.extra };
        return true;
    }

    /** Refusals from the group chat and succession engines, as statuses. */
    function groupChatStatus(msg: string): number {
        if (msg === 'This vote has closed' || msg.includes('already open') || msg.includes('already voted')) return 409;
        if (msg.includes('not found') || msg.includes('Not found')) return 404;
        if (msg.includes('Only') || msg.includes('Observers') || msg.includes('disabled') || msg.includes('suspended')
            || msg.includes('pruned') || msg.includes('closed') || msg.includes('Frozen') || msg.includes('invalidated')) return 403;
        return 400;
    }

    // ===================== YOUR GROUPS (decisions 6, 7, 13) =====================

    // Every group-like chat the caller is in — their groups, the enterprises they keep (🥖), the events they host
    // or are Going to (📅) — with the latest message and their unread count. Never anyone else's. Beside them, the
    // caller's own open invitations to groups (`invites`, engine/group-invites.ts), which are no chat of theirs yet: the
    // phone's header says so from this read when it asks the node itself (apps/native utils/needs-you.ts).
    router.get('/api/your-groups', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        ctx.set('Cache-Control', 'private, no-store');
        ctx.body = { ...listYourChats(actor), invites: pendingGroupInvites(actor) };
    });

    // ===================== GROUPS API =====================

    // 1. List groups
    router.get('/api/groups', async (ctx) => {
        // `?q=a&q=b` arrives as an array: one string or none, never a value .trim() throws on.
        const category = typeof ctx.query.category === 'string' ? ctx.query.category : undefined;
        const q = typeof ctx.query.q === 'string' ? ctx.query.q : undefined;
        const member = ctx.query.member as string | undefined;
        const limit = clampLimit(ctx.query.limit);
        const offset = clampOffset(ctx.query.offset);
        const viewerPubkey = ctx.state?.actor as string | undefined;
        // Where anyone can join in a minute (`openMembership`), which groups someone is in is theirs: `?member=` answers
        // only for the signer's own key. Anyone else's would rebuild an open group's roster one key at a time, the list
        // GET /api/groups/:id/members refuses an outsider (DESIGN-global-member-privacy-fable.md §5; #1939 review B1).
        // Before the ETag, so a refusal is never a 304.
        if (member !== undefined && getProfileSwitches().openMembership && member !== viewerPubkey) {
            ctx.status = 403;
            ctx.set('Cache-Control', 'private, no-store');
            ctx.body = { error: word('Join the group to see who is here'), code: 'join_to_see' };
            return;
        }

        const queryPart = `${ctx.querystring || ''}:${viewerPubkey || ''}`;
        const queryHash = crypto.createHash('sha256').update(queryPart).digest('hex').slice(0, 8);
        const etag = `W/"groups-${getGroupsVersion()}-${queryHash}"`;

        ctx.set('ETag', etag);
        ctx.set('Cache-Control', 'private, max-age=0, must-revalidate');

        const ifNoneMatch = typeof ctx.get === 'function' ? ctx.get('If-None-Match') : ctx.headers?.['if-none-match'];
        if (ifNoneMatch) {
            const cleanEtag = etag.replace(/^W\//, '');
            const tags = ifNoneMatch.split(',').map((t: string) => t.trim().replace(/^W\//, ''));
            if (tags.includes(cleanEtag) || tags.includes('*')) {
                ctx.status = 304;
                return;
            }
        }

        const answer = () => {
            const groups = listGroups({ category, query: q, memberPubkey: member, limit, offset }, viewerPubkey);
            // A group its members closed by a vote is listed as closed (#1784 review N4), so its row says so before the
            // sheet's own read lands. Closing bumps the groups version (afterGroupVote), so a list cached before is fresh.
            const closed = groupClosedAtMany(groups.map(g => g.id));
            ctx.status = 200;
            ctx.type = 'application/json';
            ctx.body = groups.map(g => ({ ...g, closedAt: closed.get(g.id) ?? null }));
        };
        // Above the apps' 50 a page, the list waits for room under the heavy-read cap (heavy-reads.ts) or is "busy",
        // weighed by the last list with the same filters and page: a search that matches nothing is light, the whole
        // list isn't. The viewer only adds their own invite-only groups, a few rows inside the same limit.
        if (limit > 50) await heavyRead(ctx, heavyReadKey('groups', { category, q, member, limit, offset }), answer);
        else answer();
    });

    // 2a. The group's own picture (#1486), for an <img>, which cannot sign: a public read (https-server.ts
    // PUBLIC_READ_PATTERNS), served only to a URL carrying the key for this picture as it is now (engine/avatar-keys.ts).
    // Every group read hands that URL only to someone who may read the group, on every node. Any other request, a group
    // with no picture and one nobody may see included, is answered alike, so the route tells nobody which is which. The
    // bytes as a member's photo's are served (routes/avatar.ts): raster only, under the type they are, never cached for long.
    router.get('/api/groups/:id/picture', async (ctx) => {
        const groupId = ctx.params.id;
        if (!groupPictureKeyMatches(groupId, ctx.query.k)) {
            ctx.status = 404;
            ctx.body = { error: word('Picture not found') };
            return;
        }
        const ifNoneMatch = typeof ctx.get === 'function' ? ctx.get('If-None-Match') : ctx.headers?.['if-none-match'];
        const result = await getAvatarService().getGroupPicture(groupId, { ifNoneMatch });
        if (result.status === 304) {
            ctx.status = 304;
            if (result.etag) ctx.set('ETag', result.etag);
            ctx.set('Cache-Control', 'private, max-age=0, must-revalidate');
            return;
        }
        if (result.status !== 200 || !result.buffer) {
            ctx.status = result.status;
            ctx.body = { error: result.error || word('Picture not found') };
            return;
        }
        ctx.status = 200;
        ctx.type = result.contentType!;
        ctx.set('Content-Type', result.contentType!);
        ctx.set('X-Content-Type-Options', 'nosniff');
        ctx.set('Content-Disposition', 'inline');
        if (result.etag) ctx.set('ETag', result.etag);
        // Private, unlike a member's photo: a group is its members' read, so no shared cache keeps its picture.
        ctx.set('Cache-Control', 'private, max-age=0, must-revalidate');
        ctx.body = result.buffer;
    });

    // 2. Get group by ID or slug
    // An invitee sees the group itself — its card is the invite landing — but not who is in it (5, below).
    router.get('/api/groups/:id', async (ctx) => {
        const viewerPubkey = ctx.state?.actor as string | undefined;
        if (!requireVisibleGroup(ctx, viewerPubkey, { byIdOnly: false })) return;
        const group = getGroup(ctx.params.id, viewerPubkey);
        if (!group) {
            ctx.status = 404;
            ctx.body = { error: word('Group not found') };
            return;
        }
        // Closed by its members' vote: the group stays to read, as "Your groups" shows it (closedAt, readOnly).
        const closedAt = groupClosedAt(group.id);
        ctx.status = 200;
        // A place circle's own rows, for someone in it (engine/place-circles.ts); null for anyone else and any other group.
        const circle = group.kind ? circleCardFor(group.id, viewerPubkey) : null;
        ctx.body = { ...group, closedAt, readOnly: !!closedAt, ...(circle ? { circle } : {}) };
    });

    // 3. Create a group
    router.post('/api/groups', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;

        const body = (ctx as any).requestBody || {};
        const { name, slug, description, avatarUrl, category, joinPolicy } = body;

        if (!name || typeof name !== 'string' || name.trim().length === 0) {
            ctx.status = 400;
            ctx.body = { error: 'name is required' };
            return;
        }

        if (avatarUrl !== undefined && avatarUrl !== null && avatarUrl !== '') {
            const avatarRefusal = routePhotoValueRefusal(avatarUrl);
            if (avatarRefusal) {
                ctx.status = 400;
                ctx.body = { error: photoRefusalText(avatarRefusal, AVATAR_FORMAT_ERROR) };
                return;
            }
        }

        try {
            // A muted member (G3) starts nothing other members read: a group's name and description are listed.
            assertNotMuted(actor);
            // 5 groups started a day per member, on every profile (W-main): no route deletes a group.
            assertMayStartGroupToday(actor);
            const group = createGroup({
                name: name.trim(),
                slug: slug?.trim(),
                description,
                avatarUrl,
                category,
                joinPolicy,
                createdBy: actor
            });
            ctx.status = 201;
            ctx.body = group;
        } catch (e: any) {
            if (respondProfileRefusal(ctx, e)) return;
            // A suspended member starts no group until it ends (engine createGroup): 403, as /join answers.
            ctx.status = e.message?.includes('UNAUTHORIZED') ? 403 : 400;
            ctx.body = { error: memberErrorText(e, word('Failed to create group')) };
        }
    });

    // 4. Join a group (or request to join / accept invite)
    router.post('/api/groups/:id/join', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireVisibleGroup(ctx, actor)) return;

        const body = (ctx as any).requestBody || {};
        try {
            // The joiner's own epoch, applied with the join in one transaction (group chat encryption design §2.3).
            const member = joinGroup(ctx.params.id, actor, body.epoch);
            ctx.status = 200;
            ctx.body = { success: true, member };
        } catch (e: any) {
            if (respondGroupKeyError(ctx, e)) return;
            // A suspended member joins nothing until it ends (engine joinGroup): 403, like every refusal of who they are.
            ctx.status = e.message?.includes('UNAUTHORIZED') ? 403 : 400;
            ctx.body = { error: memberErrorText(e, word('Failed to join group')) };
        }
    });

    // 5. Get group members
    router.get('/api/groups/:id/members', async (ctx) => {
        const status = ctx.query.status as any;
        const role = ctx.query.role as any;
        const viewerPubkey = ctx.state?.actor as string | undefined;
        const group = requireVisibleGroup(ctx, viewerPubkey);
        if (!group) return;
        // Who is in an invite-only group is for its members. Someone invited or asking already knows the group
        // exists (they can open its card), so they get a plain refusal rather than a 404.
        if (group.joinPolicy === 'invite_only' && group.relation !== 'active') {
            ctx.status = 403;
            ctx.body = { error: word('Only members of this group can see who is in it') };
            return;
        }
        // Where anyone can join in a minute (`openMembership`, the global node), every group's roster is its own members'
        // and convenors': "who is in this group" is not for a stranger to pull. Anyone else is told to join, and the group's
        // card (GET /api/groups/:id) keeps its count, its convenor, and for an invitee who invited them
        // (DESIGN-global-member-privacy-fable.md §5). The outside view is then never built there.
        if (getProfileSwitches().openMembership && group.relation !== 'active'
            && !(viewerPubkey && isGroupConvenor(ctx.params.id, viewerPubkey))) {
            ctx.status = 403;
            ctx.set('Cache-Control', 'private, no-store');
            ctx.body = { error: word('Join the group to see who is here'), code: 'join_to_see' };
            return;
        }
        // Who asked to join and who is invited is for a convenor whose powers are not resting: a suspended convenor sees
        // the roster any member sees, and is told why when they ask for more.
        const isConvenor = Boolean(viewerPubkey && isActingGroupConvenor(ctx.params.id, viewerPubkey));
        if (status && status !== 'active') {
            if (!isConvenor) {
                const paused = Boolean(viewerPubkey && isGroupConvenor(ctx.params.id, viewerPubkey));
                ctx.status = 403;
                ctx.body = { error: paused ? unauthorized(CONVENOR_POWERS_PAUSED) : word('Only convenors can view pending or invited members') };
                return;
            }
        }

        const effectiveStatus = status ? (status === 'all' ? undefined : status) : (isConvenor ? undefined : 'active');
        // One shared answer per group, view and filters (roster-snapshots.ts), chosen only now that the checks above have
        // let this reader in: the view is part of its key, so no view is ever sent another's bytes.
        const view: RosterView = isConvenor ? 'convenor' : group.relation === 'active' ? 'member' : 'outside';
        const slot = rosterSlot(group.id, view, effectiveStatus, role);
        const keyNow = () => rosterSnapshotKey(slot, getGroupsVersion(), getMembersVersion(), avatarKeysRequired());
        // Faces behind a member-only key (G9a-2) and an invite-only group's members are for its readers alone.
        ctx.set('Cache-Control', 'private, max-age=0, must-revalidate');
        const ifNoneMatch = typeof ctx.get === 'function' ? ctx.get('If-None-Match') : ctx.headers?.['if-none-match'];
        const holds = (snap: RosterSnapshot) => Boolean(ifNoneMatch && ifNoneMatch.includes(snap.etag.replace(/^W\//, '')));
        // What a send holds besides the body itself, which the cap counts once however many send it: a small roster's
        // window is nothing, as its key's last answer was light.
        const windowOf = (snap: RosterSnapshot) => (snap.body.length < LIGHT_BYTES ? 0 : SNAPSHOT_SEND_WEIGHT);
        const send = (snap: RosterSnapshot) => {
            ctx.set('ETag', snap.etag);
            // A 304 only against the current key's snapshot, so never stale and never another view's.
            if (holds(snap)) { ctx.status = 304; return; }
            const before = rosterSnapshotSize(snap);
            sendMembersSnapshot(ctx, snap, windowOf(snap));
            noteRosterSent(slot, snap, before);
        };
        const ready = usableRosterSnapshot(slot, keyNow());
        if (ready) {
            if (holds(ready)) { ctx.set('ETag', ready.etag); ctx.status = 304; return; }
            // Under the cap too, weighed at what a send holds (a window of the shared bytes, and the bytes themselves while
            // no other send in flight holds them), and cut off at its deadline. A small one whose bytes are already held is
            // light, as its key's last answer was: straight through, never waiting behind the big ones.
            await heavyRead(ctx, 'roster-snapshot', () => send(ready), () => snapshotSendWeight(ctx, ready, windowOf(ready)));
            return;
        }
        // Under the heavy-read cap (heavy-reads.ts), weighed by this group's last roster with the same status and role: a
        // big group's waits for room or is "busy", a small one's goes straight through. Its convenors alone (any member
        // may ask) are light, and must never make the whole roster read as light too.
        await heavyRead(ctx, heavyReadKey('roster', { group: ctx.params.id, status: effectiveStatus, role }), () => {
            // Built for the versions as they are now (they may have moved while this reader waited under the cap), read in
            // the same turn as the rows. One that waited finds the snapshot an earlier reader built for that key.
            const key = keyNow();
            const snap = usableRosterSnapshot(slot, key)
                ?? storeRosterSnapshot(slot, key, view, JSON.stringify(withFormerKeys(getGroupMembers(group.id, { status: effectiveStatus, role }))));
            send(snap);
        });
    });

    // 5b. Who has been invited and has not joined yet, and who said no (engine/group-invitations.ts). Each viewer is answered
    // only what they may read, here and not in the app: a convenor sees every pending invitation and who made it; any other
    // member only the ones they made; a declined one only its sender. An invitee, someone who asked to join and a stranger
    // are refused. An invite-only group the caller has no live row in is not found, as for every route that names a group.
    router.get('/api/groups/:id/invitations', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireVisibleGroup(ctx, actor)) return;
        ctx.set('Cache-Control', 'private, no-store');
        const invitations = groupInvitationsFor(ctx.params.id, actor);
        if (!invitations) {
            ctx.status = 403;
            ctx.body = { error: word('Only members of this group can see its invitations') };
            return;
        }
        ctx.status = 200;
        ctx.body = invitations;
    });

    // 6. Invite a member or approve pending request (Convenor only)
    router.post('/api/groups/:id/members', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireVisibleGroup(ctx, actor)) return;

        const body = (ctx as any).requestBody || {};
        const memberPubkey = body.targetPubkey || body.memberPubkey;

        if (!memberPubkey) {
            ctx.status = 400;
            ctx.body = { error: 'targetPubkey or memberPubkey is required' };
            return;
        }

        const { role, action } = body;

        try {
            if (action === 'approve') {
                const member = approveGroupMember(ctx.params.id, actor, memberPubkey, body.epoch);
                ctx.status = 200;
                ctx.body = { success: true, member };
            } else {
                // An invitation reaches someone new, as starting a DM does, so a muted convenor (G3) sends none.
                // Approving someone who asked to join writes nothing anyone reads, and stays open.
                assertNotMuted(actor);
                const member = inviteGroupMember(ctx.params.id, actor, memberPubkey, role || 'member', body.epoch);
                ctx.status = 200;
                ctx.body = { success: true, member };
            }
        } catch (e: any) {
            if (respondGroupKeyError(ctx, e)) return;
            if (respondProfileRefusal(ctx, e)) return;
            const status = e.message?.includes('UNAUTHORIZED') ? 403 : 400;
            ctx.status = status;
            ctx.body = { error: memberErrorText(e, word('Failed to update member')) };
        }
    });

    // 7. Update member role (Convenor only)
    router.patch('/api/groups/:id/members/:pubkey', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireVisibleGroup(ctx, actor)) return;

        const body = (ctx as any).requestBody || {};
        const { role } = body;

        if (!role) {
            ctx.status = 400;
            ctx.body = { error: 'role is required' };
            return;
        }

        try {
            const member = setMemberRole(ctx.params.id, actor, ctx.params.pubkey, role);
            ctx.status = 200;
            ctx.body = { success: true, member };
        } catch (e: any) {
            const status = e.message?.includes('UNAUTHORIZED') ? 403 : 400;
            ctx.status = status;
            ctx.body = { error: memberErrorText(e, word('Failed to change member role')) };
        }
    });

    // 8. Remove member (Convenor or self)
    router.delete('/api/groups/:id/members/:pubkey', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireVisibleGroup(ctx, actor)) return;

        const body = (ctx as any).requestBody || {};
        try {
            // A convenor's removal carries the epoch that leaves the removed member out (§2.4); leaving carries none.
            const removed = removeGroupMember(ctx.params.id, actor, ctx.params.pubkey, body.epoch);
            ctx.status = 200;
            ctx.body = { success: removed };
        } catch (e: any) {
            if (respondGroupKeyError(ctx, e)) return;
            const status = e.message?.includes('UNAUTHORIZED') ? 403 : 400;
            ctx.status = status;
            ctx.body = { error: memberErrorText(e, word('Failed to remove member')) };
        }
    });

    // 8a. Withdraw an invitation still open (the group page's "Withdraw": a convenor, or the member who made it). Its own
    // request, never the removal above: the page's list may be minutes old, and if the person accepted since, a removal
    // would remove a member who has just joined (review of #3061). The node deletes only a row still 'invited', in the
    // same transaction as the check, and otherwise answers 409 in words that say they have joined (engine withdrawGroupInvitation).
    router.delete('/api/groups/:id/invitations/:pubkey', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireVisibleGroup(ctx, actor)) return;

        try {
            const withdrawn = withdrawGroupInvitation(ctx.params.id, actor, ctx.params.pubkey);
            ctx.status = 200;
            ctx.body = { success: withdrawn };
        } catch (e: any) {
            const msg = String(e?.message ?? '');
            if (msg === INVITATION_ALREADY_JOINED || msg === INVITATION_NOT_OPEN) {
                ctx.status = 409;
                ctx.body = { error: memberErrorText(e, msg), code: msg === INVITATION_ALREADY_JOINED ? 'already_joined' : 'invitation_not_open' };
                return;
            }
            ctx.status = msg.includes('UNAUTHORIZED') ? 403 : 400;
            ctx.body = { error: memberErrorText(e, word('Failed to withdraw the invitation')) };
        }
    });

    // 8a. Guests from other communities in the group's chat (slice G1, engine/group-guests.ts). Every route is a signed
    // active member's, refused to anyone else exactly as the chat is (requireGroupMember); inviting and removing are a
    // convenor's. A guest's key is no member here, so none of these, nor any other group route, answers a guest.
    router.get('/api/groups/:id/guests', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        ctx.set('Cache-Control', 'private, no-store');
        ctx.body = { guests: listGroupGuests(ctx.params.id, actor), max: GROUP_GUESTS_MAX, on: groupGuestsOn() };
    });

    router.post('/api/groups/:id/guests', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        const body = (ctx as any).requestBody || {};
        try {
            assertNotMuted(actor);
            ctx.status = 201;
            ctx.body = { success: true, guest: inviteGroupGuest(ctx.params.id, actor, body.card) };
        } catch (e: any) {
            if (e instanceof GroupGuestError) {
                ctx.status = e.status;
                ctx.body = { error: e.message, code: e.code };
                return;
            }
            if (respondProfileRefusal(ctx, e)) return;
            throw e;
        }
    });

    router.delete('/api/groups/:id/guests/:key', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        try {
            ctx.body = { success: true, guest: removeGroupGuest(ctx.params.id, actor, ctx.params.key) };
        } catch (e: any) {
            if (!(e instanceof GroupGuestError)) throw e;
            ctx.status = e.status;
            ctx.body = { error: e.message, code: e.code };
        }
    });

    // 8b. Hand the lead convenor over (the lead only, 2026-09-23). The new lead must be an active convenor or an
    // active member, who becomes a convenor in the same step. It is the only way the lead moves by hand: nobody
    // can remove or demote a lead, so there is no route that takes the lead off someone.
    router.post('/api/groups/:id/lead', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireVisibleGroup(ctx, actor)) return;

        const body = (ctx as any).requestBody || {};
        const targetPubkey = body.targetPubkey || body.memberPubkey;
        if (!targetPubkey || typeof targetPubkey !== 'string') {
            ctx.status = 400;
            ctx.body = { error: 'targetPubkey is required' };
            return;
        }

        try {
            const member = handOverGroupLead(ctx.params.id, actor, targetPubkey);
            ctx.status = 200;
            ctx.body = { success: true, member };
        } catch (e: any) {
            ctx.status = e.message?.includes('UNAUTHORIZED') ? 403 : 400;
            ctx.body = { error: memberErrorText(e, word('Failed to hand the lead over')) };
        }
    });

    // 9. Update group details or policy (Convenor only)
    router.patch('/api/groups/:id', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireVisibleGroup(ctx, actor)) return;

        const body = (ctx as any).requestBody || {};
        const { name, description, avatarUrl, category, joinPolicy } = body;

        if (avatarUrl !== undefined && avatarUrl !== null && avatarUrl !== '') {
            const avatarRefusal = routePhotoValueRefusal(avatarUrl);
            if (avatarRefusal) {
                ctx.status = 400;
                ctx.body = { error: photoRefusalText(avatarRefusal, AVATAR_FORMAT_ERROR) };
                return;
            }
        }

        try {
            let group;
            if (joinPolicy && !name && !description && !avatarUrl && !category) {
                group = updateGroupPolicy(ctx.params.id, actor, joinPolicy);
            } else {
                // New words or a new picture on the group's card (G3); a join-policy change alone writes neither.
                assertNotMuted(actor);
                group = updateGroup(ctx.params.id, actor, { name, description, avatarUrl, category, joinPolicy });
            }
            ctx.status = 200;
            ctx.body = { success: true, group };
        } catch (e: any) {
            if (respondProfileRefusal(ctx, e)) return;
            const status = e.message?.includes('UNAUTHORIZED') ? 403 : 400;
            ctx.status = status;
            ctx.body = { error: memberErrorText(e, word('Failed to update group')) };
        }
    });

    // 11. The group's chat (decision 3): active members read; convenors and members post; convenors remove.
    router.get('/api/groups/:id/chat', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        const limit = Math.min(clampLimit(ctx.query.limit), 100);
        const offset = clampOffset(ctx.query.offset);
        try {
            ctx.body = getGroupThread(ctx.params.id, actor, limit, offset);
        } catch (e: any) {
            const msg = memberErrorText(e, 'Could not open the group chat');
            ctx.status = groupChatStatus(msg);
            ctx.body = { error: msg };
        }
    });

    router.post('/api/groups/:id/chat/message', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        // A row per call in a room that pushes to every member: throttled per signed member, in the chat bucket
        // (not the per-IP auth limiter that also guards recovery and pairing).
        if (!chatRateLimit(ctx, actor)) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        const body = (ctx as any).requestBody || {};
        // An app from before group chats were locked sends { text }: told to update, nothing stored (§14.2).
        if (body.text !== undefined && body.ciphertext === undefined) {
            ctx.status = 400;
            ctx.body = { error: GROUP_CHAT_UPDATE_APP, code: 'not_encrypted' };
            return;
        }
        let clientId: string | undefined;
        if (body.clientId !== undefined && body.clientId !== null) {
            if (typeof body.clientId !== 'string' || !UUID_V4.test(body.clientId)) {
                ctx.status = 400;
                ctx.body = { error: 'clientId must be a UUID v4' };
                return;
            }
            clientId = body.clientId.toLowerCase();
        }
        // A reply quotes a message in THIS chat (chat parity, 2026-09-23), named in the metadata and bound into the sealed
        // line; the engine checks it is in this conversation and is not a system line. A photo line is type 'image' with its
        // sealed photo as `attachment` (DESIGN-group-chat-photos-fable.md §2.2), checked by the engine as the words are.
        try {
            // A muted member (G3) sends nothing anyone else reads.
            assertNotMuted(actor);
            const message = postGroupThreadMessage(ctx.params.id, actor, {
                ciphertext: body.ciphertext, nonce: body.nonce, metadata: body.metadata, type: body.type, attachment: body.attachment,
            }, clientId);
            ctx.status = 201;
            ctx.body = { success: true, message };
        } catch (e: any) {
            if (respondGroupKeyError(ctx, e)) return;
            if (respondProfileRefusal(ctx, e)) return;
            const msg = memberErrorText(e, 'Could not post the message');
            // A server fault (the database, the store) is a 500, so the app sends the line again under the same id (#672).
            ctx.status = e?.code === 'ID_CONFLICT' ? 409 : isServerFault(e) ? 500 : groupChatStatus(msg);
            ctx.body = { error: msg };
        }
    });

    // 11b. The chat's keys (group chats step 2; group chat encryption design Appendix A, provenance design §5.3). Every
    // route is a signed member's, the group in the path, refused to anyone who is not an active member exactly as the
    // chat is (requireGroupMember: an invite-only group answers an outsider 404). Observers hold the key: they read.
    router.get('/api/groups/:id/keys', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        const after = typeof ctx.query.after === 'string' && /^\d{1,9}$/.test(ctx.query.after) ? Number(ctx.query.after) : undefined;
        let epochs: number[] | undefined;
        if (typeof ctx.query.epochs === 'string' && ctx.query.epochs) {
            const list = ctx.query.epochs.split(',');
            if (list.length > GROUP_KEYS_PAGE || !list.every((e) => /^\d{1,9}$/.test(e))) {
                ctx.status = 400;
                ctx.body = { error: `epochs is a comma-separated list of at most ${GROUP_KEYS_PAGE} epoch numbers` };
                return;
            }
            epochs = list.map(Number);
        }
        ctx.set('Cache-Control', 'private, no-store');
        ctx.body = getGroupKeys(ctx.params.id, actor, { after, epochs });
    });

    router.get('/api/groups/:id/keys/missing', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        ctx.set('Cache-Control', 'private, no-store');
        ctx.body = getMissingGroupWraps(ctx.params.id, actor);
    });

    // A re-keyed member's old key's wraps (DESIGN-group-history-after-rekey-fable.md §3): only that key's seed opens them.
    router.get('/api/groups/:id/keys/former', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        const after = typeof ctx.query.after === 'string' && /^\d{1,9}$/.test(ctx.query.after) ? Number(ctx.query.after) : undefined;
        ctx.set('Cache-Control', 'private, no-store');
        ctx.body = getFormerGroupWraps(ctx.params.id, actor, { after });
    });

    router.get('/api/groups/:id/keys/:epoch/wraps', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        if (!/^\d{1,9}$/.test(ctx.params.epoch)) {
            ctx.status = 400;
            ctx.body = { error: word('An epoch is a whole number') };
            return;
        }
        try {
            ctx.set('Cache-Control', 'private, no-store');
            ctx.body = getGroupEpochWraps(ctx.params.id, actor, Number(ctx.params.epoch));
        } catch (e) {
            if (!respondGroupKeyError(ctx, e)) throw e;
        }
    });

    router.post('/api/groups/:id/keys/epoch', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!chatRateLimit(ctx, actor)) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        const body = (ctx as any).requestBody || {};
        try {
            ctx.status = 201;
            ctx.body = { success: true, ...rotateGroupEpoch(ctx.params.id, actor, body.epoch) };
        } catch (e) {
            if (!respondGroupKeyError(ctx, e)) throw e;
        }
    });

    router.post('/api/groups/:id/keys/wrap', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!chatRateLimit(ctx, actor)) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        const body = (ctx as any).requestBody || {};
        try {
            ctx.status = 201;
            ctx.body = { success: true, ...storeGroupTopUp(ctx.params.id, actor, body) };
        } catch (e) {
            if (!respondGroupKeyError(ctx, e)) throw e;
        }
    });

    // A member refuses their own wrap that does not open (DESIGN-group-chat-epochs-over-time-fable.md §1): body
    // `{ wrapper, ephPub }`. The slot shows in …/keys/missing again; the refused wrapper may not fill it.
    router.post('/api/groups/:id/keys/:epoch/reject', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!chatRateLimit(ctx, actor)) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        if (!/^\d{1,9}$/.test(ctx.params.epoch)) {
            ctx.status = 400;
            ctx.body = { error: word('An epoch is a whole number') };
            return;
        }
        const body = (ctx as any).requestBody || {};
        try {
            ctx.body = { success: true, ...rejectGroupWrap(ctx.params.id, actor, Number(ctx.params.epoch), body) };
        } catch (e) {
            if (!respondGroupKeyError(ctx, e)) throw e;
        }
    });

    // 11c. Report one line of the chat, with its key (DESIGN-group-chat-photos-fable.md §5 S6; encryption design §13):
    // { messageId, reason, disclosure: { epoch, mk } }. The reporter is the signer, never the body; the line is one they
    // may read now, as its words and its photo are served (groupChatRole + groupLineForReader), and any other answers as an
    // id nobody has, a group they are not in included. The node keeps the key with the report and opens nothing here: the
    // moderators' view opens that one line (routes/admin.ts, engine/group-chat-report.ts). One report per reporter per
    // message (routes/message-report.ts). A guest's line (a guest from another community): filed here the same, and a
    // complaint goes to the guest's home (engine/relay-complaint.ts tellHomeOf; the minute timer tries again).
    router.post('/api/groups/:id/chat/report', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        let checked;
        try {
            checked = checkGroupLineReport(ctx.params.id, actor, (ctx as any).requestBody || {});
        } catch (e) {
            if (!(e instanceof GroupLineReportError)) throw e;
            ctx.status = e.status;
            ctx.body = { error: e.message, code: e.code };
            return;
        }
        let filed: string | null = null;
        fileMessageReport(ctx, actor, checked.messageId, checked.reason, () => {
            const report = submitGroupLineReport(actor, checked);
            filed = report?.id ?? null;
            return report;
        });
        // Told after the answer is decided, before it goes, as a report of an outside line is (routes/relay.ts).
        if (filed && checked.authorHome) await tellHomeOf(filed);
    });

    router.post('/api/groups/:id/chat/remove', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        const body = (ctx as any).requestBody || {};
        const messageId = body.messageId;
        if (!messageId || typeof messageId !== 'string') {
            ctx.status = 400;
            ctx.body = { error: 'messageId is required' };
            return;
        }
        try {
            ctx.body = { success: true, message: removeGroupThreadMessage(ctx.params.id, messageId, actor) };
        } catch (e: any) {
            const msg = memberErrorText(e, 'Could not remove the message');
            ctx.status = groupChatStatus(msg);
            ctx.body = { error: msg };
        }
    });

    // 12. Convenor succession (answer B): only when the group's only convenor has been silent for 30 days.
    router.get('/api/groups/:id/succession', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        try {
            ctx.body = getGroupSuccession(ctx.params.id, actor);
        } catch (e: any) {
            const msg = memberErrorText(e, 'Could not load the convenor vote');
            ctx.status = groupChatStatus(msg);
            ctx.body = { error: msg };
        }
    });

    router.post('/api/groups/:id/succession/propose', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        const body = (ctx as any).requestBody || {};
        const candidate = body.candidatePubkey;
        if (!candidate || typeof candidate !== 'string') {
            ctx.status = 400;
            ctx.body = { error: 'candidatePubkey is required' };
            return;
        }
        try {
            const res = proposeGroupConvenor(ctx.params.id, actor, candidate);
            ctx.body = { success: true, ...res };
        } catch (e: any) {
            const msg = memberErrorText(e, 'Could not propose a convenor');
            ctx.status = groupChatStatus(msg);
            ctx.body = { error: msg };
        }
    });

    router.post('/api/groups/:id/succession/:proposalId/vote', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireGroupMember(ctx, ctx.params.id, actor)) return;
        const body = (ctx as any).requestBody || {};
        const choice = body.choice;
        if (choice !== 'yes' && choice !== 'no') {
            ctx.status = 400;
            ctx.body = { error: "choice must be 'yes' or 'no'" };
            return;
        }
        const prop = db.prepare('SELECT group_id FROM group_convenor_proposals WHERE id = ?').get(ctx.params.proposalId) as any;
        if (!prop || prop.group_id !== ctx.params.id) {
            ctx.status = 404;
            ctx.body = { error: word('Convenor proposal not found') };
            return;
        }
        try {
            const res = voteGroupConvenor(ctx.params.proposalId, actor, choice);
            ctx.body = { success: true, ...res };
        } catch (e: any) {
            const msg = memberErrorText(e, 'Could not record the vote');
            ctx.status = groupChatStatus(msg);
            ctx.body = { error: msg };
        }
    });

    // 10. Convenor moderation: delete post in group
    router.delete('/api/groups/:id/posts/:postId', async (ctx) => {
        const actor = requireAuth(ctx);
        if (!actor) return;
        if (!requireVisibleGroup(ctx, actor)) return;

        try {
            const deleted = deleteGroupPost(ctx.params.id, actor, ctx.params.postId);
            ctx.status = 200;
            ctx.body = { success: deleted };
        } catch (e: any) {
            const status = e.message?.includes('UNAUTHORIZED') ? 403 : 400;
            ctx.status = status;
            ctx.body = { error: memberErrorText(e, word('Failed to delete group post')) };
        }
    });

    return router;
}
