// Stateful mutations for Marketplace Posts.
//
// Extracted from apps/server/src/state-engine.ts.

import { photoFocusList, storedPhotoFocus, type PhotoFocus } from '@beanpool/core';
import { POLL_DAYS_DEFAULT, isLongPollDays, pollDaysAllowed, formatHundredths, isSyntheticAccount, cleanPollOtherWords, pollIsSealed, pollOtherOption, POLL_BALLOT_SEALED, POLL_OTHER_WORDS_MAX, isBeanAmount, isLendablePriceType, POST_ID_TAKEN_CODE, postRulesFor, parseReachPeers, storedFreeTags, storedPostTags, type PostReach, type AudienceScope, type PushNoticeKind, word, wordsFor, FORUM_LIMITS } from '@beanpool/core';
import { db, writeTombstone, deletePlainRows, afterTransactionCommit, idNamesMoney, memberHasPhoto } from '../db/db.js';
import { pollLineReportWaitsSql, takeBackPollLine } from './poll-other.js';
import { getNodeRole, assertPlainTablesWritable } from '../config/node-role.js';
import { recordActivity } from '../db/activity-feed-db.js';
import crypto from 'node:crypto';
import { bumpPostsVersion } from './versions.js';
import { ensureEventThread, syncEventThreadMembership, eventUnknownTo, loadEventForThread, writeEventOpenedLine, broadcastEventThreadMessage, type EventThreadMessage } from './event-thread.js';
import { assertNotMuted } from './auto-moderation.js';
import { pollVoterNewOrWords } from './probation.js';
import { assertNodeMember } from './members.js';
import { postOutOfSight, marketplacePostOutOfSight, postInSightSql } from './post-sight.js';
import { photoRefusalError, photosRefusal } from './avatar.js';
import { getImageStore, isKeySafeId, postPhotoKey } from '../storage/image-store.js';
import { hasBlocked } from './member-blocks.js';
import { CIRCLE_CLOSED_BY } from './place-circles.js';
import { zoneOfPin } from './event-zone.js';
import { seriesOnCreate, seriesOnEdit, moveOccurrence, stampUndatedRsvps, RSVP_IS_CURRENT, rollDueSeries } from './event-series-roll.js';
import { readMemberArea } from './member-area.js';
import { getProfileSwitches, profileLimits } from '../config/node-profile.js';
import { nudgeOrphanSweep } from './storage-health.js';
import { deleteStoredObjects, photoDataOf, storeUploadedPhotoColumns, type PhotoColumns } from '../storage/image-columns.js';
import { assertMayStorePhotoBytes, incomingPhotosBytes, recordStoredPhotoBytes } from './photo-upload-budget.js';
import { assertFreeTags, assertLendFields, assertPostTags, type LendFieldsIn } from './post-fields.js';
import { noteFreeTagsSeen } from './free-tags.js';
import { itemColumnsOnCreate, itemColumnsOnEdit, writeItemCount } from './per-item.js';
import { ownerAdminLimit } from './owner-admin-limit.js';
import { isNodeAdmin } from './node-roles.js';
import { assertPollStartRoom } from './poll-week.js';
import { assertNeedAllowed } from './credit-unlock.js';
import { offerOpened, offerOpeners, type OfferOpened } from './credit-unlock-tell.js';
import { forumHeldPollSql, forumPollSection, forumSectionOpenPolls } from './forum-sections.js';
import { copyRsvpRefusal, type CopyColumns } from './event-copy.js';
import { postSearchKeywords } from './search-keywords.js';
import { assertShopForPost, assertShopOpenForResume, forgetPausedPost, shopOnEdit } from './shops.js';
import { endStandingDealsOnRemovedListing, stopStandingDealsOnListing, tellStanding, type StandingNotice } from './standing-deals.js';
import type { KeptNoticePushOptions } from './kept-notices.js';
import {
    canonicalZone,
    parseRepeatPattern,
    zonedToInstant,
    instantToLocal,
    type ZonedInstant,
    getMember,
    getPosts,
    readsAsMember,
    isVisitorKey,
    withoutPollVoters,
    validatePostPhotos,
    isEventHost,
    convenorHostPaused,
    CONVENOR_POWERS_PAUSED,
    EVENT_READABLE_AFTER_END_MS,
    publicBroadcastPost,
    type MarketplacePost,
    type PollOption,
    type EventRsvpStatus,
    unauthorized,
} from '@beanpool/engine';
// A refusal with values in it, in English as a template literal wrote it, its sentence marked for the way out to find
// again in the member's language (member-words.ts).
const { t: tr } = wordsFor('en');

type BroadcastFn = (event: any, recipients?: string[], opts?: { listingParties?: string[] }) => void;

/**
 * Both sides of a listing's open deals (asked for, or taken and not yet done). A removal closes those deals before its
 * `post_removed` goes out, so it names them to the broadcast, which then reaches them wherever they are on a node that
 * syncs listings by area (state-engine.ts listingReach). Read before the removal's transaction.
 */
function openDealSides(postId: string): string[] {
    const rows = db.prepare("SELECT buyer_pubkey, seller_pubkey FROM marketplace_transactions WHERE post_id = ? AND status IN ('requested', 'pending')")
        .all(postId) as { buyer_pubkey: string; seller_pubkey: string }[];
    return [...new Set(rows.flatMap(r => [r.buyer_pubkey, r.seller_pubkey]))];
}

/**
 * A listing with a keeper's wage owed on it (deferred_wage_claims, pending): taking it down cancels the claim, a row a
 * standby never writes (config/node-role.ts assertPlainTablesWritable), so there it is refused before anything is written.
 */
export function assertPostWagesWritable(postId: string): void {
    if (getNodeRole() !== 'backup') return;
    if (db.prepare("SELECT 1 FROM deferred_wage_claims WHERE post_id = ? AND status = 'pending' LIMIT 1").get(postId)) assertPlainTablesWritable();
}

/**
 * The post as the member who acted gets it back in the route's response. Each write below reads its post WITH the
 * voters of an open-vote poll (an anonymous poll never carries them, getPosts), because the broadcast goes to member
 * sockets (deliverBroadcast takes them off for any other socket); the one
 * who acted keeps them only if they read as a member of this node (readsAsMember) — a pruned author can still sign a
 * close, and a suspended one or a visitor can still vote, close or edit.
 */
function forActor(post: MarketplacePost, actorPubkey: string | undefined): MarketplacePost {
    return readsAsMember(db, actorPubkey) ? post : withoutPollVoters(post);
}

/**
 * Put a post's photo bytes in the image store and return the columns for each row (storage design §7).
 *
 * Done BEFORE the enclosing `db.transaction` opens, not inside it: a `put` is a file write, and the
 * transaction should hold its write lock for as little as possible on a 1 vCPU node. The cost is that a
 * transaction which then rolls back leaves objects nothing points at — harmless (the content-addressed key
 * is re-used verbatim on the retry) and swept up by the storage-health orphan pass. The opposite order
 * would be the unsafe one: a committed row pointing at bytes that were never written.
 *
 * Every photo is written without its metadata (G9a-3). A photo an edit hands back unchanged re-stores as the
 * same object when it carries none — every photo stored since stripping began — and as its stripped copy, under
 * a new key, when it was stored before: the author re-saving their post's photos is a write like any other.
 *
 * The photo route serves the stored bytes under the type the data URL declared, without looking at them, and
 * `validatePostPhotos` reads only that declared type. So the bytes themselves must be a JPEG, PNG, WebP or GIF,
 * the formats the strip knows: a HEIC labelled image/jpeg would otherwise be stored and served with its GPS.
 * Checked before the first put, so a refused edit writes nothing. Both apps send JPEGs.
 */
function storedPhotoColumns(postId: string, photos: string[], authorPublicKey?: string, photoUploadBytes?: number): PhotoColumns[] {
    const refusal = photosRefusal(photos);
    if (refusal) throw photoRefusalError(refusal, POST_PHOTO_FORMAT_ERROR);
    const incomingBytes = authorPublicKey ? (photoUploadBytes !== undefined ? photoUploadBytes : incomingPhotosBytes(photos)) : 0;
    if (authorPublicKey && incomingBytes > 0) {
        assertMayStorePhotoBytes(authorPublicKey, incomingBytes);
    }
    const store = getImageStore();
    const columns = photos.map((p, idx) =>
        storeUploadedPhotoColumns(store, s => postPhotoKey(postId, idx, s.sha256, s.mime), p));
    if (authorPublicKey && incomingBytes > 0) {
        recordStoredPhotoBytes(authorPublicKey, incomingBytes);
    }
    return columns;
}

/**
 * A post's photos become `next`, in that order, stamped `now`: the one way a post's photos change after it is made, for a
 * listing's edit (updatePost) and for a page of Local knowledge whose owner or admin takes a picture off (engine/knowledge.ts
 * editKnowledge, DESIGN-learn-web-pictures-fable.md §9 slice 3). Inside the caller's transaction; the columns are stored
 * already (storedPhotoColumns, or the rows the post holds now).
 *
 * Tombstones before caches (storage design §7): the row goes inside the transaction and the object only after it commits, so
 * the serving route, which reads the row first, can never answer from an object whose row has gone. The keys `next` holds
 * are excluded: an unchanged photo re-stores to the same content-addressed key (or is the very row kept), and deleting it here
 * would delete the object the row about to be written points at. deleteStoredObjects also keeps an object any other row names.
 */
export function writePostPhotoRows(id: string, next: readonly PhotoColumns[], now: string): void {
    const keeping = new Set(next.map(c => c.storage_key).filter(Boolean) as string[]);
    const doomed = (db.prepare(`SELECT storage_key FROM post_photos WHERE post_id = ? AND storage_key IS NOT NULL`).all(id) as any[])
        .map(r => r.storage_key as string)
        .filter(k => !keeping.has(k));
    // A slot the new set doesn't fill is deleted for good, so a standby is told (its import writes only the slots a copy
    // names): without the tombstone a photo taken off a listing stayed there on the standby, and on the listing after a
    // take-over. The slots refilled below are written again, stamped after it.
    const dropped = db.prepare(`SELECT order_num FROM post_photos WHERE post_id = ? AND order_num >= ?`).all(id, next.length) as { order_num: number }[];
    db.prepare(`DELETE FROM post_photos WHERE post_id = ?`).run(id);
    for (const d of dropped) writeTombstone('post_photos', `${id}|${d.order_num}`);
    const insertPhoto = db.prepare(
        `INSERT INTO post_photos (post_id, photo_data, order_num, updated_at, storage_key, sha256, bytes, mime)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    next.forEach((c, idx) => insertPhoto.run(id, c.photo_data, idx, now, c.storage_key, c.sha256, c.bytes, c.mime));
    if (doomed.length > 0) afterTransactionCommit(() => deleteStoredObjects(db, doomed));
}

export const POST_PHOTO_FORMAT_ERROR = word('Each photo must be a JPEG, PNG or WebP image');

/**
 * `posts.photo_focus` after an edit, or `undefined` to leave it as it is. An edit that sends `photoFocus` sets it, for the
 * photos the post will have (held as on a create). One that changes the photos without it (an app from before focus points)
 * keeps each photo's focus with that photo: a photo handed back unchanged (`keptFrom`, its old slot) keeps its own, a new one
 * has none. One that names neither leaves it.
 */
export function photoFocusOnEdit(
    existing: ReadonlyArray<PhotoFocus | null> | null,
    sent: unknown,
    keptFrom: ReadonlyArray<number | null> | null,
    photoCount: number,
): string | null | undefined {
    const count = Math.min(photoCount, 5);
    if (sent !== undefined) return storedPhotoFocus(photoFocusList(sent, count));
    if (!keptFrom) return undefined;
    const carried = keptFrom.slice(0, count).map((slot) => (slot === null ? null : existing?.[slot] ?? null));
    return storedPhotoFocus(carried);
}

export const POST_ID_TAKEN_ERROR = 'A new post needs an id nothing else has. Send it without one and this community makes one.';
export const POST_ID_SHAPE_ERROR = 'A post id is up to 128 lowercase letters, digits, dots, dashes and underscores. Send it without one and this community makes one.';
const HOLIDAY_MODE_ERROR = 'HOLIDAY_MODE: turn off holiday mode in Settings before trading.';

/**
 * The actor of a post, an RSVP or a poll vote has a member's row here. A visitor's row (members.is_visitor) is refused in
 * the same words as a key with no row: it posts, RSVPs and votes on nothing.
 */
function assertMemberActive(publicKey: string): void {
    if (isSyntheticAccount(publicKey)) return;
    const member = db.prepare("SELECT status, is_visitor FROM members WHERE public_key = ?").get(publicKey) as any;
    if (!member || member.is_visitor) throw new Error(word('Member not found'));
    if (member.status === 'disabled') throw new Error(word('Account is disabled'));
    if (member.status === 'pruned') throw new Error(word('Account has been pruned'));
    if (member.status === 'completed') throw new Error(word('Enterprise has wound up — account closed'));
}

/** A name, and a face where the community asks for one, before a member posts: a suggestion for Learn too (engine/knowledge-drafts.ts). */
export function assertProfileComplete(publicKey: string): void {
    const member = db.prepare("SELECT callsign FROM members WHERE public_key = ?").get(publicKey) as any;
    if (!member) return;
    // An avatar the node serves (@beanpool/core avatarRefOf): never this node's own /api/avatar/ URL sent back, which
    // holds no photo at all. Counting that as "has a photo" kept the gate open on a photo nobody could see, and the
    // phone's self-heal never got the signal to republish the real one. Held either way: moved (the row's reference) or
    // still inline while a stopped move leaves the old column (db.ts memberHasPhoto, #1482). A node with Beans off (the
    // global node) asks for no photo: a stranger posts, polls and makes an event without showing a face (S6, 14 Oct).
    if (postRulesFor(getProfileSwitches().beans).profilePhoto && !memberHasPhoto(publicKey)) {
        throw new Error('Please set a profile photo before using the marketplace. Tap your profile to add one.');
    }
    if (!member.callsign || member.callsign.trim().length < 2) {
        throw new Error(word('Please set a display name before using the marketplace.'));
    }
}

function isOnHoliday(publicKey: string): boolean {
    const row = db.prepare("SELECT pref_value FROM member_preferences WHERE public_key = ? AND pref_key = 'holiday_mode'").get(publicKey) as any;
    return row?.pref_value === 'true';
}

function assertNotOnHoliday(publicKey: string): void {
    if (isOnHoliday(publicKey)) throw new Error(HOLIDAY_MODE_ERROR);
}

function assertEnterpriseCanPost(publicKey: string): void {
    const member = db.prepare("SELECT is_treasury, paused, status FROM members WHERE public_key = ?").get(publicKey) as any;
    if (member?.is_treasury) {
        if (member.paused === 1) throw new Error(word('Enterprise is paused — cannot post offers or needs while paused'));
        if (member.status === 'winding_up') throw new Error(word('Enterprise is winding up — no new listings allowed'));
        if (member.status === 'completed') throw new Error(word('Enterprise has wound up — trading closed'));
    }
}

/**
 * Turn whatever a client sent for reach into the two columns, fail-closed (#143 step 4).
 *
 * FAIL-CLOSED MEANS 'local' HERE. Everything unrecognised — a typo, a number, a reach the client invented,
 * `reach: 'peers'` with an empty list — becomes a listing that stays home. The alternative, throwing, would
 * turn a client bug into a member unable to post at all; and the alternative default, letting it travel, would
 * export a listing whose author asked for something we did not understand.
 *
 * `reach: 'peers'` with NO usable peer ids collapses to 'local' rather than being stored as a 'peers' row with
 * an empty list. Both behave identically today, but the collapsed form cannot later be misread as "named peers,
 * we just lost the names" — and it keeps the partial index (which excludes 'local') free of rows that can never
 * be served.
 */
/** The reach currently stored for a post, for an update that changes only the peer list. */
function existingReach(id: string): PostReach {
    const row = db.prepare('SELECT reach FROM posts WHERE id = ?').get(id) as any;
    return (row?.reach ?? 'local') as PostReach;
}

/** The peer list currently stored, for an update that changes only the reach. */
function existingReachPeers(id: string): string[] {
    const row = db.prepare('SELECT reach_peers FROM posts WHERE id = ?').get(id) as any;
    return parseReachPeers(row?.reach_peers);
}

// ===================== EVENTS (docs/events-on-the-map.md) =====================

export const EVENT_DEFAULT_DURATION_MS = 2 * 60 * 60 * 1000;
export const EVENT_PLACE_NAME_MAX = 80;
export const EVENT_PRIVATE_NOTE_MAX = 1000;
export const EVENT_UPCOMING_CAP = 5;

/**
 * Change and cancel notifications (docs/events-on-the-map.md §2.2, decision 10, slice 5).
 *
 * A change of time or place, and a cancellation, push to everyone marked `going` — never to Interested, and
 * never for a title, description, photo or note edit. The push goes out on the EXISTING `marketplace`
 * category (decision 27): every app already in the store has that Android channel and the
 * `notify_marketplace` preference, so a phone needs no update to hear that an event it is going to has moved
 * or is off. A dedicated Events channel is a later slice.
 *
 * The dispatcher is passed in rather than imported: state-engine.ts imports this module, so importing it
 * back would be a cycle. It is optional so the engine keeps working headless (sync import, tests).
 */
type PushFn = (
    targetPubkeys: string[],
    actorPubkey: string,
    title: string,
    body: string,
    data: Record<string, any>,
    categoryId: 'chat' | 'marketplace' | 'escrow' | 'recovery',
    kind: PushNoticeKind,
    rehearsal?: boolean,
    options?: KeptNoticePushOptions,
) => void;

export const EVENT_PUSH_CATEGORY = 'marketplace' as const;
export const EVENT_UPDATED_PUSH_TITLE = 'Event changed';
export const EVENT_CANCELLED_PUSH_TITLE = 'Event cancelled';

export function eventPushBody(kind: 'updated' | 'cancelled', eventTitle: string): string {
    const name = (eventTitle || 'An event').trim() || 'An event';
    return kind === 'cancelled'
        ? `${name} is not going ahead.`
        : `${name} has a new time or place.`;
}

/**
 * Everyone marked Going for the event's current date (a repeating event's regulars for last week are not; engine/event-series-roll.ts)
 * who can still see the event. Interested is deliberately not notified (decision 10). A member
 * removed from the event's group, or who left it or was banned, keeps their RSVP, and is told nothing of the event
 * (engine/event-thread.ts canReadEventThread).
 */
export function eventGoingPubkeys(postId: string): string[] {
    return (db.prepare(`
        SELECT r.member_pubkey FROM event_rsvps r JOIN posts p ON p.id = r.post_id
         WHERE r.post_id = ? AND r.status = 'going' AND ${RSVP_IS_CURRENT('r', 'p')} AND ${postInSightSql('p', 'r.member_pubkey')}
    `).all(postId) as any[]).map(r => r.member_pubkey as string);
}

/**
 * Fire-and-forget: a push failure must never fail the edit or the cancellation that caused it. The
 * dispatcher drops the actor itself, so a host who is also Going does not notify themselves.
 *
 * A visitor's row (members.is_visitor) is left out, whatever RSVP it holds from before visitors were refused one: it
 * reads the event as a key with no row does, its /ws socket gets no event update, and its push token gets what is sent
 * to it, its messages and Beans.
 */
function notifyEventChange(
    push: PushFn | undefined,
    kind: 'updated' | 'cancelled',
    postId: string,
    eventTitle: string,
    actorPubkey: string,
): void {
    if (!push) return;
    try {
        const going = eventGoingPubkeys(postId).filter(pk => !isVisitorKey(db, pk));
        if (going.length === 0) return;
        push(
            going,
            actorPubkey,
            kind === 'cancelled' ? EVENT_CANCELLED_PUSH_TITLE : EVENT_UPDATED_PUSH_TITLE,
            eventPushBody(kind, eventTitle),
            { screen: 'post', postId },
            EVENT_PUSH_CATEGORY,
            'event.update',
        );
    } catch (e) {
        console.warn('[Events] change notification not sent:', e);
    }
}

function parseEventTime(raw: unknown, label: string): string {
    const ms = typeof raw === 'string' || typeof raw === 'number' ? new Date(raw).getTime() : NaN;
    // A year past 9999 is written "+010000-…", which sorts before every real date where the times are compared as text
    // (the feed's and the scrub's SQL): hidden at once and scrubbed at the next tick as ended a month ago.
    if (!Number.isFinite(ms) || ms < 0 || ms > Date.UTC(9999, 11, 31, 23, 59, 59, 999)) throw new Error(`${label} must be a valid date and time`);
    return new Date(ms).toISOString();
}

function cleanPlaceName(raw: unknown): string | null {
    if (raw == null) return null;
    if (typeof raw !== 'string') throw new Error('Place name must be text');
    const v = raw.trim();
    if (v.length > EVENT_PLACE_NAME_MAX) throw new Error(tr('Place name must be {n} characters or fewer', { n: EVENT_PLACE_NAME_MAX }));
    return v || null;
}

/** The host's choice, 1 or 0; null when the request made none (the caller decides what that means). */
function hostLetsInOf(raw: unknown): number | null {
    return raw === true ? 1 : raw === false ? 0 : null;
}

function cleanPrivateNote(raw: unknown): string | null {
    if (raw == null) return null;
    if (typeof raw !== 'string') throw new Error('The note for people going must be text');
    const v = raw.trim();
    if (v.length > EVENT_PRIVATE_NOTE_MAX) throw new Error(tr('The note for people going must be {n} characters or fewer', { n: EVENT_PRIVATE_NOTE_MAX }));
    return v || null;
}

function assertEventPin(lat: unknown, lng: unknown): void {
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        throw new Error(word('An event needs a place on the map'));
    }
}

/** The end an event gets: the given one (after the start), or start + 2 hours when none is given. */
function resolveEventEnd(startIso: string, rawEnd: unknown): string {
    if (rawEnd == null || rawEnd === '') {
        return new Date(Date.parse(startIso) + EVENT_DEFAULT_DURATION_MS).toISOString();
    }
    const endIso = parseEventTime(rawEnd, 'End time');
    if (Date.parse(endIso) <= Date.parse(startIso)) throw new Error(word('An event must end after it starts'));
    return endIso;
}

/** What a refused zone says, on the form under the picker (DESIGN-event-times §2). */
export const EVENT_ZONE_REFUSED = 'Pick a time zone from the list';
export const EVENT_LINK_MAX = 500;

/** A zone the app sent: the node's spelling of it, or refused. Absent (undefined, null, '') is null. */
function cleanEventTz(raw: unknown): string | null {
    if (raw == null || raw === '') return null;
    const tz = canonicalZone(raw);
    if (!tz) throw new Error(EVENT_ZONE_REFUSED);
    return tz;
}

/**
 * An online event's join link: http(s) only, with no user name or password in it (`https://zoom.us@evil.example` goes to
 * evil.example), ≤ 500 characters, stored as the URL parser writes it (`a b` → `a%20b`). Blank is none.
 */
function cleanEventLink(raw: unknown): string | null {
    if (raw == null) return null;
    if (typeof raw !== 'string') throw new Error('The link to join must be text');
    const v = raw.trim();
    if (!v) return null;
    if (v.length > EVENT_LINK_MAX) throw new Error(tr('The link to join must be {n} characters or fewer', { n: EVENT_LINK_MAX }));
    let url: URL | null = null;
    try { url = new URL(v); } catch { url = null; }
    if (!url || !/^https?:$/.test(url.protocol) || !/^https?:\/\//i.test(v)) throw new Error(word('The link to join must start with https:// or http://'));
    if (url.username || url.password) throw new Error(word('The link to join must not hold a user name or password'));
    if (url.href.length > EVENT_LINK_MAX) throw new Error(tr('The link to join must be {n} characters or fewer', { n: EVENT_LINK_MAX }));
    return url.href;
}

/** A clock the app sent, resolved in the zone, or refused in words the form shows. */
function instantOfClock(raw: unknown, tz: string, label: string): ZonedInstant {
    const resolved = typeof raw === 'string' ? zonedToInstant(raw, tz) : null;
    if (!resolved) throw new Error(`${label} must be a valid date and time`);
    return resolved;
}

/** Whether a body names a clock: an absent or blank one leaves the instant (an old client's body) or the stored clock to decide. */
function clockSent(raw: unknown): boolean {
    return raw != null && raw !== '';
}

/** A clock the node could not keep as typed (DESIGN-event-times §3, §7): a gap moved it forward; an overlap took the earlier. */
export interface EventClockAdjustment {
    kind: 'gap' | 'overlap';
    /** The clock the host set. */
    asked: string;
    /** The clock saved: forward past a gap; for an overlap the same clock, at the earlier of its two instants. */
    saved: string;
}

/**
 * What create and edit answer next to the post, never on it (a post is broadcast, kept in phones' caches and copied, and
 * this is said once), and only when a clock the host set was adjusted. An old client's instant-only body never gets it.
 */
export interface EventTimeAdjusted {
    start: EventClockAdjustment | null;
    end: EventClockAdjustment | null;
}

/** Where createPost and updatePost leave `eventTimeAdjusted` for the route to answer. */
export interface EventTimeOut {
    eventTimeAdjusted?: EventTimeAdjusted;
}

function adjustmentOf(asked: string, resolved: ZonedInstant): EventClockAdjustment | null {
    return resolved.adjusted ? { kind: resolved.adjusted, asked, saved: resolved.local } : null;
}

function noteTimeAdjusted(out: EventTimeOut | undefined, start: EventClockAdjustment | null, end: EventClockAdjustment | null): void {
    if (out && (start || end)) out.eventTimeAdjusted = { start, end };
}

/**
 * The zone an event's clock belongs to, when the app named none: an in-person event's pin decides (offline lookup), an
 * online one falls back to UTC, which reads "UTC time" (DESIGN-event-times §2, an old client's instant-only body).
 */
function defaultEventTz(online: boolean, lat: unknown, lng: unknown): string {
    return (!online && zoneOfPin(lat, lng)) || 'UTC';
}

function audienceRecipients(row: { audience_scope?: string | null; target_group_id?: string | null }): string[] | undefined {
    if (row.audience_scope === 'group' && row.target_group_id) {
        const rows = db.prepare("SELECT member_pubkey FROM group_members WHERE group_id = ? AND status = 'active'").all(row.target_group_id) as any[];
        return rows.map(r => r.member_pubkey);
    }
    return undefined;
}

function normaliseReach(rawReach: unknown, rawPeers: unknown): { reach: PostReach; reachPeers: string | null } {
    if (rawReach === 'everywhere') return { reach: 'everywhere', reachPeers: null };
    if (rawReach === 'peers') {
        const peers = Array.isArray(rawPeers)
            ? [...new Set(rawPeers.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).map(p => p.trim()))]
            : [];
        if (peers.length === 0) return { reach: 'local', reachPeers: null };
        return { reach: 'peers', reachPeers: JSON.stringify(peers) };
    }
    return { reach: 'local', reachPeers: null };
}

/**
 * Where a listing with no place stands on a node that syncs by area (DESIGN-global-sync-by-area §3.4, Q4): at its
 * author's area, which was rounded to 0.1° when it was stored, so visibly rough. Placeless, it would be in nobody's set
 * but its author's. A poll too: poll isolation drops any pin it is sent, and the area is how the polls a member sees are
 * the ones made near them. An event carries its own pin, or none when it is online (DESIGN-event-times §9), and is not
 * placed here: on a node that syncs by area an online event reaches only its host until the rule that design's Director
 * amendment 2 asks for. Null where the node doesn't sync by area or the author has no area: the listing stays placeless. createPost and updatePost both place by it, so an edit that takes the pin away
 * puts the listing back at the area.
 */
function placelessListingArea(authorPublicKey: string): { lat: number; lng: number } | null {
    if (!getProfileSwitches().nearbyListings) return null;
    const area = readMemberArea(authorPublicKey);
    return area ? { lat: area.lat, lng: area.lng } : null;
}

/** What a closed group answers a new post (state-engine GROUP_CLOSED is its chat's and its door's words). */
export const GROUP_CLOSED_TO_POSTS = 'This group was closed by a vote of its members. It takes no new posts.';
export const PLACE_CIRCLE_CLOSED_TO_POSTS = word('This circle has finished. It takes no new posts.');

/** Closes every active poll past its closing time, so it no longer counts against the active-poll limits. */
function sweepExpiredPolls(): void {
    const nowIso = new Date().toISOString();
    db.prepare("UPDATE posts SET status = 'completed', updated_at = ? WHERE type = 'poll' AND status = 'active' AND poll_closes_at <= ?").run(nowIso, nowIso);
}

/**
 * Whether `authorPublicKey` may have one more active poll, for each way a poll goes active: createPost and resumePost
 * (no other path makes a poll active). `ownersLimit` is ownerAdminLimit's answer for the member acting: their number in
 * place of a member's 1, or null. The node-wide 5 is every author's, owners' and admins' too.
 *
 * A poll a forum topic holds (`forumSectionId`, slice F8, DESIGN-forums-fable.md §10.1) is counted in its section's own pool,
 * FORUM_LIMITS.pollsPerSection open, and never in the node-wide 5, which counts only the polls no topic holds; the author's
 * one open poll counts every poll of theirs, a topic's included.
 */
function assertActivePollRoom(authorPublicKey: string, ownersLimit: number | null, forumSectionId: string | null = null): void {
    const authorOpen = db.prepare("SELECT COUNT(*) as c FROM posts WHERE author_pubkey = ? AND type = 'poll' AND status = 'active'").get(authorPublicKey) as any;
    if (ownersLimit !== null) {
        if (authorOpen && authorOpen.c >= ownersLimit) {
            throw new Error(tr('Rate limit: this community\'s owners allow {n} active polls at a time for owners and admins ("Owner and admin limit" in Settings)', { n: ownersLimit }));
        }
    } else if (authorOpen && authorOpen.c >= 1) {
        throw new Error(word('Rate limit: You can only have 1 active poll at a time'));
    }

    if (forumSectionId !== null) {
        if (forumSectionOpenPolls(forumSectionId) >= FORUM_LIMITS.pollsPerSection) {
            throw new Error(tr('A section can have {n} open polls at a time. Try again when one closes.', { n: FORUM_LIMITS.pollsPerSection }));
        }
        return;
    }
    const nodeOpen = db.prepare(`SELECT COUNT(*) as c FROM posts WHERE type = 'poll' AND status = 'active' AND NOT ${forumHeldPollSql('posts.id')}`).get() as any;
    if (nodeOpen && nodeOpen.c >= 5) {
        throw new Error(word('Rate limit: Node limit of 5 active polls reached'));
    }
}

/**
 * A knowledge post's own columns, as engine/knowledge.ts publishKnowledge hands them to createPost: checked and cleaned
 * there. `sources` is the stored JSON list, or null for none.
 */
export interface KnowledgeColumns {
    sources: string | null;
    place: string | null;
    lang: string | null;
    checkedAt: string;
    /** Its place and topic words, added to its search words (engine/knowledge.ts knowledgeKeywords). */
    keywords: string;
}

/** createPost asked for a knowledge post by anything but publishKnowledge, or given its columns for another type. */
export const KNOWLEDGE_ONLY_BY_PUBLISH = 'Local knowledge is added in Learn, never as a listing';

export function createPost(
    broadcast: BroadcastFn,
    type: 'offer' | 'need' | 'poll' | 'event' | 'knowledge',
    category: string,
    title: string,
    description: string,
    price_c: number,
    priceType: 'fixed' | 'each' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'per_kg' | string,
    authorPublicKey: string,
    lat?: number,
    lng?: number,
    photos?: string[],
    repeatable?: boolean,
    id?: string,
    cashAlsoNeeded?: boolean,
    options?: {
        reach?: unknown;
        reachPeers?: unknown;
        createdBy?: string;
        pollOptions?: Array<{ id: string; text: string }>;
        durationDays?: number;
        /** A poll's ballot: true for an open vote (members see who chose what). Anything else, or absent, is anonymous. */
        pollOpenVote?: unknown;
        /** A poll offers a typed Other: only `true` does (@beanpool/core poll-other). */
        pollOther?: unknown;
        audienceScope?: AudienceScope;
        targetGroupId?: string;
        targetPubkey?: string;
        assignedTo?: string;
        eventStartAt?: unknown;
        eventEndAt?: unknown;
        eventPlaceName?: unknown;
        eventPrivateNote?: unknown;
        /** "Host lets people in" (DESIGN-global-member-privacy-fable.md §2.2): true or false; anything else, the node's default. */
        eventHostLetsIn?: unknown;
        /** The host's clock and its zone, and online with its link (DESIGN-event-times §2, §9). */
        eventStartLocal?: unknown;
        eventEndLocal?: unknown;
        eventTz?: unknown;
        eventOnline?: unknown;
        eventLink?: unknown;
        /** A repeating event's rule and its last date (DESIGN-event-times §8; engine/event-series-roll.ts seriesOnCreate). */
        eventRepeat?: unknown;
        eventRepeatUntil?: unknown;
        /** Filled when a clock the host set was adjusted (a DST gap or overlap); the route answers it next to the post. */
        out?: EventTimeOut;
        /** A lendable Offer and its terms (lendColumnsOnCreate). */
        lendable?: unknown;
        lendMaxDays?: unknown;
        lendTerms?: unknown;
        replacementValue?: unknown;
        /** An Offer priced for each one: how many, and a price for all of them, as sent (engine/per-item.ts). */
        unitsLeft?: unknown;
        lot?: unknown;
        /** The shop to put it in, as sent: its author's own (engine/shops.ts assertShopForPost). */
        shopId?: unknown;
        /** Its tags: ids from the library in core, at most 5 (post-fields.ts assertPostTags). */
        tags?: unknown;
        /** The tags its author typed, at most 5 (post-fields.ts assertFreeTags). */
        freeTags?: unknown;
        /** No photo needed: for the server's own callers only (tests); no route passes it. */
        allowNoPhoto?: boolean;
        /**
         * A poll a forum topic will hold, in this section (engine/forum.ts addForumPoll, slice F8): counted in the section's own
         * pool instead of the community's five, and not as the author's community poll of the week. The forum's door alone
         * passes it, linking the poll to its topic in the same transaction; no route takes it from a body.
         */
        forumSectionId?: string;
        /** A member's copy from their own community (engine/event-copy.ts copyOfRequest): no chat, no activity line. */
        shownCopy?: CopyColumns | null;
        /**
         * A caller's own limit on new posts (a route's 100 a day, W-main): run once every refusal below has passed (an
         * inactive or unfinished account, a group the author may not post to, a poll or event that is not valid, a Need
         * with no Offer) and before anything is stored, so a limit never answers for a post that may not be made at all.
         */
        beforeWrite?: () => void;
        /**
         * What made it, when that was not the author's own app: `assistant:<grant id>` for an owner's AI assistant
         * (agent/owner-posts.ts). Kept in `posts.created_via` for moderators and the audit; never on a card.
         */
        createdVia?: string;
        /**
         * A knowledge post's own columns: given by engine/knowledge.ts publishKnowledge, the only code that makes one
         * (DESIGN-local-knowledge-fable.md §2.2). Required with `type: 'knowledge'` and refused with any other type.
         */
        knowledge?: KnowledgeColumns;
        /** The photos were charged to their sender's photo budget already: a Local knowledge suggestion's, at its approval. */
        photosPaidFor?: boolean;
        /**
         * Each photo's focus, beside `photos` in the same order, raw: held to two numbers 0 to 1 each, a bad one that photo's
         * none (@beanpool/core photoFocusList). An app that sends none makes the post as before: every card's own crop.
         */
        photoFocus?: unknown;
        /**
         * Filled when this Offer opens a gift (engine/credit-unlock-tell.ts offerOpened): `giftOpened` for the one who posted it,
         * and the givers' notices, kept in this post's transaction, for the caller to tell once it has committed.
         */
        opened?: OfferOpened;
    },
): MarketplacePost | null {
    if ((type === 'knowledge') !== !!options?.knowledge) throw new Error(KNOWLEDGE_ONLY_BY_PUBLISH);
    const now = Date.now();
    assertMemberActive(authorPublicKey);
    if (!getMember(db, authorPublicKey)) {
        return null;
    }
    assertProfileComplete(authorPublicKey);
    // Holiday pauses trade, and a page of Local knowledge is none (the review of #3063): an owner on holiday still publishes one,
    // and a member's suggestion is still approved while they are away (engine/knowledge-drafts.ts).
    if (type !== 'knowledge') assertNotOnHoliday(authorPublicKey);
    assertEnterpriseCanPost(authorPublicKey);
    // A post's id, when the caller sends one (the phone app makes its own, a UUID, so a post made offline keeps it), is
    // text that names no money: no account, member, escrow, project, deal or settlement (db.ts idNamesMoney). Nothing turns
    // a post's id into an account now; the boot migration that read `escrow_<post id>` moved Beans out of whichever
    // escrow a chosen id named, and nothing should be able to again.
    //
    // It names the post's photos in the image store as well (storage/image-store.ts postPhotoKey: `posts/<id>/…`), and
    // they are stored before the row is written. So it is never a post's that is here already, whose photos those writes
    // would land beside or over; and it is a key segment as it stands, in lowercase as every id the node and the apps
    // make is. An id that a strip, a cut or a disk that folds case turned into another post's put its photos under that
    // post's keys, and its edit or delete then took the other post's photos (review FABLE-sec-images, HIGH).
    if (id) {
        // The code is what a device reads (@beanpool/core show-on-global.ts): a row is never deleted, and a removed listing reads
        // as nothing by id, so a refused create is the only word it gets that the id is held.
        if (typeof id !== 'string' || idNamesMoney(id) || db.prepare('SELECT 1 FROM posts WHERE id = ?').get(id)) throw Object.assign(new Error(POST_ID_TAKEN_ERROR), { code: POST_ID_TAKEN_CODE });
        if (!isKeySafeId(id) || id !== id.toLowerCase()) throw new Error(POST_ID_SHAPE_ERROR);
    }

    const audienceScope: AudienceScope = (options?.audienceScope as AudienceScope) || 'public';
    if (!['public', 'group', 'direct'].includes(audienceScope)) {
        throw new Error(`Invalid audience scope: ${audienceScope}`);
    }

    if (audienceScope !== 'public') {
        options = { ...options, reach: 'local', reachPeers: null };
    }
    // Events are for this community or one of its groups (§1). A direct event has no meaning.
    if (type === 'event' && audienceScope === 'direct') {
        throw new Error(word('An event is for this community or a group'));
    }

    if (audienceScope === 'group') {
        if (!options?.targetGroupId) {
            throw new Error('targetGroupId is required when audienceScope is group');
        }
        const grp = db.prepare("SELECT id, join_policy FROM groups WHERE id = ?").get(options.targetGroupId) as any;
        // An invite-only group the author has no live row in does not exist as far as they can tell (the #828
        // rule): same words as a missing id, never the membership refusal below that would confirm it.
        const hidden = grp?.join_policy === 'invite_only' && !db.prepare(
            "SELECT 1 FROM group_members WHERE group_id = ? AND member_pubkey = ? AND status != 'removed'"
        ).get(options.targetGroupId, authorPublicKey);
        if (!grp || hidden) {
            throw new Error(word('Group not found'));
        }
        const isMem = db.prepare(
            "SELECT 1 FROM group_members WHERE group_id = ? AND member_pubkey = ? AND status = 'active' AND role IN ('convenor', 'member')"
        ).get(options.targetGroupId, authorPublicKey);
        if (!isMem) {
            throw new Error(unauthorized(word('Must be an active convenor or member to post to a group')));
        }
        // A group its members closed by a vote takes no new post: offers, needs, polls and events (close_group, §2.3).
        // A place circle closes by itself, and no vote closed it.
        const closure = db.prepare('SELECT decision_id FROM group_closures WHERE group_id = ?').get(options.targetGroupId) as { decision_id: string } | undefined;
        if (closure) throw new Error(closure.decision_id === CIRCLE_CLOSED_BY ? PLACE_CIRCLE_CLOSED_TO_POSTS : GROUP_CLOSED_TO_POSTS);
    } else if (audienceScope === 'direct') {
        if (!options?.targetPubkey && !options?.assignedTo) {
            throw new Error('targetPubkey or assignedTo is required when audienceScope is direct');
        }
        if (options?.targetPubkey) {
            const targetMem = db.prepare("SELECT status FROM members WHERE public_key = ?").get(options.targetPubkey) as any;
            // A listing addressed to someone who has blocked its author (engine/member-blocks.ts) would put their words
            // and photos in that person's feed: refused in the words a target who isn't here gets. No app addresses a
            // listing to one member; only a request made by hand meets this.
            if (!targetMem || targetMem.status === 'pruned' || hasBlocked(options.targetPubkey, authorPublicKey)) {
                throw new Error(word('Target member not found or pruned'));
            }
        }
        if (options?.assignedTo) {
            const assignedMem = db.prepare("SELECT status FROM members WHERE public_key = ?").get(options.assignedTo) as any;
            if (!assignedMem || assignedMem.status === 'pruned' || hasBlocked(options.assignedTo, authorPublicKey)) {
                throw new Error(word('Assigned member not found or pruned'));
            }
        }
    }

    // The shop it goes in: an Offer for everyone here, in its author's own open shop, or refused before anything is written.
    const shopId = assertShopForPost(authorPublicKey, type, audienceScope, options?.shopId);

    // Before a poll's or an event's fields are forced: a poll or an event asked to be lent is refused, not quietly made one.
    const lend = lendColumnsOnCreate(type, priceType, options);
    if (lend.lendable === 1) repeatable = true;
    // A price for each one (engine/per-item.ts): its count and price for all, or none. The count takes Repeatable's place.
    const items = itemColumnsOnCreate(type, priceType, price_c, options);
    if (items.units_left !== null) repeatable = false;

    let cleanPollOptions: PollOption[] | null = null;
    let pollClosesAt: string | null = null;
    let eventStartAt: string | null = null;
    let eventEndAt: string | null = null;
    let eventPlaceName: string | null = null;
    let eventPrivateNote: string | null = null;
    let eventHostLetsIn: number | null = null;
    let eventStartLocal: string | null = null;
    let eventEndLocal: string | null = null;
    let eventTz: string | null = null;
    let eventOnline = false;
    let eventLink: string | null = null;
    let series: { repeat: string | null; until: string | null; skips: string | null } = { repeat: null, until: null, skips: null };

    if (type === 'poll') {
        const memberRow = db.prepare("SELECT status, credit_frozen FROM members WHERE public_key = ?").get(authorPublicKey) as any;
        if (!memberRow || memberRow.status !== 'active') {
            throw new Error(word('Only active members can create polls'));
        }
        if (memberRow.credit_frozen) {
            throw new Error(word('Credit-frozen members cannot create polls'));
        }

        // Sweep expired polls before rate limit check
        sweepExpiredPolls();

        const rawOpts = options?.pollOptions;
        if (!Array.isArray(rawOpts) || rawOpts.length < 2 || rawOpts.length > 4) {
            throw new Error(word('Polls must have between 2 and 4 options'));
        }
        const seenIds = new Set<string>();
        cleanPollOptions = (rawOpts as any[]).map((opt: any, idx: number) => {
            const text = typeof opt === 'string' ? opt.trim() : (typeof opt?.text === 'string' ? opt.text.trim() : '');
            if (!text || text.length > 80) {
                throw new Error(word('Poll options must be between 1 and 80 characters'));
            }
            const rawId = (typeof opt === 'object' && opt?.id) ? String(opt.id).trim() : `opt_${idx + 1}`;
            const optId = /^[a-zA-Z0-9_-]{1,32}$/.test(rawId) ? rawId : `opt_${idx + 1}`;
            if (seenIds.has(optId)) {
                throw new Error(`Duplicate option ID detected: ${optId}`);
            }
            seenIds.add(optId);
            return { id: optId, text };
        });
        if (options?.pollOther === true) cleanPollOptions = withPollOther(cleanPollOptions);

        const durationDays = options?.durationDays ? Number(options.durationDays) : POLL_DAYS_DEFAULT;
        // 3, 7 or 14 days for anyone; 30 or 90 only for an owner or an admin NOW (@beanpool/core poll-length), read as the owners'
        // limits are (ownerAdminLimit: the keeper acting, else the author). A member who asks for a long one is told so in words.
        const mayRunLong = isNodeAdmin(options?.createdBy ?? authorPublicKey);
        if (!pollDaysAllowed(durationDays, mayRunLong)) {
            throw new Error(isLongPollDays(durationDays)
                ? word('Polls that run 30 or 90 days are for owners and admins. Choose 3, 7, or 14 days')
                : mayRunLong ? word('Poll duration must be 3, 7, 14, 30, or 90 days') : word('Poll duration must be 3, 7, or 14 days'));
        }
        pollClosesAt = new Date(now + durationDays * 24 * 60 * 60 * 1000).toISOString();

        // Enforce poll isolation defaults
        category = 'community';
        price_c = 0;
        priceType = 'fixed';
        repeatable = false;
        lat = undefined;
        lng = undefined;
        photos = [];
        cashAlsoNeeded = false;
        options = { ...options, reach: 'local', reachPeers: null };
    } else if (type === 'event') {
        // Online: no pin, no place name, and a join link; in person: a pin, and no link (DESIGN-event-times §9).
        eventOnline = options?.eventOnline === true;
        if (eventOnline) { lat = undefined; lng = undefined; } else assertEventPin(lat, lng);
        // The host's clock in its zone, made into the instant by this node. An old client's instant-only body has its
        // clock read off the instant in the same zone, so both doors land as one stored triple (§2). An online event's
        // clock is the host's own zone's, which only the app knows: a clock with no zone is refused, not read as UTC.
        const sentTz = cleanEventTz(options?.eventTz);
        if (eventOnline && !sentTz && (clockSent(options?.eventStartLocal) || clockSent(options?.eventEndLocal))) {
            throw new Error(EVENT_ZONE_REFUSED);
        }
        // A repeating online event's zone anchors every date's clock: one the app did not name is refused, not read as
        // UTC (§3: "a REPEATING online event refuses to save until one is picked").
        if (eventOnline && !sentTz && parseRepeatPattern(options?.eventRepeat)) throw new Error(EVENT_ZONE_REFUSED);
        eventTz = sentTz ?? defaultEventTz(eventOnline, lat, lng);
        let startAdjusted: EventClockAdjustment | null = null;
        let endAdjusted: EventClockAdjustment | null = null;
        if (clockSent(options?.eventStartLocal)) {
            const resolved = instantOfClock(options!.eventStartLocal, eventTz, 'Start time');
            eventStartAt = resolved.instant;
            startAdjusted = adjustmentOf(options!.eventStartLocal as string, resolved);
        } else {
            eventStartAt = parseEventTime(options?.eventStartAt, 'Start time');
        }
        if (Date.parse(eventStartAt) <= Date.now()) throw new Error(word('An event must start in the future'));
        if (clockSent(options?.eventEndLocal)) {
            const resolved = instantOfClock(options!.eventEndLocal, eventTz, 'End time');
            eventEndAt = resolved.instant;
            endAdjusted = adjustmentOf(options!.eventEndLocal as string, resolved);
        } else {
            eventEndAt = resolveEventEnd(eventStartAt, options?.eventEndAt);
        }
        if (Date.parse(eventEndAt) <= Date.parse(eventStartAt)) throw new Error(word('An event must end after it starts'));
        noteTimeAdjusted(options?.out, startAdjusted, endAdjusted);
        eventStartLocal = instantToLocal(eventStartAt, eventTz);
        eventEndLocal = instantToLocal(eventEndAt, eventTz);
        // A repeating event's rule takes its date, time and length from the clocks the host set, before a gap moved them.
        series = seriesOnCreate(options?.eventRepeat, options?.eventRepeatUntil,
            clockSent(options?.eventStartLocal) ? options!.eventStartLocal as string : eventStartLocal,
            clockSent(options?.eventEndLocal) ? options!.eventEndLocal as string : eventEndLocal);
        eventLink = eventOnline ? cleanEventLink(options?.eventLink) : null;
        eventPlaceName = eventOnline ? null : cleanPlaceName(options?.eventPlaceName);
        eventPrivateNote = cleanPrivateNote(options?.eventPrivateNote);
        // Left out by the client (an old or third-party app): the node's default, so no app can post an event on a
        // node anyone can join without the host letting people in (DESIGN-global-member-privacy-fable.md §2.2).
        eventHostLetsIn = hostLetsInOf(options?.eventHostLetsIn) ?? (getProfileSwitches().openMembership ? 1 : 0);
        if (!options?.allowNoPhoto && (!photos || !Array.isArray(photos) || photos.length === 0)) {
            throw new Error(word('Add a photo first'));
        }
        validatePostPhotos(photos);

        // What polls force, less the pin and photos an event keeps. Reach is local until the listings pull
        // carries event fields (§2.4).
        category = 'community';
        price_c = 0;
        priceType = 'fixed';
        repeatable = false;
        cashAlsoNeeded = false;
        options = { ...options, reach: 'local', reachPeers: null };
    } else if (type === 'knowledge') {
        // Local knowledge (DESIGN-local-knowledge-fable.md §2.2): a page for everyone here, never a listing. No price, no
        // deal, no reach past this community, and no place but in words (§2.6): not even its author's area, so no map, no
        // member's set and no distance ever meets one. A photo is the writer's own and optional (§2.5).
        if (audienceScope !== 'public') throw new Error(KNOWLEDGE_ONLY_BY_PUBLISH);
        if (photos && photos.length > 0) validatePostPhotos(photos);
        price_c = 0;
        priceType = 'fixed';
        repeatable = false;
        lat = undefined;
        lng = undefined;
        cashAlsoNeeded = false;
        options = { ...options, reach: 'local', reachPeers: null };
    } else {
        if (!options?.allowNoPhoto && (!photos || !Array.isArray(photos) || photos.length === 0)) {
            throw new Error(word('Add a photo first'));
        }
        validatePostPhotos(photos);
    }

    if (type !== 'event' && type !== 'knowledge' && (lat == null || lng == null)) ({ lat, lng } = placelessListingArea(authorPublicKey) ?? { lat, lng });

    // A Need is a promise to pay (Marty, 5 Dec 2026, D1; engine/credit-unlock.ts needCheck): fine once the author has shared
    // an Offer, or when the Beans they hold cover its price (one unit's, by the hour or the kilo); where Beans are off there
    // is no check. Otherwise the invitation, with no code in front of the sentence (an older phone prints it as it comes).
    if (type === 'need') assertNeedAllowed(authorPublicKey, price_c);
    options?.beforeWrite?.();

    const finalId = id || crypto.randomUUID();
    const createdAt = new Date(now).toISOString();
    // Held to the library here too, for a caller that comes past state-engine's createPost (post-fields.ts).
    const tags = options?.tags === undefined ? [] : assertPostTags(options.tags);
    const freeTags = options?.freeTags === undefined ? [] : assertFreeTags(options.freeTags);
    const searchKeywords = postSearchKeywords(title, description, category, tags, freeTags) + (options?.knowledge?.keywords ? ` ${options.knowledge.keywords}` : '');
    const { reach, reachPeers } = normaliseReach(options?.reach, options?.reachPeers);
    // A poll has had its photos stripped above; `photos` is whatever survived validatePostPhotos. A keeper's listing for
    // their enterprise charges the keeper who sent the photos, as its edit and its logo do, never the enterprise.
    // A suggestion's photos, approved as a page's, were charged to their sender when sent (photosPaidFor): never twice.
    const photoColumns = storedPhotoColumns(finalId, (photos || []).slice(0, 5), options?.createdBy ?? authorPublicKey, options?.photosPaidFor ? 0 : undefined);
    // The part of each photo its cards keep (posts.photo_focus): one per photo kept, none for a poll, which keeps no photo.
    const photoFocus = storedPhotoFocus(photoFocusList(options?.photoFocus, photoColumns.length));

    // A typed tag's week is each listing's own (engine/free-tags.ts): this listing's words start theirs now, and a stamp left
    // under its id that no pass saw go is marked gone first, so it starts again too.
    if (freeTags.length > 0) noteFreeTagsSeen();
    // An Offer that counts as shared (engine posts.ts SHARED_OFFER_BASE: never a copy, never one for one named person; a post
    // made here never names origin_node) can open the gift of its author or of the keeper who posted it for an enterprise (D2).
    const opensAGift = type === 'offer' && !options?.shownCopy && audienceScope !== 'direct';
    db.transaction(() => {
        // An owner or admin acting (a keeper for an enterprise, by their own role) is held to the owners' "Owner and admin
        // limit" in place of a member's 1 active poll and 5 upcoming events (engine/owner-admin-limit.ts), read now.
        const ownersLimit = type === 'poll' || type === 'event' ? ownerAdminLimit(options?.createdBy ?? authorPublicKey) : null;
        // One open at a time (assertActivePollRoom, any audience), then one started a week for the whole community
        // (assertPollStartRoom, engine/poll-week.ts; a poll for a group or for one person is not held to it): a member who closes
        // or removes theirs has not made room for another community poll until the week is up. This is the one door every new
        // poll comes through, the apps' route and an owner's assistant alike; resumePost puts back the same poll, not a new one.
        // A topic's poll (slice F8) is in its section's own pool and is nobody's community poll of the week.
        const forumSectionId = type === 'poll' && typeof options?.forumSectionId === 'string' ? options.forumSectionId : null;
        if (type === 'poll') {
            assertActivePollRoom(authorPublicKey, ownersLimit, forumSectionId);
            if (forumSectionId === null) assertPollStartRoom(authorPublicKey, ownersLimit, audienceScope, now);
        }

        if (type === 'event') {
            // Upcoming cap (§2.2). Three separate pools: a group's events count against the group, and
            // everything else against the author — a member, or the enterprise a keeper posts for.
            // "Upcoming" is active and not yet ended; an ended event stays active until the 30-day scrub
            // and must not hold a slot for that month. The pool is the same for an owner or admin acting;
            // only its number is the owners' (ownersLimit).
            const upcoming = audienceScope === 'group'
                ? db.prepare(`SELECT COUNT(*) as c FROM posts WHERE type = 'event' AND status = 'active' AND event_end_at > ?
                              AND audience_scope = 'group' AND target_group_id = ?`).get(createdAt, options!.targetGroupId) as any
                : db.prepare(`SELECT COUNT(*) as c FROM posts WHERE type = 'event' AND status = 'active' AND event_end_at > ?
                              AND author_pubkey = ? AND (audience_scope IS NULL OR audience_scope != 'group')`).get(createdAt, authorPublicKey) as any;
            if (ownersLimit !== null) {
                if (upcoming && upcoming.c >= ownersLimit) {
                    throw new Error(tr('Limit reached: this community\'s owners allow {n} upcoming events at a time for owners and admins ("Owner and admin limit" in Settings)', { n: ownersLimit }));
                }
            } else if (upcoming && upcoming.c >= EVENT_UPCOMING_CAP) {
                throw new Error(tr('Limit reached: {n} upcoming events at a time', { n: EVENT_UPCOMING_CAP }));
            }
        }

        // Read before the row is written, in its transaction: who has no Offer that counts yet (DESIGN-credit-unlock §2.8).
        const openers = opensAGift ? offerOpeners([authorPublicKey, options?.createdBy]) : [];

        db.prepare(`INSERT INTO posts (
            id, type, category, title, description, price_c, price_type, author_pubkey, created_at, active, status, repeatable, lat, lng, updated_at, search_keywords, cash_also_needed, reach, reach_peers, created_by, poll_options, poll_closes_at, poll_open_vote, audience_scope, target_group_id, target_pubkey, assigned_to,
            event_start_at, event_end_at, event_place_name, event_private_note, event_state,
            event_start_local, event_end_local, event_tz, event_online, event_link, event_host_lets_in,
            event_repeat, event_repeat_until, event_repeat_skips,
            lendable, lend_max_days, lend_terms, replacement_value, shop_id, created_via, tags, free_tags, shown_from_host, shown_from_post_id, shown_price, shown_takes_questions,
            knowledge_sources, knowledge_place, knowledge_lang, knowledge_checked_at,
            units_left, lot_price_c, lot_units, photo_focus
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
            finalId, type, category, title, description, price_c, priceType, authorPublicKey, createdAt,
            repeatable ? 1 : 0, lat ?? null, lng ?? null, createdAt, searchKeywords,
            cashAlsoNeeded ? 1 : 0, reach, reachPeers, options?.createdBy ?? null,
            cleanPollOptions ? JSON.stringify(cleanPollOptions) : null,
            pollClosesAt,
            // Polls are anonymous unless their creator chose an open vote (Marty, 2026-09-28). Only `true` opens one: an
            // app that predates the choice sends nothing, and its poll is anonymous.
            type === 'poll' && options?.pollOpenVote === true ? 1 : 0,
            audienceScope,
            audienceScope === 'group' ? (options?.targetGroupId ?? null) : null,
            audienceScope === 'direct' ? (options?.targetPubkey ?? null) : null,
            audienceScope === 'direct' ? (options?.assignedTo ?? null) : null,
            eventStartAt, eventEndAt, eventPlaceName, eventPrivateNote,
            type === 'event' ? 'scheduled' : null,
            eventStartLocal, eventEndLocal, eventTz, type === 'event' ? (eventOnline ? 1 : 0) : null, eventLink,
            eventHostLetsIn,
            series.repeat, series.until, series.skips,
            lend.lendable, lend.lend_max_days, lend.lend_terms, lend.replacement_value, shopId,
            typeof options?.createdVia === 'string' && options.createdVia ? options.createdVia.slice(0, 80) : null,
            storedPostTags(tags),
            storedFreeTags(freeTags),
            options?.shownCopy?.host ?? null,
            options?.shownCopy?.postId ?? null,
            options?.shownCopy?.price ?? null,
            options?.shownCopy?.takesQuestions ? 1 : null,
            options?.knowledge?.sources ?? null,
            options?.knowledge?.place ?? null,
            options?.knowledge?.lang ?? null,
            options?.knowledge?.checkedAt ?? null,
            items.units_left, items.lot_price_c, items.lot_units,
            photoFocus,
        );

        if (photoColumns.length > 0) {
            const insertPhoto = db.prepare(
                `INSERT INTO post_photos (post_id, photo_data, order_num, storage_key, sha256, bytes, mime)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`
            );
            photoColumns.forEach((c, idx) => insertPhoto.run(finalId, c.photo_data, idx, c.storage_key, c.sha256, c.bytes, c.mime));
        }

        if (type === 'event' && !options?.shownCopy) {
            // Every event carries a chat, created with the post and keyed by the post id (§2.1). The first
            // participant is the acting member — the keeper or convenor for an enterprise or group event.
            ensureEventThread(finalId);
        }

        // The gift this Offer opened, and the givers' notices (D3), kept with the row: a refused create keeps none.
        if (openers.length > 0) {
            const told = offerOpened(openers, options?.createdBy ?? authorPublicKey, {
                id: finalId, title, audienceScope, targetGroupId: audienceScope === 'group' ? (options?.targetGroupId ?? null) : null,
            });
            if (options?.opened) Object.assign(options.opened, told);
        }
    })();
    if (freeTags.length > 0) noteFreeTagsSeen();

    // getPosts appends `AND p.id = ?` and posts.id is the primary key, so the row is unique and
    // the old `.find(p => p.id === id)` only re-checked what the SQL already guaranteed.
    bumpPostsVersion();
    const post = getPosts(db, { id: finalId, viewerPubkey: authorPublicKey, includeVoters: true, withKnowledge: type === 'knowledge' })[0]!;

    let recipients: string[] | undefined;
    if (audienceScope === 'group') {
        const rows = db.prepare("SELECT member_pubkey FROM group_members WHERE group_id = ? AND status = 'active'").all(options!.targetGroupId) as any[];
        recipients = rows.map(r => r.member_pubkey);
    } else if (audienceScope === 'direct') {
        recipients = Array.from(new Set([authorPublicKey, options?.targetPubkey, options?.assignedTo].filter(Boolean) as string[]));
    }

    // Local knowledge rings the doorbell only (@beanpool/core live-updates.ts applies Offers and Needs alone): its words go to
    // no socket, so an app built before it holds nothing of one, and an app that knows it reads it by its own sync.
    broadcast({ type: 'new_post', post: type === 'knowledge' ? knowledgeDoorbell(post) : publicBroadcastPost(post) }, recipients);

    // Activity feed isolation (docs/the-commons.md §9, Item 10)
    // Only public posts are recorded to the public activity feed
    // Nor a member's copy: the feed names who posted, and a copy names nobody (engine/event-copy.ts).
    // Nor Local knowledge: an app built before it would draw "X posted …" and open a page the node won't give it (§2.3).
    if (audienceScope === 'public' && !options?.shownCopy && type !== 'knowledge') {
        try {
            recordActivity('post_created', authorPublicKey, null, { postId: finalId, title, type, category, price_c });
        } catch (e) {
            console.warn('[ActivityFeed] Could not record post_created:', e);
        }
    }
    return forActor(post, authorPublicKey);
}

/**
 * What a socket hears of a knowledge post (DESIGN-local-knowledge-fable.md §2.3): its id, its type and when it changed, no
 * words. @beanpool/core livePostChange applies Offers and Needs alone, so every app reads it as a doorbell and runs its own
 * sync, which asks for knowledge only if the app knows it.
 */
export function knowledgeDoorbell(post: { id: string; updatedAt?: string; createdAt: string }): { id: string; type: 'knowledge'; audienceScope: 'public'; updatedAt: string } {
    return { id: post.id, type: 'knowledge', audienceScope: 'public', updatedAt: post.updatedAt ?? post.createdAt };
}

/**
 * Whether `postId` is a listing (an offer or a need) that `publicKey` itself wrote on this node: the author read from the
 * post, never from a request. A visitor's row may take down such a listing, from before visitors were refused one
 * (visitor-allowlist.ts), and nothing else it posted then: not an event, whose removal cancels it and tells everyone
 * Going, nor a poll, nor an enterprise's listing it keeps. Nor the copy of a listing the listing pull keeps from another
 * community (origin_node), which that community takes down and the next pull replaces.
 */
export function isOwnListing(postId: unknown, publicKey: string): boolean {
    if (typeof postId !== 'string' || !postId || !publicKey) return false;
    const row = db.prepare('SELECT author_pubkey, type, origin_node FROM posts WHERE id = ?').get(postId) as
        { author_pubkey: string; type: string; origin_node: string | null } | undefined;
    return !!row && row.author_pubkey === publicKey && (row.type === 'offer' || row.type === 'need') && row.origin_node == null;
}

/** The code a suspended convenor's refusal carries, for routes that answer 403 by code (routes/marketplace.ts). */
export const CONVENOR_PAUSED_CODE = 'convenor_suspended';

/**
 * Refuse a suspended convenor acting on someone else's group post or event (@beanpool/engine convenorHostPaused): 403,
 * in the words the group routes use. Their convenor power is resting until the suspension ends, not gone.
 */
function assertConvenorHostNotPaused(row: { author_pubkey: string; audience_scope?: string | null; target_group_id?: string | null }, actor: string): void {
    if (!convenorHostPaused(db, row, actor)) return;
    throw Object.assign(new Error(CONVENOR_POWERS_PAUSED), { status: 403, statusCode: 403, code: CONVENOR_PAUSED_CODE });
}

export function removePost(broadcast: BroadcastFn, id: string, callerPublicKey: string, push?: PushFn): boolean {
    const postRow = db.prepare("SELECT id, type, title, author_pubkey, target_group_id, audience_scope, target_pubkey, assigned_to FROM posts WHERE id = ?").get(id) as any;
    if (!postRow) return false;
    assertPostWagesWritable(id);

    const isDirectAuthor = postRow.author_pubkey === callerPublicKey;
    const isTreasuryAuthor = !isDirectAuthor && !!db.prepare(
        "SELECT 1 FROM treasury_operators WHERE member_pubkey = ? AND treasury_pubkey = ?"
    ).get(callerPublicKey, postRow.author_pubkey);
    const isAuthor = isDirectAuthor || isTreasuryAuthor;

    let isConvenor = false;
    if (postRow.audience_scope === 'group' && postRow.target_group_id) {
        const convenorRow = db.prepare(
            "SELECT 1 FROM group_members WHERE group_id = ? AND member_pubkey = ? AND role = 'convenor' AND status = 'active'"
        ).get(postRow.target_group_id, callerPublicKey);
        isConvenor = !!convenorRow;
    }

    if (!isAuthor && !isConvenor) {
        return false;
    }
    // Someone else's group post, as a convenor whose account is suspended: refused, saying why.
    if (!isAuthor) assertConvenorHostNotPaused(postRow, callerPublicKey);
    // Someone else's post, as a keeper or a convenor: only from a member of this node. Both rows read above outlast a
    // prune, and a pending re-key leaves them on the old key.
    if (!isDirectAuthor) assertNodeMember(callerPublicKey);

    // A standing deal's period held doesn't stop its author removing the listing (DESIGN-standing-deals-fable §1.5): the
    // standing deal stops after its current period, which is still paid at its end, and the listing hides at once.
    const pendingTx = db.prepare(`SELECT COUNT(*) as c FROM marketplace_transactions WHERE post_id = ? AND status = 'pending' AND standing_id IS NULL`).get(id) as any;
    const dealSides = openDealSides(id);
    if (pendingTx && pendingTx.c > 0) throw new Error(word('This post has a deal under way. Finish or cancel the deal before you delete the post.'));

    let removed = false;
    let standingTold: StandingNotice[] = [];
    db.transaction(() => {
        const shopId = (db.prepare('SELECT shop_id FROM posts WHERE id = ?').get(id) as { shop_id: string | null } | undefined)?.shop_id;
        const result = db.prepare(`
            UPDATE posts SET active = 0, status = 'cancelled', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
            WHERE id = ? AND (
                author_pubkey = ?
                OR author_pubkey IN (SELECT treasury_pubkey FROM treasury_operators WHERE member_pubkey = ?)
                OR (
                    audience_scope = 'group'
                    AND target_group_id IS NOT NULL
                    AND target_group_id IN (
                        SELECT group_id FROM group_members
                        WHERE member_pubkey = ? AND role = 'convenor' AND status = 'active'
                    )
                )
            )
        `).run(id, callerPublicKey, callerPublicKey, callerPublicKey);
        if (result.changes === 0) return;
        removed = true;
        // Its standing deals stop after their current period (engine/standing-deals.ts), at once where nothing is held; the
        // other side of each is told.
        standingTold = stopStandingDealsOnListing(id, callerPublicKey);
        // Ended while its shop is closed for now: the shop's pause no longer holds it.
        if (shopId) forgetPausedPost(shopId, id);
        cancelPostFollowOns(id);
    })();
    if (!removed) return false;
    bumpPostsVersion();
    announcePostCancelled(broadcast, postRow, dealSides, push, callerPublicKey);
    tellStanding(standingHooksOf(broadcast, push), standingTold);
    return true;
}

/** The two things tellStanding sends a standing deal's notices with, from a removal's own: no push where none was given. */
function standingHooksOf(broadcast: BroadcastFn, push: PushFn | undefined): Parameters<typeof tellStanding>[0] {
    return {
        broadcast: (event, recipients) => broadcast(event, recipients),
        // Every argument through: a standing deal's notice names its kept copy for the bell (options.detailsFor).
        dispatchPushNotification: (to, actor, title, body, data, category, kind, rehearsal, options) =>
            push?.(to, actor, title, body, data, category, kind, rehearsal, options),
    };
}

/** What a cancelled post takes with it, in the caller's transaction (removePost; a group's close, cancelClosedGroupPosts). */
function cancelPostFollowOns(id: string): void {
    // Removing an event is cancelling it: the card shows CANCELLED to anyone who can still open it.
    db.prepare(`UPDATE posts SET event_state = 'cancelled' WHERE id = ? AND type = 'event'`).run(id);
    db.prepare(`UPDATE marketplace_transactions SET status='rejected', completed_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE post_id=? AND status='requested'`).run(id);
    db.prepare(`UPDATE deferred_wage_claims SET status = 'cancelled' WHERE post_id = ? AND status = 'pending'`).run(id);
}

type CancelledPostRow = { id: string; type: string; title: string; author_pubkey: string; target_group_id: string | null; audience_scope: string | null; target_pubkey: string | null; assigned_to: string | null };

/** After the commit: the post's audience hears it went, and an event's goers are told it is cancelled. */
function announcePostCancelled(broadcast: BroadcastFn, postRow: CancelledPostRow, dealSides: string[], push: PushFn | undefined, actorPubkey: string): void {
    const id = postRow.id;
    let recipients: string[] | undefined;
    if (postRow.audience_scope === 'group' && postRow.target_group_id) {
        const rows = db.prepare("SELECT member_pubkey FROM group_members WHERE group_id = ? AND status = 'active'").all(postRow.target_group_id) as any[];
        recipients = rows.map(r => r.member_pubkey);
    } else if (postRow.audience_scope === 'direct') {
        recipients = Array.from(new Set([postRow.author_pubkey, postRow.target_pubkey, postRow.assigned_to].filter(Boolean) as string[]));
    }

    // The audience rides along so the apps can tell a public removal, which they apply without fetching, from a
    // group or direct one, which keeps the doorbell (@beanpool/core `livePostChange`). A socket without a member
    // gets the bare `{ type }` doorbell either way. NULL is a row from before audience scoping: public.
    broadcast({ type: 'post_removed', id, audienceScope: postRow.audience_scope ?? 'public' }, recipients, { listingParties: dealSides });
    // Cancelling an event tells everyone who said they were going (§2.2). The chat turns read-only on its
    // own: event-thread.ts reads `event_state`, which the transaction above has already set to 'cancelled'.
    if (postRow.type === 'event') {
        notifyEventChange(push, 'cancelled', id, postRow.title, actorPubkey);
    }
}

/**
 * close_group (DESIGN-group-decisions §2.3): every live post of the group (paused ones too) is cancelled as removePost
 * cancels one, in the vote's transaction. A deal already in escrow is left to finish (it holds the Beans); a deal only
 * asked for is declined. The posts keep their group, so nobody outside it ever sees them. Hand the result to
 * announceClosedGroupPosts after the commit.
 */
export function cancelClosedGroupPosts(groupId: string): Array<{ row: CancelledPostRow; dealSides: string[] }> {
    const rows = db.prepare(
        "SELECT id, type, title, author_pubkey, target_group_id, audience_scope, target_pubkey, assigned_to FROM posts WHERE target_group_id = ? AND active = 1"
    ).all(groupId) as CancelledPostRow[];
    const cancelled: Array<{ row: CancelledPostRow; dealSides: string[] }> = [];
    for (const row of rows) {
        const dealSides = openDealSides(row.id);
        const res = db.prepare("UPDATE posts SET active = 0, status = 'cancelled', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND active = 1").run(row.id);
        if (res.changes === 0) continue;
        cancelPostFollowOns(row.id);
        cancelled.push({ row, dealSides });
    }
    return cancelled;
}

/** After a close's commit: the posts version moves (a cached feed revalidates to the change), and each post's removal is heard. */
export function announceClosedGroupPosts(broadcast: BroadcastFn, cancelled: Array<{ row: CancelledPostRow; dealSides: string[] }>, push?: PushFn): void {
    if (cancelled.length === 0) return;
    bumpPostsVersion();
    for (const { row, dealSides } of cancelled) announcePostCancelled(broadcast, row, dealSides, push, 'SYSTEM');
}

export const PRICE_FROZEN_ERROR = word('This post has a deal in progress, so its price can’t change until that deal is finished. To change the price, cancel or decline the deal first.');

/**
 * A listing's price holds while any deal on it is open: asked for and waiting ('requested'), or with the Beans held
 * ('pending'). The deal was struck at that price and its row keeps it (credits for its hours); a price edited under it
 * told the other side something they never agreed to (FABLE-sec-money MEDIUM 2). Completion no longer reads the
 * listing's price at all (engine/escrow.ts completePostTransaction); this keeps what the post shows true to the deal.
 * Every kind of listing a deal can be made on, Offer or Need, the author's side either way. Only a real change is
 * refused: an edit that sends the same price back (every edit form does) goes through. Before anything is written.
 */
function assertPriceNotFrozen(id: string, existingPost: MarketplacePost, updates: Partial<MarketplacePost>): void {
    const creditsChange = updates.price_c !== undefined && Number(updates.price_c) !== Number(existingPost.price_c);
    const unitChange = updates.priceType !== undefined && updates.priceType !== existingPost.priceType;
    if (!creditsChange && !unitChange) return;
    // A standing deal's periods don't freeze it (DESIGN-standing-deals-fable §2.4): the standing deal keeps the price per
    // period its payer signed for (standing_deals.beans_per_period_c), whatever the listing says after.
    const open = db.prepare(
        "SELECT 1 FROM marketplace_transactions WHERE post_id = ? AND status IN ('requested', 'pending') AND standing_id IS NULL LIMIT 1"
    ).get(id);
    if (open) throw Object.assign(new Error(PRICE_FROZEN_ERROR), { status: 409, statusCode: 409, code: 'price_frozen' });
}

// LENDABLE OFFERS (scratch/tools/DESIGN-tool-library-fable.md §2.4; DESIGN-shops-and-tools-fable.md §12 S3). Only an Offer
// is lent; its fee is one fee (Free is 0 Beans), per day or per week; and it is repeatable too (schema.sql), so every app
// that predates lending puts it back on its board after each deal. What a loan does to the post after a deal is
// engine/escrow.ts's.
export const LEND_OFFERS_ONLY = 'Only an Offer can be lent';
export const LEND_PRICE_TYPE_REFUSED = "A loan's fee is one fee (Free is 0 Beans), per day or per week";
export const LEND_TERMS_FROZEN = 'Someone has asked to borrow this or has it now, so its loan terms can’t change until that loan is finished. To change them, cancel or decline it first.';

/** A listing's lend columns as stored: all four set on a lendable Offer, 0 and NULLs on every other post. */
interface LendColumns {
    lendable: 0 | 1;
    lend_max_days: number | null;
    lend_terms: string | null;
    replacement_value: string | null;
}
const NOT_LENT: LendColumns = { lendable: 0, lend_max_days: null, lend_terms: null, replacement_value: null };

/**
 * A new listing's lend columns. Every term is checked whatever the flag (engine/post-fields.ts), so a number sent as a
 * replacement value is refused, never stored; without `lendable: true` none is stored, since a listing not lent has no
 * terms.
 */
function lendColumnsOnCreate(type: string, priceType: string, options: LendFieldsIn | undefined): LendColumns {
    const fields: LendFieldsIn = {
        lendable: options?.lendable, lendMaxDays: options?.lendMaxDays, lendTerms: options?.lendTerms, replacementValue: options?.replacementValue,
    };
    assertLendFields(fields);
    if (fields.lendable !== true) return NOT_LENT;
    if (type !== 'offer') throw new Error(LEND_OFFERS_ONLY);
    if (!isLendablePriceType(priceType)) throw new Error(LEND_PRICE_TYPE_REFUSED);
    return {
        lendable: 1,
        lend_max_days: (fields.lendMaxDays as number | null | undefined) ?? null,
        lend_terms: (fields.lendTerms as string | null | undefined) ?? null,
        replacement_value: (fields.replacementValue as string | null | undefined) ?? null,
    };
}

/**
 * An edit's lend columns, or null when it leaves them as they are. Refused before anything is written: a term that isn't
 * one, lending asked of anything but an Offer, a lendable Offer priced by the hour or the month, and any real change of the
 * loan's terms (lent or not, the longest loan, the terms, the replacement value) while someone has asked for it or has it,
 * as its price is (assertPriceNotFrozen): the borrower agreed to those. Sets `updates.repeatable` to what a lendable Offer
 * is, and a post that stops being lent goes back to one-off unless the edit says repeatable.
 */
function lendColumnsOnEdit(id: string, existing: MarketplacePost, updates: Record<string, any>): LendColumns | null {
    const fields: LendFieldsIn = {
        lendable: updates.lendable, lendMaxDays: updates.lendMaxDays, lendTerms: updates.lendTerms, replacementValue: updates.replacementValue,
    };
    assertLendFields(fields);
    const wasLent = existing.lendable === true;
    const lent = fields.lendable !== undefined ? fields.lendable === true : wasLent;
    if (!lent && !wasLent) return null;
    if (lent && existing.type !== 'offer') throw new Error(LEND_OFFERS_ONLY);
    if (lent && !isLendablePriceType(updates.priceType ?? existing.priceType)) throw new Error(LEND_PRICE_TYPE_REFUSED);

    const next: LendColumns = !lent ? NOT_LENT : {
        lendable: 1,
        lend_max_days: fields.lendMaxDays !== undefined ? (fields.lendMaxDays as number | null) : (existing.lendMaxDays ?? null),
        lend_terms: fields.lendTerms !== undefined ? (fields.lendTerms as string | null) : (existing.lendTerms ?? null),
        replacement_value: fields.replacementValue !== undefined ? (fields.replacementValue as string | null) : (existing.replacementValue ?? null),
    };
    const changed = lent !== wasLent
        || next.lend_max_days !== (existing.lendMaxDays ?? null)
        || next.lend_terms !== (existing.lendTerms ?? null)
        || next.replacement_value !== (existing.replacementValue ?? null);
    if (changed && db.prepare(
        "SELECT 1 FROM marketplace_transactions WHERE post_id = ? AND status IN ('requested', 'pending') LIMIT 1"
    ).get(id)) {
        throw Object.assign(new Error(LEND_TERMS_FROZEN), { status: 409, statusCode: 409, code: 'lend_terms_frozen' });
    }
    updates.repeatable = lent ? true : updates.repeatable === true;
    return next;
}

/**
 * A repeating event whose date has ended since the last minute roll is moved to its next date first (event-series-roll.ts
 * rollDueSeries, main server only), so an edit or an RSVP in that minute is for the date the card is about to show, not
 * refused as ended while the event chat calls the same series open (event-thread.ts seriesContinues).
 */
function rollIfDue(broadcast: BroadcastFn | undefined, id: string): void {
    const r = db.prepare("SELECT event_repeat, event_end_at FROM posts WHERE id = ? AND type = 'event'").get(id) as { event_repeat: string | null; event_end_at: string | null } | undefined;
    if (r?.event_repeat && r.event_end_at && Date.parse(r.event_end_at) <= Date.now()) rollDueSeries(broadcast);
}

/** What a keeper's edit of a closed enterprise's listing answers, as its lifecycle routes do (routes/treasury.ts). */
export const ENTERPRISE_CLOSED_TO_EDITS = word('This enterprise has been closed, so it can no longer be modified.');
export const ENTERPRISE_CLOSED_CODE = 'enterprise_closed';

/**
 * Resolves who is mutating a post (editing, pausing, or resuming): either the author themselves, or an entitled keeper
 * of the enterprise that authored it, signed with the keeper's own key.
 *
 * For a keeper:
 *  - Only on a public, local post (an enterprise's Offer or Need).
 *  - The keeper must be an active member of this node (assertNodeMember).
 *  - If the enterprise is closed, mutation is refused with ENTERPRISE_CLOSED_CODE (403).
 *
 * Returns `{ authorPublicKey: string, isKeeper: boolean }` where `authorPublicKey` is the post's real author (the enterprise
 * for a keeper), or `null` if the caller is not entitled to mutate this post.
 */
export function resolvePostMutator(
    post: { author_pubkey?: string; authorPublicKey?: string; audience_scope?: string | null; audienceScope?: string | null; origin_node?: string | null; originNode?: string | null },
    claimedAuthorPublicKey: string,
    actorPubkey?: string,
    keeps?: (enterprisePubkey: string) => boolean,
): { authorPublicKey: string; isKeeper: boolean } | null {
    const postAuthor = post.authorPublicKey ?? post.author_pubkey;
    if (!postAuthor) return null;
    const audienceScope = post.audienceScope ?? post.audience_scope;
    const originNode = post.originNode ?? post.origin_node;

    if (postAuthor === claimedAuthorPublicKey) {
        // Their own post, from its author only while a member here: an edit publishes under their name (4109713263).
        assertNodeMember(claimedAuthorPublicKey);
        return { authorPublicKey: postAuthor, isKeeper: false };
    }

    if (actorPubkey && keeps && audienceScope === 'public' && !originNode && keeps(postAuthor)) {
        // A keeper acting on their enterprise's Offer or Need, signed with their own key as the phone and the web send it
        // (the signature middleware refuses the enterprise's key in a body). Entitled as the enterprise's create and
        // remove routes entitle them; the post stays the enterprise's. A group's or a direct post stays its author's
        // alone, and anyone else is answered as before.
        assertNodeMember(actorPubkey);
        // Closed, it takes no edit or pause/resume, as it takes no new listing (routes/treasury.ts requireOperator, assertMemberActive).
        const status = (db.prepare('SELECT status FROM members WHERE public_key = ?').get(postAuthor) as { status: string | null } | undefined)?.status;
        if (status === 'disabled' || status === 'suspended' || status === 'pruned' || status === 'completed') {
            throw Object.assign(new Error(ENTERPRISE_CLOSED_TO_EDITS), { status: 403, statusCode: 403, code: ENTERPRISE_CLOSED_CODE });
        }
        return { authorPublicKey: postAuthor, isKeeper: true };
    }

    return null;
}

/**
 * `keeps`: whether the signed caller (`actorPubkey`) keeps this enterprise, as state-engine canOperateTreasury says. Passed
 * in, not imported: state-engine imports this module. Only a route's signed caller has one.
 */
export function updatePost(broadcast: BroadcastFn, id: string, authorPublicKey: string, updates: Partial<MarketplacePost> & { pollOptions?: Array<{ id: string; text: string }> }, push?: PushFn, actorPubkey?: string, out?: EventTimeOut, keeps?: (enterprisePubkey: string) => boolean): MarketplacePost | null {
    // Who made the edit, for the change notification: never notify the person who caused it. `actorPubkey`
    // is the signed caller when a route has one — a keeper editing an enterprise's event sends the
    // ENTERPRISE as `authorPublicKey`, and `authorPublicKey` is rewritten below anyway so the UPDATE's WHERE
    // matches for a keeper or convenor. Falling back to `authorPublicKey` keeps direct engine callers working.
    const actorPublicKey = actorPubkey || authorPublicKey;
    rollIfDue(broadcast, id);
    const eventRow = db.prepare("SELECT type, active, status, event_state, event_end_at, author_pubkey, audience_scope, target_group_id FROM posts WHERE id = ?").get(id) as any;
    if (eventRow?.type === 'event') {
        // A convenor whose account is suspended hosts none of their group's events until it ends: refused, saying why,
        // rather than answered as someone who never hosted it.
        assertConvenorHostNotPaused(eventRow, authorPublicKey);
        // Every host may edit, not only the author (§2.2) — so the author check below is the host check.
        if (!isEventHost(db, eventRow, authorPublicKey)) return null;
        // Only from a member of this node, whichever host: the edit goes out under the author's name and moves everyone
        // going. A convenor's group row outlasts a prune (4109566615), and so does the author's own event when a prune
        // left it paused (4109713263). A keeper sends the enterprise's own key (the author), and isEventHost's keeper
        // branch already needs an active keeper. Suspended and disabled hosts pass, as before.
        assertNodeMember(authorPublicKey);
        if (eventRow.event_state === 'cancelled' || eventRow.status === 'cancelled' || !eventRow.active) {
            throw new Error(word('Cannot edit a cancelled event'));
        }
        if (eventRow.event_end_at && Date.parse(eventRow.event_end_at) <= Date.now()) {
            throw new Error(word('Cannot edit an event that has ended'));
        }
    }
    const existingPost = getPosts(db, { id, includeAllScopes: true })[0] ?? null;
    if (!existingPost) return null;
    // A keeper who edits their enterprise's listing pays for the photos they bring in (photo-upload-budget.ts), as for its
    // logo; any other edit charges the author, as before.
    let keeperPays: string | null = null;
    if (existingPost.type === 'event') {
        authorPublicKey = existingPost.authorPublicKey;
    } else {
        const mutator = resolvePostMutator(existingPost, authorPublicKey, actorPubkey, keeps);
        if (!mutator) return null;
        authorPublicKey = mutator.authorPublicKey;
        if (mutator.isKeeper && actorPubkey) keeperPays = actorPubkey;
    }
    // G3: an edit goes out under the author's name, so a muted author's post takes none, whoever makes it: a keeper
    // or convenor editing a muted enterprise's or member's event is refused as the author would be. The route checks
    // the actor's own mute.
    assertNotMuted(authorPublicKey);

    if (existingPost.audienceScope !== 'public') {
        delete updates.reach;
        delete (updates as any).reachPeers;
    }

    if (existingPost.type === 'poll') {
        if (existingPost.status !== 'active') {
            throw new Error(word('Cannot edit a closed poll'));
        }
        const voteCountRow = db.prepare("SELECT COUNT(*) as c FROM poll_votes WHERE post_id = ?").get(id) as any;
        // Whether a poll offers Other decides how each ballot is kept, so it is as fixed as the ballot itself.
        if (voteCountRow.c > 0 && (updates as any).pollOther !== undefined && ((updates as any).pollOther === true) !== (pollOtherOption(existingPost.pollOptions) !== null)) {
            throw new Error(word('Cannot edit poll options once votes have been cast'));
        }
        const hasVotes = (voteCountRow?.c || 0) > 0;
        if (hasVotes) {
            if (updates.title !== undefined && updates.title !== existingPost.title) {
                throw new Error(word('Cannot edit poll question once votes have been cast'));
            }
            if (updates.pollOptions !== undefined) {
                throw new Error(word('Cannot edit poll options once votes have been cast'));
            }
            // Whether it is an open vote is what every voter was told when they voted: never changed after the first.
            if (updates.pollOpenVote !== undefined && (updates.pollOpenVote === true) !== !!existingPost.pollOpenVote) {
                throw new Error(word('Cannot change whether a poll is an open vote once votes have been cast'));
            }
        }
        // Enforce poll isolation during updates
        delete updates.price_c;
        delete updates.lat;
        delete updates.lng;
        delete updates.photos;
        delete updates.photoFocus;
        delete updates.category;
        delete updates.priceType;
        delete updates.repeatable;
        delete updates.cashAlsoNeeded;
        delete updates.reach;
        delete (updates as any).reachPeers;
    }

    // Events: the host may edit everything, RSVPs or not. A change of time or place marks the event
    // UPDATED; title, description, photo and note changes are silent (§2.2).
    const eventFields: string[] = [];
    const eventValues: any[] = [];
    // Set when this edit moved the time or the pin/place name — the only edits that notify (decision 29).
    let eventTimeOrPlaceChanged = false;
    // The event's date moved: its RSVPs and reminder marks go with it (engine/event-series-roll.ts moveOccurrence).
    let occurrenceMove: { from: string; to: string } | null = null;
    // The edit leaves the event repeating: its undated RSVPs (from before occurrence_at) get its date (stampUndatedRsvps).
    let stampSeriesAt: string | null = null;
    // Set when the host ticked or unticked "Only people I let in": who sits in the chat follows (syncEventThreadMembership).
    let hostLetsInChanged = false;
    // Set when it went from ticked to unticked: the chat so far opens to everyone Going, and a line in it says so.
    let hostOpenedChat = false;
    if (existingPost.type === 'event') {
        delete updates.price_c;
        delete updates.category;
        delete updates.priceType;
        delete updates.repeatable;
        delete updates.cashAlsoNeeded;
        delete updates.reach;
        delete (updates as any).reachPeers;
        delete (updates as any).pollOptions;

        const raw = updates as any;
        const prevStart = existingPost.eventStartAt!;
        const prevEnd = existingPost.eventEndAt!;
        // Online or in person (DESIGN-event-times §9): an online event holds no pin, no place name, and may hold a link.
        const prevOnline = existingPost.eventOnline === true;
        const nextOnline = raw.eventOnline !== undefined ? raw.eventOnline === true : prevOnline;
        if (nextOnline) { updates.lat = null as any; updates.lng = null as any; }

        const nextLat = updates.lat !== undefined ? updates.lat : existingPost.lat;
        const nextLng = updates.lng !== undefined ? updates.lng : existingPost.lng;
        if (!nextOnline) assertEventPin(nextLat, nextLng);
        const pinMoved = nextLat !== existingPost.lat || nextLng !== existingPost.lng;

        // The zone: the one the app sent, never replaced; else the new pin's, when the pin moved into another zone (an old
        // client's nudge within the zone keeps a zone the host picked); else the event's own, or (an event from before
        // zones) its pin's, or UTC.
        const sentTz = cleanEventTz(raw.eventTz);
        const newPinZone = pinMoved && !nextOnline ? zoneOfPin(nextLat, nextLng) : null;
        const keptTz = sentTz
            ?? (newPinZone && newPinZone !== zoneOfPin(existingPost.lat, existingPost.lng) ? newPinZone : null)
            ?? existingPost.eventTz
            ?? null;
        // An online event's clock with no zone named anywhere is refused, as at create, not read as UTC.
        if (nextOnline && !keptTz && (clockSent(raw.eventStartLocal) || clockSent(raw.eventEndLocal))) throw new Error(EVENT_ZONE_REFUSED);
        const nextTz = keptTz ?? defaultEventTz(nextOnline, nextLat, nextLng);

        let nextStart = prevStart;
        let startAdjusted: EventClockAdjustment | null = null;
        let endAdjusted: EventClockAdjustment | null = null;
        if (clockSent(raw.eventStartLocal)) {
            const resolved = instantOfClock(raw.eventStartLocal, nextTz, 'Start time');
            nextStart = resolved.instant;
            startAdjusted = adjustmentOf(raw.eventStartLocal, resolved);
        } else if (raw.eventStartAt !== undefined) {
            nextStart = parseEventTime(raw.eventStartAt, 'Start time');
        } else if ((sentTz || existingPost.eventRepeat) && existingPost.eventStartLocal && nextTz !== existingPost.eventTz) {
            // A new zone with the clock kept: the same clock, somewhere else, is another instant (§2 Edit); a clock that
            // the new zone skips is said, like one the host typed. A repeating event keeps it for a zone that came with its
            // pin too, sent by nobody: its rule holds the clock of every date, and the start must read the same.
            const resolved = instantOfClock(existingPost.eventStartLocal, nextTz, 'Start time');
            nextStart = resolved.instant;
            startAdjusted = adjustmentOf(existingPost.eventStartLocal, resolved);
        }
        if (nextStart !== prevStart && Date.parse(nextStart) <= Date.now()) {
            throw new Error(word('An event must start in the future'));
        }
        let nextEnd: string;
        if (clockSent(raw.eventEndLocal)) {
            const resolved = instantOfClock(raw.eventEndLocal, nextTz, 'End time');
            nextEnd = resolved.instant;
            endAdjusted = adjustmentOf(raw.eventEndLocal, resolved);
        } else if (raw.eventEndLocal === '') {
            nextEnd = resolveEventEnd(nextStart, null);
        } else if (raw.eventEndAt === undefined) {
            // Moving the start without naming an end keeps the event's length.
            nextEnd = nextStart === prevStart
                ? prevEnd
                : new Date(Date.parse(nextStart) + (Date.parse(prevEnd) - Date.parse(prevStart))).toISOString();
        } else {
            nextEnd = resolveEventEnd(nextStart, raw.eventEndAt);
        }
        if (Date.parse(nextEnd) <= Date.parse(nextStart)) throw new Error(word('An event must end after it starts'));

        let placeChanged = pinMoved || nextOnline !== prevOnline;
        if (nextOnline) {
            eventFields.push('event_place_name = ?'); eventValues.push(null);
        } else if (raw.eventPlaceName !== undefined) {
            const nextPlace = cleanPlaceName(raw.eventPlaceName);
            if (nextPlace !== (existingPost.eventPlaceName ?? null)) placeChanged = true;
            eventFields.push('event_place_name = ?'); eventValues.push(nextPlace);
        }
        if (raw.eventPrivateNote !== undefined) {
            eventFields.push('event_private_note = ?'); eventValues.push(cleanPrivateNote(raw.eventPrivateNote));
        }
        if (!nextOnline) {
            eventFields.push('event_link = ?'); eventValues.push(null);
        } else if (raw.eventLink !== undefined) {
            eventFields.push('event_link = ?'); eventValues.push(cleanEventLink(raw.eventLink));
        }
        // Silent like the note (no UPDATED, no push: docs/events-on-the-map.md §2.2): who reads the note is the host's to
        // change. Left out, or not true/false: unchanged.
        const nextLetsIn = hostLetsInOf(raw.eventHostLetsIn);
        delete raw.eventHostLetsIn;
        if (nextLetsIn !== null) {
            eventFields.push('event_host_lets_in = ?'); eventValues.push(nextLetsIn);
            hostLetsInChanged = nextLetsIn !== (existingPost.eventHostLetsIn ? 1 : 0);
            hostOpenedChat = hostLetsInChanged && nextLetsIn === 0;
        }
        const timeChanged = nextStart !== prevStart || nextEnd !== prevEnd;
        // The clocks are read off the instants only when the time, zone, pin or online flag changed, or the row has none
        // yet (an event from before them): a title-only edit after a zone's rules change leaves the in-person clock as the
        // host set it (§1, the clock wins), for the boot re-resolve to settle.
        const clocksMissing = !existingPost.eventStartLocal || !existingPost.eventEndLocal || !existingPost.eventTz;
        if (timeChanged || nextTz !== existingPost.eventTz || pinMoved || nextOnline !== prevOnline || clocksMissing) {
            eventFields.push('event_start_local = ?', 'event_end_local = ?', 'event_tz = ?', 'event_online = ?');
            eventValues.push(instantToLocal(nextStart, nextTz), instantToLocal(nextEnd, nextTz), nextTz, nextOnline ? 1 : 0);
        }
        // A repeating event's rule, its last date and its cancelled dates (§8): written when the rule, the date or the time
        // changed; a rule the new first date is not on is refused. A rule taken off makes it a one-off.
        const seriesCells = seriesOnEdit(existingPost, raw.eventRepeat, raw.eventRepeatUntil,
            {
                start: clockSent(raw.eventStartLocal) ? raw.eventStartLocal : raw.eventStartAt !== undefined ? instantToLocal(nextStart, nextTz) : null,
                end: clockSent(raw.eventEndLocal) ? raw.eventEndLocal : raw.eventEndAt !== undefined ? instantToLocal(nextEnd, nextTz) : null,
            },
            { startLocal: instantToLocal(nextStart, nextTz), endLocal: instantToLocal(nextEnd, nextTz), tz: nextTz, timeChanged });
        if (seriesCells) {
            if (seriesCells.repeat && nextOnline && !keptTz) throw new Error(EVENT_ZONE_REFUSED);
            eventFields.push('event_repeat = ?', 'event_repeat_until = ?', 'event_repeat_skips = ?');
            eventValues.push(seriesCells.repeat, seriesCells.until, seriesCells.skips);
        }
        if (nextStart !== prevStart) occurrenceMove = { from: prevStart, to: nextStart };
        if (seriesCells ? !!seriesCells.repeat : !!existingPost.eventRepeat) stampSeriesAt = nextStart;
        noteTimeAdjusted(out, startAdjusted, endAdjusted);
        eventFields.push('event_start_at = ?', 'event_end_at = ?'); eventValues.push(nextStart, nextEnd);
        if (timeChanged || placeChanged) {
            eventFields.push("event_state = 'updated'");
            eventTimeOrPlaceChanged = true;
        }
    }

    assertPriceNotFrozen(id, existingPost, updates);
    const lendCells = lendColumnsOnEdit(id, existingPost, updates as Record<string, any>);
    // A price for each one (engine/per-item.ts): the price for all as it will be, and the count's guarded write, or null.
    const itemCells = itemColumnsOnEdit(existingPost, updates as Record<string, any>);
    // Its shop (the edit's "Put this in your shop" toggle, engine/shops.ts): put in, held to the create's rules; taken out
    // (null); or, unnamed, left as it is.
    const nextShop = shopOnEdit(existingPost, (updates as { shopId?: unknown }).shopId);

    let uploadPhotoBytes: number | undefined;
    // Each photo of the edit's list: the slot of this post's photo it hands back unchanged (its URL), or null for a new one.
    let keptFrom: Array<number | null> | null = null;
    if (updates.photos !== undefined && Array.isArray(updates.photos)) {
        if (existingPost.photos && existingPost.photos.length > 0 && updates.photos.length === 0) {
            throw new Error(word('Add a photo first'));
        }
        uploadPhotoBytes = incomingPhotosBytes(updates.photos.slice(0, 5));
        // A client that is not changing a photo sends back the URL it was given, and this turns it into the
        // photo again. Once the row is evacuated the bytes come from the store — `photoDataOf` rebuilds the
        // exact data URL the row used to hold, so an unchanged photo re-stores as the same object under the
        // same content-addressed key and the edit costs nothing.
        const store = getImageStore();
        const existingByOrder = new Map<number, string>(
            (db.prepare(`SELECT order_num, photo_data, storage_key, sha256, bytes, mime FROM post_photos WHERE post_id=?`).all(id) as any[])
                .flatMap(r => {
                    // A row whose object has vanished must not make the whole post uneditable — this loop
                    // runs over EVERY row of the post, not only the ones the client sent back, so one lost
                    // object would otherwise 500 every photo edit, including the one that removes it.
                    // The photo route answers 503 for this and the sync export drops the row; here the order
                    // is simply left out. A client URL pointing at it then falls through unchanged and
                    // `validatePostPhotos` rejects it only if the client actually kept that photo. Replacing
                    // or dropping it goes through, and the row is rewritten.
                    let data: string | null;
                    try {
                        data = photoDataOf(r, store);
                    } catch (e) {
                        console.error(`[Posts] Could not read photo ${r.order_num} of post ${id} out of the image store; leaving it out of this edit:`, e);
                        return [];
                    }
                    return data ? [[r.order_num, data] as [number, string]] : [];
                })
        );
        const slots: Array<number | null> = [];
        updates.photos = updates.photos.map(p => {
            const m = typeof p === 'string' ? p.match(/(?:^|[a-z][a-z0-9+.-]*:\/\/[^/\s]*)\/api\/marketplace\/posts\/([^/]+)\/photos\/(\d+)(?:\?.*)?$/i) : null;
            if (m && m[1] === id) {
                const data = existingByOrder.get(Number(m[2]));
                if (data) { slots.push(Number(m[2])); return data; }
            }
            slots.push(null);
            return p;
        });
        keptFrom = slots;
        validatePostPhotos(updates.photos);
    }

    // An edit that takes the pin away, on a node that syncs by area, puts the listing at its author's area, as a new one
    // with no place is (placelessListingArea). An event keeps its pin (assertEventPin), or none online; a poll's place is never edited.
    if (existingPost.type !== 'event' && (updates.lat === null || updates.lng === null)) {
        const area = placelessListingArea(existingPost.authorPublicKey);
        if (area) { updates.lat = area.lat; updates.lng = area.lng; }
    }

    const fields: string[] = [];
    const values: any[] = [];

    if (updates.title !== undefined) { fields.push('title = ?'); values.push(updates.title); }
    if (updates.description !== undefined) { fields.push('description = ?'); values.push(updates.description); }
    if (updates.category !== undefined) { fields.push('category = ?'); values.push(updates.category); }
    if (updates.price_c !== undefined) { fields.push('price_c = ?'); values.push(updates.price_c); }
    if (updates.priceType !== undefined) { fields.push('price_type = ?'); values.push(updates.priceType); }
    if (updates.repeatable !== undefined) { fields.push('repeatable = ?'); values.push((updates.repeatable === true || (updates.repeatable as any) === 'true') ? 1 : 0); }
    // The string "false" is truthy, so a stringified payload could never CLEAR the flag.
    // Normalise the same way the create route does.
    if (updates.cashAlsoNeeded !== undefined) { fields.push('cash_also_needed = ?'); values.push((updates.cashAlsoNeeded === true || (updates.cashAlsoNeeded as any) === 'true') ? 1 : 0); }
    if (updates.lat !== undefined) { fields.push('lat = ?'); values.push(updates.lat); }
    if (updates.lng !== undefined) { fields.push('lng = ?'); values.push(updates.lng); }
    if (lendCells) {
        fields.push('lendable = ?', 'lend_max_days = ?', 'lend_terms = ?', 'replacement_value = ?');
        values.push(lendCells.lendable, lendCells.lend_max_days, lendCells.lend_terms, lendCells.replacement_value);
    }
    // The count is never written blind (writeItemCount, in the transaction below); leaving Each clears it with the other two.
    if (itemCells) {
        fields.push('lot_price_c = ?', 'lot_units = ?');
        values.push(itemCells.cols.lot_price_c, itemCells.cols.lot_units);
        if (itemCells.cols.units_left === null) fields.push('units_left = NULL');
    }
    // Out of its shop, or into another, it is featured in none (engine/shops.ts featureOffer): the stamp goes with the shop.
    if (nextShop !== undefined) { fields.push('shop_id = ?', 'featured_at = NULL'); values.push(nextShop); }
    // A copy's price at home, as engine/event-copy.ts copyUpdates held it. Nothing else holds one.
    if (existingPost.shownFromHost !== undefined && typeof updates.shownPrice === 'string') { fields.push('shown_price = ?'); values.push(updates.shownPrice); }

    // The creator may still change the ballot while nobody has voted (refused above once anyone has). Only `true` opens it.
    if (existingPost.type === 'poll' && updates.pollOpenVote !== undefined) {
        fields.push('poll_open_vote = ?');
        values.push(updates.pollOpenVote === true ? 1 : 0);
    }

    // A ballot flipped, or Other switched, with no new answers sent: the same answers under new ids, so a card from before
    // this edit can't cast a vote it would describe wrongly (a typed Other under a name it said was anonymous). Every path
    // here: the assistant's update_post sends its own new ids, the signed route may send none.
    const hadOther = pollOtherOption(existingPost.pollOptions) !== null;
    const wantsOther = (updates as any).pollOther === undefined ? hadOther : (updates as any).pollOther === true;
    const ballotFlips = updates.pollOpenVote !== undefined && (updates.pollOpenVote === true) !== (existingPost.pollOpenVote === true);
    if (existingPost.type === 'poll' && updates.pollOptions === undefined && (ballotFlips || wantsOther !== hadOther)) {
        const stamp = crypto.randomBytes(4).toString('hex');
        updates.pollOptions = (existingPost.pollOptions ?? []).filter(o => o.other !== true).map((o, idx) => ({ id: `opt_${stamp}_${idx + 1}`, text: o.text }));
    }
    if (existingPost.type === 'poll' && updates.pollOptions !== undefined) {
        const rawOpts = updates.pollOptions;
        if (!Array.isArray(rawOpts) || rawOpts.length < 2 || rawOpts.length > 4) {
            throw new Error(word('Polls must have between 2 and 4 options'));
        }
        const seenIds = new Set<string>();
        const cleanPollOptions = (rawOpts as any[]).map((opt: any, idx: number) => {
            const text = typeof opt === 'string' ? opt.trim() : (typeof opt?.text === 'string' ? opt.text.trim() : '');
            if (!text || text.length > 80) {
                throw new Error(word('Poll options must be between 1 and 80 characters'));
            }
            const rawId = (typeof opt === 'object' && opt?.id) ? String(opt.id).trim() : `opt_${idx + 1}`;
            const optId = /^[a-zA-Z0-9_-]{1,32}$/.test(rawId) ? rawId : `opt_${idx + 1}`;
            if (seenIds.has(optId)) {
                throw new Error(`Duplicate option ID detected: ${optId}`);
            }
            seenIds.add(optId);
            return { id: optId, text };
        });
        fields.push('poll_options = ?');
        // Other takes a new id with every edit of the answers, as they do (update_post's rule, #2733).
        values.push(JSON.stringify(wantsOther ? withPollOther(cleanPollOptions) : cleanPollOptions));
    }

    // #143 step 4. BOTH columns always move together, through the same normaliser the create path uses —
    // otherwise switching 'peers' → 'everywhere' would leave a stale peer list behind, and a client sending
    // only `reachPeers` could leave a listing claiming named peers that no longer match the reach.
    // `reachPeers` alone is accepted so a member can edit the named list without restating the reach.
    if (updates.reach !== undefined || (updates as any).reachPeers !== undefined) {
        const nextReach = updates.reach !== undefined ? updates.reach : existingReach(id);
        const norm = normaliseReach(nextReach, (updates as any).reachPeers ?? existingReachPeers(id));
        fields.push('reach = ?'); values.push(norm.reach);
        fields.push('reach_peers = ?'); values.push(norm.reachPeers);
    }

    fields.push(...eventFields);
    values.push(...eventValues);

    const now = new Date().toISOString();
    fields.push('updated_at = ?');
    values.push(now);

    const newTitle = updates.title ?? existingPost.title;
    const newDesc = updates.description ?? existingPost.description;
    const newCat = updates.category ?? existingPost.category;
    // Its tags, as the edit sets them (held to the library by state-engine's updatePost, post-fields.ts) or as they are.
    const newTags = updates.tags !== undefined ? assertPostTags(updates.tags, existingPost.tags ?? []) : existingPost.tags ?? [];
    if (updates.tags !== undefined) { fields.push('tags = ?'); values.push(storedPostTags(newTags)); }
    // The tags its author typed, the same way: an edit that names none leaves them, [] or null clears them.
    const newFreeTags = updates.freeTags !== undefined ? assertFreeTags(updates.freeTags, existingPost.freeTags ?? []) : existingPost.freeTags ?? [];
    if (updates.freeTags !== undefined) { fields.push('free_tags = ?'); values.push(storedFreeTags(newFreeTags)); }
    const newKeywords = postSearchKeywords(newTitle, newDesc, newCat, newTags, newFreeTags);
    fields.push('search_keywords = ?');
    values.push(newKeywords);
    const nextFocus = photoFocusOnEdit(existingPost.photoFocus ?? null, (updates as { photoFocus?: unknown }).photoFocus,
        keptFrom, Array.isArray(updates.photos) ? updates.photos.length : (existingPost.photos?.length ?? 0));
    if (nextFocus !== undefined) { fields.push('photo_focus = ?'); values.push(nextFocus); }

    values.push(id, authorPublicKey);

    // Outside the transaction, like the create path: see storedPhotoColumns.
    const nextPhotoColumns = (updates.photos !== undefined && Array.isArray(updates.photos))
        ? storedPhotoColumns(id, updates.photos.slice(0, 5), keeperPays ?? authorPublicKey, uploadPhotoBytes)
        : null;

    let openedLine: EventThreadMessage | null = null;
    // An edit of the typed tags starts a word's week on this listing now, however old the listing (engine/free-tags.ts): the
    // pass before marks a word taken off it since the last count as gone, so putting it back starts again at this edit.
    const freeTagsEdited = updates.freeTags !== undefined;
    if (freeTagsEdited) noteFreeTagsSeen();
    db.transaction(() => {
        db.prepare(`UPDATE posts SET ${fields.join(', ')} WHERE id = ? AND author_pubkey = ?`).run(...values);
        if (itemCells?.count) writeItemCount(id, itemCells.count);
        // Out of a shop that is closed for now: its reopen no longer puts this one back up.
        if (nextShop !== undefined && existingPost.shopId && nextShop !== existingPost.shopId) forgetPausedPost(existingPost.shopId, id);
        if (occurrenceMove) moveOccurrence(id, occurrenceMove.from, occurrenceMove.to);
        if (stampSeriesAt) stampUndatedRsvps(id, stampSeriesAt);
        if (hostLetsInChanged) {
            // Ticked: everyone Going whom the host hasn't let in leaves the chat; unticked: everyone Going is in it.
            const going = db.prepare("SELECT member_pubkey FROM event_rsvps WHERE post_id = ? AND status = 'going'").all(id) as { member_pubkey: string }[];
            for (const g of going) syncEventThreadMembership(id, g.member_pubkey, 'going');
        }
        // Everyone Going now reads every line so far, including ones written under the let-in notice: the chat says so
        // (Marty, 15 Oct, board card privacy-global-calls; the #1953 review's N1).
        if (hostOpenedChat) openedLine = writeEventOpenedLine(id);

        if (nextPhotoColumns) writePostPhotoRows(id, nextPhotoColumns, now);
    })();
    if (freeTagsEdited) noteFreeTagsSeen();
    if (openedLine) broadcastEventThreadMessage({ broadcast }, id, openedLine);

    // getPosts appends `AND p.id = ?` and posts.id is the primary key, so the row is unique and
    // the old `.find(p => p.id === id)` only re-checked what the SQL already guaranteed.
    bumpPostsVersion();
    const updated = getPosts(db, { id, viewerPubkey: authorPublicKey, includeVoters: true })[0] ?? null;
    if (updated) {
        let recipients: string[] | undefined;
        if (updated.audienceScope === 'group' && updated.targetGroupId) {
            const rows = db.prepare("SELECT member_pubkey FROM group_members WHERE group_id = ? AND status = 'active'").all(updated.targetGroupId) as any[];
            recipients = rows.map(r => r.member_pubkey);
        } else if (updated.audienceScope === 'direct') {
            recipients = Array.from(new Set([updated.authorPublicKey, updated.targetPubkey, updated.assignedTo].filter(Boolean) as string[]));
        }
        broadcast({ type: 'post_updated', post: publicBroadcastPost(updated) }, recipients);
        // Time or place moved: tell everyone going, and nobody else (§2.2). A title, description, photo or
        // note edit is silent, which is why this sits behind the same flag that sets the UPDATED badge.
        if (updated.type === 'event' && eventTimeOrPlaceChanged) {
            notifyEventChange(push, 'updated', id, updated.title, actorPublicKey);
        }
    }
    return updated ? forActor(updated, actorPublicKey) : null;
}

/**
 * RSVP to an event: `going`, `interested`, or null for "not going", which deletes the row (§2.2).
 * One tap, no host approval. Modelled on votePoll.
 *
 * Where the host lets people in (DESIGN-global-member-privacy-fable.md §2.2), Going is still one tap and still counted;
 * the note and the chat wait for the host (letInEvent). The host's own friends are let in as they tap Going (the host
 * already chose them), and the host hears that people are waiting at most once an hour per event (notifyHostWaiting).
 * Interested → Going keeps a let-in; Not going deletes the row, and the let-in with it.
 */
export function rsvpEvent(
    broadcast: BroadcastFn,
    postId: string,
    memberPublicKey: string,
    status: EventRsvpStatus | null,
    signature?: string,
    push?: PushFn,
): { success: boolean; post: MarketplacePost | null } {
    if (status !== null && status !== 'going' && status !== 'interested') {
        throw new Error("RSVP status must be 'going', 'interested' or null");
    }
    assertMemberActive(memberPublicKey);
    const memberRow = db.prepare("SELECT status FROM members WHERE public_key = ?").get(memberPublicKey) as any;
    if (!memberRow || memberRow.status !== 'active') {
        throw new Error(word('Only active members can RSVP to events'));
    }
    rollIfDue(broadcast, postId);

    const row = db.prepare("SELECT id, type, title, active, status, event_state, event_start_at, event_end_at, author_pubkey, created_by, audience_scope, target_group_id, target_pubkey, assigned_to, hidden_by_reports_at, event_host_lets_in, shown_from_host FROM posts WHERE id = ?").get(postId) as any;
    // An event hidden by reports (G3) is not there for anyone but its author, here as when read by id: an RSVP
    // would hand back the whole event. Nor is a group's event for anyone outside the group (engine/post-sight.ts), before
    // its cancellation or its end can say it exists.
    if (!row || row.type !== 'event' || (row.hidden_by_reports_at && row.author_pubkey !== memberPublicKey)
        || postOutOfSight(row, memberPublicKey)) {
        throw new Error(word('Event not found'));
    }
    // A member's copy takes no RSVP, in any state: going is at home, and the answer is the door (engine/event-copy.ts).
    if (row.shown_from_host != null) throw copyRsvpRefusal(row.shown_from_host);
    // "Not going" takes a member's own name off the host's list whatever the event's state: a cancelled event keeps its
    // guest list until the scrub, 30 days after the date it was cancelled from, which can be a year away (the photos/events
    // audit check, 2026-10-17). Only Going or Interested needs an open event.
    const withdrawing = status === null;
    if (!withdrawing && (!row.active || row.status !== 'active' || row.event_state === 'cancelled')) {
        throw new Error(word('This event has been cancelled'));
    }
    const nowIso = new Date().toISOString();
    if (!withdrawing && row.event_end_at && row.event_end_at <= nowIso) {
        throw new Error(word('This event has ended'));
    }
    if (row.audience_scope === 'group') {
        const isMem = row.target_group_id && db.prepare(
            "SELECT 1 FROM group_members WHERE group_id = ? AND member_pubkey = ? AND status = 'active' AND role IN ('convenor', 'member')"
        ).get(row.target_group_id, memberPublicKey);
        if (!isMem && row.author_pubkey !== memberPublicKey) {
            throw new Error(unauthorized(word('Must be an active convenor or member of the group to RSVP to this event')));
        }
    }

    if (signature) {
        try {
            const spkiHeader = Buffer.from('302a300506032b6570032100', 'hex');
            const spki = Buffer.concat([spkiHeader, Buffer.from(memberPublicKey, 'hex')]);
            const publicKeyObject = crypto.createPublicKey({ key: spki, format: 'der', type: 'spki' });
            const valid = crypto.verify(undefined, Buffer.from(`${postId}:${status ?? 'none'}`), publicKeyObject, Buffer.from(signature, 'base64'));
            if (!valid) throw new Error(word('Invalid cryptographic signature for RSVP'));
        } catch (err: any) {
            if (err.message === 'Invalid cryptographic signature for RSVP') throw err;
            throw new Error('Invalid RSVP signature format');
        }
    }

    db.transaction(() => {
        // Atomically re-check the event is still open and bump updated_at so delta sync carries the change.
        const res = withdrawing
            ? db.prepare('UPDATE posts SET updated_at = ? WHERE id = ?').run(nowIso, postId)
            : db.prepare(
                "UPDATE posts SET updated_at = ? WHERE id = ? AND active = 1 AND status = 'active' AND COALESCE(event_state, '') != 'cancelled' AND event_end_at > ?"
            ).run(nowIso, postId, nowIso);
        if (res.changes === 0) {
            throw new Error(word('This event is no longer open'));
        }
        // RSVP writes and their tombstones must be strictly ordered in time, or a replica cannot tell
        // "not going, then going again" from "going, then not going" when both land in one millisecond.
        const rowKey = `${postId}|${memberPublicKey}`;
        const prev = db.prepare(`
            SELECT MAX(ts) AS ts FROM (
                SELECT updated_at AS ts FROM event_rsvps WHERE post_id = ? AND member_pubkey = ?
                UNION ALL
                SELECT deleted_at AS ts FROM tombstones WHERE table_name = 'event_rsvps' AND row_key = ?
            )`).get(postId, memberPublicKey, rowKey) as { ts: string | null } | undefined;
        const writeAt = prev?.ts && prev.ts >= nowIso
            ? new Date(Date.parse(prev.ts) + 1).toISOString()
            : nowIso;
        if (status === null) {
            letInPushSentAt.delete(rowKey);
            const del = db.prepare("DELETE FROM event_rsvps WHERE post_id = ? AND member_pubkey = ?").run(postId, memberPublicKey);
            if (del.changes > 0) {
                db.prepare(`INSERT OR REPLACE INTO tombstones (table_name, row_key, deleted_at) VALUES ('event_rsvps', ?, ?)`).run(rowKey, writeAt);
            }
        } else {
            // For the date the card showed (DESIGN-event-times §2): the event's current start, stamped here, never sent. Read
            // inside the transaction the open-check above holds, so the roll cannot slip between.
            const occurrenceAt = (db.prepare('SELECT event_start_at FROM posts WHERE id = ?').get(postId) as { event_start_at: string | null }).event_start_at;
            db.prepare(`
                INSERT INTO event_rsvps (post_id, member_pubkey, status, signature, occurrence_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(post_id, member_pubkey) DO UPDATE SET
                    status = excluded.status,
                    signature = excluded.signature,
                    occurrence_at = excluded.occurrence_at,
                    updated_at = excluded.updated_at
            `).run(postId, memberPublicKey, status, signature || '', occurrenceAt, writeAt);
            if (status === 'going' && row.event_host_lets_in === 1) {
                const friendOf = hostFriendOf(row, memberPublicKey);
                if (friendOf) {
                    // The same stamp the RSVP above was just written with: one write, as a replica sees it.
                    db.prepare('UPDATE event_rsvps SET let_in_at = ?, let_in_by = ?, updated_at = ? WHERE post_id = ? AND member_pubkey = ? AND let_in_at IS NULL')
                        .run(writeAt, friendOf, writeAt, postId, memberPublicKey);
                }
            }
        }
        // Chat membership follows the RSVP in the same transaction (§2.2): Going adds you to the event
        // chat, Interested and "not going" take you out of it. The host never leaves.
        syncEventThreadMembership(postId, memberPublicKey, status);
    })();

    bumpPostsVersion();
    // Read for the member as their own reads are (where anyone can join, the neighbourhood: engine PostFilter.neighbourhood);
    // the broadcast puts each socket's own place in (state-engine.ts broadcast).
    const updatedPost = getPosts(db, { id: postId, viewerPubkey: memberPublicKey, includeAllScopes: true, neighbourhood: getProfileSwitches().openMembership || undefined })[0];
    // Off a cancelled or ended event's list, the member reads it no more (getPosts: its hosts and the people Going): the
    // host's list changes, and the answer carries no post.
    if (!updatedPost) {
        broadcast({ type: 'post_updated', id: postId }, audienceRecipients(row));
        return { success: true, post: null };
    }
    broadcast({ type: 'post_updated', post: publicBroadcastPost(updatedPost) }, audienceRecipients(row));
    if (status === 'going' && row.event_host_lets_in === 1 && updatedPost.myLetIn === false
        && !isEventHost(db, row, memberPublicKey)) {
        notifyHostWaiting(push, row);
    }
    return { success: true, post: updatedPost };
}

/**
 * The host whose own friends list holds this member, or null (DESIGN-global-member-privacy-fable.md §2.2: the one
 * automatic let-in). The author, and the keeper or convenor who posted it for an enterprise or a group. Nothing else lets
 * anyone in: on a node anyone can join a host knows nobody, and a direct message is a stranger's one tap.
 */
function hostFriendOf(row: { author_pubkey: string; created_by?: string | null }, memberPubkey: string): string | null {
    for (const host of [row.author_pubkey, row.created_by]) {
        if (!host || host === memberPubkey) continue;
        try {
            if (db.prepare('SELECT 1 FROM friends WHERE owner_pubkey = ? AND friend_pubkey = ?').get(host, memberPubkey)) return host;
        } catch { /* table absent on an older schema */ }
    }
    return null;
}

export const EVENT_LET_IN_PUSH_TITLE = "You're in";
export const EVENT_WAITING_PUSH_TITLE = 'People are waiting';
/** At most one "people are waiting" push per event in this long: a crowd of throwaways tapping Going is one push an hour. */
export const EVENT_WAITING_PUSH_EVERY_MS = 60 * 60 * 1000;
const waitingPushSentAt = new Map<string, number>();
/**
 * When each member was last told they were let in to each event (`<post id>|<member>`): at most once per
 * EVENT_WAITING_PUSH_EVERY_MS. A take-back is silent, so a host who takes it back and lets them in again, over and over,
 * pushed them each time (the push audit's item 1: 50 in 0.35 s, to a member who had blocked the host as to anyone). The
 * let-in itself, the note and the chat seat follow every time; only the push waits. Kept in memory, as waitingPushSentAt.
 */
const letInPushSentAt = new Map<string, number>();

/** For a suite: forget when each host was last told, and each member let in, as a restart does. */
export function resetEventWaitingPushes(): void {
    waitingPushSentAt.clear();
    letInPushSentAt.clear();
}

/** Whether `member`, just let in to `postId`, is told now (and if so, noted). */
function letInPushDue(postId: string, member: string, now: number): boolean {
    const key = `${postId}|${member}`;
    const last = letInPushSentAt.get(key);
    if (last !== undefined && now - last < EVENT_WAITING_PUSH_EVERY_MS) return false;
    if (letInPushSentAt.size >= 10_000) {
        for (const [k, t] of letInPushSentAt) if (now - t >= EVENT_WAITING_PUSH_EVERY_MS) letInPushSentAt.delete(k);
    }
    letInPushSentAt.set(key, now);
    return true;
}

/**
 * How many Going members wait for the host to let them in (never the host, never a visitor). On a repeating event, Going
 * for the date it has now (RSVP_IS_CURRENT), as the host's list of who is going reads (getPosts): a regular Going last week
 * and never let in waits again only once they tap Going for this date.
 */
export function eventWaitingCount(row: { id: string; author_pubkey: string; audience_scope?: string | null; target_group_id?: string | null }): number {
    const waiting = db.prepare(`
        SELECT r.member_pubkey FROM event_rsvps r JOIN posts p ON p.id = r.post_id
         WHERE r.post_id = ? AND r.status = 'going' AND r.let_in_at IS NULL AND ${RSVP_IS_CURRENT('r', 'p')}
           AND ${postInSightSql('p', 'r.member_pubkey')}
    `).all(row.id) as { member_pubkey: string }[];
    return waiting.filter(w => !isVisitorKey(db, w.member_pubkey) && !isEventHost(db, row, w.member_pubkey)).length;
}

/**
 * "N people are waiting to be let in to <title>", to the host who posted it, at most once an hour per event
 * (EVENT_WAITING_PUSH_EVERY_MS). Kept in memory: a restart may send one more, never 2,000. Fire-and-forget.
 */
function notifyHostWaiting(push: PushFn | undefined, row: { id: string; title?: string; author_pubkey: string; created_by?: string | null; audience_scope?: string | null; target_group_id?: string | null }): void {
    if (!push) return;
    const now = Date.now();
    const last = waitingPushSentAt.get(row.id);
    if (last !== undefined && now - last < EVENT_WAITING_PUSH_EVERY_MS) return;
    try {
        const n = eventWaitingCount(row);
        if (n === 0) return;
        const host = row.created_by || row.author_pubkey;
        waitingPushSentAt.set(row.id, now);
        const name = (row.title || 'your event').trim() || 'your event';
        push(
            [host],
            '',
            EVENT_WAITING_PUSH_TITLE,
            `${n} ${n === 1 ? 'person is' : 'people are'} waiting to be let in to ${name}`,
            { screen: 'post', postId: row.id },
            EVENT_PUSH_CATEGORY,
            'market.listing',
        );
    } catch (e) {
        console.warn('[Events] waiting notification not sent:', e);
    }
}

export const LET_IN_NOT_GOING = "They haven't tapped Going";
export const LET_IN_ONLY_HOST = 'Only the host can let people in';
export const LET_IN_NOT_ASKED = "This event doesn't wait for the host: everyone going is already in";
export const LET_IN_OUT_OF_SIGHT = "They can't see this event, so they can't be let in";

/**
 * The host lets a Going member in to the note and the chat, or takes it back (`letIn` false), on an event whose host lets
 * people in (DESIGN-global-member-privacy-fable.md §2.2, §2.4). `everyone` lets in every Going member waiting now; people
 * who tap Going later still wait. A host's write on the member's row, so it bumps the row's updated_at (last-write-wins
 * on sync) and the post's, so a phone's delta brings the note. The chat's participants follow in the same transaction.
 * Pushes "<host> let you in to <title>" to each member let in, at most once an hour each (letInPushDue); a take-back is
 * silent.
 */
export function letInEvent(
    postId: string,
    actorPubkey: string,
    target: { memberPublicKey?: string; everyone?: boolean },
    letIn = true,
    push?: PushFn,
): { success: true; post: MarketplacePost; changed: number } {
    let row: ReturnType<typeof loadEventForThread>;
    try {
        row = loadEventForThread(postId);
    } catch {
        throw new Error(word('Event not found'));
    }
    if (eventUnknownTo(row, actorPubkey)) throw new Error(word('Event not found'));
    if (convenorHostPaused(db, row, actorPubkey)) throw new Error(CONVENOR_POWERS_PAUSED);
    if (!isEventHost(db, row, actorPubkey)) throw new Error(LET_IN_ONLY_HOST);
    assertNodeMember(actorPubkey);
    if (!row.active || row.status !== 'active' || row.event_state === 'cancelled') throw new Error(word('This event has been cancelled'));
    const nowIso = new Date().toISOString();
    if (row.event_end_at && row.event_end_at <= nowIso) throw new Error(word('This event has ended'));
    if (row.event_host_lets_in !== 1) throw new Error(LET_IN_NOT_ASKED);

    // A let-in goes only to someone who can see the event, and never to a visitor, as eventWaitingCount counts them (the
    // #1953 review's N2): a member removed from an invite-only group keeps their Going row, and a let-in would push them
    // the title of an event they can no longer see. A take-back goes to anyone let in: it opens nothing.
    const mayBeLetIn = (pk: string) => !letIn || (!isVisitorKey(db, pk) && !!db.prepare(
        `SELECT 1 FROM event_rsvps r JOIN posts p ON p.id = r.post_id WHERE r.post_id = ? AND r.member_pubkey = ? AND ${postInSightSql('p', 'r.member_pubkey')}`,
    ).get(postId, pk));
    let members: string[];
    if (target.everyone === true) {
        // Everyone waiting is everyone eventWaitingCount counts: on a repeating event, Going for its current date, never a
        // regular's RSVP for last week, whom the host's list no longer shows. A take-back reaches everyone let in, any date.
        members = (db.prepare(`SELECT r.member_pubkey FROM event_rsvps r JOIN posts p ON p.id = r.post_id
            WHERE r.post_id = ? AND r.status = 'going' AND r.let_in_at IS ${letIn ? `NULL AND ${RSVP_IS_CURRENT('r', 'p')}` : 'NOT NULL'}`)
            .all(postId) as { member_pubkey: string }[]).map(r => r.member_pubkey).filter(mayBeLetIn);
    } else {
        const who = target.memberPublicKey;
        if (typeof who !== 'string' || !who) throw new Error('memberPublicKey or everyone is required');
        const rsvp = db.prepare('SELECT status FROM event_rsvps WHERE post_id = ? AND member_pubkey = ?').get(postId, who) as { status: string } | undefined;
        if (rsvp?.status !== 'going') throw new Error(LET_IN_NOT_GOING);
        if (!mayBeLetIn(who)) throw new Error(LET_IN_OUT_OF_SIGHT);
        members = [who];
    }

    const changedMembers: string[] = [];
    db.transaction(() => {
        for (const m of members) {
            const rowKey = `${postId}|${m}`;
            const prev = db.prepare(`
                SELECT MAX(ts) AS ts FROM (
                    SELECT updated_at AS ts FROM event_rsvps WHERE post_id = ? AND member_pubkey = ?
                    UNION ALL
                    SELECT deleted_at AS ts FROM tombstones WHERE table_name = 'event_rsvps' AND row_key = ?
                )`).get(postId, m, rowKey) as { ts: string | null } | undefined;
            const writeAt = prev?.ts && prev.ts >= nowIso ? new Date(Date.parse(prev.ts) + 1).toISOString() : nowIso;
            const res = letIn
                ? db.prepare("UPDATE event_rsvps SET let_in_at = ?, let_in_by = ?, updated_at = ? WHERE post_id = ? AND member_pubkey = ? AND status = 'going' AND let_in_at IS NULL")
                    .run(writeAt, actorPubkey, writeAt, postId, m)
                : db.prepare("UPDATE event_rsvps SET let_in_at = NULL, let_in_by = NULL, updated_at = ? WHERE post_id = ? AND member_pubkey = ? AND let_in_at IS NOT NULL")
                    .run(writeAt, postId, m);
            if (res.changes > 0) {
                changedMembers.push(m);
                syncEventThreadMembership(postId, m, 'going');
            }
        }
        if (changedMembers.length > 0) db.prepare('UPDATE posts SET updated_at = ? WHERE id = ?').run(nowIso, postId);
    })();

    if (changedMembers.length > 0) bumpPostsVersion();
    if (letIn && push && changedMembers.length > 0) {
        try {
            const now = Date.now();
            const recipients = changedMembers.filter(pk => !isVisitorKey(db, pk) && letInPushDue(postId, pk, now));
            const hostName = (getMember(db, actorPubkey) as any)?.callsign || 'The host';
            const name = (row.title || 'an event').trim() || 'an event';
            if (recipients.length > 0) {
                push(recipients, actorPubkey, EVENT_LET_IN_PUSH_TITLE, `${hostName} let you in to ${name}`,
                    { screen: 'post', postId }, EVENT_PUSH_CATEGORY, 'event.update');
            }
        } catch (e) {
            console.warn('[Events] let-in notification not sent:', e);
        }
    }
    const post = getPosts(db, { id: postId, viewerPubkey: actorPubkey, includeAllScopes: true })[0]!;
    return { success: true, post: forActor(post, actorPubkey), changed: changedMembers.length };
}

/**
 * Closes, for good, every poll past its closing time (status `completed`, with a new updated_at), so a phone's delta sync
 * and a cached board read (the posts version in the ETag) get its closed result: an anonymous poll says where its votes
 * came from only once it has closed (@beanpool/engine pollOriginsMayShow), and a read before this ran was answered open.
 * Run each minute on a main server (state-engine armMainServerTimers). One pass over the open posts' index.
 */
export function closeExpiredPolls(nowIso: string = new Date().toISOString()): number {
    const res = db.prepare(
        "UPDATE posts SET status = 'completed', updated_at = ? WHERE status = 'active' AND type = 'poll' AND poll_closes_at IS NOT NULL AND poll_closes_at <= ?"
    ).run(nowIso, nowIso);
    if (res.changes > 0) bumpPostsVersion();
    return res.changes;
}

export function closePoll(broadcast: BroadcastFn, postId: string, authorPublicKey: string): MarketplacePost | null {
    const post = getPosts(db, { id: postId, includeAllScopes: true, includeVoters: true })[0];
    // A group's or a direct poll this caller can't see is an id nobody has (engine/post-sight.ts), not "only the author".
    if (!post || post.type !== 'poll' || marketplacePostOutOfSight(post, authorPublicKey)) {
        throw new Error(word('Poll not found'));
    }
    if (post.authorPublicKey !== authorPublicKey) {
        throw new Error(word('Only the author can close a poll'));
    }
    if (post.status === 'completed') {
        return forActor(post, authorPublicKey);
    }
    const now = new Date().toISOString();
    db.prepare("UPDATE posts SET status = 'completed', updated_at = ? WHERE id = ?").run(now, postId);
    bumpPostsVersion();
    const updated = getPosts(db, { id: postId, viewerPubkey: authorPublicKey, includeAllScopes: true, includeVoters: true })[0] ?? null;
    if (updated) {
        let recipients: string[] | undefined;
        if (updated.audienceScope === 'group' && updated.targetGroupId) {
            const rows = db.prepare("SELECT member_pubkey FROM group_members WHERE group_id = ? AND status = 'active'").all(updated.targetGroupId) as any[];
            recipients = rows.map(r => r.member_pubkey);
        } else if (updated.audienceScope === 'direct') {
            recipients = Array.from(new Set([updated.authorPublicKey, updated.targetPubkey, updated.assignedTo].filter(Boolean) as string[]));
        }
        broadcast({ type: 'post_updated', post: publicBroadcastPost(updated) }, recipients);
    }
    return updated ? forActor(updated, authorPublicKey) : null;
}

/** Adds Other to a poll's answers, under an id of its own that no earlier copy of the card holds. Its words are the node's. */
function withPollOther(options: PollOption[]): PollOption[] {
    if (options.some(o => o.text.toLowerCase() === 'other')) {
        throw new Error(word('This poll already offers Other: leave it out of the answers'));
    }
    return [...options, { id: `opt_other_${crypto.randomBytes(4).toString('hex')}`, text: 'Other', other: true }];
}

/** One row of poll_answers: a random id, and nothing that says who or when (schema.sql). */
function addPollAnswer(postId: string, optionId: string, words: string | null): string {
    const id = crypto.randomBytes(16).toString('hex');
    db.prepare('INSERT INTO poll_answers (post_id, id, option_id, words) VALUES (?, ?, ?, ?)').run(postId, id, optionId, words);
    return id;
}

export function votePoll(
    broadcast: BroadcastFn,
    postId: string,
    voterPublicKey: string,
    optionId: string,
    signature?: string,
    otherWords?: unknown
): { success: boolean; post: MarketplacePost } {
    assertMemberActive(voterPublicKey);
    // A freeze is about Beans, not citizenship: a member whose credit is frozen still answers a poll (RV-S7). Starting one
    // stays refused (createPost).
    const memberRow = db.prepare("SELECT status FROM members WHERE public_key = ?").get(voterPublicKey) as any;
    if (!memberRow || memberRow.status !== 'active') {
        throw new Error(word('Only active members can vote in polls'));
    }

    const post = getPosts(db, { id: postId, includeAllScopes: true })[0];
    // A poll hidden by reports (G3) is not there for anyone but its author, here as when read by id: a vote would
    // hand back the whole poll. Nor is a group's or a direct poll for anyone who can't see it (engine/post-sight.ts),
    // before its being closed can say it exists. An observer sees a group's poll, and is refused the vote below.
    if (!post || post.type !== 'poll' || (post.hiddenByReportsAt && post.authorPublicKey !== voterPublicKey)
        || marketplacePostOutOfSight(post, voterPublicKey)) {
        throw new Error(word('Poll not found'));
    }
    if (post.status !== 'active') {
        throw new Error(word('This poll is closed'));
    }
    if (post.audienceScope === 'group') {
        if (!post.targetGroupId) {
            throw new Error('UNAUTHORIZED: Group-scoped poll missing target group');
        }
        const isMem = db.prepare(
            "SELECT 1 FROM group_members WHERE group_id = ? AND member_pubkey = ? AND status = 'active' AND role IN ('convenor', 'member')"
        ).get(post.targetGroupId, voterPublicKey);
        if (!isMem && post.authorPublicKey !== voterPublicKey) {
            throw new Error(unauthorized(word('Must be an active convenor or member of the group to vote in this poll')));
        }
    } else if (post.audienceScope === 'direct') {
        const isTarget = post.targetPubkey === voterPublicKey || post.assignedTo === voterPublicKey || post.authorPublicKey === voterPublicKey;
        if (!isTarget) {
            throw new Error(unauthorized(word('This direct poll is not addressed to you')));
        }
    }
    const nowIso = new Date().toISOString();
    if (post.pollClosesAt && post.pollClosesAt <= nowIso) {
        db.prepare("UPDATE posts SET status = 'completed', updated_at = ? WHERE id = ?").run(nowIso, postId);
        bumpPostsVersion();
        throw new Error(word('This poll is closed'));
    }

    const options = post.pollOptions || [];
    const chosen = options.find(opt => opt.id === optionId);
    if (!chosen) {
        throw new Error(word('Invalid poll option'));
    }
    const sealed = pollIsSealed(options, post.pollOpenVote);
    // Typed words go with Other, and Other goes with typed words: an app too old to ask for them is told so, and its vote
    // stores nothing. Held to the limit as sent, not cut: a member's sentence is theirs to shorten.
    const typed = cleanPollOtherWords(otherWords);
    if (chosen.other === true && !typed) {
        throw new Error(word('To answer Other, type your answer. If there is nowhere to type, update the app.'));
    }
    if (chosen.other !== true && otherWords !== undefined && otherWords !== null && otherWords !== '') {
        throw new Error(word('Only Other takes a typed answer'));
    }
    if (typed.length > POLL_OTHER_WORDS_MAX) {
        throw new Error(tr('A typed answer is at most {n} characters', { n: POLL_OTHER_WORDS_MAX }));
    }

    if (signature) {
        try {
            const spkiHeader = Buffer.from('302a300506032b6570032100', 'hex');
            const spki = Buffer.concat([spkiHeader, Buffer.from(voterPublicKey, 'hex')]);
            const publicKeyObject = crypto.createPublicKey({
                key: spki,
                format: 'der',
                type: 'spki'
            });
            const sigBuf = Buffer.from(signature, 'base64');
            const valid = crypto.verify(undefined, Buffer.from(`${postId}:${optionId}`), publicKeyObject, sigBuf)
                || crypto.verify(undefined, Buffer.from(JSON.stringify({ postId, optionId })), publicKeyObject, sigBuf);
            if (!valid) {
                throw new Error(word('Invalid cryptographic signature for vote'));
            }
        } catch (err: any) {
            if (err.message === 'Invalid cryptographic signature for vote') {
                throw err;
            }
            throw new Error('Invalid vote signature format');
        }
    }

    db.transaction(() => {
        // Atomically verify poll is active and bump updated_at for delta sync
        const res = db.prepare(
            "UPDATE posts SET updated_at = ? WHERE id = ? AND status = 'active' AND (poll_closes_at IS NULL OR poll_closes_at > ?)"
        ).run(nowIso, postId, nowIso);
        if (res.changes === 0) {
            throw new Error(word('This poll is closed'));
        }

        // A sealed poll (@beanpool/core poll-other): the ballot says only that they answered, with no signature, which could
        // be tested against each answer, and no answer can be found again to change. What was answered goes where nothing
        // leads to them: a random id, no voter, no time.
        if (sealed) {
            const ballot = db.prepare(`INSERT OR IGNORE INTO poll_votes (post_id, voter_pubkey, option_id, signature, created_at, voter_new_or_words)
                VALUES (?, ?, ?, '', ?, ?)`).run(postId, voterPublicKey, POLL_BALLOT_SEALED, nowIso, pollVoterNewOrWords(voterPublicKey));
            if (ballot.changes === 0) {
                throw new Error(word('You have already answered this poll, and nothing links your answer to you, so it cannot be changed.'));
            }
            addPollAnswer(postId, optionId, chosen.other === true ? typed : null);
            return;
        }

        // An open vote that offers Other: the vote names its voter anyway, so it can reach its words, and a changed vote
        // takes them away.
        const earlier = pollOtherOption(options)
            ? db.prepare('SELECT other_answer_id FROM poll_votes WHERE post_id = ? AND voter_pubkey = ?').get(postId, voterPublicKey) as { other_answer_id: string | null } | undefined
            : undefined;
        if (earlier?.other_answer_id) takeBackPollLine(postId, earlier.other_answer_id);
        const otherAnswerId = chosen.other === true ? addPollAnswer(postId, optionId, typed) : null;

        // Whether the voter is a new or 12-word account now, kept with the vote (engine/probation.ts pollVoterNewOrWords).
        // A changed vote keeps the first one's: nothing the voter does later moves where the poll says its votes came from.
        // Not on an open vote: it names its voters, so it never says where its votes came from, and keeps no kind to say it
        // with (whether a poll is an open vote can't change once a vote is in).
        db.prepare(`
            INSERT INTO poll_votes (post_id, voter_pubkey, option_id, signature, created_at, voter_new_or_words, other_answer_id)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(post_id, voter_pubkey) DO UPDATE SET
                option_id = excluded.option_id,
                signature = excluded.signature,
                created_at = excluded.created_at,
                voter_new_or_words = COALESCE(poll_votes.voter_new_or_words, excluded.voter_new_or_words),
                other_answer_id = excluded.other_answer_id
        `).run(postId, voterPublicKey, optionId, signature || '', nowIso, post.pollOpenVote === true ? null : pollVoterNewOrWords(voterPublicKey), otherAnswerId);
    })();

    bumpPostsVersion();
    const updatedPost = getPosts(db, { id: postId, viewerPubkey: voterPublicKey, includeAllScopes: true, includeVoters: true, neighbourhood: getProfileSwitches().openMembership || undefined })[0]!;
    let recipients: string[] | undefined;
    if (updatedPost.audienceScope === 'group' && updatedPost.targetGroupId) {
        const rows = db.prepare("SELECT member_pubkey FROM group_members WHERE group_id = ? AND status = 'active'").all(updatedPost.targetGroupId) as any[];
        recipients = rows.map(r => r.member_pubkey);
    } else if (updatedPost.audienceScope === 'direct') {
        recipients = Array.from(new Set([updatedPost.authorPublicKey, updatedPost.targetPubkey, updatedPost.assignedTo].filter(Boolean) as string[]));
    }
    broadcast({ type: 'post_updated', post: publicBroadcastPost(updatedPost) }, recipients);
    return { success: true, post: forActor(updatedPost, voterPublicKey) };
}

/**
 * The author's (or their enterprise's keeper's) pause: a live post goes off the board. One of theirs already paused is
 * taken too, and changes nothing on the board: paused by its shop's "closed for now", the pause becomes theirs (the shop
 * holds it no more, so its reopen leaves it down, engine/shops.ts); paused by them, it stays so. Anyone else's, or one
 * ended, is false.
 */
export function pausePost(broadcast: BroadcastFn, postId: string, authorPublicKey: string, actorPubkey?: string, keeps?: (enterprisePubkey: string) => boolean): boolean {
    const postRow = db.prepare("SELECT author_pubkey, audience_scope, origin_node, target_group_id, target_pubkey, assigned_to, type FROM posts WHERE id = ?").get(postId) as any;
    // Local knowledge is never paused (engine/knowledge.ts): only an owner or admin changes a page, and Learn has no pause.
    if (!postRow || postRow.type === 'knowledge') return false;
    const mutator = resolvePostMutator(postRow, authorPublicKey, actorPubkey, keeps);
    if (!mutator) return false;
    const effectiveAuthor = mutator.authorPublicKey;

    let paused = false;
    let theirsAlready = false;
    db.transaction(() => {
        paused = db.prepare(`UPDATE posts SET status = 'paused', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND author_pubkey = ? AND status = 'active'`).run(postId, effectiveAuthor).changes > 0;
        if (paused) return;
        const held = db.prepare("SELECT shop_id FROM posts WHERE id = ? AND author_pubkey = ? AND active = 1 AND status = 'paused'").get(postId, effectiveAuthor) as { shop_id: string | null } | undefined;
        if (!held) return;
        if (held.shop_id) forgetPausedPost(held.shop_id, postId);
        theirsAlready = true;
    })();
    if (theirsAlready) return true;
    if (paused) {
        let recipients: string[] | undefined;
        if (postRow.audience_scope === 'group' && postRow.target_group_id) {
            const rows = db.prepare("SELECT member_pubkey FROM group_members WHERE group_id = ? AND status = 'active'").all(postRow.target_group_id) as any[];
            recipients = rows.map(r => r.member_pubkey);
        } else if (postRow.audience_scope === 'direct') {
            recipients = Array.from(new Set([effectiveAuthor, postRow.target_pubkey, postRow.assigned_to].filter(Boolean) as string[]));
        }
        broadcast({ type: 'post_updated', id: postId }, recipients);
        return true;
    }
    return false;
}

export function resumePost(broadcast: BroadcastFn, postId: string, authorPublicKey: string, actorPubkey?: string, keeps?: (enterprisePubkey: string) => boolean): boolean {
    const postRow = db.prepare("SELECT author_pubkey, audience_scope, origin_node, target_group_id, target_pubkey, assigned_to, type, status FROM posts WHERE id = ?").get(postId) as any;
    // Nor resumed, so no hand-made request puts back one taken off the board (pausePost).
    if (!postRow || postRow.type === 'knowledge') return false;
    const mutator = resolvePostMutator(postRow, authorPublicKey, actorPubkey, keeps);
    if (!mutator) return false;
    const effectiveAuthor = mutator.authorPublicKey;

    // Putting a post back up publishes it again, an event for everyone going: only from an author who is still a member
    // here (4109713263). A post that isn't theirs stays a plain false. Suspended and disabled authors pass, as before.
    // (resolvePostMutator asserted node membership for the author or keeper).
    // G3: an author (including an enterprise) must not be muted when putting a post back up.
    assertNotMuted(effectiveAuthor);
    // One of a shop's Offers, while the shop is closed for now: back up with the shop's reopen, never alone (engine/shops.ts).
    assertShopOpenForResume(postId);
    // A poll back up is one more active poll: the limits createPost holds it to, for the member acting.
    if (postRow.type === 'poll' && postRow.status === 'paused') {
        sweepExpiredPolls();
        // A topic's poll back up counts in its section's pool, as when it was made (slice F8).
        assertActivePollRoom(effectiveAuthor, ownerAdminLimit(actorPubkey ?? effectiveAuthor), forumPollSection(postId));
    }
    const res = db.prepare(`UPDATE posts SET status = 'active', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND author_pubkey = ? AND status = 'paused'`).run(postId, effectiveAuthor);
    if (res.changes > 0) {
        let recipients: string[] | undefined;
        if (postRow.audience_scope === 'group' && postRow.target_group_id) {
            const rows = db.prepare("SELECT member_pubkey FROM group_members WHERE group_id = ? AND status = 'active'").all(postRow.target_group_id) as any[];
            recipients = rows.map(r => r.member_pubkey);
        } else if (postRow.audience_scope === 'direct') {
            recipients = Array.from(new Set([effectiveAuthor, postRow.target_pubkey, postRow.assigned_to].filter(Boolean) as string[]));
        }
        broadcast({ type: 'post_updated', id: postId }, recipients);
        return true;
    }
    return false;
}

type TransferFn = (from: string, to: string, amount: number, memo: string, method?: 'direct' | 'escrow', isFeeExempt?: boolean) => any;
type ConservingTxnFn = <T>(fn: () => T) => T;

/**
 * A pending trade whose escrow held LESS than the trade was written for, so its buyer could not be made
 * whole when the post was removed. Reported rather than swallowed: the shortfall is a real discrepancy
 * between the deal rows and the ledger, and the only honest thing to do is refund what is actually there
 * and say so. See `ESCROW_FLOOR` in @beanpool/core for how the node got into that state.
 *
 * Also reported, with `owed: null`, for a trade row that holds no valid amount (text struck from a listing priced
 * "abc" before #1379): nobody can say what it owed, so the buyer gets everything its escrow held and the moderator is
 * told (describeRefundShortfall).
 */
export interface EscrowRefundShortfall {
    transactionId: string;
    postId: string;
    buyerPubkey: string;
    /** What the trade row said the buyer paid in; null when the row holds no valid amount of Beans. */
    owed: number | null;
    /** What the escrow actually held, and therefore all that could be returned. */
    refunded: number;
}

/** A shortfall in words, for the moderator who made the removal. */
export function describeRefundShortfall(s: EscrowRefundShortfall): string {
    return s.owed === null
        ? `trade ${s.transactionId} held no valid amount, so its buyer got back what its escrow held, ${formatHundredths(s.refunded, 'en')} Beans`
        : `trade ${s.transactionId} owed ${formatHundredths(s.owed, 'en')} Beans, refunded ${formatHundredths(s.refunded, 'en')}`;
}

/** How much this escrow account actually holds. Supplied by the host, which owns the ledger. */
type EscrowBalanceFn = (escrowAccount: string) => number;

export interface AdminDeleteHooks {
    balanceOf?: EscrowBalanceFn;
    onRefundShortfall?: (shortfall: EscrowRefundShortfall) => void;
}

/**
 * Admin removal, the far end of the report flow (routes/admin.ts -> actionReport -> here).
 *
 * An event needs one thing more than a listing does (docs/events-on-the-map.md §2.5): the chat has to go
 * read-only and everyone marked Going has to be told the gathering is off. The chat needs no separate
 * write — event-thread.ts reads `event_state`, `status` and `active`, and the branch below sets
 * `event_state = 'cancelled'` inside the same transaction that deactivates the row, so the chat is
 * read-only the moment the removal commits and stays readable until the 30-day scrub takes it.
 *
 * The push is the host's own cancellation message on the same `marketplace` category (decision 27): a
 * member who said they were going needs to know the event is not happening, and does not need to know
 * whether it was the host or an admin who ended it. The actor is SYSTEM, so nobody is dropped as
 * "the person who caused this" — an admin is not in the Going list.
 */
export function adminDeletePost(broadcast: BroadcastFn, postId: string, transferFn?: TransferFn, conservingTxn?: ConservingTxnFn, push?: PushFn, hooks?: AdminDeleteHooks): boolean {
    let deleted = false;
    const eventRow = db.prepare("SELECT title FROM posts WHERE id = ? AND type = 'event'").get(postId) as { title: string } | undefined;
    // Same audience as removePost: a group or direct post's removal goes to the people who could see it.
    const audienceRow = db.prepare('SELECT audience_scope, target_group_id, author_pubkey, target_pubkey, assigned_to FROM posts WHERE id = ?').get(postId) as any;
    // The conservingTransaction only when a pending deal's escrow may be refunded: that is the one Bean move here. A
    // listing with none is rows alone, so a moderator can take it down while the Commons pot is unknown, when every
    // conservingTransaction refuses at its pre-flush (#1465 re-review, NB-3). One with a held deal still refuses then.
    const holdsDeal = !!transferFn && !!db.prepare("SELECT 1 FROM marketplace_transactions WHERE post_id = ? AND status = 'pending' LIMIT 1").get(postId);
    const dealSides = openDealSides(postId);
    const runTx = conservingTxn && holdsDeal ? (fn: () => void) => conservingTxn(fn) : (fn: () => void) => db.transaction(fn)();
    // A standing deal's notices, kept in the transaction and sent after it (engine/standing-deals.ts).
    let standingTold: StandingNotice[] = [];
    runTx(() => {
        standingTold = [];
        const at = new Date().toISOString();
        if (transferFn) {
            const pending = db.prepare("SELECT * FROM marketplace_transactions WHERE post_id=? AND status='pending'").all(postId) as any[];
            for (const tx of pending) {
                const escrowAccount = `escrow_${tx.id}`;
                // REFUND WHAT THE ESCROW HOLDS, NOT WHAT THE ROW CLAIMS. This loop used to refund
                // `tx.amount_c` outright and ignore the result, so a trade row pointing at an escrow that
                // held nothing paid the buyer out of thin air — measured on the test node (2026-09-24):
                // two escrow accounts left at -5 and -10 by a single moderator removal, each with no hold
                // ever recorded against it. A removal is a tidy-up; it must never create Beans.
                //
                // Every figure here is a number of Beans or treated as none (isBeanAmount). A row holding text ("abc",
                // struck before #1379) made Math.min NaN, so `refund > 0` was false and nothing went back: the buyer's
                // Beans stayed in an escrow of a cancelled deal, which nothing else can reach (sync check F1,
                // 2026-10-02). Nobody can say what such a row owed, so its buyer gets everything the escrow holds. An
                // escrow that isn't a number of Beans itself (NaN, NULL, below 0) gives back nothing.
                const owed = isBeanAmount(tx.amount_c) ? tx.amount_c : null;
                const rawHeld = hooks?.balanceOf ? hooks.balanceOf(escrowAccount) : owed ?? 0;
                const held = isBeanAmount(rawHeld) ? rawHeld : 0;
                const refund = owed === null ? held : Math.min(owed, held);
                if (refund > 0) {
                    const refunded = transferFn(escrowAccount, tx.buyer_pubkey, refund, `Escrow refund for removed post`, 'escrow', true);
                    // Inside the caller's conservingTransaction, so this unwinds the whole removal rather
                    // than leaving a cancelled trade beside an escrow that never paid out.
                    if (!refunded) throw new Error(`Escrow refund failed for trade ${tx.id} (${refund} from ${escrowAccount})`);
                }
                if (owed === null || refund < owed) {
                    console.warn(`[Moderation] Escrow short on trade ${tx.id} (post ${postId}): row says ${String(tx.amount_c)}, escrow held ${String(rawHeld)}, refunded ${refund}`);
                    hooks?.onRefundShortfall?.({
                        transactionId: tx.id,
                        postId,
                        buyerPubkey: tx.buyer_pubkey,
                        owed,
                        refunded: refund,
                    });
                }
                db.prepare("UPDATE marketplace_transactions SET status='cancelled', completed_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id=?").run(tx.id);
            }
        }
        db.prepare("UPDATE marketplace_transactions SET status='cancelled', completed_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE post_id=? AND status='requested'").run(postId);
        const result = db.prepare("UPDATE posts SET active=0, status='cancelled', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id=?").run(postId);
        if (result.changes > 0) {
            deleted = true;
            db.prepare("UPDATE deferred_wage_claims SET status = 'cancelled' WHERE post_id = ? AND status = 'pending'").run(postId);
            if (eventRow) db.prepare("UPDATE posts SET event_state = 'cancelled' WHERE id = ?").run(postId);
            // Every standing deal still running on it ends now (nothing of one is held: each period was paid at its start).
            standingTold.push(...endStandingDealsOnRemovedListing(postId, at));
        }
    });
    tellStanding(standingHooksOf(broadcast, push), standingTold);
    if (!deleted) return false;
    broadcast({ type: 'post_removed', id: postId, audienceScope: audienceRow?.audience_scope ?? 'public' }, audienceRow?.audience_scope === 'direct'
        ? Array.from(new Set([audienceRow.author_pubkey, audienceRow.target_pubkey, audienceRow.assigned_to].filter(Boolean) as string[]))
        : audienceRecipients(audienceRow ?? {}), { listingParties: dealSides });
    if (eventRow) notifyEventChange(push, 'cancelled', postId, eventRow.title, 'SYSTEM');
    return true;
}

export function adminBulkDeletePosts(broadcast: BroadcastFn, postIds: string[], transferFn?: TransferFn, conservingTxn?: ConservingTxnFn, push?: PushFn, hooks?: AdminDeleteHooks): number {
    let deletedCount = 0;
    for (const postId of postIds) {
        if (adminDeletePost(broadcast, postId, transferFn, conservingTxn, push, hooks)) {
            deletedCount++;
        }
    }
    return deletedCount;
}

// ===================== THE 30-DAY SCRUB =====================

/**
 * An ended event is scrubbed this long after its end — the same 30 days it stays readable by id to its
 * host and the people who were going. The two are deliberately one number: the day the event stops being
 * readable is the day nothing personal about it is left to read.
 */
export const EVENT_SCRUB_AFTER_END_MS = EVENT_READABLE_AFTER_END_MS;

/**
 * The 30-day scrub (docs/events-on-the-map.md §2.2, decision 30).
 *
 * Thirty days after an event ended, everything personal about it goes — the RSVPs, the chat and the note
 * for the people going — and the post row stays, inactive, as every other post does. A scrub, not a hard
 * delete: posts are never hard-deleted and carry no tombstone of their own, so that surviving row is what
 * keeps a replica consistent.
 *
 * Every delete writes its own tombstone, because a backup is a full copy: without them the primary would
 * scrub and the replica would keep the only surviving copy of a private chat, a private note's readers and
 * a guest list, forever. The post row's `updated_at` is bumped for the same reason — that is what carries
 * the nulled note and the new status to a replica pulling deltas.
 *
 * Run from the pulse scheduler tick, never lazily from a create path the way polls are swept: an event
 * nobody ever opens again still has to be scrubbed on time.
 *
 * `status = 'completed'` is both the end state and the done marker, so a second run finds nothing and the
 * job is safe to run every tick. An event is never a trade, so no other path sets that status on one.
 *
 * Returns the number of events scrubbed.
 */
export function scrubEndedEvents(nowMs = Date.now()): number {
    const cutoff = new Date(nowMs - EVENT_SCRUB_AFTER_END_MS).toISOString();
    let due: { id: string }[];
    try {
        due = db.prepare(`
            SELECT id FROM posts
             WHERE type = 'event'
               AND event_end_at IS NOT NULL
               AND event_end_at <= ?
               AND COALESCE(status, '') != 'completed'
             ORDER BY event_end_at ASC
        `).all(cutoff) as { id: string }[];
    } catch {
        return 0; // event columns absent on an older schema
    }
    if (due.length === 0) return 0;

    let scrubbed = 0;
    for (const { id } of due) {
        try {
            db.transaction(() => {
                const rsvps = db.prepare('SELECT member_pubkey FROM event_rsvps WHERE post_id = ?').all(id) as any[];
                db.prepare('DELETE FROM event_rsvps WHERE post_id = ?').run(id);
                for (const r of rsvps) writeTombstone('event_rsvps', `${id}|${r.member_pubkey}`);

                // The reminder marks for this event go with them, each with a tombstone: they are copied to a
                // standby (a plain table, design G4), which drops them too.
                deletePlainRows('event_reminders_sent', 'post_id = ?', id);

                // The chat's id IS the post id (§2.1). The conversation row itself stays: it is the empty
                // shell of a chat nobody can open any more, and deleting it would cascade nothing useful
                // while giving a replica a row key it has no tombstone handler for.
                const msgs = db.prepare('SELECT id FROM messages WHERE conversation_id = ?').all(id) as any[];
                // An event chat takes no photos (they are for locked chats), but a photo row hung off one of its lines
                // goes with it, with its tombstone (a standby copies them, gap G4), and its object once this commits.
                const photoKeys = (db.prepare('SELECT storage_key FROM message_attachments WHERE storage_key IS NOT NULL AND message_id IN (SELECT id FROM messages WHERE conversation_id = ?)')
                    .all(id) as { storage_key: string }[]).map((r) => r.storage_key);
                deletePlainRows('message_attachments', 'message_id IN (SELECT id FROM messages WHERE conversation_id = ?)', id);
                if (photoKeys.length > 0) afterTransactionCommit(() => deleteStoredObjects(db, photoKeys));
                db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(id);
                for (const m of msgs) writeTombstone('messages', m.id);

                const parts = db.prepare('SELECT public_key FROM conversation_participants WHERE conversation_id = ?').all(id) as any[];
                db.prepare('DELETE FROM conversation_participants WHERE conversation_id = ?').run(id);
                for (const p of parts) writeTombstone('conversation_participants', `${id}|${p.public_key}`);

                db.prepare(`
                    UPDATE posts
                       SET event_private_note = NULL,
                           event_link = NULL,
                           active = 0,
                           status = 'completed',
                           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                     WHERE id = ?
                `).run(id);
            })();
            scrubbed++;
        } catch (e) {
            // One bad row must not stop the rest of the sweep, and the tick must not die on it.
            console.warn(`[Events] could not scrub ${id.slice(0, 8)}:`, e);
        }
    }
    if (scrubbed > 0) bumpPostsVersion();
    return scrubbed;
}

// ===================== THE 90-DAY ARCHIVE =====================

/** At most this many listings a run; the rest wait for the next hourly run (state-engine.ts runMarketplaceHygiene). */
export const LISTING_ARCHIVE_BATCH = 200;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ListingArchiveRun {
    /** Listings taken off the Market. */
    archived: number;
    /** Photo rows deleted, from those and from listings already off. */
    photosDropped: number;
    /** More were due than one run takes. */
    more: boolean;
}

type ArchiveRow = CancelledPostRow & { status: string | null };

/**
 * Retention (config/node-profile.ts `retention`, on for the global node; DESIGN-global-mothership-fable §4.2, decision 7):
 * a listing, an Offer or a Need, that nothing has changed in `profileLimits().listingArchiveDays` days (90) is archived.
 *
 * - One still up (active, or paused) is taken off the Market as its author's own removal takes it (removePost): cancelled,
 *   inactive, stamped, its audience told `post_removed`, and its author told once a run, however many went.
 * - One already off (done, or taken down) that still holds photos loses them, and is stamped so a phone reads it again
 *   without them.
 *
 * Changed means its row was: an edit (saving it unchanged counts), a pause, being put back up; or a member traded on it,
 * a deal on it asked for, accepted, declined or done inside the window (its marketplace_transactions row moved), which
 * leaves the listing's own row as it was. A message about it doesn't. A copy its lease took off (engine/copy-lease.ts) is
 * the one exception: that pause is no device's word, so it counts from the last one (its lease's `confirmed_at`).
 *
 * The photos go as a listing's photos always go: each row DELETEd with its `post_photos` tombstone, so a standby deletes
 * its copy too, and a pricing guide picture taken from one forgotten. Their objects are then orphans, which the image
 * store's sweep collects in its capped passes (engine/storage-health.ts), brought forward here, as Clean storage leaves
 * them (cleanStorageAndCompressLogs step 1): on a bucket each delete is two blocking round trips, too many for one run
 * to make in a row. Every serving path reads the row first, so a photo whose row has gone is never served again. The
 * post row itself is UPDATEd without shrinking (its status, `active` and stamp): posts are never hard-deleted and carry
 * no tombstone of their own (scrubEndedEvents), and an UPDATE that shrinks a wide row only leaves a sparse page.
 *
 * Left alone: a listing with a deal open on it (asked for, or Beans held: an unanswered request expires after a week and
 * a later run takes it), one a report waits on (a moderator looks at it as it was), one hidden for the moderators
 * (`hidden_by_reports_at`; a burst clean-up hides with no report row, and a restore stamps `updated_at`, so the clock
 * starts again there), one a keeper's wage claim waits on
 * (escrow.ts requestPost records it with no deal and no change to the listing, and processDeferredWageClaims pays it the
 * day the enterprise can, and cancels it if the listing is cancelled first), and a copy of another community's listing
 * (origin_node: that community keeps its own).
 *
 * Crash-safe and idempotent: each listing is its own transaction, and its end state (off, with no photo) is what keeps a
 * second run from finding it again. Oldest first, at most `batch` a run. Main server only: a standby gets the result
 * with its next copy, and archives nothing of its own. A no-op where `retention` is off.
 */
export function archiveStaleListings(broadcast: BroadcastFn, push?: PushFn, nowMs = Date.now(), batch = LISTING_ARCHIVE_BATCH): ListingArchiveRun {
    const run: ListingArchiveRun = { archived: 0, photosDropped: 0, more: false };
    if (getNodeRole() !== 'primary') return run;
    const days = profileLimits().listingArchiveDays;
    if (days === null) return run;
    const cutoff = new Date(nowMs - days * DAY_MS).toISOString();
    // A copy the lease took off the board (engine/copy-lease.ts, `hidden_at`) counts from the older of its last change and a
    // device's last word for it: the lease's own pause is a change (phones' sync reads updated_at) but no device's word, so it
    // restarts nothing, and an untended copy goes 90 days after a device last spoke for it. Every other listing, a copy its
    // author paused or a device rested among them (a resting copy is not confirmed), counts from its last change, as before.
    const lastWord = `MIN(COALESCE(p.updated_at, p.created_at), COALESCE(CASE WHEN l.hidden_at IS NOT NULL THEN l.confirmed_at END, p.updated_at, p.created_at))`;
    const due = db.prepare(`
        SELECT p.id, p.type, p.title, p.author_pubkey, p.target_group_id, p.audience_scope, p.target_pubkey, p.assigned_to, p.status
          FROM posts p
          LEFT JOIN copy_leases l ON l.post_id = p.id
         WHERE (p.type IN ('offer', 'need') OR p.shown_from_host IS NOT NULL)
           AND p.origin_node IS NULL
           AND p.hidden_by_reports_at IS NULL
           AND ${lastWord} < ?
           AND (COALESCE(p.status, 'active') IN ('active', 'paused')
                OR (p.status IN ('completed', 'cancelled') AND EXISTS (SELECT 1 FROM post_photos ph WHERE ph.post_id = p.id)))
           AND NOT EXISTS (SELECT 1 FROM marketplace_transactions t WHERE t.post_id = p.id
                            AND (t.status IN ('requested', 'pending') OR COALESCE(t.updated_at, t.completed_at, t.created_at) >= ?))
           AND NOT EXISTS (SELECT 1 FROM abuse_reports r WHERE r.target_post_id = p.id AND r.status = 'pending')
           AND NOT EXISTS (SELECT 1 FROM deferred_wage_claims w WHERE w.post_id = p.id AND w.status = 'pending')
         ORDER BY ${lastWord}, p.id
         LIMIT ?`).all(cutoff, cutoff, batch + 1) as ArchiveRow[];
    run.more = due.length > batch;

    const photosOf = db.prepare('SELECT order_num FROM post_photos WHERE post_id = ?');
    const dropPhotos = db.prepare('DELETE FROM post_photos WHERE post_id = ?');
    const archive = db.prepare(`UPDATE posts SET active = 0, status = 'cancelled', updated_at = ? WHERE id = ?`);
    const stamp = db.prepare('UPDATE posts SET updated_at = ? WHERE id = ?');
    const forgetPicture = db.prepare(`
        UPDATE pricing_guide_items SET thumbnail_url = NULL, updated_at = ?
         WHERE thumbnail_url IS NOT NULL AND instr(thumbnail_url, '/api/marketplace/posts/' || ? || '/photos/') > 0`);
    const archived: ArchiveRow[] = [];
    for (const row of due.slice(0, batch)) {
        const live = row.status == null || row.status === 'active' || row.status === 'paused';
        try {
            const at = new Date().toISOString();
            let dropped = 0;
            db.transaction(() => {
                if (live) {
                    archive.run(at, row.id);
                    cancelPostFollowOns(row.id);
                } else {
                    stamp.run(at, row.id);
                }
                const slots = photosOf.all(row.id) as { order_num: number }[];
                if (slots.length > 0) {
                    dropPhotos.run(row.id);
                    for (const s of slots) writeTombstone('post_photos', `${row.id}|${s.order_num}`);
                    forgetPicture.run(at, row.id);
                    dropped = slots.length;
                }
            })();
            run.photosDropped += dropped;
            if (live) {
                run.archived++;
                archived.push(row);
            }
        } catch (e) {
            // One bad row must not stop the rest, nor the hourly tick that runs this.
            console.warn(`[Retention] could not archive listing ${row.id.slice(0, 8)}:`, e);
        }
    }
    if (archived.length === 0 && run.photosDropped === 0) return run;
    bumpPostsVersion();
    if (run.photosDropped > 0) nudgeOrphanSweep();
    for (const row of archived) announcePostCancelled(broadcast, row, [], undefined, 'SYSTEM');
    if (push) tellArchivedAuthors(push, archived, days);
    return run;
}

/** Each author whose listings a run archived hears it once, with the listing's title, or how many went. */
function tellArchivedAuthors(push: PushFn, archived: ArchiveRow[], days: number): void {
    const byAuthor = new Map<string, ArchiveRow[]>();
    for (const row of archived) byAuthor.set(row.author_pubkey, [...(byAuthor.get(row.author_pubkey) ?? []), row]);
    for (const [author, rows] of byAuthor) {
        const body = rows.length === 1
            ? `"${rows[0].title}" was taken off the Market: nothing had changed on it in ${days} days, so it was archived and its photos deleted. Post it again any time.`
            : `${rows.length} of your listings were taken off the Market: nothing had changed on them in ${days} days, so they were archived and their photos deleted. Post them again any time.`;
        try {
            push([author], 'SYSTEM', 'Listing archived', body, { screen: 'post', postId: rows[0].id }, 'marketplace', 'market.listing');
        } catch (e) {
            console.warn('[Retention] archive notice not sent:', e);
        }
    }
}

// ===================== EVENTS A WEEK AFTER THEY END, POLLS A WEEK AFTER THEY CLOSE =====================

/** At most this many events and this many polls a run; the rest wait for the next minute's run. */
export const ENDED_POST_ARCHIVE_BATCH = 200;

export interface EndedPostArchiveRun {
    /** Ended events whose photos went. */
    events: number;
    /** Closed polls taken off the board. */
    polls: number;
    /** The events' photo rows deleted. */
    photosDropped: number;
    /** More were due than one run takes. */
    more: boolean;
}

/**
 * The rest of retention (config/node-profile.ts `retention`, on for the global node; DESIGN-global-mothership-fable §4.2:
 * "events a week after they end, polls when they close", the polls' week the director's, 3 Nov), beside the listings'
 * archive (archiveStaleListings).
 *
 * - An event that ended `profileLimits().eventArchiveDays` (7) ago loses its photos. Nothing else of it changes here: every
 *   list, the map, Home and search already leave an event out from the moment it ends (getPosts), so its photos are what
 *   is left to archive. Its host and the people who went still open it by id, its chat is kept, and the 30-day scrub
 *   (scrubEndedEvents) takes its RSVPs and chat on every node as before: retention never cuts a chat short. Left alone:
 *   a repeating event whose series goes on (its next date rolls in), one changed inside the week (its host's edits after
 *   the day, adding photos, say: an ended event refuses RSVPs), one a report waits on or hidden for the moderators, and
 *   another community's copy.
 * - A poll that closed `profileLimits().pollArchiveDays` (7) ago (by its author, or at its closing time: closeExpiredPolls,
 *   the line before this one in the minute's tick, and each stamps the row as it closes it) is taken off the board
 *   (`active = 0`, its status stays `completed`) and its audience told `post_removed`. For that week it stays on the board,
 *   closed: its result, where an anonymous poll's votes came from (shown only once it has closed, from each vote's own stamp,
 *   so the week changes no count: a closed poll takes no vote) and its typed answers for its maker are read then. A poll
 *   carries no photos (createPost strips them). Its votes and answers stay in their tables, its typed Other answers too
 *   (engine/poll-other.ts pollWordsGoWithThePoll leaves a poll closed before and after alone): its author still reads it by
 *   id, with its result and its lines (@beanpool/engine getPosts), and an owner's assistant its counts (agent/owner-posts.ts
 *   poll_results). Left alone as an event is: a report waiting, of the poll or of one of its lines (an owner removes a line
 *   from the poll's card), hidden for the moderators, another community's copy, one changed inside the week (an owner
 *   removing a line stamps it).
 *
 * An event's photos go as archiveStaleListings sends a listing's: each row DELETEd with its `post_photos` tombstone, so a
 * standby deletes its copy too, the objects left to the image store's orphan sweep, brought forward. The post row is stamped, so a phone's
 * delta and a standby's next copy carry the change; nothing in it shrinks.
 *
 * Safe on every tick: each post is its own transaction, and its end state (an event with no photo, a poll off the board)
 * is what keeps the next run from finding it. Main server only. A no-op where `retention` is off. Each scan reads a partial
 * index (db/schema.sql idx_posts_event_end, idx_posts_poll_closed_on_board), not every post the node holds.
 */
export function archiveEndedPosts(broadcast: BroadcastFn, nowMs = Date.now(), batch = ENDED_POST_ARCHIVE_BATCH): EndedPostArchiveRun {
    const run: EndedPostArchiveRun = { events: 0, polls: 0, photosDropped: 0, more: false };
    if (getNodeRole() !== 'primary') return run;
    const limits = profileLimits();
    if (limits.eventArchiveDays === null && limits.pollArchiveDays === null) return run;

    // What leaves every archive alone: a moderator's case, and another community's copy.
    const notHeld = `p.origin_node IS NULL AND p.hidden_by_reports_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM abuse_reports r WHERE r.target_post_id = p.id AND r.status = 'pending')`;
    let events: CancelledPostRow[] = [];
    if (limits.eventArchiveDays !== null) {
        const cutoff = new Date(nowMs - limits.eventArchiveDays * DAY_MS).toISOString();
        events = db.prepare(`
            SELECT p.id, p.type, p.title, p.author_pubkey, p.target_group_id, p.audience_scope, p.target_pubkey, p.assigned_to
              FROM posts p
             WHERE p.type = 'event'
               AND p.event_end_at IS NOT NULL AND p.event_end_at <= ?
               AND COALESCE(p.updated_at, p.created_at) < ?
               AND NOT (p.event_repeat IS NOT NULL AND (p.event_repeat_until IS NULL OR p.event_start_local IS NULL
                        OR p.event_repeat_until > substr(p.event_start_local, 1, 10)))
               AND ${notHeld}
               AND EXISTS (SELECT 1 FROM post_photos ph WHERE ph.post_id = p.id)
             ORDER BY p.event_end_at, p.id
             LIMIT ?`).all(cutoff, cutoff, batch + 1) as CancelledPostRow[];
        if (events.length > batch) { run.more = true; events = events.slice(0, batch); }
    }
    let polls: CancelledPostRow[] = [];
    if (limits.pollArchiveDays !== null) {
        const cutoff = new Date(nowMs - limits.pollArchiveDays * DAY_MS).toISOString();
        polls = db.prepare(`
            SELECT p.id, p.type, p.title, p.author_pubkey, p.target_group_id, p.audience_scope, p.target_pubkey, p.assigned_to
              FROM posts p
             WHERE p.type = 'poll' AND p.status = 'completed' AND p.active = 1
               AND COALESCE(p.updated_at, p.created_at) < ?
               AND ${notHeld}
               AND NOT ${pollLineReportWaitsSql('p.id')}
             ORDER BY COALESCE(p.updated_at, p.created_at), p.id
             LIMIT ?`).all(cutoff, batch + 1) as CancelledPostRow[];
        if (polls.length > batch) { run.more = true; polls = polls.slice(0, batch); }
    }
    if (events.length === 0 && polls.length === 0) return run;

    const photosOf = db.prepare('SELECT order_num FROM post_photos WHERE post_id = ?');
    const dropPhotos = db.prepare('DELETE FROM post_photos WHERE post_id = ?');
    const stamp = db.prepare('UPDATE posts SET updated_at = ? WHERE id = ?');
    const takeOff = db.prepare('UPDATE posts SET active = 0, updated_at = ? WHERE id = ? AND active = 1');

    for (const row of events) {
        try {
            const dropped = db.transaction(() => {
                stamp.run(new Date().toISOString(), row.id);
                const slots = photosOf.all(row.id) as { order_num: number }[];
                dropPhotos.run(row.id);
                for (const s of slots) writeTombstone('post_photos', `${row.id}|${s.order_num}`);
                return slots.length;
            })();
            run.photosDropped += dropped;
            run.events++;
        } catch (e) {
            // One bad row must not stop the rest, nor the tick that runs this.
            console.warn(`[Retention] could not archive event ${row.id.slice(0, 8)}:`, e);
        }
    }
    const takenOff: CancelledPostRow[] = [];
    for (const row of polls) {
        try {
            if (takeOff.run(new Date().toISOString(), row.id).changes > 0) { run.polls++; takenOff.push(row); }
        } catch (e) {
            console.warn(`[Retention] could not archive poll ${row.id.slice(0, 8)}:`, e);
        }
    }
    if (run.events === 0 && takenOff.length === 0) return run;
    bumpPostsVersion();
    if (run.photosDropped > 0) nudgeOrphanSweep();
    for (const row of takenOff) announcePostCancelled(broadcast, row, [], undefined, 'SYSTEM');
    return run;
}
