// Marketplace Posts pure database reads and search keyword generators.
//
// Extracted from apps/server/src/state-engine.ts.

import type Database from 'better-sqlite3';
import {
    copiedFreeTags,
    elidedWord,
    foldApostrophes,
    freeTagsOf,
    joinCompounds,
    knownSearchTags,
    parseReachPeers,
    plainWords,
    postTagsOf,
    tagById,
    tagSearchWords,
    type PostReach,
    type AudienceScope,
    type KnowledgeFields,
    type KnowledgeSource,
    word
} from '@beanpool/core';
import { getMemberTrustProfile } from './trust.js';
import { isVisitorKey, isSuspendedAccount } from './members.js';
import { isGroupConvenor } from './groups.js';
import { PINS_MAX, TIER_LEVELS, avatarUrlOf, lendBackAroundOf, photoFocusFromStored, pollIsSealed, shopPhotoUrlOf, tierIndexForName, wordsFor, type PhotoFocus } from '@beanpool/core';
import { areaBox, boundingBox, roundToArea, placeForOthers, neighbourhoodBox } from './geo.js';
import { onPublicBoard, postPhotoUrl } from './photo-url.js';
import { prepared, preparedShape } from './statements.js';
import { readRepeatRule, readRepeatSkips, restorableBefore, upcoming, type EventRepeatRule } from './event-series.js';
// A refusal with values in it, in English as a template literal wrote it, its sentence marked for the way out to find
// again in the member's language (member-words.ts).
const { t: tr } = wordsFor('en');

type Db = Database.Database;

export interface PollOption {
    id: string;
    text: string;
    votes?: number;
    percentage?: number;
    /**
     * Of this option's votes, how many came from new or 12-word accounts (MarketplacePost.pollNewOrWordsVotes). Only on a
     * poll whose split may be shown (POLL_ORIGINS_SPLIT_MIN). Counted from the votes on each read, never from a stored copy.
     */
    newOrWordsVotes?: number;
    /** This option is Other, which takes typed words (@beanpool/core poll-other). Only the node sets it. */
    other?: true;
}

export interface PollVoteRecord {
    voterPubkey: string;
    voterCallsign?: string;
    optionId: string;
    createdAt: string;
}

export type EventState = 'scheduled' | 'updated' | 'cancelled';
export type EventRsvpStatus = 'going' | 'interested';

export interface EventRsvpRecord {
    memberPubkey: string;
    memberCallsign?: string;
    status: EventRsvpStatus;
    updatedAt: string;
    /** When the host let them in, on an event whose host lets people in (eventHostLetsIn); null while they wait. */
    letInAt?: string | null;
}

/** How many of a repeating event's dates a by-id read lists (DESIGN-event-times §4, "Next dates"). */
export const EVENT_NEXT_DATES = 6;

/**
 * One of a repeating event's next dates, as the detail lists them; a cancelled one is marked, so its host can undo it. A
 * cancelled date before the event's current one comes first while it hasn't ended (restorableBefore): it can be brought
 * back until `endAt`.
 */
export interface EventNextDate {
    /** "YYYY-MM-DD" in the event's zone. */
    date: string;
    startLocal: string;
    startAt: string;
    endAt: string;
    cancelled: boolean;
}

export interface MarketplacePost {
    id: string;
    /** `knowledge`: Local knowledge (@beanpool/core knowledge.ts), read only by a filter that says `withKnowledge`. */
    type: 'offer' | 'need' | 'poll' | 'event' | 'knowledge';
    category: string;
    title: string;
    description: string;
    /** The price, whole hundredths of a Bean; 0 is Free. */
    price_c: number;
    priceType?: 'fixed' | 'each' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'per_kg' | string;
    authorPublicKey: string;
    authorCallsign: string;
    createdAt: string;
    updatedAt?: string;
    active: boolean;
    status: 'active' | 'pending' | 'completed' | 'cancelled' | 'paused' | string;
    repeatable?: boolean;
    /** #108: a real cash outlay is involved (fuel/consumables). No amount — terms live in the chat. */
    cashAlsoNeeded?: boolean;
    /**
     * A lendable Offer (DESIGN-tool-library-fable.md §2.3, DESIGN-shops-and-tools-fable.md §12 S3): one borrower at a time,
     * `pending` while it is out, back to `active` when the loan is done or called off. Such a post is `repeatable` too, which
     * every app that predates lending reads as "back on the board after each deal". Only on a lendable post, as are the four
     * below, so every other post reads byte for byte as before.
     */
    lendable?: boolean;
    /** The longest loan, in days. */
    lendMaxDays?: number;
    /** The lender's terms, in their words. */
    lendTerms?: string;
    /** What it would cost to replace, in the lender's own words and currency. Shown, never parsed: settled between the two. */
    replacementValue?: string;
    /**
     * An Offer priced for each one (`priceType` 'each'; DESIGN-per-item-price-fable.md §3, @beanpool/core per-item.ts): how
     * many can be taken up now, and its price for all of them as stored, for the number it was set for (on offer only while
     * that many are left, core lotOffered). Only on such a listing, so every other post reads byte for byte as before.
     */
    unitsLeft?: number;
    lot?: { units: number; price_c: number };
    /** While it is out: when it is due back (the hand-over plus the loan's days, @beanpool/core lendBackAroundOf). Never a name. */
    lendBackAround?: string;
    /**
     * The shop it is in (DESIGN-shops-and-tools-fable.md §9.1, slice S1; apps/server engine/shops.ts): an Offer its author put
     * in their shop, or an enterprise's in the enterprise's. Only on a post in one, so every other post reads byte for byte
     * as before, and an app that predates shops shows it as the Offer it is.
     */
    shopId?: string;
    /**
     * When it was featured in its shop (DESIGN-shops-round3-enterprise-shopfront-fable.md §4; apps/server engine/shops.ts
     * featureOffer): one of the six the shopfront draws first. Only on a featured Offer; a visitor's copy never carries it.
     */
    featuredAt?: string;
    /**
     * A pin (DESIGN-pinning-fable.md §2; apps/server engine/pins.ts): when it ends, and when it was made. Only on a pinned
     * post, so every other post reads byte for byte as before and an app that predates pins shows it as the post it is.
     * Read through @beanpool/core pinLive: the stamp can outlast the pin by up to an hour, until the node tidies it.
     */
    pinnedUntil?: string;
    pinnedAt?: string;
    /**
     * What made it when its author's own app did not: 'assistant:<grant id>' for an owner's AI assistant (apps/server
     * agent/owner-posts.ts). On the standby copy's payload (sync.ts postOfRow), and on its author's own read (or a keeper's of
     * the enterprise that wrote it, getPosts); never to another reader, a visitor or a broadcast (publicBroadcastPost).
     */
    createdVia?: string;
    /** A knowledge post's own fields (@beanpool/core KnowledgeFields; DESIGN-local-knowledge-fable.md §4.1). Absent on every other type. */
    knowledge?: KnowledgeFields;
    acceptedBy?: string;
    acceptedByCallsign?: string;
    acceptedAt?: string;
    pendingTransactionId?: string;
    completedAt?: string;
    lat?: number;
    lng?: number;
    photos?: string[];
    /**
     * Each photo's focus, the part of it a card's crop keeps, beside `photos` in the same order (`null` for a photo with none;
     * @beanpool/core photo-focus.ts, posts.photo_focus). Only on a post with one, so every other post reads byte for byte as
     * before and an app from before focus points draws its own crop.
     */
    photoFocus?: Array<PhotoFocus | null>;
    originNode?: string;
    /**
     * A member's copy of an event, an Offer or a Need from their own community (DESIGN-list-on-global-fable.md §3; apps/server
     * engine/event-copy.ts). The stored columns, read by that file and on the standby copy's payload; no read of a post
     * by a member or a visitor sends either: `shownCopy` and `shownFrom` take their place.
     */
    shownFromHost?: string;
    shownFromPostId?: string;
    /**
     * An Offer's or Need's price at home, as words for a reader to draw ('<beans> <unit>', @beanpool/core copyPriceOf). Never a
     * price here: `price_c` stays 0, and it can't be bought, taken or compared.
     */
    shownPrice?: string;
    /**
     * Its member takes questions about it (apps/server engine/event-copy.ts). Sent to its author, and to a member while it is
     * up, with the name and key they write to. Never a visitor's.
     */
    takesQuestions?: boolean;
    /** This post is such a copy: it shows no author, and takes no RSVP and no deal. */
    shownCopy?: boolean;
    /** Where it is from, drawn from the directory row global holds for it at each read, never from the phone's words. */
    shownFrom?: ShownFrom;
    /**
     * Its author's read only: the community it is from is listed, and keeps its name off its members' listings here (its
     * directory push said `listingsFromHere: false`), so there is no `shownFrom`. The phone says why, once.
     */
    shownNameOff?: boolean;
    /** #143 step 4: how far this listing travels. Absent on a row written before the column existed → 'local'. */
    reach?: PostReach;
    /** Peer ids named when `reach === 'peers'`. Empty for every other reach. */
    reachPeers?: string[];
    /**
     * The least credit of the author's tier (TIER_LEVELS minCredit: 0, 200, 600 or 1,400), the tier their profile shows
     * (what they did, never the known grant, or a badge an owner or admin gave them where it is higher): tierForCredit of it is their badge,
     * and every member reads it, so it is never the figure itself. The name is historical: it is not beans sent.
     */
    authorEnergyCycled?: number;
    authorFoundingNeeded?: boolean;
    authorAvatarUrl?: string | null;
    /**
     * The shop banner URL of the author enterprise (Pictures S6): only on an enterprise's listing, from its shop
     * row's photo_ref. A member's listing carries none; a visitor (unsigned or non-member) gets none.
     */
    authorBannerUrl?: string | null;
    createdBy?: string;
    pollOptions?: PollOption[];
    pollClosesAt?: string;
    /**
     * A poll's ballot (Marty, 2026-09-28): false, anonymous (the default), where everyone sees only the counts; true, an
     * open vote, where members also see who chose what (`pollVotes`). Chosen when the poll is made, fixed once anyone
     * has voted. Polls only.
     */
    pollOpenVote?: boolean;
    totalVotes?: number;
    /**
     * How many of `totalVotes` came from new or 12-word accounts, each vote as its voter was when they voted
     * (configurePollVoteOrigins): on a poll on the public board of a node that says (the global profile, where anyone may
     * join, so one person with many cheap accounts could tip a count), once the poll has closed (pollOriginsMayShow).
     * Every vote still counts in `totalVotes` and each option's `votes`; this only says where they came from, as a count,
     * never who. Absent where the node doesn't say: a local community, a group's poll, a poll for one person, an open vote,
     * and every poll still open.
     */
    pollNewOrWordsVotes?: number;
    userVotedOptionId?: string;
    /**
     * The reader has answered this sealed poll (@beanpool/core pollIsSealed), which is all the node knows of their answer, so
     * `userVotedOptionId` is never set on one. The reader's own: never on a broadcast, never a visitor's.
     */
    pollAnswered?: boolean;
    pollVotes?: PollVoteRecord[];
    // Audience scoping (docs/the-commons.md §9, Item 10)
    audienceScope?: AudienceScope;
    targetGroupId?: string;
    targetGroupName?: string;
    targetPubkey?: string;
    assignedTo?: string;
    // Events (docs/events-on-the-map.md §2.1). Times are ISO UTC.
    eventStartAt?: string;
    eventEndAt?: string;
    eventPlaceName?: string;
    /**
     * The host and the people Going who may read it (mayReadEventPrivate): where the host lets people in, only those
     * they have let in. Omitted for every other reader (§2.3).
     */
    eventPrivateNote?: string;
    /**
     * "Host lets people in" (scratch/global-node/DESIGN-global-member-privacy-fable.md §2): Going is still one tap, and
     * the note and the event chat open to a Going member once the host has let them in.
     */
    eventHostLetsIn?: boolean;
    /** Where the host lets people in: whether the host has let this viewer in; null when they have no RSVP. */
    myLetIn?: boolean | null;
    eventState?: EventState;
    /**
     * The clock the host typed, "YYYY-MM-DDTHH:MM", in `eventTz` (a canonical IANA id); the node made the instants above from
     * them (DESIGN-event-times §1-§2). Absent on an event from before them.
     */
    eventStartLocal?: string;
    eventEndLocal?: string;
    eventTz?: string;
    /** An online event: no pin. */
    eventOnline?: boolean;
    /** Where to join an online event. Host and `going` only, exactly like `eventPrivateNote`. */
    eventLink?: string;
    /**
     * A repeating event (DESIGN-event-times §8): its rule, its last date ("YYYY-MM-DD", absent = until cancelled) and its
     * cancelled dates. The times above are its NEXT date, which the node moves on by itself. Absent on a one-off.
     */
    eventRepeat?: EventRepeatRule;
    eventRepeatUntil?: string;
    eventRepeatSkips?: string[];
    /** A repeating event read by its id: its next dates, the current one first. */
    eventNextDates?: EventNextDate[];
    /**
     * The viewer's RSVP when it is for one of the event's earlier dates ("You went on 16 Oct"): it no longer counts, and
     * `myRsvp` is null for the date the event has now. Until the 30-day prune takes it.
     */
    myLastRsvp?: { status: EventRsvpStatus; occurrenceAt: string };
    goingCount?: number;
    interestedCount?: number;
    /** The viewer's own RSVP; null when they have none. */
    myRsvp?: EventRsvpStatus | null;
    /** Host only: who has RSVPd. Everyone else sees the counts. */
    eventRsvps?: EventRsvpRecord[];
    /**
     * Hidden by reports (global profile, G3: apps/server/src/engine/auto-moderation.ts), waiting for a moderator.
     * Only its author and the moderators ever receive a hidden post, and to them it says so; everyone else gets
     * nothing, or a removal on a sync read.
     */
    hiddenByReportsAt?: string | null;
    /** A moderator took it down (G3). Carried by the replication export only. */
    removedByModeratorAt?: string | null;
    /** The server's search words for it, synonyms included (generateSearchKeywords). Carried by the replication export only. */
    searchKeywords?: string;
    /**
     * A knowledge post's seven columns as stored (`sources` is the stored JSON), for a standby to write verbatim (apps/server
     * engine/sync.ts postKnowledge). Carried by the replication export only; a reader gets `knowledge`.
     */
    knowledgeColumns?: {
        sources: string | null; place: string | null; lang: string | null; checkedAt: string | null;
        outdatedAt: string | null; outdatedNote: string | null; helped: number;
    };
    /**
     * Its tags from the library in core (DESIGN-owner-seeding-tags-fable.md §4.5): ids such as `food.fruit.lemon`, at most
     * five. Public with the listing, as its category is. Absent when it has none, so an untagged listing reads as before.
     */
    tags?: string[];
    /**
     * The tags its author typed (DESIGN-tags-free-entry-fable.md §2): their own words in their stored form, at most five,
     * in a column of their own, never mixed with `tags`. Public with the listing, as `tags` are. Absent when it has none.
     */
    freeTags?: string[];
    /**
     * Great-circle km from the point the reader gave (`PostFilter.near`), to 0.1 km; null for a post with no place.
     * Absent when no point was given (G4).
     */
    distanceKm?: number | null;
    /**
     * On a delta read (`updatedAfter`), the time of the read, on each listing it sends again whatever changed
     * (offBoardPostsToResend). It makes each such page differ from the one before, so a phone's fingerprint gate
     * (apps/native services/pillar-sync.ts parseIfChanged) applies it. No app stores or reads it.
     */
    resentAt?: string;
}

/** A copy's from-line and its door: every word of it from the community's own row of the directory. */
export interface ShownFrom {
    host: string;
    postId: string | null;
    name: string;
    url: string;
    /** `ask`: the community takes requests to join. `invite`: new members come by invite. */
    door: 'ask' | 'invite';
}

export interface PostFilter {
    id?: string;
    /**
     * These listings only, read as `id` reads one: by id, under the same rules for each (the route's `ids=`, at most
     * 100), or, with `sync` or `updatedAfter`, a sync read kept to them (a member's set, getNearbySet).
     */
    ids?: string[];
    type?: string;
    category?: string;
    status?: string;
    offset?: number;
    limit?: number;
    updatedAfter?: string;
    /**
     * A phone's sync read paged by key (SyncPage): every listing in one total order, newest changed first, each page
     * starting below the last row of the one before. Unset, a read is ordered and paged as it always was.
     */
    syncPage?: SyncPage;
    query?: string;
    /**
     * Listings tagged with any of these ids or with a tag under one (`food.fruit` finds `food.fruit.lemon`): the list
     * route's `tags=`, a saved-search card's ids (DESIGN-owner-seeding-tags-fable.md §4.6). Only ids the library knows are
     * asked (knownSearchTags), so nothing from outside becomes a pattern. With `query`, a listing either finds is read:
     * the Market sends the member's words and the ids they resolved to, so a listing tagged lemon is found from "limón".
     */
    tags?: string[];
    /**
     * Listings carrying exactly one of these typed tags: the list route's `free=`, what tapping a `#tag` opens
     * (DESIGN-tags-free-entry-fable.md §4). With `query` or `tags`, a listing any of them finds is read.
     */
    free?: string[];
    authorPubkey?: string;
    viewerPubkey?: string;
    /**
     * A keeper's read of the enterprise that is `authorPubkey`, as it would read its own (readsAsAuthor: its paused
     * listings too, and while it is paused for the season or winding up): the list route's `keeper=1`, which the keepers'
     * Manage console sends. Honoured only for a `viewerPubkey` who keeps it; anyone else reads as without it. Unset, a
     * keeper reads the enterprise's listings as every member does, as its public page does (PR #2405 review 4355985890).
     */
    asKeeper?: boolean;
    sync?: boolean;
    /** #108: exclude listings with a cash outlay — the beans-only browse. */
    beansOnly?: boolean;
    /** Lendable Offers only (the list route's `lendable=1`): a member's shop, things to borrow. */
    lendable?: boolean;
    /** The listings in this shop only (the list route's `shop=`, apps/server engine/shops.ts). */
    shopId?: string;
    /** The listings in any shop only: the shops near a place are read from them (apps/server routes/shops.ts). */
    inShop?: boolean;
    /**
     * Each shop once, by its nearest listing (needs `near` and `sortByDistance`, as the shops near a place read it with
     * `inShop`, apps/server routes/shops.ts): of each shop's listings the read would give, only the first in its order,
     * so `limit` and `offset` count shops, and a shop with many listings near the reader hides none past it. A listing
     * in no shop is its own. Ranked on ids and distances in the one pass, as every read with a point is (postRowsNear).
     */
    nearestPerShop?: boolean;
    includeInactive?: boolean;
    includeAllScopes?: boolean;
    audienceScope?: AudienceScope | string;
    targetGroupId?: string;
    assignedTo?: string;
    /** Restrict to these post types (the list route's `types=` parameter). */
    types?: string[];
    /**
     * Leave events out. The list route sets this unless the client opted in with `types=…event` or
     * `type=event`, so an app built before events never receives one (docs/events-on-the-map.md §2.6).
     */
    excludeEvents?: boolean;
    /**
     * Read Local knowledge too (`type = 'knowledge'`, @beanpool/core knowledge.ts). Without it every read leaves it out, by id
     * and by sync included, so an app built before it never meets one (DESIGN-local-knowledge-fable.md §2.3): the list route
     * sets it only for a member's read that names the type (`types=…,knowledge` or `type=knowledge`) where the node's
     * `knowledge` switch is on, and the node's own knowledge code (apps/server engine/knowledge.ts) for its own reads.
     */
    withKnowledge?: boolean;
    /**
     * Online events only (DESIGN-event-times §9): events with no pin, which a read near a point never meets. Home's "Coming
     * up" and a member's set on a node that syncs by area add them wherever the reader is (director amendment 2).
     */
    eventOnline?: boolean;
    /**
     * The viewer is a moderator (an owner, admin or moderator of this node): posts hidden by reports stay in,
     * marked `hiddenByReportsAt`. Without it only their author gets them. `includeAllScopes` includes them too.
     */
    includeHidden?: boolean;
    /**
     * Who voted for what in each open-vote poll (`pollVotes`, `pollOpenVote`), for a reader who reads as a member of this
     * node (readsAsMember) only: an open vote is open to members. An anonymous poll never carries its voters, with this
     * or without. Without it a poll carries its counts (`totalVotes`, each option's `votes` and `percentage`) and no
     * voters, so a read nobody vouched for can never leak them.
     */
    includeVoters?: boolean;
    /**
     * Distance search (global node G4, design §3.2). Every post read carries `distanceKm` from this point. With
     * `radiusKm`, only posts within it (great-circle) are read, and a post with no place is left out. Every other filter
     * applies as without it.
     */
    near?: { lat: number; lng: number; radiusKm?: number };
    /**
     * Nearest first (needs `near`): posts with no place last, then most recently updated first among equals. Without
     * it, the usual most-recently-updated order.
     */
    sortByDistance?: boolean;
    /**
     * The Market's own read (the route's plain read: no search, no tag, not one member's, not a shop's, and no radius but
     * the node's own): the live pins that pass the read's other conditions come first, newest pin first, then the list in
     * its order, nearest first or newest first (DESIGN-pinning-fable.md §2.9, §2.10; postRowsWithPins). They come from
     * anywhere: `near`'s radius, the node's, bounds the list below them. A pin changes the order only: it passes every
     * condition any row of the read passes but the distance, and the post is public, so nobody reads a post they weren't
     * already shown. No other read has it.
     */
    pinsFirst?: boolean;
    /**
     * Every place read as its coarse area (geo.ts roundToArea, 0.1°), for a visitor on a node that shows them the
     * listings but not the people (guestPost). Inside the query, not on the way out: the distance, the nearest-first
     * order, the radius and so the paging are all worked out from the area, so nothing read from many points can
     * place a post better than its area. Each post carries its area as `lat`/`lng`, and `distanceKm` in whole km.
     */
    coarse?: boolean;
    /**
     * Every place read as its neighbourhood (geo.ts neighbourhoodOf, about 1.1 km across both ways) but the ones the reader
     * (`viewerPubkey`) may have exactly (exactPlacesFor): a member's read where anyone can join in a minute (the node's
     * `openMembership`, scratch/global-node/DESIGN-global-member-privacy-fable.md §4). Inside the query as `coarse` is:
     * the distance, the order, the radius and the paging of each other post are worked out from its neighbourhood, so no
     * number of reads from different points places it better than that. Each such post carries its neighbourhood as
     * `lat`/`lng` and `distanceKm` in whole km; the reader's own carry the place, as without it. `coarse` wins over it.
     */
    neighbourhood?: boolean;
    /**
     * The reader gets each post as guestPost gives it (a visitor on a node that shows them the listings but not the
     * people, apps/server routes/marketplace.ts). guestPost puts a neutral value in place of the author's name, face,
     * standing and trade count, so the read neither reads nor works out any of them (GUEST_POST_ROW_SELECT, rowToPost):
     * no trust profile per post, no photo. Which posts there are, their order and everything else are as without it.
     * Set only where every post read is then passed through guestPost.
     */
    guest?: boolean;
    /**
     * The caller never reads the author's badge, `authorEnergyCycled` (apps/server routes/home-answer.ts: no Home card
     * carries it), so the author's trust profile is not worked out for this read and the badge is left 0, as a visitor's
     * read leaves it. Which posts there are, their order and every other field are as without it. Set only where nothing
     * the read returns is shown with a badge.
     */
    withoutTier?: boolean;
    /**
     * The most posts a read with a point measures in its one pass (postRowsNear), for a read a request from outside makes
     * (apps/server routes/marketplace.ts sets ONE_PASS_MAX_MEASURED). Without it the one pass (a filter circles don't
     * take, a radius, a reader far from every post, a page deeper than circles go) measures and sorts every post the
     * filter matches: one GET from a point nobody lives near, with a radius of the whole Earth, or at a deep offset, cost
     * a node of 100k posts 130 ms of its one thread (DoS review F5). With it, the one pass takes the most recently updated
     * of the matching posts, this many at most, before any distance is measured, and orders those: the same page
     * whenever fewer than this many match, and past that the nearest of the newest this many, with the pages beyond them
     * empty. Circles are unchanged: each already reads only a box near the reader.
     *
     * It bounds the read's cost only when the pass has no radius and no filter beyond the defaults: then the planner walks
     * idx_posts_updated_at and stops at the bound. With a radius (idx_posts_lat_lng) or a filter such as a category
     * (idx_posts_category) it sorts every matching post into a temporary B-tree before the bound applies, so only the
     * distance calls are bounded, not the scan and sort (the review of 06491de5: at 100k posts, radiusKm=20000 with a
     * category took 79.5 ms against main's 58.0, and with sort=recent 131.7 against 104.7, growing with the posts). F5 is
     * still open for those reads.
     */
    measureAtMost?: number;
    /**
     * "Coming up" (apps/server routes/home-answer.ts, the Home screen's events card): events that haven't ended and
     * start by this moment (an ISO time), a cancelled one left out, in START order, soonest first, so `limit` keeps the
     * soonest few. Without it a read of events is the most recently updated first, and an event posted weeks ahead
     * falls behind a hundred newer ones. Searched on idx_posts_event_start (type = 'event' is in the SQL as a literal,
     * so the planner may use that partial index), which walks the events in start order and stops at the limit.
     */
    upcomingUntil?: string;
    /**
     * A delta (`updatedAfter`) also sends each listing whose author changed their card since the cursor (members
     * .profile_updated_at: a new name, a new face), for a member's set of listings on a node whose phones hold no card
     * for their listings' authors (apps/server routes/marketplace.ts, `nearby=1`). Every other read is as without it.
     */
    authorCardsChanged?: boolean;
    /**
     * The same for a delta not kept to a set: the plain sync read on a node with members on demand and no by-area
     * listings, whose phones hold no card for their listings' authors either (apps/server routes/marketplace.ts). Local
     * authors only, as the author-standing half, so both are an index search (idx_members_profile_updated_at, then
     * idx_posts_author_created_local) rather than a pass over every post.
     */
    localAuthorCardsChanged?: boolean;
}

/**
 * The most posts one read with a point measures in a single pass when its caller bounds it (PostFilter.measureAtMost).
 * Measured with test-distance-search-perf's world (2026-10-01, this Mac): with no radius and no filter the one pass costs
 * about 1.3 µs a post, so about 13 ms at most, where every post of a 100k-post node was 130 ms. With a radius or a filter
 * it bounds only the distance calls; the scan and sort before them still grow with the posts (see measureAtMost). No
 * node today has this many listings.
 */
export const ONE_PASS_MAX_MEASURED = 10_000;

/** An ended event stays readable by id to its host and Going for this long; after that, to nobody. */
export const EVENT_READABLE_AFTER_END_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * The host set for an event, and for every host-only action on it: the author, an active keeper of an
 * enterprise author, or an active convenor of the target group. The same set `removePost` trusts. A visitor's row
 * keeps no enterprise, whatever keeper row it holds from before visitors were refused one (isVisitorKey).
 *
 * "Active" is the account as well as the row, for a convenor as for a keeper: a suspended convenor hosts none of their
 * group's events while it lasts (FABLE-sec-roles, 2026-10-01), and is a host again the moment it ends. The author is
 * always a host of their own event, suspended or not, as before. convenorHostPaused says when a host power is resting
 * rather than absent, so a write can say why it was refused.
 */
export function isEventHost(
    db: Db,
    row: { author_pubkey: string; audience_scope?: string | null; target_group_id?: string | null },
    pubkey: string | undefined,
): boolean {
    if (!pubkey) return false;
    if (row.author_pubkey === pubkey) return true;
    const keeper = prepared(db, `
        SELECT 1 FROM treasury_operators o
        JOIN members m ON m.public_key = o.member_pubkey
        WHERE o.member_pubkey = ? AND o.treasury_pubkey = ? AND m.status = 'active' AND m.is_visitor = 0
    `).get(pubkey, row.author_pubkey);
    if (keeper) return true;
    if (row.audience_scope === 'group' && row.target_group_id) {
        return !!prepared(db, `
            SELECT 1 FROM group_members gm
            JOIN members m ON m.public_key = gm.member_pubkey
            WHERE gm.group_id = ? AND gm.member_pubkey = ? AND gm.role = 'convenor' AND gm.status = 'active'
              AND m.status = 'active' AND m.is_visitor = 0
        `).get(row.target_group_id, pubkey);
    }
    return false;
}

/**
 * Who may read an event's private note and its chat (scratch/global-node/DESIGN-global-member-privacy-fable.md §2.4):
 * the host, or someone Going — and, where the host lets people in, Going and let in. The one rule both readers use: the
 * post read (getPosts) and the chat (apps/server engine/event-thread.ts canReadEventThread). Pure, from what the caller
 * has already read; mayReadEventPrivate reads it for one member.
 */
export function eventPrivateOpenTo(
    host: boolean,
    rsvp: { status?: string | null; let_in_at?: string | null } | null | undefined,
    hostLetsIn: boolean,
): boolean {
    if (host) return true;
    if (rsvp?.status !== 'going') return false;
    return !hostLetsIn || !!rsvp.let_in_at;
}

/** eventPrivateOpenTo for one member, reading their RSVP. Visibility (groups, reports, visitors) is the caller's. */
export function mayReadEventPrivate(
    db: Db,
    row: { id: string; author_pubkey: string; audience_scope?: string | null; target_group_id?: string | null; event_host_lets_in?: number | null },
    pubkey: string | undefined,
): boolean {
    if (!pubkey) return false;
    if (isEventHost(db, row, pubkey)) return true;
    let rsvp: { status: string; let_in_at: string | null } | undefined;
    try {
        rsvp = prepared(db, 'SELECT status, let_in_at FROM event_rsvps WHERE post_id = ? AND member_pubkey = ?')
            .get(row.id, pubkey) as { status: string; let_in_at: string | null } | undefined;
    } catch {
        return false; // table absent on an older schema
    }
    return eventPrivateOpenTo(false, rsvp, row.event_host_lets_in === 1);
}

/**
 * The places a reader has exactly on a neighbourhood read (PostFilter.neighbourhood): every listing whose author is the
 * reader or an enterprise they keep (whoever may edit it, so an edit never loads a rounded pin), and every event whose
 * note they may read (mayReadEventPrivate: its host, or Going and let in where the host lets people in). Everyone else's
 * places are read to their neighbourhood. Both the SQL and the rows read it, so the distance and the pin always agree.
 * A visitor's row hosts nothing and is let in to nothing here (rowToPost's `viewerIsVisitor`).
 */
export interface ExactPlaces { authors: string[]; posts: string[] }
export function exactPlacesFor(db: Db, viewer: string | undefined): ExactPlaces {
    if (!viewer) return { authors: [], posts: [] };
    if (isVisitorKey(db, viewer)) return { authors: [viewer], posts: [] };
    const authors = [viewer, ...enterprisesKeptBy(db, viewer)];
    const posts: string[] = [];
    // Hosted as an active convenor of the event's group (isEventHost's third branch).
    for (const r of prepared(db, `
        SELECT p.id FROM group_members gm
        JOIN members m ON m.public_key = gm.member_pubkey
        JOIN posts p ON p.target_group_id = gm.group_id AND p.audience_scope = 'group' AND p.type = 'event'
        WHERE gm.member_pubkey = ? AND gm.role = 'convenor' AND gm.status = 'active' AND m.status = 'active' AND m.is_visitor = 0
    `).all(viewer) as Array<{ id: string }>) posts.push(r.id);
    // Going, and let in where the host lets people in (eventPrivateOpenTo).
    try {
        for (const r of prepared(db, `
            SELECT r.post_id AS id FROM event_rsvps r JOIN posts p ON p.id = r.post_id AND p.type = 'event'
            WHERE r.member_pubkey = ? AND r.status = 'going' AND (p.event_host_lets_in IS NOT 1 OR COALESCE(r.let_in_at, '') != '')
        `).all(viewer) as Array<{ id: string }>) posts.push(r.id);
    } catch {
        // No event_rsvps table: an engine-only database.
    }
    return { authors, posts: [...new Set(posts)] };
}

/** Whether a row's place is exact for the reader whose places these are (exactPlacesFor). */
export function placeIsExact(places: ExactPlaces, row: { id: string; author_pubkey: string }): boolean {
    return places.authors.includes(row.author_pubkey) || places.posts.includes(row.id);
}

/**
 * Who has a post's place exactly (exactPlacesFor, from the post's side): its author, the keepers of an enterprise
 * author, and for an event its convenor hosts and the people Going who may read its note. For a copy sent to many
 * (apps/server state-engine.ts broadcast), every other socket's copy carries the neighbourhood.
 *
 * Each query below is written `<small table> CROSS JOIN members`, the small table first, on purpose: SQLite keeps the
 * written order of a CROSS JOIN. As a plain JOIN, and with no sqlite_stat1 (no node runs ANALYZE), it plans from members
 * (idx_members_member_keys, is_visitor = 0) and probes the small table once per member: every account on the node, for
 * each new or changed listing on a node where anyone can join (openMembership: state-engine.ts, its only caller outside tests), 0.35 s
 * a call at 100,000 accounts (scratch/capacity-1104 finding 5). Same rows either way. The two queries that hold the member's own key (isEventHost, enterprisesKeptBy) plan from that key and stay JOIN.
 */
export function exactPlaceReaders(db: Db, row: { id: string; author_pubkey: string; type?: string | null; audience_scope?: string | null; target_group_id?: string | null; event_host_lets_in?: number | null }): Set<string> {
    const readers = new Set<string>([row.author_pubkey]);
    for (const r of prepared(db, `
        SELECT o.member_pubkey FROM treasury_operators o
        CROSS JOIN members m ON m.public_key = o.member_pubkey
        WHERE o.treasury_pubkey = ? AND m.status = 'active' AND m.is_visitor = 0`).all(row.author_pubkey) as Array<{ member_pubkey: string }>) readers.add(r.member_pubkey);
    if (row.type !== 'event') return readers;
    if (row.audience_scope === 'group' && row.target_group_id) {
        for (const r of prepared(db, `
            SELECT gm.member_pubkey FROM group_members gm
            CROSS JOIN members m ON m.public_key = gm.member_pubkey
            WHERE gm.group_id = ? AND gm.role = 'convenor' AND gm.status = 'active' AND m.status = 'active' AND m.is_visitor = 0`)
            .all(row.target_group_id) as Array<{ member_pubkey: string }>) readers.add(r.member_pubkey);
    }
    try {
        const letsIn = row.event_host_lets_in === 1;
        for (const r of prepared(db, `
            SELECT r.member_pubkey FROM event_rsvps r CROSS JOIN members m ON m.public_key = r.member_pubkey
            WHERE r.post_id = ? AND r.status = 'going' AND m.is_visitor = 0${letsIn ? " AND COALESCE(r.let_in_at, '') != ''" : ''}`)
            .all(row.id) as Array<{ member_pubkey: string }>) readers.add(r.member_pubkey);
    } catch {
        // No event_rsvps table: an engine-only database.
    }
    return readers;
}

/** The exact places of one read, worked out once for its rank and its rows (getPostsRankedBy, postRowsNear). */
const exactPlacesOfRead = new WeakMap<PostFilter, ExactPlaces>();
function exactPlacesOf(db: Db, filter: PostFilter): ExactPlaces {
    let places = exactPlacesOfRead.get(filter);
    if (!places) { places = exactPlacesFor(db, filter.viewerPubkey); exactPlacesOfRead.set(filter, places); }
    return places;
}

/**
 * Someone acting on another member's group post or event ONLY as a convenor of that group, while their account is
 * suspended: the power is theirs and is resting, not missing. True for an active convenor row and a suspended account
 * (isSuspendedAccount) who is not the post's author; false for everyone else, who get the refusal they always got. A
 * write asks it before its own test, to answer in words that say why (groups.ts CONVENOR_POWERS_PAUSED).
 */
export function convenorHostPaused(
    db: Db,
    row: { author_pubkey: string; audience_scope?: string | null; target_group_id?: string | null },
    pubkey: string | undefined,
): boolean {
    if (!pubkey || row.author_pubkey === pubkey) return false;
    if (row.audience_scope !== 'group' || !row.target_group_id) return false;
    return isGroupConvenor(db, row.target_group_id, pubkey) && isSuspendedAccount(db, pubkey);
}

// Server-side photo limits. Clients resize to ≤800px JPEG at 0.7 quality.
export const MAX_POST_PHOTOS = 5;
export const MAX_PHOTO_BASE64_CHARS = 600_000;

export const COVENANT_REQUIRED_ERROR = 'COVENANT_REQUIRED: keep at least one active Offer posted to spend on community credit (a negative balance).';

/**
 * Where a public poll's votes came from: for each poll named, per option id, how many of its votes came from new or 12-word
 * accounts; a poll with none may be left out. Null when the node doesn't say. Installed by the node (apps/server
 * engine/probation.ts installPollVoteOriginsAtBoot), which stamps each vote with its voter's kind when it is cast.
 */
export type PollVoteOriginCounter = (db: Db, pollIds: string[]) => Map<string, Map<string, number>> | null;

let pollVoteOrigins: PollVoteOriginCounter | null = null;

/** Installs (or, with null, removes) what says where a public poll's votes came from (MarketplacePost.pollNewOrWordsVotes). */
export function configurePollVoteOrigins(counter: PollVoteOriginCounter | null): void {
    pollVoteOrigins = counter;
}

/**
 * The fewest votes on each side, from new or 12-word accounts and from the rest, for a closed poll to show each option's
 * split (PollOption.newOrWordsVotes). Below it a poll shows only how many of its votes came from them: split per option,
 * one or two votes on a side would say how those one or two people chose, and an anonymous poll says nobody's choice. A
 * side with no votes says nothing about anyone, so 0 is fine on the other side.
 */
export const POLL_ORIGINS_SPLIT_MIN = 3;

/**
 * Whether a poll may say where its votes came from (MarketplacePost.pollNewOrWordsVotes and each option's split): only an
 * anonymous poll, and only once it has closed for good (Marty's privacy defaults, 2026-09-28, decided for #1458).
 *
 * - Never on an open vote. It names its voters to members, so a count of kinds beside the names says which kind each
 *   named voter is: which members are new, and which have no sign-in and only their 12 words to get back in.
 * - Never while a poll is open, the floor above notwithstanding. A reader who re-reads after each vote sees the count of
 *   kinds move beside the option counts, and so learns each vote's kind with its choice: with few settled voters, whose
 *   vote it was. Closed, nothing moves any more, and the result is what the count is for.
 *
 * Closed is for good: closed by its author (`completed`, which nothing reopens) or past its closing time. A poll its
 * author paused is not closed: it can be put back up and voted on again.
 */
export function pollOriginsMayShow(row: { poll_open_vote?: unknown; status?: unknown; poll_closes_at?: unknown }, nowIso: string): boolean {
    if (row.poll_open_vote === 1 || row.poll_open_vote === true) return false;
    if (row.status === 'completed') return true;
    return typeof row.poll_closes_at === 'string' && row.poll_closes_at !== '' && row.poll_closes_at <= nowIso;
}

/** A poll row's stored answers, or none when the row holds no list that parses. */
function pollOptionsOf(row: { poll_options?: unknown }): PollOption[] {
    if (typeof row.poll_options !== 'string' || !row.poll_options) return [];
    try {
        const parsed = JSON.parse(row.poll_options) as unknown;
        return Array.isArray(parsed) ? parsed as PollOption[] : [];
    } catch {
        return [];
    }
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

export function validatePostPhotos(photos: string[] | undefined): void {
    if (photos === undefined) return;
    if (!Array.isArray(photos)) throw new Error('photos must be an array');
    if (photos.length > MAX_POST_PHOTOS) throw new Error(tr('A post can have at most {n} photos. Take one off to add another.', { n: MAX_POST_PHOTOS }));
    for (const p of photos) {
        if (typeof p !== 'string' || !/^data:image\/(jpeg|jpg|png|webp);base64,/.test(p)) {
            throw new Error(word('Each photo must be a base64 data URL (JPEG, PNG, or WebP)'));
        }
        if (p.length > MAX_PHOTO_BASE64_CHARS) {
            throw new Error(word('Photo too large — resize to 800px JPEG before uploading'));
        }
    }
}

/**
 * The words a listing is also found by, beyond its own title and description, which posts_fts holds already: its category,
 * the synonyms of its words, and each of its tags' words (DESIGN-owner-seeding-tags-fable.md §4.6): the words of its id
 * (`food fruit lemon`), of its English label and of every tag above it, its aliases and the words the old synonym map
 * keyed it by (core's tagSearchWords). So "fruit" or "citrus" finds a listing tagged lemon, in whatever language its
 * author wrote it. A tag this library does not know adds nothing.
 *
 * The text is parted as a search parts it (core's joinCompounds): letters of every script kept, a compound joined (wi-fi
 * → wifi, as the synonyms are keyed), every other punctuation mark a space. The ASCII strip it replaces deleted every
 * other letter outright, so a Russian or Spanish word vanished and the words either side of it, or of a comma, ran
 * together: "Тыква, pumpkin" read as one "pumpkin", "eggs,milk" as "eggsmilk" (neither found), "café" as "caf".
 *
 * A tag its author typed (`freeTags`, DESIGN-tags-free-entry-fable.md §4) adds its own words and each compound joined, so
 * it is found by `q=` exactly as a title word is, and "wifi" finds "wi-fi router". It has no synonyms: only the library
 * crosses languages.
 */
export function generateSearchKeywords(title: string, description: string, category: string, synonymMap?: Record<string, string[]>, tags?: readonly string[], freeTags?: readonly string[]): string {
    const expanded = new Set<string>();
    expanded.add(category);
    for (const id of tags ?? []) {
        const tag = tagById(id);
        if (!tag) continue;
        for (const part of id.split('.')) for (const w of plainWords(part)) expanded.add(w);
        for (const w of tagSearchWords(id)) expanded.add(w);
        for (const key of tag.synonymKeys ?? []) expanded.add(key.toLowerCase());
    }
    for (const typed of freeTags ?? []) {
        for (const w of plainWords(typed)) expanded.add(w);
        for (const w of joinCompounds(typed).split(' ')) if (w) expanded.add(w);
    }

    if (!synonymMap) return [...expanded].join(' ');
    const text = joinCompounds(`${title} ${description}`);

    // The map's own keys only: "constructor" or "toString" in a listing read Object.prototype's function, and iterating it
    // threw: the node's boot backfill (state-engine.ts backfillSearchKeywords) stopped at such a listing.
    const synonymsOf = (key: string): string[] | undefined =>
        Object.prototype.hasOwnProperty.call(synonymMap, key) && Array.isArray(synonymMap[key]) ? synonymMap[key] : undefined;
    const lookup = (word: string): string[] | undefined => {
        if (synonymsOf(word)) return synonymsOf(word);
        if (word.endsWith('ies')) { const stem = word.slice(0, -3) + 'y'; if (synonymsOf(stem)) return synonymsOf(stem); }
        if (word.endsWith('es')) { const stem = word.slice(0, -2); if (synonymsOf(stem)) return synonymsOf(stem); }
        if (word.endsWith('s')) { const stem = word.slice(0, -1); if (synonymsOf(stem)) return synonymsOf(stem); }
        if (word.endsWith('ing')) { const stem = word.slice(0, -3); if (synonymsOf(stem)) return synonymsOf(stem); }
        if (word.endsWith('ed')) { const stem = word.slice(0, -2); if (synonymsOf(stem)) return synonymsOf(stem); }
        return undefined;
    };

    // ⚡ Bolt: Single-pass n-gram scanning over pre-split words array to avoid re-parsing and string allocations
    const allWords = text.split(/\s+/).filter(Boolean);
    const len = allWords.length;
    for (let i = 0; i < len; i++) {
        const word = allWords[i];
        if (word.length > 2) {
            const syns = lookup(word);
            if (syns) {
                for (const syn of syns) expanded.add(syn);
            }
        }
        if (i < len - 1) {
            const two = `${word} ${allWords[i+1]}`;
            for (const syn of synonymsOf(two) ?? []) expanded.add(syn);
            if (i < len - 2) {
                const three = `${two} ${allWords[i+2]}`;
                for (const syn of synonymsOf(three) ?? []) expanded.add(syn);
            }
        }
    }
    return [...expanded].join(' ');
}

/**
 * A stored list of sources (posts.knowledge_sources, JSON), read tolerantly: anything odd is no source. A credit row the node
 * wrote for a picture from Wikimedia Commons keeps its mark, `photo` (core KnowledgeSource): an app that doesn't know it draws the
 * row as a source, its label already the credit.
 */
function knowledgeSourcesOf(raw: unknown): KnowledgeSource[] {
    if (typeof raw !== 'string' || raw === '') return [];
    try {
        const list = JSON.parse(raw);
        return Array.isArray(list)
            ? list.filter((x) => x && typeof x.url === 'string').map((x) => ({
                url: x.url as string,
                label: typeof x.label === 'string' ? x.label : '',
                ...(Number.isInteger(x.photo) && x.photo >= 1 ? { photo: x.photo as number } : {}),
            }))
            : [];
    } catch {
        return [];
    }
}

/**
 * A knowledge post's own fields as the reader gets them (DESIGN-local-knowledge-fable.md §4.1). `gathered`: its row was made
 * from an owner's or admin's assistant's draft (`created_via` 'assistant-draft:<grant id>'), which a reader sees as words
 * only, never the grant. `checkedAt` falls back to when it was made.
 */
export function knowledgeFieldsOf(row: any): KnowledgeFields {
    return {
        sources: knowledgeSourcesOf(row.knowledge_sources),
        place: row.knowledge_place || null,
        lang: row.knowledge_lang || null,
        checkedAt: row.knowledge_checked_at || row.created_at,
        outdatedAt: row.knowledge_outdated_at || null,
        outdatedNote: row.knowledge_outdated_at ? (row.knowledge_outdated_note || null) : null,
        helped: Number(row.knowledge_helped) || 0,
        gathered: typeof row.created_via === 'string' && row.created_via.startsWith('assistant-draft:'),
    };
}

/**
 * A post row as the reader gets it. `forGuest`: a visitor's read (PostFilter.guest), whose copy guestPost makes with a
 * neutral value for the author's standing and face, so neither is worked out here: they stand as guestPost leaves them.
 * `tierByAuthor`: the badges already worked out in this read, by author, so an author's is worked out once a read.
 * `withoutTier`: the caller never shows the badge (PostFilter.withoutTier), so it is not worked out and stands at 0.
 */
export function rowToPost(db: Db, row: any, photosByPost: Map<string, any[]>, forGuest = false, tierByAuthor?: Map<string, number>, withoutTier = false): MarketplacePost {
    const postPhotos = photosByPost.get(row.id) || [];
    const freeTags = freeTagsOf(row.free_tags);
    const photoFocus = photoFocusFromStored(row.photo_focus);
    // The author's tier credit, from the same profile their own tier comes from. The earned lane alone
    // left out grants and vouches, so an admin-badged Elder showed as a Newcomer on their cards; the floor
    // dropped a frozen member to Newcomer on their cards alone, which gave the freeze away (r4178376532).
    // Every member reads the card, so it carries the tier's threshold, never the figure itself (r4178445225). The figure
    // leaves out the known grant (the admins' confirmation stays private; Marty, 21 Oct). The apps only ever turn it into
    // the badge (tierForCredit), which the threshold gives exactly.
    let trustPoints = 0;
    // `withoutTier` (PostFilter.withoutTier): a read whose caller never shows the badge leaves it 0, as a visitor's read does.
    if (!forGuest && !withoutTier) {
        const known = tierByAuthor?.get(row.author_pubkey);
        if (known !== undefined) {
            trustPoints = known;
        } else {
            try {
                // The tier the profile shows: what they did, or a badge an owner or admin gave them where that is higher.
                trustPoints = TIER_LEVELS[Math.max(0, tierIndexForName(getMemberTrustProfile(db, row.author_pubkey).tier.name))].minCredit;
            } catch (e) {
                trustPoints = 0;
            }
            tierByAuthor?.set(row.author_pubkey, trustPoints);
        }
    }

    return {
        id: row.id,
        type: row.type,
        category: row.category,
        title: row.title,
        description: row.description,
        price_c: row.price_c,
        priceType: row.price_type || 'fixed',
        authorPublicKey: row.author_pubkey,
        authorCallsign: row.author_callsign,
        createdAt: row.created_at,
        updatedAt: row.updated_at || row.created_at,
        active: Boolean(row.active),
        status: row.status,
        repeatable: Boolean(row.repeatable),
        cashAlsoNeeded: Boolean(row.cash_also_needed),
        ...lendFieldsOf(db, row),
        ...itemFieldsOf(row),
        ...(typeof row.shop_id === 'string' && row.shop_id ? { shopId: row.shop_id } : {}),
        ...(typeof row.featured_at === 'string' && row.featured_at ? { featuredAt: row.featured_at } : {}),
        ...(typeof row.pinned_until === 'string' && row.pinned_until ? { pinnedUntil: row.pinned_until } : {}),
        ...(typeof row.pinned_at === 'string' && row.pinned_at ? { pinnedAt: row.pinned_at } : {}),
        ...(typeof row.tags === 'string' && row.tags ? { tags: postTagsOf(row.tags) } : {}),
        ...(freeTags.length > 0 ? { freeTags } : {}),
        acceptedBy: row.accepted_by,
        acceptedByCallsign: row.accepted_callsign,
        acceptedAt: row.accepted_at,
        pendingTransactionId: row.pending_transaction_id,
        completedAt: row.completed_at,
        lat: row.lat,
        lng: row.lng,
        photos: postPhotos.sort((a: any, b: any) => a.order_num - b.order_num).map((p: any) => postPhotoUrl(row.id, p.order_num, p.updated_at, row.audience_scope)),
        ...(photoFocus ? { photoFocus } : {}),
        originNode: row.origin_node,
        ...(row.shown_from_host != null ? { shownFromHost: row.shown_from_host, ...(row.shown_from_post_id ? { shownFromPostId: row.shown_from_post_id } : {}), ...(row.shown_price ? { shownPrice: row.shown_price } : {}), ...(row.shown_takes_questions === 1 ? { takesQuestions: true } : {}) } : {}),
        // #143 step 4. `reach` falls back to 'local' rather than undefined so a client never has to decide
        // what an absent value means — on a database upgraded before the column existed, it means "stays
        // home", and that is the answer the poster is entitled to.
        reach: (row.reach ?? 'local') as PostReach,
        reachPeers: parseReachPeers(row.reach_peers),
        authorEnergyCycled: trustPoints,
        authorFoundingNeeded: (row.author_trade_count ?? 0) === 0 && (row.author_earned_credit ?? 0) === 0,
        authorAvatarUrl: forGuest ? null : avatarUrlOf(row.author_pubkey, row.author_avatar),
        ...(!forGuest && row.enterprise_shop_id && row.enterprise_shop_photo_ref ? (() => {
            const u = shopPhotoUrlOf(row.enterprise_shop_id, row.enterprise_shop_photo_ref);
            return u ? { authorBannerUrl: u } : {};
        })() : {}),
        createdBy: row.created_by || undefined,
        pollOptions: row.poll_options ? (() => { try { return JSON.parse(row.poll_options); } catch { return undefined; } })() : undefined,
        pollClosesAt: row.poll_closes_at || undefined,
        ...(row.type === 'poll' ? { pollOpenVote: row.poll_open_vote === 1 } : {}),
        ...(row.type === 'knowledge' ? { knowledge: knowledgeFieldsOf(row) } : {}),
        audienceScope: (row.audience_scope ?? 'public') as AudienceScope,
        targetGroupId: row.target_group_id || undefined,
        targetGroupName: row.target_group_name || undefined,
        targetPubkey: row.target_pubkey || undefined,
        assignedTo: row.assigned_to || undefined,
        ...(row.type === 'event' ? {
            eventStartAt: row.event_start_at || undefined,
            eventEndAt: row.event_end_at || undefined,
            eventPlaceName: row.event_place_name || undefined,
            eventState: (row.event_state || 'scheduled') as EventState,
            eventStartLocal: row.event_start_local || undefined,
            eventEndLocal: row.event_end_local || undefined,
            eventTz: row.event_tz || undefined,
            eventOnline: row.event_online === 1,
            // Only where it is on, so an event whose host doesn't let people in reads byte for byte as before.
            ...(row.event_host_lets_in === 1 ? { eventHostLetsIn: true } : {}),
            ...seriesFieldsOf(row),
        } : {}),
        ...(row.hidden_by_reports_at ? { hiddenByReportsAt: row.hidden_by_reports_at } : {}),
    };
}

/**
 * A lendable Offer's fields from its row; nothing for any other post. While it is out, when it is due back: from the
 * quantity its deal holds (one lookup by the deal's key, only for a lendable Offer that is out) and the day it was handed
 * over.
 */
export function lendFieldsOf(db: Db, row: any): Pick<MarketplacePost, 'lendable' | 'lendMaxDays' | 'lendTerms' | 'replacementValue' | 'lendBackAround'> {
    if (row.lendable !== 1) return {};
    const deal = row.status === 'pending' && row.pending_transaction_id
        ? prepared(db, 'SELECT hours FROM marketplace_transactions WHERE id = ?').get(row.pending_transaction_id) as { hours: number | null } | undefined
        : undefined;
    const backAround = deal ? lendBackAroundOf(row.accepted_at, row.price_type, deal.hours) : null;
    return {
        lendable: true,
        ...(typeof row.lend_max_days === 'number' ? { lendMaxDays: row.lend_max_days } : {}),
        ...(typeof row.lend_terms === 'string' && row.lend_terms ? { lendTerms: row.lend_terms } : {}),
        ...(typeof row.replacement_value === 'string' && row.replacement_value ? { replacementValue: row.replacement_value } : {}),
        ...(backAround ? { lendBackAround: backAround } : {}),
    };
}

/**
 * An Offer priced for each one: its count and its price for all, from its row (posts.units_left, lot_price_c, lot_units);
 * nothing for any other post. The standby's copy (sync.ts postOfRow) and a member's read alike.
 */
export function itemFieldsOf(row: any): Pick<MarketplacePost, 'unitsLeft' | 'lot'> {
    if (row.price_type !== 'each' || !Number.isInteger(row.units_left)) return {};
    return {
        unitsLeft: row.units_left,
        ...(Number.isInteger(row.lot_units) && Number.isInteger(row.lot_price_c) ? { lot: { units: row.lot_units, price_c: row.lot_price_c } } : {}),
    };
}

/** A repeating event's rule, last date and cancelled dates from its row; nothing for a one-off. */
export function seriesFieldsOf(row: any): Pick<MarketplacePost, 'eventRepeat' | 'eventRepeatUntil' | 'eventRepeatSkips'> {
    const rule = readRepeatRule(row.event_repeat);
    if (!rule) return {};
    const skips = readRepeatSkips(row.event_repeat_skips);
    return {
        eventRepeat: rule,
        ...(row.event_repeat_until ? { eventRepeatUntil: row.event_repeat_until as string } : {}),
        ...(skips.length > 0 ? { eventRepeatSkips: skips } : {}),
    };
}

/**
 * Whether an RSVP is for the date its event has now (DESIGN-event-times §7.10, §8): stamped with that date, or from before
 * the stamp. One for an earlier date of a repeating event counts for nothing, until the 30-day prune takes it.
 */
export function rsvpIsCurrent(rsvpOccurrenceAt: string | null | undefined, eventStartAt: string | null | undefined): boolean {
    return rsvpOccurrenceAt == null || rsvpOccurrenceAt === eventStartAt;
}

/**
 * A post hidden by reports, as a sync read gives it to anyone but its author and the moderators: a removal, with
 * nothing of what it said. Apps treat it exactly as a post its author took down, so a phone that already holds the
 * post drops it; when a moderator restores it, the next sync brings the real one back.
 */
function hiddenAsRemoved(post: MarketplacePost): MarketplacePost {
    return {
        id: post.id,
        type: post.type,
        category: post.category,
        title: '',
        description: '',
        price_c: 0,
        priceType: post.priceType,
        // A copy names nobody, hidden or not: this shape has no shownFromHost, so readOfCopy can't mask it afterwards.
        authorPublicKey: post.shownFromHost === undefined ? post.authorPublicKey : HIDDEN_AUTHOR,
        authorCallsign: post.shownFromHost === undefined ? post.authorCallsign : '',
        createdAt: post.createdAt,
        updatedAt: post.updatedAt,
        active: false,
        status: 'cancelled',
        photos: [],
        reach: post.reach,
        audienceScope: post.audienceScope,
        targetGroupId: post.targetGroupId,
        targetPubkey: post.targetPubkey,
        assignedTo: post.assignedTo,
        ...(post.type === 'event' ? { eventState: 'cancelled' as EventState } : {}),
    };
}

/**
 * The board leaves out every listing of an author on holiday, of an enterprise that is paused, winding up or wound up,
 * and of a member whose account is paused (the list read in getPostsRankedBy, with `m` the author's row). A sync read
 * keeps those rows, so that a phone holding one can take it off: each goes as paused (see the output loop), which every
 * app leaves off its Market and map. A change of any of them moves the author's members.board_standing_changed_at
 * (apps/server schema.sql), which the delta reads.
 */
export const ON_HOLIDAY_SQL = "SELECT public_key FROM member_preferences WHERE pref_key = 'holiday_mode' AND pref_value = 'true'";
/**
 * The holiday half of the board's rule on a listing `p`: its author is not on holiday. Holiday is a member's trade pause
 * (apps/server setHolidayMode: their listings leave the Market while they are away), so it never takes a page of Local
 * knowledge out: a page is no trade, and Learn, Emergencies first, keeps it while its writer is away (the review of
 * #3063). The account half (ENTERPRISE_ON_BOARD_SQL) holds for a page as for any post. The Market never reads a page
 * (PostFilter.withKnowledge), so its reads are as they were.
 */
const NOT_ON_HOLIDAY_SQL = `(p.type = 'knowledge' OR p.author_pubkey NOT IN (${ON_HOLIDAY_SQL}))`;
/**
 * The half of the board's rule read off the author's own row, named for the enterprise it was first written for: an
 * enterprise's pause and wind-up, and an account that is 'disabled' (an admin's or a report's pause, a suspension the
 * community voted, a removal's grace window: removal by vote S1, scratch/fable-design/DESIGN-removal-by-vote-fable.md
 * §3.1, G2). A paused member can't answer a request on a listing, so it isn't offered; nothing is written to the
 * listings, so they are back as they were the moment the account is active again, and a listing the member paused
 * themselves stays paused. idx_members_off_board (schema.sql) holds the same expression.
 */
export const ENTERPRISE_ON_BOARD_SQL = "(m.paused IS NULL OR m.paused = 0) AND (m.status IS NULL OR m.status NOT IN ('winding_up', 'completed', 'disabled'))";
/**
 * ENTERPRISE_ON_BOARD_SQL as a test of the listing's author key alone, for a pass that reads many listings and no author
 * (getNearbySet). The authors it leaves off the board are the few rows of idx_members_off_board (schema.sql, the same
 * expression), read once a query, where the join looked up every listing's author: at 100k posts and 20,000 members
 * that was 14 of the busy town's 18 ms (2026-10-10). The same test: posts.author_pubkey is NOT NULL, members.public_key
 * is the key, and the expression is never NULL for a row, so an author with no row here stays on the board as before.
 */
const ENTERPRISE_ON_BOARD_BY_KEY_SQL = `p.author_pubkey NOT IN (SELECT public_key FROM members WHERE NOT (${ENTERPRISE_ON_BOARD_SQL.replace(/\bm\./g, '')}))`;

/**
 * A member's copy (apps/server engine/event-copy.ts) shows no author, so no read of it goes by who wrote it: a
 * list that changed with its author's row would say whose it is. A reader's own block list did: blocking half the suspects
 * each round found a copy's author among 8 in 3 rounds (review of #2711). So every rule a listing takes from its author
 * stops at a copy: a block, a holiday, a paused account, a new name or face. The board's rule costs a copy nothing: it
 * is there because the author can't answer a request, and nobody answers on a copy. A report, a moderator's removal and
 * the author's own hand still reach it, as a post. Used by each read below that follows the author.
 *
 * A copy whose member takes questions names them to members, so nothing above is left to hide and it goes by its author's
 * rules as any listing does: a block holds, and a card's change reaches it. `?author=` still leaves it out for anyone
 * but its author: a visitor reads no name on it, and a list of one member's posts would be one.
 */
export const UNNAMED_COPY_SQL = '(p.shown_from_host IS NOT NULL AND COALESCE(p.shown_takes_questions, 0) = 0)';
/** {@link UNNAMED_COPY_SQL} on a row read. */
const isUnnamedCopy = (r: { shown_from_host?: string | null; shown_takes_questions?: number | null }): boolean => r.shown_from_host != null && r.shown_takes_questions !== 1;

/**
 * A pinned post on the board, with `p` the post and `m` its author (two parameters: the time, for an event and a poll):
 * @beanpool/core pinLive's rule on the row, plus the author's standing, which a phone reads as the status a sync gives such a
 * listing. Stricter than the listing's own rule: a post taken up, or a closed poll, stays on the board and holds no pin.
 */
export const PIN_ON_BOARD_SQL = `p.active = 1 AND p.status = 'active' AND p.type != 'knowledge'
    AND (p.audience_scope IS NULL OR p.audience_scope = 'public')
    AND p.hidden_by_reports_at IS NULL AND p.removed_by_moderator_at IS NULL AND p.origin_node IS NULL
    AND NOT (p.type = 'event' AND (COALESCE(p.event_state, '') = 'cancelled' OR COALESCE(p.event_end_at, p.event_start_at, '~') <= ?))
    AND NOT (p.type = 'poll' AND COALESCE(p.poll_closes_at, '~') <= ?)
    AND (${UNNAMED_COPY_SQL} OR (p.author_pubkey NOT IN (${ON_HOLIDAY_SQL}) AND ${ENTERPRISE_ON_BOARD_SQL}))`;
/** The reader's block list as a condition on a listing, its one parameter the list as JSON: a copy stays (UNNAMED_COPY_SQL). */
const NOT_BLOCKED_SQL = ` AND (${UNNAMED_COPY_SQL} OR p.author_pubkey NOT IN (SELECT value FROM json_each(?)))`;
/** A row's author as a read may follow them: NULL for a copy (UNNAMED_COPY_SQL). */
const NAMED_AUTHOR_SQL = `CASE WHEN ${UNNAMED_COPY_SQL} THEN NULL ELSE p.author_pubkey END`;

/** Of these authors, those on holiday (ON_HOLIDAY_SQL) and those whose own row takes them off (ENTERPRISE_ON_BOARD_SQL). */
function authorsOffBoardBy(db: Db, authors: string[]): { holiday: Set<string>; account: Set<string> } {
    const holiday = new Set<string>();
    const account = new Set<string>();
    for (const r of selectInChunks<{ public_key: string }>(db, authors, ph => `${ON_HOLIDAY_SQL} AND public_key IN (${ph})`)) holiday.add(r.public_key);
    for (const r of selectInChunks<{ public_key: string }>(db, authors, ph =>
        `SELECT m.public_key FROM members m WHERE m.public_key IN (${ph}) AND NOT (${ENTERPRISE_ON_BOARD_SQL})`)) account.add(r.public_key);
    return { holiday, account };
}

/** Of these authors, the ones whose listings the board leaves out (ON_HOLIDAY_SQL, ENTERPRISE_ON_BOARD_SQL). */
function authorsOffBoard(db: Db, authors: string[]): Set<string> {
    const { holiday, account } = authorsOffBoardBy(db, authors);
    return new Set([...holiday, ...account]);
}

/** The posts this member has an open deal on, as buyer or seller: asked for, or accepted and not yet completed. */
function postsInOpenDealWith(db: Db, member: string): Set<string> {
    const rows = db.prepare(`
        SELECT post_id FROM marketplace_transactions WHERE buyer_pubkey = ? AND status IN ('requested', 'pending')
        UNION
        SELECT post_id FROM marketplace_transactions WHERE seller_pubkey = ? AND status IN ('requested', 'pending')`)
        .all(member, member) as Array<{ post_id: string | null }>;
    return new Set(rows.flatMap(r => r.post_id ? [r.post_id] : []));
}

/** Whether the list read's own status conditions keep this post: live, and open or taken, or a closed poll. */
function onBoardByStatus(post: MarketplacePost): boolean {
    return post.active && (post.status === 'active' || post.status === 'pending' || (post.type === 'poll' && post.status === 'completed'));
}

/**
 * The enterprises this member keeps, by the keeper rule isEventHost uses: a treasury_operators row, the member active
 * and not a visitor. A keeper's phone counts the enterprise's listings as its own (apps/native post/[id].tsx
 * isOperatorOfAuthor, from the node's keeperOf), so it gets them as they are, as the author would.
 */
function enterprisesKeptBy(db: Db, member: string): Set<string> {
    const rows = db.prepare(`
        SELECT o.treasury_pubkey FROM treasury_operators o
        JOIN members m ON m.public_key = o.member_pubkey
        WHERE o.member_pubkey = ? AND m.status = 'active' AND m.is_visitor = 0`).all(member) as Array<{ treasury_pubkey: string }>;
    return new Set(rows.map(r => r.treasury_pubkey));
}

/**
 * Whether `viewer` may read `author`'s listings as their author does (a list read with `authorPubkey`: the paused ones
 * too, and an enterprise's while it is paused for the season or winding up): the author, or a keeper of the enterprise
 * that is it (enterprisesKeptBy). A keeper's Manage console features and un-features its paused Offers (apps/native
 * app/treasury-manage.tsx), and a paused one keeps its place on the shelf (engine/shops.ts SHELF_SQL), so the console
 * has to read them; it asks for that view (PostFilter.asKeeper), and every other keeper's read is a member's. `kept` is
 * the reader's enterprises when the caller holds them already.
 */
export function readsAsAuthor(db: Db, viewer: string | undefined, author: string | undefined, kept?: () => Set<string>): boolean {
    if (!viewer || !author) return false;
    return viewer === author || (kept ? kept() : enterprisesKeptBy(db, viewer)).has(author);
}

/**
 * A keeper was bound to this enterprise or unbound from it. Every writer of treasury_operators that binds or unbinds
 * calls this after its write, in the same transaction (never a standby's import, which holds its main server's stamps
 * as they are, nor a boot migration). Nothing on the listings or the enterprise's standing moves, but while the
 * enterprise is off the board a keeper's phone holds its listings as they are and everyone else's as paused
 * (enterprisesKeptBy), so the keeper who came or went needs them again: stamping the enterprise's
 * board_standing_changed_at puts them in every phone's next delta, each with its own reader's mask. On the board they
 * go to everyone as they are, keeper or not, so nothing is stamped and no delta tells anyone the keepers changed.
 * updated_at moves with it, as setHolidayMode's does, so delta sync takes the stamp to a standby.
 */
export function keepersChanged(db: Db, enterprise: string): void {
    if (!authorsOffBoard(db, [enterprise]).has(enterprise)) return;
    db.prepare(`UPDATE members SET board_standing_changed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE public_key = ?`).run(enterprise);
}

/**
 * The off-board events each member read by id outside a sync, with how long that read counts (noteEventReadOutsideSync).
 * The phone's event page reads the event that way (apps/native utils/db.ts fetchEventDetail), however the member got
 * there (a shared link, a reminder, "Your events", the event's chat), and writes its real status into the cached row
 * (persistEventView). The read writes nothing on the node, so no delta would carry the event again: for that member's
 * own deltas, the read counts as a change of the event (offBoardPostsToResend).
 * In memory, per database, so a restart forgets them: the event then stays on that phone's Market until it or its host
 * next changes. At most EVENT_READS_PER_MEMBER events for each of EVENT_READ_MEMBERS members, and only for a key with a
 * member row; the least recently read goes first.
 */
const eventReadsOutsideSync = new WeakMap<Db, Map<string, Map<string, number>>>();
const EVENT_READS_PER_MEMBER = 20;
const EVENT_READ_MEMBERS = 2000;
/**
 * How far past the read a delta's cursor goes before the read stops counting. The phone's cursor is its last completed
 * sync less five minutes, so a read counts until the phone has completed a sync 15 minutes after it. Every delta it
 * read in between carried the event, and the last of those was written after the event page's own write, unless that
 * sync took longer than 15 minutes.
 */
const EVENT_READ_MARGIN_MS = 10 * 60_000;

function noteEventReadOutsideSync(db: Db, member: string, postId: string, nowMs: number): void {
    let byMember = eventReadsOutsideSync.get(db);
    if (!byMember) eventReadsOutsideSync.set(db, byMember = new Map());
    const reads = byMember.get(member) ?? new Map<string, number>();
    // Delete and set again: a Map keeps insertion order, so the first key is the least recently read.
    byMember.delete(member);
    byMember.set(member, reads);
    reads.delete(postId);
    reads.set(postId, nowMs + EVENT_READ_MARGIN_MS);
    if (reads.size > EVENT_READS_PER_MEMBER) reads.delete(reads.keys().next().value!);
    if (byMember.size > EVENT_READ_MEMBERS) byMember.delete(byMember.keys().next().value!);
}

/** The events this member read outside a sync that still count at this cursor; the ones it has passed are forgotten. */
function eventReadsCountingAt(db: Db, member: string, cursor: string): string[] {
    const byMember = eventReadsOutsideSync.get(db);
    const reads = byMember?.get(member);
    if (!byMember || !reads) return [];
    const cursorMs = Date.parse(cursor);
    for (const [id, untilMs] of reads) if (cursorMs > untilMs) reads.delete(id);
    if (reads.size === 0) byMember.delete(member);
    return [...reads.keys()];
}

/** The deals the phone's heal reads: the member's last 50, newest first, as GET /api/marketplace/transactions gives them. */
const HEALED_DEALS = 50;

/**
 * The listings a delta read sends this member again whatever changed since the cursor (`resentAt` on each, so the page
 * differs from the last one: see the output loop). Each is an off-board author's listing that the phone may hold as it
 * is, from a write of its own outside a sync, with no row on the node moving to carry it again. Each goes as paused, so
 * the phone takes it off its Market again.
 * - An upcoming event of an off-board host that the member read by id outside a sync, until the cursor passes the read
 *   (eventReadsCountingAt).
 * - An open listing of an off-board author on which one of the member's last 50 deals is cancelled, or completed on a
 *   repeatable listing (a lendable Offer is one too: apps/server schema.sql). Each time the phone applies a changed list of those deals it writes those listings back as
 *   active (apps/native utils/db.ts applyDelta, after the posts: the deal heal). A new deal, a rating or a cold start
 *   changes or re-applies that list with no listing row moving, so these go in every delta.
 * - An open listing of an off-board author on which one of those deals is rejected. While the request was open the
 *   phone held the listing as it is (an open deal's exemption, postsInOpenDealWith); declining it moves no listing row
 *   (engine escrow.ts rejectPostRequest), and the author may decline while off the board. (Approving another request,
 *   which rejects the rest, moves the listing's row, and only an author on the board may approve.)
 * Every other way the phone writes a listing's status outside a sync moves posts.updated_at on the node, so the delta
 * carries it anyway: a vote, an RSVP, an event edit, a deal accepted, completed or cancelled. Nothing of the member's
 * own, of an enterprise they keep, nor a listing they have an open deal on or have taken: those go as they are.
 * A member with nothing here gets the same page from one delta to the next, so a phone's fingerprint gate
 * (apps/native services/pillar-sync.ts parseIfChanged) still skips it.
 */
function offBoardPostsToResend(db: Db, viewer: string, kept: Set<string>, cursor: string, nowIso: string): string[] {
    const reads = new Set(eventReadsCountingAt(db, viewer, cursor));
    // The heal's list, ties at the 50th included: the route's order among deals made in the same millisecond is the
    // planner's. MATERIALIZED, so the member's deals are found by their buyer and seller indexes once: folded into the
    // outer query, the planner picks idx_marketplace_transactions_status_completed and reads every ended deal on the node.
    const deals = db.prepare(`
        WITH mine AS MATERIALIZED (SELECT post_id, status, created_at FROM marketplace_transactions WHERE buyer_pubkey = @viewer OR seller_pubkey = @viewer),
             edge AS (SELECT created_at FROM mine ORDER BY created_at DESC LIMIT 1 OFFSET ${HEALED_DEALS - 1})
        SELECT post_id, status FROM mine
        WHERE post_id IS NOT NULL AND status IN ('cancelled', 'completed', 'rejected')
          AND (NOT EXISTS (SELECT 1 FROM edge) OR created_at >= (SELECT created_at FROM edge))`)
        .all({ viewer }) as Array<{ post_id: string; status: string }>;
    const cancelled = new Set(deals.filter(d => d.status === 'cancelled').map(d => d.post_id));
    const completed = new Set(deals.filter(d => d.status === 'completed').map(d => d.post_id));
    const rejected = new Set(deals.filter(d => d.status === 'rejected').map(d => d.post_id));
    const candidates = [...new Set([...reads, ...cancelled, ...completed, ...rejected])];
    if (candidates.length === 0) return [];
    const rows = selectInChunks<{ id: string; type: string; author_pubkey: string; repeatable: number; status: string; active: number; accepted_by: string | null; event_end_at: string | null }>(
        db, candidates, ph => `SELECT p.id, p.type, p.author_pubkey, p.repeatable, p.status, p.active, p.accepted_by, p.event_end_at FROM posts p WHERE p.id IN (${ph})`);
    const off = authorsOffBoard(db, [...new Set(rows.map(r => r.author_pubkey))]);
    const open = postsInOpenDealWith(db, viewer);
    return rows.filter(r => {
        if (!off.has(r.author_pubkey) || r.author_pubkey === viewer || kept.has(r.author_pubkey)) return false;
        if (r.accepted_by === viewer || open.has(r.id) || r.active !== 1) return false;
        if (!(r.status === 'active' || r.status === 'pending' || (r.type === 'poll' && r.status === 'completed'))) return false;
        const readEvent = reads.has(r.id) && r.type === 'event' && (!r.event_end_at || r.event_end_at > nowIso);
        return readEvent || cancelled.has(r.id) || rejected.has(r.id) || (completed.has(r.id) && r.repeatable === 1);
    }).map(r => r.id);
}

/**
 * The listings a delta read from `cursor` sends this member again whatever changed (offBoardPostsToResend). A by-area
 * read's tag describes the node's rows, not what the phone wrote over them, so the route answers no 304 while one of
 * these is in the member's set: the 200 carries it (review of #1805, finding 2).
 */
export function postsResentTo(db: Db, viewer: string, cursor: string): string[] {
    return offBoardPostsToResend(db, viewer, enterprisesKeptBy(db, viewer), cursor, new Date().toISOString());
}

/**
 * An Offer of this member's, as the offer covenant counts a LIVE one: never their copy of a listing from home (apps/server
 * engine/event-copy.ts). A copy is an `offer` row nobody can take (engine/escrow.ts assertNoDealOnCopy), so it puts
 * nothing on offer here: copies alone took a usable floor 0 → −1500 (review of #2718). The column holds for every state
 * of a copy: NULL on every other row, and a host or '' on a copy for good, so one whose host has gone from the directory,
 * or that kept nothing of where it came from (engine/post-scrub.ts), is still one. The live count stays on this, as it
 * was (Marty, 5 Dec 2026, D7: credit earned by trading follows live Offers exactly as before).
 */
const OWN_OFFER_WHERE = "author_pubkey = ? AND type = 'offer' AND shown_from_host IS NULL";

/**
 * An Offer that counts as SHARED, the one base definition (DESIGN-credit-unlock-offer-fable.md §1.4, §1.5): an Offer made
 * here (never a listing pulled from a linked community, `origin_node`), never a copy of one from another community
 * (`shown_from_host`), and seen by more than one named person (never `audience_scope = 'direct'`). The schema says
 * `NOT NULL DEFAULT 'public'`; older rows are guarded the way the rest of the node guards them.
 */
export const SHARED_OFFER_BASE = "type = 'offer' AND origin_node IS NULL AND shown_from_host IS NULL AND COALESCE(audience_scope, 'public') != 'direct'";

/**
 * Not taken away by a person: a person's "Remove now", or an owner's assistant's takedown gone final, sets the removal
 * stamp AND takes the row off the board. A takedown still inside its 7 days is `active = 1` with both stamps
 * (apps/server engine/agent-takedowns.ts), so it still counts (D6); a put-back clears the stamp. Never shorten this to
 * `removed_by_moderator_at IS NULL`. A post its author took down first keeps counting after a moderator's removal: the
 * stamp is only written on a post that was still up (accepted, §4 risk 2).
 */
const NOT_REMOVED_BY_A_PERSON = 'NOT (removed_by_moderator_at IS NOT NULL AND active = 0)';

/**
 * Whether this member has SHARED an Offer, ever, and when the earliest that counts was posted (Marty, 4 and 5 Dec 2026:
 * gifted credit opens with a first Offer, for good). Their own Offer in any state (up, paused, out on loan, sold, taken
 * down by them, hidden by reports, on hold) or an enterprise's Offer this keeper posted (`created_by`, D2), never one a
 * person removed. Two lookups on their own indexes (idx_posts_author_created_local; idx_posts_created_by), not one OR.
 * The keeper's half opens their gift only: it is never added to their live count (D7). No system-admin exemption here:
 * that is the node's wrapper (apps/server state-engine.ts sharedOffer).
 */
export function sharedOffer(db: Db, publicKey: string): { shared: boolean; firstAt: string | null } {
    const own = db.prepare(`SELECT MIN(created_at) AS at FROM posts WHERE author_pubkey = ? AND ${SHARED_OFFER_BASE} AND ${NOT_REMOVED_BY_A_PERSON}`)
        .get(publicKey) as { at: string | null } | undefined;
    const kept = db.prepare(`SELECT MIN(created_at) AS at FROM posts WHERE created_by = ? AND ${SHARED_OFFER_BASE} AND ${NOT_REMOVED_BY_A_PERSON}`)
        .get(publicKey) as { at: string | null } | undefined;
    const times = [own?.at, kept?.at].filter((t): t is string => typeof t === 'string' && t.length > 0).sort();
    return { shared: times.length > 0, firstAt: times[0] ?? null };
}

/**
 * Whether a person ever took away an Offer of this member's that would count (the base above; their own, or an
 * enterprise's this keeper posted): a person's "Remove now", or a takedown gone final. What the node tells reads it
 * (apps/server engine/credit-unlock-tell.ts): a gift waiting AGAIN after such a removal, and the giver's notice, which goes
 * only when no Offer of theirs was ever removed, so it goes once per member with nothing stored (DESIGN §2.8). The same
 * two indexed lookups as sharedOffer.
 */
export function offerRemovedByAPerson(db: Db, publicKey: string): boolean {
    const removed = `${SHARED_OFFER_BASE} AND removed_by_moderator_at IS NOT NULL AND active = 0`;
    return !!db.prepare(`SELECT 1 FROM posts WHERE author_pubkey = ? AND ${removed} LIMIT 1`).get(publicKey)
        || !!db.prepare(`SELECT 1 FROM posts WHERE created_by = ? AND ${removed} LIMIT 1`).get(publicKey);
}

/**
 * A live Offer for the offer covenant: one on the board, or a lendable Offer out on loan, which is still the lender's
 * listed Offer and comes back to the board when the loan ends (apps/server engine/escrow.ts). A loan, which any member
 * can start with a one-step accept, never takes away the lender's credit line.
 */
export const LIVE_OFFER_WHERE = `${OWN_OFFER_WHERE} AND active = 1 AND (status = 'active' OR (status = 'pending' AND lendable = 1))`;

export function hasLiveOffer(db: Db, publicKey: string): boolean {
    const row = db.prepare(`SELECT 1 FROM posts WHERE ${LIVE_OFFER_WHERE} LIMIT 1`).get(publicKey);
    return !!row;
}

export function liveOfferCount(db: Db, publicKey: string): number {
    const row = db.prepare(`SELECT COUNT(*) as c FROM posts WHERE ${LIVE_OFFER_WHERE}`).get(publicKey) as any;
    return row?.c || 0;
}

/** A listed post's row: the post, its author, who took it, its group, and the author's trade count. */
const POST_ROW_SELECT = `
        SELECT p.*, m.callsign as author_callsign, m.avatar_ref as author_avatar, a.callsign as accepted_callsign,
               g.name as target_group_name,
               COALESCE(m.earned_credit_c, 0) as author_earned_credit,
               (
                 COALESCE((SELECT COUNT(*) FROM transactions t
                      WHERE (t.from_pubkey = m.public_key OR t.to_pubkey = m.public_key)
                        AND t.from_pubkey != t.to_pubkey
                        AND t.from_pubkey NOT LIKE 'escrow_%' AND t.to_pubkey NOT LIKE 'escrow_%'
                        AND t.from_pubkey != 'SYSTEM' AND t.to_pubkey != 'SYSTEM'), 0) +
                 COALESCE((SELECT COUNT(*) FROM marketplace_transactions mt
                      WHERE (mt.buyer_pubkey = m.public_key OR mt.seller_pubkey = m.public_key)
                        AND mt.status = 'completed'), 0)
               ) as author_trade_count,
               CASE WHEN m.is_treasury = 1 THEN (
                   SELECT s.id FROM shops s
                   WHERE s.owner_pubkey = p.author_pubkey
                   ORDER BY s.opened_at DESC, s.rowid DESC LIMIT 1
               ) ELSE NULL END as enterprise_shop_id,
               CASE WHEN m.is_treasury = 1 THEN (
                   SELECT s.photo_ref FROM shops s
                   WHERE s.owner_pubkey = p.author_pubkey
                   ORDER BY s.opened_at DESC, s.rowid DESC LIMIT 1
               ) ELSE NULL END as enterprise_shop_photo_ref
        FROM posts p
        LEFT JOIN members m ON p.author_pubkey = m.public_key
        LEFT JOIN members a ON p.accepted_by = a.public_key
        LEFT JOIN groups g ON p.target_group_id = g.id`;

/**
 * POST_ROW_SELECT for a visitor's read (PostFilter.guest): the same rows, with none of the people in them. guestPost puts
 * a neutral value in place of the author's name, face and standing and of who took the listing, and drops the group's
 * name, so none of them is read: not the author's photo's reference (members.avatar_ref), nor their two
 * trade counts, nor any name. `m` stays joined for the author's standing in the listing's conditions
 * (ENTERPRISE_ON_BOARD_SQL).
 */
const GUEST_POST_ROW_SELECT = `
        SELECT p.*, NULL as author_callsign, NULL as author_avatar, NULL as accepted_callsign,
               NULL as target_group_name, 0 as author_earned_credit, 0 as author_trade_count,
               NULL as enterprise_shop_id, NULL as enterprise_shop_photo_ref
        FROM posts p
        LEFT JOIN members m ON p.author_pubkey = m.public_key`;

/** The row select a read uses: a visitor's (GUEST_POST_ROW_SELECT) or everyone else's (POST_ROW_SELECT). */
function postRowSelect(filter: PostFilter | undefined): string {
    return filter?.guest ? GUEST_POST_ROW_SELECT : POST_ROW_SELECT;
}

const RECENT_ORDER = " ORDER BY p.updated_at DESC, p.created_at DESC";
/**
 * RECENT_ORDER for a delta read (`updatedAfter`). The unary plus stops the ORDER BY from choosing idx_posts_updated_at:
 * a node has no sqlite_stat1 (nothing runs ANALYZE), and without it the planner walks that index in order across every
 * post and tests the delta's OR on each. With the plus, each half of the OR is an index search (MULTI-INDEX OR) and the
 * few rows found are sorted. Measured on 20,000 posts: 5.1 ms a delta walking the index, 0.13 ms with the plus.
 */
const DELTA_ORDER = " ORDER BY +p.updated_at DESC, p.created_at DESC";

/**
 * A sync read paged by key (PostFilter.syncPage): RECENT_ORDER made total, with the id last. A missing time reads as ''
 * (the last), so every row has a key a page can start below. An expression, so no index sets the order: a delta's OR
 * stays an index search (DELTA_ORDER), and a whole read sorts every row below the key, as the heal read does. So, as
 * there, only the page's ids are ranked in it, and only they are read in full (postRowsForSyncPage).
 */
const PAGE_ORDER = " ORDER BY COALESCE(p.updated_at, '') DESC, COALESCE(p.created_at, '') DESC, p.id DESC";
const PAGE_BELOW = " AND (COALESCE(p.updated_at, '') < ? OR (COALESCE(p.updated_at, '') = ?"
    + " AND (COALESCE(p.created_at, '') < ? OR (COALESCE(p.created_at, '') = ? AND p.id < ?))))";

/**
 * One page of a phone's sync read paged by key. `after` is the key the page before handed out (null for the first); the
 * read sets `next` to its own last row's key when it filled `limit`, so a page that comes back without one is the last.
 * A listing that changes while the phone pages moves above every key handed out, so it is in the delta from any cursor
 * the phone takes before its first page (services/pillar-sync.ts); every other one keeps its place below or above
 * the key, so none is skipped, and none is sent twice unless it changed.
 */
export interface SyncPage {
    after: string | null;
    next: string | null;
    /**
     * Read one row past the page, so `next` is set only when another row follows: a full last page hands out no key
     * (the owner console's posts pages, /admin/data/posts). Unset, a full page always hands one out, as phones read it.
     */
    lookAhead?: boolean;
}

/** A page key: a row's time, its creation time and its id, as PAGE_ORDER reads them. Opaque to the phone. */
function pageKeyOf(row: { updated_at?: string | null; created_at?: string | null; id: string }): string {
    return Buffer.from(JSON.stringify([row.updated_at ?? '', row.created_at ?? '', row.id])).toString('base64url');
}

/**
 * One page of a sync read paged by key, in PAGE_ORDER, from `where` (which reads `p` and `m` only, as postRowsForHeal's
 * does). The order sorts every row below the key, so the page's ids are ranked first, with just the columns of the order,
 * and only those rows are read in full: sorted with the full row (POST_ROW_SELECT), each row below the key computed its
 * author's two trade counts before the sort, and a whole pull cost the node O(N²). Measured at 10,000 listings, 20,000
 * ledger rows and 3,000 deals: page 1 2.4 s, the whole pull 65 s over 51 pages (review of PR #1719, B2). The same rows,
 * in the same order. `page.next` is the key of its last row, set before anything after the SQL drops a row: a page cut
 * short after it still hands one out.
 */
function postRowsForSyncPage(db: Db, where: string, whereParams: unknown[], page: SyncPage, filter: PostFilter | undefined): any[] {
    let sql = `
        SELECT p.id AS id, p.updated_at AS updated_at, p.created_at AS created_at
        FROM posts p
        LEFT JOIN members m ON p.author_pubkey = m.public_key
        WHERE 1=1${where}${PAGE_ORDER}`;
    const params: unknown[] = [...whereParams];
    const peek = !!(page.lookAhead && filter?.limit);
    if (filter?.limit) {
        sql += ' LIMIT ?';
        params.push(peek ? filter.limit + 1 : filter.limit);
    }
    const ranked = db.prepare(sql).all(...params) as Array<{ id: string; updated_at: string | null; created_at: string | null }>;
    if (peek) {
        // The row past the page only says whether another follows; it is not read.
        const more = ranked.length > filter!.limit!;
        if (more) ranked.length = filter!.limit!;
        page.next = more ? pageKeyOf(ranked[ranked.length - 1]) : null;
    } else {
        page.next = filter?.limit && ranked.length === filter.limit ? pageKeyOf(ranked[ranked.length - 1]) : null;
    }
    const full = selectInChunks(db, ranked.map(r => r.id), ph => `${postRowSelect(filter)}\n        WHERE p.id IN (${ph})`);
    const byId = new Map(full.map(row => [row.id as string, row]));
    return ranked.flatMap(r => byId.get(r.id) ?? []);
}

/** The key's three parts, or null when it isn't one this node handed out. */
export function parsePageKey(key: string): [string, string, string] | null {
    try {
        const parts = JSON.parse(Buffer.from(key, 'base64url').toString('utf8'));
        return Array.isArray(parts) && parts.length === 3 && parts.every(p => typeof p === 'string' && p.length <= 200)
            ? parts as [string, string, string] : null;
    } catch {
        return null;
    }
}

/** The newest-first order: DELTA_ORDER for a delta read, RECENT_ORDER for every other. */
function recentOrder(filter: PostFilter | undefined): string {
    if (filter?.upcomingUntil) return START_ORDER;
    if (filter?.syncPage) return PAGE_ORDER;
    return filter?.updatedAfter ? DELTA_ORDER : RECENT_ORDER;
}
/** Soonest start first (PostFilter.upcomingUntil), ending on p.id so the order is total. */
const START_ORDER = " ORDER BY p.event_start_at ASC, p.id ASC";
// Nearest first ends on p.id, so the order is total and limit/offset pages it without repeats or gaps.
const NEAREST_ORDER = " ORDER BY distance_km ASC NULLS LAST, p.updated_at DESC, p.created_at DESC, p.id ASC";

/**
 * The circles a nearest-first page is searched in, widening from the reader's point (km). The first that holds the page
 * gives it, and exactly: every post outside a circle is farther than every post inside it. Each is a box on
 * idx_posts_lat_lng, so the posts near the reader are read and the rest of the world is not. If none holds it, one pass
 * over every post gives it (the posts with no place last).
 * About three times wider each time, so where posts are evenly spread the circle that holds the page holds about ten
 * pages at most, and the circles before it cost a tenth of it. None wider than 3,000 km: past that a box holds much of
 * the world's posts, and one pass over every post costs about the same (measured: a 10,000 km circle cost more).
 */
export const NEAREST_FIRST_CIRCLES_KM: readonly number[] = [1, 3, 10, 30, 100, 300, 1000, 3000];

/**
 * The circles for a coarse read (`coarse`), which measures from each post's area. An area is 0.1° across, about 11 km,
 * and every post in it is the same distance away, so a page near the reader is the areas nearest them, whole. A circle
 * under 5 km seldom holds an area's centre, and 10 km holds several at once: at a busy spot that read thousands of posts
 * for a page of fifty (test-distance-search-perf). From 5 km, the area nearest the reader is often all the page needs.
 */
export const NEAREST_FIRST_CIRCLES_KM_BY_AREA: readonly number[] = [5, 10, 30, 100, 300, 1000, 3000];

/**
 * Deeper into the list than this, the circles are skipped for one pass over every post: each circle would hand back up
 * to this many ids only for most of them to be passed over.
 */
export const NEAREST_FIRST_CIRCLES_MAX_DEPTH = 5000;

/**
 * The fields a read searched in circles may carry, and what each may hold. A circle reads every post in its box, whatever
 * the filter, so it is quick only when a good share of the posts near the reader are posts the listing shows. For a
 * filter that few of them match (the Events or Polls tab, a category, one author), circles read out to 3,000 km for a
 * few posts, and then one pass runs anyway; no count or guess made before the circles can tell that cheaply (the second
 * and third deciding reviews of #1140). So circles are only for the reads where that can't happen, decided by the kind of
 * filter alone:
 * - nearest first, with a page size, and no radius (a radius's one pass reads its box and no further);
 * - the listing's own rules only: who is reading (`viewerPubkey`), a moderator's hidden posts (`includeHidden`), events
 *   left out (`excludeEvents`), or `type` / `category` 'all', which getPosts reads as no filter. Every visible post near
 *   the reader is a match;
 * - `type` offer or need, or a `types` list with offer or need in it (the apps send `types=offer,need,poll,event` for
 *   their whole feed): offers and needs are each a large share of the posts, so a box fills a page about as fast as with
 *   no filter. circlesMayRead also checks that `type` and `types` together still keep offers or needs.
 * Every other field that is set sends the read to the one exact pass, where the planner may use the type, category or
 * author index: events or polls alone, a category, one author, a group, an audience scope, an assignee, beans only, a
 * search, a status, inactive posts, a sync or by-id read, and any field added to PostFilter later: the type below names
 * every field, so a new one doesn't compile until it is named here, and a field it doesn't know is refused too. So a new
 * filter is never slower than the one pass, and can be let in here once it is shown to match most posts everywhere.
 */
const CIRCLE_FIELDS: { readonly [K in keyof PostFilter]-?: ((filter: PostFilter) => boolean) | null } = {
    near: f => f.near!.radiusKm === undefined,
    sortByDistance: () => true,
    limit: () => true,
    offset: () => true,
    viewerPubkey: () => true,
    includeHidden: () => true,
    includeVoters: () => true,
    excludeEvents: () => true,
    // Local knowledge has no place, so no circle meets it either way.
    withKnowledge: () => true,
    type: f => f.type === 'all' || f.type === 'offer' || f.type === 'need',
    types: f => f.types!.includes('offer') || f.types!.includes('need'),
    category: f => f.category === 'all',
    // The area is read for every post in a box as the place is: which posts a circle holds doesn't change.
    coarse: () => true,
    // The same for the neighbourhood.
    neighbourhood: () => true,
    // What is read of each post, not which posts.
    guest: () => true,
    withoutTier: () => true,
    // Bounds the one pass only; a circle reads a box near the reader either way.
    measureAtMost: () => true,
    // The pins are read apart from the circles, wherever they are (postRowsWithPins); the rest of the page is any other's.
    pinsFirst: () => true,
    upcomingUntil: null,
    eventOnline: null,
    authorCardsChanged: null,
    localAuthorCardsChanged: null,
    id: null, ids: null, status: null, updatedAfter: null, syncPage: null, query: null, tags: null, free: null, authorPubkey: null, asKeeper: null, sync: null, beansOnly: null,
    lendable: null, shopId: null, inShop: null, nearestPerShop: null, includeInactive: null, includeAllScopes: null, audienceScope: null, targetGroupId: null, assignedTo: null,
};

/** Whether a nearest-first read may search circles before its one pass (CIRCLE_FIELDS). */
function circlesMayRead(filter: PostFilter): boolean {
    if (!filter.sortByDistance || !filter.limit || (filter.offset || 0) + filter.limit > NEAREST_FIRST_CIRCLES_MAX_DEPTH) return false;
    for (const [field, value] of Object.entries(filter)) {
        if (value === undefined || value === null || value === false || value === '') continue;
        const allowed = CIRCLE_FIELDS[field as keyof PostFilter];
        if (!allowed || !allowed(filter)) return false;
    }
    // `type` and `types` both apply: type=offer with types=need,poll keeps nothing.
    return (['offer', 'need'] as const).some(t =>
        (!filter.type || filter.type === 'all' || filter.type === t) && (!filter.types?.length || filter.types.includes(t)));
}

/**
 * A read with a point (G4): the order first, on ids and distances alone, then the rows of that page in full. The trade
 * counts, the joins and everything after them run for the page, not for every post the order had to look at.
 * Returns the page's rows in order, each with its `distance_km`.
 */
function postRowsNear(db: Db, near: NonNullable<PostFilter['near']>, where: string, whereParams: unknown[], filter: PostFilter): any[] {
    const byDistance = !!filter.sortByDistance;
    const offset = filter.offset || 0;
    // How far a post is from the reader's point (the two `?`): from its place, or for a coarse read from its area
    // (geo.ts area_km, haversine_km from the roundToArea of each). Every distance, radius and order below reads it through
    // this, so a coarse read is worked out from the area alone.
    // A neighbourhood read measures each post from its neighbourhood but the reader's exact ones (exactPlacesFor), so its
    // distance carries the reader's places as two parameters after the point (kmParams).
    const neighbourhood = !filter.coarse && !!filter.neighbourhood;
    const km = (t: string) => filter.coarse ? `area_km(?, ?, ${t}.lat, ${t}.lng)`
        : neighbourhood ? `neighbourhood_km(?, ?, ${t}.lat, ${t}.lng, ${t}.author_pubkey IN (SELECT value FROM json_each(?)) OR ${t}.id IN (SELECT value FROM json_each(?)))`
        : `haversine_km(?, ?, ${t}.lat, ${t}.lng)`;
    const places = neighbourhood ? exactPlacesOf(db, filter) : null;
    const kmParams: unknown[] = places
        ? [near.lat, near.lng, JSON.stringify(places.authors), JSON.stringify(places.posts)]
        : [near.lat, near.lng];
    // The box on the true columns: for a coarse read every post whose area is in the circle's box (geo.ts areaBox), for a
    // neighbourhood read every post in it or whose neighbourhood is (neighbourhoodBox).
    const boxFor = (exact: ReturnType<typeof boundingBox>) => filter.coarse ? areaBox(exact)
        : neighbourhood ? neighbourhoodBox(exact) : exact;
    // Each shop once (PostFilter.nearestPerShop): a ranking that also carries each listing's shop and the order's columns
    // is kept to the first of each shop's listings in NEAREST_ORDER, before the order and the page, so both count shops.
    // Every other read's SQL is as it was.
    const perShop = byDistance && !!filter.nearestPerShop;
    const shopColumns = (t: string) => perShop ? `, ${t}.shop_id, ${t}.updated_at, ${t}.created_at` : '';
    const firstOfEachShop = (ranking: string) => perShop ? `
        SELECT p.id, p.distance_km FROM (
            SELECT p.*, ROW_NUMBER() OVER (PARTITION BY COALESCE(p.shop_id, p.id)${NEAREST_ORDER}) AS shop_rank FROM (${ranking}
            ) p
        ) p WHERE p.shop_rank = 1` : ranking;

    // `m` is joined for the author's filters in `where` (paused, winding up); it is one row at most, as are the joins
    // POST_ROW_SELECT adds, so no join changes which posts there are.
    const rank = (withinKm: number | undefined, limit: number | undefined, skip: number, circle: boolean) => {
        let sql = `
        SELECT p.id, ${km('p')} AS distance_km${shopColumns('p')}`;
        const params: unknown[] = [...kmParams];
        if (withinKm === undefined) {
            sql += `
        FROM posts p
        LEFT JOIN members m ON p.author_pubkey = m.public_key
        WHERE 1=1`;
        } else {
            // Within a radius: a box on posts(lat, lng) that idx_posts_lat_lng answers, split in two across the
            // antimeridian and every longitude around a pole (geo.ts boundingBox), then the exact great-circle distance. A
            // post with no place fails BETWEEN, so it is never inside one.
            // In a circle, the box is `b` and each post in it is joined to itself (`p`) for the listing's own conditions.
            // SQLite never reorders a CROSS JOIN, so the box always drives: left to itself, the planner takes
            // idx_posts_category for a category filter, and every circle would read every post in that category. One
            // pass (a radius, or everything) is left to the planner.
            // For a coarse read the box holds every post whose AREA is in the circle's box: still the true columns, so
            // the index still answers it (geo.ts areaBox).
            const box = boxFor(boundingBox(near.lat, near.lng, withinKm));
            const t = circle ? 'b' : 'p';
            sql += circle ? `
        FROM posts b
        CROSS JOIN posts p
        LEFT JOIN members m ON p.author_pubkey = m.public_key` : `
        FROM posts p
        LEFT JOIN members m ON p.author_pubkey = m.public_key`;
            sql += `
        WHERE ${t}.lat BETWEEN ? AND ? AND (${box.lngRanges.map(() => `${t}.lng BETWEEN ? AND ?`).join(' OR ')})
          AND ${km(t)} <= ?${circle ? `
          AND p.id = b.id` : ''}`;
            params.push(box.latMin, box.latMax, ...box.lngRanges.flat(), ...kmParams, withinKm);
        }
        sql += where;
        params.push(...whereParams);
        sql = firstOfEachShop(sql);
        sql += byDistance ? NEAREST_ORDER : recentOrder(filter);
        if (limit) {
            sql += " LIMIT ? OFFSET ?";
            params.push(limit, skip);
        }
        return preparedShape(db, sql).all(...params) as Array<{ id: string; distance_km: number | null }>;
    };

    // The one pass with a bound (PostFilter.measureAtMost): the matching posts (in the radius's box, if it has one) are
    // taken newest first, at most `cap` of them, before any is measured, and only those are measured, once each (the
    // MATERIALIZED set, so the radius test reads the distance already worked out), kept to the radius and ordered. The
    // inner query measures nothing. With no radius and no filter the planner walks idx_posts_updated_at and stops at
    // `cap`; with a radius or a filter it takes the box's or the filter's index and sorts every match before the LIMIT,
    // so only the distance calls are bounded there (F5 still open for those reads, see PostFilter.measureAtMost).
    const rankBounded = (withinKm: number | undefined, limit: number | undefined, skip: number, cap: number) => {
        const params: unknown[] = [...kmParams];
        let inner = `
                SELECT p.id, p.lat, p.lng, p.updated_at, p.created_at, p.event_start_at${neighbourhood ? ', p.author_pubkey' : ''}${perShop ? ', p.shop_id' : ''}
                FROM posts p
                LEFT JOIN members m ON p.author_pubkey = m.public_key
                WHERE 1=1`;
        if (withinKm !== undefined) {
            const box = boxFor(boundingBox(near.lat, near.lng, withinKm));
            inner += ` AND p.lat BETWEEN ? AND ? AND (${box.lngRanges.map(() => 'p.lng BETWEEN ? AND ?').join(' OR ')})`;
            params.push(box.latMin, box.latMax, ...box.lngRanges.flat());
        }
        // "Coming up" keeps the soonest `cap` (PostFilter.upcomingUntil), every other read the newest.
        inner += where + (filter.upcomingUntil ? START_ORDER : ' ORDER BY p.updated_at DESC, p.created_at DESC, p.id DESC') + ' LIMIT ?';
        params.push(...whereParams, cap);
        let ranking = `
        SELECT p.id, p.distance_km${shopColumns('p')} FROM measured p`;
        if (withinKm !== undefined) {
            ranking += ' WHERE p.distance_km <= ?';
            params.push(withinKm);
        }
        let sql = `
        WITH measured AS MATERIALIZED (
            SELECT q.id, q.updated_at, q.created_at, q.event_start_at${perShop ? ', q.shop_id' : ''}, ${km('q')} AS distance_km FROM (${inner}
            ) q
        )${firstOfEachShop(ranking)}`;
        sql += byDistance ? NEAREST_ORDER : recentOrder(filter);
        if (limit) {
            sql += " LIMIT ? OFFSET ?";
            params.push(limit, skip);
        }
        return preparedShape(db, sql).all(...params) as Array<{ id: string; distance_km: number | null }>;
    };

    let ranked: Array<{ id: string; distance_km: number | null }> | undefined;
    if (circlesMayRead(filter)) {
        const depth = offset + filter.limit!;
        for (const km of filter.coarse ? NEAREST_FIRST_CIRCLES_KM_BY_AREA : NEAREST_FIRST_CIRCLES_KM) {
            const inside = rank(km, depth, 0, true);
            if (inside.length === depth) { ranked = inside.slice(offset); break; }
        }
    }
    const cap = filter.measureAtMost;
    ranked ??= cap && cap > 0
        ? rankBounded(near.radiusKm, filter.limit, offset, Math.floor(cap))
        : rank(near.radiusKm, filter.limit, offset, false);

    const full = selectInChunks(db, ranked.map(r => r.id), ph => `${postRowSelect(filter)}\n        WHERE p.id IN (${ph})`);
    const byId = new Map(full.map(row => [row.id as string, row]));
    return ranked.flatMap(r => {
        const row = byId.get(r.id);
        return row ? [{ ...row, distance_km: r.distance_km }] : [];
    });
}

/**
 * Letters of the scripts written without spaces between words: Thai, Lao, Myanmar, Khmer, the kana, and the Han characters
 * (with the supplementary planes' as surrogate pairs). Ranges, not \p{Script=…}, to match core's search-terms.ts.
 */
const UNSPACED_SCRIPT = /[฀-໿က-႟ក-៿぀-ヿㇰ-ㇿ㐀-䶿一-鿿豈-﫿ｦ-ﾟ]|[\ud840-\ud87f][\udc00-\udfff]/;

/**
 * The search, as one condition on `p` and its parameters, for getPosts; null for no words. Any
 * word may match (OR), each as the start of a word in posts_fts, as it always has.
 *
 * posts_fts's unicode61 parts words at spaces and punctuation, so a run of Chinese, Japanese or Thai is one token and a
 * word inside it was never found: "鸡蛋" (eggs) missed "新鲜鸡蛋出售" (fresh eggs for sale) (#1717). A word with letters of
 * those scripts is also looked for anywhere in the title or the description, as typed: its % _ and \ are escaped, so it
 * is never a pattern. That reads every listing the rest of the filter leaves (no index helps a LIKE '%…%'), only for such
 * words; a trigram index would not help the commonest, two characters long (FTS5 trigram matches 3 or more). Words of
 * spaced languages are asked exactly as before.
 */
/**
 * At most this many unspaced words get the scan (#1776 review, finding 1): each one reads every listing the filter leaves, so without a cap one
 * public GET with hundreds of them held the event loop for seconds, and past ~495 SQLite refused the expression (a 500). 8 covers any search a
 * member types (a saved search is 40 characters at most) and bounds the worst read to about what main's worst already costs.
 */
const UNSPACED_LIKE_MAX = 8;

/** Control characters (C0, DEL, C1): a NUL in a quoted FTS5 string ends it ("unterminated string"), and none is in a word. */
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/g;

/**
 * At most this many distinct words go to posts_fts (#1808 review, finding 5). FTS5 reads each OR'd prefix on its own, so
 * one unsigned GET repeating a short word (4,000 × "a") held the event loop 24 s; each word now goes once. The cap holds
 * the wide synonym expansions apps ask with ("food" is 125 words here, "food garden" 175; core puts the typed words
 * first, so a cap only ever trims synonyms at the end), and bounds what any number of distinct words can cost.
 */
export const SEARCH_TERMS_MAX = 256;

/** An apostrophe at either end of a word (U+02BC included), which is no part of it: 'eggs', james'. */
const APOSTROPHES_AROUND = /^['\u2019\u02bc]+|['\u2019\u02bc]+$/g;

/**
 * The words a search asks posts_fts for, each once, at most SEARCH_TERMS_MAX.
 *
 * An apostrophe inside a word stays, as a hyphen does (#1828 check, finding 1): FTS5 reads "don't"* as the phrase don t*,
 * which is how posts_fts's unicode61 parted "Don't" and "Don’t" in the listing, so it finds them and not every word
 * starting "don". Taken out, "dont"* found neither. An elided word is also asked on its own ("l'eau" asks "eau" too, core's
 * elidedWord), so "Eau de cologne" is found as when the word was parted. unicode61 reads U+02BC as a letter, not as
 * punctuation, so a listing typed with it holds "пʼять" as one token: a word typed with it is also asked as typed.
 */
export function searchTermsOfQuery(query: string | undefined): string[] {
    // Control characters part words, as core's searchTermsFor reads them, here too: a raw `q` (the route's, from any
    // client) carrying a NUL threw and answered 500 (#1781); it now finds what the words without it find. A quote mark
    // would end the FTS5 string, so it goes.
    const words: string[] = [];
    for (const typed of (query ?? '').replace(CONTROL_CHARACTERS, ' ').replace(/"/g, '').split(/\s+/)) {
        const word = foldApostrophes(typed).replace(APOSTROPHES_AROUND, '');
        if (!word) continue;
        words.push(word);
        if (typed.includes('\u02bc')) words.push(typed.replace(APOSTROPHES_AROUND, ''));
        const elided = elidedWord(word);
        if (elided) words.push(elided);
    }
    return [...new Set(words)].slice(0, SEARCH_TERMS_MAX);
}

function searchCondition(query: string | undefined): { sql: string; params: string[] } | null {
    const terms = searchTermsOfQuery(query);
    if (terms.length === 0) return null;
    let sql = `p.rowid IN (SELECT rowid FROM posts_fts WHERE posts_fts MATCH ?)`;
    const params = [terms.map(t => `"${t}"*`).join(' OR ')];
    for (const t of [...new Set(terms.filter(t => UNSPACED_SCRIPT.test(t)))].slice(0, UNSPACED_LIKE_MAX)) {
        const anywhere = `%${t.replace(/[\\%_]/g, c => `\\${c}`)}%`;
        // The keywords too: a tag typed in such a script is one run there, so "笔记本" finds "二手笔记本" as it does in a title.
        sql += ` OR p.title LIKE ? ESCAPE '\\' OR p.description LIKE ? ESCAPE '\\' OR p.search_keywords LIKE ? ESCAPE '\\'`;
        params.push(anywhere, anywhere, anywhere);
    }
    return { sql: `(${sql})`, params };
}

/**
 * The tag filter (PostFilter.tags), as one condition on `p` and its parameters; null when no tags were asked. Each id
 * matches the listing's own tag or any under it: `(' ' || tags || ' ') LIKE '% <id> %'` or `'% <id>.%'`, OR'd. Only ids
 * the library knows are asked, and an id is lowercase letters, digits, dots and hyphens (TAG_ID_PATTERN), so none holds a
 * LIKE wildcard. Asked only for ids it does not know, it matches nothing, as a word nobody wrote does.
 */
function tagCondition(tags: readonly unknown[] | undefined): { sql: string; params: string[] } | null {
    if (!tags || tags.length === 0) return null;
    const ids = knownSearchTags(tags);
    if (ids.length === 0) return { sql: '0', params: [] };
    const sql = ids.map(() => `(' ' || p.tags || ' ') LIKE ? OR (' ' || p.tags || ' ') LIKE ?`).join(' OR ');
    return { sql: `(${sql})`, params: ids.flatMap(id => [`% ${id} %`, `% ${id}.%`]) };
}

/**
 * The typed-tag filter (PostFilter.free), as one condition on `p` and its parameters; null when none was asked. An exact
 * match on the stored form, held to the rule as a copy is (nothing that is not a tag reaches the read). The CASE is not
 * tidiness: `json_each('')` throws "malformed JSON", and '' is every listing without typed tags, so a plain
 * `json_each(p.free_tags)` fails the whole read (measured).
 */
function freeTagCondition(free: readonly unknown[] | undefined): { sql: string; params: string[] } | null {
    if (!free || free.length === 0) return null;
    const asked = copiedFreeTags(free);
    if (asked.length === 0) return { sql: '0', params: [] };
    const sql = `EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(p.free_tags) THEN p.free_tags END) WHERE value IN (${asked.map(() => '?').join(', ')}))`;
    return { sql, params: asked };
}

export function getPosts(db: Db, filter?: PostFilter): MarketplacePost[] {
    return getPostsRankedBy(db, filter, postRowsNear);
}

/** A row's pin stands, with `p` the post and `m` its author: its time hasn't passed and the post is on the board. */
const PIN_LIVE_SQL = `p.pinned_until > ? AND ${PIN_ON_BOARD_SQL}`;
const pinLiveParams = (nowIso: string): string[] => [nowIso, nowIso, nowIso];
/** Newest pin first, then a total order. */
const PIN_ORDER = ' ORDER BY p.pinned_at DESC, p.id DESC';

/**
 * The live pins of this node, newest first: at most PINS_MAX ids, found on idx_posts_pinned_until for next to nothing.
 * Every read's pins are among them. The route's ETag holds them, so a pin that ends by the clock ends a 304 with no write.
 */
export function livePinIds(db: Db, nowIso: string = new Date().toISOString()): string[] {
    return (prepared(db, `
        SELECT p.id FROM posts p LEFT JOIN members m ON p.author_pubkey = m.public_key
        WHERE ${PIN_LIVE_SQL}${PIN_ORDER} LIMIT ?`).all(...pinLiveParams(nowIso), PINS_MAX) as Array<{ id: string }>).map(r => r.id);
}

/**
 * Takes every pin off that no longer stands: its time passed, or its post is off the board for a reason no write to its
 * row says (an event's end, a poll's close, its author on holiday or paused; posts_pin_ends_off_board takes the rest).
 * Stamped, so a standby's delta carries it and a phone's sync hears it. The caller moves the listings' version. Returns
 * how many it took off.
 */
export function clearEndedPins(db: Db, nowIso: string = new Date().toISOString()): number {
    return prepared(db, `
        UPDATE posts SET pinned_until = NULL, pinned_at = NULL, updated_at = ?
        WHERE pinned_until IS NOT NULL AND id NOT IN (
            SELECT p.id FROM posts p LEFT JOIN members m ON p.author_pubkey = m.public_key WHERE ${PIN_LIVE_SQL}
        )`).run(nowIso, ...pinLiveParams(nowIso)).changes;
}

/** Which of a read's rows are pinned: the live pins that pass its conditions, in pin order. */
function pinsOfRead(db: Db, where: string, whereParams: unknown[]): string[] {
    const nowIso = new Date().toISOString();
    // Most reads, on most nodes, on most days: nothing pinned, one index lookup, and the read is the one it always was.
    if (livePinIds(db, nowIso).length === 0) return [];
    return (db.prepare(`
        SELECT p.id FROM posts p LEFT JOIN members m ON p.author_pubkey = m.public_key
        WHERE ${PIN_LIVE_SQL}${where}${PIN_ORDER} LIMIT ?`).all(...pinLiveParams(nowIso), ...whereParams, PINS_MAX) as Array<{ id: string }>).map(r => r.id);
}

/**
 * One page of a read with its pins first (PostFilter.pinsFirst). Not a term in the ORDER BY, as the design first had it:
 * an expression there sorts every matching row, full row and trade counts included, where the plain read walks
 * idx_posts_updated_at and stops at its page; and a nearest-first page read in circles never meets a pin outside them. So
 * the pins are read by id, and the page is filled below them from the read as it always was, without them. `read` is that
 * read, for a `where` and a page; `pinned` says this is the read of the pins, which no radius bounds. The pins count towards
 * the page, so `offset` runs on as a client pages.
 */
function postRowsWithPins(pins: string[], where: string, whereParams: unknown[], filter: PostFilter,
    read: (where: string, whereParams: unknown[], filter: PostFilter, pinned: boolean) => any[]): any[] {
    const offset = filter.offset || 0;
    const onPage = filter.limit ? pins.slice(offset, offset + filter.limit) : pins.slice(offset);
    const held = onPage.length === 0 ? [] : read(`${where} AND p.id IN (SELECT value FROM json_each(?))`,
        [...whereParams, JSON.stringify(onPage)], { ...filter, limit: undefined, offset: undefined }, true);
    const byId = new Map(held.map(row => [row.id as string, row]));
    const first = onPage.flatMap(id => byId.get(id) ?? []);
    const room = filter.limit ? filter.limit - onPage.length : undefined;
    if (room === 0) return first;
    return [...first, ...read(`${where} AND p.id NOT IN (SELECT value FROM json_each(?))`, [...whereParams, JSON.stringify(pins)],
        { ...filter, limit: room, offset: Math.max(0, offset - pins.length) }, false)];
}

/** The authors this member blocked: their own list, read for them alone (schema.sql's member_blocks). The nearby set and
 *  the search leave out these authors' listings; the route's search ETag describes this list. */
export function authorsBlockedBy(db: Db, member: string): string[] {
    try {
        return (prepared(db, 'SELECT blocked_pubkey FROM member_blocks WHERE owner_pubkey = ?').all(member) as Array<{ blocked_pubkey: string }>).map(r => r.blocked_pubkey);
    } catch {
        // No member_blocks table: an engine-only database.
        return [];
    }
}

/**
 * The most online events a member's set holds (getNearbySet, DESIGN-event-times §9): they come first, soonest first, and
 * the near listings give way to them, so the set stays within the node's `max`.
 */
export const NEARBY_SET_ONLINE_EVENTS = 50;

/** What a member's set is worked out from (getNearbySet). */
export interface NearbySetQuery {
    /** The member's stored coarse area (members.area_lat / area_lng), or null when they have none. */
    area: { lat: number; lng: number } | null;
    /** The radius and the cap (the node's NEARBY_LISTINGS_RADIUS_KM / NEARBY_LISTINGS_MAX). */
    radiusKm: number;
    max: number;
    /** With no area: the newest this many listings on the node, wherever they are (design §9 Q3: 100). */
    newestWithoutArea: number;
    /** The read's own filters, as the phone's sync sends them (`types=`, events left out for an app that doesn't ask). */
    types?: string[];
    excludeEvents?: boolean;
    /** A moderator's read keeps posts hidden by reports (PostFilter.includeHidden). */
    includeHidden?: boolean;
    /** Each other member's listing measured from its neighbourhood, and its rows read so (PostFilter.neighbourhood). */
    neighbourhood?: boolean;
    /** The DoS bound of the one pass (PostFilter.measureAtMost). */
    measureAtMost?: number;
}

/** A member's set S (getNearbySet). */
export interface NearbySet {
    /** Every listing of S, once: `near` in its order, then the own and tied ones not in it, by id. */
    ids: string[];
    /** near(M): nearest first (NEAREST_ORDER), or the newest first for a member with no area. */
    near: string[];
    /** The ids of S that are own(M) or ties(M), in the order of `ids`, each once: wherever they are, near or not. A phone
     *  keeps these past its cap, though it may hold no deal row for one (a restored phone; a deal older than the newest it
     *  reads), so it never drops a listing the member is tied to (the review of #1778, finding 2). The live pins too: a
     *  phone keeps the nearest of the rest, so a far pin held by no rule would drop and be fetched again every cycle. */
    tied: string[];
    /** Each row of S with its updated_at, each of its authors whose standing ever moved with their
     *  board_standing_changed_at (an author's holiday moves no listing row), and each of its authors as
     *  public_key@members.updated_at (a rename moves no listing row either), in one string: with `ids`, what a read of S
     *  answers depends on (the route's ETag). Every row's and every author's own time, not the newest: a row or an author
     *  edited to a time below another's (a clock behind, an imported row) still changes it. */
    stamp: string;
}

/**
 * A member's set on a node that syncs by area (DESIGN-global-sync-by-area §2.2), as ids, without reading a listing in
 * full:
 * - near(M): the nearest `max` listings within `radiusKm` of the member's area, under the listing's own rules for this
 *   reader (getPosts with no `sync`: on the board, open, an event not ended, the author not on holiday nor a paused
 *   enterprise, a group's or a person's listing they may read, hidden by reports out but their own), ordered by
 *   NEAREST_ORDER, a total order. One lean pass on the radius's box (idx_posts_lat_lng), as postRowsNear's bounded pass:
 *   at most `measureAtMost` of the matching posts in the box are measured. It reads no author's row: the enterprise
 *   half of the board's rule is tested on the author's key (ENTERPRISE_ON_BOARD_BY_KEY_SQL), as the holiday half
 *   already is. A post with no place is never in it. With no area: the newest `newestWithoutArea` listings under the
 *   same rules, wherever they are. Neither holds a listing by an author the member blocked on the web (member_blocks,
 *   their own rows only): they asked not to see those. The phone keeps its own list on the device (apps/native
 *   utils/blocklist.ts never calls /api/blocks) and hides those itself, so for a phone-only member member_blocks is empty
 *   and this leaves out nothing (#1808 review, finding 6). A copy is never left out for its author (UNNAMED_COPY_SQL).
 * - own(M): every listing the member wrote here, whatever its place or state.
 * - ties(M): the listings they have an open deal on (asked for, or taken and not yet done) or a conversation about,
 *   the node's side of the phone's keep rule (apps/native utils/db.ts localPostTies).
 * - pins: the live pins this reader may see, at most PINS_MAX, wherever they are (DESIGN-pinning-fable.md §2.10): a pin
 *   reaches a member anywhere, and the set is all a phone holds. Nothing of the member's own place changes.
 * own and ties are kept to what a sync read gives this reader (getPosts with `sync`: the audience rules), so every id
 * of S is a row that a sync read kept to `ids` hands back, and nothing the reader may not read is named.
 */
export function getNearbySet(db: Db, member: string, q: NearbySetQuery): NearbySet {
    const own = (prepared(db, 'SELECT id FROM posts WHERE author_pubkey = ? AND origin_node IS NULL').all(member) as Array<{ id: string }>).map(r => r.id);
    let tied: string[] = [];
    try {
        tied = (prepared(db, `
            SELECT post_id AS id FROM marketplace_transactions WHERE buyer_pubkey = @m AND status IN ('requested', 'pending') AND post_id IS NOT NULL
            UNION ALL
            SELECT post_id FROM marketplace_transactions WHERE seller_pubkey = @m AND status IN ('requested', 'pending') AND post_id IS NOT NULL
            UNION ALL
            SELECT c.post_id FROM conversation_participants cp JOIN conversations c ON c.id = cp.conversation_id
            WHERE cp.public_key = @m AND c.post_id IS NOT NULL`).all({ m: member }) as Array<{ id: string }>).map(r => r.id);
    } catch {
        // No conversations table: an engine-only database.
    }
    const blocked = authorsBlockedBy(db, member);
    const base: PostFilter = { viewerPubkey: member, types: q.types, excludeEvents: q.excludeEvents, includeHidden: q.includeHidden,
        ...(q.neighbourhood ? { neighbourhood: true } : {}) };
    // Which listings are in the set is worked out from their neighbourhoods too, all but the member's exact ones, so the
    // set's edge places nobody's listing better than its rows do (exactPlacesFor).
    const places = q.neighbourhood ? exactPlacesFor(db, member) : null;

    // near(M): the rows are never read in full; the hook keeps what the lean pass ranked. `m` stays joined for any
    // other condition on the author's row; with none, SQLite leaves the join out. Each statement is compiled once
    // (prepared): compiling the near pass took about 60 µs, more than a quarter of a set with nothing near (2026-10-10).
    let ranked: Array<{ id: string; updated_at: string | null; author_pubkey: string | null }> = [];
    const rankNear: RowsNear = (d, near, listingWhere, listingParams) => {
        const where = listingWhere.replace(ENTERPRISE_ON_BOARD_SQL, () => ENTERPRISE_ON_BOARD_BY_KEY_SQL)
            + (blocked.length > 0 ? NOT_BLOCKED_SQL : '');
        const whereParams = blocked.length > 0 ? [...listingParams, JSON.stringify(blocked)] : listingParams;
        if (!q.area) {
            ranked = prepared(d, `
        SELECT p.id, p.updated_at, ${NAMED_AUTHOR_SQL} AS author_pubkey FROM posts p
        LEFT JOIN members m ON p.author_pubkey = m.public_key
        WHERE 1=1${where} ORDER BY p.updated_at DESC, p.created_at DESC, p.id DESC LIMIT ?`).all(...whereParams, q.newestWithoutArea) as typeof ranked;
            return [];
        }
        const exactBox = boundingBox(near.lat, near.lng, q.radiusKm);
        const box = places ? neighbourhoodBox(exactBox) : exactBox;
        const km = places
            ? 'neighbourhood_km(?, ?, q.lat, q.lng, q.author_pubkey IN (SELECT value FROM json_each(?)) OR q.id IN (SELECT value FROM json_each(?)))'
            : 'haversine_km(?, ?, q.lat, q.lng)';
        const kmParams = places ? [near.lat, near.lng, JSON.stringify(places.authors), JSON.stringify(places.posts)] : [near.lat, near.lng];
        // The bound (measureAtMost): at most `cap` of the matching posts are measured, the newest when more match. First
        // in the index's order, stopping at cap + 1, and the statement says how many it measured: when that is not over
        // `cap`, every matching post was measured, which is what the newest `cap` are then, without sorting them first
        // (the sort was a third of the busy town's pass). Only past it, the pass again, newest first. The one row with no
        // listing (LEFT JOIN) carries the count when none is near.
        const cap = q.measureAtMost && q.measureAtMost > 0 ? Math.floor(q.measureAtMost) : 0;
        const pass = (newestFirst: boolean) => prepared(d, `
        WITH measured AS MATERIALIZED (
            SELECT q.id, q.updated_at, q.created_at, q.named_author, ${km} AS distance_km FROM (
                SELECT p.id, p.lat, p.lng, p.updated_at, p.created_at, p.author_pubkey, ${NAMED_AUTHOR_SQL} AS named_author
                FROM posts p
                LEFT JOIN members m ON p.author_pubkey = m.public_key
                WHERE p.lat BETWEEN ? AND ? AND (${box.lngRanges.map(() => 'p.lng BETWEEN ? AND ?').join(' OR ')})${where}${
                    newestFirst ? ' ORDER BY p.updated_at DESC, p.created_at DESC, p.id DESC' : ''}${cap > 0 ? ' LIMIT ?' : ''}
            ) q
        ),
        nearest AS (
            SELECT p.id, p.updated_at, p.created_at, p.named_author, p.distance_km FROM measured p WHERE p.distance_km <= ?${NEAREST_ORDER} LIMIT ?
        )
        SELECT c.n, p.id, p.updated_at, p.named_author AS author_pubkey FROM (SELECT count(*) AS n FROM measured) c LEFT JOIN nearest p ON 1${NEAREST_ORDER}`)
            .all(...kmParams, box.latMin, box.latMax, ...box.lngRanges.flat(), ...whereParams, ...(cap > 0 ? [newestFirst ? cap : cap + 1] : []), q.radiusKm, q.max) as
            Array<{ n: number; id: string | null; updated_at: string | null; author_pubkey: string | null }>;
        let rows = pass(false);
        if (cap > 0 && rows[0].n > cap) rows = pass(true);
        ranked = rows.flatMap(r => r.id === null ? [] : [{ id: r.id, updated_at: r.updated_at, author_pubkey: r.author_pubkey }]);
        return [];
    };
    getPostsRankedBy(db, { ...base, near: q.area ? { lat: q.area.lat, lng: q.area.lng, radiusKm: q.radiusKm } : { lat: 0, lng: 0 }, sortByDistance: true, limit: q.max }, rankNear);

    // Online events (DESIGN-event-times §9, director amendment 2): no pin, so near nobody, and an event is never put at its
    // author's area (placelessListingArea). Without this an online event on a node that syncs by area reaches only its
    // host. The soonest NEARBY_SET_ONLINE_EVENTS open ones are in every member's set, under the listing's own rules for
    // this reader (open, not ended, the audience, hidden by reports out, an author on the board and not blocked), wherever
    // the member is. The author's half of the board rule is tested on the key, as rankNear's is.
    // The live pins (DESIGN-pinning-fable.md §2.10), first of all: under the listing's own rules for this reader, as the
    // online events below, and as few as a set has room for.
    let pinned: typeof ranked = [];
    const setMax = Math.max(0, Math.floor(q.max));
    if (setMax > 0) {
        const nowIso = new Date().toISOString();
        const pickPins: RowsNear = (d, _near, listingWhere, listingParams) => {
            const where = listingWhere.replace(ENTERPRISE_ON_BOARD_SQL, () => ENTERPRISE_ON_BOARD_BY_KEY_SQL)
                + (blocked.length > 0 ? NOT_BLOCKED_SQL : '');
            pinned = prepared(d, `
        SELECT p.id, p.updated_at, ${NAMED_AUTHOR_SQL} AS author_pubkey FROM posts p
        LEFT JOIN members m ON p.author_pubkey = m.public_key
        WHERE ${PIN_LIVE_SQL}${where}${PIN_ORDER} LIMIT ?`)
                .all(...pinLiveParams(nowIso), ...listingParams, ...(blocked.length > 0 ? [JSON.stringify(blocked)] : []), Math.min(PINS_MAX, setMax)) as typeof pinned;
            return [];
        };
        if (livePinIds(db, nowIso).length > 0) getPostsRankedBy(db, { ...base, near: { lat: 0, lng: 0 } }, pickPins);
    }
    const pinnedIds = new Set(pinned.map(r => r.id));

    let online: typeof ranked = [];
    const onlineMax = Math.min(NEARBY_SET_ONLINE_EVENTS, setMax - pinned.length);
    if (onlineMax > 0 && !q.excludeEvents && (!q.types || q.types.length === 0 || q.types.includes('event'))) {
        const pickOnline: RowsNear = (d, _near, listingWhere, listingParams) => {
            const where = listingWhere.replace(ENTERPRISE_ON_BOARD_SQL, () => ENTERPRISE_ON_BOARD_BY_KEY_SQL)
                + (blocked.length > 0 ? NOT_BLOCKED_SQL : '');
            online = prepared(d, `
        SELECT p.id, p.updated_at, ${NAMED_AUTHOR_SQL} AS author_pubkey FROM posts p
        LEFT JOIN members m ON p.author_pubkey = m.public_key
        WHERE 1=1${where} ORDER BY p.event_start_at, p.id LIMIT ?`)
                .all(...listingParams, ...(blocked.length > 0 ? [JSON.stringify(blocked)] : []), onlineMax) as typeof online;
            return [];
        };
        getPostsRankedBy(db, { ...base, eventOnline: true, near: { lat: 0, lng: 0 } }, pickOnline);
    }
    // The set never holds more than `max`: a phone keeps at most that many and drops a listing with no place first
    // (apps/native/utils/posts-nearby.ts nearbyPrune), so a set past it would lose every online event on the phone. The
    // online events go in first, and the near list gives way to them from its far end.
    const onlineIds = new Set(online.map(r => r.id));
    online = online.filter(r => !pinnedIds.has(r.id));
    ranked = ranked.filter(r => !onlineIds.has(r.id) && !pinnedIds.has(r.id)).slice(0, Math.max(0, setMax - online.length - pinned.length));
    ranked.push(...online, ...pinned);
    const near = ranked.map(r => r.id);

    // own and ties, kept to a sync read's rules for this reader.
    const inNear = new Set(near);
    const extra = [...new Set([...own, ...tied])].filter(id => !inNear.has(id));
    let kept: Array<{ id: string; updated_at: string | null; author_pubkey: string | null }> = [];
    if (extra.length > 0) {
        const keep: RowsNear = (d, _near, where, whereParams) => {
            kept = prepared(d, `
        SELECT p.id, p.updated_at, ${NAMED_AUTHOR_SQL} AS author_pubkey FROM posts p
        LEFT JOIN members m ON p.author_pubkey = m.public_key
        WHERE 1=1${where} ORDER BY p.id`).all(...whereParams) as typeof kept;
            return [];
        };
        getPostsRankedBy(db, { ...base, sync: true, ids: extra, near: { lat: 0, lng: 0 } }, keep);
    }
    const ids = [...near, ...kept.map(r => r.id)];
    const ownOrTied = new Set([...own, ...tied, ...pinnedIds]);
    let stamp = [...ranked, ...kept].map(r => `${r.id}@${r.updated_at ?? ''}`).join(',');
    if (ids.length > 0) {
        // The authors of S whose standing ever moved (idx_members_standing_by_key, schema.sql). One whose never has adds
        // nothing: a listing's author never changes, so the authors are fixed by `ids`, and a first change adds a line.
        // A copy's author is none of them (UNNAMED_COPY_SQL): a tag that moved with their row would say whose it is.
        const authors = [...new Set([...ranked, ...kept].flatMap(r => r.author_pubkey ?? []))];
        const standing = prepared(db, `SELECT public_key, board_standing_changed_at AS at FROM members
            WHERE board_standing_changed_at IS NOT NULL AND public_key IN (SELECT value FROM json_each(?)) ORDER BY public_key`).all(JSON.stringify(authors)) as Array<{ public_key: string; at: string }>;
        stamp += `|${standing.map(r => `${r.public_key}@${r.at}`).join(',')}`;
        // Each author's last change to their row (members.updated_at, which members_touch_updated_at moves on a rename, a
        // new face, their credit, a vouch, a freeze): every row of S carries its author's name, face and standing, so
        // such a change is a change to what a read of S answers, though no listing row moves. One lookup per author on
        // the key (the deciding review of b97677d5, N6). Each author's own time, not the newest: one author's row dated
        // ahead (an import from a node whose clock runs fast) would otherwise hide every other author's change until
        // the clock passed it, as a row's own time does above (the review of #1739, finding 2).
        const touched = prepared(db, `SELECT public_key, updated_at AS at FROM members
            WHERE public_key IN (SELECT value FROM json_each(?)) ORDER BY public_key`).all(JSON.stringify(authors)) as Array<{ public_key: string; at: string | null }>;
        stamp += `|${touched.map(r => `${r.public_key}@${r.at ?? ''}`).join(',')}`;
    }
    return { ids, near, tied: ids.filter(id => ownOrTied.has(id)), stamp };
}

/**
 * One page of a heal read (getPostsForPhotoHeal): where it starts, how many listings it may hold, and, once read, where
 * the next page starts.
 */
export interface PhotoHealRead {
    /** Where the page starts: `next` of the page before, or '' (or nothing) for the first. */
    after?: string;
    /** How many listings the page holds at most. May be 0: then it only says whether any is still to come. */
    limit: number;
    /**
     * Set by the read. Where the next page starts, while a listing WITH a photo is still to come after this page, or
     * null when none is: a listing with no photo holds no URL that could stop opening, so it needs no page of its own.
     */
    next?: string | null;
}

/** Whether a listing has a photo, and whether it is on the board by its own row. Both 0 or 1, never NULL. */
const HEAL_PHOTO_SQL = 'EXISTS (SELECT 1 FROM post_photos pp WHERE pp.post_id = p.id)';
const HEAL_LIVE_SQL = "CASE WHEN p.active = 1 AND (p.status IN ('active', 'pending') OR (p.type = 'poll' AND p.status = 'completed')) THEN 1 ELSE 0 END";

/** A heal page's start, as `next` gave it: [photo, live, updated_at, created_at, id], or null for the first page. */
function healKeyOf(after: string | undefined): [number, number, string, string, string] | null {
    if (!after) return null;
    try {
        const k = JSON.parse(after);
        if (Array.isArray(k) && k.length === 5 && (k[0] === 0 || k[0] === 1) && (k[1] === 0 || k[1] === 1)
            && typeof k[2] === 'string' && typeof k[3] === 'string' && typeof k[4] === 'string') {
            return k as [number, number, string, string, string];
        }
    } catch { /* not a key: the first page */ }
    return null;
}

/**
 * The listings a phone that holds listing-photo URLs of an old shape needs (apps/server engine/photo-keys.ts), in the order
 * it needs them: those with a photo first, and of those, the ones on the board by their own row (active, open) before the
 * finished ones, then newest first; the listings with no photo after them, the same way. As a first sync reads them: every
 * status, a hidden listing as a removal, and each reader's own audience (a sync read of `filter`, with no cursor).
 *
 * Paged by key, never by offset: the order holds every listing's own columns only (none of its author's standing, nor
 * the time), and every one of them moves `updated_at` when it changes, so a listing that changes between two pages is
 * in the delta of the sync that reads the next one, and a listing that doesn't keeps its place. No listing is skipped.
 * Ranked on ids alone, then the page read in full, as a read with a point is (postRowsNear).
 */
export function getPostsForPhotoHeal(db: Db, filter: PostFilter, heal: PhotoHealRead): MarketplacePost[] {
    return getPostsRankedBy(db, {
        ...filter, updatedAfter: undefined, sync: true, near: undefined, sortByDistance: undefined, limit: undefined, offset: undefined,
        syncPage: undefined,
    }, postRowsNear, heal);
}

/** The rows of one heal page, in heal order, with `heal.next` set (getPostsForPhotoHeal). */
function postRowsForHeal(db: Db, where: string, whereParams: unknown[], heal: PhotoHealRead, filter: PostFilter | undefined): any[] {
    const limit = Math.max(0, Math.floor(heal.limit));
    let sql = `
        SELECT id, photo, live, upd, cre FROM (
            SELECT p.id AS id, ${HEAL_PHOTO_SQL} AS photo, ${HEAL_LIVE_SQL} AS live,
                   COALESCE(p.updated_at, '') AS upd, COALESCE(p.created_at, '') AS cre
            FROM posts p
            LEFT JOIN members m ON p.author_pubkey = m.public_key
            WHERE 1=1${where}
        )`;
    const params: unknown[] = [...whereParams];
    const after = healKeyOf(heal.after);
    if (after) {
        sql += ' WHERE (photo, live, upd, cre, id) < (?, ?, ?, ?, ?)';
        params.push(...after);
    }
    // One more than the page, to know whether a listing with a photo comes after it.
    sql += ' ORDER BY photo DESC, live DESC, upd DESC, cre DESC, id DESC LIMIT ?';
    params.push(limit + 1);
    const ranked = db.prepare(sql).all(...params) as Array<{ id: string; photo: number; live: number; upd: string; cre: string }>;
    const page = ranked.slice(0, limit);
    const beyond = ranked[limit];
    const last = page[page.length - 1];
    heal.next = !beyond || beyond.photo !== 1 ? null
        : last ? JSON.stringify([last.photo, last.live, last.upd, last.cre, last.id]) : (heal.after ?? '');
    const full = selectInChunks(db, page.map(r => r.id), ph => `${postRowSelect(filter)}\n        WHERE p.id IN (${ph})`);
    const byId = new Map(full.map(row => [row.id as string, row]));
    return page.flatMap(r => byId.get(r.id) ?? []);
}

/** How a read with a point finds its page's rows, in order, each with its `distance_km` (postRowsNear). */
export type RowsNear = (db: Db, near: NonNullable<PostFilter['near']>, where: string, whereParams: unknown[], filter: PostFilter) => any[];

/**
 * getPosts, with a read with a point ranked by `rowsNear` in place of postRowsNear. Only the perf suite
 * (apps/server test-distance-search-perf.ts) passes another: the one query nearest first was before the circles, so the
 * two are timed through the same conditions and the same code after them, on one database, in one run.
 */
export function getPostsRankedBy(db: Db, filter: PostFilter | undefined, rowsNear: RowsNear, heal?: PhotoHealRead): MarketplacePost[] {
    // `haversine_km` is registered on the connection (geo.ts registerGeoFunctions); asked only when a point is given, so
    // every read without one runs exactly the query it always has.
    const near = filter?.near;
    // The listing's conditions, each " AND …", read with `params`.
    let where = '';
    const params: any[] = [];

    const byId = !!filter?.id || !!filter?.ids;
    const viewer = filter?.viewerPubkey;
    // The enterprises the reader keeps (enterprisesKeptBy), read once and only if a read needs them: one author's listings
    // read by a keeper of it in the keeper's view, or a sync read.
    let keeps: Set<string> | undefined;
    const viewerKeeps = () => keeps ??= viewer ? enterprisesKeptBy(db, viewer) : new Set<string>();
    if (!byId && !filter?.updatedAfter && !filter?.sync) {
        // The author's own read, or a keeper's asked for as the enterprise's (asKeeper); a keeper's plain read is a member's.
        const selfView = (!!filter?.authorPubkey && filter.authorPubkey === viewer)
            || (!!filter?.asKeeper && readsAsAuthor(db, viewer, filter?.authorPubkey, viewerKeeps));
        if (!filter?.includeInactive) {
            where += selfView
                ? " AND p.active = 1 AND (p.status IN ('active', 'pending', 'paused') OR (p.type = 'poll' AND p.status = 'completed'))"
                : " AND p.active = 1 AND (p.status IN ('active', 'pending') OR (p.type = 'poll' AND p.status = 'completed'))";
        }
        // Events drop off the feed and map when they end — a filter, not a sweep (§2.2).
        where += " AND NOT (p.type = 'event' AND p.event_end_at IS NOT NULL AND p.event_end_at <= ?)";
        params.push(new Date().toISOString());
        if (!filter?.authorPubkey) {
            where += ` AND (${UNNAMED_COPY_SQL} OR (${NOT_ON_HOLIDAY_SQL} AND ${ENTERPRISE_ON_BOARD_SQL}))`;
        } else if (!selfView && !filter?.includeInactive) {
            where += ` AND ${ENTERPRISE_ON_BOARD_SQL}`;
        }
    } else if (filter?.updatedAfter || filter?.sync) {
        // Include completed/cancelled/deleted states for sync
    } else if (!filter?.includeInactive) {
        // By id, a cancelled event stays readable (to its host and the people going, checked below) until the
        // 30-day scrub marks it completed: the host has to be able to open the page and see it CANCELLED,
        // not just its chat (events §1, "host and attendees can still see it for 30 days").
        // A closed poll taken off the board (a node with retention on archives a poll a week after it closed; apps/server
        // engine/posts.ts archiveEndedPosts) stays readable by id to its author, with its result: the author keeps their own copy.
        if (viewer) {
            where += " AND (p.active = 1 OR (p.type = 'event' AND p.status = 'cancelled' AND p.event_state = 'cancelled')"
                + " OR (p.type = 'poll' AND p.status = 'completed' AND p.author_pubkey = ?))";
            params.push(viewer);
        } else {
            where += " AND (p.active = 1 OR (p.type = 'event' AND p.status = 'cancelled' AND p.event_state = 'cancelled'))";
        }
    }

    if (filter?.id) { where += " AND p.id = ?"; params.push(filter.id); }
    if (filter?.ids) { where += " AND p.id IN (SELECT value FROM json_each(?))"; params.push(JSON.stringify(filter.ids)); }
    if (filter?.type && filter.type !== 'all') { where += " AND p.type = ?"; params.push(filter.type); }
    if (filter?.types && filter.types.length > 0) {
        where += ` AND p.type IN (${filter.types.map(() => '?').join(',')})`;
        params.push(...filter.types);
    }
    if (filter?.excludeEvents) { where += " AND p.type != 'event'"; }
    // Outside the board's own block above, so a read by id, by ids, a sync, a delta, a member's set, a photo heal and the pins
    // all leave it out too (PostFilter.withKnowledge).
    if (!filter?.withKnowledge) { where += " AND p.type != 'knowledge'"; }
    if (filter?.eventOnline) { where += " AND p.type = 'event' AND p.event_online = 1"; }
    if (filter?.upcomingUntil) {
        // Not ended (an event with no end is over once it starts), starting by then, not cancelled (PostFilter.upcomingUntil).
        where += " AND p.type = 'event' AND p.event_start_at IS NOT NULL AND p.event_start_at <= ?"
            + " AND COALESCE(p.event_end_at, p.event_start_at) > ? AND COALESCE(p.event_state, '') != 'cancelled'";
        params.push(filter.upcomingUntil, new Date().toISOString());
    }
    if (filter?.category && filter.category !== 'all') { where += " AND p.category = ?"; params.push(filter.category); }
    if (filter?.status) { where += " AND p.status = ?"; params.push(filter.status); }
    if (filter?.authorPubkey) {
        where += " AND p.author_pubkey = ?"; params.push(filter.authorPubkey);
        // A member's copy shows no author, so one member's listings are the last place it is named as theirs, but for themselves.
        if (filter.viewerPubkey !== filter.authorPubkey) where += ' AND p.shown_from_host IS NULL';
    }
    // #108: beans-only browse. COALESCE so rows predating the column are treated as beans-only
    // rather than vanishing from the filtered view.
    if (filter?.beansOnly) { where += " AND COALESCE(p.cash_also_needed, 0) = 0"; }
    if (filter?.lendable) { where += " AND p.type = 'offer' AND p.lendable = 1"; }
    if (filter?.shopId) { where += " AND p.shop_id = ?"; params.push(filter.shopId); }
    if (filter?.inShop) { where += " AND p.shop_id IS NOT NULL"; }

    // Audience scoping (docs/the-commons.md §9, Item 10)
    // Non-members must NEVER see group-scoped or direct-scoped posts in feeds, map pins, search, or direct queries.
    const viewerIsVisitor = isVisitorKey(db, viewer);
    // What a delta read sends this reader again whatever changed (offBoardPostsToResend).
    let resend = new Set<string>();
    if (filter?.includeAllScopes) {
        // Internal engine lookup bypasses feed scoping
    } else if (filter?.audienceScope === 'public') {
        where += " AND (p.audience_scope IS NULL OR p.audience_scope = 'public')";
    } else if (filter?.audienceScope === 'group') {
        where += " AND p.audience_scope = 'group'";
        if (!viewer) {
            where += " AND 1=0";
        } else {
            where += " AND (p.author_pubkey = ? OR p.target_group_id IN (SELECT group_id FROM group_members WHERE member_pubkey = ? AND status = 'active'))";
            params.push(viewer, viewer);
        }
    } else if (filter?.audienceScope === 'direct') {
        where += " AND p.audience_scope = 'direct'";
        if (!viewer) {
            where += " AND 1=0";
        } else {
            where += " AND (p.author_pubkey = ? OR p.target_pubkey = ? OR p.assigned_to = ?)";
            params.push(viewer, viewer, viewer);
        }
    } else {
        if (!viewer) {
            where += " AND (p.audience_scope IS NULL OR p.audience_scope = 'public')";
        } else {
            where += ` AND (
                (p.audience_scope IS NULL OR p.audience_scope = 'public')
                OR (p.audience_scope = 'group' AND (p.author_pubkey = ? OR p.target_group_id IN (SELECT group_id FROM group_members WHERE member_pubkey = ? AND status = 'active')))
                OR (p.audience_scope = 'direct' AND (p.author_pubkey = ? OR p.target_pubkey = ? OR p.assigned_to = ?))
            )`;
            params.push(viewer, viewer, viewer, viewer, viewer);
        }
    }

    if (filter?.targetGroupId) {
        where += " AND p.target_group_id = ?";
        params.push(filter.targetGroupId);
    }
    if (filter?.assignedTo) {
        where += " AND p.assigned_to = ?";
        params.push(filter.assignedTo);
    }

    // Hidden by reports (global profile, G3): out of every listing, search, map read and read by id for everyone
    // but its author and the moderators. A sync read keeps the row, as a removal (hiddenAsRemoved), so a phone that
    // already holds the post drops it at its next sync.
    const hiddenFromViewer = !filter?.includeAllScopes && !filter?.includeHidden;
    const syncRead = !!(filter?.updatedAfter || filter?.sync);
    if (hiddenFromViewer && !syncRead) {
        if (viewer) {
            where += " AND (p.hidden_by_reports_at IS NULL OR p.author_pubkey = ?)";
            params.push(viewer);
        } else {
            where += " AND p.hidden_by_reports_at IS NULL";
        }
    }

    // The words, the tags (PostFilter.tags) and the typed tags (PostFilter.free), a listing any of them finds read: one
    // condition, held to a search's rules below.
    const asked = [searchCondition(filter?.query), tagCondition(filter?.tags), freeTagCondition(filter?.free)].filter(c => c !== null);
    const search = asked.length > 1
        ? { sql: `(${asked.map(c => c.sql).join(' OR ')})`, params: asked.flatMap(c => c.params) }
        : asked[0];
    if (search) {
        where += ` AND ${search.sql}`;
        params.push(...search.params);
        // Goods search isolation: searching marketplace keywords must not return polls unless explicitly asked
        if (filter?.type !== 'poll') {
            where += " AND p.type != 'poll'";
        }
        // A search leaves out the listings of the authors the reader blocked on the web (member_blocks), as their nearby
        // set does (#1781): the web and Home would show them otherwise. The phone keeps its own list on the device and
        // hides those itself; it never writes member_blocks, so for a phone-only member this leaves out nothing (#1808
        // review, finding 6). A read for nobody in particular has no list. A copy stays (UNNAMED_COPY_SQL).
        const blocked = viewer && !filter?.includeAllScopes ? authorsBlockedBy(db, viewer) : [];
        if (blocked.length > 0) {
            where += NOT_BLOCKED_SQL;
            params.push(JSON.stringify(blocked));
        }
    }

    if (filter?.updatedAfter) {
        // Changed since then, or its author's standing did. Whether the board shows an author's listings (holiday, a
        // paused or winding-up enterprise) is on the author's row, not the listing's, so a delta by the listing alone
        // never told a phone to take them off or put them back. members.board_standing_changed_at moves for exactly
        // that: the members_touch_board_standing trigger for `paused` and `status`, setHolidayMode for holiday, and
        // keepersChanged for a keeper who comes or goes while an enterprise is off the board (whose phone then reads its
        // listings differently). Not members.updated_at, which about forty columns move (a bio, a contact, a
        // moderator's mute…): any delta reader, unsigned included, could learn when one of those changed for any
        // author with listings. Searched on idx_members_board_standing_changed_at. Local authors only (origin_node IS
        // NULL), which is every author whose standing is kept here, and keeps this half on
        // idx_posts_author_created_local: with DELTA_ORDER both halves are then an index search (MULTI-INDEX OR).
        // Without it the planner reads every post (measured on 20,000 posts: 3 ms a read, against 0.02 ms).
        // And, for a member, the listings a sync may no longer have the last word on (offBoardPostsToResend): the phone
        // wrote them from a read outside a sync, or its deal heal did. A search of the primary key, so the OR stays a
        // MULTI-INDEX OR. A copy is sent again for neither its author's standing nor their card (UNNAMED_COPY_SQL): it would
        // arrive beside their listings, with no change of its own to explain it.
        where += ` AND (p.updated_at >= ? OR (p.origin_node IS NULL AND NOT ${UNNAMED_COPY_SQL} AND p.author_pubkey IN (SELECT public_key FROM members WHERE board_standing_changed_at >= ?))`;
        params.push(filter.updatedAfter, filter.updatedAfter);
        // A member's set (`authorCardsChanged`): also each listing whose author changed their card since (a new name, a
        // new face), so a phone that keeps no card for its listings' authors gets the new name within a cycle
        // (DESIGN-global-members-by-area §2.1). members.profile_updated_at, which only a card edit moves, and which the
        // member directory already gives every member: nothing a member could not read. On the members row the read already
        // LEFT JOINs (m), so the cost follows the set, not the members whose card changed since the cursor (#1847 review NB1).
        if (filter.authorCardsChanged) {
            where += ` OR (NOT ${UNNAMED_COPY_SQL} AND m.profile_updated_at >= ?)`;
            params.push(filter.updatedAfter);
        } else if (filter.localAuthorCardsChanged) {
            where += ` OR (p.origin_node IS NULL AND NOT ${UNNAMED_COPY_SQL} AND p.author_pubkey IN (SELECT public_key FROM members WHERE profile_updated_at >= ?))`;
            params.push(filter.updatedAfter);
        }
        resend = new Set(viewer ? offBoardPostsToResend(db, viewer, viewerKeeps(), filter.updatedAfter, new Date().toISOString()) : []);
        if (resend.size > 0) {
            where += " OR p.id IN (SELECT value FROM json_each(?))";
            params.push(JSON.stringify([...resend]));
        }
        where += ")";
    }

    const pins = filter?.pinsFirst ? pinsOfRead(db, where, params) : [];
    let rows: any[];
    if (heal) {
        rows = postRowsForHeal(db, where, params, heal, filter);
    } else if (pins.length > 0) {
        rows = postRowsWithPins(pins, where, params, filter!, near
            ? (w, p, f, pinned) => rowsNear(db, pinned ? { lat: near.lat, lng: near.lng } : near, w, p, f)
            : (w, p, f) => preparedShape(db, `${postRowSelect(f)}
        WHERE 1=1${w}${recentOrder(f)}${f.limit ? ' LIMIT ? OFFSET ?' : ''}`).all(...p, ...(f.limit ? [f.limit, f.offset || 0] : [])) as any[]);
    } else if (near) {
        rows = rowsNear(db, near, where, params, filter!);
    } else {
        const page = filter?.syncPage;
        const below = page?.after ? parsePageKey(page.after) : null;
        if (page?.after && !below) throw new Error('Not a page key this node handed out');
        if (below) {
            where += PAGE_BELOW;
            params.push(below[0], below[0], below[1], below[1], below[2]);
        }
        if (page) {
            rows = postRowsForSyncPage(db, where, params, page, filter);
        } else {
            let query = `${postRowSelect(filter)}
        WHERE 1=1${where}${recentOrder(filter)}`;
            if (filter?.limit) {
                query += " LIMIT ? OFFSET ?";
                params.push(filter.limit, filter.offset || 0);
            }
            rows = preparedShape(db, query).all(...params) as any[];
        }
    }
    const postIds = rows.map(r => r.id);

    const photos = selectInChunks(db, postIds, ph => `SELECT post_id, order_num, updated_at FROM post_photos WHERE post_id IN (${ph})`);

    const photosByPost = new Map<string, any[]>();
    for (const p of photos as any[]) {
        if (!photosByPost.has(p.post_id)) {
            photosByPost.set(p.post_id, []);
        }
        photosByPost.get(p.post_id)!.push(p);
    }

    // Community Polls: batch fetch votes for all poll rows. Every reader gets the counts; only a member
    // (`includeVoters`) gets who voted for what, below.
    const pollRows = rows.filter(r => r.type === 'poll');
    const pollVotesByPost = new Map<string, any[]>();
    if (pollRows.length > 0) {
        try {
            const pollIds = pollRows.map(r => r.id);
            const votes = selectInChunks(db, pollIds, ph => `
                SELECT pv.post_id, pv.voter_pubkey, pv.option_id, pv.created_at, m.callsign as voter_callsign
                FROM poll_votes pv
                LEFT JOIN members m ON pv.voter_pubkey = m.public_key
                WHERE pv.post_id IN (${ph})
                ORDER BY pv.created_at ASC
            `);
            for (const v of votes as any[]) {
                if (!pollVotesByPost.has(v.post_id)) {
                    pollVotesByPost.set(v.post_id, []);
                }
                pollVotesByPost.get(v.post_id)!.push(v);
            }
        } catch {
            // Safe fallback if poll_votes table does not exist in testing handle
        }
    }
    // A sealed poll's counts (@beanpool/core pollIsSealed): its poll_votes rows say only that someone answered, so what was
    // answered is counted from poll_answers, which names nobody. Only the counts are read here: the words never leave by
    // this read, for any reader (apps/server engine/poll-other.ts is their one way out).
    const sealedCounts = new Map<string, Map<string, number>>();
    const sealedRows = pollRows.filter(r => pollIsSealed(pollOptionsOf(r), r.poll_open_vote));
    if (sealedRows.length > 0) {
        try {
            const counts = selectInChunks(db, sealedRows.map(r => r.id), ph => `
                SELECT post_id, option_id, COUNT(*) AS c FROM poll_answers WHERE post_id IN (${ph}) GROUP BY post_id, option_id
            `);
            for (const c of counts as any[]) {
                if (!sealedCounts.has(c.post_id)) sealedCounts.set(c.post_id, new Map());
                sealedCounts.get(c.post_id)!.set(c.option_id, c.c);
            }
        } catch {
            // Table absent on an older test handle
        }
    }
    // Where the votes on the public board's closed anonymous polls came from, where the node says
    // (configurePollVoteOrigins, pollOriginsMayShow). A failure reads as a node that doesn't say: the counts themselves
    // never depend on it.
    const originsNowIso = new Date().toISOString();
    const mayShowOrigins = (r: any) => onPublicBoard(r.audience_scope) && pollOriginsMayShow(r, originsNowIso);
    let originsByPost: Map<string, Map<string, number>> | null = null;
    const publicPollIds = pollRows.filter(mayShowOrigins).map(r => r.id as string);
    if (pollVoteOrigins && publicPollIds.length > 0) {
        try { originsByPost = pollVoteOrigins(db, publicPollIds); } catch { originsByPost = null; }
    }

    // #143 step 4. `reachPeers` names WHICH NEIGHBOURING COMMUNITIES a member singled out, and that is the
    // poster's business, not the board's — in a community small enough to know everyone, "she offers this to
    // Gippsland but not to Castlemaine" is socially loaded in a way the listing itself is not. This board is
    // a public HTTPS read by design, so it went to anyone who asked, including the peers not named.
    //
    // Dropped rather than emptied: `reachPeers: []` would read as "named nobody", which is a different and
    // false statement, and an edit form loading that would silently clear the poster's real choice.
    //
    // `reach` itself stays. It is a property of the listing rather than a fact about third parties, and the
    // cached copy a peer stores needs to be 'local' for loop prevention to hold.
    // Events: batch fetch RSVPs for all event rows, as for poll votes above.
    const eventRows = rows.filter(r => r.type === 'event');
    const rsvpsByPost = new Map<string, any[]>();
    if (eventRows.length > 0) {
        try {
            const rsvps = selectInChunks(db, eventRows.map(r => r.id), ph => `
                SELECT er.post_id, er.member_pubkey, er.status, er.updated_at, er.occurrence_at, er.let_in_at, m.callsign as member_callsign
                FROM event_rsvps er
                LEFT JOIN members m ON er.member_pubkey = m.public_key
                WHERE er.post_id IN (${ph})
                ORDER BY er.updated_at ASC
            `);
            for (const v of rsvps as any[]) {
                if (!rsvpsByPost.has(v.post_id)) rsvpsByPost.set(v.post_id, []);
                rsvpsByPost.get(v.post_id)!.push(v);
            }
        } catch {
            // Table absent on an older schema
        }
    }

    // A sync read gives the listings the board leaves out for their author's sake as paused (ON_HOLIDAY_SQL), so a
    // phone drops them from its Market and map at the sync that brings them, and puts them back when the author's
    // standing next changes (the delta above). Not to the author, whose own listings the node shows them as they are,
    // nor to a keeper of the enterprise, whose phone counts its listings as their own (enterprisesKeptBy), nor to a
    // member with an open deal on one, whose phone finds the deal by its listing. A page of Local knowledge goes by the
    // account half alone (NOT_ON_HOLIDAY_SQL): its writer's holiday never sends it as paused.
    const offBy = syncRead ? authorsOffBoardBy(db, [...new Set(rows.map(r => r.author_pubkey as string))]) : null;
    const offBoard = offBy ? new Set([...offBy.holiday, ...offBy.account]) : new Set<string>();
    const authorOffFor = (r: { type: string; author_pubkey: string }): boolean => (r.type === 'knowledge' ? offBy?.account : offBoard)?.has(r.author_pubkey) ?? false;
    const viewerDeals = offBoard.size > 0 && viewer ? postsInOpenDealWith(db, viewer) : new Set<string>();
    const kept = offBoard.size > 0 ? viewerKeeps() : new Set<string>();

    const nowIso = new Date().toISOString();
    const nowMs = Date.now();
    const out: MarketplacePost[] = [];
    // The author's trust profile was worked out again for each of their posts on the page (load model 2026-10-05: 6.3% of
    // the node's CPU, the market and Home's market card). The read runs at one database state, so once an author is the same.
    const tierByAuthor = new Map<string, number>();
    for (const r of rows) {
        const post = rowToPost(db, r, photosByPost, !!filter?.guest, tierByAuthor, !!filter?.withoutTier);
        if (hiddenFromViewer && r.hidden_by_reports_at && r.author_pubkey !== viewer) {
            // Only a sync read gets this far with a hidden post it may not see (the SQL above left it out otherwise).
            // A removal says nothing of where the post was, so it carries no distance either.
            const removal = hiddenAsRemoved(post);
            if (resend.has(r.id)) removal.resentAt = nowIso;
            out.push(removal);
            continue;
        }
        if (post.authorPublicKey !== viewer
            && !(post.reach === 'peers' && Array.isArray(post.reachPeers) && post.reachPeers.length > 0
                && viewer && !viewerIsVisitor && !filter?.guest && viewerKeeps().has(post.authorPublicKey))) {
            delete post.reachPeers;
        }
        // What made it (an owner's AI assistant, apps/server agent/owner-posts.ts), on its author's own read only, or a keeper's
        // of the enterprise that wrote it (design S2 §2.8: "via assistant" on their own listing): never to another reader.
        if (typeof r.created_via === 'string' && r.created_via && viewer && !viewerIsVisitor && !filter?.guest
            && (r.author_pubkey === viewer || viewerKeeps().has(r.author_pubkey))) {
            post.createdVia = r.created_via;
        }
        // A neighbourhood read's post that isn't the reader's to have exactly (exactPlacesFor).
        const toNeighbourhood = !filter?.coarse && !!filter?.neighbourhood && !placeIsExact(exactPlacesOf(db, filter), r);
        if (filter?.coarse) {
            // The area, never the place: the rounding the query measured from (geo.ts area_km).
            post.lat = typeof r.lat === 'number' ? roundToArea(r.lat) : r.lat;
            post.lng = typeof r.lng === 'number' ? roundToArea(r.lng) : r.lng;
        } else if (toNeighbourhood) {
            // The neighbourhood, never the place: the rounding the query measured from (geo.ts neighbourhood_km). Half a
            // place is no place (placeForOthers).
            const shown = placeForOthers(r.lat, r.lng);
            if (shown) {
                post.lat = shown.lat as number;
                post.lng = shown.lng as number;
            }
        }
        if (near) {
            post.distanceKm = typeof r.distance_km !== 'number' ? null
                : filter?.coarse || toNeighbourhood ? Math.round(r.distance_km) : Math.round(r.distance_km * 10) / 10;
        }

        if (post.type === 'event') {
            // Only the RSVPs for the date the event has now count (DESIGN-event-times §8): a repeating event's next date
            // starts at nobody going, and a regular's RSVP for last week is theirs alone to read.
            const allRsvps = rsvpsByPost.get(post.id) || [];
            const rsvps = allRsvps.filter(v => rsvpIsCurrent(v.occurrence_at, r.event_start_at));
            const myStale = viewer && !viewerIsVisitor
                ? allRsvps.find(v => v.member_pubkey === viewer && !rsvpIsCurrent(v.occurrence_at, r.event_start_at))
                : undefined;
            // ⚡ Bolt: single-pass RSVP loop to compute going/interested counts and locate viewer's RSVP without extra .find() array scan
            let goingCount = 0;
            let interestedCount = 0;
            let mine: any | undefined;
            for (const v of rsvps) {
                if (v.status === 'going') goingCount++;
                else if (v.status === 'interested') interestedCount++;
                if (viewer && v.member_pubkey === viewer) mine = v;
            }
            // A visitor's row reads an event as a key with no row does, whatever it hosts or is Going to from before visitors
            // were refused both: no note, nobody's RSVP (the server's canReadEventThread, for the chat).
            const host = !viewerIsVisitor && isEventHost(db, r, viewer);
            // Going for any of a series' dates: the note and the link are the series', like its chat, until the prune (§8).
            const going = !viewerIsVisitor && (mine?.status === 'going' || myStale?.status === 'going');
            // An ended event is readable by id to its host and Going only, and to nobody once the 30-day
            // window has passed. Internal lookups (includeAllScopes) and sync are not reader views.
            // A cancelled event read by id follows the same rule: host and Going only.
            const endMs = r.event_end_at ? Date.parse(r.event_end_at) : NaN;
            const readerView = byId && !filter!.includeAllScopes && !filter!.sync && !filter!.updatedAfter;
            if (readerView && endMs <= nowMs) {
                if ((!host && !going) || nowMs - endMs > EVENT_READABLE_AFTER_END_MS) continue;
            }
            if (readerView && !r.active && !host && !going) continue;
            // An off-board host's event, read for this reader as it is: their phone writes it into its cache as it is,
            // so their deltas send it again, as paused, for a while (noteEventReadOutsideSync). Only for a key with a
            // member row here, so a key that merely signs can't fill what the node keeps. A copy is never off the board.
            if (readerView && viewer && r.author_pubkey !== viewer && !isUnnamedCopy(r) && onBoardByStatus(post)
                && authorsOffBoard(db, [r.author_pubkey]).has(r.author_pubkey) && !viewerKeeps().has(r.author_pubkey)
                && db.prepare('SELECT 1 FROM members WHERE public_key = ?').get(viewer)) {
                noteEventReadOutsideSync(db, viewer, post.id, nowMs);
            }
            post.goingCount = goingCount;
            post.interestedCount = interestedCount;
            post.myRsvp = (mine?.status as EventRsvpStatus | undefined) ?? null;
            if (myStale) post.myLastRsvp = { status: myStale.status as EventRsvpStatus, occurrenceAt: myStale.occurrence_at };
            if (filter?.id && post.eventRepeat && post.eventTz && post.eventStartLocal) {
                const walk = {
                    rule: post.eventRepeat, anchorDate: post.eventStartLocal.slice(0, 10), tz: post.eventTz,
                    skips: post.eventRepeatSkips, until: post.eventRepeatUntil ?? null,
                };
                // A cancelled date the series has passed but which hasn't ended comes first: its host can bring it back.
                post.eventNextDates = [...restorableBefore(walk, EVENT_NEXT_DATES, nowIso), ...upcoming(walk, EVENT_NEXT_DATES, nowIso)]
                    .map(o => ({ date: o.date, startLocal: o.startLocal, startAt: o.startAt, endAt: o.endAt, cancelled: o.skipped }));
            }
            // Where the host lets people in, Going alone opens nothing: the note waits for the host (mayReadEventPrivate).
            // On a repeating event that is the viewer's one RSVP row, for this date or an earlier one (`going` above): a
            // regular let in once stays let in, and one never let in waits, whichever date they said Going to.
            const letsIn = r.event_host_lets_in === 1;
            if (letsIn && !viewerIsVisitor) post.myLetIn = mine ? !!mine.let_in_at : null;
            const privateOpen = eventPrivateOpenTo(host, viewerIsVisitor ? undefined : (mine ?? myStale), letsIn);
            if (privateOpen && r.event_private_note) post.eventPrivateNote = r.event_private_note;
            // The join link goes by the note's rule, and nowhere else (DESIGN-event-times §9): where the host lets people
            // in, it too waits for them.
            if (privateOpen && r.event_link) post.eventLink = r.event_link;
            if (host) {
                post.eventRsvps = rsvps.map((v: any) => ({
                    memberPubkey: v.member_pubkey,
                    memberCallsign: v.member_callsign || undefined,
                    status: v.status,
                    updatedAt: v.updated_at,
                    ...(letsIn ? { letInAt: v.let_in_at ?? null } : {}),
                }));
            }
        }

        if (post.type === 'poll') {
            // Check auto-close if expired (projected in memory; DB writes handled in write paths/hygiene)
            if (post.pollClosesAt && post.pollClosesAt <= nowIso && post.status === 'active') {
                post.status = 'completed';
            }
            const votes = pollVotesByPost.get(post.id) || [];
            const sealed = pollIsSealed(post.pollOptions, post.pollOpenVote);
            const voteCounts = sealed ? (sealedCounts.get(post.id) ?? new Map<string, number>()) : new Map<string, number>();
            let totalVotes = sealed ? 0 : votes.length;
            if (sealed) for (const c of voteCounts.values()) totalVotes += c;
            post.totalVotes = totalVotes;
            let userVotedOptionId: string | undefined;
            for (const v of votes) {
                if (sealed) {
                    if (viewer && v.voter_pubkey === viewer) post.pollAnswered = true;
                    continue;
                }
                voteCounts.set(v.option_id, (voteCounts.get(v.option_id) || 0) + 1);
                if (viewer && v.voter_pubkey === viewer) {
                    userVotedOptionId = v.option_id;
                }
            }
            post.userVotedOptionId = userVotedOptionId;
            // Where its votes came from, once an anonymous poll has closed (pollOriginsMayShow): the total, and each
            // option's share only when both sides are big enough to say nobody's choice (POLL_ORIGINS_SPLIT_MIN). A vote
            // for an option since edited away counts in the total, as it does in `totalVotes`. Read from the row as stored,
            // before anything below shows it paused for its author's sake.
            const origins = originsByPost && mayShowOrigins(r) ? (originsByPost.get(post.id) ?? new Map<string, number>()) : null;
            let split = false;
            if (origins) {
                let fromNew = 0;
                for (const c of origins.values()) fromNew += c;
                const rest = totalVotes - fromNew;
                post.pollNewOrWordsVotes = fromNew;
                // A sealed poll's stamps sit on the ballots, which say nothing of how anyone answered: a total, and no split.
                split = !sealed && fromNew >= POLL_ORIGINS_SPLIT_MIN && (rest === 0 || rest >= POLL_ORIGINS_SPLIT_MIN);
            }
            if (post.pollOptions) {
                post.pollOptions = post.pollOptions.map((stored: any) => {
                    // Read afresh every time: a copy that stored one (a standby's, an app's) never speaks for now.
                    const { newOrWordsVotes: _stored, ...opt } = stored;
                    const count = voteCounts.get(opt.id) || 0;
                    const percentage = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                    return split ? { ...opt, votes: count, percentage, newOrWordsVotes: origins!.get(opt.id) ?? 0 } : { ...opt, votes: count, percentage };
                });
            }
            // Only an open vote names its voters, and only to a member (includeVoters). An anonymous poll names nobody,
            // to anyone: its author, a moderator and the voters themselves included.
            if (filter?.includeVoters && post.pollOpenVote === true) {
                post.pollVotes = votes.map((v: any) => ({
                    voterPubkey: v.voter_pubkey,
                    voterCallsign: v.voter_callsign || 'Anonymous',
                    optionId: v.option_id,
                    createdAt: v.created_at
                }));
            }
        }

        if (!isUnnamedCopy(r) && authorOffFor(r) && r.author_pubkey !== viewer && !kept.has(r.author_pubkey) && r.accepted_by !== viewer
            && !viewerDeals.has(r.id) && onBoardByStatus(post)) {
            post.status = 'paused';
        }
        if (resend.has(r.id)) post.resentAt = nowIso;

        out.push(post);
    }
    return out;
}

/**
 * The post without who voted for what (`pollVotes`), for a reader or a socket that is not a member of this node. The
 * counts stay. Any other post comes back as it was.
 */
export function withoutPollVoters(post: MarketplacePost): MarketplacePost {
    if (!('pollVotes' in post)) return post;
    const { pollVotes: _voters, ...rest } = post;
    return rest;
}

/**
 * The post without who took it (`acceptedBy`, `acceptedByCallsign`) or the deal it is in (`pendingTransactionId`), for a
 * reader or a socket that is neither its author nor the member who took it. Balances and trades are private (Marty,
 * 2026-09-28): a trade shows only its two people. Everyone else still sees that it is spoken for or done (its status and
 * dates), as a visitor does (guestPost). Any post nobody has taken comes back as it was.
 */
export function withoutTradeParty(post: MarketplacePost): MarketplacePost {
    if (!('acceptedBy' in post) && !('acceptedByCallsign' in post) && !('pendingTransactionId' in post)) return post;
    const { acceptedBy: _by, acceptedByCallsign: _byName, pendingTransactionId: _deal, ...rest } = post;
    return rest;
}

/** Whether `reader` is one of a post's trade's two people: its author, or the member who took it. */
export function isTradeParty(post: Pick<MarketplacePost, 'authorPublicKey' | 'acceptedBy'>, reader: string | null | undefined): boolean {
    return !!reader && (reader === post.authorPublicKey || (!!post.acceptedBy && reader === post.acceptedBy));
}

/**
 * The author every post names to a visitor (guestPost): one constant, never a per-post token, which would link one
 * person's listings together. Not empty, so an app that writes it into a NOT NULL column (the phone's local posts
 * table) still can. The phone knows it (apps/native utils/posts-view.ts HIDDEN_AUTHOR) and opens no profile for it.
 */
export const HIDDEN_AUTHOR = 'hidden';

/** What a visitor gets of each field: the field as it is, nothing, or a neutral value in its place. */
type GuestRule<K extends keyof MarketplacePost> = 'keep' | 'drop' | ((post: MarketplacePost) => MarketplacePost[K]);

/**
 * Every field of a post, and what a visitor gets of it (guestPost). The type names every field, so a field added to
 * MarketplacePost doesn't compile until it is decided here, and a field this table doesn't know never reaches a visitor.
 * The listing stays: what it is, its words, photos, price text, dates, counts, and its area. The people go: who posted it
 * (key, name, face, standing), who took it and when, who voted, who is going, who it was for, and where exactly.
 */
const GUEST_FIELDS: { readonly [K in keyof MarketplacePost]-?: GuestRule<K> } = {
    id: 'keep', type: 'keep', category: 'keep', title: 'keep', description: 'keep', price_c: 'keep', priceType: 'keep',
    createdAt: 'keep', updatedAt: 'keep', active: 'keep',
    // 'pending' stays: "spoken for", without saying by whom.
    status: 'keep',
    repeatable: 'keep', cashAlsoNeeded: 'keep', photos: 'keep', originNode: 'keep', reach: 'keep', audienceScope: 'keep',
    // Where each photo's crop sits on a card: part of the photo, as the photo is.
    photoFocus: 'keep',
    // A copy says it is one, where from when the directory says so, and its price at home in words. The stored host is never a
    // reader's.
    shownCopy: 'keep', shownFrom: 'keep', shownPrice: 'keep', shownFromHost: 'drop', shownFromPostId: 'drop', takesQuestions: 'drop',
    // Why its author's copy has no from-line: theirs, never a reader's (apps/server engine/event-copy.ts readOfCopy).
    shownNameOff: 'drop',
    // A lendable Offer's own words, as its price and description are. When it is due back is dropped below, with when it
    // was taken.
    lendable: 'keep', lendMaxDays: 'keep', lendTerms: 'keep', replacementValue: 'keep',
    // How many are left and the price for all of them, as its price is: what the listing offers, not who took any.
    unitsLeft: 'keep', lot: 'keep',
    // The shop it is in: a visitor sees a shop's card, its kind and its counts, and never its name or owner
    // (DESIGN-shops-and-tools-fable.md §4, §9.4; apps/server routes/shops.ts). So the id links the listings its owner
    // put in the one front window, as the shop card does, and no others: their listings outside it stay apart.
    shopId: 'keep',
    // Public with the listing, as its category is (DESIGN-owner-seeding-tags-fable.md §4.9;
    // DESIGN-tags-free-entry-fable.md §5, which refuses a contact in a typed tag for this reason).
    tags: 'keep', freeTags: 'keep',
    // Which of a shop's Offers its keepers featured, and when: the shopfront's, a members' page (round 3 §5), so not a
    // visitor's. The listing itself stays.
    featuredAt: 'drop',
    // A community's choice, shown to everyone who can see the post (DESIGN-pinning-fable.md §2.7): two times and no person.
    pinnedUntil: 'keep', pinnedAt: 'keep',
    // What made it (an owner's assistant): the moderators' and the standby copy's, never a visitor's.
    createdVia: 'drop',
    pollOptions: 'keep', pollClosesAt: 'keep', pollOpenVote: 'keep', totalVotes: 'keep', pollNewOrWordsVotes: 'keep',
    eventStartAt: 'keep', eventEndAt: 'keep', eventState: 'keep', goingCount: 'keep', interestedCount: 'keep',
    // That the host lets people in is what a visitor needs to know before they join to go; who was let in is not.
    eventHostLetsIn: 'keep',
    // The clock, its zone (the label is read from it) and online: what the time means, not who or where exactly.
    eventStartLocal: 'keep', eventEndLocal: 'keep', eventTz: 'keep', eventOnline: 'keep',
    // When it repeats, and which dates are off: what the event is, not who goes.
    eventRepeat: 'keep', eventRepeatUntil: 'keep', eventRepeatSkips: 'keep', eventNextDates: 'keep',
    // Neutral, not absent, so an app written against the member's shape meets no `undefined`: each falls back to its
    // "nobody" (an empty name reads as Anonymous / Unknown in both apps).
    authorPublicKey: () => HIDDEN_AUTHOR,
    authorCallsign: () => '',
    acceptedByCallsign: () => '',
    authorAvatarUrl: () => null,
    authorBannerUrl: 'drop',
    authorEnergyCycled: () => 0,
    authorFoundingNeeded: () => false,
    // The area, and a whole-km distance from it. A read made with `coarse` has both already; rounding again changes
    // nothing there, and keeps a read that forgot it from sending the place.
    lat: p => typeof p.lat === 'number' ? roundToArea(p.lat) : p.lat,
    lng: p => typeof p.lng === 'number' ? roundToArea(p.lng) : p.lng,
    distanceKm: p => typeof p.distanceKm === 'number' ? Math.round(p.distanceKm) : p.distanceKm,
    // The trade, the keeper behind an enterprise's post, the voters, the reader's own vote and RSVP, the host's lists and
    // note, the peers named, who a direct or group post was for, the typed place (often an address), and moderation.
    acceptedBy: 'drop', acceptedAt: 'drop', pendingTransactionId: 'drop', completedAt: 'drop', createdBy: 'drop', lendBackAround: 'drop',
    pollVotes: 'drop', userVotedOptionId: 'drop', pollAnswered: 'drop', myRsvp: 'drop', myLastRsvp: 'drop', eventRsvps: 'drop', eventPrivateNote: 'drop', eventLink: 'drop', myLetIn: 'drop',
    reachPeers: 'drop', targetPubkey: 'drop', assignedTo: 'drop', targetGroupId: 'drop', targetGroupName: 'drop',
    eventPlaceName: 'drop', hiddenByReportsAt: 'drop', removedByModeratorAt: 'drop',
    // A member's own delta only: a visitor's read is for nobody in particular and never has it.
    resentAt: 'drop',
    // The replication export's only: no read sends it.
    searchKeywords: 'drop', knowledgeColumns: 'drop',
    // Local knowledge never reaches a visitor in v1 (DESIGN-local-knowledge-fable.md §2.3); a read that met one sends none.
    knowledge: 'drop',
};

/**
 * A post as a visitor sees it on a node that shows them the listings but not the people (the global profile's
 * `guestListingsOnly`, apps/server routes/marketplace.ts): the listing and its rough area, and nobody. Every field is
 * decided in GUEST_FIELDS; a field only replaced where the post has it, so a removal stays a removal. Read the post
 * with `coarse` first: this rounds the place too, but only the query can make the order and the radius the area's.
 */
export function guestPost(post: MarketplacePost): MarketplacePost {
    const out: Record<string, unknown> = {};
    for (const [field, rule] of Object.entries(GUEST_FIELDS) as Array<[keyof MarketplacePost, GuestRule<keyof MarketplacePost>]>) {
        if (!(field in post) || rule === 'drop') continue;
        out[field] = rule === 'keep' ? post[field] : rule(post);
    }
    return out as unknown as MarketplacePost;
}

/**
 * The copy of a post that may go to every socket. `new_post` / `post_updated` broadcasts are not addressed
 * to the viewer the post was read for, so the viewer-only fields come off first: an event's note and join link, RSVP list
 * and the reader's own RSVP, and — for every type — `reachPeers`, which `getPosts` gives to the author alone.
 * These posts are read for the author (or the voter, for a poll vote), and the apps now keep what the feed
 * sends them (@beanpool/core `livePostChange`). So the reader's own poll vote (`userVotedOptionId`) comes off too: sent
 * with a vote's `post_updated`, it told every socket what the voter just chose, on an anonymous poll as on any.
 */
export function publicBroadcastPost(post: MarketplacePost): MarketplacePost {
    // What made it is its author's own read only (getPosts): never every socket's.
    const { reachPeers: _peers, userVotedOptionId: _ownVote, pollAnswered: _ownAnswer, createdVia: _via, ...shared } = post;
    if (shared.type !== 'event') return shared;
    const { eventPrivateNote: _note, eventLink: _link, eventRsvps: _rsvps, myRsvp: _mine, myLastRsvp: _last, myLetIn: _letIn, ...rest } = shared;
    return rest;
}

export function getActivePostCount(db: Db): number {
    // Local knowledge is no listing (DESIGN-local-knowledge-fable.md §1 row 24): a community seeded with 100 pages has 12 Offers.
    const row = db.prepare("SELECT COUNT(*) as c FROM posts WHERE active = 1 AND status = 'active' AND type != 'knowledge' AND (audience_scope IS NULL OR audience_scope = 'public') AND hidden_by_reports_at IS NULL").get() as any;
    return row?.c || 0;
}

