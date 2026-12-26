// money-words.test.mjs — the retired money words cannot come back (scratch/fable-design/DESIGN-money-words-2612-fable.md §2.12,
// slice MW0). Run by words.test.mjs (test-all.sh's "words" check).
//
// One table test over every sentence a member reads: each t()/tn()/word()/wordn() call of the phone, the web app, core and
// the node (server + engine), read by the words tool's own reader. A retired word, symbol or form fails it. The sentences
// that already had one when this test came are listed in money-words-baseline.json, and that list only shrinks: a sentence
// not on it fails, a sentence on it that is gone or clean fails until it is taken out, and it may not hold anything main's
// copy lacks. The money-words slices (MW1–MW9) empty it.
//
// After rewording sentences, take the ones now clean off the list (this never adds):
//     MONEY_WORDS_SHRINK=1 node --test scripts/words/money-words.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, baselineAt, baselineBase, extractRepo } from './words.mjs';
import { countedBeansOneForm } from './counted-beans.test.mjs';

export const MONEY_WORDS_BASELINE = 'scripts/words/money-words-baseline.json';

/** A sentence without its placeholders, so a slot named {beans} or {funds} is no word a member reads. */
const read = (text) => text.replace(/\{[A-Za-z_0-9]+\}/g, ' ');
const says = (pattern) => (text) => pattern.test(read(text));

/** Each rule: the name in the list, what to write instead, and whether a sentence breaks it. */
export const RULES = [
    { name: 'credits', instead: 'Beans ("voice credits" in a vote is another thing)', breaks: says(/(?<!\bvoice )\bcredits\b/i) },
    { name: 'trust wallet', instead: 'held in trust', breaks: says(/\btrust wallet\b/i) },
    { name: 'trust hold', instead: 'held in trust', breaks: says(/\btrust hold\b/i) },
    { name: 'escrow', instead: 'held in trust', breaks: says(/escrow/i) },
    // A "B" standing alone, or right after a figure ("0B", "{n}B", "(B)", "B/h").
    { name: 'B as the unit', instead: '"{n} Beans"', breaks: (text) => /(?<![\p{L}_])B(?![\p{L}\p{N}_])/u.test(text.replace(/\{[A-Za-z_0-9]+\}/g, '0')) },
    { name: 'Ʀ', instead: 'Beans', breaks: says(/Ʀ/) },
    { name: 'bean emoji', instead: 'the word Beans', breaks: says(/\u{1FAD8}/u) },
    { name: 'Commons Pool', instead: 'the Commons', breaks: says(/\bcommons pool\b/i) },
    { name: 'transaction fee', instead: 'market fee', breaks: says(/\btransaction fee\b/i) },
    { name: 'community fee', instead: 'market fee', breaks: says(/\bcommunity fee\b/i) },
    { name: 'funds', instead: 'Beans, or "goes to the Commons"', breaks: says(/\bfunds\b/i) },
    { name: 'beans in lower case', instead: 'Beans', breaks: says(/(?<!\p{L})beans(?!\p{L})/u) },
    { name: 'tier', instead: 'level', breaks: says(/\btiers?\b/i) },
    { name: '1.5% typed in', instead: '"{rate}" from the rate the node charges (core marketFeeRate)', breaks: says(/(?<![\d.])1\.5\s?%/) },
    // counted-beans.test.mjs's own rule: t()/word() writing a figure straight before "Beans".
    { name: 'no form for one Bean', instead: 'tn() with "{n} Bean" (core beansAmount)', breaks: (text, call) => countedBeansOneForm({ ...call, text }) },
];

const AREAS = { phone: ['native'], web: ['pwa'], core: ['core'], node: ['server', 'engine'] };

/** The sentences of one call: its text, and a plural's other form. */
const sentences = (call) => [call.text, call.other].filter((s) => typeof s === 'string');

/** { rule: { area: [sentence, …] } }, sorted, only what breaks. */
export function moneyWordsBreaks(extracted = extractRepo()) {
    const out = {};
    for (const rule of RULES) {
        for (const [area, packages] of Object.entries(AREAS)) {
            const found = new Set();
            for (const pkg of extracted.filter((p) => packages.includes(p.name))) {
                for (const call of pkg.calls) {
                    // A plural call is one entry, its other form when that breaks: giving a listed sentence its form for
                    // one Bean writes no new retired word.
                    const broken = sentences(call).filter((text) => rule.breaks(text, call));
                    if (broken.length) found.add(broken.at(-1));
                }
            }
            if (found.size) (out[rule.name] ??= {})[area] = [...found].sort();
        }
    }
    return out;
}

/** "rule | area | sentence" for every entry of a list. */
const rows = (entries) => Object.entries(entries ?? {}).flatMap(([rule, areas]) =>
    Object.entries(areas).flatMap(([area, list]) => list.map((s) => `${rule} | ${area} | ${s}`)));
const minus = (a, b) => { const has = new Set(b); return a.filter((x) => !has.has(x)); };

const extracted = extractRepo();
const now = moneyWordsBreaks(extracted);
const file = path.join(ROOT, MONEY_WORDS_BASELINE);
const committed = () => JSON.parse(fs.readFileSync(file, 'utf8'));

if (process.env.MONEY_WORDS_SHRINK === '1') {
    const doc = committed();
    const still = new Set(rows(now));
    for (const [rule, areas] of Object.entries(doc.entries)) {
        for (const [area, list] of Object.entries(areas)) {
            areas[area] = list.filter((s) => still.has(`${rule} | ${area} | ${s}`));
            if (!areas[area].length) delete areas[area];
        }
        if (!Object.keys(areas).length) delete doc.entries[rule];
    }
    fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
}

test('each rule, case by case: what is retired and what is not', () => {
    const breaking = (text, fn = 't') => RULES.filter((r) => r.breaks(text, { fn, text })).map((r) => r.name);
    const table = [
        ['You have 15 credits', ['credits']],
        ['Voice credits left: {n}', []],
        ['You commit them to a Trust Wallet', ['trust wallet']],
        ['Trust hold cancelled', ['trust hold']],
        ['Failed to release Escrow', ['escrow']],
        ['+0B', ['B as the unit']],
        ['{amount}B', ['B as the unit']],
        ['Price (B)', ['B as the unit']],
        ['B', ['B as the unit']],
        ['Meet at the BBQ, Bob', []],
        ['Ʀ12', ['Ʀ']],
        ['\u{1FAD8} Sent', ['bean emoji']],
        ['To the Commons Pool', ['Commons Pool']],
        ['A 1.5% transaction fee', ['transaction fee', '1.5% typed in']],
        ['The community fee', ['community fee']],
        ['Send the funds', ['funds']],
        ['Your beans', ['beans in lower case']],
        ['{beans} more to trade', []],
        ['BeanPool and Beans', []],
        ['Your tier', ['tier']],
        ['Frontiers', []],
        ['The {rate} market fee goes to the Commons.', []],
        ['{amount} Beans', ['no form for one Bean']],
        ['15 Beans are held in trust.', []],
    ];
    for (const [text, expected] of table) assert.deepEqual(breaking(text), expected, text);
    // A plural call has its form for one.
    assert.deepEqual(breaking('{n} Beans', 'tn'), []);
});

test('a plural call is one entry: its other form, or its one form when only that breaks', () => {
    const of = (...calls) => moneyWordsBreaks([{ name: 'native', calls }]);
    const tn = (text, other) => ({ fn: 'tn', text, other });
    assert.deepEqual(of(tn('{n} bean', '{n} beans'), tn('A 1.5% fee: {n} Bean.', 'A 1.5% fee: {n} Beans.')),
        { 'beans in lower case': { phone: ['{n} beans'] }, '1.5% typed in': { phone: ['A 1.5% fee: {n} Beans.'] } });
    assert.deepEqual(of(tn('{n} credits left', '{n} Beans left')), { credits: { phone: ['{n} credits left'] } });
});

test('no sentence a member reads has a retired money word, past the list, and the list holds nothing that is clean', () => {
    const listed = rows(committed().entries);
    const found = rows(now);
    const added = minus(found, listed).map((row) => `${row}\n      write instead: ${RULES.find((r) => row.startsWith(`${r.name} | `)).instead}`);
    assert.deepEqual(added, [], `retired money words:\n${added.join('\n')}`);
    const gone = minus(listed, found);
    assert.deepEqual(gone, [], `clean now: take these off ${MONEY_WORDS_BASELINE} (MONEY_WORDS_SHRINK=1 node --test scripts/words/money-words.test.mjs):\n${gone.join('\n')}`);
});

test('the list only shrinks: nothing on it that main\'s list lacks', (t) => {
    const base = baselineBase();
    assert.ok(!base.broken, base.why);
    if (!base.ref) {
        console.log(`⚪ SKIP: the money-words list not compared: ${base.why}`);
        t.skip(base.why);
        return;
    }
    const main = baselineAt(base.ref, ROOT, MONEY_WORDS_BASELINE);
    // main with no list yet: this branch is the one that brings it in (as with the constants rule), so nothing is new to
    // it. Not a skip: GitHub fails a words check that skips.
    if (!main) return;
    const risen = minus(rows(committed().entries), rows(main.entries));
    assert.deepEqual(risen, [], `the list may only shrink; these are new to it:\n${risen.join('\n')}`);
});

test('core\'s money words (money-words.ts) break no rule', () => {
    const calls = extracted.find((p) => p.name === 'core').calls.filter((c) => c.at.startsWith('packages/beanpool-core/src/money-words.ts:'));
    assert.ok(calls.length > 80, `money-words.ts is read (${calls.length} calls)`);
    const bad = [];
    for (const call of calls) {
        for (const text of sentences(call)) for (const rule of RULES) if (rule.breaks(text, call)) bad.push(`${call.at}: ${rule.name}: ${text}`);
    }
    assert.deepEqual(bad, []);
});
