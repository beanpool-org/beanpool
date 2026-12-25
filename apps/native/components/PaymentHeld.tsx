import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { t } from '@beanpool/core';
import { useStyles, useTheme } from '../app/ThemeContext';
import { PAY_UNANSWERED_WORDS } from './signed-request-lines';
import { HOLD_WORDS, type HoldPhase } from '../utils/payment-hold';

/**
 * A held payment's lines on its form (utils/payment-hold.ts): the lost-answer line (core PAY_UNANSWERED), then
 * "Checking your Ledger…" while the node is read, or Check again once a read got no answer. Drawn from the hold, never
 * from the form's error, so it stays while the form is closed and opened again, and the button that pays stays off under it.
 */
export function PaymentHeld({ phase, onCheckAgain, testID = 'payment-held' }: { phase: HoldPhase; onCheckAgain: () => void; testID?: string }) {
    const { colors } = useTheme();
    const styles = useStyles(({ colors }) => StyleSheet.create({
        wrap: { borderRadius: 10, borderWidth: 1, borderColor: colors.feedback.danger.border, backgroundColor: colors.feedback.danger.bg, padding: 10, gap: 6, marginTop: 4, marginBottom: 10 },
        text: { fontSize: 13, lineHeight: 19, fontWeight: '700', color: colors.feedback.danger.fg, textAlign: 'center' },
        checking: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44 },
        checkingText: { fontSize: 13, color: colors.feedback.danger.fg, flexShrink: 1 },
        again: { minHeight: 44, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 12 },
        againText: { fontSize: 15, fontWeight: '800', color: colors.feedback.danger.fg, textDecorationLine: 'underline' },
    }));
    if (phase === null) return null;
    return (
        <View style={styles.wrap} testID={testID} accessibilityLiveRegion="polite">
            <Text style={styles.text} accessibilityRole="alert">{t(PAY_UNANSWERED_WORDS.line)}</Text>
            {phase === 'checking' ? (
                <View style={styles.checking} testID={`${testID}-checking`}>
                    <ActivityIndicator size="small" color={colors.feedback.danger.fg} />
                    <Text style={styles.checkingText}>{t(HOLD_WORDS.checking)}</Text>
                </View>
            ) : (
                <Pressable style={styles.again} onPress={onCheckAgain} accessibilityRole="button" testID={`${testID}-check-again`}>
                    <Text style={styles.againText}>{t(HOLD_WORDS.checkAgain)}</Text>
                </Pressable>
            )}
        </View>
    );
}
