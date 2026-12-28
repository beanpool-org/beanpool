import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Module from 'node:module';

// The chat list's preview of a deal's line in another language: the "Notice:" label before it is in the member's language,
// whether the line's words were matched back from English or drawn from the deal's data. A cancelled deal's line and a
// settled dispute's are drawn from their data (core dealChatLine, disputeRulingLine), so they reach the list already in
// the member's language, where chat-line-words.ts cannot know them by their English and left the label in English.
//
// On the phone's own SQLite (the real schema, node:sqlite), through getConversations and chatPreviewWords, as
// app/(tabs)/chats.tsx shows a row.

const h = vi.hoisted(() => ({ store: new Map<string, string>() }));

vi.mock('expo-sqlite', async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const sql = new DatabaseSync(':memory:');
    (globalThis as any).__noticeLabelPhoneSql = sql;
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
    return { openDatabaseAsync: vi.fn(async () => adapter) };
});
vi.mock('expo-file-system/legacy', () => ({
    cacheDirectory: 'file:///nowhere/',
    getInfoAsync: vi.fn(async () => ({ exists: false })),
    deleteAsync: vi.fn(async () => {}),
    makeDirectoryAsync: vi.fn(async () => {}),
    writeAsStringAsync: vi.fn(async () => {}),
    moveAsync: vi.fn(async () => {}),
}));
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
vi.mock('../identity', () => ({ loadIdentity: vi.fn(async () => null) }));
vi.mock('../nodes', () => ({ getDatabaseFilenameForNode: vi.fn(() => 'beanpool_riverside.db'), addSavedNode: vi.fn(async () => {}) }));
vi.mock('../canonical-profile', () => ({ getCanonicalProfile: vi.fn(async () => null), saveCanonicalProfile: vi.fn(async () => {}) }));

import { dealChatLine, pseudoLocalise, setLanguage } from '@beanpool/core';
import { getDb, getConversations } from '../db';
import { chatPreviewWords } from '../chat-line-words';

const sql = (globalThis as any).__noticeLabelPhoneSql as import('node:sqlite').DatabaseSync;

async function withScreens<T>(fn: () => Promise<T>): Promise<T> {
    const nodeLoad = (Module as any)._load;
    (Module as any)._load = function (request: string, ...rest: unknown[]) {
        return request === 'react-native' ? { DeviceEventEmitter: { emit: () => {} } } : nodeLoad.call(this, request, ...rest);
    };
    try {
        return await fn();
    } finally {
        (Module as any)._load = nodeLoad;
    }
}

const ME = 'b'.repeat(64);
const ANA = 'a'.repeat(64);

/** The node's line in a chat (apps/server engine/messaging.ts injectSystemMessage), and the list's row for the chat. */
async function listedPreview(systemType: string, meta: Record<string, unknown>, nodeWords = "the node's English copy", nonce = '00000') {
    sql.prepare('INSERT INTO conversations (id, type) VALUES (?, ?)').run('dm-ana', 'dm');
    const part = sql.prepare('INSERT INTO conversation_participants (conversation_id, public_key) VALUES (?, ?)');
    part.run('dm-ana', ANA);
    part.run('dm-ana', ME);
    // A plaintext line's words are stored base64, the node's system lines as they are.
    const words = nonce === '00000' ? nodeWords : Buffer.from(nodeWords, 'utf8').toString('base64');
    sql.prepare(`INSERT INTO messages (id, conversation_id, author_pubkey, ciphertext, nonce, type, system_type, metadata, timestamp)
                 VALUES ('s1', 'dm-ana', 'SYSTEM', ?, ?, 'system', ?, ?, '2026-12-01T10:00:00.000Z')`)
        .run(words, nonce, systemType, JSON.stringify(meta));
    const row = (await withScreens(() => getConversations(ME))).find((c: any) => c.id === 'dm-ana')!;
    return chatPreviewWords(row);
}

const inPseudo = (english: string, values: Record<string, string> = {}) =>
    pseudoLocalise(english).replace(/\{(\w+)\}/g, (_, k) => values[k] ?? `{${k}}`);

beforeEach(async () => {
    h.store.clear();
    h.store.set('beanpool_anchor_url', 'https://riverside.example');
    await getDb();
    for (const t of ['messages', 'conversation_participants', 'conversations', 'members']) sql.exec(`DELETE FROM ${t}`);
});
afterEach(() => setLanguage('en'));

/** Every deal line type, with a figure and free, to me and to someone else: the label before each is translated. */
const DEAL_LINES: Array<[string, string, Record<string, unknown>]> = [
    ['held in trust', 'ESCROW_FUNDED', { amount_c: 500 }],
    ['held in trust, free', 'ESCROW_FUNDED', { amount_c: 0 }],
    ['released to me', 'ESCROW_RELEASED', { amount_c: 500, sellerPubkey: ME }],
    ['released to them', 'ESCROW_RELEASED', { amount_c: 500, sellerPubkey: ANA }],
    ['released, free', 'ESCROW_RELEASED', { amount_c: 0 }],
    ['cancelled', 'ESCROW_CANCELLED', { amount_c: 500, buyerPubkey: ANA }],
    ['cancelled, my Beans back', 'ESCROW_CANCELLED', { amount_c: 500, buyerPubkey: ME }],
    ['cancelled, free', 'ESCROW_CANCELLED', { amount_c: 0, buyerPubkey: ANA }],
    ['dispute settled', 'ESCROW_DISPUTE_RESOLVED', { amount_c: 500, resolution: 'split', resolvedByName: 'Kofi', reason: 'half the work was done' }],
    ['dispute settled, free', 'ESCROW_DISPUTE_RESOLVED', { amount_c: 0, resolution: 'split' }],
];

describe('a deal line in the chat list, in another language: no English label before it', () => {
    for (const [what, type, meta] of DEAL_LINES) {
        it(what, async () => {
            setLanguage('xx');
            const shown = await listedPreview(type, meta);
            // The whole preview, label and line, is what core says in the member's language.
            expect(shown).toBe(inPseudo('Notice: {text}', { text: dealChatLine(type, meta, ME)! }));
            expect(shown).not.toContain('Notice:');
        });
    }

    it('in English it reads as it did', async () => {
        expect(await listedPreview('ESCROW_CANCELLED', { amount_c: 500, buyerPubkey: ME })).toBe(`Notice: ${dealChatLine('ESCROW_CANCELLED', { amount_c: 500, buyerPubkey: ME }, ME)}`);
    });

    it("the node's own words it has no translation for keep their label as written", async () => {
        setLanguage('xx');
        expect(await listedPreview('SOMETHING_NEW', {}, 'The bridge closes on Friday.')).toBe('Notice: The bridge closes on Friday.');
    });
});
