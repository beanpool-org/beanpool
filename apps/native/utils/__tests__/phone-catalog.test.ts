/**
 * The tests' phone-catalog helper is the phone's own view of its words (#3469). One row per language: the files it reads
 * are the catalogs utils/words-catalogs.ts loads, in the same order, and every sentence in them reads exactly as core's
 * wordsFor gives it from catalogsFor, so a sentence core owns reads as core's, never the phone file's alone.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import { LANGS, PSEUDO_LANG, wordsFor, type UiLang } from '@beanpool/core';
import { catalogsFor } from '../words-catalogs';
import { phoneCatalog, phoneCatalogFiles } from './phone-catalog';

const ALL: UiLang[] = [...LANGS, PSEUDO_LANG];

describe('phoneCatalog reads a language the way the phone does', () => {
    it.each(ALL)('%s: the same catalogs as catalogsFor, in the same order', (lang) => {
        const read = phoneCatalogFiles(lang).map((file) => JSON.parse(fs.readFileSync(file, 'utf8')));
        expect(read).toEqual(catalogsFor(lang));
    });

    it.each(ALL)('%s: every sentence reads as wordsFor(catalogsFor) shows it', (lang) => {
        const words = wordsFor(lang, catalogsFor(lang));
        const mine = phoneCatalog(lang);
        const keys = new Set(catalogsFor(lang).flatMap((catalog) => Object.keys(catalog ?? {})));
        keys.delete('_meta');
        let checked = 0;
        for (const key of keys) {
            const [source, context] = key.split('\u0004');
            if (key.includes('|')) continue; // plural pairs: tn() picks a form from the object; the first case pins the files they come from
            expect(mine[key] ?? source, key).toBe(words.t(source as never, undefined, context)); // every key: t() takes only literals in app code
            checked += 1;
        }
        if (lang === 'en' || lang === PSEUDO_LANG) expect(mine).toEqual({});
        else expect(checked).toBeGreaterThan(100);
    });
});
