/**
 * How Beans work (DESIGN-money-words-2612-fable.md §2.5, slice MW4): six short lines for whoever asks, the web's
 * components/HowBeansSheet.tsx from the same core words (`howBeansCard`). It opens only from a tap (the welcome tile's
 * Beans line, the foot of the Wallet), never by itself, and nobody has to read it to go on. The lines scroll; Got it stays
 * on screen under them (320 × 569 at 1.3× text).
 */
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { HOW_BEANS_GUIDE, HOW_BEANS_WORDS, howBeansCard, t } from '@beanpool/core';
import type { AppColors } from '../constants/colors';

export function HowBeansSheet({ visible, deals, colors, onClose }: {
    visible: boolean;
    /** Whether this community has deals on: "Held in trust." is left out where it has none. */
    deals: boolean;
    colors: AppColors;
    onClose: () => void;
}) {
    const insets = useSafeAreaInsets();
    // Offered only where there are Beans: the doors aren't drawn elsewhere.
    const card = howBeansCard({ beans: true, deals });
    if (!card) return null;
    const onMore = () => {
        onClose();
        router.push({ pathname: '/guide/[slug]', params: { slug: HOW_BEANS_GUIDE } });
    };
    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
            <View style={howBeansStyles.backdrop}>
                <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay.imageViewerCloseBg }]} onPress={onClose} accessibilityLabel={t('Close')} />
                <View style={[howBeansStyles.sheet, { backgroundColor: colors.surface.card, paddingBottom: 12 + insets.bottom, marginTop: insets.top + 8 }]} testID="how-beans-sheet">
                    <Text style={[howBeansStyles.title, { color: colors.text.heading }]} accessibilityRole="header">{card.title}</Text>
                    <ScrollView style={howBeansStyles.scroll} contentContainerStyle={howBeansStyles.lines} testID="how-beans-lines">
                        {card.lines.map((line) => (
                            <View key={line.id} testID={`how-beans-${line.id}`}>
                                <Text style={[howBeansStyles.heading, { color: colors.text.heading }]}>{line.heading}</Text>
                                <Text style={[howBeansStyles.text, { color: colors.text.body }]}>{line.text}</Text>
                            </View>
                        ))}
                    </ScrollView>
                    <View style={howBeansStyles.foot}>
                        <Pressable
                            onPress={onClose}
                            style={({ pressed }) => [howBeansStyles.button, { backgroundColor: pressed ? colors.brand.fillPressed : colors.brand.fill }]}
                            accessibilityRole="button"
                            testID="how-beans-got-it"
                        >
                            <Text style={[howBeansStyles.buttonText, { color: colors.text.onBrand }]}>{t(HOW_BEANS_WORDS.gotIt)}</Text>
                        </Pressable>
                        <Pressable onPress={onMore} style={howBeansStyles.more} accessibilityRole="button" testID="how-beans-more">
                            <Text style={[howBeansStyles.moreText, { color: colors.text.link }]}>{t(HOW_BEANS_WORDS.more)}</Text>
                        </Pressable>
                    </View>
                </View>
            </View>
        </Modal>
    );
}

export const howBeansStyles = StyleSheet.create({
    backdrop: { flex: 1, justifyContent: 'flex-end' },
    // flexShrink: the sheet is as tall as its lines, and never taller than the screen under the status bar.
    sheet: { flexShrink: 1, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 16 },
    title: { fontSize: 18, fontWeight: '800', paddingHorizontal: 20, paddingBottom: 8 },
    scroll: { flexGrow: 0, flexShrink: 1 },
    lines: { paddingHorizontal: 20, paddingBottom: 4, gap: 12 },
    heading: { fontSize: 15, lineHeight: 21, fontWeight: '800' },
    text: { fontSize: 15, lineHeight: 21 },
    foot: { paddingHorizontal: 20, paddingTop: 10 },
    button: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 10 },
    buttonText: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
    more: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
    moreText: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
});
