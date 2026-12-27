import { render, screen, waitFor, fireEvent, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { forgetRecentLookups } from '../lib/members-on-demand';

// Each case asks the node afresh: an answer kept from the last case (the search's and near read's recent answers) isn't this one's.
beforeEach(() => forgetRecentLookups());
import React from 'react';
import { LedgerPage } from './LedgerPage';
import type { BeanPoolIdentity } from '../lib/identity';
import { getBalance, getMembers, getMemberCards, getTransactions, sendTransfer, saveHomePreferences, getMyVouching } from '../lib/api';
import { addDateWords, formatHundredths, setLanguage } from '@beanpool/core';
import { dateWords as frDates } from '@beanpool/core/words-dates/fr';
import { onSyncActivity } from '../lib/sync';
import { getBlockedUsers } from '../lib/blocklist';

vi.mock('../lib/sync', () => ({
    onSyncActivity: vi.fn(() => () => {}),
}));

vi.mock('../components/CommonsInfoModal', () => ({
    CommonsInfoModal: () => null,
}));

vi.mock('../lib/blocklist', () => ({
    getBlockedUsers: vi.fn(() => []),
    onBlocklistUpdated: vi.fn(() => () => {}),
}));

vi.mock('../lib/api', () => ({
    getBalance: vi.fn(),
    getTransactions: vi.fn(async () => []),
    getMembers: vi.fn(async () => []),
    getMemberCards: vi.fn(async () => []),
    sendTransfer: vi.fn(),
    saveHomePreferences: vi.fn(async () => ({ success: true })),
    // The reader's own set (GET /api/community/me): none unless a test says (BeanID's verified member: Beans live).
    getCommunityMe: vi.fn(async () => ({ features: reader.value })),
    getMyVouching: vi.fn(async () => null),
}));
const reader = vi.hoisted(() => ({ value: null as Record<string, unknown> | null }));
vi.mock('../lib/identity', async (orig) => ({
    ...(await orig<typeof import('../lib/identity')>()),
    loadIdentity: vi.fn(async () => ({ publicKey: 'viewer-pubkey', privateKey: 'viewer-private-key', callsign: 'Visitor', createdAt: '2026-09-17T00:00:00.000Z' })),
}));
import { resetReaderFeaturesOnce } from '../lib/features';
beforeEach(() => { resetReaderFeaturesOnce(); reader.value = null; });

// The node's /api/community/info, read once per page load: a local community (no members on demand) unless a test says.
const info = vi.hoisted(() => ({ value: { profile: 'local', features: {} } as Record<string, unknown> }));
vi.mock('../lib/visitor-lobby-gate', () => ({
    communityInfoOnce: vi.fn(async () => info.value),
    resetCommunityInfoOnce: vi.fn(),
}));
import { communityInfoOnce, resetCommunityInfoOnce } from '../lib/visitor-lobby-gate';

const identity: BeanPoolIdentity = {
    publicKey: 'viewer-pubkey',
    privateKey: 'viewer-private-key',
    callsign: 'Visitor',
    createdAt: '2026-09-17T00:00:00.000Z',
};

describe('LedgerPage for a guest', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        // The node has no member for a guest's key.
        vi.mocked(getBalance).mockRejectedValue(new Error('Member not found'));
    });

    it('does not ask the node for a guest\'s balance and shows no error', async () => {
        render(<LedgerPage identity={identity} isMember={false} />);

        await screen.findByText('Visitor');
        // Let any refresh settle before asserting nothing went out.
        await new Promise(r => setTimeout(r, 0));
        expect(getBalance).not.toHaveBeenCalled();
        expect(getTransactions).not.toHaveBeenCalled();
        expect(screen.queryByText('Failed to load balance')).not.toBeInTheDocument();
        expect(screen.queryByTestId('credit-card-unread')).not.toBeInTheDocument();
    });

    // The balance's failure is said once, where the balance is: the credit card's "couldn't be read just now" with Try again
    // (owed web walk, 25 Dec 2026: the pink "Failed to load balance" below said the same thing again).
    it('clears the error once the viewer turns out to be a guest', async () => {
        // App starts out assuming a member and learns guest status after its membership check.
        const { rerender } = render(<LedgerPage identity={identity} />);
        expect(await screen.findByTestId('credit-card-unread')).toBeInTheDocument();

        rerender(<LedgerPage identity={identity} isMember={false} />);

        await waitFor(() => expect(screen.queryByTestId('credit-card-unread')).not.toBeInTheDocument());
    });

    it('still tells a member when their balance failed to load, once, and draws no 0 for it', async () => {
        render(<LedgerPage identity={identity} isMember={true} />);

        expect(await screen.findByTestId('credit-card-unread')).toHaveTextContent('Your credit line couldn’t be read just now.');
        expect(screen.queryByText('Failed to load balance')).not.toBeInTheDocument();
        expect(screen.getByTestId('ledger-balance').textContent).toBe('—');
        expect(getBalance).toHaveBeenCalledWith('viewer-pubkey');
    });
});

describe('LedgerPage at 320px with 1.3x text', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getBalance).mockResolvedValue({ balance_c: 0, floor_c: 0, commonsBalance_c: 0, callsign: 'Visitor', tier: { name: 'Newcomer' } } as any);
    });

    const openLevels = async () => fireEvent.click(await screen.findByRole('button', { name: /Levels/ }));

    it('lets a long level name wrap inside its card and its row, with "You are here" on its own line', async () => {
        render(<LedgerPage identity={identity} isMember={true} />);
        await openLevels();

        // Once the standing is read: before it, no level is claimed (re-walk of 26 Dec 2026).
        await screen.findByTestId('ledger-level-badge');
        // The widest level name (Greek "Νεοεισερχόμενος") at 320 px with 1.3x text wraps, never running past the card.
        expect(screen.getByTestId('ledger-level-name')).toHaveClass('[overflow-wrap:anywhere]');
        // It is the card's own child, with the card's width to itself: no longer a column beside the badge (MW5).
        expect(screen.getByTestId('ledger-level-name').parentElement).toBe(screen.getByTestId('ledger-trust-card'));
        const here = screen.getByTestId('level-here');
        expect(here).toHaveTextContent('You are here');
        expect(here).toHaveClass('block');
        expect(here.parentElement).toHaveClass('min-w-0', '[overflow-wrap:anywhere]');
    });

    it('lets each "what builds your trust points" row wrap on a small phone', async () => {
        render(<LedgerPage identity={identity} isMember={true} />);
        await openLevels();

        const box = await screen.findByTestId('ledger-trust-builders');
        const rows = Array.from(box.children).filter(el => el.tagName === 'DIV');
        expect(rows).toHaveLength(3);
        for (const row of rows) expect(row).toHaveClass('flex', 'flex-wrap');
    });

    // PR #2020 fix round 2: side by side, the Wallet's Credit line and Commons Pool pushed Commons Pool past the right
    // edge (343 px in a 320 px window). Each tile now asks 9rem, so the pair stacks on a small phone with large text, and
    // can shrink below its words' width; a long number wraps rather than spilling out. Same tiles in preview.
    for (const preview of [false, true]) {
        it(`lets the Wallet's Credit line and Commons tiles stack rather than run off the edge${preview ? ' (preview)' : ''}`, async () => {
            render(<LedgerPage identity={identity} isMember={true} preview={preview} />);
            fireEvent.click(await screen.findByRole('button', { name: /Wallet/ }));

            const row = screen.getByTestId('ledger-wallet-tiles');
            expect(row).toHaveClass('flex', 'flex-wrap');
            expect(row.children).toHaveLength(2);
            expect(row.children[0]).toHaveTextContent('Credit line');
            expect(row.children[1]).toHaveTextContent('The Commons');
            for (const tile of Array.from(row.children)) {
                expect(tile).toHaveClass('flex-1', 'basis-[9rem]', 'min-w-0', 'p-4', 'sm:p-5');
                expect(tile).not.toHaveClass('p-5');
                expect(tile.children[1]).toHaveClass('flex-wrap', '[overflow-wrap:anywhere]');
            }
        });
    }
});

// #1838: levels are merit badges. They gate nothing, so a level not reached yet is something to grow into: no lock, no
// "Locked", and not faded or greyed as if it were out of bounds.
describe('levels a member has not reached yet', () => {
    const LOCK = /🔒|lock/i;
    // The greys the shelf and the badge used for "can't": #9ca3af, #d1d5db, #f9fafb.
    const GREYS = ['rgb(156, 163, 175)', 'rgb(209, 213, 219)', 'rgb(249, 250, 251)'];

    function greyed(root: HTMLElement): string[] {
        return [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))].flatMap(el => {
            const s = el.style;
            const faded = s.opacity !== '' && Number(s.opacity) < 1 ? [`opacity ${s.opacity}: ${el.textContent}`] : [];
            return [...faded, ...[s.color, s.backgroundColor].filter(c => GREYS.includes(c)).map(c => `${c}: ${el.textContent}`)];
        });
    }

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getBalance).mockResolvedValue({ balance_c: 0, floor_c: 0, commonsBalance_c: 0, callsign: 'Visitor', tier: { name: 'Newcomer' } } as any);
    });

    async function levels() {
        render(<LedgerPage identity={identity} isMember={true} />);
        fireEvent.click(await screen.findByRole('button', { name: /Levels/ }));
        await screen.findByTestId('level-here');
        return screen.getByTestId('levels-list');
    }

    it('shows all four levels without a lock, faded or grey', async () => {
        const list = await levels();
        expect(within(list).getAllByRole('listitem')).toHaveLength(4);
        expect(list.textContent).not.toMatch(LOCK);
        expect(greyed(list)).toEqual([]);
        expect(screen.getByTestId('ledger-trust-card').textContent).not.toMatch(LOCK);
        expect(greyed(screen.getByTestId('ledger-trust-card'))).toEqual([]);
    });

    it('says where each one starts, marks only the member\'s own, and says what it takes to reach the next', async () => {
        const list = await levels();
        const rows = within(list).getAllByRole('listitem');
        const want = ['Where everyone starts.', 'From 200 trust points.', 'From 600.', 'From 1,400.'];
        rows.forEach((row, i) => {
            expect(row).toHaveTextContent(want[i]);
            expect(within(row).queryByTestId('level-here') !== null).toBe(i === 0);
        });
        expect(screen.getByTestId('ledger-level-line')).toHaveTextContent('Level 1 of 4');
        expect(screen.getByTestId('ledger-trust-to-go')).toHaveTextContent('200 more to 🏠 Resident');
        expect(screen.getByTestId('ledger-to-reach')).toHaveTextContent('counts up to 500 Beans.');
    });
});

describe('a line of Beans from someone the member has blocked', () => {
    const BO = 'b'.repeat(64);
    const CY = 'c'.repeat(64);
    const line = (id: string, from: string, to: string, memo: string) =>
        ({ id, from, to, amount_c: 300, fee_c: 0, memo, timestamp: '2026-10-01T10:00:00.000Z' });

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getBalance).mockResolvedValue({ balance_c: 500, floor_c: 0, commonsBalance_c: 0, callsign: 'Visitor', tier: { name: 'Newcomer' } } as any);
        vi.mocked(getBlockedUsers).mockReturnValue([BO]);
    });

    async function wallet() {
        render(<LedgerPage identity={identity} isMember={true} />);
        await waitFor(() => expect(getTransactions).toHaveBeenCalled());
        fireEvent.click(await screen.findByRole('button', { name: /Wallet/ }));
    }

    it('shows the neutral line in place of the note that came with the Beans', async () => {
        vi.mocked(getTransactions).mockResolvedValue([line('t1', BO, identity.publicKey, 'meet me behind the shed')] as any);
        await wallet();
        expect(await screen.findByText('Beans from a member you blocked')).toHaveClass('italic');
        expect(screen.queryByText(/behind the shed/)).not.toBeInTheDocument();
    });

    it('and as the community sends it, for a note it kept from them', async () => {
        vi.mocked(getBlockedUsers).mockReturnValue([]);
        vi.mocked(getTransactions).mockResolvedValue([line('t1', BO, identity.publicKey, 'Beans from a member you blocked')] as any);
        await wallet();
        expect(await screen.findByText('Beans from a member you blocked')).toHaveClass('italic');
    });

    it("shows anyone else's note, and the member's own to someone blocked", async () => {
        vi.mocked(getTransactions).mockResolvedValue([
            line('t1', CY, identity.publicKey, 'thanks for the eggs'),
            line('t2', identity.publicKey, BO, 'for the bread'),
        ] as any);
        await wallet();
        expect(await screen.findByText('thanks for the eggs')).toBeInTheDocument();
        expect(screen.getByText('for the bread')).toBeInTheDocument();
        expect(screen.queryByText('Beans from a member you blocked')).not.toBeInTheDocument();
    });
});

describe('the Send picker when the node is too busy to send the members list', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getBalance).mockResolvedValue({ balance_c: 500, earnedCredit_c: 200, floor_c: 0, commonsBalance_c: 0, callsign: 'Visitor', tier: { name: 'Newcomer' } } as any);
        vi.mocked(getBlockedUsers).mockReturnValue([]);
    });

    it('keeps the members it had when a refresh is answered "busy" (503), not an empty list', async () => {
        vi.mocked(getMembers).mockResolvedValueOnce([{ publicKey: 'd'.repeat(64), callsign: 'Dana' }] as any);
        render(<LedgerPage identity={identity} isMember={true} />);
        await waitFor(() => expect(getMembers).toHaveBeenCalledTimes(1));
        fireEvent.click(await screen.findByRole('button', { name: /Wallet/ }));
        fireEvent.click(await screen.findByRole('button', { name: /Send Beans/ }));
        fireEvent.click(screen.getByRole('button', { name: /Select recipient/ }));
        expect(await screen.findByText('Dana')).toBeInTheDocument();

        // The next refresh, past its 2 s coalescing window: the members list refused as the api module throws a 503 from
        // the heavy-read cap (apps/server/src/heavy-reads.ts).
        vi.mocked(getMembers).mockRejectedValueOnce(Object.assign(new Error('This community is busy right now.'), { status: 503, code: 'heavy_read_busy' }));
        const sync = vi.mocked(onSyncActivity).mock.calls.at(-1)![0] as () => Promise<void> | undefined;
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            vi.setSystemTime(Date.now() + 5000);
            await act(async () => { await sync(); });
        } finally {
            vi.useRealTimers();
        }
        expect(getMembers).toHaveBeenCalledTimes(2);
        expect(screen.getByText('Dana')).toBeInTheDocument();
        expect(screen.queryByText('No members found')).not.toBeInTheDocument();
    });
});

describe('the Ledger with members on demand (review of #1861, N1)', () => {
    const DANA = 'd'.repeat(64);
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getBalance).mockResolvedValue({ balance_c: 500, earnedCredit_c: 200, floor_c: 0, commonsBalance_c: 0, callsign: 'Visitor', tier: { name: 'Newcomer' } } as any);
        vi.mocked(getBlockedUsers).mockReturnValue([]);
    });
    afterEach(() => { info.value = { profile: 'local', features: {} }; });

    const openPicker = async () => {
        fireEvent.click(await screen.findByRole('button', { name: /Wallet/ }));
        fireEvent.click(await screen.findByRole('button', { name: /Send Beans/ }));
        fireEvent.click(screen.getByRole('button', { name: /Select recipient/ }));
    };
    const syncPast2s = async () => {
        const sync = vi.mocked(onSyncActivity).mock.calls.at(-1)![0] as () => Promise<void> | undefined;
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            vi.setSystemTime(Date.now() + 5000);
            await act(async () => { await sync(); });
        } finally {
            vi.useRealTimers();
        }
    };

    it('global: no whole-directory read at open or on refresh; the Send picker asks the node by name', async () => {
        // Beans live for this reader (BeanID's verified member), so the refreshes below read their balance: App renders
        // this page without `preview` only so (a node whose Beans are a preview for the reader is the describe below).
        info.value = { profile: 'global', features: { membersOnDemand: true, beans: false } };
        reader.value = { membersOnDemand: true, beans: true };
        vi.mocked(getMemberCards).mockResolvedValue([{ publicKey: DANA, callsign: 'Dana', joinedAt: '2026-01-01' }]);
        render(<LedgerPage identity={identity} isMember={true} />);
        await waitFor(() => expect(getBalance).toHaveBeenCalled());
        await waitFor(() => expect(communityInfoOnce).toHaveBeenCalled());
        await openPicker();
        expect(await screen.findByTestId('ledger-picker-note')).toHaveTextContent('Type at least 2 letters of a name.');
        fireEvent.change(screen.getByPlaceholderText('Search members...'), { target: { value: 'da' } });
        fireEvent.click(await screen.findByRole('button', { name: /Dana/ }));
        expect(vi.mocked(getMemberCards).mock.calls.map(c => c[0])).toEqual(['/api/members?q=da&limit=20']);
        expect(screen.getByRole('button', { name: /Dana/ })).toBeInTheDocument();
        await syncPast2s();
        expect(getBalance).toHaveBeenCalledTimes(2);
        expect(getMembers).not.toHaveBeenCalled();
    });

    it('global: a search that fails says so, never "nobody"', async () => {
        info.value = { profile: 'global', features: { membersOnDemand: true } };
        vi.mocked(getMemberCards).mockRejectedValue(new TypeError('Failed to fetch'));
        render(<LedgerPage identity={identity} isMember={true} />);
        await openPicker();
        fireEvent.change(screen.getByPlaceholderText('Search members...'), { target: { value: 'da' } });
        await waitFor(() => expect(screen.getByTestId('ledger-picker-note')).toHaveTextContent("Couldn't search just now."));
        expect(screen.queryByText(/Nobody here/)).toBeNull();
        expect(screen.queryByText('No members found')).toBeNull();
        expect(getMembers).not.toHaveBeenCalled();
    });

    // The confirmation review of #1861's fix round, F2 (LG7): the node's answer can hold the member themself.
    it('global: the search never offers the member themself', async () => {
        info.value = { profile: 'global', features: { membersOnDemand: true } };
        vi.mocked(getMemberCards).mockResolvedValue([
            { publicKey: identity.publicKey, callsign: 'Dalia-me', joinedAt: '2026-01-01' },
            { publicKey: DANA, callsign: 'Dana', joinedAt: '2026-01-01' },
        ]);
        render(<LedgerPage identity={identity} isMember={true} />);
        await openPicker();
        fireEvent.change(screen.getByPlaceholderText('Search members...'), { target: { value: 'da' } });
        expect(await screen.findByRole('button', { name: /Dana/ })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Dalia-me/ })).toBeNull();
    });

    it('local: the directory is read as before, once at open and on each refresh, and no small form is asked', async () => {
        vi.mocked(getMembers).mockResolvedValue([{ publicKey: DANA, callsign: 'Dana' }] as any);
        render(<LedgerPage identity={identity} isMember={true} />);
        await waitFor(() => expect(getMembers).toHaveBeenCalledTimes(1));
        await openPicker();
        expect(await screen.findByText('Dana')).toBeInTheDocument();
        // F2 (LG6): typing in a local node's picker filters the list it has; it never searches the node.
        fireEvent.change(screen.getByPlaceholderText('Search members...'), { target: { value: 'da' } });
        await new Promise(r => setTimeout(r, 600));
        expect(screen.getByText('Dana')).toBeInTheDocument();
        await syncPast2s();
        expect(getMembers).toHaveBeenCalledTimes(2);
        expect(getMemberCards).not.toHaveBeenCalled();
    });

    // F2 (LG9): a guest on a local node never reads the directory, as before the switch.
    it('local: a guest reads no directory, at open or once the node has said it reads whole', async () => {
        render(<LedgerPage identity={identity} isMember={false} />);
        await waitFor(() => expect(communityInfoOnce).toHaveBeenCalled());
        await act(async () => { await new Promise(r => setTimeout(r, 50)); });
        expect(getMembers).not.toHaveBeenCalled();
        expect(getMemberCards).not.toHaveBeenCalled();
    });
});

describe('the Ledger in preview (a node that previews Beans): Example Valley, and nothing asked of the node', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        info.value = { profile: 'global', features: { beans: false, showcase: true } };
        vi.mocked(getBalance).mockResolvedValue({ balance_c: 432100, earnedCredit_c: 900, floor_c: -5000, commonsBalance_c: 700, callsign: 'Visitor', tier: { name: 'Newcomer' } } as any);
        vi.mocked(getTransactions).mockResolvedValue([{ id: 'own-tx', from: 'someone', to: 'viewer-pubkey', amount_c: 7700, memo: 'My own line', timestamp: '2026-10-15T00:00:00.000Z' }]);
    });
    afterEach(() => { info.value = { profile: 'local', features: {} }; });

    it("reads no balance, transactions or members, polls nothing and takes up no socket nudge; the reader's own name never shows", async () => {
        render(<LedgerPage identity={identity} isMember={true} preview />);
        expect(screen.getByTestId('ledger-balance')).toHaveTextContent('+85');
        fireEvent.click(screen.getByRole('button', { name: /Wallet/ }));
        expect(screen.getByText('A loaf of bread')).toBeInTheDocument();
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(getBalance).not.toHaveBeenCalled();
        expect(getTransactions).not.toHaveBeenCalled();
        expect(getMembers).not.toHaveBeenCalled();
        expect(getMemberCards).not.toHaveBeenCalled();
        expect(onSyncActivity).not.toHaveBeenCalled();
        expect(screen.queryByText('Visitor')).toBeNull();
        expect(screen.queryByText(/Failed to load/)).toBeNull();
    });

    it("turns live (BeanID's flip): the sample goes at once, and the member's own balance and rows are read and shown", async () => {
        reader.value = { beans: true };
        const { rerender } = render(<LedgerPage identity={identity} isMember={true} preview />);
        expect(screen.getByTestId('ledger-balance')).toHaveTextContent('+85');
        rerender(<LedgerPage identity={identity} isMember={true} />);
        // Before the member's own land: never Example Valley's 85 Beans or name as theirs.
        expect(screen.queryByTestId('ledger-balance')?.textContent ?? '').not.toContain('85');
        expect(screen.queryByText('an example member')).toBeNull();
        await waitFor(() => expect(screen.getByTestId('ledger-balance')).toHaveTextContent('+4,321'));
        expect(getBalance).toHaveBeenCalledWith('viewer-pubkey');
        fireEvent.click(screen.getByRole('button', { name: /Wallet/ }));
        expect(screen.getByText('My own line')).toBeInTheDocument();
        expect(screen.queryByText('A loaf of bread')).toBeNull();
        expect(screen.queryByTestId('local-community-strip')).toBeNull();
    });

    it("turns to preview while the member's own are on screen: Example Valley's at once, never the member's own under the marker", async () => {
        reader.value = { beans: true };
        const { rerender } = render(<LedgerPage identity={identity} isMember={true} />);
        await waitFor(() => expect(screen.getByTestId('ledger-balance')).toHaveTextContent('+4,321'));
        rerender(<LedgerPage identity={identity} isMember={true} preview />);
        expect(screen.getByTestId('ledger-balance')).toHaveTextContent('+85');
        fireEvent.click(screen.getByRole('button', { name: /Wallet/ }));
        expect(screen.queryByText('My own line')).toBeNull();
        expect(screen.getByText('A loaf of bread')).toBeInTheDocument();
    });

    it('saves saw_ledger preference once when member visits preview ledger, and not for guests or local ledger', async () => {
        // Guest visiting preview: no saw_ledger save
        vi.mocked(saveHomePreferences).mockClear();
        const { rerender } = render(<LedgerPage identity={identity} isMember={false} preview />);
        expect(saveHomePreferences).not.toHaveBeenCalled();

        // Local ledger for member: no saw_ledger save
        vi.mocked(saveHomePreferences).mockClear();
        await act(async () => {
            rerender(<LedgerPage identity={identity} isMember={true} preview={false} />);
        });
        expect(saveHomePreferences).not.toHaveBeenCalled();

        // Member visiting preview: saved exactly once
        vi.mocked(saveHomePreferences).mockClear();
        await act(async () => {
            rerender(<LedgerPage identity={identity} isMember={true} preview />);
        });
        expect(saveHomePreferences).toHaveBeenCalledTimes(1);
        expect(saveHomePreferences).toHaveBeenCalledWith('viewer-pubkey', { saw_ledger: true });

        // Rerender does not write again
        await act(async () => {
            rerender(<LedgerPage identity={identity} isMember={true} preview />);
        });
        expect(saveHomePreferences).toHaveBeenCalledTimes(1);
    });
});

// PR #2020 fix round 1: the Wallet's Community Circulation box. Its figure is core's monthlyCirculation (the ledger's own
// brackets), its colours are the chip roles (no raw hex, so it reads as a card in dark), and at or under the 200 Beans
// fee-free line it says so in words instead of "−0.000 /mo" and "≈ 0.00% /mo".
describe('the Wallet\'s Community Circulation box', () => {
    /** The Wallet for a balance of `balance_c` whole hundredths, the figure written as every figure is (formatHundredths). */
    const walletWith = async (balance_c: number) => {
        vi.mocked(getBalance).mockResolvedValue({ balance_c, floor_c: 0, commonsBalance_c: 0, callsign: 'Visitor', tier: { name: 'Newcomer' } } as any);
        render(<LedgerPage identity={identity} isMember={true} />);
        await waitFor(() => expect(screen.getByTestId('ledger-balance')).toHaveTextContent(`+${formatHundredths(balance_c)}`));
        fireEvent.click(screen.getByRole('button', { name: /Wallet/ }));
        return screen.getByTestId('ledger-circulation');
    };

    beforeEach(() => { vi.clearAllMocks(); });

    for (const balance_c of [8500, 20000]) {
        it(`at ${balance_c / 100} Beans says in words that nothing goes to the Commons, with no amount or rate`, async () => {
            const box = await walletWith(balance_c);
            expect(box).toHaveTextContent('None. You hold 200 Beans or less.');
            expect(within(box).queryByTestId('ledger-circulation-fee')).toBeNull();
            expect(box.textContent).not.toMatch(/0\.00|%/);
        });
    }

    it('over 200 Beans shows the month\'s amount to 2 decimals', async () => {
        // 750: 300 at 1 % + 250 at 1.5 % = 6.75 a month.
        const box = await walletWith(75000);
        expect(within(box).getByTestId('ledger-circulation-fee')).toHaveTextContent('6.75 Beans a month, to the Commons');
        expect(box.textContent).not.toMatch(/None\.|bigger share/);
    });

    it('is drawn from the colour library: ok chip roles, warn above 1000, no inline colour', async () => {
        const box = await walletWith(75000);
        expect(box).toHaveClass('bg-bp-chip-ok-tint', 'text-bp-chip-ok-ink');
        expect([box, ...Array.from(box.querySelectorAll<HTMLElement>('*'))].map(el => el.getAttribute('style')).filter(Boolean)).toEqual([]);
    });

    it('turns to the warn roles above 1000 Beans', async () => {
        const box = await walletWith(150000);
        expect(box).toHaveClass('bg-bp-chip-warn-tint', 'text-bp-chip-warn-ink');
        expect(within(box).getByTestId('ledger-circulation-fee')).toHaveTextContent('20.50 Beans a month, to the Commons');
        expect(box).toHaveTextContent('You hold more than 1,000 Beans. The monthly fee takes a bigger share here.');
    });
});

// The audit (scratch/global-previews-audit/REPORT.md, "#2020 against the rest" 1, 3, 5): inviting is off on a node that
// previews Beans, so its Levels never promise it; Beans is the currency on both, so local's send is "Send Beans".
describe('the Levels words: true on global, and Send Beans on both', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getBalance).mockResolvedValue({ balance_c: 2000, earnedCredit_c: 900, floor_c: -5000, commonsBalance_c: 0, callsign: 'Visitor', tier: { name: 'Newcomer' } } as any);
    });
    afterEach(() => { info.value = { profile: 'local', features: {} }; });

    const openLevels = async () => {
        fireEvent.click(await screen.findByRole('button', { name: /Levels/ }));
        await screen.findByTestId('levels-list');
    };
    // A level and nothing else (design §2.7): no perk, no invite, no credit line, no Send, on any node.
    const NOT_ON_LEVELS = /Invite|credit line|Send|perk|Credits/i;

    for (const preview of [true, false]) {
        it(`${preview ? 'in preview' : 'local'}: Levels shows a level and nothing else, and says it gives no credit`, async () => {
            if (preview) info.value = { profile: 'global', features: { beans: false, showcase: true } };
            render(<LedgerPage identity={identity} isMember={true} preview={preview} />);
            await openLevels();
            const words = [screen.getByTestId('ledger-trust-card'), screen.getByTestId('levels-list'), screen.getByTestId('ledger-trust-builders')]
                .map(el => el.textContent).join(' ');
            expect(words).not.toMatch(NOT_ON_LEVELS);
            expect(screen.queryByTestId('ledger-invite-members')).toBeNull();
            expect(screen.queryByTestId('ledger-send')).toBeNull();
            expect(screen.getByTestId('ledger-trust-card')).toHaveTextContent('A level is recognition, not permission. It gives no credit.');
        });
    }

    it('local: the Wallet\'s send says Beans, not Credits', async () => {
        render(<LedgerPage identity={identity} isMember={true} />);
        await waitFor(() => expect(screen.getByTestId('ledger-send')).toHaveTextContent('Send Beans'));
        expect(document.body.textContent).not.toMatch(/Send Credits/);
    });

    it('the ⓘ on the level card opens the guide\'s page on levels', async () => {
        const onNavigate = vi.fn();
        render(<LedgerPage identity={identity} isMember={true} onNavigate={onNavigate} />);
        await openLevels();
        fireEvent.click(screen.getByRole('button', { name: 'How trust works' }));
        expect(onNavigate).toHaveBeenCalledWith('guide', 'trust-badges');
    });

    it("the example member's avatar keeps its width beside a long, wrapping name (no oval at 320)", async () => {
        render(<LedgerPage identity={identity} isMember={true} preview />);
        const avatar = screen.getByAltText('Identity').parentElement!;
        expect(avatar).toHaveClass('w-10', 'h-10', 'md:w-14', 'md:h-14', 'shrink-0', 'rounded-full');
        expect(avatar.nextElementSibling).toHaveClass('min-w-0');
    });
});

// Review of #2035, N2: before the node's info answers, App renders this page with no `preview` (Beans' mode is not
// known yet). Nothing of the member's is asked until the node has said Beans are not a preview, as on the phone, and
// the page draws a neutral wait, never a live 0.
describe('the Ledger before the node has said what Beans are here', () => {
    let answer: (v: Record<string, unknown>) => void = () => {};
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getBalance).mockResolvedValue({ balance_c: 432100, floor_c: -5000, commonsBalance_c: 700, callsign: 'Visitor', tier: { name: 'Newcomer' } } as any);
        // One answer for every caller, as the real communityInfoOnce gives: held back until the test sends it.
        const held = new Promise<Record<string, unknown>>((r) => { answer = r; });
        vi.mocked(communityInfoOnce).mockImplementation(() => held as any);
    });
    afterEach(() => {
        vi.mocked(communityInfoOnce).mockImplementation(async () => info.value as any);
        info.value = { profile: 'local', features: {} };
    });

    it('global: reads no balance or ledger while the info is on its way, draws no live 0, and none once it says preview', async () => {
        const { rerender } = render(<LedgerPage identity={identity} isMember={true} />);
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(getBalance).not.toHaveBeenCalled();
        expect(getTransactions).not.toHaveBeenCalled();
        expect(screen.getByRole('status')).toHaveTextContent('Loading your ledger…');
        expect(screen.queryByTestId('ledger-balance')).toBeNull();
        expect(screen.queryByText(/Pay the Commons/)).toBeNull();
        await act(async () => { answer({ profile: 'global', features: { beans: false, showcase: true } }); await new Promise(r => setTimeout(r, 20)); });
        // App now knows: Beans are a preview.
        rerender(<LedgerPage identity={identity} isMember={true} preview />);
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(screen.getByTestId('ledger-balance')).toHaveTextContent('+85');
        expect(getBalance).not.toHaveBeenCalled();
        expect(getTransactions).not.toHaveBeenCalled();
    });

    it('local: waits for the info, then reads the balance and ledger once, as before', async () => {
        render(<LedgerPage identity={identity} isMember={true} />);
        await act(async () => { await new Promise(r => setTimeout(r, 20)); });
        expect(getBalance).not.toHaveBeenCalled();
        await act(async () => { answer({ profile: 'local', features: {} }); });
        await waitFor(() => expect(screen.getByTestId('ledger-balance')).toHaveTextContent('+4,321'));
        expect(getBalance).toHaveBeenCalledTimes(1);
        expect(getTransactions).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('status')?.textContent ?? '').not.toContain('Loading your ledger');
    });

    it('caps the wait when the node never answers, offers Try again, and reads the ledger once retried', async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
            render(<LedgerPage identity={identity} isMember={true} />);
            expect(screen.getByRole('status')).toHaveTextContent('Loading your ledger…');
            expect(screen.queryByText(/Could not load your ledger/i)).toBeNull();
            expect(screen.queryByRole('button', { name: /Try again/i })).toBeNull();
            expect(getBalance).not.toHaveBeenCalled();

            // Advance past the 10 s cap while the info read is still hanging
            await act(async () => {
                await vi.advanceTimersByTimeAsync(10_000);
            });

            // Now it plainly says it could not load and offers Try again
            expect(screen.getByRole('alert')).toHaveTextContent('Could not load your ledger.');
            const retryButton = screen.getByRole('button', { name: /Try again/i });
            expect(retryButton).toBeInTheDocument();
            // Still never shows balance, ledger or preview
            expect(screen.queryByTestId('ledger-balance')).toBeNull();
            expect(getBalance).not.toHaveBeenCalled();

            // When "Try again" is pressed, it resets and waits again
            let secondAnswer: (info: Record<string, unknown>) => void = () => {};
            const secondHeld = new Promise<Record<string, unknown>>((r) => { secondAnswer = r; });
            vi.mocked(communityInfoOnce).mockImplementation(() => secondHeld as any);

            await act(async () => {
                fireEvent.click(retryButton);
            });

            // It shows loading again
            expect(screen.getByRole('status')).toHaveTextContent('Loading your ledger…');
            expect(screen.queryByRole('button', { name: /Try again/i })).toBeNull();

            // When the second read answers as local:
            await act(async () => {
                secondAnswer({ profile: 'local', features: {} });
            });
            await waitFor(() => expect(screen.getByTestId('ledger-balance')).toHaveTextContent('+4,321'));
            expect(getBalance).toHaveBeenCalledTimes(1);
            expect(screen.queryByRole('status')?.textContent ?? '').not.toContain('Loading your ledger');
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('Send Beans reads the amount in the member\'s language (#2202)', () => {
    const DANA = 'd'.repeat(64);
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getBalance).mockResolvedValue({ balance_c: 10000, earnedCredit_c: 200, floor_c: 0, commonsBalance_c: 0, callsign: 'Visitor', tier: { name: 'Newcomer' } } as any);
        vi.mocked(getBlockedUsers).mockReturnValue([]);
        vi.mocked(getMembers).mockResolvedValue([{ publicKey: DANA, callsign: 'Dana' }] as any);
        vi.mocked(sendTransfer).mockResolvedValue({} as any);
    });
    afterEach(() => setLanguage('en'));

    /** Opens Send Beans in `lang`, picks Dana and types `amount`; returns the "Dana gets" line, or null. */
    async function typeIn(lang: 'en' | 'fr', amount: string) {
        // The web app loads a language's number words with its catalogs (lib/language.ts); here, French's directly.
        if (lang === 'fr') addDateWords('fr', frDates);
        setLanguage(lang);
        render(<LedgerPage identity={identity} isMember={true} />);
        await waitFor(() => expect(getMembers).toHaveBeenCalled());
        fireEvent.click(await screen.findByRole('button', { name: /Wallet/ }));
        fireEvent.click(await screen.findByRole('button', { name: /Send Beans/ }));
        fireEvent.click(screen.getByRole('button', { name: /Select recipient/ }));
        fireEvent.click(await screen.findByText('Dana'));
        fireEvent.change(screen.getByPlaceholderText('Amount in Beans'), { target: { value: amount } });
        return screen.queryByText('Dana gets:')?.parentElement?.textContent ?? null;
    }
    // "Send {n} Beans" once an amount reads, "Send Beans" (beside the form's own open button) while none does.
    const confirm = async () => { await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: /^Send ([\d.,]+ )?Beans?$/ }).at(-1)!); }); };

    it('the amount box keeps what was typed: text with a decimal pad, not a number box that empties "12,5"', async () => {
        await typeIn('fr', '12,5');
        const box = screen.getByPlaceholderText('Amount in Beans') as HTMLInputElement;
        expect(box.type).toBe('text');
        expect(box.inputMode).toBe('decimal');
        expect(box.value).toBe('12,5');
    });

    it('fr "12,5": the confirmation reads 12,50 Beans and 12.5 Beans are sent, as whole hundredths (1250)', async () => {
        expect(await typeIn('fr', '12,5')).toContain('12,50 Beans');
        await confirm();
        expect(sendTransfer).toHaveBeenCalledWith('viewer-pubkey', DANA, 1250, '');
    });

    it('en "12.5" exactly as before: 12.50 Beans shown, 12.5 Beans sent as 1250 hundredths', async () => {
        expect(await typeIn('en', '12.5')).toContain('12.50 Beans');
        await confirm();
        expect(sendTransfer).toHaveBeenCalledWith('viewer-pubkey', DANA, 1250, '');
    });

    it('fr "1.000" could be a thousand or one: no confirmation line, nothing sent, and words that say why', async () => {
        expect(await typeIn('fr', '1.000')).toBeNull();
        await confirm();
        expect(sendTransfer).not.toHaveBeenCalled();
        expect(screen.getByText('Type the amount without thousands separators, like 1000,5.')).toBeInTheDocument();
    });

    it('en "1.234": a third decimal is refused in words (core parseHundredths, never rounded), and nothing is sent', async () => {
        await typeIn('en', '1.234');
        await confirm();
        expect(sendTransfer).not.toHaveBeenCalled();
        expect(screen.getByText('Type at most 2 decimals, like 12.5.')).toBeInTheDocument();
    });

    it('renders budget history modal without raw enum words or 64-hex keys', async () => {
        vi.mocked(getMyVouching).mockResolvedValueOnce({
            voucher: true,
            budget: { left: 55000, held: 10000, heldInvites: 1, vouched: 35000, peopleVouched: 4, level: 100000 },
            presets: [2500, 5000, 7500, 10000],
            vouchMax: 10000,
            budgetMax: 200000,
            vouchedBy: [],
            history: [
                {
                    kind: 'grant',
                    amount_c: 100000,
                    actor: 'owner-pk-'.padEnd(64, '0'),
                    actorCallsign: 'marty',
                    at: '2026-11-05T00:00:00.000Z',
                },
                {
                    kind: 'hold',
                    amount_c: -10000,
                    actor: 'me-pk-'.padEnd(64, '0'),
                    actorCallsign: 'ana',
                    at: '2026-11-05T01:00:00.000Z',
                    for: 'invite',
                },
                {
                    kind: 'return',
                    amount_c: 10000,
                    actor: 'node',
                    actorCallsign: null,
                    at: '2026-11-05T02:00:00.000Z',
                    for: 'invite',
                    why: 'expired',
                },
                {
                    kind: 'top_up',
                    amount_c: 50000,
                    actor: 'admin-pk-'.padEnd(64, '0'),
                    actorCallsign: 'damo',
                    at: '2026-11-05T03:00:00.000Z',
                },
            ],
        });

        render(<LedgerPage identity={identity} />);
        const budgetBtn = await screen.findByTestId('ledger-budget-row');
        fireEvent.click(budgetBtn);

        const modal = await screen.findByRole('dialog');
        const modalText = modal.textContent || '';
        expect(modalText).toContain('marty');
        expect(modalText).toContain('damo');
        expect(modalText).not.toMatch(/\b(hold|return|top_up|grant|expired|stopped|not_landed)\b/);
        expect(modalText).not.toMatch(/[0-9a-f]{64}/);
        expect(modalText).not.toMatch(/actor:\s*/i);
    });
});
