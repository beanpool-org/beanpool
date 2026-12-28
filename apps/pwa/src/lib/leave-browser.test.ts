/**
 * What leaves this browser is the account's and the community's the member was shown, never what another tab has put there
 * since (review of #3520, two notes): Settings' Sign out over an account another tab signed in, and a delete's yes that lands
 * once another tab has pointed the web app at a third community. The real key store, stores and address; only the requests are
 * stand-ins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryIndexedDB, MemoryIDBKeyRange } from './memory-indexeddb';

const sent = vi.hoisted(() => ({ list: [] as string[], onSend: null as null | (() => Promise<void>) }));
vi.mock('./api', async (original) => {
    const note = async (method: string, origin: string) => { sent.list.push(`${method} ${origin}`); await sent.onSend?.(); };
    return {
        ...(await original<typeof import('./api')>()),
        sendSignedAt: vi.fn(note),
        signedFetchAt: vi.fn(async (method: string, origin: string) => { await note(method, origin); return new Response('{}', { status: 200 }); }),
        signedMailFetch: vi.fn(async () => new Response('{}', { status: 200 })),
    };
});
import { resetAccountEpochForTest } from './account-epoch';
import { setNodeApiUrl } from './api';
import { resetHomeCacheForTest } from './home-cache';
import { generateIdentity, importIdentity, loadIdentity, wipeIdentity, type BeanPoolIdentity } from './identity';
import { leaveAfterDelete, signOutHere } from './leave-browser';
import { clearOutsideChats, outsideChatStore } from './outside-chat-store';
import { readToolRecord, resetToolStoreForTest, writeToolRecord } from '../tools/store';

const HILLTOP = 'https://hilltop.example', LAKESIDE = 'https://lakeside.example';
let ana: BeanPoolIdentity, ben: BeanPoolIdentity;
let unsubscribe: ReturnType<typeof vi.fn>;

const pinAt = (origin: string, who: BeanPoolIdentity) => ({ origin, publicKey: who.publicKey, subId: 'e'.repeat(64), pushKey: 'd'.repeat(64), vapidKey: 'v' });
const pins = () => (JSON.parse(localStorage.getItem('beanpool_web_push') ?? '[]') as Array<{ origin: string }>).map((p) => p.origin);
/** Another tab signs Ana out and Ben in. */
const benSignsIn = async () => { await wipeIdentity(); await importIdentity(ben); localStorage.setItem('beanpool_composer_draft', "Ben's"); };

beforeEach(async () => {
    localStorage.clear();
    sent.list = [];
    sent.onSend = null;
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    vi.stubGlobal('IDBKeyRange', MemoryIDBKeyRange);
    resetAccountEpochForTest(); resetHomeCacheForTest(); resetToolStoreForTest(); await clearOutsideChats();
    [ana, ben] = [await generateIdentity('Ana'), await generateIdentity('Ben')];
    await importIdentity(ana);
    unsubscribe = vi.fn(async () => true);
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => ({ unsubscribe }) } }), getRegistrations: async () => [] } });
});
afterEach(() => { vi.unstubAllGlobals(); delete (navigator as { serviceWorker?: unknown }).serviceWorker; });

describe("Settings' Sign out", () => {
    it('still this account: its key and everything kept go', async () => {
        localStorage.setItem('beanpool_composer_draft', "Ana's");
        expect(await signOutHere(ana)).toBe('same');
        expect(await loadIdentity()).toBeNull();
        expect(localStorage.getItem('beanpool_composer_draft')).toBeNull();
    });

    it.each(['before the press', 'while the community is being told'] as const)('another tab has signed another account in, %s: that one keeps its key, what it kept and its notifications', async (when) => {
        localStorage.setItem('beanpool_web_push', JSON.stringify([pinAt(window.location.origin, ana), pinAt(LAKESIDE, ben)]));
        if (when === 'before the press') await benSignsIn(); else sent.onSend = async () => { sent.onSend = null; await benSignsIn(); };
        expect(await signOutHere(ana)).toBe('another');
        expect((await loadIdentity())?.publicKey).toBe(ben.publicKey);
        expect(localStorage.getItem('beanpool_composer_draft')).toBe("Ben's");
        expect(pins()).toContain(LAKESIDE);
        expect(unsubscribe).not.toHaveBeenCalled();
        if (when === 'before the press') expect(sent.list).toEqual([]);
    });

    it('another tab has signed it out already, and is part way through a join: nothing of that goes', async () => {
        await wipeIdentity();
        localStorage.setItem('beanpool_composer_draft', 'A new start');
        expect(await signOutHere(ana)).toBe('none');
        expect(localStorage.getItem('beanpool_composer_draft')).toBe('A new start');
        expect(sent.list).toEqual([]);
    });
});

describe('a delete at the community the web app was pointed at, its yes landing late', () => {
    const plan = { kind: 'this-one', here: HILLTOP, keeps: { url: window.location.origin, membership: 'member' } } as const;
    const note = (body: string) => ({ body, updatedAt: '2026-12-29T00:00:00Z', syncedAt: null });
    /** Ana's chats with people elsewhere, a tool's document and notifications, at both communities. */
    async function keptAtBoth() {
        for (const node of [HILLTOP, LAKESIDE]) {
            setNodeApiUrl(node);
            await outsideChatStore(node).setMeta(ana.publicKey, 'device', 'a'.repeat(32));
            await writeToolRecord('ana', 'notes', note(node));
        }
        localStorage.setItem('beanpool_web_push', JSON.stringify([pinAt(HILLTOP, ana), pinAt(LAKESIDE, ana)]));
    }
    const keptAt = async (node: string) => {
        const address = localStorage.getItem('bp_node_url');
        setNodeApiUrl(node);
        const found = [await outsideChatStore(node).getMeta(ana.publicKey, 'device'), await readToolRecord('ana', 'notes'), pins().includes(node)].map(Boolean);
        setNodeApiUrl(address);
        return found;
    };

    it.each([['still there', HILLTOP, null], ['moved to a third community by another tab', LAKESIDE, LAKESIDE]] as const)('the web app %s: only what was kept for the community that deleted it goes', async (_where, now, after) => {
        await keptAtBoth();
        setNodeApiUrl(now);
        expect(await leaveAfterDelete(ana, plan)).toBe('same');
        expect(localStorage.getItem('bp_node_url')).toBe(after);
        expect(await keptAt(HILLTOP), 'chats, tool documents, notifications there').toEqual([false, false, false]);
        expect(await keptAt(LAKESIDE), 'and at the third').toEqual([true, true, true]);
        expect(sent.list).toEqual([`DELETE ${HILLTOP}`]);
        expect(unsubscribe).toHaveBeenCalledTimes(now === HILLTOP ? 1 : 0);
        expect((await loadIdentity())?.publicKey, 'the key stays').toBe(ana.publicKey);
    });
});
