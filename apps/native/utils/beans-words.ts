/**
 * The Beans sign (🫘) on a phone that cannot draw it. The app carries no emoji font of its own, so a picture newer than the
 * phone's Android is an empty box. Pictures in the app are chosen so Android 8 draws them
 * (utils/__tests__/old-android-emoji.test.ts holds that), with one exception: the sign is in hundreds of sentences in 25
 * languages (walk-s6, 23 Nov 2026: on Android 8 "🫘 Thank Ben" began with a box). It is Emoji 14 (2021), drawn from
 * Android 13 (API 33). Before that, the words layer writes it out here: beside a number it is the language's word for
 * Beans ("40 Beans"); anywhere else it is decoration and the words are the same without it.
 *
 * No `react-native` in this file: plain utils (utils/enterprise-season.ts) import it. The phone's version is handed in once
 * by components/LanguageProvider.tsx; until then, and in a test that hands in none, the sign is left as it is.
 */
import { BEANS_SIGN, PER_ITEM_WORDS, setSentenceAdapter, t } from '@beanpool/core';

/** The first Android that draws 🫘. */
export const BEANS_EMOJI_API = 33;

export interface PhoneFont { os: string; api: number }

let phoneFont: PhoneFont = { os: '', api: NaN };

export function lacksBeans(phone: PhoneFont): boolean {
    return phone.os === 'android' && phone.api < BEANS_EMOJI_API;
}

/** Words with the sign taken out and the space it leaves closed up. */
export function withoutBeansSign(words: string): string {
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
    phone: PhoneFont = phoneFont,
): string {
    if (!sentence.includes(BEANS_SIGN) || !lacksBeans(phone) || DRAWN_AS_A_PICTURE.has(english)) return sentence;
    const beans = word('Beans');
    const written = sentence
        .replace(AFTER_A_FIGURE, (_, figure: string) => `${figure} ${beans}`)
        .replace(BEFORE_A_FIGURE, (_, figure: string) => `${figure} ${beans}`)
        .replace(ALONE_IN_BRACKETS, (_, open: string, close: string) => `${open}${beans}${close}`);
    return written.includes(BEANS_SIGN) ? withoutBeansSign(written) : written;
}

/** The unit beside an amount written outside a sentence: the sign, or the word for Beans where the sign would be a box. */
export function beansSign(phone: PhoneFont = phoneFont): string {
    return lacksBeans(phone) ? t('Beans') : BEANS_SIGN;
}

/** A figure with the sign ahead of it ("🫘 40"); where the sign is a box, the word follows the figure ("40 Beans"). */
export function beansBeforeFigure(figure: string, phone: PhoneFont = phoneFont): string {
    return lacksBeans(phone) ? t('{n} Beans', { n: figure }) : `${BEANS_SIGN} ${figure}`;
}

/** Take this phone's font into account from now on, in `beansSign` and in every sentence the words layer writes. */
export function drawWordsThisPhoneCan(phone: PhoneFont): void {
    phoneFont = phone;
    setSentenceAdapter((sentence, english, word) => sentenceThisPhoneDraws(sentence, english, word));
}
