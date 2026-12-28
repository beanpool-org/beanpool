// beanpool.org in search and in link previews: Open Graph + Twitter card tags on every page the builder manages (not the 404
// page), the home page's structured data in every language, and the share image they point at. This fails when:
//   - a page (English or translated) has no og:/twitter: tags, or they do not say the page's own title, description and address;
//     the 404 page has any; a title with quotes or an ampersand breaks out of its attribute;
//   - building twice changes a page, or the tags change an English page's content hash (every translation would turn stale);
//   - the home page (English or translated) has no JSON-LD, it does not parse, lacks Organization, WebSite or SoftwareApplication,
//     or its store links are not the ones the page's own badges carry;
//   - apps/website/og-image.jpg is not a 1200 x 630 JPEG under 200 KB;
//   - either sitemap (sitemap.xml, guide/sitemap.xml) lists an address a search engine would refuse or find nearly empty
//     ("soft 404"): no built file for it, a redirect, noindex, disallowed, a canonical naming another address, or too few words
//     without JavaScript; or a status or 404 page, in any language, does not ask not to be listed.
// No browser, no network.
//
//   node --test scripts/website-seo.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    ALL_PAGES,
    LANGS,
    OG_IMAGE_URL,
    OG_LOCALES,
    buildJsonLd,
    buildSitemap,
    buildSocialTags,
    checkOgImage,
    formatEnglishPage,
    pageContentHash,
    pageUrl,
    readPageSummary
} from './website-build.mjs';

const WEBSITE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'website');
const read = (lang, page) => fs.readFileSync(path.join(WEBSITE_DIR, lang === 'en' ? '' : lang, page), 'utf8');
const metaTags = (html) => [...html.matchAll(/<meta\s+(?:property="og:|name="twitter:)[^>]*>/g)].map((m) => m[0]);
const metaContent = (html, key) => html.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)">`))?.[1];
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const jsonLd = (html) => {
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    assert.equal(blocks.length, 1, 'exactly one ld+json script');
    return JSON.parse(blocks[0][1]);
};

test('every English and translated page has Open Graph tags with its own title, description, address and the share image', () => {
    for (const lang of LANGS) {
        for (const page of ALL_PAGES) {
            const file = lang === 'en' ? page : `${lang}/${page}`;
            if (lang !== 'en' && !fs.existsSync(path.join(WEBSITE_DIR, file))) continue;
            const html = read(lang, page);
            if (page === '404.html') {
                assert.deepEqual(metaTags(html), [], `${file} must have no link-preview tags`);
                continue;
            }
            const { title, description } = readPageSummary(html);
            assert.equal(unescape(metaContent(html, 'og:title') ?? ''), title, `${file} og:title`);
            if (description) assert.equal(unescape(metaContent(html, 'og:description')), description, `${file} og:description`);
            else assert.equal(metaContent(html, 'og:description'), undefined, `${file} has no description to repeat`);
            assert.equal(metaContent(html, 'og:url'), pageUrl(page, lang), `${file} og:url`);
            assert.equal(metaContent(html, 'og:type'), 'website');
            assert.equal(metaContent(html, 'og:site_name'), 'BeanPool');
            assert.equal(metaContent(html, 'og:image'), OG_IMAGE_URL);
            assert.equal(metaContent(html, 'og:image:width'), '1200');
            assert.equal(metaContent(html, 'og:image:height'), '630');
            assert.ok(metaContent(html, 'og:image:alt'), `${file} og:image:alt`);
            assert.equal(metaContent(html, 'og:locale'), OG_LOCALES[lang]);
            assert.equal(metaContent(html, 'twitter:card'), 'summary_large_image');
            assert.equal(metaTags(html).length, description ? 11 : 10, `${file} tag count`);
        }
    }
});

test('og:url is the page\'s canonical address', () => {
    for (const [lang, page] of [['en', 'index.html'], ['en', 'rules.html'], ['de', 'index.html'], ['ar', 'help.html']]) {
        const html = read(lang, page);
        assert.equal(metaContent(html, 'og:url'), html.match(/<link rel="canonical" href="([^"]*)">/)[1]);
    }
});

test('titles and descriptions with quotes, ampersands and angle brackets stay inside their attributes', () => {
    const html = [
        '<!DOCTYPE html><html lang="en"><head>',
        '<title>Tom &amp; Jerry — "the</b> best" &lt;app&gt;</title>',
        '<meta name="description" content="She said &quot;hi&quot; &amp; left; 5 &lt; 6">',
        '</head><body></body></html>'
    ].join('\n');
    const tags = buildSocialTags(html, 'rules.html', 'fr');
    assert.match(tags, /<meta property="og:title" content="Tom &amp; Jerry — &quot;the&lt;\/b&gt; best&quot; &lt;app&gt;">/);
    assert.match(tags, /<meta property="og:description" content="She said &quot;hi&quot; &amp; left; 5 &lt; 6">/);
    // the page still has exactly the tags it should: nothing broke out of an attribute
    const out = formatEnglishPage('rules.html', html);
    assert.equal(metaTags(out).length, 11);
    assert.equal(unescape(metaContent(out, 'og:title')), 'Tom & Jerry — "the</b> best" <app>');
});

test('building twice changes nothing, and the tags leave every English page\'s content hash as it was', () => {
    for (const page of ALL_PAGES) {
        const html = read('en', page);
        assert.equal(formatEnglishPage(page, html), html, `${page} is stable under a second build`);
        const bare = html
            .replace(/[ \t]*<meta\s+(?:property="og:|name="twitter:)[^>]*>[ \t]*\n?/g, '')
            .replace(/[ \t]*<script type="application\/ld\+json">[\s\S]*?<\/script>[ \t]*\n?/g, '');
        assert.equal(pageContentHash(html), pageContentHash(bare), `${page} content hash must ignore the generated tags`);
    }
});

test('the home page has JSON-LD with Organization, WebSite and SoftwareApplication, in English and a translation', () => {
    for (const lang of ['en', 'fr', 'ja']) {
        const html = read(lang, 'index.html');
        const data = jsonLd(html);
        assert.equal(data['@context'], 'https://schema.org');
        const byType = Object.fromEntries(data['@graph'].map((n) => [n['@type'], n]));
        assert.deepEqual(Object.keys(byType).sort(), ['Organization', 'SoftwareApplication', 'WebSite']);

        assert.equal(byType.Organization.name, 'The BeanPool Project');
        assert.equal(byType.Organization.url, 'https://beanpool.org/');
        assert.equal(byType.Organization.logo, 'https://beanpool.org/bean.png');
        assert.deepEqual(byType.Organization.sameAs, ['https://github.com/beanpool-org/beanpool']);

        assert.equal(byType.WebSite.name, 'BeanPool');
        assert.equal(byType.WebSite.url, pageUrl('index.html', lang));
        assert.equal(byType.WebSite.inLanguage, lang);

        const app = byType.SoftwareApplication;
        assert.equal(app.name, 'BeanPool');
        assert.equal(app.operatingSystem, 'Android, iOS, Web');
        assert.equal(app.offers.price, '0');
        assert.equal(app.url, 'https://beanpool.org/');
        assert.deepEqual(app.installUrl, [
            'https://play.google.com/store/apps/details?id=org.beanpool.pillar',
            'https://apps.apple.com/au/app/bean-pool/id6761870086'
        ]);
        // every store link in the data is one the page's own badges carry
        for (const link of app.installUrl) assert.ok(html.includes(`href="${link}`), `${lang}: badge for ${link}`);
    }
});

test('only the home page carries structured data, and a page without store links cannot build it', () => {
    for (const lang of LANGS) {
        for (const page of ALL_PAGES) {
            const file = path.join(WEBSITE_DIR, lang === 'en' ? '' : lang, page);
            if (!fs.existsSync(file)) continue;
            assert.equal(fs.readFileSync(file, 'utf8').includes('application/ld+json'), page === 'index.html', `${lang}/${page}`);
        }
    }
    assert.throws(() => buildJsonLd('<html></html>', 'en'), /Google Play and App Store links/);
});

test('the share image is a 1200 x 630 JPEG under 200 KB', () => {
    assert.deepEqual(checkOgImage(), []);
    assert.deepEqual(checkOgImage(path.join(WEBSITE_DIR, 'missing.jpg')).length, 1);
    assert.equal(checkOgImage(path.join(WEBSITE_DIR, 'bean.png')).length > 0, true, 'a PNG is refused');
});

// ── What the sitemaps list ───────────────────────────────────────────────────────────────────────────────────────

const SITE = 'https://beanpool.org';
const isNoindex = (html) => /<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html);
const sitemapUrls = (file) => [...fs.readFileSync(path.join(WEBSITE_DIR, file), 'utf8').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);

/** The built file Cloudflare Pages serves at this path with a 200; null if it would redirect or has none. */
function servedFile(pathname) {
    if (/(\.html|\/index)$/.test(pathname)) return null; // Pages answers 308 with the extensionless address
    const file = path.join(WEBSITE_DIR, pathname.endsWith('/') ? `${pathname}index.html` : `${pathname}.html`);
    return fs.existsSync(file) ? file : null; // /dir without its slash is a 308 too: there is no dir.html
}

/** The path patterns of a Cloudflare Pages rules file (_headers, _redirects) or robots.txt, as regular expressions. */
const pattern = (source) => new RegExp(`^${source.split(/(\*|:[a-z]+)/i).map((part) => (part === '*' ? '.*' : /^:[a-z]+$/i.test(part) ? '[^/]+' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))).join('')}`);
const lines = (file) => (fs.existsSync(path.join(WEBSITE_DIR, file)) ? fs.readFileSync(path.join(WEBSITE_DIR, file), 'utf8').split('\n') : []);

/** Paths _headers marks noindex (rules for other hosts, like the pages.dev one, are not beanpool.org's). */
function headerNoindexPatterns() {
    const out = [];
    let rule = null;
    for (const line of lines('_headers')) {
        if (/^\S/.test(line) && !line.startsWith('#')) rule = line.trim();
        else if (rule?.startsWith('/') && /^\s+x-robots-tag:.*noindex/i.test(line)) out.push(new RegExp(`${pattern(rule).source}$`));
    }
    return out;
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/**
 * The words of the page's own content as a reader without JavaScript gets them: <main> (the whole body on a page with none),
 * leaving out the menus, scripts, styles, <noscript> notes and anything `hidden`.
 */
function wordsWithoutScript(html) {
    const bare = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
    const root = bare.match(/<main\b[\s\S]*<\/main>/i)?.[0] ?? bare.match(/<body\b[\s\S]*<\/body>/i)?.[0] ?? '';
    const open = [];
    let words = '';
    for (const [, close, name, attrs, text] of root.matchAll(/<(\/?)([a-z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|([^<]+)/gi)) {
        if (text !== undefined) {
            if (!open.some((el) => el.skip)) words += text;
            continue;
        }
        const tag = name.toLowerCase();
        words += ' ';
        if (close) {
            const at = open.map((el) => el.tag).lastIndexOf(tag);
            if (at >= 0) open.length = at;
        } else if (!VOID_TAGS.has(tag) && !attrs.endsWith('/')) {
            const bareAttrs = attrs.replace(/"[^"]*"|'[^']*'/g, '""');
            open.push({ tag, skip: ['nav', 'footer', 'noscript', 'template', 'svg'].includes(tag) || /\shidden(\s|=|$)/i.test(bareAttrs) });
        }
    }
    return words.replace(/&[#\w]+;/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Fewer characters than this and there is nothing to list. The shortest listed pages (a short guide page in Chinese) have about 500. */
const FEWEST_CHARACTERS = 400;

/** Why a search engine should not be sent to this address; empty when it should. */
function sitemapFaults(url) {
    if (!url.startsWith(`${SITE}/`)) return ['is not a beanpool.org address'];
    const { pathname } = new URL(url);
    const file = servedFile(pathname);
    if (!file) return ['has no built file served there with a 200 (missing, or a redirect)'];
    const html = fs.readFileSync(file, 'utf8');
    const faults = [];
    if (isNoindex(html) || headerNoindexPatterns().some((re) => re.test(pathname))) faults.push('is noindex');
    for (const line of lines('robots.txt')) {
        const rule = line.match(/^Disallow:\s*(\S+)/i)?.[1];
        if (rule && pattern(rule).test(pathname)) faults.push(`is disallowed by robots.txt (${rule})`);
    }
    for (const line of lines('_redirects')) {
        const from = line.trim().split(/\s+/)[0];
        if (from?.startsWith('/') && new RegExp(`${pattern(from).source}$`).test(pathname)) faults.push(`is redirected by _redirects (${from})`);
    }
    const canonical = html.match(/<link rel="canonical" href="([^"]*)">/)?.[1];
    if (canonical !== url) faults.push(`names ${canonical ?? 'no address'} as its canonical`);
    // A <noscript> note says the page is not there without JavaScript.
    if (/<noscript\b/i.test(html.replace(/<!--[\s\S]*?-->/g, ''))) faults.push('needs JavaScript (it has a <noscript> note)');
    const { length } = wordsWithoutScript(html);
    if (length < FEWEST_CHARACTERS) faults.push(`has only ${length} characters of words without JavaScript`);
    return faults;
}

for (const sitemap of ['sitemap.xml', 'guide/sitemap.xml']) {
    test(`every address in ${sitemap} exists, answers without a redirect, may be listed and has words without JavaScript`, () => {
        const urls = sitemapUrls(sitemap);
        assert.ok(urls.length > 0, 'the sitemap lists something');
        assert.equal(new Set(urls).size, urls.length, 'no address twice');
        const bad = urls.flatMap((url) => sitemapFaults(url).map((fault) => `${url} ${fault}`));
        assert.deepEqual(bad, [], `${bad.length} fault(s)`);
    });
}

test('the check counts only words a reader without JavaScript sees', () => {
    const html = '<body><nav>Menu words</nav><main><h1>Title</h1><p hidden><b>not shown</b></p><noscript>needs script</noscript>'
        + '<script>var a = "<p>code</p>";</script><p data-x="a hidden thing">Seen<br>too</p></main><footer>Footer</footer></body>';
    assert.equal(wordsWithoutScript(html), 'Title Seen too');
});

test('the status and 404 pages ask not to be listed, in every language', () => {
    for (const lang of LANGS) {
        for (const page of ['status.html', '404.html']) {
            assert.ok(isNoindex(read(lang, page)), `${lang}/${page} is noindex`);
        }
    }
});

test('a page that says noindex is left out of the sitemap, language by language', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'website-sitemap-'));
    try {
        const listed = '<head></head>';
        const unlisted = '<head><meta name="robots" content="noindex"></head>';
        fs.mkdirSync(path.join(dir, 'es'));
        fs.writeFileSync(path.join(dir, 'rules.html'), listed);
        fs.writeFileSync(path.join(dir, 'es', 'rules.html'), unlisted);
        fs.writeFileSync(path.join(dir, 'help.html'), unlisted);
        const xml = buildSitemap(dir);
        assert.deepEqual([...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]), [`${SITE}/rules`]);
        assert.ok(!xml.includes('/es/rules'), 'an unlisted copy is not offered as another language either');
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
