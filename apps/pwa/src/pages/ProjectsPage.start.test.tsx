import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { ProjectsPage } from './ProjectsPage';
import type { BeanPoolIdentity } from '../lib/identity';
import { getTreasuries, getDecisions, getCommonsBalance, getGroups, createEnterprise, getMaxProjectExpiryDays, getYourGroups } from '../lib/api';
import { noAnswerError } from '../lib/no-answer';

vi.mock('../lib/avatar', () => ({
    resolveAvatarUrl: vi.fn((url) => url),
}));

vi.mock('../components/ImageLightbox', () => ({
    ImageLightbox: () => null,
}));

vi.mock('../components/ReportModal', () => ({
    ReportModal: () => null,
}));

vi.mock('../lib/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/api')>()),
    getTreasuries: vi.fn(),
    getBalance: vi.fn(async () => ({ balance: 100, floor: -500, commonsBalance: 250, earnedCredit: 12, callsign: 'Alice', keeperOf: [], tier: 'contributor' })),
    createEnterprise: vi.fn(async () => ({ success: true })),
    getMaxProjectExpiryDays: vi.fn(async () => null),
    getDecisions: vi.fn(),
    getCommonsBalance: vi.fn(async () => ({ balance: 250 })),
    getAllMembers: vi.fn(async () => []),
    getGroups: vi.fn(),
    getYourGroups: vi.fn(async () => ({ items: [] })),
    getCommunityMe: vi.fn(async () => ({ tier: 'member', features: null })),
}));

vi.mock('../lib/visitor-lobby-gate', () => ({
    communityInfoOnce: vi.fn(async () => ({
        memberCount: 3,
        postCount: 0,
        transactionCount: 0,
        commonsBalance: 100,
        profile: 'local',
        features: { beans: true, enterprises: true, decisions: true },
    })),
}));
import { communityInfoOnce } from '../lib/visitor-lobby-gate';
import { resetReaderFeaturesOnce } from '../lib/features';

const mockIdentity: BeanPoolIdentity = {
    publicKey: 'pk-test',
    privateKey: 'sk-test',
    callsign: 'Alice',
    createdAt: '2026-01-01T00:00:00Z',
};

beforeEach(() => {
    vi.mocked(communityInfoOnce).mockResolvedValue({
        memberCount: 3,
        postCount: 0,
        transactionCount: 0,
        commonsBalance: 100,
        profile: 'local',
        features: { beans: true, enterprises: true, decisions: true },
    } as any);
    vi.mocked(getTreasuries).mockResolvedValue({ treasuries: [] } as any);
    vi.mocked(getGroups).mockResolvedValue([] as any);
    vi.mocked(getDecisions).mockResolvedValue({ decisions: [], myPoolVoting: null, canPropose: true } as any);
    vi.mocked(getCommonsBalance).mockResolvedValue({ balance: 100 } as any);
});

afterEach(() => {
    vi.restoreAllMocks();
    resetReaderFeaturesOnce();
});

describe('ProjectsPage - Commons S2 Start Something (Fable 5.1 §3.5, §5 S2)', () => {
    it('has ONE header button "Start something" on Groups and on Decide', async () => {
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());

        // On Groups section
        const startBtn = screen.getByRole('button', { name: /Start something/i });
        expect(startBtn).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: '+ Create Group' })).toBeNull();
        expect(screen.queryByRole('button', { name: '+ Propose' })).toBeNull();

        // Switch to Decide section
        const decideTab = screen.getByRole('button', { name: /Decide/ });
        fireEvent.click(decideTab);

        // Header button remains "Start something"
        expect(screen.getByRole('button', { name: /Start something/i })).toBeInTheDocument();
    });

    it('clicking "Start something" opens the StartSomethingDialog with 6 rows when all features are on', async () => {
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());

        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));

        const dialog = screen.getByRole('dialog', { name: /Start something/i });
        expect(dialog).toBeInTheDocument();

        // Check rows
        expect(within(dialog).getByRole('button', { name: /Chat group/i })).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: /Project/i })).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: /Enterprise/i })).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: /Decision/i })).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: /Poll/i })).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: /Event/i })).toBeInTheDocument();
    });

    it('dialog rows follow community shape (Beans off, Enterprises off, Decisions off)', async () => {
        // Beans off
        vi.mocked(communityInfoOnce).mockResolvedValue({
            memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local',
            features: { beans: false, decisions: true },
        } as any);

        const { unmount } = render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(communityInfoOnce).toHaveBeenCalled());

        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const dialog = screen.getByRole('dialog', { name: /Start something/i });

        expect(within(dialog).queryByRole('button', { name: /^Project/i })).toBeNull();
        expect(within(dialog).queryByRole('button', { name: /^Enterprise/i })).toBeNull();
        expect(within(dialog).getByRole('button', { name: /Chat group/i })).toBeInTheDocument();
        expect(within(dialog).getByRole('button', { name: /Decision/i })).toBeInTheDocument();
        unmount();
    });

    it('shows standing line on Decision row when !canPropose', async () => {
        vi.mocked(getDecisions).mockResolvedValueOnce({ decisions: [], myPoolVoting: null, canPropose: false } as any);
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getDecisions).toHaveBeenCalled());

        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const dialog = screen.getByRole('dialog', { name: /Start something/i });

        expect(within(dialog).getByText(/Opens after your first completed trade/i)).toBeInTheDocument();
    });

    it('Enterprise row opens propose modal with Enterprise selected and title "Start an enterprise"', async () => {
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());

        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const dialog = screen.getByRole('dialog', { name: /Start something/i });

        fireEvent.click(within(dialog).getByRole('button', { name: /^Enterprise/i }));

        // Propose modal is open. Logo is mandatory, button reads "Choose a logo" until chosen
        const proposeModal = screen.getByRole('dialog', { name: /Start an enterprise/i });
        expect(proposeModal).toBeInTheDocument();
        expect(within(proposeModal).getByRole('button', { name: /Choose a logo/i })).toBeInTheDocument();
        fireEvent.click(within(proposeModal).getByRole('button', { name: /Select Green Bean avatar/i }));
        expect(within(proposeModal).getByRole('button', { name: /Start the enterprise 🏛️/i })).toBeInTheDocument();
    });

    it('Project row opens propose modal with Project selected and title "Start a project"', async () => {
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());

        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const dialog = screen.getByRole('dialog', { name: /Start something/i });

        fireEvent.click(within(dialog).getByRole('button', { name: /^Project/i }));

        const proposeModal = screen.getByRole('dialog', { name: /Start a project/i });
        expect(proposeModal).toBeInTheDocument();
        expect(within(proposeModal).getByRole('button', { name: /Choose a logo/i })).toBeInTheDocument();
        fireEvent.click(within(proposeModal).getByRole('button', { name: /Select Green Bean avatar/i }));
        expect(within(proposeModal).getByRole('button', { name: /Start the project 🌱/i })).toBeInTheDocument();
    });

    it('Chat group row opens CreateGroupModal with Social Circle first and selected, and bridge opens propose modal unselected', async () => {
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());

        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const dialog = screen.getByRole('dialog', { name: /Start something/i });

        fireEvent.click(within(dialog).getByRole('button', { name: /^Chat group/i }));

        // CreateGroupModal is open
        const groupModal = screen.getByRole('dialog', { name: /Create a Group/i });
        expect(groupModal).toBeInTheDocument();

        // Social Circle is first category option and selected
        const categoryButtons = within(groupModal).getAllByRole('button', { name: /Social Circle|General|Working Group|Guild/i });
        expect(categoryButtons[0]).toHaveTextContent(/Social Circle/);
        expect(categoryButtons[0]).toHaveAttribute('aria-pressed', 'true');

        // Bridge line is present
        const bridge = within(groupModal).getByText(/Start a project or an enterprise →/i);
        expect(bridge).toBeInTheDocument();

        // Clicking bridge opens propose modal with neither lifecycle selected
        fireEvent.click(bridge);

        const proposeModal = screen.getByRole('dialog', { name: /Start a project or an enterprise/i });
        expect(proposeModal).toBeInTheDocument();

        // Submit button is disabled asking for choice
        const submitBtn = within(proposeModal).getByRole('button', { name: /Choose a project or an enterprise first/i });
        expect(submitBtn).toBeDisabled();

        // Picking Project updates title and submit text requires logo
        fireEvent.click(within(proposeModal).getByRole('button', { name: /🌱 Project/i }));
        expect(within(proposeModal).getByRole('heading', { level: 2 })).toHaveTextContent(/Start a project/i);
        expect(within(proposeModal).getByRole('button', { name: /Choose a logo/i })).toBeInTheDocument();
        fireEvent.click(within(proposeModal).getByRole('button', { name: /Select Green Bean avatar/i }));
        expect(within(proposeModal).getByRole('button', { name: /Start the project 🌱/i })).toBeInTheDocument();
    });

    it('Poll and Event rows navigate to marketplace with new-poll and new-event', async () => {
        const onNavigate = vi.fn();
        render(<ProjectsPage identity={mockIdentity} onNavigate={onNavigate} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());

        // Test Poll
        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        let dialog = screen.getByRole('dialog', { name: /Start something/i });
        fireEvent.click(within(dialog).getByRole('button', { name: /^Poll/i }));
        expect(onNavigate).toHaveBeenCalledWith('marketplace', 'new-poll');

        // Test Event
        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        dialog = screen.getByRole('dialog', { name: /Start something/i });
        fireEvent.click(within(dialog).getByRole('button', { name: /^Event/i }));
        expect(onNavigate).toHaveBeenCalledWith('marketplace', 'new-event');
    });

    it('dialog accessibility: Escape closes dialog and restores focus', async () => {
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());

        const opener = screen.getByRole('button', { name: /Start something/i });
        opener.focus();
        fireEvent.click(opener);

        const dialog = screen.getByRole('dialog', { name: /Start something/i });
        expect(dialog).toBeInTheDocument();

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(screen.queryByRole('dialog', { name: /Start something/i })).toBeNull();
    });

    it('dialog accessibility: Tab loops inside, Shift+Tab loops backwards', async () => {
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());

        const opener = screen.getByRole('button', { name: /Start something/i });
        opener.focus();
        fireEvent.click(opener);

        const dialog = screen.getByRole('dialog', { name: /Start something/i });
        expect(dialog).toBeInTheDocument();

        const closeBtn = within(dialog).getByRole('button', { name: /Close/i });
        const eventBtn = within(dialog).getByRole('button', { name: /^Event/i });

        // Shift+Tab on first button (Close) wraps to last button (Event)
        closeBtn.focus();
        expect(document.activeElement).toBe(closeBtn);
        fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
        expect(document.activeElement).toBe(eventBtn);

        // Tab on last button (Event) wraps to first button (Close)
        fireEvent.keyDown(window, { key: 'Tab', shiftKey: false });
        expect(document.activeElement).toBe(closeBtn);
    });

    // The deciding review of #2471 (finding 3): focus goes back to "＋ Start something" unless the pick hands off to a dialog that
    // takes focus itself, never to <body> (dialog-focus.ts). Create a Group takes none, so focus is on the opener under it.
    it('dialog focus: Chat group (a form that takes no focus) leaves focus on the opener, not on <body>', async () => {
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());

        const opener = screen.getByRole('button', { name: /Start something/i });
        opener.focus();
        fireEvent.click(opener);

        const dialog = screen.getByRole('dialog', { name: /Start something/i });
        // A real click focuses the row first (jsdom's click doesn't); the row then leaves the page with the sheet.
        const chatRow = within(dialog).getByRole('button', { name: /^Chat group/i });
        chatRow.focus();
        fireEvent.click(chatRow);

        expect(screen.getByRole('dialog', { name: /Create a Group/i })).toBeInTheDocument();
        expect(document.activeElement).toBe(opener);
    });

    it('dialog focus: a refused Decision (no completed trade yet) sends focus back to the opener, not to <body>', async () => {
        const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
        vi.mocked(getDecisions).mockResolvedValue({ decisions: [], myPoolVoting: null, canPropose: false } as any);
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getDecisions).toHaveBeenCalled());

        const opener = screen.getByRole('button', { name: /Start something/i });
        opener.focus();
        fireEvent.click(opener);
        const dialog = screen.getByRole('dialog', { name: /Start something/i });
        const decisionRow = within(dialog).getByRole('button', { name: /^Decision/i });
        decisionRow.focus();
        fireEvent.click(decisionRow);

        expect(alertSpy).toHaveBeenCalled();
        expect(screen.queryByRole('dialog', { name: /Start something/i })).toBeNull();
        expect(document.activeElement).toBe(opener);
        alertSpy.mockRestore();
    });

    it('empty-state "Start a project" button sets the kind to bounded even after the bridge left it unset', async () => {
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());

        // 1. Open Chat group and click bridge to set newLifecycle = ''
        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const dialog = screen.getByRole('dialog', { name: /Start something/i });
        fireEvent.click(within(dialog).getByRole('button', { name: /^Chat group/i }));

        const groupModal = screen.getByRole('dialog', { name: /Create a Group/i });
        const bridge = within(groupModal).getByText(/Start a project or an enterprise →/i);
        fireEvent.click(bridge);

        // Propose modal is open unselected
        let proposeModal = screen.getByRole('dialog', { name: /Start a project or an enterprise/i });
        expect(within(proposeModal).getByRole('button', { name: /Choose a project or an enterprise first/i })).toBeDisabled();

        // Close propose modal
        fireEvent.click(within(proposeModal).getByRole('button', { name: /Close dialog/i }));
        expect(screen.queryByRole('dialog', { name: /Start a project or an enterprise/i })).toBeNull();

        // 2. Click empty-state "Start a project" on the Projects chip (Fable 5.1 §3.1, §5 S5)
        fireEvent.click(screen.getByRole('button', { name: /🌱 Projects/ }));
        const emptyProposeBtn = screen.getByRole('button', { name: /Start a project/i });
        fireEvent.click(emptyProposeBtn);

        // Modal should open with "Start a project" and submit asks for logo
        proposeModal = screen.getByRole('dialog', { name: /Start a project/i });
        expect(proposeModal).toBeInTheDocument();
        expect(within(proposeModal).getByRole('button', { name: /Choose a logo/i })).toBeInTheDocument();
        fireEvent.click(within(proposeModal).getByRole('button', { name: /Select Green Bean avatar/i }));
        expect(within(proposeModal).getByRole('button', { name: /Start the project 🌱/i })).toBeInTheDocument();
    });

    it("opened from Talk's group form (initialStart): the dialog is up and the page tells its caller once, so a later visit does not reopen it", async () => {
        const onStartOpened = vi.fn();
        const { rerender } = render(<ProjectsPage identity={mockIdentity} initialStart onStartOpened={onStartOpened} />);
        expect(await screen.findByRole('dialog', { name: /Start something/i })).toBeInTheDocument();
        expect(onStartOpened).toHaveBeenCalledTimes(1);

        // The caller dropped the ask (App sets it false); the page does not tell it again.
        rerender(<ProjectsPage identity={mockIdentity} initialStart={false} onStartOpened={onStartOpened} />);
        expect(onStartOpened).toHaveBeenCalledTimes(1);
    });

    it('decision refusal alert: indicates trade when beans on', async () => {
        const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
        vi.mocked(getDecisions).mockResolvedValue({ decisions: [], myPoolVoting: null, canPropose: false } as any);

        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getDecisions).toHaveBeenCalled());

        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const dialog = screen.getByRole('dialog', { name: /Start something/i });
        fireEvent.click(within(dialog).getByRole('button', { name: /^Decision/i }));

        expect(alertSpy).toHaveBeenCalledWith('You can propose a Decision once you have completed a trade.');
        alertSpy.mockRestore();
    });

    it('decision refusal alert: indicates node admins when beans off', async () => {
        const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
        vi.mocked(communityInfoOnce).mockResolvedValue({
            memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local',
            features: { beans: false, decisions: true },
        } as any);
        vi.mocked(getDecisions).mockResolvedValue({ decisions: [], myPoolVoting: null, canPropose: false } as any);

        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(communityInfoOnce).toHaveBeenCalled());

        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const dialog = screen.getByRole('dialog', { name: /Start something/i });
        await waitFor(() => expect(within(dialog).getByText(/Node admins propose here/i)).toBeInTheDocument());
        fireEvent.click(within(dialog).getByRole('button', { name: /^Decision/i }));

        expect(alertSpy).toHaveBeenCalledWith('Node admins propose here.');
        alertSpy.mockRestore();
    });

    it('decision row in preview mode opens LocalCommunitySheet and switches to Decide section', async () => {
        const info = {
            memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'global' as const,
            features: { beans: false, escrow: false, enterprises: false, decisions: false, invites: false, showcase: true },
        };
        vi.mocked(communityInfoOnce).mockResolvedValue(info as any);

        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(screen.getByTestId('commons-section-tabs')).toBeInTheDocument());

        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const dialog = screen.getByRole('dialog', { name: /Start something/i });
        fireEvent.click(within(dialog).getByRole('button', { name: /^Decision/i }));

        // LocalCommunitySheet is open explaining where decisions live
        expect(await screen.findByTestId('local-community-sheet')).toBeInTheDocument();
        // Section switched to Decide preview
        expect(screen.getByTestId('decide-preview')).toBeInTheDocument();
    });

    it('Pictures S4: Start modal requires logo (label LOGO, Start button says "Choose a logo" until picked, sends avatar)', async () => {
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());

        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const dialog = screen.getByRole('dialog', { name: /Start something/i });
        fireEvent.click(within(dialog).getByRole('button', { name: /^Project/i }));

        const modal = screen.getByRole('dialog', { name: /Start a project/i });
        expect(modal).toBeInTheDocument();

        // Label must be LOGO (no '(optional)')
        expect(within(modal).getByText(/^LOGO$/i)).toBeInTheDocument();
        expect(within(modal).queryByText(/LOGO \(optional\)/i)).toBeNull();

        // Start button reads "Choose a logo" and is disabled until logo is chosen
        const submitBtn = within(modal).getByRole('button', { name: /Choose a logo/i });
        expect(submitBtn).toBeDisabled();

        // Fill in required fields
        fireEvent.change(within(modal).getByPlaceholderText(/e\.g\. Community Tool Shed/i), { target: { value: 'Local Garden' } });
        fireEvent.change(within(modal).getByPlaceholderText(/State clearly what this enterprise exists to do/i), { target: { value: 'Grow food together' } });
        fireEvent.change(within(modal).getByPlaceholderText(/e\.g\. 500/i), { target: { value: '100' } });

        // Still disabled because no logo
        expect(submitBtn).toBeDisabled();

        // Select a preset avatar (e.g. Green Bean)
        const presetBtn = within(modal).getByRole('button', { name: /Select Green Bean avatar/i });
        fireEvent.click(presetBtn);

        // Now button becomes enabled and reads "Start the project 🌱"
        const startBtn = within(modal).getByRole('button', { name: /Start the project 🌱/i });
        expect(startBtn).not.toBeDisabled();

        fireEvent.click(startBtn);
        await waitFor(() => {
            expect(createEnterprise).toHaveBeenCalledWith(expect.objectContaining({
                name: 'Local Garden',
                avatar: 'bundled://bean-green',
                photos: ['bundled://bean-green'],
            }));
        });
    });

    it('Pictures S4: keyboard form submit without logo fails with "Choose a logo"', async () => {
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());

        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        const dialog = screen.getByRole('dialog', { name: /Start something/i });
        fireEvent.click(within(dialog).getByRole('button', { name: /^Project/i }));

        const modal = screen.getByRole('dialog', { name: /Start a project/i });
        expect(modal).toBeInTheDocument();

        // Fill in required fields without picking logo
        fireEvent.change(within(modal).getByPlaceholderText(/e\.g\. Community Tool Shed/i), { target: { value: 'Local Garden' } });
        fireEvent.change(within(modal).getByPlaceholderText(/State clearly what this enterprise exists to do/i), { target: { value: 'Grow food together' } });
        fireEvent.change(within(modal).getByPlaceholderText(/e\.g\. 500/i), { target: { value: '100' } });

        // Submit form via submit event (keyboard Enter)
        const form = modal.querySelector('form')!;
        fireEvent.submit(form);

        // The line above the form says it; the Start button says the same words and stays off.
        await waitFor(() => {
            const lines = within(modal).getAllByText('Choose a logo').filter((el) => el.closest('button') === null);
            expect(lines).toHaveLength(1);
        });
        expect(within(modal).getByRole('button', { name: 'Choose a logo' })).toBeDisabled();
        expect(createEnterprise).not.toHaveBeenCalled();
    });
});

describe("the project form's goal and deadline: the phone's rule, a day on the member's calendar (sweep B16: P40, P39, S13)", () => {
    const savedTz = process.env.TZ;
    beforeEach(() => {
        // 10:00 on 23 Dec 2026 in New York (UTC-5), where UTC midnight is still the day before.
        process.env.TZ = 'America/New_York';
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T15:00:00.000Z') });
        vi.mocked(createEnterprise).mockClear();
        vi.mocked(getMaxProjectExpiryDays).mockResolvedValue(30);
    });
    afterEach(() => {
        vi.useRealTimers();
        if (savedTz === undefined) delete process.env.TZ; else process.env.TZ = savedTz;
    });

    const openProjectForm = async () => {
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());
        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        fireEvent.click(within(screen.getByRole('dialog', { name: /Start something/i })).getByRole('button', { name: /^Project/i }));
        const modal = screen.getByRole('dialog', { name: /Start a project/i });
        const goal = within(modal).getByLabelText(/Goal Amount/i) as HTMLInputElement;
        const deadline = within(modal).getByLabelText(/Deadline/i) as HTMLInputElement;
        const fill = (fields: { title?: string; purpose?: string; goal?: string; deadline?: string }) => {
            if (fields.title !== undefined) fireEvent.change(within(modal).getByPlaceholderText(/e\.g\. Community Tool Shed/i), { target: { value: fields.title } });
            if (fields.purpose !== undefined) fireEvent.change(within(modal).getByPlaceholderText(/State clearly what this enterprise exists to do/i), { target: { value: fields.purpose } });
            if (fields.goal !== undefined) fireEvent.change(goal, { target: { value: fields.goal } });
            if (fields.deadline !== undefined) fireEvent.change(deadline, { target: { value: fields.deadline } });
        };
        const send = async () => { await act(async () => { fireEvent.submit(modal.querySelector('form')!); }); };
        fireEvent.click(within(modal).getByRole('button', { name: /Select Green Bean avatar/i }));
        return { modal, goal, deadline, fill, send };
    };

    it('2.50 Beans and 31 Dec in New York: sent as 250 hundredths and the start of 31 Dec there, never UTC midnight', async () => {
        const { goal, deadline, fill, send } = await openProjectForm();
        // The goal box takes a part of a Bean (a number box with step 1 refused it) and holds the phone's longest goal.
        expect(goal.type).toBe('text');
        expect(goal.maxLength).toBe(9);
        // Today to the community's own limit (30 days here), on the member's calendar, as the phone's picker offers it.
        await waitFor(() => expect(deadline.max).toBe('2027-01-22'));
        expect(deadline.min).toBe('2026-12-23');
        fill({ title: 'Shade House', purpose: 'Shade for seedlings', goal: '2.50', deadline: '2026-12-31' });
        expect(goal.validity.valid, 'the browser takes 2.50').toBe(true);
        await send();
        await waitFor(() => expect(createEnterprise).toHaveBeenCalledTimes(1));
        expect(createEnterprise).toHaveBeenCalledWith(expect.objectContaining({
            lifecycle: 'bounded',
            goalAmount_c: 250,
            // 00:00 on 31 Dec in New York. It was 2026-12-31T00:00:00.000Z, shown there as 30 Dec.
            deadlineAt: '2026-12-31T05:00:00.000Z',
        }));
    });

    it('each refusal says what is wrong in plain words and marks its field (P39: no document reference)', async () => {
        const { modal, goal, deadline, fill, send } = await openProjectForm();
        await waitFor(() => expect(deadline.max).toBe('2027-01-22'));
        const purpose = within(modal).getByPlaceholderText(/State clearly what this enterprise exists to do/i);
        // [what is typed, the words above the form, the field marked]
        const cases: Array<[Parameters<typeof fill>[0], string, HTMLElement]> = [
            [{ title: 'Shade House', purpose: '' }, 'Purpose statement is required', purpose],
            [{ purpose: 'Shade for seedlings', goal: '' }, 'A project needs a goal in Beans', goal],
            [{ goal: '0' }, 'A project needs a goal in Beans', goal],
            [{ goal: '2.505' }, 'Type at most 2 decimals, like 12.5.', goal],
            [{ goal: '1,000' }, 'Type the amount without thousands separators, like 1000.5.', goal],
            [{ goal: '2.50', deadline: '2026-12-22' }, "A project's deadline can't be in the past.", deadline],
            [{ deadline: '2027-01-23' }, "A project's deadline can be at most 30 days away.", deadline],
        ];
        for (const [fields, words, field] of cases) {
            fill(fields);
            await send();
            expect(within(modal).getByText(words), words).toBeInTheDocument();
            expect(field.getAttribute('aria-invalid'), words).toBe('true');
            for (const other of [purpose, goal, deadline].filter((f) => f !== field)) expect(other.getAttribute('aria-invalid'), words).toBeNull();
        }
        expect(within(modal).queryByText(/docs\/the-commons/)).toBeNull();
        expect(createEnterprise).not.toHaveBeenCalled();
        // The last day the field offers is taken.
        fill({ deadline: '2027-01-22' });
        await send();
        await waitFor(() => expect(createEnterprise).toHaveBeenCalledWith(expect.objectContaining({ goalAmount_c: 250, deadlineAt: '2027-01-22T05:00:00.000Z' })));
    });

    it("a field stays marked only while its own refusal shows: the node's answer after a fix marks none", async () => {
        const { goal, fill, send, modal } = await openProjectForm();
        fill({ title: 'Shade House', purpose: 'Shade for seedlings', goal: '0' });
        await send();
        expect(goal.getAttribute('aria-invalid')).toBe('true');
        vi.mocked(createEnterprise).mockRejectedValueOnce(new Error('The node is busy. Try again in a minute.'));
        fill({ goal: '2.50' });
        await send();
        expect(await within(modal).findByText('The node is busy. Try again in a minute.')).toBeInTheDocument();
        expect(goal.getAttribute('aria-invalid')).toBeNull();
    });

    it('no limit from the node: the node default, 365 days', async () => {
        vi.mocked(getMaxProjectExpiryDays).mockResolvedValue(null);
        const { deadline } = await openProjectForm();
        await act(async () => { await Promise.resolve(); });
        expect(deadline.max).toBe('2027-12-23');
    });
});

// Owed web walk, 25 Dec 2026 (Also seen 9, 10, 11): right after "Start the project 🌱" Yours said "Nothing of yours yet" for
// as long as the walker waited (Yours is its own read, and only the list was read again); a create whose request failed
// showed its line at the form's top, out of sight at 320 px; and the browser's "Choose File · No file chosen" stood above a
// logo already chosen.
describe('starting a project: Yours at once, a failure said where the button is, no file box over a chosen logo', () => {
    const openAndFill = async () => {
        render(<ProjectsPage identity={mockIdentity} />);
        await waitFor(() => expect(getTreasuries).toHaveBeenCalled());
        fireEvent.click(screen.getByRole('button', { name: /Start something/i }));
        fireEvent.click(within(screen.getByRole('dialog', { name: /Start something/i })).getByRole('button', { name: /^Project/i }));
        const modal = screen.getByRole('dialog', { name: /Start a project/i });
        fireEvent.change(within(modal).getByPlaceholderText(/e\.g\. Community Tool Shed/i), { target: { value: 'Local Garden' } });
        fireEvent.change(within(modal).getByPlaceholderText(/State clearly what this enterprise exists to do/i), { target: { value: 'Grow food together' } });
        fireEvent.change(within(modal).getByPlaceholderText(/e\.g\. 500/i), { target: { value: '100' } });
        return modal;
    };

    it('the logo box: shown with none chosen, gone once one is, back after Remove photo', async () => {
        const modal = await openAndFill();
        const box = modal.querySelector('#propose-logo') as HTMLInputElement;
        expect(box.hidden).toBe(false);
        fireEvent.click(within(modal).getByRole('button', { name: /Select Green Bean avatar/i }));
        expect(box.hidden).toBe(true);
        fireEvent.click(within(modal).getByRole('button', { name: 'Remove photo' }));
        expect(box.hidden).toBe(false);
    });

    it('a create the community took: Yours is read again with the list', async () => {
        const modal = await openAndFill();
        fireEvent.click(within(modal).getByRole('button', { name: /Select Green Bean avatar/i }));
        const yoursBefore = vi.mocked(getYourGroups).mock.calls.length;
        const listBefore = vi.mocked(getTreasuries).mock.calls.length;
        await act(async () => { fireEvent.click(within(modal).getByRole('button', { name: /Start the project 🌱/i })); });
        await waitFor(() => expect(vi.mocked(getTreasuries).mock.calls.length).toBeGreaterThan(listBefore));
        expect(vi.mocked(getYourGroups).mock.calls.length).toBeGreaterThan(yoursBefore);
    });

    it('a create whose request failed: one plain line, right above the button, and the form stays', async () => {
        vi.mocked(createEnterprise).mockRejectedValueOnce(noAnswerError());
        const modal = await openAndFill();
        fireEvent.click(within(modal).getByRole('button', { name: /Select Green Bean avatar/i }));
        const start = within(modal).getByRole('button', { name: /Start the project 🌱/i });
        await act(async () => { fireEvent.click(start); });
        const line = await within(modal).findByRole('alert');
        expect(line).toHaveTextContent("Couldn't reach your community. Check your connection and try again.");
        expect(line.textContent).not.toMatch(/Failed to fetch/);
        // Right above the button row, not at the form's top.
        expect(line.nextElementSibling?.contains(start)).toBe(true);
        expect(screen.getByRole('dialog', { name: /Start a project/i })).toBeInTheDocument();
    });
});
