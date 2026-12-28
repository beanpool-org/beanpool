/**
 * A chat line on the web stays inside the window, and so does its menu (emulator walk 147, 20 Nov 2026: on the phone, Reply,
 * React, Edit and Delete beside a wide line of mine pushed it past the screen's right edge at 320 dp with 1.3x text; #3307
 * fixed the phone's row). Until slice CH8 the web drew the actions in the line, and this held each inside its bubble; they are in
 * the line's menu now (components/ChatMessageMenu.tsx). It MEASURES it in a real Chromium layout, light and dark, at the
 * documented floor (320 px with 1.3x text), at 320 px with 1x and in a wide window. The real MessagesPage draws a group chat's
 * lines (e2e/long-message-more-shots-harness.tsx, the same page at the same chat); a one-to-one chat draws its bubbles by the
 * same code. For each it checks that:
 *   1. no line has an action in it, only its arrow; and in the menus, mine has Reply, the reactions, Delete and Edit, and
 *      someone else's Reply and the reactions;
 *   2. every line's bubble lies inside the window, its arrow and every row of its menu too;
 *   3. nothing scrolls sideways, with a menu open or not.
 * It photographs the chat at 320 px with 1.3x text to e2e/shots/ or the folder given.
 *
 * Nothing here touches a BeanPool node: every /api request is answered by the page route below, and any other /api or /ws
 * request is aborted and counted.
 *
 *   node e2e/chat-line-actions-320.mjs [shots-dir]    # exits non-zero on any failed check
 *
 * Run from apps/pwa: Tailwind reads its config from the working directory. Needs @beanpool/core built.
 * Needs Chromium for Playwright once: pnpm --filter @beanpool/pwa exec playwright install --only-shell chromium
 */
/* global process, console, document, localStorage, URL, Buffer */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const OUT_DIR = process.argv[2] ? path.resolve(process.argv[2]) : path.join(PWA_DIR, 'e2e', 'shots');
const HEIGHT = 860;
const SIZES = [
    { width: 320, scale: 1.3, shot: true },
    { width: 320, scale: 1, shot: false },
    { width: 1280, scale: 1.3, shot: false },
];

const GROUP = '5c1d2c3b-4a59-4e68-9d7c-8b9a0f1e2d3e';
const ME = 'a1b2c3d4e5f67890123456789012345678901234567890123456789012345678';
const BEN = 'b'.repeat(64);
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

const TWO = 'Yes, the trays are ready. Come by after four and bring the twine.';
const FOUR = 'The trays are ready on the back step. Come by after four, bring the twine if you have it, and the pots too; I will leave the gate open for you.';
const NOW = Date.now();
const line = (id, author, text, minutesAgo) => ({
    id, conversationId: GROUP, authorPubkey: author, ciphertext: b64(text), nonce: 'plaintext-v1', type: 'text', metadata: '',
    timestamp: new Date(NOW - minutesAgo * 60_000).toISOString(), editedAt: null,
});
// Mine within the 15-minute edit window, so they offer Edit as well as Delete.
const MESSAGES = [
    line('m-ben-four', BEN, FOUR, 9),
    line('m-mine-two', ME, TWO, 6),
    line('m-mine-four', ME, FOUR, 5),
    line('m-ben-short', BEN, 'Yes.', 3),
    line('m-mine-short', ME, 'k', 2),
];
const CONVERSATION = { id: GROUP, type: 'group_thread', name: 'Garden crew', participants: [ME, BEN], createdBy: ME, createdAt: '2026-10-01T00:00:00Z', unreadCount: 0 };

const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
function answer(url, method) {
    const u = new URL(url);
    if (method === 'GET' && u.pathname === `/api/messages/conversations/${ME}`) return json({ conversations: [CONVERSATION], totalUnread: 0 });
    if (method === 'GET' && u.pathname === `/api/groups/${GROUP}/chat`) return json({ conversation: CONVERSATION, messages: MESSAGES, canPost: true });
    if (method === 'GET' && u.pathname === `/api/groups/${GROUP}/members`) return json([]);
    if (method === 'GET' && u.pathname === '/api/community/members') return json([{ publicKey: BEN, callsign: 'Ben' }]);
    if (method === 'GET' && u.pathname === '/api/marketplace/transactions') return json([]);
    if (method === 'POST' && u.pathname === '/api/messages/mark-read') return json({ success: true });
    return null;
}

const failures = [];
const check = (ok, what) => {
    if (ok) console.log(`  ✓ ${what}`);
    else { failures.push(what); console.error(`  ✗ ${what}`); }
};

/** Runs in the page: each line's bubble and its buttons, across the window. */
const MEASURE = () => {
    const width = document.documentElement.clientWidth;
    return {
        width,
        sideways: document.documentElement.scrollWidth > width,
        lines: Array.from(document.querySelectorAll('[id^="msg-"]')).map((row) => {
            const bubble = row.querySelector('[data-testid="chat-bubble"]');
            const b = bubble ? bubble.getBoundingClientRect() : null;
            return {
                id: row.id.slice(4),
                bubble: b ? { left: b.left, right: b.right, top: b.top, bottom: b.bottom } : null,
                buttons: Array.from(row.querySelectorAll('button')).map((el) => {
                    const r = el.getBoundingClientRect();
                    return { name: el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent.trim(), left: r.left, right: r.right, top: r.top, bottom: r.bottom };
                }),
            };
        }),
    };
};

/** Runs in the page: the open menu's rows and the reactions, and whatever of it is past the window. */
const MENU = () => {
    const { clientWidth: width, clientHeight: height, scrollWidth } = document.documentElement;
    const box = document.querySelector('[data-testid="message-menu"]');
    const parts = [box, ...box.querySelectorAll('button')];
    return {
        rows: Array.from(box.querySelectorAll('[data-testid^="message-menu-"]')).map((el) => el.dataset.testid),
        out: parts.filter((el) => { const r = el.getBoundingClientRect(); return r.left < -0.5 || r.right > width + 0.5 || r.top < -0.5 || r.bottom > height + 0.5; }).map((el) => el.dataset.testid || el.getAttribute('aria-label') || el.textContent),
        sideways: scrollWidth > width,
    };
};

// An address, not `localhost`: Vite takes 0 as 5173, and another tree's server on 5173 of the other family would answer for it.
const server = await createServer({ configFile: path.join(PWA_DIR, 'vite.config.ts'), root: PWA_DIR, server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}`;

fs.mkdirSync(OUT_DIR, { recursive: true });
const browser = await chromium.launch();
let blocked = 0;

try {
    for (const theme of ['light', 'dark']) for (const size of SIZES) {
        console.log(`\n${theme}, ${size.width} px, ${size.scale}x text`);
        const context = await browser.newContext({ viewport: { width: size.width, height: HEIGHT }, colorScheme: theme });
        await context.route('**/*', (route) => {
            const req = route.request();
            const url = req.url();
            if (url.includes('/api/')) {
                const a = answer(url, req.method());
                if (a) return route.fulfill(a);
                blocked++;
                return route.abort();
            }
            if (url.startsWith('ws')) { blocked++; return route.abort(); }
            return route.continue();
        });
        const page = await context.newPage();
        const pageErrors = [];
        page.on('pageerror', (e) => pageErrors.push(e.message));
        await page.addInitScript(([t, scale]) => {
            // The app's own choice (lib/useTheme.ts): it is dark unless one is stored.
            try { localStorage.setItem('beanpool-theme-mode', t); } catch { /* private mode */ }
            document.addEventListener('DOMContentLoaded', () => {
                document.documentElement.classList.toggle('dark', t === 'dark');
                document.documentElement.classList.toggle('dark-theme', t === 'dark');
                document.documentElement.style.fontSize = `${scale * 100}%`;
            });
        }, [theme, size.scale]);
        await page.goto(`${base}/e2e/long-message-more-shots-harness.html`, { waitUntil: 'networkidle' });
        await page.waitForSelector('#msg-m-mine-short', { timeout: 20_000 });
        // The app gives the page the window's height (App.tsx: h-screen); the harness's wrapper only a minimum, which leaves the
        // thread no room to show its lines. Its widths are the same either way.
        await page.addStyleTag({ content: '#root > div { height: 100vh; display: flex; flex-direction: column; }' });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(300);

        const m = await page.evaluate(MEASURE);
        check(m.lines.length === MESSAGES.length, `${m.lines.length} of ${MESSAGES.length} lines drawn`);
        // 1 and 2: each line, then its menu, opened as the mouse opens it.
        for (const l of m.lines) {
            const b = l.bubble;
            check(!!b && b.left >= -0.5 && b.right <= m.width + 0.5, `${l.id}: its bubble inside the window (${b ? `${b.left.toFixed(1)} to ${b.right.toFixed(1)} of ${m.width}` : 'none'})`);
            check(l.buttons.length === 1 && l.buttons[0].name === 'Message menu' && l.buttons[0].left >= -0.5 && l.buttons[0].right <= m.width + 0.5,
                `${l.id}: only its arrow to press, inside the window (${l.buttons.map((x) => `${x.name} ${x.left.toFixed(1)}-${x.right.toFixed(1)}`).join(', ')})`);
            const row = page.locator(`#msg-${l.id}`);
            await row.getByTestId('chat-bubble').hover();
            await row.getByTestId('message-menu-toggle').click();
            const menu = await page.evaluate(MENU);
            const want = l.id.startsWith('m-mine') ? ['reply', 'reactions', 'delete', 'edit'] : ['reply', 'reactions'];
            check(want.every((w) => menu.rows.includes(`message-menu-${w}`)), `${l.id}: its menu has ${want.join(', ')} (${menu.rows.map((r) => r.slice(13)).join(', ')})`);
            check(menu.out.length === 0 && !menu.sideways, `${l.id}: its menu inside the window, nothing sideways${menu.out.length ? ` (out: ${menu.out.join(', ')})` : ''}`);
            await page.keyboard.press('Escape');
            await page.getByTestId('message-menu').waitFor({ state: 'detached', timeout: 5_000 });
        }
        // 3: nothing scrolls sideways.
        check(!m.sideways, 'the page does not scroll sideways');
        check(pageErrors.length === 0, `no page errors ${pageErrors.length ? JSON.stringify(pageErrors) : ''}`);
        if (size.shot) await page.screenshot({ path: path.join(OUT_DIR, `chat-line-actions-web-320px-130pct-${theme}.png`) });
        await context.close();
    }
} finally {
    await browser.close();
    await server.close();
}

if (blocked) console.log(`\n(${blocked} other /api or /ws requests aborted at the browser)`);
console.log(`photographs in ${OUT_DIR}`);
if (failures.length) {
    console.error(`\n✗ ${failures.length} check(s) failed:\n  ${failures.join('\n  ')}`);
    process.exit(1);
}
console.log('\n✓ a chat line and its menu stay inside the window on the web, light and dark, 320 px at 1.3x and 1x, and wide');
