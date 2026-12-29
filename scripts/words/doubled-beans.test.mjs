// doubled-beans.test.mjs — a sentence that takes a whole amount ("40 Beans", "콩 40개") doesn't say Beans again beside it,
// and in Korean the ending after the amount fits it (review of #3577: "Maharagwe Maharagwe 40", "콩은 콩 40개으로").
// Run by words.test.mjs (test-all.sh's "words" check).
//
// Every catalog, every language: each placeholder that carries a whole amount is filled with each form of that language's
// "{n} Bean|{n} Beans" (core's beansAmount), and the sentence is read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { PACKAGES, ROOT, sourceFiles } from './words.mjs';

/**
 * The names a whole amount goes by: a sentence that uses one is read even where the sources don't show what fills it. A new
 * one is found in the sources below and has to be added here, or to ALSO_COUNTS.
 */
const AMOUNT_NAMES = new Set([
    'allowance', 'amount', 'balance', 'beans', 'budget', 'cameIn', 'credit', 'drawn', 'fee', 'floor', 'goal', 'held',
    'maxInBracket', 'needed', 'net', 'owed', 'paidOut', 'pot', 'price', 'raised', 'released', 'repaid', 'went', 'wentOut',
]);
/** An amount in one sentence and a count in others ("{n} of {total}"): read only where the sources show an amount. */
const ALSO_COUNTS = new Set(['max', 'total']);
/** Filled with a whole sentence that holds an amount, not with the amount. */
const SENTENCES = new Set(['line']);
// `{n}` is a count nearly everywhere: only the sentences whose own call fills it with an amount (found below) take one.

/** Each language's word for Beans, as a stem every form of it holds. */
const STEM = {
    ar: 'فاصول', bn: 'শিম', de: 'bohne', el: 'φασ[όο]λ', es: 'frijol', fa: 'لوبیا', fil: 'munggo', fr: 'haricot',
    hi: '(?:फली|फलिय)', id: 'kacang', it: 'fagiol', ja: '豆', ko: '콩', ml: 'പയ(?:ർ|റ)', pt: 'feij', ru: 'боб', sw: 'harag',
    ta: 'பய(?:று|ிறு)', tr: 'fasulye', uk: '(?:біб|боб)', ur: '(?:پھلی|پھلیاں|پھلیوں)', vi: 'đậu', 'zh-Hans': '豆', 'zh-Hant': '豆',
};

/** Japanese and Chinese write no spaces: the word, a counter or a particle at most, then the amount. */
const UNSPACED = new Set(['ja', 'zh-Hans', 'zh-Hant']);

const AMOUNT_CALL = /\b(?:beansAmount|signedBeans|coreSignedBeans|beansPriceWords|beansMoving|beansAfterFigure|beansBeforeFigure|signedTotal)\(/;
const MARK = '\u0001';

/** A value that is a bare figure or a count (`B` is the server's short name for formatHundredths). */
const FIGURE_CALL = /\b(?:formatHundredths|formatCount|formatNumber|toLocaleString|toFixed)\b|\bB\(|\.length\b|^\d+$/;

/**
 * What the sources fill each sentence's placeholders with: the names that take a whole amount, the (English, name) pairs
 * filled with one, and the pairs filled with a bare figure or a count. Any call whose first argument is a written sentence
 * and that hands it values (t, tn, the server's tr).
 */
function filledInSources() {
    const names = new Map();
    const whole = new Set();
    const figures = new Set();
    for (const pkg of PACKAGES.filter((p) => p.words)) {
        for (const file of sourceFiles(ROOT, pkg.dirs)) {
            const full = path.resolve(ROOT, file);
            const sf = ts.createSourceFile(full, fs.readFileSync(full, 'utf8'), ts.ScriptTarget.Latest, true);
            const amounts = new Set();
            const bareHeld = new Set();
            const collect = (n) => {
                if (ts.isVariableDeclaration(n) && n.initializer) {
                    const value = n.initializer.getText(sf);
                    if (AMOUNT_CALL.test(value)) amounts.add(n.name.getText(sf));
                    else if (FIGURE_CALL.test(value)) bareHeld.add(n.name.getText(sf));
                }
                ts.forEachChild(n, collect);
            };
            collect(sf);
            const visit = (n) => {
                if (ts.isCallExpression(n)) {
                    // The sentence: tn's two written forms, or t's and word's one, wherever in the arguments it stands.
                    const literals = n.arguments.filter((a) => ts.isStringLiteralLike(a)).map((a) => a.text);
                    const english = n.expression.getText(sf) === 'tn' ? literals.slice(0, 2).join('|') : literals[0];
                    for (const argument of english ? n.arguments.filter((a) => ts.isObjectLiteralExpression(a)) : []) {
                        for (const property of argument.properties) {
                            const value = ts.isPropertyAssignment(property) ? property.initializer.getText(sf)
                                : ts.isShorthandPropertyAssignment(property) ? property.name.getText(sf) : null;
                            if (value === null) continue;
                            const name = property.name.getText(sf);
                            if (AMOUNT_CALL.test(value) || amounts.has(value)) {
                                if (name !== 'n') names.set(name, path.relative(ROOT, full));
                                whole.add(`${english}\u0000${name}`);
                            } else if (FIGURE_CALL.test(value) || bareHeld.has(value)) figures.add(`${english}\u0000${name}`);
                        }
                    }
                }
                ts.forEachChild(n, visit);
            };
            visit(sf);
        }
    }
    return { names, whole, figures };
}

/** English writes the word beside the placeholder: it carries a bare figure, not a whole amount. */
const bare = (english, name) => new RegExp(`\\{${name}\\}\\s*Beans?\\b|\\bBeans?\\s+\\{${name}\\}`).test(english);

/** What is wrong with `text`, a translation with the amount's place marked, filled with `amount`; null: nothing. */
function fault(lang, text, amount) {
    const stem = STEM[lang];
    const gap = UNSPACED.has(lang) ? '(?:子)?[のは]?\\s*' : '[\\p{L}\\p{M}]*[ \\u00a0]+';
    // Not where the word belongs to the figure before it: "of {n} Beans, {net}".
    const before = new RegExp(`(?<!\\}\\s*)(?<!\\p{L})\\p{L}{0,3}?${stem}${gap}${MARK}`, 'iu');
    const after = new RegExp(`${MARK}${UNSPACED.has(lang) ? '(?:の)?\\s*(?:颗|顆)?\\s*' : '[ \\u00a0]+(?:ال|ma)?'}${stem}`, 'iu');
    if (before.test(text) || after.test(text)) return 'Beans twice side by side';
    // "콩 40개" ends in a vowel: 로, 를, 가, 는, never 으로, 을, 이, 은, 과, and never a second counter.
    if (lang === 'ko' && amount.endsWith('개') && new RegExp(`${MARK}(?:으로|\\(으\\)|을|은|과|개|이에요|이었|이나|이라|이(?!\\p{L}))`, 'u').test(text)) {
        return 'an ending that does not fit 개';
    }
    return null;
}

test('a whole amount never stands beside a second word for Beans, and Korean endings fit it', () => {
    const { names, whole, figures } = filledInSources();
    assert.deepEqual([...names].filter(([name]) => !AMOUNT_NAMES.has(name) && !ALSO_COUNTS.has(name) && !SENTENCES.has(name)), [], 'a placeholder that takes an amount and is not listed');
    const folders = [...new Set(PACKAGES.map((p) => p.words).filter(Boolean))];
    const found = [];
    let read = 0;
    for (const lang of Object.keys(STEM)) {
        const core = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages/beanpool-core/words', `${lang}.json`), 'utf8'));
        const amounts = [...new Set(Object.values(core['{n} Bean|{n} Beans']).map((form) => form.replace('{n}', '40')))];
        assert.ok(amounts.length > 0, lang);
        for (const folder of folders) {
            const file = path.join(ROOT, folder, `${lang}.json`);
            if (!fs.existsSync(file)) continue;
            for (const [key, value] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) {
                if (key === '_meta') continue;
                const english = key.split('\u0004')[0];
                for (const form of typeof value === 'string' ? [value] : Object.values(value)) {
                    for (const [, name] of form.matchAll(/\{(\w+)\}/g)) {
                        // Filled with an amount where the sources show it; where they don't (a value handed in from elsewhere),
                        // by the name, unless they show a figure or a count there.
                        const pair = `${english}\u0000${name}`;
                        if (!(whole.has(pair) || (AMOUNT_NAMES.has(name) && !figures.has(pair))) || bare(english, name)) continue;
                        read++;
                        for (const amount of amounts) {
                            const why = fault(lang, form.replaceAll(`{${name}}`, MARK), amount);
                            if (why) { found.push(`${folder}/${lang}: ${why}: ${form.replaceAll(`{${name}}`, amount)}`); break; }
                        }
                    }
                }
            }
        }
    }
    assert.ok(read > 1000, `only ${read} amounts were read`);
    assert.deepEqual([...new Set(found)], []);
});

test('the check sees each fault', () => {
    for (const [lang, text] of [
        ['sw', `Maharagwe ${MARK} yamehamishwa`], ['ko', `보관된 콩은 ${MARK}`], ['de', `${MARK} Bohnen wurden übertragen`],
        ['ru', `Бобов ${MARK} переведено`], ['ja', `${MARK}の豆`], ['zh-Hans', `豆子${MARK}`],
    ]) assert.equal(fault(lang, text, '40'), 'Beans twice side by side', `${lang} ${text}`);
    for (const ending of ['으로', '(으)로', '을', '을(를)', '이 있어요', '이(가)', '은', '과', '개']) {
        assert.equal(fault('ko', `${MARK}${ending}`, '콩 40개'), 'an ending that does not fit 개', ending);
    }
    for (const ending of ['로', '를', '가 있어요', '는', ' 이상']) assert.equal(fault('ko', `${MARK}${ending}`, '콩 40개'), null, ending);
});
