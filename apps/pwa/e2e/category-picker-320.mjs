/* eslint-disable no-undef */
/**
 * The Market's category sheet at 320 px, normal text and 1.3x, in every language (headless Chromium, the real CategoryPickerModal).
 * Found by the review of #3492 (27 Dec 2026): four across, 8 of the 17 English names broke mid-word at 320 px x 1.3 ("Servic/es").
 *
 * Fails (exit 1) when a name reaches past its tile in any language, when an English name breaks inside a word, or when another
 * language breaks a word although it is not yet drawn at the smallest size. Prints the words that do break at that size.
 *
 * Run from the repo root: node apps/pwa/e2e/category-picker-320.mjs [--shots <dir>] Run by the pwa_wide_pages check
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

// No spaces between words, so a line may turn anywhere: a wrap there is not a broken word.
const NO_SPACES = new Set(['ja', 'zh-Hans', 'zh-Hant']);
const LANGS = ['en', ...fs.readdirSync(path.join(PWA_DIR, 'words')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort()];

const server = await createServer({ configFile: false, root: PWA_DIR, logLevel: 'error', esbuild: { jsx: 'automatic' }, define: { __APP_VERSION__: JSON.stringify('harness') }, server: { port: 0, open: false } });
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await chromium.launch();
let failed = 0;
try {
    for (const scale of [1, 1.3]) {
        const page = await (await browser.newContext({ viewport: { width: 320, height: 640 } })).newPage();
        await page.route('**/api/**', (r) => r.fulfill({ json: {} }));
        await page.addInitScript(textSizeFromTheStart, TEXT_SCALE_CSS(scale));
        const breaks = [];
        for (const lang of LANGS) {
            // The first fit, at this text size from the start, and no resize to put it right.
            await page.goto(`${origin}/e2e/category-picker-harness.html?lang=${lang}`);
            await page.waitForSelector('button[data-category]');
            await page.evaluate(async () => { await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => r())); });
            const tiles = await page.evaluate(() => [...document.querySelectorAll('button[data-category]')].map((b) => {
                const label = b.querySelector('span:last-child');
                const text = label.firstChild;
                const tile = b.getBoundingClientRect();
                const range = document.createRange();
                range.selectNodeContents(label);
                const box = range.getBoundingClientRect();
                const broken = [];
                for (const m of text.data.matchAll(/\S+/g)) {
                    const tops = new Set();
                    // By the letter's own line: a mark that sits on its letter has no line of its own.
                    for (let i = m.index; i < m.index + m[0].length; i++) {
                        range.setStart(text, i); range.setEnd(text, i + 1);
                        const r = range.getClientRects()[0];
                        if (r && r.width > 0) tops.add(Math.round(r.top));
                    }
                    if (tops.size > 1) broken.push(m[0]);
                }
                return { name: text.data, past: box.left < tile.left - 0.5 || box.right > tile.right + 0.5, broken, scale: Number(label.style.getPropertyValue('--fit-scale') || 1) };
            }));
            if (tiles.length !== 18) { failed++; console.error(`  ✗ ${lang}: ${tiles.length} tiles, not 18 (All and the 17)`); }
            for (const t of tiles) {
                if (t.past) { failed++; console.error(`  ✗ ${lang} ${scale}x: "${t.name}" reaches past its tile`); }
                if (!t.broken.length || NO_SPACES.has(lang)) continue;
                if (lang === 'en' || t.scale > 0.7) { failed++; console.error(`  ✗ ${lang} ${scale}x: "${t.broken.join(' ')}" breaks inside the word at size ${t.scale.toFixed(2)}`); }
                else breaks.push(`${lang} "${t.broken.join(' ')}"`);
            }
            // Another language while the tiles are open: fitted again, with no resize.
            if (lang === 'de') {
                await page.evaluate(() => window.showLanguageForTest('en'));
                await page.waitForFunction(() => document.querySelector('[data-category="food"] [data-tile-label]').textContent === 'Food');
                await page.evaluate(() => window.showLanguageForTest('ml'));
                await page.waitForFunction(() => document.querySelector('[data-category="food"] [data-tile-label]').textContent !== 'Food');
                const past = await page.evaluate(() => [...document.querySelectorAll('[data-tile-label]')].filter((l) => l.scrollWidth > l.clientWidth).map((l) => l.textContent));
                if (past.length) { failed++; console.error(`  ✗ English to Malayalam ${scale}x while open: ${past.join(', ')} past the tile`); }
            }
            if (SHOTS && ['en', 'de', 'ml'].includes(lang)) await page.screenshot({ path: path.join(SHOTS, `category-picker-${lang}-${scale}.png`) });
        }
        console.log(`  320 px, ${scale}x: ${LANGS.length} languages, 18 tiles each. Broken at the smallest size: ${breaks.length ? breaks.join(', ') : 'none'}`);
        await page.context().close();
    }
} finally {
    await browser.close();
    await server.close();
}
console.log(failed ? `\n${failed} failed` : '\nall pass');
process.exit(failed ? 1 : 0);
