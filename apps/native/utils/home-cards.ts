/**
 * Home, the screen the app opens on (scratch/global-node/DESIGN-home-dashboard-fable.md, slice H2): the rules, kept pure
 * so they are tested once (utils/__tests__/home-cards.test.ts) and ported to the web app as they are (H3). The screen
 * (app/(tabs)/index.tsx) only loads the answer and draws what this file says.
 *
 * - **The catalogue** is core's registry (@beanpool/core home-frame.ts, scratch/home/CARD-FRAME-DESIGN-fable.md §2.2):
 *   one list of types, names, lines and rules for both apps and the node. A card with nothing to say takes no space: the
 *   node leaves it out of its answer (GET /api/home, apps/server routes/home-answer.ts), and the few rules that need the
 *   phone (the interests card, the invite card) are here.
 * - **The layout** (CARD-FRAME §2) is a list of card instances the member owns, kept on the account (`home.layout`
 *   version 2) with a copy on the phone; the newer wins by `updatedAt`. A member adds (the picker), removes, moves and
 *   resets cards; nothing is dragged. `needs` stays at the top and `community` at the bottom (it carries Add a card and
 *   Arrange): neither is in the list. A card of a type this build doesn't know is kept through every save, never drawn.
 * - **Interests reorder, they never filter** (§4.3): what the member starred first (a category, or a theme by the listing's
 *   tags: core interests.ts, #3408), the rest after, each part in its order.
 * - **Needs you** is the header's own list (utils/needs-you.ts): the phone's own deals and unread messages from its
 *   database (fresher, no request), the node's admin work, votes and group lines from the answer.
 *
 * - **The global flavour** (slice H4, §3.1, §7, §13 Q4 and Q5): Find your community is a Home card on the global node
 *   (the Market no longer draws it), pinned at the top and impossible to hide or move for the member's first 30 days,
 *   then a card like any other; First steps there says the global words and the new-account limits (`me.probation`);
 *   Who joined is a count by area, never a name; "Near you" lists the nearest first. A local community's Home is H2's.
 */

import {
    HOME_CARD_GROUPS, HOME_CARD_TYPES, HOME_FRAME_LIMITS, addCard as frameAddCard, cardsToAsk as frameCardsToAsk, defaultHomeLayout,
    homeCardType, readHomeLayout as frameReadHomeLayout, readSearchSettings, readSkySettings, removeCard as frameRemoveCard, skyPlaceFor,
    skyToday, formatDate, type HomeAddRefusal, type HomeCardGroup, type HomeCardInstance, type HomeLayoutV2, type HomeSearchKind, type SkySettings,
    type SkyToday, featureModeFor, isNearKm, readTourRecord, resetHomeLayout, starterCards, t, tourEnded, type TourRecord, repeatCaption, type RepeatPattern,
    beansAmount as coreBeansAmount, currentLanguage, formatCount, formatHundredths, isHundredths, tn, word, type TierName, type WordKey,
    knockStillAnswerable, freePriceWords, FORUM_VISITOR_WORDS, forumPublicOn,
    copyFromLine, eventCopyOf, type ShownFromLine, reorderIds, newInstanceId, readChatSettings, homeChatPicked,
    HOME_BELL_SETTLE_MS, crowdBellDelayMs, createHomeBellSettle, isCrowdDoorbell, type HomeBellTimers,
    FIRST_STEPS_WORDS, firstStepsCount, firstStepsLeft, firstStepsOver, welcomeShape, type WelcomeShape, welcomeFacts as coreWelcomeFacts, type WelcomeFacts,
    readerMayInvite, arrivingCards, keepArrivedCard, learnHomeLines, type HomeLearnCard, type LearnHomeOpens,
    COMMUNITY_WELCOME_DISMISSED_KEY, isPriceUnit,
    interestsShown, starredFirst as coreStarredFirst, type Interest,
    nodeNeedsWords, type NodeNeedsLine, askedStillShown,
} from '@beanpool/core';
import { communityOrigin } from './community-origin';
import { TIER_WORDS } from './trust-tier';
import { toolHomeCardIds } from '../tools/index';
import type { ShopHomeCard } from './shop';
import type { HeardAtHome, WayBackAnswer } from './way-back-answer';
import type { PhotoFocus } from '@beanpool/core';
import { eventHomeWhen } from './events';
import {
    NEEDS_YOU_PRIORITY, buildNeedsYou, closesInWords, isOwnInviteChange,
    type NeedsYouConversation, type NeedsYouEntry, type NeedsYouKind, type NeedsYouTarget, type NeedsYouTransaction,
} from './needs-you';

// ── The catalogue: core's registry (@beanpool/core home-frame.ts, design CARD-FRAME §2.2) ──────────────────────────

/**
 * A card type's id, as core's registry names it (`beans`, `search`, …). A list may hold a type this build doesn't know
 * (a newer app's): it is kept through every save and not drawn.
 */
export type HomeCardId = string;
export type { HomeCardInstance };

/** First and last, always: the one card that costs a member something if missed, and the one that holds Arrange. */
export const FIXED_FIRST: HomeCardId = 'needs';
export const FIXED_LAST: HomeCardId = 'community';
const FIXED: ReadonlySet<HomeCardId> = new Set([FIXED_FIRST, FIXED_LAST]);

/**
 * The types this build has a body for (app/(tabs)/index.tsx `card`). A type in the registry but not here is listed
 * nowhere and drawn nowhere; a type in neither is a newer app's, kept and not drawn. A tool's card (`tool-<id>`) is here
 * for every tool this build has with a Home card (tools/index.ts toolHomeCardIds), drawn by Home's `default:` branch.
 */
export const HOME_DRAWN: ReadonlySet<HomeCardId> = new Set([
    'needs', 'safety', 'find', 'start', 'steps', 'tips', 'interests', 'deals', 'enterprise', 'shop', 'events', 'market', 'asked', 'learn', 'search', 'decide', 'groups',
    'chat', 'joined', 'pulse', 'sky', 'beans', 'notices', 'invite', 'tools', 'community', 'forum',
    ...toolHomeCardIds(),
]);
/**
 * The doors the Learn card may open beyond a page and Learn (core learnHomeLines): To check (app/learn/check.tsx), so an
 * owner's or admin's "N to check ›" is drawn, and the form (app/learn/new.tsx), so "Add the first thing…" is drawn. Home
 * sends `lands=learn`, matching the web app.
 */
export const LEARN_OPENS: LearnHomeOpens = { toCheck: true, addFirst: true };

/** A tool's card this build draws: worked out on the phone from the tool's document, so the node sends nothing for it. */
export const isToolHomeCard = (type: HomeCardId): boolean => type.startsWith('tool-') && HOME_DRAWN.has(type);

/** Find your community is pinned for a member's first 30 days on the global node, then it can be removed (§4.1, §7, §13 Q5). */
export const FIND_PINNED_DAYS = 30;
/**
 * A member is new for this long: the global First steps stays while they are, even with every line done (§3.1 "member
 * < 14 days or any line undone"; the node's routes/home-answer.ts `stepsCard`, the web app's `STEPS_NEW_DAYS`).
 */
export const STEPS_NEW_DAYS = 14;
const DAY_MS = 86_400_000;

/**
 * A type's name: its caption, its row in the picker and its band in Arrange, and the screen reader's words for its menu.
 * The `start` card is "Welcome" on the phone (DESIGN-home-default-fable.md §2.3, §5.1); "Getting started" stays the picker
 * group's name.
 */
export function cardName(type: HomeCardId, profile?: string): string {
    if (type === 'start') return t('Welcome');
    const entry = homeCardType(type);
    if (!entry) return type;
    return profile === 'global' && entry.globalName ? t(entry.globalName) : t(entry.name);
}

/** The most of a saved search's words its screen-reader name carries; longer ones end in "…". */
export const CARD_WORDS_MAX = 24;

/**
 * One card's name for the screen reader: its "…", Arrange's arrows, and the "added" and "removed" lines. A saved
 * search is named by its words, in quotes and bounded, and its kind when it isn't Both (`"eggs"`, `"eggs" (Needs)`), so
 * two of them never sound alike (CARD-FRAME §1.3; review of #1699, finding 4; review of #1716); every other card by its
 * type's name. Never the caption: a caption is fixed words, never a member's.
 */
export function cardLabelName(c: Pick<HomeCardInstance, 'type' | 'settings'>, profile?: string): string {
    const chat = chatName(c);
    if (chat) return t('"{words}"', { words: chat });
    const words = searchWords(c);
    if (!words) return cardName(c.type, profile);
    const kind = searchKindWord(c);
    return kind ? t('"{words}" ({kind})', { words, kind }) : t('"{words}"', { words });
}

/** A saved search's words, bounded (CARD_WORDS_MAX, then "…"); null for any other card or a search with none. */
function searchWords(c: Pick<HomeCardInstance, 'type' | 'settings'>): string | null {
    if (c.type !== 'search') return null;
    const q = readSearchSettings(c.settings).q.trim().replace(/\s+/g, ' ');
    return q ? (q.length > CARD_WORDS_MAX ? `${q.slice(0, CARD_WORDS_MAX).trimEnd()}…` : q) : null;
}

/**
 * A chat card's chat, by the name kept when it was picked (DESIGN-home-chosen-chat-fable.md §2), bounded as a search's
 * words are: so the "…", Arrange and the screen reader tell three chat cards apart. Never its caption (fixed words). Null
 * for any other card, or one with no chat picked (named "A chat").
 */
function chatName(c: Pick<HomeCardInstance, 'type' | 'settings'>): string | null {
    if (c.type !== 'chat') return null;
    const s = readChatSettings(c.settings);
    const name = homeChatPicked(s) ? s.name.trim().replace(/\s+/g, ' ') : '';
    return name ? (name.length > CARD_WORDS_MAX ? `${name.slice(0, CARD_WORDS_MAX).trimEnd()}…` : name) : null;
}

/** A saved search's kind as its names say it: "Offers" or "Needs" (the sheet's chips), nothing for Both. */
function searchKindWord(c: Pick<HomeCardInstance, 'type' | 'settings'>): string | null {
    const kind = readSearchSettings(c.settings).kind;
    return kind === 'offer' ? t('Offers') : kind === 'need' ? t('Needs') : null;
}

/**
 * One card's name on its band in Arrange: a saved search by its words, and its kind when it isn't Both (`eggs`, `Needs · eggs`),
 * so two searches are two rows even with the same words; else its name.
 */
export function cardRowName(c: Pick<HomeCardInstance, 'type' | 'settings'>, profile?: string): string {
    const chat = chatName(c);
    if (chat) return chat;
    const words = searchWords(c);
    if (!words) return cardName(c.type, profile);
    const kind = searchKindWord(c);
    // The kind leads, so a long search's row cut at two lines (320dp × 1.3) still shows it (#1716 confirmation, finding 4).
    return kind ? t('{kind} · {words}', { kind, words }) : words;
}

// ── The answer, as GET /api/home sends it (apps/server routes/home-answer.ts HomeAnswer) ────────────────────────────

export interface HomeNeedsItem extends NeedsYouEntry, Pick<NodeNeedsLine, 'queue' | 'decisions' | 'name' | 'lines'> { closesAt?: string }

export interface HomeMarketItem {
    /** `price_c`: the price, whole hundredths of a Bean, only where Beans are on. */
    id: string; type: 'offer' | 'need'; title: string; category: string; price_c?: number; photoUrl: string | null; distanceKm?: number | null; bannerUrl?: string | null;
    /** The focus of its photo, the part the tile keeps (core photo-focus.ts): only on a row whose photo has one. */
    photoFocus?: PhotoFocus | null;
    /** A member's copy on the global community (@beanpool/core eventCopyOf): where it is from, and its price there in words. */
    shownCopy?: boolean | null; shownFrom?: ShownFromLine | null; shownPrice?: string | null;
    /** An Offer priced for each one (core per-item.ts): only on such a row, so every other row and an older node's read as they did. */
    priceType?: string | null; unitsLeft?: number | null; lot?: { units: number; price_c: number } | null;
    /** An owner's or admin's live pin (DESIGN-pinning-fable.md §2.2): the row leads its card with 📌. Absent from an older node. */
    pinned?: boolean | null;
    /** The listing's tag ids, which a theme star is matched by (core interests.ts, #3408 I2): only where it has some; absent from an older node. */
    tags?: string[];
}
/**
 * One row of "Asked near you" (apps/server routes/home-answer.ts NeedItem): a neighbour's open Need, with the Market card's
 * own fields for the row. `price_c` (whole hundredths of a Bean) only where Beans are on; `priceType` only when the post has one;
 * `tags` (its tag ids, for a theme star) only where it has some, and never from a node before #3408 I2.
 */
export interface HomeNeedItem { id: string; title: string; category: string; price_c?: number; priceType?: string; createdAt: string; photoUrl: string | null; by?: string; tags?: string[] }
export interface HomeEventItem {
    id: string; title: string; startsAt: string; endsAt: string | null; place: string | null; rsvp: 'going' | 'interested' | null; distanceKm?: number | null;
    /** The host's clock, its zone and online (DESIGN-event-times §4), when the node's Home answer carries them. */
    startLocal?: string | null; tz?: string | null; online?: boolean | null;
    /** A repeating event's pattern and last date (DESIGN-event-times §8), for the ↻ caption; absent on a one-off. */
    repeat?: RepeatPattern | null; repeatUntil?: string | null;
    /** A member's copy on the global community (@beanpool/core eventCopyOf): where it is from stands for its place. */
    shownCopy?: boolean | null; shownFrom?: ShownFromLine | null;
    /** A live pin (HomeMarketItem.pinned): the event leads Coming up, whatever its date. */
    pinned?: boolean | null;
}
export interface HomePulseItem { id: string; title: string | null; thumbnailUrl: string | null; platform: string; callsign: string; category: string; url: string | null; publishedAt?: string | null }

export interface HomeDealItem { txId: string; postId: string; title: string; with: string | null; waitsOnMe: boolean; at: string | null }

/** A month's lines and the Beans in and out, whole hundredths of a Bean (`*_c`, routes/home-answer.ts MonthFigures). */
export interface HomeMonthFigures { trades: number; in_c: number; out_c: number }

/** An enterprise's latest line this month: the Beans in (+) or out (−), whole hundredths of a Bean. */
export interface HomeEnterpriseLine { amount_c: number; at: string; kind: 'member' | 'deal' | 'commons' | 'other'; who: string | null }

/**
 * An open Decision as a Decide row. `title` is as stored: for a Decision to forgive a debt, the English copy, so draw it
 * through core decisionShownTitle, which words it from `effect` and `params` (the record's figures, sent only on such a row).
 */
export interface HomeDecideItem { id: string; title: string; closesAt: string; voted: boolean; effect?: string; params?: unknown }

export interface HomeDecidePoll { id: string; title: string; closesAt: string; pinned?: boolean | null }

export interface HomeGroupLastLine { who: string | null; at: string; text: string; locked?: { ciphertext: string; nonce: string; metadata: string | null } }

/**
 * Find your community's body: GET /api/global/home's, assembled in-process (apps/server routes/global-directory.ts
 * `landingCardFor`). Its rows are other people's publications: the screen reads them through
 * utils/community-directory.ts `readGlobalHome`, which checks each one, before anything of them is drawn.
 */
export interface HomeFind {
    point: 'request' | 'area' | null;
    communities: unknown[];
    communityCount: number;
    nearbyPosts: { radiusKm: number; count: number; more: boolean } | null;
    watches: unknown[] | null;
    knock: null;
    directoryFetchedAt: string | null;
}

/** The member's own new-account limits as the node sends them (`me.probation`, apps/server engine/probation.ts ProbationSummary). */
export interface HomeProbation {
    onProbation: boolean;
    rules?: 'words' | 'ordinary';
    limits?: { posts?: { limit: number }; photos?: { limit: number }; new_dm_recipients?: { limit: number } };
    endsWhen?: { hours: number; keptPosts: number };
}

export interface HomeCards {
    needs?: { items: HomeNeedsItem[] };
    safety?: { words: true; signInLinked: false };
    find?: HomeFind;
    steps?: {
        joinedAt: string | null; firstOffer: boolean;
        /** Whether the member has posted a Need here (cold-start N1); absent from a node before it: that node has no such line. */
        firstNeed?: boolean;
        firstPost: boolean; photo: boolean; interests: boolean;
        invited: boolean | null; area: boolean; knocked: null; saidHello?: boolean; watch?: boolean; sawLedger?: boolean;
        /**
         * "Keep your 12 words safe" (DESIGN-home-default-fable.md §2.4, the node's D1): null when a sign-in's copy is linked
         * there (no such line), false while the words are the only way back, true once the member said they still have them
         * (on the card, or Yes after the recovery kit), on any device. Absent from a node before D1: no such line.
         */
        words?: boolean | null;
    };
    deals?: { open: number; waiting: number; waitingOnMe: { txId: string; postId: string; title: string } | null; items?: HomeDealItem[] };
    /** `lifecycle` 'bounded': the one kept is a project (§3.1); absent from an older node. */
    enterprise?: {
        id: string; name: string; requests: number; others: number; lifecycle?: 'ongoing' | 'bounded'; keepers?: number;
        /** Whole hundredths of a Bean, only where Beans are on. */
        balance_c?: number; month?: HomeMonthFigures; latest?: HomeEnterpriseLine | null;
    };
    /** "Your shop and tools" (slice S4′): the member's own shop, or none yet (components/shop/ShopHomeBody.tsx). */
    shop?: ShopHomeCard;
    events?: { items: HomeEventItem[]; radiusKm: number | null };
    market?: { items: HomeMarketItem[]; total14d: number; more: boolean; examples?: true };
    /** "Asked near you" (cold-start N1): the open Needs of neighbours, the member's stars first; absent while there is none to show. */
    asked?: { items: HomeNeedItem[] };
    /** "Learn something local" (slice K7, @beanpool/core HomeLearnCard): where Learn is on, to a member with something to show. */
    learn?: HomeLearnCard;
    decide?: {
        open: number; soonestClosesAt: string | null; polls: number; pollsMore: boolean;
        items?: HomeDecideItem[]; poll?: HomeDecidePoll | null;
    };
    groups?: { items: { id: string; kind: 'group' | 'enterprise' | 'event'; name: string; unread: number; muted: boolean; last?: HomeGroupLastLine | null }[]; total: number };
    joined?: { count7d: number; radiusKm: number | null; names?: { callsign: string; avatarUrl: string | null }[] };
    pulse?: { items: HomePulseItem[] };
    /** Every figure whole hundredths of a Bean (`*_c`), as the node sends them. */
    beans?: { balance_c: number; room_c: number; tier: string; activated: boolean; frozen: boolean; month?: HomeMonthFigures & { fees_c: number; more: boolean } };
    notices?: { unseen: number; first: { id: string; title: string; line: string } };
    /** `place`: the community's own, to two decimals (a member's answer on a local community that has one). */
    community?: {
        name: string | null; members: number; listings?: number; tradesThisMonth?: number; communities?: number; place?: { lat: number; lng: number };
        /**
         * `commonsPot_c`: the pot, whole hundredths of a Bean that are always whole Beans (the node drops its hundredths).
         * Each of the three is null when it is zero: there, so the card keeps its rows, and not written (§2.7).
         */
        joined7d?: number | null; eventsSoon?: number | null; commonsPot_c?: number | null;
        /** The pages Learn shows this member, from 1 (slice K7): absent at 0, where Learn is off, and from an older node. */
        knowledge?: number;
        /**
         * The owners' welcome for new members (onboarding S6, drawn by S7's card, core `communityWelcomeCard`), as they wrote
         * it: to a member only, null where they wrote none, absent from a server from before it. Never translated.
         */
        welcome?: string | null;
    };
}

export interface HomeMe {
    joinedAt: string | null;
    isKeeper: boolean;
    probation: HomeProbation | null;
    interests: string[];
    area: { lat: number; lng: number } | null;
    firstOffer: boolean;
    standing: 'member' | 'suspended';
    /** The account's tour record (DESIGN-getting-started-fable.md §2): Welcome is drawn only while it hasn't ended. */
    tour?: TourRecord | null;
    /**
     * Whose invite they used, for Welcome's "Ana invited you. Say hello ›" (DESIGN-home-default-fable.md §2.3, the node's
     * D1): the reader's own fact; null when no active member there invited them. Absent from a node before D1.
     */
    invitedBy?: { key: string; name: string | null } | null;
    /**
     * `covered` when a sign-in's copy of the account is linked there, else `words`: the 12 words are the only way back the
     * node can see (§2.5). What the 12-words reminder goes by, never how they joined. Absent from a node before D1.
     */
    wayBack?: 'words' | 'covered';
    /**
     * They said "I still have my 12 words" (on the card, or Yes after the kit; the account's `words_kept`, one way), on any
     * device. Sent on every answer of their own, so it outlives First steps' `steps.words`, which goes with that card's
     * days or its last line (review of #3114, round 2). Only `true` is a say-so. Absent from a node before it.
     */
    wordsKept?: boolean;
    /**
     * Credit someone gave them and whether a first Offer has opened it (DESIGN-credit-unlock-offer-fable.md §2.11): read only
     * through core giftCard. Absent with no gift, a frozen line, or an opening more than 7 days old, and from a node before it.
     */
    gift?: unknown;
}

/**
 * A member's Home as kept on their account and on the phone: core's version 2 (`{ v: 2, cards: [{ id, type, settings? }],
 * dismissed, updatedAt, view? }`). A card is on Home because it is in `cards`, and nowhere else. `view` holds the columns
 * chosen on the web (W0): one column always here, so the phone carries it through every save and never reads it. Version 1
 * is read through core's `translateV1` (their order, hidden cards left out) and never written.
 */
export type HomeLayout = HomeLayoutV2;

export interface HomeAnswer {
    generatedAt: string;
    profile: string;
    features: { beans?: boolean; escrow?: boolean; enterprises?: boolean; invites?: boolean; exampleListings?: boolean; decisions?: boolean; wordsDoor?: boolean; [k: string]: unknown };
    /** Who decides a removal, to a member only, beside `features` (apps/server config/features-for.ts): read through core shapeFeaturesOf. */
    removalDecider?: 'automatic' | 'everyone' | 'jury';
    welcome?: true;
    me: HomeMe | null;
    layout: HomeLayout | null;
    /**
     * The account's layout came as version 1 (translated): from a node before the frame, or a member who last edited with
     * an older app. `empty`: it named no order and nothing hidden, as a not-yet-updated standby answers a version-2 row
     * (review of #1697, note b), so it says nothing of the member's choice.
     */
    layoutV1?: { empty: boolean };
    cards: HomeCards;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * A layout as the node or the phone's copy holds it, read by core (tolerant): version 2 keeps every instance whose shape
 * is right, known type or not, so a newer app's card survives this one's saves; version 1 reads as the member's order with
 * hidden cards left out. Null for anything else (the newcomer's Home).
 */
export const readHomeLayout = (raw: unknown): HomeLayout | null => frameReadHomeLayout(raw);

/** Whether a stored or answered value is a version-1 layout, and whether it named anything. Undefined for any other. */
export function layoutV1Of(raw: unknown): { empty: boolean } | undefined {
    if (!isObj(raw)) return undefined;
    const v1 = raw.v === 1 || (raw.v === undefined && (Array.isArray(raw.order) || Array.isArray(raw.hidden)));
    if (!v1) return undefined;
    const named = (l: unknown) => Array.isArray(l) && l.length > 0;
    return { empty: !named(raw.order) && !named(raw.hidden) };
}

/** An answer read tolerantly: anything that isn't one is null, and the screen keeps what it had. */
export function readHomeAnswer(raw: unknown): HomeAnswer | null {
    if (!isObj(raw) || !isObj(raw.cards) || typeof raw.profile !== 'string') return null;
    const me = isObj(raw.me) ? raw.me as unknown as HomeMe : null;
    // A kept answer (utils/home-store.ts) holds the layout already read, with its version-1 mark beside it.
    const kept = isObj(raw.layoutV1) && typeof raw.layoutV1.empty === 'boolean' ? { empty: raw.layoutV1.empty } : undefined;
    const v1 = layoutV1Of(raw.layout) ?? kept;
    return {
        generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : '',
        profile: raw.profile,
        features: isObj(raw.features) ? raw.features as HomeAnswer['features'] : {},
        // Who decides a removal, which a member's Home says beside its features (removal jury J3): one of the three rules, or none.
        ...(raw.removalDecider === 'automatic' || raw.removalDecider === 'everyone' || raw.removalDecider === 'jury' ? { removalDecider: raw.removalDecider } : {}),
        ...(raw.welcome === true ? { welcome: true as const } : {}),
        me: me ? {
            ...me,
            interests: Array.isArray(me.interests) ? me.interests.filter((c): c is string => typeof c === 'string') : [],
            tour: readTourRecord(me.tour),
        } : null,
        layout: readHomeLayout(raw.layout),
        ...(v1 ? { layoutV1: v1 } : {}),
        cards: raw.cards as HomeCards,
    };
}

// ── The layout: which copy wins, and the member's edits ───────────────────────────────────────────────────────────

const stamp = (l: HomeLayout | null) => (l?.updatedAt ? Date.parse(l.updatedAt) : -Infinity);

/**
 * The account's copy or the phone's, the newer by `updatedAt` (§4.2; the node keeps the newer too, home-preferences.ts).
 * `push`: the phone's copy is newer than the account's, so it is sent (an edit made offline, or one whose save failed).
 *
 * A version-1 account copy (`accountV1`) never wins over the phone's on a tie, and an empty one never wins at all: a
 * not-yet-updated standby answers a version-2 row as an empty version-1 layout dated exactly like it (review of #1697,
 * note b), and adopting it would throw away every card the member added. The phone's is drawn and not sent (the node
 * already has it, or can't keep it yet).
 *
 * With no copy on the phone, an empty version-1 account copy is unknown, not "every version-1 card": the newcomer's list
 * is drawn (with the account's dismissal), and an edit made on it is the phone's only. `phoneOnlyOver` marks such a
 * phone list with that empty list's date: a version-2 answer dated at or after it is the account's real list (the
 * primary back from a standby) and wins over the edit, never the reverse (review of #1699, finding 2).
 */
export function pickLayout(
    account: HomeLayout | null, phone: HomeLayout | null, accountV1?: { empty: boolean }, phoneOnlyOver?: string | null,
): { layout: HomeLayout | null; push: boolean } {
    if (!phone) {
        // A node from before the frame, an account never edited there: the starter set, as before Getting started (a node
        // that old keeps no tour record either).
        if (accountV1?.empty) return { layout: { ...STARTER_LAYOUT, dismissed: account?.dismissed ?? {} }, push: false };
        return { layout: account, push: false };
    }
    if (!account) return { layout: phone, push: true };
    if (phoneOnlyOver != null && !accountV1 && stamp(account) >= (phoneOnlyOver ? Date.parse(phoneOnlyOver) : -Infinity)) {
        return { layout: account, push: false };
    }
    if (stamp(phone) > stamp(account)) return { layout: phone, push: true };
    if (accountV1 && (accountV1.empty || stamp(phone) === stamp(account))) return { layout: phone, push: false };
    return { layout: account, push: false };
}

// A 64-bit hash (cyrb53's mixing, both halves kept) as 16 hex characters: a print, not a secret.
function hash64(s: string): string {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 2654435761);
        h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/**
 * A layout's list (its cards, dismissals and the columns chosen on the web, not its date) as a short print: read as core
 * reads any layout, then as JSON with every object's keys sorted, so the list the phone sent and the node's answer of it
 * print alike (the web app's lib/home-layout.ts `layoutPrint`). A layout that never chose prints as it did before W0.
 */
export function layoutPrint(l: HomeLayout): string {
    const read = readHomeLayout(l) ?? l;
    const view = read.view ? { view: read.view } : {};
    return hash64(JSON.stringify({ cards: read.cards, dismissed: read.dismissed ?? {}, ...view }, (_k, v: unknown) => (
        isObj(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v
    )));
}

/** Whether two layouts hold the same list, whatever their dates. */
export const sameList = (a: HomeLayout, b: HomeLayout): boolean => layoutPrint(a) === layoutPrint(b);

/** The most marked edits the phone remembers having sent (the latest ones). */
export const MARK_SENT_MAX = 8;

/** A marked edit the phone sent: its date and its list's {@link layoutPrint}. One kept by an older build has no print. */
export interface MarkSent {
    at: string;
    print?: string;
}

/**
 * Whether a version-2 account answer is this phone's own save of an edit made on the unknown list, one it sent while
 * marked (`sent`): dated exactly as sent, or the same list dated at or before it. The node holds a date ahead of its own
 * clock to its now, so a phone whose clock runs ahead gets its save back dated earlier than it sent it, never later
 * (review of #1715, finding 1). Then the account's list is known, and it is this phone's: the mark goes and the dates
 * decide as usual, so a newer edit made while that save was out wins and is sent. Without this, a read that overtook the
 * save's answer carried the save back as "the account's real list" and the newer edit was lost unsent (review of #1701
 * confirmation, finding 2; the web app's lib/home-layout.ts `ownMarkedSave`). Another device's list matches only if it is
 * this same list, and then nothing is lost.
 */
export function ownMarkedSave(account: HomeLayout | null, accountV1: { empty: boolean } | undefined, sent: readonly MarkSent[]): boolean {
    if (!account?.updatedAt || accountV1) return false;
    const at = Date.parse(account.updatedAt);
    let print: string | undefined;
    return sent.some(s => s.at === account.updatedAt || (!!s.print && at <= Date.parse(s.at) && s.print === (print ??= layoutPrint(account))));
}

/** `sent` with one more marked edit sent, the latest {@link MARK_SENT_MAX} kept. */
export function rememberMarkSent(sent: readonly MarkSent[], l: HomeLayout): MarkSent[] {
    if (!l.updatedAt) return [...sent];
    return [...sent.filter(s => s.at !== l.updatedAt), { at: l.updatedAt, print: layoutPrint(l) }].slice(-MARK_SENT_MAX);
}

/** The marked edits sent, as kept: a date alone (an older build's) or with its print; anything else is dropped. */
export function readMarkSent(raw: unknown): MarkSent[] {
    if (!Array.isArray(raw)) return [];
    const out: MarkSent[] = [];
    for (const x of raw) {
        if (typeof x === 'string') {
            if (x.length <= 40) out.push({ at: x });
        } else if (isObj(x) && typeof x.at === 'string' && x.at.length <= 40) {
            out.push(typeof x.print === 'string' && /^[0-9a-f]{16}$/.test(x.print) ? { at: x.at, print: x.print } : { at: x.at });
        }
    }
    return out.slice(-MARK_SENT_MAX);
}

/**
 * Whether Find your community is pinned for this reader: on the global node, in the member's first 30 days from joining
 * (or while the join date is unknown: the node's own rule, routes/home-answer.ts `cardsToBuild`, and the web app's,
 * apps/pwa lib/home-layout.ts `findPinned`), and past them for as long as a knock or place watch is open: the pin follows
 * the wait too, so day 31 does not hide the card that says what became of it (Lounge L1, DESIGN-global-lounge-fable.md §0.3, §6 L1).
 */
export function findPinned(
    answer: Pick<HomeAnswer, 'profile' | 'me'> & { cards?: { find?: { watches?: unknown[] | null } } },
    now: number,
    ctx?: { hasOpenKnock?: boolean; hasOpenWatch?: boolean; knocks?: readonly { sentAt?: unknown; cancelledAt?: string; [key: string]: unknown }[] } | boolean,
): boolean {
    if (answer.profile !== 'global') return false;
    const joined = answer.me?.joinedAt ? Date.parse(answer.me.joinedAt) : NaN;
    if (!Number.isFinite(joined) || now - joined < FIND_PINNED_DAYS * DAY_MS) return true;
    const hasOpenKnock = typeof ctx === 'boolean'
        ? ctx
        : Boolean(ctx?.hasOpenKnock ?? (ctx?.knocks ? ctx.knocks.some(k => !k.cancelledAt && knockStillAnswerable(k, now)) : false));
    const findCard = answer.cards?.find;
    const hasOpenWatch = typeof ctx === 'object' && typeof ctx?.hasOpenWatch === 'boolean'
        ? ctx.hasOpenWatch
        : Boolean(findCard?.watches && findCard.watches.length > 0);
    return hasOpenKnock || hasOpenWatch;
}

/** The cards pinned for this reader now: they can't be removed or moved, and stand at the top (only `find` has a pin). */
export function pinnedCards(
    answer: (Pick<HomeAnswer, 'profile' | 'me'> & { cards?: { find?: { watches?: unknown[] | null } } }) | null | undefined,
    now: number,
    ctx?: { hasOpenKnock?: boolean; hasOpenWatch?: boolean; knocks?: readonly { sentAt?: unknown; cancelledAt?: string; [key: string]: unknown }[] } | boolean,
): HomeCardId[] {
    return answer && findPinned(answer, now, ctx) ? ['find'] : [];
}

/** The list a layout holds: the member's, or the newcomer's while there is none. */
export const listOf = (layout: HomeLayout | null): HomeCardInstance[] => layout?.cards ?? defaultHomeLayout().cards;

/**
 * The cards that arrive on this Home (core `arrivingCards`, DESIGN-local-knowledge-amend-fable.md §3.6, slice K7) that this
 * build draws: drawn once, after the member's own cards, until Keep on Home, Remove or a move writes their stamp.
 */
export const arrivingOn = (layout: HomeLayout | null): HomeCardInstance[] => arrivingCards(layout).filter(c => HOME_DRAWN.has(c.type));
/** Whether this card is drawn as arriving: on Home, not yet on the member's list. */
export const isArrivingCard = (layout: HomeLayout | null, id: string): boolean => arrivingOn(layout).some(c => c.id === id);

/**
 * The cards in the member's order, drawn defensively (review of #1697, note c: only core's `addCard` keeps the limits, so
 * a stored list may hold anything): `needs` first, the list's cards of a type this build draws (a one-of-a-kind type
 * once, an instance type up to its limit, the fixed two never from the list), `community` last. A pinned `find` stands
 * right under `needs` (and under "Your way back in" while that one keeps its place there, as the design's global Home
 * draws them, §9 (a)), whatever the list says: "pinned at the top for 30 days" (§0, §7).
 */
export function cardOrder(layout: HomeLayout | null, pinned: readonly HomeCardId[] = []): HomeCardInstance[] {
    const count = new Map<string, number>();
    const placed: HomeCardInstance[] = [];
    for (const c of [...listOf(layout), ...arrivingOn(layout)]) {
        const t = homeCardType(c.type);
        if (!t || t.fixed || !HOME_DRAWN.has(c.type) || pinned.includes(c.type)) continue;
        const n = count.get(c.type) ?? 0;
        if (n >= (t.multiple?.max ?? 1)) continue;
        count.set(c.type, n + 1);
        placed.push(c);
    }
    // The welcome tile is not arrangeable (DESIGN-onboarding-home-landing-fable.md §4.1, slice S5): it stands at the top of the
    // list wherever a saved Home has it, under Needs you (and under a pinned Find your community), and leaves by its own buttons.
    const welcome = placed.findIndex(c => c.type === 'start');
    if (welcome > 0) placed.unshift(...placed.splice(welcome, 1));
    const order: HomeCardInstance[] = [{ id: FIXED_FIRST, type: FIXED_FIRST }, ...placed, { id: FIXED_LAST, type: FIXED_LAST }];
    if (!pinned.includes('find')) return order;
    const at = order[1]?.type === 'safety' ? 2 : 1;
    return [...order.slice(0, at), { id: 'find', type: 'find' }, ...order.slice(at)];
}

/** Whether a card can be removed: everything but `needs`, `community` and a pinned card (§1.3). */
export const canRemoveCard = (type: HomeCardId, pinned: readonly HomeCardId[] = []): boolean => !FIXED.has(type) && !pinned.includes(type);
/**
 * Whether a card can be moved: the same cards; `needs` stays first, a pinned card under it, and `community` last. Welcome
 * stays at the top too (S5, {@link cardOrder}).
 */
export const canMoveCard = (type: HomeCardId, pinned: readonly HomeCardId[] = []): boolean => !FIXED.has(type) && !pinned.includes(type) && type !== 'start';

/**
 * The cards Arrange folds, in `order` (DESIGN-home-layout-fable.md §3.2): whatever is drawn now, and every other card on
 * the list that this node can show, so a card with nothing to say can still be moved, set up or removed.
 */
export function arrangeCards(
    order: readonly HomeCardInstance[], drawn: readonly Pick<HomeCardInstance, 'id'>[], onNode: (type: HomeCardId) => boolean, pinned: readonly HomeCardId[] = [],
): HomeCardInstance[] {
    return order.filter(c => drawn.some(d => d.id === c.id) || (canMoveCard(c.type, pinned) && onNode(c.type)));
}

/** A card's one line when it is folded: the catalogue's. */
export const cardLine = (type: HomeCardId): string => {
    const entry = homeCardType(type);
    return entry ? t(entry.line) : '';
};

const at = (now: number) => new Date(now).toISOString();

/**
 * A card added (§1.3): first, under Needs you and a pinned card; its settings through its type's reader. Null when it
 * can't be (one already there, the type's limit, a full Home, a type this build can't draw), with core's reason.
 */
export function addCard(
    layout: HomeLayout | null, type: HomeCardId, now: number, opts: { settings?: unknown; pinned?: readonly HomeCardId[]; random?: () => number } = {},
): { ok: true; layout: HomeLayout; id: string } | { ok: false; refused: HomeAddRefusal } {
    if (!HOME_DRAWN.has(type)) return { ok: false, refused: 'unknown' };
    return frameAddCard(layout ?? defaultHomeLayout(), type, { settings: opts.settings, pinned: opts.pinned, now, random: opts.random });
}

/**
 * A card taken off Home: the instance goes, its settings and any dismissal with it (§1.3). A card drawn as arriving leaves
 * only its stamp (core `removeCard`), so it never arrives again. Null when it can't be.
 */
export function removeCard(layout: HomeLayout | null, id: string, now: number, pinned: readonly HomeCardId[] = []): HomeLayout | null {
    const card = listOf(layout).find(c => c.id === id) ?? arrivingOn(layout).find(c => c.id === id);
    if (!card || !canRemoveCard(card.type, pinned)) return null;
    return frameRemoveCard(layout, id, now);
}

/** "Keep on Home" on a card drawn as arriving: last on the list, its stamp written, in one save. Null when it isn't arriving. */
export function keepCard(layout: HomeLayout | null, id: string, now: number): HomeLayout | null {
    return isArrivingCard(layout, id) ? keepArrivedCard(layout, id, now) : null;
}

/** The cards Arrange moves: those of `among` that move and stand on the list, and those drawn as arriving (slice K7). */
const movableOf = (layout: HomeLayout | null, among: readonly HomeCardInstance[], pinned: readonly HomeCardId[]): HomeCardInstance[] => {
    const list = listOf(layout);
    return among.filter(c => canMoveCard(c.type, pinned) && (list.some(l => l.id === c.id) || isArrivingCard(layout, c.id)));
};

/**
 * A move that reaches a card drawn as arriving keeps it first (core `keepArrivedCard`: on the list, its stamp written), so the
 * move has a place on the list for it and writes its stamp, as core's own move does (review of #3154). `reached` is the card
 * moved and every card whose place the move changes; each arriving one among them is kept, with any drawn before it, in the
 * order Home draws them, so the list holds them in the order shown. Null when the move reaches none. The web's is the same.
 */
function keepReached(layout: HomeLayout | null, id: string, movable: readonly HomeCardInstance[], reached: readonly string[], now: number): HomeLayout | null {
    const drawn = arrivingOn(layout).filter(c => c.id === id || movable.some(m => m.id === c.id));
    const last = drawn.reduce((upTo, c, k) => (reached.includes(c.id) ? k : upTo), -1);
    let kept: HomeLayout | null = null;
    for (const c of drawn.slice(0, last + 1)) kept = keepArrivedCard(kept ?? layout, c.id, now);
    return kept;
}

/** A card's settings changed in place (Settings… → Save): it keeps its place. Null when it isn't there. */
export function changeCardSettings(layout: HomeLayout | null, id: string, settings: unknown, now: number): HomeLayout | null {
    const list = listOf(layout);
    const i = list.findIndex(c => c.id === id);
    const reader = i < 0 ? undefined : homeCardType(list[i].type)?.readSettings;
    if (!reader) return null;
    const cards = [...list];
    const next = reader(settings);
    // A chat card picked again for another chat takes a new id in the same place (DESIGN-home-chosen-chat-fable.md §2): the
    // node's body is keyed by the id, so the kept answer's lines of the chat it held are never drawn under the new one.
    const repicked = list[i].type === 'chat' && readChatSettings(list[i].settings).conversationId !== (next as { conversationId?: unknown }).conversationId;
    const newId = repicked ? newInstanceId('chat', new Set(list.map(c => c.id))) : list[i].id;
    cards[i] = { ...cards[i], id: newId, settings: next };
    return { ...(layout ?? defaultHomeLayout()), cards, updatedAt: at(now) };
}

/**
 * Up or down past the card next to it in `among` (every card Arrange folds), so a move always shows. Every other card keeps its place in the list. Null when it can't move that way;
 * a card drawn as arriving is kept first (on the list, stamped), whether it is the one moved or the one passed, so even a move
 * of it that can't go further saves that.
 */
export function moveCard(
    layout: HomeLayout | null, id: string, dir: 'up' | 'down', among: readonly HomeCardInstance[], now: number, pinned: readonly HomeCardId[] = [],
): HomeLayout | null {
    const movable = movableOf(layout, among, pinned);
    const from = movable.findIndex(c => c.id === id);
    const other = from < 0 ? undefined : movable[dir === 'up' ? from - 1 : from + 1];
    const kept = keepReached(layout, id, movable, other ? [id, other.id] : [id], now);
    const base = kept ?? layout;
    const cards = [...listOf(base)];
    const i = cards.findIndex(c => c.id === id);
    const j = other ? cards.findIndex(c => c.id === other.id) : -1;
    if (i < 0 || j < 0) return kept;
    [cards[i], cards[j]] = [cards[j], cards[i]];
    return { ...(base ?? defaultHomeLayout()), cards, updatedAt: at(now) };
}

/**
 * A drag's drop in Arrange (DESIGN-home-arrange-in-place-fable.md §2.3, slice A4): the card to place `to` among the cards of
 * `among` that move and stand on the list or are drawn as arriving (the place `placeLifted` counts in), saved as the same
 * list an arrow makes, in the slots those cards already hold. Every other card keeps its place; each arriving card the drop
 * moves is kept first (on the list, stamped). Null when it would not move.
 */
export function moveCardTo(
    layout: HomeLayout | null, id: string, to: number, among: readonly HomeCardInstance[], now: number, pinned: readonly HomeCardId[] = [],
): HomeLayout | null {
    const movable = movableOf(layout, among, pinned);
    if (!movable.some(c => c.id === id) || to < 0 || to >= movable.length) return keepReached(layout, id, movable, [id], now);
    const placed = reorderIds(movable, movable.map(c => c.id), id, to);
    const kept = keepReached(layout, id, movable, [id, ...movable.filter((c, k) => placed[k].id !== c.id).map(c => c.id)], now);
    if (placed.every((c, k) => c.id === movable[k].id)) return kept;
    const base = kept ?? layout;
    const list = listOf(base);
    // The cards now on the list, before and after: an arriving card the drop doesn't reach stays drawn after them, unmoved.
    const onList = (c: HomeCardInstance) => list.some(l => l.id === c.id);
    const from = movable.filter(onList);
    const order = placed.filter(onList);
    const slots = from.map(c => list.findIndex(l => l.id === c.id)).sort((x, y) => x - y);
    const cards = [...list];
    slots.forEach((slot, k) => { cards[slot] = list.find(l => l.id === order[k].id)!; });
    return { ...(base ?? defaultHomeLayout()), cards, updatedAt: at(now) };
}

/**
 * Reset to defaults (core `resetHomeLayout`, DESIGN-home-default-fable.md §3): the default list less Welcome, then the
 * cards the member made (saved searches, chats, Your tools, tool cards, and a newer app's types) in their order. A
 * schedule's dismissal (the `safety` card) and the columns chosen on the web (W0) are kept: neither is a card.
 */
export const resetLayout = (layout: HomeLayout | null, now: number): HomeLayout => resetHomeLayout(layout, now);

/** The `safety` card was put away: when, on the account too (§3.1 "dismissal in home.layout"). */
export function dismissSafety(layout: HomeLayout | null, now: number): HomeLayout {
    const l = layout ?? defaultHomeLayout();
    return { ...l, dismissed: { ...l.dismissed, safety: at(now) }, updatedAt: at(now) };
}

/**
 * The community's welcome was put away by its × (DESIGN-onboarding-home-landing-fable.md §4.3, slice S7): when, in the same
 * `dismissed` map, under core's {@link COMMUNITY_WELCOME_DISMISSED_KEY}, so every device of the account follows. A Home never
 * saved keeps the default list it was drawing (Welcome included): nothing else on it changes.
 */
export function dismissCommunityWelcome(layout: HomeLayout | null, now: number): HomeLayout {
    return stampDismissed(layout, COMMUNITY_WELCOME_DISMISSED_KEY, now);
}

/**
 * A put-away kept in the Home layout's own `dismissed` map, stamped with its moment, as the community welcome's × is: the
 * gift card's "Not now" and its thank-you's Done (core gift-card.ts GIFT_NOT_NOW_KEY, GIFT_THANKED_KEY), so the phone and the
 * web agree. Nothing else on Home changes.
 */
export function stampDismissed(layout: HomeLayout | null, key: string, now: number): HomeLayout {
    const l = layout ?? defaultHomeLayout();
    return { ...l, dismissed: { ...l.dismissed, [key]: at(now) }, updatedAt: at(now) };
}

// Lines kept here and shown through t() where they are drawn (app/(tabs)/index.tsx, components/home).
/** The one-time hint (§1.3). */
export const HOME_HINT_LINE = word('This is your Home. Add a card at the bottom. Hold a card to drag it, or use the arrows.');
/** A saved search's kinds, as its settings sheet offers them (CARD-FRAME §4). */
export const SEARCH_KIND_CHIPS: ReadonlyArray<{ kind: HomeSearchKind; label: WordKey }> = [
    { kind: 'any', label: word('Both') }, { kind: 'offer', label: word('Offers') }, { kind: 'need', label: word('Needs') },
];
/** A saved search's body before the node has answered for these words: added or changed offline (CARD-FRAME §2.4). */
export const SEARCH_OFFLINE_LINE = word('Shows when your community answers');

/** A saved search as the node builds it (apps/server routes/home-answer.ts `searchCard`), keyed by its instance id. */
export interface HomeSearchCard { q: string; kind: 'offer' | 'need' | 'any'; category: string | null; km: number | null; items: HomeMarketItem[]; more: boolean }

/**
 * The node's body for this saved search, when it answers the search the card holds now: its words, kind and category,
 * and its distance where the node used one (with no point it answers km null whatever is kept). A kept answer from
 * before a change in Settings… is no answer for the new search (the card says it shows when the community answers),
 * and an odd body is none.
 */
export function searchCardFor(answer: HomeAnswer | null | undefined, inst: Pick<HomeCardInstance, 'id' | 'settings'>): HomeSearchCard | null {
    const raw = (answer?.cards as Record<string, unknown> | undefined)?.[inst.id] as Partial<HomeSearchCard> | undefined;
    if (!raw || typeof raw !== 'object' || typeof raw.q !== 'string' || !Array.isArray(raw.items)) return null;
    const s = readSearchSettings(inst.settings);
    const card: HomeSearchCard = { q: raw.q, kind: raw.kind ?? 'any', category: raw.category ?? null, km: typeof raw.km === 'number' ? raw.km : null, items: raw.items, more: raw.more === true };
    if (card.q !== s.q || card.kind !== s.kind || card.category !== (s.category ?? null)) return null;
    if (card.km !== null && card.km !== (s.km ?? null)) return null;
    return card;
}

/** The card's first line: the words and the distance ("eggs · within 5 km"); just the words with no point. */
export function searchFirstLine(q: string, km: number | null): string {
    const words = q.trim().replace(/\s+/g, ' ') || t('Every listing');
    // "within 5 km", or nothing where the node had no point (it ignored the distance).
    return km ? t('{words} · within {km} km', { words, km }) : words;
}

/** A search that finds nothing says so in its own words: "No eggs within 5 km right now". */
export function searchEmptyLine(q: string, km: number | null): string {
    const words = q.trim().replace(/\s+/g, ' ');
    if (words) return km ? t('No {words} within {km} km right now', { words, km }) : t('No {words} right now', { words });
    return km ? t('No listings within {km} km right now', { km }) : t('No listings right now');
}
/** Arrange's line while a node before the frame can't keep the member's cards (§2.3). */
export const NOT_ON_ACCOUNT_LINE = word("Your community's server needs an update before your cards follow you to other devices.");

/** Whose place the sun and moon card shows, as its settings sheet offers it (CARD-FRAME §4). */
export const SKY_PLACE_CHIPS: ReadonlyArray<{ place: SkySettings['place']; label: WordKey }> = [
    { place: 'community', label: word('Your community') }, { place: 'me', label: word('Your area') },
];
/** Arrange's line for a sun and moon card with no place to work from. */
export const SKY_NO_PLACE_LINE = word('Nothing to show now: no place is known.');
/**
 * Add a card's line under a card on Home's list that draws nothing now (W1 of the 23 Dec 2026 sweep): the Arrange strip's own
 * heading, so "On Home" alone never reads as a promise the screen didn't keep.
 */
export const NOTHING_TO_SHOW_LINE = word('Nothing to show now');

/**
 * The sun and moon card's words (@beanpool/core sky.ts), worked out on the phone with no request: from the community's
 * place in the answer, else the member's area, else the phone's last known place where Home already has it; `place: 'me'`
 * puts the member's first. Null: no place is known, and the card isn't drawn. Times are the phone's own clock.
 */
export function skyOf(
    answer: Pick<HomeAnswer, 'me'> & { cards: Pick<HomeCards, 'community'> },
    inst: Pick<HomeCardInstance, 'settings'>,
    device: { lat: number; lng: number } | null | undefined,
    now: number = Date.now(),
): SkyToday | null {
    const place = skyPlaceFor(readSkySettings(inst.settings), { community: answer.cards.community?.place, member: answer.me?.area, device });
    return place ? skyToday(place, now) : null;
}

// ── The picker (§1.2) ─────────────────────────────────────────────────────────────────────────────────────────────

export interface PickerRow {
    type: HomeCardId;
    name: string;
    line: string;
    /** `add`: an Add button; `on-home`: a one-of-a-kind already there; `full`: an instance type at its limit. */
    state: 'add' | 'on-home' | 'full';
    /** "2 of 5 on Home", for an instance type with one there. */
    count: string | null;
    /** A type's own state line ("All tips seen"). */
    status: string | null;
    hasSettings: boolean;
}

export interface PickerGroup { id: HomeCardGroup; name: string; rows: PickerRow[] }

/**
 * The picker's groups (For you · Around you · Getting started), each type this node can show and this build can draw,
 * in the catalogue's order. Never a type that isn't here, never one shown as locked. A pinned `find` is on Home already
 * and not listed. `full`: Home holds 24 cards, so every Add goes.
 */
export function pickerGroups(
    answer: Pick<HomeAnswer, 'profile' | 'features'> & { cards?: HomeCards; me?: HomeMe | null }, layout: HomeLayout | null, role: HomeRole,
    pinned: readonly HomeCardId[] = [], status: Partial<Record<HomeCardId, WordKey>> = {},
    /** Types not offered here: Welcome once it would not be drawn ({@link welcomeUp}), so nothing added sits unseen. */
    skip: readonly HomeCardId[] = [],
): { groups: PickerGroup[]; full: boolean } {
    const list = listOf(layout);
    const full = list.length >= HOME_FRAME_LIMITS.cards;
    const groups = HOME_CARD_GROUPS.map(g => ({ id: g.id, name: t(g.name), rows: [] as PickerRow[] }));
    for (const entry of HOME_CARD_TYPES) {
        if (entry.fixed || !HOME_DRAWN.has(entry.id) || pinned.includes(entry.id) || skip.includes(entry.id) || !cardOnNode(entry.id, answer, role)) continue;
        const n = list.filter(c => c.type === entry.id).length;
        const max = entry.multiple?.max ?? 1;
        const state: PickerRow['state'] = !entry.multiple && n > 0 ? 'on-home' : n >= max ? 'full' : 'add';
        groups.find(g => g.id === entry.group)!.rows.push({
            type: entry.id,
            name: cardName(entry.id, answer.profile),
            line: t(entry.line),
            state: full && state === 'add' ? 'full' : state,
            count: entry.multiple && n > 0 ? t('{n} of {max} on Home', { n: Math.min(n, max), max }) : null,
            status: status[entry.id] ? t(status[entry.id]!) : null,
            hasSettings: !!entry.readSettings && entry.id !== 'tools',
        });
    }
    return { groups: groups.filter(g => g.rows.length > 0), full };
}

/** What the screen reader hears, and the live line says, when a card is added or removed (§1.3). */
export const addedLine = (name: string) => t('{card} added to Home', { card: name });
export const removedLine = (name: string) => t('{card} removed. Add a card brings it back.', { card: name });

// ── What is asked, and what is drawn ───────────────────────────────────────────────────────────────────────────────

/**
 * Whether a node of this kind can show the card to this reader: core's one rule (home-frame.ts `onNode`, per type: no
 * Beans, deals, enterprise, Decide or invites on the worldwide community; Grow your community only where the reader can
 * invite; Find your community only on the global node; "Your way back in" where the 12-words door is open, where the node
 * sent one, or for a member whose 12 words are their only way back, `me.wayBack` 'words', an invite-only community's
 * included), and only for a type this build draws. The answer's `me` goes to core with it (review of #3114, round 2), so
 * the picker, Arrange, what is asked and what is drawn all read the one rule. Home draws only these whatever an answer
 * holds, the picker lists only these, and Arrange's "Nothing to show now" is said of a card that could show, never of one
 * that can't.
 */
export function cardOnNode(type: HomeCardId, answer: Pick<HomeAnswer, 'profile' | 'features'> & { cards?: HomeCards; me?: HomeMe | null }, role?: HomeRole): boolean {
    // A member with a sign-in's copy linked here (`covered`) is still asked for it: the phone's card is mounted from the
    // list (index.tsx), and only Home's word ("covered": words false) marks its record linked and puts it away
    // (OneWayBackCard, utils/one-way-back.ts `oneWayBackFromNode`), a record started while the words were the only way back
    // included. Core's catalogue has no such rule: the web reads `me.wayBack` from any answer.
    if (type === 'safety' && answer.me?.wayBack === 'covered') return true;
    const t = homeCardType(type);
    return !!t && HOME_DRAWN.has(type) && t.onNode({ profile: answer.profile, features: answer.features, cards: answer.cards as Record<string, unknown> | undefined, me: answer.me }, role);
}

/** The reader's role on this node as the node said it (GET /api/node-admin/me, utils/node-admin.ts): null for none, undefined not heard. */
export type HomeRole = 'owner' | 'admin' | 'moderator' | null | undefined;

/**
 * Whether the reader can invite on this node (PR #1483 review 4166559683): invites are on, and where only the community's
 * admins invite (`features.door === 'admins'`, utils/invite-entries.ts `onlyAdminsInvite`) the node has said they are an
 * owner or admin. People → Invites' own rule for a role the node has said (invite-entries.ts `mayInviteHere`, said again
 * here so this file stays pure; a test holds the two together). A role not heard yet counts as no here: Home never asks
 * a member for something they may not be able to do, nor keeps First steps open on it (design §6.3). Core's
 * `readerMayInvite`, the one rule the web's Welcome reads too.
 */
export function invitesForReader(features: HomeAnswer['features'], role: HomeRole): boolean {
    return readerMayInvite(features, role);
}

/**
 * Whether the reader tailors this Home: a member (the answer has a `me`). A visitor's answer (a key with no account on
 * the global node gets the public cards, routes/home.ts) has no "…", no Add a card, no Arrange and no hint, and the
 * phone never sends a layout for it: the node keeps a Home only for its members (design §2 (c)).
 */
export const canTailor = (answer: Pick<HomeAnswer, 'me'> | null | undefined): boolean => !!answer?.me;

/**
 * The instance ids to ask the node for (`cards=`), core's rule: catalogue order then id, so a move never changes the
 * address and a repeat read can be a 304; the fixed two, every instance in the list the node builds, and a pinned card
 * whatever the list says. A type this build doesn't know is never asked. `pinned`: {@link askPinned}.
 *
 * `answer`: the node's answer in hand, if any. With one, a type this node doesn't show ({@link cardOnNode}: Beans, deals,
 * enterprise or Decide on the global node, a feature switched off) is never asked, so the node builds nothing nobody
 * draws (review of #1699, finding 5). With none yet, every type in the list is asked, and the answer says which stay.
 * Find your community is asked as before (by its pin, and wherever the list names it): the node builds it only where
 * its directory is, and keeping it keeps a local member's address what their first read's was, so a return is a 304.
 * Where "Your way back in" is asked, Your Beans and Your deals are too, on the list or not (core `WAY_BACK_ASKS`): its
 * schedule goes by the balance and an open deal, so it keeps the web's days whatever the member keeps on Home (review of
 * #3341). Home draws only the list.
 */
export function cardsToAsk(
    layout: HomeLayout | null, pinned: readonly HomeCardId[] = [], answer?: Pick<HomeAnswer, 'profile' | 'features'> & { cards?: HomeCards; me?: HomeMe | null } | null,
): string[] {
    // A Home never saved is the default list (DESIGN-home-default-fable.md §2.2), asked in the one first read. Before the node
    // has answered, the caller passes the global node's profile when the phone's copy says it is that one (index.tsx
    // `globalAsk`, §2.9); with nothing known, the node builds none it doesn't show (routes/home-answer.ts `shownHere`), and
    // once an answer is in hand only those it shows are asked (review of #1699, finding 5).
    return frameCardsToAsk(layout ?? defaultHomeLayout(), pinned, type => HOME_DRAWN.has(type) && (!answer || type === 'find' || cardOnNode(type, answer)));
}

/**
 * The pins to ask by: the account's, from the answer in hand; with none yet, `find` counts as pinned, so it is asked for
 * until an answer says whether it still is (the web app's rule, apps/pwa lib/home-cards.ts `askedCards`).
 */
export function askPinned(
    answer: (Pick<HomeAnswer, 'profile' | 'me'> & { cards?: { find?: { watches?: unknown[] | null } } }) | null | undefined,
    now: number,
    ctx?: { hasOpenKnock?: boolean; hasOpenWatch?: boolean; knocks?: readonly { sentAt?: unknown; cancelledAt?: string }[] } | boolean,
): HomeCardId[] {
    return answer ? pinnedCards(answer, now, ctx) : ['find'];
}

/** The member's starred categories: the account's, else the phone's own (the Market's For You stars, `bp_fav_categories`). */
export function effectiveInterests(accountInterests: readonly string[] | null | undefined, phone: readonly string[] | null | undefined): string[] {
    const pick = accountInterests && accountInterests.length ? accountInterests : phone ?? [];
    return [...new Set(pick.filter((c): c is string => typeof c === 'string' && c.length > 0))];
}

/** What an item is starred by: its category alone (the Pulse's items have no tags), or its category and its tag ids. */
export type StarredBy = string | { category?: string | null; tags?: readonly string[] | string | null };

/**
 * Starred first, the rest after, each part in the order it came (§4.3), by core's one rule (@beanpool/core interests.ts,
 * #3408): a category star by the item's category, an older word counting as its id; a theme star (Music, Sport...) by a tag
 * at or under one of its roots, wherever the listing is filed. Stars that are category ids only order exactly as before.
 */
export function starredFirst<T>(items: readonly T[], of: (t: T) => StarredBy, interests: readonly string[]): T[] {
    return coreStarredFirst(items, t => { const by = of(t); return typeof by === 'object' && by !== null ? by : { category: by }; }, interests);
}

/**
 * The chips "What are you into?" and the Market's For You panel draw (#3408 slice I4): the interests this community keeps
 * (`features.interestIds`, sent by a server from slice I2), in the picker's order, by core interestsShown. A server from
 * before it names none, and the Market's 17 categories are drawn, as before: a chip is never drawn whose star it would drop.
 */
export function interestChips(features: object | null | undefined): readonly Interest[] {
    const ids = (features as { interestIds?: unknown } | null | undefined)?.interestIds;
    return interestsShown(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : null);
}

/** What the phone knows beside the answer, for the shown-when rules that are the phone's. */
export interface HomeDrawContext {
    /** The member's interests as the phone has them now (a tap shows before the save lands). */
    interests: readonly string[];
    /** The interests card was opened from the Market card's "Tune". */
    tuneOpen: boolean;
    /** The `safety` card's schedule says it is up (components/OneWayBackCard.tsx reports it). */
    safetyUp: boolean;
    /** Lines in Needs you once the phone's own are merged in ({@link mergeNeeds}); absent: the answer's alone. */
    needs?: number;
    /** The reader's role here, for where only admins invite ({@link invitesForReader}); absent: not heard. */
    role?: HomeRole;
    /** The phone remembers a knock this account sent (utils/knock.ts `rememberedKnocks`); absent: not read yet. */
    knocked?: boolean;
    /** Whether an open knock is known to wait (Lounge L1). */
    hasOpenKnock?: boolean;
    /** Whether a place watch is open (Lounge L1). */
    hasOpenWatch?: boolean;
    /** Remembered knocks to evaluate wait-based pinning (Lounge L1). */
    knocks?: readonly { sentAt?: unknown; cancelledAt?: string; [key: string]: unknown }[];
    /** The phone's clock, for the 30-day pin; absent: now. */
    now?: number;
    /** The Tips card has a tip to show (@beanpool/core home-tips.ts, from the device's record); absent: none. */
    tipsUp?: boolean;
    /** The phone's last known place, only where Home already reads it (the global node, location allowed); absent: none. */
    place?: { lat: number; lng: number } | null;
    /** The tour ended on this phone (Done or Skip) before the account's answer says so; absent: the answer's word. */
    tourOver?: boolean;
    /** The tour was started again on this phone (Take the tour again) before the account's answer says "open". */
    tourOpen?: boolean;
    /** BeanPool's part of the welcome was drawn first for another community on this phone (utils/welcome-part.ts): no tile here. */
    welcomeElsewhere?: boolean;
    /** First steps' "Hear when someone answers you" (utils/notification-permission.ts `notifyStep`); absent or null: no such line. */
    notify?: boolean | null;
    /**
     * The card for credit someone gave them is on Home (its full card or its band: components/home/GiftHomeCard.tsx): First
     * steps drops its "Post your first Offer" line meanwhile, so Home asks once (DESIGN-credit-unlock-offer-fable.md §2.5).
     */
    giftUp?: boolean;
    /** What the one answer says of the way back (utils/way-back-answer.ts), over this community's own word; absent: not read yet. */
    wayBack?: Pick<WayBackAnswer, 'kind' | 'saidKept'> | null;
}

/** The starter set as a Home never saved (DESIGN-getting-started-fable.md §1). */
export const STARTER_LAYOUT: HomeLayout = { v: 2, cards: starterCards(), dismissed: {}, updatedAt: null };

/**
 * The Home a reader sees when none is saved: Getting started alone (core's default, null here) for a member whose tour
 * hasn't ended; the starter set once it has, and for a visitor (their public cards, never a tour).
 */
export function shownLayout(answer: Pick<HomeAnswer, 'me'> | null | undefined, layout: HomeLayout | null, ctx: Pick<HomeDrawContext, 'tourOver'> = {}): HomeLayout | null {
    if (layout || !answer) return layout;
    return !answer.me || tourOverFor(answer, ctx) ? STARTER_LAYOUT : null;
}

/** Whether the tour has ended for this reader: the account says so, or this phone just ended it. */
export const tourOverFor = (answer: Pick<HomeAnswer, 'me'>, ctx: Pick<HomeDrawContext, 'tourOver'> = {}): boolean =>
    !!ctx.tourOver || tourEnded(answer.me?.tour);

/**
 * How the welcome tile is drawn for this reader (DESIGN-onboarding-home-landing-fable.md §4.2-§4.3, core `welcomeShape`): a
 * member's, full for seven days after joining, then one band, until the tour ends or Got it (on the account, or on this phone
 * just now). Never where BeanPool's part was drawn first for another community on this phone (`welcomeElsewhere`,
 * utils/welcome-part.ts). A join date not heard keeps it full.
 */
export const welcomeShapeFor = (answer: Pick<HomeAnswer, 'me'>, ctx: Pick<HomeDrawContext, 'tourOver' | 'tourOpen' | 'now' | 'welcomeElsewhere'> = {}): WelcomeShape =>
    !answer.me || ctx.welcomeElsewhere ? null : welcomeShape(!ctx.tourOpen && tourOverFor(answer, ctx), answer.me.joinedAt, ctx.now ?? Date.now());

/** Whether the welcome tile is drawn at all, full or as its band ({@link welcomeShapeFor}). */
export const welcomeUp = (answer: Pick<HomeAnswer, 'me'>, ctx: Pick<HomeDrawContext, 'tourOver' | 'tourOpen' | 'now' | 'welcomeElsewhere'> = {}): boolean =>
    welcomeShapeFor(answer, ctx) !== null;

/**
 * Welcome's lines (§2.3), from the one Home answer, by core's one rule for both apps (`welcomeFacts`, home-welcome.ts):
 * "You're in {community}." (none when the name isn't known; the global community's own sentence there), whose invite
 * brought the reader (`me.invitedBy`, with a name to say), and whether they are the first one here (an owner alone on a new
 * local community that nobody invited: "You're the first one here.", in place of the inviter's line).
 */
export function welcomeFacts(answer: Pick<HomeAnswer, 'me' | 'profile' | 'cards'>): WelcomeFacts {
    return coreWelcomeFacts({ profile: String(answer.profile), me: answer.me, cards: answer.cards });
}

/**
 * A link to the tabs' first screen that means the Market's deals (`/` or `/(tabs)` with `tab=deals` or `dealsTab`, as
 * the map's "My deals" sends: app/(tabs)/map.tsx is not changed here): Home passes it on to the Market. Null otherwise.
 */
export function marketForward(params: { tab?: string | string[]; dealsTab?: string | string[] }): { tab: 'deals'; dealsTab?: string } | null {
    const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
    const tab = one(params.tab);
    const dealsTab = one(params.dealsTab);
    if (tab !== 'deals' && !dealsTab) return null;
    return dealsTab ? { tab: 'deals', dealsTab } : { tab: 'deals' };
}

/**
 * A First steps line (§3.1), with what is done. `suggestion`: a line that never holds the card open (the phone can't
 * tick it: a knock is kept on the community knocked on, not here); it goes once the phone remembers a knock.
 */
export interface StepLine {
    id: 'offer' | 'photo' | 'interests' | 'need' | 'invite' | 'post' | 'ask' | 'name' | 'area' | 'sawLedger' | 'saidHello' | 'watch' | 'words' | 'notify';
    text: string; done: boolean; suggestion?: true;
}

/**
 * The two lines First steps ends with on both nodes (DESIGN-home-default-fable.md §2.4, §2.9), each only where it applies:
 * "Keep your 12 words safe" while the node says the words are the only way back (`steps.words` false, or true once kept),
 * and "Hear when someone answers you" on a phone that has to ask (`notify`, utils/notification-permission.ts
 * `notifyStep`: null on Android 8 to 12, after the phone's no, or where notifications can't load; it stays through a Later).
 */
function lastLines(steps: NonNullable<HomeCards['steps']>, notify: boolean | null | undefined): StepLine[] {
    const lines: StepLine[] = [];
    if (typeof steps.words === 'boolean') lines.push({ id: 'words', text: t(FIRST_STEPS_WORDS.words), done: steps.words });
    if (typeof notify === 'boolean') lines.push({ id: 'notify', text: t(FIRST_STEPS_WORDS.notify), done: notify });
    return lines;
}

/**
 * `canInvite`: whether the reader can invite here ({@link invitesForReader}). The node sends `invited: false` wherever
 * invites are on, whatever its door (routes/home-answer.ts), so where only admins invite a plain member gets no invite
 * line: First steps finishes on the lines they can do.
 */
export function stepLines(steps: NonNullable<HomeCards['steps']>, interestsSet: boolean, canInvite: boolean = true, notify?: boolean | null): StepLine[] {
    const lines: StepLine[] = [
        { id: 'offer', text: t('Post your first Offer'), done: steps.firstOffer },
        { id: 'photo', text: t('Add a photo to your profile'), done: steps.photo },
        { id: 'interests', text: t('Pick a few things you like'), done: steps.interests || interestsSet },
    ];
    // After the first Offer (a Need needs one where Beans are on): asking for one thing a neighbour could do (cold-start N2). A node
    // from before the fact (`firstNeed` absent) has no such line and keeps the card up for nothing else, so none is drawn for it.
    if (steps.firstOffer && typeof steps.firstNeed === 'boolean') {
        lines.push({ id: 'need', text: t("Ask for one thing you'd pay a neighbour for"), done: steps.firstNeed });
    }
    // After the first Offer, where invites are on (null: no such step here) and the reader can make one.
    if (steps.invited !== null && steps.firstOffer && canInvite) lines.push({ id: 'invite', text: t('Invite someone'), done: steps.invited });
    return [...lines, ...lastLines(steps, notify)];
}

/** Whether the answer carries a Find your community body the screen can read (its rows are checked as they are drawn). */
export const isFindCard = (v: unknown): v is HomeFind => isObj(v) && Array.isArray(v.communities);

/**
 * Whether a listed community is within reach for "Ask a community to let you in" (DESIGN-home-dashboard-fable.md §7: the
 * ask shows "while there is one within reach"): @beanpool/core's NEAR_COMMUNITY_KM, 250 km, the radius the global
 * node's listings use and every "near you" on both apps, so a community 9,000 km away is never suggested (#1517). A
 * community the node lists with no distance is not within reach.
 */
const withinReach = isNearKm;

/**
 * A community within reach (core's NEAR_COMMUNITY_KM) with an address to knock on, checked as Communities near you and the
 * find card check it (utils/community-origin.ts `communityOrigin`: an https host name or public IPv4 address, never a
 * private or IPv6 literal, a dotless host or the global node's own; #1517). Both of the same community.
 */
function communityToAsk(find: HomeFind | undefined): boolean {
    return !!find && isFindCard(find) && find.communities.some(c => isObj(c) && withinReach(c.distanceKm) && communityOrigin(c.url) !== null);
}

/**
 * The first-week card replaces First steps for a global member (§3.2, §6): the seven real steps, ticked by the node's
 * facts; a done step never un-ticks; the card ends after 14 days or all done.
 */
export function globalStepLines(steps: NonNullable<HomeCards['steps']>, _find?: HomeFind | undefined, _knocked?: boolean, notify?: boolean | null): StepLine[] {
    return [
        { id: 'name', text: t('Choose a name'), done: true },
        { id: 'area', text: t('Say roughly where you are'), done: !!steps.area },
        { id: 'photo', text: t('Add a picture (a preset counts)'), done: !!steps.photo },
        { id: 'sawLedger', text: t('Look at an example Ledger'), done: !!steps.sawLedger },
        { id: 'post', text: t('Post something free or for swap'), done: !!steps.firstPost },
        { id: 'saidHello', text: t('Say hello to someone near you'), done: !!steps.saidHello },
        { id: 'watch', text: t("Tell me when a community starts here, or say you'd help start one"), done: !!steps.watch },
        // The same two last lines as a local community's (§2.9).
        ...lastLines(steps, notify),
    ];
}

/**
 * Whether this answer previews Beans: /api/home's `features` are the reader's own (W1), with the node's `showcase`.
 * Then Home shows the Your Beans preview card; First steps gains no line for it, since the getting-started tour's Ledger
 * step is the way in (scratch/global-node/DESIGN-getting-started-fable.md pick 10, Marty yes).
 */
export function homeBeansPreview(answer: Pick<HomeAnswer, 'features'>): boolean {
    return featureModeFor('beans', answer.features as Record<string, unknown>) === 'preview';
}

/**
 * The new-account limits, said before the member meets them (§3.1, §6.2, §7): "For your first 3 days: 3 posts and 10
 * new chats a day." ("7 days: 2 posts and 3 new chats" for a member who came in by 12 words), from the node's own numbers
 * (`me.probation`, read tolerantly: it comes off the network). Nothing when the node sends none or the limits are over.
 */
export function probationSentence(p: HomeProbation | null | undefined): string | null {
    if (!isObj(p) || p.onProbation !== true) return null;
    const whole = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
    const hours = whole(p.endsWhen?.hours);
    const posts = whole(p.limits?.posts?.limit);
    const chats = whole(p.limits?.new_dm_recipients?.limit);
    if (!hours || posts === null || chats === null) return null;
    // Three counts in one sentence: each is its own plural, then the sentence holds them.
    const span = hours % 24 === 0 ? tn(hours / 24, '{n} day', '{n} days') : tn(hours, '{n} hour', '{n} hours');
    return t('For your first {span}: {posts} and {chats} a day.', {
        span, posts: tn(posts, '{n} post', '{n} posts'), chats: tn(chats, '{n} new chat', '{n} new chats'),
    });
}

/**
 * First steps as this node says it: a local community's lines, or the global node's lines and the new-account limits,
 * each ending with the two lines of DESIGN-home-default-fable.md §2.4 where they apply. Only what is left is drawn
 * (`left`), with one quiet line of progress (`count`, "2 of 5 done"). `show`: a line is left and the card's days aren't
 * up: 30 after joining on a local community (core `firstStepsOver`, the node's own rule), the global node's first 14
 * days (its `young` rule, unchanged: a join date not heard is not new there). The join date is the account's
 * (`me.joinedAt`, as the 30-day pin reads it; the node fills it and `steps.joinedAt` from the same row).
 */
export function firstSteps(
    answer: HomeAnswer, ctx: Pick<HomeDrawContext, 'interests' | 'role' | 'knocked' | 'now' | 'notify' | 'giftUp' | 'wayBack'>,
): { lines: StepLine[]; left: StepLine[]; count: string; note: string | null; show: boolean } {
    const sent = answer.cards.steps;
    if (!sent) return { lines: [], left: [], count: '', note: null, show: false };
    // "Keep your 12 words safe" is ticked by the member's word as the card is: the newest on this phone, a tick taken back
    // included, else the account's ({@link wordsKeptOn}). A sign-in's copy that brings the account back is no line, wherever
    // it is kept, as the node itself says of one linked here (`words` null).
    const said = ctx.wayBack?.saidKept ?? wordsKeptOn(answer);
    const s = typeof sent.words === 'boolean' ? { ...sent, words: !said && ctx.wayBack?.kind === 'kept' ? null : said } : sent;
    const global = answer.profile === 'global';
    const all = global
        ? globalStepLines(s, answer.cards.find, !!ctx.knocked, ctx.notify)
        : stepLines(s, ctx.interests.length > 0, invitesForReader(answer.features, ctx.role), ctx.notify);
    // The gift's card asks for the first Offer while it is on Home: one ask, not two.
    const lines = ctx.giftUp ? all.filter((line) => line.id !== 'offer') : all;
    const left = firstStepsLeft(lines);
    const count = firstStepsCount(lines);
    const note = global ? probationSentence(answer.me?.probation) : null;
    const joinedAt = answer.me?.joinedAt ?? s.joinedAt ?? null;
    const now = ctx.now ?? Date.now();
    if (global) {
        const joined = Date.parse(joinedAt ?? '');
        const young = Number.isFinite(joined) && now - joined < STEPS_NEW_DAYS * DAY_MS;
        // §3.2, §6: the card ends after 14 days or all done
        return { lines, left, count, note, show: young && left.length > 0 };
    }
    return { lines, left, count, note: null, show: left.length > 0 && !firstStepsOver(joinedAt, now, 'local') };
}

/**
 * "Near you" (§3.1): on the global node the nearest first, those with no distance after in the order they came; then
 * what the member starred first, each part keeping that order (interests reorder, never filter). Elsewhere what's new, starred
 * first, as H2 drew it. The node orders it so too, but the phone's stars can be newer than its answer.
 */
export function marketInOrder<T extends { category: string; tags?: readonly string[] | string | null; distanceKm?: number | null; pinned?: boolean | null }>(
    items: readonly T[], interests: readonly string[], profile: string,
): T[] {
    const near = profile === 'global' ? nearestFirst(items) : [...items];
    const ordered = starredFirst(near, i => ({ category: i.category, tags: i.tags }), interests);
    // A live pin leads whatever the stars and the distance say (the node put it first; the phone's reordering keeps it there).
    return [...ordered.filter(i => i.pinned), ...ordered.filter(i => !i.pinned)];
}

/**
 * The unit after a Need's price, in the words the Market's list card writes it with (market.tsx `priceUnit`, so no new words):
 * per hour, day, week or month; none for a fixed price (a total) or a kind this build does not know.
 */
export function askedUnit(priceType: string | null | undefined): string {
    if (!isPriceUnit(priceType)) return '';
    switch (priceType) {
        case 'hourly': return t('/Hr', undefined, 'price per hour');
        case 'daily': return t('/Dy', undefined, 'price per day');
        case 'weekly': return t('/Wk', undefined, 'price per week');
        case 'monthly': return t('/Mo', undefined, 'price per month');
        case 'yearly': return t('/Yr', undefined, 'price per year');
        case 'per_kg': return t('/kg', undefined, 'price per kilo');
        case 'fixed':
        case 'each':
            return '';
        default: {
            const _exhaustive: never = priceType;
            return _exhaustive;
        }
    }
}

/**
 * The second line of an "Asked near you" row ("Vic · 20 Beans · 2h ago", "20 Beans /Hr · 2h ago", "Free · 3d ago"): what the Need pays,
 * with its unit when it is priced by the hour, day, week or month (the Need it opens says the same), where Beans show, then how
 * long ago it was asked. A Need that asks nothing says Free, with no unit; a node that sent no figure, or one without Beans, says
 * no price. Never a price the node did not send.
 */
export function askedFacts(p: Pick<HomeNeedItem, 'by' | 'price_c' | 'priceType' | 'createdAt'>, showsBeans: boolean, nowMs: number = Date.now()): string {
    // Whole hundredths only (isHundredths): a figure that isn't one says no price, never a number.
    const price = showsBeans && isHundredths(p.price_c)
        ? (freePriceWords(p.price_c, 'need') ?? [beansAmount(p.price_c), askedUnit(p.priceType)].filter(Boolean).join(' '))
        : null;
    return [p.by, price, timeAgoInWords(p.createdAt, nowMs)].filter(Boolean).join(' · ');
}

/**
 * The Needs "Asked near you" lists: those asked in the last 30 days (core askedStillShown, the node's rule too), so a kept
 * answer read again later drops what has grown old since. With none left the card is not drawn.
 */
export function askedRows(items: readonly HomeNeedItem[] | undefined, nowMs: number = Date.now()): HomeNeedItem[] {
    return Array.isArray(items) ? items.filter(i => askedStillShown(i.createdAt, nowMs)) : [];
}

/** The 📌 a pinned Home row draws before its title (DESIGN-pinning-fable.md §2.2): nothing on any other row. */
export function pinMark(row: { pinned?: boolean | null }): string {
    return row.pinned ? '📌 ' : '';
}
/** A pinned Home row's text with its 📌 before it (see pinMark). */
export function withPin(text: string, row: { pinned?: boolean | null }): string {
    return `${pinMark(row)}${text}`;
}

function nearestFirst<T extends { distanceKm?: number | null }>(items: readonly T[]): T[] {
    const far = (t: T) => (typeof t.distanceKm === 'number' && Number.isFinite(t.distanceKm) ? t.distanceKm : Infinity);
    return items.map((t, i) => ({ t, i })).sort((a, b) => (far(a.t) - far(b.t)) || (a.i - b.i)).map(x => x.t);
}

/**
 * The cards to draw, top to bottom (§3.2): the member's list in their order (a pinned `find` at the top, drawn
 * defensively by {@link cardOrder}), each card only while it has something to say. A card's body is keyed by its
 * instance id in the answer (`cards[id]`); a one-of-a-kind card's id is its type.
 */
export function cardsToDraw(answer: HomeAnswer, layout: HomeLayout | null, ctx: HomeDrawContext): HomeCardInstance[] {
    const c = answer.cards as Record<string, unknown> & HomeCards;
    const global = answer.profile === 'global';
    const canInvite = invitesForReader(answer.features, ctx.role);
    const pinned = pinnedCards(answer, ctx.now ?? Date.now(), ctx);
    const shows = ({ id, type, settings }: HomeCardInstance): boolean => {
        if (!cardOnNode(type, answer, ctx.role)) return false;
        switch (type) {
            case 'needs': return ctx.needs !== undefined ? ctx.needs > 0 : !!c.needs?.items?.length;
            case 'safety': return ctx.safetyUp;
            case 'find': return isFindCard(c.find);
            case 'steps': return firstSteps(answer, ctx).show;
            case 'interests': return !!answer.me && (ctx.interests.length === 0 || ctx.tuneOpen);
            // The welcome tile (DESIGN-onboarding-home-landing-fable.md §4.1-§4.3): a member's only, never a visitor's, until the
            // tour is done or Got it; full for seven days, a band after (core `welcomeShape`). The picker offers it only then.
            case 'start': return welcomeUp(answer, ctx);
            // A member's only, never a visitor's; a suspended member still learns the app.
            case 'tips': return !!answer.me && !!ctx.tipsUp;
            case 'invite': return !global && canInvite && !!answer.me?.firstOffer;
            case 'market': return !!c.market && (c.market.items.length > 0 || !!c.market.examples);
            // Real open Needs only: drawn while the node sent a row, never an empty box (cold-start N2).
            case 'asked': return askedRows(c.asked?.items, ctx.now).length > 0;
            // Learn something local (slice K7): while it has a row this app can draw (core learnHomeLines); a member with
            // nothing to show gets no card, and an arriving card is drawn by the same rule.
            case 'learn': return learnHomeLines(c.learn, LEARN_OPENS) !== null;
            case 'decide': return !!c.decide && decideLines(c.decide, answer.features, 0).length > 0;
            // Drawn with no body too (SEARCH_OFFLINE_LINE), so a member on 2G knows the add took; a search that finds
            // nothing says so (searchEmptyLine).
            case 'search': return true;
            // A member's chat (DESIGN-home-chosen-chat-fable.md §2): drawn with no body too ("Pick a chat", the name before
            // the node answers, "You're no longer in this chat." with Remove): the frame never drops it by itself.
            case 'chat': return !!answer.me;
            // Worked out on the phone; drawn only where a place is known (CARD-FRAME §4).
            case 'sky': return skyOf(answer, { settings }, ctx.place) !== null;
            case 'community': return true;
            // The forum's newest topics (slice F3 part 2): worked out on the phone from the forum's list, a member's (drawn with no
            // body yet too, so it never jumps in when the list comes), and a visitor's where anyone may read the forum ("From the
            // forum", slice F7: its body draws the frame only around something).
            case 'forum': return !!answer.me || forumPublicOn(answer.features);
            // A Your tools card (home-tools-card) or a tool's card: worked out on the phone (asks: 'none').
            case 'tools': return !!answer.me;
            default: return isToolHomeCard(type) ? !!answer.me : c[id] !== undefined;
        }
    };
    // No saved layout: the default list, Welcome on top, until the tour ends, then the same less Welcome (a Done whose
    // write is still out). Nothing folds behind Welcome: the cards are there from the first second (DESIGN-home-default §2.2).
    const base = withVisitorForum(shownLayout(answer, layout, ctx), answer);
    return cardOrder(base, pinned).filter(shows);
}

/** "From the forum" (slice F7) on a visitor's Home where anyone may read the forum: after the Market card, beside "Near you". */
function withVisitorForum(layout: HomeLayout | null, answer: HomeAnswer): HomeLayout | null {
    if (answer.me || !layout || !forumPublicOn(answer.features) || layout.cards.some(c => c.type === 'forum')) return layout;
    const cards = layout.cards.slice();
    cards.splice(cards.findIndex(c => c.type === 'market') + 1, 0, { id: 'forum', type: 'forum' });
    return { ...layout, cards };
}

/**
 * The community's word on the account's way back, from an answer that asked for `safety` and was answered as the
 * account's own (a `me`). Null when the answer can't say (not asked, or a visitor's answer), and the "one way back" card
 * asks for itself as before.
 *
 * - `me.wayBack` (DESIGN-home-default-fable.md §2.5, the node's D1) decides who it is for: `covered` (a sign-in's copy is
 *   linked there) is no reminder; `words` is a reminder for every member whose words are the only way back, however they
 *   joined.
 * - `door`: whether the node takes a sign-in from them, which is `cards.safety` (the 12-words door's rule, the only one
 *   routes/open-join.ts `linkState` accepts): the card offers "Add a sign-in" only then (review of #3110, round 2).
 * - `kept`: the member said they still have their words (on the card, or Yes after the kit), anywhere ({@link wordsKeptOn}):
 *   the account's `me.wordsKept`, so it holds once First steps has gone (day 15 on global, day 30 on a local community,
 *   or every line done: the node then sends no `steps`).
 * - A node from before D1 sends no `wayBack`: `cards.safety` alone, as before.
 */
export function safetyWord(answer: HomeAnswer, asked: readonly string[]): { words: boolean; joinedAt: number | null; door?: boolean; kept?: boolean } | null {
    if (!answer.me || !asked.includes('safety')) return null;
    const joined = answer.me.joinedAt ? Date.parse(answer.me.joinedAt) : NaN;
    const joinedAt = Number.isFinite(joined) ? joined : null;
    const door = !!answer.cards.safety;
    const way = answer.me.wayBack;
    if (way !== 'words' && way !== 'covered') return { words: door, joinedAt };
    if (way === 'covered') return { words: false, joinedAt };
    return { words: true, joinedAt, door, kept: wordsKeptOn(answer) };
}

/**
 * Whether the account says the member still has their 12 words: `me.wordsKept`, on every answer of their own (review of
 * #3114, round 2), or First steps' `steps.words` true (a node from before `wordsKept`). One way: only `true` counts.
 */
export function wordsKeptOn(answer: Pick<HomeAnswer, 'me' | 'cards'>): boolean {
    return answer.me?.wordsKept === true || answer.cards.steps?.words === true;
}

/** What an answer of the member's own says of their way back at that community, for the one answer (utils/way-back-answer.ts): null where it doesn't say. */
export function heardAtHome(url: string, answer: Pick<HomeAnswer, 'me' | 'cards'>): HeardAtHome {
    const { wayBack, wordsKept } = answer.me ?? {};
    return {
        url,
        saidKept: !answer.me ? null : wordsKeptOn(answer) ? true : wordsKept === false ? false : null,
        signIn: wayBack === 'covered' ? true : wayBack === 'words' ? false : null,
    };
}

// ── Needs you: the phone's own lines, and the node's ──────────────────────────────────────────────────────────────

/** What the phone's database says needs the member: deals and unread messages. `null` input: that kind didn't load. */
export interface LocalNeeds { entries: NeedsYouEntry[]; kinds: ReadonlySet<NeedsYouKind> }

export function localNeeds(me: string, now: number, transactions: NeedsYouTransaction[] | null, conversations: NeedsYouConversation[] | null): LocalNeeds {
    const kinds = new Set<NeedsYouKind>();
    if (transactions) kinds.add('deal');
    if (conversations) kinds.add('message');
    const entries = buildNeedsYou({ me, now, transactions, conversations, decisions: null, groupChats: null, admin: null });
    return { entries, kinds };
}

const SERVER_CLOSES = /closes (?:within the hour|in \d+ (?:hours?|days?))/;

/** The node words a vote's closing from hours and days only; the phone says it in the member's own time ("tonight"). */
export function voteLabelHere(item: HomeNeedsItem, now: number): string {
    if (item.kind !== 'vote' || !item.closesAt || !Number.isFinite(Date.parse(item.closesAt))) return item.label;
    // The node's sentence is English until the node speaks the member's language (translation slice S4): its closing is
    // put in the phone's own time only in English, never a translated phrase inside an English sentence.
    if (currentLanguage() !== 'en') return item.label;
    return item.label.replace(SERVER_CLOSES, closesInWords(item.closesAt, now));
}

const sameDeal = (a: NeedsYouTarget, b: NeedsYouTarget) => a.to === 'deal' && b.to === 'deal' && a.txId === b.txId;

/**
 * One list, as the header shows it, highest first:
 * - the node's admin work, votes and group lines;
 * - unread messages from the phone's own database when it could be read (it knows at once what was read here), else
 *   the node's line;
 * - a deal waiting from the phone's database when it has one, else the node's: the phone's copy of the trades can lag
 *   the node's until the next sync (measured on the emulator: a request made to the member showed in the answer, not yet
 *   on the phone), and a deal is the line that costs a member something if missed.
 */
export function mergeNeeds(
    node: readonly HomeNeedsItem[] | null | undefined, local: LocalNeeds | null, now: number, features?: HomeAnswer['features'] | null,
): NeedsYouEntry[] {
    // A short standing deal's live line (needs-you.ts standingEntries) is no "deal waiting": the phone holding one still
    // shows the node's deal line when it has none of its own, less the node's copy of that same standing deal (by txId).
    const phoneHas = (kind: NeedsYouKind) => kind === 'message'
        ? !!local?.kinds.has('message')
        : kind === 'deal' && !!local?.entries.some(e => e.kind === 'deal' && !e.standingId);
    const phoneStanding = new Set((local?.entries ?? []).flatMap(e => (e.standingId && e.target.to === 'deal' ? [e.target.txId] : [])));
    const sameStanding = (i: HomeNeedsItem) => i.kind === 'deal' && i.target.to === 'deal' && phoneStanding.has(i.target.txId);
    // A vote lands on Commons → Decide: never on a node without it (the node sends none there; this keeps it so).
    const lands = (i: HomeNeedsItem) => i.target.to !== 'decide' || !features || decideOnNode(features);
    const fromNode = (node ?? []).filter(i => !phoneHas(i.kind) && !sameStanding(i) && lands(i))
        .map((i): NeedsYouEntry => ({
            kind: i.kind,
            count: i.count,
            accent: i.accent,
            // Worded here from the facts the node sends, in the member's language (core needs-you-words.ts); its English
            // otherwise, with a vote's closing put in the phone's own time.
            label: nodeNeedsWords(i) ?? voteLabelHere(i, now),
            target: i.target,
        }));
    const fromPhone = (local?.entries ?? []).map(e => {
        // One deal the node names too: its words carry the listing's title.
        // A standing deal's live line keeps the phone's own words (translated, the day count from this clock).
        const named = e.kind === 'deal' && !e.standingId ? (node ?? []).find(i => i.kind === 'deal' && sameDeal(i.target, e.target)) : undefined;
        return named ? { ...e, label: named.label } : e;
    });
    const rank = (k: NeedsYouKind) => NEEDS_YOU_PRIORITY.indexOf(k);
    return [...fromPhone, ...fromNode].sort((a, b) => rank(a.kind) - rank(b.kind));
}

/**
 * Text a member or the node wrote, ended with one stop, so a screen reader's "… Opens the listing." never reads a
 * doubled one ("kept it up.. Opens it.", measured on the emulator).
 */
export function sentence(text: string): string {
    const trimmed = text.trim();
    return /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** A line of Needs you in words that say what waits, never by colour alone (§10): the accent has a ▲ too. */
export function needsLineA11y(e: NeedsYouEntry): string {
    return e.accent ? t('{line} Waiting on you.', { line: sentence(e.label) }) : e.label;
}

// ── Each card's words ─────────────────────────────────────────────────────────────────────────────────────────────

/** 2310 → "2,310"; never the phone's locale (Hermes builds differ). */
export const groupThousands = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/**
 * A figure in whole hundredths of a Bean, in words: −3500 → "−35", 1200 → "12", 1250 → "12.50", 123400 → "1,234" (core
 * formatHundredths: a true minus sign, two decimals unless whole, thousands grouped in English, the language's decimal
 * mark). Anything that isn't whole hundredths is "—", never a number.
 */
export function formatBeans(c: number): string {
    return formatHundredths(c);
}

/** "12 Beans", "1 Bean", "−35 Beans" from whole hundredths (1200, 100, −3500): the word translated (design M2), its plural form read from the Beans: core's words, sign and all. */
export function beansAmount(c: number): string {
    return coreBeansAmount(c);
}

/** Your Beans (§3.1): own balance only. Tiers are merit badges: the word, nothing about what it opens. */
export function beansLines(b: NonNullable<HomeCards['beans']>): { main: string; sub: string | null } {
    if (!b.activated && b.balance_c === 0) {
        return { main: t('0 Beans · nothing to repay'), sub: t('Your credit opens with a first trade.') };
    }
    if (b.frozen) {
        return { main: beansAmount(b.balance_c), sub: t('Spending is paused for now. You can still receive and sell.') };
    }
    if (!b.activated) return { main: beansAmount(b.balance_c), sub: t('Your credit opens with a first trade.') };
    // The node names the tier by its English id: shown as the tier's word (utils/trust-tier.ts), one it doesn't know as it came.
    const tier = b.tier && Object.prototype.hasOwnProperty.call(TIER_WORDS, b.tier) ? t(TIER_WORDS[b.tier as TierName]) : b.tier || null;
    return { main: t('{amount} · room to spend {room}', { amount: beansAmount(b.balance_c), room: formatBeans(b.room_c) }), sub: tier };
}

/** The community's card (§3.1): its name and totals, public by rule. */
export function communityLines(card: HomeCards['community'] | undefined, profile: string, invitesOn: boolean): { title: string; line: string } {
    const global = profile === 'global';
    const title = global ? t('The global community') : (card?.name?.trim() || cardName('community'));
    if (!card) return { title, line: '' };
    if (!global && card.members <= 1) {
        return { title, line: invitesOn ? t("1 member. You're first. Invite someone.") : t("1 member. You're first.") };
    }
    const members = tn(card.members, '{n} member', '{n} members', { n: formatCount(card.members) });
    if (card.tradesThisMonth !== undefined) {
        const trades = tn(card.tradesThisMonth, '{n} trade this month', '{n} trades this month');
        return { title, line: card.communities !== undefined
            ? t('{members} · {trades} · {communities}.', { members, trades, communities: communitiesListed(card.communities) })
            : t('{members} · {trades}.', { members, trades }) };
    }
    return { title, line: card.communities !== undefined
        ? t('{members} · {communities}.', { members, communities: communitiesListed(card.communities) })
        : t('{members}.', { members }) };
}

/** "38 communities listed": the worldwide community's count of the communities in its directory. */
export const communitiesListed = (n: number) => tn(n, '{n} community listed', '{n} communities listed', { n: formatCount(n) });

/**
 * Relative time in words for Home rows: "Just now", "5m ago", "2h ago", "3d ago", or the date ("15 Oct").
 * Shown through t() in the member's language.
 */
export function timeAgoInWords(dateString: string | null | undefined, nowMs: number = Date.now()): string {
    if (!dateString) return '';
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return '';
    const diffMs = nowMs - date.getTime();
    if (diffMs < 0) return t('Just now');
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHour / 24);

    if (diffSec < 60) return t('Just now');
    if (diffMin < 60) return t('{n}m ago', { n: diffMin });
    if (diffHour < 24) return t('{n}h ago', { n: diffHour });
    if (diffDay < 7) return t('{n}d ago', { n: diffDay });
    return formatDate(date, 'day-month');
}

/**
 * The faces and names Who joined may show: a local community's (the members list shows them to members already); on the
 * global node none, whatever an answer holds (§13 Q4: strangers, probation, harvesting; the node sends none there).
 */
export function joinedNames(card: NonNullable<HomeCards['joined']>, profile: string): { callsign: string; avatarUrl: string | null }[] {
    return profile === 'global' ? [] : (card.names ?? []);
}

/** Who joined (§3.1): faces and names on a local community; on the global node a count by area, no names. */
export function joinedLine(card: NonNullable<HomeCards['joined']>, profile: string = 'local'): string {
    const names = joinedNames(card, profile).map(n => n.callsign).filter(Boolean);
    if (names.length) {
        const more = card.count7d - names.length;
        if (more > 0) return tn(more, '{names} and {n} more joined this week.', '{names} and {n} more joined this week.', { names: names.join(', ') });
        if (names.length === 1) return t('{name} joined this week.', { name: names[0] });
        return t('{names} and {last} joined this week.', { names: names.slice(0, -1).join(', '), last: names[names.length - 1] });
    }
    const n = formatCount(card.count7d);
    return card.radiusKm
        ? tn(card.count7d, '{n} person within {km} km joined this week.', '{n} people within {km} km joined this week.', { n, km: card.radiusKm })
        : tn(card.count7d, '{n} person joined this week.', '{n} people joined this week.', { n });
}

export function dealsLine(card: NonNullable<HomeCards['deals']>): string {
    const open = tn(card.open, '{n} open', '{n} open');
    if (card.waitingOnMe) return t('{open} · waiting on you: {title}', { open, title: card.waitingOnMe.title });
    if (card.waiting === 0) return open;
    const waiting = tn(card.waiting, '{n} waiting on you', '{n} waiting on you');
    return `${open} · ${waiting}`;
}

export function enterpriseLine(card: NonNullable<HomeCards['enterprise']>): string {
    const requests = card.requests > 0 ? tn(card.requests, '{n} request to approve', '{n} requests to approve') : t('No requests waiting');
    if (card.others === 0) return requests;
    const others = tn(card.others, 'and {n} more you keep', 'and {n} more you keep');
    return `${requests} · ${others}`;
}

/** A screen a Home line opens, as `router.push` takes it. */
export interface HomeHref { pathname: string; params?: Record<string, string> }

/** Formal Decisions: Commons → Decide (app/(tabs)/projects.tsx). */
export const DECIDE_HREF: HomeHref = { pathname: '/(tabs)/projects', params: { section: 'decide' } };

/**
 * Whether Commons → Decide is there on this node: formal Decisions on, and the Commons tab shown (utils/node-profile.ts
 * `decisionsOn` and `hiddenTabsFor`, said again here so this file stays pure; a test holds the two together). The global
 * node has neither.
 */
export const decideOnNode = (features: HomeAnswer['features']): boolean => features.decisions !== false;
/** Polls are posts, on every node: the Market's Polls pill (app/(tabs)/market.tsx takes `filter=polls`). Decide never lists them. */
export const POLLS_HREF: HomeHref = { pathname: '/(tabs)/market', params: { filter: 'polls' } };

export interface DecideLine { id: 'decisions' | 'polls'; text: string; a11y: string; href: HomeHref }

/**
 * The Decide card (§3.1), one line per place, each one tap into where its things are listed:
 * - open Decisions → Commons → Decide, only where the node has Decisions and shows Commons (utils/node-profile.ts
 *   `decisionsOn`, `hiddenTabsFor`: the global node has neither);
 * - open polls → the Market's Polls, on every node.
 */
export function decideLines(card: NonNullable<HomeCards['decide']>, features: HomeAnswer['features'], now: number): DecideLine[] {
    const lines: DecideLine[] = [];
    if (card.open > 0 && decideOnNode(features)) {
        const closes = card.soonestClosesAt ? closesInWords(card.soonestClosesAt, now) : null;
        const text = !closes
            ? tn(card.open, '{n} Decision open', '{n} Decisions open')
            : card.open === 1
                ? t('1 Decision open, {closes}', { closes })
                : tn(card.open, '{n} Decision open, the first {closes}', '{n} Decisions open, the first {closes}', { closes });
        lines.push({ id: 'decisions', text, a11y: t('{line} Opens Decide, in Commons.', { line: sentence(text) }), href: DECIDE_HREF });
    }
    if (card.polls > 0) {
        const text = card.pollsMore ? t('{n}+ polls open', { n: card.polls }) : tn(card.polls, '{n} poll open', '{n} polls open');
        lines.push({ id: 'polls', text, a11y: t('{line} Opens the polls, in the Market.', { line: sentence(text) }), href: POLLS_HREF });
    }
    return lines;
}

export function groupLine(g: NonNullable<HomeCards['groups']>['items'][number]): string {
    if (g.muted) return t('{name} · muted', { name: g.name });
    return g.unread > 0 ? tn(g.unread, '{name} · {n} new', '{name} · {n} new', { name: g.name }) : t('{name} · quiet', { name: g.name });
}

/** "Sat 3 Oct", in the phone's own time. */
export function eventDay(iso: string): string {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '';
    return formatDate(d, 'weekday-day-month');
}

/**
 * "Sat 3 Oct · Working bee, The hall". The day is the place's, with its clock and zone when they are not this phone's
 * ("Sat 17 Oct, 20:50 Lagos time"); an online event reads in the phone's own time and says Online (§4).
 */
export function eventLine(e: HomeEventItem): string {
    const copy = eventCopyOf(e);
    const place = e.online ? t('Online') : copy ? (copy.from ? copyFromLine(copy.from) : null) : e.place;
    // A repeating event's rule rides after its next date: "Fri 16 Oct · ↻ Every Friday · Working bee, The hall".
    const repeats = repeatCaption(e.repeat ?? null, e.repeatUntil ?? null);
    return `${eventHomeWhen(e)}${repeats ? ` · ↻ ${repeats}` : ''} · ${pinMark(e)}${e.title}${place ? `, ${place}` : ''}`;
}

/** An event's answer, beside it on Home; and as the screen reader says it. Shown through t(). */
export const RSVP_WORDS: Record<'going' | 'interested', WordKey> = { going: word('Going'), interested: word('Interested') };
export const RSVP_SAID: Record<'going' | 'interested', WordKey> = { going: word("You're marked going."), interested: word("You're marked interested.") };

export function pulseTitle(p: HomePulseItem): string {
    return p.title?.trim() || t('A post from the Pulse');
}

/** The Market card's caption: "Near you" where listings come nearest first (the global node), else what's new. */
export function marketCaption(profile: string): string {
    return cardName('market', profile);
}

/** A card's caption: its type's name (fixed words, never member text); the Market's and the community's depend on the node. */
export function cardCaption(type: HomeCardId, answer: Pick<HomeAnswer, 'profile' | 'cards'> & Partial<Pick<HomeAnswer, 'me'>>): string {
    if (type === 'community') return communityLines(answer.cards.community, answer.profile, false).title;
    // A visitor's forum card (slice F7): "From the forum", beside "Near you".
    if (type === 'forum' && answer.me === null) return t(FORUM_VISITOR_WORDS.card);
    // The one you keep is a project: "Your project" (group decisions §3.1). A node too old to say: "Your enterprise".
    if (type === 'enterprise' && answer.cards.enterprise?.lifecycle === 'bounded') return t('Your project');
    return cardName(type, answer.profile);
}

// ── When Home asks the node again ─────────────────────────────────────────────────────────────────────────────────

/** The doorbells Home cares about (§5.2); any other kind of change leaves it as it is. */
export const HOME_DOORBELLS: ReadonlySet<string> = new Set([
    'new_post', 'transaction_completed', 'decision_vote_cast', 'group_updated', 'profile_updated', 'system_announcement',
]);
/**
 * One read after a burst of doorbells (§5.2: debounced 3 s), never one per bell. This is the wait after a bell about the
 * member themself; a bell that reached a crowd of phones at once waits a random 3 to 15 s instead (createDoorbellDebounce).
 */
export const HOME_DOORBELL_SETTLE_MS = HOME_BELL_SETTLE_MS;
/** The backstop, as the header's (NeedsYouIcons SAFETY_POLL_MS), while Home is in front. Never a per-card timer. */
export const HOME_SAFETY_POLL_MS = 120_000;
/** How long the header draws from Home's answer instead of its own reads (§5.2 "fresher than 120 s"). */
export const HOME_FRESH_FOR_HEADER_MS = 120_000;

export function isHomeDoorbell(data: unknown): boolean {
    return isObj(data) && typeof data.type === 'string' && HOME_DOORBELLS.has(data.type);
}

/**
 * The doorbells Home cares about for this member: the shared ones, and a change to one of their own group invitations
 * (utils/needs-you.ts isOwnInviteChange), which Needs you lists: made, taken up, declined or withdrawn.
 */
export function isHomeDoorbellFor(data: unknown, me: string | null | undefined): boolean {
    return isHomeDoorbell(data) || isOwnInviteChange(data, me);
}

/**
 * A debouncer for the doorbell: each bell pushes the read back to `settleMs` after the last one, so a burst costs one
 * read. Pure over its timer functions, for the tests.
 *
 * With `crowd`, a bell it names (one that reached every phone near a listing at once: @beanpool/core isCrowdDoorbell) is
 * read after `crowd.delayMs()` instead (a random 3 to 15 s, each device its own), set by the first of a burst and never
 * pushed back, so it is read at the latest that long after it rang and a run of bells cannot hold the read off. Bells
 * about the member themself still wait `settleMs` after the last, as before. Whichever is read first covers the other
 * (@beanpool/core createHomeBellSettle, which the web app's Home uses too).
 */
export function createDoorbellDebounce(
    run: () => void,
    settleMs: number = HOME_DOORBELL_SETTLE_MS,
    timers?: HomeBellTimers,
    /** Which bells count: {@link isHomeDoorbell}, or Home's {@link isHomeDoorbellFor} its member. */
    wanted: (data: unknown) => boolean = isHomeDoorbell,
    /** Which counted bells reached a crowd, and how long this device waits for one. */
    crowd?: { is: (data: unknown) => boolean; delayMs: () => number },
): { ring: (data: unknown) => void; cancel: () => void } {
    const settle = createHomeBellSettle({ run, settleMs, crowdDelayMs: crowd?.delayMs, timers });
    return {
        ring(data) {
            if (wanted(data)) settle.ring(!!crowd?.is(data));
        },
        cancel() {
            settle.cancel();
        },
    };
}

/** Home's crowd rule for this member (index.tsx): who counts as a crowd's bell, and this device's own random wait. */
export function homeCrowdFor(me: () => string | null | undefined): { is: (data: unknown) => boolean; delayMs: () => number } {
    return { is: data => isCrowdDoorbell(data, me()), delayMs: () => crowdBellDelayMs() };
}

/**
 * What Home's answer says is live for the notifications card (slice N3, core `notifyLive`): the open deals (Your deals'
 * `open`, asked with "Your way back in" whether or not the card is on Home) and the events with the member's own answer
 * (Coming up's rows, where that card is asked). The member's listings and waiting lines are read from the phone itself
 * (utils/db.ts getMyPosts, getMyLinesWaiting). Nothing new is asked of the node.
 */
export function homeNotifyLive(answer: { cards?: Pick<HomeCards, 'deals' | 'events'> } | null | undefined): { deals: number | null; events: HomeEventItem[] | null } {
    return { deals: answer?.cards?.deals?.open ?? null, events: answer?.cards?.events?.items ?? null };
}
