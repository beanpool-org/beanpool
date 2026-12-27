/**
 * What the community turned off stays off the web's strips (bug + UX sweep, 23 Dec 2026, B7/P2): a node with Beans off,
 * and no previews, takes Ledger off the bottom bar and the side menu (and Commons where Decisions are off too), by core's
 * hiddenTabsFor, the rule the phone's tab bar reads. Before this the web drew every tab whatever the node said.
 *
 * The whole App, with the pages stood in for and the node's reads mocked at lib/api.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { App } from './App';
import { communityInfoOnce } from './lib/visitor-lobby-gate';

if (typeof window !== 'undefined') {
    window.matchMedia = window.matchMedia || vi.fn().mockImplementation(() => ({
        matches: false, media: '', onchange: null,
        addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
    }));
}

vi.mock('./components/InstallPrompt', () => ({ InstallPrompt: () => <div data-testid="install-prompt" /> }));
vi.mock('./components/SyncStatus', () => ({ SyncStatus: () => <div data-testid="sync-status">Synced</div> }));
vi.mock('./components/ProfileSetup', () => ({ ProfileSetup: () => <div>Profile setup</div> }));
vi.mock('./components/NewAccountCard', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./components/NewAccountCard')>()),
    NewAccountCard: () => <div data-testid="new-account-card">Your account is new</div>,
}));
vi.mock('./components/OneWayBack', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./components/OneWayBack')>()),
    OneWayBackCard: () => <div data-testid="one-way-back">One way back</div>,
}));
vi.mock('./pages/HomePage', () => ({ HomePage: () => <div data-testid="home-page" /> }));
vi.mock('./pages/MarketplacePage', () => ({ MarketplacePage: () => <div data-testid="marketplace-page" /> }));
vi.mock('./pages/LedgerPage', () => ({ LedgerPage: () => <div data-testid="ledger-page" /> }));
vi.mock('./pages/ProjectsPage', () => ({ ProjectsPage: () => <div data-testid="projects-page" /> }));
vi.mock('./lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));

vi.mock('./lib/identity', () => ({
    loadIdentity: vi.fn(async () => ({ publicKey: 'my-user-pubkey', privateKey: 'my-user-privkey', callsign: 'Alice' })),
    updateCallsign: vi.fn(),
}));

vi.mock('./lib/sync', () => ({
    connectToAnchor: vi.fn(),
    onSyncActivity: vi.fn(() => () => {}),
    onSystemAnnouncement: vi.fn(() => () => {}),
    onSocketOpen: vi.fn(() => () => {}),
}));

// The node's /api/community/info, read once per page load.
const info = vi.hoisted(() => ({ features: {} as Record<string, unknown> }));
vi.mock('./lib/visitor-lobby-gate', () => ({
    communityInfoOnce: vi.fn(async () => ({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local', features: info.features })),
    joinInFlight: vi.fn(async () => false),
}));

vi.mock('./lib/api', () => ({
    getNodeApiUrl: vi.fn(() => ''),
    registerMember: vi.fn(async () => ({ ok: true })),
    checkMembership: vi.fn(async () => ({ isMember: true })),
    getMyUnread: vi.fn(async () => ({ unread: 0, requests: 0, asOf: '2026-11-01T00:00:00.000Z' })),
    getMyMarketplaceTransactions: vi.fn(async () => []),
    getCommunityHealth: vi.fn(async () => ({ online: true, version: '1.2.28' })),
    getMyActiveRecoveryCollections: vi.fn(async () => ({ count: 0, collections: [] })),
    getCommunityMe: vi.fn(async () => null),
    getUnseenNotices: vi.fn(async () => []),
    markNoticesSeen: vi.fn(),
}));

const ALL = ['Home', 'Market', 'Map', 'Chat', 'Commons', 'Ledger'];
const without = (...gone: string[]) => ALL.filter(l => !gone.includes(l));
/** The side menu has a People row of its own, after Chat. */
const sideOf = (tabs: readonly string[]) => tabs.flatMap(l => (l === 'Chat' ? [l, 'People'] : [l]));

/** Each strip's tab names, in order: the bottom bar's, and the side menu's without its own Pulse. */
function strips(): { bottom: string[]; side: string[] } {
    const names = (buttons: NodeListOf<HTMLButtonElement> | undefined) => [...(buttons ?? [])].map(b => {
        const spans = [...b.querySelectorAll('span')].map(s => s.textContent?.trim() ?? '');
        return [...ALL, 'People'].find(l => spans.includes(l)) ?? null;
    }).filter((l): l is string => !!l);
    return {
        bottom: names(document.querySelector('nav.bottom-nav-bar')?.querySelectorAll('button')),
        side: names(document.querySelector('aside nav')?.querySelectorAll('button')),
    };
}

/** The node's switches, and the tabs both strips draw. */
const CASES: ReadonlyArray<{ name: string; features: Record<string, unknown>; tabs: string[] }> = [
    { name: 'a node that says nothing (every node before the switches)', features: {}, tabs: ALL },
    { name: 'Beans on', features: { beans: true, decisions: false }, tabs: ALL },
    { name: 'Beans off, Decisions on', features: { beans: false, decisions: true }, tabs: without('Ledger') },
    { name: 'Beans off, Decisions not said', features: { beans: false }, tabs: without('Ledger') },
    { name: 'Beans off, Decisions off', features: { beans: false, decisions: false }, tabs: without('Commons', 'Ledger') },
    { name: 'Beans and Decisions off, previews on (the worldwide community)', features: { beans: false, decisions: false, showcase: true }, tabs: ALL },
];

describe('the web\'s tabs follow the node, as the phone\'s do', () => {
    beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); info.features = {}; });

    for (const c of CASES) {
        it(`${c.name}: ${c.tabs.join(', ')}`, async () => {
            info.features = c.features;
            render(<App />);
            await screen.findByTestId('home-page');
            await waitFor(() => expect(communityInfoOnce).toHaveBeenCalled());
            await waitFor(() => {
                const { bottom, side } = strips();
                expect(bottom).toEqual(c.tabs);
                expect(side).toEqual(sideOf(c.tabs));
            });
            // Settled, not passing on the way: the node's answer has landed and the strips still say the same.
            await new Promise(r => setTimeout(r, 20));
            expect(strips()).toEqual({ bottom: c.tabs, side: sideOf(c.tabs) });
        });
    }
});
