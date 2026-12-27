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

async function open(url, { dark, view, size = [320, 640], lang } = {}) {
    const context = await browser.newContext({ viewport: { width: size[0], height: size[1] }, reducedMotion: 'reduce' });
    await context.addInitScript(([mode, v, l]) => {
        try {
            localStorage.setItem('beanpool-theme-mode', mode);
            if (v) localStorage.setItem('marketplace_view_mode', v);
            if (l) localStorage.setItem('beanpool-language', l);
        } catch { /* the default look then */ }
    }, [dark ? 'dark' : 'light', view ?? '', lang ?? '']);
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

/**
 * Where a tap does not land on the control it is aimed at: its centre, and a point in from each corner (a fifth of its
 * shorter side, which is inside a round or pill-shaped button). A control scrolled partly out of its own row is skipped
 * unless `whole` names it: rows of chips scroll, and that is not a fault.
 */
const untappable = (page, within, whole = []) => page.evaluate(([w, must]) => {
    const out = [];
    for (const b of document.querySelectorAll(`${w} button`)) {
        const id = b.dataset.testid || b.getAttribute('aria-label') || b.textContent.trim();
        const k = b.getBoundingClientRect();
        const row = b.closest('[data-testid="map-filter-row"], [data-testid="event-window-chips"]');
        const r = row?.getBoundingClientRect();
        const hint = row?.parentElement.querySelector('[data-testid="map-more-hint"]')?.getBoundingClientRect();
        const past = !!r && (k.left < r.left - 0.5 || k.right > (hint ? hint.left : r.right) + 0.5);
        if (past && !must.includes(id)) continue;
        if (past) { out.push(`${id} is past the edge of its row`); continue; }
        const inset = Math.min(k.width, k.height) / 5;
        const points = [[(k.left + k.right) / 2, (k.top + k.bottom) / 2], [k.left + inset, k.top + inset], [k.right - inset, k.top + inset], [k.left + inset, k.bottom - inset], [k.right - inset, k.bottom - inset]];
        const missed = points.filter(([x, y]) => !b.contains(document.elementFromPoint(x, y)));
        if (missed.length) out.push(`${id} (${missed.length} of 5 points covered)`);
    }
    for (const m of must) if (![...document.querySelectorAll(`${w} button`)].some((b) => [b.dataset.testid, b.getAttribute('aria-label'), b.textContent.trim()].includes(m))) out.push(`${m} is not there`);
    return out;
}, [within, whole]);

/**
 * The map on the shortest web screen the designs count on (320 x 545, DESIGN-market-small-screens-2612 §1.1): the filter bar
 * is two rows and ends above the locate / zoom pill, in every state, and every control takes a tap.
 */
async function mapBar(dark, lang) {
    const PILLS = ['map-type-all', 'map-type-offers', 'map-type-needs', 'map-type-events'];
    const states = [
        { name: 'All', taps: [], two: 'map-category-chip' },
        { name: 'Offers', taps: ['map-type-offers'], two: 'map-category-chip', clear: true },
        { name: 'Needs', taps: ['map-type-needs'], two: 'map-category-chip', clear: true },
        { name: 'Offers, a category', taps: ['map-type-offers'], category: true, two: 'map-category-chip', clear: true },
        { name: 'Events', taps: ['map-type-events'], two: 'first date chip', clear: true },
    ];
    for (const state of states) {
        const where = `map bar ${lang || 'en'} ${dark ? 'classic' : 'light'}, ${state.name}`;
        const p = await open(`map-type-filter-harness.html?bar=1${dark ? '&dark=1' : ''}`, { dark, size: [320, 545], lang });
        for (const id of state.taps) await p.page.click(`[data-testid="${id}"]`);
        if (state.category) {
            await p.page.click('[data-testid="map-category-chip"]');
            // The category with the longest name, which gives the tallest chip.
            const tiles = p.page.locator('[data-testid="map-category-panel"] button');
            const names = await tiles.locator('span:last-child').allTextContents();
            await tiles.nth(names.reduce((best, n, i) => (i && n.length > names[best].length ? i : best), 1)).click();
        }
        await p.page.waitForTimeout(150);
        const m = await p.page.evaluate(() => {
            const bar = document.querySelector('[data-testid="map-filter-bar"]');
            const rows = [...bar.children].map((c) => Math.round(c.getBoundingClientRect().height));
            const first = document.querySelector('[data-testid="event-window-chips"] button');
            return {
                end: Math.round(bar.getBoundingClientRect().bottom),
                pill: Math.round(document.querySelector('[aria-label][title]:not([data-testid]).w-12').parentElement.getBoundingClientRect().top),
                rows,
                first: first?.textContent.trim(),
                // The words of a chip must be inside it: a long word may not spill out of its button.
                spilt: [...bar.querySelectorAll('button')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent.trim()),
            };
        });
        need(m.end <= m.pill, where, `the bar ends at ${m.end}, the locate pill starts at ${m.pill}`);
        need(m.rows.length === 2 && m.rows.every((h) => h <= 70), where, `the bar's rows are ${m.rows.join(', ')} px tall`);
        need(m.spilt.length === 0, where, `words past their button: ${m.spilt.join(', ')}`);
        const must = ['map-calendar-button', ...(state.clear ? ['map-filter-clear'] : [])];
        must.push(state.two === 'first date chip' ? m.first : state.two);
        // In longer languages the four pills are wider than one row: that row scrolls, as it did before.
        if (!lang) must.push(...PILLS);
        const missed = await untappable(p.page, '[data-testid="map-filter-bar"]', must);
        need(missed.length === 0, where, missed.join('; '));
        console.log(`  ${where}: bar ends ${m.end}, pill starts ${m.pill}`);
        await shoot(p.page, `bar-${lang || 'en'}-${dark ? 'classic' : 'light'}-${state.name.replace(/[^A-Za-z]+/g, '-')}`);
        await p.context.close();
    }
}

/**
 * The category panel in short windows (a phone on its side, and a browser tab on a 320 x 569 phone with a type chosen):
 * it keeps enough height to tap tiles in, ends inside the window, takes taps over the bottom bar, and scrolls to the last.
 */
async function shortPanel(dark) {
    for (const size of [[320, 441], [640, 320], [568, 290]]) {
        const where = `category panel ${size.join(' x ')} ${dark ? 'classic' : 'light'}`;
        const p = await open(`map-type-filter-harness.html?bar=1${dark ? '&dark=1' : ''}`, { dark, size });
        await p.page.click('[data-testid="map-type-offers"]');
        await p.page.click('[data-testid="map-category-chip"]');
        await p.page.waitForTimeout(150);
        const m = await p.page.evaluate(() => {
            const el = document.querySelector('[data-testid="map-category-panel"]');
            const box = el.getBoundingClientRect();
            const tiles = [...el.querySelectorAll('button')];
            const hit = (b) => {
                const k = b.getBoundingClientRect();
                const inset = Math.min(k.width, k.height) / 5;
                return [[(k.left + k.right) / 2, (k.top + k.bottom) / 2], [k.left + inset, k.top + inset], [k.right - inset, k.top + inset], [k.left + inset, k.bottom - inset], [k.right - inset, k.bottom - inset]]
                    .every(([x, y]) => b.contains(document.elementFromPoint(x, y)));
            };
            const now = tiles.filter(hit).length;
            const never = tiles.filter((b) => { b.scrollIntoView({ block: 'nearest' }); return !hit(b); }).map((b) => b.textContent.trim());
            el.scrollTop = 0;
            return { height: el.clientHeight, top: Math.round(box.top), bottom: Math.round(box.bottom), foot: innerHeight, now, never, tile: Math.round(tiles[0].getBoundingClientRect().height) };
        });
        need(m.height >= Math.min(168, m.foot - m.top - 8) - 3 && m.height >= m.tile, where, `the panel is ${m.height} px tall, a tile ${m.tile}`);
        need(m.bottom <= m.foot, where, `the panel ends at ${m.bottom}, the window at ${m.foot}`);
        need(m.now >= 4, where, `${m.now} tiles take a tap`);
        need(m.never.length === 0, where, `never tappable, even scrolled to: ${m.never.join(', ')}`);
        console.log(`  ${where}: ${m.height} px tall, ${m.now} tiles tappable as it opens`);
        await shoot(p.page, `panel-${size.join('x')}-${dark ? 'classic' : 'light'}`);
        await p.context.close();
    }
}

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
            return { text: h.textContent, cut: h.scrollWidth > h.clientWidth + 1 || h.scrollHeight > h.clientHeight + 1, room: Math.round(h.clientWidth), lines: Math.round(h.clientHeight / parseFloat(getComputedStyle(h).lineHeight)) };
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
        for (const lang of ['', 'de', 'ru', 'uk']) await mapBar(dark, lang);
        await shortPanel(dark);
        console.log(`  320 px, 1.3x, ${look}: channels, tiles, compact rows, distance pin, map rows`);
    }
} finally {
    await browser.close();
    await new Promise((resolve) => server.httpServer.close(resolve));
    fs.rmSync(outDir, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} failed` : '\nall pass');
process.exit(failed ? 1 : 0);
