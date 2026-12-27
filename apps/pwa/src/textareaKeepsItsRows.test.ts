/**
 * The note box of a sheet keeps its rows (walk of 27 Dec, row I). A textarea is a scroll box, so a flex column with a
 * height cap may squeeze it below its rows; one rule in index.css stops that for every sheet. jsdom lays nothing out, so
 * e2e/member-sheet-shots.mjs measures the height in a real browser; this holds the rule in the CI run.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

describe('a textarea in a sheet keeps its rows', () => {
    it('index.css tells every textarea not to shrink, at a weight a row composer\'s flex-1 still beats', () => {
        const css = readFileSync(path.join(__dirname, 'index.css'), 'utf8');
        expect(css).toMatch(/^textarea \{\s*flex-shrink: 0;\s*\}/m);
    });
});
