/**
 * A language's words as the phone shows them, for tests that look a sentence up to say what a member reads: the
 * catalogs utils/words-catalogs.ts loads, in its order (the phone's own, then core's), merged the way core's wordsFor
 * reads them (a later catalog wins; `_meta` and empty values are skipped). Never the phone's catalog alone: a sentence
 * core owns shows core's words, so a test that read apps/native/words/fr.json alone expected the English where the
 * phone shows core's French (#3469, ledger-words-render).
 *
 * Read from disk with fs, not require, so the tests that count the catalogs Metro would build (language-switch-render)
 * are not disturbed. phone-catalog.test.ts pins the files and their order to catalogsFor's, language by language, and
 * every sentence to what wordsFor gives.
 *
 * Tests about a catalog FILE's own content (unbreakable, your-deals-words, vault-copy-remove-paths) read that file.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

const PHONE_WORDS = path.resolve(__dirname, '../../words');
const CORE_WORDS = path.resolve(__dirname, '../../../../packages/beanpool-core/words');

/** The catalog files the phone loads for `lang`, in its order: none for English and the pseudo-locale `xx`. */
export function phoneCatalogFiles(lang: string): string[] {
    if (lang === 'en' || lang === 'xx') return [];
    return [path.join(PHONE_WORDS, `${lang}.json`), path.join(CORE_WORDS, `${lang}.json`)];
}

const merged = new Map<string, Record<string, unknown>>();

/** Every sentence the phone has for `lang`, keyed as the catalogs are (a context after \u0004, plurals as one|other). */
export function phoneCatalog(lang: string): Record<string, unknown> {
    const cached = merged.get(lang);
    if (cached) return cached;
    const out: Record<string, unknown> = {};
    for (const file of phoneCatalogFiles(lang)) {
        const catalog = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
        for (const [key, value] of Object.entries(catalog)) {
            if (key === '_meta') continue;
            if ((typeof value === 'string' && value.length > 0) || (value !== null && typeof value === 'object')) out[key] = value;
        }
    }
    merged.set(lang, out);
    return out;
}
