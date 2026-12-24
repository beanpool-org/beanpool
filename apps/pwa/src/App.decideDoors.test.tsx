import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { App } from './App';

import { DECIDE_DOOR, POLLS_DOOR } from './lib/home-cards';

/**
 * The Decide card's doors (W2 of the 23 Dec 2026 bug + UX sweep): a Decision opens Commons on Decide, never on Groups, where no
 * Decision is listed, also when Commons is already open on Groups; a polls line opens the Market on its Polls pill, where polls
 * live; and the Commons tab opened from the bar after a door opens as usual. HomePage.test.tsx pins the calls the real Home
 * makes (DECIDE_DOOR, POLLS_DOOR); here App takes them.
 */
if (typeof window !== 'undefined') {
    window.matchMedia = window.matchMedia || vi.fn().mockImplementation(() => ({
        matches: false, media: '', onchange: null,
        addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
    }));
}

vi.mock('./components/InstallPrompt', () => ({ InstallPrompt: () => null }));
vi.mock('./components/SyncStatus', () => ({ SyncStatus: () => null }));
vi.mock('./components/ProfileSetup', () => ({ ProfileSetup: () => null }));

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

vi.mock('./lib/api', () => ({
    getNodeApiUrl: vi.fn(() => ''),
    registerMember: vi.fn(async () => ({ ok: true })),
    checkMembership: vi.fn(async () => ({ isMember: true })),
    getMyUnread: vi.fn(async () => ({ unread: 0, requests: 0, asOf: '2026-11-01T00:00:00.000Z' })),
    getMyMarketplaceTransactions: vi.fn(async () => []),
    getCommunityHealth: vi.fn(async () => ({ online: true, version: '1.2.30' })),
    getMyActiveRecoveryCollections: vi.fn(async () => ({ count: 0, collections: [] })),
    getUnseenNotices: vi.fn(async () => []),
    markNoticesSeen: vi.fn(async () => ({ success: true, marked: 0 })),
    getMemberProfile: vi.fn(async () => ({ publicKey: 'my-user-pubkey', avatar: null, bio: '', contact: null })),
}));

vi.mock('./pages/HomePage', () => ({
    HomePage: ({ onNavigate }: any) => (
        <div data-testid="home-page">
            <button data-testid="door-decide" onClick={() => onNavigate(...DECIDE_DOOR)}>Decide</button>
            <button data-testid="door-polls" onClick={() => onNavigate(...POLLS_DOOR)}>2 polls open</button>
        </div>
    ),
}));
vi.mock('./pages/MarketplacePage', () => ({
    MarketplacePage: ({ openFilter, onFilterOpened }: any) => {
        // Takes the door's filter once, as the real page does.
        const [filter, setFilter] = React.useState('');
        React.useEffect(() => { if (openFilter) { setFilter(openFilter); onFilterOpened?.(); } }, [openFilter, onFilterOpened]);
        return <div data-testid="marketplace-page" data-filter={filter} />;
    },
}));
vi.mock('./pages/ProjectsPage', () => ({
    ProjectsPage: ({ openSection, onSectionOpened, initialSection = 'enterprises' }: any) => {
        // Opens on the section a door names, also when already open, and takes it once, as the real page does.
        const [section, setSection] = React.useState(openSection ?? (initialSection === 'enterprises' ? 'groups' : initialSection));
        React.useEffect(() => { if (openSection) { setSection(openSection); onSectionOpened?.(); } }, [openSection, onSectionOpened]);
        return <div data-testid="projects-page" data-section={section} />;
    },
}));
vi.mock('./pages/MapPage', () => ({ MapPage: () => <div data-testid="map-page" /> }));
vi.mock('./pages/MessagesPage', () => ({ MessagesPage: () => <div data-testid="messages-page" /> }));
vi.mock('./pages/PeoplePage', () => ({ PeoplePage: () => <div data-testid="people-page" /> }));

const nav = () => screen.getAllByRole('navigation')[0];
const tab = (name: RegExp) => within(nav()).getAllByRole('button', { name })[0];

describe('App: the Decide card\'s doors land where the card said', () => {
    beforeEach(() => { vi.clearAllMocks(); });

    it('a Decision opens Commons on Decide, never on Groups', async () => {
        render(<App />);
        fireEvent.click(await screen.findByTestId('door-decide'));
        expect(await screen.findByTestId('projects-page')).toHaveAttribute('data-section', 'decide');
    });

    it('the Commons tab from the bar, after a door, opens on Groups as usual', async () => {
        render(<App />);
        fireEvent.click(await screen.findByTestId('door-decide'));
        expect(await screen.findByTestId('projects-page')).toHaveAttribute('data-section', 'decide');
        fireEvent.click(tab(/Home/));
        await screen.findByTestId('home-page');
        fireEvent.click(tab(/Commons/));
        expect(await screen.findByTestId('projects-page')).toHaveAttribute('data-section', 'groups');
    });

    it('a polls line opens the Market on its Polls pill', async () => {
        render(<App />);
        fireEvent.click(await screen.findByTestId('door-polls'));
        expect(await screen.findByTestId('marketplace-page')).toHaveAttribute('data-filter', 'poll');
        expect(screen.queryByTestId('projects-page')).toBeNull();
    });
});
