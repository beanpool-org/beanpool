/**
 * The web app's Delete account follows the phone's rule (Marty, 2026-09-29; lib/delete-here.ts): the key leaves this
 * browser only when no other community it serves keeps it.
 *
 * The web app's copy of the key is kept per web address, so the only other community it can serve is the page's own
 * node, while Advanced → Sovereign Node Connection points the web app at another. Nothing here contacts a node: fetch is
 * a stub.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { busyWords, signedRequestBytes, signedRequestText } from '@beanpool/core';

// The probe signs with the browser's key: none here (no IndexedDB in the tests). The delete signs with the key it is given, and
// asks first whose account the store holds: Kim's (delete-run.account.test.tsx has every other).
vi.mock('./identity', async () => ({
    ...(await vi.importActual('./identity')), loadIdentity: vi.fn(async () => null), loadIdentityStrict: vi.fn(async () => ({ publicKey: 'a'.repeat(64) })),
}));
import {
    PURGE_TIMEOUT_MS, leaveThisCommunity, membershipAt, otherCommunityOfThisBrowser, planWebDelete, purgeHere, WEB_VAULT_COPY_LINE,
} from './delete-here';
import { loadIdentity, type BeanPoolIdentity } from './identity';
import { hearNodeVersionForTests, resetNodeVersionGateForTests } from './node-version-gate';

const KEY = 'a'.repeat(64);
const CASTLEMAINE = 'https://castlemaine.beanpool.org';
const KIM = { publicKey: KEY, privateKey: '05'.repeat(32), callsign: 'Kim' } as BeanPoolIdentity;

type Answer = 'member' | 'stranger' | 'recovering' | 'down' | 'refused' | 'not-json' | 'odd' | 'silent';

function pageNodeAnswers(answer: Answer, sent: RequestInit[] = []) {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        asked.push(url);
        sent.push(init ?? {});
        if (answer === 'down') throw new TypeError('Failed to fetch');
        if (answer === 'silent') {
            return new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
            });
        }
        if (answer === 'refused') return new Response('{}', { status: 503 });
        if (answer === 'not-json') return new Response('<html>Sign in to the Wi-Fi</html>', { status: 200 });
        if (answer === 'odd') return new Response('{}', { status: 200 });
        const body = answer === 'member' ? { isMember: true, callsign: 'Kim' }
            : answer === 'recovering' ? { isMember: false, isRecovering: true }
                : { isMember: false, callsign: null, isRecovering: false, recoveryStatus: null };
        return new Response(JSON.stringify(body), { status: 200 });
    }));
    return asked;
}

beforeEach(() => {
    localStorage.clear();
    resetNodeVersionGateForTests();
});
afterEach(() => {
    vi.unstubAllGlobals();
});

describe('the one other community this browser\'s key can serve', () => {
    it('none while the web app talks to the node that served the page', () => {
        expect(otherCommunityOfThisBrowser()).toBeNull();
        localStorage.setItem('bp_node_url', `${window.location.origin}/`);
        expect(otherCommunityOfThisBrowser()).toBeNull();
        localStorage.setItem('bp_node_url', 'not an address');
        expect(otherCommunityOfThisBrowser()).toBeNull();
    });

    it('the page\'s own node, while Sovereign Node Connection points the web app at another', () => {
        localStorage.setItem('bp_node_url', CASTLEMAINE);
        expect(otherCommunityOfThisBrowser()).toBe(window.location.origin);
    });
});

describe('the plan', () => {
    it('talking to the page\'s own node: the last community, and no node is asked', async () => {
        const asked = pageNodeAnswers('member');
        expect(await planWebDelete(KEY)).toEqual({ kind: 'last', here: window.location.origin });
        expect(asked).toEqual([]);
    });

    it('pointed at Castlemaine, and the page\'s own node says the key is a member there: the key stays', async () => {
        localStorage.setItem('bp_node_url', CASTLEMAINE);
        const asked = pageNodeAnswers('member');

        const plan = await planWebDelete(KEY);

        expect(plan).toEqual({ kind: 'this-one', here: CASTLEMAINE, keeps: { url: window.location.origin, membership: 'member' } });
        expect(asked).toEqual([`${window.location.origin}/api/community/membership/${KEY}`]);
    });

    it('the page\'s own node says the key is no member there: the last community', async () => {
        localStorage.setItem('bp_node_url', CASTLEMAINE);
        pageNodeAnswers('stranger');
        expect(await planWebDelete(KEY)).toEqual({ kind: 'last', here: CASTLEMAINE });
    });

    for (const answer of ['down', 'refused', 'not-json', 'odd', 'silent'] as const) {
        it(`the page's own node ${answer}: it counts as one the key is still in, so the key stays`, async () => {
            localStorage.setItem('bp_node_url', CASTLEMAINE);
            pageNodeAnswers(answer);

            const plan = await planWebDelete(KEY, 50);

            expect(plan).toEqual({ kind: 'this-one', here: CASTLEMAINE, keeps: { url: window.location.origin, membership: 'unreachable' } });
        });
    }

    it('the probe is signed by the key it asks about, for the host it asks: the only probe a community answers (F3)', async () => {
        const seed = '05'.repeat(32);
        const kim = {
            publicKey: bytesToHex(ed25519.getPublicKey(hexToBytes(seed))), privateKey: seed, callsign: 'Kim',
        } as BeanPoolIdentity;
        vi.mocked(loadIdentity).mockResolvedValue(kim);
        try {
            const sent: RequestInit[] = [];
            pageNodeAnswers('member', sent);
            expect(await membershipAt(window.location.origin, kim.publicKey)).toBe('member');
            const h = sent[0].headers as Record<string, string>;
            const host = window.location.hostname;
            expect(h['X-Public-Key']).toBe(kim.publicKey);
            expect(h['X-Signed-For']).toBe(host);
            const text = signedRequestText({
                host, method: 'GET', path: `/api/community/membership/${kim.publicKey}`, timestamp: h['X-Timestamp'], nonce: h['X-Nonce'], body: '',
            });
            const signature = Uint8Array.from(atob(h['X-Signature']), (c) => c.charCodeAt(0));
            expect(ed25519.verify(signature, signedRequestBytes(text), hexToBytes(kim.publicKey))).toBe(true);

            // A key this browser doesn't keep goes unsigned (and a community refuses it, which is no answer).
            await membershipAt(window.location.origin, KEY);
            expect(sent[1].headers).toEqual({ Accept: 'application/json' });
        } finally {
            vi.mocked(loadIdentity).mockResolvedValue(null);
        }
    });

    it('a recovering key is a member', async () => {
        pageNodeAnswers('recovering');
        expect(await membershipAt(window.location.origin, KEY)).toBe('member');
    });
});

describe('leaving the community the web app was pointed at', () => {
    it('goes back to the page\'s own node, and keeps every other setting', () => {
        localStorage.setItem('bp_node_url', CASTLEMAINE);
        localStorage.setItem('beanpool-theme-mode', 'dark');
        localStorage.setItem(`beanpool_seed_viewed_${KEY}`, 'true');

        leaveThisCommunity(CASTLEMAINE);

        expect(localStorage.getItem('bp_node_url')).toBeNull();
        expect(localStorage.getItem('beanpool-theme-mode')).toBe('dark');
        expect(localStorage.getItem(`beanpool_seed_viewed_${KEY}`)).toBe('true');
    });

    it('clears that community\'s tool documents from IndexedDB', async () => {
        const { memoryIndexedDB, MemoryIDBKeyRange } = await import('./memory-indexeddb');
        const mem = memoryIndexedDB();
        vi.stubGlobal('indexedDB', mem);
        vi.stubGlobal('IDBKeyRange', MemoryIDBKeyRange);
        const { resetToolStoreForTest, writeToolRecord, readToolRecord } = await import('../tools/store');
        resetToolStoreForTest();

        localStorage.setItem('bp_node_url', CASTLEMAINE);
        await writeToolRecord('ana', 'notes', { body: '{"v":1}', updatedAt: '2026-10-21T00:00:00Z', syncedAt: null });

        await leaveThisCommunity(CASTLEMAINE);

        localStorage.setItem('bp_node_url', CASTLEMAINE);
        expect(await readToolRecord('ana', 'notes')).toBeNull();
    });
});

describe('what the web app says', () => {
    it('at the last community: a copy the phone app put in the key vault stays, and the line says where to remove it', () => {
        expect(WEB_VAULT_COPY_LINE).toBe(
            "If the phone app put a copy of your key in BeanPool's key vault, when you linked a sign-in there, deleting here " +
            "doesn't remove it. Remove it in the phone app first: Settings → Your way back in → Where your account can be " +
            'brought back from → Remove.');
    });
});

/** Every answer the purge route, or what stands in front of it, can give; and what it means (the phone's table is the same). */
const json = (status: number, body: unknown) => () => new Response(JSON.stringify(body), { status });
const page = (status: number) => () => new Response('<html>Sign in to the Wi-Fi</html>', { status });
type Meaning = Awaited<ReturnType<typeof purgeHere>>;
const ANSWERS: [string, (signal?: AbortSignal | null) => Response | Promise<Response>, Meaning][] = [
    ['a yes', json(200, { ok: true, message: 'Account successfully purged from node.' }), { kind: 'deleted' }],
    ['a yes to a retry', json(200, { ok: true, message: 'Account is already pruned' }), { kind: 'deleted' }],
    ['a deal under way', json(400, { error: 'You have a deal under way.' }), { kind: 'refused', reason: 'You have a deal under way.' }],
    ['a payment between communities', json(400, { error: 'A payment between communities is still going through.' }), { kind: 'refused', reason: 'A payment between communities is still going through.' }],
    ['the only owner', json(400, { error: "You are this community's only owner." }), { kind: 'refused', reason: "You are this community's only owner." }],
    ['a signature refused', json(401, { error: 'Sign in again.' }), { kind: 'turned-away', reason: 'Sign in again.' }],
    // 4128110186: a captive portal or proxy answers 200 with its own page.
    ["a 200 that is a page, not JSON", page(200), { kind: 'unreadable' }],
    ['a 200 with nothing in it', json(200, {}), { kind: 'unreadable' }],
    ['a 200 that says not ok', json(200, { ok: false, message: 'Account purged' }), { kind: 'unreadable' }],
    ['a refusal with no words', json(400, {}), { kind: 'unreadable' }],
    ["a proxy's 403 page", page(403), { kind: 'unreadable' }],
    ["a fault on the server", json(500, { error: 'Something went wrong on the server.' }), { kind: 'unreadable' }],
    ["a gateway's page", page(502), { kind: 'unreadable' }],
    ['a copy sent again on the way: the community had the first', json(403, { error: 'Replay detected: nonce already used' }), { kind: 'unreadable' }],
    ['a request that failed on the way', () => { throw new TypeError('Failed to fetch'); }, { kind: 'no-answer' }],
    // 4128119830: a node that accepts the connection and never answers.
    ['silence', (signal) => new Promise((_resolve, reject) => { signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))); }), { kind: 'no-answer' }],
];

function purgeAnswers(answer: (signal?: AbortSignal | null) => Response | Promise<Response>) {
    const sent: string[] = [];
    // Castlemaine has said it runs 1.4.0 (lib/node-version-gate.ts): the purge is all this stub answers.
    hearNodeVersionForTests(CASTLEMAINE);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method !== 'POST' || !url.endsWith('/api/member/purge')) throw new Error(`No request expected: ${url}`);
        expect(init.body).toBe('{"action":"purge_account"}');
        sent.push(url);
        return answer(init.signal);
    }));
    return sent;
}

describe('the delete itself (PR #1303): only the community\'s yes is a delete', () => {
    it.each(ANSWERS)('%s', async (_name, answer, means) => {
        localStorage.setItem('bp_node_url', CASTLEMAINE);
        const sent = purgeAnswers(answer);
        expect(await purgeHere(KIM, { kind: 'last', here: CASTLEMAINE }, 50)).toEqual(means);
        // Asked once: a delete whose answer was lost is never sent again by itself.
        expect(sent).toEqual([`${CASTLEMAINE}/api/member/purge`]);
    });

    it("a busy network's page, which never reached the community, is a no in our own words", async () => {
        localStorage.setItem('bp_node_url', CASTLEMAINE);
        purgeAnswers(page(429));
        const means = await purgeHere(KIM, { kind: 'last', here: CASTLEMAINE });
        expect(means).toEqual({ kind: 'turned-away', reason: busyWords() });
    });

    it('it waits 20 seconds for an answer, as the phone does', () => expect(PURGE_TIMEOUT_MS).toBe(20_000));

    // 4128122372: another tab changed Sovereign Node Connection after the panel was opened.
    it('the web app now talks to another node than the panel named: nothing is sent', async () => {
        const sent = purgeAnswers(ANSWERS[0][1]);
        localStorage.setItem('bp_node_url', 'https://byron.beanpool.org');
        expect(await purgeHere(KIM, { kind: 'last', here: CASTLEMAINE })).toEqual({ kind: 'moved' });
        localStorage.removeItem('bp_node_url');
        expect(await purgeHere(KIM, { kind: 'this-one', here: CASTLEMAINE, keeps: { url: window.location.origin, membership: 'member' } })).toEqual({ kind: 'moved' });
        expect(sent).toEqual([]);
    });
});
