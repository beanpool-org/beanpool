/**
 * The Commons page in the member's language (words S3, web sweep W2): its heading, the pool and voice-credit cards, the
 * section tabs and kind chips, the Groups list (each group's kind, size, join policy and the reader's role, the phone's
 * word() keys), the empty states, the form that proposes a project or an enterprise and its refusals, and the alerts
 * before a Decision can be proposed, drawn in the pseudo-locale `xx`. A group's, project's or enterprise's name, purpose
 * and description are what members wrote: shown as written. The Decide section and the cards have their own words tests
 * (components/Commons.words.test.tsx, the enterprise card's). In English nothing changes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { backToEnglish, bracketed, bypassing, showIn, xx } from '../words-w2.test-support';

vi.mock('../lib/visitor-lobby-gate', () => ({
    communityInfoOnce: vi.fn(async () => ({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'local', features: {} })),
}));

vi.mock('../lib/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/api')>()),
    getTreasuries: vi.fn(),
    getBalance: vi.fn(async () => ({ balance_c: 10000, floor_c: -50000, commonsBalance_c: 25000, earnedCredit_c: 1200, callsign: 'Me', keeperOf: [], tier: 'contributor' })),
    createEnterprise: vi.fn(async () => ({ success: true })),
    getDecisions: vi.fn(),
    getCommonsBalance: vi.fn(async () => ({ balance_c: 25000 })),
    getAllMembers: vi.fn(async () => []),
    getGroups: vi.fn(),
    getYourGroups: vi.fn(async () => ({ items: [] })),
}));

import { getDecisions, getGroups, getTreasuries } from '../lib/api';
import { ProjectsPage } from './ProjectsPage';

const ME: any = { publicKey: 'me-pk', privateKey: 'k', callsign: 'Me', createdAt: '2026-09-01T00:00:00Z' };

const TREASURIES: any[] = [
    { publicKey: 't1', name: 'Garden Solar Pumps', callsign: 'garden', purpose: 'Solar pumps for the plots.', balance_c: 15000, creditLine_c: 0, liveOffers: 1,
        goalAmount_c: 50000, currentAmount_c: 15000, deadlineAt: null, lifecycle: 'bounded', status: 'active', avatar: null },
    { publicKey: 't2', name: 'Bread Oven', callsign: 'oven', purpose: 'A shared wood oven.', balance_c: 4000, creditLine_c: 0, liveOffers: 2,
        goalAmount_c: null, currentAmount_c: 0, deadlineAt: null, lifecycle: 'ongoing', status: 'active', avatar: null },
];
const group = (over: Record<string, unknown>): any => ({
    id: 'g1', name: 'Seed Savers', slug: 'seed', description: 'We swap seeds.', category: 'working_group', createdBy: 'x',
    joinPolicy: 'request_to_join', createdAt: '2026-09-01T00:00:00Z', memberCount: 3, viewerRole: 'convenor', viewerStatus: 'active', ...over,
});
const GROUPS = [
    group({}),
    group({ id: 'g2', name: 'Choir', description: 'We sing.', category: 'social', joinPolicy: 'open', memberCount: 1, viewerRole: null, viewerStatus: 'pending_approval' }),
    group({ id: 'g3', name: 'Night Owls', description: '', category: 'book_club', joinPolicy: 'invite_only', memberCount: 0, viewerRole: 'observer' }),
];
/**
 * What members wrote: the groups' and enterprises' names, handles, purposes and descriptions; a kind the node named that
 * this build doesn't know.
 */
const OTHERS = ['Garden Solar Pumps', '@garden', 'Solar pumps for the plots.', 'Bread Oven', '@oven', 'A shared wood oven.', 'Seed Savers', 'We swap seeds.', 'Choir', 'We sing.', 'Night Owls', 'book club'];

beforeEach(() => {
    vi.mocked(getTreasuries).mockResolvedValue({ treasuries: TREASURIES } as never);
    vi.mocked(getGroups).mockResolvedValue(GROUPS as never);
    vi.mocked(getDecisions).mockResolvedValue({ decisions: [], myPoolVoting: { voiceCredits: 9.6, hasCompletedTrade: true } } as never);
});
afterEach(() => { cleanup(); backToEnglish(); vi.restoreAllMocks(); });

describe('the Commons page in the pseudo-locale', () => {
    it('the heading, cards, tabs, chips, the Groups list and the enterprises: every word came through t()', async () => {
        await showIn('xx');
        render(<ProjectsPage identity={ME} />);
        expect(await screen.findByText('Seed Savers')).toBeInTheDocument();
        await screen.findByText('Garden Solar Pumps');
        expect(screen.getByRole('heading', { level: 1 }).textContent?.trim()).toBe(xx('Commons'));
        expect(within(screen.getByTestId('commons-section-tabs')).getByText(xx('Decide'))).toBeInTheDocument();
        expect(within(screen.getByTestId('group-filter-chips')).getAllByRole('button').map((b) => b.textContent))
            .toEqual(['All', '🌱 Projects', '🏛️ Enterprises', '👥 Chat groups'].map((w) => xx(w)));
        expect(screen.getByText(xx('{n} members').replace('{n}', '3'))).toBeInTheDocument();
        expect(screen.getByText(xx('Pending'))).toBeInTheDocument();
        // Yours cards open the chat (named by the group, its role and "Open chat"); Find cards open the group's details.
        expect(screen.getByRole('button', { name: xx('View details for group {name}').replace('{name}', 'Choir') })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: new RegExp(`^Seed Savers, .+, ${xx('Open chat →').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) })).toBeInTheDocument();
        expect(bracketed()).toBeGreaterThan(30);
        expect(bypassing(document.body, { others: OTHERS })).toEqual([]);
    });

    it('nothing yet: no groups, no enterprises, and Yours empty', async () => {
        vi.mocked(getTreasuries).mockResolvedValue({ treasuries: [] } as never);
        vi.mocked(getGroups).mockResolvedValue([] as never);
        await showIn('xx');
        render(<ProjectsPage identity={ME} />);
        expect(await screen.findByText(xx('Nothing of yours yet. Start something with +, or find one below.'))).toBeInTheDocument();
        // Under All, ONE empty card speaks for groups and enterprises (P42, 23 Dec sweep B4; this test drew both before).
        expect(await screen.findByText(xx('No others yet'))).toBeInTheDocument();
        expect(screen.queryByText(xx('No other groups to join'))).toBeNull();
        expect(screen.getAllByTestId('commons-find-empty')).toHaveLength(1);
        expect(bypassing()).toEqual([]);
        // The chat groups' own card, on their chip.
        fireEvent.click(within(screen.getByTestId('group-filter-chips')).getByRole('button', { name: xx('👥 Chat groups') }));
        expect(await screen.findByText(xx('No other groups to join'))).toBeInTheDocument();
        expect(screen.getByText(xx('Start one: a social circle, a working group, a guild.'))).toBeInTheDocument();
        expect(bypassing()).toEqual([]);
    });

    it('an invited group in the pseudo-locale shows INVITED', async () => {
        vi.mocked(getTreasuries).mockResolvedValue({ treasuries: [] } as never);
        vi.mocked(getGroups).mockResolvedValue([{
            id: 'g1',
            name: 'Mushroom Growers',
            category: 'working_group',
            joinPolicy: 'open',
            memberCount: 2,
            viewerStatus: 'invited',
            description: 'Fungi',
            createdAt: '2026-01-01T00:00:00Z',
        }] as never);
        await showIn('xx');
        render(<ProjectsPage identity={ME} />);
        expect(await screen.findByText(xx('INVITED'))).toBeInTheDocument();
        expect(bypassing(document.body, { others: ['Mushroom Growers', 'Fungi'] })).toEqual([]);
    });

    it('the propose modal by kind and without initiative word (Fable 5.1 §5 S5)', async () => {
        vi.mocked(getTreasuries).mockResolvedValue({ treasuries: [] } as never);
        await showIn('xx');
        render(<ProjectsPage identity={ME} initialStart />);

        // StartSomethingDialog is opened by initialStart
        const startDialog = await screen.findByRole('dialog', { name: (n) => n.includes(xx('Start something')) });
        expect(startDialog).toBeInTheDocument();

        // Project row opens propose modal with Project selected (the row waits for what the node says it offers)
        fireEvent.click(await within(startDialog).findByRole('button', { name: (n) => n.includes(xx('Project')) }));
        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByRole('heading').textContent).toBe(xx('Start a project'));
        expect(within(dialog).getByText(xx('WHAT IS IT?'))).toBeInTheDocument();
        expect(within(dialog).queryByText(xx('Initiative Type'))).toBeNull();
        expect(within(dialog).getByRole('button', { name: xx('Close dialog') })).toBeInTheDocument();
        expect(within(dialog).getByPlaceholderText(xx('e.g. {amount}').replace('{amount}', '500'))).toBeInTheDocument();
        expect(bypassing(dialog)).toEqual([]);

        const send = async () => { await act(async () => { fireEvent.submit(dialog.querySelector('form')!); }); };
        await send();
        expect(within(dialog).getByText(xx('Title is required'))).toBeInTheDocument();
        fireEvent.change(within(dialog).getByPlaceholderText(xx('e.g. Community Tool Shed or Shade House')), { target: { value: 'Shade House' } });
        await send();
        expect(within(dialog).getByText(xx('Purpose statement is required'))).toBeInTheDocument();
        fireEvent.change(dialog.querySelector('textarea')!, { target: { value: 'Shade for seedlings' } });
        await send();
        expect(within(dialog).getByText(xx('A project needs a goal in Beans'))).toBeInTheDocument();
        expect(bypassing(dialog)).toEqual([]);

        // Switching to Enterprise updates title and submit text
        fireEvent.click(within(dialog).getByText(xx('🏛️ Enterprise')));
        expect(within(dialog).getByRole('heading').textContent).toBe(xx('Start an enterprise'));
        expect(within(dialog).queryByText(xx('Goal Amount (🫘 Beans)'))).toBeNull();
        expect(within(dialog).getByRole('button', { name: xx('Choose a logo') })).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole('button', { name: (n) => n.includes(xx('Green Bean')) }));
        expect(within(dialog).getByRole('button', { name: xx('Start the enterprise 🏛️') })).toBeInTheDocument();
        expect(bypassing(dialog)).toEqual([]);
    });

    it('the voice credits card words match the phone (Fable 5.1 §4.3, §5 S6)', async () => {
        vi.mocked(getTreasuries).mockResolvedValue({ treasuries: [] } as never);
        await showIn('xx');
        render(<ProjectsPage identity={ME} />);

        const voiceCard = await screen.findByTestId('voice-credits-card');
        expect(within(voiceCard).getByText(xx('Voice credits'))).toBeInTheDocument();
        expect(within(voiceCard).queryByText(xx('Voice credits for money votes'))).toBeNull();
        expect(within(voiceCard).getByText(xx('For money votes · from completed trades · N votes cost N×N'))).toBeInTheDocument();
    });

    it('the form that proposes a project or an enterprise, and each refusal', async () => {
        vi.mocked(getTreasuries).mockResolvedValue({ treasuries: [] } as never);
        await showIn('xx');
        render(<ProjectsPage identity={ME} />);
        // Empty state on Projects chip has Start a project
        fireEvent.click(screen.getByRole('button', { name: xx('🌱 Projects') }));
        expect(await screen.findByText(xx('No projects to back yet'))).toBeInTheDocument();
        fireEvent.click(await screen.findByRole('button', { name: xx('Start a project') }));
        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByRole('heading').textContent).toBe(xx('Start a project'));
        expect(within(dialog).getByRole('button', { name: xx('Close dialog') })).toBeInTheDocument();
        expect(within(dialog).getByPlaceholderText(xx('e.g. {amount}').replace('{amount}', '500'))).toBeInTheDocument();
        expect(bypassing(dialog)).toEqual([]);
        const send = async () => { await act(async () => { fireEvent.submit(dialog.querySelector('form')!); }); };
        await send();
        expect(within(dialog).getByText(xx('Title is required'))).toBeInTheDocument();
        fireEvent.change(within(dialog).getByPlaceholderText(xx('e.g. Community Tool Shed or Shade House')), { target: { value: 'Shade House' } });
        await send();
        expect(within(dialog).getByText(xx('Purpose statement is required'))).toBeInTheDocument();
        fireEvent.change(dialog.querySelector('textarea')!, { target: { value: 'Shade for seedlings' } });
        await send();
        expect(within(dialog).getByText(xx('A project needs a goal in Beans'))).toBeInTheDocument();
        expect(bypassing(dialog)).toEqual([]);
        fireEvent.click(within(dialog).getByText(xx('🏛️ Enterprise')));
        expect(within(dialog).queryByText(xx('Goal Amount (🫘 Beans)'))).toBeNull();
        expect(bypassing(dialog)).toEqual([]);
    });

    it('the alerts before a Decision can be proposed', async () => {
        const said: string[] = [];
        vi.spyOn(window, 'alert').mockImplementation((m) => { said.push(String(m)); });
        vi.mocked(getDecisions).mockResolvedValue({ decisions: [], myPoolVoting: null, canPropose: false } as never);
        await showIn('xx');
        render(<ProjectsPage identity={ME} initialSection="decide" />);
        await waitFor(() => expect(getDecisions).toHaveBeenCalled());
        await screen.findByText(xx('You can propose once you have completed a trade.'));
        fireEvent.click(screen.getByRole('button', { name: (n) => n.includes(xx('Start something')) }));
        const sheet = screen.getByRole('dialog');
        fireEvent.click(within(sheet).getByRole('button', { name: (n) => n.includes(xx('Decision')) }));
        expect(said).toEqual([xx('You can propose a Decision once you have completed a trade.')]);
        expect(bypassing(document.body, { said })).toEqual([]);
    });
});

describe('the Commons page in English', () => {
    it('reads as it always has', async () => {
        render(<ProjectsPage identity={ME} />);
        await screen.findByText('Seed Savers');
        expect(bracketed()).toBe(0);
        expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Commons');
        // The Commons pot as every figure is written (formatHundredths): no decimals when whole.
        await waitFor(() => expect(screen.getByText('250 🫘')).toBeInTheDocument());
        // Yours (Seed Savers, Night Owls) open the chat and say the role; Find (Choir) opens the details.
        const cards = [
            screen.getByRole('button', { name: 'Seed Savers, convenor, Open chat →' }),
            screen.getByRole('button', { name: 'Night Owls, observer, Open chat →' }),
            screen.getByRole('button', { name: 'View details for group Choir' }),
        ];
        expect(within(cards[0]).getByText(/🏷️/).textContent).toBe('🏷️ working group');
        expect(within(cards[0]).getByText('3 members')).toBeInTheDocument();
        expect(within(cards[0]).getByText('convenor')).toBeInTheDocument();
        expect(within(cards[0]).getByText('Join: request to join')).toBeInTheDocument();
        expect(within(cards[1]).getByText('0 members')).toBeInTheDocument();
        expect(within(cards[1]).getByText(/🏷️/).textContent).toBe('🏷️ book club');
        expect(within(cards[1]).getByText('Join: invite only')).toBeInTheDocument();
        expect(within(cards[2]).getByText('1 member')).toBeInTheDocument();
        expect(within(cards[2]).getByText('Pending')).toBeInTheDocument();
        expect(screen.queryByText(/A group is a place for some people/)).toBeNull();
    });
});

describe('the Commons list and its loading line (design §4.3)', () => {
    it('lists projects first, however the node ordered them: the phone\'s order (core\'s sortCommonsEnterprises)', async () => {
        vi.mocked(getTreasuries).mockResolvedValue({ treasuries: [...TREASURIES].reverse() } as never);
        render(<ProjectsPage identity={ME} />);
        const project = await screen.findByText('Garden Solar Pumps');
        expect(project.compareDocumentPosition(screen.getByText('Bread Oven')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('draws a grey bar for the Voice credits line until it is read, never a first guess at it', async () => {
        vi.mocked(getDecisions).mockReturnValue(new Promise(() => {}) as never);
        const { container } = render(<ProjectsPage identity={ME} />);
        expect(await screen.findByTestId('voice-credits-loading')).toBeInTheDocument();
        expect(container.textContent).not.toContain('For money votes');
    });
});
