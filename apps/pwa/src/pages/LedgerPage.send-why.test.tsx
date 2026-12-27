/**
 * Send Beans on the web Ledger says why nothing went at its button (the walk of 28 Dec: at the page's foot, a press seemed to do
 * nothing). Each check names what the member sees.
 */
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { LedgerPage } from './LedgerPage';
import type { BeanPoolIdentity } from '../lib/identity';
import { getBalance, getMembers, getTransactions, sendTransfer } from '../lib/api';
import { getBlockedUsers } from '../lib/blocklist';
import { forgetRecentLookups } from '../lib/members-on-demand';

beforeEach(() => forgetRecentLookups());

vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../components/CommonsInfoModal', () => ({ CommonsInfoModal: () => null }));
vi.mock('../lib/blocklist', () => ({ getBlockedUsers: vi.fn(() => []), onBlocklistUpdated: vi.fn(() => () => {}) }));
vi.mock('../lib/avatar', async (orig) => ({ ...(await orig<typeof import('../lib/avatar')>()), resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../lib/api', () => ({
    getBalance: vi.fn(),
    getTransactions: vi.fn(async () => []),
    getMembers: vi.fn(async () => []),
    getMemberCards: vi.fn(async () => []),
    getTreasury: vi.fn(),
    sendTransfer: vi.fn(),
    saveHomePreferences: vi.fn(async () => ({ success: true })),
    getCommunityMe: vi.fn(async () => ({ features: null })),
    getMyVouching: vi.fn(async () => null),
    // The node offers part of the credit line to give (GET /api/credit/gift): the tab shows beside Beans for a member.
    request: vi.fn(async (_m: string, path: string) => (path === '/api/credit/gift' ? { offered: true, max: 10000, room: 10000, canGive: 10000, why: null } : {})),
}));
vi.mock('../lib/identity', async (orig) => ({
    ...(await orig<typeof import('../lib/identity')>()),
    loadIdentity: vi.fn(async () => ({ publicKey: 'viewer-pubkey', privateKey: 'viewer-private-key', callsign: 'Ada', createdAt: '2026-09-17T00:00:00.000Z' })),
}));
import { resetReaderFeaturesOnce } from '../lib/features';
beforeEach(() => { resetReaderFeaturesOnce(); });
vi.mock('../lib/visitor-lobby-gate', () => ({
    communityInfoOnce: vi.fn(async () => ({ profile: 'local', features: {} })),
    resetCommunityInfoOnce: vi.fn(),
}));

const identity: BeanPoolIdentity = { publicKey: 'viewer-pubkey', privateKey: 'viewer-private-key', callsign: 'Ada', createdAt: '2026-09-17T00:00:00.000Z' };
const DANA = 'd'.repeat(64);
const scrolled = vi.fn();

describe('Send Beans says why at its button (the walk of 28 Dec)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getBlockedUsers).mockReturnValue([]);
        vi.mocked(getMembers).mockResolvedValue([{ publicKey: DANA, callsign: 'Dana' }] as any);
        vi.mocked(sendTransfer).mockResolvedValue({ success: true } as any);
        // 0.25 Beans held, one completed trade: the walk's own member.
        vi.mocked(getBalance).mockResolvedValue({ balance_c: 25, earnedCredit_c: 300, floor_c: -20000, commonsBalance_c: 0, callsign: 'Ada', tier: { name: 'Newcomer' } } as any);
        scrolled.mockReset();
        Element.prototype.scrollIntoView = scrolled;
    });
    const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
    const button = () => screen.getByTestId('send-confirm') as HTMLButtonElement;
    const type = (value: string) => fireEvent.change(screen.getByPlaceholderText('Amount in Beans'), { target: { value } });
    const press = () => act(async () => { fireEvent.click(button()); });
    /** Send open, Dana chosen. */
    const open = async () => {
        render(<LedgerPage identity={identity} isMember={true} />);
        await waitFor(() => expect(getBalance).toHaveBeenCalled());
        await settle();
        fireEvent.click(screen.getByTestId('ledger-send'));
        fireEvent.click(screen.getByRole('button', { name: /Select recipient/ }));
        fireEvent.click(await screen.findByText('Dana'));
    };
    /** Under the button, in the form: not at the page's foot. */
    const atTheButton = (el: HTMLElement) => expect(button().parentElement!.contains(el)).toBe(true);

    it('more than is held: the reason is under the button before any press, and the button waits', async () => {
        await open();
        type('1');
        const why = screen.getByTestId('send-why');
        expect(why).toHaveTextContent('You can only send Beans you hold — your balance is 0.25 Beans.');
        atTheButton(why);
        expect(button()).toBeDisabled();
        await press();
        expect(sendTransfer).not.toHaveBeenCalled();
    });

    it('what is held, and less, sends: no reason, the button live', async () => {
        await open();
        type('0.25');
        expect(screen.queryByTestId('send-why')).toBeNull();
        expect(button()).toBeEnabled();
        await press();
        expect(sendTransfer).toHaveBeenCalledWith('viewer-pubkey', DANA, 25, '');
    });

    const REFUSED: Array<[string, string, () => void]> = [
        ['an amount of 0', '0', () => {}],
        ['a third decimal', '0.001', () => {}],
        ['the node\'s refusal', '0.25', () => vi.mocked(sendTransfer).mockRejectedValue(Object.assign(new Error('That member is not taking Beans.'), { status: 409 }))],
    ];
    it.each(REFUSED)('%s comes back at the button, focused and scrolled to; a new amount clears it', async (_, value, arrange) => {
        arrange();
        await open();
        type(value);
        await press();
        const said = await screen.findByTestId('send-error');
        expect(said.textContent).not.toBe('');
        atTheButton(said);
        await waitFor(() => expect(document.activeElement).toBe(said));
        expect(scrolled).toHaveBeenCalled();
        // Said once, at the button: not at the page's foot as well.
        expect(screen.getAllByText(said.textContent!)).toHaveLength(1);
        type('0.2');
        expect(screen.queryByTestId('send-error')).toBeNull();
    });

    it('a lost answer: the held lines are brought into view and focused', async () => {
        vi.mocked(sendTransfer).mockRejectedValue(new TypeError('Failed to fetch'));
        await open();
        type('0.25');
        // The Ledger can't be read either, so the Send stays held.
        vi.mocked(getTransactions).mockRejectedValue(new TypeError('Failed to fetch'));
        await press();
        const held = await screen.findByTestId('send-held');
        await waitFor(() => expect(document.activeElement).toBe(held.parentElement));
        expect(scrolled).toHaveBeenCalled();
    });
});
