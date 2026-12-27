/**
 * Delete account leaves only the community the phone is set to, and the key goes only at the member's last one
 * (Marty, 2026-09-29; utils/delete-here.ts).
 *
 * Before, Settings' Permanently Delete Account deleted the account at the community the phone was set to and then
 * wiped the phone as Sign Out does: a member of several communities lost the key for all of them. Now the phone asks
 * each other saved community whether the key is a member there, and one that can't be asked counts as a yes, so a poor
 * connection never costs the key:
 * - another keeps it: the node deletes here, this community leaves the phone, the phone is set to the other, the key
 *   and 12 words stay;
 * - none does: the delete here, then the whole wipe as before (account-leaves-phone.test.ts covers the wipe itself);
 * - the node doesn't delete: nothing on the phone changes, and the screen says the key wasn't touched.
 * The not-recognised screen (node-mismatch.tsx) takes the key off the phone only when no saved community keeps it.
 *
 * Nothing here contacts a node: fetch is a stub that records what would have been sent. The screens' wiring is in
 * delete-leaves-one-community-screens.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
const mem = vi.hoisted(() => ({ async: new Map<string, string>(), secure: new Map<string, string>(), anchorAtInit: [] as (string | undefined)[] }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (key: string) => mem.async.get(key) ?? null),
        setItem: vi.fn(async (key: string, value: string) => { mem.async.set(key, value); }),
        removeItem: vi.fn(async (key: string) => { mem.async.delete(key); }),
        getAllKeys: vi.fn(async () => [...mem.async.keys()]),
        multiRemove: vi.fn(async (keys: string[]) => { keys.forEach((k) => mem.async.delete(k)); }),
    },
}));
vi.mock('expo-secure-store', () => ({
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
    getItemAsync: vi.fn(async (key: string) => mem.secure.get(key) ?? null),
    setItemAsync: vi.fn(async (key: string, value: string) => { mem.secure.set(key, value); }),
    deleteItemAsync: vi.fn(async (key: string) => { mem.secure.delete(key); }),
}));
vi.mock('expo-crypto', async () => {
    const { randomBytes } = await import('node:crypto');
    return { getRandomBytes: vi.fn((len: number) => new Uint8Array(randomBytes(len))) };
});
vi.mock('../db', () => ({
    clearDB: vi.fn(async () => {}),
    closeDB: vi.fn(async () => {}),
    getDb: vi.fn(async () => null),
    // Which community's copy the phone opens next.
    initDB: vi.fn(async () => { mem.anchorAtInit.push(mem.async.get('beanpool_anchor_url')); }),
}));
vi.mock('../community-cache', () => ({ removeCommunityCaches: vi.fn(async () => {}) }));
vi.mock('../../services/pillar-sync', () => ({ resetSyncFingerprints: vi.fn() }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { notDoneWords, type DeleteNotDone } from '@beanpool/core';
import { removeCommunityCaches } from '../community-cache';
import { clearDB, initDB } from '../db';
import {
    deleteAccountHere, leaveThisCommunity, membershipAt, otherCommunitiesKeeping, planDelete, stillKeptLine,
} from '../delete-here';
import { draftIdentity, importIdentity, loadIdentity, type BeanPoolIdentity } from '../identity';
import { PURGE_TIMEOUT_MS } from '../node-post';
import { NodeTooOldError } from '../node-version-gate';
import { boundSignatureValid } from './server-signature-check';
import { PUSH_ALERTS_OFF_STORE_KEY, PUSH_REGISTERED_AT_STORE_KEY, PUSH_TOKEN_STORE_KEY, SAVED_NODES_STORE_KEY } from '../storage-keys';

const MULLUM = 'https://mullum.beanpool.org';
const BELLINGEN = 'https://bellingen.beanpool.org';
const BYRON = 'https://byron.beanpool.org';
const ANCHOR = 'beanpool_anchor_url';
const GUESTS = 'beanpool_guest_nodes';
const PHONE_TOKEN = 'ExponentPushToken[kims-phone]';
const ESCROW_REFUSAL = 'You have an escrow deal under way. Finish or cancel it first.';

/** A community's answer to the membership probe. */
type Probe = 'member' | 'stranger' | 'down' | 'refused' | 'silent' | 'not-json' | 'odd';
/** Its answer to the purge, or a Response of the case's own, or an error the phone's fetch throws. */
type Purge = 'ok' | 'already' | 'refused' | 'down' | 'silent' | 'not-json' | 'odd' | 'not-ok' | (() => Response);

interface Sent { url: string; method: string; headers: Record<string, string>; body: string }

function nodes(probe: Record<string, Probe>, purge: Purge = 'ok'): Sent[] {
    const sent: Sent[] = [];
    vi.mocked(fetch).mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        sent.push({ url, method, headers: (init?.headers ?? {}) as Record<string, string>, body: String(init?.body ?? '') });
        const u = new URL(url);
        const community = u.origin;
        if (method === 'GET' && u.pathname.startsWith('/api/community/membership/')) {
            const a = probe[community];
            if (!a) throw new Error(`No membership question expected at ${community}`);
            if (a === 'down') throw new TypeError('Network request failed');
            // A community answers the probe only to the key it asks about, signed for it (multi-community review F3).
            const asked = u.pathname.split('/').pop()!;
            if (!boundSignatureValid(sent[sent.length - 1], asked)) {
                return new Response('{"error":"Sign the membership probe with the key it asks about"}', { status: 401 });
            }
            if (a === 'silent') {
                return new Promise<Response>((_resolve, reject) => {
                    init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
                });
            }
            if (a === 'refused') return new Response('{"error":"nope"}', { status: 502 });
            if (a === 'not-json') return new Response('<html>Sign in to the Wi-Fi</html>', { status: 200 });
            if (a === 'odd') return new Response('{}', { status: 200 });
            return new Response(JSON.stringify(a === 'member'
                ? { isMember: true, callsign: 'Kim' }
                : { isMember: false, callsign: null, isRecovering: false, recoveryStatus: null }), { status: 200 });
        }
        if (method === 'POST' && u.pathname === '/api/member/purge') {
            if (typeof purge === 'function') return purge();
            if (purge === 'down') throw new TypeError('Network request failed');
            if (purge === 'refused') return new Response(JSON.stringify({ error: ESCROW_REFUSAL }), { status: 400 });
            if (purge === 'silent') {
                return new Promise<Response>((_resolve, reject) => {
                    init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
                });
            }
            // A captive portal or proxy on a plain http:// address answers 200 with its own page.
            if (purge === 'not-json') return new Response('<html>Sign in to the Wi-Fi</html>', { status: 200 });
            if (purge === 'odd') return new Response('{}', { status: 200 });
            if (purge === 'not-ok') return new Response(JSON.stringify({ ok: false, message: 'Account purged' }), { status: 200 });
            // The route answers a retry after a lost reply this way (state-engine.ts purgeMemberSelf).
            if (purge === 'already') return new Response(JSON.stringify({ ok: true, message: 'Account is already pruned' }), { status: 200 });
            return new Response(JSON.stringify({ ok: true, message: 'Account purged' }), { status: 200 });
        }
        if (method === 'DELETE' && u.pathname === '/api/push-tokens') {
            return new Response(JSON.stringify({ success: true }), { status: 200 });
        }
        throw new Error(`No request expected: ${method} ${url}`);
    });
    return sent;
}

const purges = (sent: Sent[]) => sent.filter((s) => s.method === 'POST' && s.url.endsWith('/api/member/purge'));
const probes = (sent: Sent[]) => sent.filter((s) => s.method === 'GET').map((s) => new URL(s.url).origin);
const savedUrls = () => JSON.parse(mem.async.get(SAVED_NODES_STORE_KEY) ?? '[]').map((n: { url: string }) => n.url);

let kim: BeanPoolIdentity;
const quietError = console.error;

beforeEach(async () => {
    mem.async.clear();
    mem.secure.clear();
    mem.anchorAtInit.length = 0;
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('No node may be contacted from a test'); }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    // identity.ts reaches AsyncStorage and the database through `require`, which no vi.mock reaches: quietened.
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
        if (typeof args[0] === 'string'
            && (args[0].startsWith('Failed to migrate legacy identity') || args[0].startsWith('Failed to fully wipe native identity state'))) return;
        quietError(...args);
    });
    kim = await draftIdentity('Kim');
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

/**
 * Kim's phone: set to Mullum; Mullum and Bellingen saved (and `more`); a push token registered with both; Mullum once
 * visited as a guest.
 */
async function kimsPhone(more: { url: string; alias?: string }[] = []) {
    await importIdentity(kim);
    mem.async.set(ANCHOR, MULLUM);
    mem.async.set(SAVED_NODES_STORE_KEY, JSON.stringify([{ url: MULLUM, alias: 'Mullum' }, { url: BELLINGEN, alias: 'Bellingen' }, ...more]));
    mem.async.set(GUESTS, JSON.stringify([MULLUM, BYRON]));
    mem.async.set('beanpool_theme_mode', 'dark');
    mem.secure.set(PUSH_TOKEN_STORE_KEY, PHONE_TOKEN);
    mem.async.set(PUSH_REGISTERED_AT_STORE_KEY, JSON.stringify([MULLUM, BELLINGEN]));
}

/** Everything on the phone is as it was before the delete. */
async function untouched() {
    const onPhone = await loadIdentity();
    expect(onPhone?.publicKey).toBe(kim.publicKey);
    expect(onPhone?.mnemonic).toEqual(kim.mnemonic);
    expect(mem.async.get(ANCHOR)).toBe(MULLUM);
    expect(savedUrls()).toEqual([MULLUM, BELLINGEN]);
    expect(JSON.parse(mem.async.get(PUSH_REGISTERED_AT_STORE_KEY) ?? '[]')).toEqual([MULLUM, BELLINGEN]);
    expect(removeCommunityCaches).not.toHaveBeenCalled();
    expect(clearDB).not.toHaveBeenCalled();
    expect(initDB).not.toHaveBeenCalled();
}

describe('Delete account with another saved community where Kim is a member', () => {
    it('the node deletes here only; Mullum leaves the phone; the key and 12 words stay; the phone is set to Bellingen', async () => {
        await kimsPhone();
        const sent = nodes({ [BELLINGEN]: 'member' });

        const plan = await planDelete(kim.publicKey);
        expect(plan).toEqual({
            kind: 'this-one', here: MULLUM, hereName: 'Mullum',
            keeps: [{ url: BELLINGEN, name: 'Bellingen', membership: 'member' }],
            next: { url: BELLINGEN, name: 'Bellingen', membership: 'member' },
        });
        // Mullum itself is never asked: its answer is the account the member is deleting.
        expect(probes(sent)).toEqual([BELLINGEN]);

        expect(await deleteAccountHere(kim, plan)).toEqual({ kind: 'left' });

        // The server delete went to Mullum alone, signed by Kim's key for Mullum.
        expect(purges(sent).map((s) => s.url)).toEqual([`${MULLUM}/api/member/purge`]);
        const [purge] = purges(sent);
        expect(boundSignatureValid({ url: purge.url, method: 'POST', headers: purge.headers, body: purge.body }, kim.publicKey)).toBe(true);
        // Nothing asked Bellingen to drop the push token: its alerts go on.
        expect(sent.filter((s) => s.method === 'DELETE')).toEqual([]);

        // The key, the 12 words and the push token stay.
        const onPhone = await loadIdentity();
        expect(onPhone?.publicKey).toBe(kim.publicKey);
        expect(onPhone?.privateKey).toBe(kim.privateKey);
        expect(onPhone?.mnemonic).toEqual(kim.mnemonic);
        expect(mem.secure.get(PUSH_TOKEN_STORE_KEY)).toBe(PHONE_TOKEN);
        expect(mem.async.get('beanpool_theme_mode')).toBe('dark');

        // Mullum is gone from the list, the push record and the guest markers; only its cached copy went.
        expect(savedUrls()).toEqual([BELLINGEN]);
        expect(JSON.parse(mem.async.get(PUSH_REGISTERED_AT_STORE_KEY) ?? '[]')).toEqual([BELLINGEN]);
        expect(JSON.parse(mem.async.get(GUESTS) ?? '[]')).toEqual([BYRON]);
        expect(vi.mocked(removeCommunityCaches).mock.calls).toEqual([[[MULLUM]]]);
        expect(clearDB).not.toHaveBeenCalled();

        // The phone is set to Bellingen, and Bellingen's copy is what opens.
        expect(mem.async.get(ANCHOR)).toBe(BELLINGEN);
        expect(mem.anchorAtInit).toEqual([BELLINGEN]);
    });

    it('the phone was set to Mullum before Mullum left the list, so nothing puts Mullum back in it', async () => {
        await kimsPhone();
        nodes({ [BELLINGEN]: 'member' });
        const plan = await planDelete(kim.publicKey);
        const order: string[] = [];
        vi.mocked(AsyncStorage.setItem).mockImplementation(async (key: string, value: string) => {
            order.push(key);
            mem.async.set(key, value);
        });

        await deleteAccountHere(kim, plan);

        expect(order.indexOf(ANCHOR)).toBeGreaterThan(-1);
        expect(order.indexOf(ANCHOR)).toBeLessThan(order.indexOf(SAVED_NODES_STORE_KEY));
        // nodes.ts getSavedNodes writes the community the phone is set to back into the list: now that is Bellingen.
        const { getSavedNodes } = await import('../nodes');
        expect((await getSavedNodes()).map((n) => n.url)).toEqual([BELLINGEN]);
    });

    it('leaving a community notifies tool cards only after the anchor has moved to next', async () => {
        await kimsPhone();
        const { subscribeToolStore } = await import('../../tools/store');
        let anchorAtNotify: string | null = null;
        let aReopened = false;
        const unsub = subscribeToolStore(() => {
            anchorAtNotify = mem.async.get(ANCHOR) ?? null;
            // What Home's tool card does on notify: readToolDoc -> getDb() reads the current anchor.
            // If the anchor is still Mullum, opening its DB re-creates Mullum's file and puts Mullum back on saved list.
            if (anchorAtNotify === MULLUM) {
                aReopened = true;
                const raw = mem.async.get(SAVED_NODES_STORE_KEY);
                const list = raw ? JSON.parse(raw) : [];
                list.push({ url: MULLUM });
                mem.async.set(SAVED_NODES_STORE_KEY, JSON.stringify(list));
            }
        });
        try {
            await leaveThisCommunity(MULLUM, BELLINGEN);
            expect(anchorAtNotify).toBe(BELLINGEN);
            expect(aReopened).toBe(false);
            const raw = mem.async.get(SAVED_NODES_STORE_KEY);
            const list = raw ? JSON.parse(raw) : [];
            expect(list.some((n: { url?: string }) => n.url === MULLUM)).toBe(false);
        } finally {
            unsub();
        }
    });
});

describe('a community that could not be asked counts as one Kim is still in: a poor connection never costs the key', () => {
    for (const answer of ['down', 'refused', 'silent', 'not-json', 'odd'] as const) {
        it(`Bellingen ${answer}: the key stays and the phone moves there`, async () => {
            await kimsPhone();
            const sent = nodes({ [BELLINGEN]: answer });

            const plan = await planDelete(kim.publicKey, AsyncStorage, 50);
            expect(plan).toMatchObject({
                kind: 'this-one',
                keeps: [{ url: BELLINGEN, membership: 'unreachable' }],
                next: { url: BELLINGEN },
            });

            expect(await deleteAccountHere(kim, plan)).toEqual({ kind: 'left' });
            expect(purges(sent)).toHaveLength(1);
            expect((await loadIdentity())?.publicKey).toBe(kim.publicKey);
            expect(mem.async.get(ANCHOR)).toBe(BELLINGEN);
        });
    }

    it('a community that said Kim is a member is where the phone goes, before one that couldn\'t be asked', async () => {
        await kimsPhone([{ url: BYRON, alias: 'Byron' }]);
        // Bellingen comes first in the list, but can't be asked; Byron says Kim is a member.
        nodes({ [BELLINGEN]: 'down', [BYRON]: 'member' });

        const plan = await planDelete(kim.publicKey);

        expect(plan).toMatchObject({
            kind: 'this-one',
            keeps: [{ url: BELLINGEN, membership: 'unreachable' }, { url: BYRON, membership: 'member' }],
            next: { url: BYRON },
        });
    });

    it('a recovering key is a member (the phone would need it to finish)', async () => {
        vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ isMember: false, isRecovering: true }), { status: 200 }));
        expect(await membershipAt(BELLINGEN, kim.publicKey)).toBe('member');
    });
});

describe('Delete account at Kim\'s last community', () => {
    it('Bellingen says Kim is no member: the delete here, then the whole wipe as Sign Out does', async () => {
        await kimsPhone();
        const sent = nodes({ [BELLINGEN]: 'stranger' });

        const plan = await planDelete(kim.publicKey);
        expect(plan).toEqual({ kind: 'last', here: MULLUM, hereName: 'Mullum' });

        expect(await deleteAccountHere(kim, plan)).toEqual({ kind: 'wiped' });

        expect(purges(sent).map((s) => s.url)).toEqual([`${MULLUM}/api/member/purge`]);
        // The key goes, and the saved communities with their cached copies, as account-leaves-phone.test.ts checks.
        expect(await loadIdentity()).toBeNull();
        // (The rest of the account's app storage, the community the phone is set to among it, goes through a `require`
        // no vi.mock reaches: wipe-identity-storage.test.ts checks that part.)
        expect(mem.async.has(SAVED_NODES_STORE_KEY)).toBe(false);
        expect(removeCommunityCaches).toHaveBeenCalledTimes(1);
        expect(mem.async.get('beanpool_theme_mode')).toBe('dark');
        // The key was still on the phone when the purge went out.
        const purgeAt = vi.mocked(fetch).mock.invocationCallOrder[sent.indexOf(purges(sent)[0])];
        expect(purgeAt).toBeLessThan(vi.mocked(clearDB).mock.invocationCallOrder[0]);
    });

    it('Mullum is the only community saved: no other community is asked, and the delete wipes the phone', async () => {
        await importIdentity(kim);
        mem.async.set(ANCHOR, MULLUM);
        mem.async.set(SAVED_NODES_STORE_KEY, JSON.stringify([{ url: MULLUM, alias: 'Mullum' }]));
        const sent = nodes({});

        const plan = await planDelete(kim.publicKey);

        expect(plan.kind).toBe('last');
        expect(probes(sent)).toEqual([]);
        expect(await deleteAccountHere(kim, plan)).toEqual({ kind: 'wiped' });
        expect(await loadIdentity()).toBeNull();
    });
});

/**
 * Every answer the community can give that is not a yes (AS3): what the phone reads it as, and what it says. Typed out by
 * hand; the yes, a retry's included, is above and below. Whatever it is, nothing on the phone changes.
 */
const json = (status: number, body: unknown) => () => new Response(JSON.stringify(body), { status });
const page = (status: number) => () => new Response('<html>Bad gateway</html>', { status });
const NOTHING = 'Nothing on this phone changed.';
const AGAIN = 'Try again. If it was deleted, that finishes it on this phone.';
const refusedWith = (reason: string): [DeleteNotDone, string, string[]] => [{ kind: 'refused', reason }, 'Not deleted', [reason, NOTHING]];
/** Turned away before the delete route: the same words on a first ask, but it settles nothing of an earlier one (below). */
const turnedAwayWith = (reason: string): [DeleteNotDone, string, string[]] => [{ kind: 'turned-away', reason }, 'Not deleted', [reason, NOTHING]];
const NO_ANSWER: [DeleteNotDone, string, string[]] =
    [{ kind: 'no-answer' }, 'No clear answer', ["Mullum didn't answer, so we can't tell whether your account there was deleted.", NOTHING, AGAIN]];
const UNREADABLE: [DeleteNotDone, string, string[]] =
    [{ kind: 'unreadable' }, 'No clear answer', ["We couldn't read the answer from Mullum, so we can't tell whether your account there was deleted.", NOTHING, AGAIN]];
const TOO_OLD = new NodeTooOldError('1.3.0').message;
const PAYMENT = 'A payment between communities is still going through. Try again when it has finished.';
const ONLY_OWNER = "You are this community's only owner. Make someone else an owner first.";
const NOT_A_YES: Array<[string, Purge, [DeleteNotDone, string, string[]]]> = [
    ['refused: a deal under way', 'refused', refusedWith(ESCROW_REFUSAL)],
    ['refused: a payment between communities on its way', json(400, { error: PAYMENT }), refusedWith(PAYMENT)],
    ['refused: the only owner', json(400, { error: ONLY_OWNER }), refusedWith(ONLY_OWNER)],
    ['refused: the signature', json(401, { error: 'Sign in again.' }), turnedAwayWith('Sign in again.')],
    ['busy, before it reached the community', page(429), turnedAwayWith('Busy right now. Try again in a moment.')],
    ['no answer: the connection dropped', 'down', NO_ANSWER],
    ['no answer in time', 'silent', NO_ANSWER],
    ['a Wi-Fi sign-in page, 200', 'not-json', UNREADABLE],
    ['a 200 with no ok', 'odd', UNREADABLE],
    ['a 200 with ok false', 'not-ok', UNREADABLE],
    ['a 400 with no words', json(400, {}), UNREADABLE],
    ['a 404 page', page(404), UNREADABLE],
    ['a fault on the server, which may have come after the delete', json(500, { error: 'Something went wrong on the server. Please try again.' }), UNREADABLE],
    ['a gateway in the way', page(502), UNREADABLE],
    ['a copy sent again on the way: the community had the first', json(403, { error: 'Replay detected: nonce already used' }), UNREADABLE],
    ['a server too old: nothing was sent', () => { throw new NodeTooOldError('1.3.0'); }, [{ kind: 'not-sent', reason: TOO_OLD }, 'Not deleted', [TOO_OLD, NOTHING]]],
];

describe('any answer but a yes: nothing on the phone changes, and what is known is said', () => {
    for (const other of ['member', 'stranger'] as const) {
        it.each(NOT_A_YES)(`%s (${other === 'member' ? 'another community stays' : 'the last community'})`, async (_what, purge, [why, title, lines]) => {
            await kimsPhone();
            const sent = nodes({ [BELLINGEN]: other }, purge);
            const plan = await planDelete(kim.publicKey);
            expect(plan.kind).toBe(other === 'member' ? 'this-one' : 'last');

            expect(await deleteAccountHere(kim, plan, 50)).toEqual({ kind: 'not-deleted', why });

            expect(notDoneWords('phone', plan.hereName, why)).toEqual({ title, lines });
            expect(purges(sent)).toHaveLength(1);
            expect(sent.filter((s) => s.method === 'DELETE')).toEqual([]);
            await untouched();
        });
    }

    it("the phone's own storage fails before anything is sent: said as not sent, with why", async () => {
        await kimsPhone();
        const sent = nodes({ [BELLINGEN]: 'member' });
        const plan = await planDelete(kim.publicKey);
        const read = vi.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk full'));
        try {
            expect(await deleteAccountHere(kim, plan)).toEqual({ kind: 'not-deleted', why: { kind: 'not-sent', reason: 'disk full' } });
        } finally { read.mockRestore(); }
        expect(purges(sent)).toEqual([]);
        await untouched();
    });

    it('"Account is already pruned" (a retry after a lost reply) is a delete', async () => {
        await kimsPhone();
        nodes({ [BELLINGEN]: 'member' }, 'already');
        const plan = await planDelete(kim.publicKey);

        expect(await deleteAccountHere(kim, plan)).toEqual({ kind: 'left' });
        expect(mem.async.get(ANCHOR)).toBe(BELLINGEN);
    });

    it('the purge waits 20 seconds by default', () => {
        expect(PURGE_TIMEOUT_MS).toBe(20_000);
    });

    it('the phone was switched to another community after the plan: nothing is deleted anywhere', async () => {
        await kimsPhone();
        const sent = nodes({ [BELLINGEN]: 'member' });
        const plan = await planDelete(kim.publicKey);
        mem.async.set(ANCHOR, BELLINGEN);

        const outcome = await deleteAccountHere(kim, plan);

        expect(outcome).toEqual({ kind: 'not-deleted', why: { kind: 'moved' } });
        expect(purges(sent)).toEqual([]);
        expect((await loadIdentity())?.publicKey).toBe(kim.publicKey);
    });
});

/** Review of #3520: the rule is core's (delete-account.ts afterEarlierAsk); here, Delete my account tapped again on the phone. */
describe('once an ask had no clear answer, only a yes or the delete route\'s own no settles it', () => {
    const STILL = "An earlier try had no clear answer, so we still can't tell whether your account in Mullum was deleted.";
    const THE_ROUTES_OWN = ['refused: a deal under way', 'refused: a payment between communities on its way', 'refused: the only owner'];
    const BUSY = turnedAwayWith('Busy right now. Try again in a moment.');
    async function asked(purge: Purge) {
        nodes({ [BELLINGEN]: 'stranger' }, purge);
        const plan = await planDelete(kim.publicKey);
        const outcome = await deleteAccountHere(kim, plan, 50);
        return outcome.kind === 'not-deleted' ? notDoneWords('phone', plan.hereName, outcome.why) : outcome;
    }

    it.each(NOT_A_YES)('then: %s', async (what, purge, [, title, lines]) => {
        await kimsPhone();
        expect(await asked('down')).toEqual({ title: NO_ANSWER[1], lines: NO_ANSWER[2] });
        const settled = THE_ROUTES_OWN.includes(what);
        const unclear = settled || title === 'No clear answer' ? lines : [lines[0], STILL, NOTHING, AGAIN];
        expect(await asked(purge)).toEqual({ title: settled ? 'Not deleted' : 'No clear answer', lines: unclear });
        // And so for every ask after that, until one is settled.
        expect(await asked(page(429))).toEqual({ title: settled ? 'Not deleted' : 'No clear answer', lines: settled ? BUSY[2] : [BUSY[2][0], STILL, NOTHING, AGAIN] });
        await untouched();
        expect(await asked('already')).toEqual({ kind: 'wiped' });
    });

    it('the phone set to another community since: nothing is sent, and the first ask is still unclear', async () => {
        await kimsPhone();
        await asked('down');
        const plan = await planDelete(kim.publicKey);
        mem.async.set(ANCHOR, BELLINGEN);
        expect(await deleteAccountHere(kim, plan)).toEqual({ kind: 'not-deleted', why: { kind: 'still-unclear', now: { kind: 'moved' } } });
    });

    it('it is that account in that community, and no other', async () => {
        await kimsPhone();
        await asked('down');
        mem.async.set(ANCHOR, BELLINGEN);
        nodes({ [MULLUM]: 'stranger' }, page(429));
        expect(await deleteAccountHere(kim, await planDelete(kim.publicKey))).toEqual({ kind: 'not-deleted', why: BUSY[0] });
        mem.async.set(ANCHOR, MULLUM);
        nodes({ [BELLINGEN]: 'stranger' }, page(429));
        const ana = await draftIdentity('Ana');
        expect(await deleteAccountHere(ana, await planDelete(ana.publicKey))).toEqual({ kind: 'not-deleted', why: BUSY[0] });
    });
});

describe('which communities are asked', () => {
    it('only the saved ones other than this one, each once, only plain addresses; never a guest marker alone', async () => {
        await kimsPhone([
            { url: `${MULLUM}/` }, { url: `${BELLINGEN}/` }, { url: 'https://kim@evil.test' }, { url: 'not a url' },
        ]);
        mem.async.set(SAVED_NODES_STORE_KEY, JSON.stringify([
            ...JSON.parse(mem.async.get(SAVED_NODES_STORE_KEY)!), null, { alias: 'no url' },
        ]));
        const sent = nodes({ [BELLINGEN]: 'stranger' });

        expect(await otherCommunitiesKeeping(MULLUM, kim.publicKey)).toEqual([]);
        // Byron is only a guest marker: never asked.
        expect(probes(sent)).toEqual([BELLINGEN]);
        expect(sent[0].url).toBe(`${BELLINGEN}/api/community/membership/${kim.publicKey}`);
        // Signed by the key it asks about, for Bellingen's host: the only probe a community answers.
        expect(boundSignatureValid(sent[0], kim.publicKey)).toBe(true);
    });

    it('a saved list that can\'t be read is no plan: nothing is deleted', async () => {
        await kimsPhone();
        const failing = { getItem: vi.fn(async (key: string) => { if (key === SAVED_NODES_STORE_KEY) throw new Error('disk'); return mem.async.get(key) ?? null; }) };

        await expect(planDelete(kim.publicKey, failing)).rejects.toThrow('disk');
        await expect(otherCommunitiesKeeping(MULLUM, kim.publicKey, failing)).rejects.toThrow('disk');
    });

    it('a phone set to no community has no plan', async () => {
        await importIdentity(kim);
        await expect(planDelete(kim.publicKey)).rejects.toThrow('This phone is not set to a community.');
    });
});

describe('leaving a community by itself', () => {
    it('a list, record or marker it is not on is left as it was', async () => {
        await kimsPhone();
        mem.async.delete(GUESTS);
        mem.async.set(PUSH_REGISTERED_AT_STORE_KEY, JSON.stringify([BELLINGEN]));

        await leaveThisCommunity(MULLUM, BELLINGEN);

        expect(mem.async.has(GUESTS)).toBe(false);
        expect(JSON.parse(mem.async.get(PUSH_REGISTERED_AT_STORE_KEY)!)).toEqual([BELLINGEN]);
        expect(savedUrls()).toEqual([BELLINGEN]);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('its alerts choice goes with it, so a rejoin starts from the default; another community\'s stays', async () => {
        await kimsPhone();
        mem.async.set(PUSH_ALERTS_OFF_STORE_KEY, JSON.stringify([MULLUM, BELLINGEN]));

        await leaveThisCommunity(MULLUM, BELLINGEN);

        expect(JSON.parse(mem.async.get(PUSH_ALERTS_OFF_STORE_KEY)!)).toEqual([BELLINGEN]);
    });

    it('a profile change waiting to reach the community left goes with it; one waiting for the next stays (pending-profile-sync.ts)', async () => {
        await kimsPhone();
        mem.async.set(`beanpool_pending_profile:${MULLUM}`, JSON.stringify({ publicKey: kim.publicKey, callsign: 'Kim in Mullum' }));
        mem.async.set(`beanpool_pending_profile:${BELLINGEN}`, JSON.stringify({ publicKey: kim.publicKey, callsign: 'Kim in Bellingen' }));

        await leaveThisCommunity(MULLUM, BELLINGEN);

        expect(mem.async.has(`beanpool_pending_profile:${MULLUM}`)).toBe(false);
        expect(JSON.parse(mem.async.get(`beanpool_pending_profile:${BELLINGEN}`)!)).toEqual({ publicKey: kim.publicKey, callsign: 'Kim in Bellingen' });
    });

    it('a next community whose address isn\'t plain is refused before anything changes', async () => {
        await kimsPhone();

        await expect(leaveThisCommunity(MULLUM, 'https://bellingen.beanpool.org@evil.test')).rejects.toThrow();

        await untouched();
    });
});

describe('node-mismatch: why its delete is not offered', () => {
    it('says why', async () => {
        await kimsPhone([{ url: BYRON, alias: 'Byron' }]);
        nodes({ [BELLINGEN]: 'member', [BYRON]: 'down' });

        const keeping = await otherCommunitiesKeeping(MULLUM, kim.publicKey);

        expect(stillKeptLine(keeping)).toBe(
            'You are still a member of Bellingen. Byron couldn\'t be reached, so it counts as a community you are still ' +
            'in. Deleting this account from this phone would lose it there too, so this phone keeps it. Switch to one ' +
            'of them instead.');
    });
});
