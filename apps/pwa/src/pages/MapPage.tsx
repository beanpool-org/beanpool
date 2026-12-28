/**
 * MapPage — Community Map with Leaflet/OSM
 *
 * Matches the Lattice Self-Managed Wallet map design:
 *  - Light mode (default) with CSS invert for dark mode
 *  - Zoom controls (+/-) positioned bottom-left
 *  - GPS crosshair button for current location
 *  - Marketplace post pins with category emoji
 *  - User location marker (pulsing purple dot)
 */

import { offerNeedButton } from '../lib/offer-need-submit';
import { CategoryField, NewPostFrame, PinStepBar, PostFieldBox, goToFirstError, goToPostField, useCategorySheet } from '../components/NewPostComposer';
import { keptWords, postGoesOut, sameWords, stillSending, watchSends, type PostWords } from '../lib/composer-sends';
import { failedAwayWords, writeAnswerLost } from '../lib/lost-answer';
import { placelessListingNoteText, looksLikeStreetAddress, PLACE_WORDS, POLL_DAYS_DEFAULT, pollOtherLines, pollWeekGroupNote, pollWeekNotice, type PollDays } from '@beanpool/core';
import { POST_TYPE_LINES, own, upperCase, parseHundredths, helperGetsLine, marketFeeLine, youGetLine } from '@beanpool/core';
import { photoFocusByPhoto, photoFocusForPhotos, storedPhotoFocus, type PhotoFocus } from '@beanpool/core';
import { PhotoFocusDialog } from '../components/PhotoFocusDialog';
import { cardObjectPosition, usePhotoFocusByPhoto } from '../lib/photo-focus';
import { carryTotalToEach, isPriceUnit, perItemCreateFields, perItemFeeLine, perItemLines, priceUnitsOffered, type PerItemField, type PriceUnit } from '@beanpool/core';
import { PerItemFields } from '../components/PerItemFields';
import { CashAlsoNeededField, ListingReachField, RepeatableField } from '../components/ListingFormFields';
import { useMyArea, useNearbyLimits } from '../lib/member-area';
import { useLearn } from '../lib/learn';
import { usePollNextStart } from '../lib/poll-week';
import { usePollDayChoices } from '../lib/poll-length';
import { useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { BeanPoolIdentity } from '../lib/identity';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import {
    getMarketplacePosts, createMarketplacePost, updateMarketplacePost, treasuryPostEvent, getNodeInfo, getRemotePosts,
    getNodeConfig, getBalance, getReachablePeers, getTreasuries, getEnterpriseStatuses,
    getEnterpriseMapPins, type EnterpriseMapPin,
    getGroups, getCommunityMe, type MarketplacePost, type PostReach, type ReachablePeer, type Group,
    getEventZone, getEventZones, type EventZone,
} from '../lib/api';
import {
    approxInstantMs, deviceZone, deviceZoneId, eventAdjustedWords, eventClockBody, eventLinkProblem, eventZoneLine, zoneOptions,
    type EventZoneSource,
} from '../lib/event-zone';
import { formatNumber, LOST_ANSWER_WORDS, offsetMinutesOf, repeatRefusalText, seriesMovedFromLine, t, tn, zoneLabelFor, amountRefusalWords, ANY_DECIMALS, isAmbiguousAmount, parseAmount, type RepeatChoiceKey } from '@beanpool/core';
import { EventRepeatFields, eventRepeatProblem } from '../components/EventRepeatFields';
import { ShopToggle } from '../components/shop/ShopToggle';
import { changeMyShop, readMyShop, shopTakesOffers, shopToggleState, type ShopToggleState } from '../lib/shop';
import { haversineDistance, loadRadiusSettings } from '../lib/geo';
import { nearRead, nearParams, listingDistanceKm, readNearestInCircle } from '../lib/listings-near';
import { standingFromRefusal } from '../lib/standing-refusal';
import { MARKETPLACE_CATEGORIES, MARKETPLACE_CATEGORIES_BY_ID, POST_TYPE_COLORS, openListingLabel } from '../lib/marketplace';
import { clusterIcon, elderHaloHtml } from '../lib/map-pin-style';
import { loadEnabledPeers } from '../lib/peer-prefs';
import { CommonsInfoModal } from '../components/CommonsInfoModal';
import { ProfileGateModal } from '../components/ProfileGateModal';
import { TagPicker } from '../components/TagPicker';
import { getProfileStatus, type ProfileStatus } from '../lib/profile-status';
import { NO_ANSWER_WORDS } from '../lib/no-answer';
import { getBlockedUsers, onBlocklistUpdated } from '../lib/blocklist';
import { withJitter } from '../lib/jitter';
import { onSyncActivity } from '../lib/sync';
import {
    onLivePostChange, registerLivePostTie, heldPostTie, applyLivePostChange, liveChangeMark, replayLiveChanges, postFitsList,
} from '../lib/live-posts';
import { MapCalendar, CARD_STOPS_AT_CALENDAR_CLASS, CHIPS_STOP_AT_CALENDAR_CLASS, calendarPanelWidth } from '../components/MapCalendar';
import { PANEL_MIN_PX } from '../lib/category-panel';
import { useNarrowScreen } from '../lib/useWideScreen';
import { ScrollHintRow } from '../components/ScrollHintRow';
import { MapStackList } from '../components/MapStackList';
import { bubblesOnMap, planBubbleTap, stackPins, stackPinFromPost, type StackPin } from '../lib/map-stack';
import { EventCard } from '../components/EventCard';
import { MarketplaceCard } from '../components/MarketplaceCard';
import { CategoryTile } from '../components/CategoryTile';
import { CARD_INK, LIST_PHOTO, LIST_PHOTO_FILL, LIST_TEXT, LIST_TYPE, POP_UP, POP_UP_CLOSE, POP_UP_CLOSE_DOT, POP_UP_CLOSE_ROOM, chip, listCard } from '../components/market-card-shell';
import { Sentence } from '../components/Sentence';
import { approximateLocation, tierForCredit, type AddressResult } from '@beanpool/core';
import { ListPhoto } from '../components/ListPhoto';
import { AddressSearch } from '../components/AddressSearch';
import { NewAccountCard } from '../components/NewAccountCard';
import { nodeRefusal, PROBATION_LIMIT, type NodeRefusal } from '../lib/node-refusal';
import { giftSheetFor, giftThanksFor } from '../lib/gift-moment';
import { AUDIENCE_WORDS, audienceOfGroup, audienceSent, EVERYONE, groupNameShown, groupsToPostTo, hostFits, mustAskAudience, sameAudience, type PostAudience } from '@beanpool/core';
import { dropComposerPost, keepComposerPost, keptPostClosed, keptPostHasWords, keptPostPrint, readComposerPost, type KeptPost } from '../lib/composer-draft';
import { composerVisitorNote, visitorsSeeListings } from '../lib/visitor-lobby';
import { communityInfoOnce } from '../lib/visitor-lobby-gate';
import { ShowOnGlobalTick, TakeQuestionsTick, showEventOnGlobal, useTakeQuestionsTick } from '../components/ShowOnGlobalRow';
import { marked, useCommunityInfo, useFeatureMode, useReadsOwn } from '../lib/features';
import { LocalCommunityLine } from '../components/LocalCommunityMark';
import { PricingGuideModal } from '../components/PricingGuideModal';
import { PhotosLeftOut, pickedPostPhotos, usePhotosLeftOut } from '../components/PostPhotoPicker';
import type { ComposerDraft } from '../tools/builder';
import { linkForumThing } from '../lib/forum';
import { LOCAL_COMMUNITY_LINES, postRulesFor } from '@beanpool/core';
import { marketPinMatchesFilter, visibleEventPins as filterEventPins, mapFiltersActive, type MapTypeFilter, type MapFilterState } from '@beanpool/core';
import { MAP_CATEGORY_CHIPS, MAP_EVENT_WINDOWS, MAP_TYPE_PILLS, mapCategoryChipLabel } from '../lib/map-filters';
import { MAP_TAP_CAP_ZOOM, STACK_LIST_CLOSED, areaRingLeafletStyle, settleMapStop, stackDropped, stackHeading, stackLift, stackRestWatch, stackShut, stackTapped, type MapFrame, type StackListState } from '@beanpool/core';
import {
    CLIENT_POST_TYPES, buildEventCopy, eventEditBlockedReason, eventEditForm, eventEditNotifies, eventEditPayload, formatDistance,
    eventRepeatCreate, parseCopyEventContext, withMovedFromLine,
    eventInWindow, formatEventWhen, isEventHostView, type EventEditForm, type EventWindow,
    hostLetsInLabel, hostLetsInHint, hostLetsInOffWarning, hostLetsInDefault, privateNoteHelper,
} from '../lib/events';

type PinSource = 'mine' | 'pin' | null;

// The map's list read, and whether a listing pushed over the live feed belongs on it (lib/live-posts).
const MAP_LIST_FILTER = { types: CLIENT_POST_TYPES };
const fitsMapList = (p: MarketplacePost) => postFitsList(p, MAP_LIST_FILTER);
/** The most pins one read asks for where the node reads by area (DESIGN-global-sync-by-area §5): the node's page cap. */
const MAP_NEAR_LIMIT = 200;
/** How long the first read waits to learn whether this node reads by area, before it reads as before. */
const NEAR_WAIT_MS = 1500;

// Simple deterministic hash for consistent pin placement
/** Why the profile gate stops a new post: the whole sentence for what is missing (the phone's, and MarketplacePage's for an accept). */
function postGateSentence(status: ProfileStatus): string {
    if (status.notRead) return t(NO_ANSWER_WORDS.line);
    if (status.missingName && status.missingAvatar) return t("Your community likes to know who they're dealing with, so you need a name and a photo before you can post. It only takes a moment.");
    if (status.missingName) return t("Your community likes to know who they're dealing with, so you need a name before you can post. It only takes a moment.");
    return t("Your community likes to know who they're dealing with, so you need a photo before you can post. It only takes a moment.");
}

function simpleHash(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
    }
    return Math.abs(hash);
}

const MAP_LEAFLET_CSS = `
    .leaflet-container {
        z-index: 0 !important;
    }
    .leaflet-top.leaflet-right {
        display: none !important;
    }
    .user-marker-pulse {
        width: 18px; height: 18px;
        background: rgba(16, 185, 129, 0.9); /* emerald-500 */
        border: 2px solid #fff;
        border-radius: 50%;
        box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.6);
        animation: pulse 2s ease-out infinite;
    }
    @keyframes pulse {
        0% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.6); }
        100% { box-shadow: 0 0 0 16px rgba(16, 185, 129, 0); }
    }
    .leaflet-control-zoom a {
        background: rgba(255, 255, 255, 0.9) !important;
        color: #4b5563 !important; /* text-nature-600 */
        border-color: #e5e7eb !important; /* border-nature-200 */
    }
    .leaflet-control-zoom a:hover {
        background: rgba(249, 250, 251, 0.95) !important; /* bg-nature-50 */
    }
    .leaflet-control-attribution {
        background: rgba(255, 255, 255, 0.7) !important;
        color: #6b7280 !important; /* grey-500 */
        font-size: 10px !important;
        border-top-left-radius: 8px;
    }
    .leaflet-control-attribution a {
        color: #4b5563 !important;
    }
    .leaflet-popup-content-wrapper {
        background: rgba(255, 255, 255, 0.95) !important;
        color: #111827 !important; /* text-nature-950 */
        border-radius: 16px !important;
        box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1) !important; /* shadow-soft */
        border: 1px solid #e5e7eb !important; /* border-nature-200 */
    }
    .leaflet-popup-tip {
        background: rgba(255, 255, 255, 0.95) !important;
    }
`;

const DEFAULT_ZOOM = 13;
// Where the map starts before it knows where this community is, and stays when the community has never set its
// location and has nothing on the map yet: the whole world, not some other community's town.
const NEUTRAL_CENTER: [number, number] = [20, 0];
const NEUTRAL_ZOOM = 2;
// Closest a fit to this community's own pins may zoom, so one lone pin does not open at street level.
const FIT_MAX_ZOOM = 15;

/**
 * The event pin's glyph: a calendar drawn in white, with no date on it. The 📅 emoji it replaces is drawn by
 * each platform with a date printed on the page ("JUL 17" on Android), which read as the event's date
 * (events round 2, B7).
 */
export const EVENT_PIN_ICON_SVG = `<svg data-event-pin-icon width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><circle cx="8.5" cy="14.5" r="0.6" fill="#ffffff"/><circle cx="12" cy="14.5" r="0.6" fill="#ffffff"/><circle cx="15.5" cy="14.5" r="0.6" fill="#ffffff"/></svg>`;

// The view the member last left the map at, kept for this page load. The map tab unmounts when the member leaves
// it, so without this every return re-centred the map and threw away where they had panned to. Set only once the
// map has been centred, so a member who leaves before the node answers still gets centred next time.
let savedView: { center: [number, number]; zoom: number } | null = null;
// The list a row was opened from, so coming back from the post finds it open, as on the phone.
let savedStackList: StackListState | null = null;
// The calendar an event was opened from, so Back from the event finds it open again, as the phone's calendar screen is.
let savedCalendarOpen = false;
/** Forget the remembered view. For tests, which mount MapPage many times in one module. */
export function resetSavedMapView() {
    savedView = null;
    savedStackList = null;
    savedCalendarOpen = false;
}

/** The map a member can see, which the list measures against: on a phone the nav bar sits over the last of it. */
function visibleMapFrame(map: L.Map): MapFrame {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;visibility:hidden;height:var(--bottom-nav-offset,0px)';
    map.getContainer().appendChild(probe);
    const nav = probe.offsetHeight;
    probe.remove();
    const { x, y } = map.getSize();
    return { width: x, height: y - nav };
}

/**
 * Who the form's post is for. `kept`: words put away or kept came back with it, so the row says why it asks at once, without
 * waiting for the list of groups. `answered`: the row asked and this is the member's answer, so it stays in view even where
 * there is no group to offer.
 */
interface Audience extends PostAudience { kept?: boolean; answered?: boolean }

/** A Need as the member typed it, kept while an Offer is written in its place (the Need door, DESIGN-credit-unlock-offer-fable.md §2.7). */
interface NeedAside {
    title: string; description: string; category: string; tags: string[]; freeTags: string[]; credits: string; priceType: PriceUnit;
    repeatable: boolean; cashAlsoNeeded: boolean; reach: PostReach; reachPeers: string[]; photos: string[]; focus: unknown;
    audience: Audience; topic: string | null;
    lat: number | null; lng: number | null; approximate: boolean; exact: { lat: number; lng: number } | null;
}

interface Props {
    /** Null for a visitor to the global lobby (`visitor`), who has no key at all. */
    identity: BeanPoolIdentity | null;
    openNewPost?: boolean;
    initialGroupId?: string;
    /** The kind the composer opens on when `openNewPost` comes from Commons' Start something (Poll, Event) or First steps (Need); else Need. */
    initialPostType?: 'poll' | 'event' | 'need' | 'offer';
    onOpenNewPostHandled?: () => void;
    /**
     * A tool's offer or need door (scratch/tools/DESIGN-tool-template-fable.md §1.4, T0.3): the composer opens with the
     * tool's draft in it, through the same profile check as + ADD POST; taken once, then `onDraftOpened`. Nothing is
     * posted until the member taps Post.
     */
    openDraft?: ComposerDraft | null;
    onDraftOpened?: () => void;
    onNavigate?: (tab: string, contextId?: string) => void;
    onOpenTreasury?: (pubkey: string) => void;
    /**
     * Whether the viewer is a member of this node. False for a guest (a local key the node has no member
     * for), so the viewer's balance is never requested. Null while App is still checking, so the request
     * waits for the answer. Omitted means a member.
     */
    isMember?: boolean | null;
    /**
     * True while App shows the enterprise or profile page over the map. Those pages stack at z-[110], and the
     * preview card (z-[150]) and New Post panel (z-[1000]) are in the same root stacking context, so they are
     * hidden — not closed — while covered: Back brings them back with the draft intact.
     */
    covered?: boolean;
    /** An event opened from its detail with "Show on map": centre on it and show its card. */
    focusPostId?: string | null;
    onFocusPostHandled?: () => void;
    /**
     * "Copy to a new date" from an event's host panel (docs/events-on-the-map.md §3, slice 5): open the event
     * form filled from this event, with Starts and Ends blank.
     */
    copyEventPostId?: string | null;
    onCopyEventHandled?: () => void;
    /**
     * "Edit event" from an event's host panel (events round 2, decision 29): open the event form in edit mode,
     * filled from this event — every field, dates included. Save sends only what changed.
     */
    editEventPostId?: string | null;
    onEditEventHandled?: () => void;
    /** Open the event calendar overlay/panel (e.g. from Home's "Calendar ›" or Market's calendar button). */
    openCalendar?: boolean;
    onOpenCalendarHandled?: () => void;
    /** ✕ or Esc on a calendar a door opened: the member goes back to the tab the door was on. */
    onCalendarClosedBack?: () => void;
    /**
     * The ✕ on a composer a door on another tab opened (the Market's + ADD POST, Home's first post, a tool's draft, an event's
     * Copy or Edit...), or the close of the profile gate in its place: the member goes back where the door was
     * (lib/door-return.ts). Not for the page's own +, the calendar's Start an event, or a post made.
     */
    onNewPostClosedBack?: () => void;
    /**
     * The page has taken the composer for its own (its + or the calendar's Start an event): any door's way back goes, as its ✕
     * would have used it (lib/door-return.ts THE INVARIANT 3).
     */
    onNewPostLetGo?: () => void;
    /**
     * An event's Edit saved: App opens it in the Market with the way back the Edit kept, and lets the composer's go (THE
     * INVARIANT 2). Without it, `onNavigate('marketplace', id)` as before. A post made is no way back: it goes on as before.
     */
    onEventSaved?: (postId: string) => void;
    /**
     * A card, a pin, a list row or the calendar opens an item: App opens it in the Market with Back to the Map, which keeps its
     * view (and its list or calendar) for the way back. Without it, `onNavigate('marketplace', id)` as before.
     */
    onOpenItem?: (postId: string) => void;
    /**
     * A visitor to the global lobby (G9b): the node's guest view of each listing, pinned where the node puts it (the
     * centre of its area); a pin's card has the title, "near here" and the way to its detail sheet, and nothing on the
     * map can post. Nothing is asked about people or enterprises.
     */
    visitor?: boolean;
}

/** Event form limits, as the node enforces them (docs/events-on-the-map.md §2.2). */
const EVENT_PLACE_NAME_MAX = 80;
const EVENT_PRIVATE_NOTE_MAX = 1000;

export function MapPage({ identity, openNewPost, initialGroupId, initialPostType, onOpenNewPostHandled, openDraft, onDraftOpened, onNavigate, onOpenTreasury, isMember, covered = false, focusPostId, onFocusPostHandled, copyEventPostId, onCopyEventHandled, editEventPostId, onEditEventHandled, openCalendar, onOpenCalendarHandled, onCalendarClosedBack, onNewPostClosedBack, onNewPostLetGo, onEventSaved, onOpenItem, visitor = false }: Props) {
    const mapContainer = useRef<HTMLDivElement>(null);
    const mapRef = useRef<L.Map | null>(null);
    /**
     * The cluster group every pin goes into: Offers, Needs, events and enterprises. Events are clustered with the
     * listings and counted in their bubbles (Marty, 31 Oct: an event is part of what the map already has, not a
     * layer of its own).
     */
    const markersRef = useRef<L.LayerGroup | null>(null);
    const userMarkerRef = useRef<L.Marker | null>(null);
    const radiusCircleRef = useRef<L.Circle | null>(null);

    const [locating, setLocating] = useState(false);
    const [posts, setPosts] = useState<MarketplacePost[]>([]);
    const [showNewPost, setShowNewPost] = useState(false);
    const [userGroups, setUserGroups] = useState<Group[]>([]);
    // The list of them, asked for: not answered yet, read, or it couldn't be.
    const [groupsAre, setGroupsAre] = useState<'asked' | 'read' | 'failed'>('asked');
    // THE AUDIENCE: the post goes to exactly who the Who sees it row showed (core post-audience.ts, the phone's rule too).
    // Words written while the post was for a group never stand in a form set to Everyone unless the member set it so there. So
    // only the member's own choices go through `chooseAudience` (the row, and an event's Post as): the page's own changes go
    // through `audienceBecomes`, which empties a form written for one group before it is for anyone else. Put away or kept in
    // this browser, the words keep their audience, and come back with it.
    // It fails closed (`audienceHeld`): a group that isn't one the member can post to now (they left it, it closed, the list
    // hasn't loaded or couldn't be read), or that can't be named, keeps the words and can't be posted until the member picks
    // who sees it.
    const [audience, setAudience] = useState<Audience>(EVERYONE);
    const { scope: audienceScope, groupId: targetGroupId } = audience;
    const audienceNow = useRef(audience);
    audienceNow.current = audience;
    const [profileGate, setProfileGate] = useState<ProfileStatus | null>(null);
    const [showCommonsInfo, setShowCommonsInfo] = useState(false);
    const [showPricingGuide, setShowPricingGuide] = useState(false);
    const [newPostType, setNewPostType] = useState<'offer' | 'need' | 'poll' | 'event'>('need');
    // Nothing is preselected: with no kind picked, by the member or the door, the composer is the chooser (design §5.1).
    // `newPostType` stands for nothing until this is true.
    const [kindPicked, setKindPicked] = useState(false);
    const categorySheet = useCategorySheet();
    // The kind of the form Back was pressed on: the chooser shows it pressed. None on a new opening.
    const [chooserFrom, setChooserFrom] = useState<'offer' | 'need' | 'poll' | 'event' | null>(null);
    // The pin as it was when the pin step opened, for its Cancel. Written by openPinStep only, the one way in.
    const pinBeforeRef = useRef<{ lat: number; lng: number; approximate: boolean; exact: { lat: number; lng: number } | null; source: PinSource } | null>(null);
    // Which opening of the composer this is: a send that answers after the member left it asks and opens nothing.
    const composerSession = useRef(0);
    // The page gone is the form left too.
    useEffect(() => () => { composerSession.current += 1; }, []);
    // The New Post panel's fifth button, Local knowledge, shows only where Learn is on here (slice K4): asked once a member opens it.
    const learnLive = useLearn(!!identity && !visitor && showNewPost).mode === 'live';
    // Events (docs/events-on-the-map.md §3). Start and end hold <input type="datetime-local"> values.
    const [eventStart, setEventStart] = useState('');
    const [eventEnd, setEventEnd] = useState('');
    // How it repeats, a choice computed from the first date, and its last date ('' = until cancelled; DESIGN-event-times §8).
    const [eventRepeat, setEventRepeat] = useState<RepeatChoiceKey>('never');
    const [eventRepeatUntil, setEventRepeatUntil] = useState('');
    const [eventPlaceName, setEventPlaceName] = useState('');
    const [eventNote, setEventNote] = useState('');
    // "Only people I let in see the note and chat" (DESIGN-global-member-privacy-fable.md §2.2): null until the host touches
    // it, so the node's default (ticked where anyone can join in a minute) holds even when its info arrives late.
    const [eventHostLetsInChoice, setEventHostLetsIn] = useState<boolean | null>(null);
    // The post's pin and its preview marker. Above the kept post (below), which keeps the pin with the words.
    const [postLat, setPostLat] = useState<number | null>(null);
    const [postLng, setPostLng] = useState<number | null>(null);
    const [pinDropMode, setPinDropMode] = useState(false);
    // Which button set that pin: lights "My location" or "Drop a pin". A kept or copied pin doesn't say, and neither is lit.
    const [pinSource, setPinSource] = useState<PinSource>(null);
    const pinDropMarkerRef = useRef<L.Marker | null>(null);
    const [postApproximate, setPostApproximate] = useState(false);
    // The spot a new pin was placed at, kept while the pin shows Approximate, so the member can still choose it.
    const exactPinRef = useRef<{ lat: number; lng: number } | null>(null);
    // Whose turn the pin is: My location answers late, and its answer counts only while nothing has happened to the pin since it
    // was asked, by whichever way (another choice, the pin step, a door's own pin, the form closed or sent), and the form is
    // still the one it was asked in (another kind, the chooser, an event gone online, a form emptied or a door's).
    const pinTurn = useRef(0);
    // Where and when (DESIGN-event-times §3): at a place or online, the link to join, and the zone the typed times are in
    // with where it came from. The picker's list is the node's, read the first time Change is tapped.
    const [eventOnline, setEventOnline] = useState(false);
    const [eventJoinLink, setEventJoinLink] = useState('');
    const [eventZone, setEventZone] = useState<EventZone | null>(null);
    const [eventZoneSource, setEventZoneSource] = useState<EventZoneSource | null>(null);
    const [eventZonePicking, setEventZonePicking] = useState(false);
    const [eventZoneList, setEventZoneList] = useState<EventZone[] | null>(null);
    /** The pin the zone was looked up for, so the same pin is not looked up twice and a stored zone is not replaced on open. */
    const eventZonePinRef = useRef<string | null>(null);
    // Who hosts: 'me', `ent:<enterprise pubkey>` for a keeper, or `group:<id>` for a convenor.
    const [eventHost, setEventHost] = useState('me');
    const [keeperOf, setKeeperOf] = useState<string[]>([]);
    const [keeperNames, setKeeperNames] = useState<Record<string, string>>({});
    const [eventWindow, setEventWindow] = useState<EventWindow>('all');
    // The phone's filter (apps/native map.tsx): the type pills, a category under Offers / Needs / All, the date chips under Events.
    // The category and the date window are remembered across type switches and each only filters while its row shows
    // (@beanpool/core map-type-filter.ts).
    const [mapType, setMapType] = useState<MapTypeFilter>('all');
    const [mapCategory, setMapCategory] = useState('all');
    const [categoryOpen, setCategoryOpen] = useState(false);
    const mapFilterState: MapFilterState<EventWindow> = { type: mapType, category: mapCategory, eventWindow };
    // The filter bar's height, measured, so the notes about where the pins were read from sit under it (two rows, and more at large text).
    const filterBarRef = useRef<HTMLDivElement | null>(null);
    const narrow = useNarrowScreen();
    // The category panel, and the room from its top to the window's foot (measured as it opens, and on a resize).
    const [categoryPanel, setCategoryPanel] = useState<HTMLDivElement | null>(null);
    const [categoryRoom, setCategoryRoom] = useState<number | null>(null);
    useLayoutEffect(() => {
        if (!categoryPanel) return;
        const measure = () => setCategoryRoom(Math.round(window.innerHeight - categoryPanel.getBoundingClientRect().top));
        measure();
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
    }, [categoryPanel]);
    const [filterH, setFilterH] = useState(0);
    // Offers and All fill with the brand green, Needs with the action orange: the phone's pill colours, from the central tokens.
    const categoryFill = mapType === 'needs' ? 'bg-bp-action-fill text-bp-action-on' : 'bg-bp-commit-fill text-bp-commit-on';
    function selectMapType(type: MapTypeFilter) {
        setMapType(type);
        setCategoryOpen(false);
        setPreviewPost(null);
        // Events brings its pins into view below the rows, as a date chip does (events round 2, B2).
        if (type === 'events') fitEventPins(eventWindow);
    }
    function clearMapFilters() {
        setMapType('all');
        setMapCategory('all');
        setEventWindow('all');
        setCategoryOpen(false);
    }
    useLayoutEffect(() => {
        const el = filterBarRef.current;
        if (!el) { setFilterH(0); return; }
        const measure = () => setFilterH(Math.round(el.getBoundingClientRect().height));
        measure();
        if (typeof ResizeObserver === 'undefined') return;
        const watch = new ResizeObserver(measure);
        watch.observe(el);
        return () => watch.disconnect();
    }, [showNewPost]);
    // Escape folds the category panel away.
    useEffect(() => {
        if (!categoryOpen) return;
        const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setCategoryOpen(false); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [categoryOpen]);
    /** True while the event form holds a copy of an existing event, so the form can say what did not come with it. */
    const [eventIsCopy, setEventIsCopy] = useState(false);
    /** Non-null while the event form is editing an existing event: its id and the form as it was opened. */
    const [eventEdit, setEventEdit] = useState<{ id: string; before: EventEditForm } | null>(null);
    const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
    const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
    const [pollDurationDays, setPollDurationDays] = useState<PollDays>(POLL_DAYS_DEFAULT);
    // Polls are anonymous unless their creator makes them an open vote, fixed once someone votes (2026-09-28).
    const [pollOpenVote, setPollOpenVote] = useState(false);
    // A typed Other, off unless the maker asks, and offered only where the node says it can (@beanpool/core poll-other).
    const [pollOther, setPollOther] = useState(false);
    const [nodeHasPollOther, setNodeHasPollOther] = useState(false);
    // A poll has no place. On a community that syncs by area it takes its author's area (design §3.4): the form says the
    // poll is shown there, or, to an author with none, that members nearby won't see it in their list.
    const nearbyLimits = useNearbyLimits(!!identity && showNewPost && newPostType === 'poll');
    const pollAuthorArea = useMyArea(showNewPost && newPostType === 'poll' && nearbyLimits !== null);
    const pollPlacelessNote = placelessListingNoteText(nearbyLimits !== null, pollAuthorArea);
    // A member starts one poll a week for the whole community: asked each time the Poll choice is open, so a member who can't yet
    // reads the day in place of the form (nothing is held back while it is asked, or where the node can't say; the node checks at
    // Create). A poll for one of the member's groups is not held to the week, so the notice stands only while the audience is
    // Everyone, and says a group is still open to them. `pollWeekHolds` is that: it replaces the fields and the Create button.
    const pollWaitUntil = usePollNextStart(!!identity && showNewPost && newPostType === 'poll');
    const pollWeekHolds = newPostType === 'poll' && pollWaitUntil !== null && audienceScope === 'public';
    // 3, 7 and 14 days for every member; 30 and 90 for an owner or an admin (@beanpool/core poll-length), read the way the other owner
    // controls are. A length the form no longer offers (the role was lost between two openings) falls back to the default.
    const pollDayChoices = usePollDayChoices(!!identity && showNewPost && newPostType === 'poll');
    const pollDays: PollDays = pollDayChoices.includes(pollDurationDays) ? pollDurationDays : POLL_DAYS_DEFAULT;
    // No category until the member picks one, as on the phone (new-listing.tsx): a post never lands in General by accident (P6).
    const [newPostCategory, setNewPostCategory] = useState('');
    const [newPostTags, setNewPostTags] = useState<string[]>([]);
    const [newPostFreeTags, setNewPostFreeTags] = useState<string[]>([]);
    const [eventTags, setEventTags] = useState<string[]>([]);
    const [eventFreeTags, setEventFreeTags] = useState<string[]>([]);
    const [newPostTitle, setNewPostTitle] = useState('');
    const [newPostDescription, setNewPostDescription] = useState('');
    const [newPostCredits, setNewPostCredits] = useState('');
    // Beans live in a local community here (preview or read-only, lib/features.ts): no price field, the line in its slot,
    // and the listing goes up free with its terms in the description (design §1 row 2). Live and hidden: as before.
    const priceMarked = marked(useFeatureMode('beans', !visitor));
    // What a post needs first (@beanpool/core postRulesFor), from the node's own Beans switch as the node decides it: where
    // Beans are off (the global node) a Need needs no Offer first and no photo, and no post waits for a profile photo.
    // Until the node's info arrives, the local rules stand.
    const nodeInfo = useCommunityInfo(!visitor);
    const beansHere = (nodeInfo?.features as { beans?: unknown } | undefined)?.beans !== false;
    const postRules = postRulesFor(beansHere);
    const openMembership = hostLetsInDefault(nodeInfo?.features as { openMembership?: boolean } | undefined);
    // Read by the map's tap handler, which is bound once per pin-drop mode.
    const openMembershipRef = useRef(openMembership);
    openMembershipRef.current = openMembership;
    const eventHostLetsIn = eventHostLetsInChoice ?? openMembership;
    const [newPostPriceType, setNewPostPriceType] = useState<PriceUnit>('fixed');
    // A price for each one (DESIGN-per-item-price-fable.md §2.4): how many the seller has, and the optional price for all of them.
    const [newPostItemCount, setNewPostItemCount] = useState('');
    const [newPostItemLot, setNewPostItemLot] = useState('');
    /** The box a refusal of the two above is about, with its sentence under it. */
    const [itemRefusal, setItemRefusal] = useState<{ field: PerItemField; text: string } | null>(null);
    const newPostPriceRef = useRef<HTMLInputElement>(null);
    // The units the list offers: Each (right after Total) only on an Offer and only once the node says it takes them up;
    // per year and per kilo only where the node's features answer says `priceUnitsKgYear`.
    const postUnits = priceUnitsOffered(nodeInfo?.features, newPostType);
    const postUnit: PriceUnit = postUnits.includes(newPostPriceType) ? newPostPriceType : 'fixed';
    const eachChosen = !priceMarked && postUnit === 'each';
    const [newPostRepeatable, setNewPostRepeatable] = useState(false);
    const [newPostCashAlsoNeeded, setNewPostCashAlsoNeeded] = useState(false);  // #108
    // #143 step 4 — per-listing reach. 'local' is the default and stays the default.
    const [newPostReach, setNewPostReach] = useState<PostReach>('local');
    const [alsoOnGlobal, setAlsoOnGlobal] = useState(false);
    const [takesQuestions, setTakesQuestions] = useTakeQuestionsTick(alsoOnGlobal);
    // Off, every time: a form put away or changed to another kind doesn't keep it.
    useEffect(() => { setAlsoOnGlobal(false); }, [showNewPost, newPostType]);
    const [newPostReachPeers, setNewPostReachPeers] = useState<string[]>([]);
    const [reachablePeerList, setReachablePeerList] = useState<ReachablePeer[]>([]);
    const [newPostPhotos, setNewPostPhotos] = useState<string[]>([]);
    // The photo box's helping line, for a form opened from one of the ideas (ComposerDraft photoHint, D5); none otherwise.
    const [newPostPhotoHint, setNewPostPhotoHint] = useState<string | null>(null);
    // Each photo's focus, the part its card keeps (core photo-focus.ts): held by the photo itself, so it goes wherever that photo
    // goes in newPostPhotos (taken off, several picked at once, the list put in whole), and the Adjust dialog opens on the photo,
    // not its place. And the focus an event edit opened with, to send only a change.
    const newPostFocus = usePhotoFocusByPhoto();
    const { resetFrom: resetNewPostFocus } = newPostFocus;
    const eventFocusFrom = useRef<string | null>(null);
    // The form's photos cleared (a post made, a form reset): their focus goes with them.
    useEffect(() => { if (newPostPhotos.length === 0) resetNewPostFocus([]); }, [newPostPhotos.length, resetNewPostFocus]);
    const [photosLeftOut, notePhotosLeftOut] = usePhotosLeftOut(newPostPhotos.length);
    const [composerShop, setComposerShop] = useState<ShopToggleState>({ kind: 'hidden' });
    const [composerInShop, setComposerInShop] = useState(false);
    const cancelDraftShopRef = useRef<(() => void) | null>(null);
    // Make this a Need (forum slice F9): the topic the draft came from, so the listing it makes is linked there once posted.
    // Held only from that draft to its post: any other way the composer opens or closes lets go of it.
    const draftTopicRef = useRef<string | null>(null);
    // One-shot (round 2, #3252 finding 1): every way the composer closes lets go of the topic, here in one place: the ✕, a
    // Poll or an Event posted from the topic's draft, a refusal's close. The listing's own post reads it before it closes.
    // Declared above the openDraft effect, so on a first render with a draft this clears first and the draft's topic stays.
    // The unfinished post kept in this browser (below) carries the topic, so a Need from a topic that waits while the page is
    // gone ("See my Offer" leaves the Map) is still linked once it posts: a composer closed lets the kept topic go too. Only a
    // close: the page mounting shut keeps it, for the kept post read just below. And only the topic of a post the form held: a
    // kept post a door left outside the form (`keptAside`, below) keeps its own (invariant A). The pin stays with the words, as
    // the phone's draft keeps it (closeNewPost).
    const composerWasOpen = useRef(false);
    useEffect(() => {
        if (showNewPost) { composerWasOpen.current = true; return; }
        composerSession.current += 1;
        setPosting(false);
        categorySheet.hide();
        setChooserFrom(null);
        draftTopicRef.current = null;
        // Closed with a door's question still open (D, below): the kept post goes back to wait outside the form, as it was,
        // its topic too, as the phone's Cancel leaves its draft; the next + or visit brings it back.
        const asking = kindAskRef.current;
        if (asking) setKindAsk(null);
        if (!composerWasOpen.current) return;
        composerWasOpen.current = false;
        if (keptAside.current) return;
        if (asking) { setKeptAside(); return; }
        const pending = keptPending.current;
        if (pending) keptPending.current = { ...pending, post: { ...pending.post, topic: null } };
        if (identity?.publicKey) keptPostClosed(identity.publicKey);
    }, [showNewPost, identity?.publicKey]);
    // The Need door (DESIGN-credit-unlock-offer-fable.md §2.7, "What they typed is kept"; the phone's FO3 the same): the Need the
    // node refused for the gift, as typed, set aside while an Offer from the gift's ideas is written in this same composer
    // (`offering`), and put back once that Offer posts. Let go of when the composer closes, a Need posts, or anything but an
    // Offer opens in it.
    const needAsideRef = useRef<{ need: NeedAside; offering: boolean } | null>(null);
    useEffect(() => { if (!showNewPost) needAsideRef.current = null; }, [showNewPost]);
    // The unfinished Offer or Need kept in this browser (lib/composer-draft.ts; DESIGN-credit-unlock-offer-fable.md §2.6, the
    // phone's draft the same): leaving the Map tab unmounts this page, so what was typed is put back as the page mounts,
    // and the composer says "Unfinished post · Start fresh" over it (`resumed`) until it goes up, starts fresh or another
    // post is put in its place.
    //
    // THE KEPT POST AND THE DOORS (review of #3435, round 2: the class, not its two cases). Every door that opens the
    // composer meets the kept post in doorMeetsKeptPost (below): the page's + (openFromPlus), another tab's openNewPost (the
    // Market's + ADD POST and Home's first post and first Offer, `map-post`; `map-post-need`, `-offer`, `-event`, `-poll`;
    // a bill's Post an Offer; a group's post here), the calendar's Start an event, and an event's Copy and Edit.
    //  A. The kept post goes back into the form when the door asks for no kind, or for the kept post's own kind, and not
    //     for a group (and asks first for the other of Offer and Need: D). Otherwise (an event, a poll, a group, an event's
    //     Copy or Edit, the calendar's Start an event) it stays kept, untouched (words, photos, topic), outside the form
    //     (`keptAside`), and comes back on the next plain + or the next visit. An event or a poll never takes its words, and
    //     a Copy's or an Edit's words are the event's: the ✕ drops them, so the next + brings the kept post back.
    //  B. When the kept post does go back in, its topic stays with it through every door: a door lets a topic go only when
    //     the form doesn't hold the kept post (`formKept`).
    //  C. The Offer posted from the gift's ideas over a Need set aside is never linked to the topic: the topic goes with the
    //     Need (needNow / putNeedBack), never with the Offer.
    //  D. A door that asks for an Offer over a kept Need, or a Need over a kept Offer (a bill's Post an Offer, the ideas'
    //     Something else, Home's first Need, `map-post-offer` / `-need`, and the form's own Offer and Need over a kept post
    //     waiting outside a blank form), asks as the phone does (new-listing.tsx:551-560, "Unfinished post"): the form holds
    //     the kept post, its own kind and words, under the question. Continue keeps it as it is; Start fresh empties the
    //     form on the door's kind, and only then does the kept post go. Typed into before a choice, it is still the kept
    //     post; closed with the question open, it goes back to wait outside the form, as it was.
    // As the page mounts the kept post is put in first, then the door App opened the page with has its say (the openNewPost
    // effect below), in the same render, so a door that doesn't take it never shows its words.
    const [resumed, setResumed] = useState(false);
    const keptRead = useRef(false);
    // The kind of the kept post the form holds (put back, or written as the kept post), or null when it holds none.
    const formKept = useRef<'offer' | 'need' | null>(null);
    // A kept post waits in this browser outside the form (A): nothing in the form writes over it, drops it or lets its topic go.
    const keptAside = useRef(false);
    // D: the kind a door asked for while the form holds the kept post of the other kind, under the question; null when none.
    const [kindAsk, setKindAskState] = useState<'offer' | 'need' | null>(null);
    const kindAskRef = useRef<'offer' | 'need' | null>(null);
    function setKindAsk(kind: 'offer' | 'need' | null) { kindAskRef.current = kind; setKindAskState(kind); }
    // The post as a door last put it in the form (keptPostPrint), so another door replaces it without asking until the member
    // changes it; `doorArm`: a door has just put its draft in, read as the form next draws.
    const doorPrint = useRef<string | null>(null);
    const doorArm = useRef(false);
    // A pin the form holds that is not on the map: a kept post's put back, or one a close took off it (the effect below putKeptIn).
    const keptPinToDraw = useRef<KeptPost['pin']>(null);
    function putKeptIn(kept: KeptPost) {
        keptAside.current = false;
        formKept.current = kept.type;
        audienceBecomes({ ...kept.audience, kept: true });
        setNewPostType(kept.type); setKindPicked(true);
        setNewPostTitle(kept.title); setNewPostDescription(kept.description); setNewPostCategory(kept.category);
        setNewPostTags(kept.tags); setNewPostFreeTags(kept.freeTags); setNewPostCredits(kept.credits);
        setNewPostPriceType(isPriceUnit(kept.priceType) ? kept.priceType : 'fixed');
        setNewPostRepeatable(kept.repeatable); setNewPostCashAlsoNeeded(kept.cashAlsoNeeded);
        putPhotosIn(kept.photos); notePhotosLeftOut(0, 0); resetNewPostFocus(kept.photos, kept.focus);
        setEventIsCopy(false);
        draftTopicRef.current = kept.topic;
        // Its pin as it was kept, at the precision the member chose; an Approximate one has no exact spot behind it any more.
        // A kept post with no pin leaves the form's pin as it is, as before the pin was kept.
        const pin = kept.pin;
        keptPinToDraw.current = pin;
        if (pin) {
            setPostLat(pin.lat); setPostLng(pin.lng); setPostApproximate(pin.approximate); setPinSource(null);
            exactPinRef.current = null;
            setPinDropMode(false);
        }
        doorPrint.current = kept.door ? keptPostPrint(kept) : null;
        setResumed(true);
    }
    // A pin put back as the page mounts (before the map is drawn) or while the composer is shut (keptPinToDraw, above): drawn on
    // the map once both are there, as a pin placed in the open composer is. Only while the form still holds that pin.
    useEffect(() => {
        const at = keptPinToDraw.current;
        if (!showNewPost || !at || !mapRef.current) return;
        keptPinToDraw.current = null;
        if (postLat === at.lat && postLng === at.lng) placePreviewPin(at.lat, at.lng);
    }, [showNewPost, postLat, postLng]);
    useEffect(() => {
        if (keptRead.current || !identity?.publicKey) return;
        keptRead.current = true;
        const kept = readComposerPost(identity.publicKey);
        if (kept) putKeptIn(kept);
    }, [identity?.publicKey]);
    /**
     * A: the kept post the form holds stays kept as it is, outside the form, its pin with it; the form starts blank for the
     * door. A post that can't carry a pin (a poll, a group's post) starts off the kept post's spot (takeKeptPinOff); an event
     * keeps it, as the phone's event opens on the saved draft's pin (new-listing resolveDroppedPin) and the form's own Event tab
     * does: it is still a place the member chose.
     */
    function setKeptAside(keepPin = false) {
        const pending = keptPending.current;
        keptPending.current = null;
        if (pending) keepComposerPost(pending.author, pending.post);
        keptAside.current = true;
        formKept.current = null;
        doorPrint.current = null;
        draftTopicRef.current = null;
        setResumed(false);
        blankOverNeed();
        if (!keepPin) takeKeptPinOff();
        setNewPostPhotoHint(null);
    }
    /**
     * A door that would take it (A: no kind or its own, no group or the kept post's own) on a page already open: a kept post
     * waiting outside the form comes back, as it would as the page mounts, unless the form holds words of the member's (a Copy's
     * are the event's; another group's go at this group's door, audienceBecomes).
     */
    function keptBack(kind?: string, group?: string) {
        if (!keptAside.current || !identity?.publicKey) return;
        const goes = eventIsCopy || (!!group && audienceNow.current.scope === 'group' && audienceNow.current.groupId !== group);
        if (!goes && keptPostHasWords({ title: newPostTitle, description: newPostDescription, photos: newPostPhotos })) return;
        const kept = readComposerPost(identity.publicKey);
        if (group && !(kept && sameAudience(kept.audience, audienceOfGroup(group)))) return;
        if (kept && kind && kind !== kept.type) return;
        keptAside.current = false;
        if (kept) putKeptIn(kept);
    }
    /**
     * A door opens the composer, asking for `kind` (or none) and for `group` (or none): A, B and D above. True when it asks
     * (D): the form then holds the kept post on its own kind, and the caller leaves the kind alone. A group's own door is the
     * kept post's when that was written for the same group: it meets it as the + does, and sets any other aside.
     */
    function doorMeetsKeptPost(kind?: 'offer' | 'need' | 'event' | 'poll', group?: string, ownPin = false): boolean {
        setKindAsk(null);
        pinTurn.current += 1;
        const listing = kind === 'offer' ? 'offer' : kind === 'need' ? 'need' : null;
        keptBack(listing ? undefined : kind, group);
        const held = formKept.current;
        const elsewhere = !!group && !sameAudience(audienceNow.current, audienceOfGroup(group));
        let asks = false;
        if (held && !elsewhere && listing && listing !== held) { setKindAsk(listing); asks = true; }
        else if (held && (elsewhere || (kind && kind !== held))) setKeptAside(kind === 'event' && !group && !ownPin);
        if (!formKept.current) draftTopicRef.current = null;
        return asks;
    }
    /** D: Start fresh under a door's question: the form empty on the door's kind, and only now the kept post goes. */
    function startFreshAs(kind: 'offer' | 'need') {
        setKindAsk(null);
        startFresh();
        setNewPostType(kind); setKindPicked(true);
    }
    /**
     * Start fresh (the resumed banner's, and under a door's question): the kept post goes and the form empties, its pin with
     * it, as the phone's Start fresh does (new-listing resetNewPost). The Need door's blank Offer keeps the pin
     * (blankOverNeed): there it is the member's place; here it was the kept post's. From a group's own page the new post is that
     * group's still.
     */
    function startFresh() {
        letKeptPostGo(); needAsideRef.current = null; blankOverNeed(); setNewPostPhotoHint(null);
        takeKeptPinOff();
        if (doorGroup.current) audienceBecomes(audienceOfGroup(doorGroup.current));
    }
    /** The form's pin (the kept post's) out of it and off the map, as the ✕ takes a pin off; one put back but not yet drawn too. */
    function takeKeptPinOff() {
        pinTurn.current += 1; // even with no pin there yet: My location was asked for the form as it was
        keptPinToDraw.current = null;
        setPostLat(null); setPostLng(null); setPostApproximate(false); setPinDropMode(false);
        exactPinRef.current = null;
        if (pinDropMarkerRef.current) {
            pinDropMarkerRef.current.remove();
            pinDropMarkerRef.current = null;
        }
    }
    // Whether a door on another tab opened the composer (openNewPost, a tool's draft, an event's Copy or Edit): only then does
    // its ✕ take the member back there (onNewPostClosedBack). The page's own + and the calendar's Start an event are the Map's.
    // A door raised over the open composer (the gift sheet's Something else or an idea, over a refused Need) leaves it as it
    // was, as App leaves its way back (lib/door-return.ts THE INVARIANT 4): the first door's stays the door's, the Map's the Map's.
    const newPostFromDoor = useRef(false);
    // The group whose own page opened this form, null for any other way in.
    const doorGroup = useRef<string | null>(null);
    const showNewPostRef = useRef(showNewPost);
    showNewPostRef.current = showNewPost;
    function composerFromDoor(group: string | null = null) {
        doorGroup.current = group;
        if (!showNewPostRef.current) { newPostFromDoor.current = true; newPostFromCalendar.current = false; }
    }
    // The page takes the composer for its own: no door's way back is left behind it, here or in App.
    function composerForMap() {
        doorGroup.current = null;
        newPostFromDoor.current = false;
        newPostFromCalendar.current = false;
        onNewPostLetGo?.();
    }
    // The calendar's "Start one ›" opened the composer: its ✕ (or the photo gate's close in its place) comes back to the
    // calendar open, as an item opened from the calendar does (#3454: you go back where you came from; owed web walk, 25 Dec
    // 2026). Let go once the composer closes any other way (a post that landed), and whenever another door or the + takes it.
    const newPostFromCalendar = useRef(false);
    function backToCalendarIfFromIt() {
        if (!newPostFromCalendar.current) return;
        newPostFromCalendar.current = false;
        setCalendarOpen(true);
    }
    useEffect(() => { if (!showNewPost && !profileGate) newPostFromCalendar.current = false; }, [showNewPost, profileGate]);
    // An event's Edit saved: back on that event, the composer's way back used up (App openSavedEvent).
    function showSavedEvent(id: string) {
        if (onEventSaved) onEventSaved(id);
        else onNavigate?.('marketplace', id);
    }
    const [closedBack, setClosedBack] = useState(false);
    function closedBackIfDoor() {
        if (!newPostFromDoor.current) return;
        newPostFromDoor.current = false;
        setClosedBack(true);
    }
    // Told after the close itself is handled: the effect on showNewPost above lets the kept post's topic and pin go, and it
    // must run before the tab change unmounts this page (which writes the kept post as it then stands).
    useEffect(() => {
        if (!closedBack) return;
        setClosedBack(false);
        onNewPostClosedBack?.();
    }, [closedBack, onNewPostClosedBack]);
    // A card, a pin, a list row or the calendar opening an item: in the Market, with Back to the Map (onOpenItem).
    function openItem(postId: string) {
        if (onOpenItem) onOpenItem(postId);
        else onNavigate?.('marketplace', postId);
    }
    function openFromPlus() {
        composerForMap();
        doorMeetsKeptPost();
        // The chooser, unless an unfinished post is in the form.
        setKindPicked(!!formKept.current);
        tryOpenComposer();
    }
    // Kept as it is written: an Offer or a Need in the composer, never an event or a poll, an edit or a copy. Written after a
    // short pause (a list of photos is not written on every key), and at once if the page goes first (leaving the Map tab).
    const keptPending = useRef<{ author: string; post: KeptPost } | null>(null);
    const keptFocus = JSON.stringify(newPostFocus.forPhotos(newPostPhotos) ?? null);
    useEffect(() => {
        const author = identity?.publicKey;
        if (!showNewPost || !author || eventEdit || eventIsCopy || (newPostType !== 'offer' && newPostType !== 'need')) return;
        const post: KeptPost = {
            type: newPostType, title: newPostTitle, description: newPostDescription, category: newPostCategory, tags: newPostTags,
            freeTags: newPostFreeTags, credits: newPostCredits, priceType: newPostPriceType, repeatable: newPostRepeatable,
            cashAlsoNeeded: newPostCashAlsoNeeded, photos: newPostPhotos, focus: JSON.parse(keptFocus), door: false,
            topic: draftTopicRef.current,
            // As it would be sent: an Approximate pin rounded, never the exact spot behind it (exactPinRef).
            pin: postLat != null && postLng != null ? { lat: postLat, lng: postLng, approximate: postApproximate } : null,
            audience: { scope: audienceScope, groupId: targetGroupId },
        };
        // A kept post waiting outside the form (A) stays as it is while the form holds nothing of the member's; an Offer or a
        // Need they write there takes its place, as the one kept post.
        if (keptAside.current) {
            // A group's post never takes the place of one waiting.
            if (!keptPostHasWords(post) || audienceScope === 'group') return;
            keptAside.current = false;
        }
        const print = keptPostPrint(post);
        if (doorArm.current) { doorArm.current = false; doorPrint.current = print; }
        // Every word and photo taken out: nothing is kept any more (the phone's draft, written empty, offers nothing back).
        if (!keptPostHasWords(post)) { keptPending.current = null; formKept.current = null; dropComposerPost(author); return; }
        post.door = doorPrint.current === print;
        formKept.current = newPostType;
        keptPending.current = { author, post };
        const timer = setTimeout(() => { keptPending.current = null; keepComposerPost(author, post); }, 300);
        return () => clearTimeout(timer);
    }, [showNewPost, identity?.publicKey, eventEdit, eventIsCopy, audienceScope, targetGroupId, newPostType, newPostTitle, newPostDescription, newPostCategory, newPostTags,
        newPostFreeTags, newPostCredits, newPostPriceType, newPostRepeatable, newPostCashAlsoNeeded, newPostPhotos, keptFocus, postLat, postLng,
        postApproximate]);
    useEffect(() => () => { const p = keptPending.current; if (p) keepComposerPost(p.author, p.post); }, []);
    // A reload unmounts nothing, so what is still waiting to be written is written as the page goes.
    useEffect(() => {
        const flush = () => { const p = keptPending.current; if (p) keepComposerPost(p.author, p.post); };
        window.addEventListener('pagehide', flush);
        return () => window.removeEventListener('pagehide', flush);
    }, []);
    /**
     * The post went up, or the member started fresh: nothing kept, nothing waiting to be written, no topic to link. A kept
     * post waiting outside the form (A) is never the one that went up: it stays.
     */
    function letKeptPostGo() {
        keptPending.current = null;
        if (!keptAside.current) dropComposerPost();
        formKept.current = null;
        draftTopicRef.current = null;
        setResumed(false);
    }
    // This opening's own send is out. One left behind is the words' (stillSending), not the next form's.
    const [posting, setPosting] = useState(false);
    useLayoutEffect(() => { pinTurn.current += 1; }, [showNewPost, posting, pinDropMode, postLat, postLng, postApproximate, newPostType, kindPicked, eventOnline]);
    /** The form's words as they stand, in the shape two posts are compared by (lib/composer-sends.ts). */
    function formWords(): PostWords {
        return {
            kind: newPostType, title: newPostTitle, description: newPostDescription,
            own: newPostType === 'poll' ? pollOptions
                : newPostType === 'event' ? [eventStart, eventEnd, eventPlaceName, eventNote, eventJoinLink] : [],
        };
    }
    // The form's words are on their way already, sent before the form was left, here or by the page before this one.
    const waiting = !eventEdit && !!identity && stillSending(identity.publicKey, formWords());
    // Every send that starts or ends, this page's or the one's before it: the button is drawn again, and a post that landed
    // leaves the form if the form still holds its words. Words changed since are the member's, and stay.
    const [, drawSends] = useState(0);
    const onSend = useRef<(author: string, landed: PostWords | null) => void>(() => {});
    onSend.current = (author, landed) => {
        if (author !== identity?.publicKey) return;
        const pending = keptPending.current?.post;
        // What is still waiting to be written is written first: whether a post that failed is kept is read from this browser.
        if (!landed && pending) keepComposerPost(author, pending);
        if (landed && pending && sameWords(landed, keptWords(pending))) keptPending.current = null;
        if (landed && !eventEdit && sameWords(landed, formWords())) emptySentForm(author);
        // The kept post was the one that went up, and the form has gone on to another kind: it holds no kept post any more.
        else if (landed && formKept.current && !keptPending.current && !readComposerPost(author)) { formKept.current = null; setResumed(false); }
        drawSends(n => n + 1);
    };
    useEffect(() => watchSends((author, landed) => onSend.current(author, landed)), []);
    /**
     * The form held the post that went up: empty, at the chooser. An Offer or a Need takes the kept post with it; a kept post
     * behind a poll or an event wasn't the one sent, and waits outside the form (A). What a door was asking about is up, so
     * the door has its way: its draft, or its kind.
     */
    function emptySentForm(author: string) {
        if (newPostType === 'offer' || newPostType === 'need') { letKeptPostGo(); blankOverNeed(); takeKeptPinOff(); setNewPostPhotoHint(null); }
        else {
            const begunHere = !!formKept.current;
            setKeptAside();
            // Begun in this form and sent as a poll or an event: its topic goes with the form, as a close lets it go.
            if (begunHere) keptPostClosed(author);
            keptAside.current = !!readComposerPost(author);
        }
        const asked = kindAskRef.current;
        setKindAsk(null);
        resetEventForm();
        resetPoll();
        cancelDraftShopRef.current?.(); setComposerShop({ kind: 'hidden' }); setComposerInShop(false);
        setAlsoOnGlobal(false);
        setKindPicked(!!asked || !!replaceAsk);
        if (asked) setNewPostType(asked);
        if (replaceAsk) putDraftIn(replaceAsk);
    }
    /**
     * A post goes out with the form's words. `left`: the member has closed this opening of the form, or the page has gone.
     * `failed`: said in the form while they are in it; after that, wherever they are, unless its words are kept.
     */
    function sendForm() {
        setPosting(true);
        const session = composerSession.current;
        const left = () => session !== composerSession.current;
        const send = postGoesOut(identity?.publicKey ?? '', formWords());
        return {
            left, landed: send.landed,
            failed: (e: any, what: string) => {
                // Refused for a group they are no longer in, or one that closed: the list says so, and the row asks.
                if (audience.scope === 'group') loadGroups();
                if (left()) send.failed(() => alert(failedAwayWords(e, what))); else showPostError(e, what);
            },
            over: () => { send.over(); if (!left()) setPosting(false); },
        };
    }
    // The node refused the post for a new account's limit or a moderation pause (G3): its own words, shown in the
    // form above the button, and the limits card for a limit. Cleared when the form closes.
    const [postRefusal, setPostRefusal] = useState<NodeRefusal | null>(null);
    useEffect(() => { if (!showNewPost) setPostRefusal(null); }, [showNewPost]);
    // The button is held below the form's scrolling part, so a refusal is brought into view.
    useEffect(() => {
        if (postRefusal) document.querySelector('[data-testid="post-refusal"]')?.scrollIntoView?.({ block: 'center' });
    }, [postRefusal]);
    // On a node that shows visitors its listings (the global one), the composer says so under the photos (G9a §7). Read
    // when the composer first opens, from the page's one shared read of /api/community/info; said only when it answers.
    const [visitorNote, setVisitorNote] = useState<string | null>(null);
    useEffect(() => {
        if (!showNewPost || visitorNote !== null || !identity) return;
        let cancelled = false;
        communityInfoOnce()
            .then(info => { if (!cancelled && visitorsSeeListings(info)) setVisitorNote(composerVisitorNote(info.profile)); })
            .catch(() => {});
        return () => { cancelled = true; };
    }, [showNewPost, visitorNote, identity]);
    useEffect(() => {
        if (!showNewPost || nodeHasPollOther) return;
        let cancelled = false;
        communityInfoOnce()
            .then(info => { if (!cancelled && (info as { pollOther?: unknown }).pollOther === true) setNodeHasPollOther(true); })
            .catch(() => {});
        return () => { cancelled = true; };
    }, [showNewPost, nodeHasPollOther]);
    /** A failed save: the node's refusal in the form, anything else as before. */
    function showPostError(e: any, fallback: string) {
        // A Need the Beans they hold don't cover (GIFT_WAITING or OFFER_FIRST, DESIGN-credit-unlock-offer-fable.md §2.7): the one
        // sheet, and the composer stays open behind it with what they typed, kept while an Offer is written in its place.
        if (giftSheetFor(e)) {
            if (newPostType === 'need') needAsideRef.current = { need: needNow(), offering: false };
            return;
        }
        const refusal = nodeRefusal(e);
        if (refusal) setPostRefusal(refusal);
        // A repeating event's refusals are the node's own sentences, shown in the member's language (DESIGN-event-times §8).
        else alert(repeatRefusalText(e?.message) || fallback);
    }
    const [validationErrors, setValidationErrors] = useState<Set<string>>(new Set());
    const [nodeRadius, setNodeRadius] = useState<{lat: number, lng: number, radiusKm: number} | null>(null);
    // Whether the node has told us where this community is. 'unknown' when the config could not be fetched, so
    // the page never claims the location is missing when it only failed to ask.
    const [nodeLocation, setNodeLocation] = useState<'pending' | 'set' | 'unset' | 'unknown'>('pending');
    // True once the first load of posts and enterprise pins has finished, so a fit to them sees them all.
    const [pinsLoaded, setPinsLoaded] = useState(false);
    // True once the map has been given its first view: the node's location, the community's own pins, or the
    // neutral view. After that the map is the member's: nothing re-centres it (except their own taps).
    const centredRef = useRef(false);
    const [previewPost, setPreviewPost] = useState<MarketplacePost | null>(null);
    // The bubble open as a list, by a tap or by itself: its pins' keys, read against the pins on the map now (lib/map-stack.ts).
    const [stackList, setStackList] = useState<StackListState>(() => { const kept = savedStackList; savedStackList = null; return kept ?? STACK_LIST_CLOSED; });
    const stackKeys = stackList.open;
    const [pinsOnMap, setPinsOnMap] = useState<ReadonlyMap<string, StackPin>>(new Map());
    // True once the pins on the map were built from the posts. An enterprise's pin can arrive first, and it would read as
    // every row of the list being gone.
    const [pinsFromPosts, setPinsFromPosts] = useState(false);
    const pinKeysRef = useRef(new Map<L.Layer, string>());
    const stack = useMemo(() => (stackKeys ? stackPins(stackKeys, pinsOnMap) : []), [stackKeys, pinsOnMap]);
    const stackOpen = stack.length > 0;
    // The category panel folds away on anything that takes the map's attention, as the phone's does (its 'dismiss'): a pin's
    // card, a bubble's list, the composer.
    useEffect(() => {
        if (previewPost || stackOpen || showNewPost) setCategoryOpen(false);
    }, [previewPost, stackOpen, showNewPost]);
    const stackListRef = useRef(stackList);
    stackListRef.current = stackList;
    const [calendarOpen, setCalendarOpen] = useState(() => { const kept = savedCalendarOpen; savedCalendarOpen = false; return kept; });
    // Whether a door on another tab opened the calendar: only then does ✕ or Esc take the member back there.
    const calendarFromDoor = useRef(false);
    // Every row gone is the list gone: it does not come back by itself when a date chip brings those pins back.
    useEffect(() => {
        if (stackKeys && !stackOpen && pinsFromPosts) setStackList(stackDropped);
    }, [stackKeys, stackOpen, pinsFromPosts]);
    // A post over the map or the composer wins: the list neither opens nor closes under them. (No card here opens a photo
    // any more: a card's photo is part of the card and opens the item, whose own page has the enlarge.)
    const stackBlocked = useRef(false);
    stackBlocked.current = covered || showNewPost || pinDropMode;
    const previewRef = useRef(previewPost);
    previewRef.current = previewPost;
    const [blocklistVersion, setBlocklistVersion] = useState(0);
    const [inactiveEnterpriseKeys, setInactiveEnterpriseKeys] = useState<Set<string>>(new Set());
    const [enterprises, setEnterprises] = useState<EnterpriseMapPin[]>([]);

    // Keyboard accessibility: Escape closes preview card or stack list
    useEffect(() => {
        if ((!previewPost && !stackOpen) || covered) return;
        const handleKeyDown = (e: globalThis.KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setPreviewPost(null);
                setStackList(stackShut);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [previewPost, stackOpen, covered]);

    // A pin's card takes the list's place.
    useEffect(() => {
        if (previewPost) setStackList(stackDropped);
    }, [previewPost]);

    useEffect(() => {
        return onBlocklistUpdated(() => {
            setBlocklistVersion(v => v + 1);
        });
    }, []);

    const blockedSet = useMemo(() => new Set(getBlockedUsers()), [blocklistVersion]);

    useEffect(() => {
        if (previewPost && (blockedSet.has(previewPost.authorPublicKey) || inactiveEnterpriseKeys.has(previewPost.authorPublicKey))) {
            setPreviewPost(null);
        }
    }, [previewPost, blockedSet, inactiveEnterpriseKeys]);

    const [useModernMarkers, setUseModernMarkers] = useState(() => {
        return localStorage.getItem('beanpool_modern_markers') !== 'false';
    });
    // A guest has no balance on the node, so it is only asked once App knows the viewer is a member.
    const canLoadBalance = isMember !== false && isMember !== null;
    // keeperOf is an enterprises rule: where it is in preview (the global node) the member's balance is never asked (lib/features
    // readsOwn). A Need is the node's to decide (the one credit rule, D1): its refusal opens the gift's sheet (showPostError).
    const readsKeeperOf = useReadsOwn('enterprises', canLoadBalance && !!identity);

    useEffect(() => {
        if (!canLoadBalance || !identity || !readsKeeperOf) return;
        let cancelled = false;
        getBalance(identity.publicKey)
            .then(b => { if (!cancelled) setKeeperOf(Array.isArray(b.keeperOf) ? b.keeperOf : []); })
            .catch(() => {});
        return () => { cancelled = true; };
    }, [identity?.publicKey, canLoadBalance, readsKeeperOf]);
    const photoRequired = newPostType !== 'need' || postRules.needPhoto;

    // Names for the "Post as" choices, fetched only when a keeper opens the event form.
    useEffect(() => {
        if (newPostType !== 'event' || keeperOf.length === 0 || Object.keys(keeperNames).length > 0) return;
        let cancelled = false;
        getTreasuries()
            .then(res => {
                if (cancelled) return;
                const names: Record<string, string> = {};
                for (const t of res?.treasuries || []) if (keeperOf.includes(t.publicKey)) names[t.publicKey] = t.name;
                setKeeperNames(names);
            })
            .catch(() => {});
        return () => { cancelled = true; };
    }, [newPostType, keeperOf, keeperNames]);
    // ⚡ Bolt: O(1) Map lookup for user groups by ID instead of O(G) .find() scans on render
    const userGroupsById = useMemo(() => new Map(userGroups.map(g => [g.id, g])), [userGroups]);
    const convenorGroups = userGroups.filter(g => g.viewerRole === 'convenor');
    // An edit sends no audience: who sees an event is fixed when it is made.
    const audienceHeld = !eventEdit && mustAskAudience(audience, userGroups);
    // The group the row shows, by the name the row gives it; none for Everyone, or while the row asks.
    const audienceGroup = audienceScope === 'group' && !audienceHeld ? userGroupsById.get(targetGroupId) : undefined;
    const audienceName = audienceGroup ? groupNameShown(audienceGroup) : null;
    // The host the form stands by: an enterprise hosts for everyone, a group for itself, so a host left from another audience
    // is Me. Else an event written for a group went out to everyone, the enterprise's.
    const hostNow = hostFits(eventHost, audience) ? eventHost : 'me';
    // The enterprise a copy names, when the list of theirs doesn't have it (not answered, or no longer theirs): Post as still names
    // it, for the event goes out from it. A select with no option for its value would show Me.
    const hostUnlisted = hostNow.startsWith('ent:') && !keeperOf.includes(hostNow.slice(4));
    // An enterprise is hosting this event, so its audience is the whole community and nothing else (#1054).
    const enterpriseHostsEvent = newPostType === 'event' && !eventEdit && hostNow.startsWith('ent:');

    // #143 step 4 — which communities a listing could be aimed at. Fetched once; failure is silent and
    // leaves the list empty, which hides the reach chooser. That is the right failure: a member should not be
    // shown a partner they might not have, and 'local' is what they get, which is the safe answer anyway.
    useEffect(() => {
        if (visitor) return;
        let cancelled = false;
        getReachablePeers()
            .then(r => { if (!cancelled) setReachablePeerList(r.peers ?? []); })
            .catch(() => {});
        return () => { cancelled = true; };
    }, []);

    useEffect(() => {
        const handleStorage = () => {
            setUseModernMarkers(localStorage.getItem('beanpool_modern_markers') !== 'false');
        };
        window.addEventListener('storage', handleStorage);
        return () => window.removeEventListener('storage', handleStorage);
    }, []);

    // Listing requires a name + photo — checked up front (here and at the FAB) so
    // nobody fills in a whole post first. Incomplete → a prompt that opens the wizard.
    const tryOpenComposer = useCallback(async () => {
        // A visitor has no key to post with; the lobby's Join is the way.
        if (!identity) return;
        // The Beans switch from the page's shared read, not this render's nodeInfo: opened from another tab (openNewPost),
        // this runs on the first render, before the info has arrived. A read that fails keeps the local rules.
        const [status, info] = await Promise.all([
            getProfileStatus(identity),
            Promise.resolve().then(() => communityInfoOnce()).catch(() => null),
        ]);
        if (!postRulesFor((info?.features as { beans?: unknown } | undefined)?.beans !== false).profilePhoto) { status.missingAvatar = false; status.notRead = false; }
        if (status.missingName || status.missingAvatar || status.notRead) {
            draftTopicRef.current = null;
            setProfileGate(status);
            return;
        }
        setShowNewPost(true);
    }, [identity]);

    // The member's own groups, for who sees a post: asked for as theirs, not found among the first page of everyone's. A closed
    // one takes nothing new.
    const loadGroups = useCallback(() => {
        if (!identity?.publicKey) return;
        setGroupsAre('asked');
        getGroups({ member: identity.publicKey })
            .then(groups => { setUserGroups(groupsToPostTo(groups)); setGroupsAre('read'); })
            .catch(e => { console.error(e); setGroupsAre('failed'); });
    }, [identity]);
    useEffect(loadGroups, [loadGroups]);

    // Auto-open post form when navigated from marketplace or groups
    useEffect(() => {
        if (openNewPost) {
            onOpenNewPostHandled?.();
            composerFromDoor(initialGroupId ?? null);
            // The ideas' "Something else" at the Need door: a blank Offer over the Need set aside, on the member's pin. The
            // topic goes with the Need, never the Offer (C). Any other door meets the kept post (A, B), before its group.
            // A door that asks (D) leaves the form on the kept post's own kind, under its question.
            const aside = needAsideRef.current;
            let asks = false;
            if (aside && initialPostType === 'offer') {
                aside.offering = true; blankOverNeed(); setResumed(false); setKindAsk(null); draftTopicRef.current = null;
            } else {
                needAsideRef.current = null;
                asks = doorMeetsKeptPost(initialPostType, initialGroupId);
            }
            if (initialGroupId) audienceBecomes(audienceOfGroup(initialGroupId));
            if (initialPostType && !asks) setNewPostType(initialPostType);
            setKindPicked(!!initialPostType || !!formKept.current);
            setNewPostPhotoHint(null);
            tryOpenComposer();
        }
    }, [openNewPost, initialGroupId, initialPostType, onOpenNewPostHandled, tryOpenComposer]);

    // A tool's draft (openDraft): its fields in the composer, as the member would have typed them, and nothing posted.
    // Everything the draft doesn't say starts as a new post's would: a composer left open on a group, a pin or a peer
    // reach never carries into the tool's post.
    // Over an unfinished post of the member's own (kept, or being typed, and not a door's untouched draft), it asks first, as
    // the phone's doors do (apps/native/tools/doors.ts replaceUnfinishedPost): Go on puts the draft in, Cancel keeps the post.
    // Never over the Need the Need door sets aside: its Offer is written beside it, not in its place.
    const [replaceAsk, setReplaceAsk] = useState<ComposerDraft | null>(null);
    // Before the door's effect below, which may ask as the page mounts: a form closed lets the question go with it.
    useEffect(() => { if (!showNewPost) setReplaceAsk(null); }, [showNewPost]);
    useEffect(() => {
        if (!openDraft) return;
        onDraftOpened?.();
        composerFromDoor();
        setKindAsk(null);
        setKindPicked(true);
        const overNeed = !!needAsideRef.current && openDraft.type === 'offer';
        const author = identity?.publicKey;
        const own = keptPending.current?.post ?? (author ? readComposerPost(author) : null);
        if (!overNeed && own && !own.door) {
            setReplaceAsk(openDraft);
            tryOpenComposer();
            return;
        }
        putDraftIn(openDraft);
    }, [openDraft, onDraftOpened, tryOpenComposer]);
    function putDraftIn(openDraft: ComposerDraft) {
        setReplaceAsk(null);
        setResumed(false);
        keptAside.current = false; // the draft is the kept post now (Go on replaced it, or nothing of the member's was kept)
        doorArm.current = true;
        draftTopicRef.current = openDraft.forumTopicId ?? null;
        // An idea at the Need door (§2.7): the Offer is written here with the Need set aside, on the member's own pin.
        const aside = needAsideRef.current;
        const overNeed = !!aside && openDraft.type === 'offer';
        if (aside && overNeed) aside.offering = true; else needAsideRef.current = null;
        audienceBecomes(EVERYONE);
        resetEventForm();
        setNewPostType(openDraft.type); setKindPicked(true);
        setNewPostTitle(openDraft.title);
        setNewPostDescription(openDraft.description);
        setNewPostCategory(openDraft.category ?? '');
        setNewPostTags([]);
        setNewPostFreeTags([]);
        setNewPostCredits(openDraft.credits === null ? '' : String(openDraft.credits));
        setNewPostPriceType(openDraft.priceType ?? 'fixed');
        setNewPostItemCount('');
        setNewPostItemLot('');
        setItemRefusal(null);
        setNewPostRepeatable(openDraft.repeatable);
        setNewPostCashAlsoNeeded(openDraft.cashAlsoNeeded);
        setNewPostReach('local');
        setNewPostReachPeers([]);
        putPhotosIn(openDraft.photos ?? []);
        setNewPostPhotoHint(openDraft.photoHint ?? null);
        notePhotosLeftOut(0, 0); // a list put in whole is no pick: no 'left out' line (review of #3391)
        resetNewPostFocus(openDraft.photos ?? []); // and no focus: a tool's photos carry none (review of #3390)
        if (!overNeed) takeKeptPinOff();
        setValidationErrors(new Set());
        // A newer draft drops the older draft's shop read; App clearing openDraft (onDraftOpened) must not, or the shop
        // read never lands and "Put this in your shop" never shows (deciding review on 32d23da1).
        cancelDraftShopRef.current?.();
        let active = true;
        cancelDraftShopRef.current = () => { active = false; };
        if (openDraft.type === 'offer') {
            void (async () => {
                try {
                    const mine = await readMyShop({ timeoutMs: 5000 });
                    if (!active) return;
                    const st = shopToggleState(mine);
                    setComposerShop(st);
                    setComposerInShop(shopTakesOffers(st) && openDraft.shop !== false);
                } catch {
                    if (active) {
                        setComposerShop({ kind: 'hidden' });
                        setComposerInShop(false);
                    }
                }
            })();
        } else {
            setComposerShop({ kind: 'hidden' });
            setComposerInShop(false);
        }
        tryOpenComposer();
    }

    // Initialize map
    useEffect(() => {
        if (!mapContainer.current || mapRef.current) return;

        // Coming back to the tab: open where the member left it, and do not centre it again.
        const restored = savedView;
        centredRef.current = !!restored;
        const map = L.map(mapContainer.current, {
            center: restored?.center ?? NEUTRAL_CENTER,
            zoom: restored?.zoom ?? NEUTRAL_ZOOM,
            zoomControl: false, // We add custom controls
            attributionControl: false,
        });

        // OSM tiles
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
        }).addTo(map);

        // We use custom controls instead of Leaflet's built-in zoom
        // L.control.zoom removed — custom FAB pill provides zoom + dark + locate

        // Attribution bottom-right (small)
        L.control.attribution({ position: 'bottomright', prefix: false })
            .addAttribution('© <a href="https://openstreetmap.org">OSM</a>')
            .addTo(map);

        // Map click to dismiss preview
        map.on('click', () => {
            setPreviewPost(null);
            setStackList(stackShut);
            setCategoryOpen(false);
        });

        // Markers layer
        const clusterGroup = L.markerClusterGroup({
            showCoverageOnHover: false,
            maxClusterRadius: 40,
            // A tap on a bubble is ours: its zoom stops at a cap, and a bubble the cap cannot part opens as a list (Marty,
            // 2 Nov). The library's zoom has no cap and its spiral is what the list replaces.
            zoomToBoundsOnClick: false,
            spiderfyOnMaxZoom: false,
            // The phone's bubble (lib/map-pin-style.ts): blue, a white ring and a glow, sized by the pins inside, 99+ from 99.
            iconCreateFunction: (cluster) => L.divIcon({ ...clusterIcon(cluster.getChildCount()), className: 'custom-cluster-icon' }),
        });
        clusterGroup.on('clusterclick clusterkeypress', (e: any) => {
            if (e.type === 'clusterkeypress' && e.originalEvent?.keyCode !== 13) return;
            setPreviewPost(null);
            const plan = planBubbleTap<L.LatLng, L.LatLngBounds>(e.layer, (bounds) => map.getBoundsZoom(bounds, false, L.point(50, 50)));
            if (plan.kind === 'zoom') {
                setStackList(stackDropped);
                map.setView(plan.center, plan.zoom);
                return;
            }
            setStackList(stackTapped(e.layer.getAllChildMarkers().flatMap((m: L.Layer) => pinKeysRef.current.get(m) ?? [])));
            const lift = stackLift(map.latLngToContainerPoint(e.layer.getLatLng()).y, visibleMapFrame(map));
            if (lift > 0) map.panBy([0, lift]);
        });
        markersRef.current = clusterGroup.addTo(map);

        // The list opens and closes by itself only when the map has stopped, and a card left open from somewhere else gives way to it (core's settleMapStop).
        const stackRest = stackRestWatch(() => {
            const bubbles = bubblesOnMap(pinKeysRef.current, (pin) => clusterGroup.getVisibleParent(pin as L.Marker), (at: L.LatLng) => map.latLngToContainerPoint(at));
            const card = previewRef.current;
            const placed = card?.lat != null && card.lng != null;
            const settled = settleMapStop(stackListRef.current, {
                view: visibleMapFrame(map), bubbles, atCap: map.getZoom() >= MAP_TAP_CAP_ZOOM,
                // An online event's card, opened from its post, has no pin to have left: nothing moves it.
                blocked: stackBlocked.current || (!!card && !placed),
                card: placed ? map.latLngToContainerPoint([card.lat!, card.lng!]) : null,
            });
            setStackList(settled.list);
            if (settled.closeCard) setPreviewPost(null);
        });
        map.on('movestart zoomstart', stackRest.moving);
        map.on('moveend', stackRest.stopped);

        mapRef.current = map;

        // Light mode by default — no filter needed

        // We specifically DO NOT request location on init here anymore
        // map.locate({ setView: false });
        // map.on('locationfound', (e) => {
        //     setUserMarker(map, e.latlng);
        // });

        // We specifically DO NOT request location on init here anymore
        // map.locate({ setView: false });
        // map.on('locationfound', (e) => {
        //     setUserMarker(map, e.latlng);
        // });

        // Draw service radius circle from node config & center map on node location (first visit only)
        getNodeConfig().then(config => {
            if (!(config.serviceRadius && typeof config.serviceRadius.lat === 'number' && typeof config.serviceRadius.lng === 'number')) {
                // The operator has never set where this community is. The effect below centres on its own pins.
                setNodeLocation('unset');
                return;
            }
            setNodeLocation('set');
            if (mapRef.current) {
                setNodeRadius(config.serviceRadius);
                const { lat, lng, radiusKm } = config.serviceRadius;
                if (radiusCircleRef.current) {
                    mapRef.current.removeLayer(radiusCircleRef.current);
                    radiusCircleRef.current = null;
                }
                if (radiusKm && radiusKm > 0) {
                    radiusCircleRef.current = L.circle([lat, lng], {
                        radius: radiusKm * 1000,
                        ...areaRingLeafletStyle(),
                        interactive: false,
                    }).addTo(mapRef.current);
                }
                if (centredRef.current) return;
                centredRef.current = true;
                if (radiusCircleRef.current) {
                    // Frame the map around the radius so it touches the edges
                    mapRef.current.fitBounds(radiusCircleRef.current.getBounds(), { padding: [10, 10] });
                } else {
                    // Radius is 0 or unassigned — center map on node lat/lng directly
                    mapRef.current.setView([lat, lng], DEFAULT_ZOOM);
                }
            }
        }).catch(() => { setNodeLocation('unknown'); });

        return () => {
            stackRest.moving();
            if (centredRef.current) {
                try {
                    const c = map.getCenter();
                    savedView = { center: [c.lat, c.lng], zoom: map.getZoom() };
                } catch { /* map never laid out; nothing worth keeping */ }
            }
            map.remove();
            mapRef.current = null;
        };
    }, []);

    function locateOnce(
        map: L.Map,
        setView: boolean,
        onFound: (latlng: L.LatLng) => void,
        onError: () => void
    ) {
        const onLocationFound = (e: L.LocationEvent) => {
            cleanup();
            onFound(e.latlng);
        };
        const onLocationError = () => {
            cleanup();
            onError();
        };
        function cleanup() {
            map.off('locationfound', onLocationFound);
            map.off('locationerror', onLocationError);
        }

        map.on('locationfound', onLocationFound);
        map.on('locationerror', onLocationError);
        map.locate({ setView, maxZoom: 16 });
    }

    function handleLocate() {
        if (!mapRef.current) return;
        setLocating(true);
        const map = mapRef.current;
        locateOnce(
            map,
            true,
            (latlng) => {
                setUserMarker(map, latlng);
                setUserLocation({ lat: latlng.lat, lng: latlng.lng });
                setLocating(false);
            },
            () => {
                setLocating(false);
            }
        );
    }

    // User location marker (pulsing purple dot)
    function setUserMarker(map: L.Map, latlng: L.LatLng) {
        if (userMarkerRef.current) {
            userMarkerRef.current.setLatLng(latlng);
            return;
        }
        const icon = L.divIcon({
            className: '',
            html: `<div class="user-marker-pulse"></div>`,
            iconSize: [18, 18],
            iconAnchor: [9, 9],
        });
        userMarkerRef.current = L.marker(latlng, { icon, zIndexOffset: 1000 }).addTo(map);
    }

    const lastRefreshTimeRef = useRef<number>(0);
    const refreshPromiseRef = useRef<Promise<void> | null>(null);

    // Where the pins are read from on a node that keeps each member to the listings near their area (lib/listings-near,
    // DESIGN-global-sync-by-area §5): the nearest MAP_NEAR_LIMIT within the Market's distance setting, else within the
    // node's radius of the member's stored area. The first read waits until that is known (NEAR_WAIT_MS at most); a
    // node without the switch, a visitor, and a read that fails all read as before.
    const [nearbyListings, setNearbyListings] = useState<{ radiusKm: number } | null>(null);
    const [memberArea, setMemberArea] = useState<{ lat: number; lng: number } | null>(null);
    const [nearKnown, setNearKnown] = useState(false);
    const [everywhere, setEverywhere] = useState(false);
    const [radiusSetting] = useState(() => loadRadiusSettings());
    // The member's area could not be read (the node busy or down): a note says so, with Try again, as the Market's line
    // does, rather than reading from everywhere with no word.
    const [areaFailed, setAreaFailed] = useState(false);
    const [areaStanding, setAreaStanding] = useState<string | null>(null);
    const [areaTry, setAreaTry] = useState(0);
    useEffect(() => {
        // A visitor reads the lobby's list as before, and asks nothing more for it.
        if (visitor) { setNearKnown(true); return; }
        let cancelled = false;
        const known = () => { if (!cancelled) setNearKnown(true); };
        const timer = setTimeout(known, NEAR_WAIT_MS);
        communityInfoOnce()
            .then(async info => {
                if (cancelled) return;
                const nearby = info?.features?.nearbyListings ?? null;
                setNearbyListings(nearby);
                if (nearby && identity?.publicKey) {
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
    }, [identity?.publicKey, visitor, areaTry]);
    const near = useMemo(
        () => nearKnown ? nearRead({ nearbyListings, setting: radiusSetting, area: memberArea, visitor: !!visitor, everywhere }) : null,
        [nearKnown, nearbyListings, radiusSetting, memberArea, visitor, everywhere],
    );
    // After Show everywhere, where the map would read from again: Near your area (or the place picked) brings it back.
    const nearAgain = useMemo(
        () => everywhere ? nearRead({ nearbyListings, setting: radiusSetting, area: memberArea, visitor: !!visitor }) : null,
        [everywhere, nearbyListings, radiusSetting, memberArea, visitor],
    );
    // A pin pushed over the live feed joins the map only inside the circle the map was read for.
    const fitsMap = useCallback((p: MarketplacePost): boolean => fitsMapList(p) && (!near
        || (p.lat != null && p.lng != null && haversineDistance(near.circle.lat, near.circle.lng, p.lat, p.lng) <= near.circle.radiusKm)), [near]);

    // Load marketplace posts (home + enabled peers from localStorage)
    const refreshPosts = useCallback(async () => {
        // Not before this node's way of reading is known, so the first read is made once, from the right place.
        if (!nearKnown) return;
        if (refreshPromiseRef.current) return refreshPromiseRef.current;
        const p = (async () => {
            // Listings pushed while this read is in flight are replayed over it: it left before them.
            const liveMark = liveChangeMark();
            try {
                // A visitor's map has no enterprises: off on the global node, and their reads are members' only.
                if (!visitor) getEnterpriseStatuses().then(res => {
                    const inactiveKeys = new Set(
                        (res?.enterprises || [])
                            .filter((t: any) => t.paused || t.status === 'winding_up' || t.status === 'completed')
                            .map((t: any) => t.publicKey)
                    );
                    setInactiveEnterpriseKeys(inactiveKeys);
                }).catch(() => { /* nothing is hidden when the statuses can't be read */ });
                const [pinsRes, localData, ownData] = await Promise.all([
                    visitor ? Promise.resolve({ enterprises: [] }) : getEnterpriseMapPins().catch(() => ({ enterprises: [] })),
                    // Events are opt-in on the node (docs/events-on-the-map.md §2.6); this page pins them. Where the node
                    // reads by area, the nearest within the radius, and the viewer's own pins wherever they are. Read from
                    // the distance setting: cut to the exact circle (the node was asked for a wider one), page after page
                    // while a full one leaves fewer than MAP_NEAR_LIMIT or one not yet read could be nearer (lib/listings-near
                    // readNearestInCircle).
                    near
                        ? readNearestInCircle(near, MAP_NEAR_LIMIT, page => getMarketplacePosts({ ...MAP_LIST_FILTER, ...nearParams(near), limit: MAP_NEAR_LIMIT, ...page }))
                        : getMarketplacePosts({ ...MAP_LIST_FILTER }),
                    near && identity ? getMarketplacePosts({ ...MAP_LIST_FILTER, author: identity.publicKey, limit: MAP_NEAR_LIMIT }).catch(() => []) : Promise.resolve([]),
                    // No read for online events (the Market makes one beside its radius read): they have no place, so the
                    // map has nothing to draw for them (review of #1952, finding 8).
                ]);
                setEnterprises(pinsRes?.enterprises || []);
                // Pins come with the read from anywhere, for the Market. The map is the circle it was read for (design §2.2).
                const inCircle = near ? localData.filter(fitsMap) : localData;
                const ownIds = new Set(inCircle.map(p => p.id));
                let allPosts: MarketplacePost[] = [...inCircle, ...ownData.filter(p => !ownIds.has(p.id))];

                // Only fetch from peers the user has toggled on; never for a visitor, whose lobby reads this node's
                // guest list and no other community's (G9a §7).
                const enabledPeers = visitor ? new Set<string>() : loadEnabledPeers();
                if (enabledPeers.size > 0) {
                    const nodeInfo = await getNodeInfo('');
                    const peersToFetch = (nodeInfo.peerNodes || [])
                        .filter((n: any) => n.publicUrl && enabledPeers.has(n.publicUrl));

                    if (peersToFetch.length > 0) {
                        const remoteResults = await Promise.allSettled(
                            peersToFetch.map(async (n: any) => {
                                const remotePosts = await getRemotePosts(n.publicUrl);
                                // Events are this community only in v1 (§2.4).
                                return remotePosts.filter((p: any) => p.type !== 'event').map((p: any) => ({ ...p, _remoteNode: n.publicUrl, _remoteCallsign: n.callsign }));
                            })
                        );
                        for (const result of remoteResults) {
                            if (result.status === 'fulfilled') allPosts = allPosts.concat(result.value);
                        }
                    }
                }
                setPosts(replayLiveChanges(liveMark, allPosts, fitsMap));
                setPinsLoaded(true);
                // Stamped on SUCCESS only. In `finally` a FAILED refresh counted as a refresh,
                // so the cooldown then suppressed the retry — a blip could leave the view stale
                // until the 300s backstop, which is exactly the window this stage widened.
                lastRefreshTimeRef.current = Date.now();
            } finally {
                refreshPromiseRef.current = null;
            }
        })();
        refreshPromiseRef.current = p;
        return p;
    }, [visitor, nearKnown, near, fitsMap, identity]);

    useEffect(() => {
        let interval: ReturnType<typeof setInterval> | null = null;

        const startPolling = () => {
            if (!interval) {
                refreshPosts().catch(() => {});
                interval = setInterval(() => {
                    refreshPosts().catch(() => {});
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
            return refreshPosts();
        });

        return () => {
            stopPolling();
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            unsubscribe();
        };
    }, [refreshPosts]);

    // A public offer or need the node pushed over the live feed lands on the map directly, with no fetch
    // (lib/live-posts). Removing something this map holds as an event, a poll or the viewer's own still rings
    // the doorbell, so it takes the refresh above. The ref is set in the commit, not in a later effect: a push
    // landing in between would be tested against the old list.
    const postsRef = useRef<MarketplacePost[]>(posts);
    useLayoutEffect(() => { postsRef.current = posts; }, [posts]);
    useEffect(() => {
        const offView = onLivePostChange(change => setPosts(prev => applyLivePostChange(prev, change, fitsMap)));
        const offTie = registerLivePostTie(heldPostTie(() => postsRef.current, identity?.publicKey));
        return () => { offView(); offTie(); };
    }, [identity?.publicKey, fitsMap]);

    // The zone of an in-person event's pin (DESIGN-event-times §2): looked up by the node when the pin lands or moves, unless
    // the host picked one. A stored zone is not replaced when the form opens on its own pin.
    useEffect(() => {
        if (!showNewPost || newPostType !== 'event' || eventOnline || eventZoneSource === 'picked') return;
        if (postLat == null || postLng == null) return;
        const key = `${postLat},${postLng}`;
        if (eventZonePinRef.current === key) return;
        eventZonePinRef.current = key;
        let live = true;
        getEventZone(postLat, postLng)
            .then(z => { if (live && z?.tz) { setEventZone(z); setEventZoneSource('pin'); } })
            .catch(() => { /* the node takes the pin's zone itself when none is sent */ });
        return () => { live = false; };
    }, [showNewPost, newPostType, eventOnline, eventZoneSource, postLat, postLng]);

    function chooseEventOnline(online: boolean) {
        if (online === eventOnline) return;
        setEventOnline(online);
        setValidationErrors(prev => { const n = new Set(prev); n.delete('location'); n.delete('event_link'); return n; });
        if (eventZoneSource === 'picked') return;
        if (online) {
            // Online: the host's own zone (§3), named by this device; when it cannot be, the line asks for one.
            const own = deviceZone();
            setEventZone(own);
            setEventZoneSource(own ? 'device' : null);
        } else {
            // Back at a place: the pin's zone again, looked up afresh.
            setEventZone(null);
            setEventZoneSource(null);
            eventZonePinRef.current = null;
        }
    }

    function openEventZonePicker() {
        setEventZonePicking(true);
        if (eventZoneList) return;
        getEventZones()
            .then(r => setEventZoneList(Array.isArray(r?.zones) ? r.zones : []))
            .catch(() => setEventZoneList([]));
    }

    function pickEventZone(tz: string) {
        const z = eventZoneList?.find(x => x.tz === tz);
        if (!z) return;
        setEventZone(z);
        setEventZoneSource('picked');
        setEventZonePicking(false);
    }

    /** What a press found wrong: marked, and the member taken to the first of it in the form. False when there is nothing. */
    function refused(errors: Set<string>, place?: string): boolean {
        setValidationErrors(errors);
        if (errors.size > 0) goToFirstError(place ? new Set([...errors, place]) : errors);
        return errors.size > 0;
    }

    /**
     * The page's own change of who the form is for, never the member's (THE AUDIENCE): what was written for a group, under any
     * kind, goes first. A host who can't host for the new audience is Me, as when the member changes it. Called before the
     * form's new words are put in.
     */
    function audienceBecomes(next: Audience) {
        const now = audienceNow.current;
        if (!sameAudience(now, next)) {
            photosTurn.current += 1; // a photo still being prepared was for the last audience
            if (now.scope === 'group') {
                blankListing();
                resetEventWords();
                resetPoll();
                takeKeptPinOff(); // where it is was the group's to know, as its words were
            }
        }
        audienceNow.current = next; // before the next draw, for a door that changes it twice
        setAudience(next);
        setEventHost(host => (hostFits(host, next) ? host : 'me'));
    }

    /** The member's own change of it, in the open form: the words stay. A host who can't host for the new audience is Me. */
    function chooseAudience(who: PostAudience) {
        const next: Audience = audienceHeld || audience.answered ? { ...who, answered: true } : who;
        audienceNow.current = next;
        setAudience(next);
        setEventHost(host => (hostFits(host, next) ? host : 'me'));
    }

    // The photo list put in whole (a form emptied or refilled), counted: a photo picked before it, still being prepared, was
    // for the form as it was.
    const photosTurn = useRef(0);
    function putPhotosIn(list: string[]) {
        photosTurn.current += 1;
        setNewPostPhotos(list);
    }
    /**
     * Photos picked now, once each is ready: in the form they were picked in, or nowhere. One put away and opened again takes
     * them only for the audience it had; the member's own change of the row in the open form keeps them, as it keeps the words.
     */
    function pickPhotos(files: File[]) {
        const before = newPostPhotos.length;
        const turn = photosTurn.current;
        const session = composerSession.current;
        const audienceThen = audienceNow.current;
        void pickedPostPhotos(files, 5 - before).then((picked) => {
            if (turn !== photosTurn.current) return;
            if (session !== composerSession.current && !sameAudience(audienceThen, audienceNow.current)) return;
            if (picked.photos.length > 0) setNewPostPhotos(prev => [...prev, ...picked.photos].slice(0, 5));
            // The photos this pick added open Adjust by themselves, one after another (Marty, 28 Nov 2026).
            newPostFocus.added(picked.photos);
            notePhotosLeftOut(picked.leftOut, Math.min(5, before + picked.photos.length));
        });
    }

    /** Whether the member has written anything in the form, under any kind: a group's audience stays with it. */
    const written = () => newPostPhotos.length > 0 || newPostTags.length + newPostFreeTags.length + eventTags.length + eventFreeTags.length > 0
        || [newPostTitle, newPostDescription, eventPlaceName, eventNote, eventJoinLink, ...pollOptions].some(w => w.trim());

    function resetPoll() {
        setPollOptions(['', '']); setPollDurationDays(POLL_DAYS_DEFAULT); setPollOpenVote(false); setPollOther(false);
    }

    // Create a new post from the map
    function resetEventForm() {
        resetEventWords();
        setPostApproximate(false);
    }

    /** The event form's own fields; its pin stays as it is. */
    function resetEventWords() {
        setEventStart('');
        setEventEnd('');
        setEventRepeat('never');
        setEventRepeatUntil('');
        setEventPlaceName('');
        setEventNote('');
        setEventHostLetsIn(null);
        setEventHost('me');
        setEventIsCopy(false);
        setEventEdit(null);
        setEventTags([]);
        setEventFreeTags([]);
        setEventOnline(false);
        setEventJoinLink('');
        setEventZone(null);
        setEventZoneSource(null);
        setEventZonePicking(false);
        eventZonePinRef.current = null;
    }

    /**
     * The zone the form's times go to the node in. An event from a node before clocks opens in this device's time with no
     * zone, and keeps sending instants until the host picks one; otherwise the form's zone, or none (the node takes the pin's).
     */
    function eventFormZone(): EventZone | null {
        if (eventEdit && !eventEdit.before.tz && eventZoneSource !== 'picked') return null;
        return eventZone;
    }

    /** The event form as it stands, in the shape the edit diff compares. */
    function currentEventForm(): EventEditForm {
        return {
            title: newPostTitle, description: newPostDescription, tags: eventTags, freeTags: eventFreeTags, start: eventStart, end: eventEnd,
            placeName: eventPlaceName, lat: eventOnline ? null : postLat, lng: eventOnline ? null : postLng, privateNote: eventNote,
            photos: newPostPhotos, online: eventOnline, link: eventJoinLink, tz: eventFormZone()?.tz ?? null,
            hostLetsIn: eventHostLetsIn, repeat: eventRepeat, repeatUntil: eventRepeatUntil,
        };
    }

    function closeEventForm() {
        draftTopicRef.current = null;
        setNewPostTitle('');
        setNewPostDescription('');
        putPhotosIn([]);
        resetEventForm();
        audienceBecomes(EVERYONE);
        setPostLat(null);
        setPostLng(null);
        setPinDropMode(false);
        if (pinDropMarkerRef.current) {
            pinDropMarkerRef.current.remove();
            pinDropMarkerRef.current = null;
        }
        setShowNewPost(false);
        setShowPricingGuide(false);
    }

    /**
     * Save an edit. Only the changed fields go to the node, so a title fix is silent and only a time or place
     * change marks the event UPDATED and tells everyone going (decision 29). A start that has not been touched
     * is not re-checked against the clock: an event already under way can still have its note fixed.
     */
    async function handleSaveEvent() {
        if (!eventEdit) return;
        const errors = new Set<string>();
        const zone = eventFormZone();
        const startMs = approxInstantMs(eventStart, zone);
        const endMs = approxInstantMs(eventEnd, zone);
        if (!newPostTitle.trim()) errors.add('title');
        if (!Number.isFinite(startMs) || (eventStart !== eventEdit.before.start && startMs <= Date.now())) errors.add('event_start');
        if (eventEnd && (!Number.isFinite(endMs) || !Number.isFinite(startMs) || endMs <= startMs)) errors.add('event_end');
        if (!eventOnline && (postLat == null || postLng == null)) errors.add('location');
        if (eventOnline && eventLinkProblem(eventJoinLink)) errors.add('event_link');
        if (eventPlaceName.trim().length > EVENT_PLACE_NAME_MAX) errors.add('event_place');
        if (eventNote.trim().length > EVENT_PRIVATE_NOTE_MAX) errors.add('event_note');
        if (eventRepeatProblem(eventStart, eventRepeat, eventRepeatUntil, eventEnd, { repeat: eventEdit.before.repeat ?? 'never', firstDate: eventEdit.before.start.slice(0, 10) })) errors.add('event_repeat');
        if (eventEdit.before.photos && eventEdit.before.photos.length > 0 && newPostPhotos.length === 0) errors.add('photos');
        if (refused(errors)) return;

        const id = eventEdit.id;
        const payload: Parameters<typeof updateMarketplacePost>[2] = eventEditPayload(eventEdit.before, currentEventForm());
        // Its photo's focus, when the host changed it (or the photos, which carry their focus with them on the node).
        const focusNow = newPostFocus.forPhotos(newPostPhotos);
        if (storedPhotoFocus(focusNow) !== eventFocusFrom.current) payload.photoFocus = focusNow;
        if (Object.keys(payload).length === 0) {
            closeEventForm();
            showSavedEvent(id);
            return;
        }
        setPosting(true);
        const session = composerSession.current;
        const left = () => session !== composerSession.current;
        try {
            // The signed caller's own key: the node checks it against the host set (author, keeper, convenor).
            const res = await updateMarketplacePost(id, identity?.publicKey || '', payload);
            refreshPosts();
            if (!left()) {
                tellAdjusted(res?.eventTimeAdjusted, res?.post);
                closeEventForm();
                showSavedEvent(id);
            }
        } catch (e: any) {
            // An edit's words are kept nowhere once its form is left, so it is said wherever the host is. No answer: the node may
            // have it, so neither "saved" nor "not saved".
            if (writeAnswerLost(e)) alert(t(LOST_ANSWER_WORDS.eventEdit));
            else if (left()) alert(failedAwayWords(e, t('The event could not be saved.')));
            else showPostError(e, t('The event could not be saved.'));
        }
        if (!left()) setPosting(false);
    }

    /**
     * A clock the node had to move or choose (a DST gap or overlap, #1937's eventTimeAdjusted), said once the event is
     * saved: "2:30 does not exist on 4 Oct in Sydney (clocks go forward). It was saved as 3:30." (§3, §7).
     */
    function tellAdjusted(adjusted: Parameters<typeof eventAdjustedWords>[0], post: MarketplacePost | undefined) {
        const tz = post?.eventTz || eventZone?.tz;
        if (!adjusted || !tz) return;
        const offset = eventZone?.tz === tz ? eventZone.offsetMinutes : offsetMinutesOf(post?.eventStartLocal, post?.eventStartAt);
        const words = eventAdjustedWords(adjusted, tz, offset);
        if (words.length > 0) alert(words.join('\n\n'));
    }

    async function handleCreateEvent() {
        const errors = new Set<string>();
        const zone = eventFormZone();
        const startMs = approxInstantMs(eventStart, zone);
        const endMs = approxInstantMs(eventEnd, zone);
        if (!newPostTitle.trim()) errors.add('title');
        if (!Number.isFinite(startMs) || startMs <= Date.now()) errors.add('event_start');
        if (eventEnd && (!Number.isFinite(endMs) || !Number.isFinite(startMs) || endMs <= startMs)) errors.add('event_end');
        if (!eventOnline && (postLat == null || postLng == null)) errors.add('location');
        if (eventOnline && eventLinkProblem(eventJoinLink)) errors.add('event_link');
        if (eventPlaceName.trim().length > EVENT_PLACE_NAME_MAX) errors.add('event_place');
        if (eventNote.trim().length > EVENT_PRIVATE_NOTE_MAX) errors.add('event_note');
        if (eventRepeatProblem(eventStart, eventRepeat, eventRepeatUntil, eventEnd)) errors.add('event_repeat');
        if (newPostPhotos.length < 1) errors.add('photos');
        if (refused(errors)) return;

        const hostEnterprise = hostNow.startsWith('ent:') ? hostNow.slice(4) : null;
        const send = sendForm();
        try {
            // The event as the node takes it, minus who is hosting — the two routes below differ only in
            // where the host goes.
            // An enterprise hosts for the whole community; the form does not let the pair be chosen, and
            // this is the second lock, so no stale state can post one the node would refuse (#1054).
            const sent = audienceSent(hostEnterprise ? EVERYONE : audience);
            // The typed clock and its zone, for the node to resolve (DESIGN-event-times §2): online has no pin and no
            // place name, and may carry a link; in person has its pin.
            const event = {
                title: newPostTitle.trim(),
                description: newPostDescription.trim(),
                ...(eventOnline ? { eventOnline: true } : { lat: postLat!, lng: postLng! }),
                photos: newPostPhotos,
                ...focusBody(),
                ...sent,
                ...eventClockBody(eventStart, eventEnd, eventOnline, zone),
                ...eventRepeatCreate(eventRepeat, eventStart, eventRepeatUntil),
                ...(!eventOnline && eventPlaceName.trim() ? { eventPlaceName: eventPlaceName.trim() } : {}),
                ...(eventOnline && eventJoinLink.trim() ? { eventLink: eventJoinLink.trim() } : {}),
                ...(eventNote.trim() ? { eventPrivateNote: eventNote.trim() } : {}),
                ...(eventTags.length > 0 ? { tags: eventTags } : {}),
                ...(eventFreeTags.length > 0 ? { freeTags: eventFreeTags } : {}),
                // Always the host's choice, never left to the node's default.
                eventHostLetsIn,
            };
            // Hosting AS an enterprise goes through the enterprise's own route, with the enterprise in the
            // PATH. Naming it in the body is refused by the node's spoof check before the route runs — every
            // body field ending in `publicKey` must be the signer — which is why "Post as → an enterprise"
            // used to fail with "Signature validation failed". Me and a group still post as the signer, so
            // they keep the marketplace route.
            const res = hostEnterprise
                ? await treasuryPostEvent(hostEnterprise, event as Parameters<typeof treasuryPostEvent>[1])
                : await createMarketplacePost({
                    type: 'event',
                    category: 'community',
                    price_c: 0,
                    priceType: 'fixed',
                    authorPublicKey: identity?.publicKey || '',
                    repeatable: false,
                    ...event,
                });
            if (alsoOnGlobal && sent.audienceScope === 'public' && res?.post && identity) void showEventOnGlobal(res.post, identity).catch(() => {});
            const left = send.left();
            send.landed();
            refreshPosts();
            if (left) return;
            setShowNewPost(false);
            setShowPricingGuide(false);
            tellAdjusted(res?.eventTimeAdjusted, res?.post);
            if (onNavigate) onNavigate('marketplace', res?.post?.id);
        } catch (e: any) {
            send.failed(e, t('Failed to create the event.'));
        } finally {
            send.over();
        }
    }

    async function handleCreatePost() {
        setPostRefusal(null);
        if (newPostType === 'event' && eventEdit) {
            await handleSaveEvent();
            return;
        }
        // THE AUDIENCE fails closed, whatever the kind: nothing goes until the member has picked who sees it.
        if (audienceHeld) { refused(new Set(['audience'])); return; }
        if (newPostType === 'event') {
            await handleCreateEvent();
            return;
        }
        if (newPostType === 'poll') {
            const errors = new Set<string>();
            if (!newPostTitle.trim()) errors.add('title');
            const cleanOptions = pollOptions.map(o => o.trim());
            if (cleanOptions.some(o => !o)) {
                errors.add('options_empty');
            }
            const validOptions = cleanOptions.filter(Boolean);
            const uniqueOptions = new Set(validOptions.map(o => o.toLowerCase()));
            if (uniqueOptions.size !== validOptions.length) {
                errors.add('options_duplicate');
            }
            if (validOptions.length < 2 || validOptions.length > 4) errors.add('options');
            // The option to mend, by its place: the first blank one, or the first that repeats one above it.
            const at = cleanOptions.findIndex((o, i) => !o || cleanOptions.slice(0, i).some(p => p.toLowerCase() === o.toLowerCase()));
            if (refused(errors, `option_${at}`)) return;

            const send = sendForm();
            try {
                await createMarketplacePost({
                    type: 'poll',
                    category: 'community',
                    title: newPostTitle.trim(),
                    description: newPostDescription.trim(),
                    price_c: 0,
                    priceType: 'fixed',
                    authorPublicKey: identity?.publicKey || '',
                    repeatable: false,
                    pollOptions: validOptions.map((text, idx) => ({ id: `opt_${idx + 1}`, text })),
                    durationDays: pollDays,
                    pollOpenVote,
                    ...(pollOther && nodeHasPollOther ? { pollOther: true } : {}),
                    ...audienceSent(audience),
                });
                const left = send.left();
                send.landed();
                refreshPosts();
                if (left) return;
                setShowNewPost(false);
                setShowPricingGuide(false);
                if (onNavigate) onNavigate('marketplace');
            } catch (e: any) {
                send.failed(e, t('Failed to create poll.'));
            } finally {
                send.over();
            }
            return;
        }

        // Validate all fields
        const errors = new Set<string>();
        if (!newPostTitle.trim()) errors.add('title');
        // The price in the language's decimal mark, to whole hundredths (core parseHundredths): fr "12,5" is 1,250; a third
        // decimal is refused rather than rounded.
        const priceRead = parseHundredths(newPostCredits);
        const priceValue = priceRead.ok ? priceRead.value : NaN;
        if (!priceMarked && (newPostCredits.trim() === '' || isNaN(priceValue) || priceValue < 0)) errors.add('credits');
        // A price for each one: how many, and the optional price for all of them, held to the node's own rules (core per-item-form).
        const item = eachChosen ? perItemCreateFields({ price: newPostCredits, count: newPostItemCount, lot: newPostItemLot }) : null;
        setItemRefusal(item && !item.ok ? { field: item.refusal.field, text: item.refusal.text } : null);
        if (item && !item.ok && item.refusal.field !== 'price') errors.add(item.refusal.field === 'lot' ? 'itemLot' : 'itemCount');
        if (!newPostDescription.trim()) errors.add('description');
        if (!newPostCategory) errors.add('category');
        if (postLat == null || postLng == null) errors.add('location');
        if (photoRequired && newPostPhotos.length < 1) errors.add('photos');
        if (refused(errors)) return;

        if (nodeRadius && postLat != null && postLng != null) {
            const dist = haversineDistance(postLat, postLng, nodeRadius.lat, nodeRadius.lng);
            if (dist > nodeRadius.radiusKm) {
                const proceed = window.confirm(t("This listing is {distance}km away, which is outside your community's {service}km service area. Are you sure you want to post it here?", { distance: Math.round(dist), service: nodeRadius.radiusKm }));
                if (!proceed) return;
            }
        }

        const send = sendForm();
        const { left } = send;
        let shopId: string | undefined = undefined;
        if (newPostType === 'offer' && composerInShop && audienceScope === 'public') {
            if (composerShop.kind === 'open') {
                shopId = composerShop.shopId;
            } else if (composerShop.kind === 'none') {
                try {
                    const opened = await changeMyShop({}, { timeoutMs: 5000 });
                    shopId = opened.shop.id;
                } catch (err: any) {
                    send.failed(err, t("Couldn't open your shop. Try again."));
                    send.over();
                    return;
                }
            }
        }
        let afterPost: (() => void) | null = null;
        const sentTopic = draftTopicRef.current;
        try {
            const made = await createMarketplacePost({
                type: newPostType,
                category: newPostCategory,
                title: newPostTitle.trim(),
                description: newPostDescription.trim(),
                price_c: priceMarked ? 0 : priceValue || 0,
                priceType: priceMarked ? 'fixed' : postUnit,
                ...(item && item.ok ? { unitsLeft: item.fields.unitsLeft, ...(item.fields.lot ? { lot: item.fields.lot } : {}) } : {}),
                authorPublicKey: identity?.publicKey || '',
                repeatable: newPostRepeatable && !eachChosen,
                cashAlsoNeeded: newPostCashAlsoNeeded,
                ...(shopId ? { shopId } : {}),
                reach: audienceScope === 'group' ? 'local' : newPostReach,
                ...(audienceScope !== 'group' && newPostReach === 'peers' ? { reachPeers: newPostReachPeers } : {}),
                ...(postLat != null && postLng != null ? { lat: postLat, lng: postLng } : {}),
                photos: newPostPhotos,
                ...focusBody(),
                ...audienceSent(audience),
                ...(newPostTags.length > 0 ? { tags: newPostTags } : {}),
                ...(newPostFreeTags.length > 0 ? { freeTags: newPostFreeTags } : {}),
            });
            if (alsoOnGlobal && audienceScope === 'public' && made?.post && identity) void showEventOnGlobal(made.post, identity, takesQuestions).catch(() => {});
            // Made from a forum topic (Make this a Need): linked there, and the member is back on the topic, its chip showing.
            // The topic as the send began: a form closed since has let it go.
            const fromTopic = sentTopic;
            if (left()) send.landed();
            else draftTopicRef.current = null;
            if (fromTopic && made?.post?.id) {
                // Said aloud, not in the composer's refusal row: the composer closes below, and that row closes with it.
                const linked = await linkForumThing(fromTopic, 'listing', made.post.id).then(() => true, () => { alert(t('Your Need is posted, but it couldn’t be linked to the topic.')); return false; });
                if (linked) afterPost = () => onNavigate?.('forum-topic', fromTopic);
            }
            // §5: a send that answers after the member left the form asks, opens and loses nothing. The post that went up is let
            // go of wherever it is still held, and is never offered back (lib/composer-sends.ts).
            const gone = left();
            send.landed();
            refreshPosts();
            if (gone) return;
            const aside = needAsideRef.current;
            needAsideRef.current = null;
            const needBack = aside?.offering && newPostType === 'offer' ? aside.need : null;
            setShowPricingGuide(false);
            if (needBack) {
                // An Offer posted from the Need door's ideas (§2.7): back to the Need as it was typed, the composer still open.
                // The thank-you names the Offer just made: "See my Offer" opens it, and the Need, kept as it is put back here
                // (lib/composer-draft.ts), is in the composer again with "Unfinished post" when the member comes back to post it.
                putNeedBack(needBack);
                giftThanksFor(made);
            } else {
                setShowNewPost(false);
                if (afterPost) afterPost();
                else if (onNavigate) onNavigate('marketplace', 'deals_active');
                // The Post that opened credit someone gave them: the thank-you, over Your deals (§2.8). Words only, no payout.
                giftThanksFor(made);
            }
        } catch (e: any) {
            // No rollback, as on the phone: closing "the shop" here could delete one the member opened elsewhere meanwhile.
            send.failed(e, t('Failed to create post. Are you offline?'));
        } finally {
            send.over();
        }
    }

    /** The Need as it stands in the composer (the Need door, §2.7): what was typed, its photos with their focus, its pin. */
    function needNow(): NeedAside {
        return {
            title: newPostTitle, description: newPostDescription, category: newPostCategory, tags: newPostTags, freeTags: newPostFreeTags,
            credits: newPostCredits, priceType: newPostPriceType, repeatable: newPostRepeatable, cashAlsoNeeded: newPostCashAlsoNeeded,
            reach: newPostReach, reachPeers: newPostReachPeers, photos: newPostPhotos, focus: newPostFocus.forPhotos(newPostPhotos),
            audience, topic: draftTopicRef.current,
            lat: postLat, lng: postLng, approximate: postApproximate, exact: exactPinRef.current,
        };
    }

    /** The fields a blank Offer starts with, over a Need set aside: the pin stays, it is the member's place. */
    function blankOverNeed() {
        blankListing();
        audienceBecomes(EVERYONE);
    }

    /** An Offer's or a Need's fields, and the title, words and photos every kind has. */
    function blankListing() {
        setNewPostTitle(''); setNewPostDescription(''); setNewPostCategory(''); setNewPostTags([]); setNewPostFreeTags([]);
        setNewPostCredits(''); setNewPostPriceType('fixed'); setNewPostItemCount(''); setNewPostItemLot(''); setItemRefusal(null);
        setNewPostRepeatable(false); setNewPostCashAlsoNeeded(false); setNewPostReach('local'); setNewPostReachPeers([]);
        putPhotosIn([]); notePhotosLeftOut(0, 0); resetNewPostFocus([]);
        setValidationErrors(new Set());
        // What was open over a field goes with what it was for, or it is still up over the next post.
        categorySheet.hide(); setShowPricingGuide(false);
    }

    /** The Need set aside, back in the composer as it was typed, once the Offer written in its place has posted. */
    function putNeedBack(n: NeedAside) {
        audienceBecomes(n.audience);
        setNewPostType('need'); setKindPicked(true);
        setNewPostTitle(n.title); setNewPostDescription(n.description); setNewPostCategory(n.category); setNewPostTags(n.tags);
        setNewPostFreeTags(n.freeTags); setNewPostCredits(n.credits); setNewPostPriceType(n.priceType); setNewPostRepeatable(n.repeatable);
        setNewPostCashAlsoNeeded(n.cashAlsoNeeded); setNewPostReach(n.reach); setNewPostReachPeers(n.reachPeers);
        putPhotosIn(n.photos); notePhotosLeftOut(0, 0); resetNewPostFocus(n.photos, n.focus); setNewPostPhotoHint(null);
        draftTopicRef.current = n.topic;
        setPostLat(n.lat); setPostLng(n.lng); setPostApproximate(n.approximate); setPinSource(null);
        exactPinRef.current = n.exact;
        if (n.lat != null && n.lng != null) placePreviewPin(n.lat, n.lng);
        setValidationErrors(new Set());
    }

    // Use current GPS location for the post
    function useMyLocation() {
        if (!mapRef.current) return;
        const turn = ++pinTurn.current;
        locateOnce(
            mapRef.current,
            false,
            (latlng) => {
                if (turn === pinTurn.current) placeFreshPin(Math.round(latlng.lat * 10000) / 10000, Math.round(latlng.lng * 10000) / 10000, 'mine');
            },
            () => {
                if (turn === pinTurn.current) openPinStep();
            }
        );
    }

    /** The one way into the pin step, whichever door: Drop a pin, or My location failing. The pin there now is what Cancel puts back. */
    function openPinStep() {
        pinTurn.current += 1;
        pinBeforeRef.current = postLat != null && postLng != null ? { lat: postLat, lng: postLng, approximate: postApproximate, exact: exactPinRef.current, source: pinSource } : null;
        setPinDropMode(true);
        setPostLat(null);
        setPostLng(null);
        setPostApproximate(false);
        exactPinRef.current = null;
        if (pinDropMarkerRef.current) {
            pinDropMarkerRef.current.remove();
            pinDropMarkerRef.current = null;
        }
    }

    /** The pin step's Cancel: the pin as it was when the step opened, or none. */
    function cancelPinStep() {
        const before = pinBeforeRef.current;
        setPinDropMode(false);
        setPostLat(before?.lat ?? null);
        setPostLng(before?.lng ?? null);
        setPostApproximate(before?.approximate ?? false);
        setPinSource(before?.source ?? null);
        exactPinRef.current = before?.exact ?? null;
        if (before) placePreviewPin(before.lat, before.lng);
        else if (pinDropMarkerRef.current) {
            pinDropMarkerRef.current.remove();
            pinDropMarkerRef.current = null;
        }
    }

    /**
     * A new pin from a tap, the member's location or an address. Where anyone can join in a minute (`openMembership`, the
     * global node) it starts Approximate, rounded to about 100 m, and the member can still choose the exact spot
     * (DESIGN-global-member-privacy-fable.md, director amendment 1 item 3); elsewhere it is the spot, as always.
     */
    function placeFreshPin(lat: number, lng: number, source: PinSource) {
        pinTurn.current += 1;
        setPinSource(source);
        exactPinRef.current = { lat, lng };
        const at = openMembershipRef.current ? approximateLocation(lat, lng) : { lat, lng };
        setPostLat(at.lat);
        setPostLng(at.lng);
        setPostApproximate(openMembershipRef.current);
        placePreviewPin(at.lat, at.lng);
    }

    /** Back to the spot the pin was placed at, after Approximate (placeFreshPin, approximatePin). */
    function chooseExactSpot() {
        const exact = exactPinRef.current;
        if (!exact) return;
        setPostLat(exact.lat);
        setPostLng(exact.lng);
        setPostApproximate(false);
        placePreviewPin(exact.lat, exact.lng);
    }

    // One tap rounds the pin to roughly 100 m before it is sent, as for enterprise pins (§2.3).
    function approximatePin() {
        if (postLat == null || postLng == null) return;
        if (!postApproximate) exactPinRef.current = { lat: postLat, lng: postLng };
        const approx = approximateLocation(postLat, postLng);
        setPostLat(approx.lat);
        setPostLng(approx.lng);
        setPostApproximate(true);
        placePreviewPin(approx.lat, approx.lng);
    }

    // An address picked from the event form's search places the pin as a tap would (same rounding, Approximate
    // off until tapped again) and names the place if the member hasn't yet.
    function pickAddress(result: AddressResult) {
        const lat = Math.round(result.lat * 10000) / 10000;
        const lng = Math.round(result.lng * 10000) / 10000;
        placeFreshPin(lat, lng, null);
        setPinDropMode(false);
        setValidationErrors(prev => { const n = new Set(prev); n.delete('location'); if (result.shortName) n.delete('event_place'); return n; });
        setEventPlaceName(prev => prev.trim() ? prev : result.shortName.slice(0, EVENT_PLACE_NAME_MAX));
        const map = mapRef.current;
        if (map) {
            centredRef.current = true;
            map.setView([lat, lng], Math.max(map.getZoom?.() ?? DEFAULT_ZOOM, 16), { animate: false });
        }
    }

    // Place a preview pin on the map
    function placePreviewPin(lat: number, lng: number) {
        if (!mapRef.current) return;
        if (pinDropMarkerRef.current) {
            pinDropMarkerRef.current.setLatLng([lat, lng]);
        } else {
            const icon = L.divIcon({
                className: 'custom-preview-pin',
                html: `
                <div style="position: relative; width: 36px; height: 46px; display: flex; flex-direction: column; align-items: center; opacity: 0.8;">
                    <div style="
                        width: 36px; height: 36px; border-radius: 50%;
                        background: #fff; border: 2.5px dashed #d97757;
                        box-shadow: 0 4px 8px rgba(0,0,0,0.15);
                        z-index: 2; box-sizing: border-box;
                    "></div>
                    <div style="
                        width: 0; height: 0;
                        border-left: 6px solid transparent;
                        border-right: 6px solid transparent;
                        border-top: 10px solid #d97757;
                        margin-top: -2px; z-index: 1;
                    "></div>
                </div>`,
                iconSize: [36, 46],
                iconAnchor: [18, 46],
            });
            pinDropMarkerRef.current = L.marker([lat, lng], { icon }).addTo(mapRef.current);
        }
    }

    // Listen for map clicks in pin-drop mode
    useEffect(() => {
        if (!mapRef.current) return;
        const map = mapRef.current;
        function onMapClick(e: L.LeafletMouseEvent) {
            if (!pinDropMode) return;
            placeFreshPin(Math.round(e.latlng.lat * 10000) / 10000, Math.round(e.latlng.lng * 10000) / 10000, 'pin');
        }
        map.on('click', onMapClick);
        return () => { map.off('click', onMapClick); };
    }, [pinDropMode]);

    // Events pin under All and Events only; under Events the date chips narrow them (@beanpool/core map-type-filter.ts).
    const visibleEventPins = useMemo(() => filterEventPins(
        posts.filter(post => !(post as any)._remoteNode && !blockedSet.has(post.authorPublicKey) && !inactiveEnterpriseKeys.has(post.authorPublicKey)),
        { type: mapType, category: mapCategory, eventWindow },
        (post, window) => eventInWindow(post, window),
    ),
    [posts, mapType, mapCategory, eventWindow, blockedSet, inactiveEnterpriseKeys]);

    /**
     * A tap on a date chip brings that chip's events into view BELOW the chip row, so a member who asks for
     * events always sees one (events round 2, B2). The top padding is measured from the chips themselves,
     * which sit lower on a phone (under the header) and grow with large text.
     */
    function fitEventPins(window: EventWindow) {
        const map = mapRef.current;
        if (!map) return;
        const points = posts
            .filter(post => post.type === 'event' && post.lat != null && post.lng != null && eventInWindow(post, window)
                && !(post as any)._remoteNode && !blockedSet.has(post.authorPublicKey) && !inactiveEnterpriseKeys.has(post.authorPublicKey))
            .map(post => [post.lat!, post.lng!] as [number, number]);
        if (points.length === 0) return;
        const container = map.getContainer().getBoundingClientRect();
        const chips = filterBarRef.current?.getBoundingClientRect();
        // The pin is drawn 48px tall above its point, so clear the chips by that much and a margin.
        const top = Math.max(110, (chips ? chips.bottom - container.top : 120) + 48 + 16);
        map.fitBounds(points, { paddingTopLeft: [40, top], paddingBottomRight: [40, 140], maxZoom: FIT_MAX_ZOOM });
    }

    // Render marketplace post pins on the map
    useEffect(() => {
        if (!markersRef.current || !mapRef.current) return;
        markersRef.current.clearLayers();
        // What each marker is, for a bubble's list.
        const pinKeys = new Map<L.Layer, string>();
        const pinRows = new Map<string, StackPin>();
        const addPin = (marker: L.Layer, pin: Omit<StackPin, 'open'>, open: () => void) => {
            pinKeys.set(marker, pin.key);
            pinRows.set(pin.key, { ...pin, open });
        };
        const postRow = (post: MarketplacePost) => stackPinFromPost(post, openPost(post));
        // A row keeps its list for the way back, as the phone does; the map keeps its view by itself.
        const openPost = (post: MarketplacePost) => () => {
            savedStackList = stackListRef.current;
            openItem(post.id);
        };

        posts
            // Offers and Needs under the type filter and its category (@beanpool/core map-type-filter.ts). A listing with no
            // coordinates still pins near the community's centre below, so the place is not asked here.
            .filter(post => post.type !== 'poll' && marketPinMatchesFilter(post, mapFilterState) && !blockedSet.has(post.authorPublicKey) && !inactiveEnterpriseKeys.has(post.authorPublicKey))
            .forEach((post) => {
            const cat = MARKETPLACE_CATEGORIES_BY_ID.get(post.category);
            const emoji = cat?.emoji || '📌';
            const typeColor = own(POST_TYPE_COLORS, post.type) || '#888';
            const isRemote = !!(post as any)._remoteNode;
            const remoteCallsign = (post as any)._remoteCallsign || '';
            // Remote pins get indigo border; local pins get type color
            const borderColor = isRemote ? '#6366f1' : typeColor;

            // Use real coordinates if available, otherwise a deterministic spot near the community's centre. With
            // no coordinates and no community location there is nowhere true to put it, so it gets no pin.
            let lat: number, lng: number;
            if (post.lat != null && post.lng != null) {
                lat = post.lat;
                lng = post.lng;
            } else if (nodeRadius) {
                const hash = simpleHash(post.id || post.title);
                lat = nodeRadius.lat + ((hash % 1000) - 500) * 0.00004;
                lng = nodeRadius.lng + ((Math.floor(hash / 1000) % 1000) - 500) * 0.00004;
            } else {
                return;
            }

            const typeLabel = post.type === 'offer' ? 'Offer' : 'Need';
            // Elder Glow: highlight established community members. Never for a visitor, who is shown no badges.
            const hasElderGlow = !visitor && tierForCredit(post.authorEnergyCycled ?? 0).name === 'Elder';
            
            let html: string;
            if (useModernMarkers) {
                html = `
                <div style="position: relative; width: 40px; height: 48px; display: flex; flex-direction: column; align-items: center; filter: drop-shadow(0 3px 4px rgba(0, 0, 0, 0.15));">
                    ${elderHaloHtml(hasElderGlow, 40)}
                    <div style="
                        width: 40px; height: 40px; border-radius: 50%;
                        background: rgba(255,255,255,0.95); border: 2.5px solid ${borderColor};
                        display: flex; align-items: center; justify-content: center;
                        box-sizing: border-box; z-index: 2; position: relative;
                    ">
                        <span style="font-size: 22px; line-height: 1; padding-bottom: 2px;">${emoji}</span>
                    </div>
                    <div style="
                        position: absolute; bottom: 0; width: 0; height: 0;
                        border-left: 6px solid transparent;
                        border-right: 6px solid transparent;
                        border-top: 10px solid ${borderColor};
                        z-index: 1;
                    "></div>
                </div>`;
            } else {
                html = `
                <div style="position: relative; width: 44px; height: 56px; display: flex; flex-direction: column; align-items: center; filter: drop-shadow(0 4px 6px rgba(0, 0, 0, 0.15));">
                    ${elderHaloHtml(hasElderGlow, 44)}
                    <div style="
                        width: 44px; height: 44px; border-radius: 50%;
                        background: rgba(255,255,255,0.95); border: 2.5px solid ${borderColor};
                        display: flex; flex-direction: column; align-items: center; justify-content: center;
                        box-sizing: border-box; z-index: 2; position: relative;
                    ">
                        <span style="font-size: 18px; line-height: 1.1;">${emoji}</span>
                        <span style="font-size: 8px; font-weight: 800; color: ${borderColor}; text-transform: uppercase; letter-spacing: -0.5px; opacity: 0.9; margin-top: -2px;">${typeLabel}</span>
                    </div>
                    <div style="
                        width: 0; height: 0;
                        border-left: 8px solid transparent;
                        border-right: 8px solid transparent;
                        border-top: 12px solid ${borderColor};
                        margin-top: -3px; z-index: 1; position: relative;
                    "></div>
                </div>`;
            }
            
            const iconSize = useModernMarkers ? [40, 48] as [number, number] : [44, 56] as [number, number];
            const iconAnchor = useModernMarkers ? [20, 48] as [number, number] : [22, 56] as [number, number];
            
            const icon = L.divIcon({
                className: 'custom-map-pin hover:scale-110 transition-transform origin-bottom',
                html,
                iconSize,
                iconAnchor
            });

            const marker = L.marker([lat, lng], { icon });
            marker.on('click', () => {
                setPreviewPost(post);
                if (mapRef.current) {
                    mapRef.current.setView([lat, lng], mapRef.current.getZoom(), { animate: true });
                }
            });
            marker.addTo(markersRef.current!);
            addPin(marker, postRow(post), openPost(post));
        });

        // Event pins (docs/events-on-the-map.md §3): violet with a drawn calendar, filtered by the chips, in the same
        // cluster group as the listings and counted in its bubbles (Marty, 31 Oct). Cancelled and ended events never pin.
        visibleEventPins
            .forEach(post => {
                const html = `
                <div style="position: relative; width: 40px; height: 48px; display: flex; flex-direction: column; align-items: center; filter: drop-shadow(0 3px 4px rgba(0, 0, 0, 0.2));">
                    <div style="
                        width: 40px; height: 40px; border-radius: 50%;
                        background: ${POST_TYPE_COLORS.event}; border: 2.5px solid #ffffff;
                        display: flex; align-items: center; justify-content: center;
                        box-sizing: border-box; z-index: 2; position: relative;
                    ">
                        ${EVENT_PIN_ICON_SVG}
                    </div>
                    <div style="
                        position: absolute; bottom: 0; width: 0; height: 0;
                        border-left: 6px solid transparent;
                        border-right: 6px solid transparent;
                        border-top: 10px solid ${POST_TYPE_COLORS.event};
                        z-index: 1;
                    "></div>
                </div>`;
                const icon = L.divIcon({
                    className: 'custom-event-pin hover:scale-110 transition-transform origin-bottom',
                    html,
                    iconSize: [40, 48],
                    iconAnchor: [20, 48],
                });
                const label = t('Event: {title}', { title: post.title });
                const marker = L.marker([post.lat!, post.lng!], { icon, title: label, alt: label, zIndexOffset: 1000 });
                marker.on('click', () => {
                    setPreviewPost(post);
                    if (mapRef.current) {
                        mapRef.current.setView([post.lat!, post.lng!], mapRef.current.getZoom(), { animate: true });
                    }
                });
                marker.addTo(markersRef.current!);
                addPin(marker, postRow(post), openPost(post));
            });

        // Render enterprise pins (docs/the-commons.md §2.2, Slice 6)
        const escapeHtml = (str: string) =>
            str.replace(/[&<>"']/g, (m) => ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;',
            }[m] || m));

        // The phone's map has no enterprise pins, so the filter has no rule for them: a business is neither an Offer, a Need
        // nor an Event and has no category, so they show only while nothing is filtered ("Offers shows offers only").
        enterprises
            .filter(ent => !mapFiltersActive(mapFilterState) && ent.lat != null && ent.lng != null && ent.status !== 'completed')
            .forEach(ent => {
                const isPaused = ent.paused || ent.status === 'paused';
                const borderColor = isPaused ? '#f59e0b' : '#e06d53';
                const bgColor = isPaused ? '#451a03' : '#7c2d12';
                const shadowColor = isPaused ? 'rgba(245,158,11,0.5)' : 'rgba(224,109,83,0.5)';

                // Sanitize name and avatar for Leaflet HTML
                const safeName = escapeHtml(ent.name || '');

                // Avatar or fallback icon
                let avatarContent = `<span style="font-size: 20px; line-height: 1;">🌾</span>`;
                if (ent.avatar) {
                    if (ent.avatar.startsWith('bundled://') || (ent.avatar.startsWith('data:image/') && !ent.avatar.includes('"')) || ent.avatar.startsWith('/')) {
                        avatarContent = `<img src="${escapeHtml(ent.avatar)}" alt="${safeName}" style="width: 28px; height: 28px; border-radius: 8px; object-fit: cover;" />`;
                    } else if (ent.avatar.length <= 4) {
                        avatarContent = `<span style="font-size: 20px; line-height: 1;">${escapeHtml(ent.avatar)}</span>`;
                    }
                }

                const pausedBadge = isPaused
                    ? `<span style="
                        position: absolute; top: -8px; left: 50%; transform: translateX(-50%);
                        background: #b45309; color: #fef3c7; font-size: 8px; font-weight: 900;
                        padding: 1px 5px; border-radius: 4px; text-transform: uppercase;
                        letter-spacing: 0.5px; border: 1px solid #f59e0b; white-space: nowrap;
                        box-shadow: 0 1px 3px rgba(0,0,0,0.4); z-index: 3;
                    ">PAUSED</span>`
                    : '';

                const html = `
                <div style="position: relative; width: 44px; height: 54px; display: flex; flex-direction: column; align-items: center; filter: drop-shadow(0 4px 6px rgba(0, 0, 0, 0.25)); cursor: pointer;" title="${safeName}${isPaused ? ' (Paused)' : ''}">
                    ${pausedBadge}
                    <div style="
                        width: 42px; height: 42px; border-radius: 12px;
                        background: ${bgColor}; border: 2.5px solid ${borderColor};
                        display: flex; flex-direction: column; align-items: center; justify-content: center;
                        box-sizing: border-box; z-index: 2; position: relative;
                        box-shadow: 0 0 8px ${shadowColor};
                    ">
                        ${avatarContent}
                    </div>
                    <div style="
                        width: 0; height: 0;
                        border-left: 7px solid transparent;
                        border-right: 7px solid transparent;
                        border-top: 10px solid ${borderColor};
                        margin-top: -2px; z-index: 1; position: relative;
                    "></div>
                </div>`;

                const icon = L.divIcon({
                    className: 'custom-enterprise-pin hover:scale-110 transition-transform origin-bottom',
                    html,
                    iconSize: [44, 54],
                    iconAnchor: [22, 54],
                });

                const markerLabel = `${ent.name}${isPaused ? ' (Paused Enterprise)' : ' (Enterprise)'}`;
                const marker = L.marker([ent.lat, ent.lng], {
                    icon,
                    title: markerLabel,
                    alt: markerLabel,
                });
                const openEnterprise = () => {
                    if (onOpenTreasury) {
                        onOpenTreasury(ent.publicKey);
                    } else if (onNavigate) {
                        onNavigate('enterprise', ent.publicKey);
                    }
                };
                marker.on('click', openEnterprise);
                marker.addTo(markersRef.current!);
                const picture = ent.avatar && (ent.avatar.startsWith('/') || ent.avatar.startsWith('data:image/')) ? ent.avatar : null;
                addPin(marker, {
                    key: `enterprise:${ent.publicKey}`, title: ent.name || '', type: t('Enterprise'), when: null, photo: picture,
                    emoji: ent.avatar && ent.avatar.length <= 4 ? ent.avatar : '🌾', eventStartMs: null, createdMs: 0,
                }, openEnterprise);
            });
        pinKeysRef.current = pinKeys;
        setPinsOnMap(pinRows);
        setPinsFromPosts(pinsLoaded);
    }, [posts, enterprises, useModernMarkers, blockedSet, inactiveEnterpriseKeys, onOpenTreasury, onNavigate, visibleEventPins, mapType, mapCategory, nodeRadius, visitor, pinsLoaded]);

    // No location from the node: centre once on this community's own pins, which are its real centre. Posts from
    // partner communities are left out — they are somewhere else. Nothing to centre on leaves the neutral view and
    // a one-line hint.
    const ownPinPoints = useMemo<[number, number][]>(() => [
        ...posts
            .filter(p => p.lat != null && p.lng != null && !(p as any)._remoteNode
                && (!p.status || p.status === 'active') && !blockedSet.has(p.authorPublicKey))
            .map(p => [p.lat!, p.lng!] as [number, number]),
        ...enterprises
            .filter(e => e.lat != null && e.lng != null && e.status !== 'completed')
            .map(e => [e.lat!, e.lng!] as [number, number]),
    ], [posts, enterprises, blockedSet]);
    // Read by area and nothing near (lib/listings-near): its own line, never a dead end (DESIGN-global-sync-by-area §5).
    // Online events never pin (they have no place), so a map holding only those still has nothing near to show.
    const nearEmpty = !!near && pinsLoaded && posts.every(p => p.eventOnline === true);
    const showLocationHint = nodeLocation === 'unset' && pinsLoaded && ownPinPoints.length === 0 && !nearEmpty;
    useEffect(() => {
        if (centredRef.current || !mapRef.current) return;
        if (nodeLocation !== 'unset' && nodeLocation !== 'unknown') return;
        if (!pinsLoaded) return;
        centredRef.current = true;
        if (ownPinPoints.length > 0) {
            // Extra room at the top: on a phone the header sits over the map.
            mapRef.current.fitBounds(ownPinPoints, { paddingTopLeft: [40, 110], paddingBottomRight: [40, 60], maxZoom: FIT_MAX_ZOOM });
        }
    }, [nodeLocation, pinsLoaded, ownPinPoints]);

    // "Copy to a new date": fetch the event signed and fill the form from it. Fetched rather than taken from
    // `posts`, because the copy is most useful once the event has already run — and an event that has ended is
    // out of the feed list, readable only by id, and only to its host and the people who were going (§2.2).
    // Everything carries over except the two dates and the photo (see buildEventCopy).
    // Each id is handled once, by a ref rather than by clearing the prop first: clearing it up front would
    // change this effect's deps and cancel the fetch it had only just started. The parent is told when the
    // form is filled, not when the tap arrived.
    const handledCopyId = useRef<string | null>(null);
    useEffect(() => {
        if (!copyEventPostId || handledCopyId.current === copyEventPostId) return;
        handledCopyId.current = copyEventPostId;
        composerFromDoor();
        // "Change this date only" asks for the copy with the moved-from line on top (DESIGN-event-times §8).
        const { id, moved } = parseCopyEventContext(copyEventPostId);
        (async () => {
            let source: MarketplacePost | undefined;
            try {
                source = (await getMarketplacePosts({ id, types: CLIENT_POST_TYPES }))[0];
            } catch {
                source = posts.find(p => p.id === id);
            }
            onCopyEventHandled?.();
            if (!source || source.type !== 'event') {
                alert(t('That event could not be loaded, so there is nothing to copy.'));
                return;
            }
            const copy = buildEventCopy(source, identity?.publicKey);
            doorMeetsKeptPost('event', undefined, true); // a Copy brings its event's own place, or none
            audienceBecomes(copy.groupId ? audienceOfGroup(copy.groupId) : EVERYONE);
            setNewPostType('event');
            setNewPostTitle(copy.title);
            setNewPostDescription(moved ? withMovedFromLine(seriesMovedFromLine(source.eventRepeat), copy.description) : copy.description);
            putPhotosIn([]);
            setEventTags([]);
            setEventFreeTags([]);
            setEventStart('');
            setEventEnd('');
            // A copy is a one-off until its host says otherwise.
            setEventRepeat('never');
            setEventRepeatUntil('');
            setEventPlaceName(copy.placeName);
            setEventNote(copy.privateNote);
            setEventHost(copy.enterprisePubkey ? `ent:${copy.enterprisePubkey}` : copy.groupId ? `group:${copy.groupId}` : 'me');
            setPostLat(copy.lat);
            setPostLng(copy.lng);
            setPinSource(null);
            setPostApproximate(false);
            setPinDropMode(false);
            setValidationErrors(new Set());
            setEventEdit(null);
            setEventIsCopy(true);
            setKindPicked(true);
            setEventOnline(copy.online);
            setEventJoinLink(copy.link);
            // The copy keeps the zone its host's times were in; a moved pin looks it up again.
            setEventZone(copy.tz ? { tz: copy.tz, label: zoneLabelFor(copy.tz, offsetMinutesOf(source.eventStartLocal, source.eventStartAt)), offsetMinutes: offsetMinutesOf(source.eventStartLocal, source.eventStartAt) } : null);
            setEventZoneSource(copy.tz ? (copy.online && copy.tz === deviceZoneId() ? 'device' : null) : null);
            eventZonePinRef.current = copy.tz && copy.lat != null && copy.lng != null ? `${copy.lat},${copy.lng}` : null;
            if (copy.lat != null && copy.lng != null) {
                placePreviewPin(copy.lat, copy.lng);
                centredRef.current = true;
                mapRef.current?.setView([copy.lat, copy.lng], Math.max(mapRef.current.getZoom?.() ?? DEFAULT_ZOOM, 15));
            }
            draftTopicRef.current = null;
            setShowNewPost(true);
        })();
        // `posts` is only a fallback for an offline fetch; it is deliberately not a dependency here, because
        // re-running on every poll would reopen the form.
    }, [copyEventPostId, identity?.publicKey, onCopyEventHandled]);

    // "Edit event": fetch the event signed (the host's view carries the note and the RSVP list, which is how
    // the node says this viewer is a host) and fill every field of the form from it. Handled once per id, for
    // the reason the copy effect above gives.
    const handledEditId = useRef<string | null>(null);
    useEffect(() => {
        if (!editEventPostId || handledEditId.current === editEventPostId) return;
        const id = editEventPostId;
        handledEditId.current = id;
        composerFromDoor();
        (async () => {
            let source: MarketplacePost | undefined;
            try {
                source = (await getMarketplacePosts({ id, types: CLIENT_POST_TYPES }))[0];
            } catch {
                source = undefined;
            }
            onEditEventHandled?.();
            if (!source || source.type !== 'event') {
                alert(t('That event could not be loaded, so it cannot be edited right now.'));
                return;
            }
            if (!isEventHostView(source)) {
                alert(t('Only the host can edit this event.'));
                return;
            }
            const blocked = eventEditBlockedReason(source);
            if (blocked) {
                alert(blocked);
                return;
            }
            const form = eventEditForm(source);
            doorMeetsKeptPost('event', undefined, true); // an Edit brings its event's own place, or none
            audienceBecomes(source.audienceScope === 'group' ? audienceOfGroup(source.targetGroupId ?? '') : EVERYONE);
            setNewPostType('event'); setKindPicked(true);
            setEventIsCopy(false);
            setNewPostTitle(form.title);
            setNewPostDescription(form.description);
            putPhotosIn(form.photos);
            notePhotosLeftOut(0, 0);
            // The list put in whole: each photo's focus as the event holds it, held by photo, and that list read the same way,
            // so an edit that changes nothing sends nothing.
            const eventFocus = (source as { photoFocus?: unknown }).photoFocus;
            resetNewPostFocus(form.photos, eventFocus);
            eventFocusFrom.current = storedPhotoFocus(photoFocusForPhotos(form.photos, photoFocusByPhoto(form.photos, eventFocus)));
            setEventStart(form.start);
            setEventEnd(form.end);
            setEventRepeat(form.repeat ?? 'never');
            setEventRepeatUntil(form.repeatUntil ?? '');
            setEventPlaceName(form.placeName);
            setEventNote(form.privateNote);
            setEventHostLetsIn(form.hostLetsIn);
            setPostLat(form.lat);
            setPostLng(form.lng);
            setPinSource(null);
            setPostApproximate(false);
            setPinDropMode(false);
            setValidationErrors(new Set());
            setEventTags(form.tags || []);
            setEventFreeTags(form.freeTags || []);
            setEventEdit({ id, before: form });
            setEventOnline(form.online === true);
            setEventJoinLink(form.link ?? '');
            // The zone the stored clock is in. An event from before clocks has none, and shows in this device's time.
            const offset = offsetMinutesOf(source.eventStartLocal, source.eventStartAt);
            setEventZone(form.tz ? { tz: form.tz, label: zoneLabelFor(form.tz, offset), offsetMinutes: offset } : null);
            setEventZoneSource(form.tz && form.online && form.tz === deviceZoneId() ? 'device' : null);
            eventZonePinRef.current = form.lat != null && form.lng != null ? `${form.lat},${form.lng}` : null;
            if (form.lat != null && form.lng != null) {
                placePreviewPin(form.lat, form.lng);
                centredRef.current = true;
                mapRef.current?.setView([form.lat, form.lng], Math.max(mapRef.current.getZoom?.() ?? DEFAULT_ZOOM, 15));
            }
            draftTopicRef.current = null;
            setShowNewPost(true);
        })();
    }, [editEventPostId, onEditEventHandled]);

    // "Show on map" from an event's detail: centre on it and open its card once it has loaded.
    useEffect(() => {
        if (!focusPostId) return;
        const target = posts.find(p => p.id === focusPostId);
        if (!target) return;
        if (target.lat != null && target.lng != null && mapRef.current) {
            centredRef.current = true;
            mapRef.current.setView([target.lat, target.lng], Math.max(mapRef.current.getZoom?.() ?? DEFAULT_ZOOM, 16));
        }
        // Every filter off, not just the date window: the pins follow the filter, and a card with no pin under it reads as lost.
        setMapType('all');
        setMapCategory('all');
        setCategoryOpen(false);
        setEventWindow('all');
        setPreviewPost(target);
        onFocusPostHandled?.();
    }, [focusPostId, posts, onFocusPostHandled]);

    // Open the calendar overlay/panel when requested by a door (Home "Calendar ›", Market's calendar button).
    useEffect(() => {
        if (!openCalendar) return;
        calendarFromDoor.current = true;
        setCalendarOpen(true);
        setPreviewPost(null);
        setStackList(stackShut);
        onOpenCalendarHandled?.();
    }, [openCalendar, onOpenCalendarHandled]);

    // Where a pin card (event, offer, need) stands. On a phone it is centred and as wide as the screen allows. From md up
    // (a tablet and wider) it stands at the LEFT of the map, so it never sits in the middle of the pins, and with the calendar
    // open it stops where the panel starts, so the two cannot meet at any width. The panel's width rule is written once, in
    // MapCalendar, as the panel's classes, as this clamp and as a number, and its test pins that they agree.
    const previewWrapClass = `absolute bottom-0 left-0 right-0 ${calendarOpen ? CARD_STOPS_AT_CALENDAR_CLASS : 'md:right-0'} z-[150] flex flex-col justify-end items-center md:items-start pointer-events-none pb-[calc(var(--bottom-nav-offset)+0.5rem)] md:pb-4`;

    // How far the pin card's item is: from where the member is, once they tapped the target; else the node's number from
    // their area, or measured here from the exact place they picked (the node had it rounded). An event's place line and a
    // listing's 📍 line both read it.
    const previewDistanceKm = (p: MarketplacePost): number | null => userLocation && p.lat != null && p.lng != null
        ? haversineDistance(userLocation.lat, userLocation.lng, p.lat, p.lng)
        : listingDistanceKm(p, near?.from === 'setting'
            ? (lat, lng) => haversineDistance(near.circle.lat, near.circle.lng, lat, lng) : null, near);
    const previewCategory = previewPost ? MARKETPLACE_CATEGORIES_BY_ID.get(previewPost.category) : undefined;
    // A listing's pin card is one tap target, as the Market's tiles are: the card holds blocks, so a role rather than a
    // <button>, named as the Market names it, and Enter or Space opens it as a click does. The ✕ is its sibling.
    const previewTap = (p: MarketplacePost) => ({
        'data-testid': 'map-preview-tap',
        role: 'button',
        tabIndex: 0,
        'aria-label': openListingLabel(p),
        onClick: () => openItem(p.id),
        onKeyDown: (e: ReactKeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openItem(p.id); }
        },
        className: `${POP_UP} cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nature-500`,
    });
    // The card's one other control: closes the card and opens nothing (a 44 px target, its 28 px circle inside it).
    const previewClose = (
        <button type="button" onClick={(e) => { e.stopPropagation(); setPreviewPost(null); }} aria-label={t('Close preview')} className={POP_UP_CLOSE}>
            <span aria-hidden="true" className={POP_UP_CLOSE_DOT}>✕</span>
        </button>
    );

    // A card beside the open calendar needs about 19.5rem of map to its left (a card's width with its 0.75rem gutters). Where
    // the map is too narrow for that, on a phone (the panel covers the map) and on a tablet whose side bar leaves little
    // map, a card opening closes the calendar: the phone does the same (map.tsx drops the stack list when a card opens), and
    // a card squeezed to a sliver or lying over the panel is the thing this is here to prevent. Measured when the card opens
    // and when the map's width changes, in rem so larger text asks for more room.
    useEffect(() => {
        if (!calendarOpen || !previewPost) return;
        const fit = () => {
            const el = mapContainer.current;
            if (!el) return;
            const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
            const wide = typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 768px)').matches;
            if (el.clientWidth - calendarPanelWidth(el.clientWidth, wide) < 19.5 * rem) {
                calendarFromDoor.current = false;
                setCalendarOpen(false);
            }
        };
        fit();
        if (typeof ResizeObserver === 'undefined' || !mapContainer.current) return;
        const watch = new ResizeObserver(fit);
        watch.observe(mapContainer.current);
        return () => watch.disconnect();
    }, [calendarOpen, previewPost]);

    // The notes about where the pins were read from take the filter bar's spot, so they sit under it, whatever its height (two
    // rows, and more at large text): the bar's measured height, then a 0.25rem gap. The bar is at 4.25rem, under the header.
    const noteTop = 'top-[calc(4.25rem+var(--map-filter-h,0px)+0.25rem)]';
    const noteStyle = { '--map-filter-h': `${filterH}px` } as CSSProperties;

    // Shared by the offer/need and event forms.
    function renderLocationPicker() {
        return (
            <>
            <div className="flex gap-2 mb-2">
                <button aria-pressed={postLat != null && !pinDropMode && pinSource === 'mine'} onClick={() => { useMyLocation(); setValidationErrors(prev => { const n = new Set(prev); n.delete('location'); return n; }); }} className={`flex-1 flex flex-col items-center justify-center gap-1 py-3 rounded-xl border transition-all text-sm font-bold shadow-sm ${
                    validationErrors.has('location') ? 'border-red-400 bg-red-50 text-bp-danger-fill shadow-md ring-1 ring-red-400' 
                    : (postLat != null && !pinDropMode && pinSource === 'mine') ? 'border-emerald-500 bg-emerald-50 text-emerald-700 shadow-md ring-1 ring-emerald-500' : 'border-nature-200 dark:border-nature-700 bg-white dark:bg-nature-800 text-nature-600 dark:text-nature-300 hover:bg-nature-50 dark:hover:bg-nature-700 dark:hover:text-nature-200'
                }`}>
                    <span className="text-xl leading-none">📍</span> {t('My location')}
                </button>
                <button aria-pressed={pinDropMode || (postLat != null && pinSource === 'pin')} onClick={() => { openPinStep(); setValidationErrors(prev => { const n = new Set(prev); n.delete('location'); return n; }); }} className={`flex-1 flex flex-col items-center justify-center gap-1 py-3 rounded-xl border transition-all text-sm font-bold shadow-sm ${
                    validationErrors.has('location') ? 'border-red-400 bg-red-50 text-bp-danger-fill shadow-md ring-1 ring-red-400' 
                    : (pinDropMode || (postLat != null && pinSource === 'pin')) ? 'border-blue-500 bg-blue-50 text-blue-700 shadow-md ring-1 ring-blue-500' : 'border-nature-200 dark:border-nature-700 bg-white dark:bg-nature-800 text-nature-600 dark:text-nature-300 hover:bg-nature-50 dark:hover:bg-nature-700 dark:hover:text-nature-200'
                }`}>
                    <span className="text-xl leading-none">📌</span> {t('Drop a pin')}
                </button>
            </div>
            {pinDropMode && postLat == null && (
                <p className="m-0 mb-3 text-blue-600 dark:text-blue-400 text-sm font-semibold text-center animate-pulse">
                    {t('Tap the map to place your pin')}
                </p>
            )}
            {postLat != null && postLng != null && (
                <p className="m-0 mb-3 text-bp-ink-success dark:text-emerald-600 text-sm font-semibold text-center flex items-center justify-center gap-1">
                    {t('✓ Location set')}
                </p>
            )}
            {/* Where anyone can join, a listing's pin starts Approximate; the member may choose the exact spot. The event
                form has its own Approximate box below the address search. */}
            {openMembership && newPostType !== 'event' && postLat != null && postLng != null && (
                <div data-testid="listing-pin-precision" className="mb-3 flex items-center gap-2 flex-wrap">
                    <p className="m-0 flex-1 min-w-0 text-xs text-text-muted dark:text-nature-300 break-words">
                        {postApproximate ? t('Saved to about 100 m. Other members see about 1 km.') : t('Saved at the exact spot. Other members see about 1 km.')}
                    </p>
                    {postApproximate ? (
                        exactPinRef.current && (
                            <button type="button" onClick={chooseExactSpot}
                                className="min-h-[48px] px-3 rounded-md border border-nature-300 dark:border-nature-600 bg-white dark:bg-nature-800 text-sm font-semibold text-nature-800 dark:text-nature-100">
                                {t('Use the exact spot')}
                            </button>
                        )
                    ) : (
                        <button type="button" onClick={approximatePin}
                            className="min-h-[48px] px-3 rounded-md border border-nature-300 dark:border-nature-600 bg-white dark:bg-nature-800 text-sm font-semibold text-nature-800 dark:text-nature-100">
                            {t('Approximate (~100m)')}
                        </button>
                    )}
                </div>
            )}
            </>
        );
    }

    /** The form's focus points for the post's body: named only when the member set one (core photo-focus.ts). */
    function focusBody(): { photoFocus?: Array<PhotoFocus | null> } {
        const list = newPostFocus.forPhotos(newPostPhotos);
        return list ? { photoFocus: list } : {};
    }

    function renderPhotoPicker(required: boolean) {
        return (
            // An Offer's or a Need's sits in its own PostFieldBox.
            <div className="mb-5" data-field={newPostType === 'event' ? 'photos' : undefined}>
                <div className="flex gap-2 flex-wrap items-center">
                    {newPostPhotos.map((photo, i) => (
                        <div key={i} className="relative">
                            <button
                                type="button"
                                data-testid={`photo-adjust-${i}`}
                                onClick={() => newPostFocus.open(photo)}
                                aria-label={t('Choose what the card shows')}
                                className="block p-0 border-0 bg-transparent rounded-xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                            >
                                <img src={photo} alt={t('photo {n}', { n: i + 1 })} className="w-16 h-16 object-cover rounded-xl border border-nature-200 shadow-sm" />
                            </button>
                            <button
                                onClick={() => { setNewPostPhotos(prev => prev.filter((_, j) => j !== i)); newPostFocus.removed(); }}
                                aria-label={t('Remove photo')}
                                className="absolute -top-1.5 -right-1.5 w-6 h-6 bg-bp-danger-fill hover:bg-bp-danger-hover border-none rounded-full text-bp-danger-on text-[11px] font-bold cursor-pointer flex items-center justify-center shadow-md transition-colors transform hover:scale-110"
                            >
                                ✕
                            </button>
                        </div>
                    ))}
                    {newPostPhotos.length < 5 && (
                        <label className="w-16 h-16 rounded-xl border-2 border-dashed border-nature-300 dark:border-nature-600 relative focus-within:ring-2 focus-within:ring-nature-500 flex items-center justify-center cursor-pointer bg-nature-50 dark:bg-nature-900 text-2xl text-text-muted dark:text-nature-300 hover:text-nature-900 dark:hover:text-nature-300 hover:border-nature-400 hover:bg-oat-50 dark:hover:bg-nature-800 transition-all shadow-sm">
                            📷
                            <input
                                type="file"
                                accept="image/*"
                                multiple
                                // Off the screen, not 'hidden': display:none takes it out of the Tab order.
                                aria-label={t('Add photo')}
                                className="sr-only"
                                onChange={(e) => {
                                    // Several in one go, up to the room left, each through the same 800 px redraw, in the order picked.
                                    const files = Array.from(e.target.files ?? []);
                                    e.target.value = '';
                                    if (files.length > 0) pickPhotos(files);
                                }}
                            />
                        </label>
                    )}
                </div>
                <PhotosLeftOut leftOut={photosLeftOut} />
                {/* From one of the ideas (D5): what a first Offer's photo can show. The camera is asked for only at the photo's tap. */}
                {newPostPhotoHint && newPostPhotos.length === 0 && (
                    <p data-testid="composer-photo-hint" className="m-0 mt-2 text-sm text-nature-700 dark:text-nature-200 break-words">{newPostPhotoHint}</p>
                )}
                <p className={`text-xs font-semibold mt-2 uppercase tracking-wide ${required && validationErrors.has('photos') && newPostPhotos.length === 0 ? 'text-bp-ink-danger dark:text-red-500' : 'text-text-muted'}`}>
                    {newPostPhotos.length === 0
                        ? (required ? t('0/5 photos (at least 1 required)') : t('0/5 photos (optional)'))
                        : t('{n}/5 photos', { n: newPostPhotos.length })}
                </p>
                {newPostPhotos.length > 0 && (
                    <p className="m-0 mt-1 text-sm text-text-muted dark:text-nature-300">{t('Tap a photo to choose what its card shows.')}</p>
                )}
                {newPostFocus.adjusting !== null && newPostPhotos.includes(newPostFocus.adjusting) && (
                    <PhotoFocusDialog
                        src={newPostFocus.adjusting}
                        focus={newPostFocus.at(newPostFocus.adjusting)}
                        step={newPostFocus.step}
                        onCancel={newPostFocus.close}
                        onDone={newPostFocus.done}
                        onSkip={newPostFocus.skip}
                    />
                )}
                {visitorNote && (
                    <p data-testid="composer-visitor-note" className="m-0 mt-2 text-sm text-text-muted dark:text-nature-300">{visitorNote}</p>
                )}
            </div>
        );
    }

    const eventPhotoMissing = eventEdit ? (eventEdit.before.photos && eventEdit.before.photos.length > 0 && newPostPhotos.length === 0) : newPostPhotos.length === 0;
    // An Offer's or a Need's button: core's words, and the first thing missing, where a press takes the member.
    const listingButton = newPostType === 'offer' || newPostType === 'need'
        ? offerNeedButton({ type: newPostType, category: newPostCategory, title: newPostTitle, description: newPostDescription, credits: newPostCredits, priceMarked, hasLocation: postLat != null, photoCount: newPostPhotos.length, photoRequired, posting: posting || waiting, groupName: audienceName })
        : null;
    // Who sees it is the form's last question, so it is what is missing once nothing else is.
    const offerNeed = listingButton && audienceHeld && !listingButton.missing && !posting && !waiting
        ? { disabled: true, label: t('Who can see this?'), missing: 'audience' as const } : listingButton;
    const submitDisabled = audienceHeld || (newPostType === 'event'
        // An online event has no pin (DESIGN-event-times §9).
        ? (posting || waiting || !newPostTitle.trim() || !eventStart || (!eventOnline && postLat == null) || eventPhotoMissing)
        : newPostType === 'poll'
            ? (posting || waiting || !newPostTitle.trim() || pollOptions.filter(o => o.trim()).length < 2)
            : !!offerNeed?.disabled);


    /** A kind picked in the chooser, or on the Offer / Need switch. */
    function pickKind(kind: 'offer' | 'need' | 'poll' | 'event') {
        setValidationErrors(new Set());
        // A kept post waiting outside a blank form (A): its Offer or Need is a door that asks for that kind (D).
        if (keptAside.current && audienceScope !== 'group' && (kind === 'offer' || kind === 'need') && doorMeetsKeptPost(kind)) return;
        // The member picked a kind themselves: the door's question is answered (never left over another form).
        if (kindAskRef.current) setKindAsk(null);
        setKindPicked(true);
        setNewPostType(kind); if (kind !== 'event') setEventIsCopy(false);
    }

    function renderKinds() {
        return (
            <>
            {/* One short line under each choice (core's POST_TYPE_LINES, as the phone's chooser says it): the button's own name stays
                its title, and the line is its description. Two columns, so a line has room at 320 px with 1.3x text. */}
            <div className="grid grid-cols-2 gap-2 mb-4 bg-white dark:bg-nature-900">
                {(['offer', 'need', 'poll', 'event'] as const).map(tName => (
                    <div key={tName} className="min-w-0">
                    <button
                        type="button"
                        aria-describedby={`new-post-type-line-${tName}`}
                        onClick={() => pickKind(tName)}
                        aria-pressed={chooserFrom === tName}
                        className={`w-full py-3 rounded-xl border text-[15px] font-bold capitalize transition-all shadow-sm ${
                            chooserFrom === tName
                                ? (tName === 'offer' ? 'bg-bp-commit-fill border-bp-commit-fill text-bp-commit-on shadow-md scale-[1.02]' : tName === 'need' ? 'bg-bp-action-fill border-bp-action-fill text-bp-action-on shadow-md scale-[1.02]' : tName === 'event' ? 'bg-violet-700 border-violet-700 text-white shadow-md scale-[1.02]' : 'bg-bp-poll-fill border-bp-ink-poll text-bp-poll-on shadow-md scale-[1.02]')
                                : 'bg-white dark:bg-nature-800 border-nature-200 dark:border-nature-700 text-text-muted dark:text-nature-300 hover:bg-oat-50 dark:hover:bg-nature-700 dark:hover:text-nature-200'
                        }`}
                    >
                        {tName === 'offer' ? t('🟢 Offer') : tName === 'need' ? t('🟠 Need') : tName === 'event' ? t('Event') : t('🗳️ Poll')}
                    </button>
                    <p id={`new-post-type-line-${tName}`} data-testid={`new-post-type-line-${tName}`} className="m-0 mt-1 px-1 text-center text-xs leading-snug text-nature-600 dark:text-nature-300 break-words">
                        {t(POST_TYPE_LINES[tName])}
                    </p>
                    </div>
                ))}
                {/* The fifth (slice K4): Local knowledge is written in Learn, never on the map, so this hands over to Learn's
                    form (the `learn-suggest` door) and the panel holds no form of its own. Only where Learn is on. */}
                {learnLive && onNavigate && !visitor && (
                    <div className="min-w-0 col-span-2">
                        <button type="button" data-testid="new-post-type-knowledge" aria-describedby="new-post-type-line-knowledge" onClick={() => onNavigate('learn-suggest')}
                            className="w-full py-3 rounded-xl border text-[15px] font-bold transition-all shadow-sm bg-white dark:bg-nature-800 border-nature-200 dark:border-nature-700 text-text-muted dark:text-nature-300 hover:bg-oat-50 dark:hover:bg-nature-700 dark:hover:text-nature-200">
                            {t('📖 Local knowledge')}
                        </button>
                        <p id="new-post-type-line-knowledge" className="m-0 mt-1 px-1 text-center text-xs leading-snug text-nature-600 dark:text-nature-300 break-words">
                            {t(POST_TYPE_LINES.knowledge)}
                        </p>
                    </div>
                )}
            </div>
            </>
        );
    }

    /**
     * Who sees it: one row, for a member in a group (design §5.4). What it shows is who the post goes to (THE AUDIENCE); with
     * no answer to show, it asks, and nothing goes until the member picks. Everyone else posts to Everyone, and has no row.
     */
    function renderAudience() {
        if (eventEdit || (userGroups.length === 0 && !audienceHeld && !audience.answered)) return null;
        // A group's own door, before the list of groups has answered: nothing is wrong yet, so nothing is said.
        const asks = audienceHeld && (!!audience.kept || groupsAre !== 'asked');
        return (
            <div data-field="audience" className="mb-4 scroll-mt-2 min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <label htmlFor="who-sees-it" className="max-w-full break-words text-xs font-bold text-nature-700 dark:text-nature-300 uppercase tracking-wider">{t(AUDIENCE_WORDS.label)}</label>
                    <select
                        id="who-sees-it"
                        value={audienceHeld ? '' : audienceScope === 'public' ? 'everyone' : `group:${targetGroupId}`}
                        aria-describedby={asks ? 'who-sees-it-asks' : undefined}
                        onChange={e => chooseAudience(e.target.value === 'everyone' ? EVERYONE : audienceOfGroup(e.target.value.slice('group:'.length)))}
                        className="flex-1 min-w-[9rem] max-w-full min-h-[48px] py-2 px-3 rounded-xl border border-nature-200 dark:border-nature-700 bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[15px] font-semibold truncate focus:outline-none focus:ring-2 focus:ring-emerald-400 shadow-sm appearance-auto cursor-pointer"
                    >
                        {audienceHeld && <option value="" disabled hidden>{asks ? t(AUDIENCE_WORDS.ask) : '…'}</option>}
                        <option value="everyone">{t(AUDIENCE_WORDS.everyone)}</option>
                        {userGroups.map(g => <option key={g.id} value={`group:${g.id}`} disabled={enterpriseHostsEvent}>{groupNameShown(g)}</option>)}
                    </select>
                </div>
                {/* Said plainly rather than left as greyed-out groups nobody can explain. */}
                {enterpriseHostsEvent && (
                    <p data-testid="event-enterprise-audience-note" className="m-0 mt-2 text-xs font-semibold text-nature-700 dark:text-nature-400">
                        {t('{host} hosts for the whole community, so this event is not group-only.', { host: keeperNames[hostNow.slice(4)] || t('The enterprise') })}
                    </p>
                )}
                {asks && (
                    <div id="who-sees-it-asks" data-testid="audience-held" data-field-start tabIndex={-1} role="status" className="mt-2 p-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-sm text-amber-900 dark:text-amber-200 leading-relaxed break-words">
                        <p className="m-0">{t(AUDIENCE_WORDS.held)}</p>
                        {groupsAre === 'failed' && (
                            <button type="button" onClick={loadGroups}
                                className="min-h-[44px] p-0 bg-transparent border-none cursor-pointer text-sm font-bold text-amber-900 dark:text-amber-200 underline">{t('Try again')}</button>
                        )}
                    </div>
                )}
            </div>
        );
    }

    /** From a form to the chooser, everything typed kept. */
    function backToChooser() {
        setValidationErrors(new Set());
        setChooserFrom(newPostType);
        setKindPicked(false);
    }

    /** The first thing missing, from the button: in view and, for the category, opened. */
    function goToMissing(field: string) {
        setValidationErrors(new Set([field === 'price' ? 'credits' : field]));
        goToPostField(field);
        if (field === 'category') categorySheet.show();
    }

    function renderSubmit() {
        const busy = posting || waiting;
        return (
        <button
            type="button"
            data-testid="new-post-submit"
            onClick={offerNeed?.missing && !busy ? () => goToMissing(offerNeed.missing!) : handleCreatePost}
            // With something missing it is greyed and still pressed: the press goes to it (a poll's and an event's through
            // `refused`, which marks everything missing and goes to the first in the form).
            disabled={busy}
            aria-disabled={submitDisabled}
            className={`w-full p-3 min-h-[48px] rounded-xl font-semibold transition-all ${
                submitDisabled
                    // A held button can be pressed (it goes to what is missing), so its words are read as any button's.
                    ? (!busy ? 'bg-oat-200 text-nature-700 dark:bg-nature-800 dark:text-nature-300 cursor-pointer' : 'bg-oat-200 text-oat-500 dark:bg-nature-800 dark:text-nature-300 cursor-not-allowed')
                    : (newPostType === 'poll' ? 'bg-bp-poll-fill hover:bg-bp-poll-hover text-bp-poll-on shadow-md' : newPostType === 'event' ? 'bg-violet-700 hover:bg-violet-800 text-white shadow-md' : 'bg-nature-600 text-white hover:bg-nature-700 shadow-md')
            }`}
        >
            {posting ? t('Posting...') :
             waiting ? t('Still sending…') :
             audienceHeld && !offerNeed ? t('Who can see this?') :
             newPostType === 'event' ? (!newPostTitle.trim() || !eventStart ? t('✏️ Add a title and start time') : !eventOnline && postLat == null ? t('📍 Map location required') : eventPhotoMissing ? t('📷 Add a photo') : eventEdit ? t('Save changes') : audienceName ? t('Post to {name}', { name: audienceName }) : t('Create Event')) :
             newPostType === 'poll' ? (audienceName ? t('Post to {name}', { name: audienceName }) : t('🗳️ Create Poll')) :
             offerNeed?.label}
        </button>
        );
    }

    /** The ✕ and the chooser's Cancel: the composer put away, and back where the member came from. */
    function closeNewPost() {
                draftTopicRef.current = null;
                setShowNewPost(false);
                setShowPricingGuide(false);
                // What is written keeps who it is for, put away as open; an edit's or a copy's words are the event's, and go.
                // An event waits with any field of its own filled in, a start time with no title yet among them.
                const eventWaits = newPostType === 'event' && (written() || !!eventStart);
                if (audienceScope === 'group' && (eventEdit || eventIsCopy || !(written() || eventWaits))) audienceBecomes(EVERYONE);
                else setAudience({ ...audience, kept: true });
                // The pin goes off the map. Words that wait keep it, at the precision the member chose, never the exact spot behind an
                // Approximate one: it is drawn again as the form opens (keptPinToDraw). With no words nothing waits, nor does it.
                const waits = !eventEdit && !eventIsCopy
                    && (eventWaits || keptPostHasWords({ title: newPostTitle, description: newPostDescription, photos: newPostPhotos }));
                const pin = waits && postLat != null && postLng != null ? { lat: postLat, lng: postLng, approximate: postApproximate } : null;
                takeKeptPinOff();
                if (pin) {
                    setPostLat(pin.lat); setPostLng(pin.lng); setPostApproximate(pin.approximate);
                    keptPinToDraw.current = pin;
                }
                cancelDraftShopRef.current?.();
                setComposerShop({ kind: 'hidden' });
                setComposerInShop(false);
                setEventIsCopy(false);
                if (eventEdit || eventIsCopy) {
                    // Leaving an edit drops what was typed: the next New Post starts empty, not as this event. A copy
                    // the same: its words are the source event's, not the member's, so the next + brings the kept
                    // post back and never writes the event's words over it (review of #3435, round 3).
                    setNewPostTitle('');
                    setNewPostDescription('');
                    putPhotosIn([]);
                    resetEventForm();
                }
                // Opened by a door on another tab: back there, as Back from the phone's new-listing (lib/door-return.ts).
                closedBackIfDoor();
                // Opened by the calendar's Start one: back on the calendar, open.
                backToCalendarIfFromIt();
    }

    // The filter bar's pieces that stand on row one, or on row two below 360 px (never both: see useNarrowScreen).
    const clearFiltersButton = mapFiltersActive(mapFilterState) && (
        <button
            type="button"
            data-testid="map-filter-clear"
            aria-label={t('Clear filters')}
            onClick={clearMapFilters}
            className={`flex-shrink-0 min-h-[44px] min-w-[44px] px-2 rounded-full text-sm font-extrabold text-text-muted dark:text-nature-300 cursor-pointer ${
                // On row two it stands outside the pill group, so it needs a ground of its own over the map.
                narrow ? 'pointer-events-auto border border-nature-200 dark:border-nature-700 bg-white/95 dark:bg-nature-900/95 shadow-md' : ''
            }`}
        >
            <span aria-hidden="true">✕</span>
        </button>
    );
    const calendarButton = (
        <button
            type="button"
            data-testid="map-calendar-button"
            aria-label={t('Calendar')}
            aria-pressed={calendarOpen}
            onClick={() => {
                calendarFromDoor.current = false;
                setCalendarOpen(open => !open);
                setPreviewPost(null);
                setStackList(stackShut);
            }}
            className={`flex-shrink-0 pointer-events-auto min-h-[48px] min-w-[48px] ${narrow ? 'px-2' : 'px-3.5'} rounded-full border text-sm font-bold shadow-md transition-colors flex items-center justify-center cursor-pointer ${
                calendarOpen
                    ? 'bg-violet-700 border-violet-700 text-white'
                    : 'bg-white/95 dark:bg-nature-900/95 border-nature-200 dark:border-nature-700 text-nature-800 dark:text-oat-50'
            }`}
        >
            <svg data-calendar-icon width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
                <path d="M3.5 10h17M8 3v4M16 3v4" />
                <circle cx="8.5" cy="14.5" r="0.6" fill="currentColor" />
                <circle cx="12" cy="14.5" r="0.6" fill="currentColor" />
                <circle cx="15.5" cy="14.5" r="0.6" fill="currentColor" />
            </svg>
        </button>
    );
    const mapFilterSecondRow = mapType === 'events' ? (
        <ScrollHintRow
            testId="event-window-chips"
            role="group"
            aria-label={t('Filter events by date')}
            className="max-w-full flex flex-nowrap items-center gap-2 overflow-x-auto overscroll-x-contain py-1"
        >
            {MAP_EVENT_WINDOWS.map(w => (
                <button
                    key={w.id}
                    type="button"
                    aria-pressed={eventWindow === w.id}
                    onClick={() => { setEventWindow(w.id); setPreviewPost(null); fitEventPins(w.id); }}
                    // Below 360 px the calendar button and the ✕ take part of this row, so a chip is no wider than the
                    // room beside the ›, in smaller words that wrap ("Alle Veranstaltungen" then reads whole).
                    className={`flex-shrink-0 ${narrow ? 'max-w-[calc(100%-1.75rem)] px-1.5 text-left text-[0.75rem] leading-tight' : 'whitespace-nowrap px-3.5 text-sm'} min-h-[48px] rounded-full border font-bold shadow-md transition-colors cursor-pointer ${
                        eventWindow === w.id
                            ? 'bg-violet-700 border-violet-700 text-white'
                            : 'bg-white/95 dark:bg-nature-900/95 border-nature-200 dark:border-nature-700 text-nature-800 dark:text-oat-50'
                    }`}
                >
                    {w.id === 'all' ? t('All events') : w.id === 'today' ? t('Today') : w.id === 'weekend' ? t('This weekend') : t('Next 7 days')}
                </button>
            ))}
        </ScrollHintRow>
    ) : (
        <div className="relative pointer-events-auto max-w-full min-w-0">
            <button
                type="button"
                data-testid="map-category-chip"
                aria-expanded={categoryOpen}
                onClick={() => setCategoryOpen(open => !open)}
                // Below 360 px the calendar button shares this row: the panel tiles' size keeps one long word ("Самовдосконалення") off it.
                className={`${narrow ? 'max-w-full px-2 text-[0.7rem] leading-[1.15] [overflow-wrap:anywhere]' : 'whitespace-nowrap px-3.5 text-sm'} min-h-[44px] rounded-full border font-bold shadow-md transition-colors cursor-pointer ${
                    mapCategory !== 'all'
                        ? `${categoryFill} border-transparent`
                        : 'bg-white/95 dark:bg-nature-900/95 border-nature-200 dark:border-nature-700 text-nature-800 dark:text-oat-50'
                }`}
            >
                {mapCategoryChipLabel(mapCategory, categoryOpen)}
            </button>
            {categoryOpen && (
                <div
                    data-testid="map-category-panel"
                    ref={setCategoryPanel}
                    role="group"
                    aria-label={t('Filter by category')}
                    className="absolute left-0 top-full mt-1.5 w-[min(24rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain grid gap-1 p-1 rounded-2xl bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-700 shadow-xl"
                    style={{
                        gridTemplateColumns: 'repeat(auto-fill, minmax(4.5rem, 1fr))',
                        // From the panel's top to the bottom bar's: the room it has, and no more (the rest scrolls). In a short window
                        // (a phone on its side) it keeps PANEL_MIN_PX and draws over the bar, stopped at the window's foot.
                        maxHeight: categoryRoom === null ? 'min(60vh, 28rem)' : `min(60vh, 28rem, max(calc(${categoryRoom}px - var(--bottom-nav-offset, 0px) - 8px), min(${PANEL_MIN_PX}px, ${categoryRoom - 8}px)))`,
                    }}
                >
                    {MAP_CATEGORY_CHIPS.map(c => (
                        <button
                            key={c.id}
                            type="button"
                            aria-pressed={mapCategory === c.id}
                            onClick={() => { setMapCategory(c.id); setCategoryOpen(false); setPreviewPost(null); }}
                            className={`min-h-[48px] px-0.5 py-1 rounded-xl flex flex-col items-center justify-center text-center cursor-pointer ${
                                mapCategory === c.id ? `${categoryFill} font-extrabold` : 'bg-black/5 dark:bg-white/10 text-nature-800 dark:text-oat-50 font-semibold'
                            }`}
                        >
                            <span className="emoji-disc text-lg leading-snug" aria-hidden="true">{c.emoji}</span>
                            <span className="text-[0.7rem] leading-tight">{t(c.label)}</span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );

    return (
        <>
        <div className="relative w-full h-full">
            {/* Map custom styles overrides for glassmorphism and Earth-tone palettes */}
            <style>{MAP_LEAFLET_CSS}</style>

            {/* Map container */}
            <div ref={mapContainer} className="w-full h-full" />

            {/* The node has no location and nothing is pinned yet, so the map is on the world view. One line an
                operator can act on and a member can ignore: it takes no taps and covers no controls. Never shown
                with the event chips — no pins means no events. */}
            {showLocationHint && !showNewPost && (
                <p
                    role="status"
                    data-testid="map-location-hint"
                    style={noteStyle}
                    className={`absolute ${noteTop} left-3 right-3 z-[100] m-0 mx-auto w-fit max-w-[calc(100%-1.5rem)] px-3.5 py-2 rounded-full bg-white/95 dark:bg-nature-900/95 border border-nature-200 dark:border-nature-700 shadow-md text-sm font-semibold text-center text-nature-800 dark:text-oat-50 pointer-events-none`}
                >
                    {t("This community hasn't set its location yet")}
                </p>
            )}

            {near && nearEmpty && !showNewPost && (
                <p
                    role="status"
                    data-testid="map-near-empty"
                    style={noteStyle}
                    className={`absolute ${noteTop} left-3 right-3 z-[100] m-0 mx-auto w-fit max-w-[calc(100%-1.5rem)] px-3.5 py-1 rounded-3xl bg-white/95 dark:bg-nature-900/95 border border-nature-200 dark:border-nature-700 shadow-md text-sm font-semibold text-center text-nature-800 dark:text-oat-50 flex flex-wrap items-center justify-center gap-x-2`}
                >
                    <span>
                        {near.from === 'area'
                            ? t('Nothing within {distance} of your area yet.', { distance: formatDistance(near.circle.radiusKm) })
                            : t('Nothing within {distance} of the place you picked yet.', { distance: formatDistance(near.circle.radiusKm) })}
                    </span>
                    <button type="button" onClick={() => setEverywhere(true)} className="min-h-[44px] px-2 font-bold underline cursor-pointer">{t('Show everywhere')}</button>
                </p>
            )}

            {areaStanding && !near && !everywhere && nearKnown && !showLocationHint && !showNewPost && (
                <p
                    role="status"
                    data-testid="map-area-failed"
                    style={noteStyle}
                    className={`absolute ${noteTop} left-3 right-3 z-[100] m-0 mx-auto w-fit max-w-[calc(100%-1.5rem)] px-3.5 py-1 rounded-3xl bg-white/95 dark:bg-nature-900/95 border border-nature-200 dark:border-nature-700 shadow-md text-sm font-semibold text-center text-nature-800 dark:text-oat-50 flex flex-wrap items-center justify-center gap-x-2`}
                >
                    <span>{areaStanding}</span>
                </p>
            )}

            {!areaStanding && areaFailed && !near && !everywhere && nearKnown && !showLocationHint && !showNewPost && (
                <p
                    role="status"
                    data-testid="map-area-failed"
                    style={noteStyle}
                    className={`absolute ${noteTop} left-3 right-3 z-[100] m-0 mx-auto w-fit max-w-[calc(100%-1.5rem)] px-3.5 py-1 rounded-3xl bg-white/95 dark:bg-nature-900/95 border border-nature-200 dark:border-nature-700 shadow-md text-sm font-semibold text-center text-nature-800 dark:text-oat-50 flex flex-wrap items-center justify-center gap-x-2`}
                >
                    <span>{t("Couldn't check your area just now, so this is the newest from everywhere.")}</span>
                    <button type="button" onClick={() => setAreaTry(n => n + 1)} className="min-h-[44px] px-2 font-bold underline cursor-pointer">{t('Try again')}</button>
                </p>
            )}

            {nearAgain && !showLocationHint && !showNewPost && (
                <p
                    data-testid="map-near-again"
                    style={noteStyle}
                    className={`absolute ${noteTop} left-3 right-3 z-[100] m-0 mx-auto w-fit max-w-[calc(100%-1.5rem)] px-3.5 py-1 rounded-3xl bg-white/95 dark:bg-nature-900/95 border border-nature-200 dark:border-nature-700 shadow-md text-sm font-semibold text-center text-nature-800 dark:text-oat-50 flex flex-wrap items-center justify-center gap-x-2`}
                >
                    <span>{t('Newest from everywhere.')}</span>
                    <button type="button" onClick={() => setEverywhere(false)} className="min-h-[44px] px-2 font-bold underline cursor-pointer">
                        {nearAgain.from === 'area' ? t('Near your area') : t('Near the place you picked')}
                    </button>
                </p>
            )}

            {/* The map's filter (the phone's, apps/native map.tsx; the rule is @beanpool/core map-type-filter.ts) and the Calendar
                button (DESIGN-map-calendar-fable.md §2, §6). Row one: the type pills (All · Offers · Needs · Events) with a ✕ while
                a filter is on, then the calendar button. Row two, always under it: one chip naming the category (it opens every
                category as tiles) for All / Offers / Needs, or the date chips under Events. A row of pills or date chips scrolls
                sideways rather than wraps. Below 360 px the calendar button and the ✕ stand on row two, after the chip or the
                date chips, so the bar stays two rows and ends above the locate / zoom pill. It sits under the header at every
                width: the header draws on the map at md and up too (see AppHeader), so at md:top-3 the bar stood on the
                header's sync chip. */}
            {/* Hidden while composing: at 320px the New Post panel leaves only a strip of map to drop a pin in. */}
            {!showNewPost && (
                <div
                    ref={filterBarRef}
                    data-testid="map-filter-bar"
                    // Over the locate pill and the + button while the panel is open: the phone hides them then, and the tiles under them are taps.
                    className={`absolute top-[4.25rem] left-0 ${categoryOpen ? 'z-[120]' : 'z-[100]'} w-fit max-w-full ${calendarOpen ? CHIPS_STOP_AT_CALENDAR_CLASS : ''} px-3 py-1 flex flex-col items-start gap-1.5 pointer-events-none`}
                >
                    <ScrollHintRow
                        testId="map-filter-row"
                        className="max-w-full flex flex-nowrap items-center gap-2 overflow-x-auto overscroll-x-contain py-1"
                    >
                        <div
                            data-testid="map-type-pills"
                            role="group"
                            className="flex-shrink-0 flex flex-nowrap items-center p-0.5 rounded-full border border-nature-200 dark:border-nature-700 bg-white/95 dark:bg-nature-900/95 shadow-md"
                        >
                            {MAP_TYPE_PILLS.map(pill => {
                                const on = mapType === pill.id;
                                const filled = pill.id === 'offers' ? 'bg-bp-commit-fill text-bp-commit-on'
                                    : pill.id === 'needs' ? 'bg-bp-action-fill text-bp-action-on'
                                    : pill.id === 'events' ? 'bg-violet-700 text-white'
                                    : 'bg-nature-200 dark:bg-nature-700 text-nature-900 dark:text-white';
                                return (
                                    <button
                                        key={pill.id}
                                        type="button"
                                        data-testid={`map-type-${pill.id}`}
                                        aria-pressed={on}
                                        onClick={() => selectMapType(pill.id)}
                                        className={`flex-shrink-0 whitespace-nowrap min-h-[44px] min-w-[44px] ${narrow ? 'px-2' : 'px-3.5'} rounded-full text-sm cursor-pointer transition-colors ${
                                            on ? `${filled} font-extrabold` : 'text-nature-700 dark:text-oat-100 font-semibold'
                                        }`}
                                    >
                                        {t(pill.label)}
                                    </button>
                                );
                            })}
                            {!narrow && clearFiltersButton}
                        </div>
                        {!narrow && calendarButton}
                    </ScrollHintRow>

                    {narrow ? (
                        <div className="max-w-full flex items-center gap-1.5">
                            {mapFilterSecondRow}
                            {calendarButton}
                            {clearFiltersButton}
                        </div>
                    ) : mapFilterSecondRow}
                </div>
            )}

            {/* FAB Pill - Bottom Left (avoids header overlap). It gives way to the list or calendar, which would cut it in half, and from md up to a pin card, which stands at the same left edge. */}
            <div className={`${stackOpen || calendarOpen ? 'hidden' : previewPost ? 'flex md:hidden' : 'flex'} absolute bottom-[6.5rem] left-3 flex-col items-center bg-white/95 dark:bg-nature-900/95 backdrop-blur-md shadow-[0_8px_30px_rgb(0,0,0,0.15)] border border-nature-200 dark:border-nature-700 rounded-2xl z-[100] overflow-hidden`}>
                <button
                    onClick={handleLocate}
                    aria-label={t('My location')}
                    className={`w-12 h-12 flex items-center justify-center transition-colors ${
                        locating 
                            ? 'text-blue-600 bg-blue-50/80 dark:bg-blue-900/30 dark:text-blue-300' 
                            : 'text-nature-800 dark:text-oat-50 hover:bg-black/5 dark:hover:bg-white/10'
                    }`}
                    title={t('My location')}
                >
                    {locating ? '⏳' : (
                        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                            <circle cx="12" cy="12" r="3" fill="currentColor" fillOpacity="0.15" />
                            <circle cx="12" cy="12" r="7" strokeDasharray="2 2" />
                            <line x1="12" y1="1" x2="12" y2="5" />
                            <line x1="12" y1="19" x2="12" y2="23" />
                            <line x1="1" y1="12" x2="5" y2="12" />
                            <line x1="19" y1="12" x2="23" y2="12" />
                        </svg>
                    )}
                </button>
                <div className="w-8 h-[1px] bg-nature-200 dark:bg-nature-700" />
                <button
                    onClick={() => mapRef.current?.zoomIn()}
                    aria-label={t('Zoom in')}
                    className="w-12 h-10 flex items-center justify-center text-nature-800 dark:text-oat-50 text-xl font-bold hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                    title={t('Zoom in')}
                >
                    +
                </button>
                <div className="w-8 h-[1px] bg-nature-200 dark:bg-nature-700" />
                <button
                    onClick={() => mapRef.current?.zoomOut()}
                    aria-label={t('Zoom out')}
                    className="w-12 h-10 flex items-center justify-center text-nature-800 dark:text-oat-50 text-xl font-bold hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                    title={t('Zoom out')}
                >
                    −
                </button>
            </div>

            {/* Floating Add Button — bottom right. A visitor posts nothing; the lobby's Join is the way. */}
            {!showNewPost && !visitor && (
                <button
                    onClick={openFromPlus}
                    aria-label={t('New Post')}
                    className="fixed bottom-[calc(var(--bottom-nav-offset)+1.5rem)] md:bottom-6 right-3 w-14 h-14 rounded-full bg-bp-cta-fill hover:bg-bp-cta-hover text-bp-cta-on text-3xl font-light z-[101] shadow-[0_8px_30px_rgb(226,114,91,0.4)] flex items-center justify-center transition-transform transform hover:scale-105 border-2 border-white/20"
                    style={{ bottom: 'calc(var(--bottom-nav-offset) + 1.5rem)' }}
                    title={t('New Post')}
                >
                    +
                </button>
            )}

            {profileGate && (
                <ProfileGateModal
                    message={postGateSentence(profileGate)}
                    onSetup={profileGate.notRead ? undefined : () => { setProfileGate(null); onNavigate?.('profile-setup'); }}
                    onClose={() => { setProfileGate(null); closedBackIfDoor(); backToCalendarIfFromIt(); }}
                />
            )}
        </div>

        {stackOpen && !calendarOpen && <MapStackList key={stackKeys?.join()} pins={stack} covered={covered} takeFocus={stackList.byTap} onClose={() => setStackList(stackShut)} />}
        <p role="status" className="sr-only">{stackOpen && !calendarOpen && !stackList.byTap && !covered ? stackHeading(stack.length) : ''}</p>

        {calendarOpen && (
            <MapCalendar
                posts={posts.filter((p) => !blockedSet.has(p.authorPublicKey) && !inactiveEnterpriseKeys.has(p.authorPublicKey))}
                covered={covered}
                onClose={() => {
                    setCalendarOpen(false);
                    if (calendarFromDoor.current) onCalendarClosedBack?.();
                    calendarFromDoor.current = false;
                }}
                onOpenPost={(post) => {
                    calendarFromDoor.current = false;
                    // Back from the event finds the calendar open again (savedCalendarOpen), as the list keeps its rows.
                    savedCalendarOpen = true;
                    openItem(post.id);
                }}
                onStartEvent={visitor ? undefined : () => {
                    calendarFromDoor.current = false;
                    composerForMap();
                    newPostFromCalendar.current = true;
                    setCalendarOpen(false);
                    doorMeetsKeptPost('event');
                    setNewPostType('event'); setKindPicked(true);
                    tryOpenComposer();
                }}
            />
        )}

        {/* The map's pop-up is the Market's list card with a ✕ (DESIGN-card-style-box-fable.md §2, slice M1; Marty, 4 Nov:
            "look at the similar market place offer and map card offer"): the same photo slot, chips, title, who or date,
            place and mark, lifted off the map by the floating shadow. A tap anywhere on the card opens the item (Marty,
            4 Nov), so it has no View button; the ✕ is its one other control and sits beside the card's tap target, never
            inside it. An event keeps Going / Interested on its card (decided 4 Nov): the web map's only way to answer. */}
        {previewPost && previewPost.type === 'event' && (
            <div data-testid="map-preview-card" className={previewWrapClass} style={covered ? { display: 'none' } : undefined}>
                <div className="m-4 w-[calc(100%-2rem)] max-w-[28rem] pointer-events-auto relative">
                    <div className={POP_UP}>
                        <EventCard
                            post={previewPost}
                            identity={identity}
                            visitor={visitor}
                            viewMode="list"
                            popUp
                            distanceKm={previewDistanceKm(previewPost)}
                            onOpen={() => openItem(previewPost.id)}
                            onRsvpChange={(p) => { setPreviewPost(p); refreshPosts().catch(() => {}); }}
                            // The map's pop-up is one card, not a list, and the web's only way to answer from the map.
                            rsvpOnCard
                        />
                    </div>
                    {previewClose}
                </div>
            </div>
        )}
        {previewPost && previewPost.type !== 'event' && visitor && (
            // A visitor's pin card (G9a §7): the list card with the listing's own words only, its title and "near here",
            // since the pin is its area's centre. No price, no name, no badge.
            <div data-testid="map-preview-card" className={previewWrapClass} style={covered ? { display: 'none' } : undefined}>
                <div className="m-4 w-[calc(100%-2rem)] max-w-[28rem] pointer-events-auto relative">
                    <div {...previewTap(previewPost)}>
                        <div className={listCard()}>
                            <div className={LIST_PHOTO}>
                                <ListPhoto
                                    photo={previewPost.photos?.[0]}
                                    fallback={<span className={LIST_PHOTO_FILL}><CategoryTile category={previewPost.category} kind="listing" size="thumb" /></span>}
                                    alt="" className={`${LIST_PHOTO_FILL} object-cover`}
                                    style={cardObjectPosition(previewPost, previewPost.photos?.[0])}
                                />
                            </div>
                            <div className={LIST_TEXT}>
                                <span className={`flex flex-wrap items-center gap-1 min-w-0 ${POP_UP_CLOSE_ROOM}`}>
                                    <span className={chip(previewPost.type === 'need' ? 'need' : 'offer')}>
                                        {upperCase(previewPost.type === 'need' ? t('need', undefined, 'post type') : t('offer', undefined, 'post type'))}
                                    </span>
                                    {previewCategory && (
                                        <span className={chip('quiet')}>{previewCategory.emoji} <span>{t(previewCategory.label)}</span></span>
                                    )}
                                </span>
                                <span data-testid="map-preview-title" dir="auto" className={`block w-full min-w-0 break-words line-clamp-2 ${LIST_TYPE.loud} ${CARD_INK.title}`}>
                                    {previewPost.title}
                                </span>
                                <span data-testid="map-preview-near" className={`block w-full truncate ${LIST_TYPE.place} ${CARD_INK.secondary}`}>
                                    <span aria-hidden="true">📍 </span>{t('near here')}
                                </span>
                            </div>
                        </div>
                    </div>
                    {previewClose}
                </div>
            </div>
        )}
        {previewPost && previewPost.type !== 'event' && !visitor && (
            <div data-testid="map-preview-card" className={previewWrapClass} style={covered ? { display: 'none' } : undefined}>
                <div className="m-4 w-[calc(100%-2rem)] max-w-[28rem] pointer-events-auto relative">
                    {/* The owner's name is shown, not pressed: a press on it opens the listing like any part of the card. A
                        member's copy has no price and no name: its line says what it is at home (MarketplaceCard). */}
                    <div {...previewTap(previewPost)}>
                        <MarketplaceCard
                            // The API's post, as the Market passes it (lib/marketplace's type also asks for a `location`).
                            post={previewPost as any}
                            viewMode="list"
                            popUp
                            authorEnergy={previewPost.authorEnergyCycled ?? 0}
                            authorAvatarUrl={previewPost.authorAvatarUrl}
                            remoteNode={(previewPost as any)._remoteNode ?? (previewPost as any).originNode}
                            isOwnPost={!!(identity?.publicKey && previewPost.authorPublicKey === identity.publicKey)}
                            distanceKm={previewDistanceKm(previewPost)}
                            beansMarked={priceMarked}
                        />
                    </div>
                    {previewClose}
                </div>
            </div>
        )}

        {/* New Post (components/NewPostComposer.tsx), outside the map div so Leaflet touch handlers don't interfere. Edit
            Event and Copy Event are this same frame under another title. */}
        {showNewPost && pinDropMode && (
            <PinStepBar placed={postLat != null && postLng != null} hidden={covered} onCancel={cancelPinStep} onConfirm={() => setPinDropMode(false)} />
        )}
        {showNewPost && (
            <NewPostFrame
                className="bg-white dark:bg-nature-900"
                title={eventEdit ? t('Edit Event') : eventIsCopy ? t('Copy Event') : t('New Post')}
                hidden={covered || pinDropMode}
                onClose={closeNewPost}
                // While it is sending, Back leaves the form: there is no kind to change any more.
                onBack={kindPicked && !eventEdit ? (posting ? closeNewPost : backToChooser) : undefined}
                footer={kindPicked && !pollWeekHolds ? renderSubmit() : undefined}
                still={posting}
            >
                {/* A post started earlier and kept in this browser (lib/composer-draft.ts), back in the form: the phone's
                    "Unfinished post" with its Start fresh, which empties the form and lets the kept post go. */}
                {/* A door's draft over that post: the phone's "Replace your unfinished post?", asked here in the form. */}
                {replaceAsk && (
                    <div data-testid="composer-replace-ask" role="group" aria-label={t('Replace your unfinished post?')} className="mb-3 px-3 py-2 rounded-xl border border-border-primary bg-bg-card min-w-0">
                        <p className="m-0 text-sm font-bold text-text-primary break-words">{t('Replace your unfinished post?')}</p>
                        <p className="m-0 mt-1 text-sm text-text-secondary break-words">{t('You have an unfinished post on the map. Going on replaces it.')}</p>
                        <div className="flex flex-wrap justify-end gap-2 mt-1">
                            <button type="button" onClick={() => setReplaceAsk(null)}
                                className="min-h-[44px] px-3 bg-transparent border-none cursor-pointer text-sm font-bold text-text-secondary">{t('Cancel')}</button>
                            <button type="button" onClick={() => putDraftIn(replaceAsk)}
                                className="min-h-[44px] px-3 bg-transparent border-none cursor-pointer text-sm font-bold text-link underline">{t('Go on')}</button>
                        </div>
                    </div>
                )}
                {/* A door that asked for the other of Offer and Need (D): the phone's "Unfinished post" question, asked here over
                    the kept post. Continue keeps it; Start fresh empties the form on the door's kind and lets the kept post go. */}
                {kindAsk && !replaceAsk && (
                    <div data-testid="composer-kind-ask" role="group" aria-label={t('Unfinished post')} className="mb-3 px-3 py-2 rounded-xl border border-border-primary bg-bg-card min-w-0">
                        <p className="m-0 text-sm font-bold text-text-primary break-words">{t('Unfinished post')}</p>
                        <p className="m-0 mt-1 text-sm text-text-secondary break-words">{t('You started a post earlier. Continue it, or start fresh?')}</p>
                        <div className="flex flex-wrap justify-end gap-2 mt-1">
                            <button type="button" onClick={() => startFreshAs(kindAsk)}
                                className="min-h-[44px] px-3 bg-transparent border-none cursor-pointer text-sm font-bold text-text-secondary">{t('Start fresh')}</button>
                            <button type="button" onClick={() => { setKindAsk(null); setKindPicked(true); }}
                                className="min-h-[44px] px-3 bg-transparent border-none cursor-pointer text-sm font-bold text-link underline">{t('Continue')}</button>
                        </div>
                    </div>
                )}
                {resumed && !replaceAsk && !kindAsk && !eventEdit && !eventIsCopy && (newPostType === 'offer' || newPostType === 'need') && (
                    <div data-testid="composer-resumed" className="flex flex-wrap items-center justify-between gap-2 mb-3 px-3 py-1 rounded-xl border border-border-primary bg-bg-card min-w-0">
                        <span className="text-sm font-bold text-text-primary break-words min-w-0">{t('Unfinished post')}</span>
                        <button type="button" onClick={startFresh}
                            className="min-h-[44px] px-2 shrink-0 bg-transparent border-none cursor-pointer text-sm font-bold text-link underline">{t('Start fresh')}</button>
                    </div>
                )}

                {/* Editing: the type, the audience and the host are what the event IS, and the node keeps them —
                    say so once instead of showing controls that would do nothing. */}
                {eventEdit && (
                    <p data-testid="event-edit-fixed" className="m-0 mb-4 p-3 rounded-xl bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-800 text-sm text-nature-800 dark:text-nature-200">
                        {audienceScope === 'group'
                            ? t('For {group} only. Who can see it and who hosts it stay as they are.', { group: userGroupsById.get(targetGroupId)?.name || t('the group') })
                            : t('For this community. Who can see it and who hosts it stay as they are.')}
                    </p>
                )}

                {!kindPicked ? (
                    // The chooser (design §5.1): the form opens once a kind is picked.
                    <>
                        {renderKinds()}
                        <button type="button" onClick={closeNewPost}
                            className="w-full min-h-[48px] rounded-xl border border-nature-200 dark:border-nature-700 bg-transparent font-bold text-nature-700 dark:text-nature-200 cursor-pointer">
                            {t('Cancel')}
                        </button>
                    </>
                ) : (<>
                {/* Offer or Need, on one line: the chooser has said what each is. */}
                {!eventEdit && (newPostType === 'offer' || newPostType === 'need') && (
                    <div className="flex gap-2 mb-2">
                        {(['offer', 'need'] as const).map(tName => (
                            <button key={tName} type="button" aria-pressed={newPostType === tName} onClick={() => pickKind(tName)}
                                className={`flex-1 min-w-0 min-h-[44px] rounded-xl border text-[15px] font-bold cursor-pointer ${
                                    newPostType !== tName ? 'bg-white dark:bg-nature-800 border-nature-200 dark:border-nature-700 text-nature-600 dark:text-nature-300'
                                        : tName === 'offer' ? 'bg-bp-commit-fill border-bp-commit-fill text-bp-commit-on' : 'bg-bp-action-fill border-bp-action-fill text-bp-action-on'
                                }`}>
                                {tName === 'offer' ? t('🟢 Offer') : t('🟠 Need')}
                            </button>
                        ))}
                    </div>
                )}
                {/* A poll or an event says its kind the same way; a tap on it goes back to the chooser. */}
                {!eventEdit && (newPostType === 'poll' || newPostType === 'event') && (
                    <button type="button" aria-pressed onClick={backToChooser}
                        className={`w-full min-h-[44px] mb-3 rounded-xl border text-[15px] font-bold cursor-pointer ${newPostType === 'event' ? 'bg-violet-700 border-violet-700 text-white' : 'bg-bp-poll-fill border-bp-ink-poll text-bp-poll-on'}`}>
                        {newPostType === 'event' ? t('Event') : t('🗳️ Poll')}
                    </button>
                )}
                {(newPostType === 'poll' || newPostType === 'event') && renderAudience()}

                {newPostType === 'event' ? (
                    <div className="space-y-4 mb-4">
                        {eventIsCopy && (
                            <p data-testid="event-copy-hint" className="m-0 p-3 rounded-xl bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-800 text-sm text-nature-800 dark:text-nature-200">
                                {t('Copied from your last one. Pick the new date and time. The photo is not copied — add one again if you want.')}
                            </p>
                        )}
                        {!eventEdit && (keeperOf.length > 0 || convenorGroups.length > 0 || hostUnlisted) && (
                            <div>
                                <label htmlFor="event-host" className="block text-xs font-bold text-nature-600 dark:text-nature-300 uppercase tracking-wider mb-1">{t('Post as')}</label>
                                <select
                                    id="event-host"
                                    value={hostNow}
                                    onChange={e => {
                                        const v = e.target.value;
                                        setEventHost(v);
                                        if (v.startsWith('group:')) chooseAudience(audienceOfGroup(v.slice(6)));
                                        // An enterprise hosts for the whole community: the node refuses an
                                        // enterprise event aimed at a group, and it used to do so with a
                                        // message about signatures (#1054). Clear the audience instead of
                                        // letting the pair be chosen at all.
                                        if (v.startsWith('ent:')) chooseAudience(EVERYONE);
                                    }}
                                    className="w-full py-3 px-4 rounded-xl border bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[15px] focus:outline-none focus:ring-2 focus:ring-violet-300 shadow-sm transition-all border-nature-200 dark:border-nature-700 appearance-auto cursor-pointer"
                                >
                                    <option value="me">{t('Me')}</option>
                                    {/* With no name: its place in the list, which tells two apart; never a bit of its key. */}
                                    {keeperOf.map((pk, i) => (
                                        <option key={pk} value={`ent:${pk}`}>{keeperNames[pk] || t('Enterprise {id}', { id: i + 1 })}</option>
                                    ))}
                                    {hostUnlisted && <option value={hostNow}>{t('The enterprise')}</option>}
                                    {convenorGroups.map(g => (
                                        <option key={g.id} value={`group:${g.id}`}>{g.name}</option>
                                    ))}
                                </select>
                            </div>
                        )}

                        <div data-field="title" className="scroll-mt-2">
                            <label htmlFor="event-title" className="block text-xs font-bold text-nature-600 dark:text-nature-300 uppercase tracking-wider mb-1">{t("What's happening")}</label>
                            <input
                                id="event-title"
                                placeholder={t('Working bee at the hall')}
                                value={newPostTitle}
                                onChange={e => { setNewPostTitle(e.target.value); setValidationErrors(prev => { const n = new Set(prev); n.delete('title'); return n; }); }}
                                className={`w-full py-3 px-4 rounded-xl border bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[15px] focus:outline-none focus:ring-2 focus:ring-violet-300 shadow-sm transition-all ${validationErrors.has('title') ? 'border-red-400 bg-red-50 ring-1 ring-red-400' : 'border-nature-200 dark:border-nature-700'}`}
                            />
                        </div>

                        <div data-field="event_start" className="scroll-mt-2">
                            <label htmlFor="event-start" className="block text-xs font-bold text-nature-600 dark:text-nature-300 uppercase tracking-wider mb-1">{t('Starts')}</label>
                            <input
                                id="event-start"
                                type="datetime-local"
                                value={eventStart}
                                onChange={e => { setEventStart(e.target.value); setValidationErrors(prev => { const n = new Set(prev); n.delete('event_start'); return n; }); }}
                                className={`w-full py-3 px-4 rounded-xl border bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[15px] focus:outline-none focus:ring-2 focus:ring-violet-300 shadow-sm transition-all min-w-0 ${validationErrors.has('event_start') ? 'border-red-400 bg-red-50 ring-1 ring-red-400' : 'border-nature-200 dark:border-nature-700'}`}
                            />
                            {validationErrors.has('event_start') && (
                                <p className="m-0 mt-1 text-xs font-semibold text-red-600 dark:text-red-300">{t('Pick a start time in the future.')}</p>
                            )}
                        </div>

                        <div data-field="event_end" className="scroll-mt-2">
                            <label htmlFor="event-end" className="block text-xs font-bold text-nature-600 dark:text-nature-300 uppercase tracking-wider mb-1">{t('Ends (optional, 2 hours after start if blank)')}</label>
                            <input
                                id="event-end"
                                type="datetime-local"
                                value={eventEnd}
                                onChange={e => { setEventEnd(e.target.value); setValidationErrors(prev => { const n = new Set(prev); n.delete('event_end'); return n; }); }}
                                className={`w-full py-3 px-4 rounded-xl border bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[15px] focus:outline-none focus:ring-2 focus:ring-violet-300 shadow-sm transition-all min-w-0 ${validationErrors.has('event_end') ? 'border-red-400 bg-red-50 ring-1 ring-red-400' : 'border-nature-200 dark:border-nature-700'}`}
                            />
                            {validationErrors.has('event_end') && (
                                <p className="m-0 mt-1 text-xs font-semibold text-red-600 dark:text-red-300">{t('The end must be after the start.')}</p>
                            )}
                            {(() => {
                                // Which zone the times are in (DESIGN-event-times §3): said only when it is not this device's, and
                                // always for an online event, whose zone anchors it. Change opens the node's list.
                                const line = eventZoneLine(eventOnline, eventZone, eventZoneSource, deviceZoneId());
                                if (!line) return null;
                                return (
                                    <div data-testid="event-zone-line" className="mt-2 text-sm text-nature-600 dark:text-nature-300">
                                        {(() => {
                                            // Whole sentences for the words layer; the zone's name is then set in bold where the
                                            // sentence (in whatever language) puts it.
                                            const zone = line.label;
                                            const sentence = !zone ? t('Pick the time zone these times are in')
                                                : line.why === 'pin' ? t('Times are {zone} (where the pin is)', { zone })
                                                : line.why === 'device' ? t('Times are {zone} (your device)', { zone })
                                                : t('Times are {zone}', { zone });
                                            const at = zone ? sentence.indexOf(zone) : -1;
                                            return at >= 0 ? (
                                                <span>{sentence.slice(0, at)}<strong className="font-bold text-nature-800 dark:text-nature-100">{zone}</strong>{sentence.slice(at + zone!.length)}</span>
                                            ) : <span>{sentence}</span>;
                                        })()}
                                        <span> · </span>
                                        {!eventZonePicking && (
                                            <button
                                                type="button"
                                                data-testid="event-zone-change"
                                                onClick={openEventZonePicker}
                                                className="inline-flex items-center min-h-[48px] bg-transparent border-0 p-0 font-bold text-violet-800 dark:text-violet-200 underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-sm"
                                            >
                                                {t('Change')}
                                            </button>
                                        )}
                                        {eventZonePicking && (
                                            <div className="mt-1">
                                                <label htmlFor="event-zone" className="block text-xs font-bold text-nature-600 dark:text-nature-300 uppercase tracking-wider mb-1">{t('Time zone')}</label>
                                                {eventZoneList == null ? (
                                                    <p className="m-0 text-xs text-text-muted">{t('Loading the list…')}</p>
                                                ) : eventZoneList.length === 0 ? (
                                                    <p className="m-0 text-xs text-text-muted">{t('The list could not be loaded. Try again in a moment.')}</p>
                                                ) : (
                                                    <select
                                                        id="event-zone"
                                                        data-testid="event-zone-select"
                                                        value={eventZone?.tz ?? ''}
                                                        onChange={e => pickEventZone(e.target.value)}
                                                        className="w-full min-w-0 py-3 px-4 rounded-xl border bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[15px] focus:outline-none focus:ring-2 focus:ring-violet-300 border-nature-200 dark:border-nature-700"
                                                    >
                                                        {!eventZone && <option value="">{t('Pick a time zone')}</option>}
                                                        {zoneOptions(eventZone && !eventZoneList.some(z => z.tz === eventZone.tz) ? [eventZone, ...eventZoneList] : eventZoneList).map(o => (
                                                            <option key={o.tz} value={o.tz}>{o.text}</option>
                                                        ))}
                                                    </select>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>

                        <EventRepeatFields
                            start={eventStart}
                            end={eventEnd}
                            repeat={eventRepeat}
                            until={eventRepeatUntil}
                            onRepeatChange={key => { setEventRepeat(key); setValidationErrors(prev => { const n = new Set(prev); n.delete('event_repeat'); return n; }); }}
                            onUntilChange={date => { setEventRepeatUntil(date); setValidationErrors(prev => { const n = new Set(prev); n.delete('event_repeat'); return n; }); }}
                            kept={eventEdit ? { repeat: eventEdit.before.repeat ?? 'never', firstDate: eventEdit.before.start.slice(0, 10), rule: eventEdit.before.repeatRule } : null}
                        />

                        {/* Online only where the node carries it (features.onlineEvents), or for an event that already is one. */}
                        {(nodeInfo?.features?.onlineEvents === true || eventOnline) && (
                        <div role="radiogroup" aria-label={t('Where')} data-testid="event-where" className="flex flex-col gap-1">
                            <span className="block text-xs font-bold text-nature-600 dark:text-nature-300 uppercase tracking-wider mb-1">{t('Where')}</span>
                            <div className="flex flex-wrap gap-2">
                                {[false, true].map(online => (
                                    <button
                                        key={String(online)}
                                        type="button"
                                        role="radio"
                                        aria-checked={eventOnline === online}
                                        onClick={() => chooseEventOnline(online)}
                                        className={`min-h-[48px] px-4 rounded-xl border-2 text-sm font-bold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 focus-visible:ring-offset-1 ${
                                            eventOnline === online
                                                ? 'border-violet-600 dark:border-violet-400 bg-violet-50 dark:bg-violet-950/60 text-violet-900 dark:text-violet-100'
                                                : 'border-nature-200 dark:border-nature-700 bg-white dark:bg-nature-800 text-nature-700 dark:text-nature-200'
                                        }`}
                                    >
                                        <span aria-hidden="true">{eventOnline === online ? '◉ ' : '○ '}</span>{online ? t('Online') : t('At a place')}
                                    </button>
                                ))}
                            </div>
                        </div>
                        )}

                        {eventOnline && (
                            <div data-field="event_link" className="scroll-mt-2">
                                <label htmlFor="event-link" className="block text-xs font-bold text-nature-600 dark:text-nature-300 uppercase tracking-wider mb-1">{t('Link to join')}</label>
                                <input
                                    id="event-link"
                                    type="url"
                                    inputMode="url"
                                    placeholder={t('https://')}
                                    maxLength={500}
                                    value={eventJoinLink}
                                    onChange={e => { setEventJoinLink(e.target.value); setValidationErrors(prev => { const n = new Set(prev); n.delete('event_link'); return n; }); }}
                                    className={`w-full py-3 px-4 rounded-xl border bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[15px] focus:outline-none focus:ring-2 focus:ring-violet-300 shadow-sm transition-all min-w-0 ${validationErrors.has('event_link') ? 'border-red-400 bg-red-50 ring-1 ring-red-400' : 'border-nature-200 dark:border-nature-700'}`}
                                />
                                {validationErrors.has('event_link') ? (
                                    <p className="m-0 mt-1 text-xs font-semibold text-red-600 dark:text-red-300">{eventLinkProblem(eventJoinLink)}</p>
                                ) : (
                                    <p className="m-0 mt-1 text-xs text-text-muted">{t('Only people who tap Going see it.')}</p>
                                )}
                            </div>
                        )}

                        {!eventOnline && (<>
                        <div data-field="event_place" className="scroll-mt-2">
                            <label htmlFor="event-place" className="block text-xs font-bold text-nature-600 dark:text-nature-300 uppercase tracking-wider mb-1">{t('Place name')}</label>
                            <input
                                id="event-place"
                                placeholder={t('The old bowls club')}
                                maxLength={EVENT_PLACE_NAME_MAX}
                                value={eventPlaceName}
                                onChange={e => { setEventPlaceName(e.target.value); setValidationErrors(prev => { const n = new Set(prev); n.delete('event_place'); return n; }); }}
                                className={`w-full py-3 px-4 rounded-xl border bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[15px] focus:outline-none focus:ring-2 focus:ring-violet-300 shadow-sm transition-all ${validationErrors.has('event_place') ? 'border-red-400 bg-red-50 ring-1 ring-red-400' : 'border-nature-200 dark:border-nature-700'}`}
                            />
                            {/* Where anyone can join, the place name is the one place everyone who can see the event reads
                                (DESIGN-global-member-privacy-fable.md §4); a typed street address gets a gentle nudge. */}
                            {openMembership && (
                                <p data-testid="event-place-helper" className="m-0 mt-1 text-xs text-text-muted break-words">
                                    {looksLikeStreetAddress(eventPlaceName) ? t(PLACE_WORDS.addressNudge) : t(PLACE_WORDS.nameHelper)}
                                </p>
                            )}
                        </div>

                        <div data-field="location" className="scroll-mt-2">
                            <AddressSearch onPick={pickAddress} />
                            {renderLocationPicker()}
                            {/* The pin is public like every post and enterprise pin; Approximate is one tap away with the
                                same plain warning enterprise pins carry (§1, §2.3). Exact details go in the note. */}
                            <div
                                data-testid="event-location-visibility"
                                className="p-2.5 rounded-lg bg-terra-50 dark:bg-terra-950/40 border border-terra-200 dark:border-terra-800/60 text-xs text-terra-800 dark:text-terra-200 space-y-1.5"
                            >
                                <p className="font-semibold text-terra-900 dark:text-terra-100 m-0">
                                    {t("Anyone who opens this node's map will see this spot.")}
                                </p>
                                <p className="text-[12px] text-nature-700 dark:text-nature-300 m-0">
                                    <Sentence
                                        text={t("If it's at someone's house, use {approximate} to round the location to roughly 100\u00A0m, and put the exact spot in the note for people who are going.")}
                                        parts={{
                                            approximate: <strong>{t('Approximate')}</strong>
                                        }}
                                    />
                                </p>
                                <div className="flex items-center gap-2 flex-wrap">
                                    <button
                                        type="button"
                                        onClick={approximatePin}
                                        disabled={postLat == null || postLng == null}
                                        aria-pressed={postApproximate}
                                        className="min-h-[48px] px-3 py-1 rounded-md bg-terra-100 dark:bg-terra-900/40 hover:bg-terra-200 dark:hover:bg-terra-900/70 disabled:opacity-40 disabled:pointer-events-none text-sm font-semibold text-terra-700 hover:text-terra-900 dark:text-terra-300 dark:hover:text-terra-300 border border-terra-300 dark:border-terra-700/60 transition-colors"
                                    >
                                        {t('Approximate (~100m)')}
                                    </button>
                                    {postApproximate && (
                                        <span className="px-1.5 py-0.5 rounded bg-bp-chip-warn-tint text-bp-chip-warn-ink text-[11px] font-semibold border border-bp-chip-warn-ink">
                                            {t('~100m')}
                                        </span>
                                    )}
                                    {postApproximate && exactPinRef.current && (
                                        <button
                                            type="button"
                                            onClick={chooseExactSpot}
                                            className="min-h-[48px] px-3 py-1 rounded-md bg-white dark:bg-nature-800 text-sm font-semibold text-nature-800 dark:text-nature-100 border border-nature-300 dark:border-nature-600"
                                        >
                                            {t('Use the exact spot')}
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                        </>)}

                        <div>
                            <label htmlFor="event-description" className="block text-xs font-bold text-nature-600 dark:text-nature-300 uppercase tracking-wider mb-1">{t('Description (optional)')}</label>
                            <textarea
                                id="event-description"
                                placeholder={t("What to expect, who it's for…")}
                                value={newPostDescription}
                                onChange={e => setNewPostDescription(e.target.value)}
                                rows={3}
                                className="w-full py-3 px-4 rounded-xl border bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[15px] focus:outline-none focus:ring-2 focus:ring-violet-300 shadow-sm transition-all border-nature-200 dark:border-nature-700 resize-y"
                            />
                        </div>

                        {/* TagPicker (§4.4) */}
                        <div className="mb-3">
                            <TagPicker
                                tags={eventTags}
                                onChange={setEventTags}
                                freeTags={eventFreeTags}
                                onFreeTagsChange={setEventFreeTags}
                                category="general"
                                title={newPostTitle}
                                description={newPostDescription}
                            />
                        </div>

                        {renderPhotoPicker(!eventEdit || Boolean(eventEdit.before.photos && eventEdit.before.photos.length > 0))}

                        <div data-field="event_note" className="scroll-mt-2">
                            <label htmlFor="event-note" className="block text-xs font-bold text-nature-600 dark:text-nature-300 uppercase tracking-wider mb-1">{t('Note for people who are going')}</label>
                            <textarea
                                id="event-note"
                                placeholder={t('Gate code, parking, what to bring')}
                                maxLength={EVENT_PRIVATE_NOTE_MAX}
                                value={eventNote}
                                onChange={e => { setEventNote(e.target.value); setValidationErrors(prev => { const n = new Set(prev); n.delete('event_note'); return n; }); }}
                                rows={2}
                                className={`w-full py-3 px-4 rounded-xl border bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[15px] focus:outline-none focus:ring-2 focus:ring-violet-300 shadow-sm transition-all resize-y ${validationErrors.has('event_note') ? 'border-red-400 bg-red-50 ring-1 ring-red-400' : 'border-nature-200 dark:border-nature-700'}`}
                            />
                            <p data-testid="event-note-helper" className="m-0 mt-1 text-xs text-text-muted">{privateNoteHelper(eventHostLetsIn, openMembership)}</p>
                            <label className="mt-2 flex items-start gap-2 min-h-[44px] cursor-pointer">
                                <input
                                    type="checkbox"
                                    data-testid="event-host-lets-in"
                                    checked={eventHostLetsIn}
                                    onChange={e => setEventHostLetsIn(e.target.checked)}
                                    className="mt-1 h-5 w-5 flex-shrink-0 accent-violet-700"
                                />
                                <span className="min-w-0">
                                    <span className="block text-sm font-bold text-nature-900 dark:text-white">{hostLetsInLabel()}</span>
                                    <span className="block text-xs text-text-muted">{hostLetsInHint()}</span>
                                </span>
                            </label>
                            {/* Unticked on this edit: the chat so far opens too, said before saving (the #1953 review's N1). */}
                            {eventEdit && hostLetsInOffWarning(eventEdit.before.hostLetsIn, eventHostLetsIn) && (
                                <p data-testid="event-host-lets-in-off" role="status" className="m-0 mt-1 text-sm font-semibold text-nature-800 dark:text-nature-200 break-words">
                                    {hostLetsInOffWarning(eventEdit.before.hostLetsIn, eventHostLetsIn)}
                                </p>
                            )}
                        </div>
                        {eventEdit && eventEditNotifies(eventEditPayload(eventEdit.before, currentEventForm())) && (
                            <p data-testid="event-edit-notifies" className="m-0 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-sm text-amber-900 dark:text-amber-100">
                                {t('You changed the time or place. The event will show UPDATED and everyone going will be told.')}
                            </p>
                        )}
                    </div>
                ) : newPostType === 'poll' ? (
                    pollWeekHolds && pollWaitUntil !== null ? (
                    <p data-testid="poll-week-notice" role="status" className="m-0 mb-4 p-4 rounded-xl border border-bp-chip-poll-tint dark:border-bp-poll-fill bg-bp-chip-poll-tint text-[15px] leading-relaxed font-semibold text-bp-ink-poll" style={{ overflowWrap: 'anywhere' }}>
                        🗳️ {pollWeekNotice(pollWaitUntil)}
                        {userGroups.length > 0 && <span data-testid="poll-week-group-note" className="block mt-2 font-medium">{pollWeekGroupNote()}</span>}
                    </p>
                    ) : (
                    <div className="space-y-4 mb-4">
                        <div data-field="title" className="scroll-mt-2">
                            <label className="block text-xs font-bold text-nature-600 dark:text-nature-300 uppercase tracking-wider mb-1">
                                {t('Question')}
                            </label>
                            <input
                                placeholder={t('What should our community decide?')}
                                value={newPostTitle}
                                onChange={e => { setNewPostTitle(e.target.value); setValidationErrors(prev => { const n = new Set(prev); n.delete('title'); return n; }); }}
                                className={`w-full py-3 px-4 rounded-xl border bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[15px] focus:outline-none focus:ring-2 focus:ring-bp-ink-poll shadow-sm transition-all ${
                                    validationErrors.has('title') ? 'border-red-400 bg-red-50 ring-1 ring-red-400' : 'border-nature-200 dark:border-nature-700'
                                }`}
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-nature-600 dark:text-nature-300 uppercase tracking-wider mb-1">
                                {t('Background / Context (Optional)')}
                            </label>
                            <textarea
                                placeholder={t('Add context or notes for members...')}
                                value={newPostDescription}
                                onChange={e => setNewPostDescription(e.target.value)}
                                rows={2}
                                className="w-full py-2.5 px-3.5 rounded-xl border border-nature-200 dark:border-nature-700 bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-bp-ink-poll"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-nature-600 dark:text-nature-300 uppercase tracking-wider mb-1">
                                {t('Options (2–4)')}
                            </label>
                            <div className="space-y-2">
                                {pollOptions.map((opt, idx) => (
                                    <div key={idx} data-field={`option_${idx}`} className="flex gap-2 items-center scroll-mt-2">
                                        <span className="w-6 text-center text-sm font-bold text-text-muted">{idx + 1}.</span>
                                        <input
                                            placeholder={t('Option {n}', { n: idx + 1 })}
                                            value={opt}
                                            maxLength={80}
                                            onChange={e => {
                                                const next = [...pollOptions];
                                                next[idx] = e.target.value;
                                                setPollOptions(next);
                                                setValidationErrors(prev => { const n = new Set(prev); n.delete('options'); return n; });
                                            }}
                                            className="flex-1 min-w-0 py-2.5 px-3.5 rounded-xl border border-nature-200 dark:border-nature-700 bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-bp-ink-poll"
                                        />
                                        {pollOptions.length > 2 && (
                                            <button
                                                type="button"
                                                onClick={() => setPollOptions(pollOptions.filter((_, i) => i !== idx))}
                                                className="text-text-muted hover:text-bp-ink-danger min-w-[44px] min-h-[44px] flex items-center justify-center text-lg leading-none rounded-lg"
                                                title={t('Remove option')}
                                                aria-label={t('Remove option {n}', { n: idx + 1 })}
                                            >
                                                ✕
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                            {pollOptions.length < 4 && (
                                <button
                                    type="button"
                                    onClick={() => setPollOptions([...pollOptions, ''])}
                                    className="mt-2 text-sm text-bp-ink-poll hover:underline font-semibold flex items-center gap-1 min-h-[44px] py-2 px-1"
                                >
                                    {t('+ Add option')}
                                </button>
                            )}
                            {validationErrors.has('options_empty') && (
                                <p className="text-bp-ink-danger text-xs mt-1">{t('Please fill or remove blank options.')}</p>
                            )}
                            {validationErrors.has('options_duplicate') && (
                                <p className="text-bp-ink-danger text-xs mt-1">{t('Options must be distinct.')}</p>
                            )}
                            {validationErrors.has('options') && (
                                <p className="text-bp-ink-danger text-xs mt-1">{t('Please provide at least 2 non-empty options.')}</p>
                            )}
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-nature-600 dark:text-nature-300 uppercase tracking-wider mb-1">
                                {t('Duration')}
                            </label>
                            {/* Wraps: an owner or an admin has five lengths, three then two on a narrow screen; a member's three share one row. */}
                            <div className="flex flex-wrap gap-2">
                                {pollDayChoices.map(days => (
                                    <button
                                        key={days}
                                        type="button"
                                        aria-pressed={pollDays === days}
                                        onClick={() => setPollDurationDays(days)}
                                        className={`grow basis-[28%] min-w-0 min-h-[44px] px-1 py-2 rounded-xl border text-sm font-semibold transition-all ${
                                            pollDays === days
                                                ? 'bg-bp-poll-fill border-bp-ink-poll text-bp-poll-on shadow-sm'
                                                : 'bg-white dark:bg-nature-800 border-nature-200 dark:border-nature-700 text-nature-600 dark:text-nature-300'
                                        }`}
                                    >
                                        {tn(days, '{n} Day', '{n} Days')}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <label className="flex items-start gap-3 p-3 bg-bp-chip-poll-tint rounded-xl border border-bp-chip-poll-tint dark:border-bp-poll-fill text-xs text-bp-ink-poll cursor-pointer">
                            <input
                                type="checkbox"
                                checked={pollOpenVote}
                                onChange={(e) => setPollOpenVote(e.target.checked)}
                                className="mt-0.5 w-5 h-5 shrink-0 accent-bp-ink-poll"
                                data-testid="poll-open-vote"
                            />
                            <span className="min-w-0" style={{ overflowWrap: 'anywhere' }}>
                                <span className="block font-bold mb-0.5">{t('👁️ Open vote')}</span>
                                <span className="block leading-relaxed">
                                    {pollOpenVote
                                        ? t("Members will see who chose what. You can't change this once someone has voted.")
                                        : t("Off: the vote is anonymous. Everyone sees only the totals. Tick it to let members see who chose what; you can't change it once someone has voted.")}
                                </span>
                            </span>
                        </label>
                        {nodeHasPollOther && (
                        <label className="flex items-start gap-3 p-3 bg-bp-chip-poll-tint rounded-xl border border-bp-chip-poll-tint dark:border-bp-poll-fill text-xs text-nature-800 dark:text-nature-200 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={pollOther}
                                onChange={(e) => setPollOther(e.target.checked)}
                                className="mt-0.5 w-5 h-5 shrink-0 accent-bp-ink-poll"
                                data-testid="poll-other"
                            />
                            <span className="min-w-0" style={{ overflowWrap: 'anywhere' }}>
                                <span className="block font-bold mb-0.5">{pollOtherLines.tick()}</span>
                                <span className="block leading-relaxed">{pollOtherLines.tickHint()}</span>
                                {!pollOpenVote && <span className="block leading-relaxed mt-1">{pollOtherLines.tickHintAnonymous()}</span>}
                            </span>
                        </label>
                        )}
                        {pollPlacelessNote && (
                            <p data-testid="poll-placeless-note" role="status" className="text-xs leading-relaxed text-nature-700 dark:text-nature-300" style={{ overflowWrap: 'anywhere' }}>
                                📍 {pollPlacelessNote}
                            </p>
                        )}
                    </div>
                    )
                ) : (
                    <>

                        {/* The phone's order (design §5.2): what it is, the two things every post must have, then the price. */}
                        <PostFieldBox field="title" label={t('Title')} required>
                            <input
                                placeholder={t('What do you need/offer?')}
                                value={newPostTitle}
                                onChange={e => { setNewPostTitle(e.target.value); setValidationErrors(prev => { const n = new Set(prev); n.delete('title'); return n; }); }}
                                aria-label={t('Title')}
                                className={`w-full min-w-0 mb-3 py-3 px-4 rounded-xl border bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[15px] focus:outline-none focus:ring-2 focus:ring-terra-300 shadow-sm transition-all ${
                                    validationErrors.has('title') ? 'border-red-400 bg-red-50 ring-1 ring-red-400' : 'border-nature-200 dark:border-nature-700'
                                }`}
                            />
                        </PostFieldBox>

                        {/* Category: nothing until the member picks one (P6); its tiles open in a sheet, with no "All". */}
                        <PostFieldBox field="category" label={t('Category')} required>
                            <CategoryField
                                value={newPostCategory}
                                invalid={validationErrors.has('category')}
                                open={categorySheet.open && !covered}
                                onOpen={categorySheet.show}
                                onClose={categorySheet.hide}
                                onSelect={id => {
                                    setNewPostCategory(id);
                                    categorySheet.hide();
                                    setValidationErrors(prev => { if (!prev.has('category')) return prev; const n = new Set(prev); n.delete('category'); return n; });
                                }}
                            />
                        </PostFieldBox>

                        {/* TagPicker (§4.4) */}
                        <div className="mb-3">
                            <TagPicker
                                tags={newPostTags}
                                onChange={setNewPostTags}
                                freeTags={newPostFreeTags}
                                onFreeTagsChange={setNewPostFreeTags}
                                category={newPostCategory}
                                title={newPostTitle}
                                description={newPostDescription}
                            />
                        </div>

                        <PostFieldBox field="description" label={t('Description')} required>
                        {/* Description */}
                        <textarea
                            placeholder={t('Describe what you need/offer...')}
                            value={newPostDescription}
                            onChange={e => { setNewPostDescription(e.target.value); setValidationErrors(prev => { const n = new Set(prev); n.delete('description'); return n; }); }}
                            rows={2}
                            className={`w-full mb-4 py-3 px-4 rounded-xl border bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[15px] focus:outline-none focus:ring-2 focus:ring-terra-300 shadow-sm min-h-[90px] resize-y transition-all ${
                                validationErrors.has('description') ? 'border-red-400 bg-red-50 ring-1 ring-red-400' : 'border-nature-200 dark:border-nature-700'
                            }`}
                        />
                        </PostFieldBox>

                        <PostFieldBox field="photos" label={t('Photos')} required={photoRequired}>
                            {renderPhotoPicker(photoRequired)}
                        </PostFieldBox>

                        <PostFieldBox field="location" label={t('Where')} required>
                            {renderLocationPicker()}
                        </PostFieldBox>

                        <PostFieldBox field="price" label={priceMarked || eachChosen ? undefined : upperCase(t('Price'))} required={!priceMarked}>
                        {!priceMarked && (
                        <div className="flex flex-wrap gap-2 mb-3">
                            {/* The box, "Beans" and the unit stay together on one line; Free wraps under them where there is no room. */}
                            {eachChosen && (
                                <span className="basis-full text-xs font-bold text-text-muted dark:text-nature-300 uppercase tracking-widest -mb-1">
                                    {upperCase(perItemLines.priceForOne())} <span className="text-bp-ink-danger">*</span>
                                </span>
                            )}
                            {/* The box and its unit stay together on one line, which never grows past the panel: they shrink with it. */}
                            <div className="flex gap-2 min-w-0 max-w-full">
                            {/* Text, not type="number": a number box reads "12,5" by the browser's language, not the member's (#2202). */}
                            <input
                                placeholder={t('Beans')}
                                type="text"
                                inputMode="decimal"
                                ref={newPostPriceRef}
                                aria-label={eachChosen ? perItemLines.priceForOne() : undefined}
                                value={newPostCredits}
                                onChange={e => { setNewPostCredits(e.target.value); setValidationErrors(prev => { const n = new Set(prev); n.delete('credits'); return n; }); }}
                                className={`w-24 min-w-0 py-3 px-1.5 rounded-xl border bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[15px] focus:outline-none focus:ring-2 focus:ring-terra-300 shadow-sm text-center font-bold tracking-tight transition-all ${
                                    validationErrors.has('credits') ? 'border-red-400 bg-red-50 ring-1 ring-red-400' : 'border-nature-200 dark:border-nature-700'
                                }`}
                            />
                            <span className="self-center text-sm font-bold text-nature-600 dark:text-nature-300">{t('Beans')}</span>
                            <select
                                value={postUnit}
                                onChange={e => {
                                    const next = e.target.value as typeof newPostPriceType;
                                    if (next === 'each') {
                                        // Total -> Each (§2.4): the figure typed as the Total moves to "Or all of them for", and the price for one
                                        // is emptied and focused. Each has no Repeatable.
                                        if (postUnit === 'fixed') {
                                            const moved = carryTotalToEach({ price: newPostCredits, count: newPostItemCount, lot: newPostItemLot });
                                            if (moved.price !== newPostCredits) {
                                                setNewPostCredits(moved.price);
                                                setNewPostItemLot(moved.lot);
                                                setTimeout(() => newPostPriceRef.current?.focus(), 0);
                                            }
                                        }
                                        setNewPostRepeatable(false);
                                    }
                                    setItemRefusal(null);
                                    setNewPostPriceType(next);
                                }}
                                className="w-24 min-w-0 py-3 px-2 rounded-xl border bg-white dark:bg-nature-800 text-nature-900 dark:text-white text-[14px] font-semibold focus:outline-none focus:ring-2 focus:ring-terra-300 shadow-sm transition-all border-nature-200 dark:border-nature-700 cursor-pointer appearance-auto"
                            >
                                <option value="fixed">{t('Total', undefined, 'a price for the whole job')}</option>
                                {postUnits.includes('each') && <option value="each">{perItemLines.unitEach()}</option>}
                                <option value="hourly">{t('/ Hr', undefined, 'price per hour')}</option>
                                <option value="daily">{t('/ Dy', undefined, 'price per day')}</option>
                                <option value="weekly">{t('/ Wk', undefined, 'price per week')}</option>
                                <option value="monthly">{t('/ Mo', undefined, 'price per month')}</option>
                                {postUnits.includes('yearly') && <option value="yearly">{t('/ Yr', undefined, 'price per year')}</option>}
                                {postUnits.includes('per_kg') && <option value="per_kg">{t('/ kg', undefined, 'price per kilo')}</option>}
                            </select>
                            </div>
                            {/* Free is a price of 0, as the phone's chip sends it. */}
                            {!eachChosen && (
                                <button
                                    type="button"
                                    data-testid="composer-free"
                                    aria-pressed={newPostCredits === '0'}
                                    onClick={() => { setNewPostCredits(newPostCredits === '0' ? '' : '0'); setValidationErrors(prev => { const n = new Set(prev); n.delete('credits'); return n; }); }}
                                    className={`min-h-[48px] px-4 rounded-xl border text-sm font-bold cursor-pointer ${newPostCredits === '0' ? 'bg-bp-commit-fill border-bp-commit-fill text-bp-commit-on' : 'bg-white dark:bg-nature-800 border-nature-200 dark:border-nature-700 text-nature-600 dark:text-nature-300'}`}
                                >
                                    {t('FREE')}
                                </button>
                            )}
                        </div>
                        )}

                        {/* Each: how many, and the optional price for all of them, with their live line (core per-item-form) */}
                        {eachChosen && (
                            <PerItemFields
                                text={{ price: newPostCredits, count: newPostItemCount, lot: newPostItemLot }}
                                onCount={v => { setNewPostItemCount(v); setItemRefusal(null); }}
                                onLot={v => { setNewPostItemLot(v); setItemRefusal(null); }}
                                refusal={itemRefusal}
                            />
                        )}

                        {priceMarked && (
                            <div className="mt-1 mb-3" data-testid="composer-price-line">
                                <LocalCommunityLine feature="beans" text={t(LOCAL_COMMUNITY_LINES.price)}
                                    onNearYou={onNavigate ? () => onNavigate('home') : undefined}
                                    onGuide={onNavigate ? (slug) => onNavigate('guide', slug) : undefined} />
                            </div>
                        )}
                        {!priceMarked && (
                            <button
                                type="button"
                                onClick={() => setShowPricingGuide(true)}
                                className="w-full text-left flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 hover:bg-emerald-100/60 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer mb-2"
                            >
                                <span className="text-base flex-shrink-0" aria-hidden="true">❓</span>
                                <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex-1 leading-snug">
                                    {t('Not sure what to charge? View the Community Pricing Guide')}
                                </span>
                            </button>
                        )}
                        {!priceMarked && <p 
                            onClick={() => setShowCommonsInfo(true)}
                            className="text-[13.5px] text-nature-700 dark:text-nature-300 mt-1 mb-3 font-semibold cursor-pointer hover:text-nature-900 dark:hover:text-white transition-colors"
                        >
                            {(() => {
                                // Each: what the seller receives for one, and for all of them (core per-item-form).
                                const eachFee = eachChosen ? perItemFeeLine({ price: newPostCredits, count: newPostItemCount, lot: newPostItemLot }) : null;
                                if (eachFee) return eachFee;
                                // The price as the post sends it (handleCreatePost): what could be a thousand says so here.
                                const read = parseHundredths(newPostCredits);
                                if (!read.ok && isAmbiguousAmount(read.refusal)) return `${amountRefusalWords(read.refusal)} `;
                                const parsed = read.ok ? read.value : NaN;
                                // The fee as the node takes it (core feeOf, whole hundredths, truncated once).
                                if (!isNaN(parsed) && parsed > 0) return newPostType === 'offer' ? youGetLine(parsed) : helperGetsLine(parsed);
                                return marketFeeLine();
                            })()}{' '}<span className="text-bp-ink-warning dark:text-amber-500 font-bold underline decoration-dotted underline-offset-2 ml-1">{t('Learn more ⓘ')}</span>
                            <span className="text-bp-ink-success font-bold ml-1">{t('(100% community owned)')}</span>
                        </p>}
                        </PostFieldBox>

                        {/* Repeatable toggle: not on Each, where the count takes its place (DESIGN-per-item-price-fable.md D4) */}
                        {!eachChosen && (
                            <RepeatableField
                                checked={newPostRepeatable}
                                onChange={setNewPostRepeatable}
                                testId="composer-repeatable"
                            />
                        )}

                        {/* #108 Cash-also-needed toggle (shared with edit form). */}
                        <CashAlsoNeededField
                            checked={newPostCashAlsoNeeded}
                            onChange={setNewPostCashAlsoNeeded}
                            type={newPostType === 'need' ? 'need' : 'offer'}
                            testId="composer-cash-also-needed"
                        />

                        {newPostType === 'offer' && audienceScope === 'public' && composerShop.kind !== 'hidden' && (
                            <div className="py-2 px-1">
                                <ShopToggle
                                    state={composerShop}
                                    on={composerInShop}
                                    onChange={setComposerInShop}
                                    testId="composer-shop-toggle"
                                />
                            </div>
                        )}
                        {/* Ticked, then turned to a group: the tick goes, and this says why. Back on Everyone it is as they left it. */}
                        {newPostType === 'offer' && audienceGroup && composerInShop && (
                            <p data-testid="composer-shop-group-note" role="status" className="m-0 py-2 px-1 text-sm text-nature-700 dark:text-nature-300 break-words">{t(AUDIENCE_WORDS.notInShop)}</p>
                        )}

                        {/* #143 step 4 — how far this listing travels (shared with edit form). */}
                        {audienceScope !== 'group' && (
                            <ListingReachField
                                reach={newPostReach}
                                onReachChange={setNewPostReach}
                                reachPeers={newPostReachPeers}
                                onReachPeersChange={setNewPostReachPeers}
                                peerList={reachablePeerList}
                                testId="composer-reach"
                            />
                        )}

                        {/* Who sees it, near the end of an Offer or a Need. */}
                        {renderAudience()}
                    </>
                )}

                {postRefusal && (
                    <div className="mb-3 min-w-0">
                        <div
                            role="alert"
                            data-testid="post-refusal"
                            className="p-3 mb-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-sm text-amber-900 dark:text-amber-200 leading-relaxed break-words"
                        >
                            {postRefusal.message}
                        </div>
                        {postRefusal.code === PROBATION_LIMIT && <NewAccountCard refreshKey={postRefusal} />}
                    </div>
                )}

                {newPostType === 'event' ? (
                    <ShowOnGlobalTick
                        enabled={!eventEdit && !enterpriseHostsEvent && audienceScope === 'public' && !eventOnline}
                        online={!eventEdit && !enterpriseHostsEvent && audienceScope === 'public' && eventOnline}
                        checked={alsoOnGlobal} onChange={setAlsoOnGlobal} identity={identity}
                    />
                ) : newPostType !== 'poll' && (
                    <ShowOnGlobalTick
                        enabled={audienceScope === 'public' && postLat != null && postLng != null}
                        checked={alsoOnGlobal} onChange={setAlsoOnGlobal} identity={identity} listing need={newPostType === 'need'}
                    />
                )}
                {alsoOnGlobal && newPostType !== 'event' && newPostType !== 'poll' && <TakeQuestionsTick checked={takesQuestions} onChange={setTakesQuestions} />}

                </>)}
            </NewPostFrame>
        )}
        <CommonsInfoModal 
            isOpen={showCommonsInfo} 
            onClose={() => setShowCommonsInfo(false)} 
        />
        <PricingGuideModal
            isOpen={showPricingGuide && showNewPost}
            onClose={() => setShowPricingGuide(false)}
            reporterPubkey={identity?.publicKey}
            onSelectOfferItem={(_item, effectivePrice) => {
                setNewPostCredits(String(effectivePrice));
                setValidationErrors(prev => {
                    const n = new Set(prev);
                    n.delete('credits');
                    return n;
                });
                setShowPricingGuide(false);
            }}
        />
    </>
    );
}
