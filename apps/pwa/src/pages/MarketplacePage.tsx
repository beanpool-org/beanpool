/**
 * MarketplacePage — Browse & Post Needs & Offers
 *
 * Fetches real posts from the BeanPool Node API.
 * Users can create new posts and filter by type/category.
 * Tapping a post opens a full detail view.
 */

import { Fragment, useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import { MARKETPLACE_CATEGORIES, MARKETPLACE_CATEGORIES_BY_ID, openListingLabel, typeWords, type PostType } from '../lib/marketplace';
import { AuthorCard } from '../components/AuthorCard';
import { useCoversScreen } from '../lib/screen-cover';
import { nodeRefusal } from '../lib/node-refusal';
import { giftSheetFor } from '../lib/gift-moment';
import { MarketplaceCard } from '../components/MarketplaceCard';
import { BOX_LABEL, GRID, PAGE_BOX, PAGE_BUTTON, PAGE_INK, PAGE_TYPE, chip } from '../components/market-card-shell';
import { MembersOnlyListings, isMembersOnlyRefusal } from '../components/MembersOnlyListings';
import { PollCard } from '../components/PollCard';
import { PollGridTile } from '../components/PollGridTile';
import { EventCard, EventDetail } from '../components/EventCard';
import { BlockAuthorButton } from '../components/BlockAuthorButton';
import { PostTagChips } from '../components/PostTagChips';
import { SharePostButtons } from '../components/SharePost';
import { ShowOnGlobalHostRow } from '../components/ShowOnGlobalRow';
import { YourEvents } from '../components/YourEvents';
import { CLIENT_POST_TYPES, EVENT_WINDOWS, eventsFeedFilter, formatDistance, hostLetsInDefault, isEventOpen, type EventWindow, movedCopyContext } from '../lib/events';
import { CategoryPickerModal } from '../components/CategoryPickerModal';
import { MyDealsModal, type DealsTab } from '../components/MyDealsModal';
import { BILL_DOOR } from '../lib/bill-door';
import { actualWorkedLabel, estimatedLabel, estimateLength, priceUnitSuffix, requestQuantityWords } from '../lib/price-unit-words';
import { StandingPanel, StandingTakeUp, type StandingChoice, type StandingLowerStep } from '../components/StandingDeal';
import { LocalCommunityAction, LocalCommunityLine } from '../components/LocalCommunityMark';
import { MarketCircleLine } from '../components/MarketCircleLine';
import {
    LOCAL_COMMUNITY_EMOJI, LOCAL_COMMUNITY_LINES, placeShownRoughly, PLACE_WORDS, formatDate, formatNumber, t, tn, word, type WordKey,
    amountRefusalWords, ANY_DECIMALS, isAmbiguousAmount, parseAmount, dealQuantityUnit,
    dealsNeedingMe, dealMoves, listingDeals, listingDealLines, listingChips, listingChipWords, releaseLine, standingRoomOf, type DealMoves,
    FILL_BELOW, FILL_MAX, READ_TIMEOUT_MS, elsewhereFill, wantsFill, marketOrder, daySections,
    editedTagsOver, FREE_TAGS_MAX, freeTagsOf, normalizeCategory, postTagsOf, searchTagsFor, storedFreeTags, storedPostTags,
    tagIndex, freshBanner, recordFreshBannerDismissal, PINS_MAX, pinLive, upperCase,
    MARKET_SEEN_KEY, NEW_SINCE_LINE, newestListed, newSinceIndex, parseSeenListed, NEED_ANSWER_WORDS, needAnswerLine, freePriceWords, freePriceLabel,
    standingFieldsFor, standingUnitForListing, weightTakeUpLine,
} from '@beanpool/core';
import type { ComposerDraft } from '../tools/builder';
import { TagPicker } from '../components/TagPicker';
import { Sentence } from '../components/Sentence';
import { marked, readsOwn, useCommunityInfo, useFeatureMode, useReadsOwn } from '../lib/features';
import { getLearnPost, showsLearn, useLearn } from '../lib/learn';
import { LearnSearchLine } from '../components/LearnSearchLine';
import { ProfileGateModal } from '../components/ProfileGateModal';
import { PricingGuideModal } from '../components/PricingGuideModal';
import { ActivityWaterfall } from '../components/ActivityWaterfall';
import { CategoryTile } from '../components/CategoryTile';
import { ExampleListings } from '../components/ExampleListings';
import { exampleListingsOn, showExampleListings } from '../lib/example-listings';
import { pollsInformal } from '../lib/informal-polls';
import { communityInfoOnce } from '../lib/visitor-lobby-gate';
import { useMembersOnDemand } from '../lib/members-on-demand';
import { nearRead, nearParams, listingDistanceKm, readNearestInCircle, NODE_PAGE_DEFAULT } from '../lib/listings-near';
import { ImageLightbox } from '../components/ImageLightbox';
import { PostPinDetail } from '../components/PostPinDetail';
import { lazy, Suspense } from 'react';
const RadiusPickerPage = lazy(() => import('../components/RadiusPickerPage').then(m => ({ default: m.RadiusPickerPage })));
import { haversineDistance, loadRadiusSettings, saveRadiusSettings, clearRadiusSettings, type RadiusSettings } from '../lib/geo';
import { loadEnabledPeers, togglePeer } from '../lib/peer-prefs';
import { withJitter } from '../lib/jitter';
import { onSyncActivity } from '../lib/sync';
import {
    onLivePostChange, registerLivePostTie, heldPostTie, applyLivePostChange, liveChangeMark, replayLiveChanges, postFitsList,
    type ListFilter,
} from '../lib/live-posts';
import { dealAmountFor, eventCopyOf, aboutOfPost, chatAboutDrafts, feeOf, formatHundredths, isHundredths, parseHundredths } from '@beanpool/core';
// A price for each one: the price box's lines (slice P2; its own lines so a parallel slice's edits to the import above do not meet these).
import { calendarNoEventsComingUpText, calendarStartOneText, forumOn, perItemCard } from '@beanpool/core';
import { ReadFailed } from '../components/ReadFailed';
// For You: what a member can star here and the one rule a listing is matched by (core interests.ts, #3408).
import { INTERESTS, INTERESTS_WORDS, interestsShown, isStarred } from '@beanpool/core';
import { PhotoFocusDialog } from '../components/PhotoFocusDialog';
import { usePhotoFocusByPhoto } from '../lib/photo-focus';
import { LISTING_AFTER_JOIN_WORDS } from '@beanpool/core';
import { BeansText } from '../components/BeansText';
import {
    carryTotalToEach, itemsHeldIn, perItemAfterUnitsChanged, perItemEditFields, perItemEditStart, perItemFeeLine, perItemHeldNote, perItemLines,
    perItemLotForOtherLine, perItemRefusalText, priceUnitTakesQuantity, priceUnitsOffered, type ItemLot, type PerItemField, type PriceUnit,
} from '@beanpool/core';
import { PerItemFields } from '../components/PerItemFields';
import { CashAlsoNeededField, EDIT_LOCK_LINES, ListingReachField, RepeatableField } from '../components/ListingFormFields';
import { ListingLocationField } from '../components/ListingLocationField';
// The buyer's "How many would you like?" and both sides' deal lines (slice P3).
import {
    ITEM_BOX_START, itemDealRow, itemDealTakenLine, itemSellerStock, itemTakeUpBox, itemTakeUpRefusalIn, type ItemBoxState,
} from '@beanpool/core';
import { PerItemTakeUp } from '../components/PerItemTakeUp';
// "Buy for {enterprise}": a keeper takes up a member's Offer priced for each one for the enterprise (stall slice 2).
import { PAY_NOW_WORDS, payNowShown, takeUpButtons, type TakeUpAnswer, type TakeUpButton } from '@beanpool/core';
import { EnterpriseTakeUp } from '../components/EnterpriseTakeUp';
import { PayNow } from '../components/PayNow';
import {
    getMarketplacePosts, removeMarketplacePost, updateMarketplacePost, pauseMarketplacePost, resumeMarketplacePost,
    myNodeRoleOnce,
    getMemberProfile, createConversationApi, sendTransfer,
    submitRating, getMemberRatings, reportAbuse, getRatingsGiven,
    getNodeInfo, getRemotePosts, sendRemoteTransfer,
    acceptMarketplacePost, completeMarketplaceTransaction, getBalance,
    cancelMarketplaceTransaction, getMyMarketplaceTransactions, getNodeConfig,
    requestMarketplacePost, approveMarketplaceRequest, rejectMarketplaceRequest, cancelMarketplaceRequest, openDealIn,
    treasuryApprove, treasuryReject, treasuryComplete,
    signStandingStart, stopStandingDeal, lowerStandingPeriod, answerStandingAsk, withdrawStandingAsk,
    getMembers, getTreasury, getEnterpriseStatuses, treasuryTakeUp, payNowMarketplacePost, type EnterpriseStatus,
    getCommissionCapacity, commissionListing, getCommunityMe,
    getGroups, deleteGroupPost, getReachablePeers, type Group, type PostReach, type ReachablePeer,
    type MarketplacePost, type MemberProfile, type NodeInfo, type MarketplaceTransaction, type NodeConfig,
    type CommissionCapacity,
} from '../lib/api';
import { iRated, reviewTargetOf } from '../lib/trade-review';
import { type BeanPoolIdentity } from '../lib/identity';
import { standingFromRefusal } from '../lib/standing-refusal';

import { marketSearchFromLink, marketSearchQuery, marketSearchToSave, matchesExpandedSearch, searchRows } from '../lib/search';
import { SAVE_SEARCH_BUTTON, saveSearchLabel, type HomeSearchSettings } from '@beanpool/core';
import { getProfileStatus, type ProfileStatus } from '../lib/profile-status';
import { getBlockedUsers, onBlocklistUpdated } from '../lib/blocklist';
import { VisitorCard, VisitorPostDetail } from '../components/VisitorListing';
import { ListingCopyFooter } from '../components/ListingCopyFooter';
import { ForumLinkedTopics, LINK_WORDS } from '../components/forum/ForumLinks';
import { readBrowserInterests, shareInterests } from '../lib/home-interests';
import { accountEpochHolds } from '../lib/account-epoch';
import { REPORT_REASONS, REPORT_WORDS } from '../lib/reportReasons';
import { ShopToggle, type ShopToggleState } from '../components/shop/ShopToggle';
import { PhotosLeftOut, pickedPostPhotos, usePhotosLeftOut } from '../components/PostPhotoPicker';
import { readListingShopId, readMyShop, shopIdForEdit, shopToggleState } from '../lib/shop';

/**
 * core's dealAmountFor for a figure drawn while the member types: null where core refuses one (a price that isn't whole
 * hundredths, from a peer's listing made before them; a quantity whose total passes what a deal can hold), so a render
 * never throws. The Accept press computes it again inside its own try and says why.
 */
function dealAmountOrNull(perUnit: unknown, quantity: number): number | null {
    try {
        return dealAmountFor(perUnit as number, quantity);
    } catch {
        return null;
    }
}

/**
 * The Market as a visitor to the global lobby sees it (design G9a §7, G9b): no identity at all, the node's guest view
 * of each listing, and nothing to write with. The list has the Join card on top and the lobby's one line under the
 * first card; a listing opens the visitor's detail sheet, whose one action is Join.
 */
export interface MarketVisitor {
    /** The Join card at the top of the list (GuestLobby's: Join, "Already have BeanPool?", or why this browser can't). */
    joinCard: React.ReactNode;
    /** Screen 1 of the browser join, from the detail sheet's button. */
    onJoin: () => void;
    /** Whether the node trades in Beans: without, the terms are free, a swap, or ask. */
    beans: boolean;
}

interface Props {
    identity: BeanPoolIdentity | null;
    marketClickCount?: number;
    openPostId?: string | null;
    onPostOpened?: () => void;
    /**
     * A member's own tap named `openPostId` (a chat's View Post, a Home card, a map pin): if it can't be opened, say so in
     * one sentence. Off (the default) for a link the app arrived on — a shared `/?post=`, the lobby's kept listing — where
     * a listing that has gone lands quietly on the Market (GuestLobby.test "a listing that has gone"). 'came-for': the listing
     * a member came for from a copy on the global community (slice G4), which says so in its own words when it has gone.
     */
    sayWhenPostUnopened?: boolean | 'came-for';
    /**
     * A door on another tab named `openPostId` (a map card, a Home card, a chat's View Post...): Back from that listing says
     * where it goes and takes the member back there, as the phone's Back from post/<id> does (lib/door-return.ts). Null, or a
     * listing opened here, and Back stays in the Market. The way back is that listing's alone: once the Market has moved on from
     * it, onLetGo, and App lets it go, so no later door (an event's Edit or Copy) carries it to another listing.
     */
    backTo?: { label: string; onBack: () => void; onLetGo?: () => void } | null;
    /** A finished trade to rate (a chat's "Rate your partner"): its rating form opens here; taken once, then `onReviewOpened`. */
    openReviewTxId?: string | null;
    /** The deal `openPostId` was opened for (Home, the header's needs-you icons): the listing opens at that deal (deals S4). */
    openTxId?: string | null;
    onReviewOpened?: () => void;
    /** Words to put in the search (a saved search's See more on Home); taken once, then `onSearchOpened`. */
    openSearch?: string | null;
    onSearchOpened?: () => void;
    /**
     * "Save this search to Home" (Marty, 7 Oct): the search as a saved search's settings; App opens Home, which opens the
     * saved search's own dialog with them filled in. Absent (the lobby), the button isn't drawn.
     */
    onSaveSearch?: (settings: HomeSearchSettings) => void;
    onNavigate?: (tab: string, conversationId?: string) => void;
    onComposer?: (draft: ComposerDraft) => void;
    onOpenProfile?: (pubkey: string) => void;
    transactions?: MarketplaceTransaction[];
    onRefreshTransactions?: () => void;
    /** A door to a type filter (e.g. 'event' from Home's "All events ›"): taken once, then onFilterOpened. */
    openFilter?: PostType | 'all' | 'for-you' | null;
    onFilterOpened?: () => void;
    /**
     * Whether the viewer is a member of this node. False for a guest (a local key the node has no member
     * for), so the viewer's balance is never requested. Null while App is still checking, so the request
     * waits for the answer. Omitted means a member.
     */
    isMember?: boolean | null;
    /** A visitor to the global lobby, with no identity (G9b). */
    visitor?: MarketVisitor;
}

// Turn a server trade-gate rejection into a friendly message. The covenant / contribution /
// holiday gates carry a stable "PREFIX: <human text>"; strip the prefix for a clean alert.
function explainTradeError(err: unknown): string {
    const raw = err instanceof Error ? err.message : String(err);
    // Offer covenant, banded (Trust Model v3): server sends "FLOOR_LOCKED:live:need:unlockedAt:wouldReach: <sentence>".
    // The sentence is already user-ready with the exact numbers — surface it verbatim.
    if (raw.startsWith('FLOOR_LOCKED')) {
        return `🎣 ${raw.replace(/^FLOOR_LOCKED(:\d+){4}:\s*/, '')}`;
    }
    if (raw.startsWith('COVENANT_REQUIRED')) {
        return t('🎣 Post an Offer first — to spend on community credit (take your balance negative) you need at least one active Offer posted, so others can trade with you in return.');
    }
    if (raw.startsWith('HOLIDAY_MODE')) {
        return t('🌴 Holiday mode is on — turn it off in Settings before trading.');
    }
    return raw.replace(/^[A-Z_]+:\s*/, '');
}

/** How long ago a listing was posted (the phone's post/[id].tsx getTimeAgo, the same words). */
function getTimeAgo(date: Date): string {
    const secs = Math.floor((Date.now() - date.getTime()) / 1000);
    if (secs < 60) return t('just now');
    const mins = Math.floor(secs / 60);
    if (mins < 60) return t('{n}m ago', { n: mins });
    const hours = Math.floor(mins / 60);
    if (hours < 24) return t('{n}h ago', { n: hours });
    const days = Math.floor(hours / 24);
    return t('{n}d ago', { n: days });
}

/** A photo on the listing's page: a button that shows it whole in the lightbox, the frame's corners and size the caller's. */
const PHOTO_BUTTON = 'overflow-hidden border-0 p-0 bg-nature-100 dark:bg-nature-900 cursor-zoom-in focus-visible:outline-none '
    + 'focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-nature-600 dark:focus-visible:ring-nature-300';

/** Why the profile gate stops an accept: the whole sentence for what is missing (lib/profile-status describeMissing). */
function profileGateSentence(status: ProfileStatus): string {
    if (status.missingName && status.missingAvatar) return t("Your community likes to know who they're dealing with, so you need a name and a photo before you can accept. It only takes a moment.");
    if (status.missingName) return t("Your community likes to know who they're dealing with, so you need a name before you can accept. It only takes a moment.");
    return t("Your community likes to know who they're dealing with, so you need a photo before you can accept. It only takes a moment.");
}

/** The feed's type pills, shown through t() (the phone's utils/market-filters.ts keys where the words are the same). */
const TYPE_PILL_WORDS: Record<PostType | 'all' | 'for-you', WordKey> = {
    all: word('All'),
    'for-you': word('★ For You'),
    offer: word('🟢 Offers'),
    need: word('🟠 Needs'),
    event: word('Events'),
    poll: word('🗳️ Polls'),
};

/**
 * The date chips under Events, by the id lib/events.ts EVENT_WINDOWS gives them (the same English; the phone's
 * utils/events.ts keys): shown through t() here, as that list is shared with the map.
 */
const EVENT_WINDOW_WORDS: Record<EventWindow, WordKey> = {
    today: word('Today'),
    weekend: word('This weekend'),
    week: word('Next 7 days'),
    all: word('All'),
};

/** The headings of List and Compact views (the phone's utils/feed-sections.ts keys). */
const FEED_SECTION_WORDS = {
    forYou: word('★ Starred For You'),
    today: word('Today'),
    yesterday: word('Yesterday'),
    thisweek: word('This Week'),
    older: word('Older Listings'),
} as const;

/**
 * The feed's list read for the current filter pills. One definition for the fetch and for deciding whether a
 * listing pushed over the live feed belongs on the list the fetch produced (lib/live-posts `postFitsList`).
 */
function feedListFilter(typeFilter: PostType | 'all' | 'for-you', categoryFilter: string, beansOnly: boolean, groupFilter: string): ListFilter {
    const filter: ListFilter = {};
    if (typeFilter !== 'all' && typeFilter !== 'for-you') filter.type = typeFilter;
    // Events are opt-in on the node (docs/events-on-the-map.md §2.6); this page renders them.
    else filter.types = CLIENT_POST_TYPES;
    // Under Events only the date chips filter (#895): the category and beans-only chips are off screen.
    if (categoryFilter !== 'all' && typeFilter !== 'poll' && typeFilter !== 'event') filter.category = categoryFilter;
    if (beansOnly && typeFilter !== 'event') filter.beansOnly = true;
    if (groupFilter !== 'all') filter.targetGroupId = groupFilter;
    return filter;
}

/** How long the first read waits to learn whether this node reads by area, before it reads as before. */
const NEAR_WAIT_MS = 1500;

/** The least time between two reads of the fill for the same filters (the phone's minute, market.tsx). */
const FILL_REREAD_MS = 60_000;
export { READ_TIMEOUT_MS };

/**
 * The Save-search button's words: core's word() key, shown here through t(), so the words a member sees are in the same
 * language as the button's screen-reader name (saveSearchLabel), and a voice-control member can say what they see.
 */
const SAVE_SEARCH_LINES = { button: SAVE_SEARCH_BUTTON };
/** The "New since you last looked" line's words (core's key, shown through t()). */
const NEW_SINCE_WORDS = { line: NEW_SINCE_LINE };
/** A deal still open: held in trust, or asked for and not yet answered. */
const OPEN_DEAL_STATUSES = ['pending', 'requested'] as const;
/**
 * The page's column by view (style box V1, DESIGN-card-style-box-fable.md §4): the grid uses the width (2 to 5 columns); the
 * list and the compact view are a phone-width column, 672 px at most, centred beside the sidebar, so a card never stretches
 * across a wide window. The search row, the filters, the headings and the cards all sit in this one column. Tailwind reads
 * these as literal classes. The detail pages keep their own `max-w-3xl` column.
 */
const VIEW_COLUMN: Record<'grid' | 'list' | 'compact', string> = {
    grid: 'max-w-7xl',
    list: 'max-w-2xl',
    compact: 'max-w-2xl',
};

export function MarketplacePage({ identity, marketClickCount = 0, openPostId, onPostOpened, sayWhenPostUnopened = false, backTo = null, openReviewTxId, openTxId, onReviewOpened, openSearch, onSearchOpened, onSaveSearch, onNavigate, onComposer, onOpenProfile, transactions: externalTransactions, onRefreshTransactions, isMember, visitor, openFilter, onFilterOpened }: Props) {
    // Asks the node nothing about people: no authors' ratings, faces, profiles or enterprises, and no member-only read.
    const isVisitor = !!visitor;
    const [posts, setPosts] = useState<MarketplacePost[]>([]);
    const [typeFilter, setTypeFilter] = useState<PostType | 'all' | 'for-you'>('all');
    // The date chips under the Events pill — the map's chips, as on the phone's feed (#895).
    const [feedEventWindow, setFeedEventWindow] = useState<EventWindow>('all');
    // #108: beans-only browse, so a cash requirement can't ambush anyone. A browse preference,
    // so it persists across sessions.
    // Never for a visitor, whose list has no such chip to undo it.
    const [beansOnlyPicked, setBeansOnly] = useState(() => !visitor && localStorage.getItem('bp_beans_only') === 'true');
    // Fresh listings banner dismissal. Stored under 'bp_dismissed_fresh_count' (parity with phone).
    const [dismissedFresh, setDismissedFresh] = useState<string | null>(() => {
        try {
            return localStorage.getItem('bp_dismissed_fresh_count');
        } catch {
            return null;
        }
    });
    // "New since you last looked" (DESIGN-market-order-fable.md §2.9): this browser's one stamp, beside the banner's: the newest
    // listed time that was on screen, under no search or filter, when the Market was last left. Read as the page opens (a visit
    // is a mount), written as it closes, so the line is where the member stopped whatever came in since (parity with the phone).
    const [seenListed] = useState<number | null>(() => {
        try {
            return parseSeenListed(localStorage.getItem(MARKET_SEEN_KEY));
        } catch {
            return null;
        }
    });
    const newestOnScreen = useRef<number | null>(null);
    useEffect(() => {
        const save = () => {
            const newest = newestOnScreen.current;
            if (newest === null) return;
            try { localStorage.setItem(MARKET_SEEN_KEY, String(newest)); } catch { /* storage full or off: no line next time */ }
        };
        // A tab or an installed app that is sent to the background and then killed often never fires `pagehide`: write on hidden too.
        const onVisibility = () => { if (document.visibilityState === 'hidden') save(); };
        window.addEventListener('pagehide', save);
        document.addEventListener('visibilitychange', onVisibility);
        return () => { window.removeEventListener('pagehide', save); document.removeEventListener('visibilitychange', onVisibility); save(); };
    }, []);
    const [foundingOnlyPicked, setFoundingOnly] = useState(false); // show only newcomers needing a founding trade
    const [categoryFilter, setCategoryFilter] = useState<string | 'all'>('all');
    const [selectedTag, setSelectedTag] = useState<string | null>(null);
    // A `#tag` tapped: the Market with exactly that typed tag (DESIGN-tags-free-entry-fable.md §4). One filter by tag at a time.
    const [selectedFree, setSelectedFree] = useState<string | null>(null);
    const [editTags, setEditTags] = useState<string[]>([]);
    // The tags the form opened with, moved on by a reload's: what the save compares with, as on the phone (app/post/[id].tsx).
    const editTagsFrom = useRef<string[]>([]);
    const [editFreeTags, setEditFreeTags] = useState<string[]>([]);
    const editFreeTagsFrom = useRef<string[]>([]);
    const [searchResults, setSearchResults] = useState<MarketplacePost[] | null>(null);
    // The words that answer was for: under new words it stands only as rows the words match, until their read lands.
    const [searchResultsWords, setSearchResultsWords] = useState('');
    const searchTimerRef = useRef<any>(null);
    // Asks the node again for the search on screen: each read of the list does, so what it brought in reaches the search.
    const searchAgainRef = useRef<(() => void) | null>(null);
    const [listReads, setListReads] = useState(0);
    const [groupFilter, setGroupFilter] = useState<string>('all');
    const [userGroups, setUserGroups] = useState<Group[]>([]);
    const [loading, setLoading] = useState(true);

    // The member's stars as this browser keeps them (lib/home-interests.ts): ids core knows only, each once.
    const [favCategories, setFavCategories] = useState<string[]>(() => readBrowserInterests());

    const [isCustomizerExpanded, setIsCustomizerExpanded] = useState<boolean>(() => readBrowserInterests().length === 0);

    const toggleFavCategory = (catId: string) => {
        const updated = favCategories.includes(catId)
            ? favCategories.filter(c => c !== catId)
            : [...favCategories, catId];
        setFavCategories(updated);
        // A member's favourites are their interests: none kept once the account has left this browser (Sign Out in
        // another tab, lib/account-epoch.ts), as shareInterests keeps none.
        if (!identity?.publicKey || visitor || accountEpochHolds()) {
            try {
                localStorage.setItem('bp_fav_categories', JSON.stringify(updated));
            } catch (e) {
                console.error(e);
            }
        }
        // One truth with Home's interests (DESIGN-home-dashboard-fable.md §4.3): kept on the member's account too.
        if (identity?.publicKey && !visitor) void shareInterests(identity.publicKey, updated);
    };
    const [deleting, setDeleting] = useState<string | null>(null);
    const [toggling, setToggling] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // The list's own read failed (B5): said with Try again above the list it had, never the browser's words (lib/no-answer.ts).
    const [loadError, setLoadError] = useState<string | null>(null);
    // A refusal from a control below the photo (Message, the convenor's Delete) shows beside that control, not on the
    // action's line above the photo, which a phone-width page has scrolled away by then (DW3 review, #2924).
    const [bodyError, setBodyError] = useState<{ at: 'message' | 'convenor'; words: string } | null>(null);
    // The node refused its listings: this reader is no member of this local community (MembersOnlyListings).
    const [membersOnly, setMembersOnly] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    // Federation — multi-toggle (home always on, peers toggled independently)
    // Never for a visitor: the lobby reads this node's guest list and no other community's (G9a §7), whatever peers a
    // member once turned on in this browser. Their choice stays stored; it is only not read here.
    const [peerNodes, setPeerNodes] = useState<{ callsign: string; publicUrl: string }[]>([]);
    const [enabledPeers, setEnabledPeers] = useState<Set<string>>(() => visitor ? new Set() : loadEnabledPeers());

    // #143 step 5 — the links THIS member keeps, keyed by the peer's URL so a pulled listing's `originNode`
    // matches directly. Empty for almost everyone: a member who keeps no link, and every node without
    // federation. That emptiness is what keeps the commission panel off the vast majority of screens.
    const [myLinks, setMyLinks] = useState<Map<string, CommissionCapacity>>(new Map());
    const [commissioning, setCommissioning] = useState(false);
    const [commissionResult, setCommissionResult] = useState<string | null>(null);

    const refreshCommissionCapacity = useCallback(() => {
        if (!identity) { setMyLinks(new Map()); return; }
        getCommissionCapacity()
            .then(r => setMyLinks(new Map((r.links ?? []).filter(l => l.originNode).map(l => [l.originNode as string, l]))))
            // A 401/404 here is the ordinary case — an unsigned client, or a node without the route. Swallowed
            // rather than surfaced: nobody should see an error for not being a keeper.
            .catch(() => setMyLinks(new Map()));
    }, [identity?.publicKey]);

    useEffect(() => { refreshCommissionCapacity(); }, [refreshCommissionCapacity]);

    // Radius filter
    const [radiusSettings, setRadiusSettings] = useState<RadiusSettings | null>(() => loadRadiusSettings());
    const [showRadiusPicker, setShowRadiusPicker] = useState(false);
    const [nodeConfig, setNodeConfig] = useState<NodeConfig | null>(null);

    // Fetch config once on mount
    useEffect(() => {
        getNodeConfig().then(setNodeConfig).catch(console.error);
    }, []);

    const communityInfo = useCommunityInfo();
    // "Talked about in the forum" (forum slice F9): the topics that link the listing open, for a member where the forum is on.
    const forumHere = forumOn(communityInfo?.features) && !visitor && !!onNavigate;
    const featuresPins = (communityInfo?.features as { pins?: boolean } | undefined)?.pins === true;
    // Bills (DESIGN-getting-paid-fable §4): only where the node says they are on; a node that says nothing has none.
    const billsOn = (communityInfo?.features as { bills?: boolean } | undefined)?.bills === true;
    const [myNodeRole, setMyNodeRole] = useState<string | null>(null);
    useEffect(() => {
        let alive = true;
        if (!identity?.publicKey) {
            setMyNodeRole(null);
            return;
        }
        // No answer from the node (undefined) is no role here, as it always was for this page.
        myNodeRoleOnce().then(r => { if (alive) setMyNodeRole(r ?? null); }).catch(() => {});
        return () => { alive = false; };
    }, [identity?.publicKey]);
    const isOwnerOrAdmin = Boolean(identity?.publicKey) && (myNodeRole === 'owner' || myNodeRole === 'admin');

    // Clock state for real-time pin expiration without reload (scratch/fable-design/DESIGN-pinning-fable.md §2.5)
    const [clockNow, setClockNow] = useState(() => Date.now());
    useEffect(() => {
        const futureExpirations = posts
            .map(p => (p.pinnedUntil ? Date.parse(p.pinnedUntil) : 0))
            .filter(t => t > Date.now());
        if (futureExpirations.length === 0) return;
        const earliest = Math.min(...futureExpirations);
        const delay = Math.max(100, Math.min(earliest - Date.now() + 50, 60_000));
        const timer = setTimeout(() => {
            setClockNow(Date.now());
        }, delay);
        return () => clearTimeout(timer);
    }, [posts, clockNow]);

    // Whether this node asks for example cards on a nearly empty Market, and whether its polls are labelled informal (the
    // global community), from the page's one shared read of /api/community/info (the lobby has already made it).
    // Unknown, or a read that fails, draws no examples and no label.
    const [examplesOn, setExamplesOn] = useState(false);
    const [informalPolls, setInformalPolls] = useState(false);
    // The node says `openMembership` (anyone can join in a minute): other people's places come to about 1 km.
    const [openMembership, setOpenMembership] = useState(false);
    // Where the list is read from on a node that keeps each member to the listings near their area (lib/listings-near,
    // DESIGN-global-sync-by-area §5): the node's radius, and this member's stored area. The first read waits until both
    // are known, or NEAR_WAIT_MS has passed, so it is made once, from the right place; a node without the switch, a
    // visitor, and a read that fails all read as before.
    const [nearbyListings, setNearbyListings] = useState<{ radiusKm: number } | null>(null);
    const [memberArea, setMemberArea] = useState<{ lat: number; lng: number } | null>(null);
    const [nearKnown, setNearKnown] = useState(false);
    // "Show everywhere" under the area line: this visit reads the node's newest, as a node without the switch does.
    const [everywhere, setEverywhere] = useState(false);
    // The member's area could not be read (the node busy or down): the line says so, with Try again, rather than
    // pointing at the picker as if they had no area.
    const [areaFailed, setAreaFailed] = useState(false);
    const [areaStanding, setAreaStanding] = useState<string | null>(null);
    const [areaTry, setAreaTry] = useState(0);
    useEffect(() => {
        let cancelled = false;
        const known = () => { if (!cancelled) setNearKnown(true); };
        const timer = setTimeout(known, NEAR_WAIT_MS);
        communityInfoOnce()
            .then(async info => {
                if (cancelled) return;
                setExamplesOn(exampleListingsOn(info));
                setInformalPolls(pollsInformal(info));
                setOpenMembership((info?.features as { openMembership?: boolean } | undefined)?.openMembership === true);
                const nearby = info?.features?.nearbyListings ?? null;
                setNearbyListings(nearby);
                if (nearby && identity?.publicKey && !isVisitor) {
                    let failed = false;
                    let standingMsg: string | null = null;
                    const me = await getCommunityMe().catch((e) => {
                        const standing = standingFromRefusal(e);
                        if (standing) {
                            standingMsg = standing.sentence;
                        } else {
                            failed = true;
                        }
                        return null;
                    });
                    if (!cancelled) {
                        setAreaFailed(failed);
                        setAreaStanding(standingMsg);
                        setMemberArea(me?.area ? { lat: me.area.lat, lng: me.area.lng } : null);
                    }
                }
            })
            .catch(() => {})
            .finally(() => { clearTimeout(timer); known(); });
        return () => { cancelled = true; clearTimeout(timer); };
    }, [identity?.publicKey, isVisitor, areaTry]);
    // Under Events the list is not cut, as on a local node: no point on the read and none on a pushed listing. The
    // Distance chip is off screen there, so nothing on that screen could undo the cut.
    const near = useMemo(
        () => nearKnown && typeFilter !== 'event'
            ? nearRead({ nearbyListings, setting: radiusSettings, area: memberArea, visitor: isVisitor, everywhere, order: 'recent' })
            : null,
        [nearKnown, typeFilter, nearbyListings, radiusSettings, memberArea, isVisitor, everywhere],
    );
    // A search keeps the node's ranking for the words, and the node ranks a search near a point by distance: the same circle,
    // asked nearest first (core market-order: searchResults keep the node's order).
    const nearForSearch = useMemo(() => near ? { ...near, sort: 'distance' as const } : null, [near]);
    // How far a listing is: the node's word when it measured from the member's area, else from the picked centre in the
    // browser (exact: the node was sent it rounded, lib/listings-near).
    const measureFrom = near ? near.circle : radiusSettings;
    const distanceOf = (p: MarketplacePost): number | null => listingDistanceKm(
        p, measureFrom ? (lat, lng) => haversineDistance(measureFrom.lat, measureFrom.lng, lat, lng) : null, near,
    );
    // A listing pushed over the live feed joins the list only inside the circle the list was read for.
    const fitsNear = useCallback((p: MarketplacePost): boolean => !near
        || (p.lat != null && p.lng != null && haversineDistance(near.circle.lat, near.circle.lng, p.lat, p.lng) <= near.circle.radiusKm), [near]);

    // Layout configuration — default to 'grid' (Card View)
    const [viewMode, setViewMode] = useState<'grid' | 'list' | 'compact'>(() => {
        try {
            const saved = localStorage.getItem('marketplace_view_mode');
            if (saved === 'grid' || saved === 'list' || saved === 'compact') return saved;
        } catch {}
        return 'grid';
    });
    // The view whose column the page draws in. A visitor's feed is always the grid (1, 2 or 3 columns), whatever view this browser
    // stored, so a stored `list` must not squeeze it into the phone-width column (review note on #2866). `narrowColumn`: the
    // column is 672 px at most, so what lays out by the WINDOW (the example cards' four columns) is told to follow the column.
    const columnMode: 'grid' | 'list' | 'compact' = isVisitor ? 'grid' : viewMode;
    const narrowColumn = columnMode !== 'grid';
    const [showFilters, setShowFilters] = useState(false);
    const [showCategoryPicker, setShowCategoryPicker] = useState(false);
    const [showPricingGuide, setShowPricingGuide] = useState(false);
    const [showDealsModal, setShowDealsModal] = useState(false);
    // Deals off here and the node shows previews: Your deals opens Example Valley's two deals (DESIGN-global-showcase-fable.md §1 row 5).
    const dealsMode = useFeatureMode('escrow');
    // Whether Learn shows here (local knowledge, slice K2): read once for the visit, so the first key typed is already counting.
    const learnMode = useLearn().mode;
    // Beans and deals that live in a local community (preview or read-only): the price slot and the deal action carry the
    // 🏘️ marker instead of a price and a Request that would move Beans (design §1 rows 2 and 4). Live and hidden: as before.
    const priceMarked = marked(useFeatureMode('beans'));
    // There the Beans-only chip and the Pricing Guide are hidden (design §1, "Hidden on global"), and a Beans-only picked
    // before does not quietly filter the feed.
    const beansOnly = beansOnlyPicked && !priceMarked;
    // "New members" picks authors with no trade yet: where Beans are marked (global) that is everyone, so no chip and no filter.
    const foundingOnly = foundingOnlyPicked && !priceMarked;

    // A filter the member set (the tab's own kind among them, but not Events or For You, which have their own next step):
    // the empty list's "Clear filters" puts every one back, as the phone's "Clear All Filters" does (market.tsx clearAllFilters).
    const marketFiltersOn = !!searchQuery.trim() || !!selectedTag || !!selectedFree || !!radiusSettings || categoryFilter !== 'all'
        || (typeFilter !== 'all' && typeFilter !== 'event' && typeFilter !== 'for-you') || beansOnly || foundingOnly || groupFilter !== 'all'
        || (typeFilter === 'event' && feedEventWindow !== 'all');
    const clearMarketFilters = () => {
        setSearchQuery('');
        setSelectedTag(null);
        setSelectedFree(null);
        setTypeFilter('all');
        setCategoryFilter('all');
        setGroupFilter('all');
        setFeedEventWindow('all');
        setBeansOnly(false);
        localStorage.setItem('bp_beans_only', 'false');
        setFoundingOnly(false);
        setRadiusSettings(null);
        clearRadiusSettings();
    };
    // For You with nothing to show: the stars panel, open, at the top of the list.
    const openStars = () => {
        setIsCustomizerExpanded(true);
        requestAnimationFrame(() => document.querySelector('[data-testid="for-you-panel-heading"]')?.scrollIntoView?.({ block: 'center' }));
    };
    const dealMarked = marked(dealsMode);
    // Deals off here and not previewed (core's featureModeFor says `hidden`: an owner turned them off): an open listing
    // offers no take-up at all, as the phone's (post/[id].tsx escrowOn), so no Accept leads to a gate that waits for a photo
    // the profile wizard rightly doesn't ask for there. Only once the node's info has said so: before it arrives, or where it
    // can't be read, deals count as on, as the phone counts an unknown switch.
    const dealsOff = dealsMode === 'hidden' && communityInfo != null;
    const markWays = {
        onNearYou: onNavigate ? () => { setSelectedPost(null); onNavigate('home'); } : undefined,
        onGuide: onNavigate ? (slug: string) => { setSelectedPost(null); onNavigate('guide', slug); } : undefined,
    };
    const [dealsInitialTab, setDealsInitialTab] = useState<DealsTab>('pending');
    // The bill a door named, opened on Your deals → Bills once (components/Bills.tsx says so if it is no longer waiting).
    const [openBillId, setOpenBillId] = useState<string | null>(null);
    const clearOpenBill = useCallback(() => setOpenBillId(null), []);
    // Your deals closed: a door's Bills tab is not where it opens next time (the Market's own button opens it as before).
    const closeDeals = () => { setShowDealsModal(false); setDealsInitialTab((tab) => (tab === 'bills' ? 'pending' : tab)); };

    // Detail view
    const [selectedPost, setSelectedPost] = useState<MarketplacePost | null>(null);
    const selectedPostRef = useRef<MarketplacePost | null>(null);
    selectedPostRef.current = selectedPost;
    // The listing a door on another tab opened (`backTo`): only its Back leaves the Market. Another listing opened from it, or
    // the list, lets it go, and Back is the Market's own again.
    const [doorPostId, setDoorPostId] = useState<string | null>(null);
    useEffect(() => { if (doorPostId && selectedPost?.id !== doorPostId) setDoorPostId(null); }, [selectedPost?.id, doorPostId]);
    const backOut = backTo && doorPostId && selectedPost?.id === doorPostId ? backTo : null;
    const backLabel = backOut ? backOut.label : t('Back to Market');
    // The Market has moved on from the door's listing (the list, a tag, another listing, a door's listing that never opened, or
    // the Market come back to by its tab) once no door is opening one and it is not the one open: App's way back goes with it.
    const backLeft = !!backTo && !openPostId && !backOut;
    const letGoRef = useRef(backTo?.onLetGo);
    letGoRef.current = backTo?.onLetGo;
    useEffect(() => { if (backLeft) letGoRef.current?.(); }, [backLeft]);
    const [inactiveEnterprises, setInactiveEnterprises] = useState<Map<string, { paused: boolean; status: string; name: string }>>(new Map());
    // Every enterprise by name and state (the feed's statuses read), for "Buy for {enterprise}" on a listing (stall slice 2).
    const [enterpriseNames, setEnterpriseNames] = useState<EnterpriseStatus[]>([]);
    const [selectedPostEnterprise, setSelectedPostEnterprise] = useState<{ paused: boolean; status: string; name: string } | null>(null);
    const [lightboxState, setLightboxState] = useState<{
        isOpen: boolean;
        photos: string[];
        initialIndex: number;
        title?: string;
        triggerElement?: HTMLElement | null;
    } | null>(null);

    // Keyboard accessibility: Escape closes post detail view (defers to lightbox and child modals if open)
    useEffect(() => {
        if (!selectedPost) return;
        const handleKeyDown = (e: globalThis.KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (lightboxState?.isOpen || showCategoryPicker || showPricingGuide || showDealsModal) return;
                // A sheet over the listing or the event (Block, Report) has Escape first, and has closed by now if it was asked first.
                if (e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
                e.preventDefault();
                e.stopPropagation();
                setSelectedPost(null);
                setSelectedTxId(null);
                backOut?.onBack();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [selectedPost, lightboxState?.isOpen, showCategoryPicker, showPricingGuide, showDealsModal, backOut]);

    // Clear the last commission's message when a DIFFERENT listing is opened (review finding — a real bug).
    // `commissionResult` is page-level state, so commissioning listing A and then opening listing B showed A's
    // "Commissioned. 60 🫘 to eastgippy" under B's panel before anything had been done to B. On a screen whose
    // whole job is telling a keeper what happened to the community's beans, that is the worst possible place
    // for a stale success message.
    //
    // NOT folded into the capacity refresh, as suggested: that would refetch the allowance on every card a
    // member opens, and the allowance only moves when a commission or a settlement lands — both of which
    // already refresh it explicitly.
    useEffect(() => { setCommissionResult(null); setBodyError(null); }, [selectedPost?.id]);

    const [selectedTxId, setSelectedTxId] = useState<string | null>(null);

    // A tag chip on a listing or an event: the Market filtered by it, the page left as Back leaves it (§4.4).
    const openTag = (id: string) => {
        setSelectedTag(id);
        setSelectedFree(null);
        setSelectedPost(null);
        setSelectedTxId(null);
    };
    const openFree = (tag: string) => {
        setSelectedFree(tag);
        setSelectedTag(null);
        setSelectedPost(null);
        setSelectedTxId(null);
    };

    // Reset detail view when bottom tab is double-tapped
    useEffect(() => {
        if (marketClickCount > 0) {
            setSelectedPost(null);
            setSelectedTxId(null);
        }
    }, [marketClickCount]);

    // "Your events" is its own read of /api/events/mine, so an RSVP made on this page has to tell it to
    // read again — otherwise leaving an event still shows it in the row until the next full load.
    const [yourEventsKey, setYourEventsKey] = useState(0);

    // A saved search's See more on Home: its words in the search box, as if typed.
    useEffect(() => {
        if (openSearch === undefined || openSearch === null) return;
        const q = marketSearchFromLink(openSearch);
        if (q) setSearchQuery(q);
        onSearchOpened?.();
    }, [openSearch, onSearchOpened]);

    // Debounced server search: the phone's terms for the words, and the tags they resolve to through the label index (q AND
    // tags, §4.7), read from where the list is read. A push lands on the answer as it lands on the list (lib/live-posts).
    useEffect(() => {
        let active = true;
        if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
        const q = searchQuery.trim();
        const terms = q ? marketSearchQuery(q) : '';
        const resolvedTags = q ? searchTagsFor(q) : [];
        const searchTagIds = [...new Set([...(selectedTag ? [selectedTag] : []), ...resolvedTags])].slice(0, 20);
        // Words that leave nothing to ask (quote marks alone) are no read: without `q` it would be every listing.
        if (!terms && searchTagIds.length === 0 && !selectedFree) {
            setSearchResults(null);
            return;
        }
        const filter = feedListFilter(typeFilter, categoryFilter, beansOnly, groupFilter);
        const fits = (p: MarketplacePost) => postFitsList(p, filter) && fitsNear(p) && matchesExpandedSearch(q, p.title, p.description, p.tags, p.freeTags);
        const offView = onLivePostChange(change => setSearchResults(prev => prev && applyLivePostChange(prev, change, fits)));
        let out = false;
        const read = async () => {
            // A read already out stands: answers slower than the list's reads would each be thrown away for the next.
            if (out) return;
            out = true;
            const liveMark = liveChangeMark();
            try {
                const results = await readNearestInCircle(nearForSearch, 50, page => getMarketplacePosts({
                    ...filter,
                    ...nearParams(nearForSearch),
                    ...(terms ? { q: terms } : {}),
                    ...(searchTagIds.length > 0 ? { tags: searchTagIds } : {}),
                    ...(selectedFree ? { free: [selectedFree] } : {}),
                    limit: 50,
                    ...page,
                }));
                if (active) {
                    setSearchResults(replayLiveChanges(liveMark, results, fits));
                    setSearchResultsWords(q);
                }
            } catch {
                if (active) setSearchResults(null);
            } finally {
                out = false;
            }
        };
        // From the first read on: a read of the list landing mid-typing is no reason to ask with half a word.
        searchTimerRef.current = setTimeout(() => {
            searchAgainRef.current = read;
            read();
        }, 300);
        return () => {
            active = false;
            searchAgainRef.current = null;
            offView();
            if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
        };
    }, [searchQuery, selectedTag, selectedFree, typeFilter, categoryFilter, beansOnly, groupFilter, nearForSearch, fitsNear]);
    useEffect(() => { searchAgainRef.current?.(); }, [listReads]);

    // Handle filter opening from doors (e.g. Home's "All events ›")
    useEffect(() => {
        if (!openFilter) return;
        setTypeFilter(openFilter);
        onFilterOpened?.();
    }, [openFilter, onFilterOpened]);

    // Handle deep-link from Map pins or routes
    const deepLinkFetched = useRef<string | null>(null);
    // A link that opened nothing says so, in place of the bare market (Marty 15 Oct: "View Post just takes me to the marketplace").
    const [postLinkNotice, setPostLinkNotice] = useState<string | null>(null);
    useEffect(() => {
        if (openPostId === 'deals_active') {
             setShowDealsModal(true);
             setDealsInitialTab('pending');
             onPostOpened?.();
        } else if (openPostId?.startsWith(BILL_DOOR)) {
            // A bill's bell row, push or notice (DESIGN-getting-paid-fable §4.3): Your deals → Bills, with that bill's sheet.
            setOpenBillId(openPostId.slice(BILL_DOOR.length) || null);
            setDealsInitialTab('bills');
            setShowDealsModal(true);
            onPostOpened?.();
        } else if (openPostId === 'new-poll' || openPostId === 'new-event') {
             onPostOpened?.();
             onNavigate?.(openPostId === 'new-poll' ? 'map-post-poll' : 'map-post-event');
        } else if (openPostId && !loading) {
            // A listing named by id is shown with nothing over it, as every door out of Your deals does (closeDeals): the
            // thank-you's "See my Offer" comes right after a Post opened Your deals (round 2 of #3431, finding 2).
            closeDeals();
            // Once the first read has settled, not once it holds something: where the node reads by area the list
            // can be empty (nothing near), and the link must still open its listing (DESIGN-global-sync-by-area §5).
            const found = posts.find(p => p.id === openPostId);
            if (found) {
                setSelectedPost(found);
                setDoorPostId(found.id);
                // At the deal the door named (a recurring listing's author has several): its row comes first. A door that
                // names none leaves a pin as it is (a deal_open refusal's, on this listing).
                if (openTxId) setSelectedTxId(openTxId);
                onPostOpened?.();
            } else if (deepLinkFetched.current !== openPostId) {
                // Not in the feed: an event that has ended or been cancelled has left it, but its host and the
                // people going can still open it by id — from its chat, for one. Ask the node once.
                const id = openPostId;
                deepLinkFetched.current = id;
                // The node's own read rules decide: a listing taken down, or one this member may not read, comes back empty.
                const notReadable = () => {
                    if (sayWhenPostUnopened) setPostLinkNotice(sayWhenPostUnopened === 'came-for' ? t(LISTING_AFTER_JOIN_WORDS.gone) : t('That listing can no longer be opened. It may have been taken down.'));
                    onPostOpened?.();
                };
                // Not a listing at all: a link to a page of Local knowledge (the Market never reads one) lands in Learn.
                // Its read is returned, so a Learn read that fails (not one that comes back empty) lands in the catch below with the
                // Market's own: a dead connection is not "taken down".
                const inLearnOr = (): Promise<void> => {
                    if (!onNavigate) { notReadable(); return Promise.resolve(); }
                    return getLearnPost(id).then(page => {
                        if (page) { setPostLinkNotice(null); onPostOpened?.(); onNavigate('learn-page', id); } else notReadable();
                    });
                };
                getMarketplacePosts({ id, types: CLIENT_POST_TYPES })
                    .then(rows => {
                        if (rows[0]) { setPostLinkNotice(null); setSelectedPost(rows[0]); setDoorPostId(rows[0].id); if (openTxId) setSelectedTxId(openTxId); onPostOpened?.(); return; }
                        return inLearnOr();
                    })
                    // A failed read is not an answer: say so, and let the next View Post ask again (review #1980 N1).
                    .catch(() => {
                        deepLinkFetched.current = null;
                        if (sayWhenPostUnopened) setPostLinkNotice(t("That listing couldn't be loaded. Check your connection and try again."));
                        onPostOpened?.();
                    });
            }
        }
    }, [openPostId, openTxId, posts, loading, onPostOpened, sayWhenPostUnopened]);

    // A Live Pulse chip names a listing that the browse list need not be holding — an older post, or one
    // the current filters hide. Same two steps as the deep-link above: open what we already have, else
    // ask the node once, which applies the same visibility rules it applies to every other card.
    // A listing Your deals names by id (a deal's row, a bill's "About: … ›"), as the phone opens /post/<id>: the one in the
    // feed, else the node's read of it by id (a filter, a search or a read by area need not hold it). One gone says so, and so
    // does a read that failed, on the Market, never a bare page.
    const openListingById = (postId: string, txId?: string) => {
        const opened = (p: MarketplacePost) => { setPostLinkNotice(null); setSelectedPost(p); if (txId) setSelectedTxId(txId); };
        const found = posts.find(p => p.id === postId);
        if (found) { opened(found); return; }
        const notOpened = (words: string) => { setSelectedPost(null); setPostLinkNotice(words); };
        getMarketplacePosts({ id: postId, types: CLIENT_POST_TYPES })
            .then(rows => { if (rows[0]) opened(rows[0]); else notOpened(t('That listing can no longer be opened. It may have been taken down.')); })
            .catch(() => notOpened(t("That listing couldn't be loaded. Check your connection and try again.")));
    };

    const openPostFromActivity = useCallback((postId: string) => {
        const found = posts.find(p => p.id === postId);
        if (found) {
            setSelectedPost(found);
            return;
        }
        getMarketplacePosts({ id: postId, types: CLIENT_POST_TYPES })
            .then(rows => { if (rows[0]) setSelectedPost(rows[0]); })
            .catch(() => { });
    }, [posts]);

    const [authorProfile, setAuthorProfile] = useState<MemberProfile | null>(null);
    const [loadingProfile, setLoadingProfile] = useState(false);
    const [messaging, setMessaging] = useState(false);

    // Ratings
    const [authorAvgRating, setAuthorAvgRating] = useState<{ average: number; count: number; asProvider?: { average: number; count: number }; asReceiver?: { average: number; count: number } }>({ average: 0, count: 0 });
    const [myRating, setMyRating] = useState(0);
    const [ratingComment, setRatingComment] = useState('');
    const [showRatingForm, setShowRatingForm] = useState(false);
    const [submittingRating, setSubmittingRating] = useState(false);
    const [hasExistingRating, setHasExistingRating] = useState(false);

    // Report
    const [showReportForm, setShowReportForm] = useState(false);
    // The install banner stays down while a listing's report form is open (rehearsal 14 Oct, B1).
    useCoversScreen(showReportForm && !!selectedPost);
    const [reportReason, setReportReason] = useState('');
    const [submittingReport, setSubmittingReport] = useState(false);
    // What became of the last report, said under it (rehearsal 14 Oct N3: it was an alert()); gone with the listing.
    const [reportNote, setReportNote] = useState<{ sent: boolean; text: string } | null>(null);
    useEffect(() => setReportNote(null), [selectedPost?.id]);



    // Accept/Fulfill
    const [accepting, setAccepting] = useState(false);

    // Edit mode
    const [editMode, setEditMode] = useState(false);
    // A listing read again while its form is open: the picker shows the tags it now has, the member's own changes on top.
    const selectedPostTags = storedPostTags(postTagsOf(selectedPost?.tags));
    useEffect(() => {
        if (!editMode) return;
        const now = postTagsOf(selectedPostTags);
        const from = editTagsFrom.current;
        if (selectedPostTags === storedPostTags(from)) return;
        editTagsFrom.current = now;
        setEditTags((edited) => editedTagsOver(from, edited, now));
    }, [selectedPostTags, editMode]);
    // The same for the tags its author typed: an edit that never touched them keeps them.
    const selectedPostFreeTags = storedFreeTags(freeTagsOf(selectedPost?.freeTags));
    useEffect(() => {
        if (!editMode) return;
        const from = editFreeTagsFrom.current;
        if (selectedPostFreeTags === storedFreeTags(from)) return;
        const now = freeTagsOf(selectedPostFreeTags);
        editFreeTagsFrom.current = now;
        setEditFreeTags((edited) => editedTagsOver(from, edited, now, FREE_TAGS_MAX));
    }, [selectedPostFreeTags, editMode]);
    const [editType, setEditType] = useState<'offer' | 'need'>('offer');
    const [editCategory, setEditCategory] = useState('other');
    const [editTitle, setEditTitle] = useState('');
    const [editDescription, setEditDescription] = useState('');
    const [editCredits, setEditCredits] = useState('');
    const [editPriceType, setEditPriceType] = useState<PriceUnit>('fixed');
    const [editRepeatable, setEditRepeatable] = useState(false);
    const [editCashAlsoNeeded, setEditCashAlsoNeeded] = useState(false);
    const [editLat, setEditLat] = useState<number | null>(null);
    const [editLng, setEditLng] = useState<number | null>(null);
    const [editReach, setEditReach] = useState<PostReach>('local');
    const [editReachPeers, setEditReachPeers] = useState<string[]>([]);
    const editReachTouchedRef = useRef(false);
    const [reachablePeerList, setReachablePeerList] = useState<ReachablePeer[]>([]);
    // A listing priced for each one (DESIGN-per-item-price-fable.md §2.5): the two boxes, the count and price for all of them the
    // node held when the form opened (what the count is saved against), whether the seller touched the price-for-all box, and
    // whether the count is still being read.
    const [editItemCount, setEditItemCount] = useState('');
    const [editItemLot, setEditItemLot] = useState('');
    const [editLotTouched, setEditLotTouched] = useState(false);
    const [editItemRefusal, setEditItemRefusal] = useState<{ field: PerItemField; text: string } | null>(null);
    const [editItemStored, setEditItemStored] = useState<{ unitsLeft: number | null; lot: ItemLot | null } | null>(null);
    const [editItemLoading, setEditItemLoading] = useState(false);
    const editPriceRef = useRef<HTMLInputElement>(null);
    const [editPhotos, setEditPhotos] = useState<string[]>([]);
    // Each photo's focus, the part its card keeps (core photo-focus.ts): held by the photo itself, so it goes wherever that photo
    // goes in editPhotos (taken off, several picked at once), and the Adjust dialog opens on the photo, not its place. Sent only
    // when the member changed a focus or took a photo off (`touched`), so an untouched edit leaves the node to keep each photo's.
    const editFocus = usePhotoFocusByPhoto();
    const [editPhotosLeftOut, noteEditPhotosLeftOut] = usePhotosLeftOut(editPhotos.length);
    const [editShop, setEditShop] = useState<ShopToggleState>({ kind: 'hidden' });
    const [editInShop, setEditInShop] = useState<boolean>(false);
    const [saving, setSaving] = useState(false);
    // The form's values are one listing's: however a listing is left (a tag chip, the Market tab tapped again, a link), its
    // edit ends with it, or the next listing the member may edit opens in the form and Save writes the first's words on it.
    useEffect(() => {
        setEditMode(false);
        setEditPhotos([]);
    }, [selectedPost?.id]);

    // Accept & Complete Inline Forms
    const [showAcceptConfirm, setShowAcceptConfirm] = useState(false);
    // The per-item box's choice (core ItemBoxState), and the node's refusal of its last Confirm, said until the count changes.
    const [eachState, setEachState] = useState<ItemBoxState>(ITEM_BOX_START);
    const [eachRefusal, setEachRefusal] = useState<string | null>(null);
    // The request on a standing Need whose author is agreeing to pay for it (DESIGN-standing-deals-fable §4): its payer screen shows.
    const [approvingStanding, setApprovingStanding] = useState<string | null>(null);
    const [keeperOf, setKeeperOf] = useState<string[]>([]);
    const [profileGateMsg, setProfileGateMsg] = useState<string | null>(null);
    const [acceptHours, setAcceptHours] = useState('1');
    const [showCompleteConfirm, setShowCompleteConfirm] = useState(false);
    // The row whose Release is being confirmed, on a listing with several deals under way (its own people's rows, S4).
    const [releaseRowId, setReleaseRowId] = useState<string | null>(null);
    const [completeHours, setCompleteHours] = useState('');
    // The hours as typed, read as every typed amount is (core parseAmount): the language's decimal mark, any decimals.
    const acceptHoursRead = parseAmount(acceptHours, undefined, ANY_DECIMALS);
    const acceptHoursValue = acceptHoursRead.ok ? acceptHoursRead.value : NaN;
    const completeHoursRead = parseAmount(completeHours, undefined, ANY_DECIMALS);
    const completeHoursValue = completeHoursRead.ok ? completeHoursRead.value : NaN;

    // Requests Dashboard
    const [requests, setRequests] = useState<MarketplaceTransaction[]>([]);

    // Active Deals Segment Toggle
    const [activeTab, setActiveTab] = useState<'feed' | 'deals'>('feed');
    // Transactions consumed from App.tsx (single poller owner)
    const myTransactions = externalTransactions ?? [];
    const [blocklistVersion, setBlocklistVersion] = useState(0);

    useEffect(() => {
        return onBlocklistUpdated(() => {
            setBlocklistVersion(v => v + 1);
        });
    }, []);

    // ⚡ Bolt: Removed unused myMarketPosts computation that ran O(P*T + P log P) filtering/sorting on every render

    const [dealsTab, setDealsTab] = useState<'active' | 'pending' | 'history'>('active');
    const [historyFilter, setHistoryFilter] = useState<'all' | 'buying' | 'selling'>('all');
    const [promptReviewForTx, setPromptReviewForTx] = useState<{ txId: string; targetPubkey: string; targetCallsign: string; targetRole: 'provider' | 'receiver' } | null>(null);
    // A chat's "Rate your partner" lands on the same rating form Your deals opens, for that trade. The member's own trades
    // are read once if the ones this page holds don't have it yet (the page has just opened).
    useEffect(() => {
        if (!openReviewTxId || !identity) return;
        let live = true;
        const me = identity.publicKey;
        const open = (txs: MarketplaceTransaction[]) => {
            if (!live) return;
            const tx = txs.find(x => x.id === openReviewTxId);
            if (tx && tx.status === 'completed' && !iRated(tx, me)) {
                setReviewStars(5);
                setReviewComment('');
                setPromptReviewForTx(reviewTargetOf(tx, me));
            } else if (tx && tx.status === 'completed') {
                setPostLinkNotice(t('You have already rated this trade.'));
            } else {
                setPostLinkNotice(t('That trade could not be found.'));
            }
            onReviewOpened?.();
        };
        const held = myTransactions.find(x => x.id === openReviewTxId);
        if (held) open(myTransactions);
        // Deals in preview: none of the member's is asked, and there is none to rate (lib/features readsOwn).
        else readsOwn('escrow').then((reads) => (reads ? getMyMarketplaceTransactions(me) : [])).then(open).catch(() => {
            // Not "could not be found": the read failed, the trade may well be there (review #1980 N1).
            if (!live) return;
            setPostLinkNotice(t("Your trades couldn't be loaded. Check your connection and try again."));
            onReviewOpened?.();
        });
        return () => { live = false; };
        // Taken once per link: myTransactions is read at the moment the link arrives.
    }, [openReviewTxId, identity?.publicKey]);
    const [reviewStars, setReviewStars] = useState(5);
    const [reviewComment, setReviewComment] = useState('');
    const [submittingReview, setSubmittingReview] = useState(false);

    const pendingDealsCount = dealsNeedingMe(myTransactions, identity?.publicKey || '').length;
    // The feed's chip on a listing the reader has a deal of their own on (S4): from the deals this page already holds.
    const dealChips = useMemo(() => listingChips(myTransactions, identity?.publicKey || ''), [myTransactions, identity?.publicKey]);

    // Author ratings cache for tiles — cached by author in ref to prevent fan-out on every 15s poll
    const RATINGS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes TTL ensures ratings updates eventually appear
    const [authorRatingsCache, setAuthorRatingsCache] = useState<Record<string, { average: number; count: number }>>({}); 
    const ratingsCacheRef = useRef<Map<string, { rating: { average: number; count: number }; fetchedAt: number }>>(new Map());
    const ratingsInFlightRef = useRef<Set<string>>(new Set());

    // Author avatar cache for tiles
    const [authorAvatarCache, setAuthorAvatarCache] = useState<Record<string, string | null>>({});

    const lastRefreshTimeRef = useRef<number>(0);
    const refreshPromiseRef = useRef<Promise<void> | null>(null);
    // The filter the in-flight refresh is actually fetching. Without it, changing a filter while
    // a refresh was in flight handed the caller the PREVIOUS filter's promise — the list settled
    // on results for a filter the member had already moved away from, and it counted as a
    // successful refresh of the new one.
    const refreshKeyRef = useRef<string>('');

    // Fetch user groups for feed filtering (Item 10)
    useEffect(() => {
        if (identity?.publicKey) {
            getGroups().then(groups => {
                const active = groups.filter(g => g.viewerStatus === 'active');
                setUserGroups(active);
            }).catch(console.error);
        }
    }, [identity]);

    const refresh = useCallback(async () => {
        // Not before this node's way of reading is known (NEAR_WAIT_MS at most), so the first read is made once.
        if (!nearKnown) return;
        // The exact circle, not the rounded read: two centres that round alike still cut and order differently.
        const refreshKey = `${typeFilter}|${categoryFilter}|${groupFilter}|${near ? `${near.from},${near.circle.lat},${near.circle.lng},${near.circle.radiusKm}` : ''}`;
        if (refreshPromiseRef.current && refreshKeyRef.current === refreshKey) {
            return refreshPromiseRef.current;
        }
        refreshKeyRef.current = refreshKey;
        const p = (async () => {
            // Listings pushed while this read is in flight are replayed over it: it left before them.
            const liveMark = liveChangeMark();
            try {
                const filter = feedListFilter(typeFilter, categoryFilter, beansOnly, groupFilter);

                // Always fetch home node listings, the viewer's OWN posts, and lightweight enterprise statuses
                // (to filter out paused or wound-up enterprises from the feed and search without heavy getTreasuries overhead).
                // A visitor has no enterprises to hide: on the global node they are off, and their reads are members' only.
                const statusesPromise = isVisitor ? Promise.resolve(null) : getEnterpriseStatuses().catch(() => null);
                // Online events have no place, so a read by radius never meets them: read beside it where the feed asks for
                // events (DESIGN-event-times §9).
                const wantsEvents = filter.type === 'event' || (filter.types ?? '').split(',').includes('event');
                const [homeData, myOwnPosts, statusesData, onlineEvents, localEvents] = await Promise.all([
                    // The newest within the radius where the node reads by area (lib/listings-near, sort=recent); the viewer's
                    // own listings wherever they are. Read from the distance setting: cut to the exact circle, the newest
                    // created first, as many as the node's page without a limit.
                    readNearestInCircle(near, NODE_PAGE_DEFAULT, page => getMarketplacePosts({ ...filter, ...nearParams(near), ...page })),
                    identity ? getMarketplacePosts({ ...filter, author: identity.publicKey }).catch(() => []) : Promise.resolve([]),
                    statusesPromise,
                    near && wantsEvents ? getMarketplacePosts({ ...filter, online: true }).catch(() => []) : Promise.resolve([]),
                    // On a local community the page is the newest CHANGED 50, so an event posted weeks ago is not in it, and
                    // the day before it starts it comes back among that day's posts (core market-order): the events are read
                    // beside the listings, and merged by id below. Not under Events, whose read is the events themselves, and
                    // not for a visitor, whose list is the lobby's. A node that reads by area has its own (above).
                    !nearbyListings && !isVisitor && wantsEvents && filter.type !== 'event' ? getMarketplacePosts({ ...filter, types: undefined, type: 'event' }).catch(() => []) : Promise.resolve([]),
                ]);

                const inactiveMap = new Map<string, { paused: boolean; status: string; name: string }>();
                if (statusesData?.enterprises) {
                    for (const t of statusesData.enterprises) {
                        if (t.paused || t.status === 'winding_up' || t.status === 'completed') {
                            inactiveMap.set(t.publicKey, { paused: !!t.paused, status: t.status || 'active', name: t.name });
                        }
                    }
                }
                setInactiveEnterprises(inactiveMap);
                if (statusesData?.enterprises) setEnterpriseNames(statusesData.enterprises);

                // Merge own posts (dedupe by id; own wins — it carries the paused status the feed omits).
                const byId = new Map<string, MarketplacePost>();
                for (const p of homeData) byId.set(p.id, p);
                for (const p of (onlineEvents as MarketplacePost[])) if (!byId.has(p.id)) byId.set(p.id, p);
                for (const p of (localEvents as MarketplacePost[])) if (!byId.has(p.id)) byId.set(p.id, p);
                for (const p of (myOwnPosts as MarketplacePost[])) byId.set(p.id, p);
                let allPosts: MarketplacePost[] = Array.from(byId.values());

                // Fetch from all enabled peer nodes in parallel
                if (enabledPeers.size > 0) {
                    const peerResults = await Promise.allSettled(
                        [...enabledPeers].map(async (peerUrl) => {
                            const data = await getRemotePosts(peerUrl, filter);
                            // Events are this community only in v1 (§2.4): never show another node's.
                            return data.filter(p => p.type !== 'event').map(p => ({ ...p, _remoteNode: peerUrl }));
                        })
                    );
                    for (const result of peerResults) {
                        if (result.status === 'fulfilled') allPosts = allPosts.concat(result.value);
                    }
                }

                setPosts(replayLiveChanges(liveMark, allPosts, post => postFitsList(post, filter) && fitsNear(post)));
                setError(null);
                setLoadError(null);
                setMembersOnly(false);
                // Stamped on SUCCESS only. In `finally` a FAILED refresh counted as a refresh,
                // so the cooldown then suppressed the retry — a blip could leave the view stale
                // until the 300s backstop, which is exactly the window this stage widened.
                lastRefreshTimeRef.current = Date.now();
                setFillStamp(n => n + 1);
                setListReads(n => n + 1);
            } catch (e: any) {
                if (isMembersOnlyRefusal(e)) {
                    setMembersOnly(true);
                    setError(null);
                    setLoadError(null);
                } else {
                    setLoadError(e.message || t('Failed to load'));
                }
                throw e;
            } finally {
                setLoading(false);
                refreshPromiseRef.current = null;
            }
        })();
        refreshPromiseRef.current = p;
        return p;
    }, [typeFilter, categoryFilter, groupFilter, beansOnly, enabledPeers, identity, isVisitor, nearKnown, nearbyListings, near, fitsNear]);

    // Fetch peer nodes on mount
    useEffect(() => {
        if (isVisitor) return;
        getNodeInfo('').then(info => {
            const peers = info.peerNodes
                .filter((p): p is { callsign: string; publicUrl: string } => !!p.publicUrl);
            setPeerNodes(peers);
        }).catch(() => {});
    }, [isVisitor]);

    // The viewer's balance, for what a standing take-up can pay. A guest has no balance on the node, so it is only asked once
    // App knows the viewer is a member.
    const canLoadBalance = !!identity && isMember !== false && isMember !== null;
    // A Beans read: in preview the balance is never asked.
    const readsBalance = useReadsOwn('beans', canLoadBalance);
    const [spendRoom, setSpendRoom] = useState<number | null>(null);
    // The enterprises this member keeps (the balance's keeperOf), for Edit on their listings, as on the phone: an enterprises
    // rule, so read where those are the reader's own as well (app/post/[id].tsx).
    const readsKeepers = useReadsOwn('enterprises', canLoadBalance);
    useEffect(() => {
        // Signed out, or no longer reading them: the enterprises a member kept go with them.
        if (!identity || !canLoadBalance || !(readsBalance || readsKeepers)) { setKeeperOf([]); setSpendRoom(null); return; }
        let cancelled = false;
        getBalance(identity.publicKey)
            .then(b => {
                if (cancelled) return;
                // What a standing take-up can pay now (core standingRoomOf): Agree is disabled with a plain line below it.
                setSpendRoom(readsBalance ? standingRoomOf(b) : null);
                setKeeperOf(readsKeepers && Array.isArray(b.keeperOf) ? b.keeperOf : []);
            })
            .catch(() => {});
        return () => { cancelled = true; };
    }, [identity, canLoadBalance, readsBalance, readsKeepers]);

    // A keeper reading their enterprise's listing: its deals, which are the enterprise's and not in the member's own
    // (the node lets its keepers read them, routes/marketplace.ts GET /api/marketplace/transactions). Asked only then, and
    // again after a step taken here (keptDealsRead), as the phone's app/post/[id].tsx does. Its open deals only, held and
    // asked, each read by itself: the node's page is the 50 newest, and a held deal behind 50 newer ones (a shop's brisk
    // sales) would have no row and no Release.
    const [keptDeals, setKeptDeals] = useState<MarketplaceTransaction[]>([]);
    const [keptDealsRead, setKeptDealsRead] = useState(0);
    const keptAuthor = selectedPost && identity && selectedPost.authorPublicKey !== identity.publicKey
        && keeperOf.includes(selectedPost.authorPublicKey) ? selectedPost.authorPublicKey : null;
    useEffect(() => {
        if (!keptAuthor) { setKeptDeals([]); return; }
        let live = true;
        readsOwn('escrow')
            .then((reads) => (reads ? Promise.all(OPEN_DEAL_STATUSES.map(status => getMyMarketplaceTransactions(keptAuthor, status))) : []))
            .then((reads) => { if (live) setKeptDeals(reads.flat()); })
            .catch(() => { if (live) setKeptDeals([]); });
        return () => { live = false; };
    }, [keptAuthor, keptDealsRead]);

    useEffect(() => {
        let interval: ReturnType<typeof setInterval> | null = null;

        const startPolling = () => {
            if (!interval) {
                refresh().catch(() => {});
                interval = setInterval(() => {
                    refresh().catch(() => {});
                }, withJitter(300_000));
            }
        };

        const stopPolling = () => {
            if (interval) {
                clearInterval(interval);
                interval = null;
            }
        };

        const handleVisibilityChange = () => {
            if (document.hidden) {
                stopPolling();
            } else {
                startPolling();
            }
        };

        if (!document.hidden) {
            startPolling();
        }

        document.addEventListener('visibilitychange', handleVisibilityChange);

        // Fast path: WebSocket broadcasts trigger coordinated sync.
        // Returns the in-flight or fresh promise to coordinator so delta cursor advances only on success.
        // Coalesces with visibilitychange / reconnect sync if already in-flight or refreshed within 2000ms.
        const unsubscribe = onSyncActivity(() => {
            if (document.hidden) return;
            if (refreshPromiseRef.current) return refreshPromiseRef.current;
            if (Date.now() - lastRefreshTimeRef.current < 2000) return;
            return refresh();
        });

        return () => {
            stopPolling();
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            unsubscribe();
        };
    }, [refresh]);

    // A public offer or need the node pushed over the live feed lands in the feed directly, with no fetch, if
    // the current pills' list read would include it (lib/live-posts). Removing something this feed holds as an
    // event, a poll or the viewer's own still rings the doorbell, so it takes the refresh above. The ref is set in
    // the commit, not in a later effect: a push landing in between would be tested against the old list.
    const postsRef = useRef<MarketplacePost[]>(posts);
    useLayoutEffect(() => { postsRef.current = posts; }, [posts]);
    useEffect(() => {
        const filter = feedListFilter(typeFilter, categoryFilter, beansOnly, groupFilter);
        const fits = (p: MarketplacePost) => postFitsList(p, filter) && fitsNear(p);
        const offView = onLivePostChange(change => setPosts(prev => applyLivePostChange(prev, change, fits)));
        const offTie = registerLivePostTie(heldPostTie(() => postsRef.current, identity?.publicKey));
        return () => { offView(); offTie(); };
    }, [typeFilter, categoryFilter, beansOnly, groupFilter, identity?.publicKey, fitsNear]);

    // On a community where people are asked for, not read whole (lib/members-on-demand, the worldwide one), each listing
    // carries its author's face (authorAvatarUrl) and nothing is read for it. Elsewhere, and while the node hasn't said,
    // the faces come from the member directory, as before.
    const membersOnDemand = useMembersOnDemand();
    const authorFaceOf = (post: MarketplacePost): string | null => membersOnDemand
        ? (post.authorAvatarUrl ?? null)
        : (authorAvatarCache[post.authorPublicKey] || null);

    // Fetch avatar cache from members list (members only: a visitor's list names nobody)
    useEffect(() => {
        if (isVisitor || membersOnDemand !== false) return;
        getMembers()
            .then(members => {
                const cache: Record<string, string | null> = {};
                for (const m of members) {
                    if (m.avatarUrl) cache[m.publicKey] = m.avatarUrl;
                }
                setAuthorAvatarCache(cache);
            })
            .catch(() => {});
    }, [membersOnDemand]);

    // The ids of the open Need's outstanding bids, as a plain string so it compares by VALUE in the
    // dependency array below. This page no longer polls transactions itself — App.tsx owns that —
    // so without a dependency on them the detail effect captured `myTransactions` at open time and
    // a bid arriving while the post was open never appeared until it was closed and reopened.
    // Depending on `myTransactions` directly would re-run this effect on every poll even when
    // nothing relevant changed, re-rendering an open post every 10s; this only changes when the
    // set of outstanding bids for THIS post actually changes.
    // With the enterprise's own for its keeper (keptDeals): its requests are answered by its keepers.
    const bidSource = keptDeals.length > 0 ? [...myTransactions, ...keptDeals] : myTransactions;
    const openNeedBidIds = (selectedPost?.type === 'need' || selectedPost?.lendable)
        ? bidSource
            .filter(t => t.postId === selectedPost.id && t.status === 'requested')
            .map(t => t.id)
            .sort()
            .join(',')
        : '';

    // Load author profile + ratings when detail view opens
    useEffect(() => {
        if (!selectedPost) {
            setSelectedPostEnterprise(null);
            return;
        }
        let cancelled = false;
        setSelectedPostEnterprise(null);
        setLoadingProfile(true);
        setAuthorProfile(null);
        setAuthorAvgRating({ average: 0, count: 0 });
        setMyRating(0);
        setRatingComment('');
        setShowRatingForm(false);
        setShowReportForm(false);
        setReportReason('');
        // The visitor's sheet shows the listing only: nothing is asked about who posted it.
        if (isVisitor) {
            setLoadingProfile(false);
            setRequests([]);
            return;
        }

        // Check if author is a paused / wound-up / completed enterprise (guards cached post copy & deep links)
        const cachedEnt = inactiveEnterprises.get(selectedPost.authorPublicKey);
        if (cachedEnt) {
            setSelectedPostEnterprise(cachedEnt);
        } else {
            getTreasury(selectedPost.authorPublicKey)
                .then((t: any) => {
                    if (cancelled) return;
                    if (t && (t.paused || t.status === 'winding_up' || t.status === 'completed')) {
                        const ent = { paused: !!t.paused, status: t.status || 'active', name: t.name };
                        setSelectedPostEnterprise(ent);
                        setInactiveEnterprises(prev => new Map(prev).set(selectedPost.authorPublicKey, ent));
                    } else {
                        setSelectedPostEnterprise(null);
                    }
                })
                .catch(() => {
                    if (!cancelled) setSelectedPostEnterprise(null);
                });
        }

        getMemberProfile(selectedPost.authorPublicKey, identity?.publicKey)
            .then(p => setAuthorProfile(p))
            .catch(() => setAuthorProfile(null))
            .finally(() => setLoadingProfile(false));
        getMemberRatings(selectedPost.authorPublicKey)
            .then(r => {
                const rating = { average: r.average, count: r.count };
                ratingsCacheRef.current.set(selectedPost.authorPublicKey, { rating, fetchedAt: Date.now() });
                setAuthorRatingsCache(prev => ({ ...prev, [selectedPost.authorPublicKey]: rating }));
                setAuthorAvgRating({ average: r.average, count: r.count, asProvider: r.asProvider, asReceiver: r.asReceiver });
            })
            .catch(() => {});
        
        setHasExistingRating(false);
        if (identity && selectedPost.pendingTransactionId) {
            getRatingsGiven(identity.publicKey)
                .then(res => {
                    const existing = res.ratings.find(r => r.transactionId === selectedPost.pendingTransactionId);
                    if (existing) {
                        setMyRating(existing.stars);
                        setRatingComment(existing.comment || '');
                        setHasExistingRating(true);
                    }
                })
                .catch(err => console.error('[MarketplacePage] Failed to fetch given ratings:', err));
        }
        
        // Fetch requests if this is a Need or a lendable Offer
        if (selectedPost.type === 'need' || selectedPost.lendable) {
            const txPromise = bidSource.length > 0
                ? Promise.resolve(bidSource)
                : (identity
                    ? readsOwn('escrow').then((reads) => (reads ? getMyMarketplaceTransactions(identity.publicKey) : [])).catch(() => [])
                    : Promise.resolve([]));
            txPromise
                .then(async txs => {
                    const filtered = txs.filter((t, i) => t.postId === selectedPost.id && t.status === 'requested' && txs.findIndex(x => x.id === t.id) === i);
                    const enriched = await Promise.all(filtered.map(async req => {
                        try {
                            const requesterKey = selectedPost.type === 'need' ? req.sellerPublicKey : (req.buyerPublicKey || req.sellerPublicKey);
                            const cached = requesterKey ? ratingsCacheRef.current.get(requesterKey) : undefined;
                            let r: { average: number; count: number };
                            if (cached && Date.now() - cached.fetchedAt <= RATINGS_CACHE_TTL_MS) {
                                r = cached.rating;
                            } else if (requesterKey) {
                                r = await getMemberRatings(requesterKey);
                                // Written back so a re-run (a new bid arriving) does not refetch
                                // every existing bidder's rating again.
                                ratingsCacheRef.current.set(requesterKey, { rating: r, fetchedAt: Date.now() });
                            } else {
                                r = { average: 0, count: 0 };
                            }
                            return { ...req, bidderRating: r };
                        } catch(e) { return { ...req, bidderRating: { average: 0, count: 0 } }; }
                    }));
                    if (!cancelled) setRequests(enriched);
                })
                .catch(() => { if (!cancelled) setRequests([]); });
        } else {
            setRequests([]);
        }
        return () => {
            cancelled = true;
        };
    }, [selectedPost?.id, identity?.publicKey, openNeedBidIds]);

    async function handleMessageAuthor() {
        if (!identity || !selectedPost) return;
        setMessaging(true);
        try {
            const remoteNode = (selectedPost as any)._remoteNode;
            if (remoteNode) {
                // #109: this used to call sendFederationMessage(), which posted to
                // /api/federation/relay-message — a route the server never served (deleted in X7),
                // so it could only fail. Creating a local conversation instead would be worse:
                // nothing carries a line from this community's chat to theirs, so the message
                // would sit here undelivered while looking sent. Say so plainly until this button
                // opens an outside chat (lib/outside-mail.ts) with the post's author.
                setBodyError({ at: 'message', words: t("This post is hosted by another community. Messaging across communities isn't available yet.") });
                return;
            } else {
                // Local post — existing flow
                const result = await createConversationApi(
                    'dm',
                    [identity.publicKey, selectedPost.authorPublicKey],
                    identity.publicKey,
                    undefined,
                    selectedPost.id
                );
                // The chat opens with this listing above the composer; the next message carries it (core chat-about.ts).
                chatAboutDrafts.set(result.conversation.id, aboutOfPost(selectedPost));
                if (onNavigate) onNavigate('messages', result.conversation.id);
            }
        } catch (e: any) {
            setBodyError({ at: 'message', words: nodeRefusal(e)?.message ?? (e.message || t('Failed to start conversation')) });
        } finally {
            setMessaging(false);
        }
    }

    // What the member's own filters leave of a list of listings (the type pills, the category, search, the people they
    // blocked, a picked distance, For You, Beans only, groups): the same for the nearby listings and the fill beneath.
    const clientFilter = (source: MarketplacePost[]): MarketplacePost[] => {
        let filtered = source.filter(p => {
            if (p.type === 'poll') {
                return p.status === 'active' || p.status === 'completed';
            }
            if (inactiveEnterprises.has(p.authorPublicKey)) {
                return false;
            }
            // Cancelled and ended events leave the feed (§1).
            if (p.type === 'event') return isEventOpen(p);
            return p.status === 'active';
        });

        // Group filter (Item 10)
        if (groupFilter !== 'all') {
            filtered = filtered.filter(p => p.targetGroupId === groupFilter || (p as any).target_group_id === groupFilter);
        }

        // Text search (synonym-expanded): exclude polls from goods search unless polls filter active
        if (searchQuery.trim()) {
            filtered = filtered.filter(p => {
                if (p.type === 'poll' && typeFilter !== 'poll') return false;
                // The node's answer stands for the words, unless a tag filter is on: it asks for the words OR the tags, so there
                // the words still narrow the tag's listings.
                if (searchResults !== null && !selectedTag && !selectedFree && searchResultsWords === searchQuery.trim()) return true;
                return matchesExpandedSearch(searchQuery, p.title, p.description, p.tags, p.freeTags);
            });
        }

        // Tag filter (§4.4 post detail tap)
        if (selectedTag) {
            filtered = filtered.filter(p => {
                const pTags = postTagsOf(p.tags);
                return pTags.some(t => t === selectedTag || t.startsWith(selectedTag + '.'));
            });
        }
        if (selectedFree) filtered = filtered.filter(p => freeTagsOf(p.freeTags).includes(selectedFree));

        // Blocked user filtering
        const blocked = getBlockedUsers();
        if (blocked.length > 0) {
            const blockedSet = new Set(blocked);
            filtered = filtered.filter(p => !blockedSet.has(p.authorPublicKey));
        }

        // Radius filter: polls have null coordinates and never pin to map; allow on "all" and "poll" tabs.
        // Not under Events, where the distance chip is off screen.
        if (radiusSettings && typeFilter !== 'event') {
            filtered = filtered.filter(p => {
                if (p.type === 'poll') return typeFilter === 'all' || typeFilter === 'poll';
                if (p.lat == null || p.lng == null) return false;
                const dist = haversineDistance(radiusSettings.lat, radiusSettings.lng, p.lat, p.lng);
                return dist <= radiusSettings.radiusKm;
            });
        }

        // Local "★ For You" filter (exclude polls and events): a listing in a starred category (older category words too), or
        // with a tag at or under a starred theme's root. Core's one rule (interests.ts isStarred), the one Home orders by.
        if (typeFilter === 'for-you') {
            const stars = new Set(favCategories);
            filtered = filtered.filter(p => p.type !== 'poll' && p.type !== 'event' && isStarred(stars, p.category, p.tags));
        }

        // Beans-only filter (exclude polls and events). Off screen under Events.
        if (beansOnly && typeFilter !== 'event') {
            filtered = filtered.filter(p => p.type !== 'poll' && p.type !== 'event');
        }

        // Founding-trade filter (exclude polls). Off screen under Events.
        if (foundingOnly && typeFilter !== 'event') {
            filtered = filtered.filter(p => p.type !== 'poll' && p.type !== 'event' && p.authorFoundingNeeded);
        }

        // Specific type filter
        if (typeFilter === 'offer') {
            filtered = filtered.filter(p => p.type === 'offer');
        } else if (typeFilter === 'need') {
            filtered = filtered.filter(p => p.type === 'need');
        } else if (typeFilter === 'poll') {
            filtered = filtered.filter(p => p.type === 'poll');
        } else if (typeFilter === 'event') {
            filtered = eventsFeedFilter(filtered, feedEventWindow);
        }
        return filtered;
    };

    // The fill (core market-fill): where the list is cut to the member's area and fewer than FILL_BELOW listings are left
    // near them under their filters, the newest from elsewhere come beneath them, read as "Show everywhere" reads. Not
    // under Events (the list is not cut there), not for a visitor, not while a search is typed (the phone's rule; search
    // across all listings is "Show everywhere"), and not when the member picked a distance: that is the circle they
    // asked for, and the filter above would cut the fill to it anyway.
    const fillOn = !!near && !isVisitor && !membersOnly && typeFilter !== 'event' && !radiusSettings && !searchQuery.trim();
    const fillWanted = fillOn && !loading && wantsFill(clientFilter(posts).length);
    const fillFilter = feedListFilter(typeFilter, categoryFilter, beansOnly, groupFilter);
    const fillKey = JSON.stringify(fillFilter);
    const [elsewhere, setElsewhere] = useState<{ key: string; posts: MarketplacePost[] | null } | null>(null);
    // Bumped by each successful read of the nearby listings, so the fill is read again with it (not more often than
    // FILL_REREAD_MS, below).
    const [fillStamp, setFillStamp] = useState(0);
    // The fill's latest read: its filters, when it came back (0 until it has, and left 0 if it failed, so the next stamp
    // tries again), and whether it is still out.
    const fillReadRef = useRef<{ key: string; at: number; out: boolean } | null>(null);
    useEffect(() => {
        if (!fillWanted) return;
        // The nearby list is read on the 300 s poll and on every sync tick the node pushes, so a stamp is not a reason to
        // ask again on its own: a minute per filter, as the phone does (market.tsx), and never while a read for these
        // filters is out. A read already out is not cancelled by the next stamp either: with sync ticks quicker than the
        // read, each one threw its answer away and asked again, and a member with nothing near sat on "Loading...".
        // While a later read is out the earlier answer stays on screen.
        const last = fillReadRef.current;
        if (last && last.key === fillKey && (last.out || Date.now() - last.at < FILL_REREAD_MS)) return;
        const read = { key: fillKey, at: 0, out: true };
        fillReadRef.current = read;
        const stop = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<null>(resolve => {
            timer = setTimeout(() => {
                stop.abort();
                resolve(null);
            }, READ_TIMEOUT_MS);
        });
        // One page (the node's own 50), so the fill never holds more than core's FILL_MAX.
        // Given up after READ_TIMEOUT_MS (20 s) so a dead connection never holds "Loading..." forever.
        Promise.race([
            getMarketplacePosts({ ...fillFilter, limit: FILL_MAX }, stop.signal)
                .then(rows => { read.at = Date.now(); return rows; }, () => null),
            timeout,
        ]).then(rows => {
            if (timer) clearTimeout(timer);
            read.out = false;
            // Dropped only if the member has since moved to other filters, whose read has replaced this one.
            if (fillReadRef.current === read) setElsewhere({ key: read.key, posts: rows });
        });
    }, [fillWanted, fillKey, fillStamp]);

    // Fetch ratings for all unique post authors — cached by author in ref to prevent fan-out on every 15s poll.
    // The authors of the fill are asked for too, once it is read and while it is shown: its listings are not in `posts`,
    // and a card without its author's stars is a card without the trust signal (the same listings under "Show
    // everywhere" have it, there `posts` is that read). The cache and the in-flight set make an author in both parts one ask.
    useEffect(() => {
        const fillPosts = fillWanted && elsewhere?.key === fillKey ? elsewhere.posts ?? [] : [];
        if ((posts.length === 0 && fillPosts.length === 0) || isVisitor) return;
        const now = Date.now();
        const uniqueAuthors = [...new Set([...posts, ...fillPosts].map(p => p.authorPublicKey))];
        const uncachedAuthors = uniqueAuthors.filter(pk => {
            if (ratingsInFlightRef.current.has(pk)) return false;
            const cached = ratingsCacheRef.current.get(pk);
            return !cached || (now - cached.fetchedAt > RATINGS_CACHE_TTL_MS);
        });

        if (uncachedAuthors.length === 0) return;

        uncachedAuthors.forEach(pk => ratingsInFlightRef.current.add(pk));

        Promise.all(
            uncachedAuthors.map(pk =>
                getMemberRatings(pk)
                    .then(r => [pk, { average: r.average, count: r.count }] as const)
                    // A failed fetch yields null, NOT a zero rating. Caching {average: 0, count: 0}
                    // would show an established member as unrated for the full cache TTL because
                    // of one transient blip — in a marketplace where the rating is the trust
                    // signal, that is worse than showing nothing. Leaving it uncached lets the
                    // next cycle retry; the in-flight set and the poll cadence bound the retries.
                    .catch(() => [pk, null] as const)
            )
        ).then(results => {
            const fetchedAt = Date.now();
            setAuthorRatingsCache(prev => {
                const next = { ...prev };
                for (const [pk, rating] of results) {
                    if (!rating) continue;
                    ratingsCacheRef.current.set(pk, { rating, fetchedAt });
                    next[pk] = rating;
                }
                return next;
            });
        }).finally(() => {
            uncachedAuthors.forEach(pk => ratingsInFlightRef.current.delete(pk));
        });
    }, [posts, elsewhere, fillWanted, fillKey]);

    const inputStyle: React.CSSProperties = {
        width: '100%', padding: '0.5rem', background: 'var(--bg-secondary)',
        border: '1px solid var(--border-primary)', borderRadius: '8px', color: 'var(--text-primary)',
        fontSize: '0.85rem', marginBottom: '0.5rem', fontFamily: 'inherit',
        boxSizing: 'border-box',
    };

    // =================== DETAIL VIEW ===================
    if (selectedPost && visitor) {
        return (
            <VisitorPostDetail
                post={selectedPost}
                beans={visitor.beans}
                distanceKm={distanceOf(selectedPost)}
                onBack={() => { setSelectedPost(null); backOut?.onBack(); }}
                backLabel={backLabel}
                onJoin={visitor.onJoin}
                pollsInformal={informalPolls}
            />
        );
    }
    // A member's copy of an Offer or a Need reads as a visitor reads it, for a member too: nothing of a deal or a person is
    // drawn on it (@beanpool/core eventCopyOf), and the node refuses them all the same. Its door, and Report.
    const listingCopy = selectedPost && selectedPost.type !== 'event' ? eventCopyOf(selectedPost) : null;
    if (selectedPost && listingCopy) {
        return (
            <VisitorPostDetail
                post={selectedPost}
                beans={false}
                distanceKm={distanceOf(selectedPost)}
                onBack={() => { setSelectedPost(null); backOut?.onBack(); }}
                backLabel={backLabel}
                onJoin={() => undefined}
                footer={<ListingCopyFooter post={selectedPost} copy={listingCopy} reader={identity?.publicKey} onOpenChat={(id) => onNavigate?.('messages', id)} />}
            />
        );
    }
    // The deals sheet, drawn by the list AND the listing page (its "All your deals ›" opens it there).
    const dealsModal = (
        <MyDealsModal
            visible={showDealsModal}
            preview={dealsMode === 'preview'}
            identity={identity}
            onClose={closeDeals}
            posts={posts}
            transactions={myTransactions}
            initialTab={dealsInitialTab}
            bills={billsOn}
            openBillId={openBillId}
            onBillOpened={clearOpenBill}
            onMessage={identity && onNavigate ? async (peer) => {
                try {
                    const result = await createConversationApi('dm', [identity.publicKey, peer], identity.publicKey);
                    closeDeals();
                    onNavigate('messages', result.conversation.id);
                } catch (e: any) {
                    window.alert(nodeRefusal(e)?.message ?? (e?.message || t('Failed to start conversation')));
                }
            } : undefined}
            onPostOffer={onNavigate ? () => { closeDeals(); onNavigate('map-post-offer'); } : undefined}
            onNearYou={onNavigate ? () => { closeDeals(); onNavigate('home'); } : undefined}
            onGuide={onNavigate ? (slug) => { closeDeals(); onNavigate('guide', slug); } : undefined}
            onNavigateToPost={(postId, txId) => {
                closeDeals();
                openListingById(postId, txId);
            }}
            onPromptReview={(review) => {
                closeDeals();
                setReviewStars(5);
                setReviewComment('');
                setPromptReviewForTx(review);
            }}
        />
    );
    // The two gates the take-up's Accept opens (a name and a photo first; an Offer listed first), drawn by the list AND the
    // listing page, as the deals sheet is: Accept is tapped on an open listing, and a gate drawn only by the list said nothing there.
    const acceptGates = (
        <>
            {profileGateMsg && (
                <ProfileGateModal
                    message={profileGateMsg}
                    onSetup={() => { setProfileGateMsg(null); onNavigate?.('profile-setup'); }}
                    onClose={() => setProfileGateMsg(null)}
                />
            )}

        </>
    );
    if (selectedPost) {
        // Block beside Report, on a listing and an event alike: for a member (the node names no author to anyone else), and never
        // an enterprise they keep, as its own page and the phone have it.
        const mayBlockAuthor = !!identity && !isVisitor && isMember !== false && isMember !== null && !keeperOf.includes(selectedPost.authorPublicKey);
        if (selectedPost.type === 'event') {
            return (
                <div className="p-4 sm:p-6 w-full max-w-3xl mx-auto pb-24" style={{ paddingBottom: 'calc(var(--bottom-nav-offset) + 4rem)' }}>
                    <button
                        onClick={() => {
                            setSelectedPost(null);
                            setSelectedTxId(null);
                            setEditMode(false);
                            setEditPhotos([]);
                            backOut?.onBack();
                        }}
                        className="mb-4 min-h-[48px] flex items-center gap-2 text-nature-500 hover:text-nature-700 dark:hover:text-nature-400 font-bold transition-colors cursor-pointer"
                    >
                        <span className="text-xl leading-none">←</span> {backLabel}
                    </button>
                    <PostPinDetail
                        post={selectedPost}
                        identity={identity}
                        isOwnerOrAdmin={isOwnerOrAdmin}
                        featuresPins={featuresPins}
                        onPostUpdated={(p) => { setSelectedPost(p); refresh().catch(() => {}); }}
                    />
                    <EventDetail
                        post={selectedPost}
                        identity={identity}
                        distanceKm={distanceOf(selectedPost)}
                        onShowOnMap={(p) => onNavigate?.('map-event', p.id)}
                        onOpenChat={(p) => onNavigate?.('messages', p.id)}
                        onCopyToNewDate={(p) => onNavigate?.('map-copy-event', p.id)}
                        onChangeThisDateOnly={(p) => onNavigate?.('map-copy-event', movedCopyContext(p.id))}
                        onEdit={(p) => onNavigate?.('map-edit-event', p.id)}
                        onOpenProfile={onOpenProfile}
                        onOpenTag={openTag}
                        onOpenFreeTag={openFree}
                        onChange={(p) => { setSelectedPost(p); setYourEventsKey(k => k + 1); refresh().catch(() => {}); }}
                        onCancelled={(p) => { if (p) setSelectedPost(p); setYourEventsKey(k => k + 1); refresh().catch(() => {}); }}
                        onBlocked={mayBlockAuthor ? () => { setSelectedPost(null); setSelectedTxId(null); backOut?.onBack(); } : undefined}
                    />
                    {forumHere && <div className="mt-4"><ForumLinkedTopics kind="event" id={selectedPost.id} heading={t(LINK_WORDS.talkedAbout)} onOpenTopic={(id) => onNavigate?.('forum-topic', id)} /></div>}
                </div>
            );
        }
        if (selectedPost.type === 'poll') {
            return (
                <div className="p-4 sm:p-6 w-full max-w-3xl mx-auto pb-24" style={{ paddingBottom: 'calc(var(--bottom-nav-offset) + 4rem)' }}>
                    <button
                        onClick={() => {
                            setSelectedPost(null);
                            setSelectedTxId(null);
                            setEditMode(false);
                            setEditPhotos([]);
                            backOut?.onBack();
                        }}
                        className="mb-4 flex items-center gap-2 text-nature-500 hover:text-nature-700 dark:hover:text-nature-400 font-bold transition-colors cursor-pointer"
                    >
                        <span className="text-xl leading-none">←</span> {backLabel}
                    </button>
                    <PostPinDetail
                        post={selectedPost}
                        identity={identity}
                        isOwnerOrAdmin={isOwnerOrAdmin}
                        featuresPins={featuresPins}
                        onPostUpdated={(p) => { setSelectedPost(p); refresh().catch(() => {}); }}
                    />
                    <PollCard
                        post={selectedPost}
                        identity={identity}
                        onVoteSuccess={() => {
                            refresh();
                        }}
                        onOpenProfile={onOpenProfile}
                        informal={informalPolls} localWays={markWays}
                    />
                </div>
            );
        }
        const cat = MARKETPLACE_CATEGORIES_BY_ID.get(selectedPost.category);
        const postedDate = new Date(selectedPost.createdAt);
        const ago = getTimeAgo(postedDate);
        const isOwnPost = identity?.publicKey === selectedPost.authorPublicKey;
        const authorEnterpriseInactive = selectedPostEnterprise || inactiveEnterprises.get(selectedPost.authorPublicKey) || null;
        // #109: a cross-browsed post lives on another node, and cross-community messaging
        // has no working path yet — don't offer a button that can't deliver.
        //
        // BOTH ORIGINS, not just `_remoteNode` (#143 step 4). `_remoteNode` is set by the client's own peer
        // fetch; `originNode` is set by the server-side pull, which put remote listings onto the LOCAL board
        // for the first time. Keying on `_remoteNode` alone left a pulled listing looking local, so Confirm
        // stayed enabled and called the ordinary accept on it — which the server now refuses, but a member
        // meeting that as a raw error alert is a worse version of the same bug.
        const isRemotePost = !!((selectedPost as any)._remoteNode ?? (selectedPost as any).originNode);
        // A keeper of the enterprise that listed it may edit or pause/resume it, as on the phone (app/post/[id].tsx isOperatorOfAuthor):
        // the node takes the mutation signed with the keeper's own key (apps/server engine/posts.ts updatePost, pausePost, resumePost),
        // for a listing here for everyone. Deleting it stays the author's alone on this page.
        // "Buy for {enterprise}" (stall slice 2): one per enterprise the reader keeps, by core's one rule (the phone's too), which
        // also keeps it off another community's listing (`_remoteNode`, `originNode`): the door takes up a listing here only.
        const takeUps = takeUpButtons({ features: communityInfo?.features, listing: selectedPost, me: identity?.publicKey, keeperOf, enterprises: enterpriseNames });
        // "Pay now" (stall slice 6): beside the member's own take-up, drawn only where that is, by core's one rule (the phone's too).
        const payNowHere = payNowShown({ features: communityInfo?.features, listing: selectedPost, me: identity?.publicKey, member: !isVisitor && isMember !== false && isMember !== null });
        const keepsAuthor = !!identity && !isOwnPost && !isRemotePost && keeperOf.includes(selectedPost.authorPublicKey)
            && (selectedPost.audienceScope ?? 'public') === 'public' && !selectedPost.targetGroupId && !selectedPost.targetPubkey;

        // #143 step 5 — the link this member keeps for the community this listing actually came from, or
        // undefined. Keyed on `originNode` ONLY, never on `_remoteNode`: a client-side peer browse is not a
        // cached listing, so the server has no post to resolve a commission against and the route would 404.
        const commissionLink = (selectedPost as any).originNode
            ? myLinks.get((selectedPost as any).originNode)
            : undefined;
        // What the commission costs including the cross-node fee, which is inside the allowance — the server
        // checks `amount + fee`, so a button quoting the bare price would offer a number the route refuses.
        // The fee is core's feeOf (whole hundredths, truncated once); hardcoding the arithmetic here would be a second
        // definition of it. A listing without whole hundredths for a price (a peer's from before them, or its kept copy) has no
        // figure: NaN, so nothing is offered for it, rather than feeOf throwing mid-render.
        const commissionNeeded = isHundredths(selectedPost.price_c) && selectedPost.price_c >= 0 ? selectedPost.price_c + feeOf(selectedPost.price_c) : NaN;

        // A pinned deal (Your deals' View deal, a deal_open refusal) counts only on ITS listing: carried to the next listing
        // opened, it hid Accept there and could put Release (of this deal) on someone else's held listing.
        // Only while its Beans are held: a finished pin gives way to the listing's live deal, and so does a request, which the
        // listing's own read shows (Withdraw for one who asked; a pinned request hid that box, as on the phone). Accept stays
        // away while the member has a request of their own here all the same: the take-up below asks core's canTakeUp.
        const pinnedTx = selectedTxId ? myTransactions.find(t => t.id === selectedTxId && t.postId === selectedPost.id
            && t.status === 'pending') : undefined;
        // A finished one: the page says what became of it, as the phone does for an alert's deal (listingDealLines.finished).
        // A short standing deal's row is the period last settled, but the deal runs on: core says nothing of it (its panel does).
        const pinnedDone = !pinnedTx && selectedTxId ? myTransactions.find(t => t.id === selectedTxId && t.postId === selectedPost.id) : undefined;
        const pinnedOver = pinnedDone ? listingDealLines.finished(pinnedDone) : null;
        const activeTx = pinnedTx
            ?? myTransactions.find(t => t.postId === selectedPost.id && t.status === 'pending' && (!isOwnPost ? (t.buyerPublicKey === identity?.publicKey || t.sellerPublicKey === identity?.publicKey) : true));
            
        // --- Escrow Roles ---
        const isAcceptedByMe = activeTx 
            ? (activeTx.buyerPublicKey === identity?.publicKey || activeTx.sellerPublicKey === identity?.publicKey) && !isOwnPost
            : (identity?.publicKey === (selectedPost as any).acceptedBy);
        const isPayer = activeTx
            ? activeTx.buyerPublicKey === identity?.publicKey
            : ((selectedPost.type === 'offer' && isAcceptedByMe) || (selectedPost.type === 'need' && isOwnPost));
        const isPayee = activeTx
            ? activeTx.sellerPublicKey === identity?.publicKey
            : ((selectedPost.type === 'offer' && isOwnPost) || (selectedPost.type === 'need' && isAcceptedByMe));
        const targetPeerCallsign = activeTx
            ? (isPayer ? activeTx.sellerCallsign || t('Peer') : activeTx.buyerCallsign || t('Peer'))
            : (isOwnPost ? ((selectedPost as any).acceptedByCallsign || t('Peer')) : selectedPost.authorCallsign);
        // The edit form's type toggle, in the member's language (its loop names its own `t`).
        const editTypeLabel = { offer: t('🟢 Offer'), need: t('🟠 Need') };

        // Every deal on this listing the reader stands on (DESIGN-deals-fable §3.2, slice S4), by core's one rule, as on the
        // phone: its own people (its author, or a keeper of the enterprise that wrote it) see a row for each deal under way,
        // the one a door named first; anyone else sees their own deal, or nothing of anyone else's.
        const me = identity?.publicKey || '';
        const deals = listingDeals(keptDeals.length > 0 ? [...myTransactions, ...keptDeals] : myTransactions,
            { id: selectedPost.id, authorPublicKey: selectedPost.authorPublicKey, type: selectedPost.type, status: selectedPost.status }, me, keeperOf);
        const ownRows = deals.own ? [...deals.held].sort((a, b) => Number(b.tx.id === selectedTxId) - Number(a.tx.id === selectedTxId)) : [];
        // Units priced by quantity (`hourly`, `daily`, `weekly`, `monthly`, `yearly`, and `per_kg`, whose quantity is the weight in
        // kilos) ask for one; `fixed` and `each` pay what is held.
        const asksTime = priceUnitTakesQuantity(selectedPost.priceType);
        // The buyer's "How many would you like?" (DESIGN-per-item-price-fable.md §2.2, slice P3): core's box, the phone's too; null for
        // any listing not priced each, which keeps its own confirm. Its Confirm sends exactly the total it shows.
        const eachTakeUp = selectedPost.type === 'offer' && !selectedPost.lendable ? itemTakeUpBox(selectedPost, eachState, selectedPost.authorCallsign) : null;
        // The price box's stock line: its own people also read how many the deals under way hold, "17 left · 3 held for buyers" (§2.3).
        const eachStock = deals.own ? itemSellerStock(selectedPost, ownRows.map((m) => m.tx)) : null;
        // The edit's units: Each (right after Total) on an Offer once the node says it takes them up, and for a listing already
        // priced each, so an edit never takes its unit away. Lendable offers keep lendable units only (fixed, daily, weekly).
        const isEditLendable = Boolean(selectedPost.lendable);
        const baseEditUnits = priceUnitsOffered(communityInfo?.features, editType, selectedPost.priceType);
        const editUnits = isEditLendable ? baseEditUnits.filter((u) => u === 'fixed' || u === 'daily' || u === 'weekly') : baseEditUnits;
        const editUnit: typeof editPriceType = editUnits.includes(editPriceType) ? editPriceType : 'fixed';
        const editEach = !priceMarked && editUnit === 'each';
        // The node freezes price & unit while any non-standing deal on the listing is requested or held (engine/posts.ts assertPriceNotFrozen).
        const hasOpenNonStandingDeal = ownRows.some((m) => !m.tx.standingId)
            || requests.some((r) => (r.status === 'requested' || r.status === 'pending') && !r.standingId);
        const editOpenMembership = hostLetsInDefault(communityInfo?.features as { openMembership?: boolean } | undefined);
        const editScope = (selectedPost as any).audience_scope ?? selectedPost.audienceScope ?? 'public';
        const isEditGroupPost = editScope === 'group' || Boolean((selectedPost as any).target_group_id ?? selectedPost.targetGroupId);
        const isEditPublicLocal = editScope === 'public' && !isRemotePost && !isEditGroupPost && !((selectedPost as any).target_pubkey ?? (selectedPost as any).targetPubkey);
        /** What the node held of this listing when the form opened: the count the save is made against, and a stored price for all. */
        const editStoredItems = selectedPost.priceType === 'each' && editItemStored
            ? { wasEach: true, unitsLeft: editItemStored.unitsLeft, lot: editItemStored.lot }
            : { wasEach: false, unitsLeft: null, lot: null };
        // The reader's own request, by core's one rule (dealMoves), as on the phone: theirs to withdraw, a keeper's too (the node
        // lets a keeper ask for their enterprise's lendable Offer or offer to help with its Need), and never on its own people's
        // list to approve or deny as the enterprise. Every other request stays on that list.
        const requestMoves = (r: MarketplaceTransaction) => dealMoves({ ...r, postAuthorPublicKey: selectedPost.authorPublicKey, postType: selectedPost.type }, me, keeperOf);
        const myRequest = requests.find(r => requestMoves(r)?.withdraw);
        const toAnswer = requests.filter(r => !requestMoves(r)?.withdraw);
        const afterDealStep = () => {
            refresh();
            onRefreshTransactions?.();
            setKeptDealsRead(n => n + 1);
            // The listing as the node has it now, as Approve re-reads it: a one-off's deal released or called off changes its
            // status, and the copy the page opened with would bring back the panel for a deal already finished.
            const id = selectedPost.id;
            getMarketplacePosts({ id })
                .then(rows => { if (rows[0]) setSelectedPost(prev => (prev?.id === id ? rows[0] : prev)); })
                .catch(() => {});
        };
        // Release where the reader pays, as themselves or, a keeper, at the enterprise's own door (routes/treasury.ts).
        const releaseRow = async (m: DealMoves<MarketplaceTransaction>) => {
            if (!identity) return;
            const finalHours = asksTime ? completeHoursValue : undefined;
            setAccepting(true);
            try {
                if (m.asKeeper) await treasuryComplete(m.actingAs, m.tx.id, finalHours);
                else await completeMarketplaceTransaction(m.tx.id, me, finalHours);
                setShowCompleteConfirm(false);
                setReleaseRowId(null);
                afterDealStep();
                // The reader's own trade is theirs to rate; a keeper's is the enterprise's.
                if (!m.asKeeper) {
                    setReviewStars(5);
                    setReviewComment('');
                    setPromptReviewForTx(reviewTargetOf(m.tx, me));
                }
            } catch (e: any) {
                if (!giftSheetFor(e)) setError(e.message || t('Failed to complete transaction'));
            } finally {
                setAccepting(false);
            }
        };
        const cancelRow = async (m: DealMoves<MarketplaceTransaction>) => {
            if (!identity || !confirm(t('Cancel this transaction and return the post to the market?'))) return;
            setAccepting(true);
            try {
                await cancelMarketplaceTransaction(m.tx.id, me);
                afterDealStep();
            } catch (e: any) {
                setError(e.message || t('Failed to cancel transaction'));
            } finally {
                setAccepting(false);
            }
        };
        // A deal's other side, from its row (design §3.2 keeps Message beside the deal's buttons; a recurring listing has one each).
        const messageRow = async (peer: string) => {
            if (!identity) return;
            setMessaging(true);
            try {
                const result = await createConversationApi('dm', [identity.publicKey, peer], identity.publicKey, undefined, selectedPost.id);
                chatAboutDrafts.set(result.conversation.id, aboutOfPost(selectedPost));
                if (onNavigate) onNavigate('messages', result.conversation.id);
            } catch (e: any) {
                setError(nodeRefusal(e)?.message ?? (e.message || t('Failed to start conversation')));
            } finally {
                setMessaging(false);
            }
        };
        // A standing deal (DESIGN-standing-deals-fable §2.2, §4; Marty, 9 Nov: the price unit decides it): a listing priced per
        // week or per month is taken up as one, the payer signing its authorisation. Hourly, daily and fixed stay one-off, and so
        // does a free one (0 Beans: nothing to hold each period), by core's one rule, as on the phone.
        const standingUnit = standingUnitForListing(selectedPost.priceType, selectedPost.price_c);
        const standingOffer = !!standingUnit && selectedPost.type === 'offer' && !selectedPost.lendable;
        const standingNeed = !!standingUnit && selectedPost.type === 'need';
        // A standing deal running on it shows its panel: nothing of it is held, so it is never a deal to release.
        const standingRunning = deals.standing.length > 0;
        const standingStep = async (step: () => Promise<unknown>) => {
            setAccepting(true);
            try {
                await step();
                afterDealStep();
            } catch (e: any) {
                setError(nodeRefusal(e)?.message ?? (e.message || t('Try again')));
            } finally {
                setAccepting(false);
            }
        };
        // A short week (DESIGN-getting-paid-fable §3.1): the panel's lowering, ask, answer or take-back, as on the phone. A
        // refusal goes back to the panel in words, which shows it on its sheet and changes nothing; a yes reads the deal again.
        const lowerStep = async (step: StandingLowerStep) => {
            try {
                if (step.move === 'lower') await lowerStandingPeriod(step.standingId, step.changeId, step.periodNo, step.beans_c);
                else if (step.move === 'answer') await answerStandingAsk(step.standingId, step.changeId, step.yes);
                else await withdrawStandingAsk(step.standingId, step.changeId);
            } catch (e: any) {
                throw new Error(nodeRefusal(e)?.message ?? (e?.message || t('Try again')));
            }
            afterDealStep();
        };
        // Agree (§2.2, §6): the payer's app signs the authorisation (core builds the text and its bytes) and sends it with the
        // accept (an Offer) or the approval (a Need's author, paying the helper the request names).
        const takeUpStanding = async (choice: StandingChoice, payee: string, approveTxId?: string) => {
            if (!identity || !standingUnit) return;
            setAccepting(true);
            try {
                const standing = await signStandingStart(standingFieldsFor({
                    listingId: selectedPost.id, payee, beansPerPeriod_c: selectedPost.price_c, unit: standingUnit,
                    maxPeriods: choice.periods, startsAt: choice.startsAt,
                }));
                if (approveTxId) await approveMarketplaceRequest(approveTxId, identity.publicKey, standing);
                else await acceptMarketplacePost(selectedPost.id, identity.publicKey, undefined, standing);
                setShowAcceptConfirm(false);
                setApprovingStanding(null);
                if (approveTxId) setRequests(prev => prev.filter(r => r.id !== approveTxId));
                else handleMessageAuthor();
                afterDealStep();
            } catch (err) {
                const open = openDealIn(err);
                if (open) {
                    alert(t('You already have a deal under way on this. Finish or cancel it first.'));
                    setShowAcceptConfirm(false);
                    if (open.transactionId) setSelectedTxId(open.transactionId);
                    afterDealStep();
                } else {
                    if (!giftSheetFor(err)) alert(explainTradeError(err));
                }
            } finally {
                setAccepting(false);
            }
        };
        // Confirm in the per-item box (§2.2): exactly the number, the way and the total it showed (core itemTakeUpBox's send). When
        // the listing has moved on since (a count, the price for all, a price), the node holds nothing and says why: the sentence
        // goes in the box and the listing is read again, so the member chooses on it as it is now. Never a different amount.
        const takeUpEach = async (send: { hours: number; itemOption: 'each' | 'lot'; expect_c: number } | null) => {
            if (!identity || !send || accepting || authorEnterpriseInactive) return;
            setAccepting(true);
            setEachRefusal(null);
            try {
                await acceptMarketplacePost(selectedPost.id, identity.publicKey, send.hours, undefined, { itemOption: send.itemOption, expect_c: send.expect_c });
                setShowAcceptConfirm(false);
                handleMessageAuthor();
                afterDealStep();
            } catch (err) {
                const refused = itemTakeUpRefusalIn(err);
                const open = refused ? null : openDealIn(err);
                if (refused) {
                    setEachRefusal(refused.text);
                    const id = selectedPost.id;
                    await getMarketplacePosts({ id })
                        .then(rows => { if (rows[0]) setSelectedPost(prev => (prev?.id === id ? rows[0] : prev)); })
                        .catch(() => {});
                    refresh();
                } else if (open) {
                    alert(t('You already have a deal under way on this. Finish or cancel it first.'));
                    setShowAcceptConfirm(false);
                    if (open.transactionId) setSelectedTxId(open.transactionId);
                    afterDealStep();
                } else {
                    if (!giftSheetFor(err)) alert(explainTradeError(err));
                }
            } finally {
                setAccepting(false);
            }
        };
        // A take-up for an enterprise refused because the listing moved on: read it again, so the keeper chooses on it as it is now.
        const readListingAgain = () => {
            const id = selectedPost.id;
            getMarketplacePosts({ id })
                .then(rows => { if (rows[0]) setSelectedPost(prev => (prev?.id === id ? rows[0] : prev)); })
                .catch(() => {});
            refresh();
        };
        // Pay now asks what the member's own take-up asks before its box opens: a name and a photo.
        const payNowGate = async () => {
            const status = await getProfileStatus(identity);
            if (!status.complete) { setProfileGateMsg(profileGateSentence(status)); return false; }
            return true;
        };
        // The node answered a Pay now: paid, or held with the node's words saying where (Your deals; the listing shows it too).
        const afterPayNow = (answer: TakeUpAnswer) => {
            afterDealStep();
            if (answer.released) { alert(t('Payment released successfully!')); return; }
            alert(answer.held ?? t(PAY_NOW_WORDS.held));
        };
        // The node answered a take-up for an enterprise: paid, or held with where to find it (the enterprise's page, its deals).
        const afterTakeUp = (b: TakeUpButton, answer: TakeUpAnswer) => {
            readListingAgain();
            if (answer.released) { alert(t('Payment released successfully!')); return; }
            alert(answer.held ?? '');
            onNavigate?.('enterprise', b.enterprise);
        };
        const renderOwnDeal = (m: DealMoves<MarketplaceTransaction>) => {
            const tx = m.tx;
            const payer = tx.buyerPublicKey === m.actingAs;
            const otherName = (payer ? tx.sellerCallsign : tx.buyerCallsign) || t('Peer');
            const otherKey = payer ? tx.sellerPublicKey : tx.buyerPublicKey;
            const confirming = showCompleteConfirm && releaseRowId === tx.id;
            return (
                <div
                    key={tx.id}
                    data-testid={`deal-row-${tx.id}`}
                    className={`bg-white dark:bg-nature-900 border rounded-lg p-3 shadow-sm flex flex-col gap-2 ${tx.id === selectedTxId ? 'border-emerald-400 dark:border-emerald-600' : 'border-nature-200 dark:border-nature-800'}`}
                >
                    <p className="text-sm font-bold text-nature-900 dark:text-white break-words">
                        {/* A per-item deal says how many (§2.3): "Dana · 3 for 900 Beans held · since 11 Nov". */}
                        {itemDealRow(tx, otherName, formatDate(new Date(tx.createdAt), 'day-month'))
                            ?? listingDealLines.heldRow(otherName, tx.amount_c, formatDate(new Date(tx.createdAt), 'day-month'))}
                    </p>
                    {!m.release && (
                        <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                            {t('⏳ Pending Release by {name}', { name: otherName })}
                        </p>
                    )}
                    {m.release && (confirming ? (
                        <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-lg p-3">
                            {asksTime && (
                                <label className="block text-xs font-bold text-emerald-700 dark:text-emerald-500 mb-2 uppercase tracking-wider">
                                    {actualWorkedLabel(selectedPost.priceType)}
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        value={completeHours}
                                        onChange={(e) => setCompleteHours(e.target.value)}
                                        className="mt-1 w-full bg-white dark:bg-nature-900 border border-emerald-200 dark:border-emerald-800 rounded-lg px-3 py-2 text-nature-900 dark:text-white font-mono text-center"
                                    />
                                </label>
                            )}
                            {/* What Release moves on this deal, at its own rate for the time typed, and to whom (the panel's line). */}
                            <p data-testid={`release-line-${tx.id}`} className="text-center mb-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 bg-white dark:bg-nature-900 py-2 rounded-lg border border-emerald-100 dark:border-emerald-900 break-words">
                                {releaseLine(tx, selectedPost, asksTime ? completeHoursRead : null, otherName)}
                            </p>
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={() => { setShowCompleteConfirm(false); setReleaseRowId(null); }}
                                    disabled={accepting}
                                    className="flex-1 py-2 rounded-lg border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 font-bold text-sm"
                                >
                                    {t('Cancel')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => releaseRow(m)}
                                    disabled={accepting || (asksTime && !(completeHoursValue > 0))}
                                    className="flex-1 py-2 rounded-lg font-bold text-bp-commit-on text-sm bg-bp-commit-fill hover:bg-bp-commit-hover disabled:opacity-60"
                                >
                                    {accepting ? t('Processing...') : t('Release Beans')}
                                </button>
                            </div>
                        </div>
                    ) : (
                        <button
                            type="button"
                            onClick={() => {
                                setReleaseRowId(tx.id);
                                setShowCompleteConfirm(true);
                                if (asksTime) setCompleteHours(tx.hours ? formatNumber(tx.hours) : '1');
                            }}
                            disabled={accepting}
                            className="w-full py-2.5 rounded-lg font-bold text-bp-commit-on text-sm bg-bp-commit-fill hover:bg-bp-commit-hover disabled:opacity-60"
                        >
                            {t('✅ Release Beans')}
                        </button>
                    ))}
                    {m.cancelHold && (
                        <button
                            type="button"
                            onClick={() => cancelRow(m)}
                            disabled={accepting}
                            className="w-full py-2 rounded-lg border border-red-300 text-red-600 dark:text-red-300 font-bold text-sm hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                            {t('❌ Cancel Hold')}
                        </button>
                    )}
                    {!!otherKey && otherKey !== me && (
                        <button
                            type="button"
                            onClick={() => messageRow(otherKey)}
                            disabled={messaging}
                            className="w-full py-2 rounded-lg font-bold text-white text-sm bg-nature-800 hover:bg-nature-900 disabled:opacity-60"
                        >
                            <span aria-hidden="true">💬</span> {t('Message {name}', { name: otherName })}
                        </button>
                    )}
                </div>
            );
        };

        // The photos with something in them; the lightbox opens each whole (the same 800 px photo, nothing stored).
        const photos = (selectedPost.photos ?? []).filter(photo => typeof photo === 'string' && photo.trim() !== '');
        const hasPhoto = photos.length > 0;
        const isPinned = pinLive(selectedPost as any);
        const openPhoto = (i: number, trigger: HTMLElement) =>
            setLightboxState({ isOpen: true, photos, initialIndex: i, title: selectedPost.title, triggerElement: trigger });
        const photoLabel = (i: number) => t('View enlarged photo {n} of {total}: {title}', { n: i + 1, total: photos.length, title: selectedPost.title });

        // The listing's page on the event page's frame (DESIGN-detail-pages-fable.md §2.1, as DESIGN-detail-pages-frame-fable.md
        // §1.7 and §3 amend it; slice DW3): no outer card, the column is the page, and its boxes are the card family's
        // (components/market-card-shell.ts). Top to bottom, as the phone's page: the chips and how long ago, the notices, the
        // title, the terms box, the action (the whole deal area as one block: what became of a named deal, a deal under way, the
        // requests, the take-up, the rating, the author's own tools), the photo (4:3; the category's tile without one), the quiet
        // row (Message, Share), the description and the tags, Posted by, the author's show-on-global row, a convenor's box, and
        // Report. The take-up comes before the photo, so it is on the first screen at 320 px and 130% text.
        // DOM order is the phone's: words, price, action, photos. No order-*, so focus follows the screen there. Wide screens place
        // the columns (from 768 px, the event page's layout): the photos left, spanning the three rows, and the head, the action
        // and the rest right, one row each, so Tab reads the right column's chips, title, terms and take-up before the photos.
        return (
            <div className="p-4 sm:p-6 w-full max-w-3xl mx-auto pb-24" style={{ paddingBottom: 'calc(var(--bottom-nav-offset) + 4rem)' }}>
                {/* Back Button */}
                <button
                    onClick={() => {
                        setSelectedPost(null);
                        setSelectedTxId(null);
                        setEditMode(false);
                        setEditPhotos([]);
                        backOut?.onBack();
                    }}
                    className="mb-4 min-h-[48px] flex items-center gap-2 text-nature-500 hover:text-nature-700 dark:hover:text-nature-400 font-bold transition-colors cursor-pointer"
                >
                    <span className="text-xl leading-none">←</span> {backLabel}
                </button>
                <PostPinDetail
                    post={selectedPost}
                    identity={identity}
                    isOwnerOrAdmin={isOwnerOrAdmin}
                    featuresPins={featuresPins}
                    onPostUpdated={(p) => { setSelectedPost(p); refresh().catch(() => {}); }}
                />

                <div
                    data-testid="listing-detail"
                    className={`w-full min-w-0 flex flex-col gap-3 ${hasPhoto ? 'md:grid md:grid-cols-2 md:grid-rows-[auto_auto_1fr] md:gap-x-6 md:gap-y-3 md:items-start' : ''}`}
                >
                    {/* 1 to 6: the chips and how long ago, the notices, the title, the terms. */}
                    <div data-testid="listing-head" className={`flex flex-col gap-2 min-w-0 ${hasPhoto ? 'md:col-start-2 md:row-start-1' : ''}`}>
                        {/* The list card's chips, in its order (type · PINNED · category · RECURRING · CASH TOO · PAUSED), and "3d ago" at the row's end. */}
                        <div data-testid="listing-chips" className="flex flex-wrap items-center gap-1 min-w-0">
                            <span data-testid="listing-type-chip" className={chip(selectedPost.type === 'offer' ? 'offer' : 'need')}>{upperCase(typeWords(selectedPost.type))}</span>
                            {isPinned && <span data-testid="listing-pinned-chip" className={chip('pinned')}>{t('📌 PINNED')}</span>}
                            {cat && (
                                <span data-testid="listing-category-chip" className={chip('quiet')}>{cat.emoji} <span>{t(cat.label)}</span></span>
                            )}
                            {selectedPost.repeatable && <span data-testid="listing-recurring-chip" className={chip('quiet')}>{t('↻ RECURRING')}</span>}
                            {selectedPost.cashAlsoNeeded && (
                                <span className={chip('warn')} title={selectedPost.type === 'need' ? t('Cash offered too for fuel or materials — agreed in chat') : t('Cash also needed for fuel or materials — agreed in chat')}>{t('💸 CASH TOO')}</span>
                            )}
                            {selectedPost.status === 'paused' && <span data-testid="listing-paused-chip" className={chip('warn')}>{upperCase(t('⏸ Paused'))}</span>}
                            <span data-testid="listing-ago" className={`ms-auto shrink-0 ${PAGE_TYPE.note} font-semibold ${PAGE_INK.secondary}`}>{ago}</span>
                        </div>

                        {/* Enterprise Season State Banners */}
                        {authorEnterpriseInactive?.paused && authorEnterpriseInactive?.status !== 'winding_up' && authorEnterpriseInactive?.status !== 'completed' && (
                            <div
                                role="alert"
                                aria-live="polite"
                                className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border-2 border-amber-400 dark:border-amber-600 text-amber-950 dark:text-amber-100 text-xs font-semibold flex items-center gap-3 shadow-xs"
                            >
                                <span className="text-2xl" aria-hidden="true">⏸️</span>
                                <div>
                                    <div className="font-bold text-sm text-amber-900 dark:text-amber-100">{t('Enterprise Paused for Season')}</div>
                                    <p className="mt-0.5 text-amber-800 dark:text-amber-200 leading-relaxed font-normal">
                                        <Sentence text={t('This listing belongs to {name}, which is currently paused for the season. Listings cannot be bought right now.')} parts={{ name: <strong>{authorEnterpriseInactive.name}</strong> }} />
                                    </p>
                                </div>
                            </div>
                        )}
                        {authorEnterpriseInactive?.status === 'winding_up' && (
                            <div
                                role="alert"
                                aria-live="polite"
                                className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border-2 border-rose-400 dark:border-rose-600 text-rose-950 dark:text-rose-100 text-xs font-semibold flex items-center gap-3 shadow-xs"
                            >
                                <span className="text-2xl" aria-hidden="true">⏳</span>
                                <div>
                                    <div className="font-bold text-sm text-rose-900 dark:text-rose-100">{t('Enterprise Winding Up')}</div>
                                    <p className="mt-0.5 text-rose-800 dark:text-rose-200 leading-relaxed font-normal">
                                        <Sentence text={t('This listing belongs to {name}, which is winding down. Listings cannot be bought.')} parts={{ name: <strong>{authorEnterpriseInactive.name}</strong> }} />
                                    </p>
                                </div>
                            </div>
                        )}
                        {authorEnterpriseInactive?.status === 'completed' && (
                            <div
                                role="alert"
                                aria-live="polite"
                                className="p-4 rounded-xl bg-stone-100 dark:bg-stone-900 border-2 border-stone-300 dark:border-stone-700 text-stone-900 dark:text-stone-100 text-xs font-semibold flex items-center gap-3 shadow-xs"
                            >
                                <span className="text-2xl" aria-hidden="true">🏁</span>
                                <div>
                                    <div className="font-bold text-sm">{t('Enterprise Closed')}</div>
                                    <p className="mt-0.5 text-stone-600 dark:text-stone-400 leading-relaxed font-normal">
                                        <Sentence text={t('This listing belongs to {name}, which has closed permanently.')} parts={{ name: <strong>{authorEnterpriseInactive.name}</strong> }} />
                                    </p>
                                </div>
                            </div>
                        )}

                        {/* Who can see it: with the notices, before the title, where the phone's page draws its group banner. */}
                        {(selectedPost.audienceScope === 'group' || !!selectedPost.targetGroupId) && (
                            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border-2 border-emerald-500 flex items-center gap-2.5 text-xs text-emerald-900 dark:text-emerald-200 font-bold">
                                <span className="text-base">🔒</span>
                                <span>{selectedPost.targetGroupName ? t('Only {group} can see this', { group: selectedPost.targetGroupName }) : t('Only group members can see this')}</span>
                            </div>
                        )}

                        <h2 dir="auto" className={`m-0 ${PAGE_TYPE.listingTitle} text-nature-950 dark:text-white break-words`}>
                            {selectedPost.title}
                        </h2>
                        {selectedPost.status === 'completed' && (
                            <p className={`m-0 text-sm font-semibold ${PAGE_INK.secondary}`}>
                                {selectedPost.type === 'need' ? t('This need has been met.') : t('This offer is finished.')}
                            </p>
                        )}

                        {/* 6. The terms box, on the shell: the label in small capitals, then the value, left-aligned, in the page's own
                            font. Where Beans live in a local community: what it asks in return, and the line that says where. */}
                        {priceMarked && (
                            <div className={`mt-1 ${PAGE_BOX}`} data-testid="listing-in-return">
                                <p className={BOX_LABEL.muted}>{t('In return')}</p>
                                {/* lib/visitor-lobby.ts NO_BEANS_TERMS_TEXT's words, and the phone's key (utils/market-global.ts). */}
                                <p className={`m-0 mb-2 ${PAGE_TYPE.termsValue} text-nature-950 dark:text-white break-words`}>{t('Free, a swap, or ask')}</p>
                                <LocalCommunityLine feature="beans" text={t(LOCAL_COMMUNITY_LINES.price)} {...markWays} />
                            </div>
                        )}
                        {!priceMarked && (
                            <div className={`mt-1 ${PAGE_BOX}`} data-testid="listing-price">
                                {/* A listing priced at 0 reads Free (core listing-price.ts, as on every card): a Need says "Free help wanted", and
                                    its label is "Price", not "Willing to pay" over a figure that pays nothing. The words are the figure: no Beans
                                    sign, no unit, and a screen reader reads "Free", not "0 B". */}
                                <p className={BOX_LABEL.muted}>
                                    {freePriceLabel(selectedPost.price_c, selectedPost.type) ?? (selectedPost.type === 'offer' ? t('Asking Price') : t('Willing to Pay'))}
                                </p>
                                <div className={`flex flex-row flex-wrap items-center gap-x-1 min-w-0 ${PAGE_TYPE.price} text-nature-950 dark:text-white`}>
                                    {freePriceWords(selectedPost.price_c, selectedPost.type, 'box') ?? (perItemCard(selectedPost) ? <BeansText text={perItemCard(selectedPost)!.price!} px={20} /> : (<>
                                        <span>{formatHundredths(selectedPost.price_c)}</span>
                                        <span className={`inline-flex items-center shrink-0 ${PAGE_TYPE.priceUnit} ${PAGE_INK.secondary}`}>
                                            <img src="/assets/bean.png" style={{ width: '20px', height: '20px', marginRight: '2px', flexShrink: 0 }} alt={t('B', undefined, 'the Beans sign')} />
                                            {priceUnitSuffix(selectedPost.priceType)}
                                        </span>
                                    </>))}
                                </div>
                                {/* An Offer priced for each one (DESIGN-per-item-price-fable.md §2.2): how many are left, then the price
                                    for all of them while it is on offer. The hours it comes to is for a price of a person's time, so an item
                                    price does not carry it. */}
                                {perItemCard(selectedPost) && (
                                    <>
                                        <p data-testid="listing-each-stock" className={`m-0 mt-1 ${PAGE_TYPE.note} ${PAGE_INK.secondary}`}>{eachStock ?? perItemCard(selectedPost)!.stock}</p>
                                        {perItemCard(selectedPost)!.boxLot && (
                                            <p data-testid="listing-each-lot" className={`m-0 mt-0.5 ${PAGE_TYPE.note} ${PAGE_INK.secondary}`}>{perItemCard(selectedPost)!.boxLot}</p>
                                        )}
                                    </>
                                )}
                                {selectedPost.price_c > 0 && !perItemCard(selectedPost) && (
                                    <p className={`m-0 mt-1 ${PAGE_TYPE.note} ${PAGE_INK.secondary}`}>
                                        {t('≈ {n} hrs', { n: formatNumber(selectedPost.price_c / 4000, 1) })}
                                    </p>
                                )}
                            </div>
                        )}
                    </div>

                    {/*
                      * 7. The action: the deal area as one block, moved whole from the foot of the page (nothing in it added or
                      * taken away; its blocks keep their own lines). Before the photo, its own row in the grid; its first block's
                      * own top margin gives way to the 12 above it, and its 4 below makes 16 to the photo on a phone.
                      */}
                    <div data-testid="listing-action" className={`flex flex-col min-w-0 mb-1 [&>*:first-child]:mt-0 ${hasPhoto ? 'md:col-start-2 md:row-start-2' : ''}`}>

                 {/* The deal a door named, when it is over by now: what became of it, above the listing as it stands for the reader.
                     Not once the reader has taken the listing up again (a deal of their own held or asked for: no take-up left,
                     and not its own people): that deal's box is the page, as on the phone. */}
                 {pinnedOver && (deals.own || deals.canTakeUp) && (
                     <p data-testid="pinned-deal-over" className="mt-4 text-sm font-semibold text-center text-nature-600 dark:text-nature-400">{pinnedOver}</p>
                 )}

                 {/* A standing deal running on it, one panel for each the reader stands on (design §3): Stop and Message. */}
                 {deals.standing.map(m => {
                     const other = m.tx.buyerPublicKey === m.actingAs ? m.tx.sellerPublicKey : m.tx.buyerPublicKey;
                     const otherName = (m.tx.buyerPublicKey === m.actingAs ? m.tx.sellerCallsign : m.tx.buyerCallsign) || t('Peer');
                     return (
                         <StandingPanel key={m.tx.id} tx={m.tx} actingAs={m.actingAs} busy={accepting}
                             onStop={() => standingStep(() => stopStandingDeal(m.tx.standingId!))}
                             onLower={lowerStep}
                             onMessage={m.asKeeper ? undefined : () => messageRow(other)}
                             messageLabel={t('Message {name}', { name: otherName })} />
                     );
                 })}

                 {/* 1. Pending Trust Hold State (Applies to both Payer and Payee) */}
                 {ownRows.length === 0 && !standingRunning && (selectedPost.status === 'pending' || activeTx?.status === 'pending') && (isPayer || isPayee) && (
                     <div className="flex flex-col gap-2 mt-4">
                         {isPayer ? (
                             <>
                                 {/* The taker's line (design §3.2): never the author's (on a Need the author pays), and only with the
                                     deal's own date, never the post's while the deals are still loading. */}
                                 {!isOwnPost && activeTx?.createdAt && (
                                     <p data-testid="taker-line" className="text-emerald-600 dark:text-emerald-400 text-sm font-bold text-center mb-1">
                                         {/* A per-item deal says how many it is for (§2.3): "✅ You took up 3 on 11 Nov · 900 Beans held in trust". */}
                                         {itemDealTakenLine(activeTx, formatDate(new Date(activeTx.createdAt), 'day-month'))
                                             ?? t('✅ You took this up on {date} · {n} Beans held in trust', {
                                                 date: formatDate(new Date(activeTx.createdAt), 'day-month'),
                                                 n: formatHundredths(activeTx.amount_c ?? selectedPost.price_c),
                                             })}
                                     </p>
                                 )}
                                 <p className="text-xs text-nature-500 text-center mb-2 px-4 shadow-sm">
                                     {t("Release the Beans when it's done.")}
                                 </p>
                                 {selectedPost.type === 'offer' && !!selectedPost.repeatable && (
                                     <p className="text-xs text-nature-500 text-center -mt-1 mb-2 px-4">
                                         {t('You can take it up again once this one is done.')}
                                     </p>
                                 )}

                                 {showCompleteConfirm ? (
                                     <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-xl p-4 shadow-inner mt-2">
                                         <p className="font-bold text-emerald-900 dark:text-emerald-400 mb-2 text-center text-sm">
                                             {t('Finalize Transaction')}
                                         </p>

                                         {asksTime && (
                                             <div className="mb-3">
                                                 <label className="block text-xs font-bold text-emerald-700 dark:text-emerald-500 mb-1 uppercase tracking-wider">
                                                     {actualWorkedLabel(selectedPost.priceType)}
                                                 </label>
                                                 {/* Text, not type="number": a number box reads "2,5" by the browser's language, not the member's (#2202). */}
                                                 <input
                                                     type="text"
                                                     inputMode="decimal"
                                                     value={completeHours}
                                                     onChange={(e) => setCompleteHours(e.target.value)}
                                                     placeholder={t('e.g. {amount}', { amount: 2.5 })}
                                                     className="w-full bg-white dark:bg-nature-900 border border-emerald-200 dark:border-emerald-800 rounded-lg px-3 py-2 text-nature-900 dark:text-white font-mono text-center focus:ring-2 focus:ring-emerald-400 focus:outline-none"
                                                 />
                                             </div>
                                         )}
                                         
                                         <div className="text-center mb-4 text-xs font-bold text-emerald-800 dark:text-emerald-300 bg-white dark:bg-nature-900 py-2.5 rounded-lg border border-emerald-100 dark:border-emerald-900 shadow-sm">
                                             {/* The deal's own rate, as each row's confirm and the node work it out; the listing's price while it loads. */}
                                             {releaseLine(activeTx ?? { amount_c: selectedPost.price_c, hours: 1 }, selectedPost,
                                                 asksTime ? completeHoursRead : null, targetPeerCallsign)}
                                         </div>
                                         
                                         <div className="flex gap-2">
                                             <button
                                                 onClick={() => setShowCompleteConfirm(false)}
                                                 disabled={accepting}
                                                 className="flex-1 py-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors text-sm"
                                             >
                                                 {t('Cancel')}
                                             </button>
                                             <button
                                                 onClick={async () => {
                                                     const txToComplete = activeTx?.id || selectedPost.pendingTransactionId;
                                                     if (!identity || !txToComplete) return;
                                                     setAccepting(true);
                                                     try {
                                                         const isVariable = asksTime;
                                                         const finalHours = isVariable ? completeHoursValue : undefined;
                                                         const txId = txToComplete;
                                                         const targetPubkey = isPayer ? (activeTx?.sellerPublicKey || (selectedPost as any).acceptedBy!) : (activeTx?.buyerPublicKey || selectedPost.authorPublicKey);
                                                         const targetCallsign = targetPeerCallsign;
                                                         const isOffer = selectedPost.type === 'offer';
                                                         const targetIsSeller = targetPubkey === selectedPost.authorPublicKey;
                                                         const targetRole = targetIsSeller ? (isOffer ? 'provider' : 'receiver') : (isOffer ? 'receiver' : 'provider');

                                                         await completeMarketplaceTransaction(txId, identity.publicKey, finalHours);
                                                         
                                                         setSelectedPost(null);
                                                         setSelectedTxId(null);
                                                         setShowCompleteConfirm(false);
                                                         refresh();
                                                         onRefreshTransactions?.();

                                                         // Trigger Review Modal immediately
                                                         setReviewStars(5);
                                                         setReviewComment('');
                                                         setPromptReviewForTx({ txId, targetPubkey, targetCallsign, targetRole });

                                                     } catch (e: any) {
                                                         if (!giftSheetFor(e)) setError(e.message || t('Failed to complete transaction'));
                                                     } finally {
                                                         setAccepting(false);
                                                     }
                                                 }}
                                                 disabled={accepting || (asksTime && (!completeHours || !(completeHoursValue > 0)))}
                                                 className={`flex-1 py-2.5 rounded-lg font-bold text-bp-commit-on text-sm transition-all shadow-sm ${
                                                     accepting 
                                                         ? 'bg-bp-commit-fill cursor-not-allowed opacity-60' 
                                                         : 'bg-bp-commit-fill hover:bg-bp-commit-hover'
                                                 }`}
                                             >
                                                 {accepting ? t('Processing...') : t('Release Beans')}
                                             </button>
                                         </div>
                                     </div>
                                 ) : (
                                     <button
                                         onClick={() => {
                                             setShowCompleteConfirm(true);
                                             // The time the deal was struck for, as each row and the phone open it.
                                             if (asksTime && !completeHours) {
                                                 setCompleteHours(activeTx?.hours ? formatNumber(activeTx.hours) : '1');
                                             }
                                         }}
                                         disabled={accepting}
                                         className={`w-full py-3.5 rounded-xl font-bold text-bp-commit-on text-[15px] transition-all shadow-md ${
                                             accepting ? 'bg-bp-commit-fill cursor-not-allowed opacity-60' : 'bg-bp-commit-fill hover:bg-bp-commit-hover'
                                         }`}
                                     >
                                         {accepting ? t('Processing...') : t('✅ Release Beans')}
                                     </button>
                                 )}
                             </>
                         ) : (
                             <>
                                 {/* The helper's line (design §3.2): the Beans are held for them, with the deal's own amount (none on a free Need). */}
                                 {!isOwnPost && activeTx && (
                                     <p className="text-emerald-700 dark:text-emerald-400 text-sm font-bold text-center mt-2">
                                         {listingDealLines.helping(activeTx.amount_c)}
                                     </p>
                                 )}
                                 <p className="text-amber-700 dark:text-amber-400 text-sm font-semibold text-center mt-2 mb-2">
                                     {t('⏳ Pending Release by {name}', { name: targetPeerCallsign })}
                                 </p>
                                 <p className="text-xs text-nature-500 text-center mb-2 px-4 shadow-sm">
                                     <Sentence
                                         text={t('You are the Payee. Fulfill the terms exactly as agreed, and the Payer will release your credits (you will receive net amount minus 1.5% transaction fee {owned}).')}
                                         parts={{ owned: <span className="text-emerald-600 dark:text-emerald-500 font-bold">{t('(100% community owned)')}</span> }}
                                     />
                                 </p>
                             </>
                         )}
                         
                         <button
                             onClick={async () => {
                                 const txToCancel = activeTx?.id || selectedPost.pendingTransactionId;
                                 if (!identity || !txToCancel) return;
                                 if (!confirm(t('Cancel this transaction and return the post to the market?'))) return;
                                 setAccepting(true);
                                 try {
                                     await cancelMarketplaceTransaction(txToCancel, identity.publicKey);
                                     setSelectedPost(null);
                                     setSelectedTxId(null);
                                     refresh();
                                     onRefreshTransactions?.();
                                 } catch (e: any) {
                                     setError(e.message || t('Failed to cancel transaction'));
                                 } finally {
                                     setAccepting(false);
                                 }
                             }}
                             disabled={accepting}
                             className={`w-full py-3 mt-2 rounded-xl border font-bold text-sm transition-colors ${
                                 accepting ? 'border-red-200 text-red-300 cursor-not-allowed' : 'border-red-300 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 dark:hover:text-red-300'
                             }`}
                         >
                             {t('❌ Cancel Hold')}
                         </button>
                         <button
                             type="button"
                             onClick={() => {
                                 setDealsInitialTab('pending');
                                 setShowDealsModal(true);
                             }}
                             className="text-xs text-nature-600 dark:text-nature-400 hover:text-nature-900 dark:hover:text-white font-medium text-center mt-1 py-1 transition-colors"
                         >
                             {t('All your deals ›')}
                         </button>
                     </div>
                 )}

                {/* 1b. Deals under way, for the listing's own people: a row for each (a recurring listing can have several) */}
                {ownRows.length > 0 && (
                    <div className="mt-4 flex flex-col gap-2" data-testid="deals-under-way">
                        <p className="font-bold text-nature-900 dark:text-white text-sm text-center">{listingDealLines.underWay(ownRows.length)}</p>
                        {keptAuthor && (
                            <p className="text-xs text-nature-600 dark:text-nature-400 text-center">{listingDealLines.actingFor(selectedPost.authorCallsign)}</p>
                        )}
                        {ownRows.map(renderOwnDeal)}
                        <button
                            type="button"
                            onClick={() => {
                                setDealsInitialTab('pending');
                                setShowDealsModal(true);
                            }}
                            className="text-xs text-nature-600 dark:text-nature-400 hover:text-nature-900 dark:hover:text-white font-medium text-center mt-1 py-1 transition-colors"
                        >
                            {t('All your deals ›')}
                        </button>
                    </div>
                )}

                {/* 1.5 Pending Requests (For Authors of Needs or Lendable Offers, and the keepers of an enterprise that wrote one) */}
                {deals.own && (selectedPost.type === 'need' || selectedPost.lendable) && selectedPost.status === 'active' && toAnswer.length > 0 && (
                    <div className="mt-4 bg-oat-50 dark:bg-nature-950 border border-amber-200 dark:border-amber-900/50 rounded-xl p-3 shadow-sm">
                        <p className="font-bold text-amber-800 dark:text-amber-500 text-sm mb-2 text-center">
                            {t('✋ Fulfillment Requests ({n})', { n: toAnswer.length })}
                        </p>
                        <div className="flex flex-col gap-2">
                            {toAnswer.map((req: any) => {
                                const isNeed = selectedPost.type === 'need';
                                const requesterKey = isNeed ? req.sellerPublicKey : (req.buyerPublicKey || req.sellerPublicKey);
                                const requesterCallsign = isNeed ? (req.sellerCallsign || req.buyerCallsign) : (req.buyerCallsign || req.sellerCallsign);
                                return (
                                <div key={req.id} className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-lg p-3 flex flex-col shadow-sm">
                                    <div className="flex flex-col mb-3">
                                        <button 
                                            type="button"
                                            onClick={() => { if (onOpenProfile && requesterKey) onOpenProfile(requesterKey); }}
                                            className="font-bold text-nature-900 dark:text-white text-sm text-left hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors flex items-center gap-1"
                                        >
                                            <span className="text-amber-600 dark:text-amber-400">🤝</span> <span className="underline decoration-nature-300 underline-offset-2">{requesterCallsign}</span>
                                        </button>
                                        <span className="text-xs text-amber-500 mt-0.5 font-semibold">
                                            {/* "1 review" for one, "reviews" for more; a language with more forms has them. */}
                                            {req.bidderRating?.count > 0
                                                ? tn(req.bidderRating.count, '★ {average} ({n} review)', '★ {average} ({n} reviews)', { average: formatNumber(req.bidderRating.average, 1) })
                                                : t('☆☆☆☆☆ No ratings yet')}
                                        </span>
                                        <span className="text-xs text-nature-500 dark:text-nature-400 mt-1">
                                            {req.hours ? requestQuantityWords(dealQuantityUnit(selectedPost.priceType, selectedPost.lendable), Boolean(selectedPost.lendable), req.hours) : t('Offered to fulfill')}
                                        </span>
                                    </div>
                                    <div className="flex gap-2">
                                        <button
                                            onClick={async () => {
                                                if (!identity) return;
                                                setAccepting(true);
                                                try {
                                                    // A keeper answers at the enterprise's own door (routes/treasury.ts).
                                                    if (keptAuthor) await treasuryReject(keptAuthor, req.id);
                                                    else await rejectMarketplaceRequest(req.id, identity.publicKey);
                                                    setKeptDealsRead(n => n + 1);
                                                    setRequests(prev => prev.filter(r => r.id !== req.id));
                                                    // This page no longer polls transactions itself,
                                                    // so App's pending-deals badge would otherwise
                                                    // stay stale until its next tick.
                                                    onRefreshTransactions?.();
                                                } catch (e: any) {
                                                    setError(e.message || t('Failed to reject offer'));
                                                } finally {
                                                    setAccepting(false);
                                                }
                                            }}
                                            disabled={accepting}
                                            className="flex-1 py-1.5 rounded-md border border-nature-200 dark:border-nature-700 text-nature-600 dark:text-nature-400 font-bold text-xs hover:bg-red-50 hover:text-red-600 hover:border-red-200 dark:hover:bg-red-900/30 dark:hover:text-red-300 transition-colors"
                                        >
                                            {t('Deny')}
                                        </button>
                                        <button
                                            onClick={async () => {
                                                if (!identity) return;
                                                // A standing Need: its author pays, and agrees to the run on the payer's screen first (§4).
                                                if (standingNeed && !keptAuthor) { setApprovingStanding(req.id); return; }
                                                setAccepting(true);
                                                try {
                                                    if (keptAuthor) await treasuryApprove(keptAuthor, req.id);
                                                    else await approveMarketplaceRequest(req.id, identity.publicKey);
                                                    setKeptDealsRead(n => n + 1);
                                                    const updated = await getMarketplacePosts({ id: selectedPost.id });
                                                    if (updated.length > 0) setSelectedPost(updated[0]);
                                                    refresh();
                                                    onRefreshTransactions?.();
                                                } catch (e: any) {
                                                    if (!giftSheetFor(e)) setError(e.message || t('Failed to approve offer. Check your balance.'));
                                                } finally {
                                                    setAccepting(false);
                                                }
                                            }}
                                            disabled={accepting}
                                            className="flex-1 py-1.5 rounded-md bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on font-bold text-xs shadow-sm transition-colors"
                                        >
                                            {t('Approve & Hold in Trust')}
                                        </button>
                                    </div>
                                    {approvingStanding === req.id && standingUnit && (
                                        <StandingTakeUp unit={standingUnit} beans={selectedPost.price_c} title={selectedPost.title} payeeName={requesterCallsign}
                                            room={selectedPost.authorPublicKey === identity?.publicKey ? spendRoom : null}
                                            busy={accepting} onCancel={() => setApprovingStanding(null)}
                                            onAgree={(choice) => takeUpStanding(choice, req.sellerPublicKey, req.id)} />
                                    )}
                                </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* A one-off listing in someone else's deal (reached by a link); a recurring one the reader has finished (§3.2) */}
                {deals.takenByOther && (
                    <p className="mt-4 text-sm text-center text-nature-600 dark:text-nature-400" data-testid="taken-by-other">{listingDealLines.takenByOther()}</p>
                )}
                {deals.lastDone && selectedPost.status === 'active' && (
                    <div className="mt-4 flex flex-col items-center gap-1" data-testid="had-before">
                        <p className="text-xs text-nature-600 dark:text-nature-400 text-center">
                            {listingDealLines.hadBefore(formatDate(new Date(deals.lastDone.tx.completedAt || deals.lastDone.tx.createdAt), 'day-month'))}
                        </p>
                        {deals.lastDone.step.state === 'done-to-review' && !deals.lastDone.asKeeper && (
                            <button
                                type="button"
                                onClick={() => { setReviewStars(5); setReviewComment(''); setPromptReviewForTx(reviewTargetOf(deals.lastDone!.tx, me)); }}
                                className="text-xs font-bold text-emerald-700 dark:text-emerald-400 underline underline-offset-2 py-1"
                            >
                                {listingDealLines.review()}
                            </button>
                        )}
                    </div>
                )}

                {/* 2. Unaccepted Posts Displayed to Browsers: none where deals are off here (dealsOff, as the phone's escrowOn). */}
                {!dealsOff && (myRequest || deals.canTakeUp) && selectedPost.status === 'active' && !isAcceptedByMe && (
                    <div className="flex flex-col gap-2 mt-3">
                        {(() => {
                            // A lendable Offer is asked for, never taken in one step: the lender says yes first (the node refuses a
                            // one-step accept).
                            const isLoan = selectedPost.type === 'offer' && !!selectedPost.lendable;
                            // The reader's own request (on a loan the borrower's, on a Need the helper's), a keeper's on their
                            // enterprise's listing too: here, with Withdraw, never on its people's list to answer.
                            if (myRequest) {
                                return (
                                    <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-4 shadow-sm text-center">
                                        <span className="text-4xl block mb-2">⏳</span>
                                        <p className="font-bold text-amber-800 dark:text-amber-500 mb-1">
                                            {isLoan ? t('Asked to borrow') : t('Offer Pending Approval')}
                                        </p>
                                        <p className="text-sm font-semibold text-nature-800 dark:text-nature-200 mb-1">
                                            {isLoan ? listingDealLines.askedToBorrow(selectedPost.authorCallsign) : listingDealLines.offeredToHelp(selectedPost.authorCallsign)}
                                        </p>
                                        <p className={`text-xs text-nature-600 dark:text-nature-400 ${!isLoan && myRequest.amount_c > 0 ? 'mb-1' : 'mb-4'}`}>
                                            {isLoan ? t('Nothing is held until the lender says yes.') : t('The author is reviewing your offer to fulfill this need.')}
                                        </p>
                                        {/* The 1.5% fee, now that "I can do this" says the plain thing: it is stated here on the deal, as the phone's request
                                            card says it, and again on the Payee's line once the deal is agreed (cold start N4). */}
                                        {!isLoan && myRequest.amount_c > 0 && (
                                            <p className="text-xs text-nature-600 dark:text-nature-400 mb-4">
                                                <Sentence
                                                    text={t('You have requested to earn {credits} credits ({net} net after 1.5% transaction fee) {owned} for fulfilling this need.', { credits: formatHundredths(myRequest.amount_c), net: formatHundredths(myRequest.amount_c - feeOf(myRequest.amount_c)) })}
                                                    parts={{ owned: <span className="text-emerald-600 dark:text-emerald-400 font-bold">{t('(100% community owned)')}</span> }}
                                                />
                                            </p>
                                        )}
                                        <button
                                            onClick={async () => {
                                                if (!identity) return;
                                                setAccepting(true);
                                                try {
                                                    await cancelMarketplaceRequest(myRequest.id, identity.publicKey);
                                                    setRequests(prev => prev.filter(r => r.id !== myRequest.id));
                                                    onRefreshTransactions?.();
                                                } catch (e: any) {
                                                    setError(e.message || t('Failed to cancel request'));
                                                } finally {
                                                    setAccepting(false);
                                                }
                                            }}
                                            disabled={accepting}
                                            className="w-full py-2.5 rounded-lg border border-red-200 text-red-600 dark:text-red-300 font-bold hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors text-sm"
                                        >
                                            {accepting ? t('Canceling...') : isLoan ? t('Withdraw request') : t('Cancel Offer')}
                                        </button>
                                    </div>
                                );
                            }

                            // Deals live in a local community: the action keeps its place and words, and opens the sheet.
                            if (dealMarked) {
                                // components/LocalCommunityMark DEAL_ACTION_LABEL's words, in the member's language: the pill after it
                                // carries the 🏘️ (as the phone's post/[id].tsx).
                                return <LocalCommunityAction feature="escrow" label={t(LOCAL_COMMUNITY_LINES.dealAction).replace(LOCAL_COMMUNITY_EMOJI, '').trim()} className="w-full py-3.5 text-[15px]" {...markWays} />;
                            }
                            // A listing priced per week or per month (§2.2): the take-up screen, signed, in place of the hours.
                            return showAcceptConfirm && standingOffer && standingUnit ? (
                                <StandingTakeUp unit={standingUnit} beans={selectedPost.price_c} title={selectedPost.title} payeeName={selectedPost.authorCallsign}
                                    room={spendRoom}
                                    busy={accepting || isRemotePost || !!authorEnterpriseInactive} onCancel={() => setShowAcceptConfirm(false)}
                                    onAgree={(choice) => takeUpStanding(choice, selectedPost.authorPublicKey)} />
                            ) : showAcceptConfirm && eachTakeUp ? (
                            // An Offer priced for each one (§2.2): how many, or all of them, in the confirm box; Confirm sends its total.
                            <div data-testid="each-confirm" className="bg-oat-50 dark:bg-nature-950 border border-nature-200 dark:border-nature-800 rounded-xl p-4 shadow-inner mt-2">
                                <p className="font-bold text-nature-900 dark:text-white mb-2 text-center text-sm">{eachTakeUp.title}</p>
                                <PerItemTakeUp listing={selectedPost} box={eachTakeUp} state={eachState} nodeRefusal={eachRefusal} disabled={accepting}
                                    onState={(next) => { setEachState(next); setEachRefusal(null); }} />
                                <div className="flex gap-2">
                                    <button type="button" onClick={() => { setShowAcceptConfirm(false); setEachRefusal(null); }} disabled={accepting}
                                        className="flex-1 min-h-[48px] py-2.5 rounded-lg border border-nature-200 dark:border-nature-700 text-nature-600 dark:text-nature-300 font-bold hover:bg-nature-100 dark:hover:bg-nature-800 transition-colors text-sm">
                                        {t('Cancel')}
                                    </button>
                                    <button type="button" data-testid="each-confirm-btn" onClick={() => takeUpEach(eachTakeUp.send)}
                                        disabled={accepting || !eachTakeUp.send || isRemotePost || !!authorEnterpriseInactive}
                                        className="flex-1 min-h-[48px] py-2.5 rounded-lg font-bold text-bp-commit-on text-sm transition-all shadow-sm bg-bp-commit-fill hover:bg-bp-commit-hover disabled:cursor-not-allowed disabled:opacity-60">
                                        {accepting ? t('Processing...') : t('Confirm')}
                                    </button>
                                </div>
                            </div>
                            ) : showAcceptConfirm ? (
                            <div className="bg-oat-50 dark:bg-nature-950 border border-nature-200 dark:border-nature-800 rounded-xl p-4 shadow-inner mt-2">
                                <p className="font-bold text-nature-900 dark:text-white mb-2 text-center text-sm">
                                    {isLoan ? t('Ask to borrow this?') : selectedPost.type === 'offer' ? t('Accept this Offer?') : t(NEED_ANSWER_WORDS.title)}
                                </p>

                                {/* A standing Need asks for no time: the helper offers one period, and its author agrees to the run (§4). */}
                                {asksTime && !standingNeed && (
                                    <div className="mb-3">
                                        <label className="block text-xs font-bold text-nature-600 dark:text-nature-400 mb-1 uppercase tracking-wider">
                                            {estimatedLabel(selectedPost.priceType)}
                                        </label>
                                        {/* Text, not type="number": a number box reads "2,5" by the browser's language, not the member's (#2202). */}
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            value={acceptHours}
                                            onChange={(e) => setAcceptHours(e.target.value)}
                                            className="w-full bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-lg px-3 py-2 text-nature-900 dark:text-white font-mono text-center focus:ring-2 focus:ring-amber-400 focus:outline-none"
                                        />
                                        <p className="text-[10px] text-nature-500 mt-1 text-center">
                                            {t('Credits will be reserved based on this estimate.')}
                                        </p>
                                        {/* Per kilo: the kilos and what they come to, as the node will hold it (core weightTakeUpLine), as on the phone. */}
                                        {selectedPost.priceType === 'per_kg' && (() => {
                                            const line = weightTakeUpLine(selectedPost.price_c, acceptHoursRead);
                                            return line ? <p data-testid="weight-take-up-line" className="text-xs font-bold text-nature-800 dark:text-nature-200 mt-2 text-center">{line}</p> : null;
                                        })()}
                                    </div>
                                )}

                                {/* A Need with no usable quantity yet has no sentence: no empty box either (as the phone). An ambiguous
                                    quantity still shows its refusal words in the box. */}
                                {!(selectedPost.type === 'need' && asksTime && !standingNeed && !(acceptHoursValue > 0)
                                    && (acceptHoursRead.ok || !isAmbiguousAmount(acceptHoursRead.refusal))) && (
                                <div className="text-center mb-4 text-xs font-medium text-nature-700 dark:text-nature-300 bg-white dark:bg-nature-900 py-3 px-2 rounded-lg border border-nature-100 dark:border-nature-800">
                                    {(() => {
                                        if (asksTime && !standingNeed && !acceptHoursRead.ok && isAmbiguousAmount(acceptHoursRead.refusal)) return amountRefusalWords(acceptHoursRead.refusal);
                                        const hrs = standingNeed ? 1 : (acceptHoursValue || 0);
                                        // The node's own figure (core dealAmountFor: whole hundredths, truncated once).
                                        const tot = asksTime ? (hrs > 0 ? dealAmountOrNull(selectedPost.price_c, hrs) : 0) : selectedPost.price_c;
                                        // A figure core can't make (a price that isn't whole hundredths, a quantity past what a deal can
                                        // hold) is no sentence, never a throw mid-render: the Accept press says why (its own try).
                                        if (!isHundredths(tot)) return null;
                                        // A loan is free by its price, not by the days typed so far: a fee per day with no days yet is
                                        // not free (as the phone's post/[id].tsx).
                                        if (isLoan && !selectedPost.price_c) return t('Free to borrow. Nothing is held: the lender says yes first.');
                                        // A Need says the plain thing (cold start N4): what they'd be paid and who has to agree, with the deal's own
                                        // total and the name the Need shows. No usable quantity yet: no sentence, and never an amount that isn't one.
                                        // The 1.5% fee is on the deal itself (the request card and the Payee's line), not here.
                                        if (selectedPost.type === 'need') {
                                            if (asksTime && !standingNeed && !(acceptHoursValue > 0)) return null;
                                            return needAnswerLine(tot, selectedPost.authorCallsign);
                                        }
                                        if (!isLoan && tot === 0) return t('This is a free listing (0 B). No credits transferred.');

                                        const duration = asksTime ? estimateLength(selectedPost.priceType, hrs) : null;
                                        const owned = <span className="text-emerald-600 dark:text-emerald-400 font-bold">{t('(100% community owned)')}</span>;

                                        if (isLoan) {
                                            // No days yet: the fee is not known, so it is not named.
                                            if (tot === 0) {
                                                return (
                                                    <span>
                                                        <Sentence
                                                            text={t('Nothing is held until the lender says yes. Then the fee goes into a temporary Trust Wallet, and once it is back the lender receives it net of 1.5% transaction fee {owned} to fund the Commons Pool.')}
                                                            parts={{ owned }}
                                                        />
                                                    </span>
                                                );
                                            }
                                            const net = tot - feeOf(tot);
                                            return (
                                                <span>
                                                    <Sentence
                                                        text={t('Nothing is held until the lender says yes. Then {total} B go into a Trust Wallet, and once it is back the lender receives {net} B (net of 1.5% transaction fee {owned} to fund the Commons Pool).', { total: formatHundredths(tot), net: formatHundredths(net) })}
                                                        parts={{ owned }}
                                                    />
                                                </span>
                                            );
                                        }
                                        // An Offer (a loan and a Need returned above).
                                        const net = tot - feeOf(tot);
                                        return (
                                            <span>
                                                <Sentence
                                                    text={duration
                                                        ? t('By proceeding, you commit {total} B ({duration}) to a Trust Wallet. When finalized, the provider will receive {net} B (net of 1.5% transaction fee {owned} to fund the Commons Pool).', { total: formatHundredths(tot), duration, net: formatHundredths(net) })
                                                        : t('By proceeding, you commit {total} B to a Trust Wallet. When finalized, the provider will receive {net} B (net of 1.5% transaction fee {owned} to fund the Commons Pool).', { total: formatHundredths(tot), net: formatHundredths(net) })}
                                                    parts={{ owned }}
                                                />
                                            </span>
                                        );
                                    })()}
                                </div>
                                )}

                                <div className="flex gap-2">
                                    <button
                                        onClick={() => setShowAcceptConfirm(false)}
                                        disabled={accepting}
                                        className="flex-1 py-2.5 rounded-lg border border-nature-200 dark:border-nature-700 text-nature-600 dark:text-nature-300 font-bold hover:bg-nature-100 dark:hover:bg-nature-800 transition-colors text-sm"
                                    >
                                        {t('Cancel')}
                                    </button>
                                    <button
                                        onClick={async () => {
                                            if (!identity || !selectedPost || authorEnterpriseInactive) return;
                                            setAccepting(true);
                                            try {
                                                const isVariable = asksTime;
                                                const estimatedHours = isVariable ? (standingNeed ? 1 : acceptHoursValue) : undefined;
                                                const totalCredits = isVariable ? ((estimatedHours ?? 0) > 0 ? dealAmountFor(selectedPost.price_c, estimatedHours!) : 0) : selectedPost.price_c;

                                                const remoteNode = (selectedPost as any)._remoteNode;
                                                if (remoteNode) {
                                                    // Unreachable while the confirm button is disabled for
                                                    // remote posts (below). Kept as a defensive branch, but
                                                    // sendRemoteTransfer() posts UNSIGNED to the peer's
                                                    // /api/ledger/transfer, which requireSignature rejects
                                                    // with 401 — and PR #112 refuses a visitor's settlement
                                                    // there regardless. Cross-node trade needs #104.
                                                    const isOffer = selectedPost.type === 'offer';
                                                    if (totalCredits > 0) {
                                                        const from = isOffer ? identity.publicKey : selectedPost.authorPublicKey;
                                                        const to = isOffer ? selectedPost.authorPublicKey : identity.publicKey;
                                                        const memo = `${isOffer ? 'Accepted' : 'Fulfilled'}: ${selectedPost.title}`;
                                                        await sendRemoteTransfer(remoteNode, from, to, totalCredits, memo);
                                                    }
                                                    handleMessageAuthor();
                                                } else {
                                                    if (selectedPost.type === 'offer' && !isLoan) {
                                                        await acceptMarketplacePost(selectedPost.id, identity.publicKey, estimatedHours);
                                                    } else {
                                                        await requestMarketplacePost(selectedPost.id, identity.publicKey, estimatedHours);
                                                    }
                                                    handleMessageAuthor();
                                                    refresh();
                                                    onRefreshTransactions?.();
                                                }
                                                setShowAcceptConfirm(false);
                                            } catch (err) {
                                                // The member's deal on this listing is under way already (made in another tab or on their
                                                // phone): said, their deals refreshed, and the listing opened at the deal the node named, as
                                                // Your deals' View deal opens one.
                                                const open = openDealIn(err);
                                                if (open) {
                                                    alert(t('You already have a deal under way on this. Finish or cancel it first.'));
                                                    setShowAcceptConfirm(false);
                                                    if (open.transactionId) setSelectedTxId(open.transactionId);
                                                    refresh();
                                                    onRefreshTransactions?.();
                                                } else {
                                                    if (!giftSheetFor(err)) alert(explainTradeError(err));
                                                }
                                            } finally {
                                                setAccepting(false);
                                            }
                                        }}
                                        disabled={accepting || isRemotePost || !!authorEnterpriseInactive || (asksTime && !standingNeed && (!acceptHours || !(acceptHoursValue > 0)))}
                                        className={`flex-1 py-2.5 rounded-lg font-bold text-bp-commit-on text-sm transition-all shadow-sm ${
                                            accepting || isRemotePost || !!authorEnterpriseInactive
                                                ? 'bg-bp-commit-fill cursor-not-allowed opacity-60'
                                                : 'bg-bp-commit-fill hover:bg-bp-commit-hover'
                                        }`}
                                    >
                                        {accepting ? t('Processing...') : t('Confirm')}
                                    </button>
                                </div>
                                {isRemotePost && (
                                    <p className="mt-2 text-xs text-nature-700 dark:text-nature-400 text-center">
                                        {t('This listing belongs to another community. Buying it takes a cross-community purchase so both communities record it — not this button, yet.')}
                                    </p>
                                )}

                                {/* ── HALF B (#143 step 5) ──────────────────────────────────────────────────
                                    The keeper of a link commissioning a partner community's work, funded from
                                    the Commons pot. Shown ONLY when this member keeps the link for the exact
                                    community the listing came from, which for almost everyone is never.

                                    It sits under the disabled Confirm on purpose. The member above it cannot
                                    buy this listing for themselves; a keeper looking at the same card can buy
                                    it FOR THE COMMUNITY, and putting the two next to each other is what makes
                                    the difference legible. Commissioning is not a better personal purchase —
                                    it spends everyone's beans.

                                    Spec: docs/federation-connector.md §3 — "the management team in Byron
                                    advertises in Brisbane… Brisbane people get paid in beans to come down and
                                    do a performance in Byron." This is that, and it is what makes the tab come
                                    down instead of only growing. */}
                                {commissionLink && (
                                    <div className="mt-3 pt-3 border-t border-nature-800">
                                        <div className="flex items-baseline justify-between gap-2 mb-1">
                                            <span className="text-xs font-semibold text-sky-700 dark:text-sky-300">
                                                <span aria-hidden="true">🔗 </span>{commissionLink.name}
                                            </span>
                                            <span className="text-xs text-nature-700 dark:text-nature-400 tabular-nums">
                                                {t('{n} 🫘 available', { n: commissionLink.allowance })}
                                            </span>
                                        </div>
                                        {/* THE SENTENCE, not a signed number. `redeemable` is the part of the
                                            allowance that is credit already earned, and it is the reason a
                                            keeper would act at all — "they owe us 480" is a different decision
                                            from "we have discretion to spend 500 we do not have yet". */}
                                        <p className="text-[13px] leading-snug text-nature-700 dark:text-nature-400 mb-2">
                                            {/* "1 bean" for one, "beans" for more; a language with more forms has them. */}
                                            {commissionLink.redeemable > 0
                                                ? tn(commissionLink.redeemable / 100, '{community} owes this community {n} bean of work. Commissioning this listing calls some of that in — the beans come from the Commons pot, and the tab comes down.', '{community} owes this community {n} beans of work. Commissioning this listing calls some of that in — the beans come from the Commons pot, and the tab comes down.', { community: commissionLink.name.replace(/ Link$/, ''), n: formatHundredths(commissionLink.redeemable) })
                                                : commissionLink.ceiling > 0
                                                    ? tn(commissionLink.ceiling / 100, 'Nothing is owed either way right now, so this would open a new tab of up to {n} bean — within the ceiling set for this link.', 'Nothing is owed either way right now, so this would open a new tab of up to {n} beans — within the ceiling set for this link.', { n: formatHundredths(commissionLink.ceiling) })
                                                    : t('Nothing is owed either way right now, so this would open a new tab of beans — within the ceiling set for this link.')}
                                        </p>
                                        {/* CONTRAST, measured rather than eyeballed. This panel sits on
                                            `bg-oat-50 dark:bg-nature-950`, and the review flagged amber-500 as
                                            failing AA on the DARK ground while suggesting amber-400. Both halves
                                            were wrong and the concern was still right — on nature-950 amber-500
                                            is 7.46:1, comfortably AA; the failure is in LIGHT mode, where
                                            amber-500 on oat-50 is 2.06:1 and the suggested amber-400 is 1.60:1,
                                            i.e. worse. amber-700/amber-400 is 4.81:1 and 9.60:1 — AA in both.
                                            One step darker than the house `amber-600 dark:amber-400`, which is
                                            itself only 3.05:1 on this ground and so not a pattern to copy at
                                            13px.

                                            ⚠️ is aria-hidden: a screen reader saying "warning sign" before the
                                            sentence adds nothing the words do not. */}
                                        {!isHundredths(commissionNeeded) ? null : commissionNeeded > commissionLink.allowance ? (
                                            <p className="text-[13px] leading-snug text-amber-700 dark:text-amber-400 font-medium">
                                                <span aria-hidden="true">⚠️ </span>{t('This listing needs {needed} 🫘 with the fee, which is more than the {allowance} available. An operator can raise the ceiling in Settings.', { needed: formatHundredths(commissionNeeded), allowance: formatHundredths(commissionLink.allowance) })}
                                            </p>
                                        ) : commissionNeeded > commissionLink.commonsBalance ? (
                                            <p className="text-[13px] leading-snug text-amber-700 dark:text-amber-400 font-medium">
                                                <span aria-hidden="true">⚠️ </span>{t('The Commons pot holds {pot} 🫘, less than the {needed} this needs. The pot fills from fees and demurrage.', { pot: formatHundredths(commissionLink.commonsBalance), needed: formatHundredths(commissionNeeded) })}
                                            </p>
                                        ) : (
                                            <button
                                                onClick={async () => {
                                                    if (!selectedPost) return;
                                                    // Captured, not read through the closure: `commissionLink` is
                                                    // narrowed by the JSX guard above but that narrowing does not
                                                    // survive into an async callback.
                                                    const community = commissionLink.name.replace(/ Link$/, '');
                                                    setCommissioning(true);
                                                    setCommissionResult(null);
                                                    try {
                                                        const r = await commissionListing(selectedPost.id);
                                                        // 202 is a real outcome, not a failure: the beans are in
                                                        // flight and boot recovery finishes or refunds them. Saying
                                                        // "done" would be a lie and saying "failed" a worse one.
                                                        //
                                                        // NAMED FROM THE LINK, not from `r.peer`. The review called
                                                        // r.peer a raw cryptographic identifier, which it is not —
                                                        // the route sends `connector.callsign ?? connector.address`,
                                                        // so it is the operator's own label. But that FALLBACK is a
                                                        // multiaddr, and a member would meet
                                                        // "/ip4/172.18.0.4/tcp/4001/p2p/12D3Koo…" in a sentence about
                                                        // their community's beans. The better reason to use the link
                                                        // name is that it is what the card two lines above already
                                                        // says: the confirmation should agree with what was pressed.
                                                        setCommissionResult(
                                                            r.status === 'settled'
                                                                ? t('Commissioned. {amount} 🫘 to {community}, {drawn} of it drawn from the Commons.', { amount: formatHundredths(r.amount_c), community, drawn: formatHundredths(r.drawnFromCommons) })
                                                                : r.status === 'pending'
                                                                    ? t('Sent — still completing. It will finish on its own, or the beans come back.')
                                                                    : t('That did not go through, and nothing was spent.')
                                                        );
                                                        refreshCommissionCapacity();
                                                        refresh();
                                                    } catch (e: any) {
                                                        setCommissionResult(e?.message || t('That commission could not be started.'));
                                                    } finally {
                                                        setCommissioning(false);
                                                    }
                                                }}
                                                disabled={commissioning}
                                                className={`w-full py-2.5 rounded-lg font-bold text-white text-sm transition-all shadow-sm min-h-[44px] ${
                                                    commissioning ? 'bg-sky-500 cursor-not-allowed opacity-60' : 'bg-sky-700 hover:bg-sky-600'
                                                }`}
                                            >
                                                {commissioning
                                                    ? t('Commissioning…')
                                                    : t('Commission for the community — {n} 🫘', { n: formatHundredths(commissionNeeded) })}
                                            </button>
                                        )}
                                        {/* aria-live alongside role="status", which already implies polite — so
                                            this is belt-and-braces rather than a fix. Worth the redundancy here:
                                            the announcement is the only confirmation that beans moved, and
                                            TalkBack on the low-end Android this app targets is the least
                                            reliable place to depend on an implicit default. */}
                                        {commissionResult && (
                                            <p className="mt-2 text-[13px] leading-snug text-nature-700 dark:text-nature-300" role="status" aria-live="polite">
                                                {commissionResult}
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>
                        ) : authorEnterpriseInactive ? (
                            <div className="space-y-2">
                                <button
                                    type="button"
                                    disabled
                                    className="w-full py-3.5 rounded-xl font-bold text-white text-[15px] bg-nature-400 dark:bg-nature-700 cursor-not-allowed opacity-60 flex items-center justify-center gap-2"
                                >
                                    <span>
                                        {authorEnterpriseInactive.status === 'completed'
                                            ? t('🏁 Enterprise Closed')
                                            : authorEnterpriseInactive.status === 'winding_up'
                                                ? t('⏳ Enterprise Winding Up')
                                                : authorEnterpriseInactive.paused
                                                    ? t('⏸️ Enterprise Paused for Season')
                                                    : ''}
                                    </span>
                                </button>
                                <p className="text-xs text-nature-500 dark:text-nature-400 text-center font-medium">
                                    {authorEnterpriseInactive.status === 'completed'
                                        ? t('This community enterprise has wound up.')
                                        : authorEnterpriseInactive.status === 'winding_up'
                                            ? t('This community enterprise is winding down and no longer accepting deals.')
                                            : authorEnterpriseInactive.paused
                                                ? t('This community enterprise is paused for the season and not taking orders.')
                                                : ''}
                                </p>
                            </div>
                        ) : eachTakeUp && perItemCard(selectedPost)?.stockOut ? (
                            // None can be taken just now (all held in deals under way): the listing says so, and there is nothing to accept.
                            <p data-testid="each-all-taken" className="text-sm text-center text-nature-600 dark:text-nature-400">{perItemCard(selectedPost)!.stock}</p>
                        ) : (
                            <>
                            <button
                                onClick={async () => {
                                    // A name AND a photo are required before you can accept or fulfil.
                                    const status = await getProfileStatus(identity);
                                    if (!status.complete) {
                                        setProfileGateMsg(profileGateSentence(status));
                                        return;
                                    }
                                    // A gift waiting for a first Offer is the node's to say, at the take-up (the spending sheet).
                                    // A per-item box opens at one, with no refusal left from before.
                                    setEachState(ITEM_BOX_START);
                                    setEachRefusal(null);
                                    setShowAcceptConfirm(true);
                                }}
                                disabled={accepting}
                                className={`w-full py-3.5 rounded-xl font-bold text-[15px] transition-all shadow-md ${
                                    accepting
                                        ? 'bg-nature-400 text-white cursor-not-allowed opacity-60'
                                        : selectedPost.type === 'offer' ? 'bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on' : 'bg-bp-cta-fill hover:bg-bp-cta-hover text-bp-cta-on'
                                }`}
                            >
                                 {accepting ? t('Processing...') : (isLoan ? t('📦 Ask to borrow') : selectedPost.type === 'offer' ? t('🤝 Accept Offer') : t(NEED_ANSWER_WORDS.button))}
                            </button>
                            {/* "Pay now" (stall slice 6): beside the take-up, only where it is drawn; the take-up stays as it is. */}
                            {payNowHere && identity && (
                                <PayNow listing={selectedPost} postId={selectedPost.id} me={identity.publicKey} sellerName={selectedPost.authorCallsign}
                                    disabled={accepting} beforeOpen={payNowGate} send={payNowMarketplacePost} onListingMoved={readListingAgain} onDone={afterPayNow} />
                            )}
                            </>
                        );
                        })()}
                        
                    </div>
                )}

                {/* "Buy for {enterprise}" (stall slice 2): a keeper takes this Offer up for the enterprise they keep, which pays the
                    seller at once. Only where the node has the door and core's takeUpButtons says, as on the phone. */}
                {takeUps.length > 0 && (
                    <EnterpriseTakeUp listing={selectedPost} postId={selectedPost.id} title={selectedPost.title} sellerName={selectedPost.authorCallsign}
                        buttons={takeUps} disabled={accepting} send={treasuryTakeUp} onListingMoved={readListingAgain} onDone={afterTakeUp} />
                )}
                
                {/* 3. The rating, once a deal here is finished, for its two people (Message is in the quiet row, Report at the foot). */}
                {!isOwnPost && (
                    <>
                        {/* Transaction-gated rating — only show on completed posts where user was a participant */}
                        {identity && selectedPost.status === 'completed' && selectedPost.pendingTransactionId && (
                            identity.publicKey === selectedPost.authorPublicKey || 
                            identity.publicKey === selectedPost.acceptedBy
                        ) && (() => {
                            const targetPubkey = identity.publicKey === selectedPost.authorPublicKey 
                                ? selectedPost.acceptedBy! 
                                : selectedPost.authorPublicKey;
                            const targetName = identity.publicKey === selectedPost.authorPublicKey
                                ? (selectedPost.acceptedByCallsign || t('them', undefined, 'the other member of a trade, name unknown'))
                                : selectedPost.authorCallsign;
                            // Determine role of target
                            const isOffer = selectedPost.type === 'offer';
                            const targetIsSeller = targetPubkey === selectedPost.authorPublicKey;
                            const provider = t('Provider', undefined, 'trade role');
                            const receiver = t('Receiver', undefined, 'trade role');
                            const targetRole = targetIsSeller
                                ? (isOffer ? provider : receiver)
                                : (isOffer ? receiver : provider);
                            return (
                                <>
                                    <button
                                        onClick={() => setShowRatingForm(!showRatingForm)}
                                        className={`w-full py-3 mt-3 rounded-xl font-bold text-[14px] transition-all border ${
                                            showRatingForm 
                                                ? (hasExistingRating 
                                                    ? 'bg-emerald-100 dark:bg-emerald-900/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-500' 
                                                    : 'bg-amber-100 dark:bg-amber-900/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-500') 
                                                : (hasExistingRating 
                                                    ? 'bg-white dark:bg-nature-900 border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-nature-800 shadow-sm' 
                                                    : 'bg-white dark:bg-nature-900 border-nature-200 dark:border-nature-800 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-nature-800 shadow-sm')
                                        }`}
                                    >
                                        {hasExistingRating
                                            ? t('⭐ Edit rating for {name} (as {role})', { name: targetName, role: targetRole })
                                            : t('⭐ Rate {name} as {role}', { name: targetName, role: targetRole })}
                                    </button>

                                    {showRatingForm && (
                                        <div className="bg-oat-50 dark:bg-nature-950 border border-nature-200 dark:border-nature-800 rounded-xl p-4 mt-2 shadow-inner">
                                            <p className="text-sm text-nature-600 dark:text-nature-400 mb-3 text-center">
                                                <Sentence
                                                    text={t('How was {name} as a {role}?')}
                                                    parts={{
                                                        name: <strong className="text-nature-900 dark:text-text-primary">{targetName}</strong>,
                                                        role: <strong className="text-nature-900 dark:text-text-primary">{targetRole}</strong>,
                                                    }}
                                                />
                                            </p>
                                            <div className="flex justify-center gap-2 mb-3">
                                                {[1, 2, 3, 4, 5].map(star => (
                                                    <button
                                                        key={star}
                                                        type="button"
                                                        onClick={() => setMyRating(star)}
                                                        aria-label={tn(star, 'Rate {n} star', 'Rate {n} stars')}
                                                        className={`text-4xl leading-none transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-lg ${
                                                            star <= myRating ? 'text-amber-400 scale-110 drop-shadow-sm' : 'text-nature-300 scale-100'
                                                        }`}
                                                    >
                                                        {star <= myRating ? '★' : '☆'}
                                                    </button>
                                                ))}
                                            </div>
                                            <textarea
                                                value={ratingComment}
                                                onChange={(e) => setRatingComment(e.target.value)}
                                                placeholder={t('Leave a comment (optional)...')}
                                                maxLength={200}
                                                className="w-full p-2.5 rounded-lg border border-nature-200 bg-white text-nature-900 text-sm dark:bg-bg-input dark:text-text-primary dark:border-nature-500 focus:outline-none focus:ring-2 focus:ring-amber-300 resize-none mb-2"
                                                rows={2}
                                            />
                                            <button
                                                onClick={async () => {
                                                    if (!identity || !selectedPost || myRating < 1 || !selectedPost.pendingTransactionId) return;
                                                    setSubmittingRating(true);
                                                    try {
                                                        await submitRating(identity.publicKey, targetPubkey, myRating, ratingComment, selectedPost.pendingTransactionId);
                                                        const fresh = await getMemberRatings(targetPubkey);
                                                        const freshRating = { average: fresh.average, count: fresh.count };
                                                        ratingsCacheRef.current.set(targetPubkey, { rating: freshRating, fetchedAt: Date.now() });
                                                        setAuthorRatingsCache(prev => ({ ...prev, [targetPubkey]: freshRating }));
                                                        setAuthorAvgRating(freshRating);
                                                        setHasExistingRating(true);
                                                        setShowRatingForm(false);
                                                    } catch (e: any) {
                                                        alert(e.message || t('Failed to submit rating'));
                                                    } finally {
                                                        setSubmittingRating(false);
                                                    }
                                                }}
                                                disabled={myRating < 1 || submittingRating}
                                                className={`w-full py-2.5 rounded-lg font-bold text-sm transition-colors ${
                                                    myRating >= 1 
                                                        ? (hasExistingRating ? 'bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on shadow-sm' : 'bg-bp-gold-fill hover:bg-bp-gold-hover text-bp-gold-on shadow-sm') 
                                                        : 'bg-nature-300 text-white cursor-not-allowed'
                                                }`}
                                            >
                                                {submittingRating ? t('Submitting...') : myRating < 1 ? t('Tap stars to rate') : (hasExistingRating ? t('Update {n}⭐ Rating', { n: myRating }) : t('Submit {n}⭐ Rating', { n: myRating }))}
                                            </button>
                                        </div>
                                    )}
                                </>
                            );
                        })()}
                    </>
                )}

                {(isOwnPost || keepsAuthor) && selectedPost.status !== 'pending' && (
                    <div className="flex flex-col gap-2 mt-4">
                        {!editMode ? (
                            <>
                                {/* Active/Paused toggle (Offers only). A live Offer counts toward your
                                    credit line (offer covenant, v3); pausing it drops it from the feed. */}
                                {(isOwnPost || keepsAuthor) && selectedPost.type === 'offer' && (
                                    <button
                                        onClick={async () => {
                                            if (!identity || !selectedPost) return;
                                            const isPaused = selectedPost.status === 'paused';
                                            setToggling(true);
                                            try {
                                                if (isPaused) await resumeMarketplacePost(selectedPost.id, identity.publicKey);
                                                else await pauseMarketplacePost(selectedPost.id, identity.publicKey);
                                                // Keep the detail open and flip status locally so a just-paused
                                                // Offer stays reachable to re-activate (it leaves the general feed).
                                                setSelectedPost({ ...selectedPost, status: isPaused ? 'active' : 'paused' });
                                                refresh();
                                            } catch (e: any) {
                                                setError(e.message || t('Failed to update offer'));
                                            } finally {
                                                setToggling(false);
                                            }
                                        }}
                                        disabled={toggling}
                                        className={`w-full py-3 rounded-xl border font-bold text-sm transition-colors ${
                                            selectedPost.status === 'paused'
                                                ? 'border-emerald-300 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 dark:hover:text-emerald-300'
                                                : 'border-amber-300 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 dark:hover:text-amber-300'
                                        }`}
                                    >
                                        {toggling ? t('Updating…') : selectedPost.status === 'paused' ? t('▶️ Activate Offer') : t('⏸️ Pause Offer')}
                                    </button>
                                )}
                                <button
                                    onClick={() => {
                                        setEditType(selectedPost.type as 'offer' | 'need');
                                        setEditCategory(selectedPost.category);
                                        setEditTitle(selectedPost.title);
                                        setEditDescription(selectedPost.description);
                                        // In the language's way ("12,5"), so it reads back as the same price.
                                        // Plain decimal text the price box parses back (parseHundredths refuses a grouped figure).
                                        setEditCredits(selectedPost.price_c ? formatHundredths(selectedPost.price_c).replace(/,(?=\d{3})/g, '') : '');
                                        setEditPriceType(selectedPost.priceType || 'fixed');
                                        setEditRepeatable(Boolean(selectedPost.repeatable || selectedPost.lendable));
                                        setEditCashAlsoNeeded(Boolean(selectedPost.cashAlsoNeeded));
                                        setEditLat(typeof selectedPost.lat === 'number' ? selectedPost.lat : null);
                                        setEditLng(typeof selectedPost.lng === 'number' ? selectedPost.lng : null);
                                        setEditReach(selectedPost.reach === 'peers' || selectedPost.reach === 'everywhere' ? selectedPost.reach : 'local');
                                        setEditReachPeers(Array.isArray(selectedPost.reachPeers) ? selectedPost.reachPeers : []);
                                        editReachTouchedRef.current = false;
                                        // Priced for each one: its count and price for all of them are read from the node now, and the count
                                        // read is the one the save is made against (a list read a while ago may have been sold from since).
                                        setEditItemCount(''); setEditItemLot(''); setEditLotTouched(false); setEditItemRefusal(null); setEditItemStored(null);
                                        setEditItemLoading(selectedPost.priceType === 'each');
                                        if (selectedPost.priceType === 'each') {
                                            const listingId = selectedPost.id;
                                            void getMarketplacePosts({ id: listingId }).then((found) => {
                                                const now = found.find((p) => p.id === listingId);
                                                if (!now || typeof now.unitsLeft !== 'number') throw new Error('no count');
                                                const start = perItemEditStart({ wasEach: true, unitsLeft: now.unitsLeft, lot: now.lot ?? null });
                                                setEditItemStored({ unitsLeft: now.unitsLeft, lot: now.lot ?? null });
                                                setEditItemCount(start.count);
                                                setEditItemLot(start.lot);
                                            }).catch(() => {
                                                // Not opened on a count it never saw: the node couldn't be read, so the form closes and says so.
                                                setEditMode(false);
                                                setError(t("Your community couldn't be reached. Try again."));
                                            }).finally(() => setEditItemLoading(false));
                                        }
                                        setEditPhotos(selectedPost.photos || []);
                                        noteEditPhotosLeftOut(0, 0); // a list put in whole is no pick (review of #3391)
                                        editFocus.resetFrom(selectedPost.photos || [], selectedPost.photoFocus); // with each photo's own focus
                                        editTagsFrom.current = postTagsOf(selectedPost.tags);
                                        setEditTags(editTagsFrom.current);
                                        editFreeTagsFrom.current = freeTagsOf(selectedPost.freeTags);
                                        setEditFreeTags(editFreeTagsFrom.current);
                                        setEditShop({ kind: 'hidden' });
                                        setEditInShop(false);
                                        const post = selectedPost;
                                        const scope = (post as any).audience_scope ?? post.audienceScope ?? 'public';
                                        const authorPk = (post as any).author_pubkey ?? post.authorPublicKey;
                                        const originNode = (post as any).origin_node ?? (post as any).originNode;
                                        const targetGroupId = (post as any).target_group_id ?? post.targetGroupId;
                                        const targetPubkey = (post as any).target_pubkey ?? (post as any).targetPubkey;
                                        if (post.type === 'offer' && authorPk === identity?.publicKey && scope === 'public' && !originNode && !targetGroupId && !targetPubkey) {
                                            const targetPostId = post.id;
                                            void (async () => {
                                                try {
                                                    const [mine, inShopId] = await Promise.all([
                                                        readMyShop({ timeoutMs: 5000 }),
                                                        readListingShopId(targetPostId),
                                                    ]);
                                                    if (selectedPostRef.current?.id !== targetPostId) return;
                                                    if (inShopId === undefined) return;
                                                    const inShop = mine.state === 'open' && inShopId === mine.shop.id;
                                                    setEditShop(shopToggleState(mine, { inShop }));
                                                    setEditInShop(inShop);
                                                } catch {
                                                    if (selectedPostRef.current?.id === targetPostId) {
                                                        setEditShop({ kind: 'hidden' });
                                                    }
                                                }
                                            })();
                                        }
                                        if (scope === 'public' && !originNode && !targetGroupId && !targetPubkey) {
                                            const targetPostId = post.id;
                                            void getReachablePeers()
                                                .then((r) => {
                                                    if (selectedPostRef.current?.id === targetPostId) {
                                                        setReachablePeerList(Array.isArray(r?.peers) ? r.peers : []);
                                                    }
                                                })
                                                .catch(() => {
                                                    if (selectedPostRef.current?.id === targetPostId) setReachablePeerList([]);
                                                });
                                            if (post.reach === 'peers' && !Array.isArray(post.reachPeers)) {
                                                void getMarketplacePosts({ id: targetPostId })
                                                    .then((found) => {
                                                        const fresh = found.find((p) => p.id === targetPostId);
                                                        if (selectedPostRef.current?.id === targetPostId && !editReachTouchedRef.current && Array.isArray(fresh?.reachPeers)) {
                                                            setEditReachPeers(fresh.reachPeers);
                                                        }
                                                    })
                                                    .catch(() => {});
                                            }
                                        } else {
                                            setReachablePeerList([]);
                                        }
                                        setEditMode(true);
                                    }}
                                    className="w-full py-3.5 rounded-xl bg-bp-cta-fill hover:bg-bp-cta-hover font-bold text-bp-cta-on text-[15px] transition-all shadow-md"
                                >
                                    {t('✏️ Edit Post')}
                                </button>
                                {isOwnPost && <button
                                    onClick={async () => {
                                        if (!identity || !selectedPost) return;
                                        if (!confirm(t('Delete this post?'))) return;
                                        setDeleting(selectedPost.id);
                                        try {
                                            await removeMarketplacePost(selectedPost.id, identity.publicKey, selectedPost);
                                            setSelectedPost(null);
                                            setSelectedTxId(null);
                                            refresh();
                                        } catch (e: any) {
                                            setError(e.message || t('Failed to delete'));
                                        } finally {
                                            setDeleting(null);
                                        }
                                    }}
                                    disabled={deleting === selectedPost.id}
                                    className={`w-full py-3 rounded-xl border font-bold text-sm transition-colors mt-2 ${
                                        deleting === selectedPost.id ? 'border-red-200 text-red-300 cursor-not-allowed' : 'border-red-300 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 dark:hover:text-red-300'
                                    }`}
                                >
                                    {deleting === selectedPost.id ? t('Deleting...') : t('🗑️ Delete Post')}
                                </button>}
                            </>
                        ) : (
                            <div className="bg-white dark:bg-nature-950 border border-nature-200 dark:border-nature-800 rounded-2xl p-5 shadow-sm">
                                <h3 className="font-bold text-lg text-nature-950 dark:text-white mb-4 tracking-tight">{t('✏️ Edit Post')}</h3>

                                {/* Type — read-only because the node keeps Offer vs Need fixed after posting */}
                                <div data-testid="edit-type-readonly" className="mb-3 p-3 rounded-xl border border-nature-200 dark:border-nature-800 bg-nature-50 dark:bg-nature-900/50">
                                    <p className="m-0 text-sm font-bold text-nature-900 dark:text-white">{editTypeLabel[editType]}</p>
                                    <p className="m-0 mt-1 text-xs text-nature-600 dark:text-nature-400 leading-snug break-words">{t(EDIT_LOCK_LINES.typeFixed)}</p>
                                </div>

                                {/* Audience Scope — read-only (the node keeps public vs group fixed after posting) */}
                                <p data-testid="edit-audience-readonly" className="m-0 mb-3 p-3 rounded-xl bg-nature-50 dark:bg-nature-900/50 border border-nature-200 dark:border-nature-800 text-xs text-nature-700 dark:text-nature-300 leading-snug break-words">
                                    {isEditGroupPost
                                        ? t('For {group} only. Who can see it stays as it is.', { group: selectedPost.targetGroupName || t('the group') })
                                        : t(EDIT_LOCK_LINES.audiencePublicFixed)}
                                </p>

                                {/* Category */}
                                <select
                                    aria-label={t('Category')}
                                    value={editCategory}
                                    onChange={(e) => setEditCategory(e.target.value)}
                                    className="w-full mb-3 py-3 px-4 rounded-xl border border-nature-200 bg-white text-nature-900 text-[15px] dark:bg-bg-input dark:text-text-primary dark:border-nature-500 focus:outline-none focus:ring-2 focus:ring-terra-300 shadow-sm appearance-auto cursor-pointer"
                                    style={inputStyle}
                                >
                                    {MARKETPLACE_CATEGORIES.map(cat => (
                                        <option key={cat.id} value={cat.id}>{t('{emoji} {label}', { emoji: cat.emoji, label: t(cat.label) })}</option>
                                    ))}
                                </select>

                                {/* TagPicker (§4.4) */}
                                <div className="mb-3">
                                    <TagPicker
                                        tags={editTags}
                                        onChange={setEditTags}
                                        freeTags={editFreeTags}
                                        onFreeTagsChange={setEditFreeTags}
                                        category={editCategory}
                                        title={editTitle}
                                        description={editDescription}
                                    />
                                </div>

                                {/* Location — My location + Drop a pin map + Approximate (~100m) when openMembership */}
                                <ListingLocationField
                                    lat={editLat}
                                    lng={editLng}
                                    onChange={(nextLat, nextLng) => { setEditLat(nextLat); setEditLng(nextLng); }}
                                    openMembership={editOpenMembership}
                                    testId="edit-location"
                                />

                                {/* Title */}
                                <input
                                    aria-label={t('Title')}
                                    value={editTitle}
                                    onChange={(e) => setEditTitle(e.target.value)}
                                    placeholder={t('Title')}
                                    className="w-full mb-3 py-3 px-4 rounded-xl border border-nature-200 bg-white text-nature-900 text-[15px] dark:bg-bg-input dark:text-text-primary dark:border-nature-500 focus:outline-none focus:ring-2 focus:ring-terra-300 shadow-sm"
                                    style={inputStyle}
                                />

                                {/* Price + Unit; hidden when Beans are off (priceMarked), read-only when a non-standing deal is open */}
                                {priceMarked ? (
                                    <div className="mb-3" data-testid="edit-price-marked">
                                        <LocalCommunityLine feature="beans" text={t(LOCAL_COMMUNITY_LINES.price)} {...markWays} />
                                    </div>
                                ) : (<>
                                {editEach && (
                                    <p className="text-xs font-bold text-nature-500 dark:text-nature-300 uppercase tracking-widest mb-1">
                                        {upperCase(perItemLines.priceForOne())} <span className="text-bp-ink-danger">*</span>
                                    </p>
                                )}
                                <div className={`flex flex-wrap gap-2 ${editEach ? 'mb-2' : 'mb-2'}`}>
                                    {/* Text, not type="number": a number box reads "2,5" by the browser's language, not the member's (#2202). */}
                                    <input
                                        ref={editPriceRef}
                                        type="text"
                                        inputMode="decimal"
                                        aria-label={editEach ? perItemLines.priceForOne() : t('Price')}
                                        disabled={hasOpenNonStandingDeal}
                                        value={editCredits}
                                        onChange={(e) => setEditCredits(e.target.value)}
                                        placeholder="0"
                                        className="flex-1 py-3 px-4 rounded-xl border border-nature-200 bg-white text-nature-900 text-[15px] dark:bg-bg-input dark:text-text-primary dark:border-nature-500 focus:outline-none focus:ring-2 focus:ring-terra-300 shadow-sm min-w-[6rem] disabled:opacity-60 disabled:cursor-not-allowed"
                                        style={{...inputStyle, marginBottom: 0, width: undefined}}
                                    />
                                    <select
                                        aria-label={t('Price unit')}
                                        disabled={hasOpenNonStandingDeal}
                                        value={editUnit}
                                        onChange={(e) => {
                                            const next = e.target.value as typeof editPriceType;
                                            if (next === 'each') {
                                                // Total -> Each (§2.4): the figure typed as the Total moves to "Or all of them for", and the price for
                                                // one is emptied and focused. Each has no Repeatable.
                                                if (editUnit === 'fixed') {
                                                    const moved = carryTotalToEach({ price: editCredits, count: editItemCount, lot: editItemLot });
                                                    if (moved.price !== editCredits) {
                                                        setEditCredits(moved.price);
                                                        setEditItemLot(moved.lot);
                                                        setTimeout(() => editPriceRef.current?.focus(), 0);
                                                    }
                                                }
                                                setEditRepeatable(false);
                                            }
                                            setEditItemRefusal(null);
                                            setEditPriceType(next);
                                        }}
                                        className="w-28 shrink-0 py-3 px-3 rounded-xl border border-nature-200 bg-white text-nature-900 text-[15px] dark:bg-bg-input dark:text-text-primary dark:border-nature-500 focus:outline-none focus:ring-2 focus:ring-terra-300 shadow-sm appearance-auto cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                                        style={{...inputStyle, marginBottom: 0, width: undefined}}
                                    >
                                        <option value="fixed">{t('Total', undefined, 'a price for the whole job')}</option>
                                        {editUnits.includes('each') && <option value="each">{perItemLines.unitEach()}</option>}
                                        {editUnits.includes('hourly') && <option value="hourly">{t('/ Hr', undefined, 'price per hour')}</option>}
                                        {editUnits.includes('daily') && <option value="daily">{t('/ Dy', undefined, 'price per day')}</option>}
                                        {editUnits.includes('weekly') && <option value="weekly">{t('/ Wk', undefined, 'price per week')}</option>}
                                        {editUnits.includes('monthly') && <option value="monthly">{t('/ Mo', undefined, 'price per month')}</option>}
                                        {editUnits.includes('yearly') && <option value="yearly">{t('/ Yr', undefined, 'price per year')}</option>}
                                        {editUnits.includes('per_kg') && <option value="per_kg">{t('/ kg', undefined, 'price per kilo')}</option>}
                                    </select>
                                </div>
                                {hasOpenNonStandingDeal && (
                                    <p data-testid="edit-price-frozen-reason" className="m-0 mb-2 text-xs font-medium text-amber-800 dark:text-amber-300 leading-snug break-words">
                                        {t(EDIT_LOCK_LINES.priceFrozen)}
                                    </p>
                                )}

                                {/* Each: how many are left, and the price for all of them, with their live line (core per-item-form) */}
                                {editEach && (editItemLoading ? (
                                    <p className="text-sm text-nature-500 dark:text-nature-300 mb-4" data-testid="per-item-loading">{t('Loading...')}</p>
                                ) : (
                                    <PerItemFields
                                        edit
                                        variant="edit"
                                        inputStyle={{ ...inputStyle, marginBottom: 0, width: undefined }}
                                        text={{ price: editCredits, count: editItemCount, lot: editItemLot }}
                                        onCount={(v) => { setEditItemCount(v); setEditItemRefusal(null); }}
                                        onLot={(v) => { setEditItemLot(v); setEditLotTouched(true); setEditItemRefusal(null); }}
                                        refusal={editItemRefusal}
                                        heldNote={perItemHeldNote(itemsHeldIn(ownRows.map((m) => m.tx)))}
                                        lotForOtherLine={editItemStored?.lot && editItemStored.unitsLeft !== null && editItemStored.lot.units !== editItemStored.unitsLeft ? perItemLotForOtherLine(editItemStored.lot, editItemStored.unitsLeft) : null}
                                    />
                                ))}

                                {/* 1.5% fee line */}
                                <p className="text-[13px] text-nature-600 dark:text-nature-300 mt-0 mb-3 leading-snug break-words">
                                    {(() => {
                                        const eachFee = editEach ? perItemFeeLine({ price: editCredits, count: editItemCount, lot: editItemLot }) : null;
                                        if (eachFee) return eachFee;
                                        const read = parseHundredths(editCredits);
                                        if (read.ok && read.value > 0) {
                                            const net = read.value - feeOf(read.value);
                                            return editType === 'offer'
                                                ? tn(net / 100, '1.5% fee: You will receive {amount} Bean.', '1.5% fee: You will receive {amount} Beans.', { amount: formatHundredths(net) })
                                                : tn(net / 100, '1.5% fee: Helper receives {amount} Bean.', '1.5% fee: Helper receives {amount} Beans.', { amount: formatHundredths(net) });
                                        }
                                        return t('1.5% transaction fee funds community projects & solvency.');
                                    })()}
                                </p>
                                </>)}

                                {/* Repeatable Toggle (shared with create form): not on Each; locked on while lendable */}
                                {!editEach && (
                                    <RepeatableField
                                        checked={editRepeatable}
                                        onChange={setEditRepeatable}
                                        disabled={isEditLendable}
                                        lockNote={isEditLendable ? t(EDIT_LOCK_LINES.lendableRepeatable) : undefined}
                                        testId="edit-repeatable"
                                    />
                                )}

                                {/* #108 Cash-also-needed toggle (shared with create form) */}
                                <CashAlsoNeededField
                                    checked={editCashAlsoNeeded}
                                    onChange={setEditCashAlsoNeeded}
                                    type={editType}
                                    testId="edit-cash-also-needed"
                                />

                                {/* Shop toggle (author's own public local Offer) */}
                                {editType === 'offer' && editShop.kind !== 'hidden' && (
                                    <div className="mb-3">
                                        <ShopToggle
                                            state={editShop}
                                            on={editInShop}
                                            onChange={setEditInShop}
                                            testId="edit-post-shop"
                                        />
                                    </div>
                                )}

                                {/* #143 step 4 — Where does this travel? (shared with create form; public local listings only) */}
                                {isEditPublicLocal && (
                                    <ListingReachField
                                        reach={editReach}
                                        onReachChange={(next) => { editReachTouchedRef.current = true; setEditReach(next); }}
                                        reachPeers={editReachPeers}
                                        onReachPeersChange={(next) => { editReachTouchedRef.current = true; setEditReachPeers(next); }}
                                        peerList={reachablePeerList}
                                        labelId="edit-reach-chooser-label"
                                        testId="edit-reach"
                                    />
                                )}

                                {/* Description */}
                                <textarea
                                    aria-label={t('Description')}
                                    value={editDescription}
                                    onChange={(e) => setEditDescription(e.target.value)}
                                    placeholder={t('Description')}
                                    className="w-full mb-3 py-3 px-4 rounded-xl border border-nature-200 bg-white text-nature-900 text-[15px] dark:bg-bg-input dark:text-text-primary dark:border-nature-500 focus:outline-none focus:ring-2 focus:ring-terra-300 shadow-sm min-h-[100px] resize-y"
                                    style={{ ...inputStyle, minHeight: '100px' }}
                                />

                                {/* Photos */}
                                <div className="mb-5">
                                    <p className="text-xs font-bold text-nature-400 uppercase tracking-widest mb-2">
                                        {t('Photos ({n}/{max})', { n: editPhotos.length, max: 5 })}
                                        {Boolean(selectedPost.photos && selectedPost.photos.length > 0) && <span className="text-bp-ink-danger font-bold"> *</span>}
                                    </p>
                                    <div className="flex gap-2 flex-wrap">
                                        {editPhotos.map((photo, i) => (
                                            <div key={i} className="relative">
                                                <button
                                                    type="button"
                                                    data-testid={`photo-adjust-${i}`}
                                                    onClick={() => editFocus.open(photo)}
                                                    aria-label={t('Choose what the card shows')}
                                                    className="block p-0 border-0 bg-transparent rounded-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                                >
                                                    <img src={photo} alt={t('photo {n}', { n: i + 1 })} className="w-16 h-16 object-cover rounded-xl border border-nature-200 shadow-sm" />
                                                </button>
                                                <button
                                                    onClick={() => { setEditPhotos(prev => prev.filter((_, j) => j !== i)); editFocus.removed(); }}
                                                    aria-label={t('Remove photo')}
                                                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-bp-danger-fill hover:bg-bp-danger-hover border-none text-bp-danger-on text-[10px] flex items-center justify-center cursor-pointer shadow-sm transition-colors focus-visible:ring-2 focus-visible:ring-red-500"
                                                >
                                                    ✕
                                                </button>
                                            </div>
                                        ))}
                                        {editPhotos.length < 5 && (
                                            <label className="w-16 h-16 rounded-xl border-2 border-dashed border-nature-300 flex items-center justify-center cursor-pointer text-nature-400 text-2xl hover:bg-nature-50 dark:hover:bg-nature-800 dark:hover:text-nature-200 hover:border-nature-400 transition-colors">
                                                +
                                                <input
                                                    type="file"
                                                    accept="image/*"
                                                    multiple
                                                    className="hidden"
                                                    onChange={(e) => {
                                                        // Several in one go, up to the room left, each through the same 800 px redraw, in the order picked.
                                                        const files = Array.from(e.target.files ?? []);
                                                        e.target.value = '';
                                                        if (files.length === 0) return;
                                                        const before = editPhotos.length;
                                                        void pickedPostPhotos(files, 5 - before).then((picked) => {
                                                            if (picked.photos.length > 0) setEditPhotos(prev => [...prev, ...picked.photos].slice(0, 5));
                                                            // The photos this pick added open Adjust by themselves (Marty, 28 Nov 2026); the post's own never do.
                                                            editFocus.added(picked.photos);
                                                            noteEditPhotosLeftOut(picked.leftOut, Math.min(5, before + picked.photos.length));
                                                        });
                                                    }}
                                                />
                                            </label>
                                        )}
                                    </div>
                                    <PhotosLeftOut leftOut={editPhotosLeftOut} />
                                    {editPhotos.length > 0 && (
                                        <p className="m-0 mt-1 text-sm text-nature-600 dark:text-nature-300">{t('Tap a photo to choose what its card shows.')}</p>
                                    )}
                                    {editFocus.adjusting !== null && editPhotos.includes(editFocus.adjusting) && (
                                        <PhotoFocusDialog
                                            src={editFocus.adjusting}
                                            focus={editFocus.at(editFocus.adjusting)}
                                            step={editFocus.step}
                                            onCancel={editFocus.close}
                                            onDone={editFocus.done}
                                            onSkip={editFocus.skip}
                                        />
                                    )}
                                </div>

                                {/* Save/Cancel */}
                                <div className="flex gap-2">
                                    <button
                                        onClick={() => setEditMode(false)}
                                        className="flex-1 py-3 is-bold rounded-xl border border-nature-300 text-nature-600 bg-white hover:bg-nature-50 dark:bg-nature-900 dark:text-nature-200 dark:border-nature-600 dark:hover:bg-nature-800 transition-colors text-[15px] font-bold shadow-sm"
                                    >
                                        {t('Cancel')}
                                    </button>
                                    <button
                                        onClick={async () => {
                                            if (!identity || !selectedPost || !editTitle.trim()) return;
                                            if (selectedPost.photos && selectedPost.photos.length > 0 && editPhotos.length === 0) {
                                                setError(t('Add a photo first'));
                                                return;
                                            }
                                            // The price in the language's decimal mark, to whole hundredths (core parseHundredths): fr "12,5"
                                            // is 1,250, never saved as 0; a third decimal is refused in words. An empty box is 0, as before.
                                            const price = priceMarked ? null : parseHundredths(editCredits);
                                            if (price && !price.ok && price.refusal !== 'empty') { setError(amountRefusalWords(price.refusal)); return; }
                                            // Priced for each one: how many, and the price for all of them, held to the node's own rules (core
                                            // per-item-form). An empty price box is 0 here, as it is for every unit, so a Free listing is checked as one.
                                            if (editEach && editItemLoading) return;
                                            const itemSave = editEach
                                                ? perItemEditFields({ price: editCredits.trim() === '' ? '0' : editCredits, count: editItemCount, lot: editItemLot }, editStoredItems, editLotTouched)
                                                : null;
                                            if (itemSave && !itemSave.ok) {
                                                setEditItemRefusal({ field: itemSave.refusal.field, text: itemSave.refusal.text });
                                                setError(itemSave.refusal.text);
                                                return;
                                            }
                                            setEditItemRefusal(null);
                                            setSaving(true);
                                            try {
                                                const startedIn = (editShop.kind === 'open' || editShop.kind === 'paused') && editShop.inShop;
                                                const shopId = await shopIdForEdit(editShop, startedIn, editType === 'offer' && editInShop);
                                                const tagsChanged = storedPostTags(editTags) !== storedPostTags(editTagsFrom.current);
                                                const freeTagsChanged = storedFreeTags(editFreeTags) !== storedFreeTags(editFreeTagsFrom.current);
                                                const effectiveReach: PostReach = (editReach === 'peers' && editReachPeers.length === 0) ? 'local' : editReach;
                                                const result = await updateMarketplacePost(selectedPost.id, identity.publicKey, {
                                                    type: selectedPost.type as 'offer' | 'need',
                                                    category: editCategory,
                                                    title: editTitle.trim(),
                                                    description: editDescription.trim(),
                                                    price_c: price?.ok ? price.value : 0,
                                                    priceType: priceMarked ? 'fixed' : (editEach ? 'each' : editUnit),
                                                    ...(itemSave && itemSave.ok ? itemSave.fields : {}),
                                                    repeatable: editEach ? false : (isEditLendable ? true : editRepeatable),
                                                    cashAlsoNeeded: editCashAlsoNeeded,
                                                    ...(editLat != null && editLng != null ? { lat: editLat, lng: editLng } : {}),
                                                    ...(isEditPublicLocal && reachablePeerList.length > 0 && editReachTouchedRef.current ? {
                                                        reach: effectiveReach,
                                                        ...(effectiveReach === 'peers' ? { reachPeers: editReachPeers } : {}),
                                                    } : {}),
                                                    photos: editPhotos,
                                                    // Each photo's focus, only when the member changed one here (null clears it).
                                                    ...(editFocus.touched ? { photoFocus: editFocus.forPhotos(editPhotos) } : {}),
                                                    ...(tagsChanged ? { tags: editTags } : {}),
                                                    ...(freeTagsChanged ? { freeTags: editFreeTags } : {}),
                                                    ...(shopId !== undefined ? { shopId } : {}),
                                                });
                                                setSelectedPost(result.post);
                                                setEditMode(false);
                                                refresh();
                                            } catch (e: any) {
                                                if (e?.code === 'units_changed' && typeof e.unitsLeft === 'number') {
                                                    // A take-up landed while the seller edited (§2.5): the count box now shows what is left, the save is
                                                    // made against it, and the seller is told to check the number and save again. Nothing of this save was written.
                                                    // The price-for-all box is read again for that count (core): one the seller did not touch showed the stored
                                                    // price because it was for the old count, and sent back unchanged the node would keep it for that number.
                                                    const text = perItemRefusalText({ code: 'units_changed', count: e.unitsLeft });
                                                    const after = perItemAfterUnitsChanged(editItemStored?.lot ?? null, e.unitsLeft, editItemLot, editLotTouched);
                                                    setEditItemStored(after.stored);
                                                    setEditItemCount(after.count);
                                                    setEditItemLot(after.lot);
                                                    setEditItemRefusal({ field: 'count', text });
                                                    setError(text);
                                                } else {
                                                    setError(e.message || t('Failed to save'));
                                                }
                                            } finally {
                                                setSaving(false);
                                            }
                                        }}
                                        disabled={saving || editItemLoading || !editTitle.trim() || Boolean(selectedPost.photos && selectedPost.photos.length > 0 && editPhotos.length === 0)}
                                        className={`flex-1 py-3 rounded-xl font-bold text-[15px] transition-colors shadow-sm ${
                                            saving || editItemLoading || !editTitle.trim() || Boolean(selectedPost.photos && selectedPost.photos.length > 0 && editPhotos.length === 0) ? 'bg-nature-300 text-white cursor-not-allowed' : 'bg-bp-cta-fill hover:bg-bp-cta-hover text-bp-cta-on'
                                        }`}
                                    >
                                        {saving ? t('Saving...') : t('💾 Save')}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* What went wrong with a step above, under the action it came from rather than at the foot of the page. */}
                {error && (
                    <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl p-3 mt-4 text-red-600 dark:text-red-300 text-sm text-center shadow-sm">
                        {error}
                    </div>
                )}
                    </div>

                    {/*
                      * 8. The photos, under the action: the first 4:3 at the column's width under the shell's corners, any others
                      * small under it; a click shows each whole in the lightbox, as before. No photo: the category's tile, 3:1,
                      * inside the column. Its 4 below makes 16 to the quiet row on a phone; from 768 px the photos take the left
                      * column, spanning the three rows.
                      */}
                    {hasPhoto ? (
                        <div data-testid="listing-photos" className="flex flex-col gap-2 min-w-0 mb-1 md:mb-0 md:col-start-1 md:row-start-1 md:row-span-3">
                            <button
                                type="button"
                                data-testid="listing-photo-open"
                                onClick={(e) => openPhoto(0, e.currentTarget)}
                                aria-label={photoLabel(0)}
                                className={`block w-full aspect-[4/3] rounded-[14px] ${PHOTO_BUTTON}`}
                            >
                                <img src={photos[0]} alt={t('photo {n}', { n: 1 })} className="block w-full h-full object-cover" />
                            </button>
                            {photos.length > 1 && (
                                <div data-testid="listing-photos-more" className="flex flex-wrap gap-2 min-w-0">
                                    {photos.slice(1).map((photo, j) => (
                                        <button
                                            key={j + 1}
                                            type="button"
                                            onClick={(e) => openPhoto(j + 1, e.currentTarget)}
                                            aria-label={photoLabel(j + 1)}
                                            className={`block w-20 aspect-[4/3] shrink-0 rounded-lg ${PHOTO_BUTTON}`}
                                        >
                                            <img src={photo} alt={t('photo {n}', { n: j + 2 })} className="block w-full h-full object-cover" />
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    ) : (
                        <div data-testid="listing-tile-banner" className="w-full aspect-[3/1] mb-1 rounded-[14px] overflow-hidden">
                            <CategoryTile
                                category={selectedPost.category}
                                kind={(selectedPost.type as string) === 'event' ? 'event' : 'listing'}
                                size="banner"
                            />
                        </div>
                    )}

                    <div data-testid="listing-body" className={`flex flex-col gap-4 min-w-0 ${hasPhoto ? 'md:col-start-2 md:row-start-3' : ''}`}>
                        {/*
                          * 9. The quiet row: Message (for anyone but its author) and Share with its menu of the
                          * ways (front doors S6, DW2), in the neutral outline, as the event page's chat, Share and Add to calendar.
                          */}
                        <div className="flex flex-col gap-1.5 min-w-0">
                            <SharePostButtons
                                post={selectedPost}
                                isMember={isMember}
                                lead={!isOwnPost ? (
                                    <button
                                        type="button"
                                        data-testid="listing-message"
                                        onClick={handleMessageAuthor}
                                        disabled={messaging || isRemotePost}
                                        className={`grow basis-auto break-words ${PAGE_BUTTON.quiet}`}
                                    >
                                        {messaging ? t('Opening chat...') : t('💬 Message')}
                                    </button>
                                ) : undefined}
                            />
                            {!isOwnPost && isRemotePost && (
                                <p className={`m-0 ${PAGE_TYPE.note} ${PAGE_INK.secondary}`}>
                                    {t("This post is from another community — messaging across communities isn't available yet.")}
                                </p>
                            )}
                            {bodyError?.at === 'message' && (
                                <p data-testid="listing-message-error" role="alert" className="m-0 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl p-3 text-red-600 dark:text-red-300 text-sm text-center">{bodyError.words}</p>
                            )}
                        </div>

                        {/* 10. The description and the tags: reading comes after the action (Marty's pick 1). */}
                        {selectedPost.description && (
                            <p dir="auto" data-testid="listing-description" className={`m-0 ${PAGE_TYPE.description} ${PAGE_INK.body} whitespace-pre-wrap break-words`}>
                                {selectedPost.description}
                            </p>
                        )}
                        <PostTagChips tags={selectedPost.tags} freeTags={selectedPost.freeTags} onPick={openTag} onPickFree={openFree} />
                        {forumHere && <ForumLinkedTopics kind="listing" id={selectedPost.id} heading={t(LINK_WORDS.talkedAbout)} onOpenTopic={(id) => onNavigate?.('forum-topic', id)} />}

                        {/* 11. Posted by: components/AuthorCard.tsx, the one box an event's "Hosted by" is too, with the listing's bio,
                            contact line and shop inside it. */}
                        <AuthorCard
                            label={t('Posted by')}
                            pubkey={selectedPost.authorPublicKey}
                            callsign={selectedPost.authorCallsign}
                            avatarUrl={authorProfile?.avatar}
                            loadingAvatar={loadingProfile}
                            ratings={authorAvgRating}
                            onOpen={() => { if (onOpenProfile) onOpenProfile(selectedPost.authorPublicKey); }}
                            details={<>
                                {authorProfile?.bio && (
                                    <p dir="auto" className="text-sm text-nature-600 dark:text-nature-400 leading-snug mb-0">
                                        {authorProfile.bio}
                                    </p>
                                )}
                                {authorProfile?.contact && authorProfile.contact.visibility !== 'hidden' && (
                                    <p className="text-xs text-nature-700 dark:text-nature-300 mt-2 font-medium bg-oat-50 dark:bg-nature-900 px-2 py-1 rounded-lg inline-block max-w-full [overflow-wrap:anywhere] border border-nature-100 dark:border-nature-800">
                                        📧 {authorProfile.contact.value}
                                    </p>
                                )}
                            </>}
                        >
                            {selectedPost.shopId && (
                                <div className="mt-2 pt-2 border-t border-nature-100 dark:border-nature-800">
                                    <button
                                        type="button"
                                        onClick={() => onNavigate?.('shop', selectedPost.shopId!)}
                                        data-testid="post-shop-link"
                                        className="flex items-center gap-2 text-sm font-semibold text-bp-ink-brand hover:underline bg-transparent border-0 p-0 cursor-pointer"
                                    >
                                        <span aria-hidden="true">🏪</span>
                                        <span>{t('View shop')}</span>
                                    </button>
                                </div>
                            )}
                            {/* Where anyone can join, another member reads this place to about 1 km (DESIGN-global-member-privacy-fable.md
                                §4): said here, so a pin on the map is never taken for the door. */}
                            {placeShownRoughly(selectedPost, identity?.publicKey, openMembership) && (
                                <p data-testid="rough-place-line" className="m-0 mt-2 text-sm text-nature-600 dark:text-nature-300 leading-snug break-words">
                                    {t(PLACE_WORDS.roughPlace, { name: selectedPost.authorCallsign })}
                                </p>
                            )}
                        </AuthorCard>

                        {/* 12. The rest: the author's show-on-global row, and a convenor's box. */}
                        {!!identity && selectedPost.authorPublicKey === identity.publicKey && (
                            <ShowOnGlobalHostRow
                                post={selectedPost}
                                identity={identity}
                                enabled={(selectedPost.audienceScope ?? 'public') === 'public' && !selectedPost.originNode && !selectedPost.shownCopy
                                    && typeof selectedPost.lat === 'number' && typeof selectedPost.lng === 'number' && ['active', 'paused', 'pending'].includes(selectedPost.status)}
                                listing
                            />
                        )}

                        {/* Convenor Post Moderation (Item 10) */}
                        {!isOwnPost && Boolean(selectedPost.targetGroupId && userGroups.some(g => g.id === selectedPost.targetGroupId && (g.viewerRole === 'convenor' || (g as any).isConvenor))) && (
                            <div className="p-4 rounded-2xl border border-emerald-300 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/20 space-y-2">
                                <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                                    {t('🛡️ Convenor Moderation ({group})', { group: selectedPost.targetGroupName || t('Group') })}
                                </p>
                                <button
                                    onClick={async () => {
                                        const question = selectedPost.targetGroupName
                                            ? t('Delete this post as Convenor of {group}? This action cannot be undone.', { group: selectedPost.targetGroupName })
                                            : t('Delete this post as Convenor of the group? This action cannot be undone.');
                                        if (!confirm(question)) return;
                                        setDeleting(selectedPost.id);
                                        try {
                                            await deleteGroupPost(selectedPost.targetGroupId!, selectedPost.id);
                                            setSelectedPost(null);
                                            setSelectedTxId(null);
                                            refresh();
                                        } catch (e: any) {
                                            setBodyError({ at: 'convenor', words: e.message || t('Failed to delete post as convenor') });
                                        } finally {
                                            setDeleting(null);
                                        }
                                    }}
                                    disabled={deleting === selectedPost.id}
                                    className={`w-full py-3 rounded-xl border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 font-bold text-sm hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors ${
                                        deleting === selectedPost.id ? 'opacity-50 cursor-not-allowed' : ''
                                    }`}
                                >
                                    {deleting === selectedPost.id ? t('Deleting...') : t('🗑️ Delete Group Post (Convenor)')}
                                </button>
                                {bodyError?.at === 'convenor' && (
                                    <p data-testid="listing-convenor-error" role="alert" className="m-0 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl p-3 text-red-600 dark:text-red-300 text-sm text-center">{bodyError.words}</p>
                                )}
                            </div>
                        )}

                        {/* 13. Report, and Block beside it for a member, last and small, as the event page has them: for anyone but its author. */}
                        {!isOwnPost && (
                            <div className="flex flex-col gap-2 min-w-0">
                                <div className="flex flex-wrap items-center gap-x-6 min-w-0">
                                    <button
                                        type="button"
                                        data-testid="listing-report"
                                        onClick={() => { setShowReportForm(!showReportForm); setReportNote(null); }}
                                        aria-expanded={showReportForm}
                                        className={`self-start inline-flex items-center min-h-[48px] px-0 bg-transparent border-0 cursor-pointer hover:underline ${PAGE_TYPE.report} ${PAGE_INK.danger} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 rounded`}
                                    >
                                        {t('🚩 Report')}
                                    </button>
                                    {mayBlockAuthor && (
                                        <BlockAuthorButton
                                            me={identity!.publicKey}
                                            authorPubkey={selectedPost.authorPublicKey}
                                            name={selectedPost.authorCallsign}
                                            onBlocked={() => {
                                                setSelectedPost(null);
                                                setSelectedTxId(null);
                                                setEditMode(false);
                                                setEditPhotos([]);
                                                backOut?.onBack();
                                            }}
                                        />
                                    )}
                                </div>

                                {showReportForm && (
                                    <div className="bg-red-50 dark:bg-red-950/40 border border-red-100 dark:border-red-900 rounded-xl p-4 shadow-inner">
                                        <select
                                            value={reportReason}
                                            onChange={(e) => setReportReason(e.target.value)}
                                            className="w-full p-2.5 rounded-lg bg-white border border-red-200 text-nature-900 text-sm dark:bg-bg-input dark:text-text-primary dark:border-red-700 focus:outline-none focus:ring-2 focus:ring-red-300 cursor-pointer mb-2"
                                        >
                                            <option value="">{t('Select a reason...')}</option>
                                            {/* The one shared list (lib/reportReasons.ts), as in ReportModal: "Child safety" is told at once.
                                                Each sends its English (the node reads it); its label is shown in the member's language. */}
                                            {REPORT_REASONS.map((r, i) => <option key={r} value={r}>{t(REPORT_REASONS[i])}</option>)}
                                        </select>
                                        <p className="text-xs text-nature-800 dark:text-nature-200 mb-2">
                                            <Sentence text={t('{reason}: {hint}', { hint: t(REPORT_WORDS.childSafetyHint) })} parts={{ reason: <span className="font-bold">{t(REPORT_WORDS.childSafety)}</span> }} />
                                        </p>
                                        <button
                                            onClick={async () => {
                                                if (!identity || !selectedPost || !reportReason) return;
                                                setSubmittingReport(true);
                                                setReportNote(null);
                                                try {
                                                    await reportAbuse(identity.publicKey, selectedPost.authorPublicKey, reportReason, selectedPost.id);
                                                    setReportNote({ sent: true, text: t(REPORT_WORDS.sent) });
                                                    setShowReportForm(false);
                                                    setReportReason('');
                                                } catch (e: any) {
                                                    // The reason stays picked, so a second tap sends it again.
                                                    setReportNote({ sent: false, text: e?.message || t('Failed to submit report. Please try again.') });
                                                } finally {
                                                    setSubmittingReport(false);
                                                }
                                            }}
                                            disabled={!reportReason || submittingReport}
                                            className={`w-full py-2.5 rounded-lg font-bold text-sm transition-colors ${
                                                reportReason ? 'bg-bp-danger-fill hover:bg-bp-danger-hover text-bp-danger-on shadow-sm' : 'bg-nature-300 text-white cursor-not-allowed'
                                            }`}
                                        >
                                            {submittingReport ? t('Sending...') : t('Submit report')}
                                        </button>
                                    </div>
                                )}
                                {reportNote && (
                                    <p data-testid="report-note" role={reportNote.sent ? 'status' : 'alert'}
                                        className={`m-0 text-sm font-semibold ${reportNote.sent ? 'text-bp-ink-success' : 'text-bp-ink-danger'}`}>
                                        {reportNote.text}
                                    </p>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {lightboxState?.isOpen && (
                    <ImageLightbox
                        isOpen={lightboxState.isOpen}
                        photos={lightboxState.photos}
                        initialIndex={lightboxState.initialIndex}
                        title={lightboxState.title}
                        triggerElement={lightboxState.triggerElement}
                        onClose={() => setLightboxState(null)}
                    />
                )}
                {dealsModal}
                {acceptGates}
            </div>
        );
    }

    // "Save this search to Home": a member's search, Offers and Needs only (not under Events or Polls).
    const toSave = onSaveSearch && !isVisitor && isMember !== false
        ? marketSearchToSave({ type: typeFilter, category: categoryFilter, radiusKm: radiusSettings?.radiusKm }, searchQuery.trim() ? searchQuery : selectedFree ?? '', selectedTag || undefined) : null;
    // The category the Category chip names while one is picked.
    const filterCategory = MARKETPLACE_CATEGORIES_BY_ID.get(categoryFilter);

    // =================== LIST VIEW ===================
    return (
        <div data-testid="market-view-column" className={`px-3 md:px-6 pt-4 pb-24 ${VIEW_COLUMN[columnMode]} mx-auto w-full`}>
            {/* Radius Picker Full Screen */}
            {showRadiusPicker && (
                <Suspense fallback={<div className="flex-1 flex items-center justify-center">{t('Loading Location Services...')}</div>}>
                    <RadiusPickerPage
                        initial={radiusSettings}
                        defaultRadius={nodeConfig?.serviceRadius?.radiusKm}
                        nodeCenter={
                            typeof nodeConfig?.serviceRadius?.lat === 'number' && typeof nodeConfig?.serviceRadius?.lng === 'number'
                                ? { lat: nodeConfig.serviceRadius.lat, lng: nodeConfig.serviceRadius.lng }
                                : null
                        }
                        onApply={(settings) => {
                            setRadiusSettings(settings);
                            saveRadiusSettings(settings);
                            setShowRadiusPicker(false);
                        }}
                        onCancel={() => setShowRadiusPicker(false)}
                        onReset={() => {
                            setRadiusSettings(null);
                            clearRadiusSettings();
                            setShowRadiusPicker(false);
                        }}
                    />
                </Suspense>
            )}
            <div className="mb-0.5">
                <div className="flex gap-2 items-center">
                    {/* Search bar */}
                    <div className="flex-1 relative">
                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm opacity-40 pointer-events-none text-nature-500 dark:text-nature-400">🔍</span>
                        <input
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder={t('Search marketplace...')}
                            className="w-full py-2 pl-10 pr-4 rounded-full border border-nature-200 dark:border-nature-600 bg-white dark:bg-nature-900 text-nature-900 dark:text-white text-[14px] font-medium focus:outline-none focus:ring-2 focus:ring-terra-300 shadow-sm transition-all hover:shadow-md"
                        />
                    </div>

                    {/* Highly Important Your deals Button */}
                    {!isVisitor && (<>
                    <button
                        onClick={() => setShowDealsModal(true)}
                        className="min-h-9 min-w-0 px-3 py-1 rounded-full border border-amber-300 dark:border-amber-700 bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-400 text-xs font-black leading-tight shadow-sm transition-all flex items-center gap-1.5 hover:bg-amber-200 dark:hover:bg-amber-900/60 hover:shadow-md cursor-pointer"
                    >
                        {/* A longer language wraps inside the pill rather than pushing the view toggle off a 320 px screen. */}
                        <span className="min-w-0 break-words text-center">{t('🤝 Your deals')}</span>
                        {pendingDealsCount > 0 && (
                            <span className="bg-bp-danger-fill text-bp-danger-on text-[9px] font-black px-1.5 py-0.5 rounded-full shadow-sm">
                                {pendingDealsCount}
                            </span>
                        )}
                    </button>

                    {/* View Mode Toggle */}
                    <button
                        onClick={() => setViewMode(v => {
                            const next = v === 'grid' ? 'list' : (v === 'list' ? 'compact' : 'grid');
                            try { localStorage.setItem('marketplace_view_mode', next); } catch {}
                            return next;
                        })}
                        className="w-9 h-9 rounded-full flex-shrink-0 border bg-white dark:bg-nature-900 border-nature-200 dark:border-nature-800 text-nature-600 dark:text-nature-300 hover:bg-oat-50 dark:hover:bg-nature-800 transition-colors shadow-sm flex items-center justify-center text-md hover:shadow-md cursor-pointer"
                        title={viewMode === 'grid' ? t('Switch to List View') : (viewMode === 'list' ? t('Switch to Compact View') : t('Switch to Card View'))}
                        aria-label={viewMode === 'grid' ? t('Switch to List View') : (viewMode === 'list' ? t('Switch to Compact View') : t('Switch to Card View'))}
                    >
                        {viewMode === 'grid' ? '⊞' : (viewMode === 'list' ? '☰' : '▤')}
                    </button>
                    </>)}
                </div>
                {(selectedTag || selectedFree) && (() => {
                    const label = selectedFree ?? tagIndex().label(selectedTag ?? '');
                    if (!label) return null;
                    return (
                        <div className="flex items-center gap-1.5 mt-2">
                            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700">
                                #{label}
                                <button
                                    type="button"
                                    onClick={() => { setSelectedTag(null); setSelectedFree(null); }}
                                    className="min-h-[44px] min-w-[44px] flex items-center justify-center hover:text-emerald-950 dark:hover:text-white font-bold ml-1 cursor-pointer"
                                    aria-label={t('Clear tag filter')}
                                >
                                    ✕
                                </button>
                            </span>
                        </div>
                    );
                })()}
                {toSave && (
                    <button
                        type="button"
                        data-testid="market-save-search"
                        aria-label={saveSearchLabel(toSave.q)}
                        onClick={() => onSaveSearch!(toSave)}
                        className="mt-1.5 w-full min-h-[44px] px-3 py-2 rounded-xl border border-border-primary bg-bg-card text-text-primary text-sm font-bold flex items-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill"
                    >
                        <span aria-hidden="true" className="text-text-primary text-base leading-none">＋</span>
                        <span className="min-w-0 flex-1 text-left break-words">{t(SAVE_SEARCH_LINES.button)}</span>
                    </button>
                )}

                {/* Row 2: Full-Width Type Segmented Control. Six types: two rows of three on a phone, so every type
                    stays on screen at 320px with large text; one row from sm up. */}
                <div data-testid="feed-type-filter" className="w-full bg-nature-100 dark:bg-nature-900/60 rounded-2xl p-0.5 grid grid-cols-3 sm:grid-cols-6 gap-0.5 mt-0.5 mb-1 shadow-inner border border-nature-200/50 dark:border-nature-800/40">
                    {(['all', 'for-you', 'offer', 'need', 'event', 'poll'] as const).map((kind) => {
                        const isSelected = typeFilter === kind;
                        let activeStyles = 'bg-nature-800 dark:bg-white text-white dark:text-nature-900 border border-nature-900/10 shadow-sm scale-[1.01]';
                        if (kind === 'offer') activeStyles = 'bg-bp-commit-fill text-bp-commit-on border border-emerald-700/25 shadow-sm scale-[1.01]';
                        if (kind === 'need') activeStyles = 'bg-bp-cta-fill text-bp-cta-on border border-terra-700/25 shadow-sm scale-[1.01]';
                        if (kind === 'poll') activeStyles = 'bg-purple-600 dark:bg-purple-600 text-white border border-purple-700/25 shadow-sm scale-[1.01]';
                        if (kind === 'event') activeStyles = 'bg-violet-700 dark:bg-violet-600 text-white border border-violet-800/25 shadow-sm scale-[1.01]';
                        if (kind === 'for-you') activeStyles = 'bg-violet-600 dark:bg-violet-600 text-white border border-violet-700/25 shadow-sm scale-[1.01]';

                        return (
                            <button
                                key={kind}
                                aria-pressed={isSelected}
                                onClick={() => setTypeFilter(typeFilter === kind ? 'all' : kind)}
                                // A word longer than the English wraps inside its pill rather than running into the next
                                // one (words S3); the English fits on one line as before.
                                className={`min-w-0 min-h-[48px] px-1 py-1.5 text-center rounded-xl text-xs font-black break-words transition-all duration-305 flex items-center justify-center gap-1 border-0 cursor-pointer ${
                                    isSelected 
                                        ? activeStyles 
                                        : 'bg-transparent text-nature-500 dark:text-nature-400 hover:text-nature-800 dark:hover:text-nature-200 hover:bg-white/40 dark:hover:bg-nature-800/30'
                                }`}
                            >
                                {t(TYPE_PILL_WORDS[kind])}
                            </button>
                        );
                    })}
                </div>

                {/* Row 2.5: Secondary Action & Filter Chips. Under Events only the group choice stays: beans only,
                    new members and the pricing guide are about listings. */}
                <div className="flex flex-wrap items-center gap-2 my-1.5">
                    {/* The Pulse's door, first in this row under every pill (DESIGN-pulse-home-fable.md §3.1, P3; Marty's
                        pick 1 of 14 Nov 2026): the phone's is in its title row, which the web's Market has none of. Blue,
                        the Pulse card's band on Home; it asks the node for nothing until tapped. Members only, as reading is. */}
                    {!isVisitor && (
                        <button
                            type="button"
                            data-testid="market-pulse-door"
                            aria-label={t('Open the Pulse')}
                            onClick={() => onNavigate?.('pulse')}
                            className="min-h-[44px] px-3.5 rounded-full text-xs font-black cursor-pointer border-0 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill"
                            style={{ backgroundColor: 'var(--bp-card-blue-tint)', color: 'var(--bp-card-blue-ink)' }}
                        >
                            {t('📡 Pulse ›')}
                        </button>
                    )}
                    {typeFilter !== 'event' && !isVisitor && (<>
                    {!priceMarked && (
                    <button
                        onClick={() => {
                            const next = !beansOnly;
                            setBeansOnly(next);
                            localStorage.setItem('bp_beans_only', String(next));
                        }}
                        aria-pressed={beansOnly}
                        className={`px-2.5 py-1 rounded-xl text-[11px] font-black transition-all cursor-pointer border ${
                            beansOnly
                                ? 'bg-bp-commit-fill text-bp-commit-on border-emerald-700/25 shadow-sm'
                                : 'bg-transparent text-nature-500 dark:text-nature-400 border-nature-200 dark:border-nature-800 hover:text-nature-800 dark:hover:text-nature-200'
                        }`}
                        title={t('Hide listings that also need cash for fuel or materials')}
                    >
                        {beansOnly ? t('🫘 Beans only ✓') : t('🫘 Beans only')}
                    </button>
                    )}

                    {!priceMarked && (
                    <button
                        onClick={() => setFoundingOnly(v => !v)}
                        aria-pressed={foundingOnly}
                        className={`px-3 py-1 rounded-full text-xs font-extrabold border transition-colors cursor-pointer ${
                            foundingOnly
                                ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 border-emerald-400'
                                : 'bg-white dark:bg-nature-900 text-emerald-700 dark:text-emerald-400 border-emerald-300/50 hover:bg-emerald-50 dark:hover:bg-emerald-900/20'
                        }`}
                    >
                        {foundingOnly ? t('🌱 New members ✓') : t('🌱 New members')}
                    </button>
                    )}

                    {!priceMarked && (
                    <button
                        onClick={() => setShowPricingGuide(true)}
                        className="px-3 py-1 rounded-full text-xs font-extrabold border transition-colors cursor-pointer bg-white dark:bg-nature-900 text-indigo-700 dark:text-indigo-300 border-indigo-300/50 hover:bg-indigo-50 dark:hover:bg-indigo-900/20"
                        title={t('Browse benchmark community prices')}
                    >
                        {t('💡 Pricing Guide')}
                    </button>
                    )}
                    </>)}

                    {userGroups.length > 0 && (
                        <div className="relative inline-block">
                            <select
                                value={groupFilter}
                                onChange={(e) => setGroupFilter(e.target.value)}
                                className={`px-2.5 py-1 rounded-xl text-[11px] font-black transition-all cursor-pointer border ${
                                    groupFilter !== 'all'
                                        ? 'bg-bp-commit-fill text-bp-commit-on border-emerald-700/25 shadow-sm'
                                        : 'bg-white dark:bg-nature-900 text-nature-600 dark:text-nature-400 border-nature-200 dark:border-nature-600'
                                }`}
                                aria-label={t('Filter feed by group')}
                            >
                                <option value="all">{t('👥 All Groups & Public')}</option>
                                {userGroups.map((g) => (
                                    <option key={g.id} value={g.id}>
                                        👥 {g.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}
                </div>

                {/* Under Events: the map's date chips in place of Category and Distance (same as the phone, #895). */}
                {typeFilter === 'event' && (
                    <div
                        role="group"
                        aria-label={t('Filter events by date')}
                        className="flex flex-nowrap items-center gap-2 overflow-x-auto overscroll-x-contain mt-0.5 mb-2.5 pb-0.5"
                        style={{ scrollbarWidth: 'none' }}
                    >
                        <div
                            data-testid="feed-event-window-chips"
                            className="flex flex-nowrap items-center gap-2"
                        >
                            {EVENT_WINDOWS.map(w => (
                                <button
                                    key={w.id}
                                    type="button"
                                    aria-pressed={feedEventWindow === w.id}
                                    onClick={() => setFeedEventWindow(w.id)}
                                    className={`flex-shrink-0 whitespace-nowrap min-h-[48px] px-3.5 rounded-full border text-sm font-bold transition-colors cursor-pointer ${
                                        feedEventWindow === w.id
                                            ? 'bg-violet-700 border-violet-700 text-white'
                                            : 'bg-white dark:bg-nature-900 border-nature-200 dark:border-nature-700 text-nature-800 dark:text-oat-50'
                                    }`}
                                >
                                    {t(EVENT_WINDOW_WORDS[w.id])}
                                </button>
                            ))}
                        </div>
                        <button
                            type="button"
                            data-testid="market-calendar-button"
                            aria-label={t('Calendar')}
                            onClick={() => onNavigate?.('map-calendar')}
                            className="flex-shrink-0 min-h-[48px] min-w-[48px] px-3.5 rounded-full border text-sm font-bold shadow-sm transition-colors flex items-center justify-center cursor-pointer bg-white dark:bg-nature-900 border-nature-200 dark:border-nature-700 text-nature-800 dark:text-oat-50 hover:bg-oat-50 dark:hover:bg-nature-800"
                        >
                            <svg data-calendar-icon width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
                                <path d="M3.5 10h17M8 3v4M16 3v4" />
                                <circle cx="8.5" cy="14.5" r="0.6" fill="currentColor" />
                                <circle cx="12" cy="14.5" r="0.6" fill="currentColor" />
                                <circle cx="15.5" cy="14.5" r="0.6" fill="currentColor" />
                            </svg>
                        </button>
                    </div>
                )}

                {/* Row 3: Symmetrical Filter Dropdowns (50% / 50% split) */}
                {typeFilter !== 'event' && (
                <div className="grid grid-cols-2 gap-2 mt-0.5 mb-2.5">
                    {/* Category Dropdown Button */}
                    <button
                        onClick={() => setShowCategoryPicker(true)}
                        className={`w-full py-2 rounded-2xl border text-xs font-black transition-all duration-300 flex items-center justify-center gap-1.5 cursor-pointer hover:shadow-sm ${
                            categoryFilter !== 'all'
                                ? 'bg-indigo-600 border-indigo-700 text-white shadow-soft dark:bg-indigo-600 dark:border-indigo-500'
                                : 'bg-white dark:bg-nature-950 border-nature-200 dark:border-nature-700 text-nature-600 dark:text-nature-300 hover:bg-oat-50 dark:hover:bg-nature-900/60'
                        }`}
                    >
                        {(MARKETPLACE_CATEGORIES_BY_ID.get(categoryFilter)?.emoji) || '🏷️'}
                        <span className="min-w-0 break-words text-center leading-tight">
                            {categoryFilter !== 'all' ? (filterCategory ? t(filterCategory.label) : undefined) : t('Category')}
                        </span>
                        {categoryFilter !== 'all' ? (
                            <span
                                role="button"
                                tabIndex={0}
                                aria-label={t('Clear category filter')}
                                onClick={(e) => { e.stopPropagation(); setCategoryFilter('all'); }}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setCategoryFilter('all'); } }}
                                className="ml-1 bg-white/20 hover:bg-white/30 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                            >
                                ✕
                            </span>
                        ) : (
                            <span className="text-[8px] text-nature-600 dark:text-nature-400 ml-0.5">▼</span>
                        )}
                    </button>

                    {/* Distance Dropdown Button */}
                    <button
                        onClick={() => setShowRadiusPicker(true)}
                        className={`w-full py-2 rounded-2xl border text-xs font-black transition-all duration-300 flex items-center justify-center gap-1.5 cursor-pointer hover:shadow-sm ${
                            radiusSettings
                                ? 'bg-bp-gold-fill border-bp-gold-fill text-bp-gold-on shadow-soft'
                                : 'bg-white dark:bg-nature-950 border-nature-200 dark:border-nature-700 text-nature-600 dark:text-nature-300 hover:bg-oat-50 dark:hover:bg-nature-900/60'
                        }`}
                    >
                        <span>📍</span>
                        <span className="min-w-0 break-words text-center leading-tight">
                            {radiusSettings ? (radiusSettings.radiusKm < 1 ? t('{n}m', { n: Math.round(radiusSettings.radiusKm * 1000) }) : t('{n}km', { n: radiusSettings.radiusKm })) : t('Distance')}
                        </span>
                        {radiusSettings ? (
                            <span
                                role="button"
                                tabIndex={0}
                                aria-label={t('Clear distance filter')}
                                onClick={(e) => { e.stopPropagation(); setRadiusSettings(null); clearRadiusSettings(); }}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setRadiusSettings(null); clearRadiusSettings(); } }}
                                className="ml-1 bg-white/20 hover:bg-white/30 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                            >
                                ✕
                            </span>
                        ) : (
                            <span className="text-[8px] text-nature-600 dark:text-nature-400 ml-0.5">▼</span>
                        )}
                    </button>
                </div>
                )}
            </div>

                {/* Connected Communities — multi-toggle (only if peer nodes exist) */}
                {peerNodes.length > 0 && (
                    <div className="flex gap-2 mt-2 overflow-x-auto pb-1 scrollbar-hide">
                        <span className="px-3 py-1.5 rounded-lg border-2 border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-black uppercase tracking-widest whitespace-nowrap inline-flex items-center shadow-sm">
                            {t('🏠 Internal')}
                        </span>
                        {peerNodes.map(peer => {
                            const isOn = enabledPeers.has(peer.publicUrl);
                            return (
                                <button
                                    key={peer.publicUrl}
                                    onClick={() => { setEnabledPeers(togglePeer(enabledPeers, peer.publicUrl)); }}
                                    className={`px-3 py-1.5 rounded-lg border-2 text-xs font-bold cursor-pointer whitespace-nowrap transition-all shadow-sm ${
                                        isOn ? 'border-indigo-400 dark:border-indigo-600 bg-indigo-100 dark:bg-indigo-900/40 text-indigo-800 dark:text-indigo-300' : 'border-nature-200 dark:border-nature-800 bg-white/50 dark:bg-nature-950/50 text-nature-500 dark:text-nature-400'
                                    }`}
                                >
                                    {isOn ? '🌐' : '○'} {peer.callsign}
                                </button>
                            );
                        })}
                    </div>
                )}

            {/* Not a member here: a local community's listings are its members' */}
            {membersOnly && <MembersOnlyListings />}

            {/* The list couldn't be read: the line, and Try again (the list it had stays under it). */}
            {loadError && (
                <div className="mb-4">
                    <ReadFailed testId="market-read-failed" message={loadError} onRetry={() => { refresh().catch(() => {}); }} />
                </div>
            )}

            {/* Error */}
            {error && (
                <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl p-3 mb-4 text-red-600 dark:text-red-300 text-sm text-center shadow-sm">
                    {error}
                </div>
            )}
            {postLinkNotice && (
                <div role="status" className="bg-nature-50 dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-xl p-3 mb-4 text-nature-700 dark:text-nature-200 text-sm text-center shadow-sm flex items-center justify-center gap-2">
                    <span>{postLinkNotice}</span>
                    <button type="button" onClick={() => setPostLinkNotice(null)} aria-label={t('Dismiss')} className="min-w-[32px] min-h-[32px] font-bold">✕</button>
                </div>
            )}


            {/* One line about Learn while words are typed and it has a match; never a page among the listings (slice K2). */}
            {!isVisitor && isMember !== false && !membersOnly && showsLearn(learnMode) && searchQuery.trim() && (
                <LearnSearchLine words={searchQuery} mode={learnMode} onOpen={(words) => onNavigate?.('learn-search', words)} />
            )}

            {/* Posts */}
            {loading ? (
                <p className="text-nature-500 text-center py-8">{t('Loading...')}</p>
            ) : membersOnly ? null : (() => {
                let filtered = clientFilter(searchResults !== null ? searchRows(searchResults, posts, searchQuery) : posts);

                // Pinned block (scratch/fable-design/DESIGN-pinning-fable.md §0.2, §2.4, §2.9):
                // A pin rises within what the member asked to see (clientFilter already applied).
                // Under search, tags, or member-picked distance (near.from === 'setting' or radiusSettings),
                // the pinned block is suppressed (departure 3 from PR #2754).
                const isUnderNarrowing = Boolean(searchQuery.trim()) || searchResults !== null || Boolean(selectedTag) || Boolean(selectedFree) || Boolean(radiusSettings) || near?.from === 'setting';
                // The time now, not the timer's clock: that stands still in a tab with no pin ahead of it.
                const drawnAt = Date.now();
                const livePins = !isUnderNarrowing ? filtered.filter(p => pinLive(p as any, drawnAt)) : [];
                livePins.sort((a, b) => {
                    const timeA = Date.parse((a as any).pinnedAt || (a as any).pinned_at || a.createdAt || '') || 0;
                    const timeB = Date.parse((b as any).pinnedAt || (b as any).pinned_at || b.createdAt || '') || 0;
                    return timeB - timeA;
                });
                const pinnedPosts = livePins.slice(0, PINS_MAX);
                const pinnedIds = new Set(pinnedPosts.map(p => p.id));

                // The Market's order, one rule on both apps (core market-order, DESIGN-market-order-fable.md): the newest listed
                // first, an event or an open poll listed again the day before its moment, no author past two places in a day
                // until the others have had theirs. Pinned posts are out of the stream, so they never count towards that.
                // Where the node's order stands, it is kept: under Events (soonest first, the date chips) and under a search or a
                // tag (its ranking). The pinned posts follow in `filtered`, for what counts or fills, and are left out of what the
                // list draws (`unpinnedFiltered`).
                // A visitor's list draws no pinned block (it is the one list below), so for them pins stay in the stream.
                const orderNow = Date.now();
                const outOfStream = visitor ? new Set<string>() : pinnedIds;
                const rest = filtered.filter(p => !outOfStream.has(p.id));
                const unpinnedFiltered = typeFilter === 'event' || searchResults !== null ? rest : marketOrder(rest, orderNow);
                filtered = [...unpinnedFiltered, ...(visitor ? [] : pinnedPosts)];

                // The fill beneath a short nearby list (see clientFilter): none of them already shown. Pending while the read is
                // out; nothing if it failed or came back empty.
                const fillRead = fillWanted && elsewhere?.key === fillKey ? elsewhere.posts : undefined;
                const fillRows = fillRead ? elsewhereFill(filtered, clientFilter(fillRead)) : [];
                const fillPending = fillWanted && elsewhere?.key !== fillKey;

                // Distance on a card: the node's, where it read from a point, else from the centre the viewer picked for
                // "near me" (§3).
                const eventDistance = distanceOf;

                // Listings posted today — the local calendar day, not the last 24 hours (a post from 11 pm last
                // night is not "today" at 9 am). Events are not listings; their cards carry their own date.
                const startOfToday = new Date();
                startOfToday.setHours(0, 0, 0, 0);
                const freshTodayCount = posts.filter(post => {
                    if (post.status !== 'active' || post.type === 'event') return false;
                    if (identity && (post.authorPublicKey === identity.publicKey || (post as any).author_pubkey === identity.publicKey)) return false;
                    return new Date(post.createdAt || (post as any).created_at).getTime() >= startOfToday.getTime();
                }).length;
                const shouldShowFreshBanner = freshBanner.shouldShow(dismissedFresh, freshTodayCount);
                const dismissFreshBanner = () => {
                    const stored = recordFreshBannerDismissal(freshTodayCount);
                    setDismissedFresh(stored);
                    try {
                        localStorage.setItem('bp_dismissed_fresh_count', stored);
                    } catch {}
                };

                // A few example cards while the Market is nearly empty, where the node asks for them
                // (lib/example-listings.ts): never under a search or a filter, and never in the posts themselves, so
                // nothing counts them, opens them or pins them. Before the empty state, or after the real listings.
                // Where the list was read from, on a node that reads by area (lib/listings-near): one line, and always a
                // way to the rest (DESIGN-global-sync-by-area §5, never a dead end). Under Events the list is not cut.
                const nearLine = !isVisitor && nearbyListings && nearKnown && typeFilter !== 'event' ? (
                    <p data-testid="market-near-line" className="m-0 mb-2 px-1 text-sm text-nature-600 dark:text-nature-300 flex flex-wrap items-center gap-x-2 gap-y-1">
                        {near?.from === 'area' ? (
                            <>
                                <span>{t('Newest within {distance} of your area.', { distance: formatDistance(near.circle.radiusKm) })}</span>
                                <button type="button" onClick={() => setEverywhere(true)} className="min-h-[44px] px-2 font-bold underline text-nature-800 dark:text-nature-100 cursor-pointer">{t('Show everywhere')}</button>
                            </>
                        ) : near ? (
                            // Not the setting's label: the picker sets it to "<n>km radius", never a place's name.
                            <span>{t('Newest within {distance} of the place you picked.', { distance: formatDistance(near.circle.radiusKm) })}</span>
                        ) : areaStanding ? (
                            <span>{areaStanding}</span>
                        ) : areaFailed && !everywhere ? (
                            <>
                                <span>{t("Couldn't check your area just now, so this is the newest from everywhere.")}</span>
                                <button type="button" onClick={() => setAreaTry(n => n + 1)} className="min-h-[44px] px-2 font-bold underline text-nature-800 dark:text-nature-100 cursor-pointer">{t('Try again')}</button>
                            </>
                        ) : everywhere && memberArea ? (
                            <>
                                <span>{t('Newest from everywhere.')}</span>
                                <button type="button" onClick={() => setEverywhere(false)} className="min-h-[44px] px-2 font-bold underline text-nature-800 dark:text-nature-100 cursor-pointer">{t('Near your area')}</button>
                            </>
                        ) : (
                            <>
                                <span>{t('Newest from everywhere.')}</span>
                                <button type="button" onClick={() => setShowRadiusPicker(true)} className="min-h-[44px] px-2 font-bold underline text-nature-800 dark:text-nature-100 cursor-pointer">{t("See what's near you")}</button>
                            </>
                        )}
                    </p>
                ) : null;

                const narrowed = !!searchQuery.trim() || !!selectedTag || !!selectedFree || !!radiusSettings || categoryFilter !== 'all' || typeFilter !== 'all'
                    || groupFilter !== 'all' || beansOnly || foundingOnly;
                // The whole Market, under no search, filter or picked distance: where the stamp is taken and the line may show.
                const seenEligible = !visitor && !narrowed && searchResults === null && near?.from !== 'setting';
                if (seenEligible) newestOnScreen.current = newestListed(unpinnedFiltered, orderNow) ?? newestOnScreen.current;
                const examples = showExampleListings({ on: examplesOn, narrowed, failed: !!error || !!loadError, realInView: fillPending ? FILL_BELOW : filtered.length + fillRows.length })
                    ? <ExampleListings narrow={narrowColumn} />
                    : null;

                if (visitor) {
                    // One column on a phone (320px at 1.3x text), more from sm up. The Join card first, and the one line
                    // about what joining shows under the first card, not on every card. From sm up it spans the grid and
                    // is ordered first: a full-width line after the first card would start row 2 and leave that card
                    // alone on row 1, so there it sits on a row of its own above the cards.
                    const note = (
                        <p data-testid="visitor-list-note" className="col-span-full sm:order-first m-0 px-1 text-sm font-semibold text-nature-600 dark:text-nature-300">
                            {/* lib/visitor-lobby.ts VISITOR_LIST_NOTE's words, in the visitor's language. */}
                            {t('Names, photos of people and exact places appear when you join.')}
                        </p>
                    );
                    return (
                        <div className="pb-32">
                            {visitor.joinCard}
                            {filtered.length === 0 && examples}
                            {filtered.length === 0 ? (
                                <div className="bg-white dark:bg-nature-950 border border-nature-200 dark:border-nature-800 rounded-3xl p-8 mt-2 text-center">
                                    <h4 className="font-bold text-lg text-nature-900 dark:text-white mb-2">
                                        {posts.length > 0 || searchQuery.trim() ? t('No items found') : t('Nothing posted here yet')}
                                    </h4>
                                    <p className="text-nature-500 dark:text-nature-400 text-sm m-0">
                                        {searchQuery.trim()
                                            ? t('No matches for "{query}".', { query: searchQuery })
                                            : posts.length > 0 ? t('Try adjusting your filters.') : t('Join to post the first offer.')}
                                    </p>
                                    {marketFiltersOn && (
                                        <button type="button" data-testid="market-empty-clear-filters" onClick={clearMarketFilters}
                                            className="mt-4 min-h-[44px] px-4 rounded-xl font-bold text-sm border border-nature-300 dark:border-nature-700 text-nature-800 dark:text-nature-100 cursor-pointer">
                                            {t('Clear filters')}
                                        </button>
                                    )}
                                </div>
                            ) : (
                                <div data-testid="visitor-list" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                    {filtered.map((post, i) => (
                                        <div key={post.id} className="contents">
                                            {post.type === 'event' ? (
                                                <EventCard post={post} visitor distanceKm={eventDistance(post)} viewMode="list" onOpen={() => setSelectedPost(post)} />
                                            ) : post.type === 'poll' ? (
                                                // As the member grid's tiles: the card holds blocks, so a role, not a <button>.
                                                <div role="button" tabIndex={0} onClick={() => setSelectedPost(post)}
                                                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedPost(post); } }}
                                                    aria-label={t('Open poll: {title}', { title: post.title })}
                                                    className="self-start rounded-2xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500">
                                                    <PollCard post={post} visitor viewMode="list" informal={informalPolls} localWays={markWays} />
                                                </div>
                                            ) : (
                                                <VisitorCard post={post} beans={visitor.beans} distanceKm={eventDistance(post)} onOpen={() => setSelectedPost(post)} />
                                            )}
                                            {i === 0 && note}
                                        </div>
                                    ))}
                                </div>
                            )}
                            {filtered.length > 0 && examples}
                        </div>
                    );
                }

                // The cards of a list, in the member's view mode: the nearby listings, and the fill beneath them (`fillHeading`
                // given: one section under that heading, not the day groups, and no distance, as "Show everywhere" shows them).
                const renderCards = (filtered: MarketplacePost[], fillHeading?: string, pins: MarketplacePost[] = []) => {
                    // "New since you last looked": one line in the heading's style above the first post listed at or before this
                    // browser's stamp (core newSinceIndex). Only the main list: not the pinned block, not the fill.
                    const newSinceLine = (className: string) => (
                        <div key="new-since" data-testid="market-new-since" className={`flex items-center gap-3 ${className}`}>
                            <span className="text-xs font-black uppercase tracking-widest text-nature-700 dark:text-nature-400 whitespace-nowrap">
                                {t(NEW_SINCE_WORDS.line)}
                            </span>
                            <div className="h-[1px] w-full bg-nature-200 dark:bg-nature-800" />
                        </div>
                    );
                    if (viewMode === 'grid') {
                        // The grid has no headings: the line spans the row it starts, and the tiles carry on beneath it.
                        // The pins (`pins`, the grid only: DESIGN-market-grid-sizes-fable.md §2.1) are its first cells, with no
                        // heading over them: their pill and their place say it, and the stream carries on in the same row, so a
                        // pin never leaves a cell empty. The line's index counts the stream only (`filtered`), and it is drawn
                        // after the first group, which holds the pins, so a pin is never below it.
                        const gridLineAt = fillHeading || !seenEligible ? -1 : newSinceIndex(filtered, seenListed, orderNow);
                        return (
                            // `grid-flow-row-dense`: the poll below takes two columns at every count, and a
                            // plain auto-placed grid cannot put it in the last column of a row — it moves to
                            // the next row and leaves that cell empty, a hole that walks about as the feed
                            // and the window change. Dense lets the tiles after it back-fill the cell.
                            // It only ever moves a tile forward past the poll, and only into a cell that
                            // would otherwise be blank. At two columns the poll is the whole row, so a tile
                            // waiting for its partner takes the next one first, as the phone's rows do.
                            <>
                            {fillHeading && (
                                <div className="flex items-center gap-3 mt-2 mb-2">
                                    <span className="text-xs font-black uppercase tracking-widest text-nature-700 dark:text-nature-400 whitespace-nowrap">
                                        {fillHeading}
                                    </span>
                                    <div className="h-[1px] w-full bg-nature-200 dark:bg-nature-800" />
                                </div>
                            )}
                            {/* The line is NOT an item of the dense grid: dense placement goes back to the start for every item, so
                                the first seen tiles would fill the empty cells beside the last new tile, above the line (review on
                                #2811, measured in Chromium). With a line the grid is two grids, the tiles before it and the tiles
                                after, each keeping its own back-fill for the poll. */}
                            {(() => {
                            // The lattice (components/market-card-shell.ts GRID, DESIGN-market-grid-sizes-fable.md §2.2): every
                            // tile fills its cell and is the photo over a fixed four-row block, so a row's tiles are one height.
                            const gridClass = GRID;
                            const drawTile = (post: MarketplacePost, pinned: boolean) => {
                                    if (post.type === 'event') {
                                        return (
                                            <div key={post.id} data-testid={pinned ? 'market-pinned-tile' : undefined} className="h-full">
                                                <EventCard
                                                    post={post}
                                                    identity={identity}
                                                    viewMode={viewMode}
                                                    distanceKm={fillHeading ? null : eventDistance(post)}
                                                    onOpen={() => setSelectedPost(post)}
                                                    onRsvpChange={() => { refresh().catch(() => {}); }}
                                                />
                                            </div>
                                        );
                                    }
                                    if (post.type === 'poll') {
                                        // Two cells wide and one tile row tall at every column count, a summary that fills
                                        // its box (Marty, 5 Nov 2026: "yes two wide it is but make sure it filled correctly");
                                        // voted in place when the whole poll is in front of a member, else a click anywhere
                                        // opens the poll's page (Marty and Damo, 6 Nov 2026).
                                        return (
                                            <PollGridTile
                                                key={post.id}
                                                post={post}
                                                testId={pinned ? 'market-pinned-tile' : undefined}
                                                onOpen={() => setSelectedPost(post)}
                                                informal={informalPolls}
                                                // Voted in the tile when the whole poll is in front of a member (6 Nov 2026).
                                                identity={identity}
                                                member={!isVisitor && isMember !== false && isMember !== null}
                                                onVoteSuccess={() => { refresh().catch(() => {}); }}
                                            />
                                        );
                                    }
                                    return (
                                    <div
                                        key={post.id}
                                        data-testid={pinned ? 'market-pinned-tile' : undefined}
                                        onClick={() => setSelectedPost(post)}
                                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedPost(post); } }}
                                        role="button"
                                        tabIndex={0}
                                        aria-label={openListingLabel(post)}
                                        // The cell IS the card (G2, DESIGN-market-grid-sizes-fable.md §0.3): the grid
                                        // stretches this item to its row, and the tile inside is `h-full`, so every
                                        // tile in a row is one height and there is no blank cell space around a card
                                        // for the click and the focus ring to cover (#1092's objection to stretching
                                        // was a cell taller than its card; here the card fills the cell). No
                                        // `self-start`: that kept each tile at its own height, the gaps Marty saw.
                                        className="h-full rounded-[14px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nature-500"
                                    >
                                        <MarketplaceCard
                                            post={post as any}
                                            authorRating={authorRatingsCache[post.authorPublicKey]}
                                            authorEnergy={(post as any).authorEnergyCycled || 0}
                                            authorAvatarUrl={authorFaceOf(post)}
                                            // `_remoteNode` = the client-side peer fetch; `originNode` = a listing
                                            // the SERVER pulled and cached (#143 step 4). Same badge either way:
                                            // a member wants the community it came from, not the mechanism.
                                            remoteNode={(post as any)._remoteNode ?? (post as any).originNode}
                                            viewMode={viewMode}
                                            isOwnPost={!!(identity?.publicKey && post.authorPublicKey === identity.publicKey)}
                                            dealChip={dealChips.get(post.id) ?? null}
                                            distanceKm={near && !fillHeading ? distanceOf(post) : null}
                                            beansMarked={priceMarked}
                                        />
                                    </div>
                                    );
                            };
                            // The pins first (newest pin first, as `pins` comes), then the stream. A pin is not in the stream
                            // (`unpinnedFiltered` leaves it out), so no post is drawn twice.
                            const pinTiles = pins.map((post) => drawTile(post, true));
                            const tiles = filtered.map((post) => drawTile(post, false));
                            return gridLineAt > 0 ? (
                                <>
                                    <div className={gridClass}>{[...pinTiles, ...tiles.slice(0, gridLineAt)]}</div>
                                    {newSinceLine('my-4')}
                                    <div className={gridClass}>{tiles.slice(gridLineAt)}</div>
                                </>
                            ) : <div className={gridClass}>{[...pinTiles, ...tiles]}</div>;
                            })()}
                            </>
                        );
                    }

                    // The day headings of List & Compact modes: the local calendar day each post was LISTED, as the phone does
                    // (core daySections). Under a search the node's order stands and the headings are over it, by the same day.
                    const sections = daySections(filtered, orderNow);

                    const renderSection = (title: string, items: MarketplacePost[]) => {
                        if (items.length === 0) return null;
                        return (
                            <div key={title} className="flex flex-col gap-1.5 mb-2">
                                {title && (
                                <div className="flex items-center gap-3 mt-2 mb-1">
                                    <span
                                        data-testid={title === t('Pinned') ? 'market-pinned-heading' : undefined}
                                        className="text-xs font-black uppercase tracking-widest text-nature-700 dark:text-nature-400 whitespace-nowrap"
                                    >
                                        {title}
                                    </span>
                                    <div className="h-[1px] w-full bg-nature-200 dark:bg-nature-800" />
                                </div>
                                )}
                                <div className="flex flex-col gap-1.5">
                                    {items.map(post => {
                                        // In the compact view an event and a poll are rows like a listing's (slice C1), so they keep the
                                        // listings' rhythm: no margin of their own, as a listing's row has none (the column's gap only).
                                        const rowWrap = viewMode === 'compact' ? 'w-full' : 'w-full my-1';
                                        if (post.type === 'event') {
                                            return (
                                                <div key={post.id} className={rowWrap}>
                                                    <EventCard
                                                        post={post}
                                                        identity={identity}
                                                        viewMode={viewMode}
                                                        distanceKm={fillHeading && fillHeading !== t('Pinned') ? null : eventDistance(post)}
                                                        onOpen={() => setSelectedPost(post)}
                                                        onRsvpChange={() => { refresh().catch(() => {}); }}
                                                    />
                                                </div>
                                            );
                                        }
                                        if (post.type === 'poll') {
                                            return (
                                                <div key={post.id} className={rowWrap}>
                                                    <PollCard
                                                        post={post}
                                                        identity={identity}
                                                        viewMode={viewMode}
                                                        // The compact row opens the poll's page, as a listing's row opens its own.
                                                        onOpen={() => setSelectedPost(post)}
                                                        onVoteSuccess={() => refresh()}
                                                        informal={informalPolls} localWays={markWays}
                                                    />
                                                </div>
                                            );
                                        }
                                        return (
                                        <div
                                            key={post.id}
                                            onClick={() => setSelectedPost(post)}
                                            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedPost(post); } }}
                                            role="button"
                                            tabIndex={0}
                                            aria-label={openListingLabel(post)}
                                            className="rounded-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nature-500"
                                        >
                                            <MarketplaceCard
                                                post={post as any}
                                                authorRating={authorRatingsCache[post.authorPublicKey]}
                                                authorEnergy={(post as any).authorEnergyCycled || 0}
                                                authorAvatarUrl={authorFaceOf(post)}
                                                // `_remoteNode` = the client-side peer fetch; `originNode` = a listing
                                            // the SERVER pulled and cached (#143 step 4). Same badge either way:
                                            // a member wants the community it came from, not the mechanism.
                                            remoteNode={(post as any)._remoteNode ?? (post as any).originNode}
                                            viewMode={viewMode}
                                            isOwnPost={!!(identity?.publicKey && post.authorPublicKey === identity.publicKey)}
                                            dealChip={dealChips.get(post.id) ?? null}
                                            distanceKm={near && (fillHeading ? fillHeading === t('Pinned') : true) ? distanceOf(post) : null}
                                            beansMarked={priceMarked}
                                        />
                                        </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    };

                    if (fillHeading) return renderSection(fillHeading, filtered);

                    if (typeFilter === 'for-you') {
                        return renderSection(t(FEED_SECTION_WORDS.forYou), filtered);
                    }

                    // The Events pill is a date list, as on the phone: soonest first, under no heading.
                    if (typeFilter === 'event') return renderSection('', filtered);

                    // "New since you last looked": one line in the heading's style above the first post listed at or before this
                    // browser's stamp; above the heading where that post starts a day.
                    const lineAt = seenEligible ? newSinceIndex(sections.flatMap(s => s.posts), seenListed, orderNow) : -1;
                    let seen = 0;
                    return (
                        <>
                            {sections.map(s => {
                                const title = t(FEED_SECTION_WORDS[s.id]);
                                const start = seen;
                                seen += s.posts.length;
                                if (lineAt === start) return <Fragment key={s.id}>{newSinceLine('mt-2 mb-1')}{renderSection(title, s.posts)}</Fragment>;
                                if (lineAt > start && lineAt < seen) {
                                    const k = lineAt - start;
                                    return <Fragment key={s.id}>{renderSection(title, s.posts.slice(0, k))}{newSinceLine('mt-2 mb-1')}{renderSection('', s.posts.slice(k))}</Fragment>;
                                }
                                return renderSection(title, s.posts);
                            })}
                        </>
                    );
                };

                // List and compact keep the Pinned heading and block; the grid has neither: its pins are its first cells
                // (`gridPins`, drawn by renderCards).
                const pinnedSection = pinnedPosts.length > 0 && viewMode !== 'grid' ? (
                    <div data-testid="market-pinned-block" className="mb-4">
                        {renderCards(pinnedPosts, t('Pinned'))}
                    </div>
                ) : null;

                const gridPins = viewMode === 'grid' ? pinnedPosts : [];
                const fillSection = fillRows.length > 0 ? (
                    <div data-testid="market-fill" className="mt-4">
                        {renderCards(fillRows, t('Newest from elsewhere'))}
                    </div>
                ) : null;

                return (
                    <div className="pb-32">
                        {/* Interests Tag Cloud when in For You mode */}
                        {typeFilter === 'for-you' && (
                            isCustomizerExpanded ? (
                                <div className="mb-4 p-4 rounded-2xl border border-violet-200 dark:border-violet-800 bg-violet-50/50 dark:bg-violet-950/20 backdrop-blur-sm animate-in fade-in duration-300 relative">
                                    <button 
                                        onClick={() => setIsCustomizerExpanded(false)}
                                        className="absolute top-3 right-3 text-[10px] font-black text-violet-700 hover:text-violet-900 dark:text-violet-400 dark:hover:text-violet-300 bg-violet-100 dark:bg-violet-900/60 px-2 py-1 rounded-lg transition-colors cursor-pointer border-0"
                                    >
                                        {t('✕ HIDE')}
                                    </button>
                                    {/* Clear of ✕ HIDE (absolute, top right): at 320 px and 1.3x text the heading wraps instead of running under it. */}
                                    <h4 data-testid="for-you-panel-heading" className="text-xs font-black text-violet-800 dark:text-violet-400 uppercase tracking-widest mb-1.5 pr-16 flex items-center gap-1.5">
                                        <span>★</span> {t('Customize Interests')}
                                    </h4>
                                    {/* Core's one line for starring, Home's card's and the phone's panel's too: five of the chips are themes, not categories. */}
                                    <p data-testid="for-you-panel-line" className="text-nature-500 dark:text-nature-400 text-xs mb-3">
                                        {t(INTERESTS_WORDS.line)}
                                    </p>
                                    {/* The node's list in the picker's order, the same chips and short words as Home's (core interestsShown). */}
                                    <div className="flex flex-wrap gap-1.5">
                                        {interestsShown(communityInfo?.features?.interestIds).map(cat => {
                                            const isFav = favCategories.includes(cat.id);
                                            return (
                                                <button
                                                    key={cat.id}
                                                    onClick={() => toggleFavCategory(cat.id)}
                                                    className={`px-3 py-1.5 rounded-full border text-xs font-bold transition-all duration-200 flex items-center gap-1 cursor-pointer hover:scale-105 active:scale-95 shadow-sm ${
                                                        isFav
                                                            ? 'bg-violet-600 border-violet-700 text-white dark:bg-violet-600 dark:border-violet-500'
                                                            : 'bg-white dark:bg-nature-900 border-nature-200 dark:border-nature-800 text-nature-600 dark:text-nature-400'
                                                    }`}
                                                >
                                                    <span>{cat.emoji}</span>
                                                    <span>{t(cat.short)}</span>
                                                    {isFav && <span className="text-[9px]">★</span>}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ) : (
                                <div 
                                    onClick={() => setIsCustomizerExpanded(true)}
                                    className="mb-4 p-3 rounded-2xl border border-violet-200/60 dark:border-violet-900 bg-violet-50/20 dark:bg-violet-950/10 backdrop-blur-sm flex items-center justify-between text-xs font-medium text-violet-850 dark:text-violet-300 hover:bg-violet-50/50 dark:hover:bg-violet-950/25 transition-all cursor-pointer shadow-sm"
                                >
                                    <div className="flex items-center gap-2 overflow-hidden">
                                        <span className="text-violet-600 dark:text-violet-400 font-bold">★</span>
                                        <span className="truncate">
                                            {favCategories.length > 0
                                                ? t('Prioritizing: {emojis}', { emojis: favCategories.map(id => INTERESTS.find(i => i.id === id)?.emoji || '').join(' ') })
                                                : t('Prioritizing: None selected yet')}
                                        </span>
                                    </div>
                                    <span className="text-[10px] font-black uppercase tracking-wider text-violet-700 dark:text-violet-400 bg-violet-100/85 dark:bg-violet-900/40 px-2 py-0.5 rounded-lg flex-shrink-0">
                                        {t('⚙️ Customize')}
                                    </span>
                                </div>
                            )
                        )}

                        {/* Freshness Social Proof Banner */}
                        {shouldShowFreshBanner && (
                            <button
                                type="button"
                                onClick={dismissFreshBanner}
                                className="w-full mb-4 px-4 py-3 rounded-2xl bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-red-500/10 border border-orange-200/50 dark:border-orange-900/30 flex items-center justify-between gap-3 shadow-sm text-left cursor-pointer transition-opacity active:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terra-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-nature-950 animate-pulse-slow"
                            >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    <span className="text-lg shrink-0">🔥</span>
                                    <div className="flex flex-col min-w-0 flex-1">
                                        <span className="text-xs font-bold text-orange-950 dark:text-orange-400 break-words">
                                            {tn(freshTodayCount, '{n} fresh listing posted today!', '{n} fresh listings posted today!')}
                                        </span>
                                        <span className="text-[10px] text-orange-800 dark:text-orange-300 font-medium break-words">
                                            {t('Tap to dismiss • Scroll down to explore')}
                                        </span>
                                    </div>
                                </div>
                                <span className="text-[10px] font-bold text-bp-chip-need-ink bg-bp-chip-need-tint px-2 py-0.5 rounded-full shrink-0">
                                    {t('LIVE')}
                                </span>
                            </button>
                        )}

                        {/* What you said you would be at, above what you might like: it is the one part of
                            For You you have already committed to (decision 1). Outside the feed's own empty
                            state on purpose — your events do not stop existing because no starred listing
                            matched today. */}
                        {typeFilter === 'for-you' && (
                            <YourEvents
                                identity={identity}
                                refreshKey={yourEventsKey}
                                onOpen={(postId) => {
                                    const found = posts.find(p => p.id === postId);
                                    if (found) { setSelectedPost(found); return; }
                                    // Not in the feed (a group event, or one the filters hide): ask the node.
                                    getMarketplacePosts({ id: postId, types: CLIENT_POST_TYPES })
                                        .then(rows => { if (rows[0]) setSelectedPost(rows[0]); })
                                        .catch(() => {});
                                }}
                            />
                        )}

                        {(filtered.length > 0 || fillRows.length > 0) && (
                            <ActivityWaterfall
                                isFullView={false}
                                isMember={isMember}
                                onOpenPost={openPostFromActivity}
                                onOpenProfile={onOpenProfile}
                                viewerPubkey={identity?.publicKey}
                            />
                        )}

                        {nearLine}
                        {filtered.length === 0 && fillRows.length === 0 && examples}
                        {filtered.length === 0 && (fillRows.length > 0 || fillPending) ? (
                            <div>
                                <p data-testid="market-near-empty" className="m-0 mb-2 px-1 text-sm font-bold text-nature-700 dark:text-nature-300">
                                    {t('Nothing within 250 km yet.')}
                                </p>
                                {!isVisitor && <MarketCircleLine onMeet={onNavigate ? () => onNavigate('home') : undefined} />}
                                {fillPending ? (
                                    <p className="text-nature-500 text-center py-8">{t('Loading...')}</p>
                                ) : fillSection}
                                {examples}
                            </div>
                        ) : filtered.length === 0 ? (
                            (searchQuery.trim() || radiusSettings || categoryFilter !== 'all' || typeFilter !== 'all' || beansOnly || foundingOnly || posts.length > 0) ? (
                                <div className="bg-white dark:bg-nature-950 border border-nature-200 dark:border-nature-800 rounded-3xl p-10 mt-2 text-center shadow-soft">
                                    <div className="text-5xl opacity-30 mb-4" aria-hidden="true">
                                        {searchQuery.trim() ? '🔍' : radiusSettings ? '📍' : '🛒'}
                                    </div>
                                    <h4 className="font-bold text-lg text-nature-900 dark:text-white mb-2">{typeFilter === 'event' && !searchQuery.trim() ? calendarNoEventsComingUpText() : t('No items found')}</h4>
                                    <p className="text-nature-500 dark:text-nature-400 text-sm">
                                        {searchQuery.trim()
                                            ? t('No matches for "{query}".', { query: searchQuery })
                                            : typeFilter === 'for-you'
                                                ? t(INTERESTS_WORDS.line)
                                                : typeFilter === 'event'
                                                    ? null
                                                    : t('Try adjusting your filters or expanding your search to see more results.')}
                                    </p>
                                    {/* One next step on every empty list (W13, P11): Events starts one, For You opens the stars, a filtered list clears. */}
                                    <div className="flex flex-wrap justify-center gap-2 mt-4">
                                        {typeFilter === 'event' && !searchQuery.trim() && onNavigate && !isVisitor && (
                                            <button type="button" data-testid="market-empty-start-event" onClick={() => onNavigate('map-post-event')}
                                                className="min-h-[44px] px-4 rounded-xl font-bold text-sm bg-nature-900 text-white dark:bg-white dark:text-nature-900 cursor-pointer">
                                                {calendarStartOneText()}
                                            </button>
                                        )}
                                        {typeFilter === 'for-you' && !searchQuery.trim() && (
                                            <button type="button" data-testid="market-empty-customize" onClick={openStars}
                                                className="min-h-[44px] px-4 rounded-xl font-bold text-sm bg-violet-600 text-white cursor-pointer">
                                                {t('Customize Interests')}
                                            </button>
                                        )}
                                        {marketFiltersOn && (
                                            <button type="button" data-testid="market-empty-clear-filters" onClick={clearMarketFilters}
                                                className="min-h-[44px] px-4 rounded-xl font-bold text-sm border border-nature-300 dark:border-nature-700 text-nature-800 dark:text-nature-100 cursor-pointer">
                                                {t('Clear filters')}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ) : (
                                <div className="space-y-6">
                                    <div className="bg-white dark:bg-nature-950 border border-nature-200 dark:border-nature-800 rounded-3xl p-10 mt-2 text-center shadow-soft">
                                        <p className="text-sm font-bold text-nature-700 dark:text-nature-300 mb-3">
                                            {nearbyListings ? t('Nothing within 250 km yet.') : t('Nothing here yet. Be the first:')}
                                        </p>
                                        {nearbyListings && !isVisitor && <MarketCircleLine onMeet={onNavigate ? () => onNavigate('home') : undefined} />}
                                        {nearbyListings && (
                                            <div className="mb-4">
                                                <button
                                                    type="button"
                                                    onClick={() => setEverywhere(true)}
                                                    data-testid="market-see-elsewhere"
                                                    className="inline-flex items-center min-h-[44px] text-sm font-bold text-nature-800 dark:text-nature-100 underline cursor-pointer"
                                                >
                                                    {t('See what people post elsewhere ›')}
                                                </button>
                                            </div>
                                        )}
                                        <div data-testid="market-empty-tiles" className="flex items-center justify-center gap-3 mb-6">
                                            {(['food', 'services', 'tools', 'garden'] as const).map(cat => (
                                                <div key={cat} className="w-14 h-14 rounded-xl overflow-hidden shadow-sm">
                                                    <CategoryTile category={cat} size="thumb" />
                                                </div>
                                            ))}
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => onNavigate?.('map-post')}
                                            className="inline-flex items-center justify-center gap-1.5 px-6 py-2.5 rounded-full font-bold bg-bp-cta-fill hover:bg-bp-cta-hover text-bp-cta-on shadow-md transition-colors text-sm"
                                        >
                                            <span>+</span> {t('ADD POST')}
                                        </button>
                                    </div>
                                    <ActivityWaterfall
                                        isFullView={true}
                                        isMember={isMember}
                                        onOpenPost={openPostFromActivity}
                                        onOpenProfile={onOpenProfile}
                                        viewerPubkey={identity?.publicKey}
                                    />
                                </div>
                            )
                        ) : (
                            <>
                                {pinnedSection}
                                {(unpinnedFiltered.length > 0 || gridPins.length > 0) && renderCards(unpinnedFiltered, undefined, gridPins)}
                            </>
                        )}
                        {filtered.length > 0 && fillSection}
                        {filtered.length > 0 && examples}
                    </div>
                );
            })()}

            {/* Post-Release Review Modal */}
            {promptReviewForTx && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
                    <div role="dialog" aria-modal="true" aria-labelledby="post-release-review-title" className="w-full max-w-sm bg-white dark:bg-nature-900 rounded-3xl shadow-2xl border border-nature-200 dark:border-nature-800 overflow-hidden animate-in slide-in-from-bottom-4 zoom-in-95 duration-300">
                        <div className="p-6 text-center">
                            <div className="text-4xl mb-4" aria-hidden="true">🎉</div>
                            <h3 id="post-release-review-title" className="text-xl font-black text-nature-900 dark:text-white mb-2">{t('Deal Complete!')}</h3>
                            <p className="text-nature-600 dark:text-nature-400 text-sm mb-6">
                                <Sentence text={t('How was your experience with {name}?')} parts={{ name: <strong>{promptReviewForTx.targetCallsign}</strong> }} />
                            </p>

                            <div className="flex justify-center gap-2 mb-4 drop-shadow-sm">
                                {[1, 2, 3, 4, 5].map(star => (
                                    <button
                                        key={star}
                                        type="button"
                                        onClick={() => setReviewStars(star)}
                                        aria-label={tn(star, 'Rate {n} star', 'Rate {n} stars')}
                                        className="text-4xl hover:scale-110 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-lg"
                                    >
                                        <span className={star <= reviewStars ? "text-amber-400" : "text-nature-200 dark:text-nature-500"}>★</span>
                                    </button>
                                ))}
                            </div>

                            <textarea
                                value={reviewComment}
                                onChange={e => setReviewComment(e.target.value)}
                                placeholder={t('Write a short review (optional)...')}
                                className="w-full p-3 bg-nature-50 border border-nature-200 dark:bg-nature-950 dark:border-nature-800 rounded-xl text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 mb-6 font-medium text-nature-900 dark:text-white resize-none"
                                rows={3}
                            />

                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={() => setPromptReviewForTx(null)}
                                    className="flex-1 py-3 text-nature-600 dark:text-nature-300 text-sm font-bold bg-nature-100 hover:bg-nature-200 dark:bg-nature-800 dark:hover:bg-nature-700 dark:hover:text-nature-200 rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nature-500"
                                >
                                    {t('Skip for now')}
                                </button>
                                <button
                                    type="button"
                                    disabled={submittingReview}
                                    onClick={async () => {
                                        if (!identity) return;
                                        setSubmittingReview(true);
                                        try {
                                            const ratedPubkey = promptReviewForTx.targetPubkey;
                                            await submitRating(
                                                identity.publicKey, 
                                                promptReviewForTx.targetPubkey, 
                                                reviewStars, 
                                                reviewComment, 
                                                promptReviewForTx.txId
                                            );
                                            setPromptReviewForTx(null);
                                            refresh();
                                            onRefreshTransactions?.();
                                            getMemberRatings(ratedPubkey).then(fresh => {
                                                const freshRating = { average: fresh.average, count: fresh.count };
                                                ratingsCacheRef.current.set(ratedPubkey, { rating: freshRating, fetchedAt: Date.now() });
                                                setAuthorRatingsCache(prev => ({ ...prev, [ratedPubkey]: freshRating }));
                                            }).catch(() => {});
                                        } catch (e: any) {
                                            alert(e.message || t('Failed to submit review'));
                                        } finally {
                                            setSubmittingReview(false);
                                        }
                                    }}
                                    className={`flex-[1.5] py-3 text-bp-gold-on text-sm font-bold rounded-xl shadow-[0_4px_15px_rgb(203,83,38,0.4)] transition-all ${
                                        submittingReview ? 'bg-bp-gold-fill opacity-75 cursor-not-allowed' : 'bg-bp-gold-fill hover:bg-bp-gold-hover hover:-translate-y-0.5'
                                    }`}
                                >
                                    {submittingReview ? t('Submitting...') : t('Submit Rating')}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Floating 'Add Offer/Need' Button */}
            {!selectedPost && !isVisitor && (
                <button
                    onClick={() => onNavigate?.('map-post')}
                    className="fixed bottom-[calc(var(--bottom-nav-offset)+1.25rem)] md:bottom-6 right-4 z-50 flex items-center justify-center gap-1.5 px-4 py-3 bg-gradient-to-r from-terra-500 to-terra-600 hover:from-terra-600 hover:to-terra-700 dark:from-terra-700 dark:to-terra-800 dark:hover:from-terra-800 dark:hover:to-terra-900 text-white font-bold rounded-full shadow-[0_6px_20px_rgb(203,83,38,0.35)] hover:shadow-[0_8px_25px_rgb(203,83,38,0.45)] transition-all hover:-translate-y-1 group text-sm"
                    style={{ bottom: 'calc(var(--bottom-nav-offset) + 1.25rem)' }}
                >
                    <span className="text-lg leading-none block group-hover:rotate-90 transition-transform duration-300">+</span> {t('ADD POST')}
                </button>
            )}
            {/* Modals */}

            <CategoryPickerModal
                visible={showCategoryPicker}
                selected={categoryFilter}
                onSelect={(catId) => setCategoryFilter(catId)}
                onClose={() => setShowCategoryPicker(false)}
            />

            {dealsModal}

            <PricingGuideModal
                isOpen={showPricingGuide}
                onClose={() => setShowPricingGuide(false)}
                reporterPubkey={identity?.publicKey}
                onSelectOfferItem={(item, effectivePrice) => {
                    setShowPricingGuide(false);
                    const draft: ComposerDraft = {
                        type: 'offer',
                        title: item.name,
                        description: item.description,
                        category: normalizeCategory(item.category),
                        credits: effectivePrice,
                        priceType: 'fixed',
                        repeatable: false,
                        cashAlsoNeeded: false,
                    };
                    if (onComposer) {
                        onComposer(draft);
                    } else {
                        onNavigate?.('map-post');
                    }
                }}
            />

            {acceptGates}

            {lightboxState?.isOpen && (
                <ImageLightbox
                    isOpen={lightboxState.isOpen}
                    photos={lightboxState.photos}
                    initialIndex={lightboxState.initialIndex}
                    title={lightboxState.title}
                    triggerElement={lightboxState.triggerElement}
                    onClose={() => setLightboxState(null)}
                />
            )}
        </div>
    );
}
