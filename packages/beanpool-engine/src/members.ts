// Members, Invites, and Profile pure database queries and validation helpers.
//
// Extracted from apps/server/src/state-engine.ts so both the node server
// and the fleet manager can run identical validations and lookups.
//
// Pure reads/computations (parameterized on better-sqlite3 Database handle).

import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { avatarRefOf, avatarUrlOf, INVITE_LIFE_MS, parseInviteTicketText, signedRequestBytes, word } from '@beanpool/core';
import { prepared } from './statements.js';
import { foldName } from './names.js';

type Db = Database.Database;

export type GenesisInviteType = 'standard' | 'trusted' | 'ambassador' | 'elder';

export interface Member {
    publicKey: string;
    callsign: string;
    joinedAt: string;
    invitedBy: string;
    inviteCode: string;
    homeNodeUrl?: string;
    /**
     * The member's avatar as they set it (member_photos.photo: a photo's bytes as a data URL, or a shipped picture's
     * `bundled://` name), from a read of one member (getMember); null from a read of many (getMembers, getAllMembers),
     * which never reads a photo: a list emits avatarUrlOf(publicKey, avatarRef).
     */
    avatarUrl?: string | null;
    /** members.avatar_ref (@beanpool/core avatarRefOf): what the avatar's URL is made from, without the photo. */
    avatarRef?: string | null;
    status?: 'active' | 'migrated' | 'pruned' | 'flagged' | string;
    profileUpdatedAt?: number | null;
    bio?: string | null;
    contactValue?: string | null;
    contactVisibility?: string | null;
    lastActiveAt?: string | null;
    updatedAt?: string | null;
    earnedCredit?: number;
    /** This account is a community treasury (the Commons' trading face), not a person. */
    isTreasury?: boolean;
    archetype?: string | null;
    nodeRole?: 'owner' | 'admin' | null;
    /**
     * Auto-mute (global profile, G3): muted while later than now, lifted then while earlier. Carried by the
     * replication export only (a standby and a take-over keep it); never in the member directory.
     */
    moderationMutedUntil?: string | null;
    /**
     * A person's coarse area (global node G4): 0.1° steps, set by the member alone. Carried by the replication export
     * only (a standby and a take-over keep it); never in the member directory, a profile or anything a peer reads.
     */
    areaLat?: number | null;
    areaLng?: number | null;
    areaUpdatedAt?: string | null;
    /**
     * A visitor's row (members.is_visitor), not a member's: a key a member sent a message or Beans to, or a member of
     * another community, that never joined this one (isVisitorKey). Carried by the replication export only (a standby
     * and a take-over keep it); never in the member directory.
     */
    isVisitor?: boolean;
    /**
     * When the key's owner deleted this account (members.deleted_by_owner_at): nothing brings it back. Carried by the
     * replication export only (a standby and a take-over keep it); never in the member directory.
     */
    deletedByOwnerAt?: string | null;
    /**
     * When what decides whether the board shows this member's listings last changed (members.board_standing_changed_at):
     * the Market delta reads it. Carried by the replication export only (a standby and a take-over keep it); never in the
     * member directory.
     */
    boardStandingChangedAt?: string | null;
    /**
     * The member's row as the main server holds it: every column but `public_key` and `updated_at`, by column name (design
     * G2a). A standby writes each one that is a column of its own table, so an enterprise stays an enterprise, a grant or a
     * freeze holds, and a column added later travels without anyone listing it. Carried by the replication export only
     * (a standby and a take-over keep it); never in the member directory.
     */
    standing?: Record<string, unknown>;
    /**
     * The member's preferences, `pref_key: pref_value`, every one they have (member_preferences: holiday, notification
     * settings, reminder defaults; design G2b). Every writer moves the member's `updated_at`, so a delta that carries a
     * change carries the member, and a standby replaces the member's rows with these. Carried by the replication export
     * only; never in the member directory.
     */
    preferences?: Record<string, string>;
}

export interface InviteCode {
    code: string;
    createdBy: string;
    createdAt: string;
    usedBy: string | null;
    usedAt: string | null;
    intendedFor?: string;
}

/**
 * An invite as its maker reads it (GET /api/invite/mine/:publicKey, to that member alone): the code and everything it carries.
 * `namesEntryId`, `vouchAmount` and `voucherLevel` are null on a plain invite; `expiresAt` is made from the one 30-day life
 * (core INVITE_LIFE_DAYS), the same time `checkInvite` and the hourly prune go by.
 */
export interface MyInvite extends InviteCode {
    namesEntryId: string | null;
    vouchAmount: number | null;
    voucherLevel: number | null;
    /** Null only for a row whose made-at time can't be read. */
    expiresAt: string | null;
}

export interface MemberProfile {
    publicKey: string;
    avatar: string | null;
    bio: string;
    contact: {
        value: string;
        visibility: 'hidden' | 'trade_partners' | 'community' | 'friends';
    } | null;
    callsign?: string;
    joinedAt?: string;
    status?: 'active' | 'disabled' | 'pruned';
    archetype?: string | null;
    /**
     * Present, and true, only on an enterprise's or a project's profile: the key is kept by its keepers, not a person.
     * Both apps open the enterprise page for it instead of the member Trust Profile (every door that opens a profile by
     * key; scratch/tools/DESIGN-shops-round3-enterprise-shopfront-fable.md §1.1, slice E0). A member's profile has no
     * such key at all, so it reads exactly as it did. Nor has the node's own BeanPool or Daily Pulse account, treasury
     * rows that are no enterprise: the server takes it off theirs (apps/server state-engine.ts nodeOwnAccountKeys).
     */
    isTreasury?: true;
}

/** One member in the invite tree any member can read — who invited whom, never the invite code itself. */
export interface InviteTreeNode {
    publicKey: string;
    callsign: string;
    joinedAt: string;
    invitedBy: string;
    status: string;
    children: InviteTreeNode[];
}

export interface InviteCheckResult {
    valid: boolean;
    /** `admins_only`: a ticket a member made, where only admins invite (the server's door, apps/server config/door.ts). */
    reason?: 'invalid' | 'used' | 'expired' | 'unknown_inviter' | 'malformed' | 'admins_only' | TicketBindingRefusal['reason'];
    inviterCallsign?: string | null;
}

/** Why a ticket's binding refused it: made for another community, or by an app from before binding after the switch. */
export interface TicketBindingRefusal {
    reason: 'wrong_community' | 'app_too_old';
    error: string;
}

/**
 * Whether a verified offline ticket may be used at this community (request binding, @beanpool/core request-signing.ts):
 * the server decides, from the community it names (`format: 2`) or, for a ticket bound to none (`format: 1`), from the
 * switch (apps/server engine/member-signature.ts ticketBinding). Null when it may.
 */
export type TicketBinding = (t: { format: 1 | 2; audience: string | null; inviter: string }) => TicketBindingRefusal | null;

export function rowToMember(row: any): Member {
    if (!row) return row;
    return {
        publicKey: row.public_key,
        callsign: row.callsign,
        joinedAt: row.joined_at,
        invitedBy: row.invited_by,
        inviteCode: row.invite_code,
        homeNodeUrl: row.home_node_url || undefined,
        avatarUrl: row.avatar_url || null,
        avatarRef: row.avatar_ref || null,
        profileUpdatedAt: row.profile_updated_at || null,
        bio: row.bio || null,
        contactValue: row.contact_value || null,
        contactVisibility: row.contact_visibility || null,
        status: row.status || 'active',
        lastActiveAt: row.last_active_at || null,
        updatedAt: row.updated_at || null,
        earnedCredit: row.earned_credit_c ?? 0,
        isTreasury: !!row.is_treasury,
        archetype: row.archetype || null,
        nodeRole: row.node_role ?? null,
    };
}

export function rowToProfile(row: any): MemberProfile {
    if (!row) return row;
    return {
        publicKey: row.public_key,
        avatar: row.avatar_url || null,
        bio: row.bio || '',
        contact: row.contact_value ? {
            value: row.contact_value,
            visibility: row.contact_visibility || 'hidden'
        } : null,
        callsign: row.callsign,
        joinedAt: row.joined_at,
        status: row.status || 'active',
        archetype: row.archetype || null,
        ...(row.is_treasury ? { isTreasury: true as const } : {}),
    };
}

/**
 * What a join may say about a member: the name, the join date and the photo. For a response that can reach someone
 * other than the member: the unsigned invite-redeem routes, which answer for the publicKey in the body (a new join's
 * own card; an existing member's only to a request signed by that key, apps/server routes/community.ts redeemedCard),
 * and the member_joined broadcast, which goes to members. A face is members' only on every node (public-routes audit
 * SEC-PUB-02), so neither hands one to a stranger. Never the whole Member: that carries their contact details whatever
 * they chose, and the invite code they joined with.
 */
export interface PublicMemberCard {
    publicKey: string;
    callsign: string;
    joinedAt: string;
    avatarUrl: string | null;
}

export function publicMemberCard(m: Member): PublicMemberCard {
    return { publicKey: m.publicKey, callsign: m.callsign, joinedAt: m.joinedAt, avatarUrl: m.avatarUrl ?? null };
}

/**
 * One member's row with their avatar as they set it, `avatar_url` (member_photos.photo), for the reads of ONE member
 * that hand the avatar out as it is stored (the member card a join answers with, the profile page). A read of many
 * never joins it: a photo is ~27 KB, and the members list read every one until they moved out of the row (the global
 * node's load rehearsal: one full list at ~6,400 photos ran a 256 MB heap out of memory). Prefix `m.`, as `m.*`.
 */
export const MEMBER_WITH_PHOTO_SQL = 'SELECT m.*, mp.photo AS avatar_url FROM members m LEFT JOIN member_photos mp ON mp.public_key = m.public_key';

export function getMember(db: Db, publicKey: string): Member | undefined {
    const row = db.prepare(`${MEMBER_WITH_PHOTO_SQL} WHERE m.public_key = ?`).get(publicKey) as any;
    return row ? rowToMember(row) : undefined;
}

/** Every member not pruned, without their photos: `avatarUrl` null, `avatarRef` for the URL (avatarUrlOf). */
export function getMembers(db: Db): Member[] {
    const rows = db.prepare("SELECT * FROM members WHERE status != 'pruned'").all() as any[];
    return rows.map(rowToMember);
}

/** Every member, pruned too, without their photos (as getMembers). */
export function getAllMembers(db: Db): Member[] {
    const rows = db.prepare("SELECT * FROM members").all() as any[];
    return rows.map(rowToMember);
}

/** A member's avatar as they set it (member_photos.photo), or null when they have none. */
export function getMemberPhoto(db: Db, publicKey: string): string | null {
    const row = db.prepare('SELECT photo FROM member_photos WHERE public_key = ?').get(publicKey) as { photo: string } | undefined;
    return row?.photo ?? null;
}

/**
 * What a member's avatar is kept as: `photo` in member_photos, exactly as set, and in the member's row `ref`
 * (members.avatar_ref, @beanpool/core avatarRefOf) and `bytes` (members.avatar_bytes, its size), so a list, a count
 * or a URL never reads it. Null for a value the node does not serve (empty, or this node's own avatar URL sent back,
 * isServableAvatarValue): such a member has no avatar.
 */
export interface MemberPhotoColumns {
    photo: string;
    ref: string;
    bytes: number;
}

/**
 * @beanpool/core avatarVersionOf, by `node:crypto`: the same digest of the same UTF-8, ten times faster than the portable
 * one, which the server's boot pays for every photo it moves out of the members rows (db.ts moveMemberPhotosOutOfRows).
 */
export function avatarVersionByNode(trimmed: string): string {
    return crypto.createHash('sha256').update(trimmed, 'utf8').digest('hex').slice(0, 8);
}

export function memberPhotoColumnsOf(stored: string | null | undefined): MemberPhotoColumns | null {
    const ref = avatarRefOf(stored, avatarVersionByNode);
    if (ref === null || typeof stored !== 'string') return null;
    return { photo: stored, ref, bytes: Buffer.byteLength(stored, 'utf8') };
}

/**
 * Sets a member's avatar to `stored` (null, or a value the node does not serve: none): their member_photos row and
 * their row's `avatar_ref` and `avatar_bytes`, together. The ONE writer of a member's avatar, so the reference always
 * names the photo held. Writes nothing when both already hold it. Any change writes the row's two columns, whose touch
 * trigger (members_touch_updated_at names them, and fires on a column SET even to the value it held) stamps the row,
 * so a standby's delta carries the change: member_photos travels in the member's row (engine/replication-manifest.ts).
 * Call it inside the caller's transaction when the member's row is written with it (it is one transaction of its own,
 * nested as a savepoint in the caller's). Returns whether anything changed.
 *
 * On a node whose boot has not yet finished moving photos out of the rows (the server's db.ts
 * moveMemberPhotosOutOfRows, stopped part way, so `members.avatar_url` is still there), it also clears the member's old
 * inline photo, on every call: a set, a change, a removal, and a removal of a photo the move had not reached yet (which
 * no app showed, so nothing else changes). The resumed move moves only a row whose `avatar_url` is still set, so a
 * member's own change since the move began is never overwritten by the photo they had before it. Clearing it counts as
 * a change, and the row is stamped, so a standby whose copy carried that old photo (@beanpool/engine sync.ts withPhoto)
 * hears it is gone.
 */
export function setMemberPhoto(db: Db, publicKey: string, stored: string | null | undefined): boolean {
    return db.transaction(() => {
        const next = memberPhotoColumnsOf(stored);
        const held = db.prepare('SELECT avatar_ref, avatar_bytes FROM members WHERE public_key = ?').get(publicKey) as
            { avatar_ref: string | null; avatar_bytes: number | null } | undefined;
        const heldPhoto = getMemberPhoto(db, publicKey);
        const clearedInline = clearInlineMemberPhoto(db, publicKey);
        const setRow = db.prepare('UPDATE members SET avatar_ref = ?, avatar_bytes = ? WHERE public_key = ?');
        if (next === null) {
            if (!clearedInline && heldPhoto === null && (!held || (held.avatar_ref === null && held.avatar_bytes === null))) return false;
            db.prepare('DELETE FROM member_photos WHERE public_key = ?').run(publicKey);
            setRow.run(null, null, publicKey);
            return true;
        }
        if (!clearedInline && heldPhoto === next.photo && held && held.avatar_ref === next.ref && held.avatar_bytes === next.bytes) return false;
        if (heldPhoto !== next.photo) {
            db.prepare(`INSERT INTO member_photos (public_key, photo) VALUES (?, ?)
                        ON CONFLICT(public_key) DO UPDATE SET photo = excluded.photo`).run(publicKey, next.photo);
        }
        setRow.run(next.ref, next.bytes, publicKey);
        return true;
    })();
}

/**
 * Clears a member's photo from their row (`members.avatar_url`) where that column is still there: a node whose boot
 * stopped part way through moving photos out of the rows (setMemberPhoto). Returns whether one was there.
 */
function clearInlineMemberPhoto(db: Db, publicKey: string): boolean {
    if (!db.prepare(`SELECT 1 FROM pragma_table_info('members') WHERE name = 'avatar_url'`).get()) return false;
    return db.prepare('UPDATE members SET avatar_url = NULL WHERE public_key = ? AND avatar_url IS NOT NULL').run(publicKey).changes > 0;
}

/**
 * One member as the member directory (the server's GET /api/members) reads it: only the columns that response is
 * built from, as stored, plus `is_treasury` to leave treasuries out. The rest of the row (bio, contact details, the
 * invite code, standing) is never read, so it is never copied out of SQLite; nor is the photo, which is not in the row:
 * the URL is made from `avatar_ref` (avatarUrlOf).
 */
export interface DirectoryRow {
    public_key: string;
    callsign: string;
    joined_at: unknown;
    avatar_ref: string | null;
    profile_updated_at: unknown;
    earned_credit_c: number | null;
    archetype: string | null;
    is_treasury: unknown;
    /**
     * 1 when the member's photo is still inline in the old `avatar_url` column, where a move of photos out of the rows
     * stopped part way (the server's db.ts moveMemberPhotosOutOfRows) has left it, and no reference is in the row; 0
     * otherwise. Only while that column exists (directoryColumns). SQLite works it out, so the photo is never copied into
     * the server's heap (#1475's rule for a list). It may also be 1 for a value that is no photo (blank, the node's own address
     * sent back), which the move clears without moving.
     */
    photo_inline?: number;
}

const DIRECTORY_COLUMNS = 'public_key, callsign, joined_at, avatar_ref, profile_updated_at, earned_credit_c, archetype, is_treasury';

/** DIRECTORY_COLUMNS, and photo_inline while the old `avatar_url` column is there (DirectoryRow). */
function directoryColumns(db: Db): string {
    if (!db.prepare(`SELECT 1 FROM pragma_table_info('members') WHERE name = 'avatar_url'`).get()) return DIRECTORY_COLUMNS;
    return `${DIRECTORY_COLUMNS}, (avatar_ref IS NULL AND avatar_url IS NOT NULL) AS photo_inline`;
}

/**
 * Whether a member's row changed after `updatedAfter`, the phone's delta cursor: joined after it, or updated their
 * profile after it. The comparison the directory has always made, on getMembers' values (rowToMember: `joinedAt` as
 * stored, `profileUpdatedAt` stored-or-null), kept exactly, coercions included, so every cursor gets the rows it got.
 */
function changedAfter(row: DirectoryRow, updatedAfter: any): boolean {
    const joinedAt = row.joined_at as any;
    const profileUpdatedAt = (row.profile_updated_at || null) as any;
    return !!((joinedAt && joinedAt > updatedAfter) ||
        (profileUpdatedAt != null && String(profileUpdatedAt) > updatedAfter));
}

/**
 * The member directory's rows: every member not pruned (as getMembers), in rowid order (as getMembers' scan returns
 * them). With `updatedAfter` (any truthy value, as the query string gives it), only those that changedAfter it.
 *
 * A delta cursor that is a string with no character at or above U+D800 (every cursor a phone sends: an ISO time) is
 * answered from idx_members_joined_at and idx_members_profile_updated_at, so a phone's sync reads the rows changed since
 * its cursor, not every member. The SQL takes a superset and changedAfter decides, so the rows are exactly the old ones:
 * - a TEXT value against the cursor compares as JavaScript does: SQLite's BINARY collation orders UTF-8 bytes, which is
 *   code point order, and JavaScript orders UTF-16 code units; the two agree wherever one side has nothing at or above
 *   U+D800, and the cursor has nothing there.
 * - a numeric value (`< ''`: every INTEGER and REAL sorts before every TEXT, and '' before every other TEXT) is always
 *   taken, since JavaScript compares it to the cursor as a number or a string; so is a BLOB (`> cursor`: BLOBs sort
 *   after TEXT).
 * - a cursor SQLite reads as a number (the columns' NUMERIC affinity, e.g. `5`) makes every TEXT value `> cursor`: a
 *   superset again.
 * Any other cursor (a repeated query parameter arrives as an array) reads every member's directory columns and filters
 * in JavaScript, as before.
 */
export function getMemberDirectoryRows(db: Db, updatedAfter?: unknown): DirectoryRow[] {
    const columns = directoryColumns(db);
    if (!updatedAfter) {
        return db.prepare(`SELECT ${columns} FROM members WHERE status != 'pruned' ORDER BY rowid`).all() as DirectoryRow[];
    }
    let rows: DirectoryRow[];
    if (typeof updatedAfter === 'string' && !/[\uD800-￿]/.test(updatedAfter)) {
        // One index range a term, by rowid: written as one WHERE with ORs, SQLite scans the whole table instead.
        rows = db.prepare(`SELECT ${columns} FROM members
                           WHERE rowid IN (
                                     SELECT rowid FROM members WHERE joined_at > @c
                           UNION ALL SELECT rowid FROM members WHERE joined_at < ''
                           UNION ALL SELECT rowid FROM members WHERE profile_updated_at > @c
                           UNION ALL SELECT rowid FROM members WHERE profile_updated_at < '')
                             AND status != 'pruned'
                           ORDER BY rowid`).all({ c: updatedAfter }) as DirectoryRow[];
    } else {
        rows = db.prepare(`SELECT ${columns} FROM members WHERE status != 'pruned' ORDER BY rowid`).all() as DirectoryRow[];
    }
    return rows.filter(r => changedAfter(r, updatedAfter));
}

/**
 * The directory's rows of these members only (`GET /api/members?keys=`, DESIGN-global-members-by-area §2.1): each key
 * the directory holds, in the order asked, a pruned member left out as the whole directory leaves them. With
 * `updatedAfter`, only those that changedAfter it, compared exactly as the delta compares. Searched on the primary key,
 * one row a key, so it costs the same with 30 members or 30,000.
 */
export function getMemberDirectoryRowsByKeys(db: Db, keys: string[], updatedAfter?: string): DirectoryRow[] {
    if (keys.length === 0) return [];
    const rows = db.prepare(`SELECT ${directoryColumns(db)} FROM members
        WHERE public_key IN (SELECT value FROM json_each(?)) AND status != 'pruned'`).all(JSON.stringify(keys)) as DirectoryRow[];
    const byKey = new Map(rows.map(r => [r.public_key, r]));
    return keys.map(k => byKey.get(k)).filter((r): r is DirectoryRow => !!r && (!updatedAfter || changedAfter(r, updatedAfter)));
}

/**
 * The members whose name starts with `prefix`, case forgiven by the one name rule (`foldName`, any alphabet), shortest
 * name first, at most `limit` (`GET /api/members?q=`). Never an account that is not a person: an escrow, a project or a
 * treasury. Answered from idx_members_callsign_fold (the server's schema.sql; SQLite's `lower()` folds A–Z
 * only, so the old index on it missed "Олег" for "ол"): a range of the index, the folded prefix and every name after it
 * that still starts with it, then LIKE with `%` and `_` escaped, so a typed wildcard is only a character. The range term
 * is what the index answers (SQLite never turns a LIKE into a range on an index of an expression), and the `status` term
 * is the index's own WHERE, without which the planner may not use it.
 */
export function searchMemberDirectoryRows(db: Db, prefix: string, limit: number): DirectoryRow[] {
    const folded = foldName(prefix);
    const escaped = folded.replace(/[\\%_]/g, c => '\\' + c);
    return db.prepare(`SELECT ${directoryColumns(db)} FROM members
        WHERE callsign_fold >= @p AND callsign_fold < (@p || char(1114111))
          AND callsign_fold LIKE @like ESCAPE '\\'
          AND status NOT IN ('migrated', 'pruned')
          AND NOT coalesce(is_treasury, 0) AND substr(public_key, 1, 7) != 'escrow_' AND substr(public_key, 1, 8) != 'project_'
        ORDER BY length(callsign), callsign
        LIMIT @limit`).all({ p: folded, like: escaped + '%', limit }) as DirectoryRow[];
}

export function generateShortCode(): string {
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // base32-ish without confusing chars (0/O, 1/I)
    let part1 = '';
    let part2 = '';
    for (let i = 0; i < 4; i++) part1 += chars[crypto.randomInt(chars.length)];
    for (let i = 0; i < 4; i++) part2 += chars[crypto.randomInt(chars.length)];
    return `INV-${part1}-${part2}`;
}

/**
 * Whether `key` is a member key in the one spelling this community keeps: 64 characters, 0-9 and a-f in lower case,
 * with nothing before or after. The rule and why are the server's (apps/server engine/member-key.ts, which re-exports
 * this). In short: a signature is checked by decoding the key's hex, which forgives case and stops at the first
 * character that isn't hex, so `AB12…` and `ab12…zz` verify as `ab12…`, while every lookup on members.public_key is
 * exact. A row a door stored under another spelling before that rule is a different row, and a key named inside
 * something signed (an offline ticket's inviter) must be in this spelling, or the key's holder acts as that row.
 */
export function isMemberKeySpelling(key: unknown): key is string {
    return typeof key === 'string' && /^[0-9a-f]{64}$/.test(key);
}

const INVITER_KEY_SPELLING = 'This ticket names its inviter by a key written another way than this community keeps keys, so it can’t be used. Ask a member for a fresh one.';

/**
 * An offline ticket, checked. Two payloads: format 2, `beanpool-invite-ticket/2\n<host>\n<inviter>\n<ts>\n<intendedFor>`
 * signed as 0xFF then that text (@beanpool/core inviteTicketText), which names the inviter's community; and the old
 * `{i, t, f}` JSON, which names none. `binding` (the server's) decides whether either may be used here, once the
 * signature has checked out; a ticket made for community A is refused at B, so it can't join B for 30 days in A's hands.
 */
export function verifyOfflineTicket(db: Db, ticketB64: string, binding?: TicketBinding):
    | { ok: true; inviterPubkey: string; timestamp: number; intendedFor?: string; namesEntryId?: string; codeHash: string }
    | { ok: false; reason: 'unknown_inviter' | 'expired' | 'invalid' | 'malformed' | TicketBindingRefusal['reason']; error: string } {
    try {
        const normalizedB64 = ticketB64.replace(/-/g, '+').replace(/_/g, '/');
        const ticketStr = Buffer.from(normalizedB64, 'base64').toString('utf8');
        const ticketObj = JSON.parse(ticketStr);
        const { p: payloadStr, s: signatureBase64 } = ticketObj;

        let signedBytes: Uint8Array = Buffer.from(payloadStr);
        let inviterPubkey: unknown, timestamp: unknown, intendedFor: string | undefined, namesEntryId: string | undefined;
        let audience: string | null = null;
        const bound = parseInviteTicketText(payloadStr);
        if (bound) {
            signedBytes = signedRequestBytes(payloadStr);
            ({ inviter: inviterPubkey, timestamp, intendedFor, namesEntryId } = bound);
            audience = bound.host;
        } else {
            let payloadJson = payloadStr;
            if (!payloadStr.trim().startsWith('{')) {
                signedBytes = Buffer.from(payloadStr, 'base64');
                payloadJson = Buffer.from(signedBytes).toString('utf8');
            }
            const payloadObj = JSON.parse(payloadJson);
            ({ i: inviterPubkey, t: timestamp, f: intendedFor } = payloadObj);
        }

        // The inviter in the one spelling (isMemberKeySpelling), before any lookup. The signature below decodes the
        // inviter's hex, so a ticket Bob's key signs naming `BOB…` or `bob…zz` verified; and a row an old door stored
        // under that spelling is a member of its own, which let the key's holder admit people as it, even once Bob
        // was removed (4111764568). Refused here, so checkInvite's preflight and redeemOfflineTicket agree and nothing is written.
        if (!isMemberKeySpelling(inviterPubkey)) {
            return { ok: false, reason: 'unknown_inviter', error: INVITER_KEY_SPELLING };
        }

        // A member of this node (isNodeMember, the invite test's first half; whether they may bring someone in now is
        // asked once the signature checks out, below), not just a row: a pruned account keeps its row, and so does the
        // old key of a member being re-keyed, and a ticket either signs would bring its holder in as someone new
        // (engine/invites.ts); a visitor's row never joined, and its ticket would admit anyone, itself too.
        if (!isNodeMember(db, inviterPubkey)) {
            return { ok: false, reason: 'unknown_inviter', error: word('Inviter is not a formally recognized member of this decentralized mesh') };
        }

        const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
        const FUTURE_SKEW_MS = 10 * 60 * 1000;
        if (typeof timestamp !== 'number' || timestamp > Date.now() + FUTURE_SKEW_MS) {
            return { ok: false, reason: 'invalid', error: 'Offline ticket timestamp is invalid' };
        }
        if (Date.now() - timestamp > THIRTY_DAYS_MS) {
            return { ok: false, reason: 'expired', error: 'This offline ticket has expired (maximum 30 days issuance)' };
        }

        // The signature's 64 bytes. Base64 reads the same bytes from many spellings (without the `==`, with spaces, in
        // the URL-safe alphabet), so the ticket is marked used by the one spelling of them (below), never by the string
        // as sent: by the string, each re-spelling was a new unused ticket, and one ticket let any number of people in.
        if (typeof signatureBase64 !== 'string') return { ok: false, reason: 'malformed', error: 'Malformed or broken offline ticket payload' };
        const signature = Buffer.from(signatureBase64, 'base64');
        if (signature.length !== 64) return { ok: false, reason: 'invalid', error: word('Invalid cryptographic signature structure') };

        const spkiHeader = Buffer.from('302a300506032b6570032100', 'hex');
        const spki = Buffer.concat([spkiHeader, Buffer.from(inviterPubkey, 'hex')]);
        const publicKeyObject = crypto.createPublicKey({
            key: spki,
            format: 'der',
            type: 'spki'
        });

        const isValid = crypto.verify(
            undefined,
            signedBytes,
            publicKeyObject,
            signature
        );

        if (!isValid) return { ok: false, reason: 'invalid', error: word('Invalid cryptographic signature structure') };

        // The whole invite test (mayBringSomeoneIn): not while the inviter's account is paused. Only once the signature
        // checks out: a member's key is in every ticket they gave out, so anyone can write one naming it, and a forged
        // ticket reads the same whether that member is paused or not (as a replaced key is answered only past its
        // signature, https-server.ts). A member whose account is paused is still a member here: the words say the ticket
        // can't be used for now, and nothing of why (the same reason, so each app's own words for it still fit).
        if (!mayBringSomeoneIn(db, inviterPubkey)) {
            return {
                ok: false, reason: 'unknown_inviter',
                error: isSuspendedAccount(db, inviterPubkey)
                    ? word('The member who made this ticket can’t bring anyone in for now, so it can’t be used. Ask another member for a fresh one.')
                    : word('Inviter is not a formally recognized member of this decentralized mesh'),
            };
        }

        const refused = binding?.({ format: bound ? 2 : 1, audience, inviter: inviterPubkey });
        if (refused) return { ok: false, reason: refused.reason, error: refused.error };

        // Standard padded base64, as the apps write it (native encodeBase64, core toBase64, the web app's btoa): for
        // their tickets this is the string as sent, so a ticket used before this stays used.
        const codeHash = crypto.createHash('sha256').update(signature.toString('base64')).digest('hex').substring(0, 16);
        return { ok: true, inviterPubkey, timestamp, intendedFor, ...(namesEntryId ? { namesEntryId } : {}), codeHash };
    } catch (e) {
        return { ok: false, reason: 'malformed', error: 'Malformed or broken offline ticket payload' };
    }
}

export function checkInvite(db: Db, codeOrTicket: string, binding?: TicketBinding): InviteCheckResult {
    const raw = codeOrTicket.trim();
    if (!raw) return { valid: false, reason: 'invalid' };

    if (raw.startsWith('BP-')) {
        const verified = verifyOfflineTicket(db, raw.substring(3), binding);
        if (!verified.ok) return { valid: false, reason: verified.reason };

        // Replay/Single-use enforcement check in database
        const used = db.prepare("SELECT used_by FROM invite_codes WHERE code = ?").get(verified.codeHash) as any;
        if (used) return { valid: false, reason: 'used' };

        const inviter = getMember(db, verified.inviterPubkey);
        return { valid: true, inviterCallsign: inviter?.callsign || null };
    }

    const row = db.prepare("SELECT * FROM invite_codes WHERE code = ?").get(raw) as any;
    if (!row) return { valid: false, reason: 'invalid' };
    if (row.used_by) return { valid: false, reason: 'used' };

    // standard online codes generated more than 30 days ago expire
    const ageMs = Date.now() - new Date(row.created_at).getTime();
    if (ageMs > INVITE_LIFE_MS) return { valid: false, reason: 'expired' };
    // Its maker has since been pruned or re-keyed, or is a visitor's row (a code made before visitors couldn't make
    // them): redeemInvite refuses it (apps/server engine/invites.ts), so say so now.
    if (!mayBringSomeoneIn(db, row.created_by)) return { valid: false, reason: 'unknown_inviter' };

    const inviter = getMember(db, row.created_by);
    return { valid: true, inviterCallsign: inviter?.callsign || null };
}

export function getInvitesByMember(db: Db, pubkey: string): MyInvite[] {
    const rows = db.prepare("SELECT * FROM invite_codes WHERE created_by = ?").all(pubkey) as any[];
    return rows.map(r => {
        const madeAt = Date.parse(r.created_at);
        return {
            code: r.code,
            createdBy: r.created_by,
            createdAt: r.created_at,
            usedBy: r.used_by,
            usedAt: r.used_at,
            intendedFor: r.intended_for || undefined,
            namesEntryId: r.names_entry_id || null,
            vouchAmount: r.vouch_amount_c || null,
            voucherLevel: r.voucher_level_c || null,
            expiresAt: Number.isFinite(madeAt) ? new Date(madeAt + INVITE_LIFE_MS).toISOString() : null,
        };
    });
}

export function getInviteTree(db: Db, rootPubkey?: string): InviteTreeNode[] {
    const members = getAllMembers(db);
    const byPubkey = new Map<string, Member>();
    for (const m of members) byPubkey.set(m.publicKey, m);

    // Group children by their inviter (invitedBy) for O(1) retrieval
    const childrenByInviter = new Map<string, Member[]>();
    for (const m of members) {
        if (!m.invitedBy) continue;
        if (!childrenByInviter.has(m.invitedBy)) childrenByInviter.set(m.invitedBy, []);
        childrenByInviter.get(m.invitedBy)!.push(m);
    }

    function buildNode(m: Member): InviteTreeNode {
        const children = childrenByInviter.get(m.publicKey) || [];
        return {
            publicKey: m.publicKey,
            callsign: m.callsign,
            joinedAt: m.joinedAt,
            invitedBy: m.invitedBy,
            status: m.status || 'active',
            children: children.map(buildNode).sort((a, b) => a.callsign.localeCompare(b.callsign))
        };
    }

    if (rootPubkey) {
        const root = byPubkey.get(rootPubkey);
        return root ? [buildNode(root)] : [];
    }

    // Default: find all roots (no inviter, or inviter is 'genesis', or inviter not present)
    const roots = members.filter(m => !m.invitedBy || m.invitedBy === 'genesis' || !byPubkey.has(m.invitedBy));
    return roots.map(buildNode).sort((a, b) => a.callsign.localeCompare(b.callsign));
}

/**
 * Whether this node has invalidated `pubkey`: a re-key has started (issueRekeyCode, for a lost or stolen phone) or
 * finished (completeRekey). The key can still sign, but the server's write guards refuse it (assertMemberActive), it is
 * no member here (isNodeMember) and it reads nothing as one (readsAsMember). Both writers of invalidated_keys lowercase.
 */
export function isInvalidatedKey(db: Db, pubkey: string | null | undefined): boolean {
    if (!pubkey) return false;
    return !!prepared(db, "SELECT 1 FROM invalidated_keys WHERE public_key = ?").get(pubkey.toLowerCase());
}

/**
 * Whether `pubkey`'s row here is a visitor's (members.is_visitor), not a member's: a key a member sent a message or
 * Beans to that has no account here, or a member of another community (the server's registerVisitor, the only writer).
 * Nobody invited it and it came in through no door, so it is no member here (isNodeMember) and reads only what a
 * non-member reads (readsAsMember). What it may still do is isLiveVisitor's. Joining for real (its own signed redeem of
 * an invite or an offline ticket, the open door, a knock) makes the same row a member's.
 */
export function isVisitorKey(db: Db, pubkey: string | null | undefined): boolean {
    if (!pubkey) return false;
    const row = db.prepare("SELECT is_visitor FROM members WHERE public_key = ?").get(pubkey) as { is_visitor: number | null } | undefined;
    return !!row?.is_visitor;
}

/**
 * THE VISITOR TEST: whether `pubkey` holds a visitor's row here that still receives what is sent to it: a visitor's row
 * (isVisitorKey), not closed ('pruned'), for a key no re-key has invalidated. Such a key does what a key with no row
 * does, and three things more (the director's rule, 2026-09-26, on Marty's "they receive messages and Beans but see
 * only what a non-member sees"):
 *  - in a direct conversation it is already a participant of, it sends and replies, marks it read and mutes it (the
 *    server's messaging engine and routes); it opens no new conversation;
 *  - it sends Beans it holds to a key that has a row here (the server's transfer(), under every rule a member's send
 *    keeps);
 *  - it reads its own messages and Beans (https-server.ts visitorsOwnRead), and its /ws socket gets what is sent to it
 *    in those (socketStanding).
 * Everything else a member may do it is refused, as a key with no row is. Pass the verified signer.
 */
export function isLiveVisitor(db: Db, pubkey: string | null | undefined): boolean {
    if (!pubkey) return false;
    const row = db.prepare("SELECT status, is_visitor FROM members WHERE public_key = ?").get(pubkey) as
        { status: string | null; is_visitor: number | null } | undefined;
    return !!row && !!row.is_visitor && row.status !== 'pruned' && !isInvalidatedKey(db, pubkey);
}

/**
 * Whether `pubkey` has already joined this node, for the doors (open join, knocks): a member row that isn't a
 * visitor's. A visitor's row hasn't: it may knock, be invited and join like anyone new, and joining makes that row a
 * member's. A closed account's row ('pruned') has, visitor or not: it can't join again.
 */
export function alreadyJoined(db: Db, pubkey: string | null | undefined): boolean {
    if (!pubkey) return false;
    const row = db.prepare("SELECT status, is_visitor FROM members WHERE public_key = ?").get(pubkey) as
        { status: string | null; is_visitor: number | null } | undefined;
    return !!row && (!row.is_visitor || row.status === 'pruned');
}

/**
 * THE ACT TEST: whether `pubkey` may act as a member of this node. A member row that exists, isn't a visitor's and isn't
 * pruned, for a key this node hasn't invalidated. A pruned or self-deleted account keeps its row and can still sign, but
 * it is no longer in the community. Nor is the old key of a member being re-keyed: its row stays, set to 'suspended', and
 * the key can still sign until the new phone binds a new one, however long that takes (an expired code leaves both as
 * they are). Nor is a visitor's row (isVisitorKey): it never joined, so it acts as a key with no row does, apart from
 * what isLiveVisitor lists.
 *
 * Every other status counts, 'suspended' and 'disabled' included: what a suspended member may still do is suspension's
 * own rule (assertMemberActive, and each route's). The re-key is caught by its invalidated key, not by 'suspended',
 * because a report's suspension from before the pause wrote the same status.
 *
 * NOT the test for what only members may read: that is readsAsMember, which is stricter. Pass the verified signer (the
 * route's ctx.state.actor), never a key from the request.
 */
export function isNodeMember(db: Db, pubkey: string | null | undefined): boolean {
    if (!pubkey) return false;
    const row = prepared(db, "SELECT status, is_visitor FROM members WHERE public_key = ?").get(pubkey) as
        { status: string | null; is_visitor: number | null } | undefined;
    return !!row && !row.is_visitor && row.status !== 'pruned' && !isInvalidatedKey(db, pubkey);
}

/** A member keeps their row and account under these, but reads nothing as a member while they last (readsAsMember). */
const READS_AS_NON_MEMBER_WHILE: ReadonlySet<string> = new Set(['suspended', 'disabled']);

/**
 * Whether `pubkey`'s account is suspended: 'disabled' by an admin's or a report's pause or a community vote, or
 * 'suspended' (the old key of a member being re-keyed, or a report's suspension made before the pause wrote 'disabled').
 * The same two statuses readsAsMember holds back. Every role the member holds is kept while it lasts; what a role lets
 * them DO rests until it ends (a group convenor's powers: groups.ts assertConvenorPowersActive), and they bring nobody
 * in (mayBringSomeoneIn). Pass the verified signer.
 */
export function isSuspendedAccount(db: Db, pubkey: string | null | undefined): boolean {
    if (!pubkey) return false;
    const row = db.prepare("SELECT status FROM members WHERE public_key = ?").get(pubkey) as { status: string | null } | undefined;
    return !!row && READS_AS_NON_MEMBER_WHILE.has(row.status ?? '');
}

/**
 * THE READ TEST: whether `pubkey` gets what only members of this node may read, where anyone else gets a non-member's
 * copy or nothing: contact details shared with Community, Trade Partners or Friends (contactViewer), who voted for what
 * in a poll, the People list's distances, the activity feed, the /ws member feed, and the member's view of the listings
 * on a node that shows visitors the listings and not the people (the server's viewerTier). One test, so they cannot
 * drift apart.
 *
 * A member of this node (isNodeMember: a row that isn't a visitor's, not pruned, a key no re-key has invalidated) who is
 * not 'suspended' or 'disabled' (by an admin, a report or a community vote): while suspended, a member sees what a
 * non-member sees, and reads as a member again the moment the suspension ends (Marty, 2026-09-26). A visitor receives
 * messages and Beans and sees only what a non-member sees (Marty, 2026-09-26).
 *
 * Reads only: what a suspended member may DO is isNodeMember's and suspension's, and a visitor's is isLiveVisitor's.
 * Pass the verified signer (the route's ctx.state.actor), never a key from the request.
 */
export function readsAsMember(db: Db, pubkey: string | null | undefined): boolean {
    if (!pubkey) return false;
    const row = db.prepare("SELECT status, is_visitor FROM members WHERE public_key = ?").get(pubkey) as
        { status: string | null; is_visitor: number | null } | undefined;
    if (!row || row.is_visitor || row.status === 'pruned' || READS_AS_NON_MEMBER_WHILE.has(row.status ?? '')) return false;
    return !isInvalidatedKey(db, pubkey);
}

/**
 * Whether `pubkey` passes the gated-read gate (ENFORCE_READ_AUTH): the act test (isNodeMember), which a visitor's row
 * fails. Looser than readsAsMember on one point only: a suspended or disabled member passes, because what they may still
 * do (close their own trades, answer their messages, run their own group's and event's chat) needs their own account's
 * reads. What only members may read is held back from them inside the gate, by readsAsMember on each such read. A
 * visitor gets past the gate only to its own messages and Beans (https-server.ts `visitorsOwnRead`). Pass the verified
 * signer.
 */
export function passesReadGate(db: Db, pubkey: string | null | undefined): boolean {
    return isNodeMember(db, pubkey);
}

/**
 * THE INVITE TEST: whether `pubkey` may bring someone into this node: make an invite (apps/server engine/invites.ts
 * canInvite), sign an offline ticket that admits someone (verifyOfflineTicket), or answer a request to join (the knock
 * routes). The act test (isNodeMember), which a visitor's row fails: a visitor never joined, and an invite, a ticket or a
 * knock's invite of its own would admit anyone, itself included.
 *
 * And not while their account is paused or suspended (isSuspendedAccount; removal by vote S1, scratch/fable-design/
 * DESIGN-removal-by-vote-fable.md §3.1, G4): an admin's pause, a report's or a community vote's. #1177 let them, so a
 * member paused for bringing in fake accounts kept bringing them in. It holds the moment the pause starts, and a code they
 * made before it is refused until it ends (engine/invites.ts redeemInvite asks this of its maker at the redeem). The
 * re-key's hold is caught first, by its invalidated key.
 *
 * Only a key in the one spelling (isMemberKeySpelling). A row an old door stored under another spelling of a member's
 * key is nobody who signs now: a code it made before that rule, or a ticket naming it (verifyOfflineTicket), would let
 * that key's holder keep admitting people through it, even once the member whose key it is was removed.
 *
 * Pass the verified signer, or the maker a code or a ticket names.
 */
export function mayBringSomeoneIn(db: Db, pubkey: string | null | undefined): boolean {
    return isMemberKeySpelling(pubkey) && isNodeMember(db, pubkey) && !isSuspendedAccount(db, pubkey);
}

/** ownersWhoAddedAsFriend's query, keyed on the viewer; idx_friends_friend_pubkey answers it (test-schema-upgrade-triggers-visitors.ts). */
export const OWNERS_WHO_ADDED_AS_FRIEND_SQL = "SELECT owner_pubkey FROM friends WHERE friend_pubkey = ?";

/**
 * tradePartnersOf's query: the other side of every marketplace trade the viewer is on, as buyer or as seller. Every
 * status counts (requested, pending, completed, disputed, cancelled, rejected, and any added later), so there is no
 * status test. The two halves are answered by idx_marketplace_transactions_buyer_status and _seller_status.
 */
export const TRADE_PARTNERS_SQL = `
    SELECT seller_pubkey AS partner FROM marketplace_transactions WHERE buyer_pubkey = ?
    UNION
    SELECT buyer_pubkey FROM marketplace_transactions WHERE seller_pubkey = ?`;

/** Every member who has added `viewerPubkey` as a friend: contactVisibleTo's friends check for many owners at once. */
export function ownersWhoAddedAsFriend(db: Db, viewerPubkey: string | null | undefined): Set<string> {
    if (!viewerPubkey) return new Set();
    const rows = db.prepare(OWNERS_WHO_ADDED_AS_FRIEND_SQL).all(viewerPubkey) as any[];
    return new Set(rows.map(r => r.owner_pubkey));
}

/**
 * Every member `viewerPubkey` has a marketplace trade with, in any state and either way round: a row in
 * marketplace_transactions with the two of them as buyer and seller. The escrow engine writes that row when a trade
 * is requested (or accepted outright) and only ever moves its status, so a trade once entered stays entered. A direct
 * Bean transfer (the `transactions` ledger) is not a trade here: the apps never call one a trade, and "Visible when you
 * enter a trade" names the marketplace's step.
 */
export function tradePartnersOf(db: Db, viewerPubkey: string | null | undefined): Set<string> {
    if (!viewerPubkey) return new Set();
    const rows = db.prepare(TRADE_PARTNERS_SQL).all(viewerPubkey, viewerPubkey) as any[];
    return new Set(rows.map(r => r.partner));
}

/** Who is reading, for contactVisibleTo. Worked out once per request (contactViewer), then asked about each owner. */
export interface ContactViewer {
    /** The verified signer (the route's ctx.state.actor), or null when the request is unsigned. */
    pubkey: string | null;
    /** Reads as a member of this node (readsAsMember). Community, Trade Partners and Friends all need one. */
    isMember: boolean;
    /** Every owner who has added the viewer as a friend (ownersWhoAddedAsFriend). */
    addedBy: ReadonlySet<string>;
    /** Every member the viewer has a marketplace trade with (tradePartnersOf). */
    tradePartners: ReadonlySet<string>;
}

/**
 * What contactVisibleTo needs to know about `viewerPubkey`, which must be the verified signer, never a value from the
 * request: anyone can name a friend's key. A viewer that is not a member is looked up no further.
 */
export function contactViewer(db: Db, viewerPubkey: string | null | undefined): ContactViewer {
    const pubkey = viewerPubkey || null;
    const isMember = readsAsMember(db, pubkey);
    return {
        pubkey,
        isMember,
        addedBy: isMember ? ownersWhoAddedAsFriend(db, pubkey) : new Set(),
        tradePartners: isMember ? tradePartnersOf(db, pubkey) : new Set(),
    };
}

/**
 * Whether `viewer` may see the contact details of `ownerPubkey`, who chose `visibility` for them
 * (Settings → "Who can see this?").
 *
 * THE rule, for every route that sends a member's contact details: the profile page, the member list,
 * and any route added later. A route never decides this itself. They drifted once: the profile page
 * honoured the choice while GET /api/community/members sent every member's contact to every reader.
 *
 *  - The owner always sees their own.
 *  - Nobody else who doesn't read as a member of this node (readsAsMember): not an unsigned reader (read auth
 *    can be off), not a signed non-member, not a pruned account, not a suspended or disabled member while that
 *    lasts, not a visitor.
 *  - 'community': every member.
 *  - 'trade_partners': a member the owner has a marketplace trade with, in any state (tradePartnersOf).
 *  - 'friends': a member the OWNER has added as a friend (a `friends` row owner → viewer). One-way on
 *    purpose: adding someone as your friend does not reveal their contact to you.
 *  - 'hidden', no visibility stored, or a value this node doesn't know: nobody else.
 */
export function contactVisibleTo(
    ownerPubkey: string,
    visibility: string | null | undefined,
    viewer: ContactViewer,
): boolean {
    if (viewer.pubkey && viewer.pubkey === ownerPubkey) return true;
    if (!viewer.isMember) return false;
    switch (visibility) {
        case 'community':
            return true;
        case 'trade_partners':
            return viewer.tradePartners.has(ownerPubkey);
        case 'friends':
            return viewer.addedBy.has(ownerPubkey);
        default:
            return false;
    }
}

export function getProfile(db: Db, publicKey: string, requesterPubkey?: string): MemberProfile | null {
    const row = db.prepare(`${MEMBER_WITH_PHOTO_SQL} WHERE m.public_key = ?`).get(publicKey) as any;
    if (!row) return null;
    const profile = rowToProfile(row);
    if (profile.contact && !contactVisibleTo(publicKey, row.contact_visibility, contactViewer(db, requesterPubkey))) {
        profile.contact = null;
    }
    return profile;
}

/**
 * Every member's profile, not pruned, each `avatar` its URL (avatarUrlOf), never the photo: a list of every member must
 * not read every photo (MEMBER_WITH_PHOTO_SQL). For the admins' members screen, served by the node itself, which shows
 * a URL as it shows a photo.
 */
export function getAllProfiles(db: Db, requesterPubkey?: string): MemberProfile[] {
    const rows = db.prepare("SELECT * FROM members WHERE status != 'pruned'").all() as any[];
    const viewer = contactViewer(db, requesterPubkey);

    const profiles: MemberProfile[] = [];
    for (const row of rows) {
        const profile = rowToProfile(row);
        profile.avatar = avatarUrlOf(row.public_key, row.avatar_ref);
        if (profile.contact && !contactVisibleTo(profile.publicKey, row.contact_visibility, viewer)) {
            profile.contact = null;
        }
        profiles.push(profile);
    }
    return profiles;
}
