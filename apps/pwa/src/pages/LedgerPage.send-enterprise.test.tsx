/**
 * The Ledger's half of "Send Beans" on an enterprise's page, web (stall slice 3; DESIGN-stall-consignment-fable.md §6; Marty,
 * 26 Nov 2026, question 3). App hands Send the enterprise's key (`sendStart.enterprise`, App state, never the address); the form
 * names it, with its logo, from the node's own read of that enterprise by key (core enterpriseSendRecipient), never its key on
 * screen. The same amount box, the same locked words, the same send, the node's answer; no Credit line tab beside it (the node
 * refuses a credit line to an enterprise). Each check names the change that turns it red.
 */
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { LedgerPage, type LedgerSendStart } from './LedgerPage';
import type { BeanPoolIdentity } from '../lib/identity';
import { getBalance, getMembers, getMemberCards, getTreasury, sendTransfer } from '../lib/api';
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
const STALL = 'c'.repeat(64);
const DANA = 'd'.repeat(64);
const LOGO = '/api/members/stall/avatar';
// The node's read of an enterprise open for trade (GET /api/treasury/:t): what core enterpriseTakesSend reads, by those names.
const STALL_READ = { publicKey: STALL, name: 'Riverside stall', avatar: LOGO, status: 'active', paused: false, lifecycle: 'ongoing', goalAmount_c: null };
const ASK: LedgerSendStart = { to: STALL, note: '', enterprise: true };
const FIGURES = {
    'can send': { balance_c: 12000, earnedCredit_c: 300 },
    'first trade required': { balance_c: 12000, earnedCredit_c: 0 },
    'positive balance required': { balance_c: 0, earnedCredit_c: 300 },
} as const;

describe('Send opened by an enterprise\'s page (stall slice 3)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getBlockedUsers).mockReturnValue([]);
        vi.mocked(getMembers).mockResolvedValue([{ publicKey: DANA, callsign: 'Dana' }] as any);
        vi.mocked(getMemberCards).mockResolvedValue([] as any);
        vi.mocked(getTreasury).mockResolvedValue(STALL_READ);
        vi.mocked(sendTransfer).mockResolvedValue({ success: true } as any);
    });
    const balance = (reader: keyof typeof FIGURES) => vi.mocked(getBalance).mockResolvedValue({ ...FIGURES[reader], floor_c: -20000, commonsBalance_c: 0, callsign: 'Ada', tier: { name: 'Newcomer' } } as any);
    const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
    const open = async (start: LedgerSendStart | null = ASK) => {
        const taken = vi.fn();
        render(<LedgerPage identity={identity} isMember={true} sendStart={start} onSendStartTaken={taken} />);
        await waitFor(() => expect(getBalance).toHaveBeenCalled());
        await settle();
        return taken;
    };
    const amount = () => screen.queryByPlaceholderText('Amount in Beans') as HTMLInputElement | null;
    const formOpen = () => screen.queryByRole('button', { name: '✕ Cancel' }) !== null;

    it('opens the Beans form on the enterprise, named and with its logo as the node reads it, never its key', async () => {
        balance('can send');
        await open();
        // Red if the Ledger names the enterprise from anything but the node's read of it by key, or the directory (which never lists one).
        expect(getTreasury).toHaveBeenCalledWith(STALL);
        expect(formOpen()).toBe(true);
        expect(screen.getByRole('button', { name: /Riverside stall/ })).toBeInTheDocument();
        expect(screen.getByTestId('send-recipient-logo')).toHaveAttribute('src', LOGO);
        // Red if the enterprise's key shows anywhere on screen.
        expect(document.body.textContent).not.toContain(STALL.slice(0, 10));
        // The same amount box as any send, empty.
        expect(amount()?.value).toBe('');
    });

    it('no Credit line tab beside it, though the node offers one for a member (Beans held only; the node refuses a credit line to an enterprise)', async () => {
        balance('can send');
        await open();
        expect(formOpen()).toBe(true);
        // Red if the Credit line tab shows with an enterprise chosen: a tap that always fails (409 enterprise).
        expect(screen.queryByTestId('send-kind-tabs')).toBeNull();
        // The picker still changes the recipient, and a member brings the tab back as before.
        fireEvent.click(screen.getByRole('button', { name: /Riverside stall/ }));
        fireEvent.click(await screen.findByText('Dana'));
        expect(screen.getByTestId('send-kind-tabs')).toBeInTheDocument();
        expect(screen.queryByTestId('send-recipient-logo')).toBeNull();
    });

    it('sends what the form shows, through the ordinary send; the form closes on the node\'s yes', async () => {
        balance('can send');
        await open();
        fireEvent.change(amount()!, { target: { value: '8' } });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Confirm Transfer' })); });
        // Red if the send to an enterprise goes anywhere but the member's own send (POST /api/ledger/transfer), or changes the figure.
        expect(sendTransfer).toHaveBeenCalledWith('viewer-pubkey', STALL, 800, '');
        await settle();
        expect(formOpen()).toBe(false);
    });

    it('a refusal from the node is shown in its words and the form stays open on the enterprise', async () => {
        balance('can send');
        vi.mocked(sendTransfer).mockRejectedValueOnce(new Error('Enterprise has wound up — account closed'));
        await open();
        fireEvent.change(amount()!, { target: { value: '3' } });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Confirm Transfer' })); });
        await settle();
        // Red if a refused send reads as sent: the node's sentence shows, the form and its recipient stay.
        expect(await screen.findByText('Enterprise has wound up — account closed')).toBeInTheDocument();
        expect(formOpen()).toBe(true);
        expect(screen.getByRole('button', { name: /Riverside stall/ })).toBeInTheDocument();
    });

    it.each([['first trade required'], ['positive balance required']] as const)('%s: the form opens on the enterprise with today\'s locked words, nothing to send', async (reader) => {
        balance(reader);
        await open();
        // Red if the enterprise send skips the locks every send has, or words them anew.
        expect(formOpen()).toBe(true);
        expect(screen.getByTestId('send-beans-locked')).toHaveTextContent(reader === 'first trade required'
            ? '🔒 Direct sends unlock after your first completed trade on the Marketplace, and require a positive balance.'
            : '🔒 You can only send beans you currently hold — direct sends require a positive balance.');
        expect(amount()).toBeNull();
    });

    it('closing the form lets the enterprise go: a member with no Beans held gets "Give part of your credit line" back, on the Credit line tab', async () => {
        balance('positive balance required');
        await open();
        expect(formOpen()).toBe(true);
        fireEvent.click(screen.getByRole('button', { name: '✕ Cancel' }));
        await settle();
        // Red if the enterprise stays the recipient once the form is gone (review of #3419): it keeps the Credit line away, so the
        // Wallet's Send reads "🔒 Send Beans (needs positive balance)", disabled, until the member leaves the tab.
        expect(formOpen()).toBe(false);
        expect(screen.queryByText('🔒 Send Beans (needs positive balance)')).toBeNull();
        const give = screen.getByRole('button', { name: 'Give part of your credit line' });
        expect(give).toBeEnabled();
        fireEvent.click(give);
        await settle();
        // As before the enterprise asked: the form on the Credit line tab, nobody chosen, no logo.
        expect(screen.getByTestId('send-kind-credit')).toHaveAttribute('aria-selected', 'true');
        expect(screen.queryByTestId('send-recipient-logo')).toBeNull();
        expect(document.body.textContent).not.toContain('Riverside stall');
    });

    it('more than the member holds is refused before anything is sent, in today\'s words: never the credit line', async () => {
        balance('can send');
        await open();
        fireEvent.change(amount()!, { target: { value: '121' } });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Confirm Transfer' })); });
        // Red if a send to an enterprise may reach into the credit line (floor −200 here): only the 120 held may go.
        expect(sendTransfer).not.toHaveBeenCalled();
        expect(screen.getByText('You can only send Beans you hold — your balance is 120 Beans.')).toBeInTheDocument();
    });

    const NONE: Array<[string, unknown]> = [
        ['the node reads another key', { ...STALL_READ, publicKey: DANA }],
        // Only an enterprise open for trade (Marty, 3 Dec 2026: "active enterprises only"; the node refuses the rest).
        ['the enterprise has wound up', { ...STALL_READ, status: 'completed' }],
        ['the enterprise is winding up', { ...STALL_READ, status: 'winding_up' }],
        ['the enterprise is paused', { ...STALL_READ, paused: true }],
        ['it is a project', { ...STALL_READ, lifecycle: 'bounded', goalAmount_c: 50_000 }],
        ['the read fails', new Error('offline')],
    ];
    it.each(NONE)('%s: no form, and nothing named', async (_label, read) => {
        balance('can send');
        if (read instanceof Error) vi.mocked(getTreasury).mockRejectedValue(read);
        else vi.mocked(getTreasury).mockResolvedValue(read);
        const taken = await open();
        // Red if the form opens on a name the node did not give for that key, or on an enterprise it would refuse.
        expect(taken).toHaveBeenCalledTimes(1);
        expect(formOpen()).toBe(false);
        expect(document.body.textContent).not.toContain('Riverside stall');
    });
});
