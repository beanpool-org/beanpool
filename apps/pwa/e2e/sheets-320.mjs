/* eslint-disable no-undef */
/**
 * Sheets, cards and rows at 320 px with 1.3x text (sweep bundle B13): every label whole, above the bottom bar, never broken
 * inside a word, and the Distance sheet's pin drawn. In headless Chromium, on a PRODUCTION build: the pin's pictures 404
 * only there, where the build has renamed them.
 *
 * Run from the repo root: node apps/pwa/e2e/sheets-320.mjs [--shots <dir>]
 * Run by the pwa_wide_pages check (package.json wide-pages-check).
 */
import { build, preview } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TEXT_SCALE_CSS, textSizeFromTheStart } from './harness.mjs';
import { mockResponse, POSTS, IDENTITY } from './fixtures.mjs';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const at = process.argv.indexOf('--shots');
const SHOTS = at > 0 ? path.resolve(process.argv[at + 1]) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
setTimeout(() => { console.error('\nStopped after 240 s, not finished.'); process.exit(2); }, 240_000).unref();

const posts = [...POSTS, {
    ...POSTS[0], id: 'b13', title: 'Folding table to borrow', category: 'services', price_c: 1500, priceType: 'hourly',
    authorCallsign: 'Damo (The IT guy)', authorPublicKey: 'member-damo',
}];
const CHANNELS = [{ id: 'c1', platform: 'youtube', handle: 'mychannel', url: 'https://youtube.com/@mychannel', title: 'My channel', isPrimaryVideo: true, supportsAutolist: false, createdAt: new Date().toISOString() }];

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-sheets-320-'));
const inputs = ['sheets-320-harness.html', 'map-type-filter-harness.html'].map((f) => path.join(PWA_DIR, 'e2e', f));
await build({ configFile: false, root: PWA_DIR, plugins: [react()], logLevel: 'error', define: { __APP_VERSION__: JSON.stringify('harness'), 'process.env': '{}' }, build: { outDir, emptyOutDir: true, chunkSizeWarningLimit: 5000, rollupOptions: { input: inputs } } });
const server = await preview({ configFile: false, root: PWA_DIR, logLevel: 'error', preview: { port: 0, open: false }, build: { outDir } });
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await chromium.launch();

let failed = 0;
const need = (ok, where, words) => { if (!ok) { failed++; console.error(`  ✗ ${where}: ${words}`); } };

async function open(url, { dark, view } = {}) {
    const context = await browser.newContext({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' });
    await context.addInitScript(([mode, v]) => {
        try { localStorage.setItem('beanpool-theme-mode', mode); if (v) localStorage.setItem('marketplace_view_mode', v); } catch { /* the default look then */ }
    }, [dark ? 'dark' : 'light', view ?? '']);
    await context.addInitScript(textSizeFromTheStart, TEXT_SCALE_CSS(1.3));
    const lost = [];
    await context.route('**/api/**', (r) => {
        const u = new URL(r.request().url());
        const body = u.pathname === '/api/channels/mine' ? { channels: CHANNELS } : mockResponse(u.pathname, u.search, posts);
        return r.fulfill(body === undefined ? { status: 404, json: { error: 'Not Found' } } : { json: body });
    });
    await context.route('**/*.tile.openstreetmap.org/**', (r) => r.abort());
    await context.route('**/ws**', (r) => r.abort());
    const page = await context.newPage();
    page.on('pageerror', (e) => need(false, url, `the page threw: ${e.message}`));
    page.on('response', (r) => { if (r.status() === 404 && !r.url().includes('/api/')) lost.push(new URL(r.url()).pathname); });
    await page.goto(`${origin}/e2e/${url}`);
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    return { page, context, lost };
}

/** The words under `selector` that are cut short, or broken inside a word over two lines. */
const cutOrBroken = (page, selector) => page.evaluate((s) => [...document.querySelectorAll(s)].flatMap((el) => {
    const out = [];
    if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflow === 'hidden') out.push(`"${el.textContent.trim()}" cut`);
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        for (const m of n.data.matchAll(/[\p{L}]+/gu)) {
            const tops = new Set();
            for (let i = m.index; i < m.index + m[0].length; i++) {
                range.setStart(n, i); range.setEnd(n, i + 1);
                const r = range.getClientRects()[0];
                if (r) tops.add(Math.round(r.top));
            }
            if (tops.size > 1) out.push(`"${m[0]}" broken`);
        }
    }
    return out;
}), selector);
const shoot = (page, name) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, `${name}.png`) }) : null);

try {
    for (const dark of [true, false]) {
        const look = dark ? 'classic' : 'light';
        const sheet = (name, opts) => open(`sheets-320-harness.html?page=${name}`, { dark, ...opts });

        // Channels: the title is whole words.
        let p = await sheet('channels');
        let bad = await cutOrBroken(p.page, 'main h2');
        need(bad.length === 0, `channels ${look}`, bad.join(', '));
        await shoot(p.page, `channels-${look}`);
        await p.context.close();

        // Pricing Guide: the category pills at their full height, every item's name whole, the list with room.
        p = await sheet('pricing');
        const pills = await p.page.evaluate(() => {
            const row = document.querySelector('[data-testid="pricing-category-row"]').getBoundingClientRect();
            const b = document.querySelector('[data-testid="pricing-category-row"] button').getBoundingClientRect();
            return { row: Math.round(row.height), pill: Math.round(b.height), list: Math.round(document.querySelector('[data-testid="pricing-items"]').clientHeight) };
        });
        need(pills.row >= pills.pill, `pricing ${look}`, `the category row is ${pills.row} px tall and a pill ${pills.pill}`);
        need(pills.list >= 150, `pricing ${look}`, `the items have ${pills.list} px`);
        bad = await cutOrBroken(p.page, '[data-testid="pricing-items"] h3');
        need(bad.length === 0, `pricing ${look}`, `${bad.length} names: ${bad.slice(0, 4).join(', ')}`);
        await shoot(p.page, `pricing-${look}`);
        await p.context.close();

        // The Market's tiles: a name is readable beside its picture and badge, and no category word sits under the price.
        p = await sheet('market', { view: 'grid' });
        const tiles = await p.page.evaluate(() => [...document.querySelectorAll('[data-testid="listing-grid-tile"]')].map((t) => {
            const name = [...t.querySelectorAll('[data-testid="grid-text-block"] span.truncate')].at(-1);
            const price = t.querySelector('[data-testid="grid-badge-row"]')?.lastElementChild?.getBoundingClientRect();
            const word = [...t.querySelectorAll('[data-testid="category-tile"] > span')].at(-1)?.getBoundingClientRect();
            const covered = !!(price && word && word.width && word.left < price.right && word.right > price.left && word.top < price.bottom && word.bottom > price.top);
            return { name: name?.textContent, room: name ? Math.round(name.getBoundingClientRect().width) : 0, covered };
        }));
        need(tiles.length > 3, `grid ${look}`, `${tiles.length} tiles`);
        for (const t of tiles) {
            need(t.room >= 40, `grid ${look}`, `"${t.name}" has ${t.room} px`);
            need(!t.covered, `grid ${look}`, `a price covers the category word on ${t.name}'s tile`);
        }
        await shoot(p.page, `grid-${look}`);
        await p.context.close();

        // The compact rows: a title is not left one line.
        p = await sheet('market', { view: 'compact' });
        const titles = await p.page.evaluate(() => [...document.querySelectorAll('[data-testid="listing-compact-title"]')].map((h) => {
            const range = document.createRange();
            range.selectNodeContents(h);
            return { text: h.textContent, cut: h.scrollWidth > h.clientWidth + 1, room: Math.round(h.clientWidth), lines: Math.round(h.clientHeight / parseFloat(getComputedStyle(h).lineHeight)) };
        }));
        need(titles.length > 3, `compact ${look}`, `${titles.length} rows`);
        for (const t of titles) need(!t.cut && t.room >= 90, `compact ${look}`, `"${t.text}" has ${t.room} px${t.cut ? ' and runs past it' : ''}`);
        await shoot(p.page, `compact-${look}`);
        await p.context.close();

        // The Distance sheet's pin: drawn, from pictures the build carries.
        p = await sheet('radius');
        const pin = await p.page.evaluate(() => [...document.querySelectorAll('.leaflet-marker-pane img, .leaflet-shadow-pane img')].map((i) => ({ w: i.naturalWidth, box: [i.offsetWidth, i.offsetHeight], margin: `${i.style.marginLeft} ${i.style.marginTop}` })));
        need(pin.length === 2 && pin.every((i) => i.w > 0), `radius ${look}`, `the pin's pictures: ${JSON.stringify(pin)}`);
        need(p.lost.length === 0, `radius ${look}`, `404: ${p.lost.join(', ')}`);
        need(pin.some((i) => i.box[0] === 25 && i.box[1] === 41 && i.margin === '-12px -41px'), `radius ${look}`, `the pin is not Leaflet's size and anchor: ${JSON.stringify(pin)}`);
        await shoot(p.page, `radius-${look}`);
        await p.context.close();

        // The map: every filter pill and the calendar button whole, and the category panel above the bottom bar.
        p = await open(`map-type-filter-harness.html${dark ? '?dark=1' : ''}`, { dark });
        const row = await p.page.evaluate(() => {
            const r = document.querySelector('[data-testid="map-filter-row"]').getBoundingClientRect();
            return [...document.querySelectorAll('[data-testid="map-filter-row"] button')].filter((b) => {
                const k = b.getBoundingClientRect();
                const top = document.elementFromPoint((k.left + k.right) / 2, (k.top + k.bottom) / 2);
                return k.right > r.right + 0.5 || k.width < 43.5 || !b.contains(top) || !!document.querySelector('[data-testid="map-more-hint"]');
            }).map((b) => b.textContent.trim() || b.getAttribute('aria-label'));
        });
        need(row.length === 0, `map ${look}`, `cut or covered: ${row.join(', ')}`);
        await shoot(p.page, `map-${look}`);
        await p.page.click('[data-testid="map-category-chip"]');
        await p.page.waitForTimeout(100);
        const panel = await p.page.evaluate(() => {
            const el = document.querySelector('[data-testid="map-category-panel"]');
            const probe = document.createElement('div');
            probe.style.height = 'var(--bottom-nav-offset)';
            document.body.appendChild(probe);
            return { bottom: Math.round(el.getBoundingClientRect().bottom), bar: Math.round(innerHeight - probe.offsetHeight), height: el.clientHeight };
        });
        need(panel.bottom <= panel.bar && panel.height >= 150, `map ${look}`, `the category panel ends at ${panel.bottom}, the bar starts at ${panel.bar}`);
        await shoot(p.page, `map-category-${look}`);
        await p.context.close();
        console.log(`  320 px, 1.3x, ${look}: channels, pricing, tiles, compact rows, distance pin, map rows`);
    }
} finally {
    await browser.close();
    await new Promise((resolve) => server.httpServer.close(resolve));
    fs.rmSync(outDir, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} failed` : '\nall pass');
process.exit(failed ? 1 : 0);
