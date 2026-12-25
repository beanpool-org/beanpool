/**
 * The tests' web-catalog helper is the web app's own view of its words (#3469). One row per language: language.ts loads
 * the same two catalogs in the same order (this app's, then core's, core winning), and every sentence in them reads
 * exactly as core's wordsFor gives it, so a sentence core owns reads as core's, never the web file's alone.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { LANGS, wordsFor } from '@beanpool/core';
import { webCatalog, webCatalogFiles } from './web-catalog.test-support';

const LANGUAGE_TS = fs.readFileSync(path.resolve(__dirname, 'lib/language.ts'), 'utf8');
const OTHERS = LANGS.filter((lang) => lang !== 'en');

describe('webCatalog reads a language the way the web app does', () => {
    it('language.ts hands setLanguage its own catalog first and core\'s second', () => {
        expect(LANGUAGE_TS).toContain('setLanguage(lang, [app.default, core.default]);');
    });

    it.each(OTHERS)('%s: language.ts loads this app\'s catalog, then core\'s, the two files webCatalog reads', (lang) => {
        const line = LANGUAGE_TS.split('\n').find((l) => l.includes(`import('../../words/${lang}.json')`));
        expect(line, `language.ts loads words/${lang}.json`).toBeTruthy();
        expect(line!.indexOf(`import('../../words/${lang}.json')`)).toBeLessThan(line!.indexOf(`import('@beanpool/core/words/${lang}.json')`));
        expect(webCatalogFiles(lang).map((file) => path.relative(path.resolve(__dirname, '../../..'), file))).toEqual([`apps/pwa/words/${lang}.json`, `packages/beanpool-core/words/${lang}.json`]);
    });

    it.each(OTHERS)('%s: every sentence reads as wordsFor(app, core) shows it', (lang) => {
        const catalogs = webCatalogFiles(lang).map((file) => JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>);
        const words = wordsFor(lang, catalogs);
        const mine = webCatalog(lang);
        const keys = new Set(catalogs.flatMap((catalog) => Object.keys(catalog)));
        keys.delete('_meta');
        let checked = 0;
        for (const key of keys) {
            if (key.includes('|')) continue; // plural pairs: tn() picks a form from the object; the row above pins their files
            const [source, context] = key.split('\u0004');
            expect(mine[key] ?? source, key).toBe(words.t(source as never, undefined, context)); // every key: t() takes only literals in app code
            checked += 1;
        }
        expect(checked).toBeGreaterThan(100);
    });

    it('English and the pseudo-locale load no catalog', () => {
        expect(webCatalog('en')).toEqual({});
        expect(webCatalog('xx')).toEqual({});
    });
});
