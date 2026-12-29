/**
 * The dashed 📷 box that adds a photo is a <label> round a file input. An input with `hidden` (display:none) is no Tab
 * stop, and a label isn't one either, so the keyboard could neither reach the box nor open it (review of #3571). The input
 * stays on the page, off the screen (`sr-only`), where Tab reaches it and Enter or Space opens the browser's picker, and the
 * box draws the focus ring.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PostPhotoPicker } from './components/PostPhotoPicker';
import { tabStops } from './components/dialog-focus';

// The one Tailwind rule that matters here, which jsdom has no stylesheet for.
beforeAll(() => { const style = document.createElement('style'); style.textContent = '.hidden { display: none; }'; document.head.append(style); });
afterEach(cleanup);

const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return p.endsWith('.tsx') && !p.endsWith('.test.tsx') ? [p] : [];
});

/** Every <label> holding a file input in one file: where it is, and what keeps the keyboard from it. */
function boxes(rel: string, text: string): { at: string; wrong: string[] }[] {
    const source = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const out: { at: string; wrong: string[] }[] = [];
    const attrs = (el: ts.JsxOpeningLikeElement) => new Map(el.attributes.properties.filter(ts.isJsxAttribute)
        .map((a) => [a.name.getText(source), a.initializer?.getText(source) ?? '']));
    const visit = (node: ts.Node, label: ts.JsxElement | null) => {
        const inLabel = ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === 'label' ? node : label;
        if (inLabel && ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === 'input' && attrs(node).get('type') === '"file"') {
            const input = attrs(node);
            const wrong = [
                ...(input.has('hidden') || /(?<![\w:-])hidden(?![\w-])/.test(input.get('className') ?? '') ? ['its input is hidden'] : []),
                // A box that looks like a button and not a text link needs its ring drawn by itself.
                ...((attrs(inLabel.openingElement).get('className') ?? '').includes('border-dashed')
                    && !attrs(inLabel.openingElement).get('className')!.includes('focus-within:ring') ? ['no focus ring on the box'] : []),
            ];
            out.push({ at: `${rel}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`, wrong });
        }
        ts.forEachChild(node, (child) => visit(child, inLabel));
    };
    visit(source, null);
    return out;
}

describe('the photo box from the keyboard', () => {
    it('is a Tab stop with a name, while there is room for a photo', () => {
        const { container } = render(<PostPhotoPicker photos={[]} onChange={() => {}} />);
        const input = screen.getByLabelText('Add photo');
        expect(tabStops(container)).toContain(input);
    });

    it('every <label> round a file input leaves the input where Tab reaches it, and a dashed box draws its focus', () => {
        const all = files(__dirname).flatMap((f) => boxes(path.relative(__dirname, f).split(path.sep).join('/'), fs.readFileSync(f, 'utf8')));
        // The new listing's box (MapPage), the edit form's (MarketplacePage) and the shared picker, among them.
        for (const rel of ['pages/MapPage.tsx', 'pages/MarketplacePage.tsx', 'components/PostPhotoPicker.tsx']) {
            expect(all.map((b) => b.at.split(':')[0]), rel).toContain(rel);
        }
        expect(all.filter((b) => b.wrong.length).map((b) => `${b.at} ${b.wrong.join(', ')}`)).toEqual([]);
    });
});
