import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { t } from '@beanpool/core';

/**
 * The dimmed page behind a sheet or a dialog: a tap on it closes.
 *
 * It goes BESIDE the sheet, first inside the dimmed View, never around it. A Pressable is one element to VoiceOver, whatever
 * is inside: with the sheet inside it, an iPhone read the whole sheet as one Close button and nothing in it could be reached
 * (the Profile Photo sheet, walk of 28 Dec 2026). The sheet itself is a View for the same reason: beside the backdrop, a tap
 * on it does not reach the backdrop, so it needs no press of its own to stop one. utils/__tests__/sheets-not-one-button.test.ts
 * holds every sheet to this.
 */
export function SheetBackdrop({ onPress, label }: {
    onPress: () => void;
    /** What a screen reader calls it: "Close" unless given. */
    label?: string;
}) {
    return <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={label ?? t('Close')} onPress={onPress} />;
}
