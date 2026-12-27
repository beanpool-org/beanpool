/**
 * The web chat list is the phone's (slice CH2, DESIGN-chat-whatsapp-2612-fable.md §4): each row has the time of its newest
 * line, its unread count on the right and the line's kind; one tool row with search, "Filter and sort", Contacts and New
 * message; "Unread only" and "Friends Only"; and an empty list that offers Browse Market.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { rowTime } from '@beanpool/core';
import { MessagesPage } from './MessagesPage';
import { resetChatListSendsForTest } from '../lib/chat-list-order';
import { resetPendingChatLinesForTest, sendChatLine } from '../lib/pending-chat-lines';
import type { BeanPoolIdentity } from '../lib/identity';
import type { Conversation } from '../lib/api';

if (typeof window !== 'undefined' && window.HTMLElement) {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
}

vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../lib/blocklist', () => ({
    isUserBlocked: vi.fn(() => false), blockUser: vi.fn(), unblockUser: vi.fn(),
    getBlockedUsers: vi.fn(() => []), onBlocklistUpdated: vi.fn(() => () => {}),
}));
vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../components/ReportModal', () => ({ ReportModal: () => null }));

const state = vi.hoisted(() => ({ conversations: [] as unknown[], friends: [] as unknown[], txs: [] as unknown[] }));
vi.mock('../lib/api', () => ({
    getConversations: vi.fn(async () => ({ conversations: state.conversations, totalUnread: 0 })),
    getConversationMessages: vi.fn(async () => ({ conversation: null, messages: [] })),
    getFriends: vi.fn(async () => state.friends),
    getMyMarketplaceTransactions: vi.fn(async () => state.txs),
    markConversationReadApi: vi.fn(async () => ({ success: true })),
    getMembers: vi.fn(async () => []),
    getGroupChat: vi.fn(async (groupId: string) => ({ conversation: (state.conversations as Array<{ id: string }>).find((c) => c.id === groupId), messages: [], canPost: true })),
    getGroupMembers: vi.fn(async () => []),
    groupKeysNet: { get: vi.fn(async () => new Response('{}', { status: 404 })), post: vi.fn(async () => new Response('{}', { status: 404 })) },
}));

const ME: BeanPoolIdentity = { publicKey: 'member-ana', privateKey: 'k', callsign: 'Ana', createdAt: '2026-01-01T00:00:00.000Z' };
const LINE_AT = new Date(Date.now() - 40 * 86_400_000).toISOString();
const MADE_AT = '2026-01-02T00:00:00.000Z';
const dm = (name: string, extra: Partial<Conversation> = {}): Conversation => ({
    id: `conv-${name}`, type: 'dm', name: null, participants: [ME.publicKey, `key-${name}`], createdBy: ME.publicKey,
    createdAt: MADE_AT, peerCallsign: name, unreadCount: 0, lastMessageAt: LINE_AT, lastMsgType: 'text',
    // As the node sends every chat: one per pair, on no listing (engine/messaging.ts createConversation).
    postId: null as unknown as undefined, ...extra,
});
const names = () => Array.from(screen.getByTestId('chat-list').children).map((row) => row.textContent ?? '');
const row = (name: string) => screen.getByText(name).closest('[data-testid="chat-list"] > *') as HTMLElement;
const open = async () => {
    const onNavigate = vi.fn();
    render(<MessagesPage identity={ME} onNavigate={onNavigate} />);
    await screen.findByTestId('chat-list');
    return onNavigate;
};
const sheet = () => screen.getByTestId('chat-filter-sheet');
const openSheet = () => fireEvent.click(screen.getByRole('button', { name: 'Filter and sort' }));

beforeEach(() => { vi.clearAllMocks(); resetChatListSendsForTest(); localStorage.clear(); state.friends = []; state.txs = []; });
afterEach(() => { cleanup(); });

describe('a row', () => {
    it("says the newest line's time, not when the chat was made, and the line's kind", async () => {
        state.conversations = [
            dm('Bo', { lastMsgType: 'image' }),
            dm('Cy', { lastMsgType: 'voice' }),
            dm('Di', { lastMsgType: 'removed' }),
            dm('Eve', { lastMsgType: 'system', lastSysType: 'ESCROW_CANCELLED' }),
            dm('Fay', { lastMsgType: 'text' }),
            dm('Gil', { lastMsgType: undefined, lastMessageAt: null }),
        ];
        await open();
        const lines: Array<[string, string]> = [
            ['Bo', '📷 Photo'], ['Cy', '🎤 Voice message'], ['Di', 'This message was deleted'],
            ['Eve', 'Deal cancelled. The Beans went back to the buyer.'], ['Fay', 'Message'], ['Gil', 'No messages yet'],
        ];
        for (const [name, words] of lines) expect(within(row(name)).getByTestId('chat-row-last-line').textContent, name).toBe(words);
        expect(within(row('Bo')).getByTestId('chat-row-time').textContent).toBe(rowTime(LINE_AT));
        expect(within(row('Gil')).getByTestId('chat-row-time').textContent).toBe('New');
    });

    it('carries its unread count beside the line, in the accent colour, grey when the chat is muted', async () => {
        state.conversations = [dm('Bo', { unreadCount: 2 }), dm('Cy', { unreadCount: 120, mute: { mutedUntil: null, always: true } }), dm('Di')];
        await open();
        expect(within(row('Bo')).getByTestId('chat-row-unread')).toHaveTextContent('2');
        expect(within(row('Bo')).getByTestId('chat-row-unread').style.background).toBe('var(--bp-accent-fill)');
        expect(within(row('Bo')).queryByTestId('chat-row-muted')).toBeNull();
        expect(within(row('Cy')).getByTestId('chat-row-unread')).toHaveTextContent('99+');
        expect(within(row('Cy')).getByTestId('chat-row-unread').style.background).toBe('var(--bg-hover)');
        expect(within(row('Cy')).getByRole('img', { name: 'muted' })).toBeInTheDocument();
        expect(within(row('Di')).queryByTestId('chat-row-unread')).toBeNull();
    });
});

describe("a row's one line, by what matters most", () => {
    const TRADE = { postId: 'post-9', buyerPublicKey: ME.publicKey, sellerPublicKey: 'key-Bo', amount_c: 500, createdAt: MADE_AT, ratedByBuyer: false, ratedBySeller: false };
    const failedLine = () => sendChatLine(
        { id: 'pending-1', conversationId: 'conv-Bo', owner: ME.publicKey, text: 'on my way', replyToId: null },
        async () => 'refused',
    );
    beforeEach(() => { resetPendingChatLinesForTest(); vi.spyOn(window, 'alert').mockImplementation(() => {}); state.conversations = [dm('Bo')]; });
    afterEach(() => { resetPendingChatLinesForTest(); vi.restoreAllMocks(); });

    it("a step of mine in a deal comes first, over a line that couldn't go", async () => {
        state.txs = [{ ...TRADE, id: 'tx-held', status: 'pending' }];
        failedLine();
        await open();
        expect(await within(row('Bo')).findByTestId('deal-action-chip')).toHaveTextContent('Release Beans (1)');
        expect(within(row('Bo')).queryByTestId('chat-row-not-delivered')).toBeNull();
    });

    it("a line that couldn't go comes over a review still to leave", async () => {
        state.txs = [{ ...TRADE, id: 'tx-done', status: 'completed', completedAt: MADE_AT }];
        await open();
        expect(await within(row('Bo')).findByText('Action Needed: Review Partner')).toBeInTheDocument();
        failedLine();
        expect(await within(row('Bo')).findByTestId('chat-row-not-delivered')).toHaveTextContent('! not delivered');
        expect(within(row('Bo')).queryByText('Action Needed: Review Partner')).toBeNull();
    });
});

describe('Back from a chat opened from elsewhere', () => {
    it('lands on the pane that lists it: a group chat on Groups', async () => {
        const group = { id: 'g-1', type: 'group_thread', name: 'Garden crew', participants: [ME.publicKey], createdBy: ME.publicKey, createdAt: MADE_AT };
        state.conversations = [group, dm('Bo')];
        render(<MessagesPage identity={ME} openConversationId="g-1" onConversationOpened={() => {}} />);
        fireEvent.click(await screen.findByTestId('chat-back'));
        expect(await screen.findByRole('button', { name: 'Groups' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByText('Garden crew')).toBeInTheDocument();
    });
});

describe('search and Filter and sort', () => {
    beforeEach(() => {
        state.conversations = [
            dm('Bo', { lastMessageAt: '2026-11-03T00:00:00Z' }),
            dm('Cy', { unreadCount: 1, lastMessageAt: '2026-11-02T00:00:00Z' }),
            dm('Di', { lastMessageAt: '2026-11-01T00:00:00Z' }),
        ];
        // Di and I hold two deals, one each way (5.50 together); Cy one of 5.00, on the same listing as Di's first; Bo none held.
        state.txs = [
            deal('Di', 300, { postId: 'post-1', postTitle: 'Lemons' }),
            deal('Cy', 500, { postId: 'post-1', postTitle: 'Lemons' }),
            deal('Di', 250, { postId: 'post-2', postTitle: 'Bike repair', buyerPublicKey: 'key-Di', sellerPublicKey: ME.publicKey }),
            deal('Bo', 900, { postTitle: 'Old ladder', status: 'completed', completedAt: MADE_AT, ratedByBuyer: true }),
            deal('Bo', 900, { postTitle: 'Tent', status: 'requested', postAuthorPublicKey: 'key-Bo' }),
        ];
    });
    let dealNo = 0;
    const deal = (name: string, amount_c: number, extra: Record<string, unknown> = {}) => ({
        id: `tx-${++dealNo}`, postId: 'post-9', postTitle: 'Something', status: 'pending', amount_c, createdAt: MADE_AT,
        buyerPublicKey: ME.publicKey, sellerPublicKey: `key-${name}`, ratedByBuyer: false, ratedBySeller: false, ...extra,
    });
    const order = () => names().map((text) => ['Bo', 'Cy', 'Di'].find((n) => text.includes(n)));

    it('search narrows by name and by listing title, and Clear shows all again', async () => {
        await open();
        const box = screen.getByRole('textbox', { name: 'Search chats, posts, partners' });
        // The deals come after the list does.
        for (const [typed, found] of [['lemo', ['Cy', 'Di']], ['BIKE', ['Di']]] as const) {
            fireEvent.change(box, { target: { value: typed } });
            await waitFor(() => expect(order(), typed).toEqual(found));
        }
        fireEvent.change(box, { target: { value: 'cy' } });
        expect(order()).toEqual(['Cy']);
        fireEvent.change(box, { target: { value: 'zzz' } });
        expect(screen.getByText('Nothing found')).toBeInTheDocument();
        const clear = screen.getByRole('button', { name: 'Clear search' });
        // A target a thumb can hit, as the tool row's other buttons are.
        expect(clear.style.width).toBe('44px');
        fireEvent.click(clear);
        expect(order()).toEqual(['Bo', 'Cy', 'Di']);
    });

    it('Unread only, the Unread sort and Reset Defaults', async () => {
        await open();
        openSheet();
        fireEvent.click(within(sheet()).getByRole('button', { name: '✉ Unread Only' }));
        expect(order()).toEqual(['Cy']);
        expect(screen.getByTestId('chat-filter-count')).toHaveTextContent('1');
        fireEvent.click(within(sheet()).getByRole('button', { name: 'Reset Defaults' }));
        fireEvent.click(within(sheet()).getByRole('button', { name: '✉ Unread' }));
        expect(order()).toEqual(['Cy', 'Bo', 'Di']);
        fireEvent.click(within(sheet()).getByRole('button', { name: '✕ Close' }));
        expect(screen.queryByTestId('chat-filter-sheet')).toBeNull();
    });

    it('Friends Only lists the chats with my friends', async () => {
        state.friends = [{ publicKey: 'key-Di' }];
        await open();
        openSheet();
        fireEvent.click(within(sheet()).getByRole('button', { name: '👫 Friends Only' }));
        await waitFor(() => expect(order()).toEqual(['Di']));
    });

    it.each([
        ['Beans: High', ['Di', 'Cy', 'Bo']],
        ['Beans: Low', ['Bo', 'Cy', 'Di']],
    ])('%s orders by all the Beans held between the two of us, on chats that name no listing', async (sort, expected) => {
        await open();
        // Di's two deals are read: the one I pay asks me to release it.
        await within(row('Di')).findByTestId('deal-action-chip');
        openSheet();
        fireEvent.click(within(sheet()).getByRole('button', { name: sort }));
        expect(order()).toEqual(expected);
    });
});

describe('an empty list', () => {
    it('says there are no conversations and offers the Market', async () => {
        state.conversations = [];
        const onNavigate = vi.fn();
        render(<MessagesPage identity={ME} onNavigate={onNavigate} />);
        expect(await screen.findByText('No conversations yet.')).toBeInTheDocument();
        // The `font` shorthand, set after it, would take the weight away.
        expect(screen.getByRole('button', { name: 'Browse Market' }).style.fontWeight).toBe('700');
        fireEvent.click(screen.getByRole('button', { name: 'Browse Market' }));
        expect(onNavigate).toHaveBeenCalledWith('marketplace');
    });
});

describe('a way in that names Groups', () => {
    it('opens the Groups pane', async () => {
        state.conversations = [{ id: 'g-1', type: 'group_thread', name: 'Garden crew', participants: [ME.publicKey], createdBy: ME.publicKey, createdAt: MADE_AT }];
        const taken = vi.fn();
        render(<MessagesPage identity={ME} openPane="groups" onPaneOpened={taken} />);
        expect(await screen.findByText('Garden crew')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Groups' })).toHaveAttribute('aria-pressed', 'true');
        // The picked pane is the bold one.
        expect(screen.getByRole('button', { name: 'Groups' }).style.fontWeight).toBe('800');
        expect(screen.getByRole('button', { name: 'Messages' }).style.fontWeight).toBe('600');
        expect(taken).toHaveBeenCalled();
    });
});
