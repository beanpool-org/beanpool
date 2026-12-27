/**
 * How Beans work (DESIGN-money-words-2612-fable.md §2.5, slice MW4): six short lines for whoever asks, the web's
 * components/HowBeansSheet.tsx from the same core words (`howBeansCard`). It opens only from a tap (the welcome tile's
 * Beans line, the foot of the Wallet), never by itself, and nobody has to read it to go on. The frame is the credit sheet's
 * (components/CreditSheet.tsx); the lines scroll and Got it stays on screen under them (320 × 569 at 1.3× text).
 */
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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
    // Offered only where there are Beans: the doors aren't drawn elsewhere.
    const card = visible ? howBeansCard({ beans: true, deals }) : null;
    if (!card) return null;
    const onMore = () => {
        onClose();
        router.push({ pathname: '/guide/[slug]', params: { slug: HOW_BEANS_GUIDE } });
    };
    return (
        <Modal visible transparent animationType="fade" onRequestClose={onClose}>
            <View style={howBeansStyles.backdrop}>
                <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('Close')} />
                <View style={[howBeansStyles.card, { backgroundColor: colors.surface.card, borderColor: colors.border.default }]} testID="how-beans-sheet">
                    <Text style={[howBeansStyles.title, { color: colors.text.heading }]} accessibilityRole="header">{card.title}</Text>
                    {/* The bar stays drawn (Android): on a small phone the lines can end cleanly at a block, with nothing else to say
                        there is more below. */}
                    <ScrollView style={howBeansStyles.scroll} contentContainerStyle={howBeansStyles.lines} persistentScrollbar testID="how-beans-lines">
                        {card.lines.map((line) => (
                            <View key={line.id} testID={`how-beans-${line.id}`}>
                                <Text style={[howBeansStyles.heading, { color: colors.text.heading }]}>{line.heading}</Text>
                                <Text style={[howBeansStyles.text, { color: colors.text.body }]}>{line.text}</Text>
                            </View>
                        ))}
                    </ScrollView>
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
        </Modal>
    );
}

export const howBeansStyles = StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 16 },
    // As tall as its lines, and never taller than the screen: the lines give way, the two buttons never.
    card: { width: '100%', maxWidth: 560, maxHeight: '94%', borderRadius: 16, padding: 16, borderWidth: 1 },
    title: { fontSize: 18, fontWeight: '800', paddingBottom: 8 },
    scroll: { flexGrow: 0, flexShrink: 1 },
    lines: { paddingBottom: 4, paddingRight: 8, gap: 12 },
    heading: { fontSize: 15, lineHeight: 21, fontWeight: '800' },
    text: { fontSize: 15, lineHeight: 21 },
    button: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 10, marginTop: 10 },
    buttonText: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
    more: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
    moreText: { fontSize: 15, fontWeight: '700', textAlign: 'center' },
});
