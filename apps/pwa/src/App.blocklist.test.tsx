/**
 * The web app's block list is the one the community keeps for the account (Marty's card web-blocklist-where,
 * 2026-09-27): the whole App, signed in on a browser, reads it from the node, and on the first sign-in with this build
 * moves up a list an older build left in this browser, then deletes the local key.
 *
 * The node's routes are mocked at lib/api and the socket's subscriptions at lib/sync; lib/blocklist is the real one.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { App } from './App';
import * as api from './lib/api';
import { blockUser, isUserBlocked, resetBlocklistForTests } from './lib/blocklist';

const ME = 'a1'.repeat(32);
const BO = 'b2'.repeat(32);
const CY = 'c3'.repeat(32);

if (typeof window !== 'undefined') {
    window.matchMedia = window.matchMedia || vi.fn().mockImplementation(() => ({
        matches: false, media: '', onchange: null,
        addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
    }));
}

vi.mock('./components/InstallPrompt', () => ({ InstallPrompt: () => null }));
vi.mock('./components/SyncStatus', () => ({ SyncStatus: () => <div data-testid="sync-status">Synced</div> }));
vi.mock('./components/ProfileSetup', () => ({ ProfileSetup: () => <div>Profile setup</div> }));
vi.mock('./components/NewAccountCard', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./components/NewAccountCard')>()),
    NewAccountCard: () => null,
}));
vi.mock('./pages/MarketplacePage', () => ({ MarketplacePage: () => <div data-testid="marketplace-page" /> }));
vi.mock('./lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));

vi.mock('./lib/identity', () => ({
    loadIdentity: vi.fn(async () => ({ publicKey: 'a1'.repeat(32), privateKey: 'my-user-privkey', callsign: 'Alice' })),
    updateCallsign: vi.fn(),
}));

vi.mock('./lib/sync', () => ({
    connectToAnchor: vi.fn(),
    onSyncActivity: vi.fn(() => () => {}),
    onSystemAnnouncement: vi.fn(() => () => {}),
    onSocketOpen: vi.fn(() => () => {}),
}));

vi.mock('./lib/api', () => ({
    // The page's own server unless Settings points it elsewhere: App reads it for the web app's update banner.
    getNodeApiUrl: vi.fn(() => ''),
    registerMember: vi.fn(async () => ({ ok: true })),
    checkMembership: vi.fn(async () => ({ isMember: true })),
    getMyUnread: vi.fn(async () => ({ unread: 0, requests: 0, asOf: '2026-11-01T00:00:00.000Z' })),
    getMyMarketplaceTransactions: vi.fn(async () => []),
    getCommunityHealth: vi.fn(async () => ({ online: true, version: '1.2.26' })),
    getMyActiveRecoveryCollections: vi.fn(async () => ({ count: 0, collections: [] })),
    getCommunityMe: vi.fn(async () => ({ publicKey: 'a1'.repeat(32), mute: { muted: false, until: null } })),
    getUnseenNotices: vi.fn(async () => []),
    markNoticesSeen: vi.fn(),
    reportAbuse: vi.fn(async () => ({ success: true })),
    getBlockList: vi.fn(),
    addToBlockList: vi.fn(),
    removeFromBlockList: vi.fn(),
    clearBlockList: vi.fn(),
}));

const listOf = (keys: string[]) => ({ blocked: keys.map(k => ({ publicKey: k, blockedAt: '2026-09-27T00:00:00.000Z' })), max: 500 });
const storedAboutBlocks = () => Object.keys(localStorage).filter(k => /block/i.test(k));

describe('The web app keeps no block list of its own: the community keeps it for the account', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        localStorage.clear();
        resetBlocklistForTests();
    });

    it('signed in on a fresh browser, the list comes from the community, and nothing about it is stored here', async () => {
        vi.mocked(api.getBlockList).mockResolvedValue(listOf([BO]));
        render(<App />);
        await waitFor(() => expect(api.getBlockList).toHaveBeenCalled());
        await waitFor(() => expect(isUserBlocked(BO)).toBe(true));
        expect(isUserBlocked(CY)).toBe(false);
        expect(api.addToBlockList).not.toHaveBeenCalled();
        expect(storedAboutBlocks()).toEqual([]);
    });

    it('a report that could not go is said in the app, and goes by itself within 5 minutes, with the network never having dropped', async () => {
        vi.mocked(api.getBlockList).mockResolvedValue(listOf([]));
        vi.mocked(api.addToBlockList).mockResolvedValue({ ...listOf([BO]), added: [BO] } as never);
        vi.mocked(api.reportAbuse).mockRejectedValueOnce(new Error('Failed to fetch'));
        const every = vi.spyOn(globalThis, 'setInterval');
        render(<App />);
        // Signed in: the list has been read for this account.
        await waitFor(() => expect(api.getBlockList).toHaveBeenCalled());
        await act(async () => { await blockUser(BO, ME, 'Child safety: a', undefined, 'Bo'); });
        expect(screen.getByTestId('report-news').textContent).toContain('Your report about Bo has not gone yet.');
        expect(api.reportAbuse).toHaveBeenCalledTimes(1);
        // Five minutes on.
        await act(async () => { every.mock.calls.filter(([, ms]) => ms === 5 * 60 * 1000).forEach(([run]) => (run as () => void)()); });
        every.mockRestore();
        expect(api.reportAbuse).toHaveBeenCalledTimes(2);
        await waitFor(() => expect(screen.queryByTestId('report-news')).toBeNull());
    });
});
