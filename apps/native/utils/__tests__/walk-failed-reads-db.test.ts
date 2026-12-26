/**
 * The phone's reads say when the node gave no answer (walk of 25 Dec 2026, rows D and E), read layer: utils/db.ts for real,
 * the phone's schema over an in-memory SQLite (node:sqlite), as list-read-deadlines.test.ts runs it.
 *
 * The invariant: a read the node did not answer is never handed to a screen as an answer. Not as null that reads as "no
 * trust profile" (the profile's spinner and blanks), not as a copy with no rows that reads as "No transactions yet", and not
 * as a wait that never ends: the signed request gives up at its deadline even where the phone's fetch ignores its abort.
 * The node's own answers stay answers: its 404 "Member not found" (said as that, utils/profile-read.ts), its refusal.
 *
 * One table per read: each row is one way the node answers (or doesn't), and what the read hands the screen.
 * The screens' half is walk-failed-reads-render.test.ts.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import Module from 'node:module';
import * as fs from 'node:fs';

const h = vi.hoisted(() => ({
    cacheDir: '',
    store: new Map<string, string>(),
    me: { publicKey: 'a'.repeat(64), privateKey: '' },
    emitted: [] as string[],
}));

vi.mock('react-native', () => ({
    Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
    DeviceEventEmitter: { emit: (name: string) => { h.emitted.push(name); }, addListener: () => ({ remove: () => {} }) },
}));
vi.mock('expo-sqlite', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const sql = new DatabaseSync(':memory:');
    const params = (p: unknown) => (p === undefined ? [] : Array.isArray(p) ? p : [p]) as any[];
    // getTransactions binds the key seven times for five placeholders; expo-sqlite ignores the extra, node:sqlite throws.
    const taken = (q: string, p: unknown) => params(p).slice(0, (q.match(/\?/g) ?? []).length);
    const adapter = {
        runAsync: vi.fn(async (q: string, p?: unknown) => {
            const r = sql.prepare(q).run(...params(p));
            return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
        }),
        execAsync: vi.fn(async (q: string) => { sql.exec(q); }),
        getAllAsync: vi.fn(async (q: string, p?: unknown) => sql.prepare(q).all(...taken(q, p))),
        getFirstAsync: vi.fn(async (q: string, p?: unknown) => sql.prepare(q).get(...params(p)) ?? null),
        closeAsync: vi.fn(async () => {}),
        withTransactionAsync: vi.fn(async (cb: () => Promise<void>) => { await cb(); }),
    };
    return { openDatabaseAsync: vi.fn(async () => adapter), __sql: sql };
});
vi.mock('expo-file-system/legacy', async () => {
    const nodeFs = await import('node:fs');
    const nodeOs = await import('node:os');
    const nodePath = await import('node:path');
    if (!h.cacheDir) h.cacheDir = nodeFs.mkdtempSync(nodePath.join(process.env.TMPDIR || nodeOs.tmpdir(), 'bp-walk-failed-reads-'));
    const local = (uri: string) => decodeURI(uri).replace(/^file:\/\//, '');
    return {
        cacheDirectory: `file://${h.cacheDir}/`,
        documentDirectory: `file://${h.cacheDir}/doc/`,
        getInfoAsync: vi.fn(async (uri: string) => ({ exists: nodeFs.existsSync(local(uri)) })),
        deleteAsync: vi.fn(async (uri: string) => { nodeFs.rmSync(local(uri), { force: true, recursive: true }); }),
        makeDirectoryAsync: vi.fn(async (uri: string) => { nodeFs.mkdirSync(local(uri), { recursive: true }); }),
        writeAsStringAsync: vi.fn(async (uri: string, data: string) => { nodeFs.writeFileSync(local(uri), data); }),
        readAsStringAsync: vi.fn(async (uri: string) => (nodeFs.existsSync(local(uri)) ? nodeFs.readFileSync(local(uri), 'utf8') : '')),
        readDirectoryAsync: vi.fn(async (uri: string) => (nodeFs.existsSync(local(uri)) ? nodeFs.readdirSync(local(uri)) : [])),
        moveAsync: vi.fn(async () => {}),
    };
});
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => h.store.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { h.store.set(k, String(v)); }),
        removeItem: vi.fn(async (k: string) => { h.store.delete(k); }),
        getAllKeys: vi.fn(async () => [...h.store.keys()]),
        multiRemove: vi.fn(async (ks: string[]) => { for (const k of ks) h.store.delete(k); }),
    },
}));
vi.mock('expo-crypto', async () => ({ randomUUID: (await import('node:crypto')).randomUUID, getRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('expo-constants', () => ({ default: { expoConfig: undefined } }));
vi.mock('../identity', () => ({ loadIdentity: vi.fn(async () => ({ ...h.me, callsign: 'Me' })) }));
vi.mock('../canonical-profile', () => ({ getCanonicalProfile: vi.fn(async () => null), saveCanonicalProfile: vi.fn(async () => {}) }));
vi.mock('../crypto', async (orig) => ({
    ...(await orig<any>()),
    buildSignedHeaders: vi.fn(async (method: string, url: string) => ({ 'X-Signed': `${method} ${url}` })),
}));

import * as db from '../db';
import { trustReadOutcome } from '../profile-read';
import { CACHE_NAMES_DONE_KEY } from '../cache-file-migration';

/** The in-memory database the mock above opens, for putting rows in the copy. */
let sql: any;
const realLoad = (Module as any)._load;
beforeAll(async () => {
    sql = ((await import('expo-sqlite')) as any).__sql;
    // db.ts requires react-native lazily (getTransactions' tell): the same stand-in as the mock above.
    (Module as any)._load = function (request: string, ...rest: any[]) {
        if (request === 'react-native') return { DeviceEventEmitter: { emit: (name: string) => { h.emitted.push(name); }, addListener: () => ({ remove: () => {} }) }, Platform: { OS: 'android' } };
        return realLoad.call(this, request, ...rest);
    };
});
afterAll(() => {
    (Module as any)._load = realLoad;
    db._setReadDeadlineForTests(null);
    if (h.cacheDir) fs.rmSync(h.cacheDir, { recursive: true, force: true });
});

const ANCHOR = 'https://riverside.example';
const PEER = 'b'.repeat(64);
/** Every deadline (the signed request's 12 s, the list read's backstop), shortened to it. */
const DEADLINE_MS = 60;
/** How long a row waits for a read that should have given up at DEADLINE_MS before it calls it hung. */
const STILL_WAITING_MS = 3_000;

// ── The node: one way of answering per row ──────────────────────────────────────────────────────────────────────────

type Way =
    | 'answers'
    | 'answers none'
    | 'network fails'
    | 'never answers (the fetch ignores its abort)'
    | "the node's own 404 (Member not found)"
    | 'a 404 with no words (no such route)'
    | "the node's own refusal (403)"
    | 'a gateway error (502)'
    | "a busy network's 429 page"
    | "the node's own limit (429, in its words)";

let way: Way = 'answers';
const asked: string[] = [];

function answer(status: number, body: unknown) {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    const res: any = { ok: status >= 200 && status < 300, status, headers: { get: () => null }, text: async () => text, json: async () => JSON.parse(text) };
    res.clone = () => answer(status, body);
    return res;
}

const TRUST = { publicKey: PEER, callsign: 'Kofi', tier: { name: 'Newcomer', emoji: '🌱' }, completionRate: 0.5 };
const NODE_ROW = { id: 'node-1', from_pubkey: PEER, to_pubkey: h.me.publicKey, amount_c: 500, fee_c: 0, memo: 'Eggs', timestamp: '2026-12-20T09:00:00.000Z' };

/** A member at 0 with nothing said of a level: a first figure of 0 is still a figure. */
const BALANCE = { balance_c: 0, commonsBalance_c: 0, floor_c: 0, tier: { name: 'Newcomer', emoji: '🌱' } };

const fetchMock = vi.fn(async (url: string) => {
    const u = new URL(url);
    asked.push(u.pathname);
    const good = u.pathname === '/api/trust/profile' ? TRUST : u.pathname.startsWith('/api/ledger/balance/') ? BALANCE : [NODE_ROW];
    switch (way) {
        case 'answers': return answer(200, good);
        case 'answers none': return answer(200, u.pathname === '/api/trust/profile' ? TRUST : []);
        case 'network fails': throw new TypeError('Network request failed');
        case 'never answers (the fetch ignores its abort)': return new Promise<never>(() => {});
        case "the node's own 404 (Member not found)": return answer(404, { error: 'Member not found' });
        case 'a 404 with no words (no such route)': return answer(404, 'Not Found');
        case "the node's own refusal (403)": return answer(403, { error: 'This is for members of this community' });
        case 'a gateway error (502)': return answer(502, '<html>Bad gateway</html>');
        case "a busy network's 429 page": return answer(429, '<html><title>429 Too Many Requests</title></html>');
        case "the node's own limit (429, in its words)": return answer(429, { error: 'Too many reads at once. Wait a minute.' });
    }
});

beforeEach(async () => {
    h.store.clear();
    h.store.set(CACHE_NAMES_DONE_KEY, '1');
    h.store.set('beanpool_anchor_url', ANCHOR);
    h.emitted.length = 0;
    asked.length = 0;
    way = 'answers';
    (globalThis as any).fetch = fetchMock;
    db._setReadDeadlineForTests(DEADLINE_MS);
    await db.getDb();
    sql.prepare('DELETE FROM transactions').run();
});

/** The read's outcome, or 'still waiting' when it hasn't settled STILL_WAITING_MS after it was asked. */
async function settled<T>(read: Promise<T>): Promise<{ value?: T; error?: unknown } | 'still waiting'> {
    return Promise.race([
        read.then((value) => ({ value }), (error) => ({ error })),
        new Promise<'still waiting'>((r) => setTimeout(() => r('still waiting'), STILL_WAITING_MS)),
    ]);
}

// ── 1. Another member's trust profile (row D) ─────────────────────────────────────────────────────────────────────

describe("another member's trust profile: each way the node answers, and what the profile is handed", () => {
    // [the way, what the profile draws: 'answered' (the trust panel, or nothing for null), 'notFound', 'failed'].
    const ROWS: Array<[Way, 'answered' | 'nothing' | 'notFound' | 'failed']> = [
        ['answers', 'answered'],
        ["the node's own refusal (403)", 'nothing'],
        ["the node's own 404 (Member not found)", 'notFound'],
        ['a 404 with no words (no such route)', 'failed'],
        ['network fails', 'failed'],
        ['never answers (the fetch ignores its abort)', 'failed'],
        ['a gateway error (502)', 'failed'],
    ];
    for (const [w, want] of ROWS) {
        it(`${w} → ${want}`, async () => {
            way = w;
            const out = await settled(db.getTrustProfile(PEER));
            expect(asked, 'the node was asked').toContain('/api/trust/profile');
            // Never a wait that outlives the deadline (it outlived the 12 s abort on the walk).
            expect(out, 'settled at its deadline').not.toBe('still waiting');
            if (out === 'still waiting') return;
            if (want === 'answered') expect(out.value).toMatchObject({ callsign: 'Kofi' });
            if (want === 'nothing') expect(out).toEqual({ value: null });
            if (want === 'notFound') expect(trustReadOutcome(out.error)).toEqual({ kind: 'notFound', words: 'Member not found' });
            if (want === 'failed') {
                expect('error' in out, 'a read with no answer throws, never null').toBe(true);
                expect(trustReadOutcome(out.error)).toEqual({ kind: 'failed' });
            }
        });
    }

    it('with no community set there is nobody to ask: null, and nothing is asked', async () => {
        h.store.delete('beanpool_anchor_url');
        expect(await db.getTrustProfile(PEER)).toBeNull();
        expect(asked).toEqual([]);
    });
});

// ── 2. The Wallet's transactions (row E) ──────────────────────────────────────────────────────────────────────────

describe("the Wallet's transactions: the phone's copy x each way the node answers", () => {
    const putCopyRow = () => sql.prepare("INSERT INTO transactions (id, from_pubkey, to_pubkey, amount_c, fee_c, memo, timestamp) VALUES ('copy-1', ?, ?, 300, 0, 'Lemons', '2026-12-01T09:00:00.000Z')").run(PEER, h.me.publicKey);

    // [the way, the copy empty → resolves these ids or throws, the copy holding a row → onNodeMissed told?].
    const ROWS: Array<[Way, string[] | 'throws', boolean]> = [
        ['answers', ['node-1'], false],
        ['answers none', [], false],
        ["the node's own refusal (403)", [], false],
        ['network fails', 'throws', true],
        ['never answers (the fetch ignores its abort)', 'throws', true],
        ['a gateway error (502)', 'throws', true],
        // A busy network's page answers in the node's place, as a gateway's 5xx does (review of #3465); the node's own limit is its answer.
        ["a busy network's 429 page", 'throws', true],
        ["the node's own limit (429, in its words)", [], false],
    ];
    for (const [w, empty, missed] of ROWS) {
        it(`an empty copy, the node ${w}: ${empty === 'throws' ? 'throws (never "No transactions yet")' : `the node's ${empty.length} row(s)`}`, async () => {
            way = w;
            const out = await settled(db.getTransactions(h.me.publicKey));
            expect(asked).toContain('/api/ledger/transactions');
            expect(out).not.toBe('still waiting');
            if (out === 'still waiting') return;
            if (empty === 'throws') expect('error' in out, 'no answer never reads as none').toBe(true);
            else expect((out.value as any[]).map((r) => r.id)).toEqual(empty);
        });

        it(`a copy with a row, the node ${w}: the row at once, and the node ${missed ? 'is said as missed' : 'counts as answered'}`, async () => {
            putCopyRow();
            way = w;
            let told = 0;
            const rows = await db.getTransactions(h.me.publicKey, { onNodeMissed: () => { told += 1; } });
            expect(rows.map((r: any) => r.id)).toContain('copy-1');
            // The node's read runs behind the copy: wait past its deadline for it to end.
            await new Promise((r) => setTimeout(r, DEADLINE_MS * 4));
            expect(asked).toContain('/api/ledger/transactions');
            expect(told).toBe(missed ? 1 : 0);
        });
    }

    it('a new row from the node still tells the screens (sync_data_updated), as before', async () => {
        putCopyRow();
        await db.getTransactions(h.me.publicKey);
        await new Promise((r) => setTimeout(r, DEADLINE_MS));
        expect(h.emitted).toContain('sync_data_updated');
    });

    it('with no community set the copy is the answer: none is none, and nothing is asked', async () => {
        h.store.delete('beanpool_anchor_url');
        expect(await db.getTransactions(h.me.publicKey)).toEqual([]);
        expect(asked).toEqual([]);
    });
});

describe('the read behind the copy is handed to a pull, and ends whichever way the node answers (slice P1)', () => {
    for (const w of ['answers', "the node's own refusal (403)", 'network fails', 'never answers (the fetch ignores its abort)', 'a gateway error (502)'] as Way[]) {
        it(`the node ${w}`, async () => {
            sql.prepare("INSERT INTO transactions (id, from_pubkey, to_pubkey, amount_c, fee_c, memo, timestamp) VALUES ('copy-1', ?, ?, 300, 0, 'Lemons', '2026-12-01T09:00:00.000Z')").run(PEER, h.me.publicKey);
            way = w;
            let behind: Promise<void> | undefined;
            await db.getTransactions(h.me.publicKey, { onNodeBehind: (read) => { behind = read; } });
            expect(behind, 'handed').toBeInstanceOf(Promise);
            expect(await settled(behind!)).toEqual({ value: undefined });
        });
    }
});

// ── 3. The Wallet's balance ("phone stale balance", 27 Dec) ───────────────────────────────────────────────────────

describe("the Wallet's balance: whether the node gave a figure, and whether the copy holds one", () => {
    const ME = h.me.publicKey;
    beforeEach(() => { sql.prepare('DELETE FROM accounts').run(); });

    // [the way, a figure]: null is what the Wallet's line under the figure stands on (app/(tabs)/ledger.tsx).
    const ROWS: Array<[Way, boolean]> = [
        ['answers', true],
        ["the node's own refusal (403)", false],
        ['network fails', false],
        ['never answers (the fetch ignores its abort)', false],
        ['a gateway error (502)', false],
        ["a busy network's 429 page", false],
    ];
    for (const [w, figure] of ROWS) {
        it(`the node ${w}: ${figure ? 'its figures' : 'null, by its deadline'}`, async () => {
            way = w;
            const out = await settled(db.refreshBalanceFromServer(ME));
            expect(asked).toEqual([`/api/ledger/balance/${ME}`]);
            expect(out, 'settled at its deadline').not.toBe('still waiting');
            expect(out).toEqual({ value: figure ? BALANCE : null });
        });
    }

    it('copyOnly reads the copy and asks the node nothing; without it the node is asked behind it, as before', async () => {
        await db.getBalance(ME, { copyOnly: true });
        await new Promise((r) => setTimeout(r, 0));
        expect(asked).toEqual([]);
        await db.getBalance(ME);
        await vi.waitFor(() => expect(asked).toEqual([`/api/ledger/balance/${ME}`]));
    });

    it('a copy with no figure says so, whatever the line kept beside it says; a first figure of 0 is one, and tells the screens', async () => {
        // The line's figures are kept outside the copy, so they outlive one that is made again.
        await db.refreshBalanceFromServer(ME);
        sql.prepare('DELETE FROM accounts').run();
        expect(await db.getBalance(ME, { copyOnly: true })).toMatchObject({ balance_c: 0, lineKnown: true, balanceKnown: false });
        h.emitted.length = 0;
        await db.refreshBalanceFromServer(ME);
        expect(h.emitted).toEqual(['sync_data_updated']);
        expect(await db.getBalance(ME, { copyOnly: true })).toMatchObject({ balance_c: 0, lineKnown: true, balanceKnown: true });
        // The same figure again is no change: a Wallet that reloads on it would never stop.
        h.emitted.length = 0;
        await db.refreshBalanceFromServer(ME);
        expect(h.emitted).toEqual([]);
    });
});
