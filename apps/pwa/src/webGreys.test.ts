/**
 * No pale grey words and no typed status colours in the web app's screens (looks and colour roles, slice S4; Marty,
 * 27 Dec 2026).
 *
 * `text-nature-300`, `-400` and `-500` are one value in every look, so on Light's white and oat they read at 1.7 to 3.3:1.
 * A screen names a role instead: `text-text-muted` (quiet words), `text-text-secondary`, or `var(--bp-ink-danger)`,
 * `-warning`, `-success` for a state. A `dark:` twin in one of those steps is left alone: the dark looks draw it on their
 * own dark grounds (`dark:text-nature-500` excepted, which is under AA there too).
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const SRC = __dirname;

/** A typed hex that stays, each on a ground that is the same in every look: [file, a piece of its line, why]. */
const FIXED_GROUND: [string, string, string][] = [
    ['pages/WelcomePage.tsx', "color: '#b91c1c' }}>{pairingDigitsNote}", 'on the pairing card, white in every look for its QR code (6.5:1)'],
    ['pages/WelcomePage.tsx', "color: pairingSecondsLeft < 20 ? '#dc2626' : '#047857'", 'the same white card (4.8:1 and 5.5:1)'],
    ['pages/WelcomePage.tsx', "color: '#047857' }}>{t('Device Linked Successfully!')}", 'the same white card (5.5:1)'],
    ['main.tsx', "color: '#ff6b6b',", "the crash screen's error text, on its own #1a1a1a box"],
    ['pages/MapPage.tsx', "isPaused ? '#f59e0b' : '#e06d53'", "a paused enterprise's pin edge on the map's tiles: a mark, round its own dark fill"],
    ['pages/MapPage.tsx', 'background: #b45309; color: #fef3c7;', "the pin's PAUSED badge, on its own amber fill in every look (4.6:1)"],
    ['pages/MapPage.tsx', 'border: 1px solid #f59e0b; white-space: nowrap;', "that badge's edge"],
    ['components/ListingLocationField.tsx', 'background:#047857;border-radius:50%', "a pin on the map's tiles: a mark, not words"],
];

/** Marks in `dark:text-nature-500`, which need 3:1 and not 4.5: [file, a piece of its line]. */
const DARK_500_MARKS: [string, string][] = [
    ['pages/PublicProfilePage.tsx', '"text-text-muted dark:text-nature-500"}>{star <= reviewStars'],
    ['pages/MarketplacePage.tsx', '"text-text-muted dark:text-nature-500"}>{star <= reviewStars'],
];

/** Raw Tailwind shade classes in screens, counted 29 Dec 2026. It may only fall: lower it when a change removes some. */
const RAW_SHADE_CEILING = 2340;

const POINTER = /(?<![\w:-])cursor-pointer(?![\w-])/;
/** The cursors the stylesheet writes before .cursor-pointer, so it beats them on one element. */
const BEATEN_CURSOR = /(?<![\w:-])cursor-(?:auto|default|not-allowed)(?![\w-])/;

/** Class strings that always hold cursor-pointer and choose a cursor it beats, as `rel:line`. */
function deadCursors(rel: string, text: string): string[] {
    const source = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const out: string[] = [];
    const visit = (node: ts.Node) => {
        if (ts.isTemplateExpression(node)) {
            const always = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(' ');
            const chosen = node.templateSpans.map((s) => s.expression.getText(source)).join(' ');
            if (POINTER.test(always) && BEATEN_CURSOR.test(chosen)) out.push(`${rel}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`);
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return out;
}

/** A class in one of the pale steps: its variants, and its step. */
const GREY = /(?<![\w-])((?:[\w\-[\]=&]+:)*)text-nature-(300|400|500)(?![\d])/g;
/** Red, amber, orange and green typed as a hex: what a status is painted in. */
const STATUS_HEX = /#(?:ef4444|dc2626|b91c1c|991b1b|f87171|fca5a5|ff6b6b|f59e0b|d97706|b45309|fbbf24|eab308|f97316|10b981|059669|047857|22c55e|16a34a|15803d|34d399)(?![0-9a-f])/i;
/** `/NN` on a class whose colour is a variable compiles to nothing. */
const STRENGTH_ON_A_ROLE = /(?<![\w-])(?:text|bg|border|ring|fill|stroke|from|via|to|decoration|outline|accent|caret|divide|placeholder|shadow)-(?:bp-[a-z-]+|text-(?:primary|secondary|muted)|bg-(?:primary|secondary|card|input|hover)|border-(?:primary|secondary|input))\/(?:\d|\[)/;
/** A hover ink that leaves a muted word as it was. */
const FLAT_HOVER = /(?<![\w:-])hover:text-nature-(?:600|700)(?!\d)/;
const RAW_SHADE = /(?<![\w-])(?:text|bg|border(?:-[trblxyse])?|ring(?:-offset)?|from|via|to|fill|stroke|decoration|outline|accent|caret|divide|placeholder|shadow)-(?:emerald|red|amber|zinc|violet|blue|slate|gray|stone|neutral|green|yellow|orange|purple|indigo|sky|cyan|teal|rose|pink|fuchsia|lime)-(?:50|[1-9]00|950)(?!\d)/g;

const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$|test-support/.test(e.name) ? [p] : [];
});
const SOURCES = files(SRC).map((file) => ({ rel: path.relative(SRC, file).split(path.sep).join('/'), text: fs.readFileSync(file, 'utf8') }));

/** The pale grey words one line draws, as `rel:line class`. */
function greys(rel: string, line: string, n: number): string[] {
    return [...line.matchAll(GREY)]
        .filter(([, variants, step]) => !variants.split(':').includes('dark')
            || (step === '500' && !DARK_500_MARKS.some(([f, piece]) => f === rel && line.includes(piece))))
        .map(([cls]) => `${rel}:${n} ${cls}`);
}

/** A status hex one line of a screen types, but for the fixed grounds. `.ts` files hold no screen. */
function statusHex(rel: string, line: string, n: number): string[] {
    if (!rel.endsWith('.tsx') || !STATUS_HEX.test(line)) return [];
    return FIXED_GROUND.some(([f, piece]) => f === rel && line.includes(piece)) ? [] : [`${rel}:${n} ${STATUS_HEX.exec(line)![0]}`];
}

const found = (rel: string, text: string) => text.split('\n').flatMap((line, i) => [...greys(rel, line, i + 1), ...statusHex(rel, line, i + 1)]);

describe("the web's screens name a colour role for quiet words and states", () => {
    it('no word in text-nature-300/400/500 and no status hex in any screen', () => {
        expect(SOURCES.flatMap((s) => found(s.rel, s.text))).toEqual([]);
    });

    it('every exception still matches a line: delete it when it does not', () => {
        const stale = [...FIXED_GROUND, ...DARK_500_MARKS]
            .filter(([rel, piece]) => !SOURCES.find((s) => s.rel === rel)?.text.includes(piece));
        expect(stale).toEqual([]);
    });

    it('can fail: the shapes this slice removed are all seen', () => {
        const at = (line: string) => [...greys('x.tsx', line, 1), ...statusHex('x.tsx', line, 1)].length;
        expect(at('className="text-nature-400"')).toBe(1);
        expect(at('className="text-nature-500 dark:text-nature-400"')).toBe(1);
        expect(at('className="placeholder:text-nature-400 hover:text-nature-300"')).toBe(2);
        expect(at('className="text-text-muted dark:text-nature-500"')).toBe(1);
        expect(at("style={{ color: '#ef4444' }}")).toBe(1);
        expect(at('className="text-text-muted dark:text-nature-300 dark:hover:text-nature-400 text-nature-600"')).toBe(0);
        expect(at("style={{ color: 'var(--bp-ink-danger)' }}")).toBe(0);
    });

    it('a quiet word darkens under the pointer: not nature-600 or -700, which are no darker than the muted ink', () => {
        expect('text-text-muted hover:text-nature-700').toMatch(FLAT_HOVER);
        expect('text-text-muted hover:text-nature-900 dark:hover:text-nature-700').not.toMatch(FLAT_HOVER);
        expect(SOURCES.flatMap((s) => s.text.split('\n')
            .flatMap((line, i) => (line.includes('text-text-muted') && FLAT_HOVER.test(line) ? [`${s.rel}:${i + 1}`] : [])))).toEqual([]);
    });

    it('no cursor-pointer beside a chosen not-allowed or default cursor: Tailwind writes .cursor-pointer later, so it wins', () => {
        const at = (line: string) => deadCursors('x.tsx', line).length;
        expect(at("<a className={`underline cursor-pointer ${busy ? 'cursor-not-allowed' : ''}`} />")).toBe(1);
        expect(at("<a className={`${busy ? 'cursor-default' : ''} underline\n cursor-pointer`} />")).toBe(1);
        expect(at("<a className={`underline ${busy ? 'cursor-not-allowed' : 'cursor-pointer'}`} />")).toBe(0);
        expect(at("<a className={`cursor-pointer disabled:cursor-default ${busy ? 'cursor-wait' : ''}`} />")).toBe(0);
        expect(SOURCES.filter((s) => s.rel.endsWith('.tsx')).flatMap((s) => deadCursors(s.rel, s.text))).toEqual([]);
    });

    it('no /NN strength on a bp- or text role class: it compiles to nothing', () => {
        expect('text-text-muted/70').toMatch(STRENGTH_ON_A_ROLE);
        expect('bg-bp-danger-fill/[0.5]').toMatch(STRENGTH_ON_A_ROLE);
        expect(SOURCES.flatMap((s) => s.text.split('\n')
            .flatMap((line, i) => (STRENGTH_ON_A_ROLE.test(line) ? [`${s.rel}:${i + 1} ${line.trim()}`] : [])))).toEqual([]);
    });

    it('raw Tailwind shade classes in screens: no more than counted', () => {
        const count = SOURCES.filter((s) => s.rel.endsWith('.tsx')).reduce((n, s) => n + (s.text.match(RAW_SHADE)?.length ?? 0), 0);
        expect(count).toBeLessThanOrEqual(RAW_SHADE_CEILING);
    });
});
