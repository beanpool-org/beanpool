/**
 * THE RULE (review of #3520): once a delete has been asked for, it is never out of sight, and its answer is never lost, wherever
 * the member goes; and this browser is cleared only on the community's yes (lib/delete-run.ts, components/DeleteRunDialog.tsx).
 *
 * One table: every way off the page that asked, taken while the delete is out, by every answer. The whole App with the real
 * Settings; the community's answer and this browser's key store are stood in for. jsdom has no layout, so a tap here reaches a
 * button the dialog covers: the rule holds even then.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { App } from './App';
import * as api from './lib/api';
import { resetDeleteRunForTest } from './lib/delete-run';
import * as identityLib from './lib/identity';
import { backInSettings, openSettingsSection } from './lib/settings-nav.test-support';

window.matchMedia = window.matchMedia || vi.fn().mockImplementation(() => ({
    matches: false, media: '', onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
}));

const h = vi.hoisted(() => ({
    /** App's own way in from a notification the member tapped, as the hook is handed it. */
    tapNotification: null as null | ((kind: string, data: Record<string, unknown>) => void),
    announce: null as null | ((a: unknown) => void),
    me: 'me-pk',
}));
vi.mock('./lib/use-web-push-member', () => ({
    useWebPushMember: (_i: unknown, _m: unknown, _l: unknown, onOpen: (kind: string, data: Record<string, unknown>) => void) => {
        h.tapNotification = onOpen;
        return { forged: false, dismissForged: () => {} };
    },
}));
vi.mock('./lib/sync', async (actual) => ({
    ...(await actual<typeof import('./lib/sync')>()),
    connectToAnchor: vi.fn(),
    onSyncActivity: vi.fn(() => () => {}),
    onSystemAnnouncement: vi.fn((cb: (a: unknown) => void) => { h.announce = cb; return () => {}; }),
    onSocketOpen: vi.fn(() => () => {}),
}));
vi.mock('./lib/identity', async (actual) => ({
    ...(await actual<typeof import('./lib/identity')>()),
    loadIdentity: vi.fn(async () => ({ publicKey: h.me, privateKey: '11'.repeat(32), callsign: 'Kim' })),
    loadIdentityStrict: vi.fn(async () => ({ publicKey: h.me, privateKey: '11'.repeat(32), callsign: 'Kim' })),
    wipeIdentity: vi.fn(async () => 'same'),
}));
vi.mock('./lib/api', async (actual) => ({
    ...(await actual<typeof import('./lib/api')>()),
    checkMembership: vi.fn(async () => ({ isMember: true })),
    getMyUnread: vi.fn(async () => ({ unread: 0, requests: 0, asOf: '2026-11-01T00:00:00.000Z' })),
    getMyMarketplaceTransactions: vi.fn(async () => []),
    getCommunityHealth: vi.fn(async () => ({ online: true, version: '1.4.11' })),
    getMyActiveRecoveryCollections: vi.fn(async () => ({ count: 0, collections: [] })),
    getUnseenNotices: vi.fn(async () => []),
    getMemberProfile: vi.fn(async () => ({ publicKey: 'me-pk', avatar: null, bio: '', contact: null })),
    purgeAccountApi: vi.fn(),
}));
vi.mock('./components/InstallPrompt', async (actual) => ({ ...(await actual<typeof import('./components/InstallPrompt')>()), InstallPrompt: () => null }));
vi.mock('./components/SyncStatus', () => ({ SyncStatus: () => null }));
vi.mock('./pages/HomePage', () => ({ HomePage: () => <div data-testid="home-page" /> }));
vi.mock('./pages/LearnPage', () => ({ LearnPage: () => <div data-testid="learn-page" /> }));
vi.mock('./pages/MarketplacePage', () => ({ MarketplacePage: () => <div data-testid="market-page" /> }));

const HERE = window.location.host;
const NOTHING = 'Nothing in this browser changed.';
const TRY_AGAIN = 'Try again. If it was deleted, that finishes it in this browser.';
const NO_ANSWER = ['No clear answer', `${HERE} didn't answer, so we can't tell whether your account there was deleted.`, NOTHING, TRY_AGAIN];

/** The community's answer, given when the test says so. */
let answerWith: (says: () => unknown) => Promise<void>;
beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    h.me = 'me-pk';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
    vi.mocked(api.purgeAccountApi).mockReset().mockImplementation(() => new Promise((resolve, reject) => {
        answerWith = async (says) => { await act(async () => { try { resolve(says() as never); } catch (e) { reject(e); } }); };
    }));
    vi.mocked(identityLib.wipeIdentity).mockReset().mockResolvedValue('same');
    // The history as a browser has it: a page from before the app, then the app.
    window.history.pushState({ at: 'before the app' }, '');
    window.history.pushState({ at: 'the app' }, '');
    vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
    cleanup();
    // The reload after a delete never runs here, so the page's end is said.
    resetDeleteRunForTest();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

const dialog = (name: string) => screen.findByRole('dialog', { name });
const said = (box: HTMLElement) => [...box.querySelectorAll('h2, p')].map((el) => el.textContent);
const buttons = (box: HTMLElement) => within(box).queryAllByRole('button').map((b) => b.textContent);
const tap = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const openSettings = async () => tap((await screen.findAllByRole('button', { name: /settings/i }))[0]);

/** Settings, at its Leaving section. */
async function openLeaving() {
    await openSettings();
    await screen.findByTestId('settings-index');
    await act(async () => { openSettingsSection('leaving'); });
}
async function typeNameInSettings() {
    await openLeaving();
    await tap(await screen.findByRole('button', { name: /Delete my account/ }));
    await screen.findByText('This is your only community in this browser, so the app signs out too.');
    fireEvent.change(screen.getByLabelText('Type your name, Kim, to delete your account'), { target: { value: 'Kim' } });
}
/** From Home to a delete that is out. */
async function askForDelete() {
    render(<App />);
    await screen.findByTestId('home-page');
    await typeNameInSettings();
    screen.getByTestId('delete-button').focus();
    await tap(screen.getByTestId('delete-button'));
    expect(api.purgeAccountApi).toHaveBeenCalledTimes(1);
}

const WAYS_OUT: [string, () => Promise<void>][] = [
    ['another Settings page, and back', async () => {
        await act(async () => { backInSettings(); });
        await act(async () => { openSettingsSection('system'); });
        await tap(screen.getByText('Advanced / Subsystem'));
        expect(screen.queryByTestId('delete-account')).toBeNull();
        expect(screen.getByRole('dialog')).toHaveTextContent('Deleting…');
        await act(async () => { backInSettings(); });
        await act(async () => { backInSettings(); });
        await act(async () => { openSettingsSection('leaving'); });
        expect(screen.getByTestId('delete-account')).toBeInTheDocument();
    }],
    ['another tab', async () => {
        await tap(screen.getAllByRole('button', { name: /Market/ })[0]);
        expect(await screen.findByTestId('market-page')).toBeInTheDocument();
        expect(screen.queryByTestId('settings-overlay')).toBeNull();
    }],
    ['a link in a notification', async () => {
        await act(async () => { h.tapNotification!('knowledge.answer', { screen: 'learn-mine' }); });
        expect(await screen.findByTestId('learn-page')).toBeInTheDocument();
        expect(screen.queryByTestId('settings-overlay')).toBeNull();
    }],
    ["the browser's Back, twice", async () => {
        for (let i = 0; i < 2; i++) {
            const went = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
            window.history.back();
            await act(async () => { await went; });
            // Not on the page from before the app: a browser there would have let the app go.
            expect(window.history.state.at).toBe('the app');
        }
    }],
];

const ANSWERS: { name: string; says: () => unknown; wipeFails?: true; wiped: 0 | 1; reads: string[]; press: string[] }[] = [
    { name: 'yes', says: () => ({ kind: 'deleted' }), wiped: 1, reads: ['Account deleted', `Your account in ${HERE} is deleted.`], press: [] },
    { name: "yes, but this browser can't be cleared", says: () => ({ kind: 'deleted' }), wipeFails: true, wiped: 1, press: ['Close'],
        reads: ['Account deleted', `Your account in ${HERE} is deleted, but this browser couldn't be cleared (The store is locked.). Use Sign out of this browser to finish.`] },
    { name: 'no', says: () => ({ kind: 'refused', reason: 'You have a deal under way.' }), wiped: 0, reads: ['Not deleted', 'You have a deal under way.', NOTHING], press: ['Close'] },
    { name: "can't tell: nothing came", says: () => { throw new TypeError('Failed to fetch'); }, wiped: 0, reads: NO_ANSWER, press: ['Try again', 'Close'] },
    { name: "can't tell: it can't be read", says: () => ({ kind: 'unreadable' }), wiped: 0, press: ['Try again', 'Close'],
        reads: ['No clear answer', `We couldn't read the answer from ${HERE}, so we can't tell whether your account there was deleted.`, NOTHING, TRY_AGAIN] },
];

describe('a delete that is out: every way off the page, by every answer', () => {
    for (const [way, leave] of WAYS_OUT) {
        it.each(ANSWERS)(`${way}: $name`, async ({ says, wipeFails, wiped, reads, press }) => {
            if (wipeFails) vi.mocked(identityLib.wipeIdentity).mockRejectedValue(new Error('The store is locked.'));
            localStorage.setItem('beanpool-theme-mode', 'dark');
            await askForDelete();
            await leave();

            // Still in sight, with nothing to press, and nothing gone yet.
            expect(buttons(await dialog('Deleting…'))).toEqual([]);
            expect(identityLib.wipeIdentity).not.toHaveBeenCalled();

            await answerWith(says);
            const box = await dialog(reads[0]);
            expect(said(box)).toEqual(reads);
            expect(buttons(box)).toEqual(press);
            await waitFor(() => expect(within(box).getByRole('heading')).toHaveFocus());
            expect(identityLib.wipeIdentity).toHaveBeenCalledTimes(wiped);
            expect(localStorage.getItem('beanpool-theme-mode')).toBe(wiped && !wipeFails ? null : 'dark');
            expect(api.purgeAccountApi).toHaveBeenCalledTimes(1);
            // Heard: a page loaded again has nothing to say, but where it can't tell and it hasn't been put away.
            expect(sessionStorage.getItem('bp_delete_asked') !== null).toBe(reads[0] === 'No clear answer');
        });
    }
});

describe('while it is out', () => {
    it('no second delete and no Sign out start, from a Settings opened again behind it', async () => {
        await askForDelete();
        await tap(screen.getAllByRole('button', { name: /Market/ })[0]);
        await typeNameInSettings();
        expect(screen.getByTestId('delete-button')).toBeDisabled();
        for (const b of within(screen.getByTestId('delete-account')).getAllByRole('button')) expect(b).toBeDisabled();
        await tap(screen.getAllByRole('button', { name: /Market/ })[0]);
        await openLeaving();
        await tap(screen.getByRole('button', { name: /Sign out of this browser/ }));
        await tap(await screen.findByTestId('sign-out-leave-anyway'));
        await tap(screen.getByRole('button', { name: 'Sign out anyway' }));
        expect(identityLib.wipeIdentity).not.toHaveBeenCalled();
        expect(api.purgeAccountApi).toHaveBeenCalledTimes(1);
        await dialog('Deleting…');
    });

    it('the focus and the keys stay in it: Escape and Tab do nothing until there is an answer, then go round its buttons', async () => {
        await askForDelete();
        const key = (k: string, shiftKey = false) => fireEvent.keyDown(document.activeElement ?? document.body, { key: k, shiftKey });
        const title = () => screen.getByRole('dialog').querySelector('h2');
        const focusOn = (el: () => Element | null) => waitFor(() => expect(el()).toHaveFocus());
        await focusOn(title);
        key('Escape');
        key('Tab');
        await dialog('Deleting…');
        await focusOn(title);
        // Something behind it takes the focus: it comes back.
        act(() => { screen.getAllByRole('button', { name: /Market/ })[0].focus(); });
        await focusOn(title);

        await answerWith(() => ({ kind: 'unreadable' }));
        const box = await dialog('No clear answer');
        await focusOn(title);
        const [again, close] = within(box).getAllByRole('button');
        key('Tab'); await focusOn(() => again);
        key('Tab'); await focusOn(() => close);
        key('Tab'); await focusOn(() => again);
        key('Tab', true); await focusOn(() => close);
        key('Escape');
        expect(screen.queryByRole('dialog')).toBeNull();
        // Back where the member was, the name still typed.
        await focusOn(() => screen.getByTestId('delete-button'));
    });

    it("the community's alert waits its turn behind it", async () => {
        await askForDelete();
        act(() => { h.announce!({ title: 'Meeting tonight', body: 'At seven.', severity: 'info' }); });
        expect(screen.queryByRole('alertdialog')).toBeNull();
        await answerWith(() => ({ kind: 'refused', reason: 'You have a deal under way.' }));
        await tap(within(await dialog('Not deleted')).getByRole('button', { name: 'Close' }));
        expect(await screen.findByRole('alertdialog')).toHaveTextContent('Meeting tonight');
    });
});

describe('after the answer', () => {
    it('Try again asks the same delete again, and a yes finishes it', async () => {
        await askForDelete();
        await answerWith(() => ({ kind: 'unreadable' }));
        await tap(within(await dialog('No clear answer')).getByRole('button', { name: 'Try again' }));
        await dialog('Deleting…');
        expect(api.purgeAccountApi).toHaveBeenCalledTimes(2);
        await answerWith(() => ({ kind: 'deleted' }));
        await dialog('Account deleted');
        expect(identityLib.wipeIdentity).toHaveBeenCalledTimes(1);
    });

    it("put away, the browser's Back is the member's own again", async () => {
        await askForDelete();
        await answerWith(() => ({ kind: 'refused', reason: 'You have a deal under way.' }));
        const went = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
        await tap(within(await dialog('Not deleted')).getByRole('button', { name: 'Close' }));
        await went;
        expect(window.history.state).toEqual({ at: 'the app' });
        expect(screen.queryByRole('dialog')).toBeNull();
    });
});

describe('the page is loaded again before the answer came', () => {
    /** The page goes, with whatever it held; the tab's own note stays. */
    const loadAgain = () => { cleanup(); resetDeleteRunForTest(); render(<App />); };

    it.each([
        ['nothing heard', async () => {}],
        // A browser does this (measured in Chromium): the page on its way out hears its own request cancelled.
        ['its request cancelled as it went', () => answerWith(() => { throw new TypeError('Failed to fetch'); })],
    ])("%s: it says it can't tell, and Try again finds out", async (_name, going) => {
        await askForDelete();
        await going();
        loadAgain();
        const box = await dialog('No clear answer');
        expect(said(box)).toEqual(NO_ANSWER);
        expect(identityLib.wipeIdentity).not.toHaveBeenCalled();
        await tap(within(box).getByRole('button', { name: 'Try again' }));
        await answerWith(() => ({ kind: 'deleted' }));
        await dialog('Account deleted');
        expect(identityLib.wipeIdentity).toHaveBeenCalledTimes(1);
    });

    it('THE RULE: once an ask had no clear answer, only the delete route settles it, through Try again, Close and a reload', async () => {
        const STILL = `An earlier try had no clear answer, so we still can't tell whether your account in ${HERE} was deleted.`;
        const BUSY = 'Busy right now. Try again in a moment.';
        const busy = () => ({ kind: 'turned-away', reason: BUSY });
        const stillUnclear = async () => {
            const box = await dialog('No clear answer');
            expect(said(box)).toEqual(['No clear answer', BUSY, STILL, NOTHING, TRY_AGAIN]);
            expect(buttons(box)).toEqual(['Try again', 'Close']);
            expect(sessionStorage.getItem('bp_delete_asked')).not.toBeNull();
            return box;
        };
        const press = async (name: string) => tap(within(screen.getByRole('dialog')).getByRole('button', { name }));

        await askForDelete();
        await answerWith(() => { throw new TypeError('Failed to fetch'); });
        await dialog('No clear answer');
        await press('Try again');
        await answerWith(busy);
        await stillUnclear();
        // Put away, and Delete my account pressed again: as unclear as it was.
        await press('Close');
        await tap(screen.getByTestId('delete-button'));
        await answerWith(busy);
        await stillUnclear();
        // The page loaded again: still said, and still unclear when it is asked again.
        loadAgain();
        expect(said(await dialog('No clear answer'))).toEqual(NO_ANSWER);
        await press('Try again');
        await answerWith(busy);
        await stillUnclear();
        // The delete route's own no settles it: the next one that never reaches the route is a plain no again.
        await press('Try again');
        await answerWith(() => ({ kind: 'refused', reason: 'You have a deal under way.' }));
        expect(said(await dialog('Not deleted'))).toEqual(['Not deleted', 'You have a deal under way.', NOTHING]);
        expect(sessionStorage.getItem('bp_delete_asked')).toBeNull();
        await press('Close');
        await typeNameInSettings();
        await tap(screen.getByTestId('delete-button'));
        await answerWith(busy);
        expect(said(await dialog('Not deleted'))).toEqual(['Not deleted', BUSY, NOTHING]);
        expect(identityLib.wipeIdentity).not.toHaveBeenCalled();
    });

    it('put away, it is said once', async () => {
        await askForDelete();
        loadAgain();
        await tap(within(await dialog('No clear answer')).getByRole('button', { name: 'Close' }));
        loadAgain();
        await screen.findByTestId('home-page');
        await waitFor(() => expect(sessionStorage.getItem('bp_delete_asked')).toBeNull());
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it.each([
        ['another account in this tab', () => { h.me = 'someone-else'; }],
        ['the web app talks to another community now', () => { localStorage.setItem('bp_node_url', 'https://riverside.example'); }],
    ])('not said to %s', async (_name, change) => {
        await askForDelete();
        change();
        loadAgain();
        await screen.findByTestId('home-page');
        await waitFor(() => expect(sessionStorage.getItem('bp_delete_asked')).toBeNull());
        expect(screen.queryByRole('dialog')).toBeNull();
    });
});
