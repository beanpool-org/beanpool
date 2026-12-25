/**
 * The People tab's Friends view: a quiet line for each add this phone made off-grid that the community refused for good
 * (the member blocked them, or they are no member here; utils/db.ts resendUnsentFriendAdds). Such an add is never sent
 * again and has left the list, so the member is told here once, in plain words, until they tap OK. No push, no badge,
 * the look of the "added you" lines beside it (AddedYouLines.tsx). Nothing shows when there is none.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { DeviceEventEmitter, View, Text, Pressable, StyleSheet } from 'react-native';
import { t } from '@beanpool/core';
import { useStyles } from '../app/ThemeContext';
import { dismissRefusedFriendAdd, getRefusedFriendAdds, type RefusedFriendAdd } from '../utils/db';
import { FRIEND_ADDS_REFUSED_EVENT } from '../utils/friends-mirror';
import { refusedFriendAddLine } from './friend-add-refused-lines';

export function FriendAddsRefusedLines({ myKey }: { myKey: string }) {
    // A StyleSheet table, so the contrast check (utils/button-contrast.ts) reads and measures every pair here.
    const styles = useStyles(({ colors }) => StyleSheet.create({
        card: { backgroundColor: colors.surface.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border.default, marginBottom: 16, overflow: 'hidden' },
        row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, gap: 10, borderBottomWidth: 1, borderBottomColor: colors.border.default },
        // minWidth 0, so the sentence wraps beside OK instead of running under it at 320 × 1.3.
        line: { flex: 1, minWidth: 0, flexShrink: 1, fontSize: 14, color: colors.text.body },
        // The "Add back" button's colours (AddedYouLines.tsx): heading text on the brand tint, edged in the brand colour.
        ok: { backgroundColor: colors.brand.tint, borderWidth: 1, borderColor: colors.brand.primary, minHeight: 44, minWidth: 44, paddingHorizontal: 12, borderRadius: 10, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
        okText: { color: colors.text.heading, fontWeight: '700', fontSize: 13 },
    }));
    const [lines, setLines] = useState<RefusedFriendAdd[]>([]);

    const load = useCallback(async () => {
        try {
            setLines(await getRefusedFriendAdds(myKey));
        } catch {
            setLines([]);
        }
    }, [myKey]);
    useEffect(() => { void load(); }, [load]);
    useEffect(() => {
        const sub = DeviceEventEmitter.addListener(FRIEND_ADDS_REFUSED_EVENT, () => { void load(); });
        return () => sub.remove();
    }, [load]);

    if (lines.length === 0) return null;
    return (
        <View style={styles.card} testID="friend-adds-refused">
            {lines.map(l => (
                <View key={l.friendPubkey} style={styles.row}>
                    <Text style={styles.line}>{refusedFriendAddLine(l.code, l.name)}</Text>
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('OK')}
                        style={styles.ok}
                        onPress={async () => {
                            setLines(prev => prev.filter(x => x.friendPubkey !== l.friendPubkey));
                            try {
                                await dismissRefusedFriendAdd(myKey, l.friendPubkey);
                            } catch {
                                // Not written down as told: it shows again next time, which says no more than it did.
                            }
                        }}
                    >
                        <Text style={styles.okText}>{t('OK')}</Text>
                    </Pressable>
                </View>
            ))}
        </View>
    );
}
