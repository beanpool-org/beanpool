/**
 * Home, the screen that isn't the Market (scratch/global-node/DESIGN-home-dashboard-fable.md, slices H0 and H0b): the
 * whole screen as one answer, assembled in-process from the reads each card's own screen already makes, for GET
 * /api/home (routes/home.ts).
 *
 * ## The cards
 *
 * HOME_CARD_IDS is the catalogue (§3.1), in the default order. A card with nothing to say is left out of the answer
 * rather than sent empty ("cards with nothing to say take no space"), so the shown-when rules that need the node's data
 * are applied here; the ones that need only the member's own layout (a dismissal, a hidden card) are the app's. Two
 * cards carry no data of their own: `interests` is drawn from `me.interests`, and `invite` from `features.invites` and
 * `me.firstOffer` (§3.1 "after the first Offer"). `me.firstOffer` is in every answer to a reader with their own cards,
 * whatever the layout hides: `steps` can be hidden, and a hidden card isn't built, so its own `firstOffer` can't decide it.
 *
 * ## Who gets what
 *
 * Nothing here is anything the reader couldn't already read from the card's own screen, and each card is computed for
 * the verified signer only (never a key from the query):
 *   - the reader's OWN cards (`needs`, `safety`, `steps`, `deals`, `enterprise`, `shop`, `groups`, `chat`, `beans`, `notices`, and
 *     `me` and `layout`): for a key that passes the read gate (passesReadGate: a member, a suspended one included, as for
 *     their own messages, trades and Beans). Each is about the signer and nobody else: no other member's balance, deal,
 *     notice or vote is ever read for it (privacy-defaults-2026-09-28).
 *   - the COMMUNITY's cards, what other members post and do (`events`, `market`, `asked`, `decide`, `joined`, `pulse`): for a
 *     reader who reads as a member (readsAsMember). A suspended or disabled member, while that lasts, and everyone else
 *     get the visitors' subset where the node has one, and nothing of these elsewhere. Such a member's `me` says so
 *     (`standing: 'suspended'`), and they never get `welcome`: that is the visitors' Join card (§3.2 (c), §5.3), and
 *     a suspended member invited to join would be invited to open a second account while the first is suspended.
 *   - the visitors' subset (§5.3), on a node that shows visitors the listings and not the people (`guestListingsOnly`, the
 *     global profile): `find`, `market` and `events` in the listings' visitors' view (guestPost: nobody in them, each place
 *     its rough area), and `community` (counts). No Pulse, no `joined`, nothing of the reader's own unless they pass the
 *     gate, and `welcome: true` for a reader with no account here (no `me`).
 *   - `community`: anyone who is answered at all. Its counts are community totals, public by rule.
 *
 * ## Money (H0b, W3)
 *
 * `beans` is the signer's own balance and their own month on the ledger and nothing else (getBalance(signer),
 * getTransactions(signer)), only where the `beans` switch is on; `deals` and the needs line for a deal are the signer's
 * own marketplace trades, only where `escrow` is on, each row naming its other party (a party of the deal reads it).
 * `enterprise` is drawn only for its keeper (keeperOf), and its book (getEnterpriseLedger: the balance, which is open,
 * #1286, this month's figures and the latest line, whose other party a keeper reads by name, routes/treasury.ts
 * ledgerForReader) only where Beans are on. None is read for anyone the signer names.
 *
 * ## The cards' slices (W3)
 *
 * scratch/global-node/DESIGN-home-wide-and-content-fable.md §2: each card carries one slice, the same facts at every
 * width (the apps draw rows or tiles): up to three deals, Decide rows ("You voted" is the signer's own ballot) and the
 * first open poll's question, each group's last line as the your-chats read gives it to the group's own members (a
 * locked line's bytes only while they are short, LOCKED_LINE_CHARS, `🔒 Message` always), four Pulse items with when
 * each was published, and the community's figures. Nothing new reaches the visitors' subset but the listings count.
 *
 * ## A pinned chat (`chat`, scratch/fable-design/DESIGN-home-chosen-chat-fable.md, slice C1)
 *
 * Up to three chats a member picked, each keyed by its instance id, its chat named in the settings of their own stored
 * layout. Answered only while they are in the chat now, as the chat's own read answers them; anything else is `gone` with
 * no name and no line. Its last three lines come as stored: what the node stores readable as words, a direct message or a
 * locked group line as its bytes for the device to open (the node holds no key and opens nothing; LOCKED_LINE_CHARS
 * bounds them as it does a group's last line). What the node learns is which chats are pinned, nothing it didn't serve
 * already on GET /api/messages/:id.
 *
 * ## Cost
 *
 * `cards=` limits the work: only the cards asked for are computed (a hidden Pulse runs no Pulse query), and each read has
 * a limit. `homeCardBuilds` counts each card's assembly, for the suite to prove it. "Coming up" reads the soonest few
 * events in start order (PostFilter.upcomingUntil, on idx_posts_event_start), never every event on the node.
 *
 * ## Size
 *
 * Every text a member, a feed or a peer sets is cut or left out (`clip`, `bounded`), the category and the Pulse link
 * included, so the answer stays a few kilobytes whatever anyone typed: the default Home under 4 KB gzipped, every card
 * under 8 KB gzipped and 24 KB raw (DESIGN-home-wide-and-content-fable.md §2 "Budget").
 */
import {
    NEAR_COMMUNITY_KM, avatarUrlOf, cardSettings, compareForAsk, copiedPostTags, homeChatPicked, readChatSettings, readDecideSettings, starredFirst,
    readHomeLayout as readFrameLayout, readSearchSettings, searchTermsFor, HOME_DECIDE_ROWS, HOME_FRAME_LIMITS, dealsNeedingMe, standingNeedsLines,
    openDeals as coreOpenDeals, pinLive, PINS_MAX, type HomeCardInstance, type HomeChatCard, type HomeChatLine, type HomeLayoutV2, type HomeSearchSettings,
    type ShopCounts, type TourRecord, HUNDREDTHS_PER_BEAN, knowledgeToCheckLine, wordsFor, decidePollOrder, firstStepsOver, homeCardType, type HomeNodeFacts,
    type HomeLearnCard, clipName, servedName, WAY_BACK_ASKS, forgiveDebtFigures, type ForgiveDebtFigures, DEAL_LINE_FIELDS, DEAL_LINE_TYPES,
    isEscrowAccount, type NodeNeedsLine, askedStillShown,
} from '@beanpool/core';
import { photoFocusAt, type PhotoFocus } from '@beanpool/core';
import { ENTERPRISE_ON_BOARD_SQL, ONE_PASS_MAX_MEASURED, livePinIds, ON_HOLIDAY_SQL, UNNAMED_COPY_SQL, guestPost, haversineKm, type MarketplacePost, type ShownFrom } from '@beanpool/engine';
import { db } from '../db/db.js';
import {
    getMember, getPosts, getBalance, getMarketplaceTransactions, getMarketplaceTransaction, getConversationsByMember, getListedUnreadCounts,
    listYourChats, keeperOf, isVisitorKey, readsAsMember, passesReadGate, getPublicCommunityInfo, getTransactions,
    getEnterpriseLedger, treasuryKeepers, getConversation, getConversationMessages, sharedOffer, type EnterpriseLedgerEntry,
} from '../state-engine.js';
import { LOCKED_PREVIEW, type YourChatLastMessage } from '../engine/your-groups.js';
import { heldFromUnread } from '../engine/dm-requests.js';
import { listBlocks } from '../engine/member-blocks.js';
import { rekeyedFromChains } from '../engine/key-succession.js';
import { pageWithOwnWithheld, withheldConversationOwnedBy } from '../engine/withheld-lines.js';
import { getGroupThreadMessages } from '../engine/group-thread.js';
import { getEnterpriseThreadMessages } from '../engine/enterprise-thread.js';
import { getChatMutesFor } from '../engine/chat-mutes.js';
import { featuresFor, removalDeciderFor } from '../config/features-for.js';
import type { RemovalDecider } from '../config/removal-decider.js';
import { getNodeProfile, getProfileSwitches, type NodeFeatures, type NodeProfile, type ProfileSwitches } from '../config/node-profile.js';
import { getDoor, type Door } from '../config/door.js';
import { getLocalConfig } from '../config/local-config.js';
import { communityPin } from '../config/core-settings.js';
import { readCommunityWelcome } from '../config/community-welcome.js';
import { homeGift, type HomeGift } from '../engine/credit-unlock-tell.js';
import { nodeRoleOf } from '../engine/node-roles.js';
import { getAdminQueue, type AdminQueueItem, type AdminSettingsSection } from '../engine/admin-queue.js';
import { actionableKnockCount, actionableKnocksWaitingDays } from '../engine/knocks.js';
import { inviteAskCount } from '../engine/invite-asks.js';
import { knowledgeDraftCount } from '../engine/knowledge-drafts.js';
import { checksKnowledge, learnHomeRows, showingTo } from '../engine/knowledge.js';
import { listKeptNotices } from '../engine/kept-notices.js';
import { probationRuleSet, probationSummary, type ProbationSummary } from '../engine/probation.js';
import { readMemberArea } from '../engine/member-area.js';
import { getInterests, getInterestsUpdatedAt, getTourRecord, hasKeptWords, hasSawLedger } from '../engine/home-preferences.js';
import { invitedByOf, wayBackOf, type InvitedBy, type WayBack } from '../engine/way-back.js';
import { standbyWritesNothing } from '../config/node-role.js';
import { canReadEventThread, chatHiddenFrom, getEventThreadMessages, isEventThreadExpired, loadEventForThread } from '../engine/event-thread.js';
import { pendingGroupInvites } from '../engine/group-invites.js';
import { publicRepeatPattern } from '../engine/event-series-roll.js';
import { getPulseFeed } from '../engine/pulse-resolver.js';
import { memberShop, shopOf } from '../engine/shops.js';
import { listedCommunityCount } from '../engine/directory-cache.js';
import { decisionsOn, madeWithoutVote, getOpenDecisions, getOwnDecisionVotes, hasCompletedTrade, getVoiceCredits, juryOf, openScopedDecisionsFor, titleForMembers, isBranchVote, removalSubjects } from '../decisions-engine.js';
import { seatedJuror } from '../engine/removal-jury.js';
import { landingCardFor, type LandingCard } from './global-directory.js';
import { keptListingRead, readsListingsAsAnyone } from './home-listings.js';
import { billNeedsLinesFor } from '../engine/bills.js';

/** The catalogue (§3.1), in the default order (§3.1 "Default order"). */
export const HOME_CARD_IDS = [
    'needs', 'safety', 'find', 'steps', 'tips', 'interests', 'deals', 'enterprise', 'events', 'market', 'decide', 'groups',
    'joined', 'pulse', 'beans', 'notices', 'invite', 'community',
] as const;
export type HomeCardId = typeof HOME_CARD_IDS[number];
// `tips` (the Tips card, scratch/home/TIPS-DESIGN-fable.md) is drawn by the apps from their own bundled list and is never
// assembled here (no builder): it is in the catalogue so a layout that hides or moves it is kept.
const CARD_IDS: ReadonlySet<string> = new Set(HOME_CARD_IDS);
export const isHomeCardId = (id: unknown): id is HomeCardId => typeof id === 'string' && CARD_IDS.has(id);
/**
 * The one-of-a-kind cards built when `cards=` names them, whether or not the member's stored layout holds them yet:
 * version 1's catalogue, and the newer ones with no settings, whose id is their type (`shop`, slice S4′). An app that
 * has just added one asks for it before its layout reaches the node; a version-1 app never asks for it, and with no
 * `cards=` it is built only from a version-2 layout that holds it.
 */
const BUILT_WHEN_ASKED: ReadonlySet<string> = new Set([...HOME_CARD_IDS, 'shop', 'asked', 'learn']);

/** Cards a member can't hide (§4.1): `needs` costs them something if missed, `community` holds "Arrange". `find` too, for its first 30 days on the global node. */
const UNHIDEABLE: ReadonlySet<string> = new Set(['needs', 'community']);
const FIND_PINNED_DAYS = 30;

/** The cards a visitor's Home is made of (§5.3). */
export const VISITOR_CARDS: ReadonlySet<string> = new Set(['find', 'market', 'events', 'community']);

/** Each card's assembly, counted: the suite proves `cards=` skips the work of a card not asked for. */
export const homeCardBuilds: Record<string, number> = {};
const built = (type: string) => { homeCardBuilds[type] = (homeCardBuilds[type] ?? 0) + 1; };

const DAY_MS = 86_400_000;
/** How far back the Market and Pulse cards look (§3.1), and how far ahead "Coming up". */
const MARKET_DAYS = 14;
const EVENT_DAYS = 14;
const JOINED_DAYS = 7;
const PULSE_DAYS = 7;
/** How many of each a card shows (§3.1, §5.1). */
const MARKET_ITEMS = 4;
const VISITOR_MARKET_ITEMS = 3;
const EVENT_ITEMS = 3;
const GROUP_ITEMS = 3;
const JOINED_NAMES = 4;
/** Three Pulse items (DESIGN-pulse-home-fable.md §3.5, P0: four since W3), chosen from the newest PULSE_POOL: a few spare for one too old or made too long by a feed. */
const PULSE_ITEMS = 3;
const PULSE_POOL = 8;
/** The open deals a card shows as rows (W3, §2). The Decide card's rows are core's HOME_DECIDE_ROWS, by its `show` setting. */
const DEAL_ITEMS = 3;
/**
 * A locked group line's bytes (ciphertext, nonce and metadata together) are carried for the app to open while they are at
 * most this long; past it the line is `🔒 Message` alone (§2: three groups, at most 1.5 KB locked).
 */
const LOCKED_LINE_CHARS = 512;
/** The last lines a pinned chat shows (DESIGN-home-chosen-chat-fable.md §2; Marty, 29 Oct: three, to read without opening). */
const CHAT_LINES = 3;
/**
 * The signer's own ledger lines read for "This month", newest first: more than nearly anyone has in a month (about one
 * circulation fee a day, and their trades). Past it the month is the newest MONTH_LINES, and says `more`.
 */
const MONTH_LINES = 200;
/** The listings a saved search shows, then "N more" (the card frame's design §4). */
const SEARCH_ITEMS = 4;
/** The newest listings the Market card chooses its few from (the reader's stars first), and counts in `total14d`. */
const MARKET_POOL = 40;
/** "Asked near you": the rows it shows, and the open Needs it chooses them from (the reader's stars first, then the newest). */
const ASKED_ITEMS = 5;
const ASKED_POOL = 40;
/**
 * The soonest events "Coming up" reads, in start order (PostFilter.upcomingUntil): the few it shows and two spare, for
 * one whose times can't be read (a peer's copy) and is left out here.
 */
const EVENT_POOL = EVENT_ITEMS + 2;
/** Open polls counted, then "50+". */
const POLL_POOL = 50;
/** Fewer real listings in view than this, on a node that asks for them, and the app shows its example cards (utils/example-listings.ts). */
const EXAMPLES_BELOW = 6;
/** "14 people within 50 km joined this week" (global, §3.1). */
const JOINED_RADIUS_KM = 50;
/** "Coming up · within 50 km" on a node whose listings come nearest first (global). */
const EVENTS_RADIUS_KM = 50;
/** A layout names at most this many ids (§4.2). The interests are engine/home-preferences.ts's one list (core's). */
const LAYOUT_MAX_IDS = 32;

export const HOME_LAYOUT_PREF_KEY = 'home.layout';
export const HOME_INTERESTS_PREF_KEY = 'interests';

// ── what the answer holds ────────────────────────────────────────────────────────────────────────────────────────────

export type NeedsKind = 'admin' | 'knock' | 'ask' | 'learn' | 'deal' | 'bill' | 'vote' | 'invite' | 'message' | 'group';
/** The English the answer's lines are written in (each app writes its own from the same facts). */
const ENGLISH = wordsFor('en');
/** Where a tap lands: the same targets the header's "needs you" icons use (apps/native utils/needs-you.ts). */
export type NeedsTarget =
    | { to: 'admin'; section: AdminSettingsSection }
    | { to: 'deal'; postId: string; txId: string }
    | { to: 'my-deals' }
    | { to: 'decide' }
    | { to: 'chat'; conversationId: string; event?: boolean; thread?: 'group' | 'enterprise' }
    | { to: 'unread-messages' }
    | { to: 'your-groups' }
    /** An enterprise's own screen, for its keepers' votes (DESIGN-group-decisions §2.8): only to an app that says it opens it. */
    | { to: 'enterprise'; id: string }
    /** A chat group's own screen, for its members' votes (slice S3): only to an app that says it opens it (lands=group). */
    | { to: 'group'; id: string }
    /**
     * An invitation to a group (engine/group-invites.ts): the one open, on the app's invite landing, or the list of groups
     * where each shows as invited. Only to an app that says it opens them (lands=invite).
     */
    | { to: 'invite'; id: string }
    | { to: 'invites' }
    /** People → Invites, where requests to join are listed and answered (front doors S1): only to an app that says it opens it (lands=people). */
    | { to: 'people' }
    /** One bill waiting on the member (engine/bills.ts): only to an app that says it opens a bill (lands=bills). */
    | { to: 'bill'; id: string }
    /** Learn's To check, where owners and admins answer members' suggestions (engine/knowledge-drafts.ts): only to an app that opens it (lands=learn). */
    | { to: 'learn-check' };
/**
 * One line of "Needs you", the shape apps/native utils/needs-you.ts builds. `closesAt` on a vote, so an app words it in the
 * member's own time; an admin line's `queue` and `decisions` and a group line's first `name` and `lines`, so an app words it in
 * the member's own language (core needs-you-words.ts). `label` is the English for an app that doesn't.
 */
export interface NeedsItem extends Pick<NodeNeedsLine, 'queue' | 'decisions' | 'name' | 'lines'> { kind: NeedsKind; count: number; accent: boolean; label: string; target: NeedsTarget; closesAt?: string }

export interface HomeLayoutV1 { v: 1; order: HomeCardId[]; hidden: HomeCardId[]; dismissed: { safety?: string }; updatedAt: string | null }
/**
 * The member's layout as the answer carries it: version 1 (today's apps), or version 2, the card frame's list of card
 * instances (@beanpool/core home-frame.ts), every instance kept whatever its type: an app draws the types it knows.
 */
export type HomeLayout = HomeLayoutV1 | HomeLayoutV2;

export interface HomeMe {
    joinedAt: string | null;
    isKeeper: boolean;
    /** Their own new-account limits while they last (engine/probation.ts), else null. */
    probation: ProbationSummary | null;
    interests: string[];
    /**
     * When `interests` last changed on this node (engine/home-preferences.ts), null when none are kept: an app sends its
     * own unsaved change only while this is still the stamp that change was made on.
     */
    interestsUpdatedAt: string | null;
    /**
     * Their tour record (engine/home-preferences.ts `tour`), null when it has not ended: the apps draw Getting started
     * only while it is null or `open` (DESIGN-getting-started-fable.md §2).
     */
    tour: TourRecord | null;
    area: { lat: number; lng: number } | null;
    /**
     * Whether they have posted an Offer here, which decides the `invite` card (§3.1 "after the first Offer"), whatever
     * their layout hides (the `steps` card, which also says it, can be hidden and is then not built).
     */
    firstOffer: boolean;
    /**
     * 'member', or 'suspended' while their account is suspended or disabled: they read their own things and see the
     * community as a visitor does (readsAsMember), and an app says so in plain words rather than inviting them to join.
     */
    standing: 'member' | 'suspended';
    /**
     * Whose invite they used (engine/way-back.ts), for Welcome's "Ana invited you. Say hello ›" (DESIGN-home-default-fable.md
     * §2.3): the reader's own fact, in their answer alone, whatever the "Invited by" switch says to others; null when no
     * active member here invited them.
     */
    invitedBy: InvitedBy | null;
    /**
     * `covered` when a sign-in's copy of the account is linked here, else `words` (engine/way-back.ts, §2.5): what First
     * steps' `words` line and both apps' "Your way back in" go by (slices D2 and D3), never how they joined. The new-account
     * limits don't read it, and neither does the `safety` body, which keeps the 12-words door's rule (`safetyCard`).
     */
    wayBack: WayBack;
    /**
     * Whether they said "I still have my 12 words" of the key they hold (engine/home-preferences.ts `words_kept`, one way
     * until a re-key gives them new words: engine/rekey-preferences.ts), on any device: the
     * 12-words card on Home ends with it on both apps (DESIGN-home-default-fable.md §2.5 "kept on the account, so the phone
     * and the web agree"). Sent on every answer of their own, so it outlives First steps' `words` line, which goes with
     * that card's days or its last line (review of #3114, finding 2).
     */
    wordsKept: boolean;
    /**
     * Credit someone gave them (engine/credit-unlock-tell.ts homeGift; DESIGN-credit-unlock-offer-fable.md §2.11): `waiting`
     * while no Offer of theirs counts, `opened` for 7 days after the Offer that opened it; the amount, up to three people who
     * gave it (key and name, biggest first) and how many in all, whether the community gave part, when the latest piece
     * arrived, whether it waits again after a final removal, and when it opened. The reader's own, never anyone else's.
     * Absent with no gift, a frozen line, Beans off, or an opening more than 7 days old. The apps' card is FO3/FO4.
     */
    gift?: HomeGift;
}

export interface MarketItem {
    id: string; type: 'offer' | 'need'; title: string; category: string; price_c?: number; photoUrl: string | null; distanceKm?: number | null; bannerUrl?: string | null;
    /** The focus of its photo, the part the tile keeps (@beanpool/core photo-focus.ts): only on a row whose photo has one. */
    photoFocus?: PhotoFocus;
    /** A member's copy of a listing (engine/event-copy.ts): where it is from, and its price there, in words. */
    shownCopy?: true; shownFrom?: ShownFrom; shownPrice?: string;
    /** An Offer priced for each one (core per-item.ts): its unit, how many can be taken now and its price for all of them. Only on such a row. */
    priceType?: 'each'; unitsLeft?: number; lot?: { units: number; price_c: number };
    /** An owner's or admin's live pin (DESIGN-pinning-fable.md §2.2): only on a pinned row, so an unpinned row and an older node's read as they did. */
    pinned?: true;
    /** Its tag ids as stored (core tags/post-tags.ts), the ones a theme star is matched by (core interests.ts): only on a tagged row. */
    tags?: string[];
}
/**
 * One row of "Asked near you": a neighbour's open Need asked in the last 30 days, with the Market card's own fields for the row (the category tile, the
 * title, the price line and how long ago). `credits` only where Beans are on; `priceType` only when the post has one.
 */
export interface NeedItem {
    id: string; title: string; category: string; price_c?: number; priceType?: string; createdAt: string; photoUrl: string | null; photoFocus?: PhotoFocus;
    /** Who asked (core clipName): the row says it, so two neighbours' Needs that read the same are told apart. */
    by?: string;
    /** Its tag ids as stored, as on a Market row: only on a tagged row. */
    tags?: string[];
}

/**
 * A Home row's tags (#3408, slice I2): the listing's stored ids, each well formed, at most five in 200 characters (core
 * copiedPostTags, the rule a copy is kept by), so a peer's row can't grow the answer. Left out when there are none, so an
 * untagged row and an older app read as before.
 */
function tagsField(p: { tags?: readonly string[] }): { tags?: string[] } {
    const tags = copiedPostTags(p.tags);
    return tags.length ? { tags } : {};
}

/** What core's one rule (@beanpool/core interests.ts) reads of a listing: its category and its tags. */
const listingInterestFields = (p: MarketplacePost) => ({ category: p.category, tags: p.tags });

/** A Home row's photo focus (@beanpool/core photo-focus.ts): only where its first photo has one, so every other row reads as before. */
function photoFocusField(p: { photos?: string[]; photoFocus?: Array<PhotoFocus | null> }): { photoFocus?: PhotoFocus } {
    const focus = p.photos?.[0] ? photoFocusAt(p, 0) : null;
    return focus ? { photoFocus: focus } : {};
}
/**
 * One line of "Coming up". `startLocal` and `tz` are the host's clock and its zone (DESIGN-event-times §4: the line reads the
 * place's clock, with its zone named only when it differs from the reader's); `online` an event with no place. Each is
 * absent on an event from before them.
 */
export interface EventItem {
    id: string; title: string; startsAt: string; endsAt: string | null; place: string | null; rsvp: 'going' | 'interested' | null; distanceKm?: number | null;
    startLocal?: string; tz?: string; online?: true;
    /** A member's copy of an event (engine/event-copy.ts): where it is from stands for a place, which joining here won't show. */
    shownCopy?: true; shownFrom?: ShownFrom;
    /** A repeating event's pattern (no clock, no length) and its last date, for the ↻ caption (DESIGN-event-times §4, §8). */
    repeat?: { freq: string; interval: number; byDay?: string; byMonthDay?: number; pos?: number }; repeatUntil?: string;
    /** A live pin (MarketItem.pinned): the event comes first, whatever its date. */
    pinned?: true;
}


/**
 * One of the signer's open deals (W3, §2): the listing, the other party by name (the signer is a party of it), whether the
 * next step is the signer's, and when it was asked for.
 */
export interface DealItem { txId: string; postId: string; title: string; with: string | null; waitsOnMe: boolean; at: string | null }

/**
 * A month on a book (W3, §2), since the first of the month in UTC as `community.tradesThisMonth` counts it: its lines and
 * the Beans in and out. On the signer's own (`beans`), a circulation fee is no trade: those are `fees`, apart.
 */
/** A month's Beans in and out, whole hundredths (`*_c`). */
export interface MonthFigures { trades: number; in_c: number; out_c: number }

/**
 * An enterprise's latest line this month, for its keeper: the Beans (+ in, − out), when, and with whom. `who` is a member's
 * or an enterprise's name (`kind` 'member'); for a deal in escrow, the Commons or anything else the app says what it is.
 */
export interface EnterpriseLine { amount_c: number; at: string; kind: 'member' | 'deal' | 'commons' | 'other'; who: string | null }

/**
 * An open Decision as a Decide row (W3, §2): `voted` is the signer's own ballot, never anyone else's. A Decision to forgive a
 * debt also carries its effect and the record's figures (`params`, whole hundredths), so each app words its title in the
 * reader's language (core decisionShownTitle; sweep B18 T6): its stored title is the English copy. No other row has them.
 */
export interface DecideItem { id: string; title: string; closesAt: string; voted: boolean; effect?: 'forgive_debt'; params?: ForgiveDebtFigures }

/**
 * A chat's last line on "Your groups" (W3, §2), as the your-chats read gives it to the chat's own members: who (null for
 * the node's own line), when, its text (`🔒 Message` for a locked line), and a locked line's bytes for an app holding the
 * group's key to open, only while they are at most LOCKED_LINE_CHARS long.
 */
export interface GroupLastLine { who: string | null; at: string; text: string; locked?: { ciphertext: string; nonce: string; metadata: string | null } }

export interface HomeCards {
    needs?: { items: NeedsItem[] };
    safety?: { words: true; signInLinked: false };
    find?: LandingCard;
    steps?: {
        joinedAt: string | null; firstOffer: boolean;
        /**
         * Whether the signer has posted a Need here, as `firstOffer` is for an Offer (any status, a copy from elsewhere not
         * counted): the fact behind the line "Ask for one thing you'd pay a neighbour for", drawn after the first Offer on a
         * local community (DESIGN-cold-start-trades-fable.md §2.1, slice N1).
         */
        firstNeed: boolean;
        firstPost: boolean; photo: boolean; interests: boolean;
        invited: boolean | null; area: boolean; knocked: null; saidHello?: boolean; watch?: boolean; sawLedger?: boolean;
        /**
         * "Keep your 12 words safe" (DESIGN-home-default-fable.md §2.4, slice D1): null when a sign-in's copy is linked here
         * (no such line), false while the words are the only way back, true once the member said they still have them
         * (`words_kept`: on the card, or their Yes after the recovery kit; the kit alone never counts). `me.wordsKept` says
         * the same on every answer of their own, after this card has gone.
         */
        words: boolean | null;
    };
    deals?: { open: number; waiting: number; waitingOnMe: { txId: string; postId: string; title: string } | null; items: DealItem[] };
    /**
     * `lifecycle` 'bounded': the first one kept is a project, and the card says "Your project" (group decisions §3.1).
     * `keepers` who can act for it; its balance, this month and the latest line only where Beans are on.
     */
    enterprise?: {
        id: string; name: string; requests: number; others: number; lifecycle: 'ongoing' | 'bounded'; keepers: number;
        balance_c?: number; month?: MonthFigures; latest?: EnterpriseLine | null;
    };
    /** "Your shop and tools" (slice S4′): the reader's own shop, or none yet (the card still shows, with the tools). */
    shop?: { shop: ShopHomeCard | null };
    events?: { items: EventItem[]; radiusKm: number | null };
    market?: { items: MarketItem[]; total14d: number; more: boolean; examples?: true };
    /**
     * "Asked near you" (DESIGN-cold-start-trades-fable.md §2.4, slice N1): the newest open Needs of the community, the
     * reader's stars first. Absent while there is no Need to show, so the card is never drawn empty.
     */
    asked?: { items: NeedItem[] };
    /**
     * "Learn something local" (DESIGN-local-knowledge-amend-fable.md §3.6, slice K7; @beanpool/core HomeLearnCard): where
     * Learn is on, to a member, up to three pages (the newest of the last 14 days marked new, then the day's pick, the same
     * for every member that day), an owner's or admin's count to check and their first-page row. Absent for a member with
     * nothing to show.
     */
    learn?: HomeLearnCard;
    /** The open Decisions, soonest closing first, and the first open poll (the soonest closing), its question as asked. */
    decide?: {
        open: number; soonestClosesAt: string | null; polls: number; pollsMore: boolean;
        items: DecideItem[]; poll: { id: string; title: string; closesAt: string; pinned?: true } | null;
    };
    groups?: { items: { id: string; kind: 'group' | 'enterprise' | 'event'; name: string; unread: number; muted: boolean; last: GroupLastLine | null }[]; total: number };
    joined?: { count7d: number; radiusKm: number | null; names?: { callsign: string; avatarUrl: string | null }[] };
    pulse?: { items: { id: string; title: string | null; thumbnailUrl: string | null; platform: string; callsign: string; category: string; url: string | null; publishedAt: string | null }[] };
    /** `month`: the signer's own ledger this month; `more` when it held more lines than are read (MONTH_LINES). */
    beans?: { balance_c: number; room_c: number; tier: string; activated: boolean; frozen: boolean; month: MonthFigures & { fees_c: number; more: boolean } };
    notices?: { unseen: number; first: { id: string; title: string; line: string } };
    /**
     * The community's figures, totals public by rule: `listings` (the public board's live listings) to anyone answered;
     * to a member who reads as one, on a local community, who joined this week, the events coming up in the next fortnight
     * (running now or starting by then, as the Events card lists them)
     * and the Commons pot in whole Beans (where Beans are on), each null when it is zero (written by no app; §2.7).
     * `place`: the community's pin (config/core-settings.ts communityPin) to two decimals, for a member; absent when it has none
     * and on the global profile. `knowledge`: the pages showing in Learn ("{n} things worth knowing", slice K7), to a member
     * where Learn is on, from 1; absent at 0, where Learn is off and to anyone else.
     * `welcome`: the owners' welcome for new members (config/community-welcome.ts, onboarding slice S6), as they wrote it, to a
     * reader who reads as a member, null where they have written none; absent to anyone else, and from a server from before it.
     */
    community?: {
        name: string | null; members: number; listings: number; tradesThisMonth?: number; communities?: number; place?: { lat: number; lng: number };
        joined7d?: number | null; eventsSoon?: number | null; commonsPot_c?: number | null; knowledge?: number;
        welcome?: string | null;
    };
    /**
     * A card of a type that comes in many is keyed by its instance id (`search-k7mq`), not its type; so is any card the
     * member's version-2 layout names (a one-of-a-kind card's id is its type, so today's keys are unchanged).
     */
    [instanceId: string]: unknown;
}

/**
 * The reader's own shop on "Your shop and tools" (engine/shops.ts memberShop, as their own GET /api/shops/mine reads it):
 * its own name or none (the apps say "<ownerName>'s shop"), its category, its counts, and whether it is closed for now.
 */
export interface ShopHomeCard { id: string; name: string | null; ownerName: string; category: string | null; counts: ShopCounts; paused: boolean; backOn: string | null }

/** A saved search's card (type `search`): the words and distance it was saved with, and the first listings that match. */
export interface SearchCard { q: string; kind: HomeSearchSettings['kind']; category: string | null; km: number | null; items: MarketItem[]; more: boolean }

export interface HomeAnswer {
    generatedAt: string;
    profile: NodeProfile;
    features: NodeFeatures & { contacts: boolean; door: Door };
    /**
     * Who decides a removal (config/features-for.ts removalDeciderFor), to a reader who reads as a member: beside `features`,
     * never in them, as GET /api/community/me says it. "How this community works" draws it (slice J3).
     */
    removalDecider?: RemovalDecider;
    /** The visitors' Home (§5.3): a reader who doesn't read as a member, on a node that shows them the listings. */
    welcome?: true;
    me: HomeMe | null;
    layout: HomeLayout | null;
    cards: HomeCards;
}

// ── the reader ───────────────────────────────────────────────────────────────────────────────────────────────────────

export interface HomeReader {
    /** The verified signer (ctx.state.actor), or undefined for an unsigned read. Never a key from the request. */
    actor: string | undefined;
    /** A point the request gave (lat, lng), parsed. */
    point: { lat: number; lng: number } | null;
    /**
     * `cards=` as asked: card ids and instance ids, each once; undefined when not given (the default list). A card type's
     * id is built as today; any other id only when it names an instance in the member's stored version-2 layout.
     */
    asked: string[] | undefined;
    /**
     * `lands=` as sent (parseLands): the landings beyond the first set this app can open. An app that names none is given
     * nothing that would land nowhere in it: no line or count for an enterprise's keepers' votes (`enterprise`), a group's
     * (`group`), or the member's open group invitations (`invite`).
     */
    lands?: ReadonlySet<HomeLanding>;
    now?: number;
}

/**
 * The landings an app may say it opens (`lands=`), beyond the ones every app has. `first-need`: the First steps line "Ask for
 * one thing you'd pay a neighbour for", which opens the composer on a Need (cold-start N1): an app that does not say it draws
 * that line is not given a First steps card kept up for it alone. `words`: First steps' line "Keep your 12 words safe"
 * (DESIGN-home-default-fable.md §2.4), the same way.
 */
export type HomeLanding = 'enterprise' | 'group' | 'invite' | 'people' | 'asks' | 'branch-vote' | 'first-need' | 'bills' | 'learn' | 'words';
const HOME_LANDINGS: ReadonlySet<string> = new Set<HomeLanding>(['enterprise', 'group', 'invite', 'people', 'asks', 'branch-vote', 'first-need', 'bills', 'learn', 'words']);

/** `lands=` as sent: a comma list, once or more; unknown names are dropped, never refused. */
export function parseLands(raw: unknown): ReadonlySet<HomeLanding> {
    const sent = (Array.isArray(raw) ? raw : [raw]).filter((v): v is string => typeof v === 'string');
    return new Set(sent.flatMap(v => v.split(',')).map(v => v.trim()).filter((v): v is HomeLanding => HOME_LANDINGS.has(v)));
}

interface Ctx {
    me: string | null;
    /** passesReadGate: the reader's own cards. */
    own: boolean;
    /** readsAsMember: the community's cards. */
    member: boolean;
    /** Neither a member's read nor nothing: the visitors' subset (§5.3). */
    guestView: boolean;
    point: { lat: number; lng: number } | null;
    /** The point the request itself gave, for the landing card, which falls back to the area itself and says so. */
    askedPoint: { lat: number; lng: number } | null;
    now: number;
    switches: ProfileSwitches;
    features: NodeFeatures;
    interests: string[];
    /** HomeReader.lands: what this app can open beyond the first set. */
    lands: ReadonlySet<HomeLanding>;
    /** Read once per answer, for `needs`, `groups` and a pinned chat. */
    chats?: ReturnType<typeof listYourChats>;
    /** Each pinned chat built (a `chat` card), with its newest line shown: part of the chat stamp (HomeBuilt). */
    pinnedChats?: string[];
    /** Read once per answer, for `steps` and `me`. */
    firstOffer?: boolean;
    /** Read once per answer, for `steps` and `me` (engine/way-back.ts). */
    wayBack?: WayBack;
    /** Read once per answer, for the community card's figure and the Learn card: the pages showing in Learn to the reader. */
    knowledge?: MarketplacePost[];
    /** Read once per answer, for the Market, Coming up and Decide cards: the live pins, newest pin first (pinnedPosts). */
    pinned?: MarketplacePost[];
    /** Read once per answer, for every list of others' posts: the keys the reader blocked (blockedBy). */
    blocked?: ReadonlySet<string>;
}

/**
 * Whether this reader is answered at all, and how. On a node with the visitors' view anyone is (the visitors' subset at
 * least). Elsewhere only a key that passes the read gate is: the route answers anyone else 401/403, whatever
 * ENFORCE_READ_AUTH says.
 */
export function homeReaderStanding(actor: string | undefined): 'own' | 'guest' | 'refused' {
    if (actor && passesReadGate(actor)) return 'own';
    return getProfileSwitches().guestListingsOnly ? 'guest' : 'refused';
}

// ── the stored layout and interests (the H1 preference keys) ─────────────────────────────────────────────────────────

function readPref(me: string, key: string): unknown {
    const row = db.prepare('SELECT pref_value FROM member_preferences WHERE public_key = ? AND pref_key = ?').get(me, key) as { pref_value: string } | undefined;
    if (!row) return undefined;
    try { return JSON.parse(row.pref_value); } catch { return undefined; }
}

/** Unknown ids dropped, never refused (§4.1: a node older or newer than the app); each id once; at most LAYOUT_MAX_IDS. */
function cardIds(raw: unknown): HomeCardId[] {
    if (!Array.isArray(raw)) return [];
    return [...new Set(raw.filter(isHomeCardId))].slice(0, LAYOUT_MAX_IDS);
}

const isIso = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v));

/** The member's `home.layout` (§4.2), as stored by the preferences route, read defensively: anything malformed is no layout. */
export function readHomeLayout(me: string): HomeLayout | null {
    const raw = readPref(me, HOME_LAYOUT_PREF_KEY) as Record<string, unknown> | undefined;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    // Version 2 (the card frame): every instance whose shape is right, whatever its type, and the columns chosen (core's tolerant reader).
    if (raw.v === 2) return readFrameLayout(raw);
    const dismissed = raw.dismissed && typeof raw.dismissed === 'object' ? raw.dismissed as Record<string, unknown> : {};
    return {
        v: 1,
        order: cardIds(raw.order),
        hidden: cardIds(raw.hidden),
        dismissed: isIso(dismissed.safety) ? { safety: dismissed.safety } : {},
        updatedAt: isIso(raw.updatedAt) ? raw.updatedAt : null,
    };
}

/** The member's stars (§4.3), through engine/home-preferences.ts's checks: the ids core names only, each once. */
export function readInterests(me: string): string[] {
    return getInterests(me) ?? [];
}

// ── shared helpers ───────────────────────────────────────────────────────────────────────────────────────────────────

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * A card shows a line or two of each text (§9: `numberOfLines`, the full text one tap away), and a listing's title has no
 * length cap (engine/post-fields.ts), so each text is cut here: the answer stays a few kilobytes whatever anyone typed.
 */
const TITLE_CHARS = 120;
/**
 * A group's, a shop's or a place's name. A person's name goes by core's one rule instead: clipName (NAME_LINE_CHARS, also
 * 60, read clean), and a name another place already made by it, a chat line's author, by servedName, which never cuts it
 * again: a guest's line keeps " · <their community> · guest" (#3275 round 3).
 */
const NAME_CHARS = 60;
/** A category: one of the catalogue's ids, or a short word an older app or a peer stored. Only checked to be text (engine/post-fields.ts). */
const CATEGORY_CHARS = 40;
/** A link out (a Pulse item's): longer is no link a card can use, so it is left out, never cut (pulse-submit MAX_ITEM_URL_LENGTH). */
const URL_CHARS = 2048;
/** An id or a short machine word (a platform, a time): the node's own are far shorter; a longer one is a peer's or a feed's, and left out. */
const ID_CHARS = 128;
function clip(s: string, max: number): string {
    const chars = Array.from(s);
    return chars.length <= max ? s : `${chars.slice(0, max - 1).join('')}…`;
}
/** Text that can't be cut without breaking it (an id, a link, a time): itself while it is at most `max` long, else null. */
function bounded(s: string | null | undefined, max: number): string | null {
    return typeof s === 'string' && s.length <= max ? s : null;
}
const iso = (ms: number) => new Date(ms).toISOString();

// Starred first, the rest after, each part in the order it came: interests reorder, they never filter (§4.3). The rule is
// core's starredFirst (interests.ts, #3408): a row is starred by its category, or by a tag at or under a starred theme's root.

/** A vote's closing in words, from hours and days only: the server can't know the member's time of day ("tonight"). */
function closesInWords(closesAt: string, now: number): string {
    const ms = Date.parse(closesAt) - now;
    const hours = Math.floor(ms / 3600_000);
    if (hours < 1) return 'closes within the hour';
    if (hours < 48) return `closes in ${plural(hours, 'hour', 'hours')}`;
    return `closes in ${Math.floor(hours / 24)} days`;
}
const VOTE_ACCENT_WINDOW_MS = 48 * 3600_000;

/** One admin-queue item in words, as the header says it (apps/native utils/needs-you.ts adminItemInWords). */
function adminItemInWords(i: Pick<AdminQueueItem, 'kind' | 'count' | 'label'>, decisions: boolean): string {
    const n = i.count;
    switch (i.kind) {
        case 'reports': return `${plural(n, 'report', 'reports')} to review`;
        case 'disputes': return `${plural(n, 'stalled trade', 'stalled trades')} awaiting a ruling`;
        case 'suspensions': return !decisions
            ? (n === 1 ? '1 emergency suspension in its 7 days' : `${n} emergency suspensions in their 7 days`)
            : `${plural(n, 'emergency suspension', 'emergency suspensions')} the community is voting on`;
        case 'removals': return n === 1 ? '1 removal in its 7-day grace period' : `${n} removals in their 7-day grace period`;
        case 'unclean_shutdown': return "your community's server restarted after an unclean shutdown";
        case 'agent_suggestions': return `${plural(n, 'suggestion', 'suggestions')} from your AI assistant to approve`;
        case 'knocks': return n === 1 ? '1 person asked to join' : `${n} people asked to join`;
        default: return `${i.label.charAt(0).toLowerCase()}${i.label.slice(1)}: ${n}`;
    }
}

/** A date as the Home answer's English lines write it: day and month, UTC ("24 Dec"). */
const homeDay = (iso: string): string => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** The longest a standing deal's live line may be: its listing's title is cut first (clip), so the answer stays small. */
const LINE_CHARS = 200;

function chats(c: Ctx): ReturnType<typeof listYourChats> {
    return c.chats ??= listYourChats(c.me!);
}

const muted = (mute: { mutedUntil: string | null; always?: boolean } | null | undefined, now: number) =>
    !!mute && (!!mute.always || mute.mutedUntil === null || Date.parse(mute.mutedUntil) > now);

/**
 * The signer's open marketplace trades (requested or in progress), newest first: the deals card's and the needs line's. A
 * standing deal still running is one too (DESIGN-standing-deals-upfront-fable §3): every period is paid at its start, so its
 * current row is the period last paid (`completed`) and the read by status never finds it, paid or short.
 */
function openDeals(me: string) {
    const raw = [...getMarketplaceTransactions(me, { status: 'requested' }, 200), ...getMarketplaceTransactions(me, { status: 'pending' }, 200)];
    const between = db.prepare(`SELECT current_tx_id AS id FROM standing_deals WHERE (payer_pubkey = ? OR payee_pubkey = ?)
                                AND phase IN ('paid', 'short') AND current_tx_id IS NOT NULL LIMIT 200`).all(me, me) as { id: string }[];
    for (const { id } of between) {
        const tx = getMarketplaceTransaction(id);
        if (tx && tx.status !== 'pending' && tx.status !== 'requested') raw.push(tx);
    }
    return coreOpenDeals(raw, me);
}

/**
 * The enterprise keepers' votes the member is on the roll of (decisions-engine openScopedDecisionsFor), never counted for
 * anyone off it. Only for an app that opens an enterprise's own screen (lands=enterprise): an older app's vote line and
 * Decide card land on Commons → Decide, which never lists them.
 */
const scopedVotesFor = (c: Ctx) => (c.me && (c.lands.has('enterprise') || c.lands.has('group'))
    // A group's vote only to an app that opens a group's own screen (lands=group), an enterprise's only to one that
    // opens an enterprise's (lands=enterprise): neither ever lands nowhere.
    ? openScopedDecisionsFor(c.me).filter(d => (d.scopeKind === 'group' ? c.lands.has('group') : c.lands.has('enterprise')))
    : []);

// ── the cards ────────────────────────────────────────────────────────────────────────────────────────────────────────

function needsCard(c: Ctx): HomeCards['needs'] | undefined {
    built('needs');
    const me = c.me!;
    const items: NeedsItem[] = [];

    // Owners, admins and moderators only, as GET /api/node-admin/queue answers it: an active member's row that isn't a
    // visitor's, holding a node role. A moderator's queue is the reports alone.
    const role = nodeRoleOf(me);
    const row = getMember(me);
    const active = row?.status === 'active' && !isVisitorKey(me);
    // Requests to join (front doors S1) are answered in People → Invites, which the manager has no list for: their own
    // line, landing there, for an app that opens it (lands=people). An older app keeps them in the admin line, as before.
    const knocksApart = c.lands.has('people');
    if (role && active) {
        const queue = getAdminQueue({ forModerator: role === 'moderator', forOwner: role === 'owner', forMember: me });
        const work = queue.items.filter(i => i.count > 0 && !(knocksApart && i.kind === 'knocks'));
        // Asks that an admin invite someone are never in the admin line: its tap opens Settings, which can't answer them.
        const total = work.reduce((n, i) => n + i.count, 0);
        if (total > 0) {
            const parts = work.map(i => adminItemInWords(i, c.switches.decisions));
            const joined = parts.length <= 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
            items.push({
                kind: 'admin', count: total, accent: true, label: joined.charAt(0).toUpperCase() + joined.slice(1), target: { to: 'admin', section: work[0].section },
                queue: work.map(({ kind, count, label }) => ({ kind, count, label })), decisions: c.switches.decisions,
            });
        }
    }
    if (active && knocksApart) {
        // Owners and admins: every open request, on any door. Any other member, where any member may answer (a members
        // door): those that have waited 3 days, so a community whose admins are away still lets people in (design §5.7).
        const waiting = role === 'owner' || role === 'admin' ? actionableKnockCount()
            : getDoor() === 'members' ? actionableKnocksWaitingDays(3) : 0;
        if (waiting > 0) {
            items.push({
                kind: 'knock', count: waiting, accent: true,
                label: waiting === 1 ? '1 person asked to join' : `${waiting} people asked to join`,
                target: { to: 'people' },
            });
        }
        // A member asked an owner or admin to invite someone (engine/invite-asks.ts): theirs on the admins door only (the
        // count is 0 on any other door, or with invites off), a count and no name, for an app that answers them
        // (lands=asks), in People → Invites.
        const asks = c.lands.has('asks') && (role === 'owner' || role === 'admin') ? inviteAskCount() : 0;
        if (asks > 0) {
            items.push({
                kind: 'ask', count: asks, accent: true,
                label: asks === 1 ? '1 member asked you to invite someone' : `${asks} members asked you to invite someone`,
                target: { to: 'people' },
            });
        }
    }

    // Members' suggestions of Local knowledge to check (engine/knowledge-drafts.ts; design §5.1): owners and admins, a count and
    // no name, for an app that opens To check in Learn (lands=learn). Never in the admin line above, whose tap opens Settings,
    // which can't answer one; 0 where Learn is off.
    const toCheck = active && c.lands.has('learn') && (role === 'owner' || role === 'admin') ? knowledgeDraftCount() : 0;
    if (toCheck > 0) {
        items.push({ kind: 'learn', count: toCheck, accent: true, label: knowledgeToCheckLine(toCheck, ENGLISH), target: { to: 'learn-check' } });
    }

    // H0b: the signer's own trades, where escrow is on. A short standing deal has its own live line, below, not this one.
    if (c.switches.escrow) {
        const open = openDeals(me);
        const deals = dealsNeedingMe(open, me, c.now).filter(t => !(t.standingId && t.standingPhase));
        if (deals.length) {
            const [first] = deals;
            items.push({
                kind: 'deal', count: deals.length, accent: true,
                // A deal whose listing row is gone has no title (review of #2416): the line without one, never a throw that drops the card.
                label: deals.length === 1
                    ? (first.postTitle ? `A deal is waiting for you: ${clip(first.postTitle, TITLE_CHARS)}` : 'A deal is waiting for you')
                    : `${deals.length} deals waiting for you`,
                target: deals.length === 1 && first.postId ? { to: 'deal', postId: first.postId, txId: first.id } : { to: 'my-deals' },
            });
        }
        // One live line per short standing deal, per side (DESIGN-standing-deals-upfront-amend-fable §2), written from the row
        // on every answer, so its "N days overdue" moves with the clock and nothing is kept; it leaves the moment the period
        // is paid or the deal ends, and no ✕ or Clear all touches it. The payer's is their step (amber, counted); the
        // payee's is listed, calm. Its target is the deal, which the apps' own builders dedupe against by txId. And the
        // payee's line while the payer asks to pay less for a period (DESIGN-getting-paid-fable §3.3): their step, amber and
        // counted, gone once it is answered, taken back or closed (the read's standingAsk, core standingAskNeedsLine).
        for (const line of standingNeedsLines(open, me, c.now, homeDay)) {
            if (!line.txId || !line.postId) continue;
            items.push({ kind: 'deal', count: 1, accent: line.accent, label: clip(line.label, LINE_CHARS), target: { to: 'deal', postId: line.postId, txId: line.txId } });
        }
    }

    // Bills waiting on the member (engine/bills.ts; DESIGN-getting-paid-fable §4.4), one line each, written from state: from
    // someone they know amber and counted, a stranger's calm and listed. Never one from someone they blocked, or held by
    // reports. Only for an app that opens a bill (lands=bills): an older one has no such line, and none lands nowhere.
    if (c.lands.has('bills')) {
        for (const line of billNeedsLinesFor(me, c.now)) {
            items.push({ kind: 'bill', count: 1, accent: line.accent, label: clip(line.label, LINE_CHARS), target: { to: 'bill', id: line.billId } });
        }
    }

    // Votes the member hasn't cast on Decisions open now, as the signed decisions list gives them (routes/commons.ts):
    // formal Decisions only where they are on, never an emergency suspension made while they were off, and never a money
    // vote the member can't cast yet (no completed trade and no voice credits), which isn't asking anything of them, and never a
    // vote on removing the member themselves (the voter rule refuses them; the line would stay all week, #2430), a branch's
    // included, nor a branch's vote to an app that doesn't draw it (lands=branch-vote; routes/commons.ts drawsBranchVotes),
    // and never a vote a jury decides where the member has no seat on it (castDecisionVote refuses them too; the push went to
    // the jury only). Only for a reader who reads as a member (`c.member`), and the line names the Decision.
    if (c.member && decisionsOn()) {
        const mine = getOwnDecisionVotes(me);
        const blocked = !hasCompletedTrade(me) && getVoiceCredits(me) <= 0;
        const votes = [...getOpenDecisions(), ...scopedVotesFor(c)]
            .filter(d => !madeWithoutVote(d) && !mine.has(d.id)
                && Date.parse(d.opensAt) <= c.now && Date.parse(d.closesAt) > c.now
                && !(d.franchise === 'quadratic_trade' && blocked)
                && !(d.effect === 'remove_member' && removalSubjects(d).includes(me))
                && (c.lands.has('branch-vote') || !isBranchVote(d))
                && !(juryOf(d) && !seatedJuror(d.id, me)))
            .sort((a, b) => Date.parse(a.closesAt) - Date.parse(b.closesAt));
        if (votes.length) {
            const soonest = votes[0].closesAt;
            const when = closesInWords(soonest, c.now);
            items.push({
                kind: 'vote', count: votes.length, accent: Date.parse(soonest) - c.now <= VOTE_ACCENT_WINDOW_MS,
                label: votes.length === 1 ? `Vote ${when}: ${clip(titleForMembers(votes[0]), TITLE_CHARS)}` : `${votes.length} votes to cast, the first ${when}`,
                // Where the first one is: an enterprise's own screen for its keepers' vote, else Commons → Decide.
                target: votes[0].scopeKind === 'enterprise' && votes[0].scopeId ? { to: 'enterprise', id: votes[0].scopeId }
                    : votes[0].scopeKind === 'group' && votes[0].scopeId ? { to: 'group', id: votes[0].scopeId } : { to: 'decide' },
                closesAt: soonest,
            });
        }
    }

    // The member's open invitations to groups, one line for them all (engine/group-invites.ts): gone once each is accepted,
    // declined or withdrawn. Only for an app that opens an invitation (lands=invite): an older one has no such line.
    if (c.lands.has('invite')) {
        const invites = pendingGroupInvites(me);
        if (invites.length) {
            items.push({
                kind: 'invite', count: invites.length, accent: false,
                label: invites.length === 1 ? `You're invited to join ${clip(invites[0].name, NAME_CHARS)}` : `You're invited to join ${invites.length} groups`,
                target: invites.length === 1 ? { to: 'invite', id: invites[0].groupId } : { to: 'invites' },
            });
        }
    }

    // Unread from people: direct conversations only, over the chats the member's list shows (getListedUnreadCounts), as
    // GET /api/messages/conversations/:publicKey counts them. Group, event and enterprise chats are the next line.
    const unread = getListedUnreadCounts(me);
    const dms = getConversationsByMember(me)
        .filter(conv => conv.type === 'dm' && (unread[conv.id] ?? 0) > 0 && !chatHiddenFrom(conv, me))
        .map(conv => {
            const name = clipName(conv.peerCallsign);
            return { id: conv.id, unread: unread[conv.id], name, peer: name || 'Someone' };
        });
    if (dms.length) {
        const total = dms.reduce((n, d) => n + d.unread, 0);
        items.push({
            kind: 'message', count: dms.length, accent: false,
            label: dms.length === 1
                ? (dms[0].unread === 1 ? `Unread message from ${dms[0].peer}` : `${dms[0].unread} unread messages from ${dms[0].peer}`)
                : `${total} unread from ${dms.length} people`,
            // The facts each app words this from in the member's language (core needs-you-words.ts): the unread lines, and,
            // while it is one person, their name (left out when they have none).
            lines: total,
            ...(dms.length === 1 && dms[0].name ? { name: dms[0].name } : {}),
            target: dms.length === 1 ? { to: 'chat', conversationId: dms[0].id } : { to: 'unread-messages' },
        });
    }

    // New lines in their groups, enterprises and events, muted ones left quiet (GET /api/your-groups).
    const groups = chats(c).items.filter(g => g.unreadCount > 0 && !muted(g.mute, c.now));
    if (groups.length) {
        const [g] = groups;
        items.push({
            kind: 'group', count: groups.length, accent: false,
            label: groups.length === 1 ? `${plural(g.unreadCount, 'new line', 'new lines')} in ${clip(g.name, NAME_CHARS)}` : `New lines in ${groups.length} of your groups`,
            name: clip(g.name, NAME_CHARS), lines: g.unreadCount,
            target: groups.length === 1
                ? (g.kind === 'event' ? { to: 'chat', conversationId: g.conversationId, event: true } : { to: 'chat', conversationId: g.conversationId, thread: g.kind as 'group' | 'enterprise' })
                : { to: 'your-groups' },
        });
    }
    return items.length ? { items } : undefined;
}

/**
 * A member who came in by the 12-words door and has added no sign-in (two-doors §2.5: their `open_joins` row still says
 * `words`, the rule `/api/community/me` gives as `rules`), until they say they still have their words (`words_kept`: on
 * the card, or their Yes to "Did you keep it somewhere safe?" after the recovery kit; the kit alone never counts, the
 * director's rule in the reviews of #3113 and #3114). The apps keep its schedule (shown once after the first post, once
 * after a week, then Settings).
 *
 * Not by `wayBack` (review of #3110, round 2): this body is what makes the card offer "Add a sign-in", which the node
 * takes from this member alone (routes/open-join.ts `linkState`). An invited member, the genesis owner, or a sign-in
 * joiner with no copy kept here is refused it (404 invite_only, 409 not_words_member). Every other member whose words
 * are the only way back gets the card from `me.wayBack` instead, offering only what works (slices D2 and D3, and core's
 * catalogue gate, home-frame.ts, for an invite-only node). One rule with `/me` also keeps the web's card from being
 * drawn by Home's word and pulled by `/me`'s (round 1).
 */
function safetyCard(c: Ctx): HomeCards['safety'] | undefined {
    built('safety');
    return probationRuleSet(c.me!) === 'words' && !hasKeptWords(c.me!) ? { words: true, signInLinked: false } : undefined;
}

/** The reader's way back, read once per answer (`me` and First steps want it). */
function wayBackFor(c: Ctx): WayBack {
    return c.wayBack ??= wayBackOf(c.me!);
}

function findCard(c: Ctx): HomeCards['find'] | undefined {
    built('find');
    // The landing card exists where the directory does (the global profile's `directoryMirror`), as /api/global/home does.
    if (!c.switches.directoryMirror) return undefined;
    return landingCardFor(c.me ?? undefined, c.askedPoint, !c.member);
}

/**
 * Whether the signer has shared an Offer here, read once per answer: the node's one definition (engine posts.ts
 * sharedOffer: any status, a first Offer since taken down still counts; never one a person removed, a copy, a pulled
 * listing or one to a single person; a keeper's Offer for their enterprise counts for them).
 */
function firstOfferOf(c: Ctx): boolean {
    return c.firstOffer ??= sharedOffer(c.me!);
}

/** Whether the signer has posted a Need here (any status, as `firstOffer` counts an Offer; a copy from another community is not theirs here). */
function firstNeedOf(me: string): boolean {
    return !!(db.prepare("SELECT EXISTS(SELECT 1 FROM posts WHERE author_pubkey = ? AND type = 'need' AND origin_node IS NULL) AS need")
        .get(me) as { need: number }).need;
}

function stepsCard(c: Ctx): HomeCards['steps'] | undefined {
    built('steps');
    const me = c.me!;
    const row = getMember(me);
    const mine = db.prepare(`SELECT
            EXISTS(SELECT 1 FROM posts WHERE author_pubkey = ? AND type IN ('offer', 'need') AND origin_node IS NULL) AS post,
            EXISTS(SELECT 1 FROM invite_codes WHERE created_by = ?) AS invited`).get(me, me) as { post: number; invited: number };

    // A done step never un-ticks (L3, §6): persisted in member_preferences under 'step_<key>'
    const donePrefs = new Set(
        (db.prepare(`SELECT pref_key FROM member_preferences WHERE public_key = ? AND pref_key LIKE 'step_%' AND pref_value = 'true'`).all(me) as { pref_key: string }[])
            .map(r => r.pref_key)
    );
    const isArea = !!readMemberArea(me) || donePrefs.has('step_area');
    const isPhoto = !!row?.avatarUrl || donePrefs.has('step_photo');
    const isPost = !!mine.post || donePrefs.has('step_post');

    let isHello = false;
    let isWatch = false;
    let isLedger = false;

    // Facts from the node's tables (L3, §3.2) — evaluated only for global node and only if not already done
    if (c.switches.guestListingsOnly) {
        isHello = donePrefs.has('step_hello') || !!(db.prepare(`SELECT (
                EXISTS(SELECT 1 FROM messages WHERE author_pubkey = ?) OR
                EXISTS(SELECT 1 FROM dm_requests WHERE from_pubkey = ?)
            ) AS said`).get(me, me) as { said: number })?.said;
        isWatch = donePrefs.has('step_watch') || !!(db.prepare(`SELECT EXISTS(SELECT 1 FROM place_watches WHERE pubkey = ?) AS watched`).get(me) as { watched: number })?.watched;
        isLedger = donePrefs.has('step_ledger') || getTourRecord(me)?.state === 'done' || hasSawLedger(me);
    }

    if (!standbyWritesNothing() && c.switches.guestListingsOnly) {
        const toSave: string[] = [];
        if (isArea && !donePrefs.has('step_area')) toSave.push('step_area');
        if (isPhoto && !donePrefs.has('step_photo')) toSave.push('step_photo');
        if (isPost && !donePrefs.has('step_post')) toSave.push('step_post');
        if (isHello && !donePrefs.has('step_hello')) toSave.push('step_hello');
        if (isWatch && !donePrefs.has('step_watch')) toSave.push('step_watch');
        if (isLedger && !donePrefs.has('step_ledger')) toSave.push('step_ledger');

        if (toSave.length > 0) {
            db.transaction(() => {
                const savePref = db.prepare(`INSERT OR REPLACE INTO member_preferences (public_key, pref_key, pref_value) VALUES (?, ?, 'true')`);
                for (const key of toSave) savePref.run(me, key);
                db.prepare(`UPDATE members SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE public_key = ?`).run(me);
            })();
        }
    }

    const steps = {
        joinedAt: row?.joinedAt ?? null,
        firstOffer: firstOfferOf(c),
        firstNeed: firstNeedOf(me),
        firstPost: isPost,
        photo: isPhoto,
        interests: c.interests.length > 0,
        // Where invites are off (the global node) there is no such step.
        invited: c.switches.invites ? !!mine.invited : null,
        area: isArea,
        // A knock is kept on the community knocked on (G6), not here: the app reads its status there.
        knocked: null,
        saidHello: isHello,
        watch: isWatch,
        sawLedger: isLedger,
        words: wayBackFor(c) === 'covered' ? null : hasKeptWords(me),
    };
    const global = c.switches.guestListingsOnly;
    // Its days (core first-steps.ts): 30 after joining on a local community (DESIGN-home-default-fable.md §2.4), global's
    // first week its 14. A join date not heard is never over.
    const over = firstStepsOver(steps.joinedAt, c.now, global ? 'global' : 'local');
    // The lines a member sees (§3.1, §3.2): local — first Offer, a photo, interests, asking for one thing (once they have an
    // Offer, and only for an app that says it draws that line, `lands=first-need`: an older app has no such line, and would
    // draw this card with every line it knows ticked), an invite (once they have an Offer); global — the seven steps of §3.2
    // (name, area, photo, sawLedger, post, saidHello, watch).
    const needLine = steps.firstOffer && !steps.firstNeed && c.lands.has('first-need');
    // "Keep your 12 words safe" is a line on both (§2.4, §2.9), open while the words are the only way back and not kept, and
    // kept up only for an app that says it draws it (`lands=words`, the phone's D2 and the web's D3): an app without the line
    // would draw this card with every line it knows ticked, as `first-need` above. `steps.words` is sent either way.
    // "Hear when someone answers you" is the phone's own (it alone knows its permission) and keeps no card up here.
    const wordsLine = steps.words === false && c.lands.has('words');
    const undone = wordsLine || (global
        ? (!steps.area || !steps.photo || !steps.sawLedger || !steps.firstPost || !steps.saidHello || !steps.watch)
        : (!steps.firstOffer || !steps.photo || !steps.interests || needLine || (steps.invited === false && steps.firstOffer)));
    // The card leaves when every line is done or its days are up, on both (DESIGN-home-default-fable.md §2.4; global's
    // §3.2 rule, now local's too: a finished First steps no longer sits on Home ticked).
    return !over && undone ? steps : undefined;
}

/** H0b: the signer's own open trades, where escrow is on. */
function dealsCard(c: Ctx): HomeCards['deals'] | undefined {
    built('deals');
    if (!c.switches.escrow) return undefined;
    const me = c.me!;
    const open = openDeals(me);
    if (!open.length) return undefined;
    const waiting = dealsNeedingMe(open, me, c.now);
    const waitingSet = new Set(waiting.map(t => t.id));
    const first = waiting[0];
    // W3 (§2): the rows, the ones waiting on the signer first, then the newest. Each is the signer's own trade
    // (getMarketplaceTransactions reads only theirs), so the other party's name is one a party of the deal reads.
    const items = [...waiting, ...open.filter(t => !waitingSet.has(t.id))]
        .filter(t => !!bounded(t.id, ID_CHARS) && !!bounded(t.postId, ID_CHARS))
        .slice(0, DEAL_ITEMS)
        .map((t): DealItem => {
            const other = t.buyerPublicKey === me ? t.sellerCallsign : t.buyerCallsign;
            return {
                txId: t.id, postId: t.postId, title: clip(t.postTitle ?? '', TITLE_CHARS), with: clipName(other) || null,
                waitsOnMe: waitingSet.has(t.id), at: bounded(t.createdAt, ID_CHARS),
            };
        });
    // A deal whose listing row is gone has no title (the read's LEFT JOIN): an empty one, never the card lost to a throw.
    return { open: open.length, waiting: waiting.length, waitingOnMe: first ? { txId: first.id, postId: first.postId, title: clip(first.postTitle ?? '', TITLE_CHARS) } : null, items };
}

/** The first moment of this month in UTC: "this month" on every card that says it (`community.tradesThisMonth`, the months). */
function monthStartOf(now: number): string {
    const d = new Date(now);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
}

/** An enterprise's book line as its keeper's card says it: the other party named when it is a member or an enterprise. */
function enterpriseLineOf(e: EnterpriseLedgerEntry): EnterpriseLine | null {
    if (!bounded(e.timestamp, ID_CHARS)) return null;
    const cp = e.counterparty;
    const kind: EnterpriseLine['kind'] = cp === 'COMMONS_POOL' ? 'commons' : cp.startsWith('escrow_') ? 'deal' : getMember(cp) ? 'member' : 'other';
    return { amount_c: e.netAmount, at: e.timestamp, kind, who: kind === 'member' ? clipName(e.counterpartyName) : null };
}

function enterpriseCard(c: Ctx): HomeCards['enterprise'] | undefined {
    built('enterprise');
    // §3.1 "`features.enterprises` on": enterprises AND treasuries (config/node-profile.ts getNodeFeatures), as this
    // answer's own `features` says, and as the enterprise's own screen answers (404 feature_off with treasuries off).
    if (!c.features.enterprises) return undefined;
    const kept = keeperOf(c.me!);
    if (!kept.length) return undefined;
    const id = kept[0];
    // Requests made to the enterprise that wait on its keepers: a trade asked of it, not yet accepted.
    const requests = (db.prepare("SELECT COUNT(*) AS c FROM marketplace_transactions WHERE seller_pubkey = ? AND status = 'requested'").get(id) as { c: number }).c;
    const lifecycle = (db.prepare('SELECT lifecycle FROM members WHERE public_key = ?').get(id) as { lifecycle: string | null } | undefined)?.lifecycle === 'bounded' ? 'bounded' : 'ongoing';
    // W3 (§2): the keepers who can act for it (stewardship is public to members, treasuryKeepers).
    const keepers = treasuryKeepers(id).filter(k => !k.suspended).length;
    const card: NonNullable<HomeCards['enterprise']> = { id, name: clipName(getMember(id)?.callsign), requests, others: kept.length - 1, lifecycle, keepers };
    if (!c.switches.beans) return card;
    // Its book this month as its own screen reads it (routes/treasury.ts): the balance (getBalance, open, #1286), the
    // month's lines and Beans in and out, and the latest line, whose other party its keeper reads by name.
    const book = getEnterpriseLedger(id, { since: monthStartOf(c.now), limit: 1 });
    const last = book.entries[book.entries.length - 1];
    return {
        ...card, balance_c: book.enterprise.balance_c,
        // In as the ledger credited it, net of a payment's fee, as the Beans card and the latest line say it: the book's
        // net change plus what went out. Its totalIncome is gross, so one 100-Bean payment would read "+100 in" beside
        // "Latest: +98.5" and a balance that rose by 98.5 (review of #2416).
        // A trade is a deal finished this month (dealsDoneOf), never a line of the book; Beans it held in trust that came back
        // this month are neither in nor out (heldAndBack_c: W6 of the 23 Dec 2026 sweep, as on the member's own Beans card).
        month: ((back) => ({ trades: dealsDoneOf(id, c.now), in_c: book.summary.netChange + book.summary.totalSpend - back, out_c: book.summary.totalSpend - back }))(
            heldAndBack_c(id, trustLinesOf(id, c.now))),
        latest: last ? enterpriseLineOf(last) : null,
    };
}

/**
 * The listings' read for this reader: a member's own visibility, or the visitors' view (nobody in it, rough areas, read as
 * the board reads it for a visitor: `guest`, so no author's standing is worked out for a copy guestPost then empties).
 * Where anyone can join in a minute, a member's read is the neighbourhood read (engine PostFilter.neighbourhood). No card
 * carries an author's badge, so a member's read works none out (`withoutTier`; load rehearsal 7 Nov, §8 fix 6).
 *
 * `keep`: a read that may be kept for the next reader it is the same for (home-listings.ts): a visitor's, or a member's
 * while their read is the read made for nobody (readsListingsAsAnyone). The filter is the key, with the kind of read,
 * so everything the read is made of is in it. What is kept is frozen: a card makes its own rows from it.
 */
function postsFor(c: Ctx, filter: NonNullable<Parameters<typeof getPosts>[0]>, keep = false): MarketplacePost[] {
    if (!c.member) {
        const read = () => getPosts({ ...filter, viewerPubkey: undefined, coarse: true, guest: true }).map(guestPost);
        return keep ? keptListingRead(`guest\n${JSON.stringify(filter)}`, () => frozen(read())) : read();
    }
    const neighbourhood = getProfileSwitches().openMembership ? true : undefined;
    if (keep && readsListingsAsAnyone(c.me!)) {
        return withoutBlocked(c, keptListingRead(`anyone\n${neighbourhood ? 'neighbourhood' : 'exact'}\n${JSON.stringify(filter)}`,
            () => frozen(getPosts({ ...filter, viewerPubkey: undefined, neighbourhood, withoutTier: true }))));
    }
    return withoutBlocked(c, getPosts({ ...filter, viewerPubkey: c.me!, neighbourhood, withoutTier: true }));
}

const NOBODY: ReadonlySet<string> = new Set();

/**
 * The keys a member blocked (engine/member-blocks.ts: the list the community keeps for them, which the web reads and the
 * phone sends every block to), read once per answer; a visitor has none. What a member hid stays hidden (bug + UX sweep,
 * 23 Dec 2026, B7): no Home list of other members' posts shows one by someone they blocked, as neither app's Market does.
 * A block is of a person: the list holds the key they hold now, and a post keeps the key it was signed with, so the keys a
 * re-key replaced (key-succession.ts rekeyedFromChains, as GET /api/blocks names them) count too.
 */
function blockedBy(c: Ctx): ReadonlySet<string> {
    if (!c.member || !c.me) return NOBODY;
    if (c.blocked) return c.blocked;
    const keys = listBlocks(c.me).map(b => b.publicKey);
    return c.blocked = new Set([...keys, ...Object.values(rekeyedFromChains(keys)).flat()]);
}

/** A read without the posts of anyone the reader blocked. The same array when there are none, so a kept read stays as it was. */
function withoutBlocked(c: Ctx, posts: MarketplacePost[]): MarketplacePost[] {
    const blocked = blockedBy(c);
    return blocked.size ? posts.filter(p => !blocked.has(p.authorPublicKey)) : posts;
}

/** A kept read, frozen with each of its posts: a card that changed one in place would change every reader's. */
function frozen(posts: MarketplacePost[]): MarketplacePost[] {
    for (const p of posts) Object.freeze(p);
    return Object.freeze(posts) as MarketplacePost[];
}

/**
 * "Your shop and tools" (DESIGN-shops-and-tools-fable.md §8, slice S4′): the reader's own shop as their own read of it says
 * (memberShop), or none yet. Always a body: the card is also the door to the tools, which need no shop.
 */
function shopCard(c: Ctx): NonNullable<HomeCards['shop']> {
    built('shop');
    const row = shopOf(c.me!);
    if (!row) return { shop: null };
    const shop = memberShop(row, c.me!, c.now);
    return {
        shop: {
            id: shop.id, name: shop.name === null ? null : clip(shop.name, NAME_CHARS), ownerName: clipName(shop.ownerName),
            category: shop.category, counts: shop.counts, paused: shop.paused, backOn: shop.backOn,
        },
    };
}

/**
 * The live pins of this node (DESIGN-pinning-fable.md §2.2, slice 4), newest pin first, read once per answer: the posts the
 * Market puts first, read here as the same reader reads any post by id (postsFor), so a post removed, hidden by reports or
 * a group's or direct one is never among them, and a visitor's read is a visitor's. The rule is core's `pinLive` at the
 * answer's own clock, so a pin that ran out is not pinned even before the node tidies its row. A pin comes from anywhere,
 * as it does in the Market (PostFilter.pinsFirst): a radius bounds the rest of a card, not its pins. Where there is a point
 * each carries its distance, as the rest of a card's rows do.
 */
function pinnedPosts(c: Ctx): MarketplacePost[] {
    if (c.pinned) return c.pinned;
    const ids = livePinIds(db, iso(c.now));
    if (!ids.length) return c.pinned = [];
    const byId = new Map(postsFor(c, {
        ids, near: c.point ? { ...c.point } : undefined, measureAtMost: c.point ? ONE_PASS_MAX_MEASURED : undefined,
    }).map(p => [p.id, p]));
    return c.pinned = ids.flatMap(id => byId.get(id) ?? []).filter(p => pinLive(p, c.now) && !!bounded(p.id, ID_CHARS));
}

function eventsCard(c: Ctx): HomeCards['events'] | undefined {
    built('events');
    // "Within 50 km" where the listings come nearest first (the global profile) and there is a point; elsewhere every event.
    const near = c.point && c.switches.distanceSortDefault ? c.point : null;
    const until = c.now + EVENT_DAYS * DAY_MS;
    // The soonest few in START order, in SQL (PostFilter.upcomingUntil): not the most recently updated, which an event
    // posted weeks ahead falls out of behind newer ones, and never every event on the node.
    const read = { types: ['event'], status: 'active', upcomingUntil: iso(until), limit: EVENT_POOL };
    const nearby = postsFor(c, {
        ...read, near: near ? { ...near, radiusKm: EVENTS_RADIUS_KM } : undefined, measureAtMost: near ? ONE_PASS_MAX_MEASURED : undefined,
    });
    // Online events have no point, so a read within 50 km never meets them: they are in the card wherever the reader is
    // (DESIGN-event-times §4, director amendment 2), read on their own, the soonest few.
    const seen = new Set(nearby.map(p => p.id));
    const online = near ? postsFor(c, { ...read, eventOnline: true }).filter(p => !seen.has(p.id)) : [];
    const pins = pinnedPosts(c).filter(p => p.type === 'event' && !!bounded(p.eventStartAt, ID_CHARS));
    const pinnedIds = new Set(pins.map(p => p.id));
    const soonest = [...nearby, ...online]
        .filter(p => !pinnedIds.has(p.id) && p.status === 'active' && p.eventState !== 'cancelled' && !!bounded(p.eventStartAt, ID_CHARS) && !!bounded(p.id, ID_CHARS)
            && Date.parse(p.eventStartAt!) <= until && Date.parse(p.eventEndAt || p.eventStartAt!) > c.now)
        .sort((a, b) => Date.parse(a.eventStartAt!) - Date.parse(b.eventStartAt!));
    // The live pins first, whatever their date, then the soonest: the card keeps its few (EVENT_ITEMS).
    const items = [...pins, ...soonest]
        .slice(0, EVENT_ITEMS)
        .map((p): EventItem => ({
            id: p.id, title: clip(p.title, TITLE_CHARS), startsAt: p.eventStartAt!, endsAt: bounded(p.eventEndAt, ID_CHARS),
            // The typed place and the reader's own RSVP are a member's; a visitor gets "place shown after you join".
            place: c.member && p.eventPlaceName ? clip(p.eventPlaceName, NAME_CHARS) : null,
            rsvp: c.member ? p.myRsvp ?? null : null,
            ...(near ? { distanceKm: p.distanceKm ?? null } : {}),
            ...(p.eventStartLocal && p.eventTz ? { startLocal: bounded(p.eventStartLocal, ID_CHARS)!, tz: bounded(p.eventTz, ID_CHARS)! } : {}),
            ...(p.eventOnline ? { online: true as const } : {}),
            ...copyFieldsOf(p),
            ...(p.eventRepeat ? { repeat: publicRepeatPattern(p.eventRepeat), ...(p.eventRepeatUntil ? { repeatUntil: p.eventRepeatUntil } : {}) } : {}),
            ...(pinnedIds.has(p.id) ? { pinned: true as const } : {}),
        }));
    return items.length ? { items, radiusKm: near ? EVENTS_RADIUS_KM : null } : undefined;
}

/** What a Home row says of a copy: nothing on any other post, so those read as they did. */
function copyFieldsOf(p: MarketplacePost): Pick<MarketItem, 'shownCopy' | 'shownFrom' | 'shownPrice'> {
    return p.shownCopy ? { shownCopy: true, ...(p.shownFrom ? { shownFrom: p.shownFrom } : {}), ...(p.shownPrice ? { shownPrice: p.shownPrice } : {}) } : {};
}

/**
 * What a Home row says of an Offer priced for each one (core per-item.ts): its unit, how many can be taken now and its price for all
 * of them, so the card can say "300 Beans each" and "20 left · or all for 5,500". Only where Beans are on (a count belongs with the
 * price) and only on such a listing: every other row, and an older node's, reads as it did.
 */
function eachFieldsOf(c: Ctx, p: MarketplacePost): Pick<MarketItem, 'priceType' | 'unitsLeft' | 'lot'> {
    if (!c.switches.beans || p.priceType !== 'each' || typeof p.unitsLeft !== 'number') return {};
    return { priceType: 'each', unitsLeft: p.unitsLeft, ...(p.lot ? { lot: { units: p.lot.units, price_c: p.lot.price_c } } : {}) };
}

function marketCard(c: Ctx): HomeCards['market'] | undefined {
    built('market');
    // Nearest first where the listings come that way (the global profile's "Near you") and there is a point; newest
    // first elsewhere. A distance on each wherever there is a point (every node understands one, G4).
    const near = c.point && c.switches.distanceSortDefault;
    // Kept per point and listings version for the next reader it is the same for (postsFor `keep`, home-listings.ts).
    const pool = postsFor(c, {
        types: ['offer', 'need'], limit: MARKET_POOL + 1,
        near: c.point ? { lat: c.point.lat, lng: c.point.lng } : undefined, sortByDistance: !!near, measureAtMost: c.point ? ONE_PASS_MAX_MEASURED : undefined,
    }, true).filter(p => p.status === 'active' && p.active !== false);
    const since = c.now - MARKET_DAYS * DAY_MS;
    const recent = pool.filter(p => Date.parse(p.createdAt) >= since);
    // The live pinned Offers and Needs first (at most PINS_MAX), whatever their age; the card keeps its few, the pool fills below.
    const limit = c.member ? MARKET_ITEMS : VISITOR_MARKET_ITEMS;
    const pins = pinnedPosts(c).filter(p => p.type === 'offer' || p.type === 'need').slice(0, Math.min(PINS_MAX, limit));
    const pinnedIds = new Set(pins.map(p => p.id));
    // The fortnight's listings; on a quiet community with none new, the newest there are (W1 of the 23 Dec 2026 sweep: the
    // card is drawn while a listing exists, DESIGN-home-default-fable.md §2.2 and core's HOME_DEFAULT_LIST, "photos of real
    // offers: the reason they came"; a fortnight with nothing new took it off a newcomer's Home on a node of 35 listings).
    // `total14d` still counts the fortnight's alone.
    const rows = recent.length ? recent : pool;
    const rest = starredFirst(rows.filter(p => !pinnedIds.has(p.id) && !!bounded(p.id, ID_CHARS)), listingInterestFields, c.member ? c.interests : []);
    const shown = [...pins, ...rest]
        .slice(0, limit)
        .map((p): MarketItem => ({
            // The category is only checked to be text when it is written (engine/post-fields.ts): cut like the title.
            id: p.id, type: p.type as 'offer' | 'need', title: clip(p.title, TITLE_CHARS), category: clip(String(p.category ?? ''), CATEGORY_CHARS),
            ...(c.switches.beans ? { price_c: p.price_c } : {}),
            photoUrl: p.photos?.[0] ?? null,
            ...photoFocusField(p),
            // Only where there is one, so a member's listing and every visitor's row read as before (test-home W3).
            ...(p.authorBannerUrl ? { bannerUrl: p.authorBannerUrl } : {}),
            ...(c.point ? { distanceKm: p.distanceKm ?? null } : {}),
            ...copyFieldsOf(p),
            ...eachFieldsOf(c, p),
            ...(pinnedIds.has(p.id) ? { pinned: true as const } : {}),
            ...tagsField(p),
        }));
    // The empty state (§6.1): on a node that asks for example cards, fewer than a handful of real listings in view.
    const examples = c.features.exampleListings && pool.length < EXAMPLES_BELOW;
    if (!shown.length && !examples) return undefined;
    return { items: shown, total14d: Math.min(recent.length, MARKET_POOL), more: recent.length > MARKET_POOL, ...(examples ? { examples: true as const } : {}) };
}

/**
 * "Asked near you" (DESIGN-cold-start-trades-fable.md §2.4, slice N1): the open Needs of the community the reader did not
 * write, the reader's stars first (core's rule: by category or tag) and the newest first within each, five rows, each the
 * Market card's fields.
 * The one listing a newcomer can answer with nothing (no Offer, no Beans, no confirmation), so it is the card's whole point.
 *
 * Only real, open, local Needs: `status` active (a Need already answered is `pending`), no copy a member made of a listing
 * from another community (`shownCopy`) and none a linked community's (`originNode`); read as the reader reads any listing
 * (postsFor: a group's or a direct Need only to those it is for, post-sight.ts). Where the listings come nearest first (the
 * global profile) "near" means within NEAR_COMMUNITY_KM of the reader's point, and a reader with no point is shown nothing
 * rather than a Need from the other side of the world under a name that says near. No body while there is nothing to show
 * (a card with nothing to say takes no space), never an empty box.
 */
function askedCard(c: Ctx): HomeCards['asked'] | undefined {
    built('asked');
    const nearestFirst = !!c.switches.distanceSortDefault;
    if (nearestFirst && !c.point) return undefined;
    const pool = postsFor(c, {
        types: ['need'], status: 'active', limit: ASKED_POOL,
        near: nearestFirst && c.point ? { ...c.point, radiusKm: NEAR_COMMUNITY_KM } : undefined,
        measureAtMost: nearestFirst && c.point ? ONE_PASS_MAX_MEASURED : undefined,
    }).filter(p => p.type === 'need' && p.status === 'active' && p.active !== false && p.authorPublicKey !== c.me && !p.shownCopy && !p.originNode
        && !!bounded(p.id, ID_CHARS) && !!bounded(p.createdAt, ID_CHARS)
        // Cut before the five are picked, so an old Need never takes a newer one's row (core askedStillShown).
        && askedStillShown(p.createdAt, c.now));
    // The read gives the most recently changed first; the card is the newest ASKED, so an old Need that was edited today
    // does not push a new one down. Array.sort is stable, so equal stamps keep the read's order.
    const newest = [...pool].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const items = starredFirst(newest, listingInterestFields, c.interests).slice(0, ASKED_ITEMS).map((p): NeedItem => ({
        // Who asked, as the Market's card names them to the same reader: two neighbours' Needs can read the same.
        ...(clipName(p.authorCallsign) ? { by: clipName(p.authorCallsign) } : {}),
        id: p.id, title: clip(p.title, TITLE_CHARS), category: clip(String(p.category ?? ''), CATEGORY_CHARS),
        ...(c.switches.beans ? { price_c: p.price_c } : {}),
        ...(typeof p.priceType === 'string' && bounded(p.priceType, ID_CHARS) ? { priceType: p.priceType } : {}),
        createdAt: p.createdAt,
        photoUrl: p.photos?.[0] ?? null,
        ...photoFocusField(p),
        ...tagsField(p),
    }));
    return items.length ? { items } : undefined;
}

/**
 * A saved search (type `search`, the card frame's design §4): the first few listings matching the words, kind,
 * category and distance stored in the member's layout, read as the Market's own search reads them (`query`), within
 * `km` of the member's point when there is one, and in the Market's own order for this node: the newest first, nearest
 * first only where the Market's listings come that way (the global profile's `distanceSortDefault`, as the posts route
 * orders a read with a point and no `sort`). Always a body, even with no rows: a search that finds nothing is a
 * fact the member asked for. The words are expanded with core's synonyms before the read, as the Market expands them
 * before it asks (`searchTermsFor`), so "eggs" finds what the Market's search finds; `q` in the answer is the words
 * the member typed.
 */
function searchCard(c: Ctx, settings?: Record<string, unknown>): SearchCard {
    built('search');
    const s = readSearchSettings(settings);
    const near = c.point && s.km ? { ...c.point, radiusKm: s.km } : undefined;
    // Words that expand to nothing (蛋, "!!!") are searched as typed, never an unfiltered read under the member's words.
    const query = searchTermsFor(s.q).join(' ');
    // Words that leave nothing FTS5 can ask (quote marks alone) find nothing: never every listing under them. With tags
    // saved beside them, the tags still find.
    if (s.q.trim() && !query && !s.tags) return { q: s.q, kind: s.kind, category: s.category ?? null, km: near ? s.km! : null, items: [], more: false };
    // The tag ids the app resolved the words to when the card was saved (core readSearchSettings, at most 5): a listing
    // tagged with one, or with a tag under one, is found as a listing holding the words is (DESIGN-owner-seeding-tags §4.7).
    const pool = postsFor(c, {
        types: s.kind === 'any' ? ['offer', 'need'] : [s.kind], status: 'active', category: s.category, query: query || undefined, tags: s.tags, limit: SEARCH_ITEMS + 1,
        near, sortByDistance: !!near && c.switches.distanceSortDefault, measureAtMost: near ? ONE_PASS_MAX_MEASURED : undefined,
    }).filter(p => p.status === 'active' && p.active !== false && !!bounded(p.id, ID_CHARS));
    const items = pool.slice(0, SEARCH_ITEMS).map((p): MarketItem => ({
        id: p.id, type: p.type as 'offer' | 'need', title: clip(p.title, TITLE_CHARS), category: clip(String(p.category ?? ''), CATEGORY_CHARS),
        ...(c.switches.beans ? { price_c: p.price_c } : {}),
        photoUrl: p.photos?.[0] ?? null,
        ...photoFocusField(p),
        ...(p.authorBannerUrl ? { bannerUrl: p.authorBannerUrl } : {}),
        ...(near ? { distanceKm: p.distanceKm ?? null } : {}),
        ...copyFieldsOf(p),
        ...eachFieldsOf(c, p),
    }));
    return { q: s.q, kind: s.kind, category: s.category ?? null, km: near ? s.km! : null, items, more: pool.length > SEARCH_ITEMS };
}

/**
 * The Decide card, by its `show` setting (the card frame's design §4, "My votes"; core readDecideSettings, tolerant, the
 * default `counts` is the card as it always was):
 * - `counts`: the three soonest-closing open Decisions, the first open poll and the count of polls;
 * - `open`: the same, with up to five Decisions;
 * - `mine`: only the open Decisions the signer voted in or proposed, soonest closing first, up to five, and nothing of polls
 *   (they are the Market's). No body when none is the signer's, as when nothing is open.
 * The rows are the same shape in all three (each says whether the signer has voted), so an app that doesn't know the
 * setting draws them as it draws `counts`.
 */
function decideCard(c: Ctx, settings?: Record<string, unknown>): HomeCards['decide'] | undefined {
    built('decide');
    const { show } = readDecideSettings(settings);
    // The community's Decisions only: this card opens Commons → Decide, which never lists a keepers' vote. The Needs-you
    // line carries those and lands on the enterprise (lands=enterprise). A branch's vote only to an app that draws it
    // (lands=branch-vote), as the decisions list it opens serves it (routes/commons.ts drawsBranchVotes): an older app is
    // never shown a row it can't open, nor counts it.
    const open = decisionsOn()
        ? getOpenDecisions()
            .filter(d => !madeWithoutVote(d) && Date.parse(d.opensAt) <= c.now && Date.parse(d.closesAt) > c.now
                && (c.lands.has('branch-vote') || !isBranchVote(d)))
        : [];
    // W3 (§2): the rows, soonest closing first, each saying whether the signer has voted (their own ballots only: a
    // Decision is a secret ballot).
    const ballots = open.length ? getOwnDecisionVotes(c.me!, open.map(d => d.id)) : new Map<string, unknown>();
    const rowsOf = (list: typeof open): DecideItem[] => [...list]
        .filter(d => !!bounded(d.id, ID_CHARS) && !!bounded(d.closesAt, ID_CHARS))
        .sort((a, b) => Date.parse(a.closesAt) - Date.parse(b.closesAt))
        .slice(0, HOME_DECIDE_ROWS[show])
        .map((d): DecideItem => {
            const figures = d.effect === 'forgive_debt' ? forgiveDebtFigures(d.params) : null;
            return {
                id: d.id, title: clip(titleForMembers(d), TITLE_CHARS), closesAt: d.closesAt, voted: ballots.has(d.id),
                ...(figures ? { effect: 'forgive_debt' as const, params: figures } : {}),
            };
        });
    const soonestOf = (list: typeof open) => list.map(d => d.closesAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;

    if (show === 'mine') {
        // Voted in, or proposed by the signer (a Decision the node opened itself has the node as its author: nobody's proposal).
        const mine = open.filter(d => ballots.has(d.id) || d.authorPubkey === c.me);
        if (!mine.length) return undefined;
        return { open: mine.length, soonestClosesAt: soonestOf(mine), polls: 0, pollsMore: false, items: rowsOf(mine), poll: null };
    }

    const polls = withoutBlocked(c, getPosts({ type: 'poll', viewerPubkey: c.me!, limit: POLL_POOL + 1, neighbourhood: getProfileSwitches().openMembership || undefined, withoutTier: true }))
        .filter(p => p.status === 'active' && !!p.pollClosesAt && Date.parse(p.pollClosesAt) > c.now);
    if (!open.length && !polls.length) return undefined;
    // The first open poll, its question as asked: the newest live pinned one when there is one (read by id, so it is the first
    // whatever its age), else the soonest closing, except that a 30- or 90-day poll the signer has already answered sits below
    // every poll still waiting for their vote (@beanpool/core decidePollOrder): `userVotedOptionId` is their open vote's choice,
    // `pollAnswered` a sealed poll's mark that they answered. Both are the signer's own, as getPosts reads them.
    const pinnedPoll = pinnedPosts(c).find(p => p.type === 'poll' && !!bounded(p.pollClosesAt, ID_CHARS));
    const firstPoll = pinnedPoll ?? decidePollOrder(
        polls.filter(p => !!bounded(p.id, ID_CHARS) && !!bounded(p.pollClosesAt, ID_CHARS)),
        p => !!p.userVotedOptionId || p.pollAnswered === true,
    )[0];
    return {
        open: open.length, soonestClosesAt: soonestOf(open), polls: Math.min(polls.length, POLL_POOL), pollsMore: polls.length > POLL_POOL,
        items: rowsOf(open), poll: firstPoll ? { id: firstPoll.id, title: clip(firstPoll.title, TITLE_CHARS), closesAt: firstPoll.pollClosesAt!, ...(firstPoll === pinnedPoll ? { pinned: true as const } : {}) } : null,
    };
}

/** A chat's last line as "Your groups" carries it (GroupLastLine): every text cut, a locked line's bytes only while short. */
function lastLineOf(m: YourChatLastMessage | null): GroupLastLine | null {
    if (!m || !bounded(m.timestamp, ID_CHARS)) return null;
    const l = m.locked;
    const short = !!l && l.ciphertext.length + l.nonce.length + (l.metadata?.length ?? 0) <= LOCKED_LINE_CHARS;
    return {
        who: m.authorCallsign === null ? null : servedName(m.authorCallsign), at: m.timestamp, text: clip(m.text, TITLE_CHARS),
        ...(l && short ? { locked: { ciphertext: l.ciphertext, nonce: l.nonce, metadata: l.metadata } } : {}),
    };
}

function groupsCard(c: Ctx): HomeCards['groups'] | undefined {
    built('groups');
    const all = chats(c).items;
    if (!all.length) return undefined;
    const items = [...all]
        .sort((a, b) => (b.unreadCount - a.unreadCount) || (b.lastActivityAt || '').localeCompare(a.lastActivityAt || ''))
        .slice(0, GROUP_ITEMS)
        .map(g => ({
            id: g.conversationId, kind: g.kind as 'group' | 'enterprise' | 'event', name: clip(g.name, NAME_CHARS), unread: g.unreadCount, muted: muted(g.mute, c.now),
            // W3 (§2): its last line, from the list of chats the signer is in (listYourChats): a chat's own members only.
            last: lastLineOf(g.lastMessage),
        }));
    return { items, total: all.length };
}

/** A stored line as a chat's own read serves it (engine Message, a thread's message), as far as a chat card reads it. */
interface ChatRow {
    id: string; authorPubkey: string; authorCallsign?: string | null; ciphertext: string; nonce: string; type: string;
    systemType?: string | null; metadata?: string | null; timestamp: string;
}

/**
 * A line as the chat card carries it (core HomeChatLine): opened by nobody here. A system line or a `plaintext-v1` one, which
 * the node stores readable, as its words, cut; any other (a direct message, a locked group line) as its bytes exactly as
 * stored while ciphertext, nonce and metadata come to LOCKED_LINE_CHARS at most, else `🔒 Message` and no bytes. A line
 * whose id, time, author or kind is longer than any the node writes (a peer's) is left out.
 */
function chatLineOf(r: ChatRow): HomeChatLine | null {
    const id = bounded(r.id, ID_CHARS), at = bounded(r.timestamp, ID_CHARS), author = bounded(r.authorPubkey, ID_CHARS), type = bounded(r.type, ID_CHARS);
    if (!id || !at || !author || !type) return null;
    const who = author === 'SYSTEM' ? null : (servedName(r.authorCallsign) || clipName(getMember(author)?.callsign) || author.slice(0, 8));
    const line = { id, author, who, at, type, systemType: type === 'system' ? bounded(r.systemType, ID_CHARS) : null };
    const metadata = r.metadata ?? null;
    if (type === 'system' || r.nonce === 'plaintext-v1') {
        const words = type === 'system' ? String(r.ciphertext ?? '') : Buffer.from(String(r.ciphertext ?? ''), 'base64').toString('utf8');
        return { ...line, text: clip(words, TITLE_CHARS), metadata: type === 'system' ? systemMetadataOf(line.systemType, metadata) : bounded(metadata, LOCKED_LINE_CHARS) };
    }
    const fits = String(r.ciphertext ?? '').length + String(r.nonce ?? '').length + (metadata?.length ?? 0) <= LOCKED_LINE_CHARS;
    return fits ? { ...line, sealed: { ciphertext: r.ciphertext, nonce: r.nonce, metadata } } : { ...line, text: LOCKED_PREVIEW };
}

/**
 * A node line's data as the chat card carries it: whole while it is LOCKED_LINE_CHARS at most. A deal line's that is longer
 * (a settled dispute's, whose admin gave a long reason: nothing caps it) keeps only the fields both apps word it from (core
 * DEAL_LINE_FIELDS), the reason only while they still fit, so the card keeps the ruling, the figure and the name rather
 * than "An admin settled the dispute." (sweep B18 r2). Any other line's longer data: none, as before.
 */
function systemMetadataOf(systemType: string | null, metadata: string | null): string | null {
    const whole = bounded(metadata, LOCKED_LINE_CHARS);
    if (whole !== null || metadata === null || !(DEAL_LINE_TYPES as readonly string[]).includes(systemType ?? '')) return whole;
    let data: unknown;
    try { data = JSON.parse(metadata); } catch { return null; }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const keep = (fields: readonly string[]) => JSON.stringify(Object.fromEntries(fields
        .filter(f => Object.prototype.hasOwnProperty.call(data, f)).map(f => [f, (data as Record<string, unknown>)[f]])));
    return bounded(keep(DEAL_LINE_FIELDS), LOCKED_LINE_CHARS) ?? bounded(keep(DEAL_LINE_FIELDS.filter(f => f !== 'reason')), LOCKED_LINE_CHARS);
}

const chatLinesOf = (rows: ChatRow[]): HomeChatLine[] => rows.map(chatLineOf).filter((l): l is HomeChatLine => l !== null);

/**
 * A direct chat on the card: the other person's name and key, their lines and the member's own (withheld ones included),
 * oldest first. The key (`peer`) is what the web builds the chat's key context from (slice C3): the conversations list
 * tells a participant the same.
 */
function directChat(c: Ctx, id: string, other: string | null, rows: ChatRow[], unread: number): HomeChatCard {
    const name = other ? getMember(other)?.callsign : null;
    const peer = bounded(other, ID_CHARS);
    return {
        kind: 'dm', name: clipName(name) || null, unread, muted: muted(getChatMutesFor(c.me!).get(id), c.now), lines: chatLinesOf(rows),
        ...(peer ? { peer } : {}),
    };
}

/**
 * A chat the member pinned (type `chat`, scratch/fable-design/DESIGN-home-chosen-chat-fable.md §1–§3): answered only
 * while they are in it now, as the chat's own read answers them, and otherwise `gone` with no name and no line, so an id
 * they guessed or one they have left tells them nothing.
 *   - a group's, an enterprise's or an event's chat: one in their list of chats (listYourChats: an active membership, a
 *     keepership, the host or Going while the chat is readable), an event's re-checked (canReadEventThread, chatHiddenFrom);
 *     its lines through the chat's own read (a group's leaves out lines sealed before their membership, fromEpochOf);
 *   - a direct chat: one they are a participant of, never a request waiting for them or one they ignored (heldFromUnread,
 *     the rule that keeps it out of their chats and their badge); their own withheld lines among the rest, and a
 *     conversation kept for them alone is theirs, as GET /api/messages/:id answers it, so nothing on Home says that the
 *     other person blocked them (engine/withheld-lines.ts).
 * The last CHAT_LINES as stored (chatLineOf), the unread count their chats list gives, and whether they muted it. The
 * settings come from the member's own stored layout, never the request (cardsToBuild). With nothing picked, no card.
 */
function chatCard(c: Ctx, settings?: Record<string, unknown>): HomeChatCard | undefined {
    built('chat');
    const s = readChatSettings(settings);
    if (!homeChatPicked(s)) return undefined;
    const card = pinnedChat(c, s.conversationId);
    // The chat stamp (buildHome): the newest line shown, so a new line in a pinned chat moves the tag.
    const newest = 'lines' in card ? card.lines[card.lines.length - 1] : undefined;
    (c.pinnedChats ??= []).push(`${s.conversationId} ${newest ? `${newest.at} ${newest.id}` : ''}`);
    return card;
}

function pinnedChat(c: Ctx, id: string): HomeChatCard {
    const me = c.me!;
    const mine = chats(c).items.find(g => g.conversationId === id);
    if (mine) {
        if (mine.kind === 'event') {
            let readable = false;
            try { readable = canReadEventThread(loadEventForThread(id), me); } catch { /* no such event: not readable */ }
            if (!readable || chatHiddenFrom({ id, type: 'event_thread' }, me)) return { gone: 'left' };
        }
        const rows: ChatRow[] = mine.kind === 'group' ? getGroupThreadMessages(id, me, CHAT_LINES, 0)
            : mine.kind === 'event' ? getEventThreadMessages(id, CHAT_LINES, 0) : getEnterpriseThreadMessages(id, CHAT_LINES, 0);
        return { kind: mine.kind, name: clip(mine.name, NAME_CHARS), unread: mine.unreadCount, muted: muted(mine.mute, c.now), lines: chatLinesOf(rows) };
    }
    const conv = getConversation(id);
    // An event's chat nobody has posted in yet is not in their list (engine/event-thread.ts chatListedFor; Marty, 16 Nov
    // 2026), but its reader still has it where they pinned it: its card, with no lines (never 'left', which they haven't).
    if (conv?.type === 'event_thread') {
        let row: ReturnType<typeof loadEventForThread> | null = null;
        try { row = loadEventForThread(id); } catch { /* no such event: answered below */ }
        if (row && canReadEventThread(row, me) && !chatHiddenFrom(conv, me) && !isEventThreadExpired(row)) {
            return { kind: 'event', name: clip(row.title, NAME_CHARS), unread: 0, muted: muted(getChatMutesFor(me).get(id), c.now), lines: chatLinesOf(getEventThreadMessages(id, CHAT_LINES, 0)) };
        }
    }
    if (!conv) {
        const kept = withheldConversationOwnedBy(id, me);
        return kept ? directChat(c, id, kept.other_pubkey, pageWithOwnWithheld(id, me, CHAT_LINES, 0, () => []), 0) : { gone: 'left' };
    }
    if (conv.type !== 'dm' || !conv.participants.includes(me)) {
        // An event's chat they had a seat in, while the event isn't there for them (hidden by reports, out of their sight).
        return { gone: conv.type === 'event_thread' && conv.participants.includes(me) && chatHiddenFrom(conv, me) ? 'hidden' : 'left' };
    }
    if (heldFromUnread(me).has(id)) return { gone: 'request' };
    const rows = pageWithOwnWithheld(id, me, CHAT_LINES, 0, (limit, offset) => getConversationMessages(id, limit, offset));
    return directChat(c, id, conv.participants.find(p => p !== me) ?? null, rows, getListedUnreadCounts(me)[id] ?? 0);
}

function joinedCard(c: Ctx): HomeCards['joined'] | undefined {
    built('joined');
    const since = iso(c.now - JOINED_DAYS * DAY_MS);
    // People who joined this week and are here now: no enterprise, no visitor's row, nobody pruned or suspended, no system
    // row (SYSTEM, which posts the node's own lines), and not the reader. The members list shows each of them to members already (joinedAt, a keyed face).
    const rows = db.prepare(`SELECT public_key, callsign, avatar_ref, area_lat, area_lng FROM members
                              WHERE joined_at >= ? AND status = 'active' AND COALESCE(is_treasury, 0) = 0 AND COALESCE(is_visitor, 0) = 0
                                AND length(public_key) = 64 AND public_key NOT GLOB '*[^0-9a-f]*' AND public_key != ?
                              ORDER BY joined_at DESC`).all(since, c.me!) as
        { public_key: string; callsign: string; avatar_ref: string | null; area_lat: number | null; area_lng: number | null }[];
    if (c.switches.guestListingsOnly) {
        // The global node (§3.1, §13 Q4): a count by area, never a name. Within 50 km of the reader's point, from each
        // person's own coarse area (G4), or everyone this week where the reader gave none and has set none.
        const p = c.point;
        const count = p ? rows.filter(r => r.area_lat != null && r.area_lng != null && haversineKm(p.lat, p.lng, r.area_lat, r.area_lng) <= JOINED_RADIUS_KM).length : rows.length;
        return count ? { count7d: count, radiusKm: p ? JOINED_RADIUS_KM : null } : undefined;
    }
    if (!rows.length) return undefined;
    return { count7d: rows.length, radiusKm: null, names: rows.slice(0, JOINED_NAMES).map(r => ({ callsign: clipName(r.callsign), avatarUrl: bounded(avatarUrlOf(r.public_key, r.avatar_ref), URL_CHARS) })) };
}

function pulseCard(c: Ctx): HomeCards['pulse'] | undefined {
    built('pulse');
    const since = c.now - PULSE_DAYS * DAY_MS;
    const recent = getPulseFeed({ limit: PULSE_POOL }).items.filter(i => !!i.publishedAt && Date.parse(i.publishedAt) >= since);
    // An item whose id or platform a feed or a peer made long is left out; its link, past URL_CHARS, is no link (the
    // harvester stores a feed's links uncut: pulse-submit's MAX_ITEM_URL_LENGTH is for submissions).
    const usable = recent.filter(i => !!bounded(i.id, ID_CHARS) && !!bounded(i.platform, ID_CHARS));
    // By its channel's category alone: a Pulse item carries no tags, so a theme star never moves it.
    const items = starredFirst(usable, i => ({ category: i.category }), c.interests).slice(0, PULSE_ITEMS).map(i => ({
        id: i.id, title: i.title === null ? null : clip(i.title, TITLE_CHARS), platform: i.platform, callsign: clipName(i.callsign),
        category: clip(String(i.category ?? ''), CATEGORY_CHARS), url: bounded(i.url, URL_CHARS),
        // Through the node's own proxy (an <img> can't sign; no member's address reaches a CDN), as the Pulse screen.
        thumbnailUrl: i.thumbnailUrl ? `/api/pulse/items/${encodeURIComponent(i.id)}/thumbnail` : null,
        // W3 (§2): "by Riverside Ceramics · 3 h ago".
        publishedAt: bounded(i.publishedAt, ID_CHARS),
    }));
    return items.length ? { items } : undefined;
}

/** A circulation fee's line (the demurrage row engine/audit.ts persistDecayEvents writes): no trade, counted apart. */
const isCirculationFee = (t: { id: string; to: string }) => t.to === 'COMMONS_POOL' && t.id.startsWith('demurrage_');

/**
 * The month's trades on an account (W6 of the 23 Dec 2026 sweep): the deals it finished since the month began, buying or
 * selling, never with itself, as `community.tradesThisMonth` counts the community's, the profile counts a finished deal and
 * Commons asks for one before a proposal (hasCompletedTrade). One deal is one trade, however many ledger lines it wrote:
 * Beans held in trust, a top-up, a refund, a payout and its fee are no trade of their own, and a hold that came back is none.
 */
function dealsDoneOf(account: string, now: number): number {
    return (db.prepare(`SELECT COUNT(*) AS c FROM marketplace_transactions
                        WHERE status = 'completed' AND completed_at >= ? AND (buyer_pubkey = ? OR seller_pubkey = ?) AND buyer_pubkey != seller_pubkey`)
        .get(monthStartOf(now), account, account) as { c: number }).c;
}

/** A ledger line as a month reads it: who paid whom, the Beans that left the payer, the fee the payee did not get (hundredths). */
export interface MonthLine { from: string; to: string; amount_c: number; fee_c?: number }

/**
 * The Beans `account` put into trust this month that came back to it this month, whole hundredths (W6 of the 23 Dec 2026
 * sweep): per deal's escrow account, the smaller of what went in and what came back, so Beans held for a deal and refunded
 * are neither in nor out of the month; what stayed in trust, or went on to the other party, is out, and a payout from a
 * deal the account sold is in. A refund of a hold from an earlier month is in: the Beans came back this month.
 */
export function heldAndBack_c(account: string, lines: readonly MonthLine[]): number {
    const into = new Map<string, number>(), back = new Map<string, number>();
    for (const t of lines) {
        if (t.from === account && isEscrowAccount(t.to)) into.set(t.to, (into.get(t.to) ?? 0) + t.amount_c);
        else if (t.to === account && isEscrowAccount(t.from)) back.set(t.from, (back.get(t.from) ?? 0) + t.amount_c - (t.fee_c || 0));
    }
    let both = 0;
    for (const [escrow, held] of into) both += Math.min(held, back.get(escrow) ?? 0);
    return both;
}

/** An account's lines into and out of trust since the month began (an enterprise's book is read whole; this reads only these). */
function trustLinesOf(account: string, now: number): MonthLine[] {
    return (db.prepare(`SELECT from_pubkey, to_pubkey, amount_c, fee_c FROM transactions
                        WHERE timestamp >= ? AND ((from_pubkey = ? AND to_pubkey LIKE 'escrow\\_%' ESCAPE '\\') OR (to_pubkey = ? AND from_pubkey LIKE 'escrow\\_%' ESCAPE '\\'))`)
        .all(monthStartOf(now), account, account) as { from_pubkey: string; to_pubkey: string; amount_c: number; fee_c: number }[])
        .map(r => ({ from: r.from_pubkey, to: r.to_pubkey, amount_c: r.amount_c, fee_c: r.fee_c }));
}

/**
 * The signer's own month on the ledger (W3, §2), from their own history as GET /api/ledger/transactions reads it for them
 * (getTransactions, newest first, one bounded read): the lines since the month began, Beans in as the ledger credited
 * them (net of a payment's fee), out as sent, less Beans held in trust that came back (heldAndBack_c), and the circulation
 * fees apart. Its trades are the deals finished this month (dealsDoneOf), never its lines.
 */
function ownMonthOf(me: string, now: number): NonNullable<HomeCards['beans']>['month'] {
    const since = Date.parse(monthStartOf(now));
    const read = getTransactions(me, MONTH_LINES + 1);
    const lines = read.slice(0, MONTH_LINES).filter(t => Date.parse(t.timestamp) >= since);
    let beansIn = 0, beansOut = 0, fees = 0;
    for (const t of lines) {
        if (isCirculationFee(t)) { fees += t.amount_c; continue; }
        if (t.to === me) beansIn += t.amount_c - (t.fee_c || 0);
        if (t.from === me) beansOut += t.amount_c;
    }
    const back = heldAndBack_c(me, lines);
    // A line past the read that is still this month's: the month holds more than MONTH_LINES, and these are its newest.
    const more = read.length > MONTH_LINES && Date.parse(read[MONTH_LINES].timestamp) >= since;
    return { trades: dealsDoneOf(me, now), in_c: beansIn - back, out_c: beansOut - back, fees_c: fees, more };
}

/** H0b: the signer's own Beans and nothing else, where Beans are on; W3: their own month too. */
function beansCard(c: Ctx): HomeCards['beans'] | undefined {
    built('beans');
    if (!c.switches.beans) return undefined;
    const b = getBalance(c.me!);
    // Room to spend: down to the floor they may use (credit-model), never below nothing.
    return {
        balance_c: b.balance_c, room_c: Math.max(0, b.balance_c - b.usableFloor_c), tier: b.tier.name, activated: b.activated, frozen: b.frozen,
        month: ownMonthOf(c.me!, c.now),
    };
}

function noticesCard(c: Ctx): HomeCards['notices'] | undefined {
    built('notices');
    const unseen = listKeptNotices(c.me!, { unseenOnly: true });
    if (!unseen.length) return undefined;
    // The newest: the list is oldest first.
    const n = unseen[unseen.length - 1];
    return { unseen: unseen.length, first: { id: n.id, title: clip(n.title, TITLE_CHARS), line: clip((n.body || '').split('\n')[0], TITLE_CHARS) } };
}

/**
 * The pages Learn shows this reader (engine/knowledge.ts showingTo: Learn's own rule, so the figure and the card count what
 * Learn lists), read once per answer; null where Learn is off for the reader or they don't read as a member here. Learn is
 * members only: a suspended member, a visitor and the global community get none.
 */
function learnPagesFor(c: Ctx): MarketplacePost[] | null {
    if (!c.member || !c.me || c.features.knowledge !== true || c.switches.guestListingsOnly) return null;
    c.knowledge ??= showingTo(c.me);
    return c.knowledge;
}

/** Characters of a row's first line on the Learn card: a line, not the page (the answer stays a few kilobytes). */
const LEARN_LINE_CHARS = 140;

/**
 * "Learn something local" (DESIGN-local-knowledge-amend-fable.md §3.6, slice K7): up to three pages, the newest of the last
 * 14 days first and marked new, then the node's pick for the day (engine/knowledge.ts learnHomeRows), each opening its page.
 * An owner or admin also gets the members' suggestions waiting (`toCheck`, for an app that opens To check: lands=learn, as
 * the Needs-you line), and, while Learn holds nothing, `first` (their row "Add the first thing worth knowing about
 * {community}"). A member with nothing to show gets no card.
 */
function learnCard(c: Ctx): HomeLearnCard | undefined {
    built('learn');
    const pages = learnPagesFor(c);
    if (!pages) return undefined;
    const rows = learnHomeRows(pages, c.now).map(r => ({ ...r, title: clip(r.title, TITLE_CHARS), line: clip(r.line, LEARN_LINE_CHARS) }));
    const checker = checksKnowledge(c.me!);
    const toCheck = checker && c.lands.has('learn') ? knowledgeDraftCount() : 0;
    const first = checker && pages.length === 0;
    if (rows.length === 0 && toCheck === 0 && !first) return undefined;
    return { rows, ...(toCheck > 0 ? { toCheck } : {}), ...(first ? { first: true as const } : {}) };
}

function communityCard(c: Ctx): HomeCards['community'] {
    built('community');
    const config = getLocalConfig();
    const counts = getPublicCommunityInfo();
    const out: Omit<NonNullable<HomeCards['community']>, 'listings'> = { name: config.communityName || config.callsign || null, members: counts.memberCount };
    // A community total, public by rule (privacy-defaults-2026-09-28): trades completed since the month began (UTC).
    if (c.switches.escrow) {
        out.tradesThisMonth = (db.prepare("SELECT COUNT(*) AS c FROM marketplace_transactions WHERE status = 'completed' AND completed_at >= ?").get(monthStartOf(c.now)) as { c: number }).c;
    }
    if (c.switches.directoryMirror) out.communities = listedCommunityCount();
    // The community's own place, rounded to about a kilometre, for what is worked out on the device (sun and moon, the garden):
    // to a member only, never in a visitor's answer. The worldwide community has no place of its own (wherever its
    // server sits), so there the card uses the member's area (decided by Marty, 9 Oct 2026).
    const place = communityPin();
    if (c.member && getNodeProfile() !== 'global' && place) {
        out.place = { lat: Math.round(place.lat * 100) / 100, lng: Math.round(place.lng * 100) / 100 };
    }
    // W3 (§2): the public board's live listings (getActivePostCount, the same count /api/community/info gives), to anyone
    // answered, after every field above, so a visitor's answer is what it was with this one added; then, to a member who
    // reads as one on a local community (the global profile's figures are members, communities and listings), the rest.
    const card: NonNullable<HomeCards['community']> = { ...out, listings: counts.postCount, ...(c.member && !c.switches.guestListingsOnly ? memberFigures(c, counts.commonsBalance_c) : {}) };
    // "{n} things worth knowing" (slice K7): the pages Learn shows this member, from 1, only where Learn is on. A field an
    // app from before it never reads, so its card is what it was. A read that fails leaves the figure out, never the card:
    // buildHome drops a card whose builder throws, and this one holds Add a card and Arrange.
    try {
        const pages = learnPagesFor(c);
        if (pages && pages.length > 0) card.knowledge = pages.length;
    } catch (e) {
        console.warn('[Home] the community card\'s Learn figure could not be read:', (e as Error)?.message || e);
    }
    // A figure that is zero is not written (DESIGN-home-default-fable.md §2.7): "0 joined this week", "Commons pot 0 Beans"
    // and "0 trades this month" go. `members` and `listings` stay: every app reads them, and a community of one has its
    // own words. Trades and communities of 0 are left out, as on a node that has no such figure at all. A member's three
    // (who joined, events, the pot) are sent as null instead: present, so the phone's community card, which picks its
    // rows by whether any of the three is there (HomeCardBodies.tsx CommunityBody, in every installed build), keeps its
    // rows and its "12 listings"; and written by no app, each of which writes a figure only when it is a number. Left
    // out, a quiet week dropped that card to one line with no listings (review of #3110).
    for (const key of ZERO_LEFT_OUT) if (card[key] === 0) delete card[key];
    for (const key of ZERO_SENT_EMPTY) if (card[key] === 0) card[key] = null;
    // The owners' welcome for new members (onboarding slice S6): to a reader who reads as a member only, never to a visitor or
    // a suspended member, last, so every other answer is what it was. Null where they wrote none: present, so an app can tell
    // a community with none (an owner is asked to write one) from a server from before it, which answers no field. A read
    // that fails leaves it out, never the card, as the Learn figure above.
    if (c.member) {
        try {
            card.welcome = readCommunityWelcome();
        } catch (e) {
            console.warn('[Home] the community\'s welcome could not be read:', (e as Error)?.message || e);
        }
    }
    return card;
}

/** The community card's figures left out when they are zero (§2.7). */
const ZERO_LEFT_OUT = ['tradesThisMonth', 'communities'] as const;
/** A member's figures sent as null when they are zero (§2.7): the phone's card picks its rows by their presence. */
const ZERO_SENT_EMPTY = ['joined7d', 'eventsSoon', 'commonsPot_c'] as const;

/**
 * A local community's figures for a member (W3, §2): who joined this week by Who joined's rules (no enterprise, no
 * visitor's row, nobody pruned or suspended, no system row), the reader included: a community total, as `members` beside
 * it counts the reader, where the Joined card leaves the reader out (its faces are the people new to them; second
 * review of #2416); the events coming up in the next fortnight by the Events card's rule (PostFilter.upcomingUntil: running now
 * or starting by then, so a market week counts for its whole run; review of #2416), on idx_posts_event_start, counted
 * over the public board as the listings are, and with the board's author rules as the card reads it (getPosts with no
 * author): no host on holiday, no paused or winding-up enterprise (second review of #2416), and a copy counted whoever
 * wrote it (engine/event-copy.ts); and where Beans are on the
 * Commons pot, in whole Beans as the card says it ("Commons pot 310 Beans"), so the 1.5% a trade between any two members
 * pays in, or a circulation fee, moves nobody else's Home (its tag) until the pot moves by a Bean. Sent as hundredths
 * (commonsPot_c) that are always whole Beans: the pot's figure with its hundredths dropped, toward zero, so the card
 * never says the pot holds more than it does.
 */
function memberFigures(c: Ctx, commonsBalance: number): Pick<NonNullable<HomeCards['community']>, 'joined7d' | 'eventsSoon' | 'commonsPot_c'> {
    const joined7d = (db.prepare(`SELECT COUNT(*) AS c FROM members
                                   WHERE joined_at >= ? AND status = 'active' AND COALESCE(is_treasury, 0) = 0 AND COALESCE(is_visitor, 0) = 0
                                     AND length(public_key) = 64 AND public_key NOT GLOB '*[^0-9a-f]*'`).get(iso(c.now - JOINED_DAYS * DAY_MS)) as { c: number }).c;
    const eventsSoon = (db.prepare(`SELECT COUNT(*) AS c FROM posts p
                                     WHERE type = 'event' AND event_start_at IS NOT NULL AND event_start_at <= ? AND COALESCE(event_end_at, event_start_at) > ?
                                       AND active = 1 AND status = 'active'
                                       AND (audience_scope IS NULL OR audience_scope = 'public') AND hidden_by_reports_at IS NULL
                                       AND COALESCE(event_state, '') != 'cancelled'
                                       AND (${UNNAMED_COPY_SQL} OR (author_pubkey NOT IN (${ON_HOLIDAY_SQL})
                                            AND author_pubkey NOT IN (SELECT m.public_key FROM members m WHERE NOT (${ENTERPRISE_ON_BOARD_SQL}))))`).get(iso(c.now + EVENT_DAYS * DAY_MS), iso(c.now)) as { c: number }).c;
    return { joined7d, eventsSoon, ...(c.switches.beans ? { commonsPot_c: commonsBalance - (commonsBalance % HUNDREDTHS_PER_BEAN) } : {}) };
}

// ── the answer ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** Which cards each part of a reader may have (the module's header). */
const OWN_CARDS: ReadonlySet<string> = new Set(['needs', 'safety', 'steps', 'deals', 'enterprise', 'shop', 'groups', 'chat', 'beans', 'notices']);
const COMMUNITY_CARDS: ReadonlySet<string> = new Set(['find', 'events', 'market', 'asked', 'learn', 'search', 'decide', 'joined', 'pulse']);

/** A card type's builder: the reader, and the instance's settings through its type's reader (absent for a type with none). */
type Builder = (c: Ctx, settings?: Record<string, unknown>) => unknown;
/** By type. A type with no builder here (one the apps draw, or one newer than this node) is kept in the layout and not built. */
const BUILDERS: Partial<Record<string, Builder>> = {
    search: searchCard, chat: chatCard,
    needs: needsCard, safety: safetyCard, find: findCard, steps: stepsCard, deals: dealsCard, enterprise: enterpriseCard, shop: shopCard,
    events: eventsCard, market: marketCard, asked: askedCard, learn: learnCard, decide: decideCard, groups: groupsCard, joined: joinedCard, pulse: pulseCard,
    beans: beansCard, notices: noticesCard, community: communityCard,
};

/**
 * The cards whose catalogue entry (core home-frame.ts `onNode`) says this node shows them only with its money, enterprise
 * or Decide switches, never on the worldwide community: none is built where that says no, whoever asks. A first read from
 * an app holding no answer yet asks for the default list (DESIGN-home-default-fable.md §2.2), Your Beans, Your deals and
 * Decide among it, before it can know which node this is (the web's first read sends no `cards=`, so the node picks that
 * list itself); a builder that ran for them here would be a body nobody draws (review of #1699, finding 5: Decide's polls
 * query on global). `facts` is the answer's own `profile` and `features`, so this is the apps' `cardOnNode` for these four.
 */
const GATED_BY_NODE: ReadonlySet<string> = new Set(['beans', 'deals', 'enterprise', 'decide']);
function shownHere(type: string, facts: HomeNodeFacts): boolean {
    if (!GATED_BY_NODE.has(type)) return true;
    return homeCardType(type)?.onNode(facts) === true;
}

/** Whether this reader may have this card at all: their own cards, the community's, or the visitors' subset. */
function mayHave(c: Ctx, id: string): boolean {
    if (id === 'community') return true;
    if (OWN_CARDS.has(id)) return c.own;
    if (COMMUNITY_CARDS.has(id)) return c.member || (c.guestView && VISITOR_CARDS.has(id));
    return false;
}

/**
 * The cards to compute: those asked for, or, with no `cards=`, every card but the ones the member's own layout hides
 * (never `needs` or `community`, nor `find` in a member's first 30 days), so a first landing with no copy of the layout
 * on the phone still skips a hidden card's work.
 */
/** A card type's id is built as that type whichever way it is asked (a stored instance with another type under it gets none of
 *  its settings): one stored layout, one body per key, with or without `cards=` (review of #1697, finding 3). */
const asBuilt = (id: string, card: HomeCardInstance | undefined): HomeCardInstance => card && card.type === id ? card : { id, type: id };

function cardsToBuild(c: Ctx, asked: string[] | undefined, layout: HomeLayout | null, joinedAt: string | null): HomeCardInstance[] {
    const frame = layout?.v === 2 ? layout : null;
    const stored = (id: string) => frame?.cards.find(card => card.id === id);
    // Catalogue order, then id (core compareForAsk), whatever order they were asked or listed in: the same set is the same
    // answer, so the same tag and a 304.
    if (asked) {
        const out: HomeCardInstance[] = [];
        for (const id of asked) {
            const card = stored(id);
            // A card type's id is built as today's apps ask it (with the member's settings for it, if their layout has them);
            // any other id only when it names an instance in the member's stored layout: the settings are the node's to read.
            if (BUILT_WHEN_ASKED.has(id)) out.push(asBuilt(id, card));
            else if (card) out.push(card);
        }
        return out.sort(compareForAsk);
    }
    const joinedMs = joinedAt ? Date.parse(joinedAt) : NaN;
    const findPinned = !Number.isFinite(joinedMs) || c.now - joinedMs < FIND_PINNED_DAYS * DAY_MS;
    if (frame) {
        // Version 2: the list is the Home. A card not in it is not built; the two always drawn and a pinned find are, and the
        // cards "Your way back in" goes by (withWayBackAsks).
        const out: HomeCardInstance[] = [...UNHIDEABLE].map(id => ({ id, type: id }));
        if (findPinned) out.push({ id: 'find', type: 'find' });
        for (const card of frame.cards) if (!out.some(o => o.id === card.id)) out.push(isHomeCardId(card.id) ? asBuilt(card.id, card) : card);
        return withWayBackAsks(out).sort(compareForAsk);
    }
    const hidden = new Set<string>(layout?.v === 1 ? layout.hidden : []);
    return withWayBackAsks(HOME_CARD_IDS.filter(id => !hidden.has(id) || UNHIDEABLE.has(id) || (id === 'find' && findPinned)).map(id => ({ id, type: id })));
}

/**
 * With no `cards=`, where the list holds "Your way back in", the cards its schedule goes by are built too: Your Beans and
 * Your deals (core `WAY_BACK_ASKS`, its balance and an open deal), on the list or not. The apps ask them with it whatever
 * the list says (core `cardsToAsk`), and the web app counts a read made with no `cards=` as built for that same set, so its
 * first landing in a browser has the balance at the first paint (review of #3341). Neither app draws a card not on its list.
 */
function withWayBackAsks(out: HomeCardInstance[]): HomeCardInstance[] {
    if (!out.some(o => o.type === 'safety')) return out;
    for (const id of WAY_BACK_ASKS) if (!out.some(o => o.id === id)) out.push({ id, type: id });
    return out;
}

/** The whole Home, and what its tag is made of besides the answer itself (routes/home.ts homeEtag). */
export interface HomeBuilt {
    body: HomeAnswer;
    /**
     * The newest `lastActivityAt` of the signer's chats, when this answer read them (for `needs`, `groups` or a pinned
     * group's chat), else null: a new line in any of them moves the tag even where no card shows it, the member's own line
     * from another device or one in a fourth group (W3, §2 "Budget"). With a pinned chat built (a `chat` card), each one's
     * newest line shown follows it, so a new line in a pinned direct chat, which that list never holds, moves the tag too
     * (DESIGN-home-chosen-chat-fable.md §3). A Home with no chat card has the stamp it had before chat cards.
     */
    chatStamp: string | null;
}

/** The whole Home for this reader (the route has already refused a reader homeReaderStanding refuses). */
export function buildHome(reader: HomeReader): HomeBuilt {
    const now = reader.now ?? Date.now();
    const switches = getProfileSwitches();
    const me = reader.actor ?? null;
    const own = !!me && passesReadGate(me);
    const member = !!me && readsAsMember(me);
    const row = own ? getMember(me!) : undefined;
    const interests = own ? readInterests(me!) : [];
    const layout = own ? readHomeLayout(me!) : null;
    // The point the request gave, else the member's own coarse area (G4), which only they read back.
    const area = own ? readMemberArea(me!) : null;
    const point = reader.point ?? (member && area ? { lat: area.lat, lng: area.lng } : null);
    // The reader's own effective set (config/features-for.ts), as GET /api/community/me says.
    const { door, ...features } = featuresFor(me);
    const c: Ctx = {
        me, own, member, guestView: !member && switches.guestListingsOnly, point, askedPoint: reader.point, now, switches, features, interests,
        lands: reader.lands ?? new Set(),
    };

    const cards: HomeCards = {};
    const facts: HomeNodeFacts = { profile: getNodeProfile(), features: { ...features, door } };
    for (const instance of cardsToBuild(c, reader.asked, layout, row?.joinedAt ?? null)) {
        const { id, type } = instance;
        const build = BUILDERS[type];
        if (!build || !mayHave(c, type) || !shownHere(type, facts)) continue;
        // One card that can't be read is left out, never the whole screen (nothing on Home blocks the app): the next
        // read tries again, and the tag of an answer without it is a different tag.
        let card: unknown;
        try {
            card = build(c, cardSettings(instance));
        } catch (e) {
            console.warn(`[Home] the ${id} card could not be read:`, (e as Error)?.message || e);
            continue;
        }
        if (card !== undefined) (cards as Record<string, unknown>)[id] = card;
    }

    let meBlock: HomeMe | null = null;
    if (own) {
        const probation = switches.probation ? probationSummary(me!, now) : null;
        meBlock = {
            joinedAt: row?.joinedAt ?? null,
            isKeeper: keeperOf(me!).length > 0,
            probation: probation?.onProbation ? probation : null,
            interests,
            interestsUpdatedAt: getInterestsUpdatedAt(me!),
            tour: getTourRecord(me!),
            area: area ? { lat: area.lat, lng: area.lng } : null,
            firstOffer: firstOfferOf(c),
            standing: member ? 'member' : 'suspended',
            invitedBy: invitedByOf(me!),
            wayBack: wayBackFor(c),
            wordsKept: hasKeptWords(me!),
        };
        // Its own read: a gift that can't be read leaves `gift` out, never the whole Home (nothing on Home blocks the app).
        try {
            const gift = homeGift(me!, now);
            if (gift) meBlock.gift = gift;
        } catch (e) {
            console.warn('[Home] the gift could not be read:', (e as Error)?.message || e);
        }
    }
    const removalRule = removalDeciderFor(me);
    const body: HomeAnswer = {
        generatedAt: iso(now),
        profile: getNodeProfile(),
        features: { ...features, door },
        ...(removalRule ? { removalDecider: removalRule } : {}),
        // The visitors' Join card: for a reader with no account here only, never a suspended member (`me.standing`).
        ...(c.guestView && !own ? { welcome: true as const } : {}),
        me: meBlock,
        layout,
        cards,
    };
    const groupsStamp = c.chats ? c.chats.items.reduce<string | null>((newest, g) => (newest === null || g.lastActivityAt > newest ? g.lastActivityAt : newest), null) : null;
    const chatStamp = c.pinnedChats?.length ? [groupsStamp ?? '', ...c.pinnedChats].join('\n') : groupsStamp;
    return { body, chatStamp };
}

/** The most ids `cards=` is read for: a full Home, the two always drawn and a pinned find, with room to spare. */
const ASKED_MAX = 32;

/**
 * `cards=` as sent: a comma list of card ids and instance ids (`search-k7mq`), each once, at most ASKED_MAX of them; an
 * id longer than an instance id can be is dropped (buildHome builds only a known type, or an instance the member's
 * layout holds). Null when it is given more than once (a 400).
 */
export function parseAskedCards(raw: unknown): string[] | undefined | null {
    if (raw === undefined) return undefined;
    if (typeof raw !== 'string') return null;
    const ids = raw.split(',').map(s => s.trim()).filter(id => id.length > 0 && id.length <= HOME_FRAME_LIMITS.idChars);
    return [...new Set(ids)].slice(0, ASKED_MAX);
}
