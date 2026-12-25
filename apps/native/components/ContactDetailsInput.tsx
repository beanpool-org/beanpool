import React, { useState } from 'react';
import { TextInput, useWindowDimensions, type TextInputProps } from 'react-native';
import { t } from '@beanpool/core';
import { wordsThatFit } from '../utils/words-that-fit';

/** The editor's box (settings.tsx styles.input): 16 sp text, 14 dp padding each side and a 1 dp border. */
const CONTACT_FONT_SP = 16;
const CONTACT_BOX_CHROME_DP = 14 * 2 + 1 * 2;

/** The Contact details placeholder, longest first: the first that fits the box's one line is drawn (utils/words-that-fit.ts). */
export function contactPlaceholder(boxWidthDp: number, fontScale: number): string {
    return wordsThatFit([t('Phone, email, or WhatsApp'), t('Phone or email')], Math.max(0, boxWidthDp - CONTACT_BOX_CHROME_DP), CONTACT_FONT_SP, fontScale);
}

/**
 * The profile editor's Contact details box, its placeholder in words that fit (walk of 26 Dec 2026, "Also seen" 4: at
 * 320 dp and 1.3× text it read "Phone, email, or WhatsA"; Android cuts a one-line placeholder, never wraps it). The box's
 * own width, measured as it is laid out, decides; until then the short words.
 */
export function ContactDetailsInput(props: Omit<TextInputProps, 'placeholder' | 'onLayout'>) {
    const { fontScale } = useWindowDimensions();
    const [width, setWidth] = useState(0);
    return (
        <TextInput
            {...props}
            onLayout={(e) => { const w = Math.floor(e.nativeEvent.layout.width); setWidth((prev) => (prev === w ? prev : w)); }}
            placeholder={contactPlaceholder(width, fontScale)}
        />
    );
}
