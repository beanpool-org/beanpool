import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { MemberAvatar } from '../../components/MemberAvatar';
import { AddedYouLines } from '../../components/AddedYouLines';
import { FriendAddsRefusedLines } from '../../components/FriendAddsRefusedLines';
import { View, Text, StyleSheet, FlatList, Pressable, Image, ActivityIndicator, Platform, DeviceEventEmitter, Modal, Switch, useWindowDimensions } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { getDb, getFriendsLocal, addFriendLocal, createConversationApi } from '../../utils/db';
import { askRemoveFriend } from '../../components/friend-remove-ask';
import { useOpenDm } from '../../utils/open-dm';
import { getBlockedUsers, BLOCKLIST_UPDATED_EVENT } from '../../utils/blocklist';
import { wordsThatFit } from '../../utils/words-that-fit';
import { useIdentity } from '../IdentityContext';
import { buildSignedHeaders } from '../../utils/crypto';
import { makeOfflineTicket } from '../../utils/member-statements';
import { fetchMembership } from '../../utils/membership-probe';
import QRCode from 'react-native-qrcode-svg';
import { TextInput, ScrollView, Share, Keyboard } from 'react-native';
import { Alert } from '../../utils/keyboard-alert';
import { KeyboardAvoidingView, KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useTabRetapScrollTop } from '../../components/PageTitle';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';

import { router, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { normaliseInviteCode, redeemTargetUrl } from '../../utils/invite-parser';
import { palette } from '../../constants/colors';
import { useTheme, useStyles } from '../ThemeContext';
import { initialPeopleView, isPeopleView, type PeopleView } from '../../utils/talk-views';
import { useNodeProfile } from '../../utils/use-node-profile';
import { useShowcaseModeOnceKnown } from '../../utils/use-reader-features';
import { LocalCommunityMark, ExampleHeader } from '../../components/showcase/LocalCommunityMark';
import { sampleInvites, sampleInviteTree } from '../../components/showcase/sample-screens';
import { LOCAL_COMMUNITY_LINES, MEMBER_SORT_WORDS, personAccountSql, billsOn, formatDate, formatNumber, inviteBillAfter, inviteBillAnswerOf, inviteBillToSend, inviteRevokeWords, inviteShareText, isBusyAnswer, listWithInvite, BUSY_CODE, offersInviteAsk, shareAddress, t, tn, word, vouchPresets, type InviteBillAnswer, type InviteBillHeld, type InviteRowSource, type MemberSort, type WaitingVoucherRow, type WordKey } from '@beanpool/core';
import { fetchPeekCommunityName } from '../../utils/peek';
import { shareCommunityName } from '../../utils/invite-share-name';
import { Sentence } from '../../components/Sentence';
import { beansOn, invitesOn, membersByKey } from '../../utils/node-profile';
import { askMyVouching, rereadMyVouching, type MyVouching } from '../../utils/vouchers';
import { VouchPresetChoice } from '../../components/VouchPresetChoice';
import { InviteBillFold } from '../../components/InviteBillFold';
import { InviteNamesBoxes, useInviteNames, useRoleOnInvites } from '../../components/InviteNamesBoxes';
import { InviteMadeCard, PendingInvites } from '../../components/InviteRows';
import { useContactInviteNames } from '../../utils/use-contact-invite-names';
import { offersNamesBoxes, inviteNotMadeWords } from '../../utils/invite-names';
import {
    guestDoorButton, guestDoorText, guestDoorLabel, guestNoInvitesText, communityLinkMessage, invitesOffRefusal, bringSomeoneHereText, onlyAdminsInvite, mayInviteHere,
    mayMakeOfflineTicket, adminsOnlyText, adminsOnlyRefusal, pausedRefusal, offlineTicketRefusal, type InviteRole,
} from '../../utils/invite-entries';
import { isGlobalCommunity } from '../../utils/global-join-existing';
import { useGlobalEntry } from '../../utils/use-global-entry';
import { askNodeRole, persistNodeRole, readPersistedNodeRole, rememberNodeRole } from '../../utils/node-admin';
import { fetchJoinRequests } from '../../utils/knock-inbox';
import { joinAnotherCommunity, joinedNudge, PROTECT_REDIRECT, HOME_REDIRECT } from '../../utils/join-another-community';
import { joinedNudgeWords } from '../../utils/joined-nudge-words';
import { copiesAtFor } from '../../utils/copies-rule';
import { WantsToJoin } from '../../components/WantsToJoin';
import { AskAnAdmin, InviteAsksToAnswer } from '../../components/InviteAsks';
import { MyJoinRequests } from '../../components/MyJoinRequests';
import { communitySwitched } from '../../utils/community-switch';
import { whileCommunityMoves, writeCommunityAddress } from '../../utils/community-move-lock';
import { lookUpMembers, lookUpSpentKind, nearPath, searchPath } from '../../utils/members-lookup';
import { readNearbyAreaCopy } from '../../utils/nearby-area';
import { communityListEmpty, communityListNote, joinedWords, type CommunityListNote } from '../../utils/community-list-note';
import { failedTitle, signedRequestWords } from '../../components/signed-request-lines';
import { welcomeLineWords } from '../../components/welcome/welcome-lines';
import { DoorRuleLine } from '../../components/DoorRuleLine';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fetchVouchers, type VoucherSummaryRow, type VoucherSettings, type VoucherCandidates } from '../../utils/names-list';
import { VoucherCard } from '../../components/VoucherCard';
import { VouchersBlock } from '../../components/VouchersBlock';
import { MakeVoucherSheet } from '../../components/MakeVoucherSheet';
import { CreditList } from '../../components/CreditList';
import { useCreditGiver } from '../../utils/use-credit-giver';
import { CREDIT_FILTERS, type CreditFilter } from '../../utils/credit-view';
import { usePeopleVisitEnds } from '../../utils/people-visit';
import { useShowCredit } from '../../utils/use-show-credit';
import { useCommunityOnline, ONLINE_RETRY_MS } from '../../utils/use-community-online';
import { SWITCH_LABEL_MIN_SCALE, narrowForSwitch, switchLabel, switchLines } from '../../utils/switch-label';

type SubView = PeopleView;
type SortOption = MemberSort;

const MEMBER_ROW_HEIGHT = 66;
/** Community's search box: its text size and its padding each side, which its placeholder's room leaves out. */
const SEARCH_FONT_SP = 15;
const SEARCH_PADDING_DP = 12;
/** The lists' padding (styles.list). */
const LIST_PADDING_DP = 16;

/** People's three panes on its sub-nav: word() keys, shown through t(). */
const PANE_WORDS: Readonly<Record<'friends' | 'community', WordKey>> = {
    friends: word('👫 Friends'),
    community: word('🏘️ Community'),
};

/** The community list's sorts: their words are core's (MEMBER_SORT_WORDS, shown through t()), one set with the web's. */
const SORT_OPTIONS: ReadonlyArray<{ key: SortOption; icon: string; label: WordKey }> = [
    { key: 'newest', icon: 'clock-outline', label: MEMBER_SORT_WORDS.newest },
    { key: 'name', icon: 'sort-alphabetical-ascending', label: MEMBER_SORT_WORDS.name },
    { key: 'friends', icon: 'account-heart-outline', label: MEMBER_SORT_WORDS.friends },
    { key: 'trusted', icon: 'shield-star-outline', label: MEMBER_SORT_WORDS.trusted },
    { key: 'active', icon: 'lightning-bolt', label: MEMBER_SORT_WORDS.active },
];

/** A date in the member's language, as core writes dates ("3 Oct 2026"); nothing for one it can't read. */
function dateWords(iso: string | null | undefined, pattern: 'day-month' | 'day-month-year'): string {
    const d = iso ? new Date(iso) : null;
    return d && Number.isFinite(d.getTime()) ? formatDate(d, pattern) : '';
}

/**
 * A bill's own id (slice B3): 32 random hex digits, from the getRandomValues utils/crypto.ts makes sure this phone has. One per
 * exact bill (core inviteBillToSend), so a second tap after a lost answer is the same bill on the node, and an edit a new one.
 */
function newBillId(): string {
    return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export default function PeopleScreen() {
    const { theme, colors } = useTheme();
    // Mounted inside Talk, so a re-tap on Talk scrolls whichever list People is showing back to the top.
    const listRef = useRef<any>(null);
    useTabRetapScrollTop(listRef);
    
    const styles = useStyles(({ theme, colors }) => StyleSheet.create({
        safeArea: { flex: 1, backgroundColor: colors.surface.page },
        navRow: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 4, padding: 12, backgroundColor: colors.surface.card, borderBottomWidth: 1, borderBottomColor: colors.border.default },
        // Each pill starts from its own words and shares what is left (no flex: 1, which is equal thirds): English's
        // "🏘️ Community" is ~96 dp at 11 sp × 1.3, more than the ~94 dp a third of 320 dp gives it.
        pill: { flexGrow: 1, flexShrink: 1, paddingVertical: 10, paddingHorizontal: 2, alignItems: 'center', borderRadius: 12, marginHorizontal: 2 },
        pillActive: { backgroundColor: colors.surface.subtle, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 1, borderWidth: 1, borderColor: colors.border.default },
        // The name's box is the pill's whole width (stretch), not just its own words' measured width, so a fraction of a dp
        // between how Android measures the words and how it draws them comes out of the pill's spare room, never the words.
        pillText: { alignSelf: 'stretch', fontSize: 13, fontWeight: '600', color: colors.text.secondary },
        pillTextActive: { color: colors.text.body, fontWeight: '800' },
        
        emptyContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
        emptyEmoji: { fontSize: 56, marginBottom: 16 },
        emptyTitle: { fontSize: 18, fontWeight: 'bold', color: colors.text.heading, marginBottom: 8 },
        emptyDesc: { fontSize: 14, color: colors.text.secondary, textAlign: 'center', lineHeight: 20 },
        emptyLink: { minHeight: 44, justifyContent: 'center' as const },
        emptyLinkText: { textDecorationLine: 'underline' as const },

        list: { padding: LIST_PADDING_DP },
        // Community's top inside the member list: its padding undone (the infoBanner keeps its own 16 below).
        communityTopInList: { marginHorizontal: -LIST_PADDING_DP, marginTop: -LIST_PADDING_DP, marginBottom: LIST_PADDING_DP },
        infoBanner: { backgroundColor: theme === 'dark' ? colors.surface.subtle : palette.green50, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: theme === 'dark' ? colors.border.default : palette.green100, marginBottom: 16 },
        infoText: { color: theme === 'dark' ? colors.text.body : palette.green800, fontSize: 13, lineHeight: 18 },
        boldGreen: { fontWeight: 'bold', color: colors.brand.primary },

        card: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.surface.card, padding: 16, borderRadius: 16, marginBottom: 12, borderWidth: 1, borderColor: colors.border.default, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.02, shadowRadius: 4, elevation: 1 },
        cardHeader: { flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0 },
        avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface.subtle, alignItems: 'center', justifyContent: 'center', marginRight: 12, borderWidth: 1, borderColor: colors.border.default },
        avatarEmoji: { fontSize: 20 },
        textStack: { justifyContent: 'center', flex: 1, minWidth: 0 },
        callsign: { fontSize: 16, fontWeight: '700', color: colors.text.heading, flexShrink: 1 },
        dateText: { fontSize: 12, color: colors.text.muted, marginTop: 2, fontWeight: '500' },
        // The distance a member on demand reads (the near list): 4.5:1 on a card, light and dark.
        distanceText: { color: colors.text.secondary },
        addBtn: { backgroundColor: colors.brand.fill, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, flexShrink: 0, marginLeft: 8, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 2, elevation: 2 },
        addBtnText: { color: colors.text.inverse, fontWeight: 'bold', fontSize: 12 },

        searchWrap: { paddingHorizontal: 16, paddingTop: 16, backgroundColor: colors.surface.app },
        searchInput: { backgroundColor: colors.surface.card, borderWidth: 1, borderColor: colors.border.default, borderRadius: 12, padding: SEARCH_PADDING_DP, fontSize: SEARCH_FONT_SP, color: colors.text.heading, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 1 },
        // Wraps: five sorts with their icons in a longer language need more than 320dp at 1.3x text.
        sortRow: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 4, backgroundColor: colors.surface.app, gap: 6 },
        sortPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, backgroundColor: colors.surface.subtle, borderWidth: 1, borderColor: colors.border.default },
        sortPillActive: { backgroundColor: colors.brand.fill, borderColor: colors.brand.dark },
        sortPillText: { fontSize: 11, fontWeight: '600', color: colors.text.secondary },
        sortPillTextActive: { color: colors.text.inverse },

        creditSwitchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48, paddingHorizontal: 16, paddingTop: 8, backgroundColor: colors.surface.app },
        creditSwitchLabel: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text.heading },
        creditDoor: { minHeight: 48, justifyContent: 'center', paddingVertical: 8, marginBottom: 12 },
        creditDoorText: { fontSize: 14, fontWeight: '700', color: colors.brand.primary },
        sectionHeader: { fontSize: 20, fontWeight: '800', color: colors.text.heading, marginBottom: 6 },
        sectionDesc: { fontSize: 13, color: colors.text.secondary, marginBottom: 20, lineHeight: 18 },
        input: { backgroundColor: colors.surface.card, borderWidth: 1, borderColor: colors.border.strong, padding: 16, borderRadius: 12, fontSize: 15, fontWeight: '500', marginBottom: 16, color: colors.text.heading },
        btnGenerate: { backgroundColor: colors.brand.fill, padding: 16, borderRadius: 12, alignItems: 'center', marginBottom: 24, shadowColor: colors.brand.dark, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 6, elevation: 4 },
        btnGenerateText: { color: colors.text.inverse, fontSize: 15, fontWeight: 'bold' },

        pendingHeader: { fontSize: 12, fontWeight: '800', color: colors.text.muted, marginBottom: 12, letterSpacing: 1 },
        pendingCard: { backgroundColor: colors.surface.card, borderWidth: 1, borderColor: colors.border.default, borderRadius: 14, padding: 14, marginBottom: 10, flexDirection: 'row', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.03, shadowRadius: 3, elevation: 1 },
        pendingFor: { fontSize: 12, fontWeight: '700', color: colors.brand.primary, marginBottom: 4 },
        pendingCode: { fontSize: 13, fontFamily: 'monospace', color: colors.text.heading, fontWeight: '600' },
        btnCopySmall: { backgroundColor: colors.surface.subtle, borderWidth: 1, borderColor: colors.border.default, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, marginLeft: 12 },
        btnCopySmallText: { fontSize: 12, fontWeight: '600', color: colors.text.secondary },
        btnCopyQR: { backgroundColor: colors.surface.card, borderWidth: 1, borderColor: colors.border.strong, paddingVertical: 12, paddingHorizontal: 24, borderRadius: 10 },
        btnCopyQRText: { color: colors.text.body, fontSize: 14, fontWeight: '700' },


        // Friend-specific styles
        friendChip: { fontSize: 10, fontWeight: '800', color: colors.feedback.warning.fg, backgroundColor: theme === 'dark' ? colors.feedback.warning.bg : palette.amber50, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8, overflow: 'hidden', flexShrink: 0 },
        addBtnFriended: { backgroundColor: colors.surface.subtle, borderWidth: 1, borderColor: colors.border.strong, shadowOpacity: 0 },
        addBtnTextFriended: { color: colors.brand.primary },
        friendActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
        msgBtn: { backgroundColor: theme === 'dark' ? colors.surface.subtle : palette.green50, width: 48, height: 48, borderRadius: 12, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: theme === 'dark' ? colors.border.default : palette.green100 },
        msgBtnText: { fontSize: 18 },
        removeFriendBtn: { backgroundColor: theme === 'dark' ? colors.surface.subtle : palette.red50, width: 48, height: 48, borderRadius: 12, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: theme === 'dark' ? colors.border.default : palette.red200 },
        removeFriendBtnText: { fontSize: 16, color: colors.feedback.danger.fg, fontWeight: '700' },

        // Community virtualized row (fixed height)
        communityRow: {
            flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
            height: MEMBER_ROW_HEIGHT,
            paddingHorizontal: 16,
            borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.surface.subtle,
            backgroundColor: colors.surface.card,
        },
        peopleRow: {
            flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
            paddingVertical: 10,
            paddingHorizontal: 16,
            borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.surface.subtle,
            backgroundColor: colors.surface.card,
        },
        communityFriendDot: {
            position: 'absolute', bottom: -2, right: -2, width: 16, height: 16, borderRadius: 8,
            backgroundColor: colors.feedback.warning.solid, justifyContent: 'center', alignItems: 'center',
            borderWidth: 2, borderColor: colors.text.inverse,
        },
    }));

    const params = useLocalSearchParams<{ view?: string; from?: string; credit?: string; voucher?: string }>();
    const [view, setView] = useState<SubView>(initialPeopleView(params.view));
    const [keyboardHeight, setKeyboardHeight] = useState(0);
    // A notice ("someone asked to join": the push, or the app's own copy of it) opened this screen. Taken
    // from the route once and cleared from it, so it doesn't outlive this visit: it ends when the member picks another pill
    // or leaves the tab (WantsToJoin says "nobody is waiting" only for a visit a notice began).
    const [fromNotice, setFromNotice] = useState(params.from === 'notice');
    // Which notice tap this is. People is a tab and stays mounted, and so does Wants to join while Invites is the last view, so
    // it would show the list it read last time: "nobody is waiting" over an old, empty list while someone is. Each tap starts
    // Wants to join over (it is keyed on this), from a fresh read, with nothing kept from the visit before (an answer given there).
    const [noticeVisit, setNoticeVisit] = useState(0);

    useEffect(() => {
        if (isPeopleView(params.view)) setView(params.view);
    }, [params.view]);

    useEffect(() => {
        if (params.from !== 'notice') return;
        setFromNotice(true);
        setNoticeVisit(n => n + 1);
        router.setParams({ from: undefined });
    }, [params.from]);
    useFocusEffect(useCallback(() => () => setFromNotice(false), []));

    useEffect(() => {
        const sub = DeviceEventEmitter.addListener('set_people_view', (data) => {
            if (data && data.view && ['friends', 'community', 'invites'].includes(data.view)) {
                setView(data.view as SubView);
                router.setParams({ view: data.view });
            }
        });
        return () => sub.remove();
    }, []);

    useEffect(() => {
        const showSub = Keyboard.addListener('keyboardDidShow', (e) => setKeyboardHeight(e.endCoordinates.height));
        const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
        return () => { showSub.remove(); hideSub.remove(); };
    }, []);
    const [invites, setInvites] = useState<any[]>([]);
    const [tree, setTree] = useState<any[]>([]);
    const [generating, setGenerating] = useState(false);
    const [intendedFor, setIntendedFor] = useState('');
    const [newCode, setNewCode] = useState('');
    // What the invite just made is for and carries, for the card under Generate. The form folds behind "Make another invite" once
    // an invite is made, so a second code is a deliberate tap (Marty, 10 Nov: a plain invite was made beside the bound one).
    const [madeCard, setMadeCard] = useState<{ who: string | null; invite: InviteRowSource } | null>(null);
    const [makeAnother, setMakeAnother] = useState(false);
    // Pending is open with an invite bound to a names-list entry in it: the names list is opened to read that name.
    // Pending is open with a bound invite in it, and the Vouchers block has a waiting row: either reads a name from the list.
    const [pendingNeedsList, setNeedList] = useState(false);
    const [waitingNeedsList, setWaitingNeedsList] = useState(false);
    
    const [redeemCode, setRedeemCode] = useState('');
    const [redeemNodeUrl, setRedeemNodeUrl] = useState('');
    const [redeeming, setRedeeming] = useState(false);
    const [anchorUrl, setAnchorUrl] = useState('');
    // Show credit (slice C4): off at every visit. Whether to OFFER it is the node's fresh answer (useCreditGiver), never a
    // role the phone kept; the pane lives in memory only. `creditStart` is where a door opened it (Invites' "Give credit to
    // people already here", the bell's "A voucher asks for more"). This tab stays mounted, so a visit ends when the member
    // leaves it for another tab or the app goes to the background (utils/people-visit.ts): the switch goes off and the list
    // with the balances it held, and the start with them. A profile or the names list pushed on top is not a leave.
    const visitEnds = usePeopleVisitEnds();
    const credit = useShowCredit(view === 'community', visitEnds);
    const { on: creditOn, start: creditStart, open: openCredit, close: closeCredit } = credit;
    const [tierName, setTierName] = useState('');
    const [isGuest, setIsGuest] = useState(false);
    // Whether the community answers, for Invites (utils/use-community-online.ts): asked each time Invites is shown and the app
    // comes back to the front, a failed ask tried again before it says offline (Marty, 28 Nov: one slow answer greyed the
    // voucher box for the whole visit while the bean menu said Connected).
    const isOnline = useCommunityOnline(view === 'invites');
    const [vouchersData, setVouchersData] = useState<{ vouchers: VoucherSummaryRow[]; waiting?: WaitingVoucherRow[]; candidates?: VoucherCandidates; settings: VoucherSettings } | null>(null);
    // Whether the node said this member is on the credit committee (it answers GET /api/names/vouchers only for them; a 403 is
    // its no). Undefined while not heard, or when the ask failed: never read as a no.
    const [onCommittee, setOnCommittee] = useState<boolean | undefined>(undefined);
    const [selectedVoucherPubkey, setSelectedVoucherPubkey] = useState<string | null>(null);
    // "+ Make someone a voucher" (I5): the sheet of admins and confirmed names the node offers, over the block.
    const [makingVoucher, setMakingVoucher] = useState(false);
    // The sheet offers people confirmed on the names list: their names are read from the list too, as a waiting row's are.
    const needList = pendingNeedsList || waitingNeedsList || (makingVoucher && (vouchersData?.candidates?.confirmed?.length ?? 0) > 0);

    const [members, setMembers] = useState<any[]>([]);
    // The search the list on screen was read for, set with it; null until the first read lands. Only a list read for no
    // search is the node's members to count (review of #1899, NB-A).
    const [listedFor, setListedFor] = useState<string | null>(null);
    const { identity } = useIdentity();
    // Pending names an invite made from a contact by the name in the private contacts list on this phone (contacts C5).
    const [pendingNeedsContacts, setNeedContacts] = useState(false);
    const contactInviteNames = useContactInviteNames(identity, anchorUrl, pendingNeedsContacts);

    // Requests to join (design §3.3): members of a local community see "Wants to join (n)"; on the worldwide
    // community a member sees the communities they asked. The count also rides on the Invites pill.
    const nodeProfile = useNodeProfile();
    const isGlobalNode = nodeProfile?.profile === 'global';
    const takesKnocks = !isGlobalNode && nodeProfile?.features.knocks !== false;
    // Where the node takes no invites (the worldwide community: anyone joins with 12 words or a sign-in), nothing here makes one: no
    // code, QR or offline ticket, only the community's own link to share. Unknown (not heard yet, or an older node): as before.
    const makesInvites = invitesOn(nodeProfile?.features);
    // On a community that says `membersOnDemand` (the worldwide one) this phone holds only the people it has dealt with:
    // the list is the 50 nearest and a search, both asked of the node (utils/members-lookup.ts), and the cards held
    // offline. Anywhere else, the whole list from the copy as always.
    const membersOnDemand = membersByKey(nodeProfile?.features);
    const [listNote, setListNote] = useState<CommunityListNote | null>(null);
    const onDemandOpened = useRef(false);
    // Where the node previews invites (the showcase), how a local community grows, as the marker's line (design §1 row 8).
    // `undefined` until the phone's copy of the node's profile is read (a moment, no network): the member's own codes are
    // not asked for until then, and never where invites are previewed (the node takes none).
    const invitesMode = useShowcaseModeOnceKnown('invites');
    const invitesPreview = invitesMode === 'preview';
    const invitesModeNow = useRef(invitesMode);
    invitesModeNow.current = invitesMode;
    // A guest on a node that takes no invites has no code to enter: say so rather than offer a form every code fails.
    const guestNoInvites = isGuest && !makesInvites;
    // A guest of the global community joins it through its door, as the account on this phone (utils/global-join-existing.ts),
    // when the one rule says `join` (utils/global-entry.ts): the door open, and the global community itself not saying this
    // key is a member. Only there: the door is the global community's alone, so a phone anywhere else never asks it.
    const guestAtGlobal = guestNoInvites && isGlobalCommunity(anchorUrl);
    const globalEntry = useGlobalEntry(guestAtGlobal);
    const guestDoor = guestAtGlobal && globalEntry === 'join';
    // Still waiting on the global community (no answer yet, or none at all), and not closed: a connection fault is a real cause.
    const guestAtGlobalWaiting = guestAtGlobal && (globalEntry === 'checking' || globalEntry === 'unreachable');
    // Where only its admins invite (features.door, the community's choice), a member who is no owner or admin there makes
    // none. Their role is the node's answer (GET /api/node-admin/me), asked only there; not heard yet (or offline) counts
    // as before, and the node refuses a member's invite itself (adminsOnlyRefusal). A role, never a tier.
    const doorAdminsOnly = onlyAdminsInvite(nodeProfile?.features);
    const [inviteRole, setInviteRole] = useState<InviteRole | undefined>(undefined);
    useEffect(() => {
        setInviteRole(undefined);
        if (!doorAdminsOnly || !identity || !anchorUrl || isGuest) return;
        let alive = true;
        askNodeRole(anchorUrl, identity).then(async r => {
            if (r) {
                // Heard: remember it (header cache and phone storage) for the next time there is no signal.
                rememberNodeRole(anchorUrl, identity.publicKey, r);
                void persistNodeRole(anchorUrl, identity.publicKey, r.role);
                if (alive) setInviteRole(r.role);
                return;
            }
            // No answer (offline): the last role this node gave for this key, so an owner or admin can still make a ticket.
            const last = await readPersistedNodeRole(anchorUrl, identity.publicKey);
            if (alive && last !== undefined) setInviteRole(last);
        });
        return () => { alive = false; };
    }, [doorAdminsOnly, identity, anchorUrl, isGuest, view]);
    const mayInvite = mayInviteHere(nodeProfile?.features, inviteRole);
    // The bill fold (slice B3): only where this community takes bills, and never in the sample community.
    const billsShown = !invitesPreview && billsOn(nodeProfile?.features);
    const [myVouching, setMyVouching] = useState<MyVouching | null>(null);
    const [vouchPreset, setVouchPreset] = useState<number | null>(null);
    // A bill with the invite (DESIGN-getting-paid-fable.md §4.5, slice B3): the fold's two boxes, and the id of the bill last
    // sent (core inviteBillToSend): the same bill again keeps it, so a second tap after a lost answer is the same bill on the
    // node; an edit to either box makes a new one. Dropped once an invite is made, or when the node says it is spent.
    const [billOpen, setBillOpen] = useState(false);
    const [billWhatFor, setBillWhatFor] = useState('');
    const [billBeans, setBillBeans] = useState('');
    const billHeld = useRef<InviteBillHeld | null>(null);
    const clearBill = () => { setBillOpen(false); setBillWhatFor(''); setBillBeans(''); billHeld.current = null; };
    useEffect(() => {
        if (!anchorUrl || !identity || isGuest) return;
        let alive = true;
        askMyVouching(anchorUrl, identity).then(mv => {
            if (alive) setMyVouching(mv);
        }).catch(() => {});
        return () => { alive = false; };
    }, [anchorUrl, identity?.publicKey, isGuest, view]);
    // Owners and admins of a local community: "Add them to the names list" and "Make them a voucher" under the presets
    // (DESIGN-invites-and-names-list-amend3-fable.md §1, phone first). The committee is whoever the node answers
    // GET /api/names/vouchers for (onCommittee, read on Invites); the stepper starts at the community's default budget.
    // The role: the one above where only admins invite; elsewhere asked for this alone, on Invites only (useRoleOnInvites).
    const openDoorRole = useRoleOnInvites({ anchorUrl, identity: identity ?? null, ask: !doorAdminsOnly && makesInvites && !invitesPreview && !isGuest && view === 'invites' });
    const inviteNames = useInviteNames({
        anchorUrl, identity: identity ?? null, online: isOnline,
        offered: !invitesPreview && makesInvites && mayInvite && !isGuest && offersNamesBoxes(doorAdminsOnly ? inviteRole : openDoorRole, nodeProfile?.profile),
        here: view === 'invites',
        committee: onCommittee, voucherBudget: vouchersData?.settings?.voucherBudget, needList,
    });
    // The fold is drawn where bills are on and the names box isn't ticked; a bill goes only while it is drawn and open.
    const billFoldShown = billsShown && !(inviteNames.offered && inviteNames.namesTicked);
    const [knockCount, setKnockCount] = useState(0);
    const profileKnown = nodeProfile !== null;
    // Show credit (slice C4): offered only where Beans are on, to someone the NODE just said gives credit (owner or admin by
    // its role answer, voucher by its budget answer; both asked again each time Community or Invites is shown). A moderator
    // or a plain member gets 'no' and this phone never asks for a credit answer.
    const creditPossible = !isGuest && !isGlobalNode && beansOn(nodeProfile?.features) && (view === 'community' || view === 'invites');
    const giver = useCreditGiver(anchorUrl, identity, creditPossible, view);
    const showsCredit = giver === 'giver' && creditPossible;
    useEffect(() => {
        // A bell row ("A voucher asks for more") lands here on the Vouchers chip, with Show credit on.
        if (!params.credit) return;
        const filter = (CREDIT_FILTERS as readonly string[]).includes(params.credit) ? (params.credit as CreditFilter) : 'all';
        setView('community');
        openCredit({ filter, voucher: typeof params.voucher === 'string' ? params.voucher : undefined });
        router.setParams({ credit: undefined, voucher: undefined });
    }, [params.credit, params.voucher]);
    const openCreditProfile = useCallback((p: { memberPubkey: string; callsign: string }) => {
        router.push({ pathname: '/public-profile', params: { publicKey: p.memberPubkey, callsign: p.callsign || t('Unknown') } });
    }, []);
    useEffect(() => {
        // The tab stays mounted across a switch of community: a count read on the last one must not ride along.
        if (!identity || !anchorUrl || !profileKnown || !takesKnocks || isGuest) { setKnockCount(0); return; }
        let alive = true;
        fetchJoinRequests(anchorUrl, identity).then(r => { if (alive) setKnockCount(r.ok ? r.total : 0); });
        return () => { alive = false; };
    }, [identity, anchorUrl, profileKnown, takesKnocks, isGuest]);

    const [searchQuery, setSearchQuery] = useState('');
    // The search box's room for its placeholder, and the member list's header height (its rows' places count it).
    const [searchRoom, setSearchRoom] = useState(0);
    const [memberHeaderHeight, setMemberHeaderHeight] = useState(0);
    const { fontScale, width: windowWidth } = useWindowDimensions();
    const narrow = narrowForSwitch(windowWidth, fontScale);
    const [sortOption, setSortOption] = useState<SortOption>('newest');

    const [friends, setFriends] = useState<any[]>([]);
    const [friendPubkeys, setFriendPubkeys] = useState<Set<string>>(new Set());
    const [friendsLoading, setFriendsLoading] = useState(false);
    // A Friends or Community row's 💬 asks for one chat at a time: the ask can take 12 s, and a second tap would open a
    // second copy of the chat over the first. utils/open-dm: a spinner on the row, and a failure said in plain words.
    const { openingKey: openingDmKey, openDm } = useOpenDm();

    useEffect(() => {
        if (view === 'friends') {
            loadFriends();
        } else {
            loadFriends(true); // background load to keep "+ Add" / "✓ Added" indicators fresh
        }

        // Reset and reload when switching back to community view
        if (view === 'community') {
            setSearchQuery('');
            loadMembers('', sortOption);
            // On a community that says `membersOnDemand` the list is a read of the node: made here, not again by the
            // debounced effect's run 400 ms later for the same empty search.
            onDemandOpened.current = membersOnDemand;
        }
    }, [view]);

    // The committee read gets the same tries as the online check (ONLINE_RETRY_MS): a phone just woken fails this read and the
    // first health ask together, the health retry answers, and without these tries "Make them a voucher" stayed greyed for the
    // visit (#3403 review). Only an unanswered read (status 0) or a server error is tried again, never a 403 (not on the
    // committee). A newer read, or leaving Invites, ends the older one's tries (vouchersTurn).
    const vouchersTurn = useRef(0);
    const reloadVouchers = useCallback(async (url?: string) => {
        const u = url || anchorUrl;
        if (!u || !identity) return;
        const turn = ++vouchersTurn.current;
        for (let i = 0; ; i++) {
            const res = await fetchVouchers(u, identity);
            if (turn !== vouchersTurn.current) return;
            const again = !res.ok && (res.status === 0 || res.status >= 500) && i < ONLINE_RETRY_MS.length;
            if (!again) {
                if (res.ok) setVouchersData(res.value);
                else setVouchersData(null);
                setOnCommittee(res.ok ? true : res.status === 403 ? false : undefined);
                return;
            }
            await new Promise(resolve => setTimeout(resolve, ONLINE_RETRY_MS[i]));
            if (turn !== vouchersTurn.current) return;
        }
    }, [anchorUrl, identity]);

    useEffect(() => {
        if (view !== 'invites') {
            vouchersTurn.current++;
            setVouchersData(null);
            setOnCommittee(undefined);
        }
    }, [view]);
    useEffect(() => () => { vouchersTurn.current++; }, []);

    useFocusEffect(
        useCallback(() => {
            if (view === 'community' && listNote === 'noArea') {
                loadMembers('', sortOption);
            } else if (view === 'invites') {
                void reloadVouchers();
            }
        }, [view, listNote, sortOption, membersOnDemand, reloadVouchers])
    );
    // The connection back on Invites (it said offline, then the community answered): the committee's answer, unheard while
    // offline, is asked again, so "Make them a voucher" isn't left greyed for the rest of the visit.
    const wasOnline = useRef(isOnline);
    useEffect(() => {
        const back = isOnline && !wasOnline.current;
        wasOnline.current = isOnline;
        if (back && view === 'invites') void reloadVouchers();
    }, [isOnline, view, reloadVouchers]);

    useEffect(() => {
        AsyncStorage.getItem('beanpool_anchor_url').then(async val => {
            if (val) {
                setAnchorUrl(val);
                if (identity?.publicKey) {
                    try {
                        // Signed by the key (utils/membership-probe.ts): the community answers only its own key.
                        const res = await fetchMembership(val, identity);
                        if (res.ok) {
                            const data = await res.json();
                            setIsGuest(!data.isMember);
                        }
                    } catch (e) {
                        console.warn('Failed to probe guest state in people.tsx', e);
                    }
                }
            }
        }).catch(() => {});
        // Load tier data for invite gating
        if (identity?.publicKey) {
            AsyncStorage.getItem(`bp_tier_${identity.publicKey}`).then(cached => {
                if (cached) {
                    const parsed = JSON.parse(cached);
                    setTierName(parsed.tier?.name ?? '');
                }
            }).catch(() => {});
        }
    }, [view]);

    useEffect(() => {
        if (view === 'invites') {
            if (invitesPreview) {
                setInvites(sampleInvites());
                setTree(sampleInviteTree());
            } else if (invitesMode !== undefined) {
                loadOfflineInvites();
            }
        }
    }, [view, invitesMode, invitesPreview, identity?.publicKey]);

    useEffect(() => {
        const sub = DeviceEventEmitter.addListener('sync_data_updated', () => {
            if (view === 'community') {
                // On a community that says `membersOnDemand` the list is a read of the node, not of the synced copy: a
                // sync (each listing pushed, each card refreshed) never asks it again, or the app alone would spend the
                // member's day of nearest reads and then tell an online member to connect (#1939 review N1).
                if (!membersOnDemand) loadMembers(searchQuery, sortOption);
            } else if (view === 'friends') {
                loadFriends(true); // background refresh — silent, no spinner toggle
            }
        });
        return () => sub.remove();
    }, [view, searchQuery, membersOnDemand]);

    // `background` refreshes (triggered by sync_data_updated) must NOT toggle the loading
    // spinner — syncs fire on every WebSocket broadcast, so flipping friendsLoading on each
    // one swaps the whole list for a spinner and back, which reads as constant flicker. Only
    // the foreground load (entering the tab) shows the spinner.
    const loadFriends = async (background = false) => {
        if (!identity?.publicKey) return;
        if (!background) setFriendsLoading(true);
        try {
            const result = await getFriendsLocal(identity.publicKey);
            setFriends(result);
            setFriendPubkeys(new Set(result.map((f: any) => f.publicKey)));
        } catch (e) {
            console.error('[People] Failed to load friends:', e);
        } finally {
            if (!background) setFriendsLoading(false);
        }
    };

    const loadOfflineInvites = async () => {
        if (!identity?.publicKey) return;
        try {
            const stored = await AsyncStorage.getItem(`bp_offline_invites_${identity.publicKey}`);
            let localInvites = [];
            if (stored) {
                localInvites = JSON.parse(stored);
                setInvites(localInvites);
            }

            const activeAnchorUrl = await AsyncStorage.getItem('beanpool_anchor_url');
            if (activeAnchorUrl) {
                const res = await fetch(`${activeAnchorUrl}/api/invite/mine/${identity.publicKey}`);
                // An answer that lands after a switch to preview is dropped.
                if (invitesModeNow.current === 'preview') return;
                if (res.ok) {
                    const data = await res.json();
                    if (data && data.invites) {
                        // Read again: an offline ticket made while the community answered is kept, never written over by the list from before.
                        localInvites = JSON.parse((await AsyncStorage.getItem(`bp_offline_invites_${identity.publicKey}`)) ?? '[]');
                        const serverInvites = data.invites;
                        // ⚡ Bolt: Pre-compute server invites Map and updated codes Set for O(1) lookups
                        const serverInvitesMap = new Map<string, any>(
                            serverInvites.map((si: any) => [si.code.toLowerCase(), si])
                        );
                        // The node's row is the truth for a code it knows: used or not, and what the code is for and carries. A code
                        // the node made and no longer holds was revoked (by an owner, or on another device: I2) or pruned: it goes.
                        // An offline ticket (BP-…) is this phone's until someone joins with it, so it stays.
                        const updatedInvites = localInvites.flatMap((localInv: any) => {
                            const match = serverInvitesMap.get(localInv.code.toLowerCase());
                            if (match) return [{ ...localInv, ...match }];
                            return String(localInv.code).startsWith('BP-') ? [localInv] : [];
                        });

                        const updatedCodes = new Set<string>(
                            updatedInvites.map((li: any) => li.code.toLowerCase())
                        );

                        serverInvites.forEach((si: any) => {
                            if (!updatedCodes.has(si.code.toLowerCase())) updatedInvites.push({ ...si });
                        });

                        setInvites(updatedInvites);
                        await AsyncStorage.setItem(`bp_offline_invites_${identity.publicKey}`, JSON.stringify(updatedInvites));
                    }
                }
            }
        } catch (e) {
            console.warn('[People] Failed to sync invites from server:', e);
        }
    };

    /**
     * Generate with "Add them to the names list" ticked (amend3 §2): the entry sealed here and added, then the invite bound to it
     * (or to the entry already on the list, `existingEntryId`), carrying the vouch and the voucher budget chosen. The name never
     * goes in the invite's "for" line, which the node keeps in plain text. Where the entry stands but the invite failed, that
     * is said, and the list is the way on.
     */
    const makeNamesInvite = async (chosenVouch: number | null, existingEntryId?: string) => {
        if (!identity) return;
        // Read before the boxes start again: who it is for and the budget it promises, for the card.
        const forName = existingEntryId ? inviteNames.entryNames.get(existingEntryId) ?? null : inviteNames.name.trim() || null;
        const chosenLevel = inviteNames.voucherTicked && inviteNames.voucherWhy === null ? inviteNames.level : null;
        const r = await inviteNames.make(chosenVouch, existingEntryId);
        if (r.kind === 'entry_not_saved') {
            Alert.alert(t('Not added to the names list'), r.message);
            return;
        }
        if (r.kind === 'invite_not_made') {
            Alert.alert(t('Invite not made'), inviteNotMadeWords(r), r.entryIsNew
                ? [{ text: t('OK') }, { text: t('Open the names list'), onPress: () => router.push('/names-list') }]
                : [{ text: t('OK') }]);
            return;
        }
        if (r.offline) {
            Alert.alert(t('Offline Mode'), t('You are currently offline. A temporary cryptographic offline invite ticket (valid for 30 days) will be generated instead.'), [{ text: t('OK') }]);
        }
        setNewCode(r.code);
        setIntendedFor('');
        setVouchPreset(null);
        // An offline ticket never carries a vouch or a budget; it is bound to the entry, so it confirms them all the same.
        const inviteObj: InviteRowSource & { createdBy: string } = {
            code: r.code,
            createdBy: identity.publicKey,
            createdAt: new Date().toISOString(),
            namesEntryId: r.entryId,
            vouchAmount: chosenVouch !== null && !r.offline ? chosenVouch : null,
            voucherLevel: chosenLevel !== null && !r.offline ? chosenLevel : null,
        };
        setMadeCard({ who: forName, invite: inviteObj });
        setMakeAnother(false);
        const updated = listWithInvite(invites, inviteObj);
        setInvites(updated);
        await AsyncStorage.setItem(`bp_offline_invites_${identity.publicKey}`, JSON.stringify(updated));
        inviteNames.reset();
        if (chosenVouch !== null && anchorUrl) void rereadMyVouching(anchorUrl, identity, setMyVouching);
    };

    /** The duplicate warning's "Invite that entry": the invite bound to the entry already on the list, nothing added. */
    const inviteExistingEntry = async (entryId: string) => {
        if (!identity || invitesPreview || generating) return;
        setGenerating(true);
        try {
            await makeNamesInvite(myVouching?.voucher ? vouchPreset : null, entryId);
        } catch (e: any) {
            Alert.alert(t('Error'), e?.message || t('Failed to generate ticket'));
        } finally {
            setGenerating(false);
        }
    };

    const handleGenerate = async () => {
        if (!identity || invitesPreview) return;
        // The fold read first, as the member sees it: closed or not drawn (the names box ticked), no bill goes and none is
        // refused, whatever its boxes still hold. Open, a bill that can't be sent makes no invite; one that can goes with the id
        // of that exact bill (a retry of it keeps the id; an edit makes a new one).
        const billAsked = inviteBillToSend({ open: billFoldShown && billOpen, whatFor: billWhatFor, beans: billBeans }, billHeld.current, newBillId);
        if (billAsked.error) {
            Alert.alert(t('Could not add the bill'), billAsked.error);
            return;
        }
        billHeld.current = billAsked.held;
        const bill = billAsked.bill;
        // With a bill, no invite back: the node's refusal in its words, or, when nobody knows whether it was made, never "not
        // made" (core inviteBillAfter). The same bill again finds out. No offline ticket either way: it would carry no bill.
        const billNotMade = (answer: InviteBillAnswer) => {
            const after = inviteBillAfter(billHeld.current, answer);
            billHeld.current = after.held;
            Alert.alert(after.title, after.words);
        };
        setGenerating(true);
        const chosenVouch = myVouching?.voucher ? vouchPreset : null;
        try {
            if (inviteNames.offered && inviteNames.namesTicked) {
                await makeNamesInvite(chosenVouch);
                return;
            }
            // First attempt Online generation via API
            try {
                const apiPayload = {
                    publicKey: identity.publicKey,
                    intendedFor: intendedFor || undefined,
                    ...(chosenVouch !== null ? { vouchAmount: chosenVouch } : {}),
                    ...(bill ? { bill } : {}),
                };
                const apiPayloadStr = JSON.stringify(apiPayload);
                const generateUrl = `${anchorUrl}/api/invite/generate`;
                const headers = await buildSignedHeaders('POST', generateUrl, apiPayloadStr, identity.privateKey, identity.publicKey);

                const res = await fetch(generateUrl, {
                    method: 'POST',
                    headers,
                    body: apiPayloadStr
                });
                
                if (res.ok) {
                    const data = await res.json();
                    if (data.success && data.invite) {
                        const code = data.invite.code;
                        setNewCode(code);
                        setIntendedFor('');
                        setVouchPreset(null);
                        // With a bill, the answer may be the invite an earlier try made (a retry of the same bill), so its
                        // note and vouch are the node's, not what the panel holds now.
                        const madeFor: string = bill ? (typeof data.invite.intendedFor === 'string' ? data.invite.intendedFor : '') : intendedFor;
                        const madeVouch: number | null = bill ? (typeof data.invite.vouchAmount === 'number' ? data.invite.vouchAmount : null) : chosenVouch;

                        const inviteObj: InviteRowSource & { createdBy: string } = {
                            code,
                            createdBy: identity.publicKey,
                            // The node's: a retry's answer is the invite made the first time, and its days run from then.
                            createdAt: typeof data.invite.createdAt === 'string' ? data.invite.createdAt : new Date().toISOString(),
                            intendedFor: madeFor || undefined,
                            ...(madeVouch !== null ? { vouchAmount: madeVouch } : {}),
                            ...(data.invite.bill ? { bill: { whatFor: data.invite.bill.whatFor, amount_c: data.invite.bill.amount_c } } : {}),
                        };
                        clearBill();
                        setMadeCard({ who: madeFor.trim() || null, invite: inviteObj });
                        setMakeAnother(false);

                        // Once, by its code: a retry answered with an invite Pending already holds (re-read from the node
                        // after a lost answer) replaces its row, never a second copy (core listWithInvite).
                        const updated = listWithInvite(invites, inviteObj);
                        setInvites(updated);
                        await AsyncStorage.setItem(`bp_offline_invites_${identity.publicKey}`, JSON.stringify(updated));
                        setGenerating(false);
                        if (anchorUrl && identity) {
                            void rereadMyVouching(anchorUrl, identity, setMyVouching);
                        }
                        return;
                    }
                } else {
                    // The node takes no invites (this phone's copy of its profile was older than the switch): say so, and
                    // make no offline ticket, which it would refuse just the same. Only the invites' own `feature_off`: a
                    // bill's (`bills`, switched off after this phone read the node) is the bill's refusal below.
                    const body = await res.json().catch(() => null);
                    const refusal = invitesOffRefusal(res.status, body, nodeProfile?.features);
                    if (refusal) {
                        Alert.alert(t('No invites here'), refusal);
                        return;
                    }
                    // Only admins invite here (this phone hadn't heard it yet, or the member's role changed): the node's
                    // words, and no offline ticket, which it would refuse at the join.
                    const adminsOnly = adminsOnlyRefusal(res.status, body);
                    if (adminsOnly) {
                        setInviteRole(null);
                        if (identity) void persistNodeRole(anchorUrl, identity.publicKey, null);
                        Alert.alert(t('Only admins invite here'), adminsOnly);
                        return;
                    }
                    // This member's account is paused: the node's words, and no offline ticket, which it would refuse at
                    // the join until the pause ends. The phone is online, so it never says it is offline.
                    const paused = pausedRefusal(res.status, body);
                    if (paused) {
                        Alert.alert(t('No invites for now'), paused);
                        return;
                    }
                    // A refused vouch shows the node's sentence and makes no ticket:
                    const serverMsg = typeof body?.error === 'string' && body.error ? body.error : typeof body?.message === 'string' && body.message ? body.message : null;
                    // A refusal the node words (or a busy network's 429, which never reached it) is shown as it said it; any
                    // other answer (a 5xx, a page that isn't the node's) may have made it (core inviteBillAnswerOf).
                    const answer = inviteBillAnswerOf(res.status, serverMsg, isBusyAnswer(res.status, body) ? BUSY_CODE : body?.code, body === null, body?.feature);
                    // With a bill, no ticket either way.
                    if (bill) {
                        billNotMade(answer);
                        return;
                    }
                    if (chosenVouch !== null && serverMsg) {
                        Alert.alert(t('Could not vouch'), serverMsg);
                        return;
                    }
                    if (chosenVouch !== null) {
                        Alert.alert(t('Could not vouch'), t(vouchPresets.noOfflineVouch));
                        return;
                    }
                    // Refused (a limit, a door, a switch): its own words, and no offline ticket, which the node would refuse
                    // at the join or which would get round the limit it just named. The phone is online: never "offline".
                    if (answer.kind === 'refused') {
                        Alert.alert(t('Invite not made'), answer.words);
                        return;
                    }
                }
            } catch (err) {
                console.log('Online invite generation failed. Falling back to offline ticket...', err);
                // The answer was lost: the node may have made it.
                if (bill) {
                    billNotMade({ kind: 'lost' });
                    return;
                }
                if (chosenVouch !== null) {
                    Alert.alert(t('Offline'), t(vouchPresets.noOfflineVouch));
                    return;
                }
            }
            // An answer with no invite in it: nobody knows whether it was made. An offline ticket never carries a bill (§4.5),
            // and the fold keeps what was typed.
            if (bill) {
                billNotMade({ kind: 'lost' });
                return;
            }

            // Where only admins invite, a ticket only from a member the node has said is one (invite-entries.ts).
            if (!mayMakeOfflineTicket(nodeProfile?.features, inviteRole)) {
                const refusal = offlineTicketRefusal(inviteRole);
                Alert.alert(refusal.title, refusal.text);
                return;
            }

            // Offline Fallback
            Alert.alert(
                t('Offline Mode'),
                t('You are currently offline. A temporary cryptographic offline invite ticket (valid for 30 days) will be generated instead.'),
                [{ text: t('OK') }]
            );

            // Request binding: the ticket names this community's host and joins only here (member-statements.ts);
            // the old unbound form only for a node older than that.
            const ticketFor = intendedFor || undefined;
            const code = await makeOfflineTicket(anchorUrl, identity.publicKey, identity.privateKey, { intendedFor: ticketFor });
            setNewCode(code);
            setIntendedFor('');

            const inviteObj: InviteRowSource & { createdBy: string } = {
                code,
                createdBy: identity.publicKey,
                createdAt: new Date().toISOString(),
                intendedFor: ticketFor
            };
            setMadeCard({ who: ticketFor?.trim() || null, invite: inviteObj });
            setMakeAnother(false);
            
            const updated = listWithInvite(invites, inviteObj);
            setInvites(updated);
            await AsyncStorage.setItem(`bp_offline_invites_${identity.publicKey}`, JSON.stringify(updated));
        } catch (e: any) {
            Alert.alert(t('Error'), e.message || t('Failed to generate ticket'));
        } finally {
            setGenerating(false);
        }
    };

    /**
     * Revoke one of this member's invites on the community (invites-vouching I2: DELETE /api/invite/:code, signed). Gone, it
     * leaves Pending and the made card, and a vouch it held is back in the budget. A `no_invite` means the community holds no
     * such unused code of theirs any more (lapsed and pruned): it goes from this phone too. Anything else says so and keeps it.
     */
    const revokeMyInvite = async (inv: InviteRowSource): Promise<boolean> => {
        if (!identity || invitesPreview || !anchorUrl) return false;
        try {
            // Signed here: the phone's fetch signs only GETs on its own (utils/node-request-signing.ts), and the node refuses an
            // unsigned revoke (401).
            const url = `${anchorUrl}/api/invite/${encodeURIComponent(inv.code)}`;
            const headers = await buildSignedHeaders('DELETE', url, '', identity.privateKey, identity.publicKey);
            const res = await fetch(url, { method: 'DELETE', headers });
            if (!res.ok) {
                const body = await res.json().catch(() => null);
                // Only the node's own `no_invite` means it is gone: a node older than Revoke answers 404 too, with no code.
                if (body?.code !== 'no_invite') {
                    Alert.alert(t('Not revoked'), typeof body?.error === 'string' && body.error ? body.error : inviteRevokeWords.failed());
                    return false;
                }
            }
        } catch {
            Alert.alert(t('Not revoked'), inviteRevokeWords.failed());
            return false;
        }
        const key = inv.code.toLowerCase();
        const updated = invites.filter((i: any) => String(i.code).toLowerCase() !== key);
        setInvites(updated);
        if (newCode && newCode.toLowerCase() === key) {
            setNewCode('');
            setMadeCard(null);
        }
        await AsyncStorage.setItem(`bp_offline_invites_${identity.publicKey}`, JSON.stringify(updated)).catch(() => {});
        if (inv.vouchAmount) void rereadMyVouching(anchorUrl, identity, setMyVouching);
        return true;
    };

    const shareInvite = async (codeToShare: string) => {
        if (invitesPreview) return;
        const magicLink = `${anchorUrl}/?invite=${codeToShare}`;

        // One message, whole, in the member's language: the person they invite most likely reads it too. Plain words for a
        // friend (no "node", no "URL"; front doors S10, core inviteShareText), naming the community as its card does.
        // The card is waited for two seconds at most (utils/invite-share-name.ts): offline, the address names the community.
        // Text only: a QR picture shared alone left the link, the code and the address behind (Marty, 10 Nov); the QR stays
        // on the screen for someone standing next to you to scan.
        const address = shareAddress(anchorUrl);
        const name = await shareCommunityName(address, () => fetchPeekCommunityName(anchorUrl));
        // An invite carrying a bill says so in one sentence, with no amount (slice B3).
        const carriesBill = invites.some((i) => i.code.toLowerCase() === codeToShare.toLowerCase() && !!i.bill);
        const message = inviteShareText({ name, link: magicLink, code: codeToShare, address, billFrom: carriesBill ? identity?.callsign : null });

        await Share.share({ message });
    };

    // A node with no invites: its plain address, which opens its front door. No code rides along.
    const shareCommunityLink = () => {
        if (anchorUrl) Share.share({ message: communityLinkMessage(anchorUrl) }).catch(() => {});
    };

    // The community the typed invite joins (handleRedeem's target): none before a code is typed, and not this community
    // for a member, whose invite there only says "Already a Member". A guest here completes registration here. An invite
    // naming an address that isn't plain throws, and handleRedeem refuses it: no sentence for it either.
    const redeemTarget = (() => {
        if (!redeemCode.trim()) return null;
        try { return redeemTargetUrl(redeemCode.trim(), redeemNodeUrl, anchorUrl); } catch { return null; }
    })();
    const redeemRuleUrl = redeemTarget && (isGuest || redeemTarget !== anchorUrl) ? redeemTarget : null;

    const handleRedeem = async () => {
        const rawInvite = redeemCode.trim();
        if (!rawInvite) return;
        setRedeeming(true);
        try {
            // The invite's own address, else the one typed beside it (a bare public IP gets https://), else this community.
            const targetNodeUrl = redeemTargetUrl(rawInvite, redeemNodeUrl, anchorUrl);

            if (targetNodeUrl === anchorUrl) {
                let isMember = false;
                try {
                    // Signed by the key (utils/membership-probe.ts): the community answers only its own key.
                    const res = await fetchMembership(targetNodeUrl, identity ?? '');
                    if (res.ok) {
                        const data = await res.json();
                        isMember = !!data.isMember;
                    }
                } catch (e) {
                    console.warn('Membership check failed, assuming Guest', e);
                }

                if (isMember) {
                    Alert.alert(t('Already a Member'), t('You are already a member of this community node.'));
                    setRedeeming(false);
                    return;
                }

                // If they are in Guest Mode on the active node, redeem directly without database swap!
                const parsedCode = normaliseInviteCode(rawInvite);
                const { redeemInvite } = await import('../../utils/db');
                await redeemInvite(parsedCode, identity?.callsign || 'Unknown', identity);

                // Registered — no longer a guest here, so let the watcher resume treating a
                // 'stranger' result on this node as the real error it is.
                try {
                    const { clearGuestNode } = await import('../../utils/nodes');
                    const current = await AsyncStorage.getItem('beanpool_anchor_url');
                    if (current) await clearGuestNode(current);
                } catch {}

                const { requestSync } = await import('../../services/pillar-sync');
                requestSync().catch(console.error);

                Alert.alert(t('Success'), t('Invite redeemed! You have successfully registered as a member on this community.'));
                setIsGuest(false);
                setRedeemCode('');
                setRedeemNodeUrl('');
                router.replace('/');
                setRedeeming(false);
                return;
            }

            const parsedCode = normaliseInviteCode(rawInvite);
            if (!identity) throw new Error(t('No identity to register'));

            // The same path an approved request to join takes (utils/join-another-community.ts): switch to the
            // community, redeem there, and go back to this one if the redeem fails.
            const joined = await joinAnotherCommunity({ targetUrl: targetNodeUrl, code: parsedCode, identity, returnUrl: anchorUrl || null });
            setRedeemCode('');
            setRedeemNodeUrl('');
            // Joined a new community → run the profile wizard for THIS node so the member picks a name that's
            // unique here (callsigns are per-node) and confirms their photo, then home or, in a build without a key
            // vault, if they choose, to protect their account here too: there sign-in recovery is kept by each
            // community (design §3.6). With a vault, a linked sign-in already covers this community.
            // In the member's language (utils/joined-nudge-words: join-another-community.ts handles the key, off the words layer).
            const nudge = joinedNudgeWords(joinedNudge(joined.name, await copiesAtFor(joined.url)), joined.name);
            Alert.alert(nudge.title, nudge.body, [
                { text: nudge.later, onPress: () => router.replace({ pathname: '/profile-setup', params: { redirect: HOME_REDIRECT } }) },
                // Only where each community keeps its own sign-in copy (a build without a key vault).
                ...(nudge.protect
                    ? [{ text: nudge.protect, onPress: () => router.replace({ pathname: '/profile-setup', params: { redirect: PROTECT_REDIRECT } }) }]
                    : []),
            ], { cancelable: false });
        } catch (e: any) {
            // A lost answer's line says they may have joined: its title says no answer, never "Redemption Failed" (failedTitle).
            const line = welcomeLineWords(e.message);
            Alert.alert(failedTitle(line, t('Redemption Failed')), line);
        } finally {
            setRedeeming(false);
        }
    };

    const handleTroubleWipe = () => {
        Alert.alert(
            t('Wipe Connection?'),
            t('This will permanently delete the local database and transaction cache for this community. Your key will be preserved, and you will be routed back to the welcome screen to register with a new invite link.'),
            [
                { text: t('Cancel'), style: 'cancel' },
                {
                    text: t('Wipe & Restart'),
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            const activeUrl = anchorUrl;
                            const { forgetCommunityPush } = await import('../../utils/account-leaves-phone');
                            await forgetCommunityPush(identity, activeUrl ?? '', async () => {
                                const { clearDB } = await import('../../utils/db');
                                const { forgetSyncCursors } = await import('../../services/pillar-sync');
                                // A member move (utils/community-move-lock.ts): the copy cleared and the address taken off, in one move.
                                await whileCommunityMoves(async (held) => {
                                    await clearDB();
                                    // Its cursors go with the copy (a held posts read among them), so the rejoin reads it whole.
                                    await forgetSyncCursors();
                                    await writeCommunityAddress(held, null);
                                });
                                // No community on the phone: the update screen's block comes down (utils/community-switch.ts).
                                communitySwitched();

                                if (activeUrl) {
                                    const { removeSavedNode } = await import('../../utils/nodes');
                                    await removeSavedNode(activeUrl);
                                }
                            });

                            setIsGuest(false);
                            router.replace('/welcome');
                        } catch (err: any) {
                            Alert.alert(t('Wipe Failed'), err.message);
                        }
                    }
                }
            ]
        );
    };


    // Listen for blocklist changes to auto-refresh member list
    useEffect(() => {
        const sub = DeviceEventEmitter.addListener(BLOCKLIST_UPDATED_EVENT, () => {
            // On demand the list is the node's answer: a block takes the person out of it here, never asks the node
            // again (each search and "near you" counts against the member's day where anyone can join).
            if (membersOnDemand) {
                getBlockedUsers().then(blocked => setMembers(prev => prev.filter(m => !blocked.includes(m.public_key)))).catch(() => {});
                return;
            }
            loadMembers(searchQuery, sortOption);
        });
        return () => sub.remove();
    }, [searchQuery, sortOption, membersOnDemand]);

    // Debounced Search Effect
    useEffect(() => {
        if (view !== 'community') return;
        if (onDemandOpened.current && membersOnDemand && searchQuery.trim() === '') {
            onDemandOpened.current = false;
            return;
        }
        onDemandOpened.current = false;
        const timeout = setTimeout(() => {
            loadMembers(searchQuery, sortOption);
        }, 400);
        return () => clearTimeout(timeout);
    }, [searchQuery, sortOption, membersOnDemand]);

    /** The list asked of the node on a community that says `membersOnDemand`; false when it couldn't be (offline). */
    const loadMembersOnDemand = async (query: string): Promise<boolean> => {
        const typed = query.trim();
        let rows: any[] | null;
        let note: CommunityListNote;
        if (typed !== '') {
            const path = searchPath(typed);
            // One letter asks the node nothing: the cards held, searched as always.
            if (!path) return false;
            rows = await lookUpMembers(path);
            note = 'search';
        } else {
            const copy = await readNearbyAreaCopy(anchorUrl || await AsyncStorage.getItem('beanpool_anchor_url'), identity?.publicKey);
            if (!copy?.area) {
                rows = [];
                note = 'noArea';
            } else {
                rows = await lookUpMembers(nearPath(copy.area));
                note = 'near';
            }
        }
        if (rows === null) return false;
        const blocked = await getBlockedUsers();
        setMembers(rows.filter(m => !blocked.includes(m.public_key)));
        setListedFor(typed);
        setListNote(note);
        return true;
    };

    const loadMembers = async (query = '', sort: SortOption = 'newest') => {
        try {
            if (membersOnDemand) {
                if (await loadMembersOnDemand(query)) return;
                // One letter asked the node nothing: the cards held, but not "Connect" to a phone that is online.
                const spent = lookUpSpentKind();
                setListNote(query.trim() !== '' && searchPath(query) === null ? 'short' : spent === 'near' ? 'spentNear' : spent === 'search' ? 'spent' : 'held');
            } else {
                setListNote(null);
            }
            const database = await getDb();
            
            // People only, by the node's one rule (core personAccountSql, sweep A8): never an escrow or project wallet, nor the
            // system account. The phone's copy holds no treasury column: the node's directory never sends one.
            let sql = `SELECT * FROM members WHERE ${personAccountSql('public_key', null)}`;
            const params: any[] = [];
            
            if (query.trim()) {
                sql += ' AND (callsign LIKE ? OR public_key LIKE ?)';
                const likeTerm = `%${query.trim()}%`;
                params.push(likeTerm, likeTerm);
            }
            
            // Apply SQL sort (Friends First is handled client-side below)
            switch (sort) {
                case 'name':
                    sql += ' ORDER BY callsign COLLATE NOCASE ASC';
                    break;
                case 'trusted':
                    sql += ' ORDER BY earned_credit_c DESC, joined_at DESC';
                    break;
                case 'active':
                    sql += ' ORDER BY last_active_at DESC NULLS LAST, joined_at DESC';
                    break;
                default: // 'newest' and 'friends' (friends sorted client-side)
                    sql += ' ORDER BY joined_at DESC';
                    break;
            }
            
            const rows = await database.getAllAsync<any>(sql, params);

            // Client-side sort: friends first, then everyone else by joined date
            if (sort === 'friends') {
                rows.sort((a, b) => {
                    const aFriend = friendPubkeys.has(a.public_key) ? 1 : 0;
                    const bFriend = friendPubkeys.has(b.public_key) ? 1 : 0;
                    if (aFriend !== bFriend) return bFriend - aFriend;
                    return new Date(b.joined_at).getTime() - new Date(a.joined_at).getTime();
                });
            }

            const blocked = await getBlockedUsers();
            const filteredRows = rows.filter(m => !blocked.includes(m.public_key));
            setMembers(filteredRows);
            setListedFor(query.trim());
        } catch (e) {
            console.error('Error loading members:', e);
        }
    };

    // The form is folded away once an invite is made (a second code is a deliberate tap on "Make another invite"). Where invites are
    // only previewed there is no form to fold.
    const formOpen = invitesPreview || !newCode || makeAnother;

    // Community's top: Show credit, the search and the sorts. Over the member list it is the list's own header, so it scrolls
    // away with it: at 320 dp with 1.3× text, held above the list it left the list about 80 dp and a search's matches below
    // the fold (walk of 25 Dec 2026). Over the credit list (its own scrolling list) it stays above, as before.
    // Built only on Community: Friends and Invites never draw it, so they never make its switch, box or sorts (review of #3463).
    const communityTop = view !== 'community' ? null : (
        <>
            {/* Show credit (slice C4) sits ABOVE the search, as the design draws it (DESIGN-credit-list §3.1). */}
            {showsCredit && (
                <View style={styles.creditSwitchRow} testID="credit-switch-row">
                    <Text style={styles.creditSwitchLabel} maxFontSizeMultiplier={1.3}>{t('Show credit')}</Text>
                    <Switch
                        value={creditOn}
                        onValueChange={(v) => { if (v) openCredit(); else closeCredit(); }}
                        accessibilityLabel={t('Show credit')}
                        trackColor={{ false: colors.border.strong, true: colors.brand.fill }}
                        testID="credit-switch"
                    />
                </View>
            )}
            <View style={styles.searchWrap}>
                <TextInput
                    accessibilityLabel={t('Search callsign or public key')}
                    style={styles.searchInput}
                    // On its one line: the long words only where the box is wide enough for them (utils/words-that-fit.ts).
                    onLayout={(e) => { const w = Math.floor(e.nativeEvent.layout.width) - SEARCH_PADDING_DP * 2; setSearchRoom((prev) => (prev === w ? prev : w)); }}
                    placeholder={wordsThatFit([t('🔍 Search callsign or public key...'), t('🔍 Search')], searchRoom, SEARCH_FONT_SP, fontScale)}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholderTextColor={colors.text.muted}
                    autoCapitalize="none"
                    autoCorrect={false}
                />
            </View>
            {!membersOnDemand && !(showsCredit && creditOn) && <View style={styles.sortRow}>
                {SORT_OPTIONS.map(opt => (
                    <Pressable
                        key={opt.key}
                        accessibilityRole="button"
                        accessibilityState={{ selected: sortOption === opt.key }}
                        style={[styles.sortPill, sortOption === opt.key && styles.sortPillActive]}
                        onPress={() => setSortOption(opt.key)}
                    >
                        <MaterialCommunityIcons name={opt.icon as any} size={14} color={sortOption === opt.key ? colors.text.inverse : colors.text.secondary} />
                        <Text style={[styles.sortPillText, sortOption === opt.key && styles.sortPillTextActive]} numberOfLines={1}>{t(opt.label)}</Text>
                    </Pressable>
                ))}
            </View>}
        </>
    );

    return (
        <View style={styles.safeArea}>
            {/* Header sub-nav */}
            <View style={styles.navRow}>
                {(['friends', 'community', 'invites'] as SubView[]).map(v => {
                    const isActive = view === v;
                    const name = switchLabel(v === 'invites'
                        ? (isGuest ? t('🎟️ Register') : knockCount > 0 ? tn(knockCount, '🎟️ Invites ({n})', '🎟️ Invites ({n})') : t('🎟️ Invites'))
                        : t(PANE_WORDS[v]), narrow);
                    return (
                        <Pressable
                            key={v}
                            accessibilityRole="button"
                            accessibilityState={{ selected: isActive }}
                            style={[styles.pill, isActive && styles.pillActive]}
                            onPress={() => { setView(v); setFromNotice(false); router.setParams({ view: v }); }}
                        >
                            {/* On a narrow screen the emoji goes. A name too long to sit beside the others takes a second line
                                of the row; only one wider than the row wraps or shrinks, 15 % at most (utils/switch-label.ts).
                                The emoji stays on the first word's line, so it is never alone above a cut word. */}
                            <Text numberOfLines={switchLines(name)} adjustsFontSizeToFit minimumFontScale={SWITCH_LABEL_MIN_SCALE} style={[styles.pillText, isActive && styles.pillTextActive, { textAlign: 'center' }]}>
                                {name}
                            </Text>
                        </Pressable>
                    );
                })}
            </View>

            {/* Views */}
            {/* Invites scrolls its own focused field above the keyboard (KeyboardAwareScrollView), so the
                iOS padding here stays off for it rather than lifting the view twice. */}
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                keyboardVerticalOffset={88}
                enabled={view !== 'invites'}
                style={{ flex: 1 }}
            >
            {view === 'friends' && (
                friendsLoading ? (
                    <View style={styles.emptyContainer}>
                        <ActivityIndicator size="large" color={colors.accent.primary} />
                    </View>
                ) : friends.length === 0 ? (
                    <View style={styles.emptyContainer}>
                        {identity?.publicKey ? <View style={{ alignSelf: 'stretch' }}><FriendAddsRefusedLines myKey={identity.publicKey} /><AddedYouLines myKey={identity.publicKey} onAddedBack={() => loadFriends(true)} /></View> : null}
                        <Text style={styles.emptyEmoji}>👫</Text>
                        <Text style={styles.emptyTitle}>{t('No friends yet')}</Text>
                        {/* The line takes the member there, as the web's "Community" does (the pill above, the same way). */}
                        <Pressable
                            accessibilityRole="link"
                            style={styles.emptyLink}
                            onPress={() => { setView('community'); setFromNotice(false); router.setParams({ view: 'community' }); }}
                        >
                            <Text style={[styles.emptyDesc, styles.emptyLinkText]}>{t('Go to Community to browse members and add friends.')}</Text>
                        </Pressable>
                    </View>
                ) : (
                    <FlatList
                        ref={listRef}
                        data={friends}
                        ListHeaderComponent={identity?.publicKey ? <><FriendAddsRefusedLines myKey={identity.publicKey} /><AddedYouLines myKey={identity.publicKey} onAddedBack={() => loadFriends(true)} /></> : null}
                        keyExtractor={(item, index) => `${item.publicKey}_${index}`}
                        contentContainerStyle={[styles.list, { paddingBottom: keyboardHeight > 0 ? keyboardHeight + 20 : 16 }]}
                        renderItem={({ item, index }) => {
                            const isFirst = index === 0;
                            const isLast = index === friends.length - 1;
                            return (
                            <View style={[
                                styles.peopleRow,
                                isFirst && { borderTopLeftRadius: 14, borderTopRightRadius: 14 },
                                isLast && { borderBottomLeftRadius: 14, borderBottomRightRadius: 14, borderBottomWidth: 0 },
                                { overflow: 'hidden' }
                            ]}>
                                <Pressable
                                    accessibilityRole="button"
                                    style={styles.cardHeader}
                                    onPress={() => router.push({ pathname: '/public-profile', params: { publicKey: item.publicKey, callsign: item.callsign || t('Unknown') } })}
                                >
                                    <View style={styles.avatar}>
                                        <MemberAvatar avatarUrl={item.avatar_url} pubkey={item.publicKey} callsign={item.callsign || '?'} size={44} />
                                    </View>
                                    <View style={styles.textStack}>
                                        <Text style={styles.callsign} numberOfLines={1}>{item.callsign}</Text>
                                        <Text style={styles.dateText}>
                                            {dateWords(item.addedAt, 'day-month') ? t('Added {date}', { date: dateWords(item.addedAt, 'day-month') }) : t('Added recently')}
                                        </Text>
                                    </View>
                                </Pressable>
                                <View style={styles.friendActions}>
                                    <Pressable
                                        accessibilityRole="button"
                                        accessibilityLabel={t('Message', undefined, 'button: write to')}
                                        accessibilityState={{ busy: openingDmKey === item.publicKey, disabled: openingDmKey !== null }}
                                        disabled={openingDmKey !== null}
                                        style={styles.msgBtn}
                                        onPress={() => {
                                            if (!identity?.publicKey) return;
                                            void openDm(item.publicKey,
                                                () => createConversationApi('dm', [identity.publicKey, item.publicKey], identity.publicKey),
                                                (id) => router.push(`/chat/${id}`));
                                        }}
                                    >
                                        {openingDmKey === item.publicKey ? (
                                            <ActivityIndicator size="small" color={colors.brand.primary} />
                                        ) : (
                                            <Text style={styles.msgBtnText}>💬</Text>
                                        )}
                                    </Pressable>
                                    <Pressable
                                        accessibilityRole="button"
                                        accessibilityLabel={t('Remove friend')}
                                        accessibilityHint={t('Removes this person from your friends')}
                                        style={styles.removeFriendBtn}
                                        onPress={() => {
                                            if (!identity?.publicKey) return;
                                            // The community first, then this list; one that didn't go through is said (friend-remove-ask.ts).
                                            askRemoveFriend({ myKey: identity.publicKey, friendKey: item.publicKey, name: item.callsign || t('Unknown'), onRemoved: () => loadFriends() });
                                        }}
                                    >
                                        <Text style={styles.removeFriendBtnText}>✕</Text>
                                    </Pressable>
                                </View>
                            </View>
                        );}}
                    />
                )
            )}

            {view === 'community' && (
                <>
                    {showsCredit && creditOn && identity && anchorUrl ? (
                        <>
                        {communityTop}
                        <CreditList
                            key={creditStart ? `${creditStart.filter}:${creditStart.voucher ?? ''}` : 'plain'}
                            anchorUrl={anchorUrl}
                            identity={identity}
                            query={searchQuery}
                            initialFilter={creditStart?.filter}
                            focusVoucher={creditStart?.voucher}
                            nodeProfile={nodeProfile?.profile as 'local' | 'global' | null | undefined}
                            onOpenProfile={openCreditProfile}
                            onRefused={closeCredit}
                        />
                        </>
                    ) : (
                    <FlatList
                        ref={listRef}
                        data={members}
                        keyExtractor={item => item.public_key}
                        contentContainerStyle={[styles.list, { paddingBottom: keyboardHeight > 0 ? keyboardHeight + 20 : 16 }]}
                        // Each row's place counts the list's top padding and its header (the search, the sorts and the note).
                        getItemLayout={(_data, index) => ({
                            length: MEMBER_ROW_HEIGHT,
                            offset: LIST_PADDING_DP + memberHeaderHeight + MEMBER_ROW_HEIGHT * index,
                            index,
                        })}
                        initialNumToRender={20}
                        maxToRenderPerBatch={30}
                        windowSize={7}
                        removeClippedSubviews={Platform.OS !== 'web'}
                        keyboardShouldPersistTaps="handled"
                        keyboardDismissMode="on-drag"
                        ListHeaderComponent={
                            <View onLayout={(e) => { const h = Math.round(e.nativeEvent.layout.height); setMemberHeaderHeight((prev) => (prev === h ? prev : h)); }}>
                            {/* The list's own padding is undone, so the top draws edge to edge as it did above the list. */}
                            <View style={styles.communityTopInList}>{communityTop}</View>
                            <View style={styles.infoBanner}>
                                {listNote ? (
                                    <Text style={styles.infoText}>{communityListNote(listNote, searchQuery)}</Text>
                                ) : profileKnown && !membersOnDemand && listedFor === '' && searchQuery.trim() === '' ? (
                                <Text style={styles.infoText}>
                                    <Sentence text={tn(members.length, '{n} member on this node. Tap {add} to follow as a friend.', '{n} members on this node. Tap {add} to follow as a friend.')} parts={{ add: <Text style={styles.boldGreen}>{t('+ Add')}</Text> }} />
                                </Text>
                                ) : (
                                // The node's profile not known yet, or its list not read yet on a community that says
                                // `membersOnDemand`: the cards held are not the node's members, so no count (review of #1859, NB-1).
                                // Nor before the whole list has been read, nor over a search's matches (review of #1899, NB-A).
                                <Text style={styles.infoText}>
                                    <Sentence text={t('Tap {add} to follow as a friend.')} parts={{ add: <Text style={styles.boldGreen}>{t('+ Add')}</Text> }} />
                                </Text>
                                )}
                            </View>
                            </View>
                        }
                        ListEmptyComponent={
                            <View style={{ padding: 40, alignItems: 'center' }}>
                                <Text style={{ color: colors.text.secondary, fontSize: 15, fontWeight: '500', textAlign: 'center' }}>
                                    {communityListEmpty(listNote, searchQuery)}
                                </Text>
                                {listNote === 'noArea' && (
                                    <Pressable
                                        onPress={() => router.push('/your-area' as any)}
                                        style={{
                                            marginTop: 16,
                                            paddingVertical: 10,
                                            paddingHorizontal: 20,
                                            borderRadius: 10,
                                            backgroundColor: colors.brand.fill,
                                            minHeight: 48,
                                            minWidth: 48,
                                            justifyContent: 'center',
                                            alignItems: 'center',
                                        }}
                                        accessibilityRole="button"
                                        accessibilityLabel={t('Set your area')}
                                        testID="people-community-set-area"
                                    >
                                        <Text style={{ color: colors.text.inverse, fontSize: 15, fontWeight: '600' }}>
                                            {t('Set your area')}
                                        </Text>
                                    </Pressable>
                                )}
                            </View>
                        }
                        renderItem={({ item, index }) => {
                        const isFriend = friendPubkeys.has(item.public_key);
                        const isSelf = item.public_key === identity?.publicKey;
                        const joinDateText = joinedWords(item.joined_at);
                        const isFirst = index === 0;
                        const isLast = index === members.length - 1;
                        return (
                        <View style={[
                            styles.communityRow,
                            isFirst && { borderTopLeftRadius: 12, borderTopRightRadius: 12 },
                            isLast && { borderBottomLeftRadius: 12, borderBottomRightRadius: 12, borderBottomWidth: 0 },
                            { overflow: 'hidden' }
                        ]}>
                            <Pressable
                                accessibilityRole="button"
                                style={styles.cardHeader}
                                onPress={() => router.push({ pathname: '/public-profile', params: { publicKey: item.public_key, callsign: item.callsign || t('Unknown') } })}
                            >
                                <View style={styles.avatar}>
                                    <MemberAvatar avatarUrl={item.avatar_url} pubkey={item.public_key} callsign={item.callsign || '?'} size={44} />
                                    {isFriend && (
                                        <View style={styles.communityFriendDot}>
                                            <Text style={{ fontSize: 8, color: colors.text.onGold, fontWeight: '800' }}>★</Text>
                                        </View>
                                    )}
                                </View>
                                <View style={styles.textStack}>
                                    <Text style={styles.callsign} numberOfLines={1}>{item.callsign}</Text>
                                    {/* The Friend chip shares the date's line: beside the name, with 💬 and ✓ Added on the row, it cut the name to ".." at 320 dp × 1.3. */}
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                                        {isFriend && <Text style={styles.friendChip} numberOfLines={1}>{t('Friend')}</Text>}
                                        <Text style={[styles.dateText, { marginTop: 0, flexShrink: 1 }]} numberOfLines={1}>
                                            {joinDateText}{typeof item.distance_km === 'number' ? <Text style={styles.distanceText}>{' · '}<Text>{t('about {km} km', { km: formatNumber(item.distance_km) })}</Text></Text> : null}
                                        </Text>
                                    </View>
                                </View>
                            </Pressable>
                            {!isSelf && (
                                <View style={styles.friendActions}>
                                    <Pressable
                                        accessibilityRole="button"
                                        accessibilityLabel={t('Message', undefined, 'button: write to')}
                                        accessibilityState={{ busy: openingDmKey === item.public_key, disabled: openingDmKey !== null }}
                                        disabled={openingDmKey !== null}
                                        style={styles.msgBtn}
                                        onPress={() => {
                                            if (!identity?.publicKey) return;
                                            void openDm(item.public_key,
                                                () => createConversationApi('dm', [identity.publicKey, item.public_key], identity.publicKey),
                                                (id) => router.push(`/chat/${id}`));
                                        }}
                                    >
                                        {openingDmKey === item.public_key ? (
                                            <ActivityIndicator size="small" color={colors.brand.primary} />
                                        ) : (
                                            <Text style={styles.msgBtnText}>💬</Text>
                                        )}
                                    </Pressable>
                                    <Pressable
                                        accessibilityRole="button"
                                        accessibilityState={{ selected: isFriend }}
                                        style={[styles.addBtn, { marginLeft: 0 }, isFriend && styles.addBtnFriended]}
                                        onPress={async () => {
                                            if (!identity?.publicKey) return;
                                            if (isFriend) {
                                                // Asked first, as on Friends; the community removes them before this list does.
                                                askRemoveFriend({ myKey: identity.publicKey, friendKey: item.public_key, name: item.callsign || t('Unknown'), onRemoved: () => loadFriends() });
                                                return;
                                            }
                                            // Refused by the node (100 adds a day, or someone you blocked): said, not dropped.
                                            try {
                                                await addFriendLocal(identity.publicKey, item.public_key);
                                            } catch (e: any) {
                                                Alert.alert(t('Not added'), e?.message ? signedRequestWords(e.message) : t('Your community did not add them.'));
                                            }
                                            loadFriends();
                                        }}
                                    >
                                        <Text style={[styles.addBtnText, isFriend && styles.addBtnTextFriended]}>
                                            {isFriend ? t('✓ Added') : t('+ Add')}
                                        </Text>
                                    </Pressable>
                                </View>
                            )}
                        </View>
                    );
                    }}
                />
                    )}
                </>
            )}

            {view === 'invites' && (
                // "Invite URL or token" sits low on this page: KeyboardAwareScrollView scrolls the focused field above
                // the keyboard and adds the keyboard's height as bottom space itself.
                <KeyboardAwareScrollView ref={listRef} contentContainerStyle={[styles.list, { paddingBottom: 16 }]} bottomOffset={16}>
                    {isGuest ? (
                        <View style={{ backgroundColor: theme === 'dark' ? colors.feedback.warning.bg : palette.amber50, borderRadius: 12, padding: 16, marginBottom: 24, borderWidth: 1, borderColor: theme === 'dark' ? colors.feedback.warning.border : palette.amber200 }}>
                            <Text style={{ color: colors.feedback.warning.fg, fontSize: 15, fontWeight: '700', marginBottom: 4 }}>
                                {t('⚠️ Guest Connection Mode')}
                            </Text>
                            <Text style={{ color: theme === 'dark' ? colors.text.body : palette.amber700, fontSize: 13, lineHeight: 18 }}>
                                {guestDoor
                                    ? guestDoorText(nodeProfile?.features)
                                    : guestNoInvites
                                    ? guestNoInvitesText(guestAtGlobalWaiting)
                                    : t('You are currently connected to this node in **Guest Mode**. You cannot generate invites or participate in community trade until you register your identity.')}
                            </Text>
                            {guestDoor && (
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={guestDoorLabel(nodeProfile?.features)}
                                    style={[styles.btnGenerate, { marginTop: 12, marginBottom: 0 }]}
                                    onPress={() => router.push('/join-global')}
                                >
                                    <Text style={styles.btnGenerateText}>{guestDoorButton(nodeProfile?.features)}</Text>
                                </Pressable>
                            )}
                        </View>
                    ) : (
                        <>
                            {invitesPreview && (
                                <View style={{ marginHorizontal: -16, marginTop: -16, marginBottom: 16 }}>
                                    <LocalCommunityMark variant="strip" feature="invites" />
                                    <ExampleHeader />
                                </View>
                            )}
                            {identity && anchorUrl && takesKnocks && (
                                <WantsToJoin key={noticeVisit} anchorUrl={anchorUrl} identity={identity} onCount={setKnockCount} canSee={mayInvite} fromNotice={fromNotice} />
                            )}
                            {identity && anchorUrl && nodeProfile?.features.inviteAsks === true && doorAdminsOnly && mayInvite && (
                                <InviteAsksToAnswer anchorUrl={anchorUrl} identity={identity} />
                            )}
                            {identity && isGlobalNode && <MyJoinRequests identity={identity} />}

                            {!makesInvites ? (
                                // No invites here: anyone joins without one (the helper's words say how), so the community's link is all there is to share.
                                <>
                                    <Text style={styles.sectionHeader}>{t('📤 Bring someone here')}</Text>
                                    <Text style={styles.sectionDesc}>{bringSomeoneHereText(nodeProfile?.features)}</Text>
                                    {invitesPreview && <LocalCommunityMark variant="line" feature="invites" text={t(LOCAL_COMMUNITY_LINES.invites)} />}
                                    <Pressable
                                        accessibilityRole="button"
                                        accessibilityLabel={t("Share this community's link")}
                                        style={[styles.btnGenerate, !anchorUrl && { opacity: 0.6 }]}
                                        onPress={shareCommunityLink}
                                        disabled={!anchorUrl}
                                    >
                                        <Text style={styles.btnGenerateText}>{t('📤 Share the link')}</Text>
                                    </Pressable>
                                </>
                            ) : !mayInvite ? (
                                // Only its admins invite here, and this member is no owner or admin: no code, QR or offline
                                // ticket. Where the community takes requests to join, its link lets someone ask, for an admin to answer.
                                <>
                                    <Text style={styles.sectionHeader}>{t('📤 Bring someone here')}</Text>
                                    <Text style={styles.sectionDesc}>{adminsOnlyText(takesKnocks)}</Text>
                                    {takesKnocks && (
                                        <Pressable
                                            accessibilityRole="button"
                                            accessibilityLabel={t("Share this community's link")}
                                            style={[styles.btnGenerate, !anchorUrl && { opacity: 0.6 }]}
                                            onPress={shareCommunityLink}
                                            disabled={!anchorUrl}
                                        >
                                            <Text style={styles.btnGenerateText}>{t('📤 Share the link')}</Text>
                                        </Pressable>
                                    )}
                                    {identity && anchorUrl && offersInviteAsk(nodeProfile?.features, mayInvite) && (
                                        <AskAnAdmin anchorUrl={anchorUrl} identity={identity} onShare={shareInvite} />
                                    )}
                                </>
                            ) : null}

                            {(invitesPreview || (makesInvites && mayInvite)) && (
                            <>
                            {/* Vouchers block (§11): only with the node's answer to GET /api/names/vouchers (owners and committee admins) */}
                            {vouchersData && (
                                <VouchersBlock
                                    vouchers={vouchersData.vouchers}
                                    waiting={vouchersData.waiting}
                                    names={inviteNames.entryNames}
                                    onNeedNames={setWaitingNeedsList}
                                    onOpen={setSelectedVoucherPubkey}
                                    onMakeVoucher={() => setMakingVoucher(true)}
                                    onOpenWaiting={() => router.push('/names-list')}
                                />
                            )}

                            {/* The second door to Show credit (slice C4): people already here who have no credit yet. Only for someone the node just said gives credit. */}
                            {showsCredit && (
                                <Pressable
                                    accessibilityRole="button"
                                    style={styles.creditDoor}
                                    testID="credit-door"
                                    onPress={() => {
                                        setView('community');
                                        openCredit({ filter: 'no_credit' });
                                        router.setParams({ view: 'community' });
                                    }}
                                >
                                    <Text style={styles.creditDoorText} maxFontSizeMultiplier={1.3}>{t('Give credit to people already here ›')}</Text>
                                </Pressable>
                            )}

                            {/* GENERATE INVITE SECTION */}
                            <Text style={styles.sectionHeader}>{t('📤 Invite Someone')}</Text>
                            <Text style={styles.sectionDesc}>{t('Invite links are single-use and valid for 30 days. If you are offline, an offline ticket will be generated instead.')}</Text>

                            {formOpen && (
                            <>
                            {/* With the names box ticked, their real name is sealed in the list instead: this line goes to the node as written. */}
                            {!(inviteNames.offered && inviteNames.namesTicked) && (
                                <TextInput
                                    placeholder={t("A note for you, kept on your community's server")}
                                    value={intendedFor}
                                    onChangeText={setIntendedFor}
                                    style={styles.input}
                                    placeholderTextColor={colors.text.muted}
                                />
                            )}

                            {myVouching?.voucher && (
                                <VouchPresetChoice
                                    value={vouchPreset}
                                    onChange={setVouchPreset}
                                    budgetLeft={myVouching.budget?.left ?? 0}
                                    budgetTotal={myVouching.budget?.level ?? 0}
                                    noLimit={myVouching.noLimit === true}
                                />
                            )}

                            {billFoldShown && (
                                <InviteBillFold open={billOpen} onOpen={setBillOpen} whatFor={billWhatFor} onWhatFor={setBillWhatFor} beans={billBeans} onBeans={setBillBeans} />
                            )}

                            <InviteNamesBoxes names={inviteNames} busy={generating} onInviteExisting={(id) => { void inviteExistingEntry(id); }} />

                            {invitesPreview ? (
                                <LocalCommunityMark variant="action" feature="invites" label={isOnline ? t('✨ Generate Ticket') : t('✨ Generate Offline Ticket')} />
                            ) : (
                                <Pressable
                                    accessibilityRole="button"
                                    style={[styles.btnGenerate, generating && { opacity: 0.6 }]}
                                    onPress={handleGenerate}
                                    disabled={generating}
                                >
                                    <Text style={styles.btnGenerateText}>{generating ? t('Generating...') : isOnline ? t('✨ Generate Ticket') : t('✨ Generate Offline Ticket')}</Text>
                                </Pressable>
                            )}
                            </>
                            )}

                            {newCode ? (
                                madeCard && madeCard.invite.code === newCode ? (
                                    <InviteMadeCard
                                        who={madeCard.who}
                                        invite={madeCard.invite}
                                        now={Date.now()}
                                        qrValue={invitesPreview ? newCode : `${anchorUrl}/?invite=${newCode}`}
                                        shareSlot={invitesPreview ? (
                                            <LocalCommunityMark variant="action" feature="invites" label={t('📤 Share Invite')} />
                                        ) : (
                                            <Pressable accessibilityRole="button" style={styles.btnCopyQR} onPress={() => shareInvite(newCode)}>
                                                <Text style={styles.btnCopyQRText}>{t('📤 Share Invite')}</Text>
                                            </Pressable>
                                        )}
                                        onRevoke={invitesPreview ? undefined : revokeMyInvite}
                                    />
                                ) : null
                            ) : null}

                            {!formOpen && (
                                <Pressable
                                    accessibilityRole="button"
                                    style={[styles.btnCopyQR, { alignItems: 'center', justifyContent: 'center', minHeight: 48, marginBottom: 24 }]}
                                    onPress={() => setMakeAnother(true)}
                                    testID="invite-make-another"
                                >
                                    <Text style={styles.btnCopyQRText}>{t('Make another invite')}</Text>
                                </Pressable>
                            )}

                            {invitesPreview ? (
                                // The showcase's sample list (Example Valley), flat as it always was: every sample row, with its marker.
                                <>
                                    {invites.some((i: any) => !i.usedBy) && (
                                        <View style={{ marginTop: 24 }}>
                                            <Text style={styles.pendingHeader}>{tn(invites.filter((i: any) => !i.usedBy).length, '⏳ PENDING ({n})', '⏳ PENDING ({n})')}</Text>
                                            {invites.filter((i: any) => !i.usedBy).map((inv: any) => (
                                                <View key={inv.code} style={[styles.pendingCard, { flexDirection: 'column', alignItems: 'stretch' }]}>
                                                    <View style={{ flexGrow: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                                        <View style={{ flex: 1 }}>
                                                            {inv.intendedFor ? (
                                                                <Text style={styles.pendingFor}>{t('For: {name}', { name: inv.intendedFor })}</Text>
                                                            ) : null}
                                                            <Text style={styles.pendingCode} numberOfLines={1} ellipsizeMode="middle">
                                                                {inv.code}
                                                            </Text>
                                                        </View>
                                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 12 }}>
                                                            <Pressable
                                                                accessibilityRole="button"
                                                                accessibilityLabel={t('Show QR code')}
                                                                style={[styles.btnCopySmall, { marginLeft: 0, paddingHorizontal: 8, minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }]}
                                                                onPress={() => {
                                                                    const off = newCode === inv.code;
                                                                    setNewCode(off ? '' : inv.code);
                                                                    setMadeCard(off ? null : { who: inv.intendedFor ?? null, invite: inv });
                                                                }}
                                                            >
                                                                <Text style={styles.btnCopySmallText}>📱</Text>
                                                            </Pressable>
                                                        </View>
                                                    </View>
                                                    <View style={{ marginTop: 10 }}>
                                                        <LocalCommunityMark variant="action" feature="invites" label={t('Share')} />
                                                    </View>
                                                </View>
                                            ))}
                                        </View>
                                    )}
                                    {invites.some((i: any) => i.usedBy) && (
                                        <View style={{ marginTop: 24 }}>
                                            <Text style={styles.pendingHeader}>{t('✅ REDEEMED ({count})', { count: invites.filter((i: any) => i.usedBy).length })}</Text>
                                            {invites.filter((i: any) => i.usedBy).map((inv: any) => (
                                                <View key={inv.code} style={[styles.pendingCard, { opacity: 0.7 }]}>
                                                    <View style={{ flex: 1 }}>
                                                        {inv.intendedFor ? (
                                                            <Text style={styles.pendingFor}>{t('For: {name}', { name: inv.intendedFor })}</Text>
                                                        ) : null}
                                                        <Text style={[styles.pendingCode, { textDecorationLine: 'line-through' }]} numberOfLines={1} ellipsizeMode="middle">
                                                            {inv.code}
                                                        </Text>
                                                        {inv.usedAt ? (
                                                            <Text style={{ fontSize: 11, color: colors.text.muted, marginTop: 4 }}>
                                                                {t('Used {date}', { date: dateWords(inv.usedAt, 'day-month-year') })}
                                                            </Text>
                                                        ) : null}
                                                    </View>
                                                </View>
                                            ))}
                                        </View>
                                    )}
                                </>
                            ) : (
                                <PendingInvites
                                    invites={invites}
                                    now={Date.now()}
                                    names={inviteNames.entryNames}
                                    onNeedNames={setNeedList}
                                    contactNames={contactInviteNames}
                                    onNeedContacts={setNeedContacts}
                                    qrValue={(code) => `${anchorUrl}/?invite=${code}`}
                                    shareSlot={(code) => (
                                        <Pressable accessibilityRole="button" style={[styles.btnCopyQR, { alignItems: 'center', minHeight: 48 }]} onPress={() => shareInvite(code)}>
                                            <Text style={styles.btnCopyQRText}>{t('📤 Share Invite')}</Text>
                                        </Pressable>
                                    )}
                                    onRevoke={revokeMyInvite}
                                />
                            )}

                            {invitesPreview && tree.length > 0 && (
                                <View style={{ marginTop: 24 }}>
                                    <Text style={styles.sectionHeader}>{t('🌳 Community Tree')}</Text>
                                    <Text style={styles.sectionDesc}>{t('Who invited whom. The tree shows how your community grows.')}</Text>
                                    <View style={{ backgroundColor: colors.surface.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: colors.border.default, marginTop: 12 }}>
                                        {tree.map((node: any) => (
                                            <TreeMemberView key={node.publicKey} node={node} depth={0} myKey={identity?.publicKey} colors={colors} />
                                        ))}
                                    </View>
                                </View>
                            )}
                            </>
                            )}
                        </>
                    )}

                    {!guestNoInvites && (
                    <>
                    <View style={{ height: 1, backgroundColor: colors.border.default, marginVertical: 32 }} />

                    {/* REDEEM INVITE SECTION */}
                    <Text style={styles.sectionHeader}>{isGuest ? t('🎟️ Complete Registration') : t('🎟️ Join Another Community')}</Text>
                    <Text style={styles.sectionDesc}>
                        {isGuest 
                            ? t('You are currently connected to this node ({url}) in Guest Mode. Enter a valid invite code to register your identity and unlock full membership features.', { url: anchorUrl })
                            : t('Enter an invite code to join a different node. Once registered, you can switch between your accounts by tapping the title in the top banner.')
                        }
                    </Text>
                    
                    <View style={{ flexDirection: 'column', gap: 8, marginBottom: 32 }}>
                        <TextInput 
                            style={[styles.input, { marginBottom: 0 }]}
                            placeholder={t('Invite URL or token')}
                            placeholderTextColor={colors.text.muted}
                            value={redeemCode}
                            onChangeText={setRedeemCode}
                            autoCapitalize="none"
                            autoCorrect={false}
                        />
                        {redeemCode && !redeemCode.startsWith('http') && (
                            <TextInput
                                style={[styles.input, { marginBottom: 0 }]}
                                placeholder={t('Community Node URL (Optional)')}
                                placeholderTextColor={colors.text.muted}
                                value={redeemNodeUrl}
                                onChangeText={setRedeemNodeUrl}
                                autoCapitalize="none"
                                autoCorrect={false}
                                keyboardType="url"
                            />
                        )}
                        {/* The rule of the community this invite joins, where it confirms its members: the sentence its join
                            screen says (Marty, 3 Nov). Read once the typing stops; never for this community, which a member is in. */}
                        <DoorRuleLine url={redeemRuleUrl} delayMs={600} testID="people-join-rule" />
                        <Pressable
                            accessibilityRole="button"
                            style={{ backgroundColor: colors.brand.fill, paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 8 }}
                            onPress={handleRedeem}
                            disabled={redeeming || !redeemCode.trim()}
                        >
                            <Text style={{ color: colors.text.inverse, fontWeight: 'bold', fontSize: 16 }}>
                                {redeeming 
                                    ? (isGuest ? t('Registering...') : t('Joining...')) 
                                    : (isGuest ? t('Complete Registration') : t('Join Community'))
                                }
                            </Text>
                        </Pressable>
                    </View>
                    </>
                    )}

                    {isGuest && (
                        <View style={{ marginTop: 8, backgroundColor: theme === 'dark' ? colors.feedback.danger.bg : palette.red50, borderRadius: 12, padding: 16, borderWidth: 1, borderColor: theme === 'dark' ? colors.feedback.danger.border : palette.red300, marginBottom: 32 }}>
                            <Text style={{ color: colors.feedback.danger.fg, fontSize: 15, fontWeight: '700', marginBottom: 4 }}>
                                {t('🛠️ Connection Troubleshooting')}
                            </Text>
                            <Text style={{ color: theme === 'dark' ? colors.text.body : palette.red800, fontSize: 13, lineHeight: 18, marginBottom: 12 }}>
                                {t("If your local profile data is mismatched or out of sync with the node's server (e.g. if the node was completely wiped or reinstalled), you can wipe this community's local database cache and start fresh. Your master key and other saved communities are safe.")}
                            </Text>
                            <Pressable
                                accessibilityRole="button"
                                accessibilityHint={t("Permanently deletes this community's local data")}
                                style={{ backgroundColor: colors.feedback.danger.solid, paddingVertical: 12, borderRadius: 8, alignItems: 'center' }}
                                onPress={handleTroubleWipe}
                            >
                                <Text style={{ color: colors.text.inverse, fontWeight: 'bold', fontSize: 14 }}>
                                    {t('Wipe Local Node Data & Start Fresh')}
                                </Text>
                            </Pressable>
                        </View>
                    )}
                </KeyboardAwareScrollView>
            )}


            </KeyboardAvoidingView>

            <Modal visible={makingVoucher && !!vouchersData} animationType="slide" onRequestClose={() => setMakingVoucher(false)}>
                <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface.app }} edges={['top', 'left', 'right', 'bottom']} testID="make-voucher-modal">
                    {anchorUrl && identity && vouchersData && (
                        <MakeVoucherSheet
                            anchorUrl={anchorUrl}
                            identity={identity}
                            candidates={vouchersData.candidates}
                            defaultBudget={vouchersData.settings?.voucherBudget}
                            names={inviteNames.entryNames}
                            onClose={() => setMakingVoucher(false)}
                            onMade={() => { void reloadVouchers(); }}
                        />
                    )}
                </SafeAreaView>
            </Modal>

            <Modal visible={!!selectedVoucherPubkey} animationType="slide" onRequestClose={() => setSelectedVoucherPubkey(null)}>
                {/* A full-screen iOS Modal draws under the status bar: inside the safe area, as names-list.tsx's modals are. */}
                <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface.page }} edges={['top', 'left', 'right', 'bottom']} testID="voucher-card-modal">
                    {anchorUrl && identity && selectedVoucherPubkey && (
                        <VoucherCard
                            anchorUrl={anchorUrl}
                            identity={identity}
                            memberPubkey={selectedVoucherPubkey}
                            onClose={() => setSelectedVoucherPubkey(null)}
                            onVoucherUpdated={() => { void reloadVouchers(); }}
                        />
                    )}
                </SafeAreaView>
            </Modal>
        </View>
    );
}

function TreeMemberView({ node, depth, myKey, colors }: { node: any; depth: number; myKey?: string; colors: any }) {
    const isMe = node.publicKey === myKey;
    const hasChildren = node.children && node.children.length > 0;
    const joinDate = dateWords(node.joinedAt, 'day-month-year');
    return (
        <View style={{ marginLeft: depth > 0 ? 16 : 0, marginTop: depth > 0 ? 8 : 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 }}>
                <View style={{
                    width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
                    backgroundColor: isMe ? colors.brand.fill : colors.surface.sunken,
                }}>
                    <Text style={{ fontSize: 12, fontWeight: 'bold', color: isMe ? colors.text.inverse : colors.text.primary }}>
                        {node.callsign.charAt(0).toUpperCase()}
                    </Text>
                </View>
                <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={{ fontSize: 14, fontWeight: 'bold', color: colors.text.primary }}>
                            {node.callsign}
                        </Text>
                        {isMe && (
                            <View style={{ backgroundColor: colors.feedback.success.bg, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                                <Text style={{ fontSize: 10, fontWeight: 'bold', color: colors.feedback.success.fg }}>{t('you')}</Text>
                            </View>
                        )}
                    </View>
                    <Text style={{ fontSize: 11, color: colors.text.muted, marginTop: 2 }}>
                        {hasChildren
                            ? tn(node.children.length, 'Joined {date} · {n} invite', 'Joined {date} · {n} invites', { date: joinDate })
                            : t('Joined {date}', { date: joinDate })}
                    </Text>
                </View>
            </View>
            {hasChildren && node.children.map((child: any) => (
                <TreeMemberView key={child.publicKey} node={child} depth={depth + 1} myKey={myKey} colors={colors} />
            ))}
        </View>
    );
}

