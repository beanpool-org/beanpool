import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import ts from 'typescript';

/**
 * No screen types its own pair of colours for light and dark (DESIGN-looks-colour-roles §3.2, slice S5; Marty, 27 Dec 2026):
 * `theme === 'dark' ? '#4b5563' : '#d1d5db'` cannot tell Classic from Dark and skips the library's contrast tests. A screen
 * names a token (`colors.border.field`), and constants/colors.ts gives it each look's value from core's brand-colours.ts.
 *
 * A typed switch here is a `?:` whose condition asks light or dark (`theme`, `scheme`, `dark`, `isDark`, `isLight`) and whose
 * two sides are BOTH typed: a colour written out, or a `palette.x` step. The only ones left are the three in the protected
 * map.tsx, which only Marty edits.
 */
const NATIVE_ROOT = join(__dirname, '..', '..');
const DIRS = ['app', 'components', 'tools', 'utils', 'hooks', 'constants', 'services'];
const ALLOWED: Record<string, number> = { 'app/(tabs)/map.tsx': 3 };

const ASKS_SCHEME = /\b(theme|scheme)\s*[!=]==?\s*['"](dark|light)['"]|\b(isDark|dark|isLight)\b/;
const COLOUR = /^(#[0-9a-fA-F]{3,8}|rgba?\(.*\)|white|black)$/;

/** A side that names no token: a colour written out, a palette step, or a choice or fallback holding one. */
function typed(node: ts.Expression): boolean {
    let n = node;
    while (ts.isParenthesizedExpression(n) || ts.isAsExpression(n)) n = n.expression;
    if (ts.isStringLiteralLike(n)) return COLOUR.test(n.text);
    if (ts.isPropertyAccessExpression(n)) return ts.isIdentifier(n.expression) && n.expression.text === 'palette';
    if (ts.isConditionalExpression(n)) return typed(n.whenTrue) || typed(n.whenFalse);
    if (ts.isBinaryExpression(n)) return typed(n.left) || typed(n.right);
    return false;
}

/** The line of every typed light/dark switch in one source. */
export function typedSwitches(text: string, file = 'x.tsx'): number[] {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const lines: number[] = [];
    const visit = (n: ts.Node) => {
        if (ts.isConditionalExpression(n) && ASKS_SCHEME.test(n.condition.getText(sf)) && typed(n.whenTrue) && typed(n.whenFalse)) {
            lines.push(sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1);
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return lines;
}

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (name === 'node_modules' || name === '__tests__') return [];
        if (statSync(path).isDirectory()) return sources(path);
        return /\.tsx?$/.test(name) ? [path] : [];
    });
}

describe('typed light/dark colour switches', () => {
    it('are only the protected map\'s three: every other screen names a token', () => {
        const over: string[] = [];
        let read = 0;
        for (const file of DIRS.map((d) => join(NATIVE_ROOT, d)).filter((d) => existsSync(d)).flatMap(sources)) {
            read += 1;
            const name = relative(NATIVE_ROOT, file).split(sep).join('/');
            const lines = typedSwitches(readFileSync(file, 'utf8'), name);
            if (lines.length > (ALLOWED[name] ?? 0)) over.push(...lines.map((line) => `${name}:${line}`));
        }
        expect(read, 'the scan is not reading the app').toBeGreaterThan(200);
        expect(over, 'name a token from constants/colors.ts (add one there, from core\'s library, if none fits)').toEqual([]);
    });

    it('sees each way of writing one, and leaves tokens alone', () => {
        const found = typedSwitches([
            `const a = theme === 'dark' ? '#4b5563' : '#d1d5db';`,
            `const b = theme === 'dark' ? palette.violet300 : '#7c3aed';`,
            `const c = isDark ? 'rgba(0,0,0,0.5)' : 'white';`,
            `const d = dark ? palette.blue400 : (palette.blue600 || '#2563eb');`,
            `const e = theme !== 'light' ? palette.gray700 : palette.gray300;`,
            // Not typed: a token on either side, a test that asks something else, and sides that are not colours.
            `const f = theme === 'dark' ? colors.surface.subtle : palette.gray100;`,
            `const g = active ? '#ffffff' : '#000000';`,
            `const h = theme === 'dark' ? 'light' : 'dark';`,
        ].join('\n'));
        expect(found).toEqual([1, 2, 3, 4, 5]);
    });
});
