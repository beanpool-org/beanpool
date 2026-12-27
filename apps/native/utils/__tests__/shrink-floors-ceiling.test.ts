/**
 * No new shrink-to-fit below 0.85 (DESIGN-looks-colour-roles §5.2, rule 9): words shrunk further are too small to read.
 * The older uses are counted here, and the count may only fall. The main tab bar and the in-page switches are out of it.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const CEILING = 114;

function files(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) return e.name === 'node_modules' || e.name === '__tests__' ? [] : files(p);
        return e.name.endsWith('.tsx') ? [p] : [];
    });
}

describe('shrink-to-fit floors on the phone', () => {
    it(`no more than ${CEILING} uses shrink words below 0.85 (lower the ceiling as they go)`, () => {
        const low = ['app', 'components', 'tools'].flatMap((d) => (fs.existsSync(path.join(ROOT, d)) ? files(path.join(ROOT, d)) : []))
            .flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/minimumFontScale=\{([\d.]+)\}/g)].filter((m) => Number(m[1]) < 0.85));
        expect(low.length).toBeLessThanOrEqual(CEILING);
    });
});
