/**
 * The Pulse — Local Community Activity Feed (Phase 3).
 *
 * Consumes Contract B:
 * - GET /api/pulse/feed (public read, cursor pagination, category filtering)
 * - POST /api/member/pulse/items/:id/mute (signed owner mutation)
 *
 * Rules:
 * - Facade cards, NOT embeds: taps open external post on platform.
 * - Prioritizes creator attribution: "my neighbour made this".
 * - Honest empty states. A quiet week asks nothing: two plain sentences, the one add button in the middle, and a line to
 *   the How it works chip (the web has no Learn lane; DESIGN-pulse-home-fable.md §3.4).
 * - One add button, Add to Pulse, bottom right as the Market's ADD POST; on the worldwide community no add button and no
 *   nudges until adding there has rules for new people (§3.2, §3.8; core pulseAddsHere). Your channels stays.
 * - Responsive at 320dp and 1.3x font scale with pagination and filtering.
 * - Local knowledge's card (slice KP; DESIGN-local-knowledge-amend-fable.md §2.12, §3.8): the feed is read `with=knowledge`,
 *   and an item with `source: 'knowledge'` is drawn by PulseKnowledgeCard, never the creator's card. It sits in the feed's
 *   own order under Neighbours ("All" only: the node gives none under a category). Its rows open the page in Learn, its foot
 *   Learn. A day's card can move between two page reads, so Load more keeps the newest copy where it stands (core
 *   mergePulseFeedPages, the phone's rule).
 * - At most three posts in a row from one person; the rest of the run is one row that opens them (core pulse-fold.ts, the
 *   phone's rule). A post Home sends the member to (`openItemId`) opens the row it is folded in.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { CATEGORIES, PULSE_PAGE_WORDS, isPulseKnowledgeCard, mergePulseFeedPages, pulseAddsHere, pulseFoldAwaitsNextPage, pulseFoldHiding, pulseFoldRows, t, togglePulseFold, type ChannelCategory, type PulseOpenFolds } from '@beanpool/core';
import {
    type PulseFeedItem,
    type MemberCreatorChannel,
    getPulseFeed,
    getMemberChannels,
    mutePulseItem,
    deletePulseItem,
} from '../lib/api';
import { type BeanPoolIdentity } from '../lib/identity';
import { isOfficialSource } from '../lib/pulse';
import { PulseFeedCard } from '../components/PulseFeedCard';
import { PulseKnowledgeCard } from '../components/PulseKnowledgeCard';
import { PulseFoldRow } from '../components/PulseFoldRow';
import { PulseNudges } from '../components/PulseNudges';
import { AddButton } from '../components/AddButton';
import { ChannelsPage } from './ChannelsPage';
import { PulseIntakePage } from './PulseIntakePage';
import { useOpensAtTop } from '../lib/opens-at-top';

/** The chip whose lane holds BeanPool's how-to videos (core's label, "How it works"): the quiet week's last line names it. */
const LEARN_CHIP = CATEGORIES.find(c => c.id === 'learn') ?? CATEGORIES[0];

interface Props {
    identity: BeanPoolIdentity | null;
    onOpenProfile: (pubkey: string) => void;
    /** The community's kind as its node says it (CommunityInfo.profile): no Add to Pulse on the worldwide one yet. */
    profile?: string | null;
    /** The app's doors (App.tsx navigateToTab): the knowledge card opens `learn-page` + the page's id, or `learn`. */
    onNavigate?: (tab: string, contextId?: string) => void;
    /** A post the member was sent here for (Home's Pulse card): the row it is folded in opens. */
    openItemId?: string | null;
    onOpenItemTaken?: () => void;
}

export function PulsePage({ identity, onOpenProfile, profile, onNavigate, openItemId, onOpenItemTaken }: Props) {
    // Add to Pulse waits on the worldwide community (Marty's pick 3 of 14 Nov 2026); a local community adds at once.
    const addsHere = pulseAddsHere(profile);
    const [view, setView] = useState<'feed' | 'channels' | 'intake'>('feed');
    const [intakeParams, setIntakeParams] = useState<{ url?: string; channelId?: string }>({});
    // Your channels and Add to Pulse open at their top, and Back puts the feed where the member left it (lib/opens-at-top).
    const pageTop = useOpensAtTop<HTMLDivElement, typeof view>(view, 'feed');

    // Feed state
    const [lane, setLane] = useState<'neighbours' | 'local'>('neighbours');
    const [items, setItems] = useState<PulseFeedItem[]>([]);
    const [selectedCategory, setSelectedCategory] = useState<ChannelCategory | 'all'>('all');
    const [nextCursor, setNextCursor] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // Load more that didn't come back: said under the list, with the button to try again (sweep S14).
    const [moreFailed, setMoreFailed] = useState(false);

    // Channels state for nudges
    const [memberChannels, setMemberChannels] = useState<MemberCreatorChannel[]>([]);

    const localItems = items.filter(isOfficialSource);
    const neighbourItems = items.filter(i => !isOfficialSource(i));
    const localLaneAvailable = localItems.length > 0;
    const activeLane = (lane === 'local' && localLaneAvailable) ? 'local' : 'neighbours';
    const visibleItems = activeLane === 'local' ? localItems : neighbourItems;

    // Each read of the list takes the next number, and a chip tapped takes one too: an answer whose number is not the
    // newest is dropped, and only the newest read ends the wait. A check on the chip alone let an old read through
    // when the member went to chip B and back to A while A's earlier refresh was still reading (Sonnet on #3462).
    const feedRead = useRef(0);
    // The read whose pages the list holds: an answer not yet in leaves the old cursor behind.
    const listRead = useRef(0);

    const loadFeed = useCallback(async (isRefresh = false, category = selectedCategory, cover = 0) => {
        const read = ++feedRead.current;
        const stillNewest = () => feedRead.current === read;
        if (isRefresh) {
            setRefreshing(true);
        } else {
            setLoading(true);
        }
        setError(null);

        try {
            const feedCategory = category === 'all' ? undefined : category;
            const res = await getPulseFeed({
                category: feedCategory,
                limit: 20,
                withKnowledge: true,
            });

            if (!stillNewest()) return;

            // `cover`: the posts the list held when the member went to Your channels or Add to Pulse. The read goes on down
            // the cursor Load more follows until it has as many, so the pages under the first are still there when it lands
            // and the place Back put them at isn't cut to the first page's end (review of #3462). A page that doesn't come
            // back fails the whole read, as a refresh that fails: the list stays as it was, and the box above says so.
            let shown = res.items || [];
            let cursor = res.nextCursor;
            while (cursor && shown.length < cover) {
                const page = await getPulseFeed({ category: feedCategory, cursor, limit: 50, withKnowledge: true });
                if (!stillNewest()) return;
                const merged = mergePulseFeedPages(shown, page.items || []);
                cursor = page.nextCursor;
                if (merged.length === shown.length) break;
                shown = merged;
            }

            listRead.current = read;
            setItems(shown);
            setNextCursor(cursor);
            setMoreFailed(false);
        } catch (e: any) {
            if (stillNewest()) {
                setError(e?.message || t('Could not load community feed.'));
            }
        } finally {
            // Only the newest read ends the wait: an earlier chip's answer coming in late left the new chip's read
            // without its spinner, over the earlier chip's posts (sweep S14).
            if (stillNewest()) {
                setLoading(false);
                setRefreshing(false);
            }
        }
    }, [selectedCategory]);

    const loadChannels = useCallback(async () => {
        if (!identity) return;
        try {
            const res = await getMemberChannels();
            setMemberChannels(res.channels || []);
        } catch {}
    }, [identity]);

    // Back on the feed from Your channels or Add to Pulse, the posts it had stay on screen while it reads again (the
    // refresh's spinner, not the page's): the page keeps its length, so the scroll it comes back to is still there. The
    // read covers every page the list had loaded (loadFeed's `cover`), so its answer keeps that length too.
    // A new chip has none (handleSelectCategory empties them) and waits on the page's spinner.
    const shownCount = useRef(0);
    shownCount.current = items.length;
    useEffect(() => {
        if (view === 'feed') {
            void loadFeed(shownCount.current > 0, selectedCategory, shownCount.current);
            void loadChannels();
        }
    }, [view, loadFeed, loadChannels, selectedCategory]);

    const handleRefresh = async () => {
        await loadFeed(true, selectedCategory);
        await loadChannels();
    };

    // Set at once, where `loadingMore` is only set for the next draw: the button and a fold can both ask in one.
    const moreAsked = useRef(false);
    const handleLoadMore = async () => {
        if (moreAsked.current || loadingMore || !nextCursor || loading || refreshing) return;
        moreAsked.current = true;
        setLoadingMore(true);
        setMoreFailed(false);
        // A page of the list as it is now: a chip tapped or a new read of the list since makes it another list's.
        const read = feedRead.current;

        try {
            const res = await getPulseFeed({
                category: selectedCategory === 'all' ? undefined : selectedCategory,
                cursor: nextCursor,
                limit: 20,
                withKnowledge: true,
            });

            if (feedRead.current !== read) return;

            // An id the list holds is not added twice: a day's knowledge card the page carries again (it moved between the
            // reads) replaces the copy shown where it stands, so the list never holds two cards for one day and nothing jumps.
            setItems(prev => mergePulseFeedPages(prev, res.items || []));
            setNextCursor(res.nextCursor);
        } catch (e: any) {
            console.warn('[PulsePage] Failed to load more items:', e);
            if (feedRead.current === read) setMoreFailed(true);
        } finally {
            moreAsked.current = false;
            setLoadingMore(false);
        }
    };

    // What the list draws: at most three posts in a row from one person, the rest of the run as one row.
    const [openFolds, setOpenFolds] = useState<PulseOpenFolds>([]);
    const rows = pulseFoldRows(visibleItems, { open: openFolds, hasMore: !!nextCursor });

    // A page that lands wholly inside a closed fold at the end changes nothing on screen, so Load more would look broken:
    // the next page is asked for here until something new shows. Each cursor once per read; a failure leaves it to the button.
    const awaitsNext = pulseFoldAwaitsNextPage(rows);
    const foldAsked = useRef('');
    useEffect(() => {
        if (view !== 'feed' || !awaitsNext || moreFailed || loading || refreshing || loadingMore || listRead.current !== feedRead.current) return;
        const asking = `${feedRead.current}:${nextCursor}`;
        if (foldAsked.current === asking) return;
        foldAsked.current = asking;
        void handleLoadMore();
    }, [view, awaitsNext, nextCursor, moreFailed, loading, refreshing, loadingMore]);

    // The post Home sent the member for: when it sits in a fold, the fold opens, whichever page it comes on.
    const [reveal, setReveal] = useState<string | null>(null);
    useEffect(() => {
        if (!openItemId) return;
        setReveal(openItemId);
        onOpenItemTaken?.();
    }, [openItemId]);
    useEffect(() => {
        if (!reveal || loading) return;
        const fold = pulseFoldHiding(rows, reveal);
        if (fold) setOpenFolds(open => togglePulseFold(open, fold));
        if (fold || rows.some(r => r.kind === 'item' && r.item.id === reveal)) setReveal(null);
    }, [reveal, rows, loading]);

    // A new chip shows its own posts or its spinner, never the chip before's posts under it.
    const handleSelectCategory = (cat: ChannelCategory | 'all') => {
        if (cat === selectedCategory) return;
        feedRead.current += 1;
        setItems([]);
        setNextCursor(null);
        setMoreFailed(false);
        setLoading(true);
        // A refresh read still running belongs to the chip before: its finally won't end the wait for this chip, so end it
        // here, or the page shows "No posts in this category yet" with no spinner and Refresh stays off (review of #3462).
        setRefreshing(false);
        setSelectedCategory(cat);
    };

    const handleMute = async (itemId: string) => {
        if (!identity) return;
        const itemToMute = items.find(i => i.id === itemId);
        if (!itemToMute) return;

        // Optimistic removal from feed
        setItems(prev => prev.filter(i => i.id !== itemId));

        try {
            await mutePulseItem(itemId, true);
        } catch (e: any) {
            setItems(prev => {
                if (prev.some(i => i.id === itemId)) return prev;
                const updated = [...prev, itemToMute];
                updated.sort((a, b) => {
                    const da = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
                    const db = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
                    return db - da;
                });
                return updated;
            });
            setError(e?.message || t('Could not hide that item.'));
        }
    };

    const handleDelete = async (itemId: string) => {
        if (!identity) return;

        const itemToDelete = items.find(i => i.id === itemId);
        if (!itemToDelete) return;

        // Optimistic removal from feed
        setItems(prev => prev.filter(i => i.id !== itemId));

        try {
            await deletePulseItem(itemId);
        } catch (e: any) {
            // Revert only the specific item on failure
            setItems(prev => {
                if (prev.some(i => i.id === itemId)) return prev;
                const updated = [...prev, itemToDelete];
                updated.sort((a, b) => {
                    const da = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
                    const db = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
                    return db - da;
                });
                return updated;
            });
            setError(e?.message || t('Could not delete that item.'));
        }
    };

    // The quiet week's page (below): no item in this lane under All, and the feed was read. A feed that would not load is
    // no quiet week: the error box says so, with Retry, and the add button stays in its place.
    const quiet = !loading && !error && selectedCategory === 'all' && visibleItems.length === 0;

    const openIntakeWithParam = (param?: string) => {
        if (!param) {
            setIntakeParams({});
        } else if (param.startsWith('http://') || param.startsWith('https://')) {
            setIntakeParams({ url: param });
        } else {
            setIntakeParams({ channelId: param });
        }
        setView('intake');
    };

    // Sub-view renders
    if (view === 'channels') {
        return (
            <>
            <div ref={pageTop} hidden />
            <ChannelsPage
                identity={identity}
                onBack={() => setView('feed')}
                onViewFeed={() => setView('feed')}
                onSharePost={openIntakeWithParam}
            />
            </>
        );
    }

    if (view === 'intake') {
        return (
            <>
            <div ref={pageTop} hidden />
            <PulseIntakePage
                identity={identity}
                initialUrl={intakeParams.url}
                initialChannelId={intakeParams.channelId}
                onBack={() => setView('feed')}
                onManageChannels={() => setView('channels')}
                onSuccess={() => {
                    // Transitioning to 'feed' view re-runs the feed load effect without concurrent double-fetching
                    setView('feed');
                }}
            />
            </>
        );
    }

    return (
        <div ref={pageTop} className="max-w-7xl mx-auto p-4 sm:p-6 pb-24 min-h-full">
            {/* Header: Title, subtitle, refresh & channels actions */}
            <div className="mb-4">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-1">
                    <h1 className="text-xl sm:text-2xl font-black text-nature-950 dark:text-white m-0 tracking-tight min-w-0 break-words">
                        {t('The Pulse')}
                    </h1>
                    <div className="flex items-center gap-2 ml-auto">
                        <button
                            type="button"
                            onClick={() => void handleRefresh()}
                            disabled={refreshing || loading}
                            className="inline-flex items-center justify-center p-1.5 rounded-xl text-xs sm:text-sm font-bold bg-white dark:bg-nature-800 border border-nature-200 dark:border-nature-700 text-nature-800 dark:text-nature-200 hover:bg-nature-50 dark:hover:bg-nature-700/80 cursor-pointer shadow-sm transition-colors disabled:opacity-50"
                            aria-label={t('Refresh feed')}
                            title={t('Refresh feed')}
                        >
                            <span className={refreshing ? 'inline-block animate-spin' : ''}>🔄</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setView('channels')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs sm:text-sm font-bold bg-white dark:bg-nature-800 border border-nature-200 dark:border-nature-700 text-nature-800 dark:text-nature-200 hover:bg-nature-50 dark:hover:bg-nature-700/80 cursor-pointer shadow-sm transition-colors"
                            aria-label={t('Manage your channels')}
                        >
                            <span>{t(PULSE_PAGE_WORDS.yourChannels)}</span>
                        </button>
                    </div>
                </div>
                <p className="text-xs sm:text-sm text-text-muted m-0">
                    {activeLane === 'local'
                        ? t('News and notices from around the shire')
                        : t('What your neighbours are creating and sharing')}
                </p>
            </div>

            {/* Lane switch (Neighbours vs Local) — only visible if official sources exist */}
            {localLaneAvailable && (
                <div className="flex items-center p-1 bg-nature-100 dark:bg-nature-950 rounded-2xl mb-4 gap-1 border border-nature-200/60 dark:border-nature-800/60">
                    <button
                        type="button"
                        onClick={() => setLane('neighbours')}
                        className={`flex-1 min-w-0 flex items-center justify-center gap-1.5 py-2 px-2 sm:px-3 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer border-none ${
                            activeLane === 'neighbours'
                                ? 'bg-white dark:bg-nature-800 text-nature-950 dark:text-white shadow-sm'
                                : 'bg-transparent text-text-muted hover:text-nature-900 dark:hover:text-white'
                        }`}
                        aria-pressed={activeLane === 'neighbours'}
                    >
                        <span className="min-w-0 break-words text-center"><span aria-hidden="true">👥</span> {t('Neighbours')}</span>
                        {neighbourItems.length > 0 && (
                            <span className="text-[10px] font-extrabold px-1.5 py-0.2 rounded-full bg-nature-200 dark:bg-nature-700 text-nature-700 dark:text-nature-200">
                                {neighbourItems.length}
                            </span>
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => setLane('local')}
                        className={`flex-1 min-w-0 flex items-center justify-center gap-1.5 py-2 px-2 sm:px-3 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer border-none ${
                            activeLane === 'local'
                                ? 'bg-white dark:bg-nature-800 text-nature-950 dark:text-white shadow-sm'
                                : 'bg-transparent text-text-muted hover:text-nature-900 dark:hover:text-white'
                        }`}
                        aria-pressed={activeLane === 'local'}
                    >
                        <span className="min-w-0 break-words text-center"><span aria-hidden="true">📰</span> {t('Local')}</span>
                        {localItems.length > 0 && (
                            <span className="text-[10px] font-extrabold px-1.5 py-0.2 rounded-full bg-nature-200 dark:bg-nature-700 text-nature-700 dark:text-nature-200">
                                {localItems.length}
                            </span>
                        )}
                    </button>
                </div>
            )}

            {/* Category Filter Bar */}
            <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-4 scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0">
                <button
                    type="button"
                    onClick={() => handleSelectCategory('all')}
                    className={`shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                        selectedCategory === 'all'
                            ? 'bg-bp-cta-fill border-bp-cta-fill text-bp-cta-on shadow-sm'
                            : 'bg-white dark:bg-nature-900 border-nature-200 dark:border-nature-800 text-nature-700 dark:text-nature-300 hover:bg-nature-50 dark:hover:bg-nature-800'
                    }`}
                    aria-pressed={selectedCategory === 'all'}
                >
                    <span>🌐</span>
                    <span>{t('All')}</span>
                </button>

                {CATEGORIES.map(c => {
                    const active = selectedCategory === c.id;
                    return (
                        <button
                            key={c.id}
                            type="button"
                            onClick={() => handleSelectCategory(c.id)}
                            className={`shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                                active
                                    ? 'bg-bp-cta-fill border-bp-cta-fill text-bp-cta-on shadow-sm'
                                    : 'bg-white dark:bg-nature-900 border-nature-200 dark:border-nature-800 text-nature-700 dark:text-nature-300 hover:bg-nature-50 dark:hover:bg-nature-800'
                            }`}
                            aria-pressed={active}
                        >
                            <span>{c.icon}</span>
                            <span>{t(c.label)}</span>
                        </button>
                    );
                })}
            </div>

            {/* Embedded Pulse Nudges: each one asks the member to add (the clipboard link's own Add to Pulse, a channel's
                Share). On the worldwide community the page asks nothing yet (§3.8), as on the phone, whose Pulse page has
                no nudges; Your channels, the path that was already there, still adds there. */}
            {addsHere && (
                <PulseNudges
                    channels={memberChannels}
                    onNudgeDismissed={loadChannels}
                    onAddFromClipboard={openIntakeWithParam}
                    onShareChannel={openIntakeWithParam}
                />
            )}

            {/* Error Message Box */}
            {error && (
                <div className="flex items-center justify-between gap-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 p-3.5 rounded-2xl mb-4" role="alert">
                    <span className="text-xs sm:text-sm text-red-700 dark:text-red-300 flex-1">
                        {error}
                    </span>
                    <button
                        type="button"
                        onClick={() => void loadFeed(false, selectedCategory)}
                        className="px-3 py-1 rounded-xl text-xs font-bold bg-white dark:bg-nature-800 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer shrink-0"
                    >
                        {t('Retry')}
                    </button>
                </div>
            )}

            {/* Feed List or Empty State */}
            {loading && !refreshing ? (
                <div className="flex flex-col items-center justify-center p-12 text-text-muted">
                    <div className="w-8 h-8 rounded-full border-4 border-nature-200 dark:border-nature-800 border-t-terra-500 animate-spin mb-3"></div>
                    <span className="text-xs sm:text-sm">{t('Loading community feed…')}</span>
                </div>
            ) : visibleItems.length === 0 ? (
                selectedCategory !== 'all' ? (
                    <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-3xl p-8 text-center my-4 shadow-sm">
                        <div className="text-4xl mb-3 select-none">🔍</div>
                        <h3 className="text-base sm:text-lg font-bold text-nature-900 dark:text-white mb-2">
                            {t('No posts in this category yet')}
                        </h3>
                        <p className="text-xs sm:text-sm text-nature-600 dark:text-nature-400 max-w-sm mx-auto mb-5 leading-relaxed">
                            {t('Try selecting "All" or check another category to see what neighbours have posted.')}
                        </p>
                        <button
                            type="button"
                            onClick={() => handleSelectCategory('all')}
                            className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold border border-nature-200 dark:border-nature-700 bg-white dark:bg-nature-800 text-nature-800 dark:text-nature-200 hover:bg-nature-50 dark:hover:bg-nature-700 cursor-pointer shadow-sm"
                        >
                            {t('Show all categories')}
                        </button>
                    </div>
                ) : !quiet ? null : (
                    // A quiet week (§3.4): what there is to do, said plainly, and nothing asked. The add button steps into the
                    // middle so there is still only one; on the worldwide community there is none yet and the Learn chip leads.
                    <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-3xl p-8 text-center my-4 shadow-sm">
                        <div className="text-4xl mb-3 select-none">🗞️</div>
                        <h3 className="text-base sm:text-lg font-bold text-nature-900 dark:text-white mb-2">
                            {t(PULSE_PAGE_WORDS.quietTitle)}
                        </h3>
                        {addsHere && (
                            <>
                                <p className="text-xs sm:text-sm text-nature-600 dark:text-nature-400 max-w-sm mx-auto mb-5 leading-relaxed">
                                    {t(PULSE_PAGE_WORDS.quietBody)}
                                </p>
                                <button
                                    type="button"
                                    data-testid="pulse-add-quiet"
                                    onClick={() => openIntakeWithParam()}
                                    className="min-h-[44px] px-5 py-2.5 rounded-xl font-bold text-sm bg-bp-cta-fill hover:bg-bp-cta-hover text-bp-cta-on cursor-pointer shadow-sm transition-transform active:scale-95"
                                >
                                    {t(PULSE_PAGE_WORDS.add)}
                                </button>
                            </>
                        )}
                        <button
                            type="button"
                            onClick={() => handleSelectCategory('learn')}
                            className="block mx-auto mt-5 min-h-[44px] max-w-sm bg-transparent border-0 p-0 text-xs sm:text-sm leading-relaxed text-link underline underline-offset-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill"
                        >
                            {/* The web has no Learn lane (and its "Learn" is the Local knowledge page): name the chip this opens. */}
                            {addsHere
                                ? t(PULSE_PAGE_WORDS.learnLineWeb, { chip: t(LEARN_CHIP.label) })
                                : t(PULSE_PAGE_WORDS.learnGlobalWeb, { chip: t(LEARN_CHIP.label) })}
                        </button>
                    </div>
                )
            ) : (
                <div>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-4">
                        {rows.map(row => {
                            if (row.kind === 'fold') {
                                return <PulseFoldRow key={row.fold.key} fold={row.fold} onToggle={(fold) => setOpenFolds(open => togglePulseFold(open, fold))} />;
                            }
                            const item = row.item;
                            return isPulseKnowledgeCard(item) ? (
                            <PulseKnowledgeCard
                                key={item.id}
                                card={item}
                                onOpenPage={(postId) => onNavigate?.('learn-page', postId)}
                                onOpenLearn={() => onNavigate?.('learn')}
                            />
                        ) : (
                            <PulseFeedCard
                                key={item.id}
                                item={item}
                                currentPubkey={identity?.publicKey}
                                onMute={handleMute}
                                onDelete={handleDelete}
                                onOpenProfile={onOpenProfile}
                            />
                            );
                        })}
                    </div>

                    {/* Pagination / Load more */}
                    {nextCursor && (
                        <div className="pt-4 text-center">
                            <button
                                type="button"
                                onClick={handleLoadMore}
                                disabled={loadingMore}
                                className="px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold border border-nature-200 dark:border-nature-700 bg-white dark:bg-nature-800 text-nature-800 dark:text-nature-200 hover:bg-nature-50 dark:hover:bg-nature-700 cursor-pointer shadow-sm disabled:opacity-50"
                            >
                                {loadingMore ? t('Loading more posts…') : t('Load more posts')}
                            </button>
                            {moreFailed && !loadingMore && (
                                <p role="alert" data-testid="pulse-more-failed" className="m-0 mt-2 text-xs sm:text-sm font-semibold text-bp-ink-danger break-words">
                                    {t("Couldn't load more posts.")}
                                </p>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* The one add button, the Market's (components/AddButton.tsx: round on a small screen, under the cards' own dialogs, and
                never over a card's button or its video). On a quiet week it is in the middle of the page instead, so there is
                still one. */}
            {addsHere && !quiet && (
                <AddButton testId="pulse-add" words={t(PULSE_PAGE_WORDS.add)} name={t(PULSE_PAGE_WORDS.add)} onAdd={() => openIntakeWithParam()} />
            )}
        </div>
    );
}
