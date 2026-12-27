import { render, screen, waitFor, act, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { calendarNoEventsComingUpText, calendarStartOneText } from '@beanpool/core';
import { MarketplacePage } from './MarketplacePage';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';
import { NO_ANSWER_WORDS, noAnswerError } from '../lib/no-answer';

// B5 of the 23 Dec sweep (S4, P11, W13): the Market's list that couldn't be read says so in the member's words with Try
// again, never "Failed to fetch"; an empty list always offers one next step: Clear filters under a filter, Start one
// under Events, Customize Interests under For You.

vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../lib/blocklist', () => ({ getBlockedUsers: vi.fn(() => []), onBlocklistUpdated: vi.fn(() => () => {}) }));
vi.mock('../lib/geo', () => ({ loadRadiusSettings: vi.fn(() => null), saveRadiusSettings: vi.fn(), clearRadiusSettings: vi.fn(), haversineDistance: vi.fn(() => 0) }));
vi.mock('../lib/peer-prefs', () => ({ loadEnabledPeers: vi.fn(() => new Set()), togglePeer: vi.fn() }));
vi.mock('../lib/profile-status', () => ({ getProfileStatus: vi.fn(async () => ({ complete: true })), describeMissing: vi.fn(() => '') }));
vi.mock('../components/ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../components/ActivityWaterfall', () => ({ ActivityWaterfall: () => null }));
vi.mock('../lib/visitor-lobby-gate', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/visitor-lobby-gate')>()),
    communityInfoOnce: vi.fn(async () => ({ profile: 'local', features: {} })),
}));

const identity: BeanPoolIdentity = { publicKey: 'viewer-pubkey', privateKey: 'mock-private-key-hex', callsign: 'Viewer', createdAt: '2026-09-17T00:00:00.000Z' };
const posts = [
    { id: 'p-1', title: 'Bicycle Repair', description: 'Fix gears', type: 'offer', category: 'services', credits: 0, status: 'active', active: true,
        authorPublicKey: 'member-david', authorCallsign: 'David', createdAt: '2026-09-15T00:00:00Z', authorFoundingNeeded: false },
];

beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue(posts as any);
    vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [] });
    vi.spyOn(api, 'getMembers').mockResolvedValue([]);
    vi.spyOn(api, 'getNodeInfo').mockResolvedValue({ peerNodes: [] } as any);
    vi.spyOn(api, 'getBalance').mockResolvedValue({ balance: 0, isBlockedFromTrading: false } as any);
});

const settle = () => act(async () => { await new Promise(r => setTimeout(r, 20)); });

describe('Market: a list that could not be read (S4, P11)', () => {
    it('says the one line with Try again, never the browser\'s words; Try again reads it, and the box goes', async () => {
        const read = vi.spyOn(api, 'getMarketplacePosts').mockRejectedValue(noAnswerError());
        render(<MarketplacePage identity={identity} isMember />);
        const box = await screen.findByTestId('market-read-failed');
        expect(box).toHaveTextContent(NO_ANSWER_WORDS.line);
        expect(document.body.textContent).not.toContain('Failed to fetch');
        const before = read.mock.calls.length;
        read.mockResolvedValue(posts as any);
        await act(async () => { fireEvent.click(within(box).getByRole('button', { name: 'Try again' })); });
        await screen.findByText('Bicycle Repair');
        expect(read.mock.calls.length).toBeGreaterThan(before);
        await waitFor(() => expect(screen.queryByTestId('market-read-failed')).toBeNull());
    });
});

describe('Market: an empty list offers one next step (W13, P11)', () => {
    it('a filter that leaves nothing: Clear filters, which brings the list back', async () => {
        render(<MarketplacePage identity={identity} isMember />);
        await screen.findByText('Bicycle Repair');
        await settle();
        await act(async () => { fireEvent.click(screen.getByTestId('market-more-chip')); });
        await act(async () => { fireEvent.click(screen.getByRole('switch', { name: /New members/ })); });
        const clear = await screen.findByTestId('market-empty-clear-filters');
        expect(clear).toHaveTextContent('Clear filters');
        await act(async () => { fireEvent.click(clear); });
        await screen.findByText('Bicycle Repair');
        expect(screen.getByRole('switch', { name: /New members/ })).toHaveAttribute('aria-checked', 'false');
    });

    it('Events with none coming up: "Start one ›" opens the event form, and no talk of filters', async () => {
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([] as any);
        const onNavigate = vi.fn();
        render(<MarketplacePage identity={identity} isMember onNavigate={onNavigate} openFilter="event" onFilterOpened={() => {}} />);
        const start = await screen.findByTestId('market-empty-start-event');
        expect(start).toHaveTextContent(calendarStartOneText());
        expect(screen.getByText(calendarNoEventsComingUpText())).toBeInTheDocument();
        expect(document.body.textContent).not.toContain('Try adjusting your filters');
        fireEvent.click(start);
        expect(onNavigate).toHaveBeenCalledWith('map-post-event');
    });

    it('For You with nothing to show: Customize Interests opens the stars', async () => {
        render(<MarketplacePage identity={identity} isMember openFilter="for-you" onFilterOpened={() => {}} />);
        const customize = await screen.findByTestId('market-empty-customize');
        expect(customize).toHaveTextContent('Customize Interests');
        expect(document.body.textContent).not.toContain('Try adjusting your filters');
        await act(async () => { fireEvent.click(customize); });
        expect(screen.getByTestId('for-you-panel-heading')).toBeInTheDocument();
    });
});
