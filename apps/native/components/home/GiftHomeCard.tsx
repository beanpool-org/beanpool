/**
 * The Home card for credit someone gave you (scratch/fable-design/DESIGN-credit-unlock-offer-fable.md §2.5, §2.8, slice FO3;
 * mockup frames 1, 2 and 5; Marty, 4 + 5 Dec 2026): what core's `giftCard` says Home draws, drawn and nothing more.
 *
 * - **The full card** (frame 1): the giver's photo and "Marty gave you 100 Beans of credit" on the amber band, "Share one
 *   thing you could offer, and they're yours to use." under it, the ask, three ideas (a tap opens the Offer composer filled
 *   in), "More ideas ›" and "Not now".
 * - **The band** (frame 2) after "Not now": "Your 100 Beans from Marty are waiting ›". It stays while the Beans wait; a tap
 *   opens the full card.
 * - **The thank-you** (frame 5) on Home while it was not closed since the Post that opened the gift: words only.
 *
 * The photo is not a button (small cards never open a profile). The card is not arrangeable: Home draws it where the
 * community's welcome goes (under the WELCOME tile and the welcome, else under Needs you), and in Arrange it is dimmed and
 * quiet like the welcome. Colours are the central tokens (the amber band, the green thank-you), light and dark.
 *
 * **Stop rule at 320 × 569, text at 1.3× (§2.5):** the headline, the ask and the first idea row are whole on Home's first
 * screen. Measured with Yoga in utils/__tests__/gift-card-320-render.test.ts: the whole ask fits, so the short ask (without
 * "It can be small.") is kept for a narrower screen than the floor (`short`).
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { GiftCard, StarterRow } from '@beanpool/core';
import type { AppColors } from '../../constants/colors';
import { HOME_CARD_PADDING_DP, HOME_GUTTER_DP, HOME_TARGET_DP } from './HomeParts';
import { QUIET_OPACITY, quietWrapperProps } from './quiet';
import { GiftFace } from '../GiftSheets';

export interface GiftHomeCardProps {
    /** core giftCard(...) for this Home; null draws nothing. */
    card: GiftCard | null;
    colors: AppColors;
    /** In Arrange: drawn as Home draws it, dimmed and untouchable (it does not move). */
    quiet?: boolean;
    /** The ask without "It can be small." (the stop rule's first cut). */
    short?: boolean;
    onRow: (row: StarterRow) => void;
    onMoreIdeas: () => void;
    /** "Not now" on the card, or Done on the thank-you: Home stamps the card's own `dismiss.key`. */
    onPutAway: () => void;
    /** The band was tapped: the full card. */
    onExpand: () => void;
    /** "See my Offer" on the thank-you. */
    onSeeOffer: () => void;
}

export function GiftHomeCard({ card, colors, quiet, short, onRow, onMoreIdeas, onPutAway, onExpand, onSeeOffer }: GiftHomeCardProps) {
    if (!card) return null;
    const amber = colors.card.amber;
    const frame = [st.card, { borderColor: colors.border.default, backgroundColor: colors.surface.card }];
    const inside = (children: React.ReactNode) => (
        <View {...quietWrapperProps(quiet)} style={quiet ? st.quiet : undefined}>{children}</View>
    );

    if (card.kind === 'band') {
        return (
            <View style={st.slot} testID="home-gift">
                {inside(
                    <Pressable
                        onPress={onExpand}
                        style={({ pressed }) => [st.band, { borderColor: colors.border.default, backgroundColor: amber.tint }, pressed && st.pressed]}
                        accessibilityRole="button"
                        accessibilityLabel={card.text}
                        testID="home-gift-band"
                    >
                        <GiftFace giver={card.giver} size={28} colors={colors} />
                        <Text style={[st.bandText, { color: colors.text.heading }]}>{card.text}</Text>
                        <Text style={[st.chevron, { color: colors.text.secondary }]} importantForAccessibility="no" accessibilityElementsHidden>›</Text>
                    </Pressable>,
                )}
            </View>
        );
    }

    if (card.kind === 'thanks') {
        const green = colors.card.green;
        return (
            <View style={st.slot} testID="home-gift">
                {inside(
                    <View style={frame} testID="home-gift-thanks">
                        <View style={[st.head, { backgroundColor: green.tint }]}>
                            <GiftFace giver={card.giver} size={40} colors={colors} />
                            <View style={st.headText}>
                                <Text style={[st.headline, { color: colors.text.heading }]} accessibilityRole="header" testID="home-gift-thanks-title">{card.title}</Text>
                                <Text style={[st.sub, { color: green.ink }]} testID="home-gift-thanks-lines">{card.lines.join(' ')}</Text>
                            </View>
                        </View>
                        <View style={[st.foot, { borderTopColor: colors.border.default }]}>
                            <FootLink text={card.seeOffer} onPress={onSeeOffer} color={colors.text.link} testID="home-gift-see" />
                            <FootLink text={card.done} onPress={onPutAway} color={colors.text.secondary} quietWords testID="home-gift-done" />
                        </View>
                    </View>,
                )}
            </View>
        );
    }

    return (
        <View style={st.slot} testID="home-gift">
            {inside(
                <View style={frame} testID="home-gift-card">
                    <View style={[st.head, { backgroundColor: amber.tint }]}>
                        <GiftFace giver={card.giver} size={40} colors={colors} />
                        <View style={st.headText}>
                            <Text style={[st.headline, { color: colors.text.heading }]} accessibilityRole="header" testID="home-gift-headline">{card.headline}</Text>
                            <Text style={[st.sub, { color: amber.ink }]} testID="home-gift-sub">{card.sub}</Text>
                        </View>
                    </View>
                    <Text style={[st.ask, { color: colors.text.body }]} testID="home-gift-ask">{short ? card.askShort : card.ask}</Text>
                    {card.more ? <Text style={[st.ask, { color: colors.text.body }]}>{card.more}</Text> : null}
                    <View style={st.ideas}>
                        {card.rows.map((row, i) => (
                            <Pressable
                                key={row.id}
                                onPress={() => onRow(row)}
                                style={({ pressed }) => [st.idea, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border.default }, pressed && st.pressed]}
                                accessibilityRole="button"
                                accessibilityLabel={row.label}
                                testID={`home-gift-idea-${row.id}`}
                            >
                                <Text style={st.ideaIcon} importantForAccessibility="no" accessibilityElementsHidden>{row.emoji}</Text>
                                <Text style={[st.ideaText, { color: colors.text.heading }]}>{row.title}</Text>
                                <Text style={[st.chevron, { color: colors.text.secondary }]} importantForAccessibility="no" accessibilityElementsHidden>›</Text>
                            </Pressable>
                        ))}
                    </View>
                    <View style={[st.foot, { borderTopColor: colors.border.default }]}>
                        <FootLink text={card.moreIdeas} onPress={onMoreIdeas} color={colors.text.link} testID="home-gift-more" />
                        <FootLink text={card.notNow} onPress={onPutAway} color={colors.text.secondary} quietWords testID="home-gift-not-now" />
                    </View>
                </View>,
            )}
        </View>
    );
}

/** One of the card's two links at its foot: a 48 dp target, its words whole (they wrap rather than shrink). */
function FootLink({ text, onPress, color, quietWords, testID }: { text: string; onPress: () => void; color: string; quietWords?: boolean; testID: string }) {
    return (
        <Pressable onPress={onPress} style={({ pressed }) => [st.link, pressed && st.pressed]} accessibilityRole="button" accessibilityLabel={text} testID={testID}>
            <Text style={[st.linkText, { color }, quietWords && st.linkQuiet]}>{text}</Text>
        </Pressable>
    );
}

/** Exported for the layout checks at 320 dp (utils/__tests__/gift-card-320-render.test.ts). */
export const st = StyleSheet.create({
    slot: { marginHorizontal: HOME_GUTTER_DP, marginBottom: 10 },
    card: { borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
    quiet: { opacity: QUIET_OPACITY },
    pressed: { opacity: 0.75 },
    head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: HOME_CARD_PADDING_DP },
    headText: { flex: 1, minWidth: 0 },
    headline: { fontSize: 15, lineHeight: 20, fontWeight: '800' },
    sub: { fontSize: 13, lineHeight: 18, marginTop: 4, fontWeight: '600' },
    ask: { fontSize: 14, lineHeight: 20, paddingHorizontal: HOME_CARD_PADDING_DP, paddingTop: 12, paddingBottom: 4 },
    ideas: { paddingHorizontal: HOME_CARD_PADDING_DP },
    idea: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: HOME_TARGET_DP, paddingVertical: 8 },
    ideaIcon: { fontSize: 18, width: 28, textAlign: 'center', flexShrink: 0 },
    ideaText: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20, fontWeight: '600' },
    chevron: { fontSize: 18, fontWeight: '700', flexShrink: 0 },
    foot: {
        flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12,
        borderTopWidth: StyleSheet.hairlineWidth, marginHorizontal: 8, paddingHorizontal: 6,
    },
    link: { minHeight: HOME_TARGET_DP, justifyContent: 'center', paddingHorizontal: 8, flexShrink: 0, maxWidth: '100%' },
    linkText: { fontSize: 14, fontWeight: '700' },
    linkQuiet: { fontWeight: '500' },
    band: {
        flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 12, paddingVertical: 8,
        borderRadius: 14, borderWidth: 1,
    },
    bandText: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 19, fontWeight: '700' },
});
