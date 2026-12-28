/**
 * Home, the screen that isn't the Market (scratch/global-node/DESIGN-home-dashboard-fable.md, slice H3): a short list of
 * cards a member lands on, top to bottom answering what needs me, what's alive around me, what could I do next. Each
 * card is two or three lines and one tap into a screen that already exists; a card with nothing to say takes no space.
 * In the global lobby the same page is a visitor's Home: the Join card, then the public cards (§5.3).
 *
 * - **One request.** The whole screen is GET /api/home (lib/api.ts getHome), signed for a member, unsigned for a visitor.
 *   The node tags it, so an unchanged Home is a 304 (§5.2). The last answer is kept in IndexedDB (lib/home-cache.ts) and
 *   drawn at once while the node is asked again; offline, it stays, and the page says so.
 * - **When it asks again:** on landing, on coming back to the tab, once after a doorbell (a sync, a live post, a notice;
 *   debounced 3 s), once the member's notices are marked seen, when a layout change shows a card the answer in hand
 *   wasn't built for (made here, or the account's newer layout arriving in an answer), and a 120 s safety poll while the
 *   tab is in front. Never a per-card timer.
 * - **Sign-out in another tab** (lib/account-epoch.ts): this page drops the member's Home at once, reads nothing more as
 *   them and writes nothing back; a clear that keeps the account (Force Clear, leaving a community) is read afresh. A
 *   tab that missed the news finds it at the start of its next read or write, and that call stops there: what the page
 *   held went with the news, so nothing of it is kept or sent (PR #1479's review, round 3).
 * - **The card frame** (CARD-FRAME §1–§2): "…" on a card (Settings… · Arrange · Remove), Add a card
 *   (components/AddCardDialog.tsx) and Arrange on the community card; the version-2
 *   list is saved on the account (`home.layout`) with this browser's copy. Which copy stands, what is asked and every edit
 *   are lib/home-layout.ts, the phone's rules (apps/native/utils/home-cards.ts).
 * - **Arrange** (DESIGN-home-arrange-in-place-fable.md §2, slice A1): one way to move a card, on the card. Holding a band,
 *   "…" → Arrange or Arrange › leaves Home exactly as it is: every drawn card stays full size in its own cell, with ↑ ↓ on
 *   its band in place of Tune and "…" and its body gone quiet until Done. The cards with nothing to show wait in one strip
 *   under them, with Remove (components/ArrangeStrip.tsx). Every move is saved as it is made, through `moveCard`, so Done
 *   (or Escape) only brings the taps back. The DOM is still the member's order.
 * - **A wide screen** (scratch/global-node/DESIGN-home-wide-and-content-fable.md D1, slice W2): the cards stand in as many
 *   320–576 px columns as the page's own width holds, up to three, row first in the saved order; Needs you and the
 *   community card span the row. A phone's width is one column, as before. Auto only: a saved choice of columns is W0's.
 * - **Interests** (§4.3): the chips save on the account and in this browser's Market (`bp_fav_categories`); a tap reorders
 *   the Market card in place, the same second.
 * - **No dark patterns** (§6.3): real numbers or nothing, amber (never red) only for what waits on the member, nothing
 *   tier-locked, examples always say Example, nothing here blocks the app or waits on the network to draw.
 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { focusObjectPosition } from '../lib/photo-focus';
import { HOME_DECIDE_ROWS_MAX, TIPS_DONT_SHOW, TIPS_DONT_SHOW_LABEL, allTipsSeen, dismissTips, emptyTipsRecord, findGuidePage, localDay, nextTip, readTipsRecord, restartTips, tipNow, tipOnLanding, tipText, tipsCaption, tipsFor, tipsNextLabel, type TipsRecord, ARRANGE_WORDS, arrangeMovedLine, homeCardHue, homeCardType, readDecideSettings, readSearchSettings, readToolsSettings, type CardHue, SAVE_SEARCH_NOT_NOW, saveSearchLine, saveSearchState, type HomeSearchSettings, communityAnswersLine, currentLanguage, FIND_COMMUNITY_WORDS, formatCount, formatDate, inviteAskNoticeHere, knockStillAnswerable, t, tn, word, communityShapeRow, type CommunityShapeFeatures, starterSheet, type PricingGuideItem, type StarterRow, formatHundredths, decisionShownTitle } from '@beanpool/core';
import type { BeanPoolIdentity } from '../lib/identity';
import { billDoor } from '../lib/bill-door';
import { KNOCK_MESSAGES, cancelKnock, communityOrigin, forgetKnock, markYesSeen, readKnockStatus, rememberedKnocks, yesMark, yesSeenMarks, type KnockStatusResult, type RememberedKnock } from '../lib/knock';
import { useKnockStatuses } from '../lib/use-knock-statuses';
import { YesJoin } from '../components/YesJoin';
import { TellMeCard } from '../components/TellMeCard';
import { readWebPushPin, stopTellingMeAtHome, tellMeAtHome } from '../lib/web-push';
import { holdInView } from '../lib/hold-in-view';
import { noteYesAnswers } from '../lib/yes-bell';
import { forgetHandedOver, handedOverHere } from '../lib/handoff';
import { isPhoneBrowser } from '../lib/global-entry';
import { getConversations, getHome, getNodeApiUrl, getYourGroups, groupKeysNet, markNoticesSeen, myNodeRoleOnce, saveHomePreferences, watchPlace } from '../lib/api';
import { groupKeyring } from '../lib/group-chat-keys';
import { indexedDbGroupLockStore } from '../lib/group-chat-lock-store';
import { groupIdKey, lockedGroupsOrNull } from '../lib/group-hold';
import { isKnownDmConversation } from '../lib/dm-guard';
import { ledgerPeerName, readChatSettings, homeChatPicked, createHomeBellSettle, HOME_BELL_SETTLE_MS } from '@beanpool/core';
import { LEARN_HOME_WORDS, nodeNeedsWords, learnFigureCount, learnHomeLines, forumOn, forumPublicOn, pollClosesWords } from '@beanpool/core';
import type { ChatPickRow } from '../components/AddCardDialog';
import { useCommunityInfo } from '../lib/features';
import { onConversationRead } from '../lib/conversation-read';
import { StartCommunityScreen } from '../components/StartCommunityScreen';
import { PlaceCircleCard } from '../components/PlaceCircleCard';
import { AskedCommunity } from '../components/AskedCommunity';
import { AskToJoin } from '../components/AskToJoin';
import {
    NOTICES_SEEN_EVENT, beansAmount, beansLines, cardTitle, closesIn, closesWords, communityFacts, communityLine, communityName, dealStatusLine, dealTitleLine,
    askedFacts, dealsLine, decideLine, decideDoorLines, DECIDE_DOOR, distanceText, enterpriseLatestLine, findBody, findListed, findOffersStart, frameOf, groupLastLine, homeEventRepeats, homeEventWhen, homeEventWhere, isHomeCardId,
    joinedLine, monthSummaryLine, nearbyLine, notAnsweringLine, probationSentence, promiseLine, pulseByLine, searchCardFor, shownFrame, shownLayout, skyOf,
    pinnedFirst, starredFirst, stepLines, tierWords, toggleInterest, tourOverFor, usePhoneAppCardDue, wayBackOf, SKY_NO_PLACE_LINE, WELCOME_ALONE, GIFT_ROW,
    CHAT_CARD_WORDS, chatCardFor, chatLineText, chatLinesShown, type ChatOpeners,
    type HomeAnswer, type HomeCardId, type HomeCards, type HomeMarketItem, type HomeNeedItem, type NeedsItem, type StepLine,
    type HomeFind,
} from '../lib/home-cards';
import {
    FIXED_FIRST, FIXED_LAST, HOME_COLUMN_GAP, HOME_COLUMN_MAX, HOME_HINT_LINE, HOME_PACK_ROW_HEIGHT, SEARCH_OFFLINE_LINE, addCard, addedLine, arrangeCards, askPinned, canMoveCard, moveCardTo, reorderIds,
    canRemoveCard, cardLabelName, cardName, cardOnNode, columnsFor, gridWidth, searchEmptyLine, searchFirstLine, cardOrder, cardsToAsk, changeCardSettings,
    listOf, moveCard, packHome, pickLayout, pickerGroups, placeLifted, pinnedCards, readLayout, removeCard, removedLine, LEARN_OPENS, isArrivingCard, keepCard,
    resetLayout, undoResetLayout, RESET_DONE_LINE, sameList, settleHeights, dismissSafety, dismissWelcomeFrom, dismissGift, type FrameAnswer, type HomeCardInstance, type HomeLayoutV2, type PackHeight, type PackableCard,
} from '../lib/home-layout';
import { useArrangeDrag, type HeldPress } from '../lib/arrange-drag';
import { homeCacheKey, readCachedHome, writeCachedHome } from '../lib/home-cache';
import { markHomeInflight, recordHomeAnswer } from '../lib/home-store';
import { settleInterests, shareInterests } from '../lib/home-interests';
import { accountEpoch, accountEpochHolds, onAccountEpochEnd } from '../lib/account-epoch';
import { onSocketOpen, onSyncActivity, onSystemAnnouncement } from '../lib/sync';
import { onLivePostChange } from '../lib/live-posts';
import { withJitter } from '../lib/jitter';
import { loadRadiusSettings } from '../lib/geo';
import { sentCentre } from '../lib/listings-near';
import { resolveImageUrl } from '../lib/avatar';
import { resolvePulseThumbnailUrl } from '../lib/pulse';
import { getBundledGuide, loadBundledGuide } from '../lib/guide';
import type { Guide } from '@beanpool/core';
import { ASKED_PUSH_WORDS, askedPushOn, copyPriceLine, eventCopyOf, freePriceWords, notifyInterestsPromise, shapeFeaturesOf } from '@beanpool/core';
import { perItemCard, perItemLines } from '@beanpool/core';
// The chips a member can star here: core's one list, as the node names it (features.interestIds, #3408).
import { interestsShown as interestChipsFor } from '@beanpool/core';
import { BeansText } from '../components/BeansText';
import { ShopHomeBody } from '../components/shop/ShopHomeBody';
import type { ShopHomeCard } from '../lib/shop';
import { standingFromRefusal } from '../lib/standing-refusal';
import { isNodeTooOldError } from '../lib/node-version-gate';
import {
    endTourLayout, resumeStep, startCardButton, tourRecord, tourSteps, type TourProgress,
} from '@beanpool/core';
import { defaultHomeLayout, firstStepsCount, firstStepsLeft, readerMayInvite, welcomeDrawn, welcomeFacts, welcomeShape, welcomeTileLines, WELCOME_TILE_WORDS } from '@beanpool/core';
import { COMMUNITY_WELCOME_DISMISSED_KEY, communityWelcomeAgainLine, communityWelcomeCard, communityWelcomeWords } from '@beanpool/core';
import { CommunityWelcomeAgain, HomeWelcomeRow, type CommunityWelcomeProps } from '../components/HomeWelcome';
import { HomeGiftCard, ideaDraft, useIdeasGuide } from '../components/GiftCard';
import { noteGiftContext, offerThatOpened, peekGiftThanked, showGiftMoment, takeGiftThanked } from '../lib/gift-moment';
import { GIFT_THANKED_KEY, giftCard, giftFactsOf, giftIdeasSheet } from '@beanpool/core';
import {
    keepPendingTourRecord, lendTourHome, offerTour, pendingTourRecord, readProgress, startTour, takePendingEnd, takeTourAgain, tourRecordRefused, useTour,
} from '../lib/tour-store';
import { MARKETPLACE_CATEGORIES_BY_ID } from '../lib/marketplace';
import { CategoryTile } from '../components/CategoryTile';
import { ListPhoto } from '../components/ListPhoto';
import { EXAMPLE_LISTINGS, EXAMPLE_WORDS, exampleLabel } from '../lib/example-listings';
import { VISITOR_WORDS } from '../lib/visitor-lobby';
import { ForumVisitorHome } from '../components/forum/ForumVisitorHome';
import { LINK_WORDS } from '../components/forum/ForumLinks';
import { FORUM_VISITOR_WORDS, notifyJoinWords } from '@beanpool/core';
import { NotifyAsk } from '../components/NotifyAsk';
import { useNotifyBrowser, useNotifyLine } from '../components/NotifyLine';
import { useNotifyOnce } from '../lib/use-web-push-member';
import { notifyPrompterHere } from '../lib/web-push';
import { ArrangeControls, CardBody, CardMenu, HomeCard, HomeLine, HomeMore, PackedBlock, liftedStyle, packedHeight, useCardContainer, type ArrangeBand } from '../components/HomeCard';
import { LearnHomeBody } from '../components/LearnHomeBody';
import { ArrangeStrip, type StripRow } from '../components/ArrangeStrip';
import { AddCardDialog, CardSettingsDialog } from '../components/AddCardDialog';
import { StarterOffersDialog } from '../components/StarterOffersDialog';
import { type ComposerDraft } from '../tools/builder';
import { readPricingGuide } from '../lib/starter-offers';
import { CommunityShapeModal } from '../components/CommunityShapeModal';
import { HowBeansSheet } from '../components/HowBeansSheet';
import { OneWayBackCard } from '../components/OneWayBack';
import { keepWordsOnAccount, resendWordsKept, wordsSaidHere } from '../lib/words-kept';
import { UsePhoneAppCard, isUsePhoneAppDismissed } from '../components/UsePhoneAppCard';
import { AddButton } from '../components/AddButton';
import { useWideScreen } from '../lib/useWideScreen';
import { ToolHomeCard } from '../tools/home-card';
import { YourToolsCard } from '../tools/your-tools-card';
import { toolOfCard } from '../tools/cards';
import { AddressSearch } from '../components/AddressSearch';
import {
    FIND_TOWN_SEARCH_WORDS, NOT_HERE_TYPE_YOUR_TOWN, PLACE_CIRCLE_WORDS, PLACE_WATCH_LIMIT_CODE, TYPE_YOUR_TOWN, circleDemandLine, circleWaitingLine, placeWatchLimitLine, type AddressResult, type AddressSearchWords,
} from '@beanpool/core';

/**
 * A doorbell about the member themself is re-read this long after the last one, so a burst of changes is one read (§5.2).
 * One that reached every tab near a listing at once waits this tab's own random 3 to 15 s instead (@beanpool/core
 * createHomeBellSettle), so a hundred tabs do not ask in the same second.
 */
export const HOME_DOORBELL_DEBOUNCE_MS = HOME_BELL_SETTLE_MS;

/** Find your community's town links ("or type your town", "change", "Cancel"): the link and accent roles, light and dark. */
/** The find card's buttons, as its Share my area. */
/** A Home tile's crop with no focus: the Market grid's (core market-card-shell.ts photo.grid), 50% across, 33% down. */
const HOME_TILE_CROP = { objectPosition: '50% 33%' } as const;
const FIND_ACTION = 'w-full min-h-[44px] px-4 rounded-xl border border-nature-300 dark:border-nature-700 bg-transparent text-sm font-bold text-nature-900 dark:text-white cursor-pointer break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500';
/** "Tell me when one starts here", in the phone's words where it has them (FindCommunityBody); t(WATCH_WORDS.…) where shown. */
export const WATCH_WORDS = {
    done: word("Done. You'll be told when a community starts near here."),
    joinFirst: word('Join first: being told is kept for a member. Join is at the top of this page.'),
    needsPlace: word('Share your area or type your town first, so we know where "here" is.'),
} as const;
const TOWN_LINK = 'min-h-[44px] px-1 border-0 bg-transparent text-sm font-semibold underline text-link cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill';
const HOME_CARD_IN_STYLE = '@keyframes home-card-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }';
/** The safety poll while the tab is in front (§5.2: the 120 s the header runs on the phone). */
export const HOME_SAFETY_POLL_MS = 120_000;
/** Back in front after this long, Home asks again. */
const HOME_RETURN_STALE_MS = 30_000;
/** The socket's first sync, right after it opens, is not a change when Home was read this recently. */
const SOCKET_OPEN_QUIET_MS = 10_000;

export const HOME_HINT = HOME_HINT_LINE;
/** The sentences this page keeps in one place and says where they are shown: marked with word(), translated by t(HOME_WORDS.x). */
const HOME_WORDS = {
    offline: word("Couldn't reach your community; showing what we had."),
    failed: word("Couldn't reach your community. Your other tabs still work."),
    signedOut: word('You signed out of this browser in another tab. Reload this page to carry on.'),
    tipsDone: word('That was the last tip. Add a card brings them back.'),
};
export const HOME_OFFLINE = HOME_WORDS.offline;
export const HOME_FAILED = HOME_WORDS.failed;
/** The member signed out in another tab: this page shows and keeps nothing of theirs any more. */
export const HOME_SIGNED_OUT = HOME_WORDS.signedOut;
/** Said politely once a card is hidden: where it went, and how it comes back. */
/** Said politely when Done on the last tip takes the Tips card away. */
export const TIPS_DONE_WORDS = HOME_WORDS.tipsDone;
/**
 * The lines lib/ (home-cards.ts, home-layout.ts) and core (the town search's) keep as word() keys, in the member's language
 * where Home draws them.
 */
const LIB_LINES = {
    skyNoPlace: SKY_NO_PLACE_LINE, hint: HOME_HINT_LINE, resetDone: RESET_DONE_LINE, searchOffline: SEARCH_OFFLINE_LINE,
    typeYourTown: TYPE_YOUR_TOWN, notHereTypeYourTown: NOT_HERE_TYPE_YOUR_TOWN,
    tipsDontShow: TIPS_DONT_SHOW, tipsDontShowLabel: TIPS_DONT_SHOW_LABEL, saveSearchNotNow: SAVE_SEARCH_NOT_NOW,
} as const;
/** Core's FIND_TOWN_SEARCH_WORDS as the town search draws them, in the member's language (made where drawn). */
const findTownWords = (): AddressSearchWords => ({
    label: t(FIND_TOWN_SEARCH_WORDS.label),
    placeholder: t(FIND_TOWN_SEARCH_WORDS.placeholder),
    unavailable: t(FIND_TOWN_SEARCH_WORDS.unavailable),
    noMatches: t(FIND_TOWN_SEARCH_WORDS.noMatches),
    source: t(FIND_TOWN_SEARCH_WORDS.source),
    pickLabel: FIND_TOWN_SEARCH_WORDS.pickLabel,
});

/** A request the community has said yes to (the card says so in the polite region above the waiting cards). */
const yesOf = (st: KnockStatusResult | null | undefined): boolean => !!st?.ok && st.value.status === 'approved';

const revealKey = (pk: string) => `beanpool_home_revealed_${pk}`;
const hintKey = (pk: string) => `beanpool_home_hint_closed_${pk}`;
/** The Tips card's record (@beanpool/core home-tips.ts), per account in this browser, never on the account. */
export const tipsKey = (pk: string) => `beanpool_home_tips_${pk}`;

function readFlag(key: string): boolean {
    try { return localStorage.getItem(key) === '1'; } catch { return true; }
}
/** A member's own flag: never written once their account has left this browser (lib/account-epoch.ts). */
function writeFlag(key: string): void {
    if (!accountEpochHolds()) return;
    try { localStorage.setItem(key, '1'); } catch { /* a private window: shown again next time */ }
}
/** A private window that keeps nothing starts the tips at the first one each visit. */
function readTips(pk: string): TipsRecord {
    try {
        const raw = localStorage.getItem(tipsKey(pk));
        return readTipsRecord(raw ? JSON.parse(raw) : null);
    } catch { return emptyTipsRecord(); }
}
/** Written only while the member's account is still in this browser (lib/account-epoch.ts), as the flags above. */
function writeTips(pk: string, record: TipsRecord): void {
    if (!accountEpochHolds()) return;
    try { localStorage.setItem(tipsKey(pk), JSON.stringify(record)); } catch { /* a private window: not kept */ }
}
function reducedMotion(): boolean {
    try { return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return true; }
}

/** A card that spans the grid's row: Needs you at the top, the community card at the bottom, and the notes under the first card. */
const FULL_ROW: React.CSSProperties = { gridColumn: '1 / -1' };
/**
 * Needs you and the community card are full rows of the grid; so is the welcome's row (BeanPool's tile and the community's
 * welcome, DESIGN-onboarding-home-landing-fable.md §5: "the tile takes a whole row of the packed grid"); every other card
 * is one cell (D1, D3). Credit someone gave the member stands under the welcome as a whole row too: the web's wide card,
 * Marty's whole sentence and the five ideas in one line of chips (DESIGN-credit-unlock-offer-fable.md §2.5, the mockup's web card).
 */
const spansRow = (type: string) => type === FIXED_FIRST || type === FIXED_LAST || type === 'start' || type === WELCOME_ALONE || type === GIFT_ROW;
/** The one-time hint, when it stands in the grid, packed as a full row of it. */
const NOTE_HINT = 'note-hint';
/** Arrange's + Add a card tile, packed as a full row under the strip. */
const ARRANGE_ADD = 'arrange-add';
/** Arrange's strip of the cards with nothing to show now: a full row, packed after every drawn card. */
const ARRANGE_STRIP = 'arrange-strip';
/** The room left under Arrange's bar when a card or a control is brought into view. */
const ARRANGE_CLEAR_PX = 8;
/** Which packed child a child of the grid is, by the testids the page gives them; an element that is none has no id. */
function packIdOf(el: Element): string | null {
    const testId = el.getAttribute('data-testid') ?? '';
    if (testId === 'home-hint') return NOTE_HINT;
    if (testId === 'home-arrange-tile') return ARRANGE_ADD;
    if (testId === 'home-arrange-strip') return ARRANGE_STRIP;
    return testId.startsWith('home-card-') ? testId.slice('home-card-'.length) : null;
}

/**
 * How many columns Home's cards stand in (DESIGN-home-wide-and-content-fable.md D1, slice W2; Auto only): the page's own
 * width inside its gutters (lib/home-layout.ts columnsFor), measured before the first paint and again whenever it changes
 * (the window, the sidebar). A browser without ResizeObserver follows the window.
 */
function useHomeColumns(): [(el: HTMLDivElement | null) => void, number] {
    const [el, setEl] = useState<HTMLDivElement | null>(null);
    const [cols, setCols] = useState(1);
    useLayoutEffect(() => {
        if (!el) return;
        const measure = () => {
            const cs = getComputedStyle(el);
            setCols(columnsFor(el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)));
        };
        measure();
        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', measure);
            return () => window.removeEventListener('resize', measure);
        }
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, [el]);
    return [setEl, cols];
}

/**
 * The point "near you" is measured from: one shared or typed here (`coarse` already), or the centre the Market was given,
 * held as picked with its radius (`radiusKm`) and only ever sent through sentPoint.
 */
type HomePoint = { lat: number; lng: number; radiusKm?: number };

/** The centre the Market was given in Distance, with its radius; one with no radius kept is measured by Home's own. */
function marketPoint(): HomePoint | null {
    const r = loadRadiusSettings();
    if (!r || !Number.isFinite(r.lat) || !Number.isFinite(r.lng)) return null;
    return { lat: r.lat, lng: r.lng, radiusKm: Number.isFinite(r.radiusKm) && r.radiusKm > 0 ? r.radiusKm : Infinity };
}

/**
 * Home's point as the node is sent it. The Market's centre goes only as precisely as the least Home measures from it
 * needs, by the Market's and the Map's own rule (lib/listings-near sentCentre): its radius, or a saved search's distance
 * on `list` when that is less (a 10 km setting goes to 2 decimals, a search within 1 km to 3). Never as picked: the read
 * is a query string, every landing and every 2 minutes (N5, review of #2363). One shared or typed here goes as it is.
 */
function sentPoint(p: HomePoint | null, list: HomeLayoutV2 | null): { lat: number; lng: number } | null {
    if (!p) return null;
    if (p.radiusKm === undefined) return { lat: p.lat, lng: p.lng };
    const searchKms = (list?.cards ?? []).flatMap(c => (c.type === 'search' ? [readSearchSettings(c.settings).km ?? Infinity] : []));
    return sentCentre(p, Math.min(p.radiusKm, ...searchKms));
}

/** A shared position, rounded to 0.1° (about 11 km): enough for "near you", never a doorstep. */
const coarse = (n: number) => Math.round(n * 10) / 10;

/**
 * A listing's price in words: Beans to the cent ("33.33", never a float's "20.299999999999997"). English groups thousands
 * as it always has, a fraction's too ("1,234.5"); every other language writes the digits alone with its own decimal sign
 * (formatCount: "1.500" reads as 1.5 in pt and es).
 */
function priceWords(price_c: number): string {
    return tn(price_c / 100, '{n} Bean', '{n} Beans', { n: formatHundredths(price_c) });
}

export interface HomeVisitor {
    /** The lobby's Join card, drawn first (§3.2 (c)). */
    joinCard: ReactNode;
    beans: boolean;
}

interface Props {
    identity: BeanPoolIdentity | null;
    /** The global lobby's visitor Home. */
    visitor?: HomeVisitor;
    /**
     * Into the screens that already exist: 'marketplace' (a post), 'map', 'map-post', 'projects', 'messages' (a
     * conversation), 'people', 'people-community', 'people-invites', 'ledger', 'pulse', 'enterprise' (its key),
     * 'settings-profile', 'guide' (a page of the members' guide, by slug: the Tips card's Read more). The lobby takes
     * 'marketplace' and 'map' only.
     */
    onNavigate: (tab: string, contextId?: string, txId?: string) => void;
    /**
     * The composer, opened with an Offer filled in (App's `openComposerFromTool`, the tools' door): a row of "What could you
     * offer?". Nothing is posted until the member taps Post. Without it the dialog's rows open the blank composer.
     */
    onComposer?: (draft: ComposerDraft) => void;
    /** The safety card's "Show my 12 words" and First steps' line: Settings' Your way back in. */
    onSeeWords?: () => void;
    /**
     * A community the member came to ask to join (`/?ask=<host>`, front doors S15): the Find card opens on it, or, where
     * Home draws no Find card, it stands above the cards.
     */
    askedCommunity?: string | null;
    /** Its ✕: the Find card as usual. */
    onAskedCommunitySeen?: () => void;
    /**
     * A click on the notice of a community this member asked from here (global yes Y2, lib/knock-landing.ts): its address.
     * Home brings that community's row on the Find card into view, its Join in focus when it said yes; then `onKnockRowSeen`.
     */
    knockRow?: string | null;
    onKnockRowSeen?: () => void;
    /**
     * The Market's "Save this search to Home" (Marty, 7 Oct): once Home knows the member's list, the saved search's dialog
     * opens with it filled in (Add to Home its last button), or Home says why not; then `onSaveSearchTaken`.
     */
    saveSearch?: HomeSearchSettings | null;
    onSaveSearchTaken?: () => void;
    /**
     * A tool's Home card (`tool-<id>`), from the one offer its empty state makes (DESIGN-tool-template-fable.md §0, T0.3):
     * added as Add a card adds it, once Home knows the member's list; then `onAddCardTaken`. Never added by itself.
     */
    addCardType?: string | null;
    onAddCardTaken?: () => void;
}

// ── Card bodies (DESIGN-home-wide-and-content-fable.md §2, slice W4) ──────────────────────────────────────────────────

function MarketListingItem({
    item,
    testId,
    beansOn,
    isVisitor,
    wide,
    picture = false,
    onNavigate,
    nextImageLoading,
}: {
    item: HomeMarketItem;
    testId: string;
    beansOn: boolean;
    isVisitor: boolean;
    wide: boolean;
    /** The Market card's picture tile (slice S8): at every width, the photo at 4:3. A saved search's card keeps `wide`. */
    picture?: boolean;
    onNavigate: (page: string, id?: string) => void;
    nextImageLoading: () => 'eager' | 'lazy';
}) {
    // Its own photo, else its enterprise's banner (Pictures S6). A picture that will not load steps down to the photo's own
    // URL, then the tile, never an empty box (review of #2565, finding 8; components/ListPhoto.tsx).
    const photo = resolveImageUrl(item.photoUrl || item.bannerUrl);
    const cat = MARKETPLACE_CATEGORIES_BY_ID.get(item.category);
    const copy = eventCopyOf(item);
    // An Offer priced for each one (core per-item.ts, DESIGN-per-item-price-fable.md §2.1): "300 Beans each" where the price stands, and
    // how many are left (with the price for all of them while it is on offer) on a line under it. Never for a copy or where Beans are off.
    const each = !copy && beansOn ? perItemCard(item) : null;
    const price = copy ? copyPriceLine(copy)
        : !beansOn ? (isVisitor ? t(VISITOR_WORDS.noBeansTerms) : null)
        : typeof item.price_c === 'number' ? (freePriceWords(item.price_c, item.type) ?? (each ? perItemLines.each(item.price_c) : priceWords(item.price_c))) : null;
    const eachLine = each ? <span data-testid="home-each-line" className="block text-xs text-text-secondary"><BeansText text={each.line} px={11} /></span> : null;
    const km = distanceText(item.distanceKm);
    const kind = item.type === 'need' ? 'NEED' : 'OFFER';
    const label = [
        kind === 'NEED' ? t('Need', undefined, 'listing type') : t('Offer', undefined, 'listing type'),
        item.title,
        each ? each.label : price,
        km ? t('{km} away', { km }) : null,
    ].filter(Boolean).join(', ');

    if (picture) {
        // "New in the Market" as picture tiles (DESIGN-onboarding-home-landing-fable.md §4.1 item 5, §4.4, slice S8), as the
        // phone draws them (components/home/MarketTiles.tsx): the photo at 4:3 with OFFER or NEED on its corner, the title in
        // two lines, the price in the brand's ink. No photo, or one that will not load: the category's tile, never a broken
        // picture. The whole tile is one button that opens the listing (small-cards-open-the-item).
        return (
            <button
                type="button"
                onClick={() => onNavigate('marketplace', item.id)}
                aria-label={label}
                data-testid={testId}
                data-tile="picture"
                className="w-full min-w-0 p-0 pb-1 text-left bg-transparent border-0 hover:bg-bg-hover rounded-xl cursor-pointer flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill"
            >
                {/* The Market grid's own frame (core market-card-shell.ts photo.grid): 4:3, cropped towards the top third. The slot is
                    the chip's container (index.css .home-tile-photo), so OFFER/NEED is sized to the photo it sits on. */}
                <div data-testid="home-photo-slot" className="home-tile-photo relative w-full aspect-[4/3] rounded-xl overflow-hidden shrink-0 bg-bg-hover">
                    <ListPhoto
                        photo={photo}
                        alt=""
                        loading={photo ? nextImageLoading() : undefined}
                        decoding="async"
                        className="w-full h-full object-cover bg-bg-hover"
                        style={focusObjectPosition(item.photoUrl ? item.photoFocus : null, HOME_TILE_CROP)}
                        fallback={<CategoryTile category={item.category} size="grid" />}
                    />
                    {/* OFFER or NEED, whole, on one line, inside the photo in every language at 320 px and 130% text: 4 px in and
                        6 px of padding as the phone's chip (market-tile-styles.ts), its size from index.css .home-tile-chip, which
                        holds it to the photo's room (review of #3322: ПРЕДЛОЖЕНИЕ ran 27.7 px past a 109.6 px photo). */}
                    <span aria-hidden="true" className={`home-tile-chip absolute top-[4px] left-[4px] px-[6px] py-[2px] rounded-md whitespace-nowrap font-extrabold tracking-wide ${kind === 'NEED' ? 'bg-bp-chip-need-tint text-bp-chip-need-ink' : 'bg-bp-chip-ok-tint text-bp-chip-ok-ink'}`}>
                        {kind === 'NEED' ? t('NEED', undefined, 'listing type') : t('OFFER', undefined, 'listing type')}
                    </span>
                </div>
                {/* No `block` beside line-clamp-2: Tailwind writes .block after .line-clamp-2, its display:block beats the clamp's
                    -webkit-box and the title ran to 8 lines (review of #3322). line-clamp-2 sets its own display. */}
                <span dir="auto" className="mt-1.5 text-sm font-bold leading-snug break-words line-clamp-2 text-text-primary">
                    {item.pinned && <span aria-hidden="true" data-testid="home-pin">📌 </span>}{item.title}
                </span>
                {(price || km) && (
                    <span className={`block mt-0.5 text-xs break-words ${beansOn && price ? 'font-bold text-bp-ink-brand' : 'text-text-secondary'}`}>
                        {[price, km].filter(Boolean).join(' · ')}
                    </span>
                )}
                {eachLine}
            </button>
        );
    }

    if (wide) {
        return (
            <button
                key={item.id}
                type="button"
                onClick={() => onNavigate('marketplace', item.id)}
                aria-label={label}
                data-testid={testId}
                className="w-full min-h-[44px] p-2 text-left bg-transparent border border-border-primary hover:bg-bg-hover rounded-xl cursor-pointer flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill"
            >
                {/* The photo's slot: `relative`, so a photo still loading stays inside it (components/ListPhoto.tsx). */}
                <div data-testid="home-photo-slot" className="relative w-full h-24 rounded-lg overflow-hidden mb-2 shrink-0">
                    <ListPhoto
                        photo={photo}
                        alt=""
                        loading={photo ? nextImageLoading() : undefined}
                        decoding="async"
                        className="w-full h-full object-cover bg-bg-hover"
                        style={focusObjectPosition(item.photoUrl ? item.photoFocus : null, HOME_TILE_CROP)}
                        fallback={<CategoryTile category={item.category} size="grid" />}
                    />
                </div>
                <div className="min-w-0 flex-1">
                    <div className="mb-1">
                        <span className={`text-[0.65rem] font-extrabold mr-1 ${kind === 'NEED' ? 'text-orange-800 dark:text-orange-300' : 'text-blue-800 dark:text-blue-300'}`}>
                            {kind === 'NEED' ? t('NEED', undefined, 'listing type') : t('OFFER', undefined, 'listing type')}
                        </span>
                        <span dir="auto" className="text-sm font-semibold break-words text-text-primary">
                            {item.pinned && <span aria-hidden="true" data-testid="home-pin">📌 </span>}{item.title}
                        </span>
                    </div>
                    {(price || km) && (
                        <span className="block text-xs text-text-secondary break-words">
                            {[price, km].filter(Boolean).join(' · ')}
                        </span>
                    )}
                    {eachLine}
                </div>
            </button>
        );
    }

    return (
        <HomeLine
            key={item.id}
            onClick={() => onNavigate('marketplace', item.id)}
            testId={testId}
            label={label}
        >
            <span data-testid="home-photo-slot" className="relative shrink-0 w-12 h-12 rounded-lg overflow-hidden">
                <ListPhoto
                    photo={photo}
                    alt=""
                    loading={photo ? nextImageLoading() : undefined}
                    decoding="async"
                    className="w-full h-full object-cover bg-bg-hover"
                    fallback={<CategoryTile category={item.category} size="thumb" />}
                />
            </span>
            <span className="min-w-0 flex-1">
                <span className="block break-words">
                    <span className={`text-[0.65rem] font-extrabold mr-1 ${kind === 'NEED' ? 'text-orange-800 dark:text-orange-300' : 'text-blue-800 dark:text-blue-300'}`}>
                        {kind === 'NEED' ? t('NEED', undefined, 'listing type') : t('OFFER', undefined, 'listing type')}
                    </span>
                    <span dir="auto">{item.pinned && <span aria-hidden="true" data-testid="home-pin">📌 </span>}{item.title}</span>
                </span>
                {(price || km) && <span className="block text-xs text-text-secondary">{[price, km].filter(Boolean).join(' · ')}</span>}
                {eachLine}
            </span>
        </HomeLine>
    );
}

function MarketBody({
    m,
    isVisitor,
    myInterests,
    beansOn,
    onNavigate,
    nextImageLoading,
}: {
    m: NonNullable<HomeCards['market']>;
    isVisitor: boolean;
    myInterests: string[];
    beansOn: boolean;
    onNavigate: (page: string, id?: string) => void;
    nextImageLoading: () => 'eager' | 'lazy';
}) {
    const { wide } = useCardContainer();
    const items = pinnedFirst(starredFirst(m.items, isVisitor ? [] : myInterests));
    const examples = m.examples && m.items.length < 6;

    return (
        <div>
            {/* Picture tiles two a row at every width (slice S8): the node sends four at most (three to a visitor). */}
            <div
                data-testid="home-market-items"
                data-layout="tiles"
                className="grid grid-cols-2 gap-x-3 gap-y-3"
            >
                {items.map(item => (
                    <MarketListingItem
                        key={item.id}
                        item={item}
                        testId="home-market-item"
                        beansOn={beansOn}
                        isVisitor={isVisitor}
                        wide={wide}
                        picture
                        onNavigate={onNavigate}
                        nextImageLoading={nextImageLoading}
                    />
                ))}
            </div>
            {isVisitor && items.length > 0 && <p className="m-0 mt-1 text-xs text-text-secondary">{t(VISITOR_WORDS.listNote)}</p>}
            {examples && (
                <div data-testid="home-examples" className="mt-2">
                    <p className="m-0 mb-1 text-xs font-bold text-text-secondary">{t(EXAMPLE_WORDS.heading)}</p>
                    {EXAMPLE_LISTINGS.slice(0, 2).map(ex => (
                        <p key={ex.key} data-testid="home-example" className="m-0 py-1 text-sm text-text-primary flex items-start gap-2 min-w-0">
                            <span className="sr-only">{exampleLabel(ex)}</span>
                            <span aria-hidden="true" className="shrink-0">{ex.emoji}</span>
                            <span aria-hidden="true" className="min-w-0 break-words">
                                <span className="text-[0.65rem] font-extrabold mr-1 px-1 rounded bg-bg-hover text-text-primary">{t(EXAMPLE_WORDS.badge)}</span>
                                {t(ex.title)}
                            </span>
                        </p>
                    ))}
                    <p className="m-0 text-xs text-text-secondary">{t(EXAMPLE_WORDS.note)}</p>
                </div>
            )}
            {items.length === 0 && (
                <div data-testid="home-market-empty-tiles" className="flex items-center justify-center gap-3 py-3">
                    {(['food', 'services', 'tools', 'garden'] as const).map(cat => (
                        <div key={cat} className="w-12 h-12 rounded-xl overflow-hidden shadow-sm">
                            <CategoryTile category={cat} size="thumb" />
                        </div>
                    ))}
                </div>
            )}
            <HomeMore onClick={() => onNavigate('marketplace')} label={t('See all of the Market')}>{t('See all ›')}</HomeMore>
        </div>
    );
}

/**
 * "Asked near you" (cold-start N2): the open Needs of neighbours, one row each (the Market row's photo or category tile, the title,
 * and "20 Beans · 2h ago"); the whole row opens the Need. The node sends only real, open Needs and none of the reader's own, and the
 * page draws the card only while there is a row, so there is never an empty box.
 */
function AskedBody({
    items,
    beansOn,
    onNavigate,
    nextImageLoading,
}: {
    items: HomeNeedItem[];
    beansOn: boolean;
    onNavigate: (page: string, id?: string) => void;
    nextImageLoading: () => 'eager' | 'lazy';
}) {
    return (
        <div>
            <div data-testid="home-asked-items" className="flex flex-col">
                {items.map(item => {
                    const photo = resolveImageUrl(item.photoUrl);
                    const facts = askedFacts(item, beansOn, priceWords);
                    const label = [t('Need', undefined, 'listing type'), item.title, facts].filter(Boolean).join(', ');
                    return (
                        <HomeLine key={item.id} onClick={() => onNavigate('marketplace', item.id)} testId="home-asked-item" label={label}>
                            <span data-testid="home-photo-slot" className="relative shrink-0 w-12 h-12 rounded-lg overflow-hidden">
                                <ListPhoto
                                    photo={photo}
                                    alt=""
                                    loading={photo ? nextImageLoading() : undefined}
                                    decoding="async"
                                    className="w-full h-full object-cover bg-bg-hover"
                                    fallback={<CategoryTile category={item.category} size="thumb" />}
                                />
                            </span>
                            <span className="min-w-0 flex-1">
                                <span dir="auto" className="block break-words">{item.title}</span>
                                {facts && <span className="block text-xs text-text-secondary">{facts}</span>}
                            </span>
                        </HomeLine>
                    );
                })}
            </div>
            <HomeMore onClick={() => onNavigate('marketplace', 'needs')} testId="home-asked-all" label={t('See all Needs, in the Market')}>
                {t('See all Needs')}<span aria-hidden="true"> ›</span>
            </HomeMore>
        </div>
    );
}

function SearchBody({
    card,
    a,
    beansOn,
    onNavigate,
    nextImageLoading,
}: {
    card: HomeCardInstance;
    a: HomeAnswer;
    beansOn: boolean;
    onNavigate: (page: string, id?: string) => void;
    nextImageLoading: () => 'eager' | 'lazy';
}) {
    const { wide } = useCardContainer();
    const { q, km } = readSearchSettings(card.settings);
    const found = searchCardFor(a, card);
    const first = searchFirstLine(q, found ? found.km : km ?? null);

    return (
        <div>
            <p data-testid="home-search-words" className="m-0 mb-1 text-sm font-semibold text-text-primary break-words">{first}</p>
            {!found && <p data-testid="home-search-offline" className="m-0 text-sm text-text-primary break-words">{t(LIB_LINES.searchOffline)}</p>}
            {found && !found.items.length && <p data-testid="home-search-empty" className="m-0 text-sm text-text-primary break-words">{searchEmptyLine(q, found.km)}</p>}
            {found && found.items.length > 0 && (
                <div
                    data-testid="home-search-items"
                    data-layout={wide ? 'tiles' : 'rows'}
                    className={wide ? 'home-tiles-grid grid grid-cols-2 gap-3' : 'flex flex-col'}
                >
                    {found.items.map(item => (
                        <MarketListingItem
                            key={item.id}
                            item={item}
                            testId="home-search-item"
                            beansOn={beansOn}
                            isVisitor={false}
                            wide={wide}
                            onNavigate={onNavigate}
                            nextImageLoading={nextImageLoading}
                        />
                    ))}
                </div>
            )}
            {found?.more && (
                <HomeMore onClick={() => onNavigate('marketplace-search', q)} testId="home-search-more" label={q ? t('See more listings for {q} in the Market', { q }) : t('See more listings for this search in the Market')}>{t('See more ›')}</HomeMore>
            )}
        </div>
    );
}

function PulseBody({
    items,
    onNavigate,
    nextImageLoading,
}: {
    items: NonNullable<HomeCards['pulse']>['items'];
    onNavigate: (page: string, id?: string) => void;
    nextImageLoading: () => 'eager' | 'lazy';
}) {
    const { wide } = useCardContainer();
    return (
        <div>
            <div
                data-testid="home-pulse-items"
                data-layout={wide ? 'tiles' : 'rows'}
                className={wide ? 'home-tiles-grid grid grid-cols-2 gap-3' : 'flex flex-col'}
            >
                {items.slice(0, 4).map(p => {
                    const thumb = p.thumbnailUrl ? resolvePulseThumbnailUrl(p.id) : null;
                    const postTitle = p.title || t('A new post');
                    const byLine = pulseByLine(p);
                    const label = t('{title}, by {name}. Opens the Pulse.', { title: postTitle, name: p.callsign });

                    if (wide) {
                        return (
                            <button
                                key={p.id}
                                type="button"
                                // The post's id goes with the tap: the Pulse opens the row it is folded in, when it is.
                                onClick={() => onNavigate('pulse', p.id)}
                                aria-label={label}
                                data-testid="home-pulse-tile"
                                className="w-full min-h-[44px] p-2 text-left bg-transparent border border-border-primary hover:bg-bg-hover rounded-xl cursor-pointer flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill"
                            >
                                {thumb ? (
                                    <img
                                        src={thumb}
                                        alt=""
                                        loading={nextImageLoading()}
                                        decoding="async"
                                        className="w-full h-24 rounded-lg object-cover bg-bg-hover mb-2"
                                    />
                                ) : (
                                    <span aria-hidden="true" className="w-full h-24 rounded-lg flex items-center justify-center text-2xl bg-bg-hover mb-2">
                                        📡
                                    </span>
                                )}
                                <span dir="auto" className="block text-sm font-semibold line-clamp-2 break-words text-text-primary mb-1">
                                    {postTitle}
                                </span>
                                <span className="block text-xs text-text-secondary break-words">
                                    {byLine}
                                </span>
                            </button>
                        );
                    }

                    return (
                        <HomeLine
                            key={p.id}
                            onClick={() => onNavigate('pulse', p.id)}
                            label={label}
                            testId="home-pulse-item"
                        >
                            {thumb ? (
                                <img
                                    src={thumb}
                                    alt=""
                                    loading={nextImageLoading()}
                                    decoding="async"
                                    className="shrink-0 w-12 h-12 rounded-lg object-cover bg-bg-hover"
                                />
                            ) : (
                                <span aria-hidden="true" className="shrink-0 w-12 h-12 rounded-lg flex items-center justify-center text-xl bg-bg-hover">
                                    📡
                                </span>
                            )}
                            <span className="min-w-0 flex-1">
                                <span dir="auto" className="block break-words line-clamp-2 font-semibold">{postTitle}</span>
                                <span className="block text-xs text-text-secondary break-words">{byLine}</span>
                            </span>
                        </HomeLine>
                    );
                })}
            </div>
            <HomeMore onClick={() => onNavigate('pulse')} label={t('See all of the Pulse')}>{t('See all ›')}</HomeMore>
        </div>
    );
}

function DealsBody({
    d,
    onNavigate,
}: {
    d: NonNullable<HomeCards['deals']>;
    onNavigate: (page: string, id?: string, txId?: string) => void;
}) {
    const items = d.items ?? [];
    if (items.length === 0) {
        return (
            <HomeLine onClick={() => onNavigate('marketplace', d.waitingOnMe?.postId, d.waitingOnMe?.txId)} label={t('Your deals: {line}', { line: dealsLine(d) })}>
                <span className="min-w-0 break-words">{dealsLine(d)}</span>
            </HomeLine>
        );
    }
    return (
        <div>
            {items.slice(0, 3).map(item => {
                const titleLine = dealTitleLine(item);
                const statusLine = dealStatusLine(item);
                const lineLabel = t('{title}. {status}', { title: titleLine, status: statusLine });
                return (
                    <HomeLine
                        key={item.txId}
                        onClick={() => onNavigate('marketplace', item.postId, item.txId)}
                        label={lineLabel}
                        testId="home-deal-item"
                    >
                        <span className="min-w-0 flex-1">
                            <span className="block break-words font-semibold">{titleLine}</span>
                            <span className="block text-xs text-text-secondary break-words">
                                {item.waitsOnMe && (
                                    <span aria-hidden="true" className="shrink-0 text-amber-700 dark:text-amber-400 font-black mr-1">▲</span>
                                )}
                                {statusLine}
                            </span>
                        </span>
                    </HomeLine>
                );
            })}
            <HomeMore onClick={() => onNavigate('marketplace')} label={t('All deals')}>{t('All deals ›')}</HomeMore>
        </div>
    );
}

function EnterpriseBody({
    e,
    onNavigate,
}: {
    e: NonNullable<HomeCards['enterprise']>;
    onNavigate: (page: string, id?: string) => void;
}) {
    const lifecycleWord = e.lifecycle === 'bounded' ? t('project', undefined, 'lifecycle') : t('enterprise', undefined, 'lifecycle');
    const titleLine = `${e.name} · ${lifecycleWord}`;
    const requests = e.requests ? tn(e.requests, '{n} request to approve', '{n} requests to approve') : null;
    const keeperText = typeof e.keepers === 'number' ? tn(e.keepers, '{n} keeper', '{n} keepers') : null;
    const balanceText = typeof e.balance_c === 'number' && keeperText
        ? t('Balance {balance} · {keepers}', { balance: beansAmount(e.balance_c), keepers: keeperText })
        : typeof e.balance_c === 'number'
            ? t('Balance {balance}', { balance: beansAmount(e.balance_c) })
            : keeperText;
    const monthText = e.month ? monthSummaryLine(e.month) : null;
    const latestText = e.latest ? enterpriseLatestLine(e.latest) : null;

    const fullLine = [titleLine, balanceText, monthText, latestText, requests].filter(Boolean).join('. ');

    return (
        <div>
            <HomeLine
                onClick={() => onNavigate('enterprise', e.id)}
                label={e.lifecycle === 'bounded' ? t('{line}. Opens the project.', { line: fullLine }) : t('{line}. Opens the enterprise.', { line: fullLine })}
            >
                <span className="min-w-0 flex-1">
                    <span className="block break-words font-semibold">{titleLine}</span>
                    {balanceText && (
                        <span className="block text-xs text-text-secondary break-words">{balanceText}</span>
                    )}
                    {monthText && (
                        <span className="block text-xs text-text-secondary break-words">{monthText}</span>
                    )}
                    {latestText && (
                        <span className="block text-xs text-text-secondary break-words">{latestText}</span>
                    )}
                    {requests && (
                        <span className="block text-xs font-bold text-amber-700 dark:text-amber-400 break-words">{requests}</span>
                    )}
                </span>
            </HomeLine>
            {e.others > 0 && (
                <p className="m-0 mt-1 text-xs text-text-secondary">{tn(e.others, 'and {n} more you keep', 'and {n} more you keep')}</p>
            )}
        </div>
    );
}

function DecideBody({
    d,
    now,
    onNavigate,
}: {
    d: NonNullable<HomeCards['decide']>;
    now: number;
    onNavigate: (page: string, contextId?: string) => void;
}) {
    const items = d.items ?? [];
    // One line per place (the phone's DecideBody, W2 of the 23 Dec 2026 sweep): Decisions open Commons → Decide, polls the
    // Market's Polls, so "1 poll open" never lands on a Commons that lists no poll.
    const lines = decideDoorLines(d, now);
    if (items.length === 0 && !d.poll) {
        return (
            <div>
                {lines.map(l => (
                    <HomeLine key={l.id} onClick={() => onNavigate(...l.door)} label={l.label} testId={`home-decide-${l.id}`}>
                        <span className="min-w-0 break-words">{l.text}</span>
                    </HomeLine>
                ))}
            </div>
        );
    }
    // The polls count where the card's one poll row doesn't stand for every open poll (the phone's rule).
    const pollsLine = d.polls > 1 || d.pollsMore || (!d.poll && d.polls > 0) ? lines.find(l => l.id === 'polls') : undefined;

    return (
        <div>
            {/* As many rows as the node sent for the card's setting (core HOME_DECIDE_ROWS): three, or five for "All open" and "My votes". */}
            {items.slice(0, HOME_DECIDE_ROWS_MAX).map(item => {
                const when = closesIn(item.closesAt, now);
                const votedStatus = item.voted ? t('You voted') : t('Not yet');
                const sub = [when, votedStatus].filter(Boolean).join(' · ');
                // A Decision to forgive a debt is worded from its figures in the reader's language, as Commons → Decide words it.
                const title = decisionShownTitle(item);
                const label = sub ? t('{title} · {status}. Opens Commons.', { title, status: sub }) : t('{title}. Opens Commons.', { title });
                return (
                    <HomeLine key={item.id} onClick={() => onNavigate(...DECIDE_DOOR)} label={label} testId="home-decide-item">
                        <span className="min-w-0 flex-1">
                            <span className="block break-words font-semibold">{title}</span>
                            {sub && <span className="block text-xs text-text-secondary break-words">{sub}</span>}
                        </span>
                    </HomeLine>
                );
            })}
            {d.poll && (() => {
                // The poll's own date style, as its card says it (core pollClosesWords): "Closes 12 Feb".
                const pollCloses = pollClosesWords(d.poll.closesAt, false, now);
                const pollHeading = t('Poll: {title}', { title: d.poll.title });
                const pollLabel = pollCloses
                    ? t('{title} · {status}. Opens the Market.', { title: pollHeading, status: pollCloses })
                    : t('{title}. Opens the Market.', { title: pollHeading });
                return (
                    <HomeLine
                        onClick={() => onNavigate('marketplace', d.poll!.id)}
                        label={pollLabel}
                        testId="home-decide-poll"
                    >
                        <span className="min-w-0 flex-1">
                            <span className="block break-words text-sm font-semibold">{d.poll!.pinned && <span aria-hidden="true" data-testid="home-pin">📌 </span>}{pollHeading}</span>
                            {pollCloses && <span className="block text-xs text-text-secondary break-words">{pollCloses}</span>}
                        </span>
                    </HomeLine>
                );
            })()}
            {pollsLine && (
                <HomeLine onClick={() => onNavigate(...pollsLine.door)} label={pollsLine.label} testId="home-decide-polls">
                    <span className="min-w-0 break-words">{pollsLine.text}</span>
                </HomeLine>
            )}
            {/* Decide ›, only under Decisions (the phone's rule): with polls alone it would open a Decide that lists none. */}
            {items.length > 0 && <HomeMore onClick={() => onNavigate(...DECIDE_DOOR)} label={t('Decide')}>{t('Decide ›')}</HomeMore>}
        </div>
    );
}

/**
 * The chats a chat card can pin, read once as its settings open (§2): the member's groups', events' and enterprises' chats
 * (GET /api/your-groups), most recent first, then their direct chats (the conversations list, most recent first), never a
 * request still waiting for their answer (the node answers that one `gone`). A failed read throws: the list says so.
 * A DM stays a DM (lib/dm-guard.ts): the DM ids come first, from this read's `dm` rows and the ones this browser has seen
 * as DMs, and a your-groups row with one of them is left out, so the chat is listed as the person and saved as `dm`; never
 * as a group's, event's or enterprise's chat, whose readable lines the card shows as members' words. The phone's
 * chatChoices does the same.
 */
async function loadChatRows(publicKey: string): Promise<ChatPickRow[]> {
    const [groups, convs] = await Promise.all([getYourGroups(), getConversations(publicKey)]);
    const isDm = (c: { id: string; type: string }) => c.type === 'dm' || isKnownDmConversation(c.id);
    const dmIds = new Set((convs.conversations ?? []).filter(isDm).map((c) => c.id));
    const kinds = new Set(['group', 'enterprise', 'event']);
    const chats: ChatPickRow[] = (groups.items ?? [])
        .filter((g) => kinds.has(g.kind) && typeof g.conversationId === 'string' && g.conversationId)
        .filter((g) => !dmIds.has(g.conversationId) && !isKnownDmConversation(g.conversationId))
        .sort((x, y) => (y.lastActivityAt || '').localeCompare(x.lastActivityAt || ''))
        .map((g) => ({ conversationId: g.conversationId, kind: g.kind, name: g.name || t('Someone'), at: g.lastActivityAt ?? null }));
    const seen = new Set(chats.map((c) => c.conversationId));
    for (const c of convs.conversations ?? []) {
        if (!dmIds.has(c.id) || seen.has(c.id)) continue;
        if (c.request && c.request.state !== 'accepted' && c.request.from !== publicKey) continue;
        seen.add(c.id);
        chats.push({ conversationId: c.id, kind: 'dm', name: ledgerPeerName({ name: c.peerCallsign }), at: null });
    }
    return chats;
}

/**
 * The groups this browser holds locked for this identity: its kept record (lib/group-hold.ts lockedGroupsOrNull, this
 * browser's IndexedDB, as Talk reads it), read once per identity. Local: the node is never asked, so the card's "no read"
 * rule stands. `undefined` until it has read; `null` when it can't be read (then every group is locked here).
 */
function useKeptLockedGroups(identityPub: string | null): ReadonlySet<string> | null | undefined {
    const [kept, setKept] = useState<{ pub: string; groups: ReadonlySet<string> | null } | null>(null);
    useEffect(() => {
        if (!identityPub) return;
        let live = true;
        lockedGroupsOrNull(identityPub).then(
            (groups) => { if (live) setKept({ pub: identityPub, groups }); },
            () => { if (live) setKept({ pub: identityPub, groups: null }); },
        );
        return () => { live = false; };
    }, [identityPub]);
    return kept && kept.pub === identityPub ? kept.groups : undefined;
}

/**
 * A chosen chat (scratch/fable-design/DESIGN-home-chosen-chat-fable.md §2, slice C3): the chat's name, its unread count
 * (hidden at 0), 🔕 when muted, and its last lines, oldest first, opened in this browser (lib/home-cards.ts
 * chatLinesShown: a DM with the member's own key context, a locked group's line only under a key already in this page's
 * memory, never a read). A tap opens the chat. `gone`: one sentence and Remove; the frame never drops a card by itself.
 * Nothing opened is kept: the words live in this render only, never in the Home cache.
 */
function ChatBody({
    card,
    a,
    identity,
    onNavigate,
    onRemove,
    onPick,
}: {
    card: HomeCardInstance;
    a: HomeAnswer;
    identity: BeanPoolIdentity | null;
    onNavigate: (page: string, id: string) => void;
    onRemove?: () => void;
    onPick?: () => void;
}) {
    const picked = readChatSettings(card.settings);
    // Only a group's chat can be held locked: a DM's or an event's card reads no record.
    const keptLocked = useKeptLockedGroups(identity && 'kind' in picked && picked.kind === 'group' ? identity.publicKey : null);
    if (!homeChatPicked(picked)) {
        return onPick
            ? <HomeLine onClick={onPick} testId="home-chat-pick"><span className="min-w-0 break-words font-semibold">{t(CHAT_CARD_WORDS.pick)}</span></HomeLine>
            : <p data-testid="home-chat-pick" className="m-0 text-sm text-text-primary break-words">{t(CHAT_CARD_WORDS.pick)}</p>;
    }
    // A DM stays a DM (lib/dm-guard.ts): a card pinned as a group's, event's or enterprise's chat on an id this browser has
    // seen as a DM (pinned before the list knew, or on another device) is no answer, so no readable line shows as anyone's words.
    const body = picked.kind !== 'dm' && isKnownDmConversation(picked.conversationId) ? null : chatCardFor(a, card);
    if (body && 'gone' in body) {
        return (
            <div data-testid="home-chat-gone">
                <p className="m-0 mb-2 text-sm text-text-primary break-words">{t(CHAT_CARD_WORDS.gone)}</p>
                {onRemove && (
                    <button type="button" data-testid="home-chat-remove" onClick={onRemove}
                        // Named as the phone names it: the chat it was picked by, the member's own words, in quotes.
                        aria-label={t('Remove {card} from Home', { card: picked.name ? t('"{words}"', { words: picked.name }) : t('A chat') })}
                        className="min-w-[44px] min-h-[44px] px-4 rounded-xl border border-border-primary bg-transparent text-sm font-bold text-text-primary cursor-pointer hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                        {t('Remove')}
                    </button>
                )}
            </div>
        );
    }
    const name = (body?.name ?? '') || picked.name;
    if (!body) {
        // Not answered yet (just picked, or this browser's kept answer is from before): the name it was picked by, and when it shows.
        return (
            <div data-testid="home-chat-waiting">
                {name && <p className="m-0 mb-1 text-[0.9375rem] font-bold text-text-primary break-words line-clamp-2">{name}</p>}
                <p className="m-0 text-sm text-text-primary break-words">{t(LIB_LINES.searchOffline)}</p>
            </div>
        );
    }
    const open: ChatOpeners = {
        identity: identity ? { publicKey: identity.publicKey, privateKey: identity.privateKey } : null,
        // A key already open in this page (Talk opened the group's chat): no read, no wrap opened here.
        groupKey: identity ? (groupId, epoch) => groupKeyring(groupKeysNet, identity, groupId, indexedDbGroupLockStore).openedKey(epoch) : undefined,
        // Locked here: what this page has seen, else this browser's kept record (unreadable counts as locked; not read yet, undefined).
        groupLocked: identity ? (groupId) => {
            if (groupKeyring(groupKeysNet, identity, groupId, indexedDbGroupLockStore).seenLockedInMemory()) return true;
            if (keptLocked === undefined) return undefined;
            return keptLocked === null || keptLocked.has(groupIdKey(groupId));
        } : undefined,
    };
    const lines = chatLinesShown(body, picked.conversationId, open).map(l => ({ id: l.id, text: chatLineText(l) }));
    const status = body.unread > 0 ? tn(body.unread, '{n} new', '{n} new') : null;
    const said = [name, status, ...(lines.length ? lines.map(l => l.text) : [t(CHAT_CARD_WORDS.empty)])].filter(Boolean).join('. ');
    return (
        <HomeLine onClick={() => onNavigate('messages', picked.conversationId)} testId="home-chat-open"
            label={body.muted ? t('{line}, muted', { line: said }) : said}>
            <span className="min-w-0 flex-1 block">
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1 min-w-0">
                    <span data-testid="home-chat-name" className="min-w-0 flex-1 basis-[10rem] text-[0.9375rem] font-bold text-text-primary break-words line-clamp-2">
                        {name}{body.muted && <span aria-hidden="true" data-testid="home-chat-muted"> 🔕</span>}
                    </span>
                    {status && (
                        <span data-testid="home-chat-unread" className="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full bg-bg-hover text-text-secondary border border-border-primary">
                            {status}
                        </span>
                    )}
                </span>
                {lines.length === 0
                    ? <span data-testid="home-chat-empty" className="block mt-1 text-sm text-text-secondary break-words">{t(CHAT_CARD_WORDS.empty)}</span>
                    : lines.map(l => (
                        <span key={l.id} data-testid="home-chat-line" className="block mt-1 text-sm text-text-secondary break-words line-clamp-2">{l.text}</span>
                    ))}
            </span>
        </HomeLine>
    );
}

function GroupsBody({
    groups,
    onNavigate,
}: {
    groups: NonNullable<HomeCards['groups']>;
    onNavigate: (page: string, id: string) => void;
}) {
    return (
        <div>
            {groups.items.map(g => {
                const status = g.unread > 0 ? tn(g.unread, '{n} new', '{n} new') : t('quiet');
                const line = `${g.name} · ${status}`;
                const lastLine = g.last ? groupLastLine(g.last) : null;
                const fullLabel = lastLine ? `${line}. ${lastLine}` : line;
                return (
                    <HomeLine
                        key={g.id}
                        onClick={() => onNavigate('messages', g.id)}
                        label={g.muted ? t('{line}, muted', { line: fullLabel }) : fullLabel}
                        testId="home-group-item"
                    >
                        <span className="min-w-0 flex-1">
                            <span className="block break-words font-semibold">{line}</span>
                            {lastLine && (
                                <span className="block text-xs text-text-secondary break-words line-clamp-1">
                                    {lastLine}
                                </span>
                            )}
                        </span>
                    </HomeLine>
                );
            })}
        </div>
    );
}

function BeansBody({
    b,
    onNavigate,
}: {
    b: NonNullable<HomeCards['beans']>;
    onNavigate: (page: string) => void;
}) {
    const lines = beansLines(b);
    const month = b.month ? monthSummaryLine(b.month) : null;
    const isNewcomer = !b.activated && b.balance_c === 0;
    const tierBadge = !isNewcomer && b.tier ? tierWords(b.tier) : null;
    const note = isNewcomer ? lines.note : null;
    const fullLine = [lines.line, month].filter(Boolean).join('. ');

    return (
        <HomeLine
            onClick={() => onNavigate('ledger')}
            label={lines.note ? t('{line}. {note}. Opens the Ledger.', { line: fullLine, note: lines.note }) : t('{line}. Opens the Ledger.', { line: fullLine })}
        >
            <span className="min-w-0 flex-1">
                <span className="block break-words font-semibold">{lines.line}</span>
                {month && <span className="block text-xs text-text-secondary break-words">{month}</span>}
                {note && <span className="block text-xs text-text-secondary break-words">{note}</span>}
            </span>
            {tierBadge && (
                <span className="shrink-0 self-center text-xs font-semibold px-2 py-0.5 rounded-full bg-bg-hover text-text-secondary border border-border-primary">
                    {tierBadge}
                </span>
            )}
        </HomeLine>
    );
}

function CommunityBody({
    cm,
    profile,
    isVisitor,
    features,
    onOpenShape,
    onAddCard,
    onArrange,
    onLearn,
    welcomeAgain,
}: {
    cm: NonNullable<HomeCards['community']>;
    profile: string;
    isVisitor: boolean;
    features?: CommunityShapeFeatures | null;
    onOpenShape?: () => void;
    onAddCard: () => void;
    onArrange: () => void;
    /** Opens Learn, from the "{n} things worth knowing" figure (slice K7). */
    onLearn?: () => void;
    /**
     * "Riverside's welcome ›" (DESIGN-onboarding-home-landing-fable.md §4.2 "Day 30", the phone's since slice S7): the owners'
     * words again once the community's welcome has gone (components/HomeWelcome.tsx CommunityWelcomeAgain); absent where there are none.
     */
    welcomeAgain?: ReactNode;
}) {
    const { wide } = useCardContainer();
    // The members' card (design §4.1): a visitor, who reads the lobby's Home, is told none of it.
    const shapeRow = isVisitor ? null : communityShapeRow(features);
    const isGlobal = profile === 'global';
    const hasDetailedStats = !isGlobal
        ? (typeof cm.joined7d === 'number' || typeof cm.commonsPot_c === 'number' || typeof cm.listings === 'number' || typeof cm.eventsSoon === 'number')
        : typeof cm.listings === 'number';

    const globalTiles = [
        { figure: formatCount(cm.members), label: tn(cm.members, 'member', 'members') },
        ...(typeof cm.communities === 'number' ? [{ figure: formatCount(cm.communities), label: tn(cm.communities, 'community listed', 'communities listed') }] : []),
        ...(typeof cm.listings === 'number' ? [{ figure: formatCount(cm.listings), label: tn(cm.listings, 'listing', 'listings') }] : []),
    ];

    const localTiles = [
        { figure: formatCount(cm.members), label: tn(cm.members, 'member', 'members') },
        ...(typeof cm.joined7d === 'number' ? [{ figure: formatCount(cm.joined7d), label: t('joined this week') }] : []),
        ...(typeof cm.tradesThisMonth === 'number' ? [{ figure: formatCount(cm.tradesThisMonth), label: t('trades this month') }] : []),
        ...(typeof cm.commonsPot_c === 'number' ? [{ figure: beansAmount(cm.commonsPot_c), label: t('Commons pot') }] : []),
        ...(typeof cm.listings === 'number' ? [{ figure: formatCount(cm.listings), label: tn(cm.listings, 'listing', 'listings') }] : []),
        ...(typeof cm.eventsSoon === 'number' ? [{ figure: formatCount(cm.eventsSoon), label: tn(cm.eventsSoon, 'event coming up', 'events coming up') }] : []),
    ];

    const tiles = isGlobal ? globalTiles : localTiles;

    const globalLine1 = tn(cm.members, '{n} member', '{n} members', { n: formatCount(cm.members) });
    const globalLine2 = typeof cm.communities === 'number' ? tn(cm.communities, '{n} community listed', '{n} communities listed', { n: formatCount(cm.communities) }) : null;
    const globalLine3 = typeof cm.listings === 'number' ? tn(cm.listings, '{n} listing', '{n} listings', { n: formatCount(cm.listings) }) : null;

    const isSolo = cm.members === 1 && !isVisitor;
    const localLine1 = isSolo
        ? t("1 member. You're first. Invite someone.")
        : [
            tn(cm.members, '{n} member', '{n} members'),
            typeof cm.joined7d === 'number' ? tn(cm.joined7d, '{n} joined this week', '{n} joined this week') : null,
        ].filter(Boolean).join(' · ');

    const localLine2 = [
        typeof cm.tradesThisMonth === 'number' ? tn(cm.tradesThisMonth, '{n} trade this month', '{n} trades this month') : null,
        typeof cm.commonsPot_c === 'number' ? t('Commons pot {amount}', { amount: beansAmount(cm.commonsPot_c) }) : null,
    ].filter(Boolean).join(' · ');

    const localLine3 = [
        typeof cm.listings === 'number' ? tn(cm.listings, '{n} listing', '{n} listings') : null,
        typeof cm.eventsSoon === 'number' ? tn(cm.eventsSoon, '{n} event coming up', '{n} events coming up') : null,
    ].filter(Boolean).join(' · ');

    // "{n} things worth knowing ›" (DESIGN-local-knowledge-amend-fable.md §3.6, slice K7): the pages Learn shows, from 1, only
    // where Learn is on (the node sends the count only then); the card's one figure that opens a place. The phone's is the same.
    const learnCount = learnFigureCount(cm.knowledge);
    const learnFigure = learnCount !== null && !isVisitor && onLearn
        ? tn(learnCount, LEARN_HOME_WORDS.figure.one, LEARN_HOME_WORDS.figure.other, { n: formatCount(learnCount) })
        : null;

    const line1 = isGlobal ? globalLine1 : localLine1;
    const line2 = isGlobal ? globalLine2 : localLine2;
    const line3 = isGlobal ? globalLine3 : localLine3;

    return (
        <div>
            {wide && hasDetailedStats ? (
                <>
                    {isSolo && (
                        <p className="m-0 mb-3 text-sm text-text-primary break-words">
                            {t("1 member. You're first. Invite someone.")}
                        </p>
                    )}
                    <div data-testid="home-community-body" data-layout="tiles" className={isGlobal || tiles.length === 3 ? "grid grid-cols-3 gap-2 mb-3" : tiles.length === 4 ? "grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3" : "grid grid-cols-3 sm:grid-cols-6 gap-2 mb-3"}>
                        {tiles.map((tile, i) => (
                            <div key={i} data-testid="home-community-tile" className="p-2 rounded-xl bg-bg-hover text-center flex flex-col justify-center min-w-0">
                                <span className="text-base font-bold text-text-primary break-words leading-tight">{tile.figure}</span>
                                <span className="text-[0.7rem] text-text-secondary break-words leading-tight">{tile.label}</span>
                            </div>
                        ))}
                    </div>
                </>
            ) : hasDetailedStats ? (
                <div data-testid="home-community-body" data-layout="rows" className="mb-2">
                    <p className="m-0 text-sm text-text-primary break-words">{line1}</p>
                    {line2 ? <p className="m-0 text-sm text-text-secondary break-words">{line2}</p> : null}
                    {line3 ? <p className="m-0 text-sm text-text-secondary break-words">{line3}</p> : null}
                </div>
            ) : (
                <div data-testid="home-community-body" data-layout="rows" className="mb-2">
                    <p className="m-0 text-sm text-text-primary break-words">
                        {cm.members === 1 && !isVisitor ? t("1 member. You're first. Invite someone.") : t('{line}.', { line: communityLine(cm, profile) })}
                    </p>
                </div>
            )}
            {welcomeAgain}
            {learnFigure && (
                <button
                    type="button"
                    onClick={onLearn}
                    className="w-full min-h-[44px] text-left p-0 mb-2 bg-transparent border-none cursor-pointer flex items-center justify-between gap-2 text-sm text-text-primary hover:text-text-secondary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-lg"
                    data-testid="home-community-learn"
                >
                    <span className="break-words">{learnFigure}</span>
                    <span aria-hidden="true" className="text-text-muted text-base shrink-0 select-none">›</span>
                </button>
            )}
            {shapeRow && (
                <button
                    type="button"
                    onClick={onOpenShape}
                    className="w-full min-h-[44px] text-left p-0 mb-3 bg-transparent border-none cursor-pointer flex items-center justify-between gap-2 text-sm text-text-secondary hover:text-text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-lg"
                    data-testid="home-community-shape-summary"
                >
                    <span className="min-w-0 break-words">
                        <span className="block font-bold text-text-primary">{shapeRow.title}</span>
                        <span className="block">{shapeRow.sub}</span>
                    </span>
                    <span aria-hidden="true" className="text-text-muted text-base shrink-0 select-none">›</span>
                </button>
            )}
            {!isVisitor && (
                <div className="flex flex-wrap justify-end gap-x-4">
                    <HomeMore onClick={onAddCard} testId="home-add-open" label={t('Add a card to Home')}>{t('Add a card ›')}</HomeMore>
                    <HomeMore onClick={onArrange} testId="home-arrange-open" label={t(ARRANGE_WORDS.link)}>{t(ARRANGE_WORDS.more)}</HomeMore>
                </div>
            )}
        </div>
    );
}

export function HomePage({ identity, visitor, onNavigate, onComposer, onSeeWords, saveSearch, onSaveSearchTaken, addCardType, onAddCardTaken, askedCommunity = null, onAskedCommunitySeen, knockRow = null, onKnockRowSeen }: Props) {
    const publicKey = visitor ? null : identity?.publicKey ?? null;
    // The node's info, read once per page load and shared (the app's own read): its rule for members' copies, for the
    // "one way back" card's sign-in words. A visitor's Home asks nothing new.
    const communityInfo = useCommunityInfo(!!publicKey);
    // Moves on when a clear (here or in another tab) has this page land again: the community may have changed with it.
    const [landing, setLanding] = useState(0);
    const cacheKey = useMemo(() => homeCacheKey(publicKey), [publicKey, landing]);

    const [answer, setAnswer] = useState<HomeAnswer | null>(null);
    // The join's notifications ask, once, for a member already in (slice N5a): first, and the way-back card waits for the
    // next landing (never both on one screen).
    const notifyOnce = useNotifyOnce(identity ?? null, publicKey, currentLanguage(), !!answer);
    // The layout drawn: this browser's copy, or the newcomer's list drawn for an unknown (empty version-1) account list.
    const [layout, setLayout] = useState<HomeLayoutV2 | null>(null);
    const [status, setStatus] = useState<'loading' | 'ready' | 'offline' | 'failed' | 'signed-out'>('loading');
    // Which failure, not its words: the words are written at render, so a language switch translates them (#1947 review
    // N2). A refusal the node wrote (401/403) is kept as the node wrote it.
    const [failure, setFailure] = useState<'failed' | { message: string } | null>(null);
    const [live, setLive] = useState('');
    // The interests the page holds after a tap (saved in the background); null: the answer's.
    const [interests, setInterests] = useState<string[] | null>(null);
    // Once shown or opened from Tune, the interests card stays for this visit: a first tap must not take it away.
    const [interestsOpen, setInterestsOpen] = useState(false);
    // What are you into? (slice N5b, the phone's N2b): where the community tells a member when a neighbour asks for something
    // they starred (core askedPushOn), its note promises that only while this browser can tell them (core
    // notifyInterestsPromise, the true line), and a star brings "Hear when a neighbour asks for one of these." [Tell me] by
    // core's rule. The card's Done is leaving it: the line goes for good.
    const askedPush = askedPushOn(answer?.features);
    const interestsLine = useNotifyLine(publicKey, interestsOpen, identity ?? null);
    const interestsPromise = notifyInterestsPromise(askedPush, useNotifyBrowser(publicKey, askedPush));
    // A star counted here and offered once its render is in (the card is open by then, also on a first tap).
    const [starred, setStarred] = useState(0);
    useEffect(() => {
        if (starred) void interestsLine.offer({ kind: 'star' });
    }, [starred]);
    // "Your way back in" is drawn: only the card knows (its schedule is in this browser), and it says so before the paint.
    const [safetyDrawn, setSafetyDrawn] = useState(false);
    const [tipsGuide, setTipsGuide] = useState<Guide | null>(() => {
        try { return getBundledGuide(); } catch { return null; }
    });
    // Arrange (DESIGN-home-arrange-in-place-fable.md §2.1): the cards stay as drawn and carry their arrows.
    const [arranging, setArranging] = useState(false);
    const [pickerOpen, setPickerOpen] = useState(false);
    // "What could you offer?" (slice O2): First steps' Post your first Offer opens it; the community's price guide is read as it opens.
    const [starterOpen, setStarterOpen] = useState(false);
    // The gift card's band was tapped: the full card for this visit (core giftCard `expand`); nothing is written.
    const [giftExpand, setGiftExpand] = useState(false);
    const [starterGuide, setStarterGuide] = useState<PricingGuideItem[] | null>(null);
    const starterBeans = answer?.features.beans !== false;
    const starterStars = interests ?? answer?.me?.interests ?? null;
    // Made as it opens (the stars and the guide as they are then, in the language then); shut, nothing is made.
    const starter = useMemo(
        () => (starterOpen ? starterSheet(starterStars, { beans: starterBeans, guide: starterGuide }) : null),
        [starterOpen, starterStars, starterBeans, starterGuide],
    );
    useEffect(() => {
        if (!starterOpen) return;
        let live = true;
        void readPricingGuide().then((g) => { if (live && g) setStarterGuide(g); });
        return () => { live = false; };
    }, [starterOpen]);
    const [shapeModalOpen, setShapeModalOpen] = useState(false);
    // How Beans work (DESIGN-money-words §2.5): opened from the welcome tile's Beans line only.
    const [howBeansOpen, setHowBeansOpen] = useState(false);
    // A card's Settings… (from its "…", or Arrange's word on a card with nothing to show).
    const [settingsFor, setSettingsFor] = useState<HomeCardInstance | null>(null);
    // A chat card picked again takes a new id in the same place (home-layout changeCardSettings): its settings' close finds it by that.
    const settingsMovedTo = useRef<{ from: string; to: string } | null>(null);
    const [point, setPoint] = useState<HomePoint | null>(() => marketPoint());
    const [pointProblem, setPointProblem] = useState<string | null>(null);
    // "Or type your town" (Marty, 14 Oct): the shared address search, open; and the town picked, by its short name.
    const [townOpen, setTownOpen] = useState(false);
    const [townName, setTownName] = useState<string | null>(null);
    // The find card's two ways on when nothing listed is near (Sonnet review S5; the phone's FindCommunityBody): start one
    // (the screen the 🏘️ sheet opens), or be told.
    const [startOpen, setStartOpen] = useState(false);
    const [watched, setWatched] = useState(false);
    const [helped, setHelped] = useState(false);
    /** "I'm starting one here" answers with the card: it stands until Home is next read. */
    const [circleNow, setCircleNow] = useState<HomeFind['circle']>(null);
    const [phoneAppDismissed, setPhoneAppDismissed] = useState(() => publicKey ? isUsePhoneAppDismissed(publicKey) : false);
    useEffect(() => {
        if (publicKey) setPhoneAppDismissed(isUsePhoneAppDismissed(publicKey));
    }, [publicKey]);
    /*
     * Joined here by a handoff from the page that held the account (global yes Y1, DESIGN-global-yes-join-fable.md §2.2): on
     * a phone's browser this first Home offers the "Use the phone app" card at once (the guide's own advice), and once: the
     * mark is read here and goes, and later Homes follow the usual rule. Read in the state's start, taken in an effect.
     */
    const [handedOverOnPhone] = useState(() => !!publicKey && handedOverHere(publicKey) && isPhoneBrowser());
    useEffect(() => { if (publicKey && handedOverHere(publicKey)) forgetHandedOver(); }, [publicKey]);

    const [knocks, setKnocks] = useState<RememberedKnock[]>([]);
    /** Every cancel still out (by URL): two waiting cards are normal, and each one's button is its own. */
    const [cancellingKnocks, setCancellingKnocks] = useState<ReadonlySet<string>>(() => new Set());
    /** Why a cancel failed, kept under the knock it was for (by its URL): one community's failure is not another's. */
    const [cancelErrors, setCancelErrors] = useState<Record<string, string>>({});
    /**
     * The requests whose Cancel worked in this Home visit (by URL): their cards stay, with the cancelled line and no button.
     * Held here, never stored: the next visit reads the browser's memory, where `cancelKnock` has already marked the knock
     * cancelled, and the card is not drawn.
     */
    const [cancelledKnocks, setCancelledKnocks] = useState<ReadonlySet<string>>(() => new Set());
    /**
     * A yes from another community (DESIGN-global-yes-join-fable.md, slice Y1). `seenYes`: the yeses whose banner was tapped
     * (kept in this browser); `bannerThisVisit`: the ones tapped in this visit, whose banner stays until the visit ends, so
     * the handoff it started keeps its words in sight. `joinedKnocks`: joined in this visit, or the community says the key is
     * a member there now (`member: true`): "You joined {name}." in place of the yes, and the request is forgotten here.
     */
    const [seenYes, setSeenYes] = useState<ReadonlySet<string>>(() => (publicKey ? yesSeenMarks(publicKey) : new Set()));
    const [bannerThisVisit, setBannerThisVisit] = useState<ReadonlySet<string>>(() => new Set());
    const [joinedKnocks, setJoinedKnocks] = useState<ReadonlySet<string>>(() => new Set());
    useEffect(() => { setSeenYes(publicKey ? yesSeenMarks(publicKey) : new Set()); }, [publicKey]);
    const seeYes = (k: RememberedKnock, invite: string) => {
        if (!publicKey) return;
        markYesSeen(publicKey, yesMark(k.url, invite));
        setSeenYes(yesSeenMarks(publicKey));
    };
    const tapYesBanner = (k: RememberedKnock, invite: string) => {
        setBannerThisVisit(was => new Set(was).add(k.url));
        seeYes(k, invite);
    };
    const joinedHere = (k: RememberedKnock) => setJoinedKnocks(was => new Set(was).add(k.url));

    useEffect(() => {
        if (!publicKey) {
            setKnocks([]);
            return;
        }
        let alive = true;
        rememberedKnocks(publicKey).then(list => {
            if (alive) setKnocks(list);
        });
        return () => { alive = false; };
    }, [publicKey]);

    // A knock just sent from the Find card (components/AskToJoin): read this browser's memory again, so the card says how
    // it fares, with Cancel my request, as it does for one sent before this visit. The read only adds: the memory no longer
    // lists a request cancelled in this visit, whose card keeps its line and whose row stays quiet until the visit ends.
    const handleAsked = () => {
        if (!publicKey) return;
        void rememberedKnocks(publicKey).then(list => setKnocks(was => [...list, ...was.filter(k => !list.some(n => n.url === k.url))]));
    };
    const askedOpen = (url: string | null): boolean => {
        const origin = communityOrigin(url);
        return !!origin && knocks.some(k => k.url === origin && !k.cancelledAt);
    };

    const knockKey = knocks.map(k => k.url).join(' ');
    // What each community says now, kept fresh while Home is on screen (lib/use-knock-statuses.ts): a yes shows itself with no
    // reload (Damo, 9 Nov 2026). A request cancelled in this visit is not asked again; its card stays with the cancelled line.
    const [knockStatuses, setKnockStatuses] = useKnockStatuses(knocks.filter(k => !cancelledKnocks.has(k.url)), identity);

    // The banner (Marty, 9 Nov): each yes not yet tapped, above everything else on Home, until its Join is tapped. Drawn in
    // Home's one loaded page only: a second place (the loading page) would mount it twice, and a handoff started from the
    // first would be cut off when Home's answer came. Built after the answers it reads (`knockStatuses`, above): a yes that
    // comes in while Home is open brings its banner with it.
    const yesBanners = identity ? knocks.flatMap((k) => {
        const st = knockStatuses[k.url];
        if (!st?.ok || st.value.status !== 'approved' || st.value.member || cancelledKnocks.has(k.url)) return [];
        const invite = st.value.invite;
        if (seenYes.has(yesMark(k.url, invite)) && !bannerThisVisit.has(k.url)) return [];
        const name = k.name ?? k.url.replace(/^https:\/\//, '');
        return [(
            <section key={k.url} data-testid={`home-yes-banner-${k.url}`} aria-label={t('🎉 {name} said yes.', { name })}
                className="mb-3 p-4 rounded-2xl border-2 border-bp-commit-fill bg-white dark:bg-nature-900 shadow-sm">
                <p dir="auto" className="m-0 mb-2 text-lg font-bold leading-tight text-text-primary break-words">{t('🎉 {name} said yes.', { name })}</p>
                <YesJoin knock={k} name={name} identity={identity} testId="home-yes-banner"
                    onTapped={() => tapYesBanner(k, invite)} onJoined={() => joinedHere(k)} />
            </section>
        )];
    }) : [];

    // A yes the key has used (the community says it is a member there now): nothing waits on it, so it is forgotten here.
    useEffect(() => {
        if (!publicKey) return;
        for (const k of knocks) {
            const st = knockStatuses[k.url];
            if (st?.ok && st.value.status === 'approved' && st.value.member) {
                void forgetKnock(publicKey, k.url);
                setJoinedKnocks(was => (was.has(k.url) ? was : new Set(was).add(k.url)));
            }
        }
    }, [knockStatuses, knocks, publicKey]);

    // Told from here (global yes Y2): a request that is done (its yes used, cancelled, or nothing open there any more) lets go
    // of the browser it asked to be told on: the community, the pin, and this browser's registration for that community.
    useEffect(() => {
        if (!identity) return;
        for (const k of knocks) {
            const st = knockStatuses[k.url];
            const done = cancelledKnocks.has(k.url) || joinedKnocks.has(k.url)
                || (!!st?.ok && (st.value.status === 'none' || (st.value.status === 'approved' && !!st.value.member)));
            if (done && readWebPushPin(k.url, identity.publicKey)) void stopTellingMeAtHome(k.url, identity);
        }
    }, [knocks, knockStatuses, cancelledKnocks, joinedKnocks, identity]);

    // The bell's row for a yes (global yes Y3, lib/yes-bell.ts): what each read said, for the requests read. A yes used here
    // (joined in this visit), or a request cancelled, is no yes waiting.
    useEffect(() => {
        if (!publicKey) return;
        const answers = knocks.flatMap((k) => {
            const st = knockStatuses[k.url];
            if (!st?.ok) return [];
            const waiting = st.value.status === 'approved' && !st.value.member && !cancelledKnocks.has(k.url) && !joinedKnocks.has(k.url);
            return [{ url: k.url, name: k.name ?? k.url.replace(/^https:\/\//, ''), invite: waiting && st.value.status === 'approved' ? st.value.invite : null }];
        });
        if (answers.length) noteYesAnswers(publicKey, answers);
    }, [knocks, knockStatuses, cancelledKnocks, joinedKnocks, publicKey]);

    // The row a click on a notice came for (global yes Y2): once the community's answer is read and the row is drawn, into
    // view, and its Join in focus when it is a yes. A row this browser doesn't hold never comes, and nothing happens. It is
    // held in view while the page settles (lib/hold-in-view.ts): a card drawn above it later, App's "Your account is new",
    // pushed it off a 320 px screen in the walk of 16 Nov 2026.
    const releaseLanding = useRef<(() => void) | null>(null);
    useEffect(() => () => releaseLanding.current?.(), []);
    useEffect(() => {
        if (!knockRow || knockStatuses[knockRow] === undefined) return;
        const row = Array.from(document.querySelectorAll<HTMLElement>('[data-knock-row]')).find(el => el.dataset.knockRow === knockRow);
        if (!row) return;
        try { row.scrollIntoView({ block: 'center' }); } catch { /* an old browser: the row is still on the card */ }
        row.querySelector<HTMLElement>('[data-knock-join] button')?.focus();
        releaseLanding.current?.();
        releaseLanding.current = holdInView(row, { block: 'center' });
        onKnockRowSeen?.();
        // `answer`: the Find card is drawn once Home's read is in, which can come after the community's answer.
    }, [knockRow, knockStatuses, knocks, answer, onKnockRowSeen]);

    const handleCancelKnock = async (k: RememberedKnock) => {
        if (!identity) return;
        const name = k.name ?? k.url.replace(/^https:\/\//, '');
        const ok = window.confirm(t(FIND_COMMUNITY_WORDS.cancelConfirmText, { name }));
        if (!ok) return;
        setCancellingKnocks(was => new Set(was).add(k.url));
        setCancelErrors(was => Object.fromEntries(Object.entries(was).filter(([url]) => url !== k.url)));
        const res = await cancelKnock(k.url, identity);
        // `not_found` is the node's answer to every standing but an open request: it lapsed, it was cancelled elsewhere, or a
        // member said yes after this card read it. The node is asked what it holds now, never told, and the button stays busy
        // meanwhile.
        const reread = !res.ok && res.status === 404 && res.code === 'not_found'
            ? await readKnockStatus(k.url, identity)
            : null;
        setCancellingKnocks(was => { const left = new Set(was); left.delete(k.url); return left; });
        if (res.ok) {
            // The card stays and says so. `knocks` keeps this request for the visit, so the pin holds and Find does not
            // vanish under the line that says what happened.
            setCancelledKnocks(was => new Set(was).add(k.url));
        } else {
            if (reread) setKnockStatuses(was => ({ ...was, [k.url]: reread }));
            setCancelErrors(was => ({ ...was, [k.url]: res.message }));
        }
    };

    /**
     * "Got it" on a request the community says it no longer holds: the browser forgets the knock, the card goes, and `knocks`
     * is the list without it, so the pin it held can go (a request nothing holds pins Find until this, or day 61).
     */
    const handleGotIt = async (k: RememberedKnock) => {
        if (!publicKey) return;
        await forgetKnock(publicKey, k.url);
        setKnocks(was => was.filter(item => item.url !== k.url));
    };

    const knocksRef = useRef(knocks);
    knocksRef.current = knocks;

    // The pins to ask by, with the knocks this browser remembers: a member whose list lacks `find` and whose request waits
    // asks for the card that carries the waiting line, or the node never builds it (Lounge L1, review of #2573).
    const askPins = useCallback((ans: Pick<FrameAnswer, 'profile' | 'me' | 'cards'> | null | undefined, at: number = Date.now()) => {
        const hasOpenKnock = knocksRef.current.some(k => !k.cancelledAt && knockStillAnswerable(k, at));
        return askPinned(ans, at, { hasOpenKnock });
    }, []);

    // A read says what the circle is now: a card kept from a tap would hide a community that has since retired it. A read
    // sends nothing to that community, whatever the member wished: only Ask to join on the card does (Marty, 1 Nov).
    const ownCircle = (answer?.cards?.find as HomeFind | undefined)?.circle ?? null;
    useEffect(() => setCircleNow(null), [ownCircle]);

    const currentPins = useCallback((ans: Pick<FrameAnswer, 'profile' | 'me' | 'cards'> | null | undefined, at: number = Date.now()) => {
        const hasOpenKnock = (knocksRef.current ?? knocks).some(k => !k.cancelledAt && knockStillAnswerable(k, at));
        const hasOpenWatch = ((ans?.cards?.find as { watches?: unknown[] })?.watches?.length ?? 0) > 0;
        return pinnedCards(ans, at, { hasOpenKnock, hasOpenWatch });
    }, [knocks]);

    const [watchNote, setWatchNote] = useState<string | null>(null);
    const [reveal, setReveal] = useState(false);
    const [hintOpen, setHintOpen] = useState(false);
    /** The tour ended in this browser (Done or Skip) before the account's answer says so (DESIGN-getting-started-fable.md §2). */
    const [tourOver, setTourOver] = useState(false);
    // "I still have my 12 words" said in this browser, on this page or in Settings (lib/words-kept.ts), over what Home's answer
    // says: it may be one kept from before.
    const [, saidKeptNow] = useState(0);
    const wordsKeptHere = !!publicKey && wordsSaidHere(publicKey);
    // Reset to defaults' Undo (DESIGN-home-default-fable.md §3): the list as it was, while Arrange stays open.
    const [resetUndo, setResetUndo] = useState<HomeLayoutV2 | null>(null);
    const tourOverRef = useRef(false);
    tourOverRef.current = tourOver;
    /** A tour part way in this browser, for "Pick up the tour at step n ›". */
    const [tourProgress, setTourProgress] = useState<TourProgress | null>(null);
    const { run: tourRun, pendingEnd, pendingAgain } = useTour();
    // The Tips card's record as changed on this landing (Next, Don't show, Remove); another landing's is not this one's.
    const [tipsChanged, setTipsChanged] = useState<{ landing: string; record: TipsRecord } | null>(null);
    const tipsRef = useRef<TipsRecord | null>(null);
    // The landing whose once-a-day advance has been written: once per landing, never while Home is in front.
    const tipsLandedFor = useRef<string | null>(null);

    const statusRef = useRef(status);
    const answerRef = useRef<HomeAnswer | null>(null);
    // The node's tag for the answer drawn: the next read sends it, and is a 304 while nothing changed.
    const etagRef = useRef<string | null>(null);
    // This browser's own copy of the layout (the account's once read, or the member's edit); null while it has none.
    const layoutRef = useRef<HomeLayoutV2 | null>(null);
    const drawnRef = useRef<HomeLayoutV2 | null>(null);
    // The one extra read a landing makes for cards the answer wasn't built for (review of #1697, note a: bounded).
    const extraRead = useRef(false);
    // After an add: the new card, whose "…" takes focus once it is drawn; `read`: the add's read of Home has answered, so a
    // card still not drawn has nothing to show, and focus stays on Add a card (review of #1701, finding 3).
    const focusAfterAdd = useRef<{ id: string; read: boolean } | null>(null);
    const [addRead, setAddRead] = useState(0);
    const unsavedRef = useRef(false);
    const layoutSeq = useRef(0);
    // Layout saves still on their way: a read meanwhile doesn't send the same layout again.
    const savingLayout = useRef(0);
    // The cards the answer drawn was built for (the `cards=` it was read with, or the node's own choice: builtFor); null: not known.
    const builtForRef = useRef<string[] | null>(null);
    const inFlight = useRef(false);
    const again = useRef(false);
    const lastStart = useRef(0);
    const mounted = useRef(true);
    const pointRef = useRef(point);
    pointRef.current = point;
    const interestsCardRef = useRef<HTMLDivElement | null>(null);
    const pageRef = useRef<HTMLDivElement | null>(null);
    const wideScreen = useWideScreen();
    const gridRef = useRef<HTMLDivElement | null>(null);
    const [measurePage, cols] = useHomeColumns();
    const setPage = useCallback((el: HTMLDivElement | null) => { pageRef.current = el; measurePage(el); }, [measurePage]);
    // The updater is the only reader, so every report sees the one before it, however many land in one batch, and an
    // unchanged height comes back as the same object and renders nothing. No ref of these: a ref holding this state was
    // written to directly, which changed the state under React and swallowed every height after the first (PR #2748).
    const [cardHeights, setCardHeights] = useState<Readonly<Record<string, PackHeight>>>({});
    const onCardHeight = useCallback((id: string, h: number) => {
        const now = Date.now();
        setCardHeights(prev => settleHeights(prev, { [id]: h }, now));
    }, []);
    // After a Hide: the cards to give focus to, nearest first (the card itself is gone, and so is its "…").
    const focusAfterHide = useRef<string[] | null>(null);
    // The next landing comes after a clear: the kept copy is gone (or going), so the node is asked afresh.
    const skipCopy = useRef(false);
    // The epoch this page last landed under (lib/account-epoch.ts accountEpoch); null until it lands, and from the news of
    // a sign-out or a clear until it lands again.
    const landedUnder = useRef<number | null>(null);
    // How many ends this page has heard: a landing that is itself the first to hear one leaves the reading to the next.
    const endsHeard = useRef(0);

    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    /*
     * The first step of every read and every write this page makes: the epoch, if it is still the one the page landed
     * under (and, for a member, still signed in here); null otherwise, and the call stops there. Taking the epoch takes in
     * any news this tab missed (the channel, the storage event), and the news has the page drop what it held at once (the
     * listener below), so a call that is the first to hear of a clear never carries on with the old render's answer,
     * layout or community (PR #1479's review, round 3: a Hide put back the answer from before Force Clear, or a deleted
     * account's Home under the community it was deleted at). The page's next landing reads as the current account.
     */
    const landedEpoch = useCallback((): number | null => {
        const epoch = accountEpoch();
        if (epoch !== landedUnder.current) return null;
        return !publicKey || accountEpochHolds(epoch) ? epoch : null;
    }, [publicKey]);

    // Whether what was read or started under `epoch` may still be drawn and kept (lib/account-epoch.ts): nothing cleared
    // since, and for a member, still signed in here. The lobby's visitor holds no account.
    const holds = useCallback((epoch: number) => (publicKey ? accountEpochHolds(epoch) : epoch === accountEpoch()), [publicKey]);

    // Kept only while it may be (writeCachedHome checks the epoch, `epoch` being the one the answer was read under, from
    // landedEpoch: never one taken after the answer was).
    const keep = useCallback((a: HomeAnswer, l: HomeLayoutV2 | null, epoch: number) => {
        void writeCachedHome(cacheKey, {
            answer: a, asked: builtForRef.current, etag: etagRef.current, layout: l, layoutUnsaved: unsavedRef.current,
            savedAt: Date.now(),
        }, epoch);
    }, [cacheKey]);

    const draw = (l: HomeLayoutV2 | null) => { drawnRef.current = l; setLayout(l); };

    /*
     * Save the layout on the account, as the phone does (apps/native/app/(tabs)/index.tsx pushLayout). A refusal: the
     * account's copy stands and this one is never sent again by itself. A success clears it.
     */
    const saveLayout = useCallback((next: HomeLayoutV2): Promise<void> => {
        // Signed out or cleared, here or in another tab: nothing more is sent as that account.
        const epoch = landedEpoch();
        if (!publicKey || epoch === null) return Promise.resolve();
        const seq = ++layoutSeq.current;
        savingLayout.current += 1;
        return saveHomePreferences(publicKey, { 'home.layout': next })
            .finally(() => { savingLayout.current -= 1; })
            .then((r) => {
                if (!mounted.current || seq !== layoutSeq.current || !holds(epoch)) return;
                // A newer edit made here while this save was out, and not sent by itself (one made while marked, which a
                // read decided): it is sent now, as any edit on the member's own list (review of #1701 confirmation,
                // finding 2). Otherwise this answer marked it saved and it waited, unsent, for some later read.
                const waiting = unsavedRef.current && layoutRef.current && layoutRef.current !== next ? layoutRef.current : null;
                unsavedRef.current = false;
                // What the node kept: this layout, or a newer one saved from another device (a phone's, another tab's).
                const kept = readLayout(r['home.layout']);
                if (kept && (kept.updatedAt ?? '') > (next.updatedAt ?? '')) {
                    // Newer than this save: the node dropped it. That list stands, and an edit that waited on this save
                    // goes with it, unsent: it was made on a list the account no longer holds (review of #1715, finding 2).
                    layoutRef.current = kept;
                    draw(kept);
                } else if (waiting) {
                    // The node kept this save (never dated later than sent: the node only holds a date to its now).
                    unsavedRef.current = true;
                } else if (kept && layoutRef.current === next && kept.updatedAt !== next.updatedAt && sameList(kept, next)) {
                    // This save, dated earlier by the node (a clock ahead of the node's is held to its now): that date is
                    // this browser's copy's too, so no read takes the copy as newer and sends it again (review of #1715, note 1).
                    layoutRef.current = kept;
                    draw(kept);
                }
                if (answerRef.current) keep(answerRef.current, layoutRef.current, epoch);
                if (unsavedRef.current && waiting) void saveLayout(waiting);
            }, (e: unknown) => {
                if (!mounted.current || seq !== layoutSeq.current || !holds(epoch)) return;
                const code = (e as { status?: number } | null)?.status;
                // Not a refusal (no connection, a timeout, too many): kept in this browser, sent again after the next read.
                if (typeof code !== 'number' || code < 400 || code >= 500 || code === 408 || code === 429) return;
                const answered = answerRef.current?.layout;
                unsavedRef.current = false;
                const account = readLayout(answered);
                layoutRef.current = account;
                draw(account);
                if (answerRef.current) keep(answerRef.current, account, epoch);
            });
    }, [publicKey, keep, holds, landedEpoch]);

    // The cards an answer read with no `cards=` was built for: the node's own choice from the account's list, by its own
    // pin (a member's first 30 days). Not the knocks this browser remembers: the node knows nothing of them, so a read
    // that was not told to build Find for a waiting request did not, and the follow-up read asks for it (askPins).
    const builtFor = (a: HomeAnswer): string[] => cardsToAsk(readLayout(a.layout), askPinned(a, Date.now()), frameOf(a));

    const fetchHome = useCallback(async (why: 'landing' | 'doorbell' | 'poll' | 'return' | 'retry' | 'point' | 'layout') => {
        // Signed out, here or in another tab: nothing more is read as that account. Cleared since the page landed: it
        // lands again (the news has it do so), and that landing reads afresh, as the current account.
        const epoch = landedEpoch();
        if (epoch === null) return;
        if (inFlight.current) { again.current = true; return; }
        inFlight.current = true;
        lastStart.current = Date.now();
        try {
            const p = sentPoint(pointRef.current, drawnRef.current);
            // `cards=` from the list drawn (lib/home-layout.ts cardsToAsk), the newcomer's for a member with none; none only on
            // a first read with no answer in hand, so the node draws the account's own list (review of #1697, note a). Never
            // left off after that: the node would build its whole old catalogue every read (review of #1701, finding 6).
            const held = answerRef.current;
            const sent = drawnRef.current || (held?.me && !held.welcome)
                ? cardsToAsk(drawnRef.current, askPins(held), held ? frameOf(held) : null) : undefined;
            const readPromise = getHome({ cards: sent, ...(p ? { lat: p.lat, lng: p.lng } : {}) },
                answerRef.current ? etagRef.current : null);
            markHomeInflight(readPromise);
            const read = await readPromise;
            // The page has gone, or a sign-out or a clear came while the read was out: what it brought is not this
            // page's to draw or keep any more.
            if (!mounted.current || !holds(epoch)) return;
            // 304: the copy drawn is still the answer, layout and all (its tag covers the cards asked). Anything not sent
            // since is sent again.
            if (read?.notModified && answerRef.current) {
                recordHomeAnswer(answerRef.current, publicKey);
                builtForRef.current = sent ?? builtFor(answerRef.current);
                if (unsavedRef.current && layoutRef.current && savingLayout.current === 0) void saveLayout(layoutRef.current);
                // The account's interests are the ones in the copy drawn: a change made here that never reached them is
                // sent again while they are unchanged since (lib/home-interests.ts).
                const me = answerRef.current.me;
                if (publicKey && me) {
                    const settled = settleInterests(publicKey, me.interests, me.interestsUpdatedAt);
                    setInterests(settled.movedUp ? settled.interests : null);
                }
                if (statusRef.current === 'offline' || why === 'retry') setLive(t('Home updated.'));
                statusRef.current = 'ready';
                setStatus('ready');
                return;
            }
            const a = read && !read.notModified ? read.answer : null;
            // Only an answer shaped as Home is drawn (a proxy's page or an odd reply is a failed read, never a crash).
            if (!a || typeof a !== 'object' || !a.cards || typeof a.cards !== 'object' || Array.isArray(a.cards)) throw new Error('not a Home answer');
            recordHomeAnswer(a, publicKey);
            etagRef.current = read && !read.notModified ? read.etag : null;
            // Which list stands (lib/home-layout.ts pickLayout): the account's or this browser's, by date. A visitor keeps no layout.
            const account = readLayout(a.layout);
            const local = layoutRef.current;
            const member = !!a.me && !a.welcome;
            const pick = member ? pickLayout(account, local) : { layout: null, push: false };
            unsavedRef.current = !!pick.layout && pick.layout === local && (pick.push || unsavedRef.current);
            layoutRef.current = pick.layout;
            if (publicKey && a.me) {
                // The account's interests are this browser's Market favourites too; a change made here that never reached
                // the account (while it is unchanged since), and ones an older build kept only here, are sent up instead.
                const settled = settleInterests(publicKey, a.me.interests, a.me.interestsUpdatedAt);
                setInterests(settled.movedUp ? settled.interests : null);
            }
            builtForRef.current = sent ?? builtFor(a);
            answerRef.current = a;
            setAnswer(a);
            draw(pick.layout);
            if (statusRef.current === 'offline' || why === 'retry') setLive(t('Home updated.'));
            statusRef.current = 'ready';
            setStatus('ready');
            setFailure(null);
            keep(a, layoutRef.current, epoch);
            // This browser's list, newer than the account's (an edit made offline, or one whose save failed), is sent.
            const saving = unsavedRef.current && layoutRef.current && savingLayout.current === 0
                ? saveLayout(layoutRef.current) : null;
            // The list drawn asks for cards this answer wasn't built for (a first landing here, or another device's edit), or
            // has Home's point go otherwise (a saved search closer than the list it was read by): one more read for them,
            // once a landing, after the save's answer.
            const built = builtForRef.current ?? [];
            const goes = sentPoint(pointRef.current, pick.layout);
            const moved = !!p && !!goes && (goes.lat !== p.lat || goes.lng !== p.lng);
            if (member && !extraRead.current && (moved || cardsToAsk(pick.layout, askPins(a), frameOf(a)).some(id => !built.includes(id)))) {
                extraRead.current = true;
                if (saving) void saving.then(() => fetchHomeRef.current?.('layout'));
                else again.current = true;
            }
        } catch (e) {
            if (!mounted.current || !holds(epoch)) return;
            const standing = standingFromRefusal(e);
            // The web app is pointed at a server not known to run 1.4.0 (lib/node-version-gate.ts): the gate's own line, which
            // says what it is, and nothing drawn from before. Never "couldn't reach" or "showing what we had".
            const refused = standing ? standing.sentence : isNodeTooOldError(e) ? e.message : null;
            if (refused) {
                answerRef.current = null;
                setAnswer(null);
                statusRef.current = 'failed';
                setStatus('failed');
                setFailure({ message: refused });
                setLive(refused);
            } else if (answerRef.current) {
                statusRef.current = 'offline';
                setStatus('offline');
                setLive(t(HOME_WORDS.offline));
            } else {
                statusRef.current = 'failed';
                setStatus('failed');
                const code = (e as { status?: number } | null)?.status;
                const said = (e as Error | null)?.message;
                setFailure((code === 401 || code === 403) && said ? { message: said } : 'failed');
            }
        } finally {
            inFlight.current = false;
            if (again.current && mounted.current) {
                again.current = false;
                void fetchHomeRef.current?.('doorbell');
            }
        }
    }, [keep, saveLayout, publicKey, holds, landedEpoch]);
    const fetchHomeRef = useRef(fetchHome);
    fetchHomeRef.current = fetchHome;

    // The knocks are read after the first answer may be in: a request that waits pins Find, and a list without it never asked
    // for it, so the card that carries the waiting line is read for now (a read that knows the knocks asks for it by itself).
    useEffect(() => {
        const held = answerRef.current;
        const built = builtForRef.current;
        if (!held?.me || held.welcome || !built || !knocks.length) return;
        if (cardsToAsk(drawnRef.current, askPins(held), frameOf(held)).some(id => !built.includes(id))) void fetchHomeRef.current('layout');
    }, [knockKey]);

    // Landing: the copy this browser kept, drawn at once, then the node.
    useEffect(() => {
        let cancelled = false;
        answerRef.current = null;
        etagRef.current = null;
        layoutRef.current = null;
        drawnRef.current = null;
        extraRead.current = false;
        builtForRef.current = null;
        setAnswer(null);
        // What this landing's reads and writes are under: news after this is a reason to land again (landedEpoch). News
        // taken in by this very call has the page land again at once, and that landing, with the community as it is
        // now, is the one that reads.
        const heard = endsHeard.current;
        const epoch = accountEpoch();
        if (endsHeard.current !== heard) return;
        landedUnder.current = epoch;
        // Signed out (here or in another tab) since this page loaded: nothing of the member's is read or drawn.
        if (publicKey && !accountEpochHolds()) {
            statusRef.current = 'signed-out';
            setStatus('signed-out');
            return;
        }
        statusRef.current = 'loading';
        setStatus('loading');
        const afterClear = skipCopy.current;
        skipCopy.current = false;
        (afterClear ? Promise.resolve(null) : readCachedHome(cacheKey)).then((cached) => {
            if (cancelled || !mounted.current) return;
            // A sign-out or a clear came while the copy was read: what it read is from before, and the page lands again.
            if (landedEpoch() === null) return;
            if (cached && !answerRef.current) {
                recordHomeAnswer(cached.answer, publicKey);
                answerRef.current = cached.answer;
                builtForRef.current = cached.asked ?? null;
                etagRef.current = cached.etag;
                layoutRef.current = cached.layout;
                unsavedRef.current = cached.layoutUnsaved;
                setAnswer(cached.answer);
                const ans = cached.answer;
                draw(ans.me && !ans.welcome ? pickLayout(readLayout(ans.layout), cached.layout).layout : null);
            }
        }).finally(() => {
            if (!cancelled) void fetchHomeRef.current('landing');
        });
        return () => { cancelled = true; };
    }, [cacheKey, landing, publicKey]);

    // A sign-out or a clear, here or in another tab (lib/account-epoch.ts): what this page holds goes at once, and it
    // lands again, which reads nothing as a member who signed out, and reads afresh after a clear.
    useEffect(() => onAccountEpochEnd((end) => {
        // Nothing this page started or holds is current until it has landed again.
        endsHeard.current += 1;
        landedUnder.current = null;
        answerRef.current = null;
        etagRef.current = null;
        layoutRef.current = null;
        drawnRef.current = null;
        builtForRef.current = null;
        unsavedRef.current = false;
        setAnswer(null);
        setLayout(null);
        setInterests(null);
        setArranging(false);
        setPickerOpen(false);
        setSettingsFor(null);
        // Said in the same render as her Home goes, never a moment of "Loading" between.
        if (end === 'signed-out' && publicKey) {
            statusRef.current = 'signed-out';
            setStatus('signed-out');
        }
        skipCopy.current = true;
        setLanding((n) => n + 1);
    }), [publicKey]);

    // Doorbells, the tab coming back, and the safety poll.
    useEffect(() => {
        const settle = createHomeBellSettle({ run: () => { void fetchHomeRef.current('doorbell'); }, settleMs: HOME_DOORBELL_DEBOUNCE_MS });
        let stale = false;
        let openedAt = 0;
        // `crowd`: the bell reached every tab near it at once, so this tab waits its own random turn (createHomeBellSettle).
        const ring = (crowd: boolean) => {
            if (document.hidden) { stale = true; return; }
            settle.ring(crowd);
        };
        const offOpen = onSocketOpen(() => { openedAt = Date.now(); });
        const offSync = onSyncActivity((run) => {
            // The socket's own catch-up as it opens, just after Home was read: nothing has happened yet.
            if (Date.now() - openedAt < 2_000 && openedAt - lastStart.current < SOCKET_OPEN_QUIET_MS && lastStart.current > 0) return;
            // A run asked for only by new listings by someone else (lib/sync-coordinator SyncScope) is a crowd's.
            ring(run?.scope === 'listings');
        });
        // A listing by someone else, written into the lists ahead of any read (lib/live-posts): a crowd's too.
        const offLive = onLivePostChange(() => ring(true));
        // A new notice (an announcement, a moderation notice): "From your community" comes with the alert (§5.2), 3 s on.
        const offNotice = onSystemAnnouncement(() => ring(false));
        // The member put a notice away (the alert, or Home's own Mark as read): the card goes now, not at the next poll.
        const onSeen = () => { void fetchHomeRef.current('doorbell'); };
        window.addEventListener(NOTICES_SEEN_EVENT, onSeen);
        const onRead = () => { void fetchHomeRef.current('doorbell'); };
        const unsubRead = onConversationRead(onRead);
        const onVisibility = () => {
            if (document.hidden) return;
            if (stale || Date.now() - lastStart.current > HOME_RETURN_STALE_MS) {
                stale = false;
                void fetchHomeRef.current('return');
            }
        };
        document.addEventListener('visibilitychange', onVisibility);
        const poll = setInterval(() => { if (!document.hidden) void fetchHomeRef.current('poll'); }, withJitter(HOME_SAFETY_POLL_MS));
        return () => {
            settle.cancel();
            offOpen();
            offSync();
            offLive();
            offNotice();
            window.removeEventListener(NOTICES_SEEN_EVENT, onSeen);
            unsubRead();
            document.removeEventListener('visibilitychange', onVisibility);
            clearInterval(poll);
        };
    }, []);

    // The one-time reveal and hint (§6.2), for a member, once their Home has something to show.
    useEffect(() => {
        if (!publicKey || !answer || answer.welcome || landedEpoch() === null) return;
        if (!readFlag(revealKey(publicKey))) {
            writeFlag(revealKey(publicKey));
            if (!reducedMotion()) setReveal(true);
        }
        setHintOpen(!readFlag(hintKey(publicKey)));
    }, [publicKey, !!answer]);

    // ── Tips (scratch/home/TIPS-DESIGN-fable.md): the node's list from the answer in hand, the record this browser's ──
    // The web holds no role on the node, so a community whose door is admins-only leaves the invites tip out for all.
    const tipsList = answer?.me && !visitor ? tipsFor({ profile: String(answer.profile), features: answer.features }, null) : [];
    const tipsLanding = publicKey && answer?.me && !visitor ? `${publicKey}:${landing}` : null;
    // Once per landing, with an answer in hand (the kept copy counts: tips work with no connection), read in the same
    // render as the cards so the card is there from the first draw: a tip first shown on an earlier local day is marked
    // seen and the next one drawn.
    const tipsLanded = useMemo(() => (publicKey && tipsLanding ? tipOnLanding(readTips(publicKey), tipsList, localDay()).record : null),
        [tipsLanding]);
    const tips = tipsChanged && tipsChanged.landing === tipsLanding ? tipsChanged.record : tipsLanded;
    tipsRef.current = tips;
    const keepTips = useCallback((next: TipsRecord) => {
        if (!tipsLanding) return;
        tipsRef.current = next;
        setTipsChanged({ landing: tipsLanding, record: next });
        if (publicKey) writeTips(publicKey, next);
    }, [publicKey, tipsLanding]);
    // The landing's advance is kept, once.
    useEffect(() => {
        if (!publicKey || !tipsLanding || !tipsLanded || tipsLandedFor.current === tipsLanding || landedEpoch() === null) return;
        tipsLandedFor.current = tipsLanding;
        writeTips(publicKey, tipsLanded);
    }, [tipsLanding, tipsLanded]);
    const tipsView = tips && answer?.me && !visitor ? tipNow(tips, tipsList, localDay()).view : null;
    const tipsSlug = tipsView?.tip.guide;
    useEffect(() => {
        let active = true;
        if (tipsSlug && !tipsGuide) {
            loadBundledGuide()
                .then((guide) => {
                    if (active) setTipsGuide(guide);
                })
                .catch(() => {});
        }
        return () => {
            active = false;
        };
    }, [tipsSlug, tipsGuide]);

    const now = Date.now();
    const myInterests = interests ?? answer?.me?.interests ?? [];
    const hasOpenKnock = knocks.some(k => !k.cancelledAt && knockStillAnswerable(k, now));
    /** The reader's role, when Welcome's links need it (roleForWelcome, below). */
    const [inviteRole, setInviteRole] = useState<string | null | undefined>(undefined);
    // The community's welcome (core communityWelcomeCard, the phone's one rule from slice S7; here slice W2): a member's, a
    // newcomer's until its own × (the layout's COMMUNITY_WELCOME_DISMISSED_KEY, on the account), drawn only with something to
    // say: the owners' words, who brought them, the first one here, or an owner's way to write one. The web's lobby (a visitor)
    // and a suspended member get none, as the web's other member cards.
    const welcomeMember = !!answer?.me && !answer.welcome && !visitor && answer.me.standing === 'member';
    const welcomeDismissedAt = layout?.dismissed?.[COMMUNITY_WELCOME_DISMISSED_KEY] ?? null;
    const welcomeCard = answer && welcomeMember ? communityWelcomeCard(answer, { role: inviteRole, dismissedAt: welcomeDismissedAt, now }) : null;
    const communityWelcome: CommunityWelcomeProps | null = answer && welcomeCard ? {
        card: welcomeCard,
        onSayHello: (key) => onNavigate('messages', key),
        // Only where the reader can invite (core readerMayInvite, the phone's rule): where only admins invite, once the node
        // has said they are an owner or admin.
        onInvite: readerMayInvite(answer.features, inviteRole) ? () => onNavigate('people-invites') : undefined,
        // Written in the community's Settings (slice S6), which only its owners open.
        writeHref: `${getNodeApiUrl()}/settings#from=pwa`,
        // Its × is kept on the account (dismissWelcomeFrom); focus goes to the first heading left, never to <body>.
        onAway: () => {
            if (changeLayout(current => dismissWelcomeFrom(current, Date.now()))) {
                setTimeout(() => gridRef.current?.querySelector<HTMLElement>('h2[tabindex="-1"]')?.focus(), 0);
            }
        },
    } : null;
    // "Riverside's welcome ›" on the community card: the owners' words again whenever the welcome itself is not drawn (put away,
    // or past the newcomer's days), so they are never on Home twice (core communityWelcomeAgainLine, the phone's rule, §4.2).
    const welcomeAgainWords = answer && welcomeMember && !welcomeCard ? communityWelcomeWords(answer) : null;
    const welcomeAgainLine = welcomeAgainWords && answer ? communityWelcomeAgainLine(answer) : null;
    const welcomeAgain = welcomeAgainWords && welcomeAgainLine ? <CommunityWelcomeAgain line={welcomeAgainLine} words={welcomeAgainWords} /> : null;
    // Credit someone gave them (core giftCard, DESIGN-credit-unlock-offer-fable.md §2.5, slice FO4; the phone's FO3): the full
    // card, its one-line band after "Not now" (kept on the account, GIFT_NOT_NOW_KEY), or the thank-you once it opened. A
    // member's own, never a visitor's or a suspended member's; none where Beans are off. A thank-you closed over another
    // screen (lib/gift-moment.ts) counts at once and is kept on the account below.
    const giftCommunityName = typeof answer?.cards.community?.name === 'string' ? answer.cards.community.name : '';
    useEffect(() => { noteGiftContext({ community: giftCommunityName, stars: starterStars, gift: answer?.me?.gift ?? null }); }, [giftCommunityName, starterStars, answer?.me?.gift]);
    const giftGuide = useIdeasGuide(!!answer?.me?.gift);
    const thankedAway = peekGiftThanked();
    const giftDismissed = thankedAway ? { ...(layout?.dismissed ?? {}), [GIFT_THANKED_KEY]: thankedAway } : layout?.dismissed ?? null;
    const gift = answer && welcomeMember ? giftCard({
        gift: answer.me?.gift, community: giftCommunityName, me: identity?.callsign ?? '', dismissed: giftDismissed,
        beans: answer.features.beans !== false, guide: giftGuide, wide: cols > 1, expand: giftExpand,
    }) : null;
    // Kept on the account once Home has landed (dismissGift keeps the later stamp); until then it counts here as it is.
    useEffect(() => {
        const at = peekGiftThanked();
        if (at && answer?.me && changeLayout(current => dismissGift(current, GIFT_THANKED_KEY, Date.now(), at))) takeGiftThanked();
    }, [answer]);
    const giftIdeas = gift?.kind === 'card' && cols > 1 ? giftIdeasSheet({ stars: starterStars, beans: answer?.features.beans !== false, guide: giftGuide, gift: answer?.me?.gift }) : null;
    const shown = answer ? shownFrame(answer, layout, { now, interests: myInterests, interestsOpen, tipsUp: !!tipsView, tourOver, hasOpenKnock, knocks, wordsKeptHere, communityWelcome: !!communityWelcome, giftCard: !!gift }) : [];
    /** The layout edits start from: the one drawn, or the starter set for a Home never saved once the tour has ended. */
    const drawnBase = () => shownLayout(answerRef.current, drawnRef.current, { tourOver: tourOverRef.current });
    const startUp = shown.some(c => c.type === 'start');
    const isVisitor = !answer || !!answer.welcome || !answer.me;
    const notesUnderFirst = cols === 1 || (!!shown[0] && spansRow(shown[0].type));
    // Arrange (slice A1): Home as it is drawn, nothing folded and nothing moved. `arrangeList` is every card on the member's list
    // this node can show; those Home draws stay in the grid exactly where they stand, and the rest (nothing to show now) go
    // to the strip under them. null: Home as usual.
    const foldedPins = answer ? currentPins(answer, now) : [];
    const arrangeList = arranging && answer && !isVisitor
        ? arrangeCards(cardOrder(shownLayout(answer, layout, { tourOver }), foldedPins), shown, type => cardOnNode(type, frameOf(answer)), foldedPins)
            .filter(c => c.type !== FIXED_LAST || !!answer.cards.community)
        : null;
    const inArrange = !!arrangeList;
    /** Whether Home draws this card now: it has something to say, and "Your way back in" has been drawn (it can put itself away). */
    const drawnNow = (c: Pick<HomeCardInstance, 'id' | 'type'>) => shown.some(s => s.id === c.id) && (c.type !== 'safety' || safetyDrawn);
    // A card drawn as arriving (slice K7) is not on the member's list: with nothing to show it is not in the strip either.
    const idle = arrangeList ? arrangeList.filter(c => !drawnNow(c) && !isArrivingCard(shownLayout(answer, layout, { tourOver }), c.id)) : [];
    const idleKey = idle.map(c => c.id).join(',');
    // The cards Arrange moves among: the drawn cards that stand on the member's list, in the saved order. The cards with
    // nothing to show keep their slots in that list, untouched, which is what lets a card move among the ones a member sees.
    const savedIds = new Set(inArrange ? listOf(shownLayout(answer, layout, { tourOver })).map(c => c.id) : []);
    // A card drawn as arriving (slice K7) moves too: the move keeps it first (on the list, stamped), then moves it.
    // The welcome's row is not arrangeable (DESIGN-onboarding-home-landing-fable.md §4.1): it keeps its place and leaves by its own buttons.
    const movableNow = inArrange ? shown.filter(c => drawnNow(c) && c.type !== 'start' && canMoveCard(c.type, foldedPins) && (savedIds.has(c.id) || isArrivingCard(shownLayout(answer, layout, { tourOver }), c.id))) : [];
    // Dragging a card (A2): the lifted card's place is live, so the cards are laid out in the order the drop would make.
    const movableIds = movableNow.map(c => c.id);
    const drag = useArrangeDrag({ gridRef, enabled: inArrange, onDrop: dropInArrange, ids: movableIds, place: placeInArrange });
    const liveShown = inArrange && drag.lift ? reorderIds(shown, movableIds, drag.lift.id, drag.lift.to) : shown;
    const shownKey = liveShown.map(c => `${c.id}:${c.type}`).join(',');

    // Each child reports its own height at mount and by its own ResizeObserver, but that comes a frame late, so when the
    // columns or the list change every child is read here, before the paint. The grid's direct children are the packed ones.
    useLayoutEffect(() => {
        const grid = gridRef.current;
        if (cols <= 1 || !grid || typeof ResizeObserver === 'undefined') return;
        const seen: Record<string, number> = {};
        for (const el of Array.from(grid.children) as HTMLElement[]) {
            const id = packIdOf(el);
            if (id) seen[id] = packedHeight(el);
        }
        const now = Date.now();
        setCardHeights(prev => settleHeights(prev, seen, now));
    }, [cols, shownKey, inArrange, idleKey, notesUnderFirst, hintOpen, safetyDrawn]);

    /**
     * The grid's children in packing order, for the cards in `cards`' order: what Home packs, and what a held card's place is
     * worked out on (`placeInArrange`), so the two can never disagree. `heightOf` gives each one's height.
     */
    function packItems(cards: readonly HomeCardInstance[], heightOf: (id: string) => number): PackableCard[] {
        const items: PackableCard[] = [];
        // Arrange's two extras come after every drawn card and are full rows, so no drawn card changes its cell when Arrange
        // opens: the packing places in order, and a full row waits for every column. The strip, when there is one, then the tile.
        const extras: PackableCard[] = [
            ...(idleKey ? [{ id: ARRANGE_STRIP, height: heightOf(ARRANGE_STRIP), fullRow: true }] : []),
            { id: ARRANGE_ADD, height: heightOf(ARRANGE_ADD), fullRow: true },
        ];
        for (let i = 0; i < cards.length; i++) {
            const card = cards[i];
            if (card.type === 'safety' && !safetyDrawn) continue;
            // Arrange's strip and tile stand last, before the community card.
            if (inArrange && card.type === FIXED_LAST) items.push(...extras);
            items.push({ id: card.id, height: heightOf(card.id), fullRow: spansRow(card.type) });
            if (i === 0 && notesUnderFirst) {
                if (hintOpen && !isVisitor && !startUp) items.push({ id: NOTE_HINT, height: heightOf(NOTE_HINT), fullRow: true });
            }
        }
        if (inArrange && !cards.some(c => c.type === FIXED_LAST)) items.push(...extras);
        return items;
    }

    const packedList = useMemo(() => {
        if (cols <= 1 || typeof ResizeObserver === 'undefined') return [];
        if (Object.keys(cardHeights).length === 0) return [];
        return packHome(packItems(liveShown, (id) => cardHeights[id]?.height ?? 0), cols);
    }, [cols, shownKey, inArrange, idleKey, cardHeights, notesUnderFirst, hintOpen, isVisitor, startUp, safetyDrawn]);

    const packedMap = useMemo(() => new Map(packedList.map(p => [p.id, p])), [packedList]);
    const isPacked = typeof ResizeObserver !== 'undefined' && cols > 1 && packedList.length > 0;

    /**
     * Where a held card lands with the pointer at `point` (px from the grid's corner): core's `placeLifted` (design §2.3) on
     * the same packing the grid draws. Packed, the cells are the packing's, from the heights it packs with and the columns
     * as drawn (each at most 576 px, the grid centred); one column is the cards as they stand, each with its margins.
     */
    function placeInArrange(id: string, point: { x: number; y: number }, current: number): number {
        const grid = gridRef.current;
        if (!grid) return current;
        const width = grid.clientWidth;
        const n = isPacked ? cols : 1;
        const colWidth = Math.min(HOME_COLUMN_MAX, (width - (n - 1) * HOME_COLUMN_GAP) / n);
        const left = (width - (n * colWidth + (n - 1) * HOME_COLUMN_GAP)) / 2;
        let heightOf = (k: string) => cardHeights[k]?.height ?? 0;
        if (!isPacked) {
            const outer = new Map<string, number>();
            for (const el of Array.from(grid.children) as HTMLElement[]) {
                const k = packIdOf(el);
                const css = getComputedStyle(el);
                if (k) outer.set(k, packedHeight(el) + (parseFloat(css.marginTop) || 0) + (parseFloat(css.marginBottom) || 0));
            }
            heightOf = (k) => outer.get(k) ?? 0;
        }
        const items = packItems(shown, heightOf).map(it => ({ ...it, movable: movableIds.includes(it.id) }));
        return placeLifted(items, id, { x: point.x - left, y: point.y }, n, colWidth, isPacked ? HOME_COLUMN_GAP : 0, current);
    }

    // ── Arrange (DESIGN-home-layout-fable.md §3.2) ──
    // The card it was entered from, whose "…" takes focus back at Done (Arrange › when there is none).
    const arrangeFrom = useRef<string | null>(null);
    // The next focus at Done: a pointer's Done leaves the page where it is; a key's goes where focus goes.
    const arrangeBack = useRef<{ quiet: boolean } | null>(null);
    // After a move: the arrow to keep focus on, or its twin once it is off at an end.
    const focusArrow = useRef<{ id: string; dir: 'up' | 'down' } | null>(null);
    /** A drag let go (L3): the same list an arrow would have made, saved at once; focus and scroll go where the card landed. */
    function dropInArrange(id: string, to: number) {
        const card = movableNow.find(c => c.id === id);
        if (!card) return;
        focusArrow.current = { id, dir: 'up' };
        if (!changeLayout((l) => moveCardTo(l, id, to, movableNow, Date.now(), foldedPins))) { focusArrow.current = null; return; }
        setLive(arrangeMovedLine(cardLabelName(card, String(answer?.profile)), to + 1, movableNow.length));
    }
    // Arrange opened by a hold whose press goes on as a drag: the page stays where it is under the finger (no scroll to the card).
    const arrangeHeld = useRef(false);
    function startArrange(from?: string, press?: HeldPress) {
        arrangeFrom.current = from ?? null;
        arrangeHeld.current = !!press;
        setArranging(true);
        setLive(t(ARRANGE_WORDS.openedDrag));
        // The hold goes on as a drag (A2): the card lifts as soon as Arrange has drawn it.
        if (from && press) drag.adopt(from, press);
    }
    function endArrange(quiet = false) {
        arrangeBack.current = { quiet };
        setArranging(false);
    }
    const endArrangeRef = useRef(endArrange);
    endArrangeRef.current = endArrange;
    // The bar stands over the top of the page and a phone's tab bar over its bottom: what a move, Tab or Shift+Tab brings
    // into view stops clear of both. The bar's height follows the language and the text size, so it is measured.
    useEffect(() => {
        const scroller = pageRef.current?.closest('main');
        const bar = pageRef.current?.querySelector<HTMLElement>('[data-testid="home-arrange-bar"]');
        if (!inArrange || !scroller || !bar) return;
        const keepClear = () => {
            scroller.style.scrollPaddingTop = `${bar.offsetHeight + ARRANGE_CLEAR_PX}px`;
            scroller.style.scrollPaddingBottom = getComputedStyle(scroller).paddingBottom;
        };
        keepClear();
        const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(keepClear);
        watch?.observe(bar);
        return () => {
            watch?.disconnect();
            scroller.style.scrollPaddingTop = '';
            scroller.style.scrollPaddingBottom = '';
        };
    }, [inArrange]);
    useEffect(() => {
        const page = pageRef.current;
        if (inArrange) {
            const id = arrangeFrom.current;
            const arrow = id && (page?.querySelector<HTMLElement>(`[data-testid="home-arrange-up-${id}"]:not([disabled])`) ?? page?.querySelector<HTMLElement>(`[data-testid="home-arrange-down-${id}"]:not([disabled])`));
            const held = arrangeHeld.current;
            arrangeHeld.current = false;
            (arrow || page?.querySelector<HTMLElement>('[data-testid="home-arrange-done"]'))?.focus(held ? { preventScroll: true } : undefined);
            // Opened by a hold: the card is under the finger that holds it, so nothing scrolls.
            if (!held && arrow) arrow.closest('section')?.scrollIntoView?.({ block: 'center' });
            else if (!held) page?.scrollIntoView?.({ block: 'start' });
            // Escape is Done, unless a dialog in front has the keys (components/dialog-focus.ts).
            const onKey = (e: KeyboardEvent) => {
                if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[aria-modal="true"]')) return;
                e.preventDefault();
                endArrangeRef.current();
            };
            document.addEventListener('keydown', onKey);
            return () => document.removeEventListener('keydown', onKey);
        }
        const back = arrangeBack.current;
        arrangeBack.current = null;
        if (!back) return;
        const id = arrangeFrom.current;
        const target = (id && page?.querySelector<HTMLElement>(`[data-testid="home-card-${id}"] [data-testid="home-card-menu"]`))
            || page?.querySelector<HTMLElement>('[data-testid="home-arrange-open"]');
        target?.focus({ preventScroll: back.quiet });
    }, [inArrange]);
    // Before the slide below, which puts a moved card back where it stood for 150 ms: focus and scroll have to see where it landed.
    useLayoutEffect(() => {
        const moved = focusArrow.current;
        if (!moved) return;
        focusArrow.current = null;
        const page = pageRef.current;
        const twin = moved.dir === 'up' ? 'down' : 'up';
        const arrow = page?.querySelector<HTMLElement>(`[data-testid="home-arrange-${moved.dir}-${moved.id}"]:not([disabled])`)
            ?? page?.querySelector<HTMLElement>(`[data-testid="home-arrange-${twin}-${moved.id}"]:not([disabled])`);
        arrow?.focus();
        arrow?.closest('section')?.scrollIntoView?.({ block: 'nearest' });
    }, [layout]);
    // A moved card slides from where it stood (none with reduced motion), the held card too: it is the preview of the drop,
    // and its band is in the pointer's hand (A2). Entering Arrange moves nothing, so it has no settle of its own.
    const stood = useRef(new Map<string, { x: number; y: number }>());
    useLayoutEffect(() => {
        const grid = gridRef.current;
        const calm = reducedMotion();
        if (!inArrange || !grid) { stood.current = new Map(); return; }
        const box = grid.getBoundingClientRect();
        const next = new Map<string, { x: number; y: number }>();
        for (const el of Array.from(grid.children) as HTMLElement[]) {
            const id = packIdOf(el);
            if (!id) continue;
            const r = el.getBoundingClientRect();
            const at = { x: r.left - box.left, y: r.top - box.top };
            const was = stood.current.get(id);
            next.set(id, at);
            if (!calm && was && (was.x !== at.x || was.y !== at.y)) {
                el.animate?.([{ transform: `translate(${was.x - at.x}px, ${was.y - at.y}px)` }, { transform: 'none' }], { duration: 150, easing: 'ease-out' });
            }
        }
        stood.current = next;
        drag.follow();
    }, [inArrange, shownKey, packedList, drag.ended]);

    // ── "Save this search to Home" from the Market (Marty, 7 Oct) ──
    // The search to add, its dialog open; and why one couldn't be (the same search there, five there, Home full, Home not
    // answered), shown until closed and said: never a silent no.
    const [addSearch, setAddSearch] = useState<HomeSearchSettings | null>(null);
    const [saveNote, setSaveNote] = useState<string | null>(null);
    const noteSaveSearch = (line: string) => { setSaveNote(line); setLive(line); };
    // The search handed over that this page has taken: each is taken once, even before App lets go of it.
    const takenSearch = useRef<HomeSearchSettings | null>(null);
    useEffect(() => {
        if (!saveSearch) { takenSearch.current = null; return; }
        if (status === 'loading' || !answer || takenSearch.current === saveSearch) return;
        takenSearch.current = saveSearch;
        onSaveSearchTaken?.();
        setSaveNote(null);
        if (answer.welcome || !answer.me || visitor) { noteSaveSearch(t(LIB_LINES.saveSearchNotNow)); return; }
        const state = saveSearchState(drawnBase(), saveSearch);
        if (state !== 'add') { noteSaveSearch(saveSearchLine(state, saveSearch.q)!); return; }
        pageRef.current?.scrollIntoView?.({ block: 'start' });
        setAddSearch(saveSearch);
    }, [saveSearch, status, answer]);

    // ── A tool's Home card, from its one offer inside the tool (T0.3) ──
    // Taken once, as the saved search is; added as the picker adds (first, under Needs you, said). A card already on Home,
    // or one Home can't take, is left as it is.
    const takenCardType = useRef<string | null>(null);
    useEffect(() => {
        if (!addCardType) { takenCardType.current = null; return; }
        if (status === 'loading' || !answer || takenCardType.current === addCardType) return;
        takenCardType.current = addCardType;
        onAddCardTaken?.();
        if (answer.welcome || !answer.me || visitor) return;
        if (drawnBase()?.cards.some(c => c.type === addCardType)) return;
        addToHome(addCardType);
    }, [addCardType, status, answer]);

    // ── The tour's Home side (DESIGN-getting-started-fable.md §2–§3) ──
    // The bar is App's (lib/tour-store.ts); Home lends it the chips (Add's own path) and applies the end as it opens: one
    // layout write, then the account's record. Nothing here starts a tour by itself.
    // With the global showcase on, Commons and Ledger are previews there and the tour has their steps, as the phone's does (T5).
    const tourNode = { global: String(answer?.profile) === 'global', beans: answer?.features.beans !== false, showcase: answer?.features.showcase === true, forum: forumOn(answer?.features) };
    const tourTotal = tourSteps('web', tourNode).length;
    const member = !!answer?.me && !answer.welcome && !visitor;
    // The last step offers no chips any more (DESIGN-home-default-fable.md §2.3: Home already holds the default list); the
    // bar's chip row is removed with Welcome's body in slice D3.
    const chips: string[] = [];
    const addToHomeRef = useRef<(type: string) => void>(() => {});
    async function sendTourRecord(pk: string, record: ReturnType<typeof tourRecord>) {
        try {
            await saveHomePreferences(pk, { tour: record });
            keepPendingTourRecord(pk, null);
        } catch (err) {
            // Offline or a node that is down: kept in this browser and sent on the next Home open. A node that refuses it
            // outright (4xx: a node from before the tour) drops it, as the phone does: the layout write ends the card here.
            // A busy network's 429 is no refusal: the record is kept (lib/tour-store.ts tourRecordRefused).
            keepPendingTourRecord(pk, tourRecordRefused(err) ? null : record);
        }
    }
    /**
     * "I still have my 12 words" (DESIGN-home-default-fable.md §2.5): kept on the account, so the phone and the web agree, and
     * First steps' line and the card end here at once. Offline, this browser's record of the card keeps it put away.
     */
    function keepWords() {
        if (!publicKey) return;
        keepWordsOnAccount(publicKey, 'Home');
        saidKeptNow(n => n + 1);
    }
    useEffect(() => { if (!inArrange) setResetUndo(null); }, [inArrange]);
    function applyTourEnd(kind: 'done' | 'skipped') {
        if (!publicKey) return;
        const answered = answerRef.current;
        tourOverRef.current = true;
        setTourOver(true);
        setTourProgress(null);
        if (answered?.me && !answered.welcome) {
            changeLayout(() => endTourLayout(drawnRef.current), { reread: true });
        }
        if (kind === 'done') { setHintOpen(false); writeFlag(hintKey(publicKey)); }
        else setHintOpen(!readFlag(hintKey(publicKey)));
        void sendTourRecord(publicKey, tourRecord(kind));
    }
    function tourAgain() {
        if (!publicKey) return;
        const answered = answerRef.current;
        tourOverRef.current = false;
        setTourOver(false);
        // The card returns until the tour ends again: on a Home already set up it is put back on top (the end takes it off),
        // inside Welcome's seven days only (§2.3): past them it would never be drawn, and the tour starts all the same.
        if (answered?.me && drawnRef.current && welcomeDrawn(false, answered.me.joinedAt)) {
            const r = addCard(drawnRef.current, 'start', Date.now(), { pinned: currentPins(frameOf(answered)) });
            if (r.ok) changeLayout(() => r.layout);
        }
        void sendTourRecord(publicKey, tourRecord('open'));
        startTour(publicKey, tourNode, 0);
    }
    useEffect(() => {
        if (!publicKey || !member) return;
        const kind = takePendingEnd(publicKey);
        if (kind) applyTourEnd(kind);
        if (takeTourAgain(publicKey)) tourAgain();
    }, [publicKey, member, pendingEnd, pendingAgain]);
    // App holds the install banner back while the tour is offered here (rehearsal 14 Oct, B1): said once Home has an answer.
    useEffect(() => {
        if (publicKey && answer) offerTour(publicKey, member && startUp);
    }, [publicKey, !!answer, member, startUp]);
    // A tour part way is read whenever the bar closes; a Done or Skip the node didn't take is sent again.
    useEffect(() => {
        if (!publicKey || !member) return;
        setTourProgress(tourRun ? null : readProgress(publicKey));
        const pending = pendingTourRecord(publicKey);
        if (pending && !tourRun) void sendTourRecord(publicKey, pending);
    }, [publicKey, member, landing, !!tourRun]);
    // "I still have my 12 words" (or Yes after the kit, or the sign-up tick) said where the node couldn't hear it is sent
    // again at each landing until it lands (lib/words-kept.ts), as the phone does at its Home landing.
    useEffect(() => {
        if (publicKey && member) void resendWordsKept(publicKey);
    }, [publicKey, member, landing]);
    // Welcome's "Invite someone ›" for an owner alone where only admins invite, and "Write your community's welcome ›" for an
    // owner where none is written: the reader's role, asked once a page load (lib/api.ts myNodeRoleOnce) and only then, as the
    // phone holds it (core readerMayInvite). Not heard: no link.
    // The prompt is asked about only where an owner would see it (as the phone's usePromptRole does).
    const roleForWelcome = !!answer && member && ((answer.features.invites === true && answer.features.door === 'admins' && welcomeFacts(answer).firstHere)
        || (welcomeMember && !!communityWelcomeCard(answer, { role: 'owner', dismissedAt: welcomeDismissedAt, now })?.ownerPrompt));
    useEffect(() => {
        if (!roleForWelcome) return;
        let live = true;
        void myNodeRoleOnce().then((role) => { if (live) setInviteRole(role); });
        return () => { live = false; };
    }, [roleForWelcome]);
    const chipsKey = chips.join(',');
    useEffect(() => {
        if (!member || !answer) { lendTourHome(null); return; }
        const profileName = String(answer.profile);
        lendTourHome({
            chips,
            chipName: (t) => cardName(t, profileName),
            onHome: (t) => listOf(drawnBase()).some(c => c.type === t),
            addChip: (t) => addToHomeRef.current(t),
            moreCards: () => setPickerOpen(true),
        });
    }, [member, answer, layout, tourOver, chipsKey]);
    useEffect(() => () => lendTourHome(null), []);
    const interestsShown = shown.some(c => c.type === 'interests');
    // A card shown as Home opened stays open for the visit (a first tap must not take it away).
    useEffect(() => {
        if (interestsShown && !interestsOpen) setInterestsOpen(true);
    }, [interestsShown]);

    /**
     * A layout change made here (a card's "…", Arrange). Returns false when it was made on a Home this page no longer
     * holds: a sign-out or a clear this call was the first to hear of (landedEpoch). The change goes with what the page
     * held, drawn, kept and sent nowhere, and the page lands again.
     */
    function changeLayout(make: (current: HomeLayoutV2 | null) => HomeLayoutV2 | null, opts: { reread?: boolean; afterRead?: () => void } = {}): boolean {
        const epoch = landedEpoch();
        const answered = answerRef.current;
        if (epoch === null || !answered?.me || answered.welcome) return false;
        // A Home never saved is the starter set once the tour has ended: edits start from what is drawn.
        const before = shownLayout(answered, drawnRef.current, { tourOver: tourOverRef.current });
        const next = make(before);
        if (!next) return false;
        // Reset's Undo is offered only until the next edit (the director's rule, review of #3114): its line says "Home is back
        // to how it started", true no longer once a card has moved, gone or come since. Reset itself offers it again after this.
        setResetUndo(null);
        unsavedRef.current = true;
        layoutRef.current = next;
        draw(next);
        keep(answered, next, epoch);
        const saving = saveLayout(next);
        // An add, a card's settings, Reset, or a card the answer wasn't built for: read Home again once the save is
        // answered (the node builds an instance from the settings it keeps). A move or a remove reads nothing.
        const pins = askPins(answered);
        const had = builtForRef.current ?? cardsToAsk(before, pins, frameOf(answered));
        if (opts.reread || cardsToAsk(next, pins, frameOf(answered)).some(id => !had.includes(id))) void saving.then(() => fetchHomeRef.current('layout')).then(opts.afterRead);
        else opts.afterRead?.();
        return true;
    }

    // After a Remove, focus goes to the nearest card left (its "…" or arrow, else its heading; Arrange on the community card),
    // never to the page's <body>. After an add, to the new card's "…" once it is drawn; until then, and for good once the
    // add's read finds nothing to show, to the community card's Add a card (review of #1701, finding 3). Focus the member
    // moved on themselves meanwhile stays where they put it.
    useEffect(() => {
        const added = focusAfterAdd.current;
        if (added) {
            const card = pageRef.current?.querySelector<HTMLElement>(`[data-testid="home-card-${added.id}"]`);
            const target = card?.querySelector<HTMLElement>('[data-testid="home-card-menu"], button[data-testid^="home-arrange-"]:not([disabled])') ?? card?.querySelector<HTMLElement>('h2');
            const waiting = pageRef.current?.querySelector<HTMLElement>('[data-testid="home-arrange-add"], [data-testid="home-add-open"]');
            const active = document.activeElement;
            const free = !active || active === document.body || !active.isConnected || active === waiting;
            if (target || added.read) focusAfterAdd.current = null;
            if (free) (target ?? waiting)?.focus();
        }
        const order = focusAfterHide.current;
        if (!order) return;
        focusAfterHide.current = null;
        for (const id of order) {
            // A strip row's Remove, or + Add a card once the strip is gone (Arrange).
            if (id.startsWith('strip:')) {
                const target = pageRef.current?.querySelector<HTMLElement>(id === 'strip:add' ? '[data-testid="home-arrange-add"]' : `[data-testid="home-arrange-remove-${id.slice('strip:'.length)}"]`);
                if (target) { target.focus(); return; }
                continue;
            }
            const card = pageRef.current?.querySelector<HTMLElement>(`[data-testid="home-card-${id}"]`);
            if (!card) continue;
            const target = card.querySelector<HTMLElement>('[data-testid="home-card-menu"], [data-testid="home-arrange-open"], [data-testid^="home-arrange-up-"]:not([disabled]), [data-testid^="home-arrange-down-"]:not([disabled])')
                ?? card.querySelector<HTMLElement>('h2');
            if (target) { target.focus(); return; }
        }
    }, [layout, tips, answer, addRead]);

    // On the account and in this browser's Market (lib/home-interests.ts); a save that fails is marked in this browser
    // and sent again after the next read, whichever page made it. Never from a Home the page no longer holds (a chip on
    // another community's Home, deleted in a tab this one never heard).
    function toggleChip(id: string) {
        if (!publicKey || landedEpoch() === null) return;
        const starring = !myInterests.includes(id);
        const next = toggleInterest(myInterests, id);
        setInterests(next);
        setInterestsOpen(true);
        void shareInterests(publicKey, next);
        // A star, the member's own act: the moment for "Hear when a neighbour asks for one of these." (core's rule decides).
        if (starring && askedPush) setStarred(n => n + 1);
    }

    function openTune() {
        setInterestsOpen(true);
        requestAnimationFrame(() => interestsCardRef.current?.querySelector<HTMLElement>('button')?.focus());
    }

    function sharePoint() {
        setPointProblem(null);
        if (!navigator.geolocation) { setPointProblem(t("This browser can't share a location.")); return; }
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                const p = { lat: coarse(pos.coords.latitude), lng: coarse(pos.coords.longitude) };
                pointRef.current = p;
                setPoint(p);
                // The browser's place again, as the phone's "Use my location": a town picked before is let go.
                setTownName(null);
                setTownOpen(false);
                void fetchHomeRef.current('point');
            },
            () => { setPointProblem(t("Your location wasn't shared. Type your town instead.")); setTownOpen(true); },
            { maximumAge: 600_000, timeout: 15_000, enableHighAccuracy: false },
        );
    }

    /** "I'd help start one here" (the place circle): a watch at the point Home was read from, with the one flag. */
    async function wouldHelp() {
        setWatchNote(null);
        if (!publicKey) { setWatchNote(t(WATCH_WORDS.joinFirst)); return; }
        const p = pointRef.current;
        if (!p) { setWatchNote(t(WATCH_WORDS.needsPlace)); setTownOpen(true); return; }
        try {
            await watchPlace(p.lat, p.lng, { wouldHelp: true });
            setWatched(true);
            setHelped(true);
            setWatchNote(t(PLACE_CIRCLE_WORDS.helpDone));
        } catch (e: any) {
            if (e?.code === PLACE_WATCH_LIMIT_CODE && typeof e.limit === 'number') setWatchNote(placeWatchLimitLine(e.limit));
            else setWatchNote(e?.message || t("That didn't go through. Try again."));
        }
    }

    /** "Tell me when one starts here": a member's, at the point Home was read from; a visitor is told to join first. */
    async function tellMe() {
        setWatchNote(null);
        if (!publicKey) { setWatchNote(t(WATCH_WORDS.joinFirst)); return; }
        const p = pointRef.current;
        if (!p) { setWatchNote(t(WATCH_WORDS.needsPlace)); setTownOpen(true); return; }
        try {
            await watchPlace(p.lat, p.lng);
            setWatched(true);
            setWatchNote(t(WATCH_WORDS.done));
        } catch (e: any) {
            // Watching as many places as the node allows: in the member's language, with the node's number.
            if (e?.code === PLACE_WATCH_LIMIT_CODE && typeof e.limit === 'number') setWatchNote(placeWatchLimitLine(e.limit));
            else setWatchNote(e?.message || t("That didn't go through. Try again."));
        }
    }

    /** A town picked in the shared search: the point Home is read from, as roughly as a shared location (`coarse`). */
    function pickTown(r: AddressResult) {
        if (!Number.isFinite(r.lat) || !Number.isFinite(r.lng)) return;
        const p = { lat: coarse(r.lat), lng: coarse(r.lng) };
        pointRef.current = p;
        setPoint(p);
        setTownName(r.shortName || r.displayName);
        setTownOpen(false);
        setPointProblem(null);
        void fetchHomeRef.current('point');
    }

    // ── loading and failure: never a blank page, never a block on the other tabs ────────────────────────────────────
    if (!answer) {
        return (
            <div ref={setPage} className="px-4 pt-2 pb-6 min-w-0" data-testid="home-page" data-columns={cols}>
                <div className="mx-auto" style={{ maxWidth: gridWidth(cols) }}>
                    {visitor?.joinCard}
                    {status === 'signed-out' ? (
                        <div role="status" data-testid="home-signed-out" className="bg-white dark:bg-nature-900 rounded-2xl border border-nature-200 dark:border-nature-800 p-4">
                            <p className="m-0 mb-3 text-sm text-nature-800 dark:text-nature-100">{t(HOME_WORDS.signedOut)}</p>
                            <button type="button" onClick={() => window.location.reload()}
                                className="min-h-[44px] px-4 rounded-xl border-0 bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on text-sm font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400">
                                {t('Reload')}
                            </button>
                        </div>
                    ) : status === 'failed' ? (
                        <div role="alert" data-testid="home-failed" className="bg-white dark:bg-nature-900 rounded-2xl border border-nature-200 dark:border-nature-800 p-4">
                            <p className="m-0 mb-3 text-sm text-nature-800 dark:text-nature-100">
                                {failure === 'failed' || !failure ? t(HOME_WORDS.failed) : failure.message}
                            </p>
                            <button type="button" onClick={() => void fetchHome('retry')}
                                className="min-h-[44px] px-4 rounded-xl border-0 bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on text-sm font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400">
                                {t('Try again')}
                            </button>
                        </div>
                    ) : (
                        <p className="text-sm text-nature-600 dark:text-nature-300" role="status">{t('Loading your Home…')}</p>
                    )}
                </div>
            </div>
        );
    }

    const a = answer;
    const profile = String(a.profile);
    const beansOn = visitor ? visitor.beans : a.features.beans !== false;
    const pins = currentPins(a, now);
    let imgCount = 0;
    const nextImageLoading = () => (imgCount++ < 8 ? 'eager' : 'lazy');
    // The cards Arrange moves among: the ones Home draws, so a press always moves something a member can see.
    const movable = movableNow;
    const nameOf = (c: Pick<HomeCardInstance, 'type'>) => (isHomeCardId(c.type) ? cardTitle(c.type, a) : cardName(c.type, profile));

    function menuFor(card: HomeCardInstance) {
        if (isVisitor || !canRemoveCard(card.type, pins)) return undefined;
        return {
            // A saved search is named by its words; any other card by its heading, as before.
            ...(card.type === 'search' ? { label: cardLabelName(card, profile) } : {}),
            onRemove: () => removeFromHome(card.id),
            onArrange: () => startArrange(card.id),
            ...(homeCardType(card.type)?.readSettings && card.type !== 'tools' ? { onSettings: () => setSettingsFor(card) } : {}),
        };
    }

    /** ↑ or ↓ in Arrange: saved at once through `moveCard`; focus stays on the arrow, and the place is said. */
    function moveInArrange(card: HomeCardInstance, dir: 'up' | 'down') {
        const at = movable.findIndex(c => c.id === card.id) + (dir === 'up' ? -1 : 1);
        focusArrow.current = { id: card.id, dir };
        if (!changeLayout((l) => moveCard(l, card.id, dir, movable, Date.now(), pins))) { focusArrow.current = null; return; }
        setLive(arrangeMovedLine(cardLabelName(card, profile), at + 1, movable.length));
    }

    /**
     * Remove (§1.3): the instance leaves the list, said politely by the card's words, and focus goes to the nearest card
     * left. Remove on Tips does what "Don't show tips again" does: the record holds it too.
     */
    function removeFromHome(id: string) {
        const card = shown.find(c => c.id === id) ?? listOf(drawnBase()).find(c => c.id === id);
        if (!card) return;
        if (card.type === 'tips') { tipsDontShow(); return; }
        const name = cardLabelName(card, profile);
        // A card drawn as arriving (slice K7) is taken off by its stamp alone: core's removeCard writes it.
        const onList = listOf(drawnBase()).some(c => c.id === id) || isArrivingCard(drawnBase(), id);
        // The interests card opened from Tune without being on the list just closes.
        if (onList && !changeLayout((l) => removeCard(l, id, Date.now(), pins))) return;
        focusAround(id);
        setLive(removedLine(name));
        if (card.type === 'interests') setInterestsOpen(false);
    }

    /**
     * Focus to the nearest card left once `id` has gone (read after the next draw, the effect above). In Arrange the only
     * card taken off is one in the strip, so focus stays in the strip: the next row's Remove, else the one before it, else
     * + Add a card (`strip:` entries; the strip is gone when its last row is).
     */
    function focusAround(id: string) {
        const stripAt = inArrange ? idle.findIndex(c => c.id === id || c.type === id) : -1;
        if (stripAt >= 0) {
            const row = (c: HomeCardInstance) => `strip:${c.id}`;
            focusAfterHide.current = [...idle.slice(stripAt + 1).map(row), ...idle.slice(0, stripAt).reverse().map(row), 'strip:add'];
            return;
        }
        const ids = shown.map(c => c.id);
        const at = shown.findIndex(c => c.id === id || c.type === id);
        focusAfterHide.current = [...ids.slice(at + 1), ...ids.slice(0, Math.max(at, 0)).reverse()];
    }

    addToHomeRef.current = (type: string) => addToHome(type);
    /** Add (§1.3): first, under Needs you; the picker closes, the page goes to the top, it is said, and focus goes to its "…". */
    function addToHome(type: string, settings?: Record<string, unknown>) {
        setPickerOpen(false);
        const r = addCard(drawnBase(), type, Date.now(), { settings, pinned: pins });
        if (!r.ok) {
            // The picker offers no Add it would refuse, but a search saved from the Market can meet a Home that filled
            // while its dialog was open: said, never a silent no.
            if (type === 'search') noteSaveSearch(saveSearchLine(r.refused === 'type-full' ? 'type-full' : 'home-full', readSearchSettings(settings).q)!);
            return;
        }
        const mark = { id: r.id, read: false };
        // Read once the save is answered (§2.4); sun and moon is worked out here and needs nothing from the node.
        if (!changeLayout(() => r.layout, { reread: type !== 'sky', afterRead: () => { mark.read = true; if (mounted.current) setAddRead(n => n + 1); } })) return;
        // Tips put back after "Don't show tips again" start over from the first tip.
        if (type === 'tips' && tipsRef.current?.dismissedAt) keepTips(restartTips(tipsList, localDay()));
        if (type === 'interests') setInterestsOpen(true);
        focusAfterAdd.current = mark;
        pageRef.current?.scrollIntoView?.({ block: 'start' });
        setLive(addedLine(cardLabelName(r.layout.cards.find(c => c.id === r.id) ?? { type }, profile)));
    }

    // Next (Done on the last): the tip is seen and the next one drawn in place, said politely; Done takes the card away.
    function tipsNext() {
        if (!publicKey || landedEpoch() === null || !tipsRef.current) return;
        const step = nextTip(tipsRef.current, tipsList, localDay());
        if (!step.view) focusAround('tips');
        keepTips(step.record);
        setLive(step.view ? tipText(step.view.tip, true) : t(HOME_WORDS.tipsDone));
    }

    // "Don't show tips again" (and the card's Hide): the record says so, and the layout hides it for the other devices.
    function tipsDontShow() {
        if (!publicKey || landedEpoch() === null) return;
        focusAround('tips');
        keepTips(dismissTips(tipsRef.current ?? emptyTipsRecord(), new Date().toISOString()));
        const tipsCard = listOf(drawnBase()).find(c => c.type === 'tips');
        if (tipsCard) changeLayout((l) => removeCard(l, tipsCard.id, Date.now(), pins));
        setLive(removedLine(cardTitle('tips', a)));
    }

    const cardStyle = (index: number): React.CSSProperties | undefined => reveal
        ? { animation: 'home-card-in 300ms ease-out both', animationDelay: `${Math.min(index, 8) * 30}ms` }
        : undefined;

    function needsLine(item: NeedsItem, i: number) {
        // Worded here from the facts the node sends, in the member's language, as the bell says it (core needs-you-words.ts).
        const words = nodeNeedsWords(item) ?? (item.kind === 'vote' && item.closesAt && item.count === 1
            ? item.label.replace(/closes (within the hour|in \d+ (hours?|days))/, closesWords(item.closesAt, now))
            : item.label);
        const go = () => {
            const target = item.target;
            switch (target.to) {
                // On the deal itself (deals S4): a recurring listing's author lands on this one, as on the phone.
                case 'deal': return onNavigate('marketplace', target.postId, target.txId);
                case 'my-deals': return onNavigate('marketplace');
                case 'decide': return onNavigate(...DECIDE_DOOR);
                case 'chat': return onNavigate('messages', target.conversationId);
                case 'unread-messages': return onNavigate('messages');
                case 'your-groups': return onNavigate('messages-groups');
                // A keepers' vote is never in Commons → Decide: it lands on the enterprise, whose Decisions block lists it.
                case 'enterprise': return onNavigate('enterprise', target.id);
                // A group's vote lands on the group: its info, where its Decisions block is; never the Messages list.
                case 'group': return onNavigate('group', target.id);
                // An invitation: the group's info, which offers Join to the member invited; several, Commons, where each
                // group shows as invited.
                case 'invite': return onNavigate('group', target.id);
                case 'invites': return onNavigate('projects');
                // The line "N people asked to join" is a notice (Invites says so if they are answered by now); "N asked for an
                // invite", which lands here too, is not.
                case 'people': return item.kind === 'knock' ? onNavigate('people-invites', 'asked') : onNavigate('people-invites');
                case 'shop': return onNavigate('shop', (target as any).id);
                case 'shop-mine': return onNavigate('shop-mine');
                // Members' suggestions of Local knowledge: To check in Learn (sent only because this app asks with lands=learn).
                case 'learn-check': return onNavigate('learn-check');
                // A bill waiting on the member (sent only because this app asks with lands=bills): its sheet in Your deals → Bills.
                case 'bill': return onNavigate('marketplace', billDoor(target.id));
                default: return undefined;
            }
        };
        const body = (
            <>
                {item.accent
                    ? <span aria-hidden="true" className="shrink-0 text-amber-700 dark:text-amber-400 font-black">▲</span>
                    : <span aria-hidden="true" className="shrink-0 w-[1ch]" />}
                <span className={`min-w-0 break-words ${item.accent ? 'font-bold' : ''}`}>{words}</span>
            </>
        );
        if (item.target.to === 'admin') {
            return <HomeLine key={i} href={`${getNodeApiUrl()}/settings#from=pwa`} label={t("{line}. Opens your community's settings.", { line: words })} testId={`home-needs-${item.kind}`}>{body}</HomeLine>;
        }
        return <HomeLine key={i} onClick={go} label={item.accent ? t('{line}. Waiting on you.', { line: words }) : words} testId={`home-needs-${item.kind}`}>{body}</HomeLine>;
    }

    /** One column packs nothing, so nothing is measured or kept there: a phone browser runs none of this (§3.1). */
    const reportHeight = (id: string) => (cols > 1 ? (h: number) => onCardHeight(id, h) : undefined);

    /** Where a packed child stands; unpacked, a full row or the grid's next cell. */
    function placement(id: string, fullRow: boolean): React.CSSProperties {
        const packed = packedMap.get(id);
        if (!packed) return fullRow ? FULL_ROW : {};
        return { gridColumn: packed.fullRow ? '1 / -1' : String(packed.col), gridRow: `${packed.rowStart} / span ${packed.rowSpan}`, alignSelf: 'start' };
    }

    /**
     * While a card is in the air, the cards stand in the order the drop would make (a grid's `order`: the DOM stays where it
     * is). Four slots a card: the notes, the strip and the tile stand between two cards, in the same gaps they have in the DOM.
     */
    const SLOT = 4;
    const liveIndex = new Map(liveShown.map((c, i) => [c.id, i * SLOT]));
    const liveOrder = (id: string): React.CSSProperties => (drag.lift ? { order: liveIndex.get(id) } : {});
    /** The strip (`1`) and the tile (`2`) stand just before the community card, or after every card when there is none. */
    const lastSlot = liveIndex.get(FIXED_LAST) ?? liveShown.length * SLOT;
    const extraOrder = (n: 1 | 2): React.CSSProperties => (drag.lift ? { order: lastSlot - 3 + n } : {});
    /** The notes under the first card stand just after the first place. */
    const noteOrder = (n: 1 | 2): React.CSSProperties => (drag.lift ? { order: n } : {});

    const tipsAllSeen = !!tips && !tips.dismissedAt && tipsList.length > 0 && allTipsSeen(tips, tipsList);
    /** The strip's rows: the cards on the list with nothing to show now, in the saved order, each with what it would say. */
    const stripRows: StripRow[] = idle.map(card => ({
        id: card.id,
        name: cardLabelName(card, profile),
        note: card.type === 'tips' && tipsAllSeen ? t('All tips seen') : card.type === 'sky' ? t(LIB_LINES.skyNoPlace) : undefined,
        hasSettings: !!homeCardType(card.type)?.readSettings && card.type !== 'tools',
    }));

    /** A card in Arrange: ↑ ↓ on its band (or Stays here, on the cards that don't move), and the whole card the drag's handle. */
    function arrangeBandFor(card: HomeCardInstance): ArrangeBand {
        const label = cardLabelName(card, profile);
        const at = movable.findIndex(m => m.id === card.id);
        return at < 0
            ? { label, stays: true }
            : { label, canUp: at > 0, canDown: at < movable.length - 1, across: cols > 1, onMove: (d) => moveInArrange(card, d),
                drag: drag.cardProps(card.id), lifted: drag.lift?.id === card.id };
    }

    function renderCard(card: HomeCardInstance, index: number): ReactNode {
        const id = card.type as HomeCardId;
        const c = a.cards;
        const title = nameOf(card);
        const hue: CardHue = card.type === 'needs'
            ? (c.needs?.items.some(i => i.accent) ? 'amber' : 'sage')
            : homeCardHue(card);
        const placementStyle = placement(card.id, spansRow(card.type));

        const common = {
            id: card.id,
            title,
            hue,
            menu: menuFor(card),
            style: { ...cardStyle(index), ...placementStyle, ...liveOrder(card.id) },
            onHeight: reportHeight(card.id),
            // Getting started has no "…" and no hold: Skip is its remove.
            onHold: isVisitor || card.type === 'start' ? undefined : (press: HeldPress) => startArrange(card.id, press),
            // In Arrange the card is as it is drawn: arrows on its band in place of Tune and "…", its body quiet until Done.
            arrange: inArrange ? arrangeBandFor(card) : undefined,
            quiet: inArrange,
        };
        switch (card.type) {
            case 'needs':
                return c.needs && (
                    <HomeCard key={id} {...common} accent={c.needs.items.some(i => i.accent)}>
                        {c.needs.items.map(needsLine)}
                    </HomeCard>
                );
            case 'safety':
                // The 12-words card, on core's schedule (way-back-schedule.ts, slice B2) with its own ✕ (components/OneWayBack.tsx).
                // Its "…" (Arrange · Remove) sits over the card's own ✕. The cell comes with the card: put away
                // or kept, it has nothing to say and takes no cell (PR #2411 review). Who it is for, what works for them
                // and what its schedule goes by are all read from this answer (lib/home-cards.ts wayBackOf), never a request
                // later, so the card is in its cell at the first paint or not at all (arriving late in the order, it moved
                // every card after it to another cell). Its ✕ is kept on the account too, and the account's put-away (the
                // phone's ✕, another browser's) counts here, as the phone reads ours. Never on one screen with the notifications
                // once card (slice N5a): on a landing that card is drawn, this one waits for the next.
                return identity && !notifyOnce.landed && (
                    <OneWayBackCard key={id} identity={identity} placement="landing" onSeeWords={onSeeWords} onDrawn={setSafetyDrawn}
                        home={wayBackOf(a, wordsKeptHere)} onKept={keepWords}
                        accountPutAwayAt={layout?.dismissed?.safety ?? null}
                        onPutAway={(at) => { changeLayout(current => dismissSafety(current, at)); }}
                        keepsNoCopies={communityInfo?.recoveryCopies === 'none'} frame={(oneWayBack) => {
                            const band = inArrange ? arrangeBandFor(card) : undefined;
                            return (
                                <PackedBlock onHeight={common.onHeight} data-testid={`home-card-${card.id}`} className="mb-3 [&>section]:mb-0 [&>div>section]:mb-0"
                                    data-lifted={band?.lifted ? 'true' : undefined}
                                    {...(band?.drag ? { onPointerDown: band.drag.onPointerDown, onContextMenu: band.drag.onContextMenu } : {})}
                                    style={{ ...common.style, ...band?.drag?.style, ...(band?.lifted ? liftedStyle(`var(--bp-card-${hue}-ink)`) : {}) }}>
                                    {/* In Arrange its arrows take the "…"'s row (the same height) and its body goes quiet: it has no band,
                                        so the whole card is its handle, as every card's is (A2). */}
                                    {band
                                        ? <div className="flex justify-end -mb-2"><ArrangeControls id={card.id} band={band} /></div>
                                        : common.menu && <div className="flex justify-end -mb-2"><CardMenu title={title} {...common.menu} /></div>}
                                    <CardBody id={card.id} quiet={inArrange} lifted={band?.lifted}>{oneWayBack}</CardBody>
                                </PackedBlock>
                            );
                        }} />
                );
            case 'find': {
                const f = c.find!;
                const more = findListed(f);
                const nearby = nearbyLine(f);
                const circle = circleNow?.id === f.circle?.id ? circleNow ?? f.circle : f.circle;
                const helping = helped || !!f.watches?.some(w => w.wouldHelp);
                const demandLine = findOffersStart(f) && !circle ? circleDemandLine(f.demand) : null;
                // The forum's "Start a community near you" section, searched for the town typed (forum slice F9, §10.5).
                const talk = forumOn(answer?.features) && !visitor ? () => onNavigate('forum-start-community', townName ?? '') : undefined;
                // The community a remembered request went to, and the name to call it by: the yes region above the waiting
                // cards and the waiting cards below say the same name.
                const knockCommunity = (k: RememberedKnock) => f.communities.find(cm => (k.key && cm.key === k.key) || (cm.url && communityOrigin(cm.url) === k.url));
                const knockName = (k: RememberedKnock) => k.name ?? knockCommunity(k)?.name ?? k.url.replace(/^https:\/\//, '');
                return (
                    <HomeCard key={id} {...common}>
                        {askedCommunity && identity && <AskedCommunity host={askedCommunity} identity={identity} asked={askedOpen} onAsked={handleAsked} onClose={() => onAskedCommunitySeen?.()} forumPicker={forumPublicOn(answer?.features)} />}
                        <p className="m-0 mb-1 text-sm text-nature-800 dark:text-nature-100 break-words" data-testid="home-find-body">{findBody(f)}</p>
                        {more.map(cm => {
                            const facts = communityFacts(cm);
                            const text = `${cm.name ?? t('A community')}${facts ? ` · ${facts}` : ''}`;
                            // Gone quiet for more than 36 h: said under the row, which stays a link (front doors S13).
                            const quiet = notAnsweringLine(cm);
                            // What its directory push promised (mothership A3): kept the listing promise, takes requests, closing day.
                            const promised = promiseLine(cm);
                            return (
                                <Fragment key={cm.key}>
                                    {cm.url
                                        ? <HomeLine href={cm.url} external label={t('{text}. Opens its page.', { text })}><span dir="auto" className="min-w-0 break-words font-semibold underline">{text}</span></HomeLine>
                                        : <p className="m-0 py-1 text-sm text-nature-800 dark:text-nature-100 break-words">{text}</p>}
                                    {quiet && <p className="m-0 pb-1 text-xs italic text-nature-700 dark:text-nature-200 break-words" data-testid={`home-find-not-answering-${cm.key}`}>{quiet}</p>}
                                    {promised && <p dir="auto" className="m-0 pb-1 text-xs text-nature-700 dark:text-nature-200 break-words" data-testid={`home-find-promise-${cm.key}`}>{promised}</p>}
                                    {identity && cm.url && <AskToJoin community={cm} identity={identity} asked={askedOpen(cm.url)} onAsked={handleAsked} forumPicker={forumPublicOn(answer?.features)} testId={`home-find-ask-${cm.key}`} />}
                                </Fragment>
                            );
                        })}
                        {/* Always on the card, polite: a yes put into it is read out to a screen reader (a region added with its
                            words in it is not always announced), and so is what becomes of it. A yes is a real Join
                            (DESIGN-global-yes-join-fable.md §2.1-2.2, slice Y1): Join brings the account to the community's page
                            in this browser (components/YesJoin.tsx), to that page only; when the tap can't work, slice Y0's two
                            routes in its words: its page, where the 12 words bring the account and the yes is Join, or the phone
                            app. A yes the key has used (the community says `member: true`), or joined in this visit, says so
                            here, with its page. Each yes is drawn here once, and not in the waiting cards below. */}
                        <div role="status" aria-live="polite" data-testid="home-find-yes-live">
                            {knocks.filter(k => !cancelledKnocks.has(k.url) && yesOf(knockStatuses[k.url])).map(k => {
                                const yes = knockStatuses[k.url];
                                if (!yes?.ok || yes.value.status !== 'approved') return null; // the filter's yesOf, narrowed for the type
                                const yesName = knockName(k);
                                // Joined (here, or the community says the key is a member there now): said so, with its page. The
                                // region it sits in speaks for it.
                                if (yes.value.member || joinedKnocks.has(k.url)) {
                                    return (
                                        <div key={k.url} data-testid={`home-find-joined-${k.url}`} data-knock-row={k.url} className="mt-2 mb-2 p-3 rounded-xl border border-nature-200 dark:border-nature-700 bg-nature-50 dark:bg-nature-900/40">
                                            <p dir="auto" className="m-0 font-semibold text-sm text-text-primary break-words">{t('You joined {name}.', { name: yesName })}</p>
                                            <div className="mt-2">
                                                <a href={`${k.url}/app`} target="_blank" rel="noopener noreferrer" className="flex w-full min-h-[48px] px-4 py-2 items-center justify-center rounded-xl border border-nature-300 dark:border-nature-700 text-sm font-bold text-nature-900 dark:text-white no-underline text-center break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                                                    {t('Open {name}', { name: yesName })}
                                                </a>
                                            </div>
                                        </div>
                                    );
                                }
                                const invite = yes.value.invite;
                                return (
                                    <div key={k.url} data-testid={`home-find-invited-${k.url}`} data-knock-row={k.url} className="mt-2 mb-2 p-3 rounded-xl border border-nature-200 dark:border-nature-700 bg-nature-50 dark:bg-nature-900/40">
                                        <p dir="auto" className="m-0 mb-2 font-semibold text-sm text-text-primary break-words">{t('🎉 {name} said yes.', { name: yesName })}</p>
                                        {identity && (
                                            <div data-knock-join="">
                                                <YesJoin knock={k} name={yesName} identity={identity} testId="home-find-invited"
                                                    onTapped={() => seeYes(k, invite)} onJoined={() => joinedHere(k)} />
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                        {knocks.map(k => {
                            const comm = knockCommunity(k);
                            const name = knockName(k);
                            const sentDate = formatDate(new Date(k.sentAt), 'day-month-year');
                            const st = knockStatuses[k.url];
                            const answersLine = communityAnswersLine(comm?.answers);
                            const isCancelling = cancellingKnocks.has(k.url);
                            const cancelled = cancelledKnocks.has(k.url);

                            // A yes is drawn in the region above, not here.
                            if (!cancelled && yesOf(st)) return null;

                            // What the community now says (the phone's knockCardState): only a pending request arrived and can be
                            // taken back. An answer that could not be read is said as it is, with no Cancel. Nothing open there
                            // (`none`: lapsed, cancelled elsewhere, an invite that expired) is the closed card: its three lines
                            // and "Got it", which forgets the request (decided 29 Oct 2026). lib/knock words its own sentences.
                            const pending = !!st?.ok && st.value.status === 'pending';
                            const closed = !!st?.ok && st.value.status === 'none';
                            let arrivedLine: string;
                            if (st === undefined || st === null) arrivedLine = t('Checking…');
                            else if (!st.ok) arrivedLine = st.message;
                            else if (pending) arrivedLine = t(FIND_COMMUNITY_WORDS.requestArrived);
                            else arrivedLine = t(KNOCK_MESSAGES.none);

                            return (
                                <div key={k.url} data-testid={`home-waiting-card-${k.url}`} data-knock-row={k.url} className="mt-2 mb-2 p-3 rounded-xl border border-nature-200 dark:border-nature-700 bg-nature-50 dark:bg-nature-900/40">
                                    <p dir="auto" className="m-0 text-sm font-semibold text-text-primary break-words" data-testid={`home-waiting-sent-${k.url}`}>
                                        {t(FIND_COMMUNITY_WORDS.askedOnDate, { name, date: sentDate })}
                                    </p>
                                    {/* Always in the page, so a screen reader hears the line when it is put in (a region added
                                        with its words in it is not always announced). */}
                                    <div role="status">
                                        {cancelled && (
                                            <p dir="auto" className="m-0 mt-1 text-sm text-nature-700 dark:text-nature-200 break-words" data-testid={`home-waiting-cancelled-${k.url}`}>
                                                {t(KNOCK_MESSAGES.cancelled)}
                                            </p>
                                        )}
                                    </div>
                                    {!cancelled && (
                                        <p dir="auto" className="m-0 mt-1 text-sm text-nature-700 dark:text-nature-200 break-words" data-testid={`home-waiting-arrived-${k.url}`}>
                                            {arrivedLine}
                                        </p>
                                    )}
                                    {answersLine && !cancelled && !closed && (
                                        <p className="m-0 mt-1 text-xs italic text-nature-600 dark:text-nature-300 break-words" data-testid={`home-waiting-answers-${k.url}`}>
                                            {answersLine}
                                        </p>
                                    )}
                                    {/* "Tell me when they answer" on this row (global yes Y2): this browser subscribes with that
                                        community's key and gives it that community, signed by the key that asked. */}
                                    {pending && !cancelled && identity && (
                                        <TellMeCard origin={k.url} identity={identity} name={name} subscribe={tellMeAtHome} testId={`home-tell-me-${k.url}`} compact />
                                    )}
                                    {pending && !cancelled && !circle && circleWaitingLine(f.demand) && (
                                        <p className="m-0 mt-1 text-sm text-nature-700 dark:text-nature-200 break-words" data-testid={`home-waiting-near-${k.url}`}>
                                            {circleWaitingLine(f.demand)}
                                        </p>
                                    )}
                                    {pending && !cancelled && !circle && !helping && circleWaitingLine(f.demand) && (
                                        <div className="mt-2">
                                            <button type="button" onClick={() => void wouldHelp()} data-testid={`home-waiting-help-${k.url}`} className={FIND_ACTION}>
                                                {t(PLACE_CIRCLE_WORDS.help)}
                                            </button>
                                        </div>
                                    )}
                                    {closed && !cancelled && (
                                        <div className="mt-2">
                                            <button
                                                type="button"
                                                onClick={() => void handleGotIt(k)}
                                                data-testid={`home-gotit-knock-${k.url}`}
                                                className={FIND_ACTION}
                                            >
                                                {t(FIND_COMMUNITY_WORDS.gotIt)}
                                            </button>
                                        </div>
                                    )}
                                    {pending && !cancelled && (
                                        <div className="mt-2">
                                            <button
                                                type="button"
                                                disabled={isCancelling}
                                                onClick={() => void handleCancelKnock(k)}
                                                data-testid={`home-cancel-knock-${k.url}`}
                                                className="min-h-[44px] px-3 py-2 text-sm font-medium rounded-lg border border-red-300 dark:border-red-700 bg-transparent text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                                            >
                                                {isCancelling ? t(FIND_COMMUNITY_WORDS.cancelling) : t(FIND_COMMUNITY_WORDS.cancelRequest)}
                                            </button>
                                        </div>
                                    )}
                                    {cancelErrors[k.url] && (
                                        <p role="alert" dir="auto" className="m-0 mt-1 text-xs text-red-600 dark:text-red-400 break-words" data-testid={`home-cancel-error-${k.url}`}>
                                            {cancelErrors[k.url]}
                                        </p>
                                    )}
                                </div>
                            );
                        })}
                        {/* Nothing listed within 250 km, and the list has loaded (findOffersStart): Start leads, as on the
                            phone, and a member can be told when one starts here. Never before the list loads, never while near. */}
                        {findOffersStart(f) && (
                            <div className="mt-2 mb-1 flex flex-col gap-2" data-testid="home-find-actions">
                                <button type="button" onClick={() => setStartOpen(true)} data-testid="home-find-start"
                                    className="w-full min-h-[44px] px-4 rounded-xl border-0 bg-bp-cta-fill hover:bg-bp-cta-hover text-bp-cta-on text-sm font-bold cursor-pointer break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                                    {t('Start a community')}
                                </button>
                                {!(watched || (f.watches?.length ?? 0) > 0) && (
                                    <button type="button" onClick={() => void tellMe()} data-testid="home-find-watch" className={FIND_ACTION}
                                        aria-label={t('Tell me when a community starts near here')}>
                                        {t('Tell me when one starts here')}
                                    </button>
                                )}
                                {!circle && !helping && (
                                    <button type="button" onClick={() => void wouldHelp()} data-testid="home-find-help" className={FIND_ACTION}>
                                        {t(PLACE_CIRCLE_WORDS.help)}
                                    </button>
                                )}
                                {talk && <button type="button" onClick={talk} data-testid="home-find-forum" className={FIND_ACTION}>{t(LINK_WORDS.findTalk)}</button>}
                            </div>
                        )}
                        {/* Outside findOffersStart: a waiting card's own "I'd help" answers here too, and with a request out that
                            block is not drawn. Always in the page, so a screen reader hears the line when it is put in. */}
                        <div role="status">
                            {watchNote && <p data-testid="home-find-watch-note" className="m-0 mt-1 text-sm text-nature-800 dark:text-nature-100 break-words">{watchNote}</p>}
                        </div>
                        {nearby && <p className="m-0 py-1 text-sm text-nature-700 dark:text-nature-200">{nearby}</p>}
                        {demandLine && <p className="m-0 py-1 text-sm text-nature-800 dark:text-nature-100 break-words" data-testid="home-find-demand">{demandLine}</p>}
                        {circle && <PlaceCircleCard id={circle.id} circle={circle} identity={identity} onAsked={handleAsked} onStart={() => setStartOpen(true)} onTalk={talk} onChange={card => setCircleNow({ ...card, id: circle.id })} />}
                        {townName && !townOpen && (
                            <div className="mt-1 flex flex-wrap items-center gap-x-3" data-testid="home-town-picked">
                                <span className="min-w-0 break-words text-sm font-semibold text-text-primary">{t('Near {town}', { town: townName })}</span>
                                <button type="button" onClick={() => setTownOpen(true)} aria-label={t('Change the town (near {town})', { town: townName })} className={TOWN_LINK}>
                                    {t('change', undefined, 'link beside the town name')}
                                </button>
                            </div>
                        )}
                        {(f.point === null || townName) && (
                            <div className="mt-1">
                                <button type="button" onClick={sharePoint} data-testid="home-share-area"
                                    className="w-full min-h-[44px] px-4 rounded-xl border border-nature-300 dark:border-nature-700 bg-transparent text-sm font-bold text-nature-900 dark:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                                    {t('Share my area')}
                                </button>
                                <p className="m-0 mt-1 text-xs text-nature-600 dark:text-nature-300">{t("Only a rough area (about 10 km) is used, to find what's near.")}</p>
                                {pointProblem && <p role="alert" className="m-0 mt-1 text-xs text-nature-800 dark:text-nature-100">{pointProblem}</p>}
                                {!townOpen && !townName && (
                                    <button type="button" onClick={() => setTownOpen(true)} data-testid="home-type-town" className={TOWN_LINK}>
                                        {t(LIB_LINES.typeYourTown)}
                                    </button>
                                )}
                            </div>
                        )}
                        {f.point !== null && !townName && !townOpen && (
                            <button type="button" onClick={() => setTownOpen(true)} data-testid="home-type-town-instead" className={TOWN_LINK}>
                                {t(LIB_LINES.notHereTypeYourTown)}
                            </button>
                        )}
                        {townOpen && (
                            <div className="mt-2">
                                <AddressSearch words={findTownWords()} onPick={pickTown} />
                                <button type="button" onClick={() => setTownOpen(false)} data-testid="home-town-cancel" className={TOWN_LINK}
                                    aria-label={townName ? t('Cancel, and keep near {town}', { town: townName }) : t('Cancel the town search')}>
                                    {t('Cancel')}
                                </button>
                            </div>
                        )}
                    </HomeCard>
                );
            }
            case 'steps': {
                // The lines and when the card goes are lib/home-cards.ts stepLines / stepsSaySomething; here, where each leads.
                const goes: Record<StepLine['key'], (() => void) | undefined> = {
                    firstOffer: () => onNavigate('map-post'),
                    firstPost: () => onNavigate('map-post'),
                    photo: () => onNavigate('settings-profile'),
                    interests: openTune,
                    // Ask for one thing you'd pay a neighbour for: the composer on a Need. Nothing is posted until the member taps Post.
                    firstNeed: () => onNavigate('map-post-need'),
                    invite: () => onNavigate('people-invites'),
                    ask: undefined,
                    name: undefined,
                    area: () => onNavigate('settings-area'),
                    sawLedger: () => onNavigate('ledger'),
                    saidHello: () => onNavigate('people-community'),
                    // Keep your 12 words safe: the words themselves, in Settings (the kit and "I still have them" are there).
                    words: onSeeWords,
                    watch: () => {
                        document.querySelector('[data-testid="home-card-find"]')?.scrollIntoView({ behavior: 'smooth' });
                    },
                };
                // The first Offer (and the global community's first post, free or for swap) starts from a dialog of drafts drawn from
                // what the member starred; a step already done goes to the blank composer as it always did.
                const firstPostOpens = (key: StepLine['key'], done: boolean) => (key === 'firstOffer' || key === 'firstPost') && !done;
                // Only what is left is drawn, under one quiet line of progress (DESIGN-home-default-fable.md §2.4).
                const all = stepLines(a, myInterests, wordsKeptHere, !!gift);
                const lines = firstStepsLeft(all).map(l => ({ ...l, go: firstPostOpens(l.key, l.done) ? () => setStarterOpen(true) : goes[l.key] }));
                const limits = probationSentence(a.me?.probation);
                return (
                    <HomeCard key={id} {...common}>
                        {lines.map(l => {
                            const body = (
                                <>
                                    <span aria-hidden="true" className="shrink-0 text-base">{l.done ? '☑' : '☐'}</span>
                                    <span className={`min-w-0 break-words ${l.done ? 'line-through text-nature-500 dark:text-nature-400' : ''}`}>{l.text}</span>
                                </>
                            );
                            const label = l.done ? t('Done: {text}', { text: l.text }) : t('To do: {text}', { text: l.text });
                            return l.href
                                ? <HomeLine key={l.text} href={l.href} external label={label}>{body}</HomeLine>
                                : <HomeLine key={l.text} onClick={l.go} label={label}>{body}</HomeLine>;
                        })}
                        <p className="m-0 mt-1 text-sm text-nature-700 dark:text-nature-200 break-words" data-testid="home-steps-count">{firstStepsCount(all)}</p>
                        {limits && <p className="m-0 mt-1 text-sm text-nature-700 dark:text-nature-200 break-words" data-testid="home-steps-limits">{limits}</p>}
                    </HomeCard>
                );
            }
            case 'start':
            case WELCOME_ALONE: {
                // The welcome's row (DESIGN-onboarding-home-landing-fable.md §4.1-§4.3 and §5, slice W2), the phone's S5 tile:
                // BeanPool's tile while it is drawn (full for seven days, then one band; core welcomeShape, the rule shownFrame
                // drew it by), and the community's welcome beside it until its own ×. Not a card: no "…", no hold, no arrows.
                const tile = card.type === 'start' && a.me ? {
                    shape: welcomeShape(tourOver, a.me.joinedAt, now) ?? 'full',
                    place: welcomeFacts(a).place,
                    lines: welcomeTileLines({ profile: String(a.profile), beans: a.features.beans !== false }),
                    tourLabel: tourProgress && tourProgress.step > 0 ? startCardButton(tourProgress, tourTotal) : t(WELCOME_TILE_WORDS.tour),
                    onTour: () => { if (publicKey) startTour(publicKey, tourNode, resumeStep(tourProgress, tourTotal)); },
                    // Got it (and the band's ×) ends the tour 'skipped': the record 1.4.7's Not now writes.
                    onGotIt: () => applyTourEnd('skipped'),
                    onHowBeans: () => setHowBeansOpen(true),
                } : null;
                if (!tile && !communityWelcome) return null;
                return (
                    <HomeWelcomeRow key={id} id={card.id} tile={tile} community={communityWelcome} side={cols > 1}
                        quiet={inArrange} style={common.style} onHeight={common.onHeight} />
                );
            }
            case GIFT_ROW: {
                if (!gift || !a.me) return null;
                const putAway = () => {
                    setGiftExpand(false);
                    if (changeLayout(current => dismissGift(current, gift.dismiss.key, Date.now()))) {
                        // "Not now" leaves the card's one line where it stood: focus stays on it. "Done" takes the card away:
                        // the first heading left, as the welcome's × (never <body>).
                        setTimeout(() => {
                            const grid = gridRef.current;
                            (grid?.querySelector<HTMLElement>('[data-testid="home-gift-band"]') ?? grid?.querySelector<HTMLElement>('h2[tabindex="-1"]'))?.focus();
                        }, 0);
                    }
                };
                return (
                    <HomeGiftCard key={id} id={card.id} card={gift} wide={cols > 1} ideas={giftIdeas} quiet={inArrange} style={common.style} onHeight={common.onHeight}
                        onPick={(row) => { if (onComposer) onComposer(ideaDraft(row)); else onNavigate('map-post'); }}
                        onOther={() => onNavigate('map-post-offer')}
                        onAsk={(giver) => { if (giver.pubkey) onNavigate('messages', giver.pubkey); }}
                        onMore={() => showGiftMoment({ kind: 'ideas', gift: a.me?.gift })}
                        onPutAway={putAway}
                        onExpand={() => setGiftExpand(true)}
                        // Home's answer says when the Offer that opened it was posted, not which: that Offer, read by its time.
                        onSeeOffer={() => {
                            putAway();
                            void offerThatOpened(identity?.publicKey ?? '', giftFactsOf(a.me?.gift)?.openedAt ?? null)
                                .then((postId) => onNavigate('marketplace', postId ?? undefined));
                        }} />
                );
            }
            case 'tips': {
                const v = tipsView;
                if (!v) return null;
                const slug = v.tip.guide;
                const page = slug && tipsGuide ? findGuidePage(tipsGuide, slug) : null;
                const btn = 'min-h-[44px] px-4 rounded-xl text-sm font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2';
                return (
                    <HomeCard key={id} {...common} title={tipsCaption(v)}>
                        <p data-testid="home-tip-text" className="m-0 mb-2 text-[0.9375rem] text-nature-900 dark:text-nature-100 break-words">{tipText(v.tip, true)}</p>
                        <div className="flex flex-wrap gap-2">
                            {/* The same element on every tip, so focus stays on it after a tap. */}
                            <button type="button" onClick={tipsNext} aria-label={tipsNextLabel(v)} data-testid="home-tips-next"
                                className={`${btn} flex-1 min-w-[96px] border-0 bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on focus-visible:ring-emerald-400`}>
                                {v.last ? t('Done') : t('Next')}
                            </button>
                            {slug && page && (
                                <button type="button" onClick={() => onNavigate('guide', slug)} aria-label={t('Read more in the guide: {title}', { title: page.title })} data-testid="home-tips-more"
                                    className={`${btn} flex-1 min-w-[96px] border border-nature-300 dark:border-nature-700 bg-transparent text-nature-900 dark:text-white focus-visible:ring-emerald-500`}>
                                    {t('Read more')}
                                </button>
                            )}
                        </div>
                        <button type="button" onClick={() => tipsDontShow()} aria-label={t(LIB_LINES.tipsDontShowLabel)} data-testid="home-tips-dont-show"
                            className="w-full min-h-[44px] mt-1 px-2 bg-transparent border-0 rounded-lg text-sm font-bold text-nature-700 dark:text-nature-200 whitespace-normal break-words cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                            {t(LIB_LINES.tipsDontShow)}
                        </button>
                    </HomeCard>
                );
            }
            case 'interests':
                return (
                    <HomeCard key={id} {...common}>
                        <div ref={interestsCardRef}>
                            {/* Where the community tells a member when a neighbour asks for something they starred (core askedPushOn, cold
                                start N3), the note says so, as the phone's does, only while this browser can tell them (slice N5b); off,
                                the same note without its promise. Nowhere else. */}
                            <p className="m-0 mb-2 text-sm text-nature-700 dark:text-nature-200" data-testid="home-interests-note">{interestsPromise
                                ? t(ASKED_PUSH_WORDS.interestsNote)
                                : askedPush
                                    ? t('Tap a few. What you star comes first here and in the Market.')
                                    : t('Tap what you like: those come first on Home and in the Market. Nothing is hidden.')}</p>
                            {/* The node's list in the picker's order (core interestsShown: the 17 categories where a node names none), each
                                chip in the member's language with its short word ("Music", not "Music & Performance"; design §1.5). */}
                            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('Things you like')}>
                                {interestChipsFor(a.features.interestIds).map(item => {
                                    const on = myInterests.includes(item.id);
                                    return (
                                        <button key={item.id} type="button" aria-pressed={on} onClick={() => toggleChip(item.id)} data-testid={`home-interest-${item.id}`}
                                            className={`min-h-[44px] max-w-full px-3 rounded-full text-sm font-semibold border cursor-pointer break-words text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${on
                                                ? 'bg-bp-commit-fill border-bp-commit-fill text-bp-commit-on'
                                                : 'bg-transparent border-nature-300 dark:border-nature-700 text-nature-900 dark:text-nature-100'}`}>
                                            <span className="emoji-disc" aria-hidden="true">{item.emoji}</span> {t(item.short)}
                                        </button>
                                    );
                                })}
                            </div>
                            {interestsLine.view && <div className="flex flex-col mt-1">{interestsLine.view}</div>}
                            {myInterests.length > 0 && (
                                <HomeMore onClick={() => setInterestsOpen(false)} testId="home-interests-done">{t('Done')}</HomeMore>
                            )}
                        </div>
                    </HomeCard>
                );
            case 'deals': {
                const d = c.deals;
                if (!d) return null;
                const hasItems = (d.items && d.items.length > 0);
                const showOpen = d.open > 3 || (hasItems && d.open > d.items!.length);
                return (
                    <HomeCard
                        key={id}
                        {...common}
                        titleAside={showOpen ? <span className="text-xs font-normal text-text-secondary min-w-0 break-words text-right">{tn(d.open, '{n} open', '{n} open')}</span> : undefined}
                    >
                        <DealsBody d={d} onNavigate={onNavigate} />
                    </HomeCard>
                );
            }
            case 'enterprise':
                return c.enterprise && (
                    <HomeCard key={id} {...common}>
                        <EnterpriseBody e={c.enterprise} onNavigate={onNavigate} />
                    </HomeCard>
                );
            case 'shop': {
                const s = c.shop as ShopHomeCard | undefined;
                return s ? (
                    <HomeCard key={id} {...common}>
                        <ShopHomeBody card={s} onNavigate={onNavigate} />
                    </HomeCard>
                ) : null;
            }
            case 'events': {
                const ev = c.events!;
                return (
                    <HomeCard key={id} {...common} title={ev.radiusKm ? t('{title} · within {km} km', { title, km: ev.radiusKm }) : title}>
                        {ev.items.map(item => {
                            // An online event has no place and no distance (DESIGN-event-times §4).
                            const where = homeEventWhere(item, isVisitor);
                            const rsvp = item.rsvp === 'going' ? t('Going') : item.rsvp === 'interested' ? t('Interested') : null;
                            const km = item.online ? null : distanceText(item.distanceKm);
                            const when = homeEventWhen(item);
                            const repeats = homeEventRepeats(item);
                            return (
                                <HomeLine key={item.id} onClick={() => onNavigate('marketplace', item.id)} testId="home-event"
                                    label={[when, repeats, item.title, where, km, rsvp].filter(Boolean).join(', ')}>
                                    <span className="min-w-0 flex-1">
                                        {/* The time on a line of its own (with a zone named, run into the title it read as one phrase), each piece whole. */}
                                        {when && (
                                            <span data-testid="home-event-when" className="flex flex-wrap gap-x-1 text-sm font-bold text-nature-700 dark:text-nature-200">
                                                {when.split(' · ').map((piece, i, all) => <span key={i} className="whitespace-nowrap">{piece}{i < all.length - 1 ? ' ·' : ''}</span>)}
                                            </span>
                                        )}
                                        {repeats && <span data-testid="home-event-repeats" className="block break-words text-xs font-bold text-violet-800 dark:text-violet-200"><span aria-hidden="true">↻ </span>{repeats}</span>}
                                        <span dir="auto" className="block break-words font-semibold">{item.pinned && <span aria-hidden="true" data-testid="home-pin">📌 </span>}{item.title}</span>
                                        {(where || km) && <span className="block text-xs text-nature-600 dark:text-nature-300 break-words">{[where, km].filter(Boolean).join(' · ')}</span>}
                                    </span>
                                    {rsvp && <span className="shrink-0 text-xs font-bold text-emerald-800 dark:text-emerald-300">{rsvp}</span>}
                                </HomeLine>
                            );
                        })}
                        <div className="flex flex-wrap justify-end gap-x-4">
                            <HomeMore onClick={() => onNavigate('map-calendar')} testId="home-events-calendar" label={t('Calendar')}>{t('Calendar')}<span aria-hidden="true"> ›</span></HomeMore>
                            <HomeMore onClick={() => onNavigate('marketplace', 'events')} testId="home-events-all">{t('All events ›')}</HomeMore>
                        </div>
                    </HomeCard>
                );
            }
            case 'market': {
                const m = c.market!;
                return (
                    <HomeCard key={id} {...common} titleAside={!isVisitor && (
                        <button type="button" onClick={openTune} aria-label={t('Tune: pick what comes first')} data-testid="home-tune"
                            style={{ color: 'var(--bp-card-orange-ink)' }}
                            className="min-h-[44px] -my-1 px-2 bg-transparent border-0 text-xs font-bold cursor-pointer rounded-lg hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill">
                            {t('Tune')}
                        </button>
                    )}>
                        <MarketBody
                            m={m}
                            isVisitor={isVisitor}
                            myInterests={myInterests}
                            beansOn={beansOn}
                            onNavigate={onNavigate}
                            nextImageLoading={nextImageLoading}
                        />
                    </HomeCard>
                );
            }
            // Real open Needs only: drawn while the node sent a row (shownFrame), never an empty box (cold-start N2).
            // The member's stars first again here: this browser's can be newer than its answer (the Market card's reason).
            case 'asked': {
                const asked = c.asked;
                if (!asked || asked.items.length === 0) return null;
                return (
                    <HomeCard key={id} {...common}>
                        <AskedBody
                            items={starredFirst(asked.items, isVisitor ? [] : myInterests)}
                            beansOn={beansOn}
                            onNavigate={onNavigate}
                            nextImageLoading={nextImageLoading}
                        />
                    </HomeCard>
                );
            }
            // Learn something local (slice K7): rows open their page in Learn, See all opens Learn; Keep on Home while it arrives.
            case 'learn': {
                const lines = learnHomeLines(c.learn, LEARN_OPENS);
                if (!lines) return null;
                const arriving = !isVisitor && isArrivingCard(drawnBase(), card.id);
                return (
                    <HomeCard key={id} {...common}>
                        <LearnHomeBody
                            lines={lines}
                            community={c.community?.name ?? ''}
                            onOpen={postId => onNavigate('learn-page', postId)}
                            onSeeAll={() => onNavigate('learn')}
                            onToCheck={() => onNavigate('learn-check')}
                            onAddFirst={() => onNavigate('learn-suggest')}
                            onKeep={arriving ? () => { changeLayout((l) => keepCard(l, card.id, Date.now())); } : undefined}
                        />
                    </HomeCard>
                );
            }
            case 'decide': {
                const d = c.decide;
                if (!d) return null;
                // "My votes" sends `open` as the number of the member's own Decisions, not of all that are open: the counts would read
                // as the community's, so the aside is left off there (the phone draws none either). Its rows say when each closes.
                const showAside = ((d.items && d.items.length > 0) || !!d.poll) && readDecideSettings(card.settings).show !== 'mine';
                return (
                    <HomeCard
                        key={id}
                        {...common}
                        titleAside={showAside ? (
                            <span className="text-xs font-normal text-text-secondary min-w-0 break-words text-right">
                                {decideLine(d, now)}
                            </span>
                        ) : undefined}
                    >
                        <DecideBody d={d} now={now} onNavigate={onNavigate} />
                    </HomeCard>
                );
            }
            case 'groups':
                return c.groups && (
                    <HomeCard key={id} {...common}>
                        <GroupsBody groups={c.groups} onNavigate={onNavigate} />
                    </HomeCard>
                );
            case 'joined': {
                const j = c.joined!;
                const faces = (j.names ?? []).map(n => ({ ...n, src: resolveImageUrl(n.avatarUrl) }));
                return (
                    <HomeCard key={id} {...common}>
                        <HomeLine onClick={() => onNavigate(faces.length ? 'people-community' : 'people')} label={t('{line} Opens People.', { line: joinedLine(j) })}>
                            {faces.length > 0 && (
                                <span aria-hidden="true" className="shrink-0 flex -space-x-2">
                                    {faces.slice(0, 3).map((f, i) => f.src
                                        ? <img key={i} src={f.src} alt="" className="w-8 h-8 rounded-full border-2 border-white dark:border-nature-900 object-cover" />
                                        : <span key={i} className="w-8 h-8 rounded-full border-2 border-white dark:border-nature-900 bg-nature-200 dark:bg-nature-700 flex items-center justify-center text-[0.65rem] font-bold">{f.callsign.slice(0, 2).toUpperCase()}</span>)}
                                </span>
                            )}
                            <span className="min-w-0 break-words">{joinedLine(j)}</span>
                        </HomeLine>
                    </HomeCard>
                );
            }
            case 'pulse':
                return c.pulse && (
                    <HomeCard key={id} {...common}>
                        <PulseBody items={c.pulse.items} onNavigate={onNavigate} nextImageLoading={nextImageLoading} />
                    </HomeCard>
                );
            case 'beans':
                return c.beans && (
                    <HomeCard key={id} {...common}>
                        <BeansBody b={c.beans} onNavigate={onNavigate} />
                    </HomeCard>
                );
            case 'notices': {
                const n = c.notices!;
                return (
                    <HomeCard key={id} {...common}>
                        <p className="m-0 text-sm font-semibold text-nature-900 dark:text-white break-words">{inviteAskNoticeHere(n.first.title)}</p>
                        {n.first.line && <p className="m-0 text-sm text-nature-700 dark:text-nature-200 break-words">{inviteAskNoticeHere(n.first.line)}</p>}
                        {n.unseen > 1 && <p className="m-0 mt-1 text-xs text-nature-600 dark:text-nature-300">{tn(n.unseen - 1, 'and {n} more', 'and {n} more')}</p>}
                        <HomeMore onClick={() => {
                            // Never a notice of a Home this page no longer holds (another community's, in a tab that missed the news).
                            if (landedEpoch() === null) return;
                            void markNoticesSeen([n.first.id]).catch(() => { /* still unseen: the card stays */ });
                        }} testId="home-notice-seen">{t('Mark as read')}</HomeMore>
                    </HomeCard>
                );
            }
            case 'invite':
                return (
                    <HomeCard key={id} {...common}>
                        <button type="button" onClick={() => onNavigate('people-invites')}
                            className="w-full min-h-[44px] px-4 rounded-xl border-0 bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on text-sm font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400">
                            {t('Invite someone')}
                        </button>
                    </HomeCard>
                );
            case 'community': {
                const cm = c.community;
                if (!cm) return null;
                return (
                    <HomeCard key={id} {...common} title={communityName(cm, profile)}>
                        <CommunityBody
                            cm={cm}
                            profile={profile}
                            isVisitor={isVisitor}
                            features={a?.features}
                            onOpenShape={() => setShapeModalOpen(true)}
                            onAddCard={() => setPickerOpen(true)}
                            onArrange={() => startArrange()}
                            onLearn={() => onNavigate('learn')}
                            welcomeAgain={welcomeAgain}
                        />
                    </HomeCard>
                );
            }
            case 'search':
                return (
                    <HomeCard key={card.id} {...common}>
                        <SearchBody
                            card={card}
                            a={a}
                            beansOn={beansOn}
                            onNavigate={onNavigate}
                            nextImageLoading={nextImageLoading}
                        />
                    </HomeCard>
                );
            case 'chat':
                return (
                    <HomeCard key={card.id} {...common}>
                        <ChatBody card={card} a={a} identity={visitor ? null : identity} onNavigate={onNavigate}
                            onRemove={isVisitor || !canRemoveCard(card.type, pins) ? undefined : () => removeFromHome(card.id)}
                            onPick={isVisitor ? undefined : () => setSettingsFor(card)} />
                    </HomeCard>
                );
            case 'sky': {
                // Sun and moon (CARD-FRAME §4): one line worked out here, nothing to open, no request of its own. A screen
                // reader hears it in words, never the picture.
                const sky = skyOf(a, card, now);
                if (!sky) return null;
                return (
                    <HomeCard key={card.id} {...common}>
                        <p data-testid="home-sky-line" className="m-0 text-sm font-semibold text-nature-900 dark:text-white break-words">
                            <span aria-hidden="true">{sky.text}</span>
                            <span className="sr-only">{sky.label}</span>
                        </p>
                    </HomeCard>
                );
            }
            case 'tools': {
                const settings = readToolsSettings(card.settings);
                return (
                    <YourToolsCard
                        key={card.id}
                        {...common}
                        tools={settings.tools}
                        publicKey={publicKey}
                        now={now}
                        onNavigate={onNavigate}
                        onChangeTools={(next) => {
                            changeLayout((l) => changeCardSettings(l, card.id, { tools: next }, Date.now()));
                        }}
                    />
                );
            }
            case 'forum':
                // "From the forum" (slice F7): a visitor's only on the web for now. It reads the public forum itself and draws
                // its frame only with something in it (the newest topics, else the guide's How BeanPool works).
                return isVisitor ? (
                    <ForumVisitorHome key={card.id} features={a.features} onNavigate={onNavigate}
                        frame={(body) => <HomeCard key={card.id} {...common} title={t(FORUM_VISITOR_WORDS.card)}>{body}</HomeCard>} />
                ) : null;
            default:
                // A tool's card (`tool-<id>`): its lines worked out on this device from the tool's own document, never
                // asked of the node (tools/home-card.tsx). Any other type this build doesn't draw is kept and not drawn.
                return toolOfCard(card.type)
                    ? <ToolHomeCard key={card.id} {...common} type={card.type} publicKey={publicKey} now={now} onNavigate={onNavigate} />
                    : null;
        }
    }

    // A saved search's distance needs a point the node measures from: the member's area, or the place this browser shared.
    const hasPoint = !!point || !!a.me?.area;
    // A chosen chat's list (DESIGN-home-chosen-chat-fable.md §2): read once as its settings open, never by the card.
    const chatPick = publicKey && !isVisitor ? {
        pinned: (shownLayout(a, layout, { tourOver })?.cards ?? []).flatMap((c) => {
            if (c.type !== 'chat') return [];
            const s = readChatSettings(c.settings);
            return homeChatPicked(s) ? [s.conversationId] : [];
        }),
        load: () => loadChatRows(publicKey),
    } : undefined;
    /**
     * Add a card's line under a card that is on Home's list but draws nothing now (W1 of the 23 Dec 2026 sweep): "On Home" alone
     * read as a promise the screen didn't keep. The Arrange strip's own words, Sun and moon's with why; Tips', all seen.
     */
    const waitingStatus = (): Partial<Record<string, string>> => {
        const status: Partial<Record<string, string>> = tipsAllSeen ? { tips: t('All tips seen') } : {};
        for (const c of listOf(shownLayout(a, layout, { tourOver }))) {
            if (status[c.type] || homeCardType(c.type)?.multiple || drawnNow(c)) continue;
            status[c.type] = c.type === 'sky' ? t(LIB_LINES.skyNoPlace) : t('Nothing to show now');
        }
        return status;
    };
    const offered = pickerOpen && !isVisitor ? pickerGroups(frameOf(a), shownLayout(a, layout, { tourOver }), null, pins, waitingStatus()) : null;
    // Welcome is offered only while it can be drawn (core welcomeShape, slice W2: until the tour is taken or Got it, full for
    // seven days, a band to day 30): a card added that never shows is a promise the picker doesn't keep (review B2).
    const welcomeCan = !!a.me && welcomeShape(tourOverFor(a, { tourOver }), a.me.joinedAt, now) !== null;
    const picker = offered && !welcomeCan
        ? { ...offered, groups: offered.groups.map(g => ({ ...g, rows: g.rows.filter(r => r.type !== 'start') })).filter(g => g.rows.length > 0) }
        : offered;
    // The one-time hint goes under the first card, the row's full width. Side by side that holds
    // only when the first card is a full row itself: with nothing waiting there is no Needs you, and a full-row note after
    // a one-cell card would push the cards beside it to the next row, leaving the first row empty (PR #2411 review). There
    // the notes stand above the grid, as wide as it. One column keeps them under the first card, as before.
    const notePacking = (id: string): React.CSSProperties => {
        // While a card is in the air (Arrange) the notes stay under the first place, whichever card is there.
        const order = noteOrder(2);
        const packed = packedMap.get(id);
        if (!packed) return { ...FULL_ROW, ...order };
        return {
            ...FULL_ROW,
            gridColumn: '1 / -1',
            gridRow: `${packed.rowStart} / span ${packed.rowSpan}`,
            alignSelf: 'start',
            // `-mt-1` is for the unpacked grid's rows: here it would only move 4 px from above the note to below it.
            marginTop: 0,
            ...order,
        };
    };
    const firstNotes = (under: boolean) => (
        <>
            {hintOpen && !isVisitor && !startUp && (
                <PackedBlock tag="p" onHeight={under ? reportHeight(NOTE_HINT) : undefined} data-testid="home-hint" style={under ? notePacking(NOTE_HINT) : undefined} className={`${under ? '-mt-1' : 'm-0'} mb-3 pl-3 flex items-center gap-2 rounded-xl bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 text-sm text-nature-800 dark:text-nature-100`}>
                    <span className="min-w-0 flex-1 break-words">{t(LIB_LINES.hint)}</span>
                    <button type="button" aria-label={t('Close this tip')} onClick={() => { setHintOpen(false); if (publicKey && landedEpoch() !== null) writeFlag(hintKey(publicKey)); }}
                        className="shrink-0 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-transparent border-0 text-nature-500 dark:text-nature-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                        ✕
                    </button>
                </PackedBlock>
            )}
        </>
    );

    // The grid's children, one keyed list whether Arrange is open or not, so opening it remounts no card: the cards Home draws,
    // and in Arrange the strip (when some card has nothing to show) and the tile just before the community card.
    const arrangeExtras: ReactNode[] = inArrange ? [
        idle.length > 0 && (
            <ArrangeStrip key="arrange-strip" rows={stripRows} onHeight={reportHeight(ARRANGE_STRIP)}
                style={{ ...placement(ARRANGE_STRIP, true), ...extraOrder(1) }}
                onSettings={(id) => { const card = idle.find(c => c.id === id); if (card) setSettingsFor(card); }}
                onRemove={removeFromHome} />
        ),
        <PackedBlock key="arrange-tile" onHeight={reportHeight(ARRANGE_ADD)} data-testid="home-arrange-tile" style={{ ...placement(ARRANGE_ADD, true), ...extraOrder(2) }} className="mb-3">
            <button type="button" data-testid="home-arrange-add" aria-label={t('Add a card to Home')} onClick={() => setPickerOpen(true)}
                className="w-full min-h-[48px] px-4 rounded-2xl border border-dashed border-border-primary bg-transparent text-sm font-bold text-text-primary cursor-pointer break-words hover:bg-bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                <span aria-hidden="true">＋ </span>{t('Add a card')}
            </button>
        </PackedBlock>,
    ] : [];
    const gridChildren: ReactNode[] = [];
    shown.forEach((card, i) => {
        if (card.type === FIXED_LAST) gridChildren.push(...arrangeExtras);
        gridChildren.push(
            <Fragment key={card.id}>
                {renderCard(card, i)}
                {i === 0 && notesUnderFirst && firstNotes(true)}
            </Fragment>,
        );
    });
    if (!shown.some(c => c.type === FIXED_LAST)) gridChildren.push(...arrangeExtras);
    // What the pointer carries while a card is held (A2, design §2.3): the card's band, its name on its tint in its ink, a ring
    // in the ink (dark has no readable shadow) and a soft shadow in light. One fixed element over the page; the hook moves it.
    const liftedCard = drag.lift ? shown.find(c => c.id === drag.lift!.id) : undefined;
    const liftedHue: CardHue | null = liftedCard ? homeCardHue(liftedCard) : null;
    const ghost = liftedCard && liftedHue && typeof document !== 'undefined' ? createPortal(
        <div ref={drag.ghostRef} data-testid="home-arrange-ghost" aria-hidden="true"
            className="fixed left-0 top-0 z-50 pointer-events-none min-h-[48px] px-4 py-1 flex items-center rounded-2xl shadow-lg dark:shadow-none"
            style={{ backgroundColor: `var(--bp-card-${liftedHue}-tint)`, color: `var(--bp-card-${liftedHue}-ink)`, outline: `2px solid var(--bp-card-${liftedHue}-ink)`, willChange: 'transform' }}>
            <span className="min-w-0 break-words text-[0.7rem] font-extrabold uppercase tracking-wider">{nameOf(liftedCard)}</span>
        </div>,
        document.body,
    ) : null;

    // The Market's add button on a phone's width, as the phone app's Home has. Not while Arrange is open: Done is the way on there.
    const addsPost = !wideScreen && !!publicKey && !isVisitor && !inArrange;

    return (
        <div ref={setPage} className={`px-4 pt-2 min-w-0 ${addsPost ? 'pb-24' : 'pb-6'}`} data-testid="home-page" data-columns={cols}>
            {addsPost && <AddButton testId="home-add-post" words={t('ADD POST')} name={t('Add a post')} onAdd={() => onNavigate('map-post')} />}
            <div className="mx-auto" style={{ maxWidth: gridWidth(cols) }}>
                {reveal && <style>{HOME_CARD_IN_STYLE}</style>}
                <p className="sr-only" aria-live="polite" data-testid="home-live">{live}</p>
                {yesBanners}
                {status === 'offline' && (
                    <p data-testid="home-offline" className="m-0 mb-2 text-xs text-nature-700 dark:text-nature-200">{t(HOME_WORDS.offline)}</p>
                )}
                {visitor?.joinCard}
                {notifyOnce.open && (
                    // The join's words (core's, the phone's card): this community by name, the global community's own line.
                    <div className="max-w-xl">
                        <NotifyAsk form="card" busy={notifyOnce.busy} failed={notifyOnce.failed} onTurnOn={notifyOnce.turnOn} onLater={notifyOnce.later}
                            words={notifyJoinWords({ kind: a.profile === 'global' ? 'global' : 'community', community: a.profile === 'global' ? null : a.cards.community?.name, prompter: notifyPrompterHere(publicKey) })} />
                    </div>
                )}
                {startOpen && <StartCommunityScreen demandLine={circleDemandLine((answer?.cards?.find as HomeFind | undefined)?.demand)} onClose={() => setStartOpen(false)} />}
                {saveNote && (
                    <p data-testid="home-save-search-note" className="m-0 mb-3 pl-3 py-1 flex items-center gap-2 rounded-xl bg-bg-card border border-border-primary text-sm text-text-primary">
                        <span className="min-w-0 flex-1 break-words">{saveNote}</span>
                        <button type="button" aria-label={t('Close this note')} onClick={() => setSaveNote(null)}
                            className="shrink-0 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-transparent border-0 text-text-secondary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill">
                            ✕
                        </button>
                    </p>
                )}
                {a.me?.standing === 'suspended' && (
                    <p className="m-0 mb-3 text-sm text-nature-800 dark:text-nature-100 bg-white dark:bg-nature-900 rounded-2xl border border-nature-200 dark:border-nature-800 p-4">
                        {t("Your account here is paused for now. You can read your own messages, deals and Beans; the community's listings come back when it is lifted.")}
                    </p>
                )}
                {!notesUnderFirst && firstNotes(false)}
                {/* The "Use the phone app" card (front doors S4): after the first post or a week */}
                {(() => {
                    const p = a.me?.probation;
                    const weekEnds = a.me?.joinedAt ? Date.parse(a.me.joinedAt) + 7 * 86_400_000 : null;
                    const keptPosts = Math.max(Number(p?.keptPosts) || 0, a.me?.firstOffer || a.cards?.steps?.firstPost ? 1 : 0);
                    const due = publicKey && !visitor && !phoneAppDismissed && (handedOverOnPhone || usePhoneAppCardDue({
                        dismissed: phoneAppDismissed,
                        keptPosts,
                        weekOverAt: Number.isFinite(weekEnds) ? weekEnds : null,
                        now,
                    }));
                    return due ? (
                        <UsePhoneAppCard
                            publicKey={publicKey}
                            onDismiss={() => setPhoneAppDismissed(true)}
                        />
                    ) : null;
                })()}
                {/* The community the member came to ask to join, where Home draws no Find card to hold it: Find is held on Home
                    only for a global member's first 30 days, and a member may take it off (PR #2551 review). */}
                {askedCommunity && identity && answer && !shown.some(c => c.type === 'find') && (
                    <AskedCommunity host={askedCommunity} identity={identity} asked={askedOpen} onAsked={handleAsked} onClose={() => onAskedCommunitySeen?.()} forumPicker={forumPublicOn(answer?.features)} />
                )}
                {inArrange && (
                    <div data-testid="home-arrange-bar" className="sticky top-0 z-20 mb-3 pl-3 pr-1 py-1 flex items-center gap-2 rounded-xl bg-bg-card border border-border-primary shadow-sm">
                        <p className="m-0 min-w-0 flex-1 break-words text-sm text-text-primary">{t(ARRANGE_WORDS.barDrag)}</p>
                        <button type="button" data-testid="home-arrange-done" aria-label={t(ARRANGE_WORDS.done)} onClick={(e) => endArrange(e.detail > 0)}
                            className="shrink-0 min-w-[64px] min-h-[44px] px-4 rounded-xl border-0 bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on text-sm font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400">
                            {t('Done')}
                        </button>
                    </div>
                )}
                {/* The cards (D1): columns 320–576 px wide, packed shortest column first in the saved order (slice L1).
                    When packed: 4 px row tracks, 0 row gap, with cards positioned by gridColumn/gridRow and self-aligned.
                    One column keeps its natural layout without grid packing. */}
                <div ref={gridRef} data-testid="home-grid" style={{
                    display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, ${HOME_COLUMN_MAX}px))`, columnGap: HOME_COLUMN_GAP,
                    rowGap: isPacked ? 0 : (cols > 1 ? 4 : 0),
                    gridAutoRows: isPacked ? `${HOME_PACK_ROW_HEIGHT}px` : undefined,
                    justifyContent: 'center', alignItems: 'start',
                    // The cards are read by their offsets while one is dragged: from this box.
                    position: 'relative',
                }}>
                    {gridChildren}
                </div>
                {ghost}
                {inArrange && (
                    <div className="flex justify-center">
                        {resetUndo ? (
                            // No confirm box: the line says what happened and Undo puts the list back (DESIGN-home-default-fable.md §3).
                            <p role="status" data-testid="home-reset-done" className="m-0 flex flex-wrap items-center justify-center gap-x-2 text-sm text-text-primary">
                                <span className="min-w-0 break-words">{t(LIB_LINES.resetDone)}</span>
                                <button type="button" data-testid="home-reset-undo"
                                    onClick={() => {
                                        const before = resetUndo;
                                        setResetUndo(null);
                                        changeLayout((current) => undoResetLayout(before, current, Date.now()), { reread: true });
                                    }}
                                    className="min-h-[44px] px-3 bg-transparent border-0 text-sm font-bold text-emerald-800 dark:text-emerald-300 cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                                    {t('Undo')}
                                </button>
                            </p>
                        ) : (
                            <button type="button" data-testid="home-arrange-reset"
                                // Reset brings Tips back when they were off, so then the tips start over (PR #1694 review 3); a member
                                // part-way through keeps their place (confirmation 1, finding 2).
                                onClick={() => {
                                    const tipsOff = !!tipsRef.current?.dismissedAt || !listOf(drawnRef.current).some(c => c.type === 'tips');
                                    const answered = answerRef.current;
                                    const before = (answered && shownLayout(answered, drawnRef.current, { tourOver: tourOverRef.current })) ?? defaultHomeLayout();
                                    if (changeLayout((l) => resetLayout(l, Date.now()), { reread: true })) {
                                        setResetUndo(before);
                                        if (tipsOff) keepTips(restartTips(tipsList, localDay()));
                                    }
                                }}
                                className="min-h-[44px] px-3 bg-transparent border-0 text-sm font-bold text-text-secondary hover:text-text-primary cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                                {t('Reset to defaults')}
                            </button>
                        )}
                    </div>
                )}
                {picker && (
                    <AddCardDialog groups={picker.groups} full={picker.full} onAdd={addToHome} onClose={() => setPickerOpen(false)} hasPoint={hasPoint} chats={chatPick}
                        // Arrange's tile while it is open, else the community card's Add a card.
                        returnFocus={() => pageRef.current?.querySelector<HTMLElement>('[data-testid="home-arrange-add"], [data-testid="home-add-open"]')} />
                )}
                {starter && (
                    <StarterOffersDialog
                        sheet={starter}
                        // A row: the composer with that Offer filled in (nothing is posted); "Something else": the blank one, as this step always opened.
                        onPick={(row: StarterRow) => {
                            setStarterOpen(false);
                            // shop: false, as the phone's openStarterOffer: a newcomer's first Offer never opens a shop by itself (MapPage ticks
                            // "Put this in your shop" for a draft that says nothing, and a member with no shop would get one on Post). With
                            // the photo box's helping line (D5, components/GiftCard.tsx ideaDraft).
                            if (onComposer) onComposer(ideaDraft(row)); else onNavigate('map-post');
                        }}
                        onOther={() => { setStarterOpen(false); onNavigate('map-post'); }}
                        onClose={() => setStarterOpen(false)}
                        returnFocus={() => pageRef.current?.querySelector<HTMLElement>('[data-testid="home-card-steps"] button:not([data-testid="home-card-menu"])')} />
                )}
                {addSearch && (
                    <CardSettingsDialog
                        type="search"
                        name={cardName('search', profile)}
                        mode="add"
                        initial={addSearch}
                        hasPoint={hasPoint}
                        onSubmit={(next) => { setAddSearch(null); addToHome('search', next); }}
                        onClose={() => setAddSearch(null)}
                        // Its opener, the Market's button, is on another tab: the community card's Add a card.
                        returnFocus={() => pageRef.current?.querySelector<HTMLElement>('[data-testid="home-add-open"]')}
                    />
                )}
                {settingsFor && (
                    <CardSettingsDialog
                        type={settingsFor.type}
                        name={cardName(settingsFor.type, profile)}
                        mode="save"
                        initial={settingsFor.settings}
                        hasPoint={hasPoint}
                        chats={chatPick}
                        onSubmit={(next) => {
                            const { id, type } = settingsFor;
                            setSettingsFor(null);
                            settingsMovedTo.current = null;
                            // Sun and moon's place is worked out here: no read.
                            changeLayout((l) => {
                                const changed = changeCardSettings(l, id, next, Date.now());
                                // A chat picked again for another chat has a new id in the same place: focus goes to that card.
                                const at = listOf(l).findIndex(c => c.id === id);
                                const to = at >= 0 ? changed?.cards[at]?.id : undefined;
                                if (to && to !== id) settingsMovedTo.current = { from: id, to };
                                return changed;
                            }, { reread: type !== 'sky' });
                        }}
                        onClose={() => setSettingsFor(null)}
                        // Its opener was a menu's Settings…, gone with the menu: the card's "…", or its word in Arrange.
                        returnFocus={() => {
                            const moved = settingsMovedTo.current;
                            const id = moved && moved.from === settingsFor.id ? moved.to : settingsFor.id;
                            return pageRef.current?.querySelector<HTMLElement>(`[data-testid="home-arrange-settings-${id}"]`)
                                ?? pageRef.current?.querySelector<HTMLElement>(`[data-testid="home-card-${id}"] [data-testid="home-card-menu"]`)
                                ?? pageRef.current?.querySelector<HTMLElement>('[data-testid="home-arrange-add"], [data-testid="home-add-open"]');
                        }}
                    />
                )}
                <CommunityShapeModal
                    isOpen={shapeModalOpen}
                    onClose={() => setShapeModalOpen(false)}
                    // The features, and who decides a removal, which a member's Home says beside them (removal jury J3).
                    features={shapeFeaturesOf(answer)}
                    onOpenGuide={() => onNavigate('guide', 'how-your-community-works')}
                />
                {howBeansOpen && (
                    <HowBeansSheet
                        deals={answer?.features.escrow !== false}
                        onClose={() => setHowBeansOpen(false)}
                        onGuide={(slug) => onNavigate('guide', slug)}
                    />
                )}
            </div>
        </div>
    );
}
