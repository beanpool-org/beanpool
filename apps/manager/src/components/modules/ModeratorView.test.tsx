import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { App } from '../../App';
import { ModeratorView } from './ModeratorView';
import { sectionTargetFor } from '../../lib/key-session';
import { setKeySessionCsrfToken, type ListedReport } from '../../lib/node-client';
import { POST_ON_HOLD_WORDS } from '../../lib/post-on-hold-words';

/**
 * A moderator's Settings: Reports and nothing else (Marty's decision, 2026-09-19).
 * The node refuses their session everywhere else (server: test-moderator-routes.ts); this checks the screen offers
 * only what that session can do, that no link reaches anything else, and that the manual is theirs.
 */

const MOD = 'cd'.repeat(32);
const TOKEN = 'a'.repeat(64);

const REPORTS: ListedReport[] = [
    {
        id: 'r-post', reason: 'Selling something dodgy', createdAt: '2026-09-19T10:00:00Z', outcome: 'open',
        reporterCallsign: 'Rita', postId: 'p1', postTitle: 'Cheap phones', postDescription: 'No questions asked',
        postAuthorCallsign: 'Oscar', postRemoved: false, pulseItem: null,
    },
    {
        id: 'r-pulse', reason: 'Spam channel', createdAt: '2026-09-19T11:00:00Z', outcome: 'open',
        reporterCallsign: 'Rita', postId: null, pulseItem: { title: 'Buy now', platform: 'youtube', url: 'https://example.com/v', removed: false },
    },
    {
        id: 'r-member', reason: 'Rude in chat', createdAt: '2026-09-19T12:00:00Z', outcome: 'open',
        reporterCallsign: 'Rita', targetCallsign: 'Oscar', postId: null, pulseItem: null,
    },
];

type Call = { url: string; method: string; body: any };
let calls: Call[];

function reply(status: number, body: unknown) {
    return { ok: status >= 200 && status < 300, status, json: async () => body, headers: new Headers() } as unknown as Response;
}

function mockNode(opts: { role?: 'moderator' | 'admin' } = {}) {
    calls = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method || 'GET').toUpperCase();
        let body: any = undefined;
        try { body = init?.body ? JSON.parse(String(init.body)) : undefined; } catch { /* not json */ }
        calls.push({ url, method, body });
        if (url.includes('/api/local/admin/auth/exchange')) {
            return reply(200, { success: true, memberPubkey: MOD, role: opts.role ?? 'moderator', csrfToken: 'csrf-mod' });
        }
        if (url.includes('/api/local/community-info')) return reply(200, { communityName: 'Mullum' });
        if (url.includes('/api/local/admin/reports?')) {
            const status = new URL(url, 'http://x').searchParams.get('status');
            const list = status === 'open' || status === 'all' ? REPORTS : [];
            return reply(200, { success: true, reports: list, total: list.length, pendingCount: REPORTS.length });
        }
        if (/\/api\/local\/admin\/reports\/[^/]+\/(action|dismiss)/.test(url)) return reply(200, { success: true });
        // A forum post hidden while moderators look: a moderator's route (server: admin-auth.ts MODERATOR_ROUTES).
        if (/\/api\/local\/admin\/forum\/posts\/[^/]+\/restore/.test(url)) return reply(200, { success: true });
        // Anything else a moderator's screen asked for would be refused by the node.
        return reply(403, { error: 'Moderators can review reports and remove reported posts only', moderator: true });
    }));
}

function setHash(hash: string) {
    window.history.replaceState(null, '', `/settings${hash}`);
}

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    setKeySessionCsrfToken(null);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    setHash('');
});

async function renderAppAs(hash: string, role: 'moderator' | 'admin' = 'moderator') {
    mockNode({ role });
    setHash(hash);
    await act(async () => { render(<App isFleetMode={false} />); });
    if (role === 'moderator') await screen.findByTestId('moderator-view');
}

describe('moderator Settings (App)', () => {
    it('marks a child-safety report and keeps the node\'s order, which lists those first (the follow-up to #1895)', async () => {
        const first = { ...REPORTS[2], id: 'r-child', reason: 'Child safety: messages to my daughter', childSafety: true };
        REPORTS.unshift(first as typeof REPORTS[number]);
        try {
            await renderAppAs(`#handoff=${TOKEN}`);
            await waitFor(() => expect(screen.getAllByTestId('moderator-report')).toHaveLength(4));
            const cards = screen.getAllByTestId('moderator-report');
            expect(within(cards[0]).getByTestId('child-safety-badge')).toHaveTextContent('Child safety');
            expect(within(cards[0]).getByText(/Reported by Rita/)).toBeInTheDocument();
            for (const c of cards.slice(1)) expect(within(c).queryByTestId('child-safety-badge')).toBeNull();
            expect(screen.getAllByTestId('child-safety-badge')).toHaveLength(1);
        } finally {
            REPORTS.shift();
        }
    });

    it('says how many members blocked the member a report is about, never who (slice R3)', async () => {
        const kept = REPORTS[2];
        REPORTS[2] = { ...kept, blockedByCount: 1 };
        try {
            await renderAppAs(`#handoff=${TOKEN}`);
            await waitFor(() => expect(screen.getAllByTestId('moderator-report')).toHaveLength(3));
            const lines = screen.getAllByTestId('blocked-by');
            expect(lines).toHaveLength(1);
            expect(lines[0]).toHaveTextContent(/^Blocked by 1 member$/);
            expect(within(screen.getAllByTestId('moderator-report')[2]).getByTestId('blocked-by')).toBe(lines[0]);
        } finally {
            REPORTS[2] = kept;
        }
    });

    it('signed in as a moderator, Settings shows only Reports, and the top bar says Moderator', async () => {
        await renderAppAs(`#handoff=${TOKEN}`);
        expect(screen.getByText('Moderator')).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 1, name: /Reports/ })).toBeInTheDocument();
        await waitFor(() => expect(screen.getAllByTestId('moderator-report')).toHaveLength(3));

        // No other section, sub-tab or menu exists — not disabled, absent.
        for (const name of [/home/i, /people & safety/i, /shared projects & economy/i, /bulletin & news/i, /appliance & data/i, /^menu$/i,
            /members/i, /invites/i, /owners & admins/i, /backups/i, /escrow disputes/i, /announcements/i]) {
            expect(screen.queryByRole('button', { name })).toBeNull();
        }
        expect(screen.queryByText(/Prune Stale Posts/i)).toBeNull();
        expect(screen.queryByText(/Action Required/i)).toBeNull();

        // Once signed in, it never asks the node for anything but the reports, and the digest of accounts that joined
        // together, a moderator route (admin-auth.ts MODERATOR_ROUTES; on a local community the node answers 404 and the
        // screen shows nothing of it). (The page's first polls go out as it loads, before the sign-in finishes, with no
        // session at all, as they do for everyone; the node refuses them.)
        const signedInAt = calls.length;
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Refresh' })); });
        await act(async () => { await new Promise(r => setTimeout(r, 50)); });
        const asked = calls.slice(signedInAt).map(c => new URL(c.url, 'http://x').pathname);
        expect(asked).toContain('/api/local/admin/reports');
        expect(asked, 'Refresh reads the request limits too').toContain('/api/local/admin/members/request-limits');
        const outside = asked.filter(p => !['/api/local/admin/members/request-limits', '/api/local/admin/auth/exchange', '/api/local/community-info', '/api/local/admin/reports', '/api/local/admin/bursts'].includes(p));
        expect(outside).toEqual([]);
    });

    it.each(['disputes', 'decisions', 'home', 'moderation'])('a link to section=%s lands on Reports', async (section) => {
        localStorage.setItem('bp_settings_active_tab', 'appliance');
        await renderAppAs(`#handoff=${TOKEN}&section=${section}`);
        expect(screen.getByRole('heading', { level: 1, name: /Reports/ })).toBeInTheDocument();
        expect(screen.queryByText(/Escrow Disputes/i)).toBeNull();
        expect(screen.queryByText(/Backups & Restore/i)).toBeNull();
    });

    it('an admin still gets the full Settings (the moderator view is for moderators only)', async () => {
        await renderAppAs(`#handoff=${TOKEN}`, 'admin');
        await waitFor(() => expect(screen.getAllByRole('button', { name: /people & safety/i }).length).toBeGreaterThan(0));
        expect(screen.queryByTestId('moderator-view')).toBeNull();
    });

    it('the Manual shows the moderator pages only', async () => {
        await renderAppAs(`#handoff=${TOKEN}`);
        fireEvent.click(screen.getByRole('button', { name: 'Manual' }));
        const dialog = await screen.findByRole('dialog', { name: 'Operator manual' });
        const titles = within(dialog).getAllByRole('button').map(b => b.textContent || '');
        expect(titles.some(t => /Reports and takedowns/i.test(t))).toBe(true);
        expect(titles.some(t => /Signing in/i.test(t))).toBe(true);
        expect(titles.some(t => /Backups/i.test(t))).toBe(false);
        expect(titles.some(t => /Disputes/i.test(t))).toBe(false);
        // Search finds nothing outside them either.
        fireEvent.change(within(dialog).getByPlaceholderText('Search the manual'), { target: { value: 'backup' } });
        const results = within(dialog).queryAllByRole('button').map(b => b.textContent || '');
        expect(results.some(t => /Backups and replicas/i.test(t))).toBe(false);
    });
});

describe('sectionTargetFor', () => {
    it('sends a moderator to Reports whatever the link says, and an admin where it says', () => {
        for (const s of ['home', 'moderation', 'disputes', 'decisions', null] as const) {
            expect(sectionTargetFor('moderator', s)).toEqual({ tab: 'people', subTab: 'moderation' });
        }
        expect(sectionTargetFor('admin', 'disputes')).toEqual({ tab: 'economy', subTab: 'disputes' });
        expect(sectionTargetFor('owner', null)).toBeNull();
    });
});

describe('ModeratorView report actions', () => {
    async function renderView() {
        mockNode();
        await act(async () => {
            render(<ModeratorView nodeUrl="https://mullum.example" communityName="Mullum" onLogout={() => {}} />);
        });
        await waitFor(() => expect(screen.getAllByTestId('moderator-report')).toHaveLength(3));
        return screen.getAllByTestId('moderator-report');
    }
    const posted = (suffix: string) => calls.filter(c => c.method === 'POST' && c.url.endsWith(suffix));

    it('takes a reported post down with the reason the author reads', async () => {
        const [postCard] = await renderView();
        expect(within(postCard).getByText('Cheap phones')).toBeInTheDocument();
        expect(within(postCard).getByText('No questions asked')).toBeInTheDocument();
        fireEvent.click(within(postCard).getByRole('button', { name: 'Remove the post' }));
        fireEvent.change(within(postCard).getByRole('combobox'), { target: { value: 'spam' } });
        await act(async () => { fireEvent.click(within(postCard).getByRole('button', { name: 'Remove it' })); });
        const sent = posted('/reports/r-post/action');
        expect(sent).toHaveLength(1);
        expect(sent[0].body).toMatchObject({ deletePost: true, removePulseItem: false, reasonCategory: 'spam' });
        expect(sent[0].body.suspendUser).toBeUndefined();
    });

    it('takes a reported Pulse item off the Pulse', async () => {
        const [, pulseCard] = await renderView();
        await act(async () => { fireEvent.click(within(pulseCard).getByRole('button', { name: 'Remove from the Pulse' })); });
        expect(posted('/reports/r-pulse/action')[0].body).toMatchObject({ deletePost: false, removePulseItem: true });
    });

    it('marks a member report handled, or dismisses a report; never offers to suspend', async () => {
        const [postCard, , memberCard] = await renderView();
        expect(screen.queryByRole('button', { name: /suspend|freeze/i })).toBeNull();
        await act(async () => { fireEvent.click(within(memberCard).getByRole('button', { name: 'Mark handled' })); });
        expect(posted('/reports/r-member/action')[0].body).toMatchObject({ deletePost: false, removePulseItem: false });
        await act(async () => { fireEvent.click(within(postCard).getByRole('button', { name: 'Dismiss (keep the post)' })); });
        expect(posted('/reports/r-post/dismiss')).toHaveLength(1);
    });

    it('says a post on hold is on its way out, and offers no "keep the post"', async () => {
        const held = {
            id: 'r-held', reason: 'Child safety: a false alarm', createdAt: '2026-11-02T09:00:00Z', outcome: 'open', reporterCallsign: 'Rita',
            postId: 'p-held', postTitle: 'On hold', postDescription: 'Taken down by an assistant', postAuthorCallsign: 'Oscar',
            postRemoved: false, postOnHold: true, pulseItem: null,
        };
        const closed = { ...held, id: 'r-held-closed', outcome: 'dismissed' };
        REPORTS.push(held as typeof REPORTS[number], closed as typeof REPORTS[number]);
        try {
            mockNode();
            await act(async () => {
                render(<ModeratorView nodeUrl="https://mullum.example" communityName="Mullum" onLogout={() => {}} />);
            });
            await waitFor(() => expect(screen.getAllByTestId('moderator-report')).toHaveLength(5));
            const cards = screen.getAllByTestId('moderator-report');
            const [postCard, heldCard, closedCard] = [cards[0], cards[3], cards[4]];
            expect(within(heldCard).getByText(/Post by Oscar · on hold/)).toBeInTheDocument();
            expect(within(heldCard).getByTestId('post-on-hold').textContent).toMatch(/^On hold: .*Dismissing this report doesn't bring it back or stop its removal: only an owner or admin can put it back\.$/);
            // A moderator can still act on what they read: removing it stays open to them.
            expect(within(heldCard).getByRole('button', { name: 'Remove the post' })).toBeInTheDocument();
            expect(within(heldCard).queryByRole('button', { name: /keep the post/ })).toBeNull();
            await act(async () => { fireEvent.click(within(heldCard).getByRole('button', { name: 'Dismiss' })); });
            expect(posted('/reports/r-held/dismiss')).toHaveLength(1);
            // A report already closed offers nothing, so it needs no warning; a post that is up is as it was.
            expect(within(closedCard).queryByTestId('post-on-hold')).toBeNull();
            expect(within(postCard).queryByTestId('post-on-hold')).toBeNull();
            expect(within(postCard).getByRole('button', { name: 'Dismiss (keep the post)' })).toBeInTheDocument();
        } finally {
            REPORTS.splice(-2, 2);
        }
    });

    it('names a reported forum post by its topic, removes it with a reason, and restores it while hidden (the forum\'s slice F2)', async () => {
        const forum: ListedReport = {
            id: 'r-forum', reason: 'Spam or a scam', createdAt: '2026-11-14T09:00:00Z', outcome: 'open', reporterCallsign: 'Rita',
            postId: null, pulseItem: null, targetForumPostId: 'fp-1', restorable: true,
            forumPost: { id: 'fp-1', topicId: 'ft-1', topicTitle: 'Seed swap ideas', number: 2, words: 'Buy my seeds at a link', writerName: 'Oscar', hidden: true, removed: false },
        };
        REPORTS.push(forum);
        try {
            mockNode();
            await act(async () => {
                render(<ModeratorView nodeUrl="https://riverside.example.org" communityName="Riverside" onLogout={() => {}} />);
            });
            await waitFor(() => expect(screen.getAllByTestId('moderator-report')).toHaveLength(4));
            const card = screen.getAllByTestId('moderator-report')[3];
            expect(within(card).getByText(/Forum reply by Oscar · hidden while moderators look/)).toBeInTheDocument();
            expect(within(card).getByText('Seed swap ideas')).toBeInTheDocument();
            expect(within(card).getByText('Buy my seeds at a link')).toBeInTheDocument();
            await act(async () => { fireEvent.click(within(card).getByRole('button', { name: 'Restore (show it again)' })); });
            expect(posted('/forum/posts/fp-1/restore')).toHaveLength(1);
            fireEvent.click(within(screen.getAllByTestId('moderator-report')[3]).getByRole('button', { name: 'Remove the post' }));
            const again = screen.getAllByTestId('moderator-report')[3];
            fireEvent.change(within(again).getByRole('combobox'), { target: { value: 'spam' } });
            await act(async () => { fireEvent.click(within(again).getByRole('button', { name: 'Remove it' })); });
            expect(posted('/reports/r-forum/action')[0].body).toMatchObject({ deletePost: true, reasonCategory: 'spam' });
        } finally {
            REPORTS.splice(-1, 1);
        }
    });

    it('says a forum post on hold is on hold, not hidden while moderators look, and that dismissing does not bring it back', async () => {
        const held: ListedReport = {
            id: 'r-forum-held', reason: 'Child safety', createdAt: '2026-11-14T09:00:00Z', outcome: 'open', reporterCallsign: 'Rita',
            postId: null, pulseItem: null, targetForumPostId: 'fp-2', postOnHold: true, restorable: false,
            forumPost: { id: 'fp-2', topicId: 'ft-2', topicTitle: 'Taken down by an assistant', number: 1, words: 'Words', writerName: 'Oscar', hidden: true, removed: false, onHold: true },
        };
        REPORTS.push(held);
        try {
            mockNode();
            await act(async () => {
                render(<ModeratorView nodeUrl="https://riverside.example.org" communityName="Riverside" onLogout={() => {}} />);
            });
            await waitFor(() => expect(screen.getAllByTestId('moderator-report')).toHaveLength(4));
            const card = screen.getAllByTestId('moderator-report')[3];
            expect(within(card).getByText(/Forum topic by Oscar · on hold/)).toBeInTheDocument();
            expect(within(card).queryByText(/hidden while moderators look/)).toBeNull();
            expect(within(card).getByTestId('post-on-hold')).toHaveTextContent(POST_ON_HOLD_WORDS);
            expect(within(card).queryByRole('button', { name: /keep the post/ })).toBeNull();
            // "Only an owner or admin can put it back" is true here: the node refuses a moderator's restore (restorable false), so no Restore.
            expect(within(card).queryByRole('button', { name: /Restore/ })).toBeNull();
        } finally {
            REPORTS.splice(-1, 1);
        }
    });

    it('draws Restore exactly when the node says this moderator may restore the post, whatever else the post says (#3239 round 3)', async () => {
        // The node decides who may restore once (server: routes/admin.ts restoreAnswer, its table in test-mcp-takedown.ts); the card only follows it.
        const cell = (id: string, number: number, restorable: boolean | undefined, onHold: boolean): ListedReport => ({
            id: `r-${id}`, reason: 'Spam or a scam', createdAt: '2026-11-16T09:00:00Z', outcome: 'open', reporterCallsign: 'Rita',
            postId: null, pulseItem: null, targetForumPostId: id, postOnHold: onHold, ...(restorable === undefined ? {} : { restorable }),
            forumPost: { id, topicId: `t-${id}`, topicTitle: `Topic ${id}`, number, words: 'Words', writerName: 'Oscar', hidden: true, removed: false, onHold },
        });
        const cells = [cell('fp-a', 1, true, false), cell('fp-b', 2, true, false), cell('fp-c', 1, false, true), cell('fp-d', 2, false, true), cell('fp-e', 2, undefined, false)];
        REPORTS.push(...cells);
        try {
            mockNode();
            await act(async () => {
                render(<ModeratorView nodeUrl="https://riverside.example.org" communityName="Riverside" onLogout={() => {}} />);
            });
            await waitFor(() => expect(screen.getAllByTestId('moderator-report')).toHaveLength(3 + cells.length));
            const shown = screen.getAllByTestId('moderator-report').slice(3).map((c) => !!within(c).queryByRole('button', { name: 'Restore (show it again)' }));
            expect(shown).toEqual(cells.map((c) => c.restorable === true));
        } finally {
            REPORTS.splice(-cells.length, cells.length);
        }
    });

    it('opens a group chat message reported with its key, verified, and offers handled or dismiss only', async () => {
        const message = {
            id: 'r-message', reason: 'Offensive content', createdAt: '2026-10-25T09:00:00Z', outcome: 'open', reporterCallsign: 'Rita',
            targetCallsign: 'Oscar', postId: null, pulseItem: null, targetMessageId: 'm-1',
            groupMessage: { groupId: 'g-1', groupName: 'Garden Crew', photo: false, removed: false },
        };
        REPORTS.push(message as typeof REPORTS[number]);
        try {
            mockNode();
            const answer = vi.fn(async (input: string, init?: RequestInit) => {
                calls.push({ url: String(input), method: (init?.method || 'GET').toUpperCase(), body: undefined });
                return reply(200, { success: true, message: {
                    id: 'm-1', groupId: 'g-1', groupName: 'Garden Crew', authorPubkey: 'ab'.repeat(32), authorCallsign: 'Oscar',
                    signer: 'ab'.repeat(32), sentAt: '2026-10-25T08:00:00Z', editedAt: null,
                    words: { state: 'verified', text: 'You lot are useless' }, photo: null,
                } });
            });
            const nodeFetch = (globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>);
            vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => (/\/reports\/r-message\/message$/.test(String(input)) ? answer(input, init) : nodeFetch(input, init))));
            await act(async () => {
                render(<ModeratorView nodeUrl="https://mullum.example" communityName="Mullum" onLogout={() => {}} />);
            });
            await waitFor(() => expect(screen.getAllByTestId('moderator-report')).toHaveLength(4));
            const card = screen.getAllByTestId('moderator-report')[3];
            expect(await within(card).findByText('You lot are useless')).toBeInTheDocument();
            expect(within(card).getByText('Verified')).toBeInTheDocument();
            expect(within(card).getByText(/Group chat message · Garden Crew · from Oscar/)).toBeInTheDocument();
            expect(within(card).queryByText(/A report about a member/)).toBeNull();
            expect(answer).toHaveBeenCalledTimes(1);
            expect(within(card).queryByRole('button', { name: /Remove/ })).toBeNull();
            await act(async () => { fireEvent.click(within(card).getByRole('button', { name: 'Mark handled' })); });
            expect(posted('/reports/r-message/action')[0].body).toMatchObject({ deletePost: false, removePulseItem: false });
            // The other cards never ask for a message.
            const asked = calls.filter(c => c.url.includes('/message')).map(c => c.url);
            expect(asked).toHaveLength(1);
            expect(asked[0]).toMatch(/\/api\/local\/admin\/reports\/r-message\/message$/);
        } finally {
            REPORTS.pop();
        }
    });

    it('shows a complaint from another community by its community, never its reporter, and opens its words (X5)', async () => {
        const complaint = {
            id: 'r-complaint', reason: 'offensive content', createdAt: '2026-11-15T09:00:00Z', outcome: 'open', reporterCallsign: 'riverside.example',
            targetCallsign: 'Oscar', postId: null, pulseItem: null, targetMessageId: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b',
            groupMessage: null, directMessage: null, fromAnotherCommunity: { from: 'riverside.example' },
        };
        REPORTS.push(complaint as typeof REPORTS[number]);
        try {
            mockNode();
            const answer = vi.fn(async (input: string, init?: RequestInit) => {
                calls.push({ url: String(input), method: (init?.method || 'GET').toUpperCase(), body: undefined });
                return reply(200, { success: true, message: {
                    kind: 'complaint', id: complaint.targetMessageId, from: 'riverside.example', authorPubkey: 'ab'.repeat(32), authorCallsign: 'Oscar',
                    signedAt: '2026-11-15T08:00:00Z', words: { state: 'reported', text: 'You lot are useless' },
                } });
            });
            const nodeFetch = (globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>);
            vi.stubGlobal('fetch', vi.fn((input: string, init?: RequestInit) => (/\/reports\/r-complaint\/message$/.test(String(input)) ? answer(input, init) : nodeFetch(input, init))));
            await act(async () => {
                render(<ModeratorView nodeUrl="https://riverside.example" communityName="Riverside" onLogout={() => {}} />);
            });
            await waitFor(() => expect(screen.getAllByTestId('moderator-report')).toHaveLength(4));
            const card = screen.getAllByTestId('moderator-report')[3];
            expect(within(card).getByText(/From another community, riverside\.example/)).toBeInTheDocument();
            expect(await within(card).findByText('You lot are useless')).toBeInTheDocument();
            expect(within(card).getByText(/A message Oscar sent to riverside\.example/)).toBeInTheDocument();
            expect(within(card).getByText(/Who reported it isn't shown/)).toBeInTheDocument();
            expect(within(card).queryByText(/Reported by/)).toBeNull();
            expect(within(card).queryByTestId('reported-group-message')).toBeNull();
            expect(calls.filter(c => c.url.includes('/message')).map(c => c.url)).toEqual([expect.stringMatching(/\/reports\/r-complaint\/message$/)]);
        } finally {
            REPORTS.pop();
        }
    });

    it('filters by outcome and shows the open count', async () => {
        await renderView();
        expect(screen.getByRole('button', { name: 'Open (3)' })).toHaveAttribute('aria-pressed', 'true');
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Handled' })); });
        await waitFor(() => expect(calls.some(c => c.url.includes('status=actioned'))).toBe(true));
        expect(await screen.findByText('No reports here.')).toBeInTheDocument();
    });
});
