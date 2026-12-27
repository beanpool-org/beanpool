/* eslint-disable no-undef */
// Money words MW1: node e2e/mw1-amounts-shots.mjs [--out <dir>] [--langs en,de,ta,ru] [--only list,grid,...]
// Amounts on the web at 320 × 569 with 130% text, light and dark. Exits 1 when the page scrolls sideways, an amount is past the
// screen's edge or cut by a box that hides what runs over, a grid price covers the type chip, or a page throws. Nothing leaves the machine.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const OUT_DIR = path.resolve(arg('--out', path.resolve(PWA_DIR, '../..', 'scratch', 'screenshots', 'mw1')));
fs.mkdirSync(OUT_DIR, { recursive: true });
setTimeout(() => { console.error('Stopped after 540 s, not finished.'); process.exit(2); }, 540_000).unref();

const AT = new Date().toISOString();
const PHOTO = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#9cb98a"/></svg>');
const post = (id, title, over) => ({
    id, type: 'offer', category: 'tools', title, description: 'Collect from the farm gate.', price_c: 2000, priceType: 'hourly',
    status: 'active', active: true, repeatable: false, authorPublicKey: 'rob-key', authorCallsign: 'Rob', createdAt: AT, photos: [PHOTO], audienceScope: 'public', ...over,
});
const POSTS = [
    post('p-hour', 'Help in the garden', {}),
    post('p-big', 'A second-hand tractor', { price_c: 150000, priceType: 'fixed' }),
    post('p-part', 'Firewood', { price_c: 1478, priceType: 'per_kg' }),
    post('p-each', 'Solar panels', { priceType: 'each', price_c: 30000, unitsLeft: 20, lot: { units: 20, price_c: 550000 } }),
];
const VIEWS = [
    { id: 'list', q: '', mode: 'list', wait: '[data-testid="listing-list-card"]' },
    { id: 'grid', q: '', mode: 'grid', wait: '[data-testid="listing-grid-tile"]' },
    { id: 'compact', q: '', mode: 'compact', wait: '[data-testid="listing-compact-row"]' },
    { id: 'page', q: 'open=p-hour', wait: '[data-testid="listing-price"]' },
    { id: 'page-each', q: 'open=p-each', wait: '[data-testid="listing-price"]' },
    { id: 'accept-empty', q: 'open=p-hour', wait: '[data-testid="listing-price"]', accept: '' },
    { id: 'deals', q: 'view=deals', wait: '[data-testid="deal-amount-a"]' },
    { id: 'wallet', q: 'view=ledger', wait: '[data-testid="ledger-level-line"]', wallet: true },
];
const only = arg('--only', null)?.split(',');
const langs = arg('--langs', 'en,de,ta,ru').split(',');

const server = await createServer({ configFile: path.join(PWA_DIR, 'vite.config.ts'), root: PWA_DIR, server: { port: 0 }, define: { 'process.env': '{}' }, logLevel: 'error' });
await server.listen();
const base = `http://localhost:${server.httpServer.address().port}/e2e/mw1-amounts-harness.html`;
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const failures = [];
const browser = await chromium.launch();
let count = 0;
try {
    for (const lang of langs) for (const theme of ['light', 'dark']) for (const v of VIEWS) {
        if (only && !only.includes(v.id)) continue;
        const name = `${v.id}-${lang}-${theme}`;
        const context = await browser.newContext({ viewport: { width: 320, height: 569 }, colorScheme: theme });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message + ' ' + String(e.stack).split('\n').slice(0, 4).join(' / ')));
        await page.addInitScript((mode) => {
            if (mode) localStorage.setItem('marketplace_view_mode', mode);
            document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '130%'; });
        }, v.mode ?? null);
        await page.route('**/*', async (route) => {
            const url = new URL(route.request().url());
            if (url.protocol === 'data:') return route.continue();
            if (url.hostname !== 'localhost') return route.abort();
            const p = url.pathname;
            if (!p.startsWith('/api/')) return route.continue();
            if (p.startsWith('/api/profile/')) return json(route, { publicKey: 'me-key', callsign: 'Ana', avatar: '/api/avatar/me', bio: '', contact: null });
            if (p.startsWith('/api/community/info')) return json(route, { memberCount: 12, profile: 'local', features: { beans: true, escrow: true, enterprises: true, decisions: true, priceUnitsKgYear: true } });
            if (p === '/api/marketplace/posts') {
                const id = url.searchParams.get('id');
                return json(route, id ? POSTS.filter((x) => x.id === id) : (url.searchParams.get('author') ? [] : POSTS));
            }
            if (p.startsWith('/api/ledger/balance')) return json(route, { balance_c: 12550, floor_c: -2500, commonsBalance_c: 153000, earnedCredit_c: 2500, isBlockedFromTrading: false, keeperOf: [] });
            if (p.startsWith('/api/ledger/transactions')) return json(route, [
                { id: 't1', from: 'me-key', to: 'rob-key', amount_c: 150000, fee_c: 0, memo: 'Tractor', timestamp: AT },
                { id: 't2', from: 'rob-key', to: 'me-key', amount_c: 1478, fee_c: 0, memo: 'Firewood', timestamp: AT },
            ]);
            if (p === '/api/marketplace/transactions') return json(route, []);
            if (p.startsWith('/api/ratings')) return json(route, { ratings: [], average: 4.6, count: 5 });
            if (p.startsWith('/api/treasuries')) return json(route, { treasuries: [] });
            if (p.startsWith('/api/groups') || p.startsWith('/api/members')) return json(route, []);
            return json(route, {});
        });
        try {
            await page.goto(`${base}?${v.q}&lang=${lang}${theme === 'dark' ? '&dark=1' : ''}`, { timeout: 120000 }); // the first load compiles the app
            if (v.wallet) {
                // The Wallet is the Ledger's second tab.
                await page.waitForSelector('button:has-text("💸")', { timeout: 15000 });
                await page.locator('button:has-text("💸")').first().click();
                await page.waitForSelector('[data-testid="ledger-wallet"]', { timeout: 15000 });
            } else await page.waitForSelector(v.wait, { timeout: 20000 });
            await page.waitForTimeout(600);
            if (v.accept !== undefined) {
                await page.locator('button:has-text("🤝")').first().click();
                await page.locator('input[inputmode="decimal"]').first().fill(v.accept);
                await page.locator('input[inputmode="decimal"]').first().scrollIntoViewIfNeeded();
                await page.waitForTimeout(200);
            }
            const m = await page.evaluate(() => {
                const bad = [];
                const roots = new Set([
                    ...Array.from(document.querySelectorAll('[data-amount-word]')).map((e) => e.parentElement),
                    ...document.querySelectorAll('[data-testid="listing-list-price"], [data-testid="grid-each-price"], [data-testid="compact-each-price"], [data-testid="listing-price"], [data-testid="listing-list-each-line"] span'),
                ]);
                for (const el of roots) {
                    const r = el.getBoundingClientRect();
                    if (!r.width) continue;
                    const words = el.textContent.trim().slice(0, 40);
                    if (r.right > window.innerWidth + 0.5 || r.left < -0.5) bad.push(`"${words}" runs off the screen`);
                    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
                        const s = getComputedStyle(a);
                        const b = a.getBoundingClientRect();
                        if (/hidden|clip/.test(s.overflowX) && (r.right > b.right + 0.5 || r.left < b.left - 0.5)) { bad.push(`"${words}" is cut at the side`); break; }
                        if (/hidden|clip/.test(s.overflowY) && (r.bottom > b.bottom + 1 || r.top < b.top - 1)) { bad.push(`"${words}" is cut top or bottom`); break; }
                        if (/auto|scroll/.test(s.overflowY)) break;
                    }
                }
                // The grid tile: nothing in the photo's foot row (the price) may lie over the type chip at its top.
                for (const tile of document.querySelectorAll('[data-testid="listing-grid-tile"]')) {
                    const row = tile.querySelector('[data-testid="grid-badge-row"]');
                    const chip = tile.firstElementChild.querySelector('.top-2.left-2 span, .self-start span');
                    if (!row || !chip) continue;
                    const c = chip.getBoundingClientRect();
                    for (const piece of row.children) {
                        const r = piece.getBoundingClientRect();
                        if (r.top < c.bottom - 0.5 && r.bottom > c.top + 0.5 && r.left < c.right - 0.5 && r.right > c.left + 0.5) bad.push(`"${piece.textContent.trim().slice(0, 40)}" covers the type chip`);
                    }
                }
                return { bad, sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth, amounts: roots.size };
            });
            await page.screenshot({ path: path.join(OUT_DIR, `${name}.png`), fullPage: !v.accept && v.accept !== '' });
            count++;
            if (m.sideways > 0) failures.push(`${name}: scrolls sideways by ${m.sideways} px`);
            for (const b of m.bad) failures.push(`${name}: ${b}`);
            if (!m.amounts) failures.push(`${name}: no amount on the page`);
        } catch (e) {
            failures.push(`${name}: ${e.message.split('\n')[0]}`);
            await page.screenshot({ path: path.join(OUT_DIR, `${name}.png`), fullPage: !v.accept && v.accept !== '' });
        }
        if (errors.length) failures.push(`${name}: page errors ${JSON.stringify(errors).slice(0, 700)}`);
        await context.close();
    }
} finally {
    await browser.close();
    await server.close();
}
console.log(`${count} screenshots in ${OUT_DIR}`);
for (const f of failures) console.log('FAIL', f);
process.exit(failures.length ? 1 : 0);
