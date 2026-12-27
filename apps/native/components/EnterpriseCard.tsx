/**
 * One enterprise or project on the Commons (app/(tabs)/projects.tsx's list), and Example Valley's in the Commons preview
 * (components/showcase/Previews.tsx CommonsPreview): the same card fed the sample, `sample` adding the 🏘️ Local
 * community pill. A tap opens the enterprise page, which draws a sample id from the sample (treasury-detail.tsx).
 */
import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { TreasurySummary } from '../utils/db';
import { MemberAvatar } from './MemberAvatar';
import { LocalCommunityMark } from './showcase/LocalCommunityMark';
import { useTheme, useStyles, type ThemeContextType } from '../app/ThemeContext';
import { palette } from '../constants/colors';
import { enterpriseCardView, inCapitalsOf, t, type EnterpriseCardLine } from '@beanpool/core';

/** The Commons cards' styles, the enterprise card's and (in projects.tsx) the group card's, which shares most of them. */
export const commonsCardStyles = ({ theme, colors }: Pick<ThemeContextType, 'theme' | 'colors'>) => ({
    card: { backgroundColor: colors.surface.card, borderRadius: 16, marginBottom: 16, borderWidth: 1, borderColor: colors.border.default, overflow: 'hidden', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 3 },
    cardHeader: { flexDirection: 'row', alignItems: 'center', padding: 14, paddingBottom: 8, gap: 12 },
    avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface.subtle },
    avatarPlaceholder: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border.default },
    cardTitleCol: { flex: 1, minWidth: 0 },
    // Badges sit on their own row under the name: beside it, a CONVENOR or ONGOING badge took
    // ~90dp of a ~200dp column and cut names to "Communi…" at 320dp.
    badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
    cardTitle: { fontSize: 17, fontWeight: '800', color: colors.text.heading, letterSpacing: -0.3 },
    cardMeta: { fontSize: 12, color: colors.text.secondary, marginTop: 2 },

    // Never wider than the column: on a large text setting a badge wraps at its space rather than clip ("🏛️ ENTERPRISE"
    // measured 126-137 dp of the 202 dp column at 320 dp x 1.3; at x 2 "⏳ WINDING UP" ran 4 dp past it).
    badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, alignSelf: 'flex-start', maxWidth: '100%' },
    badgePaused: { backgroundColor: colors.feedback.warning.bg, borderWidth: 1, borderColor: colors.feedback.warning.border },
    badgePausedText: { fontSize: 10, fontWeight: '800', color: colors.feedback.warning.fg, letterSpacing: 0.5 },
    badgeWindingUp: { backgroundColor: colors.feedback.danger.bg, borderWidth: 1, borderColor: colors.feedback.danger.border },
    badgeWindingUpText: { fontSize: 10, fontWeight: '800', color: colors.feedback.danger.fg, letterSpacing: 0.5 },
    badgeClosed: { backgroundColor: colors.surface.subtle, borderWidth: 1, borderColor: colors.border.default },
    badgeClosedText: { fontSize: 10, fontWeight: '800', color: colors.text.secondary, letterSpacing: 0.5 },
    badgeOngoing: { backgroundColor: colors.brand.tint },
    badgeOngoingText: { fontSize: 10, fontWeight: '800', color: colors.brand.primary, letterSpacing: 0.5 },
    badgeProject: { backgroundColor: theme === 'dark' ? colors.surface.subtle : palette.indigo100 },
    badgeProjectText: { fontSize: 10, fontWeight: '800', color: theme === 'dark' ? colors.brand.primary : palette.indigo600, letterSpacing: 0.5 },
    badgeFunded: { backgroundColor: colors.brand.fill },
    badgeFundedText: { fontSize: 10, fontWeight: '800', color: colors.text.inverse, letterSpacing: 0.5 },

    cardBody: { paddingHorizontal: 14, paddingBottom: 14 },
    purposeText: { fontSize: 14, color: colors.text.body, lineHeight: 20, marginBottom: 12 },
    purposeTextPlaceholder: { fontStyle: 'italic', color: colors.text.muted },

    financeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8, backgroundColor: colors.surface.app, borderRadius: 12, padding: 10, marginBottom: 6, borderWidth: 1, borderColor: colors.border.default },
    financeLabel: { fontSize: 11, color: colors.text.secondary, fontWeight: '700', letterSpacing: 0.4 },
    balanceText: { fontSize: 16, fontWeight: '900' },
    balancePos: { color: colors.brand.primary },
    balanceNeg: { color: colors.feedback.warning.fg },
    cardLine: { fontSize: 12, fontWeight: '600', marginBottom: 6 },
    progressBarBg: { height: 7, width: '100%', backgroundColor: colors.surface.subtle, borderRadius: 4, overflow: 'hidden', marginBottom: 6 },
    progressBarFill: { height: '100%', borderRadius: 4 },

    pledgeCardBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 12, paddingVertical: 10, borderRadius: 10, backgroundColor: colors.brand.fill },
    pledgeCardBtnText: { color: colors.text.inverse, fontSize: 13, fontWeight: '800', letterSpacing: 0.3 },
} as const);

export function EnterpriseCard({ item, sample = false }: { item: TreasurySummary; sample?: boolean }) {
    const { colors } = useTheme();
    const styles = useStyles((t) => StyleSheet.create(commonsCardStyles(t)));
    // What the card says, and in what order, is core's (enterpriseCardView), the same as the web's card. This draws it.
    const { badges, lines, progress, funded } = enterpriseCardView(item);
    const badgeStyles = {
        paused: [styles.badgePaused, styles.badgePausedText],
        winding_up: [styles.badgeWindingUp, styles.badgeWindingUpText],
        closed: [styles.badgeClosed, styles.badgeClosedText],
        funded: [styles.badgeFunded, styles.badgeFundedText],
        project: [styles.badgeProject, styles.badgeProjectText],
        enterprise: [styles.badgeOngoing, styles.badgeOngoingText],
    } as const;
    const tones = {
        plain: colors.text.body, muted: colors.text.secondary, good: colors.brand.primary,
        warning: colors.feedback.warning.fg, danger: colors.feedback.danger.fg,
    } as const;
    const line = (l: EnterpriseCardLine) => {
        const testID = `enterprise-line-${l.id}`;
        switch (l.id) {
            case 'purpose':
                return <Text key={l.id} testID={testID} style={[styles.purposeText, l.tone === 'muted' && styles.purposeTextPlaceholder]} numberOfLines={2}>{l.text}</Text>;
            case 'balance':
                return (
                    <View key={l.id} style={styles.financeRow}>
                        {/* In capitals the language's way (inCapitalsOf). */}
                        <Text style={[styles.financeLabel, { flexShrink: 1 }]}>{inCapitalsOf(l.label ?? '')}</Text>
                        <Text testID={testID} style={[styles.balanceText, l.tone === 'warning' ? styles.balanceNeg : styles.balancePos]}>{l.text}</Text>
                    </View>
                );
            case 'pledge':
                return (
                    <View key={l.id} style={styles.pledgeCardBtn} aria-hidden={true}>
                        <MaterialCommunityIcons name="sprout" size={16} color={colors.text.inverse} />
                        <Text testID={testID} style={styles.pledgeCardBtnText}>{l.text}</Text>
                    </View>
                );
            default:
                if (l.id !== 'deadline') return <Text key={l.id} testID={testID} style={[styles.cardLine, { color: tones[l.tone] }]}>{l.text}</Text>;
                // The hourglass is a mark before the deadline, not one of its words.
                return (
                    <Text key={l.id} style={[styles.cardLine, { color: tones[l.tone] }]}>
                        {'⏳ '}<Text testID={testID}>{l.text}</Text>
                    </Text>
                );
        }
    };
    const meta = lines.find(l => l.id === 'meta');
    const bar = lines.findIndex(l => l.id === 'raised');

    return (
        <Pressable
            accessibilityRole="button"
            style={styles.card}
            testID={sample ? 'sample-enterprise-card' : undefined}
            onPress={() => {
                router.push({
                    pathname: '/treasury-detail',
                    params: {
                        publicKey: item.publicKey,
                        name: item.name || item.callsign,
                        avatar: item.avatar || item.avatarUrl || ''
                    }
                });
            }}
        >
            <View style={styles.cardHeader}>
                {/* The node's URL for the photo, relative to it, or a shipped picture: MemberAvatar resolves both, which React
                    Native's Image cannot. With no logo, the ready-made picture its key picks, as on the web (Pictures S4). */}
                <MemberAvatar avatarUrl={item.avatar} pubkey={item.publicKey} callsign={item.name || item.callsign || ''} size={44} />
                <View style={styles.cardTitleCol}>
                    <Text style={styles.cardTitle} numberOfLines={2}>{item.name || item.callsign}</Text>
                    <View style={styles.badgeRow}>
                        {sample && <LocalCommunityMark variant="pill" feature="enterprises" />}
                        {badges.map(badge => (
                            <View key={badge.id} style={[styles.badge, badgeStyles[badge.id][0]]}>
                                <Text testID={`enterprise-badge-${badge.id}`} style={badgeStyles[badge.id][1]}>{badge.text}</Text>
                            </View>
                        ))}
                    </View>
                    {!!meta && <Text testID="enterprise-line-meta" style={styles.cardMeta} numberOfLines={2}>{meta.text}</Text>}
                </View>
            </View>

            <View style={styles.cardBody}>
                {lines.filter((l, i) => l.id !== 'meta' && (bar < 0 || i <= bar)).map(line)}
                {progress !== null && (
                    <View style={styles.progressBarBg}>
                        <View style={[styles.progressBarFill, { width: `${progress}%`, backgroundColor: funded ? colors.brand.fill : colors.accent.fill }]} />
                    </View>
                )}
                {bar >= 0 && lines.slice(bar + 1).map(line)}
            </View>
        </Pressable>
    );
}
