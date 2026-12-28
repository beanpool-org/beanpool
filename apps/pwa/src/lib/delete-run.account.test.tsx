/**
 * THE RULE (review of #3520): a delete only ever acts on the account its dialog is about (lib/delete-run.ts).
 *
 * One table: whose account this browser holds, by when another tab changed it. The browser's own store, signing and clearing
 * are the real ones; only the network, and the browser's push, are stood in for. Every request is read off the wire: who
 * signed it, checked with that key.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519.js';
import { hexToBytes } from '@noble/hashes/utils.js';
import { signedRequestBytes, signedRequestText } from '@beanpool/core';
import { DeleteRunDialog } from '../components/DeleteRunDialog';
import type { WebDeletePlan } from './delete-here';
import { askToDelete, resetDeleteRunForTest, resumeDelete } from './delete-run';
import { generateIdentity, importIdentity, loadPendingJoin, savePendingJoin, wipeIdentity, type BeanPoolIdentity } from './identity';
import { storedAccount } from './stored-account.test-support';
import { memoryIndexedDB } from './memory-indexeddb';
import { hearNodeVersionForTests, resetNodeVersionGateForTests } from './node-version-gate';

const PAGE = window.location.origin;
const RIVERSIDE = 'https://riverside.example';
/** At the last community the key goes; at one the web app was pointed at, the page's own community keeps it. */
const LAST: WebDeletePlan = { kind: 'last', here: PAGE };
const ONE_OF_TWO: WebDeletePlan = { kind: 'this-one', here: RIVERSIDE, keeps: { url: PAGE, membership: 'member' } };

type Stored = 'same' | 'another' | 'none';
let kim: BeanPoolIdentity;
let lee: BeanPoolIdentity;
let mia: BeanPoolIdentity;

/** Who signed each delete that reached the network. */
let signed: string[];
/** The browser's own push subscription ended. */
let unsubscribe: ReturnType<typeof vi.fn>;
/** What the community answers a delete with, and what happens on the way. */
let purge: () => Promise<Response>;
let onVersionRead: () => Promise<void>;
let onLetGo: () => Promise<void>;

const YES = async () => new Response(JSON.stringify({ ok: true }), { status: 200 });
const LOST = async (): Promise<Response> => { throw new TypeError('Failed to fetch'); };

function signerOf(url: string, init: RequestInit): string {
    const h = init.headers as Record<string, string>;
    const who = [kim, lee, mia].find((i) => i.publicKey === h['X-Public-Key']);
    if (!who) return 'nobody';
    const { hostname, pathname } = new URL(url);
    const text = signedRequestText({ host: hostname, method: String(init.method), path: pathname, timestamp: h['X-Timestamp'], nonce: h['X-Nonce'], body: String(init.body) });
    const ok = ed25519.verify(Uint8Array.from(atob(h['X-Signature']), (c) => c.charCodeAt(0)), signedRequestBytes(text), hexToBytes(who.publicKey));
    return ok ? who.callsign : 'forged';
}

beforeAll(async () => { [kim, lee, mia] = await Promise.all(['Kim', 'Lee', 'Mia'].map(generateIdentity)); });
beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    resetNodeVersionGateForTests();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    signed = [];
    purge = YES;
    onVersionRead = async () => {};
    onLetGo = async () => {};
    unsubscribe = vi.fn(async () => true);
    Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: { getRegistrations: async () => [], getRegistration: async () => ({ pushManager: { getSubscription: async () => ({ unsubscribe }) } }) },
    });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = new URL(String(input), PAGE);
        if (url.pathname === '/api/member/purge') { signed.push(signerOf(url.href, init)); return purge(); }
        if (url.pathname === '/api/community/health') { await onVersionRead(); return new Response(JSON.stringify({ version: '1.4.0' }), { status: 200 }); }
        if (url.pathname === '/api/web-push') await onLetGo();
        return new Response('{}', { status: 200 });
    }));
});
afterEach(() => {
    cleanup();
    resetDeleteRunForTest();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

/** Kim's browser: her account, her settings, and her notifications on at the community of `plan`. */
async function kimsBrowser(plan: WebDeletePlan) {
    await importIdentity(kim);
    localStorage.setItem('beanpool-theme-mode', 'dark');
    localStorage.setItem('beanpool_web_push', JSON.stringify([
        { origin: plan.here, publicKey: kim.publicKey, subId: 'e'.repeat(64), pushKey: 'd'.repeat(64), vapidKey: 'v', for: 'member' },
    ]));
    if (plan.kind === 'this-one') localStorage.setItem('bp_node_url', RIVERSIDE);
}

/** Another tab signs Kim out, and Lee in; or nobody, with Mia half way through joining (her key and 12 words are kept here). */
async function anotherTabMakesIt(stored: Stored) {
    if (stored === 'same') return;
    await wipeIdentity();
    unsubscribe.mockClear();
    if (stored === 'another') await importIdentity(lee);
    else await savePendingJoin({ identity: mia, provider: null, nonce: null, startedAt: Date.now(), expiresAt: Date.now() + 600_000, restored: false });
}

/** This browser holds what the other tab left, to the last word, and its settings and push are as they were. */
async function expectNothingGone(stored: Stored, plan: WebDeletePlan) {
    const who = { same: kim, another: lee, none: null }[stored];
    expect(await storedAccount()).toEqual(who);
    if (stored === 'none') expect((await loadPendingJoin())?.identity).toEqual(mia);
    expect(localStorage.getItem('beanpool-theme-mode')).toBe('dark');
    expect(localStorage.getItem('bp_node_url')).toBe(plan.kind === 'this-one' ? RIVERSIDE : null);
    // With nobody signed in, no push is anybody's.
    if (stored !== 'none') expect(unsubscribe).not.toHaveBeenCalled();
}
/** What Kim's panel said would go, went. */
async function expectKimsGone(plan: WebDeletePlan) {
    expect(await storedAccount()).toEqual(plan.kind === 'last' ? null : kim);
    expect(localStorage.getItem('beanpool-theme-mode')).toBe(plan.kind === 'last' ? null : 'dark');
    expect(localStorage.getItem('bp_node_url')).toBeNull();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
}

const read = () => { const box = screen.queryByRole('dialog'); return box && [...box.querySelectorAll('h2, p')].map((el) => el.textContent); };
const answered = () => waitFor(() => expect(read()?.[0]).not.toBe('Deleting…'));
const ask = (plan: WebDeletePlan) => act(async () => { askToDelete(kim, plan); });
const tryAgain = () => act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Try again' })); });

const NOTHING = 'Nothing in this browser changed.';
const OTHER = 'Another account is signed in here now, so nothing was sent. To delete the one you asked about, sign in to it again.';
const OUT = 'This account is signed out here now, so nothing was sent. To delete it, sign in to it again.';

interface Row { when: string; now: Stored; signed: string[]; wiped: boolean; reads: (here: string) => string[] | null }
const deleted = (plan: WebDeletePlan) => (here: string) => ['Account deleted', plan.kind === 'last'
    ? `Your account in ${here} is deleted.` : `Your account in ${here} is deleted. You are still signed in for ${window.location.host}.`];
const still = (here: string) => `An earlier try had no clear answer, so we still can't tell whether your account in ${here} was deleted.`;
const lost = (here: string) => ['No clear answer', `${here} didn't answer, so we can't tell whether your account there was deleted.`, NOTHING, 'Try again. If it was deleted, that finishes it in this browser.'];

/** Typed out: for each moment, each account. `signed`: every delete on the wire, by whose key. */
const rows = (plan: WebDeletePlan): Row[] => [
    { when: 'before the first ask', now: 'same', signed: ['Kim'], wiped: true, reads: deleted(plan) },
    { when: 'before the first ask', now: 'another', signed: [], wiped: false, reads: () => ['Not deleted', OTHER, NOTHING] },
    { when: 'before the first ask', now: 'none', signed: [], wiped: false, reads: () => ['Not deleted', OUT, NOTHING] },
    { when: "while the server's version is read", now: 'same', signed: ['Kim'], wiped: true, reads: deleted(plan) },
    { when: "while the server's version is read", now: 'another', signed: [], wiped: false, reads: () => ['Not deleted', OTHER, NOTHING] },
    { when: "while the server's version is read", now: 'none', signed: [], wiped: false, reads: () => ['Not deleted', OUT, NOTHING] },
    { when: 'before Try again', now: 'same', signed: ['Kim', 'Kim'], wiped: true, reads: deleted(plan) },
    { when: 'before Try again', now: 'another', signed: ['Kim'], wiped: false, reads: (here) => ['No clear answer', OTHER, still(here), NOTHING] },
    { when: 'before Try again', now: 'none', signed: ['Kim'], wiped: false, reads: (here) => ['No clear answer', OUT, still(here), NOTHING] },
    { when: 'while the request is out', now: 'same', signed: ['Kim'], wiped: true, reads: deleted(plan) },
    { when: 'while the request is out', now: 'another', signed: ['Kim'], wiped: false, reads: (here) => ['Account deleted', `Your account in ${here} is deleted.`, 'Another account is signed in here now. It was left as it is.'] },
    { when: 'while the request is out', now: 'none', signed: ['Kim'], wiped: false, reads: (here) => ['Account deleted', `Your account in ${here} is deleted.`] },
    { when: 'between the yes and the wipe', now: 'same', signed: ['Kim'], wiped: true, reads: deleted(plan) },
    { when: 'between the yes and the wipe', now: 'another', signed: ['Kim'], wiped: false, reads: (here) => ['Account deleted', `Your account in ${here} is deleted.`, 'Another account is signed in here now. It was left as it is.'] },
    { when: 'between the yes and the wipe', now: 'none', signed: ['Kim'], wiped: false, reads: (here) => ['Account deleted', `Your account in ${here} is deleted.`] },
    // The page's own account is another by then, or none: the dialog is not theirs.
    { when: 'after a reload', now: 'same', signed: ['Kim'], wiped: false, reads: lost },
    { when: 'after a reload', now: 'another', signed: ['Kim'], wiped: false, reads: () => null },
    { when: 'after a reload', now: 'none', signed: ['Kim'], wiped: false, reads: () => null },
];

/** Each moment: Kim asks, and another tab makes this browser hold `now` just then. */
const MOMENTS: Record<string, (plan: WebDeletePlan, now: Stored) => Promise<void>> = {
    'before the first ask': async (plan, now) => {
        await anotherTabMakesIt(now);
        await ask(plan);
    },
    "while the server's version is read": async (plan, now) => {
        resetNodeVersionGateForTests();
        onVersionRead = () => anotherTabMakesIt(now);
        await ask(plan);
    },
    'before Try again': async (plan, now) => {
        purge = LOST;
        await ask(plan);
        await waitFor(() => expect(read()?.[0]).toBe('No clear answer'));
        purge = YES;
        await anotherTabMakesIt(now);
        await tryAgain();
    },
    'while the request is out': async (plan, now) => {
        purge = async () => { await anotherTabMakesIt(now); return YES(); };
        await ask(plan);
    },
    'between the yes and the wipe': async (plan, now) => {
        onLetGo = () => anotherTabMakesIt(now);
        await ask(plan);
    },
    'after a reload': async (plan, now) => {
        purge = () => new Promise(() => {});
        await ask(plan);
        await waitFor(() => expect(signed).toHaveLength(1));
        await anotherTabMakesIt(now);
        cleanup();
        resetDeleteRunForTest();
        render(<DeleteRunDialog />);
        // As App does: whoever's account the page loads with.
        const loaded = await storedAccount();
        await act(async () => { if (loaded) resumeDelete(loaded); });
    },
};

for (const [where, plan] of [['at the last community', LAST], ['at one the web app was pointed at', ONE_OF_TWO]] as const) {
    describe(`a delete acts on the account its dialog is about, ${where}`, () => {
        // The page's own server is never asked its version.
        const cases = rows(plan).filter((r) => plan.kind === 'this-one' || r.when !== "while the server's version is read");
        it.each(cases)('$when, this browser holds: $now', async ({ when, now, signed: by, wiped, reads }) => {
            await kimsBrowser(plan);
            hearNodeVersionForTests(RIVERSIDE);
            render(<DeleteRunDialog />);
            await MOMENTS[when](plan, now);
            await answered();

            const here = new URL(plan.here).host;
            expect(signed).toEqual(by);
            expect(read()).toEqual(reads(here));
            if (wiped) await expectKimsGone(plan);
            else await expectNothingGone(now, plan);
        });
    });
}

describe('a store that will not open', () => {
    it('may hold another account: nothing is sent, and it says why', async () => {
        await kimsBrowser(LAST);
        render(<DeleteRunDialog />);
        vi.stubGlobal('indexedDB', { open: () => { const req: Record<string, any> = {}; queueMicrotask(() => req.onerror?.()); return req; } });
        await ask(LAST);
        await answered();
        expect(signed).toEqual([]);
        expect(read()).toEqual(['Not deleted', "Couldn't open your account on this browser. Reload the page.", NOTHING]);
    });
});
