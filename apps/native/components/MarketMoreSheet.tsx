import React from 'react';
import { View, Text, Pressable, Modal, ScrollView, StyleSheet, Image, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '@beanpool/core';
import { useStyles, useTheme, type ThemeContextType } from '../app/ThemeContext';
import type { MarketMoreRow } from '../utils/market-filters';
import { useAfterDismiss } from '../utils/screen-presented';

interface MarketMoreSheetProps {
    visible: boolean;
    rows: ReadonlyArray<MarketMoreRow>;
    beansOnly: boolean;
    newMembers: boolean;
    /** 'all' or a group id. */
    groupId: string;
    groups: ReadonlyArray<{ id: string; name: string }>;
    onBeansOnly: (on: boolean) => void;
    onNewMembers: (on: boolean) => void;
    onGroup: (id: string) => void;
    onPricingGuide: () => void;
    /** Turns off everything the sheet holds. */
    onClearAll: () => void;
    onClose: () => void;
}

/**
 * The Market's More (DESIGN-market-small-screens-2612 §3.1): everything that is not Category or Distance. A switch takes
 * effect at once; Done, a tap outside and Back close it. Every row is at least 48 dp and grows with its words.
 */
export function MarketMoreSheet(props: MarketMoreSheetProps) {
    const { visible, rows, beansOnly, newMembers, groupId, groups, onClose } = props;
    const styles = useStyles(makeStyles);
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    // The guide is a window too. iOS refuses one asked for while this one is still closing, and never asks again (as the
    // post chooser's Poll and Event, components/NewPostTypeSheet.tsx), so there it waits for this sheet's `onDismiss`.
    const guide = useAfterDismiss<null>(() => props.onPricingGuide());
    const openGuide = () => {
        if (Platform.OS === 'ios') guide.hold(null);
        onClose();
        if (Platform.OS !== 'ios') props.onPricingGuide();
    };

    const row = (key: string, icon: React.ReactNode, title: string, sub: string | null, on: boolean | null, onPress: () => void, role: 'switch' | 'radio' | 'button') => (
        <Pressable
            key={key}
            testID={`market-more-${key}`}
            accessibilityRole={role}
            accessibilityState={on === null ? undefined : { checked: on }}
            accessibilityLabel={title}
            onPress={onPress}
            style={styles.row}
        >
            <View style={styles.icon}>{icon}</View>
            <View style={styles.words}>
                <Text style={styles.title}>{title}</Text>
                {sub ? <Text style={styles.sub}>{sub}</Text> : null}
            </View>
            <Text style={[styles.mark, { color: colors.accent.primary }]} allowFontScaling={false}>
                {on === null ? '›' : on ? '✓' : ''}
            </Text>
        </Pressable>
    );
    const emoji = (e: string) => <Text style={styles.emoji} allowFontScaling={false}>{e}</Text>;

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} onDismiss={guide.release}>
            <View style={styles.overlay}>
                <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={t('Close')} onPress={onClose} />
                <View style={[styles.sheet, { paddingBottom: 12 + insets.bottom }]} testID="market-more-sheet">
                    <Text style={styles.heading} accessibilityRole="header">{t('More filters')}</Text>
                    <ScrollView>
                        {/* The bean the app ships, not the emoji, which Android 8 cannot draw. */}
                        {rows.includes('beans') && row('beans', <Image source={require('../assets/images/bean.png')} style={styles.bean} />,
                            t('Beans only'), t('Hide listings that also need cash'), beansOnly, () => props.onBeansOnly(!beansOnly), 'switch')}
                        {rows.includes('newMembers') && row('newMembers', emoji('🌱'),
                            t('New members'), t('People still waiting for a first trade'), newMembers, () => props.onNewMembers(!newMembers), 'switch')}
                        {rows.includes('who') && (
                            <>
                                {row('who-all', emoji('👥'), t('Everyone and my groups'), null, groupId === 'all', () => props.onGroup('all'), 'radio')}
                                {groups.map(g => row(`who-${g.id}`, null, g.name, null, groupId === g.id, () => props.onGroup(g.id), 'radio'))}
                            </>
                        )}
                        {rows.includes('pricing') && row('pricing', emoji('💡'),
                            t('Pricing Guide'), t('What things usually cost here'), null, openGuide, 'button')}
                    </ScrollView>
                    <View style={styles.buttons}>
                        <Pressable testID="market-more-clear" accessibilityRole="button" onPress={props.onClearAll} style={styles.clear}>
                            <Text style={styles.clearText}>{t('Clear all')}</Text>
                        </Pressable>
                        <Pressable testID="market-more-done" accessibilityRole="button" onPress={onClose} style={styles.done}>
                            <Text style={styles.doneText}>{t('Done')}</Text>
                        </Pressable>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const makeStyles = ({ colors }: ThemeContextType) => StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: colors.surface.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingTop: 16, maxHeight: '85%' },
    heading: { fontSize: 18, fontWeight: '900', color: colors.text.heading, marginBottom: 4 },
    row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingVertical: 8, gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border.default },
    icon: { width: 24, alignItems: 'center' },
    emoji: { fontSize: 18 },
    bean: { width: 20, height: 20, resizeMode: 'contain' },
    words: { flex: 1 },
    title: { fontSize: 15, fontWeight: '700', color: colors.text.body },
    sub: { fontSize: 12, color: colors.text.secondary, marginTop: 2 },
    mark: { width: 20, textAlign: 'center', fontSize: 18, fontWeight: '900' },
    buttons: { flexDirection: 'row', gap: 12, paddingTop: 12 },
    clear: { flex: 1, minHeight: 48, paddingVertical: 8, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface.subtle },
    clearText: { fontSize: 15, fontWeight: '700', color: colors.text.body, textAlign: 'center' },
    done: { flex: 1, minHeight: 48, paddingVertical: 8, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.brand.fill },
    doneText: { fontSize: 15, fontWeight: '700', color: colors.text.inverse, textAlign: 'center' },
});
