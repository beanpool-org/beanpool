// doubled-beans.test.mjs — a sentence that takes a whole amount ("40 Beans", "콩 40개") doesn't say Beans again beside it, one
// that takes a bare figure ("40") keeps its own word for Beans, and in Korean the ending after either fits it (reviews of
// #3577: "Maharagwe Maharagwe 40", "콩은 콩 40개으로", "40 콩를", and an Urdu bill line with no word for Beans left).
// Run by words.test.mjs (test-all.sh's "words" check).
//
// Which of the two a placeholder takes is read from the call that fills it, never from the placeholder's name or the called
// function's: what the function returns is followed to its end (bills.ts's n2() is formatHundredths, a bare figure; the
// server has a local beansAmount() that is one too). A whole amount is then written in the sentence with the wording that
// call uses, in that language.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { PACKAGES, ROOT, sourceFiles } from './words.mjs';

// ── What fills a placeholder ────────────────────────────────────────────────────────────────────────────────────

/** Core's wording of an amount (money-words.ts beansAmount). */
const WORDING = '{n} Bean|{n} Beans';
const FIGURE = 'figure';
/** Where following stops, for a function that comes from another file: these write an amount with its word, those a figure. */
const WHOLE_CALLS = new Set(['beansAmount', 'signedBeans', 'coreSignedBeans', 'coreBeansAmount', 'debtBeans', 'beansPriceWords', 'beansMoving', 'beansAfterFigure', 'beansBeforeFigure']);
const WHOLE_ELEMENTS = new Set(['CurrencyDisplay', 'BeansAmount']);
const FIGURE_CALLS = new Set(['formatHundredths', 'formatCount', 'formatNumber', 'hundredthsAsDecimalText', 'toLocaleString', 'toFixed']);

/** Neither of the two: a count, a name. */
const OTHER = 'neither';
/**
 * What following the call can't show, because the value comes in a field or from another file: [English, placeholder, WORDING,
 * FIGURE or OTHER, what it is]. The check below asks for a line here only where the answer matters: where the placeholder's name
 * takes an amount in other sentences and this translation would be wrong for one. The name asks; only the line answers.
 */
const HANDED_IN = [
    ['You have {credits}: up to {votes} on this Decision.', 'credits', OTHER, 'voting credits, counted ("9 voting credits", decision-card.ts)'],
    ['To use that account here instead, sign out of {held} in Settings, then restore that account with those words.', 'held', OTHER, 'the name of an account'],
    ['To use {name} here instead, sign out of {held} in Settings, then restore {name} with those words.', 'held', OTHER, 'the name of an account'],
    ['From your vouching budget: {left} of {total} left', 'total', FIGURE, 'the budget, a bare figure like {left}'],
    ['Step {step} of {total} ({percent}%)', 'total', OTHER, 'steps'],
    ['Unlocking {done} of {total}…', 'total', OTHER, 'a progress count (key-lines.ts)'],
    ['Unlocking {done} of {total}… The community asked this phone to slow down: scan again in a minute to carry on.', 'total', OTHER, 'a progress count (key-lines.ts)'],
    ['Bringing {done} of {total}…', 'total', OTHER, 'listings being brought over'],
    ['{n} of {max}', 'max', OTHER, 'a count of characters'],
    ['Callsign must be at most {max} characters.', 'max', OTHER, 'characters'],
    ['{done} of {total}', 'total', OTHER, 'a progress count (WebJoin.tsx)'],
    ['Tips · {position} of {total}', 'total', OTHER, 'tips'],
    ['The certificate for {host} could not be renewed since {due}; it expires {expires}. It is tried again within a day, and more often as that nears.', 'due', OTHER, 'a date'],
    ['The certificates for {hosts} could not be renewed since {due}; the first expires {expires}. They are tried again within a day, and more often as that nears.', 'due', OTHER, 'a date'],
    ["Send ids: a list of 1 to {max} of your notices' ids.", 'max', OTHER, 'a count of notices'],
];

/**
 * Korean endings after a bare figure that fit only some numbers, on main before this check: [English, placeholder]. For the
 * next words slice; only shrinks.
 */
const NEXT = [
    ['The event is at {lat}, {lng}.', 'lng'],
    ['{name}’s budget is {level} now: {left} left to vouch with.', 'level'],
    ['The first {v1} Beans traded add about {e1}. {v2} traded make {e2}. {v3} make {e3}. It slows as it grows and can never pass {max}.', 'e3'],
    ['{n} Bean is held in trust now. {name} gets {net} when you release it. The {rate} market fee goes to the Commons.|{n} Beans are held in trust now. {name} gets {net} when you release them. The {rate} market fee goes to the Commons.', 'net'],
];

const inner = (n) => { while (n && (ts.isParenthesizedExpression(n) || ts.isNonNullExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression?.(n))) n = n.expression; return n; };
const isFunction = (n) => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);
const isScope = (n) => isFunction(n) || ts.isBlock(n) || ts.isCaseBlock(n) || ts.isForStatement(n) || ts.isForOfStatement(n) || ts.isForInStatement(n) || ts.isSourceFile(n);
const isText = (n) => ts.isStringLiteralLike(n);
/** `name` of name(…) and of x.name(…). */
const calledName = (call) => { const e = inner(call.expression); return ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : null; };

/** Reads sources: `read(files)`, files as [name, text], gives [{ english, name, kinds, at }], one for each placeholder a call fills. */
function read(files) {
    const sources = files.map(([name, text]) => ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, name.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
    const calls = [];
    const elements = [];
    const callsTo = new Map();
    for (const sf of sources) {
        const collect = (n) => {
            if (ts.isCallExpression(n)) {
                calls.push(n);
                const name = calledName(n);
                if (name) { if (!callsTo.has(name)) callsTo.set(name, []); callsTo.get(name).push(n); }
            } else if (ts.isJsxSelfClosingElement(n)) elements.push(n);
            ts.forEachChild(n, collect);
        };
        collect(sf);
    }

    const scopes = new Map();
    /** What `scope` declares by name, not what the scopes inside it do. */
    const declaredIn = (scope) => {
        if (!scopes.has(scope)) {
            const names = new Map();
            const scan = (n) => {
                if ((ts.isVariableDeclaration(n) || ts.isFunctionDeclaration(n)) && n.name && ts.isIdentifier(n.name) && !names.has(n.name.text)) names.set(n.name.text, n);
                if (!isScope(n)) ts.forEachChild(n, scan);
            };
            ts.forEachChild(scope, scan);
            scopes.set(scope, names);
        }
        return scopes.get(scope);
    };
    /** The declaration `id` names, or the parameter it is; null when it comes from another file. */
    const declarationOf = (id) => {
        for (let up = id.parent; up; up = up.parent) {
            if (isFunction(up)) {
                const index = up.parameters.findIndex((p) => ts.isIdentifier(p.name) && p.name.text === id.text);
                if (index >= 0) return { of: up, index };
            }
            const hit = isScope(up) ? declaredIn(up).get(id.text) : null;
            if (hit) return hit;
        }
        return null;
    };
    /** An expression followed through the names and the fields of tables that hold it, as far as this file shows. */
    const follow = (node, depth = 0) => {
        const n = inner(node);
        if (!n || depth > 8) return n;
        if (ts.isIdentifier(n)) {
            const d = declarationOf(n);
            return d && !('index' in d) && ts.isVariableDeclaration(d) && d.initializer ? follow(d.initializer, depth + 1) : n;
        }
        if (ts.isPropertyAccessExpression(n)) {
            const table = follow(n.expression, depth + 1);
            if (table && ts.isObjectLiteralExpression(table)) {
                const field = table.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText().replace(/['"]/g, '') === n.name.text);
                if (field) return follow(field.initializer, depth + 1);
            }
            // wordn('…', '…').one and .other
            if (table && ts.isCallExpression(table) && calledName(table) === 'wordn') return table.arguments[n.name.text === 'one' ? 0 : 1];
        }
        return n;
    };

    /** The English keys an expression can be: a written sentence, word()'s, either side of a choice, or a words call's own. */
    const keysOf = (node, depth = 0) => {
        const n = follow(node);
        if (!n || depth > 4) return [];
        if (isText(n)) return [n.text];
        if (ts.isConditionalExpression(n)) return [...keysOf(n.whenTrue, depth + 1), ...keysOf(n.whenFalse, depth + 1)];
        if (!ts.isCallExpression(n)) return [];
        const name = calledName(n);
        if (name === 'tn') {
            const [one, other] = [keysOf(n.arguments[1], depth + 1), keysOf(n.arguments[2], depth + 1)];
            return one.length === 1 && other.length === 1 ? [`${one[0]}|${other[0]}`] : [];
        }
        return ['t', 'word'].includes(name) ? keysOf(n.arguments[0], depth + 1) : [];
    };

    /** The calls of `fn`: name(…), and table.name(…) for a function in a table, in its file and in those that import it. */
    const callersOf = (fn) => {
        const holder = ts.isVariableDeclaration(fn.parent) || ts.isPropertyAssignment(fn.parent) ? fn.parent : fn;
        const inTable = ts.isPropertyAssignment(holder) || ts.isMethodDeclaration(holder);
        let table = inTable ? holder.parent : null;
        while (table && !ts.isVariableDeclaration(table)) table = table.parent;
        return (callsTo.get(holder.name?.getText()) ?? []).filter((call) => {
            const callee = inner(call.expression);
            if (inTable) return ts.isPropertyAccessExpression(callee) && callee.expression.getText().split('.').pop() === table?.name.getText();
            if (!ts.isIdentifier(callee)) return false;
            const declared = declarationOf(callee);
            // Nothing of that name declared around the call: it is imported, and so not from the function's own file.
            return declared ? declared === holder : call.getSourceFile() !== fn.getSourceFile();
        });
    };

    const known = new Map();
    /** What an expression writes: a set of FIGURE and the wordings of whole amounts; empty where following it ends. */
    const kindsOf = (node) => {
        const n = inner(node);
        if (!n) return new Set();
        if (!known.has(n)) {
            known.set(n, new Set()); // A function that calls itself adds nothing.
            known.set(n, new Set(writes(n)));
        }
        return known.get(n);
    };
    const all = (nodes) => nodes.flatMap((n) => [...kindsOf(n)]);
    const returned = (fn) => {
        if (!fn.body) return [];
        if (!ts.isBlock(fn.body)) return [fn.body];
        const found = [];
        const scan = (n) => {
            if (isFunction(n)) return;
            if (ts.isReturnStatement(n) && n.expression) found.push(n.expression);
            ts.forEachChild(n, scan);
        };
        ts.forEachChild(fn.body, scan);
        return found;
    };
    const writes = (n) => {
        if (ts.isNumericLiteral(n)) return [FIGURE];
        if (ts.isConditionalExpression(n)) return all([n.whenTrue, n.whenFalse]);
        if (ts.isBinaryExpression(n)) {
            const sign = n.operatorToken.getText();
            if (['??', '||'].includes(sign)) return all([n.left, n.right]);
            if (sign === '&&') return all([n.right]);
            return ['-', '*', '/'].includes(sign) ? [FIGURE] : [];
        }
        if (ts.isTemplateExpression(n)) {
            // `${figure} Beans` is a whole amount; `−${figure}` is still a figure; more words than that are a sentence.
            const text = [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join('');
            const parts = all(n.templateSpans.map((s) => s.expression));
            if (parts.includes(FIGURE) && /\bBeans?\b/.test(n.getText())) return [WORDING];
            return /\p{L}/u.test(text) ? [] : parts;
        }
        if (ts.isJsxExpression(n)) return n.expression ? all([n.expression]) : [];
        if (ts.isJsxSelfClosingElement(n)) return WHOLE_ELEMENTS.has(n.tagName.getText()) && !/\bhideAmount\b/.test(n.getText()) ? [WORDING] : [];
        if (ts.isJsxElement(n) || ts.isJsxFragment(n)) {
            const parts = all(n.children.filter((c) => !ts.isJsxText(c)));
            return parts.some((k) => k !== FIGURE) ? parts.filter((k) => k !== FIGURE) : parts;
        }
        if (ts.isPropertyAccessExpression(n) && n.name.text === 'length') return [FIGURE];
        if (ts.isIdentifier(n)) {
            const d = declarationOf(n);
            if (d && 'index' in d) {
                // A parameter: what its callers hand it, in this file or, for a function other files import, in theirs.
                const given = callersOf(d.of).map((c) => c.arguments[d.index]).filter(Boolean);
                return all(given);
            }
            return d && ts.isVariableDeclaration(d) && d.initializer ? all([d.initializer]) : [];
        }
        if (ts.isPropertyAccessExpression(n)) { const to = follow(n); return to === n ? [] : all([to]); }
        if (!ts.isCallExpression(n)) return [];
        const keys = keysOf(n);
        if (keys.length) return keys.every((k) => /^\{\w+\} Bean\|\{\w+\} Beans$|^\{\w+\} Beans?$/.test(k)) ? keys : [];
        const name = calledName(n);
        const callee = inner(n.expression);
        const to = follow(callee);
        const fn = to && isFunction(to) ? to : ts.isIdentifier(callee) ? declarationOf(callee) : null;
        if (fn && !('index' in fn) && isFunction(fn)) return all(returned(fn));
        if (name === 'keepSign') return all([n.arguments[1]]);
        if (WHOLE_CALLS.has(name)) return [WORDING];
        return FIGURE_CALLS.has(name) ? [FIGURE] : [];
    };

    /** A call's values: { amount: …, ...others }, or a name that holds them. */
    const valuesOf = (node, depth = 0) => {
        const n = follow(node);
        if (!n || depth > 4) return [];
        if (ts.isConditionalExpression(n)) return [...valuesOf(n.whenTrue, depth + 1), ...valuesOf(n.whenFalse, depth + 1)];
        if (!ts.isObjectLiteralExpression(n)) return [];
        return n.properties.flatMap((p) => (ts.isPropertyAssignment(p) ? [[p.name.getText(), p.initializer]]
            : ts.isShorthandPropertyAssignment(p) ? [[p.name.text, p.name]]
                : ts.isSpreadAssignment(p) ? valuesOf(p.expression, depth + 1) : []));
    };

    const filled = [];
    const fill = (keys, values, at) => {
        for (const english of new Set(keys)) {
            for (const [name, value] of values) {
                if (english.includes(`{${name}}`)) filled.push({ english, name, kinds: kindsOf(value), at: at.getSourceFile().fileName });
            }
        }
    };
    // Any call that takes a sentence and values (t, tn, the server's own), and <Sentence text={t('…')} parts={{ … }} />.
    for (const call of calls) {
        const values = call.arguments.flatMap((a) => (isText(a) ? [] : valuesOf(a)));
        if (calledName(call) !== 'tn') { if (values.length) fill(call.arguments.flatMap((a) => keysOf(a)), values, call); continue; }
        // tn writes its count as {n} unless a value is called n.
        fill(keysOf(call), values, call);
        if (!values.some(([name]) => name === 'n')) for (const english of keysOf(call)) if (english.includes('{n}')) filled.push({ english, name: 'n', kinds: new Set([FIGURE]), at: call.getSourceFile().fileName });
    }
    for (const element of elements) {
        const given = (name) => element.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === name)?.initializer?.expression;
        if (given('text') && given('parts')) fill(keysOf(given('text')), valuesOf(given('parts')), element);
    }
    return filled;
}

// ── What is wrong with a sentence ───────────────────────────────────────────────────────────────────────────────

/** Each language's words for Beans, as a stem every form of each holds (the server's catalogs say বিনস, बीन्स, biji, ബീൻസ് and பீன்ஸ்). */
const STEM = {
    ar: 'فاصول', bn: '(?:শিম|বিনস)', de: 'bohne', el: 'φασ[όο]λ', es: 'frijol', fa: 'لوبیا', fil: '(?:munggo|beans)', fr: 'haricot',
    hi: '(?:फली|फलिय|बीन्स)', id: '(?:kacang|biji)', it: 'fagiol', ja: '豆', ko: '콩', ml: '(?:പയ(?:ർ|റ)|ബീൻസ)', pt: 'feij', ru: 'боб', sw: 'harag',
    ta: '(?:பய(?:று|ற|ிறு)|பீன்ஸ)', tr: 'fasulye', uk: '(?:біб|боб)', ur: '(?:پھلی|پھلیاں|پھلیوں)', vi: 'đậu', 'zh-Hans': '豆', 'zh-Hant': '豆',
};

/** Japanese and Chinese write no spaces: the word, a counter or a particle at most, then the amount. */
const UNSPACED = new Set(['ja', 'zh-Hans', 'zh-Hant']);

const MARK = '\u0001';
const TWICE = 'Beans twice side by side';
const NO_WORD = 'no word for Beans left beside a bare figure';
const ENDING = 'an ending that does not fit';
const GOVERNED = 'a whole amount after a preposition that needs another case';
/** Russian and Ukrainian: an amount arrives in its counting form ("22 боба"), which none of these can take ("до 22 бобов"). */
const AFTER_PREPOSITION = {
    ru: /(?<!\p{L})(?:до|из|от|вместо|около|без|для|с|со|более|менее|свыше)[\s*«„"]+\u0001/iu,
    uk: /(?<!\p{L})(?:до|із|зі|з|від|замість|близько|без|для|понад)[\s*«„"]+\u0001/iu,
};
const BOTH = 'a whole amount in one call and a bare figure in another';
const UNKNOWN = 'an amount or a bare figure? What fills it is out of sight: say which in HANDED_IN';

/** The Korean endings that come in two forms: after a vowel (콩 40개), after a consonant (40 콩). */
const AFTER_VOWEL = /^(?:로(?!\p{L})|를|가(?!\p{L})|는|와|였|예요|나(?!\p{L})|라(?!\p{L}))/u;
const AFTER_CONSONANT = /^(?:으로|을|이(?!\p{L})|은|과|이었|이에요|이나|이라)/u;
/** Both at once, for a word not known beforehand: 을(를), (으)로. */
const EITHER = /^(?:\(으\)|[을를은는이가과와]\()/u;

/** Whether the ending `rest` starts with doesn't fit `written`: an amount as written, or a bare figure, which can end either way. */
function endingIsWrong(written, rest) {
    if (!/[\d가-힣]$/.test(written)) return false;
    if (/\d$/.test(written)) return !EITHER.test(rest) && (AFTER_VOWEL.test(rest) || AFTER_CONSONANT.test(rest));
    const consonant = (written.charCodeAt(written.length - 1) - 0xac00) % 28 !== 0;
    if (consonant) return !EITHER.test(rest) && AFTER_VOWEL.test(rest);
    // An amount is known beforehand, so both at once doesn't fit it either; nor does a second counter.
    return EITHER.test(rest) || AFTER_CONSONANT.test(rest) || (written.endsWith('개') && rest.startsWith('개'));
}

/** Its patterns, made once for each language: the word before an amount, after one, and anywhere. */
const PATTERNS = Object.fromEntries(Object.entries(STEM).map(([lang, stem]) => {
    const unspaced = UNSPACED.has(lang);
    // Not where the word belongs to the figure before it: "of {n} Beans, {net}".
    const before = `(?<!\\}\\s*)(?<!\\p{L})\\p{L}{0,3}?${stem}${unspaced ? '(?:子)?[のは]?\\s*' : '[\\p{L}\\p{M}]*[ \\u00a0]+'}${MARK}`;
    const after = `${MARK}${unspaced ? `(?:の)?\\s*(?:[颗顆]|${stem})` : `[ \\u00a0]+(?:ال|ma)?${stem}`}`;
    return [lang, { twice: new RegExp(`${before}|${after}`, 'iu'), word: new RegExp(stem, 'iu') }];
}));
const KOREAN_WORD = new RegExp(`${MARK} 콩(\\S+)`, 'gu');

/** English writes the word beside the placeholder: "{n} Beans", "**{n}** Beans", "Beans {n}". */
const besideBeans = (english, name) => english.replaceAll(`{${name}}`, MARK).match(/\u0001\**\s*Beans?\b|\bBeans?\s+\u0001/) !== null;

/** What is wrong where `form`, one translation of `english`, takes `name`: `amounts` is a whole amount as that language writes it, null for a bare figure. */
function faultsAt(lang, english, form, name, amounts) {
    const found = new Set();
    const text = form.replaceAll(`{${name}}`, MARK);
    if (!text.includes(MARK)) return [];
    if (amounts) {
        if (PATTERNS[lang].twice.test(text)) found.add(TWICE);
        if (AFTER_PREPOSITION[lang]?.test(text)) found.add(GOVERNED);
    } else if (besideBeans(english, name) && !PATTERNS[lang].word.test(form)) found.add(NO_WORD);
    if (lang === 'ko') {
        for (const written of amounts ?? ['40']) for (const rest of text.split(MARK).slice(1)) if (endingIsWrong(written, rest)) found.add(ENDING);
        // The word itself, written after a figure: "{n} 콩을".
        for (const [, rest] of text.matchAll(KOREAN_WORD)) if (endingIsWrong('콩', rest)) found.add(ENDING);
    }
    return [...found];
}

/**
 * Every fault in `catalogs` ({ folder: { lang: catalog } }), for the placeholders `filled` fills: { found: [{ folder, lang,
 * english, name, why, form }], amountsRead, asked: the lines of `handedIn` that were needed }.
 */
function faultsIn(filled, catalogs, handedIn = []) {
    const kindsAt = new Map();
    for (const { english, name, kinds } of filled) {
        const at = `${english}\u0000${name}`;
        kindsAt.set(at, new Set([...(kindsAt.get(at) ?? []), ...kinds]));
    }
    const asked = new Set();
    const amountNames = new Set([...kindsAt].filter(([, kinds]) => [...kinds].some((k) => k !== FIGURE)).map(([at]) => at.split('\u0000')[1]));
    const found = [];
    let amountsRead = 0;
    /** An amount of 40 in every form `lang` writes `wording` with, whichever catalog holds it. */
    const written = (lang, wording) => Object.values(catalogs).flatMap((folder) => Object.values(folder[lang]?.[wording] ?? {}))
        .map((form) => form.replace(/\{\w+\}/, '40'));
    for (const [folder, langs] of Object.entries(catalogs)) {
        for (const [lang, catalog] of Object.entries(langs)) {
            for (const [key, value] of Object.entries(catalog)) {
                if (key === '_meta') continue;
                const english = key.split('\u0004')[0];
                for (const form of new Set(typeof value === 'string' ? [value] : Object.values(value))) {
                    for (const name of new Set([...form.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))) {
                        const at = `${english}\u0000${name}`;
                        const kinds = [...(kindsAt.get(at) ?? [])];
                        const say = (why) => found.push({ folder, lang, english, name, why, form });
                        if (!kinds.length && besideBeans(english, name)) kinds.push(FIGURE); // "{n} Beans": the English says which.
                        if (!kinds.length) {
                            // {n}, and a placeholder with a counter after it ("{total}개"), is a count.
                            if (!amountNames.has(name) || name === 'n' || form.includes(`{${name}}개`)) continue;
                            if (!faultsAt(lang, english, form, name, written(lang, WORDING)).length) continue;
                            const line = handedIn.find(([key, placeholder]) => key === english && placeholder === name);
                            if (!line) { say(UNKNOWN); continue; }
                            asked.add(line);
                            if (line[2] === OTHER) continue;
                            kinds.push(line[2]);
                        }
                        const wordings = kinds.filter((k) => k !== FIGURE);
                        if (wordings.length) amountsRead++;
                        if (wordings.length && wordings.length < kinds.length) say(BOTH);
                        for (const why of faultsAt(lang, english, form, name, wordings.length ? wordings.flatMap((w) => written(lang, w)) : null)) say(why);
                    }
                }
            }
        }
    }
    return { found, amountsRead, asked: [...asked] };
}

test('in every catalog, an amount brings its word and a figure keeps the sentence\'s own, and Korean endings fit both', () => {
    const files = [...new Set(PACKAGES.filter((p) => p.words).flatMap((p) => sourceFiles(ROOT, p.dirs)))];
    const filled = read(files.map((file) => [file, fs.readFileSync(path.join(ROOT, file), 'utf8')]));
    const catalogs = Object.fromEntries([...new Set(PACKAGES.map((p) => p.words).filter(Boolean))].map((folder) => [folder,
        Object.fromEntries(Object.keys(STEM).filter((lang) => fs.existsSync(path.join(ROOT, folder, `${lang}.json`)))
            .map((lang) => [lang, JSON.parse(fs.readFileSync(path.join(ROOT, folder, `${lang}.json`), 'utf8'))]))]));
    const { found, amountsRead, asked } = faultsIn(filled, catalogs, HANDED_IN);
    assert.ok(amountsRead > 1000, `only ${amountsRead} amounts were read`);
    const next = (f) => NEXT.find(([english, name]) => english === f.english && name === f.name);
    assert.deepEqual([...new Set(found.filter((f) => !next(f)).map((f) => `${f.folder}/${f.lang}: {${f.name}}: ${f.why}: ${f.form}`))], []);
    assert.deepEqual(NEXT.filter((row) => !found.some((f) => next(f) === row)), [], 'fixed or gone: take its line out');
    assert.deepEqual(HANDED_IN.filter((row) => !asked.includes(row)), [], 'no longer asked: take its line out');
});

test('no translation has a doubled comma, as a sentence recast around its amount can leave ("40 бобов,, пока": review of #3585)', () => {
    const doubled = /,\s*,|،\s*،|、\s*、|，\s*，/u;
    assert.ok(doubled.test('{n},, пока'));
    const folders = new Set(PACKAGES.map((p) => p.words).filter(Boolean));
    const found = [...folders].flatMap((folder) => Object.keys(STEM).filter((lang) => fs.existsSync(path.join(ROOT, folder, `${lang}.json`)))
        .flatMap((lang) => Object.values(JSON.parse(fs.readFileSync(path.join(ROOT, folder, `${lang}.json`), 'utf8')))
            .flatMap((form) => typeof form === 'string' ? [form] : Object.values(form))
            .filter((form) => doubled.test(form)).map((form) => `${folder}/${lang}: ${form}`)));
    assert.deepEqual(found, []);
});

test('what a call hands a sentence is read from what it returns, never from a name', () => {
    const kinds = (source) => read([['a.tsx', source]]).filter((f) => f.english.startsWith('Paid ') && f.name === 'amount').map((f) => [...f.kinds]);
    for (const [how, source, expected] of [
        ["core's amount", "t('Paid {amount}', { amount: beansAmount(c) })", [WORDING]],
        ['a figure', "t('Paid {amount}', { amount: formatHundredths(c) })", [FIGURE]],
        ["a file's short name for a figure (bills.ts)", "const n2 = (c) => formatHundredths(c); t('Paid {amount}', { amount: n2(netOf(c)) })", [FIGURE]],
        ['a local beansAmount that is a figure (community-shape-write.ts)', "const beansAmount = (c) => formatHundredths(c, 'en'); t('Paid {amount}', { amount: beansAmount(c) })", [FIGURE]],
        ['a wording of its own', "function words(c) { return tn(c / 100, '{amount} Bean', '{amount} Beans', { amount: formatHundredths(c) }); } t('Paid {amount}', { amount: words(c) })", ['{amount} Bean|{amount} Beans']],
        ['values held in a name and spread', "const values = { amount: beansAmount(c) }; t('Paid {amount} {ref}', { ...values, ref })", [WORDING]],
        ['a parameter, from its callers', "const say = (amount) => t('Paid {amount}', { amount }); say(beansAmount(c));", [WORDING]],
        ['an element in the sentence', "const a = <Sentence text={t('Paid {amount}')} parts={{ amount: <b>{beansAmount(c)}</b> }} />;", [WORDING]],
        ['one name in two blocks', "function f() { if (a) { const amount = formatHundredths(c); } else { const amount = beansAmount(c); t('Paid {amount}', { amount }); } }", [WORDING]],
        ["a table's function, from its own callers", "const A = { paid: (amount) => t('Paid {amount}', { amount }) }; const B = { paid: (n) => n }; A.paid(beansAmount(c)); B.paid(formatHundredths(c));", [WORDING]],
        ['a key in a table', "const W = { paid: word('Paid {amount}') } as const; t(W.paid, { amount: beansAmount(c) })", [WORDING]],
        ['a field, where following ends', "t('Paid {amount}', { amount: row.amount })", []],
    ]) assert.deepEqual(kinds(source), [expected], how);
});

/** The faults of one sentence: the source that fills it, its English and its translation, with that language's wordings. */
function faultsOf(source, lang, english, form, wordings, handedIn = []) {
    return faultsIn(read([['a.ts', source]]), { words: { [lang]: { ...wordings, [english]: form } } }, handedIn).found.map((f) => `{${f.name}}: ${f.why}`);
}

const KO = { [WORDING]: { other: '콩 {n}개' }, '{amount} Bean|{amount} Beans': { other: '{amount} 콩' } };
const UR = { [WORDING]: { one: '{n} پھلی', other: '{n} پھلیاں' } };
const PAID = 'Paid {amount} to the Commons.';
const BILL = 'You receive {net} of {n} Bean: {rate} goes to the Commons.|You receive {net} of {n} Beans: {rate} goes to the Commons.';
/** debts.ts and repayment-lines.ts as they were: a wording of their own; and as they are. */
const OWN_WORDING = `const beansWords = (c) => tn(c / 100, '{amount} Bean', '{amount} Beans', { amount: formatHundredths(c) }); t('${PAID}', { amount: beansWords(c) });`;
const CORE_WORDING = `t('${PAID}', { amount: beansAmount(c) });`;
/** bills.ts youReceive. */
const BILL_CALL = `const n2 = (c) => formatHundredths(c); tn(c / 100, '${BILL.split('|')[0]}', '${BILL.split('|')[1]}', { net: n2(netOf(c)), n: n2(c), rate: marketFeeRate() });`;

test('the check sees each fault of the second review of #3577', () => {
    // "40 콩를": the ending fits "콩 40개", not the wording the call uses.
    assert.deepEqual(faultsOf(OWN_WORDING, 'ko', PAID, '공유 공간에 {amount}를 지급했어요.', KO), [`{amount}: ${ENDING}`]);
    // "You receive 9.85 of 10": no word for Beans left in the Urdu bill line.
    assert.deepEqual(faultsOf(BILL_CALL, 'ur', BILL, { other: 'آپ کو {n} میں سے {net} ملتی ہیں: {rate} کامنز کو جاتا ہے۔' }, UR), [`{n}: ${NO_WORD}`]);
    // "19.70를": the ending follows a bare number.
    assert.deepEqual(faultsOf(BILL_CALL, 'ko', BILL, { other: '{n} 콩 중 {net}를 받아요: {rate}는 공유지로 가요.' }, KO), [`{net}: ${ENDING}`]);
    // The Korean word itself, with the other ending.
    assert.deepEqual(faultsOf(BILL_CALL, 'ko', BILL, { other: '{n} 콩 중 {net} 콩를 받아요: {rate}는 공유지로 가요.' }, KO), [`{net}: ${ENDING}`]);
    // One sentence, an amount from one call and a figure from another.
    assert.deepEqual(faultsOf(`${CORE_WORDING} t('${PAID}', { amount: formatHundredths(c) });`, 'ko', PAID, '공유 공간에 {amount} 지급했어요.', KO), [`{amount}: ${BOTH}`]);
});

test('the check passes the same sentences put right', () => {
    assert.deepEqual(faultsOf(CORE_WORDING, 'ko', PAID, '공유 공간에 {amount}를 지급했어요.', KO), []);
    assert.deepEqual(faultsOf(OWN_WORDING, 'ko', PAID, '공유 공간에 {amount}을 지급했어요.', KO), []);
    assert.deepEqual(faultsOf(BILL_CALL, 'ur', BILL, { one: 'آپ کو {n} میں سے {net} پھلی ملتی ہے: {rate} کامنز کو جاتا ہے۔', other: 'آپ کو {n} میں سے {net} پھلیاں ملتی ہیں: {rate} کامنز کو جاتا ہے۔' }, UR), []);
    assert.deepEqual(faultsOf(BILL_CALL, 'ko', BILL, { other: '{n} 콩 중 {net} 콩을 받아요: {rate}는 공유지로 가요.' }, KO), []);
});

test('a value from out of sight is asked about, and judged by the line that answers', () => {
    const english = 'Only {amount} is left.';
    const source = `${CORE_WORDING} t('${english}', { amount: row.left });`;
    const asks = (form, handedIn) => faultsOf(source, 'ko', english, form, KO, handedIn);
    assert.deepEqual(asks('{amount}을 남겼어요.'), [`{amount}: ${UNKNOWN}`]);
    assert.deepEqual(asks('{amount} 남았어요.'), []);
    assert.deepEqual(asks('{amount}을 남겼어요.', [[english, 'amount', WORDING, 'a test']]), [`{amount}: ${ENDING}`]);
    assert.deepEqual(asks('{amount}을 남겼어요.', [[english, 'amount', FIGURE, 'a test']]), [`{amount}: ${ENDING}`]);
    assert.deepEqual(asks('{amount}을 남겼어요.', [[english, 'amount', OTHER, 'a test']]), []);
});

test('a whole Russian or Ukrainian amount is not put after a preposition; a bare figure may be', () => {
    const english = 'Lower to {amount}';
    const figure = `t('${english}', { amount: formatHundredths(c) });`;
    const whole = `t('${english}', { amount: beansAmount(c) });`;
    const RU = { [WORDING]: { one: '{n} боб', few: '{n} боба', many: '{n} бобов' } };
    for (const [lang, wrong, right] of [['ru', 'Снизить до {amount}', 'Новый размер: {amount}'], ['uk', 'Знизити до {amount}', 'Новий розмір: {amount}']]) {
        assert.deepEqual(faultsOf(whole, lang, english, wrong, RU), [`{amount}: ${GOVERNED}`]);
        assert.deepEqual(faultsOf(whole, lang, english, right, RU), []);
        assert.deepEqual(faultsOf(figure, lang, english, wrong, RU), []);
    }
});

test('the check sees a second word for Beans beside an amount, and each Korean ending', () => {
    for (const [lang, form] of [
        ['sw', 'Maharagwe {amount} yamehamishwa'], ['ko', '보관된 콩은 {amount}'], ['de', '{amount} Bohnen wurden übertragen'],
        ['ru', 'Бобов {amount} переведено'], ['ja', '{amount}の豆'], ['zh-Hans', '豆子{amount}'],
        // The counter alone is a second word too: "50 顆豆子 顆" (review of #3583).
        ['zh-Hant', '支付 {amount} 顆'], ['zh-Hans', '支付{amount}颗'],
    ]) assert.deepEqual(faultsAt(lang, PAID, form, 'amount', ['40']).filter((w) => w === TWICE), [TWICE], `${lang} ${form}`);
    const ending = (written, rest) => faultsAt('ko', PAID, `{amount}${rest}`, 'amount', written && [written]).length > 0;
    for (const rest of ['으로', '(으)로', '을', '을(를)', '이 있어요', '이(가)', '은', '과', '개', '이었어요']) assert.ok(ending('콩 40개', rest), `콩 40개${rest}`);
    for (const rest of ['로', '를', '가 있어요', '는', ' 이상', '였어요', '만큼']) assert.ok(!ending('콩 40개', rest), `콩 40개${rest}`);
    for (const rest of ['를', '가 있어요', '는', '였어요']) assert.ok(ending('40 콩', rest), `40 콩${rest}`);
    for (const rest of ['을', '이 있어요', '은', '이었어요', '을(를)', ' 남았어요']) assert.ok(!ending('40 콩', rest), `40 콩${rest}`);
    for (const rest of ['를', '을', '가 있어요', '이에요']) assert.ok(ending(null, rest), `a figure and ${rest}`);
    for (const rest of ['을(를)', '이(가)', '만큼', '까지', '개를', ' 콩을']) assert.ok(!ending(null, rest), `a figure and ${rest}`);
});
