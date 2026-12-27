// Typed Messaging & Conversations pure database queries and types.
//
// Extracted from apps/server/src/state-engine.ts.

import type Database from 'better-sqlite3';
import { avatarUrlOf, DEAL_LINE_FIELDS, DEAL_LINE_TYPES, groupPictureUrlOf } from '@beanpool/core';
import { authorsOnly, postPhotoUrl, type OffListingPhotoShown } from './photo-url.js';
import { preparedShape } from './statements.js';

type Db = Database.Database;

export enum SystemMessageType {
    ESCROW_CREATED = 'ESCROW_CREATED',
    ESCROW_FUNDED = 'ESCROW_FUNDED',
    ESCROW_RELEASED = 'ESCROW_RELEASED',
    ESCROW_CANCELLED = 'ESCROW_CANCELLED',
    DISPUTE_OPENED = 'DISPUTE_OPENED',
    REVIEW_LEFT = 'REVIEW_LEFT',
    COMMONS_GRANT = 'COMMONS_GRANT',
    VOUCH_GRANTED = 'VOUCH_GRANTED',
    VOUCH_REVOKED = 'VOUCH_REVOKED',
    ESCROW_DISPUTE_RESOLVED = 'ESCROW_DISPUTE_RESOLVED',
    /** A standing deal's record in its chat (apps/server engine/standing-deals.ts): the node's own words, in `text`. */
    STANDING_DEAL = 'STANDING_DEAL',
    /** A bill that reached someone, in the direct chat the two already share (apps/server engine/bills.ts): its words, in `text`. */
    BILL = 'BILL'
}

export type SystemMessageTypeVal = SystemMessageType | string;

export interface TypedMessagePayload {
    /** Whole hundredths of a Bean. */
    amount_c?: number;
    postId?: string;
    actorPubkey?: string;
    buyerPubkey?: string;
    sellerPubkey?: string;
    txHash?: string;
    voucherPubkey?: string;
    targetPubkey?: string;
    creditFloor?: number;
    resolution?: string;
    authSigner?: string;
    /** Who ruled, in words a member reads ("a community admin" or the admin's callsign). */
    resolvedByName?: string;
    reason?: string;
    transactionId?: string;
    /** A standing deal's record line (STANDING_DEAL) or a bill's (BILL): what it says, as the node wrote it. */
    text?: string;
    /**
     * A per-item deal's trust line (ESCROW_FUNDED; DESIGN-per-item-price-fable.md §2.3): which way it was taken up, 'each' (a
     * number of them) or 'lot' (all of them), and how many, so the line says "3 for 900 Beans" as the push does. Only on such a
     * deal's line.
     */
    itemOption?: 'each' | 'lot';
    count?: number;
}

export interface Message {
    id: string;
    conversationId: string;
    authorPubkey: string;
    ciphertext: string;
    nonce: string;
    type: 'text' | 'image' | 'system' | string;
    systemType?: string;
    metadata?: string;
    timestamp: string;
    editedAt?: string | null;
    updatedAt?: string | null;
}

export interface Conversation {
    id: string;
    /**
     * 'dm' (end-to-end encrypted), or a node-readable thread owned by something else: 'group_thread' (a Commons
     * group, id = group id), 'event_thread' (id = event post id), 'enterprise_thread' (id = enterprise pubkey).
     */
    type: 'dm' | 'group_thread' | 'event_thread' | 'enterprise_thread' | string;
    postId?: string;
    postTitle?: string;
    postStatus?: string;
    postPhoto?: string | null;
    lastMsgType?: string;
    lastSysType?: string;
    /**
     * A deal's newest line's data, as far as core's dealChatLine reads it (the figure, the two sides' keys, a ruling), so a
     * list says of it what the chat says: a free deal's line carries amount_c 0. Absent when the newest line is no deal's.
     * Set by the list (getConversationsByMember) only.
     */
    lastSysData?: Record<string, unknown>;
    name?: string | null;
    createdBy: string;
    createdAt: string;
    /**
     * When the chat's newest line was written, null while it has none: what both apps order the chat list by, newest first
     * (core chat-list-order.ts; Marty, 16 Nov 2026). Set by the list (getConversationsByMember) only.
     */
    lastMessageAt?: string | null;
    participants: string[];
    peerCallsign?: string;
    peerAvatar?: string | null;
    /**
     * A group chat's (group_thread) own picture, by its URL (groupPictureUrlOf, never the picture), null for a group that
     * has none; with its category, whose emblem an app draws for none. Absent on every other kind of chat.
     */
    avatarUrl?: string | null;
    category?: string | null;
    /** A group chat's groups.kind ('circle'), when it has one: its name is shown in the reader's language (core's groupNameShown). */
    groupKind?: string | null;
    peerLastReadAt?: string | null;
    myLastReadAt?: string | null;
    readCursors?: { publicKey: string; lastReadAt: string | null }[];
}

function selectInChunks<T = any>(db: Db, ids: string[], queryBuilder: (placeholders: string) => string, chunkSize = 500): T[] {
    if (ids.length === 0) return [];
    const results: T[] = [];
    for (let i = 0; i < ids.length; i += chunkSize) {
        const chunk = ids.slice(i, i + chunkSize);
        const placeholders = chunk.map(() => '?').join(',');
        const rows = preparedShape(db, queryBuilder(placeholders)).all(...chunk) as T[];
        results.push(...rows);
    }
    return results;
}

/** The fields of a deal line's data a list's words read (core DEAL_LINE_FIELDS, and who a cancel went back to). */
function dealLineData(metadata: string): Record<string, unknown> {
    try {
        const all = JSON.parse(metadata) as Record<string, unknown>;
        return Object.fromEntries([...DEAL_LINE_FIELDS, 'buyerPubkey'].filter(key => all?.[key] !== undefined).map(key => [key, all[key]]));
    } catch {
        return {};
    }
}

export function getConversationsByMember(db: Db, pubkey: string, offPhotoShown: OffListingPhotoShown = authorsOnly(pubkey)): Conversation[] {
    const rows = preparedShape(db, `
        SELECT c.*,
        CASE WHEN c.post_id IS NOT NULL AND p.id IS NULL THEN '(deleted post)' ELSE p.title END as post_title,
        COALESCE(
            (SELECT mt2.status FROM marketplace_transactions mt2
             WHERE mt2.post_id = c.post_id
               AND mt2.buyer_pubkey IN (SELECT public_key FROM conversation_participants WHERE conversation_id = c.id)
               AND mt2.seller_pubkey IN (SELECT public_key FROM conversation_participants WHERE conversation_id = c.id)
             ORDER BY mt2.created_at DESC LIMIT 1),
            p.status,
            CASE WHEN c.post_id IS NOT NULL THEN 'cancelled' ELSE 'active' END
        ) as post_status,
        m.type as last_msg_type, m.system_type as last_sys_type, m.timestamp as last_msg_time,
        CASE WHEN m.system_type IN (${DEAL_LINE_TYPES.map(type => `'${type}'`).join(', ')}) THEN m.metadata END as last_deal_data,
        g.id as group_row_id, g.avatar_ref as group_avatar_ref, g.category as group_category, g.kind as group_kind
        FROM conversations c
        JOIN conversation_participants cp ON c.id = cp.conversation_id
        LEFT JOIN posts p ON c.post_id = p.id
        LEFT JOIN groups g ON c.type = 'group_thread' AND g.id = c.id
        LEFT JOIN messages m ON m.rowid = (
            SELECT MAX(rowid) FROM messages WHERE conversation_id = c.id
        )
        WHERE cp.public_key = ? AND c.type != 'enterprise_thread'
        ORDER BY (m.rowid IS NULL) ASC, m.rowid DESC, c.created_at DESC
    `).all(pubkey) as any[];

    const conversationIds = rows.map(r => r.id);
    const participantsByConv = new Map<string, string[]>();
    const peerLastReadByConv = new Map<string, string | null>();
    const myLastReadByConv = new Map<string, string | null>();
    const allPeerPubkeys = new Set<string>();

    if (conversationIds.length > 0) {
        const allParts = selectInChunks(db, conversationIds, ph => `SELECT conversation_id, public_key, last_read_at FROM conversation_participants WHERE conversation_id IN (${ph})`);

        for (const part of allParts) {
            if (!participantsByConv.has(part.conversation_id)) {
                participantsByConv.set(part.conversation_id, []);
            }
            participantsByConv.get(part.conversation_id)!.push(part.public_key);
            if (part.public_key !== pubkey) {
                allPeerPubkeys.add(part.public_key);
                peerLastReadByConv.set(part.conversation_id, part.last_read_at || null);
            } else {
                myLastReadByConv.set(part.conversation_id, part.last_read_at || null);
            }
        }
    }

    const membersByPubkey = new Map<string, any>();
    if (allPeerPubkeys.size > 0) {
        const pubkeysArray = Array.from(allPeerPubkeys);
        const allMembers = selectInChunks(db, pubkeysArray, ph => `SELECT public_key, callsign, avatar_ref FROM members WHERE public_key IN (${ph})`);

        for (const member of allMembers) {
            membersByPubkey.set(member.public_key, member);
        }
    }

    // A chat about a listing shows the listing's first photo, by the URL its listing's photos carry (photo-url.ts: keyed
    // where they are), and only for a listing this member can see (getPosts' audience rule, hidden by reports included):
    // a chat can outlast their place in a group. It read a `posts.photos` column no schema has, so it threw whenever a
    // chat had a listing; every chat is written with none today (createConversation), so none has shown one. A listing
    // taken off (`active` not 1) shows none to a member the photo route answers 404 (offPhotoShown, the server's rule).
    const postIds = Array.from(new Set(rows.map(r => r.post_id).filter(id => id != null)));
    const postPhotosById = new Map<string, string | null>();
    for (let i = 0; i < postIds.length; i += 500) {
        const chunk = postIds.slice(i, i + 500);
        const firstPhotos = db.prepare(`
            SELECT pp.post_id, pp.order_num, pp.updated_at, p.audience_scope, p.author_pubkey, COALESCE(p.active, 0) = 1 AS live
              FROM post_photos pp JOIN posts p ON p.id = pp.post_id
             WHERE pp.post_id IN (${chunk.map(() => '?').join(',')})
               AND pp.order_num = (SELECT MIN(first.order_num) FROM post_photos first WHERE first.post_id = pp.post_id)
               AND ((p.audience_scope IS NULL OR p.audience_scope = 'public')
                    OR p.author_pubkey = ?
                    OR (p.audience_scope = 'group' AND p.target_group_id IN (SELECT group_id FROM group_members WHERE member_pubkey = ? AND status = 'active'))
                    OR (p.audience_scope = 'direct' AND (p.target_pubkey = ? OR p.assigned_to = ?)))
               AND (p.hidden_by_reports_at IS NULL OR p.author_pubkey = ?)
        `).all(...chunk, pubkey, pubkey, pubkey, pubkey, pubkey) as { post_id: string; order_num: number; updated_at: string | null; audience_scope: string | null; author_pubkey: string; live: number }[];
        for (const ph of firstPhotos) {
            if (!ph.live && !offPhotoShown(ph.post_id, ph.author_pubkey)) continue;
            postPhotosById.set(ph.post_id, postPhotoUrl(ph.post_id, ph.order_num, ph.updated_at, ph.audience_scope));
        }
    }

    return rows.map(r => {
        const parts = participantsByConv.get(r.id) || [];
        const peerPubkey = parts.find(p => p !== pubkey);
        let peerCallsign: string | undefined;
        let peerAvatar: string | null = null;
        if (peerPubkey) {
            const peerMember = membersByPubkey.get(peerPubkey);
            if (peerMember) {
                peerCallsign = peerMember.callsign;
                peerAvatar = avatarUrlOf(peerMember.public_key, peerMember.avatar_ref);
            }
        }

        const postPhoto = r.post_id ? (postPhotosById.get(r.post_id) || null) : null;

        return {
            id: r.id,
            type: r.type,
            postId: r.post_id,
            postTitle: r.post_title,
            postStatus: r.post_status,
            postPhoto,
            lastMsgType: r.last_msg_type,
            lastSysType: r.last_sys_type,
            ...(r.last_deal_data ? { lastSysData: dealLineData(r.last_deal_data) } : {}),
            name: r.name,
            createdBy: r.created_by,
            createdAt: r.created_at,
            lastMessageAt: r.last_msg_time ?? null,
            participants: parts,
            peerCallsign,
            peerAvatar,
            // A group chat is the group's: its own picture, not one member's face (Pictures S4).
            ...(r.type === 'group_thread' && r.group_row_id
                ? { avatarUrl: groupPictureUrlOf(r.group_row_id, r.group_avatar_ref), category: r.group_category ?? null, ...(r.group_kind ? { groupKind: r.group_kind } : {}) }
                : {}),
            peerLastReadAt: peerLastReadByConv.get(r.id) || null,
            myLastReadAt: myLastReadByConv.get(r.id) || null,
        };
    });
}

export function getConversationMessages(db: Db, conversationId: string, limit = 50, offset = 0): Message[] {
    const rows = db.prepare(`SELECT * FROM messages WHERE conversation_id=? ORDER BY rowid DESC LIMIT ? OFFSET ?`).all(conversationId, limit, offset) as any[];
    return rows.reverse().map(r => ({
        id: r.id,
        conversationId: r.conversation_id,
        authorPubkey: r.author_pubkey,
        ciphertext: r.ciphertext,
        nonce: r.nonce,
        type: r.type,
        systemType: r.system_type,
        metadata: r.metadata,
        timestamp: r.timestamp,
        editedAt: r.edited_at,
        updatedAt: r.updated_at || null
    }));
}

export function getConversation(db: Db, id: string): Conversation | undefined {
    const c = db.prepare(`
        SELECT c.*, p.title as post_title,
        COALESCE(
            (SELECT mt2.status FROM marketplace_transactions mt2
             WHERE mt2.post_id = c.post_id
               AND mt2.buyer_pubkey IN (SELECT public_key FROM conversation_participants WHERE conversation_id = c.id)
               AND mt2.seller_pubkey IN (SELECT public_key FROM conversation_participants WHERE conversation_id = c.id)
             ORDER BY mt2.created_at DESC LIMIT 1),
            p.status,
            'active'
        ) as post_status
        FROM conversations c 
        LEFT JOIN posts p ON c.post_id = p.id 
        WHERE c.id=?
    `).get(id) as any;
    if (!c) return undefined;
    const parts = db.prepare("SELECT public_key, last_read_at FROM conversation_participants WHERE conversation_id=?").all(id) as any[];
    return {
        id: c.id,
        type: c.type,
        postId: c.post_id,
        postTitle: c.post_title,
        postStatus: c.post_status,
        name: c.name,
        createdBy: c.created_by,
        createdAt: c.created_at,
        participants: parts.map(p => p.public_key),
        // A DM's two read cursors are its read ticks. A group's, an event's or an enterprise's would be every member's key
        // and when each last opened the chat — for an event, the Going list the post keeps from all but its hosts — and
        // no app shows them (FABLE-sec-events-chat F2, 2026-10-01): served for a DM only.
        ...(c.type === 'dm' ? { readCursors: parts.map(p => ({ publicKey: p.public_key, lastReadAt: p.last_read_at || null })) } : {}),
    } as any;
}

import { QUIET_SYSTEM_TYPES, COUNTS_AS_UNREAD_SQL, countsAsUnreadSql } from '@beanpool/core';
export { QUIET_SYSTEM_TYPES, COUNTS_AS_UNREAD_SQL, countsAsUnreadSql };

export function getUnreadCounts(db: Db, pubkey: string): Record<string, number> {
    const rows = db.prepare(`
        SELECT cp.conversation_id, 
               (SELECT COUNT(*) FROM messages m 
                WHERE m.conversation_id = cp.conversation_id 
                  AND m.author_pubkey != ? 
                  AND (cp.last_read_at IS NULL OR m.timestamp > cp.last_read_at)
                  AND ${COUNTS_AS_UNREAD_SQL}
               ) as unread_count
        FROM conversation_participants cp
        JOIN conversations c ON cp.conversation_id = c.id
        WHERE cp.public_key = ? AND c.type != 'enterprise_thread'
    `).all(pubkey, pubkey, pubkey) as any[];

    const counts: Record<string, number> = {};
    for (const r of rows) if (r.unread_count > 0) counts[r.conversation_id] = r.unread_count;
    return counts;
}
