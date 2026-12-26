import React from 'react';
import { Pressable, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../app/ThemeContext';
import { fabBottomDp } from '../utils/fab-band';
import { isSmallScreen } from '../utils/small-screen';

/**
 * The one floating add button, on the Market, Home, Pulse and Commons (DESIGN-market-small-screens-2612 §3.4). On a small
 * screen, and where it has no words (Commons), it is a round "+" read out with `label`; from 360 up it keeps its words.
 * It always sits whole above Android's bar. Whether it steps aside is the screen's (utils/fab-band.ts). The Map's copy is in
 * the protected map file and is not this one.
 */
export function FloatingAddButton({ label, words, onPress, testID, color }: {
    /** What a screen reader says. */
    label: string;
    /** The words beside the "+" from 360 up; none: round at every width. */
    words?: string;
    onPress: () => void;
    testID: string;
    /** Its fill; the Needs orange unless the page has its own. */
    color?: string;
}) {
    const { colors } = useTheme();
    const { width, fontScale } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const small = isSmallScreen(width, fontScale);
    const round = small || !words;
    const size = small ? 48 : 60;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={onPress}
            testID={testID}
            style={[
                styles.fab,
                { bottom: fabBottomDp(insets.bottom), right: small ? 16 : 24, backgroundColor: color ?? colors.action.fab },
                round ? [styles.round, { width: size, height: size, borderRadius: size / 2 }] : styles.pill,
            ]}
        >
            <Text style={[styles.plus, { color: colors.text.inverse }]} allowFontScaling={!round}>+</Text>
            {!round && <Text style={[styles.words, { color: colors.text.inverse }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>{words}</Text>}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    fab: { position: 'absolute', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 6, elevation: 8, zIndex: 100 },
    round: {},
    pill: { paddingVertical: 14, paddingHorizontal: 20, borderRadius: 28, maxWidth: '70%', gap: 6 },
    plus: { fontSize: 22, lineHeight: 26, fontWeight: '500', includeFontPadding: false },
    words: { fontSize: 13, fontWeight: '800', letterSpacing: 0.5, flexShrink: 1 },
});
