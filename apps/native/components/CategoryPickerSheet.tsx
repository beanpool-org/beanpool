import React from 'react';
import { View, Text, Pressable, Modal, ScrollView, StyleSheet, Dimensions } from 'react-native';
import { useStyles } from '../app/ThemeContext';

import { POST_CATEGORIES } from '../constants/categories';
import { t } from '@beanpool/core';

/**
 * The tiles a post picks its category from: each category, and no "All" (a post is in one). Four across, three on a small
 * screen (width over text size under 360, as the Market reads "small"), so a long name in another language keeps its room.
 * Drawn here, in the Modal sheet below, and on New Post in a sheet of the screen's own (components/ScreenSheet.tsx).
 */
export function CategoryTiles({ selected, onSelect, inset = 24 }: { selected: string; onSelect: (categoryId: string) => void; /** The sheet's padding at each side. */ inset?: number }) {
    const { width, fontScale } = Dimensions.get('window');
    const across = width / (fontScale || 1) < 360 ? 3 : 4;
    const size = Math.floor((width - 2 * inset - (across - 1) * 12) / across);
    const styles = useStyles(({ colors }) => StyleSheet.create({
        grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
        item: {
            alignItems: 'center',
            justifyContent: 'center',
            paddingVertical: 10,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: colors.border.default,
            backgroundColor: colors.surface.app,
        },
        itemActive: { backgroundColor: colors.accent.tint, borderColor: colors.accent.primary },
        itemEmoji: { fontSize: 24, marginBottom: 4 },
        itemLabel: { fontSize: 11, fontWeight: '700', color: colors.text.secondary },
        itemLabelActive: { color: colors.accent.primary, fontWeight: '800' },
    }));
    return (
        <View style={styles.grid}>
            {POST_CATEGORIES.map(cat => {
                const isActive = selected === cat.id;
                return (
                    <Pressable
                        key={cat.id}
                        testID={`category-tile-${cat.id}`}
                        style={[styles.item, { width: size }, isActive && styles.itemActive]}
                        accessibilityRole="button"
                        accessibilityLabel={t(cat.label)}
                        accessibilityState={{ selected: isActive }}
                        onPress={() => onSelect(cat.id)}
                    >
                        <Text style={styles.itemEmoji}>{cat.emoji}</Text>
                        <Text style={[styles.itemLabel, isActive && styles.itemLabelActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                            {t(cat.label)}
                        </Text>
                    </Pressable>
                );
            })}
        </View>
    );
}

interface CategoryPickerSheetProps {
    visible: boolean;
    selected: string;
    onSelect: (categoryId: string) => void;
    onClose: () => void;
}

export function CategoryPickerSheet({ visible, selected, onSelect, onClose }: CategoryPickerSheetProps) {
    const styles = useStyles(({ colors, theme }) => StyleSheet.create({
        overlay: {
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.4)',
            justifyContent: 'flex-end',
        },
        sheet: {
            backgroundColor: colors.surface.card,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            padding: 24,
            paddingBottom: 40,
            maxHeight: '60%',
            shadowColor: '#000',
            shadowOffset: { width: 0, height: -4 },
            shadowOpacity: 0.1,
            shadowRadius: 12,
            elevation: 10,
        },
        handleBar: {
            width: 40,
            height: 4,
            borderRadius: 2,
            backgroundColor: colors.border.strong,
            alignSelf: 'center',
            marginBottom: 16,
        },
        title: {
            fontSize: 18,
            fontWeight: '900',
            color: colors.text.body,
            marginBottom: 20,
            textAlign: 'center',
        },
    }));

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <Pressable style={styles.overlay} accessibilityRole="button" accessibilityLabel={t('Close category picker')} onPress={onClose}>
                <Pressable style={styles.sheet} onPress={e => e.stopPropagation()}>
                    {/* Handle bar */}
                    <View style={styles.handleBar} />

                    <Text style={styles.title}>{t('Category')}</Text>

                    <ScrollView showsVerticalScrollIndicator={false}>
                        <CategoryTiles selected={selected} onSelect={(id) => { onSelect(id); onClose(); }} />
                    </ScrollView>
                </Pressable>
            </Pressable>
        </Modal>
    );
}
