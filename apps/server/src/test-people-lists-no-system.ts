/**
 * Every list and count of people leaves out the accounts that are no one, on every route (re-walk of 26 Dec 2026, row 8).
 *
 * The web's People › Community still listed "System" with 💬 and + Add after #3467: it reads GET /api/community/members,
 * whose filter dropped treasuries only, while #3467 had fixed GET /api/members. This suite closes the class: on a node
 * holding the system account (SYSTEM, seeded on every node, joined this week here), an escrow wallet, a project wallet, an
 * enterprise treasury and a pruned person beside its people, it calls each route that lists or counts people, over REAL
 * HTTPS through the real middleware (read auth on, as a node ships), and asserts:
 *   - no list holds an account that is no one: GET /api/community/members (the web's People list), GET /api/members (the
 *     phone's directory) and its name search for "System", and the owner's gift picker in the removal wizard (GET
 *     /api/local/admin/members/<key>/offboard/preview);
 *   - every count agrees with the list: GET /api/community/health `tree.totalMembers` (the web's status panel and
 *     Database Health), GET /api/community/info `memberCount`, Home's community card (GET /api/home), and the owner's
 *     Diagnostics (GET /api/local/admin/diagnostics `userCount`);
 *   - Home's "joined this week" counts people only: the system account and the wallets joined this week too.
 *
 * Fail-first: on origin/main 21debea0 the web's list holds SYSTEM and the two wallets, the gift picker holds SYSTEM and the
 * wallets, and Diagnostics counts every row.
 *
 * Run: BEANPOOL_DATA_DIR=$(mktemp -d) node --import tsx src/test-people-lists-no-system.ts
 */
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
delete process.env.CF_RECORD_NAME;
delete process.env.PUBLIC_ADDRESS_NAME;
delete process.env.PUBLIC_ADDRESS_AUTO;
delete process.env.ENFORCE_READ_AUTH;
delete process.env.NODE_PROFILE;
delete process.env.PRIVATE_PREVIEW;
process.env.REGISTRAR_URL = 'http://127.0.0.1:1';
process.env.DIRECTORY_REGISTRY_URL = 'http://127.0.0.1:1/directory-register';

import crypto from 'node:crypto';
import { signRequest, SIGNED_FOR_HEADER, signedForHost } from './signed-request-test-helper.js';

let BASE = '';
let run = 0, passed = 0;
function assert(cond: boolean, msg: string): void {
    run++;
    if (cond) { passed++; console.log(`✓ ${msg}`); } else console.error(`✗ ${msg}`);
}

interface Id { pk: string; priv: crypto.KeyObject }
function newId(): Id {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    return { pk: (publicKey.export({ type: 'spki', format: 'der' }) as Buffer).subarray(-32).toString('hex'), priv: privateKey };
}

let beforeCall: () => void = () => {};
interface Res { status: number; body: any }
async function get(path: string, opts: { id?: Id; headers?: Record<string, string> } = {}): Promise<Res> {
    beforeCall();
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.id) {
        const ts = Date.now();
        const nonce = crypto.randomBytes(16).toString('hex');
        headers['X-Public-Key'] = opts.id.pk;
        headers['X-Signature'] = signRequest(opts.id.priv, { method: 'GET', path: path.split('?')[0], timestamp: ts, nonce });
        headers[SIGNED_FOR_HEADER] = signedForHost();
        headers['X-Timestamp'] = String(ts);
        headers['X-Nonce'] = nonce;
    }
    const res = await fetch(`${BASE}${path}`, { headers });
    const text = await res.text();
    let body: any = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body };
}

async function main(): Promise<void> {
    console.log('\n=== Every list and count of people leaves out the accounts that are no one ===\n');
    const { initTls } = await import('./services/tls.js');
    const { initStateEngine } = await import('./state-engine.js');
    const { startHttpsServer } = await import('./https-server.js');
    const { db } = await import('./db/db.js');
    const { setSwitchOverride } = await import('./config/node-profile.js');
    const { resetGatewayRateLimit } = await import('./gateway-rate-limit.js');
    const { pruneAuthAttempts } = await import('./auth-rate-limit.js');
    beforeCall = () => { resetGatewayRateLimit(); pruneAuthAttempts(Date.now() + 120_000); };

    await initTls();
    initStateEngine();
    const { seedOwnerForTests, ownerSessionHeaders } = await import('./admin-auth-test-harness.js');
    const OWNER = seedOwnerForTests('PeopleOwner');
    const ADMIN = ownerSessionHeaders(OWNER);
    BASE = `https://localhost:${await startHttpsServer(0)}`;

    // ── the community: three people beside every kind of row that is no one, all joined this week ───────────────────
    const now = new Date().toISOString();
    const person = (callsign: string): Id => {
        const id = newId();
        db.prepare(`INSERT INTO members (public_key, callsign, status, joined_at, invited_by, invite_code) VALUES (?, ?, 'active', ?, ?, ?)`)
            .run(id.pk, callsign, now, OWNER, `INV-${callsign.toUpperCase()}`);
        return id;
    };
    const alice = person('Alice');
    const bob = person('Bob');
    person('Carol');
    const pruned = person('Pruned');
    db.prepare(`UPDATE members SET status = 'pruned' WHERE public_key = ?`).run(pruned.pk);

    const ESCROW = 'escrow_0b6e2c1e-4d1f-4a51-9b9e-1c2d3e4f5a6b';
    const PROJECT = 'project_7f3a-garden';
    const TREASURY = 'c'.repeat(64);
    const wallet = (key: string, callsign: string, treasury: number) => db.prepare(
        `INSERT INTO members (public_key, callsign, status, joined_at, invited_by, invite_code, is_treasury) VALUES (?, ?, 'active', ?, ?, 'WALLET', ?)`,
    ).run(key, callsign, now, OWNER, treasury);
    wallet(ESCROW, 'Escrow', 0);
    wallet(PROJECT, 'Garden project', 0);
    wallet(TREASURY, 'Riverside Bakery', 1);
    // The node seeds its system account; here it joined this week too, as on a node started this week.
    const system = db.prepare(`SELECT public_key, callsign, status FROM members WHERE public_key = 'SYSTEM'`).get() as { callsign: string; status: string | null } | undefined;
    assert(!!system, 'the node holds its system account (SYSTEM), as every node does');
    db.prepare(`UPDATE members SET joined_at = ?, status = 'active' WHERE public_key = 'SYSTEM'`).run(now);

    // Who is no one, as this test planted them and as the node seeds them (each treasury it holds): never the rule itself.
    const treasuries = (db.prepare(`SELECT public_key FROM members WHERE is_treasury = 1`).pluck().all() as string[]);
    const noOne = new Set(['SYSTEM', ESCROW, PROJECT, ...treasuries]);
    const people = (db.prepare(`SELECT public_key FROM members WHERE status != 'pruned'`).pluck().all() as string[])
        .filter(k => !noOne.has(k)).sort();
    assert(people.length === 4 && people.includes(alice.pk) && people.includes(OWNER), `the people: the owner and three members (${people.length})`);
    const noOneIn = (keys: string[]) => keys.filter(k => noOne.has(k) || k === pruned.pk);

    // ── the lists ─────────────────────────────────────────────────────────────────────────────────────────────────────
    const keysOf = (rows: unknown): string[] => (Array.isArray(rows) ? rows : []).map((r: any) => r?.publicKey).filter((k: unknown): k is string => typeof k === 'string');
    const LISTS: Array<[string, () => Promise<{ status: number; keys: string[] }>, string[]]> = [
        ["GET /api/community/members (the web's People list)", async () => {
            const r = await get('/api/community/members', { id: alice });
            return { status: r.status, keys: keysOf(r.body) };
        }, people],
        ["GET /api/members (the phone's directory, whole)", async () => {
            const r = await get('/api/members', { id: alice });
            return { status: r.status, keys: keysOf(r.body) };
        }, people],
        ["GET /api/community/members?lat=&lng= (the web's nearest first)", async () => {
            const r = await get('/api/community/members?lat=-28.6&lng=153.6', { id: alice });
            return { status: r.status, keys: keysOf(r.body) };
        }, people],
        ["GET /api/local/admin/members/<key>/offboard/preview (the gift picker: whom Bob's Beans can go to)", async () => {
            // An owner removes a member straight away only where the community doesn't vote on removals.
            setSwitchOverride('decisions', false);
            const r = await get(`/api/local/admin/members/${bob.pk}/offboard/preview`, { headers: ADMIN });
            setSwitchOverride('decisions', true);
            return { status: r.status, keys: keysOf(r.body?.activeMembers) };
        }, people.filter(k => k !== bob.pk)],
    ];
    const listed: Record<string, string[]> = {};
    for (const [name, read, want] of LISTS) {
        const { status, keys } = await read();
        listed[name] = keys;
        assert(status === 200, `${name}: answered (${status})`);
        assert(noOneIn(keys).length === 0, `${name}: holds no account that is no one (${noOneIn(keys).join(', ') || 'none'})`);
        assert(JSON.stringify([...keys].sort()) === JSON.stringify([...want].sort()), `${name}: exactly the people (${keys.length} of ${want.length})`);
    }
    for (const q of ['System', 'Sys', 'Escrow', 'Garden', 'Riverside']) {
        const r = await get(`/api/members?q=${encodeURIComponent(q)}&limit=20`, { id: alice });
        assert(r.status === 200 && keysOf(r.body).length === 0, `GET /api/members?q=${q} (a search by name): finds no one (${keysOf(r.body).length})`);
    }

    // ── the counts, each the list's length ────────────────────────────────────────────────────────────────────────────
    const shown = listed["GET /api/community/members (the web's People list)"].length;
    const COUNTS: Array<[string, () => Promise<{ status: number; n: unknown }>]> = [
        ['GET /api/community/health tree.totalMembers (the web\'s status panel and Database Health)', async () => {
            const r = await get('/api/community/health', { id: alice });
            return { status: r.status, n: r.body?.tree?.totalMembers };
        }],
        ['GET /api/community/info memberCount', async () => {
            const r = await get('/api/community/info', { id: alice });
            return { status: r.status, n: r.body?.memberCount };
        }],
        ["GET /api/home community card's members (Home's \"N members\")", async () => {
            const r = await get('/api/home?cards=community', { id: alice });
            return { status: r.status, n: r.body?.cards?.community?.members };
        }],
        ["GET /api/local/admin/diagnostics userCount (the owner's Diagnostics)", async () => {
            const r = await get('/api/local/admin/diagnostics', { headers: ADMIN });
            return { status: r.status, n: r.body?.userCount };
        }],
    ];
    for (const [name, read] of COUNTS) {
        const { status, n } = await read();
        assert(status === 200 && n === people.length && n === shown, `${name}: ${String(n)}, the list's ${shown} (status ${status})`);
    }

    // ── joined this week: people only (every row above joined this week) ─────────────────────────────────────────────
    const home = await get('/api/home?cards=community', { id: alice });
    const joined7d = home.body?.cards?.community?.joined7d;
    assert(joined7d === undefined || joined7d === null || joined7d === people.length,
        `Home's "joined this week": the people who joined (${String(joined7d)}, want ${people.length} or none said)`);

    console.log(`\n${passed}/${run} passed`);
    process.exit(passed === run ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
