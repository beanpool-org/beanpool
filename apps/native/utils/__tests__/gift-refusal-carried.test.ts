import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import Module from 'node:module';
import { DatabaseSync } from 'node:sqlite';

// Credit someone gave a member, through the phone's own request code (DESIGN-credit-unlock-offer-fable.md §8, the FO3 row:
// "do `code` and `gift` survive? If not, carry them through; the sheet is drawn from the node's answer, never from the
// sentence"). Before FO3 the Post's refusal kept neither and a take-up's kept the code alone, so the screens could only say
// "Error". Real SQL against the phone's real schema, device modules stubbed at the boundary as in post-tags-cache.test.ts;
// the node is a fetch stub answering as apps/server does (engine/credit-unlock.ts).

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
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn(async () => adapter) }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => (k === 'beanpool_anchor_url' ? ANCHOR : k === 'bp_trust_sync_v3' ? 'true' : null)),
        setItem: vi.fn(async () => {}),
        removeItem: vi.fn(async () => {}),
        getAllKeys: vi.fn(async () => []),
        multiRemove: vi.fn(async () => {}),
    },
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'test-uuid', getRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('expo-file-system/legacy', () => ({
    cacheDirectory: '/tmp/cache/',
    getInfoAsync: vi.fn().mockResolvedValue({ exists: false }),
    makeDirectoryAsync: vi.fn().mockResolvedValue(undefined),
    writeAsStringAsync: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('expo-constants', () => ({ default: { expoConfig: undefined } }));
vi.mock('../identity', () => ({ loadIdentity: vi.fn(async () => ({ publicKey: 'me'.padEnd(64, '0'), privateKey: 'aa', callsign: 'Sam' })) }));
vi.mock('../nodes', () => ({
    getDatabaseFilenameForNode: vi.fn((url: string | null) => (url ? `beanpool_${new URL(url).hostname}.db` : 'beanpool_none.db')),
    addSavedNode: vi.fn(async () => {}),
}));
vi.mock('../canonical-profile', () => ({ getCanonicalProfile: vi.fn(async () => null), saveCanonicalProfile: vi.fn(async () => {}) }));
vi.mock('../crypto', async (orig) => ({
    ...(await orig<any>()),
    buildSignedHeaders: vi.fn(async (method: string, url: string) => ({ 'X-Signed': `${method} ${url}` })),
    signData: vi.fn(async (msg: Uint8Array) => msg),
}));

// The screens are told to reload, and the sync is asked for, through require(), which no vi.mock reaches: answered at
// node's loader, as in post-tags-cache.test.ts.
const realLoad = (Module as any)._load;
(Module as any)._load = function (request: string, ...rest: any[]) {
    if (request === 'react-native') return { DeviceEventEmitter: { emit: () => {} } };
    if (request === '../services/pillar-sync') return { requestSync: async () => {} };
    return realLoad.call(this, request, ...rest);
};
afterAll(() => { (Module as any)._load = realLoad; });

import { giftCard, giftSpendSheet, setLanguage } from '@beanpool/core';
import { acceptMarketplacePost, createPost, getDb } from '../db';

const ME = 'me'.padEnd(64, '0');
const MARTY = { pubkey: 'ab'.repeat(32), name: 'Marty' };
const GIFT = { held_c: 10_000, open: false, from: [MARTY], community: false };
const reply = (status: number, body: unknown) => ({
    ok: status < 400, status, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body),
});
const fetchMock = vi.fn();
const NEED = { id: 'need-1', type: 'need', category: 'general', title: 'A ladder for a day', description: 'Saturday', price_c: 500, author_pubkey: ME, created_at: '2026-12-05T01:00:00.000Z' };

beforeEach(async () => {
    setLanguage('en');
    fetchMock.mockReset().mockImplementation(async () => reply(404, {}));
    (globalThis as any).fetch = fetchMock;
    await getDb();
    sql.exec('DELETE FROM posts');
});

describe("the node's answer about credit someone gave them reaches the screen whole", () => {
    it('a Need the node refuses (the Need door) keeps its code and gift beside the sentence, so the form draws the gift\'s sheet', async () => {
        // engine/credit-unlock.ts assertNeedAllowed: the sentence alone (no code prefix), in the member's language.
        const said = "Your 100 Beans from Marty are waiting. Share one thing you could offer, and they're yours to use.";
        fetchMock.mockImplementation(async (url: string) => (url.endsWith('/api/marketplace/posts') ? reply(400, { error: said, code: 'GIFT_WAITING', gift: GIFT }) : reply(404, {})));
        const err = await createPost(NEED).then(() => null, (e) => e);
        expect(err).toBeInstanceOf(Error);
        expect(err).toMatchObject({ message: said, code: 'GIFT_WAITING', gift: GIFT });
        const sheet = giftSpendSheet(err, 'Riverside');
        expect(sheet).toMatchObject({ title: 'Your 100 Beans from Marty are waiting', post: 'Post my Offer', notNow: 'Not now' });
        // Nothing was kept in the phone's copy: the Need is still only in the form.
        expect(sql.prepare('SELECT COUNT(*) AS n FROM posts').get()).toEqual({ n: 0 });
    });

    it('with no gift (OFFER_FIRST) the code alone comes through, and the sheet is the line with Post my Offer', async () => {
        fetchMock.mockImplementation(async () => reply(400, { error: 'Share one thing you could offer first. Then ask for anything.', code: 'OFFER_FIRST' }));
        const err = await createPost(NEED).then(() => null, (e) => e);
        expect(err.code).toBe('OFFER_FIRST');
        expect(err).not.toHaveProperty('gift');
        expect(giftSpendSheet(err, 'Riverside')).toMatchObject({ title: null, line: 'Share one thing you could offer first. Then ask for anything.', post: 'Post my Offer' });
    });

    it('the Post that opens it hands back `giftOpened`, and the thank-you is drawn from it', async () => {
        const opened = { amount_c: 10_000, from: [MARTY], community: false };
        fetchMock.mockImplementation(async (url: string) => (url.endsWith('/api/marketplace/posts')
            ? reply(200, { success: true, post: { id: 'offer-1' }, giftOpened: opened }) : reply(404, {})));
        const made = await createPost({ ...NEED, id: 'offer-1', type: 'offer', title: 'A lift into town' });
        expect(made.giftOpened).toEqual(opened);
        expect(giftCard({ gift: null, opened: made.giftOpened, community: 'Riverside', me: 'Sam', beans: true })).toMatchObject({ kind: 'thanks', title: 'Thank you, Sam' });
        // An ordinary Post: nothing opened, no thank-you.
        fetchMock.mockImplementation(async (url: string) => (url.endsWith('/api/marketplace/posts') ? reply(200, { success: true, post: { id: 'offer-2' } }) : reply(404, {})));
        expect((await createPost({ ...NEED, id: 'offer-2', type: 'offer' })).giftOpened).toBeNull();
    });

    it('a take-up the node refuses for the waiting gift (a spending door, signed) keeps the code and the gift', async () => {
        const said = "GIFT_WAITING: Your 100 Beans from Marty are waiting. Share one thing you could offer, and they're yours to use.";
        fetchMock.mockImplementation(async (url: string) => (url.endsWith('/api/marketplace/posts/accept') ? reply(400, { error: said, code: 'GIFT_WAITING', gift: GIFT }) : reply(404, {})));
        const err = await acceptMarketplacePost('offer-9', ME, 1).then(() => null, (e) => e);
        expect(err).toMatchObject({ code: 'GIFT_WAITING', gift: GIFT, status: 400 });
        expect(giftSpendSheet(err, 'Riverside')?.title).toBe('Your 100 Beans from Marty are waiting');
    });
});
