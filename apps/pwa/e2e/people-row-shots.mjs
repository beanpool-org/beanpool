/* eslint-disable no-undef */
// (sweep N19 / W38, slices SM9 and SM11) People rows and Your garden on a small phone, in a real browser:
//   node apps/pwa/e2e/people-row-shots.mjs [--out <dir>]
//
// The real PeoplePage and garden screen (e2e/people-row-harness.tsx), every /api call answered here, nothing leaves the machine.
// 320 x 569 with text at 1.3x, light and dark. Every People row must be at most 64 px tall with its buttons beside the name,
// each button at least 44 x 44, the name on one line, whole or cut with an ellipsis, and nothing running sideways. The garden
// must open on the community's place: its zone, where it came from, and Change.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const argAt = (flag) => { const i = process.argv.indexOf(flag); return i > 0 ? process.argv[i + 1] : null; };
const OUT_DIR = path.resolve(argAt('--out') ?? path.join(PWA_DIR, 'e2e', 'screenshots', 'people-row'));
fs.mkdirSync(OUT_DIR, { recursive: true });
setTimeout(() => { console.error('\nStopped after 240 s, not finished.'); process.exit(2); }, 240_000).unref();

const failures = [];
const check = (ok, what) => { if (ok) console.log(`  ok ${what}`); else { failures.push(what); console.error(`  x ${what}`); } };

const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const key = (c) => c.repeat(64);
const NAMES = ['Tess', 'Bartholomew Featherstonehaugh', 'Jo', 'Marianne'];
const members = NAMES.map((callsign, i) => ({ publicKey: key(String(i + 1)), callsign, joinedAt: ago(9 + i * 40), invitedBy: '', inviteCode: '' }));
const friends = [members[0], members[1]].map((m) => ({ publicKey: m.publicKey, callsign: m.callsign, addedAt: ago(2), avatarUrl: null }));
const addedYou = [{ publicKey: members[1].publicKey, callsign: members[1].callsign, avatarUrl: null, addedAt: ago(1) }];
const home = { generatedAt: ago(0), profile: 'local', features: {}, me: { area: null }, layout: null, cards: { community: { name: 'Riverside', members: 5, place: { lat: -33.87, lng: 151.21 } } } };

const ANSWERS = {
    [`/api/friends/${key('a')}`]: friends,
    '/api/friends/added-you': { addedYou, more: 0 },
    '/api/community/members': members,
    '/api/home': home,
    '/api/community/info': { memberCount: 5, profile: 'local', features: {} },
};

const server = await createServer({ configFile: path.join(PWA_DIR, 'vite.config.ts'), root: PWA_DIR, server: { port: 0 }, optimizeDeps: { entries: ['e2e/people-row-harness.html'] }, logLevel: 'error' });
await server.listen();
const base = `http://localhost:${server.httpServer.address().port}/e2e/people-row-harness.html`;
const browser = await chromium.launch();

async function open(view, dark, ready) {
    const context = await browser.newContext({ viewport: { width: 320, height: 569 }, colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
    await context.addInitScript(([mode]) => {
        try { localStorage.setItem('beanpool-theme-mode', mode); } catch { /* the default theme is still a theme */ }
    }, [dark ? 'dark' : 'light']);
    await context.route('**/api/**', (route) => {
        const body = ANSWERS[new URL(route.request().url()).pathname];
        return route.fulfill({ status: body ? 200 : 404, contentType: 'application/json', body: JSON.stringify(body ?? { error: 'Not Found' }) }).catch(() => {});
    });
    await context.route('**/socket.io/**', (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    page.on('pageerror', (e) => failures.push(`page error: ${e}`));
    await page.goto(`${base}?view=${view}`, { waitUntil: 'load', timeout: 120_000 });
    await page.addStyleTag({ content: 'html { font-size: 130% !important; }' });
    await page.waitForSelector(ready, { timeout: 60_000 });
    await page.evaluate(() => new Promise((r) => setTimeout(r, 300)));
    return { context, page };
}

/** Each row's height, what its name does, and its buttons. */
const measure = (page, testid) => page.evaluate((id) => {
    const rows = id === 'added-you' ? document.querySelectorAll('[data-testid="added-you"] > li') : document.querySelectorAll(`[data-testid="${id}"]`);
    return Array.from(rows).map((row) => {
        const person = row.querySelector('button');
        const name = person.querySelector('[data-testid="person-name"]') ?? person.querySelector('strong') ?? person.querySelector('span span');
        const style = getComputedStyle(name);
        const p = person.getBoundingClientRect();
        return {
            height: Math.round(row.getBoundingClientRect().height * 10) / 10,
            name: name.textContent,
            nameWidth: Math.round(name.getBoundingClientRect().width),
            lines: Math.round(name.getBoundingClientRect().height / parseFloat(style.lineHeight)),
            cut: name.scrollWidth > name.clientWidth + 1,
            ellipsis: style.textOverflow === 'ellipsis',
            // An "added you" line's own words must still show under a long name: the box its sentence is cut to holds them.
            wordsShown: (() => {
                const box = name.parentElement.closest('span.line-clamp-2');
                if (!box) return true;
                const range = document.createRange();
                range.selectNodeContents(box);
                return Array.from(range.getClientRects()).every((r) => r.bottom <= box.getBoundingClientRect().bottom + 1);
            })(),
            actions: Array.from(row.querySelectorAll('button')).slice(1).map((b) => {
                const r = b.getBoundingClientRect();
                return { label: b.getAttribute('aria-label'), w: Math.round(r.width), h: Math.round(r.height), beside: r.top < p.bottom && r.left >= p.right - 1, inside: r.right <= window.innerWidth };
            }),
        };
    });
}, testid);

try {
    for (const dark of [false, true]) {
        const theme = dark ? 'dark' : 'light';
        for (const [view, testids] of [['community', ['community-row']], ['friends', ['added-you', 'friend-row']]]) {
            const { context, page } = await open(view, dark, `[data-testid="${testids.at(-1)}"]`);
            check(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), `${theme} ${view}: no sideways scroll`);
            for (const id of testids) {
                for (const row of await measure(page, id)) {
                    console.log(`    ${theme} ${id} "${row.name}": ${row.height} px, name ${row.nameWidth} px on ${row.lines} line(s)${row.cut ? ', cut' : ''}; ${row.actions.map((a) => `${a.w}x${a.h}${a.beside ? '' : ' NOT beside'}`).join(' ')}`);
                    check(row.height <= 64, `${theme} ${id} "${row.name}": at most 64 px (${row.height})`);
                    // "{name} added you" is a sentence, not a name: the name takes one line and the rest of the sentence shows.
                    check(row.wordsShown, `${theme} ${id} "${row.name}": nothing of its sentence is cut off`);
                    check(row.lines === 1 && (!row.cut || row.ellipsis), `${theme} ${id} "${row.name}": name on one line, whole or with an ellipsis`);
                    check(row.actions.length > 0 && row.actions.every((a) => a.beside && a.inside && a.w >= 44 && a.h >= 44), `${theme} ${id} "${row.name}": every button beside the name, at least 44 x 44`);
                }
            }
            await page.screenshot({ path: path.join(OUT_DIR, `${view}-320-${theme}.png`) });
            await context.close();
        }
        const { context, page } = await open('garden', dark, '[data-testid="garden-zone-line"], [data-testid="garden-no-zone"]');
        const shown = await page.locator('[data-testid="garden-main"]').innerText();
        check(shown.includes('Warm temperate · southern hemisphere') && shown.includes("From your community's place."), `${theme} garden: opens on the community's place`);
        check(await page.locator('[data-testid="garden-change"]').isVisible(), `${theme} garden: a Change button`);
        await page.screenshot({ path: path.join(OUT_DIR, `garden-320-${theme}.png`) });
        await context.close();
    }
} finally {
    await browser.close();
    await server.close();
}

console.log(failures.length ? `\n${failures.length} failed` : '\nAll checks passed');
process.exit(failures.length ? 1 : 0);
