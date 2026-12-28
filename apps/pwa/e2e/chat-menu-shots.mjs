/**
 * Slice CH4 (DESIGN-chat-whatsapp-2612-fable.md §5.1, §5.2): a chat's one header row and its ⋮ menu, in a real Chromium
 * layout, the real App. At 320 × 569 with 1.3x text and at 1280 × 800, in each look, for a DM, a group and an event chat, it
 * MEASURES and photographs:
 *   1. the header is one row: Back, the name and the ⋮ side by side, each 44 px or more both ways, nothing cut off sideways;
 *   2. the menu: every row and button 44 px or more, all of it on the screen; a sheet at the bottom at phone width, a small
 *      drop-down under the ⋮ on a wide screen;
 *   3. Tab from the last row goes round to the first control drawn and Shift+Tab back to the last (the ✕ is drawn at phone
 *      width only), Escape closes it, and the ⋮ has the focus again;
 *   4. a group's search, asked for again while it is open, keeps its words and has the focus; closed, the ⋮ has it.
 * It prints a table and exits non-zero on any failed check. Nothing here touches a BeanPool node (chat-full-page-answers.mjs).
 *
 *   node e2e/chat-menu-shots.mjs [shots-dir]
 *
 * Run from apps/pwa: Tailwind reads its config from the working directory. Needs @beanpool/core built.
 */
/* global process, console, document, localStorage, URL, innerWidth, innerHeight, getComputedStyle */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { answer } from './chat-full-page-answers.mjs';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const OUT_DIR = process.argv[2] ? path.resolve(process.argv[2]) : path.join(PWA_DIR, 'e2e', 'shots');

/** In the page: the header's row, and the menu when it is open. */
const MEASURE = () => {
    const box = (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
    const header = document.querySelector('[data-testid="chat-back"]').parentElement;
    const buttons = [...header.querySelectorAll('button')].filter((b) => b.getClientRects().length).map((b) => ({ id: b.dataset.testid, ...box(b) }));
    const menu = document.querySelector('[data-testid="chat-menu"]');
    const cut = [...header.querySelectorAll('*')].filter((el) => !el.children.length && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow === 'hidden').map((el) => el.textContent);
    return {
        header: box(header), buttons, cut,
        menu: menu && { ...box(menu), buttons: [...menu.querySelectorAll('button')].filter((b) => b.getClientRects().length).map((b) => ({ text: b.textContent, ...box(b) })) },
        sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        view: { w: innerWidth, h: innerHeight },
    };
};
const small = (list) => list.filter((b) => b.w < 44 || b.h < 44).map((b) => `${b.id ?? b.text} ${Math.round(b.w)}×${Math.round(b.h)}`);
const least = (list) => Math.round(Math.min(...list.map((b) => b.h)));

fs.mkdirSync(OUT_DIR, { recursive: true });
// An address, not `localhost`: Vite takes 0 as 5173, and another tree's server on 5173 of the other family would answer for it.
const server = await createServer({ configFile: path.join(PWA_DIR, 'vite.config.ts'), root: PWA_DIR, server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch();
const failures = [];
const check = (ok, what) => { if (!ok) { failures.push(what); console.error(`  ✗ ${what}`); } };
const rows = [];

try {
    for (const look of ['light', 'classic', 'dark']) for (const [width, height, text] of [[320, 569, '130%'], [1280, 800, '100%']]) {
        const phone = width < 768;
        const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1.4, colorScheme: look === 'light' ? 'light' : 'dark', serviceWorkers: 'block' });
        await context.route('**/*', (route) => (new URL(route.request().url()).pathname.startsWith('/api/') ? route.fulfill(answer(route.request().url(), route.request().method())) : route.continue()));
        const page = await context.newPage();
        await page.addInitScript(([l, t]) => {
            // As the app stores them (lib/useTheme.ts): 'dark' is Classic, 'night' is Dark.
            try { localStorage.setItem('beanpool-theme-mode', { light: 'light', classic: 'dark', dark: 'night' }[l]); } catch { /* private mode */ }
            document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = t; });
        }, [look, text]);
        await page.goto(`${base}/e2e/chat-full-page.html`, { waitUntil: 'load' });
        await page.locator(phone ? '[data-testid="mobile-bottom-nav"] button' : 'aside nav button').filter({ hasText: 'Chat' }).click({ timeout: 30_000 });
        for (const [kind, name, dots] of [['DM', 'Bob', 'dm-chat-menu-toggle'], ['group', 'Riverside garden', 'group-chat-menu-toggle'], ['event', 'Working bee at the hall', 'event-chat-menu-toggle']]) {
            const label = `${kind}, ${width} × ${height} × ${text}, ${look}`;
            await page.waitForSelector('[data-testid="conversation-filter-chips"]', { timeout: 30_000 });
            await page.locator('[data-testid="conversation-filter-chips"] button').filter({ hasText: kind === 'DM' ? 'Messages' : 'Groups' }).click();
            await page.click(`text=${name}`);
            await page.waitForSelector(`[data-testid="${dots}"]`, { timeout: 10_000 });
            await page.waitForTimeout(300);
            const shut = await page.evaluate(MEASURE);
            await page.screenshot({ path: path.join(OUT_DIR, `ch4-${kind}-${width}-${look}.png`) });
            check(shut.buttons.length === 3, `${label}: ${shut.buttons.length} buttons in the header, not Back, the name and the ⋮`);
            const middle = (b) => (b.y + b.b) / 2;
            check(shut.buttons.every((b) => Math.abs(middle(b) - middle(shut.buttons[0])) < 8), `${label}: the header is not one row`);
            check(small(shut.buttons).length === 0, `${label}: under 44 px: ${small(shut.buttons).join(', ')}`);
            check(shut.buttons.every((b) => b.x >= 0 && b.r <= width), `${label}: a button runs off the side`);
            check(!shut.sideways, `${label}: runs off sideways`);

            await page.getByTestId(dots).click();
            await page.waitForSelector('[data-testid="chat-menu"]');
            await page.waitForTimeout(350);
            const { menu, view, sideways } = await page.evaluate(MEASURE);
            await page.screenshot({ path: path.join(OUT_DIR, `ch4-${kind}-${width}-${look}-menu.png`) });
            check(small(menu.buttons).length === 0, `${label}: menu, under 44 px: ${small(menu.buttons).join(', ')}`);
            check(menu.x >= 0 && menu.y >= 0 && menu.r <= view.w && menu.b <= view.h + 1, `${label}: the menu is not all on the screen`);
            check(!sideways, `${label}: with the menu, runs off sideways`);
            const on = shut.buttons[2];
            if (phone) check(menu.w === view.w && Math.abs(menu.b - view.h) <= 1, `${label}: not a sheet at the bottom`);
            else check(menu.w <= 360 && menu.y >= on.b - 1 && menu.y - on.b < 16 && Math.abs(menu.r - on.r) < 16, `${label}: not a drop-down under the ⋮`);
            // Which of the menu's drawn buttons has the focus: -1 is none, so the page behind has it.
            const at = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="chat-menu"] button')].filter((b) => b.getClientRects().length).indexOf(document.activeElement));
            const count = menu.buttons.length, start = phone ? 1 : 0;
            const walked = [await at()];
            for (let i = 0; i < count; i += 1) { await page.keyboard.press('Tab'); walked.push(await at()); }
            for (let i = 0; i < count; i += 1) { await page.keyboard.press('Shift+Tab'); walked.push(await at()); }
            const round = Array.from({ length: count + 1 }, (_, i) => (start + i) % count);
            const want = [...round, ...round.slice(0, -1).reverse()];
            check(String(walked) === String(want), `${label}: Tab went ${walked.join(' ')} round the menu's ${count} buttons, not ${want.join(' ')}`);
            await page.keyboard.press('Escape');
            await page.waitForTimeout(250);
            const [left, focus] = await page.evaluate(() => [!!document.querySelector('[data-testid="chat-menu"]'), document.activeElement.dataset.testid]);
            check(!left && focus === dots, `${label}: after Escape the menu is ${left ? 'open' : 'gone'} and the focus is on ${focus}`);
            if (kind === 'group') {
                const search = page.getByTestId('group-chat-search');
                const focused = () => page.evaluate(() => document.activeElement.dataset.testid ?? document.activeElement.tagName);
                const ask = async () => { await page.getByTestId(dots).click(); await page.getByTestId('group-chat-search-toggle').click(); await page.waitForTimeout(250); };
                await ask();
                await page.keyboard.type('hall');
                await ask();
                check(await search.inputValue() === 'hall' && await focused() === 'group-chat-search', `${label}: search asked for again holds "${await search.inputValue()}", the focus on ${await focused()}`);
                await page.getByTestId('group-chat-search-close').click();
                await page.waitForTimeout(100);
                check(await focused() === dots, `${label}: search closed, the focus is on ${await focused()}`);
            }
            rows.push(`| ${label} | ${Math.round(shut.header.h)} | ${least(shut.buttons)} | ${Math.round(menu.w)} × ${Math.round(menu.h)} | ${least(menu.buttons)} | ${shut.cut.join('; ') || 'nothing'} |`);
            await page.getByTestId('chat-back').click();
        }
        await context.close();
    }
} finally {
    await browser.close();
    await server.close();
}

console.log('\n| Case | Header px | Least button px | Menu px | Least menu button px | Cut short |');
console.log('|---|---|---|---|---|---|');
for (const r of rows) console.log(r);
console.log(`\nshots in ${OUT_DIR}`);
if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1); }
