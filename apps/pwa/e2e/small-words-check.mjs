/**
 * Small words at 320 px with 1.3× text, in every one of the 25 languages: the Chat list's panes, the two report cards'
 * foot buttons, the top bar's title, the enterprise's sweep box (its words at 360 px, its width at 320), the People
 * tabs' text shadow and Commons' sticky row (the walk of 28 Dec).
 *
 * It FAILS when a word of a pane or a button is split across two lines, a button is under 44 px, the page scrolls
 * sideways, or "Commons" / "Gemeingut" in the top bar is cut.
 *
 * The real components and stylesheet by the e2e harnesses, built with Vite; every /api request is answered from
 * fixtures.mjs, every other host is refused. Nothing here talks to a node.
 *
 * Run: node e2e/small-words-check.mjs [shots-dir]   (in apps/pwa; @beanpool/core, engine and signin built)
 *   SMALL_LANGS=en,de   these languages (default: all)        SMALL_SHOTS=en,de   write pictures for these
 */
/* global URL, console, process, document, window, localStorage, getComputedStyle, NodeFilter -- Node, and the page's side of evaluate() */
import { build, preview } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright';
import { LANGS } from '@beanpool/core';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IDENTITY, mockResponse } from './fixtures.mjs';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const SHOTS = process.argv[2] || path.join(process.env.TMPDIR || os.tmpdir(), 'bp-small-words');
const list = (env, fallback) => (process.env[env] ? process.env[env].split(',') : fallback);
const LANGUAGES = list('SMALL_LANGS', [...LANGS]);
const SHOT_LANGS = list('SMALL_SHOTS', []);
const TEXT = `html { font-size: 130% !important; } ${[9, 10, 11, 12, 13].map((px) => `.text-\\[${px}px\\] { font-size: ${px * 1.3}px !important; }`).join(' ')}`;

/** Words of the elements' own text that sit on two lines, the shortest element, and sideways scroll. */
function measure(selector) {
    const split = [];
    let height = Infinity;
    const els = [...document.querySelectorAll(selector)];
    for (const el of els) {
        height = Math.min(height, el.getBoundingClientRect().height);
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            for (const m of node.textContent.matchAll(/[^\s\-/]+/g)) {
                // Chinese and Japanese have no spaces: a line may break between their characters.
                if (/[぀-ヿ㐀-鿿]/.test(m[0])) continue;
                const range = document.createRange();
                range.setStart(node, m.index);
                range.setEnd(node, m.index + m[0].length);
                const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0.5).map((r) => Math.round(r.top)));
                if (tops.size > 1) split.push(m[0]);
            }
        }
    }
    return { n: els.length, split, height, sideways: document.documentElement.scrollWidth - window.innerWidth };
}

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-small-build-'));
fs.mkdirSync(SHOTS, { recursive: true });
const pages = ['chat-frame-harness', 'member-sheet-harness', 'header-alerts-harness', 'words-w2-harness'];
await build({
    configFile: false, root: PWA_DIR, plugins: [react()], define: { __APP_VERSION__: JSON.stringify('harness') }, logLevel: 'error',
    build: { outDir, emptyOutDir: true, target: 'esnext', rollupOptions: { input: pages.map((p) => path.join(PWA_DIR, 'e2e', `${p}.html`)) } },
});
const server = await preview({ configFile: false, root: PWA_DIR, preview: { port: 0, open: false }, build: { outDir }, logLevel: 'error' });
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await chromium.launch();
const failures = [];

/** An enterprise the harness's member keeps, holding 0.84 Beans (the walk's own): its Manage side has the sweep box. */
const KEPT = {
    publicKey: 'ent-busy', name: 'Community Eggs', purpose: 'Eggs for the street.', status: 'active', paused: false, lifecycle: 'ongoing',
    balance_c: 84, creditLine_c: 0, liveOffers: 0, earnedSurplus_c: 84, deferredClaims: [], pendingBids: [], activeDeals: [],
    keepers: [{ publicKey: IDENTITY.publicKey, callsign: IDENTITY.callsign, role: 'lead' }], isLeadOrSoleKeeperOrAdmin: true,
    keeperRequests: [], keeperChanges: [],
};

async function open(url, width, ready, text = TEXT, look = null) {
    const context = await browser.newContext({ viewport: { width, height: 640 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
    if (look) await context.addInitScript((mode) => localStorage.setItem('beanpool-theme-mode', mode), look);
    await context.route((u) => u.origin !== origin, (route) => route.abort());
    await context.route(`${origin}/api/**`, (route) => {
        const u = new URL(route.request().url());
        const body = u.pathname.startsWith('/api/friends/') ? [] : u.pathname === '/api/treasury/ent-busy' ? KEPT : mockResponse(u.pathname, u.search);
        return route.fulfill({ status: body === undefined ? 404 : 200, contentType: 'application/json', body: JSON.stringify(body ?? { error: 'Not Found' }) });
    });
    await context.route(`${origin}/ws**`, (route) => route.abort());
    const page = await context.newPage();
    await page.goto(`${origin}/e2e/${url}`, { waitUntil: 'load' });
    if (text) await page.addStyleTag({ content: text });
    await page.waitForSelector(ready, { timeout: 20_000 });
    await page.waitForTimeout(400);
    return { context, page };
}

const shot = async (page, name, lang) => { if (SHOT_LANGS.includes(lang)) await page.screenshot({ path: path.join(SHOTS, `${name}-${lang}.png`), scale: 'css' }); };

function judge(where, m, { min44 = true } = {}) {
    if (m.n === 0) failures.push(`${where}: nothing drawn`);
    if (m.split.length) failures.push(`${where}: split inside a word: ${m.split.join(', ')}`);
    if (min44 && m.height < 43.5) failures.push(`${where}: a target ${m.height.toFixed(1)} px tall`);
    if (m.sideways > 0) failures.push(`${where}: scrolls sideways by ${m.sideways} px`);
}

for (const lang of LANGUAGES) {
    const runs = [
        ['panes', `chat-frame-harness.html?lang=${lang}&people`, '[data-testid="conversation-filter-chips"] button'],
        ['report', `member-sheet-harness.html?view=modal&lang=${lang}`, '[data-testid="report-actions"] button'],
        ['sheet', `member-sheet-harness.html?view=report&lang=${lang}`, '[data-testid="member-sheet-actions"] button'],
    ];
    for (const [name, url, selector] of runs) {
        const { context, page } = await open(url, 320, selector);
        judge(`${lang} ${name}`, await page.evaluate(measure, selector));
        await shot(page, name, lang);
        await context.close();
    }
    const { context, page } = await open(`header-alerts-harness.html?chip=plain&lang=${lang}`, 320, '[data-testid="header-title"]');
    await page.evaluate(() => window.harness.set({ tab: 'projects', needs: 1 }));
    await page.waitForTimeout(400);
    const title = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="header-title"]');
        return { text: el.textContent, cut: el.scrollWidth - el.clientWidth, size: parseFloat(getComputedStyle(el).fontSize), room: el.parentElement.getBoundingClientRect().width };
    });
    console.log(`${lang} title "${title.text}" ${title.size.toFixed(1)}px room ${title.room.toFixed(0)} cut ${title.cut}`);
    if ((lang === 'en' || lang === 'de') && title.cut > 0) failures.push(`${lang} header: "${title.text}" is cut by ${title.cut} px`);
    await shot(page, 'header', lang);
    await context.close();

    // The enterprise's Manage side at 360 px: the sweep box shows its own words whole.
    const ent = await open(`words-w2-harness.html?screen=enterprise&lang=${lang}`, 360, '[role="tablist"] [role="tab"]', '');
    await ent.page.locator('[role="tablist"] [role="tab"]').nth(1).click();
    await ent.page.waitForSelector('[data-testid="sweep-confirm"]', { timeout: 20_000 });
    const sweep = await ent.page.evaluate(() => {
        const input = document.querySelector('[data-testid="sweep-confirm"]').form.querySelector('input');
        const s = getComputedStyle(input);
        const pen = document.createElement('canvas').getContext('2d');
        pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        return { words: input.placeholder, cut: pen.measureText(input.placeholder).width - (input.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)) };
    });
    if (sweep.cut > 0.5) failures.push(`${lang} enterprise: "${sweep.words}" is cut by ${sweep.cut.toFixed(0)} px`);
    await shot(ent.page, 'sweep', lang);
    await ent.context.close();

    // The same box at 320 px with 1.3× text stays inside its form: a fixed least width ran it out to the card's border.
    const small = await open(`words-w2-harness.html?screen=enterprise&lang=${lang}`, 320, '[role="tablist"] [role="tab"]');
    await small.page.locator('[role="tablist"] [role="tab"]').nth(1).click();
    await small.page.waitForSelector('[data-testid="sweep-confirm"]', { timeout: 20_000 });
    const past = await small.page.evaluate(() => {
        const form = document.querySelector('[data-testid="sweep-confirm"]').form;
        return form.querySelector('input').getBoundingClientRect().right - form.getBoundingClientRect().right;
    });
    if (past > 0.5) failures.push(`${lang} enterprise at 320 px: the sweep box runs ${past.toFixed(1)} px past its form`);
    await shot(small.page, 'sweep-320', lang);
    await small.context.close();
}

// Commons' Decide / Groups row stays on top while the page scrolls, so it has a ground of its own in every look.
for (const look of ['light', 'dark', 'night']) {
    const c = await open('words-w2-harness.html?screen=commons-decide&lang=en', 360, '[data-testid="commons-section-tabs"]', TEXT, look);
    const ground = await c.page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="commons-section-tabs"]')).backgroundColor);
    if (ground === 'rgba(0, 0, 0, 0)') failures.push(`${look} commons: the row that stays on top has no ground`);
    await c.context.close();
}

await browser.close();
await new Promise((resolve) => server.httpServer.close(resolve));
fs.rmSync(outDir, { recursive: true, force: true });
console.log(failures.length ? `FAIL (${failures.length})\n${failures.join('\n')}` : `PASS: ${LANGUAGES.length} languages`);
process.exit(failures.length ? 1 : 0);
