/**
 * New listing: the Offer and Need form, and the chooser that leads to it, on a screen of its own (MAP-FORM; Marty, 15 Oct:
 * "OK to take the listing form out of map.tsx if pins + clustering (99+ cluster icons) are untouched"). It was a sheet
 * inside app/(tabs)/map.tsx and it is the same sheet here, moved as it was: presented over the screen that opened it
 * (transparentModal, app/_layout.tsx), so it still rises over the map from the map's + and over the Market or Home from
 * theirs.
 *
 * One screen, two steps (DESIGN-market-small-screens-2612 §5.1): the chooser, then the form, both drawn as this screen's own
 * content. Every + in the app opens it. Back from a form reached through the chooser shows the chooser, the form as it was.
 *
 * `?newPost=` is the link the map read (utils/compose-options.ts parseNewPostParam): `true`, or nothing, opens the
 * chooser; a named type opens that form. Offer and Need open the sheet below; Poll and Event open their own modals, the
 * ones the Market and Home open. "Drop a pin" shows a map here to tap: the form's map was the Map tab itself.
 *
 * Leaving it (✕, the chooser closed, a poll or event done, "Not now", Back) takes the member back to where they were.
 *
 * `?fromTopic=` (Make this a Need, forum slice F9 part 3; utils/forum-need.ts): the Need form opens with that topic's title and
 * words, and once posted the Need is linked to the topic and the member is back on it. An unfinished post still asks first:
 * Continue keeps that post and links nothing; Start fresh takes the topic's words.
 *
 * It draws nothing until its chooser or form opens, so it must never be left on top with nothing shown (Rob, iOS, 9 Nov: the
 * Market stopped taking taps and scrolls). Two rules in utils/screen-presented.ts keep that true: nothing is presented on top
 * of this screen until its own presentation has finished (iOS refuses a Modal asked for mid-presentation, and React Native
 * never asks again), and a Modal that was asked for and never reports `onShow` sends the member back. Only Poll and Event
 * are Modals: the chooser, the form and the category tiles are views here, which also keeps Android's bar in the look's
 * colour (components/ScreenSheet.tsx). The chooser, a view, is drawn as the screen opens and fades in with it; what a row
 * picked in that moment opens still waits for the screen to be up.
 */
import React, { useEffect, useState, useRef, useCallback } from 'react';
import { StyleSheet, View, Text, ScrollView, TextInput, Pressable, Dimensions, Image as RNImage, Keyboard, Linking, Platform, DeviceEventEmitter } from 'react-native';
import { Alert } from '../utils/keyboard-alert';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useKeepCaretVisible } from '../components/useKeepCaretVisible';
import { PerItemFields } from '../components/PerItemFields';
import { CashAlsoNeededField, ListingLocationRow, ListingReachField, type LocationSource } from '../components/ListingFormFields';
import MapView, { Marker, PROVIDER_DEFAULT } from 'react-native-maps';
import { MapAreaRing } from '../components/MapAreaRing';
import * as Location from 'expo-location';
import * as Crypto from 'expo-crypto';
import { linkPostedNeed, noteNeedLinked, takeNeedSeed, type NeedSeed } from '../utils/forum-need';
import { dropNeedAside, keepNeedAside, needAsideComesBack, readNeedAside, type NeedAside } from '../utils/need-aside';
import { LINK_WORDS } from '../components/forum/forum-words';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { StackActions, useRoute } from '@react-navigation/native';
import {
    carryTotalToEach, helperGetsLine, marketFeeLine, youGetLine, parseHundredths, perItemCreateFields, perItemFeeLine, perItemLines,
    isPriceUnit, priceUnitsOffered, t, tn, upperCase, type PerItemField, type PostField, type PriceUnit,
    giftCard, giftSpendSheet, type GiftCardThanks, type GiftSpendSheet, type StarterRow,
} from '@beanpool/core';
import { AUDIENCE_WORDS, audienceSent, EVERYONE, keptAudience } from '@beanpool/core';
import { useWhoSeesIt, WhoSeesItRow } from '../components/WhoSeesIt';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { createPost, getReachablePeers } from '../utils/db';
import { chatWithGiver, GIFT_THANKED_EVENT, GiftSpendSheetView, GiftThanksSheetView, useCommunityHere, useGiftIdeas } from '../components/GiftSheets';
import { DotMark } from '../components/DotMark';
import { noteNotifyMoment, LISTING_MOMENT } from '../components/NotifyLine';
import { hasUsableAvatar as sharedHasUsableAvatar } from '../utils/profile-status';
import { askForPostPhotos } from '../utils/post-photo';
import { usePhotoFocusList } from '../utils/use-photo-focus-list';
import { PhotoFocusAdjust } from '../components/PhotoFocusAdjust';
import { useMapStatusBar } from '../utils/use-map-status-bar';
import { useIdentity } from './IdentityContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PricingInfoModal } from '../components/info-content/PricingInfoModal';
import { PricingGuideModal } from '../components/PricingGuideModal';
import { useTheme, useStyles } from './ThemeContext';
import { NewPollModal } from '../components/NewPollModal';
import { NewEventModal } from '../components/NewEventModal';
import { NewPostChooser } from '../components/NewPostTypeSheet';
import { ScreenSheet } from '../components/ScreenSheet';
import { CategoryTiles } from '../components/CategoryPickerSheet';
import { useInScreenBack } from '../utils/use-in-screen-back';
import { TagPicker } from '../components/TagPicker';
import { composeCarriesPin, composeTargetFor, parseNewPostParam, type ComposePostType, clearDraftToolMarker, decideDraftOpen } from '../utils/compose-options';
import { palette } from '../constants/colors';
import { useScreenPresented, useModalShowGuard } from '../utils/screen-presented';
import { HAS_MAPS_KEY } from '../utils/maps';
import { darkMapStyle, mapSchemeKey } from '../utils/map-scheme';
import { categoryEmoji, categoryLabel, normalizeCategory } from '../constants/categories';
import { useNodeProfile } from '../utils/use-node-profile';
import { ShowOnGlobalTick, TakeQuestionsTick, showEventOnGlobal, useTakeQuestionsTick } from '../components/ShowOnGlobalRow';
import { getCachedNodeProfile } from '../utils/node-profile';
import {
    marketShowsBeans, postFormPrice_c, postFormPriceType, postFormPriceInvalid, postFormButton, postFormRules, composerNeedsProfilePhoto,
    NO_BEANS_EDIT_NOTE,
} from '../utils/market-global';
import { twoParagraphs } from '../utils/alert-words';

import { readDevicePosition } from '../utils/device-position';
import { openTab } from '../utils/open-tab';
/** A line kept as word() in utils/market-global.ts, shown here in the member's language. */
const LINES = { noBeansEditNote: NO_BEANS_EDIT_NOTE };

/** Where the pin map opens before the community's own centre arrives: the map tab's own starting place. */
const PIN_MAP_START = { latitude: -28.5398, longitude: 153.4996, latitudeDelta: 0.0922, longitudeDelta: 0.0421 };

export default function NewListingScreen() {
    const { theme, colors } = useTheme();

    const styles = useStyles(({ colors }) => StyleSheet.create({
        // Clear, like the map's own ground under the sheet: the screen that opened this one shows above the sheet.
        container: { flex: 1 },
        map: { width: '100%', height: '100%' },

        // Pin drop banner
        pinDropBanner: { position: 'absolute', top: 60, left: 20, right: 20, backgroundColor: colors.feedback.info.solid, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 16, alignItems: 'center', zIndex: 200 },
        pinDropBannerText: { color: '#fff', fontWeight: '700', fontSize: 14 },

        // Full-Screen Sheet — LIGHT theme
        sheetWrapper: { position: 'absolute', bottom: 0, left: 0, right: 0, maxHeight: SCREEN_HEIGHT * 0.95, zIndex: 500 },
        // No `flex: 1` here. Both users of this style sit in a full-height, `justifyContent: 'flex-end'`
        // parent, where flex:1 makes a bottom sheet fill that whole parent instead of sizing to its
        // content — which is what put the sheet's top edge under the tab row and left a blank band above
        // its title. Each user caps its own height instead.
        sheet: { backgroundColor: colors.surface.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 14, paddingBottom: 16 },
        /**
         * The New Post sheet. `95%` is of the area its holder gives it. On the map that started below the brand
         * header and the top tab row; on this screen (a modal over them) it is the window below the status bar:
         * the holder takes insets.top, so the sheet keeps no top inset of its own (on the sheet it was the blank strip).
         */
        composerSheet: { maxHeight: '95%', paddingTop: 8 },
        /** The grabber. The title sits directly under it. */
        sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border.strong, marginBottom: 10 },
        sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
        sheetTitle: { color: colors.text.heading, fontSize: 18, fontWeight: '800', letterSpacing: 0.5 },
        sheetClose: { color: colors.text.muted, fontSize: 24, fontWeight: '300', width: 32, height: 32, textAlign: 'center', lineHeight: 32 },

        // Toast
        toastBanner: { backgroundColor: colors.feedback.danger.solid, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 14, marginBottom: 10, alignItems: 'center' },
        toastText: { color: '#fff', fontWeight: '700', fontSize: 13 },

        // Section labels
        sectionLabel: { color: colors.text.secondary, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 2, marginTop: 2 },
        requiredStar: { color: colors.feedback.danger.fg, fontSize: 12 },
        sectionLabelHint: { color: colors.text.muted, fontSize: 11, fontWeight: '500', textTransform: 'none', letterSpacing: 0 },

        // Type toggle — one line, colours match map pins (green offer / orange need). The chooser has said what each is.
        typeRow: { flexDirection: 'row', gap: 10, marginBottom: 8 },
        typeBtn: { flex: 1, minHeight: 48, paddingVertical: 8, borderRadius: 12, borderWidth: 2, borderColor: colors.border.default, backgroundColor: colors.surface.app, alignItems: 'center', justifyContent: 'center' },
        typeBtnOffer: { backgroundColor: colors.brand.fill, borderColor: colors.brand.fill },
        typeBtnNeed: { backgroundColor: colors.action.fab, borderColor: colors.action.fab },
        typeBtnText: { fontSize: 15, fontWeight: '800', color: colors.text.secondary },
        typeBtnTextActive: { color: '#fff' },

        // Category picker
        pickerWrap: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, height: 40, backgroundColor: colors.surface.app, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, marginBottom: 6, overflow: 'hidden' },
        pickerText: { flex: 1, color: colors.text.muted, fontSize: 14 },
        pickerTextActive: { color: colors.text.heading, fontWeight: '600' },
        pickerArrow: { color: colors.text.secondary, fontSize: 12 },
        picker: { color: colors.text.heading, height: 50 },

        // Category tiles sheet
        categorySheetTitle: { color: colors.text.heading, fontSize: 16, fontWeight: '700', textAlign: 'center', marginBottom: 12 },

        // Title (full-width)
        titleInputFull: { backgroundColor: colors.surface.app, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, paddingHorizontal: 12, paddingVertical: 8, color: colors.text.heading, fontSize: 14, marginBottom: 6 },

        // Price label row + tip pill
        priceLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, marginTop: 2 },
        tipPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 12, borderRadius: 12, backgroundColor: colors.feedback.warning.bg, borderWidth: 1, borderColor: colors.feedback.warning.border },
        tipPillEmoji: { fontSize: 13 },
        tipPillText: { fontSize: 11, fontWeight: '800', color: colors.feedback.warning.fg, letterSpacing: 0.3 },
        pricingTipBanner: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 12,
            paddingVertical: 10,
            borderRadius: 12,
            backgroundColor: colors.feedback.success.bg,
            borderWidth: 1,
            borderColor: colors.feedback.success.border,
            marginTop: 4,
            marginBottom: 12,
        },
        pricingTipBannerEmoji: {
            fontSize: 20,
            fontWeight: '900',
        },
        pricingTipBannerText: {
            fontSize: 12.5,
            fontWeight: '700',
            color: colors.brand.primary,
            flex: 1,
        },

        // Price input row
        priceInputRow: { flexDirection: 'row', gap: 8, marginBottom: 6, alignItems: 'center' },
        creditsInputCompact: { width: 80, backgroundColor: colors.surface.app, borderRadius: 10, borderWidth: 1, borderColor: colors.border.default, paddingHorizontal: 8, paddingVertical: 8, color: colors.text.heading, fontSize: 15, fontWeight: '800', textAlign: 'center' },

        // Legacy (unused but kept for safety)
        priceRowCompact: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, paddingVertical: 2 },
        priceRow: { flexDirection: 'row', gap: 8, marginBottom: 4, alignItems: 'center' },
        creditsInputWide: { flex: 1, backgroundColor: colors.surface.app, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, paddingHorizontal: 14, paddingVertical: 12, color: colors.text.heading, fontSize: 16, fontWeight: '800' },

        priceTypeBtn: { minWidth: 72, backgroundColor: colors.surface.app, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, paddingHorizontal: 10, paddingVertical: 8, justifyContent: 'center', alignItems: 'center' },
        priceTypeBtnText: { color: colors.text.secondary, fontSize: 13, fontWeight: '700' },
        freeChip: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12, borderWidth: 2, borderColor: colors.feedback.success.border, backgroundColor: colors.feedback.success.bg },
        freeChipActive: { backgroundColor: colors.brand.fill, borderColor: colors.brand.fill },
        freeChipText: { color: colors.brand.primary, fontSize: 13, fontWeight: '800' },
        freeChipTextActive: { color: '#fff' },
        pricingGuideLink: { marginBottom: 12, paddingVertical: 4 },
        pricingGuideLinkText: { color: colors.text.muted, fontSize: 12, fontWeight: '600' },

        // Location (compact chips)
        locationRow: { flexDirection: 'row', gap: 8, marginBottom: 6, alignItems: 'center' },
        locationChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.surface.app },
        locationChipActive: { borderColor: colors.brand.primary, backgroundColor: colors.feedback.success.bg },
        locationChipIcon: { fontSize: 15 },
        locationChipLabel: { fontSize: 13, fontWeight: '700', color: colors.text.secondary },
        locationConfirmInline: { color: colors.brand.primary, fontSize: 13, fontWeight: '800' },

        // Repeatable
        repeatableRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2, marginBottom: 4 },
        checkbox: { width: 22, height: 22, borderRadius: 4, borderWidth: 2, borderColor: colors.border.strong, backgroundColor: 'transparent', justifyContent: 'center', alignItems: 'center' },
        checkboxActive: { backgroundColor: colors.brand.fill, borderColor: colors.brand.fill },
        checkboxTick: { color: '#fff', fontSize: 14, fontWeight: '800' },
        repeatableText: { flex: 1, color: colors.text.secondary, fontSize: 13, fontWeight: '500' },
        // #108
        checkboxCash: { backgroundColor: colors.feedback.warning.solid, borderColor: colors.feedback.warning.solid },
        cashNudge: { color: colors.feedback.warning.fg, backgroundColor: colors.feedback.warning.bg, borderColor: colors.feedback.warning.border, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 12, lineHeight: 17, marginBottom: 6 },

        // #143 step 4 — Reach chooser
        reachSection: { marginTop: 8, marginBottom: 6 },
        reachLabel: { color: colors.text.secondary, fontSize: 13, fontWeight: '600', marginBottom: 6 },
        reachButtonRow: { flexDirection: 'row', gap: 8 },
        reachButton: {
            flex: 1, paddingVertical: 10, paddingHorizontal: 6, borderRadius: 12, borderWidth: 1,
            borderColor: colors.border.default, backgroundColor: colors.surface.app,
            alignItems: 'center', justifyContent: 'center', minHeight: 44,
        },
        reachButtonActive: {
            backgroundColor: colors.brand.fill,
            borderColor: colors.brand.primary,
        },
        reachButtonText: { fontSize: 12, fontWeight: '600', color: colors.text.secondary },
        reachButtonTextActive: { color: '#fff', fontWeight: '700' },
        reachPeerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
        reachPeerChip: {
            paddingVertical: 8, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1,
            borderColor: colors.border.default, backgroundColor: colors.surface.app, minHeight: 44,
        },
        reachPeerChipActive: {
            backgroundColor: colors.brand.fill,
            borderColor: colors.brand.primary,
        },
        reachPeerChipText: { fontSize: 12, fontWeight: '600', color: colors.text.secondary },
        reachPeerChipTextActive: { color: '#fff', fontWeight: '700' },
        reachPeerHint: { color: colors.text.muted, fontSize: 11, fontWeight: '500', fontStyle: 'italic', paddingVertical: 4 },

        // Description
        descriptionInput: { backgroundColor: colors.surface.app, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, paddingHorizontal: 10, paddingVertical: 6, color: colors.text.heading, fontSize: 14, minHeight: 60, marginBottom: 8 },

        // Photos
        photosRow: { flexDirection: 'row', gap: 10, marginBottom: 4, flexWrap: 'wrap', padding: 4, borderRadius: 14 },
        photoThumb: { width: 44, height: 44, borderRadius: 12, overflow: 'hidden', position: 'relative' },
        photoImg: { width: 44, height: 44, borderRadius: 12 },
        photoRemove: { position: 'absolute', top: -2, right: -2, width: 18, height: 18, borderRadius: 9, backgroundColor: '#ef4444', justifyContent: 'center', alignItems: 'center' },
        photoRemoveText: { color: '#fff', fontSize: 9, fontWeight: '800' },
        photoAdd: { width: 44, height: 44, borderRadius: 12, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.border.strong, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.surface.app },
        photoAddIcon: { fontSize: 20 },
        photoCount: { color: colors.text.muted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 },
        photoHint: { color: colors.text.secondary, fontSize: 12, marginBottom: 6 },

        // Submit
        submitBtn: { paddingVertical: 12, borderRadius: 14, alignItems: 'center', marginBottom: 8, marginTop: 4 },
        submitBtnOffer: { backgroundColor: colors.brand.fill },
        submitBtnNeed: { backgroundColor: colors.action.fab },
        submitBtnDisabled: { backgroundColor: colors.border.default },
        submitBtnText: { color: '#fff', fontSize: 15, fontWeight: '800', letterSpacing: 0.5, textAlign: 'center', paddingHorizontal: 12 },
        submitBtnTextDisabled: { color: colors.text.muted },
    }));

    const { identity } = useIdentity();
    const insets = useSafeAreaInsets();
    const params = useLocalSearchParams<{ newPost?: string; fromTopic?: string; after?: string; groupId?: string; groupName?: string }>();
    // Opened from a group's own page (utils/compose-options.ts groupPostDoor): every form starts for that group.
    const [groupDoor] = useState(() => (params.groupId ? { id: params.groupId, name: params.groupName ?? '' } : null));
    // Make this a Need: the topic's title and words, taken once (utils/forum-need.ts); null once an unfinished post is continued.
    const needSeed = useRef<NeedSeed | null | undefined>(undefined);
    if (needSeed.current === undefined) needSeed.current = takeNeedSeed(params.fromTopic);
    const navigation = useNavigation();
    const route = useRoute();
    /** The pin map, shown while "Drop a pin" is on. */
    const mapRef = useRef<any>(null);
    const [pinMapRegion, setPinMapRegion] = useState(PIN_MAP_START);
    const [nodeRadius, setNodeRadius] = useState<{ lat: number; lng: number; radiusKm: number } | null>(null);

    // New Post state
    const [showNewPost, setShowNewPost] = useState(false);
    // Step one, the chooser every + opens (never with the form). Poll and Event open their own modals from here.
    const [showChooser, setShowChooser] = useState(false);
    const [showNewPollModal, setShowNewPollModal] = useState(false);
    const [showNewEventModal, setShowNewEventModal] = useState(false);
    /** A pin already dropped on the map, handed to the event form as its place. */
    const [eventInitialPin, setEventInitialPin] = useState<{ lat: number; lng: number } | null>(null);
    const [postType, setPostType] = useState<'offer' | 'need'>('offer');
    // Credit someone gave you (DESIGN-credit-unlock-offer-fable.md §2.6–§2.8, slice FO3): the Need door's sheet, drawn from
    // the node's refusal (and its gift, kept for "Not sure? Ask {name} ›"); the thank-you after the Post that opened it, and
    // where the form goes after it; the photo box's helping line, carried by a draft an idea opened (D5).
    const [giftSheet, setGiftSheet] = useState<GiftSpendSheet | null>(null);
    const [doorGift, setDoorGift] = useState<unknown>(null);
    // `overNeed`: the Offer was posted from the Need door's ideas and the Need is back in this form: "See my Offer" opens the
    // Offer over the form, so Back comes back to the Need as typed.
    const [giftThanks, setGiftThanks] = useState<{ card: GiftCardThanks; postId: string | null; then: () => void; overNeed?: boolean } | null>(null);
    const [photoHint, setPhotoHint] = useState('');
    /**
     * The Need set aside while the member posts an Offer from the Need door's ideas (§2.7): back in the form after Post. Kept on
     * the phone too (utils/need-aside.ts), so Close, Back or the app being shut never lose it; with its photos' focus and the
     * topic it was made from.
     */
    const needAside = useRef<NeedAside | null>(null);
    const [postCategory, setPostCategory] = useState('');
    const [postTags, setPostTags] = useState<string[]>([]);
    const [postFreeTags, setPostFreeTags] = useState<string[]>([]);
    const [postTitle, setPostTitle] = useState('');
    const [postDescription, setPostDescription] = useState('');
    const [postCredits, setPostCredits] = useState('');
    /** The unit the member picked; `postPriceType` below is the one in force (Total where the list lacks it). */
    const [pickedPriceType, setPickedPriceType] = useState<string>('fixed');
    // A price for each one (DESIGN-per-item-price-fable.md §2.4): how many the seller has, and the optional price for all of them.
    const [postItemCount, setPostItemCount] = useState('');
    const [postItemLot, setPostItemLot] = useState('');
    /** The box a refusal of the two above is about, with its sentence under it. */
    const [itemRefusal, setItemRefusal] = useState<{ field: PerItemField; text: string } | null>(null);
    const priceInputRef = useRef<TextInput>(null);
    const titleInputRef = useRef<TextInput>(null);
    const descriptionInputRef = useRef<TextInput>(null);
    /** Where each field starts in the form's scroll, for the button to take the member to the first one missing. */
    const fieldTop = useRef<Partial<Record<PostField | 'audience', number>>>({});
    const placed = (field: PostField | 'audience') => (e: { nativeEvent: { layout: { y: number } } }) => { fieldTop.current[field] = e.nativeEvent.layout.y; };
    // Where the community has Beans off (the global one), the form has no price and the preview no amount.
    const nodeProfile = useNodeProfile();
    const nodeFeatures = nodeProfile?.features;
    // "Also show this on the global community": off, every time; never kept in a draft.
    const [alsoOnGlobal, setAlsoOnGlobal] = useState(false);
    const [takesQuestions, setTakesQuestions] = useTakeQuestionsTick(alsoOnGlobal);
    const showsBeans = marketShowsBeans(nodeFeatures);
    const community = useCommunityHere();
    // The units the button cycles: Each (right after Total) only on an Offer and only once the node says it takes them up.
    const priceUnits = priceUnitsOffered(nodeFeatures, postType);
    const postPriceType: string = (priceUnits as readonly string[]).includes(pickedPriceType) ? pickedPriceType : 'fixed';
    const eachChosen = showsBeans && postPriceType === 'each';
    const [postRepeatable, setPostRepeatable] = useState(false);
    const [postCashAlsoNeeded, setPostCashAlsoNeeded] = useState(false);  // #108
    // #143 step 4 — per-listing reach. 'local' is the default and stays the default.
    const [postReach, setPostReach] = useState<'local' | 'peers' | 'everywhere'>('local');
    const [postReachPeers, setPostReachPeers] = useState<string[]>([]);
    const [reachablePeerList, setReachablePeerList] = useState<{ peerId: string; callsign: string | null }[]>([]);
    // Who sees it: the post goes to exactly who the row shows (components/WhoSeesIt.tsx).
    const who = useWhoSeesIt(showNewPost, identity?.publicKey, groupDoor);
    const forEveryone = who.audience.scope === 'public';
    const [postPhotos, setPostPhotos] = useState<string[]>([]);
    // Each photo's focus, the part its card keeps (core photo-focus.ts): held by the photo itself, so it goes wherever that
    // photo goes in postPhotos (taken off, several picked at once, or the list put in whole by a saved draft).
    const photoFocus = usePhotoFocusList();
    const [postLat, setPostLat] = useState<number | null>(null);
    const [postLng, setPostLng] = useState<number | null>(null);
    const [pinDropMode, setPinDropMode] = useState(false);
    // Which button set the pin the form holds: lights that one of "My location" and "Drop a pin".
    const [pinSource, setPinSource] = useState<LocationSource>(null);
    useMapStatusBar(pinDropMode && showNewPost, theme === 'dark');
    const [posting, setPosting] = useState(false);
    const [validationErrors, setValidationErrors] = useState<Set<string>>(new Set());
    const [validationToast, setValidationToast] = useState('');
    const [showCategoryModal, setShowCategoryModal] = useState(false);
    const [showPricingModal, setShowPricingModal] = useState(false);
    const [showPricingGuideModal, setShowPricingGuideModal] = useState(false);
    const [pricingModalTab, setPricingModalTab] = useState<'guide' | 'tax'>('guide');
    // Keeps the field being typed in (and a growing Description's caret) above the keyboard with no scroll needed.
    const { scrollRef: scrollViewRef, scrollProps: keepCaretVisible, reveal } = useKeepCaretVisible();

    // #143 step 4 — which communities a listing could be aimed at. Fetched once; failure is silent and
    // leaves the list empty, which hides the reach chooser. That is the right failure: a member should not be
    // shown a partner they might not have, and 'local' is what they get, which is the safe answer anyway.
    useEffect(() => {
        let cancelled = false;
        getReachablePeers()
            .then(peers => { if (!cancelled) setReachablePeerList(peers); })
            .catch(() => {});
        return () => { cancelled = true; };
    }, []);

    /**
     * Take THIS copy out of the stack, wherever it sits. The stack's POP honours its `source` only when the action's
     * `target` is the stack's own key: a bare `navigation.goBack()` carries a source and no target (react-navigation adds
     * only the source), so the stack ignores it and pops the screen on top, which is not always this one (a third tap's
     * copy, a tool opened over a covered chooser). So the target is named here. `router.back()` pops the top as well.
     * Does nothing once the route is gone (the look door's dismissAll has taken it).
     */
    const removeThisCopy = () => {
        const stack = navigation.getState();
        if (!stack?.routes.some((r) => r.key === route.key)) return;
        navigation.dispatch({ ...StackActions.pop(1), source: route.key, target: stack.key });
    };

    /**
     * Back to the screen that opened this one. Once only. While this screen is the one showing it goes back. A chooser
     * closed on its way to the look door (NewPostTypeSheet) must not take the member back from there, and a copy that
     * is covered (a second tap's copy on top of it, a screen opened over it) takes itself out of the stack instead:
     * left in, it would draw nothing and still take every tap, a transparent full-window screen over the opener.
     */
    const left = useRef(false);
    /** Gone without `leave`: the navigator's own Back, or a swipe, took this screen. */
    const gone = useRef(false);
    useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
    /** The member has left this screen: after a wait, nothing here may ask them something, open over them or move them. */
    const hasLeft = () => left.current || gone.current;
    const leave = () => {
        if (left.current) return;
        left.current = true;
        if (!navigation.isFocused()) { removeThisCopy(); return; }
        if (router.canGoBack()) router.back();
        else router.replace('/(tabs)/map');
    };

    /**
     * The empty screen is the failure: a Modal this screen asked for (a poll, an event) that the platform refused
     * leaves nothing drawn and every tap swallowed. Each Modal reports `onShow` when it is up; one that has not
     * within MODAL_SHOW_GUARD_MS sends the member back to where they were.
     */
    const pollShown = useModalShowGuard(showNewPollModal, leave);
    const eventShown = useModalShowGuard(showNewEventModal, leave);
    /** True once the stack has finished presenting this screen: only then is a Modal asked for. */
    const presented = useScreenPresented(navigation);

    /**
     * The pin map opens on the community, as the map tab does (its fetchNodeLocation): the node's service area and its
     * circle. "Drop a pin" clears the pin first (enterPinDrop, as on the map), so there is no earlier pin to open on.
     */
    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const anchorUrl = await AsyncStorage.getItem('beanpool_anchor_url');
                if (!anchorUrl) return;
                const res = await fetch(`${anchorUrl}/api/node/config`);
                if (!res.ok) return;
                const config = await res.json();
                if (cancelled) return;
                if (config?.serviceRadius && typeof config.serviceRadius.lat === 'number' && typeof config.serviceRadius.lng === 'number') {
                    setNodeRadius(config.serviceRadius);
                    setPinMapRegion(r => ({ ...r, latitude: config.serviceRadius.lat, longitude: config.serviceRadius.lng }));
                }
            } catch { /* the pin map opens where it is */ }
        })();
        return () => { cancelled = true; };
    }, []);

    // --- New Post Functions ---
    /** The form emptied or refilled, counted: a photo picked before it, still being prepared, was for the post it held then. */
    const photosTurn = useRef(0);
    /** The form refilled: its new words come with their own audience. One that doesn't say is never read as Everyone's: the row asks. */
    const setPostAudience = (kept: unknown) => { photosTurn.current += 1; who.put(keptAudience(kept)); };
    const resetNewPost = () => {
        photosTurn.current += 1; who.fresh();
        setAlsoOnGlobal(false);
        setPostType('offer'); setPostCategory(''); setPostTags([]); setPostFreeTags([]); setPostTitle(''); setPostDescription('');
        setPostCredits(''); setPickedPriceType('fixed'); setPostItemCount(''); setPostItemLot(''); setItemRefusal(null); setPostRepeatable(false); setPostPhotos([]); photoFocus.resetFrom([]);
        setPostLat(null); setPostLng(null); setPinSource(null); setPinDropMode(false); setValidationErrors(new Set());
        setValidationToast(''); setPostReach('local'); setPostReachPeers([]); setPhotoHint('');
    };

    // ── Draft persistence + up-front profile-photo check ──
    // A post used to be lost if the user left the composer to fix something
    // (e.g. to add a required profile photo). The draft is now saved as they
    // type and restored next time they open the composer, scoped to the active
    // node so it never leaks between communities.
    const OFFER_DRAFT_KEY = 'beanpool_offer_draft';

    const draftHasContent = () =>
        !!(postTitle.trim() || postDescription.trim() || postCategory || postTags.length > 0 || postFreeTags.length > 0 || postPhotos.length > 0 || postLat != null);

    /** The form as it stands, as the draft keeps it. */
    const formNow = () => ({
        postType, postCategory, postTags, postFreeTags, postTitle, postDescription, postCredits,
        postPriceType: pickedPriceType, postItemCount, postItemLot, postRepeatable, postCashAlsoNeeded, postPhotos, postLat, postLng, ...(pinSource ? { postPinSource: pinSource } : {}),
        postReach, postReachPeers, postAudience: who.audience, ...(photoHint ? { postPhotoHint: photoHint } : {}),
    });

    const persistDraft = useCallback(async () => {
        try {
            const anchorUrl = await AsyncStorage.getItem('beanpool_anchor_url');
            const draft = { anchorUrl, ...formNow(), savedAt: Date.now() };
            await AsyncStorage.setItem(OFFER_DRAFT_KEY, JSON.stringify(draft));
        } catch { /* draft is best-effort */ }
    }, [postType, postCategory, postTags, postFreeTags, postTitle, postDescription, postCredits, pickedPriceType, postItemCount, postItemLot, postRepeatable, postCashAlsoNeeded, postPhotos, postLat, postLng, pinSource, postReach, postReachPeers, who.audience, photoHint]);

    const clearDraft = async () => { try { await AsyncStorage.removeItem(OFFER_DRAFT_KEY); } catch {} };

    const restoreDraft = (d: any) => {
        setPostAudience(d.postAudience);
        setPostType(d.postType === 'need' ? 'need' : 'offer');
        setPostCategory(d.postCategory || '');
        setPostTags(Array.isArray(d.postTags) ? d.postTags : []);
        setPostFreeTags(Array.isArray(d.postFreeTags) ? d.postFreeTags : []);
        setPostTitle(d.postTitle || '');
        setPostDescription(d.postDescription || '');
        setPostCredits(d.postCredits || '');
        setPickedPriceType(d.postPriceType || 'fixed');
        setPostItemCount(typeof d.postItemCount === 'string' ? d.postItemCount : '');
        setPostItemLot(typeof d.postItemLot === 'string' ? d.postItemLot : '');
        setPostRepeatable(!!d.postRepeatable);
        setPostCashAlsoNeeded(!!d.postCashAlsoNeeded);
        setPostPhotos(Array.isArray(d.postPhotos) ? d.postPhotos : []);
        setPostLat(typeof d.postLat === 'number' ? d.postLat : null);
        setPostLng(typeof d.postLng === 'number' ? d.postLng : null);
        setPinSource(d.postPinSource === 'mine' || d.postPinSource === 'pin' ? d.postPinSource : null);
        setPostReach(d.postReach === 'peers' || d.postReach === 'everywhere' ? d.postReach : 'local');
        setPostReachPeers(Array.isArray(d.postReachPeers) ? d.postReachPeers : []);
        setPhotoHint(typeof d.postPhotoHint === 'string' ? d.postPhotoHint : '');
    };

    // Posting requires a profile photo in THIS community (Profile S2, Marty 29 Oct:
    // the photo of a listing is that community's). A photo chosen elsewhere does not count.
    const hasUsableAvatar = async (): Promise<boolean> => {
        return identity ? sharedHasUsableAvatar(identity.publicKey) : false;
    };

    // Open the composer, but check the profile photo UP FRONT (so nobody
    // composes a whole offer only to be blocked at the end) and offer to resume
    // an unfinished draft.
    const openComposer = async (type?: 'offer' | 'need') => {
        // A name AND a photo are required before you can post — checked up front
        // (not after a whole draft) and routed to the setup wizard to fix.
        const nameOk = (identity?.callsign?.trim().length ?? 0) >= 2;
        // Where Beans are off (the global node) no photo is asked for (postFormRules). Opened by a `?newPost=` link before
        // this screen has the node's profile, the phone's saved copy decides (composerNeedsProfilePhoto).
        const readCachedProfile = async () => getCachedNodeProfile(await AsyncStorage.getItem('beanpool_anchor_url'));
        const avatarOk = !(await composerNeedsProfilePhoto(nodeFeatures, readCachedProfile)) || await hasUsableAvatar();
        // Cancelled on the chooser while this was read: nothing more to open, and nothing to ask.
        if (hasLeft()) return;
        if (!nameOk || !avatarOk) {
            const need = (!nameOk && !avatarOk) ? t("Your community likes to know who they're dealing with, so you need a name and a photo before you can post. It only takes a moment.")
                : !nameOk ? t("Your community likes to know who they're dealing with, so you need a name before you can post. It only takes a moment.")
                : t("Your community likes to know who they're dealing with, so you need a photo before you can post. It only takes a moment.");
            Alert.alert(
                t('Finish your profile first'),
                need,
                [
                    // Nothing opens here then, so the member goes back to where they were, or on to the wizard.
                    { text: t('Not now'), style: 'cancel', onPress: leave },
                    { text: t('Set up profile'), onPress: () => { left.current = true; router.replace('/profile-setup'); } },
                ]
            );
            return;
        }
        try {
            const raw = await AsyncStorage.getItem(OFFER_DRAFT_KEY);
            const anchorUrl = await AsyncStorage.getItem('beanpool_anchor_url');
            // A Need set aside at the Need door and not yet back in the form (§2.7): the form was closed, or the app shut,
            // while its Offer was being written (utils/need-aside.ts).
            const aside = await readNeedAside(anchorUrl);
            if (hasLeft()) return;
            const d = raw ? JSON.parse(raw) : null;
            const decision = d ? decideDraftOpen(d, anchorUrl) : 'start-fresh';
            if (decision === 'open-tool') {
                // An idea (or a tool) has just opened this form on its own post: that one first, and a Need set aside comes
                // back once it posts. A tool's Need never opens over a Need set aside (tools/doors.ts openNeedComposer says
                // so and stops), so the post opened here beside one is an Offer.
                if (aside) needAside.current = aside;
                restoreDraft(d);
                showForm();
                try {
                    await AsyncStorage.setItem(OFFER_DRAFT_KEY, JSON.stringify(clearDraftToolMarker(d)));
                } catch { /* clearing tool marker from storage is best-effort */ }
                return;
            }
            // With a Need set aside, the draft is the Offer the member was writing on the way to it (the idea's words and
            // their own photo, words and price): Continue brings that Offer back, and the Need waits on until it posts, as
            // an idea opened later does (the node refuses the Need until an Offer is posted). Only with no such Offer does
            // Continue bring the Need straight back, with its photos, their focus and its topic. Start fresh lets both go. Once the
            // node takes the Need by now (an Offer of theirs posted elsewhere, a group's form or the web, or Beans that cover it:
            // utils/need-aside.ts needAsideComesBack, the node's balance answer), it comes straight back too: the Offer was only
            // its way there. Read only when it decides something: never for a tool's draft (above), nor with no Offer to weigh.
            const offerFirst = !!aside && decision !== 'start-fresh' && d?.postType !== 'need'
                && !(await needAsideComesBack(aside, identity?.publicKey));
            // Up to 3 s (the node's balance answer): asked after the member left, Continue would lose the Need set aside.
            if (hasLeft()) return;
            if (aside || decision === 'ask-unfinished') {
                Alert.alert(
                    t('Unfinished post'),
                    t('You started a post earlier. Continue it, or start fresh?'),
                    [
                        { text: t('Cancel'), style: 'cancel', onPress: leave },
                        // Start fresh honours the type just chosen in the chooser; Continue keeps the
                        // draft's own type, because that is the post the member asked to go back to.
                        { text: t('Start fresh'), style: 'destructive', onPress: () => { clearDraft(); void dropNeedAside(); resetNewPost(); freshForm(type); showForm(); } },
                        { text: t('Continue'), onPress: () => {
                            if (aside && !offerFirst) putNeedBack(aside);
                            else {
                                // The Need (and the topic it was made from) waits aside; this Offer is never linked to a topic.
                                if (aside) needAside.current = aside;
                                needSeed.current = null;
                                restoreDraft(d);
                            }
                            showForm();
                        } },
                    ],
                    { cancelable: true, onDismiss: leave }
                );
                return;
            }
        } catch { /* fall through to a blank composer */ }
        freshForm(type);
        showForm();
    };

    /** Step two. The chooser stays drawn until this, so there is never a screen with neither (A29). */
    const showForm = () => { setShowNewPost(true); setShowChooser(false); };
    /** The form was reached through the chooser, so Back returns there. */
    const fromChooser = useRef(false);
    /** The form is waiting behind the chooser as it was: the next Offer or Need shows it again, asking nothing. */
    const formHeld = useRef(false);
    const picking = useRef(false);
    /** A row picked while this screen was still coming up, waiting for it: run by the `presented` effect below. */
    const whenPresented = useRef<(() => void) | null>(null);
    const pickKind = async (type: ComposePostType) => {
        if (picking.current) return;
        picking.current = true;
        try {
            // What a pick opens (a Modal, an alert) waits for the screen, as a link's does: iOS refuses one asked for before.
            if (!presented) {
                await new Promise<void>((resolve) => { whenPresented.current = resolve; });
                if (hasLeft()) return;
            }
            if (composeTargetFor(type) !== 'offer-need-form') { setShowChooser(false); await startCompose(type); return; }
            fromChooser.current = true;
            if (formHeld.current) { setPostType(type === 'need' ? 'need' : 'offer'); setItemRefusal(null); showForm(); return; }
            await startCompose(type);
        } finally {
            picking.current = false;
        }
    };
    const backToChooser = () => {
        Keyboard.dismiss();
        formHeld.current = true;
        setShowNewPost(false);
        setShowChooser(true);
    };
    const cancelPinDrop = () => { setPinDropMode(false); setPostLat(null); setPostLng(null); setPinSource(null); };
    // Android's Back: out of "Drop a pin" first, then from the form to the chooser it came from. Otherwise it is the stack's, and so
    // it is while a Post is sending: that Back leaves the screen, so what answers after it knows the member has gone (`hasLeft`).
    // The category tiles answer Back themselves (ScreenSheet), and the last to ask is asked first: the form's waits until they
    // close, or a Post refused while they are open would put it ahead of theirs.
    useInScreenBack(showNewPost && pinDropMode ? cancelPinDrop : showNewPost && fromChooser.current && !posting && !showCategoryModal ? backToChooser : null);

    /** A fresh form: the type asked for, with the topic's title and words when Make this a Need opened it. */
    const freshForm = (type?: 'offer' | 'need') => {
        if (type) setPostType(type);
        const seed = needSeed.current;
        if (seed) { setPostTitle(seed.title); setPostDescription(seed.words); }
    };

    /**
     * The pin the member has already dropped on the map, so it can carry into the next form they open.
     * Taken from the live composer state first, then from the saved draft — a pin dropped in a post that
     * was abandoned last session is still a place the member chose.
     */
    const resolveDroppedPin = async (): Promise<{ lat: number; lng: number } | null> => {
        if (postLat != null && postLng != null) return { lat: postLat, lng: postLng };
        try {
            const raw = await AsyncStorage.getItem(OFFER_DRAFT_KEY);
            const anchorUrl = await AsyncStorage.getItem('beanpool_anchor_url');
            if (!raw) return null;
            const d = JSON.parse(raw);
            if (d?.anchorUrl !== anchorUrl) return null;
            if (typeof d.postLat !== 'number' || typeof d.postLng !== 'number') return null;
            return { lat: d.postLat, lng: d.postLng };
        } catch {
            return null;
        }
    };

    /**
     * What the chooser's decision does — from the + or from a `?newPost=<type>` link. Offer and Need open
     * this screen's New Post sheet with the type preselected; Poll and Event open the very modals the
     * Market tab opens, so there is one form per type in the app rather than two.
     *
     * An already-dropped pin carries into Offer, Need and Event. A poll stays in the list and has no pin
     * (maintainer's decision, 2026-09-18), so it is offered here but inherits nothing.
     */
    const startCompose = async (type: ComposePostType) => {
        const target = composeTargetFor(type);
        // Learn's form is a stack screen: it takes this see-through screen's place, so Back returns to where the + was.
        if (target === 'knowledge-screen') { router.replace('/learn/new'); return; }
        if (target === 'poll-modal') {
            setShowNewPollModal(true);
            return;
        }
        if (target === 'event-modal') {
            setEventInitialPin(composeCarriesPin(type) ? await resolveDroppedPin() : null);
            if (hasLeft()) return;
            setShowNewEventModal(true);
            return;
        }
        // Offer and Need share the sheet, and its pin is postLat/postLng — the pin already carries.
        await openComposer(type === 'need' ? 'need' : 'offer');
    };

    // Auto-save the draft as the user edits (only while the composer is open and
    // there's something worth keeping).
    useEffect(() => {
        if (!showNewPost || !draftHasContent()) return;
        persistDraft();
    }, [showNewPost, persistDraft]);

    const useMyLocation = async () => {
        const { status: initStatus, canAskAgain } = await Location.getForegroundPermissionsAsync();
        if (hasLeft()) return;
        let status = initStatus;
        if (status !== 'granted') {
            if (canAskAgain) {
                const res = await Location.requestForegroundPermissionsAsync();
                status = res.status;
            } else {
                Alert.alert(t("Permission Denied"), t("Location permission was denied. Please enable it in your device settings to use your current location."), [
                    { text: t("Cancel"), style: "cancel" },
                    { text: t("Open Settings"), onPress: () => Linking.openSettings() }
                ]);
                return;
            }
        }
        if (status !== 'granted') return;
        // Also on a phone without Google Play services, where expo-location alone finds nothing (utils/device-position.ts).
        const here = await readDevicePosition(Location);
        if (hasLeft()) return;
        if (!here) { Alert.alert(t("Error"), t("Could not get your location. Try 'Drop a pin' instead.")); return; }
        const lat = Math.round(here.latitude * 10000) / 10000;
        const lng = Math.round(here.longitude * 10000) / 10000;
        setPostLat(lat); setPostLng(lng); setPinSource('mine'); setPinDropMode(false);
        setValidationErrors(prev => { const n = new Set(prev); n.delete('location'); return n; });
        mapRef.current?.animateToRegion({ latitude: lat, longitude: lng, latitudeDelta: 0.02, longitudeDelta: 0.01 }, 500);
    };

    const enterPinDrop = () => {
        Keyboard.dismiss();
        setPinDropMode(true); setPostLat(null); setPostLng(null); setPinSource(null);
        setValidationErrors(prev => { const n = new Set(prev); n.delete('location'); return n; });
    };

    const handleMapPress = (e: any) => {
        if (!pinDropMode) return;
        const { latitude, longitude } = e.nativeEvent.coordinate;
        const lat = Math.round(latitude * 10000) / 10000;
        const lng = Math.round(longitude * 10000) / 10000;
        setPostLat(lat); setPostLng(lng); setPinSource('pin');
        setValidationErrors(prev => { const n = new Set(prev); n.delete('location'); return n; });
    };

    /** Required fields just filled, by whichever route: their red marks go. */
    const filled = (...fields: string[]) => setValidationErrors(prev => { const n = new Set(prev); for (const f of fields) n.delete(f); return n; });

    const pickPhoto = async () => {
        if (postPhotos.length >= 5) return;
        // The shared sheet: Camera, Gallery, and Browse files on Android, closed by Back (utils/post-photo). Gallery and Browse
        // files pick up to the room left in one go, each photo handed over in the order picked.
        // The photos this pick added open Adjust by themselves, one after another (Marty, 28 Nov 2026).
        const turn = photosTurn.current;
        askForPostPhotos(5 - postPhotos.length, (photo) => {
            if (turn !== photosTurn.current) return false;
            setPostPhotos(prev => (prev.length < 5 ? [...prev, photo] : prev)); filled('photos');
        }, undefined, photoFocus.added);
    };

    const showPricingGuide = () => {
        setPricingModalTab('guide');
        setShowPricingModal(true);
    };

    const showTaxGuide = () => {
        setPricingModalTab('tax');
        setShowPricingModal(true);
    };

    /**
     * The unit button: the next unit in the list. Into Each from Total, the figure typed as the Total moves to "Or all of them
     * for" and the price for one is emptied and focused (§2.4: so "the lot, or ___ each" is how it feels). Each has no Repeatable.
     */
    const nextPostUnit = () => {
        const next = priceUnits[(priceUnits.indexOf(postPriceType as (typeof priceUnits)[number]) + 1) % priceUnits.length];
        if (next === 'each') {
            if (postPriceType === 'fixed') {
                const moved = carryTotalToEach({ price: postCredits, count: postItemCount, lot: postItemLot });
                if (moved.price !== postCredits) {
                    setPostCredits(moved.price);
                    setPostItemLot(moved.lot);
                    setTimeout(() => priceInputRef.current?.focus(), 60);
                }
            }
            setPostRepeatable(false);
        }
        setItemRefusal(null);
        setPickedPriceType(next);
    };

    const handleSubmit = async () => {
        Keyboard.dismiss();
        
        const errors = new Set<string>();
        if (!postTitle.trim()) errors.add('title');
        if (postFormPriceInvalid(postCredits, nodeFeatures)) errors.add('credits');
        // A price for each one: how many, and the optional price for all of them, held to the node's own rules (core per-item-form).
        const item = eachChosen ? perItemCreateFields({ price: postCredits, count: postItemCount, lot: postItemLot }) : null;
        setItemRefusal(item && !item.ok ? { field: item.refusal.field, text: item.refusal.text } : null);
        if (item && !item.ok) errors.add(item.refusal.field === 'lot' ? 'itemLot' : item.refusal.field === 'count' ? 'itemCount' : 'credits');
        if (!postDescription.trim()) errors.add('description');
        if (postLat == null || postLng == null) errors.add('location');
        if (!postCategory) errors.add('category');
        if (photoRequired && postPhotos.length < 1) errors.add('photos');
        setValidationErrors(errors);
        if (errors.size > 0) {
            if (button.missing) goToField(button.missing);
            // Only a refused count or price for all: its own sentence (it is under the box too, which may be off screen).
            setValidationToast(item && !item.ok && errors.size === 1 ? item.refusal.text : t('⚠️ Please complete all required fields'));
            setTimeout(() => setValidationToast(''), 3000);
            return;
        }

        // Who sees it is the form's last question: nothing goes until it has an answer.
        if (who.held) {
            goToField('audience');
            setValidationToast(t(AUDIENCE_WORDS.held));
            setTimeout(() => setValidationToast(''), 3000);
            return;
        }

        if (!identity) { Alert.alert(t("Auth"), t("You must be authenticated.")); return; }

        setPosting(true);
        try {
            const newId = Crypto.randomUUID();
            const made = await createPost({
                id: newId,
                type: postType,
                category: postCategory,
                title: postTitle.trim(),
                description: postDescription.trim(),
                price_c: postFormPrice_c(postCredits, nodeFeatures),
                price_type: postFormPriceType(postPriceType, nodeFeatures),
                ...(item && item.ok ? { unitsLeft: item.fields.unitsLeft, ...(item.fields.lot ? { lot: item.fields.lot } : {}) } : {}),
                repeatable: postRepeatable && !eachChosen ? 1 : 0,
                cash_also_needed: postCashAlsoNeeded ? 1 : 0,
                author_pubkey: identity.publicKey,
                lat: postLat,
                lng: postLng,
                photos: postPhotos.length > 0 ? JSON.stringify(postPhotos) : null,
                photoFocus: photoFocus.forPhotos(postPhotos),
                created_at: new Date().toISOString(),
                // #143 step 4 — per-listing reach (fallback to 'local' if 'peers' selected without chosen targets)
                // A group's post never leaves the community.
                reach: !forEveryone || (postReach === 'peers' && postReachPeers.length === 0) ? 'local' : postReach,
                ...(forEveryone && postReach === 'peers' && postReachPeers.length > 0 ? { reachPeers: postReachPeers } : {}),
                ...audienceSent(who.audience),
                ...(postTags.length > 0 ? { tags: postTags } : {}),
                ...(postFreeTags.length > 0 ? { freeTags: postFreeTags } : {}),
            });
            if (alsoOnGlobal && forEveryone && made?.post) void showEventOnGlobal(made.post, identity, takesQuestions).catch(() => {});
            clearDraft();
            // The Post that opened credit someone gave them (DESIGN-credit-unlock-offer-fable.md §2.8): the thank-you first,
            // then on as the form goes. Words only, no payout.
            const thanks = giftCard({ gift: null, opened: made?.giftOpened, community, me: identity.callsign ?? '', beans: showsBeans });
            const thank = (postId: string | null, then: () => void, overNeed = false) => {
                if (thanks?.kind === 'thanks') setGiftThanks({ card: thanks, postId, then, overNeed });
                else then();
            };
            // An Offer posted from the Need door's ideas (§2.7): back to the Need, as it was typed. First, before the topic's
            // branch: this Offer is never linked to the topic the Need was made from (the topic went aside with the Need).
            const aside = needAside.current;
            if (aside) {
                noteNotifyMoment(LISTING_MOMENT, { kind: 'listing' });
                // Closed while it was sending: the Offer stands, and the Need stays kept on the phone for the next time. Put
                // back now, it would be dropped from the phone and put into a form that has gone.
                if (hasLeft()) return;
                putNeedBack(aside);
                setPosting(false);
                // "See my Offer" opens the Offer just posted, by its id, over this form; Back from it is the Need again.
                thank(made?.post?.id ?? newId, () => {}, true);
                return;
            }
            // Only a Need is linked to the topic it was made from: the topic shows it as "Posted as a Need".
            const seed = postType === 'need' ? needSeed.current : null;
            if (seed) {
                // Made from a topic: linked to it (the listing stands whatever the answer), then back to the topic, read again.
                const refused = await linkPostedNeed(seed.topicId, made?.post?.id ?? newId);
                noteNeedLinked(seed.topicId);
                if (refused !== null) Alert.alert(t('Not linked'), refused ? twoParagraphs(t(LINK_WORDS.needNotLinked), refused) : t(LINK_WORDS.needNotLinked));
                resetNewPost();
                setShowNewPost(false);
                setPosting(false);
                // Back to the topic as every other way out of this screen goes (leave: a covered copy takes itself out instead).
                leave();
                return;
            }
            // Its named line, "Hear when someone answers." (slice N2a), is on Your deals, where the post lands.
            noteNotifyMoment(LISTING_MOMENT, { kind: 'listing' });
            // Closed while it was sending: posted, and the member stays where they went.
            if (hasLeft()) return;
            thank(made?.post?.id ?? newId, params.after === 'back'
                // Opened from the middle of something (the spending sheet on a listing, §2.7): back there.
                ? () => { resetNewPost(); setShowNewPost(false); setPosting(false); leave(); }
                : () => setTimeout(() => {
                    if (hasLeft()) return;
                    resetNewPost();
                    setShowNewPost(false);
                    setPosting(false);
                    // On to the member's deals, where the map's sheet sent them (by `/`, which Home passed on to the
                    // Market: map.tsx could not name the Market itself). This screen goes first, so Back from there is not
                    // the form again; the map reads its pins afresh when it shows (its useFocusEffect).
                    left.current = true;
                    openTab({ pathname: '/(tabs)/market', params: { tab: 'deals', dealsTab: 'active' } });
                }, 300));
        } catch (e: any) {
            console.error(e);
            setPosting(false);
            // Refused for a group they are no longer in, or one that closed: the list says so, and the row asks.
            if (!forEveryone) who.reload();
            // The Need door (§2.7): the node's refusal draws the gift's sheet (GIFT_WAITING, OFFER_FIRST), never "Error";
            // what was typed stays in the form. A member who closed the form meanwhile is only told why it did not post.
            const sheet = hasLeft() ? null : giftSpendSheet(e, community);
            if (sheet) { setDoorGift(e?.gift ?? null); setGiftSheet(sheet); return; }
            Alert.alert(e?.code === 'GIFT_WAITING' || e?.code === 'OFFER_FIRST' ? '' : t("Error"), e.message || t("Could not publish post."));
        }
    };

    /** The thank-you closed: Home's is the same one, so it is closed there too (Home stamps its `dismissed` key). */
    const closeThanks = (see: boolean) => {
        const open = giftThanks;
        setGiftThanks(null);
        DeviceEventEmitter.emit(GIFT_THANKED_EVENT, Date.now());
        if (!open) return;
        if (see && open.postId && open.overNeed) {
            // The Need stays in the form (and its draft) under the Offer's page, ready to post when they come back.
            router.push({ pathname: '/post/[id]', params: { id: open.postId } });
            return;
        }
        if (see && open.postId) {
            resetNewPost();
            setShowNewPost(false);
            setPosting(false);
            left.current = true;
            if (router.canDismiss()) router.dismissAll();
            router.push({ pathname: '/post/[id]', params: { id: open.postId } });
            return;
        }
        open.then();
    };

    /**
     * The Need door's ideas (§2.7): the Offer is made in this same form, filled from the idea (or blank for Something else),
     * with the Need set aside until the Offer posts. The pin stays: it is the member's place.
     */
    const offerHere = async (row: StarterRow | null) => {
        if (!needAside.current) {
            // The Need as it stands, with each photo's focus and the topic it was made from (the Offer is never linked to it),
            // kept on the phone before the form becomes the Offer: the autosave then writes the Offer to the draft key.
            const aside: NeedAside = { form: formNow(), focus: photoFocus.forPhotos(postPhotos), seed: needSeed.current ?? null };
            needAside.current = aside;
            needSeed.current = null;
            await keepNeedAside(aside);
        }
        // The idea's draft as its own door writes it (tools/doors.ts starterOfferDraft, loaded when asked, as Home loads it),
        // or a blank Offer for Something else.
        const draft = row ? (await import('../tools/doors')).starterOfferDraft(row.opening, null, Date.now()) : { postType: 'offer', postAudience: EVERYONE };
        restoreDraft({ ...draft, postLat, postLng, postPinSource: pinSource, postReach, postReachPeers });
        setItemRefusal(null); photoFocus.resetFrom([]); setValidationErrors(new Set());
        // The same form, now another post: from its top, never where the Need was left (its Post button, at the bottom),
        // which opened the Offer past its title and its empty photo (phone walk, 6 Dec 2026).
        scrollViewRef.current?.scrollTo({ y: 0, animated: false });
    };
    /** The Need set aside, back in the form as it was typed: its photos with the focus the member chose, and its topic. */
    const putNeedBack = (aside: NeedAside) => {
        needAside.current = null;
        void dropNeedAside();
        restoreDraft(aside.form);
        photoFocus.resetFrom(Array.isArray(aside.form.postPhotos) ? aside.form.postPhotos as string[] : [], { photoFocus: aside.focus });
        needSeed.current = aside.seed;
        setItemRefusal(null); setValidationErrors(new Set());
        scrollViewRef.current?.scrollTo({ y: 0, animated: false });
    };
    const ideas = useGiftIdeas({ gift: doorGift, beans: showsBeans, colors, me: identity?.publicKey, pick: (row) => { void offerHere(row); }, other: () => { void offerHere(null); },
        // Asked from the middle of writing a post: the chat opens over the form, which is kept for Back. Every other chat door on a sheet closes it (openPage).
        ask: (key) => { void chatWithGiver(identity?.publicKey, key, undefined, (href) => router.push(href)).catch(() => undefined); } });

    const fieldBorder = (field: string) => validationErrors.has(field) ? { borderColor: colors.feedback.danger.fg, borderWidth: 2, shadowColor: colors.feedback.danger.fg, shadowOpacity: 0.3, shadowRadius: 6 } : {};

    const { photoRequired } = postFormRules(nodeFeatures, postType);

    // The button names the first thing still missing, in the form's order (core postButton, the web's too); who sees it last.
    const button = postFormButton({
        posting, postType, category: postCategory, hasLocation: postLat != null, photoCount: postPhotos.length, photoRequired,
        priceText: postCredits, title: postTitle, description: postDescription, groupName: who.groupName,
    }, nodeFeatures);
    const shownButton = who.held && !button.disabled ? { ...button, label: t('Who can see this?'), disabled: true } : button;

    const openCategories = () => { Keyboard.dismiss(); setShowCategoryModal(true); };
    /** A tap on the button with something missing: there, and opened. The place has two buttons of its own, so only there. */
    const goToField = (field: PostField | 'audience') => {
        scrollViewRef.current?.scrollTo({ y: Math.max(0, (fieldTop.current[field] ?? 0) - 8), animated: true });
        if (field === 'title') titleInputRef.current?.focus();
        else if (field === 'category') openCategories();
        else if (field === 'description') descriptionInputRef.current?.focus();
        else if (field === 'photos') void pickPhoto();
        else if (field === 'price') priceInputRef.current?.focus();
    };

    // What the link asked for, once, as the screen opens (once even where effects run twice, so nothing is asked twice).
    // One listing screen at a time, for every door: a copy that opens straight over another (a second tap that came
    // before the first screen covered the window; expo-router's push always adds a route) goes at once and opens
    // nothing. The copy under it opened its chooser and stays the only one.
    const opened = useRef(false);
    /** This copy is the one that opens what the link asked for (not a second tap's copy, which went at once). */
    const isTheCopy = useRef(false);
    /** What the link asked for has been opened. */
    const asked = useRef(false);
    useEffect(() => {
        if (opened.current) return;
        opened.current = true;
        const routes = navigation.getState()?.routes ?? [];
        const at = routes.findIndex((r) => r.key === route.key);
        if (at > 0 && routes[at - 1].name === route.name) { left.current = true; removeThisCopy(); return; }
        isTheCopy.current = true;
        // The chooser is a view of this screen: drawn now, it fades in with it.
        if ((parseNewPostParam(params.newPost) ?? 'chooser') === 'chooser') { asked.current = true; setShowChooser(true); }
    }, []);

    // ...and anything else is asked for once the screen is up, not as it mounts: a Modal (a poll, an event) asked for while
    // this screen is still being presented is refused by iOS and never shown, which left this screen empty on top (see the
    // header). The form is a view in this screen, and the alerts before it are windows of their own, so they wait too. A
    // chooser row picked before then waits here as well (`whenPresented`).
    useEffect(() => {
        if (!presented) return;
        whenPresented.current?.();
        whenPresented.current = null;
        if (!isTheCopy.current || asked.current) return;
        asked.current = true;
        const wanted = parseNewPostParam(params.newPost);
        if (wanted && wanted !== 'chooser') void startCompose(wanted);
    }, [presented]);

    return (
        <View style={styles.container}>
            {/* The pin map: "Drop a pin" hides the form and shows the community's map to tap, with the pin as it lands. */}
            {pinDropMode && showNewPost && (HAS_MAPS_KEY ? (
                <MapView
                    key={mapSchemeKey(Platform.OS, theme === 'dark')}
                    ref={mapRef}
                    style={styles.map}
                    provider={PROVIDER_DEFAULT}
                    userInterfaceStyle={theme === 'dark' ? 'dark' : 'light'}
                    customMapStyle={theme === 'dark' ? darkMapStyle : undefined}
                    showsUserLocation={true}
                    showsMyLocationButton={false}
                    toolbarEnabled={false}
                    initialRegion={pinMapRegion}
                    onPress={handleMapPress}
                    onLongPress={handleMapPress}
                >
                    {nodeRadius && nodeRadius.radiusKm > 0 && (
                        <MapAreaRing area={nodeRadius} darkMap={theme === 'dark'} />
                    )}
                    {postLat != null && postLng != null && (
                        <Marker coordinate={{ latitude: postLat, longitude: postLng }} pinColor={postType === 'offer' ? palette.emerald500 : palette.orange600} />
                    )}
                </MapView>
            ) : (
                <View style={[styles.map, { justifyContent: 'center', alignItems: 'center', backgroundColor: colors.surface.subtle, padding: 24 }]}>
                    <Text style={{ marginTop: 12, color: colors.text.body, fontWeight: '700', textAlign: 'center' }}>{t('Google Maps is not configured')}</Text>
                    <Text style={{ marginTop: 4, color: colors.text.secondary, fontSize: 12, textAlign: 'center' }}>{t('API key is missing in build config.')}</Text>
                </View>
            ))}

            {/* Pin drop mode instruction */}
            {pinDropMode && showNewPost && postLat == null && (
                <View style={[styles.pinDropBanner, { top: insets.top + 16 }]}>
                    <Text style={styles.pinDropBannerText}>{t('📌 Tap the map to place your pin')}</Text>
                </View>
            )}

            {/* Dedicated Pin Drop Confirm/Cancel Footer */}
            {pinDropMode && showNewPost && (
                <SafeAreaView style={[styles.sheetWrapper, { bottom: 0, paddingBottom: 20 }]} pointerEvents="box-none">
                    <View style={[styles.sheet, { padding: 16, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: 120, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', elevation: 20 }]}>
                        <Pressable
                            accessibilityRole="button"
                            style={{ flex: 1, padding: 14, backgroundColor: colors.surface.subtle, borderRadius: 12, marginRight: 8, alignItems: 'center' }}
                            onPress={cancelPinDrop}
                        >
                            <Text style={{ color: colors.text.body, fontWeight: '700' }}>{t('Cancel')}</Text>
                        </Pressable>
                        <Pressable
                            accessibilityRole="button"
                            style={{ flex: 1, padding: 14, backgroundColor: postLat != null ? colors.brand.fill : colors.feedback.success.bg, borderRadius: 12, marginLeft: 8, alignItems: 'center' }}
                            disabled={postLat == null}
                            onPress={() => setPinDropMode(false)}
                        >
                            <Text style={{ color: postLat != null ? '#fff' : colors.text.muted, fontWeight: '800' }}>{postLat != null ? t('Confirm Pin ✓') : t('Confirm Pin')}</Text>
                        </Pressable>
                    </View>
                </SafeAreaView>
            )}

            {/* New Post Full-Screen Overlay */}
            {/* The sheet runs to the window's bottom edge, under the navigation bar (Android, drawn edge to edge) or the home
                indicator (iPhone), and keeps the sticky button above it with the bar's height as padding: without it the button
                sat ~36 px under Android 8's three-button bar, half its label hidden (phone walk, 6 Dec 2026). With the keyboard up
                that strip is behind the keyboard, whose height counts the bar on both platforms (react-native-keyboard-controller
                measures from the window's bottom when the app is edge to edge), so the lift is the keyboard less the strip:
                keyboardVerticalOffset={-insets.bottom}, and the button sits right on the keyboard as before. */}
            {showNewPost && !pinDropMode && (
                <KeyboardAvoidingView
                    style={[StyleSheet.absoluteFill, { zIndex: 500, justifyContent: 'flex-end', paddingTop: insets.top }]}
                    behavior="padding"
                    keyboardVerticalOffset={-insets.bottom}
                    importantForAccessibility={showCategoryModal ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={showCategoryModal}
                >
                    <View style={[styles.sheet, styles.composerSheet, { paddingBottom: 16 + insets.bottom }]}>
                        <View style={styles.sheetHandle} />

                        {/* Validation Toast */}
                        {validationToast !== '' && (
                            <View style={styles.toastBanner}>
                                <Text style={styles.toastText}>{validationToast}</Text>
                            </View>
                        )}

                        {/* Header */}
                        <View style={styles.sheetHeader}>
                            <Text style={styles.sheetTitle}>{t('New Post')}</Text>
                            <Pressable accessibilityRole="button" accessibilityLabel={t('Close')} onPress={() => { setShowNewPost(false); resetNewPost(); leave(); }} hitSlop={12}>
                                <Text style={styles.sheetClose}>✕</Text>
                            </Pressable>
                        </View>

                        {/* flexShrink so the form scrolls inside the sheet's 95% cap rather than the sheet
                            growing past it — the sheet sizes to content now that it is not flex:1. */}
                        <ScrollView ref={scrollViewRef} {...keepCaretVisible} style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={{ paddingBottom: 40 }}>
                            {/* Type Toggle — colours match map pins. The dot is drawn (components/DotMark.tsx): 🟢 and 🟠 are a box on Android 8. */}
                            <View style={styles.typeRow}>
                                <Pressable accessibilityRole="button" accessibilityState={{ selected: postType === 'offer' }} style={[styles.typeBtn, postType === 'offer' && styles.typeBtnOffer]} onPress={() => setPostType('offer')}>
                                    <Text style={[styles.typeBtnText, postType === 'offer' && styles.typeBtnTextActive]}><DotMark color={postType === 'offer' ? undefined : colors.market.offer.fg} /> {t('Offer')}</Text>
                                </Pressable>
                                <Pressable accessibilityRole="button" accessibilityState={{ selected: postType === 'need' }} style={[styles.typeBtn, postType === 'need' && styles.typeBtnNeed]} onPress={() => { setPostType('need'); setItemRefusal(null); }}>
                                    <Text style={[styles.typeBtnText, postType === 'need' && styles.typeBtnTextActive]}><DotMark color={postType === 'need' ? undefined : colors.market.need.fg} /> {t('Need')}</Text>
                                </Pressable>
                            </View>

                            {/* Title */}
                            <Text style={styles.sectionLabel} onLayout={placed('title')}>{upperCase(t('Title'))} <Text style={styles.requiredStar}>*</Text></Text>
                            <TextInput
                                ref={titleInputRef}
                                accessibilityLabel={t('Title')}
                                style={[styles.titleInputFull, fieldBorder('title')]}
                                placeholder={t('What do you need/offer?')}
                                placeholderTextColor={colors.text.muted}
                                value={postTitle}
                                onChangeText={v => { setPostTitle(v); setValidationErrors(prev => { const n = new Set(prev); n.delete('title'); return n; }); }}
                                maxLength={50}
                            />

                            {/* Category — unified modal picker, full-row tappable on both platforms */}
                            <Text style={styles.sectionLabel} onLayout={placed('category')}>{upperCase(t('Category'))} <Text style={styles.requiredStar}>*</Text></Text>
                            <Pressable accessibilityRole="button" style={[styles.pickerWrap, fieldBorder('category')]} onPress={openCategories}>
                                <Text style={[styles.pickerText, postCategory && styles.pickerTextActive]}>
                                    {postCategory ? t('{emoji} {label}', { emoji: categoryEmoji(postCategory), label: categoryLabel(postCategory) }) : t('Select a category...')}
                                </Text>
                                <Text style={styles.pickerArrow}>▼</Text>
                            </Pressable>

                            {/* Tags */}
                            <TagPicker
                                value={postTags}
                                onChange={setPostTags}
                                freeTags={postFreeTags}
                                onFreeTagsChange={setPostFreeTags}
                                category={postCategory}
                                title={postTitle}
                                description={postDescription}
                            />

                            {/* Description */}
                            <Text style={styles.sectionLabel} onLayout={placed('description')}>{upperCase(t('Description'))} <Text style={styles.requiredStar}>*</Text></Text>
                            <TextInput
                                ref={descriptionInputRef}
                                accessibilityLabel={t('Description')}
                                style={[styles.descriptionInput, fieldBorder('description')]}
                                placeholder={t('Describe what you need/offer...')}
                                placeholderTextColor={colors.text.muted}
                                value={postDescription}
                                onChangeText={v => { setPostDescription(v); setValidationErrors(prev => { const n = new Set(prev); n.delete('description'); return n; }); }}
                                multiline
                                textAlignVertical="top"
                            />

                            {/* Photos */}
                            <Text style={styles.sectionLabel} onLayout={placed('photos')}>{upperCase(t('Photos'))}{photoRequired ? <>{' '}<Text style={styles.requiredStar}>*</Text>{' '}<Text style={styles.sectionLabelHint}>{t('(min 1)')}</Text></> : null}</Text>
                            <View style={[styles.photosRow, fieldBorder('photos')]}>
                                {postPhotos.map((uri, i) => (
                                    uri && typeof uri === 'string' && uri.trim() !== '' && uri !== 'null' && uri !== 'undefined' ? (
                                        <View key={i} style={styles.photoThumb}>
                                            <Pressable accessibilityRole="button" accessibilityLabel={t('Choose what the card shows')} testID={`photo-adjust-${i}`} onPress={() => photoFocus.open(uri)}>
                                                <RNImage source={{ uri }} style={styles.photoImg} />
                                            </Pressable>
                                            <Pressable accessibilityRole="button" accessibilityLabel={t('Remove photo')} accessibilityHint={t('Removes this photo')} style={styles.photoRemove} onPress={() => { setPostPhotos(prev => prev.filter((_, j) => j !== i)); photoFocus.removed(); }}>
                                                <Text style={styles.photoRemoveText}>✕</Text>
                                            </Pressable>
                                        </View>
                                    ) : null
                                ))}
                                {postPhotos.length < 5 && (
                                    <Pressable accessibilityRole="button" accessibilityLabel={t('Add photo')} style={styles.photoAdd} onPress={() => { pickPhoto(); setValidationErrors(prev => { const n = new Set(prev); n.delete('photos'); return n; }); }}>
                                        <Text style={styles.photoAddIcon}>📷</Text>
                                    </Pressable>
                                )}
                            </View>
                            <Text style={styles.photoCount}>{upperCase(photoRequired ? t('{n}/5 photos', { n: postPhotos.length }) : t('{n}/5 photos (optional)', { n: postPhotos.length }))}</Text>
                            {/* Opened from an idea (D5): what a photo could show. The camera is asked for only at the 📷 tap. */}
                            {photoHint && postPhotos.length === 0 ? <Text style={styles.photoHint} testID="photo-hint">{photoHint}</Text> : null}
                            {postPhotos.length > 0 ? <Text style={styles.photoHint}>{t('Tap a photo to choose what its card shows.')}</Text> : null}
                            <PhotoFocusAdjust
                                visible={photoFocus.adjusting !== null}
                                uri={photoFocus.adjusting}
                                focus={photoFocus.at(photoFocus.adjusting)}
                                step={photoFocus.step}
                                onCancel={photoFocus.close}
                                onDone={photoFocus.done}
                                onSkip={photoFocus.skip}
                            />

                            {/* Location */}
                            <View onLayout={placed('location')}>
                                <ListingLocationRow
                                    hasLocation={postLat != null && postLng != null}
                                    pinDropActive={pinDropMode}
                                    source={pinSource}
                                    invalid={validationErrors.has('location')}
                                    onUseMyLocation={useMyLocation}
                                    onDropPin={enterPinDrop}
                                />
                            </View>

                            {/* Where there are no Beans, a note instead of the price section below. */}
                            {!showsBeans && (
                                <Text style={{ color: colors.text.secondary, fontSize: 13, lineHeight: 18, marginTop: 2, marginBottom: 10 }}>{t(LINES.noBeansEditNote)}</Text>
                            )}
                            {showsBeans && (<>
                            {/* Price */}
                            <Text style={styles.sectionLabel} onLayout={placed('price')}>{upperCase(eachChosen ? perItemLines.priceForOne() : t('Price'))} <Text style={styles.requiredStar}>*</Text></Text>
                            <View style={styles.priceInputRow}>
                                <TextInput
                                    ref={priceInputRef}
                                    accessibilityLabel={t('Price')}
                                    aria-label={eachChosen ? perItemLines.priceForOne() : undefined}
                                    style={[styles.creditsInputCompact, fieldBorder('credits')]}
                                    placeholder="0"
                                    placeholderTextColor={colors.text.muted}
                                    keyboardType="numeric"
                                    value={postCredits}
                                    onChangeText={v => { setPostCredits(v); setValidationErrors(prev => { const n = new Set(prev); n.delete('credits'); return n; }); }}
                                    maxLength={5}
                                />
                                <Pressable accessibilityRole="button" onPress={nextPostUnit} style={styles.priceTypeBtn}>
                                    <Text style={styles.priceTypeBtnText}>{(() => {
                                        const labels: Record<PriceUnit, string> = { fixed: t('Total', undefined, 'price unit'), hourly: t('/ Hr', undefined, 'price per hour'), daily: t('/ Dy', undefined, 'price per day'), weekly: t('/ Wk', undefined, 'price per week'), monthly: t('/ Mo', undefined, 'price per month'), yearly: t('/ Yr', undefined, 'price per year'), per_kg: t('/ kg', undefined, 'price per kilo'), each: perItemLines.unitEach() };
                                        return isPriceUnit(postPriceType) ? labels[postPriceType] : labels.fixed;
                                    })()}</Text>
                                </Pressable>
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityState={{ selected: postCredits === '0' }}
                                    style={[styles.freeChip, postCredits === '0' && styles.freeChipActive]}
                                    onPress={() => { setPostCredits('0'); setValidationErrors(prev => { const n = new Set(prev); n.delete('credits'); return n; }); }}
                                >
                                    <Text style={[styles.freeChipText, postCredits === '0' && styles.freeChipTextActive]}>{t('FREE')}</Text>
                                </Pressable>
                            </View>

                            {/* Each: how many, and the optional price for all of them, with their live line (core per-item-form) */}
                            {eachChosen && (
                                <PerItemFields
                                    text={{ price: postCredits, count: postItemCount, lot: postItemLot }}
                                    onCount={v => { setPostItemCount(v); setItemRefusal(null); }}
                                    onLot={v => { setPostItemLot(v); setItemRefusal(null); }}
                                    refusal={itemRefusal}
                                />
                            )}

                            <Pressable accessibilityRole="button" onPress={showPricingGuide} hitSlop={8} style={styles.pricingTipBanner}>
                                <Text style={styles.pricingTipBannerEmoji}>❓</Text>
                                <Text style={styles.pricingTipBannerText}>{t('Not sure what to charge? View the Community Pricing Guide')}</Text>
                            </Pressable>

                            <Pressable
                                accessibilityRole="button"
                                onPress={showTaxGuide}
                                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12, marginTop: -4, paddingRight: 10 }}
                            >
                                <Text style={{ color: colors.text.secondary, fontSize: 13.5, lineHeight: 19 }}>
                                    {(() => {
                                        // Each: what the seller receives for one, and for all of them (core per-item-form).
                                        const eachFee = eachChosen ? perItemFeeLine({ price: postCredits, count: postItemCount, lot: postItemLot }) : null;
                                        if (eachFee) return eachFee;
                                        // The price as typed, in whole hundredths (core parseHundredths); core takes the fee the node
                                        // does, truncated once, so what it says reaches the one paid is exact.
                                        const parsed = parseHundredths(postCredits);
                                        if (parsed.ok && parsed.value > 0) return postType === 'offer' ? youGetLine(parsed.value) : helperGetsLine(parsed.value);
                                        return marketFeeLine();
                                    })()}{' '}<Text style={{ color: colors.feedback.warning.fg, fontWeight: 'bold' }}>{t('Learn more ⓘ')}</Text>
                                    <Text style={{ color: colors.brand.primary, fontWeight: 'bold' }}> {t('(100% community owned)')}</Text>
                                </Text>
                            </Pressable>
                            </>)}

                            {/* Repeatable Toggle: not on Each, where the count takes its place (DESIGN-per-item-price-fable.md D4) */}
                            {!eachChosen && (
                            <Pressable accessibilityRole="button" accessibilityState={{ selected: postRepeatable }} style={styles.repeatableRow} onPress={() => setPostRepeatable(!postRepeatable)}>
                                <View style={[styles.checkbox, postRepeatable && styles.checkboxActive]}>
                                    {postRepeatable && <Text style={styles.checkboxTick}>✓</Text>}
                                </View>
                                <Text style={styles.repeatableText}>{t('🔁 Repeatable — keep listing active for ongoing bookings')}</Text>
                            </Pressable>
                            )}

                            {/* #108 Cash-also-needed toggle (shared with edit form). */}
                            <CashAlsoNeededField
                                checked={postCashAlsoNeeded}
                                onChange={setPostCashAlsoNeeded}
                                type={postType}
                            />

                            <View onLayout={placed('audience')}><WhoSeesItRow who={who} reveal={reveal} /></View>

                            <ShowOnGlobalTick enabled={forEveryone && nodeProfile?.profile === 'local' && postLat !== null && postLng !== null} checked={alsoOnGlobal} onChange={setAlsoOnGlobal} listing need={postType === 'need'} />
                            {alsoOnGlobal && <TakeQuestionsTick checked={takesQuestions} onChange={setTakesQuestions} />}

                            {/* #143 step 4 — how far this listing travels (shared with edit form); a group's stays here. */}
                            {forEveryone && (
                            <ListingReachField
                                reach={postReach}
                                onReachChange={setPostReach}
                                reachPeers={postReachPeers}
                                onReachPeersChange={setPostReachPeers}
                                peerList={reachablePeerList}
                            />
                            )}
                        </ScrollView>

                        {/* Sticky Submit */}
                        <Pressable
                            accessibilityRole="button"
                            style={[styles.submitBtn, shownButton.disabled ? styles.submitBtnDisabled : (postType === 'offer' ? styles.submitBtnOffer : styles.submitBtnNeed)]}
                            onPress={handleSubmit}
                            disabled={posting}
                        >
                            <Text style={[styles.submitBtnText, shownButton.disabled && styles.submitBtnTextDisabled]} testID="post-submit-words">{shownButton.label}</Text>
                        </Pressable>
                    </View>
                </KeyboardAvoidingView>
            )}

            {/* The category tiles, over the form: a view of this screen, so Android's bar keeps the look's colour. */}
            {showNewPost && showCategoryModal && (
                <ScreenSheet onClose={() => setShowCategoryModal(false)} closeLabel={t('Close category picker')} testID="category-tiles-sheet">
                    <Text style={styles.categorySheetTitle} accessibilityRole="header">{t('Select Category')}</Text>
                    <ScrollView style={{ flexShrink: 1 }} bounces={false}>
                        <CategoryTiles selected={postCategory} inset={20} onSelect={(id) => { setPostCategory(id); setShowCategoryModal(false); setValidationErrors(prev => { const n = new Set(prev); n.delete('category'); return n; }); }} />
                    </ScrollView>
                </ScreenSheet>
            )}

            <PricingInfoModal
                isOpen={showPricingModal}
                onClose={() => setShowPricingModal(false)}
                initialTab={pricingModalTab}
                onOpenFullCatalog={() => setShowPricingGuideModal(true)}
            />

            <PricingGuideModal
                isOpen={showPricingGuideModal}
                onClose={() => setShowPricingGuideModal(false)}
                onSelectOfferItem={(item, effectivePrice) => {
                    setPostType('offer');
                    setPostCategory(normalizeCategory(item.category));
                    setPostTitle(item.name);
                    setPostDescription(item.description);
                    setPostCredits(String(effectivePrice));
                    filled('category', 'title', 'description', 'credits');
                    setShowNewPost(true);
                }}
            />

            {/* Step one. A cancel leaves a moment on, so a close on its way to the look door is not taken for one. */}
            {showChooser && !showNewPost && (
                <NewPostChooser onPick={(type) => { void pickKind(type); }} onClose={() => { setShowChooser(false); setTimeout(leave, 0); }} />
            )}

            <NewPollModal
                visible={showNewPollModal}
                group={groupDoor}
                onShow={pollShown}
                onClose={() => { setShowNewPollModal(false); leave(); }}
            />

            <NewEventModal
                visible={showNewEventModal}
                group={groupDoor}
                onShow={eventShown}
                initialPin={eventInitialPin}
                onClose={() => { setShowNewEventModal(false); setEventInitialPin(null); leave(); }}
            />

            <GiftSpendSheetView sheet={giftSheet} colors={colors} onClose={() => setGiftSheet(null)} onPost={() => { setGiftSheet(null); ideas.open(); }} />
            {ideas.sheet}
            <GiftThanksSheetView card={giftThanks?.card ?? null} colors={colors} onSee={giftThanks?.postId ? () => closeThanks(true) : undefined} onDone={() => closeThanks(false)} />
        </View>
    );
}

const { height: SCREEN_HEIGHT } = Dimensions.get('window');
