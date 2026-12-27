import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MembersModule } from './MembersModule';
import { freezeNodeUser } from '../../lib/node-client';

/**
 * The owner's list of flags (Marty, 4 Nov): each reads in words, never as its raw type; a flag that shows real harm opens a
 * window that offers Freeze, one that does not, does not.
 */

const KEY_A = 'aa11bb22cc33dd44ee55ff6677889900aa11bb22';
const KEY_B = 'bb22cc33dd44ee55ff6677889900aa11bb22cc33';

function nodeData(flags: Array<Record<string, unknown>>) {
    return {
        members: [
            { publicKey: KEY_A, name: 'Alder', tier: 'Resident', platform: 'ios' },
            { publicKey: KEY_B, name: 'Birch', tier: 'Resident', platform: 'android' },
        ],
        profiles: [
            { publicKey: KEY_A, name: 'Alder' },
            { publicKey: KEY_B, name: 'Birch' },
        ],
        posts: [],
        health: { healthScore: 98, flags },
        reports: [],
    };
}

const branch = { type: 'isolated_branch', severity: 'warning', description: 'A branch of 1 invited member who only trades with each other', members: [KEY_A] };
const wash = { type: 'wash_trading', severity: 'alert', description: 'Wash trading detected: Alder and Birch', members: [KEY_A, KEY_B] };

afterEach(() => vi.unstubAllGlobals());

describe('MembersModule flags', () => {
    it('a flag is an alert, counts every flag, and reads in words, not as its raw type', () => {
        render(<MembersModule nodeData={nodeData([branch, wash])} nodeDataLoading={false} onRefresh={vi.fn()} />);
        expect(screen.getByText(/Active Security Alerts & Abuse Radar \(2\)/)).toBeInTheDocument();
        expect(screen.getByText('ACTION REQUIRED')).toBeInTheDocument();
        expect(screen.getByText('Two members trading Beans back and forth')).toBeInTheDocument();
        expect(screen.getByText('A branch of invited members who only trade with each other')).toBeInTheDocument();
        expect(document.body.textContent).not.toContain('wash_trading');
        expect(document.body.textContent).not.toContain('isolated_branch');
    });

    it('a flag with nothing to freeze opens a window by name that offers Dismiss only', () => {
        render(<MembersModule nodeData={nodeData([branch])} nodeDataLoading={false} onRefresh={vi.fn()} />);
        fireEvent.click(screen.getByRole('button', { name: 'Review' }));
        expect(screen.getByText('Members involved (1)')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Dismiss Flag' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Freeze/ })).not.toBeInTheDocument();
        expect(document.body.textContent).not.toContain(KEY_A);
    });

    it('a freeze the node refuses is said in the window, and nobody it refused shows as frozen (Marty, 14 Nov 2026)', async () => {
        // Through the real freezeNodeUser, against the node's own 403 body for Alder (the deciding review of #3121: a mock
        // that threw the words itself hid that the window said "HTTP 403: Forbidden").
        vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes(`/users/${KEY_A}/freeze`)
            ? new Response(JSON.stringify({ error: 'Only an owner can freeze or unfreeze an owner.', code: 'owner_only' }), { status: 403, statusText: 'Forbidden' })
            : new Response(JSON.stringify({ success: true, frozen: true }), { status: 200 })));
        const onFreezeUser = vi.fn((pk: string, freeze: boolean) => freezeNodeUser('https://riverbend.example.org', pk, freeze, 'session').then(() => {}));
        render(<MembersModule nodeData={nodeData([wash])} nodeDataLoading={false} onRefresh={vi.fn()} onFreezeUser={onFreezeUser} />);
        fireEvent.click(screen.getByRole('button', { name: 'Review' }));
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Freeze Accounts/ })); });
        expect(onFreezeUser).toHaveBeenCalledTimes(2);
        expect(screen.getByRole('alert')).toHaveTextContent('Only an owner can freeze or unfreeze an owner.');
        expect(screen.queryByText('Member access rights frozen. Moderation event logged.')).not.toBeInTheDocument();
    });

    it("a member's row, and a report about them, say how many members blocked them; the reader's own row and one nobody blocked say nothing (slice R3)", () => {
        const data = nodeData([]) as any;
        const base = data.members[0];
        data.members = [
            { ...base, publicKey: KEY_A, callsign: 'Sam', blockedByCount: 3 },
            { ...base, publicKey: 'e1'.repeat(32), callsign: 'Robin', blockedByCount: 0 },
            { ...base, publicKey: 'e2'.repeat(32), callsign: 'The reader' },
        ];
        data.reports = [{ id: 'r1', targetPubkey: KEY_A, reason: 'Pushy at pickup', status: 'pending', blockedByCount: 3 }];
        render(<MembersModule nodeData={data} nodeDataLoading={false} onRefresh={vi.fn()} />);
        expect(screen.getAllByTestId('blocked-by').map(e => e.textContent)).toEqual(['Blocked by 3 members', 'Blocked by 3 members']);
    });

    it('a real flag opens a window that offers Freeze', () => {
        render(<MembersModule nodeData={nodeData([wash])} nodeDataLoading={false} onRefresh={vi.fn()} />);
        fireEvent.click(screen.getByRole('button', { name: 'Review' }));
        expect(screen.getByRole('button', { name: /Freeze Accounts/ })).toBeInTheDocument();
        expect(screen.getByText('Members involved (2)')).toBeInTheDocument();
    });
});
