/**
 * The web bottom bar's tab names in a real browser: no name cut with "…" on a common phone width, in any language,
 * with any tab open (review of #3507). The bar is the app's own (e2e/words-w3-screens `?screen=shell`: the whole App in
 * the web's own catalog), drawn by Vite's dev server; /api is answered here and nothing talks to a node.
 *
 * Widths are compared as FRACTIONS: the words' own width (a Range rect) against their chip's inside width
 * (getBoundingClientRect less borders and padding). `scrollWidth` and `clientWidth` are whole numbers, and a name a
 * fraction of a pixel wider than its box is already drawn with an ellipsis.
 *
 * Fails on: a name wider than its room; a name drawn under 85 % of the bar's size or under 11 px; a tab under 44 px wide;
 * other than six tabs; tabs reaching past the row.
 *
 * Run: pnpm --filter @beanpool/pwa exec node e2e/nav-labels-check.mjs [out-dir]
 *   NAV_LANGS=en,pt      only these languages
 *   NAV_WIDTHS=320,360   only these widths
 * Needs Chromium for Playwright once: pnpm --filter @beanpool/pwa exec playwright install --only-shell chromium
 */
/* global console, process, document, window, getComputedStyle, requestAnimationFrame */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const SHOTS_DIR = process.argv[2] || path.join(process.env.TMPDIR || os.tmpdir(), 'bp-nav-labels');
const only = (env, all) => (process.env[env] ? process.env[env].split(',').map((x) => x.trim()) : all);
const LANGS = only('NAV_LANGS', ['en', 'es', 'pt', 'hi', 'bn', 'fr', 'ar', 'id', 'ru', 'zh-Hans', 'zh-Hant', 'it', 'de', 'tr', 'sw', 'ml', 'ta', 'uk', 'ur', 'fa', 'vi', 'el', 'fil', 'ja', 'ko']);
const WIDTHS = only('NAV_WIDTHS', [320, 344, 360, 375, 390, 393, 412]).map(Number);
const TEXT_SCALE = 1.3;
/** The bar's size at a width, and the floor under it: App.tsx's clamp(11px, 3.4vw, 13px) and 0.85, said again on purpose. */
const barSize = (width) => Math.min(13, Math.max(11, width * 0.034));
const FLOOR = 0.85;
const TABS = 6;
const MIN_PX = 11;
const MIN_TAB = 44;
const INFO = { memberCount: 14, postCount: 30, transactionCount: 9, commonsBalance_c: 64000, profile: 'local', features: { beans: true, escrow: true, enterprises: true, invites: true, decisions: true } };

/** In the page: every name's own width and the room its chip gives it, and how far the tabs reach past their row. */
function measure() {
    const nav = document.querySelector('[data-testid="mobile-bottom-nav"]');
    const buttons = [...nav.querySelectorAll('button')];
    const row = buttons[0].parentElement.getBoundingClientRect();
    return {
        past: Math.max(0, buttons[buttons.length - 1].getBoundingClientRect().right - row.right, row.left - buttons[0].getBoundingClientRect().left),
        widths: buttons.map((b) => b.getBoundingClientRect().width),
        names: [...nav.querySelectorAll('[data-nav-label]')].map((label) => {
            const range = document.createRange();
            range.selectNodeContents(label);
            const chip = label.parentElement;
            const cs = getComputedStyle(chip);
            const edges = ['borderLeftWidth', 'borderRightWidth', 'paddingLeft', 'paddingRight'].reduce((sum, k) => sum + parseFloat(cs[k]), 0);
            return {
                name: label.textContent,
                need: range.getBoundingClientRect().width,
                room: chip.getBoundingClientRect().width - edges,
                size: parseFloat(getComputedStyle(label).fontSize),
            };
        }),
    };
}

/** The fit runs a frame after a size changes: two frames and the fonts, then a moment. */
async function settle(page) {
    await page.evaluate(() => document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))));
    await page.waitForTimeout(80);
}

async function main() {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    const server = await createServer({ root: PWA_DIR, logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false } });
    await server.listen();
    const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
    const browser = await chromium.launch();
    const failures = [];
    /** Per width: the names cut at least once, the smallest size drawn and the least room left beside a name. */
    const table = new Map(WIDTHS.map((w) => [w, { cut: new Map(), smallest: Infinity, spare: Infinity, narrowest: Infinity }]));
    try {
        // Three widths at a time, each in its own context of the one browser.
        const measureWidth = async (width) => {
            const context = await browser.newContext({ viewport: { width, height: 700 }, reducedMotion: 'reduce', colorScheme: 'light' });
            await context.addInitScript((scale) => {
                localStorage.setItem('beanpool-theme-mode', 'light');
                document.addEventListener('DOMContentLoaded', () => {
                    const s = document.createElement('style');
                    s.textContent = `html { font-size: ${scale * 100}% !important; }`;
                    document.head.appendChild(s);
                });
            }, TEXT_SCALE);
            await context.route((url) => url.origin !== origin, (route) => route.abort());
            await context.route(`${origin}/api/**`, (route) => (new URL(route.request().url()).pathname === '/api/community/info'
                ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(INFO) })
                : route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"Not Found"}' })));
            const row = table.get(width);
            for (const lang of LANGS) {
                const page = await context.newPage();
                try {
                    await page.goto(`${origin}/e2e/words-w3-screens/index.html?screen=shell&lang=${encodeURIComponent(lang)}`, { waitUntil: 'load', timeout: 120_000 });
                    await page.waitForSelector('body[data-ready="true"]', { timeout: 60_000 });
                    await page.waitForSelector('[data-testid="mobile-bottom-nav"] [data-nav-label]', { timeout: 20_000 });
                    const tabs = await page.locator('[data-testid="mobile-bottom-nav"] button').count();
                    if (tabs !== TABS) failures.push(`${width} ${lang}: ${tabs} tabs, expected ${TABS}`);
                    // Each tab open in turn: the open one is bolder, so wider. A click of the element itself: whatever lies over the bar stays out of it.
                    for (let tab = 0; tab < tabs; tab++) {
                        await page.locator('[data-testid="mobile-bottom-nav"] button').nth(tab).evaluate((b) => b.click());
                        await settle(page);
                        const m = await page.evaluate(measure);
                        const open = m.names[tab].name;
                        if (m.past > 0.5) failures.push(`${width} ${lang} (${open} open): the tabs reach ${m.past.toFixed(2)}px past the row`);
                        row.narrowest = Math.min(row.narrowest, ...m.widths);
                        for (const w of m.widths) if (w < MIN_TAB - 0.01) failures.push(`${width} ${lang} (${open} open): a tab is ${w.toFixed(2)}px wide, under ${MIN_TAB}px`);
                        for (const n of m.names) {
                            row.smallest = Math.min(row.smallest, n.size);
                            row.spare = Math.min(row.spare, n.room - n.need);
                            if (n.need > n.room + 0.001) {
                                const key = `${lang} ${n.name}`;
                                const worst = row.cut.get(key);
                                if (!worst || n.need - n.room > worst.need - worst.room) row.cut.set(key, { ...n, open });
                            }
                            const floor = Math.max(MIN_PX, barSize(width) * FLOOR);
                            if (n.size < floor - 0.01) failures.push(`${width} ${lang} (${open} open): "${n.name}" drawn at ${n.size.toFixed(2)}px, under the floor ${floor.toFixed(2)}px`);
                        }
                    }
                    if (lang === 'pt' || lang === 'fil' || lang === 'ml') await page.locator('[data-testid="mobile-bottom-nav"]').screenshot({ path: path.join(SHOTS_DIR, `nav-${lang}-${width}.png`) });
                } catch (e) {
                    failures.push(`${width} ${lang}: ${e.message.split('\n')[0]}`);
                }
                await page.close();
            }
            await context.close();
        };
        for (let i = 0; i < WIDTHS.length; i += 3) await Promise.all(WIDTHS.slice(i, i + 3).map(measureWidth));
        for (const [width, row] of table) console.log(`${width}px: ${row.cut.size} name(s) cut, smallest drawn ${row.smallest.toFixed(2)}px, narrowest tab ${row.narrowest.toFixed(2)}px, least room to spare ${row.spare.toFixed(2)}px`);
    } finally {
        await browser.close();
        await server.close();
    }
    for (const [width, row] of table) for (const [key, n] of row.cut) {
        failures.push(`${width}: cut: ${key} needs ${n.need.toFixed(2)}px in ${n.room.toFixed(2)}px at ${n.size.toFixed(2)}px (${n.open} open)`);
    }
    console.log(`screenshots: ${SHOTS_DIR}`);
    if (failures.length) {
        for (const f of failures) console.log(`FAIL ${f}`);
        process.exit(1);
    }
    console.log(`nav-labels-check: ok — ${LANGS.length} languages, ${TABS} tabs open in turn, at ${WIDTHS.join(', ')} px: no name cut`);
}

main().catch((e) => { console.error(e); process.exit(1); });
