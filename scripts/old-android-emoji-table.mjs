#!/usr/bin/env node
/**
 * Makes apps/native/utils/__tests__/old-android-emoji-table.json: every picture Android 8 cannot draw.
 *
 * Source: Unicode's emoji-test.txt (https://unicode.org/Public/emoji/latest/emoji-test.txt), which gives each picture the
 * Emoji version that added it. Android 8.0 and 8.1 ship an Emoji 5.0 font, so "newer" is Emoji 11.0 and later (there is no
 * 6 to 10). Run it again when Unicode publishes a new version:
 *
 *   curl -o /some/new/folder/emoji-test.txt https://unicode.org/Public/emoji/latest/emoji-test.txt
 *   node scripts/old-android-emoji-table.mjs /some/new/folder/emoji-test.txt
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { newerPictures } from '../apps/native/utils/__tests__/old-android-emoji-match.ts';

const ANDROID_8_EMOJI = 5;
const URL = 'https://unicode.org/Public/emoji/latest/emoji-test.txt';

const input = process.argv[2];
if (!input) { console.error('usage: node scripts/old-android-emoji-table.mjs <path to emoji-test.txt>'); process.exit(2); }
const text = readFileSync(input, 'utf8');
const version = text.match(/^# Version: (\S+)/m)?.[1];
const dated = text.match(/^# Date: (\d{4}-\d{2}-\d{2})/m)?.[1];
if (!version || !dated) { console.error('that is not an emoji-test.txt: no version or date line'); process.exit(2); }

/** Each picture as written (U+FE0F taken out) with the first version that has it. */
const added = new Map();
for (const line of text.split('\n')) {
    const m = line.match(/^([0-9A-F ]+?)\s*;\s*[a-z-]+\s*#\s*\S+\s+E(\d+\.\d+)/);
    if (!m) continue;
    const picture = String.fromCodePoint(...m[1].split(/\s+/).map((h) => parseInt(h, 16))).replace(/\uFE0F/g, '');
    added.set(picture, Math.min(Number(m[2]), added.get(picture) ?? Infinity));
}
const newer = [...added].filter(([, v]) => v > ANDROID_8_EMOJI).map(([p]) => p);
const singles = new Set(newer.filter((p) => [...p].length === 1));

const ranges = [];
for (const code of [...singles].map((p) => p.codePointAt(0)).sort((a, b) => a - b)) {
    const last = ranges[ranges.length - 1];
    if (last && code === last[1] + 1) last[1] = code;
    else ranges.push([code, code]);
}
// A joined picture that holds a newer single one is caught by that; the rest are listed, without their skin tones.
const joined = newer
    .filter((p) => [...p].length > 1 && !/[\u{1F3FB}-\u{1F3FF}]/u.test(p) && ![...p].some((c) => singles.has(c)))
    .sort();

const table = { source: { url: URL, version, dated }, ranges, joined };

const missed = newer.filter((p) => newerPictures(table, p).length === 0);
const wrong = [...added].filter(([p, v]) => v <= ANDROID_8_EMOJI && newerPictures(table, p).length > 0).map(([p]) => p);
if (missed.length || wrong.length) {
    console.error(`the matcher disagrees with the list. Newer but passed: ${missed.slice(0, 20).join(' ')}. Older but caught: ${wrong.slice(0, 20).join(' ')}.`);
    process.exit(1);
}

const out = fileURLToPath(new globalThis.URL('../apps/native/utils/__tests__/old-android-emoji-table.json', import.meta.url));
writeFileSync(out, `{\n"source": ${JSON.stringify(table.source)},\n"ranges": ${JSON.stringify(ranges)},\n"joined": ${JSON.stringify(joined)}\n}\n`);
console.log(`Emoji ${version} (${dated}): ${newer.length} newer pictures and all ${added.size - newer.length} older ones checked; ${ranges.length} ranges, ${joined.length} joined.`);
