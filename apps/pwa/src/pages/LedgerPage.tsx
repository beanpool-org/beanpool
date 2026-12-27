/**
 * LedgerPage — Balance, Standing, and Trade History
 *
 * Fetches real balance and transaction history from the BeanPool Node API.
 * Mirrors the native app's Trust Level and Financials tab layout and visualizations.
 *
 * In preview (a node that previews Beans, the showcase: scratch/global-node/DESIGN-global-showcase-fable.md §1 row 3) it is
 * the same screen drawn from Example Valley (ShowcasePreviews sampleLedger), as the phone's Ledger is: the strip and
 * "Example Valley · an example member" on top, and every press that would move Beans or export opens the marker's
 * sheet. It then asks the node nothing about the reader's own ledger: no balance, no transactions, no members.
 *
 * Its words are in the member's language (words S3, web sweep W2), with the phone's Ledger keys where the English is the
 * same (S3i): the level names and their blurbs and perks are word() keys, put through t() where they are shown; counts
 * through tn(); amounts in the language's digits and decimal mark (formatNumber). Members' names and notes are theirs.
 */

import { Fragment, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { type BeanPoolIdentity } from '../lib/identity';
import {
    getBalance, getTransactions, sendTransfer, request, saveHomePreferences, getMyVouching, getTreasury,
    type BalanceInfo, type TierInfo, type Transaction, type Member, type MarketplaceTransaction, type MyVouching
} from '../lib/api';
import { resolveAvatarUrl } from '../lib/avatar';
import { paymentFailedWords, writeAnswerLost } from '../lib/lost-answer';
import { usePaymentHold } from '../lib/payment-hold';
import { PaymentHeld } from '../components/PaymentHeld';
import { CommonsInfoModal } from '../components/CommonsInfoModal';
import { MyBudgetModal } from '../components/MyBudgetModal';
import { CreditBar } from '../components/CreditBar';
import { CreditBarUnread } from '../components/CreditBarUnread';
import { CreditSheet } from '../components/CreditSheet';
import { HowBeansSheet } from '../components/HowBeansSheet';
import { RepaymentCard, useMyRepayment } from '../components/RepaymentCard';
import { CreditSeenByGivers } from '../components/CreditSeenByGivers';
import { PER_COUNTERPARTY_VOLUME_CAP, PROTOCOL_CONSTANTS, TIER_LEVELS, memberLevel, BLOCKED_BEANS_NOTE, billLedgerNote, ledgerLineNote, ledgerNoteListing, ledgerRowName, ledgerBudget, VOUCH_PRESET_WORDS, type TierName } from '@beanpool/core';
import { withJitter } from '../lib/jitter';
import { onSyncActivity } from '../lib/sync';
import { getBlockedUsers, onBlocklistUpdated } from '../lib/blocklist';
import { useMembersOnDemand, useMemberSearch, getMembersWhole, membersByKeys, MEMBERS_SEARCH_MIN_CHARS } from '../lib/members-on-demand';
import { creditLineCard, knownFrozenPartNote, frozenDebitLine, KNOWN_FROZEN } from '../lib/credit-line-card';
import { beansAmount } from '@beanpool/core';
import { LocalCommunityAction, LocalCommunityStrip, type LocalCommunityWays } from '../components/LocalCommunityMark';
import { SampleHeader, sampleLedger, type LedgerRowView } from '../components/ShowcasePreviews';
import { t, tn, word, splitBold, monthlyCirculation, CIRCULATION_FREE_BEANS, formatDate, formatNumber, formatHundredths, HOW_BEANS_WORDS, amountRefusalWords, isAmbiguousAmount, parseHundredths, enterpriseSendRecipient, sentLine, walletListView, walletBalanceView, walletFigure, walletSendGate, walletSendPill, walletRowAmount, walletRowFeeLine, WALLET_TRUTH_WORDS, WALLET_NO_FIGURE, standingFigure, creditLineOf, HOLD_WORDS, giftInOffer, offerAfterGift, transferInRows, type WordKey } from '@beanpool/core';
import { useReadsOwn, useCommunityInfo, useReaderFeatures, resetReaderFeaturesOnce } from '../lib/features';
import { getCreditGiftOffer, giveCreditLine, type CreditGiftOffer } from '../lib/credit-gift';
import { resetCommunityInfoOnce } from '../lib/visitor-lobby-gate';

export const LEDGER_MODE_WAIT_CAP_MS = 10_000;

interface Props extends LocalCommunityWays {
    /** Null only in preview: a visitor with no key reads Example Valley's ledger in the lobby (GuestLobby). */
    identity: BeanPoolIdentity | null;
    onNavigate?: (tab: string, contextId?: string) => void;
    /**
     * False for a guest — a local key the node has no member for. The node answers "Member not found"
     * for its balance, so a guest's balance is not fetched and no error is shown. Omitted means a member.
     */
    isMember?: boolean;
    /** Beans are previewed on this node: Example Valley's ledger, and the marker's sheet for every action (above). */
    preview?: boolean;
    /** How long to wait for the node's info read to settle before giving up and offering Try again (default 10s). */
    waitCapMs?: number;
    /** The member's own deals, as the app already holds them (App.tsx `myTransactions`): what is held in trust, and which deal a hold is. */
    deals?: MarketplaceTransaction[];
    /**
     * Send opened by another page of this app (Learn's "🫘 Thank {name}", K8; DESIGN-local-knowledge-fable.md §3.7): the
     * recipient's key and a note, each changeable in the form, held in App's state (never read from the address: a link from
     * outside can fill that; review of #3243). No name: the form names the recipient from this community's member list, by key.
     * Taken once the member's figures are read (`onSendStartTaken`). `enterprise`: an enterprise's page asked (stall slice 3);
     * the form names it, with its logo, from the node's own read of that enterprise by key (core enterpriseSendRecipient).
     */
    sendStart?: LedgerSendStart | null;
    onSendStartTaken?: () => void;
}

/** What another page of this app hands Send: the recipient's key and a note; `enterprise` when it is an enterprise's page. */
export interface LedgerSendStart { to: string; note: string; enterprise?: boolean }

const ESCROW_ACCOUNT = 'escrow_';

/** A Ledger row of this page: the shared row view, its other account, and the listing a hold's deal is on when the page can tell. */
type LedgerRow = LedgerRowView & { account?: string; dealPostId?: string | null };

// Tiers are recognition milestones; where each starts comes from @beanpool/core TIER_LEVELS.
// `min` = the credit that earns the tier (what they did, never the known grant). Levels are merit badges, not
// tied to a floor. Only presentation lives here. The names, blurbs and perks are
// word() keys (the phone's, apps/native/utils/trust-tier.ts and app/(tabs)/ledger.tsx), put through t() where shown.
// The invite perk: not shown in preview, where inviting is off (global) and its Invites screen says so.
const INVITE_PERK = word('Invite others to join');
const TIER_WORDS: Readonly<Record<TierName, WordKey>> = {
    Newcomer: word('Newcomer', 'trust tier'),
    Resident: word('Resident', 'trust tier'),
    Steward: word('Steward', 'trust tier'),
    Elder: word('Elder', 'trust tier'),
};
const TIER_LOOK: Record<TierName, { color: string; bg: string; border: string; blurb: WordKey; perks: { words: WordKey }[] }> = {
    Newcomer: { color: 'var(--bp-chip-quiet-ink)', bg: 'var(--bp-chip-quiet-tint)', border: 'rgb(var(--bp-n-500) / 0.35)',
      blurb: word("Welcome. From day one you can browse, trade, receive credits and invite others — your first completed trade (or a community vouch) opens your credit line."),
      perks: [{ words: word('Browse & trade the marketplace') }, { words: word('Receive credits') }, { words: INVITE_PERK }, { words: word('Send credits after first trade (needs positive balance)') }] },
    Resident: { color: 'var(--bp-tier-resident-ink)', bg: 'var(--bp-tier-resident-tint)', border: 'var(--bp-tier-resident-border)',
      blurb: word("Recognised by the community for the value you bring. A level is recognition only: it gives no credit."),
      perks: [{ words: word('Recognised as a community Resident') }, { words: INVITE_PERK }] },
    Steward:  { color: 'var(--bp-tier-steward-ink)', bg: 'var(--bp-tier-steward-tint)', border: 'var(--bp-tier-steward-border)',
      blurb: word("A trusted trader with a broad circle of partners, recognised by the community. A level is recognition only: it gives no credit."),
      perks: [{ words: word('Trusted-trader recognition') }] },
    Elder:    { color: 'var(--bp-tier-elder-ink)', bg: 'var(--bp-tier-elder-tint)', border: 'var(--bp-tier-elder-border)',
      blurb: word("A pillar of the commons, with the community's highest recognition. A level is recognition only: it gives no credit."),
      perks: [{ words: word('Recognised as a community Elder') }] },
};
const { CREDIT_MAX_EARNED, TRUST_CURVE_K } = PROTOCOL_CONSTANTS;
const TIERS = TIER_LEVELS.map(lvl => ({
    name: lvl.name, emoji: lvl.emoji, ...TIER_LOOK[lvl.name], min: lvl.minCredit,
}));

/** A translated sentence with **bold** parts, each drawn as `bold` draws it (the phone's richWords). */
function BoldIn({ text, bold }: { text: string; bold: (words: string) => React.ReactNode }) {
    return <>{splitBold(text).map((s, i) => <Fragment key={i}>{s.bold ? bold(s.text) : s.text}</Fragment>)}</>;
}

// Trust curve (from @beanpool/core): earned trust is a saturating function of qualified,
// diversity-capped trade VALUE. Floors slide continuously; gifts build no trust.
const PER_COUNTERPARTY_CAP = PER_COUNTERPARTY_VOLUME_CAP; // canonical 500 from @beanpool/core
// Inverse of the curve: qualified value needed to reach a target earned credit.
function valueForEarned(target: number): number {
    if (target <= 0) return 0;
    if (target >= CREDIT_MAX_EARNED) return Infinity;
    return Math.ceil((TRUST_CURVE_K * target) / (CREDIT_MAX_EARNED - target));
}

export function LedgerPage({ identity, onNavigate, isMember, preview = false, waitCapMs, deals, sendStart, onSendStartTaken, ...ways }: Props) {
    const viewerIsMember = isMember !== false && identity !== null;
    const myKey = identity?.publicKey ?? '';
    // Drawn from, never stored: a preview that turns live while the page is open never shows the sample as the member's own.
    // Built each render (it is small), so its words follow a change of language.
    const sample = preview ? sampleLedger() : null;
    const [modeTimedOut, setModeTimedOut] = useState(false);
    const [modeRetryCount, setModeRetryCount] = useState(0);
    // The member's balance and ledger are Beans: nothing of theirs is asked until the node has said Beans are not a
    // preview here (lib/features readsOwn), as on the phone. Until then the page draws a neutral wait, never a live 0
    // (review of #2035, N2). A local community answers at once and reads as before.
    const readsBeans = useReadsOwn('beans', viewerIsMember && !preview, modeRetryCount);
    const waitingForMode = viewerIsMember && !preview && !readsBeans;
    // How Beans work at the Wallet's foot (DESIGN-money-words §2.5): where the community has Beans, so never in a preview.
    // "Held in trust" is on the card only where deals are on.
    const communityInfo = useCommunityInfo(!preview);
    const readerSet = useReaderFeatures(communityInfo, viewerIsMember && !preview);
    const featureOn = (name: 'beans' | 'escrow') => (readerSet?.[name] ?? (communityInfo?.features as Record<string, unknown> | undefined)?.[name]) !== false;
    const offersHowBeans = !preview && !!communityInfo && featureOn('beans');
    const [showHowBeans, setShowHowBeans] = useState(false);

    const sawLedgerSent = useRef(false);
    useEffect(() => {
        if (identity?.publicKey && preview && viewerIsMember && !sawLedgerSent.current) {
            sawLedgerSent.current = true;
            saveHomePreferences(identity.publicKey, { saw_ledger: true }).catch(() => {
                sawLedgerSent.current = false;
            });
        }
    }, [identity?.publicKey, preview, viewerIsMember]);

    useEffect(() => {
        if (!waitingForMode) {
            setModeTimedOut(false);
            return;
        }
        const timer = setTimeout(() => {
            setModeTimedOut(true);
        }, waitCapMs ?? LEDGER_MODE_WAIT_CAP_MS);
        return () => clearTimeout(timer);
    }, [waitingForMode, modeRetryCount, waitCapMs]);

    const handleRetryMode = useCallback(() => {
        resetCommunityInfoOnce();
        resetReaderFeaturesOnce();
        setModeTimedOut(false);
        setModeRetryCount(c => c + 1);
    }, []);
    // App learns guest status after mount, so a member-style refresh can still be in flight when this
    // flips to false; its failure must not put an error in front of the guest.
    const viewerIsMemberRef = useRef(viewerIsMember);
    viewerIsMemberRef.current = viewerIsMember;
    const [ownBalanceInfo, setBalanceInfo] = useState<BalanceInfo | null>(null);
    const balanceInfo = sample ? sample.balance : ownBalanceInfo;
    const [myVouching, setMyVouching] = useState<MyVouching | null>(null);
    const [showBudgetModal, setShowBudgetModal] = useState(false);
    // The sheet a tap on the credit card opens, "Your Beans and your credit line" (slice R2).
    const [showCreditSheet, setShowCreditSheet] = useState(false);
    // The member's transactions as the node last answered them: null until a read has answered (never [] for "not read"), and
    // kept when a later read fails, which `txnsReadFailed` says (core walletListView; bug sweep B2, S5).
    const [txns, setTxns] = useState<Transaction[] | null>(null);
    const [txnsReadFailed, setTxnsReadFailed] = useState(false);
    const [members, setMembers] = useState<Member[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    // The member's latest balance read failed (core walletBalanceView): with none held, the credit card says so (with Try
    // again) in place of drawing from nothing; with one held, the figure says it couldn't be updated (review of #3456).
    const [balanceReadFailed, setBalanceReadFailed] = useState(false);
    const [activeTab, setActiveTab] = useState<'trust' | 'financials'>('trust');
    const [selectedLevel, setSelectedLevel] = useState<number | null>(null);

    // Send form
    const [showSend, setShowSend] = useState(false);
    const [sendTo, setSendTo] = useState('');
    const [sendAmount, setSendAmount] = useState('');
    const [sendMemo, setSendMemo] = useState('');
    const [sending, setSending] = useState(false);
    // The node has taken a send: "✓ Sent 20 Beans to Rob" (core sentLine), where the form was, until Send opens again. A read
    // after it that fails never takes its place (bug sweep B2, S11: the form went with nothing said, and a failed re-read put
    // "Failed to load balance" up, so a member could send again).
    const [sentNote, setSentNote] = useState<string | null>(null);
    // The Credit line tab beside Beans on Send (slice G1, lib/credit-gift.ts): the node's answer at each refresh, never a
    // copy; null (or not offered) is no tab. `sendKind`: which tab the form is on; `giftNote`: the node's refusal or the
    // given line, in the form.
    const [giftOffer, setGiftOffer] = useState<CreditGiftOffer | null>(null);
    const [sendKind, setSendKind] = useState<'beans' | 'credit'>('beans');
    const [giftNote, setGiftNote] = useState<{ ok: boolean; words: string } | null>(null);
    // A Send or a gift whose answer was lost (lib/payment-hold.ts, as the phone's #3476): what was typed stays, and both
    // tabs' buttons stay off until the node has been read again; `payNotThere`: a read the node answered doesn't hold it.
    const payHold = usePaymentHold();
    const [payNotThere, setPayNotThere] = useState(false);
    // The Wallet's list read is a read of the member's own rows (core FormRows): once one answers, a Send pays without
    // reading them again first. Stable for the form's life.
    const ownRowsReading = payHold.ownRowsReading;
    // Each read of the gift offer, and each gift that answered, counts here: an offer read asked before the latest of them
    // never lands. It would hold the line from before a gift, and a gift held after it would read that gift's fall as its
    // own (review of #3476, the phone's ledger.tsx:653: a false "✓ Given!").
    const giftOfferSeq = useRef(0);
    const readGiftOffer = () => {
        const seq = ++giftOfferSeq.current;
        getCreditGiftOffer().then((o) => { if (seq === giftOfferSeq.current && isMountedRef.current) setGiftOffer(o); });
    };
    // After a gift the form closes on its own once "✓ Given!" has been read, as the phone's does (1.5 s): the tab may be
    // gone by then, all of it given (round 2 of #2912).
    useEffect(() => {
        if (!giftNote?.ok) return;
        const timer = setTimeout(() => { setShowSend(false); setGiftNote(null); }, 1500);
        return () => clearTimeout(timer);
    }, [giftNote]);

    // Search filter for recipient select dropdown
    const [memberSearch, setMemberSearch] = useState('');
    const [showMemberPicker, setShowMemberPicker] = useState(false);
    // With members on demand (the worldwide community) this page never reads the directory whole: the Send picker asks
    // the node by name and keeps the card picked (lib/members-on-demand; review of #1861, N1). Elsewhere the list is
    // read as before, once the node has said which it is.
    const membersOnDemand = useMembersOnDemand();
    const membersOnDemandRef = useRef<boolean | null>(null);
    membersOnDemandRef.current = membersOnDemand;
    const pickerSearch = useMemberSearch(memberSearch, membersOnDemand === true && showMemberPicker);
    // `enterprise`: an enterprise named by the node's read of it (stall slice 3), shown with its logo; never on the Credit line tab.
    const [pickedCard, setPickedCard] = useState<{ publicKey: string; callsign: string; avatarUrl?: string | null; enterprise?: boolean } | null>(null);
    const [showCommonsInfo, setShowCommonsInfo] = useState(false);
    // Beans from someone this member has blocked show BLOCKED_BEANS_NOTE in place of their note (@beanpool/core
    // ledgerLineNote): one the community kept from them already comes so, and this covers the rest.
    const [blocklistVersion, setBlocklistVersion] = useState(0);
    useEffect(() => onBlocklistUpdated(() => setBlocklistVersion(v => v + 1)), []);
    const blockedSet = useMemo(() => new Set(getBlockedUsers()), [blocklistVersion]);

    // A note, with "View Offer" where it names a listing: core says whether it does, from the row's other account.
    function renderMemoText(memo: string, account?: string) {
        const listed = ledgerNoteListing({ account, memo });
        if (listed && onNavigate) {
            return (
                <span>
                    {listed.before}
                    <button
                        onClick={() => onNavigate('marketplace', listed.id)}
                        className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline"
                        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', verticalAlign: 'baseline', font: 'inherit' }}
                    >
                        {t('View Offer')}
                    </button>
                    {listed.after}
                </span>
            );
        }
        return memo;
    }

    const lastRefreshTimeRef = useRef<number>(0);
    const refreshPromiseRef = useRef<Promise<void> | null>(null);
    // The directory's read at open is the effect's below (once the node has said it reads whole); the refresh at open,
    // which now waits for Beans' mode and so can come after it, does not read it a second time.
    const refreshedOnceRef = useRef(false);
    // Guards the state writes below: this refresh is now also triggered by the socket, so it can
    // easily still be in flight when the member navigates away from the ledger.
    const isMountedRef = useRef(true);
    useEffect(() => {
        isMountedRef.current = true;
        return () => { isMountedRef.current = false; };
    }, []);

    // `quiet`: a read after the member's own action (a send, a gift) whose failure is not put in the page's error line, where it
    // would read as that action's failure. It still sets `balanceReadFailed`: the balance on screen is then the one from before
    // the action, and "Couldn't update your balance." with Try again stands beside it (review of #3456).
    const refresh = useCallback(async (opts?: { quiet?: boolean }) => {
        if (!viewerIsMember || preview) {
            // Same approach as the enterprise page: a guest has no balance on the node, so don't ask.
            setError(null);
            setLoading(false);
            lastRefreshTimeRef.current = Date.now();
            return;
        }
        // Not yet known: no read, and no stamp, so the read at open is made once the mode is known.
        if (!readsBeans) return;
        if (refreshPromiseRef.current) return refreshPromiseRef.current;
        const p = (async () => {
            let balanceFailed = false;
            // This read's gift offer lands only if no later read or gift answer came first (giftOfferSeq).
            const giftSeq = ++giftOfferSeq.current;
            // The list's rows, when the node answers: none of them is a payment pressed after this (lib/payment-hold.ts).
            const ownRows = ownRowsReading();
            try {
                const [bal, txn, mem, gift] = await Promise.all([
                    getBalance(myKey).catch(() => null),
                    // null, not [], when the list couldn't be read: a failed read is never "No transactions yet" (S5).
                    getTransactions(myKey).catch(() => null),
                    // null, not [], when the list couldn't be read (the node busy with heavy lists answers 503):
                    // the Send picker keeps who it had and the next refresh reads them again.
                    // Read only once the node has said it reads whole (the effect below reads them when it says so).
                    // A 403 members_on_demand turns the switch on (getMembersWhole): the picker then searches.
                    membersOnDemandRef.current === false && refreshedOnceRef.current ? getMembersWhole().catch(() => null) : null,
                    getCreditGiftOffer(),
                ]);
                // The balance is the point of this screen, so a balance that failed to load is a
                // failed refresh even when the other two calls succeeded. Requiring ALL THREE to
                // fail meant a blip on getBalance alone left the previous balance on screen,
                // stamped the refresh as successful, and started the cooldown — so the stale
                // number could stand until the 300s backstop with no error shown.
                // The list is the list's own read: kept and said to have failed, whether or not the balance came.
                if (isMountedRef.current) {
                    if (txn) { setTxns(txn); setTxnsReadFailed(false); } else setTxnsReadFailed(true);
                }
                ownRows(txn);
                if (!bal) {
                    balanceFailed = true;
                    throw new Error('balance unread');
                }
                if (!isMountedRef.current) return;
                setBalanceInfo(bal);
                setBalanceReadFailed(false);
                if (giftSeq === giftOfferSeq.current) setGiftOffer(gift);
                getMyVouching().then(v => { if (isMountedRef.current) setMyVouching(v); }).catch(() => {});
                if (mem) setMembers(mem.filter(m => m.publicKey !== myKey));
                setError(null);
                // Stamped on SUCCESS only. In `finally` a FAILED refresh counted as a refresh,
                // so the cooldown then suppressed the retry — a blip could leave the view stale
                // until the 300s backstop, which is exactly the window this stage widened.
                lastRefreshTimeRef.current = Date.now();
            } catch (e: any) {
                // A balance that couldn't be read is said where the balance is (core walletBalanceView): the credit card's
                // "couldn't be read just now" with Try again, or "Couldn't update your balance." beside the last figure. Never
                // a second box below saying the same (owed web walk, 25 Dec 2026: the pink "Failed to load balance").
                if (!balanceFailed && viewerIsMemberRef.current && !opts?.quiet) setError(e.message || t('Failed to load'));
                if (isMountedRef.current) setBalanceReadFailed(true);
                throw e;
            } finally {
                setLoading(false);
                refreshPromiseRef.current = null;
                refreshedOnceRef.current = true;
            }
        })();
        refreshPromiseRef.current = p;
        return p;
    }, [myKey, viewerIsMember, preview, readsBeans, ownRowsReading]);

    /**
     * The read after the member's own action: a fresh one, started after the node took it (a read already in flight may have
     * been answered before, and would show the balance and list from before the send: S audit U2), and quiet (above). Its
     * failure is caught here, outside the action's own try, so it never becomes the action's line.
     */
    const rereadAfterAction = useCallback(() => {
        const inFlight = refreshPromiseRef.current;
        const fresh = () => refresh({ quiet: true });
        return (inFlight ? inFlight.catch(() => {}).then(fresh) : fresh()).catch(() => {});
    }, [refresh]);

    // The debt to the Commons, read once for both repayment cards (the notice above the tabs and the Wallet's row) and
    // again after a payment from either, with the balance: one copy, so the notice never shows a debt just paid in the
    // Wallet (review of #3137).
    const [repayment, rereadRepayment] = useMyRepayment(viewerIsMember && !preview);
    const afterCommonsPayment = useCallback(() => { refresh().catch(() => {}); rereadRepayment(); }, [refresh, rereadRepayment]);

    // The node has just said it reads whole: the list the refresh at open couldn't read yet, read once.
    useEffect(() => {
        if (membersOnDemand !== false || !viewerIsMember || preview) return;
        // Asked inside the promise, so a read that throws before it starts waits for the next refresh too.
        Promise.resolve()
            .then(() => getMembersWhole())
            .then(mem => { if (isMountedRef.current) setMembers(mem.filter(m => m.publicKey !== myKey)); })
            .catch(() => { /* the next refresh reads them again */ });
    }, [membersOnDemand, preview]);

    useEffect(() => {
        // In preview nothing is polled and the socket's nudges are not taken up: Example Valley never changes.
        if (preview) return;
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
    }, [refresh, preview]);

    // The typed amount, read once to whole hundredths (core parseHundredths): what handleSend sends is what "Recipient
    // receives" shows, in the language's decimal mark (fr "12,5" is 1,250). A third decimal is refused in words, never rounded.
    const sendRead = parseHundredths(sendAmount);

    async function handleSend() {
        if (!sendTo || !sendAmount) return;
        // What could be a thousand ("1.000" in French) is refused in words that say so; anything else not an amount, as before.
        if (!sendRead.ok && isAmbiguousAmount(sendRead.refusal)) {
            setError(amountRefusalWords(sendRead.refusal));
            return;
        }
        if (!sendRead.ok) {
            setError(amountRefusalWords(sendRead.refusal));
            return;
        }
        const amount = sendRead.value;
        if (amount <= 0) {
            setError(t('The amount is a number of Beans above 0, to the cent.'));
            return;
        }
        // Sends are positive-balance only — you can only send beans you actually hold. Your credit
        // line (overdraft) is for trading, not for gifting yourself into debt.
        if (amount > balance) {
            setError(t('You can only send Beans you hold — your balance is {balance}.', { balance: beansAmount(balance) }));
            return;
        }
        if (payHold.held) return;
        setSending(true);
        setError(null);
        setSentNote(null);
        setPayNotThere(false);
        // Named before the form is cleared: who the node was asked to send to.
        const sentTo = selectedMember?.callsign ?? null;
        const to = sendTo;
        // Every row of the member's from before the press must be known (core FormRows): until the Wallet's list has been
        // read since the page opened and since its last lost answer, read them now, and send only once the node answers.
        if (!payHold.rowsKnown() && !(await payHold.readOwnRows(() => getTransactions(myKey, 20)))) {
            setError(t(HOLD_WORDS.notRead));
            setSending(false);
            return;
        }
        // The rows the Wallet was handed before the press (its list, earlier answers and reads): none is this payment.
        const seen = payHold.seenNow();
        const pressedAt = Date.now();
        // The node has taken it: from here nothing can say it failed (S11).
        const sent = () => {
            setError(null);
            setSentNote(sentLine(amount, sentTo));
            closeSend();
            setSendTo('');
            setSendAmount('');
            setSendMemo('');
            void rereadAfterAction();
        };
        try {
            const answer = await sendTransfer(myKey, to, amount, sendMemo);
            payHold.answered(answer?.transaction ?? null);
        } catch (e) {
            setSending(false);
            if (!writeAnswerLost(e)) {
                // A refusal: the node's words (paymentFailedWords: never "try again" for a lost answer).
                setError(paymentFailedWords(e, t('Transfer failed')));
                return;
            }
            // A Send carries no payment id, so a second one pays twice: a lost answer may have paid. The form keeps what was
            // typed, both tabs' buttons stay off, and the node's Ledger is read: there, it says it was sent; not there after a
            // read that answered, the buttons come back on (lib/payment-hold.ts).
            payHold.hold(
                async () => transferInRows({ from: myKey, to: [to], amount_c: amount, pressedAt, seen }, await payHold.readOwnRows(() => getTransactions(myKey, 20))),
                { went: sent, notThere: () => setPayNotThere(true) },
            );
            return;
        }
        setSending(false);
        sent();
    }

    // The Credit line tab: the node checks every rule and answers a refusal in its own sentence, shown as it comes.
    async function handleGift() {
        if (!sendTo || !sendAmount) return;
        if (!sendRead.ok && isAmbiguousAmount(sendRead.refusal)) {
            setGiftNote({ ok: false, words: amountRefusalWords(sendRead.refusal) });
            return;
        }
        const amount = sendRead.ok ? sendRead.value : NaN;
        if (Number.isNaN(amount)) {
            setGiftNote({ ok: false, words: t('Enter a valid amount') });
            return;
        }
        if (payHold.held) return;
        setSending(true);
        setGiftNote(null);
        setPayNotThere(false);
        const to = sendTo;
        // The credit line someone gave them, as the node said at the last read or gift: a gift is taken from it.
        const roomBefore = giftOffer?.room;
        // Given: a balance read after it that fails never turns "✓ Given!" into a refusal (the same rule as Send, S11).
        const given = () => {
            setSendTo('');
            setSendAmount('');
            setGiftNote({ ok: true, words: t('✓ Given!') });
            void rereadAfterAction();
        };
        try {
            const answer = await giveCreditLine(to, amount);
            // The node's own room and canGive from its answer, before anything reads the offer again: the next gift's room
            // before, and the button's figure (core offerAfterGift). A read asked before this never lands.
            giftOfferSeq.current++;
            setGiftOffer((offer) => offerAfterGift(offer, answer));
        } catch (e) {
            setSending(false);
            if (!writeAnswerLost(e)) {
                setGiftNote({ ok: false, words: paymentFailedWords(e, t('Transfer failed')) });
                return;
            }
            // No gift id either: a lost answer may have given it. Held as a lost Send is; it went if the line someone gave
            // them fell by it.
            payHold.hold(
                async () => {
                    if (typeof roomBefore !== 'number') return 'unread';
                    const seq = ++giftOfferSeq.current;
                    const after = await getCreditGiftOffer();
                    // The node's offer now is the next gift's room before, whatever this read says of this one.
                    if (after && seq === giftOfferSeq.current && isMountedRef.current) setGiftOffer(after);
                    return giftInOffer(roomBefore, amount, after);
                },
                { went: given, notThere: () => setPayNotThere(true) },
            );
            return;
        }
        setSending(false);
        given();
    }

    // Send opened by another page with a recipient and a note (K8): the Beans tab with both filled in, once the member's own
    // figures are read. The recipient is named only as this community's member list names them, by key (the list this page
    // holds, else their card read from the node by key): a key the list doesn't hold opens no form. A member who can't send
    // Beans yet reads today's words there (the locked line), the recipient kept. Nothing else about sending changes.
    useEffect(() => {
        if (!sendStart) return;
        if (preview || !viewerIsMember) { onSendStartTaken?.(); return; }
        if (!ownBalanceInfo) return;
        onSendStartTaken?.();
        const ask = sendStart;
        if (!ask.to || ask.to === myKey) return;
        const open = (card: { publicKey: string; callsign: string; avatarUrl?: string | null; enterprise?: boolean }) => {
            setSendTo(card.publicKey);
            setPickedCard(card);
            setSendMemo(ask.note);
            setSendAmount('');
            setActiveTab('financials');
            setSendKind('beans');
            setGiftNote(null);
            setSentNote(null);
            setShowSend(true);
        };
        // An enterprise's page (stall slice 3): named as the node's own read of it says, by its key; nobody if it isn't one the
        // node would take a send to. The directory never lists an enterprise, so the member list below can't name it.
        if (ask.enterprise) {
            getTreasury(ask.to)
                .then((detail) => {
                    const named = enterpriseSendRecipient(ask.to, detail);
                    if (!named || !isMountedRef.current) return;
                    open({ publicKey: named.publicKey, callsign: named.name, avatarUrl: named.avatarUrl, enterprise: true });
                })
                .catch(() => { /* not read: no form, as for a key the list doesn't hold */ });
            return;
        }
        const listed = members.find(m => m.publicKey === ask.to);
        const named: Promise<Array<{ publicKey: string; callsign: string }>> = listed ? Promise.resolve([listed]) : membersByKeys([ask.to]);
        named
            .then((cards) => {
                const card = cards.find(c => c.publicKey === ask.to);
                if (!card || !isMountedRef.current) return;
                open({ publicKey: card.publicKey, callsign: card.callsign });
            })
            .catch(() => { /* not read: no form, as for a key the list doesn't hold */ });
    }, [sendStart, ownBalanceInfo, preview, viewerIsMember]);

    /** Opens Send: on Beans when they can go, else on the Credit line tab; the node's offer read again as it opens. */
    function openSend() {
        setSentNote(null);
        setActiveTab('financials');
        setSendKind(canSend ? 'beans' : 'credit');
        setGiftNote(null);
        setPayNotThere(false);
        setShowSend(true);
        readGiftOffer();
    }

    // Whole hundredths of a Bean, every one (the node's `*_c` fields); written through formatHundredths.
    const balance = balanceInfo?.balance_c ?? 0;
    const floor = balanceInfo?.floor_c ?? 0;              // earned credit LIMIT (how deep you could go)
    const earned = balanceInfo?.earnedCredit_c ?? 0;     // from the saturating value curve
    // The level and the trust figure behind it, from one source (memberLevel, @beanpool/core): the node's tier name and
    // its tierCredit, the credit that tier is read from (what they did, never the known grant), so the badge above and the
    // Levels card show one level. CREDIT_BASE_FLOOR − floor only from a node that sends no tierCredit.
    const level = memberLevel(balanceInfo);
    const totalCredit = level.credit;
    const ec = totalCredit;                            // "trust" shown to the user
    const notEarned = Math.max(0, totalCredit - earned); // grants — fixed, not grown by trading
    // The credit line the member actually has (the node's floor), shown beside the level: a level, and a badge an owner
    // or admin gave above all, is recognition only and gives none (Marty, 12 Nov 2026: "tiers badge only").
    const creditLine = creditLineOf(balanceInfo?.floor_c) ?? 0;
    // The member's own standing unread (offline at open, say): every figure drawn from it is a dash (core standingFigure) and
    // no level is claimed, never 0 and never Newcomer for a member who may be a Steward (re-walk of 26 Dec 2026, Also seen 1).
    // A guest has no standing here, and keeps the Levels a newcomer starts from.
    const standingUnread = viewerIsMember && !preview && !balanceInfo;
    /** A figure from the standing, or the dash while it is unread. */
    const fromStanding = (c: number): string => standingFigure(standingUnread ? null : c);
    const qualifiedValue = balanceInfo?.qualifiedValue ?? 0;
    const avgRating = balanceInfo?.avgRating ?? 0;
    const reviewCount = balanceInfo?.reviewCount ?? 0;
    // Send's gate from the standing last read (core walletSendGate): Beans held AND at least 1 completed trade. With none read
    // (offline at open, say) it is `unread`, and Send names no reason it cannot know: never "needs 1 completed trade" for a
    // member who has one (owed web walk, 25 Dec 2026).
    const sendGate = walletSendGate(balanceInfo);
    const canSend = sendGate === 'open';
    // The Credit line tab is there when the node offers it (0 in the owner's setting: never), and opens Send on its own
    // when the node says part of the line can be given now.
    // Send to an enterprise is Beans held only: no Credit line tab beside it (the node refuses a credit line to one, 409).
    const toEnterprise = !!pickedCard?.enterprise && pickedCard.publicKey === sendTo;
    const giftTab = !preview && giftOffer?.offered === true && !toEnterprise;
    const giftOpen = giftTab && (giftOffer?.canGive ?? 0) > 0;
    // The small Send pill's words (core walletSendPill, as on the phone): part of the credit line open to give says so before
    // an unread standing says "Send Beans". The web holds no gift offer before a balance read, but the order keeps the two alike.
    const sendPill = walletSendPill(sendGate, giftOpen);
    // The Wallet's Send: locked when neither can go, never while the form is open (round 2 of #2912: after giving all
    // they could, a member with no Beans had a lock where Cancel was, and no way to close the form).
    const sendLocked = !canSend && !giftOpen && !showSend;
    /** Closes Send. An enterprise chosen as the recipient goes with it (review of #3419): left behind, it keeps the Credit line
     *  away after the form is gone, so a member with no Beans held but credit to give read a locked Send until they left. */
    function closeSend() {
        setShowSend(false);
        setGiftNote(null);
        if (toEnterprise) { setSendTo(''); setPickedCard(null); }
    }
    const ts = balanceInfo?.trustStats;
    const uniquePartners = ts?.uniquePartners ?? 0;

    const tierIdx = level.index;
    const tier = TIERS[tierIdx];
    const nextTier = TIERS[tierIdx + 1] || null;
    const ELDER_MIN = TIERS[TIERS.length - 1].min;
    const journeyPct = Math.min(1, totalCredit / ELDER_MIN);
    const creditsToNext = nextTier ? Math.max(0, nextTier.min - totalCredit) : 0;

    // Value needed for the next tier: invert the curve for the earned credit it requires
    // (grants are fixed), minus value already traded → rough "new partners" count.
    const targetEarned = nextTier ? Math.max(0, nextTier.min - notEarned) : 0;
    const valueToNext = nextTier ? Math.max(0, valueForEarned(targetEarned) - qualifiedValue) : 0;
    const partnersToNext = nextTier && Number.isFinite(valueToNext)
        ? Math.max(1, Math.ceil(valueToNext / PER_COUNTERPARTY_CAP)) : 0;

    const selLevel = selectedLevel ?? tierIdx;
    const sel = TIERS[selLevel];
    const selReached = !standingUnread && tierIdx >= selLevel;
    const selCurrent = !standingUnread && tierIdx === selLevel;
    const selNeeded = Math.max(0, sel.min - ec);

    // The hours the Credit line tile's own figure is worth, at 40 Beans an hour: never the balance's (W17).
    const hoursEquivalent = creditLine / PROTOCOL_CONSTANTS.REFERENCE_RATE;

    // What is held in trust: the Beans of this member's deals under way as the payer, the figure the phone's Ledger shows as HELD IN TRUST.
    const inTrust = sample ? 0 : (deals ?? []).reduce((sum, d) => (d.status === 'pending' && d.buyerPublicKey === myKey ? sum + d.amount_c : sum), 0);
    // A hold's, release's or refund's other side is `escrow_<deal id>` (older ones `escrow_<listing id>`).
    const dealOfAccount = (key: string): MarketplaceTransaction | undefined => {
        const id = key.slice(ESCROW_ACCOUNT.length);
        return (deals ?? []).find(d => d.id === id) ?? (deals ?? []).find(d => d.postId === id);
    };
    // The Wallet's rows: the member's own, or Example Valley's in preview (who it was with, and when, under each).
    const rows: LedgerRow[] = sample ? sample.rows : (txns ?? []).map(tx => {
        const isSent = tx.from === myKey;
        const at = new Date(tx.timestamp);
        const account = [tx.to, tx.from].find(k => typeof k === 'string' && k.startsWith(ESCROW_ACCOUNT));
        const note = ledgerLineNote({ incoming: !isSent, counterparty: tx.from, memo: tx.memo }, blockedSet);
        // A bill's payment names the other side, as the phone's row does above its note (DESIGN-getting-paid-fable §4.4):
        // "Bill · Power, October · to Rob". Never in place of the blocked line.
        const peer = isSent ? tx.to : tx.from;
        const billNote = note === tx.memo ? billLedgerNote(tx.memo, isSent, members.find(m => m.publicKey === peer)?.callsign) : null;
        // Core names a hold's row (and the Commons') from the deal's state; its note is then the member's own words or none,
        // never the node's English about it. A row between two people keeps "Sent"/"Received" and its note.
        const deal = account ? dealOfAccount(account) : undefined;
        const buyer = deal?.buyerPublicKey === myKey;
        const named = ledgerRowName({
            incoming: !isSent, account: peer, memo: tx.memo,
            deal: deal ? { status: deal.status, title: deal.postTitle, name: buyer ? deal.sellerCallsign : deal.buyerCallsign, buyer } : null,
        });
        // An enterprise is on no member list, so the node names it with the row; plain words stand in for no name.
        const enterprise = tx.enterprise ? tx.enterprise.name?.trim() || t('an enterprise') : null;
        return {
            id: tx.id,
            sent: isSent,
            account: peer,
            title: named?.text ?? (enterprise ? (isSent ? t('↑ Sent to {name}', { name: enterprise }) : t('↓ Received from {name}', { name: enterprise })) : undefined),
            quiet: named?.quiet,
            note: named ? named.note : billNote ?? note,
            // "1 Oct 2026, 9:00": core's date and time in the member's language, never the browser's own locale.
            when: Number.isFinite(at.getTime()) ? t('{date}, {time}', { date: formatDate(at, 'day-month-year'), time: formatDate(at, 'time') }) : '',
            // What moved on this member's own account (core walletRowAmount): received, less the fee that went to the Commons,
            // so a "+1 trust payout" that brought 0.99 reads +0.99, as the balance and Home's month line do.
            ...((moved) => ({ amount: moved.amount_c, fee: moved.fee_c }))(walletRowAmount(!isSent, tx.amount_c, tx.fee_c)),
            // The listing this hold's deal is on: from the member's deals, else the one the note names. None: just a row.
            dealPostId: account ? (deal?.postId ?? ledgerNoteListing({ account, memo: tx.memo })?.id ?? null) : null,
        };
    });

    // What the list draws (core walletListView): Example Valley's rows in preview, else the member's own as last read. A guest
    // has no ledger here and nothing is read for them: none, as before, never a wait that doesn't end.
    const listView = walletListView(sample ? sample.rows : viewerIsMember ? txns : [], sample ? false : txnsReadFailed);
    // What the balance shows (core walletBalanceView). Only the member's own is read; Example Valley's never fails.
    const balanceView = walletBalanceView(!!balanceInfo, !sample && viewerIsMember && balanceReadFailed);

    // ⚡ Bolt: O(1) Map lookup for selected member recipient instead of O(M) .find() scans
    const membersMap = useMemo(() => new Map(members.map(m => [m.publicKey, m])), [members]);
    const selectedMember = membersMap.get(sendTo) ?? (pickedCard?.publicKey === sendTo ? pickedCard : undefined);
    const filteredMembers = members.filter(m => m.callsign.toLowerCase().includes(memberSearch.toLowerCase()));
    const pickable: Array<{ publicKey: string; callsign: string }> = membersOnDemand === true
        ? (pickerSearch.found ?? []).filter(m => m.publicKey !== myKey)
        : filteredMembers;
    // Said only once it is so: never "nobody" for a search that failed or hasn't answered yet.
    const pickerNote = membersOnDemand === false ? (filteredMembers.length === 0 ? t('No members found') : null)
        : membersOnDemand === null ? null
        : memberSearch.trim().length < MEMBERS_SEARCH_MIN_CHARS ? tn(MEMBERS_SEARCH_MIN_CHARS, 'Type at least {n} letter of a name.', 'Type at least {n} letters of a name.')
        : pickerSearch.state === 'searching' ? t('Searching…')
        : pickerSearch.state === 'failed' ? (pickerSearch.refusal ?? t("Couldn't search just now. Check your connection and try again."))
        : pickerSearch.found && pickable.length === 0 ? t('Nobody here has a name starting with that.')
        : null;

    if (waitingForMode) {
        return (
            <div className="p-4 md:p-6 max-w-6xl xl:max-w-7xl mx-auto min-h-full pb-24" data-testid="ledger-waiting">
                {modeTimedOut ? (
                    <div className="space-y-3">
                        <p className="text-sm text-nature-600 dark:text-nature-300" role="alert">{t('Could not load your ledger.')}</p>
                        <button
                            type="button"
                            onClick={handleRetryMode}
                            className="min-h-[44px] px-4 rounded-xl border-0 bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on text-sm font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                        >
                            {t('Try again')}
                        </button>
                    </div>
                ) : (
                    <p className="text-sm text-nature-600 dark:text-nature-300" role="status">{t('Loading your ledger…')}</p>
                )}
            </div>
        );
    }

    return (
        <div className="p-4 md:p-6 max-w-6xl xl:max-w-7xl mx-auto min-h-full pb-24" data-testid={preview ? 'ledger-preview' : undefined}>
            {/* In preview: the strip, then "Example Valley · an example member" (design §1 row 3), as on the phone. */}
            {preview && <LocalCommunityStrip feature="beans" {...ways} />}
            {preview && <SampleHeader />}
            {/* Identity & Balance Overview */}
            <div className="flex flex-col md:flex-row gap-4 items-center justify-between p-6 bg-white dark:bg-nature-900 rounded-2xl border border-nature-200 dark:border-nature-800 shadow-sm mb-4">
                <div className="flex items-center gap-3">
                    <div className="w-14 h-14 shrink-0 rounded-full border-2 border-emerald-500 overflow-hidden bg-oat-50 dark:bg-nature-800 shadow-inner flex items-center justify-center">
                        <img src="/assets/logo-192x192.png" className="w-[70%] h-[70%] object-contain" alt={t('Identity')} />
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-lg font-bold text-nature-950 dark:text-white leading-tight">{sample ? sample.member : identity?.callsign}</h2>
                        {!standingUnread && <div className="mt-1 flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-nature-100 dark:bg-nature-800 text-nature-600 dark:text-nature-300 border border-nature-200 dark:border-nature-700 w-fit" data-testid="ledger-level-badge">
                            <span>{tier.emoji}</span>
                            <span>{t(TIER_WORDS[tier.name])}</span>
                        </div>}
                    </div>
                </div>

                <div className="text-right flex flex-col items-center md:items-end">
                    {/* The balance last read, or a dash when none has been (core walletFigure): never a confident 0 for a balance
                        that couldn't be read; the credit card below says it is being read, or couldn't be, with Try again. */}
                    <span className={`text-2xl font-black font-mono ${!balanceInfo ? 'text-nature-400 dark:text-nature-300' : balance >= 0 ? 'text-emerald-500' : 'text-red-500 dark:text-red-400'}`} data-testid="ledger-balance">
                        {walletFigure(balanceInfo ? balance : null)}
                    </span>
                    <span className="text-[10px] font-bold text-nature-400 uppercase tracking-wider">{t('Beans')}</span>
                    {/* The figure above is the last one read, and a later read failed (after a send, say): said beside it, never
                        presented as current (core walletBalanceView, review of #3456). */}
                    {balanceView === 'stale' && (
                        <div role="alert" data-testid="ledger-balance-stale" className="mt-2 flex flex-col items-center md:items-end gap-1.5 max-w-[16rem]">
                            <p className="m-0 text-xs font-medium leading-snug text-center md:text-right text-nature-700 dark:text-nature-200">{t(WALLET_TRUTH_WORDS.balanceStale)}</p>
                            <button
                                type="button"
                                onClick={() => { refresh().catch(() => {}); }}
                                className="min-h-[44px] px-4 rounded-xl border-0 bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on text-sm font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                            >
                                {t(WALLET_TRUTH_WORDS.tryAgain)}
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* Credit position: an admin's freeze keeps its own card; everyone else, a newcomer too, the credit card. Until the
                member's own balance is in, the card's shape and no claim; if it couldn't be read, it says so (round 2 of #3134):
                an empty answer would read as "no credit line yet". A guest has no balance here, so no card. */}
            {!balanceInfo ? (
                viewerIsMember && !preview && (
                    <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl px-5 pt-3 pb-4 mb-4 shadow-sm">
                        <CreditBarUnread failed={balanceView === 'unread'} onRetry={() => { setBalanceReadFailed(false); refresh().catch(() => {}); }} />
                    </div>
                )
            ) : creditLineCard(balanceInfo) === 'frozen' ? (
                <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl px-5 py-4 mb-4 shadow-sm" data-testid="ledger-known-frozen">
                    <div className="flex items-start gap-3 bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 rounded-xl p-3">
                        <span className="text-xl leading-none" aria-hidden="true">❄️</span>
                        <div>
                            <h2 className="text-sm font-extrabold text-sky-800 dark:text-sky-200">{t(KNOWN_FROZEN.title)}</h2>
                            <div className="text-xs text-nature-600 dark:text-nature-300 leading-relaxed mt-0.5">{t(KNOWN_FROZEN.body)}</div>
                            {frozenDebitLine(balanceInfo?.balance_c) && (
                                <p className="text-xs font-bold text-nature-800 dark:text-nature-100 leading-relaxed mt-1.5" data-testid="ledger-frozen-debit">{frozenDebitLine(balanceInfo?.balance_c)}</p>
                            )}
                        </div>
                    </div>
                </div>
            ) : (
                <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl px-5 pt-3 pb-4 mb-4 shadow-sm">
                    {/* The member's own card (DESIGN-credit-bar-amend-fable.md, slice R1): the two sentences, the rainbow with
                        the strip of what the line is made of, one note and the parts line, all from core. One button: it
                        opens the sheet "Your Beans and your credit line" (slice R2). A newcomer sees it too, the left half
                        striped. */}
                    <CreditBar answer={balanceInfo} onOpen={() => setShowCreditSheet(true)} />
                    {knownFrozenPartNote(balanceInfo) && (
                        <p className="text-xs text-nature-600 dark:text-nature-300 leading-relaxed mt-2">{knownFrozenPartNote(balanceInfo)}</p>
                    )}
                </div>
            )}

            {myVouching?.voucher && myVouching.budget && (
                <div className="mb-4">
                    <button
                        type="button"
                        onClick={() => setShowBudgetModal(true)}
                        className="w-full text-left bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl px-5 py-3.5 shadow-sm flex items-center justify-between gap-2 hover:bg-oat-50 dark:hover:bg-nature-800/40 cursor-pointer transition-colors border-0"
                        data-testid="ledger-budget-row"
                    >
                        {/* The budget to vouch from, never their own spending (credit bar amendment §7a, slice R3): its line says so. */}
                        <span className="min-w-0">
                            <span className="block text-sm font-extrabold text-nature-900 dark:text-white">
                                <span aria-hidden="true" className="mr-1.5">🤝</span>
                                {myVouching.noLimit ? t(VOUCH_PRESET_WORDS.ledgerBudgetNoLimit) : ledgerBudget(myVouching.budget.left, myVouching.budget.level)}
                            </span>
                            <span className="block mt-0.5 text-xs leading-snug text-nature-600 dark:text-nature-300 [overflow-wrap:anywhere]" data-testid="ledger-budget-line">
                                {myVouching.noLimit ? t(VOUCH_PRESET_WORDS.ledgerBudgetLineNoLimit) : t(VOUCH_PRESET_WORDS.ledgerBudgetLine)}
                            </span>
                        </span>
                        <span aria-hidden="true" className="shrink-0 text-nature-400 font-bold ml-1">›</span>
                    </button>
                </div>
            )}

            {/* Working off a debt (#1597): what is left, and Pay back now with their own code. An admin's pay-back link opens
                the form here. Nothing about the Commons otherwise: Pay the Commons is a row in the Wallet (slice R3). */}
            {viewerIsMember && !preview && <RepaymentCard repayment={repayment} onPaid={afterCommonsPayment} />}

            {/* Tab Bar */}
            <div className="flex bg-white dark:bg-nature-900 border-b border-nature-200 dark:border-nature-800 rounded-t-2xl shadow-sm overflow-hidden">
                <button
                    className={`flex-1 py-3 text-center border-b-2 font-bold text-sm bg-transparent cursor-pointer transition-all flex items-center justify-center gap-1.5 ${
                        activeTab === 'trust'
                            ? 'border-indigo-500 text-indigo-600 dark:text-indigo-300 font-extrabold'
                            : 'border-transparent text-text-muted hover:text-text-primary dark:hover:text-nature-200'
                    }`}
                    onClick={() => setActiveTab('trust')}
                >
                    {t('🛡️ Levels')}
                </button>
                <button
                    className={`flex-1 py-3 text-center border-b-2 font-bold text-sm bg-transparent cursor-pointer transition-all flex items-center justify-center gap-1.5 ${
                        activeTab === 'financials'
                            ? 'border-indigo-500 text-indigo-600 dark:text-indigo-300 font-extrabold'
                            : 'border-transparent text-text-muted hover:text-text-primary dark:hover:text-nature-200'
                    }`}
                    onClick={() => setActiveTab('financials')}
                >
                    {t('💸 Wallet')}
                </button>
            </div>

            {/* Tab Content */}
            {activeTab === 'trust' ? (
                <div className="flex flex-col gap-4 mt-4 animate-in fade-in duration-300">

                    {/* ── Standing hero ── */}
                    <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl p-5 shadow-sm relative" style={standingUnread ? undefined : { borderColor: tier.border, backgroundColor: tier.bg }} data-testid="ledger-trust-card">
                        {/* Wraps, the ring above the words, where the level's name would not fit whole beside it: a word is never
                            broken ("Newcom / er" at 320 px with 1.3x text, re-walk of 26 Dec 2026). 11.5rem holds the widest
                            level name of every language whole (Greek "Νεοεισερχόμενος", 229 px of the 239 at 1.3x text). */}
                        <div className="flex flex-wrap items-center gap-4">
                            {/* Circular progress ring around the emoji */}
                            <div className="shrink-0">
                                <svg width="80" height="80" viewBox="0 0 100 100">
                                    <circle cx="50" cy="50" r="42" fill="none" style={{ stroke: 'rgb(var(--bp-n-500) / 0.35)' }} strokeWidth="6" />
                                    {!standingUnread && <circle cx="50" cy="50" r="42" fill="none" style={{ stroke: tier.color }} strokeWidth="6"
                                        strokeLinecap="round"
                                        strokeDasharray={`${journeyPct * 263.9} 263.9`}
                                        transform="rotate(-90 50 50)" />}
                                    {!standingUnread && <text x="50" y="60" textAnchor="middle" fontSize="32">{tier.emoji}</text>}
                                </svg>
                            </div>
                            <div className="flex-1 basis-[11.5rem] min-w-0">
                                <span className={`text-[10px] font-bold uppercase tracking-widest ${standingUnread ? 'text-text-muted dark:text-nature-300' : ''}`} style={standingUnread ? undefined : { color: tier.color }}>{t('YOUR TRUST LEVEL')}</span>
                                <div className={`text-xl sm:text-2xl font-black leading-tight mt-0.5 ${standingUnread ? 'text-text-muted dark:text-nature-300' : ''}`} style={standingUnread ? undefined : { color: tier.color }} data-testid="ledger-level-name">{standingUnread ? WALLET_NO_FIGURE : t(TIER_WORDS[tier.name])}</div>
                                <div className="text-xs font-semibold text-nature-700 dark:text-nature-300 mt-1" data-testid="ledger-level-line">{tn(standingUnread ? Number.NaN : creditLine / 100, 'Level {level} of {levels} · credit line {n} Bean', 'Level {level} of {levels} · credit line {n} Beans', { n: fromStanding(creditLine), level: standingUnread ? WALLET_NO_FIGURE : tierIdx + 1, levels: TIERS.length })}</div>
                                {!standingUnread && <div className="text-xs font-semibold mt-2 text-nature-700 dark:text-nature-300">
                                    {nextTier
                                        ? <BoldIn text={tn(creditsToNext / 100, '**{n}** more trust to {emoji} {tier}', '**{n}** more trust to {emoji} {tier}', { n: formatHundredths(creditsToNext), emoji: nextTier.emoji, tier: t(TIER_WORDS[nextTier.name]) })} bold={(n) => <span className="font-black" style={{ color: tier.color }}>{n}</span>} />
                                        : <span className="font-black" style={{ color: tier.color }}>{t('✨ Highest level reached')}</span>
                                    }
                                </div>}
                            </div>
                        </div>

                        {/* Capability pills */}
                        <div className="flex flex-wrap gap-2 mt-4 pt-4 border-t border-nature-100 dark:border-nature-800" style={{ borderColor: tier.border }}>
                            {/* In preview Send is the marker's action, as on the Wallet tab: never a lock. */}
                            {preview ? <LocalCommunityAction feature="beans" label={t('Send Beans')} className="text-xs" {...ways} /> : <button
                                onClick={() => { if (canSend || giftOpen) openSend(); }}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-extrabold cursor-pointer transition-all ${canSend || giftOpen ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800 text-bp-ink-success hover:bg-emerald-100 dark:hover:bg-emerald-950/40' : 'bg-nature-100 dark:bg-nature-900 border-nature-200 dark:border-nature-700 text-text-muted dark:text-nature-300 cursor-default'}`}
                                style={{ font: 'inherit' }}
                            >
                                <span>{canSend || giftOpen || sendGate === 'unread' ? '💸' : '🔒'}</span>
                                <span>{sendPill === 'send' ? t('Send Beans') : sendPill === 'gift' ? t('Give part of your credit line') : sendPill === 'needsTrade' ? t('Send (needs 1st trade)') : t('Send (needs +ve balance)')}</span>
                            </button>}
                            {/* Not in preview: inviting is off on a node that previews Beans (global), and its Invites tab says so. */}
                            {/* A button in a button's shape (sweep A10): it opens People's Invites, as Home's invite card does. */}
                            {!preview && <button
                                type="button"
                                data-testid="ledger-invite-members"
                                onClick={() => onNavigate?.('people-invites')}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-extrabold cursor-pointer transition-all bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800 text-bp-ink-success hover:bg-emerald-100 dark:hover:bg-emerald-950/40"
                                style={{ font: 'inherit' }}
                            >
                                <span aria-hidden="true">➕</span>
                                <span>{t('Invite Members')}</span>
                            </button>}
                        </div>
                    </div>

                    {/* ── Medallion shelf ── */}
                    {/* Levels are merit badges (#1838): one not reached yet keeps its own colours and a dashed edge, something
                        to grow into. Never a lock, never faded or greyed as if it were out of bounds. */}
                    <div>
                        <span className="text-[10px] font-bold text-text-muted uppercase tracking-widest block mb-3">{t('ALL LEVELS')}</span>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" data-testid="levels-shelf">
                            {TIERS.map((lvl, i) => {
                                // Unread: each level's threshold, and neither "You're here" nor "Reached" nor the dashed edge of one
                                // still ahead: nothing is known of where this member stands.
                                const reached = !standingUnread && tierIdx >= i;
                                const isSel = selLevel === i;
                                return (
                                    <button
                                        key={lvl.name}
                                        type="button"
                                        aria-pressed={isSel}
                                        aria-label={t('View {tier} level details', { tier: t(TIER_WORDS[lvl.name]) })}
                                        onClick={() => setSelectedLevel(i)}
                                        className="min-w-0 flex flex-col items-center py-3 px-1 rounded-xl border-2 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1"
                                        style={{
                                            background: isSel ? lvl.bg : 'var(--bg-card)',
                                            borderColor: isSel ? lvl.color : 'var(--border-primary)',
                                            borderStyle: reached || isSel || standingUnread ? 'solid' : 'dashed',
                                            fontFamily: 'inherit',
                                        }}
                                    >
                                        <span className="text-3xl leading-none">{lvl.emoji}</span>
                                        {/* A quarter of a 320 px screen: a longer language's tier name breaks inside its tile. */}
                                        <span className="w-full text-center text-[11px] font-black mt-2 leading-tight [overflow-wrap:anywhere]" style={{ color: lvl.color }}>{t(TIER_WORDS[lvl.name])}</span>
                                        <span className={`text-[9px] font-semibold mt-1 leading-none ${isSel ? 'text-nature-700 dark:text-nature-200' : 'text-text-muted'}`}>
                                            {!standingUnread && tierIdx === i ? t("You're here") : reached ? t('Reached') : tn(lvl.min / 100, '{n} trust', '{n} trust', { n: formatHundredths(lvl.min) })}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* ── Selected-level detail ── */}
                    <div className="bg-white dark:bg-nature-900 border rounded-2xl p-5 shadow-sm" style={{ borderColor: sel.border }} data-testid="level-detail">
                        {/* Wraps: at 320px with 1.3x text the level name and badge ran 22px past the card and
                            dragged the whole Ledger page sideways. */}
                        <div className="flex flex-wrap items-center gap-3 mb-4" data-testid="level-detail-heading">
                            <span className="text-3xl leading-none">{sel.emoji}</span>
                            {/* 11.5rem: the widest level name of every language, whole (as the trust card above); else it wraps. */}
                            <div className="flex-1 min-w-[11.5rem]">
                                <div className="text-xl font-black" style={{ color: sel.color }}>{t(TIER_WORDS[sel.name])}</div>
                                <div className="text-xs text-text-muted font-semibold">{t('Level {level} of {levels}', { level: selLevel + 1, levels: TIERS.length })}</div>
                            </div>
                            {!standingUnread && <span className="text-xs font-bold px-3 py-1.5 rounded-xl border whitespace-nowrap" style={{ borderColor: sel.border, borderStyle: selReached ? 'solid' : 'dashed', backgroundColor: sel.bg, color: sel.color }}>
                                {selCurrent ? t("You're here") : selReached ? t('Reached ✓') : selLevel === tierIdx + 1 ? t('Next level') : t('Up ahead')}
                            </span>}
                        </div>

                        <p className="text-[13px] text-nature-700 dark:text-nature-300 leading-relaxed mb-4">{selCurrent && selLevel === 0 && floor < 0
                            // Your own Newcomer level with your credit line already open (a grant, or the admins' confirmation): not
                            // the blurb's 'your first completed trade … opens your credit line' right above a floor below zero.
                            ? t("Welcome. From day one you can browse, trade, receive credits and invite others — and your credit line is already open.")
                            : t(sel.blurb)}</p>

                        {/* Your credit line (a figure, never below zero) when viewing your own tier; what earns it in trust otherwise */}
                        <div className="flex items-start gap-3 bg-nature-50 dark:bg-nature-800 border border-nature-200 dark:border-nature-700 rounded-xl p-3 mb-4">
                            <span className="mt-0.5">{selCurrent ? '⚖️' : '🛡️'}</span>
                            <div className="flex-1">
                                <div className="text-[13px] text-nature-600 dark:text-nature-300 font-semibold">
                                    {selCurrent ? t('Your credit line') : tn(sel.min / 100, 'from {n} trust', 'from {n} trust', { n: formatHundredths(sel.min) })}
                                </div>
                                {selCurrent && (
                                    <div className="text-[10px] text-text-muted dark:text-nature-300 mt-0.5">{t('Grows as you trade more')}</div>
                                )}
                            </div>
                            {selCurrent && (
                                <span className="text-xl font-black font-mono" style={{ color: sel.color }}>
                                    {fromStanding(creditLine)}
                                </span>
                            )}
                        </div>

                        <div className="flex flex-col gap-2">
                            {sel.perks.filter(p => !(preview && p.words === INVITE_PERK)).map(p => (
                                <div key={p.words} className="flex items-start gap-2 text-[13px]">
                                    <span className="mt-0.5 shrink-0" style={{ color: selReached ? 'var(--bp-ink-success)' : sel.color }}>{selReached ? '✓' : '○'}</span>
                                    <span className="text-nature-700 dark:text-nature-300">{t(p.words)}</span>
                                </div>
                            ))}
                        </div>

                        {!standingUnread && !selReached && selNeeded > 0 && (
                            <p className="text-[11px] text-text-muted italic mt-4">{t('Reach {min} trust ({left} to go) from the real value you trade.', { min: formatHundredths(sel.min), left: formatHundredths(selNeeded) })}</p>
                        )}
                        <p className="text-[11px] text-text-muted italic mt-2">{preview
                            ? t("Levels are merit badges — they don't gate any action and give no credit. Direct sends require a positive balance and one completed trade. Your credit line is what your trades and your community give you.")
                            : t("Levels are merit badges — they don't gate any action and give no credit. Anyone can invite. Direct sends require a positive balance and one completed trade. Your credit line is what your trades and your community give you.")}</p>
                    </div>

                    {/* How to reach next tier: not while the standing is unread, when the next level isn't known */}
                    {nextTier && !standingUnread && (
                        <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl p-5 shadow-sm">
                            <h3 className="font-extrabold text-[15px] text-nature-950 dark:text-white mb-2">{t('🚀 Reach {emoji} {tier}', { emoji: nextTier.emoji, tier: t(TIER_WORDS[nextTier.name]) })}</h3>
                            <p className="text-sm font-black text-indigo-650 dark:text-indigo-300 mb-2">{tn(creditsToNext / 100, '{n} trust to go', '{n} trust to go', { n: formatHundredths(creditsToNext) })}</p>
                            <p className="text-xs text-text-muted leading-relaxed mb-4">
                                {t('Trust grows with the real value you trade. Trading with someone NEW counts fastest — value with any one partner is capped, so a wide circle beats repeat trades with the same person.')}
                            </p>
                            <div className="grid grid-cols-2 gap-3 text-center">
                                <div className="p-3 bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/40 rounded-xl relative">
                                    <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{Number.isFinite(valueToNext) ? `~${formatHundredths(valueToNext)}` : '—'}</div>
                                    <div className="text-[9px] font-bold text-text-muted uppercase mt-1">{t('beans of value to trade')}</div>
                                    <span className="absolute -top-2 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-bp-commit-fill text-bp-commit-on font-black text-[8px] uppercase tracking-wider">{t('the lever')}</span>
                                </div>
                                <div className="p-3 bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/40 rounded-xl">
                                    <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400">{partnersToNext ? formatNumber(partnersToNext) : '—'}</div>
                                    <div className="text-[9px] font-bold text-text-muted uppercase mt-1">{t('new partners (roughly)')}</div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* What builds trust: value traded, a diverse circle of partners, and reputation */}
                    <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl p-4 sm:p-5 shadow-sm">
                        <span className="text-[10px] font-bold text-text-muted uppercase tracking-widest block mb-4">{t('WHAT BUILDS YOUR TRUST')}</span>
                        <div className="grid grid-cols-3 gap-1.5 sm:gap-3" data-testid="trust-builders">
                            {[
                                // Unread: a dash for each figure and an empty bar; the feet that are figures or claims say nothing.
                                { icon: '💰', label: t('VALUE TRADED'), big: fromStanding(qualifiedValue), foot: standingUnread ? WALLET_NO_FIGURE : tn(earned / 100, '+{n} trust', '+{n} trust', { n: formatHundredths(earned) }), pct: standingUnread ? 0 : Math.min(1, qualifiedValue / valueForEarned(ELDER_MIN)), color: '#10b981' },
                                { icon: '👥', label: t('PARTNERS'), big: standingUnread ? WALLET_NO_FIGURE : formatNumber(uniquePartners), foot: t('diverse = faster'), pct: standingUnread ? 0 : Math.min(1, uniquePartners / 20), color: '#3b82f6' },
                                { icon: '⭐', label: t('RATING'), big: !standingUnread && reviewCount > 0 ? formatNumber(avgRating, 1) : '—', foot: standingUnread ? WALLET_NO_FIGURE : reviewCount > 0 ? tn(reviewCount, '{n} review', '{n} reviews') : t('no reviews yet'), pct: standingUnread ? 0 : reviewCount > 0 ? avgRating / 5 : 1, color: '#f97316' },
                            ].map(a => (
                                <div key={a.label} className="min-w-0 px-1.5 py-2 sm:p-3 border border-nature-200 dark:border-nature-800 rounded-xl flex flex-col justify-between">
                                    <div>
                                        <span className="text-xl">{a.icon}</span>
                                        <div className="text-lg font-black text-nature-950 dark:text-white mt-1 leading-none">{a.big}</div>
                                        <div className="text-[9px] font-bold text-text-muted uppercase sm:tracking-wider mt-1 [overflow-wrap:anywhere]">{a.label}</div>
                                    </div>
                                    <div className="mt-3">
                                        <div className="w-full h-1 bg-nature-100 dark:bg-nature-900 rounded-full overflow-hidden">
                                            <div className="h-full rounded-full" style={{ width: `${Math.min(100, a.pct * 100)}%`, backgroundColor: a.color }} />
                                        </div>
                                        <span className="text-[8px] font-bold text-text-muted mt-1 block">{a.foot}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <span className="text-[10px] font-medium text-text-muted text-center italic block">
                        {t("💡 Trust is a saturating curve over the real value you trade — diverse trades climb fastest, and it levels off near the top so no one runs away. Gifts don't build trust.")}
                    </span>

                    {/* What a voucher reads about you, from the node, with the one sentence about who can see it (slice C6). */}
                    {/* Once their own balance has been read, so it is read once at open and again only when the balance moves. */}
                    {viewerIsMember && !preview && readsBeans && ownBalanceInfo && <CreditSeenByGivers memberKey={myKey} reread={balance} />}
                </div>
            ) : (
                <div className="flex flex-col gap-4 mt-4 animate-in fade-in duration-300" data-testid="ledger-wallet">
                    {/* Financials overview details. Two tiles side by side where each gets 9rem, else one above the
                        other: at 320 px with 1.3x text the pair pushed Commons Pool past the right edge. */}
                    <div className="flex flex-wrap gap-3" data-testid="ledger-wallet-tiles">
                        <div className="flex-1 basis-[9rem] min-w-0 bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl p-4 sm:p-5 text-center shadow-sm">
                            <p className="text-nature-500 dark:text-nature-400 text-sm font-semibold mb-2">{t('Credit line')}</p>
                            {/* One name everywhere (credit bar R4): the card's "credit line", as a figure: 500, not −500. */}
                            <p className="text-2xl font-black font-mono text-nature-950 dark:text-white flex flex-wrap items-center justify-center gap-1 [overflow-wrap:anywhere]" data-testid="ledger-tile-credit-line">
                                {fromStanding(creditLine)}
                                <img src="/assets/bean.png" className="w-[18px] h-[18px]" alt={t('Beans')} />
                            </p>
                            <p className="text-nature-400 text-[10px] mt-1 font-semibold" data-testid="ledger-tile-hours">
                                {t('≈ {hours} hrs capacity', { hours: standingUnread ? WALLET_NO_FIGURE : formatNumber(hoursEquivalent, 1) })}
                            </p>
                        </div>

                        <button
                            onClick={() => setShowCommonsInfo(true)}
                            className="flex-1 basis-[9rem] min-w-0 bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl p-4 sm:p-5 text-center shadow-sm hover:bg-nature-50 dark:hover:bg-nature-800 hover:border-nature-300 dark:hover:border-nature-700 transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                        >
                            <p className="text-nature-500 dark:text-nature-300 text-sm font-semibold mb-2 flex items-center justify-center gap-1">
                                {t('Commons Pool')} <span className="text-xs text-nature-400 dark:text-nature-300">ⓘ</span>
                            </p>
                            <p className="text-2xl font-black font-mono text-amber-500 flex flex-wrap items-center justify-center gap-1 [overflow-wrap:anywhere]" data-testid="ledger-tile-commons">
                                {fromStanding(balanceInfo?.commonsBalance_c ?? 0)}
                                <img src="/assets/bean.png" className="w-[18px] h-[18px]" alt={t('Beans')} />
                            </p>
                            <p className="text-nature-500 dark:text-nature-300 text-[10px] mt-1 font-semibold">
                                {t('🌱 View Solvency & Tax')}
                            </p>
                        </button>

                        {/* What is held in trust opens the deals that hold it: the Market's Your deals, on In Progress. */}
                        {inTrust > 0 && onNavigate && (
                            <button
                                type="button"
                                onClick={() => onNavigate('marketplace', 'deals_active')}
                                data-testid="ledger-in-escrow"
                                className="flex-1 basis-[9rem] min-w-0 min-h-[44px] bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl p-4 sm:p-5 text-center shadow-sm hover:bg-nature-50 dark:hover:bg-nature-800 hover:border-nature-300 dark:hover:border-nature-700 transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                            >
                                <p className="text-nature-500 dark:text-nature-300 text-sm font-semibold mb-2">{t('Held in Trust')}</p>
                                <p className="text-2xl font-black font-mono text-amber-700 dark:text-amber-400 flex flex-wrap items-center justify-center gap-1 [overflow-wrap:anywhere]">
                                    {formatHundredths(inTrust)}
                                    <img src="/assets/bean.png" className="w-[18px] h-[18px]" alt={t('Beans')} />
                                </p>
                                <p className="text-nature-500 dark:text-nature-300 text-[10px] mt-1 font-semibold">
                                    {t('Your deals in progress ›')}
                                </p>
                            </button>
                        )}
                    </div>

                    {/* Pay the Commons, for everyone, beside the Commons Pool: a row with its line that opens the form here
                        (credit bar amendment §7b, slice R3). A member working a debt off finds their own code filled in. */}
                    {viewerIsMember && !preview && <RepaymentCard place="wallet" repayment={repayment} onPaid={afterCommonsPayment} />}

                    {/* Send credits */}
                    {/* In preview the marker's action: it keeps its place, and opens the sheet. */}
                    {preview ? (
                    <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl p-5 shadow-sm">
                        <LocalCommunityAction feature="beans" label={t('Send Beans')} className="w-full text-sm sm:text-[15px]" {...ways} />
                    </div>
                    ) : (
                    <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl p-5 shadow-sm">
                        {/* Locked only when neither Beans nor part of the credit line can go (the Credit line tab, G1), and never
                            while the form is open: a member who has just given all they could closes it with Cancel. */}
                        {sendLocked && sendGate !== 'unread' && (
                            <div className="bg-nature-50 dark:bg-nature-900/50 border border-nature-200 dark:border-nature-800 rounded-xl p-3 mb-4 text-center">
                                <p className="text-xs text-nature-500 dark:text-nature-400 font-medium">
                                    {sendGate === 'needsTrade'
                                        ? t('🔒 Direct sends unlock after your first completed trade on the Marketplace, and require a positive balance.')
                                        : t('🔒 You can only send beans you currently hold — direct sends require a positive balance.')}
                                </p>
                            </div>
                        )}
                        <button
                            onClick={() => { if (showSend) closeSend(); else if (!sendLocked) openSend(); }}
                            disabled={sendLocked}
                            className={`w-full p-4 rounded-xl text-sm sm:text-[15px] break-words font-bold border-none cursor-pointer transition-all shadow-md ${
                                sendLocked ? 'bg-nature-100 dark:bg-nature-800 text-nature-500 cursor-not-allowed opacity-60' :
                                showSend ? 'bg-nature-800 text-white hover:bg-nature-900' : 'bg-bp-commit-fill text-bp-commit-on hover:bg-bp-commit-hover'
                            }`}
                        >
                            {sendLocked
                                ? (sendGate === 'unread' ? t('Send Beans') : sendGate === 'needsTrade' ? t('🔒 Send Beans (needs 1 completed trade)') : t('🔒 Send Beans (needs positive balance)'))
                                : showSend ? t('✕ Cancel') : canSend ? <><span>💸</span> <span>{t('Send Beans')}</span></> : t('Give part of your credit line')}
                        </button>

                        {/* The node has taken a send: said here, where the form was, until Send opens again (S11). */}
                        {sentNote && !showSend && (
                            <p data-testid="ledger-sent-note" role="status" className="rounded-xl p-3 mt-4 text-sm font-bold text-center break-words border bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300">
                                {sentNote}
                            </p>
                        )}

                        {/* Send Form */}
                        {showSend && (
                            <div className="animate-in fade-in slide-in-from-top-2 bg-nature-50 dark:bg-nature-950 border border-nature-200 dark:border-nature-800 rounded-2xl p-4 mt-4 shadow-inner">
                                {giftTab && (
                                    <div role="tablist" data-testid="send-kind-tabs" className="flex gap-2 mb-3">
                                        {([['beans', t('Beans')], ['credit', t('Credit line')]] as const).map(([kind, name]) => (
                                            <button
                                                key={kind}
                                                type="button"
                                                role="tab"
                                                aria-selected={sendKind === kind}
                                                data-testid={`send-kind-${kind}`}
                                                onClick={() => { setSendKind(kind); setGiftNote(null); }}
                                                className={`flex-1 min-w-0 min-h-[44px] px-2 py-2 rounded-xl border text-sm font-bold break-words cursor-pointer transition-all ${
                                                    sendKind === kind
                                                        ? 'bg-bp-commit-fill text-bp-commit-on border-transparent'
                                                        : 'bg-white dark:bg-nature-950 text-nature-600 dark:text-nature-300 border-nature-200 dark:border-nature-800'
                                                }`}
                                            >
                                                {name}
                                            </button>
                                        ))}
                                    </div>
                                )}
                                <div className="relative mb-3">
                                    <button
                                        onClick={() => setShowMemberPicker(!showMemberPicker)}
                                        className="w-full p-3.5 rounded-xl border border-nature-200 dark:border-nature-800 bg-white dark:bg-nature-950 text-nature-900 dark:text-white text-[15px] font-medium text-left flex justify-between items-center shadow-sm cursor-pointer"
                                    >
                                        <span className="flex items-center gap-2 min-w-0">
                                            {toEnterprise && pickedCard?.avatarUrl && (
                                                <img src={resolveAvatarUrl(pickedCard.avatarUrl) ?? undefined} alt="" data-testid="send-recipient-logo" className="w-6 h-6 rounded-full object-cover shrink-0" />
                                            )}
                                            <span className="break-words min-w-0">{selectedMember?.callsign || t('Select recipient...')}</span>
                                        </span>
                                        <span className="text-nature-600 dark:text-nature-400 text-xs" aria-hidden="true">▼</span>
                                    </button>

                                    {showMemberPicker && (
                                        <div className="absolute left-0 right-0 mt-1 bg-white dark:bg-nature-950 border border-nature-200 dark:border-nature-700 rounded-xl shadow-xl z-20 max-h-56 overflow-y-auto">
                                            <input
                                                type="text"
                                                placeholder={t('Search members...')}
                                                value={memberSearch}
                                                onChange={(e) => setMemberSearch(e.target.value)}
                                                className="w-full p-3 border-b border-nature-100 dark:border-nature-700 bg-transparent text-sm focus:outline-none text-nature-900 dark:text-white"
                                            />
                                            {pickerNote ? (
                                                <div className="p-4 text-xs text-nature-400 text-center" data-testid="ledger-picker-note">{pickerNote}</div>
                                            ) : (
                                                pickable.map(m => (
                                                    <button
                                                        key={m.publicKey}
                                                        onClick={() => { setSendTo(m.publicKey); setPickedCard({ publicKey: m.publicKey, callsign: m.callsign }); setShowMemberPicker(false); setMemberSearch(''); }}
                                                        className={`w-full p-3 text-left text-sm hover:bg-nature-50 dark:hover:bg-nature-900 flex justify-between items-center cursor-pointer border-none bg-transparent ${sendTo === m.publicKey ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400' : 'text-nature-900 dark:text-white'}`}
                                                    >
                                                        <span className="font-bold">{m.callsign}</span>
                                                        <span className="text-[10px] font-mono opacity-50">{m.publicKey.slice(0, 10)}...</span>
                                                    </button>
                                                ))
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* A payment whose answer was lost, held on both tabs (lib/payment-hold.ts): drawn from the hold, so it
                                    stays when the form is closed and opened again, and both buttons below are off under it. */}
                                <PaymentHeld phase={payHold.phase} onCheckAgain={payHold.checkAgain} testId="send-held" />
                                {payNotThere && !payHold.held && (
                                    <p data-testid="send-not-there" role="status" className="rounded-xl p-3 mb-4 text-sm font-bold text-center break-words border bg-nature-100 dark:bg-nature-900 border-nature-200 dark:border-nature-800 text-nature-800 dark:text-nature-200">
                                        {t(HOLD_WORDS.notThere)}
                                    </p>
                                )}
                                {sendKind === 'credit' ? (() => {
                                    const canGive = giftOffer?.canGive ?? 0;
                                    // Off while a payment whose answer was lost is held (payHold), whichever tab the form is on.
                                    const off = sending || payHold.held || !sendTo || !sendAmount || canGive <= 0;
                                    return (
                                        <>
                                            {/* What the node says can be given now, or the node's own sentence for why nothing can. */}
                                            <p data-testid="credit-gift-words" className="text-sm text-nature-700 dark:text-nature-300 leading-relaxed mb-3 break-words">
                                                {canGive > 0
                                                    ? (selectedMember
                                                        ? t('Give @{name} part of your credit line. You can give up to {max}: the part someone gave you that you aren’t using. It’s theirs for good.', { name: selectedMember.callsign, max: formatHundredths(canGive) })
                                                        : t('Give part of your credit line. You can give up to {max}: the part someone gave you that you aren’t using. It’s theirs for good.', { max: formatHundredths(canGive) }))
                                                    : (giftOffer?.why ?? '')}
                                            </p>
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                aria-label={t('Credit line to give')}
                                                placeholder={t('Amount in Beans')}
                                                value={sendAmount}
                                                onChange={(e) => setSendAmount(e.target.value)}
                                                className="w-full p-3.5 rounded-xl border border-nature-200 dark:border-nature-800 bg-white dark:bg-nature-950 text-nature-900 dark:text-white text-[15px] font-medium mb-4 focus:ring-2 focus:ring-[#d97757] outline-none shadow-sm transition-all"
                                            />
                                            {giftNote && (
                                                <p data-testid="credit-gift-note" role={giftNote.ok ? 'status' : 'alert'} className={`rounded-xl p-3 mb-4 text-sm font-bold text-center break-words border ${giftNote.ok
                                                    ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                                    : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'}`}>
                                                    {giftNote.words}
                                                </p>
                                            )}
                                            <button
                                                data-testid="gift-confirm"
                                                onClick={handleGift}
                                                disabled={off}
                                                className={`w-full p-3.5 rounded-xl text-[15px] font-bold border-none transition-all shadow-md ${off
                                                    ? 'bg-nature-300 dark:bg-nature-800 text-nature-500 cursor-not-allowed'
                                                    : 'bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on cursor-pointer'}`}
                                            >
                                                {sending ? t('Giving…') : t('Give credit line')}
                                            </button>
                                        </>
                                    );
                                })() : sendGate === 'unread' ? null : !canSend ? (
                                    <p data-testid="send-beans-locked" className="text-xs text-nature-500 dark:text-nature-400 font-medium text-center">
                                        {sendGate === 'needsTrade'
                                            ? t('🔒 Direct sends unlock after your first completed trade on the Marketplace, and require a positive balance.')
                                            : t('🔒 You can only send beans you currently hold — direct sends require a positive balance.')}
                                    </p>
                                ) : (<>
                                {/* Text, not type="number": a number box reads "12,5" by the browser's language, not the member's,
                                    and hands back "" for it; parseAmount reads what was typed (#2202). */}
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    placeholder={t('Amount in Beans')}
                                    value={sendAmount}
                                    onChange={(e) => setSendAmount(e.target.value)}
                                    className="w-full p-3.5 rounded-xl border border-nature-200 dark:border-nature-800 bg-white dark:bg-nature-950 text-nature-900 dark:text-white text-[15px] font-medium mb-3 focus:ring-2 focus:ring-[#d97757] outline-none shadow-sm transition-all"
                                />
                                <input
                                    type="text"
                                    placeholder={t('Memo (optional)')}
                                    value={sendMemo}
                                    onChange={(e) => setSendMemo(e.target.value)}
                                    className="w-full p-3.5 rounded-xl border border-nature-200 dark:border-nature-800 bg-white dark:bg-nature-950 text-nature-900 dark:text-white text-[15px] font-medium mb-4 focus:ring-2 focus:ring-[#d97757] outline-none shadow-sm transition-all"
                                />
                                {(() => {
                                    const parsedAmount = sendRead.ok ? sendRead.value : NaN;
                                    if (!isNaN(parsedAmount) && parsedAmount > 0) {
                                        // Peer transfers are fee-free — recipient receives the full amount.
                                        return (
                                            <div className="bg-nature-100 dark:bg-nature-900 rounded-xl p-3 mb-4 text-xs space-y-1.5 border border-nature-200 dark:border-nature-800">
                                                <div className="flex justify-between items-center text-nature-700 dark:text-nature-300">
                                                    <span>{t('Recipient receives:')}</span>
                                                    <span className="font-mono font-bold text-nature-950 dark:text-white">{beansAmount(parsedAmount)}</span>
                                                </div>
                                            </div>
                                        );
                                    }
                                    return null;
                                })()}
                                <button
                                    data-testid="send-confirm"
                                    onClick={handleSend}
                                    disabled={sending || payHold.held || !sendTo || !sendAmount}
                                    className={`w-full p-3.5 rounded-xl text-[15px] font-bold border-none transition-all shadow-md ${
                                        sending || payHold.held || !sendTo || !sendAmount
                                            ? 'bg-nature-300 dark:bg-nature-800 text-nature-500 cursor-not-allowed'
                                            : 'bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on cursor-pointer'
                                    }`}
                                >
                                    {sending ? t('Sending...') : t('Confirm Transfer')}
                                </button>
                                </>)}
                            </div>
                        )}
                    </div>
                    )}

                    {/* Community Circulation: the ledger's own monthly demurrage (monthlyCirculation, core's one copy of the
                        brackets), on the chip roles so it reads as a card in light and dark. At or under the fee-free line it
                        says so in words rather than showing a zero. */}
                    {balance > 0 && (() => {
                        const monthly = monthlyCirculation(balance);
                        const showAmber = balance > 100000; // above 1,000 Beans
                        // The charge is whole hundredths (core circulationChargeOf, truncated once), written as every figure is.
                        const twoDp = (n: number) => formatNumber(n, 2);

                        return (
                            <div className={`rounded-2xl p-4 shadow-sm border border-nature-200 dark:border-nature-800 ${showAmber ? 'bg-bp-chip-warn-tint text-bp-chip-warn-ink' : 'bg-bp-chip-ok-tint text-bp-chip-ok-ink'}`} data-testid="ledger-circulation">
                                <div className="flex justify-between items-center gap-2">
                                    <span className="text-[13px] font-bold"><span aria-hidden="true">🌿 </span>{t('Community Circulation')}</span>
                                    {monthly > 0 && (
                                        <span className="text-[13px] font-bold font-mono flex items-center" data-testid="ledger-circulation-amount">
                                            −{formatHundredths(monthly)}
                                            <img src="/assets/bean.png" className="w-[14px] h-[14px] ml-0.5" alt={t('Beans')} />
                                        </span>
                                    )}
                                </div>
                                <p className="text-[11px] mt-2 font-medium">
                                    {monthly > 0
                                        ? t('Goes to the Commons each month: about {rate}% of your balance. It funds community projects.', { rate: twoDp((monthly / balance) * 100) })
                                        : t('Nothing goes to the Commons while you hold {free} Beans or less.', { free: formatHundredths(CIRCULATION_FREE_BEANS) })}
                                </p>
                            </div>
                        );
                    })()}

                    {/* Transaction history */}
                    <div className={preview ? 'flex flex-wrap justify-between items-center gap-2 mb-1 px-1' : 'flex justify-between items-center mb-1 px-1'}>
                        <h3 className="text-lg font-bold text-nature-950 dark:text-white">{t('Recent Transactions')}</h3>
                        {preview ? <LocalCommunityAction feature="beans" label={t('Export mine')} className="text-[11px]" {...ways} /> : <button
                            onClick={async () => {
                                try {
                                    // Signed: the node answers with this member's own balance and transactions only (balances and
                                    // trades are private, 2026-09-28), never the whole community's.
                                    const data = await request<{ balancesCsv: string; transactionsCsv: string }>('GET', '/api/ledger/export');
                                    
                                    const balBlob = new Blob([data.balancesCsv], { type: 'text/csv' });
                                    const balUrl = window.URL.createObjectURL(balBlob);
                                    const balA = document.createElement('a');
                                    balA.href = balUrl;
                                    balA.download = 'beanpool_my_balance.csv';
                                    balA.click();
                                    window.URL.revokeObjectURL(balUrl);
                                    
                                    setTimeout(() => {
                                        const txBlob = new Blob([data.transactionsCsv], { type: 'text/csv' });
                                        const txUrl = window.URL.createObjectURL(txBlob);
                                        const txA = document.createElement('a');
                                        txA.href = txUrl;
                                        txA.download = 'beanpool_my_transactions.csv';
                                        txA.click();
                                        window.URL.revokeObjectURL(txUrl);
                                    }, 500);
                                } catch (e) {
                                    console.error('Export failed', e);
                                    alert(e instanceof Error && e.message ? t('Export failed: {reason}', { reason: e.message }) : t('Export failed'));
                                }
                            }}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-nature-100 dark:bg-nature-800 text-nature-700 dark:text-nature-300 rounded-lg text-[11px] font-bold hover:bg-nature-200 dark:hover:bg-nature-700 dark:hover:text-nature-200 transition-colors border border-nature-200 dark:border-nature-700 shadow-sm cursor-pointer"
                        >
                            {t('⬇️ Export mine')}
                        </button>}
                    </div>

                    {/* core walletListView: "No transactions yet" only from a read that answered with none; a failed read says so,
                        with Try again, above the last list there was (S5). */}
                    {listView.failed && (
                        <div role="alert" data-testid="ledger-txns-failed" className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl p-4 mb-2.5 text-center shadow-sm">
                            <p className="text-[14px] font-medium text-nature-700 dark:text-nature-200 mb-3">{t(WALLET_TRUTH_WORDS.txnsFailed)}</p>
                            <button
                                type="button"
                                onClick={() => { refresh().catch(() => {}); }}
                                className="min-h-[44px] px-4 rounded-xl border-0 bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on text-sm font-bold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                            >
                                {t(WALLET_TRUTH_WORDS.tryAgain)}
                            </button>
                        </div>
                    )}
                    {listView.waiting && (
                        <p role="status" data-testid="ledger-txns-waiting" className="px-1 py-4 text-sm text-nature-600 dark:text-nature-300">{t(WALLET_TRUTH_WORDS.txnsWaiting)}</p>
                    )}
                    {listView.empty ? (
                        <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl p-8 text-center text-nature-500 dark:text-nature-400 text-[14px] shadow-sm font-medium">
                            {t('No transactions yet. Start trading on the Marketplace!')}
                        </div>
                    ) : listView.rows && (
                        <div className="flex flex-col gap-2.5">
                            {rows.map(({ id, sent: isSent, account, note, when, amount, fee, dealPostId, title, quiet }) => {
                                // Received less a fee: the fee, in small words under the figure (core walletRowFeeLine).
                                const feeLine = walletRowFeeLine(fee ?? 0);
                                // A cancelled deal's pair is drawn quiet: nothing was lost or gained.
                                const heading = title ?? (isSent ? t('↑ Sent') : t('↓ Received'));
                                const headingColour = quiet ? 'text-nature-500 dark:text-nature-400' : isSent ? 'text-nature-900 dark:text-white' : 'text-emerald-700 dark:text-emerald-400';
                                const amountColour = quiet ? 'text-nature-500 dark:text-nature-400' : isSent ? 'text-red-500 dark:text-red-300' : 'text-emerald-500 dark:text-emerald-400';
                                // A hold whose deal is known is one button to it (the listing, where the member's deal shows), with no
                                // "View Offer" link inside it: core gives a deal's row no note.
                                if (dealPostId && onNavigate) {
                                    return (
                                        <button
                                            key={id}
                                            type="button"
                                            onClick={() => onNavigate('marketplace', dealPostId)}
                                            data-testid="ledger-held-row"
                                            className="w-full min-h-[44px] text-left cursor-pointer bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-xl p-4 flex flex-wrap justify-between items-center gap-x-2 shadow-sm transition-transform hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40"
                                        >
                                            <span className="block min-w-0 flex-1">
                                                <span className={`block text-[14px] font-bold break-words ${headingColour}`}>
                                                    {heading}
                                                </span>
                                                <span className="block text-[11px] font-bold text-nature-400 mt-1.5 uppercase tracking-wide">{when}</span>
                                                <span className="sr-only">{t('Opens the deal')}</span>
                                            </span>
                                            <span className="flex items-center gap-1 shrink-0">
                                                <span style={{ whiteSpace: 'nowrap' }} className={`text-lg font-bold font-mono ${amountColour} flex items-center`}>
                                                    {isSent ? '−' : '+'}{formatHundredths(amount)}
                                                    <img src="/assets/bean.png" className="w-4 h-4 ml-1" alt={t('Beans')} />
                                                </span>
                                                <span aria-hidden="true" className="text-nature-400 text-lg leading-none">›</span>
                                            </span>
                                            {/* The fee on a line of its own under the row, at its right: beside the figure its words took the
                                                note's width, which wrapped to four short lines at 320 px (re-walk of 26 Dec 2026). */}
                                            {feeLine && <span data-testid="ledger-row-fee" className="basis-full mt-1 text-[11px] text-nature-500 dark:text-nature-400 text-right">{feeLine}</span>}
                                        </button>
                                    );
                                }
                                return (
                                    <div key={id} className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-xl p-4 flex flex-wrap justify-between items-center gap-x-2 shadow-sm transition-transform hover:-translate-y-0.5">
                                        <div className="min-w-0 flex-1">
                                            <p className={`text-[14px] font-bold break-words ${headingColour}`}>
                                                {heading}
                                            </p>
                                            {note === BLOCKED_BEANS_NOTE ? (
                                                <p className="text-[13px] italic text-nature-500 dark:text-nature-400 mt-1 leading-snug">
                                                    {t('Beans from a member you blocked')}
                                                </p>
                                            ) : note && (
                                                <p className="text-[13px] text-nature-700 dark:text-nature-400 mt-1 leading-snug">
                                                    {renderMemoText(note, account)}
                                                </p>
                                            )}
                                            <p className="text-[11px] font-bold text-nature-400 mt-1.5 uppercase tracking-wide">
                                                {when}
                                            </p>
                                        </div>
                                        <p style={{ whiteSpace: 'nowrap' }} className={`shrink-0 text-lg font-bold font-mono ${amountColour} flex items-center`}>
                                            {isSent ? '−' : '+'}{formatHundredths(amount)}
                                            <img src="/assets/bean.png" className="w-4 h-4 ml-1" alt={t('Beans')} />
                                        </p>
                                        {/* The fee under the row, at its right: beside the figure it took the note's width (as above). */}
                                        {feeLine && <p data-testid="ledger-row-fee" className="basis-full mt-1 text-[11px] text-nature-500 dark:text-nature-400 text-right">{feeLine}</p>}
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    {offersHowBeans && (
                        <button type="button" onClick={() => setShowHowBeans(true)} data-testid="ledger-how-beans"
                            className="self-center min-h-[44px] px-3 bg-transparent border-0 rounded-lg text-sm font-semibold text-nature-600 dark:text-nature-300 cursor-pointer break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                            {t(HOW_BEANS_WORDS.door)}
                        </button>
                    )}
                </div>
            )}

            {error && !preview && (
                <div className="animate-in fade-in bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900 rounded-xl p-3 mt-4 text-red-650 dark:text-red-400 text-sm text-center font-bold shadow-sm">
                    {error}
                </div>
            )}

            {showHowBeans && (
                <HowBeansSheet
                    deals={featureOn('escrow')}
                    onClose={() => setShowHowBeans(false)}
                    onGuide={onNavigate ? (slug) => onNavigate('guide', slug) : undefined}
                />
            )}

            <CommonsInfoModal 
                isOpen={showCommonsInfo} 
                onClose={() => setShowCommonsInfo(false)} 
                commonsBalance={standingUnread ? undefined : (balanceInfo?.commonsBalance_c ?? 0)} 
            />

            {showCreditSheet && balanceInfo && (
                <CreditSheet
                    answer={balanceInfo}
                    earning={{ qualifiedValue: balanceInfo.qualifiedValue, avgRating: balanceInfo.avgRating, reviewCount: balanceInfo.reviewCount }}
                    onClose={() => setShowCreditSheet(false)}
                    onGivers={viewerIsMember && !preview && readsBeans && ownBalanceInfo ? () => {
                        setShowCreditSheet(false);
                        setActiveTab('trust');
                        setTimeout(() => document.querySelector('[data-testid="credit-seen-by-givers"]')?.scrollIntoView({ block: 'start' }), 60);
                    } : undefined}
                    onGuide={onNavigate ? (slug) => { setShowCreditSheet(false); onNavigate('guide', slug); } : undefined}
                />
            )}

            {showBudgetModal && myVouching?.budget && (
                <MyBudgetModal
                    vouching={myVouching as MyVouching & { budget: NonNullable<MyVouching['budget']> }}
                    onClose={() => setShowBudgetModal(false)}
                />
            )}
        </div>
    );
}
