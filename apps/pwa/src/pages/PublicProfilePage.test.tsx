import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import React from 'react';
import { PublicProfilePage } from './PublicProfilePage';
import { TreasuryDetailPage } from './TreasuryDetailPage';
import type { BeanPoolIdentity } from '../lib/identity';
import { getMemberProfile, getFriends, addFriendApi, reportAbuse, type MemberProfile, type BalanceInfo } from '../lib/api';
import { ARCHETYPES } from '@beanpool/core';
import { blockUser, unblockUser, isUserBlocked } from '../lib/blocklist';
import { childSafetyGoesAtOnce } from '../member-sheet.test-support';

vi.mock('../lib/avatar', () => ({
    resolveAvatarUrl: vi.fn((url) => url),
}));

vi.mock('../components/ImageLightbox', () => ({
    ImageLightbox: () => null,
}));

vi.mock('../components/ReportModal', () => ({
    ReportModal: () => null,
}));

vi.mock('../components/ArchetypeQuizModal', () => ({
    ArchetypeQuizModal: () => null,
}));

vi.mock('../components/ChannelChips', () => ({
    ChannelChips: () => null,
}));

// The member's private contacts: not open in this browser, but for the test that opens them.
const contactsHere = vi.hoisted(() => ({ open: false }));
vi.mock('../lib/contacts-store', async (importOriginal) => ({
    ...await importOriginal<typeof import('../lib/contacts-store')>(),
    openContacts: vi.fn(async () => {}),
    changeContacts: vi.fn(async () => ({ contacts: [], removed: [] })),
    useContacts: () => (contactsHere.open ? { key: 'my-user-pubkey', phase: 'ready', list: { contacts: [], removed: [] }, newer: false } : { key: null, phase: 'idle', list: null, newer: false }),
}));

vi.mock('../lib/blocked-here', () => ({ afterBlockWords: vi.fn(async (said: string) => said) }));
vi.mock('../lib/blocklist', () => ({
    isUserBlocked: vi.fn(() => false),
    blockUser: vi.fn(),
    unblockUser: vi.fn(),
    onBlocklistUpdated: vi.fn(() => () => {}),
}));

const mockIdentity: BeanPoolIdentity = {
    publicKey: 'my-user-pubkey',
    privateKey: 'my-user-privkey',
    callsign: 'Alice',
    createdAt: '2026-01-01T00:00:00.000Z',
};

const mockProfile: MemberProfile = {
    publicKey: 'peer-pubkey-123',
    callsign: 'Bob',
    avatar: null,
    bio: 'Test bio',
    role: 'member',
    stats: {
        ratingsReceivedCount: 0,
        averageRating: 0,
    },
} as any;

const mockBalance: BalanceInfo = {
    balance_c: 10000,
    floor_c: -50000,
    commonsBalance_c: 0,
    callsign: 'Alice',
    tier: 'contributor' as any,
};

const mockTreasuryDetail: any = {
    publicKey: 'treasury-pubkey-123',
    name: 'Community Bakery',
    description: 'Fresh bread for all',
    balance_c: 50000,
    avatar: null,
    created_at: '2026-09-01T00:00:00.000Z',
    signers: [
        { publicKey: 'my-user-pubkey', callsign: 'Alice', role: 'admin' },
    ],
    rules: {
        approval_threshold: 1,
        auto_payout_limit: 0,
    },
    activity: [],
} as any;

vi.mock('../lib/api', () => ({
    nodeAddress: () => 'https://riverside.example',
    getMemberProfile: vi.fn(async () => mockProfile),
    updateMemberProfile: vi.fn(),
    getMemberRatings: vi.fn(async () => []),
    getMarketplacePosts: vi.fn(async () => []),
    getBalance: vi.fn(async () => mockBalance),
    getRatingsGiven: vi.fn(async () => []),
    getFriends: vi.fn(async () => []),
    addFriendApi: vi.fn(async () => ({ success: true })),
    removeFriendApi: vi.fn(async () => ({ success: true })),
    submitRating: vi.fn(),
    reportAbuse: vi.fn(async () => ({ success: true })),
    getPublicChannels: vi.fn(async () => []),
    getTreasury: vi.fn(async () => mockTreasuryDetail),
    getTreasuryDetail: vi.fn(async () => mockTreasuryDetail),
    getTreasuries: vi.fn(async () => []),
    // The enterprise page's Decisions block (components/EnterpriseDecisions.tsx): no keepers' vote here.
    getEnterpriseDecisions: vi.fn(async () => null),
    proposeEnterpriseDecision: vi.fn(async () => ({ success: true })),
    voteEnterpriseDecision: vi.fn(async () => ({ success: true })),
    getMyVouching: vi.fn(async () => null),
}));

describe('PublicProfilePage & TreasuryDetailPage bottom padding regression (#791 / #792)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('PublicProfilePage applies shared --bottom-nav-offset padding instead of a hardcoded magic number', async () => {
        render(
            <PublicProfilePage
                identity={mockIdentity}
                pubkey="peer-pubkey-123"
                onBack={vi.fn()}
                onMessage={vi.fn()}
                onNavigatePost={vi.fn()}
            />
        );

        await waitFor(() => {
            expect(screen.getByText('Trust Profile')).toBeInTheDocument();
        });

        // The profile banner/content container must derive padding from --bottom-nav-offset
        const bannerHeading = screen.getByText('Trust Profile');
        const rootContainer = bannerHeading.closest('[data-testid="page-overlay"]');
        expect(rootContainer).not.toBeNull();

        const profileContent = rootContainer?.querySelector('.max-w-2xl.mx-auto.pb-20');
        expect(profileContent).not.toBeNull();
        expect(profileContent).toHaveStyle({
            paddingBottom: 'calc(var(--bottom-nav-offset) + 4rem)',
        });
    });

    it('TreasuryDetailPage applies shared --bottom-nav-offset padding instead of a hardcoded magic number', async () => {
        render(
            <TreasuryDetailPage
                identity={mockIdentity}
                pubkey="treasury-pubkey-123"
                onBack={vi.fn()}
                onNavigatePost={vi.fn()}
            />
        );

        await waitFor(() => {
            expect(screen.getAllByText('Community Bakery').length).toBeGreaterThan(0);
        });

        const headerTitle = screen.getAllByText('Community Bakery')[0];
        const rootContainer = headerTitle.closest('[data-testid="page-overlay"]');
        expect(rootContainer).not.toBeNull();

        const detailContent = rootContainer?.querySelector('.max-w-2xl.mx-auto');
        expect(detailContent).not.toBeNull();
        expect(detailContent).toHaveStyle({
            paddingBottom: 'calc(var(--bottom-nav-offset) + 4rem)',
        });
    });
});

// Both pages were `fixed inset-0 bg-nature-100 dark:bg-black`: a full-viewport layer that covered the
// desktop sidebar, and an opaque flat fill that replaced the doodle wallpaper with plain black in dark
// mode. They now carry .page-overlay, which stops at the sidebar on md+ and repaints the wallpaper over
// its own ground (index.css). jsdom lays nothing out, so the class — and the absence of the two it
// replaced — is what the assertion can hold on to; the CSS contract itself is asserted in
// AppBottomNav.test.tsx.
describe('Full-page views are .page-overlay, not a viewport-wide opaque sheet', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('PublicProfilePage stops at the sidebar and drops the flat bg-nature-100 / dark:bg-black fill', async () => {
        render(
            <PublicProfilePage
                identity={mockIdentity}
                pubkey="peer-pubkey-123"
                onBack={vi.fn()}
                onMessage={vi.fn()}
                onNavigatePost={vi.fn()}
            />
        );
        await waitFor(() => expect(screen.getByText('Trust Profile')).toBeInTheDocument());

        const root = screen.getByTestId('page-overlay');
        const classes = root.className.split(/\s+/);
        expect(classes).toContain('page-overlay');
        expect(classes).toContain('z-[110]');   // still above the mobile header
        expect(classes).not.toContain('inset-0');
        expect(classes).not.toContain('fixed'); // position now comes from .page-overlay
        expect(classes).not.toContain('bg-nature-100');
        expect(classes).not.toContain('dark:bg-black');
    });

    it('TreasuryDetailPage stops at the sidebar and drops the flat bg-nature-100 / dark:bg-black fill', async () => {
        render(
            <TreasuryDetailPage
                identity={mockIdentity}
                pubkey="treasury-pubkey-123"
                onBack={vi.fn()}
                onNavigatePost={vi.fn()}
            />
        );
        await waitFor(() => expect(screen.getAllByText('Community Bakery').length).toBeGreaterThan(0));

        const root = screen.getByTestId('page-overlay');
        const classes = root.className.split(/\s+/);
        expect(classes).toContain('page-overlay');
        expect(classes).toContain('z-[110]');
        expect(classes).not.toContain('inset-0');
        expect(classes).not.toContain('fixed');
        expect(classes).not.toContain('bg-nature-100');
        expect(classes).not.toContain('dark:bg-black');
    });
});

describe('PublicProfilePage Collaboration Chemistry names no archetype', () => {
    const archetypeJson = (primary: string) => JSON.stringify({ primary, secondary: 'sage', mode: 'quick', updatedAt: '2026-09-01T00:00:00.000Z' });
    const typeNames = Object.values(ARCHETYPES).flatMap((a) => [a.name, a.name.replace(/^The\s+/, '')]);

    beforeEach(() => {
        vi.clearAllMocks();
        sessionStorage.clear();
    });

    // spark + weaver is a complementary pair (headline was "The Spark + The Weaver");
    // weaver + weaver is kindred (headline was "Shared Weaver intuition").
    it.each([
        ['spark', 'weaver', 'Complementary Synergy'],
        ['weaver', 'weaver', 'Kindred Rhythms'],
        ['artisan', 'sage', 'Balanced Collaboration'],
    ])('viewer %s looking at a %s: card and outreach message carry no type name', async (viewerType, peerType, title) => {
        vi.mocked(getMemberProfile).mockImplementation(async (pk: string) => (
            pk === 'my-user-pubkey'
                ? ({ ...mockProfile, publicKey: pk, callsign: 'Alice', archetype: archetypeJson(viewerType) } as any)
                : ({ ...mockProfile, archetype: archetypeJson(peerType) } as any)
        ));
        const onMessage = vi.fn();
        render(
            <PublicProfilePage
                identity={mockIdentity}
                pubkey="peer-pubkey-123"
                onBack={vi.fn()}
                onMessage={onMessage}
                onNavigatePost={vi.fn()}
            />
        );

        const cardTitle = await screen.findByText(title);
        const card = cardTitle.closest('.rounded-2xl') as HTMLElement;
        expect(card).not.toBeNull();
        for (const name of typeNames) {
            expect(card.textContent).not.toContain(name);
        }

        fireEvent.click(screen.getByRole('button', { name: 'Collaborate with Bob' }));
        expect(onMessage).toHaveBeenCalledWith('peer-pubkey-123');
        const prefill = JSON.parse(sessionStorage.getItem('bp_chat_prefill') || '{}');
        expect(prefill.text).toBeTruthy();
        for (const name of typeNames) {
            expect(prefill.text).not.toContain(name);
        }
        vi.mocked(getMemberProfile).mockImplementation(async () => mockProfile);
    });
});

describe('PublicProfilePage: a block or an unblock the community did not take is not shown as done', () => {
    const renderProfile = () => render(
        <PublicProfilePage identity={mockIdentity} pubkey="peer-pubkey-123" onBack={vi.fn()} onMessage={vi.fn()} onNavigatePost={vi.fn()} />
    );

    /** The ⋯ menu's row, then the sheet it opens. */
    const openSheet = async (row: string, kind: 'report' | 'block' | 'unblock') => {
        fireEvent.click(await screen.findByRole('button', { name: 'More options' }));
        fireEvent.click(screen.getByRole('button', { name: row }));
        return screen.getByTestId(`member-sheet-${kind}`);
    };

    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        vi.spyOn(window, 'alert').mockImplementation(() => {});
    });
    afterEach(() => {
        // Neither the browser's question nor its message box, at any door of the profile.
        expect(window.confirm).not.toHaveBeenCalled();
        expect(window.alert).not.toHaveBeenCalled();
        vi.mocked(isUserBlocked).mockReturnValue(false);
    });

    it('Report and Block are once on the page: in the ⋯ menu, never beside the title or at the foot', async () => {
        renderProfile();
        const more = await screen.findByRole('button', { name: 'More options' });
        expect(more).toHaveAttribute('aria-haspopup', 'dialog');
        expect(more.className).toContain('min-h-[48px]');
        expect(screen.queryByRole('button', { name: /Report|Block/ })).toBeNull();
        expect(document.body.textContent).not.toMatch(/instantly hide|Report Member/);
        fireEvent.click(more);
        expect(screen.getAllByRole('button', { name: /Report|Block/ }).map((b) => b.textContent)).toEqual(['Report Bob', 'Block Bob']);
    });

    // The deciding reviews of #3502 and #3509: the menu's row that opened the sheet is gone when it closes, so focus was lost.
    it.each([
        ['Cancel', () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
        ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
        ['Add', () => fireEvent.click(screen.getByRole('button', { name: 'Add' }))],
    ] as const)('Add to my contacts opens with focus on its title, and closing it by %s returns focus to the ⋯ button', async (_how, close) => {
        contactsHere.open = true;
        try {
            renderProfile();
            const more = await screen.findByRole('button', { name: 'More options' });
            more.focus();
            fireEvent.click(more);
            const row = screen.getByTestId('add-to-contacts');
            row.focus();
            fireEvent.click(row);
            expect(screen.getByRole('heading', { name: 'Add @Bob to your contacts' })).toHaveFocus();
            close();
            await waitFor(() => expect(screen.queryByTestId('add-to-contacts-sheet')).toBeNull());
            expect(more).toHaveFocus();
        } finally {
            contactsHere.open = false;
        }
    });

    it.each([['Report Bob', 'report'], ['Block Bob', 'block']] as const)('Child safety from %s reaches the owners at once', async (row, kind) => {
        renderProfile();
        await openSheet(row, kind);
        await childSafetyGoesAtOnce(kind, 'peer-pubkey-123', vi.mocked(reportAbuse) as unknown as Mock, vi.mocked(blockUser) as unknown as Mock);
    });

    it('Block alone tells the moderators nothing, and Escape closes the sheet before it leaves the profile', async () => {
        const onBack = vi.fn();
        render(<PublicProfilePage identity={mockIdentity} pubkey="peer-pubkey-123" onBack={onBack} onMessage={vi.fn()} onNavigatePost={vi.fn()} />);
        await openSheet('Block Bob', 'block');
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(screen.queryByTestId('member-sheet-block')).toBeNull();
        expect(onBack).not.toHaveBeenCalled();
        expect(blockUser).not.toHaveBeenCalled();
        const sheet = await openSheet('Block Bob', 'block');
        fireEvent.click(within(sheet).getByTestId('member-sheet-go'));
        await screen.findByTestId('member-sheet-done');
        expect(blockUser).toHaveBeenCalledWith('peer-pubkey-123');
        expect(reportAbuse).not.toHaveBeenCalled();
    });

    it('a block that failed says so in the community\'s words, and the button still offers Block', async () => {
        vi.mocked(blockUser).mockRejectedValueOnce(new Error('Couldn’t reach your community, so they are not blocked. Check your connection and try again.'));
        renderProfile();
        const sheet = await openSheet('Block Bob', 'block');
        fireEvent.click(within(sheet).getByTestId('member-sheet-go'));
        await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t reach your community, so they are not blocked. Check your connection and try again.'));
        expect(screen.queryByTestId('member-sheet-done')).toBeNull();
        fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }));
        fireEvent.click(screen.getByRole('button', { name: 'More options' }));
        expect(screen.getByRole('button', { name: 'Block Bob' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Unblock Bob' })).toBeNull();
    });

    it('an unblock that failed says so, and they stay blocked', async () => {
        vi.mocked(isUserBlocked).mockReturnValue(true);
        vi.mocked(unblockUser).mockRejectedValueOnce(new Error('Couldn’t reach your community, so they are still blocked. Check your connection and try again.'));
        renderProfile();
        const sheet = await openSheet('Unblock Bob', 'unblock');
        fireEvent.click(within(sheet).getByTestId('member-sheet-go'));
        await waitFor(() => expect(within(sheet).getByRole('alert')).toHaveTextContent('Couldn’t reach your community, so they are still blocked. Check your connection and try again.'));
        expect(screen.queryByTestId('member-sheet-done')).toBeNull();
        fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }));
        fireEvent.click(screen.getByRole('button', { name: 'More options' }));
        expect(screen.getByRole('button', { name: 'Unblock Bob' })).toBeInTheDocument();
    });

    it('says nothing about a block list that is full: the community keeps the whole list', async () => {
        renderProfile();
        await openSheet('Block Bob', 'block');
        expect(screen.queryByText(/Your block list is full/)).toBeNull();
    });
});

describe('PublicProfilePage: Message and Add friend/Friend toggle at the top of the profile (S0)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders Message and + Add friend buttons directly under the name (above bio)', async () => {
        const onMessage = vi.fn();
        render(
            <PublicProfilePage
                identity={mockIdentity}
                pubkey="peer-pubkey-123"
                onBack={vi.fn()}
                onMessage={onMessage}
                onNavigatePost={vi.fn()}
            />
        );

        await waitFor(() => expect(screen.getByText('Trust Profile')).toBeInTheDocument());

        const msgBtn = screen.getByRole('button', { name: /Message/i });
        expect(msgBtn).toBeInTheDocument();
        // Label must be 'Message', not 'Send Message'
        expect(msgBtn.textContent).toContain('Message');
        expect(msgBtn.textContent).not.toContain('Send Message');

        // Check Add friend button exists
        const addBtn = screen.getByRole('button', { name: /\+ Add friend/i });
        expect(addBtn).toBeInTheDocument();

        // Message and Add friend appear before the bio in DOM order
        const bioEl = screen.getByText(`"${mockProfile.bio}"`);
        expect(msgBtn.compareDocumentPosition(bioEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        // Clicking Message invokes onMessage
        fireEvent.click(msgBtn);
        expect(onMessage).toHaveBeenCalledWith('peer-pubkey-123');
    });

    it('clicking + Add friend calls addFriendApi and toggles to ✓ Friend', async () => {
        render(
            <PublicProfilePage
                identity={mockIdentity}
                pubkey="peer-pubkey-123"
                onBack={vi.fn()}
                onMessage={vi.fn()}
                onNavigatePost={vi.fn()}
            />
        );

        await waitFor(() => expect(screen.getByText('Trust Profile')).toBeInTheDocument());
        const addBtn = screen.getByRole('button', { name: /\+ Add friend/i });
        fireEvent.click(addBtn);

        await waitFor(() => {
            expect(screen.getByText('✓ Friend')).toBeInTheDocument();
        });
        expect(addFriendApi).toHaveBeenCalledWith(mockIdentity.publicKey, 'peer-pubkey-123');
    });

    it('displays ✓ Friend when viewing a friend', async () => {
        vi.mocked(getFriends).mockResolvedValueOnce([
            { publicKey: 'peer-pubkey-123', callsign: 'Bob', addedAt: '2026-01-01' } as any,
        ]);
        render(
            <PublicProfilePage
                identity={mockIdentity}
                pubkey="peer-pubkey-123"
                onBack={vi.fn()}
                onMessage={vi.fn()}
                onNavigatePost={vi.fn()}
            />
        );

        await waitFor(() => expect(screen.getByText('Trust Profile')).toBeInTheDocument());
        expect(screen.getByText('✓ Friend')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /\+ Add friend/i })).toBeNull();
    });
});

// Profile S1 (scratch/fable-design/DESIGN-per-community-profile-fable.md §1 "Web"): the web is one community per browser,
// and My Profile reads that community's own row from its node each time it opens, never a copy this browser keeps.
describe("PublicProfilePage: My Profile is this community's row, read from its node", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("the name and photo the node holds for this key, never the browser's saved name", async () => {
        const me = { ...mockIdentity, callsign: 'Browser Name' };
        vi.mocked(getMemberProfile).mockResolvedValueOnce({ ...mockProfile, publicKey: me.publicKey, callsign: 'Alice of Mullum', avatar: '/api/avatar/my-user-pubkey?size=thumb&v=2' } as any);
        render(<PublicProfilePage identity={me} pubkey={me.publicKey} onBack={vi.fn()} onMessage={vi.fn()} onNavigatePost={vi.fn()} />);

        await waitFor(() => expect(screen.getByText('Alice of Mullum')).toBeInTheDocument());
        expect(screen.getByText('My Profile')).toBeInTheDocument();
        expect(getMemberProfile).toHaveBeenCalledWith(me.publicKey, me.publicKey);
        expect(screen.getByRole('img', { name: 'avatar' })).toHaveAttribute('src', '/api/avatar/my-user-pubkey?size=thumb&v=2');
        expect(screen.queryByText('Browser Name')).toBeNull();
    });
});
