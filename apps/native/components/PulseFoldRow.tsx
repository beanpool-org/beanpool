/**
 * The one row the rest of a long run folds into on the Pulse (core pulse-fold.ts): the person's small picture, "12 more from
 * Damo" and a chevron. A tap opens the posts under it, a second tap closes them. One line: a long name is cut and the number
 * stays, wherever the language puts it.
 */
import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { pulseFoldWords, t, type PulseFold } from '@beanpool/core';
import { MemberAvatar } from './MemberAvatar';
import { useStyles } from '../app/ThemeContext';
import type { PulseFeedItem } from '../utils/pulse';

export function PulseFoldRow({ fold, onToggle }: { fold: PulseFold<PulseFeedItem>; onToggle: (fold: PulseFold<PulseFeedItem>) => void }) {
    const styles = useStyles(makeStyles);
    const words = pulseFoldWords(fold, fold.first.callsign?.trim() || t('Neighbour'));
    // A space at the edge of a Text of its own is kept as a no-break one, so the pieces don't run together.
    const before = words.before.replace(/ $/, '\u00A0');
    const after = words.after.replace(/^ /, '\u00A0');
    return (
        <Pressable
            testID={`pulse-fold-${fold.first.id}`}
            onPress={() => onToggle(fold)}
            style={styles.row}
            accessibilityRole="button"
            accessibilityState={{ expanded: fold.open }}
            accessibilityLabel={words.line}
        >
            <MemberAvatar avatarUrl={fold.first.avatarUrl} pubkey={fold.ownerPubkey} callsign={words.name} size={28} />
            <View style={[styles.words, words.rtl && styles.wordsRtl]}>
                {before ? <Text style={[styles.text, styles.fixed]} numberOfLines={1}>{before}</Text> : null}
                <Text style={[styles.text, styles.name]} numberOfLines={1} ellipsizeMode="tail">{words.name}</Text>
                {after ? <Text style={[styles.text, styles.fixed]} numberOfLines={1}>{after}</Text> : null}
            </View>
            <Text style={styles.chevron} importantForAccessibility="no" accessibilityElementsHidden>{fold.open ? '⌃' : '⌄'}</Text>
        </Pressable>
    );
}

const makeStyles = ({ colors }: { colors: any }) =>
    StyleSheet.create({
        row: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            minHeight: 44,
            paddingVertical: 8,
            paddingHorizontal: 12,
            marginBottom: 16,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: colors.border.default,
            backgroundColor: colors.surface.card,
        },
        words: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' },
        // Arabic, Persian and Urdu: the pieces run from the right, and stay by the picture. The app itself is always left to right.
        wordsRtl: { flexDirection: 'row-reverse', justifyContent: 'flex-end' },
        text: { fontSize: 14, fontWeight: '600', color: colors.text.body },
        // The number's side of the sentence keeps its width; the name gives way, but never to nothing.
        fixed: { flexShrink: 0 },
        name: { flexShrink: 1, minWidth: 28 },
        chevron: { fontSize: 16, fontWeight: '700', color: colors.text.secondary },
    });
