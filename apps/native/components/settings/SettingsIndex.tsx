/**
 * The frame of the phone's Settings (app/(tabs)/settings.tsx; the web's apps/pwa/src/components/SettingsIndex.tsx): who this
 * is, on one row, and a row of the index under it. An index row is a section's own heading over one line naming what is in it,
 * which ends in "…" where it does not fit. Sized so the oldest phone (320 dp, 1.3x text) shows the header row and four rows.
 */
import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { t } from '@beanpool/core';
import type { AppColors } from '../../constants/colors';
import { palette } from '../../constants/colors';
import { MemberAvatar } from '../MemberAvatar';

export function SettingsWho({ colors, avatarUrl, updatedAt, pubkey, callsign, community, onEdit }: {
    colors: AppColors;
    avatarUrl?: string | null; updatedAt?: string | null; pubkey: string; callsign: string;
    /** Names are per community: this one's, once it is known. */
    community: string | null;
    onEdit: () => void;
}): React.JSX.Element {
    return (
        <View style={s.who} testID="settings-identity">
            {/* MemberAvatar, like every avatar in the app: it resolves the community's relative picture address, and falls back
                to initials, never to an empty ring (#725). */}
            <Pressable onPress={onEdit} style={s.photo} accessibilityRole="button" accessibilityLabel={t('Edit profile')}>
                <MemberAvatar avatarUrl={avatarUrl} updatedAt={updatedAt} pubkey={pubkey} callsign={callsign} size={44} />
            </Pressable>
            <View style={s.words}>
                <Text style={s.name} numberOfLines={2}>{callsign}</Text>
                {community ? <Text style={s.nameWhere} numberOfLines={2}>{t('Your name in {name}', { name: community })}</Text> : null}
            </View>
            <Pressable style={[s.edit, { borderColor: colors.brand.primary }]} onPress={onEdit} accessibilityRole="button">
                <Text style={s.editText}>{t('✏️ Edit')}</Text>
            </Pressable>
        </View>
    );
}

export function SettingsIndexRow({ colors, icon, title, inside, hint, last, onPress, testID }: {
    colors: AppColors;
    /** A picture Android 8 can draw, or an image. */
    icon: string | number;
    title: string;
    /** The section's first rows, by their own names, already in the member's language. */
    inside: readonly string[];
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
            accessibilityLabel={`${title}. ${inside.join(', ')}`}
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
    who: {
        flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: 8, marginBottom: 10,
        borderRadius: 16, borderWidth: 1, borderColor: palette.emerald800, backgroundColor: palette.emerald950,
    },
    photo: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: palette.emerald400, alignItems: 'center', justifyContent: 'center' },
    words: { flex: 1, minWidth: 0 },
    name: { fontSize: 17, fontWeight: '800', color: palette.white },
    nameWhere: { fontSize: 12, color: palette.emerald200 },
    edit: { flexShrink: 0, maxWidth: '45%', minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 24, borderWidth: 1, backgroundColor: palette.emerald800 },
    editText: { fontSize: 13, fontWeight: 'bold', color: palette.emerald200 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: 1 },
    last: { borderBottomWidth: 0 },
    icon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    iconText: { fontSize: 16 },
    iconImage: { width: 20, height: 20 },
    title: { fontSize: 14, fontWeight: '700' },
    inside: { fontSize: 12 },
    chevron: { fontSize: 18, fontWeight: 'bold' },
});
