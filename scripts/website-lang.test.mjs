// website-s6: beanpool.org in the member's language (translation slice S6; scratch/global-node/DESIGN-translation-fable.md §4, §7).
//
// Tests:
//   - scripts/website-build.mjs --check passes with zero errors;
//   - every generated page has <html lang>, 26 hreflang tags (25 languages + x-default), and the footer language row;
//   - RTL languages (ar, fa, ur) have dir="rtl" on <body>;
//   - no English-only link where a translated page exists;
//   - legal banner mechanism works with the extracted English date, and NO legal translations are shipped in this slice;
//   - outdated translation detection renders "This page is newer in English." banner with link to English;
//   - every translated page carries one "Machine translation. Read the English original →" line (in its own language) linking to its English page;
//   - main.js WORDS object adapts strings by document.documentElement.lang;
//   - main.js on English pages shows one-line "Read this in <language>" when navigator.language matches and no choice cookie is set, without redirecting;
//   - layout at 320px in ar has no horizontal overflow (scrollWidth <= 320) in headless Chromium;
//   - apps/website/_headers keeps at most one rule per path, and the home page's phone pictures (/assets/screenshots/*) a week in the cache;
//   - every image on every English page and <lang> copy resolves to a file, and a translated copy moves every srcset candidate (img and
//     picture <source>) under ../assets/, as it does src;
//   - the home page's "A look inside" section (#see-it) lays out 2, 3 and 5 across with no sideways scroll, and the browser picks the dark
//     or light picture and the 360 or 720 px file for the visitor's setting.
//
// Run: node --test scripts/website-lang.test.mjs

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

import {
    GUIDE_LANGS,
    LANGS,
    RTL_LANGS,
    LANGUAGE_NAMES,
    TRANSLATED_PAGES,
    LEGAL_PAGES,
    ALL_PAGES,
    CHOOSE_LANGUAGE_WORDS,
    MACHINE_WORDS,
    getLanguageLinks,
    checkWebsite,
    pageContentHash,
    renderTranslatedPage,
    formatEnglishPage,
    extractLegalDate,
    buildHreflangTags,
    buildFooterLanguagesRow,
    draftLanguage,
    extractSourceHash,
    buildAll,
    markCurrent,
    injectBanner
} from './website-build.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const WEBSITE_DIR = path.join(REPO_ROOT, 'apps', 'website');
const CONTENT_DIR = path.join(REPO_ROOT, 'apps', 'website-src', 'content');

const require = createRequire(path.join(REPO_ROOT, 'apps/pwa/package.json'));
const { chromium } = require('playwright');
const { JSDOM } = require('jsdom');

// Why a goto timed out (3 reds in a week: #2727, #2779, #2774): the pages carry parser-blocking <script src> tags in <head>
// for unpkg.com (Leaflet) and cdn.jsdelivr.net (supabase-js). `domcontentloaded` and `load` both wait for them, so a CI
// runner whose fetch of either host stalls holds page.goto for the full 30 s. None of these tests need those scripts, so
// every browser here refuses any request that is not to the local static server (127.0.0.1) at once. The pages are
// unchanged; a refused script is skipped and the parser carries on, as it does for a member who is offline.
// WEBSITE_LANG_STALL_OUTSIDE=1 forces the old condition: the browser resolves every outside host to a local port that
// accepts connections and never answers, so a request that is not refused hangs the way a stalled CI fetch does.
const LOCAL_HOST = '127.0.0.1';
let stallServerPromise = null;

function stallServer() {
    if (!stallServerPromise) {
        stallServerPromise = new Promise(resolve => {
            const sockets = new Set();
            const srv = net.createServer(s => { sockets.add(s); s.on('error', () => {}); s.on('close', () => sockets.delete(s)); });
            srv.listen(0, LOCAL_HOST, () => resolve({ srv, port: srv.address().port, sockets }));
        });
    }
    return stallServerPromise;
}

/** Launches headless Chromium whose every context refuses requests to hosts other than 127.0.0.1. `blockOutside: false` is for the self-test of the guard only. */
async function launchBrowser({ blockOutside = true } = {}) {
    const args = [];
    if (process.env.WEBSITE_LANG_STALL_OUTSIDE === '1') {
        const { port } = await stallServer();
        args.push(`--host-resolver-rules=MAP * ${LOCAL_HOST}:${port}, EXCLUDE ${LOCAL_HOST}`);
    }
    const browser = await chromium.launch({ headless: true, args });
    if (!blockOutside) return browser;
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (options) => {
        const context = await newContext(options);
        await context.route(url => url.hostname !== LOCAL_HOST, route => route.abort('blockedbyclient'));
        return context;
    };
    browser.newPage = async (options) => {
        const context = await browser.newContext(options);
        const page = await context.newPage();
        page.on('close', () => { context.close().catch(() => {}); });
        return page;
    };
    return browser;
}

after(async () => {
    if (!stallServerPromise) return;
    const { srv, sockets } = await stallServerPromise;
    for (const s of sockets) s.destroy();
    srv.close();
});

test('website translation check passes across all pages and languages', () => {
    const errors = checkWebsite();
    assert.deepEqual(errors, [], `website check reported errors:\n  ${errors.join('\n  ')}`);
});

test('every language has its source folder in apps/website-src/content/ and generated folder in apps/website/', () => {
    assert.equal(GUIDE_LANGS.length, 24, '24 languages in GUIDE_LANGS');
    for (const lang of GUIDE_LANGS) {
        const contentDir = path.join(CONTENT_DIR, lang);
        const targetDir = path.join(WEBSITE_DIR, lang);
        assert.ok(fs.existsSync(contentDir), `content/${lang} exists`);
        assert.ok(fs.existsSync(targetDir), `apps/website/${lang} exists`);

        for (const page of TRANSLATED_PAGES) {
            const src = path.join(contentDir, page);
            const gen = path.join(targetDir, page);
            assert.ok(fs.existsSync(src), `content/${lang}/${page} exists`);
            assert.ok(fs.existsSync(gen), `apps/website/${lang}/${page} exists`);
        }
    }
});

test('every generated page has lang attribute, 26 hreflang tags, and footer language row', () => {
    for (const lang of GUIDE_LANGS) {
        for (const page of TRANSLATED_PAGES) {
            const file = path.join(WEBSITE_DIR, lang, page);
            const html = fs.readFileSync(file, 'utf8');

            // 1. Lang attribute
            const langMatch = html.match(/<html[^>]*\blang="([^"]*)"/i);
            assert.ok(langMatch, `${lang}/${page} has <html lang>`);
            assert.equal(langMatch[1], lang, `${lang}/${page} lang attribute matches ${lang}`);

            // 2. 26 hreflang tags
            const hreflangs = [...html.matchAll(/<link\s+rel="alternate"\s+hreflang="([^"]*)"\s+href="([^"]*)"/gi)];
            assert.equal(hreflangs.length, 26, `${lang}/${page} has 26 hreflang links (25 languages + x-default)`);

            // Verify x-default is present and all URLs are final extensionless absolute URLs
            const xDefault = hreflangs.find(m => m[1] === 'x-default');
            assert.ok(xDefault, `${lang}/${page} has x-default hreflang link`);

            for (const [, hLang, href] of hreflangs) {
                assert.ok(href.startsWith('https://beanpool.org/'), `${lang}/${page} hreflang="${hLang}" href (${href}) must be absolute https://beanpool.org/`);
                assert.ok(!href.includes('.html'), `${lang}/${page} hreflang="${hLang}" href (${href}) must not contain .html`);
            }

            // 3. Footer language row (if page has footer)
            if (html.includes('<footer>')) {
                assert.ok(html.includes('class="footer-languages"'), `${lang}/${page} has footer-languages row`);
                // Verify each language is present in its native name
                for (const l of LANGS) {
                    assert.ok(html.includes(LANGUAGE_NAMES[l]), `${lang}/${page} footer contains native name for ${l} (${LANGUAGE_NAMES[l]})`);
                }
            }
        }
    }
});

test('RTL languages (ar, fa, ur) have dir="rtl" on <body>', () => {
    for (const rtlLang of RTL_LANGS) {
        for (const page of TRANSLATED_PAGES) {
            const file = path.join(WEBSITE_DIR, rtlLang, page);
            const html = fs.readFileSync(file, 'utf8');
            assert.match(html, /<body[^>]*\bdir="rtl"/i, `${rtlLang}/${page} has dir="rtl" on body`);
        }
    }
});

test('no English-only link where a translated page exists', () => {
    for (const lang of GUIDE_LANGS) {
        for (const page of TRANSLATED_PAGES) {
            const file = path.join(WEBSITE_DIR, lang, page);
            const html = fs.readFileSync(file, 'utf8');

            for (const trPage of TRANSLATED_PAGES) {
                if (trPage === page) continue;
                // An English-only link would look like href="../rules.html" or href="/rules.html" inside <lang>/
                assert.doesNotMatch(
                    html,
                    new RegExp(`href=["'](?:\\.\\./|/)${trPage}["']`, 'i'),
                    `${lang}/${page} links to English ${trPage} instead of translated ${trPage}`
                );
            }
        }
    }
});

test('translated pages link to guide page in their language when it exists, else English, and --check flags violations', () => {
    const esGettingStarted = fs.readFileSync(path.join(WEBSITE_DIR, 'es', 'getting-started.html'), 'utf8');
    assert.ok(esGettingStarted.includes('href="../guide/es/joining.html"'), 'es/getting-started.html links to guide/es/joining.html');
    assert.ok(esGettingStarted.includes('href="../guide/index.html"'), 'es/getting-started.html falls back to guide/index.html when guide/es/index.html is absent');

    // Simulate an English guide link where the localized guide page exists
    const origEsFile = path.join(WEBSITE_DIR, 'es', 'getting-started.html');
    const originalContent = fs.readFileSync(origEsFile, 'utf8');
    try {
        fs.writeFileSync(origEsFile, originalContent.replace('href="../guide/es/joining.html"', 'href="../guide/joining.html"'), 'utf8');
        const errors = checkWebsite();
        assert.ok(errors.some(e => e.includes('links to English guide page "joining.html" although guide/es/joining.html exists')),
            'checkWebsite fails when translated page links to English guide page that exists in language');
    } finally {
        fs.writeFileSync(origEsFile, originalContent, 'utf8');
    }
});

test('a publish that adds a language guide page leaves website-build.mjs --check green after website rebuild', () => {
    const fakeGuidePage = path.join(WEBSITE_DIR, 'guide', 'es', 'index.html');
    assert.ok(!fs.existsSync(fakeGuidePage), 'guide/es/index.html does not exist initially');

    try {
        // 1. Simulate guide publish writing a new localized guide page
        fs.writeFileSync(fakeGuidePage, '<html><body>Guía</body></html>', 'utf8');

        // 2. Without website rebuild, checkWebsite() catches the violation
        const errorsBefore = checkWebsite();
        assert.ok(
            errorsBefore.some(e => e.includes('links to English guide page "index.html" although guide/es/index.html exists')),
            'checkWebsite catches stale English link before website rebuild'
        );

        // 3. Simulate the website build step run by publish.mjs
        buildAll();

        // 4. website check is green
        const errorsAfter = checkWebsite();
        assert.deepEqual(errorsAfter, [], 'checkWebsite is green after rebuild');
    } finally {
        if (fs.existsSync(fakeGuidePage)) fs.rmSync(fakeGuidePage);
        buildAll(); // restore original files
    }
});

test('legal pages banner mechanism works, and no legal translations are shipped in slice S6', () => {
    // 1. Verify no legal translations exist in content/ or apps/website/<lang>/
    for (const lang of GUIDE_LANGS) {
        for (const legalPage of LEGAL_PAGES) {
            assert.ok(!fs.existsSync(path.join(CONTENT_DIR, lang, legalPage)), `content/${lang}/${legalPage} must NOT exist`);
            assert.ok(!fs.existsSync(path.join(WEBSITE_DIR, lang, legalPage)), `apps/website/${lang}/${legalPage} must NOT exist`);
        }
    }

    // 2. Test banner mechanism when a legal page is rendered
    const sampleEnglishPrivacy = fs.readFileSync(path.join(WEBSITE_DIR, 'privacy.html'), 'utf8');
    const legalDate = extractLegalDate(sampleEnglishPrivacy);
    assert.ok(legalDate, 'legal date extracted from privacy.html');

    const sampleDraftPrivacy = `<!-- source-hash: ${pageContentHash(sampleEnglishPrivacy)} -->\n${sampleEnglishPrivacy}`;
    const renderedEsPrivacy = renderTranslatedPage('es', 'privacy.html', sampleDraftPrivacy, sampleEnglishPrivacy);

    assert.ok(renderedEsPrivacy.includes('website-legal-banner'), 'rendered translated legal page includes legal banner');
    assert.ok(renderedEsPrivacy.includes(legalDate), 'legal banner mentions the English version date');
    assert.ok(renderedEsPrivacy.includes('href="../privacy.html"'), 'legal banner links to English version');
    const legalContentIdx = renderedEsPrivacy.indexOf('<section class="legal-content');
    const legalBannerIdx = renderedEsPrivacy.indexOf('website-legal-banner');
    assert.ok(legalBannerIdx > legalContentIdx, 'legal banner is inside legal-content container, not before it');

    // 3. Verify hreflang tags on legal pages only include en and x-default (no dead links, extensionless absolute URLs)
    const privacyHreflang = buildHreflangTags('privacy.html');
    assert.ok(privacyHreflang.includes('hreflang="en" href="https://beanpool.org/privacy"'), 'legal page includes extensionless absolute en hreflang');
    assert.ok(privacyHreflang.includes('hreflang="x-default" href="https://beanpool.org/privacy"'), 'legal page includes extensionless absolute x-default hreflang');
    assert.ok(!privacyHreflang.includes('.html'), 'legal page hreflang does not contain .html');
    assert.ok(!privacyHreflang.includes('hreflang="es"'), 'legal page omits unbuilt translations');

    // 4. Verify footer languages row on legal pages points each language to its home page (/es/)
    const legalFooter = buildFooterLanguagesRow('privacy.html', 'en');
    assert.ok(legalFooter.includes('href="/es/"'), 'footer row links Spanish to /es/');
    assert.ok(legalFooter.includes('href="/ar/"'), 'footer row links Arabic to /ar/');
    assert.ok(!legalFooter.includes('href="privacy.html" hreflang="es"'), 'footer row does not link Spanish to English privacy.html');
});

test('outdated translation displays "This page is newer in English." banner linking to English', () => {
    const sampleEnglishRules = fs.readFileSync(path.join(WEBSITE_DIR, 'rules.html'), 'utf8');
    const staleHash = '0000000000000000'; // deliberately stale
    const sampleStaleContent = `<!-- source-hash: ${staleHash} -->\n${sampleEnglishRules}`;

    const rendered = renderTranslatedPage('es', 'rules.html', sampleStaleContent, sampleEnglishRules);
    assert.ok(rendered.includes('website-stale-banner'), 'stale translation includes website-stale-banner');
    assert.ok(rendered.includes('href="../rules.html"'), 'stale banner links to English rules.html');
    const rulesContentIdx = rendered.indexOf('<section class="legal-content');
    const rulesBannerIdx = rendered.indexOf('website-stale-banner');
    assert.ok(rulesBannerIdx > rulesContentIdx, 'stale banner is inside legal-content container, not before it');

    // Also test hero-container on index.html
    const sampleEnglishIndex = fs.readFileSync(path.join(WEBSITE_DIR, 'index.html'), 'utf8');
    const sampleStaleIndex = `<!-- source-hash: ${staleHash} -->\n${sampleEnglishIndex}`;
    const renderedIndex = renderTranslatedPage('es', 'index.html', sampleStaleIndex, sampleEnglishIndex);
    assert.ok(renderedIndex.includes('website-stale-banner'), 'stale index includes website-stale-banner');
    const heroContainerIdx = renderedIndex.indexOf('hero-container');
    const indexBannerIdx = renderedIndex.indexOf('website-stale-banner');
    assert.ok(indexBannerIdx > heroContainerIdx, 'stale banner is inside hero-container, not before it');
});

test('every translated page says "Machine translation" once and links to its English original; --check flags a page without it', () => {
    // English: the line the house rule asks for, word for word
    assert.equal(`${MACHINE_WORDS.en.note} ${MACHINE_WORDS.en.link}`, 'Machine translation. Read the English original →');

    for (const lang of GUIDE_LANGS) {
        const words = MACHINE_WORDS[lang];
        assert.ok(words && words.note.trim() && words.link.trim(), `${lang} has a machine-translation line`);
        assert.notEqual(`${words.note} ${words.link}`, `${MACHINE_WORDS.en.note} ${MACHINE_WORDS.en.link}`, `${lang}'s line is translated, not the English`);
        for (const page of TRANSLATED_PAGES) {
            const generated = fs.readFileSync(path.join(WEBSITE_DIR, lang, page), 'utf8');
            assert.equal((generated.match(/class="website-machine-banner"/g) || []).length, 1, `${lang}/${page} carries the label exactly once`);
            const original = page === '404.html' ? '/404.html' : `../${page}`; // the 404 page is served at any depth
            assert.ok(generated.includes(`<div class="website-machine-banner"><p>${words.note} <a href="${original}">${words.link}</a></p></div>`),
                `${lang}/${page} labels itself and links to ${original}`);
        }
    }

    // English pages are the original: no label
    for (const page of ALL_PAGES) {
        assert.ok(!fs.readFileSync(path.join(WEBSITE_DIR, page), 'utf8').includes('website-machine-banner'), `English ${page} carries no label`);
    }

    // A stale page has both lines, the machine label above the stale one; rendering twice never doubles either
    const english = fs.readFileSync(path.join(WEBSITE_DIR, 'rules.html'), 'utf8');
    const stale = `<!-- source-hash: 0000000000000000 -->\n${english}`;
    const once = renderTranslatedPage('de', 'rules.html', stale, english);
    assert.ok(once.indexOf('website-machine-banner') > 0 && once.indexOf('website-machine-banner') < once.indexOf('website-stale-banner'),
        'the machine label sits above the stale banner');
    const twice = renderTranslatedPage('de', 'rules.html', `<!-- source-hash: 0000000000000000 -->\n${once}`, english);
    assert.equal((twice.match(/class="website-machine-banner"/g) || []).length, 1, 'a second render keeps one label');
    assert.equal((twice.match(/class="website-stale-banner"/g) || []).length, 1, 'a second render keeps one stale banner');

    // A generated page without the label fails the check (fail-first)
    const file = path.join(WEBSITE_DIR, 'fr', 'help.html');
    const original = fs.readFileSync(file, 'utf8');
    try {
        fs.writeFileSync(file, original.replace(/\s*<div class="website-machine-banner">[\s\S]*?<\/div>/, ''), 'utf8');
        assert.ok(checkWebsite().some(e => e.includes('fr/help.html is missing the machine-translation label')),
            'checkWebsite fails when a translated page has no machine-translation label');
    } finally {
        fs.writeFileSync(file, original, 'utf8');
    }
});

test('pageContentHash ignores asset queries and script injections, but changes on text edits', () => {
    const sampleEnglish = fs.readFileSync(path.join(WEBSITE_DIR, 'rules.html'), 'utf8');
    const baseHash = pageContentHash(sampleEnglish);

    // Bump ?v= query string
    const bumpedV = sampleEnglish.replace(/style\.css\?v=[0-9.]+/g, 'style.css?v=999.0');
    assert.equal(pageContentHash(bumpedV), baseHash, 'bumping ?v= asset query string does not change hash');

    // Injected script tag
    const injectedScript = sampleEnglish.replace('</body>', '    <script src="main.js"></script>\n</body>');
    assert.equal(pageContentHash(injectedScript), baseHash, 'injected script tag does not change hash');

    // Change a sentence of visible text
    const changedText = sampleEnglish.replace('The simple rules of BeanPool', 'The completely altered rules of BeanPool');
    assert.notEqual(pageContentHash(changedText), baseHash, 'modifying text content changes hash');

    // Verify when text changes, that page goes stale in every language
    for (const lang of GUIDE_LANGS) {
        const langContent = fs.readFileSync(path.join(CONTENT_DIR, lang, 'rules.html'), 'utf8');
        const rendered = renderTranslatedPage(lang, 'rules.html', langContent, changedText);
        assert.ok(rendered.includes('website-stale-banner'), `changing sentence makes rules.html stale in ${lang}`);
    }
});

test("editing words inside status.html's inline script marks that page stale in every language, while bumping ?v= leaves nothing stale", () => {
    const statusEnglish = fs.readFileSync(path.join(WEBSITE_DIR, 'status.html'), 'utf8');
    const baseHash = pageContentHash(statusEnglish);

    // 1. Bumping ?v= asset query leaves hash unchanged and nothing stale
    const bumpedV = statusEnglish.replace(/style\.css\?v=[0-9.]+/g, 'style.css?v=999.9');
    assert.equal(pageContentHash(bumpedV), baseHash, 'bumping ?v= asset query does not change hash');
    for (const lang of GUIDE_LANGS) {
        const langContent = fs.readFileSync(path.join(CONTENT_DIR, lang, 'status.html'), 'utf8');
        const rendered = renderTranslatedPage(lang, 'status.html', langContent, bumpedV);
        assert.ok(!rendered.includes('website-stale-banner'), `bumping ?v= does not make status.html stale in ${lang}`);
    }

    // 2. Editing a word inside status.html inline script changes hash and marks page stale in every language
    assert.ok(statusEnglish.includes("'Answering'"), "status.html contains inline script word 'Answering'");
    const editedScriptStatus = statusEnglish.replace("'Answering'", "'Up and answering'");
    assert.notEqual(pageContentHash(editedScriptStatus), baseHash, 'editing inline script word changes hash');
    for (const lang of GUIDE_LANGS) {
        const langContent = fs.readFileSync(path.join(CONTENT_DIR, lang, 'status.html'), 'utf8');
        const rendered = renderTranslatedPage(lang, 'status.html', langContent, editedScriptStatus);
        assert.ok(rendered.includes('website-stale-banner'), `editing inline script word makes status.html stale in ${lang}`);
    }
});

test('--draft <lang> never re-stamps an existing file hash without writing new text', () => {
    const testLang = 'es';
    const testPage = 'rules.html';
    const filePath = path.join(CONTENT_DIR, testLang, testPage);
    const originalContent = fs.readFileSync(filePath, 'utf8');
    const staleHash = '12345678abcdef01';
    const fakeStaleContent = originalContent.replace(/<!--\s*source-hash:\s*[0-9a-f]{16}\s*-->/i, `<!-- source-hash: ${staleHash} -->`);

    try {
        fs.writeFileSync(filePath, fakeStaleContent, 'utf8');
        // Run draftLanguage('es')
        draftLanguage(testLang);

        const contentAfterDraft = fs.readFileSync(filePath, 'utf8');
        assert.equal(extractSourceHash(contentAfterDraft), staleHash, 'existing file source-hash was NOT overwritten by --draft');
        assert.equal(contentAfterDraft, fakeStaleContent, 'existing file content was preserved untouched by --draft');
    } finally {
        fs.writeFileSync(filePath, originalContent, 'utf8');
    }
});

test('--mark-current <lang> <page> records current English hash on translated page and refuses missing file', () => {
    const testLang = 'es';
    const testPage = 'rules.html';
    const filePath = path.join(CONTENT_DIR, testLang, testPage);
    const originalContent = fs.readFileSync(filePath, 'utf8');
    const staleHash = '0000000000000000';
    const fakeStaleContent = originalContent.replace(/<!--\s*source-hash:\s*[0-9a-f]{16}\s*-->/i, `<!-- source-hash: ${staleHash} -->`);

    try {
        fs.writeFileSync(filePath, fakeStaleContent, 'utf8');
        assert.equal(extractSourceHash(fs.readFileSync(filePath, 'utf8')), staleHash);

        // 1. Mark current successfully records the current English hash
        const stampedHash = markCurrent(testLang, testPage);
        const enHtml = fs.readFileSync(path.join(WEBSITE_DIR, testPage), 'utf8');
        const expectedHash = pageContentHash(enHtml);
        assert.equal(stampedHash, expectedHash, 'returned hash matches current English hash');
        const updatedContent = fs.readFileSync(filePath, 'utf8');
        assert.equal(extractSourceHash(updatedContent), expectedHash, 'file source-hash was updated to current English hash');

        // 2. Also accepts page name without .html
        fs.writeFileSync(filePath, fakeStaleContent, 'utf8');
        markCurrent(testLang, 'rules');
        assert.equal(extractSourceHash(fs.readFileSync(filePath, 'utf8')), expectedHash);

        // 3. Refuses a page whose translation source file is missing
        assert.throws(() => markCurrent('es', 'nonexistent.html'), /unknown or untranslated page/);

        // Create a missing condition for a valid page
        const tmpMissingPage = path.join(CONTENT_DIR, 'es', 'status.html');
        const statusBak = fs.readFileSync(tmpMissingPage, 'utf8');
        try {
            fs.rmSync(tmpMissingPage);
            assert.throws(() => markCurrent('es', 'status.html'), /Translation source file missing/);
        } finally {
            fs.writeFileSync(tmpMissingPage, statusBak, 'utf8');
        }

        // 4. Refuses an invalid language
        assert.throws(() => markCurrent('xx', 'rules.html'), /unknown or invalid language/);
    } finally {
        fs.writeFileSync(filePath, originalContent, 'utf8');
    }
});

test('main.js WORDS dictionary translates strings by document.documentElement.lang', () => {
    const mainJsText = fs.readFileSync(path.join(WEBSITE_DIR, 'main.js'), 'utf8');

    // Run in jsdom with Spanish lang
    const domEs = new JSDOM(`<!DOCTYPE html><html lang="es"><body><div id="nodes-map"></div></body></html>`, { runScripts: 'dangerously' });
    domEs.window.eval(mainJsText);

    // Verify word function exists and translates
    const wordFn = domEs.window.eval('word');
    assert.equal(wordFn('noneNear'), 'Aún no hay una comunidad cerca de ti.');
    assert.equal(wordFn('members', 5), '5 miembros');
    assert.equal(wordFn('radius', 10), 'Radio de 10km');

    // Run in jsdom with English lang
    const domEn = new JSDOM(`<!DOCTYPE html><html lang="en"><body><div id="nodes-map"></div></body></html>`, { runScripts: 'dangerously' });
    domEn.window.eval(mainJsText);
    const wordFnEn = domEn.window.eval('word');
    assert.equal(wordFnEn('noneNear'), 'No community near you yet.');
    assert.equal(wordFnEn('members', 5), '5 members');
    assert.equal(wordFnEn('radius', 10), '10km radius');

    // Verify all 25 languages exist in WORDS and have every key
    const wordsTable = domEn.window.WORDS;
    const REQUIRED_KEYS = [
        'noneNear', 'notLoaded', 'members', 'radius', 'see',
        'subscribing', 'alreadySubscribed', 'checkInbox', 'somethingWrong',
        'subscribe', 'readIn'
    ];
    for (const lang of LANGS) {
        assert.ok(wordsTable[lang], `WORDS must contain language ${lang}`);
        for (const key of REQUIRED_KEYS) {
            assert.ok(wordsTable[lang][key] !== undefined, `WORDS[${lang}] missing key ${key}`);
        }
        assert.equal(typeof wordsTable[lang].members, 'function', `WORDS[${lang}].members must be a function`);
        assert.equal(typeof wordsTable[lang].radius, 'function', `WORDS[${lang}].radius must be a function`);
        assert.equal(typeof wordsTable[lang].see, 'function', `WORDS[${lang}].see must be a function`);
        assert.equal(typeof wordsTable[lang].readIn, 'function', `WORDS[${lang}].readIn must be a function`);
    }
    assert.equal(wordsTable.id.readIn('Bahasa Indonesia'), 'Baca ini dalam Bahasa Indonesia →', 'Indonesian readIn avoids redundant "bahasa"');
    // A directory row's link is "See {name}" (front doors S15), its name in every language.
    for (const lang of LANGS) assert.ok(wordsTable[lang].see('Riverbend Commons').includes('Riverbend Commons'), `WORDS[${lang}].see names the community`);
});

test("a directory row's popup links the community's address as \"See {name}\" (front doors S15)", () => {
    const mainJsText = fs.readFileSync(path.join(WEBSITE_DIR, 'main.js'), 'utf8');
    const dom = new JSDOM(`<!DOCTYPE html><html lang="en"><body><div id="nodes-map"></div></body></html>`, { runScripts: 'dangerously' });
    dom.window.eval(mainJsText);
    const popup = (node) => dom.window.eval('directoryPopup')(dom.window.eval('readRow')(node));
    const named = popup({ community_name: 'Castlemaine BeanPool', node_url: 'https://castlemaine.beanpool.org', member_count: 9 });
    const link = named.querySelector('a[href="https://castlemaine.beanpool.org"]');
    assert.ok(link, 'the link goes to the community\'s own address, as before');
    assert.equal(link.textContent, 'See Castlemaine BeanPool');
    const unnamed = popup({ community_name: 'BeanPool Community', node_url: 'https://gippsland.beanpool.org' });
    assert.equal(unnamed.querySelector('a[href="https://gippsland.beanpool.org"]').textContent, 'See gippsland.beanpool.org', 'a default name is shown as the host');
    const es = new JSDOM(`<!DOCTYPE html><html lang="es"><body><div id="nodes-map"></div></body></html>`, { runScripts: 'dangerously' });
    es.window.eval(mainJsText);
    const esPopup = es.window.eval('directoryPopup')(es.window.eval('readRow')({ community_name: 'Castlemaine BeanPool', node_url: 'https://castlemaine.beanpool.org' }));
    assert.equal(esPopup.querySelector('a').textContent, 'Ver Castlemaine BeanPool');
});

test('main.js on English page presents "Read this in <language>" banner when navigator.language matches without choice cookie', () => {
    const mainJsText = fs.readFileSync(path.join(WEBSITE_DIR, 'main.js'), 'utf8');

    // Test 1: Spanish visitor on English page, no cookie -> banner appears
    const dom1 = new JSDOM(`<!DOCTYPE html><html lang="en"><body><div id="navbar"></div></body></html>`, {
        url: 'https://beanpool.org/rules.html',
        runScripts: 'dangerously'
    });
    Object.defineProperty(dom1.window.navigator, 'language', { value: 'es-ES', configurable: true });
    Object.defineProperty(dom1.window.navigator, 'languages', { value: ['es-ES', 'es'], configurable: true });
    dom1.window.eval(mainJsText);

    const banner1 = dom1.window.document.getElementById('read-in-banner');
    assert.ok(banner1, 'banner appears for Spanish visitor on English page');
    assert.ok(banner1.textContent.includes('Español'), 'banner mentions Español');
    assert.ok(dom1.window.document.body.classList.contains('has-read-in-banner'), 'body has has-read-in-banner class when banner is active');
    assert.equal(dom1.window.document.documentElement.style.getPropertyValue('--banner-height'), '61px', 'sets --banner-height custom property');
    const link = banner1.querySelector('a');
    assert.equal(link.getAttribute('href'), 'https://beanpool.org/es/rules', 'banner link points to extensionless absolute https://beanpool.org/es/rules');
    assert.equal(link.getAttribute('lang'), 'es', 'banner link sets lang to target language');
    assert.equal(link.getAttribute('dir'), 'auto', 'banner link sets dir="auto"');
    assert.equal(link.textContent, 'Leer esto en Español →', 'banner link uses target language readIn string');

    // Test 1b: Homepage links to extensionless absolute /es/
    const domHome = new JSDOM(`<!DOCTYPE html><html lang="en"><body><div id="navbar"></div></body></html>`, {
        url: 'https://beanpool.org/',
        runScripts: 'dangerously'
    });
    Object.defineProperty(domHome.window.navigator, 'language', { value: 'es-ES', configurable: true });
    Object.defineProperty(domHome.window.navigator, 'languages', { value: ['es-ES', 'es'], configurable: true });
    domHome.window.eval(mainJsText);
    const homeBanner = domHome.window.document.getElementById('read-in-banner');
    assert.ok(homeBanner, 'banner appears on homepage');
    assert.equal(homeBanner.querySelector('a').getAttribute('href'), 'https://beanpool.org/es/', 'homepage banner links to https://beanpool.org/es/');
    assert.equal(homeBanner.querySelector('a').getAttribute('dir'), 'auto', 'homepage banner link sets dir="auto"');

    // Test 1c: Extensionless path /rules links to /es/rules
    const domRulesExtless = new JSDOM(`<!DOCTYPE html><html lang="en"><body><div id="navbar"></div></body></html>`, {
        url: 'https://beanpool.org/rules',
        runScripts: 'dangerously'
    });
    Object.defineProperty(domRulesExtless.window.navigator, 'language', { value: 'es-ES', configurable: true });
    Object.defineProperty(domRulesExtless.window.navigator, 'languages', { value: ['es-ES', 'es'], configurable: true });
    domRulesExtless.window.eval(mainJsText);
    assert.equal(domRulesExtless.window.document.getElementById('read-in-banner').querySelector('a').getAttribute('href'), 'https://beanpool.org/es/rules');
    assert.equal(domRulesExtless.window.document.getElementById('read-in-banner').querySelector('a').getAttribute('dir'), 'auto');

    // Test 2: Cookie already set -> banner does NOT appear
    const dom2 = new JSDOM(`<!DOCTYPE html><html lang="en"><body><div id="navbar"></div></body></html>`, {
        url: 'https://beanpool.org/rules.html',
        runScripts: 'dangerously'
    });
    Object.defineProperty(dom2.window.navigator, 'language', { value: 'es-ES', configurable: true });
    dom2.window.document.cookie = 'beanpool_lang=es;path=/';
    dom2.window.eval(mainJsText);

    const banner2 = dom2.window.document.getElementById('read-in-banner');
    assert.equal(banner2, null, 'banner does not appear when choice cookie is set');

    // Test 3: Dismiss button sets cookie with Secure flag on HTTPS and clears body class
    const closeBtn = banner1.querySelector('.read-in-close');
    closeBtn.click();
    assert.ok(dom1.window.document.cookie.includes('beanpool_lang=en'), 'dismiss sets beanpool_lang=en cookie');
    assert.equal(dom1.window.document.getElementById('read-in-banner'), null, 'banner element is removed after dismiss');
    assert.ok(!dom1.window.document.body.classList.contains('has-read-in-banner'), 'has-read-in-banner class removed on dismiss');
    assert.equal(dom1.window.document.documentElement.style.getPropertyValue('--banner-height'), '', '--banner-height property removed on dismiss');

    // Test 4: Bilingual user with English primary ['en-US', 'es'] does NOT see banner
    const dom4 = new JSDOM(`<!DOCTYPE html><html lang="en"><body><div id="navbar"></div></body></html>`, {
        url: 'https://beanpool.org/rules.html',
        runScripts: 'dangerously'
    });
    Object.defineProperty(dom4.window.navigator, 'language', { value: 'en-US', configurable: true });
    Object.defineProperty(dom4.window.navigator, 'languages', { value: ['en-US', 'es'], configurable: true });
    dom4.window.eval(mainJsText);
    assert.equal(dom4.window.document.getElementById('read-in-banner'), null, 'banner does not appear for bilingual user with English primary');

    // Test 5: Untranslated legal pages suppress banner to avoid 404 links (with or without .html)
    for (const legalPage of ['privacy', 'privacy.html', 'terms', 'terms.html', 'data-deletion', 'data-deletion.html']) {
        const domLegal = new JSDOM(`<!DOCTYPE html><html lang="en"><body><div id="navbar"></div></body></html>`, {
            url: `https://beanpool.org/${legalPage}`,
            runScripts: 'dangerously'
        });
        Object.defineProperty(domLegal.window.navigator, 'language', { value: 'es-ES', configurable: true });
        Object.defineProperty(domLegal.window.navigator, 'languages', { value: ['es-ES', 'es'], configurable: true });
        domLegal.window.eval(mainJsText);
        assert.equal(domLegal.window.document.getElementById('read-in-banner'), null, `banner does not appear on legal page ${legalPage}`);
    }
});

test('browser guard: a parser-blocking head script on a host that never answers does not hold page.goto, and the real pages\' outside scripts are refused', async () => {
    // A host that accepts and never answers, reached as "localhost" so it is not the allowed 127.0.0.1.
    const hang = net.createServer(s => { s.on('error', () => {}); });
    await new Promise(r => hang.listen(0, '127.0.0.1', r));
    const hangPort = hang.address().port;
    const server = http.createServer((req, res) => {
        if (req.url === '/page.html') {
            res.writeHead(200, { 'content-type': 'text/html' });
            res.end(`<!doctype html><html><head><script src="http://localhost:${hangPort}/blocking.js"></script></head><body>ok</body></html>`);
            return;
        }
        let p = path.join(WEBSITE_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
        if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
        if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' }[path.extname(p)] || 'application/octet-stream' });
        fs.createReadStream(p).pipe(res);
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const guarded = await launchBrowser();
    const unguarded = await launchBrowser({ blockOutside: false });
    try {
        // Without the guard the blocking script holds domcontentloaded: this is the CI timeout, at 3 s instead of 30 s.
        const stuck = await unguarded.newPage();
        await assert.rejects(
            stuck.goto(`http://127.0.0.1:${port}/page.html`, { waitUntil: 'domcontentloaded', timeout: 3000 }),
            /Timeout 3000ms exceeded/,
            'a head script on a stalled host holds page.goto (the failure the guard prevents)'
        );
        // With the guard it is refused at once.
        const page = await guarded.newPage();
        const t0 = Date.now();
        await page.goto(`http://127.0.0.1:${port}/page.html`, { waitUntil: 'domcontentloaded', timeout: 3000 });
        assert.ok(Date.now() - t0 < 3000, 'guarded goto does not wait for the outside host');

        // The real pages do pull scripts from outside hosts; the guard must refuse every one of them.
        const refused = [];
        page.on('requestfailed', req => refused.push(new URL(req.url()).hostname));
        await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load', timeout: 10000 });
        assert.ok(refused.length > 0, 'index.html asks for outside scripts, and they are refused');
        assert.ok(refused.every(h => h !== LOCAL_HOST), 'only outside hosts are refused');
    } finally {
        await guarded.close();
        await unguarded.close();
        server.close();
        hang.close();
    }
});

test('320px viewport layout in Arabic (ar) has no horizontal overflow in headless Chromium', async () => {
    const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' };

    const server = http.createServer((req, res) => {
        let p = path.join(WEBSITE_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
        if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
        if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
        fs.createReadStream(p).pipe(res);
    });

    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const browser = await launchBrowser();

    try {
        const page = await browser.newPage({ viewport: { width: 320, height: 600 } });

        for (const testPage of ['ar/index.html', 'ar/rules.html', 'ar/getting-started.html', 'ar/help.html']) {
            await page.goto(`http://127.0.0.1:${port}/${testPage}`, { waitUntil: 'load' });
            const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
            const bodyDir = await page.evaluate(() => document.body.getAttribute('dir'));

            assert.equal(bodyDir, 'rtl', `${testPage} has dir="rtl" on body`);
            assert.ok(scrollWidth <= 320, `${testPage} scrollWidth (${scrollWidth}) <= 320 at 320px width`);
        }
    } finally {
        await browser.close();
        server.close();
    }
});

test('RTL navbar is mirrored at 1280px in headless Chromium with logo on the right', async () => {
    const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' };

    const server = http.createServer((req, res) => {
        let p = path.join(WEBSITE_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
        if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
        if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
        fs.createReadStream(p).pipe(res);
    });

    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const browser = await launchBrowser();

    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

        await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load' });
        const enLogoBox = await page.locator('#navbar .logo').boundingBox();
        assert.ok(enLogoBox && enLogoBox.x < 100, `English logo on left (x=${enLogoBox?.x})`);

        await page.goto(`http://127.0.0.1:${port}/ar/index.html`, { waitUntil: 'load' });
        const arLogoBox = await page.locator('#navbar .logo').boundingBox();
        assert.ok(arLogoBox && arLogoBox.x > 800, `Arabic logo mirrored to right (x=${arLogoBox?.x})`);
    } finally {
        await browser.close();
        server.close();
    }
});

test('language banner on mobile (320px) does not overlap fixed navbar in headless Chromium', async () => {
    const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' };

    const server = http.createServer((req, res) => {
        let p = path.join(WEBSITE_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
        if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
        if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
        fs.createReadStream(p).pipe(res);
    });

    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const browser = await launchBrowser();

    try {
        const context = await browser.newContext({
            viewport: { width: 320, height: 600 },
            locale: 'es-ES'
        });
        const page = await context.newPage();
        await page.goto(`http://127.0.0.1:${port}/rules.html`, { waitUntil: 'load' });

        await page.waitForFunction(() => {
            const nav = document.getElementById('navbar');
            const prop = document.documentElement.style.getPropertyValue('--banner-height');
            return nav && prop && window.getComputedStyle(nav).top === prop;
        });

        const layout = await page.evaluate(() => {
            const banner = document.getElementById('read-in-banner');
            const nav = document.getElementById('navbar');
            if (!banner || !nav) return null;
            const bRect = banner.getBoundingClientRect();
            const nRect = nav.getBoundingClientRect();
            return {
                bannerHeight: bRect.height,
                bannerBottom: bRect.bottom,
                navTop: nRect.top,
                computedTop: window.getComputedStyle(nav).top,
                customProp: document.documentElement.style.getPropertyValue('--banner-height')
            };
        });

        assert.ok(layout, 'banner and navbar are present in Chromium');
        assert.ok(layout.bannerHeight >= 44, `banner height (${layout.bannerHeight}) meets touch target requirements`);
        assert.equal(layout.computedTop, layout.customProp, 'navbar computed top matches --banner-height');
        assert.ok(layout.navTop >= layout.bannerBottom - 0.1, `navbar top (${layout.navTop}) must be at or below banner bottom (${layout.bannerBottom}) with no overlap`);
        assert.equal(layout.customProp, `${Math.round(layout.bannerHeight)}px`, 'custom property matches banner height');

        // Test dismiss cleanup
        await page.click('.read-in-close');
        await page.waitForFunction(() => {
            const nav = document.getElementById('navbar');
            return nav && window.getComputedStyle(nav).top === '0px';
        });
        const afterDismiss = await page.evaluate(() => {
            const banner = document.getElementById('read-in-banner');
            const nav = document.getElementById('navbar');
            return {
                bannerPresent: !!banner,
                navTop: nav ? nav.getBoundingClientRect().top : -1,
                computedTop: nav ? window.getComputedStyle(nav).top : '',
                customProp: document.documentElement.style.getPropertyValue('--banner-height')
            };
        });

        assert.equal(afterDismiss.bannerPresent, false, 'banner removed on dismiss');
        assert.equal(afterDismiss.computedTop, '0px', 'navbar computed top returns to 0px after banner dismiss');
        assert.equal(afterDismiss.customProp, '', 'custom property cleared on dismiss');
    } finally {
        await browser.close();
        server.close();
    }
});

test('stale banner renders inside legal-content and is not obscured by fixed navbar in headless Chromium', async () => {
    const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' };

    const sampleEnglishRules = fs.readFileSync(path.join(WEBSITE_DIR, 'rules.html'), 'utf8');
    const staleHash = '0000000000000000';
    const sampleStaleContent = `<!-- source-hash: ${staleHash} -->\n${sampleEnglishRules}`;
    const renderedStaleRules = renderTranslatedPage('es', 'rules.html', sampleStaleContent, sampleEnglishRules);

    const server = http.createServer((req, res) => {
        const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        if (urlPath === '/stale-rules.html') {
            res.writeHead(200, { 'content-type': 'text/html' });
            res.end(renderedStaleRules);
            return;
        }
        let p = path.join(WEBSITE_DIR, urlPath);
        if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
        if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
        fs.createReadStream(p).pipe(res);
    });

    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const browser = await launchBrowser();

    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
        await page.goto(`http://127.0.0.1:${port}/stale-rules.html`, { waitUntil: 'load' });

        const layout = await page.evaluate(() => {
            const banner = document.querySelector('.website-stale-banner');
            const nav = document.getElementById('navbar');
            if (!banner || !nav) return null;
            const bRect = banner.getBoundingClientRect();
            const nRect = nav.getBoundingClientRect();
            return {
                bannerTop: bRect.top,
                bannerBottom: bRect.bottom,
                navBottom: nRect.bottom
            };
        });

        assert.ok(layout, 'stale banner and navbar are present in Chromium');
        assert.ok(layout.bannerTop >= layout.navBottom, `stale banner top (${layout.bannerTop}) must be at or below navbar bottom (${layout.navBottom}) with zero overlap`);
    } finally {
        await browser.close();
        server.close();
    }
});

test('apps/website/_headers matches at most one rule per path', () => {
    const headersFile = path.join(WEBSITE_DIR, '_headers');
    const content = fs.readFileSync(headersFile, 'utf8');
    const rules = content.split('\n').filter(l => l.startsWith('/')).map(l => l.trim());

    function matches(rule, p) {
        const re = new RegExp(`^${rule.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
        return re.test(p);
    }

    const testPaths = [
        '/guide/guide.json',
        ...GUIDE_LANGS.map(l => `/guide/${l}/guide.json`),
        '/rules.html',
        '/es/rules.html'
    ];

    for (const p of testPaths) {
        const hits = rules.filter(r => matches(r, p));
        assert.ok(hits.length <= 1, `${p} matched ${hits.length} rules: ${hits.join(', ')}`);
    }
});

test('apps/website/_headers keeps the home page phone pictures a week in the cache, under one rule', () => {
    const headers = fs.readFileSync(path.join(WEBSITE_DIR, '_headers'), 'utf8').split('\n');
    const at = headers.findIndex(l => l.trim() === '/assets/screenshots/*');
    assert.ok(at >= 0, '_headers has a rule for /assets/screenshots/*');
    assert.equal(headers[at + 1].trim(), 'Cache-Control: public, max-age=604800', 'the rule is a week (604800 s) in the cache');
    const rules = headers.filter(l => l.startsWith('/')).map(l => l.trim());
    assert.equal(rules.filter(r => r === '/assets/screenshots/*').length, 1, 'the rule is there once');
    // No other rule reaches a picture's path (Cloudflare would join two rules' headers).
    const others = rules.filter(r => r !== '/assets/screenshots/*' && new RegExp(`^${r.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test('/assets/screenshots/phone-home-light-360.webp'));
    assert.deepEqual(others, [], 'no other rule matches a screenshot path');
});

/** Every file name the home page's "A look inside" section points at: five screens, light and dark, 360 and 720 px wide. */
const SEE_IT_FILES = ['home', 'market', 'listing', 'deal', 'ledger'].flatMap(screen =>
    ['light', 'dark'].flatMap(scheme => [360, 720].map(w => `assets/screenshots/phone-${screen}-${scheme}-${w}.webp`)));

test('a translated copy moves every srcset candidate (img and picture <source>) to ../assets/, not only src', () => {
    const english = fs.readFileSync(path.join(WEBSITE_DIR, 'index.html'), 'utf8');
    assert.ok(english.includes('id="see-it"'), 'the English home page has the #see-it section');

    // The English page stands in for a translated source: the same markup and paths a translator copies.
    const render = (html) => renderTranslatedPage('es', 'index.html', `<!-- source-hash: ${pageContentHash(english)} -->\n${html}`, english);
    const rendered = render(english);
    assert.ok(
        rendered.includes('<source media="(prefers-color-scheme: dark)" srcset="../assets/screenshots/phone-home-dark-360.webp 1x, ../assets/screenshots/phone-home-dark-720.webp 2x">'),
        'the dark <source> lists both of its candidates under ../assets/');
    assert.ok(
        rendered.includes('src="../assets/screenshots/phone-home-light-360.webp" srcset="../assets/screenshots/phone-home-light-360.webp 1x, ../assets/screenshots/phone-home-light-720.webp 2x"'),
        'the light <img> moves its src and both srcset candidates');
    const stray = [...rendered.matchAll(/\b(?:src|srcset)="([^"]*)"/g)]
        .flatMap(m => m[1].split(',').map(c => c.trim().split(/\s+/)[0]))
        .filter(u => /^assets\//.test(u) || /^\.\.\/\.\.\/assets\//.test(u));
    assert.deepEqual(stray, [], 'no src or srcset candidate is left as assets/… (or moved twice)');
    for (const file of SEE_IT_FILES) {
        assert.ok(rendered.includes(`../${file}`), `the copy points at ../${file}`);
    }

    // A list written across lines, and a candidate that is already one level up, are each handled.
    const spread = english.replace('srcset="assets/screenshots/phone-market-dark-360.webp 1x, assets/screenshots/phone-market-dark-720.webp 2x"',
        'srcset="\n  assets/screenshots/phone-market-dark-360.webp 1x,\n  assets/screenshots/phone-market-dark-720.webp 2x"');
    assert.notEqual(spread, english, 'the test page really has the list spread across lines');
    const renderedSpread = render(spread);
    assert.ok(renderedSpread.includes('srcset="\n  ../assets/screenshots/phone-market-dark-360.webp 1x,\n  ../assets/screenshots/phone-market-dark-720.webp 2x"'),
        'a list spread over several lines moves every candidate');
    const already = english.replace('srcset="assets/screenshots/phone-listing-dark-360.webp 1x, assets/screenshots/phone-listing-dark-720.webp 2x"',
        'srcset="../assets/screenshots/phone-listing-dark-360.webp 1x, assets/screenshots/phone-listing-dark-720.webp 2x"');
    assert.ok(render(already).includes('srcset="../assets/screenshots/phone-listing-dark-360.webp 1x, ../assets/screenshots/phone-listing-dark-720.webp 2x"'),
        'a candidate already under ../assets/ is left alone and its neighbour still moves');
});

test('every image on the English pages and on every <lang> copy resolves to a file (src, srcset and picture sources)', () => {
    const IMAGE_ATTRS = [['img', 'src'], ['img', 'srcset'], ['source', 'srcset']];
    let checked = 0;
    const missing = [];
    for (const lang of LANGS) {
        for (const page of lang === 'en' ? ALL_PAGES : TRANSLATED_PAGES) {
            const file = lang === 'en' ? path.join(WEBSITE_DIR, page) : path.join(WEBSITE_DIR, lang, page);
            const { document } = new JSDOM(fs.readFileSync(file, 'utf8')).window;
            for (const [tag, attr] of IMAGE_ATTRS) {
                for (const el of document.querySelectorAll(`${tag}[${attr}]`)) {
                    const urls = attr === 'srcset' ? el.getAttribute(attr).split(',').map(c => c.trim().split(/\s+/)[0]) : [el.getAttribute(attr).trim()];
                    for (const url of urls.filter(Boolean)) {
                        if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) continue; // https:, data:, … (not files of ours)
                        const clean = url.replace(/[?#].*$/, '');
                        const target = clean.startsWith('/') ? path.join(WEBSITE_DIR, clean) : path.resolve(path.dirname(file), clean);
                        checked++;
                        if (!fs.existsSync(target)) missing.push(`${path.relative(REPO_ROOT, file)}: <${tag} ${attr}> ${url}`);
                    }
                }
            }
        }
    }
    assert.deepEqual(missing, [], `images that do not resolve:\n  ${missing.join('\n  ')}`);
    assert.ok(checked > 20, `the check really looked at images (${checked})`);
});

test('the home page "A look inside" section uses exactly the 20 phone pictures on disk, five figures with captions and sizes', () => {
    const english = fs.readFileSync(path.join(WEBSITE_DIR, 'index.html'), 'utf8');
    const { document } = new JSDOM(english).window;
    const section = document.getElementById('see-it');
    assert.ok(section, 'index.html has #see-it');
    const ids = [...document.querySelectorAll('section[id]')].map(s => s.id);
    assert.ok(ids.indexOf('how-it-works') < ids.indexOf('see-it') && ids.indexOf('see-it') < ids.indexOf('features'),
        `#see-it sits between #how-it-works and #features (${ids.join(', ')})`);
    const figures = [...section.querySelectorAll('figure')];
    assert.equal(figures.length, 5, 'five figures');
    for (const f of figures) {
        assert.equal(f.querySelectorAll('picture > source[media="(prefers-color-scheme: dark)"]').length, 1, 'one dark <source>');
        const img = f.querySelector('picture > img');
        assert.ok(img, 'a light <img> in the <picture>');
        assert.equal(img.getAttribute('width'), '360');
        assert.equal(img.getAttribute('height'), '640');
        assert.equal(img.getAttribute('loading'), 'lazy');
        assert.equal(img.getAttribute('decoding'), 'async');
        assert.ok(img.getAttribute('alt').length > 20, 'alt text names what is shown');
        assert.ok(f.querySelector('figcaption')?.textContent.trim().length > 0, 'a caption');
    }
    const used = new Set([...section.querySelectorAll('img, source')].flatMap(el => [el.getAttribute('src'), ...(el.getAttribute('srcset') ?? '').split(',').map(c => c.trim().split(/\s+/)[0])]).filter(Boolean));
    assert.deepEqual([...used].sort(), [...SEE_IT_FILES].sort(), 'the section uses the 20 files, no other');
    const onDisk = fs.readdirSync(path.join(WEBSITE_DIR, 'assets', 'screenshots')).map(f => `assets/screenshots/${f}`).sort();
    assert.deepEqual(onDisk, [...SEE_IT_FILES].sort(), 'assets/screenshots holds those 20 files and nothing left over');
});

test('"A look inside" lays out 2, 3 and 5 across, never scrolls sideways, and picks the picture for the visitor\'s light or dark setting', async () => {
    const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
    const server = http.createServer((req, res) => {
        let p = path.join(WEBSITE_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
        if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
        if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
        fs.createReadStream(p).pipe(res);
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const browser = await launchBrowser();
    try {
        const cases = [
            { width: 320, across: 2, scale: 1 },
            { width: 390, across: 2, scale: 2 },
            { width: 640, across: 2, scale: 1 },
            { width: 641, across: 3, scale: 1 },
            { width: 1023, across: 3, scale: 1 },
            { width: 1024, across: 5, scale: 1 },
            { width: 1280, across: 5, scale: 2 },
        ];
        for (const { width, across, scale } of cases) {
            for (const scheme of ['light', 'dark']) {
                const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: scheme, deviceScaleFactor: scale });
                await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load' });
                await page.locator('#see-it').scrollIntoViewIfNeeded();
                await page.waitForFunction(() => [...document.querySelectorAll('#see-it img')].every(i => i.complete), null, { timeout: 15000 });
                const m = await page.evaluate(() => {
                    const figs = [...document.querySelectorAll('#see-it figure')];
                    const rects = figs.map(f => f.getBoundingClientRect());
                    const imgs = [...document.querySelectorAll('#see-it img')];
                    return {
                        count: figs.length,
                        firstRow: rects.filter(r => Math.abs(r.top - rects[0].top) < 2).length,
                        rowTops: [...new Set(rects.map(r => Math.round(r.top)))].length,
                        rightMost: Math.max(...rects.map(r => r.right)),
                        leftMost: Math.min(...rects.map(r => r.left)),
                        scrollWidth: document.documentElement.scrollWidth,
                        clientWidth: document.documentElement.clientWidth,
                        loaded: imgs.map(i => i.naturalWidth > 0),
                        current: imgs.map(i => i.currentSrc),
                        shapes: imgs.map(i => Math.abs(i.getBoundingClientRect().height / i.getBoundingClientRect().width - 16 / 9) < 0.02),
                    };
                });
                const where = `${width}px ${scheme} @${scale}x`;
                assert.equal(m.count, 5, `${where}: five figures`);
                assert.equal(m.firstRow, across, `${where}: ${across} across in the first row`);
                assert.equal(m.rowTops, Math.ceil(5 / across), `${where}: ${Math.ceil(5 / across)} rows`);
                assert.ok(m.scrollWidth <= m.clientWidth, `${where}: no sideways scroll (scrollWidth ${m.scrollWidth} <= clientWidth ${m.clientWidth})`);
                assert.ok(m.leftMost >= 0 && m.rightMost <= width, `${where}: every figure inside the viewport (${m.leftMost}..${m.rightMost})`);
                assert.ok(m.loaded.every(Boolean), `${where}: every picture loaded`);
                assert.ok(m.shapes.every(Boolean), `${where}: every picture keeps the phone's 9:16 shape`);
                for (const src of m.current) {
                    assert.ok(src.includes(`-${scheme}-${scale === 2 ? 720 : 360}.webp`), `${where}: picked ${src}`);
                }
                await page.close();
            }
        }
    } finally {
        await browser.close();
        server.close();
    }
});

test('nothing under apps/website/ is a translation source', () => {
    assert.ok(!fs.existsSync(path.join(WEBSITE_DIR, 'content')), 'apps/website/content must NOT exist');
    assert.ok(fs.existsSync(CONTENT_DIR), 'apps/website-src/content exists');
    for (const lang of GUIDE_LANGS) {
        assert.ok(!fs.existsSync(path.join(WEBSITE_DIR, 'content', lang)), `apps/website/content/${lang} must NOT exist`);
        assert.ok(fs.existsSync(path.join(CONTENT_DIR, lang)), `apps/website-src/content/${lang} exists`);
    }
});

test('every generated and English page has top menu language buttons (desktop and phone) with accessible name', () => {
    // English pages
    for (const page of ALL_PAGES) {
        const file = path.join(WEBSITE_DIR, page);
        const html = fs.readFileSync(file, 'utf8');

        // Check desktop lang button
        assert.ok(html.includes('class="lang-menu desktop-lang-menu"'), `en/${page} has desktop-lang-menu`);
        assert.ok(html.includes(`aria-label="${CHOOSE_LANGUAGE_WORDS.en}"`), `en/${page} desktop button has aria-label="${CHOOSE_LANGUAGE_WORDS.en}"`);

        // Check phone lang button on pages with phone menu (.has-menu / .nav-menu)
        if (html.includes('class="nav-menu"')) {
            assert.ok(html.includes('class="lang-menu phone-lang-menu"'), `en/${page} has phone-lang-menu`);
            assert.ok(html.includes(`aria-label="${CHOOSE_LANGUAGE_WORDS.en}"`), `en/${page} phone button has aria-label="${CHOOSE_LANGUAGE_WORDS.en}"`);
        }
    }

    // Translated pages
    for (const lang of GUIDE_LANGS) {
        for (const page of TRANSLATED_PAGES) {
            const file = path.join(WEBSITE_DIR, lang, page);
            const html = fs.readFileSync(file, 'utf8');

            const expectedLabel = CHOOSE_LANGUAGE_WORDS[lang];
            assert.ok(html.includes('class="lang-menu desktop-lang-menu"'), `${lang}/${page} has desktop-lang-menu`);
            assert.ok(html.includes(`aria-label="${expectedLabel}"`), `${lang}/${page} desktop button has aria-label="${expectedLabel}"`);

            if (html.includes('class="nav-menu"')) {
                assert.ok(html.includes('class="lang-menu phone-lang-menu"'), `${lang}/${page} has phone-lang-menu`);
                assert.ok(html.includes(`aria-label="${expectedLabel}"`), `${lang}/${page} phone button has aria-label="${expectedLabel}"`);
            }
        }
    }
});

test('language menu in top menu opens the same list of 25 languages with own names and marks aria-current="page"', () => {
    for (const lang of LANGS) {
        const pagesToTest = lang === 'en' ? ALL_PAGES : TRANSLATED_PAGES;
        for (const page of pagesToTest) {
            const file = lang === 'en' ? path.join(WEBSITE_DIR, page) : path.join(WEBSITE_DIR, lang, page);
            const html = fs.readFileSync(file, 'utf8');

            const expectedLinks = getLanguageLinks(page, lang);

            // Check desktop menu links
            const desktopMenuMatch = html.match(/<details\s+class="lang-menu\s+desktop-lang-menu">([\s\S]*?)<\/details>/i);
            assert.ok(desktopMenuMatch, `desktop menu found in ${lang}/${page}`);
            const desktopDropdown = desktopMenuMatch[1];

            const menusToTest = [desktopDropdown];

            // Check phone menu links if page has phone menu
            const phoneMenuMatch = html.match(/<details\s+class="lang-menu\s+phone-lang-menu">([\s\S]*?)<\/details>/i);
            if (html.includes('class="nav-menu"')) {
                assert.ok(phoneMenuMatch, `phone menu found in ${lang}/${page}`);
                menusToTest.push(phoneMenuMatch[1]);
            }

            for (const menuHtml of menusToTest) {
                const links = [...menuHtml.matchAll(/<a\s+href="([^"]*)"\s+hreflang="([^"]*)"\s+lang="([^"]*)"(?:\s+aria-current="([^"]*)")?>([^<]*)<\/a>/gi)];
                assert.equal(links.length, 25, `${lang}/${page} menu contains 25 language links`);

                for (let i = 0; i < 25; i++) {
                    const [, href, hreflang, langAttr, ariaCurrent, text] = links[i];
                    const exp = expectedLinks[i];
                    assert.equal(hreflang, exp.lang);
                    assert.equal(langAttr, exp.lang);
                    assert.equal(href, exp.href);
                    assert.equal(text, exp.name);
                    if (exp.isCurrent) {
                        assert.equal(ariaCurrent, 'page', `current language ${exp.lang} marked with aria-current="page"`);
                    } else {
                        assert.equal(ariaCurrent, undefined, `non-current language ${exp.lang} does not have aria-current`);
                    }
                }
            }
        }
    }
});

test('keyboard interaction: Escape key closes open language menus and focuses summary button when menu had focus', () => {
    const mainJsText = fs.readFileSync(path.join(WEBSITE_DIR, 'main.js'), 'utf8');
    const dom = new JSDOM(`<!DOCTYPE html><html><body>
        <input id="outside" />
        <details class="lang-menu desktop-lang-menu" open>
            <summary class="lang-btn" aria-label="Choose language">🌐</summary>
            <div class="lang-dropdown">
                <a id="link" href="/es/">Español</a>
            </div>
        </details>
    </body></html>`, { runScripts: 'dangerously' });

    dom.window.eval(mainJsText);

    const details = dom.window.document.querySelector('.lang-menu');
    const summary = dom.window.document.querySelector('.lang-btn');
    const link = dom.window.document.querySelector('#link');
    const outsideInput = dom.window.document.querySelector('#outside');
    assert.equal(details.open, true, 'menu is initially open');

    // Case 1: Focus within the menu -> Escape returns focus to summary
    link.focus();
    const event1 = new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    dom.window.document.dispatchEvent(event1);

    assert.equal(details.open, false, 'menu is closed after Escape key');
    assert.equal(dom.window.document.activeElement, summary, 'focus returned to summary button');

    // Case 2: Focus outside the menu -> Escape closes menu without stealing focus
    details.open = true;
    outsideInput.focus();
    const event2 = new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    dom.window.document.dispatchEvent(event2);

    assert.equal(details.open, false, 'menu is closed after Escape key');
    assert.equal(dom.window.document.activeElement, outsideInput, 'focus not stolen from outside input');
});

test('browser offer banner dismissal is remembered in localStorage and works without storage', () => {
    const mainJsText = fs.readFileSync(path.join(WEBSITE_DIR, 'main.js'), 'utf8');

    // Case 1: Dismiss button records dismissal in localStorage and suppresses banner on reload
    const dom1 = new JSDOM(`<!DOCTYPE html><html lang="en"><body><div id="navbar"></div></body></html>`, {
        url: 'https://beanpool.org/rules.html',
        runScripts: 'dangerously'
    });
    Object.defineProperty(dom1.window.navigator, 'language', { value: 'es-ES', configurable: true });
    Object.defineProperty(dom1.window.navigator, 'languages', { value: ['es-ES', 'es'], configurable: true });
    dom1.window.eval(mainJsText);

    const banner1 = dom1.window.document.getElementById('read-in-banner');
    assert.ok(banner1, 'banner shown initially');
    const closeBtn = banner1.querySelector('.read-in-close');
    closeBtn.click();

    assert.equal(dom1.window.localStorage.getItem('beanpool_lang_banner_dismissed'), 'true', 'dismiss recorded in localStorage');
    assert.equal(dom1.window.localStorage.getItem('beanpool_lang'), 'en', 'dismiss records en in localStorage');

    // Next load with dismissal in localStorage but NO cookies:
    const dom1Reload = new JSDOM(`<!DOCTYPE html><html lang="en"><body><div id="navbar"></div></body></html>`, {
        url: 'https://beanpool.org/rules.html',
        runScripts: 'dangerously'
    });
    Object.defineProperty(dom1Reload.window.navigator, 'language', { value: 'es-ES', configurable: true });
    Object.defineProperty(dom1Reload.window.navigator, 'languages', { value: ['es-ES', 'es'], configurable: true });
    dom1Reload.window.localStorage.setItem('beanpool_lang_banner_dismissed', 'true');
    dom1Reload.window.eval(mainJsText);

    assert.equal(dom1Reload.window.document.getElementById('read-in-banner'), null, 'banner suppressed on reload due to localStorage dismissal');

    // Case 2: Clicking the recommendation link also marks dismissal in localStorage
    const dom2 = new JSDOM(`<!DOCTYPE html><html lang="en"><body><div id="navbar"></div></body></html>`, {
        url: 'https://beanpool.org/rules.html',
        runScripts: 'dangerously'
    });
    Object.defineProperty(dom2.window.navigator, 'language', { value: 'es-ES', configurable: true });
    Object.defineProperty(dom2.window.navigator, 'languages', { value: ['es-ES', 'es'], configurable: true });
    dom2.window.eval(mainJsText);

    const banner2 = dom2.window.document.getElementById('read-in-banner');
    assert.ok(banner2);
    const langLink = banner2.querySelector('a');
    langLink.click();
    assert.equal(dom2.window.localStorage.getItem('beanpool_lang_banner_dismissed'), 'true', 'banner link click marks dismissal in localStorage');
    assert.equal(dom2.window.localStorage.getItem('beanpool_lang'), 'es', 'banner link click records chosen language in localStorage');

    // Case 3: When localStorage throws (SecurityError / disabled storage), banner still works without error
    const dom3 = new JSDOM(`<!DOCTYPE html><html lang="en"><body><div id="navbar"></div></body></html>`, {
        url: 'https://beanpool.org/rules.html',
        runScripts: 'dangerously'
    });
    Object.defineProperty(dom3.window.navigator, 'language', { value: 'es-ES', configurable: true });
    Object.defineProperty(dom3.window.navigator, 'languages', { value: ['es-ES', 'es'], configurable: true });
    Object.defineProperty(dom3.window, 'localStorage', {
        get() {
            throw new Error('SecurityError: The operation is insecure.');
        }
    });

    assert.doesNotThrow(() => {
        dom3.window.eval(mainJsText);
    }, 'main.js does not throw when localStorage throws');
    const banner3 = dom3.window.document.getElementById('read-in-banner');
    assert.ok(banner3, 'banner still renders when localStorage throws');
    assert.doesNotThrow(() => {
        banner3.querySelector('.read-in-close').click();
    }, 'dismiss button does not throw when localStorage throws');
});

test('mobile width (320px and 360px with 1.3x text) with language menu open has no horizontal scroll and dropdown scrolls internally', async () => {
    const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' };

    const server = http.createServer((req, res) => {
        let p = path.join(WEBSITE_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
        if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
        if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
        fs.createReadStream(p).pipe(res);
    });

    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    let browser;

    try {
        browser = await launchBrowser();
        for (const width of [320, 360]) {
            for (const testPage of ['index.html', 'ar/index.html']) {
                const page = await browser.newPage({ viewport: { width, height: 640 } });
                await page.goto(`http://127.0.0.1:${port}/${testPage}`, { waitUntil: 'load' });

                // Apply 1.3x text scaling (simulating user font preference)
                await page.evaluate(() => {
                    document.documentElement.style.fontSize = '130%';
                });

                // Open the phone menu
                await page.locator('.nav-menu > summary').click();
                await page.waitForTimeout(50);

                // Open the phone language menu
                await page.locator('.phone-lang-menu summary').click();
                await page.waitForTimeout(50);

                const metrics = await page.evaluate(() => {
                    const scrollW = document.documentElement.scrollWidth;
                    const clientW = document.documentElement.clientWidth;
                    const dropdown = document.querySelector('.phone-lang-menu .lang-dropdown');
                    return {
                        scrollW,
                        clientW,
                        hasOverflowX: scrollW > clientW,
                        dropdownScrollH: dropdown ? dropdown.scrollHeight : 0,
                        dropdownClientH: dropdown ? dropdown.clientHeight : 0,
                        dropdownOverflowY: dropdown ? window.getComputedStyle(dropdown).overflowY : ''
                    };
                });

                assert.ok(!metrics.hasOverflowX, `${testPage} at ${width}px 1.3x text has scrollWidth (${metrics.scrollW}) <= clientWidth (${metrics.clientW})`);
                assert.ok(metrics.dropdownScrollH >= metrics.dropdownClientH, `${testPage} phone lang dropdown scrollHeight >= clientHeight`);
                assert.equal(metrics.dropdownOverflowY, 'auto', `${testPage} phone lang dropdown has overflow-y: auto`);

                await page.close();
            }
        }
    } finally {
        if (browser) await browser.close();
        server.close();
    }
});

test('RTL desktop top language menu mirrors without horizontal overflow at 1280px in headless Chromium', async () => {
    const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' };

    const server = http.createServer((req, res) => {
        let p = path.join(WEBSITE_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
        if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
        if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
        fs.createReadStream(p).pipe(res);
    });

    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    let browser;

    try {
        browser = await launchBrowser();
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
        await page.goto(`http://127.0.0.1:${port}/ar/index.html`, { waitUntil: 'load' });

        // Open desktop language menu
        await page.locator('.desktop-lang-menu summary').click();
        await page.waitForTimeout(50);

        const bounds = await page.evaluate(() => {
            const dropdown = document.querySelector('.desktop-lang-menu .lang-dropdown');
            const rect = dropdown.getBoundingClientRect();
            return {
                x: rect.x,
                right: rect.right,
                width: rect.width,
                viewportWidth: window.innerWidth,
                scrollWidth: document.documentElement.scrollWidth
            };
        });

        assert.ok(bounds.x >= 0, `dropdown x (${bounds.x}) >= 0`);
        assert.ok(bounds.right <= bounds.viewportWidth, `dropdown right (${bounds.right}) <= viewportWidth (${bounds.viewportWidth})`);
        assert.ok(bounds.scrollWidth <= bounds.viewportWidth, `page scrollWidth (${bounds.scrollWidth}) <= viewportWidth`);
    } finally {
        if (browser) await browser.close();
        server.close();
    }
});

test('mobile width (320px) desktop-lang-menu on pages without phone menu stays within viewport for LTR and RTL', async () => {
    const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' };

    const server = http.createServer((req, res) => {
        let p = path.join(WEBSITE_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
        if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
        if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
        fs.createReadStream(p).pipe(res);
    });

    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    let browser;

    try {
        browser = await launchBrowser();
        for (const testPage of ['privacy.html', 'ar/status.html']) {
            const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
            await page.goto(`http://127.0.0.1:${port}/${testPage}`, { waitUntil: 'load' });

            await page.locator('.desktop-lang-menu summary').click();
            await page.waitForTimeout(50);

            const bounds = await page.evaluate(() => {
                const dropdown = document.querySelector('.desktop-lang-menu .lang-dropdown');
                const rect = dropdown.getBoundingClientRect();
                return {
                    x: rect.x,
                    right: rect.right,
                    width: rect.width,
                    viewportWidth: window.innerWidth,
                    scrollWidth: document.documentElement.scrollWidth
                };
            });

            assert.ok(bounds.x >= 0, `${testPage} dropdown x (${bounds.x}) >= 0`);
            assert.ok(bounds.right <= bounds.viewportWidth, `${testPage} dropdown right (${bounds.right}) <= viewportWidth (${bounds.viewportWidth})`);
            assert.ok(bounds.scrollWidth <= bounds.viewportWidth, `${testPage} scrollWidth (${bounds.scrollWidth}) <= viewportWidth`);
            await page.close();
        }
    } finally {
        if (browser) await browser.close();
        server.close();
    }
});

// ── Nav sweep: nav-cta never clipped / never newly wrapped, ☰ panel links reachable with and without banner, phone header
// unchanged, and no-menu controls >= 44px with >= 16px padding ────────────────────────────────────────────────────────────
// This used to be ONE test that swept every page × 25 languages × 14 widths × three contexts, then the pt-BR banner check,
// then the no-menu check, in one 240 s budget; it grew with every page and language and timed out on CI once 404.html joined
// TRANSLATED_PAGES (#2513). It is now split so each test's work is bounded: the English pages, then GUIDE_LANGS in groups
// of NAV_SWEEP_LANGS_PER_GROUP languages × TRANSLATED_PAGES, then the banner check, then the no-menu check. Same checks,
// same assertion (every failure count must be 0). The static server and Chromium are started once, on first use, and
// closed in after().

const NAV_SWEEP_TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' };
const NAV_SWEEP_WIDTHS = [320, 346, 360, 390, 430, 481, 540, 768, 769, 900, 1024, 1280, 1366, 1440];
const NAV_SWEEP_MAIN_WRAPPED_LANGS = new Set(['pt', 'ru', 'uk', 'de']);
const NAV_SWEEP_NUM_WORKERS = 6;
const NAV_SWEEP_LANGS_PER_GROUP = 6;
const NAV_SWEEP_TIMEOUT = 240_000;

let navSweepEnvPromise = null;

/** Starts the static server and Chromium once for every nav sweep test; after() closes both. */
function navSweepEnv() {
    if (!navSweepEnvPromise) {
        navSweepEnvPromise = (async () => {
            const server = http.createServer((req, res) => {
                let p = path.join(WEBSITE_DIR, decodeURIComponent(new URL(req.url, 'http://x').pathname));
                if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
                if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
                res.writeHead(200, { 'content-type': NAV_SWEEP_TYPES[path.extname(p)] || 'application/octet-stream' });
                fs.createReadStream(p).pipe(res);
            });
            await new Promise(r => server.listen(0, '127.0.0.1', r));
            const port = server.address().port;
            try {
                const browser = await launchBrowser();
                return { server, port, browser };
            } catch (err) {
                server.close();
                throw err;
            }
        })();
    }
    return navSweepEnvPromise;
}

after(async () => {
    if (!navSweepEnvPromise) return;
    const env = await navSweepEnvPromise.catch(() => null);
    if (!env) return;
    await env.browser.close();
    env.server.close();
});

/** One worker of the page sweep: three contexts (100% text, 130% text, wide letter-spacing) walk its share of the pages. */
async function runNavSweepWorker({ browser, port }, items) {
    const ctx100 = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
    const ctx130 = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
    const ctxWide = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
    await ctx100.addInitScript(() => {
        const style = document.createElement('style');
        style.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
        document.head ? document.head.appendChild(style) : document.addEventListener('DOMContentLoaded', () => document.head.appendChild(style));
    });
    await ctx130.addInitScript(() => {
        const style = document.createElement('style');
        style.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
        document.head ? document.head.appendChild(style) : document.addEventListener('DOMContentLoaded', () => document.head.appendChild(style));
        const el = document.documentElement;
        if (el) el.style.fontSize = '130%';
        const observer = new MutationObserver(() => {
            if (document.documentElement && document.documentElement.style.fontSize !== '130%') {
                document.documentElement.style.fontSize = '130%';
            }
        });
        observer.observe(document, { childList: true, subtree: true });
    });
    await ctxWide.addInitScript(() => {
        const style = document.createElement('style');
        style.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; } #navbar .nav-inner * { letter-spacing: 0.08em !important; }';
        document.head ? document.head.appendChild(style) : document.addEventListener('DOMContentLoaded', () => document.head.appendChild(style));
    });

    const p100 = await ctx100.newPage();
    const p130 = await ctx130.newPage();
    const pWide = await ctxWide.newPage();

    const clipped = [];
    const wrapped = [];
    const phoneHeaderBad = [];
    const unreachable = [];
    const wideClipped = [];
    const wideGlobeClipped = [];
    const wideSizeBad = [];

    for (const item of items) {
        // Wide script pass for desktop ☰ row (1024, 1080, 1200, 1280 px, 100% text)
        await pWide.goto(`http://127.0.0.1:${port}/${item.url}`, { waitUntil: 'domcontentloaded' });
        const hasMenu = await pWide.evaluate(() => !!document.querySelector('.nav-inner.has-menu'));
        if (hasMenu) {
            for (const width of [1024, 1080, 1200, 1280]) {
                await pWide.setViewportSize({ width, height: 800 });
                const res = await pWide.evaluate(({ isRtl }) => {
                    const cta = document.querySelector('.nav-cta');
                    const globe = document.querySelector('.desktop-lang-menu summary') || document.querySelector('.lang-menu summary');
                    if (!cta || !globe) return null;
                    const ctaR = cta.getBoundingClientRect();
                    const globeR = globe.getBoundingClientRect();
                    const ctaOff = isRtl
                        ? (ctaR.left < -0.5 || ctaR.right > window.innerWidth + 0.5)
                        : (ctaR.left < -0.5 || ctaR.right > window.innerWidth + 0.5);
                    const globeOff = isRtl
                        ? (globeR.left < -0.5 || globeR.right > window.innerWidth + 0.5)
                        : (globeR.left < -0.5 || globeR.right > window.innerWidth + 0.5);
                    return {
                        ctaOff,
                        globeOff,
                        ctaRight: ctaR.right,
                        ctaLeft: ctaR.left,
                        ctaHeight: ctaR.height,
                        globeRight: globeR.right,
                        globeLeft: globeR.left,
                        globeHeight: globeR.height
                    };
                }, { isRtl: item.rtl });

                if (res) {
                    if (res.ctaOff) {
                        wideClipped.push({ page: item.url, width, right: res.ctaRight, left: res.ctaLeft });
                    }
                    if (res.globeOff) {
                        wideGlobeClipped.push({ page: item.url, width, right: res.globeRight, left: res.globeLeft });
                    }
                    if (width >= 1280 && res.ctaHeight < 43.5) {
                        wideSizeBad.push({ page: item.url, width, target: 'cta', h: res.ctaHeight });
                    }
                }
            }
        }

        for (const [scale, page] of [[1.0, p100], [1.3, p130]]) {
            await page.goto(`http://127.0.0.1:${port}/${item.url}`, { waitUntil: 'domcontentloaded' });

            for (const width of NAV_SWEEP_WIDTHS) {
                await page.setViewportSize({ width, height: 800 });
                const res = await page.evaluate(({ isRtl, sc }) => {
                    const cta = document.querySelector('.nav-cta');
                    if (!cta) return null;
                    const rect = cta.getBoundingClientRect();
                    const range = document.createRange();
                    range.selectNodeContents(cta);
                    const rects = range.getClientRects();
                    const isClipped = isRtl
                        ? (rect.left < -0.5 || rect.right > window.innerWidth + 0.5)
                        : (rect.right > window.innerWidth + 0.5);
                    const isWrapped = rects.length > 1 || (sc === 1.3 ? rect.height > 75 : rect.height > 50);
                    return {
                        isClipped,
                        isWrapped,
                        left: rect.left,
                        right: rect.right,
                        height: rect.height,
                        lineCount: rects.length
                    };
                }, { isRtl: item.rtl, sc: scale });

                if (res) {
                    if (res.isClipped && (scale === 1.0 || width <= 480)) {
                        clipped.push({ page: item.url, width, scale, right: res.right, left: res.left });
                    }
                    const isNewWrap = width > 480 ? res.isWrapped : (scale === 1.0 && !NAV_SWEEP_MAIN_WRAPPED_LANGS.has(item.lang) && res.isWrapped);
                    if (isNewWrap) {
                        wrapped.push({ page: item.url, width, scale, height: res.height, lineCount: res.lineCount });
                    }
                }

                // Check phone header at <= 1023px
                if (width <= 1023) {
                    const hCheck = await page.evaluate((sc) => {
                        const nav = document.querySelector('.nav-inner.has-menu');
                        const img = document.querySelector('.nav-inner.has-menu .logo img');
                        if (!nav || !img) return null;
                        const navStyle = window.getComputedStyle(nav);
                        const imgStyle = window.getComputedStyle(img);
                        const padL = parseFloat(navStyle.paddingLeft);
                        const padR = parseFloat(navStyle.paddingRight);
                        const beanW = parseFloat(imgStyle.width);
                        const expectedPad = sc === 1.3 ? 20.8 : 16.0;
                        const expectedBean = 40.0;
                        if (Math.abs(padL - expectedPad) > 0.5 || Math.abs(padR - expectedPad) > 0.5 || Math.abs(beanW - expectedBean) > 0.5) {
                            return { padL, padR, expectedPad, beanW, expectedBean };
                        }
                        return null;
                    }, scale);
                    if (hCheck) phoneHeaderBad.push({ page: item.url, width, scale, ...hCheck });
                }
            }

            // Reachability at 320x568 and 360x640 (locale en-US, no banner)
            for (const vp of [{ width: 320, height: 568 }, { width: 360, height: 640 }]) {
                await page.setViewportSize(vp);
                const hasNavMenu = await page.evaluate(() => !!document.querySelector('.nav-menu'));
                if (hasNavMenu) {
                    const summary = page.locator('.nav-menu > summary');
                    await summary.click();
                    await page.waitForTimeout(10);
                    const unreach = await page.evaluate(() => {
                        const links = Array.from(document.querySelectorAll('.nav-menu-panel a')).filter(a => a.offsetParent !== null);
                        const bad = [];
                        for (const link of links) {
                            link.scrollIntoView();
                            const r = link.getBoundingClientRect();
                            if (r.bottom > window.innerHeight + 1 || r.top < -1) {
                                bad.push({ text: link.textContent.trim(), top: r.top, bottom: r.bottom });
                            }
                        }
                        return bad;
                    });
                    if (unreach.length > 0) unreachable.push({ page: item.url, viewport: `${vp.width}x${vp.height}`, scale, banner: false, badLinks: unreach });
                    await summary.click();
                }
            }
        }
    }

    await ctx100.close();
    await ctx130.close();
    await ctxWide.close();
    return { clipped, wrapped, phoneHeaderBad, unreachable, wideClipped, wideGlobeClipped, wideSizeBad };
}

/** Sweeps `pages` across NAV_SWEEP_NUM_WORKERS workers and returns every failure list, merged. */
async function sweepNavPages(pages) {
    const env = await navSweepEnv();
    const chunks = Array.from({ length: NAV_SWEEP_NUM_WORKERS }, () => []);
    pages.forEach((p, i) => chunks[i % NAV_SWEEP_NUM_WORKERS].push(p));
    const results = await Promise.all(chunks.filter(c => c.length > 0).map(c => runNavSweepWorker(env, c)));
    return {
        allClipped: results.flatMap(r => r.clipped),
        allWrapped: results.flatMap(r => r.wrapped),
        allPhoneHeaderBad: results.flatMap(r => r.phoneHeaderBad),
        allUnreachable: results.flatMap(r => r.unreachable),
        allWideClipped: results.flatMap(r => r.wideClipped),
        allWideGlobeClipped: results.flatMap(r => r.wideGlobeClipped),
        allWideSizeBad: results.flatMap(r => r.wideSizeBad)
    };
}

/** The sweep's one assertion: every failure count is 0. Lists a test does not check are empty. */
function assertNoNavSweepFailures({
    allClipped = [], allWrapped = [], allPhoneHeaderBad = [], allUnreachable = [], bannerUnreachable = [],
    noMenuCtaSizeBad = [], noMenuGlobeSizeBad = [], noMenuPaddingBad = [], noMenuClipped = [], noMenuWrapped = [],
    noMenuLinkGapBad = [], allWideClipped = [], allWideGlobeClipped = [], allWideSizeBad = []
}) {
    const totalFailures = allClipped.length + allWrapped.length + allPhoneHeaderBad.length + allUnreachable.length + bannerUnreachable.length
        + noMenuCtaSizeBad.length + noMenuGlobeSizeBad.length + noMenuPaddingBad.length + noMenuClipped.length + noMenuWrapped.length
        + noMenuLinkGapBad.length + allWideClipped.length + allWideGlobeClipped.length + allWideSizeBad.length;
    assert.equal(totalFailures, 0,
        `Failing counts:\n` +
        `  - Clipped CTAs: ${allClipped.length}\n` +
        `  - Wrapped CTAs: ${allWrapped.length}\n` +
        `  - Wide-text desktop ☰ clipped CTAs: ${allWideClipped.length}\n` +
        `  - Wide-text desktop ☰ clipped 🌐 buttons: ${allWideGlobeClipped.length}\n` +
        `  - Wide-text desktop ☰ controls < 44px: ${allWideSizeBad.length}\n` +
        `  - Phone header mismatches: ${allPhoneHeaderBad.length}\n` +
        `  - Unreachable panel links without banner: ${allUnreachable.length}\n` +
        `  - Unreachable panel links with banner: ${bannerUnreachable.length}\n` +
        `  - No-menu CTA size (<44px): ${noMenuCtaSizeBad.length}\n` +
        `  - No-menu 🌐 size (<44px): ${noMenuGlobeSizeBad.length}\n` +
        `  - No-menu side padding (<16px): ${noMenuPaddingBad.length}\n` +
        `  - No-menu clipped CTAs: ${noMenuClipped.length}\n` +
        `  - No-menu wrapped CTAs: ${noMenuWrapped.length}\n` +
        `  - No-menu text links closer than 12px: ${noMenuLinkGapBad.length}` +
        (noMenuLinkGapBad.length ? ` (e.g. ${noMenuLinkGapBad.slice(0, 3).map(g => `${g.page} @ ${g.width}px ${g.scale * 100}%: ${g.gap.toFixed(1)}px`).join('; ')})` : '') + `\n\n` +
        (allWideClipped.length ? `Wide-text desktop ☰ clipped CTA samples:\n  ` + allWideClipped.slice(0, 10).map(c => `${c.page} @ ${c.width}px (right: ${c.right.toFixed(1)}, left: ${c.left.toFixed(1)})`).join('\n  ') + '\n\n' : '') +
        (allWideGlobeClipped.length ? `Wide-text desktop ☰ clipped 🌐 samples:\n  ` + allWideGlobeClipped.slice(0, 10).map(g => `${g.page} @ ${g.width}px (right: ${g.right.toFixed(1)}, left: ${g.left.toFixed(1)})`).join('\n  ') + '\n\n' : '') +
        (allWideSizeBad.length ? `Wide-text desktop ☰ size bad samples:\n  ` + allWideSizeBad.slice(0, 5).map(s => `${s.page} @ ${s.width}px: ${s.target} height ${s.h.toFixed(1)}px`).join('\n  ') + '\n\n' : '') +
        (noMenuCtaSizeBad.length ? `No-menu CTA size bad samples:\n  ` + noMenuCtaSizeBad.slice(0, 5).map(c => `${c.page} @ ${c.width}px (${c.scale * 100}% text): ${c.w.toFixed(1)}x${c.h.toFixed(1)}px`).join('\n  ') + '\n\n' : '') +
        (noMenuGlobeSizeBad.length ? `No-menu 🌐 size bad samples:\n  ` + noMenuGlobeSizeBad.slice(0, 5).map(g => `${g.page} @ ${g.width}px (${g.scale * 100}% text): ${g.w.toFixed(1)}x${g.h.toFixed(1)}px`).join('\n  ') + '\n\n' : '') +
        (noMenuPaddingBad.length ? `No-menu padding bad samples:\n  ` + noMenuPaddingBad.slice(0, 5).map(p => `${p.page} @ ${p.width}px (${p.scale * 100}% text): L=${p.padL.toFixed(1)}px R=${p.padR.toFixed(1)}px`).join('\n  ') + '\n\n' : '') +
        (allClipped.length ? `Clipped samples:\n  ` + allClipped.slice(0, 10).map(c => `${c.page} @ ${c.width}px (${c.scale * 100}% text, right: ${c.right})`).join('\n  ') + '\n\n' : '') +
        (allWrapped.length ? `Wrapped samples:\n  ` + allWrapped.slice(0, 10).map(w => `${w.page} @ ${w.width}px (${w.scale * 100}% text)`).join('\n  ') + '\n\n' : '') +
        (allPhoneHeaderBad.length ? `Phone header samples:\n  ` + allPhoneHeaderBad.slice(0, 5).map(h => `${h.page} @ ${h.width}px (${h.scale * 100}%): pad=${h.padL}px (exp ${h.expectedPad}px), bean=${h.beanW}px (exp ${h.expectedBean}px)`).join('\n  ') + '\n\n' : '') +
        (allUnreachable.length ? `Unreachable without banner samples:\n  ` + allUnreachable.slice(0, 5).map(u => `${u.page} @ ${u.viewport} (${u.scale * 100}%): ${u.badLinks.map(l => l.text).join(', ')}`).join('\n  ') + '\n\n' : '') +
        (bannerUnreachable.length ? `Banner unreachable samples:\n  ` + bannerUnreachable.slice(0, 5).map(b => `${b.page} @ ${b.viewport} (${b.scale * 100}%, open:${b.langMenuOpen}): ${b.badLinks.map(l => l.text).join(', ')}`).join('\n  ') : '')
    );
}

const NAV_SWEEP_PAGE_CHECKS = 'nav-cta is never clipped and does not wrap where main did not, ☰ panel links are reachable without banner, and phone header is unchanged';

test(`nav sweep, English pages: ${NAV_SWEEP_PAGE_CHECKS} (all ${ALL_PAGES.length} English pages)`, { timeout: NAV_SWEEP_TIMEOUT }, async () => {
    const pages = ALL_PAGES.map(pageName => ({ url: pageName, lang: 'en', rtl: false }));
    assertNoNavSweepFailures(await sweepNavPages(pages));
});

for (let i = 0; i < GUIDE_LANGS.length; i += NAV_SWEEP_LANGS_PER_GROUP) {
    const langs = GUIDE_LANGS.slice(i, i + NAV_SWEEP_LANGS_PER_GROUP);
    test(`nav sweep, ${langs.join(', ')}: ${NAV_SWEEP_PAGE_CHECKS} (${langs.length} languages × ${TRANSLATED_PAGES.length} translated pages)`, { timeout: NAV_SWEEP_TIMEOUT }, async () => {
        const pages = [];
        for (const lang of langs) {
            for (const pageName of TRANSLATED_PAGES) {
                pages.push({ url: `${lang}/${pageName}`, lang, rtl: RTL_LANGS.includes(lang) });
            }
        }
        assertNoNavSweepFailures(await sweepNavPages(pages));
    });
}

test('nav sweep, the language groups above cover every GUIDE_LANGS language exactly once', () => {
    const covered = [];
    for (let i = 0; i < GUIDE_LANGS.length; i += NAV_SWEEP_LANGS_PER_GROUP) covered.push(...GUIDE_LANGS.slice(i, i + NAV_SWEEP_LANGS_PER_GROUP));
    assert.deepEqual(covered, [...GUIDE_LANGS]);
});

test('nav sweep, banner: ☰ panel links are reachable with the pt-BR language banner, with the language menu closed and open, at 100% and 130% text', { timeout: NAV_SWEEP_TIMEOUT }, async () => {
    const { browser, port } = await navSweepEnv();

    // Banner reachability check with pt-BR locale
    const bannerUnreachable = [];
    for (const scale of [1.0, 1.3]) {
        const ctxPt = await browser.newContext({ viewport: { width: 360, height: 640 }, locale: 'pt-BR' });
        await ctxPt.addInitScript((s) => {
            const style = document.createElement('style');
            style.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
            document.head ? document.head.appendChild(style) : document.addEventListener('DOMContentLoaded', () => document.head.appendChild(style));
            if (s === 1.3) {
                const el = document.documentElement;
                if (el) el.style.fontSize = '130%';
                const observer = new MutationObserver(() => {
                    if (document.documentElement && document.documentElement.style.fontSize !== '130%') {
                        document.documentElement.style.fontSize = '130%';
                    }
                });
                observer.observe(document, { childList: true, subtree: true });
            }
        }, scale);

        const page = await ctxPt.newPage();
        for (const enPage of ['index.html', 'help.html', 'rules.html', 'safety.html']) {
            await page.goto(`http://127.0.0.1:${port}/${enPage}`, { waitUntil: 'load' });
            for (const vp of [{ width: 360, height: 640 }, { width: 320, height: 568 }]) {
                await page.setViewportSize(vp);
                await page.waitForTimeout(20);
                const hasMenu = await page.evaluate(() => !!document.querySelector('.nav-menu'));
                if (hasMenu) {
                    await page.locator('.nav-menu > summary').click();
                    await page.waitForTimeout(20);
                    // 1. check with lang menu closed
                    let unreach = await page.evaluate(() => {
                        const links = Array.from(document.querySelectorAll('.nav-menu-panel a')).filter(a => a.offsetParent !== null);
                        const bad = [];
                        for (const link of links) {
                            link.scrollIntoView();
                            const r = link.getBoundingClientRect();
                            if (r.bottom > window.innerHeight + 1 || r.top < -1) {
                                bad.push({ text: link.textContent.trim(), top: r.top, bottom: r.bottom });
                            }
                        }
                        return bad;
                    });
                    if (unreach.length > 0) {
                        bannerUnreachable.push({ page: enPage, viewport: `${vp.width}x${vp.height}`, scale, langMenuOpen: false, badLinks: unreach });
                    }

                    // 2. check with lang menu open
                    const hasPhoneLang = await page.evaluate(() => !!document.querySelector('.phone-lang-menu > summary'));
                    if (hasPhoneLang) {
                        await page.locator('.phone-lang-menu > summary').click();
                        await page.waitForTimeout(20);
                        unreach = await page.evaluate(() => {
                            const links = Array.from(document.querySelectorAll('.nav-menu-panel a')).filter(a => a.offsetParent !== null);
                            const bad = [];
                            for (const link of links) {
                                link.scrollIntoView();
                                const r = link.getBoundingClientRect();
                                if (r.bottom > window.innerHeight + 1 || r.top < -1) {
                                    bad.push({ text: link.textContent.trim(), top: r.top, bottom: r.bottom });
                                }
                            }
                            return bad;
                        });
                        if (unreach.length > 0) {
                            bannerUnreachable.push({ page: enPage, viewport: `${vp.width}x${vp.height}`, scale, langMenuOpen: true, badLinks: unreach });
                        }
                        await page.locator('.phone-lang-menu > summary').click();
                    }
                    await page.locator('.nav-menu > summary').click();
                }
            }
        }
        await ctxPt.close();
    }

    assertNoNavSweepFailures({ bannerUnreachable });
});

test('nav sweep, no-menu pages: controls are >=44px with >=16px padding, the CTA is never clipped or wrapped, and text links stay >=12px apart', { timeout: NAV_SWEEP_TIMEOUT }, async () => {
    const { browser, port } = await navSweepEnv();

    // Check pages without ☰ at 320, 360, 412, 480, 600, 768, 1024 px across 100% and 130% text (en, pt, ta, ar)
    const NO_MENU_CHECK_PAGES = [
        { url: 'privacy.html', lang: 'en', rtl: false },
        { url: 'data-deletion.html', lang: 'en', rtl: false },
        { url: 'global.html', lang: 'en', rtl: false },
        { url: 'status.html', lang: 'en', rtl: false },
        { url: 'pt/global.html', lang: 'pt', rtl: false },
        { url: 'pt/status.html', lang: 'pt', rtl: false },
        { url: 'ta/global.html', lang: 'ta', rtl: false },
        { url: 'ta/status.html', lang: 'ta', rtl: false },
        { url: 'ar/global.html', lang: 'ar', rtl: true },
        { url: 'ar/status.html', lang: 'ar', rtl: true }
    ];
    const NO_MENU_WIDTHS = [320, 360, 412, 480, 600, 768, 800, 1024, 1080];
    const noMenuLinkGapBad = [];
    const noMenuCtaSizeBad = [];
    const noMenuGlobeSizeBad = [];
    const noMenuPaddingBad = [];
    const noMenuClipped = [];
    const noMenuWrapped = [];

    {
        const ctx100NoMenu = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
        const ctx130NoMenu = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
        await ctx100NoMenu.addInitScript(() => {
            const style = document.createElement('style');
            style.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
            document.head ? document.head.appendChild(style) : document.addEventListener('DOMContentLoaded', () => document.head.appendChild(style));
        });
        await ctx130NoMenu.addInitScript(() => {
            const style = document.createElement('style');
            style.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
            document.head ? document.head.appendChild(style) : document.addEventListener('DOMContentLoaded', () => document.head.appendChild(style));
            const el = document.documentElement;
            if (el) el.style.fontSize = '130%';
            const observer = new MutationObserver(() => {
                if (document.documentElement && document.documentElement.style.fontSize !== '130%') {
                    document.documentElement.style.fontSize = '130%';
                }
            });
            observer.observe(document, { childList: true, subtree: true });
        });

        const p100 = await ctx100NoMenu.newPage();
        const p130 = await ctx130NoMenu.newPage();

        for (const item of NO_MENU_CHECK_PAGES) {
            for (const [scale, page] of [[1.0, p100], [1.3, p130]]) {
                await page.goto(`http://127.0.0.1:${port}/${item.url}`, { waitUntil: 'domcontentloaded' });
                for (const width of NO_MENU_WIDTHS) {
                    await page.setViewportSize({ width, height: 800 });
                    const res = await page.evaluate(({ isRtl, sc }) => {
                        const cta = document.querySelector('.nav-cta');
                        const globe = document.querySelector('.desktop-lang-menu summary') || document.querySelector('.lang-menu summary');
                        const nav = document.querySelector('#navbar .nav-inner') || document.querySelector('.nav-inner');
                        if (!cta || !globe || !nav) return null;

                        const ctaRect = cta.getBoundingClientRect();
                        const globeRect = globe.getBoundingClientRect();
                        const navStyle = window.getComputedStyle(nav);

                        const range = document.createRange();
                        range.selectNodeContents(cta);
                        const rects = range.getClientRects();

                        const isClipped = isRtl
                            ? (ctaRect.left < -0.5 || ctaRect.right > window.innerWidth + 0.5)
                            : (ctaRect.right > window.innerWidth + 0.5);
                        const isWrapped = rects.length > 1 || (sc === 1.3 ? ctaRect.height > 75 : ctaRect.height > 50);

                        // the narrowest space between two text links that show (they must read as separate links)
                        const links = [...document.querySelectorAll('.nav-links > a, .nav-links > li > a')]
                            .map((a) => a.getBoundingClientRect())
                            .filter((r) => r.width > 0 && r.height > 0)
                            .sort((a, b) => a.left - b.left);
                        let minLinkGap = Infinity;
                        for (let i = 1; i < links.length; i++) minLinkGap = Math.min(minLinkGap, links[i].left - links[i - 1].right);

                        return {
                            minLinkGap,
                            ctaW: ctaRect.width,
                            ctaH: ctaRect.height,
                            globeW: globeRect.width,
                            globeH: globeRect.height,
                            padL: parseFloat(navStyle.paddingLeft),
                            padR: parseFloat(navStyle.paddingRight),
                            isClipped,
                            isWrapped
                        };
                    }, { isRtl: item.rtl, sc: scale });

                    if (!res) continue;

                    if (res.ctaW < 43.5 || res.ctaH < 43.5) {
                        noMenuCtaSizeBad.push({ page: item.url, width, scale, w: res.ctaW, h: res.ctaH });
                    }
                    if (res.globeW < 43.5 || res.globeH < 43.5) {
                        noMenuGlobeSizeBad.push({ page: item.url, width, scale, w: res.globeW, h: res.globeH });
                    }
                    if (res.padL < 15.5 || res.padR < 15.5) {
                        noMenuPaddingBad.push({ page: item.url, width, scale, padL: res.padL, padR: res.padR });
                    }
                    if (res.isClipped) {
                        noMenuClipped.push({ page: item.url, width, scale });
                    }
                    if (res.isWrapped) {
                        noMenuWrapped.push({ page: item.url, width, scale });
                    }
                    if (res.minLinkGap < 12) {
                        noMenuLinkGapBad.push({ page: item.url, width, scale, gap: res.minLinkGap });
                    }
                }
            }
        }

        await ctx100NoMenu.close();
        await ctx130NoMenu.close();
    }

    assertNoNavSweepFailures({ noMenuCtaSizeBad, noMenuGlobeSizeBad, noMenuPaddingBad, noMenuClipped, noMenuWrapped, noMenuLinkGapBad });
});
