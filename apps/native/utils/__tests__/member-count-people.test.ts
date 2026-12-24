import { describe, it, expect, vi, afterAll, beforeEach } from 'vitest';
import Module from 'node:module';
import { DatabaseSync } from 'node:sqlite';

// One member count everywhere (sweep 23 Dec, A8): the phone's Database Health set "Cached Members 78" against "Node has 89"
// and read Out of Sync for good. The node now counts the people its directory lists (never the system account, a
// treasury, an escrow or a project wallet: apps/server countCommunity), and the phone's copy counts the same people. Each
// kind of row is added one at a time to a real SQLite copy; only a person moves the count.
const dbs = new Map<string, DatabaseSync>();
const params = (p: unknown) => (p === undefined ? [] : Array.isArray(p) ? p : [p]) as any[];
function adapterFor(name: string) {
    let sql = dbs.get(name);
    if (!sql) { sql = new DatabaseSync(':memory:'); dbs.set(name, sql); }
    const s = sql;
    return {
        runAsync: async (q: string, p?: unknown) => { const r = s.prepare(q).run(...params(p)); return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) }; },
        execAsync: async (q: string) => { s.exec(q); },
        getAllAsync: async (q: string, p?: unknown) => s.prepare(q).all(...params(p)),
        getFirstAsync: async (q: string, p?: unknown) => s.prepare(q).get(...params(p)) ?? null,
        closeAsync: async () => {},
        withTransactionAsync: async (cb: () => Promise<void>) => { await cb(); },
    };
}
const store = new Map<string, string>();
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn(async (name: string) => adapterFor(name)) }));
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
vi.mock('expo-file-system/legacy', () => ({ cacheDirectory: '/tmp/cache/', getInfoAsync: vi.fn().mockResolvedValue({ exists: false }), makeDirectoryAsync: vi.fn().mockResolvedValue(undefined), writeAsStringAsync: vi.fn().mockResolvedValue(undefined) }));
vi.mock('expo-constants', () => ({ default: { expoConfig: undefined } }));
vi.mock('../identity', () => ({ loadIdentity: vi.fn(async () => ({ publicKey: 'e'.repeat(64), privateKey: 'aa', callsign: 'Me' })) }));
vi.mock('../nodes', () => ({ getDatabaseFilenameForNode: vi.fn((url: string | null) => (url ? `beanpool_${new URL(url).hostname}.db` : 'beanpool_none.db')), addSavedNode: vi.fn(async () => {}) }));
vi.mock('../canonical-profile', () => ({ getCanonicalProfile: vi.fn(async () => null), saveCanonicalProfile: vi.fn(async () => {}) }));
const realLoad = (Module as any)._load;
(Module as any)._load = function (request: string, ...rest: any[]) {
    if (request === 'react-native') return { DeviceEventEmitter: { emit: () => {} } };
    return realLoad.call(this, request, ...rest);
};
afterAll(() => { (Module as any)._load = realLoad; });

import { getDatabaseStats, getDb } from '../db';

const COMMUNITY = 'https://riverside.example';

beforeEach(async () => {
    store.set('beanpool_anchor_url', COMMUNITY);
    await getDb();
});

describe('Database Health counts the people the node counts', () => {
    it('the system account, an escrow and a project wallet are held and not counted; each person is', async () => {
        const copy = dbs.get('beanpool_riverside.example.db')!;
        const add = (key: string) => copy.prepare('INSERT INTO members (public_key, callsign) VALUES (?, ?)').run(key, `Name ${key.slice(0, 8)}`);
        const cases: Array<[string, string, number]> = [
            ['the system account', 'SYSTEM', 0],
            ['an escrow wallet', 'escrow_0b6e2c1e-trade', 0],
            ['a project wallet', 'project_7f3a-garden', 0],
            ['a person', 'a'.repeat(64), 1],
            ['another person', 'b'.repeat(64), 1],
        ];
        let count = (await getDatabaseStats()).members;
        for (const [what, key, moves] of cases) {
            add(key);
            const now = (await getDatabaseStats()).members;
            expect(now - count, what).toBe(moves);
            count = now;
        }
        expect(count).toBe(2);
    });
});
