/**
 * Android 8 draws every picture the phone shows (design SM12, phone walk 23 Dec A5). The app supports Android 8 (API 26)
 * and carries no emoji font of its own, so a picture newer than that phone's font (Emoji 5.0) is an empty box: "▯ Make a
 * window" (walk, 23 Dec), "▯ Offer" (6 Dec).
 *
 * Which pictures are newer comes from old-android-emoji-table.json, made from Unicode's emoji-test.txt by
 * scripts/old-android-emoji-table.mjs (its source and version are written in the table).
 *
 * Closes the class: every string and JSX text in the phone's own code and in core (the words the phone shows from there;
 * comments may name the glyphs), and every key and translation in both word catalogs. The one picture allowed is 🫘, the
 * Beans sign, and only where the words layer can write it out on an old phone (utils/beans-words.ts): inside a sentence
 * handed to t(), tn(), word() or wordn().
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import ts from 'typescript';

import { BEANS_SIGN, PER_ITEM_WORDS, setLanguage, setSentenceAdapter, t, tn } from '@beanpool/core';
import table from './old-android-emoji-table.json';
import { newerPictures, type NewerThanAndroid8 } from './old-android-emoji-match';
import { DOT } from '../dot-mark';
import { beansBeforeFigure, beansSign, drawWordsThisPhoneCan, sentenceThisPhoneDraws, BEANS_EMOJI_API } from '../beans-words';
import { catalogsFor } from '../words-catalogs';

const NATIVE = path.join(__dirname, '..', '..');
const ROOT = path.join(NATIVE, '..', '..');
const CORE = path.join(ROOT, 'packages', 'beanpool-core');
const TABLE = table as unknown as NewerThanAndroid8;
const newer = (text: string) => newerPictures(TABLE, text);
const OLD = { os: 'android', api: 26 };

function sourceFiles(dir: string): string[] {
    if (!fs.existsSync(dir)) return [];
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (['__tests__', 'node_modules', 'dist', 'build'].includes(entry.name)) continue;
            out.push(...sourceFiles(full));
        } else if (/\.tsx?$/.test(entry.name) && !/\.(test\.tsx?|d\.ts)$/.test(entry.name)) out.push(full);
    }
    return out;
}

/** Which arguments of the words calls are sentences: what the words layer can rewrite. */
const SENTENCE_ARGUMENTS: Record<string, number[]> = { t: [0], word: [0], tn: [1, 2], wordn: [0, 1] };

function isSentence(node: ts.Node): boolean {
    let at = node;
    while (at.parent && (ts.isConditionalExpression(at.parent) || ts.isParenthesizedExpression(at.parent))) at = at.parent;
    const call = at.parent;
    if (!call || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return false;
    return (SENTENCE_ARGUMENTS[call.expression.text] ?? []).includes(call.arguments.indexOf(at as ts.Expression));
}

/** Every string literal, template piece and JSX text in a file that Android 8 would box, as "file:line pictures". */
function boxedStrings(file: string): string[] {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    const text = fs.readFileSync(file, 'utf8');
    if (newer(text).length === 0) return [];
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const out: string[] = [];
    const visit = (n: ts.Node) => {
        const shown = ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)
            ? (n as ts.LiteralLikeNode).text
            : ts.isJsxText(n) ? n.text : null;
        if (shown != null) {
            let found = newer(shown);
            // The sign itself, named once in core so a card can put its Beans picture where it stands.
            const theSign = shown === BEANS_SIGN && ts.isVariableDeclaration(n.parent) && n.parent.name.getText() === 'BEANS_SIGN';
            if (theSign || isSentence(n)) found = found.filter((p) => p !== BEANS_SIGN);
            if (found.length) out.push(`${rel}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${found.join(' ')}`);
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
}

type Entry = string | Record<string, string>;
function catalog(file: string): [string, Entry][] {
    const words = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, Entry>;
    return Object.entries(words).filter(([key]) => key !== '_meta');
}

/** Where English puts the sign beside a number, or alone in brackets, it is the unit and the old phone must still say it. */
const UNIT = /\{(n|amount|price|balance|credit|goal|raised)\}\s*🫘|🫘\s*\{(n|amount|price|balance|credit|goal|raised)\}|[(（]\s*🫘\s*[)）]/u;

afterEach(() => setLanguage('en'));

describe('the table of pictures newer than Android 8', () => {
    it('names its source', () => {
        expect(TABLE.source.url).toBe('https://unicode.org/Public/emoji/latest/emoji-test.txt');
        expect(Number(TABLE.source.version)).toBeGreaterThanOrEqual(18);
        expect(TABLE.source.dated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('catches each newer kind: a picture of its own, a joined one, a newer skin tone', () => {
        const caught = [
            '🟠', '🟫', // Emoji 12: the coloured dots
            '🧭', '🧰', '🧺', '🧾', '🥬', '🧱', '🦽', // 11 and 12
            '🫘', '🪟', '🪪', '🛻', // 13 and 14
            '♟️', // an old character that became a picture in 11
            '🧑‍🌾', '🏳️‍⚧️', '🐈‍⬛', '❤️‍🔥', // joined from older ones
            '🤝🏽', '👨🏻‍❤️‍👨🏼', '🧑🏽‍🌾',
        ];
        for (const picture of caught) expect(newer(`a ${picture} b`), picture).not.toEqual([]);
    });

    it('passes what Android 8 draws, and the pictures the app uses in their place', () => {
        const older = [
            '🔴', '🔵', '⚪', '⚫', '✅', '⚠️', DOT, '🧑', '👨‍👩‍👧', '👩🏽‍🌾', '🏴󠁧󠁢󠁥󠁮󠁧󠁿', '🇦🇺', '1️⃣', '👍🏿',
            '📜', '📨', '🎯', '🎫', '❓', '👀', '🛠️', '🖼️', '🏷️', '📃', '🦉', '🦁', '🌿', '🌱',
        ];
        for (const picture of older) expect(newer(picture), picture).toEqual([]);
    });
});

describe('nothing the phone draws is a picture Android 8 lacks', () => {
    it("in the phone's code", () => {
        const files = ['app', 'components', 'utils', 'tools', 'constants', 'services', 'modules'].flatMap((d) => sourceFiles(path.join(NATIVE, d)));
        expect(files.length).toBeGreaterThan(300);
        expect(files.flatMap(boxedStrings)).toEqual([]);
    });

    it('in core, whose words and pictures the phone shows (the Pricing Guide, archetypes, tools, the garden)', () => {
        const files = sourceFiles(path.join(CORE, 'src'));
        expect(files.length).toBeGreaterThan(200);
        expect(files.flatMap(boxedStrings)).toEqual([]);
    });

    it("in the titles the server writes for a member's bell", () => {
        const file = path.join(ROOT, 'apps', 'server', 'src', 'engine', 'moderation-notices.ts');
        expect(boxedStrings(file)).toEqual([]);
    });

    it('and a unit written ahead of its number follows it once it is a word ("40 Beans", never "Beans 40")', () => {
        const ahead = ['app', 'components', 'utils', 'tools', 'constants', 'services', 'modules']
            .flatMap((d) => sourceFiles(path.join(NATIVE, d)))
            .filter((file) => /beansSign\(\)\}[ \t]*\$?\{/.test(fs.readFileSync(file, 'utf8')))
            .map((file) => path.basename(file));
        expect(ahead).toEqual([]);
    });

    it("in both word catalogs, keys and translations, as an old phone writes them", () => {
        const found: string[] = [];
        for (const dir of [path.join(NATIVE, 'words'), path.join(CORE, 'words')]) {
            const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
            expect(files.length).toBeGreaterThanOrEqual(20);
            for (const f of files) {
                const lang = f.replace('.json', '');
                const entries = catalog(path.join(dir, f));
                const beans = String(catalog(path.join(NATIVE, 'words', f)).find(([k]) => k === 'Beans')?.[1] ?? 'Beans');
                const word = (source: string) => (source === 'Beans' ? beans : source);
                for (const [key, value] of entries) {
                    const english = key.split('\u0004')[0].split('|')[0];
                    const forms = typeof value === 'string' ? [value] : Object.values(value);
                    for (const form of [english, ...forms]) {
                        const drawn = sentenceThisPhoneDraws(form, english, word, OLD);
                        const boxed = newer(drawn);
                        // The per-item card's short phrases keep the sign: BeansText draws the Beans picture there.
                        const asPicture = Object.values(PER_ITEM_WORDS).some((w) => typeof w !== 'string' && w.one === english);
                        if (boxed.some((p) => p !== BEANS_SIGN || !asPicture)) found.push(`${lang}: ${key} → ${drawn}`);
                        else if (!asPicture && UNIT.test(form) && !drawn.includes(beans)) found.push(`${lang}: the unit is gone from ${key} → ${drawn}`);
                    }
                }
            }
        }
        expect(found).toEqual([]);
    });
});

describe('the Beans sign on a phone whose font lacks it', () => {
    beforeAll(() => drawWordsThisPhoneCan(OLD));
    afterAll(() => {
        drawWordsThisPhoneCan({ os: '', api: NaN });
        setSentenceAdapter(undefined);
    });

    it('is written as Beans beside a number, and left out where it is decoration', () => {
        expect(t('Balance {amount} 🫘', { amount: 40 })).toBe('Balance 40 Beans');
        expect(t('Current estimate: 🫘 {price}', { price: 12 })).toBe('Current estimate: 12 Beans');
        expect(t('Amount (🫘)')).toBe('Amount (Beans)');
        expect(t('PRICE (🫘 BEANS)')).toBe('PRICE (BEANS)');
        expect(t('🫘 Beans only')).toBe('Beans only');
        expect(t("You're already in! 🫘")).toBe("You're already in!");
        expect(beansSign()).toBe('Beans');
    });

    it('follows a figure it stood ahead of, and stays ahead of it where the phone draws it', () => {
        expect(beansBeforeFigure('40')).toBe('40 Beans');
        expect(beansBeforeFigure('40', { os: 'android', api: BEANS_EMOJI_API })).toBe(`${BEANS_SIGN} 40`);
    });

    it("is written in the reader's language, and a member's own text is never touched", () => {
        setLanguage('de', catalogsFor('de'));
        expect(t('Balance {amount} 🫘', { amount: 40 })).toBe('Saldo 40 Bohnen');
        expect(t('{name} · {amount} 🫘', { name: 'Ada 🫘', amount: 3 }, "a keeper's backing")).toBe('Ada 🫘 · 3 Bohnen');
        expect(beansSign()).toBe('Bohnen');
    });

    it("stays in the per-item card's short phrases, where the card draws the Beans picture", () => {
        expect(tn(300, PER_ITEM_WORDS.eachShort.one, PER_ITEM_WORDS.eachShort.other)).toBe(`300 ${BEANS_SIGN} each`);
    });

    it('stays as it is from Android 13 and on an iPhone', () => {
        for (const phone of [{ os: 'android', api: BEANS_EMOJI_API }, { os: 'ios', api: 15 }]) {
            expect(sentenceThisPhoneDraws('{amount} 🫘', '{amount} 🫘', (w) => w, phone)).toBe('{amount} 🫘');
            expect(beansSign(phone)).toBe(BEANS_SIGN);
        }
    });
});

describe('the phone hands the words layer its own version', () => {
    it('as the language provider loads, before any screen draws', () => {
        const source = fs.readFileSync(path.join(NATIVE, 'components', 'LanguageProvider.tsx'), 'utf8');
        expect(source).toMatch(/^drawWordsThisPhoneCan\(thisPhone\(\)\);$/m);
    });

    it('and every other set of words the phone makes (`wordsFor`, what `useT` gives a screen) takes the same rule', () => {
        const calls = ['app', 'components', 'utils', 'tools', 'constants', 'services', 'modules']
            .flatMap((d) => sourceFiles(path.join(NATIVE, d)))
            .flatMap((file) => [...fs.readFileSync(file, 'utf8').matchAll(/\bwordsFor\((?!\))[^\n;]*/g)].map((m) => `${path.basename(file)}: ${m[0]}`));
        expect(calls.length).toBeGreaterThan(0);
        expect(calls.filter((call) => !call.includes('sentenceThisPhoneDraws'))).toEqual([]);
    });
});

describe('a button grows with its words', () => {
    it('the sign buttons take their width from the button, so the height fits every line ("Make a window sign (A4)")', () => {
        const source = fs.readFileSync(path.join(NATIVE, 'components', 'BeansSignButtons.tsx'), 'utf8');
        expect(source).toMatch(/btnText: \{ alignSelf: 'stretch'/);
        expect(source).toMatch(/btn: \{\s*minHeight: 48/);
        expect(source).not.toMatch(/numberOfLines|\bheight: \d/);
    });
});
