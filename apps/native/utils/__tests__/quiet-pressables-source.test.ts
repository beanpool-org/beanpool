/**
 * A touch area that is no target of its own (deciding review of #3580). `accessible={false}` alone is not enough on Android:
 * React Native's Pressable always passes `focusable: focusable !== false`, and a focusable view with a press is a stop for
 * TalkBack and for a keyboard's Tab. So every touch area that says `accessible={false}` says `focusable={false}` with it.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';

const ROOT = path.resolve(__dirname, '../..');
const TOUCH = /^(Pressable|Touchable\w+)$/;

const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === '__tests__' ? [] : files(path.join(dir, e.name))) : e.name.endsWith('.tsx') ? [path.join(dir, e.name)] : []);

/** Each touch area in the app that says `accessible={false}`: where it is, and whether it says `focusable={false}`. */
const quiet = ['app', 'components'].flatMap((d) => files(path.join(ROOT, d))).flatMap((file) => {
    const text = fs.readFileSync(file, 'utf8');
    if (!text.includes('accessible={false}')) return [];
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const found: Array<{ at: string; focusableOff: boolean }> = [];
    const visit = (node: ts.Node) => {
        if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && TOUCH.test(node.tagName.getText())) {
            const says = node.attributes.properties.map((p) => p.getText());
            if (says.includes('accessible={false}')) {
                found.push({ at: `${path.relative(ROOT, file)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`, focusableOff: says.includes('focusable={false}') });
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
});

describe('a touch area that is no target of its own', () => {
    it('says so to Android too', () => {
        expect(quiet.length, 'the scan finds them').toBeGreaterThanOrEqual(6);
        expect(quiet.filter((q) => !q.focusableOff).map((q) => q.at)).toEqual([]);
    });
});
