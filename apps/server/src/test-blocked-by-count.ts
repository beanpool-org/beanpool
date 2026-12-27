/**
 * How many members have blocked someone (engine/blocked-by-count.ts; DESIGN-web-phone-parity-2612-fable.md §2.5, slice R3):
 * a number for the owners, admins and moderators, never who, and one bell notice at 3 in 30 days.
 *
 * Over REAL HTTPS through the real middleware. "Never who" is proved a door at a time by one measure: Ann, Bo and Cy block
 * Sam and the door is read; then their blocks go, Dee, Eve and Fay block Sam instead, and the door is read again. The two
 * answers are the same bytes (but for ids and times made at the read), so nothing in either says who it was.
 *
 *   1. the reports queue (GET /admin/reports): an owner, an admin and a moderator each see 3 on every report about Sam, a
 *      post's report by its author; whoever blocked, the same answer
 *   2. the owners' member list (/admin/data/members, and /admin/data's reports, whole lists): the number on Sam's row; what 1
 *      and 2 show; whoever blocked, the same answer
 *   3. who counts: not a visitor's row, a suspended or a removed member; an unblock takes one off
 *   4. the person reading never sees a number about themself, on their row or on a report about them, whatever it would be
 *   5. an automation token, and the operator's older reports door (POST /api/admin/reports), are sent no number
 *   6. the apps: Sam's profile, the members list, what Sam reads of their own, their export: the same before and after, and
 *      no app door carries the number
 *   7. an AI assistant: every tool that needs no argument, and each report's own: no number, nobody named; its token opens
 *      neither list
 *   8. the notice: none at 2, nor at 3 of which one is older than 30 days; at 3, one bell row to each owner and admin,
 *      whatever their switches say, none to a moderator, a member or the blocked admin; no push; its words and where it leads; it
 *      is the same row whoever blocked; no Freeze in it
 *   9. once per person in 30 days: not the next hour, not at a 4th block, not 31 days on with the same blocks, again with
 *      three new ones; at most 5 people a day, the most blocked first; nothing marked when nobody could be told; no notice
 *      about an enterprise, a visitor or a suspended member; a standby tells nobody
 *  10. a re-key keeps the mark, so it brings no second notice
 *  11. the logs: a block over HTTP and the hourly look write no line, on the console or in the kept log, that names a blocker
 *      or the person blocked, nor do the alerts
 *  12. the copies: a copy is refused without the standby's own token, a linked community's doors carry none of it, the mark a
 *      copy carries names no blocker, and a record that isn't one is refused
 *
 * Run: SERVER_SUITES_ONLY=test-blocked-by-count TEST_ALL_JOBS=2 node scripts/run-server-suites.mjs
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
delete process.env.CF_RECORD_NAME;
delete process.env.NODE_PROFILE;

import crypto from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { initTls } from './services/tls.js';
import {
    initStateEngine, seedGenesisMember, submitReport, runMarketplaceHygiene, registerPushToken, deliverPushNotices, exportSyncState, setMemberPreferences,
} from './state-engine.js';
import { startHttpsServer, resetAdminRateLimit } from './https-server.js';
import { grantNodeRole } from './engine/node-roles.js';
import { setNodeRole } from './config/node-role.js';
import { updateLocalConfig } from './config/local-config.js';
import { resetGatewayRateLimit } from './gateway-rate-limit.js';
import { resetAdminAuthTarpit } from './admin-auth.js';
import { pruneAuthAttempts } from './auth-rate-limit.js';
import { mintHandshakeToken, consumeHandshakeToken } from './admin-key-auth.js';
import { addBlocks, clearBlocks, removeBlock } from './engine/member-blocks.js';
import { issueRekeyCode, completeRekey } from './engine/member-wizards.js';
import { db } from './db/db.js';
import { signRequest, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';
import { ownerSessionHeaders, ownerTokenHeaders } from './admin-auth-test-harness.js';

let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; say(`✓ ${msg}`); } else { process.stderr.write(`✗ ${msg}\n`); process.exitCode = 1; }
}
// Everything the node writes on the console, kept for section 11; the suite's own lines go straight out.
const started = Date.now();
const say = (line: string) => process.stdout.write(`${line.startsWith('──') ? `[${Date.now() - started} ms] ` : ''}${line}\n`);
const written: string[] = [];
for (const level of ['log', 'warn', 'error', 'info', 'debug'] as const) {
    console[level] = (...a: unknown[]) => { written.push(a.map(x => (typeof x === 'string' ? x : x instanceof Error ? `${x.message}\n${x.stack}` : JSON.stringify(x))).join(' ')); };
}

interface Id { pk: string; priv: crypto.KeyObject; name: string }
interface Res { status: number; body: any; text: string }
let BASE = '';
const DAY = 86_400_000;
const show = (r: Res) => `${r.status} ${r.text.slice(0, 220)}`;
const j = (v: unknown) => JSON.stringify(v)?.slice(0, 260);

function keypair(name: string): Id {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return { pk: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex'), priv: privateKey, name };
}
let founder: Id;
function member(name: string, extra: { visitor?: boolean; treasury?: boolean; role?: 'owner' | 'admin' | 'moderator' } = {}): Id {
    const id = keypair(name);
    db.prepare(`INSERT INTO members (public_key, callsign, joined_at, invited_by, invite_code, status, is_visitor, is_treasury) VALUES (?, ?, ?, ?, 'TEST', 'active', ?, ?)`)
        .run(id.pk, name, new Date(Date.now() - 200 * DAY).toISOString(), founder.pk, extra.visitor ? 1 : 0, extra.treasury ? 1 : 0);
    db.prepare('INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)').run(id.pk);
    if (extra.role) grantNodeRole(id.pk, extra.role, 'SYSTEM');
    return id;
}

async function call(method: string, id: Id | null, p: string, body?: unknown, extra: Record<string, string> = {}): Promise<Res> {
    resetGatewayRateLimit();
    resetAdminRateLimit();
    resetAdminAuthTarpit();
    pruneAuthAttempts(Date.now() + 120_000);
    const raw = body === undefined ? '' : JSON.stringify(body);
    const headers: Record<string, string> = { ...extra };
    if (id) {
        const ts = Date.now();
        const nonce = crypto.randomBytes(16).toString('hex');
        Object.assign(headers, {
            'X-Public-Key': id.pk, 'X-Timestamp': String(ts), 'X-Nonce': nonce, [SIGNED_FOR_HEADER]: signedForHost(),
            'X-Signature': signRequest(id.priv, { method, path: p.split('?')[0], timestamp: ts, nonce, body: raw }),
        });
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${BASE}${p}`, { method, headers, body: body !== undefined ? raw : undefined });
    const text = await res.text();
    let json: any; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body: json, text };
}
const session = (id: Id, role: 'admin' | 'moderator') => ({ 'X-Admin-Session': consumeHandshakeToken(mintHandshakeToken(id.pk, role).handshakeToken).sessionId! });

const block = (who: Id[], whom: Id, at = Date.now()) => { for (const w of who) addBlocks(w.pk, [whom.pk], at); };
const unblockAll = (who: Id[]) => { for (const w of who) clearBlocks(w.pk); };
interface Bell { id: string; recipient: string; title: string; body: string; data: any; pushed: boolean }
const bells = (): Bell[] => (db.prepare("SELECT id, recipient, title, body, data FROM push_notices WHERE kind = 'owner.blocks' ORDER BY rowid").all() as any[])
    .map(r => { const data = JSON.parse(r.data); return { ...r, data, pushed: !!data.pushedAt }; });
const forgetBells = () => { db.prepare("DELETE FROM push_notices WHERE kind = 'owner.blocks'").run(); db.prepare("DELETE FROM node_config WHERE key = 'block_notices'").run(); };
const marks = (): Record<string, string> => JSON.parse((db.prepare("SELECT value FROM node_config WHERE key = 'block_notices'").pluck().get() as string | undefined) ?? '{}');

async function main(): Promise<void> {
    say('How many members have blocked someone, never who (slice R3), over HTTPS\n');
    await initTls();
    initStateEngine();
    // AI assistants are off unless an owner turns them on: this suite's owners did.
    updateLocalConfig({ aiAssistantsAllowed: true });
    BASE = `https://localhost:${await startHttpsServer(0)}`;
    // Absent on a tree without the slice: every check that needs it fails, and the rest still run.
    const engine: any = await import(/* @vite-ignore */ './engine/blocked-by-count.js' as string).catch(() => null);

    founder = keypair('Founder');
    seedGenesisMember(founder.pk, founder.name);
    grantNodeRole(founder.pk, 'owner', 'SYSTEM');
    const ada = member('Ada', { role: 'admin' });
    const max = member('Max', { role: 'admin' });
    const mo = member('Mo', { role: 'moderator' });
    const [ann, bo, cy, dee, eve, fay] = ['Annette', 'Bosworth', 'Cyprian', 'Deepika', 'Evangeline', 'Fayette'].map(n => member(n));
    const first = [ann, bo, cy], second = [dee, eve, fay];
    const sam = member('Samphire');
    const rob = member('Robin');
    const vera = member('Vera', { visitor: true });
    const shop = member('Riverside Tools', { treasury: true });
    const asOwner = ownerSessionHeaders(founder.pk), asAda = session(ada, 'admin'), asMax = session(max, 'admin'), asMo = session(mo, 'moderator');

    const postId = crypto.randomUUID();
    db.prepare(`INSERT INTO posts (id, type, category, title, description, price_c, price_type, author_pubkey, active, status, lat, lng, created_at)
                VALUES (?, 'offer', 'misc', 'Bike repairs', 'Fast', 1000, 'fixed', ?, 1, 'active', -33.7, 151.1, ?)`).run(postId, sam.pk, new Date().toISOString());
    const aboutSam = submitReport(rob.pk, sam.pk, 'Spam or scam')!;
    const aboutPost = submitReport(rob.pk, max.pk, 'Misleading post', postId)!; // names Max beside Sam's post
    const aboutAda = submitReport(rob.pk, ada.pk, 'Other: rude')!;
    assert(!!aboutSam && !!aboutPost && !!aboutAda, 'three reports wait: about Sam, about their post, and about Ada, an admin');

    const reports = (as: Record<string, string>) => call('GET', null, '/api/local/admin/reports', undefined, as);
    const page = (as: Record<string, string>) => call('POST', null, '/api/local/admin/data/members', { limit: 200 }, as);
    const whole = (as: Record<string, string>) => call('POST', null, '/api/local/admin/data', {}, as);
    const summary = (as: Record<string, string>) => call('POST', null, '/api/local/admin/data', { lists: 'none' }, as);
    const row = (r: Res, id: Id) => (r.body?.members ?? []).find((m: any) => m.publicKey === id.pk);
    const report = (r: Res, id: string) => (r.body?.reports ?? []).find((x: any) => x.id === id);
    /** One door read with the first three blocking Sam, then with the other three instead. */
    const whoever = async (door: () => Promise<unknown>): Promise<[string, string]> => {
        unblockAll([...first, ...second]);
        block(first, sam);
        const a = JSON.stringify(await door());
        unblockAll(first);
        block(second, sam);
        const b = JSON.stringify(await door());
        unblockAll(second);
        return [a, b];
    };

    say('── 1. the reports queue ──');
    block(first, sam);
    for (const [who, as] of [['an owner', asOwner], ['an admin', asAda], ['a moderator', asMo]] as const) {
        const r = await reports(as);
        assert(r.status === 200 && report(r, aboutSam.id)?.blockedByCount === 3 && report(r, aboutPost.id)?.blockedByCount === 3,
            `${who} sees 3 on the report about Sam, and on the one about Sam's post, whoever the reporter named (${report(r, aboutSam.id)?.blockedByCount}, ${report(r, aboutPost.id)?.blockedByCount})`);
    }
    {
        const [a, b] = await whoever(async () => (await reports(asMo)).body?.reports);
        assert(a === b && a.includes('"blockedByCount":3') && ![...first, ...second].some(m => a.includes(m.pk) || a.includes(m.name)),
            `the reports queue answers the same whoever blocked, and names none of them (${a.length} bytes)`);
    }

    say("── 2. the owners' member list ──");
    block(first.slice(0, 1), sam);
    const one = row(await page(asOwner), sam)?.blockedByCount;
    block(first.slice(1, 2), sam);
    const two = row(await page(asOwner), sam)?.blockedByCount;
    assert(one === 1 && two === 2, `one block shows 1 and two show 2: the design sets no floor (${one}, ${two})`);
    block(first, sam);
    const p3 = await page(asAda), w3 = await whole(asAda), s3 = await summary(asAda);
    assert(p3.status === 200 && row(p3, sam)?.blockedByCount === 3 && row(p3, rob)?.blockedByCount === 0, `a page of members: 3 on Sam's row, 0 on Robin's (${j([row(p3, sam)?.blockedByCount, row(p3, rob)?.blockedByCount])})`);
    assert(w3.status === 200 && row(w3, sam)?.blockedByCount === 3 && report(w3, aboutSam.id)?.blockedByCount === 3, 'the whole list, and its reports, the same');
    assert(s3.status === 200 && !s3.body.members && report(s3, aboutSam.id)?.blockedByCount === 3, "Settings' summary: 3 on the report");
    for (const [name, door] of [['a page of members', page], ['the whole list', whole]] as const) {
        const [a, b] = await whoever(async () => { const r = await door(asOwner); return { m: r.body?.members, p: r.body?.profiles, s: r.body?.memberStats, r: r.body?.reports }; });
        assert(a === b && a.includes('"blockedByCount":3'), `${name} answers the same whoever blocked (${a.length} bytes)`);
    }

    say('── 3. who counts ──');
    const count = async (id: Id) => row(await page(asOwner), id)?.blockedByCount;
    block(first, sam);
    db.prepare('INSERT INTO member_blocks (owner_pubkey, blocked_pubkey, created_at, updated_at) VALUES (?, ?, ?, ?)').run(vera.pk, sam.pk, new Date().toISOString(), new Date().toISOString());
    assert(await count(sam) === 3, "a visitor's row is no member: still 3");
    db.prepare("UPDATE members SET status = 'disabled' WHERE public_key = ?").run(cy.pk);
    assert(await count(sam) === 2, "a suspended member's block doesn't count: 2");
    db.prepare("UPDATE members SET status = 'pruned' WHERE public_key = ?").run(cy.pk);
    assert(await count(sam) === 2, "nor a removed member's: 2");
    db.prepare("UPDATE members SET status = 'active' WHERE public_key = ?").run(cy.pk);
    removeBlock(ann.pk, sam.pk);
    assert(await count(sam) === 2, 'an unblock takes one off: 2');
    db.prepare('DELETE FROM member_blocks WHERE owner_pubkey = ?').run(vera.pk);
    unblockAll(first);

    say('── 4. never about the person reading ──');
    const adaBefore = { list: row(await page(asAda), ada), whole: row(await whole(asAda), ada), rep: report(await reports(asAda), aboutAda.id), sum: report(await summary(asAda), aboutAda.id) };
    block(first, ada);
    const adaAfter = { list: row(await page(asAda), ada), whole: row(await whole(asAda), ada), rep: report(await reports(asAda), aboutAda.id), sum: report(await summary(asAda), aboutAda.id) };
    assert(!!adaAfter.list && !!adaAfter.whole && !!adaAfter.rep && !!adaAfter.sum && JSON.stringify(adaBefore) === JSON.stringify(adaAfter) && !JSON.stringify(adaAfter).includes('blockedByCount'),
        "an admin 3 members blocked reads their own row, and the report about them, as before: no number at all");
    assert(row(await page(asOwner), ada)?.blockedByCount === 3 && report(await reports(asMax), aboutAda.id)?.blockedByCount === 3, 'the owner and the other admin see 3 there');
    block(first, mo);
    const aboutMo = submitReport(rob.pk, mo.pk, 'Other: asleep')!;
    const moReads = report(await reports(asMo), aboutMo.id);
    assert(!!moReads && !('blockedByCount' in moReads) && report(await reports(asOwner), aboutMo.id)?.blockedByCount === 3, 'nor does a moderator, on the report about them; the owner sees it');
    unblockAll(first);

    say('── 5. a token, and the older reports door ──');
    block(first, sam);
    const token = ownerTokenHeaders('admin', founder.pk);
    const [tReports, tPage, tWhole] = [await reports(token), await page(token), await whole(token)];
    assert(tReports.status === 200 && tPage.status === 200 && tWhole.status === 200 && !!row(tPage, sam) && ![tReports, tPage, tWhole].some(r => r.text.includes('blockedByCount')),
        `an owner's automation token reads the lists as before, with no number (${tReports.status}, ${tPage.status}, ${tWhole.status})`);
    const older = await call('POST', null, '/api/admin/reports', {}, asOwner);
    assert(older.status === 200 && older.text.includes(aboutSam.id) && !older.text.includes('blockedByCount'), `the older reports door sends none (${older.status})`);

    say('── 6. the apps ──');
    unblockAll(first);
    const appDoors: [string, Id, string, string, unknown?][] = [
        ["Sam's profile, read by Robin", rob, 'GET', `/api/profile/${sam.pk}`],
        ["Sam's profile, read by a moderator", mo, 'GET', `/api/profile/${sam.pk}`],
        ["Sam's profile, read by an owner", founder, 'GET', `/api/profile/${sam.pk}`],
        ["Sam's own profile", sam, 'GET', `/api/profile/${sam.pk}`],
        ["Sam's trust answer, read by an admin", ada, 'POST', '/api/trust/profile', { targetPubkey: sam.pk }],
        ["Sam's own trust answer", sam, 'POST', '/api/trust/profile', { targetPubkey: sam.pk }],
        ['the members list, read by an owner', founder, 'GET', '/api/members'],
        ['the members list, read by Sam', sam, 'GET', '/api/members'],
        ["Sam's card", rob, 'GET', `/api/members?keys=${sam.pk}`],
        ["Sam's own block list", sam, 'GET', '/api/blocks'],
        ["Sam's switches", sam, 'GET', `/api/members/preferences?publicKey=${sam.pk}`],
        ["Sam's bell", sam, 'GET', '/api/notices/push?unseen=1'],
        ["Sam's kept notices", sam, 'GET', '/api/notices'],
        ["Sam's export", sam, 'GET', '/api/ledger/export'],
    ];
    // The times made at the read: the export's, and the reader's own last request.
    const still = (t: string) => t.replace(/"(exportedAt|timestamp|lastActiveAt)":("[^"]*"|\d+)/g, '"$1":0');
    const readAll = async () => { const out: Res[] = []; for (const [, who, method, p, b] of appDoors) out.push(await call(method, who, p, b)); return out; };
    await readAll();
    const before = await readAll();
    block(first, sam);
    const after = await readAll();
    appDoors.forEach(([name], i) => {
        if (still(before[i].text) !== still(after[i].text)) say(`  before ${before[i].text}\n  after  ${after[i].text}`);
        assert(before[i].status === 200 && after[i].status === 200 && still(before[i].text) === still(after[i].text) && !after[i].text.includes('blockedByCount'),
            `${name}: the same before and after 3 members blocked them, and no number (${before[i].status}, ${after[i].status}, ${after[i].text.length} bytes)`);
    });

    say('── 7. an AI assistant ──');
    const grant = await call('POST', null, '/api/local/admin/agent/grants', { name: 'Helper' }, asOwner);
    const agent: string = grant.body?.token ?? '';
    assert(grant.status === 201 && !!agent, `an owner connects an assistant (${grant.status})`);
    const client = new Client({ name: 'beanpool-test-assistant', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${agent}` } } }));
    const { tools } = await client.listTools();
    const reads = tools.filter(t => t.annotations?.readOnlyHint === true);
    const askAll = async () => {
        const out: Record<string, string> = {};
        for (const t of reads) {
            const needs = (t.inputSchema as any).required ?? [];
            const args: Record<string, unknown> | null = needs.length === 0 ? {} : needs.length === 1 && t.name === 'report_get' ? { [needs[0]]: aboutSam.id } : null;
            if (args) out[t.name] = JSON.stringify(await client.callTool({ name: t.name, arguments: args }));
        }
        out.report_text = JSON.stringify(await client.callTool({ name: 'report_get', arguments: { [((tools.find(t => t.name === 'report_get')!.inputSchema as any).required ?? ['id'])[0]]: aboutSam.id, include_text: true } }));
        return out;
    };
    const said = await askAll();
    const leaks = Object.entries(said).filter(([, t]) => /blockedBy|blocked[ _-]?by|members? ha(s|ve) blocked/i.test(t) || first.some(m => t.includes(m.pk) || t.includes(m.pk.slice(0, 8)) || t.includes(m.name)));
    assert(Object.keys(said).length >= 8 && 'reports_list' in said && 'report_get' in said && leaks.length === 0,
        `none of ${Object.keys(said).length} read answers holds the number or a blocker${leaks.length ? `: ${leaks.map(([n]) => n).join(', ')}` : ''}`);
    await client.close();
    const viaToken = [await reports({ Authorization: `Bearer ${agent}` }), await page({ Authorization: `Bearer ${agent}` })];
    assert(viaToken.every(r => r.status === 403 && !r.text.includes('blockedByCount')), `its token opens neither list (${viaToken.map(r => r.status).join(', ')})`);

    say('── 8. the notice ──');
    if (!engine) { assert(false, 'there is a notice'); return; }
    unblockAll([...first, ...second]);
    forgetBells();
    const now = Date.now();
    // What a push would have gone to, and a switch that turns the marketplace's own pushes off.
    registerPushToken(ada.pk, `ExponentPushToken[${'a'.repeat(22)}]`, 'ios');
    setMemberPreferences(max.pk, { notify_marketplace: false });
    let messagesSent = 0;
    const look = (at = Date.now()) => engine.tellOwnersOfBlocks({
        deliverPushNotices: (...a: Parameters<typeof deliverPushNotices>) => { const r = deliverPushNotices(...a); messagesSent += r.sent; return r; },
    }, at) as number;
    block(first.slice(0, 2), sam, now - DAY);
    assert(look() === 0 && bells().length === 0, 'two members blocked Sam: no notice');
    block([cy], sam, now - 31 * DAY);
    assert(look() === 0 && bells().length === 0, 'a third blocked them 31 days ago: still none, though the number is 3');
    removeBlock(cy.pk, sam.pk);
    block([cy], sam, now - 2 * DAY);
    runMarketplaceHygiene();
    const got = bells();
    assert(got.length === 3 && [founder, ada, max].every(h => got.filter(b => b.recipient === h.pk).length === 1),
        `three in 30 days: the hourly look puts one row in the bell of the owner and of each admin, one with that switch off too, and in no moderator's or member's (${got.length})`);
    const WORDS = "3 members have blocked Samphire in the last 30 days. Open Samphire's profile to see their posts. Any reports about them are in the Reports queue.";
    assert(got.every(b => b.title === 'Blocked by several members' && b.body === WORDS), `it says who and how many (${j(got[0])})`);
    assert(got.every(b => JSON.stringify(b.data) === JSON.stringify({ screen: 'profile', publicKey: sam.pk })) && !/freeze|suspend/i.test(JSON.stringify(got)),
        `its one action is their profile; no Freeze (${j(got[0]?.data)})`);
    const read = await call('GET', ada, '/api/notices/push?unseen=1');
    const mine = (read.body?.notices ?? []).filter((n: any) => n.kind === 'owner.blocks');
    assert(read.status === 200 && mine.length === 1 && mine[0].body === WORDS && !first.some(m => read.text.includes(m.pk) || read.text.includes(m.name)),
        `Ada's bell reads it over HTTP, and nothing there names who (${mine.length})`);
    const bellSame: string[] = [];
    for (const three of [first, second]) {
        unblockAll([...first, ...second]);
        forgetBells();
        block(three, sam);
        look();
        bellSame.push(JSON.stringify(bells().map(({ id: _id, ...b }) => b)));
    }
    assert(bellSame[0] === bellSame[1] && bellSame[0].includes(sam.pk), 'the rows are the same whoever blocked');
    assert(messagesSent === 0, `nothing is pushed, to a phone or a browser (${messagesSent})`);
    unblockAll([...first, ...second]);
    forgetBells();
    block(first, ada);
    look();
    const aboutAdmin = bells();
    assert(aboutAdmin.length === 2 && !aboutAdmin.some(b => b.recipient === ada.pk), `an admin 3 members blocked is not told; the owner and the other admin are (${aboutAdmin.length})`);

    say('── 9. once, and bounded ──');
    unblockAll([...first, ...second]);
    forgetBells();
    block(first, sam);
    look();
    const t0 = Date.now();
    assert(look(t0 + 3_600_000) === 0 && bells().length === 3, 'the next hour: nothing new');
    block([dee], sam);
    assert(look(t0 + 7_200_000) === 0 && bells().length === 3, 'a 4th member: nothing new');
    assert(look(t0 + 31 * DAY) === 0 && bells().length === 3 && !marks()[sam.pk], '31 days on, with the same blocks: nothing new, and the mark has gone');
    unblockAll([...first, dee]);
    block(second, sam, t0 + 31 * DAY);
    assert(look(t0 + 32 * DAY) === 1 && bells().length === 6, 'three new blocks after that: one more notice');
    unblockAll(second);
    forgetBells();
    const crowd = Array.from({ length: 7 }, (_, i) => member(`Crowd${i}`));
    for (const c of crowd) block(first, c, t0);
    block([dee], crowd[6], t0);
    block(first, shop, t0);
    block(first, vera, t0);
    block(first, rob, t0);
    db.prepare("UPDATE members SET status = 'disabled' WHERE public_key = ?").run(rob.pk);
    assert(look(t0 + 1000) === 5 && Object.keys(marks()).length === 5 && !!marks()[crowd[6].pk], `three members who block everyone: 5 people that day, the most blocked among them (${Object.keys(marks()).length})`);
    assert(look(t0 + 3_600_000) === 0 && look(t0 + DAY + 2000) === 2 && look(t0 + 2 * DAY + 4000) === 0, 'the other two the next day, then no more');
    assert(!marks()[shop.pk] && !marks()[vera.pk] && !marks()[rob.pk] && Object.keys(marks()).length === 7, 'never about an enterprise, a visitor or a suspended member');
    assert(await count(shop) === 3, "an enterprise's row still shows the number");
    db.prepare("UPDATE members SET status = 'active' WHERE public_key = ?").run(rob.pk);
    unblockAll([...first, ...second]);
    forgetBells();
    block(first, founder);
    db.prepare("UPDATE members SET status = 'disabled' WHERE public_key IN (?, ?)").run(ada.pk, max.pk);
    assert(look() === 0 && !marks()[founder.pk], 'the only owner is the one blocked: nobody is told, and nothing is marked');
    db.prepare("UPDATE members SET status = 'active' WHERE public_key IN (?, ?)").run(ada.pk, max.pk);
    assert(look() === 1 && bells().length === 2 && !bells().some(b => b.recipient === founder.pk), 'with admins back, they hear it and the owner does not');
    unblockAll(first);
    forgetBells();
    block(first, sam);
    setNodeRole('backup');
    const onStandby = look();
    setNodeRole('primary');
    assert(onStandby === 0 && bells().length === 0, 'a standby tells nobody');

    say('── 10. a re-key ──');
    look();
    const samNew = keypair('Samphire');
    const code = issueRekeyCode(sam.pk, founder.pk).code;
    completeRekey(sam.pk, samNew.pk, code, founder.pk);
    assert(!!marks()[samNew.pk] && !marks()[sam.pk] && look() === 0 && bells().length === 3 && await count(samNew) === 3,
        `Sam's new key keeps the mark and the number, and brings no second notice (${j(Object.keys(marks()).length)}, ${bells().length})`);

    say('── 11. the logs ──');
    unblockAll([...first, ...second]);
    forgetBells();
    const quinn = member('Quinnell');
    const logRow = (db.prepare('SELECT COALESCE(MAX(rowid), 0) FROM system_logs').pluck().get() as number);
    written.length = 0;
    for (const w of second) { const r = await call('POST', w, '/api/blocks', { targetPubkey: quinn.pk }); if (r.status !== 200) assert(false, `a block goes over HTTP (${show(r)})`); }
    runMarketplaceHygiene();
    const lines = [...written, ...(db.prepare('SELECT * FROM system_logs WHERE rowid > ?').all(logRow) as any[]).map(r => JSON.stringify(r))];
    const naming = lines.filter(l => [...second, quinn].some(m => l.includes(m.pk.slice(0, 8)) || l.includes(m.name)));
    assert(bells().length === 3 && lines.some(l => /Told the owners and admins of 1 member/.test(l)) && naming.length === 0,
        `${lines.length} lines while 3 members blocked someone and the owners were told: none names a blocker or the person${naming.length ? `: ${naming[0].slice(0, 160)}` : ''}`);
    const alerts = await call('POST', null, '/api/local/admin/alerts/status', {}, asOwner);
    const diagnostics = await call('GET', null, '/api/local/admin/diagnostics', undefined, asOwner);
    assert(alerts.status === 200 && diagnostics.status === 200 && ![alerts, diagnostics].some(r => /block_notices|owner\.blocks|blockedBy/.test(r.text) || r.text.includes(quinn.pk) || second.some(m => r.text.includes(m.pk))),
        `the alerts and the diagnostics hold nothing of it (${alerts.status}, ${diagnostics.status})`);

    say('── 12. the copies ──');
    for (const p of ['/api/local/admin/sync-snapshot', '/api/local/admin/sync-delta']) {
        const none = await call('GET', null, p), signed = await call('GET', founder, p), sess = await call('GET', null, p, undefined, asOwner);
        assert([none, signed, sess].every(r => r.status >= 400 && !r.text.includes(quinn.pk)), `${p} without the standby's own token: refused (${none.status}, ${signed.status}, ${sess.status})`);
    }
    for (const p of ['/api/federation/links', '/api/federation/reachable-peers', '/api/community/info', '/api/community/health', '/api/node/info']) {
        const r = await call('GET', null, p);
        assert(!/block_notices|blockedBy|member_blocks|memberBlocks/.test(r.text) && !second.some(m => r.text.includes(m.pk)), `${p}, as another community reads it: nothing of it (${r.status})`);
    }
    const copy: any = await exportSyncState('suite');
    const settings = JSON.stringify(copy.communitySettings ?? null);
    assert(!!copy.communitySettings?.nodeConfig?.block_notices && settings.includes(quinn.pk) && !second.some(m => settings.includes(m.pk) || settings.includes(m.name)),
        `the community's own standby is sent the mark, which names who was blocked and when, and no blocker (${j(copy.communitySettings?.nodeConfig?.block_notices)?.length} bytes)`);
    const bad = ['[]', '{"x":"2026-01-01"}', `{"${quinn.pk}":5}`, `{"${quinn.pk}":"soon"}`, 'null', '', 7];
    assert(bad.every(v => engine.parseBlockNotices(v) === null) && !!engine.parseBlockNotices(`{"${quinn.pk}":"2026-12-01T00:00:00.000Z"}`), 'a record that is not one is refused');
}

main().catch((e) => { process.stderr.write(`${e?.stack ?? e}\n`); process.exitCode = 1; }).finally(() => {
    say(`\n${passed}/${run} checks passed`);
    process.exit(process.exitCode ?? (passed === run ? 0 : 1));
});
