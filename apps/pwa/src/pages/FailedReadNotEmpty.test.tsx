/**
 * A failed read is not an empty list (B4 of the 23 Dec 2026 sweep: S7 = P43, S6, P42), on the web.
 *
 * The invariant: a read that did not answer is never drawn as its empty state ("No other groups to join", "No others yet",
 * "No open decisions right now", "No active listings."), as a pool of 0, or as a "Loading..." that never ends. The screen
 * says it couldn't reach the community, with Try again, and keeps what it had.
 *
 * One table: each row makes one read reject (the node unreachable), opens the screen where that read shows, and checks
 * that the empty state is absent and the failed line is present. The control rows answer the same reads with nothing,
 * so the empty states these rows look for are shown when they are true (and, under All, only one of them: P42).
 * The phone's table is apps/native/utils/__tests__/failed-read-not-empty-render.test.ts.
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { ProjectsPage } from './ProjectsPage';
import { PublicProfilePage } from './PublicProfilePage';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';
import { resetReaderFeaturesOnce } from '../lib/features';
import { communityInfoOnce } from '../lib/visitor-lobby-gate';

vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url ?? null) }));
vi.mock('../components/ReportModal', () => ({ ReportModal: () => null }));
vi.mock('../components/ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../components/ArchetypeQuizModal', () => ({ ArchetypeQuizModal: () => null }));
vi.mock('../components/ChannelChips', () => ({ ChannelChips: () => null }));
vi.mock('../lib/blocklist', () => ({
    isUserBlocked: vi.fn(() => false),
    blockUser: vi.fn(),
    unblockUser: vi.fn(),
    onBlocklistUpdated: vi.fn(() => () => {}),
}));
vi.mock('../lib/visitor-lobby-gate', () => ({ communityInfoOnce: vi.fn() }));
vi.mock('../lib/api', () => ({
    // The Commons' reads.
    getTreasuries: vi.fn(),
    getBalance: vi.fn(),
    getDecisions: vi.fn(),
    getCommonsBalance: vi.fn(),
    getAllMembers: vi.fn(async () => []),
    getGroups: vi.fn(),
    getYourGroups: vi.fn(async () => ({ items: [] })),
    getCommunityMe: vi.fn(async () => ({ tier: 'member', features: null })),
    createEnterprise: vi.fn(async () => ({ success: true })),
    // A member's profile's reads.
    getMemberProfile: vi.fn(),
    getMemberRatings: vi.fn(),
    getMarketplacePosts: vi.fn(),
    getRatingsGiven: vi.fn(async () => ({ ratings: [] })),
    getFriends: vi.fn(async () => []),
    getPublicChannels: vi.fn(async () => ({ channels: [] })),
    getMyVouching: vi.fn(async () => null),
    getTrustProfile: vi.fn(async () => null),
    addFriendApi: vi.fn(async () => ({ success: true })),
}));

const me: BeanPoolIdentity = { publicKey: 'my-public-key-1111', privateKey: 'privkey-1111', callsign: 'Alice', createdAt: '2026-01-01T00:00:00Z' };
const PEER = 'peer-public-key-2222';
const INFO = { memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 12345, profile: 'local', features: { beans: true, enterprises: true, decisions: true } };
const unreachable = () => Promise.reject(new TypeError('Failed to fetch'));

/** Every read answers, with nothing in it: the real empty Commons and an empty profile. */
function answerEverything() {
    vi.mocked(communityInfoOnce).mockResolvedValue(INFO as any);
    vi.mocked(api.getTreasuries).mockResolvedValue({ treasuries: [] } as any);
    vi.mocked(api.getBalance).mockResolvedValue({ balance_c: 0, floor_c: 0, commonsBalance_c: 12345, earnedCredit_c: 100, callsign: 'Alice', tier: 'member' } as any);
    vi.mocked(api.getDecisions).mockResolvedValue({ decisions: [], myPoolVoting: null } as any);
    vi.mocked(api.getCommonsBalance).mockResolvedValue({ balance_c: 12345 });
    vi.mocked(api.getGroups).mockResolvedValue([]);
    vi.mocked(api.getMemberProfile).mockResolvedValue({ publicKey: PEER, callsign: 'Bob', role: 'member' } as any);
    vi.mocked(api.getMemberRatings).mockResolvedValue({ average: 0, count: 0, ratings: [] } as any);
    vi.mocked(api.getMarketplacePosts).mockResolvedValue([]);
    // Set here too: clearAllMocks keeps an implementation, so a row that rejected these would leak into the next.
    vi.mocked(api.getRatingsGiven).mockResolvedValue({ ratings: [] });
    vi.mocked(api.getFriends).mockResolvedValue([]);
}

type Row = {
    name: string;
    /** The reads that reject, as the community being unreachable would make them. */
    unreachable: Array<keyof typeof api | 'communityInfo'>;
    screen: 'commons-groups' | 'commons-projects' | 'commons-decide' | 'profile';
    /** The empty-state words that must not stand in for the failed read. */
    never: string[];
    /** The failed line's test id, with Try again inside it. */
    says: string;
    /** The pool card's figure, where the row checks it: a dash, never 0, while the pool is not known. */
    pool?: string;
    /** The voice credits card's figure, where the row checks it: a dash, never 0, while Decisions are not read. */
    credits?: string;
};

const ROWS: Row[] = [
    { name: 'Commons, groups (S7): "No other groups to join" never stands in', unreachable: ['getGroups'], screen: 'commons-groups', never: ['No other groups to join', 'No others yet'], says: 'commons-find-failed' },
    { name: 'Commons, enterprises (S7 = P43): the Projects chip never says "No projects to back yet"', unreachable: ['getTreasuries'], screen: 'commons-projects', never: ['No projects to back yet', 'Start a project'], says: 'commons-find-failed' },
    { name: 'Commons, Decide (S7): never "No open decisions right now"', unreachable: ['getDecisions'], screen: 'commons-decide', never: ['No open decisions right now'], says: 'decide-failed', credits: '—' },
    { name: 'Commons, the pool (S7): unknown is a dash, never 0', unreachable: ['communityInfo', 'getBalance', 'getCommonsBalance', 'getTreasuries', 'getGroups'], screen: 'commons-groups', never: ['No other groups to join', 'No others yet'], says: 'commons-find-failed', pool: '—' },
    { name: 'A member\'s profile (S6): never "Loading..." once the read is over', unreachable: ['getMemberProfile'], screen: 'profile', never: ['Loading...'], says: 'profile-read-failed' },
    { name: 'A member\'s profile, their listings: never "No active listings."', unreachable: ['getMarketplacePosts'], screen: 'profile', never: ['No active listings.'], says: 'profile-read-failed' },
];

async function open(screenName: Row['screen']) {
    if (screenName === 'profile') {
        render(<PublicProfilePage identity={me} pubkey={PEER} onBack={() => {}} onMessage={() => {}} onNavigatePost={() => {}} />);
        // The read is over when the spinner under the header has gone.
        await waitFor(() => expect(document.querySelector('.animate-spin')).toBeNull());
        return;
    }
    render(<ProjectsPage identity={me} isMember={true} initialSection={screenName === 'commons-decide' ? 'decide' : 'groups'} />);
    if (screenName === 'commons-decide') {
        await screen.findByRole('tab', { name: /Open Decisions/ });
    } else {
        await waitFor(() => expect(screen.queryByText('Loading groups...')).toBeNull());
        await waitFor(() => expect(screen.queryByText('Loading enterprises…')).toBeNull());
    }
    if (screenName === 'commons-projects') {
        fireEvent.click(within(await screen.findByTestId('group-filter-chips')).getByRole('button', { name: '🌱 Projects' }));
    }
}

describe('a failed read is not an empty list, on the web (B4)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetReaderFeaturesOnce();
        answerEverything();
    });
    afterEach(() => resetReaderFeaturesOnce());

    it.each(ROWS)('$name', async (row) => {
        for (const read of row.unreachable) {
            if (read === 'communityInfo') vi.mocked(communityInfoOnce).mockImplementation(unreachable);
            else vi.mocked(api[read] as any).mockImplementation(unreachable);
        }
        await open(row.screen);
        const failed = await screen.findByTestId(row.says);
        expect(within(failed).getByRole('button', { name: 'Try again' })).toBeTruthy();
        expect(failed.textContent).toMatch(/Couldn't reach your community/);
        for (const words of row.never) expect(screen.queryByText(words), words).toBeNull();
        if (row.pool !== undefined) expect(screen.getByTestId('commons-pool-figure').textContent?.trim()).toBe(row.pool);
        if (row.credits !== undefined) expect(screen.getByTestId('voice-credits-card').textContent).toContain(row.credits);
    });

    it('control: every read answers with nothing, so the Commons shows ONE empty card under All (P42) and the pool as read', async () => {
        await open('commons-groups');
        await screen.findByText('No others yet');
        expect(screen.queryByText('No other groups to join'), 'a second empty card under the first').toBeNull();
        expect(screen.queryByTestId('commons-find-failed')).toBeNull();
        expect(screen.getByTestId('commons-pool-figure').textContent).toContain('123.45');
        // Half a 320 px screen: the word goes under the figure, never cut with "…".
        expect(screen.getByTestId('commons-pool-figure')).toHaveClass('break-words');
        expect(screen.getByTestId('commons-pool-figure')).not.toHaveClass('truncate');
    });

    it('control: the chat chip keeps its own empty card', async () => {
        await open('commons-groups');
        fireEvent.click(within(await screen.findByTestId('group-filter-chips')).getByRole('button', { name: '👥 Chat groups' }));
        await screen.findByText('No other groups to join');
    });

    it('control: Decide keeps its own empty card', async () => {
        await open('commons-decide');
        await screen.findByText('No open decisions right now');
        expect(screen.queryByTestId('decide-failed')).toBeNull();
    });

    it('control: a profile that answers shows the name and its empty listings, and no failed line', async () => {
        await open('profile');
        expect(screen.getByText('Bob')).toBeTruthy();
        expect(screen.getByText('No active listings.')).toBeTruthy();
        expect(screen.queryByTestId('profile-read-failed')).toBeNull();
    });

    it('Try again reads the profile again, and its name replaces the failed line', async () => {
        vi.mocked(api.getMemberProfile).mockImplementationOnce(unreachable);
        await open('profile');
        fireEvent.click(within(await screen.findByTestId('profile-read-failed')).getByRole('button', { name: 'Try again' }));
        await screen.findByText('Bob');
        await waitFor(() => expect(screen.queryByTestId('profile-read-failed')).toBeNull());
    });

    it('Groups that fail on a later read keep the list they had, under the failed line', async () => {
        vi.mocked(api.getGroups).mockResolvedValue([{ id: 'g1', name: 'Seed swap circle', category: 'social', joinPolicy: 'open', memberCount: 4 } as any]);
        await open('commons-groups');
        await screen.findByText('Seed swap circle');
        vi.mocked(api.getGroups).mockImplementation(unreachable);
        // Leaving Groups and coming back reads them again; this time the community doesn't answer.
        const tabs = screen.getByTestId('commons-section-tabs');
        fireEvent.click(within(tabs).getByRole('button', { name: /Decide/ }));
        fireEvent.click(within(tabs).getByRole('button', { name: /Groups/ }));
        await screen.findByTestId('commons-find-failed');
        expect(screen.getByText('Seed swap circle')).toBeTruthy();
    });

    // #3452 review: a read the node ANSWERED (its own 404 "Member not found", a refusal) is not a failed read. Each profile
    // read, rejected each way: only a rejection without the node's answer shows the failed line and Try again.
    const nodeSays = (status: number, message: string) => () => Promise.reject(Object.assign(new Error(message), { status }));
    const proxyPage = (status: number) => () => Promise.reject(Object.assign(new Error('Not Found'), { status, unsaid: true }));
    const WAYS: Array<{ way: string; reject: () => Promise<never>; failed: boolean }> = [
        { way: 'unreachable', reject: unreachable, failed: true },
        { way: 'the node\'s own 404', reject: nodeSays(404, 'Member not found'), failed: false },
        { way: 'the node\'s own refusal (403)', reject: nodeSays(403, 'This is for members of this community'), failed: false },
        { way: 'a proxy\'s 404 page, not the node\'s answer', reject: proxyPage(404), failed: true },
        { way: 'a node error (500)', reject: nodeSays(500, 'boom'), failed: true },
    ];
    const READS: Array<{ read: keyof typeof api; self: boolean }> = [
        { read: 'getMemberProfile', self: false }, { read: 'getMemberRatings', self: false },
        { read: 'getMarketplacePosts', self: false }, { read: 'getFriends', self: false },
        { read: 'getMemberProfile', self: true }, { read: 'getRatingsGiven', self: true },
        { read: 'getFriends', self: true }, { read: 'getBalance', self: true },
    ];
    const TABLE = READS.flatMap((r) => WAYS.map((w) => ({ ...r, ...w })));

    it.each(TABLE)('profile ($self = own), $read rejected by $way: the failed line shows only when it did not answer', async (row) => {
        vi.mocked(api[row.read] as any).mockImplementation(row.reject);
        render(<PublicProfilePage identity={me} pubkey={row.self ? me.publicKey : PEER} onBack={() => {}} onMessage={() => {}} onNavigatePost={() => {}} />);
        await waitFor(() => expect(document.querySelector('.animate-spin')).toBeNull());
        if (row.failed) {
            const line = await screen.findByTestId('profile-read-failed');
            expect(within(line).getByRole('button', { name: 'Try again' })).toBeTruthy();
        } else {
            expect(screen.queryByTestId('profile-read-failed')).toBeNull();
            expect(screen.queryByText(/Couldn't reach your community/)).toBeNull();
        }
    });

    it('a key the node holds no member for (a guest\'s own, from the sidebar): the node\'s "Member not found", no Try again', async () => {
        vi.mocked(api.getMemberProfile).mockImplementation(nodeSays(404, 'Member not found'));
        vi.mocked(api.getBalance).mockImplementation(nodeSays(404, 'Member not found'));
        render(<PublicProfilePage identity={me} pubkey={me.publicKey} onBack={() => {}} onMessage={() => {}} onNavigatePost={() => {}} />);
        expect((await screen.findByTestId('profile-not-here')).textContent).toBe('Member not found');
        expect(screen.queryByTestId('profile-read-failed')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
        expect(screen.queryByText('Loading...')).toBeNull();
        // The balance's 404 answered too (no member, no trades): its figure is the node's answer, not a dash.
        expect(screen.getByTestId('profile-trades-count').textContent?.trim()).toBe('0');
    });

    // Walk of 25 Dec, row D (the phone's twin): a key nobody has is never a believable member. The node's own 404 or 403
    // for another member's profile, and no answer: [the way, the tick and Message / + Add friend shown]. Walk of 26 Dec,
    // "Also seen" 3: until the node has answered with someone, nothing person-shaped is offered, so the 403 and no-answer
    // rows (true before) now draw neither: the web holds no card of its own to know the key by.
    it.each([
        { way: 'the node\'s own 404 (Member not found)', reject: nodeSays(404, 'Member not found'), member: false },
        { way: 'the node\'s own refusal (403)', reject: nodeSays(403, 'This is for members of this community'), member: false },
        { way: 'unreachable', reject: unreachable, member: false },
        { way: 'answered', reject: null, member: true },
    ])('another member\'s profile, $way: the tick and Message shown = $member', async ({ reject, member }) => {
        if (reject) vi.mocked(api.getMemberProfile).mockImplementation(reject);
        render(<PublicProfilePage identity={me} pubkey={PEER} onBack={() => {}} onMessage={() => {}} onNavigatePost={() => {}} />);
        await waitFor(() => expect(document.querySelector('.animate-spin')).toBeNull());
        await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull());
        expect(!!screen.queryByText('✓'), 'the tick').toBe(member);
        expect(!!screen.queryByRole('button', { name: /Message/ }), 'Message').toBe(member);
        expect(!!screen.queryByRole('button', { name: '+ Add friend' }), '+ Add friend').toBe(member);
    });

    it('a profile read that did not answer says nothing of "Member not found"', async () => {
        vi.mocked(api.getMemberProfile).mockImplementation(unreachable);
        await open('profile');
        await screen.findByTestId('profile-read-failed');
        expect(screen.queryByTestId('profile-not-here')).toBeNull();
    });

    it('your own profile: a friends read that failed draws Friends as a dash, never 0, under the failed line', async () => {
        vi.mocked(api.getFriends).mockImplementation(unreachable);
        render(<PublicProfilePage identity={me} pubkey={me.publicKey} onBack={() => {}} onMessage={() => {}} onNavigatePost={() => {}} />);
        await screen.findByTestId('profile-read-failed');
        expect(screen.getByTestId('profile-friends-count').textContent?.trim()).toBe('—');
        expect(screen.getByTestId('profile-trades-count').textContent?.trim()).toBe('0');
    });

    it('your own profile: a balance read that failed draws Trades as a dash, never 0, under the failed line', async () => {
        vi.mocked(api.getBalance).mockImplementation(unreachable);
        render(<PublicProfilePage identity={me} pubkey={me.publicKey} onBack={() => {}} onMessage={() => {}} onNavigatePost={() => {}} />);
        await screen.findByTestId('profile-read-failed');
        expect(screen.getByTestId('profile-trades-count').textContent?.trim()).toBe('—');
        expect(screen.getByTestId('profile-friends-count').textContent?.trim()).toBe('0');
    });

    it('control: your own profile, every read answering, draws Friends and Trades as read, and no failed line', async () => {
        vi.mocked(api.getFriends).mockResolvedValue([{ publicKey: PEER, callsign: 'Bob' }] as any);
        vi.mocked(api.getBalance).mockResolvedValue({ balance_c: 0, floor_c: 0, commonsBalance_c: 0, earnedCredit_c: 0, callsign: 'Alice', tier: 'member', trustStats: { tradeCount: 3 } } as any);
        render(<PublicProfilePage identity={me} pubkey={me.publicKey} onBack={() => {}} onMessage={() => {}} onNavigatePost={() => {}} />);
        await waitFor(() => expect(screen.getByTestId('profile-trades-count').textContent?.trim()).toBe('3'));
        expect(screen.getByTestId('profile-friends-count').textContent?.trim()).toBe('1');
        expect(screen.queryByTestId('profile-read-failed')).toBeNull();
    });
});
