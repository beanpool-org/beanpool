/**
 * Below 768 px an open chat is the whole screen (slice CH3, DESIGN-chat-whatsapp-2612-fable.md §5.1 rule 1): no app header
 * and no bottom nav. From 768 px the side bar stays beside it. The Chat tab is stood in for by the two things it tells App.
 */
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { App } from './App';

const screenWidth = vi.hoisted(() => ({ wide: false }));
vi.mock('./lib/useWideScreen', () => ({ WIDE_QUERY: '(min-width: 768px)', useWideScreen: () => screenWidth.wide }));
if (typeof window !== 'undefined') {
    window.matchMedia = window.matchMedia || vi.fn().mockImplementation(() => ({
        matches: false, media: '', onchange: null,
        addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
    }));
}
vi.mock('./components/InstallPrompt', () => ({ InstallPrompt: () => null }));
vi.mock('./components/SyncStatus', () => ({ SyncStatus: () => null }));
vi.mock('./components/ProfileSetup', () => ({ ProfileSetup: () => null }));
vi.mock('./components/NeedsYouIcons', async (orig) => ({ ...(await orig<typeof import('./components/NeedsYouIcons')>()), NeedsYouIcons: () => <button data-testid="bell">Bell</button> }));
vi.mock('./lib/identity', () => ({
    loadIdentity: vi.fn(async () => ({ publicKey: 'my-user-pubkey', privateKey: 'my-user-privkey', callsign: 'Alice' })),
    updateCallsign: vi.fn(),
}));
vi.mock('./lib/sync', () => ({
    connectToAnchor: vi.fn(), onSyncActivity: vi.fn(() => () => {}), onSystemAnnouncement: vi.fn(() => () => {}), onSocketOpen: vi.fn(() => () => {}),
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
    HomePage: ({ onNavigate }: any) => <button data-testid="home-chat" onClick={() => onNavigate('messages')}>Chat</button>,
}));
vi.mock('./pages/ChatTabPage', () => ({
    ChatTabPage: ({ onChatPage }: any) => (
        <div>
            <button data-testid="open-chat" onClick={() => onChatPage(true)}>Open a chat</button>
            <button data-testid="close-chat" onClick={() => onChatPage(false)}>Close it</button>
        </div>
    ),
}));

afterEach(() => { cleanup(); localStorage.clear(); });

const nav = () => screen.getByTestId('mobile-bottom-nav');
const header = () => document.querySelector('header') as HTMLElement;
async function openAChat() {
    render(<App />);
    fireEvent.click(await screen.findByTestId('home-chat'));
    fireEvent.click(await screen.findByTestId('open-chat'));
}

describe('an open chat on a phone-width screen', () => {
    it('has no app header and no bottom nav; the list has both back, with the bell', async () => {
        screenWidth.wide = false;
        await openAChat();
        expect(nav().className).toMatch(/(^| )hidden( |$)/);
        expect(header().style.display).toBe('none');
        expect(document.documentElement.getAttribute('data-bottom-nav')).toBe('hidden');
        fireEvent.click(screen.getByTestId('close-chat'));
        expect(nav().className).toMatch(/(^| )flex( |$)/);
        expect(header().style.display).toBe('flex');
        expect(screen.getAllByTestId('bell').length).toBeGreaterThan(0);
        expect(document.documentElement.getAttribute('data-bottom-nav')).toBeNull();
    });

    it('from 768 px the header and the side bar stay', async () => {
        screenWidth.wide = true;
        await openAChat();
        expect(header().style.display).toBe('flex');
        expect(document.querySelector('aside')).not.toBeNull();
        expect(document.documentElement.getAttribute('data-bottom-nav')).toBeNull();
    });
});
