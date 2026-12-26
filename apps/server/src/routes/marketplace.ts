/**
 * Marketplace Posts and Escrow Transaction routes.
 */

import Router from '@koa/router';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
    confirmCopies, createPost, getPosts, removePost, setCopyQuestions, updatePost,
    acceptPost, completePostTransaction, cancelPostTransaction,
    pausePost, resumePost, getMarketplaceTransactions,
    requestPost, approvePostRequest, rejectPostRequest, cancelPostRequest,
    getMember, getBalance, getPostsVersion,
    canOperateTreasury,
    closePoll, votePoll, rsvpEvent, letInEvent, isReportRateLimited,
    getEventThread, postEventThreadMessage, removeEventThreadMessage,
    nodeRoleOf, getPostsForPhotoHeal, offListingPhotoShownTo,
    stopStandingDeal, extendStandingDeal, lowerStandingPeriod, answerStandingAsk, withdrawStandingAsk,
} from '../state-engine.js';
import { STANDING_AUTH_CODE, type StandingStart } from '../engine/standing-deals.js';
import { assertMayPost, assertMayEditPhotos } from '../engine/probation.js';
import { withHelpedByMe } from '../engine/knowledge.js';
import { withWriterLocalGuide } from '../engine/local-guide.js';
import { assertMayPostToday } from '../engine/writer-bounds.js';
import { assertNotMuted } from '../engine/auto-moderation.js';
import { faceUrlsChangedAfter } from '../engine/avatar-keys.js';
import { photoKeyMatches, photoKeyRequiredFor, photoHealFor, photoUrlsChangedAfter, PHOTO_KEYS_SINCE_ROW, notePhotoHealServed, notePhotoHealAnsweredAgain, restartPhotoHealFor, PHOTO_HEAL_PAGE_ROWS, PHOTO_HEAL_MIN_PAGE_ROWS } from '../engine/photo-keys.js';
import { db } from '../db/db.js';
import { getImageStore } from '../storage/image-store.js';
import { openThumbnailOf } from '../storage/photo-thumbnails.js';
import {
    MissingObjectError, attachmentDataOfAsync, openPhotoOf, type AttachmentRow, type PostPhotoRow,
} from '../storage/image-columns.js';
import { getPeerOrigins } from '../connector-manager.js';
import { creditRefusalFields, respondSettlementAware } from '../federation-settlement.js';
import { chatRateLimit } from '../chat-rate-limit.js';
import { createEventFromBody, eventTimeAnswer } from './event-post.js';
import { copyBody, copyUpdates, copyOfRequest, readOfCopy, EVENT_COPY_CODE } from '../engine/event-copy.js';
import { COPY_CONFIRM_MOST } from '../engine/copy-lease.js';
import { standbyWritesNothing } from '../config/node-role.js';
import { respondItemRefusal } from './item-refusal.js';
import { respondCopyNoDeal, respondDealOpen, respondItemTakeUpRefusal } from './deal-refusals.js';
import { takeUpAndRelease } from './take-up-and-release.js';
import { moneyRequestOf } from '../engine/money-requests.js';
import { directoryStamp } from '../engine/directory-cache.js';
import type { EventTimeOut } from '../engine/posts.js';
import type { OfferOpened } from '../engine/credit-unlock-tell.js';
import { EVENT_CHAT_HIDDEN, EVENT_CHAT_WAITING, EVENT_CHAT_WAITING_CODE } from '../engine/event-thread.js';
import { postOutOfSight } from '../engine/post-sight.js';
import { PollOtherError, readPollOtherAnswers, removePollOtherAnswer, reportPollOtherAnswer } from '../engine/poll-other.js';
import { memberNextPollStartAt } from '../engine/poll-week.js';
import { ownerAdminLimit } from '../engine/owner-admin-limit.js';
import { noteNewReport } from '../services/alerts.js';
import { logger } from '../logger.js';
import { LEND_ASK_FIRST_CODE, POST_GONE_CODE, TRANSACTION_GONE_CODE } from '../engine/escrow.js';
import { dealQuantityFromBody, parsePostFlag } from '../engine/post-fields.js';
import { NOT_A_MEMBER_ERROR, NOT_A_MEMBER_CODE } from '../engine/members.js';
import { CONVENOR_PAUSED_CODE, ENTERPRISE_CLOSED_CODE, LET_IN_ONLY_HOST, POST_PHOTO_FORMAT_ERROR } from '../engine/posts.js';
import { routePhotosRefusal, photoRefusalText } from '../engine/avatar.js';
import { respondProfileRefusal } from './profile-feature-gate.js';
import { respondShopRefusal } from './shop-refusal.js';
import { PinRefusal, pinPost, unpinPost } from '../engine/pins.js';
import { parseDistanceQuery } from './distance-query.js';
import { getProfileSwitches, nearbyListingsLimits } from '../config/node-profile.js';
import { nearbySetHash, nearbySetMemory } from '../engine/nearby-set-memory.js';
import { readMemberArea } from '../engine/member-area.js';
import { viewerTier, VIEW_HEADER, membersOnlyHere } from './viewer.js';
import { EPOCH_HEADER, syncEpochHeaderValue } from '../services/identity-epoch.js';
import { ownWithheldLine, withheldAttachmentFor, withheldLine } from '../engine/withheld-lines.js';
import { VOICE_EXPIRED_CODE, VOICE_EXPIRED_ERROR, voicePartGone } from '../engine/voice-lines.js';
import { GROUP_THREAD_TYPE, groupChatRole, groupLineForReader } from '../engine/group-thread.js';
import { fromEpochOf } from '../engine/group-keys.js';
import { newListingCategory } from '../engine/shops.js';
import { guestPost, isTradeParty, withoutTradeParty, parsePageKey, getNearbySet, livePinIds, authorsBlockedBy, postsResentTo, exactPlacesFor, readsAsAuthor, ONE_PASS_MAX_MEASURED, type MarketplacePost, type SyncPage, type NearbySet } from '@beanpool/engine';
import type { RouteDeps } from './types.js';
import { memberErrorText } from './member-error-text.js';
import { AMOUNT_C_REQUIRED, AMOUNT_C_REQUIRED_TEXT } from '../money-body.js';
import { setReadCaching, PHOTO_EDGE_MAX_S } from '../guest-cache.js';
import { FREE_TAGS_MAX, POST_ID_TAKEN_CODE, SEARCH_TAGS_MAX, TAG_ID_PATTERN, freeTagRefusal, freeTagStored, word } from '@beanpool/core';

/** A member's Pay now at the table (POST /api/marketplace/posts/pay-now): the route its request ids are kept under. */
export const PAY_NOW_ROUTE = 'POST /api/marketplace/posts/pay-now';
/** Pay now on anything but an Offer priced for each one, refused before the engine is called. */
export const PAY_NOW_EACH_ONLY_CODE = 'pay_now_each_only';
/** A retry of Pay now whose deal its seller has since cancelled: nothing more moves on that request id. */
export const PAY_NOW_CANCELLED_CODE = 'pay_now_cancelled';

export function createMarketplaceRoutes(deps: RouteDeps): Router {
    const router = new Router();
    const { clampLimit, clampOffset } = deps;

    const isTreasury = (pk: string): boolean =>
        !!(db.prepare('SELECT is_treasury FROM members WHERE public_key=?').get(pk) as any)?.is_treasury;

    /**
     * Authenticated actor authorization check.
     * The actor must come from the verified session (ctx.state.actor).
     * A body-supplied identity is accepted only when the actor is that identity,
     * or is a keeper entitled to act for it (via canOperateTreasury for enterprises).
     */
    function assertActorEntitled(ctx: any, targetPubkey: string): boolean {
        const actor = ctx.state?.actor as string | undefined;
        if (!actor) {
            ctx.status = 401;
            ctx.body = { error: word('Authentication required') };
            return false;
        }
        if (actor === targetPubkey) {
            return true;
        }
        if (isTreasury(targetPubkey) && canOperateTreasury(actor, targetPubkey)) {
            return true;
        }
        ctx.status = 403;
        ctx.body = { error: isTreasury(targetPubkey)
            ? word('You are not an authorized keeper of this enterprise')
            : word('Not authorized to act on behalf of this identity')
        };
        return false;
    }

// ===================== MARKETPLACE API (PUBLIC) =====================

router.get('/api/marketplace/posts/:id/photos/:orderNum', async (ctx) => {
    const { id, orderNum } = ctx.params;
    // THE ROW FIRST, ALWAYS (storage design §7). Existence, and therefore deletion, is decided here and
    // never by asking the store whether a file happens to be lying around: the delete paths remove the row
    // inside their transaction and the object only after it commits, so between those two moments the file
    // still exists and must not be served. Reading the row first is what makes that window safe.
    // With its listing as the row says now: its audience, its author, and `off` 1 for a listing taken off (below). A photo
    // whose listing is gone is no photo, to anyone: nobody may read that listing. With foreign keys off (db.ts), a
    // listing's row can go without its photos' (a linked community's listings when the link goes, federation-listings.ts).
    const photo = db.prepare(
        `SELECT pp.photo_data, pp.storage_key, pp.sha256, pp.bytes, pp.mime, pp.updated_at, p.audience_scope, p.author_pubkey,
                COALESCE(p.active, 0) != 1 AS off
           FROM post_photos pp JOIN posts p ON p.id = pp.post_id
          WHERE pp.post_id = ? AND pp.order_num = ?`
    ).get(id, Number(orderNum)) as (PostPhotoRow & { updated_at: string | null; audience_scope: string | null; author_pubkey: string; off: number }) | undefined;

    // A photo that isn't everyone's goes only to a URL carrying the key the node hands out with its listing
    // (engine/photo-keys.ts): an <img> cannot sign. Every listing's where the listings are members' (a local community
    // with reads enforced); where they are a public read, a listing's off the board (a group's, one for one person).
    // Anything else is answered as no photo, so neither says whether there is one.
    const keyed = !!photo && photoKeyRequiredFor(photo.audience_scope);
    if (!photo || (keyed && !photoKeyMatches(id, Number(orderNum), photo.updated_at, ctx.query.k))) {
        ctx.status = 404;
        ctx.body = { error: word('Photo not found') };
        return;
    }
    // A post hidden by reports (G3) shows its photos to its author and the moderators only, and only when they sign
    // the request; to anyone else, as to an <img>, it has none. Never stored by a shared cache.
    const hidden = db.prepare('SELECT author_pubkey FROM posts WHERE id = ? AND hidden_by_reports_at IS NOT NULL').get(id) as { author_pubkey: string } | undefined;
    if (hidden) {
        const viewer = ctx.state.actor as string | undefined;
        if (!viewer || (viewer !== hidden.author_pubkey && !nodeRoleOf(viewer))) {
            ctx.status = 404;
            ctx.body = { error: word('Photo not found') };
            return;
        }
    }
    // A listing taken off (`active` 0: cancelled or removed by its author, a keeper, a convenor or a moderator, replaced
    // by its author's next Pulse listing, closed by a prune, paused by its author's suspension, an event over and
    // scrubbed) is read by id by nobody, but a cancelled event by its hosts and the people Going while it stays readable
    // (@beanpool/engine getPosts). Its photos go to whoever may still read it, and its author and the moderators, as a
    // hidden one's do: only when they sign the request; to anyone else, as to an <img> with a key it was handed before,
    // it has none. Never stored by a shared cache. A phone that holds the old URL shows the placeholder it shows for
    // any photo that does not load; the lists that hand out its URL (trades, chats) hand none to anyone else
    // (offListingPhotoShownTo). Neither app signs a photo load, so in practice a cancelled event's hosts and the
    // people Going lose its photo too, and a buyer loses the cover of a listing the seller removed after the trade: on
    // purpose, because a moderator's takedown leaves the same row state and must stop loading for everyone.
    const off = !!photo.off;
    if (off) {
        const viewer = ctx.state.actor as string | undefined;
        if (!offListingPhotoShownTo(viewer)(id, photo.author_pubkey)) {
            ctx.status = 404;
            ctx.body = { error: word('Photo not found') };
            return;
        }
    }

    // The small copy for the lists (`size=thumb2`, storage/photo-thumbnails.ts; the `size=thumb` of phones before 1 Nov is
    // not read: cutover N2, audit E14): asked only here,
    // after every gate above, so it goes to exactly whoever the photo goes to, under the same cache header. A photo with none (one kept in its
    // row, one it can't read) is answered with the photo itself, as is one whose small copy the store can't give now:
    // the photo's own path below says what a missing or unreachable photo means. That photo is cached for 5 minutes, not
    // the year below: a copy the store can't give now (a bucket hiccup) would otherwise leave the 800 px bytes under the
    // list's URL, on the phone and for a public listing in a shared cache, until the photo changed (review opus-1742 #5).
    let served: Awaited<ReturnType<typeof openPhotoOf>> = null;
    let thumbNotServed = false;
    if (ctx.query.size === 'thumb2') {
        try {
            served = await openThumbnailOf(getImageStore(), photo.photo_data ? null : photo.storage_key);
        } catch (e) {
            console.warn(`[Photos] ${id}/${orderNum}: no small copy, serving the photo:`, e);
        }
        thumbNotServed = !served;
    }
    if (!served) {
        // A row that has not been evacuated yet is served from the row, exactly as it always was; an evacuated
        // one is served from the store. The two produce identical bytes and an identical content type — that is
        // the whole contract of storage/image-columns.ts, and what lets a photo be evacuated under a client's
        // immutable cache entry without invalidating it.
        //
        // From the store it is STREAMED, through the store's non-blocking read: on an S3 node the bytes come from
        // the bucket, and neither the node's event loop nor its memory is held for the whole photo on the way.
        try {
            served = await openPhotoOf(photo, getImageStore());
        } catch (e) {
            // The read is async, so the row can have been deleted while it was in flight — and the delete paths
            // remove the object right after the row. That is a photo that no longer exists, not an outage. So is
            // one REPLACED in flight: an edit writes a new row at the same (post, order) with a new key and removes
            // the old object, so the question is whether the row still names the object this request read.
            if (e instanceof MissingObjectError) {
                const still = db.prepare(`SELECT 1 FROM post_photos WHERE post_id = ? AND order_num = ? AND storage_key = ?`)
                    .get(id, Number(orderNum), photo.storage_key);
                if (!still) {
                    ctx.status = 404;
                    ctx.body = { error: word('Photo not found') };
                    return;
                }
            }
            // The row says the bytes are in the store and they are not — a lost or unmounted images directory —
            // or the bucket did not answer. 404 would tell the member their photo never existed and tell the
            // operator nothing.
            console.error(`[Photos] ${id}/${orderNum}:`, e);
            ctx.status = 503;
            ctx.body = { error: word('This photo is temporarily unavailable') };
            return;
        }
    }
    if (!served) {
        ctx.status = 404;
        ctx.body = { error: word('Photo not found') };
        return;
    }

    // Post photos are immutable per (id, order_num): getPosts versions the URL with the photo's
    // updated_at (?v=…), so an edited photo is served under a NEW url. That lets clients cache
    // the bytes forever — killing the cold-start re-download of every photo — with no staleness.
    //
    // Only a photo anyone may see goes to shared caches as well (Cloudflare in front of a tunnel, a proxy). A keyed one is
    // members' (engine/photo-keys.ts), and its key is what can be taken back: a new secret, the listing made private, a
    // member removed. A shared cache's copy would outlive that for the year (review FABLE-sec-images, MEDIUM). `private`
    // keeps it cached as long in the browser or app that fetched it, which has already been shown those bytes. No Vary:
    // the bytes a URL is answered with differ by who asks only for a hidden or taken-off listing's, which no cache keeps.
    //
    // And a shared cache keeps even an everyone's photo an hour at most (s-maxage), not the year: once a moderator takes
    // the listing down, or reports hide it, this route answers 404, and an edge holding the bytes for the year would go on
    // serving them to anyone with the URL (review of #2558). The browser or app that fetched them keeps its year. An
    // operator who needs a photo gone sooner purges its URL at the edge (operators/server/global-limits.md).
    const lifetime = thumbNotServed ? 'max-age=300' : 'max-age=31536000, immutable';
    const forEveryone = thumbNotServed ? lifetime : `max-age=31536000, s-maxage=${PHOTO_EDGE_MAX_S}, immutable`;
    ctx.set('Cache-Control', hidden || off ? 'private, no-store' : keyed ? `private, ${lifetime}` : `public, ${forEveryone}`);
    ctx.type = served.contentType;
    ctx.body = served.body;
    if (served.bytes !== null) ctx.length = served.bytes;
});

/**
 * Whether `viewer` may have the photo of message `id`: they are in its conversation. A group chat's photo goes by the
 * chat's own bar (DESIGN-group-chat-photos-fable.md §2.4), never the participants mirror: an active member of the group
 * (groupChatRole), whose first epoch is at or before the line's (groupLineForReader), as its words are served. So a photo
 * from before someone's membership, or from a gap they were out of the group for, reaches them by no path.
 */
function mayReadAttachmentOf(id: string, viewer: string): boolean {
    const line = db.prepare(`SELECT m.conversation_id AS conv, m.metadata, c.type FROM messages m LEFT JOIN conversations c ON c.id = m.conversation_id
        WHERE m.id = ?`).get(id) as { conv: string; metadata: string | null; type: string | null } | undefined;
    if (!line) return false;
    if (line.type === GROUP_THREAD_TYPE) {
        return groupChatRole(line.conv, viewer) !== null && groupLineForReader(line.metadata, fromEpochOf(line.conv, viewer));
    }
    return !!db.prepare('SELECT 1 FROM conversation_participants WHERE conversation_id = ? AND public_key = ?').get(line.conv, viewer);
}

/** Storage keys whose missing object has been logged already (bounded: emptied when it grows past a few hundred). */
const missingAttachmentLogged = new Set<string>();
function noteMissingAttachmentOnce(key: string | null | undefined): boolean {
    const k = key || '';
    if (missingAttachmentLogged.has(k)) return false;
    if (missingAttachmentLogged.size >= 500) missingAttachmentLogged.clear();
    missingAttachmentLogged.add(k);
    return true;
}

// Lazy-load an encrypted message attachment (image). Returns ciphertext only —
// the node can't read it; the recipient decrypts with the DM key + nonce, or a group line's photo with its epoch's key.
// Only to the people in its conversation, as its words go (GET /api/messages/:conversationId), and a withheld line's
// to its sender alone: both apps sign this read. Anyone else gets the answer for an id with no photo, so it says neither
// that the message exists nor that it carries one (its size, its type, the moment it is deleted).
router.get('/api/messages/:id/attachment', async (ctx) => {
    const { id } = ctx.params;
    const viewer = ctx.state.actor as string | undefined;
    // The row first, for the same reason as the photo route above.
    const inIt = !!viewer && mayReadAttachmentOf(id, viewer);
    const row = inIt ? db.prepare(`SELECT data, nonce, mime, storage_key FROM message_attachments WHERE message_id = ?`).get(id) as AttachmentRow | undefined : undefined;
    // A voice line past the days the server keeps its part (engine/voice-lines.ts voicePartGone): 410 to whoever may read
    // the line, by its time alone, and to its own sender for a withheld line alike, so the answer says nothing a stored
    // line's wouldn't. Anyone else gets the 404 for an id with no attachment, below.
    const asRead = inIt ? db.prepare('SELECT type, timestamp FROM messages WHERE id = ?').get(id) as { type: string; timestamp: string } | undefined
        : ownWithheldLine(id, viewer) ? withheldLine(id) : undefined;
    if (voicePartGone(asRead, inIt ? !!row : !!withheldAttachmentFor(id))) {
        ctx.status = 410;
        ctx.body = { error: VOICE_EXPIRED_ERROR, code: VOICE_EXPIRED_CODE };
        return;
    }
    if (!row) {
        // The photo of a line kept for its sender alone (engine/withheld-lines.ts): served by its id as a stored one is, from
        // the row or the image store as a chat photo is.
        const own = ownWithheldLine(id, viewer) ? withheldAttachmentFor(id) : undefined;
        if (own) {
            let ownData: string | null = null;
            try {
                ownData = await attachmentDataOfAsync(own, getImageStore());
            } catch (e) {
                // Deleted while this read was in flight: an attachment that no longer exists, as below.
                if (!(e instanceof MissingObjectError) || withheldAttachmentFor(id)?.storage_key === own.storage_key) {
                    console.error(`[Attachments] ${id}:`, e);
                    ctx.status = 503;
                    ctx.body = { error: word('This attachment is temporarily unavailable') };
                    return;
                }
            }
            if (ownData !== null) {
                ctx.set('Cache-Control', 'private, no-store');
                ctx.body = { data: ownData, nonce: own.nonce, mime: own.mime };
                return;
            }
        }
        ctx.status = 404;
        ctx.body = { error: word('Attachment not found') };
        return;
    }
    // `data` is the same base64 ciphertext whether it came from the row or from the store, and `nonce` never
    // left the row: the recipient's decryption cannot tell the two apart, which it must not be able to.
    let data: string | null;
    try {
        // Non-blocking: on an S3 node this is a round trip to the bucket, and the event loop is not held for it.
        data = await attachmentDataOfAsync(row, getImageStore());
    } catch (e) {
        // As on the photo route: a message deleted for everyone while this read was in flight removes the row,
        // then the object — an attachment that no longer exists, not an outage. One per message, never
        // replaced, but the key is still what says the row is the one this request read.
        if (e instanceof MissingObjectError) {
            const still = db.prepare(`SELECT 1 FROM message_attachments WHERE message_id = ? AND storage_key = ?`)
                .get(id, row.storage_key);
            if (!still) {
                ctx.status = 404;
                ctx.body = { error: word('Attachment not found') };
                return;
            }
        }
        // A chat photo whose object never arrived on a server that took over (gap G4) is opened by its members again and
        // again: it is logged once per object, not on every open. Any other failure is logged each time.
        if (!(e instanceof MissingObjectError) || noteMissingAttachmentOnce(row.storage_key)) console.error(`[Attachments] ${id}:`, e);
        ctx.status = 503;
        ctx.body = { error: word('This attachment is temporarily unavailable') };
        return;
    }
    if (data === null) {
        ctx.status = 404;
        ctx.body = { error: word('Attachment not found') };
        return;
    }
    // A message's photo, as ciphertext: no cache keeps it, so a "delete for everyone" leaves no copy on the way.
    ctx.set('Cache-Control', 'private, no-store');
    ctx.body = { data, nonce: row.nonce, mime: row.mime || 'image/jpeg' };
});

const KNOWN_POST_TYPES = ['offer', 'need', 'poll', 'event', 'knowledge'] as const;

/**
 * The kinds of post this route makes (DESIGN-local-knowledge-fable.md §1 row 4). Any other word is a 400: a made-up type
 * made a post every app drew as a Need, outside the "Offer first" rule. Local knowledge is made only through Learn
 * (routes/knowledge.ts, engine/knowledge.ts publishKnowledge).
 */
const CREATABLE_POST_TYPES = ['offer', 'need', 'poll', 'event'] as const;
const isCreatablePostType = (t: unknown): t is (typeof CREATABLE_POST_TYPES)[number] =>
    typeof t === 'string' && (CREATABLE_POST_TYPES as readonly string[]).includes(t);

/**
 * On a sync read paged by key (`paged=1`, then `pageAfter=<key>`), the key the next page starts below, while this one
 * came back full (engine SyncPage). No header: the read is complete. A read without either parameter gets none and is
 * answered as it always was, so an older phone's sync is unchanged.
 */
const POSTS_NEXT_HEADER = 'X-Posts-Next';

/** The most listings one `ids=` read names (DESIGN-global-sync-by-area §2.3). */
const IDS_MAX = 100;
/** A member with no area: their set is the newest this many listings on the node, wherever they are (design §9 Q3). */
const NEARBY_NEWEST_WITHOUT_AREA = 100;

/** When this node's listing-photo URLs last changed shape (engine/photo-keys.ts), or '' when they never have. */
function photoKeysSince(): string {
    try {
        const row = db.prepare('SELECT value FROM node_config WHERE key = ?').get(PHOTO_KEYS_SINCE_ROW) as { value: string } | undefined;
        return row?.value ?? '';
    } catch {
        return '';
    }
}

/** The posts route's parameters read as one value each. Given twice (`q=a&q=b`), one arrives as an array, which made
 *  getPosts throw or reached SQL as one, and answered 500 to anyone (#1808 review, finding 4): it is a 400. */
const ONE_VALUE_POSTS_PARAMS = ['id', 'type', 'category', 'author', 'q', 'tags', 'free', 'updatedAfter', 'audienceScope', 'targetGroupId', 'assignedTo', 'lendable', 'shop'] as const;

/**
 * A by-area read's query as its ETag describes it: without where the read starts, its page, the hash the phone holds, or
 * whether it takes a diff (`setDiff`). The tag describes the set, so a 304 means the phone's set is current whatever it
 * sent beside it.
 */
function nearbyTagQuery(querystring: string): string {
    const q = new URLSearchParams(querystring);
    for (const k of ['updatedAfter', 'paged', 'pageAfter', 'setHash', 'setDiff']) q.delete(k);
    return q.toString();
}

router.get('/api/marketplace/posts', async (ctx) => {
    const repeated = ONE_VALUE_POSTS_PARAMS.find(p => ctx.query[p] !== undefined && typeof ctx.query[p] !== 'string');
    if (repeated) {
        ctx.status = 400;
        ctx.body = { error: `${repeated} is one value: give it once` };
        return;
    }
    // Distance search (G4, design §3.2), on every profile: `lat`, `lng`, `radiusKm`, `sort=distance|recent`. Checked
    // first, so garbage is a 400 and never a 304. Without these parameters nothing below changes.
    const distance = parseDistanceQuery(ctx.query);
    if (!distance.ok) {
        ctx.status = 400;
        ctx.body = { error: distance.error };
        return;
    }
    const { point, radiusKm, sort } = distance.value;
    const switches = getProfileSwitches();
    // Nearest first when asked, or when a caller gives a point and no sort on a node whose `distanceSortDefault` is on
    // (the global profile). Without a point, every profile keeps today's order.
    const byDistance = !!point && (sort === 'distance' || (sort === undefined && switches.distanceSortDefault));

    const id = ctx.query.id as string | undefined;
    const type = ctx.query.type as string | undefined;
    const category = ctx.query.category as string | undefined;
    const author = ctx.query.author as string | undefined;
    const q = ctx.query.q as string | undefined;
    // `tags=a,b`: listings tagged with any of these ids or a tag under one (DESIGN-owner-seeding-tags-fable.md §4.6, engine
    // PostFilter.tags); with `q`, a listing either finds. Well-formed ids, at most SEARCH_TAGS_MAX: garbage is a 400. An id
    // this node's library does not know (a newer app's) is well-formed and matches nothing, so the words still find.
    let tags: string[] | undefined;
    if (typeof ctx.query.tags === 'string' && ctx.query.tags !== '') {
        tags = [...new Set(ctx.query.tags.split(',').map(x => x.trim()).filter(Boolean))];
        if (tags.length === 0 || tags.length > SEARCH_TAGS_MAX || tags.some(x => x.length > 120 || !TAG_ID_PATTERN.test(x))) {
            ctx.status = 400;
            ctx.body = { error: `tags is 1 to ${SEARCH_TAGS_MAX} tag ids, comma separated` };
            return;
        }
    }
    // `free=a,b`: listings carrying exactly one of these typed tags (DESIGN-tags-free-entry-fable.md §4, engine PostFilter.free),
    // what tapping a `#tag` opens; with `q` or `tags`, a listing any of them finds. Each read as it is stored and held to
    // the rule, at most FREE_TAGS_MAX: garbage is a 400, as `tags=` is.
    let free: string[] | undefined;
    if (typeof ctx.query.free === 'string' && ctx.query.free !== '') {
        free = [...new Set(ctx.query.free.split(',').map(freeTagStored).filter(Boolean))];
        if (free.length === 0 || free.length > FREE_TAGS_MAX || free.some(x => freeTagRefusal(x) !== null)) {
            ctx.status = 400;
            ctx.body = { error: `free is 1 to ${FREE_TAGS_MAX} tags, comma separated` };
            return;
        }
    }
    const limit = clampLimit(ctx.query.limit);
    const offset = clampOffset(ctx.query.offset);
    const updatedAfter = ctx.query.updatedAfter as string | undefined;
    const sync = ctx.query.sync === 'true';
    const audienceScope = ctx.query.audienceScope as string | undefined;
    const targetGroupId = ctx.query.targetGroupId as string | undefined;
    const assignedTo = ctx.query.assignedTo as string | undefined;
    // `lendable=1`: lendable Offers only (S3), a member's shop with `author=`. Anything else reads as without it.
    const lendableOnly = ctx.query.lendable === '1';
    // `shop=<id>`: that shop's listings only (S1, engine/shops.ts), as any read of the board reads them for this reader; with
    // `author=` its owner's paused ones too. A visitor reads a shop's listings with nobody in them, as every listing.
    const shopId = typeof ctx.query.shop === 'string' && ctx.query.shop !== '' ? ctx.query.shop : undefined;
    // `keeper=1` with `author=`: an enterprise's listings as its keeper's Manage console reads them, as the enterprise would
    // (engine PostFilter.asKeeper), for a reader who keeps it only. Without it a keeper reads them as every member does, so
    // its public page shows a keeper what it shows everyone (PR #2405 review 4355985890).
    const asKeeper = ctx.query.keeper === '1' && !!author;
    // A few listings by id at once (`ids=a,b,c`, at most IDS_MAX), each read as `id=` reads one: a phone fetches the
    // listings of its set it doesn't hold (DESIGN-global-sync-by-area §2.3). Garbage is a 400, never a quiet empty list.
    let ids: string[] | undefined;
    if (ctx.query.ids !== undefined) {
        const raw = typeof ctx.query.ids === 'string' ? ctx.query.ids.split(',').map(x => x.trim()).filter(Boolean) : [];
        ids = [...new Set(raw)];
        if (ids.length === 0 || ids.length > IDS_MAX || ids.some(x => x.length > 200) || id) {
            ctx.status = 400;
            ctx.body = { error: `ids is 1 to ${IDS_MAX} listing ids, comma separated, without id` };
            return;
        }
    }
    // A phone's sync paged by key (POSTS_NEXT_HEADER): only a sync read of the listings, not one by id or from a point.
    const pageAfter = typeof ctx.query.pageAfter === 'string' && ctx.query.pageAfter !== '' ? ctx.query.pageAfter : null;
    const syncPage: SyncPage | undefined = (ctx.query.paged === '1' || pageAfter !== null) && (sync || !!updatedAfter) && !id && !ids && !point
        ? { after: pageAfter, next: null } : undefined;
    // A member's own set (`nearby=1`, DESIGN-global-sync-by-area §2.2-2.3) on a node whose `nearbyListings` is on: the
    // nearest listings within the node's radius of their stored area, their own and the ones they are tied to, with the
    // set's ids in every answer. Only for a member's sync read: anyone else's read, and every read on a node with the
    // switch off, is answered as without it, byte for byte. A whole read must page (paged=1, X-Posts-Next), as a phone
    // (S3) does: without it, it answers only the first `limit` rows, newest first, and no key to the next page, and the
    // rest of the set comes only by `ids=`. Its types are `types=` alone: a singular `type=` would keep the rows to it
    // and not the set, which would name listings no page of the read answers. So would `tags=` (PR #2637 review) and `free=`.
    const nearby = ctx.query.nearby === '1' && switches.nearbyListings && (sync || !!updatedAfter)
        && !!ctx.state.actor && viewerTier(ctx) === 'member';
    if (nearby && (id || ids || point || author || q || ctx.query.tags !== undefined || ctx.query.free !== undefined || (category && category !== 'all') || (type && type !== 'all') || ctx.query.audienceScope !== undefined
        || targetGroupId || assignedTo || offset > 0 || ctx.query.beansOnly === 'true' || ctx.query.online !== undefined || ctx.query.lendable !== undefined
        || ctx.query.shop !== undefined)) {
        ctx.status = 400;
        ctx.body = { error: 'nearby=1 reads your own set of listings: it takes types, limit, updatedAfter and the paging parameters only' };
        return;
    }
    if (pageAfter !== null && syncPage && !parsePageKey(pageAfter)) {
        ctx.status = 400;
        ctx.body = { error: 'pageAfter is not a page key this node handed out' };
        return;
    }
    // A delta from before this node's listing-photo URLs last changed (keys switched on or off, a new secret:
    // engine/photo-keys.ts) is answered whole: the phone keeps the URLs it was handed, and a listing that didn't change
    // since would never be sent again with the URL that now opens its photo. So is each later sync of a key whose heal
    // didn't fit one answer (photoHealFor). Not a read with a point: no phone's sync has one.
    // A later page of a paged sync is the rest of the delta only: the heal's page went with its first.
    // A member's set (`nearby`) is never healed by page: a delta from before the change is answered as the whole set
    // instead (below), at most a few hundred listings.
    const heal = nearby || point || ids || syncPage?.after ? null : photoHealFor(updatedAfter, ctx.state.actor as string | undefined);
    // A whole sync read right after a heal page to the key (a take-over's, after the pull the phone threw away) starts
    // the key's heal again from the first page: the phone keeps what the pull doesn't carry, and the page the key's row
    // counts went to the pull it threw away (review of fe4c27ce, finding 1). A later one (a new install, an emptied
    // cache) doesn't: it holds no old URL (restartPhotoHealFor; review of 1bc39eb0, finding 2). Here, not in photoHealFor: the
    // phone's read of one listing by id (refreshCachedPost, `?id=…&sync=true`) has no cursor either.
    if (!nearby && !point && sync && !updatedAfter && !pageAfter && !id && !ids && !author && !q && !tags && !free && !category && !audienceScope && !targetGroupId && !assignedTo && !lendableOnly && !shopId) {
        restartPhotoHealFor(ctx.state.actor as string | undefined);
    }

    // #108: beans-only browse, so nobody is ambushed by a cash requirement in paragraph three of a
    // description. Forced on for a peer node's request — cash cannot cross a boundary, so a listing
    // with a cash outlay is meaningless to a remote member. Remote browsing hits this same
    // endpoint, so the peer origin is the only signal available. It reaches this handler only on a
    // node with the visitors' view on: elsewhere the listings are members-only and the signature gate
    // refuses a peer's unsigned read first (https-server.ts PUBLIC_ONLY_ON_GUEST_LISTINGS_EXACT).
    //
    // Origin is a HINT, not a credential, and that is the right strength here: reach is a discovery
    // filter, not an access control (docs/federation-economics.md Rule 9). Nothing is protected by
    // this — a cash listing exposes no secret, and physicality self-enforces the rest.
    const isPeerRequest = (() => {
        const origin = ctx.get('Origin');
        return !!origin && getPeerOrigins().includes(origin);
    })();
    const beansOnly = isPeerRequest || ctx.query.beansOnly === 'true';

    const viewerPubkey = ctx.state.actor as string | undefined;
    // Who voted for what in an open-vote poll goes to a member of this node only; everyone else gets the counts. On a
    // node with the visitors' view this route is a public read, so an unsigned reader, a signed non-member and a pruned
    // account reach it; elsewhere only a member does, a suspended one included, who reads the counts only. Membership is
    // in the ETag: joining changes what the board holds without changing any post, so a copy fetched before must not be
    // confirmed with a 304.
    const includeVoters = viewerTier(ctx) === 'member';
    // The listings, not the people (G9a, the global profile's `guestListingsOnly`): anyone who isn't a member gets each
    // listing with nobody in it (guestPost) and its rough area, and every distance, order and radius worked out from
    // the area inside the query (`coarse`), so nothing read from any number of points places a post better than that.
    // Such a reader is served the public scope only, as a reader with no key always was.
    const guestView = !includeVoters && switches.guestListingsOnly;
    if (guestView && (author || targetGroupId || assignedTo || (audienceScope !== undefined && audienceScope !== 'public'))) {
        // One member's listings, or the posts for a group or a person, are people's records: answered as asked or not
        // at all, never as a quietly empty list.
        ctx.status = 403;
        ctx.body = { error: word("Sign in to see one member's listings"), code: 'members_only' };
        return;
    }

    // With a point, the order is folded in too: it can change with the operator's switch while the URL and the posts
    // stay the same, and a 304 then would pin the old order. Without one the ETag is what it always was. The visitors'
    // view is a view of its own: a key that becomes a member (same key, same URL) must not have its visitor's copy
    // confirmed, and a member is never answered 304 for one.
    // A delta answered whole (heal) is a body of its own, so its ETag is too (`:whole`, or `:heal:` and where its page
    // starts): a copy of the delta held for the same URL is never confirmed with a 304 in its place.
    // Events are OPT-IN on this route (docs/events-on-the-map.md §2.6). Every app already in the store pulls
    // the whole feed with no type filter and renders anything that is not a poll as an offer, so it must never
    // receive an event: a client that knows events says `types=offer,need,poll,event` or `type=event`. A by-id
    // fetch is not guarded — only a screen that knows events can hold an event's id.
    // The list is intersected with the known post types before it reaches SQL: each entry is a bound
    // variable, so an unchecked list of tens of thousands would exceed SQLite's limit and 500 the route.
    const types = typeof ctx.query.types === 'string'
        ? KNOWN_POST_TYPES.filter(t => (ctx.query.types as string).split(',').some(q => q.trim() === t))
        : undefined;
    const wantsEvents = type === 'event' || !!types?.includes('event');
    const excludeEvents = !id && !ids && !wantsEvents;
    // `online=1`: online events only, wherever they are (DESIGN-event-times §9). They have no place, so a read within a
    // radius never meets them; an app reading by radius asks for them beside it. Only with events asked for.
    const eventOnline = wantsEvents && ctx.query.online === '1' ? true : undefined;
    // viewerPubkey (the signed requester) lets an author see their OWN paused posts, and a keeper who asks (`keeper=1`)
    // those of an enterprise they keep (engine readsAsAuthor); others don't. A post hidden by reports (G3) reaches its author, and the moderators
    // (includeHidden), and nobody else. The visitors' view is read for nobody in particular: no own posts, no hidden ones,
    // no group or direct ones.
    const reader = guestView ? undefined : viewerPubkey;
    const includeHidden = !!reader && !!nodeRoleOf(reader);
    // Local knowledge is OPT-IN as events are, and stricter (DESIGN-local-knowledge-fable.md §2.3): every read leaves it out,
    // by id and by ids included, unless it names the type (`types=…,knowledge` or `type=knowledge`), and then only for a
    // member of this node where the `knowledge` switch is on. A visitor's read gets none in v1; neither does the global
    // community, which has none. An app built before it asks for none, so it never meets one (engine PostFilter.withKnowledge).
    const asksKnowledge = type === 'knowledge' || !!types?.includes('knowledge');
    const withKnowledge = asksKnowledge && switches.knowledge && includeVoters && !!reader;
    // Where anyone can join in a minute (`openMembership`, the global node), a member is someone who spent a minute, so
    // each listing's place reaches them to its neighbourhood (about 1.1 km across both ways) inside the query, distance and order
    // too, all but their own and the events they may read in full (engine PostFilter.neighbourhood, exactPlacesFor;
    // DESIGN-global-member-privacy-fable.md §4). Which places are exact for them is in the ETag: a host letting them in,
    // or a keeper's binding, changes it without changing any listing. Elsewhere every member's read is as before.
    const neighbourhood = !!reader && !guestView && switches.openMembership;
    const exactPart = neighbourhood
        ? `:nbhd-${crypto.createHash('sha256').update(JSON.stringify(exactPlacesFor(db, reader!))).digest('hex').slice(0, 16)}`
        : '';

    // A member's set, worked out before the ETag, which describes it: any listing of it changing, coming in or leaving
    // changes the tag, and nothing outside it does, so a change 300 km away no longer ends this member's 304. A delta
    // from before this node's listing-photo URLs last changed is answered as the whole set (`whole`), a body of its own.
    let nearbySet: NearbySet | undefined;
    let nearbyWhole = false;
    let nearbyEtag = '';
    if (nearby && (!types || types.length > 0)) {
        const area = readMemberArea(viewerPubkey!);
        const { radiusKm: setKm, max } = nearbyListingsLimits();
        nearbySet = getNearbySet(db, viewerPubkey!, {
            area: area ? { lat: area.lat, lng: area.lng } : null, radiusKm: setKm, max, newestWithoutArea: NEARBY_NEWEST_WITHOUT_AREA,
            types, excludeEvents, includeHidden, measureAtMost: ONE_PASS_MAX_MEASURED, neighbourhood: neighbourhood || undefined,
        });
        // Or from before its members' face URLs last changed (engine/avatar-keys.ts), as the member directory answers such a
        // delta whole: a phone that keeps no card for its listings' authors has each face from the row (DESIGN-global-
        // members-by-area §2.2, item 6).
        nearbyWhole = !!updatedAfter && (photoUrlsChangedAfter(updatedAfter) || faceUrlsChangedAfter(updatedAfter));
        // `tied` too: a deal opened on a listing already near the member moves no row of S, but the phone must now keep it.
        // The query without where the read starts (`updatedAfter`), its page (`paged`, `pageAfter`) and the hash the phone
        // holds (`setHash`): the tag describes the set, so every page of one read carries it, and a phone that holds it
        // sends it with its next delta from whatever cursor (REPORT-geosync-load-B, item 3). The cursor moves after every
        // read, and the 5-minute drift buffer re-sends what changed minutes ago, so a tag that hashed the URL was never
        // repeated (12 of 8,556 cycles with nothing changed got a 304; kept URLs 39%). A 304 is only right where the
        // phone holds the set as the tag describes it, which it does once a read has landed; the phone sends its tag on a
        // delta only. The identity epoch too: a take-over's server never confirms the old one's copy.
        const described = [nearbyTagQuery(ctx.querystring || ''), viewerPubkey, area ? `${area.lat},${area.lng}` : '-', nearbySet.ids.join(','),
            nearbySet.stamp, photoKeysSince(), nearbyWhole ? 'whole' : '', nearbySet.tied.join(','), syncEpochHeaderValue(), ...(exactPart ? [exactPart] : []), directoryStamp()].join('\n');
        nearbyEtag = `W/"near-${crypto.createHash('sha256').update(described).digest('hex').slice(0, 24)}"`;
    }

    // A search leaves out the listings of the authors the reader blocked (engine getPosts), so its tag describes that list
    // too: a block or an unblock changes the answer and no listing, and a copy held from before must not be confirmed
    // with a 304 (#1808 review, finding 3). The nearby set's tag holds its ids, so it needs nothing more.
    const blocksPart = (q || tags || free) && reader ? `:blocks-${crypto.createHash('sha256').update(authorsBlockedBy(db, reader).sort().join(',')).digest('hex').slice(0, 16)}` : '';
    // A keeper who asks (`keeper=1`) reads one enterprise's listings as it would (engine readsAsAuthor: its paused ones too,
    // and while it is off the board), so the tag says which view this is: a member bound as a keeper, or unbound, changes
    // the answer and no listing, and the copy they held must not be confirmed with a 304. Every other read is tagged as before.
    const keeperPart = asKeeper && reader && author !== reader && readsAsAuthor(db, reader, author) ? ':keeper' : '';
    // A member's copy draws its from-line from the directory (engine/event-copy.ts), and a row's change moves no listing.
    const directoryPart = switches.directoryMirror ? `:dir-${directoryStamp()}` : '';
    // The Market's own read leads with the live pins (DESIGN-pinning-fable.md §2.9, §2.10): not a search or a tag, one
    // member's or one shop's listings, a group's or a person's, or a sync, and no radius a member chose. The radius a node
    // that syncs by area names itself (features.nearbyListings) is no member's narrowing: it is what the web's Market reads
    // by default, around the member's area (apps/pwa lib/listings-near.ts, `from: 'area'`), and a pin reaches a reader
    // anywhere. A member's Distance goes out a tenth wider than they picked, so it isn't this one. The read's tag holds the
    // pins, so a pin that ends by the clock, which moves no row and no version, ends the 304 that would confirm it on top.
    // With none, the tag is as it was.
    const nodesOwnRadius = radiusKm === undefined || (switches.nearbyListings && radiusKm === nearbyListingsLimits().radiusKm);
    const pinsFirst = !id && !ids && !sync && !updatedAfter && !q && !tags && !free && !author && !shopId && !lendableOnly && !targetGroupId
        && !assignedTo && nodesOwnRadius && (audienceScope === undefined || audienceScope === 'public') && ctx.query.online === undefined;
    const pinsNow = pinsFirst ? livePinIds(db) : [];
    const pinsPart = pinsNow.length > 0 ? `:pins-${pinsNow.join(',')}` : '';
    // A read that asks for Local knowledge says whether it got it: the owners' switch changes the answer and no post.
    const knowledgePart = asksKnowledge ? `:know-${withKnowledge ? 1 : 0}` : '';
    const queryPart = `${ctx.querystring || ''}:${viewerPubkey || ''}:${beansOnly}:${includeVoters ? 'member' : guestView ? 'guest' : 'reader'}${point ? `:${byDistance ? 'nearest' : 'recent'}` : ''}${heal ? `:${heal.tag}` : ''}${blocksPart}${keeperPart}${exactPart}${directoryPart}${pinsPart}${knowledgePart}`;
    const queryHash = crypto.createHash('sha256').update(queryPart).digest('hex').slice(0, 8);
    const etag = nearbySet ? nearbyEtag : `W/"posts-${getPostsVersion()}-${queryHash}"`;

    ctx.set('ETag', etag);
    // A node with two views says which this is; the phone keeps a visitor's view only where it is one
    // (apps/native utils/posts-view.ts). A node with one says nothing, as before.
    if (switches.guestListingsOnly) ctx.set(VIEW_HEADER, guestView ? 'guest' : 'member');
    // `private` for every reader but one: this response varies by viewer — an author sees their OWN paused
    // posts and nobody else does (see getPosts below). The viewer is folded into the ETag, so a
    // shared cache that revalidates would be corrected, but a response keyed only on URL must
    // never be storable by one, because two members asking for the same URL get different bodies.
    // The one: an unsigned visitor's board or map (guest-cache.ts, slice L0), which is the visitors' view, read for nobody,
    // so the same for every unsigned reader of the URL, and which an edge in front may keep for a minute. Not a sync or a
    // delta (its cursor and its heal are one phone's), nor a peer's read (beansOnly is forced for it).
    setReadCaching(ctx, guestView && !isPeerRequest && !sync && !updatedAfter && !syncPage && !heal);
    // A phone's sync read says which identity epoch answered it, so a phone that synced from the main server before a
    // take-over replaces what it holds (services/identity-epoch.ts). Before the 304 below: a platform cache that
    // revalidates takes the 304's headers over the ones it stored.
    if (sync || updatedAfter) ctx.set(EPOCH_HEADER, syncEpochHeaderValue());

    // A signed read of one listing by id that isn't a sync is the phone's event page (apps/native utils/db.ts
    // fetchEventDetail), and getPosts notes it for that member's deltas (the engine's noteEventReadOutsideSync). So it is
    // never answered 304: the phone's platform HTTP cache sends the last ETag of that URL by itself, and a 304 would skip
    // the note while the app writes the stored body. It is one row. Every other read keeps its 304.
    const notesTheRead = !!viewerPubkey && !guestView && (!!id || !!ids) && !sync && !updatedAfter;
    // A member's set from a cursor is never answered 304 while the delta would send one of its listings again whatever
    // changed (engine postsResentTo): the phone wrote it back as it isn't (the deal heal, the event page), and the tag,
    // which describes the node's rows, can't tell (review of #1805, finding 2). Asked only where the tag matches.
    const resendsOfSet = () => {
        if (!nearbySet || !updatedAfter || !reader) return false;
        const inSet = new Set(nearbySet.ids);
        return postsResentTo(db, reader, updatedAfter).some(postId => inSet.has(postId));
    };
    const ifNoneMatch = typeof ctx.get === 'function' ? ctx.get('If-None-Match') : ctx.headers?.['if-none-match'];
    if (ifNoneMatch && !notesTheRead) {
        const cleanInm = ifNoneMatch.replace(/^W\//, '');
        const cleanEtag = etag.replace(/^W\//, '');
        if ((cleanInm === cleanEtag || ifNoneMatch.includes(cleanEtag)) && !resendsOfSet()) {
            // A heal answer confirmed is a page that went to the key: its row's time moves (engine/photo-keys.ts
            // restartPhotoHealFor), and nothing else, since the row already records this answer.
            if (heal) notePhotoHealAnsweredAgain(ctx.state.actor as string | undefined);
            // A by-area 304: the phone's set is the set. Remembered, so its next changed set is a diff against it
            // (engine/nearby-set-memory.ts), and the memory warms on every phone's first quiet cycle.
            if (nearbySet) nearbySetMemory().confirmed(viewerPubkey!, nearbySet);
            ctx.status = 304;
            return;
        }
    }

    if (types && types.length === 0) {
        // Only unknown types asked for: nothing matches. An empty list must not fall through to "no filter". A member's
        // set is then empty, in its own shape.
        ctx.status = 200;
        ctx.type = 'application/json';
        ctx.body = nearby ? JSON.stringify({ posts: [], set: [], setHash: nearbySetHash([], []), tied: [] }) : '[]';
        return;
    }
    // A visitor's posts each go through guestPost below, so the read leaves out what guestPost would replace (`guest`):
    // no author's trust profile, photo or trade count per post.
    const listing = {
        id, ids, type, types, excludeEvents, category, query: q, tags, free, authorPubkey: author, viewerPubkey: reader, beansOnly, audienceScope,
        targetGroupId, assignedTo, includeHidden, includeVoters, coarse: guestView || undefined, guest: guestView || undefined, eventOnline,
        neighbourhood: neighbourhood || undefined, lendable: lendableOnly || undefined, shopId, asKeeper: asKeeper || undefined,
        withKnowledge: withKnowledge || undefined,
    };
    // On a node with members on demand and no by-area listings, a member's plain delta sends again each listing whose
    // author changed their card since, as a set's delta does: the phone holds no card for most of its listings' authors,
    // and shows the name and face the row carried (opus-1859-confirm1 NB-2). Every other node's delta is as before.
    const localAuthorCardsChanged = switches.membersOnDemand && !switches.nearbyListings && !!updatedAfter && !guestView;
    let posts: MarketplacePost[];
    if (nearbySet) {
        // The rows of the set, read as the phone's sync reads them (every state, so a listing taken off goes as its
        // tombstone), kept to the set: whole, or what changed since the cursor (the author-standing half and the
        // listings sent again included), paged by key as any sync read.
        // A delta sends again each listing whose author changed their card since (a new name, a new face): the row carries
        // them, and a phone on a node with members on demand keeps no card for its listings' authors.
        posts = getPosts({ ...listing, ids: nearbySet.ids, limit, updatedAfter: nearbyWhole ? undefined : updatedAfter, sync: true, syncPage,
            authorCardsChanged: !nearbyWhole && !!updatedAfter });
    } else if (ids) {
        posts = getPosts({ ...listing, limit: IDS_MAX, updatedAfter, sync });
    } else if (heal && updatedAfter) {
        // Answered whole: first the delta, exactly as asked (every row changed since the cursor, the author standing
        // changes and the listings sent again among them), then the node's other listings in heal order (engine
        // getPostsForPhotoHeal: those with a photo first, the ones on the board before the finished ones), as a first
        // sync reads them for this reader. The delta is main's, uncut; the page after it holds PHOTO_HEAL_PAGE_ROWS less
        // the delta's rows, and at least PHOTO_HEAL_MIN_PAGE_ROWS, so an answer is about as large as main's largest (a
        // first sync) and a phone on a slow link still gets it inside its 30 s; a node with more listings heals over the
        // key's next syncs.
        const delta = getPosts({ ...listing, limit, offset, updatedAfter, sync, syncPage, localAuthorCardsChanged });
        const pageRows = Math.max(PHOTO_HEAL_MIN_PAGE_ROWS, PHOTO_HEAL_PAGE_ROWS - delta.length);
        const read = { after: heal.after, limit: Math.min(limit, pageRows), next: null as string | null };
        const inDelta = new Set(delta.map(p => p.id));
        const rest = getPostsForPhotoHeal(listing, read).filter(p => !inDelta.has(p.id));
        posts = [...delta, ...rest];
        notePhotoHealServed(ctx.state.actor as string | undefined, updatedAfter, heal, read.next ?? null);
    } else {
        // A read with a point measures at most ONE_PASS_MAX_MEASURED posts in a single pass (DoS review F5): the radius
        // is optional and the offset unbounded, so one public GET could otherwise measure and sort every post on the node.
        // That bounds the whole read only with no radius and no filter; with either, the scan and sort before the bound
        // still grow with the posts (engine PostFilter.measureAtMost): F5 is still open for those reads.
        posts = getPosts({
            ...listing, limit, offset, updatedAfter, sync, syncPage, localAuthorCardsChanged,
            near: point ? { ...point, radiusKm } : undefined, sortByDistance: byDistance,
            measureAtMost: point ? ONE_PASS_MAX_MEASURED : undefined, pinsFirst: pinsFirst || undefined,
        });
    }
    // Who took a listing, and the deal it is in, go to that trade's two people only (withoutTradeParty): its author, or
    // the member who took it, and for an enterprise's side its keepers. Everyone else sees it spoken for or done.
    // ⚡ Bolt: Pre-compute treasury keys in O(1) set lookup to avoid repeated N+1 SQLite queries per post row during feed response mapping
    const treasuryKeys = new Set(
        (db.prepare("SELECT public_key FROM members WHERE is_treasury = 1").all() as { public_key: string }[]).map(r => r.public_key)
    );
    const isTreasuryFast = (pk: string): boolean => treasuryKeys.has(pk);

    const tradeSide = (p: MarketplacePost): boolean => isTradeParty(p, reader)
        || (!!reader && isTreasuryFast(p.authorPublicKey) && canOperateTreasury(reader, p.authorPublicKey))
        || (!!reader && !!p.acceptedBy && isTreasuryFast(p.acceptedBy) && canOperateTreasury(reader, p.acceptedBy));
    const isMember = viewerTier(ctx) === 'member';
    let shown = guestView ? posts.map(guestPost)
        : posts.map(p => (p.acceptedBy || p.pendingTransactionId) && !tradeSide(p) ? withoutTradeParty(p) : p);
    // A visitor (unsigned or non-member) gets no authorBannerUrl (DESIGN-pictures-fable.md §6 S6).
    if (!isMember) {
        shown = shown.map(p => {
            if ('authorBannerUrl' in p) {
                const { authorBannerUrl: _, ...rest } = p;
                return rest as MarketplacePost;
            }
            return p;
        });
    }
    // "This helped" (slice K5): a member's signed read of pages by id says whether they tapped each; a list, a sync and a
    // copy never carry one member's taps. A signed read by id is never answered 304 (notesTheRead above), so it is fresh.
    // The Local guide badge on the writer's line (slice K8) rides the same read alone, worked out now, so no copy keeps one.
    if (withKnowledge && reader && (id || ids) && !sync && !updatedAfter) shown = withWriterLocalGuide(withHelpedByMe(shown, reader));
    // A member's set answers its rows and the set's ids (DESIGN-global-sync-by-area §2.3): the phone drops what it holds
    // outside them and fetches what it lacks by `ids=`. `tied`, the ids of the set that are theirs or tied to them, which
    // the phone keeps past its cap whatever it holds of the deal or the chat. Every other read keeps the bare list. The
    // contract: `tied` stays string[]; a new shape gets a new field name. A phone reads any other shape as no `tied` and
    // keeps the ties it stored (apps/native utils/posts-nearby.ts nearbyPageOf).
    // A phone that says `setOnce=1` reconciles after a read's last page only, so it is named the set there alone: each page
    // with a next key is `{ posts }`. At a busy town the 500 ids are ~11 KB gzipped (UUIDs barely compress), which rode on
    // each of a first sync's three pages (REPORT-geosync-load-B, item 1). A phone without it gets the set on each page.
    // A phone that sends the hash of the set it holds (`setHash`) is answered `{ posts, setUnchanged: <that hash> }` where
    // the set would go while that is still the set (item 2): a field no node before it sends, so a phone never reads an
    // answer that merely lacks the set (a node's or a proxy's fault) as "unchanged". At a busy town an edit's delta was ~12 KB
    // of ids; now it is the hash. A phone that sends none, or another, gets the set.
    // A phone that also says `setDiff=1` is answered `{ posts, setAdd, setDrop, setHash, tied? }` where its set changed,
    // against a hash this node named or confirmed to this member and still holds (engine/nearby-set-memory.ts): the ids
    // that came in, nearest first, and the ones that went, `tied` only where it moved. At a busy town a delta whose set
    // moved named ~500 ids, 11.8-15.5 KB gzipped (REPORT-geosync-load-B); now it names the few that changed. The phone
    // writes the result only where it hashes to `setHash`. Anything else is the whole set, as before; a phone that never
    // says `setDiff` is never answered a diff.
    const setOnce = ctx.query.setOnce === '1';
    const setPart = nearbySet && !(setOnce && syncPage?.next)
        ? nearbySetMemory().answer(viewerPubkey!, nearbySet, { setHash: ctx.query.setHash, setDiff: ctx.query.setDiff === '1' })
        : null;
    const bodyStr = JSON.stringify(!nearbySet ? shown : { posts: shown, ...setPart });

    if (syncPage?.next) ctx.set(POSTS_NEXT_HEADER, syncPage.next);
    ctx.status = 200;
    ctx.type = 'application/json';
    ctx.body = bodyStr;
});

router.post('/api/marketplace/posts', async (ctx) => {
    // A member's copy holds only what a copy may (engine/event-copy.ts); every other post is the body as it came.
    const requestBody = copyBody((ctx as any).requestBody || {});
    // The event fields are not read here: an event is built by `createEventFromBody` from the whole body.
    const { id, type, category, title, description, price_c, priceType, authorPublicKey, lat, lng, photos, repeatable, cashAlsoNeeded, reach, reachPeers, pollOptions, durationDays, pollOpenVote, pollOther, audienceScope, targetGroupId, targetPubkey, assignedTo,
        lendable, lendMaxDays, lendTerms, replacementValue, shopId, tags, freeTags, shownFrom, unitsLeft, lot, photoFocus } = requestBody;
    // The price is whole hundredths, `price_c` (money-body.ts): a body with the old `credits` is an app from before them.
    if ((ctx as any).requestBody && 'credits' in (ctx as any).requestBody) {
        ctx.status = 400;
        ctx.body = { error: AMOUNT_C_REQUIRED_TEXT, code: AMOUNT_C_REQUIRED };
        return;
    }
    if (!type || !title || !authorPublicKey) {
        ctx.status = 400;
        ctx.body = { error: 'type, title, and authorPublicKey are required' };
        return;
    }
    if (!isCreatablePostType(type)) {
        ctx.status = 400;
        ctx.body = { error: 'type is offer, need, poll or event. Local knowledge is added in Learn (POST /api/knowledge/posts).', code: 'unknown_type' };
        return;
    }
    if (!assertActorEntitled(ctx, authorPublicKey)) return;
    // This route posts as the SIGNER and nobody else.
    //
    // It used to accept a keeper naming their enterprise as `authorPublicKey` and record them as
    // `created_by` — and the comment here said the web app's event form hosted through it with "Post as".
    // It never could: the signature middleware (https-server.ts) refuses ANY body field ending in
    // `pubkey`/`publickey` that is not the signer, and `authorPublicKey` is not on the allowlist of fields
    // that name someone else on purpose — it must not be, or this route would become spoofable. So an
    // enterprise-hosted event died with 403 "Signature validation failed" before the handler ran, while
    // the handler's own tests passed, because they drive the router directly and never cross the
    // middleware. That is the same trap the middleware's note about `seller` describes.
    //
    // Acting FOR an enterprise puts it in the URL path instead, where no spoof check applies and the
    // treasury route checks keepership: POST /api/treasury/:treasury/{offer,need,event}. So refuse here
    // rather than keep a keeper branch nothing can reach. A non-keeper naming an enterprise has already
    // been refused above, with the answer that fits their case.
    const actor = ctx.state?.actor as string | undefined;
    if (actor !== authorPublicKey) {
        ctx.status = 403;
        ctx.body = { error: word('Post as an enterprise through its own route: POST /api/treasury/:treasury/{offer,need,event}') };
        return;
    }
    if (type === 'offer' || type === 'need') {
        if (!Array.isArray(photos) || photos.length === 0) {
            ctx.status = 400;
            ctx.body = { error: word('Add a photo first') };
            return;
        }
    }
    if (Array.isArray(photos)) {
        const photoRefusal = routePhotosRefusal(photos);
        if (photoRefusal) {
            ctx.status = 400;
            ctx.body = { error: photoRefusalText(photoRefusal, POST_PHOTO_FORMAT_ERROR) };
            return;
        }
    }
    try {
        // G3, global profile: a muted member can't post (403), and a new account has its daily limits (429).
        assertNotMuted(actor);
        // A poll keeps no photos, and more than a post can hold is the engine's 400, not a limit.
        assertMayPost(authorPublicKey, type !== 'poll' && Array.isArray(photos) ? Math.min(photos.length, 5) : 0);
        // Every profile: 100 new posts a day (W-main, engine/writer-bounds.ts), after probation's stricter 3. The engine
        // runs it once every refusal of the post itself has passed (an unfinished profile, a group the author is not in),
        // so a limit never answers for a post that may not be made at all.
        const underDailyPosts = () => assertMayPostToday(authorPublicKey);
        // Events go through the shared builder, so this route and the enterprise's own cannot drift on
        // what an event is (routes/event-post.ts).
        const timeOut: EventTimeOut = {};
        // A gift this Offer opened (engine/credit-unlock-tell.ts offerOpened), for the answer's `giftOpened`.
        const opened: OfferOpened = { notices: [] };
        // A member's copy from their own community (engine/event-copy.ts); null for every other post.
        const copy = copyOfRequest(shownFrom, requestBody);
        const post = type === 'event'
            ? createEventFromBody(requestBody, authorPublicKey, undefined, underDailyPosts, timeOut, undefined, copy)
            : createPost(
            // A listing put in a shop with no category of its own starts in the shop's (engine/shops.ts newListingCategory).
            type, category || newListingCategory(shopId) || 'other', title, description || '',
            // How the price is counted is passed as sent (one fee when none is named): the engine checks it against
            // POST_PRICE_TYPES (assertPostFields), and a loan's against the lendable ones, so a wrong one is refused in the engine's
            // words rather than made one fee. A weekly or monthly Offer must stay weekly or monthly: that is what makes a standing deal.
            price_c ?? 0, priceType ?? 'fixed', authorPublicKey,
            // With no place, on a node that syncs by area, the engine gives the listing its author's area (Q4).
            lat != null ? Number(lat) : undefined,
            lng != null ? Number(lng) : undefined,
            photos,
            repeatable !== undefined ? parsePostFlag(repeatable, 'repeatable') : false,
            id,
            cashAlsoNeeded !== undefined ? parsePostFlag(cashAlsoNeeded, 'cashAlsoNeeded') : false,
            // #143 step 4. Passed through RAW — `normaliseReach` in the engine is the single place that
            // decides what an unrecognised reach means, and it fail-closes to 'local'. Validating here as
            // well would put two answers in the codebase for "what if this is nonsense".
            {
                reach, reachPeers, pollOptions, durationDays, pollOpenVote, pollOther, audienceScope, targetGroupId, targetPubkey, assignedTo, beforeWrite: underDailyPosts,
                // A lendable Offer and its terms, raw: the engine checks each (engine/post-fields.ts assertLendFields).
                lendable, lendMaxDays, lendTerms, replacementValue,
                // A price for each one: how many, and a price for all, raw: the engine holds them to the rules (engine/per-item.ts).
                unitsLeft, lot,
                // The shop to put it in, raw: the engine checks it is the author's own (engine/shops.ts assertShopForPost).
                shopId,
                // Its tags, raw: the engine holds them to the library (engine/post-fields.ts assertPostTags). An app that
                // sends none makes a listing as before.
                tags,
                // The tags its author typed, raw: the engine holds them to the rule (engine/post-fields.ts assertFreeTags).
                freeTags,
                // Each photo's focus, raw: held to two numbers 0 to 1 by the engine (@beanpool/core photoFocusList).
                photoFocus,
                shownCopy: copy,
                opened,
            }
        );
        if (!post) {
            ctx.status = 400;
            ctx.body = { error: word('Failed — author must be a registered member') };
            return;
        }
        // A copy's create is its device's first word that it is in step (engine/copy-lease.ts).
        if (copy) leaseFrom(post.id, actor);

        // `giftOpened`: the Post that opened the credit someone gave them (DESIGN-credit-unlock-offer-fable.md §2.8, §2.11), in
        // their own answer only, for the thank-you.
        ctx.body = { success: true, post: readOfCopy(post, actor), ...eventTimeAnswer(timeOut), ...(opened.giftOpened ? { giftOpened: opened.giftOpened } : {}) };
    } catch (e: any) {
        // A Beans price on a node with Beans off: 403 profile_no_beans, with the plain message (state-engine).
        if (respondProfileRefusal(ctx, e)) return;
        if (respondShopRefusal(ctx, e)) return;
        if (respondItemRefusal(ctx, e, word('Failed to create post'))) return;
        ctx.status = 400;
        ctx.body = {
            error: memberErrorText(e, word('Failed to create post')),
            ...(e?.code === POST_ID_TAKEN_CODE ? { code: POST_ID_TAKEN_CODE } : {}),
            // The Need door's refusal (engine/credit-unlock.ts assertNeedAllowed): its code and the member's own gift beside it.
            ...(e?.code === 'GIFT_WAITING' || e?.code === 'OFFER_FIRST' ? { code: e.code, gift: e.gift } : {}),
        };
    }
});

router.post('/api/marketplace/posts/remove', async (ctx) => {
    try {
        const { id, authorPublicKey } = (ctx as any).requestBody || {};
        if (!id || !authorPublicKey) {
            ctx.status = 400;
            ctx.body = { error: 'id and authorPublicKey are required' };
            return;
        }
        const actor = ctx.state?.actor as string | undefined;
        if (!actor) {
            ctx.status = 401;
            ctx.body = { error: word('Authentication required') };
            return;
        }

        const postRow = db.prepare("SELECT author_pubkey, target_group_id, audience_scope, target_pubkey, assigned_to FROM posts WHERE id = ?").get(id) as any;
        if (!postRow) {
            ctx.status = 404;
            ctx.body = { error: word('Post not found') };
            return;
        }

        let entitled = false;
        if (actor === postRow.author_pubkey) {
            entitled = true;
        } else if (postRow.audience_scope === 'group' && postRow.target_group_id) {
            const isConv = db.prepare(
                "SELECT 1 FROM group_members WHERE group_id = ? AND member_pubkey = ? AND role = 'convenor' AND status = 'active'"
            ).get(postRow.target_group_id, actor);
            if (isConv) {
                entitled = true;
            }
        } else if (isTreasury(postRow.author_pubkey) && canOperateTreasury(actor, postRow.author_pubkey)) {
            entitled = true;
        }

        // Someone who may not take it down and can't see it either (a group's or a direct post, engine/post-sight.ts)
        // hears what an id nobody has hears, not that it is someone else's. A keeper of the enterprise that wrote it is
        // entitled above whether or not they can see it.
        if (!entitled && postOutOfSight(postRow, actor)) {
            ctx.status = 404;
            ctx.body = { error: word('Post not found') };
            return;
        }
        if (!entitled) {
            ctx.status = 403;
            ctx.body = { error: isTreasury(postRow.author_pubkey)
                ? word('You are not an authorized keeper of this enterprise')
                : word('Not authorized to act on behalf of this identity')
            };
            return;
        }

        const removed = removePost(id, actor);
        ctx.body = { success: removed };
    } catch (e: any) {
        // A convenor whose account is suspended (engine/posts.ts removePost) is refused as a non-member is: 403.
        ctx.status = e?.code === NOT_A_MEMBER_CODE || e?.code === CONVENOR_PAUSED_CODE ? 403 : 400;
        ctx.body = { error: memberErrorText(e, word('Failed to remove post')) };
    }
});

/** A copy's lease from its own author's write (engine/copy-lease.ts). Never in the write's way: it is the write that counts. */
function leaseFrom(id: string, actor: string | undefined): void {
    if (!actor || standbyWritesNothing()) return;
    try {
        confirmCopies([id], actor);
    } catch (e) {
        console.warn(`[Copies] lease not stamped for ${id.slice(0, 8)}:`, e);
    }
}

// A device's word that the copies it tends are still in step at home (engine/copy-lease.ts; @beanpool/core show-on-global.ts):
// each of the signer's own is kept on the board for another 14 days, and one the lease took off goes back on. What isn't the
// signer's copy is passed over and named in nothing: the count is of their own.
router.post('/api/marketplace/posts/copies/confirm', async (ctx) => {
    const { ids } = (ctx as any).requestBody || {};
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required') };
        return;
    }
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > COPY_CONFIRM_MOST || ids.some((x) => typeof x !== 'string' || x.length === 0 || x.length > 200)) {
        ctx.status = 400;
        ctx.body = { error: `ids is 1 to ${COPY_CONFIRM_MOST} copy ids` };
        return;
    }
    if (!membersOnlyHere(ctx)) return;
    try {
        ctx.body = { success: true, confirmed: confirmCopies(ids, actor).length };
    } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: memberErrorText(e, word('Failed to update post')) };
    }
});

// "Take questions about this on the global community" (engine/event-copy.ts): an Offer's or Need's door, by its own author alone.
// A route of its own, since an edit is refused to a muted member and closing a door never is.
router.post('/api/marketplace/posts/takes-questions', async (ctx) => {
    const { id, on } = (ctx as any).requestBody || {};
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required') };
        return;
    }
    if (typeof id !== 'string' || typeof on !== 'boolean') {
        ctx.status = 400;
        ctx.body = { error: 'id and on are required' };
        return;
    }
    if (!membersOnlyHere(ctx)) return;
    try {
        const now = setCopyQuestions(id, actor, on);
        if (now === null) {
            ctx.status = 404;
            ctx.body = { error: word('Post not found or not owned by you') };
            return;
        }
        ctx.body = { success: true, takesQuestions: now };
    } catch (e: any) {
        if (respondProfileRefusal(ctx, e)) return;
        ctx.status = typeof e?.status === 'number' ? e.status : 400;
        ctx.body = { error: memberErrorText(e, word('Failed to update post')) };
    }
});

router.post('/api/marketplace/posts/update', async (ctx) => {
    try {
        const { id, authorPublicKey, ...updates } = (ctx as any).requestBody || {};
        // The price is whole hundredths, `price_c` (money-body.ts): an edit with the old `credits` is refused, never ignored.
        if ('credits' in updates) {
            ctx.status = 400;
            ctx.body = { error: AMOUNT_C_REQUIRED_TEXT, code: AMOUNT_C_REQUIRED };
            return;
        }
        if (!id || !authorPublicKey) {
            ctx.status = 400;
            ctx.body = { error: 'id and authorPublicKey are required' };
            return;
        }
        if (!assertActorEntitled(ctx, authorPublicKey)) return;
        // The answer is the post as its author has it, and for an event a convenor may edit, or an enterprise's Offer or Need
        // its keeper may (engine/posts.ts updatePost), that is someone else, with their name. The engine refuses a non-member
        // convenor or keeper on every node; here the visitors' view answers first.
        if (!membersOnlyHere(ctx)) return;
        // G3, global profile: an edit publishes too, so a muted member can't make one; on probation, an edit can't
        // bring in photos past the day's allowance. A photo the post already has comes back as its own URL.
        const actor = ctx.state?.actor as string;
        assertNotMuted(actor);
        if (Array.isArray(updates.photos)) {
            const photoRefusal = routePhotosRefusal(updates.photos);
            if (photoRefusal) {
                ctx.status = 400;
                ctx.body = { error: photoRefusalText(photoRefusal, POST_PHOTO_FORMAT_ERROR) };
                return;
            }
            const own = new RegExp(`^/api/marketplace/posts/${String(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/photos/\\d+(\\?.*)?$`);
            const fresh = updates.photos.filter((p: unknown) => !(typeof p === 'string' && own.test(p))).length;
            assertMayEditPhotos(actor, String(id), Math.min(updates.photos.length, 5), fresh);
        }
        // A member's copy keeps to what a copy holds (engine/event-copy.ts). A home price is a copy's alone (engine updatePost).
        const isCopy = (db.prepare('SELECT shown_from_host FROM posts WHERE id = ?').get(id) as { shown_from_host: string | null } | undefined)?.shown_from_host != null;
        if (isCopy) copyUpdates(updates);
        const timeOut: EventTimeOut = {};
        const post = updatePost(id, authorPublicKey, updates, ctx.state?.actor, timeOut);
        if (!post) {
            ctx.status = 404;
            ctx.body = { error: word('Post not found or not owned by you') };
            return;
        }
        // An edit of a copy is its device's word that it is in step, a 1.4.6 phone's 30-day resend included (engine/copy-lease.ts).
        if (isCopy) leaseFrom(String(id), actor);
        ctx.body = { success: true, post: readOfCopy(post, actor), ...eventTimeAnswer(timeOut) };
    } catch (e: any) {
        if (respondProfileRefusal(ctx, e)) return;
        if (respondShopRefusal(ctx, e)) return;
        if (respondItemRefusal(ctx, e, word('Failed to update post'))) return;
        // A convenor whose account is suspended, editing their group's event, or a keeper of a closed enterprise
        // (engine/posts.ts updatePost): 403.
        ctx.status = e?.code === NOT_A_MEMBER_CODE || e?.code === CONVENOR_PAUSED_CODE || e?.code === ENTERPRISE_CLOSED_CODE ? 403 : 400;
        ctx.body = { error: memberErrorText(e, word('Failed to update post')) };
    }
});

// ===================== POLLS API =====================

router.post('/api/marketplace/posts/:id/vote', async (ctx) => {
    try {
        const { id } = ctx.params;
        const { optionId, voterPublicKey, voterPubkey, signature, otherWords } = (ctx as any).requestBody || {};
        const actor = ctx.state?.actor as string | undefined;
        if (!actor) {
            ctx.status = 401;
            ctx.body = { error: word('Authentication required') };
            return;
        }
        if ((voterPublicKey && voterPublicKey !== actor) || (voterPubkey && voterPubkey !== actor)) {
            ctx.status = 403;
            ctx.body = { error: word('Cannot vote on behalf of another member') };
            return;
        }
        if (!id || !optionId) {
            ctx.status = 400;
            ctx.body = { error: 'id and optionId are required' };
            return;
        }
        const voter = actor;
        const sig = signature;
        const result = votePoll(id, voter, optionId, sig, otherWords);
        ctx.body = result;
    } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: memberErrorText(e, word('Failed to record vote')) };
    }
});

// A poll's typed Other: its maker's and the owners' only (engine/poll-other.ts, which says who and when). Each answers for the
// signer alone, and only these routes carry the words.
function pollOtherRefused(ctx: any, e: any, fallback: string): void {
    ctx.status = e instanceof PollOtherError ? e.status : 400;
    ctx.body = { error: memberErrorText(e, fallback) };
}

router.get('/api/marketplace/posts/:id/other-answers', async (ctx) => {
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required') };
        return;
    }
    try {
        // Fresh for each reader: never in a shared cache.
        ctx.set('Cache-Control', 'no-store');
        ctx.body = readPollOtherAnswers(ctx.params.id, actor);
    } catch (e: any) {
        pollOtherRefused(ctx, e, word('Failed to read the typed answers'));
    }
});

router.post('/api/marketplace/posts/:id/other-answers/:answerId/report', async (ctx) => {
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required') };
        return;
    }
    if (isReportRateLimited(actor)) {
        ctx.status = 429;
        ctx.body = { error: 'rate_limited', message: 'You have sent a lot of reports recently. Please try again in an hour.' };
        return;
    }
    try {
        const report = reportPollOtherAnswer(ctx.params.id, ctx.params.answerId, actor);
        // The owners and admins hear of it, by kind and count: not awaited, as a report's route does (routes/community.ts).
        if (!report.duplicate) noteNewReport('', actor).catch((e) => logger.warn('SYS', `[Alerts] A new report could not be told: ${e instanceof Error ? e.message : String(e)}`));
        ctx.body = { success: true, duplicate: report.duplicate };
    } catch (e: any) {
        pollOtherRefused(ctx, e, word('Failed to report the typed answer'));
    }
});

router.post('/api/marketplace/posts/:id/other-answers/:answerId/remove', async (ctx) => {
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required') };
        return;
    }
    try {
        removePollOtherAnswer(ctx.params.id, ctx.params.answerId, actor);
        ctx.body = { success: true };
    } catch (e: any) {
        pollOtherRefused(ctx, e, word('Failed to remove the typed answer'));
    }
});

/**
 * When the signer may next start a poll for the whole community (engine/poll-week.ts), asked by both apps before they open the
 * poll form so a member who may not yet is told the date before typing a word: `{ nextAt }`, an ISO time, or null when they
 * may now. A poll for a group or for one person is not counted, so it does not move this. Null for an owner or admin too, whose
 * limit is the Settings one. The signer's own answer, never another member's, so never cached.
 */
router.get('/api/marketplace/polls/next-start', async (ctx) => {
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required') };
        return;
    }
    ctx.set('Cache-Control', 'no-store');
    ctx.body = { nextAt: memberNextPollStartAt(actor, ownerAdminLimit(actor)) };
});

router.post('/api/marketplace/polls/vote', async (ctx) => {
    try {
        const { postId, id, optionId, voterPublicKey, voterPubkey, signature, otherWords } = (ctx as any).requestBody || {};
        const targetId = postId || id;
        const actor = ctx.state?.actor as string | undefined;
        if (!actor) {
            ctx.status = 401;
            ctx.body = { error: word('Authentication required') };
            return;
        }
        if ((voterPublicKey && voterPublicKey !== actor) || (voterPubkey && voterPubkey !== actor)) {
            ctx.status = 403;
            ctx.body = { error: word('Cannot vote on behalf of another member') };
            return;
        }
        if (!targetId || !optionId) {
            ctx.status = 400;
            ctx.body = { error: 'postId and optionId are required' };
            return;
        }
        const voter = actor;
        const sig = signature;
        const result = votePoll(targetId, voter, optionId, sig, otherWords);
        ctx.body = result;
    } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: memberErrorText(e, word('Failed to record vote')) };
    }
});

router.post('/api/marketplace/posts/:id/close', async (ctx) => {
    try {
        const { id } = ctx.params;
        const { authorPublicKey, authorPubkey } = (ctx as any).requestBody || {};
        const actor = ctx.state?.actor as string | undefined;
        if (!actor) {
            ctx.status = 401;
            ctx.body = { error: word('Authentication required') };
            return;
        }
        if ((authorPublicKey && authorPublicKey !== actor) || (authorPubkey && authorPubkey !== actor)) {
            ctx.status = 403;
            ctx.body = { error: word('Cannot close poll on behalf of another member') };
            return;
        }
        if (!id) {
            ctx.status = 400;
            ctx.body = { error: 'id is required' };
            return;
        }
        const post = closePoll(id, actor);
        if (!post) {
            ctx.status = 404;
            ctx.body = { error: word('Poll not found or unauthorized') };
            return;
        }
        ctx.body = { success: true, post };
    } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: memberErrorText(e, word('Failed to close poll')) };
    }
});

router.post('/api/marketplace/polls/close', async (ctx) => {
    try {
        const { postId, id, authorPublicKey, authorPubkey } = (ctx as any).requestBody || {};
        const targetId = postId || id;
        const actor = ctx.state?.actor as string | undefined;
        if (!actor) {
            ctx.status = 401;
            ctx.body = { error: word('Authentication required') };
            return;
        }
        if ((authorPublicKey && authorPublicKey !== actor) || (authorPubkey && authorPubkey !== actor)) {
            ctx.status = 403;
            ctx.body = { error: word('Cannot close poll on behalf of another member') };
            return;
        }
        if (!targetId) {
            ctx.status = 400;
            ctx.body = { error: 'postId is required' };
            return;
        }
        const post = closePoll(targetId, actor);
        if (!post) {
            ctx.status = 404;
            ctx.body = { error: word('Poll not found or unauthorized') };
            return;
        }
        ctx.body = { success: true, post };
    } catch (e: any) {
        ctx.status = 400;
        ctx.body = { error: memberErrorText(e, word('Failed to close poll')) };
    }
});

// A pin (engine/pins.ts, DESIGN-pinning-fable.md §4): signed member routes, as /close is, so no automation token and no
// assistant reaches them. Who it is is the signature's alone: the body says how long, and nothing else is read from it.
function answerPinRefusal(ctx: { status: number; body: unknown }, e: unknown): boolean {
    if (!(e instanceof PinRefusal)) return false;
    ctx.status = e.status;
    ctx.body = { error: e.message, code: e.code };
    return true;
}

router.post('/api/marketplace/posts/:id/pin', async (ctx) => {
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required') };
        return;
    }
    try {
        const { postId, pinnedUntil, pinnedAt } = pinPost(ctx.params.id, actor, (ctx as any).requestBody?.days);
        ctx.body = { success: true, postId, pinnedUntil, pinnedAt };
    } catch (e) {
        if (!answerPinRefusal(ctx, e) && !respondProfileRefusal(ctx, e)) throw e;
    }
});

router.post('/api/marketplace/posts/:id/unpin', async (ctx) => {
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required') };
        return;
    }
    try {
        const { postId } = unpinPost(ctx.params.id, actor, canOperateTreasury);
        ctx.body = { success: true, postId, pinnedUntil: null, pinnedAt: null };
    } catch (e) {
        if (!answerPinRefusal(ctx, e) && !respondProfileRefusal(ctx, e)) throw e;
    }
});

// ===================== EVENTS API =====================

// RSVP: body `{ status: 'going' | 'interested' | null }`; null is "not going". The member is always the
// signed actor — nobody RSVPs for someone else. Cancelling an event is the existing remove route.
router.post('/api/marketplace/posts/:id/rsvp', async (ctx) => {
    try {
        const { id } = ctx.params;
        const body = (ctx as any).requestBody || {};
        const actor = ctx.state?.actor as string | undefined;
        if (!actor) {
            ctx.status = 401;
            ctx.body = { error: word('Authentication required') };
            return;
        }
        if ((body.memberPublicKey && body.memberPublicKey !== actor) || (body.memberPubkey && body.memberPubkey !== actor)) {
            ctx.status = 403;
            ctx.body = { error: word('Cannot RSVP on behalf of another member') };
            return;
        }
        const status = body.status ?? null;
        if (status !== null && status !== 'going' && status !== 'interested') {
            ctx.status = 400;
            ctx.body = { error: "status must be 'going', 'interested' or null" };
            return;
        }
        ctx.body = rsvpEvent(id, actor, status, body.signature);
    } catch (e: any) {
        // A member's copy: going is at home, so the answer is the door (engine/event-copy.ts).
        if (e?.code === EVENT_COPY_CODE) {
            ctx.status = 409;
            ctx.body = { error: e.message, code: EVENT_COPY_CODE };
            return;
        }
        ctx.status = 400;
        ctx.body = { error: memberErrorText(e, word('Failed to record RSVP')) };
    }
});

// Let in: body `{ memberPublicKey } | { everyone: true }`, `letIn` (default true; false takes it back). The host only, on
// an event whose host lets people in (DESIGN-global-member-privacy-fable.md §2.2, §2.4). Answers the post as the host
// sees it, `eventRsvps[].letInAt` included. 404 for an event the caller can't see, 403 not the host, 410 ended, 409
// cancelled, 400 "They haven't tapped Going".
router.post('/api/marketplace/posts/:id/let-in', async (ctx) => {
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required') };
        return;
    }
    // The answer names the people Going: the visitors' view answers first, as on every route that hands its caller a person.
    if (!membersOnlyHere(ctx)) return;
    const body = (ctx as any).requestBody || {};
    if (body.letIn !== undefined && typeof body.letIn !== 'boolean') {
        ctx.status = 400;
        ctx.body = { error: 'letIn must be true or false' };
        return;
    }
    try {
        ctx.body = letInEvent(ctx.params.id, actor,
            { memberPublicKey: body.memberPublicKey, everyone: body.everyone === true }, body.letIn !== false);
    } catch (e: any) {
        const msg = memberErrorText(e, 'Could not let them in');
        ctx.status = msg === 'Event not found' ? 404
            : msg === LET_IN_ONLY_HOST || msg.includes('suspended') || msg === NOT_A_MEMBER_ERROR ? 403
            : msg === 'This event has ended' ? 410
            : msg === 'This event has been cancelled' ? 409
            : 400;
        ctx.body = { error: msg };
    }
});

// --------------------- Event chat (docs/events-on-the-map.md §2.2, slice 4) ---------------------
//
// The chat's id IS the event's id. Every call is signed: the host and everyone marked Going may read and
// post, the host may remove a message, and the chat is read-only once the event ends or is cancelled. The
// private note rides on the read so the client can pin it at the top without storing it as a message.

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Map an event-chat refusal onto a status. Anything unrecognised is a 400, as elsewhere on this router. */
function eventChatStatus(msg: string): number {
    if (msg.includes('Event not found')) return 404;
    if (msg.includes('no longer available')) return 410;
    if (msg === EVENT_CHAT_HIDDEN) return 409;
    if (msg === EVENT_CHAT_WAITING) return 403;
    if (msg.includes('Only the host and people going') || msg.includes('Only the host can remove')) return 403;
    if (msg === NOT_A_MEMBER_ERROR) return 403;
    if (msg.includes('Frozen') || msg.includes('disabled') || msg.includes('suspended')
        || msg.includes('pruned') || msg.includes('Account closed')
        || msg.includes('Device key has been invalidated') || msg.includes('Member not found')) return 403;
    if (msg.includes('Message not found')) return 404;
    return 400;
}

/** A refusal's body: waiting for the host carries `code: 'waiting_for_host'`, so an app never reads it as "not going". */
function eventChatRefusalBody(msg: string): { error: string; code?: string } {
    return msg === EVENT_CHAT_WAITING ? { error: msg, code: EVENT_CHAT_WAITING_CODE } : { error: msg };
}

router.get('/api/marketplace/posts/:id/chat', async (ctx) => {
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required') };
        return;
    }
    // Same clamping as every other paged route, capped at this chat's page of 100.
    const limit = Math.min(clampLimit(ctx.query.limit), 100);
    const offset = clampOffset(ctx.query.offset);
    try {
        ctx.body = getEventThread(ctx.params.id, actor, limit, offset);
    } catch (e: any) {
        const msg = memberErrorText(e, 'Could not open the event chat');
        ctx.status = eventChatStatus(msg);
        ctx.body = eventChatRefusalBody(msg);
    }
});

router.post('/api/marketplace/posts/:id/chat/message', async (ctx) => {
    // The only route on this router that writes a row per call with no cost, no cap and no cooldown: an
    // event chat is the host plus everyone Going, so a flood lands in a real inbox and a push-free write
    // loop is cheap to run. Throttled per signed member in the chat bucket, as group chat is — not the per-IP
    // auth limiter, which also guards recovery and pairing for everyone behind the same NAT.
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required') };
        return;
    }
    if (!chatRateLimit(ctx, actor)) return;
    const body = (ctx as any).requestBody || {};
    const text = typeof body.text === 'string' ? body.text : (typeof body.message === 'string' ? body.message : '');
    let clientId: string | undefined;
    if (body.clientId !== undefined && body.clientId !== null) {
        if (typeof body.clientId !== 'string' || !UUID_V4.test(body.clientId)) {
            ctx.status = 400;
            ctx.body = { error: 'clientId must be a UUID v4' };
            return;
        }
        clientId = body.clientId.toLowerCase();
    }
    if (!text.trim()) {
        ctx.status = 400;
        ctx.body = { error: word('Message text cannot be empty') };
        return;
    }
    try {
        // A muted member (G3) sends nothing anyone else reads.
        assertNotMuted(actor);
        const message = postEventThreadMessage(ctx.params.id, actor, text, clientId);
        ctx.status = 201;
        ctx.body = { success: true, message };
    } catch (e: any) {
        if (respondProfileRefusal(ctx, e)) return;
        const msg = memberErrorText(e, 'Could not post the message');
        if (e?.code === 'ID_CONFLICT' || msg.includes('already exists')) {
            ctx.status = 409;
            ctx.body = { error: msg };
            return;
        }
        ctx.status = eventChatStatus(msg);
        ctx.body = eventChatRefusalBody(msg);
    }
});

router.post('/api/marketplace/posts/:id/chat/remove', async (ctx) => {
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required') };
        return;
    }
    // The answer names the writer. The engine refuses a non-member on every node (removeEventThreadMessage); here, as
    // on every route that hands its caller a person, the visitors' view answers first.
    if (!membersOnlyHere(ctx)) return;
    const body = (ctx as any).requestBody || {};
    const messageId = body.messageId || body.id;
    if (!messageId || typeof messageId !== 'string') {
        ctx.status = 400;
        ctx.body = { error: 'messageId is required' };
        return;
    }
    try {
        const message = removeEventThreadMessage(ctx.params.id, messageId, actor);
        ctx.body = { success: true, message };
    } catch (e: any) {
        const msg = memberErrorText(e, 'Could not remove the message');
        ctx.status = eventChatStatus(msg);
        ctx.body = { error: msg };
    }
});

// ===================== MARKETPLACE TRANSACTIONS =====================

/**
 * A standing deal's `standing` from a body (DESIGN-standing-deals-fable §2.3), with the host this request came to: never the
 * body's own, and only the fields the engine reads. Undefined when the body has none (today's one-off deal).
 */
function standingFromBody(ctx: any, standing: any): StandingStart | undefined {
    if (standing === undefined || standing === null) return undefined;
    const s = typeof standing === 'object' ? standing : {};
    return {
        authorisation: { payload: s.authorisation?.payload, signature: s.authorisation?.signature },
        untilStopped: s.untilStopped === true ? true : undefined,
        periods: typeof s.periods === 'number' ? s.periods : undefined,
        startsAt: typeof s.startsAt === 'string' ? s.startsAt : undefined,
        requestHost: typeof ctx.request?.host === 'string' ? ctx.request.host : undefined,
    };
}

/** A standing deal's own refusals: their status and code with their words (engine/standing-deals.ts, engine/escrow.ts). */
const STANDING_CODES = new Set([
    STANDING_AUTH_CODE, 'standing_keeper', 'standing_gone', 'standing_payer_only',
    // A short week's refusals (DESIGN-getting-paid-fable §3.1): each says why in the member's words.
    'standing_payee_only', 'standing_change_body', 'standing_change_taken', 'standing_lower_moved', 'standing_lower_amount', 'standing_ask_open',
    'standing_ask_limit', 'standing_ask_gone',
]);
function respondStandingRefusal(ctx: any, err: any): boolean {
    if (!STANDING_CODES.has(err?.code)) return false;
    ctx.status = typeof err.status === 'number' ? err.status : 400;
    ctx.body = { error: err.message, code: err.code };
    return true;
}

router.post('/api/marketplace/posts/accept', async (ctx) => {
    try {
        const { postId, buyerPublicKey, hours, standing, itemOption, expect_c } = (ctx as any).requestBody || {};
        if (!postId || !buyerPublicKey) {
            ctx.status = 400;
            ctx.body = { error: 'postId and buyerPublicKey are required' };
            return;
        }
        if (!assertActorEntitled(ctx, buyerPublicKey)) return;
        const actor = ctx.state?.actor as string | undefined;
        const standingStart = standingFromBody(ctx, standing);
        // A listing priced for each one is taken up for a number or all (DESIGN-per-item-price-fable.md §3): the count goes
        // to the engine as the body holds it, unread, so a count that isn't a whole number is refused there, never rounded.
        const tx = acceptPost(postId, buyerPublicKey, standingStart ? undefined : dealQuantityFromBody(hours),
            { authSigner: actor, standing: standingStart, item: { n: hours, option: itemOption, expect_c } });
        ctx.body = { success: true, transaction: tx };
    } catch (err: any) {
        // A lendable Offer is asked for, never taken in one step (engine/escrow.ts acceptPost): its code goes with its words,
        // so an app can open the ask instead.
        if (err?.code === LEND_ASK_FIRST_CODE) {
            ctx.status = 409;
            ctx.body = { error: err.message, code: LEND_ASK_FIRST_CODE };
            return;
        }
        if (respondCopyNoDeal(ctx, err)) return;
        if (respondStandingRefusal(ctx, err)) return;
        if (respondItemTakeUpRefusal(ctx, err, word('Failed to accept post'))) return;
        // A post taken or changed since the app showed it: the 400 it always was, with its code (engine/escrow.ts).
        if (err?.code === POST_GONE_CODE) {
            ctx.status = 400;
            ctx.body = { error: err.message, code: POST_GONE_CODE };
            return;
        }
        if (respondDealOpen(ctx, err)) return;
        // #102: the escrow engine refuses a visitor's draw — surface it as 503 + code, not a 400.
        respondSettlementAware(ctx, err, 'Failed to accept post');
    }
});

// Pay now at the table: a member standing at a stall with the goods in hand takes up an Offer priced for each one and
// releases it in one tap (DESIGN-stall-consignment-fable.md §5.2 row a, §6 slice 6; Marty, 26 Nov 2026, question 7). The
// accept above and the complete below, in one request, with every check of both kept: buyer the member, seller the
// Offer's author, one fee at the release. Cash never enters BeanPool, so nothing here speaks of it.
//
// The body is the accept route's own: `postId`, `hours` how many, `itemOption` 'each' or 'lot', `expect_c` the total the
// buyer's screen showed, each passed to the engine unread; and an optional `requestId` (engine/money-requests.ts). It
// names no key: the buyer is the signer, so the signature middleware refuses a body naming anyone else before this runs.
// Only an Offer priced for each one (a stall's goods are): a one-off deal keeps its hold so the buyer can check before
// releasing. The flow is one copy with an enterprise's take-up (routes/take-up-and-release.ts).
router.post('/api/marketplace/posts/pay-now', async (ctx) => {
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) { ctx.status = 401; ctx.body = { error: word('Authentication required') }; return; }
    const raw = (ctx as any).requestBody;
    const b = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    // One sale, paid and released now; never a standing deal, which pays its periods later with no further tap.
    if ('standing' in b) { ctx.status = 400; ctx.body = { error: word('Pay now pays for one sale; it can’t start a standing deal.') }; return; }
    const { postId, hours, itemOption, expect_c, requestId } = b;
    if (typeof postId !== 'string' || postId === '') { ctx.status = 400; ctx.body = { error: word('Say which Offer to pay for (postId, as text).') }; return; }
    takeUpAndRelease(ctx, {
        payer: actor, signer: actor, postId, hours, itemOption, expect_c,
        requestOf: () => moneyRequestOf(actor, PAY_NOW_ROUTE, requestId, { postId, hours, itemOption, expect_c }),
        eachOnly: { error: word('Pay now is only for an Offer priced for each one. Take this one up and release it once you have what you paid for.'), code: PAY_NOW_EACH_ONLY_CODE },
        cancelled: { error: word('That sale was cancelled, so nothing more was paid.'), code: PAY_NOW_CANCELLED_CODE },
        heldText: word('Your Beans are held for this, but they aren’t released yet. Release them from Your deals.'),
        refusedText: word('Failed to accept post'),
        logTag: 'Pay now',
    });
});

router.post('/api/marketplace/posts/request', async (ctx) => {
    try {
        const { postId, buyerPublicKey, hours } = (ctx as any).requestBody || {};
        if (!postId || !buyerPublicKey) {
            ctx.status = 400;
            ctx.body = { error: 'postId and buyerPublicKey are required' };
            return;
        }
        if (!assertActorEntitled(ctx, buyerPublicKey)) return;
        const tx = requestPost(postId, buyerPublicKey, dealQuantityFromBody(hours));
        if (!tx) throw Object.assign(new Error(word('Cannot request — post not found or unauthorized')), { code: POST_GONE_CODE });
        ctx.body = { success: true, transaction: tx };
    } catch (err: any) {
        if (respondCopyNoDeal(ctx, err)) return;
        if (respondItemTakeUpRefusal(ctx, err, word('Failed to request post'))) return;
        // As accept: a post gone or changed since the app showed it, the 400 it always was, with its code.
        if (err?.code === POST_GONE_CODE) {
            ctx.status = 400;
            ctx.body = { error: err.message, code: POST_GONE_CODE };
            return;
        }
        if (respondDealOpen(ctx, err)) return;
        respondSettlementAware(ctx, err, 'Failed to request post');
    }
});

router.post('/api/marketplace/transactions/approve', async (ctx) => {
    try {
        const { transactionId, authorPublicKey, standing } = (ctx as any).requestBody || {};
        if (!transactionId || !authorPublicKey) {
            ctx.status = 400;
            ctx.body = { error: 'transactionId and authorPublicKey are required' };
            return;
        }
        if (!assertActorEntitled(ctx, authorPublicKey)) return;
        const actor = ctx.state?.actor as string;
        const tx = approvePostRequest(transactionId, authorPublicKey, { authSigner: actor, standing: standingFromBody(ctx, standing) });
        if (!tx) {
            ctx.status = 400;
            ctx.body = { error: word('Cannot approve — request not found or unauthorized') };
            return;
        }
        ctx.body = { success: true, transaction: tx };
    } catch (err: any) {
        if (respondCopyNoDeal(ctx, err)) return;
        if (respondStandingRefusal(ctx, err)) return;
        if (respondItemTakeUpRefusal(ctx, err, word('Failed to approve request'))) return;
        respondSettlementAware(ctx, err, 'Failed to approve request');
    }
});

router.post('/api/marketplace/transactions/reject', async (ctx) => {
    try {
        const { transactionId, authorPublicKey } = (ctx as any).requestBody || {};
        if (!transactionId || !authorPublicKey) {
            ctx.status = 400;
            ctx.body = { error: 'transactionId and authorPublicKey are required' };
            return;
        }
        if (!assertActorEntitled(ctx, authorPublicKey)) return;
        if (!membersOnlyHere(ctx)) return; // the answer is the trade, with the other party (engine: assertNodeMember)
        const tx = rejectPostRequest(transactionId, authorPublicKey);
        if (!tx) {
            ctx.status = 400;
            ctx.body = { error: word('Cannot reject — request not found or unauthorized') };
            return;
        }
        ctx.body = { success: true, transaction: tx };
    } catch (err: any) {
        respondSettlementAware(ctx, err, 'Failed to reject request');
    }
});

router.post('/api/marketplace/transactions/cancel-request', async (ctx) => {
    try {
        const { transactionId, buyerPublicKey } = (ctx as any).requestBody || {};
        if (!transactionId || !buyerPublicKey) {
            ctx.status = 400;
            ctx.body = { error: 'transactionId and buyerPublicKey are required' };
            return;
        }
        if (!assertActorEntitled(ctx, buyerPublicKey)) return;
        if (!membersOnlyHere(ctx)) return; // the answer is the trade, with the other party (engine: assertNodeMember)
        const tx = cancelPostRequest(transactionId, buyerPublicKey);
        if (!tx) {
            ctx.status = 400;
            ctx.body = { error: word('Cannot cancel — request not found or unauthorized') };
            return;
        }
        ctx.body = { success: true, transaction: tx };
    } catch (err: any) {
        respondSettlementAware(ctx, err, 'Failed to cancel request');
    }
});

router.post('/api/marketplace/transactions/complete', async (ctx) => {
    const { transactionId, confirmerPublicKey, finalHours, hours } = (ctx as any).requestBody || {};
    if (!transactionId || !confirmerPublicKey) {
        ctx.status = 400;
        ctx.body = { error: 'transactionId and confirmerPublicKey are required' };
        return;
    }
    if (!assertActorEntitled(ctx, confirmerPublicKey)) return;
    if (!membersOnlyHere(ctx)) return; // the answer is the trade, with the other party (engine: assertNodeMember)
    // A quantity the engine can't read is refused there, not dropped here (engine/post-fields.ts dealQuantityFromBody).
    const parsedFinalHours = dealQuantityFromBody(finalHours !== undefined ? finalHours : hours);
    try {
        const actor = ctx.state?.actor as string;
        const tx = completePostTransaction(transactionId, confirmerPublicKey, parsedFinalHours, { authSigner: actor });
        if (!tx) {
            ctx.status = 400;
            ctx.body = { error: word('Cannot complete — transaction not found or not authorized') };
            return;
        }
        ctx.body = { success: true, transaction: tx, alreadyCompleted: !!(tx as any).alreadyCompleted };
    } catch (e: any) {
        // A per-item deal released for another number than its own (engine/escrow.ts, design D5): 400 with its code.
        if (respondItemTakeUpRefusal(ctx, e, word("This deal couldn't be completed."))) return;
        const rawCode = e?.status ?? e?.statusCode;
        const statusCode = typeof rawCode === 'number' && Number.isInteger(rawCode) && rawCode >= 400 && rawCode <= 599
            ? rawCode
            : 400;
        ctx.status = statusCode;
        // The top-up at the end of an hourly deal is a spending door: the credit rule's code beside its sentence, and the gift
        // with GIFT_WAITING, which only the payer is ever thrown (federation-settlement.ts creditRefusalFields).
        ctx.body = { error: memberErrorText(e, word("This deal couldn't be completed.")), ...creditRefusalFields(e) };
    }
});

// A standing deal's Stop (either side: after the period paid, or at once in the grace) and Extend (the payer, a new signed
// authorisation): signed requests, the signer named by the middleware; a keeper acts for an enterprise side
// (engine/standing-deals.ts).
async function standingStep(ctx: any, step: (id: string, actor: string, body: any) => Record<string, unknown>): Promise<void> {
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required') };
        return;
    }
    if (!membersOnlyHere(ctx)) return;
    try {
        ctx.body = { success: true, standing: step(String(ctx.params.id), actor, (ctx as any).requestBody || {}) };
    } catch (err: any) {
        if (respondStandingRefusal(ctx, err)) return;
        respondSettlementAware(ctx, err, 'Failed to change the standing deal');
    }
}

router.post('/api/marketplace/standing/:id/stop', (ctx) => standingStep(ctx, (id, actor) => stopStandingDeal(id, actor)));
router.post('/api/marketplace/standing/:id/extend', (ctx) => standingStep(ctx, (id, actor, body) =>
    extendStandingDeal(id, actor, standingFromBody(ctx, body.standing ?? body) ?? { authorisation: { payload: '', signature: '' } })));
// A short week (DESIGN-getting-paid-fable §3.1): the payee lowers one period alone, or the payer asks to pay less (the side
// is the signer's); the payee answers an ask, yes or no; the payer takes it back. The change's id is the app's UUID.
router.post('/api/marketplace/standing/:id/lower', (ctx) => standingStep(ctx, (id, actor, body) =>
    lowerStandingPeriod(id, actor, { id: body.id, periodNo: body.periodNo, beans_c: body.beans_c })));
router.post('/api/marketplace/standing/:id/lower/:changeId/answer', (ctx) => standingStep(ctx, (id, actor, body) =>
    answerStandingAsk(id, String(ctx.params.changeId), actor, body.yes)));
router.post('/api/marketplace/standing/:id/lower/:changeId/withdraw', (ctx) => standingStep(ctx, (id, actor) =>
    withdrawStandingAsk(id, String(ctx.params.changeId), actor)));

router.post('/api/marketplace/transactions/cancel', async (ctx) => {
    try {
        const { transactionId, cancellerPublicKey } = (ctx as any).requestBody || {};
        if (!transactionId || !cancellerPublicKey) {
            ctx.status = 400;
            ctx.body = { error: 'transactionId and cancellerPublicKey are required' };
            return;
        }
        if (!assertActorEntitled(ctx, cancellerPublicKey)) return;
        if (!membersOnlyHere(ctx)) return; // the answer is the trade, with the other party (engine: assertNodeMember)
        const tx = cancelPostTransaction(transactionId, cancellerPublicKey);
        if (!tx) {
            ctx.status = 400;
            ctx.body = { error: word('Cannot cancel — transaction not found or not authorized'), code: TRANSACTION_GONE_CODE };
            return;
        }
        ctx.body = { success: true, transaction: tx };
    } catch (err: any) {
        respondSettlementAware(ctx, err, 'Failed to cancel transaction');
    }
});

router.post('/api/marketplace/posts/pause', async (ctx) => {
    try {
        const { postId, authorPublicKey } = (ctx as any).requestBody || {};
        if (!postId || !authorPublicKey) {
            ctx.status = 400;
            ctx.body = { error: 'postId and authorPublicKey are required' };
            return;
        }
        if (!assertActorEntitled(ctx, authorPublicKey)) return;
        const actor = ctx.state?.actor as string | undefined;
        const success = pausePost(postId, authorPublicKey, actor);
        if (success) {
            ctx.body = { success: true };
            return;
        }
        // Return 400 status on failed mutation instead of HTTP 200 with { success: false }
        ctx.status = 400;
        ctx.body = { success: false, error: word('Post not found, not active, or not owned by author') };
    } catch (e: any) {
        ctx.status = e?.code === NOT_A_MEMBER_CODE || e?.code === ENTERPRISE_CLOSED_CODE ? 403 : 400;
        ctx.body = { error: memberErrorText(e, word('Failed to pause post')) };
    }
});

router.post('/api/marketplace/posts/resume', async (ctx) => {
    try {
        const { postId, authorPublicKey } = (ctx as any).requestBody || {};
        if (!postId || !authorPublicKey) {
            ctx.status = 400;
            ctx.body = { error: 'postId and authorPublicKey are required' };
            return;
        }
        if (!assertActorEntitled(ctx, authorPublicKey)) return;
        // Putting a post back up publishes it, so a muted member (G3) can't; pausing one stays open.
        assertNotMuted(ctx.state?.actor as string | undefined);
        assertNotMuted(authorPublicKey);
        const actor = ctx.state?.actor as string | undefined;
        const success = resumePost(postId, authorPublicKey, actor);
        if (success) {
            ctx.body = { success: true };
            return;
        }
        // Return 400 status on failed mutation instead of HTTP 200 with { success: false }
        ctx.status = 400;
        ctx.body = { success: false, error: word('Post not found, not paused, or not owned by author') };
    } catch (e: any) {
        if (respondProfileRefusal(ctx, e)) return;
        // One of a shop's Offers while the shop is closed for now: 409 shop_paused (engine/shops.ts).
        if (respondShopRefusal(ctx, e)) return;
        ctx.status = e?.code === NOT_A_MEMBER_CODE || e?.code === ENTERPRISE_CLOSED_CODE ? 403 : 400;
        ctx.body = { error: memberErrorText(e, word('Failed to resume post')) };
    }
});

router.get('/api/marketplace/transactions', async (ctx) => {
    const publicKey = ctx.query.publicKey as string;
    const status = ctx.query.status as string | undefined;
    if (!publicKey) {
        ctx.status = 400;
        ctx.body = { error: 'publicKey query parameter is required' };
        return;
    }
    // A member's trades are theirs, an enterprise's its keepers', whatever ENFORCE_READ_AUTH says, as the ledger's are
    // (routes/community.ts OWN_LEDGER_ERROR): with read auth opted out anyone, unsigned too, read who traded with whom.
    const actor = ctx.state?.actor as string | undefined;
    if (!actor) {
        ctx.status = 401;
        ctx.body = { error: word('Authentication required') };
        return;
    }
    const isSelf = actor === publicKey;
    const isAuthorizedKeeper = Boolean(isTreasury(publicKey) && canOperateTreasury(actor, publicKey));
    if (!isSelf && !isAuthorizedKeeper) {
        ctx.status = 403;
        ctx.body = { error: isTreasury(publicKey)
            ? word('You are not authorized to view transactions for this enterprise')
            : word('You may only view your own marketplace transactions')
        };
        return;
    }
    const limit = clampLimit(ctx.query.limit);
    const offset = clampOffset(ctx.query.offset);
    const transactions = getMarketplaceTransactions(publicKey, status ? { status } : undefined, limit, offset);
    // The phone reads this on every sync cycle (apps/native services/pillar-sync.ts), and a member with deals was sent the
    // whole list each time: 12,617 bytes, 3,288 gzipped (#1792's measurement). So it has a tag of the answer itself and of
    // who asked, as routes/home.ts makes one: no change to a trade that shows in the list (a new one, a step on, a rating,
    // a cancel, a dispute settled, a party renamed, a cover photo) can leave the tag standing, and one reader's tag never
    // confirms another's copy, two keepers of the same enterprise included. The list is still read on every request; what
    // a 304 saves is the bytes. `private, no-cache`: the phone's platform cache (OkHttp, NSURLCache) keeps the copy and
    // asks each time, and no shared cache in front of the node may keep it. Vary on the reader's key only, never on the
    // signature headers, which change on every request and would leave the platform cache no copy to ask about.
    const etag = `"mtx-${crypto.createHash('sha256').update(`${actor}\n${publicKey}\n${JSON.stringify(transactions)}`).digest('hex').slice(0, 32)}"`;
    ctx.set('ETag', etag);
    ctx.set('Cache-Control', 'private, no-cache');
    if (typeof ctx.vary === 'function') ctx.vary('X-Public-Key');
    // Compared the weak way, as every route here does: an answer gzipped on the way out carries the tag as W/"…"
    // (api-compression.ts), and the phone sends back whichever it was given.
    const inm = ctx.get('If-None-Match');
    if (inm && inm.split(',').some(t => t.trim().replace(/^W\//, '') === etag)) {
        ctx.status = 304;
        return;
    }
    ctx.body = transactions;
});


    return router;
}
