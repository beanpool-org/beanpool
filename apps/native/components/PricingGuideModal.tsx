/**
 * PricingGuideModal — Searchable, Auto-Adjusting Community Pricing Guide (#206).
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TextInput,
    Pressable,
    FlatList,
    ScrollView,
    Modal,
    ActivityIndicator,
    Platform,
    Image,
    useWindowDimensions,
} from 'react-native';
import { wordsThatFit } from '../utils/words-that-fit';
// react-native's own SafeAreaView is a no-op on Android, so the header sat under the status
// bar and the close button collided with the battery. This one applies real insets.
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useModalKeyboardLift } from './useModalKeyboardLift';
import { useLookBarModal } from '../utils/use-look-bar-modal';
import { photoOnCommunity } from '../utils/photo-address';
import { useScrollFieldIntoView } from './useScrollFieldIntoView';
import { useTheme, useStyles } from '../app/ThemeContext';
import { palette } from '../constants/colors';
import { beansAmount,
    MARKET_CATEGORIES,
    PRICING_CATEGORIES,
    DEFAULT_PRICING_CATALOG,
    DEFAULT_PRICING_CONFIG,
    type PricingGuideItem,
    type PricingCategory,
    type PricingConfig,
    formatNumber,
    normalizeCategory,
    pricingItemWords,
    t,
    tn,
} from '@beanpool/core';
import { BEANS_SIGN } from '@beanpool/core';
import { BeansText } from './BeansText';
import { lacksBeans } from '../utils/beans-words';
import { thisPhone } from '../utils/glyphs-here';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { FilterChipPanel } from './FilterChipPicker';

/**
 * It opens on core's 17 categories as tiles (the Market's own panel, short names); a tile opens that category's items as
 * plain rows under its full name (design SM8, DESIGN-market-small-screens-2612-fable.md §6). A search looks through every
 * category. An item whose category is none of the 17 is under the one normalizeCategory gives it, so none is out of reach.
 */
const CATEGORY_TILES = MARKET_CATEGORIES.map((c) => ({ id: c.id, emoji: c.emoji, label: c.short }));

interface Props {
    isOpen: boolean;
    onClose: () => void;
    onSelectOfferItem?: (item: PricingGuideItem, effectivePrice: number) => void;
}

export function PricingGuideModal({ isOpen, onClose, onSelectOfferItem }: Props) {
    const { colors, theme } = useTheme();
    const modalVisible = useLookBarModal(isOpen, theme === 'dark');
    // The report box is lifted by the keyboard's height (useModalKeyboardLift), never React Native's KeyboardAvoidingView
    // (iOS-only: on Android the box stayed under the keyboard) and never a nested KeyboardProvider.
    const insets = useSafeAreaInsets();
    const reportLift = useModalKeyboardLift(insets.top + 8);
    const reportScroll = useScrollFieldIntoView();

    const [searchQuery, setSearchQuery] = useState('');
    // The search box's room for its placeholder (utils/words-that-fit.ts): at 320 dp with 1.3× text the long one was cut.
    const [searchRoom, setSearchRoom] = useState(0);
    const { fontScale } = useWindowDimensions();
    /** The category whose page is open; null is the tiles. */
    const [selectedCategory, setSelectedCategory] = useState<PricingCategory | null>(null);
    /** Read-only rows: the one whose description is showing. */
    const [openItemId, setOpenItemId] = useState<string | null>(null);
    // Pictures that wouldn't load: the row draws the item's own emoji instead of a blank.
    const [brokenPictures, setBrokenPictures] = useState<ReadonlySet<string>>(() => new Set());
    const [items, setItems] = useState<PricingGuideItem[]>(DEFAULT_PRICING_CATALOG);
    const [config, setConfig] = useState<PricingConfig>(DEFAULT_PRICING_CONFIG);
    const [loading, setLoading] = useState(false);

    // Reporting state
    const [reportingItem, setReportingItem] = useState<PricingGuideItem | null>(null);
    const [reportType, setReportType] = useState<'too_high' | 'too_low' | 'other'>('too_high');
    const [reportComment, setReportComment] = useState('');
    const [reportSubmitting, setReportSubmitting] = useState(false);
    const [reportSuccess, setReportSuccess] = useState(false);

    // Opened again, it starts on the tiles, and tries again for any picture that wouldn't load.
    useEffect(() => {
        if (isOpen) return;
        setSelectedCategory(null);
        setSearchQuery('');
        setOpenItemId(null);
        setBrokenPictures(new Set());
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) return;

        let isMounted = true;
        async function fetchGuide() {
            setLoading(true);
            try {
                const anchor = (await AsyncStorage.getItem('beanpool_anchor_url')) || '';
                const nodeUrl = anchor.trim().replace(/\/+$/, '');
                if (!nodeUrl) return;

                const res = await fetch(`${nodeUrl}/api/pricing-guide`);
                if (res.ok) {
                    const data = await res.json();
                    if (isMounted) {
                        if (Array.isArray(data.items) && data.items.length > 0) {
                            // A matched listing's picture comes as a path on the community: <Image> needs the whole address.
                            setItems((data.items as PricingGuideItem[]).map((i) => (i.thumbnailUrl ? { ...i, thumbnailUrl: photoOnCommunity(nodeUrl, i.thumbnailUrl) } : i)));
                        }
                        if (data.config) {
                            setConfig(data.config);
                        }
                    }
                }
            } catch (err) {
                console.warn('[PricingGuide] Using local catalog fallback:', err);
            } finally {
                if (isMounted) setLoading(false);
            }
        }

        fetchGuide();
        return () => { isMounted = false; };
    }, [isOpen]);

    // An older Android's font may lack the picture a community's row carries: it draws the catalog's own instead of a box.
    const catalogPicture = lacksBeans(thisPhone());
    // The node's items in the member's language (core pricingItemWords: a field sent as core's catalog wrote it, through
    // t(); a community's own words as written): drawn, searched and picked for an Offer in those words. Kept between draws
    // for an older phone's sake; a change of language draws every screen again from scratch (DrawnInLanguage).
    const filteredItems = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();
        return items.map((item) => ({ ...item, ...pricingItemWords(item, { catalogPicture }) })).filter((item) => {
            if (!query) return normalizeCategory(item.category) === selectedCategory;
            return (
                item.name.toLowerCase().includes(query) ||
                item.description.toLowerCase().includes(query) ||
                item.category.toLowerCase().includes(query)
            );
        });
    }, [items, selectedCategory, searchQuery, catalogPicture]);

    const searching = !!searchQuery.trim();
    const category = searching ? undefined : PRICING_CATEGORIES.find((c) => c.id === selectedCategory);
    const showTiles = !searching && !category;

    async function handleSubmitReport() {
        if (!reportingItem) return;
        setReportSubmitting(true);

        try {
            const anchor = (await AsyncStorage.getItem('beanpool_anchor_url')) || '';
            const nodeUrl = anchor.trim().replace(/\/+$/, '');

            if (nodeUrl) {
                await fetch(`${nodeUrl}/api/pricing-guide/report`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        itemId: reportingItem.id,
                        reportType,
                        comment: reportComment.trim() || undefined,
                    }),
                });
            }

            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setReportSuccess(true);
            setTimeout(() => {
                setReportingItem(null);
                setReportSuccess(false);
                setReportComment('');
                setReportType('too_high');
            }, 1200);
        } catch (e) {
            console.error('[PricingGuide] Failed to submit report:', e);
        } finally {
            setReportSubmitting(false);
        }
    }

    const styles = useStyles(({ theme, colors }) =>
        StyleSheet.create({
            modalContainer: {
                flex: 1,
                backgroundColor: theme === 'dark' ? colors.surface.app : '#f9fafb',
            },
            header: {
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: 16,
                paddingTop: Platform.OS === 'ios' ? 12 : 8,
                paddingBottom: 8,
                borderBottomWidth: 1,
                borderBottomColor: colors.border.default,
                backgroundColor: theme === 'dark' ? colors.surface.card : '#ffffff',
            },
            headerTitleWrap: {
                flex: 1,
            },
            backBtn: {
                minWidth: 36,
                minHeight: 44,
                alignItems: 'center',
                justifyContent: 'center',
                marginLeft: -8,
                marginRight: 4,
            },
            backBtnText: {
                fontSize: 26,
                fontWeight: '700',
                color: colors.text.heading,
            },
            headerTitle: {
                fontSize: 18,
                fontWeight: '800',
                color: colors.text.heading,
            },
            headerSubtitle: {
                fontSize: 12,
                color: colors.text.secondary,
                marginTop: 2,
            },
            closeBtn: {
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: theme === 'dark' ? colors.surface.subtle : palette.grayAlt100,
                alignItems: 'center',
                justifyContent: 'center',
                marginLeft: 12,
            },
            closeBtnText: {
                fontSize: 18,
                color: colors.text.heading,
                fontWeight: '700',
            },
            searchContainer: {
                paddingHorizontal: 12,
                paddingVertical: 6,
                backgroundColor: theme === 'dark' ? colors.surface.card : '#ffffff',
                borderBottomWidth: 1,
                borderBottomColor: colors.border.default,
            },
            searchInputWrap: {
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: theme === 'dark' ? colors.surface.app : palette.grayAlt100,
                borderRadius: 12,
                paddingHorizontal: 12,
                paddingVertical: Platform.OS === 'ios' ? 10 : 6,
            },
            searchIcon: {
                fontSize: 16,
                marginRight: 8,
            },
            searchInput: {
                flex: 1,
                fontSize: 15,
                color: colors.text.heading,
            },
            clearSearchBtn: {
                padding: 4,
            },
            clearSearchText: {
                color: colors.text.muted,
                fontSize: 14,
                fontWeight: '700',
            },
            tilesContent: {
                paddingHorizontal: 12,
                paddingBottom: 24,
            },
            tipBanner: {
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: colors.feedback.success.bg,
                borderWidth: 1,
                borderColor: colors.feedback.success.border,
                borderRadius: 12,
                paddingHorizontal: 12,
                paddingVertical: 9,
                marginTop: 8,
                gap: 8,
            },
            tipBannerText: {
                flex: 1,
                fontSize: 12.5,
                color: colors.feedback.success.fg,
                fontWeight: '600',
                lineHeight: 17,
            },
            listContent: {
                paddingHorizontal: 10,
                paddingBottom: 40,
            },
            // A plain row: picture (the report flag under it), the whole name, the price at the right.
            itemRow: {
                flexDirection: 'row',
                alignItems: 'flex-start',
                minHeight: 56,
                paddingVertical: 4,
                gap: 8,
                borderBottomWidth: 1,
                borderBottomColor: colors.border.default,
            },
            thumbCol: {
                width: 28,
                alignItems: 'center',
            },
            thumbnailWrap: {
                width: 28,
                height: 24,
                borderRadius: 6,
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
            },
            thumbnailEmoji: {
                fontSize: 19,
            },
            thumbnailImage: {
                width: '100%',
                height: '100%',
            },
            itemMain: {
                flex: 1,
                alignSelf: 'stretch',
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: 8,
            },
            itemInfo: {
                flex: 1,
            },
            itemName: {
                fontSize: 13,
                lineHeight: 17,
                fontWeight: '700',
                color: colors.text.heading,
            },
            confidenceDot: {
                fontSize: 8,
            },
            itemDesc: {
                fontSize: 12,
                color: colors.text.secondary,
                lineHeight: 17,
                marginTop: 2,
            },
            seasonalityText: {
                fontSize: 11,
                color: colors.brand.primary,
                marginTop: 2,
                fontWeight: '500',
            },
            priceCol: {
                alignItems: 'flex-end',
            },
            // The success tint (emerald-50 in light, as before; emerald-950 in dark): the grey unit was 3.83:1 on emerald-900.
            priceBadge: {
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: colors.feedback.success.bg,
                paddingHorizontal: 6,
                paddingVertical: 2,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: colors.feedback.success.border,
            },
            priceText: {
                fontSize: 13,
                fontWeight: '900',
                color: colors.feedback.success.fg,
            },
            unitText: {
                fontSize: 10,
                color: colors.text.secondary,
                fontWeight: '500',
                marginTop: 2,
            },
            trendIndicator: {
                fontSize: 10,
                fontWeight: '800',
                marginLeft: 2,
            },
            reportBtn: {
                width: 28,
                height: 24,
                alignItems: 'center',
                justifyContent: 'center',
            },
            reportBtnText: {
                fontSize: 12,
                color: colors.text.muted,
            },
            emptyWrap: {
                padding: 40,
                alignItems: 'center',
            },
            emptyText: {
                fontSize: 15,
                fontWeight: '600',
                color: colors.text.secondary,
                textAlign: 'center',
            },
            // Sheet Modal
            sheetOverlay: {
                flex: 1,
                backgroundColor: 'rgba(0,0,0,0.6)',
                justifyContent: 'flex-end',
            },
            sheetCard: {
                backgroundColor: colors.surface.card,
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                padding: 24,
                paddingBottom: Platform.OS === 'ios' ? 44 : 24,
            },
            sheetTitle: {
                fontSize: 18,
                fontWeight: '800',
                color: colors.text.heading,
                textAlign: 'center',
                marginBottom: 6,
            },
            sheetSubtitle: {
                fontSize: 13,
                color: colors.text.secondary,
                textAlign: 'center',
                marginBottom: 20,
            },
            reportOptions: {
                flexDirection: 'row',
                gap: 10,
                marginBottom: 16,
            },
            reportOptionBtn: {
                flex: 1,
                paddingVertical: 12,
                borderRadius: 12,
                alignItems: 'center',
                borderWidth: 1.5,
                borderColor: colors.border.default,
                backgroundColor: theme === 'dark' ? colors.surface.app : palette.grayAlt100,
            },
            reportOptionBtnActive: {
                borderColor: palette.emerald600,
                backgroundColor: colors.feedback.success.bg,
            },
            reportOptionText: {
                fontSize: 13,
                fontWeight: '700',
                color: colors.text.heading,
            },
            reportInput: {
                backgroundColor: theme === 'dark' ? colors.surface.app : palette.grayAlt100,
                borderRadius: 12,
                padding: 12,
                fontSize: 14,
                color: colors.text.heading,
                minHeight: 70,
                textAlignVertical: 'top',
                marginBottom: 16,
            },
            sheetSubmitBtn: {
                backgroundColor: colors.brand.fill,
                borderRadius: 12,
                paddingVertical: 14,
                alignItems: 'center',
                marginBottom: 10,
            },
            sheetSubmitText: {
                color: '#ffffff',
                fontSize: 15,
                fontWeight: '700',
            },
            sheetCancelBtn: {
                paddingVertical: 10,
                alignItems: 'center',
            },
            sheetCancelText: {
                fontSize: 14,
                color: colors.text.secondary,
                fontWeight: '600',
            },
        })
    );

    function renderItem({ item }: { item: PricingGuideItem }) {
        const effectivePrice = item.priceBeans;
        const confidenceColor =
            (item.confidenceCount || 0) >= 3 ? palette.emerald500 : (item.confidenceCount || 0) >= 1 ? palette.amber500 : palette.red500;
        // It picks the item for an Offer, or (read-only) shows its description under the name.
        const open = !onSelectOfferItem && openItemId === item.id;
        const press = () => {
            if (!onSelectOfferItem) {
                setOpenItemId(open ? null : item.id);
                return;
            }
            Haptics.selectionAsync();
            onSelectOfferItem(item, effectivePrice);
            onClose();
        };

        return (
            <View style={styles.itemRow} testID={`pricing-row-${item.id}`}>
                <View style={styles.thumbCol}>
                    {/* The picture does what the row does; a screen reader reads the row alone, once. */}
                    <Pressable
                        style={styles.thumbnailWrap}
                        onPress={press}
                        accessible={false}
                        focusable={false}
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                        testID={`pricing-picture-${item.id}`}
                    >
                        {item.thumbnailUrl && !brokenPictures.has(item.thumbnailUrl) ? (
                            <Image source={{ uri: item.thumbnailUrl }} style={styles.thumbnailImage} resizeMode="cover" testID={`pricing-thumb-${item.id}`}
                                onError={() => setBrokenPictures((b) => new Set(b).add(item.thumbnailUrl!))} />
                        ) : (
                            // A picture, not text: it keeps its size at large text so the name gets the room.
                            <Text style={styles.thumbnailEmoji} allowFontScaling={false}>{item.emoji}</Text>
                        )}
                    </Pressable>
                    <Pressable
                        style={styles.reportBtn}
                        // None above: that is the picture, which picks the item.
                        hitSlop={{ bottom: 12, left: 10, right: 6 }}
                        onPress={() => setReportingItem(item)}
                        accessibilityRole="button"
                        accessibilityLabel={t('Report price estimate for {name}', { name: item.name })}
                    >
                        <Text style={styles.reportBtnText} allowFontScaling={false}>🚩</Text>
                    </Pressable>
                </View>

                <Pressable
                    style={({ pressed }) => [styles.itemMain, pressed && { opacity: 0.75 }]}
                    onPress={press}
                    accessibilityRole="button"
                    accessibilityState={onSelectOfferItem ? undefined : { expanded: open }}
                    // The items in the member's words (pricingItemWords, above); the Beans in the language's numbers.
                    accessibilityLabel={onSelectOfferItem ? t('Select {name} for {price}', { name: item.name, price: beansAmount(Math.round(effectivePrice * 100)) }) : undefined}
                    accessibilityHint={onSelectOfferItem ? item.description : undefined}
                >
                    <View style={styles.itemInfo}>
                        {/* The dot is in the name's own line, held to its last word by a no-break space. */}
                        <Text style={styles.itemName}>
                            {item.name}{'\u00A0'}<Text style={[styles.confidenceDot, { color: confidenceColor }]}>●</Text>
                        </Text>
                        {open && <Text style={styles.itemDesc}>{item.description}</Text>}
                        {config.showSeasonality && !!item.seasonalityHint && (
                            <Text style={styles.seasonalityText}>☀️ {item.seasonalityHint}</Text>
                        )}
                    </View>

                    <View style={styles.priceCol}>
                        <View style={styles.priceBadge}>
                            {/* The bean is a picture a screen reader skips, so the Text says the price in words, as the web's row does. */}
                            <Text style={styles.priceText} accessibilityLabel={tn(effectivePrice, '{n} Bean', '{n} Beans')}><BeansText text={`${BEANS_SIGN} ${formatNumber(effectivePrice)}`} size={styles.priceText.fontSize} /></Text>
                            {item.trend === 'up' && <Text style={[styles.trendIndicator, { color: colors.brand.primary }]}>▲</Text>}
                            {item.trend === 'down' && <Text style={[styles.trendIndicator, { color: colors.feedback.danger.fg }]}>▼</Text>}
                        </View>
                        {item.unit && <Text style={styles.unitText}>/{item.unit}</Text>}
                    </View>
                </Pressable>
            </View>
        );
    }

    return (
        <Modal
            visible={modalVisible}
            animationType="slide"
            presentationStyle="pageSheet"
            // Android's Back: a search first, then from a category to the tiles, from the tiles out. On an iPhone this is the
            // sheet pulled down, which closes it from anywhere, as on every other sheet; the header's ‹ goes back there.
            onRequestClose={() => {
                if (Platform.OS === 'ios') onClose();
                else if (searchQuery) setSearchQuery('');
                else if (selectedCategory) setSelectedCategory(null);
                else onClose();
            }}
        >
            <SafeAreaView style={styles.modalContainer} edges={['top', 'left', 'right', 'bottom']}>
                {/* Header */}
                <View style={styles.header}>
                    {category && (
                        <Pressable style={styles.backBtn} onPress={() => setSelectedCategory(null)} accessibilityRole="button" accessibilityLabel={t('All Categories')} testID="pricing-back">
                            <Text style={styles.backBtnText}>‹</Text>
                        </Pressable>
                    )}
                    <View style={styles.headerTitleWrap}>
                        <Text style={styles.headerTitle} accessibilityRole="header">
                            {category ? t('{emoji} {name}', { emoji: category.emoji, name: t(category.label) }) : t('💡 Community Pricing Guide')}
                        </Text>
                        {showTiles && (
                            <Text style={styles.headerSubtitle}>
                                {tn(items.length, '{n} item or service benchmarked', '{n} items & services benchmarked')}
                            </Text>
                        )}
                    </View>
                    <Pressable style={styles.closeBtn} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('Close pricing guide')}>
                        <Text style={styles.closeBtnText}>✕</Text>
                    </Pressable>
                </View>

                {/* Search Bar */}
                <View style={styles.searchContainer}>
                    <View style={styles.searchInputWrap}>
                        <Text style={styles.searchIcon}>🔍</Text>
                        <TextInput
                            style={styles.searchInput}
                            onLayout={(e) => { const w = Math.floor(e.nativeEvent.layout.width); setSearchRoom((prev) => (prev === w ? prev : w)); }}
                            placeholder={wordsThatFit([t('Search produce, services, trades...'), t('Search')], searchRoom, 15, fontScale)}
                            placeholderTextColor={colors.text.muted}
                            value={searchQuery}
                            onChangeText={setSearchQuery}
                            clearButtonMode="while-editing"
                        />
                        {searchQuery.length > 0 && Platform.OS === 'android' && (
                            <Pressable accessibilityRole="button" accessibilityLabel={t('Clear search')} style={styles.clearSearchBtn} onPress={() => setSearchQuery('')}>
                                <Text style={styles.clearSearchText}>✕</Text>
                            </Pressable>
                        )}
                    </View>
                </View>

                {/* The tiles, or the rows. Keyed, so each page starts at its top. */}
                {loading ? (
                    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                        <ActivityIndicator size="large" color={colors.brand.primary} />
                    </View>
                ) : showTiles ? (
                    <ScrollView key="tiles" contentContainerStyle={styles.tilesContent} keyboardShouldPersistTaps="handled">
                        {/* Instructions Tip Banner */}
                        <View style={styles.tipBanner}>
                            <Text style={{ fontSize: 16 }}>💡</Text>
                            <Text style={styles.tipBannerText}>
                                {onSelectOfferItem
                                    ? t('Tap any item to auto-fill your offer listing with community price estimates.')
                                    : t('Community estimates based on local marketplace trades and seasonal averages.')}
                            </Text>
                        </View>
                        <FilterChipPanel chips={CATEGORY_TILES} selected={'' as PricingCategory} onSelect={setSelectedCategory} activeColor={colors.brand.fill} />
                    </ScrollView>
                ) : (
                    <FlatList
                        key={category?.id ?? 'search'}
                        data={filteredItems}
                        extraData={openItemId}
                        keyExtractor={(i) => i.id}
                        renderItem={renderItem}
                        contentContainerStyle={styles.listContent}
                        keyboardShouldPersistTaps="handled"
                        ListEmptyComponent={
                            <View style={styles.emptyWrap}>
                                <Text style={{ fontSize: 36, marginBottom: 8 }}>🔍</Text>
                                <Text style={styles.emptyText}>
                                    {searching ? t('No items match "{query}"', { query: searchQuery }) : t('Nothing to show now')}
                                </Text>
                            </View>
                        }
                    />
                )}

                {/* Report Bad Price Modal */}
                <Modal visible={!!reportingItem} transparent animationType="fade" onRequestClose={() => setReportingItem(null)}>
                    <View style={styles.sheetOverlay}>
                        <View style={[styles.sheetCard, { maxHeight: reportLift.maxHeight, marginBottom: reportLift.lift }]}>
                            <ScrollView {...reportScroll.scrollProps} style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                            {reportSuccess ? (
                                <View style={{ alignItems: 'center', paddingVertical: 20 }}>
                                    <Text style={{ fontSize: 40, marginBottom: 10 }}>✨</Text>
                                    <Text style={styles.sheetTitle}>{t('Report Submitted')}</Text>
                                    <Text style={styles.sheetSubtitle}>{t('Thank you for helping keep community prices fair.')}</Text>
                                </View>
                            ) : (
                                <>
                                    <Text style={styles.sheetTitle}>{t('🚩 Report Price: {name}', { name: reportingItem?.name ?? '' })}</Text>
                                    <Text style={styles.sheetSubtitle}>
                                        {t('Current estimate: {price}', { price: reportingItem ? beansAmount(Math.round(reportingItem.priceBeans * 100)) : '' })}
                                    </Text>

                                    <View style={styles.reportOptions}>
                                        <Pressable
                                            style={[styles.reportOptionBtn, reportType === 'too_high' && styles.reportOptionBtnActive]}
                                            onPress={() => setReportType('too_high')}
                                            accessibilityRole="button"
                                            accessibilityState={{ selected: reportType === 'too_high' }}
                                            accessibilityLabel={t('Too High')}
                                        >
                                            <Text style={styles.reportOptionText}>{t('📈 Too High')}</Text>
                                        </Pressable>
                                        <Pressable
                                            style={[styles.reportOptionBtn, reportType === 'too_low' && styles.reportOptionBtnActive]}
                                            onPress={() => setReportType('too_low')}
                                            accessibilityRole="button"
                                            accessibilityState={{ selected: reportType === 'too_low' }}
                                            accessibilityLabel={t('Too Low')}
                                        >
                                            <Text style={styles.reportOptionText}>{t('📉 Too Low')}</Text>
                                        </Pressable>
                                        <Pressable
                                            style={[styles.reportOptionBtn, reportType === 'other' && styles.reportOptionBtnActive]}
                                            onPress={() => setReportType('other')}
                                            accessibilityRole="button"
                                            accessibilityState={{ selected: reportType === 'other' }}
                                            accessibilityLabel={t('Other reason')}
                                        >
                                            <Text style={styles.reportOptionText}>{t('💬 Other')}</Text>
                                        </Pressable>
                                    </View>

                                    <TextInput
                                        {...reportScroll.inputProps}
                                        style={styles.reportInput}
                                        placeholder={t('Optional: Why is this estimate wrong? (e.g. what should it cost?)')}
                                        placeholderTextColor={colors.text.muted}
                                        value={reportComment}
                                        onChangeText={setReportComment}
                                        multiline
                                        maxLength={250}
                                    />

                                    <Pressable
                                        style={styles.sheetSubmitBtn}
                                        onPress={handleSubmitReport}
                                        disabled={reportSubmitting}
                                        accessibilityRole="button"
                                        accessibilityState={{ disabled: reportSubmitting, busy: reportSubmitting }}
                                        accessibilityLabel={reportSubmitting ? t('Submitting feedback...') : t('Submit Feedback')}
                                    >
                                        {reportSubmitting ? (
                                            <ActivityIndicator color="#ffffff" />
                                        ) : (
                                            <Text style={styles.sheetSubmitText}>{t('Submit Feedback')}</Text>
                                        )}
                                    </Pressable>

                                    <Pressable
                                        style={styles.sheetCancelBtn}
                                        onPress={() => setReportingItem(null)}
                                        disabled={reportSubmitting}
                                        accessibilityRole="button"
                                        accessibilityLabel={t('Cancel')}
                                    >
                                        <Text style={styles.sheetCancelText}>{t('Cancel')}</Text>
                                    </Pressable>
                                </>
                            )}
                            </ScrollView>
                        </View>
                    </View>
                </Modal>
            </SafeAreaView>
        </Modal>
    );
}
