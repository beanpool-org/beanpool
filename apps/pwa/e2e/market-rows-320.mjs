/* eslint-disable no-undef */
/**
 * The web Market's first screen on a small phone (DESIGN-market-small-screens-2612-fable.md §3.2's eight stop conditions, slice
 * SM1), in headless Chromium: the real page under the real header, Classic and Light, in English, German and Malayalam.
 *   1. the feed (its first label or card) starts at or above 240 px at 320 x 545 with 1.3x text;
 *   2. one whole card sits above the bottom bar, and none of its words or pictures are under the add button. Held at normal
 *      text; at 1.3x the list card itself is about 212 px tall, and the three-line card (slice SM3) is what makes it fit, so
 *      there it is printed as waiting, and SM3 takes CARD_WAITS away;
 *   3. search is 120 px wide or more and its word is whole;
 *   4. the kinds and the filters are one line each, and a "›" shows where something is cut;
 *   5. no control on the first screen, in More or in the category panel is under 44 x 44 px;
 *   6. the page never scrolls sideways;
 *   7. the last card scrolls clear of the add button;
 *   8. the feed starts at or above 240 px at 360 x 780 with normal text.
 * Then: the category panel ends above the bottom bar, opened with the page part-way down too, and a listing opened under it closes with
 * Escape; the add button is back once the bell's list has been scrolled and closed; More's last button is on the screen, above
 * everything. And on Home and the Pulse the same round add button sits above the bottom bar, and wherever the page is scrolled it is
 * never over a control.
 *
 * Run from the repo root: node apps/pwa/e2e/market-rows-320.mjs [--shots <dir>]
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
setTimeout(() => { console.error('\nStopped after 240 s, not finished.'); process.exit(2); }, 240_000).unref();

const FEED_AT_MOST = 240;
/** Slice SM3 (the three-line list card at the floor) takes this away: condition 2 then holds at 1.3x text too. */
const CARD_WAITS = (scale) => scale > 1;
const NO_ANSWER = { status: 404, json: { error: 'Not Found' } };
const DAY = 86_400_000;
// Listings only, none from today (the "fresh today" line has its own say on the day it shows), each with its photo.
const listing = (i, over) => ({
    id: `r-${i}`, type: 'offer', category: 'tools', price_c: 1000, priceType: 'fixed', status: 'active', active: true, repeatable: false,
    authorPublicKey: `member-${i}`, authorCallsign: ['Vic', 'Uma', 'Damo (The IT guy)'][i % 3], authorEnergyCycled: 4000,
    title: ['Help moving a bookcase', 'An hour in the garden', 'Lemons from my tree'][i % 3], description: 'Up the front stairs.',
    photos: ['/assets/header-bg.png'], createdAt: new Date(Date.now() - (20 + i) * DAY).toISOString(), ...over,
});
const POSTS = Array.from({ length: 9 }, (_, i) => listing(i, i % 3 === 0 ? { type: 'need' } : {}));

/** Enough to scroll the bell's list. */
const NOTICES = Array.from({ length: 14 }, (_, i) => ({ id: `n${i}`, kind: 'community.notice', title: `Notice ${i}`, body: 'The hall is open on Saturday.', data: {}, sentAt: Math.floor(Date.now() / 1000) - i * 600, seenAt: null }));

const HOME = {
    generatedAt: new Date().toISOString(), profile: 'local',
    features: { beans: true, escrow: true, enterprises: true, invites: true, decisions: true, guestListingsOnly: false },
    me: { joinedAt: '2026-01-01T00:00:00.000Z', isKeeper: false, probation: null, interests: ['arts'], area: null, firstOffer: false, standing: 'member', tour: { v: 1, state: 'skipped', at: '2026-10-01T00:00:00.000Z' } },
    layout: { v: 2, cards: ['events', 'market', 'groups', 'beans'].map((t) => ({ id: t, type: t })), dismissed: {}, updatedAt: null },
    cards: {
        events: { items: [1, 2].map((i) => ({ id: `e${i}`, title: 'Seed swap', startsAt: new Date(Date.now() + i * DAY).toISOString(), endsAt: null, place: 'Town Hall', rsvp: null })), radiusKm: null },
        market: { items: ['Pottery lessons', 'Sourdough', 'Borrow a drill'].map((title, i) => ({ id: `p${i}`, type: i === 2 ? 'need' : 'offer', title, category: 'food', price_c: 1000, photoUrl: null })), total14d: 3, more: false },
        groups: { items: [{ id: 'g1', kind: 'group', name: 'Garden group', unread: 2, muted: false }], total: 1 },
        beans: { balance_c: 123456, room_c: 20000, tier: 'Resident', activated: true, frozen: false },
        community: { name: 'Hilltop', members: 81, tradesThisMonth: 23 },
    },
};

const server = await createServer({ configFile: false, root: PWA_DIR, logLevel: 'error', esbuild: { jsx: 'automatic' }, define: { __APP_VERSION__: JSON.stringify('harness'), 'process.env': '{}' }, server: { port: 0, open: false } });
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await chromium.launch();
let failed = 0;
const need = (ok, at, words) => { if (!ok) { failed++; console.error(`  ✗ ${at}: ${words}`); } };

async function open({ lang, dark, width, height, scale, page: which = 'market' }) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
    // The text size is there before the page draws, so nothing here depends on a resize.
    await context.addInitScript((mode) => { try { localStorage.setItem('beanpool-theme-mode', mode); } catch { /* the default look then */ } }, dark ? 'dark' : 'light');
    if (scale !== 1) await context.addInitScript(textSizeFromTheStart, TEXT_SCALE_CSS(scale));
    await context.route('**/api/**', (route) => {
        const url = new URL(route.request().url());
        const body = url.pathname === '/api/groups' ? [{ id: 'g-1', name: 'Gardeners', viewerStatus: 'active' }] : url.pathname === '/api/home' ? HOME : url.pathname === '/api/notices/push' ? { notices: NOTICES } : mockResponse(url.pathname, url.search, POSTS);
        return route.fulfill(body === undefined ? NO_ANSWER : { json: body });
    });
    await context.route('**/ws**', (route) => route.abort());
    const page = await context.newPage();
    page.on('pageerror', (e) => { failed++; console.error(`  ✗ the page threw: ${e.message}`); });
    await page.goto(`${origin}/e2e/market-rows-harness.html?lang=${lang}&page=${which}`);
    await page.waitForSelector({ market: '[data-whole-card]', home: '[data-testid="home-card-community"]', pulse: '[data-testid="pulse-add"]' }[which], { timeout: 10_000, state: 'attached' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);
    return page;
}

/** Everything the conditions ask about, read in the page. */
const read = (page) => page.evaluate(() => {
    const box = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
    const q = (s) => document.querySelector(s);
    const cards = [...document.querySelectorAll('[data-whole-card]')];
    const bar = box(q('#bottom-bar')).top;
    const add = q('[data-testid="market-add-post"]');
    // The feed starts at the first label over the cards, or the first card.
    const label = [...document.querySelectorAll('span')].find((s) => s.className.includes?.('tracking-widest') && s.getBoundingClientRect().height > 0);
    const input = q('input');
    const style = getComputedStyle(input);
    const pen = document.createElement('canvas').getContext('2d');
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const oneLine = (row) => {
        const kids = [...row.querySelectorAll('button')].map((b) => box(b));
        return new Set(kids.map((b) => Math.round((b.top + b.bottom) / 2))).size === 1;
    };
    const row = (id) => { const el = q(`[data-testid="${id}"]`); return { oneLine: oneLine(el), cut: el.scrollWidth - el.clientWidth > 4, hint: !!q(`[data-testid="${id}-more"]`) }; };
    // The words and pictures of the first card that sit under the add button.
    const under = [];
    if (add && cards[0]) {
        const a = box(add);
        const hits = (r) => r.width > 0 && r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top;
        const walk = document.createTreeWalker(cards[0], NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) { const r = document.createRange(); r.selectNodeContents(n); if (n.data.trim() && [...r.getClientRects()].some(hits)) under.push(n.data.trim()); }
        for (const img of cards[0].querySelectorAll('img')) if (hits(img.getBoundingClientRect())) under.push(img.src.split('/').pop());
    }
    const main = q('main');
    const small = [...main.querySelectorAll('button, input, a[href], [role="switch"]')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.height > 0 && r.top < bar && (r.width < 43.5 || r.height < 43.5) && !el.closest('[data-whole-card]');
    }).map((el) => `${el.getAttribute('aria-label') || el.textContent.trim()} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`);
    return {
        header: box(q('header')).bottom, feed: Math.min(label ? box(label).top : Infinity, box(cards[0]).top), card: box(cards[0]), bar, under,
        add: add ? box(add) : null, search: box(input).width, searchRoom: input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), searchWord: pen.measureText(input.placeholder).width,
        kinds: row('feed-type-filter'), filters: row('market-filter-chips'), small, sideways: Math.max(document.documentElement.scrollWidth - innerWidth, main.scrollWidth - main.clientWidth),
    };
});
const shoot = (page, name) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, `${name}.png`) }) : null);

/** Tap targets of an open panel or sheet that are too small, or end past `limit`. */
const inside = (page, selector) => page.evaluate((s) => {
    const el = document.querySelector(s);
    const r = el.getBoundingClientRect();
    return { bottom: r.bottom, scrolls: el.scrollHeight > el.clientHeight, small: [...el.querySelectorAll('button')].filter((b) => { const k = b.getBoundingClientRect(); return k.width < 43.5 || k.height < 43.5; }).map((b) => b.textContent.trim()) };
}, selector);

async function run({ lang, dark, width, height, scale }) {
    const name = `${lang}-${dark ? 'classic' : 'light'}-${width}x${height}-${scale}`;
    const page = await open({ lang, dark, width, height, scale });
    const m = await read(page);
    console.log(`  ${name}: header ends ${Math.round(m.header)}, feed ${Math.round(m.feed)}, first card ${Math.round(m.card.top)} to ${Math.round(m.card.bottom)}, bar ${Math.round(m.bar)}, search ${Math.round(m.search)} px, add button ${m.add ? `${Math.round(m.add.width)}x${Math.round(m.add.height)} at ${Math.round(m.add.top)}` : 'none'}`);
    need(m.feed <= FEED_AT_MOST, name, `the feed starts at ${Math.round(m.feed)} px, not ${FEED_AT_MOST} or above`);
    const card = [
        m.card.bottom > m.bar && `the first card ends at ${Math.round(m.card.bottom)} px, under the bottom bar (${Math.round(m.bar)})`,
        m.under.length > 0 && `under the add button: ${m.under.join(', ')}`,
    ].filter(Boolean).join('; ');
    if (card && CARD_WAITS(scale)) console.log(`    waits for SM3's card: ${card}`);
    else need(!card, name, card);
    need(m.search >= 120, name, `search is ${Math.round(m.search)} px wide`);
    need(m.searchWord <= m.searchRoom + 0.5, name, `the search word needs ${Math.round(m.searchWord)} px and has ${Math.round(m.searchRoom)}`);
    for (const [row, r] of [['the kinds', m.kinds], ['the filters', m.filters]]) {
        need(r.oneLine, name, `${row} are not one line`);
        need(r.cut === r.hint, name, `${row}: ${r.cut ? 'cut with no ›' : 'a › with nothing cut'}`);
    }
    need(m.small.length === 0, name, `under 44 px: ${m.small.join(', ')}`);
    need(m.sideways <= 0, name, `the page scrolls sideways by ${m.sideways} px`);
    await shoot(page, `market-${name}`);

    // 7: at the end of the list the last card is above the add button.
    const end = await page.evaluate(async () => {
        const main = document.querySelector('main');
        main.scrollTop = main.scrollHeight;
        await new Promise((r) => setTimeout(r, 80));
        const cards = document.querySelectorAll('[data-whole-card]');
        const out = { last: cards[cards.length - 1].getBoundingClientRect().bottom, add: document.querySelector('[data-testid="market-add-post"]').getBoundingClientRect().top };
        main.scrollTop = 0;
        await new Promise((r) => setTimeout(r, 80));
        return out;
    });
    need(end.last <= end.add, name, `the last card ends at ${Math.round(end.last)} px, the add button starts at ${Math.round(end.add)}`);

    await page.click('[data-testid="market-category-chip"]');
    const panel = await inside(page, '[data-testid="market-category-panel"]');
    need(panel.bottom <= m.bar, name, `the category panel ends at ${Math.round(panel.bottom)} px, under the bottom bar`);
    need(panel.small.length === 0, name, `category tiles under 44 px: ${panel.small.join(', ')}`);
    await shoot(page, `category-${name}`);
    await page.keyboard.press('Escape');

    await page.evaluate(() => { document.querySelector('[data-testid="market-more-chip"]').click(); });
    await page.waitForSelector('[data-testid="market-more-sheet"]');
    const sheet = await inside(page, '[data-testid="market-more-sheet"]');
    need(sheet.small.length === 0, name, `in More, under 44 px: ${sheet.small.join(', ')}`);
    const done = await page.evaluate(() => {
        const b = document.querySelector('[data-testid="market-more-done"]');
        b.scrollIntoView({ block: 'nearest' });
        const r = b.getBoundingClientRect();
        return b.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2));
    });
    need(done, name, 'More\'s Done is under something');
    await shoot(page, `more-${name}`);
    await page.context().close();
}

/** What the deciding review of #3504 found in the browser: the panel opened part-way down, Escape under it, and the bell over the +. */
async function afterwards({ lang, width, height, scale }) {
    const name = `${lang}-${width}x${height}-${scale}`;
    let page = await open({ lang, dark: true, width, height, scale });
    const bar = await page.evaluate(() => document.querySelector('#bottom-bar').getBoundingClientRect().top);
    const scrollTo = (top) => page.evaluate(async (y) => { document.querySelector('main').scrollTop = y; await new Promise((r) => setTimeout(r, 120)); return document.querySelector('main').scrollTop; }, top);

    const down = await scrollTo(90);
    need(down === 90, name, `the page scrolled ${down} px, not 90: nothing is checked below`);
    await page.evaluate(() => document.querySelector('[data-testid="market-category-chip"]').click());
    await page.waitForSelector('[data-testid="market-category-panel"]');
    await scrollTo(0);
    const panel = await inside(page, '[data-testid="market-category-panel"]');
    console.log(`  ${name}: the panel opened 90 px down ends at ${Math.round(panel.bottom)} at the top, bar ${Math.round(bar)}`);
    need(panel.bottom <= bar, name, `opened 90 px down, the category panel ends at ${Math.round(panel.bottom)} px at the top, under the bottom bar`);

    // The panel is still open: open the first card under it, and leave by Escape.
    await page.evaluate(() => { const card = document.querySelector('[data-whole-card]'); (card.querySelector('h3, h4') ?? card).click(); });
    await page.waitForSelector('[data-testid="listing-type-chip"]');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    need(await page.locator('[data-testid="listing-type-chip"]').count() === 0, name, 'Escape does not close a listing opened under the category panel');
    await page.context().close();

    page = await open({ lang, dark: true, width, height, scale });
    const shown = () => page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="market-add-post"]')).visibility);
    const before = await shown();
    await page.click('[data-testid="header-bell"]');
    await page.waitForSelector('[data-testid="bell-notice"]');
    const moved = await page.evaluate(async () => {
        const list = [...document.querySelectorAll('[data-testid="needs-sheet"] *')].find((el) => el.scrollHeight > el.clientHeight + 40 && getComputedStyle(el).overflowY === 'auto');
        if (!list) return 0;
        for (const top of [40, 90, 140]) { list.scrollTop = top; await new Promise((r) => setTimeout(r, 80)); }
        return list.scrollTop;
    });
    need(moved > 0, name, 'the bell\'s list did not scroll: nothing is checked below');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="needs-sheet"]', { state: 'detached' });
    await page.waitForTimeout(400);
    const after = await shown();
    console.log(`  ${name}: the add button is ${before} before the bell, ${after} after`);
    need(before === 'visible' && after === before, name, `the add button is ${before} before the bell's list is scrolled, ${after} once it is closed`);
    await page.context().close();
}

/** Home and the Pulse: the round button, whole above the bar, and at every scroll either clear of the controls or out of the way. */
async function addButton({ which, lang, dark }) {
    const name = `${which}-${lang}-${dark ? 'classic' : 'light'}-320x545-1.3`;
    const page = await open({ lang, dark, width: 320, height: 545, scale: 1.3, page: which });
    await shoot(page, name);
    const out = await page.evaluate(async (id) => {
        const main = document.querySelector('main');
        const add = document.querySelector(`[data-testid="${id}"]`);
        const bar = document.querySelector('#bottom-bar').getBoundingClientRect().top;
        const seen = { shown: 0, aside: 0, over: [] };
        const r = add.getBoundingClientRect();
        for (let top = 0; ; top += 40) {
            main.scrollTop = top;
            await new Promise((f) => setTimeout(f, 60));
            if (getComputedStyle(add).visibility === 'hidden') seen.aside++;
            else {
                seen.shown++;
                for (const el of main.querySelectorAll('button, a[href], input, select, textarea, [role="button"]')) {
                    const k = el.getBoundingClientRect();
                    // A pixel of touching edges is not a cover.
                    if (el !== add && k.width > 0 && k.left < r.right - 2 && k.right > r.left + 2 && k.top < r.bottom - 2 && k.bottom > r.top + 2 && getComputedStyle(el).visibility !== 'hidden') seen.over.push(`${el.getAttribute('aria-label') || el.textContent.trim().slice(0, 30)} at ${top}`);
                }
            }
            if (top >= main.scrollHeight - main.clientHeight) break;
        }
        return { ...seen, atEnd: getComputedStyle(add).visibility, width: r.width, height: r.height, bottom: r.bottom, right: innerWidth - r.right, bar, sideways: main.scrollWidth - main.clientWidth };
    }, which === 'home' ? 'home-add-post' : 'pulse-add');
    console.log(`  ${name}: ${Math.round(out.width)}x${Math.round(out.height)}, ends ${Math.round(out.bottom)} over a bar at ${Math.round(out.bar)}; shown at ${out.shown} scroll stops, aside at ${out.aside}`);
    need(out.width === 56 && out.height === 56 && out.bottom <= out.bar && out.right >= 0, name, 'the add button is not a round 56 px one above the bar');
    need(out.over.length === 0, name, `the add button is over ${out.over.join(', ')}`);
    need(out.atEnd !== 'hidden', name, 'at the end of the page the add button is still out of the way');
    need(out.sideways <= 0, name, `the page scrolls sideways by ${out.sideways} px`);
    await page.context().close();
}

try {
    const jobs = [];
    for (const dark of [true, false]) {
        for (const lang of ['en', 'de', 'ml']) jobs.push({ lang, dark, width: 320, height: 545, scale: 1.3 });
        jobs.push({ lang: 'en', dark, width: 360, height: 780, scale: 1 }, { lang: 'en', dark, width: 320, height: 545, scale: 1 });
    }
    jobs.push({ lang: 'de', dark: true, width: 360, height: 780, scale: 1 }, { lang: 'ml', dark: true, width: 360, height: 780, scale: 1 });
    // Two at a time: this Mac is shared.
    await Promise.all([0, 1].map(async (n) => { for (let i = n; i < jobs.length; i += 2) await run(jobs[i]); }));
    await Promise.all([afterwards({ lang: 'en', width: 360, height: 640, scale: 1 }), afterwards({ lang: 'ml', width: 320, height: 640, scale: 1.3 })]);
    await Promise.all(['home', 'pulse'].map(async (which) => { for (const [lang, dark] of [['en', true], ['ml', false]]) await addButton({ which, lang, dark }); }));
} finally {
    await browser.close();
    await server.close();
}
console.log(failed ? `\n${failed} failed` : '\nall pass');
process.exit(failed ? 1 : 0);
