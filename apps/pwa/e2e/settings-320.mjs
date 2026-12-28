/* eslint-disable no-undef */
/**
 * The web's Settings on a small phone (DESIGN-market-small-screens-2612-fable.md §6, slice SM10), in headless Chromium: the real
 * page in the app's overlay, Classic and Light, in English, German, Russian and Malayalam.
 *   1. at 320 x 545 with 1.3x text the first screen shows the one-row header and at least four whole rows of the index, above the
 *      bottom bar;
 *   2. each section, and each page opened from one, opened from a scrolled list, has its heading in the first 120 px;
 *   3. the header's title is on one line (Portuguese and Ukrainian too, read at the index only: with Malayalam, the three whose
 *      one word broke in two);
 *   4. nothing scrolls sideways, no name or heading is cut, and no row or Back on the way is under 44 px tall.
 *
 * Run from the repo root: node apps/pwa/e2e/settings-320.mjs [--shots <dir>]
 * Run by the pwa_wide_pages check (package.json wide-pages-check).
 */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { TEXT_SCALE_CSS, textSizeFromTheStart } from './harness.mjs';
import { mockResponse } from './fixtures.mjs';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const at = process.argv.indexOf('--shots');
const SHOTS = at > 0 ? path.resolve(process.argv[at + 1]) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
setTimeout(() => { console.error('\nStopped after 120 s, not finished.'); process.exit(2); }, 120_000).unref();

const HEADING_AT_MOST = 120;
const ROWS_AT_LEAST = 4;
const SECTIONS = ['style', 'account', 'app', 'signs', 'beanpool', 'legal', 'system', 'leaving'];
/** The pages opened from a section: which section, and its row there by its place among the section's rows that open one. */
const PAGES = [
    ['account', '[data-testid="settings-way-back"]'], ['account', '[data-testid="settings-my-key-code"]'],
    ['app', 'button:has-text("🔔")'], ['app', '[data-testid="settings-your-area"]'], ['legal', 'button:has-text("🚫")'],
    ['system', 'button:has-text("📊")'], ['system', 'button:has-text("⚙️")'],
];

const server = await createServer({ configFile: false, root: PWA_DIR, logLevel: 'error', esbuild: { jsx: 'automatic' }, define: { __APP_VERSION__: JSON.stringify('harness'), 'process.env': '{}' }, server: { port: 0, open: false } });
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await chromium.launch();
let failed = 0;
const need = (ok, where, words) => { if (!ok) { failed++; console.error(`  ✗ ${where}: ${words}`); } };

async function open({ lang, dark, name = 'Kim' }) {
    const context = await browser.newContext({ viewport: { width: 320, height: 545 }, reducedMotion: 'reduce' });
    await context.addInitScript((mode) => { try { localStorage.setItem('beanpool-theme-mode', mode); } catch { /* the default look then */ } }, dark ? 'dark' : 'light');
    await context.addInitScript(textSizeFromTheStart, TEXT_SCALE_CSS(1.3));
    await context.route('**/api/**', (route) => {
        const url = new URL(route.request().url());
        // A community that lists what is near each member's area, so Your area has its row.
        if (url.pathname === '/api/community/info') return route.fulfill({ json: { profile: 'global', features: { beans: true, nearbyListings: { radiusKm: 250, max: 500 } } } });
        const body = mockResponse(url.pathname, url.search);
        return route.fulfill(body === undefined ? { status: 404, json: { error: 'Not Found' } } : { json: body });
    });
    await context.route('**/ws**', (route) => route.abort());
    const page = await context.newPage();
    page.on('pageerror', (e) => { failed++; console.error(`  ✗ the page threw: ${e.message}`); });
    await page.goto(`${origin}/e2e/settings-320-harness.html?lang=${lang}&name=${encodeURIComponent(name)}`);
    await page.waitForSelector('[data-testid="settings-index"]', { timeout: 20_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    return page;
}

/** What a page of Settings shows: where its own heading starts (not the header's "Settings"), what is cut, what is too small. */
const read = (page) => page.evaluate(() => {
    const over = document.querySelector('[data-testid="settings-overlay"]');
    const seen = [...over.querySelectorAll('h1, h2, h3, h4')].filter((h) => h.getBoundingClientRect().height > 0);
    const own = seen.find((h, i) => i > 0);
    const lines = (el) => { const words = document.createRange(); words.selectNodeContents(el); return new Set([...words.getClientRects()].map((r) => Math.round(r.top))).size; };
    const cut = [...over.querySelectorAll('h2, h3, [data-testid^="settings-index-"] > span > span:first-child, [data-testid="settings-identity"] *')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0).map((el) => el.textContent.trim());
    const steps = [...over.querySelectorAll('[data-testid^="settings-index-"], [data-testid="settings-identity"] button, [data-testid^="settings-section-"] > button:last-child')].concat(over.querySelector('button'));
    return {
        titleLines: lines(over.querySelector('h2')), heading: own ? Math.round(own.getBoundingClientRect().top) : null, says: own?.textContent.trim() ?? '', cut,
        sideways: over.scrollWidth - over.clientWidth, scrolled: over.scrollTop,
        small: steps.filter((b) => b.getBoundingClientRect().height < 43.5).map((b) => `${b.textContent.trim()} ${Math.round(b.getBoundingClientRect().height)}`),
    };
});
const toTheEnd = (page) => page.evaluate(async () => { const o = document.querySelector('[data-testid="settings-overlay"]'); o.scrollTop = o.scrollHeight; await new Promise((r) => setTimeout(r, 40)); });
const press = async (page, selector) => { await page.waitForSelector(selector, { timeout: 5_000, state: 'attached' }); await page.evaluate((s) => document.querySelector(s).click(), selector.includes(':has-text') ? await mark(page, selector) : selector); await page.waitForTimeout(60); };
/** A selector only Playwright reads, as one the page reads. */
async function mark(page, selector) { await page.locator(selector).first().evaluate((el) => { document.querySelectorAll('[data-press]').forEach((e) => e.removeAttribute('data-press')); el.setAttribute('data-press', ''); }); return '[data-press]'; }

async function walk({ lang, dark, name, indexOnly = !!name }) {
    const where = `${lang} ${dark ? 'Classic' : 'Light'}${name ? ` "${name}"` : ''}`;
    const page = await open({ lang, dark, name });
    const shot = async (what) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${lang}-${dark ? 'classic' : 'light'}-${what}.png`) }); };
    const first = await page.evaluate(() => {
        const bar = document.querySelector('#bottom-bar').getBoundingClientRect().top;
        const who = document.querySelector('[data-testid="settings-identity"]').getBoundingClientRect();
        const rows = [...document.querySelectorAll('[data-testid^="settings-index-"]')].map((r) => r.getBoundingClientRect());
        return { bar, who: { top: who.top, bottom: who.bottom }, whole: rows.filter((r) => r.bottom <= bar).length, end: rows.at(-1).bottom };
    });
    const index = await read(page);
    console.log(`  ${where}: header row ${Math.round(first.who.top)}-${Math.round(first.who.bottom)}, ${first.whole} whole rows above ${Math.round(first.bar)}, index ends at ${Math.round(first.end)}`);
    need(first.who.bottom <= first.bar && first.whole >= ROWS_AT_LEAST, where, `${first.whole} rows of the index on the first screen, not ${ROWS_AT_LEAST}`);
    need(index.sideways <= 0 && !index.cut.length && !index.small.length, where, `index: sideways ${index.sideways}, cut ${JSON.stringify(index.cut)}, small ${JSON.stringify(index.small)}`);
    need(index.titleLines === 1, where, `the header's title is on ${index.titleLines} lines`);
    await shot('index');
    if (indexOnly) { await page.context().close(); return; }

    const tops = [];
    const check = async (what) => {
        const p = await read(page);
        tops.push(`${what} ${p.heading}`);
        need(p.heading !== null && p.heading >= 0 && p.heading <= HEADING_AT_MOST, where, `${what}: its heading "${p.says}" starts at ${p.heading} px, scrolled ${p.scrolled}`);
        need(p.sideways <= 0 && !p.cut.length && !p.small.length, where, `${what}: sideways ${p.sideways}, cut ${JSON.stringify(p.cut)}, small ${JSON.stringify(p.small)}`);
        await shot(what);
    };
    const home = async () => { for (let i = 0; i < 3 && !(await page.locator('[data-testid="settings-index"]').count()); i++) { await page.evaluate(() => document.querySelector('[data-testid="settings-overlay"] button').click()); await page.waitForTimeout(40); } };
    for (const section of SECTIONS) {
        await toTheEnd(page);
        await press(page, `[data-testid="settings-index-${section}"]`);
        await check(section);
        await home();
    }
    for (const [section, row] of PAGES) {
        await press(page, `[data-testid="settings-index-${section}"]`);
        await page.waitForSelector(row, { timeout: 5_000, state: 'attached' });
        await toTheEnd(page);
        await press(page, row);
        await check(`${section}-${PAGES.findIndex((p) => p[1] === row)}`);
        await home();
    }
    await toTheEnd(page);
    await press(page, '[data-testid="settings-identity"] button');
    await check('profile');
    console.log(`    headings at: ${tops.join(', ')}`);
    await page.context().close();
}

try {
    await walk({ lang: 'en', dark: true });
    await walk({ lang: 'en', dark: false });
    await Promise.all([walk({ lang: 'de', dark: true }), walk({ lang: 'ml', dark: false })]);
    await Promise.all([walk({ lang: 'ru', dark: true }), walk({ lang: 'ru', dark: false, name: 'Marianne Featherstonehaugh-Wether' })]);
    await Promise.all(['pt', 'uk'].map((lang) => walk({ lang, dark: false, indexOnly: true })));
} finally {
    await browser.close();
    await server.close();
}
if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
console.log('\nSettings fits a small phone: the header row and the index first, every page from its own heading');
process.exit(0);
