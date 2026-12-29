import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { TreasuryDetailPage } from './TreasuryDetailPage';
import { MarketplacePage } from './MarketplacePage';
import { ProjectsPage } from './ProjectsPage';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';

// Mock dependencies
vi.mock('../lib/avatar', () => ({
    resolveAvatarUrl: vi.fn((url) => url),
}));

vi.mock('../lib/sync', () => ({
    onSyncActivity: vi.fn(() => () => {}),
}));

vi.mock('../lib/blocklist', () => ({
    getBlockedUsers: vi.fn(() => []),
    onBlocklistUpdated: vi.fn(() => () => {}),
    // The enterprise page's "…" menu (Block / Unblock).
    isUserBlocked: vi.fn(() => false),
    blockUser: vi.fn(async () => true),
    unblockUser: vi.fn(async () => true),
}));

vi.mock('../lib/geo', () => ({
    loadRadiusSettings: vi.fn(() => null),
    saveRadiusSettings: vi.fn(),
    clearRadiusSettings: vi.fn(),
    haversineDistance: vi.fn(() => 0),
}));

vi.mock('../lib/peer-prefs', () => ({
    loadEnabledPeers: vi.fn(() => new Set()),
    togglePeer: vi.fn(),
}));

vi.mock('../lib/profile-status', () => ({
    getProfileStatus: vi.fn(async () => ({ complete: true })),
    describeMissing: vi.fn(() => ''),
}));

vi.mock('../components/ImageLightbox', () => ({
    ImageLightbox: () => null,
}));

vi.mock('../components/ActivityWaterfall', () => ({
    ActivityWaterfall: () => null,
}));

vi.mock('../components/DecideSection', () => ({
    DecideSection: () => null,
}));

vi.mock('../components/ProposeDecisionModal', () => ({
    ProposeDecisionModal: () => null,
}));

const mockIdentity: BeanPoolIdentity = {
    publicKey: 'keeper-alice-pubkey',
    privateKey: 'mock-private-key-hex',
    callsign: 'Alice',
    createdAt: '2026-01-01T00:00:00.000Z',
};

describe('Enterprise Season & Lifecycle (PWA)', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        vi.spyOn(globalThis, 'fetch').mockImplementation((input: any) => {
            throw new Error(`Unexpected real fetch to ${String(input)}`);
        });
        vi.spyOn(api, 'getNodeConfig').mockResolvedValue({} as any);
        vi.spyOn(api, 'getCommunityInfo').mockResolvedValue({
            memberCount: 3,
            postCount: 0,
            transactionCount: 0,
            commonsBalance_c: 10000,
            profile: 'local',
            features: { beans: true, enterprises: true, decisions: true },
        } as any);
        vi.spyOn(api, 'getCommunityMe').mockResolvedValue({ tier: 'member', features: null } as any);
        vi.spyOn(api, 'getGroups').mockResolvedValue([]);
        vi.spyOn(api, 'getYourGroups').mockResolvedValue({ items: [] } as any);
    });

    describe('TreasuryDetailPage', () => {
        it('renders paused state banner with plain words, held credit amount, and date', async () => {
            const mockTreasury = {
                publicKey: 'enterprise-garden-pubkey',
                name: 'Garden Crew',
                purpose: 'Community food production',
                avatar: null,
                balance_c: 15000,
                creditLine_c: 20000,
                usableFloor_c: -20000,
                pausedFloorSnapshot_c: -20000,
                paused: true,
                pausedAt: '2026-09-15T00:00:00.000Z',
                pauseExpiresAt: '2026-12-14T00:00:00.000Z',
                pauseDaysRemaining: 90,
                status: 'active',
                liveOffers: 2,
                earnedSurplus_c: 5000,
                keepers: [{ publicKey: 'keeper-alice-pubkey', callsign: 'Alice' }],
                posts: [
                    { id: 'post-1', type: 'offer', title: 'Fresh Kale', price_c: 500, category: 'food' },
                ],
                flow: [],
            };

            vi.spyOn(api, 'getTreasury').mockResolvedValue(mockTreasury);
            vi.spyOn(api, 'getBalance').mockResolvedValue({
                balance_c: 5000,
                keeperOf: ['enterprise-garden-pubkey'],
            } as any);
            vi.spyOn(api, 'getEnterpriseLedger').mockResolvedValue({
                enterprise: {
                    publicKey: 'enterprise-garden-pubkey',
                    name: 'Garden Crew',
                    purpose: null,
                    status: 'active',
                    paused: true,
                    balance_c: 15000,
                },
                period: { since: null, until: null },
                summary: {
                    totalIncome: 12000,
                    totalSpend: 4000,
                    netChange: 8000,
                    startingBalance: 7000,
                    endingBalance: 15000,
                    transactionCount: 2,
                },
                entries: [
                    {
                        id: 'tx-1',
                        timestamp: '2026-09-10T10:00:00.000Z',
                        direction: 'income',
                        amount_c: 12000,
                        fee_c: 180,
                        netAmount: 11820,
                        counterparty: 'member-bob',
                        counterpartyName: 'Bob',
                        memo: 'Veggie box delivery',
                        row: { incoming: true, kind: 'member', name: 'Bob', memo: 'Veggie box delivery' },
                        runningBalance: 15000,
                        authSigner: null,
                    },
                ],
            });

            render(
                <TreasuryDetailPage
                    identity={mockIdentity}
                    pubkey="enterprise-garden-pubkey"
                    onBack={vi.fn()}
                />
            );

            await waitFor(() => {
                expect(screen.getByText(/Paused for the season\. Credit held at 200 beans until 14 December\./i)).toBeInTheDocument();
            });

            // Plain words explanation of non-buyability
            expect(screen.getByText(/Listings are paused and cannot be bought right now\./i)).toBeInTheDocument();

            // Listing badge shows Paused
            expect(screen.getByText(/⏸️ Paused/i)).toBeInTheDocument();

            // P&L Accountability Panel plain words check, behind Money and backing (DESIGN-shops-round3-enterprise-shopfront §0 row 9, S8)
            fireEvent.click(screen.getByTestId('shopfront-money-toggle'));
            expect(screen.getByText(/Income & Spend \(P&L\)/i)).toBeInTheDocument();
            expect(screen.getAllByText(/Came in/i).length).toBeGreaterThanOrEqual(1);
            expect(screen.getAllByText(/Went out/i).length).toBeGreaterThanOrEqual(1);
            expect(screen.getByText(/Net change/i)).toBeInTheDocument();
            // Every figure as formatHundredths writes it: no decimals when whole, a true minus.
            expect(screen.getAllByText(/\+120 Beans/i).length).toBeGreaterThanOrEqual(1);
            expect(screen.getByText(/−40 Beans/i)).toBeInTheDocument();
            expect(screen.getByText(/Veggie box delivery/i)).toBeInTheDocument();
            expect(screen.getByText(/Bob/i)).toBeInTheDocument();
        });

        it('shows winding up banner with remaining days and initiator name', async () => {
            const mockTreasury = {
                publicKey: 'enterprise-garden-pubkey',
                name: 'Garden Crew',
                purpose: 'Community food production',
                avatar: null,
                balance_c: 4150,
                status: 'winding_up',
                windUpInitiatedAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
                windUpInitiatedBy: 'keeper-alice-pubkey',
                windUpGraceEndsAt: new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString(),
                keepers: [{ publicKey: 'keeper-alice-pubkey', callsign: 'Alice' }],
                posts: [],
                flow: [],
            };

            vi.spyOn(api, 'getTreasury').mockResolvedValue(mockTreasury);
            vi.spyOn(api, 'getBalance').mockResolvedValue({
                balance_c: 5000,
                keeperOf: ['enterprise-garden-pubkey'],
            } as any);
            vi.spyOn(api, 'getEnterpriseLedger').mockResolvedValue({
                enterprise: { publicKey: 'enterprise-garden-pubkey', name: 'Garden Crew', purpose: null, status: 'winding_up', paused: false, balance_c: 4150 },
                period: { since: null, until: null },
                summary: { totalIncome: 0, totalSpend: 0, netChange: 0, startingBalance: 4150, endingBalance: 4150, transactionCount: 0 },
                entries: [],
            });

            render(
                <TreasuryDetailPage
                    identity={mockIdentity}
                    pubkey="enterprise-garden-pubkey"
                    onBack={vi.fn()}
                />
            );

            await waitFor(() => {
                expect(screen.getByText(/Winding up \(6 days left · started by Alice\)/i)).toBeInTheDocument();
            });
            expect(screen.getByText(/Listings are inactive and cannot be bought\./i)).toBeInTheDocument();
        });

        // An admin who keeps nothing here can start a wind-up: no keeper is said to have (core windingUpLine).
        it.each([
            ['an admin who keeps nothing here', { windUpInitiatedBy: 'admin-pubkey' }, 'Winding up (6 days left)'],
            ['an admin who keeps nothing here, a project', { windUpInitiatedBy: 'admin-pubkey', lifecycle: 'bounded' }, 'Winding up (6 days left)'],
            ['a keeper with no name', { windUpInitiatedBy: 'keeper-bo-pubkey' }, 'Winding up (6 days left · started by a keeper)'],
            ['a collaborator with no name', { windUpInitiatedBy: 'keeper-bo-pubkey', lifecycle: 'bounded' }, 'Winding up (6 days left · started by a collaborator)'],
            ['no starter sent', {}, 'Winding up (6 days left · started by a keeper)'],
        ])('the winding up banner, started by %s', async (_who, over, want) => {
            vi.spyOn(api, 'getTreasury').mockResolvedValue({
                publicKey: 'enterprise-garden-pubkey', name: 'Garden Crew', purpose: 'Community food production', avatar: null, balance_c: 4150, status: 'winding_up',
                windUpInitiatedAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
                windUpGraceEndsAt: new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString(),
                keepers: [{ publicKey: 'keeper-alice-pubkey', callsign: 'Alice' }, { publicKey: 'keeper-bo-pubkey', callsign: null }],
                posts: [], flow: [], ...over,
            } as any);
            vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 5000, keeperOf: [] } as any);
            render(<TreasuryDetailPage identity={mockIdentity} pubkey="enterprise-garden-pubkey" onBack={vi.fn()} />);
            expect(await screen.findByText(want)).toBeInTheDocument();
        });

        it('displays plain words explanation before tapping destructive wind-up button', async () => {
            const mockTreasury = {
                publicKey: 'enterprise-garden-pubkey',
                name: 'Garden Crew',
                purpose: 'Community food production',
                avatar: null,
                balance_c: 4150,
                status: 'active',
                keepers: [
                    { publicKey: 'keeper-alice-pubkey', callsign: 'Alice' },
                    { publicKey: 'keeper-bob-pubkey', callsign: 'Bob' },
                    { publicKey: 'keeper-carol-pubkey', callsign: 'Carol' },
                ],
                posts: [],
                flow: [],
            };

            vi.spyOn(api, 'getTreasury').mockResolvedValue(mockTreasury);
            vi.spyOn(api, 'getBalance').mockResolvedValue({
                balance_c: 5000,
                keeperOf: ['enterprise-garden-pubkey'],
            } as any);
            vi.spyOn(api, 'getEnterpriseLedger').mockResolvedValue({
                enterprise: { publicKey: 'enterprise-garden-pubkey', name: 'Garden Crew', purpose: null, status: 'active', paused: false, balance_c: 4150 },
                period: { since: null, until: null },
                summary: { totalIncome: 0, totalSpend: 0, netChange: 0, startingBalance: 4150, endingBalance: 4150, transactionCount: 0 },
                entries: [],
            });

            render(
                <TreasuryDetailPage
                    identity={mockIdentity}
                    pubkey="enterprise-garden-pubkey"
                    onBack={vi.fn()}
                />
            );

            // A keeper's control: in the page's Manage tab (S8).
            fireEvent.click(await screen.findByRole('tab', { name: 'Manage' }));
            await waitFor(() => {
                expect(screen.getByText(/Start Wind-Up/i)).toBeInTheDocument();
            });

            // Tap Start Wind-Up to open confirmation card
            fireEvent.click(screen.getByText(/Start Wind-Up/i));

            // Verify the EXACT plain words explanation before tap
            expect(screen.getByText(/Winding up returns 41\.50 Beans to the Commons, releases 3 keepers, and closes Garden Crew for good\. Any keeper can stop this for the next 7 days\./i)).toBeInTheDocument();
        });
    });

    describe('Marketplace Non-Buyability', () => {
        it('filters paused enterprise listings out of marketplace browse feed and search', async () => {
            const mockPosts = [
                {
                    id: 'post-regular',
                    title: 'Bicycle Repair',
                    description: 'Fix gears and flat tires',
                    type: 'offer',
                    category: 'services',
                    price_c: 2000,
                    status: 'active',
                    authorPublicKey: 'member-david',
                    authorCallsign: 'David',
                    createdAt: '2026-09-15T00:00:00Z',
                },
                {
                    id: 'post-paused-enterprise',
                    title: 'Dozens of Eggs',
                    description: 'Pasture raised chicken eggs',
                    type: 'offer',
                    category: 'food',
                    price_c: 600,
                    status: 'active',
                    authorPublicKey: 'enterprise-farm-pubkey',
                    authorCallsign: 'Community Farm',
                    createdAt: '2026-09-15T00:00:00Z',
                },
            ];

            const mockTreasuries: api.Treasury[] = [
                {
                    publicKey: 'enterprise-farm-pubkey',
                    name: 'Community Farm',
                    paused: true,
                    status: 'active',
                    balance_c: 10000,
                    creditLine_c: 20000,
                    liveOffers: 2,
                },
            ];

            vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue(mockPosts as any);
            vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: mockTreasuries });
            // The light statuses read is how the feed learns which enterprises are paused.
            vi.spyOn(api, 'getEnterpriseStatuses').mockResolvedValue({ enterprises: mockTreasuries.map(({ publicKey, name, paused, status }) => ({ publicKey, name, paused, status })) } as any);
            vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 5000, isBlockedFromTrading: false } as any);
            vi.spyOn(api, 'getMembers').mockResolvedValue([]);
            vi.spyOn(api, 'getNodeInfo').mockResolvedValue({ peerNodes: [] } as any);

            render(<MarketplacePage identity={mockIdentity} />);

            await waitFor(() => {
                expect(screen.getByText('Bicycle Repair')).toBeInTheDocument();
            });

            // The paused enterprise's post must NOT be present in the feed
            expect(screen.queryByText('Dozens of Eggs')).not.toBeInTheDocument();
        });

        it('disables buying and displays warning when viewing a cached or deep-linked post of a paused enterprise', async () => {
            const mockPost: api.MarketplacePost = {
                id: 'post-deep-link',
                title: 'Dozens of Eggs',
                description: 'Pasture raised chicken eggs',
                type: 'offer',
                category: 'food',
                price_c: 600,
                priceType: 'fixed',
                status: 'active',
                active: true,
                repeatable: false,
                authorPublicKey: 'enterprise-farm-pubkey',
                authorCallsign: 'Community Farm',
                createdAt: '2026-09-15T00:00:00Z',
            };

            const mockTreasury: api.Treasury = {
                publicKey: 'enterprise-farm-pubkey',
                name: 'Community Farm',
                paused: true,
                status: 'active',
                balance_c: 10000,
                creditLine_c: 20000,
                liveOffers: 2,
            };

            vi.spyOn(api, 'getMarketplacePosts').mockResolvedValue([mockPost]);
            vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: [mockTreasury] });
            vi.spyOn(api, 'getTreasury').mockResolvedValue(mockTreasury);
            vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 5000, isBlockedFromTrading: false } as any);
            vi.spyOn(api, 'getMemberProfile').mockResolvedValue({} as any);
            vi.spyOn(api, 'getMemberRatings').mockResolvedValue({ average: 5, count: 10 } as any);
            vi.spyOn(api, 'getMembers').mockResolvedValue([]);
            vi.spyOn(api, 'getNodeInfo').mockResolvedValue({ peerNodes: [] } as any);

            render(<MarketplacePage identity={mockIdentity} openPostId="post-deep-link" />);

            await waitFor(() => {
                expect(screen.getAllByText(/Enterprise Paused for Season/i).length).toBeGreaterThanOrEqual(1);
            });

            expect(screen.getByRole('alert')).toHaveTextContent(/This listing belongs to Community Farm, which is currently paused for the season\. Listings cannot be bought right now\./i);

            // The buy button should be disabled with paused label
            const pausedBtn = screen.getByRole('button', { name: /⏸️ Enterprise Paused for Season/i });
            expect(pausedBtn).toBeDisabled();
        });
    });

    describe('ProjectsPage', () => {
        it('displays status badges on enterprise cards for paused or winding-up enterprises', async () => {
            const mockTreasuries: api.Treasury[] = [
                {
                    publicKey: 'enterprise-farm-pubkey',
                    name: 'Community Farm',
                    paused: true,
                    status: 'active',
                    balance_c: 10000,
                    creditLine_c: 20000,
                    liveOffers: 2,
                },
                {
                    publicKey: 'enterprise-shed-pubkey',
                    name: 'Tool Shed',
                    paused: false,
                    status: 'winding_up',
                    balance_c: 5000,
                    creditLine_c: 10000,
                    liveOffers: 0,
                },
                {
                    publicKey: 'enterprise-bakery-pubkey',
                    name: 'Commons Bakery',
                    paused: true,
                    status: 'completed',
                    balance_c: 0,
                    creditLine_c: 0,
                    liveOffers: 0,
                },
            ];

            vi.spyOn(api, 'getAllMembers').mockResolvedValue([]);
            vi.spyOn(api, 'getTreasuries').mockResolvedValue({ treasuries: mockTreasuries });
            vi.spyOn(api, 'getDecisions').mockResolvedValue({ decisions: [], myPoolVoting: null } as any);
            vi.spyOn(api, 'getCommonsBalance').mockResolvedValue({ balance_c: 100000 } as any);
            vi.spyOn(api, 'getBalance').mockResolvedValue({ balance_c: 5000, earnedCredit_c: 5000 } as any);

            render(<ProjectsPage identity={mockIdentity} />);

            // Switch to Enterprises section
            const enterprisesTab = screen.getByRole('button', { name: /🏛️\s*Enterprises/i });
            fireEvent.click(enterprisesTab);

            await waitFor(() => {
                expect(screen.getByText('Community Farm')).toBeInTheDocument();
            });

            expect(screen.getAllByText('⏸️ PAUSED').length).toBe(1);
            expect(screen.getByText('⏳ WINDING UP')).toBeInTheDocument();
            expect(screen.getByText('CLOSED')).toBeInTheDocument();
            expect(screen.getByText(/Completed · Closed/i)).toBeInTheDocument();
        });
    });
});
