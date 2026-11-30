/* eslint-disable no-undef */
// (#3408, slice I3) What are you into? on Home and the Market's ★ For You panel with the 22 things to star, on the web, in a
// real browser:
//   node apps/pwa/e2e/interests-i3-shots.mjs [--out <dir>]
//
// The real HomePage (e2e/home-pack-harness.tsx) and the real MarketplacePage (e2e/harness.html), with the community naming
// core's 22 (`features.interestIds`); every /api call answered here, nothing leaves the machine. At 320 px wide with text at
// 1.0x and 1.3x, light and dark: no sideways scroll, every chip whole inside its card (none cut, none past the card's edge),
// the chips in the picker's order with their short words, and how many rows they take. Shots of the card and of the panel.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { INTEREST_IDS, INTERESTS } from '@beanpool/core';
import { startServer, openMarket, TEXT_SCALE_CSS } from './harness.mjs';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const argAt = (flag) => { const i = process.argv.indexOf(flag); return i > 0 ? process.argv[i + 1] : null; };
const OUT_DIR = path.resolve(argAt('--out') ?? path.join(PWA_DIR, 'e2e', 'screenshots', 'interests-i3'));
fs.mkdirSync(OUT_DIR, { recursive: true });
setTimeout(() => { console.error('\nStopped after 300 s, not finished.'); process.exit(2); }, 300_000).unref();

const failures = [];
const check = (ok, what) => { if (ok) console.log(`  ok ${what}`); else { failures.push(what); console.error(`  x ${what}`); } };

const NOW = Date.now();
const H = 3_600_000;
// Two stars, one a theme, so a starred chip (the wider one) is in every picture.
const STARS = ['music', 'clothing'];
const FEATURES = { beans: true, escrow: true, enterprises: true, invites: true, decisions: true, guestListingsOnly: false, door: 'members', knocks: true, interestIds: [...INTEREST_IDS] };
const WORDS = INTERESTS.map((i) => `${i.emoji} ${i.short}`);
const answer = () => ({
    generatedAt: new Date(NOW).toISOString(), profile: 'local', features: FEATURES,
    me: { joinedAt: new Date(NOW - 3 * 24 * H).toISOString(), isKeeper: false, probation: null, interests: STARS, area: null, firstOffer: true, standing: 'member', tour: { v: 1, state: 'skipped', at: '2026-10-01T00:00:00.000Z' } },
    layout: { v: 2, cards: ['interests', 'market'].map((t) => ({ id: t, type: t })), dismissed: {}, updatedAt: null },
    cards: {
        market: { items: [
            { id: 'p0', type: 'offer', title: 'Pottery lessons', category: 'arts', price_c: 1000, photoUrl: null },
            { id: 'p1', type: 'offer', title: 'Guitar lessons', category: 'education', price_c: 3000, photoUrl: null, tags: ['arts.music.guitar'] },
        ], total14d: 2, more: false },
        community: { name: 'Riverside', members: 81, tradesThisMonth: 23 },
    },
});

/** Every chip in `root` against the card it sits in: whole (not cut), inside the card, and how many rows they make. */
const measureChips = (page, cardSel, chipSel) => page.evaluate(([cs, ch]) => {
    const card = document.querySelector(cs);
    if (!card) return null;
    const c = card.getBoundingClientRect();
    const chips = Array.from(card.querySelectorAll(ch));
    const tops = new Set();
    let outside = [], cut = [];
    for (const b of chips) {
        const r = b.getBoundingClientRect();
        tops.add(Math.round(r.top));
        if (r.left < c.left - 0.5 || r.right > c.right + 0.5) outside.push(b.textContent);
        if (b.scrollWidth > b.clientWidth + 1) cut.push(b.textContent);
    }
    const first = chips[0]?.getBoundingClientRect(), last = chips[chips.length - 1]?.getBoundingClientRect();
    return {
        words: chips.map((b) => b.textContent.replace('★', '').replace(/\s+/g, ' ').trim()),
        pressed: chips.filter((b) => b.getAttribute('aria-pressed') === 'true' || b.textContent.includes('★')).length,
        rows: tops.size, height: first && last ? Math.round(last.bottom - first.top) : 0, outside, cut,
        minH: Math.min(...chips.map((b) => Math.round(b.getBoundingClientRect().height))),
    };
}, [cardSel, chipSel]);
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 250)))));
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
const norm = (words) => words.map((w) => w.replace(/\s+/g, ' ').trim());

const homeServer = await createServer({ configFile: path.join(PWA_DIR, 'vite.config.ts'), root: PWA_DIR, server: { port: 0 }, logLevel: 'error' });
await homeServer.listen();
const homeOrigin = `http://localhost:${homeServer.httpServer.address().port}`;
const market = await startServer();
const browser = await chromium.launch();

async function openHome({ width, dark, textScale }) {
    const context = await browser.newContext({ viewport: { width, height: 1400 }, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
    await context.addInitScript(([mode]) => {
        try { localStorage.setItem('beanpool-theme-mode', mode); } catch { /* the default theme is still a theme */ }
    }, [dark ? 'dark' : 'light']);
    await context.route('**/api/**', (route) => {
        const url = new URL(route.request().url());
        const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
        if (url.pathname === '/api/home') return json(answer());
        if (url.pathname === '/api/community/info') return json({ profile: 'local', features: FEATURES, memberCount: 81 });
        if (url.pathname === '/api/node-admin/me') return json({ role: null });
        return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"Not Found"}' });
    });
    await context.route('**/socket.io/**', (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    page.on('pageerror', (e) => failures.push(`page error: ${e}`));
    await page.goto(`${homeOrigin}/e2e/home-pack-harness.html`, { waitUntil: 'load' });
    if (textScale !== 1) await page.addStyleTag({ content: TEXT_SCALE_CSS(textScale) });
    return { context, page };
}

const rows = [];
try {
    for (const textScale of [1, 1.3]) {
        for (const dark of [false, true]) {
            const label = `320-${textScale === 1 ? '1x' : '1.3x'}-${dark ? 'dark' : 'light'}`;

            // Home: What are you into?, opened from Tune (the member has stars, so the card waits for it).
            {
                const { context, page } = await openHome({ width: 320, dark, textScale });
                await page.waitForSelector('[data-testid="home-tune"]', { timeout: 60_000 });
                await page.getByTestId('home-tune').click();
                await page.waitForSelector('[data-testid="home-card-interests"]');
                await settle(page);
                check(!(await sideways(page)), `${label}: Home does not scroll sideways`);
                const m = await measureChips(page, '[data-testid="home-card-interests"]', '[data-testid^="home-interest-"]');
                check(!!m && m.words.length === 22, `${label}: Home draws the node's 22 chips (${m?.words.length})`);
                check(!!m && JSON.stringify(norm(m.words)) === JSON.stringify(WORDS), `${label}: in the picker's order with the short words (${m?.words.slice(0, 8).join(', ')}, ...)`);
                check(!!m && m.pressed === STARS.length, `${label}: the two stars show pressed (${m?.pressed})`);
                check(!!m && m.outside.length === 0 && m.cut.length === 0, `${label}: every chip whole inside the card${m?.outside.length || m?.cut.length ? ` (outside: ${m.outside}; cut: ${m.cut})` : ''}`);
                check(!!m && m.minH >= 44, `${label}: every chip at least 44 px tall (${m?.minH})`);
                rows.push(`Home ${label}: ${m?.rows} rows, ${m?.height} px`);
                await page.getByTestId('home-card-interests').screenshot({ path: path.join(OUT_DIR, `home-interests-${label}.png`) });
                await context.close();
            }

            // Market: ★ For You's panel, opened.
            {
                const { context, page } = await openMarket(browser, market.origin, {
                    width: 320, height: 1400, dark, textScale, storage: { bp_fav_categories: JSON.stringify(STARS) },
                    communityInfo: { profile: 'local', features: FEATURES },
                });
                await page.getByRole('button', { name: '★ For You' }).click();
                await page.getByText(/^Prioritizing:/).click();
                await page.waitForSelector('text=Customize Interests');
                await settle(page);
                check(!(await sideways(page)), `${label}: the Market does not scroll sideways`);
                await page.evaluate(() => {
                    const h = Array.from(document.querySelectorAll('h4')).find((e) => /Customize Interests/i.test(e.textContent));
                    h?.parentElement?.setAttribute('data-shot', 'for-you-panel');
                });
                // The heading's words end before ✕ HIDE starts (the button sits absolute in the panel's top right corner).
                const clear = await page.evaluate(() => {
                    const h = document.querySelector('[data-testid="for-you-panel-heading"]');
                    if (!h) return { right: Infinity, hide: 0 };
                    const hide = Array.from(h.parentElement.querySelectorAll('button')).find((b) => /HIDE/.test(b.textContent));
                    const range = document.createRange();
                    range.selectNodeContents(h);
                    const right = Math.max(...Array.from(range.getClientRects()).map((r) => r.right));
                    return { right: Math.round(right), hide: Math.round(hide.getBoundingClientRect().left) };
                });
                check(clear.right <= clear.hide, `${label}: the panel's heading ends before ✕ HIDE (${clear.right} <= ${clear.hide} px)`);
                const m = await measureChips(page, '[data-shot="for-you-panel"]', 'div.flex.flex-wrap > button');
                check(!!m && m.words.length === 22, `${label}: For You's panel draws the node's 22 chips (${m?.words.length})`);
                // The panel draws the emoji and the word in two spans with no space between: compared without spaces.
                const bare = (words) => words.map((w) => w.replace(/\s+/g, ''));
                check(!!m && JSON.stringify(bare(m.words)) === JSON.stringify(bare(WORDS)), `${label}: the same order and short words as Home's (${m?.words.slice(0, 4).join(', ')}, ...)`);
                check(!!m && m.outside.length === 0 && m.cut.length === 0, `${label}: every panel chip whole inside the panel${m?.outside.length || m?.cut.length ? ` (outside: ${m.outside}; cut: ${m.cut})` : ''}`);
                rows.push(`Market ${label}: ${m?.rows} rows, ${m?.height} px`);
                await page.locator('[data-shot="for-you-panel"]').screenshot({ path: path.join(OUT_DIR, `market-for-you-${label}.png`) });
                await context.close();
            }
        }
    }
} finally {
    await browser.close();
    await homeServer.close();
    await market.close();
}
console.log(`\n${rows.join('\n')}`);
if (failures.length) { console.error(`\n${failures.length} problem(s)`); process.exit(1); }
console.log(`\nShots in ${OUT_DIR}`);
