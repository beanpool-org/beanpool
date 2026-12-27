/**
 * A sheet drawn inside its screen, not in a window of its own (DESIGN-market-small-screens-2612 A13). A React Native `Modal` is
 * an Android Dialog with its own window, which React Native gives a light navigation bar on Android 8 and 9: a white strip
 * under a dark sheet. A view in the screen keeps the activity's window, whose bar ThemeContext paints in the look's colour
 * (modules/nav-bar-colour). It also leaves nothing to present, so one step of a screen can follow another with no hand-over.
 *
 * It covers the screen that draws it, so use it on a screen that fills the window (app/new-listing.tsx), never inside a tab.
 * Back closes it (the newest listener is asked first), as a tap outside does.
 */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStyles, type ThemeContextType } from '../app/ThemeContext';
import { useInScreenBack } from '../utils/use-in-screen-back';
import { SHEET_FOOTER_GAP, SHEET_TOP_GAP } from '../utils/bottom-sheet-layout';

export function ScreenSheet({ onClose, closeLabel, testID, children }: {
    onClose: () => void;
    /** What the tap outside is called by a screen reader. */
    closeLabel: string;
    testID?: string;
    children: React.ReactNode;
}) {
    const styles = useStyles(makeStyles);
    const insets = useSafeAreaInsets();
    useInScreenBack(onClose);
    // `accessibilityViewIsModal` on the cover, not the sheet: VoiceOver ignores the siblings of the view it is set on, so the
    // screen behind is out of its reach and the tap outside (the sheet's sibling) is not.
    return (
        <View style={[styles.cover, { paddingTop: insets.top + SHEET_TOP_GAP }]} accessibilityViewIsModal>
            <Pressable style={styles.backdrop} accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} />
            <View style={[styles.sheet, { paddingBottom: Math.max(20, insets.bottom + SHEET_FOOTER_GAP) }]} testID={testID}>
                {children}
            </View>
        </View>
    );
}

const makeStyles = ({ colors }: ThemeContextType) => StyleSheet.create({
    cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 600, elevation: 24, justifyContent: 'flex-end' },
    backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0, 0, 0, 0.5)' },
    sheet: {
        backgroundColor: colors.surface.card,
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        paddingHorizontal: 20,
        paddingTop: 16,
        // Never taller than the cover leaves it: what scrolls inside gives way.
        flexShrink: 1,
    },
});
