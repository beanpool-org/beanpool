/**
 * No web screen puts a sign of its own in front of an amount written as words. In Korean and Swahili the word comes before the
 * number, so a typed sign lands on the word ("+콩 40개"); core's signedBeans puts it on the number (review of #3577, the
 * enterprise page's six places). The phone's twin is apps/native/utils/__tests__/old-android-emoji.test.ts.
 * <BeansAmount sign> is not this: it cuts the words at the figure and writes the sign against the number.
 */
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { beansAmount, setLanguage, signedBeans } from '@beanpool/core';
import { webCatalogFiles } from './web-catalog.test-support';

const SRC = __dirname;
/** Core's and the app's ways of writing an amount as words. */
const AMOUNT = ['beansAmount', 'beansPriceWords'];
/** A sign as typed, a string that is one, or a name that holds one. */
const SIGNED = /[+−]\s*$|['"`][+−]['"`]|\b(sign|direction)\b/;

function sourceFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
        return /\.tsx?$/.test(entry.name) && !/\.(test(-support)?\.tsx?|d\.ts)$/.test(entry.name) ? [full] : [];
    });
}

/** The line numbers where `source` writes a sign in front of one of the AMOUNT calls. */
function typedSigns(source: string, file = 'screen.tsx'): number[] {
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const found: number[] = [];
    const visit = (n: ts.Node) => {
        if (ts.isCallExpression(n) && AMOUNT.includes(n.expression.getText(sf))) {
            const at = n.parent;
            let before = '';
            if (ts.isTemplateSpan(at)) {
                const template = at.parent;
                const i = template.templateSpans.indexOf(at);
                const text = i === 0 ? template.head.text : template.templateSpans[i - 1].literal.text;
                before = text !== '' || i === 0 ? text : template.templateSpans[i - 1].expression.getText(sf);
            } else if (ts.isBinaryExpression(at) && at.right === n && at.operatorToken.kind === ts.SyntaxKind.PlusToken) {
                before = at.left.getText(sf);
            } else if (ts.isJsxExpression(at) && ts.isJsxElement(at.parent)) {
                const siblings = at.parent.children.filter((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces));
                before = siblings[siblings.indexOf(at) - 1]?.getText(sf) ?? '';
            }
            if (SIGNED.test(before)) found.push(sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1);
        }
        ts.forEachChild(n, visit);
    };
    visit(sf);
    return found;
}

afterEach(() => setLanguage('en'));

describe('a sign in front of an amount written as words', () => {
    it.each([
        ['typed as JSX text', 'const a = <div>+{beansAmount(c)}</div>;'],
        ['chosen in braces', "const a = <div>{out ? '−' : '+'}{beansAmount(c)}</div>;"],
        ['on a line of its own', "const a = <div>\n  {n > 0 ? '+' : ''}\n  {beansAmount(n)}\n</div>;"],
        ['in a template', 'const a = `−${beansAmount(c)}`;'],
        ['added to the front', "const a = '+' + beansAmount(c);"],
        ['held in a name', 'const a = `${sign}${beansAmount(c)}`;'],
    ])('the scan sees it %s', (_how, source) => {
        expect(typedSigns(source)).not.toEqual([]);
    });

    it('the scan passes an amount with no sign, and signedBeans', () => {
        expect(typedSigns('const a = <div>Paid {beansAmount(c)}</div>; const b = `- ${x}` + signedBeans(c);')).toEqual([]);
    });

    it('is on no web screen', () => {
        const files = sourceFiles(SRC);
        expect(files.length).toBeGreaterThan(100);
        const found = files.flatMap((file) => typedSigns(fs.readFileSync(file, 'utf8'), file)
            .map((line) => `${path.relative(SRC, file)}:${line}`));
        expect(found).toEqual([]);
    });

    it.each(['ko', 'sw'] as const)('signedBeans puts it on the number in %s, and none on zero', (lang) => {
        setLanguage(lang, webCatalogFiles(lang).map((f) => JSON.parse(fs.readFileSync(f, 'utf8'))));
        for (const [c, sign] of [[4000, '+'], [-4000, '−']] as const) {
            expect(signedBeans(c)).toContain(`${sign}40`);
            expect(signedBeans(c).startsWith(sign)).toBe(false);
        }
        expect(signedBeans(0)).toBe(beansAmount(0));
        expect(signedBeans(-0)).toBe(beansAmount(0));
    });
});
