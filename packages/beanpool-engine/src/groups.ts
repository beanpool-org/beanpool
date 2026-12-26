// Groups, convenor moderation, and group membership engine.
// Docs: docs/the-commons.md §9 (Item 10)
//
// A group is an audience scope and NOTHING else:
// - It holds no money, grants no trust, confers no node role, and is never linked to an enterprise.
// - Separate role table: group_members (convenor | member | observer), plus ONE lead convenor per group
//   (groups.lead_pubkey, 2026-09-23).
// - Join policies: open | request_to_join | invite_only.
//
// THE LEAD CONVENOR (Marty's decision, 2026-09-23; mirrors the enterprise lead keeper, docs/the-commons.md §2.3):
//  - Any convenor can approve, invite and remove members and observers, promote someone to convenor, remove
//    posts and messages, and edit the group and its join policy.
//  - Only the lead can remove or demote a convenor.
//  - NOBODY can remove or demote the lead — not another convenor, and not a node admin (admins hold no power
//    over groups today, and this change gives them none).
//  - The lead changes by hand-over, by stepping down or leaving (hand over first while anyone else is active),
//    or by the 30-day-silence vote (apps/server/src/engine/group-succession.ts). No community Decision names a
//    group's lead as its subject, so that is not a route today.
//
// A SUSPENDED CONVENOR (FABLE-sec-roles, 2026-10-01): while a convenor's account is suspended, every convenor power
// rests — they keep the role, and the lead if they hold it, and it all comes back the moment the suspension ends.
// Each mutator below asks assertConvenorPowersActive after its role test, and a suspended member joins no group
// (not by joining, and not by a convenor approving their request).
// Nothing about who is a convenor or who leads changes: the role tests still read group_members alone, so a
// suspension never moves a group's lead (docs/the-commons.md, "A suspended lead is still the lead").
// Every route goes through this file, so there is one place the rules live.

import { unauthorized } from './refusal-code.js';
import type Database from 'better-sqlite3';
import {
    type Group,
    type GroupMember,
    type GroupRole,
    type JoinPolicy,
    type GroupCategory,
    type GroupMemberStatus,
    isGroupRole,
    isJoinPolicy,
    isGroupCategory,
    isGroupMemberStatus,
    DEFAULT_GROUP_CATEGORY,
    avatarUrlOf,
    groupPictureUrlOf,
    isSelfGroupPictureUrl,
    MAX_PICTURE_BYTES,
    GROUP_DESCRIPTION_LIMIT,
    GROUP_DESCRIPTION_TOO_LONG,
    GROUP_NAME_LIMIT,
    LIST_PREVIEW_CHARS,
    fitsTextLimit,
    isPreviewed,
    previewText,
    replaceLoneSurrogates,
    word,
    bundledGroupEmblem,
} from '@beanpool/core';
import { isSuspendedAccount, memberPhotoColumnsOf, type MemberPhotoColumns } from './members.js';
import { likeContains } from './like.js';

export type {
    Group,
    GroupMember,
    GroupRole,
    JoinPolicy,
    GroupCategory,
    GroupMemberStatus
};

type Db = Database.Database;

export interface CreateGroupParams {
    id?: string;
    name: string;
    slug?: string;
    description?: string;
    avatarUrl?: string;
    category?: GroupCategory;
    joinPolicy?: JoinPolicy;
    createdBy: string;
    /** A place circle (apps/server engine/place-circles.ts). No route passes these: only the node's own run makes one. */
    kind?: 'circle';
    placeCell?: string;
}

export interface UpdateGroupParams {
    name?: string;
    description?: string;
    avatarUrl?: string;
    category?: GroupCategory;
    joinPolicy?: JoinPolicy;
}

export interface ListGroupsFilter {
    category?: string;
    query?: string;
    memberPubkey?: string;
    limit?: number;
    offset?: number;
}

export function slugifyGroupName(name: string): string {
    return name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 50) || 'group';
}

const SLUG_SUFFIX_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

/**
 * A new group's slug: the name's slug plus a random suffix, on every group. A counter only on a clash
 * ("quiet-circle-2") told whoever made a group that a group they cannot see already had that name: an invite-only
 * group's existence confirmed by guessing its name. With a suffix on every slug, a taken name and a fresh one come
 * back looking alike, and a clash on the whole slug just draws again. Slugs made before this keep their form.
 */
export function ensureUniqueSlug(db: Db, baseSlug: string): string {
    const base = baseSlug.slice(0, 43);
    while (true) {
        const bytes = crypto.getRandomValues(new Uint8Array(6));
        const suffix = Array.from(bytes, b => SLUG_SUFFIX_ALPHABET[b & 31]).join('');
        const slug = `${base}-${suffix}`;
        if (!db.prepare("SELECT 1 FROM groups WHERE slug = ?").get(slug)) return slug;
    }
}

// ===================== THE GROUP'S WORDS (#1493) =====================
//
// A group's name and description are held to their limits (@beanpool/core text-limits.ts) where a member writes them:
// here, in createGroup and updateGroup, which every route goes through. Unbounded, one description could be the whole
// 2 MB request body, and every group read sent it: 100 open groups at 1.9 MB ran a node held to a 256 MB heap out of memory
// on one read of the list of groups (#1490's deciding review).
//
// A row stored before the limit, longer than it, is kept as it is: nothing on disk is cut, a standby's import copies it
// as the main node holds it (the server's engine/sync.ts, as #1486 left group pictures), and an edit that sends it back
// unchanged, or sends back the preview a list gave for it, leaves it as it is. A list of groups sends at most
// LIST_PREVIEW_CHARS of it (listGroups, groupAsListed); the group's own card sends it whole.

const GROUP_NAME_LENGTH = `Group name must be between 1 and ${GROUP_NAME_LIMIT.chars} characters`;
/** The refusal of a description that is not text. */
export const GROUP_DESCRIPTION_NOT_TEXT = "A group's description must be text.";

/** A group's name as it is stored (trimmed), or a refusal. */
function groupNameIn(name: unknown): string {
    const trimmed = typeof name === 'string' ? replaceLoneSurrogates(name.trim()) : '';
    if (trimmed.length < 1 || !fitsTextLimit(trimmed, GROUP_NAME_LIMIT)) throw new Error(GROUP_NAME_LENGTH);
    return trimmed;
}

/** A new description as it is stored (trimmed; empty is none), or a refusal: not text, or over GROUP_DESCRIPTION_LIMIT. */
function groupDescriptionIn(description: unknown): string | null {
    if (description === undefined || description === null) return null;
    if (typeof description !== 'string') throw new Error(GROUP_DESCRIPTION_NOT_TEXT);
    const trimmed = replaceLoneSurrogates(description.trim());
    if (!fitsTextLimit(trimmed, GROUP_DESCRIPTION_LIMIT)) throw new Error(GROUP_DESCRIPTION_TOO_LONG);
    return trimmed || null;
}

/**
 * An edit's description against the one stored: `undefined` when it leaves it as it is (the same text, or the preview a
 * list gave for a longer one, sent back by an app that read the list), else the new one, held to the limit.
 */
function editedGroupDescription(sent: unknown, stored: string | null): string | null | undefined {
    if (typeof sent === 'string' && stored !== null) {
        const trimmed = sent.trim();
        if (trimmed === stored.trim()) return undefined;
        if (isPreviewed(stored) && (sent === previewText(stored) || trimmed === previewText(stored).trim())) return undefined;
    }
    return groupDescriptionIn(sent);
}

/**
 * A description as a standby's import stores it (the server's engine/sync.ts): exactly as the main node holds it, longer
 * than GROUP_DESCRIPTION_LIMIT included. The limit is on a member's new words, and a copy writes none: it is the rule for
 * a row stored before the limit, applied to a row stored elsewhere. Never cut and never refused, so no row is dropped and
 * the copy hashes as the main node's (replica-hashes.ts). A value that is not text (no node stores one) is none, rather
 * than a throw that would roll the whole copy back.
 */
export function groupDescriptionAsCopied(value: unknown): string | null {
    return typeof value === 'string' ? value : null;
}

/**
 * A group as a list or a broadcast sends it: its description cut to LIST_PREVIEW_CHARS and marked `descriptionTruncated`
 * when it is longer. The group's own card (getGroup) sends it whole.
 */
export function groupAsListed<T extends Group>(group: T): T {
    if (!isPreviewed(group.description)) return group;
    return { ...group, description: previewText(group.description!), descriptionTruncated: true };
}

export function createGroup(db: Db, params: CreateGroupParams): Group {
    const trimmedName = groupNameIn(params.name);
    const description = groupDescriptionIn(params.description);

    const category: GroupCategory = params.category ?? DEFAULT_GROUP_CATEGORY;
    if (!isGroupCategory(category)) {
        throw new Error(`Invalid group category: ${category}`);
    }

    const joinPolicy: JoinPolicy = params.joinPolicy ?? 'open';
    if (!isJoinPolicy(joinPolicy)) {
        throw new Error(`Invalid join policy: ${joinPolicy}`);
    }

    // A visitor's row (members.is_visitor) starts no group, as a key with no row starts none.
    const member = db.prepare("SELECT public_key, status, is_visitor FROM members WHERE public_key = ?").get(params.createdBy) as any;
    if (!member || member.is_visitor || member.status === 'pruned') {
        throw new Error(word('Creator member not found or pruned'));
    }
    // A suspended account starts no group: its creator would be the lead convenor of a group listed to every member,
    // and no route deletes a group. Same refusal as joining one.
    if (isSuspendedAccount(db, params.createdBy)) throw new Error(unauthorized(GROUP_START_PAUSED));

    // Every group has a picture: a value the node would keep as none (empty, a member's avatar URL, this node's own group
    // picture URL; groupPictureColumnsOf) gives the category's emblem, as nothing sent does.
    const avatarUrl = groupPictureColumnsOf(params.avatarUrl) ? params.avatarUrl! : bundledGroupEmblem(category);
    assertGroupPictureFits(avatarUrl);

    const rawSlug = params.slug ? slugifyGroupName(params.slug) : slugifyGroupName(trimmedName);
    const slug = ensureUniqueSlug(db, rawSlug);
    const id = params.id || crypto.randomUUID();
    const now = new Date().toISOString();

    db.transaction(() => {
        db.prepare(`
            INSERT INTO groups (id, name, slug, description, category, created_by, lead_pubkey, join_policy, created_at, updated_at, kind, place_cell)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            id,
            trimmedName,
            slug,
            description,
            category,
            params.createdBy,
            // The creator is the first lead convenor. Nothing else is special about them — exactly the enterprise
            // rule ("the creator is the first lead keeper", docs/the-commons.md §2.3).
            params.createdBy,
            joinPolicy,
            now,
            now,
            params.kind ?? null,
            params.placeCell ?? null
        );

        // Creator is the initial convenor with active status
        db.prepare(`
            INSERT INTO group_members (group_id, member_pubkey, role, status, joined_at, updated_at, role_since)
            VALUES (?, ?, 'convenor', 'active', ?, ?, ?)
        `).run(id, params.createdBy, now, now, now);

        // The picture by its one writer; the row keeps the stamp it was made with (the writer's touch would move it).
        if (setGroupPicture(db, id, avatarUrl)) {
            // Only when the picture's write moved it: restoring a stamp the row already holds is an update that changes
            // nothing, which the touch trigger answers with a fresh stamp (a picture written in the same millisecond).
            db.prepare('UPDATE groups SET updated_at = ? WHERE id = ? AND updated_at IS NOT ?').run(now, id, now);
        }
    })();

    const created = getGroup(db, id, params.createdBy);
    if (!created) {
        throw new Error(word('Failed to create group'));
    }
    return created;
}

/**
 * A member's photo as a group read hands it out: its URL (avatarUrlOf, from the row's avatar_ref), never the photo, or
 * undefined for none. A roster, a list of groups and every group a broadcast carries name people by the row; reading
 * each one's photo (~27 KB) ran a 256 MB heap out of memory at one open group of ~6,400 members with photos (#1478),
 * as the member list did before #1475. Both apps render the URL as they render the member list's.
 */
function memberAvatarUrl(publicKey: string | null | undefined, avatarRef: string | null | undefined): string | undefined {
    return publicKey ? avatarUrlOf(publicKey, avatarRef) ?? undefined : undefined;
}

// ===================== THE GROUP'S OWN PICTURE (#1486) =====================
//
// Kept as members' photos are since #1475: the picture in its own table (`group_pictures`), and in the group's row only
// its reference (`avatar_ref`, @beanpool/core avatarRefOf) and size (`avatar_bytes`), written together by one writer
// (setGroupPicture). A list of groups, a group's card, "your groups", the chat's header and every group_created /
// group_updated carry `groupPictureUrlOf(id, avatar_ref)`, never the picture: stored in the row and sent with it, 100
// open groups with a 1.84 MB picture each ran a 256 MB heap out of memory on one read of the list (#1484's deciding
// review). The URL opens the picture at `/api/groups/:id/picture`, only with its key (the server's engine/avatar-keys.ts).

/** A picture refused for its size: more image bytes than a member's photo may hold (MAX_PICTURE_BYTES). */
export const GROUP_PICTURE_TOO_LARGE = 'That picture is too large. Please choose a smaller one.';

/**
 * The image bytes a stored picture value holds: a data URL's or bare base64's decoded size (worked out from its length,
 * nothing decoded), any other text's own size.
 */
export function pictureBytesOf(value: string): number {
    const trimmed = value.trim();
    const data = /^data:[^,]*;base64,([\s\S]*)$/i.exec(trimmed);
    if (data) return Buffer.byteLength(data[1].replace(/\s+/g, ''), 'base64');
    if (/^[A-Za-z0-9+/=_\-\s]+$/.test(trimmed)) return Buffer.byteLength(trimmed.replace(/\s+/g, ''), 'base64');
    return Buffer.byteLength(trimmed, 'utf8');
}

/** Refuses a group picture bigger than a member's photo may be (MAX_PICTURE_BYTES), before anything is written. */
function assertGroupPictureFits(value: unknown): void {
    if (typeof value === 'string' && !isSelfGroupPictureUrl(value) && pictureBytesOf(value) > MAX_PICTURE_BYTES) {
        throw new Error(GROUP_PICTURE_TOO_LARGE);
    }
}

/**
 * What a group's picture is kept as (memberPhotoColumnsOf's rule): the picture exactly as set, its reference and its
 * size. Null for a value the node does not serve: empty, a member's avatar URL or this node's own group picture URL sent
 * back. Such a group has no picture.
 */
export function groupPictureColumnsOf(stored: string | null | undefined): MemberPhotoColumns | null {
    if (isSelfGroupPictureUrl(stored)) return null;
    return memberPhotoColumnsOf(stored);
}

/** A group's picture as it was set (group_pictures.picture), or null when it has none. */
export function getGroupPicture(db: Db, groupId: string): string | null {
    const row = db.prepare('SELECT picture FROM group_pictures WHERE group_id = ?').get(groupId) as { picture: string } | undefined;
    return row?.picture ?? null;
}

/**
 * Sets a group's picture to `stored` (null, or a value the node does not serve: none): its group_pictures row and the
 * group row's `avatar_ref` and `avatar_bytes`, together. The ONE writer of a group's picture, so the reference always
 * names the picture held. Writes nothing when both already hold it, or when there is no such group. Any change writes the
 * row's two columns, which the touch trigger (schema.sql groups_touch_updated_at) stamps, so a standby's delta carries
 * it: group_pictures travels in its group's row (the server's engine/replication-manifest.ts). One transaction of its
 * own, nested as a savepoint in a caller's. Returns whether anything changed.
 *
 * On a node whose boot has not finished moving pictures out of the rows (the server's db.ts moveGroupPicturesOutOfRows,
 * stopped part way, so `groups.avatar_url` is still there), it also clears the group's old inline picture on every call,
 * as setMemberPhoto does: the resumed move moves only a row whose `avatar_url` is still set, so a picture set or removed
 * since the move began is never overwritten by the one before it.
 */
export function setGroupPicture(db: Db, groupId: string, stored: string | null | undefined): boolean {
    return db.transaction(() => {
        const held = db.prepare('SELECT avatar_ref, avatar_bytes FROM groups WHERE id = ?').get(groupId) as
            { avatar_ref: string | null; avatar_bytes: number | null } | undefined;
        if (!held) return false;
        const next = groupPictureColumnsOf(stored);
        const heldPicture = getGroupPicture(db, groupId);
        const clearedInline = clearInlineGroupPicture(db, groupId);
        const setRow = db.prepare('UPDATE groups SET avatar_ref = ?, avatar_bytes = ? WHERE id = ?');
        if (next === null) {
            if (!clearedInline && heldPicture === null && held.avatar_ref === null && held.avatar_bytes === null) return false;
            db.prepare('DELETE FROM group_pictures WHERE group_id = ?').run(groupId);
            setRow.run(null, null, groupId);
            return true;
        }
        if (!clearedInline && heldPicture === next.photo && held.avatar_ref === next.ref && held.avatar_bytes === next.bytes) return false;
        if (heldPicture !== next.photo) {
            db.prepare(`INSERT INTO group_pictures (group_id, picture) VALUES (?, ?)
                        ON CONFLICT(group_id) DO UPDATE SET picture = excluded.picture`).run(groupId, next.photo);
        }
        setRow.run(next.ref, next.bytes, groupId);
        return true;
    })();
}

/** Clears a group's picture from its row (`groups.avatar_url`) where that column is still there (setGroupPicture). */
function clearInlineGroupPicture(db: Db, groupId: string): boolean {
    if (!db.prepare(`SELECT 1 FROM pragma_table_info('groups') WHERE name = 'avatar_url'`).get()) return false;
    return db.prepare('UPDATE groups SET avatar_url = NULL WHERE id = ? AND avatar_url IS NOT NULL').run(groupId).changes > 0;
}

/** The group row's columns a group read is made from, never the picture (not in the row) nor any column it doesn't use. */
const GROUP_COLUMNS = 'g.id, g.name, g.slug, g.description, g.avatar_ref, g.category, g.created_by, g.join_policy, g.kind, g.created_at, g.updated_at';
/**
 * The same for a list, with no more of a description than its preview needs (#1493): SQLite's substr counts characters
 * (code points), and LIST_PREVIEW_CHARS + 1 of them always hold the preview (previewText counts UTF-16 units, never fewer)
 * and show whether there is more. The rest of a long one never leaves the database.
 */
const LISTED_GROUP_COLUMNS = GROUP_COLUMNS.replace('g.description', `substr(g.description, 1, ${LIST_PREVIEW_CHARS + 1}) AS description`);

/** A group's picture as every group read hands it out: its URL (groupPictureUrlOf), or undefined for none. */
function groupPictureUrl(row: { id: string; avatar_ref?: string | null }): string | undefined {
    return groupPictureUrlOf(row.id, row.avatar_ref) ?? undefined;
}

export function getGroup(db: Db, idOrSlug: string, viewerPubkey?: string): Group | null {
    // convenor_pubkey is the LEAD convenor: "the group's convenor", wherever one name is shown, is the person who
    // leads it. Group info in both apps reads these fields, so naming the lead there needs no second query.
    const row = db.prepare(`
        SELECT ${GROUP_COLUMNS},
               (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id AND gm.status = 'active') as member_count,
               ${leadPubkeySql('g')} as convenor_pubkey,
               m.callsign as convenor_callsign,
               m.avatar_ref as convenor_avatar_ref
        FROM groups g
        LEFT JOIN members m ON m.public_key = ${leadPubkeySql('g')}
        WHERE g.id = ? OR g.slug = ?
    `).get(idOrSlug, idOrSlug) as any;

    if (!row) return null;

    let viewerRole: GroupRole | undefined;
    let viewerStatus: GroupMemberStatus | undefined;
    let viewerInvitedBy: { pubkey: string; callsign?: string; avatarUrl?: string } | undefined;
    if (viewerPubkey) {
        const membership = db.prepare(`
            SELECT gm.role, gm.status, gm.invited_by, inv.callsign AS inviter_callsign, inv.avatar_ref AS inviter_avatar_ref
            FROM group_members gm LEFT JOIN members inv ON inv.public_key = gm.invited_by
            WHERE gm.group_id = ? AND gm.member_pubkey = ?
        `).get(row.id, viewerPubkey) as any;
        if (membership) {
            // A removed row is a record, not a membership: no role, so no app lists it among "your groups".
            viewerRole = membership.status === 'removed' ? undefined : membership.role as GroupRole;
            viewerStatus = membership.status as GroupMemberStatus;
            // Who asked them, for the invite landing (groups slice 2). Only ever the viewer's own invitation.
            if (membership.status === 'invited' && membership.invited_by) {
                viewerInvitedBy = {
                    pubkey: membership.invited_by,
                    callsign: membership.inviter_callsign || undefined,
                    avatarUrl: memberAvatarUrl(membership.invited_by, membership.inviter_avatar_ref),
                };
            }
        }
    }

    return {
        id: row.id,
        name: row.name,
        slug: row.slug,
        description: row.description || undefined,
        avatarUrl: groupPictureUrl(row),
        category: row.category as GroupCategory,
        createdBy: row.created_by,
        joinPolicy: row.join_policy as JoinPolicy,
        kind: row.kind ?? undefined,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        memberCount: row.member_count ?? 0,
        convenorPubkey: row.convenor_pubkey || undefined,
        convenorCallsign: row.convenor_callsign || undefined,
        convenorAvatarUrl: memberAvatarUrl(row.convenor_pubkey, row.convenor_avatar_ref),
        leadPubkey: row.convenor_pubkey || null,
        leadCallsign: row.convenor_callsign || undefined,
        viewerRole,
        viewerStatus,
        viewerInvitedBy,
    };
}

/**
 * A page of groups. Each description is its preview (groupAsListed): a list of 200 groups is at most 200 previews, however
 * long a description stored before its limit is (#1493). The group's own card (getGroup) sends it whole.
 */
export function listGroups(db: Db, filter?: ListGroupsFilter, viewerPubkey?: string): Group[] {
    let query = `
        SELECT ${LISTED_GROUP_COLUMNS},
               (SELECT COUNT(*) FROM group_members gm WHERE gm.group_id = g.id AND gm.status = 'active') as member_count,
               ${leadPubkeySql('g')} as convenor_pubkey,
               m.callsign as convenor_callsign,
               m.avatar_ref as convenor_avatar_ref
        FROM groups g
        LEFT JOIN members m ON m.public_key = ${leadPubkeySql('g')}
        WHERE 1=1
    `;
    const params: any[] = [];

    // An invite_only group is not advertised. The broadcast path already treats non-open groups as private
    // (state-engine.ts scopes group_created/group_updated to active members); without this the fetch path
    // contradicted it, handing every private group's name, description, member count and convenor to anyone
    // who asked. open and request_to_join stay listed for everyone — a request_to_join group nobody can see
    // is a group nobody can ask to join.
    if (viewerPubkey) {
        query += " AND (g.join_policy != 'invite_only' OR EXISTS (SELECT 1 FROM group_members gmv WHERE gmv.group_id = g.id AND gmv.member_pubkey = ? AND gmv.status != 'removed'))";
        params.push(viewerPubkey);
    } else {
        query += " AND g.join_policy != 'invite_only'";
    }

    if (filter?.memberPubkey) {
        query += " AND g.id IN (SELECT group_id FROM group_members WHERE member_pubkey = ? AND status = 'active')";
        params.push(filter.memberPubkey);
    }

    if (filter?.category && filter.category !== 'all') {
        query += " AND g.category = ?";
        params.push(filter.category);
    }

    if (filter?.query && filter.query.trim()) {
        // The text taken literally: a `%` or `_` someone types is that character, not a wildcard.
        query += " AND (g.name LIKE ? ESCAPE '\\' OR g.description LIKE ? ESCAPE '\\')";
        const term = likeContains(filter.query.trim());
        params.push(term, term);
    }

    query += " ORDER BY g.updated_at DESC, g.created_at DESC";

    if (filter?.limit) {
        query += " LIMIT ? OFFSET ?";
        params.push(filter.limit, filter.offset || 0);
    }

    const rows = db.prepare(query).all(...params) as any[];
    if (rows.length === 0) return [];

    const groupIds = rows.map(r => r.id);
    const viewerMap = new Map<string, { role: GroupRole | undefined; status: GroupMemberStatus }>();
    if (viewerPubkey && groupIds.length > 0) {
        const placeholders = groupIds.map(() => '?').join(',');
        const memberships = db.prepare(
            `SELECT group_id, role, status FROM group_members WHERE member_pubkey = ? AND group_id IN (${placeholders})`
        ).all(viewerPubkey, ...groupIds) as any[];
        for (const m of memberships) {
            viewerMap.set(m.group_id, {
                role: m.status === 'removed' ? undefined : m.role as GroupRole,
                status: m.status as GroupMemberStatus,
            });
        }
    }

    return rows.map(row => groupAsListed({
        id: row.id,
        name: row.name,
        slug: row.slug,
        description: row.description || undefined,
        avatarUrl: groupPictureUrl(row),
        category: row.category as GroupCategory,
        createdBy: row.created_by,
        joinPolicy: row.join_policy as JoinPolicy,
        kind: row.kind ?? undefined,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        memberCount: row.member_count ?? 0,
        convenorPubkey: row.convenor_pubkey || undefined,
        convenorCallsign: row.convenor_callsign || undefined,
        convenorAvatarUrl: memberAvatarUrl(row.convenor_pubkey, row.convenor_avatar_ref),
        leadPubkey: row.convenor_pubkey || null,
        leadCallsign: row.convenor_callsign || undefined,
        viewerRole: viewerMap.get(row.id)?.role,
        viewerStatus: viewerMap.get(row.id)?.status
    }));
}

export function getGroupMembers(db: Db, groupId: string, filter?: { status?: GroupMemberStatus; role?: GroupRole }): GroupMember[] {
    let query = `
        SELECT gm.*, m.callsign, m.avatar_ref
        FROM group_members gm
        LEFT JOIN members m ON m.public_key = gm.member_pubkey
        WHERE gm.group_id = ?
    `;
    const params: any[] = [groupId];

    if (filter?.status) {
        query += " AND gm.status = ?";
        params.push(filter.status);
    } else {
        // Unfiltered means "everyone with a live relationship to the group": members, requests, invitations.
        // Removed people are only listed when asked for by name.
        query += " AND gm.status != 'removed'";
    }

    if (filter?.role) {
        query += " AND gm.role = ?";
        params.push(filter.role);
    }

    query += `
        ORDER BY
            CASE gm.role
                WHEN 'convenor' THEN 1
                WHEN 'member' THEN 2
                WHEN 'observer' THEN 3
                ELSE 4
            END,
            gm.joined_at ASC
    `;

    const rows = db.prepare(query).all(...params) as any[];
    return rows.map(r => ({
        groupId: r.group_id,
        memberPubkey: r.member_pubkey,
        role: r.role as GroupRole,
        status: r.status as GroupMemberStatus,
        joinedAt: r.joined_at,
        invitedBy: r.invited_by || undefined,
        updatedAt: r.updated_at,
        callsign: r.callsign || undefined,
        avatarUrl: memberAvatarUrl(r.member_pubkey, r.avatar_ref)
    }));
}

/** One roster row, its photo as the roster gives it (memberAvatarUrl): what a join, an approval or a role change answers
 *  with, and what the group's members are sent when it happens. */
export function getGroupMember(db: Db, groupId: string, memberPubkey: string): GroupMember | null {
    const row = db.prepare(`
        SELECT gm.*, m.callsign, m.avatar_ref
        FROM group_members gm
        LEFT JOIN members m ON m.public_key = gm.member_pubkey
        WHERE gm.group_id = ? AND gm.member_pubkey = ?
    `).get(groupId, memberPubkey) as any;

    if (!row) return null;
    return {
        groupId: row.group_id,
        memberPubkey: row.member_pubkey,
        role: row.role as GroupRole,
        status: row.status as GroupMemberStatus,
        joinedAt: row.joined_at,
        invitedBy: row.invited_by || undefined,
        updatedAt: row.updated_at,
        callsign: row.callsign || undefined,
        avatarUrl: memberAvatarUrl(row.member_pubkey, row.avatar_ref)
    };
}

// ===================== THE LEAD CONVENOR =====================

/**
 * The group's lead convenor, as SQL. `g` is the alias of the `groups` row in scope.
 *
 * The stored `lead_pubkey` wins while it still names an ACTIVE CONVENOR of the group. When it does not — the
 * column has never been backfilled, the row arrived from a node older than this change, or the lead's membership
 * went away with their account — the same rule the backfill uses decides: the creator while they are an active
 * convenor, otherwise the longest-serving active convenor. So the answer never depends on whether a particular
 * node has run the migration, and a stale pointer can never be read as a live lead.
 *
 * Three COALESCE branches rather than one ORDER BY that prefers the creator, because SQLite resolves a
 * subquery's ORDER BY against that subquery's own FROM clause: `g.created_by` is not visible there.
 */
const leadPubkeySql = (g: string) => `COALESCE(
    (SELECT gml.member_pubkey FROM group_members gml
      WHERE gml.group_id = ${g}.id AND gml.member_pubkey = ${g}.lead_pubkey
        AND gml.role = 'convenor' AND gml.status = 'active'),
    (SELECT gmc.member_pubkey FROM group_members gmc
      WHERE gmc.group_id = ${g}.id AND gmc.member_pubkey = ${g}.created_by
        AND gmc.role = 'convenor' AND gmc.status = 'active'),
    (SELECT gmf.member_pubkey FROM group_members gmf
      WHERE gmf.group_id = ${g}.id AND gmf.role = 'convenor' AND gmf.status = 'active'
      ORDER BY gmf.joined_at ASC, gmf.member_pubkey ASC
      LIMIT 1)
)`;

/** Who leads this group, or null when it has no active convenor at all. */
export function getGroupLead(db: Db, groupId: string): string | null {
    const row = db.prepare(`SELECT ${leadPubkeySql('g')} AS lead FROM groups g WHERE g.id = ?`).get(groupId) as any;
    return row?.lead || null;
}

export function isGroupLead(db: Db, groupId: string, memberPubkey: string): boolean {
    if (!groupId || !memberPubkey) return false;
    return getGroupLead(db, groupId) === memberPubkey;
}

/**
 * Write down whoever leads the group now, so `lead_pubkey` stops pointing at someone who is no longer an active
 * convenor. Called after any change that could move the lead — a removal, a role change, a membership that
 * vanished with an account. Returns the lead. Writing NULL is right and deliberate: a group with no active
 * convenor has no lead, and gains one again through the same fallback the moment it has a convenor.
 */
export function reconcileGroupLead(db: Db, groupId: string): string | null {
    const lead = getGroupLead(db, groupId);
    const stored = (db.prepare('SELECT lead_pubkey FROM groups WHERE id = ?').get(groupId) as any)?.lead_pubkey ?? null;
    if (stored === lead) return lead;
    db.prepare('UPDATE groups SET lead_pubkey = ?, updated_at = ? WHERE id = ?')
        .run(lead, new Date().toISOString(), groupId);
    return lead;
}

/** How many OTHER people are still active in the group — what decides whether a lead may just leave. */
function otherActiveMemberCount(db: Db, groupId: string, memberPubkey: string): number {
    return ((db.prepare(
        "SELECT COUNT(*) AS c FROM group_members WHERE group_id = ? AND status = 'active' AND member_pubkey != ?"
    ).get(groupId, memberPubkey) as any)?.c ?? 0) as number;
}

export const HAND_OVER_FIRST =
    word('You are this group\'s lead convenor. Hand the lead over to someone else first.');

/**
 * What a convenor refused by the lead rules can actually do. The hand-over comes first, because it is immediate
 * and needs nobody's vote. The 30-day-silence vote (apps/server/src/engine/group-succession.ts) is the second
 * route, and since 2026-09-23 both apps have the screens for it — on the group's own info screen, beside the
 * roster — so this names it as something the member can go and use rather than as something coming. A refusal
 * that names a route the member cannot find is the same dead end as naming a Decision that does not exist; see
 * docs/the-commons.md, "A suspended lead is still the lead", and the manual's own rules page
 * (packages/beanpool-guide/content/about/rules.md, "A quiet lead convenor").
 */
export const LEAD_SILENCE_VOTE =
    word('If the lead has done nothing for 30 days, the group can vote a new lead in from the group\'s screen.');

/**
 * The lead hands the lead on: to another active convenor, or to an active member, who becomes a convenor in the
 * same step. The outgoing lead stays a convenor — handing over is not leaving.
 */
export function handOverGroupLead(db: Db, groupId: string, leadPubkey: string, targetPubkey: string): GroupMember {
    const group = db.prepare('SELECT id FROM groups WHERE id = ?').get(groupId) as any;
    if (!group) throw new Error(word('Group not found'));
    if (!isGroupLead(db, groupId, leadPubkey)) {
        throw new Error(unauthorized(word('Only the lead convenor can hand the lead over')));
    }
    assertConvenorPowersActive(db, leadPubkey);
    if (leadPubkey === targetPubkey) throw new Error(word('You already lead this group'));

    const target = getGroupMember(db, groupId, targetPubkey);
    if (!target || target.status !== 'active') {
        throw new Error(word('The new lead convenor must be an active member of this group'));
    }
    if (target.role === 'observer') {
        throw new Error(word('An observer only watches this group. Make them a member or a convenor first.'));
    }

    const now = membershipWriteAt(db, groupId, targetPubkey);
    db.transaction(() => {
        if (target.role !== 'convenor') {
            db.prepare("UPDATE group_members SET role = 'convenor', role_since = ?, updated_at = ? WHERE group_id = ? AND member_pubkey = ?")
                .run(now, now, groupId, targetPubkey);
        }
        db.prepare('UPDATE groups SET lead_pubkey = ?, updated_at = ? WHERE id = ?')
            .run(targetPubkey, new Date().toISOString(), groupId);
    })();

    return getGroupMember(db, groupId, targetPubkey)!;
}

export function isGroupConvenor(db: Db, groupId: string, memberPubkey: string): boolean {
    if (!groupId || !memberPubkey) return false;
    const row = db.prepare(
        "SELECT 1 FROM group_members WHERE group_id = ? AND member_pubkey = ? AND role = 'convenor' AND status = 'active'"
    ).get(groupId, memberPubkey);
    return !!row;
}

/** What a suspended convenor is told when they reach for a convenor power. */
export const CONVENOR_POWERS_PAUSED =
    word('Your account is suspended, so you cannot act as a convenor until the suspension ends. You are still a convenor.');

/** What a suspended member is told when they try to join a group or accept an invitation. */
export const GROUP_START_PAUSED = word('Your account is suspended. You can start groups again when your suspension ends.');
export const GROUP_JOIN_PAUSED = word('Your account is suspended. You can join groups again when the suspension ends.');

/** What a convenor is told when the person they would let in is suspended: the request waits. */
export const GROUP_ADMIT_PAUSED = "This member's account is suspended. Their request can be approved when the suspension ends.";

/**
 * Refuse a convenor power to a suspended account (isSuspendedAccount), in words that say why. Ask it AFTER the role
 * test, so someone who is no convenor at all still hears that. The `UNAUTHORIZED:` prefix is what the group routes
 * answer 403 for.
 */
export function assertConvenorPowersActive(db: Db, actorPubkey: string): void {
    if (isSuspendedAccount(db, actorPubkey)) throw new Error(unauthorized(CONVENOR_POWERS_PAUSED));
}

/**
 * An active convenor whose powers are not resting: isGroupConvenor, and an account that is not suspended. For what only a
 * convenor may SEE (a group's requests and invitations); isGroupConvenor stays the role test.
 */
export function isActingGroupConvenor(db: Db, groupId: string, memberPubkey: string): boolean {
    return isGroupConvenor(db, groupId, memberPubkey) && !isSuspendedAccount(db, memberPubkey);
}

export function isGroupMember(db: Db, groupId: string, memberPubkey: string): boolean {
    if (!groupId || !memberPubkey) return false;
    const row = db.prepare(
        "SELECT 1 FROM group_members WHERE group_id = ? AND member_pubkey = ? AND status = 'active'"
    ).get(groupId, memberPubkey);
    return !!row;
}

export function getMemberGroupIds(db: Db, memberPubkey: string): string[] {
    if (!memberPubkey) return [];
    const rows = db.prepare(
        "SELECT group_id FROM group_members WHERE member_pubkey = ? AND status = 'active'"
    ).all(memberPubkey) as any[];
    return rows.map(r => r.group_id);
}

/**
 * The next timestamp strictly after everything already written for one membership row — its updated_at and
 * any tombstone left when the member last left. Someone who leaves and rejoins inside one millisecond would
 * otherwise leave a row and a tombstone stamped identically, and a replica importing both would drop the
 * re-join. The same rule the event chat uses (apps/server/src/engine/event-thread.ts membershipWriteAt).
 */
export function membershipWriteAt(db: Db, groupId: string, memberPubkey: string): string {
    const nowIso = new Date().toISOString();
    let prev: string | null = null;
    try {
        prev = (db.prepare(`
            SELECT MAX(ts) AS ts FROM (
                SELECT updated_at AS ts FROM group_members WHERE group_id = ? AND member_pubkey = ?
                UNION ALL
                SELECT deleted_at AS ts FROM tombstones WHERE table_name = 'group_members' AND row_key = ?
            )`).get(groupId, memberPubkey, `${groupId}|${memberPubkey}`) as { ts: string | null } | undefined)?.ts ?? null;
    } catch {
        // No tombstones table (engine-only fixtures): the row alone decides.
        prev = (db.prepare('SELECT updated_at AS ts FROM group_members WHERE group_id = ? AND member_pubkey = ?')
            .get(groupId, memberPubkey) as { ts: string | null } | undefined)?.ts ?? null;
    }
    return prev && prev >= nowIso ? new Date(Date.parse(prev) + 1).toISOString() : nowIso;
}

export function joinGroup(db: Db, groupId: string, memberPubkey: string): GroupMember {
    const group = db.prepare("SELECT id, join_policy FROM groups WHERE id = ?").get(groupId) as any;
    if (!group) throw new Error(word('Group not found'));

    // A visitor's row (members.is_visitor) joins no group, as a key with no row joins none: a group's chat would reach it.
    const member = db.prepare("SELECT public_key, status, is_visitor FROM members WHERE public_key = ?").get(memberPubkey) as any;
    if (!member || member.is_visitor || member.status === 'pruned') throw new Error(word('Member not found or pruned'));

    const existing = db.prepare("SELECT * FROM group_members WHERE group_id = ? AND member_pubkey = ?").get(groupId, memberPubkey) as any;
    // A suspended member joins nothing new while it lasts: not an open group, not a request, not an invitation (which can
    // carry the convenor role). A group's chat and its members' posts would reach them, and the join line would be a
    // write in a chat they may not write in. Already in it, they stay; the suspension ends, they can join. Asked at each
    // write below, so the refusals that come first (already asked, removed, invite only) keep their own words.
    const refuseWhileSuspended = () => {
        if (isSuspendedAccount(db, memberPubkey)) throw new Error(unauthorized(GROUP_JOIN_PAUSED));
    };

    const now = membershipWriteAt(db, groupId, memberPubkey);

    if (existing) {
        if (existing.status === 'active') {
            return getGroupMember(db, groupId, memberPubkey)!;
        }
        if (existing.status === 'pending_approval') {
            throw new Error(word('Membership request already pending'));
        }
        if (existing.status === 'removed') {
            throw new Error(word('A convenor removed you from this group. Only a convenor can add you back.'));
        }
        if (existing.status === 'invited') {
            refuseWhileSuspended();
            // Accepting an invitation. The invitation may carry role = 'convenor', so THIS is the write that makes
            // the row an active convenor and re-decides the fallback — pin the lead first, as setMemberRole does.
            // Without it, a group whose lead_pubkey is NULL hands the lead to whoever the fallback prefers among
            // the convenors it can now see: the group's creator accepting a re-invitation, or an older joined_at.
            reconcileGroupLead(db, groupId);
            // The membership begins now, not when the invitation was sent (joined_at, role_since: db/schema.sql).
            db.prepare(
                "UPDATE group_members SET status = 'active', joined_at = ?, role_since = ?, updated_at = ? WHERE group_id = ? AND member_pubkey = ?"
            ).run(now, now, now, groupId, memberPubkey);
            return getGroupMember(db, groupId, memberPubkey)!;
        }
    }

    if (group.join_policy === 'open') {
        refuseWhileSuspended();
        db.prepare(`
            INSERT INTO group_members (group_id, member_pubkey, role, status, joined_at, updated_at, role_since)
            VALUES (?, ?, 'member', 'active', ?, ?, ?)
        `).run(groupId, memberPubkey, now, now, now);
    } else if (group.join_policy === 'request_to_join') {
        refuseWhileSuspended();
        db.prepare(`
            INSERT INTO group_members (group_id, member_pubkey, role, status, joined_at, updated_at, role_since)
            VALUES (?, ?, 'member', 'pending_approval', ?, ?, ?)
        `).run(groupId, memberPubkey, now, now, now);
    } else if (group.join_policy === 'invite_only') {
        throw new Error(word('This group is invite only. You must be invited by a convenor.'));
    } else {
        throw new Error(`Unknown join policy: ${group.join_policy}`);
    }

    return getGroupMember(db, groupId, memberPubkey)!;
}

/**
 * Seats someone in a place circle (apps/server engine/place-circles.ts): the node's own act, on their "I'd help start one
 * here", so it takes no join policy. A visitor's row, a pruned account, a suspended one and someone a convenor removed
 * are refused, as they are at every other door.
 */
export function addCircleMember(db: Db, groupId: string, memberPubkey: string): GroupMember {
    const group = db.prepare("SELECT kind FROM groups WHERE id = ?").get(groupId) as { kind: string | null } | undefined;
    if (group?.kind !== 'circle') throw new Error(word('Group not found'));
    const member = db.prepare("SELECT public_key, status, is_visitor FROM members WHERE public_key = ?").get(memberPubkey) as any;
    if (!member || member.is_visitor || member.status === 'pruned') throw new Error(word('Member not found or pruned'));
    if (isSuspendedAccount(db, memberPubkey)) throw new Error(unauthorized(GROUP_JOIN_PAUSED));
    const existing = db.prepare("SELECT status FROM group_members WHERE group_id = ? AND member_pubkey = ?").get(groupId, memberPubkey) as { status: string } | undefined;
    if (existing?.status === 'active') return getGroupMember(db, groupId, memberPubkey)!;
    if (existing?.status === 'removed') throw new Error(word('A convenor removed you from this group. Only a convenor can add you back.'));
    const now = membershipWriteAt(db, groupId, memberPubkey);
    db.prepare(`
        INSERT INTO group_members (group_id, member_pubkey, role, status, joined_at, updated_at, role_since)
        VALUES (?, ?, 'member', 'active', ?, ?, ?)
        ON CONFLICT (group_id, member_pubkey) DO UPDATE SET status = 'active', role = 'member', joined_at = excluded.joined_at,
            updated_at = excluded.updated_at, role_since = excluded.role_since
    `).run(groupId, memberPubkey, now, now, now);
    return getGroupMember(db, groupId, memberPubkey)!;
}

// ===================== CONVENOR MODERATION =====================

export function setMemberRole(db: Db, groupId: string, convenorPubkey: string, targetPubkey: string, newRole: GroupRole): GroupMember {
    if (!isGroupConvenor(db, groupId, convenorPubkey)) {
        throw new Error(unauthorized(word('Only a group convenor can change member roles')));
    }
    assertConvenorPowersActive(db, convenorPubkey);
    if (!isGroupRole(newRole)) {
        throw new Error(`Invalid group role: ${newRole}`);
    }

    const target = getGroupMember(db, groupId, targetPubkey);
    if (!target || target.status === 'removed') {
        throw new Error(word('Target is not a member of this group'));
    }

    // The lead convenor. Nobody demotes them — the lead themselves hands the lead over first, and that is the only
    // route anyone can take today: the 30-day-silence vote has server routes but no screen in either client, and
    // no Decision effect names a group's lead at all.
    const lead = getGroupLead(db, groupId);
    const isSelf = convenorPubkey === targetPubkey;
    if (lead && targetPubkey === lead && newRole !== 'convenor') {
        throw new Error(isSelf
            ? unauthorized(HAND_OVER_FIRST)
            : unauthorized(word("The group's lead convenor cannot be demoted. The lead can hand the lead over."), LEAD_SILENCE_VOTE));
    }
    // Only the lead may touch another convenor. A convenor may still step down from convenor themselves.
    if (target.role === 'convenor' && target.status === 'active' && newRole !== 'convenor'
        && !isSelf && convenorPubkey !== lead) {
        throw new Error(unauthorized(word("Only this group's lead convenor can change another convenor's role")));
    }

    // Safety: Cannot demote the last convenor
    if (target.role === 'convenor' && newRole !== 'convenor') {
        const activeConvenors = db.prepare(
            "SELECT COUNT(*) as c FROM group_members WHERE group_id = ? AND role = 'convenor' AND status = 'active' AND member_pubkey != ?"
        ).get(groupId, targetPubkey) as any;
        if ((activeConvenors?.c || 0) === 0) {
            throw new Error(word('Cannot demote the last active convenor of a group'));
        }
    }

    // Pin down whoever leads the group now — BEFORE the role is written. It changes nothing for a group whose
    // lead is already stored; it settles the fallback for one whose lead_pubkey has never been written (a group
    // imported from a node older than the lead convenor). Written afterwards it came too late: the fallback was
    // evaluated with the promoted person already a convenor, so promoting someone who joined earlier, or the
    // group's creator, moved the lead to them — the convenor doing the promoting lost the lead by promoting.
    const now = membershipWriteAt(db, groupId, targetPubkey);
    reconcileGroupLead(db, groupId);
    // role_since moves only with the role: making a convenor a convenor again is no new appointment.
    db.prepare(
        "UPDATE group_members SET role = ?, role_since = CASE WHEN role = ? THEN role_since ELSE ? END, updated_at = ? WHERE group_id = ? AND member_pubkey = ?"
    ).run(newRole, newRole, now, now, groupId, targetPubkey);

    return getGroupMember(db, groupId, targetPubkey)!;
}

export function removeGroupMember(db: Db, groupId: string, actorPubkey: string, targetPubkey: string): boolean {
    const isConvenor = isGroupConvenor(db, groupId, actorPubkey);
    const isSelf = actorPubkey === targetPubkey;
    const target = getGroupMember(db, groupId, targetPubkey);
    // The member who made an invitation may withdraw it while it is open, whatever they are in the group now (a convenor
    // who was made a member since): it is their own invitation, and taking it back lets no one in or out. It is the one
    // removal that is not a convenor's power, so it is not paused with one either.
    const withdrawsOwnInvitation = !isSelf && target?.status === 'invited' && !!target.invitedBy && target.invitedBy === actorPubkey;

    if (!isConvenor && !isSelf && !withdrawsOwnInvitation) {
        throw new Error(unauthorized(word('Only a group convenor can remove members, or a member may leave themselves')));
    }
    // Leaving is the member's own business, suspended or not; removing someone else is a convenor's power.
    if (!isSelf && !withdrawsOwnInvitation) assertConvenorPowersActive(db, actorPubkey);

    if (!target) return false;
    // Already removed: nothing to do — and "leaving" must not erase the record and reopen the door.
    if (target.status === 'removed') return false;

    const lead = getGroupLead(db, groupId);
    if (lead && targetPubkey === lead) {
        // The lead leaves by handing over first; until then there is no route out of the group for them, and no
        // route by which anyone else can push them out. That is the point of the lead.
        if (!isSelf) {
            throw new Error(unauthorized(word("The group's lead convenor cannot be removed. The lead can hand the lead over and leave."), LEAD_SILENCE_VOTE));
        }
        if (otherActiveMemberCount(db, groupId, targetPubkey) > 0) {
            throw new Error(HAND_OVER_FIRST);
        }
        // Last one out: nobody is left to hand the lead to, so the lead may simply go.
    } else if (!isSelf && target.role === 'convenor' && target.status === 'active' && actorPubkey !== lead) {
        throw new Error(unauthorized(word("Only this group's lead convenor can remove another convenor")));
    }

    // Safety: Cannot remove the last active convenor if other active members exist
    if (target.role === 'convenor' && target.status === 'active') {
        const otherConvenors = db.prepare(
            "SELECT COUNT(*) as c FROM group_members WHERE group_id = ? AND role = 'convenor' AND status = 'active' AND member_pubkey != ?"
        ).get(groupId, targetPubkey) as any;
        const otherMembers = db.prepare(
            "SELECT COUNT(*) as c FROM group_members WHERE group_id = ? AND status = 'active' AND member_pubkey != ?"
        ).get(groupId, targetPubkey) as any;

        if ((otherConvenors?.c || 0) === 0 && (otherMembers?.c || 0) > 0) {
            throw new Error(word('Cannot remove the last active convenor while other active members remain'));
        }
    }

    const now = membershipWriteAt(db, groupId, targetPubkey);

    // Deleting the row (with a tombstone for backups) means the person can come back. That is right for someone who
    // leaves on their own, and ALSO for a convenor declining a request or withdrawing an invitation: that person was
    // never in the group, so barring them for good — and telling them "a convenor removed you" — would be false, and no
    // screen exists to undo it. Only removing an ACTIVE member sticks.
    if (isSelf || target.status !== 'active') {
        // Leaving (or withdrawing a request, or declining an invitation) deletes the row, so someone who left can
        // come back to an open group. The tombstone carries the delete to backups; a later re-join is stamped
        // after it and wins.
        let deleted = false;
        db.transaction(() => {
            const res = db.prepare("DELETE FROM group_members WHERE group_id = ? AND member_pubkey = ?").run(groupId, targetPubkey);
            if (res.changes === 0) return;
            deleted = true;
            db.prepare(
                "INSERT OR REPLACE INTO tombstones (table_name, row_key, deleted_at) VALUES ('group_members', ?, ?)"
            ).run(`${groupId}|${targetPubkey}`, now);
        })();
        if (deleted) reconcileGroupLead(db, groupId);
        return deleted;
    }

    // A convenor removing someone else keeps the row as 'removed', so the removal sticks: joinGroup refuses them
    // and only a convenor can re-admit them (invite or approve). The role drops to member so re-admission never
    // quietly restores convenor powers.
    const res = db.prepare(
        "UPDATE group_members SET status = 'removed', role = 'member', role_since = ?, updated_at = ? WHERE group_id = ? AND member_pubkey = ?"
    ).run(now, now, groupId, targetPubkey);
    if (res.changes > 0) reconcileGroupLead(db, groupId);
    return res.changes > 0;
}

/** Withdraw refused because the person accepted first: they are a member now, and a withdrawal removes nobody. */
export const INVITATION_ALREADY_JOINED =
    word('They have already joined the group, so there is no invitation to withdraw. They are in the roster now.');
/** Withdraw refused because the invitation is gone: declined, or withdrawn by someone else first. */
export const INVITATION_NOT_OPEN =
    word('This invitation is no longer open: it was declined or withdrawn.');

/**
 * Withdraw an invitation still open (the group page's "Withdraw", DELETE /api/groups/:id/invitations/:pubkey). Its own
 * request, not removeGroupMember: a list read a minute ago may show someone who has accepted since, and the convenor's
 * general removal would then remove a member (review of #3061). This one deletes ONLY a row that is still 'invited',
 * and the check is the delete's own WHERE, in one transaction with the read that words the refusal, so an acceptance
 * cannot land between them. Who may: the member who made the invitation, whatever they are in the group now (it is not a
 * convenor's power, so not paused with one), or a convenor whose powers are not resting. Returns the row as it was.
 */
export function withdrawGroupInvitation(db: Db, groupId: string, actorPubkey: string, targetPubkey: string): GroupMember {
    return db.transaction(() => {
        const target = getGroupMember(db, groupId, targetPubkey);
        const isSender = actorPubkey !== targetPubkey && !!target?.invitedBy && target.invitedBy === actorPubkey;
        if (!isSender) {
            if (!isGroupConvenor(db, groupId, actorPubkey)) {
                throw new Error(unauthorized(word('Only a group convenor, or the member who sent it, can withdraw an invitation')));
            }
            assertConvenorPowersActive(db, actorPubkey);
        }
        if (target?.status === 'active') throw new Error(INVITATION_ALREADY_JOINED);
        if (target?.status !== 'invited') throw new Error(INVITATION_NOT_OPEN);

        const now = membershipWriteAt(db, groupId, targetPubkey);
        // The status is part of the delete itself: a row that is anything but an open invitation stays as it is.
        const res = db.prepare("DELETE FROM group_members WHERE group_id = ? AND member_pubkey = ? AND status = 'invited'").run(groupId, targetPubkey);
        if (res.changes === 0) throw new Error(INVITATION_NOT_OPEN);
        // The tombstone carries the delete to backups; a later invitation is stamped after it and wins.
        db.prepare("INSERT OR REPLACE INTO tombstones (table_name, row_key, deleted_at) VALUES ('group_members', ?, ?)")
            .run(`${groupId}|${targetPubkey}`, now);
        reconcileGroupLead(db, groupId);
        return target;
    })();
}

/** A place circle's purpose is what the people in it opted into: a convenor can't turn it into another group. */
export const CIRCLE_WORDS_FIXED = word("A circle's name, purpose and door stay as they are.");

function assertCircleStaysACircle(db: Db, groupId: string, updates: UpdateGroupParams): void {
    const row = db.prepare('SELECT kind, name, description, category, join_policy FROM groups WHERE id = ?').get(groupId) as
        { kind: string | null; name: string; description: string | null; category: string; join_policy: string } | undefined;
    if (row?.kind !== 'circle') return;
    const changes = (updates.name !== undefined && String(updates.name).trim() !== row.name)
        || (updates.description !== undefined && String(updates.description).trim() !== (row.description ?? ''))
        || (updates.category !== undefined && updates.category !== row.category)
        || (updates.joinPolicy !== undefined && updates.joinPolicy !== row.join_policy);
    if (changes) throw new Error(CIRCLE_WORDS_FIXED);
}

export function updateGroupPolicy(db: Db, groupId: string, convenorPubkey: string, joinPolicy: JoinPolicy): Group {
    if (!isGroupConvenor(db, groupId, convenorPubkey)) {
        throw new Error(unauthorized(word('Only a group convenor can change the group join policy')));
    }
    assertConvenorPowersActive(db, convenorPubkey);
    assertCircleStaysACircle(db, groupId, { joinPolicy });
    if (!isJoinPolicy(joinPolicy)) {
        throw new Error(`Invalid join policy: ${joinPolicy}`);
    }

    const now = new Date().toISOString();
    db.prepare("UPDATE groups SET join_policy = ?, updated_at = ? WHERE id = ?").run(joinPolicy, now, groupId);

    const updated = getGroup(db, groupId, convenorPubkey);
    if (!updated) throw new Error(word('Group not found'));
    return updated;
}

export function updateGroup(db: Db, groupId: string, convenorPubkey: string, updates: UpdateGroupParams): Group {
    if (!isGroupConvenor(db, groupId, convenorPubkey)) {
        throw new Error(unauthorized(word('Only a group convenor can update group details')));
    }
    assertConvenorPowersActive(db, convenorPubkey);
    assertCircleStaysACircle(db, groupId, updates);

    const sets: string[] = [];
    const params: any[] = [];

    if (updates.name !== undefined) {
        sets.push('name = ?');
        params.push(groupNameIn(updates.name));
    }

    if (updates.description !== undefined) {
        const stored = db.prepare('SELECT description FROM groups WHERE id = ?').get(groupId) as { description: string | null } | undefined;
        const description = editedGroupDescription(updates.description, stored?.description ?? null);
        if (description !== undefined) {
            sets.push('description = ?');
            params.push(description);
        }
    }

    // The picture by its one writer (setGroupPicture), below. This node's own picture URL sent back by an editor that read
    // the group means "unchanged", as a member's own avatar URL does on a profile save.
    const picture = updates.avatarUrl !== undefined && !isSelfGroupPictureUrl(updates.avatarUrl) ? updates.avatarUrl || null : undefined;
    // A group keeps a picture: judged by what would be kept (groupPictureColumnsOf), so empty, whitespace and a member's
    // avatar URL are each refused, never stored as none. A group made before pictures were required, holding none, may
    // still be edited without one.
    if (picture !== undefined && groupPictureColumnsOf(picture) === null && getGroupPicture(db, groupId) !== null) {
        throw new Error(word('A group keeps a picture'));
    }
    assertGroupPictureFits(picture);

    if (updates.category !== undefined) {
        if (!isGroupCategory(updates.category)) {
            throw new Error(`Invalid group category: ${updates.category}`);
        }
        sets.push('category = ?');
        params.push(updates.category);
    }

    if (updates.joinPolicy !== undefined) {
        if (!isJoinPolicy(updates.joinPolicy)) {
            throw new Error(`Invalid join policy: ${updates.joinPolicy}`);
        }
        sets.push('join_policy = ?');
        params.push(updates.joinPolicy);
    }

    if (sets.length === 0 && picture === undefined) {
        return getGroup(db, groupId, convenorPubkey)!;
    }

    const now = new Date().toISOString();
    sets.push('updated_at = ?');
    params.push(now, groupId);

    db.transaction(() => {
        // The picture first: its writer's touch stamps the row, and the UPDATE after it sets the stamp this edit is.
        if (picture !== undefined) setGroupPicture(db, groupId, picture);
        db.prepare(`UPDATE groups SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    })();

    const updated = getGroup(db, groupId, convenorPubkey);
    if (!updated) throw new Error(word('Group not found'));
    return updated;
}

/**
 * A convenor approves a request to join. No reconcileGroupLead here, unlike joinGroup and inviteGroupMember: this
 * one only ever writes `status`, never `role`, so the person it activates is whatever they already were — and the
 * only route that can have made a not-yet-active row a convenor is setMemberRole, which already pinned the lead
 * before writing that role. Add a role to this UPDATE and that stops being true: pin the lead first if you do.
 */
export function approveGroupMember(db: Db, groupId: string, convenorPubkey: string, targetPubkey: string): GroupMember {
    if (!isGroupConvenor(db, groupId, convenorPubkey)) {
        throw new Error(unauthorized(word('Only a group convenor can approve member join requests')));
    }
    assertConvenorPowersActive(db, convenorPubkey);

    const target = getGroupMember(db, groupId, targetPubkey);
    if (!target) {
        throw new Error(word('Membership request not found'));
    }
    if (target.status === 'active') {
        return target;
    }
    // A suspended member joins no group (joinGroup), and a convenor's approval would be the same door.
    if (isSuspendedAccount(db, targetPubkey)) throw new Error(GROUP_ADMIT_PAUSED);

    const now = membershipWriteAt(db, groupId, targetPubkey);
    // The membership begins now, not when the request was made (joined_at, role_since: db/schema.sql).
    db.prepare(
        "UPDATE group_members SET status = 'active', joined_at = ?, role_since = ?, updated_at = ? WHERE group_id = ? AND member_pubkey = ?"
    ).run(now, now, now, groupId, targetPubkey);

    return getGroupMember(db, groupId, targetPubkey)!;
}

export function inviteGroupMember(db: Db, groupId: string, convenorPubkey: string, targetPubkey: string, role: GroupRole = 'member'): GroupMember {
    if (!isGroupConvenor(db, groupId, convenorPubkey)) {
        throw new Error(unauthorized(word('Only a group convenor can invite members to this group')));
    }
    assertConvenorPowersActive(db, convenorPubkey);
    if (!isGroupRole(role)) {
        throw new Error(`Invalid group role: ${role}`);
    }

    const member = db.prepare("SELECT public_key, status FROM members WHERE public_key = ?").get(targetPubkey) as any;
    if (!member || member.status === 'pruned') throw new Error(word('Invited member not found or pruned'));

    const existing = getGroupMember(db, groupId, targetPubkey);
    const now = membershipWriteAt(db, groupId, targetPubkey);

    if (existing) {
        if (existing.status === 'active') {
            return existing;
        }
        if (existing.status === 'pending_approval') {
            // An approval, as approveGroupMember's: a suspended member joins no group.
            if (isSuspendedAccount(db, targetPubkey)) throw new Error(GROUP_ADMIT_PAUSED);
            // Direct approve: status and role move in one UPDATE, so with role = 'convenor' this single write
            // makes an active convenor out of a pending request. Pin the lead before it, for the same reason
            // setMemberRole does — otherwise the convenor approving an older request loses the lead to them.
            reconcileGroupLead(db, groupId);
            db.prepare(
                "UPDATE group_members SET status = 'active', role = ?, invited_by = ?, joined_at = ?, role_since = ?, updated_at = ? WHERE group_id = ? AND member_pubkey = ?"
            ).run(role, convenorPubkey, now, now, now, groupId, targetPubkey);
            return getGroupMember(db, groupId, targetPubkey)!;
        }
        if (existing.status === 'invited') {
            return existing;
        }
        if (existing.status === 'removed') {
            // Re-admission: an invitation they still have to accept, like any other.
            db.prepare(
                "UPDATE group_members SET status = 'invited', role = ?, invited_by = ?, joined_at = ?, role_since = ?, updated_at = ? WHERE group_id = ? AND member_pubkey = ?"
            ).run(role, convenorPubkey, now, now, now, groupId, targetPubkey);
            return getGroupMember(db, groupId, targetPubkey)!;
        }
    }

    db.prepare(`
        INSERT INTO group_members (group_id, member_pubkey, role, status, joined_at, invited_by, updated_at, role_since)
        VALUES (?, ?, ?, 'invited', ?, ?, ?, ?)
    `).run(groupId, targetPubkey, role, now, convenorPubkey, now, now);

    return getGroupMember(db, groupId, targetPubkey)!;
}

export function deleteGroupPost(db: Db, groupId: string, convenorPubkey: string, postId: string): boolean {
    if (!isGroupConvenor(db, groupId, convenorPubkey)) {
        throw new Error(unauthorized(word('Only a group convenor can moderate posts in this group')));
    }
    assertConvenorPowersActive(db, convenorPubkey);

    const post = db.prepare("SELECT id, target_group_id, audience_scope, active FROM posts WHERE id = ?").get(postId) as any;
    if (!post) return false;

    if (post.audience_scope !== 'group' || post.target_group_id !== groupId) {
        throw new Error(word('Post does not belong to this group'));
    }

    const pendingTx = db.prepare(
        "SELECT COUNT(*) as c FROM marketplace_transactions WHERE post_id = ? AND status = 'pending'"
    ).get(postId) as any;
    if (pendingTx && pendingTx.c > 0) {
        throw new Error(word('This post has a deal under way. Finish or cancel the deal before you delete the post.'));
    }

    let removed = false;
    db.transaction(() => {
        const result = db.prepare(
            "UPDATE posts SET active = 0, status = 'cancelled', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND target_group_id = ? AND audience_scope = 'group'"
        ).run(postId, groupId);
        if (result.changes === 0) return;
        removed = true;
        db.prepare(
            "UPDATE marketplace_transactions SET status='rejected', completed_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE post_id=? AND status='requested'"
        ).run(postId);
        db.prepare(
            "UPDATE deferred_wage_claims SET status = 'cancelled' WHERE post_id = ? AND status = 'pending'"
        ).run(postId);
    })();

    return removed;
}
