/**
 * The phone's type check reads every file a phone file imports, and what those import. A test that imported one small rule of
 * the web app took in the web's api.ts, and with it the web's 24 word lists, each line of them a type: `tsc` passed Node's
 * 4 GB and every PR's checks could die with "heap out of memory" (28 Dec 2026). So nothing on the phone imports a web file that
 * leads to those lists. A test that runs such a file asks vi.importActual for it, whose path the type check does not follow.
 */
import { expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

const PHONE = path.resolve(__dirname, '../..');
const WEB = path.resolve(PHONE, '../pwa');
const SKIP = new Set(['node_modules', 'android', 'ios', '.expo', 'dist']);

function sources(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        if (e.isDirectory()) return SKIP.has(e.name) || e.name.startsWith('.') ? [] : sources(path.join(dir, e.name));
        return /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : [];
    });
}

/** The files a file imports by a relative path: `from '…'`, `import '…'` and `import('…')`. */
function imports(file: string): string[] {
    if (file.endsWith('.json')) return [];
    return [...fs.readFileSync(file, 'utf8').matchAll(/\b(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)].flatMap(([, spec]) => {
        const at = path.resolve(path.dirname(file), spec);
        const bare = at.replace(/\.js$/, '');
        const found = [at, `${bare}.ts`, `${bare}.tsx`, `${bare}/index.ts`, `${bare}/index.tsx`].find((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile());
        return found ? [found] : [];
    });
}

/** The way from a web file to the first word list it leads to, or null. */
function wayToWords(from: string): string[] | null {
    const cameBy = new Map<string, string | null>([[from, null]]);
    for (const file of cameBy.keys()) {
        if (file.startsWith(path.join(WEB, 'words') + path.sep)) {
            const way: string[] = [];
            for (let f: string | null = file; f; f = cameBy.get(f) ?? null) way.unshift(path.relative(WEB, f));
            return way;
        }
        for (const next of imports(file)) if (!cameBy.has(next)) cameBy.set(next, file);
    }
    return null;
}

it("no phone file imports a web file that leads to the web's word lists", () => {
    // The walk itself works: the web's own language file reaches them.
    expect(wayToWords(path.join(WEB, 'src/lib/language.ts'))).not.toBeNull();

    const found = sources(PHONE).flatMap((file) => imports(file)
        .filter((f) => f.startsWith(WEB + path.sep))
        .flatMap((web) => { const way = wayToWords(web); return way ? [`${path.relative(PHONE, file)} -> ${way.join(' -> ')}`] : []; }));
    expect(found).toEqual([]);
});
