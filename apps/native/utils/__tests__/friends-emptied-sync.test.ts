import { describe, it, expect, vi, beforeEach } from 'vitest';
import Module from 'node:module';
import { DatabaseSync } from 'node:sqlite';

// A sync that empties the friends list tells the screens (#3449's deciding review, follow-up 2512). The community's list
// (GET /api/friends/<me>) is the truth, and the sync drops every friend it lacks; but it told the screens to reload only
// for a NON-empty list (services/pillar-sync.ts `gatedDelta.friends?.length > 0`), so when the last friend went the rows
// were dropped and an open Friends tab kept showing them until the member left it. The list reaches the gated delta only
// when it changed (the stringify gate), so an empty one there is a change: told once, and not again while it stays empty.
// What the Friends tab reads on that event (app/(tabs)/people.tsx loadFriends) is getFriendsLocal: empty.
//
// performSync runs against a stubbed community, writing the phone's real schema in an in-memory SQLite, as
// marketplace-transactions-304.test.ts does. Nothing here contacts a node.

const sql = new DatabaseSync(':memory:');
const params = (p: unknown) => (p === undefined ? [] : Array.isArray(p) ? p : [p]) as any[];
const adapter = {
    runAsync: vi.fn(async (q: string, p?: unknown) => {
        const r = sql.prepare(q).run(...params(p));
        return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    }),
    execAsync: vi.fn(async (q: string) => { sql.exec(q); }),
    getAllAsync: vi.fn(async (q: string, p?: unknown) => sql.prepare(q).all(...params(p))),
    getFirstAsync: vi.fn(async (q: string, p?: unknown) => sql.prepare(q).get(...params(p)) ?? null),
    closeAsync: vi.fn(async () => {}),
    withTransactionAsync: vi.fn(async (cb: () => Promise<void>) => { await cb(); }),
};

const ANCHOR = 'https://riverside.example';
const ME = 'me'.padEnd(64, '0');
const BO = 'b'.repeat(64);
const CY = 'c'.repeat(64);
const store = new Map<string, string>();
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
vi.mock('../identity', () => ({ loadIdentity: vi.fn(async () => ({ publicKey: 'me'.padEnd(64, '0'), privateKey: 'aa', callsign: 'Me' })) }));
vi.mock('../nodes', () => ({
    getDatabaseFilenameForNode: vi.fn((url: string | null) => (url ? `beanpool_${new URL(url).hostname}.db` : 'beanpool_none.db')),
    addSavedNode: vi.fn(async () => {}),
}));
vi.mock('../canonical-profile', () => ({ getCanonicalProfile: vi.fn(async () => null), saveCanonicalProfile: vi.fn(async () => {}) }));
vi.mock('../crypto', async (orig) => ({
    ...(await orig<any>()),
    buildSignedHeaders: vi.fn(async (method: string, url: string) => ({ 'X-Signed': `${method} ${url}` })),
}));

import { getDb, getFriendsLocal } from '../db';
import { performSync, resetSyncFingerprints } from '../../services/pillar-sync';

/** The community: its friends list for ME. */
const node = { friends: [] as string[] };
/** How many times the friends list was read. */
let friendReads = 0;

function answer(status: number, body: string) {
    return {
        ok: status >= 200 && status < 300, status,
        headers: { get: () => null },
        text: async () => body, json: async () => JSON.parse(body),
    };
}

const fetchMock = vi.fn(async (url: string) => {
    const path = new URL(String(url)).pathname;
    if (path === `/api/friends/${ME}`) {
        friendReads++;
        return answer(200, JSON.stringify(node.friends.map(k => ({ publicKey: k, callsign: k.slice(0, 2), addedAt: '2026-12-01T00:00:00.000Z' }))));
    }
    if (path.startsWith('/api/marketplace/posts')) return answer(200, '[]');
    return answer(404, '');
});

/** One sync cycle, with what the screens were told. */
async function cycle(): Promise<string[]> {
    // pillar-sync tells the screens through `require('react-native')`, which does not load under node: it is stood in
    // for during the cycle, so the test sees what the screens are told.
    const told: string[] = [];
    const nodeLoad = (Module as any)._load;
    (Module as any)._load = function (request: string, ...rest: unknown[]) {
        return request === 'react-native' ? { DeviceEventEmitter: { emit: (e: string) => { told.push(e); } } } : nodeLoad.call(this, request, ...rest);
    };
    try {
        expect((await performSync()).success).toBe(true);
    } finally {
        (Module as any)._load = nodeLoad;
    }
    return told;
}

const updates = (told: string[]) => told.filter(e => e === 'sync_data_updated').length;
const shown = async () => (await getFriendsLocal(ME)).map((f: any) => f.publicKey);

beforeEach(async () => {
    store.clear();
    store.set('beanpool_anchor_url', ANCHOR);
    // A local community, as the phone knows it (utils/node-profile.ts): with no copy, a sync asks the node first.
    store.set('beanpool_node_profiles', JSON.stringify({ [ANCHOR]: { profile: 'local', features: {}, checkedAt: new Date().toISOString() } }));
    resetSyncFingerprints();
    node.friends = [];
    friendReads = 0;
    (globalThis as any).fetch = fetchMock;
    await getDb();
    for (const t of ['posts', 'members', 'friends', 'friend_adds_unsent']) sql.exec(`DELETE FROM ${t}`);
    // The Friends tab lists a friend with a card here (getFriendsLocal joins members).
    for (const [k, name] of [[BO, 'Bo'], [CY, 'Cy']]) sql.prepare('INSERT INTO members (public_key, callsign) VALUES (?, ?)').run(k, name);
});

describe('the friends list a sync reads tells the screens whenever it changed, the empty list too', () => {
    it('the last friend gone: the rows go, the screens are told, and the list the tab reads is empty', async () => {
        node.friends = [BO, CY];
        const first = await cycle();
        expect(friendReads).toBe(1);
        expect(await shown()).toEqual(expect.arrayContaining([BO, CY]));
        expect(updates(first)).toBe(1);

        // One removed elsewhere: told, as before.
        node.friends = [CY];
        const fewer = await cycle();
        expect(await shown()).toEqual([CY]);
        expect(updates(fewer)).toBe(1);

        // The last one removed elsewhere: the list is empty, and that is a change too (before: nothing told, so an open
        // Friends tab still showed Cy).
        node.friends = [];
        const emptied = await cycle();
        expect(friendReads).toBe(3);
        expect(sql.prepare('SELECT COUNT(*) AS n FROM friends').get()).toEqual({ n: 0 });
        expect(updates(emptied)).toBe(1);
        expect(await shown()).toEqual([]);

        // Still empty: no change, nothing told.
        const quiet = await cycle();
        expect(friendReads).toBe(4);
        expect(updates(quiet)).toBe(0);
        expect(await shown()).toEqual([]);
    });

    it('a list that is the same as last time tells nothing, whether it holds friends or none', async () => {
        node.friends = [BO];
        expect(updates(await cycle())).toBe(1);
        expect(updates(await cycle())).toBe(0);
        node.friends = [];
        expect(updates(await cycle())).toBe(1);
        expect(updates(await cycle())).toBe(0);
        node.friends = [BO];
        expect(updates(await cycle())).toBe(1);
        expect(await shown()).toEqual([BO]);
    });
});
