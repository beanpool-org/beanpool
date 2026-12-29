import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { ProjectsPage } from './ProjectsPage';
import { TreasuryDetailPage } from './TreasuryDetailPage';
import type { BeanPoolIdentity } from '../lib/identity';
import type { Treasury, BalanceInfo } from '../lib/api';
import { getTreasuries, getBalance, getDecisions, createEnterprise, getAllMembers, getCommonsBalance, getGroups } from '../lib/api';
import * as apiModule from '../lib/api';

vi.mock('../lib/avatar', () => ({
    resolveAvatarUrl: vi.fn((url) => url),
}));

vi.mock('../components/ImageLightbox', () => ({
    ImageLightbox: () => null,
}));

vi.mock('../components/ReportModal', () => ({
    ReportModal: () => null,
}));

// The node's /api/community/info, read once per page load. By default it says nothing about Decisions, as every node
// before the switch: every test above the votes-off block runs as it always has.
vi.mock('../lib/visitor-lobby-gate', () => ({
    communityInfoOnce: vi.fn(async () => ({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local', features: {} })),
}));
import { communityInfoOnce } from '../lib/visitor-lobby-gate';
import { sampleTreasuries } from '../components/ShowcasePreviews';

const mockTreasuries: Treasury[] = [
    {
        publicKey: 'treasury-1',
        name: 'Community Garden Solar Irrigation',
        callsign: 'garden-solar',
        purpose: 'Installing solar-powered automated water pumps and drip irrigation lines for community plots.',
        balance_c: 15000,
        creditLine_c: 0,
        liveOffers: 1,
        goalAmount_c: 50000,
        currentAmount_c: 15000,
        deadlineAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        lifecycle: 'bounded',
        status: 'active',
        avatar: null,
    },
    {
        publicKey: 'treasury-mine',
        name: 'My Own Tool Library Project',
        callsign: 'tool-library',
        purpose: 'Purchasing shared carpentry tools for the community workshop.',
        balance_c: 0,
        creditLine_c: 0,
        liveOffers: 0,
        goalAmount_c: 30000,
        currentAmount_c: 0,
        deadlineAt: null,
        lifecycle: 'bounded',
        status: 'active',
        avatar: null,
    },
];

const mockTreasuryDetail: any = {
    publicKey: 'treasury-1',
    name: 'Community Garden Solar Irrigation',
    callsign: 'garden-solar',
    purpose: 'Installing solar-powered automated water pumps and drip irrigation lines for community plots.',
    balance_c: 15000,
    creditLine_c: 0,
    goalAmount_c: 50000,
    currentAmount_c: 15000,
    deadlineAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    lifecycle: 'bounded',
    status: 'active',
    avatar: null,
    created_at: '2026-09-01T00:00:00.000Z',
    signers: [
        { publicKey: 'keeper-pubkey-123', callsign: 'GardenerBob', role: 'admin' },
    ],
    keepers: [
        { pubkey: 'keeper-pubkey-123', callsign: 'GardenerBob', role: 'admin' },
    ],
    rules: {
        approval_threshold: 1,
        auto_payout_limit: 0,
    },
    posts: [],
    flow: [],
    deferredClaims: [],
};

const mockBalance: BalanceInfo = {
    balance_c: 10000,
    floor_c: -50000,
    commonsBalance_c: 25000,
    earnedCredit_c: 1200,
    callsign: 'CharlieBacker',
    keeperOf: ['treasury-mine'],
    tier: 'contributor' as any,
};

vi.mock('../lib/api', () => ({
    getTreasuries: vi.fn(async () => ({
        treasuries: mockTreasuries,
    })),
    getTreasury: vi.fn(async (pk: string) => {
        if (pk === 'treasury-1') return mockTreasuryDetail;
        return {
            ...mockTreasuryDetail,
            publicKey: pk,
            // Its maker and only keeper, so its lead, whom the node lets cancel it (apps/server db.ts mayCancelProject, `mayCancel`).
            keepers: [{ pubkey: 'my-user-pubkey', callsign: 'Alice', role: 'lead' }],
            mayCancel: true,
        };
    }),
    getBalance: vi.fn(async () => mockBalance),
    createEnterprise: vi.fn(async () => ({ success: true })),
    // The community's own deadline limit, read when a project's form opens: none here, so the node default.
    getMaxProjectExpiryDays: vi.fn(async () => null),
    treasuryPledge: vi.fn(async () => ({ success: true, txId: 'tx-pledge-123' })),
    treasurySweep: vi.fn(async () => ({ success: true })),
    treasuryApprove: vi.fn(async () => ({ success: true })),
    treasuryReject: vi.fn(async () => ({ success: true })),
    treasuryComplete: vi.fn(async () => ({ success: true })),
    treasuryPostOffer: vi.fn(async () => ({ success: true })),
    treasuryPostNeed: vi.fn(async () => ({ success: true })),
    deleteCrowdfundProject: vi.fn(async () => ({ success: true })),
    getDecisions: vi.fn(async () => ({ decisions: [], myPoolVoting: { voiceCredits: 9.6, hasCompletedTrade: true } })),
    getCommonsBalance: vi.fn(async () => ({ balance_c: 25000 })),
    getAllMembers: vi.fn(async () => []),
    getGroups: vi.fn(async () => []),
    getYourGroups: vi.fn(async () => ({ items: [] })),
    createDecision: vi.fn(async () => ({ success: true, decision: { id: 'dec-1' } })),
    proposeDecision: vi.fn(async () => ({ success: true })),
    castDecisionVote: vi.fn(async () => ({ success: true })),
    request: vi.fn(),
    // The enterprise page's Decisions block (components/EnterpriseDecisions.tsx): no keepers' vote here.
    getEnterpriseDecisions: vi.fn(async () => null),
    getGroupDecisions: vi.fn(async () => null),
    proposeGroupDecision: vi.fn(async () => ({ success: true })),
    voteGroupDecision: vi.fn(async () => ({ success: true })),
    proposeEnterpriseDecision: vi.fn(async () => ({ success: true })),
    voteEnterpriseDecision: vi.fn(async () => ({ success: true })),
}));

const backerIdentity: BeanPoolIdentity = {
    publicKey: 'backer-pubkey-456',
    privateKey: 'privkey-456',
    callsign: 'CharlieBacker',
    createdAt: '2026-09-01T00:00:00Z',
};

const creatorIdentity: BeanPoolIdentity = {
    publicKey: 'my-user-pubkey',
    privateKey: 'privkey-mine',
    callsign: 'Alice',
    createdAt: '2026-09-01T00:00:00Z',
};

describe('ProjectsPage regression: Project Detail scroll container & pledge form clearance', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders projects and opens project detail on click via onOpenTreasury', async () => {
        const handleOpenTreasury = vi.fn();
        render(<ProjectsPage identity={backerIdentity} onOpenTreasury={handleOpenTreasury} />);

        await waitFor(() => {
            expect(screen.getByText('Community Garden Solar Irrigation')).toBeInTheDocument();
        });

        // Click on the project card to open detail
        fireEvent.click(screen.getByText('Community Garden Solar Irrigation'));

        expect(handleOpenTreasury).toHaveBeenCalledWith('treasury-1');
    });

    it('supports keyboard navigation (Enter and Space) on enterprise cards', async () => {
        const handleOpenTreasury = vi.fn();
        render(<ProjectsPage identity={backerIdentity} onOpenTreasury={handleOpenTreasury} />);

        await waitFor(() => {
            expect(screen.getByText('Community Garden Solar Irrigation')).toBeInTheDocument();
        });

        const cards = screen.getAllByRole('button').filter(el => el.getAttribute('tabindex') === '0');
        expect(cards.length).toBeGreaterThan(0);
        const firstCard = cards[0];

        // Enter key activates card
        fireEvent.keyDown(firstCard, { key: 'Enter' });
        expect(handleOpenTreasury).toHaveBeenCalledWith('treasury-1');

        handleOpenTreasury.mockClear();

        // Space key activates card
        fireEvent.keyDown(firstCard, { key: ' ' });
        expect(handleOpenTreasury).toHaveBeenCalledWith('treasury-1');
    });

    it('ensures ProjectsPage scroll container has overflow-y: auto and paddingBottom: var(--bottom-nav-offset)', async () => {
        const { container } = render(<ProjectsPage identity={backerIdentity} />);

        await waitFor(() => {
            expect(screen.getByText('Community Garden Solar Irrigation')).toBeInTheDocument();
        });

        // Verify the root page container has overflowY: auto and var(--bottom-nav-offset) clearance (#788)
        const rootContainer = container.firstElementChild as HTMLElement;
        expect(rootContainer).not.toBeNull();
        expect(rootContainer).toHaveStyle({ overflowY: 'auto' });
        expect(rootContainer).toHaveStyle({ paddingBottom: 'var(--bottom-nav-offset)' });
    });

    it('ensures propose enterprise modal has dynamic bottom-nav-offset clearance and closes on Escape', async () => {
        render(<ProjectsPage identity={backerIdentity} />);

        await waitFor(() => {
            expect(screen.getByText('Community Garden Solar Irrigation')).toBeInTheDocument();
        });

        // Click Start something button to open sheet, then choose Enterprise
        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const startSheet = screen.getByRole('dialog', { name: /Start something/i });
        fireEvent.click(within(startSheet).getByRole('button', { name: /^Enterprise/i }));

        const modalHeading = screen.getByRole('heading', { name: 'Start an enterprise' });
        expect(modalHeading).toBeInTheDocument();

        // Verify modal outer container has dynamic paddingBottom clearance (#791)
        const modalContainer = modalHeading.closest('.fixed.inset-0') as HTMLElement;
        expect(modalContainer).not.toBeNull();
        expect(modalContainer).toHaveStyle({ paddingBottom: 'calc(var(--bottom-nav-offset) + 2rem)' });

        // Verify inner modal dialog has overflowY and clearance
        const dialog = screen.getByRole('dialog');
        expect(dialog).toHaveStyle({ paddingBottom: 'calc(var(--bottom-nav-offset) + 1.5rem)' });

        // Press Escape key to close dialog
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(screen.queryByRole('heading', { name: 'Propose an Enterprise / Project' })).not.toBeInTheDocument();
    });

    it('positions pledge form with widened amount input and handles pledge submission in TreasuryDetailPage', async () => {
        render(<TreasuryDetailPage identity={backerIdentity} pubkey="treasury-1" onBack={vi.fn()} />);

        await waitFor(() => {
            expect(screen.getByText('Back this initiative')).toBeInTheDocument();
        });

        // Find pledge button
        const pledgeButton = screen.getByRole('button', { name: /Pledge Beans/i });
        expect(pledgeButton).toBeInTheDocument();

        // Verify Amount input is wide enough for placeholder and 4-digit value (#790)
        const amountInput = screen.getByPlaceholderText('Amount (Beans)');
        expect(amountInput).toBeInTheDocument();
        expect(amountInput.className).toContain('w-32');
        expect(amountInput.className).toContain('min-w-[7.5rem]');
        expect(screen.getByPlaceholderText('Memo (optional)')).toBeInTheDocument();

        // Verify content container has dynamic bottom nav offset clearance (#793)
        const contentContainer = pledgeButton.closest('.max-w-2xl');
        expect(contentContainer).not.toBeNull();
        expect(contentContainer).toHaveStyle({ paddingBottom: 'calc(var(--bottom-nav-offset) + 4rem)' });
    });

    it('renders keeper operational controls for enterprise keeper and preserves treasury actions', async () => {
        render(<TreasuryDetailPage identity={creatorIdentity} pubkey="treasury-mine" onBack={vi.fn()} />);

        // A keeper's controls are the page's Manage tab (DESIGN-shops-round3-enterprise-shopfront §3, S8).
        fireEvent.click(await screen.findByRole('tab', { name: 'Manage' }));
        await waitFor(() => {
            expect(screen.getByText('Operator Controls')).toBeInTheDocument();
        });

        // Keeper sees action buttons (Post Offer, Post Need, To Commons)
        expect(screen.getByRole('button', { name: /Post Offer/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Post Need/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /To Commons/i })).toBeInTheDocument();
    });

    it('renders cancel initiative button for keeper of bounded unfunded project and triggers deletion', async () => {
        const handleBack = vi.fn();
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        vi.spyOn(window, 'alert').mockImplementation(() => {});

        render(<TreasuryDetailPage identity={creatorIdentity} pubkey="treasury-mine" onBack={handleBack} />);

        fireEvent.click(await screen.findByRole('tab', { name: 'Manage' }));
        await waitFor(() => {
            expect(screen.getByRole('button', { name: /Cancel Initiative & Refund Backers/i })).toBeInTheDocument();
        });

        const cancelBtn = screen.getByRole('button', { name: /Cancel Initiative & Refund Backers/i });
        fireEvent.click(cancelBtn);

        await waitFor(() => {
            expect(handleBack).toHaveBeenCalled();
        });
    });

    it('renders live offer count and badge parity on enterprise cards in ProjectsPage', async () => {
        render(<ProjectsPage identity={backerIdentity} />);

        await waitFor(() => {
            expect(screen.getByText('Community Garden Solar Irrigation')).toBeInTheDocument();
        });

        // Project badge
        expect(screen.getAllByText('🌱 PROJECT').length).toBeGreaterThan(0);

        // Live offers count
        expect(screen.getByText(/1 live offer/i)).toBeInTheDocument();
    });
});

describe('ProjectsPage small screens (320x640 at 1.3x text)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('pins only the section tabs; the title, pool cards and filter chips scroll away with the list', async () => {
        const { container } = render(<ProjectsPage identity={backerIdentity} />);

        await waitFor(() => {
            expect(screen.getByText('Community Garden Solar Irrigation')).toBeInTheDocument();
        });

        const stickies = Array.from(container.querySelectorAll('.sticky'));
        expect(stickies).toHaveLength(1);
        const tabs = stickies[0] as HTMLElement;
        expect(tabs).toHaveAttribute('data-testid', 'commons-section-tabs');
        expect(within(tabs).getByText('Decide')).toBeInTheDocument();
        // One Groups list holds projects, enterprises and chat groups (pick 7): no Enterprises tab.
        expect(within(tabs).queryByText('Enterprises')).toBeNull();
        expect(within(tabs).getByText('Groups')).toBeInTheDocument();

        for (const text of ['Commons', 'The Commons', 'Voice credits', '🌱 Projects', '🏛️ Enterprises', '👥 Chat groups']) {
            expect(screen.getByText(text).closest('.sticky')).toBeNull();
        }
    });

    it('the voice-credits card shows the number the node checks for money votes, not earned credit', async () => {
        render(<ProjectsPage identity={backerIdentity} />);
        const card = await screen.findByTestId('voice-credits-card');
        // qualifiedTradeValue 9.6 from the Decisions list, floored; earnedCredit (12) is a different number.
        await waitFor(() => expect(within(card).getByText('9')).toBeInTheDocument());
        expect(within(card).queryByText('12')).toBeNull();
        expect(within(card).getByText('For money votes · from completed trades · N votes cost N×N')).toBeInTheDocument();
    });

    it('gates Propose on the node\'s rule: a node admin with no earned credit may propose', async () => {
        vi.mocked(getBalance).mockResolvedValueOnce({ ...mockBalance, earnedCredit_c: 0 });
        vi.mocked(getDecisions).mockResolvedValueOnce({ decisions: [], myPoolVoting: null, canPropose: true });
        render(<ProjectsPage identity={backerIdentity} initialSection="decide" />);
        await waitFor(() => expect(getDecisions).toHaveBeenCalled());
        await waitFor(() => expect(screen.getByText(/Open to members who have completed a trade, and to node admins\./)).toBeInTheDocument());
        expect(screen.queryByText(/You can propose once you have completed a trade\./)).toBeNull();
    });

    it('and a member the node says may not propose is told so, whatever their earned credit', async () => {
        vi.mocked(getDecisions).mockResolvedValueOnce({ decisions: [], myPoolVoting: null, canPropose: false });
        render(<ProjectsPage identity={backerIdentity} initialSection="decide" />);
        await waitFor(() => expect(screen.getByText(/You can propose once you have completed a trade\./)).toBeInTheDocument());
    });

    it('fits the section tabs in a 320px row and never lets the page scroll sideways', async () => {
        const { container } = render(<ProjectsPage identity={backerIdentity} />);

        await waitFor(() => {
            expect(screen.getByText('Community Garden Solar Irrigation')).toBeInTheDocument();
        });

        // The page scroller clips sideways overflow instead of dragging the whole page.
        expect(container.firstElementChild as HTMLElement).toHaveStyle({ overflowX: 'hidden' });

        // Below `sm` each tab stacks its emoji over its label and may shrink, so both fit.
        const tabs = within(screen.getByTestId('commons-section-tabs')).getAllByRole('button');
        expect(tabs).toHaveLength(2);
        for (const tab of tabs) {
            expect(tab).toHaveClass('flex-1', 'min-w-0', 'flex-col', 'sm:flex-row', 'px-1');
            expect(tab.className).not.toMatch(/(^|\s)px-3(\s|$)/);
        }
    });

    it('shows one Groups list: the kind chips pick projects, enterprises or chat groups', async () => {
        render(<ProjectsPage identity={backerIdentity} />);

        await waitFor(() => {
            expect(screen.getByText('Community Garden Solar Irrigation')).toBeInTheDocument();
        });
        const row = screen.getByTestId('group-filter-chips');
        expect(within(row).getAllByRole('button').map(b => b.textContent)).toEqual(['All', '🌱 Projects', '🏛️ Enterprises', '👥 Chat groups']);
        // All: the enterprises and the chat groups together.
        expect(screen.getByTestId('commons-chat-groups')).toBeInTheDocument();
        fireEvent.click(within(row).getByText('👥 Chat groups'));
        expect(screen.queryByText('Community Garden Solar Irrigation')).toBeNull();
        expect(screen.getByTestId('commons-chat-groups')).toBeInTheDocument();
        fireEvent.click(within(row).getByText('🌱 Projects'));
        expect(screen.queryByTestId('commons-chat-groups')).toBeNull();
        expect(screen.getByText('Community Garden Solar Irrigation')).toBeInTheDocument();
        expect(screen.queryByText(/Project Team|Bounded|Ongoing|Treasur/)).toBeNull();
    });

    it('lets the group chips scroll on their own row without a visible scrollbar', async () => {
        render(<ProjectsPage identity={backerIdentity} initialSection="groups" />);

        const row = await screen.findByTestId('group-filter-chips');
        expect(row).toHaveClass('min-w-0', 'overflow-x-auto', 'scrollbar-none');
    });

    it('defines the scrollbar-none utility the chip rows rely on', async () => {
        const fs = await import('node:fs');
        const path = await import('node:path');
        const css = fs.readFileSync(path.resolve(__dirname, '../index.css'), 'utf-8');
        expect(css).toMatch(/\.scrollbar-none[\s\S]*?scrollbar-width:\s*none/);
        expect(css).toMatch(/\.scrollbar-none::-webkit-scrollbar[\s\S]*?display:\s*none/);
    });
});

describe('ProjectsPage enterprise card avatar', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('falls back to the no-avatar placeholder when the avatar image fails to load', async () => {
        vi.mocked(getTreasuries).mockResolvedValueOnce({
            treasuries: [{ ...mockTreasuries[0], avatar: '/uploads/avatars/missing.png' }],
        } as any);
        render(<ProjectsPage identity={backerIdentity} />);

        const img = await screen.findByRole('img', { name: 'Community Garden Solar Irrigation' });
        const box = img.parentElement as HTMLElement;
        fireEvent.error(img);

        await waitFor(() => {
            expect(screen.queryByRole('img', { name: 'Community Garden Solar Irrigation' })).not.toBeInTheDocument();
        });
        // The same placeholder a card without an avatar shows — not the alt text spilling out.
        expect(box).toHaveTextContent('🌱');
    });
});

describe('ProjectsPage: the viewer balance is a member-only request', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('never asks for the balance of a guest', async () => {
        render(<ProjectsPage identity={backerIdentity} isMember={false} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());
        await screen.findByText('Community Garden Solar Irrigation');
        expect(getBalance).not.toHaveBeenCalled();
    });

    it('waits while membership is unknown, then asks once for a member', async () => {
        const view = render(<ProjectsPage identity={backerIdentity} isMember={null} />);
        await screen.findByText('Community Garden Solar Irrigation');
        expect(getBalance).not.toHaveBeenCalled();

        view.rerender(<ProjectsPage identity={backerIdentity} isMember={true} />);
        await waitFor(() => expect(getBalance).toHaveBeenCalledTimes(1));
        expect(getBalance).toHaveBeenCalledWith(backerIdentity.publicKey);
    });

    it('asks once, not twice, for a member on mount', async () => {
        render(<ProjectsPage identity={backerIdentity} />);
        await screen.findByText('Community Garden Solar Irrigation');
        await waitFor(() => expect(getBalance).toHaveBeenCalled());
        expect(getBalance).toHaveBeenCalledTimes(1);
    });
});

describe('ProjectsPage: an enterprise photo goes through the crop step and a canvas, never as the raw file (G9a-3)', () => {
    // jsdom decodes no pictures and draws on no canvas: these stand in for both and record what was asked of them.
    let restore: Array<() => void> = [];
    afterEach(() => {
        restore.forEach((r) => r());
        restore = [];
    });
    /** The crop step (components/PictureCropDialog.tsx), as the member finishes it: Done on the part shown. */
    const chooseTheCrop = async () => {
        fireEvent.click(within(await screen.findByRole('dialog', { name: 'Choose the part that shows' })).getByRole('button', { name: 'Done' }));
    };

    it("its one picture is the logo, said so; the banner photo is its shop's, added next (Marty, 25 Oct)", async () => {
        render(<ProjectsPage identity={backerIdentity} />);
        await screen.findByText('Community Garden Solar Irrigation');
        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const startSheet = screen.getByRole('dialog', { name: /Start something/i });
        fireEvent.click(within(startSheet).getByRole('button', { name: /^Enterprise/i }));
        const dialog = screen.getByRole('dialog', { name: /Start an enterprise/i });
        // Required since Pictures S4: the label is LOGO, never optional.
        const picker = within(dialog).getByLabelText('LOGO');
        expect(picker).toHaveAttribute('type', 'file');
        expect(within(dialog).queryByText('Logo (optional)')).toBeNull();
        expect(within(dialog).getByText('You can add a banner photo next.')).toBeInTheDocument();
        expect(within(dialog).queryByText(/Cover Photo/i)).toBeNull();
    });

    it('a project is not promised a banner next: only an enterprise lands on its page with Add a banner photo (#2502 review)', async () => {
        render(<ProjectsPage identity={backerIdentity} />);
        await screen.findByText('Community Garden Solar Irrigation');
        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const startSheet = screen.getByRole('dialog', { name: /Start something/i });
        fireEvent.click(within(startSheet).getByRole('button', { name: /^Project/i }));
        const dialog = screen.getByRole('dialog', { name: /Start a project/i });
        expect(within(dialog).getByLabelText('LOGO')).toHaveAttribute('type', 'file');
        expect(within(dialog).queryByText('Logo (optional)')).toBeNull();
        expect(within(dialog).queryByText('You can add a banner photo next.')).toBeNull();
    });

    it('a 4032x3024 camera photo is sent as the 512 px square the member chose, a re-encoded JPEG, and the raw file is not', async () => {
        vi.clearAllMocks();
        const originalImage = window.Image;
        class FakeImage {
            onload: (() => void) | null = null;
            onerror: (() => void) | null = null;
            width = 4032;
            height = 3024;
            set src(_value: string) { setTimeout(() => this.onload?.(), 0); }
        }
        (window as any).Image = FakeImage;
        restore.push(() => { (window as any).Image = originalImage; });
        const drawn: Array<{ width: number; height: number }> = [];
        const originalGetContext = window.HTMLCanvasElement.prototype.getContext;
        const originalToDataUrl = window.HTMLCanvasElement.prototype.toDataURL;
        (window.HTMLCanvasElement.prototype as any).getContext = function (this: HTMLCanvasElement) {
            return { drawImage: () => drawn.push({ width: this.width, height: this.height }) };
        };
        const toDataURL = vi.fn(() => 'data:image/jpeg;base64,UkVTSVpFRA==');
        (window.HTMLCanvasElement.prototype as any).toDataURL = toDataURL;
        restore.push(() => {
            (window.HTMLCanvasElement.prototype as any).getContext = originalGetContext;
            (window.HTMLCanvasElement.prototype as any).toDataURL = originalToDataUrl;
        });

        render(<ProjectsPage identity={backerIdentity} />);
        await screen.findByText('Community Garden Solar Irrigation');
        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const startSheet = screen.getByRole('dialog', { name: /Start something/i });
        fireEvent.click(within(startSheet).getByRole('button', { name: /^Enterprise/i }));
        const dialog = screen.getByRole('dialog', { name: /Start an enterprise/i });

        fireEvent.click(within(dialog).getByRole('button', { name: /^🏛️ Enterprise/ }));
        fireEvent.change(within(dialog).getByPlaceholderText(/Community Tool Shed/i), { target: { value: 'Shade House' } });
        fireEvent.change(within(dialog).getByPlaceholderText(/State clearly what this enterprise exists to do/i), { target: { value: 'We build a shade house' } });

        // A camera original: SOI then an APP1 Exif segment, which is where a phone puts its GPS.
        const raw = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00])], 'IMG_0001.jpg', { type: 'image/jpeg' });
        const picker = dialog.querySelector('input[type="file"]') as HTMLInputElement;
        fireEvent.change(picker, { target: { files: [raw] } });
        await chooseTheCrop();

        const preview = await within(dialog).findByAltText('Preview');
        expect(preview).toHaveAttribute('src', 'data:image/jpeg;base64,UkVTSVpFRA==');
        // Its logo is a square shown in a circle, 512 px as the phone's (Marty, 25 Oct 2026); before the crop step it was
        // the whole photo at 800 × 600.
        expect(drawn).toEqual([{ width: 512, height: 512 }]);
        expect(toDataURL).toHaveBeenCalledWith('image/jpeg', 0.7);

        fireEvent.click(within(dialog).getByRole('button', { name: /Start the enterprise/i }));
        await waitFor(() => expect(createEnterprise).toHaveBeenCalledTimes(1));
        const sent = vi.mocked(createEnterprise).mock.calls[0][0];
        expect(sent.avatar).toBe('data:image/jpeg;base64,UkVTSVpFRA==');
        expect(sent.photos).toEqual(['data:image/jpeg;base64,UkVTSVpFRA==']);
        // The raw file's own data URL (its Exif segment in base64) is nowhere in what went to the node.
        expect(JSON.stringify(sent)).not.toContain('/9j/4QAIRXhpZg');
    });

    /**
     * A picture the test decides when to finish decoding (`finish()`), or that never decodes (`decodes: false`),
     * and a canvas that draws nothing and hands back a fixed JPEG.
     */
    function stubPictureDecode({ decodes }: { decodes: boolean }): { pending: Array<() => void> } {
        const pending: Array<() => void> = [];
        const originalImage = window.Image;
        class FakeImage {
            onload: (() => void) | null = null;
            onerror: (() => void) | null = null;
            width = 4032;
            height = 3024;
            set src(_value: string) {
                if (decodes) pending.push(() => this.onload?.());
                else setTimeout(() => this.onerror?.(), 0);
            }
        }
        (window as any).Image = FakeImage;
        const originalGetContext = window.HTMLCanvasElement.prototype.getContext;
        const originalToDataUrl = window.HTMLCanvasElement.prototype.toDataURL;
        (window.HTMLCanvasElement.prototype as any).getContext = () => ({ drawImage: () => undefined });
        (window.HTMLCanvasElement.prototype as any).toDataURL = () => 'data:image/jpeg;base64,UkVTSVpFRA==';
        restore.push(() => {
            (window as any).Image = originalImage;
            (window.HTMLCanvasElement.prototype as any).getContext = originalGetContext;
            (window.HTMLCanvasElement.prototype as any).toDataURL = originalToDataUrl;
        });
        return { pending };
    }

    async function openProposeFormAndPick(): Promise<HTMLElement> {
        render(<ProjectsPage identity={backerIdentity} />);
        await screen.findByText('Community Garden Solar Irrigation');
        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const startSheet = screen.getByRole('dialog', { name: /Start something/i });
        fireEvent.click(within(startSheet).getByRole('button', { name: /^Enterprise/i }));
        const dialog = screen.getByRole('dialog', { name: /Start an enterprise/i });
        fireEvent.click(within(dialog).getByRole('button', { name: /^🏛️ Enterprise/ }));
        fireEvent.change(within(dialog).getByPlaceholderText(/Community Tool Shed/i), { target: { value: 'Shade House' } });
        fireEvent.change(within(dialog).getByPlaceholderText(/State clearly what this enterprise exists to do/i), { target: { value: 'We build a shade house' } });
        const raw = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00])], 'IMG_0001.jpg', { type: 'image/jpeg' });
        fireEvent.change(dialog.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [raw] } });
        return dialog;
    }

    it('while the photo is still being resized the form cannot be sent, so the enterprise is never created without it', async () => {
        vi.clearAllMocks();
        const { pending } = stubPictureDecode({ decodes: true });
        const dialog = await openProposeFormAndPick();

        const waiting = within(dialog).getByRole('button', { name: /Preparing photo/i });
        expect(waiting).toBeDisabled();
        fireEvent.click(waiting);
        fireEvent.submit(dialog.querySelector('form') as HTMLFormElement); // Enter in the name field
        await waitFor(() => expect(pending).toHaveLength(1)); // the file is read; the picture is still decoding
        expect(createEnterprise).not.toHaveBeenCalled();

        act(() => pending[0]());
        // Decoded, the crop step opens; the form still waits until the member is done with it.
        expect(within(dialog).getByRole('button', { name: /Preparing photo/i })).toBeDisabled();
        await chooseTheCrop();
        await within(dialog).findByAltText('Preview');
        const propose = within(dialog).getByRole('button', { name: /Start the enterprise/i });
        expect(propose).toBeEnabled();
        fireEvent.click(propose);
        await waitFor(() => expect(createEnterprise).toHaveBeenCalledTimes(1));
        expect(vi.mocked(createEnterprise).mock.calls[0][0].photos).toEqual(['data:image/jpeg;base64,UkVTSVpFRA==']);
    });

    it('a photo the browser cannot read says so, instead of vanishing without a word', async () => {
        vi.clearAllMocks();
        stubPictureDecode({ decodes: false });
        const dialog = await openProposeFormAndPick();

        expect(await within(dialog).findByText('That photo could not be read. Please choose another one.')).toBeInTheDocument();
        expect(within(dialog).queryByAltText('Preview')).toBeNull();
        // No logo yet, so Start says so and waits; the form is still there to choose one (Pictures S4).
        expect(within(dialog).getByRole('button', { name: 'Choose a logo' })).toBeDisabled();
        fireEvent.click(within(dialog).getByRole('button', { name: 'Select Leaf avatar' }));
        expect(within(dialog).getByRole('button', { name: /Start the enterprise/i })).toBeEnabled();
    });
});

describe('ProjectsPage where the node has no formal Decisions (the global node)', () => {
    // The node's info is read once per page load and every caller shares it (lib/visitor-lobby-gate): the page and the
    // own-data guard (lib/features readsOwn) both ask, so each test's info stands for the whole page load.
    afterEach(() => { vi.mocked(communityInfoOnce).mockImplementation(async () => ({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local', features: {} }) as never); });
    const globalInfo = {
        memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'global' as const,
        features: { beans: false, openJoin: true, guestListingsOnly: true, decisions: false },
    };
    const sectionTabs = () => within(screen.getByTestId('commons-section-tabs')).getAllByRole('button').map(b => b.textContent);
    const kindChips = () => within(screen.getByTestId('group-filter-chips')).getAllByRole('button').map(b => b.textContent);

    it('shows no Decide tab, and a page asked to open on Decide opens on Groups with no way to propose', async () => {
        vi.mocked(communityInfoOnce).mockResolvedValue(globalInfo);
        render(<ProjectsPage identity={backerIdentity} initialSection="decide" />);
        // Groups alone is no choice (audit item 5): the switcher goes with Decide.
        await waitFor(() => expect(screen.queryByTestId('commons-section-tabs')).toBeNull());
        expect(screen.getByTestId('commons-yours')).toBeInTheDocument();
        expect(screen.queryByText(/Propose Community Action/)).toBeNull();
        expect(screen.queryByText(/Propose a Community Decision/)).toBeNull();
        expect(screen.getByRole('button', { name: /Start something/i })).toBeInTheDocument();
    });

    it('where the node says it has them, or says nothing, Decide is there as before', async () => {
        const withVotes = { ...globalInfo, features: { ...globalInfo.features, decisions: true } };
        vi.mocked(communityInfoOnce).mockResolvedValue(withVotes);
        render(<ProjectsPage identity={backerIdentity} initialSection="decide" />);
        await waitFor(() => expect(communityInfoOnce).toHaveBeenCalled());
        await waitFor(() => expect(screen.getByText(/Propose Community Action/)).toBeInTheDocument());
        expect(sectionTabs()).toHaveLength(2);
        expect(sectionTabs()[0]).toContain('Decide');
    });

    it('a node that shows previews with Decisions on and enterprises off: the real Decide tab, the sample enterprise, no sample Decision', async () => {
        const info = { ...globalInfo, features: { ...globalInfo.features, decisions: true, enterprises: false, showcase: true } };
        vi.mocked(communityInfoOnce).mockResolvedValue(info);
        render(<ProjectsPage identity={backerIdentity} />);
        expect(await screen.findByTestId('sample-enterprise')).toBeInTheDocument();
        expect(screen.queryByTestId('sample-decision')).toBeNull();
        expect(sectionTabs()).toHaveLength(2);
        expect(sectionTabs().some(t => t?.includes('Decide'))).toBe(true);
        // Enterprises in preview: no Projects or Enterprises chip, which could only ever be empty here.
        fireEvent.click(screen.getByRole('button', { name: /Groups/ }));
        expect(kindChips()).toEqual(['All', '👥 Chat groups']);
    });

    it('and with Decisions off and enterprises on: Decide tab in preview, no sample enterprise, the real The Commons', async () => {
        const info = { ...globalInfo, features: { ...globalInfo.features, beans: true, decisions: false, enterprises: true, showcase: true } };
        vi.mocked(communityInfoOnce).mockResolvedValue(info);
        render(<ProjectsPage identity={backerIdentity} />);
        expect(await screen.findByText('The Commons')).toBeInTheDocument();
        expect(screen.queryByTestId('voice-credits-card')).toBeNull();
        expect(screen.queryByTestId('sample-enterprise')).toBeNull();
        expect(sectionTabs()).toHaveLength(2);
        expect(sectionTabs().some(t => t?.includes('Decide'))).toBe(true);
        // Enterprises live: the kind chips are all there.
        expect(kindChips()).toEqual(['All', '🌱 Projects', '🏛️ Enterprises', '👥 Chat groups']);
        // Switching to Decide tab shows the sample decision and voice credits card
        fireEvent.click(screen.getByRole('button', { name: /Decide/ }));
        expect(await screen.findByTestId('sample-decision')).toBeInTheDocument();
        expect(screen.getByTestId('voice-credits-card')).toHaveTextContent('582');
    });

    it('the global node as it ships (previews, enterprises and Decisions off): switcher has Decide and Groups, Groups has sample enterprise, Decide has real Decide section in preview', async () => {
        const info = { ...globalInfo, features: { ...globalInfo.features, enterprises: false, showcase: true } };
        vi.mocked(communityInfoOnce).mockResolvedValue(info);
        render(<ProjectsPage identity={backerIdentity} />);
        expect(await screen.findByTestId('sample-enterprise')).toBeInTheDocument();
        expect(screen.queryByTestId('voice-credits-card')).toBeNull();
        expect(sectionTabs()).toHaveLength(2);
        expect(kindChips()).toEqual(['All', '👥 Chat groups']);
        expect(screen.getByTestId('commons-yours')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Start something/i })).toBeInTheDocument();
        // Switching to Decide tab shows the sample decision and voice credits card
        fireEvent.click(screen.getByRole('button', { name: /Decide/ }));
        expect(await screen.findByTestId('sample-decision')).toBeInTheDocument();
        expect(screen.getByTestId('voice-credits-card')).toHaveTextContent('582');
    });

    it('a local node: both tabs and all four kind chips, as before', async () => {
        vi.mocked(communityInfoOnce).mockResolvedValue({ ...globalInfo, profile: 'local' as never, features: {} });
        render(<ProjectsPage identity={backerIdentity} />);
        await waitFor(() => expect(communityInfoOnce).toHaveBeenCalled());
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect(sectionTabs()).toHaveLength(2);
        fireEvent.click(screen.getByRole('button', { name: /Groups/ }));
        expect(kindChips()).toEqual(['All', '🌱 Projects', '🏛️ Enterprises', '👥 Chat groups']);
    });

    // Rehearsal 14 Oct, S2: on global "+ Propose a Project" opened a Beans form the node answers 404 "Enterprises are
    // switched off on this node."
    it('Beans off and no enterprises: no empty-state title (any chip) and no "+ Propose a Project"', async () => {
        vi.mocked(getTreasuries).mockResolvedValueOnce({ treasuries: [] } as never);
        vi.mocked(communityInfoOnce).mockResolvedValue(globalInfo);
        render(<ProjectsPage identity={backerIdentity} />);
        await waitFor(() => expect(screen.queryByTestId('commons-section-tabs')).toBeNull());
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect(screen.queryByText('No enterprises found')).toBeNull();
        for (const title of ['No others yet', 'No projects to back yet', 'No enterprises yet']) expect(screen.queryByText(title)).toBeNull();
        expect(screen.queryByRole('button', { name: '+ Propose a Project' })).toBeNull();
    });

    it('Beans on and no enterprises: the Projects chip empty state offers "Start a project" (Fable 5.1 §3.1, §5 S5)', async () => {
        vi.mocked(getTreasuries).mockResolvedValueOnce({ treasuries: [] } as never);
        vi.mocked(communityInfoOnce).mockResolvedValue({ ...globalInfo, profile: 'local' as never, features: { ...globalInfo.features, beans: true } });
        render(<ProjectsPage identity={backerIdentity} />);
        // The title says what the chip lists; the old "No enterprises found" is gone from every chip
        expect(await screen.findByText('No others yet')).toBeInTheDocument();
        expect(screen.queryByText('No enterprises found')).toBeNull();
        // On 'all', the "+" is the action and no button is drawn
        expect(screen.queryByRole('button', { name: '+ Propose a Project' })).toBeNull();
        expect(screen.getByText('Start one with +: a chat group, a project or an enterprise.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Start a project' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Start an enterprise' })).toBeNull();
        // On 'projects', "Start a project" is offered, and the line says what a project is for
        fireEvent.click(screen.getByRole('button', { name: '🌱 Projects' }));
        expect(screen.getByText('No projects to back yet')).toBeInTheDocument();
        expect(screen.queryByText('No enterprises found')).toBeNull();
        expect(screen.queryByText('No others yet')).toBeNull();
        expect(screen.getByRole('button', { name: 'Start a project' })).toBeInTheDocument();
        expect(screen.getByText('Got an idea that needs Beans? Start a project.')).toBeInTheDocument();
        // On 'enterprises', "Start an enterprise"
        fireEvent.click(screen.getByRole('button', { name: '🏛️ Enterprises' }));
        expect(screen.getByText('No enterprises yet')).toBeInTheDocument();
        expect(screen.queryByText('No projects to back yet')).toBeNull();
        expect(screen.getByRole('button', { name: 'Start an enterprise' })).toBeInTheDocument();
        expect(screen.getByText('Something that keeps going and trades? Start an enterprise.')).toBeInTheDocument();
        // Nowhere does the old "propose a project" line come back
        expect(screen.queryByText(/propose a project/i)).toBeNull();
    });

    it('an unanswered read keeps Decide: the node refuses a vote itself where it has none', async () => {
        vi.mocked(communityInfoOnce).mockRejectedValue(new Error('offline'));
        render(<ProjectsPage identity={backerIdentity} initialSection="decide" />);
        await waitFor(() => expect(screen.getByText(/Propose Community Action/)).toBeInTheDocument());
        expect(sectionTabs()).toHaveLength(2);
    });

    it('an unanswered read still draws the reader\'s own voice credits, as before the modes (confirm-1 NB1)', async () => {
        vi.mocked(communityInfoOnce).mockRejectedValue(new Error('offline'));
        render(<ProjectsPage identity={backerIdentity} />);
        const card = await screen.findByTestId('voice-credits-card');
        await waitFor(() => expect(within(card).getByText('9')).toBeInTheDocument());
        expect(within(card).getByText('For money votes · from completed trades · N votes cost N×N')).toBeInTheDocument();
    });
});

describe('Commons with members on demand (review of #1861, N1)', () => {
    const localInfo = { memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local' as const, features: {} };
    beforeEach(() => { vi.clearAllMocks(); });
    afterEach(() => { vi.mocked(communityInfoOnce).mockImplementation(async () => localInfo as never); });

    it('global: the whole directory is never read, at open or after', async () => {
        const globalInfo = { ...localInfo, profile: 'global' as const, features: { beans: false, decisions: false, membersOnDemand: true } };
        vi.mocked(communityInfoOnce).mockImplementation(async () => globalInfo as never);
        render(<ProjectsPage identity={backerIdentity} />);
        await waitFor(() => expect(communityInfoOnce).toHaveBeenCalled());
        await waitFor(() => expect(screen.getByTestId('commons-chat-groups')).toBeInTheDocument());
        expect(screen.queryByText('Community Garden Solar Irrigation')).toBeNull();
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect(getTreasuries).toHaveBeenCalled();
        expect(getAllMembers).not.toHaveBeenCalled();
    });

    it('local: the directory is read once at open, as before', async () => {
        render(<ProjectsPage identity={backerIdentity} />);
        await waitFor(() => expect(getAllMembers).toHaveBeenCalledTimes(1));
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect(getAllMembers).toHaveBeenCalledTimes(1);
    });
});

describe('Commons on global with previews AND members on demand (where #1853 meets #1861)', () => {
    const localInfo = { memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local' as const, features: {} };
    // The worldwide community as it answers: every showcase feature off, previews on, people asked for, not read whole.
    const globalInfo = {
        ...localInfo, profile: 'global' as const,
        features: { beans: false, escrow: false, enterprises: false, decisions: false, invites: false, showcase: true, membersOnDemand: true },
    };
    const fetchSpy = vi.fn(async (..._args: unknown[]): Promise<Response> => { throw new TypeError('offline'); });
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(communityInfoOnce).mockImplementation(async () => globalInfo as never);
        vi.stubGlobal('fetch', fetchSpy);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.mocked(communityInfoOnce).mockImplementation(async () => localInfo as never);
    });

    it('the sample enterprise and Decision draw, the whole directory is never read, and no press sends a sample id', async () => {
        render(<ProjectsPage identity={backerIdentity} />);
        expect(await screen.findByTestId('sample-enterprise')).toBeInTheDocument();
        // In preview mode, Decide tab has the sample decision
        fireEvent.click(screen.getByRole('button', { name: /Decide/ }));
        expect(await screen.findByTestId('sample-decision')).toBeInTheDocument();
        // Switch back to groups
        fireEvent.click(screen.getByRole('button', { name: /Groups/ }));
        // Enterprises and Decisions are Example Valley's here: the node's own lists are never asked (lib/features
        // readsOwn), so none of them is drawn under the sample.
        await waitFor(() => expect(getGroups).toHaveBeenCalled());
        expect(screen.queryByText('Community Garden Solar Irrigation')).toBeNull();
        for (const name of ['Pledge', 'Pause']) {
            fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));
            const sheet = await screen.findByTestId('local-community-sheet');
            fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
        }
        // Switch to Decide tab and test Vote
        fireEvent.click(screen.getByRole('button', { name: /Decide/ }));
        fireEvent.click(screen.getByRole('button', { name: /Vote YES/ }));
        const voteSheet = await screen.findByTestId('local-community-sheet');
        fireEvent.click(within(voteSheet).getByRole('button', { name: 'Close' }));
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect(getAllMembers).not.toHaveBeenCalled();
        // Every call the page made, to the node's api or to fetch: none names a sample id, and nothing was written.
        const calls = [...(Object.values(apiModule) as unknown[]).filter(vi.isMockFunction).flatMap(f => f.mock.calls), ...fetchSpy.mock.calls];
        expect(calls.length).toBeGreaterThan(0);
        expect(calls.map(c => JSON.stringify(c)).filter(s => /\bsample-[a-z0-9]/.test(s))).toEqual([]);
        expect(fetchSpy.mock.calls.filter(([, init]) => ((init as RequestInit | undefined)?.method ?? 'GET') !== 'GET')).toEqual([]);
    });
});

describe('the Commons on global: Example Valley\'s cards are the real ones, once each, marked, only in the preview (review of #2063, B2)', () => {
    const localInfo = { memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local' as const, features: {} };
    const globalInfo = {
        ...localInfo, profile: 'global' as const,
        features: { beans: false, escrow: false, enterprises: false, decisions: false, invites: false, showcase: true },
    };
    const [bakery, project] = sampleTreasuries();
    beforeEach(() => { vi.clearAllMocks(); });
    afterEach(() => { vi.mocked(communityInfoOnce).mockImplementation(async () => localInfo as never); });

    it('global: the Bakery and the compost bay once each on the whole page, inside the preview, each with the pill; the list below holds none', async () => {
        vi.mocked(communityInfoOnce).mockImplementation(async () => globalInfo as never);
        const onOpenTreasury = vi.fn();
        const { container } = render(<ProjectsPage identity={backerIdentity} onOpenTreasury={onOpenTreasury} />);
        const preview = await screen.findByTestId('commons-preview');
        await waitFor(() => expect(getGroups).toHaveBeenCalled());
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        expect(container.textContent?.split(bakery.name).length).toBe(2);
        expect(container.textContent?.split(project.name).length).toBe(2);
        const cards = screen.getAllByTestId('sample-enterprise-card');
        expect(cards).toHaveLength(2);
        for (const card of cards) {
            expect(preview.contains(card)).toBe(true);
            expect(within(card).getByTestId('local-community-pill')).toBeInTheDocument();
        }
        // No card of any kind outside the marked preview: the list is the node's own, and it has none here.
        const allCards = Array.from(container.querySelectorAll('[role="button"][tabindex="0"]')).filter(el => /🫘|\bBeans?\b/.test(el.textContent ?? ''));
        expect(allCards.every(el => preview.contains(el))).toBe(true);
        fireEvent.click(cards[0]);
        expect(onOpenTreasury).toHaveBeenCalledWith(bakery.publicKey);
        fireEvent.click(cards[1]);
        expect(onOpenTreasury).toHaveBeenCalledWith(project.publicKey);
    });

    it('local: no sample card, no pill; the node\'s own cards as before', async () => {
        const { container } = render(<ProjectsPage identity={backerIdentity} />);
        await waitFor(() => expect(screen.getByText('Community Garden Solar Irrigation')).toBeInTheDocument());
        expect(screen.queryAllByTestId('sample-enterprise-card')).toEqual([]);
        expect(screen.queryAllByTestId('local-community-pill')).toEqual([]);
        expect(container.textContent).not.toContain(bakery.name);
    });

    it('on the global node the Decide tab has no enterprise preview card and its first content is the Decide screen\'s own; the Groups tab still has it', async () => {
        vi.mocked(communityInfoOnce).mockImplementation(async () => globalInfo as never);
        const { container } = render(<ProjectsPage identity={backerIdentity} />);
        expect(await screen.findByTestId('commons-preview')).toBeInTheDocument();
        expect(screen.getAllByTestId('sample-enterprise-card')).toHaveLength(2);
        expect(container.textContent).toContain(bakery.name);

        fireEvent.click(screen.getByRole('button', { name: /Decide/ }));
        const decide = await screen.findByTestId('decide-preview');
        expect(screen.queryByTestId('commons-preview')).toBeNull();
        expect(screen.queryAllByTestId('sample-enterprise-card')).toHaveLength(0);
        expect(container.textContent).not.toContain(bakery.name);
        expect(decide).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Groups/ }));
        expect(await screen.findByTestId('commons-preview')).toBeInTheDocument();
        expect(screen.getAllByTestId('sample-enterprise-card')).toHaveLength(2);
        expect(container.textContent).toContain(bakery.name);
    });
});

describe('the Commons reads nothing of the reader\'s where its features are in preview (global previews audit, P3)', () => {
    const localInfo = { memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local' as const, features: {} };
    const globalInfo = {
        ...localInfo, profile: 'global' as const,
        features: { beans: false, escrow: false, enterprises: false, decisions: false, invites: false, showcase: true },
    };
    // The member's balance, the Decisions with their voice credits, the pool the Decide tab spends, the treasuries.
    const own = () => ({ getBalance, getDecisions, getCommonsBalance, getTreasuries });
    beforeEach(() => { vi.clearAllMocks(); });
    afterEach(() => { vi.mocked(communityInfoOnce).mockImplementation(async () => localInfo as never); });

    it('global (previews): Example Valley, and none of the four is asked', async () => {
        vi.mocked(communityInfoOnce).mockImplementation(async () => globalInfo as never);
        render(<ProjectsPage identity={backerIdentity} />);
        expect(await screen.findByTestId('commons-preview')).toBeInTheDocument();
        await waitFor(() => expect(getGroups).toHaveBeenCalled());
        await act(async () => { await new Promise(r => setTimeout(r, 0)); });
        for (const [name, read] of Object.entries(own())) expect(vi.mocked(read), name).not.toHaveBeenCalled();
    });

    it('local (live): each is asked, as before', async () => {
        render(<ProjectsPage identity={backerIdentity} />);
        await waitFor(() => { for (const [name, read] of Object.entries(own())) expect(vi.mocked(read), name).toHaveBeenCalled(); });
        expect(getBalance).toHaveBeenCalledWith(backerIdentity.publicKey);
        expect(screen.queryByTestId('commons-preview')).toBeNull();
    });

    it('a node that shows previews with Decisions on and enterprises off: the Decisions and the pool are asked, the treasuries not', async () => {
        vi.mocked(communityInfoOnce).mockImplementation(async () => ({ ...globalInfo, features: { ...globalInfo.features, beans: true, decisions: true } }) as never);
        render(<ProjectsPage identity={backerIdentity} />);
        await waitFor(() => { expect(getDecisions).toHaveBeenCalled(); expect(getCommonsBalance).toHaveBeenCalled(); expect(getBalance).toHaveBeenCalled(); });
        expect(getTreasuries).not.toHaveBeenCalled();
    });
});

describe('Commons → Tools (the Tool shed on the web, T1.3)', () => {
    it('a row opens the Tools page, where this build has a tool for a member here', async () => {
        const onNavigate = vi.fn();
        render(<ProjectsPage identity={creatorIdentity} onNavigate={onNavigate} isMember={true} />);
        const row = await screen.findByTestId('commons-tools-row');
        expect(row).toHaveTextContent('Tools');
        expect(row).toHaveTextContent('Things you can do on your own');
        // Longer in other languages: up to two lines on a small phone, never cut to one.
        const state = within(row).getByText('Things you can do on your own');
        expect(state).toHaveClass('line-clamp-2', 'break-words');
        expect(state).not.toHaveClass('truncate');
        expect(state).not.toHaveClass('block'); // it would switch the clamp off
        fireEvent.click(row);
        expect(onNavigate).toHaveBeenCalledWith('tools');
    });
});
