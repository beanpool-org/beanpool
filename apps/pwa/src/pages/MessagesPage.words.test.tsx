/**
 * Talk on the web in the member's language (words S3, web sweep W1), as the phone's chats tab and chat screen: in the
 * pseudo-locale every word the page itself writes came through t(), a trade's lines in the phone's keys
 * (utils/chat-line-words.ts) included, and the times and dates are core's. What members wrote is shown as written:
 * names, messages, a group's and a listing's title.
 *
 * A group chat's notice and the other sentences the group chat's and the DMs' key code writes (lib/group-chat-lines.ts and
 * its neighbours) are translated by their English in lib/chat-line-words.ts, as the phone's utils/chat-line-words.ts does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MessagesPage } from './MessagesPage';
import type { BeanPoolIdentity } from '../lib/identity';
import { getFriends, getMemberCards, type ApiMessage, type Conversation, type MarketplaceTransaction } from '../lib/api';
import { isUserBlocked } from '../lib/blocklist';
import { memoryIndexedDB } from '../lib/memory-indexeddb';
import { resetGroupChatLockStoreForTest } from '../lib/group-chat-lock-store';
import { groupChatNotice } from '../lib/group-chat-lines';
import { backToEnglish, bracketed, bypassing, showIn, xx } from '../words-xx.test-support';
import { chooseAndShowLanguage } from '../lib/language';
import { useLanguage } from '../lib/useLanguage';
import { formatDate, rowTime } from '@beanpool/core';
import { webCatalog } from '../web-catalog.test-support';
import { messageArrow, messageOffers, openMessageMenu } from '../message-menu.test-support';
/** The ru words as the web app shows them: its own catalog, then core's (web-catalog.test-support.ts). */
const ruWords = webCatalog('ru');

if (typeof window !== 'undefined' && window.HTMLElement) window.HTMLElement.prototype.scrollIntoView = vi.fn();

vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../lib/blocklist', () => ({
    isUserBlocked: vi.fn(() => false), blockUser: vi.fn(), unblockUser: vi.fn(),
    getBlockedUsers: vi.fn(() => []), onBlocklistUpdated: vi.fn(() => () => {}),
}));
vi.mock('../lib/archetypes', () => ({ consumeChatPrefill: vi.fn(() => null) }));
vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../components/ReportModal', () => ({ ReportModal: () => null }));
vi.mock('../lib/e2e-crypto', async (importOriginal) => {
    const real = await importOriginal<typeof import('../lib/e2e-crypto')>();
    return {
        ...real,
        decodePlaintext: vi.fn((c: string) => c),
        openDmLine: vi.fn((p: { ciphertext: string }) => ({ text: p.ciphertext, format: 4, after: null, conversationId: '', moved: false })),
        checkDmThread: vi.fn(() => new Map()),
        isEncryptedNonce: vi.fn(() => false),
    };
});
// The community's info: a directory read whole ({}), or people asked for by name (membersOnDemand).
const info = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('../lib/visitor-lobby-gate', () => ({ communityInfoOnce: vi.fn(async () => info.value) }));

const state = vi.hoisted(() => ({ conversations: [] as unknown[], messages: {} as Record<string, unknown[]>, txs: [] as unknown[] }));
vi.mock('../lib/api', () => ({
    getNodeApiUrl: vi.fn(() => ''),
    getConversations: vi.fn(async () => ({ conversations: state.conversations, totalUnread: 0 })),
    getConversationMessages: vi.fn(async (id: string) => ({
        conversation: (state.conversations as Conversation[]).find(c => c.id === id), messages: state.messages[id] || [],
    })),
    getGroupChat: vi.fn(async (id: string) => ({
        conversation: (state.conversations as Conversation[]).find(c => c.id === id), messages: state.messages[id] || [], canPost: true,
    })),
    getGroupMembers: vi.fn(async () => []),
    groupKeysNet: { get: vi.fn(async () => new Response('{}', { status: 404 })), post: vi.fn(async () => new Response('{}', { status: 404 })) },
    getMembers: vi.fn(async () => [
        { publicKey: 'peer-pubkey', callsign: 'Bob', avatarUrl: 'https://example.test/bob.png', role: 'member' },
        { publicKey: 'other-pubkey', callsign: 'Charlie', avatarUrl: 'https://example.test/charlie.png', role: 'member' },
    ]),
    getMemberCards: vi.fn(async () => []),
    getFriends: vi.fn(async () => []),
    getMyMarketplaceTransactions: vi.fn(async () => state.txs),
    markConversationReadApi: vi.fn(async () => ({ success: true })),
    createConversationApi: vi.fn(),
    getEventChat: vi.fn(), postEventChatMessage: vi.fn(), removeEventChatMessage: vi.fn(),
    sendMessageApi: vi.fn(), editMessageApi: vi.fn(), toggleMessageReactionApi: vi.fn(), getMessageAttachmentApi: vi.fn(),
    completeMarketplaceTransaction: vi.fn(), cancelMarketplaceTransaction: vi.fn(),
    createGroup: vi.fn(),
}));

const me: BeanPoolIdentity = { publicKey: 'my-pubkey', privateKey: 'my-privkey', callsign: 'Alice', createdAt: '2026-09-14T00:00:00Z' };
const GROUP_ID = 'group-1';

const bobDm: Conversation = {
    id: 'conv-1', type: 'dm', name: null, participants: ['my-pubkey', 'peer-pubkey'], createdBy: 'my-pubkey',
    peerCallsign: 'Bob', peerAvatar: 'https://example.test/bob.png', unreadCount: 0, createdAt: '2026-10-14T09:00:00Z',
    peerLastReadAt: '2000-01-01T00:00:00Z', lastMessageAt: '2026-10-14T09:00:00Z', lastMsgType: 'text',
} as Conversation;
const tradeChat: Conversation = {
    id: 'conv-2', type: 'dm', name: null, participants: ['my-pubkey', 'other-pubkey'], createdBy: 'my-pubkey',
    peerCallsign: 'Charlie', peerAvatar: 'https://example.test/charlie.png', unreadCount: 2, createdAt: '2026-10-15T09:00:00Z',
    postId: 'post-2', postTitle: 'Sourdough loaf', postStatus: 'pending',
} as Conversation;
const garden: Conversation = {
    id: GROUP_ID, type: 'group_thread' as Conversation['type'], name: 'Garden crew', participants: ['my-pubkey', 'peer-pubkey', 'other-pubkey'],
    createdBy: 'my-pubkey', unreadCount: 0, createdAt: '2026-10-13T09:00:00Z',
} as Conversation;

/** A trade of `amount_c` whole hundredths of a Bean. */
const trade = (id: string, status: string, amount_c: number, rated: boolean): MarketplaceTransaction => ({
    id, postId: `post-${id}`, postTitle: 'Ladder', buyerPublicKey: 'my-pubkey', buyerCallsign: 'Alice', sellerPublicKey: 'peer-pubkey',
    sellerCallsign: 'Bob', amount_c, status, createdAt: '2026-10-14T00:00:00Z', completedAt: status === 'completed' ? '2026-10-14T00:00:00Z' : null,
    ratedByBuyer: rated, ratedBySeller: false,
} as MarketplaceTransaction);
const FINISHED = trade('tx-done', 'completed', 500, false);
const HELD = trade('tx-held', 'pending', 300, false);

const NOW = new Date().toISOString();
const line = (id: string, author: string, text: string, over: Partial<ApiMessage> = {}): ApiMessage => ({
    id, conversationId: 'conv-1', authorPubkey: author, ciphertext: text, nonce: '00000', type: 'text', timestamp: NOW, metadata: null, ...over,
} as ApiMessage);
const BOB_LINES: ApiMessage[] = [
    line('m1', 'peer-pubkey', 'Is the ladder still free?', {
        timestamp: new Date(Date.now() - 60_000).toISOString(),
        metadata: JSON.stringify({ reactions: [{ emoji: '👍', author: 'my-pubkey' }, { emoji: '❤️', author: 'peer-pubkey' }] }),
    }),
    line('m2', 'my-pubkey', 'Yes, come by Saturday', { metadata: JSON.stringify({ replyToId: 'm1' }), editedAt: NOW }),
    line('m3', 'SYSTEM', '', { type: 'system', systemType: 'ESCROW_FUNDED' as ApiMessage['systemType'], metadata: JSON.stringify({ amount_c: 500, postId: 'post-tx-done' }) }),
    line('m4', 'SYSTEM', '', {
        type: 'system', systemType: 'ESCROW_RELEASED' as ApiMessage['systemType'],
        metadata: JSON.stringify({ amount_c: 500, postId: 'post-tx-done', transactionId: 'tx-done', sellerPubkey: 'peer-pubkey' }),
    }),
    line('m5', 'peer-pubkey', '', { type: 'image' }),
];

/** What members wrote: their names, their messages, a group's name and a listing's title ('Ladder' is the deals' on the chat's strip). */
const OTHERS = ['Bob', 'Charlie', 'Garden crew', 'Sourdough loaf', 'Ladder', 'Is the ladder still free?', 'Yes, come by Saturday', 'Seeds are in'];

let said: string[] = [];
beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    resetGroupChatLockStoreForTest();
    localStorage.clear();
    info.value = {};
    state.conversations = [bobDm, tradeChat, garden];
    state.messages = { 'conv-1': BOB_LINES, 'conv-2': [], [GROUP_ID]: [line('g1', 'peer-pubkey', 'Seeds are in', { conversationId: GROUP_ID })] };
    state.txs = [FINISHED, HELD];
    said = [];
    vi.spyOn(window, 'confirm').mockImplementation((m?: string) => { said.push(String(m)); return false; });
    vi.spyOn(window, 'alert').mockImplementation((m?: unknown) => { said.push(String(m)); });
});
afterEach(() => { cleanup(); backToEnglish(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function openChat(id: string) {
    render(<MessagesPage identity={me} openConversationId={id} />);
    const composer = await screen.findByPlaceholderText(xx('Message...'));
    await act(async () => {});
    return composer;
}

const picture = () => new File([new Uint8Array(1)], 'shot.png', { type: 'image/png' });
const clipboardWith = (file: File) => ({ files: [file], items: [{ kind: 'file', type: file.type, getAsFile: () => file }], types: ['Files'] });

describe('Talk on the web in the pseudo-locale', () => {
    it('the list: rows, a deal on its pill, the date, the review prompt; then no conversations at all', async () => {
        await showIn('xx');
        render(<MessagesPage identity={me} />);
        // One line under a name: with a step of mine in a deal, the deal's chip; a review to leave shows once there is none.
        expect((await screen.findByTestId('deal-action-chip')).textContent).toContain(xx('Release Beans ({n})').replace('{n}', '1'));
        expect(screen.queryByText(xx('Action Needed: Review Partner'))).toBeNull();
        expect(bypassing(document.body, { others: OTHERS })).toEqual([]);
        cleanup();

        state.txs = [FINISHED];
        render(<MessagesPage identity={me} />);
        await screen.findByText(xx('Action Needed: Review Partner'));
        expect(screen.getByText(xx('HELD IN TRUST'))).toBeInTheDocument();
        expect(screen.getByRole('button', { name: xx('New message') })).toBeInTheDocument();
        // The second line of a row is its kind, or that there is none yet.
        expect(screen.getAllByText(xx('No messages yet')).length).toBeGreaterThan(0);
        expect(bracketed()).toBeGreaterThan(8);
        expect(bypassing(document.body, { others: OTHERS })).toEqual([]);
        cleanup();

        state.conversations = [];
        render(<MessagesPage identity={me} />);
        await screen.findByText(xx('No conversations yet.'));
        expect(screen.getByRole('button', { name: xx('Browse Market') })).toBeInTheDocument();
        expect(bypassing(document.body, { others: OTHERS })).toEqual([]);
    });

    it('a DM: lines, a trade\'s lines, the held deal, the confirms, a reaction, a reply, an edit and a pasted picture', async () => {
        await showIn('xx');
        const composer = await openChat('conv-1');
        await screen.findAllByText('Is the ladder still free?');
        await waitFor(() => expect(screen.getByTestId('dm-quote').textContent).toContain('Bob'));
        expect(document.body.textContent).toContain(xx('{n} Beans held in trust.').replace('{n}', '5'));
        expect(document.body.textContent).toContain(xx('Payment of {n} Beans released to the provider.').replace('{n}', '5'));
        expect(document.body.textContent).toContain(xx('🤝 {n} Beans held in trust').replace('{n}', '3'));
        expect(screen.getByRole('button', { name: xx('Rate your partner') })).toBeInTheDocument();
        await screen.findByText(xx('🔒 Image unavailable'));
        expect(bracketed()).toBeGreaterThan(15);
        expect(bypassing(document.body, { others: OTHERS })).toEqual([]);

        // The deal's two actions ask first, and Block on the app's own sheet, in the member's language.
        fireEvent.click(screen.getByRole('button', { name: xx('✅ Release Beans') }));
        fireEvent.click(screen.getByRole('button', { name: xx('Cancel') }));
        fireEvent.click(screen.getByRole('button', { name: xx('Chat menu') }));
        expect(bypassing(document.body, { others: OTHERS })).toEqual([]);
        fireEvent.click(within(screen.getByTestId('chat-menu')).getByRole('button', { name: xx('Block') }));
        expect(said).toEqual([
            xx('Release {n} Beans to the provider? This action is final.').replace('{n}', '3'),
            xx('Cancel this deal? The Beans held in trust go back to you.'),
        ]);
        const sheet = screen.getByTestId('member-sheet-block');
        expect(sheet.textContent).toContain(xx('Block {name}?').replace('{name}', 'Bob'));
        expect(bypassing(document.body, { others: OTHERS })).toEqual([]);
        fireEvent.click(within(sheet).getByRole('button', { name: xx('Cancel') }));

        // Bob's line's menu: the reactions, Reply, Copy, Report.
        const asked = screen.getAllByText('Is the ladder still free?').find((el) => el.closest('.bp-line') && !el.closest('[data-testid="dm-quote"]'))!;
        expect(messageArrow(asked)).toHaveAccessibleName(xx('Message menu'));
        const menu = openMessageMenu(asked);
        expect(within(menu).getByRole('button', { name: xx('React with {emoji}').replace('{emoji}', '😂') })).toBeInTheDocument();
        expect(within(menu).getByTestId('message-menu-copy').textContent).toBe(xx('Copy'));
        expect(within(menu).getByTestId('message-menu-report').textContent).toBe(xx('Report'));
        expect(bypassing(document.body, { others: OTHERS, said })).toEqual([]);

        fireEvent.click(within(menu).getByTestId('message-menu-reply'));
        expect(document.body.textContent).toContain(xx('Replying to {name}').replace('{name}', 'Bob'));
        expect(bypassing(document.body, { others: OTHERS })).toEqual([]);

        // The one line of mine that can still be edited.
        const editable = screen.getAllByTestId('chat-bubble').filter((b) => messageOffers(b).includes('edit'));
        expect(editable).toHaveLength(1);
        const mine = openMessageMenu(editable[0]);
        expect(within(mine).getByTestId('message-menu-edit').textContent).toBe(xx('Edit'));
        expect(bypassing(document.body, { others: OTHERS })).toEqual([]);
        fireEvent.click(within(mine).getByTestId('message-menu-edit'));
        expect(screen.getByText(xx('Editing message'))).toBeInTheDocument();
        expect(composer).toHaveAttribute('placeholder', xx('Edit message...'));
        expect(bypassing(document.body, { others: OTHERS })).toEqual([]);
        fireEvent.click(screen.getByRole('button', { name: xx('Cancel edit') }));

        fireEvent.paste(composer, { clipboardData: clipboardWith(picture()) });
        const preview = await screen.findByTestId('chat-image-preview');
        expect(preview.textContent).toContain(xx('Send this picture?'));
        expect(bypassing(document.body, { others: OTHERS })).toEqual([]);
    });

    it('a DM with someone blocked: the notice and Unblock, and its confirm', async () => {
        await showIn('xx');
        vi.mocked(isUserBlocked).mockReturnValue(true);
        render(<MessagesPage identity={me} openConversationId="conv-1" />);
        const banner = await screen.findByText(xx('You have blocked this user. Messaging is disabled.'));
        fireEvent.click(within(banner.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: xx('Unblock') }));
        expect(screen.getByTestId('member-sheet-unblock').textContent).toContain(xx('Unblock {name}?').replace('{name}', 'Bob'));
        expect(said).toEqual([]);
        expect(bypassing(document.body, { others: OTHERS, said })).toEqual([]);
    });

    it("a group's chat: its header, its notice (lib/chat-line-words.ts), search with no match, a picture refused", async () => {
        await showIn('xx');
        const composer = await openChat(GROUP_ID);
        await screen.findByText('Seeds are in');
        await waitFor(() => expect(screen.getByTestId('group-line-author').textContent).toBe('Bob'));
        expect(screen.getByText(xx('{n} members').replace('{n}', '3'))).toBeInTheDocument();
        const notice = groupChatNotice({ nodeSaysLocked: false, seenLocked: false, chatError: null });
        expect(screen.getByTestId('group-chat-notice')).toHaveTextContent(xx(notice));
        // The header's round face with no picture: the first letter of the group's name.
        const others = [...OTHERS, 'G'];
        expect(bypassing(document.body, { others })).toEqual([]);

        fireEvent.click(screen.getByRole('button', { name: xx('Chat menu') }));
        expect(bypassing(document.body, { others })).toEqual([]);
        fireEvent.click(screen.getByRole('button', { name: xx('Search this chat') }));
        fireEvent.change(screen.getByPlaceholderText(xx('Search this chat')), { target: { value: 'zzz' } });
        expect(await screen.findByText(xx('No messages in this chat match.'))).toBeInTheDocument();

        fireEvent.paste(composer, { clipboardData: clipboardWith(picture()) });
        // An old node's group chat, never locked here: its photo is refused with the chat's own notice (§2.6).
        expect(await screen.findByTestId('chat-image-notice')).toHaveTextContent(xx(notice));
        expect(screen.getByRole('button', { name: xx('Close search') })).toBeInTheDocument();
        expect(bypassing(document.body, { others })).toEqual([]);
    });

    it('New DM: the directory, then people asked for by name (a short search, none found, friends unread)', async () => {
        await showIn('xx');
        render(<MessagesPage identity={me} />);
        await act(async () => { fireEvent.click(await screen.findByRole('button', { name: xx('New message') })); });
        await screen.findByText(xx('Choose someone to message:'));
        await screen.findByText('Charlie');
        expect(bypassing(document.body, { others: OTHERS })).toEqual([]);
        cleanup();

        info.value = { profile: 'global', features: { membersOnDemand: true } };
        state.conversations = [];
        vi.mocked(getFriends).mockRejectedValue(new TypeError('Failed to fetch'));
        render(<MessagesPage identity={me} />);
        await act(async () => { fireEvent.click(await screen.findByRole('button', { name: xx('New message') })); });
        expect(await screen.findByTestId('new-message-friends-failed')).toHaveTextContent(xx("Couldn't load your friends just now. Search for them by name above."));
        const box = screen.getByLabelText(xx('Find someone by name'));
        expect(box).toHaveAttribute('placeholder', xx('Type a name…'));
        fireEvent.change(box, { target: { value: 'z' } });
        expect(screen.getByTestId('new-message-search-status')).toHaveTextContent(xx('Type at least {n} letters of a name.').replace('{n}', '2'));
        fireEvent.change(box, { target: { value: 'zz' } });
        await waitFor(() => expect(vi.mocked(getMemberCards)).toHaveBeenCalled());
        expect(await screen.findByText(xx('Nobody here has a name starting with that.'))).toBeInTheDocument();
        expect(screen.getByText(xx('No one yet. Search for someone by name above.'))).toBeInTheDocument();
        expect(bypassing(document.body, { others: OTHERS })).toEqual([]);
    });
});

describe('Talk on the web in English', () => {
    it('nothing is bracketed, and the words are as they were', async () => {
        state.txs = [FINISHED];
        render(<MessagesPage identity={me} />);
        const prompt = await screen.findByText('Action Needed: Review Partner');
        expect(prompt.textContent).toBe('⭐ Action Needed: Review Partner');
        expect(screen.getByText('HELD IN TRUST')).toBeInTheDocument();
        // A row's time is its newest line's, from core's rowTime (never when the chat was made).
        expect(screen.getByText(rowTime(bobDm.lastMessageAt))).toBeInTheDocument();
        expect(bracketed()).toBe(0);
        cleanup();

        state.txs = [FINISHED, HELD];
        render(<MessagesPage identity={me} openConversationId="conv-1" />);
        await screen.findAllByText('Is the ladder still free?');
        expect(document.body.textContent).toContain('5 Beans held in trust.');
        expect(document.body.textContent).toContain('Payment of 5 Beans released to the provider.');
        expect(screen.getByText('🤝 3 Beans held in trust')).toBeInTheDocument();
        // The time under a bubble: core's 24-hour time of day (was the browser's toLocaleTimeString).
        const d = new Date(NOW);
        expect(document.body.textContent).toContain(`edited · ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`);
        fireEvent.click(screen.getByRole('button', { name: '✅ Release Beans' }));
        expect(said).toEqual(['Release 3 Beans to the provider? This action is final.']);
        expect(bracketed()).toBe(0);
    });

    it("a free deal's bar says it is free once, and that it waits on you (review of #3535)", async () => {
        state.txs = [trade('tx-held', 'pending', 0, false)];
        render(<MessagesPage identity={me} openConversationId="conv-1" />);
        await screen.findAllByText('Is the ladder still free?');
        expect(screen.getAllByText('This one is free. No Beans move.')).toHaveLength(1);
        expect(screen.getByText('Waiting on you: mark it done')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: '✅ Mark as done' })).toBeInTheDocument();
    });
});

describe('Talk follows a language switch live (Settings → Language, the first screen\'s switch)', () => {
    // As App does: the root re-renders when the language changes (lib/useLanguage.ts).
    const Live = () => { useLanguage(); return <MessagesPage identity={me} />; };

    it('English → Russian → English on the open page: its words and dates follow, what members wrote stays', async () => {
        const englishDate = rowTime(bobDm.lastMessageAt);
        render(<Live />);
        expect((await screen.findByTestId('deal-action-chip')).textContent).toContain('Release Beans (1)');
        expect(screen.getAllByText('No messages yet').length).toBeGreaterThan(0);
        expect(screen.getByText(englishDate)).toBeInTheDocument();

        await act(async () => { expect(await chooseAndShowLanguage('ru')).toBe(true); });
        const release = (ruWords as unknown as Record<string, Record<string, string>>)['Release Beans ({n})|Release Beans ({n})'].one.replace('{n}', '1');
        expect(release).not.toBe('Release Beans (1)');
        expect(screen.getByTestId('deal-action-chip').textContent).toContain(release);
        const noLine = (ruWords as unknown as Record<string, string>)['No messages yet'];
        expect(noLine).not.toBe('No messages yet');
        expect(screen.getAllByText(noLine).length).toBeGreaterThan(0);
        expect(screen.queryByText('No messages yet')).toBeNull();
        // The row's date in Russian, from core's tables (the Russian date words came with the language).
        const russianDate = rowTime(bobDm.lastMessageAt);
        expect(russianDate).not.toBe(englishDate);
        expect(screen.getByText(russianDate)).toBeInTheDocument();
        // Members' words as they wrote them.
        expect(screen.getByText('Sourdough loaf')).toBeInTheDocument();
        expect(screen.getByText('Bob')).toBeInTheDocument();
        const [messagesPane, groupsPane] = Array.from(screen.getByTestId('conversation-filter-chips').querySelectorAll('button'));
        fireEvent.click(groupsPane);
        expect(screen.getByText('Garden crew')).toBeInTheDocument();
        fireEvent.click(messagesPane);

        await act(async () => { expect(await chooseAndShowLanguage('en')).toBe(true); });
        expect(screen.getByTestId('deal-action-chip').textContent).toContain('Release Beans (1)');
        expect(screen.getByText(englishDate)).toBeInTheDocument();
        expect(screen.queryByText(noLine)).toBeNull();
    });
});

// The deciding review of #3512, finding 1, as on the phone: one chat carries every deal two people have, so each deal's line
// says which listing it is about, where the chat holds its title.
describe('a deal\'s line names its listing', () => {
    it('held, released, cancelled (paid and free) and settled, over two deals; one whose listing the chat lacks stands alone', async () => {
        const deal = (id: string, postTitle: string, amount_c: number) => ({ ...trade(id, 'cancelled', amount_c, true), postTitle, buyerPublicKey: 'peer-pubkey', buyerCallsign: 'Bob', sellerPublicKey: 'my-pubkey' });
        state.txs = [deal('tx-a', 'Solar Panels', 90000), deal('tx-b', 'Lemons', 0)];
        const system = (id: string, systemType: string, meta: Record<string, unknown>) =>
            line(id, 'SYSTEM', '', { type: 'system', systemType: systemType as ApiMessage['systemType'], metadata: JSON.stringify(meta) });
        state.messages = { ...state.messages, 'conv-1': [
            system('a', 'ESCROW_CANCELLED', { transactionId: 'tx-a', postId: 'post-tx-a', amount_c: 90000, buyerPubkey: 'peer-pubkey' }),
            system('b', 'ESCROW_CANCELLED', { transactionId: 'tx-b', postId: 'post-tx-b', amount_c: 0, buyerPubkey: 'peer-pubkey' }),
            system('c', 'ESCROW_FUNDED', { transactionId: 'tx-a', postId: 'post-tx-a', amount_c: 90000 }),
            system('d', 'ESCROW_FUNDED', { transactionId: 'tx-a', postId: 'post-tx-a', amount_c: 90000, itemOption: 'each', count: 3 }),
            system('e', 'ESCROW_RELEASED', { postId: 'post-tx-a', amount_c: 90000 }),
            system('f', 'ESCROW_DISPUTE_RESOLVED', { transactionId: 'tx-a', postId: 'post-tx-a' }),
            system('g', 'ESCROW_CANCELLED', { transactionId: 'tx-gone', postId: 'post-gone', amount_c: 500, buyerPubkey: 'my-pubkey' }),
            system('h', 'ESCROW_FUNDED', { transactionId: 'tx-b', postId: 'post-tx-b', amount_c: 0 }),
            system('i', 'ESCROW_RELEASED', { transactionId: 'tx-b', postId: 'post-tx-b', amount_c: 0, sellerPubkey: 'my-pubkey' }),
        ] };
        render(<MessagesPage identity={me} openConversationId="conv-1" />);
        await screen.findByText(/Solar Panels: Deal cancelled\./);
        for (const words of [
            'Solar Panels: Deal cancelled. The Beans went back to Bob.',
            'Lemons: Deal cancelled. It was free, so no Beans moved.',
            'Solar Panels: 900 Beans held in trust.',
            'Bob took 3 of "Solar Panels". 900 Beans are held in trust.',
            'Solar Panels: Payment of 900 Beans released to you.',
            'Solar Panels: An admin settled the dispute.',
            'Deal cancelled. The Beans went back to you.',
            'Lemons: This one is free. No Beans move.',
            'Lemons: That deal is done.',
        ]) expect(Array.from(document.querySelectorAll('div')).map((d) => d.textContent!.replace(/^[^A-Za-z]+/, '')), words).toContain(words);
    });
});
