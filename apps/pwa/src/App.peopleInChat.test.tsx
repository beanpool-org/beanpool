/**
 * People is a pane of Chat, not a tab (slice N1, DESIGN-web-phone-parity §4): the bottom bar is the phone's six, and every
 * way that reached People still lands there, with Chat lit, under the Chat tab's Messages · Groups · People switch.
 *
 * The whole App with the real ChatTabPage and pane switch; MessagesPage (its own pane switch drawn as it draws it),
 * PeoplePage and the other pages stood in, the node's reads mocked at lib/api.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { App } from './App';
import { closeTour, startTour } from './lib/tour-store';

if (typeof window !== 'undefined') {
    window.matchMedia = window.matchMedia || ((media: string) => ({
        matches: false, media, onchange: null,
        addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
    }) as MediaQueryList);
}

vi.mock('./components/InstallPrompt', () => ({ InstallPrompt: () => null }));
vi.mock('./components/SyncStatus', () => ({ SyncStatus: () => <div data-testid="sync-status">Synced</div> }));
vi.mock('./components/ProfileSetup', () => ({ ProfileSetup: () => <div>Profile setup</div> }));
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

const info = vi.hoisted(() => ({ features: {} as Record<string, unknown> }));
vi.mock('./lib/features', async (orig) => ({
    ...(await orig<typeof import('./lib/features')>()),
    useCommunityInfo: () => info,
}));

vi.mock('./lib/api', () => ({
    getNodeApiUrl: vi.fn(() => ''),
    registerMember: vi.fn(async () => ({ ok: true })),
    checkMembership: vi.fn(async () => ({ isMember: true })),
    getMyUnread: vi.fn(async () => ({ unread: 0, requests: 0, asOf: '2026-11-01T00:00:00.000Z' })),
    getMyMarketplaceTransactions: vi.fn(async () => []),
    getCommunityHealth: vi.fn(async () => ({ online: true, version: '1.4.0' })),
    getMyActiveRecoveryCollections: vi.fn(async () => ({ count: 0, collections: [] })),
    getUnseenNotices: vi.fn(async () => []),
    markNoticesSeen: vi.fn(async () => ({ success: true, marked: 0 })),
    getBellNotices: vi.fn(async () => []),
    markBellNoticesSeen: vi.fn(async () => 1),
    getCommunityMe: vi.fn(async () => null),
    getMemberProfile: vi.fn(async () => ({ publicKey: 'my-user-pubkey', avatar: null, bio: '', contact: null })),
    getHome: vi.fn(async () => ({ notModified: false, etag: null, answer: null })),
    request: vi.fn(async () => ({})),
    signedFetch: vi.fn(async () => new Response(null, { status: 404 })),
    myNodeRoleOnce: vi.fn(async () => null),
}));

vi.mock('./pages/HomePage', () => ({ HomePage: () => <div data-testid="home-page" /> }));
vi.mock('./pages/ForumPage', () => ({ ForumPage: () => <div data-testid="forum-page" /> }));
vi.mock('./pages/PeoplePage', () => ({
    PeoplePage: ({ initialView, inChat }: { initialView?: string; inChat?: boolean }) => (
        <div data-testid="people-page" data-initial-view={initialView} data-in-chat={String(!!inChat)} />
    ),
}));
/** MessagesPage's part of the switch: the pane it was told to open, its homeNonce, and the People pane's tap. */
vi.mock('./pages/MessagesPage', () => ({
    MessagesPage: ({ openPane, homeNonce, shown, onPeople, onGroupsUnread }: {
        openPane?: string | null; homeNonce?: number; shown?: boolean; onPeople?: () => void; onGroupsUnread?: (n: number) => void;
    }) => {
        const [pane, setPane] = React.useState('messages');
        React.useEffect(() => { if (openPane) setPane(openPane); }, [openPane]);
        React.useEffect(() => { onGroupsUnread?.(3); }, []);
        return (
            <div data-testid="messages-page" data-pane={pane} data-home={String(homeNonce ?? 0)} data-shown={String(shown !== false)}>
                <button type="button" onClick={() => onPeople?.()}>pane: People</button>
            </div>
        );
    },
}));

const nav = () => screen.getByTestId('mobile-bottom-nav');
const tab = (name: string) => within(nav()).getByText(name).closest('button')!;
const lit = () => [...nav().querySelectorAll('[data-nav-label]')].filter((l) => l.className.includes('text-rainbow')).map((l) => l.textContent);
const messages = () => screen.getByTestId('messages-page');
const paneButton = (name: RegExp) => within(screen.getByTestId('conversation-filter-chips')).getByRole('button', { name });

async function open() {
    render(<App />);
    await screen.findByTestId('home-page');
}
async function toPeopleFromChat() {
    fireEvent.click(tab('Chat'));
    fireEvent.click(await screen.findByText('pane: People'));
    await screen.findByTestId('people-page');
}

describe('People is a pane of Chat on the web, as on the phone', () => {
    beforeEach(() => { closeTour(); vi.clearAllMocks(); localStorage.clear(); info.features = { beans: true, decisions: true, invites: true }; });

    it('the bottom bar has no People tab', async () => {
        await open();
        expect(within(nav()).queryByText('People')).toBeNull();
        expect([...nav().querySelectorAll('[data-nav-label]')].map((l) => l.textContent)).toEqual(['Home', 'Market', 'Map', 'Chat', 'Commons', 'Ledger']);
    });

    it('the People pane shows the People page under the Chat tab\'s switch, with Chat lit and the title Chat', async () => {
        await open();
        await toPeopleFromChat();
        expect(screen.getByTestId('people-page')).toHaveAttribute('data-in-chat', 'true');
        expect(screen.getByTestId('people-page')).toHaveAttribute('data-initial-view', 'friends');
        expect(lit()).toEqual(['Chat']);
        expect(screen.getByTestId('header-title')).toHaveTextContent('Chat');
        expect(paneButton(/People/)).toHaveAttribute('aria-pressed', 'true');
        // The Groups pane's unread count stays on the switch over People.
        expect(screen.getByTestId('conversation-filter-count-groups')).toHaveTextContent('3');
        // The chat list is under it, hidden and told it is not on the screen.
        expect(messages()).toHaveAttribute('data-shown', 'false');
    });

    it('the header\'s Invite button still lands on People\'s Invites', async () => {
        await open();
        fireEvent.click(screen.getByTestId('header-invite'));
        expect(await screen.findByTestId('people-page')).toHaveAttribute('data-initial-view', 'invites');
        expect(lit()).toEqual(['Chat']);
    });

    it('the side menu\'s People row lands there too, and lights itself there', async () => {
        await open();
        const aside = document.querySelector('aside') as HTMLElement;
        const row = () => within(aside).getByRole('button', { name: /People/ });
        fireEvent.click(row());
        await screen.findByTestId('people-page');
        expect(row()).toHaveAttribute('aria-current', 'page');
        expect(within(aside).getByRole('button', { name: /Chat/ })).not.toHaveAttribute('aria-current');
    });

    it('the switch\'s Groups goes to the chat list on Groups', async () => {
        await open();
        await toPeopleFromChat();
        fireEvent.click(paneButton(/Groups/));
        expect(screen.queryByTestId('people-page')).toBeNull();
        expect(messages()).toHaveAttribute('data-pane', 'groups');
        expect(messages()).toHaveAttribute('data-shown', 'true');
    });

    it('Chat tapped on People goes back to the chat list, and a chat left open under People is closed on the way in', async () => {
        await open();
        fireEvent.click(tab('Chat'));
        await screen.findByTestId('messages-page');
        const before = Number(messages().getAttribute('data-home'));
        fireEvent.click(screen.getByText('pane: People'));
        await screen.findByTestId('people-page');
        const onPeople = Number(messages().getAttribute('data-home'));
        expect(onPeople).toBeGreaterThan(before);
        fireEvent.click(tab('Chat'));
        expect(screen.queryByTestId('people-page')).toBeNull();
        expect(messages()).toHaveAttribute('data-shown', 'true');
        expect(Number(messages().getAttribute('data-home'))).toBeGreaterThan(onPeople);
    });

    it('where the forum is on, People keeps the Chats · Forum switch and Forum goes to the Forum', async () => {
        info.features = { beans: true, decisions: true, invites: true, forum: true };
        await open();
        await toPeopleFromChat();
        const frame = screen.getByTestId('chat-frame-switch');
        expect(within(frame).getByTestId('chat-side-chats')).toHaveAttribute('aria-selected', 'true');
        fireEvent.click(within(frame).getByTestId('chat-side-forum'));
        expect(await screen.findByTestId('forum-page')).toBeInTheDocument();
        expect(screen.queryByTestId('people-page')).toBeNull();
        expect(lit()).toEqual(['Chat']);
    });

    // Review of #3539: the tour moved to Chat's step, and its effect then took the member from People to the chat list.
    describe('during the tour, People still opens, on the first tap', () => {
        const PEOPLE_WAYS: Array<[string, () => void, string]> = [
            ["the header's Invite button", () => fireEvent.click(screen.getByTestId('header-invite')), 'invites'],
            ["the side menu's People row", () => fireEvent.click(within(document.querySelector('aside') as HTMLElement).getByRole('button', { name: /People/ })), 'friends'],
        ];
        it.each(PEOPLE_WAYS)('%s', async (_way, tap, view) => {
            await open();
            act(() => { startTour('my-user-pubkey', { global: false, beans: true, showcase: false }, 0); });
            tap();
            expect(await screen.findByTestId('people-page')).toHaveAttribute('data-initial-view', view);
            await act(async () => {});
            expect(screen.getByTestId('people-page')).toBeInTheDocument();
            expect(lit()).toEqual(['Chat']);
            // The tour followed to Chat's step, so Chat's own tab is the list again.
            fireEvent.click(tab('Chat'));
            expect(screen.queryByTestId('people-page')).toBeNull();
            expect(messages()).toHaveAttribute('data-shown', 'true');
        });
    });
});
