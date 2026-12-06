/* eslint-disable no-undef */
/**
 * The map's New Post panel and the Your deals tabs at the floor, in headless Chromium: 246 px wide (a 320 px phone with text at
 * 130%, as Chrome on Android draws it: the whole page zoomed, so 246 CSS px), and 320 px with the shared 1.3x text recipe
 * (harness.mjs TEXT_SCALE_CSS), light and dark. The real MapPage and MyDealsModal (e2e/compose-panel-harness.tsx); every /api
 * call is answered here and nothing leaves the machine. Every number is read from the live layout.
 *
 * Found on the director's walk of 6 Dec 2026 (test community, 246 px): the Offer form was 393 px wide inside a 220 px panel, its
 * price box and unit past the panel's right edge, so the gift ideas' "Lemons from my tree" (no price filled in) said "Fill
 * required fields" over a box nobody could see; and Your deals' tabs broke mid-word ("In Progr|ess", "Histor|y").
 *
 * Fails (exit 1) on, at any step:
 *   - the panel scrolling sideways (its scrollWidth over its clientWidth), or anything in it reaching past the panel's own box,
 *     for an Offer (the lemons), an Offer priced Each, a Need, an Event and a Poll with four options;
 *   - the price box missing from, or not inside, the panel on an Offer and a Need;
 *   - a Your deals tab whose word is broken across two lines, a tab past the bar, or the sheet scrolling sideways, with three
 *     tabs and with Bills as the fourth;
 *   - the page scrolling sideways.
 * Prints the category box's room for its words (a native select cannot wrap: the open list shows each name whole).
 *
 * Run from the repo root: node apps/pwa/e2e/compose-panel-320.mjs [--shots <dir>]. Run by the pwa_wide_pages check
 * (package.json wide-pages-check).
 */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { TEXT_SCALE_CSS } from './harness.mjs';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const shotsAt = process.argv.indexOf('--shots');
const SHOTS = shotsAt > 0 ? path.resolve(process.argv[shotsAt + 1]) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const LIMIT_S = Number(process.env.COMPOSE_PANEL_LIMIT_S || 240);
setTimeout(() => { console.error(`\nStopped after ${LIMIT_S} s, not finished.`); process.exit(2); }, LIMIT_S * 1000).unref();

const ME = 'a'.repeat(64);
function answer(pathname) {
    // Each, the kilo and the year, the online event and the poll's Other: every row the form can draw.
    if (pathname === '/api/community/info') return { profile: 'local', pollOther: true, features: { beans: true, perItem: true, priceUnitsKgYear: true, onlineEvents: true } };
    if (pathname === '/api/marketplace/posts') return [];
    if (pathname === '/api/enterprises/map') return { enterprises: [] };
    if (pathname === '/api/enterprises/statuses') return { enterprises: [] };
    if (pathname === '/api/treasuries') return { treasuries: [] };
    if (pathname === '/api/groups') return [];
    if (pathname === '/api/activity/feed') return { feed: [] };
    if (pathname === '/api/community/members') return [];
    if (pathname === '/api/events/mine') return [];
    if (pathname === '/api/node/config') return { readAuthRequired: false };
    if (pathname === '/api/node/info') return { callsign: 'Harness', peerNodes: [] };
    if (pathname === '/api/federation/peers/reachable') return { peers: [] };
    if (pathname === '/api/marketplace/transactions') return [];
    // The member has a name and a photo, so posting is not gated (lib/profile-status.ts).
    if (pathname.startsWith('/api/profile/')) return { publicKey: pathname.split('/').pop(), callsign: 'You', avatar: 'https://placehold.invalid/a.png' };
    if (pathname.startsWith('/api/ledger/balance')) return { balance_c: 24000, isBlockedFromTrading: false };
    return undefined;
}

const VIEWS = [
    { name: '246', width: 246, height: 640, scale: 1 },
    { name: '320x1.3', width: 320, height: 640, scale: 1.3 },
];

const failures = [];
const check = (ok, what) => { if (!ok) { failures.push(what); console.error(`  ✗ ${what}`); } else console.log(`  ✓ ${what}`); return ok; };
const px = (n) => `${Math.round(n * 10) / 10}px`;

/** The panel as drawn: its own box, what reaches past it, and the price box. */
const readPanel = (page) => page.evaluate(() => {
    const panel = document.querySelector('[data-testid="map-new-post-panel"]');
    if (!panel) return null;
    const box = panel.getBoundingClientRect();
    // The panel's own box inside its border: its padding is room the rows may use, its border and beyond are not.
    const left = box.left + panel.clientLeft;
    const right = left + panel.clientWidth;
    const clipped = (el) => {
        for (let a = el.parentElement; a && a !== panel; a = a.parentElement) if (getComputedStyle(a).overflowX !== 'visible') return true;
        return false;
    };
    const name = (el) => `${el.tagName.toLowerCase()}${el.getAttribute('data-testid') ? `[${el.getAttribute('data-testid')}]` : ''}.${String(el.className).split(/\s+/).slice(0, 3).join('.')} "${(el.textContent || el.getAttribute('placeholder') || '').trim().slice(0, 28)}"`;
    const past = [];
    for (const el of panel.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1) continue;
        if (getComputedStyle(el).visibility === 'hidden' || clipped(el)) continue;
        if (r.left < left - 0.5 || r.right > right + 0.5) past.push(`${name(el)} ${Math.round(r.left)}..${Math.round(r.right)}`);
    }
    const price = panel.querySelector('input[inputmode="decimal"]');
    const pr = price ? price.getBoundingClientRect() : null;
    const category = Array.from(panel.querySelectorAll('select')).find((s) => s.querySelector('option[value="food"]'));
    let categoryRoom = null;
    if (category) {
        const cs = getComputedStyle(category);
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.font = cs.font;
        const words = category.selectedOptions[0]?.textContent || '';
        categoryRoom = { words, need: ctx.measureText(words).width, box: category.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) };
    }
    return {
        left, right, scrollWidth: panel.scrollWidth, clientWidth: panel.clientWidth, past,
        price: pr ? { left: pr.left, right: pr.right, width: pr.width } : null,
        pageSideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        categoryRoom,
    };
});

/** The Your deals tab bar as drawn: each tab's words, and whether any word sits on two lines. */
const readTabs = (page) => page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"][aria-labelledby="my-deals-title"] > div');
    if (!dialog) return null;
    const tabs = Array.from(dialog.querySelectorAll('button')).filter((b) => /^(In Progress|My Posts|History|Bills)/.test((b.textContent || '').trim()));
    const bar = tabs[0]?.parentElement;
    const barBox = bar?.getBoundingClientRect();
    const broken = [];
    const past = [];
    for (const tab of tabs) {
        const label = tab.querySelector('span');
        const text = label.firstChild;
        const r = tab.getBoundingClientRect();
        if (barBox && (r.left < barBox.left - 0.5 || r.right > barBox.right + 0.5)) past.push(`${label.textContent} ${Math.round(r.left)}..${Math.round(r.right)}`);
        const lr = label.getBoundingClientRect();
        if (lr.left < r.left - 0.5 || lr.right > r.right + 0.5) past.push(`${label.textContent}'s words past its tab`);
        // Each word's own line boxes: a word drawn on two lines was broken inside it.
        const s = text.textContent;
        for (const m of s.matchAll(/\S+/g)) {
            const range = document.createRange();
            range.setStart(text, m.index);
            range.setEnd(text, m.index + m[0].length);
            const tops = new Set(Array.from(range.getClientRects()).filter((x) => x.width > 0).map((x) => Math.round(x.top)));
            if (tops.size > 1) broken.push(m[0]);
        }
    }
    return {
        labels: tabs.map((t) => t.querySelector('span').textContent),
        broken, past,
        barSideways: bar ? bar.scrollWidth - bar.clientWidth : 0,
        sheetSideways: dialog.scrollWidth - dialog.clientWidth,
        pageSideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
});

const server = await createServer({ configFile: path.join(PWA_DIR, 'vite.config.ts'), root: PWA_DIR, server: { port: 0 }, logLevel: 'error' });
await server.listen();
const origin = `http://localhost:${server.httpServer.address().port}`;
const browser = await chromium.launch();

try {
    for (const view of VIEWS) {
        for (const dark of [false, true]) {
            const tag = `${view.name} ${dark ? 'dark' : 'light'}`;
            const ctx = await browser.newContext({ viewport: { width: view.width, height: view.height }, deviceScaleFactor: 1, colorScheme: dark ? 'dark' : 'light' });
            await ctx.addInitScript(() => {
                try {
                    localStorage.setItem('beanpool-sync-state', JSON.stringify({ connected: true, lastSyncTime: Date.now() - 60000, merkleRoot: null, accountCount: 0 }));
                    // Each view starts with nothing kept: the post the last view left (lib/composer-draft.ts) would come back over its draft.
                    localStorage.removeItem('beanpool_composer_draft');
                } catch { /* private window */ }
            });
            await ctx.route('**/*', (route) => {
                const url = new URL(route.request().url());
                if (url.origin !== origin) return route.abort();
                if (url.pathname.startsWith('/api/')) {
                    const body = answer(url.pathname);
                    return route.fulfill({ status: body === undefined ? 404 : 200, contentType: 'application/json', body: JSON.stringify(body === undefined ? {} : body) });
                }
                return route.continue();
            });
            const page = await ctx.newPage();
            const open = async (qs) => {
                await page.goto(`${origin}/e2e/compose-panel-harness.html?${qs}${dark ? '&dark=1' : ''}`, { waitUntil: 'networkidle' });
                if (view.scale !== 1) await page.addStyleTag({ content: TEXT_SCALE_CSS(view.scale) });
                await page.evaluate(() => document.fonts?.ready);
                await page.waitForTimeout(300);
            };
            const shot = async (name) => {
                if (!SHOTS) return;
                const panel = page.locator('[data-testid="map-new-post-panel"]');
                if (await panel.count()) {
                    // The whole panel, scrolled through: its full height in one picture.
                    await panel.evaluate((el) => { el.style.maxHeight = 'none'; el.style.top = '0'; el.style.bottom = 'auto'; el.style.position = 'absolute'; });
                    await panel.screenshot({ path: path.join(SHOTS, `${name}-${view.name}-${dark ? 'dark' : 'light'}.png`) });
                    await panel.evaluate((el) => { el.style.maxHeight = ''; el.style.top = ''; el.style.bottom = 'calc(var(--bottom-nav-offset) + 0.5rem)'; el.style.position = ''; });
                } else {
                    await page.screenshot({ path: path.join(SHOTS, `${name}-${view.name}-${dark ? 'dark' : 'light'}.png`) });
                }
            };
            const judgePanel = async (what, wantsPrice) => {
                await page.waitForSelector('[data-testid="map-new-post-panel"]', { timeout: 20_000 });
                await page.waitForTimeout(250);
                const read = await readPanel(page);
                if (!check(read !== null, `${tag} ${what}: the New Post panel is open`)) return;
                check(read.scrollWidth <= read.clientWidth, `${tag} ${what}: the panel does not scroll sideways (${read.scrollWidth} in ${read.clientWidth})`);
                check(read.past.length === 0, `${tag} ${what}: nothing reaches past the panel (${px(read.left)}..${px(read.right)})${read.past.length ? `: ${read.past.length}, first ${read.past.slice(0, 6).join(' | ')}` : ''}`);
                if (wantsPrice) {
                    check(!!read.price && read.price.left >= read.left - 0.5 && read.price.right <= read.right + 0.5,
                        `${tag} ${what}: the price box is inside the panel${read.price ? ` (${px(read.price.left)}..${px(read.price.right)}, ${px(read.price.width)} wide)` : ' (no price box)'}`);
                }
                check(read.pageSideways <= 0, `${tag} ${what}: the page does not scroll sideways`);
                if (read.categoryRoom) console.log(`    category box: "${read.categoryRoom.words}" ${px(read.categoryRoom.need)} of words in ${px(read.categoryRoom.box)} (less the select's arrow)`);
                await shot(what.replace(/\W+/g, '-'));
            };
            const panel = page.locator('[data-testid="map-new-post-panel"]');

            // 1. The lemons: an Offer with no price filled in, the price box the one required field left.
            await open('view=offer');
            await judgePanel('offer (lemons)', true);

            // 2. The same Offer priced Each: the price for one under the title, then how many and the price for all of them.
            const unit = panel.locator('select').filter({ has: page.locator('option[value="each"]') });
            if (check(await unit.count() === 1, `${tag}: the Offer's unit offers Each`)) {
                await unit.selectOption('each');
                await judgePanel('offer each', true);
                await unit.selectOption('fixed');
            }

            // 3. An Event, from the same panel.
            await panel.locator('button[aria-describedby="new-post-type-line-event"]').click();
            await judgePanel('event', false);

            // 4. A Poll with four options, each with its remove button.
            await panel.locator('button[aria-describedby="new-post-type-line-poll"]').click();
            for (let i = 0; i < 2; i++) await panel.getByRole('button', { name: '+ Add option' }).click();
            check(await panel.getByRole('button', { name: /^Remove option/ }).count() === 4, `${tag}: the poll shows four options, each with Remove`);
            await judgePanel('poll', false);

            // 5. A Need.
            await open('view=need');
            await judgePanel('need', true);

            // 6. Your deals: In Progress (with its count), My Posts, History; then with Bills as the fourth.
            for (const bills of [false, true]) {
                await open(`view=deals${bills ? '&bills=1' : ''}`);
                await page.waitForSelector('#my-deals-title', { timeout: 20_000 });
                const what = `Your deals, ${bills ? 'four tabs' : 'three tabs'}`;
                const read = await readTabs(page);
                if (!check(read !== null && read.labels.length === (bills ? 4 : 3), `${tag} ${what}: the tabs are drawn (${read?.labels.join(', ')})`)) continue;
                check(read.broken.length === 0, `${tag} ${what}: no word is broken across two lines${read.broken.length ? ` (${read.broken.join(', ')})` : ''}`);
                check(read.past.length === 0, `${tag} ${what}: every tab sits inside the bar${read.past.length ? ` (${read.past.join(' | ')})` : ''}`);
                check(read.barSideways <= 0 && read.sheetSideways <= 0 && read.pageSideways <= 0, `${tag} ${what}: nothing scrolls sideways (bar ${read.barSideways}, sheet ${read.sheetSideways}, page ${read.pageSideways})`);
                await shot(`deals-${bills ? '4' : '3'}`);
            }
            await ctx.close();
        }
    }
} finally {
    await browser.close();
    await server.close();
}

console.log(failures.length ? `\n${failures.length} FAILED` : '\nall ok');
process.exit(failures.length ? 1 : 0);
