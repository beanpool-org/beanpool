/**
 * "Send Beans" on an enterprise's page, web (stall slice 3; DESIGN-stall-consignment-fable.md §6; Marty, 26 Nov 2026, question 3:
 * "A plain 'Send Beans' button on every enterprise's page, and nothing more"). One table over the reader and the enterprise:
 * a signed-in member and a keeper see it; a visitor (the node gave a visitor's page), a guest, a page where Beans aren't live
 * (App gives no onSendBeans) and an enterprise not open for trade (paused, winding up, wound up, a project: Marty, 3 Dec 2026, "active
 * enterprises only"; the node refuses the send) don't. A tap hands the enterprise's key to App,
 * which opens the member's existing Send (LedgerPage.send-enterprise.test.tsx). Each check names the change that turns it red.
 */
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { TreasuryDetailPage } from './TreasuryDetailPage';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';

vi.mock('../lib/avatar', () => ({
    resolveAvatarUrl: vi.fn((url) => url),
}));
vi.mock('../lib/sync', () => ({
    onSyncActivity: vi.fn(() => () => {}),
}));
vi.mock('../lib/blocklist', () => ({
    getBlockedUsers: vi.fn(() => []),
    onBlocklistUpdated: vi.fn(() => () => {}),
    isUserBlocked: vi.fn(() => false),
    blockUser: vi.fn(async () => true),
    unblockUser: vi.fn(async () => true),
}));
vi.mock('../components/EnterpriseDecisions', () => ({
    EnterpriseDecisions: () => null,
}));

const ENT = 'c'.repeat(64);
const KEEPER = 'b'.repeat(64);
const MEMBER = 'a'.repeat(64);
const who = (publicKey: string, callsign: string): BeanPoolIdentity => ({ publicKey, privateKey: 'k', callsign, createdAt: '2026-09-01T00:00:00.000Z' });

function detail(over: Record<string, unknown> = {}) {
    return {
        publicKey: ENT,
        name: 'Riverside stall',
        purpose: 'A market stall for members\' goods',
        about: 'Saturdays by the river.',
        since: '2026-09-01T00:00:00.000Z',
        offerCategories: ['food'],
        status: 'active',
        paused: false,
        lifecycle: 'ongoing',
        goalAmount_c: null,
        balance_c: 0,
        keepers: [{ publicKey: KEEPER, callsign: 'Kim', role: 'keeper' }],
        shop: { id: 'shop-riverside', category: 'food', howToDeal: 'Pay at the table' },
        posts: [],
        ...over,
    };
}

describe('Send Beans on an enterprise\'s page (web)', () => {
    let current: Record<string, unknown>;
    beforeEach(() => {
        vi.restoreAllMocks();
        current = detail();
        vi.spyOn(api, 'getTreasury').mockImplementation(async () => current);
        vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: [] });
        vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([] as any);
        vi.spyOn(api, 'getEnterpriseThread').mockResolvedValue({ conversation: null, readOnly: false, messages: [] } as any);
        vi.spyOn(api, 'getEnterpriseLedger').mockResolvedValue({ enterprise: { publicKey: ENT }, period: {}, summary: {}, entries: [] } as any);
    });
    afterEach(() => { vi.restoreAllMocks(); });

    type Reader = 'a member' | 'a keeper of it' | 'a visitor (a visitor\'s page)' | 'a guest (no member here)' | 'nobody signed in';
    type Enterprise = 'active' | 'paused' | 'winding up' | 'wound up' | 'a project';
    const READERS: Record<Reader, { identity: BeanPoolIdentity | null; isMember: boolean; over: Record<string, unknown>; keeperOf: string[] }> = {
        'a member': { identity: who(MEMBER, 'Ada'), isMember: true, over: {}, keeperOf: [] },
        'a keeper of it': { identity: who(KEEPER, 'Kim'), isMember: true, over: {}, keeperOf: [ENT] },
        // The node leaves the keepers' categories out for anyone but a member of this node (shopfrontOf): a visitor's page.
        'a visitor (a visitor\'s page)': { identity: who(MEMBER, 'Vic'), isMember: true, over: { offerCategories: undefined }, keeperOf: [] },
        'a guest (no member here)': { identity: who(MEMBER, 'Gus'), isMember: false, over: {}, keeperOf: [] },
        'nobody signed in': { identity: null, isMember: false, over: {}, keeperOf: [] },
    };
    const ENTERPRISES: Record<Enterprise, Record<string, unknown>> = {
        active: {},
        paused: { paused: true, pausedAt: '2026-11-30T00:00:00.000Z' },
        'winding up': { status: 'winding_up', windUpInitiatedAt: '2026-11-30T00:00:00.000Z' },
        'wound up': { status: 'completed' },
        'a project': { lifecycle: 'bounded', goalAmount_c: 50_000, deadlineAt: '2027-01-01T00:00:00.000Z' },
    };
    // (reader) x (enterprise) x (Beans live: App gives onSendBeans) -> the button. Only an enterprise open for trade (Marty,
    // 3 Dec 2026: "active enterprises only"): the node refuses a send to a paused one, one winding up or wound up, and a project
    // (test-enterprise-take-up.ts §16).
    const TABLE: Array<[Reader, Enterprise, boolean, boolean]> = [
        ['a member', 'active', true, true],
        ['a member', 'paused', true, false],
        ['a member', 'winding up', true, false],
        ['a member', 'wound up', true, false],
        ['a member', 'a project', true, false],
        ['a keeper of it', 'paused', true, false],
        ['a member', 'active', false, false],
        ['a keeper of it', 'active', true, true],
        ['a keeper of it', 'active', false, false],
        ['a visitor (a visitor\'s page)', 'active', true, false],
        ['a guest (no member here)', 'active', true, false],
        ['nobody signed in', 'active', true, false],
    ];
    it.each(TABLE)('%s, an enterprise %s, Beans live %s -> Send Beans shown: %s', async (reader, enterprise, live, shown) => {
        const r = READERS[reader];
        current = detail({ ...r.over, ...ENTERPRISES[enterprise] });
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, keeperOf: r.keeperOf } as any);
        const onSendBeans = vi.fn();
        render(<TreasuryDetailPage identity={r.identity} isMember={r.isMember} pubkey={ENT} onBack={() => {}} onSendBeans={live ? onSendBeans : undefined} />);
        await waitFor(() => expect(screen.getAllByText('Riverside stall').length).toBeGreaterThan(0));
        await waitFor(() => expect(api.getTreasury).toHaveBeenCalled());
        // Red if the page offers Send Beans to a visitor, a guest, where Beans aren't live, or where the node refuses the send;
        // or hides it from a member or a keeper where the node would take it.
        expect(screen.queryByTestId('enterprise-send-beans') !== null, `${reader} / ${enterprise} / live ${live}`).toBe(shown);
        if (shown) {
            const button = screen.getByTestId('enterprise-send-beans');
            expect(button).toHaveTextContent(/^Send Beans$/);
            fireEvent.click(button);
            // Red if the tap hands App anything but this enterprise's key (App opens the existing Send with it).
            expect(onSendBeans).toHaveBeenCalledWith(ENT);
        }
    });

    it('says nothing about cash, a swap, a tin, change or a rate', async () => {
        vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 0, keeperOf: [] } as any);
        render(<TreasuryDetailPage identity={who(MEMBER, 'Ada')} isMember pubkey={ENT} onBack={() => {}} onSendBeans={() => {}} />);
        const button = await screen.findByTestId('enterprise-send-beans');
        // Red if the button's words grow a cash word (design §5.6: BeanPool says only how many Beans moved).
        expect(button.textContent).not.toMatch(/cash|swap|tin\b|change|rate|\$|Ʀ/i);
    });
});
