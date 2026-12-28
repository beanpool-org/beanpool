import React, { useState, useRef } from 'react';
import { View, Text, StyleSheet, TextInput, Pressable, ActivityIndicator } from 'react-native';
import { Alert } from '../utils/keyboard-alert';
import { KeyboardAwareScrollView, KeyboardStickyView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams, ErrorBoundary } from 'expo-router';

export { ErrorBoundary };
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { treasuryPostOffer, treasuryPostNeed } from '../utils/db';
import { CategoryPickerSheet } from '../components/CategoryPickerSheet';
import { PostPhotoRow } from '../components/PostPhotoRow';
import { PerItemFields } from '../components/PerItemFields';
import { TagPicker } from '../components/TagPicker';
import { categoryEmoji, categoryLabel } from '../constants/categories';
import { useTheme, useStyles } from './ThemeContext';
import { useNodeProfile } from '../utils/use-node-profile';
import { usePassingMessage } from '../utils/use-passing-message';
import {
    amountRefusalWords, carryTotalToEach, formatNumber, inCapitalsOf, isAmbiguousAmount, isHundredths, isShopCategory, parseHundredths, perItemCreateFields,
    perItemLines, priceUnitsOffered, t, upperCase, word, type PerItemField, type PriceUnit, type WordKey,
} from '@beanpool/core';
import { signedRequestWords } from '../components/signed-request-lines';

// Operator form to post a treasury's Offer (what the enterprise sells, e.g. a dozen eggs) or a
// Need (a tender the treasury pays for, e.g. tending the flock). Mirrors propose-project.tsx.
// The treasury id rides the params → the signed operator route; the operator signs on the
// treasury's behalf.
//
// The units the price button cycles are core's (priceUnitsOffered): Total, per hour, day, week, month (and per year / per
// kilo when offered), and on an Offer, where the node says it takes them up (`perItem`), Each right after Total: a price
// for one, how many the enterprise has, and an optional price for all of them, the member's own create form's boxes and
// rules (components/PerItemFields, core per-item-form), so a keeper prices the enterprise's own goods for each one exactly
// as a member prices theirs (stall slice 5).
/** The price box's unit, and the type a screen reader says: marked here, translated where shown. Each says core's own word. */
const PRICE_TYPE_LABEL: Record<Exclude<PriceUnit, 'each'>, WordKey> = {
    fixed: word('Total', 'price unit'),
    hourly: word('/hr'),
    daily: word('/day'),
    weekly: word('/wk'),
    monthly: word('/mo'),
    yearly: word('/yr', 'price per year'),
    per_kg: word('/kg', 'price per kilo'),
};
const PRICE_TYPE_SPOKEN: Record<Exclude<PriceUnit, 'each'>, WordKey> = {
    fixed: word('fixed', 'price type'),
    hourly: word('hourly', 'price type'),
    daily: word('daily', 'price type'),
    weekly: word('weekly', 'price type'),
    monthly: word('monthly', 'price type'),
    yearly: word('yearly', 'price type'),
    per_kg: word('per kilo', 'price type'),
};

export default function TreasuryPostScreen() {
    const params = useLocalSearchParams<{ treasury?: string | string[]; mode?: string | string[]; name?: string | string[]; category?: string | string[] }>();
    const treasuryKey = Array.isArray(params.treasury) ? params.treasury[0] : params.treasury;
    const modeStr = Array.isArray(params.mode) ? params.mode[0] : params.mode;
    const nameStr = Array.isArray(params.name) ? params.name[0] : params.name;
    // An Offer starts in its shop's category when the console says one (treasury-manage.tsx); a Need starts in none.
    const shopCategory = Array.isArray(params.category) ? params.category[0] : params.category;
    const isNeed = modeStr === 'need';
    // The name its members gave it, as written; with none, each sentence says "this enterprise" itself.
    const treasuryName = nameStr || null;
    const { theme, colors } = useTheme();
    const nodeProfile = useNodeProfile();

    const styles = useStyles(({ theme, colors }) => StyleSheet.create({
        container: { flex: 1, backgroundColor: colors.surface.page },
        header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border.default, backgroundColor: theme === 'dark' ? colors.surface.card : colors.text.heading },
        backButton: { width: 40, height: 40, justifyContent: 'center', alignItems: 'flex-start' },
        headerTitle: { fontSize: 16, fontWeight: 'bold', color: colors.brand.onDark, letterSpacing: 0.5 },
        scroll: { padding: 20 },
        infoBox: { flexDirection: 'row', backgroundColor: colors.brand.tint, padding: 14, borderRadius: 12, marginBottom: 24, borderWidth: 1, borderColor: colors.brand.primary },
        infoText: { flex: 1, fontSize: 13, color: colors.text.body, lineHeight: 20 },
        field: { marginBottom: 22 },
        label: { fontSize: 11, fontWeight: 'bold', color: colors.text.secondary, letterSpacing: 1, marginBottom: 8 },
        hint: { fontSize: 12, color: colors.text.secondary, marginTop: 6 },
        input: { backgroundColor: colors.surface.card, borderWidth: 1, borderColor: colors.border.strong, borderRadius: 12, padding: 16, fontSize: 16, color: colors.text.body },
        pickerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
        pickerText: { fontSize: 16, color: colors.text.heading },
        pickerPlaceholder: { fontSize: 16, color: colors.text.muted },
        priceRow: { flexDirection: 'row', gap: 10 },
        priceInput: { flex: 1, fontSize: 24, fontWeight: 'bold', color: colors.brand.primary },
        priceTypeBtn: { justifyContent: 'center', alignItems: 'center', paddingHorizontal: 18, backgroundColor: colors.surface.card, borderWidth: 1, borderColor: colors.border.strong, borderRadius: 12 },
        priceTypeText: { fontSize: 14, fontWeight: '700', color: colors.text.body },
        textarea: { height: 130, paddingTop: 16 },
        toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
        checkbox: { width: 26, height: 26, borderRadius: 7, borderWidth: 2, borderColor: colors.border.strong, alignItems: 'center', justifyContent: 'center' },
        checkboxOn: { backgroundColor: colors.brand.fill, borderColor: colors.brand.primary },
        toggleLabel: { fontSize: 15, color: colors.text.body, fontWeight: '600' },
        footer: { padding: 20, borderTopWidth: 1, borderTopColor: colors.border.default, backgroundColor: colors.surface.app },
        submitBtn: { paddingVertical: 16, borderRadius: 14, alignItems: 'center', backgroundColor: colors.brand.fill, shadowColor: colors.brand.dark, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8, elevation: 5 },
        submitBtnText: { color: colors.text.inverse, fontSize: 15, fontWeight: 'bold', letterSpacing: 1 },
        toast: { position: 'absolute', bottom: 100, left: 20, right: 20, backgroundColor: colors.feedback.warning.bg, borderColor: colors.feedback.warning.border, borderWidth: 1, padding: 12, borderRadius: 12, alignItems: 'center' },
        toastText: { color: colors.feedback.warning.fg, fontWeight: '700', fontSize: 13 },
        fieldError: { borderColor: colors.feedback.danger.solid, borderWidth: 2 },
    }));

    const [title, setTitle] = useState('');
    const [category, setCategory] = useState(!isNeed && isShopCategory(shopCategory) ? shopCategory : '');
    const [tags, setTags] = useState<string[]>([]);
    const [freeTags, setFreeTags] = useState<string[]>([]);
    const [credits, setCredits] = useState('');
    /** The unit the keeper picked; `priceType` below is the one in force (Total where core's list lacks it). */
    const [pickedPriceType, setPickedPriceType] = useState<PriceUnit>('fixed');
    // Each only on an Offer, and only once the node says it takes them up; a Need never offers it.
    const priceUnits: readonly PriceUnit[] = priceUnitsOffered(nodeProfile?.features, isNeed ? 'need' : 'offer');
    const priceType: PriceUnit = priceUnits.includes(pickedPriceType) ? pickedPriceType : 'fixed';
    const eachChosen = priceType === 'each';
    // A price for each one: how many the enterprise has, and the optional price for all of them, with the box a refusal is about.
    const [itemCount, setItemCount] = useState('');
    const [itemLot, setItemLot] = useState('');
    const [itemRefusal, setItemRefusal] = useState<{ field: PerItemField; text: string } | null>(null);
    const priceInputRef = useRef<TextInput>(null);
    const [footerHeight, setFooterHeight] = useState(0);
    const [description, setDescription] = useState('');
    // Its photos, added while posting it, as the member's own composer adds them (Damo, 26 Oct: the only way was to post it,
    // then edit it to add one).
    const [photos, setPhotos] = useState<string[]>([]);
    const [repeatable, setRepeatable] = useState(!isNeed); // offers recur by default; needs don't
    const [showCategoryPicker, setShowCategoryPicker] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const submittingRef = useRef(false);
    const [errors, setErrors] = useState<Set<string>>(new Set());
    const [toast, setToast] = usePassingMessage();

    const clearError = (field: string) => {
        if (errors.has(field)) { const n = new Set(errors); n.delete(field); setErrors(n); }
    };
    const fieldBorder = (field: string) => errors.has(field) ? styles.fieldError : null;

    /**
     * The unit button: the next unit in core's list. Into Each from Total, the figure typed as the Total moves to "Or all of them
     * for" and the price for one is emptied and focused, as on the member's own form (core carryTotalToEach).
     */
    const cyclePriceType = () => {
        const next = priceUnits[(priceUnits.indexOf(priceType) + 1) % priceUnits.length];
        if (next === 'each' && priceType === 'fixed') {
            const moved = carryTotalToEach({ price: credits, count: itemCount, lot: itemLot });
            if (moved.price !== credits) {
                setCredits(moved.price);
                setItemLot(moved.lot);
                setTimeout(() => priceInputRef.current?.focus(), 60);
            }
        }
        setItemRefusal(null);
        setPickedPriceType(next);
    };

    const handleSubmit = async () => {
        if (submittingRef.current) return;
        const errs = new Set<string>();
        if (!title.trim()) errs.add('title');
        if (!category) errs.add('category');
        // The price in the language's decimal mark, to whole hundredths (core parseHundredths): fr "12,5" is 1,250; "1.000",
        // which could be a thousand, and a third decimal are refused in words that say so.
        const price = parseHundredths(credits);
        const priceValue = price.ok ? price.value : NaN;
        // 0 is a price: the enterprise gives it away, as on the member's own form, and the node takes it.
        if (!credits.trim() || !isHundredths(priceValue) || priceValue < 0) errs.add('credits');
        // Each: how many, and the optional price for all of them, held to the node's own rules (core per-item-form).
        const item = eachChosen ? perItemCreateFields({ price: credits, count: itemCount, lot: itemLot }) : null;
        setItemRefusal(item && !item.ok ? { field: item.refusal.field, text: item.refusal.text } : null);
        if (item && !item.ok) errs.add(item.refusal.field === 'lot' ? 'itemLot' : 'itemCount');
        if (photos.length === 0) errs.add('photos');
        setErrors(errs);
        if (errs.size > 0) {
            if (errs.has('photos') && errs.size === 1) {
                setToast(t('📷 Add a photo'));
            } else if (item && !item.ok && errs.size === 1) {
                // Only the count or the price for all: its own sentence (it is under the box too, which may be off screen).
                setToast(item.refusal.text);
            } else {
                setToast(!price.ok && (isAmbiguousAmount(price.refusal) || price.refusal === 'too-many-decimals') ? amountRefusalWords(price.refusal) : t('⚠️ Add a title, category and price'));
            }
            return;
        }

        submittingRef.current = true;
        setSubmitting(true);
        if (!treasuryKey) {
            Alert.alert(t('Not posted'), t("This screen didn't say which project or enterprise it posts for. Go back and open it again."));
            submittingRef.current = false;
            setSubmitting(false);
            return;
        }
        const body = {
            category,
            title: title.trim(),
            description: description.trim(),
            // Whole hundredths of a Bean, as the node takes a listing's price (price_c). On Each, the price for one.
            price_c: priceValue,
            priceType,
            // Each has no Recurring: the count takes its place (the node makes it so whatever is sent).
            repeatable: repeatable && !eachChosen,
            ...(item && item.ok ? { unitsLeft: item.fields.unitsLeft, ...(item.fields.lot ? { lot: item.fields.lot } : {}) } : {}),
            ...(photos.length > 0 ? { photos } : {}),
            ...(tags.length > 0 ? { tags } : {}),
            ...(freeTags.length > 0 ? { freeTags } : {}),
        };
        try {
            if (isNeed) {
                await treasuryPostNeed(treasuryKey, body);
            } else {
                await treasuryPostOffer(treasuryKey, body);
            }
            const posted = isNeed
                ? (treasuryName
                    ? t('{name} is now looking for help — members can bid on this tender.', { name: treasuryName })
                    : t('this enterprise is now looking for help — members can bid on this tender.'))
                : (treasuryName
                    ? t('{name} is now offering "{title}" in the Market.', { name: treasuryName, title: body.title })
                    : t('this enterprise is now offering "{title}" in the Market.', { title: body.title }));
            Alert.alert(
                isNeed ? t('Need posted') : t('Offer posted'),
                posted,
                [{ text: t('OK'), onPress: () => router.back() }]
            );
        } catch (e: any) {
            Alert.alert(isNeed ? t('Could not post need') : t('Could not post offer'), e.message ? signedRequestWords(e.message) : t('Something went wrong.'));
        } finally {
            setSubmitting(false);
            submittingRef.current = false;
        }
    };

    return (
        <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
            <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
            <View style={styles.header}>
                <Pressable onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={t('Close')}>
                    <MaterialCommunityIcons name="close" size={26} color={colors.text.inverse} />
                </Pressable>
                <Text style={[styles.headerTitle, { flexShrink: 1, textAlign: 'center' }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{inCapitalsOf(isNeed ? t('Post a Need') : t('Post an Offer'))}</Text>
                <View style={{ width: 40 }} />
            </View>

            {/* The scroll view owns keyboard avoidance: it scrolls the focused field above the keyboard AND the footer
                (bottomOffset is the footer's measured height, which grows with the font scale). The footer rides the
                keyboard in a KeyboardStickyView. This replaced a KeyboardAvoidingView around a plain ScrollView: Android's
                own scroll-to-focus ran before that view shrank, so the price field could stay hidden behind the footer
                until the first digit was typed. Wrapping the scroll view in the avoiding view as well raced the two and
                still hid it on some runs (measured on the emulator at 320dp + 1.3x). */}
            <View style={{ flex: 1 }}>
                <KeyboardAwareScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" bottomOffset={footerHeight + 16}>
                    <View style={styles.infoBox}>
                        <MaterialCommunityIcons name={isNeed ? 'hand-extended' : 'tag'} size={20} color={colors.brand.primary} style={{ marginRight: 10 }} />
                        <Text style={styles.infoText}>
                            {isNeed
                                ? (treasuryName
                                    ? t("Posting on behalf of {name}. Members can bid to fulfil this tender; you approve a bid and release payment when it's done — funded by the enterprise's credit line.", { name: treasuryName })
                                    : t("Posting on behalf of this enterprise. Members can bid to fulfil this tender; you approve a bid and release payment when it's done — funded by the enterprise's credit line."))
                                : (treasuryName
                                    ? t("Posting on behalf of {name}. This lists in the Market like any offer; income from sales lands in the enterprise's balance.", { name: treasuryName })
                                    : t("Posting on behalf of this enterprise. This lists in the Market like any offer; income from sales lands in the enterprise's balance."))}
                        </Text>
                    </View>

                    {/* Title */}
                    <View style={styles.field}>
                        <Text style={styles.label}>{isNeed ? t('WHAT DO YOU NEED?') : t('WHAT ARE YOU OFFERING?')}</Text>
                        <TextInput
                            accessibilityLabel={t('Title')}
                            style={[styles.input, fieldBorder('title')]}
                            placeholder={isNeed ? t('e.g. Tend the community flock') : t('e.g. Dozen free-range eggs')}
                            placeholderTextColor={colors.text.muted}
                            value={title}
                            onChangeText={(v) => { setTitle(v); clearError('title'); }}
                            maxLength={60}
                        />
                    </View>

                    {/* Category */}
                    <View style={styles.field}>
                        <Text style={styles.label}>{t('CATEGORY')}</Text>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={t('Choose a category')}
                            style={[styles.input, styles.pickerRow, fieldBorder('category')]}
                            onPress={() => setShowCategoryPicker(true)}
                        >
                            {category ? (
                                <Text style={[styles.pickerText, { flexShrink: 1 }]}>{categoryEmoji(category)}  {categoryLabel(category)}</Text>
                            ) : (
                                <Text style={[styles.pickerPlaceholder, { flexShrink: 1 }]}>{t('Select a category')}</Text>
                            )}
                            <MaterialCommunityIcons name="chevron-down" size={22} color={colors.text.muted} />
                        </Pressable>
                    </View>

                    {/* Tags */}
                    <View style={styles.field}>
                        <TagPicker
                            value={tags}
                            onChange={setTags}
                            freeTags={freeTags}
                            onFreeTagsChange={setFreeTags}
                            category={category}
                            title={title}
                            description={description}
                        />
                    </View>

                    {/* Price: on Each, the price for one */}
                    <View style={styles.field}>
                        <Text style={styles.label}>{eachChosen ? upperCase(perItemLines.priceForOne()) : t('PRICE (🫘 BEANS)')}</Text>
                        <View style={styles.priceRow}>
                            <TextInput
                                ref={priceInputRef}
                                accessibilityLabel={t('Price in Beans')}
                                style={[styles.input, styles.priceInput, fieldBorder('credits')]}
                                placeholder={formatNumber(0)}
                                placeholderTextColor={colors.text.muted}
                                keyboardType="numeric"
                                value={credits}
                                onChangeText={(v) => { setCredits(v); clearError('credits'); }}
                                maxLength={6}
                            />
                            <Pressable style={styles.priceTypeBtn} onPress={cyclePriceType} accessibilityRole="button" accessibilityLabel={t('Price type: {type}. Tap to change.', { type: priceType === 'each' ? perItemLines.unitEach() : t(PRICE_TYPE_SPOKEN[priceType]) })}>
                                <Text style={styles.priceTypeText}>{priceType === 'each' ? perItemLines.unitEach() : t(PRICE_TYPE_LABEL[priceType])}</Text>
                            </Pressable>
                        </View>
                        <Text style={styles.hint}>{t('Tap the box on the right to switch between a fixed total and hourly/daily rates.')}</Text>
                        {/* Each: how many, and the optional price for all of them, with their live line (core per-item-form) */}
                        {eachChosen && (
                            <PerItemFields
                                text={{ price: credits, count: itemCount, lot: itemLot }}
                                onCount={(v) => { setItemCount(v); setItemRefusal(null); clearError('itemCount'); }}
                                onLot={(v) => { setItemLot(v); setItemRefusal(null); clearError('itemLot'); }}
                                refusal={itemRefusal}
                            />
                        )}
                    </View>

                    {/* Description */}
                    <View style={styles.field}>
                        <Text style={styles.label}>{t('DETAILS (OPTIONAL)')}</Text>
                        <TextInput
                            accessibilityLabel={t('Details')}
                            style={[styles.input, styles.textarea]}
                            placeholder={isNeed ? t('What does the work involve? Any requirements?') : t('Anything buyers should know…')}
                            placeholderTextColor={colors.text.muted}
                            value={description}
                            onChangeText={setDescription}
                            multiline
                            textAlignVertical="top"
                        />
                    </View>

                    {/* Photos */}
                    <View style={styles.field}>
                        <PostPhotoRow photos={photos} onChange={setPhotos} testID="treasury-post-photos" required />
                    </View>

                    {/* Recurring: not on Each, where the count takes its place */}
                    {!eachChosen && (
                    <View style={styles.field}>
                        <Pressable style={styles.toggleRow} onPress={() => setRepeatable(!repeatable)} accessibilityRole="checkbox" accessibilityState={{ checked: repeatable }}>
                            <View style={[styles.checkbox, repeatable && styles.checkboxOn]}>
                                {repeatable && <MaterialCommunityIcons name="check" size={18} color={colors.text.inverse} />}
                            </View>
                            <Text style={[styles.toggleLabel, { flex: 1 }]}>{t('Recurring — stays live after each deal')}</Text>
                        </Pressable>
                        <Text style={styles.hint}>
                            {isNeed
                                ? t('Leave on for an ongoing tender (e.g. weekly flock-tending); off for a one-off job.')
                                : t('Leave on so the offer stays available for the next buyer (e.g. eggs every week).')}
                        </Text>
                    </View>
                    )}
                </KeyboardAwareScrollView>

                <KeyboardStickyView onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}>
                    {toast ? (
                        <View style={styles.toast}><Text style={styles.toastText}>{toast}</Text></View>
                    ) : null}

                    <View style={styles.footer}>
                        <Pressable
                            style={[styles.submitBtn, (submitting || photos.length === 0) && { opacity: 0.5 }]}
                            onPress={handleSubmit}
                            disabled={submitting || photos.length === 0}
                            accessibilityRole="button"
                            accessibilityState={{ disabled: submitting || photos.length === 0, busy: submitting }}
                        >
                            {submitting ? (
                                <ActivityIndicator color={colors.text.inverse} />
                            ) : (
                                <Text style={styles.submitBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                                    {photos.length === 0 ? t('📷 Add a photo') : (isNeed ? t('POST NEED') : t('POST OFFER'))}
                                </Text>
                            )}
                        </Pressable>
                    </View>
                </KeyboardStickyView>
            </View>

            <CategoryPickerSheet
                visible={showCategoryPicker}
                selected={category}
                onSelect={(id) => { setCategory(id); clearError('category'); }}
                onClose={() => setShowCategoryPicker(false)}
            />
        </SafeAreaView>
    );
}
