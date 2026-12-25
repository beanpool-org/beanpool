// b18-extraction.test.mjs — every words call in sweep B18's files reaches the index (deciding review of #3453, round 3).
// Run by words.test.mjs (test-all.sh's "words" check).
//
// The invariant: in each file below (core's deal lines and debt Decision, and every phone, web and core file the B18 PR
// touches), every call named t, tn, word or wordn, however it is bound, is one scripts/words extraction collects; and no
// count call among them passes the same English for one and many where English needs a singular (plural-forms.test.mjs's
// rule). The calls are counted by name off the syntax tree (a plain name match, not the extractor's binding rules), so a
// call the extractor cannot follow (the debt Decision's `const say = lang ? wordsFor(lang) : { t, tn }`, found 0 times,
// or a t() nested in another t()'s values) makes the two counts differ. What extraction misses, no draft round ever sees.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { ROOT, extractFromSource } from './words.mjs';
import { singularMissing } from './plural-forms.test.mjs';

export const B18_FILES = [
    'packages/beanpool-core/src/deal-chat-lines.ts',
    'packages/beanpool-core/src/names-list-debts.ts',
    'packages/beanpool-core/src/archetypes.ts',
    'packages/beanpool-core/src/pricing-catalog.ts',
    'packages/beanpool-core/src/member-area-words.ts',
    'apps/native/app/names-list.tsx',
    'apps/native/app/tools.tsx',
    'apps/native/components/DecideSection.tsx',
    'apps/native/components/PricingGuideModal.tsx',
    'apps/native/components/NewPollModal.tsx',
    'apps/native/components/home/HomeCardBodies.tsx',
    'apps/native/utils/db.ts',
    'apps/native/utils/home-cards.ts',
    'apps/native/utils/home-chat.ts',
    'apps/pwa/src/components/DecideSection.tsx',
    'apps/pwa/src/components/PricingGuideModal.tsx',
    'apps/pwa/src/components/VoucherCardModal.tsx',
    'apps/pwa/src/lib/home-cards.ts',
    'apps/pwa/src/pages/HomePage.tsx',
    'apps/pwa/src/pages/MapPage.tsx',
    'apps/pwa/src/pages/MessagesPage.tsx',
];

const NAMES = new Set(['t', 'tn', 'word', 'wordn']);
const literal = (n) => (n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null);

/** Every call named t/tn/word/wordn in the source, bare or as `x.t(…)`, with its English when written as literals. */
export function callsByName(file, text) {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const out = [];
    const visit = (n) => {
        if (ts.isCallExpression(n)) {
            const c = n.expression;
            const fn = ts.isIdentifier(c) ? c.text : ts.isPropertyAccessExpression(c) ? c.name.text : null;
            if (fn && NAMES.has(fn)) {
                const a = n.arguments;
                const pair = fn === 'tn' ? [a[1], a[2]] : fn === 'wordn' ? [a[0], a[1]] : [a[0]];
                out.push({ fn, text: literal(pair[0]), other: pair[1] ? literal(pair[1]) : undefined, at: `${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}` });
            }
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
}

/** What one file breaks: calls extraction doesn't collect (by count), and count calls with no English singular. */
export function b18Problems(file, text) {
    const named = callsByName(file, text);
    const extracted = extractFromSource(file, text).calls;
    const problems = [];
    if (named.length !== extracted.length) problems.push(`${file}: ${named.length} words calls by name, ${extracted.length} collected by extraction`);
    for (const c of named) if (singularMissing(c)) problems.push(`${c.at}: ${c.fn}() passes "${c.text}" for one and many`);
    return problems;
}

test('the check, on the two shapes it exists for: a conditional words binding and a call nested in values', () => {
    // The debt Decision as it stood at 8e922448: the whole sentence and its figure through `say`.
    const conditional = `import { t, tn, wordsFor, type UiLang } from './words.js';
export function words(c: number, lang?: UiLang) {
    const say = lang ? wordsFor(lang) : { t, tn };
    return say.t('Forgive a debt of {amount}', { amount: say.tn(c, '{n} Beans', '{n} Beans', { n: c }) });
}
`;
    assert.deepEqual(b18Problems('fixture/debts.ts', conditional), [
        'fixture/debts.ts: 2 words calls by name, 0 collected by extraction',
        'fixture/debts.ts:4: tn() passes "{n} Beans" for one and many',
    ]);
    const nested = `import { t } from '@beanpool/core';
export const line = (r: string | null) => t('Void: {reason}', { reason: r || t('Subject no longer exists') });
`;
    assert.deepEqual(extractFromSource('fixture/nested.ts', nested).calls.map((c) => c.text), ['Void: {reason}', 'Subject no longer exists']);
    assert.deepEqual(b18Problems('fixture/nested.ts', nested), []);
    // The table form the debt Decision has now: every call collected, the pair a true one.
    const table = `import { t, tn, word, wordn, wordsFor, type UiLang } from './words.js';
const W = { title: word('Forgive a debt of {amount}'), beans: wordn('{n} Bean', '{n} Beans') } as const;
export function words(c: number, lang?: UiLang) {
    if (lang) { const w = wordsFor(lang); return w.t(W.title, { amount: w.tn(c, W.beans.one, W.beans.other) }); }
    return t(W.title, { amount: tn(c, W.beans.one, W.beans.other) });
}
`;
    assert.deepEqual(b18Problems('fixture/table.ts', table), []);
});

test('every B18 file: each words call reaches the index, and each count has its English singular', () => {
    const problems = [];
    for (const file of B18_FILES) problems.push(...b18Problems(file, fs.readFileSync(path.join(ROOT, file), 'utf8')));
    assert.deepEqual(problems, []);
});

test('the debt Decision\'s three sentences and its figure are in the index', () => {
    const file = 'packages/beanpool-core/src/names-list-debts.ts';
    const calls = extractFromSource(file, fs.readFileSync(path.join(ROOT, file), 'utf8')).calls;
    const texts = calls.map((c) => (c.fn === 'wordn' ? `${c.text}|${c.other}` : c.text)).filter(Boolean);
    for (const s of [
        'Forgive a debt of {amount}',
        'A member who left owed the Commons {owed}. Forgiving it moves no Beans: the Commons took the debt when they left. The record stays, marked forgiven.',
        'A member who left owed the Commons {owed}, and {repaid} of it was repaid. Forgiving it moves no Beans: the Commons took the debt when they left. The record stays, marked forgiven.',
        '{n} Bean|{n} Beans',
    ]) assert.ok(texts.includes(s), s);
});
