// Stateful remote state sync import & topology node role management.
//
// Extracted from apps/server/src/state-engine.ts.

import type Database from 'better-sqlite3';
import { db, afterTransactionCommit, visitorsMarked, noteVisitorsMarkedByMainServer } from '../db/db.js';
import { truncateWalAfterDelete } from '../db/wal-truncate.js';
import { getNodeRole } from '../config/node-role.js';
import crypto from 'node:crypto';
import { bodyOfSignedText, bytesOfSignedText, copiedFreeTags, copiedPostTags, isHundredths, own, photoFocusList, replaceLoneSurrogates, storedFreeTags, storedPhotoFocus, storedPostTags } from '@beanpool/core';
import { attachmentKey, getImageStore, headObject, readObject, postPhotoKey, MAX_OBJECT_BYTES, type ObjectInfo } from '../storage/image-store.js';
import { deleteStoredObjects, photoDataOfAsync, storePhotoColumnsAsync, type PhotoColumns } from '../storage/image-columns.js';
import { readProfileRecord } from '../config/node-profile.js';
import { readCommunitySettings } from '../config/community-settings.js';
import { writeOpenJoinRecord } from './open-join.js';
import { noteMainServerOpenJoinKeyId, recordedOpenJoinKeyId } from '../services/open-join-key.js';
import { recoverySealEpoch } from '../services/recovery-seal-key.js';
import { isLockedPushTombstone } from '../services/push-token-seal.js';
import { deleteTombstonedCopies } from './recovery-shares.js';
import { importedArea, refreshMemberAreas } from './member-area.js';
import { importPlainTables, deletePlainRow, plainRowStamp } from './plain-tables.js';
import { PLAIN_TABLES, plainTableTriggers } from './replication-manifest.js';
import type { CopyPageHeader, CopyRowCounts } from './copy-pages.js';
import { RowRules } from '../db/table-rules.js';
import { mergeReplicatedWatches } from './place-watches.js';
import { mergeReplicatedKnocks } from './knocks.js';
import { mergeReplicatedDirectory } from './directory-cache.js';
import { mergeReplicatedNotices } from './kept-notices.js';
import { mergeReplicatedBlocks, noteMemberBlocksFromMainServer, PAIR_TOMBSTONES_OF } from './member-blocks.js';
import { DELETED_POST_TITLE, dropSearchLeftovers } from './post-scrub.js';
import {
    mergeReplicatedInvalidatedKeys, followReplicatedRekeys, dropMovedRecoveryCopies, noteReplacedKeysFromMainServer,
    type ReplicatedRekey,
} from './key-move.js';
import {
    exportSyncState as exportSyncStateEngine,
    clearEnterpriseFloorCache,
    groupDescriptionAsCopied,
    setGroupPicture,
    setMemberPhoto,
    isWellFormedKey,
    isLocalDate,
    repeatRuleCell,
    repeatSkipsCell,
    summariseLedger,
    type LedgerSummary,
    type SyncAccount,
    type SyncPayload,
    type Transaction
} from '@beanpool/engine';

// The node's role lives in config/node-role.ts, a leaf module the database's boot can ask too (db.ts
// markExistingVisitors); re-exported here, where the rest of the server imports it from.
export { getNodeRole, setNodeRole, type NodeRole } from '../config/node-role.js';

/**
 * What this importer keeps, as a number (design scratch/global-node/DESIGN-standby-takeover-gaps-opus.md §4.3). A standby
 * records the format its copy was made with (`replica_format` in node_config, noteReplicaFormat); while that is older than
 * this, its puller asks for one force-resync (services/backup-puller.ts). A whole copy can't repair what an older importer
 * got wrong: it skips every row whose stamp hasn't moved. Raise it in the PR that changes what the importer keeps.
 *
 *  1. The ledger is the main server's exactly: every account as it holds it and no other, each trade's fee and project;
 *     and a standby seeds no BeanPool enterprise of its own (G0, G9). A standby with no record of a format is older.
 *  2. Listings, deals, their photos and projects are the main server's rows verbatim (G1, G1b): a listing of this
 *     community's own names no origin (before, the main server's PeerId, so a promoted standby took every one for another
 *     community's), its category, cash note and search words follow each edit, a deal keeps its dispute resolution and
 *     last reminder, and every stamp is the main server's (IMPORT_KEEPS_STAMPS). A copy made by format 1 holds those
 *     rows under stamps no later copy moves past.
 *  3. No trade the standby made itself. Its own demurrage flush, and a Bean move made on it (a send, a trade, a member's
 *     own delete), wrote trades the main server never made, which no copy removes: the import never deletes a trade a
 *     copy doesn't name. Now the flush writes nothing on a standby (engine/audit.ts persistDecayAndCommons) and every
 *     Bean move refuses there before it writes (config/node-role.ts assertLedgerWritable). The force-resync this format
 *     asks for clears the ones a standby already holds, of both kinds, a format 2 standby's included.
 *  4. A member's and an enterprise's standing are the main server's (G2a, G2b, G2c): every members column, verbatim (an
 *     enterprise, a vouch, a freeze, granted credit, a pause, a map pin; before, a fixed list, and the first voucher kept
 *     over a withdrawal), each member's preferences (holiday, notification settings), who keeps each enterprise and the
 *     keepers' pledges. A copy made by format 3 holds members rows under the main server's stamps without those columns,
 *     which no later copy moves past.
 *  5. In-flight money and governance are the main server's (G3), on the generic path for plain tables
 *     (engine/plain-tables.ts): keepers' wages owed, Decisions and their ballots, a role a Decision holds aside, keeper
 *     requests and changes, succession and convenor votes, invites, re-key codes, recovery releases and links with other
 *     communities. A copy made by format 4 or older holds none of them, or rows this standby wrote itself (an invite it
 *     made, a link it created at boot), which no copy names.
 *  6. Members' devices and conveniences are the main server's (G4), on the same path: the phones they get pushes on and
 *     their leave statements, chat mutes, what keepers have read of their enterprise's thread, event reminders already
 *     sent, the activity list, and the pricing guide as the main server priced and edited it, with members' price
 *     reports. A copy made by format 5 or older holds none of them, or rows this standby wrote itself (the pricing guide
 *     it seeded at boot, an activity line for a listing made on it, a phone that registered with it).
 *  7. A whole copy is built from nothing, in pages, in a staging database, and swapped in at a restart (design
 *     scratch/global-node/DESIGN-paged-copies-fable.md §4, P2; services/stager.ts): exact by construction, with no table
 *     left out for its size. A copy made by format 6 or older was an import over the rows the standby held, cleared first
 *     only by a force-resync, and may lack the rows of a table a copy left out for its size.
 *  8. Listing photos travel by reference (P4): a copy's photo rows name each object by its sha256, and the standby fetches
 *     only the objects its store lacks (routes/backup.ts sync-object). A standby sends this number when it opens a copy
 *     (X-Replica-Format), and a main server sends a copy only to one at OLDEST_STANDBY_FORMAT or later (8 from here): an
 *     older one's import drops a photo row that carries no bytes, so it is refused, loudly, rather than sent a copy without
 *     its photos.
 *     A copy made by format 7 holds the same rows, its photos stored from the bytes that came inline; its re-seed fetches
 *     no object this standby's store already holds.
 *  9. Members' phones are locked (services/push-token-seal.ts, push design step 2): each push_tokens row is a token's id
 *     and its box, never the token, and leave statements and tombstones name the id. A standby drops, at its boot, the
 *     rows a copy made by format 8 or older gave it with tokens in the clear (it has no key to lock them), and its main
 *     server's locked rows, stamped when that server locked them, may be behind this standby's cursor already: the re-seed
 *     brings them all.
 * 10. Events keep the host's clock, its zone, and whether they are online, with the join link (event_start_local,
 *     event_end_local, event_tz, event_online, event_link; DESIGN-event-times §2): an importer before this one drops the
 *     five, so a copy it made lacks them and the re-seed brings them. OLDEST_STANDBY_FORMAT is 10 from here: a main server
 *     refuses a copy or a delta to an older standby, loudly, rather than send it one that loses them (an online event
 *     would land as a pinless in-person one with no link).
 * 11. An event's "host lets people in" and each RSVP's let-in are the main server's (posts.event_host_lets_in,
 *     event_rsvps.let_in_at and let_in_by; DESIGN-global-member-privacy-fable.md §2.4). An importer before this one drops
 *     them, under stamps no later copy moves past, and the state hash reads no flag: promoted, such a standby would open an
 *     event's note and chat to everyone Going. The re-seed brings them. OLDEST_STANDBY_FORMAT is 11 from here, for the same
 *     reason as 10: a copy or a delta sent to an older standby would lose them.
 * 12. Repeating events (DESIGN-event-times §8): a series' rule, its last date and its cancelled dates (event_repeat,
 *     event_repeat_until, event_repeat_skips), the date each RSVP is for (event_rsvps.occurrence_at), and reminder marks
 *     keyed on the date (event_reminders_sent.occurrence_at). An importer before this one drops them: a series would land
 *     as a one-off that never moves on after a take-over, every regular's old RSVP would count for the new date, and a
 *     second week's reminder mark would fold into the first's. OLDEST_STANDBY_FORMAT is 12 from here, as 10 and 11 were.
 * 13. A poll's typed Other (schema.sql poll_answers): what an anonymous poll's members answered travels in the poll's row, and
 *     an open vote's link to its words on its vote (poll_votes.other_answer_id). An importer before this one drops both: after
 *     a take-over a sealed poll would count no answers and its words would be gone. OLDEST_STANDBY_FORMAT is 13 from here, as
 *     10 to 12 were.
 * 14. Chat photos, DM and group alike (gap G4): `message_attachments` on the plain path, each object fetched by reference
 *     (attachmentReferenceOf), and deleted with its tombstone. An importer before this one keeps none (it knows no such plain
 *     table), and its cursor is past every photo already sent: the re-seed brings them all. OLDEST_STANDBY_FORMAT stays: an
 *     older standby is no worse off than before, its photos unavailable after a take-over as they always were.
 * 15. Money is whole hundredths (DESIGN-atomic-beans-fable.md): every money field `*_c`, an integer (balance_c, amount_c,
 *     fee_c, price_c, commonsBalance_c, ...). An importer before this one reads none of them, so OLDEST_STANDBY_FORMAT is 15:
 *     a copy or a delta is never sent to an older standby.
 * 16. A forum section's group and a topic's poll (slice F8, engine/forum-sections.ts: forum_sections.group_id,
 *     forum_topics.poll_post_id), and what topics link (forum_links). An importer before this one drops the group: a group's
 *     section would land as every member's, and every member reading that standby, or a server promoted from it, would read
 *     the group's topics. OLDEST_STANDBY_FORMAT is 16 from here, as 11 was for the let-in: a copy or a delta is never sent to
 *     an older standby.
 */
export const REPLICA_FORMAT = 16;

/**
 * The oldest importer a main server sends a copy to (routes/backup.ts sync-copy, a whole copy or a delta): 8 photos by
 * reference, 10 event times, 11 the let-in, 12 repeating events, 15 money in hundredths, 16 a forum section's group; raise it
 * with any format whose older importer drops a column.
 */
export const OLDEST_STANDBY_FORMAT = 16;

/**
 * The format this standby's copy was made with; 0 when it has no record of one: it has never landed a copy, or only
 * copies made before the record. With no cursor either, it holds no copy, and the next one is its first, a seed
 * (ImportOptions.seed); with a cursor, its copies are held to its ledger like any other's until its re-seed lands
 * (services/backup-puller.ts). Only this standby writes the record, when a whole copy built in a staging database is
 * swapped in (services/stager.ts): a copy can neither set it nor take it away, and a refused one leaves it as it was
 * (design scratch/global-node/DESIGN-replica-flood-bounds-opus.md §4.2, N).
 */
export function replicaFormatOfCopy(): number {
    const row = db.prepare(`SELECT value FROM node_config WHERE key = 'replica_format'`).get() as { value: string } | undefined;
    const n = Number(row?.value);
    return Number.isInteger(n) && n > 0 ? n : 0;
}

/** This standby's copy is now one this importer made from nothing: written into a whole copy's staging database. */
export function noteReplicaFormat(): void {
    db.prepare(`INSERT OR REPLACE INTO node_config (key, value) VALUES ('replica_format', ?)`).run(String(REPLICA_FORMAT));
}

/**
 * Each category of the sync payload this importer writes, and the table it writes it into (the manifest's `payload` for
 * that table, engine/replication-manifest.ts): each is held to the row cap (MAX_IMPORT_ROWS_PER_CATEGORY), and one over it
 * is named by its table. The plain tables are checked under their own names.
 */
const IMPORT_CATEGORIES = {
    members: 'members', posts: 'posts', photos: 'post_photos', projects: 'projects', ratings: 'ratings', accounts: 'accounts',
    transactions: 'transactions', marketplaceTransactions: 'marketplace_transactions', friends: 'friends',
    conversations: 'conversations', conversationParticipants: 'conversation_participants', messages: 'messages',
    abuseReports: 'abuse_reports', creatorChannels: 'creator_channels', pulseItems: 'pulse_items', recoveryShares: 'recovery_shares',
    settlements: 'settlements', pollVotes: 'poll_votes', eventRsvps: 'event_rsvps', groups: 'groups', groupMembers: 'group_members',
    openJoins: 'open_joins', placeWatches: 'place_watches', directoryCache: 'directory_cache', joinRequests: 'join_requests',
    moderationNotices: 'moderation_notices', memberBlocks: 'member_blocks', invalidatedKeys: 'invalidated_keys',
    treasuryOperators: 'treasury_operators', enterprisePledges: 'enterprise_pledges', tombstones: 'tombstones',
} as const satisfies Partial<Record<keyof SyncPayload, string>>;

/**
 * The tables a copy is refused over rather than left out of (design §5): the ledger and what a take-over's money needs
 * whole and consistent with it. A copy with the accounts and not the trades, or the trades and not the keys they name, can
 * pass the conservation guard and leave a ledger nobody can check against its trades; a wage marked paid on the main
 * server and stale here is paid twice after a take-over. `members`, because keys, the visitor mark, credit floors and the
 * read gates hang off it. Escrow is here as its deals (`marketplace_transactions`); listings are not (director, §8 Q1).
 */
export const LEDGER_SET: ReadonlySet<string> = new Set([
    'members', 'accounts', 'transactions', 'marketplace_transactions', 'settlements', 'treasury_operators',
    'enterprise_pledges', 'invalidated_keys', 'deferred_wage_claims', 'standing_deals', 'bills',
    // What a standing deal's period costs when it was lowered (DESIGN-getting-paid-fable.md §5): its money on a take-over.
    'standing_period_changes',
]);

/**
 * A copy refused because a table of the ledger set (LEDGER_SET) has more rows than one import takes. Thrown before
 * anything is written: the standby keeps the copy it last landed. `tables` names them, as the manifest does; never a count
 * or a value from the copy in the report (services/standby-report.ts).
 */
export class OversizedCopyError extends Error {
    constructor(readonly tables: string[], detail: string) {
        super(`[Sync] This copy has more rows than one import takes (${detail}) in ${tables.join(', ')}, which the ledger needs whole: `
            + 'refused, and this standby keeps the copy it last landed');
        this.name = 'OversizedCopyError';
    }
}

/**
 * A copy served in pages (engine/copy-pages.ts), as the importer reads each page: what every page carries beside its rows,
 * and what the opening page and the last add. A whole payload (the old routes) has none of these.
 */
export type CopyPage = SyncPayload & Partial<CopyPageHeader>;

/**
 * What a copy's opening page says of the whole copy, for a page imported on its own (ImportOptions.part): the categories
 * and plain tables it carries (`rowCounts`, counted in the copy's snapshot), whether it carries the keepers
 * (`treasuryOperators`, a whole set in the opening page alone), and its time (`generatedAt`).
 */
export interface CopyPart {
    rowCounts: CopyRowCounts;
    treasury: boolean;
    generatedAt: string | null;
}

/** Whether a payload is a page of a copy served in pages: its copy's id and its number. */
export function isCopyPage(p: unknown): p is CopyPage {
    const page = p as Partial<CopyPageHeader> | null;
    return !!page && typeof page.copyId === 'string' && typeof page.n === 'number';
}

/** What a copy's opening page says of the whole copy (CopyPart). */
export function copyPartOf(opening: CopyPage): CopyPart {
    return {
        rowCounts: isPlainObject(opening.rowCounts) ? opening.rowCounts as CopyRowCounts : {},
        treasury: Array.isArray(opening.treasuryOperators),
        generatedAt: typeof opening.generatedAt === 'string' ? opening.generatedAt : null,
    };
}

/**
 * Each category the copy carries, and each plain table, as an array on `payload`: its rows, or none. A category a copy
 * carries has no key on a page that holds none of its rows (engine/copy-pages.ts), where a whole payload named it with an
 * empty array: filled, a whole copy's pages read as that payload read, its sets whole (the keepers' pledges, each plain
 * table), and each flag the importer reads off a category being there (the replaced keys, the block lists, the invites the
 * knocks read) says what the copy carries, not what one page happens to hold.
 */
function withCarriedCategories(payload: CopyPage, part: CopyPart): CopyPage {
    const out: Record<string, unknown> = { ...payload };
    for (const key of Object.keys(part.rowCounts)) {
        if (key !== 'plainTables' && !Array.isArray(out[key])) out[key] = [];
    }
    const plainIn = isPlainObject(payload.plainTables) ? payload.plainTables : {};
    const plainCarried = isPlainObject(part.rowCounts.plainTables) ? Object.keys(part.rowCounts.plainTables) : [];
    if (plainCarried.length > 0 || isPlainObject(payload.plainTables)) {
        const plain: Record<string, unknown> = { ...plainIn };
        for (const table of plainCarried) if (!Array.isArray(plain[table])) plain[table] = [];
        out.plainTables = plain;
    }
    return out as unknown as CopyPage;
}

/**
 * A whole copy's pages, or all of a delta's, as one payload: the opening page's fields, each category's rows and each plain
 * table's from every page in page order, the last page's closing fields (`pages`, `rowsSent`, `photosOmitted`,
 * `tableHashes`), and every category and plain table the copy carries (withCarriedCategories). The pages must be one copy,
 * every page of it, in order; THROWS otherwise. What the importer imports (importRemoteState, each page's signature
 * checked first), and what a whole copy's check reads (services/backup-puller.ts checkWholeCopy).
 */
export function mergeCopyPages(pages: readonly CopyPage[]): CopyPage {
    if (pages.length === 0 || !pages.every(isCopyPage)) throw new Error('[Sync] Not the pages of a copy');
    const copyId = pages[0].copyId;
    pages.forEach((page, i) => {
        if (page.copyId !== copyId || page.n !== i || page.last !== (i === pages.length - 1)) {
            throw new Error(`[Sync] These pages are not one copy, every page in order (page ${i} is ${String(page.copyId).slice(0, 8)}/${page.n}${page.last ? ', its last' : ''})`);
        }
    });
    const part = copyPartOf(pages[0]);
    const categories = Object.keys(part.rowCounts).filter((k) => k !== 'plainTables');
    const out: Record<string, unknown> = { ...pages[0] };
    const plain: Record<string, unknown[]> = {};
    for (const [i, page] of pages.entries()) {
        if (i > 0) {
            for (const key of categories) {
                const rows = (page as unknown as Record<string, unknown>)[key];
                if (!Array.isArray(rows)) continue;
                out[key] = Array.isArray(out[key]) ? [...(out[key] as unknown[]), ...rows] : [...rows];
            }
        }
        if (isPlainObject(page.plainTables)) {
            for (const [table, rows] of Object.entries(page.plainTables)) {
                if (Array.isArray(rows)) (plain[table] ??= []).push(...rows);
            }
        }
    }
    if (Object.keys(plain).length > 0 || isPlainObject(pages[0].plainTables)) out.plainTables = plain;
    const last = pages[pages.length - 1];
    for (const key of ['pages', 'rowsSent', 'photosOmitted', 'tableHashes'] as const) {
        if (last[key] !== undefined) out[key] = last[key];
    }
    out.last = true;
    return withCarriedCategories(out as unknown as CopyPage, part);
}

/**
 * A whole copy found this standby's ledger isn't its main server's (services/backup-puller.ts checkWholeCopy): kept as
 * node_config `replica_ledger_mismatch`, the last one, for the owners' notice (design G8) to read.
 */
export function noteLedgerMismatch(record: {
    at: string; snapshotGeneratedAt: string | null; differing: number; unreadable: number; examples: string[]; resync: string;
}): void {
    db.prepare(`INSERT OR REPLACE INTO node_config (key, value) VALUES ('replica_ledger_mismatch', ?)`).run(JSON.stringify(record));
}

/** The main server's ledger as this standby last copied it (node_config `replica_main_ledger`), for a take-over's audit. */
export interface MainLedgerRecord extends LedgerSummary {
    /** The copy's `generatedAt`: when the main server's ledger was this. */
    generatedAt: string | null;
}

/**
 * The main server's ledger as a copy carries it (every entry with a key), kept as node_config `replica_main_ledger` when it
 * changes, so `generatedAt` is the first copy that carried it. Inside the import's transaction (importRemoteState), or once
 * a whole copy built in a staging database has every page in (services/stager.ts).
 */
export function noteMainLedger(accounts: readonly SyncAccount[], generatedAt: string | null): void {
    const summary = summariseLedger(accounts.filter((a) => typeof a?.publicKey === 'string')
        .map((a) => ({ publicKey: a.publicKey, balance_c: a.balance_c })));
    const last = mainLedgerAtLastCopy();
    if (!last || last.digest !== summary.digest || last.sum !== summary.sum) {
        const record: MainLedgerRecord = { ...summary, generatedAt };
        db.prepare(`INSERT OR REPLACE INTO node_config (key, value) VALUES ('replica_main_ledger', ?)`).run(JSON.stringify(record));
    }
}

export function mainLedgerAtLastCopy(): MainLedgerRecord | null {
    const row = db.prepare(`SELECT value FROM node_config WHERE key = 'replica_main_ledger'`).get() as { value: string } | undefined;
    if (!row) return null;
    try {
        const r = JSON.parse(row.value);
        return r && typeof r.digest === 'string' ? r as MainLedgerRecord : null;
    } catch {
        return null;
    }
}

export function getSyncCursor(peerId: string): string | null {
    const row = db.prepare(`SELECT last_synced_at FROM sync_cursors WHERE peer_id=?`).get(peerId) as { last_synced_at: string } | undefined;
    return row?.last_synced_at ?? null;
}

/**
 * #134: Write one row to sync_audit_log recording the identity and change counts
 * of a completed importRemoteState() call. Exported separately so the production
 * code path can be exercised in tests without a live libp2p signature.
 * Failures are logged but never re-thrown — an audit write failure must never
 * abort or mask a successful import.
 */
export interface SyncAuditEntry {
    originPeerId: string;
    originNodeId: string;
    newMembers: number;
    updatedMembers: number;
    newPosts: number;
    updatedPosts: number;
    newTransactions: number;
    accountChanges: number;
    marketplaceTxns: number;
    newMessages: number;
    tombstonesApplied: number;
    conflictsSkipped: number;
    recoverySharesImported: number;
}

export function writeSyncAuditLog(entry: SyncAuditEntry): void {
    try {
        db.prepare(`
            INSERT INTO sync_audit_log
                (origin_peer_id, origin_node_id,
                 new_members, updated_members, new_posts, updated_posts,
                 new_transactions, account_changes, marketplace_txns,
                 new_messages, tombstones_applied, conflicts_skipped, recovery_shares_imported)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
            entry.originPeerId, entry.originNodeId,
            entry.newMembers, entry.updatedMembers,
            entry.newPosts, entry.updatedPosts,
            entry.newTransactions, entry.accountChanges,
            entry.marketplaceTxns, entry.newMessages,
            entry.tombstonesApplied, entry.conflictsSkipped,
            entry.recoverySharesImported
        );
    } catch (auditErr: any) {
        console.error(`[Sync] ⚠️ Failed to write sync_audit_log row (import itself succeeded):`, auditErr?.message || auditErr);
    }
}

export function setSyncCursor(peerId: string, cursor: string): void {
    const now = new Date().toISOString();
    db.prepare(`
        INSERT INTO sync_cursors (peer_id, last_synced_at, last_sync_attempt_at)
        VALUES (?, ?, ?)
        ON CONFLICT(peer_id) DO UPDATE SET
            last_synced_at = excluded.last_synced_at,
            last_sync_attempt_at = excluded.last_sync_attempt_at
    `).run(peerId, cursor, now);
}

/** Forgets a pull cursor: a take-over's, whose server copies from nobody now (services/takeover.ts). */
export function deleteSyncCursor(peerId: string): void {
    db.prepare('DELETE FROM sync_cursors WHERE peer_id = ?').run(peerId);
}

export function recordSyncAttempt(peerId: string): void {
    const now = new Date().toISOString();
    db.prepare(`
        INSERT INTO sync_cursors (peer_id, last_synced_at, last_sync_attempt_at)
        VALUES (?, ?, ?)
        ON CONFLICT(peer_id) DO UPDATE SET
            last_sync_attempt_at = excluded.last_sync_attempt_at
    `).run(peerId, now, now);
}

let currentImportOrigin: string | null = null;

export function getCurrentImportOrigin(): string | null {
    return currentImportOrigin;
}

export interface ImportResult {
    newMembers: number;
    updatedMembers: number;
    newPosts: number;
    updatedPosts: number;
    newTransactions: number;
    accountChanges: number;
    marketplaceTxns: number;
    newMessages: number;
    tombstonesApplied: number;
    conflictsSkipped: number;
    recoverySharesImported: number;
    /** The plain tables' rows written or deleted (engine/plain-tables.ts, design G3). */
    plainChanges: number;
    /**
     * `<table>:<key>.<column>` for each value of the copy's plain tables this database's rules refuse, left out of its row's
     * write, and `<table>:<key>` for a row not written at all: this standby's row isn't the main server's there, and the
     * whole-copy check counts the rows (services/backup-puller.ts checkWholeCopy).
     */
    plainTablesLeftOut: string[];
    /**
     * Each value of the copy's members rows this table's own rules refuse (a goal below 0 from a main server whose column
     * has no CHECK), left out of the write: this standby's row isn't the main server's there, and the whole-copy check says
     * so (services/backup-puller.ts checkWholeCopy).
     */
    valuesLeftOut: ValueLeftOut[];
    /**
     * The tables this copy left out whole because it carries more rows of them than one import takes (design §5, D), by
     * the manifest's names, sorted: this standby keeps its rows of each as they were, and the rest landed. Never one of the
     * ledger set (a copy over the cap there is refused, OversizedCopyError). `tombstones` here asks the puller for one
     * force-resync. Only a whole payload of the old routes leaves a table out: a copy served in pages never does
     * (importRemoteState), so this is always empty for the puller's copies (P3 removes it).
     */
    tablesLeftOut: string[];
}

/** A value of a members row the import left out, the member's key in full (writeMemberStanding). */
export interface ValueLeftOut {
    publicKey: string;
    column: string;
}

/** A value left out, as the logs and the whole-copy check name it: `<member key's first 16>.<column>`. */
export function valueLeftOutName(v: ValueLeftOut): string {
    return `${v.publicKey.slice(0, 16)}.${v.column}`;
}

export interface SyncCallbacks {
    getPrivateKey: () => any;
    publicKeyToProtobuf: (key: any) => Uint8Array;
    publicKeyFromProtobuf: (bytes: Uint8Array) => any;
    /** Put the in-memory ledger (every account and the Commons pot) back to what the `accounts` rows hold. */
    resyncLedgerToRows: () => void;
    broadcast: (event: any) => void;
}

export async function signSyncPayload(cb: SyncCallbacks, payload: SyncPayload): Promise<SyncPayload> {
    const signed = await signSyncBody(cb, JSON.stringify(payload));
    if (signed) {
        payload.signature = signed.signature;
        payload.publicKey = signed.publicKey;
    }
    return payload;
}

/**
 * This server's signature over a payload's JSON as it will be sent, and its public key, as signSyncPayload puts them on a
 * payload: the importer checks them over the JSON of everything else it received (importRemoteState). A copy served in
 * pages signs each page's text with it (engine/copy-pages.ts). Null when this server has no key yet, or signing failed.
 */
export async function signSyncBody(cb: SyncCallbacks, rawBody: string): Promise<{ signature: string; publicKey: string } | null> {
    const privateKey = cb.getPrivateKey();
    if (!privateKey) return null;
    try {
        const signatureBytes = await privateKey.sign(new TextEncoder().encode(rawBody));
        return {
            signature: Buffer.from(signatureBytes).toString('hex'),
            publicKey: Buffer.from(cb.publicKeyToProtobuf(privateKey.publicKey)).toString('hex'),
        };
    } catch (e: any) {
        console.error(`[Sync] Failed to sign payload:`, e.message || e);
        return null;
    }
}

/**
 * Put the photo bytes back into the sync payload (storage design §7: the payload does NOT change this phase).
 *
 * `exportSyncStateEngine` does `SELECT * FROM post_photos`, so once a row has been evacuated its `photo_data`
 * is null and four new columns have appeared. Both would be a wire change, and a wire change here is a
 * compatibility break with every peer and every replica that has not been upgraded yet — including the delta
 * backup replica, which reconstructs a whole node from this payload. So the rows are put back exactly as they
 * were: `photo_data` rebuilt from the store, and the store's own columns stripped.
 *
 * `photoDataOf` reproduces the original string character for character (see storage/image-columns.ts), so a
 * peer's import is byte-identical to what it would have received before the photo was evacuated. Photos by
 * reference is a later phase; until then the saving is on disk here, not on the wire.
 *
 * ## A photo this node can no longer read is OMITTED, never exported empty
 *
 * If the images directory has been lost or unmounted, `photoDataOf` throws. That must not fail the whole
 * export — a replica pulling a delta needs the ledger rows in it far more than it needs one photo. But it
 * must not export the row either. The importer (`INSERT OR REPLACE INTO post_photos`, below) treats every
 * row it receives as authoritative, and an empty `photo_data` is not storable, so the replica would write
 * `photo_data = ''`: a row the evacuation job skips (`photo_data != ''`) and the photo route reads as
 * nothing. The replica's intact copy would be gone for good, because the row's `updated_at` never changed
 * and no later delta pull would ever send it again.
 *
 * So the row is dropped from the payload. The importer only upserts what it is given, so what it does not
 * receive it keeps. This is the one case where the backup copy is the only good one left, and the export's
 * job is to not destroy it.
 *
 * ## …and the payload SAYS which rows those were
 *
 * "What it does not receive it keeps" is true of a delta or of a whole copy of one page taken over the rows a
 * standby holds, and false of a whole copy built in a staging database (services/stager.ts), which starts from
 * nothing: a row dropped here is one the replica would lose when that copy is swapped in. Its object would become
 * an orphan and the daily sweep reclaim it after the grace period.
 *
 * So the keys of the omitted rows go into {@link SyncPayload.photosOmitted} — an additive, optional field a
 * peer that does not know it simply ignores — and the stager carries exactly those rows over from the standby's
 * live copy. It is logged on both sides: this node says it could not read them, and the replica says it is keeping them.
 */
/**
 * Put every photo in an incoming payload through the image store, keyed `post_id|order_num`.
 *
 * A peer still sends bytes inline (the payload is frozen this phase), and they go straight through the store
 * on the way in — so an importing node's database does not re-grow by everything its peers hold. A value the
 * store cannot reproduce exactly stays in the row, as it would have before.
 *
 * Runs before the import transaction opens, so the write lock is never held across an fsync. See the call
 * site for why that matters on a small node.
 *
 * Through the store's NON-blocking write, a few at a time: on an S3 node each photo is a PUT to the bucket,
 * and a first full snapshot carries every photo a peer holds — one blocking round trip each would hold the
 * node for minutes, and the host watchdog restarts a node that stops answering for one.
 *
 * A photo by reference (photoReferenceOf) carries no bytes: its row names the object the puller fetched into this
 * server's store before the import (services/backup-puller.ts fetchPhotoObjects), under the key this server keeps it by.
 * A copy one of whose photos by reference has no object there, at its size, or no address a store keeps, is refused
 * here, before anything is written: a row naming an object this server doesn't hold would be a listing that shows no
 * photo, which no later delta mends (its stamp never moves). On a page of a whole copy built in a staging database
 * (`objectsLater`) the objects are fetched once every page is in, and the copy's closing check refuses it if any listing
 * photo it holds has no object (services/stager.ts): its rows are written as they come.
 */
async function storeImportedPhotos(photos: any[], opts: { objectsLater: boolean }): Promise<Map<string, PhotoColumns & { updated_at: string | null }>> {
    const store = getImageStore();
    // Written a few at a time; results kept by index so "last one wins" below still means the payload's order.
    const written: (PhotoColumns | null)[] = new Array(photos.length).fill(null);
    const withoutObject: string[] = [];
    let next = 0;
    const worker = async (): Promise<void> => {
        while (next < photos.length) {
            const i = next++;
            const ph = photos[i];
            if (namesPhotoObject(ph)) {
                const ref = photoReferenceOf(ph);
                if (!ref) {
                    withoutObject.push(`${String(ph?.post_id)}|${String(ph?.order_num)} (no address a store keeps)`);
                    continue;
                }
                const columns: PhotoColumns = { photo_data: null, storage_key: ref.key, sha256: ref.sha256, bytes: ref.bytes, mime: ref.mime };
                if (opts.objectsLater) {
                    written[i] = columns;
                    continue;
                }
                const held = await headObject(store, ref.key);
                if (held && held.bytes === ref.bytes) written[i] = columns;
                else withoutObject.push(`${ref.post_id}|${ref.order_num}`);
                continue;
            }
            if (typeof ph.photo_data !== 'string' || ph.photo_data.length === 0) continue;
            written[i] = await storePhotoColumnsAsync(
                store,
                sb => postPhotoKey(ph.post_id, ph.order_num, sb.sha256, sb.mime),
                ph.photo_data,
            );
        }
    };
    await Promise.all(Array.from({ length: Math.min(EXPORT_READ_CONCURRENCY, photos.length) }, worker));
    if (withoutObject.length > 0) {
        throw new Error(`[Sync] ${withoutObject.length} listing photo(s) this copy names by reference have no object in this server's image store `
            + `(${withoutObject.slice(0, 3).join(', ')}${withoutObject.length > 3 ? ', …' : ''}): refused, nothing written`);
    }
    const out = new Map<string, PhotoColumns & { updated_at: string | null }>();
    for (let i = 0; i < photos.length; i++) {
        const ph = photos[i];
        // The other half of the rule `restoreInlinePhotos` keeps on the way out, enforced here on the way
        // in — because the peer sending this payload may be a node that has not been upgraded yet, and
        // during a rolling upgrade it usually is. A photo row with no bytes carries no information, and
        // applying one can only destroy: INSERT OR REPLACE would overwrite an intact local photo with a row
        // the evacuation job skips and the photo route serves as a 404, and the peer's unchanged
        // `updated_at` means no later delta pull ever corrects it. Nothing to apply, so apply nothing.
        if (!written[i]) continue;
        // Last one wins, exactly as the INSERT OR REPLACE loop did when a payload named the same slot twice. With the
        // main server's stamp: this standby's own would outrank a delete made there after it (a photo tombstone). Null
        // when it holds none; the row's INSERT fills that from the listing.
        out.set(`${ph.post_id}|${ph.order_num}`, { ...written[i]!, updated_at: typeof ph.updated_at === 'string' ? ph.updated_at : null });
    }
    return out;
}

/**
 * A listing photo by reference, as a copy's page names it (photoRowsByReference): its object's sha256 (lowercase hex),
 * media type and size, and the key this server's store keeps it under (storage/image-store.ts postPhotoKey, from the row's
 * listing and slot and those). Content-addressed on both servers: the same photo is the same key here whatever key the
 * main server's store has it under, so a standby that holds it already fetches nothing.
 */
export interface PhotoReference {
    post_id: string;
    order_num: number;
    sha256: string;
    mime: string;
    bytes: number;
    key: string;
    /**
     * A chat photo's (attachmentReferenceOf, gap G4): its line's id; `post_id` is then '' and `order_num` 0. An object the
     * main server no longer serves is no failed copy for one of these (services/backup-puller.ts fetchPhotoObjects).
     */
    message_id?: string;
}

/** How a reference is named in the logs and a failed pull's record: a listing photo's `post_id|order_num`, a chat photo's line. */
export function referenceLabel(ref: PhotoReference): string {
    return ref.message_id !== undefined ? `chat photo ${ref.message_id}` : `listing photo ${ref.post_id}|${ref.order_num}`;
}

/**
 * A chat photo's object by reference (gap G4): a copy's `message_attachments` row (a plain table, verbatim) that names its
 * object by `sha256` and `bytes`, with no ciphertext in the row, as the reference the puller fetches before the import
 * (services/backup-puller.ts fetchPhotoObjects), under the key both servers keep it by, which the row names
 * (storage/image-store.ts attachmentKey). Null for a row that holds its ciphertext, or names no object, or names one any other
 * way (a row from before `sha256`, until the main server's evacuation job fills it in): it lands as it is, and its photo is
 * unavailable on this server until a copy names its object.
 */
export function attachmentReferenceOf(row: unknown): PhotoReference | null {
    const r = row as { message_id?: unknown; data?: unknown; storage_key?: unknown; sha256?: unknown; bytes?: unknown } | null;
    if (!r || typeof r !== 'object') return null;
    const { message_id, data, storage_key, sha256, bytes } = r;
    if (typeof data === 'string' && data.length > 0) return null;
    if (typeof message_id !== 'string' || !message_id || typeof storage_key !== 'string') return null;
    if (typeof sha256 !== 'string' || !SHA256_HEX.test(sha256)) return null;
    if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes <= 0 || bytes > MAX_OBJECT_BYTES) return null;
    let key: string;
    try { key = attachmentKey(message_id); } catch { return null; }
    if (storage_key !== key) return null;
    return { post_id: '', order_num: 0, sha256, mime: 'application/octet-stream', bytes, key, message_id };
}

const SHA256_HEX = /^[0-9a-f]{64}$/;
/** A media type as a data URL or an object carries it (`type/subtype`), nothing a header or a key could be broken by. */
const PHOTO_MIME = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,63}\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,63}$/;

/** Whether a copy's photo row names its object by reference: no bytes, and a `sha256`, well formed or not. */
export function namesPhotoObject(row: unknown): boolean {
    const r = row as { photo_data?: unknown; sha256?: unknown } | null;
    return !!r && typeof r === 'object' && (typeof r.photo_data !== 'string' || r.photo_data.length === 0) && r.sha256 !== undefined && r.sha256 !== null;
}

/**
 * A photo row's reference, checked: its sha256, media type, size (at most MAX_OBJECT_BYTES) and slot, and the key it is
 * kept under. Null when any is not one a store keeps. The main server sends by reference only a row this accepts; the
 * standby refuses a copy that names an object any other way (services/backup-puller.ts).
 */
export function photoReferenceOf(row: unknown): PhotoReference | null {
    const r = row as { post_id?: unknown; order_num?: unknown; sha256?: unknown; mime?: unknown; bytes?: unknown } | null;
    if (!r || typeof r !== 'object') return null;
    const { post_id, order_num, sha256, mime, bytes } = r;
    if (typeof post_id !== 'string' || !post_id || typeof order_num !== 'number' || !Number.isInteger(order_num) || order_num < 0) return null;
    if (typeof sha256 !== 'string' || !SHA256_HEX.test(sha256)) return null;
    if (typeof mime !== 'string' || !PHOTO_MIME.test(mime)) return null;
    if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes <= 0 || bytes > MAX_OBJECT_BYTES) return null;
    let key: string;
    try { key = postPhotoKey(post_id, order_num, sha256, mime); } catch { return null; }
    return { post_id, order_num, sha256, mime, bytes, key };
}

/**
 * The listing photos' objects this server holds whose bytes are not the ones their rows name (a same-size corruption at
 * rest, which a head can't see), by storage key: found by the object route as it hashes what it would send
 * (routes/backup.ts sync-object), which answers 410 for one instead. photoRowsByReference then leaves each out of a copy and
 * names it in `photosOmitted`, as a photo whose object this server can't find, so a standby keeps its own copy and a new
 * one seeds without it (review 4148896755). In memory: after a restart the next standby that asks finds it again.
 */
const unreadablePhotoObjects = new Set<string>();

/**
 * A listing photo's object whose bytes hash to `got`, not the `sha256` its row names: remembered (unreadablePhotoObjects),
 * and said once in the log, for the operator, the first time it is found.
 */
export function notePhotoObjectUnreadable(key: string, sha256: string, got: string, bytes: number): void {
    if (unreadablePhotoObjects.has(key)) return;
    unreadablePhotoObjects.add(key);
    console.error(`[Sync] A listing photo's object in this server's image store is not the photo its row names: ${key} holds ${bytes} bytes `
        + `with sha256 ${got.slice(0, 12)}…, not ${sha256.slice(0, 12)}…. Copies leave that photo out (a standby keeps its own copy of it) `
        + 'until the object is restored, from a standby\'s store or a backup, or the member posts the photo again.');
}

/**
 * Whether a listing photo's object found unreadable (unreadablePhotoObjects) still is: read and hashed again, so an object
 * restored under it is sent again and forgotten here. A read that fails keeps it so.
 */
async function stillUnreadable(key: string, sha256: string): Promise<boolean> {
    try {
        const bytes = await readObject(getImageStore(), key);
        if (bytes && crypto.createHash('sha256').update(bytes).digest('hex') === sha256) {
            unreadablePhotoObjects.delete(key);
            console.log(`[Sync] A listing photo's object found not to be its photo reads right again (${key}): copies send it again.`);
            return false;
        }
    } catch { /* still unreadable */ }
    return true;
}

/**
 * Each photo row of a copy served in pages (`SELECT * FROM post_photos`, engine/copy-pages.ts), by index, as a standby that
 * takes photos by reference is sent it (design scratch/global-node/DESIGN-paged-copies-fable.md §6, P4): a row whose bytes
 * are in this server's image store goes without them, naming its object by `sha256`, `mime` and `bytes`, which the standby
 * fetches only when its own store lacks it (routes/backup.ts sync-object). Nothing is read but a head of the object, so a
 * whole copy of a community with 30,000 photos no longer carries their 4 GB, every day.
 *
 * `photosOmitted` keeps its rule: a row whose object this server can't find in its store at its size (a lost or unmounted
 * images directory, a bucket that doesn't answer), or whose object's bytes were found not to be its photo when a standby
 * asked for them (notePhotoObjectUnreadable), is left out and named, so a standby keeps its own copy. A row that holds
 * its bytes inline (one its store couldn't reproduce exactly, or not yet evacuated), or whose store columns name no object
 * by reference (photoReferenceOf), goes with its bytes, exactly as every copy's did (restorePhotoRows).
 */
export async function photoRowsByReference(photos: any[]): Promise<({ row: any } | { omitted: string })[]> {
    const store = getImageStore();
    const results: ({ row: any } | { omitted: string })[] = new Array(photos.length);
    const withBytes: number[] = [];
    let next = 0;
    const worker = async (): Promise<void> => {
        while (next < photos.length) {
            const i = next++;
            const row = photos[i];
            const stored = (typeof row.photo_data !== 'string' || row.photo_data.length === 0) && typeof row.storage_key === 'string' && row.storage_key.length > 0;
            const ref = stored ? photoReferenceOf({ post_id: row.post_id, order_num: row.order_num, sha256: row.sha256, mime: row.mime, bytes: row.bytes }) : null;
            if (!ref) {
                withBytes.push(i);
                continue;
            }
            let held: ObjectInfo | null;
            try {
                // A head, not a read: on an S3 node a round trip with no body, and the node keeps serving meanwhile.
                held = await headObject(store, row.storage_key);
            } catch (e) {
                results[i] = { omitted: `${row.post_id}|${row.order_num}` };
                console.error('[Sync] Could not find a photo in the image store; omitting the row from this copy so a replica keeps its own:', (e as Error)?.message || e);
                continue;
            }
            if (!held || held.bytes !== ref.bytes) {
                results[i] = { omitted: `${row.post_id}|${row.order_num}` };
                console.error(`[Sync] ${held ? `The object of a photo is ${held.bytes} bytes, where its row says ${ref.bytes}` : 'A photo\'s object is missing from the image store'} `
                    + `(${row.storage_key}); omitting the row from this copy so a replica keeps its own copy.`);
                continue;
            }
            // Its bytes found not to be its photo (notePhotoObjectUnreadable): left out and named, as one this server can't find.
            if (unreadablePhotoObjects.has(row.storage_key) && await stillUnreadable(row.storage_key, ref.sha256)) {
                results[i] = { omitted: `${row.post_id}|${row.order_num}` };
                continue;
            }
            const out: any = { post_id: row.post_id, order_num: row.order_num };
            if (row.updated_at !== undefined) out.updated_at = row.updated_at;
            out.sha256 = ref.sha256;
            out.mime = ref.mime;
            out.bytes = ref.bytes;
            results[i] = { row: out };
        }
    };
    await Promise.all(Array.from({ length: Math.min(EXPORT_READ_CONCURRENCY, photos.length) }, worker));
    if (withBytes.length > 0) {
        withBytes.sort((a, b) => a - b);
        const restored = await restorePhotoRows(withBytes.map((i) => photos[i]));
        withBytes.forEach((i, j) => { results[i] = restored[j]; });
    }
    return results;
}

/**
 * How many photos an export reads from the store at once. On disk each read is a local syscall and this changes
 * nothing; on S3 it is a round trip, and a full export names every photo on the node — one at a time that is
 * minutes, all at once it is thousands of sockets on a 1 GB host.
 */
const EXPORT_READ_CONCURRENCY = 8;

async function restoreInlinePhotos(payload: SyncPayload): Promise<SyncPayload> {
    const photos = (payload as any).photos as any[] | undefined;
    if (!Array.isArray(photos) || photos.length === 0) return payload;
    const results = await restorePhotoRows(photos);
    const omitted: string[] = [];
    (payload as any).photos = results.flatMap((r) => {
        if ('omitted' in r) { omitted.push(r.omitted); return []; }
        return [r.row];
    });
    if (omitted.length > 0) {
        // Named in the payload so a resync can keep the replica's copies. Additive: a peer that does not know
        // the field ignores it, and the rows it receives are exactly the rows it received before.
        payload.photosOmitted = omitted;
        warnPhotosOmitted(omitted);
    }
    return payload;
}

/** Said on this server when an export leaves photo rows out (restoreInlinePhotos). */
export function warnPhotosOmitted(omitted: readonly string[]): void {
    console.warn(
        `[Sync] ⚠️  ${omitted.length} photo row(s) are NOT in this export: this node cannot read the object `
        + `each one names, so sending the row would blank a peer's or a replica's good copy. `
        + `The payload names them so a force-resync keeps them: ${omitted.slice(0, 5).join(', ')}`
        + `${omitted.length > 5 ? ', …' : ''}`,
    );
}

/**
 * Each photo row (`SELECT * FROM post_photos`) as restoreInlinePhotos sends it, by index: the row with its bytes put back,
 * or, for a row whose object this server can't read, its `post_id|order_num`, which the export leaves out and names. A copy
 * served in pages restores each slice of rows with it (engine/copy-pages.ts).
 */
export async function restorePhotoRows(photos: any[]): Promise<({ row: any } | { omitted: string })[]> {
    const store = getImageStore();
    // Filled by index, so the payload keeps exactly the order the engine exported — the reads finish in any order.
    const results: ({ row: any } | { omitted: string })[] = new Array(photos.length);
    let next = 0;
    const worker = async (): Promise<void> => {
        while (next < photos.length) {
            const i = next++;
            const row = photos[i];
            let photoData: string | null;
            try {
                // Non-blocking: on an S3 node this is a bucket round trip, and the node keeps serving meanwhile.
                photoData = await photoDataOfAsync(row, store);
            } catch (e) {
                results[i] = { omitted: `${row.post_id}|${row.order_num}` };
                console.error('[Sync] Could not read a photo out of the image store; omitting the row from this export so a replica keeps its own copy:', e);
                continue;
            }
            // `photoDataOf` returns null only for a row that genuinely holds no image and names no object.
            // Such a row exported whatever its column held before this change, so it still does.
            const out: any = { post_id: row.post_id, photo_data: photoData ?? row.photo_data ?? null, order_num: row.order_num };
            if (row.updated_at !== undefined) out.updated_at = row.updated_at;
            results[i] = { row: out };
        }
    };
    await Promise.all(Array.from({ length: Math.min(EXPORT_READ_CONCURRENCY, photos.length) }, worker));
    return results;
}

export async function exportSyncState(
    cb: SyncCallbacks,
    nodeId: string,
    since?: string | null,
    commonsBalance = 0
): Promise<SyncPayload> {
    // The plain tables (in-flight money and governance) as the manifest names them (engine/replication-manifest.ts).
    const payload = await restoreInlinePhotos(exportSyncStateEngine(db, nodeId, since, commonsBalance, PLAIN_TABLES));
    Object.assign(payload, payloadRecords());
    return signSyncPayload(cb, payload);
}

/** What a payload carries beside the tables (payloadRecords). */
export type PayloadRecords = Pick<SyncPayload, 'nodeProfile' | 'openJoinKeyId' | 'visitorsMarked' | 'sealEpoch' | 'communitySettings'>;

/**
 * What every payload carries beside the tables, from this server's node_config and settings, in the payload's order; a
 * copy served in pages carries them in its opening page (engine/copy-pages.ts). Put on before the signature, so signed with
 * the rest.
 */
export function payloadRecords(): PayloadRecords {
    const out: PayloadRecords = {};
    // What kind of node this is, so a standby keeps it and a take-over or a hand promotion from there can't run
    // the community as another kind (config/node-profile.ts). node_config itself is not replicated.
    out.nodeProfile = readProfileRecord();
    // Which key the `openJoins` rows are hashed with: a hash of it, never the key, which is a file and travels only in
    // the take-over keys (services/open-join-key.ts). A node_config row, so here rather than in the table export.
    out.openJoinKeyId = recordedOpenJoinKeyId();
    // Whether this node's visitors' rows are marked (db.ts markExistingVisitors), so a standby, which marks none itself,
    // knows the marks in its copy are the main server's and a promotion doesn't mark again on less. A node_config row.
    out.visitorsMarked = visitorsMarked();
    // The recovery seal's epoch (services/recovery-seal-key.ts): new each time this main server records clearing its
    // database after sealing, so a standby that cleared under another one clears again after a rollback past the seal,
    // whichever server was updated first. Only a main server names one. A node_config row.
    if (getNodeRole() === 'primary') {
        const sealEpoch = recoverySealEpoch();
        if (sealEpoch) out.sealEpoch = sealEpoch;
    }
    // The community's own settings (config/community-settings.ts): a standby keeps them, applied to nothing, for a
    // take-over or a hand promotion to install. In every payload, delta or whole: a settings change moves no row.
    out.communitySettings = readCommunitySettings();
    return out;
}

function applyTombstoneLocally(tableName: string, rowKey: string, deletedAt: string): boolean {
    switch (tableName) {
        case 'friends': {
            const [owner, friend] = rowKey.split('|');
            if (!owner || !friend) return false;
            const r = db.prepare(`DELETE FROM friends WHERE owner_pubkey=? AND friend_pubkey=?`).run(owner, friend);
            return r.changes > 0;
        }
        case 'projects': {
            // As the main server's delete does (db.ts deleteCrowdfundProject): the project's trades stay, no longer naming
            // it. That write moves no trade's watermark, so it reaches a standby with the project's tombstone, here.
            db.prepare(`UPDATE transactions SET project_id = NULL WHERE project_id = ?`).run(rowKey);
            const r = db.prepare(`DELETE FROM projects WHERE id=?`).run(rowKey);
            return r.changes > 0;
        }
        case 'post_photos': {
            const [postId, orderNum] = rowKey.split('|');
            if (!postId || orderNum === undefined) return false;
            // Row now, object after the commit (storage design §7).
            const key = (db.prepare(`SELECT storage_key FROM post_photos WHERE post_id=? AND order_num=?`)
                .get(postId, Number(orderNum)) as any)?.storage_key as string | undefined;
            const r = db.prepare(`DELETE FROM post_photos WHERE post_id=? AND order_num=?`).run(postId, Number(orderNum));
            if (r.changes > 0 && key) afterTransactionCommit(() => deleteStoredObjects(db, [key]));
            return r.changes > 0;
        }
        case 'event_rsvps': {
            const [postId, memberPubkey] = rowKey.split('|');
            if (!postId || !memberPubkey) return false;
            const r = db.prepare(`DELETE FROM event_rsvps WHERE post_id=? AND member_pubkey=?`).run(postId, memberPubkey);
            return r.changes > 0;
        }
        // The event scrub deletes a chat's messages and its membership 30 days after the event ended
        // (docs/events-on-the-map.md §2.2). A backup is a full copy, so without these two cases the
        // primary would scrub and the replica would keep the only surviving copy of a private chat and
        // of who was going. `messages` is keyed by the message id, `conversation_participants` by
        // `conversationId|publicKey`, the same shape the conversation-consolidation migration writes.
        case 'messages': {
            const r = db.prepare(`DELETE FROM messages WHERE id=?`).run(rowKey);
            return r.changes > 0;
        }
        // A chat photo the main server deleted (its line deleted or removed, its author's account, a withdrawn request): a
        // plain table's row (gap G4), and its object here after the commit, as a listing photo's (storage design §7), so a
        // deleted photo leaves this standby's store too, not only its rows.
        case 'message_attachments': {
            const key = (db.prepare(`SELECT storage_key FROM message_attachments WHERE message_id=?`).get(rowKey) as { storage_key: string | null } | undefined)?.storage_key;
            const r = db.prepare(`DELETE FROM message_attachments WHERE message_id=?`).run(rowKey);
            if (r.changes > 0 && key) afterTransactionCommit(() => deleteStoredObjects(db, [key]));
            return r.changes > 0;
        }
        case 'conversation_participants': {
            const [conversationId, publicKey] = rowKey.split('|');
            if (!conversationId || !publicKey) return false;
            const r = db.prepare(`DELETE FROM conversation_participants WHERE conversation_id=? AND public_key=?`).run(conversationId, publicKey);
            return r.changes > 0;
        }
        // A whole conversation deleted on the primary: the old chat groups (removed 2026-09-19, groups decision 2)
        // and the per-post threads chat consolidation collapsed. Its messages and membership go with it.
        case 'conversations': {
            const doomedObjects = (db.prepare(
                `SELECT storage_key FROM message_attachments WHERE storage_key IS NOT NULL AND message_id IN (SELECT id FROM messages WHERE conversation_id=?)`
            ).all(rowKey) as any[]).map(r => r.storage_key as string);
            db.prepare(`DELETE FROM message_attachments WHERE message_id IN (SELECT id FROM messages WHERE conversation_id=?)`).run(rowKey);
            if (doomedObjects.length > 0) afterTransactionCommit(() => deleteStoredObjects(db, doomedObjects));
            db.prepare(`DELETE FROM messages WHERE conversation_id=?`).run(rowKey);
            db.prepare(`DELETE FROM conversation_participants WHERE conversation_id=?`).run(rowKey);
            const r = db.prepare(`DELETE FROM conversations WHERE id=?`).run(rowKey);
            return r.changes > 0;
        }
        // A member leaving a group (or withdrawing a request, or declining an invitation) deletes their row.
        case 'group_members': {
            const [groupId, memberPubkey] = rowKey.split('|');
            if (!groupId || !memberPubkey) return false;
            const r = db.prepare(`DELETE FROM group_members WHERE group_id=? AND member_pubkey=?`).run(groupId, memberPubkey);
            return r.changes > 0;
        }
        // A deleted enterprise (state-engine.ts deleteProject, db.ts deleteCrowdfundProject): the main server deletes its
        // keepers and keeps its row, pruned, which the copy brings. So does this standby: the row is the main server's
        // (design §4.1), and the trades that name the enterprise still name who it was. Before its rows were copied whole,
        // no row here was an enterprise, and the delete of the row this made never matched one.
        case 'members': {
            const r = db.prepare(`DELETE FROM treasury_operators WHERE treasury_pubkey=?`).run(rowKey);
            return r.changes > 0;
        }
        // A place watch its member removed, or that went with them on a prune or a self-deletion (engine/place-watches.ts).
        // Keyed by the watch's id, which is never used again, so there is no newer row to protect and no lookup below.
        case 'place_watches': {
            const r = db.prepare(`DELETE FROM place_watches WHERE id=?`).run(rowKey);
            return r.changes > 0;
        }
        // A request to join past every window it has, deleted by the main server's tidy-up (engine/knocks.ts). Keyed by
        // its id, which is never used again: no newer row to protect, and no lookup below.
        case 'join_requests': {
            const r = db.prepare(`DELETE FROM join_requests WHERE id=?`).run(rowKey);
            return r.changes > 0;
        }
        // A moderation notice past its member's bounds, or gone with them on a prune or a self-deletion
        // (engine/kept-notices.ts). Keyed by its id, which is never used again: no newer row to protect, and no lookup below.
        case 'moderation_notices': {
            const r = db.prepare(`DELETE FROM moderation_notices WHERE id=?`).run(rowKey);
            return r.changes > 0;
        }
        // A key a member unblocked (`<owner>|<blocked>`), or a whole list gone with a clear, a prune, a self-deletion or a
        // re-key's old key (`<owner>|*`, engine/member-blocks.ts): every row of that owner stamped no later, and the owner's
        // single-unblock tombstones it replaces, as on the main server. A block made again is stamped after either, so
        // the lookup below keeps it, and so does the stamp test here.
        case 'member_blocks': {
            const cut = rowKey.indexOf('|');
            if (cut <= 0) return false;
            const owner = rowKey.slice(0, cut);
            if (rowKey.slice(cut + 1) === '*') {
                db.prepare(`DELETE FROM tombstones WHERE ${PAIR_TOMBSTONES_OF} AND deleted_at <= ?`).run(owner, owner, owner, deletedAt);
                return db.prepare(`DELETE FROM member_blocks WHERE owner_pubkey=? AND updated_at <= ?`).run(owner, deletedAt).changes > 0;
            }
            const r = db.prepare(`DELETE FROM member_blocks WHERE owner_pubkey=? AND blocked_pubkey=?`).run(owner, rowKey.slice(cut + 1));
            return r.changes > 0;
        }
        // A member's recovery copies the main server deleted (engine/recovery-shares.ts deleteAllShares): of this
        // generation or an older one, and stamped no later than the deletion, so a copy it holds now stays. No lookup
        // below: a later copy must not keep the older ones, so each row is judged by itself.
        case 'recovery_shares':
            return deleteTombstonedCopies(rowKey, deletedAt) > 0;
        // A re-key code its main server cancelled (engine/member-wizards.ts cancelRekeyCode): only that hold, never a
        // completed re-key's 'rekeyed' row, and none made after the cancel (the lookup below skips a newer one).
        case 'invalidated_keys': {
            const r = db.prepare(`DELETE FROM invalidated_keys WHERE public_key = ? AND reason = 'rekey_pending' AND rekeyed_to IS NULL AND invalidated_at <= ?`)
                .run(rowKey, deletedAt);
            return r.changes > 0;
        }
        default: {
            // A plain table's row the main server deleted (engine/plain-tables.ts): a role a Decision held aside, a recovery
            // release gone with its member.
            const plain = deletePlainRow(tableName, rowKey);
            if (plain !== null) return plain;
            console.warn(`[Sync] Ignoring tombstone for unknown table: ${tableName}`);
            return false;
        }
    }
}

/**
 * The tables whose tombstone row key holds a member's key, and which of its `|` parts do: the rows a re-key moves to the
 * new key (engine/key-move.ts moveMemberKeyRows). Every other table's tombstone is keyed by an id or a post, which a
 * re-key leaves as it is. `members` is left out: its tombstone is an enterprise's treasury row, the row a re-key needs,
 * so no main server deletes it and then re-keys it.
 */
const MEMBER_KEY_PARTS: Record<string, number[]> = {
    friends: [0, 1],
    event_rsvps: [1],
    conversation_participants: [1],
    group_members: [1],
    // Plain tables keyed by a member (design G4): a phone's row, a chat mute, a keeper's read mark.
    push_tokens: [0],
    chat_mutes: [1],
    thread_read_cursors: [1],
    // A tool's private copy, `<owner>|<tool>` (engine/tool-state.ts).
    member_tool_state: [0],
    // The owner (engine/recovery-shares.ts recoveryTombstoneKey). Its copies stay under the old key when this standby
    // follows (dropMovedRecoveryCopies goes by the main server's), so either order ends the same; this keeps the main
    // server's.
    recovery_shares: [0],
};

function tombstoneNamesKey(ts: { tableName: string; rowKey: string }, key: string): boolean {
    // The table a tombstone names is the main server's word: own keys only ("constructor" names no table here).
    const parts = own(MEMBER_KEY_PARTS, ts.tableName);
    if (!parts) return false;
    const fields = ts.rowKey.split('|');
    return parts.some((i) => fields[i] === key);
}

function lookupLocalUpdatedAt(tableName: string, rowKey: string): string | null {
    switch (tableName) {
        case 'friends': {
            const [owner, friend] = rowKey.split('|');
            if (!owner || !friend) return null;
            const r = db.prepare(`SELECT added_at AS ts FROM friends WHERE owner_pubkey=? AND friend_pubkey=?`).get(owner, friend) as { ts: string } | undefined;
            return r?.ts ?? null;
        }
        case 'projects': {
            const r = db.prepare(`SELECT updated_at AS ts FROM projects WHERE id=?`).get(rowKey) as { ts: string } | undefined;
            return r?.ts ?? null;
        }
        case 'post_photos': {
            const [postId, orderNum] = rowKey.split('|');
            if (!postId || orderNum === undefined) return null;
            const r = db.prepare(`SELECT updated_at AS ts FROM post_photos WHERE post_id=? AND order_num=?`).get(postId, Number(orderNum)) as { ts: string } | undefined;
            return r?.ts ?? null;
        }
        case 'event_rsvps': {
            const [postId, memberPubkey] = rowKey.split('|');
            if (!postId || !memberPubkey) return null;
            const r = db.prepare(`SELECT updated_at AS ts FROM event_rsvps WHERE post_id=? AND member_pubkey=?`).get(postId, memberPubkey) as { ts: string } | undefined;
            return r?.ts ?? null;
        }
        case 'invalidated_keys': {
            const r = db.prepare(`SELECT invalidated_at AS ts FROM invalidated_keys WHERE public_key=?`).get(rowKey) as { ts: string } | undefined;
            return r?.ts ?? null;
        }
        case 'messages': {
            const r = db.prepare(`SELECT updated_at AS ts FROM messages WHERE id=?`).get(rowKey) as { ts: string } | undefined;
            return r?.ts ?? null;
        }
        // Meaningful only because the import above stores the PRIMARY's updated_at: a member who left an
        // event chat and rejoined has a row stamped after their tombstone, and must not be deleted again.
        case 'conversation_participants': {
            const [conversationId, publicKey] = rowKey.split('|');
            if (!conversationId || !publicKey) return null;
            const r = db.prepare(`SELECT updated_at AS ts FROM conversation_participants WHERE conversation_id=? AND public_key=?`).get(conversationId, publicKey) as { ts: string } | undefined;
            return r?.ts ?? null;
        }
        // A member who left and rejoined has a row stamped after their tombstone, and must not be deleted again.
        case 'group_members': {
            const [groupId, memberPubkey] = rowKey.split('|');
            if (!groupId || !memberPubkey) return null;
            const r = db.prepare(`SELECT updated_at AS ts FROM group_members WHERE group_id=? AND member_pubkey=?`).get(groupId, memberPubkey) as { ts: string } | undefined;
            return r?.ts ?? null;
        }
        case 'members': {
            const r = db.prepare(`SELECT updated_at AS ts FROM members WHERE public_key=?`).get(rowKey) as { ts: string } | undefined;
            return r?.ts ?? null;
        }
        // A block made again after an unblock is stamped after the unblock's tombstone, and must not be deleted by it. A
        // whole list's `<owner>|*` judges each row by its stamp itself; the one here, if later, is kept over an older one.
        case 'member_blocks': {
            const cut = rowKey.indexOf('|');
            if (cut <= 0) return null;
            if (rowKey.slice(cut + 1) === '*') {
                const t = db.prepare(`SELECT deleted_at AS ts FROM tombstones WHERE table_name='member_blocks' AND row_key=?`).get(rowKey) as { ts: string } | undefined;
                return t?.ts ?? null;
            }
            const r = db.prepare(`SELECT updated_at AS ts FROM member_blocks WHERE owner_pubkey=? AND blocked_pubkey=?`)
                .get(rowKey.slice(0, cut), rowKey.slice(cut + 1)) as { ts: string } | undefined;
            return r?.ts ?? null;
        }
        // A plain table's row, stamped by the main server (engine/plain-tables.ts): one it made again after the delete is
        // stamped after the tombstone, and stays.
        default:
            return plainRowStamp(tableName, rowKey) ?? null;
    }
}

const GROUP_ROLES = new Set(['convenor', 'member', 'observer']);
const GROUP_MEMBER_STATUSES = new Set(['active', 'pending_approval', 'invited', 'removed']);

/**
 * Who may see a post, as columns: audience_scope, target_group_id, target_pubkey, assigned_to, reach, reach_peers.
 * A payload without them (an older primary) gets the column defaults, which is no worse than before.
 */
function postScope(rp: any): [string, string | null, string | null, string | null, string, string | null] {
    const scope = rp.audienceScope === 'group' || rp.audienceScope === 'direct' ? rp.audienceScope : 'public';
    const reach = rp.reach === 'peers' || rp.reach === 'everywhere' ? rp.reach : 'local';
    const peers = reach === 'peers' && Array.isArray(rp.reachPeers) && rp.reachPeers.length > 0
        ? JSON.stringify(rp.reachPeers) : null;
    return [scope, rp.targetGroupId ?? null, rp.targetPubkey ?? null, rp.assignedTo ?? null, reach, peers];
}

/**
 * An event's clock, zone and online columns (DESIGN-event-times §2): event_start_local, event_end_local, event_tz,
 * event_online, event_link, then a series' event_repeat, event_repeat_until, event_repeat_skips (§8), in that order. Plain
 * assignment on update, like the note: an edit that clears the link or ends the repeat must clear it here too. A main
 * server from before them sends none, and held none. The rule and the dates are written in the one spelling the main
 * server writes them (@beanpool/engine repeatRuleCell, repeatSkipsCell), so the row is the same byte for byte.
 */
function postEventTimes(rp: any): [string | null, string | null, string | null, number | null, string | null, string | null, string | null, string | null] {
    if (rp.type !== 'event') return [null, null, null, null, null, null, null, null];
    return [
        typeof rp.eventStartLocal === 'string' ? rp.eventStartLocal : null,
        typeof rp.eventEndLocal === 'string' ? rp.eventEndLocal : null,
        typeof rp.eventTz === 'string' ? rp.eventTz : null,
        rp.eventOnline === true ? 1 : rp.eventOnline === false ? 0 : null,
        typeof rp.eventLink === 'string' ? rp.eventLink : null,
        repeatRuleCell(rp.eventRepeat),
        isLocalDate(rp.eventRepeatUntil) ? rp.eventRepeatUntil : null,
        repeatSkipsCell(rp.eventRepeatSkips),
    ];
}

/**
 * hidden_by_reports_at, removed_by_moderator_at (G3, engine/auto-moderation.ts), in that order. Plain assignment on
 * update: a restore clears the hide on the replica too. A main server from before G3 sends neither, and never set
 * either, so null is what it holds.
 */
/** The event's "host lets people in" flag as the main server holds it; null from a peer older than it (the update keeps what is here). */
function hostLetsInValue(rp: any): number | null {
    return rp.eventHostLetsIn === true ? 1 : rp.eventHostLetsIn === false ? 0 : null;
}

function postModeration(rp: any): [string | null, string | null] {
    return [instantOrNull(rp.hiddenByReportsAt), instantOrNull(rp.removedByModeratorAt)];
}

/**
 * cash_also_needed, search_keywords (G1b), in that order: the cash note the "Beans only" filter reads, and the main
 * server's search words, synonyms included. A payload without the words (an older main server) sends null, and the row
 * keeps what it has (the INSERT's ''), which the boot backfill fills (state-engine.ts backfillSearchKeywords).
 */
function postSearch(rp: any): [number, string | null] {
    return [rp.cashAlsoNeeded ? 1 : 0, typeof rp.searchKeywords === 'string' ? rp.searchKeywords : null];
}

/**
 * lendable, lend_max_days, lend_terms, replacement_value, in that order: a lendable Offer and its terms (S3), plain
 * assignment as the cash note is, so a lender who takes a thing out of lending, or clears a term, has it cleared here too.
 * A payload from a main server older than lending says nothing, and it held no lendable Offer to say.
 */
function postLending(rp: any): [number, number | null, string | null, string | null] {
    if (rp.lendable !== true) return [0, null, null, null];
    return [
        1,
        Number.isInteger(rp.lendMaxDays) ? rp.lendMaxDays : null,
        typeof rp.lendTerms === 'string' ? rp.lendTerms : null,
        typeof rp.replacementValue === 'string' ? rp.replacementValue : null,
    ];
}

/**
 * shop_id: the shop a listing is in (S1, engine/shops.ts), plain assignment, so a listing taken out of its shop, or one
 * whose shop closed, is out of it here too. A payload from a main server older than shops says nothing, and it held no
 * listing in one.
 */
function postShop(rp: any): [string | null] {
    return [typeof rp.shopId === 'string' && rp.shopId !== '' ? rp.shopId : null];
}

/**
 * featured_at: when the listing was featured in its shop (engine/shops.ts featureOffer), plain assignment, so one taken off
 * the shelf is off it here too. A payload from a main server older than Featured says nothing, and it featured nothing.
 */
function postFeatured(rp: any): [string | null] {
    return [typeof rp.featuredAt === 'string' && rp.featuredAt !== '' ? rp.featuredAt : null];
}

/**
 * pinned_until and pinned_at: a pin (engine/pins.ts), plain assignment, so one taken off, or ended, is off here too. A
 * payload from a main server older than pins says nothing, and it pinned nothing.
 */
function postPinned(rp: any): [string | null, string | null] {
    return [
        typeof rp.pinnedUntil === 'string' && rp.pinnedUntil !== '' ? rp.pinnedUntil : null,
        typeof rp.pinnedAt === 'string' && rp.pinnedAt !== '' ? rp.pinnedAt : null,
    ];
}

/**
 * created_via: what made the post when its author's own app did not ('assistant:<grant id>', agent/owner-posts.ts), as the
 * main server holds it, so a standby's moderators read what the main server's do. Set once at create and never changed:
 * a payload from a main server older than it says nothing, and the row keeps what it has.
 */
function postCreatedVia(rp: any): [string | null] {
    return [typeof rp.createdVia === 'string' && rp.createdVia !== '' ? rp.createdVia.slice(0, 80) : null];
}

/**
 * tags: the listing's tags (DESIGN-owner-seeding-tags-fable.md §4.5, slice T2), plain assignment, so tags taken off on the
 * main server are off here too. Kept as the main server holds them (@beanpool/core copiedPostTags): well-formed ids, at
 * most five, one this server's library does not know included (the main server may run a newer one). A payload from a
 * main server older than tags says nothing, and it tagged nothing.
 */
function postTags(rp: any): [string] {
    return [storedPostTags(copiedPostTags(rp.tags))];
}

/**
 * free_tags: the tags its author typed (DESIGN-tags-free-entry-fable.md §2, slice F1), plain assignment, so tags taken off
 * on the main server are off here too, held to the rule (@beanpool/core copiedFreeTags). A payload from a main server
 * older than them says nothing, and it held none.
 */
function postFreeTags(rp: any): [string] {
    return [storedFreeTags(copiedFreeTags(rp.freeTags))];
}

/** A member's copy from their own community (engine/event-copy.ts), plain assignment: none said is none. */
/**
 * A knowledge post's seven columns (posts.knowledge_*, DESIGN-local-knowledge-fable.md §4.1), as the main server holds them:
 * plain assignment, so a mark cleared there is cleared here. Any other post, or a main server older than them, carries none,
 * and the row's are empty (`knowledge_helped` 0).
 */
function postKnowledge(rp: any): [string | null, string | null, string | null, string | null, string | null, string | null, number] {
    const k = rp.type === 'knowledge' && rp.knowledgeColumns && typeof rp.knowledgeColumns === 'object' ? rp.knowledgeColumns : {};
    const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);
    const helped = Number.isInteger(k.helped) && k.helped >= 0 ? k.helped as number : 0;
    return [text(k.sources), text(k.place), text(k.lang), text(k.checkedAt), text(k.outdatedAt), text(k.outdatedNote), helped];
}

/**
 * units_left, lot_price_c, lot_units: an Offer priced for each one (DESIGN-per-item-price-fable.md §3; engine/per-item.ts), plain
 * assignment, so a count or a price for all cleared on the main server is cleared here. A value the table's CHECKs refuse is
 * none, never the copy's failure. A main server older than them, or any other post, says nothing: none.
 */
function postItems(rp: any): [number | null, number | null, number | null] {
    const count = (v: unknown, least: number): number | null => (Number.isInteger(v) && (v as number) >= least && (v as number) <= 9999 ? v as number : null);
    const lot = rp.lot && typeof rp.lot === 'object' ? rp.lot : {};
    const price = isHundredths(lot.price_c) && lot.price_c > 0 ? lot.price_c as number : null;
    const units = count(lot.units, 2);
    return [count(rp.unitsLeft, 0), price !== null && units !== null ? price : null, price !== null && units !== null ? units : null];
}

/**
 * photo_focus: each photo's focus (@beanpool/core photo-focus.ts), plain assignment, so a focus cleared on the main server is
 * cleared here, held to the rule (photoFocusList). A main server older than focus points says nothing: none, every card's crop.
 */
function postPhotoFocus(rp: any): [string | null] {
    return [storedPhotoFocus(photoFocusList(rp.photoFocus, 5))];
}

function postShownFrom(rp: any): [string | null, string | null, string | null, 1 | null] {
    return [
        typeof rp.shownFromHost === 'string' ? rp.shownFromHost : null,
        typeof rp.shownFromPostId === 'string' ? rp.shownFromPostId : null,
        typeof rp.shownPrice === 'string' ? rp.shownPrice : null,
        rp.shownTakesQuestions === 1 ? 1 : null,
    ];
}

// members.area_lat / area_lng / area_updated_at (G4) come from importedArea (engine/member-area.ts): plain assignment,
// so a member who clears their area on the main server has none here either.

/** members.moderation_muted_until (G3): plain assignment, so a lift on the main server lifts it here too. */
function mutedUntil(rm: any): string | null {
    return instantOrNull(rm.moderationMutedUntil);
}

/**
 * members.deleted_by_owner_at: when the key's owner deleted the account, which nothing brings back. The main server sets
 * it once and never clears it, so an update keeps the one this copy has when a main server from before it sends none.
 */
function deletedByOwnerAt(rm: any): string | null {
    return instantOrNull(rm.deletedByOwnerAt);
}

/**
 * members.board_standing_changed_at: when what decides whether the board shows the member's listings last changed, which
 * the Market delta reads (engine posts.ts). The main server's, as it wrote it. It never clears one, so an update keeps
 * this copy's when a main server from before the column sends none; then a `status` it sends that changes the member's
 * standing stamps it here (members_touch_board_standing).
 */
function boardStandingChangedAt(rm: any): string | null {
    return instantOrNull(rm.boardStandingChangedAt);
}

/**
 * members.is_visitor, as the main server has it: 1 or 0, so a visitor who joins there is a member here too. Null from a
 * main server that predates the column, which sends no `isVisitor`: an update then keeps this row's own, and a new row
 * is a member's (the column's default), as every row was there. Once that server upgrades it marks its visitors
 * (db.ts markExistingVisitors) and stamps each row, so its next copy carries the mark.
 */
function importedVisitor(rm: any): 0 | 1 | null {
    return typeof rm.isVisitor === 'boolean' ? (rm.isVisitor ? 1 : 0) : null;
}

function instantOrNull(v: unknown): string | null {
    return typeof v === 'string' && v ? v : null;
}

const ENFORCE_LEDGER_AUTH = process.env.ENFORCE_LEDGER_AUTH === 'true';
/**
 * How far a copy may move this standby's ledger total: not at all. Every balance is whole hundredths (@beanpool/core
 * hundredths.ts) and SQLite sums INTEGER exactly, so a main server that conserves moves the total by exactly 0.
 */
export const LEDGER_CONSERVATION_TOLERANCE = 0;

/**
 * The largest balance a copy may carry, in whole hundredths: 2^53 / 250,000, so the conservation guard's SUM over every
 * account the row cap lets in (250,000 by default) stays a safe integer. No real ledger comes near it: every Bean an
 * account holds is credit some other account spent, and credit lines are a few thousand Beans. A copy carrying a balance
 * beyond it, or one that is not whole hundredths (a float, text, JSON's 1e400), is refused before anything is written.
 */
const MAX_LEDGER_BALANCE = Math.floor(Number.MAX_SAFE_INTEGER / 250_000);

/** What this server's ledger holds between all its accounts, whole hundredths, as SQLite sums INTEGER: exactly. */
function ledgerTotal(): number {
    return (db.prepare('SELECT COALESCE(SUM(balance_c), 0) AS s FROM accounts').get() as { s: number }).s;
}

function isRegularMemberAccount(pk: string): boolean {
    return pk !== 'COMMONS_POOL' && pk !== 'SYSTEM' && pk !== 'genesis'
        && !pk.startsWith('escrow_') && !pk.startsWith('project_');
}

/** Exported for the hundredths suite (test-hundredths-conservation.ts T4): a standby's re-check of a member's signed send. */
export function verifyTransactionAuthorship(tx: Transaction): boolean {
    if (!isRegularMemberAccount(tx.from) || !isRegularMemberAccount(tx.to)) return true;
    if (!tx.authSigner || !tx.authSignature || !tx.authPayload) return false;
    try {
        const spki = Buffer.concat([
            Buffer.from('302a300506032b6570032100', 'hex'),
            Buffer.from(tx.authSigner, 'hex'),
        ]);
        const key = crypto.createPublicKey({ key: spki, format: 'der', type: 'spki' });
        // The stored payload is the text signed, in either request format (@beanpool/core request-signing.ts): a
        // format-2 text (`beanpool-request/2\n<host>\n…`) was signed as 0xFF then the text, and its body starts after
        // line 6; an old one was signed as plain text, its body after line 4. Which community it named was checked by
        // the main server that accepted it; this re-checks who signed it and what it moved.
        const sigOk = crypto.verify(
            undefined, Buffer.from(bytesOfSignedText(tx.authPayload)), key, Buffer.from(tx.authSignature, 'base64'),
        );
        if (!sigOk) return false;
        if (tx.authSigner !== tx.from) return false;
        const body = bodyOfSignedText(tx.authPayload);
        const signed = JSON.parse(body || '{}');
        if (String(signed.to) !== String(tx.to)) return false;
        // The integer the member signed, exactly (DESIGN-atomic-beans-fable.md §1): a body with `amount` (an older app's) has
        // no amount_c and fails, as does a float or a numeric string.
        if (!isHundredths(signed.amount_c) || signed.amount_c !== tx.amount_c) return false;
        // The note stored is the one signed, or none: a note the main server kept from someone who had blocked its sender
        // is stored blank (engine/withheld-notes.ts). Who signed it and the Beans it moved are checked above either way.
        // Both sides as stored: the main server keeps a note with each lone UTF-16 surrogate replaced by U+FFFD
        // (state-engine.ts transfer), and so does this database whatever the copy carries (#1515). Only the words signed
        // pass; U+FFFD matches nothing but a lone surrogate the sender signed.
        const stored = replaceLoneSurrogates(String(tx.memo ?? ''));
        if (stored !== '' && replaceLoneSurrogates(String(signed.memo ?? '')) !== stored) return false;
        return true;
    } catch {
        return false;
    }
}

/**
 * What the puller decided about a copy before it asked for it (services/backup-puller.ts pullOnce), from this standby's
 * own records and never from anything a copy carries or changes.
 */
export interface ImportOptions {
    /**
     * A seed, which the conservation guard lets in whatever it sums to. Only three: this standby's first copy (it holds
     * none: no `replica_format` record, replicaFormatOfCopy, and no cursor), the format re-seed (REPLICA_FORMAT, this
     * standby's own constant) and an operator's force-resync. Every other copy is held to the ledger here, a delta onto a
     * copy made before the format record included. A page of a whole copy built in a staging database is imported as one
     * (services/stager.ts): the guard runs once, over the finished copy, against this standby's live ledger.
     */
    seed?: boolean;
    /**
     * The copy is a whole one (the puller asked for the snapshot, not a delta), so the sets it carries whole are the main
     * server's entire sets: the keepers' pledges it doesn't name are deleted here (mergeEnterprisePledges), and so is a row
     * of a plain table it doesn't name (engine/plain-tables.ts).
     */
    whole?: boolean;
    /**
     * One page of a whole copy served in pages, imported on its own into an empty staging database (services/stager.ts,
     * design scratch/global-node/DESIGN-paged-copies-fable.md §4.2): what the copy's opening page said of it. Each
     * category the copy carries reads as that page's rows of it, or none (withCarriedCategories), and nothing is deleted
     * for not being named on this page: not a keepers' pledge or a plain table's row (`whole` is ignored), and not an
     * account (the staging holds only the pages before this one). The record of the main server's ledger is written once
     * the last page is in (services/stager.ts).
     */
    part?: CopyPart;
}

/**
 * The touch triggers (db/schema.sql) of the tables whose rows this import writes with the main server's own stamps. Each
 * stamps `updated_at` with this server's clock on an UPDATE that leaves it as it was, so a copy that sends a row again
 * with its stamp unchanged (a whole copy, the deals' upsert) would restamp it here: after a take-over, phones' deltas and
 * every later tombstone are judged against that stamp (design §4.1: no trigger writes a replicated table during an
 * import). Set aside inside the import's transaction and put back exactly as the database held them, as the keyword
 * backfill does (state-engine.ts backfillSearchKeywords); a copy that throws rolls the drop back with the rest.
 */
const IMPORT_KEEPS_STAMPS = [
    'posts_touch_updated_at', 'post_photos_touch_updated_at', 'marketplace_transactions_touch_updated_at', 'projects_touch_updated_at',
    // Each plain table's two (db.ts stampPlainTables): its rows are written with the main server's stamps.
    ...PLAIN_TABLES.flatMap((t) => Object.values(plainTableTriggers(t))),
] as const;

/**
 * The members' triggers, set aside too when the copy carries the members' whole rows (`standing`): the import then writes
 * `updated_at` and `board_standing_changed_at` as the main server holds them, and neither trigger may stamp either with
 * this server's clock (a pause copied onto a row whose standing stamp is already the main server's, a re-key followed
 * here). A main server older than `standing` sends neither, and the board standing trigger still stamps a change of
 * `status` it sends, as it did.
 */
const MEMBERS_KEEP_STAMPS = ['members_touch_updated_at', 'members_touch_board_standing'] as const;

/** Drops the named touch triggers; the function it returns creates again the ones this database had. In a transaction. */
function setTouchTriggersAside(names: readonly string[]): () => void {
    const held: { name: string; sql: string }[] = [];
    const exists = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?`);
    for (const name of names) {
        const sql = (exists.get(name) as { sql: string } | undefined)?.sql;
        if (!sql) continue;
        held.push({ name, sql });
        db.exec(`DROP TRIGGER ${name}`);
    }
    // Only inside the transaction that set them aside, and only one still gone: a rollback puts a trigger back by itself
    // (its drop was part of the transaction), and one put back after that would run on its own, outside any copy.
    return () => {
        if (held.length > 0 && !(db as any).inTransaction) {
            throw new Error('[Sync] The transaction that set these triggers aside is gone: they are back as the database held them');
        }
        for (const t of held) if (!exists.get(t.name)) db.exec(t.sql);
    };
}

/** A value SQLite stores as the main server held it: text, a finite number, or null. Anything else is left out. */
function isColumnValue(v: unknown): v is string | number | null {
    return v === null || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
    return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * A member's row as the main server holds it (`standing`, design G2a, §4.1): every key of it that is a column of this
 * table, checked against this database's own `PRAGMA table_info` (a name the copy carries is never put in SQL unchecked),
 * with the main server's `updated_at`. No value here outlives the copy's: the main server is this standby's only writer
 * and the puller refuses an older copy, so a row that differs in any column is written, whatever its stamp (a withdrawn
 * grant, a lifted freeze, an unset pin). A column this table has and the copy doesn't name (a standby newer than its main
 * server) keeps its own value, or its default on a new row.
 *
 * Never a value this table's own rules refuse (its CHECKs and NOT NULLs, db/table-rules.ts RowRules): a main server whose
 * column came from an ALTER with no CHECK can hold one (a goal below 0 on a community older than the enterprise
 * unification), and one such value would fail this copy and every copy after it. It is left out of the write (the row
 * keeps what it holds here, or a new row the column's default) and named in `leftOut`, which the whole-copy check reports
 * (services/backup-puller.ts checkWholeCopy). Returns 'new', 'updated', null (already the main server's), or 'refused'
 * when the row breaks a rule whatever is left out (a new row with no callsign): not written, and counted by the caller.
 */
function writeMemberStanding(
    memberColumns: ReadonlySet<string>, rules: RowRules, cache: Map<string, Database.Statement>, publicKey: string,
    standing: Record<string, unknown>, updatedAt: unknown, leftOut: ValueLeftOut[],
): 'new' | 'updated' | 'refused' | null {
    const offered = Object.keys(standing).filter((c) => memberColumns.has(c) && isColumnValue(standing[c])).sort();
    const stamp = typeof updatedAt === 'string' && updatedAt ? updatedAt : null;
    const existing = db.prepare('SELECT * FROM members WHERE public_key = ?').get(publicKey) as Record<string, unknown> | undefined;
    if (existing && existing.updated_at === stamp && offered.every((c) => existing[c] === standing[c])) return null;
    const admitted = rules.admit(offered, standing, existing);
    if (!admitted) return 'refused';
    for (const column of admitted.leftOut) leftOut.push({ publicKey, column });
    const columns = admitted.columns;
    // A row that differs only in a value left out is written once, not again with every copy.
    if (existing && existing.updated_at === stamp && columns.every((c) => existing[c] === standing[c])) return null;
    const values = columns.map((c) => standing[c] as string | number | null);
    const q = (c: string) => `"${c}"`;
    if (!existing) {
        const sql = `INSERT INTO members (public_key, ${columns.map(q).join(', ')}${columns.length ? ', ' : ''}updated_at) VALUES (?, ${columns.map(() => '?, ').join('')}?)`;
        let insert = cache.get(sql);
        if (!insert) cache.set(sql, insert = db.prepare(sql));
        insert.run(publicKey, ...values, stamp);
        return 'new';
    }
    const sql = `UPDATE members SET ${columns.map((c) => `${q(c)} = ?, `).join('')}updated_at = ? WHERE public_key = ?`;
    let update = cache.get(sql);
    if (!update) cache.set(sql, update = db.prepare(sql));
    update.run(...values, stamp, publicKey);
    return 'updated';
}

/**
 * The members columns a copy never writes as they come: the avatar's reference and size, made here from its photo; and
 * `avatar_url`, which the copy carries the photo in but which, here, is only the old inline column of a standby whose boot
 * had not finished moving photos out of the rows (a file the 1.4.0 gate refuses). Written there, it would be moved
 * over the photo importMemberPhoto just wrote (or back after a removal) by the next boot.
 */
const MEMBER_PHOTO_COLUMNS: ReadonlySet<string> = new Set(['avatar_ref', 'avatar_bytes', 'avatar_url']);

/**
 * A member's avatar as the main server holds it: `avatar_url` in its row (`standing`, or the named `avatarUrl` from a main
 * server older than that), where a main server of any version puts it (@beanpool/engine sync.ts withPhoto). Written by its
 * one writer (@beanpool/engine members.ts setMemberPhoto), so member_photos and the row's avatar_ref and avatar_bytes say
 * the same as the main server's, worked out here by the same rule; and the row keeps the main server's stamp, which the
 * touch trigger would otherwise move (it is set aside for a copy of whole rows, not for an older main server's). A value
 * that is not text or null is left out, and the member keeps what they have here. Returns whether the avatar changed.
 */
function importMemberPhoto(publicKey: string, stored: unknown): boolean {
    if (stored !== null && typeof stored !== 'string') return false;
    const row = db.prepare('SELECT updated_at FROM members WHERE public_key = ?').get(publicKey) as { updated_at: string | null } | undefined;
    if (!row) return false;
    if (!setMemberPhoto(db, publicKey, stored)) return false;
    // Only when the photo's write moved it (an update that changes nothing makes the touch trigger stamp afresh).
    db.prepare('UPDATE members SET updated_at = ? WHERE public_key = ? AND updated_at IS NOT ?').run(row.updated_at, publicKey, row.updated_at);
    return true;
}

/**
 * A group's own picture as the main server holds it: `avatarUrl` in its row, where a main server of any version puts it
 * (@beanpool/engine sync.ts groupsWithPictures, or the old `avatar_url` column itself). Written by its one writer
 * (@beanpool/engine groups.ts setGroupPicture), so group_pictures and the row's avatar_ref and avatar_bytes say the same as
 * the main server's, worked out here by the same rule; and the row keeps the main server's stamp, which the touch trigger
 * would otherwise move. Called only for a row the copy just wrote. A value that is not text or null is left out, and the
 * group keeps what it has here.
 */
function importGroupPicture(groupId: string, stored: unknown): void {
    if (stored !== null && typeof stored !== 'string') return;
    const row = db.prepare('SELECT updated_at FROM groups WHERE id = ?').get(groupId) as { updated_at: string | null } | undefined;
    if (!row) return;
    if (!setGroupPicture(db, groupId, stored)) return;
    // Only when the picture's write moved it (an update that changes nothing makes the touch trigger stamp afresh).
    db.prepare('UPDATE groups SET updated_at = ? WHERE id = ? AND updated_at IS NOT ?').run(row.updated_at, groupId, row.updated_at);
}

/**
 * A member's preferences as the main server holds them (design G2b): the copy names every one the member has, so this
 * member's rows here are replaced by them when they differ. A malformed entry is left out. Only for a member this database
 * has (the members import above wrote each one the copy names).
 */
function replaceMemberPreferences(publicKey: string, preferences: Record<string, unknown>): boolean {
    const incoming = new Map<string, string>();
    for (const [key, value] of Object.entries(preferences)) {
        if (key.length > 0 && key.length <= 200 && typeof value === 'string' && value.length <= 10_000) incoming.set(key, value);
    }
    const here = db.prepare('SELECT pref_key, pref_value FROM member_preferences WHERE public_key = ?').all(publicKey) as { pref_key: string; pref_value: string }[];
    if (here.length === incoming.size && here.every((r) => incoming.get(r.pref_key) === r.pref_value)) return false;
    db.prepare('DELETE FROM member_preferences WHERE public_key = ?').run(publicKey);
    const insert = db.prepare('INSERT INTO member_preferences (public_key, pref_key, pref_value) VALUES (?, ?, ?)');
    for (const [key, value] of incoming) insert.run(publicKey, key, value);
    return true;
}

/**
 * A poll's answers as the main server holds them (`pollAnswers` in its row, @beanpool/engine sync.ts postsWithAnswers): the
 * copy names all of them, none included, so they replace what is here. A copy that doesn't carry the field (a main server
 * from before them, or a poll with no Other) leaves them. A malformed entry is left out. True when words went from here: a line
 * held that the copy doesn't bring back as it was, whatever else it brings.
 */
function replacePollAnswers(postId: string, answers: unknown): boolean {
    if (!Array.isArray(answers)) return false;
    const held = db.prepare('SELECT id, words FROM poll_answers WHERE post_id = ? AND words IS NOT NULL').all(postId) as { id: string; words: string }[];
    db.prepare('DELETE FROM poll_answers WHERE post_id = ?').run(postId);
    const insert = db.prepare('INSERT OR IGNORE INTO poll_answers (post_id, id, option_id, words, words_removed) VALUES (?, ?, ?, ?, ?)');
    for (const a of answers as Array<{ id?: unknown; optionId?: unknown; words?: unknown; wordsRemoved?: unknown }>) {
        if (typeof a?.id !== 'string' || !a.id || typeof a.optionId !== 'string' || !a.optionId) continue;
        insert.run(postId, a.id, a.optionId, typeof a.words === 'string' ? a.words : null, a.wordsRemoved === 1 ? 1 : 0);
    }
    const stillHere = db.prepare('SELECT 1 FROM poll_answers WHERE post_id = ? AND id = ? AND words = ?');
    return held.some((line) => !stillHere.get(postId, line.id, line.words));
}

/**
 * Who keeps each enterprise, as the main server holds it (design G2c): the copy carries the whole set, so it is applied as a
 * diff, a row it no longer has (a keeper unbound, an enterprise deleted) deleted here. After the re-key follow, which has
 * moved this standby's rows to the new keys the main server's rows name. A malformed row is left out and counted.
 */
function replaceTreasuryOperators(rows: unknown[]): { changes: number; skipped: number } {
    const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128;
    const orNull = <T>(v: unknown, ok: (x: unknown) => x is T): T | null => (ok(v) ? v : null);
    const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const here = new Map((db.prepare('SELECT * FROM treasury_operators').all() as Record<string, unknown>[])
        .map((r) => [`${r.treasury_pubkey}|${r.member_pubkey}`, r]));
    const upsert = db.prepare(`INSERT INTO treasury_operators (treasury_pubkey, member_pubkey, role, granted_at, granted_by, backing_c, auto_promoted_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?)
                               ON CONFLICT(treasury_pubkey, member_pubkey) DO UPDATE SET
                                   role = excluded.role, granted_at = excluded.granted_at, granted_by = excluded.granted_by,
                                   backing_c = excluded.backing_c, auto_promoted_at = excluded.auto_promoted_at`);
    const named = new Set<string>();
    let changes = 0, skipped = 0;
    for (const raw of rows) {
        const r = raw as Record<string, unknown> | null;
        if (!r || !text(r.treasuryPubkey) || !text(r.memberPubkey) || !text(r.role)) { skipped++; continue; }
        const key = `${r.treasuryPubkey}|${r.memberPubkey}`;
        named.add(key);
        const row = [r.role, orNull(r.grantedAt, text), orNull(r.grantedBy, text), orNull(r.backing_c, isNumber), orNull(r.autoPromotedAt, text)] as const;
        const mine = here.get(key);
        if (mine && mine.role === row[0] && mine.granted_at === row[1] && mine.granted_by === row[2] && mine.backing_c === row[3] && mine.auto_promoted_at === row[4]) continue;
        upsert.run(r.treasuryPubkey, r.memberPubkey, ...row);
        changes++;
    }
    const drop = db.prepare('DELETE FROM treasury_operators WHERE treasury_pubkey = ? AND member_pubkey = ?');
    for (const [key, r] of here) {
        if (named.has(key)) continue;
        drop.run(r.treasury_pubkey, r.member_pubkey);
        changes++;
    }
    return { changes, skipped };
}

/**
 * Keepers' pledges as the main server holds them (design G2c), each row by its id, every column. The main server deletes
 * none (a pledge is made and then released), so a delta only upserts. A whole copy (`whole`) carries every pledge the main
 * server holds, and one it doesn't name is deleted here: a pledge this standby wrote itself (a release on its own route
 * before its writers refused on a standby, state-engine.ts assertPledgeWritable, pledged the rest again under a new id no
 * copy ever names) would otherwise stay active through every copy and a take-over, and make the enterprise's credit floor
 * deeper than the main server's. A malformed row is left out and counted, and names no row to keep.
 */
function mergeEnterprisePledges(rows: unknown[], whole: boolean): { changes: number; skipped: number } {
    const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128;
    const upsert = db.prepare(`INSERT INTO enterprise_pledges (id, keeper, enterprise, amount_c, pledged_at, released_at)
                               VALUES (?, ?, ?, ?, ?, ?)
                               ON CONFLICT(id) DO UPDATE SET
                                   keeper = excluded.keeper, enterprise = excluded.enterprise, amount_c = excluded.amount_c,
                                   pledged_at = excluded.pledged_at, released_at = excluded.released_at
                               WHERE enterprise_pledges.keeper IS NOT excluded.keeper OR enterprise_pledges.enterprise IS NOT excluded.enterprise
                                  OR enterprise_pledges.amount_c IS NOT excluded.amount_c OR enterprise_pledges.pledged_at IS NOT excluded.pledged_at
                                  OR enterprise_pledges.released_at IS NOT excluded.released_at`);
    let changes = 0, skipped = 0;
    const named = new Set<string>();
    for (const raw of rows) {
        const r = raw as Record<string, unknown> | null;
        if (!r || !text(r.id) || !text(r.keeper) || !text(r.enterprise) || !isHundredths(r.amount_c) || !(r.amount_c > 0)
            || (r.pledgedAt !== null && !text(r.pledgedAt)) || (r.releasedAt !== null && !text(r.releasedAt))) {
            skipped++;
            continue;
        }
        named.add(r.id);
        changes += upsert.run(r.id, r.keeper, r.enterprise, r.amount_c, r.pledgedAt, r.releasedAt).changes;
    }
    if (whole) {
        const drop = db.prepare('DELETE FROM enterprise_pledges WHERE id = ?');
        for (const { id } of db.prepare('SELECT id FROM enterprise_pledges').all() as { id: string }[]) {
            if (!named.has(id)) changes += drop.run(id).changes;
        }
    }
    return { changes, skipped };
}

/**
 * A copy whose signer is not the main server this standby is pinned to (services/standby-main.ts), or a standby with no
 * pin at all: nothing is imported. The puller reports it as `signer-not-pinned` (services/standby-copy-record.ts whyOf).
 */
export class SignerNotPinnedError extends Error {
    readonly signer: string;
    readonly pin: string | null;
    constructor(signer: string, pin: string | null) {
        super(pin
            ? `Sync payload signer ${signer.slice(-8)} is not this standby's main server (pinned ${pin.slice(-8)}): nothing imported`
            : `Sync payload signer ${signer.slice(-8)} refused: this standby is not paired with a main server (beanpool pair)`);
        this.name = 'SignerNotPinnedError';
        this.signer = signer;
        this.pin = pin;
    }
}

let lastNotPinnedLogAt = 0;

/**
 * A payload's signature, over its JSON without `signature` and `publicKey`, and its signer, which must be the main
 * server this standby is pinned to (data/standby-main.json, set only from its shell: services/standby-main.ts). Returns
 * the signer's PeerId; throws otherwise (a SignerNotPinnedError for a good signature by another key, or none pinned).
 * Each page of a copy served in pages is checked on its own, as a payload is (importRemoteState;
 * services/backup-puller.ts before it writes a page for the stager).
 */
export async function verifySyncPayload(cb: Pick<SyncCallbacks, 'publicKeyFromProtobuf'>, remote: SyncPayload): Promise<string> {
    if (!remote.signature || !remote.publicKey) {
        throw new Error(`[Sync] Cryptographic validation failed: Missing SyncPayload signature or publicKey`);
    }

    let signerPeerId = 'unknown';
    try {
        const { signature, publicKey, ...basePayload } = remote;
        const serialized = JSON.stringify(basePayload);
        
        const pubKeyBuffer = Buffer.from(publicKey, 'hex');
        const pubKey = cb.publicKeyFromProtobuf(pubKeyBuffer);
        
        const isValid = await pubKey.verify(
            new TextEncoder().encode(serialized),
            Buffer.from(signature, 'hex')
        );

        if (!isValid) {
            throw new Error('Invalid cryptographic signature.');
        }

        const { peerIdFromPublicKey } = await import('@libp2p/peer-id');
        signerPeerId = peerIdFromPublicKey(pubKey as any).toString();
    } catch (e: any) {
        console.error(`[Sync] ❌ SyncPayload signature validation failed:`, e.message || e);
        throw new Error(`Cryptographic sync payload verification failed: ${e.message}`);
    }
    const { standbyMainPeerId } = await import('../services/standby-main.js');
    const pin = standbyMainPeerId();
    if (pin !== signerPeerId) {
        const refused = new SignerNotPinnedError(signerPeerId, pin);
        // Once an hour: a standby pointed at the wrong server is refused at every pull.
        if (Date.now() - lastNotPinnedLogAt > 60 * 60_000) {
            lastNotPinnedLogAt = Date.now();
            console.error(`[Sync] ❌ ${refused.message}`);
        }
        throw refused;
    }
    console.log(`[Sync] ✓ Cryptographically validated sync payload from this standby's main server: ${signerPeerId.slice(-8)} (nodeId: ${remote.nodeId})`);
    return signerPeerId;
}

/**
 * Import a copy of the main server: a whole payload (the old routes), a page of a copy served in pages, or every page of
 * one copy (a delta, or a whole copy of one page), in order. Each page's signature and signer are checked before anything
 * else (verifySyncPayload), and the pages of one copy are then imported as the one payload they make (mergeCopyPages):
 * in one transaction, in the importer's own order. A page imported on its own is one of a whole copy built in a staging
 * database (ImportOptions.part).
 */
export async function importRemoteState(cb: SyncCallbacks, received: SyncPayload | readonly SyncPayload[], opts: ImportOptions = {}): Promise<ImportResult> {
    const seed = opts.seed === true;
    const role = getNodeRole();
    if (role !== 'backup') {
        throw new Error(`[Sync] This node runs as '${role}', which imports no remote state (one-directional backup topology). Inbound state rejected.`);
    }
    const pages: readonly CopyPage[] = Array.isArray(received) ? received : [received as SyncPayload];
    if (pages.length === 0) throw new Error('[Sync] No copy to import');

    // #134: Hoist signerPeerId so it's available for the audit log write after the import.
    let signerPeerId = 'unknown';
    for (const page of pages) signerPeerId = await verifySyncPayload(cb, page);

    // A copy served in pages: every page of it, as one payload; or, for a whole copy built in a staging database, one page
    // with what the copy's opening page said of it. A whole payload of the old routes is read as it came.
    const part = opts.part ?? null;
    if (part && pages.length !== 1) throw new Error('[Sync] A page of a copy built in a staging database is imported on its own');
    let remote: CopyPage = part ? withCarriedCategories(pages[0], part) : isCopyPage(pages[0]) ? mergeCopyPages(pages) : pages[0];
    if (!part && !isCopyPage(pages[0]) && pages.length > 1) throw new Error('[Sync] Only the pages of one copy are imported together');
    const copied = part !== null || isCopyPage(pages[0]);
    const whole = opts.whole === true && !part;

    // The row cap, which keeps one import from holding the event loop (design scratch/global-node/DESIGN-replica-flood-
    // bounds-opus.md §5, D), for a whole payload of the old routes only. A table of the ledger set over it refuses the copy,
    // before anything is written. Any other is left out of this copy, and this standby keeps its rows of it. A copy served in
    // pages has none: each page is bounded by the main server's page bounds, a delta by the pages the puller takes (at
    // most BACKUP_DELTA_PAGES), and a whole copy of any size is imported a page at a time into a staging database (design
    // scratch/global-node/DESIGN-paged-copies-fable.md §4), so nothing refuses a copy for its size. Each category is looked
    // at on a copy of the payload, never on the caller's (its whole-copy check compares the main server's full counts, the
    // tables left out named apart).
    const MAX_IMPORT_ROWS = Number(process.env.MAX_IMPORT_ROWS_PER_CATEGORY) || 250_000;
    const oversized: string[] = [];
    const oversizedDetail: string[] = [];
    const leftOut = new Set<string>();
    const shed = (table: string, rows: number) => {
        if (LEDGER_SET.has(table)) {
            oversized.push(table);
            oversizedDetail.push(`${table}: ${rows} > ${MAX_IMPORT_ROWS}`);
        } else {
            leftOut.add(table);
        }
    };
    if (!copied) {
        const trimmed: Record<string, unknown> = { ...remote };
        for (const [cat, table] of Object.entries(IMPORT_CATEGORIES)) {
            const arr = trimmed[cat];
            if (!Array.isArray(arr) || arr.length <= MAX_IMPORT_ROWS) continue;
            shed(table, arr.length);
            delete trimmed[cat];
        }
        const plainIn = isPlainObject(remote.plainTables) ? remote.plainTables : null;
        if (plainIn) {
            const plainKept: Record<string, unknown> = { ...plainIn };
            for (const [table, arr] of Object.entries(plainIn)) {
                if (!Array.isArray(arr) || arr.length <= MAX_IMPORT_ROWS) continue;
                // Only a name the manifest knows is reported; the rest are left out all the same, and so is their count.
                if (PLAIN_TABLES.some((p) => p.table === table)) shed(table, arr.length);
                delete plainKept[table];
            }
            trimmed.plainTables = plainKept;
        }
        if (oversized.length > 0) {
            throw new OversizedCopyError(oversized.sort(), oversizedDetail.join(', '));
        }
        remote = trimmed as unknown as SyncPayload;
    }
    const tablesLeftOut = [...leftOut].sort();
    if (leftOut.size > 0) {
        console.warn(`[Sync] This copy has more rows than one import takes (> ${MAX_IMPORT_ROWS}) in ${tablesLeftOut.join(', ')}: `
            + `left out, this standby keeping its own rows of ${tablesLeftOut.length === 1 ? 'it' : 'them'}; the rest lands`);
    }
    // A balance no ledger holds (MAX_LEDGER_BALANCE), before anything is written, the photo store included. An entry with
    // no number for a balance isn't one: the import leaves that account as it is, and the whole-copy check counts it.
    // A conservation violation, as the guard's refusals are, so the puller logs it at SECURITY, not as a pull to retry.
    for (const acc of Array.isArray(remote.accounts) ? remote.accounts : []) {
        const b = acc?.balance_c as unknown;
        // A number that is not whole hundredths (a float: a copy from before them) is refused here too, never rounded.
        if (typeof b === 'number' && (!isHundredths(b) || !(Math.abs(b) <= MAX_LEDGER_BALANCE))) {
            throw new Error(`[Sync] Conservation violation: import payload account ${String(acc?.publicKey).slice(0, 16)} has a balance of ${b}, beyond what any ledger holds (|balance| ≤ ${MAX_LEDGER_BALANCE}); rejecting payload`);
        }
    }

    let newMembers = 0, newPosts = 0;
    let updatedMembers = 0, updatedPosts = 0, wipedPosts = 0;
    let newTransactions = 0, accountChanges = 0, marketplaceTxns = 0, newMessages = 0;
    // Chat lines this copy turned into tombstones (an author's delete, a removal, a deleted account's lines).
    let blankedLines = 0;
    let tombstonesApplied = 0, conflictsSkipped = 0, recoverySharesImported = 0;
    let groupChanges = 0;
    // The plain tables' rows written or deleted (design G3), and each value or row of theirs left out.
    let plainChanges = 0;
    const plainTablesLeftOut: string[] = [];
    // Preferences, keepers and pledges written (design G2b, G2c).
    let standingChanges = 0;
    // Each value of a members row this table's own rules refuse, left out of its write.
    const valuesLeftOut: ValueLeftOut[] = [];

    // Photos go through the store BEFORE the transaction opens, never inside it — the same rule the create
    // and update paths keep (`storedPhotoColumns` in engine/posts.ts). Each `store.put` is a mkdir, a temp
    // write, an `fsyncSync` and a rename; doing that per photo while holding the write lock would, on a
    // force-resync or a first full snapshot, stall a 1 vCPU node for one fsync per photo — thousands of them
    // on a mature node — with nothing else able to run.
    //
    // It also keeps a failed import honest. If the transaction rolls back after the puts, the objects it
    // wrote are orphans, but they are content-addressed: the retry re-derives the same keys and re-uses
    // them, and the storage-health sweep reclaims whatever is genuinely left over.
    // A photo by reference names its object, which the puller fetched before this import: on a page of a whole copy built
    // in a staging database, after every page is in, and checked at the copy's closing (services/stager.ts).
    const importedPhotoColumns = remote.photos ? await storeImportedPhotos(remote.photos, { objectsLater: part !== null }) : null;

    currentImportOrigin = remote.nodeId;
    db.pragma('foreign_keys = OFF');

    // A main server that sends its members' whole rows (`standing`) sends its keepers too, the whole set in every copy: the
    // members' own triggers are set aside for such a copy (MEMBERS_KEEP_STAMPS). A page after a whole copy's opening one
    // carries no keepers: its opening page says (CopyPart.treasury).
    const standingCopy = Array.isArray(remote.treasuryOperators) || part?.treasury === true
        || (remote.members ?? []).some((rm) => isPlainObject(rm?.standing));

    try {
        db.transaction(() => {
            // The ledger's total before this copy writes anything: what the conservation guard holds it to (below).
            const totalBefore = ledgerTotal();
            const putTouchTriggersBack = setTouchTriggersAside(standingCopy ? [...IMPORT_KEEPS_STAMPS, ...MEMBERS_KEEP_STAMPS] : IMPORT_KEEPS_STAMPS);
            const applyTombstones = (tombstones: NonNullable<SyncPayload['tombstones']>) => {
                for (const ts of tombstones) {
                    // A phone's deletion record from a main server older than its locked tokens names the token in the clear
                    // (services/push-token-seal.ts): kept here, it would hold the token; applied, it matches no row.
                    if (ts.tableName === 'push_tokens' && !isLockedPushTombstone(ts.rowKey)) continue;
                    const localTs = lookupLocalUpdatedAt(ts.tableName, ts.rowKey);
                    if (localTs && localTs > ts.deletedAt) {
                        conflictsSkipped++;
                        continue;
                    }
                    const deleted = applyTombstoneLocally(ts.tableName, ts.rowKey, ts.deletedAt);
                    db.prepare(`INSERT OR REPLACE INTO tombstones (table_name, row_key, deleted_at)
                                VALUES (?, ?, ?)`).run(ts.tableName, ts.rowKey, ts.deletedAt);
                    if (deleted) tombstonesApplied++;
                    if (deleted && ts.tableName === 'group_members') groupChanges++;
                }
            };
            const tombstones = remote.tombstones ?? [];
            const appliedBeforeRekey = new Set<(typeof tombstones)[number]>();

            // The keys the main server replaced (engine/key-move.ts), first: a re-key there is followed here before the copy's
            // rows go in, so the member's row under the new key updates the moved row instead of meeting the old key's row
            // on the callsign index, and every row that named the old key names the new one, as there. A main server older
            // than this sends none, and this standby keeps the keys it has.
            // Before each re-key it follows, this copy's tombstones that name the old key, in the main server's order: it
            // deleted those rows, then re-keyed. After the move they would match no row, be recorded as applied all the same,
            // and the rows would be back under the new key (a member un-RSVPed, unfriended, or out of a group's chat, and a
            // server that takes over sending them its lines). Each one is from before that re-key: after it, no row there
            // names the old key. A delete between two re-keys names the key between them, and goes before the second.
            let followedRekeys: ReplicatedRekey[] = [];
            if (Array.isArray(remote.invalidatedKeys)) {
                followedRekeys = followReplicatedRekeys(mergeReplicatedInvalidatedKeys(remote.invalidatedKeys).rekeys, (rekey) => {
                    const naming = tombstones.filter((ts) => !appliedBeforeRekey.has(ts) && tombstoneNamesKey(ts, rekey.oldKey));
                    applyTombstones(naming);
                    for (const ts of naming) appliedBeforeRekey.add(ts);
                });
                noteReplacedKeysFromMainServer();
            }

            // This table's own columns, which alone a member's `standing` may name; never the key or the stamp, written apart,
            // nor the avatar's reference and size, which go with the photo (importMemberPhoto), nor callsign_fold, which this
            // server's own triggers make from the name it writes (the engine's installNameFold), whatever a main server sends.
            const memberColumns = new Set((db.prepare('SELECT name FROM pragma_table_info(?)').all('members') as { name: string }[])
                .map((c) => c.name).filter((c) => c !== 'public_key' && c !== 'updated_at' && c !== 'callsign_fold' && !MEMBER_PHOTO_COLUMNS.has(c)));
            const standingStatements = new Map<string, Database.Statement>();
            // This table's own rules, which a whole row is checked against before it is written (writeMemberStanding); only
            // for a copy that carries whole rows.
            const memberRules = (remote.members ?? []).some((rm) => isPlainObject(rm?.standing)) ? new RowRules(db, 'members') : null;
            for (const rm of remote.members ?? []) {
                // The main server's whole row (design G2a, §4.1): every column as it holds it. The special cases below (the
                // visitor's mark never lowered by a copy, the owner's delete kept) are for a main
                // server older than that, which sends its members as a fixed list of fields.
                if (memberRules && isPlainObject(rm.standing)) {
                    if (typeof rm.publicKey !== 'string' || !rm.publicKey) { conflictsSkipped++; continue; }
                    const wrote = writeMemberStanding(memberColumns, memberRules, standingStatements, rm.publicKey, rm.standing, rm.updatedAt, valuesLeftOut);
                    // The avatar, as the row carries it (@beanpool/engine sync.ts withPhoto); a row that names none keeps its own.
                    const photoChanged = wrote !== 'refused' && Object.hasOwn(rm.standing, 'avatar_url')
                        && importMemberPhoto(rm.publicKey, rm.standing.avatar_url);
                    if (wrote === 'new') newMembers++;
                    else if (wrote === 'updated' || photoChanged) updatedMembers++;
                    else if (wrote === 'refused') {
                        conflictsSkipped++;
                        console.warn(`[Sync] A member's row this table's rules refuse whatever is left out, not written: ${rm.publicKey.slice(0, 16)}`);
                    }
                    continue;
                }
                const existing = db.prepare("SELECT updated_at, is_visitor, board_standing_changed_at FROM members WHERE public_key=?").get(rm.publicKey) as { updated_at: string | null; is_visitor: number | null; board_standing_changed_at: string | null } | undefined;
                if (!existing) {
                    db.prepare(`INSERT INTO members (public_key, callsign, joined_at, invited_by, invite_code, home_node_url, bio, contact_value, contact_visibility, status, last_active_at, archetype, updated_at, moderation_muted_until,
                                area_lat, area_lng, area_updated_at, is_visitor, deleted_by_owner_at, board_standing_changed_at)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
                        rm.publicKey,
                        rm.callsign,
                        rm.joinedAt,
                        rm.invitedBy,
                        rm.inviteCode,
                        rm.homeNodeUrl || null,
                        rm.bio || null,
                        rm.contactValue || null,
                        rm.contactVisibility || null,
                        rm.status || 'active',
                        rm.lastActiveAt || null,
                        rm.archetype || null,
                        rm.updatedAt || rm.joinedAt,
                        mutedUntil(rm),
                        ...importedArea(rm),
                        importedVisitor(rm) ?? 0,
                        deletedByOwnerAt(rm),
                        boardStandingChangedAt(rm)
                    );
                    importMemberPhoto(rm.publicKey, rm.avatarUrl || null);
                    // No account row here: the copy's own account set brings the member's (below). One made here was
                    // stamped with this standby's clock and then kept over the main server's older row (G0).
                    newMembers++;
                } else {
                    if (rm.updatedAt && existing.updated_at && existing.updated_at >= rm.updatedAt) {
                        // The same version of the row with another mark: a row an import from before the column copied
                        // (no mark, the main server's stamp), which the main server never stamps again (4110436371). The
                        // main server is the only writer of a standby's copy, so its mark is the row's. The touch trigger
                        // restamps a change of the mark, so the main server's stamp is put back (updated_at fires nothing).
                        const visitor = importedVisitor(rm);
                        // Likewise the board standing a node filled once as it gained the column (before 1.4.0's gate),
                        // which stamps no row: this copy filled its own, and a whole copy brings the main server's. Setting it
                        // fires no trigger.
                        const standing = boardStandingChangedAt(rm);
                        let took = false;
                        if (existing.updated_at === rm.updatedAt && visitor !== null && visitor !== existing.is_visitor) {
                            db.prepare('UPDATE members SET is_visitor = ? WHERE public_key = ?').run(visitor, rm.publicKey);
                            db.prepare('UPDATE members SET updated_at = ? WHERE public_key = ?').run(rm.updatedAt, rm.publicKey);
                            took = true;
                        }
                        if (existing.updated_at === rm.updatedAt && standing !== null && standing !== existing.board_standing_changed_at) {
                            db.prepare('UPDATE members SET board_standing_changed_at = ? WHERE public_key = ?').run(standing, rm.publicKey);
                            took = true;
                        }
                        if (took) updatedMembers++;
                        else conflictsSkipped++;
                        continue;
                    }
                    // A visitor who joined on the primary: the row takes the join with it (who invited them, the code and
                    // when), which the update below otherwise leaves as it was. Before the update, which stamps updated_at.
                    if (existing.is_visitor && importedVisitor(rm) === 0) {
                        db.prepare("UPDATE members SET invited_by = ?, invite_code = ?, joined_at = ? WHERE public_key = ?")
                            .run(rm.invitedBy ?? null, rm.inviteCode ?? null, rm.joinedAt, rm.publicKey);
                    }
                    const res = db.prepare(`UPDATE members SET
                        callsign = ?,
                        bio = ?,
                        contact_value = ?,
                        contact_visibility = ?,
                        status = ?,
                        last_active_at = ?,
                        archetype = ?,
                        moderation_muted_until = ?,
                        area_lat = ?,
                        area_lng = ?,
                        area_updated_at = ?,
                        is_visitor = COALESCE(?, is_visitor),
                        deleted_by_owner_at = COALESCE(?, deleted_by_owner_at),
                        board_standing_changed_at = COALESCE(?, board_standing_changed_at),
                        updated_at = ?
                        WHERE public_key = ?`).run(
                        rm.callsign,
                        rm.bio || null,
                        rm.contactValue || null,
                        rm.contactVisibility || null,
                        rm.status || 'active',
                        rm.lastActiveAt || null,
                        rm.archetype || null,
                        mutedUntil(rm),
                        ...importedArea(rm),
                        importedVisitor(rm),
                        deletedByOwnerAt(rm),
                        boardStandingChangedAt(rm),
                        rm.updatedAt || existing.updated_at || new Date().toISOString(),
                        rm.publicKey
                    );
                    const photoChanged = importMemberPhoto(rm.publicKey, rm.avatarUrl || null);
                    if (res.changes > 0 || photoChanged) updatedMembers++;
                }
            }

            memberRules?.close();
            // The areas the rows above brought, into the listing pushes' map (member-area.ts): a standby that takes over
            // pushes each listing to the members near it as its main server did.
            refreshMemberAreas((remote.members ?? []).flatMap((rm) => typeof rm?.publicKey === 'string' ? [rm.publicKey] : []));
            if (valuesLeftOut.length > 0) {
                console.warn(`[Sync] ${valuesLeftOut.length} value(s) in the main server's members rows this table's rules refuse, left out `
                    + `(the row keeps its own, or the default): ${valuesLeftOut.slice(0, 5).map(valueLeftOutName).join(', ')}`);
            }

            // Each member's preferences, with their row (design G2b): holiday, notification settings, reminder defaults.
            // A main server older than this sends none, and this standby keeps the rows it has.
            const memberHere = db.prepare('SELECT 1 FROM members WHERE public_key = ?');
            for (const rm of remote.members ?? []) {
                if (!isPlainObject(rm.preferences) || typeof rm.publicKey !== 'string' || !memberHere.get(rm.publicKey)) continue;
                if (replaceMemberPreferences(rm.publicKey, rm.preferences)) standingChanges++;
            }
            // Who keeps each enterprise, the whole set, after the re-key follow above (design G2c, §5.3), and the keepers'
            // pledges. A main server older than this sends neither, and this standby keeps the rows it has.
            if (Array.isArray(remote.treasuryOperators)) {
                const kept = replaceTreasuryOperators(remote.treasuryOperators);
                standingChanges += kept.changes;
                conflictsSkipped += kept.skipped;
            }
            if (Array.isArray(remote.enterprisePledges)) {
                const pledged = mergeEnterprisePledges(remote.enterprisePledges, whole);
                standingChanges += pledged.changes;
                conflictsSkipped += pledged.skipped;
            }

            for (const rp of remote.posts ?? []) {
                const existing = db.prepare("SELECT updated_at, poll_options, poll_closes_at, title FROM posts WHERE id=?").get(rp.id) as { updated_at: string | null; poll_options?: string | null; poll_closes_at?: string | null; title: string } | undefined;
                const pollOptionsJson = rp.pollOptions != null
                    ? (typeof rp.pollOptions === 'string' ? rp.pollOptions : JSON.stringify(rp.pollOptions))
                    : null;
                const pollClosesAtVal = rp.pollClosesAt || null;
                if (!existing) {
                    db.prepare(`INSERT INTO posts (id, type, category, title, description, price_c, author_pubkey, created_at, active, status, repeatable, lat, lng, origin_node, price_type, accepted_by, accepted_at, pending_transaction_id, completed_at, updated_at, poll_options, poll_closes_at, poll_open_vote, created_by,
                                event_start_at, event_end_at, event_place_name, event_private_note, event_state,
                                event_start_local, event_end_local, event_tz, event_online, event_link,
                                event_repeat, event_repeat_until, event_repeat_skips, event_host_lets_in,
                                audience_scope, target_group_id, target_pubkey, assigned_to, reach, reach_peers,
                                hidden_by_reports_at, removed_by_moderator_at, cash_also_needed, search_keywords,
                                lendable, lend_max_days, lend_terms, replacement_value, shop_id, featured_at, pinned_until, pinned_at, created_via, tags, free_tags, shown_from_host, shown_from_post_id, shown_price, shown_takes_questions,
                                knowledge_sources, knowledge_place, knowledge_lang, knowledge_checked_at, knowledge_outdated_at, knowledge_outdated_note, knowledge_helped,
                                units_left, lot_price_c, lot_units, photo_focus)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, ''), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
                        rp.id,
                        rp.type,
                        rp.category,
                        rp.title,
                        rp.description,
                        isHundredths(rp.price_c) && rp.price_c >= 0 ? rp.price_c : 0,
                        rp.authorPublicKey,
                        rp.createdAt,
                        rp.active ? 1 : 0,
                        rp.status,
                        rp.repeatable ? 1 : 0,
                        rp.lat ?? null,
                        rp.lng ?? null,
                        // As the main server holds it (G1): null for this community's own listing, a linked community's
                        // address for one in its cache. Filled with the payload's nodeId, the main server's PeerId, which a
                        // take-over keeps, every listing was another community's on a promoted standby: none could be
                        // accepted, none counted toward probation or reached a linked community.
                        rp.originNode || null,
                        rp.priceType || 'fixed',
                        rp.acceptedBy || null,
                        rp.acceptedAt || null,
                        rp.pendingTransactionId || null,
                        rp.completedAt || null,
                        rp.updatedAt || rp.createdAt,
                        pollOptionsJson,
                        pollClosesAtVal,
                        // A poll's ballot as the main server holds it: anonymous unless it says open (one before the
                        // choice existed says nothing, and its polls stay anonymous here).
                        rp.pollOpenVote === true ? 1 : 0,
                        rp.createdBy ?? null,
                        rp.eventStartAt ?? null,
                        rp.eventEndAt ?? null,
                        rp.eventPlaceName ?? null,
                        rp.eventPrivateNote ?? null,
                        rp.eventState ?? null,
                        ...postEventTimes(rp),
                        hostLetsInValue(rp),
                        ...postScope(rp),
                        ...postModeration(rp),
                        ...postSearch(rp),
                        ...postLending(rp),
                        ...postShop(rp),
                        ...postFeatured(rp),
                        ...postPinned(rp),
                        ...postCreatedVia(rp),
                        ...postTags(rp),
                        ...postFreeTags(rp),
                        ...postShownFrom(rp),
                        ...postKnowledge(rp),
                        ...postItems(rp),
                        ...postPhotoFocus(rp),
                    );
                    newPosts++;
                } else {
                    if (rp.updatedAt && existing.updated_at && existing.updated_at >= rp.updatedAt) {
                        conflictsSkipped++;
                        continue;
                    }
                    const res = db.prepare(`UPDATE posts SET
                        category = ?,
                        origin_node = ?,
                        title = ?,
                        description = ?,
                        price_c = ?,
                        active = ?,
                        status = ?,
                        repeatable = ?,
                        price_type = ?,
                        accepted_by = ?,
                        accepted_at = ?,
                        pending_transaction_id = ?,
                        completed_at = ?,
                        lat = ?,
                        lng = ?,
                        poll_options = COALESCE(?, poll_options),
                        poll_closes_at = COALESCE(?, poll_closes_at),
                        poll_open_vote = ?,
                        created_by = COALESCE(?, created_by),
                        event_start_at = ?,
                        event_end_at = ?,
                        event_place_name = ?,
                        event_private_note = ?,
                        event_state = ?,
                        event_start_local = ?,
                        event_end_local = ?,
                        event_tz = ?,
                        event_online = ?,
                        event_link = ?,
                        event_repeat = ?,
                        event_repeat_until = ?,
                        event_repeat_skips = ?,
                        event_host_lets_in = COALESCE(?, event_host_lets_in),
                        audience_scope = ?,
                        target_group_id = ?,
                        target_pubkey = ?,
                        assigned_to = ?,
                        reach = ?,
                        reach_peers = ?,
                        hidden_by_reports_at = ?,
                        removed_by_moderator_at = ?,
                        cash_also_needed = ?,
                        search_keywords = COALESCE(?, search_keywords),
                        lendable = ?,
                        lend_max_days = ?,
                        lend_terms = ?,
                        replacement_value = ?,
                        shop_id = ?,
                        featured_at = ?,
                        pinned_until = ?,
                        pinned_at = ?,
                        created_via = COALESCE(?, created_via),
                        tags = ?,
                        free_tags = ?,
                        shown_from_host = ?,
                        shown_from_post_id = ?,
                        shown_price = ?,
                        shown_takes_questions = ?,
                        knowledge_sources = ?,
                        knowledge_place = ?,
                        knowledge_lang = ?,
                        knowledge_checked_at = ?,
                        knowledge_outdated_at = ?,
                        knowledge_outdated_note = ?,
                        knowledge_helped = ?,
                        units_left = ?,
                        lot_price_c = ?,
                        lot_units = ?,
                        photo_focus = ?,
                        updated_at = ?
                        WHERE id = ?`).run(
                        rp.category,
                        rp.originNode || null,
                        rp.title,
                        rp.description,
                        isHundredths(rp.price_c) && rp.price_c >= 0 ? rp.price_c : 0,
                        rp.active ? 1 : 0,
                        rp.status,
                        rp.repeatable ? 1 : 0,
                        rp.priceType || 'fixed',
                        rp.acceptedBy || null,
                        rp.acceptedAt || null,
                        rp.pendingTransactionId || null,
                        rp.completedAt || null,
                        rp.lat ?? null,
                        rp.lng ?? null,
                        pollOptionsJson,
                        pollClosesAtVal,
                        rp.pollOpenVote === true ? 1 : 0,
                        rp.createdBy ?? null,
                        // Plain assignment, not COALESCE: an edit that clears the place name or note must
                        // clear it on the replica too. Non-event rows carry none of these, so they stay null.
                        rp.eventStartAt ?? null,
                        rp.eventEndAt ?? null,
                        rp.eventPlaceName ?? null,
                        rp.eventPrivateNote ?? null,
                        rp.eventState ?? null,
                        ...postEventTimes(rp),
                        hostLetsInValue(rp),
                        ...postScope(rp),
                        ...postModeration(rp),
                        ...postSearch(rp),
                        ...postLending(rp),
                        ...postShop(rp),
                        ...postFeatured(rp),
                        ...postPinned(rp),
                        ...postCreatedVia(rp),
                        ...postTags(rp),
                        ...postFreeTags(rp),
                        ...postShownFrom(rp),
                        ...postKnowledge(rp),
                        ...postItems(rp),
                        ...postPhotoFocus(rp),
                        rp.updatedAt || existing.updated_at || new Date().toISOString(),
                        rp.id
                    );
                    if (res.changes > 0) updatedPosts++;
                    // A post the main server wiped with its author's account (engine/post-scrub.ts): its old words leave
                    // this server's search index for good too, once the copy has committed.
                    if (res.changes > 0 && rp.title === DELETED_POST_TITLE && existing.title !== rp.title) wipedPosts++;
                }
            }
            if (wipedPosts > 0) afterTransactionCommit(dropSearchLeftovers);

            if (importedPhotoColumns) {
                // INSERT OR REPLACE over a row that already named an object leaves that object with
                // nothing pointing at it. Deliberately not deleted here: the import is a hot loop over a
                // whole payload, an unlink per row is a syscall per row, and the object is harmless where
                // it is. The storage-health orphan sweep reclaims it. Re-importing the SAME photo costs
                // nothing at all — the key is content-addressed, so it is the same key.
                //
                // The bytes are already on disk: `storeImportedPhotos` put them there before this
                // transaction opened. All that is left in here is the row, stamped as the main server stamped it.
                // A photo it holds unstamped (an older database's ALTER added the column with no default, and no backfill)
                // takes its listing's stamp, the main server's too: a NULL one is in no delta, and every tombstone for the
                // slot would outrank it. This server's clock only when the listing isn't here either.
                const insertPhoto = db.prepare(
                    `INSERT OR REPLACE INTO post_photos (post_id, photo_data, order_num, updated_at, storage_key, sha256, bytes, mime)
                     VALUES (?, ?, ?, COALESCE(?, (SELECT updated_at FROM posts WHERE id = ?), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), ?, ?, ?, ?)`
                );
                for (const [key, cols] of importedPhotoColumns) {
                    const sep = key.lastIndexOf('|');
                    const postId = key.slice(0, sep);
                    const orderNum = Number(key.slice(sep + 1));
                    insertPhoto.run(postId, cols.photo_data, orderNum, cols.updated_at, postId, cols.storage_key, cols.sha256, cols.bytes, cols.mime);
                }
            }

            if (remote.projects) {
                // Every column, as the main server holds it (G1b). The legacy crowdfund row is still live: a bounded
                // enterprise writes one and its pledges count into it (routes/treasury.ts, db.ts pledgeToProject). Ten of
                // its columns left `migrated_at` and `enterprise_pubkey` empty and the stamp this standby's, so its boot
                // migrated each project again (db/unify-projects-migration.ts) and a project's delete could be skipped. One
                // the main server holds unstamped (an older database's ALTER, no backfill) takes its `created_at`, as the
                // stamp's own migration fills it (db.ts): a NULL one is in no delta, and any tombstone for it would win.
                // `keeper_left_at` too: without it, a server that took over would let a maker removed as its last keeper
                // cancel it again (db.ts mayCancelProject).
                const writeProject = db.prepare(`INSERT OR REPLACE INTO projects (id, creator_pubkey, title, description, photos, goal_amount_c, current_amount_c, deadline_at, status, migrated_at, enterprise_pubkey, created_at, updated_at, keeper_left_at)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
                for (const pr of remote.projects) {
                    writeProject.run(
                        pr.id,
                        pr.creator_pubkey,
                        pr.title,
                        pr.description,
                        pr.photos,
                        pr.goal_amount_c,
                        pr.current_amount_c,
                        pr.deadline_at,
                        pr.status,
                        pr.migrated_at ?? null,
                        pr.enterprise_pubkey ?? null,
                        pr.created_at,
                        pr.updated_at ?? pr.created_at ?? new Date().toISOString(),
                        pr.keeper_left_at ?? null,
                    );
                }
            }

            if (remote.ratings) {
                for (const rt of remote.ratings) {
                    db.prepare(`INSERT OR REPLACE INTO ratings (id, target_pubkey, rater_pubkey, role, stars, comment, transaction_id, created_at) 
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
                        rt.id,
                        rt.targetPubkey,
                        rt.raterPubkey,
                        rt.role,
                        rt.stars,
                        rt.comment || null,
                        rt.transactionId,
                        rt.createdAt
                    );
                }
            }

            // The accounts a copy names: its entries with a key this server stores as that same string. Another entry
            // names none (no key, or half a surrogate pair, which SQLite stores as U+FFFD: a row under another key), and
            // is never written; the whole-copy check counts it as unreadable (engine audit.ts getReplicaConsistency).
            const readableKey = (acc: { publicKey?: unknown } | null | undefined): acc is SyncAccount =>
                typeof acc?.publicKey === 'string' && !!acc.publicKey && isWellFormedKey(acc.publicKey);
            // A copy that names no account carries no ledger, and changes no account here: a main server always holds its
            // Commons account (state-engine.ts seeds it at every boot), so no main server's ledger is empty. Read as a
            // ledger, it emptied this standby's, and a ledger that sums to 0 lets that past the guard. That is a copy with
            // an empty account set, and one whose every entry names no account (none, or only unreadable keys).
            const carriesLedger = Array.isArray(remote.accounts) && remote.accounts.some(readableKey);
            if (carriesLedger) {
                // The main server's account set, exactly (design §4.1, G0). It is this standby's only writer, every copy,
                // delta or whole, carries every account it holds as of `generatedAt`, and the puller refuses an older copy,
                // so there is nothing for a stamp to decide. Each account is written as the main server holds it whenever
                // it differs here, stamps included, and one it no longer holds (an empty escrow its sweep deleted, a deleted
                // project's) goes. A comparison of stamps let this standby's own rows win: the members import made a zero
                // row for each new member stamped with this clock, and every balance made before the first copy stayed 0.
                const local = new Map((db.prepare('SELECT public_key, balance_c, last_updated_at, last_demurrage_epoch FROM accounts').all() as
                    { public_key: string; balance_c: number | null; last_updated_at: string | null; last_demurrage_epoch: number | null }[])
                    .map((r) => [r.public_key, r]));
                const named = new Set<string>();
                const refusedBalances: string[] = [];
                const writeAccount = db.prepare(`INSERT INTO accounts (public_key, balance_c, last_updated_at, last_demurrage_epoch)
                            VALUES (?, ?, ?, ?)
                            ON CONFLICT(public_key) DO UPDATE SET
                                balance_c = excluded.balance_c,
                                last_updated_at = excluded.last_updated_at,
                                last_demurrage_epoch = excluded.last_demurrage_epoch`);
                for (const acc of remote.accounts!) {
                    if (!readableKey(acc)) {
                        conflictsSkipped++;
                        continue;
                    }
                    named.add(acc.publicKey);
                    // No number to copy: the row here stays as it is, and the whole-copy check counts the entry. A NULL
                    // (a NaN, as JSON and better-sqlite3 both carry it), text or infinite balance is REFUSED, never
                    // imported (review F1, 2026-10-01): the main server's ledger holding one is broken, and this standby
                    // keeps the last balance it had for that account. accounts.balance_c is NOT NULL besides. Whole
                    // hundredths only (isHundredths): a fraction of a hundredth is as broken as a NaN.
                    if (!isHundredths(acc.balance_c)) {
                        conflictsSkipped++;
                        refusedBalances.push(`${acc.publicKey.slice(0, 16)}=${JSON.stringify(acc.balance_c) ?? String(acc.balance_c)}`);
                        continue;
                    }
                    const stamp = acc.lastUpdatedAt ?? null;
                    const epoch = acc.lastDemurrageEpoch ?? null;
                    const mine = local.get(acc.publicKey);
                    if (mine && mine.balance_c === acc.balance_c && mine.last_updated_at === stamp && mine.last_demurrage_epoch === epoch) continue;
                    writeAccount.run(acc.publicKey, acc.balance_c, stamp, epoch);
                    accountChanges++;
                    // What the row holds now: an account the copy names twice is written twice, and its second entry is
                    // compared with its first.
                    local.set(acc.publicKey, { public_key: acc.publicKey, balance_c: acc.balance_c, last_updated_at: stamp, last_demurrage_epoch: epoch });
                }
                if (refusedBalances.length > 0) {
                    console.warn(`[Sync] SECURITY: ${refusedBalances.length} account(s) in this copy carry a balance that is not a finite number; `
                        + `refused, each keeping the balance it had here: ${refusedBalances.slice(0, 10).join(', ')}${refusedBalances.length > 10 ? ', …' : ''}`);
                }
                // A page of a whole copy built in a staging database names only its own accounts, and the staging holds only
                // the pages before it: nothing there is one the main server no longer holds (ImportOptions.part).
                if (!part) {
                    const dropAccount = db.prepare('DELETE FROM accounts WHERE public_key = ?');
                    for (const pk of local.keys()) {
                        if (named.has(pk)) continue; // every row the loop wrote is named: what is left here, it held before
                        dropAccount.run(pk);
                        accountChanges++;
                    }
                }

                // The main server's ledger as this copy carries it, which a take-over's audit holds the promoted ledger to
                // (services/takeover.ts). In this transaction, so it is the ledger of the last copy that landed; written
                // when it changes, so `generatedAt` is the first copy that carried it. A whole copy built in a staging
                // database writes it once, from every page (services/stager.ts noteMainLedger).
                if (!part) noteMainLedger(remote.accounts!, remote.generatedAt ?? null);
            } else if (!Array.isArray(remote.accounts)) {
                // A copy with no account set at all (none a main server sends: its export always carries every account).
                // Each member it named without an account gets an empty one, as the members import used to give them, stamped
                // with nothing, so nothing here claims to be newer than a main server's row.
                const openAccount = db.prepare(`INSERT OR IGNORE INTO accounts (public_key, balance_c, last_updated_at, last_demurrage_epoch) VALUES (?, 0, NULL, 0)`);
                for (const rm of remote.members ?? []) {
                    if (typeof rm?.publicKey === 'string' && rm.publicKey && isWellFormedKey(rm.publicKey)) openAccount.run(rm.publicKey);
                }
            }

            // The conservation guard: what this copy moved the ledger's total by, measured as the total after its writes
            // against the total before them, both as SQLite sums the rows (INTEGER: exact, MAX_LEDGER_BALANCE). A running sum
            // of each account's change, in the copy's order, lost a change smaller than half a step of the running total:
            // +1e20, 1000, then -1e20 measured 0, and the next copy, dropping the two, measured 0 too, which left 1000 Beans
            // here that the main server's ledger doesn't have. Every write this copy makes to the accounts is before this
            // point, a re-key's move included, whatever branch above it took.
            const totalAfter = ledgerTotal();
            if ((ENFORCE_LEDGER_AUTH || getNodeRole() === 'backup') && !seed
                && totalAfter - totalBefore !== LEDGER_CONSERVATION_TOLERANCE) {
                // A copy may not move this standby's total by more than the tolerance, unless the puller took it as a seed
                // (ImportOptions.seed), which it decides from this standby's own records and never from the ledger here: a
                // count of accounts let one copy that named none bring the ledger back to "empty", and the next went
                // unchecked. With every account the main server's, what it measures is the shift between the two ledgers,
                // which is 0 whenever the main server conserves.
                throw new Error(`[Sync] Conservation violation: import shifted total balance by ${String(totalAfter - totalBefore)} hundredths (it must not move); rejecting value-creating payload`);
            }

            // The in-memory ledger follows these rows once they are committed, after every copy that lands, and only then.
            // Loaded inside the transaction, it kept this copy's accounts and Commons pot when a later section threw and the
            // rows rolled back; this standby's flush then wrote that pot over its last good copy's, and every later copy was
            // refused by the guard above, for good. A hook queued here is dropped when the transaction rolls back (db.ts),
            // so memory stays at the rows. After every copy, not only one that writes an account: a re-key the copy
            // carries moves the member's account row (followReplicatedRekeys, above) in a copy that may name no account,
            // and memory left on the old key read that account's demurrage into a Commons pot the rows didn't have.
            afterTransactionCommit(() => cb.resyncLedgerToRows());

            if (remote.transactions) {
                // Each trade as the main server holds it, its Commons fee and its project included (G0). A trade never
                // changes there but for its project (cleared when the project is deleted, which reaches this standby with
                // the project's tombstone) and a re-key (which this standby follows before the copy goes in), so a row
                // here that isn't the main server's is one this standby wrote itself: the main server's is written over
                // it. A main server from before the fee and the project were sent sends neither: 0 and none, as its copy
                // always had them.
                const writeTransaction = db.prepare(`INSERT INTO transactions (id, from_pubkey, to_pubkey, amount_c, fee_c, memo, timestamp, auth_signer, auth_signature, auth_payload, project_id)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            ON CONFLICT(id) DO UPDATE SET
                                from_pubkey = excluded.from_pubkey,
                                to_pubkey = excluded.to_pubkey,
                                amount_c = excluded.amount_c,
                                fee_c = excluded.fee_c,
                                memo = excluded.memo,
                                timestamp = excluded.timestamp,
                                auth_signer = excluded.auth_signer,
                                auth_signature = excluded.auth_signature,
                                auth_payload = excluded.auth_payload,
                                project_id = excluded.project_id
                            WHERE transactions.from_pubkey IS NOT excluded.from_pubkey OR transactions.to_pubkey IS NOT excluded.to_pubkey
                               OR transactions.amount_c IS NOT excluded.amount_c OR transactions.fee_c IS NOT excluded.fee_c
                               OR transactions.memo IS NOT excluded.memo OR transactions.timestamp IS NOT excluded.timestamp
                               OR transactions.auth_signer IS NOT excluded.auth_signer OR transactions.auth_signature IS NOT excluded.auth_signature
                               OR transactions.auth_payload IS NOT excluded.auth_payload OR transactions.project_id IS NOT excluded.project_id`);
                for (const tx of remote.transactions) {
                    if (ENFORCE_LEDGER_AUTH && !verifyTransactionAuthorship(tx)) {
                        conflictsSkipped++;
                        continue;
                    }
                    if (!tx.from || !tx.to || !isHundredths(tx.amount_c) || tx.amount_c <= 0) {
                        conflictsSkipped++;
                        continue;
                    }
                    const res = writeTransaction.run(
                        tx.id,
                        tx.from,
                        tx.to,
                        tx.amount_c,
                        isHundredths(tx.fee_c) && tx.fee_c >= 0 && tx.fee_c <= tx.amount_c ? tx.fee_c : 0,
                        tx.memo,
                        tx.timestamp,
                        tx.authSigner ?? null,
                        tx.authSignature ?? null,
                        tx.authPayload ?? null,
                        typeof tx.projectId === 'string' && tx.projectId ? tx.projectId : null,
                    );
                    if (res.changes > 0) newTransactions++;
                }
            }

            if (remote.marketplaceTransactions) {
                // Every column, as the main server holds it, its stamp included (G1b): a resolved dispute stays resolved
                // (the admin Disputes list reads the resolution), the hygiene's last nudge stays nudged, and the row's
                // stamp is the main server's, which phones' deltas read after a take-over.
                const writeDeal = db.prepare(`INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, amount_c, hours, status, created_at, completed_at,
                                    updated_at, last_reminded_at, dispute_resolution, dispute_resolved_at, dispute_resolved_by, standing_id, period_no, item_option)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                                ON CONFLICT(id) DO UPDATE SET
                                    post_id = excluded.post_id,
                                    buyer_pubkey = excluded.buyer_pubkey,
                                    seller_pubkey = excluded.seller_pubkey,
                                    created_at = excluded.created_at,
                                    status = excluded.status,
                                    completed_at = excluded.completed_at,
                                    hours = excluded.hours,
                                    amount_c = excluded.amount_c,
                                    updated_at = excluded.updated_at,
                                    last_reminded_at = excluded.last_reminded_at,
                                    dispute_resolution = excluded.dispute_resolution,
                                    dispute_resolved_at = excluded.dispute_resolved_at,
                                    dispute_resolved_by = excluded.dispute_resolved_by,
                                    standing_id = excluded.standing_id,
                                    period_no = excluded.period_no,
                                    item_option = excluded.item_option`);
                for (const mt of remote.marketplaceTransactions) {
                    const createdAt = mt.createdAt ?? mt.created_at ?? new Date().toISOString();
                    const completedAt = mt.completedAt ?? mt.completed_at ?? null;
                    const res = writeDeal.run(
                        mt.id,
                        mt.postId ?? mt.post_id ?? null,
                        mt.buyerPubkey ?? mt.buyerPublicKey ?? mt.buyer_pubkey ?? null,
                        mt.sellerPubkey ?? mt.sellerPublicKey ?? mt.seller_pubkey ?? null,
                        isHundredths(mt.amount_c) && mt.amount_c >= 0 ? mt.amount_c : 0,
                        mt.hours ?? null,
                        mt.status ?? 'pending',
                        createdAt,
                        completedAt,
                        mt.updatedAt ?? completedAt ?? createdAt,
                        mt.lastRemindedAt ?? null,
                        mt.disputeResolution ?? null,
                        mt.disputeResolvedAt ?? null,
                        mt.disputeResolvedBy ?? null,
                        typeof mt.standingId === 'string' && mt.standingId ? mt.standingId : null,
                        Number.isInteger(mt.periodNo) ? mt.periodNo : null,
                        // A per-item deal's way of taking it up, as the main server holds it: anything else is none.
                        mt.itemOption === 'each' || mt.itemOption === 'lot' ? mt.itemOption : null,
                    );
                    if (res.changes > 0) marketplaceTxns++;
                }
            }

            if (remote.friends) {
                for (const fr of remote.friends) {
                    db.prepare(`INSERT OR IGNORE INTO friends (owner_pubkey, friend_pubkey, added_at)
                                VALUES (?, ?, ?)`).run(
                        fr.ownerPubkey,
                        fr.friendPubkey,
                        fr.addedAt
                    );
                }
            }

            const droppedChatGroups = new Set<string>();
            if (remote.conversations) {
                for (const cv of remote.conversations) {
                    // The old chat group is gone (groups decision 2); a snapshot from a node not yet updated
                    // must not bring one back. Its participants and messages then have no conversation to land in.
                    if (cv.type === 'group') { droppedChatGroups.add(cv.id); conflictsSkipped++; continue; }
                    db.prepare(`INSERT INTO conversations (id, type, post_id, name, created_by, created_at)
                                VALUES (?, ?, ?, ?, ?, ?)
                                ON CONFLICT(id) DO UPDATE SET
                                    name = excluded.name`).run(
                        cv.id,
                        cv.type,
                        cv.postId || null,
                        cv.name || null,
                        cv.createdBy || null,
                        cv.createdAt
                    );
                }
            }

            if (remote.conversationParticipants) {
                // The PRIMARY's updated_at is written, not left to the local column default and touch
                // trigger. Without it a replica stamps every imported membership row with its own import
                // time, which is always later than the primary's delete — so the tombstone that carries a
                // member leaving an event chat, or the 30-day scrub emptying one, would be skipped as
                // "stale" forever. Storing the primary's clock is what makes last-write-wins decide.
                //
                // The DO UPDATE is guarded so an unchanged row is not rewritten: an UPDATE that sets
                // updated_at to the value it already holds fires the touch trigger, which would replace
                // the primary's clock with the replica's all over again.
                const importParticipant = db.prepare(`INSERT INTO conversation_participants (conversation_id, public_key, last_read_at, updated_at)
                            VALUES (?, ?, ?, ?)
                            ON CONFLICT(conversation_id, public_key) DO UPDATE SET
                                last_read_at = excluded.last_read_at,
                                updated_at = excluded.updated_at
                            WHERE excluded.updated_at IS NOT NULL
                              AND (conversation_participants.updated_at IS NULL
                                   OR excluded.updated_at > conversation_participants.updated_at)`);
                for (const cp of remote.conversationParticipants) {
                    if (droppedChatGroups.has(cp.conversationId)) continue;
                    importParticipant.run(
                        cp.conversationId,
                        cp.publicKey,
                        cp.lastReadAt || null,
                        cp.updatedAt || cp.lastReadAt || new Date().toISOString()
                    );
                }
            }

            if (remote.messages) {
                // Prepared once, above the loop, as the creator channels' below: better-sqlite3 compiles on every prepare(),
                // and each statement's native memory goes only when the garbage collector finalizes its handle. A page of
                // 15,000 chat lines with little else on the heap to prompt a collection held the stager at 1.3 GB (measured,
                // P4: design scratch/global-node/DESIGN-paged-copies-fable.md §1 names this loop).
                const writeMessage = db.prepare(`INSERT INTO messages (id, conversation_id, author_pubkey, ciphertext, nonce, type, system_type, metadata, timestamp, edited_at, updated_at)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                                ON CONFLICT(id) DO UPDATE SET
                                    conversation_id = excluded.conversation_id,
                                    author_pubkey = excluded.author_pubkey,
                                    ciphertext = excluded.ciphertext,
                                    nonce = excluded.nonce,
                                    type = excluded.type,
                                    system_type = excluded.system_type,
                                    metadata = excluded.metadata,
                                    edited_at = excluded.edited_at,
                                    updated_at = excluded.updated_at
                                WHERE excluded.updated_at IS NOT NULL
                                  AND (messages.updated_at IS NULL OR excluded.updated_at > messages.updated_at)`);
                for (const msg of remote.messages) {
                    if (droppedChatGroups.has(msg.conversationId)) continue;
                    const res = writeMessage.run(
                        msg.id,
                        msg.conversationId,
                        msg.authorPubkey,
                        msg.ciphertext,
                        msg.nonce,
                        msg.type || 'text',
                        msg.systemType || null,
                        msg.metadata || null,
                        msg.timestamp,
                        msg.editedAt || null,
                        msg.updatedAt || msg.editedAt || msg.timestamp
                    );
                    if (res.changes > 0) {
                        newMessages++;
                        if (msg.type === 'removed') blankedLines++;
                    }
                }
            }

            if (remote.abuseReports) {
                for (const ar of remote.abuseReports) {
                    // A newer row from the main server is taken whole: every copied column (replication-manifest abuse_reports),
                    // as a standby writes no report of its own. Columns do change after a report is filed: its reason (a pending
                    // one changed to Child safety, updatePendingReportReason and changeGroupLineReportReason: a copy that took
                    // only the status was never marked, the review of #2470), and the disclosure of a report of a line from
                    // another community, whose `told` moves as that community is told (engine/relay-complaint.ts setTold: a
                    // copy that kept the old one differed in the copy check, the review of #3185). Taking them all closes the
                    // class: a column a writer changes later reaches the standby without a line here for it.
                    db.prepare(`INSERT INTO abuse_reports (id, reporter_pubkey, target_pubkey, target_post_id, target_pulse_item_id, reason, created_at, status, updated_at,
                                    target_message_id, disclosure, request_conversation_id, request_wording, target_forum_post_id, target_home)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                                ON CONFLICT(id) DO UPDATE SET
                                    reporter_pubkey = excluded.reporter_pubkey,
                                    target_pubkey = excluded.target_pubkey,
                                    target_post_id = excluded.target_post_id,
                                    target_pulse_item_id = excluded.target_pulse_item_id,
                                    reason = excluded.reason,
                                    created_at = excluded.created_at,
                                    status = excluded.status,
                                    updated_at = excluded.updated_at,
                                    target_message_id = excluded.target_message_id,
                                    disclosure = excluded.disclosure,
                                    request_conversation_id = excluded.request_conversation_id,
                                    request_wording = excluded.request_wording,
                                    target_forum_post_id = excluded.target_forum_post_id,
                                    target_home = excluded.target_home
                                WHERE excluded.updated_at IS NOT NULL
                                  AND (abuse_reports.updated_at IS NULL OR excluded.updated_at > abuse_reports.updated_at)`).run(
                        ar.id,
                        ar.reporterPubkey,
                        ar.targetPubkey,
                        ar.targetPostId || null,
                        ar.targetPulseItemId || null,
                        ar.reason,
                        ar.createdAt,
                        ar.status || 'pending',
                        ar.updatedAt || ar.createdAt,
                        ar.targetMessageId || null,
                        ar.disclosure || null,
                        ar.requestConversationId || null,
                        ar.requestWording || null,
                        ar.targetForumPostId || null,
                        ar.targetHome || null
                    );
                }
            }

            if (remote.creatorChannels) {
                // Prepared ONCE, above the loop. better-sqlite3 compiles on every db.prepare() —
                // there is no internal statement cache — so leaving this inside recompiled ~1.5KB
                // of SQL per row, up to MAX_IMPORT_ROWS_PER_CATEGORY (250k) of them, all inside the
                // single import transaction. On the 1cpu/1GB test VM that is event-loop block time
                // for nothing.
                //
                // Last-write-wins on `updated_at`, same as members and abuse_reports. A delete
                // is just a row whose deleted_at is set and whose url/handle are already NULL,
                // so it converges through the identical path — no separate tombstone needed,
                // and a replica can never resurrect a link the member removed.
                const importChannel = db.prepare(`INSERT INTO creator_channels
                                    (id, owner_pubkey, platform, url, handle, category, is_primary_video,
                                     supports_autolist, oauth_verified_at, platform_account_id, verified_handle,
                                     post_count_seen, autopublish, syndicate_to_node, created_at, updated_at, deleted_at)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                                ON CONFLICT(id) DO UPDATE SET
                                    -- Included because executeRecovery repoints channels at the
                                    -- member's NEW key. Without it a promoted backup keeps them
                                    -- attached to the dead key and the chips vanish from the
                                    -- member's profile after a recovery.
                                    owner_pubkey      = excluded.owner_pubkey,
                                    -- platform is scrubbed to 'deleted' by deleteChannel, so it
                                    -- has to converge like the rest. Omitted, a replica that held
                                    -- the live row keeps its original platform forever after
                                    -- importing its tombstone.
                                    platform          = excluded.platform,
                                    url               = excluded.url,
                                    handle            = excluded.handle,
                                    category          = excluded.category,
                                    is_primary_video  = excluded.is_primary_video,
                                    supports_autolist = excluded.supports_autolist,
                                    oauth_verified_at = excluded.oauth_verified_at,
                                    platform_account_id = excluded.platform_account_id,
                                    verified_handle   = excluded.verified_handle,
                                    post_count_seen   = excluded.post_count_seen,
                                    autopublish       = excluded.autopublish,
                                    syndicate_to_node = excluded.syndicate_to_node,
                                    deleted_at        = excluded.deleted_at,
                                    updated_at        = excluded.updated_at
                                WHERE excluded.updated_at > creator_channels.updated_at`);
                for (const cc of remote.creatorChannels) {
                    importChannel.run(
                        cc.id,
                        cc.ownerPubkey,
                        cc.platform,
                        cc.url ?? null,
                        cc.handle ?? null,
                        cc.category,
                        cc.isPrimaryVideo ? 1 : 0,
                        cc.supportsAutolist ? 1 : 0,
                        cc.oauthVerifiedAt ?? null,
                        cc.platformAccountId ?? null,
                        cc.verifiedHandle ?? null,
                        cc.postCountSeen ?? null,
                        cc.autopublish ? 1 : 0,
                        cc.syndicateToNode ? 1 : 0,
                        cc.createdAt,
                        cc.updatedAt,
                        cc.deletedAt ?? null
                    );
                }
            }

            if (remote.pulseItems) {
                // Prepared ONCE above the loop per Contract A rule 4 (better-sqlite3 compiles on prepare).
                // Last-write-wins on updated_at.
                const importPulseItem = db.prepare(`INSERT INTO pulse_items
                                    (id, channel_id, owner_pubkey, platform, external_id,
                                     url, title, thumbnail_url, published_at, category,
                                     source, muted, curated, created_at, updated_at, deleted_at)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                                ON CONFLICT(id) DO UPDATE SET
                                    channel_id    = excluded.channel_id,
                                    owner_pubkey  = excluded.owner_pubkey,
                                    platform      = excluded.platform,
                                    external_id   = excluded.external_id,
                                    url           = excluded.url,
                                    title         = excluded.title,
                                    thumbnail_url = excluded.thumbnail_url,
                                    published_at  = excluded.published_at,
                                    category      = excluded.category,
                                    source        = excluded.source,
                                    muted         = excluded.muted,
                                    curated       = excluded.curated,
                                    deleted_at    = excluded.deleted_at,
                                    updated_at    = excluded.updated_at
                                WHERE excluded.updated_at > pulse_items.updated_at`);
                for (const item of remote.pulseItems) {
                    importPulseItem.run(
                        item.id,
                        item.channelId,
                        item.ownerPubkey,
                        item.platform,
                        item.externalId ?? null,
                        item.url ?? null,
                        item.title ?? null,
                        item.thumbnailUrl ?? null,
                        item.publishedAt ?? null,
                        item.category,
                        item.source,
                        item.muted ? 1 : 0,
                        // An older peer omits this; 0 is safe because every node re-seeds its
                        // own curated content on boot.
                        item.curated ? 1 : 0,
                        item.createdAt,
                        item.updatedAt,
                        item.deletedAt ?? null
                    );
                }
            }

            // Settlements (#104). INSERT OR REPLACE keyed on `key`, so a later state from the primary wins —
            // a settlement's states only ever move forward, and the primary is the only writer.
            if (remote.settlements) {
                // Prepared once, outside the loop — a snapshot can carry the whole outbox.
                const insertSettlement = db.prepare(`INSERT OR REPLACE INTO settlements
                    (key, direction, peer_id, buyer_pubkey, buyer_home_node, seller_pubkey, post_id,
                     amount_c, fee_c, reserved_until, state, receipt, receipt_payload, failure_reason,
                     created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
                for (const st of remote.settlements) {
                    insertSettlement.run(
                        st.key, st.direction, st.peerId, st.buyerPubkey, st.buyerHomeNode ?? null,
                        st.sellerPubkey ?? null, st.postId ?? null, st.amount_c, st.fee_c ?? 0,
                        st.reservedUntil ?? null, st.state, st.receipt ?? null, st.receiptPayload ?? null,
                        st.failureReason ?? null, st.createdAt, st.updatedAt,
                    );
                }
            }

            // Recovery shares — hub fragment A (XOR-mandatory) and keeper fragments.
            // INSERT OR REPLACE keyed on the UNIQUE(owner_pubkey, generation, holder_type, holder_ref) constraint,
            // so the latest version from the primary always wins. This is the critical path that closes
            // the live-replication gap: without it, a promoted backup node has an empty recovery_shares table.
            if (remote.recoveryShares) {
                const dropOlder = db.prepare(`DELETE FROM recovery_shares WHERE owner_pubkey = ? AND generation < ?`);
                // The find hash as the main server holds it (engine/recovery-find.ts); NULL from a main server before it, which
                // holds none. A standby never works one out: it has no key, and refuses finds (routes/standby-ledger-gate.ts).
                const insertShare = db.prepare(`INSERT OR REPLACE INTO recovery_shares
                    (owner_pubkey, holder_type, holder_ref, share_index, encrypted_share,
                     share_iv, share_tag, ephemeral_pubkey, sso_lookup_hash, sso_lookup_salt,
                     kdf_params, generation, created_at, updated_at, sso_find_hash)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
                for (const rs of remote.recoveryShares) {
                    dropOlder.run(rs.ownerPubkey, rs.generation);
                    const res = insertShare.run(
                        rs.ownerPubkey, rs.holderType, rs.holderRef, rs.shareIndex,
                        rs.encryptedShare, rs.shareIv, rs.shareTag,
                        rs.ephemeralPubkey ?? null, rs.ssoLookupHash ?? null,
                        rs.ssoLookupSalt ?? null, rs.kdfParams ?? null,
                        rs.generation, rs.createdAt, rs.updatedAt || rs.createdAt, rs.ssoFindHash ?? null,
                    );
                    if (res.changes > 0) recoverySharesImported++;
                }
            }
            // The copies the main server deleted (engine/recovery-shares.ts deleteAllShares), after this copy's own and
            // before a followed re-key's: a member re-keyed and then deleted theirs, so the copy brings none under the new
            // key, and dropMovedRecoveryCopies knows they went by this tombstone instead.
            const recoveryTombstones = tombstones.filter((ts) => ts.tableName === 'recovery_shares' && !appliedBeforeRekey.has(ts));
            applyTombstones(recoveryTombstones);
            // A followed re-key's recovery copies: the ones the main server moved to the new key go from the old one.
            if (followedRekeys.length > 0) dropMovedRecoveryCopies(followedRekeys);

            // A poll's answers travel in its row, and go in once its row is here (schema.sql poll_answers).
            for (const rp of remote.posts ?? []) {
                if (rp.type === 'poll' && replacePollAnswers(rp.id, (rp as { pollAnswers?: unknown }).pollAnswers)) blankedLines++;
            }

            if (remote.pollVotes) {
                // The vote's kind (new or 12-word account) as the main server stamped it; a main server from before the
                // stamp sends none (NULL), as it holds none.
                const importVote = db.prepare(`INSERT INTO poll_votes
                    (post_id, voter_pubkey, option_id, signature, created_at, voter_new_or_words, other_answer_id)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(post_id, voter_pubkey) DO UPDATE SET
                        option_id = excluded.option_id,
                        signature = excluded.signature,
                        created_at = excluded.created_at,
                        voter_new_or_words = excluded.voter_new_or_words,
                        other_answer_id = excluded.other_answer_id
                    WHERE excluded.created_at IS NOT NULL
                      AND (poll_votes.created_at IS NULL OR excluded.created_at >= poll_votes.created_at)`);
                for (const pv of remote.pollVotes) {
                    const kind = pv.voterNewOrWords === 1 || pv.voterNewOrWords === 0 ? pv.voterNewOrWords : null;
                    importVote.run(
                        pv.postId,
                        pv.voterPubkey,
                        pv.optionId,
                        pv.signature || '',
                        pv.createdAt || new Date().toISOString(),
                        kind,
                        typeof pv.otherAnswerId === 'string' ? pv.otherAnswerId : null
                    );
                }
            }

            // Event RSVPs: last-write-wins on updated_at. A row older than a local tombstone for the same key
            // is a "not going" that already happened, and must not come back.
            if (remote.eventRsvps) {
                // reminder_offsets (docs/events-on-the-map.md §2.1) rides along with the RSVP, on the same
                // last-write-wins rule. TWO statements, because "the peer left this field out" and "this
                // person cleared their choice back to my-default" both arrive as an absent value and must
                // NOT mean the same thing: a snapshot from a node older than reminders would otherwise
                // erase every stored choice on this replica, and a COALESCE that avoided that would in turn
                // make a clear-back-to-default unreplicable. `undefined` keeps what is here; an explicit
                // null or string is written as sent.
                const RSVP_CONFLICT_GUARD = `
                    WHERE excluded.updated_at IS NOT NULL
                      AND (event_rsvps.updated_at IS NULL OR excluded.updated_at >= event_rsvps.updated_at)`;
                // occurrence_at (DESIGN-event-times §8) is written as sent, like the status: the main server stamps it, and
                // a main server from before it holds none (OLDEST_STANDBY_FORMAT keeps an older importer from this copy).
                const importRsvp = db.prepare(`INSERT INTO event_rsvps
                    (post_id, member_pubkey, status, signature, reminder_offsets, occurrence_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(post_id, member_pubkey) DO UPDATE SET
                        status = excluded.status,
                        signature = excluded.signature,
                        reminder_offsets = excluded.reminder_offsets,
                        occurrence_at = excluded.occurrence_at,
                        updated_at = excluded.updated_at
                    ${RSVP_CONFLICT_GUARD}`);
                // The pre-reminders peer: same row, same watermark, reminder_offsets untouched.
                const importRsvpNoOffsets = db.prepare(`INSERT INTO event_rsvps
                    (post_id, member_pubkey, status, signature, occurrence_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT(post_id, member_pubkey) DO UPDATE SET
                        status = excluded.status,
                        signature = excluded.signature,
                        occurrence_at = excluded.occurrence_at,
                        updated_at = excluded.updated_at
                    ${RSVP_CONFLICT_GUARD}`);
                // The let-in (DESIGN-global-member-privacy-fable.md §2.4) rides on the same row and the same watermark: written
                // only onto the row this import just made the main server's (its updated_at), so an older copy never sets
                // or clears it. `undefined` (a peer older than the let-in) keeps what is here, as for reminders.
                const importLetIn = db.prepare(`UPDATE event_rsvps SET let_in_at = ?, let_in_by = ?
                    WHERE post_id = ? AND member_pubkey = ? AND updated_at = ?`);
                const tombstoneAt = db.prepare(`SELECT deleted_at FROM tombstones WHERE table_name = 'event_rsvps' AND row_key = ?`);
                for (const er of remote.eventRsvps) {
                    if (er.status !== 'going' && er.status !== 'interested') continue;
                    const updatedAt = er.updatedAt || new Date().toISOString();
                    const ts = tombstoneAt.get(`${er.postId}|${er.memberPubkey}`) as { deleted_at: string } | undefined;
                    if (ts && ts.deleted_at >= updatedAt) {
                        conflictsSkipped++;
                        continue;
                    }
                    const occurrenceAt = typeof er.occurrenceAt === 'string' ? er.occurrenceAt : null;
                    if (er.reminderOffsets === undefined) {
                        importRsvpNoOffsets.run(er.postId, er.memberPubkey, er.status, er.signature || '', occurrenceAt, updatedAt);
                    } else {
                        importRsvp.run(er.postId, er.memberPubkey, er.status, er.signature || '',
                            er.reminderOffsets, occurrenceAt, updatedAt);
                    }
                    if (er.letInAt !== undefined) {
                        importLetIn.run(er.letInAt ?? null, er.letInBy ?? null, er.postId, er.memberPubkey, updatedAt);
                    }
                }
            }

            // Commons groups (#823): last-write-wins on updated_at, the primary's clock stored so a later
            // tombstone or change compares against it. The DO UPDATE is guarded so an unchanged row is not
            // rewritten — the touch triggers would otherwise restamp it with the replica's clock.
            if (remote.groups) {
                // lead_pubkey travels with the group (2026-09-23). A snapshot from a node older than the lead
                // convenor sends null for it; COALESCE keeps whatever this node already knows rather than
                // erasing it, so a replica that has run the backfill is not un-backfilled by an old primary.
                // The picture is not a column here (#1486): a row written takes the picture the copy carries in it
                // (@beanpool/engine sync.ts groupsWithPictures) by its one writer (importGroupPicture).
                // The description as the main node holds it (#1493, groupDescriptionAsCopied): the limit is on a member's
                // new words, so one stored before it, longer, is copied unchanged and its row is never dropped.
                const importGroup = db.prepare(`INSERT INTO groups
                    (id, name, slug, description, category, created_by, lead_pubkey, join_policy, created_at, updated_at,
                     kind, place_cell, circle_done_at, circle_community_key, circle_starter, circle_starting_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        name = excluded.name,
                        slug = excluded.slug,
                        description = excluded.description,
                        category = excluded.category,
                        lead_pubkey = COALESCE(excluded.lead_pubkey, groups.lead_pubkey),
                        join_policy = excluded.join_policy,
                        updated_at = excluded.updated_at,
                        kind = excluded.kind,
                        place_cell = excluded.place_cell,
                        circle_done_at = excluded.circle_done_at,
                        circle_community_key = excluded.circle_community_key,
                        circle_starter = excluded.circle_starter,
                        circle_starting_at = excluded.circle_starting_at
                    WHERE excluded.updated_at IS NOT NULL
                      AND (groups.updated_at IS NULL OR excluded.updated_at > groups.updated_at)`);
                for (const g of remote.groups) {
                    if (!g?.id || !g.name || !g.slug || !g.createdBy) { conflictsSkipped++; continue; }
                    const res = importGroup.run(
                        g.id, g.name, g.slug, groupDescriptionAsCopied(g.description), g.category || 'general',
                        g.createdBy, g.leadPubkey ?? null, g.joinPolicy || 'open', g.createdAt, g.updatedAt || g.createdAt,
                        g.kind === 'circle' ? 'circle' : null, g.placeCell ?? null, g.circleDoneAt ?? null, g.circleCommunityKey ?? null,
                        g.circleStarter ?? null, g.circleStartingAt ?? null,
                    );
                    if (res.changes > 0) {
                        importGroupPicture(g.id, g.avatarUrl ?? null);
                        groupChanges++;
                    }
                }
            }

            // Memberships, every status — a 'removed' row is what keeps a removal in force after failover. A row
            // no newer than a local tombstone for the same key is a leave that already happened, and must not
            // come back (a re-join is stamped after the tombstone and passes).
            // role_since (when the row took its role) decides who votes on a quiet lead. A primary older than the
            // column sends none. Its row is still the appointment this node knows when role, status and joined_at
            // are unchanged, so the known time stays; when any of them changed there, the known time belongs to an
            // earlier appointment and would backdate this one, so it is dropped and the reader takes joined_at.
            // from_epoch (the first epoch a membership holds keys from, engine/group-keys.ts) is the main server's number. A
            // main older than the column sends none: the same membership (status and joined_at unchanged) keeps the one
            // this node has; another membership gets none, and the reader falls back to the stored_at rule.
            if (remote.groupMembers) {
                const importGroupMember = db.prepare(`INSERT INTO group_members
                    (group_id, member_pubkey, role, status, joined_at, invited_by, updated_at, role_since, from_epoch)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(group_id, member_pubkey) DO UPDATE SET
                        role = excluded.role,
                        status = excluded.status,
                        joined_at = excluded.joined_at,
                        invited_by = excluded.invited_by,
                        updated_at = excluded.updated_at,
                        role_since = CASE
                            WHEN excluded.role_since IS NOT NULL THEN excluded.role_since
                            WHEN excluded.role = group_members.role AND excluded.status = group_members.status
                                 AND excluded.joined_at IS group_members.joined_at THEN group_members.role_since
                            ELSE NULL END,
                        from_epoch = CASE
                            WHEN excluded.from_epoch IS NOT NULL THEN excluded.from_epoch
                            WHEN excluded.status = group_members.status AND excluded.joined_at IS group_members.joined_at THEN group_members.from_epoch
                            ELSE NULL END
                    WHERE excluded.updated_at IS NOT NULL
                      AND (group_members.updated_at IS NULL OR excluded.updated_at > group_members.updated_at)`);
                const tombstoneAt = db.prepare(`SELECT deleted_at FROM tombstones WHERE table_name = 'group_members' AND row_key = ?`);
                for (const gm of remote.groupMembers) {
                    if (!gm?.groupId || !gm.memberPubkey) { conflictsSkipped++; continue; }
                    if (!GROUP_ROLES.has(gm.role) || !GROUP_MEMBER_STATUSES.has(gm.status)) { conflictsSkipped++; continue; }
                    const updatedAt = gm.updatedAt || new Date().toISOString();
                    const ts = tombstoneAt.get(`${gm.groupId}|${gm.memberPubkey}`) as { deleted_at: string } | undefined;
                    if (ts && ts.deleted_at >= updatedAt) {
                        conflictsSkipped++;
                        continue;
                    }
                    const res = importGroupMember.run(
                        gm.groupId, gm.memberPubkey, gm.role, gm.status, gm.joinedAt ?? null, gm.invitedBy ?? null, updatedAt,
                        gm.roleSince ?? null,
                        typeof gm.fromEpoch === 'number' && Number.isSafeInteger(gm.fromEpoch) && gm.fromEpoch >= 1 ? gm.fromEpoch : null,
                    );
                    if (res.changes > 0) groupChanges++;
                }
            }

            // The open door's record (engine/open-join.ts): who joined with which sign-in account, and which key those
            // hashes are made with (never the key: services/open-join-key.ts), so a server that takes over refuses an
            // account that already joined, and one without that key refuses every sign-in rather than guess. After the
            // members, because a row is kept only for a member this database has. A key an older main server still
            // sends (`openJoinSalt`) is not kept.
            if (remote.openJoins) writeOpenJoinRecord(remote.openJoins);
            noteMainServerOpenJoinKeyId(remote.openJoinKeyId);

            // The main server's word that its visitors' rows are marked: its marks are in this copy (each marked row is
            // stamped, so it travels), and this standby, which marks none itself, takes them as its own (db.ts
            // markExistingVisitors). Its puller then takes one whole copy, for the rows it copied before it had the
            // column (db.ts visitorMarksWantWholeCopy). A main server older than that sends nothing, and the pass is
            // left for a promotion.
            if (remote.visitorsMarked === true) noteVisitorsMarkedByMainServer();

            // The global node's place watches and its mirror of the directory (G5), so a server that takes over has every
            // member's watch and quiet day, and knows which communities the old one had already told them about
            // (engine/place-watches.ts). After the members, because a watch is kept only for a member this database has;
            // before the tombstones, which remove a watch whatever this copy says of it. A bad row is left out, never the
            // copy. A main server older than this sends neither and changes nothing here.
            if (remote.placeWatches) mergeReplicatedWatches(remote.placeWatches);
            if (remote.directoryCache) mergeReplicatedDirectory(remote.directoryCache);

            // The moderation notices kept for each member, and when they saw them (engine/kept-notices.ts), so a server
            // that takes over still shows a web member what they have not seen, and nothing they have. After the members,
            // because a notice is kept only for a member this database has; before the tombstones, which delete the ones
            // past the bounds whatever this copy says of them. A bad row is left out, never the copy. A main server
            // older than this sends none and changes nothing here.
            if (remote.moderationNotices) mergeReplicatedNotices(remote.moderationNotices);

            // Each member's block list (engine/member-blocks.ts), so a server that takes over still hides whom each member
            // blocked. After the members, because a list is kept only for a member this database has; before the
            // tombstones, which delete an unblocked row whatever this copy says of it, and keep a block made again after
            // them. A bad row is left out, never the copy. The first copy that carries lists asks this standby's puller for
            // one whole copy, for the blocks made while it ran a version without them. A main server older than this sends
            // none and changes nothing here.
            if (Array.isArray(remote.memberBlocks)) {
                mergeReplicatedBlocks(remote.memberBlocks);
                noteMemberBlocksFromMainServer();
            }

            // Requests to join (G6, engine/knocks.ts): every knock and every answer, so a server that takes over still
            // has them. After the members, because an approved row's invite is made again here only by a member this
            // database has. The main server's tidy-up clears rows (stamped, so they come in here) and deletes them
            // (`join_requests` tombstones); a row this database already has a tombstone for is not written again. A
            // main server older than this sends none and changes nothing here.
            // This copy's knock tombstones go first. The tidy-up deletes a lapsed knock 60 days after it was made, and
            // the key's next knock is a new row, so one copy can carry both (one pull, or the first after the standby
            // was down). Still here, the old row would keep the new one out of the one-open index, and then be deleted
            // itself: neither. The other tables a function merges above lose nothing this way: place_watches replaces
            // a watch on the same cell itself, and directory_cache and open_joins have no tombstones.
            const knockTombstones = tombstones.filter((ts) => ts.tableName === 'join_requests');
            applyTombstones(knockTombstones);
            if (remote.joinRequests) mergeReplicatedKnocks(remote.joinRequests, Array.isArray(remote.plainTables?.invite_codes));

            // In-flight money and governance (design G3): each plain table the copy carries, the main server's rows verbatim
            // (engine/plain-tables.ts); a whole copy deletes the rows it doesn't name, and a table's rows past its age rule go
            // by the copy's time, as the main server's go there with no tombstone. After the re-key follow above, which
            // moved this standby's rows to the new keys the main server's rows name, and before the tombstones below, which
            // leave a row the main server made again after its delete. A main server older than this sends none, and this
            // standby keeps the rows it has.
            const plain = importPlainTables(remote.plainTables, whole, remote.generatedAt ?? part?.generatedAt);
            plainChanges += plain.changes;
            conflictsSkipped += plain.skipped;
            plainTablesLeftOut.push(...plain.leftOut);
            if (plain.leftOut.length > 0) {
                console.warn(`[Sync] ${plain.leftOut.length} value(s) or row(s) of the main server's plain tables this database refuses, left out: `
                    + plain.leftOut.slice(0, 5).join(', '));
            }

            applyTombstones(tombstones.filter((ts) => ts.tableName !== 'join_requests' && ts.tableName !== 'recovery_shares'
                && !appliedBeforeRekey.has(ts)));
            putTouchTriggersBack();
        })();
    } finally {
        currentImportOrigin = null;
    }
    // A line this copy blanked (a chat's, or a poll's typed answer) is zeroed in state.db, but state.db-wal still holds it as
    // it was, on this standby as on its main server after a delete account (data-at-rest report F2, db/wal-truncate.ts):
    // emptied now the import has committed.
    if (blankedLines > 0) truncateWalAfterDelete('a copy blanked lines members wrote');

    // Updates and tombstones count, not just inserts. This was guarded on `newMembers > 0 ||
    // newPosts > 0`, which was fine when the broadcast only woke up sockets — but it now also
    // bumps the ETag version counters that let the list endpoints answer a conditional request
    // without reading the database. An import that only MODIFIED listings, or only applied
    // deletions, left both counters untouched, so every client on this node kept receiving 304
    // indefinitely and a removed listing stayed visible forever. A 304 never reads the database,
    // so nothing downstream would ever have noticed.
    // groupChanges too: the groups list answers conditional requests from its own version counter, which
    // 'state_synced' bumps — an import that only changed groups would otherwise leave it serving 304s.
    if (newMembers > 0 || newPosts > 0 || updatedMembers > 0 || updatedPosts > 0 || tombstonesApplied > 0 || groupChanges > 0 || standingChanges > 0
        || plainChanges > 0) {
        cb.broadcast({
            type: 'state_synced',
            newMembers, newPosts, updatedMembers, updatedPosts, tombstonesApplied, groupChanges, standingChanges, plainChanges,
            from: remote.nodeId,
        });
    }
    // An enterprise's floor is kept in memory (engine trust.ts getEnterpriseFloor), and its keepers, pledges and legacy
    // floor may have changed with this copy.
    if (newMembers > 0 || updatedMembers > 0 || standingChanges > 0 || tombstonesApplied > 0) clearEnterpriseFloorCache(db);

    // #134: Permanent audit trail — write one row per import with origin peer identity and change counts.
    writeSyncAuditLog({
        originPeerId: signerPeerId,
        originNodeId: remote.nodeId,
        newMembers, updatedMembers, newPosts, updatedPosts,
        newTransactions, accountChanges, marketplaceTxns,
        newMessages, tombstonesApplied, conflictsSkipped, recoverySharesImported,
    });

    return {
        newMembers,
        updatedMembers,
        newPosts,
        updatedPosts,
        newTransactions,
        accountChanges,
        marketplaceTxns,
        newMessages,
        tombstonesApplied,
        conflictsSkipped,
        recoverySharesImported,
        plainChanges,
        plainTablesLeftOut,
        valuesLeftOut,
        tablesLeftOut,
    };
}
