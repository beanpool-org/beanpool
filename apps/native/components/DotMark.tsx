/**
 * A coloured dot drawn as text: "●" (U+25CF), a shape every system font has. It stands where the phone showed 🟢 🟠 🟡 as a
 * colour mark. Those three are Unicode 12 (2019), and Android 8's emoji font has none of them: it drew an empty box, so the
 * New Post toggles read "▯ Offer" and "▯ Need" (phone walk, 6 Dec 2026, Old_Phone_API_26). 🔴 and ✅ are older and stay.
 * utils/__tests__/old-android-emoji.test.ts keeps the newer shapes out of the phone's code and words.
 *
 * Text, not a View: it sits inside a label's <Text>, so it wraps and scales with the words (adjustsFontSizeToFit too).
 * With no colour it takes the label's own (white on a chosen toggle).
 */
import React from 'react';
import { Text } from 'react-native';
import { DOT } from '../utils/dot-mark';

export { DOT };

export function DotMark({ color }: { color?: string }) {
    return <Text style={color ? { color } : undefined}>{DOT}</Text>;
}
