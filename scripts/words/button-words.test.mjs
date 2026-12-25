// button-words.test.mjs — a sentence that tells a member to press a button names it as THAT app draws it.
// The deciding review of #3472 (the six East Asian drafts, Dec 2026) found three: ja and vi web sentences said
// "Try 'Drop a pin'" with the phone's word for the button, and four ja core money sentences said press 「確定」, the
// phone's Confirm, while the web's Confirm read 確認. A sentence in core is read on both apps, so the button it names
// must read the same on both. One row per sentence and the button it names; every language with both translated.
// Run by words.test.mjs (the "words" check of test-all.sh).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIRS = { core: 'packages/beanpool-core/words', phone: 'apps/native/words', web: 'apps/pwa/words' };
const read = (dir, lang) => {
    const file = path.join(ROOT, dir, `${lang}.json`);
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
};
/** What an app shows for an English key: core's value when core has one (core loads last), else the app's own. */
const shown = (cats, app, key) => (typeof cats.core[key] === 'string' ? cats.core[key] : cats[app][key]);
/** A button's words without what the app draws around them (a leading emoji, a trailing arrow). */
const bare = (text) => String(text).replace(/^[^\p{L}\p{N}]+/u, '').replace(/[\s›→»>]+$/u, '').trim();

/** [the sentence's English, the English of the button it names] */
const ROWS = [
    ["Could not get your location. Try 'Drop a pin' instead.", 'Drop a pin'],
    ['Your community’s server didn’t answer, so you may have paid {seller} already. Press Confirm again to find out: it is never paid twice.', 'Confirm'],
    ['Your community’s server didn’t answer, so {stall} may have paid {seller} already. Press Confirm again to find out: it is never paid twice.', 'Confirm'],
    // A friend's removal whose answer was lost (core lost-answer-words.ts): both apps' confirm button is Remove (the phone's
    // friend-remove-ask.ts, the web's People list), drafted in all 24 languages by the words-2612-apps round (26 Dec 2026).
    ['Your community’s server didn’t answer, so they may have been removed from your friends. Remove them again to find out.', 'Remove'],
];

const LANGS = fs.readdirSync(path.join(ROOT, DIRS.core))
    .filter((f) => /^[A-Za-z-]+\.json$/.test(f) && f !== 'en.json')
    .map((f) => f.slice(0, -5));

test('a sentence naming a button uses the word that app shows on the button (the deciding review of #3472)', () => {
    const misses = [];
    let checked = 0;
    for (const lang of LANGS) {
        const cats = { core: read(DIRS.core, lang), phone: read(DIRS.phone, lang), web: read(DIRS.web, lang) };
        for (const app of ['phone', 'web']) {
            for (const [sentenceKey, buttonKey] of ROWS) {
                const sentence = shown(cats, app, sentenceKey);
                const button = shown(cats, app, buttonKey);
                if (typeof sentence !== 'string' || typeof button !== 'string') continue; // not translated: English on both
                checked++;
                if (!sentence.includes(bare(button))) misses.push(`${lang} ${app}: "${buttonKey}" is ${bare(button)} there, but "${sentenceKey.slice(0, 50)}…" says ${sentence}`);
            }
        }
    }
    assert.ok(checked >= 6, `the table reached only ${checked} sentence(s): a row's English no longer matches its catalog key`);
    assert.deepEqual(misses, []);
});
