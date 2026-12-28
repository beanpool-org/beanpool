/**
 * Who this is, on one row over the index of the phone's Settings (app/(tabs)/settings.tsx): the photo, the name, whose community it
 * is the name in, and Edit. The rest of the profile is on Edit Profile, and the key at the foot of System.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
                {/* One line, a little smaller where the word is long (Russian on the oldest phone): never broken inside a word. */}
                <Text style={s.editText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t('✏️ Edit')}</Text>
            </Pressable>
        </View>
    );
}

const s = StyleSheet.create({
    who: {
        flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 8,
        borderRadius: 16, borderWidth: 1, borderColor: palette.emerald800, backgroundColor: palette.emerald950,
    },
    photo: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, borderColor: palette.emerald400, alignItems: 'center', justifyContent: 'center' },
    words: { flex: 1, minWidth: 0 },
    name: { fontSize: 17, fontWeight: '800', color: palette.white },
    nameWhere: { fontSize: 12, color: palette.emerald200 },
    edit: { flexShrink: 0, maxWidth: '45%', minHeight: 48, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 24, borderWidth: 1, backgroundColor: palette.emerald800 },
    editText: { fontSize: 13, fontWeight: 'bold', color: palette.emerald200 },
});
