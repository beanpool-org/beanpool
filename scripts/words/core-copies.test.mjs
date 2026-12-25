// core-copies.test.mjs — a sentence core carries shows what both apps already showed for it, so adding it to core changes no screen.
// Core's catalog loads last on the phone and the web (packages/beanpool-core/src/words.ts), so once core has a key, every t() of
// that key on both apps shows core's value. The deciding review of #3480 (26 Dec 2026) found core's new "Check again" drafted
// afresh in 9 languages: it replaced the button both apps had shown on 7 screens, and left guide pages and the phone's claim line
// naming a word the button no longer showed. No check caught it. So: wherever the phone's and the web's catalogs agree on a key,
// core either lacks it or has that same value, in every language. The pairs that already differed when this check came are in
// core-copies-baseline.json, which may only shrink: a pair that agrees now must be taken out.
// Run by words.test.mjs (the "words" check of test-all.sh).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIRS = { core: 'packages/beanpool-core/words', phone: 'apps/native/words', web: 'apps/pwa/words' };
const BASELINE = path.join(ROOT, 'scripts/words/core-copies-baseline.json');
const read = (dir, lang) => {
    const file = path.join(ROOT, dir, `${lang}.json`);
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
};
/** A value as one string, a plural's forms in a fixed order, so two equal plurals compare equal. */
const same = (v) => (typeof v === 'string' ? v : JSON.stringify(Object.keys(v).sort().map((k) => [k, v[k]])));

const LANGS = fs.readdirSync(path.join(ROOT, DIRS.core))
    .filter((f) => /^[A-Za-z-]+\.json$/.test(f) && f !== 'en.json')
    .map((f) => f.slice(0, -5));

/** Every key whose core value differs from the value both apps agree on: { key: [lang, …] }. */
function coreDiffersFromBothApps() {
    const out = {};
    let shared = 0;
    for (const lang of LANGS) {
        const core = read(DIRS.core, lang);
        const phone = read(DIRS.phone, lang);
        const web = read(DIRS.web, lang);
        for (const [key, value] of Object.entries(core)) {
            if (key.startsWith('_') || !(key in phone) || !(key in web)) continue;
            if (same(phone[key]) !== same(web[key])) continue; // the apps disagree: core cannot match both
            shared++;
            if (same(value) !== same(phone[key])) (out[key] ??= []).push(lang);
        }
    }
    return { out, shared };
}

test('a key core shares with both apps shows the value both apps showed (the deciding review of #3480)', () => {
    const { out, shared } = coreDiffersFromBothApps();
    assert.ok(shared > 1000, `only ${shared} key(s) found in core and both apps: the catalogs moved, so this check reads nothing`);
    const known = JSON.parse(fs.readFileSync(BASELINE, 'utf8')).entries;
    const fresh = [];
    const fixed = [];
    for (const [key, langs] of Object.entries(out)) {
        for (const lang of langs) if (!(known[key] ?? []).includes(lang)) fresh.push(`${lang} "${key.slice(0, 60)}"`);
    }
    for (const [key, langs] of Object.entries(known)) {
        for (const lang of langs) if (!(out[key] ?? []).includes(lang)) fixed.push(`${lang} "${key.slice(0, 60)}"`);
    }
    assert.deepEqual(fresh, [], 'core has a value the phone and the web did not show: copy the apps\' value into core, or change both apps\' copies (and every guide page and sentence naming it) and say so in the PR');
    assert.deepEqual(fixed, [], 'these now agree: take them out of scripts/words/core-copies-baseline.json (it only shrinks)');
});
