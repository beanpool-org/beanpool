/* eslint-disable no-undef */
// (sweep N19 / W38, slices SM9 and SM11) People rows and Your garden on a small phone, in a real browser:
//   node apps/pwa/e2e/people-row-shots.mjs [--out <dir>]
//
// The real PeoplePage and garden screen (e2e/people-row-harness.tsx), every /api call answered here, nothing leaves the machine.
// 320 x 569 with text at 1.3x, light and dark. Every People row must be at most 64 px tall with its buttons beside the name,
// each button at least 44 x 44, the name on one line, whole or cut with an ellipsis, and nothing running sideways. The garden
// must open on the community's place: its zone, where it came from, and Change.
// Then "{name} added you" in all 25 languages at 320 to 412 px, at 100% and 130% text: every word of the sentence shows, clear of
// its button (in English alone it passed while German lost its verb).
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const LANGUAGES = ['en', 'ar', 'bn', 'de', 'el', 'es', 'fa', 'fil', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'ml', 'pt', 'ru', 'sw', 'ta', 'tr', 'uk', 'ur', 'vi', 'zh-Hans', 'zh-Hant'];

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(PWA_DIR);
const argAt = (flag) => { const i = process.argv.indexOf(flag); return i > 0 ? process.argv[i + 1] : null; };
const OUT_DIR = path.resolve(argAt('--out') ?? path.join(PWA_DIR, 'e2e', 'screenshots', 'people-row'));
fs.mkdirSync(OUT_DIR, { recursive: true });
setTimeout(() => { console.error('\nStopped after 420 s, not finished.'); process.exit(2); }, 420_000).unref();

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

const server = await createServer({ configFile: path.join(PWA_DIR, 'vite.config.ts'), root: PWA_DIR, server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { entries: ['e2e/people-row-harness.html'] }, logLevel: 'error' });
await server.listen();
// 127.0.0.1 both ways: "localhost" can reach another worktree's dev server on the same port, and measure its code.
const base = `http://127.0.0.1:${server.httpServer.address().port}/e2e/people-row-harness.html`;
const browser = await chromium.launch();

async function open(view, dark, ready, language = 'en') {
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
    await page.goto(`${base}?view=${view}&lang=${language}`, { waitUntil: 'load', timeout: 120_000 });
    // No transitions: after a resize, a button still on its way from its old width would be measured there.
    await page.addStyleTag({ content: 'html { font-size: 130% !important; } *, *::before, *::after { transition: none !important; }' });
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
            marks: row.hasAttribute('data-marks'),
            height: Math.round(row.getBoundingClientRect().height * 10) / 10,
            name: name.textContent,
            nameWidth: Math.round(name.getBoundingClientRect().width),
            lines: Math.round(name.getBoundingClientRect().height / parseFloat(style.lineHeight)),
            cut: name.scrollWidth > name.clientWidth + 1,
            ellipsis: style.textOverflow === 'ellipsis',
            // An "added you" line's own words must still show under a long name: the box its sentence is cut to holds them.
            wordsShown: (() => {
                if (id !== 'added-you') return true;
                const box = person.lastElementChild; // the sentence's own box
                const clip = getComputedStyle(box);
                if (clip.webkitLineClamp !== 'none' && box.scrollHeight > box.clientHeight + 1) return false;
                // Every word but the name's own: the name is meant to end in an ellipsis, so its hidden tail doesn't count.
                const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
                const rects = [];
                for (let node = walk.nextNode(); node; node = walk.nextNode()) {
                    if (name.contains(node) || !node.textContent.trim()) continue;
                    const range = document.createRange();
                    range.selectNodeContents(node);
                    rects.push(...range.getClientRects());
                }
                return rects.length > 0 && rects.every((r) => r.bottom <= p.bottom + 1 && r.left >= p.left - 1 && r.right <= p.right + 1);
            })(),
            actions: Array.from(row.querySelectorAll('button')).slice(1).map((b) => {
                const r = b.getBoundingClientRect();
                return { label: b.getAttribute('aria-label'), w: Math.round(r.width), h: Math.round(r.height), beside: r.top < p.bottom && (r.left >= p.right - 1 || r.right <= p.left + 1), // after it, on whichever side the language reads to
                    inside: r.left >= 0 && r.right <= window.innerWidth };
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
    // Short names stay whole in the rows with their dates, at 320 to 412 px (owed web walk 27 Dec: German at 360 read
    // "Wal…" and "Nov…" while 320 showed them whole, since the words came back by screen width).
    const short = ['Walk1411', 'Nova P'].map((callsign, i) => ({ publicKey: key(String(6 + i)), callsign, joinedAt: ago(9 + i * 40), invitedBy: '', inviteCode: '' }));
    ANSWERS['/api/community/members'] = short;
    const asFriends = short.map((m) => ({ publicKey: m.publicKey, callsign: m.callsign, addedAt: ago(2), avatarUrl: null }));
    ANSWERS['/api/friends/added-you'] = { addedYou: [], more: 0 };
    for (const language of ['en', 'de', 'fil', 'ta']) {
        for (const [view, id] of [['friends', 'friend-row'], ['community', 'community-row']]) {
            // Friends' rows hold 💬 and Remove; in the Community they are strangers, whose button is "+ Add".
            ANSWERS[`/api/friends/${key('a')}`] = view === 'friends' ? asFriends : [];
            const { context, page } = await open(view, false, `[data-testid="${id}"]`, language);
            for (const width of [320, 360, 390, 430, 600]) {
                await page.setViewportSize({ width, height: 700 });
                await page.evaluate(() => new Promise((r) => setTimeout(r, 200)));
                for (const row of await measure(page, id)) {
                    const lineCut = await page.evaluate(([testid, name]) => Array.from(document.querySelectorAll(`[data-testid="${testid}"]`))
                        .filter((r) => r.querySelector('[data-testid="person-name"]').textContent === name)
                        .some((r) => { const line = r.querySelector('[data-testid="person-name"]').nextElementSibling; return line.scrollWidth > line.clientWidth + 1; }), [id, row.name]);
                    const at = `${language} ${width} px ${id} "${row.name}"`;
                    check(!row.cut, `${at}: the name is whole`);
                    check(!lineCut || row.marks, `${at}: its date line is whole, or the buttons are already marks`);
                    check(row.actions.every((a) => a.beside && a.inside && a.w >= 44 && a.h >= 44), `${at}: every button beside the name, at least 44 x 44`);
                }
            }
            await context.close();
        }
    }
    ANSWERS['/api/community/members'] = members;
    ANSWERS[`/api/friends/${key('a')}`] = friends;

    // The sentence beside "Add back", a short name and a long one, in every language.
    ANSWERS['/api/friends/added-you'] = { addedYou: [members[3], members[1]].map((m) => ({ publicKey: m.publicKey, callsign: m.callsign, avatarUrl: null, addedAt: ago(1) })), more: 0 };
    let read = 0, tallest = 0;
    const sentences = new Set();
    const inOneLanguage = async (language) => {
        const { context, page } = await open('friends', false, '[data-testid="added-you"]', language);
        sentences.add(await page.locator('[data-testid="added-you"] > li').first().locator('button').first().innerText());
        for (const text of ['100%', '130%']) {
            await page.addStyleTag({ content: `html { font-size: ${text} !important; }` });
            for (const width of [320, 344, 360, 375, 390, 412]) {
                await page.setViewportSize({ width, height: 700 });
                for (const row of await measure(page, 'added-you')) {
                    read += 1; tallest = Math.max(tallest, row.height);
                    const at = `${language} ${width} px ${text} "${row.name}" (${row.height} px)`;
                    if (!row.wordsShown) failures.push(`${at}: part of "added you" is cut off`);
                    if (row.name === 'Marianne' && row.cut) failures.push(`${at}: a short name is cut`);
                    if (!row.actions.every((a) => a.beside && a.inside && a.w >= 44 && a.h >= 44)) failures.push(`${at}: the button is not beside the sentence, or under 44 x 44`);
                }
            }
        }
        await context.close();
    };
    const waiting = [...LANGUAGES];
    await Promise.all([1, 2, 3].map(async () => { while (waiting.length) await inOneLanguage(waiting.shift()); }));
    check(sentences.size === LANGUAGES.length, `added you: every language was shown (${sentences.size} different sentences of ${LANGUAGES.length})`);
    console.log(`  added you: ${read} rows read in ${LANGUAGES.length} languages, the tallest ${tallest} px`);
} finally {
    await browser.close();
    await server.close();
}

if (failures.length) console.error(failures.slice(0, 40).join('\n'));
console.log(failures.length ? `\n${failures.length} failed` : '\nAll checks passed');
process.exit(failures.length ? 1 : 0);
