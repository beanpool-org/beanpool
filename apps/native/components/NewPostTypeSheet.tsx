/**
 * Step one of New Post (app/new-listing.tsx): Offer / Need / Community Poll / Event, and 📖 Local knowledge where Learn is live
 * (slice K4: its choice opens Learn's form, a screen of its own, app/learn/new.tsx).
 *
 * Every + in the app opens that one screen, which draws this as its own content (components/ScreenSheet.tsx), not as a second
 * window: there is no hand-over from a window to a screen to go wrong on a slow phone (A29 of the 23 Dec sweep).
 *
 * All the choices and Cancel show at once, also at 320 dp with 1.3x text (A12). Where they would not, the lines under the names
 * give way, a step at a time: first Poll, Event and Local knowledge's, then Offer's and Need's. A line is shown whole or not at
 * all, and a screen reader hears it either way.
 *
 * A phone with no account, looking around (slice S12, utils/look-around.ts), has nothing to post with: the sheet says so
 * and offers **Join to post**, the door, where the key is made.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { t } from '@beanpool/core';
import { useStyles, type ThemeContextType } from '../app/ThemeContext';
import { composeOptionA11yLabel, composeOptions, type ComposePostType } from '../utils/compose-options';
import { useIdentity } from '../app/IdentityContext';
import { openLookDoor } from '../utils/look-door';
import { useLearnMode } from '../utils/use-learn-mode';
import { ScreenSheet } from './ScreenSheet';

export function NewPostChooser({ onPick, onClose }: {
    onPick: (type: ComposePostType) => void;
    /** Cancel, a tap outside, Back, or Join to post: nothing was chosen. */
    onClose: () => void;
}) {
    const styles = useStyles(makeStyles);
    const { identity } = useIdentity();
    /** How many steps of lines have given way: 0 none, 1 those of the other kinds, 2 Offer's and Need's too. */
    const [trim, setTrim] = useState(0);
    const room = useRef(0);
    const needs = useRef(0);
    const frame = useRef<number | null>(null);
    const stop = () => { if (frame.current !== null) cancelAnimationFrame(frame.current); };
    // The room and what it must hold are told by separate events, in either order, and the room shrinks with the list: they
    // are compared a frame on, when both are of the same drawing, so a line never gives way that didn't have to.
    const fit = () => {
        stop();
        frame.current = requestAnimationFrame(() => {
            if (room.current > 0 && needs.current > room.current + 1) setTrim((n) => Math.min(2, n + 1));
        });
    };
    useEffect(() => stop, []);

    return (
        <ScreenSheet onClose={onClose} closeLabel={t('Close create post sheet')} testID="new-post-type-sheet">
            <Text style={styles.actionSheetTitle} accessibilityRole="header">{t('New Post')}</Text>
            {!identity && <Text style={styles.actionSheetSubtitle}>{t("You're looking around as a visitor. Nothing is saved until you join.")}</Text>}
            <ScrollView
                style={styles.actionSheetChoices}
                bounces={false}
                testID="new-post-type-choices"
                onLayout={(e) => { room.current = e.nativeEvent.layout.height; fit(); }}
                onContentSizeChange={(_w, h) => { needs.current = h; fit(); }}
            >
                {!identity && (
                    <Pressable
                        style={styles.joinToPost}
                        accessibilityRole="button"
                        onPress={() => {
                            onClose();
                            openLookDoor();
                        }}
                        testID="new-post-join"
                    >
                        <Text style={styles.joinToPostText}>{t('Join to post')}</Text>
                    </Pressable>
                )}
                {identity && <ChoiceRows pick={onPick} trim={trim} />}
            </ScrollView>

            <Pressable
                style={styles.actionSheetCancel}
                accessibilityRole="button"
                accessibilityLabel={t('Cancel')}
                onPress={onClose}
            >
                <Text style={styles.actionSheetCancelText}>{t('Cancel')}</Text>
            </Pressable>
        </ScreenSheet>
    );
}

/**
 * The choices, in their order: the four kinds, and 📖 Local knowledge after them where Learn is live here (slice K4). Drawn
 * inside the sheet, so the community's switches are read only while it is open, never by a screen that merely holds it.
 */
function ChoiceRows({ pick, trim }: { pick: (type: ComposePostType) => void; trim: number }) {
    // Its own read of the style table (not one handed down), so the contrast check can follow every colour here.
    const styles = useStyles(makeStyles);
    const options = composeOptions({ learn: useLearnMode() === 'live' });
    const lineShown = (id: ComposePostType) => trim === 0 || (trim === 1 && (id === 'offer' || id === 'need'));
    return (
        <>
            {options.map((option, i) => (
                <Pressable
                    key={option.id}
                    style={[styles.actionSheetOption, i === options.length - 1 && { borderBottomWidth: 0 }]}
                    accessibilityRole="button"
                    accessibilityLabel={composeOptionA11yLabel(option)}
                    onPress={() => pick(option.id)}
                >
                    <Text style={styles.actionSheetEmoji}>{option.emoji}</Text>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.actionSheetOptionTitle}>{t(option.title)}</Text>
                        {lineShown(option.id) && <Text style={styles.actionSheetOptionDesc}>{t(option.description)}</Text>}
                    </View>
                </Pressable>
            ))}
        </>
    );
}

const makeStyles = ({ colors }: ThemeContextType) => StyleSheet.create({
    /** The choices take what is left between the heading and Cancel; they scroll only when even the names don't fit. */
    actionSheetChoices: {
        flexGrow: 0,
        flexShrink: 1,
    },
    actionSheetTitle: {
        fontSize: 18,
        fontWeight: '800',
        color: colors.text.body,
        marginBottom: 4,
    },
    actionSheetSubtitle: {
        fontSize: 13,
        color: colors.text.secondary,
        marginBottom: 8,
    },
    actionSheetOption: {
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 48,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: colors.border.default,
        gap: 14,
    },
    actionSheetEmoji: {
        fontSize: 24,
    },
    actionSheetOptionTitle: {
        fontSize: 16,
        fontWeight: '700',
        color: colors.text.body,
    },
    actionSheetOptionDesc: {
        fontSize: 12,
        color: colors.text.secondary,
        marginTop: 2,
    },
    joinToPost: {
        minHeight: 48,
        backgroundColor: colors.brand.fill,
        borderRadius: 12,
        paddingVertical: 12,
        paddingHorizontal: 16,
        alignItems: 'center',
        justifyContent: 'center',
    },
    joinToPostText: {
        color: colors.text.inverse,
        fontSize: 16,
        fontWeight: '800',
        textAlign: 'center',
    },
    actionSheetCancel: {
        marginTop: 12,
        minHeight: 48,
        backgroundColor: colors.surface.subtle,
        borderRadius: 12,
        paddingVertical: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    actionSheetCancelText: {
        fontSize: 15,
        fontWeight: '700',
        color: colors.text.body,
    },
});
