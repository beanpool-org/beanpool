/**
 * Messages → Groups on the web (the phone's Talk → Groups; Marty, 16 Oct: "no group button at the top"), in headless
 * Chromium against a REAL node on this machine (e2e/home-node-harness.ts). The web app is built as it ships and served
 * by that node.
 *
 *   1. Ana (convenor of the harness's "Garden group", and a DM from Kofi) opens Chat → Groups: her group is listed, Kofi's
 *      DM is not, and the top offers Find groups and New group. New group opens the Commons form; the group she makes
 *      there opens straight into its chat, and back on Groups both her groups are listed. Find groups opens Commons.
 *   2. Ben, in no group, sees the empty Groups view: what a group is, New group, and Find a group to join.
 *   3. Both at 320 px with 1.3x text and at 1280 px, in Light, Classic and Dark: no sideways scroll, both panes on screen.
 *   4. Messages at 320 x 569 with 1.3x text, a message request waiting (slice CH2), in the three looks: the tool row is one
 *      line, the first chat is above the tab bar, and nothing scrolls sideways. The Beans sorts and the search by listing
 *      title find the deals with a person, on chats the node lists on no listing.
 *   5. The bell's unread row, tapped on Message requests and over an open chat, lands on Messages; the chat keeps its draft.
 *
 * Run: node e2e/groups-tab-check.mjs (from apps/pwa). GT_TMP sets where the build and the node's data go (os.tmpdir());
 * GT_SHOTS a folder for screenshots. Needs Chromium for Playwright once:
 * pnpm --filter @beanpool/pwa exec playwright install --only-shell chromium
 */
/* global URL, console, process, setTimeout, document, localStorage, indexedDB -- Node, and the page's side of evaluate() */
import { build } from 'vite';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const PWA_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_DIR = path.resolve(PWA_DIR, '../server');
process.chdir(PWA_DIR);
const TMP = process.env.GT_TMP || os.tmpdir();
const SHOTS = process.env.GT_SHOTS || '';
const SIZES = [
    { name: '320', viewport: { width: 320, height: 720 }, textScale: 1.3 },
    { name: '1280', viewport: { width: 1280, height: 800 }, textScale: 1 },
];

/** The three looks (lib/useTheme.ts): the stored choice, whose 'dark' is Classic, and Dark is 'night'. */
const LOOKS = [
    { name: 'Light', stored: 'light', dark: false },
    { name: 'Classic', stored: 'dark', dark: true },
    { name: 'Dark', stored: 'night', dark: true },
];
const SMALL = { name: '320x569', viewport: { width: 320, height: 569 }, textScale: 1.3 };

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

async function startNode(root, members) {
    const dataDir = fs.mkdtempSync(path.join(TMP, 'bp-gt-data-'));
    const child = spawn(process.execPath, ['--import', 'tsx', '../pwa/e2e/home-node-harness.ts'], {
        cwd: SERVER_DIR,
        env: { ...process.env, BEANPOOL_DATA_DIR: dataDir, FIXTURE_ROOT: root, FIXTURE_PROFILE: 'local', FIXTURE_MEMBERS: JSON.stringify(members) },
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
    return { ask, log, stop, origin: `https://localhost:${port}` };
}

/** A signed-in member's browser at one size and look: the key put where the app keeps it, then the app reloaded. */
async function openAs(browser, node, identity, size, look) {
    const context = await browser.newContext({ viewport: size.viewport, ignoreHTTPSErrors: true, reducedMotion: 'reduce', colorScheme: look.dark ? 'dark' : 'light' });
    await context.addInitScript((mode) => {
        try {
            localStorage.setItem('beanpool-theme-mode', mode);
            localStorage.setItem('beanpool-install-dismissed-forever', '1');
        } catch { /* none */ }
    }, look.stored);
    const otherHosts = new Set();
    await context.route((url) => url.hostname !== 'localhost', (route) => {
        otherHosts.add(new URL(route.request().url()).hostname);
        return route.abort();
    });
    const page = await context.newPage();
    await page.goto(`${node.origin}/app`, { waitUntil: 'load' });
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
    await node.ask({ op: 'resetLimits' });
    await page.goto(`${node.origin}/app`, { waitUntil: 'load' });
    if (size.textScale !== 1) await page.addStyleTag({ content: `html { font-size: ${size.textScale * 100}% !important; }` });
    return { context, page, otherHosts };
}

const chips = (page) => page.getByTestId('conversation-filter-chips');
async function openGroups(page) {
    await page.getByRole('button', { name: /Chat/ }).first().click({ timeout: 30_000 });
    await chips(page).getByRole('button', { name: /^Groups/ }).click({ timeout: 30_000 });
}

async function fits(page, where, wide) {
    const m = await page.evaluate(() => {
        const row = document.querySelector('[data-testid="conversation-filter-chips"]');
        const vw = document.documentElement.clientWidth;
        const buttons = row ? Array.from(row.querySelectorAll('button')) : [];
        return {
            over: document.documentElement.scrollWidth - vw,
            chips: buttons.map((b) => b.textContent),
            offScreen: buttons.filter((b) => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > vw + 0.5; }).map((b) => b.textContent),
            rowScrolls: row ? row.scrollWidth - row.clientWidth : -1,
        };
    });
    check(m.over <= 1, `${where}: no sideways scroll${wide ? '' : ' at 320 px with 1.3x text'}${m.over > 1 ? ` (it scrolls ${m.over}px)` : ''}`);
    check(m.chips.length === 2 && m.offScreen.length === 0 && m.rowScrolls <= 1,
        `${where}: both panes on screen (${JSON.stringify(m.chips)}${m.offScreen.length ? `, off screen ${JSON.stringify(m.offScreen)}` : ''})`);
}

/** The page is drawn in the look asked for: the .dark class, and Dark's own set beside Classic's. */
async function inLook(page, look, where) {
    const drawn = await page.evaluate(() => ({ dark: document.documentElement.classList.contains('dark'), set: document.documentElement.getAttribute('data-bp-theme') }));
    check(drawn.dark === look.dark && (drawn.set === 'night') === (look.stored === 'night'), `${where}: drawn in ${look.name} (${JSON.stringify(drawn)})`);
}

async function shot(page, name) {
    if (!SHOTS) return;
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }).catch((e) => console.error('shot', name, e?.message));
}

async function main() {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
    if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
    const root = fs.mkdtempSync(path.join(TMP, 'bp-gt-check-'));
    const ana = memberIdentity('Ana');
    const ben = memberIdentity('Ben');
    let browser = null;
    let node = null;
    try {
        console.log('Building the web app…');
        await build({ root: PWA_DIR, logLevel: 'warn', build: { outDir: path.join(root, 'public'), emptyOutDir: true } });
        node = await startNode(root, [{ publicKey: ana.publicKey, callsign: 'Ana' }, { publicKey: ben.publicKey, callsign: 'Ben' }]);
        browser = await chromium.launch();
        const groupsOf = (pk) => node.ask({ op: 'sql', sql: "SELECT g.name FROM group_members m JOIN groups g ON g.id = m.group_id WHERE m.member_pubkey = ? AND m.status = 'active' ORDER BY g.name", params: [pk], all: true });

        console.log('1. Ana: Groups lists her group, New group makes a second, Find groups opens Commons');
        {
            const { context, page, otherHosts } = await openAs(browser, node, ana, SIZES[0], LOOKS[0]);
            await page.getByRole('button', { name: /Chat/ }).first().click({ timeout: 30_000 });
            await page.getByText('Kofi').first().waitFor({ timeout: 30_000 });
            check(await page.getByText('Kofi').first().isVisible(), 'Messages lists Kofi\'s DM');
            await chips(page).getByRole('button', { name: /^Groups/ }).click();
            await page.getByText('Garden group', { exact: true }).first().waitFor({ timeout: 30_000 });
            check(await page.getByText('Garden group', { exact: true }).first().isVisible(), 'Groups lists "Garden group"');
            check(!(await page.getByText('Kofi').first().isVisible().catch(() => false)), 'Groups does not list Kofi\'s DM');
            check(await page.getByRole('button', { name: 'Find groups' }).isVisible() && await page.getByRole('button', { name: 'New group' }).isVisible(),
                'the top offers Find groups and New group');
            check(!(await page.getByTestId('chat-list-tools').isVisible().catch(() => false)), 'the tool row gives way to them on Groups');

            await page.getByRole('button', { name: 'New group' }).click();
            const dialog = page.getByRole('dialog');
            await dialog.waitFor({ timeout: 10_000 });
            await shot(page, 'ana-320-light-new-group-form');
            await dialog.getByPlaceholder(/Garden Crew/).fill('Street choir');
            await dialog.getByRole('button', { name: /Create Group/ }).click();
            await page.getByPlaceholder('Message...').waitFor({ timeout: 30_000 });
            check(await page.getByText('Street choir').first().isVisible(), 'the new group opens straight into its chat');
            const mine = (await groupsOf(ana.publicKey)).map((r) => r.name);
            check(JSON.stringify(mine) === JSON.stringify(['Garden group', 'Street choir']), `the node has Ana in both groups (${JSON.stringify(mine)})`);

            await page.getByRole('button', { name: 'Back to chats' }).click();
            await chips(page).getByRole('button', { name: /^Groups/ }).click();
            await page.getByText('Street choir', { exact: true }).first().waitFor({ timeout: 30_000 });
            check(await page.getByText('Garden group', { exact: true }).first().isVisible(), 'back on Groups, both her groups are listed');

            await page.getByRole('button', { name: 'Find groups' }).click();
            await page.getByTestId('commons-section-tabs').waitFor({ timeout: 30_000 });
            check(true, 'Find groups opens Commons');
            check(otherHosts.size === 0 || [...otherHosts].every((h) => h.endsWith('googleapis.com') || h.endsWith('gstatic.com')),
                `no request left this machine but the shipped fonts link (aborted: ${JSON.stringify([...otherHosts])})`);
            await context.close();
        }

        console.log('2 + 3. Ana (2 groups) and Ben (none) at 320 px with 1.3x text and at 1280 px, in the three looks');
        // The looks side by side, each in its own browser context.
        await Promise.all(LOOKS.map(async (look) => {
            for (const size of SIZES) {
                for (const [who, identity] of [['ana', ana], ['ben', ben]]) {
                    const { context, page } = await openAs(browser, node, identity, size, look);
                    await openGroups(page);
                    if (who === 'ana') {
                        await page.getByText('Street choir', { exact: true }).first().waitFor({ timeout: 30_000 });
                    } else {
                        await page.getByTestId('groups-empty').waitFor({ timeout: 30_000 });
                        if (!look.dark && size.name === '320') {
                            const empty = page.getByTestId('groups-empty');
                            check(await empty.getByText('No groups yet').isVisible(), 'Ben: "No groups yet"');
                            check(await empty.getByText(/A group is a chat for some people/).isVisible(), 'Ben: says what a group is');
                            check(await empty.getByRole('button', { name: 'New group' }).isVisible()
                                && await empty.getByRole('button', { name: 'Find a group to join →' }).isVisible(), 'Ben: offers New group and Find a group to join');
                        }
                    }
                    await inLook(page, look, `${who} ${size.name}`);
                    await fits(page, `${who} ${size.name} ${look.name}`, size.name !== '320');
                    await shot(page, `${who}-${size.name}-${look.name}-groups`);
                    await context.close();
                }
            }
        }));

        console.log('4. Ana: Messages at 320 x 569 with 1.3x text and a request waiting');
        {
            const stranger = crypto.randomBytes(32).toString('hex');
            const at = new Date().toISOString();
            const sql = (text, params) => node.ask({ op: 'sql', sql: text, params });
            // Message requests are off on a local community by default: on, as an owner would set it.
            await sql("INSERT INTO node_config (key, value) VALUES ('nodeProfile.dmRequests', 'true') ON CONFLICT(key) DO UPDATE SET value = excluded.value", []);
            await sql("INSERT INTO members (public_key, callsign, status, joined_at, invited_by, invite_code) VALUES (?, 'Sam', 'active', ?, ?, 'INV-SAM')", [stranger, at, ana.publicKey]);
            await sql("INSERT INTO conversations (id, type, created_by, created_at) VALUES ('conv-request', 'dm', ?, ?)", [stranger, at]);
            for (const who of [stranger, ana.publicKey]) await sql("INSERT INTO conversation_participants (conversation_id, public_key) VALUES ('conv-request', ?)", [who]);
            await sql("INSERT INTO messages (id, conversation_id, author_pubkey, ciphertext, nonce, type, timestamp) VALUES ('msg-request', 'conv-request', ?, 'x', 'x', 'text', ?)", [stranger, at]);
            await sql("INSERT INTO dm_requests (conversation_id, from_pubkey, to_pubkey, state, requested_at) VALUES ('conv-request', ?, ?, 'pending', ?)", [stranger, ana.publicKey, at]);
            // Two more chats, older than Kofi's: with Mia one deal of 5.00 held, with Lee two, one each way, 5.50 together.
            const posts = await node.ask({ op: 'sql', sql: "SELECT id, title FROM posts WHERE type IN ('offer', 'need') ORDER BY id LIMIT 2", all: true });
            for (const [name, ago, deals] of [['Mia', 5, [[500, 0, true]]], ['Lee', 6, [[300, 0, true], [250, 1, false]]]]) {
                const key = crypto.randomBytes(32).toString('hex');
                const then = new Date(Date.now() - ago * 86_400_000).toISOString();
                await sql("INSERT INTO members (public_key, callsign, status, joined_at, invited_by, invite_code) VALUES (?, ?, 'active', ?, ?, ?)", [key, name, then, ana.publicKey, `INV-${name}`]);
                await sql("INSERT INTO conversations (id, type, created_by, created_at) VALUES (?, 'dm', ?, ?)", [`conv-${name}`, key, then]);
                for (const who of [key, ana.publicKey]) await sql('INSERT INTO conversation_participants (conversation_id, public_key) VALUES (?, ?)', [`conv-${name}`, who]);
                await sql("INSERT INTO messages (id, conversation_id, author_pubkey, ciphertext, nonce, type, timestamp) VALUES (?, ?, ?, 'x', 'x', 'text', ?)", [`msg-${name}`, `conv-${name}`, key, then]);
                for (const [amount, post, anaPays] of deals) {
                    await sql("INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, amount_c, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
                        [`deal-${name}-${amount}`, posts[post].id, anaPays ? ana.publicKey : key, anaPays ? key : ana.publicKey, amount, then]);
                }
            }
            const NAMES = ['Kofi', 'Mia', 'Lee'];
            await Promise.all(LOOKS.map(async (look) => {
                const theme = look.name;
                const { context, page } = await openAs(browser, node, ana, SMALL, look);
                await page.getByRole('button', { name: /Chat/ }).first().click({ timeout: 30_000 });
                await page.getByTestId('message-requests-row').waitFor({ timeout: 30_000 });
                await page.getByTestId('chat-list').waitFor({ timeout: 30_000 });
                await page.evaluate(() => document.fonts?.ready);
                await inLook(page, look, 'Messages');
                const m = await page.evaluate(() => {
                    const box = (el) => el.getBoundingClientRect();
                    const tools = document.querySelector('[data-testid="chat-list-tools"]');
                    const nav = document.querySelector('[data-testid="mobile-bottom-nav"]');
                    const first = document.querySelector('[data-testid="chat-list"]').firstElementChild;
                    const parts = Array.from(tools.children).map(box);
                    return {
                        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                        toolsHeight: box(tools).height, tops: parts.map((r) => Math.round(r.top)), smallest: Math.min(...parts.map((r) => Math.min(r.width, r.height))),
                        firstTop: Math.round(box(first).top), firstBottom: Math.round(box(first).bottom), navTop: Math.round(box(nav).top),
                    };
                });
                console.log(`    ${theme}: tools ${m.toolsHeight}px, first chat ${m.firstTop}-${m.firstBottom}, tab bar at ${m.navTop}`);
                check(m.over <= 1, `${theme}: no sideways scroll on Messages${m.over > 1 ? ` (it scrolls ${m.over}px)` : ''}`);
                check(new Set(m.tops).size === 1 && m.toolsHeight <= 46, `${theme}: the tool row is one line (tops ${JSON.stringify(m.tops)}, ${m.toolsHeight}px)`);
                check(m.smallest >= 44, `${theme}: every tool is at least 44 px (${m.smallest})`);
                check(m.firstBottom <= m.navTop, `${theme}: the first chat is above the tab bar (ends ${m.firstBottom}, bar at ${m.navTop})`);
                await shot(page, `ana-320x569-${theme}-messages`);
                await page.getByTestId('chat-filter-button').click();
                await page.getByTestId('chat-filter-sheet').waitFor();
                check(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1, `${theme}: no sideways scroll with Filter and sort open`);
                await shot(page, `ana-320x569-${theme}-filter`);

                const order = () => page.evaluate((names) => Array.from(document.querySelector('[data-testid="chat-list"]')?.children ?? [])
                    .map((row) => names.find((n) => row.textContent.includes(n))).filter(Boolean).join(', '), NAMES);
                /** The order once it is `want`, or what it stays at: the deals come after the list does. */
                const settles = async (want) => {
                    for (let i = 0; i < 40 && await order() !== want; i++) await new Promise((done) => setTimeout(done, 100));
                    return order();
                };
                const sheet = page.getByTestId('chat-filter-sheet');
                for (const [chip, want] of [['Beans: High', 'Lee, Mia, Kofi'], ['Beans: Low', 'Kofi, Mia, Lee']]) {
                    await sheet.getByRole('button', { name: chip }).click();
                    const got = await settles(want);
                    check(got === want, `${theme}: ${chip} is ${want} (${got})`);
                }
                await sheet.getByRole('button', { name: 'Reset Defaults' }).click();
                await sheet.getByRole('button', { name: '✕ Close' }).click();
                await page.getByRole('textbox', { name: 'Search chats, posts, partners' }).fill(posts[1].title);
                const found = await settles('Lee');
                check(found === 'Lee', `${theme}: a search for the listing "${posts[1].title}" finds Lee (${found})`);
                await shot(page, `ana-320x569-${theme}-search`);
                await context.close();
            }));
        }

        console.log("5. Ana: the bell's unread row, on Message requests and over an open chat");
        {
            const { context, page } = await openAs(browser, node, ana, SMALL, LOOKS[0]);
            const unread = async () => {
                await page.getByTestId('header-bell').click();
                await page.getByTestId('needs-sheet-needs').getByRole('button', { name: /unread/i }).click();
                await page.getByTestId('chat-list').waitFor({ timeout: 10_000 });
            };
            await page.getByRole('button', { name: /Chat/ }).first().click({ timeout: 30_000 });
            await page.getByTestId('message-requests-row').click({ timeout: 30_000 });
            await page.getByTestId('message-requests').waitFor();
            await unread();
            check(await page.getByTestId('message-requests').count() === 0, 'from Message requests: Messages');
            await page.getByTestId('chat-list').getByText('Lee').click();
            await page.getByPlaceholder('Message...').fill('half a thought');
            await unread();
            check(await page.getByTestId('chat-back').count() === 0, 'over an open chat: the list');
            await shot(page, 'ana-320x569-bell-over-a-chat');
            await page.getByTestId('chat-list').getByText('Lee').click();
            check(await page.getByPlaceholder('Message...').inputValue() === 'half a thought', 'the chat opened again has the words typed');
            await context.close();
        }
    } finally {
        await browser?.close();
        if (failures.length && node) console.error(node.log.slice(-20).join('\n'));
        await node?.stop();
        fs.rmSync(root, { recursive: true, force: true });
    }
    if (failures.length) {
        console.error(`\n${failures.length} check(s) failed`);
        process.exit(1);
    }
    console.log('\nAll checks passed');
}

main().catch((e) => { console.error(e); process.exit(1); });
