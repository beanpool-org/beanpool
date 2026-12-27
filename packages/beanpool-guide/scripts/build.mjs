#!/usr/bin/env node
// The members' guide (content/*.md) and the operator manual (operators/*.md) reach the apps as PUBLISHED copies:
//   packages/beanpool-guide/generated/guide.json      — bundled into the member apps
//   apps/website/guide/*.html + guide.json             — the website's member pages, and the copy the apps fetch
//                                                        to pick up a newer guide without an app update
//   packages/beanpool-guide/generated/operators.json  — bundled into the node's Settings (apps/manager)
//   apps/website/guide/operators/<page>.html + images/ — the website's copy of the operator manual: ONLY the pages
//                                                        in OPERATOR_PAGES_ON_WEBSITE (below), and their pictures.
//
// Only First-time setup of the operator manual is on beanpool.org. Marty's decision, 2026-09-19: the manual ships in
// node Settings, and the public website copy waits until the security weak spots it describes (the admin password
// brake's limits, among others) are fixed. Reversed for First-time setup alone (Marty, pick 8 of the global showcase
// design, 2026-10-13), so the website's "Start a community" can link the whole path. To publish another page, add its
// slug below, run `pnpm --filter @beanpool/guide generate`, and widen the "only these pages" guards in
// test/guide.test.mjs and apps/manager/src/lib/manual.test.ts. With every page (renderOperatorsWebsite without
// `only`) the copy also gets an index and operators.json; that renderer is kept and tested in memory.
//
// Versions (Marty's decision, 2026-09-30). An app only replaces its copy of a collection with a HIGHER version, so
// every text change must reach main under a new, higher version — and never the same version with different text.
// Pull requests change only the pages. After merging, the director publishes: `pnpm guide:publish --merge`
// (scripts/publish.mjs) opens a pull request off origin/main that writes the published copies, each collection one
// version higher where its text changed, and merges it. Until then main keeps the last published copy: the old text
// under the old version, which is what every build from main ships. So no build ever carries new text under an old
// version, and two PRs that change the guide never conflict on a version or a generated file.
//
//   node scripts/build.mjs            what an author runs: check the pages, copy the manual's pictures to the
//                                     manager, and re-render the website pages from the published copies (for a
//                                     change to the renderer). Writes no version and no text.
//   node scripts/build.mjs --publish  write the pages' text as the published copies, each collection one version
//                                     higher where its text changed. Only the director's publish runs this.
//   node scripts/build.mjs --check    write nothing; exit 1 if a page does not build, if a generated file is not
//                                     exactly what the published copies produce, or if — compared with the commit
//                                     this change starts from (findBase) — a published copy changed its text without
//                                     a higher version, took a new version for the same text, skipped a version, is
//                                     not the text of the pages, or was published by a change that also edits the
//                                     pages; or if a language's titles (content/<lang>/manifest.json) do not check
//                                     (src/titles.mjs). Run by `pnpm test`, so CI refuses all of these.
//   node scripts/build.mjs --pending  exit 1, naming them, while the pages hold text that is not published yet.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadGuide, renderWebsite, renderOperatorsWebsite, serializeGuide, contentHash, GUIDE_SCHEMA, GUIDE_LANGS, loadLanguagePages, checkLanguagePages, renderLanguageWebsite, renderGuideSitemap } from '../src/guide.mjs';
import { readGuideTitles, checkGuideTitles } from '../src/titles.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '..');
const repoRoot = path.resolve(pkgDir, '../..');
export const CONTENT_DIR = path.join(pkgDir, 'content');
export const BUNDLED_JSON = path.join(pkgDir, 'generated', 'guide.json');
export const WEBSITE_DIR = path.join(repoRoot, 'apps', 'website', 'guide');
export const OPERATORS_DIR = path.join(pkgDir, 'operators');
export const OPERATORS_JSON = path.join(pkgDir, 'generated', 'operators.json');
export const OPERATORS_IMAGES_DIR = path.join(OPERATORS_DIR, 'images');
export const MANAGER_PUBLIC_IMAGES_DIR = path.join(repoRoot, 'apps', 'manager', 'public', 'images');
export const OPERATORS_WEBSITE_DIR = path.join(WEBSITE_DIR, 'operators');
/** The operator manual's pages the build writes to the website; the rest stay in Settings only (see the header). */
export const OPERATOR_PAGES_ON_WEBSITE = ['first-time-setup'];

/** The two base collections: where each one's pages are, and its published copy. */
const COLLECTIONS = [
    { key: 'guide', name: "members' guide", dir: CONTENT_DIR, json: BUNDLED_JSON, load: {} },
    { key: 'manual', name: 'operator manual', dir: OPERATORS_DIR, json: OPERATORS_JSON, load: { aboutSection: null, allowImages: true } },
];
/** What the director's publish writes, as the check's advice spells it: restoring these undoes a publish. */
const PUBLISHED_PATHS = ['packages/beanpool-guide/generated', 'apps/website/guide'];

const rel = file => path.relative(repoRoot, file).split(path.sep).join('/');

/** Active collections: base collections, plus any language collections that have pages or published copies. */
export function activeCollections(published = {}, pages = {}) {
    const cols = [...COLLECTIONS];
    for (const lang of GUIDE_LANGS) {
        const key = `guide:${lang}`;
        if (pages?.[key] || published?.[key]) {
            cols.push({
                key,
                name: `${lang} guide`,
                lang,
                dir: path.join(CONTENT_DIR, lang),
                json: path.join(pkgDir, 'generated', `guide.${lang}.json`),
            });
        }
    }
    return cols;
}

/** The pages as they stand, per collection, with no version. Throws on a page that does not build. */
export function sourceGuides() {
    const base = Object.fromEntries(COLLECTIONS.map(c => [c.key, loadGuide(c.dir, c.load)]));
    for (const lang of GUIDE_LANGS) {
        const langGuide = loadLanguagePages(CONTENT_DIR, lang, base.guide);
        if (langGuide) base[`guide:${lang}`] = langGuide;
    }
    return base;
}

function parsePublished(text, file) {
    try { return JSON.parse(text); } catch (e) { throw new Error(`${rel(file)} is not JSON (${e.message}); restore it from main`); }
}

/** The published copies (the committed generated JSON), per collection; null for one never published. */
export function publishedGuides() {
    const base = Object.fromEntries(COLLECTIONS.map(c => [c.key, fs.existsSync(c.json) ? parsePublished(fs.readFileSync(c.json, 'utf8'), c.json) : null]));
    for (const lang of GUIDE_LANGS) {
        const json = path.join(pkgDir, 'generated', `guide.${lang}.json`);
        if (fs.existsSync(json)) {
            base[`guide:${lang}`] = parsePublished(fs.readFileSync(json, 'utf8'), json);
        }
    }
    return base;
}

/** Whether two copies of a collection hold the same text in the same schema. Their versions do not count. */
export function sameText(a, b) {
    return a.schema === b.schema && contentHash({ sections: a.sections, guides: a.guides }) === contentHash({ sections: b.sections, guides: b.guides });
}

/** What publishing writes: each collection's pages, one version above its published copy where the text changed. */
export function nextPublished(published, pages) {
    const cols = activeCollections(published, pages);
    return Object.fromEntries(cols.map(({ key }) => {
        const before = published[key];
        const pageObj = pages[key];
        if (!pageObj) return [key, before];
        return [key, before && sameText(before, pageObj) ? before : { ...pageObj, version: (before?.version ?? 0) + 1 }];
    }));
}

/** The collections whose pages hold text their published copy does not, with the version publishing would give. */
export function unpublished(published, pages) {
    const cols = activeCollections(published, pages);
    const next = nextPublished(published, pages);
    return cols.filter(({ key }) => next[key] !== published[key])
        .map(({ key, name }) => ({ name, from: published[key]?.version ?? null, to: next[key].version }));
}

/** Every generated file (absolute path → exact contents; a picture as a Buffer) for these published copies. */
export function outputsFor(published) {
    const out = {};
    // The page file names written to each folder under apps/website/guide ('' is English), for sitemap.xml.
    const sitemapPages = {};
    const pagesOf = files => Object.keys(files).filter(name => name.endsWith('.html'));
    for (const c of COLLECTIONS) if (published[c.key]) out[c.json] = serializeGuide(published[c.key]);
    if (published.guide) {
        const files = renderWebsite(published.guide);
        sitemapPages[''] = pagesOf(files);
        for (const [name, text] of Object.entries(files)) out[path.join(WEBSITE_DIR, name)] = text;
    }
    for (const lang of GUIDE_LANGS) {
        const key = `guide:${lang}`;
        if (published[key]) {
            out[path.join(pkgDir, 'generated', `guide.${lang}.json`)] = serializeGuide(published[key]);
            if (published.guide) {
                const langWeb = renderLanguageWebsite(published[key], published.guide);
                sitemapPages[lang] = pagesOf(langWeb);
                for (const [name, text] of Object.entries(langWeb)) {
                    out[path.join(WEBSITE_DIR, lang, name)] = text;
                }
            }
        }
    }
    if (OPERATOR_PAGES_ON_WEBSITE.length && published.manual) {
        const only = OPERATOR_PAGES_ON_WEBSITE;
        const manualWeb = renderOperatorsWebsite(published.manual, { only });
        sitemapPages.operators = pagesOf(manualWeb);
        for (const [name, text] of Object.entries(manualWeb)) out[path.join(OPERATORS_WEBSITE_DIR, name)] = text;
        // The pictures those pages show, from operators/images/ as Settings gets them.
        for (const g of published.manual.guides.filter(p => only.includes(p.slug))) {
            for (const b of g.blocks.filter(blk => blk.type === 'img')) {
                const src = path.join(OPERATORS_DIR, b.src);
                if (!fs.existsSync(src)) throw new Error(`${g.slug} shows ${b.src}, which is not in ${rel(OPERATORS_DIR)}`);
                out[path.join(OPERATORS_WEBSITE_DIR, b.src)] = fs.readFileSync(src);
            }
        }
    }
    if (published.guide) out[path.join(WEBSITE_DIR, 'sitemap.xml')] = renderGuideSitemap(sitemapPages);
    return out;
}

/** The published copies, and every file generated from them: what a checkout of main holds. */
export function expectedOutputs() {
    const published = publishedGuides();
    return { guide: published.guide, manual: published.manual, out: outputsFor(published) };
}

// ─── The commit a change starts from ───────────────────────────────────────────

// A published copy can pass 1 MiB (Tamil, Malayalam and Bengali do: 3 bytes a letter), execFileSync's default maxBuffer.
// Past it the call throws, this returns null, and `git show` of a copy main has reads as "never published".
const GIT_MAX_BUFFER = 256 * 1024 * 1024;

function git(...args) {
    try {
        return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: GIT_MAX_BUFFER }).trim();
    } catch {
        return null;
    }
}

/**
 * The commit this change starts from, whose published copies it is checked against:
 *   GUIDE_BASE=<commit>                    that commit
 *   a branch off origin/main               where it left origin/main (a PR branch, a lane's worktree)
 *   uncommitted guide edits on its tip     the commit under them
 *   otherwise                              the commit before HEAD (its first parent): on main, main before the last
 *                                          merge; in CI's pull_request run, the PR's merge commit, whose first parent
 *                                          is main's tip
 * A merge commit with no origin/main, outside a pull_request run, is not compared: its first parent need not be main.
 * On a branch whose tip merged origin/main (a sync), it is the branch before the sync, and main's own publish would be
 * blamed on the branch. CI's shard for this check fetches origin/main (ci.yml, "Fetch origin/main"), so a pull request,
 * and a workflow_dispatch run on a branch (a train's shadow run), both compare with where they left main.
 * Returns { ref, why }. ref is null when there is nothing to compare with; `broken` marks the cases the check must
 * not pass over: a shallow clone missing the commit before HEAD (CI fetches it: fetch-depth 2 in ci.yml), or a bad
 * GUIDE_BASE.
 */
export function findBase() {
    const wanted = process.env.GUIDE_BASE;
    if (wanted) {
        const ref = git('rev-parse', '--verify', '--quiet', `${wanted}^{commit}`);
        return ref ? { ref, why: `GUIDE_BASE=${wanted}` } : { ref: null, why: `GUIDE_BASE=${wanted} is not a commit here`, broken: true };
    }
    const head = git('rev-parse', 'HEAD');
    if (!head) return { ref: null, why: 'this is not a git checkout' };
    // A merge queue entry is main, then one squash commit for each PR ahead, then this PR's: its first parent is what it lands on.
    // Main under them all would read the PRs ahead as this one: a publish ahead of a page edit as one change doing both.
    if (process.env.GITHUB_EVENT_NAME === 'merge_group') {
        const landsOn = git('rev-parse', '--verify', '--quiet', 'HEAD^1');
        if (landsOn) return { ref: landsOn, why: 'what this merge queue entry lands on' };
    }
    const hasOriginMain = git('rev-parse', '--verify', '--quiet', 'origin/main^{commit}') !== null;
    const forked = hasOriginMain ? git('merge-base', 'HEAD', 'origin/main') : null;
    if (forked && forked !== head) return { ref: forked, why: 'where this branch left origin/main' };
    const guidePaths = [...COLLECTIONS.map(c => rel(c.dir)), ...PUBLISHED_PATHS];
    if (git('status', '--porcelain', '--', ...guidePaths)) return { ref: head, why: 'the commit under these uncommitted edits' };
    const isMerge = git('rev-parse', '--verify', '--quiet', 'HEAD^2') !== null;
    if (isMerge && !hasOriginMain && process.env.GITHUB_EVENT_NAME !== 'pull_request') {
        return { ref: null, why: "no origin/main (HEAD is a merge, and outside a pull request's merge commit its first parent need not be main; fetch origin/main, or set GUIDE_BASE, to compare)" };
    }
    const parent = git('rev-parse', '--verify', '--quiet', 'HEAD^1');
    if (parent) return { ref: parent, why: 'the commit before this one' };
    if (git('rev-parse', '--is-shallow-repository') === 'true') {
        return { ref: null, why: 'this shallow clone lacks the commit before HEAD (check out with fetch-depth: 2)', broken: true };
    }
    return { ref: null, why: 'this is the first commit' };
}

function publishedAt(ref, file) {
    const text = git('show', `${ref}:${rel(file)}`);
    return text === null ? null : parsePublished(text, file);
}

/** The pages of a collection this change edits, compared with `ref` (committed or not; the manual's pictures aside). */
function pagesEditedSince(ref, c) {
    const dir = rel(c.dir);
    const lines = s => (s ?? '').split('\n').filter(Boolean);
    const edited = [...lines(git('diff', '--name-only', ref, '--', dir)), ...lines(git('ls-files', '--others', '--exclude-standard', '--', dir))]
        .filter(f => !f.startsWith(`${rel(OPERATORS_IMAGES_DIR)}/`));
    if (c.key === 'guide') {
        return edited.filter(f => !GUIDE_LANGS.some(l => f.startsWith(`${rel(CONTENT_DIR)}/${l}/`)));
    }
    if (c.lang) {
        return edited.filter(f => !f.endsWith('/manifest.json'));
    }
    return edited;
}

/** The version rules, as sentences: each published copy against the one at `ref`. */
function versionProblems(published, pages, ref) {
    const problems = [];
    const short = ref.slice(0, 10);
    const restore = `restore main's copy with \`git checkout ${short} -- ${PUBLISHED_PATHS.join(' ')}\` and run \`pnpm --filter @beanpool/guide generate\``;
    const cols = activeCollections(published, pages);
    for (const c of cols) {
        const before = publishedAt(ref, c.json);
        const now = published[c.key];
        if (before && !now) {
            problems.push(`${rel(c.json)} was removed; published copies cannot be deleted`);
            continue;
        }
        if (!before && now) {
            if (now.version !== 1) {
                problems.push(`${rel(c.json)} is v${now.version}; the first published version must be v1`);
            }
            const edited = pagesEditedSince(ref, c);
            if (edited.length) {
                const named = edited.slice(0, 3).join(', ') + (edited.length > 3 ? ` and ${edited.length - 3} more` : '');
                problems.push(`this change edits the ${c.name}'s pages (${named}) AND publishes them as v${now.version}. A pull request changes only the pages; the director publishes after merge (pnpm guide:publish). So that PRs never conflict on a version, ${restore}`);
            } else if (pages && pages[c.key] && !sameText(now, pages[c.key])) {
                problems.push(`${rel(c.json)} v${now.version} is not the text of the pages; publish only with pnpm guide:publish, never by hand`);
            }
            continue;
        }
        if (!before || !now) continue;
        if (sameText(before, now)) {
            if (now.version !== before.version) {
                problems.push(`${rel(c.json)} carries the same text as v${before.version} under v${now.version}: the same text never ships under two versions; ${restore}`);
            }
            continue;
        }
        // The text changed, so this change publishes the collection.
        if (now.version <= before.version) {
            problems.push(`the ${c.name}'s published text changed but its version is v${now.version}, not above v${before.version}: apps holding v${before.version} would never replace it; ${restore}`);
            continue;
        }
        if (now.version !== before.version + 1) {
            problems.push(`${rel(c.json)} jumps from v${before.version} to v${now.version}; publishing raises a version by one`);
        }
        const edited = pagesEditedSince(ref, c);
        if (edited.length) {
            const named = edited.slice(0, 3).join(', ') + (edited.length > 3 ? ` and ${edited.length - 3} more` : '');
            problems.push(`this change edits the ${c.name}'s pages (${named}) AND publishes them as v${now.version}. A pull request changes only the pages; the director publishes after merge (pnpm guide:publish). So that PRs never conflict on a version, ${restore}`);
        } else if (pages && pages[c.key] && !sameText(now, pages[c.key])) {
            problems.push(`${rel(c.json)} v${now.version} is not the text of the pages; publish only with pnpm guide:publish, never by hand`);
        }
    }
    return problems;
}

// ─── The check ─────────────────────────────────────────────────────────────────

/**
 * What is wrong with the guide's titles in other languages (content/<lang>/manifest.json, src/titles.mjs), as sentences.
 * They are not part of a published copy: the apps bundle them from the pages, so they need no version. A stale entry is
 * not a problem (the apps show the English); `pnpm --filter @beanpool/guide titles` lists those.
 */
export function titleProblems(guide) {
    return checkGuideTitles(guide, readGuideTitles(CONTENT_DIR)).problems.map(p => `the guide's titles: ${p}`);
}

/** Every file under a folder, as absolute paths. */
function filesUnder(dir) {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(d => d.isFile())
        .map(d => path.join(d.parentPath ?? d.path, d.name));
}

function manualImages() {
    return fs.existsSync(OPERATORS_IMAGES_DIR) ? fs.readdirSync(OPERATORS_IMAGES_DIR).filter(img => !img.startsWith('.')) : [];
}

/**
 * Problems with the committed files, as sentences; empty when everything is as it must be. `websiteFiles` is every file in
 * the website's guide folder: a test names a stray one here, because other packages' tests read that folder as it runs.
 */
export function check({ base = findBase(), websiteFiles = filesUnder(WEBSITE_DIR) } = {}) {
    const problems = [];
    let pages = null;
    try {
        pages = sourceGuides();
    } catch (e) {
        problems.push(`the pages do not build: ${e.message}`);
    }
    if (pages) {
        problems.push(...titleProblems(pages.guide));
        for (const lang of GUIDE_LANGS) {
            problems.push(...checkLanguagePages(CONTENT_DIR, lang, pages.guide));
        }
    }
    let published;
    try {
        published = publishedGuides();
    } catch (e) {
        return [...problems, e.message];
    }
    const cols = activeCollections(published, pages);
    for (const c of cols) {
        const copy = published[c.key];
        if (!copy) {
            if (!c.lang) {
                problems.push(`${rel(c.json)} is missing: the ${c.name} has never been published (pnpm guide:publish)`);
            }
        } else if (copy.hash !== contentHash({ sections: copy.sections, guides: copy.guides })) {
            problems.push(`${rel(c.json)} was edited by hand: its "hash" does not match its text. Restore it from main`);
        } else if (copy.schema !== GUIDE_SCHEMA) {
            problems.push(`${rel(c.json)} is schema ${copy.schema} but the build writes schema ${GUIDE_SCHEMA}: publish it in the change that bumps the schema (node packages/beanpool-guide/scripts/build.mjs --publish)`);
        }
    }
    const out = outputsFor(published);
    for (const [file, text] of Object.entries(out)) {
        let onDisk = null;
        try { onDisk = fs.readFileSync(file); } catch { /* missing */ }
        if (onDisk === null) problems.push(`${rel(file)} is missing; run pnpm --filter @beanpool/guide generate`);
        else if (!onDisk.equals(Buffer.isBuffer(text) ? text : Buffer.from(text))) problems.push(`${rel(file)} does not match the published copy; run pnpm --filter @beanpool/guide generate`);
    }
    for (const file of websiteFiles) {
        if (!(file in out)) problems.push(`${rel(file)} is not generated from the published copy; remove it`);
    }
    for (const img of manualImages()) {
        const dst = path.join(MANAGER_PUBLIC_IMAGES_DIR, img);
        if (!fs.existsSync(dst)) {
            problems.push(`apps/manager/public/images/${img} is missing; run generate to copy it`);
        } else if (!fs.readFileSync(path.join(OPERATORS_IMAGES_DIR, img)).equals(fs.readFileSync(dst))) {
            problems.push(`apps/manager/public/images/${img} is out of date; run generate to update it`);
        }
    }
    if (base.broken) problems.push(`cannot compare the published copies with main's: ${base.why}`);
    if (base.ref) {
        try {
            problems.push(...versionProblems(published, pages, base.ref));
        } catch (e) {
            problems.push(`cannot compare the published copies with ${base.ref.slice(0, 10)}'s: ${e.message}`);
        }
    }
    return problems;
}

// ─── Writing ───────────────────────────────────────────────────────────────────

function writeOutputs(out) {
    for (const file of filesUnder(WEBSITE_DIR)) {
        if (!(file in out)) fs.rmSync(file);
    }
    for (const [file, text] of Object.entries(out)) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
    }
    if (manualImages().length) fs.mkdirSync(MANAGER_PUBLIC_IMAGES_DIR, { recursive: true });
    for (const img of manualImages()) fs.copyFileSync(path.join(OPERATORS_IMAGES_DIR, img), path.join(MANAGER_PUBLIC_IMAGES_DIR, img));
}

function pagesOrExit() {
    try {
        return sourceGuides();
    } catch (e) {
        console.error(`The pages do not build: ${e.message}`);
        process.exit(1);
    }
}

/** A sentence on text that waits to be published, or null. */
function pendingNote(waiting) {
    if (!waiting.length) return null;
    const list = waiting.map(w => `the ${w.name} (v${w.from} → v${w.to})`).join(' and ');
    return `Text that waits to be published: ${list}. The director publishes it after merge (pnpm guide:publish); a PR never edits a version or a generated file.`;
}

/** The author's build: check the pages, copy the pictures, re-render the website from the published copies. */
function generate() {
    const pages = pagesOrExit();
    const titles = titleProblems(pages.guide);
    if (titles.length) {
        console.error(`The guide's titles in other languages do not check:\n${titles.map(p => `  - ${p}`).join('\n')}`);
        process.exit(1);
    }
    const published = publishedGuides();
    const missing = COLLECTIONS.filter(c => !published[c.key]);
    if (missing.length) {
        console.error(`${missing.map(c => rel(c.json)).join(' and ')} missing: the director publishes first (pnpm guide:publish).`);
        process.exit(1);
    }
    writeOutputs(outputsFor(published));
    console.log(`The pages build. Published: members' guide v${published.guide.version}, operator manual v${published.manual.version}.`);
    const note = pendingNote(unpublished(published, pages));
    if (note) console.log(note);
}

/** The director's publish (run by scripts/publish.mjs): the pages' text as the published copies. */
function publish() {
    const pages = pagesOrExit();
    const published = publishedGuides();
    const next = nextPublished(published, pages);
    writeOutputs(outputsFor(next));
    const cols = activeCollections(published, pages);
    for (const c of cols) {
        const from = published[c.key]?.version;
        console.log(next[c.key] === published[c.key] ? `The ${c.name} stays v${from}.` : `The ${c.name} v${from ?? 'none'} → v${next[c.key].version}.`);
    }
}

const USAGE = 'Usage: node scripts/build.mjs [--check | --publish | --pending]';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const args = process.argv.slice(2);
    if (args.length > 1 || (args.length === 1 && !['--check', '--publish', '--pending'].includes(args[0]))) {
        console.error(USAGE);
        process.exit(2);
    }
    if (args[0] === '--check') {
        const base = findBase();
        const problems = check({ base });
        if (problems.length) {
            console.error('The guide is out of date:\n' + problems.map(p => `  - ${p}`).join('\n'));
            process.exit(1);
        }
        const published = publishedGuides();
        const baseNames = `Members' guide v${published.guide.version} and operator manual v${published.manual.version}`;
        const langNames = GUIDE_LANGS.filter(l => published[`guide:${l}`]).map(l => `${l} guide v${published[`guide:${l}`].version}`);
        const allNames = langNames.length ? `${baseNames}, ${langNames.join(', ')}` : baseNames;
        console.log(`${allNames}: the pages build and the generated files match the published copies.`);
        // "⚪ SKIP:" is how test-all.sh tells this from a pass: it reports the check as skipped, with this reason.
        console.log(base.ref ? `Versions checked against ${base.ref.slice(0, 10)} (${base.why}).` : `⚪ SKIP: Versions not compared: ${base.why}.`);
        const note = pendingNote(unpublished(published, sourceGuides()));
        if (note) console.log(note);
    } else if (args[0] === '--publish') {
        publish();
    } else if (args[0] === '--pending') {
        const waiting = unpublished(publishedGuides(), pagesOrExit());
        console.log(pendingNote(waiting) ?? 'Nothing waits to be published.');
        process.exit(waiting.length ? 1 : 0);
    } else {
        generate();
    }
}
