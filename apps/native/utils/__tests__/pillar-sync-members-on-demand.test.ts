import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import Module from 'node:module';
import { DatabaseSync } from 'node:sqlite';

// Members on demand on the phone (DESIGN-global-members-by-area §2.2, #1792, slice M2). On a community whose profile says
// `features.membersOnDemand` (the worldwide one), performSync never reads /api/members whole and never asks for everyone
// who changed: after the cycle lands it asks for the referenced cards it lacks by key, at most 3 batches of 100 a cycle,
// re-checks the 100 held cards fetched longest ago with their oldest stamp, and leaves every card where it was when a
// read is refused. A community that doesn't say gets exactly the requests it got before. performSync runs against a
// fake node, writing the phone's real schema in an in-memory SQLite, with AsyncStorage kept in a map across cycles.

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

const A_URL = 'https://a.beanpool.org';
const OWN = 'e'.repeat(64);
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
vi.mock('../identity', () => ({ loadIdentity: vi.fn(async () => ({ publicKey: 'e'.repeat(64), privateKey: 'aa', callsign: 'Me' })) }));
vi.mock('../nodes', () => ({
    getDatabaseFilenameForNode: vi.fn((url: string | null) => (url ? `beanpool_${new URL(url).hostname}.db` : 'beanpool_none.db')),
    addSavedNode: vi.fn(async () => {}),
    // What an info answer says of the node's request format (node-profile.ts fetchNodeProfile).
}));
vi.mock('../canonical-profile', () => ({ getCanonicalProfile: vi.fn(async () => null), saveCanonicalProfile: vi.fn(async () => {}) }));

const realLoad = (Module as any)._load;
(Module as any)._load = function (request: string, ...rest: any[]) {
    if (request === 'react-native') return { DeviceEventEmitter: { emit: () => {} } };
    return realLoad.call(this, request, ...rest);
};
afterAll(() => { (Module as any)._load = realLoad; });

import { applyDelta, getDb, getPosts, getMyPosts, getPost, getMemberRatings, syncMessages } from '../db';
import { PROFILE_UNREAD, ownCardChanged, performSync, resetSyncFingerprints } from '../../services/pillar-sync';
import { fetchNodeProfile } from '../node-profile';

const DB = 'beanpool_a.beanpool.org.db';
const KEY = (id: string) => `pillar_sync_${DB}_${id}`;
const hexKey = (n: number) => n.toString(16).padStart(64, '0');
const FACE = (pk: string) => `/api/avatar/${pk}?v=1`;

// The node's directory: every member as the directory row shape (§2.1), with when their card last changed.
interface Card { publicKey: string; callsign: string; avatarUrl: string | null; profileUpdatedAt: string }
const node = {
    cards: new Map<string, Card>(),
    keysReads: 'ok' as 'ok' | 'busy',
    // A node where anyone can join in a minute (features.openMembership, the global node): every whole form of the
    // directory is refused, as the server refuses it (routes/community.ts refusedWholeDirectory).
    openMembership: false,
    // What `GET /api/community/info` answers: a local community, the worldwide one (members on demand, where anyone can
    // join), or nothing (the node busy or the network gone: 503). And the two switches apart (they are set one by one,
    // apps/server config/node-profile.ts): members on demand alone, and anyone can join alone (review of #1999, NB2, NB3).
    info: 'local' as 'local' | 'global' | 'down' | 'onDemandOnly' | 'openOnly',
    requests: [] as string[],
};
function answer(status: number, body: string) {
    return {
        ok: status >= 200 && status < 300, status,
        headers: { get: () => null },
        text: async () => body, json: async () => JSON.parse(body),
    };
}
function listing(id: string, author: string) {
    return {
        id, type: 'offer', category: 'food', title: `Listing ${id}`, description: '', price_c: 500, priceType: 'fixed',
        authorPublicKey: author, authorCallsign: 'Carried', authorAvatarUrl: FACE(author),
        createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z',
        active: true, status: 'active', audienceScope: 'public', photos: [],
    };
}
const AUTHOR = hexKey(0xa0a0);
const fetchMock = vi.fn(async (url: string) => {
    node.requests.push(url);
    const u = new URL(url);
    if (u.pathname === '/api/community/info') {
        if (node.info === 'down') return answer(503, '{}');
        return answer(200, JSON.stringify(node.info === 'global'
            ? { profile: 'global', features: { membersOnDemand: true, openMembership: true } }
            : node.info === 'onDemandOnly' ? { profile: 'local', features: { membersOnDemand: true } }
            : node.info === 'openOnly' ? { profile: 'global', features: { openMembership: true } }
            : { profile: 'local', features: {} }));
    }
    if (u.pathname === '/api/marketplace/posts') return answer(200, JSON.stringify([listing('L1', AUTHOR)]));
    if (u.pathname === '/api/members') {
        const keys = u.searchParams.get('keys');
        if (keys !== null) {
            if (node.keysReads === 'busy') return answer(503, JSON.stringify({ code: 'heavy_read_busy' }));
            const asked = keys.split(',');
            if (asked.length > 100) return answer(400, '{}');
            const after = u.searchParams.get('updatedAfter');
            const rows = asked.map(k => node.cards.get(k)).filter((c): c is Card => !!c && (after === null || c.profileUpdatedAt > after));
            return answer(200, JSON.stringify(rows));
        }
        if (node.openMembership && u.searchParams.get('q') === null && u.searchParams.get('limit') === null) {
            return answer(403, JSON.stringify({ error: 'On this community people are found by name or by key, not listed whole', code: 'members_on_demand' }));
        }
        return answer(200, JSON.stringify([...node.cards.values()]));
    }
    if (u.pathname.startsWith('/api/messages/conversations/')) return answer(200, JSON.stringify({ conversations: [] }));
    return answer(404, '');
});

const membersRequests = () => node.requests.filter(r => new URL(r).pathname === '/api/members');
const keysOf = (r: string) => new URL(r).searchParams.get('keys')?.split(',') ?? [];
/** The reads of the directory in a whole form: everyone, or everyone who changed (no `keys=`). */
const wholeReads = () => membersRequests().filter(r => keysOf(r).length === 0);
const held = () => (sql.prepare('SELECT public_key FROM members').all() as any[]).map(r => r.public_key as string);
const cardStamp = (pk: string) => (sql.prepare('SELECT card_fetched_at FROM members WHERE public_key = ?').get(pk) as any)?.card_fetched_at ?? null;
function onDemandProfile(on: boolean | undefined) {
    const features = on === undefined ? {} : { membersOnDemand: on };
    store.set('beanpool_node_profiles', JSON.stringify({ [A_URL]: { profile: on ? 'global' : 'local', features, checkedAt: new Date().toISOString() } }));
}
/** Cards this phone already holds (a restore, or a node it used before the switch). */
const holdCards = (keys: string[]) => applyDelta({ members: keys.map(pk => node.cards.get(pk)!) }, DB);
function partners(n: number) {
    const keys: string[] = [];
    for (let i = 1; i <= n; i++) {
        const pk = hexKey(i);
        keys.push(pk);
        sql.prepare('INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, amount_c) VALUES (?, ?, ?, ?, ?)').run(`t${i}`, 'L1', OWN, pk, 100);
    }
    return keys;
}

beforeEach(async () => {
    store.clear();
    store.set('beanpool_anchor_url', A_URL);
    resetSyncFingerprints();
    (globalThis as any).fetch = fetchMock;
    await getDb();
    for (const t of ['posts', 'marketplace_transactions', 'conversations', 'conversation_participants', 'members', 'ratings', 'friends']) sql.exec(`DELETE FROM ${t}`);
    node.cards.clear();
    node.keysReads = 'ok';
    node.openMembership = false;
    node.info = 'local';
    node.requests = [];
    node.cards.set(OWN, { publicKey: OWN, callsign: 'Me', avatarUrl: null, profileUpdatedAt: '2026-09-01T00:00:00.000Z' });
    for (let i = 1; i <= 2000; i++) {
        const pk = hexKey(i);
        node.cards.set(pk, { publicKey: pk, callsign: `M${i}`, avatarUrl: FACE(pk), profileUpdatedAt: '2026-09-01T00:00:00.000Z' });
    }
});

describe('a community that says membersOnDemand', () => {
    it('never reads the directory whole nor asks for everyone who changed, over several cycles', async () => {
        onDemandProfile(true);
        partners(5);
        for (let i = 0; i < 3; i++) expect((await performSync()).success).toBe(true);
        const reads = membersRequests();
        expect(reads.length).toBeGreaterThan(0);
        for (const r of reads) expect(new URL(r).searchParams.get('keys'), r).not.toBeNull();
        // The own card and the five partners; no one else.
        expect(held().sort()).toEqual([OWN, ...[1, 2, 3, 4, 5].map(hexKey)].sort());
    });

    it('a restore with 350 partners: 3 batches of ≤ 100 the first cycle, the rest the next; then held ⊇ referenced ∪ own', async () => {
        onDemandProfile(true);
        const keys = partners(350);
        await performSync();
        const first = membersRequests();
        const firstMissing = first.filter(r => new URL(r).searchParams.get('updatedAfter') === null);
        expect(firstMissing.length).toBe(3);
        for (const r of firstMissing) expect(keysOf(r).length).toBeLessThanOrEqual(100);
        expect(held().length).toBe(300);
        node.requests = [];
        await performSync();
        const h = new Set(held());
        for (const k of [OWN, ...keys]) expect(h.has(k)).toBe(true);
        // The second cycle asked only for the 51 left (one batch), plus the one re-check.
        const second = membersRequests();
        expect(second.filter(r => new URL(r).searchParams.get('updatedAfter') === null).map(r => keysOf(r).length)).toEqual([51]);
    });

    it('a 503 heavy_read_busy keeps every held card and fetches the missing ones next cycle', async () => {
        onDemandProfile(true);
        const keys = partners(20);
        await performSync();
        expect(held().length).toBe(21);
        // New partners arrive; the node is busy for the next cycle.
        for (let i = 21; i <= 30; i++) sql.prepare('INSERT INTO conversation_participants (conversation_id, public_key) VALUES (?, ?)').run('c1', hexKey(i));
        node.keysReads = 'busy';
        await performSync();
        expect(held().length).toBe(21);
        for (const k of [OWN, ...keys]) expect(held()).toContain(k);
        node.keysReads = 'ok';
        await performSync();
        expect(held().length).toBe(31);
    });

    it('re-checks the held cards round robin: the re-check URL carries the batch\'s oldest stamp, and a changed card lands', async () => {
        onDemandProfile(true);
        partners(3);
        await performSync();
        const before = [OWN, hexKey(1), hexKey(2), hexKey(3)].map(cardStamp);
        expect(before).not.toContain(null);
        // The own card was fetched a moment before the partners: it is the oldest of the batch.
        sql.prepare('UPDATE members SET card_fetched_at = ? WHERE public_key = ?').run('2026-10-01T00:00:00.000Z', OWN);
        node.requests = [];
        node.cards.set(hexKey(2), { ...node.cards.get(hexKey(2))!, callsign: 'Renamed', profileUpdatedAt: new Date(Date.now() + 60_000).toISOString() });
        await performSync();
        const recheck = membersRequests().filter(r => new URL(r).searchParams.get('updatedAfter') !== null);
        expect(recheck.length).toBe(1);
        // The oldest stamp less the 5 minutes kept for a phone clock running ahead of the node's (NB2 below).
        expect(new URL(recheck[0]).searchParams.get('updatedAfter')).toBe('2026-09-30T23:55:00.000Z');
        expect(keysOf(recheck[0]).sort()).toEqual([OWN, hexKey(1), hexKey(2), hexKey(3)].sort());
        // Every card re-checked is stamped now.
        for (const k of [OWN, hexKey(1), hexKey(2), hexKey(3)]) expect(cardStamp(k) > '2026-10-01T00:00:00.000Z').toBe(true);
        expect((sql.prepare('SELECT callsign FROM members WHERE public_key = ?').get(hexKey(2)) as any).callsign).toBe('Renamed');
    });

    it('a directory copy from before the switch is pruned to the rule: referenced and own kept, at most 1,000', async () => {
        await applyDelta({ members: [...node.cards.values()] }, DB);
        expect(held().length).toBe(2001);
        onDemandProfile(true);
        const keys = partners(10);
        await performSync();
        const h = held();
        expect(h.length).toBeLessThanOrEqual(1000);
        for (const k of [OWN, ...keys]) expect(h).toContain(k);
    });

    it('a listing by an author it holds no card for shows the carried name and face', async () => {
        onDemandProfile(true);
        await performSync();
        expect(held()).not.toContain(AUTHOR);
        const posts = await getPosts();
        const row = posts.find((p: any) => p.id === 'L1') as any;
        expect(row.author_callsign).toBe('Carried');
        expect(row.author_avatar).toBe(FACE(AUTHOR));
    });
});

// The deciding review of #1859 (scratch/reviews/opus-1859.md): its measurements, kept as checks.
const cardOf = (pk: string) => sql.prepare('SELECT callsign, avatar_url, card_fetched_at FROM members WHERE public_key = ?').get(pk) as any;

describe('review of #1859: what the phone holds, and what a by-key answer may write', () => {
    it('B1: holding other members\' ratings (the market draws PostAuthorTrust on every card) references only its own', async () => {
        onDemandProfile(true);
        const authors = Array.from({ length: 120 }, (_, i) => hexKey(0x10000 + i));
        for (const a of authors) node.cards.set(a, { publicKey: a, callsign: `A${a.slice(-4)}`, avatarUrl: null, profileUpdatedAt: '2026-09-01T00:00:00.000Z' });
        (globalThis as any).fetch = vi.fn(async (url: string) => {
            const u = new URL(url);
            const m = u.pathname.match(/^\/api\/ratings\/([0-9a-f]{64})$/);
            if (m) {
                const idx = authors.indexOf(m[1]);
                const ratings = idx < 0 ? [] : Array.from({ length: 10 }, (_, j) => ({ id: `r-${idx}-${j}`, targetPubkey: m[1], raterPubkey: hexKey(1 + ((idx * 10 + j) % 2000)), stars: 5, role: 'provider', createdAt: '2026-09-01T00:00:00.000Z' }));
                return answer(200, JSON.stringify({ ratings }));
            }
            return fetchMock(url);
        });
        // What the market feed does for every card it draws (components/PostAuthorTrust.tsx), as a listing or profile open does.
        for (const a of authors) await getMemberRatings(a);
        expect((sql.prepare('SELECT COUNT(*) AS n FROM ratings').get() as any).n).toBe(1200);
        // The member's own: one who rated them and one they rated.
        sql.prepare('INSERT INTO ratings (id, target_pubkey, rater_pubkey, role, stars) VALUES (?, ?, ?, ?, ?)').run('own-in', OWN, hexKey(7), 'provider', 5);
        sql.prepare('INSERT INTO ratings (id, target_pubkey, rater_pubkey, role, stars) VALUES (?, ?, ?, ?, ?)').run('own-out', hexKey(8), OWN, 'receiver', 4);
        for (let c = 0; c < 3; c++) await performSync();
        expect(held().sort()).toEqual([OWN, hexKey(7), hexKey(8)].sort());
    });

    it('B2: a partner removes their photo: the re-check clears the held card, and so does opening their profile', async () => {
        onDemandProfile(true);
        partners(2);
        await performSync();
        expect(cardOf(hexKey(1)).avatar_url).toBe(FACE(hexKey(1)));
        node.cards.set(hexKey(1), { ...node.cards.get(hexKey(1))!, avatarUrl: null, profileUpdatedAt: new Date(Date.now() + 1000).toISOString() });
        await performSync();
        expect(cardOf(hexKey(1)).avatar_url).toBeNull();
        // The profile's fetch by key too: a held face put back, then the open clears it.
        sql.prepare('UPDATE members SET avatar_url = ? WHERE public_key = ?').run(FACE(hexKey(1)), hexKey(1));
        expect(await (await import('../members-lookup')).fetchCardByKey(hexKey(1))).toBe('fetched');
        expect(cardOf(hexKey(1)).avatar_url).toBeNull();
        // A by-key answer that names a photo still sets it; a partial members list (no by-key) still keeps what is held.
        await applyDelta({ members: [{ publicKey: hexKey(2), callsign: 'M2', avatarUrl: null }] }, DB);
        expect(cardOf(hexKey(2)).avatar_url).toBe(FACE(hexKey(2)));
    });

    it('B2: a listing author removes their photo: the carried face clears; a copy without the field keeps it', async () => {
        onDemandProfile(true);
        await performSync();
        const face = async () => ((await getPosts()) as any[]).find(p => p.id === 'L1').author_avatar;
        expect(await face()).toBe(FACE(AUTHOR));
        const serve = (row: Record<string, unknown>) => {
            (globalThis as any).fetch = vi.fn(async (url: string) => {
                const u = new URL(url);
                if (u.pathname === '/api/marketplace/posts') { node.requests.push(url); return answer(200, JSON.stringify([row])); }
                return fetchMock(url);
            });
        };
        // An older node: no authorAvatarUrl on the row. Says nothing about the face, so it stays.
        const { authorAvatarUrl: _face, ...older } = listing('L1', AUTHOR);
        serve({ ...older, updatedAt: new Date(Date.now() + 1000).toISOString() });
        await performSync();
        expect(await face()).toBe(FACE(AUTHOR));
        // The node says the author has no photo now.
        serve({ ...listing('L1', AUTHOR), authorAvatarUrl: null, updatedAt: new Date(Date.now() + 2000).toISOString() });
        await performSync();
        expect(await face()).toBeNull();
    });

    it('NB2: a phone clock 2 minutes fast still sees a rename made between cycles', async () => {
        onDemandProfile(true);
        partners(3);
        const real = Date.now();
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            vi.setSystemTime(real + 120_000);
            await performSync();
            expect(cardOf(hexKey(2)).callsign).toBe('M2');
            // The node renames partner 2 thirty seconds later, by its own clock.
            node.cards.set(hexKey(2), { ...node.cards.get(hexKey(2))!, callsign: 'Renamed', profileUpdatedAt: new Date(real + 30_000).toISOString() });
            vi.setSystemTime(real + 180_000); // the next cycle, a minute on
            await performSync();
            expect(cardOf(hexKey(2)).callsign).toBe('Renamed');
        } finally {
            vi.useRealTimers();
        }
    });

    it('NB4: a keys= answer with rows nobody asked for writes only the asked ones', async () => {
        onDemandProfile(true);
        partners(1);
        const STRANGER = hexKey(0x7777);
        (globalThis as any).fetch = vi.fn(async (url: string) => {
            const res: any = await fetchMock(url);
            const u = new URL(url);
            if (u.pathname === '/api/members' && u.searchParams.get('keys')) {
                const rows = await res.json();
                rows.push({ publicKey: STRANGER, callsign: 'Injected', avatarUrl: null, profileUpdatedAt: '2026-09-01T00:00:00.000Z' });
                return answer(200, JSON.stringify(rows));
            }
            return res;
        });
        await performSync();
        await performSync();
        expect(cardOf(STRANGER)).toBeUndefined();
        expect(held().sort()).toEqual([OWN, hexKey(1)].sort());
    });
});

// The confirmation review of #1859 (scratch/reviews/opus-1859-confirm1.md, NB-2): a held card is the author's face. On a
// community with membersOnDemand on and nearbyListings off, a listing is re-sent only when the listing itself changes,
// so the face it carried can be older than the held card; a held card with no photo must not fall back to it.
describe('NB-2: a held card is the author\'s face, even when it has none', () => {
    it('F3: a held partner removes their photo; their listing is never re-sent: the listing shows no face', async () => {
        onDemandProfile(true);
        partners(2);
        const P1 = hexKey(1);
        const LP = { ...listing('LP', P1), updatedAt: '2026-09-01T00:00:00.000Z' };
        (globalThis as any).fetch = vi.fn(async (url: string) => {
            const u = new URL(url);
            if (u.pathname === '/api/marketplace/posts') {
                node.requests.push(url);
                // The plain delta: the author's face as it is now, on a listing sent only when it changed after the cursor.
                const after = u.searchParams.get('updatedAfter');
                const row = { ...LP, authorAvatarUrl: node.cards.get(P1)!.avatarUrl };
                return answer(200, JSON.stringify(after === null || after < LP.updatedAt ? [row] : []));
            }
            return fetchMock(url);
        });
        const face = async () => ((await getPosts()) as any[]).find(p => p.id === 'LP')?.author_avatar;
        const real = Date.now();
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            vi.setSystemTime(real);
            await performSync();
            expect(await face()).toBe(FACE(P1));
            node.cards.set(P1, { ...node.cards.get(P1)!, avatarUrl: null, profileUpdatedAt: new Date(real + 60_000).toISOString() });
            for (let c = 1; c <= 6; c++) { vi.setSystemTime(real + c * 10 * 60_000); await performSync(); }
            expect(cardOf(P1).avatar_url).toBeNull();
            // The listing still carries the old face; it is not shown.
            expect((sql.prepare('SELECT carried_avatar FROM posts WHERE id = ?').get('LP') as any).carried_avatar).toBe(FACE(P1));
            expect(await face()).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    // The three reads that name a listing's author: the feed and map (getPosts), My Posts (getMyPosts), one listing (getPost).
    const P = hexKey(0xb0b0);
    const STRANGER = hexKey(0xc0c0);
    const OLD = FACE(P);
    function seed(card: { avatarUrl: string | null } | null) {
        if (card) sql.prepare('INSERT INTO members (public_key, callsign, avatar_url) VALUES (?, ?, ?)').run(P, 'Held', card.avatarUrl);
        for (const [id, author] of [['N1', P], ['N2', STRANGER]] as const) {
            sql.prepare('INSERT INTO posts (id, type, category, title, description, price_c, author_pubkey, status, active, audience_scope, created_at, updated_at, carried_callsign, carried_avatar) VALUES (?, ?, ?, ?, \'\', 500, ?, ?, 1, ?, ?, ?, ?, ?)')
                .run(id, 'offer', 'food', id, author, 'active', 'public', '2026-09-01T00:00:00.000Z', '2026-09-01T00:00:00.000Z', 'Carried', FACE(author));
        }
    }
    const reads = {
        getPosts: async (id: string) => ((await getPosts()) as any[]).find(p => p.id === id),
        getMyPosts: async (id: string) => ((await getMyPosts(id === 'N1' ? P : STRANGER)) as any[]).find(p => p.id === id),
        getPost: async (id: string) => (await getPost(id)) as any,
    };
    for (const [name, read] of Object.entries(reads)) {
        it(`${name}: a held card with no photo shows no face; a held face wins over the carried one; no card shows the carried face`, async () => {
            seed({ avatarUrl: null });
            const removed = await read('N1');
            expect(removed.author_callsign).toBe('Held');
            expect(removed.author_avatar).toBeNull();
            sql.prepare('UPDATE members SET avatar_url = ? WHERE public_key = ?').run('/api/avatar/new?v=2', P);
            expect((await read('N1')).author_avatar).toBe('/api/avatar/new?v=2');
            const unheld = await read('N2');
            expect(unheld.author_callsign).toBe('Carried');
            expect(unheld.author_avatar).toBe(FACE(STRANGER));
            sql.exec('DELETE FROM members');
            expect((await read('N1')).author_avatar).toBe(OLD);
        });
    }
});

describe('a community that does not say membersOnDemand', () => {
    it('gets exactly the requests it got before with a local profile or the switch off; with no copy, the profile first, then the same', async () => {
        const runs: string[][] = [];
        for (const profile of ['none', 'local', 'off'] as const) {
            store.clear();
            store.set('beanpool_anchor_url', A_URL);
            resetSyncFingerprints();
            for (const t of ['posts', 'members', 'marketplace_transactions']) sql.exec(`DELETE FROM ${t}`);
            if (profile === 'local') onDemandProfile(undefined);
            if (profile === 'off') onDemandProfile(false);
            partners(5);
            node.requests = [];
            await performSync();
            await performSync();
            runs.push(node.requests.map(r => r.replace(/updatedAfter=[^&]+/, 'updatedAfter=<cursor>')));
        }
        expect(runs[2]).toEqual(runs[1]);
        // No copy of the profile (a restore on a fresh install): the node is asked once, before anything is read, and then
        // every request is the same (REPORT-1792-first-sync-2026-10-16.md, result 3).
        expect(runs[0]).toEqual([`${A_URL}/api/community/info`, ...runs[1]]);
        // The whole directory first, then the members delta; never a keys read.
        const members = runs[1].filter(r => new URL(r).pathname === '/api/members');
        expect(members[0]).toBe(`${A_URL}/api/members`);
        expect(members.some(r => r.includes('keys='))).toBe(false);
        expect(held().length).toBe(2001);
    });
});

// The global node with `openMembership` (DESIGN-global-member-privacy-fable.md §3, §7 slice 1b): the whole directory, a
// delta of everyone and a point without a limit answer 403 members_on_demand. A phone that knows the profile never asks
// for one; a phone that doesn't yet (its first sync, before the node's info is cached) asks for the profile first. A copy
// from before the node's switch is refused once, and the phone reads by key from then on.
describe('a node that refuses the whole directory (openMembership)', () => {

    it('knowing the profile, neither sync (performSync, syncMessages) asks for a whole form, over several cycles', async () => {
        node.openMembership = true;
        onDemandProfile(true);
        partners(5);
        for (let i = 0; i < 3; i++) {
            expect((await performSync()).success).toBe(true);
            await syncMessages(OWN);
        }
        expect(membersRequests().length).toBeGreaterThan(0);
        expect(wholeReads()).toEqual([]);
        expect(held().sort()).toEqual([OWN, ...[1, 2, 3, 4, 5].map(hexKey)].sort());
    });

    const profileCopy = () => JSON.parse(store.get('beanpool_node_profiles') ?? '{}')[A_URL] ?? null;

    it('not knowing it yet (no copy of the profile): the sync asks the node first, and nothing asks for a whole form', async () => {
        node.openMembership = true;
        node.info = 'global';
        partners(3);
        // Cards this phone already holds (a restore, or a node it used before the switch).
        await holdCards([OWN, hexKey(1)]);
        expect((await performSync()).success).toBe(true);
        await syncMessages(OWN);
        const info = node.requests.findIndex(r => new URL(r).pathname === '/api/community/info');
        expect(info).toBeGreaterThanOrEqual(0);
        expect(info).toBeLessThan(node.requests.findIndex(r => new URL(r).pathname === '/api/marketplace/posts'));
        expect(wholeReads()).toEqual([]);
        // The held cards stay, and the partners' come by key.
        expect(held().sort()).toEqual([OWN, ...[1, 2, 3].map(hexKey)].sort());
        expect(node.requests.some(r => r.includes('/api/messages/conversations/'))).toBe(true);
    });

    it('a copy from before the switch: the refused whole read switches the phone to reads by key in that cycle, and none asks whole again', async () => {
        node.openMembership = true;
        node.info = 'global';
        // The copy says a local community: it was kept before the node's switch.
        onDemandProfile(undefined);
        partners(3);
        await holdCards([OWN, hexKey(1)]);
        expect((await performSync()).success).toBe(true);
        // One whole read, refused 403 members_on_demand; then the profile asked again, and the partners' cards by key.
        expect(wholeReads()).toHaveLength(1);
        expect(node.requests.filter(r => new URL(r).pathname === '/api/community/info')).toHaveLength(1);
        expect(held().sort()).toEqual([OWN, ...[1, 2, 3].map(hexKey)].sort());
        expect(profileCopy()?.features).toMatchObject({ membersOnDemand: true, openMembership: true });
        node.requests = [];
        for (let i = 0; i < 2; i++) {
            expect((await performSync()).success).toBe(true);
            await syncMessages(OWN);
        }
        expect(wholeReads()).toEqual([]);
    });

    it('the same, with the profile not answered again: the copy is marked members on demand, and none asks whole again', async () => {
        node.openMembership = true;
        onDemandProfile(undefined);
        node.info = 'down';
        partners(2);
        expect((await performSync()).success).toBe(true);
        expect(wholeReads()).toHaveLength(1);
        expect(profileCopy()?.features.membersOnDemand).toBe(true);
        expect(held().sort()).toEqual([OWN, hexKey(1), hexKey(2)].sort());
        node.requests = [];
        expect((await performSync()).success).toBe(true);
        await syncMessages(OWN);
        expect(wholeReads()).toEqual([]);
    });

    it('the chats\' members read refused the same way (syncMessages, before any sync): noted, and the next sync reads by key', async () => {
        node.openMembership = true;
        node.info = 'global';
        onDemandProfile(undefined);
        partners(2);
        await syncMessages(OWN);
        expect(wholeReads()).toHaveLength(1);
        expect(profileCopy()?.features.membersOnDemand).toBe(true);
        node.requests = [];
        expect((await performSync()).success).toBe(true);
        expect(wholeReads()).toEqual([]);
        expect(held().sort()).toEqual([OWN, hexKey(1), hexKey(2)].sort());
    });
});

// A phone with no copy of the profile whose node doesn't answer for it: never the old whole read on a node that may be by
// area or members on demand, and never a stop. The cycle ends having read nothing and says why; the next one asks again.
describe('no copy of the profile, and the node does not answer for it', () => {
    it('the cycle ends quietly with nothing read; once the node answers, the next cycle reads as its profile says', async () => {
        node.openMembership = true;
        node.info = 'down';
        partners(3);
        await holdCards([OWN]);
        // The member's own card, held with a change time the copy had not seen, reads their own bio and contact once
        // (db.ts refreshOwnProfileFromNode): that is the setup's, not the cycle's.
        node.requests = [];
        const first = await performSync();
        expect(first).toMatchObject({ success: false, aborted: false, errorMessage: PROFILE_UNREAD });
        expect(node.requests.map(r => new URL(r).pathname)).toEqual(['/api/community/info']);
        expect(store.has('beanpool_node_profiles')).toBe(false);
        expect(held()).toEqual([OWN]);
        node.info = 'global';
        node.requests = [];
        expect((await performSync()).success).toBe(true);
        expect(node.requests[0]).toBe(`${A_URL}/api/community/info`);
        expect(wholeReads()).toEqual([]);
        expect(held().sort()).toEqual([OWN, ...[1, 2, 3].map(hexKey)].sort());
    });

    it('without the phone\'s key (nothing reads by area or by key), the sync goes on as before and asks nothing more', async () => {
        const { loadIdentity } = await import('../identity');
        // No key on the sync's read, nor on its read again a moment later (pillar-sync.ts KEY_READ_AGAIN_MS).
        vi.mocked(loadIdentity).mockResolvedValueOnce(null as any).mockResolvedValueOnce(null as any);
        node.info = 'down';
        expect((await performSync()).success).toBe(true);
        expect(node.requests.some(r => new URL(r).pathname === '/api/community/info')).toBe(false);
        expect(node.requests.some(r => new URL(r).pathname === '/api/marketplace/posts')).toBe(true);
    });
});

// Review of #1999 (NB1–NB3): one rule. Members are read by key where the node says `membersOnDemand` or `openMembership`
// (it refuses every whole form there); nothing reads the directory whole without a copy of the profile; and a copy an
// hour old or more is asked again before a cycle reads anything, so a copy from before a switch can't read whole.
describe('review of #1999: members by key where the node says either switch, never whole without a current copy', () => {
    const profileCopy = () => JSON.parse(store.get('beanpool_node_profiles') ?? '{}')[A_URL] ?? null;
    const copyOf = (profile: 'local' | 'global', features: Record<string, unknown>, ageMs: number) =>
        store.set('beanpool_node_profiles', JSON.stringify({ [A_URL]: { profile, features, checkedAt: new Date(Date.now() - ageMs).toISOString() } }));
    const HOURS_2 = 2 * 60 * 60 * 1000;
    const paths = () => node.requests.map(r => new URL(r).pathname);

    it('NB3: anyone can join, members on demand not said: no whole read in any cycle, the tab strip asking for the profile at each start', async () => {
        node.openMembership = true;
        node.info = 'openOnly';
        partners(3);
        await holdCards([OWN, hexKey(1)]);
        for (let i = 0; i < 3; i++) {
            // The tab strip's read at every app start and community switch ((tabs)/_layout.tsx): the node's own answer,
            // which doesn't say membersOnDemand.
            expect((await fetchNodeProfile(A_URL))?.features).toEqual({ openMembership: true });
            expect((await performSync()).success).toBe(true);
            await syncMessages(OWN);
        }
        expect(wholeReads()).toEqual([]);
        expect(membersRequests().length).toBeGreaterThan(0);
        expect(held().sort()).toEqual([OWN, ...[1, 2, 3].map(hexKey)].sort());
    });

    it('NB2: no copy of the profile, members on demand without openMembership (the node answers a whole read): the chats\' read asks none, the sync asks the profile, then by key', async () => {
        node.info = 'onDemandOnly';
        partners(2);
        await syncMessages(OWN);
        expect(wholeReads()).toEqual([]);
        expect(held()).toEqual([]);
        expect(paths()).toContain(`/api/messages/conversations/${OWN}`);
        node.requests = [];
        expect((await performSync()).success).toBe(true);
        expect(paths()[0]).toBe('/api/community/info');
        await syncMessages(OWN);
        expect(wholeReads()).toEqual([]);
        expect(held().sort()).toEqual([OWN, hexKey(1), hexKey(2)].sort());
    });

    it('NB2: a local community with a copy: the chats\' read reads the directory whole, as before', async () => {
        onDemandProfile(undefined);
        await syncMessages(OWN);
        expect(wholeReads()).toEqual([`${A_URL}/api/members`]);
        expect(held().length).toBe(2001);
    });

    it('NB2: a local community with no copy: the chats\' read waits; the sync asks the profile, then reads the directory whole', async () => {
        await syncMessages(OWN);
        expect(wholeReads()).toEqual([]);
        expect(paths()).not.toContain('/api/community/info');
        node.requests = [];
        expect((await performSync()).success).toBe(true);
        expect(paths()[0]).toBe('/api/community/info');
        expect(wholeReads()[0]).toBe(`${A_URL}/api/members`);
        expect(held().length).toBe(2001);
    });

    it('NB1: a copy an hour old from before the switch is asked again first: by key, never whole, and the fresh copy kept', async () => {
        node.openMembership = true;
        node.info = 'global';
        copyOf('local', {}, HOURS_2);
        partners(2);
        await holdCards([OWN]);
        // The own card's first read of the member's bio and contact is the setup's (as above), not the cycle's.
        node.requests = [];
        expect((await performSync()).success).toBe(true);
        expect(paths()[0]).toBe('/api/community/info');
        expect(paths().filter(p => p === '/api/community/info')).toHaveLength(1);
        expect(wholeReads()).toEqual([]);
        expect(profileCopy()).toMatchObject({ profile: 'global', features: { membersOnDemand: true, openMembership: true } });
        expect(held().sort()).toEqual([OWN, hexKey(1), hexKey(2)].sort());
        // Now under an hour old: the next cycle asks nothing more of it.
        node.requests = [];
        expect((await performSync()).success).toBe(true);
        expect(paths()).not.toContain('/api/community/info');
    });

    it('NB1: a copy under an hour old is used as it is, asking nothing more (a local community: exactly the requests of before)', async () => {
        copyOf('local', {}, 59 * 60 * 1000);
        expect((await performSync()).success).toBe(true);
        expect(paths()).not.toContain('/api/community/info');
        expect(wholeReads()[0]).toBe(`${A_URL}/api/members`);
    });

    it('NB1: a copy an hour old that the node does not answer for is used, never a stop: a local community reads as before', async () => {
        node.info = 'down';
        copyOf('local', {}, HOURS_2);
        const result = await performSync();
        expect(result.success).toBe(true);
        expect(paths()[0]).toBe('/api/community/info');
        expect(wholeReads()[0]).toBe(`${A_URL}/api/members`);
        expect(paths()).toContain('/api/marketplace/posts');
        expect(held().length).toBe(2001);
    });
});

// Profile S1 (scratch/fable-design/DESIGN-per-community-profile-fable.md §2.5): the own card first. It is one of up to
// 1,000 held cards, and was re-checked only when its turn among the 100 fetched longest ago came round, so a photo changed
// on the web never reached this phone's header; on a restore it sorted behind 300 partners and came a cycle late.
describe('the own card, first, where members are read by key', () => {
    const B_URL = 'https://b.beanpool.org';
    const ownCard = () => cardOf(OWN);
    /** Who the first members read of the cycle asked for. */
    const firstAsked = () => keysOf(membersRequests()[0] ?? '');
    const ownAsked = () => membersRequests().some(r => keysOf(r).includes(OWN));
    /** Held long enough that the own card is the newest of 151: never among the 100 re-checked first. */
    async function holdingMany() {
        onDemandProfile(true);
        partners(150);
        await performSync();
        await performSync();
        sql.prepare('UPDATE members SET card_fetched_at = ? WHERE public_key = ?').run(new Date(Date.now() + 3_600_000).toISOString(), OWN);
        expect(held()).toHaveLength(151);
        node.requests = [];
    }

    it('a restore with 350 partners: the own card is in the first read, not a cycle later behind the others', async () => {
        onDemandProfile(true);
        partners(350);
        await performSync();
        expect(firstAsked()[0]).toBe(OWN);
        expect(held()).toContain(OWN);
        // Still at most 3 reads of at most 100 for the missing cards.
        const missing = membersRequests().filter(r => new URL(r).searchParams.get('updatedAfter') === null);
        expect(missing).toHaveLength(3);
        for (const r of missing) expect(keysOf(r).length).toBeLessThanOrEqual(100);
    });

    it('re-read after profile_updated from the node: the new photo lands on the next cycle, asked for first', async () => {
        await holdingMany();
        expect(ownCard().avatar_url).toBeNull();
        // A photo set on the web: the node's card has it.
        node.cards.set(OWN, { ...node.cards.get(OWN)!, avatarUrl: FACE(OWN), profileUpdatedAt: new Date(Date.now() + 60_000).toISOString() });
        // Without a word from the node, a cycle does not ask for it (the re-check takes the 100 fetched longest ago).
        await performSync();
        expect(ownAsked()).toBe(false);
        expect(ownCard().avatar_url).toBeNull();

        // The node says this member's card changed (ws-client hears `profile_updated` naming them).
        ownCardChanged();
        node.requests = [];
        await performSync();
        expect(firstAsked()[0]).toBe(OWN);
        expect(ownCard().avatar_url).toBe(FACE(OWN));
        // Once read, it is not asked for first again until something says it changed.
        node.requests = [];
        await performSync();
        expect(ownAsked()).toBe(false);
    });

    it('after a switch to another community that reads members by key, and back: asked for first on each', async () => {
        await holdingMany();
        await performSync();
        expect(ownAsked()).toBe(false);

        // The phone moves to B, which reads members by key too.
        const profiles = JSON.parse(store.get('beanpool_node_profiles')!);
        store.set('beanpool_node_profiles', JSON.stringify({ ...profiles, [B_URL]: profiles[A_URL] }));
        store.set('beanpool_anchor_url', B_URL);
        node.requests = [];
        await performSync();
        expect(firstAsked()[0]).toBe(OWN);

        store.set('beanpool_anchor_url', A_URL);
        node.requests = [];
        await performSync();
        expect(firstAsked()[0]).toBe(OWN);
    });

    it('a profile_updated with the read refused (503): asked for first again next cycle, nothing dropped', async () => {
        await holdingMany();
        ownCardChanged();
        node.keysReads = 'busy';
        await performSync();
        expect(firstAsked()[0]).toBe(OWN);
        expect(held()).toHaveLength(151);
        node.keysReads = 'ok';
        node.requests = [];
        await performSync();
        expect(firstAsked()[0]).toBe(OWN);
    });
});
