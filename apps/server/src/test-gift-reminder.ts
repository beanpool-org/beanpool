/**
 * Test Suite: owners, how many gifts are waiting, and one Remind button (credit unlock slice FO5; engine/gift-reminder.ts;
 * DESIGN-credit-unlock-offer-fable.md §2.9, §7 D4). DECIDED (Marty, 4 Dec 2026, "go"; 5 Dec 2026, "yes to all credit unlock
 * picks, go"; D4 "(a) an owner's Remind button"). Over HTTPS, through the real middleware:
 *
 *   1. the four counts on the Community health panel, exactly: hold credit someone gave them, shared a first Offer (a
 *      keeper's Offer for their enterprise counts, D2), still waiting (a removal by a person makes it wait again), opened
 *      with no Offer up now; never a suspended member, a frozen line, an enterprise or a member with no gift; how many a
 *      reminder would reach (not one whose latest gift came in the last 30 days); no key or name in any of it
 *   2. who may press it: an admin's session, an owner's automation token, an owner's AI assistant's token, a read token, a
 *      member's signed request and an unsigned one are all refused, and nothing is sent or stamped; the engine itself refuses
 *      an admin's key, so the rule is the node's and not the button's
 *   3. an owner presses: one notice to each member it reaches, the title naming every giver as the card does (one person,
 *      two people, the community), then the ask; kind credit_reminder; counts only come back; one stamp, which owner and how
 *      many
 *   4. at most once in 30 days for the whole community: a second owner's press is refused and sends nothing, and says when
 *      the next may go; after 30 days it goes again, one notice each
 *   5. nobody to remind: refused, nothing stamped; a standby sends nothing; where Beans are off there are no counts and no
 *      reminder
 *   6. the assistant: community_totals carries the four counts and nothing of the button; no assistant tool reaches the
 *      reminder (apps/server/src/agent is read for it)
 *   7. the stamp travels with the community's settings, so a standby that takes over allows no second reminder; a stamp it
 *      can't read is left out
 *   8. a title with long names is cut to the kept notices' 80 characters, and kept
 *
 * Run: SERVER_SUITES_ONLY=test-gift-reminder TEST_ALL_JOBS=2 node scripts/run-server-suites.mjs
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
delete process.env.CF_RECORD_NAME;
delete process.env.ENFORCE_READ_AUTH;
delete process.env.ENFORCE_WS_AUTH;
delete process.env.NODE_PROFILE;

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initTls } from './services/tls.js';
import { initStateEngine, seedGenesisMember, directoryName } from './state-engine.js';
import { startHttpsServer, resetAdminRateLimit } from './https-server.js';
import { grantNodeRole } from './engine/node-roles.js';
import { resetGatewayRateLimit } from './gateway-rate-limit.js';
import { resetAdminAuthTarpit } from './admin-auth.js';
import { pruneAuthAttempts } from './auth-rate-limit.js';
import { db } from './db/db.js';
import { setMemberPhoto, clearEnterpriseFloorCache } from '@beanpool/engine';
import { signRequest, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';
import { ownerSessionHeaders, ownerTokenHeaders } from './admin-auth-test-harness.js';
import { mintHandshakeToken, consumeHandshakeToken } from './admin-key-auth.js';
import { setNodeRole } from './config/node-role.js';
import { setSwitchOverride } from './config/node-profile.js';
import { GIFT_REMINDER_KIND, GiftReminderError, remindGiftWaiting, readGiftReminder } from './engine/gift-reminder.js';
import { gaveYouTitleFor } from './engine/credit-unlock-tell.js';
import { NOTICE_LIMITS, keepNotice } from './engine/kept-notices.js';
import { AGENT_TOOLS } from './agent/tools.js';
import { installCommunitySettings, keepMainServerCommunitySettings, parseCommunitySettings, readCommunitySettings } from './config/community-settings.js';

let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else { console.error(`✗ ${msg}`); process.exitCode = 1; }
}

interface Id { pk: string; priv: crypto.KeyObject; name: string }
interface Res { status: number; body: any; text: string }
let BASE = '';
const hc = (beans: number) => Math.round(beans * 100);
const DAY = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const show = (r: Res) => `${r.status} ${r.text.slice(0, 220)}`;
const j = (v: unknown) => JSON.stringify(v)?.slice(0, 260);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ASK = "What's one thing you could offer your community? Share one, and they're yours to use.";
const REMIND = '/api/local/admin/community-health/remind';
const HEALTH = '/api/local/admin/community-health';

function keypair(name: string): Id {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return { pk: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex'), priv: privateKey, name };
}

function makeMember(name: string, extra: { treasury?: boolean } = {}): Id {
    const id = keypair(name);
    db.prepare(`INSERT INTO members (public_key, callsign, joined_at, invited_by, invite_code, status, is_treasury)
                VALUES (?, ?, ?, 'genesis', 'TEST', 'active', ?)`).run(id.pk, name, ago(200 * DAY), extra.treasury ? 1 : 0);
    setMemberPhoto(db, id.pk, 'data:image/png;base64,iVBORw0KGgo=');
    db.prepare('INSERT OR IGNORE INTO accounts (public_key, balance_c, last_demurrage_epoch) VALUES (?, 0, 0)').run(id.pk);
    return id;
}

/** A vouch from `from` to `to`, `daysAgo` days ago, as engine/vouchers.ts lands one. */
function vouch(from: Id, to: Id, beans: number, daysAgo: number): void {
    db.prepare(`INSERT INTO room_gifts (id, from_pubkey, to_pubkey, root_pubkey, kind, amount_c, at) VALUES (?, ?, ?, ?, 'vouch', ?, ?)`)
        .run(crypto.randomUUID(), from.pk, to.pk, from.pk, hc(beans), ago(daysAgo * DAY));
}

/** The community's known floor for `who`, as an admin's confirmation `daysAgo` days ago gives it. */
function confirm(who: Id, by: Id, daysAgo: number): void {
    db.prepare('INSERT INTO confirmations (id, member_pubkey, entry_id, confirmed_by, confirmed_at, needs_second) VALUES (?, ?, ?, ?, ?, 0)')
        .run(crypto.randomBytes(16).toString('hex'), who.pk, crypto.randomBytes(16).toString('hex'), by.pk, ago(daysAgo * DAY));
    clearEnterpriseFloorCache(db);
}

let seq = 0;
/** An Offer row, as the Post route writes one (the fields the rule and the counts read). */
function offer(author: Id, extra: Record<string, unknown> = {}): string {
    const id = `gr-${seq++}-${crypto.randomBytes(4).toString('hex')}`;
    const row: Record<string, unknown> = {
        id, type: 'offer', category: 'misc', title: `Offer ${seq}`, description: 'Made for the table', price_c: hc(10), price_type: 'fixed',
        author_pubkey: author.pk, active: 1, status: 'active', lat: -28.7, lng: 153.5, created_at: ago(40 * DAY), ...extra,
    };
    const cols = Object.keys(row);
    db.prepare(`INSERT INTO posts (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => row[c] as any));
    return id;
}

async function call(method: string, id: Id | null, p: string, body?: unknown, extra: Record<string, string> = {}): Promise<Res> {
    resetGatewayRateLimit();
    resetAdminRateLimit();
    resetAdminAuthTarpit();
    pruneAuthAttempts(Date.now() + 120_000);
    const bodyString = body === undefined ? '' : JSON.stringify(body);
    const headers: Record<string, string> = { ...extra };
    if (id) {
        const ts = Date.now();
        const nonce = crypto.randomBytes(16).toString('hex');
        headers['X-Public-Key'] = id.pk;
        headers['X-Signature'] = signRequest(id.priv, { method, path: p.split('?')[0], timestamp: ts, nonce, body: bodyString });
        headers[SIGNED_FOR_HEADER] = signedForHost();
        headers['X-Timestamp'] = String(ts);
        headers['X-Nonce'] = nonce;
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${BASE}${p}`, { method, headers, body: body !== undefined ? bodyString : undefined });
    const text = await res.text();
    let json: any; try { json = JSON.parse(text); } catch { /* empty */ }
    return { status: res.status, body: json, text };
}

interface Kept { recipient: string; title: string; body: string; data: any }
const maxRow = (table: string) => (db.prepare(`SELECT COALESCE(MAX(rowid), 0) AS n FROM ${table}`).get() as { n: number }).n;
const keptSince = (since: number): Kept[] => (db.prepare('SELECT recipient, title, body, data FROM moderation_notices WHERE rowid > ? ORDER BY rowid').all(since) as any[])
    .map((r) => ({ ...r, data: (() => { try { return JSON.parse(r.data); } catch { return {}; } })() }));
const bellSince = (since: number) => db.prepare('SELECT recipient, kind, title FROM push_notices WHERE rowid > ? ORDER BY rowid').all(since) as Array<{ recipient: string; kind: string; title: string }>;
const stampRow = () => (db.prepare("SELECT value FROM node_config WHERE key = 'gift_reminder'").get() as { value: string } | undefined)?.value ?? null;

async function main(): Promise<void> {
    console.log('Owners: how many gifts are waiting, and one Remind button (credit unlock FO5), over HTTPS\n');
    await initTls();
    initStateEngine();
    BASE = `https://localhost:${await startHttpsServer(0)}`;

    const founder = keypair('Founder');
    seedGenesisMember(founder.pk, founder.name);
    grantNodeRole(founder.pk, 'owner', 'SYSTEM');
    const owen = makeMember('Owen');
    grantNodeRole(owen.pk, 'owner', 'SYSTEM');
    const ada = makeMember('Ada');
    grantNodeRole(ada.pk, 'admin', 'SYSTEM');

    // The people. Each line says what the counts and the reminder should make of them.
    const wren = makeMember('Wren');   vouch(founder, wren, 100, 60);                           // waiting, reached
    const pip = makeMember('Pip');     vouch(founder, pip, 50, 10);                             // waiting, told 10 days ago: not reached
    const juno = makeMember('Juno');   vouch(founder, juno, 100, 60); offer(juno);               // shared, an Offer up
    const ollie = makeMember('Ollie'); vouch(founder, ollie, 100, 60);                          // shared, took it down: no Offer up
    offer(ollie, { active: 0, status: 'cancelled' });
    const tess = makeMember('Tess');   vouch(founder, tess, 100, 45); vouch(ada, tess, 50, 45); // waiting, two givers, reached
    const gus = makeMember('Gus');     confirm(gus, ada, 90);                                   // waiting, the community gave it, reached
    const rex = makeMember('Rex');     vouch(founder, rex, 100, 60);                            // a person removed his only Offer: waits again, reached
    offer(rex, { active: 0, status: 'cancelled', removed_by_moderator_at: ago(20 * DAY) });
    const lou = makeMember('Lou');     vouch(founder, lou, 60, 60); vouch(founder, lou, 40, 5); // waiting, latest piece 5 days ago: not reached
    const kip = makeMember('Kip');     vouch(founder, kip, 100, 60);                            // keeper: the enterprise's Offer he posted counts (D2), and is up
    const shop = makeMember('Kip Bakery', { treasury: true });
    db.prepare("INSERT INTO treasury_operators (treasury_pubkey, member_pubkey, role) VALUES (?, ?, 'keeper')").run(shop.pk, kip.pk);
    offer(shop, { created_by: kip.pk });
    const bea = makeMember('Bea');     vouch(founder, bea, 100, 60);                            // suspended: not counted
    db.prepare("UPDATE members SET status = 'suspended' WHERE public_key = ?").run(bea.pk);
    const kit = makeMember('Kit');     vouch(founder, kit, 100, 60);                            // frozen line: holds none
    db.prepare('UPDATE members SET credit_frozen = 1 WHERE public_key = ?').run(kit.pk);
    const sam = makeMember('Sam');                                                              // no gift
    const everyone = [founder, owen, ada, wren, pip, juno, ollie, tess, gus, rex, lou, kip, shop, bea, kit, sam];
    const leaks = (text: string) => everyone.filter((p) => text.includes(p.pk) || new RegExp(`\\b${p.name}\\b`).test(text)).map((p) => p.name);
    const expected = { holding: 9, shared: 3, waiting: 6, openedNoOfferUp: 1 };
    const reached = [wren, tess, gus, rex];

    // ── 1. The counts ──
    console.log('— 1. the four counts —');
    const adaSession = { 'X-Admin-Session': consumeHandshakeToken(mintHandshakeToken(ada.pk, 'admin').handshakeToken).sessionId! };
    const read = await call('GET', null, HEALTH, undefined, adaSession);
    assert(read.status === 200 && j(read.body?.totals?.gifts) === j(expected),
        `an admin's panel reads the four counts: 9 hold credit someone gave them, 3 shared a first Offer, 6 wait, 1 opened with no Offer up now (${j(read.body?.totals?.gifts)})`);
    assert(j(read.body?.giftReminder) === j({ days: 30, toRemind: reached.length, last: null, nextAt: null }),
        `and a reminder would reach 4 (not Pip or Lou, given credit in the last 30 days), none has gone (${j(read.body?.giftReminder)})`);
    const bits = j({ gifts: read.body?.totals?.gifts, giftReminder: read.body?.giftReminder }) ?? '';
    assert(leaks(bits).length === 0, `no key and no name in either (${leaks(bits).join(', ') || 'none'})`);

    // ── 2. Who may press it ──
    console.log('\n— 2. who may press it —');
    const before2 = maxRow('moderation_notices');
    const refusals: Array<[string, Res]> = [
        ["an admin's own key session", await call('POST', null, REMIND, {}, adaSession)],
        ["an owner's admin automation token", await call('POST', null, REMIND, {}, ownerTokenHeaders('admin', founder.pk))],
        ["an owner's AI assistant's token", await call('POST', null, REMIND, {}, ownerTokenHeaders('agent', founder.pk))],
        ["an owner's read token", await call('POST', null, REMIND, {}, ownerTokenHeaders('read', founder.pk))],
        ["an owner's backups token", await call('POST', null, REMIND, {}, ownerTokenHeaders('backups', founder.pk))],
        ["a member's signed request", await call('POST', wren, REMIND, {})],
        ['an unsigned request', await call('POST', null, REMIND, {})],
    ];
    for (const [who, r] of refusals) assert(r.status === 401 || r.status === 403, `${who} is refused (${show(r)})`);
    assert(refusals[0][1].status === 403 && refusals[1][1].body?.code === 'token_not_allowed' && refusals[2][1].status === 403,
        `the admin is refused for not being an owner, both tokens for being tokens (${refusals.slice(0, 3).map(([, r]) => `${r.status} ${r.body?.code ?? ''}`).join(' · ')})`);
    assert(maxRow('moderation_notices') === before2 && stampRow() === null, 'and nothing was sent or stamped');
    const engineRefuses = (key: string) => { try { remindGiftWaiting(key); return 'sent'; } catch (e) { return e instanceof GiftReminderError ? e.code : String(e); } };
    assert(engineRefuses(ada.pk) === 'owner_only' && engineRefuses('owner:password') === 'owner_only' && engineRefuses(wren.pk) === 'owner_only'
        && maxRow('moderation_notices') === before2 && stampRow() === null,
        `the engine itself refuses an admin's key, a name that is no key, and a member: the rule is the node's, not the button's (${engineRefuses(ada.pk)})`);

    // ── 3. An owner presses ──
    console.log('\n— 3. an owner presses —');
    const before3 = maxRow('moderation_notices');
    const bell3 = maxRow('push_notices');
    const pressed = await call('POST', null, REMIND, {}, ownerSessionHeaders(founder.pk));
    const at = pressed.body?.reminded?.at;
    assert(pressed.status === 200 && pressed.body?.reminded?.count === 4 && typeof at === 'string'
        && pressed.body?.nextAt === new Date(Date.parse(at) + 30 * DAY).toISOString(),
        `the owner's press answers how many it reached, when, and from when the next may go (${show(pressed)})`);
    assert(leaks(pressed.text).length === 0 && Object.keys(pressed.body ?? {}).sort().join() === 'nextAt,reminded',
        `counts only come back: no key, no name, nothing else (${pressed.text.slice(0, 160)})`);
    const kept3 = keptSince(before3);
    const to3 = kept3.map((k) => k.recipient).sort();
    assert(j(to3) === j(reached.map((p) => p.pk).sort()),
        `one notice to each of Wren, Tess, Gus and Rex, and none to Pip, Lou, Juno, Ollie, Kip, Bea, Kit, Sam or the owners (${j(kept3.map((k) => everyone.find((p) => p.pk === k.recipient)?.name))})`);
    const titleOf = (p: Id) => kept3.find((k) => k.recipient === p.pk)?.title;
    assert(titleOf(wren) === 'Founder gave you 100 Beans of credit' && titleOf(rex) === 'Founder gave you 100 Beans of credit',
        `one giver: "${titleOf(wren)}"`);
    assert(titleOf(tess) === 'Founder and Ada gave you 150 Beans of credit', `two givers, the bigger first: "${titleOf(tess)}"`);
    assert(titleOf(gus) === `${directoryName()} gave you 1,000 Beans of credit`, `the community, when no person gave it: "${titleOf(gus)}"`);
    assert(kept3.every((k) => k.body === ASK && k.data?.kind === GIFT_REMINDER_KIND && k.data?.screen === undefined && Number.isInteger(k.data?.amount)),
        `each says the ask, kind ${GIFT_REMINDER_KIND}, and names no screen, so a tap lands on Home where the card is (${j(kept3[0])})`);
    let bell = bellSince(bell3);
    for (let i = 0; i < 20 && bell.length < 4; i++) { await sleep(50); bell = bellSince(bell3); }
    assert(bell.length === 4 && j(bell.map((b) => b.recipient).sort()) === j(to3) && bell.every((b) => b.kind === 'community.notice'),
        `and one bell line and push each, kind community.notice (${j(bell.map((b) => b.kind))})`);
    const stamp = readGiftReminder();
    assert(stamp?.by === founder.pk && stamp?.count === 4 && stamp?.at === at,
        `one stamp for the whole community: when, which owner, how many (${j(stamp && { ...stamp, by: stamp.by === founder.pk ? 'the founder' : 'someone else' })})`);

    // ── 4. Once in 30 days ──
    console.log('\n— 4. at most once in 30 days —');
    const before4 = maxRow('moderation_notices');
    const again = await call('POST', null, REMIND, {}, ownerSessionHeaders(owen.pk));
    assert(again.status === 409 && again.body?.code === 'reminded_recently' && again.body?.reminded?.count === 4 && again.body?.reminded?.at === at
        && again.body?.nextAt === pressed.body?.nextAt && leaks(again.text).length === 0,
        `a second owner's press within 30 days is refused, and says when the last went, to how many, and when the next may (${show(again)})`);
    assert(maxRow('moderation_notices') === before4 && readGiftReminder()?.by === founder.pk, 'and sends nothing; the stamp stays the founder\'s');
    const read4 = await call('GET', null, HEALTH, undefined, adaSession);
    assert(j(read4.body?.giftReminder) === j({ days: 30, toRemind: 4, last: { at, count: 4 }, nextAt: pressed.body?.nextAt }),
        `the panel reads the last reminder's date and count and when the next may go, never who (${j(read4.body?.giftReminder)})`);
    // 31 days on.
    db.prepare("UPDATE node_config SET value = ? WHERE key = 'gift_reminder'").run(JSON.stringify({ ...stamp, at: ago(31 * DAY) }));
    const before4b = maxRow('moderation_notices');
    const later = await call('POST', null, REMIND, {}, ownerSessionHeaders(owen.pk));
    const kept4 = keptSince(before4b);
    assert(later.status === 200 && later.body?.reminded?.count === 4 && j(kept4.map((k) => k.recipient).sort()) === j(to3),
        `31 days on it goes again: one notice each to the same four (${show(later)})`);
    assert(readGiftReminder()?.by === owen.pk, 'and the stamp is the second owner\'s now');

    // ── 5. Nobody to remind, a standby, Beans off ──
    console.log('\n— 5. nobody to remind, a standby, Beans off —');
    db.prepare("UPDATE node_config SET value = ? WHERE key = 'gift_reminder'").run(JSON.stringify({ at: ago(31 * DAY), by: owen.pk, count: 4 }));
    const aged = stampRow();
    db.prepare('UPDATE room_gifts SET at = ?').run(ago(DAY));
    db.prepare('UPDATE confirmations SET confirmed_at = ?').run(ago(DAY));
    const before5 = maxRow('moderation_notices');
    const nobody = await call('POST', null, REMIND, {}, ownerSessionHeaders(founder.pk));
    assert(nobody.status === 409 && nobody.body?.code === 'nobody_to_remind' && maxRow('moderation_notices') === before5 && stampRow() === aged,
        `with everyone waiting given credit in the last 30 days, a press is refused and nothing is stamped (${show(nobody)})`);
    db.prepare('UPDATE room_gifts SET at = ? WHERE to_pubkey != ?').run(ago(60 * DAY), lou.pk);
    db.prepare('UPDATE confirmations SET confirmed_at = ?').run(ago(90 * DAY));
    setNodeRole('backup');
    const standby = await call('POST', null, REMIND, {}, ownerSessionHeaders(founder.pk));
    setNodeRole('primary');
    assert(standby.status >= 400 && maxRow('moderation_notices') === before5 && stampRow() === aged,
        `a standby sends nothing and stamps nothing (${show(standby)})`);
    setSwitchOverride('beans', false);
    const off = await call('GET', null, HEALTH, undefined, adaSession);
    const offPress = await call('POST', null, REMIND, {}, ownerSessionHeaders(founder.pk));
    setSwitchOverride('beans', true);
    assert(off.status === 200 && off.body?.totals?.gifts === null && off.body?.giftReminder === null && offPress.status === 409 && offPress.body?.code === 'no_beans'
        && maxRow('moderation_notices') === before5,
        `where Beans are off: no counts, no reminder, and a press is refused (${show(off).slice(0, 80)} · ${show(offPress)})`);

    // ── 6. The assistant ──
    console.log('\n— 6. the assistant —');
    const tool = AGENT_TOOLS.find((t) => t.name === 'community_totals')!;
    const answer = await tool.run({ role: 'admin' } as never, {}, 'x') as unknown as { ok: boolean; result: Record<string, unknown> };
    assert(answer.ok && j(answer.result.gifts) === j(expected), `community_totals carries the four counts (${j(answer.result.gifts)})`);
    const said = JSON.stringify(answer.result);
    assert(!/toRemind|giftReminder|reminded|nextAt/.test(said) && leaks(said).length === 0, 'and nothing of the reminder, no key and no name');
    assert(/gifts is credit someone gave members/.test(tool.reads) && /who holds or waits on credit/.test(tool.never), 'its description says what the counts are and what it never returns');
    const agentDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'agent');
    const reaching = fs.readdirSync(agentDir, { recursive: true }).map(String).filter((f) => f.endsWith('.ts'))
        // A call, the route, or an import of the module (its counts reach the assistant through community-health.ts, by name only in a comment).
        .filter((f) => /remindGiftWaiting|community-health\/remind|from\s+['"][^'"]*gift-reminder/.test(fs.readFileSync(path.join(agentDir, f), 'utf8')));
    assert(reaching.length === 0, `no file of the assistant's reaches the reminder (${reaching.join(', ') || 'none'})`);

    // ── 7. The stamp travels ──
    console.log('\n— 7. the stamp travels with the community\'s settings —');
    const record = readCommunitySettings();
    assert(record.nodeConfig.gift_reminder === aged, `the record a standby keeps carries it (${j(record.nodeConfig.gift_reminder)})`);
    for (const [what, bad] of [['a count of 0', JSON.stringify({ at: ago(DAY), by: owen.pk, count: 0 })], ['no time', JSON.stringify({ by: owen.pk, count: 3 })],
        ['a name for a key', JSON.stringify({ at: ago(DAY), by: 'Owen', count: 3 })], ['not JSON', 'yesterday'], ['a number', 5]] as const) {
        const parsed = parseCommunitySettings({ ...record, nodeConfig: { ...record.nodeConfig, gift_reminder: bad } });
        assert(!!parsed && !('gift_reminder' in parsed.record.nodeConfig) && parsed.left.includes('nodeConfig.gift_reminder (not a value it can take)'),
            `a stamp with ${what}: a standby leaves it out (${j(parsed?.left)})`);
    }
    const theirs = JSON.stringify({ at: ago(2 * DAY), by: founder.pk, count: 7 });
    const keptRecord = keepMainServerCommunitySettings({ ...record, nodeConfig: { ...record.nodeConfig, gift_reminder: theirs } }, new Date().toISOString());
    assert(keptRecord.kept && !keptRecord.left.some((l) => l.includes('gift_reminder')) && stampRow() === aged, 'a standby keeps the main server\'s stamp, applied to nothing');
    const installed = installCommunitySettings();
    const blocked = await call('POST', null, REMIND, {}, ownerSessionHeaders(founder.pk));
    assert(installed.installed && stampRow() === theirs && blocked.status === 409 && blocked.body?.code === 'reminded_recently',
        `a take-over installs it, and allows no second reminder inside the 30 days (${show(blocked)})`);

    // ── 8. Long names ──
    console.log('\n— 8. long names —');
    const long = 'Bartholomew-Maximilian Featherstonehaugh';
    const gift = (people: string[], community: boolean) => ({ held_c: hc(1234.5), open: false, from: people.map((name, i) => ({ pubkey: String(i).repeat(64), name })), people: people.length, community });
    for (const [what, title] of [
        ['one long name', gaveYouTitleFor(gift([long], false), 'Riverside')],
        ['two long names', gaveYouTitleFor(gift([long, `${long} the Second`], false), 'Riverside')],
        ['a long name and a long community', gaveYouTitleFor(gift([long], true), 'The Riverside and Upper Valley Community Exchange')],
        ['five givers', gaveYouTitleFor({ ...gift([long, 'Ada', 'Bo'], true), people: 5 }, 'Riverside')],
    ] as const) {
        const id = keepNotice(sam.pk, title, ASK, { kind: GIFT_REMINDER_KIND });
        assert(title.length <= NOTICE_LIMITS.title && /gave you 1,234\.50 Beans of credit$/.test(title) && id !== null, `${what}: "${title}" (${title.length}) is kept`);
    }
    assert(gaveYouTitleFor({ ...gift(['Ada', 'Bo', 'Cy'], true), people: 5 }, 'Riverside') === 'Ada and 5 others gave you 1,234.50 Beans of credit',
        'five people and the community: "Ada and 5 others", counted as the spending sentence counts');

    console.log(`\n${passed}/${run} passed`);
    process.exit(process.exitCode ?? 0);
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
