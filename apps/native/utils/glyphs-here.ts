/**
 * The words this phone can draw. It carries no emoji font of its own, so a picture newer than the phone's Android is an
 * empty box. Pictures in the app are chosen so Android 8 draws them (utils/__tests__/old-android-emoji.test.ts holds that),
 * with one exception: 🫘, the Beans sign, is in hundreds of sentences in 25 languages (walk-s6, 23 Nov 2026: on Android 8
 * "🫘 Thank Ben" began with a box). It is Emoji 14 (2021), drawn from Android 13 (API 33). Before that, the words layer
 * writes it out here: beside a number it is the language's word for Beans ("40 Beans"); anywhere else it is decoration and
 * the words are the same without it.
 */
import * as ReactNative from 'react-native';
import { BEANS_SIGN, PER_ITEM_WORDS, setSentenceAdapter, t } from '@beanpool/core';

/** The first Android that draws 🫘. */
export const BEANS_EMOJI_API = 33;

export interface PhoneFont { os: string; api: number }

/** This phone's system and Android version; none known (a test's stand-in without them): nothing is changed. */
function thisPhone(): PhoneFont {
    try {
        return { os: ReactNative.Platform.OS, api: Number(ReactNative.Platform.Version) };
    } catch {
        return { os: '', api: NaN };
    }
}

function lacksBeans(phone: PhoneFont): boolean {
    return phone.os === 'android' && phone.api < BEANS_EMOJI_API;
}

export function withGlyphsThisPhoneHas(words: string, phone: PhoneFont = thisPhone()): string {
    if (!lacksBeans(phone) || !words.includes(BEANS_SIGN)) return words;
    return words.split(BEANS_SIGN).join('').replace(/([(（])\s+/g, '$1').replace(/\s+([)）])/g, '$1').replace(/\s{2,}/g, ' ').trim();
}

/** The `{name}`s that stand for a number of Beans in a sentence with the sign. */
const FIGURE = '\\{(?:n|amount|price|balance|credit|goal|raised)\\}';
const AFTER_A_FIGURE = new RegExp(`(${FIGURE})\\s*${BEANS_SIGN}`, 'g');
const BEFORE_A_FIGURE = new RegExp(`${BEANS_SIGN}\\s*(${FIGURE})`, 'g');
const ALONE_IN_BRACKETS = new RegExp(`([(（])\\s*${BEANS_SIGN}\\s*([)）])`, 'g');

/** Sentences a screen draws with the Beans picture where the sign stands (components/BeansText.tsx): left as they are. */
const DRAWN_AS_A_PICTURE: ReadonlySet<string> = new Set(
    [PER_ITEM_WORDS.eachShort, PER_ITEM_WORDS.orAllForShort, PER_ITEM_WORDS.allShort].flatMap((w) => [w.one, w.other]),
);

/** One sentence as this phone can draw it, before its values go in: what the words layer asks of every `t` and `tn`. */
export function sentenceThisPhoneDraws(
    sentence: string,
    english: string,
    word: (source: string) => string,
    phone: PhoneFont = thisPhone(),
): string {
    if (!sentence.includes(BEANS_SIGN) || !lacksBeans(phone) || DRAWN_AS_A_PICTURE.has(english)) return sentence;
    const beans = word('Beans');
    const written = sentence
        .replace(AFTER_A_FIGURE, (_, figure: string) => `${figure} ${beans}`)
        .replace(BEFORE_A_FIGURE, (_, figure: string) => `${figure} ${beans}`)
        .replace(ALONE_IN_BRACKETS, (_, open: string, close: string) => `${open}${beans}${close}`);
    return withGlyphsThisPhoneHas(written, phone);
}

/** The unit beside an amount written outside a sentence: the sign, or the word for Beans where the sign would be a box. */
export function beansSign(phone: PhoneFont = thisPhone()): string {
    return lacksBeans(phone) ? t('Beans') : BEANS_SIGN;
}

/** Hand the words layer this phone's rule. Called once, where the phone's catalogs are (utils/words-catalogs.ts). */
export function drawWordsThisPhoneCan(): void {
    setSentenceAdapter((sentence, english, word) => sentenceThisPhoneDraws(sentence, english, word));
}
