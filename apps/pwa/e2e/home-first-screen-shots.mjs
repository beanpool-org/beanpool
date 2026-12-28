/* eslint-disable no-undef */
// The web Home's first screen at the floor (small-screens design, slice SM7), in a real browser:
//   node apps/pwa/e2e/home-first-screen-shots.mjs [--out <dir>]
//
// The real HomePage (e2e/home-pack-harness.tsx), every /api call answered here, nothing leaves the machine. At 320 x 545 with
// text at 1.3x, and at 1280 px, in Light, Classic and Dark. The harness draws Home alone, so the app's header (64 px) and tab
// bar (78 px) are taken off the 545: what is under 403 px of Home is on the first screen. It prints the numbers and exits 1
// where one is missed: the phone-app banner on one line, a card of the member's own on the first screen, the interests card
// under 340 px, no sideways scroll, every control at least 44 px.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const argAt = (flag) => { const i = process.argv.indexOf(flag); return i > 0 ? process.argv[i + 1] : null; };
const OUT_DIR = path.resolve(argAt('--out') ?? path.join(PWA_DIR, 'e2e', 'screenshots', 'home-first-screen'));
fs.mkdirSync(OUT_DIR, { recursive: true });
setTimeout(() => { console.error('\nStopped after 240 s, not finished.'); process.exit(2); }, 240_000).unref();

/** 545 px, less the app's header and its tab bar. */
const FIRST_SCREEN = 545 - 64 - 78;
const failures = [];
const check = (ok, what) => { if (ok) console.log(`  ok ${what}`); else { failures.push(what); console.error(`  x ${what}`); } };

const NOW = Date.now();
const H = 3_600_000;
const ago = (h) => new Date(NOW - h * H).toISOString();
const IDS = ['food', 'garden', 'music', 'sport', 'arts', 'clothing', 'fun', 'culture', 'animals', 'health', 'care', 'education', 'tools', 'labour', 'services', 'goods', 'housing', 'transport', 'tech', 'energy', 'mindset', 'general'];
const answer = () => ({
    generatedAt: new Date(NOW).toISOString(), profile: 'local',
    features: { beans: true, escrow: true, enterprises: true, invites: true, decisions: true, guestListingsOnly: false, interestIds: IDS },
    me: { joinedAt: ago(10 * 24), isKeeper: false, probation: null, interests: [], area: null, firstOffer: true, standing: 'member', tour: { v: 1, state: 'skipped', at: '2026-10-01T00:00:00.000Z' } },
    layout: { v: 2, cards: ['steps', 'interests', 'asked'].map((t) => ({ id: t, type: t })), dismissed: {}, updatedAt: null },
    cards: {
        steps: { joinedAt: ago(10 * 24), firstOffer: true, firstNeed: false, firstPost: true, photo: true, interests: false, invited: false, area: false, knocked: null },
        asked: { items: [
            { id: 'n1', by: 'Vic', title: 'Help moving a bookcase', category: 'labour', price_c: 1000, createdAt: ago(48), photoUrl: null },
            { id: 'n2', by: 'Uma', title: 'Help moving a bookcase', category: 'labour', price_c: 1000, createdAt: ago(50), photoUrl: null },
            { id: 'n3', by: 'Kit', title: 'A very old ask', category: 'tools', price_c: 0, createdAt: ago(150 * 24), photoUrl: null },
        ] },
        community: { name: 'Riverside', members: 81, tradesThisMonth: 23 },
    },
});

const server = await createServer({ configFile: path.join(PWA_DIR, 'vite.config.ts'), root: PWA_DIR, server: { port: 0 }, logLevel: 'error' });
await server.listen();
const base = `http://localhost:${server.httpServer.address().port}/e2e/home-pack-harness.html`;
const browser = await chromium.launch();

async function open({ width, height, look, textScale }) {
    const context = await browser.newContext({ viewport: { width, height }, colorScheme: look === 'light' ? 'light' : 'dark', reducedMotion: 'reduce' });
    await context.addInitScript(([mode]) => {
        try { localStorage.setItem('beanpool-theme-mode', mode); } catch { /* the default theme is still a theme */ }
    }, [look]);
    await context.route('**/api/**', (route) => {
        const url = new URL(route.request().url());
        if (url.pathname !== '/api/home') return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"Not Found"}' });
        return route.fulfill({ status: 200, contentType: 'application/json', headers: { ETag: 'W/"first-1"' }, body: JSON.stringify(answer()) }).catch(() => {});
    });
    await context.route('**/socket.io/**', (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    page.on('pageerror', (e) => failures.push(`page error: ${e}`));
    await page.goto(base, { waitUntil: 'load' });
    if (textScale !== 1) await page.addStyleTag({ content: `html { font-size: ${textScale * 100}% !important; }` });
    await page.waitForSelector('[data-testid="home-card-interests"]', { timeout: 60_000 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300)))));
    return { context, page };
}

const measure = (page) => page.evaluate(() => {
    const box = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { top: Math.round(r.top + window.scrollY), h: Math.round(r.height) }; };
    const small = Array.from(document.querySelectorAll('[data-testid="home-page"] button, [data-testid="home-page"] a[href]'))
        .filter((e) => e.closest('[data-testid="home-phone-banner"], [data-testid="home-card-interests"], [data-testid="home-card-steps"]'))
        .map((e) => { const r = e.getBoundingClientRect(); return { text: (e.getAttribute('aria-label') || e.textContent).trim(), h: r.height, w: r.width }; })
        .filter((r) => r.h > 0 && (r.h < 43.5 || r.w < 43.5));
    return {
        banner: box('[data-testid="home-phone-banner"]') ?? box('[data-testid="use-phone-app-card"]'),
        steps: box('[data-testid="home-card-steps"]'),
        interests: box('[data-testid="home-card-interests"]'),
        asked: box('[data-testid="home-card-asked"]'),
        chips: document.querySelectorAll('[data-testid^="home-interest-"]:not([data-testid="home-interest-more"]):not([data-testid="home-interests-note"]):not([data-testid="home-interests-done"])').length,
        askedRows: document.querySelectorAll('[data-testid="home-asked-item"]').length,
        sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        small,
    };
});

try {
    for (const [width, height, textScale, size] of [[320, 545, 1.3, '320'], [1280, 900, 1, 'desktop']]) {
        for (const look of ['light', 'classic', 'dark']) {
            const label = `${size}-${look}`;
            const { context, page } = await open({ width, height, look, textScale });
            const m = await measure(page);
            console.log(`\n${label}: ${JSON.stringify({ ...m, small: m.small.length })}`);
            await page.screenshot({ path: path.join(OUT_DIR, `first-${label}.png`) });
            await page.screenshot({ path: path.join(OUT_DIR, `full-${label}.png`), fullPage: true });
            check(!m.sideways, `${label}: Home does not scroll sideways`);
            check(!m.small.length, `${label}: every control of the banner, the steps and the chips is at least 44 px (${m.small.map((s) => s.text).join('; ')})`);
            if (size === '320') {
                check(!!m.banner && m.banner.h <= 66, `${label}: the phone-app banner is one line (${m.banner?.h} px)`);
                check(!!m.steps && m.steps.top < FIRST_SCREEN - 44, `${label}: a card of the member's own starts on the first screen (First steps at ${m.steps?.top} px of ${FIRST_SCREEN})`);
                check(!!m.interests && m.interests.h < 340, `${label}: the interests card is under 340 px (${m.interests?.h})`);
            }
            // More opens the other chips in place, and the banner's line opens the whole card.
            await page.getByTestId('home-interest-more').click();
            check((await measure(page)).chips === IDS.length, `${label}: More opens all ${IDS.length} chips`);
            const spilt = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="home-card-interests"] button[data-testid^="home-interest-"]'))
                .filter((b) => Array.from(b.children).some((c) => c.getBoundingClientRect().left < b.getBoundingClientRect().left - 0.5 || c.getBoundingClientRect().right > b.getBoundingClientRect().right + 0.5))
                .map((b) => b.textContent.trim()));
            check(!spilt.length, `${label}: no chip's word spills out of it (${spilt.join(', ')})`);
            // A single word on two lines has been broken in the middle of it.
            const broken = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="home-card-interests"] button[data-testid^="home-interest-"] > span:last-child'))
                .filter((s) => !/[\s-]/.test(s.textContent.trim()) && s.getClientRects().length && s.getBoundingClientRect().height > parseFloat(getComputedStyle(s).fontSize) * 1.8)
                .map((s) => s.textContent.trim()));
            check(!broken.length, `${label}: no word is broken in the middle (${broken.join(', ')})`);
            await page.getByTestId('home-card-interests').screenshot({ path: path.join(OUT_DIR, `more-${label}.png`) });
            await page.getByTestId('home-phone-banner-open').click();
            await page.getByTestId('home-phone-sheet').waitFor();
            const sheet = await page.evaluate(() => {
                const d = document.querySelector('[data-testid="home-phone-sheet"]');
                return { sideways: d.scrollWidth > d.clientWidth + 1, badges: d.querySelectorAll('[data-testid="store-badges"] img').length };
            });
            check(sheet.badges === 2 && !sheet.sideways, `${label}: the sheet shows both store badges and does not scroll sideways`);
            await page.waitForFunction(() => Array.from(document.querySelectorAll('[data-testid="home-phone-sheet"] img')).every((i) => i.complete && i.naturalWidth > 0));
            await page.screenshot({ path: path.join(OUT_DIR, `sheet-${label}.png`) });
            await context.close();
        }
    }
} finally {
    await browser.close();
    await server.close();
}
if (failures.length) { console.error(`\n${failures.length} problem(s)`); process.exit(1); }
console.log(`\nShots in ${OUT_DIR}`);
