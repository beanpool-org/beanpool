/**
 * The Pulse — Local Community Activity Feed (Phase 3).
 *
 * Consumes Contract B:
 * - GET /api/pulse/feed (public read, cursor pagination, category filtering)
 * - POST /api/member/pulse/items/:id/mute (signed owner mutation)
 * - POST /api/member/pulse/items/:id/delete (signed owner deletion, the web's route)
 *
 * Rules:
 * - Facade cards until asked: a card fetches nothing from its platform until the member taps it.
 *   A YouTube card then plays YouTube's own player in place (see components/PulseFeedCard); every
 *   other platform opens its own app. This screen owns only one part of that: a video scrolled out
 *   of sight stops, which needs the list's viewability and so cannot live in the card.
 * - Prioritizes creator attribution: "my neighbour made this".
 * - Honest empty states. A quiet week asks nothing: two plain sentences, the one add button in the middle, and the How it
 *   works lane (DESIGN-pulse-home-fable.md §3.4; the lane was "Learn" until Learn became the Local knowledge place).
 * - Local knowledge's card (slice KP, DESIGN-local-knowledge-amend-fable.md §2.12, §3.8): the feed is read with
 *   `with=knowledge`, the list draws components/PulseKnowledgeCard for `source === 'knowledge'` before anything else, and
 *   pages are merged by id so a day's card is never drawn twice (utils/pulse mergePulsePage).
 * - One add button, Add to Pulse, bottom right as the Market's ADD POST; none on the worldwide community until adding
 *   there has rules for new people (§3.2, §3.8; core pulseAddsHere).
 * - Responsive at 320dp and 1.3x font scale with pull-to-refresh & infinite cursor scroll.
 * - At most three posts in a row from one person; the rest of the run is one row that opens them (core pulse-fold.ts, the
 *   web's rule). A post Home sends the member to (`?open=<id>`) opens the row it is folded in.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
    View,
    Text,
    StyleSheet,
    Pressable,
    FlatList,
    ActivityIndicator,
    RefreshControl,
    Animated,
    ScrollView,
    useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { CATEGORIES, PULSE_PAGE_WORDS, formatNumber, isPulseKnowledgeCard, pulseAddsHere, pulseFoldAwaitsNextPage, pulseFoldHiding, pulseFoldRows, t, tn, togglePulseFold, word, type ChannelCategory, type PulseFold, type PulseFoldRow as FoldRowData, type PulseOpenFolds, type WordKey } from '@beanpool/core';
import { useIdentity } from '../IdentityContext';
import { useTheme, useStyles } from '../ThemeContext';
import {
    fetchPulseFeed,
    isOfficialSource,
    mergePulsePage,
    mutePulseItem,
    deletePulseItem,
    pulseItemsOf,
    reportPulseItem,
    type PulseFeedItem,
} from '../../utils/pulse';
import { PulseFeedCard } from '../../components/PulseFeedCard';
import { PulseFoldRow } from '../../components/PulseFoldRow';
import { PulseKnowledgeCard } from '../../components/PulseKnowledgeCard';
import { pulseLineWords } from '../../components/pulse-lines';
import { pulseVideoViewabilityChanged, stopPulseVideo } from '../../utils/pulse-video-player';
import { PageTitle, useTabRetapScrollTop } from '../../components/PageTitle';
import { useNodeProfile } from '../../utils/use-node-profile';
import { fabClearanceDp } from '../../utils/fab-band';
import { FloatingAddButton } from '../../components/FloatingAddButton';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuickReturn, QuickReturnBlock } from '../../components/QuickReturn';
import { SWITCH_LABEL_MIN_SCALE, switchLabel, switchLines } from '../../utils/switch-label';

type LaneId = 'neighbours' | 'local' | 'learn';

/**
 * Each lane's name on the switch, shown through t(). The `learn` lane (BeanPool's how-to videos, `category=learn`) is called
 * How it works, the name the web gives the same videos, so "Learn" means one thing: the Local knowledge place
 * (DESIGN-local-knowledge-amend-fable.md §2.1, Marty's Question 3).
 */
const LANE_NAMES: Record<LaneId, WordKey> = {
    neighbours: word('Neighbours'),
    local: word('Local'),
    learn: word('How it works'),
};

/** What a screen reader says for a lane: its name, and how many items it holds when it holds any. Whole sentences. */
function laneSpoken(id: LaneId, count: number): string {
    switch (id) {
        case 'neighbours': return count > 0 ? tn(count, 'Neighbours feed, {n} item', 'Neighbours feed, {n} items') : t('Neighbours feed');
        case 'local': return count > 0 ? tn(count, 'Local feed, {n} item', 'Local feed, {n} items') : t('Local feed');
        case 'learn': return count > 0 ? tn(count, 'How it works feed, {n} item', 'How it works feed, {n} items') : t('How it works feed');
    }
}

export default function PulseScreen() {
    const { colors, theme } = useTheme();
    const { identity } = useIdentity();
    const styles = useStyles(makeStyles);
    // Add to Pulse waits on the worldwide community (Marty's pick 3 of 14 Nov 2026); a local community adds at once.
    const addsHere = pulseAddsHere(useNodeProfile()?.profile);
    // The rule the feed card's header uses: under 360 dp of room once text is scaled, the lane names need the icons' room.
    const { width: windowWidth, fontScale } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const compactLanes = windowWidth / fontScale < 360;
    const [lane, setLane] = useState<LaneId>('neighbours');
    const [items, setItems] = useState<PulseFeedItem[]>([]);
    const [selectedCategory, setSelectedCategory] = useState<ChannelCategory | 'all'>('all');
    const [nextCursor, setNextCursor] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    // The "Pulse" title and the lane/category controls ride away as the feed scrolls down and come back on
    // any scroll up (components/QuickReturn). The loader swaps the list out, so a fresh list starts at the top.
    const qr = useQuickReturn({ resetKey: loading });
    const listRef = useRef<FlatList>(null);
    useTabRetapScrollTop(listRef, qr.show);

    // A playing video that scrolls out of sight stops. Without this it keeps talking from somewhere
    // up the feed: virtualization only unmounts a row many screens away, far too late to be the
    // answer. Held in a ref because FlatList reads the callback once and warns if it changes. What
    // "out of sight" means — left the viewable set, rather than merely not being in it, which would
    // kill a card tapped before it was 40% on screen — is `pulseVideoViewabilityChanged`, where it
    // can be tested.
    const handleViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: Array<{ key?: string }> }) => {
        pulseVideoViewabilityChanged(viewableItems.map((v) => v.key));
    }).current;
    // 40% on screen: a player letterboxed to 200px is still worth watching part-covered, but a card
    // clinging to the edge of the screen is not what the member is looking at.
    const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 40 }).current;
    const [refreshing, setRefreshing] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState<string | null>(null);
    // Load more that didn't come back: said at the foot of the list with Retry, never only logged (sweep S14, as the web).
    const [moreFailed, setMoreFailed] = useState(false);
    const [hasLocalLane, setHasLocalLane] = useState(false);

    // Client-side split is a prototype shortcut — see isOfficialSource(). Production
    // should pass the lane to the API so pagination stays correct per lane.
    const localItems = items.filter(isOfficialSource);
    const neighbourItems = items.filter(i => !isOfficialSource(i));

    useEffect(() => {
        if (lane !== 'learn') {
            setHasLocalLane(localItems.length > 0);
        }
    }, [lane, localItems.length]);

    const localLaneAvailable = lane === 'learn' ? hasLocalLane : localItems.length > 0;
    const activeLane = lane === 'learn'
        ? 'learn'
        : (lane === 'local' && localLaneAvailable)
        ? 'local'
        : 'neighbours';
    const visibleItems = activeLane === 'learn'
        ? items
        : activeLane === 'local'
        ? localItems
        : neighbourItems;

    // Each read of the list takes the next number, and a chip or lane tapped takes one too: an answer whose number is not
    // the newest is dropped, and only the newest read ends the wait. A check on the chip and lane alone let an old read
    // through when the member went to chip B and back to A while A's pull-to-refresh was still reading (as the web's,
    // Sonnet on #3462).
    const feedRead = useRef(0);
    // The read whose pages the list holds: a chip or lane just tapped leaves the old list and its cursor on screen.
    const listRead = useRef(0);

    const loadFeed = useCallback(async (isRefresh = false, currentLane = lane, category = selectedCategory) => {
        const read = ++feedRead.current;
        const stillNewest = () => feedRead.current === read;
        if (isRefresh) {
            setRefreshing(true);
        } else {
            setLoading(true);
        }
        setError(null);

        const fetchCat = currentLane === 'learn'
            ? 'learn'
            : (category === 'all' ? undefined : category);

        try {
            const res = await fetchPulseFeed({
                category: fetchCat,
                limit: 20,
            });

            // A chip or lane switched, or a newer read began, while this one was out: its answer is not the list now.
            if (!stillNewest()) return;

            listRead.current = read;
            setItems(pulseItemsOf(res));
            setNextCursor(res.nextCursor);
            // A read that came back is the list now: an earlier Load more's failure is not said under it (as the web's).
            setMoreFailed(false);
        } catch (e: any) {
            if (stillNewest()) {
                // utils/pulse.ts writes English (it signs requests): its sentences are translated here.
                setError(e?.message ? pulseLineWords(e.message) : t('Could not load community feed.'));
            }
        } finally {
            if (stillNewest()) {
                setLoading(false);
                setRefreshing(false);
            }
        }
    }, [lane, selectedCategory]);

    useEffect(() => {
        loadFeed(false, lane, selectedCategory);
    }, [loadFeed, lane, selectedCategory]);

    const handleRefresh = async () => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        await loadFeed(true, lane, selectedCategory);
    };

    // Set at once, where `loadingMore` is only set for the next draw: the list's end and a fold can both ask in one.
    const moreAsked = useRef(false);
    const handleLoadMore = async () => {
        if (moreAsked.current || loadingMore || !nextCursor || loading || refreshing) return;
        moreAsked.current = true;
        setLoadingMore(true);
        setMoreFailed(false);
        // A page of the list as it is now: a chip or lane tapped, or a new read of the list, since makes it another list's.
        const read = feedRead.current;

        const fetchCat = lane === 'learn'
            ? 'learn'
            : (selectedCategory === 'all' ? undefined : selectedCategory);

        try {
            const res = await fetchPulseFeed({
                category: fetchCat,
                cursor: nextCursor,
                limit: 20,
            });

            if (feedRead.current !== read) return;

            // Keyed by id: a Local knowledge card that comes again on a later page is one card, the newest copy (mergePulsePage).
            setItems(prev => mergePulsePage(prev, pulseItemsOf(res)));
            setNextCursor(res.nextCursor);
        } catch (e: any) {
            console.warn('[PulseScreen] Failed to load more items:', e);
            if (feedRead.current === read) setMoreFailed(true);
        } finally {
            moreAsked.current = false;
            setLoadingMore(false);
        }
    };

    // What the list draws: at most three posts in a row from one person, the rest of the run as one row.
    const [openFolds, setOpenFolds] = useState<PulseOpenFolds>([]);
    const rows = pulseFoldRows(visibleItems, { open: openFolds, hasMore: !!nextCursor });
    const handleToggleFold = (fold: PulseFold<PulseFeedItem>) => {
        void Haptics.selectionAsync().catch(() => {});
        // A video in a post being folded away stops with it.
        if (fold.open) for (const hidden of fold.hidden) stopPulseVideo(hidden.id);
        setOpenFolds(open => togglePulseFold(open, fold));
    };

    // A page that lands wholly inside a closed fold at the end moves nothing, so the list's end is never reached again: the
    // next page is asked for here until something new shows. Each cursor once per read; a failure leaves it to Retry.
    const awaitsNext = pulseFoldAwaitsNextPage(rows);
    const foldAsked = useRef('');
    useEffect(() => {
        if (!awaitsNext || moreFailed || loading || refreshing || loadingMore || listRead.current !== feedRead.current) return;
        const asking = `${feedRead.current}:${nextCursor}`;
        if (foldAsked.current === asking) return;
        foldAsked.current = asking;
        void handleLoadMore();
    }, [awaitsNext, nextCursor, moreFailed, loading, refreshing, loadingMore]);

    // Home's Pulse card names the post tapped (`?open=`): when it sits in a fold, the fold opens, whichever page it comes on.
    const { open: openParam } = useLocalSearchParams<{ open?: string }>();
    const [reveal, setReveal] = useState<string | null>(null);
    useEffect(() => {
        if (!openParam) return;
        setReveal(openParam);
        router.setParams({ open: undefined });
    }, [openParam]);
    useEffect(() => {
        if (!reveal || loading) return;
        const fold = pulseFoldHiding(rows, reveal);
        if (fold) setOpenFolds(open => togglePulseFold(open, fold));
        if (fold || rows.some(r => r.kind === 'item' && r.item.id === reveal)) setReveal(null);
    }, [reveal, rows, loading]);

    const handleSelectCategory = (cat: ChannelCategory | 'all') => {
        if (cat === selectedCategory) return;
        void Haptics.selectionAsync().catch(() => {});
        feedRead.current += 1;
        setMoreFailed(false);
        setSelectedCategory(cat);
    };
    // Another lane reads its own pages: an earlier lane's failed Load more is not said under it.
    useEffect(() => { setMoreFailed(false); }, [lane]);

    const handleReport = async (item: PulseFeedItem, reason: string) => {
        await reportPulseItem(item, reason, identity);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    };

    const handleMute = async (itemId: string) => {
        if (!identity) return;

        const itemToMute = items.find(i => i.id === itemId);
        if (!itemToMute) return;

        // Optimistic removal from feed
        setItems(prev => prev.filter(i => i.id !== itemId));

        try {
            await mutePulseItem(itemId, true, identity, itemToMute.nodeUrl);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        } catch (e: any) {
            // Revert only the specific item without overwriting other feed updates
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
            setError(e?.message ? pulseLineWords(e.message) : t('Could not hide that item.'));
        }
    };

    // The web's Delete (PulsePage handleDelete): off the feed at once, back in its place if the community refuses, with its
    // words. It goes to the community the item came from. The card opens one confirmation at a time (PulseFeedCard), so one
    // confirmed Delete sends one.
    const handleDelete = async (itemId: string) => {
        if (!identity) return;

        const itemToDelete = items.find(i => i.id === itemId);
        if (!itemToDelete) return;

        setItems(prev => prev.filter(i => i.id !== itemId));

        try {
            await deletePulseItem(itemId, identity, itemToDelete.nodeUrl);
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        } catch (e: any) {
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
            setError(e?.message ? pulseLineWords(e.message) : t('Could not delete that item.'));
        }
    };

    // The quiet week's page (below): no item in this lane under All, outside the Learn lane, and the feed was read. A feed
    // that would not load is no quiet week: the error box says so, with Retry, and the add button stays in its place.
    const quiet = !loading && !error && activeLane !== 'learn' && selectedCategory === 'all' && visibleItems.length === 0;

    const renderEmptyState = () => {
        if (loading) return null;

        if (activeLane === 'learn') {
            return (
                <View style={styles.emptyContainer}>
                    <Text style={styles.emptyIcon}>📚</Text>
                    <Text style={styles.emptyTitle}>{t('No videos here yet')}</Text>
                    <Text style={styles.emptyBody}>
                        {t('Short videos on how BeanPool works will appear here.')}
                    </Text>
                </View>
            );
        }

        if (selectedCategory !== 'all') {
            return (
                <View style={styles.emptyContainer}>
                    <Text style={styles.emptyIcon}>🔍</Text>
                    <Text style={styles.emptyTitle}>{t('No posts in this category yet')}</Text>
                    <Text style={styles.emptyBody}>
                        {t('Try selecting "All" or check another category to see what neighbours have posted.')}
                    </Text>
                    <Pressable
                        onPress={() => setSelectedCategory('all')}
                        style={styles.emptyBtn}
                        accessibilityRole="button"
                        accessibilityLabel={t('Show all categories')}
                    >
                        <Text style={styles.emptyBtnText}>{t('Show all categories')}</Text>
                    </Pressable>
                </View>
            );
        }

        // A quiet week (§3.4): what there is to do, said plainly, and nothing asked. The add button steps into the middle so
        // there is still only one; on the worldwide community there is none yet and the How it works lane leads. The line
        // names the lane as its tab reads ({chip}), the web's own sentence for its How it works chip.
        if (!quiet) return null;
        return (
            <View style={styles.emptyContainer}>
                <Text style={styles.emptyIcon}>🗞️</Text>
                <Text style={styles.emptyTitle}>{t(PULSE_PAGE_WORDS.quietTitle)}</Text>
                {addsHere ? (
                    <>
                        <Text style={styles.emptyBody}>{t(PULSE_PAGE_WORDS.quietBody)}</Text>
                        <Pressable
                            testID="pulse-add-quiet"
                            onPress={() => router.push('/pulse-intake')}
                            style={styles.emptyPrimaryBtn}
                            accessibilityRole="button"
                            accessibilityLabel={t(PULSE_PAGE_WORDS.add)}
                        >
                            <Text style={styles.emptyPrimaryBtnText}>{t(PULSE_PAGE_WORDS.add)}</Text>
                        </Pressable>
                    </>
                ) : null}
                <Pressable onPress={() => setLane('learn')} accessibilityRole="link" style={styles.learnLink}>
                    <Text style={styles.learnLinkText}>
                        {addsHere
                            ? t(PULSE_PAGE_WORDS.learnLineWeb, { chip: t(LANE_NAMES.learn) })
                            : t(PULSE_PAGE_WORDS.learnGlobalWeb, { chip: t(LANE_NAMES.learn) })}
                    </Text>
                </Pressable>
            </View>
        );
    };

    const renderFooter = () => {
        if (!loadingMore && moreFailed) {
            return (
                <View style={styles.errorBox} accessibilityRole="alert" testID="pulse-more-failed">
                    <Text style={styles.errorText}>{t("Couldn't load more posts.")}</Text>
                    <Pressable onPress={() => void handleLoadMore()} style={styles.retryBtn} accessibilityRole="button">
                        <Text style={styles.retryBtnText}>{t('Retry')}</Text>
                    </Pressable>
                </View>
            );
        }
        if (!loadingMore) return null;
        return (
            <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={colors.brand.primary} />
                <Text style={styles.footerLoaderText}>{t('Loading more posts…')}</Text>
            </View>
        );
    };

    // Error Message Box — the list's first row, under the controls.
    const errorBox = error ? (
        <View style={styles.errorBox} accessibilityRole="alert">
            <Text style={styles.errorText}>{error}</Text>
            <Pressable
                onPress={() => loadFeed(false, lane, selectedCategory)}
                style={styles.retryBtn}
                accessibilityRole="button"
                accessibilityLabel={t('Retry loading feed')}
            >
                <Text style={styles.retryBtnText}>{t('Retry')}</Text>
            </Pressable>
        </View>
    ) : null;

    // No 'top' edge: Pulse is a tab now, and GlobalHeader above it already consumes the top
    // safe-area inset. Keeping it here applied the status-bar/notch inset a SECOND time,
    // leaving a dead gap under the tab bar — worst on the small screens we support, where
    // the header, tab bar and gap stack up before any content gets a chance.
    return (
        <SafeAreaView style={styles.screen} edges={['left', 'right']}>
            <View style={{ flex: 1, overflow: 'hidden' }}>
            {/* Your channels rides on the title's line rather than costing a row of its own (§3.2: it was "+ Channels"). */}
            <QuickReturnBlock qr={qr} title={<>
                <PageTitle title={t('Pulse')} testID="page-title-pulse" right={
                    <Pressable
                        onPress={() => router.push('/channels')}
                        style={styles.channelsBtn}
                        accessibilityRole="button"
                        accessibilityLabel={t('Manage your channels')}
                    >
                        <Text style={styles.channelsBtnText}>{t(PULSE_PAGE_WORDS.yourChannels)}</Text>
                    </Pressable>
                } />
                {/* Back and the subtitle belong to the title: they go with it and do not come back with the
                    pinned lane and category controls. */}
                <View style={{ paddingBottom: 2 }}>
                    {/* Pulse is a tab now, but settings still pushes to /pulse (kept as a
                        fallback while the app-review instructions reference that path), so
                        Back only makes sense when we actually arrived on a stack. */}
                    {router.canGoBack() && (
                    <View style={styles.headerTop}>
                            <Pressable
                                onPress={() => router.back()}
                                style={styles.backBtn}
                                accessibilityRole="button"
                                accessibilityLabel={t('Go back')}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                                <Text style={styles.backText}>{t('‹ Back')}</Text>
                            </Pressable>
                    </View>
                    )}

                    {/* The page's one title is the large "Pulse" above; this is only its subtitle. */}
                    <View style={[styles.titleRow, !router.canGoBack() && { marginTop: 0 }]}>
                        <Text style={styles.subtitle}>
                            {activeLane === 'learn'
                                ? t('Short videos on how BeanPool works')
                                : activeLane === 'local'
                                ? t('News and notices from around the shire')
                                : t('What your neighbours are creating and sharing')}
                        </Text>
                    </View>
                </View>
            </>}>
            {/* Header */}
            <View style={[styles.header, { paddingTop: 4 }]}>
                {/* Lane switch */}
                <View style={styles.laneBar}>
                    {([
                        { id: 'neighbours' as const, icon: '\u{1F465}', count: activeLane === 'learn' ? 0 : neighbourItems.length },
                        ...(localLaneAvailable ? [{ id: 'local' as const, icon: '\u{1F4F0}', count: localItems.length }] : []),
                        { id: 'learn' as const, icon: '📚', count: activeLane === 'learn' ? items.length : 0 },
                    ]).map(l => {
                        const active = activeLane === l.id;
                        const name = t(LANE_NAMES[l.id]);
                        return (
                            <Pressable
                                key={l.id}
                                onPress={() => {
                                    void Haptics.selectionAsync().catch(() => {});
                                    if (l.id !== lane) feedRead.current += 1;
                                    setLane(l.id);
                                }}
                                style={[styles.laneTab, active && styles.laneTabActive]}
                                accessibilityRole="radio"
                                accessibilityState={{ selected: active }}
                                accessibilityLabel={laneSpoken(l.id, l.count)}
                            >
                                {/* As wide as its name. On a narrow, text-scaled screen the icon gives the name its room;
                                    a name too long to sit beside the others takes a second line of the bar, and only one
                                    wider than the bar wraps or shrinks, 15 % at most (utils/switch-label.ts). */}
                                <Text
                                    style={[styles.laneTabText, active && styles.laneTabTextActive]}
                                    numberOfLines={switchLines(name)}
                                    ellipsizeMode="tail"
                                    adjustsFontSizeToFit
                                    minimumFontScale={SWITCH_LABEL_MIN_SCALE}
                                >
                                    {switchLabel(`${l.icon} ${name}`, compactLanes)}
                                </Text>
                                {/* On the tab's corner, not beside the name: in the row it took the name's room at 320 dp
                                    (as Talk's switch learned). */}
                                {l.count > 0 ? (
                                    <View style={styles.laneCount} pointerEvents="none">
                                        <Text style={[styles.laneCountText, active && styles.laneCountActive]} maxFontSizeMultiplier={1.1}>
                                            {formatNumber(l.count)}
                                        </Text>
                                    </View>
                                ) : null}
                            </Pressable>
                        );
                    })}
                </View>

                {/* Category Filter Bar — only shown for Neighbours and Local lanes */}
                {activeLane !== 'learn' && (
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.categoryScroll}
                    style={styles.categoryContainer}
                >
                    <Pressable
                        onPress={() => handleSelectCategory('all')}
                        style={[
                            styles.categoryChip,
                            selectedCategory === 'all' && styles.categoryChipActive,
                        ]}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: selectedCategory === 'all' }}
                        accessibilityLabel={t('All categories')}
                        hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                    >
                        <Text
                            style={[
                                styles.categoryChipText,
                                selectedCategory === 'all' && styles.categoryChipTextActive,
                            ]}
                        >
                            {t('🌐 All')}
                        </Text>
                    </Pressable>

                    {CATEGORIES.map(c => {
                        const active = selectedCategory === c.id;
                        return (
                            <Pressable
                                key={c.id}
                                onPress={() => handleSelectCategory(c.id)}
                                style={[
                                    styles.categoryChip,
                                    active && styles.categoryChipActive,
                                ]}
                                accessibilityRole="radio"
                                accessibilityState={{ selected: active }}
                                accessibilityLabel={t(c.label)}
                                hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                            >
                                <Text
                                    style={[
                                        styles.categoryChipText,
                                        active && styles.categoryChipTextActive,
                                    ]}
                                >
                                    {t('{emoji} {label}', { emoji: c.icon, label: t(c.label) })}
                                </Text>
                            </Pressable>
                        );
                    })}
                </ScrollView>
                )}
            </View>
            </QuickReturnBlock>
            {/* Feed List */}
            {loading && !refreshing ? (
                <View style={[styles.centerLoader, { paddingTop: qr.listInset }]}>
                    <ActivityIndicator size="large" color={colors.brand.primary} />
                    <Text style={styles.loaderText}>{t('Loading community feed…')}</Text>
                </View>
            ) : (
                <Animated.FlatList
                    ref={listRef}
                    {...qr.listProps}
                    data={rows}
                    // A post's key is its id: the video rule above reads these keys.
                    keyExtractor={(row: any) => row.kind === 'item' ? row.item.id : row.fold.key}
                    // `nodeUrl`: each card's pictures are asked of the community its item came from, never the one in use as it is drawn.
                    renderItem={({ item: row }: { item: FoldRowData<PulseFeedItem> }) => {
                        if (row.kind === 'fold') return <PulseFoldRow fold={row.fold} onToggle={handleToggleFold} />;
                        const { item, item: { nodeUrl } } = row;
                        return isPulseKnowledgeCard(item) ? (
                            // Local knowledge's card first, before anything else reads the item (amended §3.8): it has no owner,
                            // no link and nothing to hide or report, so the creator's card must never draw it.
                            <PulseKnowledgeCard item={item} nodeUrl={nodeUrl} />
                        ) : (
                            <PulseFeedCard
                                item={item}
                                currentPubkey={identity?.publicKey}
                                onMute={handleMute}
                                onDelete={handleDelete}
                                onReport={handleReport}
                                nodeUrl={nodeUrl}
                            />
                        );
                    }}
                    contentContainerStyle={[styles.listContent, { paddingTop: styles.listContent.padding + qr.listInset, paddingBottom: fabClearanceDp(fontScale, insets.bottom) }]}
                    ListHeaderComponent={errorBox}
                    refreshControl={
                        <RefreshControl
                            refreshing={refreshing}
                            onRefresh={handleRefresh}
                            tintColor={colors.brand.primary}
                            colors={[colors.brand.primary]}
                            progressViewOffset={qr.listInset}
                        />
                    }
                    onViewableItemsChanged={handleViewableItemsChanged}
                    viewabilityConfig={viewabilityConfig}
                    // After a page that didn't come back, Retry is the one way to ask again: the footer's height changes when
                    // the failure line shows, and the list calls this again at once, which put the spinner back and sent
                    // request after request while the member was still at the end (review of #3462).
                    onEndReached={() => { if (!moreFailed) void handleLoadMore(); }}
                    onEndReachedThreshold={0.3}
                    ListEmptyComponent={renderEmptyState}
                    ListFooterComponent={renderFooter}
                />
            )}
            {/* The one add button, the Market's ADD POST in shape and place (§3.2). On a quiet week it is in the middle of
                the page instead, so there is still one. */}
            {addsHere && !quiet && (
                <FloatingAddButton
                    testID="pulse-add"
                    label={t(PULSE_PAGE_WORDS.add)}
                    words={t(PULSE_PAGE_WORDS.add)}
                    onPress={() => router.push('/pulse-intake')}
                />
            )}
            </View>
        </SafeAreaView>
    );
}

const makeStyles = ({ colors, theme }: { colors: any; theme: string }) =>
    StyleSheet.create({
        screen: {
            flex: 1,
            backgroundColor: colors.surface.app,
        },
        header: {
            paddingTop: 8,
            paddingBottom: 10,
            borderBottomWidth: 1,
            borderBottomColor: colors.border.default,
            backgroundColor: colors.surface.app,
        },
        headerTop: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
        },
        backBtn: {
            paddingVertical: 6,
            paddingHorizontal: 4,
            alignSelf: 'flex-start',
        },
        backText: {
            color: colors.text.link,
            fontSize: 16,
            fontWeight: '600',
        },
        channelsBtn: {
            paddingVertical: 6,
            paddingHorizontal: 12,
            borderRadius: 8,
            backgroundColor: colors.surface.subtle,
            borderWidth: 1,
            borderColor: colors.border.default,
        },
        channelsBtnText: {
            fontSize: 13,
            fontWeight: '600',
            color: colors.text.body,
        },
        titleRow: {
            paddingHorizontal: 16,
            marginTop: 6,
        },
        title: {
            fontSize: 22,
            fontWeight: '800',
            color: colors.text.heading,
        },
        subtitle: {
            fontSize: 13,
            color: colors.text.secondary,
            lineHeight: 18,
        },
        categoryContainer: {
            marginTop: 10,
        },
        categoryScroll: {
            paddingHorizontal: 16,
            gap: 8,
            flexDirection: 'row',
            alignItems: 'center',
        },
        laneBar: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            marginHorizontal: 16,
            marginBottom: 12,
            backgroundColor: colors.surface.subtle,
            borderRadius: 12,
            padding: 3,
            gap: 3,
        },
        laneTab: {
            flexGrow: 1,
            flexShrink: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            paddingVertical: 9,
            paddingHorizontal: 4,
            minHeight: 44,
            borderRadius: 9,
        },
        laneTabActive: {
            backgroundColor: colors.surface.card,
            shadowColor: '#000',
            shadowOpacity: 0.08,
            shadowRadius: 3,
            shadowOffset: { width: 0, height: 1 },
            elevation: 2,
        },
        laneTabText: {
            fontSize: 13,
            textAlign: 'center',
            flexShrink: 1,
            fontWeight: '600',
            color: colors.text.secondary,
        },
        laneTabTextActive: {
            color: colors.text.heading,
            fontWeight: '800',
        },
        laneCount: {
            position: 'absolute',
            top: -2,
            right: 3,
        },
        laneCountText: {
            fontSize: 10,
            fontWeight: '700',
            color: colors.text.muted,
        },
        laneCountActive: {
            color: colors.accent.primary,
        },
        categoryChip: {
            paddingVertical: 6,
            paddingHorizontal: 12,
            borderRadius: 999,
            backgroundColor: colors.surface.subtle,
            borderWidth: 1,
            borderColor: colors.border.default,
            minHeight: 34,
            justifyContent: 'center',
            alignItems: 'center',
        },
        categoryChipActive: {
            backgroundColor: colors.brand.fill,
            borderColor: colors.brand.primary,
        },
        categoryChipText: {
            fontSize: 13,
            fontWeight: '600',
            color: colors.text.body,
        },
        categoryChipTextActive: {
            color: colors.text.inverse,
        },
        errorBox: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            backgroundColor: colors.market.need.bg,
            padding: 12,
            marginHorizontal: 16,
            marginTop: 12,
            borderRadius: 10,
        },
        errorText: {
            color: colors.market.need.fg,
            fontSize: 14,
            flex: 1,
            marginRight: 8,
        },
        retryBtn: {
            paddingVertical: 6,
            paddingHorizontal: 12,
            backgroundColor: colors.surface.card,
            borderRadius: 6,
        },
        retryBtnText: {
            fontSize: 13,
            fontWeight: '600',
            color: colors.market.need.fg,
        },
        centerLoader: {
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            padding: 32,
        },
        loaderText: {
            marginTop: 12,
            fontSize: 14,
            color: colors.text.secondary,
        },
        listContent: {
            padding: 16,
            flexGrow: 1,
        },
        learnLink: { marginTop: 20, minHeight: 44, justifyContent: 'center' },
        learnLinkText: { fontSize: 14, lineHeight: 21, color: colors.text.link, textAlign: 'center' },
        footerLoader: {
            flexDirection: 'row',
            justifyContent: 'center',
            alignItems: 'center',
            paddingVertical: 16,
            gap: 8,
        },
        footerLoaderText: {
            fontSize: 13,
            color: colors.text.secondary,
        },
        emptyContainer: {
            paddingVertical: 48,
            paddingHorizontal: 24,
            alignItems: 'center',
            justifyContent: 'center',
        },
        emptyIcon: {
            fontSize: 48,
            marginBottom: 12,
        },
        emptyTitle: {
            fontSize: 18,
            fontWeight: '700',
            color: colors.text.heading,
            textAlign: 'center',
            marginBottom: 8,
        },
        emptyBody: {
            fontSize: 14,
            lineHeight: 21,
            color: colors.text.secondary,
            textAlign: 'center',
            marginBottom: 20,
        },
        emptyBtn: {
            paddingVertical: 10,
            paddingHorizontal: 18,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: colors.border.strong,
        },
        emptyBtnText: {
            fontSize: 14,
            fontWeight: '600',
            color: colors.text.body,
        },
        emptyPrimaryBtn: {
            paddingVertical: 12,
            paddingHorizontal: 20,
            borderRadius: 8,
            backgroundColor: colors.brand.fill,
        },
        emptyPrimaryBtnText: {
            fontSize: 15,
            fontWeight: '600',
            color: colors.text.inverse,
        },
    });
