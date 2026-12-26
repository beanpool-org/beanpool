// no-letter-b.test.mjs — Beans are never written as a letter (sweep T2, bundle B8 of 23 Dec 2026). Run by words.test.mjs
// (test-all.sh's "words" check).
//
// A "B" standing alone or right after a figure ("0B", "{n} B", "(B)", t('B')) reads as nothing, and a screen reader says
// "B" beside every price. Held for every t()/tn()/word()/wordn() sentence of every package, and for every translation in
// their catalogs, since a translation can keep the letter after its English has lost it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PACKAGES, ROOT, extractRepo } from './words.mjs';

/** A "B" on its own, a placeholder counting as a figure ("{n}B"). Not the B of "KB" or "BeanPool". */
const LETTER_B = /(?<![\p{L}_])B(?![\p{L}\p{N}_])/u;
/** In a translation only where it stands for money ("0 B", "(B)", "B"): a language has its own "Plan B" and German "z. B.". */
const MONEY_B = /(?:\d\s?|\(\s?)B(?![\p{L}\p{N}_])|^B$/u;
const figures = (text) => text.replace(/\{[A-Za-z_0-9]+\}/g, '0');

test('no sentence any package writes says Beans as "B"', () => {
    const bad = [];
    for (const pkg of extractRepo()) {
        for (const call of pkg.calls) {
            for (const text of [call.text, call.other]) {
                if (typeof text === 'string' && LETTER_B.test(figures(text))) bad.push(`${pkg.name}: ${text}`);
            }
        }
    }
    assert.deepEqual([...new Set(bad)], [], 'write "{n} Beans" with tn() (the apps\' beansAmount), never the letter');
});

test('no translation says Beans as "B"', () => {
    const bad = [];
    for (const dir of new Set(PACKAGES.map((p) => p.words).filter(Boolean))) {
        for (const file of fs.readdirSync(path.join(ROOT, dir))) {
            if (!file.endsWith('.json') || file === 'en.sources.json') continue;
            const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, dir, file), 'utf8'));
            for (const [key, value] of Object.entries(catalog)) {
                if (key.startsWith('_')) continue;
                const forms = typeof value === 'string' ? [value] : Object.values(value);
                if (forms.some((form) => MONEY_B.test(figures(form)))) bad.push(`${dir}/${file}: ${key.slice(0, 60)}`);
            }
        }
    }
    assert.deepEqual(bad, []);
});
