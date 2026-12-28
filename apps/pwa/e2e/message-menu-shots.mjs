/**
 * Slice CH8 (DESIGN-chat-whatsapp-2612-fable.md §5.3): a message's menu, in a real Chromium layout, the real App. At 320 × 569
 * with 1.3x text and a finger, and at 1280 × 800 with a mouse, in each look, for a DM, a group's and an event's chat, it checks:
 *   1. no Reply, React, Copy, Edit, Delete, Remove or Report in the page until a menu is open;
 *   2. finger: a tap opens the menu, and so does a press and hold, on a link too; the lift that ends the hold leaves it open;
 *   3. mouse: a plain click opens nothing and words select by dragging; the arrow shows over the message and opens the menu, and so
 *      does a right-click;
 *   4. keyboard: Enter on the arrow opens it, Tab stays inside, Escape closes it;
 *   5. the menu: a sheet across the bottom at phone width, a small menu by the message on a wide screen, inside the chat's own
 *      column and never over the side menu, all on the screen,
 *      every row 48 px or more and every reaction 44 px or more both ways;
 *   6. closed by Escape, by a press beside it and by the browser's Back, the focus is on the message, the thread is where it was
 *      and the chat is still open; Reply leaves the cursor in the message box;
 *   7. a message taller than the window, its arrow scrolled off the top or the bottom: its menu, opened from its reactions, by a
 *      right-click or by Enter, is still all on the screen (review of #3564);
 *   8. a photo waiting in the DM: Escape closes a message's menu, or the chat's own, and the photo stays; the next one drops it.
 * Prints a table, photographs each, and exits non-zero on any failed check. Nothing here touches a BeanPool node.
 *
 *   node e2e/message-menu-shots.mjs [shots-dir]
 *
 * Run from apps/pwa: Tailwind reads its config from the working directory. Needs @beanpool/core built.
 */
/* global process, console, document, localStorage, URL, Buffer, innerWidth, innerHeight, matchMedia, getSelection, getComputedStyle, DataTransfer, File, ClipboardEvent, HTMLTextAreaElement, Event */
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { sealDmLine } from '@beanpool/core';
import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { answer } from './chat-full-page-answers.mjs';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const OUT_DIR = process.argv[2] ? path.resolve(process.argv[2]) : path.join(PWA_DIR, 'e2e', 'shots');

// The stand-in's chats and people (chat-full-page-answers.mjs), with lines of words in each: a finger needs something to hold.
const DM = 'c0ffee00-0000-4000-8000-0000000000d1', EVENT = 'c0ffee00-0000-4000-8000-0000000000e1', GROUP = 'c0ffee00-0000-4000-8000-0000000000a1';
const person = (seed) => { const s = new Uint8Array(32).fill(seed); return { key: bytesToHex(ed25519.getPublicKey(s)), seed: bytesToHex(s) }; };
const me = person(7), bob = person(9);
const LONG = 'The trays are ready on the back step. Come by after four, bring the twine if you have it, and the pots too; I will leave the gate open for you.';
// Past the window's height once "…more" has opened it, and the oldest, so nothing else here moves with it.
const TALL = Array.from({ length: 60 }, (_, i) => `Bed ${i + 1}: water it on Tuesday.`).join('\n');
const WORDS = [
    [bob, TALL], [bob, 'Could you help me with the raised beds on Saturday?'], [me, 'Of course! What time?'], [bob, LONG], [me, 'Nine suits me.'], [bob, 'Bring gloves.'],
    [me, LONG], [bob, 'The plan is at https://riverside.example/beds'], [me, 'Read it, thanks.'], [bob, 'See you at the hall'], [me, 'I sent this a while ago'], [bob, 'Lovely.'], [me, 'On my way'],
];
const linesOf = (chat) => {
    let after = null;
    return WORDS.map(([who, text], i) => {
        const id = crypto.randomUUID();
        // The last two are inside the 15 minutes; "I sent this a while ago" is past them, so its Edit is greyed.
        const left = WORDS.length - i;
        const at = new Date(Date.now() - (left > 2 ? left * 60 : left) * 60_000).toISOString();
        const body = chat === DM
            ? sealDmLine(text, { myEdPrivHex: who.seed, peerEdPubHex: (who === me ? bob : me).key, conversationId: DM }, { conversationId: DM, senderPubHex: who.key, messageId: id, after, at })
            : { ciphertext: Buffer.from(text).toString('base64'), nonce: 'plaintext-v1' };
        after = id;
        const metadata = chat !== EVENT && (text === TALL || text === 'See you at the hall') ? JSON.stringify({ reactions: [{ emoji: '👍', author: me.key }] }) : undefined;
        return { id, conversationId: chat, authorPubkey: who.key, authorCallsign: who === me ? 'Alice' : 'Bob', ...body, type: 'text', metadata, timestamp: at };
    });
};
const lines = { [DM]: linesOf(DM), [GROUP]: linesOf(GROUP), [EVENT]: linesOf(EVENT) };
function reply(url, method) {
    const res = answer(url, method);
    const chat = { [`/api/messages/${DM}`]: DM, [`/api/groups/${GROUP}/chat`]: GROUP, [`/api/marketplace/posts/${EVENT}/chat`]: EVENT }[new URL(url).pathname];
    if (!chat || method !== 'GET') return res;
    return { ...res, body: JSON.stringify({ ...JSON.parse(res.body), messages: lines[chat], ...(chat === EVENT ? { isHost: true } : {}) }) };
}

const NAMES = /^(Reply|React|Copy|Edit|Delete|Remove|Report)( |$)/;
/** In the page: the buttons that act on a message, the open menu, the thread's place and what has the focus. */
const LOOK = (names) => {
    const re = new RegExp(names);
    const box = (el) => { const b = el.getBoundingClientRect(); return { x: b.left, y: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
    const name = (el) => (el.getAttribute('aria-label') || el.textContent).trim();
    const menu = document.querySelector('[data-testid="message-menu"]');
    const bubble = [...document.querySelectorAll('[aria-expanded="true"][data-message-arrow]')][0]?.parentElement;
    let thread = document.querySelector('.bp-line');
    while (thread && !(/(auto|scroll)/.test(getComputedStyle(thread).overflowY) && thread.scrollHeight > thread.clientHeight)) thread = thread.parentElement;
    return {
        loose: [...document.querySelectorAll('button')].filter((b) => !menu?.contains(b) && re.test(name(b))).map(name),
        menu: menu && {
            ...box(menu), over: menu.scrollHeight - menu.clientHeight,
            rows: [...menu.querySelectorAll('[data-chat-menu-row]')].map((b) => ({ name: name(b), ...box(b) })),
            reactions: [...menu.querySelectorAll('[data-testid="message-menu-reactions"] button')].map((b) => ({ name: name(b), ...box(b) })),
        },
        bubble: bubble && box(bubble), top: Math.round(thread?.scrollTop ?? -1),
        focus: document.activeElement?.dataset?.testid ?? document.activeElement?.tagName, focusLine: document.activeElement?.closest?.('.bp-line')?.textContent ?? '',
        chat: !!document.querySelector('[data-testid="chat-back"]'),
        sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth, view: { w: innerWidth, h: innerHeight }, column: box(document.querySelector('main')),
    };
};

fs.mkdirSync(OUT_DIR, { recursive: true });
// An address, not `localhost`: Vite takes 0 as 5173, and another tree's server on 5173 of the other family would answer for it.
const server = await createServer({ configFile: path.join(PWA_DIR, 'vite.config.ts'), root: PWA_DIR, server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch();
const failures = [];
const check = (ok, what) => { if (!ok) { failures.push(what); console.error(`  ✗ ${what}`); } };
const table = [];

async function walk(look, phone) {
    const [width, height, text] = phone ? [320, 569, '130%'] : [1280, 800, '100%'];
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1.4, hasTouch: phone, isMobile: phone, colorScheme: look === 'light' ? 'light' : 'dark', serviceWorkers: 'block' });
    await context.route('**/*', (route) => (new URL(route.request().url()).pathname.startsWith('/api/') ? route.fulfill(reply(route.request().url(), route.request().method())) : route.continue()));
    const page = await context.newPage();
    page.on('pageerror', (e) => check(false, `${width} px, ${look}: page error: ${e.message}`));
    await context.routeWebSocket(/.*/, () => {});
    page.setDefaultTimeout(10_000);
    const opened = [];
    context.on('page', (p) => { if (p !== page) { opened.push(p.url()); void p.close(); } });
    await page.addInitScript(([l, t]) => {
        // As the app stores them (lib/useTheme.ts): 'dark' is Classic, 'night' is Dark.
        try { localStorage.setItem('beanpool-theme-mode', { light: 'light', classic: 'dark', dark: 'night' }[l]); } catch { /* private mode */ }
        document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = t; });
    }, [look, text]);
    await page.goto(`${base}/e2e/chat-full-page.html`, { waitUntil: 'load', timeout: 60_000 });
    if (phone) check(await page.evaluate(() => matchMedia('(hover: none)').matches), 'the phone has no hover');
    await page.locator(phone ? '[data-testid="mobile-bottom-nav"] button' : 'aside nav button').filter({ hasText: 'Chat' }).click({ timeout: 30_000 });
    const drawn = await page.evaluate(() => [document.documentElement.dataset.bpTheme ?? '', document.documentElement.classList.contains('dark')].join());
    check(drawn === { light: ',false', classic: ',true', dark: 'night,true' }[look], `${look} is drawn as "${drawn}"`);
    const cdp = await context.newCDPSession(page);
    const seen = () => page.evaluate(LOOK, NAMES.source);
    const pause = (ms = 250) => page.waitForTimeout(ms);

    for (const [kind, name] of [['DM', 'Bob'], ['group', 'Riverside garden'], ['event', 'Working bee at the hall']]) {
        const label = `${kind}, ${width} px, ${look}`;
        await page.waitForSelector('[data-testid="conversation-filter-chips"]', { timeout: 30_000 });
        await page.locator('[data-testid="conversation-filter-chips"] button').filter({ hasText: kind === 'DM' ? 'Messages' : 'Groups' }).click();
        await page.click(`text=${name}`);
        const line = (words) => page.locator('.bp-line').filter({ hasText: words });
        await line('On my way').waitFor({ timeout: 15_000 });
        await pause(700);
        // The stand-in's group is one its node doesn't lock, which opens at its oldest line (on main too): to the newest, as a member would.
        await line('On my way').evaluate((el) => el.scrollIntoView({ block: 'end' }));
        await pause();

        /** Where on a message to press: the middle of its first words. */
        const at = async (words) => {
            const b = await line(words).getByText(words, { exact: false }).last().boundingBox();
            return { x: Math.round(b.x + Math.min(b.width, 60) / 2), y: Math.round(b.y + Math.min(b.height, 20) / 2) };
        };
        const hold = async ({ x, y }) => {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
            await pause(700);
            const down = await seen();
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await pause(500);
            return down;
        };
        /** `far`: its message is not in the window at all, so the menu can't be by it. */
        const menuIs = (s, what, far = false) => {
            const m = s.menu;
            if (!m) { check(false, `${label}: ${what}: no menu`); return; }
            check(m.x >= 0 && m.y >= 0 && m.r <= s.view.w && m.b <= s.view.h + 1, `${label}: ${what}: the menu is not all on the screen (${Math.round(m.y)} to ${Math.round(m.b)} of ${s.view.h})`);
            if (phone) check(m.w === s.view.w && Math.abs(m.b - s.view.h) <= 1, `${label}: ${what}: not a sheet across the bottom`);
            else if (!far) check(m.w <= 360 && s.bubble && m.x < s.bubble.r + 24 && m.r > s.bubble.x - 24 && m.y < s.bubble.b + 24 && m.b > s.bubble.y - 24, `${label}: ${what}: not a small menu by its message`);
            if (!phone) check(m.x >= s.column.x && m.r <= s.column.r, `${label}: ${what}: from ${Math.round(m.x)} to ${Math.round(m.r)}, outside the chat's own column (${Math.round(s.column.x)} to ${Math.round(s.column.r)})`);
            const low = [...m.rows.filter((b) => b.h < 48), ...m.reactions.filter((b) => b.w < 44 || b.h < 44)];
            check(low.length === 0, `${label}: ${what}: too small: ${low.map((b) => `${b.name} ${Math.round(b.w)}×${Math.round(b.h)}`).join(', ')}`);
            check(m.reactions.length === (kind === 'event' ? 0 : 7), `${label}: ${what}: ${m.reactions.length} reactions`);
            check(!s.sideways, `${label}: ${what}: runs off sideways`);
        };
        /** Closed: the focus is on the message `words`, the thread is where it was and the chat is still there. */
        const closedOn = (s, was, words, how) => {
            check(!s.menu, `${label}: ${how} left the menu open`);
            check(s.focus === 'message-menu-toggle' && s.focusLine.includes(words), `${label}: after ${how} the focus is on ${s.focus} (${s.focusLine.slice(0, 30)})`);
            check(s.top === was, `${label}: ${how} moved the thread from ${was} to ${s.top}`);
            check(s.chat, `${label}: ${how} left the chat`);
        };

        const shut = await seen();
        check(shut.loose.length === 0, `${label}: ${shut.loose.length} of a message's actions in the page with no menu open: ${[...new Set(shut.loose)].join(', ')}`);
        await page.screenshot({ path: path.join(OUT_DIR, `ch8-${kind}-${width}-${look}.png`) });
        let s;
        if (phone) {
            const p = await at('On my way');
            await page.touchscreen.tap(p.x, p.y);
            await pause();
            s = await seen();
            menuIs(s, 'a tap');
            await page.screenshot({ path: path.join(OUT_DIR, `ch8-${kind}-${width}-${look}-menu.png`) });
            await page.touchscreen.tap(160, 20);
            await pause();
            closedOn(await seen(), shut.top, 'On my way', 'a press beside it');
            await line('The plan is at').evaluate((el) => el.scrollIntoView({ block: 'center' }));
            await pause();
            const was = (await seen()).top;
            const link = await line('The plan is at').locator('a').boundingBox();
            const down = await hold({ x: Math.round(link.x + 20), y: Math.round(link.y + 8) });
            check(!!down.menu, `${label}: a hold on a link opened no menu`);
            s = await seen();
            menuIs(s, 'a hold on a link, lifted');
            check(opened.length === 0, `${label}: the hold opened the link (${opened.join()})`);
            await page.goBack();
            await pause();
            closedOn(await seen(), was, 'The plan is at', 'Back');
            // A hold low on a long message whose top is out of view: its arrow is up there, and the thread must not follow it.
            await line(LONG.slice(0, 30)).last().evaluate((el) => { el.scrollIntoView({ block: 'start' }); let t = el; while (t.scrollHeight <= t.clientHeight || !/(auto|scroll)/.test(getComputedStyle(t).overflowY)) t = t.parentElement; t.scrollTop += 60; });
            await pause();
            const deep = (await seen()).top;
            const b = await line(LONG.slice(0, 30)).last().boundingBox();
            await hold({ x: Math.round(b.x + 40), y: Math.round(b.y + b.height - 30) });
            menuIs(await seen(), 'a hold low on a long message');
            await page.touchscreen.tap(160, 12);
            await pause();
            closedOn(await seen(), deep, 'The trays are ready', 'a press beside a long message\'s menu');
        } else {
            const p = await at('See you at the hall');
            await page.mouse.click(p.x, p.y);
            await pause(100);
            check(!(await seen()).menu, `${label}: a plain click opened the menu`);
            await page.mouse.move(p.x - 20, p.y); await page.mouse.down(); await page.mouse.move(p.x + 60, p.y, { steps: 5 }); await page.mouse.up();
            check(await page.evaluate(() => getSelection().toString().length) > 3, `${label}: dragging the mouse selected no words`);
            const arrow = line('See you at the hall').getByTestId('message-menu-toggle');
            const drawn = () => arrow.evaluate((el) => getComputedStyle(el).opacity);
            check(await drawn() === '1', `${label}: the arrow does not show under the mouse`);
            await page.screenshot({ path: path.join(OUT_DIR, `ch8-${kind}-${width}-${look}-arrow.png`) });
            await arrow.click();
            await pause();
            s = await seen();
            menuIs(s, 'the arrow');
            await page.screenshot({ path: path.join(OUT_DIR, `ch8-${kind}-${width}-${look}-menu.png`) });
            await page.keyboard.press('Escape');
            await pause();
            closedOn(await seen(), shut.top, 'See you at the hall', 'Escape');
            await page.mouse.move(5, 5);
            const q = await at('On my way');
            await page.mouse.click(q.x, q.y, { button: 'right' });
            await pause();
            menuIs(await seen(), 'a right-click near the bottom');
            await page.mouse.click(1200, 90);
            await pause();
            closedOn(await seen(), shut.top, 'On my way', 'a press beside it');

            // The tall message, opened in full, its end by the window's: its arrow is far above, and stays there.
            const tall = line('Bed 1: water it'), row = tall.locator('xpath=..');
            const arrowAt = () => tall.getByTestId('message-menu-toggle').evaluate((el) => Math.round(el.getBoundingClientRect().top));
            // The whole row, its reactions with it: a click on what is out of view would scroll the thread to it first.
            const show = async (block) => { await row.evaluate((el, b) => el.scrollIntoView({ block: b }), block); await pause(); };
            await show('end');
            await tall.getByRole('button', { name: '…more' }).click();
            await pause();
            await show('end');
            const deep = (await seen()).top;
            check(await arrowAt() < -300, `${label}: the tall message's arrow is not out of the window (${await arrowAt()})`);
            if (kind !== 'event') {
                const badge = row.getByRole('button', { name: /^Reactions:/ });
                for (const [how, open] of [['a click on the reactions of a tall message', () => badge.click()], ['Enter on the reactions of a tall message', async () => { await badge.evaluate((el) => el.focus({ preventScroll: true })); await page.keyboard.press('Enter'); }]]) {
                    const b = await badge.boundingBox();
                    await open();
                    await pause();
                    s = await seen();
                    menuIs(s, how);
                    check(s.menu && s.menu.y < b.y + b.height + 24 && s.menu.b > b.y - 24, `${label}: ${how}: the menu is not by them (${Math.round(s.menu?.y)} to ${Math.round(s.menu?.b)}, they are at ${Math.round(b.y)})`);
                    if (how.startsWith('a click')) await page.screenshot({ path: path.join(OUT_DIR, `ch8-${kind}-${width}-${look}-tall.png`) });
                    await page.keyboard.press('Escape');
                    await pause();
                    closedOn(await seen(), deep, 'Bed 1: water it', `Escape after ${how}`);
                }
            }
            const t = await tall.boundingBox();
            await page.mouse.click(Math.round(t.x + 40), Math.round(t.y + t.height - 60), { button: 'right' });
            await pause();
            menuIs(await seen(), 'a right-click low on a tall message');
            await page.keyboard.press('Escape');
            await pause();
            closedOn(await seen(), deep, 'Bed 1: water it', 'Escape on a tall message\'s menu');
            // The focus is on its arrow, above the window; then on a newer message's, below it.
            await page.keyboard.press('Enter');
            await pause();
            menuIs(await seen(), 'Enter, the arrow above the window');
            await page.keyboard.press('Escape');
            await line('I sent this a while ago').getByTestId('message-menu-toggle').evaluate((el) => el.focus({ preventScroll: true }));
            await show('start');
            const under = await page.evaluate(() => Math.round(document.activeElement.getBoundingClientRect().top - innerHeight));
            check(under > 0, `${label}: the newer message's arrow is not below the window (${under})`);
            await page.keyboard.press('Enter');
            await pause();
            menuIs(await seen(), 'Enter, the arrow below the window', true);
            await page.keyboard.press('Escape');
            await line('On my way').evaluate((el) => el.scrollIntoView({ block: 'end' }));
            await pause();
        }
        // By keyboard, on the member's own message past its 15 minutes: Edit is there, greyed, with why.
        await line('I sent this a while ago').getByTestId('message-menu-toggle').focus();
        await page.keyboard.press('Enter');
        await pause();
        s = await seen();
        menuIs(s, 'Enter');
        const names = s.menu?.rows.map((r) => r.name) ?? [];
        await page.screenshot({ path: path.join(OUT_DIR, `ch8-${kind}-${width}-${look}-menu-old.png`) });
        for (let i = 0; i < 14; i += 1) {
            await page.keyboard.press('Tab');
            if (!await page.evaluate(() => !!document.activeElement.closest('[data-testid="message-menu"]'))) { check(false, `${label}: Tab ${i + 1} left the menu`); break; }
        }
        await page.keyboard.press('Escape');
        await pause();
        check((await seen()).focusLine.includes('I sent this a while ago'), `${label}: Escape did not put the focus back on the message`);
        if (kind !== 'event') {
            await page.keyboard.press('Enter');
            await page.getByTestId('message-menu-reply').click();
            await pause();
            check((await seen()).focus === 'TEXTAREA' || await page.evaluate(() => document.activeElement.tagName === 'TEXTAREA'), `${label}: Reply left the cursor out of the message box`);
        }
        if (kind === 'DM') {
            const photo = page.getByTestId('chat-image-preview');
            await page.locator('textarea').evaluate((el) => {
                const data = new DataTransfer();
                data.items.add(new File([new Uint8Array(64)], 'beds.png', { type: 'image/png' }));
                el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
            });
            await photo.waitFor();
            const opens = { 'a message\'s menu': () => line('On my way').getByTestId('message-menu-toggle').focus().then(() => page.keyboard.press('Enter')), 'the chat\'s own menu': () => page.getByTestId('dm-chat-menu-toggle').click() };
            const menus = page.locator('[data-testid="message-menu"], [data-testid="chat-menu"]');
            for (const [what, open] of Object.entries(opens)) for (const typed of [false, true]) {
                await open();
                await menus.waitFor();
                // The page draws again under the open menu, as it does when a line comes in: its listener is then the later of the two.
                if (typed) await page.locator('textarea').evaluate((el) => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, `${el.value}.`); el.dispatchEvent(new Event('input', { bubbles: true })); });
                await page.keyboard.press('Escape');
                await pause();
                check(await menus.count() === 0 && await photo.count() === 1, `${label}: Escape on ${what}${typed ? ', the page drawn since' : ''}: menus ${await menus.count()}, photo waiting ${await photo.count()}`);
            }
            await page.keyboard.press('Escape');
            await pause();
            check(await photo.count() === 0, `${label}: Escape with no menu open left the photo waiting`);
        }
        table.push(`| ${label} | ${names.join(', ')} | ${s.menu ? `${Math.round(s.menu.w)} × ${Math.round(s.menu.h)}` : 'none'} | ${s.menu ? Math.round(Math.min(...s.menu.rows.map((r) => r.h))) : ''} | ${s.menu?.reactions.length ? `${s.menu.reactions[0].w.toFixed(1)} × ${Math.round(s.menu.reactions[0].h)}` : 'none'} | ${s.menu?.over > 1 ? `${s.menu.over} px` : 'no'} |`);
        await page.getByTestId('chat-back').click();
    }
    await context.close();
}

try {
    // Side by side: each is mostly waiting for the page to settle.
    await Promise.all(['light', 'classic', 'dark'].flatMap((look) => [walk(look, true), walk(look, false)]));
} finally {
    await browser.close();
    await server.close();
}
console.log('\n| Case | Rows, a message of mine past 15 minutes | Menu px | Least row px | A reaction px | Scrolls |');
console.log('|---|---|---|---|---|---|');
for (const r of table.sort()) console.log(r);
console.log(`\nshots in ${OUT_DIR}`);
if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1); }
console.log('✓ a message\'s menu: finger, mouse and keyboard, phone width and wide, in each look');
