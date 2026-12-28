/**
 * The 12 words in the browser's store (lib/identity.ts, lib/without-words.ts, slice AS5): every reader hands the account out
 * without them, saying only that they are there; no write made from such a copy loses them or stores that flag; and getMnemonic
 * reads them for the account asked about alone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    completeInviteSent, completePendingJoin, generateIdentity, getMnemonic, hasMnemonic, IdentityHeldError, IdentityStoreUnavailableError, importIdentity,
    loadIdentity, loadIdentityStrict, markInviteSent, PENDING_JOIN_TTL_MS, savePendingJoin, updateCallsign, WaitingKeyGoneError, wipeIdentity,
    type BeanPoolIdentity,
} from './identity';
import { memoryIndexedDB, type MemoryIndexedDB } from './memory-indexeddb';
import { withoutWords } from './without-words';

let idb: MemoryIndexedDB;
let made: BeanPoolIdentity;
const slot = (id = 'sovereign-identity') => idb.peek('beanpool-identity', 'keys', id) as (BeanPoolIdentity & { identity?: BeanPoolIdentity }) | undefined;
const flagStored = () => JSON.stringify(idb.dump('beanpool-identity', 'keys')).includes('hasWords');

beforeEach(async () => {
    idb = memoryIndexedDB();
    vi.stubGlobal('indexedDB', idb);
    made = await generateIdentity('Bea');
    await importIdentity(made);
});
afterEach(() => vi.unstubAllGlobals());

describe('readers', () => {
    it('hand the account out without its words, saying they are there', async () => {
        const { mnemonic, ...rest } = made;
        for (const read of [loadIdentity, loadIdentityStrict, () => updateCallsign('Bea', made.publicKey)]) {
            const got = (await read())!;
            expect(got).toEqual({ ...rest, hasWords: true });
            expect(hasMnemonic(got)).toBe(true);
        }
        const other = await generateIdentity('Ana');
        const held = await importIdentity(other).then(() => null, (e: unknown) => e);
        expect(held).toBeInstanceOf(IdentityHeldError);
        expect((held as IdentityHeldError).held).toEqual({ ...rest, hasWords: true });
        expect(slot()!.mnemonic).toEqual(mnemonic);
    });

    it('an account with no words says so by saying nothing', async () => {
        await wipeIdentity();
        const { mnemonic: _none, ...bare } = made;
        await importIdentity(bare);
        const got = (await loadIdentity())!;
        expect(got).toEqual(bare);
        expect(hasMnemonic(got)).toBe(false);
        expect(await getMnemonic(got)).toBeNull();
    });
});

describe('writes made from what a reader handed out', () => {
    const now = Date.now();
    it.each([
        ['a new name', async (_a: BeanPoolIdentity) => { await updateCallsign('Bea B'); }],
        ['the account saved again', (a: BeanPoolIdentity) => importIdentity({ ...a, callsign: 'Bea B' })],
        ['a join finished', (a: BeanPoolIdentity) => completePendingJoin(a)],
        ['an invite finished', (a: BeanPoolIdentity) => completeInviteSent(a)],
    ])('%s: the words stay, the flag is never stored', async (_what, write) => {
        await write((await loadIdentity())!);
        expect(slot()!.mnemonic).toEqual(made.mnemonic);
        expect(flagStored()).toBe(false);
    });

    it('a join and an invite kept with it: they carry the account whole, never the flag', async () => {
        const got = (await loadIdentity())!;
        await savePendingJoin({ identity: got, provider: null, nonce: null, startedAt: now, expiresAt: now + PENDING_JOIN_TTL_MS, restored: false, door: 'words' });
        expect(slot('pending-join')!.identity!.mnemonic).toEqual(made.mnemonic);
        await markInviteSent(got, 'a-hash', now);
        expect(slot('invite-sent')!.identity!.mnemonic).toEqual(made.mnemonic);
        expect(flagStored()).toBe(false);
    });
});

describe('an account read before another tab wiped it (Forget this request)', () => {
    it('no invite goes out with it, since its words went too: refused, nothing kept', async () => {
        const got = (await loadIdentity())!;
        await wipeIdentity();
        await expect(markInviteSent(got, 'a-hash', Date.now())).rejects.toBeInstanceOf(WaitingKeyGoneError);
        expect(idb.dump('beanpool-identity', 'keys')).toEqual({});
    });

    it('a new key, which brings its words, goes as before', async () => {
        await wipeIdentity();
        await markInviteSent(made, 'a-hash', Date.now());
        expect(slot('invite-sent')!.identity!.mnemonic).toEqual(made.mnemonic);
    });
});

describe('getMnemonic', () => {
    it("the store's words, for the account asked about; one in hand is not read again", async () => {
        expect(await getMnemonic((await loadIdentity())!)).toEqual(made.mnemonic);
        idb.deleteDatabase('beanpool-identity');
        expect(await getMnemonic(made)).toEqual(made.mnemonic);
    });

    it('another account in the store by then (another tab), or none: null, never the other one\'s words', async () => {
        const mine = withoutWords(made);
        await wipeIdentity();
        expect(await getMnemonic(mine)).toBeNull();
        await importIdentity(await generateIdentity('Ana'));
        expect(await getMnemonic(mine)).toBeNull();
    });

    it("a store that won't open throws, so the screen can say so", async () => {
        const mine = withoutWords(made);
        vi.stubGlobal('indexedDB', undefined);
        await expect(getMnemonic(mine)).rejects.toBeInstanceOf(IdentityStoreUnavailableError);
    });
});
