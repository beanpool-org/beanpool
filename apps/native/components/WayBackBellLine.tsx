import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { t, WAY_BACK_WORDS } from '@beanpool/core';
import { type AppColors } from '../constants/colors';
import type { BeanPoolIdentity } from '../utils/identity';
import { openTab } from '../utils/open-tab';

/**
 * The bell sheet's quiet last line about the way back (DESIGN-notify-and-backup-asks-fable.md §5.2 "After ×", amend2 slice
 * B1): "No way back in yet. Keep one ›", once Home's "Your way back in" card has been put away, until a way back is kept
 * (core way-back-schedule.ts `bell`). A standing line, never an ask: Keep one opens Settings' "Your way back in", where the
 * card's own section lives. Nothing where the account has no reminder, or where the one answer (utils/way-back-answer.ts, a
 * glance) says a way back is kept or can't say. A reminder marked `linked` is over on Home, and never counts as kept by itself:
 * with nothing kept, the line is there. Read each time the sheet opens.
 *
 * The record and the answer's modules are loaded when the sheet opens, not with the header: the bell is on every screen, and
 * the vault's module reads the phone's secure store as it loads.
 */
async function bellLineUp(identity: BeanPoolIdentity): Promise<boolean> {
    const [{ oneWayBackSchedule, readOneWayBack }, { readWayBack }] = await Promise.all([
        import('../utils/one-way-back'),
        import('../utils/way-back-answer'),
    ]);
    const record = await readOneWayBack(identity.publicKey);
    const nothing = !!record && (await readWayBack(identity, 'glance')).kind === 'nothing';
    return record?.done ? nothing : !!oneWayBackSchedule(record, Date.now(), { kept: !nothing })?.bell;
}

export function WayBackBellLine({ identity, colors, onOpen }: { identity: BeanPoolIdentity | null | undefined; colors: AppColors; onOpen?: () => void }) {
    const [up, setUp] = useState(false);
    useEffect(() => {
        let live = true;
        if (!identity) { setUp(false); return; }
        void bellLineUp(identity).then((yes) => { if (live) setUp(yes); }, () => { if (live) setUp(false); });
        return () => { live = false; };
    }, [identity]);
    if (!up) return null;
    const keep = t(WAY_BACK_WORDS.bellKeep);
    return (
        <View style={s.row} testID="bell-way-back">
            <Text style={[s.words, { color: colors.text.secondary }]}>{t(WAY_BACK_WORDS.bell)}</Text>
            <Pressable
                onPress={() => {
                    onOpen?.();
                    openTab({ pathname: '/(tabs)/settings', params: { section: 'protection' } });
                }}
                style={({ pressed }) => [s.link, pressed && { backgroundColor: colors.surface.subtle }]}
                accessibilityRole="button"
                accessibilityLabel={keep}
                testID="bell-way-back-keep"
            >
                <Text style={[s.linkText, { color: colors.text.link }]}>{keep} ›</Text>
            </Pressable>
        </View>
    );
}

const s = StyleSheet.create({
    // As the notifications line beside it (NotificationsOffLine): wraps onto its own rows at 320 dp and 1.3x text, a 44 dp touch floor.
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingTop: 4 },
    words: { fontSize: 13, textAlign: 'center' },
    link: { minHeight: 44, paddingHorizontal: 10, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
    linkText: { fontSize: 14, fontWeight: '700' },
});
