/**
 * The global community's 12-words door, the phone's half (two-doors design §2, §3, §4; S4): every refusal the door can
 * give said as a sentence with `Retry-After` as "try again in N minutes", the 12-words join with its door work, the
 * work on the sign-in door when the door asks for it, adding a sign-in later (§2.5) in a build with and without the
 * key vault, and the "one way back" card's schedule.
 *
 * Nothing here contacts a node or a provider: fake-vault.ts's `installNetwork` plays the global door (with real door
 * work, checked as the node checks it), the vault and a community, and throws for anything else. `expo-crypto` is
 * Node's native SHA-256, answering as expo-crypto 55 does.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

(globalThis as any).__DEV__ = false;

vi.mock('react-native', () => ({
    Platform: { OS: 'android' },
    DeviceEventEmitter: { addListener: vi.fn(() => ({ remove: vi.fn() })), emit: vi.fn() },
}));
vi.mock('expo-linking', () => ({ addEventListener: vi.fn(() => ({ remove: vi.fn() })), openURL: vi.fn(async () => undefined) }));
vi.mock('expo-web-browser', () => ({ openAuthSessionAsync: vi.fn(), openBrowserAsync: vi.fn(), dismissAuthSession: vi.fn(), dismissBrowser: vi.fn(async () => undefined) }));
vi.mock('expo-apple-authentication', () => ({ isAvailableAsync: vi.fn(async () => false), signInAsync: vi.fn(), AppleAuthenticationScope: { EMAIL: 0, FULL_NAME: 1 } }));
vi.mock('expo-crypto', () => ({
    getRandomBytes: vi.fn((len: number) => new Uint8Array(randomBytes(len))),
    digest: vi.fn(async (_algorithm: string, data: Uint8Array) => {
        const out = createHash('sha256').update(data).digest();
        return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
    }),
}));
const mem = vi.hoisted(() => ({ async: new Map<string, string>(), secure: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (key: string) => mem.async.get(key) ?? null),
        setItem: vi.fn(async (key: string, value: string) => { mem.async.set(key, value); }),
        removeItem: vi.fn(async (key: string) => { mem.async.delete(key); }),
    },
}));
vi.mock('expo-secure-store', () => ({
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
    getItemAsync: vi.fn(async (key: string) => mem.secure.get(key) ?? null),
    setItemAsync: vi.fn(async (key: string, value: string) => { mem.secure.set(key, value); }),
    deleteItemAsync: vi.fn(async (key: string) => { mem.secure.delete(key); }),
}));
const sheets = vi.hoisted(() => ({ subs: { google: 'google-sub-42', apple: 'apple-sub-7', facebook: 'fb-sub-9' } as Record<string, string>, opened: [] as string[] }));
vi.mock('../sso-signin', async (importOriginal) => {
    const real = await importOriginal<typeof import('../sso-signin')>();
    const { fakeJwt } = await import('./fake-vault');
    const sheet = (provider: 'google' | 'apple' | 'facebook') => async (nonce: string) => {
        sheets.opened.push(`${provider}:${nonce}`);
        return { idToken: fakeJwt({ sub: sheets.subs[provider], nonce }), nonce };
    };
    return {
        ...real,
        // A build without a vault's door calls each provider's own sheet; everything else, the one call.
        signInWithGoogle: vi.fn(sheet('google')),
        signInWithApple: vi.fn(sheet('apple')),
        signInWithFacebook: vi.fn(sheet('facebook')),
        signInWithProvider: vi.fn(async (provider: 'google' | 'apple' | 'facebook', nonce: string) => ({ provider, ...await sheet(provider)(nonce) })),
    };
});

import { openSeedFromSso, toEd25519Seed } from '@beanpool/core';
import { draftIdentity, loadIdentity, type BeanPoolIdentity } from '../identity';
import { hexToBytes } from '../crypto';
import { getPendingOnboarding } from '../onboarding-state';
import {
    DOOR_MESSAGES,
    WORK_MESSAGES,
    commitJoinKey,
    doorMessage,
    joinKeyForThisPhone,
    nextStepFor,
    readDoorAnswer,
    releaseJoinKey,
    signInAtDoor,
    submitJoin,
    submitWordsJoin,
    tryAgainIn,
    type DoorAnswer,
} from '../global-join';
import { startDoorWork, type DoorWorkRun } from '../door-work';
import { LINK_MESSAGES, linkSignIn, linkedNotice, readLinkAnswer, type LinkRefusal } from '../join-link';
import {
    ONE_WAY_BACK_ASK_EVERY_MS,
    askOneWayBackStanding,
    oneWayBackAskNow,
    oneWayBackCommunity,
    oneWayBackFromNode,
    standingFromAsked,
    dismissOneWayBack,
    dismissedOneWayBack,
    finishOneWayBack,
    oneWayBackPlace,
    readOneWayBack,
    startOneWayBack,
    type OneWayBack,
} from '../one-way-back';
import { readNodeProfile, wordsDoorOn } from '../node-profile';
import { GLOBAL, installNetwork, noVault, useVault, type Network } from './fake-vault';
import { boundSignatureValid } from './server-signature-check';

let net: Network;
let runs: DoorWorkRun[] = [];

function startWork(identity: BeanPoolIdentity, door: 'words' | 'sign-in'): DoorWorkRun {
    const run = startDoorWork({ url: GLOBAL, identity, door });
    runs.push(run);
    return run;
}

beforeEach(() => {
    mem.async.clear();
    mem.secure.clear();
    sheets.opened.length = 0;
    noVault();
    net = installNetwork();
});

afterEach(() => {
    for (const run of runs) run.cancel();
    runs = [];
});

/** A code-like word (`network_busy`, `work_invalid`): never in front of a member. */
const CODE_RE = /\b[a-z]+_[a-z_]+\b/;

describe('every refusal at the door is a sentence, never a code', () => {
    const read = (status: number, body: unknown, retryAfter: number | null = null) => {
        const a = readDoorAnswer(status, body, retryAfter);
        return { a, said: a.kind === 'joined' ? '' : doorMessage(a), next: nextStepFor(a) };
    };

    it('the work\'s refusals (work_*): fetched again by itself; the sentence only if it happens twice', () => {
        for (const code of ['work_required', 'work_invalid', 'work_expired', 'work_spent'] as const) {
            const { a, said, next } = read(400, { error: 'node text', code });
            expect(a).toEqual({ kind: 'work_again', code, message: WORK_MESSAGES[code] });
            expect(next).toBe('retry');
            expect(said).not.toMatch(CODE_RE);
            // The node's work_required sentence tells an app from before the work to update; this one isn't.
            expect(said).not.toMatch(/update/i);
        }
    });

    it('network_busy at the 12-words door: the sign-in door named, Retry-After as "try again in N minutes"', () => {
        expect(read(429, { code: 'network_busy', door: 'words', window: 'hour', retryAfterSeconds: 600 }, 600).said)
            .toBe('A very large number of 12-words accounts were made from your network in the last hour. Sign in to join now, or try again in 10 minutes.');
        expect(read(429, { code: 'network_busy', door: 'words', window: 'day' }, 5 * 3600).said)
            .toBe('A very large number of 12-words accounts were made from your network today. Sign in to join now, or try again in about 5 hours.');
        // The funnel's name for it, should a node ever send it, reads the same.
        expect(read(429, { code: 'network_busy_words' }, 60).said).toMatch(/12-words accounts .* Sign in to join now, or try again in a minute\.$/);
        // The header lost on the way: the body's own number.
        expect(read(429, { code: 'network_busy', door: 'words', retryAfterSeconds: 120 }, null).said).toMatch(/try again in 2 minutes\.$/);
    });

    it('network_busy at the sign-in door, and the door\'s own limiter (429 with no code)', () => {
        const signIn = read(429, { code: 'network_busy', door: 'sign-in', window: 'hour' }, 1800);
        expect(signIn.said).toBe('Too many new accounts have joined from your network in the last hour. Please try again in 30 minutes.');
        expect(signIn.next).toBe('retry');
        const limiter = read(429, { error: 'Too many attempts. Try again in 42s' }, 42);
        expect(limiter.said).toBe('There were too many tries in a short time. Please try again in a minute.');
        // An older node's code keeps its own words, with the time added once.
        expect(read(429, { code: 'rate_limited', error: 'Too many new accounts have joined from this network.' }, 300).said)
            .toBe('Too many new accounts have joined from this network. (Try again in 5 minutes.)');
    });

    it('sign_in_required (the 12-words door shut here): the sign-in buttons, said plainly', () => {
        const { a, said, next } = read(403, { error: 'node text', code: 'sign_in_required' });
        expect(a.kind).toBe('sign_in_required');
        expect(next).toBe('sign_in');
        expect(said).toBe(DOOR_MESSAGES.signInRequired);
        expect(said).not.toMatch(CODE_RE);
    });

    it('"try again in N minutes" from Retry-After', () => {
        expect(tryAgainIn(1)).toBe('in a minute');
        expect(tryAgainIn(60)).toBe('in a minute');
        expect(tryAgainIn(61)).toBe('in 2 minutes');
        expect(tryAgainIn(59 * 60)).toBe('in 59 minutes');
        expect(tryAgainIn(3600)).toBe('in about an hour');
        expect(tryAgainIn(10 * 3600)).toBe('in about 10 hours');
    });

    it('a sweep: no answer the door can give reads as a code', () => {
        const bodies: [number, unknown, number | null][] = [
            [400, { code: 'work_invalid' }, null], [400, { code: 'bad_request', error: "'door' must be 'words' or 'sign-in'." }, null],
            [403, { code: 'sign_in_required' }, null], [403, { code: 'removed' }, null], [403, { code: 'account_closed' }, null],
            [404, { code: 'invite_only' }, null], [409, { code: 'already_joined' }, null], [429, { code: 'network_busy', door: 'words' }, 60],
            [429, { code: 'network_busy', door: 'sign-in' }, 60], [429, {}, 30], [401, { code: 'sign_in' }, null], [401, { code: 'ticket_expired' }, null],
            [503, { code: 'door_key_missing', error: 'This community can\'t check sign-ins right now, so it isn\'t taking new members this way. Nothing was saved. Please try again later.' }, null],
            [503, { code: 'join_failed', error: 'Your join could not be completed, and nothing was saved. Please try again in a minute.' }, null],
        ];
        for (const [status, body, retry] of bodies) {
            const a = readDoorAnswer(status, body, retry);
            if (a.kind === 'joined') continue;
            expect(doorMessage(a), JSON.stringify(body)).not.toMatch(CODE_RE);
        }
    });
});

describe('a node says whether it has the 12-words door', () => {
    it('only a node that says so outright; one that doesn\'t looks exactly as before', () => {
        expect(wordsDoorOn(readNodeProfile({ profile: 'global', features: { openJoin: true, wordsDoor: true } })?.features)).toBe(true);
        expect(wordsDoorOn(readNodeProfile({ profile: 'global', features: { openJoin: true, wordsDoor: false } })?.features)).toBe(false);
        expect(wordsDoorOn(readNodeProfile({ profile: 'global', features: { openJoin: true } })?.features)).toBe(false);
        expect(wordsDoorOn(readNodeProfile({ profile: 'global', features: { openJoin: true, wordsDoor: 'yes' } })?.features)).toBe(false);
    });
});

describe('the 12-words join, with its door work', () => {
    /** The door's screen: a key for this phone, its work started at once, the name, then the key on the phone and the join. */
    async function joinByWords(name = 'Sam') {
        const key = await joinKeyForThisPhone();
        const run = startWork(key.identity, 'words');
        // Join tapped: the work first, while the member can still leave; then the key goes onto the phone; then the join.
        const ready = await run.solution();
        const identity = await commitJoinKey(key, name);
        const answer = await submitWordsJoin(GLOBAL, identity, name, run);
        return { key, run, ready, identity, answer };
    }

    it('joins with the name and the work alone: no provider, no token, no nonce, no email; every request signed by the joining key', async () => {
        const { key, ready, answer } = await joinByWords();
        expect(ready.kind).toBe('solved');
        expect(answer).toMatchObject({ kind: 'joined', callsign: 'Sam' });
        expect(net.global.joined.get(key.identity.publicKey)).toBe('words');

        const toGlobal = net.sent.filter(s => s.origin === GLOBAL);
        expect(toGlobal.map(s => s.path)).toEqual(['/api/join/work', '/api/join']);
        for (const req of toGlobal) {
            expect(req.headers['X-Public-Key']).toBe(key.identity.publicKey);
            expect(boundSignatureValid({ url: req.url, method: req.method, headers: req.headers, body: req.raw }, key.identity.publicKey)).toBe(true);
        }
        const join = toGlobal[1].body;
        expect(Object.keys(join).sort()).toEqual(['callsign', 'door', 'work']);
        expect(join).toMatchObject({ door: 'words', callsign: 'Sam' });
        expect(join.work.counters).toHaveLength(8);
        // The key was on the phone before the join went (memory brief-guardrails: a key the node may register is on disk first).
        expect((await loadIdentity())?.publicKey).toBe(key.identity.publicKey);
        // Nothing reached a provider or the vault.
        expect(sheets.opened).toEqual([]);
        expect(net.sent.every(s => s.origin === GLOBAL)).toBe(true);
    });

    it('a work refusal (work_expired once): a new challenge, solved, sent again; the member sees no error', async () => {
        net.global.refuseWork = { code: 'work_expired', times: 1 };
        const { answer } = await joinByWords();
        expect(answer.kind).toBe('joined');
        const paths = net.sent.filter(s => s.origin === GLOBAL).map(s => s.path);
        expect(paths).toEqual(['/api/join/work', '/api/join', '/api/join/work', '/api/join']);
    });

    it('twice in a row: then it is said, as a sentence, and the key the door made can come off the phone', async () => {
        net.global.refuseWork = { code: 'work_invalid', times: 2 };
        const { key, answer } = await joinByWords();
        expect(answer).toEqual({ kind: 'work_again', code: 'work_invalid', message: WORK_MESSAGES.work_invalid });
        // Both joins were refused by the node: nothing it signed can have landed.
        expect((await getPendingOnboarding())?.joinsOut).toBe(0);
        expect(await releaseJoinKey(key)).toBe(true);
        expect(await loadIdentity()).toBeNull();
    });

    it('a 12-words door shut here (sign_in_required): said at the work route, before any join is sent', async () => {
        net.global.wordsShut = true;
        const key = await joinKeyForThisPhone();
        const run = startWork(key.identity, 'words');
        const answer = await submitWordsJoin(GLOBAL, key.identity, 'Sam', run);
        expect(answer).toEqual({ kind: 'sign_in_required', message: DOOR_MESSAGES.signInRequired });
        expect(net.sent.filter(s => s.path === '/api/join')).toHaveLength(0);
    });

    it('a ceiling at the join (network_busy, 12 words): the sentence with when, and the sign-in door named', async () => {
        const door = net.global.handle.bind(net.global);
        net.global.handle = (req) => req.path === '/api/join'
            ? { status: 429, body: { code: 'network_busy', door: 'words', window: 'hour', retryAfterSeconds: 900 } }
            : door(req);
        const { answer } = await joinByWords();
        expect(answer.kind).toBe('rate_limited');
        expect(doorMessage(answer as Exclude<DoorAnswer, { kind: 'joined' }>)).toBe(
            'A very large number of 12-words accounts were made from your network in the last hour. Sign in to join now, or try again in 15 minutes.');
    });
});

describe('the sign-in door does the work too, when the door asks for it (from the 30th join an hour from a network)', () => {
    it('at ordinary rates the work route says none, and the join carries none, exactly as before', async () => {
        const key = await joinKeyForThisPhone();
        const run = startWork(key.identity, 'sign-in');
        const r = await signInAtDoor('google', GLOBAL, key.identity);
        if (r.kind !== 'signed_in') throw new Error('no sign-in');
        const identity = await commitJoinKey(key, 'Sam');
        expect(await submitJoin(GLOBAL, identity, 'Sam', r.signin, { work: run })).toMatchObject({ kind: 'joined' });
        const join = net.sent.find(s => s.path === '/api/join')!;
        expect(join.body.work).toBeUndefined();
    });

    it('asked for work: solved with the sign-in, sent with it, and a work refusal doesn\'t spend the sign-in', async () => {
        net.global.workLevel['sign-in'] = 1;
        net.global.refuseWork = { code: 'work_invalid', times: 1 };
        const key = await joinKeyForThisPhone();
        const run = startWork(key.identity, 'sign-in');
        const r = await signInAtDoor('google', GLOBAL, key.identity);
        if (r.kind !== 'signed_in') throw new Error('no sign-in');
        const identity = await commitJoinKey(key, 'Sam');
        expect(await submitJoin(GLOBAL, identity, 'Sam', r.signin, { work: run })).toMatchObject({ kind: 'joined' });
        const joins = net.sent.filter(s => s.path === '/api/join');
        expect(joins).toHaveLength(2);
        expect(joins[1].body.work.counters).toHaveLength(8);
        // The same sign-in both times: one sheet.
        expect(joins[0].body.idToken).toBe(joins[1].body.idToken);
        expect(sheets.opened).toHaveLength(1);
    });

    it('a vault build whose ticket the door refuses: the backstop\'s second join carries new work (the first one\'s was spent)', async () => {
        useVault();
        net.global.workLevel['sign-in'] = 0;
        net.global.refuseTickets = 'ticket_expired';
        const key = await joinKeyForThisPhone();
        const run = startWork(key.identity, 'sign-in');
        const r = await signInAtDoor('google', GLOBAL, key.identity);
        if (r.kind !== 'signed_in') throw new Error('no sign-in');
        expect(r.signin.vaultTicket).toBeTruthy();
        const identity = await commitJoinKey(key, 'Sam');
        expect(await submitJoin(GLOBAL, identity, 'Sam', r.signin, { work: run })).toMatchObject({ kind: 'joined' });
        const joins = net.sent.filter(s => s.path === '/api/join');
        expect(joins).toHaveLength(2);
        expect(joins[0].body.work.challenge).not.toBe(joins[1].body.work.challenge);
    });
});

describe('adding a sign-in later (§2.5): one sign-in, two jobs', () => {
    async function wordsMember(): Promise<BeanPoolIdentity> {
        const key = await joinKeyForThisPhone();
        const run = startWork(key.identity, 'words');
        await run.solution();
        const identity = await commitJoinKey(key, 'Sam');
        expect((await submitWordsJoin(GLOBAL, identity, 'Sam', run)).kind).toBe('joined');
        net.sent.length = 0;
        return identity;
    }

    it('a build without a vault: the link\'s own nonce, and the copy rides in the link, sealed to that sign-in; THIS key and the same words', async () => {
        const member = await wordsMember();
        const answer = await linkSignIn({ url: GLOBAL, identity: member, provider: 'google', phoneLock: null });
        expect(answer).toMatchObject({ kind: 'linked', provider: 'google', enrolment: { enrolledSso: ['google'] } });
        expect(net.global.joined.get(member.publicKey)).toBe('google');
        expect(sheets.opened).toEqual([`google:${net.global.linkNonce}`]);
        const sent = net.sent.map(s => s.path);
        expect(sent).toEqual(['/api/join/link/sso-nonce', '/api/join/link']);
        for (const req of net.sent) expect(boundSignatureValid({ url: req.url, method: req.method, headers: req.headers, body: req.raw }, member.publicKey)).toBe(true);
        const link = net.sent[1].body;
        const opened = await openSeedFromSso(link.recovery.shares[0], 'google', 'google-sub-42');
        expect(Buffer.from(opened.seed).toString('hex')).toBe(Buffer.from(toEd25519Seed(hexToBytes(member.privateKey))).toString('hex'));
        expect(opened.words).toEqual(member.mnemonic);
        if (answer.kind === 'linked') expect(linkedNotice(answer)).toMatch(/usual new-account limits\. If you lose this phone, sign in with Google/);
    });

    it('a vault build: the vault\'s ticket for this key, the sheet once, the link with the ticket, then the copy at the vault', async () => {
        useVault();
        const member = await wordsMember();
        const answer = await linkSignIn({ url: GLOBAL, identity: member, provider: 'google', phoneLock: null });
        expect(answer).toMatchObject({ kind: 'linked', enrolment: { enrolledSso: ['google'] } });
        expect(sheets.opened).toHaveLength(1);
        const link = net.sent.find(s => s.path === '/api/join/link')!;
        expect(typeof link.body.vaultTicket).toBe('string');
        expect(link.body.recovery).toBeUndefined();
        expect(net.vault.copiesOf(member.publicKey)).toHaveLength(1);
        // Global never gets a copy in a vault build.
        expect(JSON.stringify(net.sent.filter(s => s.origin === GLOBAL).map(s => s.body))).not.toMatch(/shares|clientCopy/);
    });

    it('the backstop: a door that won\'t take the vault\'s ticket gets the sheet once more with its own nonce; linked, without a copy', async () => {
        useVault();
        const member = await wordsMember();
        net.global.refuseTickets = 'ticket_expired';
        const notices: string[] = [];
        const answer = await linkSignIn({ url: GLOBAL, identity: member, provider: 'google', phoneLock: null, onSignInAgain: n => notices.push(n) });
        expect(answer).toMatchObject({ kind: 'linked', enrolment: null });
        expect(sheets.opened).toHaveLength(2);
        expect(sheets.opened[1]).toBe(`google:${net.global.linkNonce}`);
        expect(notices).toEqual(['Checking your sign-in another way…']);
        if (answer.kind === 'linked') expect(linkedNotice(answer)).toMatch(/your 12 words are still the way/);
    });

    it('every refusal in words, and nothing changed: a sign-in already someone\'s, a removed member\'s, a second link, not a member', async () => {
        const member = await wordsMember();
        net.global.takenSignIns.add('google:google-sub-42');
        const taken = await linkSignIn({ url: GLOBAL, identity: member, provider: 'google', phoneLock: null });
        expect(taken).toEqual({ kind: 'refused', reason: 'already_joined', message: LINK_MESSAGES.already_joined.replace('{provider}', 'Google') });
        expect(net.global.joined.get(member.publicKey)).toBe('words');

        net.global.removedSignIns.add('facebook:fb-sub-9');
        const removed = await linkSignIn({ url: GLOBAL, identity: member, provider: 'facebook', phoneLock: null });
        expect(removed).toMatchObject({ kind: 'refused', reason: 'removed' });
        expect(net.global.joined.get(member.publicKey)).toBe('words');

        expect((await linkSignIn({ url: GLOBAL, identity: member, provider: 'apple', phoneLock: null })).kind).toBe('linked');
        const again = await linkSignIn({ url: GLOBAL, identity: member, provider: 'google', phoneLock: null });
        expect(again).toMatchObject({ kind: 'refused', reason: 'already_linked' });

        const stranger = await draftIdentity();
        expect(await linkSignIn({ url: GLOBAL, identity: stranger, provider: 'google', phoneLock: null })).toMatchObject({ kind: 'refused', reason: 'not_a_member' });
    });

    it('the phone\'s lock not passed: nothing starts, nothing is sent', async () => {
        const member = await wordsMember();
        await expect(linkSignIn({ url: GLOBAL, identity: member, provider: 'google', phoneLock: async () => false })).rejects.toMatchObject({ reason: 'cancelled' });
        expect(net.sent).toHaveLength(0);
        expect(sheets.opened).toHaveLength(0);
    });

    it('each link refusal reads as a sentence, never a code; Retry-After as "try again in N minutes"', () => {
        const codes: [number, string | undefined, LinkRefusal][] = [
            [409, 'already_joined', 'already_joined'], [403, 'removed', 'removed'], [409, 'not_words_member', 'not_words_member'],
            [409, 'already_linked', 'already_linked'], [403, 'not_a_member', 'not_a_member'], [503, 'door_key_missing', 'door_key_missing'],
            [503, 'sign_in_unavailable', 'sign_in_unavailable'], [404, 'invite_only', 'door_closed'], [401, 'sign_in', 'sign_in_again'],
            [401, 'ticket_used', 'sign_in_again'], [503, 'link_failed', 'try_again'], [400, 'recovery_invalid', 'try_again'],
        ];
        for (const [status, code, reason] of codes) {
            const a = readLinkAnswer(status, { code, error: 'node text' }, 'google');
            expect(a, String(code)).toMatchObject({ kind: 'refused', reason });
            if (a.kind === 'refused') {
                expect(a.message).not.toMatch(CODE_RE);
                expect(a.message).not.toContain('{');
            }
        }
        const busy = readLinkAnswer(429, { error: 'Too many attempts. Try again in 200s' }, 'google', 200);
        expect(busy).toMatchObject({ reason: 'rate_limited', message: 'There were too many tries in a short time, so nothing was added. Please try again in 4 minutes.' });
    });

    // The node's code read for its own keys only (own-key-lookups.test.ts's table): Object.prototype's names are no code of
    // ours, so the answer goes by its status, as any code this build doesn't know (it threw in sentence() before).
    it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf'])('a node code "%s" reads as an unknown code, by its status', (code) => {
        expect(readLinkAnswer(503, { code, error: 'node text' }, 'google')).toMatchObject({ kind: 'refused', reason: 'try_again' });
        expect(readLinkAnswer(401, { code, error: 'node text' }, 'google')).toMatchObject({ kind: 'refused', reason: 'sign_in_again' });
    });
});

describe('a removed or replaced account adding a sign-in (PR #1452 review, finding 4), and a suspended one (#1454 finding 2)', () => {
    it('account_closed and key_invalidated: their own sentences; never "try again later", which can\'t work', () => {
        const closed = readLinkAnswer(403, { error: 'This account was closed here.', code: 'account_closed' }, 'google');
        expect(closed).toMatchObject({ kind: 'refused', reason: 'account_closed' });
        const replaced = readLinkAnswer(403, { error: 'This key was replaced.', code: 'key_invalidated' }, 'google');
        expect(replaced).toMatchObject({ kind: 'refused', reason: 'key_invalidated' });
        for (const a of [closed, replaced]) {
            if (a.kind !== 'refused') continue;
            expect(a.message).not.toMatch(/try again/i);
            expect(a.message).not.toMatch(CODE_RE);
            expect(a.message).toMatch(/Nothing was changed/);
        }
        if (closed.kind === 'refused') expect(closed.message).toMatch(/closed/);
        if (replaced.kind === 'refused') expect(replaced.message).toMatch(/replaced/);
    });

    it('not an active member (a suspended account): said so, never "try again later"', () => {
        const a = readLinkAnswer(403, { error: 'Only an active member of this community can add a sign-in here.', code: 'not_a_member' }, 'google');
        expect(a).toMatchObject({ kind: 'refused', reason: 'not_a_member' });
        if (a.kind === 'refused') {
            expect(a.message).toMatch(/suspended/);
            expect(a.message).not.toMatch(/try again later/i);
        }
    });
});

/**
 * #1454 review, inline finding 2 (your-12-words.md:64): "Add a sign-in" existed only on the phone where the 12-words join
 * was made, because the card read a record that only that join writes. A member who restores their 12-words account on
 * another phone got no card and no Add a sign-in anywhere. The node's own word decides now, as the web app's does:
 * `GET /api/community/me` says `probation.rules: 'words'` for a member who came in with 12 words and has added no
 * sign-in.
 */
describe('"Add a sign-in" on any phone holding a 12-words account: the node\'s word decides (#1454 review, finding 2)', () => {
    const HOUR = 60 * 60 * 1000;
    const joined = Date.parse('2026-10-01T00:00:00.000Z');
    /** The node's /api/community/me: `rules` and the join's end of new-account limits (7 days by 12 words). */
    function nodeSays(answer: { status: number; body?: unknown } | 'offline') {
        const seen: { method: string; path: string; signedBy?: string }[] = [];
        globalThis.fetch = vi.fn(async (url: any, init: any) => {
            seen.push({ method: init?.method ?? 'GET', path: new URL(String(url)).pathname, signedBy: init?.headers?.['X-Public-Key'] });
            if (answer === 'offline') throw new TypeError('Network request failed');
            return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status });
        }) as any;
        return seen;
    }
    const words = { status: 200, body: { probation: { rules: 'words', ageEndsAt: new Date(joined + 168 * HOUR).toISOString(), endsWhen: { hours: 168, keptPosts: 3 } } } };
    const ordinary = { status: 200, body: { probation: { rules: 'ordinary', ageEndsAt: null, endsWhen: { hours: 72, keptPosts: 3 } } } };

    it('asks the node, signed by the account\'s own key: words, a sign-in already, or no word at all', async () => {
        const member = await draftIdentity();
        const seen = nodeSays(words);
        expect(await askOneWayBackStanding(GLOBAL, member)).toEqual({ words: true, joinedAt: joined });
        expect(seen).toEqual([{ method: 'GET', path: '/api/community/me', signedBy: member.publicKey }]);
        nodeSays(ordinary);
        expect(await askOneWayBackStanding(GLOBAL, member)).toEqual({ words: false, joinedAt: null });
        // No word: offline, a refusal (not a member there), or an older node that doesn't say.
        nodeSays('offline');
        expect(await askOneWayBackStanding(GLOBAL, member)).toBeNull();
        // Not a member there (a guest): the node's own word, kept by the card like any answer (re-review finding 3).
        nodeSays({ status: 403, body: { error: 'Read access requires a member identity' } });
        expect(await askOneWayBackStanding(GLOBAL, member)).toBe('not_member');
        nodeSays({ status: 200, body: { probation: { onProbation: false } } });
        expect(await askOneWayBackStanding(GLOBAL, member)).toBeNull();
    });

    it('a 12-words account restored on another phone (no record here): the card, from the node\'s word, with Add a sign-in', async () => {
        const member = await draftIdentity();
        expect(await readOneWayBack(member.publicKey)).toBeNull();
        const record = await oneWayBackFromNode(member.publicKey, GLOBAL, { words: true, joinedAt: joined }, joined + 30 * HOUR);
        expect(record).toEqual({ url: GLOBAL, joinedAt: joined });
        expect(oneWayBackPlace(record, joined + 30 * HOUR)).toBe('card');
        // Kept, so putting it away holds on this phone too.
        expect(await readOneWayBack(member.publicKey)).toEqual({ url: GLOBAL, joinedAt: joined });
    });

    it('a sign-in added elsewhere (the web, another phone): the node says so, and the card goes here too, for good', async () => {
        const member = await draftIdentity();
        await startOneWayBack(member.publicKey, GLOBAL, joined);
        const record = await oneWayBackFromNode(member.publicKey, GLOBAL, { words: false, joinedAt: null });
        expect(oneWayBackPlace(record, joined + HOUR)).toBe('none');
        expect((await readOneWayBack(member.publicKey))?.done).toBe('linked');
        // And a member who never joined by words, with no record: a done record, so the phone stops asking (re-review 3).
        const other = await draftIdentity();
        expect(oneWayBackPlace(await oneWayBackFromNode(other.publicKey, GLOBAL, { words: false, joinedAt: null }), joined)).toBe('none');
        expect((await readOneWayBack(other.publicKey))?.done).toBe('linked');
    });

    it('the phone thought a sign-in was added, the node says not: the node is right, and the card is back', async () => {
        const member = await draftIdentity();
        await startOneWayBack(member.publicKey, GLOBAL, joined);
        await finishOneWayBack(member.publicKey, 'linked');
        const record = await oneWayBackFromNode(member.publicKey, GLOBAL, { words: true, joinedAt: joined });
        expect(record?.done).toBeUndefined();
        expect(oneWayBackPlace(record, joined + HOUR)).toBe('card');
        // "I still have my 12 words" stays the member's own while the node says 12 words: Settings keeps the sign-in
        // offered, quietly. A sign-in added later, anywhere, wins over it (re-review, finding 1).
        await finishOneWayBack(member.publicKey, 'checked');
        expect((await oneWayBackFromNode(member.publicKey, GLOBAL, { words: true, joinedAt: joined }))?.done).toBe('checked');
        expect((await oneWayBackFromNode(member.publicKey, GLOBAL, { words: false, joinedAt: null }))?.done).toBe('linked');
        // And from this phone: a link over "checked" is linked.
        const local = await draftIdentity();
        await startOneWayBack(local.publicKey, GLOBAL, joined);
        await finishOneWayBack(local.publicKey, 'checked');
        await finishOneWayBack(local.publicKey, 'linked');
        expect((await readOneWayBack(local.publicKey))?.done).toBe('linked');
        // Never the other way round.
        await finishOneWayBack(local.publicKey, 'checked');
        expect((await readOneWayBack(local.publicKey))?.done).toBe('linked');
    });

    it('no word from the node (offline, an older node): the phone\'s own record, as before', async () => {
        const member = await draftIdentity();
        expect(await oneWayBackFromNode(member.publicKey, GLOBAL, null)).toBeNull();
        await startOneWayBack(member.publicKey, GLOBAL, joined);
        expect(await oneWayBackFromNode(member.publicKey, GLOBAL, null)).toEqual({ url: GLOBAL, joinedAt: joined });
    });

    it('the key vault keeps a copy: the node\'s 12 words start no record here (re-review, finding 2)', async () => {
        const member = await draftIdentity();
        const record = await oneWayBackFromNode(member.publicKey, GLOBAL, { words: true, joinedAt: joined }, joined + HOUR, { vaultCopy: true });
        expect(record).toEqual({ url: GLOBAL, joinedAt: joined });
        expect(await readOneWayBack(member.publicKey)).toBeNull();
    });

    it('when the card asks (re-review, finding 3): never once linked; never from another community once done; else every 30 minutes', () => {
        const words: OneWayBack = { url: GLOBAL, joinedAt: 0 };
        const t = 10 * ONE_WAY_BACK_ASK_EVERY_MS;
        const asked = (ago: number, answer: 'words' | 'ordinary' | 'not_member' | 'none' = 'words') => ({ at: t - ago, answer });
        expect(oneWayBackAskNow({ ...words, done: 'linked' }, true, null, t)).toBe('never');
        expect(oneWayBackAskNow({ ...words, done: 'linked' }, true, null, t, true)).toBe('never');
        expect(oneWayBackAskNow({ ...words, done: 'checked' }, false, null, t)).toBe('never');
        expect(oneWayBackAskNow(null, false, null, t)).toBe('never');
        expect(oneWayBackAskNow({ ...words, done: 'checked' }, true, null, t)).toBe('ask');
        expect(oneWayBackAskNow(words, false, null, t)).toBe('ask');
        expect(oneWayBackAskNow(null, true, asked(ONE_WAY_BACK_ASK_EVERY_MS - 1, 'not_member'), t)).toBe('kept');
        expect(oneWayBackAskNow(null, true, asked(ONE_WAY_BACK_ASK_EVERY_MS, 'not_member'), t)).toBe('ask');
        expect(oneWayBackAskNow(words, true, asked(60_000, 'none'), t)).toBe('kept');
        expect(oneWayBackAskNow(words, true, asked(60_000), t, true)).toBe('ask');
        // A phone clock set back past the last ask: asked again rather than trusted for ever.
        expect(oneWayBackAskNow(words, true, { at: t + 3600_000, answer: 'words' }, t)).toBe('ask');
        expect(standingFromAsked({ at: 0, answer: 'not_member' })).toBeNull();
        expect(standingFromAsked({ at: 0, answer: 'ordinary' })).toEqual({ words: false, joinedAt: null });
    });

    it('asked only where it is about: the record\'s community, else the global community when it is the one in use', () => {
        expect(oneWayBackCommunity({ url: GLOBAL, joinedAt: 0 }, 'https://mullum.beanpool.org')).toBe(GLOBAL);
        expect(oneWayBackCommunity(null, GLOBAL)).toBe(GLOBAL);
        expect(oneWayBackCommunity(null, `${GLOBAL}/`)).toBe(GLOBAL);
        expect(oneWayBackCommunity(null, 'https://mullum.beanpool.org')).toBeNull();
        expect(oneWayBackCommunity(null, null)).toBeNull();
    });
});

describe('the "one way back" card (§2.5): until a sign-in is added or the words are checked; back on core\'s schedule (B1)', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const start: OneWayBack = { url: GLOBAL, joinedAt: 0 };

    it('shown from the join until it is put away; then Settings', () => {
        expect(oneWayBackPlace(start, DAY)).toBe('card');
        const away = dismissedOneWayBack(start, DAY);
        expect(oneWayBackPlace(away, 2 * DAY)).toBe('settings');
    });

    it('a first post no longer brings it back: the first Beans do, once', () => {
        const away = dismissedOneWayBack(start, DAY);
        expect(oneWayBackPlace(away, 2 * DAY, { holds: true })).toBe('settings');
        const beans: OneWayBack = { ...away, beansAt: 2 * DAY };
        expect(oneWayBackPlace(beans, 2 * DAY, { balance_c: 500 })).toBe('card');
        expect(oneWayBackPlace(dismissedOneWayBack(beans, 3 * DAY), 4 * DAY, { balance_c: 500 })).toBe('settings');
    });

    it('back at 30 days, then every 90 days while there is something to lose, and never ends for good while there is', () => {
        let r = dismissedOneWayBack(start, DAY);
        expect(oneWayBackPlace(r, 30 * DAY - 1)).toBe('settings');
        expect(oneWayBackPlace(r, 30 * DAY)).toBe('card');
        r = dismissedOneWayBack(r, 30 * DAY);
        expect(oneWayBackPlace(r, 365 * DAY)).toBe('settings');
        expect(oneWayBackPlace(r, 120 * DAY, { holds: true })).toBe('card');
        r = dismissedOneWayBack(r, 120 * DAY);
        expect(oneWayBackPlace(r, 209 * DAY, { holds: true })).toBe('settings');
        expect(oneWayBackPlace(r, 210 * DAY, { holds: true })).toBe('card');
    });

    it('done (a sign-in added, or the words checked): never again, anywhere', async () => {
        expect(oneWayBackPlace({ ...start, done: 'linked' }, 0)).toBe('none');
        expect(oneWayBackPlace({ ...start, done: 'checked' }, 30 * DAY, { holds: true })).toBe('none');
        expect(oneWayBackPlace(null, 0)).toBe('none');

        const key = 'b'.repeat(64);
        await startOneWayBack(key, GLOBAL, 1000);
        expect(await readOneWayBack(key)).toEqual({ url: GLOBAL, joinedAt: 1000 });
        // A second join (or a restart) never restarts it.
        await startOneWayBack(key, GLOBAL, 5000);
        expect((await readOneWayBack(key))?.joinedAt).toBe(1000);
        await dismissOneWayBack(key, 2000);
        expect((await readOneWayBack(key))?.dismissedAt).toBe(2000);
        await finishOneWayBack(key, 'checked');
        expect(oneWayBackPlace(await readOneWayBack(key), 30 * DAY, { holds: true })).toBe('none');
        // Per account: another key on the phone has none.
        expect(await readOneWayBack('c'.repeat(64))).toBeNull();
    });
});

describe('the screens are wired to what is tested above (the screens can\'t render here: vitest.config.ts)', () => {
    const src = (rel: string) => fs.readFileSync(path.resolve(__dirname, '../..', rel), 'utf-8');
    const between = (s: string, from: string, to: string) => {
        const a = s.indexOf(from);
        const b = s.indexOf(to, a + from.length);
        expect(a, from).toBeGreaterThanOrEqual(0);
        return s.slice(a, b < 0 ? undefined : b);
    };

    it('a node without the 12-words door: the door looks exactly as before, the sign-in alone (both door screens)', () => {
        expect(src('app/welcome.tsx')).toMatch(/const words = wordsDoorOn\(check\.profile\.features\);\s*setWordsDoor\(words\);\s*setGlobalPhase\(words \? 'choose' : 'signIn'\);/);
        expect(src('app/join-open-door.tsx')).toMatch(/const words = wordsDoorOn\(check\.profile\.features\);\s*setWordsDoor\(words\);\s*setPhase\(words \? 'choose' : 'signIn'\);/);
    });

    it('the work starts as the door opens (the two choices), with the key the join is signed by', () => {
        const welcome = src('app/welcome.tsx');
        expect(between(welcome, "if (mode !== 'globalJoin' || globalPhase !== 'choose') return;", '}, [mode, globalPhase]);'))
            .toMatch(/joinKeyForThisPhone\(globalKey\)[\s\S]*doorWork\.start\(GLOBAL_NODE_URL, key\.identity, 'words'\)/);
        // The door screen reads its key once, as it opens (since S2: the phone's own, or one it made in memory with no
        // account), and the work starts for that key when the two choices show. Before S2 the choices' effect read
        // accountKeyForDoor() itself.
        const door = src('app/join-open-door.tsx');
        expect(between(door, '// Arriving: whose key joins.', '// Read once, as the door opens')).toMatch(/const joining = await keyForDoor\(null\);[\s\S]*setKey\(joining\);/);
        expect(between(door, "if (phase !== 'choose' || !key) return;", '}, [phase, startWork, heldForTap, key]);'))
            .toMatch(/startWork\(doorUrl, key\.identity, 'words'\)/);
    });

    it('the 12-words join: the name check, then the work (Back still works), then the key onto the phone, then the join', () => {
        const join = between(src('app/welcome.tsx'), 'async function handleWordsJoin()', 'async function afterDoorAnswer(');
        const order = ['checkNameAtDoor(', 'await workPastCheck(run, leave.signal, doorCheck.ask)', 'joinSendingRef.current = true', 'commitJoinKey(key, name)', 'submitWordsJoin('].map(s => join.indexOf(s));
        expect(order.every(i => i >= 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
    });

    it('"Choose another way" while the work finishes: the step stops waiting and drops its spinner at once (PR #1452 review, finding 2)', () => {
        // The wait for the work ends when the member leaves (use-door-work.test.ts measures solutionUnlessLeft), and the way
        // out clears `loading`, so the two choices and Back to Home are enabled on the screen it draws.
        const welcome = src('app/welcome.tsx');
        expect(between(welcome, 'async function handleWordsJoin()', 'async function afterDoorAnswer(')).not.toContain('await run.solution()');
        expect(between(welcome, 'function signInAgainAtDoor()', 'function chooseWordsAtDoor()')).toMatch(/nameCheckRef\.current\?\.abort\(\);\s*setLoading\(false\);/);
        const account = src('app/join-open-door.tsx');
        const words = between(account, 'async function handleWordsJoin()', 'async function afterAnswer(');
        expect(words).toContain('await workPastCheck(run, stop.signal, doorCheck.ask)');
        expect(words).not.toContain('await run.solution()');
        expect(between(account, 'function signInAgain()', 'async function ')).toMatch(/nameCheckRef\.current\?\.abort\(\);\s*setLoading\(false\);/);
    });

    it('the existing-account join by words asks no lock and writes no key: no sign-in, so no copy', () => {
        const join = between(src('app/join-open-door.tsx'), 'async function handleWordsJoin()', 'async function afterAnswer(');
        expect(join).not.toMatch(/authenticateUser|commitJoinKey|importIdentity|keepJoinedIdentity/);
        // The phone's own account joins as it is; only a key this door made (S2, a phone with no account) is written, at Join.
        expect(join).toContain('const joining = account.createdHere ? await commitOpenDoorKey(doorUrl, account, typed) : account.identity;');
        expect(join).toMatch(/submitWordsJoin\(doorUrl, joining, typed, run, /);
    });

    it('the way back for a 12-words member: Link a sign-in opens the door\'s sheet; the words note with the words, before the tickbox', () => {
        const backup = between(src('app/welcome.tsx'), "if (mode === 'seedBackup' && pendingIdentity)", "if (mode === 'ownerCard' && pendingIdentity)");
        // Two tiles (onboarding S4, design §3.1 E): Link a sign-in first. In by 12 words it opens the door's own sheet
        // (utils/join-link.ts), a claim's the sign-in sheet at its community, never the vault's panel.
        expect(backup).toMatch(/const openSignIn = \(\) => \{\s*if \(!wordsMember\) return setSignInOpen\(true\);\s*if \(joinFlow !== 'claim'\) return setShowLinkSheet\(true\);/);
        const tile = backup.indexOf("title={t('Link a sign-in')}");
        // The note takes the screen's light/dark tokens (utils/onboarding-colors.ts), and comes with the words it is about.
        expect(backup).toContain('{wordsMember && <WordsBackupNote colors={colors} />}');
        const note = backup.indexOf('<WordsBackupNote colors={colors} />');
        const grid = backup.indexOf('pendingWords.map(');
        const tick = backup.indexOf("I've saved these words");
        expect(tile).toBeGreaterThan(-1);
        expect(note).toBeGreaterThan(tile);
        expect(grid).toBeGreaterThan(note);
        expect(tick).toBeGreaterThan(grid);
        // "Add a sign-in" only where the community keeps no copies: there a sign-in is no way back, so it is no tile.
        expect(backup).toMatch(/\{wordsMember && Platform\.OS !== 'web' && backupCopiesAt === 'none' && \(/);
        expect(backup).not.toContain('WORDS_BACKUP_TEXT.addSignIn');
        // The phone's lock for a key the join didn't make, as the protection sheet asks it.
        expect(backup).toMatch(/<LinkSignInSheet[\s\S]*askPhoneLock=\{!pendingWordsAreNew\}/);
    });

    it('"+ ADD POST" steps aside while the card\'s actions rest under it; the actions stay full width (re-review, finding 4)', () => {
        // The landing screen is Home since H2: its button steps aside for the card's actions (and every card's, Find your
        // community's included since H4 moved that card from the Market to Home). The Market draws neither card now, so
        // its button has nothing to step aside for.
        const home = src('app/(tabs)/index.tsx');
        expect(home).toMatch(/\{!fabAside && \(\s*<FloatingAddButton label=\{t\('Add a post'\)\}/);
        expect(home).toMatch(/onActionsAt=\{at => band\.report\('safety:actions', at\)\}/);
        expect(src('components/home/FindCommunityBody.tsx')).toMatch(/<FabAware id="find:actions"/);
        const market = src('app/(tabs)/market.tsx');
        expect(market).toMatch(/\{!categoryPanel\.open && \(\s*<FloatingAddButton/);
        expect(market).not.toMatch(/FindCommunity|fabAside/);
        const card = src('components/OneWayBackCard.tsx');
        expect(card).not.toMatch(/marginRight|clearOfFab/);
        expect(card).toMatch(/measureInWindow\?\.\(\(_x, y, _w, h\) => \{\s*if \(h > 0\) reportAt\.current\?\.\(\{ top: y, bottom: y \+ h \}\);/);
    });

    it('the card is on the landing screen and, while nothing is kept, at the top of Settings; its quiet sign-in is on "Your way back in"', () => {
        // Home, the landing screen since H2 (app/(tabs)/index.tsx); the Market no longer draws it.
        expect(src('app/(tabs)/index.tsx')).toMatch(/<OneWayBackCard\s+place="landing"/);
        expect(src('app/(tabs)/market.tsx')).not.toContain('<OneWayBackCard');
        expect(src('app/(tabs)/settings.tsx')).toMatch(/wayBackNow\?\.kind === 'nothing' && \(\s*<OneWayBackCard place="settings" /);
        expect(src('app/(tabs)/settings.tsx')).toContain('<OneWayBackCard place="screen" colors={colors} onLinked={() => { void fetchProtectionStatus(true); }} />');
        // A 12-words join starts it; a sign-in join never does.
        expect(src('app/welcome.tsx')).toContain("if (way === 'words') await startOneWayBack(identity.publicKey, GLOBAL_NODE_URL);");
    });
});
