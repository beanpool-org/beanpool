/**
 * Back over an open chat with the BROWSER'S OWN Back (review of #3532), the real App at 320 × 569. A page's history.back() and
 * Playwright's goBack go one entry at a time; Chrome's button and Android's skip an entry whose page put another on with no tap
 * since, which is how a photo over a chat sent the next Back out of the app. So a small extension presses it: chrome.tabs.goBack.
 *
 *   [CHROMIUM=/path/to/chromium] node e2e/chat-real-back.mjs
 *
 * Run from apps/pwa, @beanpool/core built. Every /api request is answered by chat-full-page-answers.mjs: no node is touched.
 */
/* global process, console, chrome */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { answer } from './chat-full-page-answers.mjs';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-real-back-'));
const ext = path.join(tmp, 'ext');
fs.mkdirSync(ext);
fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'back', version: '1', permissions: ['tabs'], background: { service_worker: 'sw.js' } }));
fs.writeFileSync(path.join(ext, 'sw.js'), '');

const server = await createServer({ configFile: path.join(PWA_DIR, 'vite.config.ts'), root: PWA_DIR, server: { port: 0 }, logLevel: 'error' });
await server.listen();
const base = `http://localhost:${server.httpServer.address().port}`;
const context = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    // The full browser, not the headless shell: the shell takes no extension. CHROMIUM names another build of it.
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chromium' }), viewport: { width: 320, height: 569 },
    headless: false, args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let failed = 0;
try {
    const sw = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    await context.route('**/api/**', (route) => route.fulfill(answer(route.request().url(), route.request().method())));
    const before = `${base}/e2e/README-before`;
    await context.route(before, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p id="before">before the app</p>' }));
    const page = await context.newPage();
    page.on('dialog', (d) => d.dismiss());
    const back = async () => {
        await sw.evaluate(async () => { const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); await chrome.tabs.goBack(tab.id); });
        await page.waitForTimeout(700);
    };
    /** Where the member is now. Asked over CDP: Playwright's own evaluate counts as a tap, and a tap between two Backs hides the skip. */
    const cdp = await context.newCDPSession(page);
    const at = async () => (await cdp.send('Runtime.evaluate', { userGesture: false, returnByValue: true, expression: `(() => {
        const on = (sel) => !!document.querySelector(sel);
        if (on('#before')) return 'out of the app';
        if (on('[role="dialog"]')) return 'menu';
        if (on('[data-testid="chat-back"]')) return 'chat';
        return on('[data-testid="conversation-filter-chips"]') ? 'list' : 'elsewhere';
    })()` })).result.value;
    const menu = () => page.getByTestId('dm-chat-menu-toggle').click();
    const ROWS = [
        ['the chat, Back', [], ['list']],
        ['the menu, Back, Back', [menu], ['chat', 'list']],
        ['the menu twice, Back after each, Back', [menu, back, menu], ['chat', 'list']],
        ['the arrow, then the chat again, Back', [async () => { await page.getByTestId('chat-back').click(); await page.waitForTimeout(500); await page.click('text=Bob'); }], ['list']],
    ];
    for (const [what, steps, want] of ROWS) {
        await page.goto(before);
        await page.click('#before');
        await page.goto(`${base}/e2e/chat-full-page.html`, { waitUntil: 'load' });
        await page.locator('[data-testid="mobile-bottom-nav"] button').filter({ hasText: 'Chat' }).click({ timeout: 30_000 });
        await page.click('text=Bob');
        await page.waitForSelector('[data-testid="chat-back"]');
        await page.waitForTimeout(400);
        for (const step of steps) { await step(); await page.waitForTimeout(400); }
        const got = [];
        for (let i = 0; i < want.length; i += 1) { await back(); got.push(await at()); }
        const ok = got.join() === want.join();
        if (!ok) failed += 1;
        console.log(`${ok ? '✓' : '✗'} ${what}: ${got.join(', then ')}${ok ? '' : ` (wanted ${want.join(', then ')})`}`);
    }
} finally {
    await context.close();
    await server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
