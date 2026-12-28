/**
 * A row of the index of the phone's Settings (app/(tabs)/settings.tsx; the web's apps/pwa/src/components/SettingsIndex.tsx): a
 * section's own heading over one line naming what is in it, which ends in "…" where it does not fit. Sized so the oldest phone
 * (320 dp, 1.3x text) shows the header row and four rows.
 */
import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { AppColors } from '../../constants/colors';

export function SettingsIndexRow({ colors, icon, title, inside, label, hint, last, onPress, testID }: {
    colors: AppColors;
    /** A picture Android 8 can draw, or an image. */
    icon: string | number;
    title: string;
    /** The section's first rows, by their own names, already in the member's language. */
    inside: readonly string[];
    /** Read in place of the row's words where the row opens its one row's page straight away: that row's own name. */
    label?: string;
    /** Read after the row where it opens its one row's page straight away: that row's own line. */
    hint?: string;
    last?: boolean;
    onPress: () => void;
    testID: string;
}): React.JSX.Element {
    return (
        <Pressable
            style={[s.row, { borderBottomColor: colors.surface.subtle }, last && s.last]}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label ?? [title, ...inside].join(', ')}
            accessibilityHint={hint}
            testID={testID}
        >
            <View style={[s.icon, { backgroundColor: colors.feedback.success.bg }]}>
                {typeof icon === 'string' ? <Text style={s.iconText}>{icon}</Text> : <Image source={icon} style={s.iconImage} />}
            </View>
            <View style={s.words}>
                <Text style={[s.title, { color: colors.text.heading }]}>{title}</Text>
                <Text style={[s.inside, { color: colors.text.secondary }]} numberOfLines={1}>{inside.join(' · ')}</Text>
            </View>
            <Text style={[s.chevron, { color: colors.text.muted }]}>›</Text>
        </Pressable>
    );
}

const s = StyleSheet.create({
    words: { flex: 1, minWidth: 0 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 10, paddingVertical: 5, borderBottomWidth: 1 },
    last: { borderBottomWidth: 0 },
    icon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
    iconText: { fontSize: 15 },
    iconImage: { width: 18, height: 18 },
    title: { fontSize: 13, fontWeight: '700' },
    inside: { fontSize: 12 },
    chevron: { fontSize: 18, fontWeight: 'bold' },
});
