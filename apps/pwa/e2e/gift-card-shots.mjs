/* eslint-disable no-undef */
// (credit unlock FO4) Credit someone gave you, on the web, in a real browser: node apps/pwa/e2e/gift-card-shots.mjs [--out <dir>]
//
// The real HomePage and App's GiftMomentHost (e2e/gift-card-harness.tsx), every /api call answered here, nothing leaves the
// machine. Each state of scratch/fable-design/DESIGN-credit-unlock-offer-fable.md §2.5-§2.8 at 320 px wide with text at 130%
// and at 1280 px, light and dark: Home's full card, its band after Not now, the wide card, the ideas sheet, the spending sheet
// (GIFT_WAITING), the Need door with no gift (OFFER_FIRST), and the thank-you. Each is checked for no sideways scroll, nothing
// cut, every control at least 44 px and text contrast 4.5:1; the full card for the stop rule (§2.5): at 320 x 569 with text at
// 130%, the headline, the ask and the first idea are whole on the first screen. Not Now is kept on the account; a band's tap
// opens the card; an idea opens the composer with the photo line; Post my Offer opens the ideas.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const argAt = (flag) => { const i = process.argv.indexOf(flag); return i > 0 ? process.argv[i + 1] : null; };
const OUT_DIR = path.resolve(argAt('--out') ?? path.join(PWA_DIR, 'e2e', 'screenshots', 'gift-card'));
fs.mkdirSync(OUT_DIR, { recursive: true });
setTimeout(() => { console.error('\nStopped after 300 s, not finished.'); process.exit(2); }, 300_000).unref();

const failures = [];
const check = (ok, what) => { if (ok) console.log(`  ok ${what}`); else { failures.push(what); console.error(`  x ${what}`); } };

const NOW = Date.now();
const ago = (days) => new Date(NOW - days * 86_400_000).toISOString();
const GIVER = { key: 'b'.repeat(64), name: 'Marty' };
const WAITING = { state: 'waiting', amount_c: 10000, from: [GIVER], community: false, latestAt: ago(2) };
// A newcomer three days in, given credit on arrival (the design's case): Home's own week-old cards ("Use the phone app") are
// not due yet, so the card is first on Home, as §2.5 measures it.
const answer = ({ gift = WAITING, dismissed = {} } = {}) => ({
    generatedAt: new Date(NOW).toISOString(), profile: 'local',
    features: { beans: true, escrow: true, enterprises: true, invites: true, decisions: true, guestListingsOnly: false },
    me: { joinedAt: ago(3), isKeeper: false, probation: null, interests: [], area: null, firstOffer: false, standing: 'member', tour: { v: 1, state: 'skipped', at: ago(3) }, gift },
    layout: { v: 2, cards: [{ id: 'steps', type: 'steps' }, { id: 'market', type: 'market' }], dismissed, updatedAt: ago(1) },
    cards: {
        steps: { joinedAt: ago(3), firstOffer: false, firstPost: false, photo: false, interests: false, invited: false, area: false, knocked: null },
        market: { items: [{ id: 'p0', type: 'offer', title: 'Pottery lessons', category: 'arts', price_c: 1000, photoUrl: null }], total14d: 1, more: false },
        community: { name: 'Riverside', members: 63, tradesThisMonth: 23 },
    },
});
const REFUSED = { code: 'GIFT_WAITING', gift: { held_c: 10000, open: false, from: [{ pubkey: GIVER.key, name: 'Marty' }], people: 1, community: false } };
const OPENED = { giftOpened: { amount_c: 10000, from: [GIVER], community: false }, post: { id: 'post-lemons' } };

const server = await createServer({ configFile: path.join(PWA_DIR, 'vite.config.ts'), root: PWA_DIR, server: { port: 0 }, logLevel: 'error' });
await server.listen();
const base = `http://localhost:${server.httpServer.address().port}/e2e/gift-card-harness.html`;
const browser = await chromium.launch();

async function open({ width, height = 900, dark, textScale, home = answer() }) {
    const context = await browser.newContext({ viewport: { width, height }, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
    await context.addInitScript(([mode]) => {
        try { localStorage.setItem('beanpool-theme-mode', mode); } catch { /* the default theme is still a theme */ }
    }, [dark ? 'dark' : 'light']);
    const saved = [];
    await context.route('**/api/**', (route) => {
        const url = new URL(route.request().url());
        const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
        if (url.pathname === '/api/pricing-guide') return json(500, { error: 'no guide' });
        if (url.pathname === '/api/members/preferences' && route.request().method() === 'POST') {
            saved.push(route.request().postDataJSON());
            return json(200, { ok: true });
        }
        if (url.pathname.startsWith('/api/members')) return json(200, { members: [], cards: [] });
        if (url.pathname !== '/api/home') return json(404, { error: 'Not Found' });
        return route.fulfill({ status: 200, contentType: 'application/json', headers: { ETag: `W/"gift-${saved.length}"` }, body: JSON.stringify(home) }).catch(() => {});
    });
    await context.route('**/socket.io/**', (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    page.on('pageerror', (e) => failures.push(`page error: ${e}`));
    await page.goto(base, { waitUntil: 'load' });
    if (textScale !== 1) await page.addStyleTag({ content: `html { font-size: ${textScale * 100}% !important; }` });
    await page.waitForSelector('[data-testid="home-gift-card"]', { timeout: 60_000 });
    await settle(page);
    return { context, page, saved };
}
const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 200)))));

/** What cannot be seen from a label, inside `selector`: the sideways scroll, anything past the window, a control under 44 px, text under 4.5:1. */
const measure = (page, selector) => page.evaluate((sel) => {
    const out = [];
    const W = innerWidth;
    const rgb = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s); if (!m) return null; const p = m[1].split(',').map(parseFloat); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const over = (t, u) => ({ r: t.r * t.a + u.r * (1 - t.a), g: t.g * t.a + u.g * (1 - t.a), b: t.b * t.a + u.b * (1 - t.a), a: 1 });
    const backdrop = (el) => {
        const layers = [];
        for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 0.999) break; } }
        let bg = { r: 255, g: 255, b: 255, a: 1 };
        for (const l of layers.reverse()) bg = over(l, bg);
        return bg;
    };
    if (document.scrollingElement.scrollWidth > W) out.push(`the page scrolls sideways (${document.scrollingElement.scrollWidth}px)`);
    const box = document.querySelector(sel);
    if (!box) return [`no ${sel}`];
    const b = box.getBoundingClientRect();
    if (b.left < -0.5 || b.right > W + 0.5) out.push(`${sel} runs past the window (${Math.round(b.left)}–${Math.round(b.right)})`);
    if (box.scrollWidth > box.clientWidth + 1) out.push(`${sel} scrolls sideways (${box.scrollWidth} > ${box.clientWidth})`);
    for (const el of box.querySelectorAll('button')) {
        const r = el.getBoundingClientRect();
        if (r.height < 43.5) out.push(`the control "${el.textContent.trim().slice(0, 30)}" is ${Math.round(r.height)} px tall`);
    }
    for (const el of box.querySelectorAll('*')) {
        if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const what = el.textContent.trim().slice(0, 40);
        if (r.right > b.right + 0.5 || r.left < b.left - 0.5) out.push(`"${what}" runs past ${sel} (${Math.round(r.left)}–${Math.round(r.right)})`);
        const cs = getComputedStyle(el);
        const fg = rgb(cs.color);
        if (!fg || /^\p{Extended_Pictographic}/u.test(what)) continue;
        const bg = backdrop(el);
        const [a, c] = [lum(over(fg, bg)), lum(bg)].sort((x, y) => y - x);
        const ratio = (a + 0.05) / (c + 0.05);
        if (ratio < 4.5) out.push(`"${what}" has contrast ${ratio.toFixed(2)}:1 (${cs.color} on rgb(${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)}))`);
    }
    return out;
}, selector);

const shoot = async (page, name) => page.screenshot({ path: path.join(OUT_DIR, `${name}.png`) });
const verdict = async (page, selector, label) => {
    const found = await measure(page, selector);
    check(found.length === 0, `${label}: nothing past the window or cut, every control 44 px, contrast 4.5:1${found.length ? ` (${found.join('; ')})` : ''}`);
};

try {
    for (const [width, textScale, size] of [[320, 1.3, '320-x1.3'], [1280, 1, '1280']]) {
        for (const dark of [false, true]) {
            const label = `${size}-${dark ? 'dark' : 'light'}`;
            // Home's card: narrow (three rows, More ideas) or wide (Marty's sentence, five chips and Something else).
            {
                const { context, page } = await open({ width, dark, textScale });
                const card = page.getByTestId('home-gift-card');
                check((await card.getAttribute('data-shape')) === 'card', `${label}: the full card`);
                check((await page.getByTestId('home-gift-headline').textContent()) === 'Marty gave you 100 Beans of credit', `${label}: the giver's name in the headline`);
                check(!(await page.getByText('Post your first Offer').count()), `${label}: First steps does not ask for the first Offer as well`);
                if (width === 1280) {
                    check((await card.getAttribute('data-wide')) === 'true', `${label}: the wide card`);
                    check((await page.locator('button[data-testid^="home-gift-idea-"]').count()) === 5 && (await page.getByTestId('home-gift-other').count()) === 1, `${label}: all five ideas and Something else`);
                    check((await page.getByTestId('home-gift-ask-giver').textContent()) === 'Not sure? Ask Marty ›', `${label}: Not sure? Ask Marty`);
                    // A whole row of Home's grid, as the welcome's row is (the mockup's web card), never one cell of three.
                    const row = await page.evaluate(() => {
                        const c = document.querySelector('[data-testid="home-gift-card"]')?.getBoundingClientRect();
                        const m = document.querySelector('[data-testid="home-card-market"]')?.getBoundingClientRect();
                        return { card: c?.width ?? 0, cell: m?.width ?? 0 };
                    });
                    check(row.cell > 0 && row.card > row.cell * 2, `${label}: the card takes the grid's whole row (${Math.round(row.card)} px; a cell is ${Math.round(row.cell)} px)`);
                } else {
                    check((await page.locator('button[data-testid^="home-gift-idea-"]').count()) === 3, `${label}: three ideas`);
                }
                await card.scrollIntoViewIfNeeded();
                await verdict(page, '[data-testid="home-gift-card"]', `${label} card`);
                await shoot(page, `home-card-${label}`);
                // More ideas (narrow) opens the ideas sheet over Home.
                if (width === 320) {
                    await page.getByTestId('home-gift-more-ideas').click();
                    await page.getByTestId('gift-ideas-sheet').waitFor();
                    await settle(page);
                    check((await page.locator('button[data-testid^="gift-idea-"]').count()) === 6, `${label}: the ideas sheet, five ideas and Something else`);
                    await verdict(page, '[data-testid="gift-ideas-sheet"]', `${label} ideas sheet`);
                    await shoot(page, `ideas-sheet-${label}`);
                    await page.keyboard.press('Escape');
                    await page.getByTestId('gift-ideas-sheet').waitFor({ state: 'detached' });
                }
                await context.close();
            }
            // After Not now: the band.
            {
                const { context, page } = await open({ width, dark, textScale, home: answer({ dismissed: { 'gift-not-now': ago(1) } }) });
                check((await page.getByTestId('home-gift-card').getAttribute('data-shape')) === 'band', `${label}: after Not now, one line`);
                await verdict(page, '[data-testid="home-gift-card"]', `${label} band`);
                await shoot(page, `home-band-${label}`);
                await context.close();
            }
            // The moment of spending, the Need door with no gift, and the thank-you, over Home.
            {
                const { context, page } = await open({ width, dark, textScale });
                await page.evaluate((r) => window.__refused(r), REFUSED);
                await page.getByTestId('gift-spend-sheet').waitFor();
                await settle(page);
                check((await page.getByRole('dialog', { name: 'Your 100 Beans from Marty are waiting' }).count()) === 1, `${label}: the spending sheet, from the node's answer`);
                await verdict(page, '[data-testid="gift-spend-sheet"]', `${label} spending sheet`);
                await shoot(page, `spend-sheet-${label}`);
                await page.getByTestId('gift-spend-not-now').click();
                await page.evaluate(() => window.__refused({ code: 'OFFER_FIRST' }));
                await page.getByTestId('gift-spend-sheet').waitFor();
                await settle(page);
                await verdict(page, '[data-testid="gift-spend-sheet"]', `${label} Need door sheet`);
                await shoot(page, `need-door-sheet-${label}`);
                await page.getByTestId('gift-spend-not-now').click();
                await page.evaluate((a) => window.__posted(a), OPENED);
                await page.getByTestId('gift-thanks-sheet').waitFor();
                await settle(page);
                check((await page.getByRole('dialog', { name: 'Thank you, Sam' }).count()) === 1, `${label}: the thank-you after the Post that opened it`);
                await verdict(page, '[data-testid="gift-thanks-sheet"]', `${label} thank-you`);
                await shoot(page, `thanks-sheet-${label}`);
                await context.close();
            }
        }
    }

    // The stop rule (§2.5): a 320 x 569 window, text at 130%, the card first on Home: the headline, the ask and the first idea
    // are whole on the first screen. The app's own header and tab bar stand above and below Home there (56 + 64 px).
    {
        const { context, page } = await open({ width: 320, height: 569, dark: false, textScale: 1.3 });
        const at = await page.evaluate(() => {
            const r = (s) => document.querySelector(s)?.getBoundingClientRect();
            return { headline: r('[data-testid="home-gift-headline"]'), ask: r('[data-testid="home-gift-ask"]'), idea: r('button[data-testid^="home-gift-idea-"]'), card: r('[data-testid="home-gift-card"]') };
        });
        const room = 569 - 56 - 64;
        const bottom = Math.round(at.idea.bottom);
        console.log(`  stop rule: card top ${Math.round(at.card.top)} px, ask ends ${Math.round(at.ask.bottom)} px, first idea ends ${bottom} px (room ${room} px under the app's header)`);
        check(bottom <= room, `320 x 569 at 130%: the headline, the ask and the first idea are whole on the first screen (${bottom} <= ${room})`);
        await shoot(page, 'stop-rule-320x569-x1.3');
        await context.close();
    }

    // What the taps do: Not now is kept on the account, the band opens the card, an idea opens the composer, Post my Offer the ideas.
    {
        const { context, page, saved } = await open({ width: 320, dark: false, textScale: 1.3 });
        await page.getByTestId('home-gift-not-now').click();
        await settle(page);
        const layout = saved.at(-1)?.preferences?.['home.layout'];
        check(!!layout && typeof layout.dismissed?.['gift-not-now'] === 'string', 'Not now is kept on the account (the layout\'s dismissed gift-not-now)');
        check((await page.getByTestId('home-gift-card').getAttribute('data-shape')) === 'band', 'Not now folds the card to its line');
        await page.getByTestId('home-gift-band').click();
        check((await page.getByTestId('home-gift-card').getAttribute('data-shape')) === 'card', 'the band opens the card again');
        await page.getByTestId('home-gift-idea-transport.0').or(page.locator('button[data-testid^="home-gift-idea-"]').first()).first().click();
        const given = await page.evaluate(() => window.__composer);
        check(given.length === 1 && given[0].type === 'offer' && given[0].title === 'A lift into town' && given[0].shop === false
            && given[0].photoHint === 'Add one photo: you, your garden, your tools, anything that shows it.', 'an idea opens the composer filled in, with the photo line');
        await page.evaluate((r) => window.__refused(r), REFUSED);
        await page.getByTestId('gift-spend-post').click();
        await page.getByTestId('gift-ideas-sheet').waitFor();
        check(true, 'Post my Offer opens the ideas');
        await context.close();
    }
} finally {
    await browser.close();
    await server.close();
}
if (failures.length) { console.error(`\n${failures.length} problem(s)`); process.exit(1); }
console.log(`\nShots in ${OUT_DIR}`);
