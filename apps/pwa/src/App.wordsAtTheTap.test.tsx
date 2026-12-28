/**
 * The 12 words on the web, before the tap that asks for them and after it (slice AS5: Settings → Your way back in). The whole App,
 * its account in an in-memory IndexedDB, and the real Settings. Everything the page is handed by the store's readers
 * (lib/identity.ts), sends, logs, keeps beside the account or draws is read: not one of the words is in any of it until Show my
 * 12 words is tapped, and none is drawn once the screen is hidden, left or covered.
 *
 * IndexedDB gives a row whole, and the account's row holds its words beside its key: the read itself drops them
 * (lib/without-words.ts), so what is recorded here is everything that gets past it.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { App } from './App';
import { generateIdentity, importIdentity, type BeanPoolIdentity } from './lib/identity';
import { memoryIndexedDB, type MemoryIndexedDB } from './lib/memory-indexeddb';
import { forgetWordsSaidForTests } from './lib/words-kept';
import { backInSettings, openSettingsSection } from './lib/settings-nav.test-support';

window.matchMedia ??= ((query: string) => ({
    matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
})) as typeof window.matchMedia;

/** Everything lib/identity.ts answered the page with, and how often it was asked for the words. */
const handed = vi.hoisted(() => ({ out: [] as string[], words: 0 }));
vi.mock('./lib/identity', async (original) => {
    const real = await original<Record<string, unknown>>();
    const note = (name: string, value: unknown) => { handed.out.push(`${name}: ${JSON.stringify(value) ?? ''}`); return value; };
    const isPlain = (f: unknown) => typeof f === 'function' && !/^class\b/.test(Function.prototype.toString.call(f));
    return Object.fromEntries(Object.entries(real).map(([name, f]) => [name, !isPlain(f) ? f : (...args: unknown[]) => {
        if (name === 'getMnemonic') handed.words += 1;
        const answer = (f as (...a: unknown[]) => unknown)(...args);
        return answer instanceof Promise ? answer.then((v) => note(name, v)) : note(name, answer);
    }]));
});

vi.mock('./components/InstallPrompt', async (original) => ({ ...(await original<typeof import('./components/InstallPrompt')>()), InstallPrompt: () => null }));
vi.mock('./components/SyncStatus', () => ({ SyncStatus: () => null }));
vi.mock('./lib/sync', () => ({
    connectToAnchor: vi.fn(), onSyncActivity: vi.fn(() => () => {}), onSystemAnnouncement: vi.fn(() => () => {}), onSocketOpen: vi.fn(() => () => {}),
}));
vi.mock('./pages/HomePage', () => ({
    HomePage: ({ identity, onSeeWords }: { identity: BeanPoolIdentity; onSeeWords?: () => void }) => {
        handed.out.push(`HomePage: ${JSON.stringify(identity)}`);
        return <div data-testid="home-page"><button onClick={onSeeWords}>Home: Show my 12 words</button></div>;
    },
}));
vi.mock('./pages/PublicProfilePage', () => ({ PublicProfilePage: () => <div data-testid="profile-overlay" /> }));

/** Not real words, so nothing the app itself says can be taken for one. */
const WORDS = Array.from({ length: 12 }, (_, i) => `zqtest${String.fromCharCode(97 + i)}q`);
let idb: MemoryIndexedDB;
let sent: string[];
let logged: string[];

beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    forgetWordsSaidForTests();
    idb = memoryIndexedDB();
    vi.stubGlobal('indexedDB', idb);
    sent = [];
    logged = [];
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
        vi.spyOn(console, level).mockImplementation((...args) => { logged.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a) ?? String(a))).join(' ')); });
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = String(input);
        sent.push(`${url} ${JSON.stringify(init.headers ?? {})} ${String(init.body ?? '')}`);
        const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
        if (url.includes('/api/community/membership/')) return json({ isMember: true, callsign: 'Bea' });
        if (url.includes('/api/recovery/shares/status')) return json({ enrolledSso: [] });
        return new Response('{}', { status: 404 });
    }));
    await importIdentity({ ...(await generateIdentity('Bea')), mnemonic: WORDS });
    handed.out = [];
    handed.words = 0;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** The page as it stands: its words, its attributes, and what its boxes hold. */
const drawn = () => [document.documentElement.outerHTML, ...[...document.querySelectorAll('input, textarea')].map((e) => (e as HTMLInputElement).value)].join('\n');
const kept = () => [localStorage, sessionStorage].flatMap((s) => Array.from({ length: s.length }, (_, i) => `${s.key(i)}=${s.getItem(s.key(i)!)}`));
const wordsIn = (text: string) => WORDS.filter((w) => text.includes(w)).length;
const everywhere = () => ({ handed: wordsIn(handed.out.join('\n')), sent: wordsIn(sent.join('\n')), logged: wordsIn(logged.join('\n')), kept: wordsIn(kept().join('\n')), drawn: wordsIn(drawn()) });
const NOWHERE = { handed: 0, sent: 0, logged: 0, kept: 0, drawn: 0 };

const cog = () => within(document.querySelector('aside') as HTMLElement).getByTestId('sidebar-settings');
async function wayBack() {
    render(<App />);
    await screen.findByTestId('home-page');
    fireEvent.click(cog());
    await screen.findByTestId('settings-index');
    openSettingsSection('account');
    fireEvent.click(await screen.findByTestId('settings-way-back'));
    await waitFor(() => expect(screen.getByTestId('way-back-sign-in')).toHaveTextContent('Not connected'));
}
const show = async () => {
    fireEvent.click(screen.getByTestId('way-back-show'));
    await screen.findByTestId('seed-words');
};

describe('before the tap', () => {
    it('the app opened, Home, Settings and the screen itself: the store is read, and not one word is handed on, sent, logged, kept or drawn', async () => {
        await wayBack();
        // Read many times over (the app opening, every signed ask), and the words still in the store.
        expect(handed.out.some((o) => o.startsWith('loadIdentity:') && o.includes('"hasWords":true'))).toBe(true);
        expect((idb.peek('beanpool-identity', 'keys', 'sovereign-identity') as BeanPoolIdentity).mnemonic).toEqual(WORDS);
        expect(handed.words).toBe(0);
        expect(everywhere()).toEqual(NOWHERE);
    });

    it('every other screen of Settings, the sign-out sheet and the delete panel too', async () => {
        await wayBack();
        fireEvent.click(screen.getByRole('button', { name: '← Back to Settings' }));
        fireEvent.click(await screen.findByTestId('settings-my-key-code'));
        await screen.findByTestId('my-key-code');
        backInSettings();
        backInSettings();
        openSettingsSection('leaving');
        fireEvent.click(await screen.findByRole('button', { name: /Sign out of this browser/ }));
        await screen.findByTestId('sign-out-show-words');
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        fireEvent.click(await screen.findByRole('button', { name: /Delete my account/ }));
        await screen.findByTestId('delete-account');
        expect(handed.words).toBe(0);
        expect(everywhere()).toEqual(NOWHERE);
    });

    it("Home's Show my 12 words opens the screen with them put away: the tap is the one on it", async () => {
        render(<App />);
        fireEvent.click(await screen.findByText('Home: Show my 12 words'));
        await screen.findByTestId('way-back-screen');
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Your way back in' })).toHaveFocus());
        expect(handed.words).toBe(0);
        expect(everywhere()).toEqual(NOWHERE);
    });
});

describe('after it', () => {
    it('read once, at the tap, and drawn alone: never sent, logged or kept, the tick that they are written down included', async () => {
        await wayBack();
        await show();
        expect(handed.words).toBe(1);
        expect([...screen.getByTestId('seed-words').querySelectorAll('li')].map((li) => li.lastElementChild!.textContent)).toEqual(WORDS);
        fireEvent.click(screen.getByLabelText("I've written them down"));
        await waitFor(() => expect(sent.some((s) => s.includes('"words_kept":true'))).toBe(true));
        expect(everywhere()).toMatchObject({ sent: 0, logged: 0, kept: 0, drawn: 12 });
    });

    const hidden = (state: 'hidden' | 'visible') => { vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state); document.dispatchEvent(new Event('visibilitychange')); };
    it.each([
        ['Hide', () => fireEvent.click(screen.getByTestId('way-back-hide'))],
        ['← Back to Settings', () => fireEvent.click(screen.getByRole('button', { name: '← Back to Settings' }))],
        ['Settings closed', () => fireEvent.click(cog())],
        ['another page opened over it', () => fireEvent.click(within(document.querySelector('aside') as HTMLElement).getByRole('button', { name: /View Profile/ }))],
        ['another tab or app (hidden)', () => act(() => hidden('hidden'))],
        ['the page put away for Back (pagehide)', () => act(() => { window.dispatchEvent(new Event('pagehide')); })],
    ])('gone at once: %s', async (_what, leave) => {
        await wayBack();
        await show();
        expect(wordsIn(drawn())).toBe(12);
        leave();
        // At once: nothing waits for another paint.
        expect(wordsIn(drawn())).toBe(0);
        await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
        expect(wordsIn(drawn())).toBe(0);
        expect(handed.words).toBe(1);
    });

    it('back on the screen, they are still put away until the next tap', async () => {
        await wayBack();
        await show();
        act(() => hidden('hidden'));
        act(() => hidden('visible'));
        expect(wordsIn(drawn())).toBe(0);
        fireEvent.click(screen.getByRole('button', { name: '← Back to Settings' }));
        fireEvent.click(await screen.findByTestId('settings-way-back'));
        await screen.findByTestId('way-back-show');
        expect(wordsIn(drawn())).toBe(0);
        expect(handed.words).toBe(1);
        await show();
        expect(handed.words).toBe(2);
    });
});
