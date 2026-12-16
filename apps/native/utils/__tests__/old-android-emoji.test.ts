/**
 * No colour mark the phone shows may be an emoji that Android 8 can't draw (phone walk, 6 Dec 2026, Old_Phone_API_26: the
 * New Post toggles read "▯ Offer" and "▯ Need"). The coloured circles and squares 🟠 🟡 🟢 🟣 🟤 🟥 🟦 🟧 🟨 🟩 🟪 🟫
 * (U+1F7E0 to U+1F7EB) are Unicode 12, 2019; Android 8's emoji font is older and draws each as an empty box. The app
 * supports Android 8 (API 26, memory product-audience-small-screens). components/DotMark.tsx draws a coloured "●" instead;
 * 🔴 🔵 ⚪ ⚫ ✅ are Unicode 6 or older and stay.
 *
 * Closes the class rather than the two toggles: every string and JSX text in the phone's own code (comments may name the
 * glyphs), and every key and translation in the phone's word catalogs.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import ts from 'typescript';
import { DOT } from '../dot-mark';

const NATIVE = path.join(__dirname, '..', '..');
const NEWER = /[\u{1F7E0}-\u{1F7EB}]/u;

function sourceFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of fs.readdirSync(path.join(NATIVE, dir), { withFileTypes: true })) {
        const rel = path.posix.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
            out.push(...sourceFiles(rel));
        } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(rel);
    }
    return out;
}

/** Every string literal, template piece and JSX text in a file that holds a newer glyph, as "file:line text". */
function newerInStrings(rel: string): string[] {
    const text = fs.readFileSync(path.join(NATIVE, rel), 'utf8');
    if (!NEWER.test(text)) return [];
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const out: string[] = [];
    const visit = (n: ts.Node) => {
        const shown = ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)
            ? (n as ts.LiteralLikeNode).text
            : ts.isJsxText(n) ? n.text : null;
        if (shown != null && NEWER.test(shown)) out.push(`${rel}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${shown.trim()}`);
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return out;
}

describe('no Unicode-12 colour emoji anywhere the phone draws words (Android 8 shows a box)', () => {
    it('the scan sees the glyphs it looks for, and passes the dot that replaces them', () => {
        expect(NEWER.test('🟢 Offer')).toBe(true);
        expect(NEWER.test('🟠 Need')).toBe(true);
        expect(NEWER.test('🟡')).toBe(true);
        expect(NEWER.test('🟫')).toBe(true);
        for (const older of ['🔴', '🔵', '⚪', '⚫', '✅', '⚠️', DOT]) expect(NEWER.test(older), older).toBe(false);
        expect(DOT).toBe('●');
    });

    it("none in the phone's code: app, components, utils, tools, constants", () => {
        const files = ['app', 'components', 'utils', 'tools', 'constants'].flatMap(sourceFiles);
        expect(files.length).toBeGreaterThan(300);
        expect(files.flatMap(newerInStrings)).toEqual([]);
    });

    it("none in the phone's word catalogs, keys or translations", () => {
        const dir = path.join(NATIVE, 'words');
        const catalogs = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
        expect(catalogs.length).toBeGreaterThanOrEqual(20);
        const found: string[] = [];
        for (const f of catalogs) {
            const words = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Record<string, string>;
            for (const [key, value] of Object.entries(words)) {
                if (NEWER.test(key) || NEWER.test(String(value))) found.push(`${f}: ${key}`);
            }
        }
        expect(found).toEqual([]);
    });
});
