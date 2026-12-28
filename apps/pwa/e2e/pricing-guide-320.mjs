/* eslint-disable no-undef */
/**
 * The Pricing Guide at 320 × 545 with 1.3x text, in English, German, Malayalam and Japanese (headless Chromium, the real
 * PricingGuideModal; design SM8, DESIGN-market-small-screens-2612-fable.md §6 and §8).
 *
 * Fails (exit 1) when: it does not open on 17 category tiles; a tile's name reaches past its tile; an item's name, unit or
 * price is cut or reaches past its row; a press on an item's picture is its report flag's, or the flag's own area is under
 * 24 px high; a category's page is four screens or more; or the pages together do not show every
 * item of core's catalog exactly once.
 *
 * Run from the repo root: node apps/pwa/e2e/pricing-guide-320.mjs [--shots <dir>] Run by the pwa_wide_pages check
 * (package.json wide-pages-check).
 */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { TEXT_SCALE_CSS, textSizeFromTheStart } from './harness.mjs';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const at = process.argv.indexOf('--shots');
const SHOTS = at > 0 ? path.resolve(process.argv[at + 1]) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
setTimeout(() => { console.error('\nStopped after 240 s, not finished.'); process.exit(2); }, 240_000).unref();

const WIDTH = 320;
const HEIGHT = 545;
const SCREENS = 4;
const figures = JSON.parse(fs.readFileSync(path.resolve(PWA_DIR, '../../packages/beanpool-core/src/__tests__/fixtures/pricing-catalog-figures.json'), 'utf8'));
const IDS = figures.items.map((i) => i[0]).sort();

/** In the page: what of this element's text is drawn outside `box` or clipped by it. */
const measureRows = () => [...document.querySelectorAll('[data-testid^="pricing-row-"]')].map((row) => {
    const frame = row.getBoundingClientRect();
    const cut = [];
    for (const [what, el] of [['name', row.querySelector('[data-pricing-name]')], ['unit', row.querySelector('[data-pricing-unit]')], ['price', row.querySelector('.bg-bp-chip-ok-tint')]]) {
        if (!el) continue;
        const range = document.createRange();
        range.selectNodeContents(el);
        // The price badge by its own box: it holds the words a screen reader hears, drawn nowhere.
        const past = (what === 'price' ? [el.getBoundingClientRect()] : [...range.getClientRects()]).some((r) => r.width > 0 && (r.left < frame.left - 0.5 || r.right > frame.right + 0.5));
        const style = getComputedStyle(el);
        const hides = style.overflow !== 'visible' && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
        const clipped = hides || style.textOverflow === 'ellipsis' || Number(style.webkitLineClamp) > 0;
        if (past || clipped) cut.push(what);
    }
    // What a finger meets, each px down the middle of the picture and of the flag's area: brought to the middle of the list first.
    // Rows start part-way through a px, and the browser gives the px an edge falls in to the box below: 1 is that edge, not cover.
    row.scrollIntoView({ block: 'center' });
    const flag = row.querySelector('button[title]');
    const picture = flag.previousElementSibling.getBoundingClientRect();
    const x = picture.left + picture.width / 2;
    let onPicture = 0;
    for (let y = picture.top + 0.5; y < picture.bottom; y++) if (document.elementFromPoint(x, y) === flag) onPicture++;
    let target = 0;
    for (let y = picture.top - 20.5; y < picture.bottom + 60; y++) if (document.elementFromPoint(x, y) === flag) target++;
    return { id: row.getAttribute('data-testid').slice('pricing-row-'.length), height: frame.height, cut, onPicture, target };
});

const server = await createServer({ configFile: false, root: PWA_DIR, logLevel: 'error', esbuild: { jsx: 'automatic' }, define: { __APP_VERSION__: JSON.stringify('harness') }, server: { port: 0, open: false } });
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await chromium.launch();
let failed = 0;
const fail = (words) => { failed++; console.error(`  ✗ ${words}`); };
try {
    for (const offer of [1, 0]) {
        const page = await (await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT } })).newPage();
        page.setDefaultTimeout(90_000);
        await page.route('**/api/**', (r) => r.fulfill({ json: {} }));
        await page.addInitScript(textSizeFromTheStart, TEXT_SCALE_CSS(1.3));
        for (const lang of ['en', 'de', 'ml', 'ja']) {
            const where = `${lang}, ${offer ? 'picking for an Offer' : 'read-only'}`;
            await page.goto(`${origin}/e2e/pricing-guide-harness.html?lang=${lang}&offer=${offer}`);
            await page.waitForSelector('button[data-category]');
            await page.evaluate(async () => { await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => r())); });
            const ids = await page.evaluate(() => [...document.querySelectorAll('button[data-category]')].map((b) => b.getAttribute('data-category')));
            if (ids.length !== 17) fail(`${where}: ${ids.length} tiles, not 17`);
            const pastTile = await page.evaluate(() => [...document.querySelectorAll('[data-tile-label]')].filter((l) => l.scrollWidth > l.clientWidth).map((l) => l.textContent));
            if (pastTile.length) fail(`${where}: tile names past their tile: ${pastTile.join(', ')}`);
            if (SHOTS && offer) await page.screenshot({ path: path.join(SHOTS, `pricing-${lang}-tiles.png`) });

            const seen = [];
            let tallest = { pages: 0, id: '' };
            let rowsTall = 0;
            const flags = [];
            for (const category of ids) {
                await page.click(`button[data-category="${category}"]`);
                await page.waitForSelector('button[data-category]', { state: 'detached' });
                const rows = await page.evaluate(measureRows);
                for (const row of rows) {
                    seen.push(row.id);
                    if (row.cut.length) fail(`${where}: ${row.id} ${row.cut.join(' and ')} cut`);
                    if (row.onPicture > 1) fail(`${where}: ${row.id}: ${row.onPicture} px of its picture are the report flag's`);
                    if (row.target < 24) fail(`${where}: ${row.id}: its report flag is ${row.target} px high to a finger`);
                    rowsTall = Math.max(rowsTall, row.height);
                    flags.push(row.target);
                }
                // The whole page: what stays put above the list, and all the list holds.
                const tall = await page.evaluate(() => {
                    const scroll = document.querySelector('[data-testid="pricing-scroll"]');
                    const dialog = scroll.parentElement;
                    const sideways = scroll.scrollWidth > scroll.clientWidth + 1;
                    return { height: scroll.getBoundingClientRect().top - dialog.getBoundingClientRect().top + scroll.scrollHeight, sideways };
                });
                if (tall.sideways) fail(`${where}: ${category} scrolls sideways`);
                const screens = tall.height / HEIGHT;
                if (screens > tallest.pages) tallest = { pages: screens, id: category };
                if (screens >= SCREENS) fail(`${where}: ${category} is ${screens.toFixed(2)} screens (${Math.round(tall.height)} px)`);
                if (SHOTS && offer && (category === 'food' || category === 'animals')) await page.screenshot({ path: path.join(SHOTS, `pricing-${lang}-${category}.png`) });
                await page.click('button[aria-label]:has(span:text-is("‹"))');
                await page.waitForSelector('button[data-category]');
            }
            const all = [...seen].sort();
            if (JSON.stringify(all) !== JSON.stringify(IDS)) fail(`${where}: the pages show ${all.length} items (${new Set(all).size} different), the catalog holds ${IDS.length}`);
            console.log(`  ${WIDTH} × ${HEIGHT}, 1.3x, ${where}: ${ids.length} tiles, ${seen.length} items, longest page ${tallest.id} ${tallest.pages.toFixed(2)} screens, tallest row ${Math.round(rowsTall)} px, a flag's area ${Math.min(...flags)} to ${Math.max(...flags)} px high`);
        }
        await page.context().close();
    }
} finally {
    await browser.close();
    await server.close();
}
console.log(failed ? `\n${failed} failed` : '\nall pass');
process.exit(failed ? 1 : 0);
