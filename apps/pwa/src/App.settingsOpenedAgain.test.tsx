/**
 * Settings opened again is its index, or the page the way in names, never the section it was left at: the whole App with the real
 * Settings. A page opened beside it (a profile, from the sidebar) is drawn over it and leaves it up, so nothing is mounted afresh
 * for the next opening. Back from that page is the one way back to the section. As the phone's
 * (apps/native/utils/__tests__/settings-words-render.test.ts).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { App } from './App';
import { generateIdentity, importIdentity } from './lib/identity';
import type { LinkResult } from './lib/link-signin';
import { memoryIndexedDB } from './lib/memory-indexeddb';
import { openSettingsSection } from './lib/settings-nav.test-support';
import { SETTINGS_SECTIONS } from './lib/settings-sections';

window.matchMedia ??= ((query: string) => ({
    matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
})) as typeof window.matchMedia;

vi.mock('./components/InstallPrompt', async (original) => ({ ...(await original<typeof import('./components/InstallPrompt')>()), InstallPrompt: () => null }));
vi.mock('./components/SyncStatus', () => ({ SyncStatus: () => null }));
vi.mock('./lib/sync', () => ({
    connectToAnchor: vi.fn(), onSyncActivity: vi.fn(() => () => {}), onSystemAnnouncement: vi.fn(() => () => {}), onSocketOpen: vi.fn(() => () => {}),
}));
vi.mock('./pages/HomePage', () => ({ HomePage: () => <div data-testid="home-page" /> }));
vi.mock('./pages/PublicProfilePage', () => ({
    PublicProfilePage: ({ onBack, onEditProfile, onNavigateTab }: { onBack: () => void; onEditProfile: () => void; onNavigateTab: (tab: string, page?: string) => void }) => (
        <div data-testid="profile-overlay">
            <button onClick={onBack}>Back from profile</button>
            <button onClick={onEditProfile}>Profile: Edit profile</button>
            <button onClick={() => onNavigateTab('guide', 'blocking')}>Profile: a guide page</button>
        </div>
    ),
}));
/** A sign-in on its way back to this browser, whose answer waits for the test. */
const link = vi.hoisted(() => ({ back: null as null | object, say: (_: unknown) => {} }));
vi.mock('./lib/web-join', async (original) => ({ ...(await original<object>()), captureAuthReturn: () => link.back, consumeCapturedAuthReturn: () => { link.back = null; } }));
vi.mock('./lib/link-signin', async (original) => ({ ...(await original<object>()), isLinkReturn: () => true, finishLink: () => new Promise((r) => { link.say = r; }) }));

beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
        return String(input).includes('/api/community/membership/') ? json({ isMember: true, callsign: 'Bea' }) : new Response('{}', { status: 404 });
    }));
    await importIdentity(await generateIdentity('Bea'));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); link.back = null; });

const sidebar = () => within(document.querySelector('aside') as HTMLElement);
const cog = () => fireEvent.click(sidebar().getByTestId('sidebar-settings'));
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
/** The member's own profile, from the sidebar beside Settings: drawn over it. */
const overIt = async () => { fireEvent.click(sidebar().getByRole('button', { name: /View Profile/ })); await screen.findByTestId('profile-overlay'); };
const search = async () => { fireEvent.click(sidebar().getByTestId('sidebar-help')); fireEvent.click(await screen.findByTestId('help-search')); };
/** Settings' first page, on screen: nothing over it. */
const atIndex = async () => { expect(await screen.findByTestId('settings-index')).toBeInTheDocument(); expect(screen.queryByTestId('profile-overlay')).toBeNull(); };
async function openAt(section: typeof SETTINGS_SECTIONS[number]) {
    render(<App />);
    await screen.findByTestId('home-page');
    cog();
    await screen.findByTestId('settings-index');
    openSettingsSection(section);
    expect(screen.getByTestId(`settings-section-${section}`)).toBeInTheDocument();
}

/** Every way back into Settings while it is up at a section. */
const WAYS_IN: Array<[string, () => Promise<void>]> = [
    ["a profile over it, then the sidebar's cog", async () => { await overIt(); cog(); await atIndex(); }],
    ["a profile over it, then the header's cog", async () => { await overIt(); fireEvent.click(screen.getByTestId('header-settings')); await atIndex(); }],
    ['the cog twice: closed, then opened', async () => { cog(); expect(screen.queryByTestId('settings-overlay')).toBeNull(); cog(); await atIndex(); }],
    ["a profile's Edit profile, twice over, and out of the editor", async () => {
        for (let i = 0; i < 2; i++) {
            await overIt();
            press('Profile: Edit profile');
            const editor = await screen.findByRole('heading', { name: /^Your Profile/ });
            expect(screen.queryByTestId(/^settings-section-/)).toBeNull();
            fireEvent.click(within(editor.parentElement!).getByRole('button', { name: '← Back' }));
            await atIndex();
            if (i === 0) openSettingsSection('app');
        }
    }],
    ["Help's Search the guide, twice over, and out of the guide", async () => {
        for (let i = 0; i < 2; i++) {
            await search();
            const guide = await screen.findByTestId('member-guide');
            fireEvent.click(within(guide).getAllByRole('button')[0]);
            await atIndex();
            if (i === 0) openSettingsSection('app');
        }
    }],
];

describe('Settings, up at a section, opened again', () => {
    it.each(WAYS_IN.flatMap(([way, by]) => SETTINGS_SECTIONS.map((section) => [way, section, by] as const)))('%s: from %s, its index', async (_way, section, by) => {
        await openAt(section);
        await by();
    });

    it.each(SETTINGS_SECTIONS)('Back from the profile over it: %s, as it was left', async (section) => {
        await openAt(section);
        await overIt();
        press('Back from profile');
        expect(screen.getByTestId(`settings-section-${section}`)).toBeInTheDocument();
    });

    it("a guide page named by the way in is the one shown, though Settings was up already", async () => {
        await openAt('app');
        await overIt();
        press('Profile: a guide page');
        const guide = await screen.findByTestId('member-guide');
        expect(within(guide).getByRole('heading', { level: 1 }).textContent).toMatch(/block/i);
    });

    // The guide up already, wherever its reader had got to (review of #3565): a way in that asks for it starts it again, at the page named.
    const guidePage = () => within(screen.getByTestId('member-guide')).queryByRole('heading', { level: 1 })?.textContent ?? 'front page';
    it.each([
        ['on its front page', async () => {}],
        ['at a page its reader went to', async () => { fireEvent.click(within(screen.getByTestId('member-guide')).getByRole('button', { name: /What's new/ })); }],
        ['on the page a link named', async () => { await overIt(); press('Profile: a guide page'); await waitFor(() => expect(guidePage()).toMatch(/block/i)); }],
    ] as const)('the guide open %s: a guide page named by a way in is the one shown, and Search the guide is its front page', async (_where, opened) => {
        await openAt('app');
        await search();
        await screen.findByTestId('member-guide');
        expect(guidePage()).toBe('front page');
        await opened();
        await search();
        await waitFor(() => expect(guidePage()).toBe('front page'));
        await opened();
        await overIt();
        press('Profile: a guide page');
        await waitFor(() => expect(guidePage()).toMatch(/block/i));
    });

    it('a sign-out sheet left open is not found open later', async () => {
        await openAt('leaving');
        press(/Sign out of this browser/);
        expect(screen.getByTestId('sign-out-sheet')).toBeInTheDocument();
        await overIt();
        cog();
        await atIndex();
        openSettingsSection('leaving');
        expect(screen.queryByTestId('sign-out-sheet')).toBeNull();
    });

    it('a sign-in that came back to this browser says what came of it on the index, wherever the member had got to', async () => {
        link.back = {};
        await openAt('app');
        await act(async () => { link.say({ kind: 'cancelled', provider: 'google' } satisfies LinkResult); });
        await atIndex();
        expect(screen.getByTestId('settings-overlay').textContent).toContain('Adding a sign-in was cancelled. Nothing changed.');
    });

    it('every way in is one function: App shows Settings nowhere else', () => {
        const app = fs.readFileSync(path.join(__dirname, 'App.tsx'), 'utf8');
        expect(app.match(/setShowSettings\(true\)/g)).toHaveLength(1);
        expect(app).toMatch(/const openSettings = [^}]*setSettingsOpening\(\(n\) => n \+ 1\);\s*setShowSettings\(true\);/);
    });
});
