import { render, screen, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { HomeScreen, SERVER_ALERTS_ANCHOR } from './HomeScreen';

describe('HomeScreen Component', () => {
    const defaultProps = {
        communityName: 'Mullumbimby Commons',
        publicDomain: 'mullum.local',
        version: '1.2.28',
        diag: null,
        nodeData: null,
        onNavigate: vi.fn(),
        onInviteMember: vi.fn(),
        onCreateEnterprise: vi.fn(),
        onDownloadBackup: vi.fn().mockResolvedValue(undefined),
        onRunLedgerAudit: vi.fn().mockResolvedValue(undefined),
        // The audit's figures are whole hundredths of a Bean (engine audit.ts runConservationCheck).
        auditState: { running: false, result: { ok: true, drift: 0, sumBalances: 10000 } },
    };

    it('renders 0 enterprises and 0 circulation beans on cold start / empty node data', () => {
        // A cold-start node's real answer: no members yet, and trade totals of zero (every node sends tradeTotals). A 0
        // here is the node's; a payload without the field is "couldn't load" (below), never 0.
        render(<HomeScreen {...defaultProps} nodeData={{ members: [], tradeTotals: { deals: 0, volume: 0, cancelled: 0 } }} />);

        // Enterprise card should render 0
        const enterpriseCard = screen.getByRole('button', { name: /Shared Enterprises/i });
        expect(enterpriseCard).toHaveTextContent('0');

        // Circulation card should render 0 beans (a whole figure has no decimals: formatHundredths)
        const circulationCard = screen.getByRole('button', { name: /Circulation/i });
        expect(circulationCard).toHaveTextContent('0 beans');
    });

    it('derives enterprises count and circulation volume dynamically from nodeData', () => {
        const mockNodeData = {
            members: [
                { publicKey: 'pk-user1', name: 'Alice', isTreasury: false },
                { publicKey: 'pk-corp1', name: 'Community Bakery', isTreasury: true },
                { publicKey: 'pk-corp2', name: 'Tool Library', isTreasury: true },
            ],
            memberStats: {
                'pk-user1': { posts: 1, messages: 2 },
                'pk-corp1': { posts: 4, messages: 0 },
            },
            // The volume is whole hundredths (getTradeTotals sums amount_c): 5040 is 50.40 Beans.
            tradeTotals: { deals: 3, volume: 5040, cancelled: 0 },
        };

        render(<HomeScreen {...defaultProps} nodeData={mockNodeData} />);

        // 2 enterprises (isTreasury: true)
        const enterpriseCard = screen.getByRole('button', { name: /Shared Enterprises/i });
        expect(enterpriseCard).toHaveTextContent('2');

        // The community's completed volume, from its trade totals (member stats carry no trades)
        const circulationCard = screen.getByRole('button', { name: /Circulation/i });
        expect(circulationCard).toHaveTextContent('50.40 beans');
    });

    it('renders plain-language reassurance card on clean recovery after unclean shutdown', async () => {
        const mockDiag: any = {
            shutdownStatus: {
                uncleanShutdown: true,
                recovered: true,
                ok: true,
                powerLossAt: '04:12',
                message: 'Recovered from power loss at 04:12. Database verified, no corruption.',
                acknowledged: false,
            },
        };

        const onAcknowledge = vi.fn().mockResolvedValue(undefined);

        render(<HomeScreen {...defaultProps} diag={mockDiag} onAcknowledgeShutdown={onAcknowledge} />);

        // Should display the plain-language card
        expect(screen.getByText(/Recovered from power loss at 04:12\. Database verified, no corruption\./i)).toBeInTheDocument();
        expect(screen.getByText(/PRAGMA integrity_check: ok/i)).toBeInTheDocument();

        // Dismissing card
        const dismissBtn = screen.getByRole('button', { name: /Dismiss/i });
        await act(async () => {
            dismissBtn.click();
        });
        expect(onAcknowledge).toHaveBeenCalled();
    });

    it('renders loud critical alert card when database corruption is detected after unclean shutdown', () => {
        const mockDiag: any = {
            shutdownStatus: {
                uncleanShutdown: true,
                recovered: false,
                ok: false,
                powerLossAt: '04:12',
                error: 'Page 42 is corrupted',
                message: 'Database corruption detected after power loss at 04:12!',
                acknowledged: false,
            },
        };

        render(<HomeScreen {...defaultProps} diag={mockDiag} />);

        expect(screen.getByText(/CRITICAL ALERT · DATABASE CORRUPTION DETECTED/i)).toBeInTheDocument();
        expect(screen.getByText(/Database corruption detected after power loss at 04:12!/i)).toBeInTheDocument();
        expect(screen.getByText(/Page 42 is corrupted/i)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Restore from Backup/i })).toBeInTheDocument();
    });

    it('shows storage warning at 80% or greater in Action Required', () => {
        const mockDiag: any = {
            diskHealth: {
                usedPercent: 82,
                warning: true,
            },
        };

        render(<HomeScreen {...defaultProps} diag={mockDiag} />);

        expect(screen.getByText(/Storage 82%/i)).toBeInTheDocument();
    });

    it('lists requests to join in Action Required, saying where they are answered (the phone app), and opens Invites (front doors S1)', () => {
        const onNavigate = vi.fn();
        const { rerender } = render(<HomeScreen {...defaultProps} onNavigate={onNavigate} nodeData={{ members: [], reportCount: 0, escrowDisputesCount: 0, knockCount: 2 }} />);
        const row = screen.getByRole('button', { name: /2 people asked to join/ });
        expect(row).toHaveTextContent('2 people asked to join: answer them in the BeanPool app, under People → Invites');
        fireEvent.click(row);
        expect(onNavigate).toHaveBeenCalledWith('people', 'invites', undefined);

        rerender(<HomeScreen {...defaultProps} onNavigate={onNavigate} nodeData={{ members: [], reportCount: 0, escrowDisputesCount: 0, knockCount: 1 }} />);
        expect(screen.getByRole('button', { name: /^1 person asked to join/ })).toBeInTheDocument();
        rerender(<HomeScreen {...defaultProps} onNavigate={onNavigate} nodeData={{ members: [], reportCount: 0, escrowDisputesCount: 0, knockCount: 0 }} />);
        expect(screen.queryByRole('button', { name: /asked to join/ })).toBeNull();
    });

    it('shows a plain Home line for waiting Local knowledge drafts (count only, no button, owners/admins only)', () => {
        const key = 'a'.repeat(64);
        const { rerender } = render(
            <HomeScreen
                {...defaultProps}
                viewer={{ kind: 'key', memberPubkey: key, role: 'owner' }}
                nodeData={{ members: [], reportCount: 0, escrowDisputesCount: 0, knowledgeDraftCount: 9 }}
            />,
        );
        const line = screen.getByTestId('home-knowledge-drafts-line');
        expect(line.tagName).toBe('P');
        expect(line).toHaveTextContent('9 Local knowledge drafts to check. Answer them in the BeanPool app, on Learn.');
        expect(screen.queryByRole('button', { name: /Local knowledge/ })).toBeNull();
        expect(screen.queryByRole('link', { name: /Local knowledge/ })).toBeNull();

        rerender(
            <HomeScreen
                {...defaultProps}
                viewer={{ kind: 'key', memberPubkey: key, role: 'admin' }}
                nodeData={{ members: [], reportCount: 0, escrowDisputesCount: 0, knowledgeDraftCount: 1 }}
            />,
        );
        expect(screen.getByTestId('home-knowledge-drafts-line')).toHaveTextContent('1 Local knowledge draft to check. Answer it in the BeanPool app, on Learn.');

        rerender(
            <HomeScreen
                {...defaultProps}
                viewer={{ kind: 'key', memberPubkey: key, role: 'moderator' }}
                nodeData={{ members: [], reportCount: 0, escrowDisputesCount: 0, knowledgeDraftCount: 9 }}
            />,
        );
        expect(screen.queryByTestId('home-knowledge-drafts-line')).toBeNull();

        rerender(
            <HomeScreen
                {...defaultProps}
                viewer={{ kind: 'key', memberPubkey: key, role: 'owner' }}
                nodeData={{ members: [], reportCount: 0, escrowDisputesCount: 0, knowledgeDraftCount: 0 }}
            />,
        );
        expect(screen.queryByTestId('home-knowledge-drafts-line')).toBeNull();
    });

    it('resets shutdownDismissed state when active node communityName or diagnostic status changes', async () => {
        const mockDiag1: any = {
            shutdownStatus: {
                uncleanShutdown: true,
                recovered: true,
                ok: true,
                powerLossAt: '04:12',
                powerLossTimestamp: '2026-09-17T04:12:00.000Z',
                checkedAt: '2026-09-17T04:15:00.000Z',
                message: 'Recovered from power loss at 04:12.',
                acknowledged: false,
            },
        };

        const { rerender } = render(<HomeScreen {...defaultProps} communityName="Node Alpha" diag={mockDiag1} />);
        expect(screen.getByTestId('unclean-shutdown-reassurance')).toBeInTheDocument();

        // Dismiss on Node Alpha
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: /Dismiss/i }));
        });
        expect(screen.queryByTestId('unclean-shutdown-reassurance')).not.toBeInTheDocument();

        // Switch to Node Beta
        rerender(<HomeScreen {...defaultProps} communityName="Node Beta" diag={mockDiag1} />);
        expect(screen.getByTestId('unclean-shutdown-reassurance')).toBeInTheDocument();
    });

    it("shows the owners' banner while the standby needs them, and lets an owner stop watching one gone for good", async () => {
        const standbyHealth = {
            incident: {
                id: 'inc1', startedAt: Date.now(), pushed: true,
                lines: ['The standby at 203.0.113.9 has not made a copy of this server since 2026-09-28 01:34 UTC.'],
                whatToDo: ['Check the standby server is running and can reach this one.'],
            },
            standbys: [
                { id: 'a'.repeat(32), label: 'The standby at 203.0.113.9', lastPullAt: 1, lastCopyAt: 1, lastExactAt: 1, healthy: false },
                { id: 'b'.repeat(32), label: 'The standby at 203.0.113.10', lastPullAt: 1, lastCopyAt: 1, lastExactAt: 1, healthy: true },
            ],
        };
        const onForgetStandby = vi.fn().mockResolvedValue(undefined);
        const { rerender } = render(<HomeScreen {...defaultProps} diag={{ standbyHealth } as any} onForgetStandby={onForgetStandby} />);
        const banner = screen.getByTestId('standby-health-banner');
        expect(banner).toHaveTextContent('Your standby server needs attention');
        expect(banner).toHaveTextContent(standbyHealth.incident.lines[0]);
        expect(banner).toHaveTextContent(standbyHealth.incident.whatToDo[0]);
        // Only the standby that needs them can be let go from here.
        expect(screen.queryByRole('button', { name: /203\.0\.113\.10/ })).toBeNull();
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'The standby at 203.0.113.9 is gone for good: stop watching it' }));
        });
        expect(onForgetStandby).toHaveBeenCalledWith('a'.repeat(32));

        // No incident (or a server before the watch, or someone not an owner): no banner.
        rerender(<HomeScreen {...defaultProps} diag={{ standbyHealth: { ...standbyHealth, incident: null } } as any} onForgetStandby={onForgetStandby} />);
        expect(screen.queryByTestId('standby-health-banner')).toBeNull();
        rerender(<HomeScreen {...defaultProps} diag={{ standbyHealth: null } as any} />);
        expect(screen.queryByTestId('standby-health-banner')).toBeNull();
    });

    it("shows the owners' banner when the standby's address redirects", () => {
        const standbyHealth = {
            incident: {
                id: 'inc2', startedAt: Date.now(), pushed: true,
                lines: ["The standby's address redirects to other.example: point it at the server itself."],
                whatToDo: ["Open the standby's own Settings, under Live Backup Server, for what it says; a force-resync there copies this server afresh."],
            },
            standbys: [
                { id: 'a'.repeat(32), label: 'The standby', lastPullAt: 1, lastCopyAt: 1, lastExactAt: 1, healthy: false },
            ],
        };
        render(<HomeScreen {...defaultProps} diag={{ standbyHealth } as any} />);
        const banner = screen.getByTestId('standby-health-banner');
        expect(banner).toHaveTextContent("The standby's address redirects to other.example: point it at the server itself.");
    });

    it("shows the owners' banner while backups off the server need them, and opens the Backups tab", async () => {
        const problems = ['Off-box backup to "Cloudflare R2" failed: HTTP 503. Last one that arrived: 2026-10-01 02:00 UTC. Next try: 2026-10-02 02:15 UTC.'];
        const onNavigate = vi.fn();
        const { rerender } = render(<HomeScreen {...defaultProps} onNavigate={onNavigate} diag={{ offboxBackups: { problems } } as any} />);
        const banner = screen.getByTestId('offbox-health-banner');
        expect(banner).toHaveTextContent('Backups off the server need attention');
        expect(banner).toHaveTextContent(problems[0]);
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Open Backups & Restore' }));
        });
        expect(onNavigate).toHaveBeenCalledWith('appliance', 'backups');

        // Nothing to say, someone not an owner (null), or a server from before them: no banner.
        rerender(<HomeScreen {...defaultProps} diag={{ offboxBackups: { problems: [] } } as any} />);
        expect(screen.queryByTestId('offbox-health-banner')).toBeNull();
        rerender(<HomeScreen {...defaultProps} diag={{ offboxBackups: null } as any} />);
        expect(screen.queryByTestId('offbox-health-banner')).toBeNull();
        rerender(<HomeScreen {...defaultProps} diag={{} as any} />);
        expect(screen.queryByTestId('offbox-health-banner')).toBeNull();
    });

    describe("the server's alerts and figures that didn't load (Marty, 19 Oct: 'This server has alerts: 1' on the phone, 'All clear' and 0 members here)", () => {
        const loaded = {
            members: [{ publicKey: 'a', isTreasury: false }, { publicKey: 'b', isTreasury: false }, { publicKey: 'c', isTreasury: true }],
            // Whole hundredths of a Bean, as /admin/data sends both (getTradeTotals, getCommonsBalance).
            reportCount: 0, escrowDisputesCount: 0, tradeTotals: { deals: 2, volume: 1250, cancelled: 0 }, commonsBalance: 4025,
        };
        const alertItems = [
            { key: 'backups.none', title: 'backups stay on this server', priority: 2, since: 1, detail: 'Backups stay on this server: no destination and no recovery code.' },
            { key: 'disk.90', title: 'disk 90% full', priority: 4, since: 2, detail: 'The disk is 91% full.' },
        ];
        const diagWith = (serverAlerts: unknown) => ({ activeWsConnections: 2, dbSizeBytes: 1, walSizeBytes: 0, serverAlerts }) as any;

        it('lists each alert the phone counts, in the node\'s words, linked to the Alerts card; no All clear', async () => {
            const onNavigate = vi.fn();
            render(<HomeScreen {...defaultProps} onNavigate={onNavigate} nodeData={loaded} diag={diagWith({ count: 2, items: alertItems })} />);
            const panel = screen.getByTestId('home-action-required');
            expect(panel).toHaveTextContent('This server has alerts: 2');
            for (const a of alertItems) expect(panel).toHaveTextContent(a.detail);
            expect(panel).not.toHaveTextContent(/All clear/);
            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: /The disk is 91% full\./ }));
            });
            expect(onNavigate).toHaveBeenCalledWith('appliance', 'backups', SERVER_ALERTS_ANCHOR);
        });

        it('says All clear only when the alerts were read and there are none, and the data is in', () => {
            const { rerender } = render(<HomeScreen {...defaultProps} nodeData={loaded} diag={diagWith({ count: 0, items: [] })} />);
            expect(screen.getByText(/All clear/)).toBeInTheDocument();
            // Not an owner: the node sends them no alerts (null), as the phone shows them none; the rest was read.
            rerender(<HomeScreen {...defaultProps} nodeData={loaded} diag={diagWith(null)} />);
            expect(screen.getByText(/All clear/)).toBeInTheDocument();
            // A server from before the list (or one that couldn't read its alert book): unread, so not all clear.
            rerender(<HomeScreen {...defaultProps} nodeData={loaded} diag={diagWith(undefined)} />);
            expect(screen.queryByText(/All clear/)).toBeNull();
            expect(screen.getByRole('button', { name: /alerts couldn't be read here/ })).toBeInTheDocument();
            // Diagnostics not in yet: storage and alerts unchecked.
            rerender(<HomeScreen {...defaultProps} nodeData={loaded} diag={null} />);
            expect(screen.queryByText(/All clear/)).toBeNull();
            expect(screen.getByText(/Checking storage and the server's alerts/)).toBeInTheDocument();
            // The data not in: reports and disputes unchecked.
            rerender(<HomeScreen {...defaultProps} nodeData={null} nodeDataError="HTTP 500: Error" diag={diagWith({ count: 0, items: [] })} />);
            expect(screen.queryByText(/All clear/)).toBeNull();
            expect(screen.getByText(/Couldn't check reports and escrow disputes \(HTTP 500: Error\)/)).toBeInTheDocument();
        });

        it("a failed or refused data load says each figure couldn't load, with a retry; never 0", async () => {
            const onRetryNodeData = vi.fn();
            render(<HomeScreen {...defaultProps} nodeData={null} nodeDataError="HTTP 403: Forbidden" onRetryNodeData={onRetryNodeData} diag={diagWith({ count: 0, items: [] })} />);
            for (const id of ['members', 'pool', 'enterprises', 'circulation']) {
                const card = screen.getByTestId(`home-figure-${id}`);
                expect(card).toHaveTextContent("Couldn't load");
                expect(card).not.toHaveTextContent(/\b0(\.0)?\b/);
            }
            expect(screen.getByTestId('home-figures-unloaded')).toHaveTextContent("Members, the Commons pool, enterprises and circulation couldn't load (HTTP 403: Forbidden).");
            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: 'Retry the figures' }));
            });
            expect(onRetryNodeData).toHaveBeenCalled();
        });

        it('while the data loads, the figures say so, not 0', () => {
            render(<HomeScreen {...defaultProps} nodeData={null} nodeDataLoading diag={null} />);
            for (const id of ['members', 'pool', 'enterprises', 'circulation']) {
                expect(screen.getByTestId(`home-figure-${id}`)).toHaveTextContent('Loading…');
            }
            expect(screen.getByTestId('home-connections')).toHaveTextContent('Connections loading…');
            expect(screen.queryByText(/All clear/)).toBeNull();
        });

        it("a figure an older server doesn't send says it couldn't load, not 0", () => {
            render(<HomeScreen {...defaultProps} nodeData={{ members: loaded.members, reportCount: 0, escrowDisputesCount: 0 }} diag={diagWith({ count: 0, items: [] })} />);
            expect(screen.getByTestId('home-figure-members')).toHaveTextContent('2');
            expect(screen.getByTestId('home-figure-pool')).toHaveTextContent("Couldn't load");
            expect(screen.getByTestId('home-figure-circulation')).toHaveTextContent("Couldn't load");
            expect(screen.getByTestId('home-figures-unloaded')).toHaveTextContent("The Commons pool and circulation couldn't load: this server doesn't send them yet, so update it.");
        });

        it("the Commons pool is the node's pot, not the ledger audit's sum of balances", () => {
            render(<HomeScreen {...defaultProps} auditState={{ running: false, result: { ok: true, drift: 0, sumBalances: -982 } }} nodeData={loaded} diag={diagWith({ count: 0, items: [] })} />);
            const pool = screen.getByTestId('home-figure-pool');
            // Exact, to the cent: 4025 is 40.25 Beans (never 40.3, never 4,025).
            expect(pool).toHaveTextContent('40.25 beans');
            expect(pool).not.toHaveTextContent('9.8');
        });

        it("the Commons pool card opens Shared Projects & Economy, not the Pool tab's placeholder figures", () => {
            const onNavigate = vi.fn();
            render(<HomeScreen {...defaultProps} onNavigate={onNavigate} nodeData={loaded} diag={diagWith({ count: 0, items: [] })} />);
            fireEvent.click(screen.getByTestId('home-figure-pool'));
            // The Pool sub-tab's drift tile is still fixed text (EconomySection), so the card opens Shared Projects & Economy.
            expect(onNavigate).toHaveBeenCalledWith('economy');
        });

        it("diagnostics that failed: the connections couldn't load, with a retry; a loaded count is the node's", async () => {
            const onRetryDiag = vi.fn();
            const { rerender } = render(<HomeScreen {...defaultProps} nodeData={loaded} diag={null} diagError="HTTP 500: Error" onRetryDiag={onRetryDiag} />);
            expect(screen.getByTestId('home-connections')).toHaveTextContent("Connections couldn't load");
            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: 'Retry connections' }));
            });
            expect(onRetryDiag).toHaveBeenCalled();
            rerender(<HomeScreen {...defaultProps} nodeData={loaded} diag={diagWith({ count: 0, items: [] })} />);
            expect(screen.getByTestId('home-connections')).toHaveTextContent('2 active connections');
        });
    });

    describe('Core settings card and the Action required item', () => {
        const baseShape = (core: any): any => ({
            standby: false,
            settings: { join: { value: 'members' }, beans: { value: true }, decisions: { value: true }, knocks: { value: true } },
            ...(core === undefined ? {} : { core }),
        });
        const UNLOCKED = { settings: [], lock: null, place: { needed: true, set: true } };
        const LOCKED = { settings: [], lock: { at: '2026-11-03T10:00:00.000Z', by: 'k', byCallsign: 'ada' }, place: { needed: true, set: true } };
        const read = { members: [{ publicKey: 'a', isTreasury: false }], reportCount: 0, escrowDisputesCount: 0, tradeTotals: { deals: 0, volume: 0, cancelled: 0 }, commonsBalance: 0 };
        const diag: any = { activeWsConnections: 1, dbSizeBytes: 1, walSizeBytes: 0, serverAlerts: { count: 0, items: [] } };
        const OWNER = { kind: 'key', memberPubkey: 'o', role: 'owner' } as const;
        const ADMIN = { kind: 'key', memberPubkey: 'a', role: 'admin' } as const;

        it('renders the one-line summary and navigates to Core settings on click', () => {
            const onNavigate = vi.fn();
            render(<HomeScreen {...defaultProps} onNavigate={onNavigate} shape={baseShape(LOCKED)} />);
            const card = screen.getByTestId('home-community-shape-card');
            expect(card).toHaveTextContent('🧭 Core settings · any member invites · Beans on · votes on · locked 3 Nov ›');
            fireEvent.click(card);
            expect(onNavigate).toHaveBeenCalledWith('shape');
        });

        it('says not confirmed yet while there is no lock, and nothing about a lock on a server from before them', () => {
            const { unmount } = render(<HomeScreen {...defaultProps} shape={baseShape(UNLOCKED)} />);
            expect(screen.getByTestId('home-community-shape-card')).toHaveTextContent('🧭 Core settings · any member invites · Beans on · votes on · not confirmed yet ›');
            unmount();
            render(<HomeScreen {...defaultProps} shape={baseShape(undefined)} />);
            expect(screen.getByTestId('home-community-shape-card')).toHaveTextContent('🧭 Core settings · any member invites · Beans on · votes on ›');
        });

        it('an answer without the settings (an older node, an error body) draws no line and Home still renders', () => {
            for (const shape of [{}, { settings: {} }, { settings: { join: { value: 'members' } } }] as any[]) {
                const { unmount } = render(<HomeScreen {...defaultProps} shape={shape} />);
                expect(screen.queryByTestId('home-community-shape-card')).toBeNull();
                expect(screen.getByText('Action Required')).toBeInTheDocument();
                unmount();
            }
        });

        it('an owner is offered the walkthrough: one setting a line, five minutes, and All clear stays hidden', () => {
            const onNavigate = vi.fn();
            render(<HomeScreen {...defaultProps} viewer={OWNER} nodeData={read as any} diag={diag} onNavigate={onNavigate} shape={baseShape(UNLOCKED)} />);
            const panel = screen.getByTestId('home-action-required');
            expect(panel).toHaveTextContent('Core settings not confirmed yet · six settings, about five minutes ›');
            expect(panel).not.toHaveTextContent(/All clear/);
            fireEvent.click(screen.getByRole('button', { name: /Core settings not confirmed yet/ }));
            expect(onNavigate).toHaveBeenCalledWith('shape', 'walk', undefined);
        });

        it('with members it counts them and opens the review', () => {
            const onNavigate = vi.fn();
            const withMembers = { ...read, members: [{ publicKey: 'a', isTreasury: false }, { publicKey: 'b', isTreasury: false }, { publicKey: 'c', isTreasury: false }, { publicKey: 'e', isTreasury: true }] };
            render(<HomeScreen {...defaultProps} viewer={OWNER} nodeData={withMembers as any} diag={diag} onNavigate={onNavigate} shape={baseShape(UNLOCKED)} />);
            expect(screen.getByTestId('home-action-required')).toHaveTextContent('3 members joined under core settings nobody confirmed yet · confirm and lock them ›');
            fireEvent.click(screen.getByRole('button', { name: /3 members joined under core settings/ }));
            expect(onNavigate).toHaveBeenCalledWith('shape', 'review', undefined);
        });

        // Re-walk of 26 Dec 2026, row 8: members less treasuries still held the node's System account, so a node holding only
        // its owner (with System and the BeanPool treasury it seeds) said "2 members joined". The node's people count says one.
        it("counts people only: a node holding only its owner, its System account and its treasury has nobody joined", () => {
            const fresh = { ...read, members: [], counts: { members: 3, treasuries: 1, people: 1, doorMembers: 0, owners: 1, platforms: { ios: 0, android: 0, web: 0, unknown: 3 } } };
            const { unmount } = render(<HomeScreen {...defaultProps} viewer={OWNER} nodeData={fresh as any} diag={diag} shape={baseShape(UNLOCKED)} />);
            expect(screen.getByTestId('home-action-required')).toHaveTextContent('Core settings not confirmed yet · six settings, about five minutes ›');
            expect(screen.getByTestId('home-action-required')).not.toHaveTextContent(/members joined/);
            unmount();
            // The pages read so far, where the node sent no counts: the same rule over the rows.
            const rows = { ...read, members: [{ publicKey: 'a'.repeat(64), isTreasury: false }, { publicKey: 'SYSTEM', isTreasury: false }, { publicKey: 'escrow_deal-1', isTreasury: false }, { publicKey: 'e'.repeat(64), isTreasury: true }] };
            render(<HomeScreen {...defaultProps} viewer={OWNER} nodeData={rows as any} diag={diag} shape={baseShape(UNLOCKED)} />);
            expect(screen.getByTestId('home-action-required')).not.toHaveTextContent(/members joined/);
        });

        // Deciding review of #3475: in the fleet console Home reads any node in the fleet, and one still on an older image sends
        // counts without `people`. [the node's counts] → the members figure and its words: never "undefined".
        const COUNTS: Array<[string, Record<string, unknown>, string, string]> = [
            ['with people', { members: 5, treasuries: 1, people: 3 }, '3', '3 active sovereign members'],
            ['without people (an older node)', { members: 5, treasuries: 1 }, '4', '4 active sovereign members'],
        ];
        for (const [what, given, figure, words] of COUNTS) {
            it(`the members figure from counts ${what}: ${figure}, never "undefined"`, () => {
                const nodeData = { ...read, members: [], counts: { doorMembers: 0, owners: 1, platforms: { ios: 0, android: 0, web: 0, unknown: 0 }, ...given } };
                render(<HomeScreen {...defaultProps} viewer={OWNER} nodeData={nodeData as any} diag={diag} shape={baseShape(UNLOCKED)} />);
                const card = screen.getByTestId('home-figure-members');
                expect(card).toHaveTextContent(figure);
                expect(card).toHaveTextContent(words);
                expect(document.body).not.toHaveTextContent(/undefined|NaN/);
            });
        }

        it('an owner-token viewer is offered it too', () => {
            render(<HomeScreen {...defaultProps} viewer={{ kind: 'token' }} nodeData={read as any} diag={diag} shape={baseShape(UNLOCKED)} />);
            expect(screen.getByRole('button', { name: /Core settings not confirmed yet/ })).toBeInTheDocument();
        });

        it('an admin gets a grey line and no button; All clear is hidden', () => {
            render(<HomeScreen {...defaultProps} viewer={ADMIN} nodeData={read as any} diag={diag} shape={baseShape(UNLOCKED)} />);
            expect(screen.getByTestId('home-core-admin-line')).toHaveTextContent("The owners haven't confirmed the core settings yet. You can read them and advise.");
            expect(screen.queryByRole('button', { name: /Core settings not confirmed yet/ })).toBeNull();
            expect(screen.getByTestId('home-action-required')).not.toHaveTextContent(/All clear/);
        });

        it('once locked the item is gone and All clear returns; a server from before them shows no item', () => {
            const { unmount } = render(<HomeScreen {...defaultProps} viewer={OWNER} nodeData={read as any} diag={diag} shape={baseShape(LOCKED)} />);
            expect(screen.queryByRole('button', { name: /Core settings not confirmed yet/ })).toBeNull();
            expect(screen.getByText(/All clear/)).toBeInTheDocument();
            unmount();
            render(<HomeScreen {...defaultProps} viewer={OWNER} nodeData={read as any} diag={diag} shape={baseShape(undefined)} />);
            expect(screen.queryByRole('button', { name: /Core settings not confirmed yet/ })).toBeNull();
        });

        it('a standby is told nothing: the main server confirms', () => {
            render(<HomeScreen {...defaultProps} viewer={OWNER} nodeData={read as any} diag={diag} shape={{ ...baseShape(UNLOCKED), standby: true }} />);
            expect(screen.queryByRole('button', { name: /Core settings not confirmed yet/ })).toBeNull();
        });
    });

    describe('Node version display', () => {
        it('renders the real version when provided, and never a hard-coded literal', () => {
            render(<HomeScreen {...defaultProps} version="1.2.28" />);
            expect(screen.getByText('v1.2.28')).toBeInTheDocument();
            expect(screen.queryByText(/1\.4\.2/)).not.toBeInTheDocument();
        });

        it('shows nothing rather than a number when version is omitted or empty', () => {
            for (const v of [undefined, null, ''] as (string | undefined | null)[]) {
                const { unmount } = render(<HomeScreen {...defaultProps} version={v} />);
                expect(screen.queryByText(/v\d+\.\d+\.\d+/)).not.toBeInTheDocument();
                expect(screen.queryByText(/1\.4\.2/)).not.toBeInTheDocument();
                unmount();
            }
        });
    });
});

