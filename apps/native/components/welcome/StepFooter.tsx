/**
 * The join steps' main button, kept on screen (Damo, 9 Nov: "the counter-intuitive 'Next' button and the following 'Let's
 * Begin!' buttons being right on the bottom of the screen and forcing me to scroll down before I can even see them").
 *
 * Drawn under the step's scroll view, not at the end of it: the step's words scroll above it, and the button stays put above
 * the system bar at rest and above the keyboard while typing (a KeyboardStickyView, as app/group-post.tsx's footer). The
 * screen is never a Modal, so the root layout's KeyboardProvider serves it (never a KeyboardProvider inside a Modal).
 *
 * Opaque on surface.chrome, never surface.page: the doodle pattern turns the page token see-through.
 *
 * Its measured height goes back to the step through `onHeight`, so a KeyboardAwareScrollView above it keeps the field being
 * typed in clear of the keyboard AND this footer (its bottomOffset): the part of it that stands above the keyboard, which on
 * Android leaves out the navigation bar's padding (behind the keyboard while it is up, see below).
 */
import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../app/ThemeContext';

export function StepFooter({ children, onHeight, testID }: { children: React.ReactNode; onHeight?: (height: number) => void; testID?: string }) {
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    return (
        // The keyboard's height counts the strip at the bottom on both platforms: iOS's with the home indicator, Android's with
        // the navigation bar (react-native-keyboard-controller measures from the window's bottom when the app is drawn edge to
        // edge). At rest that strip is under the footer (iOS: the screen's SafeAreaView; Android: the footer's own padding), so
        // the footer rises by the keyboard less the strip and its button sits on the keyboard. Rising by the whole keyboard left
        // the navigation bar's padding above the keyboard on Android, a 60 dp band that hid both join fields at 320 dp
        // (phone walk, 6 Dec 2026, Android 8).
        <KeyboardStickyView offset={{ opened: insets.bottom }} onLayout={(e) => onHeight?.(e.nativeEvent.layout.height - (Platform.OS === 'android' ? insets.bottom : 0))}>
            <View
                testID={testID}
                style={[
                    styles.footer,
                    {
                        // Opaque: the step's words scroll under it. surface.page turns 'transparent' when the doodle pattern is
                        // on (app/ThemeContext.tsx); chrome is the pattern's ground then, as the tab strip's.
                        backgroundColor: colors.surface.chrome,
                        borderTopColor: colors.border.default,
                        // The screen's SafeAreaView pads iOS only: on an Android phone drawn edge to edge the footer stays above
                        // its navigation bar. Zero where the bar isn't drawn over.
                        paddingBottom: 12 + (Platform.OS === 'android' ? insets.bottom : 0),
                    },
                ]}
            >
                <View style={styles.inner}>{children}</View>
            </View>
        </KeyboardStickyView>
    );
}

const styles = StyleSheet.create({
    footer: { paddingTop: 12, paddingHorizontal: 24, borderTopWidth: StyleSheet.hairlineWidth },
    // A tablet's width: the button keeps a phone's reach and reads as one button, centred.
    inner: { width: '100%', maxWidth: 560, alignSelf: 'center' },
});
