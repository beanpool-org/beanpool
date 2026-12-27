import React, { useState, useMemo, useRef } from 'react';
import {
    View,
    Text,
    StyleSheet,
    FlatList,
    Pressable,
    TextInput,
    Image,
    DeviceEventEmitter,
    ScrollView,
    RefreshControl,
    type NativeSyntheticEvent,
    type NativeScrollEvent,
} from 'react-native';
import { Alert } from '../../utils/keyboard-alert';
import { keyboardAwareList } from '../../components/keyboardAwareList';
import { useFocusEffect, router } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useIdentity } from '../IdentityContext';
import { getBalance, getTransactions, getAllCommunityMembers, sendTransfer, getPledgeHistory, getEscrowTotal, signedRequest, refreshBalanceFromServer, getTreasuryDetail, readNodeTransactions, sentTransactionIds } from '../../utils/db';
import { useOwnProfile } from '../../utils/use-own-profile';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { hapticSuccess, hapticWarning } from '../../utils/haptics';
import { CurrencyDisplay } from '../../components/CurrencyDisplay';
import { MemberAvatar } from '../../components/MemberAvatar';
import { BalanceInfoModal } from '../../components/info-content/BalanceInfoModal';
import { CirculationInfoModal } from '../../components/info-content/CirculationInfoModal';
import { CommonsInfoModal } from '../../components/CommonsInfoModal';
import { TrustInfoModal } from '../../components/info-content/TrustInfoModal';
import { CreditSheet } from '../../components/CreditSheet';
import { HowBeansSheet } from '../../components/HowBeansSheet';
import { TrustBadge, TrustLevel } from '../../components/TrustBadge';
import { CreditBar } from '../../components/CreditBar';
import { CreditBarUnread } from '../../components/CreditBarUnread';
import { useTheme, useStyles } from '../ThemeContext';
import { palette, type AppColors } from '../../constants/colors';
import {
    HOW_BEANS_WORDS, PER_COUNTERPARTY_VOLUME_CAP, PROTOCOL_CONSTANTS, TIER_LEVELS, memberLevel, monthlyCirculation, CIRCULATION_FREE_BEANS, beans,
    t, tn, word, formatDate, formatNumber, formatHundredths, parseHundredths, amountRefusalWords, isAmbiguousAmount, type TierName, type WordKey,
    ledgerBudget, formatHistoryLine, VOUCH_PRESET_WORDS, creditStandingCard, sentLine, walletListView, walletBalanceView, walletFigure, isHundredths, walletSendGate, walletSendPill, walletRowAmount, walletRowFeeLine, WALLET_TRUTH_WORDS, WALLET_NO_FIGURE, standingFigure, creditLineOf, ledgerRowName, ledgerPeerName, ledgerNoteListing,
    beansAmount,
} from '@beanpool/core';
import { askMyVouching, type MyVouching } from '../../utils/vouchers';
import { AskForMore } from '../../components/AskForMore';
import { Modal } from 'react-native';
import { TIER_WORDS } from '../../utils/trust-tier';
import { richWords } from '../../components/info-content/rich-words';
import { PageTitle, useCollapsingTitle, useTabRetapScrollTop } from '../../components/PageTitle';
import { getBlockedUsers, BLOCKLIST_UPDATED_EVENT } from '../../utils/blocklist';
import { ledgerItemNote } from '../../utils/ledger-note';
import { RepaymentCard } from '../../components/RepaymentCard';
import { PayCommonsRow } from '../../components/PayCommonsRow';
import { useReaderFeatures, useShowcaseModeOnceKnown } from '../../utils/use-reader-features';
import { LocalCommunityMark, LocalCommunitySheet, ExampleHeader } from '../../components/showcase/LocalCommunityMark';
import { sampleBalance, sampleEscrowTotal, sampleTransactions, SAMPLE_MEMBER } from '../../components/showcase/sample-screens';
import { creditLineCard, knownFrozenPartNote, frozenDebitLine, KNOWN_FROZEN } from '../../utils/credit-line-card';
import { paymentAnswerLost, paymentFailedWords } from '../../components/signed-request-lines';
import { PaymentHeld } from '../../components/PaymentHeld';
import { usePullRefresh } from '../../utils/use-pull-refresh';
import { HOLD_WORDS, giftInOffer, offerAfterGift, transferInRows, usePaymentHold } from '../../utils/payment-hold';
import { getCreditGiftOffer, giveCreditLine, type CreditGiftOffer } from '../../utils/credit-gift';
import { CreditSeenByGivers } from '../../components/CreditSeenByGivers';
import { fetchCardByKey } from '../../utils/members-lookup';
import { enterprisePrefill, sendPrefill, takeSendRequest, type SendPrefill, type SendRequest } from '../../utils/send-handoff';

// ── Trust model constants (from @beanpool/core) ──
// Earned trust is a SATURATING CURVE over qualified, diversity-capped trade VALUE (V):
//   earned = floor(CREDIT_MAX_EARNED × V / (V + TRUST_CURVE_K))
// There is NO baked-in floor: floor = -(known + earned + granted), so it slides
// continuously from 0 down to -2000. Tiers are recognition milestones (they don't set the floor).
// Every money and credit figure on this screen is whole hundredths of a Bean (the node's `*_c` fields, db.ts getBalance),
// trust included (the credit a tier is read from): each is written through core's formatHundredths, never converted.
const { CREDIT_MAX_EARNED, TRUST_CURVE_K, REFERENCE_RATE } = PROTOCOL_CONSTANTS;
const PER_COUNTERPARTY_CAP = PER_COUNTERPARTY_VOLUME_CAP;   // diversity: value with any ONE partner counts at most this much (canonical 500 from @beanpool/core)
/** The balance before the member's own has been read. */
const NO_BALANCE = {
    balance_c: 0, floor_c: 0,
    tier: { name: TIER_LEVELS[0].name, emoji: TIER_LEVELS[0].emoji },
    earnedCredit_c: 0, commons_c: 0, trustStats: null,
};

/** A balance with its sign, from whole hundredths: "+49.25", "−9.82", "+500" (a true minus, as formatHundredths writes it). */
const signedBalance = (c: number) => `${c > 0 ? '+' : ''}${formatHundredths(c)}`;
/** The transactions before the member's own have been read: null, never [], so nothing says "No transactions yet" (S5 = P33). */
const NO_TXNS: any[] | null = null;

// Inverse of the curve: qualified value needed to reach a target earned credit.
function valueForEarned(target: number): number {
    if (target <= 0) return 0;
    if (target >= CREDIT_MAX_EARNED) return Infinity;
    return Math.ceil((TRUST_CURVE_K * target) / (CREDIT_MAX_EARNED - target));
}

// The invite perk: not shown in preview, where inviting is off (global) and its Invites screen says so.
const INVITE_PERK = word('Invite others to join');

/** A row of this phone's copy, as utils/db.ts getTransactions hands it back. */
interface TxnDeal { dealId: string; postId: string; status: string | null; title: string | null; name: string | null; buyer: boolean }
interface TxnRow {
    type: string; peer: string | null; enterprise?: boolean | null; peerPubkey?: string | null; memo?: string | null; deal?: TxnDeal | null; projectWallet?: boolean;
}

/** What core calls a row whose other side is a hold, the Commons or another community (null: between two people). */
function rowTitle(item: TxnRow) {
    return ledgerRowName({ incoming: item.type === 'credit', account: item.peerPubkey, memo: item.memo, deal: item.deal });
}

/** A row's other side: core's name for it, else the member's or enterprise's name, else plain words (core ledgerPeerName). */
function peerWords(item: TxnRow): string {
    if (item.projectWallet) return t('Project Wallet');
    return rowTitle(item)?.text ?? ledgerPeerName({ name: item.peer, enterprise: item.enterprise });
}

/**
 * The deal a hold's row opens: the one this phone has (its listing, at that transaction), else the listing the node's note
 * names (core ledgerNoteListing), else null and the row is just a row.
 */
function dealOf(item: TxnRow): { dealId: string | null; postId: string } | null {
    if (item.deal?.postId) return { dealId: item.deal.dealId, postId: item.deal.postId };
    if (!item.peerPubkey?.startsWith('escrow_')) return null;
    const listed = ledgerNoteListing({ account: item.peerPubkey, memo: item.memo });
    return listed ? { dealId: null, postId: listed.id } : null;
}

/** A day from the node's time ("3 Oct 2026"), in the member's language; null for a time that isn't one. */
function dayOf(at: string | number | null | undefined): string | null {
    const d = at != null ? new Date(at) : null;
    return d && Number.isFinite(d.getTime()) ? formatDate(d, 'day-month-year') : null;
}

/** When a Ledger row was, from the node's time (`at`); the example rows in preview say it in words already. */
function rowWhen(item: { at?: string | number | null; timestamp?: string }): string {
    return dayOf(item.at) ?? item.timestamp ?? '';
}

/** The card, opened from the Wallet. "Held in trust" is on it only where deals are on: read as it opens. */
function LedgerHowBeans({ colors, onClose }: { colors: AppColors; onClose: () => void }) {
    const deals = useReaderFeatures().effective?.escrow !== false;
    return <HowBeansSheet visible deals={deals} colors={colors} onClose={onClose} />;
}

export default function LedgerScreen() {
    // Large "Ledger" title above the page's one list; folds away once the list scrolls. The
    // profile/balance bar, cards and Levels/Wallet switch are the top of that list (#1633).
    const pageTitle = useCollapsingTitle();
    const listRef = useRef<any>(null);
    useTabRetapScrollTop(listRef);
    const { theme, colors, set } = useTheme();
    const { identity } = useIdentity();
    // On a node that previews Beans (the showcase, DESIGN-global-showcase-fable §1 row 3), Example Valley's ledger.
    // The same screen either way: in preview it reads Example Valley (components/showcase/sample-screens.ts) instead of
    // the node, and every press that would move Beans or export opens the marker's sheet. Until the phone's copy of the
    // node's profile is read (a moment, no network) the mode is unknown and the screen asks the node nothing: a preview
    // never asks for the reader's own ledger first.
    const beansMode = useShowcaseModeOnceKnown('beans');
    // How Beans work at the Wallet's foot (DESIGN-money-words §2.5): where Beans are live, so never in a preview.
    const [showHowBeans, setShowHowBeans] = useState(false);
    const preview = beansMode === 'preview';
    // Each load's answers land only while it is the latest: one begun under another mode never draws over the sample.
    const loadGen = useRef(0);
    const [sheetOpen, setSheetOpen] = useState(false);

    // Tiers are recognition milestones; where each starts comes from @beanpool/core TIER_LEVELS.
    // `min` = the credit that earns the tier (what they did, never the known grant). Levels are merit badges, not
    // tied to a floor. Only presentation lives here. The blurbs and perks are word() keys, put through t() where
    // they are shown.
    const TIERS = useMemo(() => {
        const look: Record<TierName, { tone: { fg: string; bg: string; border: string }; blurb: WordKey; perks: WordKey[] }> = {
            Newcomer: { tone: colors.trust.newcomer,
                blurb: word("Welcome. From day one you can browse, trade, receive credits and invite others — your first completed trade (or a community vouch) opens your credit line."),
                perks: [word('Browse & trade the marketplace'), word('Receive credits'), INVITE_PERK, word('Send credits after first trade (needs positive balance)')] },
            Resident: { tone: colors.trust.resident,
                blurb: word("Recognised by the community for the value you bring. A level is recognition only: it gives no credit."),
                perks: [word('Recognised as a community Resident'), INVITE_PERK] },
            Steward: { tone: colors.trust.steward,
                blurb: word("A trusted trader with a broad circle of partners, recognised by the community. A level is recognition only: it gives no credit."),
                perks: [word('Trusted-trader recognition')] },
            Elder: { tone: colors.trust.elder,
                blurb: word("A pillar of the commons, with the community's highest recognition. A level is recognition only: it gives no credit."),
                perks: [word('Recognised as a community Elder')] },
        };
        return TIER_LEVELS.map(lvl => {
            const { tone, blurb, perks } = look[lvl.name];
            // A level's own card is bigger than its chip and holds grey words. Newcomer's chip is the quiet one, whose
            // dark ground is too light under those words (2.7:1): its card stands on the sunken row, with a plain edge.
            const quiet = lvl.name === 'Newcomer';
            return { name: lvl.name, emoji: lvl.emoji, color: tone.fg, bg: tone.bg, border: tone.border,
                ground: quiet ? colors.surface.subtle : tone.bg, edge: quiet ? colors.border.strong : tone.border,
                min: lvl.minCredit, blurb, perks: perks.map(words => ({ words })) };
        });
    }, [colors]);

    const [heldTxns, setTxns] = useState<any[] | null>(NO_TXNS);
    // The latest transactions read failed: the list keeps what it had and says so, with Try again (core walletListView).
    const [txnsReadFailed, setTxnsReadFailed] = useState(false);
    // This phone's block list for this account: Beans from someone on it show the neutral line, not their note.
    const [blocked, setBlocked] = useState<ReadonlySet<string>>(new Set());
    const [heldBalance, setBalanceState] = useState<any>(NO_BALANCE);
    // Whether what is held is Example Valley's. It is drawn only in preview: a preview that turns live while the screen
    // is open (an operator's switch, or the reader's own set from /me) never shows the sample's 85 Beans or rows as the
    // member's own until the member's own land (review of #1852, finding 2).
    const [heldSample, setHeldSample] = useState(false);
    const balanceState = heldSample === preview ? heldBalance : NO_BALANCE;
    const txns = heldSample === preview ? heldTxns : NO_TXNS;
    // What the list draws: Example Valley's rows in preview, else the member's own as last read (core walletListView). With no
    // account on this phone nothing is read: none, as before, never a wait that doesn't end.
    const listView = walletListView(preview || identity?.publicKey ? txns : [], preview ? false : txnsReadFailed);
    // The credit card waits for the member's own line (round 2 of #3134): before it is read, or with none of the node's
    // figures on this phone yet (getBalance's `lineKnown: false`, a first open, or `balanceKnown: false`, a copy just made or
    // cleared), an answer reads as "no credit line yet" and "+0", which is untrue for most.
    const creditUnread = balanceState === NO_BALANCE || balanceState.lineKnown === false || balanceState.balanceKnown === false;
    // The latest read of the balance failed (this phone's copy, or the node behind it). What that says is core's
    // walletBalanceView, as on the web: with no figure held the credit card couldn't be read; with one, "Couldn't update your
    // balance." under it, until a read answers (Marty, 27 Dec: "phone stale balance").
    const [balanceReadFailed, setBalanceReadFailed] = useState(false);
    const balanceView = walletBalanceView(!creditUnread, !preview && balanceReadFailed);
    // Each balance read is numbered as it starts, and says how it ended unless one started after it already has: a slow read
    // from before a send never clears what the read after that send says, nor the other way round.
    const balanceReads = useRef({ asked: 0, ended: 0 });
    const balanceReadEnded = (read: number, answered: boolean) => {
        if (read < balanceReads.current.ended) return;
        balanceReads.current.ended = read;
        setBalanceReadFailed(!answered);
    };
    // The same, for every figure drawn from the standing: with none read, each is a dash (core standingFigure) and no level is
    // claimed, never 0 and never Newcomer for a member who may be a Steward (re-walk of 26 Dec 2026, Also seen 1; the web too).
    const standingUnread = creditUnread && !preview;
    /** A figure from the standing, or the dash while it is unread. */
    const fromStanding = (c: number): string => standingFigure(standingUnread ? null : c);
    // "What people who give credit see" (slice C6) is asked of the node only where credit lives: a community whose Beans are
    // live for this reader (never a preview, read-only or hidden: the worldwide community's are a preview, a node with Beans
    // off hides them), with no further profile read. The node still decides: it answers 404 anywhere else, and the card then
    // draws nothing. Asked once the member's own balance has been read (not the empty one before it), so it is read once at
    // open and again only when the balance moves.
    const creditSeen = beansMode === 'live' && balanceState !== NO_BALANCE;
    // Your name and picture in this community (utils/use-own-profile.ts), as the header and My Profile draw them. Never
    // read while the mode is unknown or in preview, where the card is Example Valley's member and not yours.
    const own = useOwnProfile(beansMode !== undefined && !preview);
    const [activeTab, setActiveTab] = useState<'trust' | 'financials'>('trust');
    // Where the list is and where the tab bar sits in it. Switching tab from below the tab bar (Send from Levels)
    // brings the tab bar to the top, so the other tab opens at its start; from above it, the list stays put.
    const scrollY = useRef(0);
    const tabBarY = useRef(0);
    const onListScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        scrollY.current = e.nativeEvent.contentOffset.y;
        pageTitle.onScroll(e);
    };
    const firstTab = useRef(true);
    React.useEffect(() => {
        if (firstTab.current) { firstTab.current = false; return; }
        if (scrollY.current > tabBarY.current) listRef.current?.scrollToOffset({ offset: tabBarY.current, animated: false });
    }, [activeTab]);
    const [selectedLevel, setSelectedLevel] = useState<number | null>(null); // Levels shelf: null → follows current tier
    const [heldEscrow, setEscrowTotal] = useState(0);
    // The sample's In Escrow is held like its balance: never drawn as the member's own once the screen turns live.
    const escrowTotal = heldSample === preview ? heldEscrow : 0;
    const [pledgeHistory, setPledgeHistory] = useState<any[]>([]);
    const [exporting, setExporting] = useState(false);

    const [showBalanceInfo, setShowBalanceInfo] = useState(false);
    const [showCommonsInfo, setShowCommonsInfo] = useState(false);
    const [showCirculationInfo, setShowCirculationInfo] = useState(false);
    const [showTrustInfo, setShowTrustInfo] = useState(false);
    const [trustInfoTab, setTrustInfoTab] = useState<'levels' | 'perks'>('levels');
    // The sheet a tap on the credit card opens, "Your Beans and your credit line" (slice R2).
    const [showCreditSheet, setShowCreditSheet] = useState(false);
    const [myVouching, setMyVouching] = useState<MyVouching | null>(null);
    // The node this budget was read from: the panel's Ask for more asks the same one.
    const [vouchAnchor, setVouchAnchor] = useState<string | null>(null);
    const [showBudgetModal, setShowBudgetModal] = useState(false);

    const [showSend, setShowSend] = useState(false);
    const [members, setMembers] = useState<{ publicKey: string; callsign: string }[]>([]);
    const [sendTo, setSendTo] = useState('');
    const [sendAmount, setSendAmount] = useState('');
    const [sendMemo, setSendMemo] = useState('');
    const [sending, setSending] = useState(false);
    const [sendError, setSendError] = useState<string | null>(null);
    const [sendSuccess, setSendSuccess] = useState(false);
    // The line of the action the node took, set by that action's own answer: "✓ Sent 20 Beans to Rob" (core sentLine, the web's
    // words; bug sweep B2, S11) or "✓ Given!". Never read off the tab the form is on when it is drawn.
    const [okWords, setOkWords] = useState<string | null>(null);
    React.useEffect(() => {
        if (!sendSuccess) return;
        const timer = setTimeout(() => {
            setSendSuccess(false);
            setShowSend(false);
        }, 1500);
        return () => clearTimeout(timer);
    }, [sendSuccess]);
    const [memberSearch, setMemberSearch] = useState('');
    const [showMemberPicker, setShowMemberPicker] = useState(false);
    // Send asked for by another page of this app (Learn's "Thank {name}", K8): handed over in memory (utils/send-handoff.ts),
    // never read from the route, which a link from outside the app can fill. Taken at focus; opened once the figures are read.
    const [sendAsk, setSendAsk] = useState<SendRequest | null>(null);
    // The enterprise an enterprise's page asked Send for (stall slice 3), as the node's read of it named it: shown on the form
    // while it is the recipient, with its logo; never the Credit line tab beside it.
    const [sendEnterprise, setSendEnterprise] = useState<{ publicKey: string; name: string; avatarUrl: string | null } | null>(null);
    // Whether the member's own figures have been read (getBalance answered), so Send's gate reads them, not the empty start.
    const [balanceRead, setBalanceRead] = useState(false);
    // The Credit line tab beside Beans on Send (slice G1, utils/credit-gift.ts): the node's answer at each load, never a
    // copy; null (or not offered) is no tab. `sendKind`: which tab the form is on. Never read in preview (loadData,
    // openSend and handleGift return first there), and never drawn there (giftTab).
    const [giftOffer, setGiftOffer] = useState<CreditGiftOffer | null>(null);
    const [sendKind, setSendKind] = useState<'beans' | 'credit'>('beans');
    // A Send or a gift whose answer was lost (utils/payment-hold.ts): what was typed stays, and Confirm stays off until the
    // node has been read again (walk of 26 Dec, "Also seen" 2: "Give credit line" stayed live, one tap from a second gift).
    const payHold = usePaymentHold();
    // Each read of the gift offer, and each gift that answered, counts here: an offer read asked before the latest of them
    // never lands. It would hold the line from before a gift, and a gift held after it would read that gift's fall as its
    // own (review of #3476, ledger.tsx:653: a false "✓ Given!").
    const giftOfferSeq = useRef(0);
    const readGiftOffer = (still: () => boolean = () => true) => {
        const seq = ++giftOfferSeq.current;
        getCreditGiftOffer().then((offer) => { if (seq === giftOfferSeq.current && still()) setGiftOffer(offer); }).catch(() => {});
    };

    // Labels drawn in capitals are written in capitals in the words themselves (never textTransform, which upper-cases a
    // translation by the phone's rules, not its language's).
    const styles = useStyles(({ colors }) => StyleSheet.create({
        root: { flex: 1, backgroundColor: colors.surface.page },

        // Top bar
        // Wraps: at 320 dp and 1.3x text the name with its level chip and the balance don't fit side by side, and the figure
        // drew over the chip. The balance takes its own line then, still against the right edge.
        topBar: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: colors.surface.card, borderBottomWidth: 1, borderBottomColor: colors.border.default },
        // The figure couldn't be updated: its line goes on under it as one card, at its right, the words and the button side
        // by side or, in a longer language or at large text, one under the other.
        topBarOverStale: { paddingBottom: 4, borderBottomWidth: 0 },
        balanceStale: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', columnGap: 12, paddingHorizontal: 16, paddingBottom: 4, backgroundColor: colors.surface.card, borderBottomWidth: 1, borderBottomColor: colors.border.default },
        balanceStaleText: { fontSize: 13, lineHeight: 18, color: colors.text.body, textAlign: 'right', flexShrink: 1 },
        balanceStaleRetry: { minHeight: 44, justifyContent: 'center' },
        howBeansDoor: { minHeight: 48, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 12, marginTop: 8 },
        howBeansDoorText: { fontSize: 14, fontWeight: '600', color: colors.text.secondary, textAlign: 'center' },
        balanceStaleRetryText: { fontSize: 13, fontWeight: '800', color: colors.feedback.info.fg, textDecorationLine: 'underline' },
        // Shrinks and never grows: Yoga gives a row's one child that does both a starting width of 0, and the row never wraps.
        profileChunk: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
        profileText: { flexShrink: 1 },
        avatarRing: { width: 56, height: 56, borderRadius: 28, borderWidth: 2.5, borderColor: colors.brand.primary, overflow: 'hidden', shadowColor: colors.brand.primary, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.2, shadowRadius: 4, elevation: 3 },
        profileName: { fontSize: 17, fontWeight: '800', color: colors.text.heading, marginBottom: 3 },
        tierChip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, borderWidth: 1, alignSelf: 'flex-start' },
        tierChipEmoji: { fontSize: 12, marginRight: 4 },
        tierChipText: { fontSize: 11, fontWeight: '700' },

        // Big balance — the whole point of this page
        balanceChunk: { alignItems: 'flex-end', paddingLeft: 8, marginLeft: 'auto' },
        bigBalance: { fontSize: 34, fontWeight: '900', letterSpacing: -1 },
        balanceWord: { fontSize: 10, fontWeight: '800', color: colors.text.muted, letterSpacing: 1.5, marginTop: 0 },

        pos: { color: colors.brand.primary },
        neg: { color: colors.feedback.danger.fg },

        // Tab bar
        tabBar: { flexDirection: 'row', backgroundColor: colors.surface.card, borderBottomWidth: 1, borderBottomColor: colors.border.default },
        tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 13, borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
        tabActive: { borderBottomColor: colors.accent.primary },
        tabText: { fontSize: 13, fontWeight: '600', color: colors.text.muted },

        // ── Trust Tab ──
        tierHero: { borderRadius: 20, padding: 20, borderWidth: 1, marginBottom: 16 },
        tierHeroLabel: { fontSize: 10, fontWeight: '800', color: colors.text.secondary, letterSpacing: 1 },
        tierHeroName: { fontSize: 30, fontWeight: '900', letterSpacing: -0.5 },
        levelBadge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, borderWidth: 1 },
        levelBadgeText: { fontSize: 13, fontWeight: '800' },
        progressBg: { height: 10, backgroundColor: colors.border.default, borderRadius: 5, overflow: 'hidden' },
        progressFill: { height: '100%', borderRadius: 5 },
        progressLabel: { fontSize: 11, color: colors.text.secondary, fontWeight: '600' },
        // Journey-to-Elder bar
        journeyTrack: { height: 10, backgroundColor: colors.border.default, borderRadius: 5, position: 'relative', marginTop: 6 },
        journeyFill: { position: 'absolute', left: 0, top: 0, height: 10, borderRadius: 5 },
        journeyTick: { position: 'absolute', top: -2, alignItems: 'center', width: 16, marginLeft: -8 },
        journeyTickMark: { width: 2, height: 14, backgroundColor: colors.border.strong, borderRadius: 1 },
        journeyTickEmoji: { fontSize: 12, marginTop: 2 },
        perksRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 },
        // A pill longer than the row (a longer language at 1.3x text) wraps its words inside it, never past the edge.
        perkPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1, maxWidth: '100%' },
        perkText: { fontSize: 12, fontWeight: '700', flexShrink: 1 },

        // Standing hero
        heroInfo: { position: 'absolute', top: 14, right: 14, zIndex: 2 },
        heroSub: { fontSize: 12, fontWeight: '600', color: colors.text.secondary, marginTop: 3 },
        heroProgressRow: { marginTop: 16 },
        heroProgressText: { fontSize: 13, color: colors.text.body, fontWeight: '600' },

        // Medallion shelf — every level at a glance
        shelf: { flexDirection: 'row', gap: 8, marginBottom: 18 },
        shelfItem: { flex: 1, alignItems: 'center', paddingVertical: 12, paddingHorizontal: 2, borderRadius: 16, borderWidth: 1.5, borderColor: 'transparent', backgroundColor: colors.surface.card },
        shelfName: { fontSize: 11, fontWeight: '800', marginTop: 6 },
        shelfState: { fontSize: 9, fontWeight: '600', color: colors.text.muted, marginTop: 2 },

        // Selected-level detail card
        detailCard: { backgroundColor: colors.surface.card, borderRadius: 18, padding: 18, marginBottom: 20, borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 2 },
        detailHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
        detailName: { fontSize: 20, fontWeight: '900', letterSpacing: -0.3 },
        detailStatePill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, borderWidth: 1 },
        detailStateText: { fontSize: 11, fontWeight: '800' },
        detailBlurb: { fontSize: 13, color: colors.text.body, lineHeight: 19, marginBottom: 14 },
        detailFloorRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surface.app, borderRadius: 12, padding: 12, marginBottom: 14, borderWidth: 1, borderColor: colors.border.default },
        detailFloorLabel: { flex: 1, fontSize: 13, color: colors.text.secondary, fontWeight: '600' },
        detailFloorVal: { fontSize: 20, fontWeight: '900', fontVariant: ['tabular-nums'] },
        detailPerkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 7 },
        detailPerkText: { flex: 1, fontSize: 13, color: colors.text.body, lineHeight: 18 },
        detailNote: { fontSize: 11, color: colors.text.muted, fontStyle: 'italic', marginTop: 8, lineHeight: 16 },

        pathCard: { backgroundColor: colors.surface.card, borderRadius: 16, padding: 16, marginBottom: 20, borderWidth: 1, borderColor: colors.border.default, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 2 },
        pathTitle: { fontSize: 13, fontWeight: '700', color: colors.text.heading, marginBottom: 14, flexShrink: 1 },
        pathRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-evenly' },
        pathOption: { alignItems: 'center', flex: 1, minWidth: 0 },
        pathNumber: { fontSize: 32, fontWeight: '900', lineHeight: 36 },
        pathLabel: { fontSize: 11, color: colors.text.secondary, fontWeight: '600', marginTop: 2, textAlign: 'center' },
        pathOr: { fontSize: 11, color: colors.border.strong, fontWeight: '600' },
        pathGap: { fontSize: 18, fontWeight: '900', color: colors.text.heading, marginTop: -6, marginBottom: 6 },
        pathHint: { fontSize: 12, color: colors.text.secondary, lineHeight: 18, marginBottom: 14 },
        pathLeverTag: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5, marginTop: 2, textAlign: 'center' },

        sectionLabel: { fontSize: 11, fontWeight: '800', color: colors.text.muted, letterSpacing: 1, marginBottom: 10 },

        achieveRow: { flexDirection: 'row', gap: 10, marginBottom: 24 },
        achieveCard: { flex: 1, backgroundColor: colors.surface.card, borderRadius: 14, padding: 12, borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 3, elevation: 1 },
        achieveCount: { fontSize: 24, fontWeight: '900', marginBottom: 1 },
        achieveLabel: { fontSize: 9, fontWeight: '800', color: colors.text.secondary, letterSpacing: 0.5 },
        achieveText: { fontSize: 12, fontWeight: '700' },
        achieveBarBg: { height: 5, borderRadius: 3, overflow: 'hidden', marginBottom: 4 },
        achieveBarFill: { height: '100%', borderRadius: 3 },
        achieveFooter: { fontSize: 9, color: colors.text.muted, fontWeight: '600' },

        ladder: { backgroundColor: colors.surface.card, borderRadius: 16, overflow: 'hidden', marginBottom: 12, borderWidth: 1, borderColor: colors.border.default },
        ladderRow: { padding: 14, paddingLeft: 12, gap: 0, borderBottomWidth: 1, borderBottomColor: colors.surface.subtle, borderColor: 'transparent' },
        ladderDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 2, marginRight: 6 },
        ladderName: { fontSize: 14, fontWeight: '800' },
        ladderReq: { fontSize: 11, color: colors.text.muted, fontWeight: '500', marginBottom: 4 },
        ladderDetail: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 2 },
        ladderDetailText: { fontSize: 11, color: colors.text.secondary, fontWeight: '500', flex: 1 },
        ladderBadge: { fontSize: 10, fontWeight: '700', borderWidth: 1, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
        formula: { fontSize: 11, color: colors.text.muted, fontStyle: 'italic', textAlign: 'center', paddingBottom: 4 },

        // ── Activity Tab ──
        activityContent: { padding: 16, paddingBottom: 100 },
        balanceRow: { flexDirection: 'row', gap: 12, marginBottom: 12 },
        balanceCard: { flex: 1, backgroundColor: colors.surface.card, borderRadius: 16, padding: 16, alignItems: 'center', borderWidth: 1, borderColor: colors.border.default },
        balCardLabel: { fontSize: 12, fontWeight: '600', color: colors.text.secondary, marginBottom: 6 },
        balCardAmount: { fontSize: 22, fontWeight: '800' },
        commonsAmt: { fontSize: 22, fontWeight: '800', color: colors.feedback.warning.fg, flexShrink: 1 },
        balCardSub: { fontSize: 11, color: colors.text.muted, marginTop: 4 },
        // Escrow / forecast / pledge
        infoCard: { backgroundColor: colors.feedback.warning.bg, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.feedback.warning.border },
        infoCardRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
        infoCardLabel: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.feedback.warning.fg },
        infoCardValue: { fontSize: 15, fontWeight: '800', color: colors.feedback.warning.fg } as any,
        infoCardSub: { fontSize: 11, color: colors.text.muted, marginTop: 2 },
        forecastCard: { backgroundColor: colors.accent.tint, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.border.default, gap: 6 },
        forecastDate: { fontSize: 13, fontWeight: '700', color: colors.accent.primary },
        forecastSub: { flex: 1, fontSize: 12, color: colors.text.body }, // on accent.tint: text.secondary is 4.22 there in dark
        forecastAmt: { fontSize: 15, fontWeight: '800', color: colors.accent.primary } as any,
        pledgeSection: { marginBottom: 12 },
        pledgeRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface.card, borderRadius: 10, padding: 12, marginBottom: 6, borderWidth: 1, borderColor: colors.border.default },
        pledgeName: { fontSize: 13, fontWeight: '700', color: colors.text.heading },
        pledgeDate: { fontSize: 11, color: colors.text.muted, marginTop: 2 },
        pledgeAmt: { fontSize: 13, fontWeight: '700', color: colors.feedback.danger.fg },
        // ── Wallet Hero ──
        walletHero: { borderRadius: 20, padding: 20, borderWidth: 1, marginBottom: 16 },
        walletBigBalance: { fontSize: 42, fontWeight: '900', letterSpacing: -2, marginVertical: 8 },
        walletMetricRow: { flexDirection: 'row', backgroundColor: colors.surface.subtle, borderRadius: 14, overflow: 'hidden', marginTop: 16 },
        walletMetric: { flex: 1, alignItems: 'center', minHeight: 44, paddingVertical: 10, gap: 3 },
        walletMetricDivider: { width: 1, backgroundColor: colors.border.default },
        walletMetricVal: { fontSize: 15, fontWeight: '800', color: colors.text.heading },
        walletMetricLabel: { fontSize: 10, fontWeight: '700', color: colors.text.muted, letterSpacing: 0.5, textAlign: 'center' },
        circRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4, gap: 8 },
        circNextDate: { fontSize: 12, fontWeight: '700' as const },
        txnHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, marginBottom: 4, gap: 8 },
        exportBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.surface.subtle, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.border.default },
        exportBtnText: { fontSize: 11, color: colors.text.secondary, fontWeight: '700' },
        exportPreviewRow: { marginBottom: 8 },
        circBox: { backgroundColor: colors.feedback.success.bg, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.feedback.success.border },
        circBoxAmber: { backgroundColor: colors.feedback.warning.bg, borderColor: colors.feedback.warning.border },
        circLabel: { fontSize: 13, fontWeight: '700', color: colors.feedback.success.fg, flexShrink: 1 } as any,
        circRate: { fontSize: 13, fontWeight: '700', color: colors.feedback.success.fg, fontFamily: 'Courier' } as any,
        sendBtn: { paddingVertical: 16, borderRadius: 14, backgroundColor: colors.action.fab, alignItems: 'center', marginBottom: 12 },
        sendBtnOpen: { backgroundColor: colors.border.strong },
        // Cancel on the open button: white was 1.34:1 on the pale grey in light; text.heading is white in dark, as before.
        sendBtnTextOpen: { color: colors.text.heading },
        sendBtnLocked: { backgroundColor: colors.border.default, opacity: 0.7 },
        sendBtnText: { color: colors.text.inverse, fontSize: 15, fontWeight: '800', flexShrink: 1, textAlign: 'center' },
        sendForm: { backgroundColor: colors.surface.app, borderRadius: 14, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: colors.border.default },
        // Beans / Credit line (G1): two tabs the width of the form, each wrapping its words at 320 dp and 1.3× text.
        kindTabs: { flexDirection: 'row', gap: 8, marginBottom: 10 },
        kindTab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 6, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.surface.card },
        kindTabOn: { backgroundColor: colors.brand.fill, borderColor: colors.brand.fill },
        kindTabText: { fontSize: 14, fontWeight: '700', color: colors.text.secondary, textAlign: 'center', flexShrink: 1 },
        kindTabTextOn: { color: colors.text.inverse },
        giftWords: { fontSize: 13, color: colors.text.body, lineHeight: 19, marginBottom: 10 },
        recipientRow: { backgroundColor: colors.surface.card, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, marginBottom: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
        recipientText: { fontSize: 15, fontWeight: '600', color: colors.text.heading },
        pickerBox: { backgroundColor: colors.surface.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, marginBottom: 10, overflow: 'hidden' },
        pickerSearch: { padding: 12, borderBottomWidth: 1, borderBottomColor: colors.surface.subtle, fontSize: 14, color: colors.text.heading },
        pickerRow: { paddingVertical: 10, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: colors.surface.app },
        pickerRowActive: { backgroundColor: colors.brand.fill },
        pickerName: { fontSize: 14, fontWeight: '700', color: colors.text.heading },
        pickerPk: { fontSize: 11, color: colors.text.muted, fontFamily: 'Courier', marginTop: 2 },
        sendInput: { backgroundColor: colors.surface.card, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, marginBottom: 10, fontSize: 15, color: colors.text.heading },
        taxBreakdown: { backgroundColor: colors.surface.app, borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: colors.border.default },
        breakdownRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4, gap: 8 },
        breakdownLabel: { fontSize: 13, color: colors.text.secondary, fontWeight: '500', flexShrink: 1 },
        breakdownValue: { fontSize: 13, color: colors.text.heading, fontWeight: '700' },
        errBox: { backgroundColor: colors.feedback.danger.bg, borderWidth: 1, borderColor: colors.feedback.danger.border, borderRadius: 10, padding: 10, marginBottom: 10 },
        errText: { color: colors.feedback.danger.fg, fontSize: 13, fontWeight: '700', textAlign: 'center' },
        okBox: { backgroundColor: colors.feedback.success.bg, borderWidth: 1, borderColor: colors.feedback.success.border, borderRadius: 10, padding: 10, marginBottom: 10 },
        okText: { color: colors.feedback.success.fg, fontSize: 13, fontWeight: '700', textAlign: 'center' },
        confirmBtn: { backgroundColor: colors.brand.fill, paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
        confirmBtnOff: { backgroundColor: colors.border.default },
        confirmBtnText: { color: colors.text.inverse, fontSize: 15, fontWeight: '700' },
        // Waiting for a recipient and an amount: the words still read on the grey (white was 1.2:1 there in light).
        confirmBtnTextOff: { color: colors.text.secondary },
        txnRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', backgroundColor: colors.surface.card, borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: colors.border.default },
        txnRowDoor: { minHeight: 44 },
        txnIcon: { width: 38, height: 38, borderRadius: 19, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
        txnIconCredit: { backgroundColor: colors.feedback.success.bg },
        txnIconDebit: { backgroundColor: colors.feedback.danger.bg },
        txnIconQuiet: { backgroundColor: colors.surface.subtle },
        quiet: { color: colors.text.muted },
        txnPeer: { fontSize: 14, fontWeight: '800', color: colors.text.heading, marginBottom: 2 },
        txnMemo: { fontSize: 12, color: colors.text.secondary, marginBottom: 2 },
        txnMemoBlocked: { fontSize: 12, color: colors.text.muted, fontStyle: 'italic', marginBottom: 2 },
        txnTime: { fontSize: 11, color: colors.text.muted },
        txnAmount: { fontSize: 16, fontWeight: '800' },

        // ── Credit Spectrum Bar (ruler/mercury design) ──
        creditBarOuter: { backgroundColor: colors.surface.card, borderBottomWidth: 1, borderBottomColor: colors.border.default, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10 },
        rulerWrap: { height: 88, position: 'relative', marginBottom: 4 },
        // Bar segments: borderRadius set per-segment in JSX for clean straight joins
        rulerSeg: { position: 'absolute', height: 12, top: 24 },
        // Zero line: starts at bar bottom (36) and drops below only
        rulerZeroLine: { position: 'absolute', width: 2, height: 16, top: 36, backgroundColor: colors.text.body, marginLeft: -1 },
        rulerZeroLabel: { position: 'absolute', top: 54, fontSize: 9, fontWeight: '700', color: colors.text.body, textAlign: 'center', width: 16, marginLeft: -8 },
        // Tick wrapper: starts at bar bottom (36)
        rulerTickWrap: { position: 'absolute', alignItems: 'center', top: 36, marginLeft: -16, width: 32 },
        floorChevronTop: { position: 'absolute', top: 8, marginLeft: -8 },
        rulerTickMark: { width: 1, height: 6 },
        rulerTickVal: { fontSize: 8, fontWeight: '600', color: colors.text.secondary, marginTop: 2, textAlign: 'center', width: 32 },
        rulerTickSym: { fontSize: 11, marginTop: 1, textAlign: 'center' },
        rulerSymRing: { marginTop: 1, borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 3, paddingVertical: 0, alignItems: 'center', justifyContent: 'center' },
        rulerYouTag: { fontSize: 7, fontWeight: '900', letterSpacing: 0.5, marginTop: 1 },
        rulerTickRate: { fontSize: 9, fontWeight: '600', color: colors.text.muted, marginTop: 1, textAlign: 'center' },
        rulerZoneRate: { position: 'absolute', top: 54, fontSize: 9, fontWeight: '700', color: colors.text.secondary, textAlign: 'center', width: 40, marginLeft: -20 },
        // Equilibrium note centred below the zero mark
        rulerEquilibriumWrap: { alignItems: 'center', marginTop: 2, marginBottom: 4 },
        rulerEquilibriumText: { fontSize: 12, color: colors.text.body, fontStyle: 'italic', textAlign: 'center', lineHeight: 17 },
        // Bead: 64px centered wrap, label above, circle below — fixed width prevents horizontal drifting
        rulerBeadWrap: { position: 'absolute', alignItems: 'center', width: 64, top: 3, marginLeft: -32 },
        rulerBeadLabel: { fontSize: 12, fontWeight: '800', marginBottom: 3, textAlign: 'center' },
        rulerBead: { width: 16, height: 16, borderRadius: 8, borderWidth: 2.5, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.2, shadowRadius: 3, elevation: 3 },
    }));

    const loadData = () => {
        const gen = ++loadGen.current;
        if (beansMode === undefined) return;
        if (preview) { setBalanceState(sampleBalance()); setTxns(sampleTransactions()); setEscrowTotal(sampleEscrowTotal()); setPledgeHistory([]); setHeldSample(true); return; }
        if (heldSample) { setBalanceState(NO_BALANCE); setTxns(NO_TXNS); setEscrowTotal(0); setHeldSample(false); }
        const latest = <T,>(set: (v: T) => void) => (v: T) => { if (gen === loadGen.current) set(v); };
        if (identity?.publicKey) {
            readGiftOffer(() => gen === loadGen.current);
            // This phone's copy is drawn at once, and the node is asked beside it: a figure it changed reloads the screen
            // (sync_data_updated), and no figure from it means the one drawn is the last there was (balanceView).
            const read = ++balanceReads.current.asked;
            const copied = getBalance(identity.publicKey, { copyOnly: true }).then(latest((answer: any) => {
                setBalanceState(answer);
                // Only real figures count as read: with none on this phone yet, Send's gate would read zeros as "first trade".
                if (answer?.lineKnown !== false && answer?.balanceKnown !== false) setBalanceRead(true);
            })).then(() => true).catch((e) => { console.error(e); return false; });
            const answered = refreshBalanceFromServer(identity.publicKey).then((figures) => isHundredths(figures?.balance_c)).catch(() => false);
            const balanceDone = copied.then(async (drawn) => balanceReadEnded(read, drawn && await answered));
            // A failed read keeps the list it had and says so: never "No transactions yet" (P33). The phone's copy comes at
            // once; a node that then gave no answer leaves the rows and says it couldn't load them (db.ts getTransactions),
            // whichever lands first.
            let nodeMissed = false;
            const missed = () => { nodeMissed = true; latest(setTxnsReadFailed)(true); };
            // The node's answer to it is a read of the member's own rows (core FormRows): once one comes, a Send pays without
            // reading them again first.
            let behind: Promise<void> | undefined;
            const listDone = getTransactions(identity.publicKey, { onNodeMissed: missed, onNodeRows: payHold.ownRowsReading(), onNodeBehind: (rest) => { behind = rest; } }).then(latest((rows: any[]) => { setTxns(rows); setTxnsReadFailed(nodeMissed); })).catch(() => latest(setTxnsReadFailed)(true)).then(() => behind);
            getBlockedUsers().then(list => setBlocked(new Set(list))).catch(() => {});
            getEscrowTotal(identity.publicKey).then(latest(setEscrowTotal)).catch(() => {});
            getPledgeHistory(identity.publicKey).then(latest(setPledgeHistory)).catch(() => {});
            AsyncStorage.getItem('beanpool_anchor_url').then(anchor => {
                if (anchor && identity) {
                    latest(setVouchAnchor)(anchor);
                    askMyVouching(anchor, identity).then(latest(setMyVouching)).catch(() => {});
                }
            }).catch(() => {});
            // Ended once the balance and the list have been read from the node, or couldn't be: what a pull waits for.
            return Promise.all([balanceDone, listDone]);
        }
    };

    // The pull, and Try again under the figure: the Wallet read again, with the sync that brings the deals behind Held in
    // trust, as the Market's and the Commons' pulls. It never touches a payment held after a lost answer (payHold): only a
    // read of the Ledger for that payment lets its form go. In preview nothing is asked of the node.
    const pull = usePullRefresh(() => Promise.all([
        loadData(),
        preview ? undefined : import('../../services/pillar-sync').then(({ requestSync }) => requestSync()),
    ]));

    const handleExport = async () => {
        if (preview) { setSheetOpen(true); return; }
        const anchorUrl = await AsyncStorage.getItem('beanpool_anchor_url');
        if (!anchorUrl || !identity?.publicKey) return;
        setExporting(true);
        try {
            // Signed by the app's request signing (utils/node-request-signing.ts): the node answers with this member's own
            // transactions only (balances and trades are private, 2026-09-28), and says why when it refuses.
            const res = await fetch(`${anchorUrl}/api/ledger/export`);
            if (!res.ok) {
                const refusal = await res.json().catch(() => null);
                throw new Error(refusal?.error || t('Export failed'));
            }
            const { transactionsCsv } = await res.json();
            const path = `${FileSystem.cacheDirectory}beanpool-my-transactions.csv`;
            await FileSystem.writeAsStringAsync(path, transactionsCsv, { encoding: FileSystem.EncodingType.UTF8 });
            await Sharing.shareAsync(path, { mimeType: 'text/csv', dialogTitle: t('Export my transactions') });
        } catch (e: any) {
            Alert.alert(t('Export Failed'), e.message || t('Could not export ledger.'));
        } finally {
            setExporting(false);
        }
    };
    const loadMembers = () => {
        if (preview || beansMode === undefined) return;
        getAllCommunityMembers().then(m => setMembers(m.filter(mm => mm.publicKey !== identity?.publicKey))).catch(console.error);
    };

    const sawLedgerSent = React.useRef(false);

    React.useEffect(() => {
        if (identity?.publicKey && preview && !sawLedgerSent.current) {
            sawLedgerSent.current = true;
            signedRequest('/api/members/preferences', {
                publicKey: identity.publicKey,
                preferences: { saw_ledger: true },
            }).catch(() => {
                sawLedgerSent.current = false;
            });
        }
    }, [identity?.publicKey, preview]);

    useFocusEffect(
        React.useCallback(() => {
            loadData(); loadMembers();
            const asked = takeSendRequest();
            if (asked) setSendAsk(asked);
            const s1 = DeviceEventEmitter.addListener('transaction_completed', loadData);
            const s2 = DeviceEventEmitter.addListener('sync_data_updated', loadData);
            const s3 = DeviceEventEmitter.addListener(BLOCKLIST_UPDATED_EVENT, (list: string[]) => setBlocked(new Set(Array.isArray(list) ? list : [])));
            return () => { s1.remove(); s2.remove(); s3.remove(); };
        }, [identity, beansMode])
    );

    // The typed amount, read once (core parseHundredths): whole hundredths of a Bean, never a float, so what handleSend sends
    // is exactly what "Recipient receives" shows. At most two decimals, as the node takes it.
    const sendRead = parseHundredths(sendAmount);

    const handleSend = async () => {
        if (preview) return;
        if (!sendTo || !sendAmount || !identity?.publicKey) return;
        // The amount as the confirmation line shows it (sendRead): the language's decimal mark, never parseFloat's "12,5" → 12.
        // What could be a thousand ("1.000" in French) is refused in words that say so; anything else not an amount, as before.
        if (!sendRead.ok && isAmbiguousAmount(sendRead.refusal)) { setSendError(amountRefusalWords(sendRead.refusal)); return; }
        // To the cent, as the node takes it: 1.234 is refused here, in words, before anything is sent.
        if (!sendRead.ok && sendRead.refusal === 'too-many-decimals') { setSendError(t('The amount is a number of Beans above 0, to the cent.')); return; }
        if (!sendRead.ok || sendRead.value <= 0) { setSendError(t('Enter a valid amount')); return; }
        const amount_c = sendRead.value;
        // Sends are positive-balance only — you can only send beans you actually hold. Your credit
        // line (overdraft) is for trading, not for gifting yourself into debt.
        if (amount_c > balanceState.balance_c) {
            setSendError(t('You can only send Beans you hold — your balance is {balance}.', { balance: beansAmount(balanceState.balance_c) }));
            return;
        }
        if (payHold.held) return;
        setSending(true); setSendError(null); setSendSuccess(false);
        // Named before the form is cleared: who the node was asked to send to.
        const sentTo = recipientName ?? null;
        const from = identity.publicKey;
        const to = sendTo;
        // Every row of the member's from before the press must be known (core FormRows): the copy may lack some (a Send held
        // and then found, before a restart), so until the node has answered the Wallet's read since the screen opened and
        // since its last lost answer, they are read now, and Send pays only once the node answers.
        if (!payHold.rowsKnown() && !(await payHold.readOwnRows(() => readNodeTransactions(from)))) {
            setSendError(t(HOLD_WORDS.notRead));
            setSending(false);
            return;
        }
        // The rows the copy held at the press (none of them is this payment), read beside the send, the rows this screen's
        // reads were handed (a Send held and then found isn't in the copy yet), and the press's time.
        const seenBefore = sentTransactionIds(from).catch(() => [] as string[]);
        const readBefore = payHold.seenNow();
        const pressedAt = Date.now();
        const sent = () => {
            setSendError(null);
            setOkWords(sentLine(amount_c, sentTo));
            setSendSuccess(true);
            setSendTo(''); setSendEnterprise(null); setSendAmount(''); setSendMemo(''); setMemberSearch('');
            loadData();
        };
        try {
            const answer = await sendTransfer(from, to, amount_c, sendMemo || '');
            payHold.answered(answer?.transaction ?? null);
            hapticSuccess();
            sent();
        } catch (e: any) {
            hapticWarning();
            if (paymentAnswerLost(e)) {
                // No payment id: it may have paid. The form keeps what was typed, Confirm stays off, and the node's Ledger
                // is read: there, it says it was sent; not there after a read that answered, Confirm comes back on.
                payHold.hold(
                    async () => {
                        const rows = await payHold.readOwnRows(() => readNodeTransactions(from));
                        return transferInRows({ from, to: [to], amount_c, pressedAt, seen: new Set([...(await seenBefore), ...readBefore]) }, rows);
                    },
                    { went: sent, notThere: () => setSendError(t(HOLD_WORDS.notThere)) },
                );
                return;
            }
            // A refusal: the node's words (paymentFailedWords: never "try again" for a lost answer).
            setSendError(paymentFailedWords(e, t('Transfer failed')));
        } finally { setSending(false); }
    };

    // The Credit line tab: the node checks every rule and answers a refusal in its own sentence, shown as it comes.
    const handleGift = async () => {
        if (preview) return;
        if (!sendTo || !sendAmount || !identity?.publicKey) return;
        if (!sendRead.ok && isAmbiguousAmount(sendRead.refusal)) { setSendError(amountRefusalWords(sendRead.refusal)); return; }
        if (!sendRead.ok) { setSendError(t('Enter a valid amount')); return; }
        if (payHold.held) return;
        setSending(true); setSendError(null); setSendSuccess(false);
        const amount_c = sendRead.value;
        // The credit line someone gave them, as the node said at the last read: a gift is taken from it (utils/payment-hold.ts).
        const roomBefore = giftOffer?.room;
        const given = () => {
            setSendError(null);
            setOkWords(t('✓ Given!'));
            setSendSuccess(true);
            setSendTo(''); setSendAmount(''); setMemberSearch('');
            loadData();
        };
        try {
            // Whole hundredths (a gift is whole Beans: the node refuses any other figure in its own words).
            const answer = await giveCreditLine(identity.publicKey, sendTo, amount_c);
            // The node's own room and canGive from its answer, before anything reads the offer again: the next gift's room
            // before, and the button's figure (utils/payment-hold.ts offerAfterGift). A read asked before this never lands.
            giftOfferSeq.current++;
            setGiftOffer((offer) => offerAfterGift(offer, answer));
            hapticSuccess();
            given();
        } catch (e: any) {
            hapticWarning();
            if (paymentAnswerLost(e)) {
                // As a lost Send: held until the node is read; the gift went if the line someone gave them fell by it.
                payHold.hold(
                    async () => {
                        if (typeof roomBefore !== 'number') return 'unread';
                        const seq = ++giftOfferSeq.current;
                        const after = await getCreditGiftOffer();
                        // The node's offer now is the next gift's room before, whatever this read says of this one.
                        if (after && seq === giftOfferSeq.current) setGiftOffer(after);
                        return giftInOffer(roomBefore, amount_c, after);
                    },
                    { went: given, notThere: () => setSendError(t(HOLD_WORDS.notThere)) },
                );
                return;
            }
            setSendError(paymentFailedWords(e, t('Transfer failed')));
        } finally { setSending(false); }
    };

    // Open the Send flow from anywhere (Levels hero or Wallet). Surfaces the form in the Wallet tab. With Beans locked
    // and part of the credit line to give, it opens on the Credit line tab.
    /** Why Beans can't go yet, in today's words: the first trade, else a positive balance. */
    const sayCantSendYet = () => {
        // No standing read: no reason is known, so none is given (the credit card says it is being read, or couldn't be).
        if (sendGate === 'unread') return;
        if (sendGate === 'needsTrade') {
            Alert.alert(
                t('First trade required'),
                t('Direct sends are unlocked after your first completed trade on the Marketplace, and require a positive balance.'),
                [{ text: t('OK') }]
            );
        } else {
            Alert.alert(
                t('Positive balance required'),
                t('You can only send beans you currently hold — direct sends require a positive balance.'),
                [{ text: t('OK') }]
            );
        }
    };
    const openSend = async () => {
        if (preview) { setSheetOpen(true); return; }
        if (!canSend && !giftOpen) {
            sayCantSendYet();
            return;
        }
        const url = await AsyncStorage.getItem('beanpool_anchor_url');
        if (!url) {
            Alert.alert(t('Not Connected'), t('Connect to a community first.'), [{ text: t('Cancel') }, { text: t('Connect'), onPress: () => router.push({ pathname: '/(tabs)/settings', params: { section: 'advanced' } }) }]);
            return;
        }
        loadMembers();
        setActiveTab('financials');
        setSendError(null); setSendSuccess(false);
        setSendKind(canSend ? 'beans' : 'credit');
        setShowSend(true);
        readGiftOffer();
    };

    /**
     * Send asked for by another page of this app with a recipient and a note (Learn's "🫘 Thank {name}", K8;
     * DESIGN-local-knowledge-fable.md §3.7): the Beans form with both filled in, each changeable, once the member's figures are
     * read. The recipient is named only as this community's member list names them, by key (the phone's copy, else their card
     * read from the node by key): a key the list doesn't hold opens no form. A member who can't send Beans yet reads today's
     * words and no form. Nothing else about sending changes.
     */
    const openSendFor = ({ to, note, name, avatarUrl, enterprise }: SendPrefill) => {
        if (!canSend) { sayCantSendYet(); return; }
        setSendEnterprise(enterprise ? { publicKey: to, name, avatarUrl: avatarUrl ?? null } : null);
        setSendTo(to);
        setSendMemo(note);
        setSendAmount('');
        loadMembers();
        setActiveTab('financials');
        setSendError(null); setSendSuccess(false);
        setSendKind('beans');
        setShowSend(true);
        readGiftOffer();
    };
    /** The request as the member list names its recipient (and that list, for the form's name); null when it holds no such member. */
    const fromMemberList = async (ask: SendRequest): Promise<SendPrefill | null> => {
        const me = identity?.publicKey;
        let held = await getAllCommunityMembers().catch(() => [] as { publicKey: string; callsign: string }[]);
        let prefill = sendPrefill(ask, held, me);
        if (!prefill && ask.to !== me && (await fetchCardByKey(ask.to)) === 'fetched') {
            held = await getAllCommunityMembers().catch(() => []);
            prefill = sendPrefill(ask, held, me);
        }
        if (prefill) setMembers(held.filter(m => m.publicKey !== me));
        return prefill;
    };
    /** An enterprise's request (stall slice 3), as the node's own read of that enterprise names it, by key; null for nobody. */
    const fromEnterprise = async (ask: SendRequest): Promise<SendPrefill | null> => {
        const detail = await getTreasuryDetail(ask.to).catch(() => null);
        return enterprisePrefill(ask, detail, identity?.publicKey);
    };
    React.useEffect(() => {
        if (!sendAsk || beansMode === undefined || (!preview && !balanceRead)) return;
        const ask = sendAsk;
        setSendAsk(null);
        if (preview) { setSheetOpen(true); return; }
        if (!identity?.publicKey || ask.to === identity.publicKey) return;
        (ask.enterprise ? fromEnterprise(ask) : fromMemberList(ask)).then((prefill) => { if (prefill) openSendFor(prefill); }).catch(() => {});
    }, [sendAsk, beansMode, preview, balanceRead]);

    // Trust calculations (value-based)
    const earned = balanceState.earnedCredit_c || 0;   // from the saturating value curve (hundredths)
    // The level and the trust figure behind it, from one source (memberLevel, @beanpool/core): the node's tier name and
    // its tierCredit, the credit that tier is read from (what they did, never the known grant), so the badge above and the
    // Levels card show one level. CREDIT_BASE_FLOOR − floor only from a node that sends no tierCredit.
    const level = memberLevel(balanceState);
    const totalCredit = level.credit;
    const ec = totalCredit;                            // "trust" shown to the user
    const notEarned = Math.max(0, totalCredit - earned); // grants — fixed, not grown by trading
    const qualifiedValue = balanceState.qualifiedValue_c || 0;
    const avgRating = balanceState.avgRating || 0;
    const reviewCount = balanceState.reviewCount || 0;
    // Send's gate from the standing last read (core walletSendGate): Beans held AND at least 1 completed trade. With none read
    // (the card's shape, or its read failed) it is `unread`: Send names no reason it cannot know, never "needs 1 completed
    // trade" for a member who has one (owed web walk, 25 Dec 2026; the web's Ledger the same).
    const sendGate = walletSendGate(creditUnread ? null : balanceState);
    const canSend = sendGate === 'open';
    // The Credit line tab is there when the node offers it (0 in the owner's setting: never), and opens Send on its own
    // when the node says part of the line can be given now.
    // Send to an enterprise is Beans held only: no Credit line tab beside it (the node refuses a credit line to one, 409).
    const toEnterprise = !!sendEnterprise && sendEnterprise.publicKey === sendTo;
    const giftTab = !preview && giftOffer?.offered === true && !toEnterprise;
    const giftOpen = giftTab && (giftOffer?.canGive ?? 0) > 0;
    // The small Send pill's words (core walletSendPill, as on the web): part of the credit line open to give says so before
    // an unread standing says "Send Beans", since its press opens the Credit line form (review of #3467).
    const sendPill = walletSendPill(sendGate, giftOpen);
    // The Wallet's Send: locked only when neither Beans nor part of the credit line can go, and never while the form is
    // open, so a member who has just given all they could closes it with Cancel (round 2 of #2912, as on the web).
    const sendLocked = !canSend && !giftOpen && !showSend;
    const sendLabel = showSend ? t('Cancel')
        : sendLocked ? (sendGate === 'unread' ? t('Send Beans') : sendGate === 'needsTrade' ? t('Send Beans (needs 1 completed trade)') : t('Send Beans (needs positive balance)'))
        : canSend ? t('Send Beans') : t('Give part of your credit line');
    // Closes Send. An enterprise chosen as the recipient goes with it (review of #3419): left behind, it keeps the Credit line
    // away after the form is gone, so a member whose Beans held ran out read a locked Send for the rest of the session.
    const closeSend = () => {
        setShowSend(false); setSendError(null); setSendSuccess(false);
        if (toEnterprise) setSendTo('');
        setSendEnterprise(null);
    };
    const ts = balanceState.trustStats;
    const uniquePartners = ts?.uniquePartners || 0;

    const tierIdx = level.index;
    // The credit line the member actually has (the node's floor), shown beside the level: a level, and a badge an owner
    // or admin gave above all, is recognition only and gives none (Marty, 12 Nov 2026: "tiers badge only").
    const creditLine = creditLineOf(balanceState.floor_c) ?? 0;
    const tier = TIERS[tierIdx];
    const nextTier = TIERS[tierIdx + 1] || null;
    const ELDER_MIN = TIERS[TIERS.length - 1].min;
    const journeyPct = ELDER_MIN > 0 ? Math.min(1, totalCredit / ELDER_MIN) : 1; // progress toward Elder
    const creditsToNext = nextTier ? Math.max(0, nextTier.min - totalCredit) : 0;

    // Value needed for the next tier: invert the curve for the earned credit that tier
    // requires (grants are fixed), minus the value already traded. Then translate
    // to a rough "new partners" count (value with any one partner is diversity-capped).
    const targetEarned = nextTier ? Math.max(0, nextTier.min - notEarned) : 0;
    const valueToNext = nextTier ? Math.max(0, valueForEarned(targetEarned) - qualifiedValue) : 0;
    const partnersToNext = nextTier && Number.isFinite(valueToNext)
        ? Math.max(1, Math.ceil(valueToNext / PER_COUNTERPARTY_CAP)) : 0;

    // Level → coin-badge key (for the new SVG TrustBadge medallions).
    const LEVEL_KEYS: TrustLevel[] = ['newcomer', 'resident', 'steward', 'elder'];
    const levelKey = LEVEL_KEYS[tierIdx] || 'newcomer';
    // Which level the Levels shelf is inspecting (defaults to your current tier until you tap another).
    const selLevel = selectedLevel ?? tierIdx;

    // ⚡ Bolt: Pre-compute Map to convert O(M) member lookups on render cycles into O(1) constant-time retrievals
    const membersMap = useMemo(() => new Map(members.map(m => [m.publicKey, m])), [members]);
    const selectedMember = sendTo ? membersMap.get(sendTo) : undefined;
    // The name the form shows: the member list's, or the enterprise's as the node's read named it (stall slice 3).
    const recipientName = selectedMember?.callsign ?? (toEnterprise ? sendEnterprise?.name : undefined);
    const filteredMembers = members.filter(m => m.callsign.toLowerCase().includes(memberSearch.toLowerCase()));

    // Credit position is now the reusable <CreditBar> component (zero-centred, anchored scale).
    // The old inline spectrum slider was removed in the ledger redesign.



    // ─── Levels Tab ──────────────────────────────────────────────────────────
    const renderTrustTab = () => {
        const sel = TIERS[selLevel];
        const selReached = !standingUnread && tierIdx >= selLevel;
        const selCurrent = !standingUnread && tierIdx === selLevel;
        const selNeeded = Math.max(0, sel.min - ec);
        return (
        <View>

            {/* ── Standing hero ── */}
            <View style={[styles.tierHero, standingUnread ? { borderColor: colors.border.default } : { backgroundColor: tier.ground, borderColor: tier.edge }]} testID="ledger-trust-card">
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('How trust works')}
                    hitSlop={8}
                    style={styles.heroInfo}
                    onPress={() => { setTrustInfoTab('levels'); setShowTrustInfo(true); }}
                >
                    <MaterialCommunityIcons name="information-outline" size={18} color={colors.text.muted} />
                </Pressable>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                    {!standingUnread && <TrustBadge level={levelKey} size={76} ring ringPct={journeyPct} />}
                    <View style={{ flex: 1 }}>
                        <Text style={styles.tierHeroLabel}>{t('YOUR TRUST LEVEL')}</Text>
                        <Text testID="ledger-level-name" style={[styles.tierHeroName, { color: standingUnread ? colors.text.muted : tier.color }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{standingUnread ? WALLET_NO_FIGURE : t(TIER_WORDS[tier.name])}</Text>
                        <Text testID="ledger-level-line" style={styles.heroSub}>{tn(standingUnread ? Number.NaN : creditLine / 100, 'Level {level} of {levels} · credit line {n} Bean', 'Level {level} of {levels} · credit line {n} Beans', { n: fromStanding(creditLine), level: standingUnread ? WALLET_NO_FIGURE : tierIdx + 1, levels: TIERS.length })}</Text>
                    </View>
                </View>

                {!standingUnread && <View style={styles.heroProgressRow}>
                    {nextTier
                        ? <Text style={styles.heroProgressText}>{richWords(tn(creditsToNext / 100, '**{n}** more trust to {emoji} {tier}', '**{n}** more trust to {emoji} {tier}', { n: formatHundredths(creditsToNext), emoji: nextTier.emoji, tier: t(TIER_WORDS[nextTier.name]) }), { fontWeight: '900', color: tier.color })}</Text>
                        : <Text style={[styles.heroProgressText, { color: colors.feedback.warning.fg, fontWeight: '800' }]}>{t('✨ Highest level reached')}</Text>
                    }
                </View>}

                {/* Quick actions (in preview Send is the marker's action, as on the Wallet tab) */}
                <View style={styles.perksRow}>
                    {preview ? <LocalCommunityMark variant="action" feature="beans" label={t('Send Beans')} /> : <Pressable
                        accessibilityRole="button"
                        // Dark takes the success tint, as Invite Members beside it does: the green words were 1.84:1 on green50.
                        style={[styles.perkPill, {
                            borderColor: canSend || giftOpen ? (theme === 'dark' ? colors.feedback.success.border : palette.green200) : colors.border.default,
                            backgroundColor: canSend || giftOpen ? (theme === 'dark' ? colors.feedback.success.bg : palette.green50) : colors.surface.app,
                        }]}
                        onPress={openSend}
                    >
                        <MaterialCommunityIcons name={canSend || giftOpen ? 'send' : 'lock-outline'} size={13} color={canSend || giftOpen ? colors.brand.primary : colors.text.muted} />
                        <Text style={[styles.perkText, { color: canSend || giftOpen ? colors.brand.primary : colors.text.muted }]}>{sendPill === 'send' ? t('Send Beans') : sendPill === 'gift' ? t('Give part of your credit line') : sendPill === 'needsTrade' ? t('Send (needs 1st trade)') : t('Send (needs +ve balance)')}</Text>
                    </Pressable>}
                    {/* Not in preview: inviting is off on a node that previews Beans (global), and its Invites screen says so. */}
                    {/* A button in a button's shape (sweep A10): it opens Invites, as the header's invite icon does. */}
                    {!preview && <Pressable
                        accessibilityRole="button"
                        testID="ledger-invite-members"
                        onPress={() => {
                            DeviceEventEmitter.emit('set_people_view', { view: 'invites' });
                            router.push({ pathname: '/(tabs)/people', params: { view: 'invites' } });
                        }}
                        style={[styles.perkPill, {
                            borderColor: theme === 'dark' ? colors.feedback.success.border : palette.green200,
                            backgroundColor: theme === 'dark' ? colors.feedback.success.bg : palette.green50,
                        }]}
                    >
                        <MaterialCommunityIcons name="account-plus" size={13} color={colors.brand.primary} />
                        <Text style={[styles.perkText, { color: theme === 'dark' ? colors.feedback.success.fg : colors.brand.dark }]}>{t('Invite Members')}</Text>
                    </Pressable>}
                </View>
            </View>

            {/* ── Medallion shelf: every level at a glance, tap to inspect ── */}
            {/* Levels are merit badges (#1838): one not reached yet keeps its own colours and a dashed edge, something to
                grow into. Never a lock, never faded or greyed as if it were out of bounds. */}
            <Text style={styles.sectionLabel}>{t('ALL LEVELS')}</Text>
            <View style={styles.shelf} testID="levels-shelf">
                {TIERS.map((lvl, i: number) => {
                    // Unread: each level's threshold, and neither "You're here" nor "Reached" nor the dashed edge of one ahead.
                    const reached = !standingUnread && tierIdx >= i;
                    const isSel = selLevel === i;
                    return (
                        <Pressable
                            key={lvl.name}
                            accessibilityRole="button"
                            accessibilityState={{ selected: isSel }}
                            onPress={() => setSelectedLevel(i)}
                            style={[styles.shelfItem, !reached && !isSel && !standingUnread && { borderColor: lvl.edge, borderStyle: 'dashed' }, isSel && { borderColor: lvl.color, backgroundColor: lvl.ground }]}
                        >
                            <TrustBadge level={LEVEL_KEYS[i]} size={46} ahead={!reached && !standingUnread} />
                            <Text style={[styles.shelfName, { color: lvl.color }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{t(TIER_WORDS[lvl.name])}</Text>
                            {/* A quarter of the row: a longer language's words take a second line and shrink, never cut short. */}
                            <Text style={[styles.shelfState, { textAlign: 'center' }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>
                                {!standingUnread && tierIdx === i ? t("You're here") : reached ? t('Reached') : tn(lvl.min / 100, '{n} trust', '{n} trust', { n: formatHundredths(lvl.min) })}
                            </Text>
                        </Pressable>
                    );
                })}
            </View>

            {/* ── Selected-level detail ── */}
            <View style={[styles.detailCard, { borderColor: sel.edge }]} testID="level-detail">
                <View style={styles.detailHeader}>
                    <TrustBadge level={LEVEL_KEYS[selLevel]} size={44} ahead={!selReached && !standingUnread} />
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.detailName, { color: sel.color }]}>{t(TIER_WORDS[sel.name])}</Text>
                        <Text style={styles.shelfState}>{t('Level {level} of {levels}', { level: selLevel + 1, levels: TIERS.length })}</Text>
                    </View>
                    {!standingUnread && <View style={[styles.detailStatePill, { borderColor: sel.border, borderStyle: selReached ? 'solid' : 'dashed', backgroundColor: sel.bg, flexShrink: 1 }]}>
                        <Text style={[styles.detailStateText, { color: sel.color }]}>
                            {selCurrent ? t("You're here") : selReached ? t('Reached ✓') : selLevel === tierIdx + 1 ? t('Next level') : t('Up ahead')}
                        </Text>
                    </View>}
                </View>

                <Text style={styles.detailBlurb}>{selCurrent && selLevel === 0 && balanceState.floor_c < 0
                    // Your own Newcomer level with your credit line already open (a grant, or the admins' confirmation): not
                    // the blurb's 'your first completed trade … opens your credit line' right above a floor below zero.
                    ? t("Welcome. From day one you can browse, trade, receive credits and invite others — and your credit line is already open.")
                    : t(sel.blurb)}</Text>

                {/* Your credit line (a figure, never below zero) when this is your tier; what earns it in trust otherwise */}
                <View style={styles.detailFloorRow}>
                    <MaterialCommunityIcons name={selCurrent ? 'scale-balance' : 'shield-star-outline'} size={18} color={sel.color} />
                    <View style={{ flex: 1 }}>
                        <Text style={styles.detailFloorLabel}>
                            {selCurrent ? t('Your credit line') : tn(sel.min / 100, 'from {n} trust', 'from {n} trust', { n: formatHundredths(sel.min) })}
                        </Text>
                        {selCurrent && (
                            <Text style={{ fontSize: 10, color: colors.text.muted, marginTop: 1 }}>
                                {t('Grows as you trade more')}
                            </Text>
                        )}
                    </View>
                    {selCurrent && (
                        <Text style={[styles.detailFloorVal, { color: sel.color }]}>
                            {fromStanding(creditLine)}
                        </Text>
                    )}
                </View>

                {sel.perks.filter(p => !(preview && p.words === INVITE_PERK)).map(p => (
                    <View key={p.words} style={styles.detailPerkRow}>
                        <MaterialCommunityIcons name={selReached ? 'check-circle' : 'circle-outline'} size={15} color={selReached ? colors.brand.primary : sel.color} />
                        <Text style={styles.detailPerkText}>{t(p.words)}</Text>
                    </View>
                ))}

                {!standingUnread && !selReached && selNeeded > 0 && (
                    <Text style={styles.detailNote}>{t('Reach {min} trust ({left} to go) from the real value you trade.', { min: formatHundredths(sel.min), left: formatHundredths(selNeeded) })}</Text>
                )}
                <Text style={styles.detailNote}>{preview
                    ? t("Levels are merit badges — they don't gate any action and give no credit. Direct sends require a positive balance and one completed trade. Your credit line is what your trades and your community give you.")
                    : t("Levels are merit badges — they don't gate any action and give no credit. Anyone can invite. Direct sends require a positive balance and one completed trade. Your credit line is what your trades and your community give you.")}</Text>
            </View>

            {/* How to reach the next tier — leads with the highest-leverage lever. Not while the standing is unread. */}
            {nextTier && !standingUnread && (
                <Pressable
                    style={styles.pathCard}
                    accessibilityRole="button"
                    onPress={() => {
                        setTrustInfoTab('levels');
                        setShowTrustInfo(true);
                    }}
                >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 8 }}>
                        <Text style={[styles.pathTitle, { marginBottom: 0 }]}>{t('🚀 Reach {emoji} {tier}', { emoji: nextTier.emoji, tier: t(TIER_WORDS[nextTier.name]) })}</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
                            {/* The link ink: indigo-500 was 4.47:1 on the card in light, 3.90 in dark. */}
                            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.text.link, flexShrink: 1 }}>{t('Trust Manual')}</Text>
                            <MaterialCommunityIcons name="information-outline" size={14} color={colors.text.link} />
                        </View>
                    </View>
                    <Text style={styles.pathGap}>{tn(creditsToNext / 100, '{n} trust to go', '{n} trust to go', { n: formatHundredths(creditsToNext) })}</Text>
                    <Text style={styles.pathHint}>
                        {t('Trust grows with the real value you trade. Trading with someone NEW counts fastest — value with any one partner is capped, so a wide circle beats repeat trades with the same person.')}
                    </Text>
                    <View style={styles.pathRow}>
                        <View style={styles.pathOption}>
                            <Text style={[styles.pathNumber, { color: colors.brand.primary }]}>{Number.isFinite(valueToNext) ? `~${formatHundredths(valueToNext)}` : '—'}</Text>
                            <Text style={styles.pathLabel} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>{t('beans of value to trade')}</Text>
                            <Text style={[styles.pathLeverTag, { color: colors.brand.primary }]}>{t('THE LEVER')}</Text>
                        </View>
                        <View style={styles.pathOption}>
                            <Text style={[styles.pathNumber, { color: palette.blue500 }]}>{partnersToNext ? formatNumber(partnersToNext) : '—'}</Text>
                            <Text style={styles.pathLabel} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>{t('new partners (roughly)')}</Text>
                        </View>
                    </View>
                </Pressable>
            )}

            {/* Achievement cards — the things that actually build trust: value traded, a diverse
                circle of partners, and your reputation (which scales the earned score). A third of the row each: a
                longer language's label takes a second line and shrinks, never cut short. */}
            <Text style={styles.sectionLabel}>{t('WHAT BUILDS YOUR TRUST')}</Text>
            <View style={styles.achieveRow}>
                {[
                    // Unread: a dash for each figure and an empty bar; the feet that are figures or claims say nothing.
                    { icon: '💰', label: t('VALUE TRADED'), big: fromStanding(qualifiedValue), foot: standingUnread ? WALLET_NO_FIGURE : tn(earned / 100, '+{n} trust', '+{n} trust', { n: formatHundredths(earned) }), pct: standingUnread ? 0 : Math.min(1, qualifiedValue / valueForEarned(ELDER_MIN)), color: colors.brand.primary, trackBg: colors.feedback.success.bg },
                    { icon: '👥', label: t('PARTNERS'), big: standingUnread ? WALLET_NO_FIGURE : formatNumber(uniquePartners), foot: t('diverse = faster'), pct: standingUnread ? 0 : Math.min(1, uniquePartners / 20), color: palette.blue500, trackBg: colors.feedback.info.bg },
                    { icon: '⭐', label: t('RATING'), big: !standingUnread && reviewCount > 0 ? formatNumber(avgRating, 1) : '—', foot: standingUnread ? WALLET_NO_FIGURE : reviewCount > 0 ? tn(reviewCount, '{n} review', '{n} reviews') : t('no reviews yet'), pct: standingUnread ? 0 : reviewCount > 0 ? avgRating / 5 : 1, color: colors.market.need.fg, trackBg: colors.market.need.bg },
                ].map(a => (
                    <Pressable
                        key={a.icon}
                        style={[styles.achieveCard, { borderColor: a.color + '30' }]}
                        accessibilityRole="button"
                        onPress={() => {
                            setTrustInfoTab('levels');
                            setShowTrustInfo(true);
                        }}
                    >
                        <Text style={{ fontSize: 22, marginBottom: 4 }}>{a.icon}</Text>
                        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={[styles.achieveCount, { color: a.color }]}>{a.big}</Text>
                        <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.achieveLabel}>{a.label}</Text>
                        <View style={[styles.achieveBarBg, { backgroundColor: a.trackBg }]}>
                            <View style={[styles.achieveBarFill, { width: `${Math.min(100, a.pct * 100)}%`, backgroundColor: a.color }]} />
                        </View>
                        <Text style={styles.achieveFooter}>{a.foot}</Text>
                    </Pressable>
                ))}
            </View>

            <Text style={styles.formula}>{t("💡 Trust is a saturating curve over the real value you trade — diverse trades climb fastest, and it levels off near the top so no one runs away. Gifts don't build trust.")}</Text>

            {/* What a voucher reads about you, from the node, with the one sentence about who can see it (slice C6). */}
            {creditSeen && identity && vouchAnchor ? (
                <View style={{ marginTop: 20 }}>
                    <CreditSeenByGivers anchorUrl={vouchAnchor} identity={identity} reread={balanceState.balance_c} />
                </View>
            ) : null}
        </View>
        );
    };

    // ─── Wallet Tab ───────────────────────────────────────────────────────────
    const renderActivityHeader = () => {
        // The ledger's own monthly demurrage: core's one copy of the brackets (circulation.ts), never a copy here.
        // Whole hundredths: the charge is truncated once (core circulationChargeOf), so it is 0 or at least one hundredth.
        const monthly = monthlyCirculation(balanceState.balance_c);
        const amber = balanceState.balance_c > beans(1000);
        const now = new Date();
        const nextRun = new Date(now.getFullYear(), now.getMonth() + 1, 1);
        const daysUntil = Math.ceil((nextRun.getTime() - now.getTime()) / 86400000);
        const isPositive = balanceState.balance_c >= 0;
        const hero = isPositive ? colors.feedback.success : colors.feedback.danger;

        return (
            <View>
                {/* ── Balance Hero ── */}
                <View style={[styles.walletHero, { backgroundColor: hero.bg, borderColor: hero.border }]}>
                    <Pressable
                        testID="bean-sheet-open"
                        accessibilityRole="button"
                        accessibilityLabel={t('About your balance')}
                        hitSlop={8}
                        style={styles.heroInfo}
                        onPress={() => setShowBalanceInfo(true)}
                    >
                        <MaterialCommunityIcons name="information-outline" size={18} color={colors.text.muted} />
                    </Pressable>

                    <Text style={styles.tierHeroLabel}>{t('YOUR BALANCE')}</Text>
                    {/* The balance last read, or a dash when none has been (core walletFigure): never a confident 0. */}
                    <CurrencyDisplay
                        asView
                        style={[styles.walletBigBalance, creditUnread ? { color: colors.text.muted } : isPositive ? styles.pos : styles.neg]}
                        amount={creditUnread ? walletFigure(null) : signedBalance(balanceState.balance_c)}
                        amount_c={creditUnread ? undefined : balanceState.balance_c}
                        small
                    />
                    {!creditUnread && (
                        <Text style={styles.heroSub}>
                            {/* Hours at the reference rate (40 Beans an hour, in hundredths): a count of hours, not money. */}
                            {t('≈ {hours} hrs of value · Credit line {line}', { hours: formatNumber(Math.abs(balanceState.balance_c) / REFERENCE_RATE, 1), line: formatHundredths(creditLine) })}
                        </Text>
                    )}

                    {/* Key metrics strip */}
                    <View style={styles.walletMetricRow}>
                        <Pressable style={styles.walletMetric} accessibilityRole="button" onPress={() => setShowCommonsInfo(true)}>
                            <MaterialCommunityIcons name="sprout" size={14} color={colors.feedback.warning.fg} />
                            <CurrencyDisplay asView style={[styles.walletMetricVal, { color: colors.feedback.warning.fg }]} amount={fromStanding(balanceState.commons_c)} amount_c={balanceState.commons_c} small />
                            <Text style={styles.walletMetricLabel}>{t('COMMONS ⓘ')}</Text>
                        </Pressable>
                        <View style={styles.walletMetricDivider} />
                        <View style={styles.walletMetric}>
                            <MaterialCommunityIcons name="scale-balance" size={14} color={colors.text.secondary} />
                            {/* One name everywhere (credit bar R4): the card's "credit line", as a figure: 500, not −500. */}
                            <Text testID="ledger-metric-credit-line" style={styles.walletMetricVal}>{fromStanding(creditLine)}</Text>
                            <Text style={styles.walletMetricLabel}>{t('CREDIT LINE')}</Text>
                        </View>
                        {escrowTotal > 0 && (
                            <>
                                <View style={styles.walletMetricDivider} />
                                {/* The total opens the deals that hold it: Your deals, In Progress (the Market's sheet, as the listing's "All your deals" does).
                                    In preview it is Example Valley's, and like every button there it opens the marker's sheet and goes nowhere. */}
                                <Pressable
                                    style={styles.walletMetric}
                                    accessibilityRole="button"
                                    accessibilityHint={t('Opens your deals in progress')}
                                    testID="ledger-in-escrow"
                                    onPress={() => {
                                        if (preview) { setSheetOpen(true); return; }
                                        router.push({ pathname: '/(tabs)/market', params: { tab: 'deals', dealsTab: 'pending' } });
                                    }}
                                >
                                    <MaterialCommunityIcons name="lock-clock" size={14} color={colors.feedback.warning.fg} />
                                    <CurrencyDisplay asView style={[styles.walletMetricVal, { color: colors.feedback.warning.fg }]} amount={formatHundredths(escrowTotal)} amount_c={escrowTotal} small />
                                    <Text style={styles.walletMetricLabel}>{t('HELD IN TRUST')}</Text>
                                </Pressable>
                            </>
                        )}
                    </View>
                </View>

                {/* Pay the Commons, for everyone, under the Commons: a row with its line, opening the pay screen (credit bar
                    amendment §7b, slice R3). A member working a debt off finds their own code filled in there. */}
                {beansMode !== undefined && !preview && <PayCommonsRow />}

                {/* ── Community Circulation ── */}
                {balanceState.balance_c > 0 && (
                    <Pressable style={[styles.circBox, amber && styles.circBoxAmber]} accessibilityRole="button" onPress={() => setShowCirculationInfo(true)}>
                        <View style={styles.circRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                                <MaterialCommunityIcons name="leaf" size={15} color={amber ? colors.feedback.warning.fg : colors.feedback.success.fg} />
                                <Text style={[styles.circLabel, amber && { color: colors.feedback.warning.fg }]}>{t('Community Circulation ⓘ')}</Text>
                            </View>
                            {monthly > 0 && (
                                // Whole hundredths, written as every figure is: never below 0.01, never a zero that reads broken.
                                <CurrencyDisplay style={[styles.circRate, amber && { color: colors.feedback.warning.fg }]} amount={formatHundredths(monthly)} amount_c={monthly} />
                            )}
                        </View>
                        {monthly > 0 ? (
                            <View style={styles.circRow}>
                                <Text style={{ fontSize: 11, fontWeight: '500', color: colors.text.muted, flexShrink: 1 }}>{t('per month → commons pool')}</Text>
                                <Text style={[styles.circNextDate, { color: amber ? colors.feedback.warning.fg : colors.feedback.success.fg }]}>
                                    {tn(daysUntil, '{date} · {n}d', '{date} · {n}d', { date: formatDate(nextRun, 'day-month') })}
                                </Text>
                            </View>
                        ) : (
                            // At or under the fee-free line: say so in words, not "0.00 per month".
                            <Text style={{ fontSize: 11, fontWeight: '500', color: colors.text.muted }} testID="ledger-circulation-free">
                                {t('Nothing goes to the Commons while you hold {free} Beans or less.', { free: formatHundredths(CIRCULATION_FREE_BEANS) })}
                            </Text>
                        )}
                        {amber && (
                            <Text style={{ color: colors.feedback.warning.fg, fontSize: 11, marginTop: 6, fontWeight: '600' }}>
                                {t('⚠️ Balance above 1000 — consider spending!')}
                            </Text>
                        )}
                    </Pressable>
                )}

                {/* ── Project Pledges ── */}
                {pledgeHistory.length > 0 && (
                    <View style={styles.pledgeSection}>
                        <Text style={styles.sectionLabel}>{t('PROJECT PLEDGES')}</Text>
                        {pledgeHistory.map((pl: any) => (
                            <View key={pl.id} style={styles.pledgeRow}>
                                <View style={[styles.txnIcon, { backgroundColor: colors.brand.fill + '18' }]}>
                                    <MaterialCommunityIcons name="sprout" size={17} color={colors.brand.primary} />
                                </View>
                                <View style={{ flex: 1, marginLeft: 10 }}>
                                    <Text style={styles.pledgeName} numberOfLines={1}>{pl.projectTitle}</Text>
                                    <Text style={styles.pledgeDate}>{dayOf(pl.timestamp) ?? ''}</Text>
                                </View>
                                <Text style={styles.pledgeAmt}>{beansAmount(-pl.amount_c)}</Text>
                            </View>
                        ))}
                    </View>
                )}

                {/* ── Send Beans ── (in preview the marker's action: it keeps its place and words, and opens the sheet) */}
                {preview ? <LocalCommunityMark variant="action" feature="beans" label={t('Send Beans')} /> : <Pressable
                    style={[styles.sendBtn, showSend && styles.sendBtnOpen, sendLocked && styles.sendBtnLocked]}
                    accessibilityRole="button"
                    accessibilityLabel={sendLocked ? undefined : sendLabel}
                    onPress={showSend ? closeSend : openSend}
                >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                        <MaterialCommunityIcons
                            name={sendLocked ? 'lock-outline' : showSend ? 'close' : 'send'}
                            size={17}
                            color={sendLocked ? colors.text.secondary : showSend ? colors.text.heading : colors.text.inverse}
                        />
                        <Text style={[styles.sendBtnText, showSend && styles.sendBtnTextOpen, sendLocked && { color: colors.text.secondary }]}>{sendLabel}</Text>
                    </View>
                </Pressable>}

                {showSend && !preview && (
                    <View style={styles.sendForm}>
                        {giftTab && (
                            <View style={styles.kindTabs} accessibilityRole="tablist" testID="send-kind-tabs">
                                {([['beans', t('Beans')], ['credit', t('Credit line')]] as const).map(([kind, name]) => (
                                    <Pressable
                                        key={kind}
                                        testID={`send-kind-${kind}`}
                                        style={[styles.kindTab, sendKind === kind && styles.kindTabOn]}
                                        accessibilityRole="tab"
                                        accessibilityState={{ selected: sendKind === kind }}
                                        onPress={() => { setSendKind(kind); setSendError(null); setSendSuccess(false); }}
                                    >
                                        <Text style={[styles.kindTabText, sendKind === kind && styles.kindTabTextOn]}>{name}</Text>
                                    </Pressable>
                                ))}
                            </View>
                        )}
                        <Pressable style={styles.recipientRow} accessibilityRole="button" onPress={() => setShowMemberPicker(!showMemberPicker)}>
                            {toEnterprise && !!sendEnterprise?.avatarUrl && (
                                <View style={{ marginRight: 8 }} testID="send-recipient-logo">
                                    <MemberAvatar avatarUrl={sendEnterprise.avatarUrl} pubkey={sendEnterprise.publicKey} callsign={sendEnterprise.name} size={24} />
                                </View>
                            )}
                            <Text style={[styles.recipientText, !recipientName && { color: colors.text.muted }, { flexShrink: 1, flexGrow: 1 }]}>{recipientName || t('Select recipient...')}</Text>
                            <MaterialCommunityIcons name={showMemberPicker ? 'chevron-up' : 'chevron-down'} size={20} color={colors.text.secondary} />
                        </Pressable>
                        {showMemberPicker && (
                            <View style={styles.pickerBox}>
                                <TextInput style={styles.pickerSearch} accessibilityLabel={t('Search members')} placeholder={t('Search members...')} placeholderTextColor={colors.text.muted} value={memberSearch} onChangeText={setMemberSearch} autoCapitalize="none" autoCorrect={false} />
                                {/* Plain ScrollView — nested FlatList breaks vertical scroll on Android */}
                                <ScrollView style={{ maxHeight: 180 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                                    {filteredMembers.length === 0 ? (
                                        <Text style={{ padding: 16, color: colors.text.muted, textAlign: 'center', fontSize: 13 }}>{t('No members found')}</Text>
                                    ) : filteredMembers.map(item => (
                                        <Pressable key={item.publicKey} style={[styles.pickerRow, item.publicKey === sendTo && styles.pickerRowActive]} accessibilityRole="button" accessibilityState={{ selected: item.publicKey === sendTo }} onPress={() => { setSendTo(item.publicKey); setShowMemberPicker(false); setMemberSearch(''); }}>
                                            <Text style={[styles.pickerName, item.publicKey === sendTo && { color: colors.text.inverse }]}>{item.callsign}</Text>
                                            <Text style={[styles.pickerPk, item.publicKey === sendTo && { color: palette.emerald100 }]}>{item.publicKey.slice(0, 12)}...</Text>
                                        </Pressable>
                                    ))}
                                </ScrollView>
                            </View>
                        )}
                        {sendKind === 'credit' ? (
                            <>
                                {/* What the node says can be given now, or the node's own sentence for why nothing can. */}
                                <Text style={styles.giftWords} testID="credit-gift-words">
                                    {(giftOffer?.canGive ?? 0) > 0
                                        ? (selectedMember
                                            ? t('Give @{name} part of your credit line. You can give up to {max}: the part someone gave you that you aren’t using. It’s theirs for good.', { name: selectedMember.callsign, max: formatHundredths(giftOffer?.canGive ?? 0) })
                                            : t('Give part of your credit line. You can give up to {max}: the part someone gave you that you aren’t using. It’s theirs for good.', { max: formatHundredths(giftOffer?.canGive ?? 0) }))
                                        : (giftOffer?.why ?? '')}
                                </Text>
                                <TextInput style={styles.sendInput} accessibilityLabel={t('Credit line to give')} placeholder={t('Amount')} placeholderTextColor={colors.text.muted} keyboardType="number-pad" value={sendAmount} onChangeText={setSendAmount} />
                            </>
                        ) : sendGate === 'unread' ? null : !canSend ? (
                            <Text style={styles.giftWords} testID="send-beans-locked">
                                {sendGate === 'needsTrade'
                                    ? t('Direct sends are unlocked after your first completed trade on the Marketplace, and require a positive balance.')
                                    : t('You can only send beans you currently hold — direct sends require a positive balance.')}
                            </Text>
                        ) : (
                            <>
                                <TextInput style={styles.sendInput} accessibilityLabel={t('Amount to send')} placeholder={t('Amount')} placeholderTextColor={colors.text.muted} keyboardType="numeric" value={sendAmount} onChangeText={setSendAmount} />
                                <TextInput style={styles.sendInput} accessibilityLabel={t('Memo')} placeholder={t('Memo (optional)')} placeholderTextColor={colors.text.muted} value={sendMemo} onChangeText={setSendMemo} />
                                {(() => {
                                    // A send is fee-free: the recipient receives the whole typed figure (whole hundredths).
                                    if (sendRead.ok && sendRead.value > 0) {
                                        return (
                                            <View style={styles.taxBreakdown}>
                                                <View style={styles.breakdownRow}>
                                                    <Text style={styles.breakdownLabel}>{t('Recipient receives:')}</Text>
                                                    <CurrencyDisplay amount={formatHundredths(sendRead.value)} amount_c={sendRead.value} style={styles.breakdownValue} asView />
                                                </View>
                                            </View>
                                        );
                                    }
                                    return null;
                                })()}
                            </>
                        )}
                        <PaymentHeld phase={payHold.phase} onCheckAgain={payHold.checkAgain} testID="send-held" />
                        {sendError && <View style={styles.errBox} testID="send-error"><Text style={styles.errText}>{sendError}</Text></View>}
                        {sendSuccess && okWords && <View style={styles.okBox} testID="send-ok" accessibilityLiveRegion="polite"><Text style={styles.okText}>{okWords}</Text></View>}
                        {(sendKind === 'credit' || canSend) && (() => {
                            const credit = sendKind === 'credit';
                            // Off while a payment whose answer was lost is held (payHold), whichever tab the form is on.
                            const off = sending || payHold.held || !sendTo || !sendAmount || (credit && (giftOffer?.canGive ?? 0) <= 0);
                            return (
                                <Pressable testID="send-confirm" style={[styles.confirmBtn, off && styles.confirmBtnOff]} accessibilityRole="button" accessibilityState={{ disabled: off, busy: sending }} onPress={credit ? handleGift : handleSend} disabled={off}>
                                    <Text style={[styles.confirmBtnText, off && styles.confirmBtnTextOff]}>{sending ? (credit ? t('Giving…') : t('Sending...')) : credit ? t('Give credit line') : t('Confirm Transfer')}</Text>
                                </Pressable>
                            );
                        })()}
                    </View>
                )}

                <View style={styles.txnHeaderRow}>
                    <Text style={[styles.sectionLabel, { flexShrink: 1 }]}>{t('RECENT TRANSACTIONS')}</Text>
                    {!preview && (
                    <Pressable style={styles.exportBtn} accessibilityRole="button" accessibilityLabel={t('Export CSV')} onPress={handleExport} disabled={exporting}>
                        <MaterialCommunityIcons name="download" size={14} color={colors.text.secondary} />
                        <Text style={styles.exportBtnText}>{exporting ? t('Exporting…') : t('Export CSV')}</Text>
                    </Pressable>)}
                </View>
                {/* In preview Export is the marker's action on a full-width row of its own, like Send Beans: button and pill
                    don't fit beside the heading at 320 dp and 1.3× text. The pill stays, so it never reads as a live export. */}
                {preview && <View style={styles.exportPreviewRow} testID="ledger-export-row"><LocalCommunityMark variant="action" feature="beans" label={t('Export CSV')} /></View>}
                {/* A transactions read that failed: said here, above the last list there was, with Try again (P33). */}
                {listView.failed && (
                    <View style={styles.errBox} testID="ledger-txns-failed" accessibilityRole="alert">
                        <Text style={styles.errText}>{t(WALLET_TRUTH_WORDS.txnsFailed)}</Text>
                        <Pressable style={[styles.confirmBtn, { marginTop: 10, minHeight: 44, justifyContent: 'center' }]} accessibilityRole="button" testID="ledger-txns-retry" onPress={() => loadData()}>
                            <Text style={styles.confirmBtnText}>{t(WALLET_TRUTH_WORDS.tryAgain)}</Text>
                        </Pressable>
                    </View>
                )}
            </View>
        );
    };

    // A note, with "View Offer" where it names a listing: core says whether it does, from the row's other account.
    const renderMemoText = (memo: string, account?: string | null) => {
        if (!memo) return null;
        const listed = ledgerNoteListing({ account, memo });
        if (listed) {
            return (
                <Text style={styles.txnMemo}>
                    {listed.before}
                    <Text 
                        style={{ color: colors.accent.primary, fontWeight: '800', textDecorationLine: 'underline' }}
                        onPress={() => router.push({ pathname: '/post/[id]', params: { id: listed.id } })}
                    >
                        {t('View Offer')}
                    </Text>
                    {listed.after}
                </Text>
            );
        }
        return <Text style={styles.txnMemo}>{memo}</Text>;
    };

    const renderTxn = ({ item }: { item: any }) => {
        const isCredit = item.type === 'credit';
        // What moved on this member's own account (core walletRowAmount): received, less the fee that went to the Commons, so
        // a "+1 trust payout" that brought 0.99 reads +0.99, as the balance and Home's month line do; the fee in small words.
        const moved = walletRowAmount(isCredit, item.amount_c, item.fee_c);
        const feeLine = walletRowFeeLine(moved.fee_c);
        // Core names a hold's row (and the Commons') from the deal's state; its note is then the member's own words or none,
        // never the node's English about it. A row between two people keeps its note (utils/ledger-note.ts).
        const named = rowTitle(item);
        const note = named ? { text: named.note, fromBlocked: false } : ledgerItemNote(item, blocked);
        // A cancelled deal's pair is drawn quiet: nothing was lost or gained.
        const quiet = named?.quiet === true;
        // A hold whose deal is known opens that deal (the listing at that transaction, as Your deals does). The row is then
        // the one button, with no "View Offer" link inside it: core gives a deal's row no note.
        const deal = dealOf(item);
        const body = (
            <>
                <View style={[styles.txnIcon, quiet ? styles.txnIconQuiet : isCredit ? styles.txnIconCredit : styles.txnIconDebit]}>
                    <MaterialCommunityIcons name={isCredit ? 'arrow-bottom-left' : 'arrow-top-right'} size={18} color={quiet ? colors.text.muted : isCredit ? colors.brand.primary : colors.feedback.danger.fg} />
                </View>
                <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={[styles.txnPeer, quiet && styles.quiet]}>{peerWords(item)}</Text>
                    {/* The neutral line for Beans from someone blocked is core's BLOCKED_BEANS_NOTE, in the member's language. */}
                    {note.fromBlocked ? <Text style={styles.txnMemoBlocked}>{t('Beans from a member you blocked')}</Text> : renderMemoText(note.text, item.peerPubkey)}
                    <Text style={styles.txnTime}>{rowWhen(item)}</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <CurrencyDisplay amount={`${!moved.amount_c ? '' : isCredit ? '+' : '−'}${formatHundredths(moved.amount_c)}`} amount_c={moved.amount_c} small style={[styles.txnAmount, quiet ? styles.quiet : isCredit ? styles.pos : styles.neg]} />
                    </View>
                    {deal && <MaterialCommunityIcons name="chevron-right" size={18} color={colors.text.muted} />}
                </View>
                {/* The fee on a line of its own under the row, at its right: beside the figure its words took the note's width
                    (re-walk of 26 Dec 2026, Also seen 5; the web the same). */}
                {feeLine && <Text testID="ledger-row-fee" style={[styles.txnTime, { width: '100%', textAlign: 'right', marginTop: 2 }]}>{feeLine}</Text>}
            </>
        );
        if (!deal) return <View style={styles.txnRow}>{body}</View>;
        return (
            <Pressable
                style={[styles.txnRow, styles.txnRowDoor]}
                accessibilityRole="button"
                accessibilityHint={t('Opens the deal')}
                testID="ledger-held-row"
                onPress={() => router.push({ pathname: '/post/[id]', params: deal.dealId ? { id: deal.postId, txId: deal.dealId } : { id: deal.postId } })}
            >
                {body}
            </Pressable>
        );
    };

    // ─── Page header: profile + balance, the credit card, the repayment card, the tab bar ───────────────────
    // The top of the page's one list, in both tabs, so it scrolls away with the page: at 320 dp and 1.3x text the
    // frozen card or the repayment banner alone can fill the screen, and a fixed header hid the tabs and Pay the
    // Commons below it. The negative margins undo the list's padding: the header runs edge to edge as before.
    const renderLedgerHeader = () => (
        <View style={{ marginHorizontal: -16, marginTop: -16, marginBottom: 16 }}>
            {/* In preview: the strip, then "Example Valley · an example member" (design §1 row 3). */}
            {preview && <LocalCommunityMark variant="strip" feature="beans" />}
            {preview && <ExampleHeader />}
            {/* ── Compact profile + balance bar ── */}
            <View style={[styles.topBar, balanceView === 'stale' && styles.topBarOverStale]}>
                {/* Avatar + name + tier — left side */}
                <Pressable style={styles.profileChunk} accessibilityRole="button" onPress={() => preview ? setSheetOpen(true) : identity?.publicKey && router.push({ pathname: '/public-profile', params: { publicKey: identity.publicKey, callsign: own.callsign || identity.callsign } })}>
                    <View style={styles.avatarRing}>
                        <MemberAvatar avatarUrl={preview ? null : own.avatarUrl} updatedAt={preview ? undefined : own.updatedAt} pubkey={preview ? '' : identity?.publicKey || ''} callsign={preview ? SAMPLE_MEMBER : own.callsign || identity?.callsign || 'G'} size={48} />
                    </View>
                    <View style={styles.profileText}>
                        <Text style={styles.profileName}>{preview ? SAMPLE_MEMBER : own.callsign || identity?.callsign || t('GUEST')}</Text>
                        {/* No level is claimed while the standing is unread: a Steward opening the app offline for the first
                            time is never shown as a Newcomer above a trust card that reads the dash (the web hides its badge too). */}
                        {!standingUnread && <View testID="ledger-tier-chip" style={[styles.tierChip, { backgroundColor: tier.bg, borderColor: tier.border }]}>
                            <Text style={styles.tierChipEmoji}>{tier.emoji}</Text>
                            <Text style={[styles.tierChipText, { color: tier.color }]}>{t(TIER_WORDS[tier.name])}</Text>
                        </View>}
                    </View>
                </Pressable>

                {/* Balance — right side, intentionally large */}
                <Pressable style={styles.balanceChunk} accessibilityRole="button" onPress={() => { setActiveTab('financials'); }}>
                    {/* A bare number: the word is written under it (money words §2.2, rule 6). */}
                    <Text style={[styles.bigBalance, creditUnread ? { color: colors.text.muted } : balanceState.balance_c >= 0 ? styles.pos : styles.neg]}>
                        {creditUnread ? walletFigure(null) : signedBalance(balanceState.balance_c)}
                    </Text>
                    <Text style={styles.balanceWord}>{t('BEANS')}</Text>
                </Pressable>
            </View>
            {/* The figure above is the last one read, and the latest read failed: said under it, never presented as current (core
                walletBalanceView, the web's rule and words). Gone at the next read that answers. */}
            {balanceView === 'stale' && (
                <View style={styles.balanceStale} testID="ledger-balance-stale">
                    <Text style={styles.balanceStaleText} accessibilityRole="alert" accessibilityLiveRegion="polite">{t(WALLET_TRUTH_WORDS.balanceStale)}</Text>
                    <Pressable style={styles.balanceStaleRetry} accessibilityRole="button" testID="ledger-balance-retry" onPress={pull.onRefresh}>
                        <Text style={styles.balanceStaleRetryText}>{t(WALLET_TRUTH_WORDS.tryAgain)}</Text>
                    </Pressable>
                </View>
            )}

            {/* ── Credit position: an admin's freeze keeps its own card; everyone else, a newcomer too, the credit card. Until
                 the member's own line is in, the card's shape and no claim; if it couldn't be read, it says so. ── */}
            {creditUnread ? (
                <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16, backgroundColor: colors.surface.card, borderBottomWidth: 1, borderBottomColor: colors.border.default }}>
                    <CreditBarUnread failed={balanceView === 'unread'} onRetry={() => { setBalanceReadFailed(false); loadData(); }} colors={colors} />
                </View>
            ) : creditLineCard(balanceState) === 'frozen' ? (
                <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16, backgroundColor: colors.surface.card, borderBottomWidth: 1, borderBottomColor: colors.border.default }}>
                    <View testID="ledger-known-frozen" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: colors.feedback.info.bg, borderWidth: 1, borderColor: colors.feedback.info.border, borderRadius: 12, padding: 12 }}>
                        <Text style={{ fontSize: 20 }}>❄️</Text>
                        <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text.heading }} accessibilityRole="header">{t(KNOWN_FROZEN.title)}</Text>
                            <Text style={{ fontSize: 12.5, color: colors.text.body, lineHeight: 18, marginTop: 2 }}>{t(KNOWN_FROZEN.body)}</Text>
                            {frozenDebitLine(balanceState.balance_c) && (
                                <Text testID="ledger-frozen-debit" style={{ fontSize: 12.5, fontWeight: '700', color: colors.text.heading, lineHeight: 18, marginTop: 6 }}>{frozenDebitLine(balanceState.balance_c)}</Text>
                            )}
                        </View>
                    </View>
                </View>
            ) : (
                <Pressable
                    accessibilityRole="button"
                    // The card's words read once, in order, then what a tap opens: core's spoken sentence (slice R1).
                    accessibilityLabel={creditStandingCard(balanceState).spoken}
                    onPress={() => setShowCreditSheet(true)}
                    testID="credit-card"
                    style={{ minHeight: 44, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16, backgroundColor: colors.surface.card, borderBottomWidth: 1, borderBottomColor: colors.border.default }}
                >
                    {/* The member's own card (DESIGN-credit-bar-amend-fable.md, slice R1): the two sentences, the rainbow with
                        the strip of what the line is made of, one note and the parts line, all from core. A newcomer sees it
                        too, the left half striped. The tap opens the sheet "Your Beans and your credit line" (slice R2). */}
                    <CreditBar answer={balanceState} colors={colors} set={set} />
                    {knownFrozenPartNote(balanceState) && (
                        <Text style={{ fontSize: 12.5, color: colors.text.body, lineHeight: 17, marginTop: 8 }}>{knownFrozenPartNote(balanceState)}</Text>
                    )}
                </Pressable>
            )}

            {/* Voucher budget button (V3) */}
            {myVouching?.voucher && myVouching.budget && (
                <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, backgroundColor: colors.surface.card, borderBottomWidth: 1, borderBottomColor: colors.border.default }}>
                    <Pressable
                        accessibilityRole="button"
                        testID="ledger-budget-row"
                        onPress={() => setShowBudgetModal(true)}
                        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, paddingHorizontal: 12, backgroundColor: colors.surface.subtle, borderRadius: 12 }}
                    >
                        {/* The budget to vouch from, never their own spending (credit bar amendment §7a, slice R3): its line says so. */}
                        <MaterialCommunityIcons name="handshake-outline" size={18} color={colors.text.secondary} style={{ marginRight: 8 }} />
                        <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text.heading }}>
                                {myVouching.noLimit ? t(VOUCH_PRESET_WORDS.ledgerBudgetNoLimit) : ledgerBudget(myVouching.budget.left, myVouching.budget.level)}
                            </Text>
                            <Text testID="ledger-budget-line" style={{ fontSize: 12, lineHeight: 16, marginTop: 2, color: colors.text.secondary }}>
                                {myVouching.noLimit ? t(VOUCH_PRESET_WORDS.ledgerBudgetLineNoLimit) : t(VOUCH_PRESET_WORDS.ledgerBudgetLine)}
                            </Text>
                        </View>
                        <Text style={{ fontSize: 16, fontWeight: 'bold', color: colors.text.muted, marginLeft: 8 }}>›</Text>
                    </Pressable>
                </View>
            )}

            {/* Working off a debt (#1597): what is left, and Pay back now with their own code. Nothing about the Commons
                otherwise: Pay the Commons is a row in the Wallet (slice R3). */}
            {beansMode !== undefined && !preview && <RepaymentCard />}

            {/* ── Tab bar ── */}
            <View style={styles.tabBar} onLayout={e => { tabBarY.current = e.nativeEvent.layout.y; }}>
                <Pressable style={[styles.tab, activeTab === 'trust' && [styles.tabActive, { borderBottomColor: tier.color }]]} accessibilityRole="button" accessibilityState={{ selected: activeTab === 'trust' }} onPress={() => setActiveTab('trust')}>
                    <MaterialCommunityIcons name="shield-star-outline" size={15} color={activeTab === 'trust' ? tier.color : colors.text.muted} />
                    <Text style={[styles.tabText, activeTab === 'trust' && { color: tier.color, fontWeight: '800' }]}>{t('Levels')}</Text>
                </Pressable>
                <Pressable testID="ledger-wallet-tab" style={[styles.tab, activeTab === 'financials' && styles.tabActive]} accessibilityRole="button" accessibilityState={{ selected: activeTab === 'financials' }} onPress={() => setActiveTab('financials')}>
                    <MaterialCommunityIcons name="swap-horizontal" size={15} color={activeTab === 'financials' ? colors.brand.primary : colors.text.muted} />
                    <Text style={[styles.tabText, activeTab === 'financials' && { color: colors.brand.primary, fontWeight: '800' }]}>{t('Wallet')}</Text>
                </Pressable>
            </View>
        </View>
    );

    return (
        <View style={styles.root}>
            <View style={{ flex: 1 }}>

            <PageTitle title={t('Ledger')} collapsed={pageTitle.collapsed} testID="page-title-ledger" />

            {/* ── Content: one list for both tabs. The header stays mounted across a switch (the repayment card
                 keeps what it read) and the list keeps its place. ── */}
            <FlatList
                ref={listRef}
                onScroll={onListScroll}
                scrollEventThrottle={16}
                style={{ flex: 1, backgroundColor: colors.surface.page }}
                data={activeTab === 'financials' ? (txns ?? []) : []}
                // A change of the block list redraws the lines, which read it (renderTxn).
                extraData={blocked}
                keyExtractor={item => item.id}
                renderItem={renderTxn}
                // The send form (amount, memo) is in the list's header: the library's scroll view scrolls the field being typed in
                // above the keyboard and pads the list itself. It replaced a KeyboardAvoidingView (iOS only) plus a hand-made
                // keyboard-height padding that scrolled nothing.
                renderScrollComponent={keyboardAwareList}
                ListHeaderComponent={<View>{renderLedgerHeader()}{activeTab === 'trust' ? renderTrustTab() : renderActivityHeader()}</View>}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
                showsVerticalScrollIndicator={false}
                ListFooterComponent={activeTab === 'financials' && beansMode === 'live' ? (
                    <Pressable testID="ledger-how-beans" onPress={() => setShowHowBeans(true)} accessibilityRole="button" style={styles.howBeansDoor}>
                        <Text style={styles.howBeansDoorText}>{t(HOW_BEANS_WORDS.door)}</Text>
                    </Pressable>
                ) : null}
                refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} tintColor={colors.brand.primary} colors={[colors.brand.primary]} />}
                // "No transactions yet." only from a read that answered with none (core walletListView, P33); before the first, a quiet wait.
                ListEmptyComponent={activeTab !== 'financials' ? null
                    : listView.empty ? <Text style={{ textAlign: 'center', color: colors.text.muted, paddingTop: 32, fontSize: 14 }}>{t('No transactions yet.')}</Text>
                    : listView.waiting ? <Text testID="ledger-txns-waiting" style={{ textAlign: 'center', color: colors.text.muted, paddingTop: 32, fontSize: 14 }}>{t(WALLET_TRUTH_WORDS.txnsWaiting)}</Text>
                    : null}
            />

            </View>
            <BalanceInfoModal isOpen={showBalanceInfo} onClose={() => setShowBalanceInfo(false)} />
            <CommonsInfoModal isOpen={showCommonsInfo} onClose={() => setShowCommonsInfo(false)} commonsBalance={standingUnread ? undefined : balanceState.commons_c} />
            <CirculationInfoModal isOpen={showCirculationInfo} onClose={() => setShowCirculationInfo(false)} />
            <TrustInfoModal isOpen={showTrustInfo} onClose={() => setShowTrustInfo(false)} initialTab={trustInfoTab} />
            <CreditSheet
                visible={showCreditSheet}
                answer={balanceState}
                earning={{ qualifiedValue: balanceState.qualifiedValue_c, avgRating: balanceState.avgRating, reviewCount: balanceState.reviewCount }}
                colors={colors}
                set={set}
                onClose={() => setShowCreditSheet(false)}
                onGivers={creditSeen && identity && vouchAnchor ? () => { setShowCreditSheet(false); setActiveTab('trust'); } : undefined}
                onGuide={(slug) => { setShowCreditSheet(false); router.push({ pathname: '/guide/[slug]', params: { slug } }); }}
            />
            {showHowBeans && <LedgerHowBeans colors={colors} onClose={() => setShowHowBeans(false)} />}
            {preview && <LocalCommunitySheet feature="beans" visible={sheetOpen} onClose={() => setSheetOpen(false)} />}

            {/* Voucher Budget Modal (V3) */}
            {showBudgetModal && myVouching?.budget && (
                <Modal
                    visible={showBudgetModal}
                    transparent
                    animationType="fade"
                    onRequestClose={() => setShowBudgetModal(false)}
                >
                    <Pressable
                        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 16 }}
                        onPress={() => setShowBudgetModal(false)}
                    >
                        <Pressable
                            style={{ width: '100%', maxWidth: 440, maxHeight: '85%', backgroundColor: colors.surface.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: colors.border.default }}
                            onPress={() => {}}
                        >
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                                <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text.heading }}>
                                    {t(VOUCH_PRESET_WORDS.budgetTitle)}
                                </Text>
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={t('Close')}
                                    onPress={() => setShowBudgetModal(false)}
                                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                                    style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
                                >
                                    <Text style={{ fontSize: 16, color: colors.text.muted }}>✕</Text>
                                </Pressable>
                            </View>

                            <ScrollView showsVerticalScrollIndicator={false}>
                                <View style={{ padding: 12, borderRadius: 12, backgroundColor: colors.surface.subtle, borderWidth: 1, borderColor: colors.border.default, marginBottom: 12 }}>
                                    <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text.heading, marginBottom: 4 }}>
                                        {/* An owner vouches with no limit (Marty, 9 Nov): no budget figure and no held line. */}
                                        {myVouching.noLimit
                                            ? t(VOUCH_PRESET_WORDS.noLimit)
                                            : t('{left} of {total} left', { left: formatHundredths(myVouching.budget.left), total: formatHundredths(myVouching.budget.level) })}
                                    </Text>
                                    <Text style={{ fontSize: 12, color: colors.text.secondary, marginBottom: 2 }}>
                                        {t('Vouched {amount} to {people} who joined', { amount: formatHundredths(myVouching.budget.vouched), people: tn(myVouching.budget.peopleVouched, '{n} person', '{n} people') })}
                                    </Text>
                                    {!myVouching.noLimit && (
                                        <Text style={{ fontSize: 12, color: colors.text.secondary }}>
                                            {t('Held {amount} on {invites} not used yet', { amount: formatHundredths(myVouching.budget.held), invites: tn(myVouching.budget.heldInvites, '{n} invite', '{n} invites') })}
                                        </Text>
                                    )}
                                </View>

                                <View style={{ marginBottom: 12 }}>
                                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text.heading, marginBottom: 8 }}>
                                        {t('Budget history')}
                                    </Text>
                                    {!myVouching.history || myVouching.history.length === 0 ? (
                                        <Text style={{ fontSize: 12, color: colors.text.muted, padding: 8 }}>{t('No budget history yet.')}</Text>
                                    ) : (
                                        myVouching.history.map((h, i) => (
                                            <View key={i} style={{ padding: 10, borderRadius: 10, backgroundColor: colors.surface.subtle, borderWidth: 1, borderColor: colors.border.default, marginBottom: 6 }}>
                                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                                                    <Text style={{ flex: 1, fontSize: 13, fontWeight: '700', color: colors.text.heading }}>
                                                        {formatHistoryLine(h)}
                                                    </Text>
                                                    <Text style={{ fontSize: 11, color: colors.text.muted, flexShrink: 0 }}>
                                                        {h.at ? formatDate(new Date(h.at), 'day-month-year') : ''}
                                                    </Text>
                                                </View>
                                            </View>
                                        ))
                                    )}
                                </View>

                                <View style={{ padding: 12, borderRadius: 12, backgroundColor: colors.surface.subtle, borderWidth: 1, borderColor: colors.border.default }}>
                                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text.heading, marginBottom: 4 }}>
                                        {t('Ask for more')}
                                    </Text>
                                    {myVouching.ask && vouchAnchor && identity ? (
                                        // The node's state: one tap, no words and no amount, once a week (slice C4).
                                        <AskForMore anchorUrl={vouchAnchor} identity={identity} ask={myVouching.ask} onAsked={(ask) => setMyVouching((mv) => (mv ? { ...mv, ask } : mv))} testID="ledger-ask-for-more" />
                                    ) : (
                                        <Text style={{ fontSize: 12, color: colors.text.secondary, lineHeight: 18 }}>
                                            {t('To get a bigger vouching budget, ask an owner of this community.')}
                                        </Text>
                                    )}
                                </View>
                            </ScrollView>
                        </Pressable>
                    </Pressable>
                </Modal>
            )}
        </View>
    );
}

// Styles defined dynamically inside LedgerScreen component
