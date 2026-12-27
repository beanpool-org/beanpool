/**
 * What this phone is, for the words its font can draw (utils/beans-words.ts has the rule): the language provider hands
 * `thisPhone()` to the words layer, and a line written outside it asks `withGlyphsThisPhoneHas`.
 */
import * as ReactNative from 'react-native';
import { BEANS_SIGN } from '@beanpool/core';
import { BEANS_EMOJI_API, lacksBeans, withoutBeansSign, type PhoneFont } from './beans-words';

export { BEANS_EMOJI_API };

/** This phone's system and Android version; none known (a test's stand-in without them): nothing is taken out. */
export function thisPhone(): PhoneFont {
    try {
        return { os: ReactNative.Platform.OS, api: Number(ReactNative.Platform.Version) };
    } catch {
        return { os: '', api: NaN };
    }
}

export function withGlyphsThisPhoneHas(words: string, phone: PhoneFont = thisPhone()): string {
    if (!lacksBeans(phone) || !words.includes(BEANS_SIGN)) return words;
    return withoutBeansSign(words);
}
