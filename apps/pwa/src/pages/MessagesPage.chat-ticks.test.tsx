/**
 * Web chats: your own bubble, its time and its ticks (chat slice CH1, DESIGN-chat-whatsapp §6; Marty, 27 Dec 2026).
 *
 * Your own bubble is the phone's: the library's `bubble.tint` under `bubble.ink`, its time and sent tick in `bubble.meta`,
 * two read ticks in `bubble.read` (blue). The other person's time is the muted ink. Every one is a CSS variable the library
 * writes per look; core's brand-colours test measures each pair at 4.5:1 in Light, Classic and Dark, and chatColours.test.ts
 * holds the chat files to no colour of their own.
 */
import { render, screen, act, cleanup, within, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { toEd25519Pkcs8 } from '@beanpool/core';
import { MessagesPage } from './MessagesPage';
import type { BeanPoolIdentity } from '../lib/identity';
import type { Conversation, ApiMessage } from '../lib/api';
import { lockForDm } from '../lib/dm-lock';
import { memoryIndexedDB } from '../lib/memory-indexeddb';
import { resetGroupChatLockStoreForTest } from '../lib/group-chat-lock-store';
import { forgetGroupKeys } from '../lib/group-chat-keys';
import { isUserBlocked } from '../lib/blocklist';

if (typeof window !== 'undefined' && window.HTMLElement) {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
}
vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../lib/blocklist', () => ({
    isUserBlocked: vi.fn(() => false),
    blockUser: vi.fn(),
    unblockUser: vi.fn(),
    getBlockedUsers: vi.fn(() => []),
    onBlocklistUpdated: vi.fn(() => () => {}),
}));
vi.mock('../lib/archetypes', () => ({ consumeChatPrefill: vi.fn(() => null) }));
vi.mock('../components/ReportModal', () => ({ ReportModal: () => null }));
vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));

const thread = vi.hoisted(() => ({ conversation: null as any, messages: [] as any[] }));
vi.mock('../lib/api', () => ({
    getConversations: vi.fn(async () => ({ conversations: [thread.conversation], totalUnread: 0 })),
    getConversationMessages: vi.fn(async () => ({ conversation: thread.conversation, messages: thread.messages })),
    getGroupChat: vi.fn(async () => ({ conversation: thread.conversation, messages: thread.messages, canPost: true })),
    getGroupMembers: vi.fn(async () => []),
    groupKeysNet: {
        get: async () => new Response(JSON.stringify({ error: 'Not found' }), { status: 404 }),
        post: async () => new Response(JSON.stringify({ error: 'Not found' }), { status: 404 }),
    },
    getMembers: vi.fn(async () => []),
    getMyMarketplaceTransactions: vi.fn(async () => []),
    markConversationReadApi: vi.fn(async () => ({ success: true })),
    createConversationApi: vi.fn(),
    getEventChat: vi.fn(),
    postEventChatMessage: vi.fn(),
    removeEventChatMessage: vi.fn(),
    sendMessageApi: vi.fn(),
    editMessageApi: vi.fn(),
    deleteMessageApi: vi.fn(),
    toggleMessageReactionApi: vi.fn(),
    getMessageAttachmentApi: vi.fn(),
    completeMarketplaceTransaction: vi.fn(),
    cancelMarketplaceTransaction: vi.fn(),
}));

function person(name: string) {
    const seed = ed25519.utils.randomSecretKey();
    return { name, seed, publicKey: bytesToHex(ed25519.getPublicKey(seed)), privateKey: bytesToHex(toEd25519Pkcs8(seed)) };
}

const ana = person('Ana');
const ben = person('Ben');
const CONV = 'c0ffee00-1111-4222-8333-444455556666';
const chat = { id: CONV, type: 'dm', participants: [ana.publicKey, ben.publicKey] };

let minute = 0;
const uuid = () => crypto.randomUUID();

function sent(from: typeof ana, text: string, replyToId?: string): ApiMessage {
    const id = uuid();
    const sealed = lockForDm(text, chat, from, { messageId: id, after: null, replyToId });
    return {
        id, conversationId: CONV, authorPubkey: from.publicKey, ...sealed, ...(replyToId ? { metadata: JSON.stringify({ replyToId }) } : {}), timestamp: new Date(Date.UTC(2026, 9, 1, 9, minute++)).toISOString(),
    } as ApiMessage;
}

const anaIdentity: BeanPoolIdentity = { publicKey: ana.publicKey, privateKey: ana.privateKey, callsign: 'Ana', createdAt: '2026-09-01T00:00:00Z' };

async function openChat(identity: BeanPoolIdentity = anaIdentity): Promise<void> {
    render(<MessagesPage identity={identity} openConversationId={CONV} />);
    await screen.findByPlaceholderText('Message...');
    await act(async () => {});
}

const writeText = vi.fn(async (_text: string) => {});

beforeEach(() => {
    minute = 0;
    vi.clearAllMocks();
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    resetGroupChatLockStoreForTest();
    forgetGroupKeys();
    thread.conversation = {
        id: CONV, type: 'dm', name: null, participants: [ana.publicKey, ben.publicKey], createdBy: ana.publicKey,
        peerCallsign: 'Ben', unreadCount: 0, createdAt: '2026-09-01T00:00:00Z',
    } as Conversation;
    thread.messages = [];
});

afterEach(() => {
    cleanup();
    vi.mocked(isUserBlocked).mockReturnValue(false);
    vi.unstubAllGlobals();
});

describe("Web chats: your own bubble, its time and its ticks", () => {
    const bubbleOf = async (words: string) => (await screen.findByText(words)).closest('[data-testid="chat-bubble"]') as HTMLElement;
    const timeOf = (bubble: HTMLElement) => bubble.querySelector('[data-testid="chat-time"]') as HTMLElement;

    it("is the library's tint under its ink, with the time and the sent tick in `meta`", async () => {
        thread.messages = [sent(ana, 'Meet at the library at 3pm'), sent(ben, 'Bringing the ladder')];
        await openChat();
        const mine = await bubbleOf('Meet at the library at 3pm');
        const theirs = await bubbleOf('Bringing the ladder');

        expect(mine.style.background).toBe('var(--bp-bubble-tint)');
        expect(mine.style.color).toBe('var(--bp-bubble-ink)');
        expect(timeOf(mine).style.color).toBe('var(--bp-bubble-meta)');
        expect(timeOf(theirs).style.color).toBe('var(--text-muted)');
        const tick = within(mine).getByRole('img', { name: 'Sent' });
        expect(tick.getAttribute('data-state')).toBe('sent');
        expect(tick.style.color).toBe('var(--bp-bubble-meta)');
        expect(within(theirs).queryByTestId('chat-tick')).toBeNull();
        // The words beside them are the bubble's ink too, never white on the pale tint.
        expect(within(mine).getByRole('button', { name: 'Reply to message' }).style.color).toBe('var(--bp-bubble-ink)');
    });

    it('draws two read ticks in `read` once the other person has read the line', async () => {
        thread.messages = [sent(ana, 'Meet at the library at 3pm')];
        thread.conversation = { ...thread.conversation, peerLastReadAt: '2026-10-02T00:00:00.000Z' };
        await openChat();
        const tick = within(await bubbleOf('Meet at the library at 3pm')).getByRole('img', { name: 'Read by recipient' });
        expect(tick.getAttribute('data-state')).toBe('read');
        expect(tick.style.color).toBe('var(--bp-bubble-read)');
    });

    it('edges your bubble as the other person\'s is, and draws no reply quote faded', async () => {
        const asked = sent(ben, 'Bringing the ladder');
        thread.messages = [asked, sent(ana, 'Meet at the library at 3pm', asked.id), sent(ben, 'Good', asked.id)];
        await openChat();
        const mine = await bubbleOf('Meet at the library at 3pm');
        const theirs = await bubbleOf('Good');
        expect(theirs.style.border).toBe('1px solid var(--border-primary)');
        expect(mine.style.border).toBe(theirs.style.border);
        for (const bubble of [mine, theirs]) expect(within(bubble).getByTestId('dm-quote').style.opacity).toBe('');
    });

    it('draws a tick in ems, so it grows with the time beside it', async () => {
        thread.messages = [sent(ana, 'Meet at the library at 3pm')];
        await openChat();
        const tick = within(await bubbleOf('Meet at the library at 3pm')).getByTestId('chat-tick');
        expect([tick.style.width, tick.style.height]).toEqual(['1.3333em', '1.0833em']);
    });
});
