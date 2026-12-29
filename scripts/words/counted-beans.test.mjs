// counted-beans.test.mjs — a counted Beans figure reads "1 Bean", not "1 Beans", in every language (follow-up to the #3453
// review: seven t() lines on main wrote a counted Beans figure with no singular, e.g. the phone's names list voucher budget).
// Run by words.test.mjs (test-all.sh's "words" check).
//
// The class: a t() or word() whose English writes a figure straight before "Beans" ("{amount} Beans", "{n} Beans a month").
// One sentence for every number, so English says "1 Beans", and a catalog entry is one string, so Russian, Arabic and the
// rest cannot have their forms either. plural-forms.test.mjs holds tn()/wordn() to a singular; it cannot see a t().
//
// One table, every caller and its key, in the packages with catalogs (phone, web, core, server and its engine; the
// operator's manager has no catalog and stays English):
//   MOVED: callers moved to tn() with a true singular, held to that pair, and the pair held in full in every catalog of
//          the caller's package, so no language loses a translation it had;
//   NEXT:  what may still be one-form. Nothing: a sentence takes a whole amount from core's beansAmount(), or is tn() with
//          its singular, so a new t() or word() writing "{n} Beans" goes red.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, extractRepo, loadCoreChecks } from './words.mjs';

/** A figure straight before "Beans": the count the sentence names. */
const COUNTED_BEANS = /\{[A-Za-z_]+\}\**\s+Beans\b/;

/** A one-form words call (t or word) that writes a counted Beans figure. */
export function countedBeansOneForm(call) {
    return (call.fn === 't' || call.fn === 'word') && typeof call.text === 'string' && COUNTED_BEANS.test(call.text);
}

/** [file, singular, plural]: moved to tn() with a true singular. */
const MOVED = [
    // The voucher budget on the names list's "Make a voucher" and on Invite's names boxes: {amount} Bean|{amount} Beans is
    // drafted in all 24 phone catalogs.
    ['apps/native/app/names-list.tsx', '{amount} Bean', '{amount} Beans'],
    ['apps/native/components/InviteNamesBoxes.tsx', '{amount} Bean', '{amount} Beans'],
    // The market fee line under a price: a price of 1.01 leaves exactly one Bean (New Post and Edit Post, both apps), written
    // once in core since the deal words (slice MW2).
    ['packages/beanpool-core/src/money-words.ts', 'After the {rate} market fee you get {n} Bean.', 'After the {rate} market fee you get {n} Beans.'],
    ['packages/beanpool-core/src/money-words.ts', 'After the {rate} market fee, the person who helps you gets {n} Bean.', 'After the {rate} market fee, the person who helps you gets {n} Beans.'],
    // A deal's own lines at exactly 1.00 (the walk of 28 Dec): the taker's line on the listing page and the deal rows.
    ['apps/native/app/post/[id].tsx', '✅ You took this up on {date} · {n} Bean held in trust', '✅ You took this up on {date} · {n} Beans held in trust'],
    ['apps/pwa/src/pages/MarketplacePage.tsx', '✅ You took this up on {date} · {n} Bean held in trust', '✅ You took this up on {date} · {n} Beans held in trust'],
    ['packages/beanpool-core/src/deal-step.ts', '{name} · {n} Bean held · since {date}', '{name} · {n} Beans held · since {date}'],
    ['packages/beanpool-core/src/deal-step.ts', "You're helping with this · {n} Bean held for you", "You're helping with this · {n} Beans held for you"],
];

/** [file, key]: one-form counted Beans still allowed. None: the last words slice (MW9) gave each its whole amount. Stays empty. */
const NEXT = [];

/** Every one-form counted-Beans call in the packages with catalogs, as [file, key] (the line moves; the file and key don't). */
function oneFormCallers(packages) {
    const found = new Map();
    for (const pkg of packages) {
        if (!pkg.words) continue;
        for (const call of pkg.calls) {
            if (!countedBeansOneForm(call)) continue;
            const file = call.at.replace(/:\d+$/, '');
            found.set(`${file}\u0000${call.text}`, [file, call.text]);
        }
    }
    return found;
}

test('the rule, case by case: which one-form sentences write a counted Beans figure', () => {
    const cases = [
        ['{amount} Beans', true],
        ['They get a budget of {amount} Beans to vouch', true],
        ['🔁 Standing deal since {date} · {n} Beans a month', true],
        ['**Confirmed members** can owe up to {amount} Beans (the known floor)', true],
        ['Release Beans ({n})', false],
        ['Earn Beans by selling or helping', false],
        ['{amount} Bean', false],
        ['Pay the Commons from the Beans you hold', false],
    ];
    for (const [text, counted] of cases) {
        assert.equal(countedBeansOneForm({ fn: 't', text }), counted, text);
        assert.equal(countedBeansOneForm({ fn: 'word', text }), counted, `word ${text}`);
    }
    assert.equal(countedBeansOneForm({ fn: 'tn', text: '{amount} Beans', other: '{amount} Beans' }), false, 'tn is plural-forms.test.mjs\'s');
});

const extracted = extractRepo();

test('each caller this slice moved writes its counted Beans with tn() and a true singular, in its own file', () => {
    const byFile = new Map();
    for (const pkg of extracted) for (const call of pkg.calls) {
        if (call.fn !== 'tn') continue;
        const file = call.at.replace(/:\d+$/, '');
        if (!byFile.has(file)) byFile.set(file, []);
        byFile.get(file).push(call);
    }
    const missing = MOVED.filter(([file, one, other]) => !(byFile.get(file) ?? []).some((c) => c.text === one && c.other === other));
    assert.deepEqual(missing, [], 'a moved caller no longer writes its tn() pair');
    for (const [, one, other] of MOVED) assert.notEqual(one, other, `${other}: the singular is its own sentence`);
});

test('each moved pair is held in full in every catalog of its package: no language loses the translation it had', async () => {
    const { PLURAL_RULES } = await loadCoreChecks();
    const lacking = [];
    for (const [file, one, other] of MOVED) {
        const pkg = extracted.find((p) => p.words && p.dirs.some((d) => file.startsWith(`${d}/`)));
        assert.ok(pkg, `${file}: a package with a catalog`);
        const dir = path.join(ROOT, pkg.words);
        for (const name of fs.readdirSync(dir).filter((f) => /^[A-Za-z-]+\.json$/.test(f))) {
            const lang = name.replace(/\.json$/, '');
            const entry = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))[`${one}|${other}`];
            const needs = PLURAL_RULES[lang]?.forms ?? ['other'];
            const missing = needs.filter((form) => typeof entry?.[form] !== 'string' || entry[form].length === 0);
            if (missing.length) lacking.push(`${pkg.words}/${name}: ${one}|${other} lacks ${missing.join(', ')}`);
        }
    }
    assert.deepEqual(lacking, []);
});

test('no caller writes a counted Beans figure with one form for every number, beyond the list for the next slice', () => {
    const found = oneFormCallers(extracted);
    const listed = new Map(NEXT.map(([file, key]) => [`${file}\u0000${key}`, [file, key]]));
    const added = [...found.keys()].filter((k) => !listed.has(k)).map((k) => found.get(k).join(': '));
    const gone = [...listed.keys()].filter((k) => !found.has(k)).map((k) => listed.get(k).join(': '));
    assert.deepEqual(added, [], `write each with tn() and its singular (tn(c / 100, '{amount} Bean', '{amount} Beans', { amount })):\n${added.join('\n')}`);
    assert.deepEqual(gone, [], `moved, renamed or removed: take its row out of NEXT:\n${gone.join('\n')}`);
    for (const [file] of MOVED) {
        const stillOneForm = [...found.values()].filter(([f, key]) => f === file && MOVED.some(([mf, , other]) => mf === f && other === key));
        assert.deepEqual(stillOneForm, [], `${file}: a moved sentence is written with t() again`);
    }
});
