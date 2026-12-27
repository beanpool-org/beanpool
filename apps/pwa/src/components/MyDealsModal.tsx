/**
 * Your deals modal: tabbed overview of in-progress (escrow) and completed deals.
 * Accessible: focus trap and Escape to close; the tabs, filters, a deal card that opens something and its
 * Leave Review all work from the keyboard. A card's photo is part of the card (Marty, 4 Nov 2026: a tap anywhere on a
 * small card opens the item): a press on it does what a press on the card does, and the enlarge lives on the item's
 * own page. On a local node the modal is exactly as before the preview came
 * (it still sits under the bottom nav at 320 px, an old bug kept out of this change).
 *
 * In preview (on a node where escrow is off, scratch/global-node/DESIGN-global-showcase-fable.md §1 row 3):
 * fed Example Valley (sampleDeals()), with In Progress / My Posts / History tabs.
 * Every per-state button is a marker action that opens the 🏘️ Local community sheet,
 * and no member deal or balance is read.
 */

import { useState, useEffect, useRef, useMemo } from 'react';
import { getConversations, type Conversation, type MarketplacePost, type MarketplaceTransaction } from '../lib/api';
import { billLines, dealsNeedingMe, openDeals, dealStep, dealStateWords, formatDate, formatNumber, freePriceWords, itemDealTitle, notSeenOfDeal, notSeenWords, standingHistoryLine, standingLines, standingLoweredHistoryLine, standingPanel, perItemCard, t, word, type WordKey, formatHundredths } from '@beanpool/core';
import { ListPhoto } from './ListPhoto';
import { LocalCommunityAction, LocalCommunityStrip, LocalCommunitySheet, type LocalCommunityWays } from './LocalCommunityMark';
import { StartCommunityScreen } from './StartCommunityScreen';
import { SampleHeader, sampleDealChip, sampleDeals } from './ShowcasePreviews';
import { Sentence } from './Sentence';
import { BillsPanel } from './Bills';
import { BeansAmount } from './BeansAmount';

/** A marker's own sheet or Start screen (LocalCommunityAction draws them inside the card): its Escape is its own. */
const MARKER_SHEET = '[data-testid="local-community-sheet"], [data-testid="start-community-screen"]';

/**
 * A deal's status on its badge, shown through t(); a status this build doesn't know, as the node wrote it. Written
 * small, as the web always drew it: the badge's `uppercase` class puts it in capitals, the language's way (`<html lang>`).
 */
const DEAL_STATUS_WORDS: Readonly<Record<string, WordKey>> = {
    pending: word('pending', 'deal status'),
    requested: word('requested', 'deal status'),
    completed: word('completed', 'deal status'),
    cancelled: word('cancelled', 'deal status'),
    rejected: word('rejected', 'deal status'),
};
function dealStatusWords(status: string): string {
    return Object.prototype.hasOwnProperty.call(DEAL_STATUS_WORDS, status) ? t(DEAL_STATUS_WORDS[status]) : String(status ?? '');
}

/** A post's type on its badge (in capitals by its `uppercase` class); a type this build doesn't know, as the node wrote it. */
function postTypeWords(type: string): string {
    return type === 'offer' ? t('offer', undefined, 'post type') : type === 'need' ? t('need', undefined, 'post type') : String(type ?? '');
}

/** The day a deal began, as core writes dates ("3 Oct 2026"), in the member's language; nothing for a date it can't read. */
function dealDate(iso: string | null | undefined): string {
    const d = iso ? new Date(iso) : null;
    return d && Number.isFinite(d.getTime()) ? formatDate(d, 'day-month-year') : '';
}

/** A Beans amount on a card, the language's way (English as before: String(n)); anything else as it came. */
/**
 * A deal that moves no Beans: ended with what it held, if anything, gone back to the payer, or free (amount 0). Its figure
 * carries no sign and no loss colour.
 */
const movesNoBeans = (deal: { status: string; amount_c?: number | null }) => deal.status === 'cancelled' || deal.status === 'rejected' || deal.amount_c === 0;

/** A deal's amount (whole hundredths) as every figure is written; anything else as it came. */
function beans(n: unknown): string {
    return typeof n === 'number' ? formatHundredths(n) : n === null || n === undefined ? '' : String(n);
}

/** A listing's price on My posts, as every card says it: Free at 0, "each" where it is priced for one (the phone's ListingPrice). */
function PostPrice({ item }: { item: MarketplacePost }) {
    if (item.type === 'poll') return null; // a poll has no price
    const free = freePriceWords(item.price_c, item.type);
    if (free) return <>{free}</>;
    return <BeansAmount amount_c={item.price_c} per={item.priceType} words={perItemCard(item)?.price ?? undefined} unknown={beans(item.price_c ?? '?')} />;
}

interface Props extends LocalCommunityWays {
    visible: boolean;
    identity: { publicKey: string } | null;
    onClose: () => void;
    posts?: MarketplacePost[];
    transactions?: MarketplaceTransaction[];
    initialTab?: DealsTab;
    onNavigateToPost?: (postId: string, txId?: string) => void;
    onPromptReview?: (tx: { txId: string; targetPubkey: string; targetCallsign: string; targetRole: 'provider' | 'receiver' }) => void;
    preview?: boolean;
    /**
     * Bills are on here (the node's `features.bills`; DESIGN-getting-paid-fable §4): the Bills tab (components/Bills.tsx), opened
     * at `openBillId`'s sheet when a door names one. Never in preview: a node with bills has Beans.
     */
    bills?: boolean;
    openBillId?: string | null;
    onBillOpened?: () => void;
    onMessage?: (publicKey: string) => void;
    onPostOffer?: () => void;
}

export type DealsTab = 'active' | 'pending' | 'history' | 'bills';

const NO_CURSORS: ReadonlyMap<string, string | null> = new Map();

/**
 * Each of `peers`' read cursor in the one DM the member has with them (the node keeps one per pair), for a request that sits
 * unseen (core notSeenOfDeal, slice N4): null when they have never read it; a peer with no DM is left out, as there is no
 * tick to go by. So is a chat that is still a message request, either way: the node withholds the other's cursor until it
 * is accepted (engine/dm-requests.ts), so a null there says nothing. Only the cursor, the tick's own source.
 */
export function peerCursorsFrom(conversations: readonly Conversation[], me: string, peers: readonly string[]): Map<string, string | null> {
    const out = new Map<string, string | null>();
    for (const c of conversations) {
        if (c.type !== 'dm' || !c.participants?.includes(me)) continue;
        if (c.request && c.request.state !== 'accepted') continue;
        const peer = c.participants.find((p) => p !== me);
        if (!peer || !peers.includes(peer)) continue;
        const at = c.peerLastReadAt ?? null;
        const had = out.get(peer) ?? null;
        out.set(peer, had && (!at || had > at) ? had : at);
    }
    return out;
}

export function MyDealsModal({
    visible,
    identity,
    onClose,
    posts = [],
    transactions = [],
    initialTab = 'pending',
    onNavigateToPost,
    onPromptReview,
    preview = false,
    onNearYou,
    onGuide,
    bills = false,
    openBillId,
    onBillOpened,
    onMessage,
    onPostOffer,
}: Props) {
    const [dealsTab, setDealsTab] = useState<DealsTab>(initialTab);
    // A door to a bill opens the tab even before the node's info says bills are on: only a node with bills sends one.
    const billsShown = !preview && (bills || initialTab === 'bills');
    const [historyFilter, setHistoryFilter] = useState<'all' | 'buying' | 'selling'>('all');

    // The card's sheet: read by the key handler through a ref, so opening it does not re-run the focus effect
    // (which would pull focus back to Close Your deals behind the sheet). Closing it gives focus back to the card.
    const [sheetShown, setSheetShown] = useState<'sheet' | 'start' | null>(null);
    const sheetShownRef = useRef(sheetShown);
    sheetShownRef.current = sheetShown;
    const markFromRef = useRef<HTMLElement | null>(null);
    const openMark = (from: HTMLElement) => { from?.focus?.(); markFromRef.current = from; setSheetShown('sheet'); };
    const closeMark = () => { setSheetShown(null); markFromRef.current?.focus(); };

    const sample = useMemo(() => (preview ? sampleDeals() : null), [preview]);
    const effectiveIdentity = preview ? sample?.identity ?? null : identity;
    const effectivePosts = preview ? sample?.posts ?? [] : posts;
    const effectiveTransactions = preview ? sample?.transactions ?? [] : transactions;

    // For each request of mine still waiting, the other person's read cursor in our one chat (core notSeenOfDeal, slice N4),
    // read once each time the list opens with one in it. Never in preview; none read, nothing said.
    const myKey = preview ? '' : identity?.publicKey ?? '';
    const askedPeers = useMemo(() => (!myKey ? '' : transactions
        .filter((tx) => dealStep(tx, myKey).state === 'asked')
        .map((tx) => (tx.buyerPublicKey === myKey ? tx.sellerPublicKey : tx.buyerPublicKey))
        .sort().join('\n')), [transactions, myKey]);
    const [readCursors, setReadCursors] = useState<ReadonlyMap<string, string | null>>(NO_CURSORS);
    useEffect(() => {
        setReadCursors(NO_CURSORS);
        if (!visible || !myKey || !askedPeers) return;
        let live = true;
        Promise.resolve()
            .then(() => getConversations(myKey))
            .then((answer) => { if (live) setReadCursors(peerCursorsFrom(answer?.conversations ?? [], myKey, askedPeers.split('\n'))); })
            .catch(() => { /* no cursor: no line */ });
        return () => { live = false; };
    }, [visible, myKey, askedPeers]);

    const modalRef = useRef<HTMLDivElement>(null);
    const closeBtnRef = useRef<HTMLButtonElement>(null);

    // Accessibility: Focus trap & Escape key handling for MyDealsModal
    useEffect(() => {
        if (!visible) return;

        // Capture previous active element to restore when deals modal closes
        const prevActive = document.activeElement as HTMLElement | null;

        // Focus close button initially
        const focusTimer = setTimeout(() => {
            closeBtnRef.current?.focus();
        }, 30);

        const handleKeyDown = (e: globalThis.KeyboardEvent) => {
            // If a sheet (card's sheet or a marker's sheet) is open, its own trap and Escape listener take precedence
            if (sheetShownRef.current || document.querySelector(MARKER_SHEET)) return;

            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
                return;
            }

            if (e.key === 'Tab') {
                const container = modalRef.current;
                if (!container) return;

                const focusable = container.querySelectorAll<HTMLElement>(
                    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
                );
                if (focusable.length === 0) return;

                const first = focusable[0];
                const last = focusable[focusable.length - 1];

                // If focus managed to escape behind the overlay, bring it back
                if (!container.contains(document.activeElement)) {
                    e.preventDefault();
                    first.focus();
                    return;
                }

                if (e.shiftKey) {
                    if (document.activeElement === first) {
                        e.preventDefault();
                        last.focus();
                    }
                } else {
                    if (document.activeElement === last) {
                        e.preventDefault();
                        first.focus();
                    }
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);

        return () => {
            clearTimeout(focusTimer);
            window.removeEventListener('keydown', handleKeyDown);
            if (prevActive && typeof prevActive.focus === 'function') {
                prevActive.focus();
            }
        };
    }, [visible, onClose]);

    useEffect(() => {
        if (initialTab) setDealsTab(initialTab);
    }, [initialTab, visible]);

    // ── Data derivation hooks (placed unconditionally before early return) ──
    const activeTxsByPostId = useMemo(() => {
        const map = new Map<string, MarketplaceTransaction[]>();
        const txs = preview ? effectiveTransactions : transactions;
        for (const t of txs) {
            if (t.status === 'pending' || t.status === 'requested') {
                const list = map.get(t.postId);
                if (list) {
                    list.push(t);
                } else {
                    map.set(t.postId, [t]);
                }
            }
        }
        return map;
    }, [preview, effectiveTransactions, transactions]);
    // A one-off listing a standing deal took stays off the board ('pending') while the deal runs, yet nothing is held in
    // trust: each period is paid at its start (DESIGN-standing-deals-upfront-fable §1, §3). Its card says 🔁 STANDING.
    const standingPostIds = useMemo(() => new Set((preview ? effectiveTransactions : transactions)
        .filter(t => !!t.standingId && (t.standingPhase === 'paid' || t.standingPhase === 'short'))
        .map(t => t.postId)), [preview, effectiveTransactions, transactions]);

    const currentPubkey = (preview ? effectiveIdentity : identity)?.publicKey || '';
    const rawTxs = preview ? effectiveTransactions : transactions;
    const postsList = preview ? effectivePosts : posts;
    const effectiveTxs = useMemo(() => {
        if (!rawTxs.length || !postsList.length) return rawTxs;
        const postMap = new Map(postsList.map(p => [p.id, p]));
        return rawTxs.map(t => {
            if (t.postAuthorPublicKey && t.postType) return t;
            const p = postMap.get(t.postId);
            if (!p) return t;
            return {
                ...t,
                postAuthorPublicKey: t.postAuthorPublicKey ?? p.authorPublicKey ?? (p as any).author_pubkey,
                postType: t.postType ?? p.type,
                postRepeatable: t.postRepeatable ?? p.repeatable,
                postLendable: t.postLendable ?? (p as any).lendable,
            };
        });
    }, [rawTxs, postsList]);

    const underWayCount = openDeals(effectiveTxs, currentPubkey).length;
    const needingMeCount = dealsNeedingMe(effectiveTxs, currentPubkey).length;
    const pendingCount = underWayCount;

    const titleRowText = needingMeCount === 1
        ? t('{n} under way · 1 needs you', { n: underWayCount })
        : t('{n} under way · {m} need you', { n: underWayCount, m: needingMeCount });

    const openDealsList = useMemo(() => {
        const list = openDeals(effectiveTxs, currentPubkey);
        return list.slice().sort((a, b) => {
            const aStep = dealStep(a, currentPubkey);
            const bStep = dealStep(b, currentPubkey);
            if (aStep.needsMe && !bStep.needsMe) return -1;
            if (!aStep.needsMe && bStep.needsMe) return 1;
            return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
        });
    }, [effectiveTxs, currentPubkey]);

    if (!visible || !effectiveIdentity) return null;

    const myPosts = (preview ? effectivePosts : posts)
        .filter(p => (p.status === 'active' || p.status === 'paused' || p.status === 'pending') && (p.authorPublicKey === currentPubkey || (p as any).author_pubkey === currentPubkey))
        .sort((a, b) => {
            if (a.status === 'active' && b.status !== 'active') return -1;
            if (b.status === 'active' && a.status !== 'active') return 1;
            return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });

    const getData = (): any[] => {
        if (dealsTab === 'active') return myPosts;
        if (dealsTab === 'pending') return openDealsList;
        // History
        let txs = effectiveTxs.filter(t => t.status === 'completed' || t.status === 'cancelled' || t.status === 'rejected');
        if (historyFilter === 'buying') txs = txs.filter(t => t.buyerPublicKey === currentPubkey);
        if (historyFilter === 'selling') txs = txs.filter(t => t.sellerPublicKey === currentPubkey);
        return txs;
    };

    const listData = getData();

    return (
        <>
            <div className={`fixed inset-0 ${preview ? 'z-[150]' : 'z-[100]'} flex items-end justify-center sm:items-center bg-black/40 backdrop-blur-sm animate-in fade-in duration-200`} role="dialog" aria-modal="true" aria-labelledby="my-deals-title" onClick={onClose}>
                <div
                    ref={modalRef}
                    data-testid={preview ? 'deals-preview' : undefined}
                    className="bg-white dark:bg-nature-950 w-full sm:w-[90vw] sm:max-w-2xl rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col h-[85vh] sm:h-[80vh] animate-in slide-in-from-bottom-full sm:slide-in-from-bottom-10 duration-300"
                    onClick={e => e.stopPropagation()}
                >
                    {/* Handle bar (mobile) */}
                    <div className="w-10 h-1 rounded-full bg-nature-300 dark:bg-nature-700 mx-auto mt-3 sm:hidden" />

                    {/* Header */}
                    <div className="flex justify-between items-center px-6 py-4 border-b border-nature-100 dark:border-nature-800 shrink-0">
                        <div>
                            <h3 id="my-deals-title" className="text-xl font-black text-nature-900 dark:text-white">{t('Your deals')}</h3>
                            <p className="text-xs text-nature-500 dark:text-nature-400 font-medium">
                                {titleRowText}
                            </p>
                        </div>
                        <button
                            ref={closeBtnRef}
                            onClick={onClose}
                            aria-label={t('Close Your deals')}
                            className={`${preview ? 'min-h-[44px] min-w-[44px]' : 'w-8 h-8'} rounded-full bg-nature-100 dark:bg-nature-800 flex items-center justify-center text-nature-500 dark:text-nature-200 hover:bg-nature-200 dark:hover:bg-nature-700 transition-colors font-bold focus-visible:ring-2 focus-visible:ring-nature-500`}
                        >
                            ✕
                        </button>
                    </div>

                {/* Tab bar */}
                <div className="px-4 pt-4 pb-3 border-b border-nature-100 dark:border-nature-800 shrink-0 bg-nature-50/50 dark:bg-nature-900/20">
                    {/* A word is never broken inside it (at 320 px with 1.3x text the tabs read "In Progr|ess", "Histor|y"):
                        a label wraps at its spaces, each tab is at least as wide as its longest word and its count, and
                        where even those don't fit side by side the tabs wrap onto a second row. */}
                    <div className="flex flex-wrap gap-y-1 bg-nature-100 dark:bg-nature-800 rounded-xl p-1 shadow-inner">
                        {[
                            { id: 'pending' as const, label: t('In Progress'), badge: pendingCount },
                            { id: 'active' as const, label: t('My Posts') },
                            { id: 'history' as const, label: t('History') },
                            ...(billsShown ? [{ id: 'bills' as const, label: billLines.tab() }] : []),
                        ].map((tab: { id: DealsTab; label: string; badge?: number }) => (
                            <button
                                key={tab.id}
                                onClick={() => setDealsTab(tab.id)}
                                className={`flex-1 flex gap-2 justify-center items-center px-1 py-2 text-sm font-bold leading-tight rounded-lg transition-all ${preview ? 'min-h-[44px] ' : ''}${
                                    dealsTab === tab.id
                                        ? 'bg-white dark:bg-nature-900 text-nature-900 dark:text-white shadow-sm'
                                        : 'text-nature-500 hover:text-nature-700 dark:text-nature-300 dark:hover:text-nature-300'
                                }`}
                            >
                                <span className="text-center">{tab.label}</span>
                                {tab.badge && tab.badge > 0 ? (
                                    <span className="shrink-0 bg-bp-danger-fill text-bp-danger-on text-[10px] font-black px-1.5 py-0.5 rounded-full shadow-sm">
                                        {tab.badge}
                                    </span>
                                ) : null}
                            </button>
                        ))}
                    </div>

                    {/* History sub-filter */}
                    {dealsTab === 'history' && (
                        <div className="flex flex-wrap justify-center gap-2 mt-3">
                            {[{ id: 'all' as const, label: t('All') }, { id: 'buying' as const, label: t('Received') }, { id: 'selling' as const, label: t('Given') }].map(f => (
                                <button
                                    key={f.id}
                                    onClick={() => setHistoryFilter(f.id)}
                                    className={`${
                                        preview ? 'min-h-[44px] min-w-[44px] px-3.5 py-2 flex items-center justify-center' : 'px-3 py-1'
                                    } text-xs font-bold rounded-full border transition-colors ${
                                        historyFilter === f.id
                                            ? 'bg-nature-800 dark:bg-nature-200 text-white dark:text-nature-900 border-nature-900 dark:border-nature-100'
                                            : 'bg-white dark:bg-nature-900 text-nature-600 dark:text-nature-400 border-nature-200 dark:border-nature-700 hover:bg-oat-50 dark:hover:bg-nature-800 dark:hover:text-nature-300'
                                    }`}
                                >
                                    {f.label}
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                {/* List */}
                <div className="flex-1 overflow-y-auto p-4 bg-oat-50/30 dark:bg-nature-950">
                    {preview && (
                        <div data-testid="deals-preview-head" className="mb-4">
                            <LocalCommunityStrip
                                feature="escrow"
                                onNearYou={onNearYou ? () => { onClose(); onNearYou(); } : undefined}
                                onGuide={onGuide ? (slug) => { onClose(); onGuide(slug); } : undefined}
                            />
                            <SampleHeader />
                        </div>
                    )}
                    {dealsTab === 'bills' && billsShown ? (
                        <BillsPanel me={currentPubkey} openBillId={openBillId} onBillOpened={onBillOpened} onMessage={onMessage}
                            onOpenPost={onNavigateToPost ? (postId) => onNavigateToPost(postId) : undefined} onPostOffer={onPostOffer} />
                    ) : listData.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-16 text-center">
                            <span className="text-5xl opacity-30 mb-4">{dealsTab === 'history' ? '📜' : dealsTab === 'pending' ? '🤝' : '📋'}</span>
                            <h4 className="font-bold text-lg text-nature-900 dark:text-white mb-2">
                                {dealsTab === 'history' ? t('No history yet') : dealsTab === 'pending' ? t('No deals in progress') : t('No active posts')}
                            </h4>
                            <p className="text-nature-500 dark:text-nature-400 text-sm mb-6 max-w-xs">
                                {dealsTab === 'active'
                                    ? t('Post an offer or need to get started on the marketplace!')
                                    : dealsTab === 'pending'
                                    ? t('Accepted deals will appear here while they are held in trust.')
                                    : t('Completed or cancelled deals will show up here.')}
                            </p>
                            {dealsTab === 'active' && (
                                <button
                                    onClick={() => { onClose(); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                                    className={preview ? "px-6 py-2.5 rounded-xl bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on font-bold text-sm shadow-md transition-colors" : "px-6 py-2.5 rounded-xl bg-indigo-600 text-white font-bold text-sm shadow-md hover:bg-indigo-700 transition-colors"}
                                >
                                    {t('+ Create a Post')}
                                </button>
                            )}
                        </div>
                    ) : (
                        <div className="flex flex-col gap-3">
                            {listData.map((item: any) => {
                                // Transaction view (History + Pending)
                                if (dealsTab === 'history' || dealsTab === 'pending') {
                                    const isBuyer = item.buyerPublicKey === (preview ? effectiveIdentity.publicKey : identity?.publicKey);
                                    const isCompleted = item.status === 'completed';
                                    const isPending = item.status === 'pending';
                                    const isRequested = item.status === 'requested';
                                    // A standing deal still running, on its current period's row (DESIGN-standing-deals-fable §2.2): one card
                                    // with 🔁 STANDING and its panel's line; short of the next period, its row is the period last settled,
                                    // and the card still opens the listing, where Stop is.
                                    const standing = dealsTab === 'pending' ? standingPanel(item, currentPubkey, (iso) => formatDate(new Date(iso), 'day-month')) : null;
                                    const isInteractive = isPending || !!standing || (dealsTab === 'pending' && isRequested);
                                    // Core's rule: a standing deal asks for one review, on its first period (design §3).
                                    const needsReview = !standing && isCompleted && dealStep(item, currentPubkey).state === 'done-to-review';
                                    // An ended standing deal's History line: stopped in the grace, or its grace run out (amendment §1, §2);
                                    // else a period paid at less than the price by agreement, in the Ledger memo's words
                                    // (DESIGN-getting-paid-fable §3.2), as on the phone.
                                    const historyLine = dealsTab === 'history'
                                        ? (standingHistoryLine(item, currentPubkey, (iso) => formatDate(new Date(iso), 'day-month'))
                                            ?? standingLoweredHistoryLine(item, effectiveTransactions, currentPubkey))
                                        : null;
                                    const partnerCallsign = isBuyer ? item.sellerCallsign : item.buyerCallsign;
                                    const partnerKey = isBuyer ? item.sellerPublicKey : item.buyerPublicKey;
                                    const notSeenText = !preview && dealsTab === 'pending' && !standing ? notSeenWords(notSeenOfDeal({
                                        asked: dealStep(item, currentPubkey).state === 'asked',
                                        chat: readCursors.has(partnerKey),
                                        createdAt: item.createdAt,
                                        peerReadAt: readCursors.get(partnerKey) ?? null,
                                    }, Date.now()), partnerCallsign || null) : null;

                                    if (!preview) {
                                        return (
                                            <div
                                                key={item.id}
                                                data-testid={`deal-card-${item.id}`}
                                                role={isInteractive ? 'button' : undefined}
                                                tabIndex={isInteractive ? 0 : undefined}
                                                aria-label={isInteractive ? t('View deal: {title}', { title: item.postTitle ? itemDealTitle(item, item.postTitle) : item.postTitle }) : undefined}
                                                onKeyDown={isInteractive ? (e) => {
                                                    if (e.key === 'Enter' || e.key === ' ') {
                                                        e.preventDefault();
                                                        if (onNavigateToPost) {
                                                            onClose();
                                                            onNavigateToPost(item.postId, item.id);
                                                        }
                                                    }
                                                } : undefined}
                                                onClick={() => {
                                                    if (isInteractive && onNavigateToPost) {
                                                        onClose();
                                                        onNavigateToPost(item.postId, item.id);
                                                    }
                                                }}
                                                className={`bg-white dark:bg-nature-900 border rounded-2xl p-4 shadow-sm relative overflow-hidden transition-all ${
                                                    // The emerald "held" look is for beans in trust only (pending), as on the phone; a request is tappable but holds nothing yet.
                                                    isInteractive ? `${isPending ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/10 dark:bg-emerald-950/20' : 'border-nature-200 dark:border-nature-800'} cursor-pointer hover:border-emerald-400 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500`
                                                    : isCompleted ? 'border-nature-200 dark:border-nature-800'
                                                    : 'border-nature-200/50 dark:border-nature-800/50 opacity-60 grayscale-[50%]'
                                                }`}
                                            >
                                                <div className="flex gap-3 mb-2">
                                                    {item.coverImage ? (
                                                        <div className="relative w-14 h-14 rounded-xl overflow-hidden border border-nature-100 dark:border-nature-800 shrink-0">
                                                            <ListPhoto photo={item.coverImage} fallback={<span className="w-full h-full flex items-center justify-center bg-nature-100 dark:bg-nature-800" aria-hidden="true"><span className="text-xl opacity-50">{isBuyer ? '🛒' : '🏷️'}</span></span>} alt={t('Cover', undefined, "a listing's cover photo")} className="w-full h-full object-cover" />
                                                        </div>
                                                    ) : (
                                                        <div className="w-14 h-14 rounded-xl bg-nature-100 dark:bg-nature-800 flex items-center justify-center shrink-0">
                                                            <span className="text-xl opacity-50">{isBuyer ? '🛒' : '🏷️'}</span>
                                                        </div>
                                                    )}
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex flex-wrap justify-between items-start gap-x-2 gap-y-1 mb-1">
                                                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                                                                {/* A standing deal's row out of trust (short: the period last settled) is no finished deal:
                                                                    its card says 🔁 STANDING only, never "completed" (round 2 of #3000), as on the phone. */}
                                                                {!(standing && !isPending) && (
                                                                <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md ${
                                                                    isCompleted ? 'bg-bp-chip-ok-tint text-bp-chip-ok-ink'
                                                                    : (isPending || isRequested) ? 'bg-bp-chip-warn-tint text-bp-chip-warn-ink'
                                                                    : 'bg-nature-200 text-nature-700 dark:bg-nature-800 dark:text-nature-300'
                                                                }`}>
                                                                    {dealStatusWords(item.status)}
                                                                </span>
                                                                )}
                                                                {standing && (
                                                                    <span data-testid={`standing-chip-${item.id}`} className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-bp-chip-ok-tint text-bp-chip-ok-ink">
                                                                        {standingLines.chip()}
                                                                    </span>
                                                                )}
                                                                <span className="text-[10px] text-nature-400 font-bold">
                                                                    {dealDate(item.createdAt)}
                                                                </span>
                                                            </div>
                                                            <div className="flex items-center shrink-0 whitespace-nowrap ml-auto">
                                                                {/* A cancelled or turned-down deal moved nothing: its figure has no sign and no loss colour (W19). */}
                                                                <span data-testid={`deal-amount-${item.id}`} className={`font-black text-sm ${movesNoBeans(item) ? 'text-nature-500 dark:text-nature-400' : isBuyer ? 'text-red-500 dark:text-red-300' : 'text-emerald-500 dark:text-emerald-400'}`}>
                                                                    <BeansAmount amount_c={item.amount_c} sign={movesNoBeans(item) ? '' : isBuyer ? '−' : '+'} unknown={beans(item.amount_c)} />
                                                                </span>
                                                            </div>
                                                        </div>
                                                        <h4 dir="auto" className="font-bold text-nature-950 dark:text-white text-[15px] truncate">
                                                            {item.postTitle ? itemDealTitle(item, item.postTitle) : item.postTitle}
                                                        </h4>
                                                        {dealsTab === 'pending' && (
                                                            <p data-testid={`deal-state-${item.id}`} role={standing?.warning ? 'alert' : undefined}
                                                                className={`text-xs mt-1 break-words ${standing?.warning ? 'font-bold text-amber-800 dark:text-amber-300' : 'text-nature-600 dark:text-nature-400'}`}>
                                                                {standing ? standing.status : dealStateWords(dealStep(item, currentPubkey), partnerCallsign)}
                                                            </p>
                                                        )}
                                                        {/* My request still waiting, and the other person not in our chat since I made it
                                                            (core notSeenOfDeal): the same for everyone, from the tick's cursor alone. */}
                                                        {notSeenText && (
                                                            <p data-testid={`deal-not-seen-${item.id}`} dir="auto" className="text-xs mt-1 break-words text-nature-600 dark:text-nature-400">{notSeenText}</p>
                                                        )}
                                                        {/* The payer's open ask to pay less, for either side (DESIGN-getting-paid-fable §3.2): its line only;
                                                            the card opens the listing, where Answer and Take it back are (small cards open the item). */}
                                                        {standing?.askLine && (
                                                            <p data-testid={`deal-ask-${item.id}`} dir="auto" className="text-xs mt-1 break-words font-bold text-nature-900 dark:text-white">{standing.askLine}</p>
                                                        )}
                                                        {historyLine && (
                                                            <p data-testid={`deal-history-${item.id}`} dir="auto" className="text-xs mt-1 break-words text-nature-600 dark:text-nature-400">{historyLine}</p>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="flex justify-between items-end">
                                                    <p className="text-[11px] text-nature-500 dark:text-nature-400 font-medium">
                                                        <Sentence
                                                            text={isBuyer ? t('Bought from {who}') : t('Sold to {who}')}
                                                            parts={{ who: <span className="text-nature-800 dark:text-nature-300 font-bold">{partnerCallsign}</span> }}
                                                        />
                                                    </p>
                                                    {needsReview && onPromptReview && (
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                onPromptReview({
                                                                    txId: item.id,
                                                                    targetPubkey: isBuyer ? item.sellerPublicKey : item.buyerPublicKey,
                                                                    targetCallsign: partnerCallsign,
                                                                    targetRole: isBuyer ? 'provider' : 'receiver',
                                                                });
                                                            }}
                                                            className="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 dark:bg-amber-900/40 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-500 text-xs font-bold rounded-lg border border-amber-300 dark:border-amber-800 transition-colors shadow-sm"
                                                        >
                                                            {t('Leave Review')}
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    }

                                    // Preview rendering. The card's keys are the card's own: a key on its marker button (or
                                    // inside the marker's sheet, drawn within the card) is left to that button.
                                    const chip = sampleDealChip(item.status);
                                    return (
                                        <div
                                            key={item.id}
                                            data-testid={`sample-deal-${item.id}`}
                                            role="button"
                                            tabIndex={0}
                                            aria-label={item.postTitle}
                                            onKeyDown={(e) => {
                                                if (e.target !== e.currentTarget) return;
                                                if (e.key === 'Enter' || e.key === ' ') {
                                                    e.preventDefault();
                                                    openMark(e.currentTarget);
                                                }
                                            }}
                                            onClick={(e) => openMark(e.currentTarget)}
                                            className={`bg-white dark:bg-nature-900 border rounded-2xl p-4 shadow-sm relative overflow-hidden transition-all cursor-pointer hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                                                isRequested
                                                    ? 'border-nature-300 dark:border-nature-700 bg-nature-50/50 dark:bg-nature-950/30'
                                                    : isPending
                                                    ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/10 dark:bg-emerald-950/20'
                                                    : 'border-nature-200 dark:border-nature-800'
                                            }`}
                                        >
                                            <div className="flex gap-3 mb-2">
                                                {item.coverImage ? (
                                                    <div className="relative w-14 h-14 rounded-xl overflow-hidden border border-nature-100 dark:border-nature-800 shrink-0">
                                                        <ListPhoto photo={item.coverImage} fallback={<span className="w-full h-full flex items-center justify-center bg-nature-100 dark:bg-nature-800 text-xl text-nature-600 dark:text-nature-300" aria-hidden="true">{isBuyer ? '🛒' : '🏷️'}</span>} alt={t('Cover', undefined, "a listing's cover photo")} className="w-full h-full object-cover" />
                                                    </div>
                                                ) : (
                                                    <div className="w-14 h-14 rounded-xl bg-nature-100 dark:bg-nature-800 flex items-center justify-center shrink-0">
                                                        <span className="text-xl text-nature-600 dark:text-nature-300">{isBuyer ? '🛒' : '🏷️'}</span>
                                                    </div>
                                                )}
                                                <div className="flex-1 min-w-0">
                                                    {/* When the chip and the amount don't fit one line (320 px @130%), the chip wraps
                                                        between its words; a chip word too wide for what is left drops the amount to the
                                                        next line. Never on top of each other. */}
                                                    <div className="flex flex-wrap justify-between items-start gap-x-2 gap-y-1 mb-1">
                                                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 grow basis-0 min-w-min">
                                                            {chip && (
                                                                <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md max-w-full break-words ${chip.tone}`}>
                                                                    {chip.label}
                                                                </span>
                                                            )}
                                                            <span className="text-[10px] text-nature-400 font-bold shrink-0 whitespace-nowrap">
                                                                {dealDate(item.createdAt)}
                                                            </span>
                                                        </div>
                                                        <div className="flex items-center shrink-0 whitespace-nowrap ml-auto">
                                                            <span className={`font-black text-sm whitespace-nowrap shrink-0 ${movesNoBeans(item) ? 'text-nature-500 dark:text-nature-400' : isBuyer ? 'text-bp-ink-danger' : 'text-emerald-500 dark:text-emerald-400'}`}>
                                                                <BeansAmount amount_c={item.amount_c} sign={movesNoBeans(item) ? '' : isBuyer ? '−' : '+'} unknown={beans(item.amount_c)} />
                                                            </span>
                                                        </div>
                                                    </div>
                                                    <h4 dir="auto" className="font-bold text-nature-950 dark:text-white text-[15px] line-clamp-2 leading-snug">
                                                        {item.postTitle}
                                                    </h4>
                                                </div>
                                            </div>

                                            {/* Per-state detail and action in preview */}
                                            {isRequested && (
                                                <div className="mt-3" data-testid="sample-deal-line">
                                                    <p className="mb-2 text-sm text-nature-600 dark:text-nature-300">{t('A neighbour offered to do this. Approve to hold the Beans in trust.')}</p>
                                                    <LocalCommunityAction
                                                        feature="escrow"
                                                        label={t('Approve and hold in trust')}
                                                        className="w-full text-xs min-h-[44px]"
                                                        onNearYou={onNearYou ? () => { onClose(); onNearYou(); } : undefined}
                                                        onGuide={onGuide ? (slug) => { onClose(); onGuide(slug); } : undefined}
                                                    />
                                                </div>
                                            )}

                                            {isPending && (
                                                <div className="mt-3" data-testid="sample-deal-line">
                                                    <p className="mb-2 text-sm text-nature-600 dark:text-nature-300">{t('Held in trust until the job is done.')}</p>
                                                    <LocalCommunityAction
                                                        feature="escrow"
                                                        label={t('Approve and release')}
                                                        className="w-full text-xs min-h-[44px]"
                                                        onNearYou={onNearYou ? () => { onClose(); onNearYou(); } : undefined}
                                                        onGuide={onGuide ? (slug) => { onClose(); onGuide(slug); } : undefined}
                                                    />
                                                </div>
                                            )}

                                            {dealsTab === 'history' && (
                                                <div className="flex flex-wrap justify-between items-end gap-2 mt-2">
                                                    <p className="text-[11px] text-nature-500 dark:text-nature-400 font-medium">
                                                        {isBuyer ? t('Bought from {who}', { who: partnerCallsign }) : t('Sold to {who}', { who: partnerCallsign })}
                                                    </p>
                                                    {isCompleted && (
                                                        <div data-testid="sample-deal-line" className="ml-auto max-w-full">
                                                            <LocalCommunityAction
                                                                feature="escrow"
                                                                label={t('Leave Review')}
                                                                className="text-xs py-1.5 px-3 min-h-[44px] min-w-[44px]"
                                                                onNearYou={onNearYou ? () => { onClose(); onNearYou(); } : undefined}
                                                                onGuide={onGuide ? (slug) => { onClose(); onGuide(slug); } : undefined}
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                }

                                // Active Posts View
                                if (!preview) {
                                    const coverImage = item.photos && item.photos.length > 0 ? item.photos[0] : null;
                                    const relatedTx = activeTxsByPostId.get(item.id)?.[0];
                                    const standingTaken = item.status === 'pending' && relatedTx?.status !== 'pending' && standingPostIds.has(item.id);
                                    const isHeld = !standingTaken && (item.status === 'pending' || relatedTx?.status === 'pending');
                                    const isActionRequired = relatedTx?.status === 'requested' && ((item.authorPublicKey ?? (item as any).author_pubkey) === currentPubkey);

                                    return (
                                        <div
                                            key={item.id}
                                            data-testid={`deal-card-${item.id}`}
                                            role="button"
                                            tabIndex={0}
                                            aria-label={t('View post: {title}', { title: item.title })}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' || e.key === ' ') {
                                                    e.preventDefault();
                                                    if (onNavigateToPost) {
                                                        onClose();
                                                        onNavigateToPost(item.id);
                                                    }
                                                }
                                            }}
                                            onClick={() => {
                                                if (onNavigateToPost) {
                                                    onClose();
                                                    onNavigateToPost(item.id);
                                                }
                                            }}
                                            className={`bg-white dark:bg-nature-900 border rounded-2xl p-4 shadow-sm cursor-pointer hover:shadow-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                                                isHeld
                                                    ? 'bg-emerald-50/10 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800'
                                                    : isActionRequired
                                                    ? 'bg-amber-50/20 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700'
                                                    : 'border-nature-200 dark:border-nature-800'
                                            }`}
                                        >
                                            <div className="flex gap-4">
                                                {coverImage ? (
                                                    <div className="relative w-14 h-14 rounded-xl overflow-hidden border border-nature-100 dark:border-nature-800 shrink-0">
                                                        <ListPhoto photo={coverImage} fallback={<span className="w-full h-full flex items-center justify-center bg-nature-100 dark:bg-nature-800" aria-hidden="true"><span className="text-xl opacity-50">📦</span></span>} alt={t('Cover', undefined, "a listing's cover photo")} className="w-full h-full object-cover" />
                                                    </div>
                                                ) : (
                                                    <div className="w-14 h-14 rounded-xl bg-nature-100 dark:bg-nature-800 flex items-center justify-center shrink-0">
                                                        <span className="text-xl opacity-50">📦</span>
                                                    </div>
                                                )}
                                                <div className="flex-1 min-w-0 flex flex-col justify-center">
                                                    <div className="flex flex-wrap justify-between items-start gap-x-2 gap-y-1 mb-1">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md ${
                                                                item.type === 'offer' ? 'bg-bp-chip-ok-tint text-bp-chip-ok-ink'
                                                                : 'bg-nature-200 text-nature-700 dark:bg-nature-800 dark:text-nature-300'
                                                            }`}>
                                                                {postTypeWords(item.type)}
                                                            </span>
                                                            {item.status === 'paused' && (
                                                                <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/35 text-amber-800 dark:text-amber-400">
                                                                    {t('⏸ PAUSED')}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="flex items-center">
                                                            <span className="font-black text-sm text-indigo-500 dark:text-indigo-300">
                                                                <PostPrice item={item} />
                                                            </span>
                                                        </div>
                                                    </div>
                                                    <h4 dir="auto" className="font-bold text-nature-950 dark:text-white text-[15px] truncate mb-1">
                                                        {item.title}
                                                    </h4>
                                                    <p className={`text-[11px] font-bold uppercase tracking-wide ${
                                                        isActionRequired ? 'text-amber-800 dark:text-amber-400' : 'text-nature-500 dark:text-nature-400'
                                                    }`}>
                                                        {(() => {
                                                            if (standingTaken) {
                                                                return standingLines.chip();
                                                            } else if (isHeld) {
                                                                return t('🤝 Held in Trust');
                                                            } else if (relatedTx?.status === 'requested') {
                                                                return isActionRequired ? t('⚠️ Action Required') : t('⏳ Awaiting Approval');
                                                            } else if (item.status === 'paused') {
                                                                return t('⏸ PAUSED');
                                                            }
                                                            return t('🟢 Active');
                                                        })()}
                                                    </p>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                }

                                // Active Posts View in Preview
                                const coverImage = item.photos && item.photos.length > 0 ? item.photos[0] : null;
                                return (
                                    <div
                                        key={item.id}
                                        data-testid={`sample-deal-${item.id}`}
                                        role="button"
                                        tabIndex={0}
                                        aria-label={item.title}
                                        onKeyDown={(e) => {
                                            if (e.target !== e.currentTarget) return;
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                openMark(e.currentTarget);
                                            }
                                        }}
                                        onClick={(e) => openMark(e.currentTarget)}
                                        className="bg-white dark:bg-nature-900 border rounded-2xl p-4 shadow-sm cursor-pointer hover:shadow-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 border-nature-300 dark:border-nature-700 bg-nature-50/50 dark:bg-nature-950/30"
                                    >
                                        <div className="flex gap-4">
                                            {coverImage ? (
                                                <div className="relative w-14 h-14 rounded-xl overflow-hidden border border-nature-100 dark:border-nature-800 shrink-0">
                                                    <ListPhoto photo={coverImage} fallback={<span className="w-full h-full flex items-center justify-center bg-nature-100 dark:bg-nature-800 text-xl text-nature-600 dark:text-nature-300" aria-hidden="true">📦</span>} alt={t('Cover', undefined, "a listing's cover photo")} className="w-full h-full object-cover" />
                                                </div>
                                            ) : (
                                                <div className="w-14 h-14 rounded-xl bg-nature-100 dark:bg-nature-800 flex items-center justify-center shrink-0">
                                                    <span className="text-xl text-nature-600 dark:text-nature-300">📦</span>
                                                </div>
                                            )}
                                            <div className="flex-1 min-w-0 flex flex-col justify-center">
                                                <div className="flex flex-wrap justify-between items-start gap-x-2 gap-y-1 mb-1">
                                                    <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md shrink-0 whitespace-nowrap ${
                                                        item.type === 'offer' ? 'bg-bp-chip-ok-tint text-bp-chip-ok-ink'
                                                        : 'bg-bp-chip-need-tint text-bp-chip-need-ink'
                                                    }`}>
                                                        {postTypeWords(item.type)}
                                                    </span>
                                                    <div className="flex items-center ml-auto">
                                                        <span className="font-black text-sm text-indigo-500 dark:text-indigo-300">
                                                            <PostPrice item={item} />
                                                        </span>
                                                    </div>
                                                </div>
                                                <h4 dir="auto" className="font-bold text-nature-950 dark:text-white text-[15px] line-clamp-2 leading-snug mb-1">
                                                    {item.title}
                                                </h4>
                                                <p className="text-[11px] font-bold uppercase tracking-wide text-bp-ink-warning">
                                                    <span aria-hidden="true">⚠️ </span>
                                                    <span>{t('Action Required')}</span>
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
            </div>
            {sheetShown === 'sheet' && (
                <LocalCommunitySheet
                    feature="escrow"
                    onClose={closeMark}
                    onStart={() => setSheetShown('start')}
                    onNearYou={onNearYou ? () => { onClose(); onNearYou(); } : undefined}
                    onGuide={onGuide ? (slug) => { onClose(); onGuide(slug); } : undefined}
                    returnFocus={() => markFromRef.current}
                />
            )}
            {sheetShown === 'start' && (
                <StartCommunityScreen
                    onClose={closeMark}
                    onNearYou={onNearYou ? () => { onClose(); onNearYou(); } : undefined}
                    returnFocus={() => markFromRef.current}
                />
            )}
        </>
    );
}
