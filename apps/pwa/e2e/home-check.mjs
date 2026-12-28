/**
 * The web Home (slice H3 of scratch/global-node/DESIGN-home-dashboard-fable.md) in headless Chromium at 320 px with 1.3x
 * text, against REAL nodes on this machine (e2e/home-node-harness.ts: the server's own GET /api/home, preferences route,
 * signature middleware and socket). The web app is built exactly as it ships and served by that node.
 *
 *   1. a member of a local community who never edited lands on Home (the card frame, scratch/home/CARD-FRAME-DESIGN-
 *      fable.md): one GET /api/home, the newcomer's cards, no sideways scroll, every control at least 44 px tall, axe
 *      clean (light and dark); a tap on an interest reorders the Market card in place and saves on the account; Add a
 *      card is a real dialog (axe clean in both themes, and a saved search's settings sheet too), and Your Beans added
 *      from it by keyboard goes first, under Needs you, read at once, kept on the account (another browser, a reload);
 *      "…" Remove takes a card away with one save and gives focus to the nearest card left; Arrange keeps the cards where
 *      they stand (axe clean, Escape gives focus back), and its Reset to defaults gives back the newcomer's list;
 *      with the node unreachable the kept answer is drawn and the page says so; Sign Out (Device
 *      Only) leaves no cached Home in the browser; the Tips card after First steps on tip 1, Next by keyboard draws the
 *      next one in place, says it and keeps focus, and the tip's text grows with the reader's text size;
 *   2. the cost (§5.4): the landing's requests against what the Market reads when it is opened, and an idle Home tab's
 *      traffic over a window with one doorbell (a new listing) in it, by Chromium's own byte counts;
 *   3. a visitor in the global lobby: Home first, the Join card, then the public cards from one unsigned read, axe clean;
 *      "Share my area" reads Home again from a rough point; the Market one tap away;
 *   4. a new member of the global node: Find your community first and pinned, no money cards on Home or in the picker,
 *      who joined as a count;
 *      the Tips card after First steps, from the worldwide community's own list;
 *   5. two tabs of one browser (PR #1479's second review): a card added in another browser is drawn at this one's next
 *      landing, and in a tab left open at its next read, with one more read at once. With her Home open in other tabs,
 *      Sign out of this browser, the delete at the last community and Force Clear & Re-Sync in one: a tab that hears it
 *      drops her Home at once (axe clean); one that hears nothing finds out at its first write. Nothing of hers is put
 *      back on disk by a Remove (1), a read in flight (2), or, on global, the next read, which would have gone out
 *      unsigned (3); after Force Clear a read from before it is never kept, and the other tab reads afresh with no tag.
 *      The third review: after Force Clear a Remove in a deaf tab puts back nothing it read before; and a restore with 12
 *      words in a welcome page that heard another tab's sign-out lands on that account's Home, its Market star saved;
 *   6. the delete at a community the web app was pointed at (two nodes, P and X): a Remove and a doorbell in tabs that
 *      heard nothing put nothing of her Home at X back under X, and file nothing of P's under X; both read P afresh.
 *
 *   7. Arrange at 320 px with 1.3x text, 768, 1280 and 1600, in both themes (DESIGN-home-arrange-in-place-fable.md, slice A1):
 *      Arrange is Home itself, so every card Home draws is in the same box in Arrange (±4 px, from the grid's corner), the
 *      strip of the cards with nothing to show, the tile and the community card stand after them, every body is quiet and a
 *      real click on a row reaches nothing; no two cards overlap and no gap opens, in Arrange or after Done; Tab walks the
 *      member's order (a quiet body has no stop); Done stays on screen; a band held enters; a move survives a reload.
 *      `HOME_ONLY=arrangeAcross`, `HOME_ARRANGE_WIDTHS=320,1000,1280` and `HOME_ARRANGE_THEMES=light` narrow it, and the pictures
 *      for its PR (HOME_SHOTS).
 *
 *   8. Drag in Arrange (slice A2, DESIGN-home-arrange-in-place-fable.md §2.2–§2.3): a card taken by its quiet body with the
 *      mouse and with a finger, motion on and reduced, at 1280 and 360 px: its band is carried under the pointer, the card
 *      stays in the grid dimmed where it will land, and the list saved (read back from the node) is the preview's; a reload
 *      holds it, the arrows still work, focus reads where the card landed; a swipe on a card scrolls and lifts nothing, a
 *      still finger lifts and the page then holds still; the band held on Home goes on as a drag; Escape, a blur and a
 *      cancelled finger save nothing; a tap is a tap; the fixed cards can't be lifted; the page scrolls near the edge; 20
 *      scripted drops at 1280 px count the ones landing a column over (design §5's stop). `HOME_ONLY=dragAcross`,
 *      `DRAG_PARTS=1,2,3,4,5`.
 *
 *   9. A chosen chat (DESIGN-home-chosen-chat-fable.md, slice C3): picked from Add a card → A chat, its last three lines
 *      opened in the browser (the member's own sealed lines by the node's `peer`), never in the kept Home; 320 × 1.3 and
 *      1280, light and dark. `HOME_ONLY=chatCard`.
 *
 * Fails on any sideways scroll, a control under 44 px, an axe violation, a document-policy violation, or a request to
 * any host but this machine.
 *
 * Run: pnpm --filter @beanpool/pwa home-check   (HOME_IDLE_S sets the idle window, 150 by default; HOME_ONLY=localMember,
 * globalNode runs only those parts)
 * Needs Chromium for Playwright once: pnpm --filter @beanpool/pwa exec playwright install --only-shell chromium
 */
/* global URL, URLSearchParams, console, process, setTimeout, document, window, indexedDB, localStorage, axe, Event, getComputedStyle -- Node, and the page's side of evaluate() */
import { defaultHomeLayout } from '@beanpool/core';
import { build } from 'vite';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_DIR = path.resolve(PWA_DIR, '../server');
process.chdir(PWA_DIR);

const SHOTS_DIR = process.env.HOME_SHOTS || path.join(os.tmpdir(), 'bp-home-shots');
const IDLE_S = Number(process.env.HOME_IDLE_S || 150);
const VIEW = { width: 320, height: 720 };
const TEXT_SCALE = 1.3;
const AXE = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

class Failure extends Error {}
const failures = [];
function check(ok, what) {
    if (ok) console.log(`  ✓ ${what}`);
    else { failures.push(what); console.error(`  ✗ ${what}`); }
}

/** A real Ed25519 key in the shape the web app keeps it (identity.ts): hex public key, hex PKCS8 private key. */
function memberIdentity(callsign) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return {
        publicKey: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex'),
        privateKey: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('hex'),
        callsign,
        createdAt: new Date().toISOString(),
    };
}

/**
 * An account made from 12 words, as the web app derives it (lib/mnemonic.ts, through tsx): the words, to restore it
 * through the welcome page, and its public key, to make it a member of the node first.
 */
async function wordsIdentity(callsign) {
    const { tsImport } = await import('tsx/esm/api');
    const m = await tsImport(path.join(PWA_DIR, 'src/lib/mnemonic.ts'), import.meta.url);
    const words = m.generateMnemonic();
    const { publicKeyHex } = await m.mnemonicToKeypair(words);
    return { publicKey: publicKeyHex, words, callsign };
}

// ---------- the node ----------

async function startNode(root, profile, members) {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), `bp-home-${profile}-data-`));
    const child = spawn(process.execPath, ['--import', 'tsx', '../pwa/e2e/home-node-harness.ts'], {
        cwd: SERVER_DIR,
        env: { ...process.env, BEANPOOL_DATA_DIR: dataDir, FIXTURE_ROOT: root, FIXTURE_PROFILE: profile, FIXTURE_MEMBERS: JSON.stringify(members) },
        stdio: ['pipe', 'pipe', 'pipe'],
    });
    const log = [];
    const waiting = new Map();
    let ready;
    const readyAt = new Promise((resolve, reject) => {
        ready = resolve;
        child.on('exit', (code) => reject(new Error(`the node exited (${code}) before it was ready:\n${log.slice(-30).join('\n')}`)));
    });
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
        if (line.startsWith('FIXTURE_READY ')) ready(JSON.parse(line.slice('FIXTURE_READY '.length)));
        else if (line.startsWith('FIXTURE_ANSWER ')) {
            const a = JSON.parse(line.slice('FIXTURE_ANSWER '.length));
            waiting.get(a.id)?.(a);
            waiting.delete(a.id);
        } else log.push(line);
    });
    readline.createInterface({ input: child.stderr }).on('line', (line) => log.push(line));
    const { port } = await readyAt;
    let n = 0;
    const ask = (req) => new Promise((resolve, reject) => {
        const id = ++n;
        waiting.set(id, (a) => (a.ok ? resolve(a.result) : reject(new Error(`node: ${a.error}`))));
        child.stdin.write(`${JSON.stringify({ id, ...req })}\n`);
    });
    const stop = async () => {
        child.kill('SIGTERM');
        await new Promise((r) => setTimeout(r, 300));
        if (child.exitCode === null) child.kill('SIGKILL');
        fs.rmSync(dataDir, { recursive: true, force: true });
    };
    return { child, port, ask, log, stop, origin: `https://localhost:${port}` };
}

// ---------- the browser ----------

/** Every request and socket frame, with Chromium's own byte counts (CDP Network). */
function recorder(cdp, origin) {
    const byId = new Map();
    const all = [];
    const frames = [];
    const headerBytes = (h) => Object.entries(h || {}).reduce((n, [k, v]) => n + k.length + String(v).length + 4, 0);
    cdp.on('Network.requestWillBeSent', (e) => {
        const u = new URL(e.request.url);
        const r = { id: e.requestId, at: Date.now(), method: e.request.method, url: e.request.url, origin: u.origin, path: u.pathname, search: u.search,
            signed: !!(e.request.headers['X-Public-Key'] || e.request.headers['x-public-key']),
            signer: e.request.headers['X-Public-Key'] || e.request.headers['x-public-key'] || null,
            tag: e.request.headers['If-None-Match'] ?? e.request.headers['if-none-match'] ?? null, up:e.request.method.length + e.request.url.length + 12 + headerBytes(e.request.headers) + (e.request.postData?.length ?? 0), status: null, down: 0, done: false };
        byId.set(e.requestId, r);
        all.push(r);
    });
    cdp.on('Network.requestWillBeSentExtraInfo', (e) => {
        const r = byId.get(e.requestId);
        if (r) r.up = r.method.length + r.url.length + 12 + headerBytes(e.headers);
    });
    cdp.on('Network.responseReceived', (e) => { const r = byId.get(e.requestId); if (r && r.status === null) r.status = e.response.status; });
    // The status on the wire: a revalidated answer is a 304 there, whatever the page is handed.
    cdp.on('Network.responseReceivedExtraInfo', (e) => { const r = byId.get(e.requestId); if (r) r.status = e.statusCode; });
    cdp.on('Network.loadingFinished', (e) => { const r = byId.get(e.requestId); if (r) { r.down = e.encodedDataLength; r.done = true; } });
    cdp.on('Network.loadingFailed', (e) => { const r = byId.get(e.requestId); if (r) { r.failed = e.errorText; r.done = true; } });
    cdp.on('Network.webSocketFrameSent', (e) => frames.push({ at: Date.now(), dir: 'up', bytes: (e.response?.payloadData ?? '').length }));
    cdp.on('Network.webSocketFrameReceived', (e) => frames.push({ at: Date.now(), dir: 'down', bytes: (e.response?.payloadData ?? '').length, data: (e.response?.payloadData ?? '').slice(0, 60) }));
    return {
        mark: () => Date.now(),
        since: (t, from = origin) => all.filter((r) => r.at >= t && r.origin === from),
        framesSince: (t) => frames.filter((f) => f.at >= t),
        others: () => all.filter((r) => r.origin !== origin && !r.url.startsWith('data:')),
    };
}

/** `installDismissed`: the install banner said no to for good (a device setting, kept across sign-out), so nothing covers a tap. */
async function openContext(browser, origin, { identity = null, dark = false, geolocation = null, installDismissed = false, calm = true, touch = false } = {}) {
    const context = await browser.newContext({
        viewport: VIEW, ignoreHTTPSErrors: true, reducedMotion: calm ? 'reduce' : 'no-preference', hasTouch: touch,
        ...(geolocation ? { geolocation, permissions: ['geolocation'] } : {}),
    });
    const seen = { violations: [], otherHosts: new Set() };
    await context.exposeBinding('__reportCspViolation', (_s, v) => { seen.violations.push(v); });
    await context.addInitScript(([mode, quiet]) => {
        document.addEventListener('securitypolicyviolation', (e) => {
            window.__reportCspViolation({ directive: e.effectiveDirective, blocked: e.blockedURI, at: `${e.sourceFile}:${e.lineNumber}` });
        });
        try {
            localStorage.setItem('beanpool-theme-mode', mode);
            if (quiet) localStorage.setItem('beanpool-install-dismissed-forever', '1');
        } catch { /* none */ }
    }, [dark ? 'dark' : 'light', installDismissed]);
    await context.route((url) => url.hostname !== 'localhost', (route) => {
        seen.otherHosts.add(new URL(route.request().url()).hostname);
        return route.abort();
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    const net = recorder(cdp, origin);
    if (identity) await putIdentity(page, origin, identity);
    return { context, page, net, seen };
}

/** The key goes where the web app keeps it (identity.ts), from a page of this origin; then the app opens. */
async function putIdentity(page, origin, identity) {
    await page.goto(`${origin}/app`, { waitUntil: 'load' });
    await page.evaluate((id) => new Promise((resolve, reject) => {
        const open = indexedDB.open('beanpool-identity', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('keys');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const tx = open.result.transaction('keys', 'readwrite');
            tx.objectStore('keys').put(id, 'sovereign-identity');
            tx.oncomplete = () => { open.result.close(); resolve(); };
            tx.onerror = () => reject(tx.error);
        };
    }), identity);
}

/**
 * Another tab of the same browser (one context: one localStorage, one IndexedDB), its requests recorded. `deaf`: a tab
 * that hears nothing of another tab's sign-out or clear (no BroadcastChannel, no `storage` event), as a frozen or busy
 * tab may miss them; it can only find out by checking before it reads or writes (lib/account-epoch.ts).
 */
async function openTab(context, origin, { deaf = false } = {}) {
    const page = await context.newPage();
    if (deaf) {
        await page.addInitScript(() => {
            window.BroadcastChannel = undefined;
            const add = window.addEventListener.bind(window);
            window.addEventListener = (type, ...rest) => (type === 'storage' ? undefined : add(type, ...rest));
        });
    }
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    return { page, net: recorder(cdp, origin) };
}

/**
 * The page's next GET /api/home is answered by the node at once (signed, as the page sent it) but handed to the page only
 * on `release()`: a read still out, as on a 2G phone. `fetched` resolves with the node's status once it answered.
 * It is asked without the page's tag, so the node sends her whole answer (a 200, as when something changed), never a
 * 304 that would leave the page nothing to keep.
 */
async function holdNextHomeRead(page) {
    let release;
    const released = new Promise((r) => { release = r; });
    let fetched;
    const answered = new Promise((r) => { fetched = r; });
    let held = false;
    await page.route('**/api/home*', async (route) => {
        if (held || route.request().method() !== 'GET') return route.continue();
        held = true;
        const headers = { ...route.request().headers() };
        delete headers['if-none-match'];
        const response = await route.fetch({ headers });
        // Marked, so a copy of it kept anywhere can be told from a fresh one with the same contents.
        const body = response.status() === 200 ? JSON.stringify({ ...(await response.json()), heldFromBefore: true }) : await response.text();
        fetched(response.status());
        await released;
        await route.fulfill({ response, body }).catch(() => { /* the page went meanwhile */ });
    });
    return { fetched: answered, release: () => release() };
}

/** Home asks again now, as it does once the member's notices are put away (lib/home-cards.ts NOTICES_SEEN_EVENT). */
const ringHome = (page) => page.evaluate(() => window.dispatchEvent(new Event('beanpool:notices-seen')));

/** Every key in Home's store in this browser (lib/home-cache.ts), `[]` when there is none; never makes the database. */
const homeEntries = (page) => page.evaluate(async () => {
    if (!(await indexedDB.databases()).some((d) => d.name === 'beanpool-home')) return [];
    return new Promise((resolve) => {
        const open = indexedDB.open('beanpool-home');
        open.onsuccess = () => {
            const db = open.result;
            if (!db.objectStoreNames.contains('answers')) { db.close(); resolve([]); return; }
            const store = db.transaction('answers').objectStore('answers');
            const keys = store.getAllKeys();
            const values = store.getAll();
            values.onsuccess = () => { db.close(); resolve(keys.result.map((k, i) => ({ key: String(k), etag: values.result[i]?.etag ?? null, text: JSON.stringify(values.result[i]?.answer ?? null) }))); };
            values.onerror = () => { db.close(); resolve([{ key: '(unreadable)' }]); };
        };
        open.onerror = () => resolve([{ key: '(unopenable)' }]);
    });
});

/** Settings → Sign out of this browser, up to its last button: with no way back kept, past the question behind the quiet link. */
async function openSignOut(page) {
    await page.getByTestId('settings-index-leaving').click();
    await page.getByRole('button', { name: /Sign out of this browser/ }).click();
    const last = page.getByTestId('sign-out-sign-out');
    const anyway = page.getByTestId('sign-out-leave-anyway');
    await last.or(anyway).first().waitFor({ timeout: 15_000 });
    if (await anyway.isVisible()) await anyway.click();
}

/** Settings → Sign out of this browser → Sign out, in `page`. Returns when it was confirmed, and the reload that follows. */
async function signOutIn(page) {
    await page.getByRole('button', { name: 'Settings' }).first().click();
    await openSignOut(page);
    const reloaded = page.waitForEvent('load', { timeout: 15_000 });
    const at = Date.now();
    await page.getByTestId('sign-out-sign-out').click();
    return { at, reloaded };
}

async function scaleText(page) {
    await page.addStyleTag({ content: `html { font-size: ${TEXT_SCALE * 100}% !important; }` });
}

async function land(page, origin) {
    const t = Date.now();
    await page.goto(`${origin}/app`, { waitUntil: 'load' });
    await scaleText(page);
    return t;
}

async function noSideScroll(page, where) {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(over <= 1, `${where}: no sideways scroll at 320 px with 1.3x text${over > 1 ? ` (it scrolls ${over}px)` : ''}`);
}

/** Every control inside `selector` at least 44 px tall (and 44 wide where it is an icon), as §8 asks of the web. */
async function touchTargets(page, selector, where) {
    const small = await page.evaluate((sel) => {
        const root = document.querySelector(sel);
        if (!root) return ['(nothing there)'];
        return Array.from(root.querySelectorAll('button, a[href], [role="switch"]'))
            .filter((el) => el.getClientRects().length > 0 && !el.closest('.sr-only'))
            .map((el) => ({ el, r: el.getBoundingClientRect() }))
            .filter(({ r }) => r.height < 43.5 || r.width < 43.5)
            .map(({ el, r }) => `${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)} ${Math.round(r.width)}×${Math.round(r.height)}`);
    }, selector);
    check(small.length === 0, `${where}: every control at least 44 × 44 px${small.length ? ` (small: ${small.join('; ')})` : ''}`);
}

async function axeClean(page, selector, where) {
    if (!(await page.evaluate(() => typeof window.axe !== 'undefined'))) await page.evaluate(AXE);
    const result = await page.evaluate((sel) => axe.run(document.querySelector(sel), {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
        rules: { region: { enabled: false } },
    }).then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, sample: v.nodes[0]?.target?.join(' '), summary: v.nodes[0]?.failureSummary?.split('\n').slice(0, 2).join(' ') }))), selector);
    check(result.length === 0, `${where}: axe finds nothing${result.length ? `: ${JSON.stringify(result)}` : ''}`);
}

/**
 * A picture of the whole page: Home scrolls inside <main>, so the window is made tall enough for all of it, then put
 * back. Cut into parts of at most 1,800 px (`name-1.png`, `name-2.png`, …), a size any image viewer takes whole.
 */
const SHOT_PART = 1800;
async function shot(page, name, { window = false } = {}) {
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    // A dialog sits at the bottom of the window: drawn as the member sees it, at 320 × 720.
    if (window) return page.screenshot({ path: path.join(SHOTS_DIR, `${name}.png`) });
    const tall = await page.evaluate(() => {
        const main = document.querySelector('main');
        return main ? Math.ceil(main.scrollHeight + main.getBoundingClientRect().top + 90) : 0;
    });
    const height = Math.min(Math.max(tall, VIEW.height), 9000);
    if (height > VIEW.height) await page.setViewportSize({ width: VIEW.width, height });
    for (let i = 0, y = 0; y < height; i++, y += SHOT_PART) {
        await page.screenshot({ path: path.join(SHOTS_DIR, `${name}-${i + 1}.png`), clip: { x: 0, y, width: VIEW.width, height: Math.min(SHOT_PART, height - y) } });
    }
    if (height > VIEW.height) await page.setViewportSize(VIEW);
}

/** Every tab's label whole at 320 px with 1.3x text (design §9: "no clipped label on the tabs"). */
async function tabLabelsWhole(page, navTestId, where) {
    const cut = await page.evaluate((id) => Array.from(document.querySelectorAll(`[data-testid="${id}"] button > div > span:last-child`))
        .filter((el) => el.scrollWidth > el.clientWidth + 0.5)
        .map((el) => `${el.textContent} (${el.scrollWidth} > ${el.clientWidth})`), navTestId);
    check(cut.length === 0, `${where}: every tab label whole${cut.length ? ` (cut: ${cut.join(', ')})` : ''}`);
}

const cardIds = (page) => page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="home-page"] [data-testid^="home-card-"]'))
    .map((e) => e.getAttribute('data-testid').replace('home-card-', '')).filter((id) => id !== 'menu'));
const marketRows = (page) => page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="home-card-market"] [data-testid="home-market-item"]'))
    .map((e) => e.getAttribute('aria-label')));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function summarise(reqs) {
    const byPath = {};
    for (const r of reqs) {
        const k = `${r.method} ${r.path}`;
        byPath[k] ??= { n: 0, statuses: [], down: 0, up: 0 };
        byPath[k].n++;
        byPath[k].statuses.push(r.status);
        byPath[k].down += r.down;
        byPath[k].up += r.up;
    }
    return byPath;
}
function printRequests(title, reqs) {
    const s = summarise(reqs);
    console.log(`    ${title}: ${reqs.length} request(s), ${reqs.reduce((n, r) => n + r.down, 0).toLocaleString('en')} B down, ~${reqs.reduce((n, r) => n + r.up, 0).toLocaleString('en')} B up`);
    for (const [k, v] of Object.entries(s)) console.log(`      ${v.n} × ${k}  [${v.statuses.join(',')}]  ${v.down.toLocaleString('en')} B down`);
}

/**
 * The Tips card on a new member's Home (scratch/home/TIPS-DESIGN-fable.md §6 item 6): tip 1, right after First steps;
 * Next by keyboard draws the next tip in the same place, says it on the live line, and keeps focus on the same button;
 * and the tip's text follows the reader's text size (PR #1694 review 4: a fixed 15 px stayed smaller than every line).
 */
async function tipsCardChecks(page, where) {
    const card = page.getByTestId('home-card-tips');
    const caption = async () => (await card.getByRole('heading').first().textContent())?.trim();
    const first = await caption();
    check(/^Tips · 1 of \d+$/.test(first ?? ''), `${where}: the Tips card starts at tip 1 (${first})`);
    const sizes = await page.evaluate(() => {
        const px = (el) => (el ? parseFloat(getComputedStyle(el).fontSize) : 0);
        return { tip: px(document.querySelector('[data-testid="home-tip-text"]')), root: px(document.documentElement) };
    });
    check(sizes.tip >= sizes.root * 0.9375 - 0.1, `${where}: the tip's text grows with the reader's text size (${sizes.tip} px with the page at ${sizes.root} px)`);
    const next = card.getByRole('button', { name: 'Next tip' });
    await next.focus();
    await page.keyboard.press('Enter');
    const second = await caption();
    const tipText = (await card.getByTestId('home-tip-text').textContent())?.trim() ?? '';
    const live = (await page.getByTestId('home-live').textContent())?.trim() ?? '';
    const focusKept = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'home-tips-next');
    check(/^Tips · 2 of \d+$/.test(second ?? '') && live === tipText && tipText.length > 0 && focusKept,
        `${where}: Next by keyboard draws tip 2 in place, says it, and keeps focus on Next (${second}; said: ${live === tipText ? 'the tip' : JSON.stringify(live)}; focus ${focusKept ? 'kept' : 'lost'})`);
}

// ---------- 1 and 2: a member of a local community ----------

/**
 * 9. A chosen chat (DESIGN-home-chosen-chat-fable.md §2, slice C3), against a real node: Ana picks her direct chat with
 * Kofi from Add a card → A chat (a real dialog, axe clean), and the card shows its last three lines, opened in the
 * browser: Kofi's line, sealed to a key this test doesn't hold, as "🔒 Message"; her own two, sealed by her key to his,
 * as "You, …: <words>" (the node's `peer` is the only way the browser knows Kofi's key, since he wrote none of them in
 * words it can open). Her words never reach the Home cache in IndexedDB. No sideways scroll, every control 44 px, axe
 * clean, at 320 px with 1.3x text and at 1280, light and dark; the pictures for the PR (HOME_SHOTS). `HOME_ONLY=chatCard`.
 */
async function chatCard(browser, root) {
    const ana = memberIdentity('Ana');
    const wren = memberIdentity('Wren');
    const node = await startNode(root, 'local', [{ publicKey: ana.publicKey, callsign: 'Ana', joinedDaysAgo: 30 }, { publicKey: wren.publicKey, callsign: 'Wren', joinedDaysAgo: 20 }]);
    console.log(`\nA chosen chat on ${node.origin}; Ana pins her chat with Wren:`);
    try {
        // A direct chat of two real keys, as the node stores one, and three lines sealed in it as the apps seal them.
        const dmId = crypto.randomUUID();
        await node.ask({ op: 'sql', params: [dmId, wren.publicKey, new Date(Date.now() - 3600_000).toISOString()],
            sql: "INSERT INTO conversations (id, type, post_id, name, created_by, created_at) VALUES (?, 'dm', NULL, NULL, ?, ?)" });
        for (const pk of [ana.publicKey, wren.publicKey]) {
            await node.ask({ op: 'sql', params: [dmId, pk], sql: 'INSERT INTO conversation_participants (conversation_id, public_key) VALUES (?, ?)' });
        }
        const { sealDmLine } = await import('@beanpool/core');
        const said = [[wren, 'Who has a ladder I could borrow this week?'], [ana, 'Mine is at the shed, come by after four'], [ana, 'Bring the long one back on Sunday please']];
        for (const [i, [by, text]] of said.entries()) {
            const id = crypto.randomUUID();
            const peer = by === ana ? wren : ana;
            const s = sealDmLine(text, { myEdPrivHex: by.privateKey, peerEdPubHex: peer.publicKey, conversationId: dmId }, { senderPubHex: by.publicKey, messageId: id });
            await node.ask({ op: 'sql', params: [id, dmId, by.publicKey, s.ciphertext, s.nonce, new Date(Date.now() - (3 - i) * 600_000).toISOString()],
                sql: "INSERT INTO messages (id, conversation_id, author_pubkey, ciphertext, nonce, type, timestamp) VALUES (?, ?, ?, ?, ?, 'text', ?)" });
        }
        for (const dark of [false, true]) {
            const theme = dark ? 'dark' : 'light';
            const { context, page } = await openContext(browser, node.origin, { identity: ana, dark, installDismissed: true });
            try {
                await land(page, node.origin);
                await page.getByTestId('home-card-community').waitFor({ timeout: 30_000 });
                // Light: Add a card → A chat. Dark (the card is on her account by then): its "…" → Settings…, the same list.
                const pinnedAlready = await page.locator('[data-testid^="home-card-chat-"]').first().waitFor({ timeout: 8_000 }).then(() => true, () => false);
                {
                    if (pinnedAlready) {
                        await page.locator('[data-testid^="home-card-chat-"]').first().getByTestId('home-card-menu').click();
                        await page.getByTestId('home-menu-settings').click();
                    } else {
                        await page.getByTestId('home-add-open').click();
                        await page.getByTestId('home-add-chat').click();
                    }
                    const dialog = page.getByTestId('home-settings-dialog');
                    await dialog.getByTestId('home-chat-row').first().waitFor({ timeout: 15_000 });
                    const rows = await dialog.getByTestId('home-chat-row').allInnerTexts();
                    check(rows.some((r) => /Wren/.test(r)) && rows.some((r) => /Garden group/.test(r)), `the chat list: her group and Wren (${rows.map((r) => r.replace(/\s+/g, ' ')).join(' | ')})`);
                    await touchTargets(page, '[data-testid="home-settings-dialog"]', `the chat list (${theme})`);
                    await axeClean(page, '[data-testid="home-settings-dialog"]', `the chat list (${theme})`);
                    await shot(page, `9-chat-list-320-${theme}`, { window: true });
                    if (pinnedAlready) {
                        check(/Wren[\s\S]*On Home/.test(rows.find((r) => /Wren/.test(r)) ?? ''), 'in Settings…, the chat on Home says On Home');
                        await dialog.getByTestId('home-settings-dialog-done').click();
                    } else {
                        await dialog.getByTestId('home-chat-choose').filter({ hasText: 'Wren' }).click();
                    }
                }
                const card = page.locator('[data-testid^="home-card-chat-"]').first();
                await card.getByTestId('home-chat-line').nth(2).waitFor({ timeout: 15_000 });
                const lines = await card.getByTestId('home-chat-line').allInnerTexts();
                check(lines.length === 3 && /^Wren, .+: Who has a ladder I could borrow this week\?$/.test(lines[0]) && /^You, .+: Mine is at the shed, come by after four$/.test(lines[1])
                    && /^You, .+: Bring the long one back on Sunday please$/.test(lines[2]), `the card's three lines, oldest first, opened in the browser, hers as "You" (${lines.join(' | ')})`);
                check(/Wren/.test(await card.getByTestId('home-chat-name').innerText()), 'the card is named for Wren');
                const cached = await page.evaluate(() => new Promise((resolve) => {
                    const out = [];
                    const open = indexedDB.open('beanpool-home');
                    open.onerror = () => resolve('');
                    open.onsuccess = () => {
                        const db = open.result;
                        const names = Array.from(db.objectStoreNames);
                        if (!names.length) { db.close(); resolve(''); return; }
                        const tx = db.transaction(names, 'readonly');
                        for (const n of names) { const r = tx.objectStore(n).getAll(); r.onsuccess = () => out.push(JSON.stringify(r.result)); }
                        tx.oncomplete = () => { db.close(); resolve(out.join('\n')); };
                    };
                }));
                check(/"chat-[a-z0-9]+"/.test(cached) && !cached.includes('Mine is at the shed') && !cached.includes('Bring the long one') && !cached.includes('Who has a ladder'),
                    `the kept copy of Home holds the chat card, its lines still sealed: the words opened are in no copy kept in the browser (${cached.length} chars kept)`);
                await noSideScroll(page, `a chosen chat (${theme})`);
                await touchTargets(page, '[data-testid^="home-card-chat-"]', `a chosen chat (${theme})`);
                await axeClean(page, '[data-testid^="home-card-chat-"]', `a chosen chat (${theme})`);
                // The name as big as the member's text: at 1.3x it is never smaller than the lines under it.
                const sizes = await card.evaluate((el) => ({
                    name: parseFloat(getComputedStyle(el.querySelector('[data-testid="home-chat-name"]')).fontSize),
                    line: parseFloat(getComputedStyle(el.querySelector('[data-testid="home-chat-line"]')).fontSize),
                }));
                check(sizes.name > sizes.line, `the chat's name is larger than its lines at 1.3x text (${sizes.name} px over ${sizes.line} px)`);
                fs.mkdirSync(SHOTS_DIR, { recursive: true });
                // The whole card, under the header and above the tab bar: the page taller for the picture, then put back.
                await page.setViewportSize({ width: VIEW.width, height: 1400 });
                await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
                await card.screenshot({ path: path.join(SHOTS_DIR, `9-chat-card-320-${theme}.png`) });
                await page.setViewportSize(VIEW);
                await page.setViewportSize({ width: 1280, height: 900 });
                await wait(500);
                await axeClean(page, '[data-testid^="home-card-chat-"]', `a chosen chat at 1280 (${theme})`);
                await page.screenshot({ path: path.join(SHOTS_DIR, `9-chat-home-1280-${theme}.png`) });
                await page.setViewportSize(VIEW);
            } finally {
                await context.close();
            }
        }
    } finally {
        await node.stop();
    }
}

async function localMember(browser, root) {
    const ana = memberIdentity('Ana');
    const node = await startNode(root, 'local', [{ publicKey: ana.publicKey, callsign: 'Ana', joinedDaysAgo: 1 }]);
    console.log(`\nA local node on ${node.origin}; Ana, a member since yesterday:`);
    try {
        const { context, page, net, seen } = await openContext(browser, node.origin, { identity: ana });
        const t0 = await land(page, node.origin);
        await page.getByTestId('home-card-community').waitFor({ timeout: 30_000 });
        await wait(6_000); // the socket's first sync, and any re-read it might cause, have their turn
        const landing = net.since(t0);
        const homeReads = landing.filter((r) => r.path === '/api/home');
        check(homeReads.length === 1, `the landing reads Home once (${homeReads.length} × GET /api/home, ${homeReads.map((r) => r.status).join(',')})`);
        check(homeReads.every((r) => r.signed), 'the read is signed by the member');
        printRequests('landing on Home', landing.filter((r) => r.path.startsWith('/api/')));

        // She never edited: the newcomer's list (core's defaultCards), Needs you first and her community's card last.
        const ids = await cardIds(page);
        check(JSON.stringify(ids) === JSON.stringify(['needs', 'steps', 'tips', 'interests', 'market', 'events', 'community']),
            `the newcomer's cards, top down: ${ids.join(' · ')}`);
        await tipsCardChecks(page, 'a member\'s Home');
        const needs = await page.getByTestId('home-card-needs').innerText();
        check(/Unread message from Kofi/.test(needs) && /Vote closes (tonight|today|tomorrow).*compost bay/i.test(needs), `Needs you says what waits, in words (${needs.replace(/\s+/g, ' ').slice(0, 120)})`);
        await noSideScroll(page, 'a member\'s Home');
        await tabLabelsWhole(page, 'mobile-bottom-nav', 'the six tabs');
        await touchTargets(page, '[data-testid="home-page"]', 'a member\'s Home');
        await axeClean(page, '[data-testid="home-page"]', 'a member\'s Home (light)');
        await shot(page, '1-member-home');

        // Interests: the Market card reorders in place, the same second; saved on the account.
        const before = await marketRows(page);
        const saved = page.waitForRequest((r) => r.url().endsWith('/api/members/preferences') && r.method() === 'POST' && /"interests":\["food"\]/.test(r.postData() || ''));
        await page.getByTestId('home-interest-food').click();
        const after = await marketRows(page);
        check(/Sourdough/.test(after[0] ?? '') && after.length === before.length, `a tap on Food puts the food listing first, nothing dropped (${after[0]})`);
        await saved;
        check(true, 'the interests are saved on the account (POST /api/members/preferences)');

        // Add a card, by keyboard (CARD-FRAME §1.2, §5.2 item 17): the picker is a real dialog; Your Beans goes first,
        // under Needs you; it is said, focus goes to its "…", and Home is read again at once with it in cards=.
        const layoutPost = () => page.waitForResponse((r) => r.url().endsWith('/api/members/preferences') && r.request().method() === 'POST' && /home\.layout/.test(r.request().postData() || ''));
        const addOpen = page.getByTestId('home-add-open');
        await addOpen.scrollIntoViewIfNeeded();
        await addOpen.focus();
        await page.keyboard.press('Enter');
        const picker = page.getByRole('dialog', { name: 'Add a card' });
        await picker.waitFor();
        check(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="home-add-dialog"]')), 'Add a card opens a dialog with focus inside it');
        await noSideScroll(page, 'Add a card');
        await touchTargets(page, '[data-testid="home-add-dialog"]', 'Add a card');
        await axeClean(page, '[data-testid="home-add-dialog"]', 'Add a card (light)');
        await shot(page, '2-member-add-a-card', { window: true });
        const listed = await picker.locator('[data-testid^="home-add-row-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').replace('home-add-row-', '')));
        check(['beans', 'pulse', 'decide', 'groups', 'joined', 'search'].every((t) => listed.includes(t)) && !listed.includes('find') && !(await picker.getByText(/locked/i).count()),
            `the picker lists this node's cards, none locked (${listed.join(' · ')})`);
        check(!!(await picker.getByTestId('home-add-on-market').count()), 'a card already on Home says "On Home", with no Add');
        // A saved search's settings sheet (Add → its words → Add to Home), axe clean; Escape goes back to the picker.
        await picker.getByTestId('home-add-search').click();
        const sheet = page.getByRole('dialog', { name: 'A saved search' });
        await sheet.waitFor();
        await noSideScroll(page, 'a saved search\'s settings');
        await touchTargets(page, '[data-testid="home-settings-dialog"]', 'a saved search\'s settings');
        await axeClean(page, '[data-testid="home-settings-dialog"]', 'a saved search\'s settings (light)');
        await shot(page, '2-member-search-settings', { window: true });
        await page.keyboard.press('Escape');
        await picker.waitFor();
        const addBeans = picker.getByRole('button', { name: 'Add Your Beans to Home' });
        await addBeans.focus();
        const addAt = net.mark();
        const added = layoutPost();
        await page.keyboard.press('Enter');
        await added;
        await picker.waitFor({ state: 'detached' });
        await page.getByTestId('home-card-beans').waitFor({ timeout: 8_000 }).catch(() => {});
        await wait(1_000);
        const afterAdd = await cardIds(page);
        check(afterAdd[0] === 'needs' && afterAdd[1] === 'beans', `Your Beans goes first, under Needs you (${afterAdd.join(' · ')})`);
        const addReads = net.since(addAt).filter((r) => r.path === '/api/home');
        check(addReads.length === 1 && !!new URLSearchParams(addReads[0].search).get('cards')?.split(',').includes('beans'),
            `and Home is read again at once, with it in cards= (${addReads.map((r) => `${r.status} ${Math.round((r.at - addAt) / 100) / 10} s`).join(', ') || 'no read'})`);
        check(/0 Beans · nothing to repay/.test(await page.getByTestId('home-card-beans').innerText()), 'Your Beans: her own, nothing to repay, how credit opens');
        check(await page.evaluate(() => document.activeElement?.closest('[data-testid="home-card-beans"]') && document.activeElement.getAttribute('aria-label') === 'Card options for Your Beans'),
            'focus goes to the new card\'s "…"');
        check((await page.getByTestId('home-live').innerText()).trim() === 'Your Beans added to Home', 'and the page says, politely, that it was added');
        await noSideScroll(page, 'a member\'s Home with Your Beans');
        await shot(page, '2-member-home-beans-added');

        // Kept on the account: another browser of hers draws it in the same place.
        const fresh = await openContext(browser, node.origin, { identity: ana });
        await land(fresh.page, node.origin);
        await fresh.page.getByTestId('home-card-community').waitFor({ timeout: 30_000 });
        check((await cardIds(fresh.page))[1] === 'beans', 'another browser of hers: Your Beans first there too (the layout is on her account)');
        check(!(await fresh.page.getByTestId('home-card-interests').count()), 'and her interests are set there, so the chips are not asked again');
        const freshRows = await marketRows(fresh.page);
        check(/Sourdough/.test(freshRows[0] ?? ''), 'and the node orders the Market card by them (food first)');
        await fresh.context.close();

        // Leave and come back (a reload): Your Beans still first, read with it in cards=.
        const tr = net.mark();
        await page.reload({ waitUntil: 'load' });
        await scaleText(page);
        await page.getByTestId('home-card-community').waitFor({ timeout: 30_000 });
        await wait(1_000);
        const back = net.since(tr).filter((r) => r.path === '/api/home');
        check(back.length === 1 && !!new URLSearchParams(back[0].search).get('cards')?.split(',').includes('beans') && (await cardIds(page))[1] === 'beans',
            `coming back, Your Beans is still first, read in one request with it in cards= (${back.map((r) => new URLSearchParams(r.search).get('cards')).join('; ') || 'no read'})`);

        // "…" Remove: the card goes with one save and no read; focus goes to the nearest card left, never <body>.
        const removeAt = net.mark();
        const removed = layoutPost();
        await page.getByTestId('home-card-events').getByRole('button', { name: 'Card options for Coming up' }).click();
        await shot(page, '2-member-card-menu', { window: true });
        check(!(await page.getByTestId('home-card-events').getByRole('button', { name: 'Hide' }).count()), 'the "…" has no Hide: Remove');
        await page.getByTestId('home-card-events').getByRole('button', { name: 'Remove Coming up from Home' }).click();
        await removed;
        await wait(1_000);
        check(!(await page.getByTestId('home-card-events').count()), 'Remove takes Coming up away');
        const removeReads = net.since(removeAt).filter((r) => r.path === '/api/home');
        check(removeReads.length === 0, `with one save and no read (${removeReads.length} × GET /api/home)`);
        const focusAfter = await page.evaluate(() => {
            const el = document.activeElement;
            return el === document.body || !el ? 'BODY' : `${el.closest('section[data-testid^="home-card-"]')?.getAttribute('data-testid')} ${el.getAttribute('data-testid')}`;
        });
        check(focusAfter === 'home-card-community home-arrange-open', `focus goes to the nearest card left (the community card's Arrange), never <body> (${focusAfter})`);
        check((await page.getByTestId('home-live').innerText()).trim() === 'Coming up removed. Add a card brings it back.', 'and the page says, politely, where the card went');

        // Arrange: the cards stay where they stand, in her order, with their arrows; no dialog, no list of switches.
        const arrange = page.getByTestId('home-arrange-open');
        await arrange.scrollIntoViewIfNeeded();
        await arrange.focus();
        await page.keyboard.press('Enter');
        const bar = page.getByTestId('home-arrange-bar');
        await bar.waitFor();
        await noSideScroll(page, 'Arrange');
        await touchTargets(page, '[data-testid="home-page"]', 'Arrange');
        await axeClean(page, '[data-testid="home-page"]', 'Arrange (light)');
        await shot(page, '3-member-arrange', { window: true });
        // The cards Home draws, in the grid's order, and after them the strip's rows (the cards with nothing to show), each in the saved order.
        const editRows = async () => {
            const read = await page.evaluate(() => {
                const ids = (selector, prefix) => Array.from(document.querySelectorAll(selector)).map((e) => e.dataset.testid.replace(prefix, ''));
                return { drawn: ids('[data-testid="home-grid"] > [data-testid^="home-card-"]', 'home-card-'), strip: ids('[data-testid^="home-arrange-strip-row-"]', 'home-arrange-strip-row-') };
            });
            const movable = (list) => list.filter((id) => id !== 'needs' && id !== 'community');
            return { drawn: movable(read.drawn), strip: movable(read.strip), all: movable([...read.drawn, ...read.strip]) };
        };
        const rows = (await editRows()).all;
        check(rows[0] === 'beans' && !rows.includes('events') && !(await page.getByRole('dialog').count()),
            `Arrange keeps the cards on Home in her order, Your Beans first, and it is no dialog (${rows.join(' · ')})`);
        // Reset to defaults: the newcomer's list again (core's defaultCards), saved, and Home read again with it.
        const resetAt = net.mark();
        const reset = layoutPost();
        await page.getByTestId('home-arrange-reset').click();
        await reset;
        await wait(1_500);
        const newcomer = defaultHomeLayout().cards.map((c) => c.id);
        const resetEdit = await editRows();
        const resetRows = resetEdit.all;
        const inNewcomerOrder = (list) => JSON.stringify(list) === JSON.stringify(newcomer.filter((id) => list.includes(id)));
        check(inNewcomerOrder(resetEdit.drawn) && inNewcomerOrder(resetEdit.strip) && resetRows.length >= newcomer.length - 2
            && ['steps', 'tips', 'market', 'events'].every((id) => resetRows.includes(id)) && !resetRows.includes('beans'),
            `Reset to defaults: the newcomer's list, the cards drawn and the strip each in its order (${resetEdit.drawn.join(' · ')} | strip ${resetEdit.strip.join(' · ') || 'none'}; core: ${newcomer.join(' · ')})`);
        const resetReads = net.since(resetAt).filter((r) => r.path === '/api/home');
        check(resetReads.length === 1, `and Home is read again once (${resetReads.map((r) => `${r.status} cards=${new URLSearchParams(r.search).get('cards')}`).join('; ') || 'no read'})`);
        await page.keyboard.press('Escape');
        await bar.waitFor({ state: 'detached' });
        check(await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'home-arrange-open'), 'Escape ends it and gives focus back to Arrange ›');
        await page.getByTestId('home-card-events').waitFor({ timeout: 8_000 }).catch(() => {});
        const resetIds = await cardIds(page);
        check(JSON.stringify(resetIds.filter((id) => id !== 'interests')) === JSON.stringify(ids.filter((id) => id !== 'interests')),
            `and Home draws the newcomer's cards she landed on (${resetIds.join(' · ')})`);

        // A saved search, by keyboard (CARD-FRAME §4, §5.2 item 20; slice F4): Add a card → A saved search → "bread" →
        // Enter. The save is answered before the read (§2.4), and the node's own builder draws the rows with the Market's
        // synonyms ("bread" finds "Sourdough loaves"). A reload draws them again from the account; then it is removed, so
        // the cost below is measured on the same Home as before.
        const searchAdd = page.getByTestId('home-add-open');
        await searchAdd.scrollIntoViewIfNeeded();
        await searchAdd.focus();
        await page.keyboard.press('Enter');
        const searchPicker = page.getByRole('dialog', { name: 'Add a card' });
        await searchPicker.waitFor();
        await searchPicker.getByTestId('home-add-search').focus();
        await page.keyboard.press('Enter');
        const searchSheet = page.getByRole('dialog', { name: 'A saved search' });
        await searchSheet.waitFor();
        await searchSheet.getByTestId('home-settings-q').focus();
        await page.keyboard.type('bread');
        const searchAt = net.mark();
        const searchSaved = layoutPost();
        await page.keyboard.press('Enter');
        const searchSave = await searchSaved;
        const searchCard = page.locator('[data-testid^="home-card-search-"]');
        await searchCard.locator('[data-testid="home-search-item"]').first().waitFor({ timeout: 10_000 }).catch(() => {});
        const searchRows = () => searchCard.locator('[data-testid="home-search-item"]').allInnerTexts();
        const searchFirst = (await searchCard.getByTestId('home-search-words').innerText().catch(() => '')).trim();
        const rowsNow = await searchRows();
        check(rowsNow.some((t) => /Sourdough loaves/.test(t)) && searchFirst === 'bread',
            `a saved search added by keyboard draws its listings, synonyms and all ("${searchFirst}": ${rowsNow.map((t) => t.replace(/\s+/g, ' ')).join('; ') || 'no rows'})`);
        const searchSent = JSON.parse(searchSave.request().postData() || '{}').preferences?.['home.layout']?.cards?.find((c) => c.type === 'search');
        const searchReads = net.since(searchAt).filter((r) => r.path === '/api/home');
        check(!!searchSent && searchReads.length >= 1 && searchReads[0].at >= searchAt && !!new URLSearchParams(searchReads[0].search).get('cards')?.split(',').includes(searchSent.id),
            `the save went first, then the read asked for it by its id (${searchSent?.id ?? 'none sent'}; ${searchReads.map((r) => new URLSearchParams(r.search).get('cards')).join('; ') || 'no read'})`);
        check(!(await searchCard.getByText(/coming app update/).count()), 'the card no longer says its listings come in an update');
        await noSideScroll(page, 'a member\'s Home with a saved search');
        await touchTargets(page, '[data-testid^="home-card-search-"]', 'a saved search');
        await shot(page, '2-member-saved-search');
        await page.reload({ waitUntil: 'load' });
        await scaleText(page);
        await page.getByTestId('home-card-community').waitFor({ timeout: 30_000 });
        await searchCard.locator('[data-testid="home-search-item"]').first().waitFor({ timeout: 10_000 }).catch(() => {});
        const rowsBack = await searchRows();
        check(rowsBack.some((t) => /Sourdough loaves/.test(t)), `coming back, the saved search draws its listings again (${rowsBack.length} rows)`);
        const searchGone = layoutPost();
        await searchCard.getByRole('button', { name: 'Card options for "bread"' }).click();
        await searchCard.getByRole('button', { name: 'Remove "bread" from Home' }).click();
        await searchGone;
        await wait(1_000);

        // The Market's own reads when it is opened: what a Market landing makes beyond the shell's.
        const tm = net.mark();
        await page.locator('[data-testid="mobile-bottom-nav"] button').filter({ hasText: /Market$/ }).click();
        await page.getByText('Sourdough loaves').first().waitFor({ timeout: 20_000 });
        await wait(4_000);
        printRequests('opening the Market (today\'s landing page) from Home', net.since(tm).filter((r) => r.path.startsWith('/api/')));
        await page.locator('[data-testid="mobile-bottom-nav"] button').filter({ hasText: /Home$/ }).click();
        await page.getByTestId('home-card-community').waitFor();
        await wait(4_000);

        // The idle tab: a doorbell (a new listing) after 20 s, then nothing but what the app does on its own.
        console.log(`    the idle Home tab, ${IDLE_S} s, with one new listing at 20 s:`);
        const ti = net.mark();
        await wait(20_000);
        const rang = Date.now();
        await node.ask({ op: 'post', title: 'Fresh eggs', category: 'food' });
        await page.getByTestId('home-card-market').getByText('Fresh eggs').waitFor({ timeout: 15_000 });
        const reread = net.since(rang).filter((r) => r.path === '/api/home');
        check(reread.length === 1 && reread[0].status === 200 && reread[0].at - rang >= 2_500, `one doorbell, one re-read ${reread[0] ? Math.round((reread[0].at - rang) / 100) / 10 : '?'} s later (${reread.map((r) => r.status).join(',')})`);
        await wait(Math.max(0, IDLE_S * 1000 - (Date.now() - ti)));
        const idle = net.since(ti).filter((r) => r.done);
        const frames = net.framesSince(ti);
        printRequests('requests while idle', idle);
        const down = idle.reduce((n, r) => n + r.down, 0) + frames.filter((f) => f.dir === 'down').reduce((n, f) => n + f.bytes, 0);
        const up = idle.reduce((n, r) => n + r.up, 0) + frames.filter((f) => f.dir === 'up').reduce((n, f) => n + f.bytes, 0);
        console.log(`      socket: ${frames.length} frame(s), ${frames.reduce((n, f) => n + f.bytes, 0).toLocaleString('en')} B of payload (${[...new Set(frames.map((f) => f.data?.slice(0, 24)))].join(' | ')})`);
        console.log(`      total over ${IDLE_S} s: ${down.toLocaleString('en')} B down + ~${up.toLocaleString('en')} B up = ${Math.round((down + up) / IDLE_S)} B/s`);
        const homeIdle = idle.filter((r) => r.path === '/api/home');
        const polls = homeIdle.filter((r) => r.at - rang > 5_000);
        check(polls.every((r) => r.status === 304), `with nothing new after the doorbell, Home's own reads are 304s (${polls.map((r) => `${r.status}, ${r.down} B`).join('; ') || 'none in the window'})`);
        console.log(`      of which Home: ${homeIdle.length} read(s), ${homeIdle.reduce((n, r) => n + r.down + r.up, 0).toLocaleString('en')} B = ${Math.round(homeIdle.reduce((n, r) => n + r.down + r.up, 0) / IDLE_S)} B/s`);

        // The node unreachable: the kept answer, said plainly.
        await page.route('**/api/home*', (r) => r.abort());
        await page.reload({ waitUntil: 'load' });
        await scaleText(page);
        await page.getByTestId('home-offline').waitFor({ timeout: 20_000 });
        check(!!(await page.getByTestId('home-card-market').count()), 'the node not answering: the answer this browser kept is drawn, and the page says so');
        await shot(page, '4-member-home-node-unreachable');
        await page.unroute('**/api/home*');

        // Sign out of this browser: nothing of her Home is left in this browser (her Beans, who wrote to her, her groups).
        const homeKept = () => page.evaluate(async () => {
            const names = (await indexedDB.databases()).map((d) => d.name);
            if (!names.includes('beanpool-home')) return 0;
            return new Promise((resolve) => {
                const open = indexedDB.open('beanpool-home');
                open.onsuccess = () => {
                    const db = open.result;
                    if (!db.objectStoreNames.contains('answers')) { db.close(); resolve(0); return; }
                    const count = db.transaction('answers').objectStore('answers').count();
                    count.onsuccess = () => { db.close(); resolve(count.result); };
                    count.onerror = () => { db.close(); resolve(-1); };
                };
                open.onerror = () => resolve(-1);
            });
        });
        check((await homeKept()) > 0, 'before signing out, this browser keeps her Home (the copy drawn offline)');
        await page.getByRole('button', { name: 'Settings' }).first().click();
        await openSignOut(page);
        const reloaded = page.waitForEvent('load', { timeout: 15_000 });
        await page.getByTestId('sign-out-sign-out').click();
        await reloaded;
        await wait(1_000);
        const left = await homeKept();
        const keys = await page.evaluate(() => Object.keys(localStorage));
        check(left === 0, `Sign out of this browser: no cached Home is left in the browser (${left} kept; localStorage: ${keys.join(', ') || 'empty'})`);

        check(seen.violations.length === 0, `no document-policy violations${seen.violations.length ? `: ${JSON.stringify(seen.violations)}` : ''}`);
        await context.close();

        // Dark: the same Home, axe again.
        const darkCtx = await openContext(browser, node.origin, { identity: ana, dark: true });
        await land(darkCtx.page, node.origin);
        await darkCtx.page.getByTestId('home-card-community').waitFor({ timeout: 30_000 });
        check(await darkCtx.page.getByTestId('home-card-tips').count() === 1, 'the Tips card is on her Home in dark too (the axe check below takes it in)');
        await axeClean(darkCtx.page, '[data-testid="home-page"]', 'a member\'s Home (dark)');
        await darkCtx.page.getByTestId('home-arrange-open').click();
        await axeClean(darkCtx.page, '[data-testid="home-page"]', 'Arrange (dark)');
        await shot(darkCtx.page, '5-member-arrange-dark', { window: true });
        // Arrange's ＋ Add a card opens the picker over it; a saved search's settings from there.
        await darkCtx.page.getByTestId('home-arrange-add').click();
        await darkCtx.page.getByTestId('home-add-dialog').waitFor();
        await axeClean(darkCtx.page, '[data-testid="home-add-dialog"]', 'Add a card (dark)');
        await shot(darkCtx.page, '5-member-add-a-card-dark', { window: true });
        await darkCtx.page.getByTestId('home-add-search').click();
        await darkCtx.page.getByTestId('home-settings-dialog').waitFor();
        await axeClean(darkCtx.page, '[data-testid="home-settings-dialog"]', 'a saved search\'s settings (dark)');
        await darkCtx.page.keyboard.press('Escape');
        await darkCtx.page.keyboard.press('Escape');
        await darkCtx.page.getByTestId('home-add-dialog').waitFor({ state: 'detached' });
        await darkCtx.page.keyboard.press('Escape');
        await darkCtx.page.getByTestId('home-arrange-bar').waitFor({ state: 'detached' });
        await shot(darkCtx.page, '5-member-home-dark');
        await darkCtx.context.close();
    } finally {
        const blocked = node.log.filter((l) => l.startsWith('BLOCKED-'));
        check(blocked.length === 0, `the local node reached nothing outside this machine${blocked.length ? `: ${blocked.join('; ')}` : ''}`);
        await node.stop();
    }
}

// ---------- 5: two tabs of one browser ----------

/**
 * PR #1479's second review: a tab still on Home put the member's Home back on disk after Sign Out in another tab, by a
 * Remove there (1), a read in flight (2), and on global its next unsigned read (3, in globalNode). Every tab here is a page
 * of one browser, sharing its storage. A tab that hears drops her Home at once; a deaf one finds out before it writes.
 */
async function twoTabs(browser, root) {
    const ana = memberIdentity('Ana');
    const bea = memberIdentity('Bea');
    const cal = await wordsIdentity('Cal');
    const node = await startNode(root, 'local', [{ publicKey: ana.publicKey, callsign: 'Ana', joinedDaysAgo: 1 }, { publicKey: bea.publicKey, callsign: 'Bea', joinedDaysAgo: 1 },
        { publicKey: cal.publicKey, callsign: 'Cal', joinedDaysAgo: 1 }]);
    console.log(`\nTwo tabs of one browser, on a local node on ${node.origin}:`);
    const contexts = [];
    /** What this browser keeps of `pk`: Home's entries under its key, and localStorage keys naming it or the favourites. */
    const leftOf = async (page, pk) => {
        const entries = (await homeEntries(page)).filter((e) => e.key.includes(pk)).map((e) => e.key);
        const keys = (await page.evaluate(() => Object.keys(localStorage))).filter((k) => k.includes(pk) || k === 'bp_fav_categories');
        return [...entries, ...keys];
    };
    try {
        // ── A card shown on another device: this browser's next landing draws it at once, and so does an open tab ──
        console.log('  Ana removes the Market card in this browser, adds it again in another, and comes back here:');
        await node.ask({ op: 'resetLimits' });
        const x = await openContext(browser, node.origin, { identity: ana, installDismissed: true });
        contexts.push(x);
        const x2 = await openTab(x.context, node.origin);
        for (const t of [x, x2]) await land(t.page, node.origin);
        for (const t of [x, x2]) await t.page.getByTestId('home-card-market').waitFor({ timeout: 30_000 });
        const layoutPost = (page) => page.waitForResponse((r) => r.url().endsWith('/api/members/preferences') && r.request().method() === 'POST' && /home\.layout/.test(r.request().postData() || ''));
        const marketGone = layoutPost(x.page);
        await x.page.getByTestId('home-card-market').getByTestId('home-card-menu').click();
        await x.page.getByTestId('home-card-market').getByTestId('home-menu-remove').click();
        await marketGone;
        await ringHome(x2.page);
        await x2.page.getByTestId('home-card-market').waitFor({ state: 'detached', timeout: 8_000 });
        const y = await openContext(browser, node.origin, { identity: ana, installDismissed: true });
        contexts.push(y);
        await land(y.page, node.origin);
        await y.page.getByTestId('home-card-community').waitFor({ timeout: 30_000 });
        await y.page.getByTestId('home-add-open').click();
        const shown = layoutPost(y.page);
        await y.page.getByRole('dialog', { name: 'Add a card' }).getByTestId('home-add-market').click();
        await shown;
        await y.context.close();
        const withMarket = (r) => !!new URLSearchParams(r.search).get('cards')?.split(',').includes('market');
        const says = (reads, t) => reads.map((r) => `${r.status}${withMarket(r) ? ' with' : ' without'} market +${((r.at - t) / 1000).toFixed(1)} s`).join('; ') || 'no read';
        // This browser lands again: its kept layout has no Market card, the account's newer one has it.
        const back = x.net.mark();
        await x.page.reload({ waitUntil: 'load' });
        await scaleText(x.page);
        const drawn = await x.page.getByTestId('home-card-market').waitFor({ timeout: 10_000 }).then(() => Date.now() - back, () => null);
        await wait(1_000);
        const reads = x.net.since(back).filter((r) => r.path === '/api/home');
        check(drawn !== null && reads.length === 2 && !withMarket(reads[0]) && withMarket(reads[1]),
            `the next landing draws the Market card added in the other browser at once (${drawn === null ? 'not drawn in 10 s' : `drawn ${(drawn / 1000).toFixed(1)} s in`}; ${says(reads, back)})`);
        // The other tab, still open: its next read brings the account's layout, and it reads again at once.
        const rung = Date.now();
        await ringHome(x2.page);
        const drawn2 = await x2.page.getByTestId('home-card-market').waitFor({ timeout: 8_000 }).then(() => Date.now() - rung, () => null);
        await wait(1_000);
        const reads2 = x2.net.since(rung).filter((r) => r.path === '/api/home');
        check(drawn2 !== null && reads2.length === 2 && withMarket(reads2[1]),
            `and a tab left open draws it on its next read, not two reads later (${drawn2 === null ? 'not drawn' : `drawn ${(drawn2 / 1000).toFixed(1)} s in`}; ${says(reads2, rung)})`);
        await x.context.close();

        // ── Sign out of this browser in one tab, her Home open in four more ──
        console.log('  Ana signs out in one tab, her Home open in four more (one hears it, three hear nothing):');
        // Five tabs of one browser read from one address: the node's limiters start afresh for each part.
        await node.ask({ op: 'resetLimits' });
        const a = await openContext(browser, node.origin, { identity: ana, installDismissed: true });
        contexts.push(a);
        const hears = await openTab(a.context, node.origin);
        const deafRemove = await openTab(a.context, node.origin, { deaf: true });
        const deafRead = await openTab(a.context, node.origin, { deaf: true });
        const deafChip = await openTab(a.context, node.origin, { deaf: true });
        const tabs = [a, hears, deafRemove, deafRead, deafChip];
        for (const t of tabs) await land(t.page, node.origin);
        for (const t of tabs) await t.page.getByText('Unread message from Kofi').waitFor({ timeout: 30_000 });
        await wait(1_500);
        check((await leftOf(a.page, ana.publicKey)).some((k) => k.endsWith(`|${ana.publicKey}`)), 'before: this browser keeps her Home');
        // A read still out in two tabs as she signs out (2): signed, answered by the node, not yet handed to the page.
        const heldHears = await holdNextHomeRead(hears.page);
        const heldDeaf = await holdNextHomeRead(deafRead.page);
        await ringHome(hears.page);
        await ringHome(deafRead.page);
        const heldStatus = await Promise.all([heldHears.fetched, heldDeaf.fetched]);
        check(heldStatus.every((s) => s === 200), `two reads held across the sign-out, each her whole answer (${heldStatus.join(', ')})`);
        const out = await signOutIn(a.page);

        const gone = await hears.page.getByTestId('home-signed-out').waitFor({ timeout: 5_000 }).then(() => Date.now() - out.at, () => null);
        check(gone !== null && !(await hears.page.getByText('Unread message from Kofi').count()) && !(await hears.page.getByRole('button', { name: /^Card options for / }).count()),
            `the tab that hears it drops her Home at once (${gone === null ? 'it stayed' : `${(gone / 1000).toFixed(1)} s after Confirm`}): nothing of hers left to tap`);
        await noSideScroll(hears.page, 'the signed-out notice');
        await touchTargets(hears.page, '[data-testid="home-page"]', 'the signed-out notice');
        await axeClean(hears.page, '[data-testid="home-page"]', 'the signed-out notice');
        await shot(hears.page, '9-signed-out-in-another-tab');

        // (1) A tab that heard nothing still draws her Home: "…" → Remove there (the reviewer's Hide, before the card frame).
        const stillDrawn = !!(await deafRemove.page.getByText('Unread message from Kofi').count());
        await deafRemove.page.getByTestId('home-card-market').getByTestId('home-card-menu').click();
        await deafRemove.page.getByTestId('home-card-market').getByTestId('home-menu-remove').click();
        // And a chip tap in another (her favourites and the unsaved mark, before).
        await deafChip.page.getByTestId('home-interest-food').click();
        const found = await Promise.all([deafRemove, deafChip].map((t) => t.page.getByTestId('home-signed-out').waitFor({ timeout: 3_000 }).then(() => true, () => false)));
        check(stillDrawn && found.every(Boolean), `a tab that heard nothing finds out at its first write, a Remove or a chip tap, and drops her Home there too (${stillDrawn ? 'drawn until then' : 'not drawn'}; ${found.map((f) => (f ? 'dropped' : 'still drawn')).join(', ')})`);
        // Read from a tab that stays (the one she signed out in reloads), once anything the taps wrote has landed.
        await wait(1_500);
        const afterTaps = await leftOf(hears.page, ana.publicKey);
        check(afterTaps.length === 0, `(1) that Remove and that chip tap put nothing of hers back (${afterTaps.join(', ') || 'nothing kept'})`);

        // (2) The two reads held across the sign-out land now.
        const released = Date.now();
        heldHears.release();
        heldDeaf.release();
        const deafReadFound = await deafRead.page.getByTestId('home-signed-out').waitFor({ timeout: 3_000 }).then(() => true, () => false);
        check(deafReadFound && !(await hears.page.getByText('Unread message from Kofi').count()),
            `a read in flight across the sign-out lands, and nothing of it is drawn (${deafReadFound ? 'the deaf tab drops her Home' : 'the deaf tab still draws it'})`);
        await wait(1_500);
        const heldKept = (await homeEntries(hears.page)).filter((e) => e.text.includes('heldFromBefore')).map((e) => e.key);
        check(heldKept.length === 0, `(2) and nothing of those reads is kept (${heldKept.join(', ') || 'nothing kept'})`);

        // Nothing more is read as her, however Home is asked.
        for (const t of [hears, deafRemove, deafRead, deafChip]) {
            await ringHome(t.page);
            await t.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        }
        await out.reloaded;
        await wait(4_000);
        const readsAfter = [hears, deafRemove, deafRead, deafChip].flatMap((t) => t.net.since(out.at).filter((r) => r.path === '/api/home'));
        check(readsAfter.length === 0, `no tab reads Home as her after the sign-out (${readsAfter.length} × GET /api/home${readsAfter.length ? `, ${readsAfter.map((r) => (r.signed ? 'signed' : 'unsigned')).join(',')}` : ''})`);
        const left = await leftOf(a.page, ana.publicKey);
        check(left.length === 0, `Sign out of this browser with her Home open in other tabs: nothing of hers is put back, ${((Date.now() - released) / 1000).toFixed(0)} s on (${left.join(', ') || 'nothing kept'})`);
        check(a.seen.violations.length === 0, `no document-policy violations${a.seen.violations.length ? `: ${JSON.stringify(a.seen.violations)}` : ''}`);
        await a.context.close();

        // ── Force Clear & Re-Sync in one tab: the account stays, the copy goes, and another tab reads afresh ──
        console.log('  Ana again, in a fresh browser: Force Clear & Re-Sync in one tab, her Home open in two more:');
        await node.ask({ op: 'resetLimits' });
        const f = await openContext(browser, node.origin, { identity: ana, installDismissed: true });
        contexts.push(f);
        const fHears = await openTab(f.context, node.origin);
        const fDeaf = await openTab(f.context, node.origin, { deaf: true });
        // (PR #1479's third review) A deaf tab whose answers before the clear are marked, and always whole (asked without
        // the tag), so a copy of one kept after the clear can be told from a fresh read.
        const fDeafRemove = await openTab(f.context, node.origin, { deaf: true });
        const markBefore = async (route) => {
            if (route.request().method() !== 'GET') return route.continue();
            const headers = { ...route.request().headers() };
            delete headers['if-none-match'];
            const response = await route.fetch({ headers });
            if (response.status() !== 200) return route.fulfill({ response });
            return route.fulfill({ response, body: JSON.stringify({ ...(await response.json()), readBeforeTheClear: true }) });
        };
        await fDeafRemove.page.route('**/api/home*', markBefore);
        // Its socket quiet too, so no doorbell finds the clear for it before its Remove does.
        await fDeafRemove.page.routeWebSocket(/\/ws/, () => { /* open, and silent */ });
        for (const t of [f, fHears, fDeaf, fDeafRemove]) await land(t.page, node.origin);
        for (const t of [f, fHears, fDeaf, fDeafRemove]) await t.page.getByText('Unread message from Kofi').waitFor({ timeout: 30_000 });
        await wait(1_500);
        const fHeld = await holdNextHomeRead(fDeaf.page);
        await ringHome(fDeaf.page);
        const fHeldStatus = await fHeld.fetched;
        check(fHeldStatus === 200, `a read held across the clear, her whole answer (${fHeldStatus})`);
        f.page.on('dialog', (dlg) => { void dlg.accept(); });
        await f.page.getByRole('button', { name: 'Settings' }).first().click();
        await f.page.getByTestId('settings-index-system').click();
        await f.page.getByText('Database Health & Stats').click();
        await node.ask({ op: 'resetLimits' });
        const fReloaded = f.page.waitForEvent('load', { timeout: 15_000 });
        const cleared = Date.now();
        await f.page.getByText('⚡ Force Clear & Re-Sync Database').click();
        await wait(2_500);
        const afresh = fHears.net.since(cleared).filter((r) => r.path === '/api/home');
        check(afresh.length === 1 && afresh[0].tag === null && afresh[0].status === 200,
            `the tab that hears it reads Home afresh at once, with no tag (${afresh.map((r) => `${r.status}, ${r.tag ? 'tagged' : 'no tag'}, +${((r.at - cleared) / 1000).toFixed(1)} s`).join('; ') || 'no read'})`);
        await fReloaded;
        await wait(2_000);
        fHeld.release();
        await wait(3_000);
        const fKept = (await homeEntries(f.page)).filter((e) => e.key.endsWith(`|${ana.publicKey}`));
        check(fKept.length <= 1 && fKept.every((e) => !e.text.includes('heldFromBefore')),
            `a read from before the clear, landing after it, is never kept (${fKept.length} kept${fKept.some((e) => e.text.includes('heldFromBefore')) ? ', the held one among them' : ', each read afresh'})`);
        // (1 of the third review) A deaf tab, still drawing the answer it read before the clear, is tapped: "…" → Remove. It
        // learns of the clear inside that call, and nothing of what it held is kept or sent. Its read afresh is held, so
        // a copy kept by the Remove can't be overwritten before it is looked for.
        await fDeafRemove.page.unroute('**/api/home*', markBefore);
        const stillBefore = !!(await fDeafRemove.page.getByText('Unread message from Kofi').count());
        const fAfresh = await holdNextHomeRead(fDeafRemove.page);
        const tapped = Date.now();
        await fDeafRemove.page.getByTestId('home-card-market').getByTestId('home-card-menu').click();
        await fDeafRemove.page.getByTestId('home-card-market').getByTestId('home-menu-remove').click();
        const fAfreshStatus = await Promise.race([fAfresh.fetched, wait(5_000).then(() => null)]);
        await wait(1_500);
        const putBack = (await homeEntries(f.page)).filter((e) => e.text.includes('readBeforeTheClear')).map((e) => e.key.replace(/^.*\|/, '…|').slice(0, 14));
        const fSaves = fDeafRemove.net.since(tapped).filter((r) => r.path === '/api/members/preferences' && r.method === 'POST');
        check(stillBefore && putBack.length === 0 && fSaves.length === 0,
            `Force Clear, then a Remove in a tab that heard nothing: the answer it read before the clear is not put back, and its layout is not sent (${stillBefore ? 'drawn until the tap' : 'not drawn'}; ${putBack.length ? `put back under ${putBack.join(', ')}` : 'nothing put back'}; ${fSaves.length} layout save(s))`);
        fAfresh.release();
        await fDeafRemove.page.getByTestId('home-card-community').waitFor({ timeout: 8_000 }).catch(() => {});
        await wait(1_500);
        const fAfreshRead = fDeafRemove.net.since(tapped).filter((r) => r.path === '/api/home');
        const fNow = (await homeEntries(f.page)).filter((e) => e.key.endsWith(`|${ana.publicKey}`));
        check(fAfreshStatus === 200 && fAfreshRead.length === 1 && fAfreshRead[0].signed && fNow.every((e) => !e.text.includes('readBeforeTheClear')),
            `and that tab reads her Home afresh, once, signed, and keeps only that (${fAfreshRead.map((r) => `${r.status} ${r.signed ? 'signed' : 'unsigned'}`).join('; ') || 'no read'})`);
        check(f.seen.violations.length === 0, `no document-policy violations${f.seen.violations.length ? `: ${JSON.stringify(f.seen.violations)}` : ''}`);
        await f.context.close();

        // ── Permanently Delete Account at the last community, her Home open in two more tabs ──
        console.log('  Bea deletes her account at the last community in one tab, her Home open in two more:');
        await node.ask({ op: 'resetLimits' });
        const d = await openContext(browser, node.origin, { identity: bea, installDismissed: true });
        contexts.push(d);
        const dHears = await openTab(d.context, node.origin);
        const dDeaf = await openTab(d.context, node.origin, { deaf: true });
        for (const t of [d, dHears, dDeaf]) await land(t.page, node.origin);
        for (const t of [d, dHears, dDeaf]) await t.page.getByTestId('home-card-community').waitFor({ timeout: 30_000 });
        await wait(1_500);
        check((await leftOf(d.page, bea.publicKey)).some((k) => k.endsWith(`|${bea.publicKey}`)), 'before: this browser keeps her Home');
        const dHeld = await holdNextHomeRead(dDeaf.page);
        await ringHome(dDeaf.page);
        const dHeldStatus = await dHeld.fetched;
        check(dHeldStatus === 200, `a read held across the delete, her whole answer (${dHeldStatus})`);
        await d.page.getByRole('button', { name: 'Settings' }).first().click();
        await d.page.getByTestId('settings-index-leaving').click();
        await d.page.getByRole('button', { name: /Delete my account/ }).click();
        await d.page.getByLabel('Type your name, Bea, to delete your account').fill('DELETE');
        await d.page.getByTestId('delete-stays').getByText(/This is your only community in this browser/).waitFor({ timeout: 15_000 });
        const dReloaded = d.page.waitForEvent('load', { timeout: 30_000 });
        await node.ask({ op: 'resetLimits' });
        const purged = Date.now();
        await d.page.getByTestId('delete-button').click();
        const dGone = await dHears.page.getByTestId('home-signed-out').waitFor({ timeout: 25_000 }).then(() => Date.now() - purged, () => null);
        check(dGone !== null, `the tab that hears it drops her Home (${dGone === null ? 'it stayed' : `${(dGone / 1000).toFixed(1)} s after Purge, the node's answer included`})`);
        dHeld.release();
        await dDeaf.page.getByTestId('home-signed-out').waitFor({ timeout: 3_000 }).catch(() => {});
        await dReloaded;
        await wait(3_000);
        const dLeft = await leftOf(d.page, bea.publicKey);
        check(dLeft.length === 0, `the delete at the last community with her Home open in other tabs: nothing of hers is put back (${dLeft.join(', ') || 'nothing kept'})`);
        check(d.seen.violations.length === 0, `no document-policy violations${d.seen.violations.length ? `: ${JSON.stringify(d.seen.violations)}` : ''}`);
        await d.context.close();

        // ── A fresh sign-in in a page that heard another tab's sign-out (PR #1479's third review) ──
        console.log('  The welcome page open in one tab; Ana signs in and out in another; then Cal restores with his 12 words in the first:');
        await node.ask({ op: 'resetLimits' });
        const w = await openContext(browser, node.origin, { installDismissed: true });
        contexts.push(w);
        await land(w.page, node.origin);
        await w.page.getByTestId('front-door-used-before').waitFor({ timeout: 30_000 });
        const wAna = await openTab(w.context, node.origin);
        await putIdentity(wAna.page, node.origin, ana);
        await land(wAna.page, node.origin);
        await wAna.page.getByText('Unread message from Kofi').waitFor({ timeout: 30_000 });
        const wOut = await signOutIn(wAna.page);
        await wOut.reloaded;
        await wait(1_000);
        await node.ask({ op: 'resetLimits' });
        const restored = Date.now();
        await w.page.getByTestId('front-door-used-before').click();
        await w.page.getByRole('button', { name: /Recover with 12 Words/ }).click();
        for (let i = 0; i < 12; i++) await w.page.getByLabel(`Recovery word ${i + 1}`, { exact: true }).fill(cal.words[i]);
        await w.page.getByRole('button', { name: 'Recover Identity' }).click();
        const calHome = await Promise.race([
            w.page.getByTestId('home-card-community').waitFor({ timeout: 30_000 }).then(() => 'his Home'),
            w.page.getByTestId('home-signed-out').waitFor({ timeout: 30_000 }).then(() => '"You signed out of this browser in another tab"'),
        ]).catch(() => 'nothing');
        await wait(1_500);
        const calReads = w.net.since(restored).filter((r) => r.path === '/api/home');
        check(calHome === 'his Home' && calReads.length >= 1 && calReads.every((r) => r.signer === cal.publicKey),
            `a restore in a page that heard Ana's sign-out lands on his Home, read as him (${calHome}; ${calReads.length} × GET /api/home${calReads.length ? `, ${calReads.map((r) => (r.signer === cal.publicKey ? 'his' : r.signer ? 'another key' : 'unsigned')).join(',')}` : ''})`);
        await w.page.locator('[data-testid="mobile-bottom-nav"] button').filter({ hasText: /Market$/ }).click();
        await w.page.getByRole('button', { name: '★ For You' }).click();
        const customizer = w.page.locator('div', { has: w.page.locator('h4', { hasText: 'Customize Interests' }) }).last();
        const starred = Date.now();
        await customizer.getByRole('button', { name: /Tools/ }).click();
        await wait(2_500);
        const starSaves = w.net.since(starred).filter((r) => r.path === '/api/members/preferences' && r.method === 'POST');
        const favs = await w.page.evaluate(() => localStorage.getItem('bp_fav_categories'));
        const onAccount = await node.ask({ op: 'sql', sql: "SELECT pref_value AS v FROM member_preferences WHERE public_key = ? AND pref_key = 'interests'", params: [cal.publicKey], all: true });
        check(starSaves.length === 1 && starSaves[0].signer === cal.publicKey && favs === '["tools"]' && /"tools"/.test(onAccount[0]?.v ?? ''),
            `and his star in the Market is saved on his account and kept as this browser's (${starSaves.length} save(s); favourites ${favs ?? 'none'}; his account: ${onAccount[0]?.v ?? 'no interests'})`);
        check(w.seen.violations.length === 0, `no document-policy violations${w.seen.violations.length ? `: ${JSON.stringify(w.seen.violations)}` : ''}`);
        await w.context.close();
    } finally {
        for (const c of contexts) await c.context.close().catch(() => {});
        const blocked = node.log.filter((l) => l.startsWith('BLOCKED-'));
        check(blocked.length === 0, `the local node reached nothing outside this machine${blocked.length ? `: ${blocked.join('; ')}` : ''}`);
        await node.stop();
    }
}

// ---------- 6: the delete at a community the web app was pointed at ----------

/**
 * PR #1479's third review: the web app on community P's address, pointed at community X (Settings → Sovereign Node
 * Connection), her Home from X open in two tabs that hear nothing. She deletes her account at X in a third: the web app
 * goes back to P, and Home's kept answers go (lib/delete-here.ts leaveThisCommunity). Then a Remove in one deaf tab (2) and
 * a doorbell in the other (3). Neither may put her Home at X back on disk under X, nor file P's answer under X's key;
 * both read her Home at P afresh. Two real nodes on this machine; X lets P's address call it (CORS), as an operator sets.
 */
async function pointedAtAnother(browser, root) {
    const ana = memberIdentity('Ana');
    const p = await startNode(root, 'local', [{ publicKey: ana.publicKey, callsign: 'Ana', joinedDaysAgo: 1 }]);
    const x = await startNode(root, 'local', [{ publicKey: ana.publicKey, callsign: 'Ana', joinedDaysAgo: 1 }]);
    console.log(`\nThe web app on ${p.origin} (P), pointed at ${x.origin} (X); Ana is a member of both:`);
    let ctx = null;
    try {
        await x.ask({ op: 'cors', origins: [p.origin] });
        // Her Home at X can be told from P's by this listing, only there.
        await x.ask({ op: 'post', title: 'Kept only at X', category: 'food' });
        const keyAt = (node) => `${node.origin}|${ana.publicKey}`;
        ctx = await openContext(browser, p.origin, { identity: ana, installDismissed: true });
        await ctx.page.evaluate((url) => localStorage.setItem('bp_node_url', url), x.origin);
        const deafRemove = await openTab(ctx.context, p.origin, { deaf: true });
        const deafBell = await openTab(ctx.context, p.origin, { deaf: true });
        // Their sockets are quiet too (a phone's asleep, a 2G line): no doorbell finds the delete for them first, so the
        // Remove (2) and the read asked here (3) are each the first call to hear of it.
        for (const t of [deafRemove, deafBell]) await t.page.routeWebSocket(/\/ws/, () => { /* open, and silent */ });
        const tabs = [ctx, deafRemove, deafBell];
        for (const t of tabs) await land(t.page, p.origin);
        for (const t of tabs) await t.page.getByText('Kept only at X').first().waitFor({ timeout: 30_000 });
        await wait(1_500);
        const xReads = tabs.flatMap((t) => t.net.since(0, x.origin).filter((r) => r.path === '/api/home' && r.method === 'GET'));
        check(xReads.length >= 3 && xReads.every((r) => r.signed), `her Home is read from X, signed, in each tab (${xReads.length} × GET /api/home at X)`);
        check((await homeEntries(ctx.page)).some((e) => e.key === keyAt(x)), 'before: this browser keeps her Home from X, under X');

        // Settings → Delete my account, at X: the panel says the key stays, for P.
        await ctx.page.getByRole('button', { name: 'Settings' }).first().click();
        await ctx.page.getByTestId('settings-index-leaving').click();
        await ctx.page.getByRole('button', { name: /Delete my account/ }).click();
        await ctx.page.getByLabel('Type your name, Ana, to delete your account').fill('DELETE');
        await ctx.page.getByTestId('delete-stays').getByText(/You stay signed in on this browser/).waitFor({ timeout: 15_000 });
        const reloaded = ctx.page.waitForEvent('load', { timeout: 30_000 });
        await x.ask({ op: 'resetLimits' });
        const purged = Date.now();
        await ctx.page.getByTestId('delete-button').click();
        await reloaded;
        await scaleText(ctx.page);
        await ctx.page.getByTestId('home-card-community').waitFor({ timeout: 30_000 });
        const gone = await x.ask({ op: 'sql', sql: 'SELECT status FROM members WHERE public_key = ?', params: [ana.publicKey], all: true });
        check(gone[0]?.status === 'pruned' && !(await ctx.page.getByText('Kept only at X').count()), `deleted at X (her row there: ${gone[0]?.status ?? 'none'}); the web app is back at P, her Home read there`);
        await wait(1_500);
        const leftAtX = async () => (await homeEntries(ctx.page)).filter((e) => e.key === keyAt(x));
        const describe = (entries) => entries.map((e) => (e.text.includes('Kept only at X') ? 'her Home at X' : "P's answer")).join(', ') || 'nothing';
        check((await leftAtX()).length === 0, `the delete takes her Home at X out of this browser (under X: ${describe(await leftAtX())})`);

        // (2) A deaf tab, still drawing her Home at X: "…" → Remove.
        const stillX = !!(await deafRemove.page.getByText('Kept only at X').count());
        const tapped = Date.now();
        await deafRemove.page.getByTestId('home-card-market').getByTestId('home-card-menu').click();
        await deafRemove.page.getByTestId('home-card-market').getByTestId('home-menu-remove').click();
        await wait(3_000);
        const afterRemove = await leftAtX();
        const removeSaves = [p, x].flatMap((n) => deafRemove.net.since(tapped, n.origin).filter((r) => r.path === '/api/members/preferences' && r.method === 'POST'));
        check(stillX && afterRemove.length === 0 && removeSaves.length === 0,
            `(2) a Remove in a tab that heard nothing puts nothing back under X, and sends X's layout nowhere (${stillX ? 'her Home at X drawn until the tap' : 'not drawn'}; under X: ${describe(afterRemove)}; ${removeSaves.length} layout save(s))`);
        const removeReads = deafRemove.net.since(tapped, p.origin).filter((r) => r.path === '/api/home' && r.method === 'GET');
        const removeDrawsP = await deafRemove.page.getByTestId('home-card-community').waitFor({ timeout: 8_000 }).then(() => true, () => false);
        check(removeDrawsP && !(await deafRemove.page.getByText('Kept only at X').count()) && removeReads.length === 1 && removeReads[0].signed && removeReads[0].tag === null
            && deafRemove.net.since(tapped, x.origin).length === 0,
            `and that tab reads her Home at P afresh, once, signed, and asks X nothing (${removeReads.map((r) => `${r.status} ${r.signed ? 'signed' : 'unsigned'} ${r.tag ? 'tagged' : 'no tag'}`).join('; ') || 'no read at P'}; ${deafRemove.net.since(tapped, x.origin).length} request(s) to X)`);
        // Whatever (2) left, (3) starts from nothing under X.
        await ctx.page.evaluate((k) => new Promise((resolve) => {
            const open = indexedDB.open('beanpool-home');
            open.onsuccess = () => {
                const db = open.result;
                if (!db.objectStoreNames.contains('answers')) { db.close(); resolve(); return; }
                const tx = db.transaction('answers', 'readwrite');
                tx.objectStore('answers').delete(k);
                tx.oncomplete = () => { db.close(); resolve(); };
                tx.onerror = () => { db.close(); resolve(); };
            };
            open.onerror = () => resolve();
        }), keyAt(x));

        // (3) The other deaf tab's next read: Home asked again, as a doorbell does.
        const rung = Date.now();
        await ringHome(deafBell.page);
        const bellDrawsP = await deafBell.page.getByTestId('home-card-community').filter({ hasNotText: 'Kept only at X' }).waitFor({ timeout: 8_000 }).then(() => true, () => false);
        await wait(3_000);
        const afterBell = await leftAtX();
        const atP = (await homeEntries(ctx.page)).filter((e) => e.key === keyAt(p));
        check(afterBell.length === 0 && atP.length === 1 && !atP[0].text.includes('Kept only at X'),
            `(3) a doorbell read in a tab that heard nothing keeps P's answer under P, never under X's key (under X: ${describe(afterBell)}; under P: ${atP.length ? describe(atP) : 'nothing'})`);
        const bellReads = deafBell.net.since(rung, p.origin).filter((r) => r.path === '/api/home' && r.method === 'GET');
        check(bellDrawsP && !(await deafBell.page.getByText('Kept only at X').count()) && bellReads.length === 1 && bellReads[0].tag === null && deafBell.net.since(rung, x.origin).length === 0,
            `and that tab draws her Home at P from one read afresh (${bellReads.map((r) => `${r.status} ${r.tag ? 'tagged' : 'no tag'}`).join('; ') || 'no read at P'}; ${deafBell.net.since(rung, x.origin).length} request(s) to X)`);
        await shot(deafBell.page, '10-after-delete-at-pointed-at-community');
        console.log(`    (${((Date.now() - purged) / 1000).toFixed(0)} s from Purge to the last check)`);
    } finally {
        await ctx?.context.close().catch(() => {});
        for (const n of [p, x]) {
            const blocked = n.log.filter((l) => l.startsWith('BLOCKED-'));
            check(blocked.length === 0, `node ${n === p ? 'P' : 'X'} reached nothing outside this machine${blocked.length ? `: ${blocked.join('; ')}` : ''}`);
            await n.stop();
        }
    }
}

// ---------- 3 and 4: the global node ----------

async function globalNode(browser, root) {
    const rua = memberIdentity('Rua');
    const node = await startNode(root, 'global', [{ publicKey: rua.publicKey, callsign: 'Rua', joinedDaysAgo: 1 }]);
    console.log(`\nA global node on ${node.origin}:`);
    try {
        // A visitor in the lobby.
        console.log('  a visitor, no key:');
        const { context, page, net, seen } = await openContext(browser, node.origin, { geolocation: { latitude: -28.6012, longitude: 153.5987 } });
        const t0 = await land(page, node.origin);
        await page.getByTestId('home-card-community').waitFor({ timeout: 30_000 });
        await wait(6_000);
        const landing = net.since(t0).filter((r) => r.path.startsWith('/api/'));
        printRequests('landing in the lobby', landing);
        check(landing.every((r) => !r.signed), 'every read unsigned: a visitor has no key');
        check(landing.filter((r) => r.path === '/api/home').length === 1, 'one GET /api/home');
        const tabs = await page.locator('[data-testid="lobby-bottom-nav"] button').allInnerTexts();
        // And the Ledger, in preview: the global node shows visitors mutual exchange before any door (showcase W2, pick 4).
        check(JSON.stringify(tabs.map((t) => t.replace(/\s+/g, ''))) === JSON.stringify(['🏠Home', '🤝Market', '🗺️Map', '📊Ledger']), `four lobby tabs, Home first, the Ledger last (${tabs.join(' · ').replace(/\n/g, '')})`);
        const first = await page.evaluate(() => document.querySelector('[data-testid="home-page"] section')?.getAttribute('data-testid'));
        check(first === 'lobby-join-card', 'the Join card first');
        const ids = await cardIds(page);
        check(JSON.stringify(ids) === JSON.stringify(['find', 'events', 'market', 'community']), `the visitors' cards: ${ids.join(' · ')}`);
        const market = await page.getByTestId('home-card-market').innerText();
        check(/What people post/i.test(market) && /Free, a swap, or ask/.test(market) && !/Beans/.test(market), 'What people post: the terms with no Beans');
        check(/Place shown after you join/.test(await page.getByTestId('home-card-events').innerText()), 'an event\'s place held back until joining');
        check(!(await page.getByTestId('home-card-menu').count()) && !(await page.getByTestId('home-arrange-open').count()) && !(await page.getByTestId('home-add-open').count()),
            'nothing to tailor (no "…", no Add a card, no Arrange), nothing of a member\'s');
        await noSideScroll(page, 'the visitors\' Home');
        await tabLabelsWhole(page, 'lobby-bottom-nav', 'the lobby\'s three tabs');
        await touchTargets(page, '[data-testid="home-page"]', 'the visitors\' Home');
        await axeClean(page, '[data-testid="home-page"]', 'the visitors\' Home');
        await shot(page, '6-visitor-home');

        const ts = net.mark();
        await page.getByTestId('home-share-area').click();
        await page.getByTestId('home-card-find').getByText(/Byron Shire BeanPool/).first().waitFor({ timeout: 15_000 });
        const asked = net.since(ts).filter((r) => r.path === '/api/home');
        const q = new URLSearchParams(asked[0]?.search ?? '');
        check(asked.length === 1 && q.get('lat') === '-28.6' && q.get('lng') === '153.6', `"Share my area" reads Home again from a rough point (${asked[0]?.search})`);
        const findText = (await page.getByTestId('home-card-find').innerText()).replace(/\s+/g, ' ');
        check(/listings? within \d+ km/.test(findText), `and the find card counts the listings near it (${findText})`);
        await shot(page, '7-visitor-home-near');
        await page.locator('[data-testid="lobby-bottom-nav"] button').filter({ hasText: /Market$/ }).click();
        await page.getByTestId('visitor-list').waitFor({ timeout: 15_000 });
        check(true, 'the lobby\'s Market, one tap away');
        check(seen.violations.length === 0, `no document-policy violations${seen.violations.length ? `: ${JSON.stringify(seen.violations)}` : ''}`);
        await context.close();

        // A new member of the global node.
        console.log('  Rua, a member since yesterday:');
        const m = await openContext(browser, node.origin, { identity: rua });
        await land(m.page, node.origin);
        await m.page.getByTestId('home-card-community').waitFor({ timeout: 30_000 });
        const mids = await cardIds(m.page);
        check(mids[0] === 'find' && !mids.some((id) => ['beans', 'deals', 'invite', 'decide'].includes(id)), `Find your community first, no money cards (${mids.join(' · ')})`);
        check(!(await m.page.getByTestId('home-card-find').getByTestId('home-card-menu').count()), 'Find your community is pinned in the first 30 days (no "…")');
        check(JSON.stringify(mids.slice(0, 3)) === JSON.stringify(['find', 'steps', 'tips']), `the Tips card after First steps (${mids.slice(0, 3).join(' · ')})`);
        const globalCaption = (await m.page.getByTestId('home-card-tips').getByRole('heading').first().textContent())?.trim();
        check(globalCaption === 'Tips · 1 of 11', `the worldwide community's own list: tip 1 of 11 (${globalCaption})`);
        const joined = m.page.getByTestId('home-card-joined');
        if (await joined.count()) check(!/Kofi|Mere/.test(await joined.innerText()), `Who joined is a count, no names (${(await joined.innerText()).replace(/\s+/g, ' ')})`);
        const steps = await m.page.getByTestId('home-card-steps').innerText();
        check(/Post something free or for swap/.test(steps) && /For your first \d+ days?: \d+ posts? and \d+ new chats? a day\./.test(steps), `First steps: the global lines and the limits said first (${steps.replace(/\s+/g, ' ').slice(0, 140)})`);
        // The picker lists only what the worldwide community shows: no money cards, never one shown as locked, and not the pinned Find.
        await m.page.getByTestId('home-add-open').click();
        await m.page.getByTestId('home-add-dialog').waitFor();
        const offered = await m.page.locator('[data-testid^="home-add-row-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').replace('home-add-row-', '')));
        check(offered.length > 0 && !offered.some((id) => ['beans', 'deals', 'enterprise', 'decide', 'invite', 'find'].includes(id)) && !(await m.page.getByTestId('home-add-dialog').getByText(/locked/i).count()),
            `Add a card on global: no money cards, nothing locked, Find (pinned) not offered (${offered.join(' · ')})`);
        await axeClean(m.page, '[data-testid="home-add-dialog"]', 'Add a card on global');
        await m.page.keyboard.press('Escape');
        await m.page.getByTestId('home-add-dialog').waitFor({ state: 'detached' });
        await noSideScroll(m.page, 'a global member\'s Home');
        await touchTargets(m.page, '[data-testid="home-page"]', 'a global member\'s Home');
        await axeClean(m.page, '[data-testid="home-page"]', 'a global member\'s Home');
        await shot(m.page, '8-global-member-home');
        await m.context.close();

        // Two tabs (5, path 3): after Sign Out in one, another tab's next read went out unsigned, and the visitors' answer
        // was kept under her key, with her layout. No tap needed: a doorbell or coming back to the tab did it.
        console.log('  Rua signs out in one tab, her Home open in two more (one hears it, one hears nothing):');
        await node.ask({ op: 'resetLimits' });
        const g = await openContext(browser, node.origin, { identity: rua, installDismissed: true });
        try {
            const gHears = await openTab(g.context, node.origin);
            const gDeaf = await openTab(g.context, node.origin, { deaf: true });
            for (const t of [g, gHears, gDeaf]) await land(t.page, node.origin);
            for (const t of [g, gHears, gDeaf]) await t.page.getByTestId('home-card-find').waitFor({ timeout: 30_000 });
            await wait(1_500);
            check((await homeEntries(g.page)).some((e) => e.key.endsWith(`|${rua.publicKey}`)), 'before: this browser keeps her Home');
            const out = await signOutIn(g.page);
            const gone = await gHears.page.getByTestId('home-signed-out').waitFor({ timeout: 5_000 }).then(() => Date.now() - out.at, () => null);
            check(gone !== null, `the tab that hears it drops her Home at once (${gone === null ? 'it stayed' : `${(gone / 1000).toFixed(1)} s after Confirm`})`);
            await out.reloaded;
            for (const t of [gHears, gDeaf]) {
                await ringHome(t.page);
                await t.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
            }
            await wait(4_000);
            const readsAfter = [gHears, gDeaf].flatMap((t) => t.net.since(out.at).filter((r) => r.path === '/api/home'));
            check(readsAfter.length === 0, `neither tab reads Home again, so no visitors' answer is read in her place (${readsAfter.length} × GET /api/home${readsAfter.length ? `, ${readsAfter.map((r) => `${r.signed ? 'signed' : 'unsigned'} ${r.status}`).join(',')}` : ''})`);
            const kept = (await homeEntries(g.page)).map((e) => e.key);
            check(!kept.some((k) => k.includes(rua.publicKey)), `(3) nothing is kept under her key (kept: ${kept.map((k) => k.replace(/^.*\|/, '…|').slice(0, 14)).join(', ') || 'nothing'})`);
            check(g.seen.violations.length === 0, `no document-policy violations${g.seen.violations.length ? `: ${JSON.stringify(g.seen.violations)}` : ''}`);
        } finally {
            await g.context.close();
        }
    } finally {
        const blocked = node.log.filter((l) => l.startsWith('BLOCKED-'));
        check(blocked.length === 0, `the global node reached nothing outside this machine${blocked.length ? `: ${blocked.join('; ')}` : ''}`);
        await node.stop();
    }
}

/** Every child of the grid by its testid: its box from the grid's own top-left corner, so a page that scrolls or a bar added above it moves nothing. */
async function gridBoxes(page) {
    return page.evaluate(() => {
        const grid = document.querySelector('[data-testid="home-grid"]');
        const g = grid.getBoundingClientRect();
        return {
            columns: Number(document.querySelector('[data-testid="home-page"]').dataset.columns),
            boxes: Object.fromEntries(Array.from(grid.children).map((el) => {
                const r = el.getBoundingClientRect();
                return [el.dataset.testid, { x: r.left - g.left, y: r.top - g.top, w: r.width, h: r.height }];
            })),
        };
    });
}

/**
 * Whether Arrange left every card Home draws where Home had it (the community card, which stands after Arrange's strip and tile, is
 * left out). Two or more columns have cells: every box within 4 px. One column has none, so the same order, widths and gaps, and a
 * card may be taller only by a band title that wraps one more line beside two arrows than beside a "…" (320 px × 1.3 text).
 */
function sameCards(home, arrange) {
    const ids = Object.keys(home.boxes).filter((id) => id !== 'home-card-community');
    const moved = [];
    let worst = 0;
    let taller = 0;
    ids.forEach((id, i) => {
        const was = home.boxes[id];
        const now = arrange.boxes[id];
        if (!now) { moved.push(`${id} gone`); return; }
        if (home.columns > 1) {
            const d = Math.max(Math.abs(now.x - was.x), Math.abs(now.y - was.y), Math.abs(now.w - was.w), Math.abs(now.h - was.h));
            worst = Math.max(worst, d);
            if (d > 4) moved.push(`${id} ${Math.round(d)} px (${Math.round(was.y)}→${Math.round(now.y)}, h ${Math.round(was.h)}→${Math.round(now.h)})`);
            return;
        }
        const grow = now.h - was.h;
        const prev = i ? ids[i - 1] : null;
        const gapWas = prev ? was.y - (home.boxes[prev].y + home.boxes[prev].h) : 0;
        const gapNow = prev && arrange.boxes[prev] ? now.y - (arrange.boxes[prev].y + arrange.boxes[prev].h) : 0;
        if (grow > 1) { taller++; worst = Math.max(worst, grow); }
        if (Math.abs(now.x - was.x) > 1 || Math.abs(now.w - was.w) > 1 || grow > 8 || grow < -1 || Math.abs(gapNow - gapWas) > 1) {
            moved.push(`${id} (x ${Math.round(was.x)}→${Math.round(now.x)}, w ${Math.round(was.w)}→${Math.round(now.w)}, h ${Math.round(was.h)}→${Math.round(now.h)}, gap ${Math.round(gapWas)}→${Math.round(gapNow)})`);
        }
    });
    const how = home.columns > 1
        ? `${ids.length} boxes within ${Math.round(worst * 10) / 10} px of Home's`
        : `${ids.length} cards in Home's order, widths and gaps${taller ? `, ${taller} taller by a wrapped band line (at most ${Math.round(worst * 10) / 10} px)` : ''}`;
    return { ok: moved.length === 0, how, moved };
}

/** No two cards in the grid overlap; in a column, each card starts within 20 px of the one above it (16 + 4 of rounding). */
async function packedRight(page, where) {
    const { kids, columns } = await page.evaluate(() => ({
        columns: Number(document.querySelector('[data-testid="home-page"]').dataset.columns),
        kids: Array.from(document.querySelector('[data-testid="home-grid"]').children).map((el) => {
            const r = el.getBoundingClientRect();
            return { id: el.dataset.testid, top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width };
        }),
    }));
    const overlaps = kids.flatMap((a, i) => kids.slice(i + 1).filter((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1).map((b) => `${a.id}/${b.id}`));
    check(overlaps.length === 0, `${where}: no two cards overlap${overlaps.length ? ` (${overlaps.join(' ')})` : ''}`);
    if (columns < 2) return;
    const narrow = Math.min(...kids.map((k) => k.width));
    const gaps = [];
    for (const k of kids) {
        if (k.width > narrow * 1.5) continue;
        const above = kids.filter((o) => o !== k && Math.abs(o.left - k.left) < 2 && o.bottom <= k.top + 1).sort((x, y) => y.bottom - x.bottom)[0];
        if (above && k.top - above.bottom > 20.5) gaps.push(`${k.id} ${Math.round(k.top - above.bottom)}px`);
    }
    check(gaps.length === 0, `${where}: no gap over any card in its column${gaps.length ? ` (${gaps.join(', ')})` : ''}`);
}

async function arrangeAcross(browser, root) {
    const before = process.env.HOME_BEFORE === '1';
    fs.mkdirSync(SHOTS_DIR, { recursive: true });
    console.log(`\nArrange at each width and in both themes${before ? ' (what main draws, for the pictures)' : ''}:`);
    // Each run is minutes long: HOME_ARRANGE_THEMES (light, dark) and HOME_ARRANGE_WIDTHS (320, 768, 1280, 1600) take part of it.
    const themes = (process.env.HOME_ARRANGE_THEMES || 'light,dark').split(',').map((s) => s.trim());
    // 1000 is the two-column width (the sidebar takes 256 px of it); 320 and 768 are one column, 1280 and 1600 three.
    const widths = (process.env.HOME_ARRANGE_WIDTHS || '320,768,1000,1280,1600').split(',').map((s) => Number(s.trim()));
    for (const dark of [false, true].filter((d) => themes.includes(d ? 'dark' : 'light'))) {
        for (const [width, height, large] of [[320, 720, true], [768, 900, false], [1000, 900, false], [1280, 900, false], [1600, 1000, false]].filter(([w]) => widths.includes(w))) {
            // A node each: these reloads would reach the node's own limit on reads from one address.
            const ana = memberIdentity('Ana');
            const node = await startNode(root, 'local', [{ publicKey: ana.publicKey, callsign: 'Ana', joinedDaysAgo: 1 }]);
            const { context, page } = await openContext(browser, node.origin, { identity: ana, dark, installDismissed: true });
            try {
                const tag = `${width}-${dark ? 'dark' : 'light'}`;
                const pic = (name) => page.screenshot({ path: path.join(SHOTS_DIR, `${before ? 'before' : 'after'}-${tag}-${name}.png`) });
                const open = async () => {
                    await page.goto(`${node.origin}/app`, { waitUntil: 'load' });
                    if (large) await scaleText(page);
                    await page.getByTestId('home-card-community').waitFor({ timeout: 30_000 }).catch(async (e) => {
                        await pic('failed');
                        console.log('STUCK', (await page.evaluate(() => document.body.innerText)).slice(0, 400).replace(/\s+/g, ' '), node.log.slice(-6).join(' / ').slice(0, 600));
                        throw e;
                    });
                    await wait(1_200);
                };
                await page.setViewportSize({ width, height });
                await open();
                // A newcomer's Home is Getting started alone: Skip gives the usual cards.
                const skip = page.getByTestId('home-card-start').getByRole('button', { name: /skip/i });
                if (await skip.count()) {
                    await skip.first().click();
                    await page.getByTestId('home-card-tips').waitFor({ timeout: 8_000 });
                    await wait(1_500); // its saves land before the page is read again
                    await open();
                }
                await pic('home');
                if (before) {
                    const edit = page.getByTestId('home-edit-open');
                    await edit.scrollIntoViewIfNeeded();
                    await edit.click();
                    await page.getByTestId('home-edit-dialog').waitFor();
                    await pic('edit-home');
                    continue;
                }
                await packedRight(page, `Home at ${tag}`);
                const homeBoxes = await gridBoxes(page);
                // Every element drawn in a card's body on Home, kept by reference: Arrange and Done must not unmount and mount
                // them again (A1 review, 4 Nov: a body that was another element in Arrange did, and a card whose body fetches
                // drew a shorter loading box, so cards packed after it could change cell).
                await page.evaluate(() => { window.__homeBodies = Array.from(document.querySelectorAll('section[data-testid^="home-card-"] *')).filter((el) => !el.closest('[data-testid^="card-band-"]')); });
                const replaced = () => page.evaluate(() => window.__homeBodies.filter((el) => !el.isConnected).map((el) => `${el.tagName.toLowerCase()}${el.dataset.testid ? `[${el.dataset.testid}]` : ''}`));
                const bodiesDrawn = await page.evaluate(() => window.__homeBodies.length);
                // The hold: half a second on a band, with no button under the pointer.
                // In the middle of the window: the tab bar stands over the bottom of the page at 320 px.
                await page.getByTestId('card-band-tips').evaluate((el) => el.scrollIntoView({ block: 'center' }));
                const band = await page.getByTestId('card-band-tips').locator('h2').boundingBox();
                await page.mouse.move(band.x + 4, band.y + 4);
                await page.mouse.down();
                await wait(700);
                await page.mouse.up();
                const barEl = page.getByTestId('home-arrange-bar');
                await barEl.waitFor({ timeout: 3_000 });
                check(true, `${tag}: a band held for half a second enters Arrange`);
                await page.keyboard.press('Escape');
                await barEl.waitFor({ state: 'detached' });
                await page.getByTestId('home-arrange-open').evaluate((el) => el.scrollIntoView({ block: 'center' }));
                await page.getByTestId('home-arrange-open').click();
                await barEl.waitFor();
                await wait(300);
                await packedRight(page, `Arrange at ${tag}`);
                await noSideScroll(page, `Arrange at ${tag}`);
                await touchTargets(page, '[data-testid="home-page"]', `Arrange at ${tag}`);
                await axeClean(page, '[data-testid="home-page"]', `Arrange at ${tag}`);
                // Slice A1 (DESIGN-home-arrange-in-place-fable.md §2.1): Arrange is Home itself. Every card Home draws is where it
                // was, in the same box (±4 px, for a band that wraps differently at 320 px x 1.3), measured from the grid's corner.
                const arrange = await gridBoxes(page);
                const arrangeBoxes = arrange.boxes;
                const same = sameCards(homeBoxes, arrange);
                check(same.ok, `${tag}: entering Arrange moves no card Home draws: ${same.how}${same.moved.length ? ` (${same.moved.join('; ')})` : ''}`);
                const goneInArrange = await replaced();
                check(bodiesDrawn > 20 && goneInArrange.length === 0, `${tag}: entering Arrange unmounts nothing in any card's body (${bodiesDrawn} elements kept${goneInArrange.length ? `, but ${goneInArrange.length} replaced: ${goneInArrange.slice(0, 6).join(' ')}` : ''})`);
                const strip = arrangeBoxes['home-arrange-strip'];
                const tile = arrangeBoxes['home-arrange-tile'];
                const community = arrangeBoxes['home-card-community'];
                const deepest = Math.max(...Object.entries(arrangeBoxes).filter(([id]) => !['home-arrange-strip', 'home-arrange-tile', 'home-card-community'].includes(id)).map(([, b]) => b.y + b.h));
                check(!!strip && !!tile && !!community && strip.y >= deepest - 1 && tile.y >= strip.y + strip.h - 1 && community.y >= tile.y + tile.h - 1,
                    `${tag}: the strip, the tile and the community card stand after every drawn card, in that order, each a full row (strip ${Math.round(strip?.w ?? 0)} px wide)`);
                // The bodies are quiet: dimmed, inert, hidden from a screen reader, and a real click on a row reaches nothing.
                const quiet = await page.evaluate(() => Array.from(document.querySelectorAll('[data-quiet]')).map((el) => ({
                    id: el.dataset.testid, opacity: getComputedStyle(el).opacity, events: getComputedStyle(el).pointerEvents, hidden: el.getAttribute('aria-hidden'), inert: el.inert,
                })));
                const drawn = Object.keys(arrangeBoxes).filter((id) => id.startsWith('home-card-')).length;
                check(quiet.length === drawn && quiet.every((q) => q.opacity === '0.55' && q.events === 'none' && q.hidden === 'true' && q.inert === true),
                    `${tag}: all ${drawn} bodies are quiet (opacity 0.55, no pointer events, aria-hidden, inert)${quiet.length === drawn ? '' : `, but ${quiet.length} are`}`);
                const row = await page.evaluate(() => {
                    const item = document.querySelector('[data-testid="card-body-market"] button, [data-testid="card-body-market"] a');
                    if (!item) return null;
                    item.scrollIntoView({ block: 'center' });
                    const r = item.getBoundingClientRect();
                    return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 20) };
                });
                if (row) {
                    await wait(200);
                    const url = page.url();
                    const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-quiet]') != null, row);
                    await page.mouse.click(row.x, row.y);
                    await wait(400);
                    check(!hit && page.url() === url && (await barEl.count()) === 1, `${tag}: a click on a row of a quiet card lands on the card, not the row: Arrange stays open and the page does not move on`);
                }
                await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 0));
                await wait(200);
                await pic('arrange');
                if (await page.getByTestId('home-arrange-strip').count()) {
                    await page.getByTestId('home-arrange-strip').evaluate((el) => el.scrollIntoView({ block: 'center' }));
                    await wait(200);
                    await pic('arrange-strip');
                    await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 0));
                    await wait(200);
                }
                // Tab walks the bar, the cards in her order, Add a card and Reset, with nothing skipped (an inert body has nothing to stop at).
                const inOrder = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="home-arrange-bar"] button, [data-testid="home-grid"] button:not([disabled]), [data-testid="home-arrange-reset"]')).filter((b) => !b.closest('[inert]')).map((b) => b.dataset.testid));
                await page.getByTestId('home-arrange-done').focus();
                const walked = [await page.evaluate(() => document.activeElement?.dataset.testid)];
                for (let i = 1; i < inOrder.length; i++) {
                    await page.keyboard.press('Tab');
                    walked.push(await page.evaluate(() => document.activeElement?.dataset.testid));
                }
                check(JSON.stringify(walked) === JSON.stringify(inOrder), `${tag}: Tab walks every control in her order (${walked.length} stops)${JSON.stringify(walked) === JSON.stringify(inOrder) ? '' : `: ${walked.join(' ')} vs ${inOrder.join(' ')}`}`);
                // Done stays on screen while the page scrolls.
                await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 1e6));
                await wait(150);
                const done = await page.getByTestId('home-arrange-done').boundingBox();
                check(!!done && done.y >= 0 && done.y + done.height <= height, `${tag}: Done stays on screen at the end of the page (top ${Math.round(done?.y ?? -1)})`);
                await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 0));
                // A move by keyboard: the place is said, focus stays, packing holds, and a reload reads it back.
                const order = () => page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="home-grid"] > [data-testid^="home-card-"]')).map((e) => e.dataset.testid.replace('home-card-', '')));
                const was = await order();
                const down = page.getByTestId('home-arrange-down-tips');
                await down.focus();
                const saved = page.waitForRequest((r) => r.url().endsWith('/api/members/preferences') && r.method() === 'POST');
                await page.keyboard.press('Enter');
                await saved;
                await wait(400);
                const now = await order();
                const at = was.indexOf('tips');
                const want = [...was];
                [want[at], want[at + 1]] = [want[at + 1], want[at]];
                check(JSON.stringify(now) === JSON.stringify(want), `${tag}: ↓ moves the card one place in the reading order (${now.join(' ')})`);
                check(await page.evaluate(() => document.activeElement?.dataset.testid === 'home-arrange-down-tips'), `${tag}: focus stays on the arrow`);
                check(/moved to \d+ of \d+/.test(await page.getByTestId('home-live').innerText()), `${tag}: the place is said`);
                await packedRight(page, `Arrange after a move at ${tag}`);
                await page.keyboard.press('Escape');
                await barEl.waitFor({ state: 'detached' });
                await wait(300);
                await packedRight(page, `Home after Done at ${tag}`);
                const goneAfterDone = await replaced();
                check(goneAfterDone.length === 0, `${tag}: Done unmounts nothing in any card's body either (${bodiesDrawn} elements kept${goneAfterDone.length ? `, but ${goneAfterDone.length} replaced: ${goneAfterDone.slice(0, 6).join(' ')}` : ''})`);
                await open();
                await page.getByTestId('home-arrange-open').evaluate((el) => el.scrollIntoView({ block: 'center' }));
                await page.getByTestId('home-arrange-open').click();
                await barEl.waitFor();
                check(JSON.stringify(await order()) === JSON.stringify(want), `${tag}: a reload reads the moved order back`);
                await page.getByTestId('home-arrange-up-tips').click();
                await wait(400);
                check(JSON.stringify(await order()) === JSON.stringify(was), `${tag}: ↑ puts it back`);
                // Whatever a key brings into view stands clear of the bar above it and the tab bar below it.
                const room = () => page.evaluate(() => {
                    const el = document.activeElement;
                    const box = el.getBoundingClientRect();
                    const nav = document.querySelector('[data-testid="mobile-bottom-nav"]')?.getBoundingClientRect();
                    return {
                        id: el.dataset.testid,
                        over: box.top - document.querySelector('[data-testid="home-arrange-bar"]').getBoundingClientRect().bottom,
                        under: (nav?.height ? nav.top : window.innerHeight) - box.bottom,
                    };
                });
                const clearOf = async (what, moves) => {
                    const seen = [];
                    for (const press of moves) {
                        await page.keyboard.press(press);
                        await wait(what.startsWith('Tab') || what.startsWith('Shift') ? 60 : 350);
                        const at = await room();
                        if (at.id !== 'home-arrange-done') seen.push(at);
                    }
                    const over = Math.min(...seen.map((s) => s.over));
                    const under = Math.min(...seen.map((s) => s.under));
                    check(over >= 0 && under >= 0, `${tag}: ${what} stays clear of both bars (closest ${Math.round(over)} px under the bar, ${Math.round(under)} px over the tab bar)`);
                };
                const movable = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid^="home-arrange-up-"]')).map((b) => b.dataset.testid.replace('home-arrange-up-', '')));
                const steps = (key) => movable.slice(1).map(() => key);
                await page.evaluate(() => document.querySelector('main')?.scrollTo(0, 1e6));
                await page.getByTestId(`home-arrange-up-${movable.at(-1)}`).focus();
                await clearOf('a card walked to the top', steps('Enter'));
                await clearOf('a card walked back down', steps('Enter'));
                await page.getByTestId('home-arrange-done').focus();
                const stops = inOrder.slice(1).map(() => 'Tab');
                await clearOf('Tab through Arrange', stops);
                await clearOf('Shift+Tab back through Arrange', stops.map(() => 'Shift+Tab'));
            } finally {
                await context.close();
                await node.stop();
            }
        }
    }
}

// ---------- Arrange: dragging a card (slice A2; L3 before it) ----------

/** Pointer, mouse or finger (CDP touch events, which Chromium turns into pointer events with `touch-action` honoured). */
function pointerDriver(page, cdp, mode) {
    let cur = { x: 0, y: 0 };
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x, y, id: 1 }] });
    const press = async (x, y) => { cur = { x, y }; if (mode === 'mouse') { await page.mouse.move(x, y); await page.mouse.down(); } else await touch('touchStart', x, y); };
    return {
        // A finger holds still past the 250 ms that lifts a card in Arrange (design §2.2); a mouse needs no hold.
        down: async (x, y) => { await press(x, y); if (mode === 'touch') await page.waitForTimeout(320); },
        /** Down with no hold: a finger that sets off at once is a swipe. */
        press,
        move: async (x, y, steps = 1) => {
            for (let i = 1; i <= steps; i++) {
                const at = { x: cur.x + ((x - cur.x) * i) / steps, y: cur.y + ((y - cur.y) * i) / steps };
                if (mode === 'mouse') await page.mouse.move(at.x, at.y); else await touch('touchMove', at.x, at.y);
                if (steps > 1) await wait(16);
            }
            cur = { x, y };
        },
        up: async () => { if (mode === 'mouse') await page.mouse.up(); else await touch('touchEnd'); },
        cancel: async () => { if (mode === 'touch') await touch('touchCancel'); },
    };
}

const boxOf = (page, testId) => page.getByTestId(testId).boundingBox();
const bandPoint = async (page, id) => { const b = await boxOf(page, `card-band-${id}`); return { x: b.x + 10, y: b.y + b.height / 2 }; };
/** A point on a card's quiet body, under its band: the whole card is the handle in Arrange (A2). */
const bodyPoint = async (page, id) => { const b = await boxOf(page, `home-card-${id}`); return { x: b.x + 30, y: b.y + Math.min(b.height - 12, 48 + Math.max(24, (b.height - 48) / 2)) }; };
const movableOrder = (page) => page.evaluate(() => Array.from(document.querySelectorAll('[data-testid^="home-arrange-up-"]')).map((b) => b.dataset.testid.replace('home-arrange-up-', '')));
/** The order the cards are laid out in while one is held: the grid's `order`, which the page sets to the drop's order. */
const previewOrder = (page) => page.evaluate(() => Array.from(document.querySelectorAll('[data-testid^="home-arrange-up-"]'))
    .map((b) => b.dataset.testid.replace('home-arrange-up-', ''))
    .map((id, i) => ({ id, i, order: Number(getComputedStyle(document.querySelector(`[data-testid="home-card-${id}"]`)).order) || 0 }))
    .sort((a, b) => a.order - b.order || a.i - b.i).map((c) => c.id));
const isLifted = (page, id) => page.evaluate((i) => document.querySelector(`[data-testid="home-card-${i}"]`)?.getAttribute('data-lifted') === 'true', id);
const ghostBox = (page) => page.evaluate(() => { const g = document.querySelector('[data-testid="home-arrange-ghost"]'); if (!g) return null; const r = g.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
const holds = (b, p, slack = 2) => !!b && p.x >= b.x - slack && p.x <= b.x + b.width + slack && p.y >= b.y - slack && p.y <= b.y + b.height + slack;
/** The list the node holds for her, read from its own table: the cards that can move, in the saved order. */
async function savedMovable(node, key, among) {
    const rows = await node.ask({ op: 'sql', sql: "SELECT pref_value AS v FROM member_preferences WHERE public_key = ? AND pref_key = 'home.layout'", params: [key], all: true });
    const layout = typeof rows[0].v === 'string' ? JSON.parse(rows[0].v) : rows[0].v;
    return layout.cards.map((c) => c.id).filter((id) => among.includes(id));
}
/** The page, signed in as Ana with the usual cards, and Arrange open (`arrange: false` leaves Home as it is). */
async function openArranged(browser, root, { mode = 'mouse', calm = true, width, height, large = false, dark = false, arrange: openIt = true }) {
    const ana = memberIdentity('Ana');
    const node = await startNode(root, 'local', [{ publicKey: ana.publicKey, callsign: 'Ana', joinedDaysAgo: 1 }]);
    const { context, page } = await openContext(browser, node.origin, { identity: ana, dark, installDismissed: true, calm, touch: mode === 'touch' });
    const saves = { n: 0 };
    page.on('request', (r) => { if (r.url().endsWith('/api/members/preferences') && r.method() === 'POST') saves.n++; });
    const open = async () => {
        await page.goto(`${node.origin}/app`, { waitUntil: 'load' });
        if (large) await scaleText(page);
        await page.getByTestId('home-card-community').waitFor({ timeout: 30_000 });
        await wait(1_200);
    };
    await page.setViewportSize({ width, height });
    await open();
    const skip = page.getByTestId('home-card-start').getByRole('button', { name: /skip/i });
    if (await skip.count()) {
        await skip.first().click();
        await page.getByTestId('home-card-tips').waitFor({ timeout: 8_000 });
        await wait(1_500);
        await open();
    }
    const arrange = async () => {
        await page.getByTestId('home-arrange-open').evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await page.getByTestId('home-arrange-open').click();
        await page.getByTestId('home-arrange-bar').waitFor();
        await wait(400);
    };
    const bandTouch = await page.getByTestId('card-band-tips').evaluate((el) => getComputedStyle(el).touchAction);
    if (openIt) await arrange();
    const cdp = await context.newCDPSession(page);
    return { ana, node, context, page, saves, open, arrange, bandTouch, d: pointerDriver(page, cdp, mode) };
}
/** The pointer carried to a card's top or bottom half. */
async function carryTo(page, d, id, half, steps = 14) {
    const b = await boxOf(page, `home-card-${id}`);
    await d.move(b.x + 40, b.y + b.height * (half === 'top' ? 0.25 : 0.75), steps);
}
/** The page scrolled so a card stands just under the bar. */
async function showUnderBar(page, id) {
    await page.evaluate((i) => {
        const bar = document.querySelector('[data-testid="home-arrange-bar"]').getBoundingClientRect();
        const el = document.querySelector(`[data-testid="home-card-${i}"]`);
        document.querySelector('main').scrollTop += el.getBoundingClientRect().top - bar.bottom - 8;
    }, id);
    await wait(200);
}
/** Whatever focus is on, and how far it stands clear of the bar above and the tab bar below. */
const focusRoom = (page) => page.evaluate(() => {
    const el = document.activeElement;
    const box = el.getBoundingClientRect();
    const nav = document.querySelector('[data-testid="mobile-bottom-nav"]')?.getBoundingClientRect();
    return { id: el.dataset.testid, over: box.top - document.querySelector('[data-testid="home-arrange-bar"]').getBoundingClientRect().bottom, under: (nav?.height ? nav.top : window.innerHeight) - box.bottom };
});
const savedAfter = (page) => page.waitForRequest((r) => r.url().endsWith('/api/members/preferences') && r.method() === 'POST');
const mainTop = (page) => page.evaluate(() => document.querySelector('main').scrollTop);

async function dragAcross(browser, root) {
    console.log('\nDrag in Arrange (slice A2):');
    // DRAG_PARTS=1,2 runs only those parts (each is minutes long).
    const part = (n) => !process.env.DRAG_PARTS || process.env.DRAG_PARTS.split(',').includes(n);
    // 1. A card taken by its body and carried over another, with the mouse and a finger, motion on and reduced, wide and narrow:
    // the band in hand, the card dimmed where it will land, and the list saved is the one on screen.
    for (const [width, height] of part('1') ? [[1280, 900], [360, 2600]] : []) {
        for (const mode of ['mouse', 'touch']) {
            for (const calm of [true, false]) {
                const tag = `${mode}, ${calm ? 'reduced motion' : 'motion on'}, ${width} px`;
                const h = await openArranged(browser, root, { mode, calm, width, height });
                const { page, node, d, ana } = h;
                try {
                    check(h.bandTouch === 'auto', `${tag}: a band outside Arrange leaves touch-action alone (${h.bandTouch})`);
                    const was = await movableOrder(page);
                    check(was.length >= 5, `${tag}: Arrange holds ${was.length} cards that move (${was.join(' ')})`);
                    const src = was[Math.min(4, was.length - 1)];
                    const dst = was[1];
                    const touchActions = await page.evaluate((id) => ({ card: getComputedStyle(document.querySelector(`[data-testid="home-card-${id}"]`)).touchAction, band: getComputedStyle(document.querySelector(`[data-testid="card-band-${id}"]`)).touchAction }), src);
                    check(touchActions.card === 'pan-y' && touchActions.band === 'auto', `${tag}: in Arrange a card keeps touch-action: pan-y and its band none of its own (${touchActions.card}, ${touchActions.band})`);
                    await showUnderBar(page, dst);
                    const beforeDst = await boxOf(page, `home-card-${dst}`);
                    const p = await bodyPoint(page, src);
                    const saves0 = h.saves.n;
                    // Every slide the page asks for is a call to animate(): counted, so "no slides" is a number.
                    await page.evaluate(() => { window.__slides = 0; const o = Element.prototype.animate; Element.prototype.animate = function (...a) { window.__slides++; return o.apply(this, a); }; });
                    check(!(await ghostBox(page)), `${tag}: no band is carried before a card is held`);
                    await d.down(p.x, p.y);
                    if (mode === 'mouse') {
                        await d.move(p.x + 2, p.y + 2);
                        check(!(await isLifted(page, src)), `${tag}: a press on a quiet body that has barely moved lifts nothing`);
                    }
                    await d.move(p.x + 12, p.y + 12, 3);
                    await wait(100);
                    check(await isLifted(page, src), `${tag}: the card taken by its body lifts, dimmed in its place with a dashed ring`);
                    const g = await ghostBox(page);
                    check(holds(g, { x: p.x + 12, y: p.y + 12 }, 4) && g.height >= 46 && g.height <= 80, `${tag}: its band is under the pointer, ${g ? Math.round(g.height) : 0} px tall`);
                    const lifted = await page.evaluate((id) => { const s = getComputedStyle(document.querySelector(`[data-testid="home-card-${id}"]`)); return { body: getComputedStyle(document.querySelector(`[data-testid="card-body-${id}"]`)).opacity, outline: s.outlineStyle, transform: s.transform }; }, src);
                    check(lifted.body === '0.4' && lifted.outline === 'dashed' && lifted.transform === 'none', `${tag}: the card itself stays in the grid, its body at 40 % and a dashed ring, never moved by a transform (${JSON.stringify(lifted)})`);
                    await carryTo(page, d, dst, 'top');
                    await wait(calm ? 150 : 450);
                    const afterDst = await boxOf(page, `home-card-${dst}`);
                    check(Math.abs(afterDst.y - beforeDst.y) > 2 || Math.abs(afterDst.x - beforeDst.x) > 2, `${tag}: the card under the pointer made room while the other was held`);
                    const pointer = { x: beforeDst.x + 40, y: beforeDst.y + beforeDst.height * 0.25 };
                    const preview = await boxOf(page, `home-card-${src}`);
                    check(pointer.x >= preview.x && pointer.x <= preview.x + preview.width, `${tag}: the dimmed card is drawn in the pointer's column`);
                    if (width < 600) check(holds(preview, pointer), `${tag}: one column, the dimmed card is drawn under the pointer`);
                    const shown = await previewOrder(page);
                    check(h.saves.n === saves0, `${tag}: nothing is saved while the card is held`);
                    const saved = savedAfter(page);
                    await d.up();
                    await saved;
                    await wait(calm ? 250 : 650);
                    const slides = await page.evaluate(() => window.__slides);
                    check(calm ? slides === 0 : slides > 0, `${tag}: ${calm ? 'nothing slid' : 'the cards slid'} (${slides} slide${slides === 1 ? '' : 's'} asked for)`);
                    const got = await movableOrder(page);
                    check(JSON.stringify(got) === JSON.stringify(shown), `${tag}: released, the order is the one the preview showed (${got.join(' ')})`);
                    if (width < 600) {
                        const want = was.filter((x) => x !== src);
                        want.splice(1, 0, src);
                        check(JSON.stringify(got) === JSON.stringify(want), `${tag}: one column, pointed at card 2's top, card ${was.indexOf(src) + 1} stands where card 2 stood`);
                    }
                    check(!(await isLifted(page, src)) && !(await page.evaluate(() => document.querySelector('[data-testid="home-arrange-ghost"]'))), `${tag}: the dimming and the carried band are gone`);
                    check(JSON.stringify(await savedMovable(node, ana.publicKey, was)) === JSON.stringify(shown), `${tag}: the node's saved layout holds the preview's order`);
                    const room = await focusRoom(page);
                    check(room.id?.startsWith('home-arrange-') && room.id.endsWith(src) && room.over >= 0 && room.under >= 0, `${tag}: focus reads where the card landed, clear of both bars (${room.id}, ${Math.round(room.over)} px under the bar, ${Math.round(room.under)} px over the tab bar)`);
                    await packedRight(page, `${tag}: after a drop`);
                    await h.open();
                    await h.arrange();
                    check(JSON.stringify(await movableOrder(page)) === JSON.stringify(shown), `${tag}: a reload reads the dragged order back`);
                    // The arrows still work after a drag, and save the same way.
                    const k = shown.indexOf(src);
                    const dir = k < shown.length - 1 ? 'down' : 'up';
                    const arrow = page.getByTestId(`home-arrange-${dir}-${src}`);
                    await arrow.evaluate((el) => el.scrollIntoView({ block: 'center' }));
                    const arrowSaved = savedAfter(page);
                    await arrow.click();
                    await arrowSaved;
                    await wait(300);
                    const swapped = [...shown];
                    const j = dir === 'down' ? k + 1 : k - 1;
                    [swapped[k], swapped[j]] = [swapped[j], swapped[k]];
                    check(JSON.stringify(await movableOrder(page)) === JSON.stringify(swapped), `${tag}: ${dir === 'down' ? '↓' : '↑'} still moves it one place`);
                    check(JSON.stringify(await savedMovable(node, ana.publicKey, was)) === JSON.stringify(swapped), `${tag}: and the node holds that`);
                } finally {
                    await h.context.close();
                    await node.stop();
                }
            }
        }
    }
    // 2. What cancels, what is a tap, and what can't be lifted (the mouse, motion on).
    if (part('2')) {
        const h = await openArranged(browser, root, { mode: 'mouse', calm: false, width: 1280, height: 1500 });
        const { page, node, d } = h;
        try {
            const was = await movableOrder(page);
            const src = was[3];
            const dst = was[0];
            const barUp = () => page.getByTestId('home-arrange-bar').count();
            const p = await bodyPoint(page, src);
            const n = h.saves.n;
            await d.down(p.x, p.y);
            await d.up();
            await wait(300);
            check(h.saves.n === n && (await barUp()) === 1 && JSON.stringify(await movableOrder(page)) === JSON.stringify(was), 'a tap on a quiet body with no movement is a tap: nothing saved, nothing opened, Arrange still open');
            const arrowAt = await boxOf(page, `home-arrange-down-${src}`);
            await d.down(arrowAt.x + arrowAt.width / 2, arrowAt.y + arrowAt.height / 2);
            await d.move(arrowAt.x + 30, arrowAt.y + 60, 4);
            check(!(await isLifted(page, src)), 'a press on an arrow never lifts the card');
            await d.up();
            await wait(400);
            const afterArrowPress = await movableOrder(page);
            const lift = async () => {
                const q = await bodyPoint(page, src);
                await d.down(q.x, q.y);
                await d.move(q.x + 12, q.y + 12, 3);
                await carryTo(page, d, dst, 'top');
                await wait(450);
                check(await isLifted(page, src), 'a card is in the air');
            };
            await lift();
            await page.keyboard.press('Escape');
            await wait(450);
            check(!(await isLifted(page, src)) && !(await ghostBox(page)) && JSON.stringify(await movableOrder(page)) === JSON.stringify(afterArrowPress), 'Escape puts the card back and the band goes');
            check((await barUp()) === 1, 'and that Escape leaves Arrange open');
            const n2 = h.saves.n;
            await d.up();
            await wait(300);
            check(h.saves.n === n2, 'letting go after Escape saves nothing');
            await packedRight(page, 'after Escape');
            await lift();
            await page.evaluate(() => window.dispatchEvent(new Event('blur')));
            await wait(450);
            check(!(await isLifted(page, src)), 'a window blur puts the card down');
            await d.up();
            await wait(300);
            check(h.saves.n === n2 && JSON.stringify(await movableOrder(page)) === JSON.stringify(afterArrowPress), 'and saves nothing');
            await page.keyboard.press('Escape');
            await page.getByTestId('home-arrange-bar').waitFor({ state: 'detached' });
            check(true, 'Escape with nothing in the air still ends Arrange');
            await h.arrange();
            // The fixed cards: no handle, so a press on them lifts nothing.
            const needsTouch = await page.getByTestId('home-card-needs').evaluate((el) => getComputedStyle(el).touchAction).catch(() => null);
            check(needsTouch !== 'pan-y', `a card that stays here carries no handle (${needsTouch})`);
            const np = await bodyPoint(page, 'needs').catch(() => null);
            if (np) {
                await d.down(np.x, np.y);
                await d.move(np.x + 12, np.y + 40, 4);
                check(await page.evaluate(() => !document.querySelector('[data-lifted="true"]')), 'a card that stays here does not lift');
                await d.up();
            }
            // Carried onto the community card, which stays last: the nearest place, and the fixed cards stand first and last.
            const now = await movableOrder(page);
            const q = await bodyPoint(page, now[0]);
            await d.down(q.x, q.y);
            await d.move(q.x + 12, q.y + 12, 3);
            await carryTo(page, d, 'community', 'top');
            await wait(450);
            const shown = await previewOrder(page);
            const saved = savedAfter(page);
            await d.up();
            await saved.catch(() => null);
            await wait(450);
            // Where it goes is the nearest box to the pointer (design §2.3), which below the grid and after the page has scrolled
            // under it need not be the last place; what must hold is that the drop is what the preview showed.
            check(JSON.stringify(await movableOrder(page)) === JSON.stringify(shown), `carried onto the community card, the drop is what the preview showed (${now[0]}: ${now.join(' ')} → ${shown.join(' ')})`);
            const dom = await page.evaluate(() => Array.from(document.querySelector('[data-testid="home-grid"]').children).map((e) => e.dataset.testid.replace('home-card-', '')));
            check(dom.at(-1) === 'community' && dom[0] === 'needs', `the fixed cards stand first and last (${dom.join(' ')})`);
            await packedRight(page, 'after a drop to the end');
        } finally {
            await h.context.close();
            await node.stop();
        }
    }
    // 2b. A finger: a swipe that starts on a card scrolls the page and lifts nothing; a still hold lifts, and then the page
    // does not scroll from under it (design §2.2: the still hold, then touchmove prevented); the system taking the finger back
    // puts the card down and saves nothing. Chromium's touch emulation stands in for a phone's browser here.
    if (part('2')) {
        const h = await openArranged(browser, root, { mode: 'touch', calm: false, width: 360, height: 760 });
        const { page, node, d } = h;
        try {
            const was = await movableOrder(page);
            await showUnderBar(page, was[1]);
            const n = h.saves.n;
            const p = await bodyPoint(page, was[1]);
            const top0 = await mainTop(page);
            await d.press(p.x, p.y);
            await d.move(p.x, p.y - 240, 8);
            await d.up();
            await wait(600);
            const top1 = await mainTop(page);
            check(top1 > top0 + 60 && !(await page.evaluate(() => !!document.querySelector('[data-lifted="true"]'))), `a swipe that starts on a card scrolls the page (${top0} → ${top1} px) and lifts nothing`);
            await showUnderBar(page, was[1]);
            const q = await bodyPoint(page, was[1]);
            const top2 = await mainTop(page);
            await d.down(q.x, q.y);
            check(await isLifted(page, was[1]), 'a finger held still for 250 ms lifts the card, before it moves');
            await d.move(q.x, q.y - 120, 6);
            await wait(200);
            const top3 = await mainTop(page);
            check(Math.abs(top3 - top2) < 2, `once a card is lifted the page does not scroll from under the finger (${top2} → ${top3} px)`);
            await d.cancel();
            await wait(450);
            check(!(await isLifted(page, was[1])) && JSON.stringify(await movableOrder(page)) === JSON.stringify(was) && h.saves.n === n, 'a cancelled finger puts the card back and saves nothing');
            await packedRight(page, 'after a cancelled finger');
        } finally {
            await h.context.close();
            await node.stop();
        }
    }
    // 2c. The hold on Home goes on as a drag: the band held with the button or the finger still down opens Arrange with the
    // card already in the hand, and the first movement moves it (no second press).
    for (const mode of part('2') ? ['mouse', 'touch'] : []) {
        const h = await openArranged(browser, root, { mode, calm: false, width: 1280, height: 1100, arrange: false });
        const { page, node, d, ana } = h;
        try {
            const ids = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="home-grid"] > [data-testid^="home-card-"]')).map((e) => e.dataset.testid.replace('home-card-', '')).filter((i) => i !== 'needs' && i !== 'community'));
            const src = ids[ids.length - 1];
            const p = await bandPoint(page, src);
            await d.press(p.x, p.y);
            await page.waitForTimeout(700);
            check((await page.getByTestId('home-arrange-bar').count()) === 1, `${mode}: a band held on Home opens Arrange`);
            check(await isLifted(page, src), `${mode}: with its card already lifted, under the same press`);
            const band = await ghostBox(page);
            check(holds(band, p, 6), `${mode}: the band is carried under the pointer that held it`);
            const was = await movableOrder(page);
            await carryTo(page, d, was[0], 'top');
            await wait(450);
            const shown = await previewOrder(page);
            check(shown[0] === src, `${mode}: the first movement moves it (${shown.join(' ')})`);
            const saved = savedAfter(page);
            await d.up();
            await saved;
            await wait(400);
            check(JSON.stringify(await savedMovable(node, ana.publicKey, was)) === JSON.stringify(shown), `${mode}: let go, the node holds the preview's order`);
            await packedRight(page, `${mode}: after a drag that began on Home`);
        } finally {
            await h.context.close();
            await node.stop();
        }
    }
    // 3. The page scrolls near the edge while a card is held, and the band stays under the pointer.
    if (part('3')) {
        const h = await openArranged(browser, root, { mode: 'mouse', calm: false, width: 1280, height: 420 });
        const { page, node, d } = h;
        try {
            const was = await movableOrder(page);
            await page.evaluate(() => document.querySelector('main').scrollTo(0, 0));
            await wait(150);
            const p = await bandPoint(page, was[1]);
            await d.down(p.x, p.y);
            await d.move(p.x + 12, p.y + 12, 3);
            await d.move(p.x + 12, 405, 10);
            const top0 = await mainTop(page);
            await wait(700);
            const top1 = await mainTop(page);
            check(top1 > top0 + 40, `held near the bottom edge, the page scrolls (${top0} → ${top1} px)`);
            check(holds(await ghostBox(page), { x: p.x + 12, y: 405 }, 4), 'and the band stays under the pointer while it does');
            await d.move(p.x + 12, 210, 8);
            await wait(300);
            const wheelFrom = await mainTop(page);
            await page.mouse.wheel(0, -120);
            await wait(250);
            const wheelTo = await mainTop(page);
            check(wheelTo !== wheelFrom && holds(await ghostBox(page), { x: p.x + 12, y: 210 }, 4), `a wheel turned the page (${wheelFrom} → ${wheelTo} px) and the band stayed under the pointer`);
            await page.keyboard.press('Escape');
            await d.up();
            await wait(300);
            check(JSON.stringify(await movableOrder(page)) === JSON.stringify(was), 'Escape after a scroll puts it back');
        } finally {
            await h.context.close();
            await node.stop();
        }
    }
    // 4. Mid-drag at each width and in both themes: no overlap, no sideways scroll, axe clean; the pictures.
    for (const dark of part('4') ? [false, true] : []) {
        for (const [width, height, large] of [[320, 2200, true], [768, 2200, false], [1280, 900, false], [1600, 1000, false]]) {
            const tag = `${width}-${dark ? 'dark' : 'light'}`;
            const h = await openArranged(browser, root, { mode: 'mouse', calm: false, width, height, large, dark });
            const { page, node, d } = h;
            try {
                const was = await movableOrder(page);
                const src = was[large ? 2 : Math.min(4, was.length - 1)];
                await showUnderBar(page, was[1]);
                const p = await bodyPoint(page, src);
                await d.down(p.x, p.y);
                await d.move(p.x + 12, p.y + 12, 3);
                await carryTo(page, d, was[1], 'top');
                await wait(500);
                check(await isLifted(page, src), `${tag}: a card is in the air`);
                await noSideScroll(page, `${tag} mid-drag`);
                await axeClean(page, '[data-testid="home-page"]', `${tag} mid-drag`);
                fs.mkdirSync(SHOTS_DIR, { recursive: true });
                await page.screenshot({ path: path.join(SHOTS_DIR, `drag-${tag}.png`) });
                const saved = savedAfter(page);
                await d.up();
                await saved;
                await wait(500);
                await packedRight(page, `${tag}: after the drop`);
                await page.screenshot({ path: path.join(SHOTS_DIR, `drag-${tag}-dropped.png`) });
            } finally {
                await h.context.close();
                await node.stop();
            }
        }
    }
    // 5. Twenty scripted drops at 1280 px (design §5's stop: more than 2 landing in a column other than the pointer's). Each takes
    // a card by its body and points at the top quarter or the lower three quarters of another card, as a person aims.
    if (part('5')) {
        const h = await openArranged(browser, root, { mode: 'mouse', calm: true, width: 1280, height: 1400 });
        const { page, node, d } = h;
        try {
            const columns = await page.evaluate(() => Number(document.querySelector('[data-testid="home-page"]').dataset.columns));
            const hops = [];
            let drops = 0;
            for (let k = 0; k < 20; k++) {
                await page.evaluate(() => document.querySelector('main').scrollTo(0, 0));
                await wait(150);
                const now = await movableOrder(page);
                const src = now[k % now.length];
                const dst = now[(k * 3 + 1 + Math.floor(k / now.length)) % now.length] === src ? now[(k + 1) % now.length] : now[(k * 3 + 1 + Math.floor(k / now.length)) % now.length];
                const half = k % 2 ? 'bottom' : 'top';
                const target = await boxOf(page, `home-card-${dst}`);
                const pointer = { x: target.x + 40, y: target.y + target.height * (half === 'top' ? 0.25 : 0.75) };
                const p = await bodyPoint(page, src);
                await d.down(p.x, p.y);
                await d.move(p.x + 12, p.y + 12, 3);
                await d.move(pointer.x, pointer.y, 12);
                await wait(150);
                const preview = await boxOf(page, `home-card-${src}`);
                const shown = await previewOrder(page);
                const saved = savedAfter(page).catch(() => null);
                await d.up();
                if (JSON.stringify(shown) !== JSON.stringify(now)) await saved;
                await wait(250);
                const landed = await boxOf(page, `home-card-${src}`);
                drops++;
                const inColumn = pointer.x >= landed.x && pointer.x <= landed.x + landed.width;
                if (!inColumn) hops.push(`${src} → ${dst} (${half})`);
                check(Math.abs(landed.x - preview.x) < 2 && Math.abs(landed.y - preview.y) < 2, `drop ${k + 1}: ${src} pointed at ${dst}'s ${half}, landed where the preview showed`);
                check(JSON.stringify(await movableOrder(page)) === JSON.stringify(shown), `drop ${k + 1}: the order saved is the preview's`);
            }
            console.log(`  · 20 scripted drops at 1280 px, ${columns} columns: ${hops.length} landed in a column other than the pointer's${hops.length ? ` (${hops.join('; ')})` : ''}`);
            check(drops === 20 && hops.length <= 2, `at most 2 of 20 drops land a column over (design §5's stop): ${hops.length}`);
            await packedRight(page, 'after twenty drops');
        } finally {
            await h.context.close();
            await node.stop();
        }
    }
}

async function main() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-home-check-'));
    let browser;
    try {
        await build({ root: PWA_DIR, logLevel: 'warn', build: { outDir: path.join(root, 'public'), emptyOutDir: true } });
        browser = await chromium.launch();
        console.log('The web app as built; Chromium at 320 px, 1.3x text, reduced motion.');
        const only = process.env.HOME_ONLY?.split(',').map((n) => n.trim()).filter(Boolean);
        for (const run of [localMember, twoTabs, pointedAtAnother, globalNode, arrangeAcross, dragAcross, chatCard].filter((r) => !only?.length || only.includes(r.name))) {
            try {
                await run(browser, root);
            } catch (e) {
                failures.push(e instanceof Failure ? e.message : String(e?.stack || e));
                console.error(`  ✗ ${e instanceof Failure ? e.message : e?.stack || e}`);
            }
        }
    } finally {
        await browser?.close();
        fs.rmSync(root, { recursive: true, force: true });
    }
    console.log(`\nScreenshots: ${SHOTS_DIR}`);
    if (failures.length) {
        console.error(`\n❌ ${failures.length} check(s) failed.`);
        process.exit(1);
    }
    console.log('\n⭐️ Home holds in the web app against real nodes at 320 px with 1.3x text.');
}

main().catch((e) => { console.error('❌', e); process.exit(1); });
