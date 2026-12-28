import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import Module from 'node:module';
import { DatabaseSync } from 'node:sqlite';

// The phone's Ledger names an enterprise (walk of 27 Dec, row 2: a payment to one read "7D566FF8", the start of its key). The
// node says with each row which enterprise is on its other side; the phone keeps that beside its rows, so a row it already
// held is named by the next ordinary read or sync; from an older node, which says nothing, the phone asks by key. Read
// from the phone's real schema in an in-memory SQLite.

const sql = new DatabaseSync(':memory:');
// expo-sqlite ignores a bound value with no `?` to go to (some reads in db.ts bind more than they use); node:sqlite throws.
const params = (q: string, p: unknown) => ((p === undefined ? [] : Array.isArray(p) ? p : [p]) as any[]).slice(0, (q.match(/\?/g) ?? []).length);
const adapter = {
    runAsync: vi.fn(async (q: string, p?: unknown) => {
        const r = sql.prepare(q).run(...params(q, p));
        return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    }),
    execAsync: vi.fn(async (q: string) => { sql.exec(q); }),
    getAllAsync: vi.fn(async (q: string, p?: unknown) => sql.prepare(q).all(...params(q, p))),
    getFirstAsync: vi.fn(async (q: string, p?: unknown) => sql.prepare(q).get(...params(q, p)) ?? null),
    closeAsync: vi.fn(async () => {}),
    withTransactionAsync: vi.fn(async (cb: () => Promise<void>) => { await cb(); }),
};

const NODE = 'https://riverside.example';
const ME = 'e'.repeat(64);
const ANA = 'b'.repeat(64);
const store = new Map<string, string>();
const emitted: string[] = [];
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn(async () => adapter) }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => store.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { store.set(k, String(v)); }),
        removeItem: vi.fn(async (k: string) => { store.delete(k); }),
        getAllKeys: vi.fn(async () => [...store.keys()]),
        multiRemove: vi.fn(async (ks: string[]) => { for (const k of ks) store.delete(k); }),
    },
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'test-uuid', getRandomBytes: () => new Uint8Array(16) }));
vi.mock('expo-file-system/legacy', () => ({
    cacheDirectory: '/tmp/cache/',
    getInfoAsync: vi.fn().mockResolvedValue({ exists: false }),
    makeDirectoryAsync: vi.fn().mockResolvedValue(undefined),
    writeAsStringAsync: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('expo-constants', () => ({ default: { expoConfig: undefined } }));
vi.mock('../identity', () => ({ loadIdentity: vi.fn(async () => ({ publicKey: 'e'.repeat(64), privateKey: 'aa', callsign: 'Me' })) }));
vi.mock('../nodes', () => ({
    getDatabaseFilenameForNode: vi.fn((url: string | null) => (url ? `beanpool_${new URL(url).hostname}.db` : 'beanpool_none.db')),
    addSavedNode: vi.fn(async () => {}),
}));
vi.mock('../canonical-profile', () => ({ getCanonicalProfile: vi.fn(async () => null), saveCanonicalProfile: vi.fn(async () => {}) }));

const realLoad = (Module as any)._load;
(Module as any)._load = function (request: string, ...rest: any[]) {
    if (request === 'react-native') return { DeviceEventEmitter: { emit: (name: string) => { emitted.push(name); } } };
    return realLoad.call(this, request, ...rest);
};
afterAll(() => { (Module as any)._load = realLoad; });

import { applyDelta, clearDB, getActionableDeals, getDb, getTransactions } from '../db';

const EGGS = '7d566ff8'.padEnd(64, 'a');
const MILL = '1c2d3e4f'.padEnd(64, 'b');
const row = (id: string, to: string, enterprise?: { name: string | null } | null) => ({
    id, from: ME, to, amount_c: 10, fee_c: 0, memo: '', timestamp: `2026-12-27T10:00:0${id.slice(-1)}.000Z`, ...(enterprise === undefined ? {} : { enterprise }),
});
/** The node: its rows, and its read of an enterprise by key (404 where it is none). */
const asked: string[] = [];
function node(rows: unknown[], byKey: Record<string, unknown> = {}) {
    asked.length = 0;
    globalThis.fetch = vi.fn(async (url: unknown) => {
        const path = new URL(String(url)).pathname;
        asked.push(path);
        if (path === '/api/ledger/transactions') return new Response(JSON.stringify(rows), { status: 200 });
        const key = /^\/api\/treasury\/(.+)$/.exec(path)?.[1];
        if (key && byKey[key] === 'down') return new Response('no', { status: 503 });
        if (key && byKey[key]) return new Response(JSON.stringify(byKey[key]), { status: 200 });
        return new Response(JSON.stringify({ error: 'Not a treasury' }), { status: 404 });
    }) as typeof fetch;
}
const behind = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 1)); };
const names = async () => {
    globalThis.fetch = vi.fn(async () => new Response('no', { status: 500 })) as typeof fetch;
    return Object.fromEntries((await getTransactions(ME)).map((r) => [r.id, [r.peer, r.enterprise]]));
};

describe("the phone's Ledger names an enterprise", () => {
    beforeEach(async () => {
        store.clear();
        store.set('beanpool_anchor_url', NODE);
        node([]);
        await getDb();
        for (const table of ['transactions', 'members', 'ledger_accounts']) sql.exec(`DELETE FROM ${table}`);
        emitted.length = 0;
    });

    it('a row already on the phone gains its name from an ordinary read, with no new row, and the screens are told once', async () => {
        sql.prepare("INSERT INTO transactions (id, from_pubkey, to_pubkey, amount_c, timestamp) VALUES ('t1', ?, ?, 10, '2026-12-27T10:00:01.000Z')").run(ME, EGGS);
        expect(await names()).toEqual({ t1: [null, null] });
        node([row('t1', EGGS, { name: 'Riverside Eggs' })]);
        await getTransactions(ME); await behind();
        expect(emitted).toEqual(['sync_data_updated']);
        await getTransactions(ME); await behind();
        expect(emitted).toHaveLength(1);
        expect(asked.filter((p) => p.startsWith('/api/treasury/'))).toEqual([]);
        expect(await names()).toEqual({ t1: ['Riverside Eggs', true] });
    });

    it('a sync brings the names too: an enterprise, one with no name, a member, someone no longer listed, and a new name', async () => {
        await applyDelta({
            members: [{ publicKey: ANA, callsign: 'Ana' }],
            transactions: [row('t1', EGGS, { name: 'Riverside Eggs' }), row('t2', MILL, { name: null }), row('t3', ANA, null), row('t4', 'c'.repeat(64), null), row('t5', 'escrow_x', null), row('t6', 'project_x', null)],
        });
        expect(await names()).toEqual({
            t1: ['Riverside Eggs', true], t2: [null, true], t3: ['Ana', false], t4: [null, false], t5: [null, null], t6: [null, null],
        });
        await applyDelta({ transactions: [row('t1', EGGS, { name: 'Riverside Farm' })] });
        expect((await names()).t1).toEqual(['Riverside Farm', true]);
        // Removed from the community since: the node gives no name, so the phone holds none either, as on the web.
        await applyDelta({ transactions: [row('t1', EGGS, { name: null })] });
        expect((await names()).t1).toEqual([null, true]);
    });

    it('an older node says nothing with the row: the phone asks by key, once, and only for accounts no list names', async () => {
        sql.prepare("INSERT INTO members (public_key, callsign) VALUES (?, 'Ana')").run(ANA);
        const old = [row('t1', EGGS), row('t2', MILL), row('t3', ANA), row('t4', 'c'.repeat(64)), row('t5', 'escrow_x'), row('t6', 'COMMONS_POOL')];
        node(old, { [EGGS]: { publicKey: EGGS, name: 'Riverside Eggs', status: 'completed' }, [MILL]: 'down' });
        await getTransactions(ME); await behind();
        expect(asked.filter((p) => p.startsWith('/api/treasury/')).sort()).toEqual([MILL, EGGS, 'c'.repeat(64)].map((k) => `/api/treasury/${k}`).sort());
        expect(await names()).toMatchObject({ t1: ['Riverside Eggs', true], t2: [null, null], t3: ['Ana', null], t4: [null, false] });
        // The one it couldn't read is asked again, and only that one.
        node(old, { [MILL]: { publicKey: MILL, name: 'Old Mill' } });
        await getTransactions(ME); await behind();
        expect(asked.filter((p) => p.startsWith('/api/treasury/'))).toEqual([`/api/treasury/${MILL}`]);
        expect((await names()).t2).toEqual(['Old Mill', true]);
    });

    it("the names are a copy of the node's: a re-sync drops them with the rows", async () => {
        await applyDelta({ transactions: [row('t1', EGGS, { name: 'Riverside Eggs' })] });
        await clearDB();
        expect(sql.prepare('SELECT COUNT(*) AS n FROM ledger_accounts').get()).toEqual({ n: 0 });
    });

    // Walk of 1.4.12 (B5): a held row and Chat's deal line for a deal with an enterprise named nobody.
    it.each(['a listing of theirs carries it', 'a payment to them brought it'])('names the enterprise on the other side of a deal, on the Ledger and in Chat, where %s', async (how) => {
        for (const table of ['posts', 'marketplace_transactions', 'conversations', 'conversation_participants']) sql.exec(`DELETE FROM ${table}`);
        sql.prepare("INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, amount_c, status, post_title) VALUES ('d1', 'p1', ?, ?, 10, 'pending', 'eggs')").run(ME, EGGS);
        sql.prepare("INSERT INTO transactions (id, from_pubkey, to_pubkey, amount_c, timestamp) VALUES ('h1', ?, 'escrow_d1', 10, '2026-12-27T10:00:01.000Z')").run(ME);
        sql.prepare("INSERT INTO conversations (id, type) VALUES ('c1', 'dm')").run();
        for (const key of [ME, EGGS]) sql.prepare("INSERT INTO conversation_participants (conversation_id, public_key) VALUES ('c1', ?)").run(key);
        const named = async () => [(await getTransactions(ME)).find((r) => r.id === 'h1')!.deal!.name, (await getActionableDeals(ME))[0]?.peerCallsign];
        globalThis.fetch = vi.fn(async () => new Response('no', { status: 500 })) as typeof fetch;
        expect(await named()).toEqual([null, null]);
        if (how.startsWith('a listing')) sql.prepare("INSERT INTO posts (id, type, category, title, description, author_pubkey, carried_callsign) VALUES ('p1', 'offer', 'food', 'eggs', 'eggs', ?, 'Riverside Eggs')").run(EGGS);
        else sql.prepare("INSERT INTO ledger_accounts (public_key, enterprise, name) VALUES (?, 1, 'Riverside Eggs')").run(EGGS);
        expect(await named()).toEqual(['Riverside Eggs', 'Riverside Eggs']);
    });
});
