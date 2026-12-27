/**
 * Slice CH3 (DESIGN-chat-whatsapp-2612-fable.md §5.1): an open chat on a phone-width web, in a real Chromium layout, the
 * real App. At 320 × 569 with 1.3x text, in each look, it MEASURES and photographs:
 *   1. a chat has no app header and no tab bar, and the messages get 400 px or more (a DM; an event chat);
 *   2. the browser's Back shows the list with the bar, and the words typed are in the box when the chat opens again;
 *   3. at 768 px the side bar is there beside the chat.
 * It prints a table and exits non-zero on any failed check.
 *
 * Nothing here touches a BeanPool node: every /api request is answered here, and the dev server's /ws proxy
 * has no node behind it (its errors in the output are that).
 *
 *   node e2e/chat-full-page-shots.mjs [shots-dir]
 *
 * Run from apps/pwa: Tailwind reads its config from the working directory. Needs @beanpool/core built.
 */
/* global process, console, document, localStorage, URL, history */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const OUT_DIR = process.argv[2] ? path.resolve(process.argv[2]) : path.join(PWA_DIR, 'e2e', 'shots');

const DM = 'c0ffee00-0000-4000-8000-0000000000d1';
const EVENT = 'c0ffee00-0000-4000-8000-0000000000e1';
const ME = bytesToHex(ed25519.getPublicKey(new Uint8Array(32).fill(7)));
const BOB = bytesToHex(ed25519.getPublicKey(new Uint8Array(32).fill(9)));
const AGO = new Date(Date.now() - 86_400_000).toISOString();
const TYPED = 'Can you bring the long ladder?';

const dm = { id: DM, type: 'dm', name: null, participants: [ME, BOB], createdBy: ME, peerCallsign: 'Bob', unreadCount: 0, createdAt: AGO, lastMessageAt: AGO, lastMsgType: 'system', lastSysType: 'ESCROW_FUNDED', lastSysData: { amount_c: 0 } };
const event = { id: EVENT, type: 'event_thread', name: 'Working bee at the hall', participants: [ME], createdBy: BOB, unreadCount: 0, createdAt: AGO, lastMessageAt: AGO, lastMsgType: 'system', lastSysType: 'EVENT_CHAT_OPENED' };
const line = (n) => ({ id: `line-${n}`, conversationId: DM, authorPubkey: 'SYSTEM', ciphertext: '', nonce: '00000', type: 'system', systemType: 'ESCROW_FUNDED', metadata: JSON.stringify({ amount_c: 0 }), timestamp: new Date(Date.now() - (10 - n) * 3_600_000).toISOString() });
const json = (body) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
function answer(url, method) {
    const u = new URL(url);
    if (u.pathname === '/api/community/info') return json({ name: 'Riverside', features: { beans: true } });
    if (u.pathname === `/api/community/membership/${ME}`) return json({ isMember: true, callsign: 'Alice' });
    if (u.pathname === `/api/messages/conversations/${ME}`) return json({ conversations: [dm, event], totalUnread: 0 });
    if (u.pathname === `/api/messages/${DM}`) return json({ conversation: dm, messages: [line(1), line(2), line(3)] });
    if (u.pathname === `/api/marketplace/posts/${EVENT}/chat`) {
        return json({
            conversation: event, messages: [{ ...line(4), conversationId: EVENT, systemType: 'EVENT_CHAT_OPENED', ciphertext: 'The chat is open to everyone going.', metadata: undefined }], readOnly: false, readOnlyReason: null, canPost: true, isHost: false, title: event.name,
            eventEndAt: new Date(Date.now() + 86_400_000).toISOString(), eventState: 'scheduled', privateNote: null,
            notice: "Visible to the host, everyone going, and this node's operator.",
        });
    }
    if (u.pathname === '/api/community/members') return json([{ publicKey: BOB, callsign: 'Bob', role: 'member' }]);
    if (u.pathname === '/api/marketplace/transactions') return json([]);
    if (method === 'POST') return json({ success: true });
    return { status: 404, contentType: 'application/json', body: '{"error":"not here"}' };
}

/** Runs in the page: what is on the screen around an open chat. */
const MEASURE = () => {
    const shown = (el) => !!el && el.getClientRects().length > 0;
    const height = (el) => (shown(el) ? Math.round(el.getBoundingClientRect().height) : null);
    const thread = document.querySelector('[data-testid="chat-thread"]')
        ?? document.querySelector('[data-testid="event-chat"] > div.overflow-y-auto');
    return {
        nav: height(document.querySelector('[data-testid="mobile-bottom-nav"]')),
        header: height(document.querySelector('header')),
        side: shown(document.querySelector('aside')),
        messages: height(thread),
        days: document.querySelectorAll('[data-testid="chat-day"]').length,
        times: document.querySelectorAll('[data-testid="chat-system-time"]').length,
        sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
};

fs.mkdirSync(OUT_DIR, { recursive: true });
const server = await createServer({ configFile: path.join(PWA_DIR, 'vite.config.ts'), root: PWA_DIR, server: { port: 0 }, logLevel: 'error' });
await server.listen();
const base = `http://localhost:${server.httpServer.address().port}`;
const browser = await chromium.launch();
const failures = [];
const check = (ok, what) => { if (!ok) { failures.push(what); console.error(`  ✗ ${what}`); } };
const rows = [];

/** Opens a chat from the list by its name: a DM under Messages, an event chat under Groups. */
async function openChat(page, name, box) {
    if (name !== 'Bob') await page.locator('[data-testid="conversation-filter-chips"] button').filter({ hasText: 'Groups' }).click();
    await page.click(`text=${name}`);
    await page.waitForSelector(box, { timeout: 10_000 });
    await page.waitForTimeout(400);
}

async function open(look, width, height) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1.4, colorScheme: look === 'light' ? 'light' : 'dark', serviceWorkers: 'block' });
    await context.route('**/*', (route) => {
        const req = route.request();
        if (new URL(req.url()).pathname.startsWith('/api/')) return route.fulfill(answer(req.url(), req.method()));
        return route.continue();
    });
    const page = await context.newPage();
    page.on('dialog', (d) => d.dismiss());
    await page.addInitScript((l) => {
        try { localStorage.setItem('beanpool-theme-mode', l); } catch { /* private mode */ }
        document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '130%'; });
    }, look);
    await page.goto(`${base}/e2e/chat-full-page.html`, { waitUntil: 'load' });
    // Chat, from the bar below 768 px and from the side bar at it.
    await page.locator(width < 768 ? '[data-testid="mobile-bottom-nav"] button' : 'aside nav button').filter({ hasText: 'Chat' }).click({ timeout: 30_000 });
    await page.waitForSelector('[data-testid="conversation-filter-chips"]', { timeout: 30_000 });
    return { context, page };
}

try {
    for (const look of ['light', 'classic', 'dark']) {
        for (const [kind, name, box] of [['DM', 'Bob', 'textarea'], ['event chat', 'Working bee at the hall', '[data-testid="event-chat"] textarea']]) {
            const { context, page } = await open(look, 320, 569);
            const label = `${kind}, 320 × 569 × 1.3, ${look}`;
            const list = await page.evaluate(MEASURE);
            check(list.nav > 0 && list.header > 0, `${label}: the list has the bar and the header`);
            await openChat(page, name, box);
            const m = await page.evaluate(MEASURE);
            await page.screenshot({ path: path.join(OUT_DIR, `ch3-${kind.replace(' ', '-')}-320-${look}.png`) });
            check(m.nav === null, `${label}: the tab bar is drawn`);
            check(m.header === null, `${label}: the app header is drawn`);
            check(m.messages >= 400, `${label}: messages ${m.messages} px`);
            check(!m.sideways, `${label}: runs off sideways`);
            await page.fill(box, TYPED);
            await page.evaluate(() => history.back());
            await page.waitForSelector('[data-testid="conversation-filter-chips"]', { timeout: 10_000 });
            const after = await page.evaluate(MEASURE);
            check(after.nav > 0 && after.header > 0, `${label}: Back shows the list with the bar`);
            await openChat(page, name, box);
            const kept = await page.inputValue(box);
            check(kept === TYPED, `${label}: the draft came back as "${kept}"`);
            rows.push(`| ${label} | ${m.nav ?? 'none'} | ${m.header ?? 'none'} | ${m.messages} | ${m.days} / ${m.times} | ${after.nav > 0 ? 'list + bar' : 'NO'} | ${kept === TYPED ? 'yes' : 'NO'} |`);
            await context.close();
        }
        const { context, page } = await open(look, 768, 700);
        await page.click('text=Bob');
        await page.waitForSelector('textarea', { timeout: 10_000 });
        await page.waitForTimeout(400);
        const wide = await page.evaluate(MEASURE);
        await page.screenshot({ path: path.join(OUT_DIR, `ch3-DM-768-${look}.png`) });
        check(wide.side, `768, ${look}: no side bar`);
        check(wide.nav === null, `768, ${look}: the bottom bar is drawn`);
        rows.push(`| DM, 768 × 700, ${look} | ${wide.nav ?? 'none'} | ${wide.header ?? 'none'} | ${wide.messages} | ${wide.days} / ${wide.times} | side bar: ${wide.side ? 'yes' : 'NO'} | |`);
        await context.close();
    }
} finally {
    await browser.close();
    await server.close();
}

console.log('\n| Case | Tab bar px | App header px | Messages px | Day pills / system times | Back | Draft kept |');
console.log('|---|---|---|---|---|---|---|');
for (const r of rows) console.log(r);
console.log(`\nshots in ${OUT_DIR}`);
if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1); }
