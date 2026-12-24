import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { t } from '@beanpool/core';
import { useStyles } from '../app/ThemeContext';

/**
 * A read that failed, said as one (B4 of the 23 Dec sweep): never an empty list, a "Nothing here yet" or a pool of 0. The
 * screen keeps what it already had under it; "Try again" asks again. The web's twin is apps/pwa/src/components/ReadFailed.tsx,
 * with the same words.
 */
export function ReadFailed({ onRetry, message, testID = 'read-failed' }: { onRetry: () => void; message?: string; testID?: string }) {
    const styles = useStyles(({ colors }) => StyleSheet.create({
        wrap: { borderRadius: 12, borderWidth: 1, borderColor: colors.feedback.danger.border, backgroundColor: colors.feedback.danger.bg, padding: 12, gap: 6, marginBottom: 12 },
        text: { fontSize: 14, lineHeight: 20, color: colors.feedback.danger.fg },
        retry: { minHeight: 48, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 4 },
        retryText: { fontSize: 15, fontWeight: '800', color: colors.feedback.danger.fg },
    }));
    return (
        <View style={styles.wrap} testID={testID}>
            <Text style={styles.text} accessibilityRole="alert">{message ?? t("Couldn't reach your community. Check your connection and try again.")}</Text>
            <Pressable style={styles.retry} onPress={onRetry} accessibilityRole="button">
                <Text style={styles.retryText}>{t('Try again')}</Text>
            </Pressable>
        </View>
    );
}
