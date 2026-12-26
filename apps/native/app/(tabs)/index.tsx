import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
    View, Text, ScrollView, Pressable, RefreshControl, StyleSheet, Animated, AccessibilityInfo, AppState, BackHandler, DeviceEventEmitter,
    Alert, ActivityIndicator, LayoutAnimation, Platform, useWindowDimensions, type NativeSyntheticEvent, type NativeScrollEvent,
} from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as Location from 'expo-location';
import {
    ARRANGE_WORDS, TIPS_ALL_SEEN, arrangeMovedLine, reorderIds, tipText, dismissTips, emptyTipsRecord, homeCardHue, homeCardType, localDay, nextTip, allTipsSeen, restartTips, tipNow, tipOnLanding,
    tipsCaption, tipsFor, type CardHue, type TipsRecord,
    endTourLayout, resumeStep, startCardButton, tourRecord, tourSteps, welcomeDrawn, welcomeTileLines, WELCOME_TILE_WORDS, type TourProgress,
    COMMUNITY_WELCOME_DISMISSED_KEY, communityWelcomeAgainLine, communityWelcomeCard, communityWelcomeWords,
    SAVE_SEARCH_NOT_NOW, saveSearchLine, saveSearchState, type HomeAddRefusal, t,
    starterSheet, type PricingGuideItem, type StarterRow, defaultHomeLayout, giftCard, GIFT_THANKED_KEY, notifyOnceWords, notifyHomeWords, notifyLive, type NotifyLive,
} from '@beanpool/core';
import { readSaveSearchParam } from '../../utils/market-filters';
import { twoParagraphs } from '../../utils/alert-words';
import {
    homeCardAway, notifyStep, offerHomeCard, offerOnceCard, onceCardLater, readNotificationPermissionRecord, readOsNotificationPermission, samePhoneAnswer, turnOnFromHomeCard, turnOnFromOnceCard, turnOnNotifications,
    type OsNotificationPermission,
} from '../../utils/notification-permission';
import { useScreenShowing } from '../../components/NotifyLine';
import { oneAskAtATime } from '../../utils/one-ask';
import { closeTour, lendTourHome, readProgress, resendTourRecord, saveTourRecord, startTour, useTour } from '../../utils/tour-store';
import { resendWordsKept } from '../../utils/words-kept';
import { useTheme } from '../ThemeContext';
import { useIdentity } from '../IdentityContext';
import { PageTitle, useTabRetapScrollTop } from '../../components/PageTitle';
import { OneWayBackCard } from '../../components/OneWayBackCard';
import { NotifyAskCard } from '../../components/home/NotifyAskCard';
import { NotifyHomeCard } from '../../components/home/NotifyHomeCard';
import { KeyMovedCard } from '../../components/KeyMovedCard';
import { AddressLine } from '../../components/AddressLine';
import { CopiesRuleCard } from '../../components/CopiesRuleCard';
import { BringListingsSheet } from '../../components/BringListingsSheet';
import { takeListingAfterJoin } from '../../utils/listing-after-join';
import { NewPostTypeSheet } from '../../components/NewPostTypeSheet';
import { NewPollModal } from '../../components/NewPollModal';
import { NewEventModal } from '../../components/NewEventModal';
import { goToNeedsTarget } from '../../components/NeedsYouIcons';
import { useManageNode } from '../../components/useManageNode';
import { ArrangeBandRow, FabBandContext, HomeCard, HomeButton, HOME_CARD_PADDING_DP, HOME_GUTTER_DP, homeStyles, type ArrangeBand, type FabBand, type OnHold } from '../../components/home/HomeParts';
import { ArrangeGhost } from '../../components/home/ArrangeGhost';
import { useArrangeDrag } from '../../components/home/useArrangeDrag';
import { YourBeansPreviewCard } from '../../components/showcase/YourBeansPreviewCard';
import { HomeCardMenu } from '../../components/home/HomeCardMenu';
import { ArrangeAddTile, ArrangeBar, ArrangeReset, ArrangeResetUndo, ArrangeStrip, type StripRow } from '../../components/home/ArrangeParts';
import { AddCardSheet } from '../../components/home/AddCardSheet';
import { StarterOffersSheet } from '../../components/home/StarterOffersSheet';
import { GiftHomeCard } from '../../components/home/GiftHomeCard';
import { GIFT_THANKED_EVENT, useGiftIdeas } from '../../components/GiftSheets';
import { readPricingGuide } from '../../utils/starter-offers';
import { CardSettingsSheet } from '../../components/home/CardSettingsSheet';
import { CommunityShapeSheet } from '../../components/CommunityShapeSheet';
import { HowBeansSheet } from '../../components/HowBeansSheet';
import { FindCommunityBody } from '../../components/home/FindCommunityBody';
import { LookAroundCard } from '../../components/LookAroundCard';
import { lookingAroundHere } from '../../utils/look-around';
import { useLookingAround } from '../../utils/use-looking-around';
import { ShopHomeBody } from '../../components/shop/ShopHomeBody';
import { readTypedPlace } from '../../utils/typed-place';
import {
    BeansBody, CommunityBody, DealsBody, DecideBody, EnterpriseBody, EventsBody, GroupsBody, InterestsBody, InviteBody, JoinedBody,
    AskedBody, MarketBody, NeedsBody, NoticesBody, PulseBody, SearchBody, SkyBody, StepsBody, TipsBody,
} from '../../components/home/HomeCardBodies';
import { WelcomeTile } from '../../components/home/WelcomeTile';
import { CommunityWelcomeAgain, CommunityWelcomeCard } from '../../components/home/CommunityWelcomeCard';
import { loadWelcomePart, markWelcomePart, welcomePartElsewhere, type WelcomePartMark } from '../../utils/welcome-part';
import { LearnBody } from '../../components/home/LearnBody';
import { ForumHomeBody } from '../../components/home/ForumHomeBody';
import { ForumVisitorHomeBody } from '../../components/home/ForumVisitorHomeBody';
import {
    HOME_DOORBELL_SETTLE_MS, HOME_HINT_LINE, HOME_SAFETY_POLL_MS, NOT_ON_ACCOUNT_LINE, NOTHING_TO_SHOW_LINE, SKY_NO_PLACE_LINE, addCard, addedLine, arrangeCards, listOf, moveCardTo, searchCardFor, askPinned, canMoveCard, canRemoveCard, cardLabelName, cardOnNode, cardRowName,
    canTailor, cardCaption, cardName, cardOrder, cardsToAsk, cardsToDraw, changeCardSettings, createDoorbellDebounce, dismissCommunityWelcome, dismissSafety, stampDismissed, homeCrowdFor, isHomeDoorbellFor,
    effectiveInterests, shownLayout, firstSteps, homeBeansPreview, interestChips, invitesForReader, localNeeds, marketForward, marketInOrder, mergeNeeds, moveCard,
    ownMarkedSave, pickLayout, pickerGroups, pinnedCards, rememberMarkSent, removeCard, removedLine, resetLayout, safetyWord, sameList, skyOf, starredFirst,
    welcomeFacts, welcomeShapeFor, welcomeUp, LEARN_OPENS, isArrivingCard, keepCard, homeNotifyLive,
    type HomeAnswer, type HomeCardInstance, type HomeLayout, type HomeRole, type LocalNeeds, type MarkSent, type PickerRow, type StepLine,
} from '../../utils/home-cards';
import {
    SAVE_REFUSED, SAVE_SHAPE_REFUSED, loadHome, markSeenOnce, readPhoneInterests, readPhoneLayout, readPhoneOnlyMark, readPhoneOnlySent,
    readStoredHome, readVisitorHome, reconcileInterests, readTips, saveHomePreferences, saveInterests, seenOnce, writePhoneLayout, writePhoneOnlyMark,
    writePhoneOnlySent, writeTips, yieldPhoneLayout, type HomePoint, type StoredHome,
} from '../../utils/home-store';
import { readGlobalHome } from '../../utils/community-directory';
import { rememberedKnocks, knockStillAnswerable, withVisitCancelled, type RememberedKnock } from '../../utils/knock';
import { getCachedNodeProfile, hiddenTabsFor } from '../../utils/node-profile';
import { homeAccount, stillOnPhone, type HomeAccount } from '../../utils/home-account';
import { fabClearanceDp, fabStepsAsideAny, type CardActionsAt } from '../../utils/fab-band';
import { anchorUrl, signedGet, signedPost } from '../../utils/node-post';
import { cachedNodeRole } from '../../utils/node-admin';
import { createConversationApi, fetchYourGroups, getConversations, getMarketplaceTransactions, getMyLinesWaiting, getMyPosts, getUnreadByConversation, groupKeyringFor, isKnownDmConversation, judgeHomeChatDmLines } from '../../utils/db';
import { ChatBody } from '../../components/home/ChatBody';
import { chatCardFor, chatPickList, chatsOnHome, type ChatChoice } from '../../utils/home-chat';
import type { HomeChatOpenDeps } from '../../utils/home-chat-open';
import { composeTargetFor } from '../../utils/compose-options';
import { askedPushOn, inviteAskNoticeHere, learnHomeLines, toolHomeCardType, readToolsSettings, shapeFeaturesOf } from '@beanpool/core';
import { toolOfHomeCard } from '../../tools/index';
import { ToolHomeBody } from '../../tools/frame';
import { YourToolsBody } from '../../components/home/YourToolsBody';
import type { NeedsYouEntry } from '../../utils/needs-you';

/**
 * Home (scratch/global-node/DESIGN-home-dashboard-fable.md, slice H2): the screen the app opens on. A short list of cards
 * answering what needs me, what's alive around me, and what I could do next, each a line or three and one tap into a
 * screen that already exists. The rules are utils/home-cards.ts; the request and the copies are utils/home-store.ts.
 *
 * - **Drawn at once** from the answer the phone kept, then **one signed read** (`GET /api/home`, a 304 when nothing
 *   changed). Read again on returning to Home, on a pull, once after a burst of doorbells that matter to it (3 s), and
 *   every two minutes while it is in front: never a timer per card.
 * - **Nothing here waits on the network or blocks anything** (memory onboarding-no-hard-gates): with no answer yet and
 *   none kept, it says so plainly and the tabs work as ever.
 * - **Tailoring** (scratch/home/CARD-FRAME-DESIGN-fable.md, slice F2): a member's Home is a list of cards they own. Add a
 *   card (the picker) and Arrange at the bottom; each card's "…" (Settings…, Arrange, Remove); kept on the
 *   account (`home.layout` version 2). A card added lands first and is read for once its save is answered (§2.4). A node
 *   from before the frame refuses the new shape: the cards stay on the phone, "not on your account yet", and are sent
 *   again at each landing (§2.3). A member's only: a visitor (a key with no account on the global node, which answers
 *   with its public cards) gets none of it, no hint, and no layout is ever sent for one.
 * - **Arrange** (DESIGN-home-arrange-in-place-fable.md §2.1, §2.4; slice A3): Home itself, not another view. Holding a band,
 *   "…" → Arrange or Arrange › leaves every drawn card full size in its own place; the only changes are a bar at the top,
 *   ↑ ↓ on each band in place of Tune and "…", the cards' insides gone quiet (dimmed, no taps, hidden from TalkBack) and,
 *   under the last card, a strip for the cards with nothing to show (Settings… and Remove, no arrows: they keep their saved
 *   place). Every move is saved as it is made, through `moveCard` among the drawn cards, so Done (in the floating button's
 *   place, or Back) only gives the insides back.
 * - **The drag** (same design §2.2, §2.3; slice A4): hold a card that moves (250 ms in Arrange; the band's 500 ms hold on
 *   Home carries straight on) and it lifts: the list stops scrolling, a light tick, the band follows the finger and the card
 *   is laid out where it would land (`placeLifted`, core), the others sliding to make room. Let go and it is saved once, as
 *   an arrow saves; Back, leaving Home and the app going away put it back. TalkBack never lifts a card: the arrows are its way.
 * - **The one-time reveal** (~300 ms, skipped when the phone asks for less motion) and its one-line hint (§6.2).
 * - **Where only the community's admins invite** (`door: 'admins'`), Grow your community and First steps' invite line are
 *   an owner's or admin's alone (PR #1483 review 4166559683): the role is the header's ten-minute copy
 *   (utils/node-admin.ts `cachedNodeRole`), asked only on such a node.
 * - **Nothing is written for an account that has left the phone** (PR #1483 review 4166559191): each landing and edit
 *   takes the account as it begins (utils/home-account.ts), and what it keeps (the answer, the layout, the stars, the
 *   reveal and hint) is kept only while that account is still the one on the phone.
 * - **"+ ADD POST"** floats as on the Market, and steps aside while a card's buttons, chips or links rest under it.
 * - **The global node** (slice H4): Find your community is a card here (the Market no longer draws it), pinned at the top
 *   and with no "…" for the member's first 30 days; First steps says the global words and the new-account limits; Who
 *   joined is a count; "Near you" lists the nearest first. Only there, the read carries the phone's last known place to
 *   about a kilometre, read only where location is already allowed (Home never asks for it), as the Market's card did;
 *   and only there, the knocks this phone sent are read, for the card's answers and First steps' ask.
 */

type Status = 'loading' | 'ok' | 'offline' | 'members_only' | 'no_community' | 'needs_update';

/** Lines kept as word() in utils/home-cards.ts and core, shown here in the member's language. */
const LINES = {
    hint: HOME_HINT_LINE, saveNotNow: SAVE_SEARCH_NOT_NOW, notOnAccount: NOT_ON_ACCOUNT_LINE,
    skyNoPlace: SKY_NO_PLACE_LINE, tipsAllSeen: TIPS_ALL_SEEN,
};

const REVEAL_MS = 300;
/** A moved card's slide when an arrow swaps it with its neighbour. None with reduced motion. Entering and leaving Arrange have none. */
const SLIDE_MS = 200;
/** How long after a change of layout the cards have settled: what is measured, scrolled to or handed focus waits this much. */
const SETTLE_MS = 50;

/**
 * The account's list is known again: the phone's list is no longer marked as made while it wasn't (pickLayout), and the
 * dates of the edits sent under the mark go with it.
 */
function clearPhoneOnly(mark: { current: string | null }, sent: { current: MarkSent[] }, publicKey: string, url: string, whose: HomeAccount): void {
    if (mark.current === null) return;
    mark.current = null;
    sent.current = [];
    void writePhoneOnlyMark(publicKey, url, null, whose);
}

/** A sheet opened as another closes: iOS can't present one modal while the last is still going (Android can). */
/** core's addCard refusal as Save to Home says it; a refusal it can't meet (unknown, fixed) as Home being full. */
const refusalState = (r: HomeAddRefusal): 'on-home' | 'type-full' | 'home-full' => (r === 'on-home' || r === 'type-full' ? r : 'home-full');
const afterModal = (fn: () => void) => (Platform.OS === 'ios' ? void setTimeout(fn, 350) : fn());

/** The settings sheet's subject: a card about to be added, or one on Home being changed in place. */
/** A card's settings sheet: Add (from the picker, or a search the Market saves, its settings filled in) or Settings…. */
type SettingsFor = { type: string; mode: 'add'; settings?: Record<string, unknown> } | { type: string; mode: 'save'; id: string; settings?: Record<string, unknown> };

/**
 * A town the member typed in "Find your community" (utils/typed-place.ts), which they chose, so it comes first; else the
 * phone's last known place, only where location is already allowed: Home never asks for it. Null otherwise.
 */
async function lastKnownPlace(): Promise<HomePoint | null> {
    const typed = await readTypedPlace();
    if (typed) return { lat: typed.lat, lng: typed.lng };
    try {
        const { status } = await Location.getForegroundPermissionsAsync();
        if (status !== 'granted') return null;
        const last = await Location.getLastKnownPositionAsync();
        return last ? { lat: last.coords.latitude, lng: last.coords.longitude } : null;
    } catch {
        return null;
    }
}

/**
 * Whether the community Home reads is the global node, by what the phone already knows (no request): the answer it kept,
 * or its copy of the node's profile (utils/node-profile.ts, which the tab strip keeps current). A local community is never
 * sent a point: it would change what it answers (a distance on each listing).
 */
async function readsGlobal(url: string, kept: StoredHome | null): Promise<boolean> {
    if (kept?.answer.profile === 'global') return true;
    if (kept) return false;
    return (await getCachedNodeProfile(url).catch(() => null))?.profile === 'global';
}

/** What `cardsToAsk` filters by before the first answer: the global node's profile when the phone knows it is that one, else nothing (every card asked, the answer says which stay). */
const globalAsk = (global: boolean) => (global ? { profile: 'global' as const, features: {} } : undefined);

export default function HomeScreen() {
    const { colors, theme } = useTheme();
    // Whether Home is the screen in front: a named line on a card goes when Home is covered (components/NotifyLine.tsx).
    const inFront = useScreenShowing();
    const { identity } = useIdentity();
    const lookingAround = useLookingAround();
    const { width: winW, height: winH, fontScale } = useWindowDimensions();
    const s = homeStyles(colors);
    const manage = useManageNode();

    // The map's "My deals" (app/(tabs)/map.tsx, left as it is) links to `/` with the deals: passed on to the Market.
    const params = useLocalSearchParams<{ tab?: string; dealsTab?: string; saveSearch?: string; addTool?: string }>();
    useEffect(() => {
        const forward = marketForward(params);
        if (!forward) return;
        router.setParams({ tab: '', dealsTab: '' });
        router.navigate({ pathname: '/(tabs)/market', params: forward });
    }, [params.tab, params.dealsTab]);

    const [url, setUrl] = useState<string | null>(null);
    const [stored, setStored] = useState<StoredHome | null>(null);
    const [status, setStatus] = useState<Status>('loading');
    const [layout, setLayout] = useState<HomeLayout | null>(null);
    const [interests, setInterests] = useState<string[]>([]);
    // The interests card stays while Home is in front once it is up (opened from "Tune", or shown because nothing was
    // starred): the first star must not take away the card the member is picking "a few" on. It goes on leaving Home.
    const [tuneOpen, setTuneOpen] = useState(false);
    const [safetyUp, setSafetyUp] = useState(false);
    const [local, setLocal] = useState<LocalNeeds | null>(null);
    const [menuFor, setMenuFor] = useState<HomeCardInstance | null>(null);
    const [shapeSheetOpen, setShapeSheetOpen] = useState(false);
    // How Beans work (DESIGN-money-words §2.5): opened from the welcome tile's Beans line only.
    const [howBeansOpen, setHowBeansOpen] = useState(false);
    // Arrange (DESIGN-home-arrange-in-place-fable.md): Home itself, its cards carrying their arrows and gone quiet.
    const [arranging, setArranging] = useState(false);
    /** The Home from before a Reset, while its "Home is back to how it started. Undo" line is up (§3); null: no line. */
    const [undoReset, setUndoReset] = useState<{ was: HomeLayout } | null>(null);
    const [addOpen, setAddOpen] = useState(false);
    // "What could you offer?" (slice O2): First steps' Post your first Offer opens it; the community's price guide is read as it opens.
    const [starterOpen, setStarterOpen] = useState(false);
    // The guide as read from this community: another community's is never shown here (the phone can be bound to a new one while Home stays up).
    const [starterGuide, setStarterGuide] = useState<{ url: string | null; items: PricingGuideItem[] } | null>(null);
    // The gift card's band was tapped (DESIGN-credit-unlock-offer-fable.md §2.5): the full card, whatever "Not now" says.
    const [giftExpanded, setGiftExpanded] = useState(false);
    const starterBusy = useRef(false);
    const [settingsFor, setSettingsFor] = useState<SettingsFor | null>(null);
    /** A chat card's settings list (DESIGN-home-chosen-chat-fable.md §2): read once as its sheet opens. */
    const [chatRows, setChatRows] = useState<{ rows: ChatChoice[] | null; failed: boolean }>({ rows: null, failed: false });
    /** A node from before the frame refused the member's cards: they stay on the phone and are sent again (§2.3). */
    const [notOnAccount, setNotOnAccount] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    /** Moves at each of Home's own reads (a return, the app back, the poll, a pull): a card the phone reads itself reads again. */
    const [homeTurn, setHomeTurn] = useState(0);
    const [offlineNote, setOfflineNote] = useState(false);
    const [postPicker, setPostPicker] = useState(false);
    const [pollModal, setPollModal] = useState(false);
    const [eventModal, setEventModal] = useState(false);
    const [hint, setHint] = useState(false);
    // Why a search the Market saved isn't on Home (the same one there, five there, Home full, Home not answered): said,
    // and shown until closed, never a silent no.
    const [saveNote, setSaveNote] = useState<string | null>(null);
    /** The tour ended on this phone (Done or Skip) before the account's answer says so (DESIGN-getting-started-fable.md §2). */
    const [tourOver, setTourOver] = useState(false);
    /** The tour was started again here (Take the tour again) before the account's answer says "open": Welcome is back meanwhile. */
    const [tourOpen, setTourOpen] = useState(false);
    /** A tour part way on this phone, for "Pick up the tour at step n ›". */
    const [tourProgress, setTourProgress] = useState<TourProgress | null>(null);
    /**
     * BeanPool's part of the welcome, once per phone (utils/welcome-part.ts): the community whose Home drew the tile first.
     * `undefined` until read, and no tile meanwhile, so a second community never flashes it.
     */
    const [welcomeMark, setWelcomeMark] = useState<{ pk: string; mark: WelcomePartMark | null } | undefined>(undefined);
    const { run: tourRun } = useTour();
    /** The member's role here, asked only where only admins invite (undefined: not heard, so no invite asked of them). */
    const [role, setRole] = useState<HomeRole>(undefined);
    /** On the global node: the place the last read was measured from (the phone's, where allowed), and this phone's knocks. */
    const [place, setPlace] = useState<HomePoint | null>(null);
    const [knocks, setKnocks] = useState<RememberedKnock[]>([]);
    const knocksRef = useRef<RememberedKnock[]>([]);
    knocksRef.current = knocks;
    /** The Tips card's record for this account (@beanpool/core home-tips.ts); null: not read yet, so no card. */
    const [tips, setTips] = useState<TipsRecord | null>(null);
    const tipsRef = useRef<TipsRecord | null>(null);
    /** First steps' "Hear when someone answers you" from this phone (utils/notification-permission.ts `notifyStep`); null: no such line. */
    const [notify, setNotify] = useState<boolean | null>(null);
    /** One tap on that line, one ask: a second while the phone's pop-up is out does nothing (utils/one-ask.ts). */
    const notifyAsk = useRef(oneAskAtATime()).current;
    /** The phone's own answer at the same reads, for What are you into?'s true note (slice N2b); null: not read yet. */
    const [phone, setPhone] = useState<OsNotificationPermission | null>(null);
    /**
     * Home's once card (slice N1h; DESIGN-notify-and-backup-asks-fable-amend2.md §7), by utils/notification-permission.ts
     * `offerOnceCard`: `up` while it is drawn; `held` while the way-back card waits for the next landing (never both on one
     * landing: the once card goes first, amend1 §4.4). null: not decided on this landing yet, and the way-back card waits for
     * it, so it never shows for a moment and then gives way.
     */
    const [once, setOnce] = useState<{ up: boolean; held: boolean } | null>(null);
    const [onceBusy, setOnceBusy] = useState(false);
    /** Whether the once card may be drawn now: a member's Home with its answer (set where the answer is read, below). */
    const onceMay = useRef(false);
    /** The next decision is a new landing's, the only one that lets the way-back card back. */
    const freshLanding = useRef(true);
    const onceCall = useRef(0);
    const readNotify = useCallback(async () => {
        const call = ++onceCall.current;
        const may = onceMay.current;
        const up = may ? await offerOnceCard() : false;
        if (call === onceCall.current) {
            if (may) {
                const fresh = freshLanding.current;
                freshLanding.current = false;
                setOnce(o => ({ up, held: up || (!fresh && !!o?.held) }));
            } else setOnce(o => (o ? { ...o, up: false } : o));
        }
        const [record, os] = await Promise.all([readNotificationPermissionRecord(), readOsNotificationPermission()]);
        // First steps' line waits while the once card is up (amend1 §4.2), and is back once it is answered or folds.
        setNotify(up ? null : notifyStep(record, os));
        setPhone(os);
        setNotifyLanding(n => n + 1);
    }, []);
    /**
     * Home's card while something of the member's is live (slice N3), in the once card's slot: what is live while it is drawn,
     * with the account it was decided for and the phone's answer then (`phone`), else null. Never with the once card or the
     * way-back card: it is decided only once both have said they are not up.
     */
    const [homeLive, setHomeLive] = useState<{ key: string; at: string | null; live: NotifyLive; phone: OsNotificationPermission | null } | null>(null);
    const [homeBusy, setHomeBusy] = useState(false);
    /**
     * The landing the way-back card last said it settled on (OneWayBackCard `settleFor`, `onSettled`): its newest read finished
     * on that landing's own answer of Home, so whether it is up is known. null: it is reading, or has not said so yet.
     */
    const [wayBackSettledFor, setWayBackSettledFor] = useState<number | null>(null);
    /** Counts the reads above (each landing, each return to the app, each answer): each decides the Home card again. */
    const [notifyLanding, setNotifyLanding] = useState(0);
    // The Home card's two taps: Turn on is the phone's pop-up through the one door (its answer kept there: a pop-up closed
    // with no answer is a "Later"); × puts it away for 30 days. Either way the next read decides it again.
    const homeTurnOn = useCallback(() => {
        setHomeBusy(true);
        void turnOnFromHomeCard(identityRef.current?.publicKey).finally(() => { setHomeBusy(false); void readNotify(); });
    }, [readNotify]);
    const homeAway = useCallback(() => {
        setHomeLive(null);
        void homeCardAway().finally(() => { void readNotify(); });
    }, [readNotify]);
    // The once card's two taps: Turn on is the phone's pop-up through the one door; Later puts it away at once (not a no).
    const onceTurnOn = useCallback(() => {
        setOnceBusy(true);
        void turnOnFromOnceCard(identityRef.current?.publicKey).finally(() => { setOnceBusy(false); void readNotify(); });
    }, [readNotify]);
    const onceLater = useCallback(() => {
        setOnce(o => (o ? { up: false, held: true } : o));
        void onceCardLater().catch(() => undefined).finally(() => { void readNotify(); });
    }, [readNotify]);
    // Read at each landing and on each return to the app (back from the phone's settings after Turn on).
    useFocusEffect(useCallback(() => {
        freshLanding.current = true;
        void readNotify();
        const sub = AppState.addEventListener?.('change', next => { if (next === 'active') void readNotify(); });
        return () => sub?.remove?.();
    }, [readNotify]));
    const roleRef = useRef<HomeRole>(undefined);
    roleRef.current = role;
    // The listing a member came for from a copy on the global community (list on global G4): once its community's yes is
    // joined and the profile step is done, Home opens it after the Bring my listings sheet, never under it.
    const openListingAfterJoin = useCallback(() => {
        void (async () => {
            const route = await takeListingAfterJoin(await anchorUrl().catch(() => null));
            if (route) router.push(route as any);
        })().catch(() => {});
    }, []);

    const currentPins = useCallback((ans: HomeAnswer | null | undefined, at: number = Date.now()) => {
        const hasOpenKnock = knocksRef.current.some(k => !k.cancelledAt && knockStillAnswerable(k, at));
        const hasOpenWatch = (ans?.cards?.find?.watches?.length ?? 0) > 0;
        return pinnedCards(ans, at, { hasOpenKnock, hasOpenWatch });
    }, []);
    // The pins to ask by, with the knocks this phone remembers: a member whose list lacks `find` and whose request waits
    // asks for the card that carries the waiting line, or the node never builds it (Lounge L1, review of #2573).
    const askPins = useCallback((ans: HomeAnswer | null | undefined, at: number = Date.now()) => {
        const hasOpenKnock = knocksRef.current.some(k => !k.cancelledAt && knockStillAnswerable(k, at));
        return askPinned(ans, at, { hasOpenKnock });
    }, []);

    const identityRef = useRef(identity);
    identityRef.current = identity;
    const storedRef = useRef<StoredHome | null>(null);
    /** The role read the last answer sent for (`refresh`), so a landing ends with it (`readLanding`). */
    const roleRead = useRef<Promise<unknown>>(Promise.resolve());
    const phoneLayout = useRef<HomeLayout | null>(null);
    // The account and community (`key|url`) whose node refused the phone's list as a shape it doesn't know yet (a node from
    // before the frame): the list is sent again once per landing, never at a poll, a bell, a pull or an add's own read.
    const refusedShape = useRef<string | null>(null);
    // The phone's list was made while the account's was unknown (an empty version-1 list, as a standby from before the
    // frame answers): that list's date, so the account's real list wins over it once it answers (pickLayout).
    // Accepted (review of #1699 confirmation, finding 2, P2c): a member whose real list is an empty version 1 (a way-back
    // dismissal or a Reset on an older app) and who edits offline is marked too, so another device's version-2 list saved
    // after that empty list wins over this phone's later edit. The phone can't tell a standby's empty list from a real
    // one, it is rare (no copy here, an offline first edit, another device's save meanwhile), and one edit is lost either
    // way: the other device's, were this phone's sent instead.
    const phoneOver = useRef<string | null>(null);
    // While marked: the edits the phone sent (each its date and its list's print). A version-2 answer that is one of them is
    // the phone's own save, not the account's real list (utils/home-cards.ts ownMarkedSave; review of #1701 confirmation,
    // finding 2; review of #1715, finding 1). Kept with the mark.
    const phoneSent = useRef<MarkSent[]>([]);
    const layoutRef = useRef<HomeLayout | null>(null);
    // A Home never saved, once the tour has ended (Skip or Done, here or on another device): the starter set, edited as any
    // saved Home is. Before the tour ends it is Getting started alone, core's default (DESIGN-getting-started-fable.md §1).
    const shown: HomeLayout | null = shownLayout(stored?.answer, layout, { tourOver });
    layoutRef.current = shown;
    const focused = useRef(false);
    // The requests whose Cancel worked during this visit to Home (the tab in front). The phone's memory has them cancelled, so
    // every read of the knocks leaves them out; they are put back into the list until Home loses focus, so the card keeps its
    // "You cancelled your request…" line and Find its pin for the visit (LG-L1-W).
    const visitCancelled = useRef<RememberedKnock[]>([]);
    const dropKnocks = useCallback((gone: readonly RememberedKnock[]) => {
        if (gone.length) setKnocks(was => was.filter(k => !gone.some(g => g.url === k.url && g.sentAt === k.sentAt)));
    }, []);
    const onKnockCancelled = useCallback((k: RememberedKnock) => {
        // A Cancel that finished after Home lost focus has no visit left to keep its line for.
        if (focused.current) visitCancelled.current = [...visitCancelled.current, k];
        else dropKnocks([k]);
    }, [dropKnocks]);
    const scrollRef = useRef<ScrollView>(null);
    const cardY = useRef(new Map<string, number>());
    // Each card wrapper's height, for where a carried card lands (the drag, slice A4).
    const cardH = useRef(new Map<string, number>());
    const rootRef = useRef<View>(null);
    // Puts a carried card back and saves nothing; true when one was lifted. Set where the drag is made, below.
    const dragCancel = useRef<() => boolean>(() => false);
    const menuRefs = useRef(new Map<string, React.RefObject<View | null>>());
    const menuRef = (id: string) => {
        let r = menuRefs.current.get(id);
        if (!r) { r = React.createRef<View | null>(); menuRefs.current.set(id, r); }
        return r;
    };
    useTabRetapScrollTop(scrollRef);

    // ── Arrange: entering, moving, Done ──
    // The cards' tops are inside the list, which starts under the banners: this is where it starts.
    const listY = useRef(0);
    // The card Arrange was entered from, whose "…" takes focus back at Done (Arrange › when there is none).
    const arrangeFrom = useRef<string | null>(null);
    const arrangeLink = useRef<View | null>(null);
    const arrowRefs = useRef(new Map<string, React.RefObject<View | null>>());
    const arrowRef = (key: string) => {
        let r = arrowRefs.current.get(key);
        if (!r) { r = React.createRef<View | null>(); arrowRefs.current.set(key, r); }
        return r;
    };
    const slideMotion = useRef(false);
    useEffect(() => { void AccessibilityInfo.isReduceMotionEnabled().then(calm => { slideMotion.current = !calm; }).catch(() => {}); }, []);
    const slide = useCallback(() => {
        if (slideMotion.current) LayoutAnimation.configureNext(LayoutAnimation.create(SLIDE_MS, 'easeInEaseOut', 'opacity'));
    }, []);
    // Arrange is Home itself (§2.1): the bar goes in above the cards, which move down by its height and nothing else. Set when
    // Arrange opens; the bar's first measure then moves the view down with them, so the card the member was looking at stays
    // where it was on the screen (and is never pushed off the bottom of it).
    const keepPlace = useRef(false);
    /**
     * The way-back card as Arrange opens (review of #3343): it has no band on Home and gets one in Arrange, so it is taller there.
     * Where it stood: above the top of the screen (`aboveTop`), above the card Arrange opened from (`aboveFrom`: the card a hold
     * carries on). The band's first measure moves the view down by what it adds when the card stood above the place kept. Null:
     * no way-back card drawn as Arrange opened, or its band already measured.
     */
    const wayBackKeep = useRef<{ aboveTop: boolean; aboveFrom: boolean } | null>(null);
    /** The way-back card's id while it is drawn (it decides whether it is up), set at each render. */
    const wayBackId = useRef<string | null>(null);
    /** The scroll last asked for while Arrange opens or closes, until the list says where it is (onScroll). */
    const askedY = useRef<number | null>(null);
    /** Moves the view by `dp` with what came or went above the place kept: from the last move asked for, if the list has not yet said. */
    const moveView = useCallback((dp: number) => {
        if (!dp) return;
        const y = Math.max(0, (askedY.current ?? scrollY.current) + dp);
        askedY.current = y;
        scrollRef.current?.scrollTo({ y, animated: false });
    }, []);
    const startArrange = useCallback((from?: string) => {
        arrangeFrom.current = from ?? null;
        keepPlace.current = true;
        askedY.current = null;
        const wb = wayBackId.current;
        const wbY = wb ? cardY.current.get(wb) : undefined;
        const fromY = from ? cardY.current.get(from) : undefined;
        wayBackKeep.current = wb && wbY !== undefined
            ? { aboveTop: listY.current + wbY < scrollY.current, aboveFrom: fromY !== undefined && wbY < fromY }
            : null;
        setArranging(true);
        AccessibilityInfo.announceForAccessibility(t(ARRANGE_WORDS.openedDrag));
    }, []);
    const endArrange = useCallback(() => {
        const id = arrangeFrom.current;
        keepPlace.current = false;
        setArranging(false);
        setUndoReset(null);
        // After the insides come back: TalkBack lands on what opened Arrange rather than the top of the screen.
        setTimeout(() => {
            const target = (id ? menuRefs.current.get(id)?.current : null) ?? arrangeLink.current;
            if (target) AccessibilityInfo.sendAccessibilityEvent?.(target, 'focus');
        }, SETTLE_MS);
    }, []);
    useEffect(() => {
        if (!arranging) return;
        // Android's Back is Done too; with a card carried, Back puts it back first and saves nothing.
        const sub = BackHandler.addEventListener('hardwareBackPress', () => { if (!dragCancel.current()) endArrange(); return true; });
        return () => sub.remove();
    }, [arranging, endArrange]);

    // ── The floating button's band ──
    const scrollY = useRef(0);
    const regions = useRef(new Map<string, CardActionsAt>());
    const [fabAside, setFabAside] = useState(false);
    const [bandVersion, setBandVersion] = useState(0);
    // Where this screen ends in window coordinates (the tab bar sits under it): the button floats 32dp above THIS edge, and
    // the actions are measured in window coordinates, so the band is measured from it too. The window's height until measured.
    const sceneBottom = useRef<number | null>(null);
    const updateFab = useCallback(() => {
        const aside = fabStepsAsideAny(regions.current.values(), scrollY.current, sceneBottom.current ?? winH);
        setFabAside(prev => (prev === aside ? prev : aside));
    }, [winH]);
    const measureScene = useCallback(() => {
        rootRef.current?.measureInWindow?.((_x, y, _w, h) => {
            if (h > 0 && sceneBottom.current !== y + h) { sceneBottom.current = y + h; updateFab(); }
        });
    }, [updateFab]);
    useEffect(() => { updateFab(); }, [updateFab]);
    const band: FabBand = useMemo(() => ({
        report: (key, at) => {
            if (at) regions.current.set(key, { ...at, scrollY: scrollY.current });
            else regions.current.delete(key);
            updateFab();
        },
        version: bandVersion,
    }), [bandVersion, updateFab]);
    const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
        scrollY.current = e.nativeEvent.contentOffset.y;
        askedY.current = null;
        updateFab();
    }, [updateFab]);
    // Arrange keeps the member's place (§2.1; review of #3343). What it puts above the cards is the bar (above the list) and
    // the way-back card's band (inside its own frame); the once card stays, quiet, and the way-back card stays held while the
    // once card holds it, so nothing else comes or goes. Opening, the view moves down by each that lands above the place kept;
    // leaving, up by each that goes. The place kept: the top of the screen, or the card a hold on Home carries on.
    // The bar's height with its gap, once, when Arrange opens (startArrange): a view scrolled down moves down with the cards.
    // A card the hold on Home lifted stays under the finger even from the top of the list: the view moves with it.
    const carrying = useRef(false);
    /** The bar's height as last measured, and the way-back card's band's addition: what goes from above the cards at the end. */
    const barDp = useRef(0);
    const wayBackBandDp = useRef(0);
    const onArrangeBar = useCallback((dp: number) => {
        barDp.current = dp;
        if (!keepPlace.current) return;
        keepPlace.current = false;
        // `scrollY` is left to onScroll: where the list can't scroll that far, it says where the list really is.
        if (scrollY.current > 0 || carrying.current) moveView(dp);
    }, [moveView]);
    // The band sits in the card's frame over its top padding (`marginTop: -HOME_CARD_PADDING_DP`): the card grows by the rest.
    const onWayBackBand = useCallback((height: number) => {
        const dp = Math.max(0, height - HOME_CARD_PADDING_DP);
        wayBackBandDp.current = dp;
        const keep = wayBackKeep.current;
        if (!keep) return;
        wayBackKeep.current = null;
        if (carrying.current ? keep.aboveFrom : keep.aboveTop) moveView(dp);
    }, [moveView]);

    // ── The reveal and the hint (§6.2): once per account, never again ──
    const reveal = useRef(new Animated.Value(1)).current;
    const revealChecked = useRef<string | null>(null);
    const maybeReveal = useCallback(async (whose: HomeAccount) => {
        if (revealChecked.current === whose.publicKey) return;
        revealChecked.current = whose.publicKey;
        if (await seenOnce(whose.publicKey, 'reveal')) return;
        if (!stillOnPhone(whose)) return;
        void markSeenOnce(whose, 'reveal');
        // Welcome says where Add a card and Arrange are: while it is up the hint waits (it shows after a Not now, never after Done).
        const ans = storedRef.current?.answer;
        const startUp = !!ans && welcomeUp(ans);
        if (!startUp && !(await seenOnce(whose.publicKey, 'hint')) && stillOnPhone(whose)) {
            setHint(true);
            void markSeenOnce(whose, 'hint');
        }
        const calm = await AccessibilityInfo.isReduceMotionEnabled().catch(() => true);
        if (calm) return;
        reveal.setValue(0);
        Animated.timing(reveal, { toValue: 1, duration: REVEAL_MS, useNativeDriver: true }).start(() => setBandVersion(v => v + 1));
    }, [reveal]);

    // ── The phone's own Needs you lines: its database, no request ──
    const readLocal = useCallback(async (me: string) => {
        const settle = <T,>(p: Promise<T>) => p.catch(() => null);
        const [transactions, conversations] = await Promise.all([
            settle(getMarketplaceTransactions(me)),
            settle(getUnreadByConversation(me)),
        ]);
        setLocal(localNeeds(me, Date.now(), transactions, conversations));
    }, []);

    // ── The layout: the phone's copy at once, the account's once it is saved ──
    const pushLayout = useCallback(async (next: HomeLayout, whose: HomeAccount) => {
        const id = identityRef.current;
        const u = storedRef.current?.url ?? url;
        if (!id || !u || id.publicKey !== whose.publicKey || !stillOnPhone(whose)) return;
        if (phoneOver.current !== null) {
            phoneSent.current = rememberMarkSent(phoneSent.current, next);
            void writePhoneOnlySent(id.publicKey, u, phoneSent.current, whose);
        }
        const saved = await saveHomePreferences(u, id, { layout: next });
        // The account left the phone while the save was out: nothing of it is drawn or kept.
        if (!stillOnPhone(whose)) return;
        const answered = storedRef.current?.answer;
        if (saved === SAVE_SHAPE_REFUSED && (!answered?.layout || answered.layoutV1)) {
            // A node from before the frame (its Home answer is version 1): the cards stay on the phone and are sent again at
            // each landing, never thrown away (CARD-FRAME §2.3).
            refusedShape.current = `${id.publicKey}|${u}`;
            setNotOnAccount(true);
            return;
        }
        if (saved === SAVE_REFUSED || saved === SAVE_SHAPE_REFUSED) {
            // The node won't keep it: the account's copy stands, and the phone's is never sent again by itself.
            const account = storedRef.current?.answer.layout ?? null;
            phoneLayout.current = account;
            setLayout(account);
            clearPhoneOnly(phoneOver, phoneSent, id.publicKey, u, whose);
            await yieldPhoneLayout(id.publicKey, u, account, whose);
            return;
        }
        if (saved) {
            refusedShape.current = null;
            clearPhoneOnly(phoneOver, phoneSent, id.publicKey, u, whose);
            setNotOnAccount(false);
        }
        // The node keeps the newer layout (another phone's, the web app's): that one, then.
        if (saved?.layout && (saved.layout.updatedAt ?? '') > (next.updatedAt ?? '')) {
            phoneLayout.current = saved.layout;
            setLayout(saved.layout);
            await writePhoneLayout(id.publicKey, u, saved.layout, whose);
        } else if (saved?.layout && phoneLayout.current === next && saved.layout.updatedAt !== next.updatedAt && sameList(saved.layout, next)) {
            // This save, dated earlier by the node (a clock ahead of the node's is held to its now): that date is the phone's
            // copy's too, so no read takes the copy as newer and sends it again (review of #1715, note 1).
            phoneLayout.current = saved.layout;
            setLayout(saved.layout);
            await writePhoneLayout(id.publicKey, u, saved.layout, whose);
        }
    }, [url]);

    // ── Tips (scratch/home/TIPS-DESIGN-fable.md): the record is the phone's, per account ──
    const keepTips = useCallback((whose: HomeAccount, next: TipsRecord) => {
        if (!stillOnPhone(whose)) return;
        tipsRef.current = next;
        setTips(next);
        void writeTips(whose, next);
    }, []);
    // A return to Home's once-a-day advance, from the answer in hand (the kept one counts: tips work with no connection): a
    // tip first shown on an earlier day is marked seen and the next one drawn. With no answer in hand, the record as it is,
    // so the card can be drawn when one comes; it moves on the next return. Only a return lands (PR #1694 review 1).
    const landTips = useCallback(async (whose: HomeAccount) => {
        const record = await readTips(whose.publicKey);
        if (!stillOnPhone(whose) || identityRef.current?.publicKey !== whose.publicKey) return;
        const ans = storedRef.current?.answer;
        const next = ans?.me ? tipOnLanding(record, tipsFor(ans, roleRef.current), localDay()).record : record;
        if (next === record) { tipsRef.current = record; setTips(record); } else keepTips(whose, next);
    }, [keepTips]);

    // ── Home for a visitor with no account, looking around (slice S12, utils/look-around.ts) ──
    // The node's visitors' cards, read unsigned (home-store.ts readVisitorHome) and kept nowhere: drawn in the default
    // order, as a guest's are, with nothing tailored, saved or sent. An account arriving meanwhile reads its own instead.
    const refreshAsVisitor = useCallback(async (why: 'focus' | 'pull' | 'bell' | 'poll' | 'layout' | 'again') => {
        // Not looking around (an account still loading, say): nothing is asked, as before.
        if (!(await lookingAroundHere())) return;
        const raw = await anchorUrl().catch(() => null);
        if (identityRef.current) return;
        if (!raw) { setStatus('no_community'); return; }
        const u = raw.replace(/\/+$/, '');
        setUrl(u);
        const held = storedRef.current?.url === u ? storedRef.current : null;
        const global = await readsGlobal(u, held);
        const asked = cardsToAsk(pickLayout(held?.answer.layout ?? null, null, held?.answer.layoutV1, null).layout, askPinned(held?.answer, Date.now()), held?.answer ?? globalAsk(global));
        const point = global ? await lastKnownPlace() : null;
        const read = await readVisitorHome(u, asked, { point });
        if (identityRef.current) return;
        setPlace(was => (was?.lat === point?.lat && was?.lng === point?.lng ? was : point));
        if (read.kind === 'answer') {
            storedRef.current = read.stored;
            setStored(read.stored);
            setLayout(null);
            setStatus('ok');
            setOfflineNote(false);
            if (why === 'pull') AccessibilityInfo.announceForAccessibility(t('Home updated'));
        } else if (read.kind === 'members_only') {
            setStatus('members_only');
        } else if (read.kind === 'needs_update') {
            setStatus('needs_update');
            storedRef.current = null;
            setStored(null);
            setOfflineNote(false);
        } else {
            setStatus(held ? 'ok' : 'offline');
            setOfflineNote(!!held);
            if (why === 'pull') AccessibilityInfo.announceForAccessibility(t("Couldn't reach your community; showing what we had"));
        }
    }, []);

    // ── Reading Home ──
    // `focus` is a return to Home (the tab, the app coming back, another account): the only read that moves the Tips card.
    // `again` is a read while Home stays in front after the member's own step there (a notice opened, a poll or event made,
    // an edit made while the phone's list is the phone's only).
    const refresh = useCallback(async (why: 'focus' | 'pull' | 'bell' | 'poll' | 'layout' | 'again') => {
        // The cards the phone reads itself (the Forum card) read again with Home's own reads: a return, the poll, a pull.
        if (why === 'focus' || why === 'poll' || why === 'pull') setHomeTurn((n) => n + 1);
        const id = identityRef.current;
        if (!id) { await refreshAsVisitor(why); return; }
        const whose = homeAccount(id.publicKey);
        const raw = await anchorUrl().catch(() => null);
        if (!raw) { setStatus('no_community'); return; }
        const u = raw.replace(/\/+$/, '');
        void readLocal(id.publicKey);
        let cached = storedRef.current;
        if (!cached || cached.url !== u || cached.publicKey !== id.publicKey) {
            // Another community or account than the one drawn: its own copies, drawn before the network answers.
            const [copy, mine, over, sent, phoneStars] = await Promise.all([
                readStoredHome(id.publicKey, u), readPhoneLayout(id.publicKey, u), readPhoneOnlyMark(id.publicKey, u), readPhoneOnlySent(id.publicKey, u),
                readPhoneInterests(),
            ]);
            cached = copy;
            storedRef.current = copy;
            phoneLayout.current = mine;
            phoneOver.current = mine ? over : null;
            phoneSent.current = phoneOver.current !== null ? sent : [];
            setUrl(u);
            setRole(undefined);
            setPlace(null);
            visitCancelled.current = [];
            setKnocks([]);
            setStored(copy);
            setLayout(canTailor(copy?.answer) ? pickLayout(copy!.answer.layout, mine, copy!.answer.layoutV1, phoneOver.current).layout : null);
            setNotOnAccount(false);
            setInterests(effectiveInterests(copy?.answer.me?.interests, phoneStars));
            setStatus(copy ? 'ok' : 'loading');
        }
        // The Tips card lands on this return from the answer in hand, before the network is asked: never on what a read
        // brings later (a 304 or no answer changes nothing, and nothing moves while Home is in front). With none in hand
        // (the first landing), from what this read brings, at its end.
        const tipsLandNow = why === 'focus' && !!cached?.answer.me;
        if (tipsLandNow) void landTips(whose);
        // The global node only: "near you" from where the phone is (where location is already allowed).
        const global = await readsGlobal(u, cached);
        // With no answer in hand, a node the phone already knows is the global one is asked none of the default list's cards
        // it never shows (Your Beans, Your deals, Decide: DESIGN-home-default-fable.md §2.9, `globalAsk`).
        const asked = cardsToAsk(pickLayout(cached?.answer.layout ?? null, phoneLayout.current, cached?.answer.layoutV1, phoneOver.current).layout, askPins(cached?.answer), cached?.answer ?? globalAsk(global));
        const point = global ? await lastKnownPlace() : null;
        if (identityRef.current?.publicKey !== id.publicKey || !stillOnPhone(whose)) return;
        setPlace(was => (was?.lat === point?.lat && was?.lng === point?.lng ? was : point));
        const read = await loadHome(u, id, asked, cached, { whose, point });
        // Another account on the screen, or this one gone from the phone while the read was out (Sign Out, Replace).
        if (identityRef.current?.publicKey !== id.publicKey || read.kind === 'left' || !stillOnPhone(whose)) return;
        if (read.kind === 'answer') {
            storedRef.current = read.stored;
            setStored(read.stored);
            setStatus('ok');
            setOfflineNote(false);
            // A visitor keeps no Home here: drawn in the default order, and nothing is sent.
            const member = canTailor(read.stored.answer);
            const answered = read.stored.answer;
            if (member && phoneOver.current !== null && ownMarkedSave(answered.layout, answered.layoutV1, phoneSent.current)) {
                // The phone's own marked save, read back (this read overtook the save's answer): the account's list is known
                // and is the phone's, so the mark goes and the dates decide (a newer edit made since wins and is sent).
                clearPhoneOnly(phoneOver, phoneSent, id.publicKey, u, whose);
            }
            const pick = member ? pickLayout(answered.layout, phoneLayout.current, answered.layoutV1, phoneOver.current) : { layout: null, push: false };
            if (member && answered.layout && !answered.layoutV1) {
                // A version-2 answer: this node keeps the new shape now (it was updated), so nothing waits on it: the list
                // goes by its date at any read again, and Arrange stops saying the server needs an update, even when
                // another device's newer list wins and nothing is sent (review of #1699 confirmation, note 1).
                refusedShape.current = null;
                setNotOnAccount(false);
            }
            if (member && !pick.push && !answered.layoutV1 && phoneOver.current !== null) {
                // The account's real list is back (a version-2 answer at or after the unknown one): it stands, and the
                // phone's list made meanwhile goes (its copy is replaced below). Nothing of it is sent.
                clearPhoneOnly(phoneOver, phoneSent, id.publicKey, u, whose);
            }
            setLayout(pick.layout);
            // The phone's newer list is sent, but one the node refused as a shape it doesn't know yet only at a landing
            // (CARD-FRAME §2.3: "sent again each time you open Home").
            const resend = why === 'focus' || refusedShape.current !== `${id.publicKey}|${u}`;
            const saving = pick.push && pick.layout && resend ? pushLayout(pick.layout, whose) : null;
            // The account's list asks for cards this read didn't (a first landing on this phone, or another device's edit):
            // one more read for them, never more (a `layout` read doesn't ask again). It follows the save's answer, so it
            // never sends the list a second time while the first is out.
            const wanted = cardsToAsk(pick.layout, askPins(answered), answered);
            if (member && why !== 'layout' && wanted.some(c => !asked.includes(c))) void (saving ?? Promise.resolve()).then(() => refreshRef.current('layout'));
            if (!pick.push && pick.layout && !answered.layoutV1) {
                // A version-1 copy is drawn and never kept as the phone's: it is not written until the member edits (§2.6),
                // and it must never stand in for the phone's own version 2 (review of #1697, note b).
                phoneLayout.current = pick.layout;
                void writePhoneLayout(id.publicKey, u, pick.layout, whose);
            }
            // Tips land with the other cards, not after the interests save below (up to 15 s on a first landing).
            if (why === 'focus' && !tipsLandNow) void landTips(whose);
            if (read.stored.answer.me) {
                // A star tapped while the node answered is newer than the answer's interests. Judged by when the read was
                // sent, not by this landing: one that joined a read already out gets that read's mark (home-store.ts).
                const drawn = await reconcileInterests(u, id, read.stored.answer.me.interests, read.since);
                if (stillOnPhone(whose)) setInterests(drawn);
            }
            if (member) void maybeReveal(whose);
            if (member && read.stored.answer.features.door === 'admins') {
                // Kept for the landing (`readLanding`): a role is something to lose, for the way-back card's schedule.
                roleRead.current = cachedNodeRole(u, id).then(r => { if (stillOnPhone(whose) && identityRef.current?.publicKey === id.publicKey) setRole(r.role); }).catch(() => undefined);
            }
            // The knocks this phone sent, on the global node (where a member asks a local community to let them in).
            if (member && read.stored.answer.profile === 'global') {
                void rememberedKnocks(id.publicKey).catch(() => [] as RememberedKnock[]).then(remembered => {
                    if (!stillOnPhone(whose) || identityRef.current?.publicKey !== id.publicKey) return;
                    const list = withVisitCancelled(remembered, visitCancelled.current);
                    knocksRef.current = list;
                    setKnocks(list);
                    // This read asked before the knocks were known: a request that waits pins Find, and a list without it
                    // never asked for it, so the card that carries the waiting line is asked for now, once (not from a
                    // `layout` read, which has the knocks already).
                    if (why !== 'layout' && cardsToAsk(pick.layout, askPins(answered), answered).some(c => !asked.includes(c))) void refreshRef.current('layout');
                });
            }
            if (why === 'pull') AccessibilityInfo.announceForAccessibility(t('Home updated'));
        } else if (read.kind === 'members_only') {
            setStatus('members_only');
        } else if (read.kind === 'needs_update') {
            setStatus('needs_update');
            storedRef.current = null;
            setStored(null);
            setOfflineNote(false);
            if (why === 'pull') AccessibilityInfo.announceForAccessibility(t("This community's server needs an update before Home works. Market and Chat still work."));
        } else {
            setStatus(storedRef.current ? 'ok' : 'offline');
            setOfflineNote(!!storedRef.current);
            if (why === 'pull') AccessibilityInfo.announceForAccessibility(t("Couldn't reach your community; showing what we had"));
        }
        // No answer this time (offline, members only, needs an update): land from what the phone holds.
        if (why === 'focus' && !tipsLandNow && read.kind !== 'answer') await landTips(whose);
    }, [readLocal, pushLayout, maybeReveal, landTips, refreshAsVisitor, askPins]);

    const refreshRef = useRef(refresh);
    refreshRef.current = refresh;

    /**
     * A landing: Home in front again, the app back while it is, another account. Each counts once (`landing`), and its own
     * read of Home ends at `answeredLanding === landing`: the node's answer drawn (or none to be had) with the role it sends
     * for. Home's notifications card is decided only then (slice N3, review of #3348): never on the answer kept from before,
     * which the way-back card's schedule may read otherwise (first Beans, a new deal or role while away).
     */
    const landingRef = useRef(0);
    const [landing, setLanding] = useState(0);
    const [answeredLanding, setAnsweredLanding] = useState(-1);
    const readLanding = useCallback(() => {
        const seq = ++landingRef.current;
        setLanding(seq);
        void refreshRef.current('focus').then(() => roleRead.current).catch(() => undefined)
            .finally(() => { if (seq === landingRef.current) setAnsweredLanding(seq); });
    }, []);
    const answerFresh = answeredLanding === landing;

    /** Home is the screen shown (not covered by another one): the Find card asks its communities nothing while it is not. */
    const [homeShown, setHomeShown] = useState(true);

    // On landing and on returning to Home; the two-minute backstop while Home is in front and the app is open.
    useFocusEffect(useCallback(() => {
        focused.current = true;
        setHomeShown(true);
        readLanding();
        const poll = setInterval(() => { if (AppState.currentState === 'active') void refreshRef.current('poll'); }, HOME_SAFETY_POLL_MS);
        return () => {
            focused.current = false;
            setHomeShown(false);
            clearInterval(poll);
            setTuneOpen(false);
            // Leaving Home ends Arrange: every move is saved already, and a card being carried is put back.
            dragCancel.current();
            setArranging(false);
            // Home lost focus: the visit's cancelled requests (and their lines) go; the next visit reads the phone's memory.
            const gone = visitCancelled.current;
            visitCancelled.current = [];
            dropKnocks(gone);
        };
    }, [dropKnocks, readLanding]));

    // The app coming back while Home is in front, and the doorbells that matter to Home (one read after a burst): its
    // member's own group invitations among them, which Needs you lists. A bell that reached every phone near it at once
    // (a listing by someone else) is read after this device's own random 3 to 15 s; one about the member, 3 s after.
    const meRef = useRef(identity?.publicKey);
    meRef.current = identity?.publicKey;
    useEffect(() => {
        const bell = createDoorbellDebounce(() => {
            if (focused.current && AppState.currentState === 'active') void refreshRef.current('bell');
        }, HOME_DOORBELL_SETTLE_MS, undefined, data => isHomeDoorbellFor(data, meRef.current), homeCrowdFor(() => meRef.current));
        const ws = DeviceEventEmitter.addListener('ws_activity', (data: unknown) => { if (focused.current) bell.ring(data); });
        const app = AppState.addEventListener('change', st => {
            if (st === 'active' && focused.current) readLanding();
            // The app going to the background puts a carried card back, nothing saved (the drag).
            if (st !== 'active') dragCancel.current();
        });
        return () => { bell.cancel(); ws.remove(); app.remove(); };
    }, []);

    // Another account on the phone (or the account loading after the screen did) starts from nothing, and reads its own
    // Home at once when Home is in front.
    const shownFor = useRef(identity?.publicKey);
    useEffect(() => {
        if (shownFor.current === identity?.publicKey) return;
        shownFor.current = identity?.publicKey;
        storedRef.current = null;
        phoneLayout.current = null;
        phoneOver.current = null;
        phoneSent.current = [];
        setStored(null);
        setLayout(null);
        setNotOnAccount(false);
        setArranging(false);
        setRole(undefined);
        setPlace(null);
        visitCancelled.current = [];
        setKnocks([]);
        tipsRef.current = null;
        setTips(null);
        setStatus('loading');
        if (focused.current) readLanding();
    }, [identity?.publicKey, readLanding]);

    const onPull = useCallback(async () => {
        setRefreshing(true);
        try { await refresh('pull'); } finally { setRefreshing(false); }
    }, [refresh]);

    // ── Tips: Next and Don't show ──
    const onTipNext = useCallback(() => {
        const id = identityRef.current;
        const ans = storedRef.current?.answer;
        if (!id || !ans || !tipsRef.current) return;
        const step = nextTip(tipsRef.current, tipsFor(ans, role), localDay());
        keepTips(homeAccount(id.publicKey), step.record);
        AccessibilityInfo.announceForAccessibility(step.view ? tipText(step.view.tip, true) : t('That was the last tip. Add a card brings them back.'));
    }, [role, keepTips]);

    // ── The member's edits ──
    // `reread`: a card's settings changed or a card was added, so Home is read again, but only once the save is answered:
    // the node builds an instance from the settings it keeps, and a read sent before them answers no body (CARD-FRAME
    // §2.4). A move or a remove reads nothing.
    const changeLayout = useCallback((next: HomeLayout | null, opts: { reread?: boolean } = {}) => {
        const id = identityRef.current;
        if (!next || !id || !url || !canTailor(storedRef.current?.answer)) return;
        const before = layoutRef.current;
        const whose = homeAccount(id.publicKey);
        const answered = storedRef.current?.answer;
        if (phoneOver.current === null && !phoneLayout.current && answered?.layoutV1?.empty) {
            // Made while the account's list is unknown: the phone's only, until the account's real list answers.
            phoneOver.current = answered.layout?.updatedAt ?? '';
            phoneSent.current = [];
            void writePhoneOnlyMark(id.publicKey, url, phoneOver.current, whose);
        }
        phoneLayout.current = next;
        layoutRef.current = next;
        setLayout(next);
        void writePhoneLayout(id.publicKey, url, next, whose);
        if (phoneOver.current !== null) {
            // The phone's only: never sent by itself, as the account's real list may be back (the primary after a standby).
            // A read decides: it reads first, then sends the edit only if it still stands (review of #1699 confirmation,
            // finding 1). An `again` read, so the account's list, if it wins, gets one more read for the cards it names.
            void refreshRef.current('again');
            return;
        }
        const saving = pushLayout(next, whose);
        const pins = askPins(answered);
        const asksMore = cardsToAsk(next, pins, answered).some(c => !cardsToAsk(before, pins, answered).includes(c));
        if (asksMore || opts.reread) void saving.then(() => refreshRef.current('layout'));
    }, [url, pushLayout, askPins]);
    // "Don't show tips again", and Remove on Tips: the record says so and the card leaves the list, so the member's other
    // devices follow.
    const onTipsDontShow = useCallback(() => {
        const id = identityRef.current;
        if (!id) return;
        keepTips(homeAccount(id.publicKey), dismissTips(tipsRef.current ?? emptyTipsRecord(), new Date().toISOString()));
        setHint(false);
        changeLayout(removeCard(layoutRef.current, 'tips', Date.now(), currentPins(storedRef.current?.answer)));
        AccessibilityInfo.announceForAccessibility(removedLine(cardName('tips')));
    }, [keepTips, changeLayout, currentPins]);
    // Tips added from the picker, or Reset to defaults while they were off: the tips start over from the first one.
    const onTipsOn = useCallback(() => {
        const id = identityRef.current;
        const ans = storedRef.current?.answer;
        if (id) keepTips(homeAccount(id.publicKey), restartTips(ans ? tipsFor(ans, roleRef.current) : [], localDay()));
    }, [keepTips]);

    // A chat card's lines open on this phone through db.ts's own doors, never fetched (utils/home-chat-open.ts).
    // Looked up when a chat card opens its lines, not as Home draws. `knownDm`: the DM guard, so a pick the node rewrote as
    // another kind on a chat this phone knows as a DM is no answer (the opener fails closed when it throws).
    const chatOpenDeps = useMemo<HomeChatOpenDeps>(() => ({
        judgeDm: (id, lines) => judgeHomeChatDmLines(id, lines), keyring: id => groupKeyringFor(id), knownDm: id => isKnownDmConversation(id),
    }), []);
    // The chat card's settings list: the member's group-like chats (one signed read) and the phone's own DMs, once per opening.
    useEffect(() => {
        if (settingsFor?.type !== 'chat') return;
        let live = true;
        setChatRows({ rows: null, failed: false });
        const me = identityRef.current?.publicKey;
        void (async () => {
            const [groups, dms] = await Promise.all([
                fetchYourGroups().then(r => r.items).catch(() => null),
                me ? getConversations(me).catch(() => null) : Promise.resolve([]),
            ]);
            // getConversations' own rows, unchanged (home-chat.ts PhoneChatRow); a read that failed: "Couldn't load your chats."
            if (live) setChatRows(chatPickList(groups, dms));
        })();
        return () => { live = false; };
    }, [settingsFor]);

    // ── Adding, removing, and a card's settings (CARD-FRAME §1.3) ──
    // The search the Market sent that this screen has taken (or null), so a param that outlives its read opens nothing twice.
    const savedFromMarket = useRef<string | null>(null);
    // Said and shown when a search the Market saved can't go on Home.
    const noteSaveSearch = useCallback((state: ReturnType<typeof saveSearchState> | 'not-now', settings?: Record<string, unknown>) => {
        const words = typeof settings?.q === 'string' ? settings.q : '';
        const line = state === 'not-now' ? t(LINES.saveNotNow) : saveSearchLine(state, words);
        if (!line) return;
        setSaveNote(line);
        AccessibilityInfo.announceForAccessibility(line);
    }, []);
    const addNow = useCallback((type: string, settings?: Record<string, unknown>) => {
        const ans = storedRef.current?.answer;
        const added = addCard(layoutRef.current, type, Date.now(), { settings, pinned: currentPins(ans) });
        setAddOpen(false);
        setSettingsFor(null);
        if (!added.ok) {
            // The picker offers no Add it would refuse, but a search saved from the Market can meet a Home that filled
            // while its sheet was open: said, never a silent no.
            if (type === 'search') noteSaveSearch(refusalState(added.refused), settings);
            return;
        }
        setHint(false);
        if (type === 'tips') onTipsOn();
        // Read once the save is answered (§2.4); sun and moon is worked out here and needs nothing from the node.
        changeLayout(added.layout, { reread: type !== 'sky' });
        scrollRef.current?.scrollTo({ y: 0, animated: true });
        AccessibilityInfo.announceForAccessibility(addedLine(cardLabelName({ type, settings }, ans?.profile)));
    }, [changeLayout, onTipsOn, noteSaveSearch, currentPins]);
    const onPick = useCallback((row: PickerRow) => {
        if (!row.hasSettings) { addNow(row.type); return; }
        setAddOpen(false);
        afterModal(() => setSettingsFor({ type: row.type, mode: 'add' }));
    }, [addNow]);
    const onRemoveCard = useCallback((c: HomeCardInstance) => {
        if (c.type === 'tips') { onTipsDontShow(); return; }
        setHint(false);
        changeLayout(removeCard(layoutRef.current, c.id, Date.now(), currentPins(storedRef.current?.answer)));
        AccessibilityInfo.announceForAccessibility(removedLine(cardLabelName(c, storedRef.current?.answer.profile)));
    }, [changeLayout, onTipsDontShow, currentPins]);
    // "Save this search to Home" on the Market (Marty, 7 Oct): the search comes as the `saveSearch` param. Once Home knows
    // the member's list, the saved search's sheet opens with it filled in, Add to Home its last button; or Home says why
    // not (the same search there, five there, Home full). Read once, then the param is cleared.
    useEffect(() => {
        const sent = params.saveSearch;
        if (!sent) { savedFromMarket.current = null; return; }
        if (status === 'loading' || savedFromMarket.current === sent) return;
        savedFromMarket.current = sent;
        router.setParams({ saveSearch: '' });
        const asked = readSaveSearchParam(sent);
        if (!asked) return;
        setSaveNote(null);
        if (!canTailor(storedRef.current?.answer)) { noteSaveSearch('not-now', asked); return; }
        const state = saveSearchState(layoutRef.current, asked);
        if (state !== 'add') { noteSaveSearch(state, asked); return; }
        scrollRef.current?.scrollTo({ y: 0, animated: false });
        afterModal(() => setSettingsFor({ type: 'search', mode: 'add', settings: asked }));
    }, [params.saveSearch, status, noteSaveSearch]);
    // A tool's "Add to Home" (tools/frame.tsx ToolDoors: its card is offered once from inside the tool, never added by
    // itself) comes as the `addTool` param: once Home knows the member's list, the card is added through the picker's own
    // Add, unless it is there already. Read once, then the param is cleared.
    const addedFromTool = useRef<string | null>(null);
    useEffect(() => {
        const sent = params.addTool;
        if (!sent) { addedFromTool.current = null; return; }
        if (status === 'loading' || addedFromTool.current === sent) return;
        addedFromTool.current = sent;
        router.setParams({ addTool: '' });
        const type = toolHomeCardType(sent);
        if (!toolOfHomeCard(type) || (layoutRef.current?.cards ?? []).some(c => c.type === type)) return;
        addNow(type);
    }, [params.addTool, status, addNow]);
    const openSettings = useCallback((c: HomeCardInstance) => {
        afterModal(() => setSettingsFor({ type: c.type, mode: 'save', id: c.id, settings: c.settings }));
    }, []);
    const onSettingsDone = useCallback((next: Record<string, unknown>) => {
        const what = settingsFor;
        if (!what) return;
        if (what.mode === 'add') { addNow(what.type, next); return; }
        setSettingsFor(null);
        // Changed in place: the card keeps where it is. Sun and moon's place is worked out here: no read.
        changeLayout(changeCardSettings(layoutRef.current, what.id, next, Date.now()), { reread: what.type !== 'sky' });
    }, [settingsFor, addNow, changeLayout]);

    const interestsRef = useRef(interests);
    interestsRef.current = interests;
    const toggleInterest = useCallback((category: string) => {
        const prev = interestsRef.current;
        const next = prev.includes(category) ? prev.filter(c => c !== category) : [...prev, category];
        interestsRef.current = next;
        // Shown the same moment (the Market card reorders in place); saved to the phone and the account behind it.
        setInterests(next);
        void saveInterests(url, identityRef.current, next);
    }, [url]);

    const openTune = useCallback(() => {
        setTuneOpen(true);
        setTimeout(() => {
            const y = cardY.current.get('interests');
            if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
        }, 50);
    }, []);

    const onStep = useCallback((step: StepLine['id']) => {
        // The first Offer (and the global node's first post, free or for swap: Beans are off there) starts from a sheet of drafts
        // drawn from what the member starred; "Something else" in it is the blank composer this opened before.
        if (step === 'offer' || step === 'post') setStarterOpen(true);
        else if (step === 'photo') router.push({ pathname: '/(tabs)/settings', params: { section: 'profile' } });
        else if (step === 'interests') openTune();
        // Ask for one thing you'd pay a neighbour for: the composer on a Need. Nothing is posted until the member taps Post.
        else if (step === 'need') router.push({ pathname: '/new-listing', params: { newPost: 'need' } });
        else if (step === 'ask') router.push('/find-community');
        else if (step === 'area') router.push('/your-area');
        else if (step === 'sawLedger') router.push('/(tabs)/ledger');
        else if (step === 'saidHello') router.push({ pathname: '/(tabs)/people', params: { view: 'community' } });
        else if (step === 'watch') router.push('/find-community');
        else if (step === 'name') { /* already done */ }
        // Keep your 12 words safe: Account Protection, behind the phone's lock (DESIGN-home-default-fable.md §2.4).
        else if (step === 'words') router.push({ pathname: '/(tabs)/settings', params: { section: 'protection' } });
        // Hear when someone answers you: the line is the reason, the tap brings the phone's own question (§2.4, §2.5).
        else if (step === 'notify') {
            void notifyAsk(() => turnOnNotifications(identityRef.current?.publicKey).catch(() => 'declined' as const).then(() => readNotify()));
        }
        else router.push({ pathname: '/(tabs)/people', params: { view: 'invites' } });
    }, [openTune, readNotify, notifyAsk]);

    // Welcome's "Say hello ›" (DESIGN-home-default-fable.md §2.3): the chat with whoever's invite brought them, as a
    // profile's Message opens it (the first message's notifications ask is made there, once in all).
    const sayHello = useCallback(async (key: string) => {
        const id = identityRef.current;
        if (!id) return;
        try {
            const conv = await createConversationApi('dm', [id.publicKey, key], id.publicKey);
            router.push(`/chat/${conv.id}`);
        } catch {
            Alert.alert(t('Error'), t('Connect to your community to start a chat.'));
        }
    }, []);

    const openNeeds = useCallback((e: NeedsYouEntry) => {
        const target = e.target;
        if (target.to === 'admin') { manage.start(storedRef.current?.answer.cards.community?.name || t('this community'), target.section); return; }
        goToNeedsTarget(target);
    }, [manage]);

    // A kept notice: its whole text from the node (one read on the tap), then marked seen.
    const openNotice = useCallback(async (noticeId: string) => {
        const id = identityRef.current;
        const first = storedRef.current?.answer.cards.notices?.first;
        if (!id || !url) return;
        let title = first?.title ?? t('From your community');
        let body = first?.line ?? '';
        try {
            const res = await signedGet(url, '/api/notices?unseen=1', id);
            const list = res.ok ? ((await res.json()) as { notices?: { id: string; title: string; body: string }[] }).notices : null;
            const found = list?.find(n => n.id === noticeId);
            if (found) { title = found.title; body = found.body; }
        } catch { /* the card's own words */ }
        // The notice's own title is the community's words, any length: it leads the message, under a short title (Android
        // cuts a title at two lines: utils/__tests__/alert-words-in-message.test.ts).
        Alert.alert(t('From your community'), body ? twoParagraphs(inviteAskNoticeHere(title), inviteAskNoticeHere(body)) : inviteAskNoticeHere(title));
        try { await signedPost(url, '/api/notices/seen', { ids: [noticeId] }, id); } catch { /* seen next time */ }
        void refreshRef.current('again');
    }, [url]);

    // ── What to draw ──
    const answer = stored?.answer ?? null;
    // The community whose answer is drawn: its pictures are paths on it. Not `url`, which a visitor's read moves before its answer lands.
    const answeredBy = stored?.url ?? null;
    // The once card is a member's: Home with its answer, and an account (looking around has none to ask for).
    const onceMayNow = !!answer && !!identity && !lookingAround;
    onceMay.current = onceMayNow;
    useEffect(() => { if (onceMayNow) void readNotify(); }, [onceMayNow, readNotify]);
    const now = Date.now();
    const needsEntries = answer ? mergeNeeds(answer.cards.needs?.items, local, now, answer.features) : [];
    const hasOpenKnock = knocks.some(k => !k.cancelledAt && knockStillAnswerable(k, now));
    const hasOpenWatch = (answer?.cards?.find?.watches?.length ?? 0) > 0;
    const knocked = knocks.length > 0;
    // Tips: the node's list, from the answer in hand; the card only once the record is read, and never advanced here.
    const tipsList = answer ? tipsFor(answer, role) : [];
    const tipsView = tips && answer?.me ? tipNow(tips, tipsList, localDay()).view : null;
    // The welcome mark read for this account: else no tile yet. Read, it hides BeanPool's part only where another community drew it first.
    const markRead = !!identity && welcomeMark?.pk === identity.publicKey;
    const welcomeElsewhere = !markRead || (!!url && welcomePartElsewhere(welcomeMark!.mark, url));
    const welcomeCtx = { tourOver, tourOpen, now, welcomeElsewhere };
    const welcomeShape = answer ? welcomeShapeFor(answer, welcomeCtx) : null;
    // Credit someone gave them (DESIGN-credit-unlock-offer-fable.md §2.5, slice FO3): core's card from the node's me.gift, the
    // layout's put-aways and the community's guide (for the ideas' prices). While it asks, First steps' Offer line steps aside.
    const giftGuide = starterGuide && starterGuide.url === url ? starterGuide.items : null;
    const gift = answer?.me ? giftCard({
        gift: answer.me.gift, community: answer.cards.community?.name ?? '', me: identity?.callsign ?? '', dismissed: shown?.dismissed,
        stars: interests, beans: answer.features.beans !== false, guide: giftGuide, expand: giftExpanded,
    }) : null;
    const giftUp = gift?.kind === 'card' || gift?.kind === 'band';
    const drawn = answer ? cardsToDraw(answer, shown, { interests, tuneOpen, safetyUp, needs: needsEntries.length, role, knocked, hasOpenKnock, hasOpenWatch, now, tipsUp: !!tipsView, place, tourOver, tourOpen, notify, welcomeElsewhere, giftUp }) : [];
    const welcomeDrawnHere = drawn.some(c => c.type === 'start');
    // The tile drawn here: the mark names this community, once, for the first community only.
    useEffect(() => {
        const pk = identity?.publicKey;
        if (!welcomeDrawnHere || !pk || !url || !markRead || welcomeMark?.mark) return;
        void markWelcomePart(homeAccount(pk), url).then(mark => {
            if (identityRef.current?.publicKey === pk) setWelcomeMark({ pk, mark });
        });
    }, [welcomeDrawnHere, identity?.publicKey, url, markRead, welcomeMark]);
    // Find your community's pin (the global node: a member's first 30 days, then while a knock or watch is open): no "…", no move, at the top.
    const pins = currentPins(answer, now);
    const interestsUp = drawn.some(c => c.type === 'interests');
    useEffect(() => { if (interestsUp && focused.current) setTuneOpen(true); }, [interestsUp]);
    const word = answer && stored ? safetyWord(answer, stored.asked.split(',')) : null;
    const homeWord = word && stored ? { url: stored.url, standing: word } : null;
    const profile = answer?.profile ?? 'local';
    const showsBeans = answer?.features.beans !== false;
    // The sheet's rows are made as it opens (the stars and the guide as they are then, in the language then); shut, nothing is made.
    const starter = useMemo(
        () => (starterOpen ? starterSheet(interests, { beans: showsBeans, guide: starterGuide && starterGuide.url === url ? starterGuide.items : null }) : null),
        [starterOpen, interests, showsBeans, starterGuide, url],
    );
    // Read as the sheet opens, and while the gift card shows its ideas (their prices are the guide's).
    const wantsGuide = starterOpen || gift?.kind === 'card';
    useEffect(() => {
        if (!wantsGuide) return;
        let live = true;
        void readPricingGuide(url).then((g) => { if (live && g) setStarterGuide({ url, items: g }); });
        return () => { live = false; };
    }, [wantsGuide, url]);
    // "More ideas ›" on the gift card: Marty's five, then the stars, then Something else, and "Not sure? Ask {name} ›".
    const giftIdeas = useGiftIdeas({ gift: answer?.me?.gift, beans: showsBeans, stars: interests, colors, me: identity?.publicKey });
    // "Not now" and the thank-you's Done, kept in the layout's own `dismissed` (core GIFT_NOT_NOW_KEY, GIFT_THANKED_KEY).
    const putGiftAway = useCallback((key: string, at: number) => {
        setGiftExpanded(false);
        changeLayout(stampDismissed(layoutRef.current, key, at));
    }, [changeLayout]);
    // A thank-you closed in the composer, right after the Post (components/GiftSheets.tsx): the same one is not shown here again.
    useEffect(() => {
        const sub = DeviceEventEmitter.addListener(GIFT_THANKED_EVENT, (at: unknown) => putGiftAway(GIFT_THANKED_KEY, typeof at === 'number' ? at : Date.now()));
        return () => sub.remove();
    }, [putGiftAway]);
    // A row opens the composer with its draft; the sheet stays up if the member keeps the unfinished post that would be replaced.
    const onStarterPick = useCallback((row: StarterRow) => {
        // One pick at a time: a second tap while the first is writing its draft would open the composer twice.
        if (starterBusy.current) return;
        starterBusy.current = true;
        // The door is read as a row is tapped: it brings the photo picker's modules, which Home itself never needs.
        void import('../../tools/doors').then((doors) => doors.openStarterOffer(row.opening))
            .then((opened) => { if (opened) setStarterOpen(false); }, () => { /* the composer did not open: the sheet stays, nothing was posted */ })
            .finally(() => { starterBusy.current = false; });
    }, []);
    const onStarterOther = useCallback(() => {
        setStarterOpen(false);
        router.push({ pathname: '/new-listing', params: { newPost: 'offer' } });
    }, []);
    const invitesOn = !!answer && invitesForReader(answer.features, role);
    const ordered = cardOrder(shown, pins);
    const tailor = canTailor(answer);
    const menuCard = tailor ? menuFor : null;
    // Arrange (DESIGN-home-arrange-in-place-fable.md §2): Home itself. The drawn cards move; the rest of the list that this node
    // can show, with nothing to show now, are the strip's rows and keep their saved places.
    const arrangeOn = arranging && tailor && !!answer;
    // The way-back card waits while the once card is up, and for the rest of a landing it was up on (amend2 §7). The same in
    // Arrange, where the once card stays drawn: opening Arrange never brings the way-back card into the list under a card the
    // member is looking at or carrying (review of #3343). It waits for the next landing, as on Home, and moves then.
    const wayBackHeld = !once || once.held;
    useEffect(() => { if (wayBackHeld) { setSafetyUp(false); setWayBackSettledFor(null); } }, [wayBackHeld]);
    const movable = arrangeOn ? drawn.filter(c => canMoveCard(c.type, pins)) : [];
    // What a drag places among (slice A4): the drawn cards that move and stand on the list, the places `moveCardTo` counts.
    // Worked out on Home too, so the hold that opens Arrange can carry its card on at once.
    // A card drawn as arriving (slice K7) moves too: the drop keeps it first, then places it.
    const dragMovable = tailor ? drawn.filter(c => canMoveCard(c.type, pins) && (listOf(shown).some(l => l.id === c.id) || isArrivingCard(shown, c.id))) : [];
    const dragMovableIds = dragMovable.map(c => c.id);
    // The drag (DESIGN-home-arrange-in-place-fable.md §2.2, §2.3, slice A4): a card held is lifted, the list stops scrolling,
    // the band follows the finger and the card is laid out where it would land; let go and it is saved as an arrow saves.
    const drag = useArrangeDrag({
        rootRef, scrollRef, scrollY, listY, cardY,
        // The cards as the list draws them in the member's order (the community card is last and stays): `placeLifted` puts
        // the lifted one at each place among those that move and keeps the place whose box holds the finger.
        items: () => list.filter(c => c.type !== 'community').map(c => ({ id: c.id, height: cardH.current.get(c.id) ?? 0, movable: dragMovableIds.includes(c.id) })),
        width: winW,
        save: (id, to) => {
            const c = dragMovable.find(m => m.id === id);
            // No slide here: the list already stands in the order saved (the preview), so nothing moves on the drop.
            const next = moveCardTo(layoutRef.current, id, to, dragMovable, Date.now(), pins);
            changeLayout(next);
            // Said only when it moved (review of #3154): a drop that saves nothing says nothing.
            if (c && next) AccessibilityInfo.announceForAccessibility(arrangeMovedLine(cardLabelName(c, answer?.profile), to + 1, dragMovable.length));
        },
        motion: slideMotion,
    });
    dragCancel.current = () => {
        const was = !!drag.drag.lifted;
        drag.cancel();
        carrying.current = false;
        return was;
    };
    if (!drag.lifted) carrying.current = false;
    // A carried card that leaves Home or the list (a fresh answer, Arrange ended) is put back, nothing saved.
    const liftedGone = !!drag.lifted && (!arrangeOn || !dragMovableIds.includes(drag.lifted.id));
    useEffect(() => { if (liftedGone) drag.cancel(); }, [liftedGone, drag]);
    /** A band held on Home: Arrange opens around it, and a finger still down carries the card on as a drag (§2.2). */
    const holdFromHome = (id: string): OnHold => e => {
        startArrange(id);
        const from = dragMovableIds.indexOf(id);
        if (from >= 0 && drag.lift(id, from, e)) carrying.current = true;
    };
    /** In Arrange, a hold anywhere on a card that moves (not its arrows) lifts it. Undefined for a card that stays. */
    const liftInArrange = (id: string): OnHold | undefined => {
        const from = dragMovableIds.indexOf(id);
        return arrangeOn && from >= 0 ? e => { drag.lift(id, from, e); } : undefined;
    };
    // A card drawn as arriving (slice K7) is not on the member's list: with nothing to show it is not in the strip either.
    const idle = arrangeOn && answer ? arrangeCards(ordered, drawn, type => cardOnNode(type, answer, role), pins).filter(c => !drawn.some(d => d.id === c.id) && !isArrivingCard(shown, c.id)) : [];
    const tipsAllSeen = !!tips && !tips.dismissedAt && tipsList.length > 0 && allTipsSeen(tips, tipsList);
    /**
     * Add a card's line under a card on the list that draws nothing now (W1 of the 23 Dec 2026 sweep, as the web's): the strip's
     * own words, Sun and moon's with why; Tips', all seen.
     */
    const waitingStatus = (): Parameters<typeof pickerGroups>[4] => {
        const status: Record<string, typeof TIPS_ALL_SEEN> = tipsAllSeen ? { tips: TIPS_ALL_SEEN } : {};
        for (const c of ordered) {
            if (status[c.type] || homeCardType(c.type)?.multiple || drawn.some(d => d.id === c.id)) continue;
            status[c.type] = c.type === 'sky' ? SKY_NO_PLACE_LINE : NOTHING_TO_SHOW_LINE;
        }
        return status;
    };
    const picker = answer && tailor && addOpen
        ? pickerGroups(answer, shown, role, pins, waitingStatus(), welcomeUp(answer, welcomeCtx) ? [] : ['start'])
        : null;

    // ── The tour's Home side (DESIGN-getting-started-fable.md §2–§3) ──
    // The bar is the tab layout's (utils/tour-store.ts); Home lends it the end (one layout write, then the account's
    // record) and Take the tour again. Nothing here starts a tour by itself. The last step offers no cards
    // (DESIGN-home-default-fable.md §2.3: Home already holds the default list, and Welcome's body is the tour's door).
    const tourEnd = useCallback(async (kind: 'done' | 'skipped') => {
        const id = identityRef.current;
        const u = storedRef.current?.url ?? url;
        if (!id) return;
        const whose = homeAccount(id.publicKey);
        setTourOver(true);
        setTourOpen(false);
        setTourProgress(null);
        const ans = storedRef.current?.answer;
        if (canTailor(ans)) changeLayout(endTourLayout(layoutRef.current), { reread: true });
        if (kind === 'done') {
            setHint(false);
            void markSeenOnce(whose, 'hint');
        } else if (!(await seenOnce(id.publicKey, 'hint')) && stillOnPhone(whose)) {
            setHint(true);
            void markSeenOnce(whose, 'hint');
        }
        if (u && stillOnPhone(whose)) void saveTourRecord(u, id, tourRecord(kind));
    }, [url, changeLayout, currentPins]);
    const tourRestart = useCallback(() => {
        const id = identityRef.current;
        const u = storedRef.current?.url ?? url;
        if (!id) return;
        setTourOver(false);
        setTourOpen(true);
        // Welcome returns until the tour ends again, inside the member's first seven days (core `welcomeDrawn`): on a Home
        // already set up it is put back on top (the end takes it off). After those days the tour starts and nothing is added.
        const ans = storedRef.current?.answer;
        if (canTailor(ans) && layoutRef.current && welcomeDrawn(false, ans!.me!.joinedAt)) {
            const added = addCard(layoutRef.current, 'start', Date.now(), { pinned: currentPins(ans) });
            if (added.ok) changeLayout(added.layout);
        }
        if (u) void saveTourRecord(u, id, tourRecord('open'));
        startTour(id.publicKey, 0);
    }, [url, changeLayout, currentPins]);
    useEffect(() => {
        if (!answer?.me || !tailor) { lendTourHome(null); return; }
        lendTourHome({
            end: (kind) => { void tourEnd(kind); },
            restart: tourRestart,
        });
    }, [answer, tailor, tourEnd, tourRestart]);
    useEffect(() => () => lendTourHome(null), []);
    // Another account on the phone: this one's tour words go; a tour part way here is read again whenever the bar closes.
    useEffect(() => { setTourOver(false); setTourOpen(false); }, [identity?.publicKey]);
    // The welcome mark, read once per account on the phone (utils/welcome-part.ts).
    useEffect(() => {
        const pk = identity?.publicKey;
        if (!pk) return;
        void loadWelcomePart(pk).then(mark => { if (identityRef.current?.publicKey === pk) setWelcomeMark({ pk, mark }); });
    }, [identity?.publicKey]);
    useEffect(() => {
        const pk = identity?.publicKey;
        if (!pk || tourRun) return;
        void readProgress(pk).then(p => { if (identityRef.current?.publicKey === pk) setTourProgress(p); });
    }, [identity?.publicKey, tourRun]);
    // A Done or Skip the node didn't take (offline) is sent again on the next Home open, and so is "I still have my 12 words"
    // (or Yes after the kit) said where the node couldn't hear it (utils/words-kept.ts).
    useEffect(() => {
        if (!url || !identity) return;
        void resendTourRecord(url, identity);
        void resendWordsKept(url, identity);
    }, [url, identity?.publicKey]);

    /** ↑ or ↓ in Arrange: saved at once through `moveCard`; the place is said, and focus stays on the arrow or its twin. */
    const moveInArrange = (c: HomeCardInstance, dir: 'up' | 'down') => {
        const at = movable.findIndex(m => m.id === c.id) + (dir === 'up' ? -1 : 1);
        const next = moveCard(layoutRef.current, c.id, dir, movable, Date.now(), pins);
        // Nothing moved, nothing saved: no slide and nothing said (review of #3154), as on the web.
        if (!next) return;
        slide();
        changeLayout(next);
        AccessibilityInfo.announceForAccessibility(arrangeMovedLine(cardLabelName(c, answer?.profile), at + 1, movable.length));
        const end = dir === 'up' ? at === 0 : at === movable.length - 1;
        const keep = arrowRefs.current.get(`${c.id}:${end ? (dir === 'up' ? 'down' : 'up') : dir}`);
        setTimeout(() => {
            if (keep?.current) AccessibilityInfo.sendAccessibilityEvent?.(keep.current, 'focus');
            // The view keeps the moved card on screen, clear of Done.
            const y = cardY.current.get(c.id);
            if (y === undefined) return;
            const top = listY.current + y;
            if (top < scrollY.current || top > scrollY.current + winH - 200) scrollRef.current?.scrollTo({ y: Math.max(0, top - winH / 3), animated: true });
        }, SLIDE_MS + SETTLE_MS);
    };

    /**
     * A drawn card's band in Arrange: ↑ ↓ among the drawn cards that move, or Stays here on the fixed two and a pinned Find.
     * Undefined outside Arrange. The label is the screen reader's name for the card (a saved search by its words).
     */
    const arrangeBandFor = (c: HomeCardInstance): ArrangeBand | undefined => {
        if (!arrangeOn || !answer) return undefined;
        const at = movable.findIndex(m => m.id === c.id);
        const label = cardLabelName(c, answer.profile);
        return at < 0
            ? { label, stays: true }
            : { label, canUp: at > 0, canDown: at < movable.length - 1, onMove: dir => moveInArrange(c, dir), upRef: arrowRef(`${c.id}:up`), downRef: arrowRef(`${c.id}:down`) };
    };

    // The strip's Remove buttons, so focus can move to the row that takes a removed row's place (or the tile, with none left).
    const removeRefs = useRef(new Map<string, React.RefObject<View | null>>());
    const removeRef = (id: string) => {
        let r = removeRefs.current.get(id);
        if (!r) { r = React.createRef<View | null>(); removeRefs.current.set(id, r); }
        return r;
    };
    const addTileRef = useRef<View | null>(null);
    /** Remove on a strip row: saved and said as Remove is anywhere, then focus goes to the nearest control. */
    const removeFromStrip = (c: HomeCardInstance) => {
        const at = idle.findIndex(r => r.id === c.id);
        const next = idle[at + 1] ?? idle[at - 1];
        onRemoveCard(c);
        setTimeout(() => {
            const target = (next ? removeRefs.current.get(next.id)?.current : null) ?? addTileRef.current;
            if (target) AccessibilityInfo.sendAccessibilityEvent?.(target, 'focus');
        }, SETTLE_MS);
    };
    /** The cards with nothing to show now, as the strip lists them: what each says, and the two things a member can do with it. */
    const stripRows: StripRow[] = answer ? idle.map(c => {
        const label = cardLabelName(c, answer.profile);
        return {
            id: c.id,
            name: cardRowName(c, answer.profile),
            note: c.type === 'tips' && tipsAllSeen ? t(LINES.tipsAllSeen) : c.type === 'sky' ? t(LINES.skyNoPlace) : undefined,
            settings: homeCardType(c.type)?.readSettings && c.type !== 'tools' ? { a11y: t('Settings for {card}', { card: label }), onPress: () => openSettings(c) } : undefined,
            remove: { a11y: t('Remove {card} from Home', { card: label }), onPress: () => removeFromStrip(c), ref: removeRef(c.id) },
        };
    }) : [];

    const card = (inst: HomeCardInstance): React.ReactNode => {
        if (!answer) return null;
        const { id, type } = inst;
        const c = answer.cards;
        const caption = type === 'tips' && tipsView ? tipsCaption(tipsView) : cardCaption(type, answer);
        // Getting started has no "…": Skip is its remove.
        const menu = tailor && type !== 'start' && canRemoveCard(type, pins) ? () => setMenuFor(inst) : undefined;
        const hue: CardHue = type === 'needs' ? (needsEntries.some(e => e.accent) ? 'amber' : 'sage') : homeCardHue(inst);
        // In Arrange the card is the one Home draws, full size and in its place: its band carries the arrows, its inside is quiet.
        const arrange = arrangeBandFor(inst);
        const frame = (body: React.ReactNode, extra?: { right?: React.ReactNode; accent?: boolean; hue?: CardHue }) => (
            <HomeCard id={id} caption={caption} menuLabel={cardLabelName(inst, answer.profile)} colors={colors} onMenu={menu} menuRef={menuRef(id)} testID={`home-card-${id}`} right={extra?.right} accent={extra?.accent} hue={extra?.hue ?? hue} onHold={tailor && type !== 'start' ? holdFromHome(id) : undefined} arrange={arrange} quiet={!!arrange} onLift={liftInArrange(id)}>
                {body}
            </HomeCard>
        );
        switch (type) {
            case 'needs': {
                const hasAccent = needsEntries.some(e => e.accent);
                return frame(<NeedsBody entries={needsEntries} colors={colors} onOpen={openNeeds} />, { accent: hasAccent, hue: hasAccent ? 'amber' : 'sage' });
            }
            case 'safety':
                // Its own card (the two-doors design's): it says when it is up, and keeps its own ✕ and schedule. Never on one
                // landing with Home's once card: that goes first, and this takes the next landing (amend2 §7).
                if (wayBackHeld) return null;
                return (
                    <OneWayBackCard
                        place="landing"
                        colors={colors}
                        homeWord={homeWord}
                        accountDismissedAt={layout?.dismissed.safety ?? null}
                        onDismiss={at => changeLayout(dismissSafety(layoutRef.current, at))}
                        onUp={setSafetyUp}
                        settleFor={answerFresh ? landing : null}
                        onSettled={setWayBackSettledFor}
                        // What there is to lose here, for the card's schedule (core way-back-schedule.ts, slice B1): the
                        // balance in Home's answer, an open deal, a role in the community. Your Beans and Your deals are
                        // asked with this card whether or not they are on Home (core WAY_BACK_ASKS; review of #3341).
                        toLose={{ balance_c: answer.cards.beans?.balance_c ?? null, holds: (answer.cards.deals?.open ?? 0) > 0 || role === 'owner' || role === 'admin' || role === 'moderator' }}
                        onActionsAt={at => band.report('safety:actions', at)}
                        // It has no band on Home; in Arrange it gets one across the top of its own frame, and goes quiet under it.
                        band={arrange && drawn.some(d => d.id === id) ? <ArrangeBandRow id={id} caption={caption} hue={hue} colors={colors} arrange={arrange} style={{ marginTop: -HOME_CARD_PADDING_DP }} onLift={liftInArrange(id)} onLayout={e => onWayBackBand(e.nativeEvent.layout.height)} /> : undefined}
                    />
                );
            case 'find': {
                // The directory's rows are other people's publications: each is checked before it is drawn.
                const home = readGlobalHome(c.find);
                return home ? frame(
                    <FindCommunityBody home={home} knocks={knocks} identity={identity} nodeUrl={url} point={place ?? answer.me?.area ?? null} colors={colors} onKnocksChange={setKnocks} onCancelled={onKnockCancelled} shown={homeShown} />,
                ) : null;
            }
            case 'steps': {
                if (!c.steps) return null;
                const steps = firstSteps(answer, { interests, role, knocked, notify, giftUp });
                return frame(<StepsBody lines={steps.lines} left={steps.left} count={steps.count} note={steps.note} colors={colors} onStep={onStep} />);
            }
            case 'start': {
                // The WELCOME TO BEANPOOL! tile (DESIGN-onboarding-home-landing-fable.md §4.1, slice S5): its own look, no card
                // band, not arrangeable; full for seven days, then one band. The same rule the tab layout builds the running tour
                // from: the Ledger step is in whenever its tab shows (the showcase included).
                if (!welcomeShape) return null;
                const total = tourSteps('phone', { global: answer.profile === 'global', beans: !hiddenTabsFor(answer.features).includes('ledger') }).length;
                // Whose invite brought them, or "You're the first one here.": the community's welcome card under it (slice S7).
                const welcome = welcomeFacts(answer);
                return (
                    <WelcomeTile
                        shape={welcomeShape}
                        place={welcome.place}
                        lines={welcomeTileLines({ profile: String(answer.profile), beans: showsBeans })}
                        tourLabel={tourProgress && tourProgress.step > 0 ? startCardButton(tourProgress, total) : t(WELCOME_TILE_WORDS.tour)}
                        colors={colors}
                        onTour={() => {
                            const pk = identityRef.current?.publicKey;
                            if (pk) startTour(pk, resumeStep(tourProgress, total));
                        }}
                        // Got it (and the band's ×) writes the tour record 'skipped': the record 1.4.7's Not now writes.
                        onGotIt={() => { closeTour(); void tourEnd('skipped'); }}
                        onHowBeans={() => setHowBeansOpen(true)}
                    />
                );
            }
            case 'interests': return frame(<InterestsBody interests={interests} chips={interestChips(answer?.features)} colors={colors} onToggle={toggleInterest} askedPush={askedPushOn(answer?.features)} phone={phone} showing={inFront} />);
            case 'tips': return tipsView ? frame(
                <TipsBody
                    view={tipsView}
                    colors={colors}
                    onNext={onTipNext}
                    onReadMore={slug => router.push({ pathname: '/guide/[slug]', params: { slug } })}
                    onDontShow={onTipsDontShow}
                />,
            ) : null;
            case 'deals': return c.deals ? frame(<DealsBody card={c.deals} colors={colors} />) : null;
            case 'enterprise': return c.enterprise ? frame(<EnterpriseBody card={c.enterprise} colors={colors} />) : null;
            case 'shop': return c.shop ? frame(<ShopHomeBody card={c.shop} colors={colors} />) : null;
            case 'events': return c.events ? frame(<EventsBody card={c.events} colors={colors} />) : null;
            case 'market': return c.market ? frame(
                <MarketBody
                    items={marketInOrder(c.market.items, interests, profile)}
                    examples={!!c.market.examples}
                    nodeUrl={answeredBy}
                    showsBeans={showsBeans}
                    colors={colors}
                    onSeeAll={() => router.navigate('/(tabs)/market')}
                />,
                {
                    // The interests are a member's (a visitor's answer has no `me`, so no interests card to open).
                    right: tailor ? (
                        <Pressable onPress={openTune} style={{ minHeight: 48, minWidth: 48, paddingHorizontal: 8, justifyContent: 'center', alignItems: 'center' }}
                            accessibilityRole="button" accessibilityLabel={t("Tune: pick what you're into")} testID="home-market-tune">
                            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.card.orange.ink }}>{t('Tune')}</Text>
                        </Pressable>
                    ) : undefined,
                },
            ) : null;
            // The stars first again here: the phone's can be newer than its answer (marketInOrder's reason); the node ordered the rest.
            case 'asked': return c.asked ? frame(
                <AskedBody
                    items={starredFirst(c.asked.items, i => ({ category: i.category, tags: i.tags }), interests)}
                    nodeUrl={answeredBy}
                    showsBeans={showsBeans}
                    colors={colors}
                    now={now}
                    onSeeAll={() => router.navigate({ pathname: '/(tabs)/market', params: { filter: 'needs' } })}
                />,
            ) : null;
            // Learn something local (slice K7): rows open their page, See all opens Learn; Keep on Home while it arrives.
            case 'learn': {
                const lines = learnHomeLines(c.learn, LEARN_OPENS);
                if (!lines) return null;
                return frame(
                    <LearnBody
                        lines={lines}
                        nodeUrl={answeredBy}
                        community={c.community?.name ?? ''}
                        colors={colors}
                        now={now}
                        onOpen={postId => router.push({ pathname: '/post/[id]', params: { id: postId, kind: 'knowledge' } })}
                        onSeeAll={() => router.push('/learn')}
                        onToCheck={() => router.push('/learn/check')}
                        onAddFirst={() => router.push('/learn/new')}
                        onKeep={tailor && isArrivingCard(shown, id) ? () => changeLayout(keepCard(layoutRef.current, id, Date.now())) : undefined}
                    />,
                );
            }
            // The forum's three newest topics (slice F3 part 2), read by the phone itself: each row opens its topic.
            case 'forum': return answer.me
                ? frame(<ForumHomeBody colors={colors} now={now} turn={homeTurn} />)
                // A visitor's "From the forum" (slice F7): the public forum's newest topics, else the guide's How BeanPool works.
                : <ForumVisitorHomeBody colors={colors} features={answer.features} turn={homeTurn} frame={(body) => frame(body)} />;
            case 'decide': return c.decide ? frame(<DecideBody card={c.decide} features={answer.features} colors={colors} now={now} />) : null;
            case 'groups': return c.groups ? frame(<GroupsBody card={c.groups} colors={colors} />) : null;
            case 'joined': return c.joined ? frame(<JoinedBody card={c.joined} profile={profile} colors={colors} />) : null;
            case 'pulse': return c.pulse ? frame(<PulseBody card={{ items: starredFirst(c.pulse.items, i => i.category, interests) }} nodeUrl={answeredBy} colors={colors} />) : null;
            case 'beans': return c.beans ? frame(<BeansBody card={c.beans} colors={colors} />) : null;
            case 'notices': return c.notices ? frame(<NoticesBody card={c.notices} colors={colors} onOpen={openNotice} />) : null;
            case 'invite': return frame(<InviteBody colors={colors} />);
            case 'search': return frame(
                <SearchBody
                    settings={inst.settings}
                    card={searchCardFor(answer, inst)}
                    nodeUrl={answeredBy}
                    showsBeans={showsBeans}
                    colors={colors}
                    onMore={q => router.navigate({ pathname: '/(tabs)/market', params: { q } })}
                />,
            );
            // A chat the member picked (DESIGN-home-chosen-chat-fable.md §2): its lines opened here, in memory only.
            case 'chat': return frame(
                <ChatBody
                    inst={inst}
                    card={chatCardFor(answer, inst)}
                    me={identity?.publicKey}
                    colors={colors}
                    deps={chatOpenDeps}
                    now={now}
                    onPick={() => openSettings(inst)}
                    onRemove={() => onRemoveCard(inst)}
                />,
            );
            case 'sky': {
                // Worked out on the phone from what it already has: no request of its own (CARD-FRAME §2.4, way 3).
                const sky = skyOf(answer, inst, place, now);
                return sky ? frame(<SkyBody sky={sky} colors={colors} />) : null;
            }
            // `features` only for a reader with an account here: the shape line is the members' card (design §4.1), and a visitor is told none of it.
            case 'community': return frame(
                <CommunityBody
                    card={c.community}
                    profile={profile}
                    invitesOn={invitesOn}
                    features={tailor ? answer?.features : undefined}
                    colors={colors}
                    onOpenShape={() => setShapeSheetOpen(true)}
                    onAdd={tailor ? () => setAddOpen(true) : undefined}
                    onArrange={tailor ? () => startArrange() : undefined}
                    arrangeRef={arrangeLink}
                    onLearn={() => router.push('/learn')}
                    welcomeAgain={welcomeAgain}
                />,
            );
            case 'tools': {
                const settings = readToolsSettings(inst.settings);
                return frame(
                    <YourToolsBody
                        tools={settings.tools}
                        owner={identity?.publicKey ?? null}
                        colors={colors}
                        now={now}
                        onChangeTools={(next) => {
                            changeLayout(changeCardSettings(layoutRef.current, inst.id, { tools: next }, Date.now()));
                        }}
                    />,
                );
            }
            default: {
                // A tool's card (tools/index.ts): its manifest's lines, worked out here from the tool's document on this phone.
                const tool = toolOfHomeCard(type);
                return tool && identity ? frame(<ToolHomeBody tool={tool} owner={identity.publicKey} colors={colors} now={now} />) : null;
            }
        }
    };

    // Each card in the member's order: the drawn ones, and the "one way back" card while it may be up (it decides).
    const list = ordered.filter(c => drawn.some(d => d.id === c.id) || (c.type === 'safety' && !!answer));
    const firstDrawn = list.find(c => c.type !== 'safety' || safetyUp);
    wayBackId.current = safetyUp && !wayBackHeld ? list.find(c => c.type === 'safety')?.id ?? null : null;
    // Home's card while something is live (slice N3), in the once card's slot. Decided only once the once card is decided and
    // neither up nor holding this landing, this landing's own answer of Home is in (`answerFresh`: never the one kept from
    // before), and the way-back card (where Home lists it) has finished its newest read on that answer and is not up: one
    // card at a time, and never one drawn for a moment and then gone (review of #3348). The way-back card wins the slot: it
    // comes on its own few days, and this card may otherwise stay for weeks. What is live: Home's answer (open deals, events
    // answered) and the phone's own posts and chats; nothing new is asked of the node.
    const wayBackListed = list.some(c => c.type === 'safety');
    // A definite no, which takes the slot at once, from a card already drawn too: the once card up or holding this landing,
    // the way-back card up, no answer or account to decide on.
    const homeBlocked = !onceMayNow || !once || once.up || once.held || safetyUp;
    const homeMay = !homeBlocked && answerFresh && (!wayBackListed || wayBackSettledFor === landing);
    // A card already drawn stays while a re-read of the same account is out (the app back while Home is in front, Home landed
    // on again: review of #3348 at 4b9716b3), so the cards under it never jump up and back. It goes only on a definite answer:
    // the no above, another account, the phone's answer changed (back from its settings with notifications on), or the fresh
    // read's own decision (nothing live any more). A card not drawn yet still waits for `homeMay`.
    const homeCardLive = homeLive && !homeBlocked && homeLive.key === identity?.publicKey && homeLive.at === url && (homeMay || samePhoneAnswer(homeLive.phone, phone)) ? homeLive.live : null;
    const homeLiveAnswer = homeNotifyLive(answer);
    const homeLiveRef = useRef(homeLiveAnswer);
    homeLiveRef.current = homeLiveAnswer;
    const phoneRef = useRef(phone);
    phoneRef.current = phone;
    // The community the card was decided for: kept only on that community's Home, never carried to another the same
    // account switches to (review of #3348 at 9fbee4a5: "You're going to Repair café." on a Home without that event).
    const urlRef = useRef(url);
    urlRef.current = url;
    const homeLiveKey = `${homeLiveAnswer.deals ?? ''}|${(homeLiveAnswer.events ?? []).map(e => `${e.id}:${e.rsvp ?? ''}:${e.endsAt ?? e.startsAt}`).join(',')}`;
    useEffect(() => {
        const key = identityRef.current?.publicKey;
        if (!homeMay) return;
        if (!key) { setHomeLive(null); return; }
        let current = true;
        const decidedAt = urlRef.current;
        void (async () => {
            const at = Date.now();
            const [listings, waitingAt] = await Promise.all([getMyPosts(key).catch(() => []), getMyLinesWaiting(key, at)]);
            const live = notifyLive({ ...homeLiveRef.current, listings, waitingAt, now: at });
            // `still`: withdrawn before it is drawn (the way-back card came up, a new landing, a newer decision), it takes no day.
            const shows = live !== null && current && await offerHomeCard({ live: true, wayBack: false, still: () => current });
            // The phone's answer it was decided on: any change to it moves `notifyLanding`, so a decision still current had this one.
            if (current) setHomeLive(shows && live ? { key, at: decidedAt, live, phone: phoneRef.current } : null);
        })().catch(() => { if (current) setHomeLive(null); });
        return () => { current = false; };
    }, [homeMay, notifyLanding, homeLiveKey]);
    // Gone for good once nothing keeps it: the same answer coming back later never draws it again undecided.
    const homeKept = homeCardLive !== null;
    useEffect(() => { if (!homeMay && !homeKept) setHomeLive(null); }, [homeMay, homeKept]);
    // Leaving Arrange (Done, Back, leaving Home, whatever ends it): the bar goes from above the cards, and the way-back card's
    // band from its top, so a view scrolled down goes up by each that stood above the top of the screen, and the card the
    // member was looking at stays where it was (review of #3343). At the top of the list nothing is kept, as on opening. Read
    // before the list lays out again: the places are still Arrange's.
    const wasArranging = useRef(false);
    useLayoutEffect(() => {
        if (arrangeOn) { wasArranging.current = true; return; }
        if (!wasArranging.current) return;
        wasArranging.current = false;
        keepPlace.current = false;
        wayBackKeep.current = null;
        askedY.current = null;
        const wb = wayBackId.current;
        const wbY = wb ? cardY.current.get(wb) : undefined;
        const band = wbY !== undefined && listY.current + wbY < scrollY.current ? wayBackBandDp.current : 0;
        const bar = barDp.current;
        barDp.current = 0;
        wayBackBandDp.current = 0;
        if (scrollY.current > 0) moveView(-(bar + band));
    }, [arrangeOn, moveView]);
    // Where Beans are previewed, the Your Beans card (design §1 row 1): no API, the Ledger's example behind its link. It
    // sits under First steps while that is up, else under the first card, and only its own "Hide this card" puts it away:
    // First steps done, removed or out of its days leaves it. While Getting started is up for a tour not yet ended it waits,
    // as the five do: a newcomer's Home is that card alone, and the tour's Ledger step is the example's way in
    // (DESIGN-getting-started-fable.md §0, pick 10).
    // The tile folded to its band (day 8 on) no longer holds the preview back.
    const touring = drawn.some(c => c.type === 'start') && welcomeShape === 'full';
    const beansPreviewCard = !!answer && !touring && homeBeansPreview(answer);
    const beansCardUnder = beansPreviewCard ? (list.find(c => c.type === 'steps') ?? firstDrawn)?.id ?? null : null;

    // One listed card with what Home draws under it: the same wrapper in Home and in Arrange (`cardY` is measured on it). It
    // takes the finger from the hold once its card is lifted (the drag); the lifted card is drawn dimmed, ringed in its ink,
    // in the place it would land.
    const listed = (c: HomeCardInstance) => {
        const held = drag.lifted?.id === c.id;
        return (
        <View
            key={c.id}
            {...drag.handlers(c.id)}
            onLayout={e => {
                const { y, height } = e.nativeEvent.layout;
                cardY.current.set(c.id, y);
                const was = cardH.current.get(c.id);
                cardH.current.set(c.id, height);
                // A card that grew or shrank under a still finger (a fresh answer): the place is read again.
                if (was !== undefined && was !== height && drag.drag.lifted) drag.drag.replace();
            }}
            style={held ? st.lifted : undefined}
            testID={`home-slot-${c.id}`}
        >
            {card(c)}
            {c.id === communityWelcomeAfter && communityWelcome}
            {c.id === communityWelcomeAfter && giftHome}
            {hint && tailor && c.id === firstDrawn?.id && (
                <View style={[st.hint, { borderColor: colors.accent.border, backgroundColor: colors.accent.tint }]} testID="home-hint">
                    <Text style={[st.hintText, { color: colors.text.body }]}>{t(LINES.hint)}</Text>
                    <Pressable onPress={() => setHint(false)} style={st.hintClose} accessibilityRole="button" accessibilityLabel={t('Got it, hide this tip')}>
                        <Text style={{ fontSize: 16, fontWeight: '700', color: colors.accent.primary }}>✕</Text>
                    </Pressable>
                </View>
            )}
            {c.id === beansCardUnder && <YourBeansPreviewCard colors={colors} quiet={arrangeOn} />}
            {held && <View pointerEvents="none" style={[st.liftedRing, { borderColor: colors.card[homeCardHue(c)].ink }]} testID={`home-lifted-${c.id}`} />}
        </View>
        );
    };
    // The list as drawn: in the member's order, or, while a card is carried, with it at the place it would land (the preview
    // is the truth: what is drawn is what a drop saves).
    const listCards = list.filter(c => c.type !== 'community');
    // The community's own welcome (DESIGN-onboarding-home-landing-fable.md §4.1 item 2, slice S7): under BeanPool's tile, or
    // where the tile would stand (under Needs you and a pinned Find your community); not arrangeable, it leaves by its ×. Drawn
    // once this account's once-per-phone mark is read, as the tile is, so it never stands on top and then jumps under the tile.
    const communityWelcomeAt = shown?.dismissed?.[COMMUNITY_WELCOME_DISMISSED_KEY] ?? null;
    const communityWelcome = answer && markRead ? (
        <CommunityWelcomeCard
            answer={answer}
            role={role}
            dismissedAt={communityWelcomeAt}
            now={now}
            nodeUrl={url}
            identity={identity}
            colors={colors}
            quiet={arrangeOn}
            onPutAway={() => changeLayout(dismissCommunityWelcome(layoutRef.current, Date.now()))}
            onSayHello={key => { void sayHello(key); }}
            onInvite={invitesForReader(answer.features, role) ? () => router.push({ pathname: '/(tabs)/people', params: { view: 'invites' } }) : undefined}
        />
    ) : null;
    // The gift's card (§2.5): where the community's welcome goes, under it; not arrangeable, quiet in Arrange.
    const giftHome = answer && markRead ? (
        <GiftHomeCard
            card={gift}
            colors={colors}
            quiet={arrangeOn}
            onRow={onStarterPick}
            onMoreIdeas={giftIdeas.open}
            onPutAway={() => { if (gift) putGiftAway(gift.dismiss.key, Date.now()); }}
            onExpand={() => setGiftExpanded(true)}
            onSeeOffer={() => {
                if (gift) putGiftAway(gift.dismiss.key, Date.now());
                router.navigate({ pathname: '/(tabs)/market', params: { tab: 'deals', dealsTab: 'active' } });
            }}
        />
    ) : null;
    const communityWelcomeAfter = listCards.find(c => c.type === 'start')?.id
        ?? listCards.find(c => c.type === 'find' && pins.includes('find'))?.id
        ?? listCards.find(c => c.type === 'needs')?.id
        ?? null;
    // "Riverside's welcome ›" on the community card: the owners' words again whenever the welcome card is not drawn (§4.2).
    const welcomeAgainWords = answer && !communityWelcomeCard(answer, { dismissedAt: communityWelcomeAt, now }) ? communityWelcomeWords(answer) : null;
    const welcomeAgainLine = welcomeAgainWords && answer ? communityWelcomeAgainLine(answer) : null;
    const welcomeAgain = welcomeAgainWords && welcomeAgainLine ? <CommunityWelcomeAgain line={welcomeAgainLine} words={welcomeAgainWords} colors={colors} /> : null;
    const drawnCards = drag.lifted ? reorderIds(listCards, dragMovableIds, drag.lifted.id, drag.lifted.to) : listCards;
    const ghostCard = drag.ghost && answer ? list.find(c => c.id === drag.ghost) ?? null : null;

    let empty: React.ReactNode = null;
    if (!answer) {
        if (status === 'members_only') {
            empty = (
                <View style={st.empty}>
                    <Text style={[st.emptyText, { color: colors.text.body }]}>{t("Home shows once you're a member of this community.")}</Text>
                    <HomeButton colors={colors} text={t('Open the Market')} onPress={() => router.navigate('/(tabs)/market')} />
                </View>
            );
        } else if (status === 'needs_update') {
            empty = (
                <View style={st.empty}>
                    <Text style={[st.emptyText, { color: colors.text.body }]} accessibilityLiveRegion="polite" testID="home-needs-update-note">
                        {t("This community's server needs an update before Home works. Market and Chat still work.")}
                    </Text>
                    <View style={s.buttonRow}>
                        <HomeButton colors={colors} text={t('Open the Market')} onPress={() => router.navigate('/(tabs)/market')} testID="home-open-market" />
                        <HomeButton colors={colors} text={t('Open Chat')} onPress={() => router.navigate('/(tabs)/chats')} testID="home-open-talk" />
                    </View>
                </View>
            );
        } else if (status === 'no_community') {
            empty = (
                <View style={st.empty}>
                    <Text style={[st.emptyText, { color: colors.text.body }]}>{t('Connect to a community to see your Home.')}</Text>
                    <HomeButton colors={colors} primary text={t('Connect')} onPress={() => router.push({ pathname: '/(tabs)/settings', params: { section: 'advanced' } })} />
                </View>
            );
        } else if (status === 'offline') {
            empty = (
                <View style={st.empty}>
                    <Text style={[st.emptyText, { color: colors.text.body }]} accessibilityLiveRegion="polite">
                        {t("Couldn't reach your community yet. Home fills in when it answers.")}
                    </Text>
                    <View style={s.buttonRow}>
                        <HomeButton colors={colors} primary text={t('Try again')} onPress={() => void refresh('pull')} testID="home-retry" />
                        <HomeButton colors={colors} text={t('Open the Market')} onPress={() => router.navigate('/(tabs)/market')} />
                    </View>
                </View>
            );
        } else {
            empty = (
                <View style={st.empty} accessibilityLiveRegion="polite">
                    <ActivityIndicator color={colors.text.secondary} />
                    <Text style={[st.emptyText, { color: colors.text.secondary }]}>{t('Getting your Home…')}</Text>
                </View>
            );
        }
    }

    const menuName = menuCard && answer ? cardCaption(menuCard.type, answer) : '';

    return (
        <FabBandContext.Provider value={band}>
            <View ref={rootRef} onLayout={() => { drag.onRootLayout(); measureScene(); }} style={{ flex: 1, backgroundColor: colors.surface.page }}>
                <ScrollView
                    ref={scrollRef}
                    onScroll={onScroll}
                    scrollEventThrottle={32}
                    // Off while a card is carried, so the list never takes the finger (the hold began with it still).
                    scrollEnabled={drag.scrollEnabled}
                    onContentSizeChange={(_w, h) => { drag.setContentHeight(h); setBandVersion(v => v + 1); }}
                    contentContainerStyle={[st.content, { paddingBottom: fabClearanceDp(fontScale) }]}
                    // Off with it: Android's swipe-to-refresh wraps the list, ignores the list's own scrollEnabled and the drag's
                    // block, and would take a card carried down from the top (#2895 review).
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPull} enabled={drag.scrollEnabled} />}
                    testID="home-scroll"
                >
                    <PageTitle title={t('Home')} testID="page-title-home" />
                    {/* Looking around with no account (slice S12, utils/look-around.ts): nothing is kept until Join. */}
                    {lookingAround && <LookAroundCard colors={colors} />}
                    <KeyMovedCard colors={colors} />
                    {/* The phone followed its community to another of its addresses by itself: one line, once (addresses S4). */}
                    <AddressLine colors={colors} />
                    {/* The community changed where members' copies go since this account last saw it (vault rethink VR2). */}
                    {!lookingAround && <CopiesRuleCard colors={colors} />}
                    {offlineNote && (
                        <Text style={[st.offline, { color: colors.text.secondary }]} accessibilityLiveRegion="polite" testID="home-offline-note">
                            {t("Couldn't reach your community; showing what we had.")}
                        </Text>
                    )}
                    {saveNote && (
                        <View style={[st.hint, { marginTop: 0, borderColor: colors.accent.border, backgroundColor: colors.accent.tint }]} testID="home-save-search-note">
                            <Text style={[st.hintText, { color: colors.text.body }]}>{saveNote}</Text>
                            <Pressable onPress={() => setSaveNote(null)} style={st.hintClose} accessibilityRole="button" accessibilityLabel={t('Close this note')}>
                                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.accent.primary }}>✕</Text>
                            </Pressable>
                        </View>
                    )}
                    {answer?.me?.standing === 'suspended' && (
                        <Text style={[st.offline, { color: colors.text.body }]} testID="home-suspended-note">
                            {t('Your account here is paused for now. You can still read your own messages, deals and Beans.')}
                        </Text>
                    )}
                    {empty}
                    {/* Home's once card (slice N1h): the join's ask once, for a member already in or a restore on a new phone, at the
                        top of Home and above the cards, so their places in the list stay as Arrange measures them. In Arrange it
                        stays where it is, quiet like every card's inside, so the bar is all that Arrange puts above the cards and
                        the member's place holds (review of #3343). */}
                    {onceMayNow && once?.up && answer && (
                        <NotifyAskCard
                            words={notifyOnceWords({ global: answer.profile === 'global', community: answer.cards.community?.name })}
                            colors={colors}
                            busy={onceBusy}
                            onTurnOn={onceTurnOn}
                            onLater={onceLater}
                            quiet={arrangeOn}
                        />
                    )}
                    {/* Home's card while something of the member's is live (slice N3), in the once card's slot: never with it or with
                        the way-back card (`homeCardLive`, read again here so a card that comes up hides it in the same frame), and kept
                        through a re-read. In Arrange it stays, quiet, as the once card does, so the cards under it keep their places. */}
                    {homeCardLive && answer && (
                        <NotifyHomeCard
                            words={notifyHomeWords(homeCardLive)}
                            colors={colors}
                            busy={homeBusy}
                            onTurnOn={homeTurnOn}
                            onAway={homeAway}
                            quiet={arrangeOn}
                        />
                    )}
                    {/* Above the cards, not among them: the cards' places inside the list (`cardY`) are the same as on Home. */}
                    {arrangeOn && <ArrangeBar colors={colors} notOnAccount={notOnAccount ? t(LINES.notOnAccount) : null} onHeight={onArrangeBar} />}
                    <Animated.View onLayout={e => { listY.current = e.nativeEvent.layout.y; }} testID="home-list" style={{ opacity: reveal, transform: [{ translateY: reveal.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }}>
                        {/* The community card is always last (`FIXED_LAST`), so Home is these cards and then it. Each stays in its own slot of this
                            list in both states: React must not rebuild a card that Arrange only quiets (the bodies of tool cards and of Find your
                            community hold what they have read), so the community card is not moved to another parent when Arrange opens. */}
                        {communityWelcomeAfter === null && communityWelcome}
                        {communityWelcomeAfter === null && giftHome}
                        {drawnCards.map(listed)}
                        {beansPreviewCard && beansCardUnder === null && <YourBeansPreviewCard colors={colors} quiet={arrangeOn} />}
                        {arrangeOn && (
                            <>
                                <ArrangeStrip rows={stripRows} colors={colors} />
                                <ArrangeAddTile colors={colors} onPress={() => setAddOpen(true)} tileRef={addTileRef} />
                            </>
                        )}
                        {list.filter(c => c.type === 'community').map(listed)}
                        {arrangeOn && <ArrangeReset colors={colors} onPress={() => {
                            if (tips?.dismissedAt) onTipsOn();
                            // Undo puts back the Home from before, as it was drawn (a Home never saved: its default list). A second
                            // Reset while the line is up keeps the first one's Home: the list now is already the reset one.
                            const before = layoutRef.current ?? defaultHomeLayout();
                            setUndoReset(u => u ?? { was: before });
                            changeLayout(resetLayout(layoutRef.current, Date.now()));
                        }} />}
                        {arrangeOn && undoReset && (
                            <ArrangeResetUndo
                                colors={colors}
                                onUndo={() => { const was = undoReset.was; setUndoReset(null); changeLayout({ ...was, updatedAt: new Date().toISOString() }); }}
                                onClose={() => setUndoReset(null)}
                            />
                        )}
                    </Animated.View>
                </ScrollView>

                {ghostCard && answer && (
                    <ArrangeGhost
                        x={drag.ghostX}
                        y={drag.ghostY}
                        caption={ghostCard.type === 'tips' && tipsView ? tipsCaption(tipsView) : cardCaption(ghostCard.type, answer)}
                        hue={homeCardHue(ghostCard)}
                        colors={colors}
                        dark={theme === 'dark'}
                        width={Math.max(0, winW - 2 * HOME_GUTTER_DP)}
                    />
                )}

                {arrangeOn ? (
                    // Done takes the floating button's place, and never steps aside: it is the way out.
                    <Pressable accessibilityRole="button" accessibilityLabel={t(ARRANGE_WORDS.done)} style={[st.fab, { backgroundColor: colors.action.fab }]} onPress={endArrange} testID="home-arrange-done">
                        <Text style={{ color: colors.text.inverse, fontSize: 13, fontWeight: '800', letterSpacing: 0.5 }}>{t('Done')}</Text>
                    </Pressable>
                ) : (
                    <>
                        {!fabAside && (
                            <Pressable accessibilityRole="button" accessibilityLabel={t('Add a post')} style={[st.fab, { backgroundColor: colors.action.fab }]} onPress={() => setPostPicker(true)} testID="home-add-post">
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <Text style={{ color: colors.text.inverse, fontSize: 20, fontWeight: '400', marginTop: -2 }}>+</Text>
                                    <Text style={{ color: colors.text.inverse, fontSize: 13, fontWeight: '800', letterSpacing: 0.5 }}>{t('ADD POST')}</Text>
                                </View>
                            </Pressable>
                        )}
                    </>
                )}

                <HomeCardMenu
                    visible={!!menuCard}
                    name={menuName}
                    label={menuCard && answer ? cardLabelName(menuCard, answer.profile) : undefined}
                    colors={colors}
                    canRemove={!!menuCard && canRemoveCard(menuCard.type, pins)}
                    onSettings={menuCard && homeCardType(menuCard.type)?.readSettings && menuCard.type !== 'tools' ? () => openSettings(menuCard) : undefined}
                    onArrange={() => { if (menuCard) startArrange(menuCard.id); }}
                    onRemove={() => { if (menuCard) onRemoveCard(menuCard); }}
                    onClose={() => setMenuFor(null)}
                    returnTo={menuCard ? menuRef(menuCard.id) : undefined}
                />
                <AddCardSheet
                    visible={!!picker}
                    groups={picker?.groups ?? []}
                    full={!!picker?.full}
                    colors={colors}
                    onAdd={onPick}
                    onClose={() => setAddOpen(false)}
                />
                {giftIdeas.sheet}
                <StarterOffersSheet
                    visible={starterOpen}
                    sheet={starter}
                    colors={colors}
                    onPick={onStarterPick}
                    onOther={onStarterOther}
                    onClose={() => setStarterOpen(false)}
                />
                <CardSettingsSheet
                    visible={!!settingsFor && tailor}
                    type={settingsFor?.type ?? null}
                    settings={settingsFor?.settings}
                    mode={settingsFor?.mode ?? 'add'}
                    // A distance needs a point the node measures from: the member's area, or the phone's place (global only).
                    hasPoint={!!place || !!answer?.me?.area}
                    chats={settingsFor?.type === 'chat' ? { ...chatRows, onHome: chatsOnHome(listOf(layout), settingsFor.mode === 'save' ? settingsFor.id : undefined) } : undefined}
                    colors={colors}
                    onDone={onSettingsDone}
                    onClose={() => setSettingsFor(null)}
                />
                <NewPostTypeSheet
                    visible={postPicker}
                    onClose={() => setPostPicker(false)}
                    onSelect={type => {
                        const target = composeTargetFor(type);
                        if (target === 'poll-modal') { setPollModal(true); return; }
                        if (target === 'event-modal') { setEventModal(true); return; }
                        if (target === 'knowledge-screen') { router.push('/learn/new'); return; }
                        // The Offer/Need form is its own screen, which takes the chosen type in the link (as the Market's).
                        router.push({ pathname: '/new-listing', params: { newPost: type } });
                    }}
                />
                <NewPollModal visible={pollModal} onClose={() => setPollModal(false)} onSuccess={() => void refresh('again')} />
                <NewEventModal visible={eventModal} onClose={() => setEventModal(false)} onSuccess={() => void refresh('again')} />
                <CommunityShapeSheet
                    // The features, and who decides a removal, which a member's Home says beside them (removal jury J3).
                    features={shapeFeaturesOf(answer)}
                    visible={shapeSheetOpen}
                    onClose={() => setShapeSheetOpen(false)}
                />
                <HowBeansSheet visible={howBeansOpen} deals={answer?.features.escrow !== false} colors={colors} onClose={() => setHowBeansOpen(false)} />
                {/* A member's first local community: bring their global listings (utils/bring-listings.ts). Then, with
                    nothing more on it, the listing they asked to join from (utils/listing-after-join.ts), once. */}
                {!lookingAround && <BringListingsSheet onQuiet={openListingAfterJoin} />}
                {manage.dialog}
            </View>
        </FabBandContext.Provider>
    );
}

const st = StyleSheet.create({
    // Room under the last card for the floating button, so every card can scroll clear of it.
    content: { paddingBottom: 110 },
    empty: { marginHorizontal: 16, marginTop: 24, alignItems: 'center', gap: 12 },
    emptyText: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
    offline: { marginHorizontal: 16, marginBottom: 8, fontSize: 13, lineHeight: 18 },
    hint: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginTop: -4, marginBottom: 10, borderWidth: 1, borderRadius: 12, paddingLeft: 12 },
    hintText: { flex: 1, fontSize: 13, lineHeight: 18, paddingVertical: 8 },
    hintClose: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
    // The card being carried, where it would land (design §2.3): its inside, already quiet at 65 %, comes to about 40 %.
    lifted: { opacity: 0.6 },
    // Its ring: 2 dp, dashed, in its ink, round the card's own frame (the gutters, and the 10 dp under it).
    liftedRing: { position: 'absolute', top: -2, bottom: 8, left: HOME_GUTTER_DP - 2, right: HOME_GUTTER_DP - 2, borderRadius: 16, borderWidth: 2, borderStyle: 'dashed' },
    fab: {
        position: 'absolute', bottom: 32, right: 24, paddingVertical: 14, paddingHorizontal: 20, borderRadius: 28,
        shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 6, elevation: 8, zIndex: 100,
    },
});
