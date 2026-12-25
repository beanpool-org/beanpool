/**
 * A language's words as the web app shows them, for tests that look a sentence up to say what a member reads: the
 * catalogs src/lib/language.ts loads, in its order (this app's own, then core's: setLanguage(lang, [app, core])),
 * merged the way core's wordsFor reads them (a later catalog wins; `_meta` and empty values are skipped). Never the web
 * catalog alone: a sentence core owns shows core's words (#3469: a phone test that read its own catalog alone expected
 * the English where the app shows core's French; the web's tests had the same shape).
 *
 * web-catalog.test.ts pins the files and their order to language.ts's, language by language, and every sentence to
 * what wordsFor gives. Tests about a catalog FILE's own content read that file.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

const WEB_WORDS = path.resolve(__dirname, '../words');
const CORE_WORDS = path.resolve(__dirname, '../../../packages/beanpool-core/words');

/** The catalog files the web app loads for `lang`, in its order: none for English and the pseudo-locale `xx`. */
export function webCatalogFiles(lang: string): string[] {
    if (lang === 'en' || lang === 'xx') return [];
    return [path.join(WEB_WORDS, `${lang}.json`), path.join(CORE_WORDS, `${lang}.json`)];
}

const merged = new Map<string, Record<string, unknown>>();

/** Every sentence the web app has for `lang`, keyed as the catalogs are (a context after \u0004, plurals as one|other). */
export function webCatalog(lang: string): Record<string, unknown> {
    const cached = merged.get(lang);
    if (cached) return cached;
    const out: Record<string, unknown> = {};
    for (const file of webCatalogFiles(lang)) {
        const catalog = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
        for (const [key, value] of Object.entries(catalog)) {
            if (key === '_meta') continue;
            if ((typeof value === 'string' && value.length > 0) || (value !== null && typeof value === 'object')) out[key] = value;
        }
    }
    merged.set(lang, out);
    return out;
}
