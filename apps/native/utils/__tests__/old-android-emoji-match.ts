/**
 * Whether Android 8 can draw the pictures in a piece of text. One matcher, used by old-android-emoji.test.ts and by the
 * script that makes its table (scripts/old-android-emoji-table.mjs), which checks it against every line of Unicode's list.
 */

export interface NewerThanAndroid8 {
    /** Where the table came from. */
    source: { url: string; version: string; dated: string };
    /** Code points that are a picture of their own added after Emoji 5.0, as inclusive [from, to] ranges. */
    ranges: [number, number][];
    /** Pictures made by joining older ones (🧑‍🌾) added after Emoji 5.0; U+FE0F and skin tones taken out. */
    joined: string[];
}

const TONE = /[\u{1F3FB}-\u{1F3FF}]/gu;
/** A skin tone on a picture that could not take one before: handshakes, couples, wrestlers, dancers. */
const NEWER_TONE = /[\u{1F91D}\u{1F46B}-\u{1F46D}\u{1F46F}\u{1F93C}\u{1F48F}\u{1F491}][\u{1F3FB}-\u{1F3FF}]|[\u{1F468}\u{1F469}\u{1F9D1}][\u{1F3FB}-\u{1F3FF}]\u200D[\u{2764}\u{1F91D}\u{1F430}]/gu;

/** The pictures in `text` that Android 8's font does not have, in the order met; empty when it draws them all. */
export function newerPictures(table: NewerThanAndroid8, text: string): string[] {
    const plain = text.replace(/\uFE0F/g, '');
    const found: string[] = [];
    for (const char of plain) {
        const code = char.codePointAt(0)!;
        if (code > 0x2000 && table.ranges.some(([from, to]) => code >= from && code <= to)) found.push(char);
    }
    const untoned = plain.replace(TONE, '');
    for (const picture of table.joined) if (untoned.includes(picture)) found.push(picture);
    found.push(...(plain.match(NEWER_TONE) ?? []));
    return found;
}
