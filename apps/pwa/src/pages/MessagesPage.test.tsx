import { render, screen, act, waitFor, fireEvent, createEvent, cleanup, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished, type Mock } from 'vitest';
import React from 'react';
import { flushSync } from 'react-dom';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { setLanguage } from '@beanpool/core';
import { BRAND_SETS, brandGreys, brandGrounds, contrastRatio } from '@beanpool/core/brand-colours';
import { messageArrow, messageOffers, openMessageMenu, pressInMessageMenu } from '../message-menu.test-support';
import { MessagesPage } from './MessagesPage';
import type { BeanPoolIdentity } from '../lib/identity';
import { getConversations, getConversationMessages, getEventChat, postEventChatMessage, createConversationApi, sendMessageApi, editMessageApi, createGroup, getGroupChat, reportAbuse, type Conversation, type ApiMessage } from '../lib/api';
import { resetChatListSendsForTest } from '../lib/chat-list-order';
import { blockUser, unblockUser, isUserBlocked } from '../lib/blocklist';
import { childSafetyGoesAtOnce } from '../member-sheet.test-support';
import { consumeChatPrefill } from '../lib/archetypes';
import { sealDmLine, encodePlaintext } from '../lib/e2e-crypto';
import { dmNotLockedLine } from '../lib/dm-lock';
import { memoryIndexedDB } from '../lib/memory-indexeddb';
import { resetGroupChatLockStoreForTest } from '../lib/group-chat-lock-store';
import { resolveAvatarUrl } from '../lib/avatar';
import { communityInfoOnce } from '../lib/visitor-lobby-gate';

// Polyfill scrollIntoView for jsdom
if (typeof window !== 'undefined' && window.HTMLElement) {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
}

let syncActivityListeners: Array<() => void | Promise<void>> = [];
/** Whether the member's socket is alive (lib/sync socketIsAlive): the backstop is 120 s while it is, 30 s while not. */
let socketAliveNow = false;

vi.mock('../lib/sync', () => ({
    onSyncActivity: vi.fn((cb: () => void | Promise<void>) => {
        syncActivityListeners.push(cb);
        return () => {
            syncActivityListeners = syncActivityListeners.filter(l => l !== cb);
        };
    }),
    socketIsAlive: vi.fn(() => socketAliveNow),
}));

vi.mock('../lib/blocklist', () => ({
    isUserBlocked: vi.fn(() => false),
    blockUser: vi.fn(),
    unblockUser: vi.fn(),
    getBlockedUsers: vi.fn(() => []),
    onBlocklistUpdated: vi.fn(() => () => {}),
}));

vi.mock('../lib/archetypes', () => ({
    consumeChatPrefill: vi.fn(() => null),
}));

vi.mock('../lib/avatar', () => ({
    resolveAvatarUrl: vi.fn((url) => url),
}));

// The identities here are not real keys: sealing and signing a line (format 4, one call) is core's own to test.
vi.mock('../lib/e2e-crypto', async (importOriginal) => ({
    // The thread's order is the real one: by the node's timestamps (core dmThreadInShownOrder).
    dmThreadInShownOrder: (await importOriginal<typeof import('../lib/e2e-crypto')>()).dmThreadInShownOrder,
    dmQuoteFrom: (await importOriginal<typeof import('../lib/e2e-crypto')>()).dmQuoteFrom,
    dmQuoteLabel: (await importOriginal<typeof import('../lib/e2e-crypto')>()).dmQuoteLabel,
    dmLineShownText: vi.fn((v: { text: string | null } | undefined) => v?.text ?? ''),
    dmLineIsUnattributed: vi.fn(() => false),
    dmReplyToOf: vi.fn(() => null),
    decodePlaintext: vi.fn((c: string) => c),
    encodePlaintext: vi.fn((text: string) => ({ ciphertext: text, nonce: '00000' })),
    sealDmLine: vi.fn((text: string) => ({ ciphertext: text, nonce: '00000' })),
    openDmLine: vi.fn((p: { ciphertext: string }) => ({ text: p.ciphertext, format: 4, after: null, conversationId: '', moved: false })),
    checkDmThread: vi.fn(() => new Map()),
    dmAfterReference: vi.fn(() => null),
    dmLineMarkText: vi.fn(() => null),
    newDmMessageId: vi.fn(() => crypto.randomUUID()),
    isEncryptedNonce: vi.fn(() => false),
    DM_LINE_NOT_VERIFIED_TEXT: "🔒 This message couldn't be verified, so it isn't shown.",
}));

vi.mock('../components/ReportModal', () => ({
    ReportModal: () => null,
}));

let mockConversations: Conversation[] = [];
let mockMessagesByConv: Record<string, ApiMessage[]> = {};
let mockConversationDetails: Record<string, Conversation> = {};

vi.mock('../lib/blocked-here', () => ({ afterBlockWords: vi.fn(async (said: string) => said) }));
vi.mock('../lib/api', () => ({
    reportAbuse: vi.fn(async () => ({ success: true })),
    getConversations: vi.fn(async () => ({
        conversations: mockConversations,
        totalUnread: mockConversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0),
    })),
    getConversationMessages: vi.fn(async (convId: string) => ({
        conversation: mockConversationDetails[convId] || {
            id: convId,
            type: 'dm',
            participants: ['my-pubkey', 'peer-pubkey'],
            createdAt: '2026-09-14T00:00:00Z',
            updatedAt: '2026-09-14T00:00:00Z',
        },
        messages: mockMessagesByConv[convId] || [],
    })),
    getMembers: vi.fn(async () => [
        { publicKey: 'peer-pubkey', callsign: 'Bob', role: 'member' },
        { publicKey: 'other-pubkey', callsign: 'Charlie', role: 'member' },
    ]),
    getMyMarketplaceTransactions: vi.fn(async () => []),
    markConversationReadApi: vi.fn(async () => ({ success: true })),
    createConversationApi: vi.fn(),
    getEventChat: vi.fn(),
    postEventChatMessage: vi.fn(),
    removeEventChatMessage: vi.fn(),
    sendMessageApi: vi.fn(),
    editMessageApi: vi.fn(),
    toggleMessageReactionApi: vi.fn(),
    getMessageAttachmentApi: vi.fn(),
    completeMarketplaceTransaction: vi.fn(),
    cancelMarketplaceTransaction: vi.fn(),
    // A group's chat on a node from before locked chats (no `encryption`), unless a test says otherwise.
    getGroupChat: vi.fn(async (groupId: string) => ({ conversation: mockConversationDetails[groupId], messages: mockMessagesByConv[groupId] || [], canPost: true })),
    getGroupMembers: vi.fn(async () => []),
    // Groups' New group: the Commons form, opened on Messages.
    createGroup: vi.fn(),
    groupKeysNet: { get: vi.fn(async () => new Response('{}', { status: 404 })), post: vi.fn(async () => new Response('{}', { status: 404 })) },
    // Contacts (opened from Import contacts) asks which community it is on, to tell an invite made here (slice C5); with no
    // invite made, nothing reads the member's invites or cancels one.
    nodeAddress: vi.fn(() => window.location.origin),
    getMyInvites: vi.fn(async () => ({ invites: [] })),
    revokeInvite: vi.fn(),
}));

// The node's own word (/api/community/info): a node that cannot be asked, unless a test says what it answers. Beans then
// count as on, as everywhere (lib/features useCommunityInfo).
vi.mock('../lib/visitor-lobby-gate', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/visitor-lobby-gate')>()),
    communityInfoOnce: vi.fn(async () => { throw new Error('offline'); }),
}));

const mockIdentity: BeanPoolIdentity = {
    publicKey: 'my-pubkey',
    privateKey: 'my-privkey',
    callsign: 'Alice',
    createdAt: '2026-09-14T00:00:00Z',
};

// A browser's own storage: the record of group chats held locked here reads, and holds nothing (lib/group-hold.ts).
// Without it the page fails closed (nothing new opens or leaves on a guess), as it must when that record can't be read.
beforeEach(() => {
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    resetGroupChatLockStoreForTest();
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('MessagesPage Stage 5: Chat Over Push & Backstop Polling', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        syncActivityListeners = [];

        mockConversations = [
            {
                id: 'conv-1',
                type: 'dm',
                name: null,
                participants: ['my-pubkey', 'peer-pubkey'],
                createdBy: 'my-pubkey',
                peerCallsign: 'Bob',
                unreadCount: 0,
                createdAt: '2026-09-14T00:00:00Z',
            },
            {
                id: 'conv-2',
                type: 'dm',
                name: null,
                participants: ['my-pubkey', 'other-pubkey'],
                createdBy: 'my-pubkey',
                peerCallsign: 'Charlie',
                unreadCount: 0,
                createdAt: '2026-09-14T00:00:00Z',
            },
        ];

        mockConversationDetails = {
            'conv-1': mockConversations[0],
            'conv-2': mockConversations[1],
        };

        mockMessagesByConv = {
            'conv-1': [
                {
                    id: 'msg-1',
                    conversationId: 'conv-1',
                    authorPubkey: 'peer-pubkey',
                    ciphertext: 'Hello Alice!',
                    nonce: '00000',
                    timestamp: '2026-09-14T00:00:00.000Z',
                },
            ],
            'conv-2': [],
        };

        vi.mocked(getConversationMessages).mockImplementation(async (convId: string) => ({
            conversation: mockConversationDetails[convId] || {
                id: convId,
                type: 'dm',
                participants: ['my-pubkey', 'peer-pubkey'],
                createdAt: '2026-09-14T00:00:00Z',
                updatedAt: '2026-09-14T00:00:00Z',
            },
            messages: mockMessagesByConv[convId] || [],
        }));
    });

    afterEach(() => {
        vi.useRealTimers();
        socketAliveNow = false;
        vi.mocked(getConversationMessages).mockImplementation(async (convId: string) => ({
            conversation: mockConversationDetails[convId] || {
                id: convId,
                type: 'dm',
                participants: ['my-pubkey', 'peer-pubkey'],
                createdAt: '2026-09-14T00:00:00Z',
                updatedAt: '2026-09-14T00:00:00Z',
            },
            messages: mockMessagesByConv[convId] || [],
        }));
    });

    // Capacity rehearsal 7 Nov (scratch/global-node/REPORT-global-load-rehearsal-2026-11-07.md §8 fix 2): the conversation list
    // and the open conversation read on every sync run, and a new listing by someone else changes neither. Each says so
    // (`chats`), so the run asked for only by such a listing (lib/sync-coordinator SyncScope) leaves them out.
    it('every sync listener it registers is a chats reader: the conversation list and the open conversation', async () => {
        const { onSyncActivity } = await import('../lib/sync');
        vi.mocked(onSyncActivity).mockClear();
        render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
        await waitFor(() => expect(screen.getByText('Hello Alice!')).toBeInTheDocument());
        const registered = vi.mocked(onSyncActivity).mock.calls as unknown as Array<[() => unknown, { chats?: boolean } | undefined]>;
        // The list's, and the open conversation's: two.
        expect(registered.length).toBeGreaterThanOrEqual(2);
        for (const [, options] of registered) expect(options).toEqual({ chats: true });
    });

    it('1. an arriving message appears without waiting for the backstop', async () => {
        render(
            <MessagesPage
                identity={mockIdentity}
                openConversationId="conv-1"
            />
        );

        // Initial message renders
        await waitFor(() => {
            expect(screen.getByText('Hello Alice!')).toBeInTheDocument();
        });

        // New message arrives on server
        mockMessagesByConv['conv-1'] = [
            ...mockMessagesByConv['conv-1'],
            {
                id: 'msg-2',
                conversationId: 'conv-1',
                authorPubkey: 'peer-pubkey',
                ciphertext: 'Push broadcast message arrived!',
                nonce: '00000',
                timestamp: '2026-09-14T00:00:05.000Z',
            },
        ];

        // Trigger onSyncActivity (simulating WebSocket doorbell push event)
        // Note: No timer advancement by 30s is needed!
        await act(async () => {
            for (const listener of syncActivityListeners) {
                await listener();
            }
        });

        // Message appears immediately via push listener
        expect(screen.getByText('Push broadcast message arrived!')).toBeInTheDocument();
    });

    it('2. no duplicate render when identical message id is received or refetched', async () => {
        // Mock returning the exact same message twice in the server response
        mockMessagesByConv['conv-1'] = [
            {
                id: 'msg-dup-1',
                conversationId: 'conv-1',
                authorPubkey: 'peer-pubkey',
                ciphertext: 'Unique content test',
                nonce: '00000',
                timestamp: '2026-09-14T00:00:00.000Z',
            },
            {
                id: 'msg-dup-1', // Same ID!
                conversationId: 'conv-1',
                authorPubkey: 'peer-pubkey',
                ciphertext: 'Unique content test',
                nonce: '00000',
                timestamp: '2026-09-14T00:00:00.000Z',
            },
        ];

        render(
            <MessagesPage
                identity={mockIdentity}
                openConversationId="conv-1"
            />
        );

        await waitFor(() => {
            expect(screen.getByText('Unique content test')).toBeInTheDocument();
        });

        // Verify deduplication: only 1 element rendered in DOM
        const matches = screen.getAllByText('Unique content test');
        expect(matches.length).toBe(1);

        // Even after another onSyncActivity push, it stays deduplicated
        await act(async () => {
            for (const listener of syncActivityListeners) {
                await listener();
            }
        });

        expect(screen.getAllByText('Unique content test').length).toBe(1);
    });

    it('3. the backstop still recovers when no broadcast arrives (silently dead socket)', async () => {
        vi.useFakeTimers();

        render(
            <MessagesPage
                identity={mockIdentity}
                openConversationId="conv-1"
            />
        );

        // Flush initial load promises
        await act(async () => {
            await vi.advanceTimersByTimeAsync(100);
        });

        expect(screen.getByText('Hello Alice!')).toBeInTheDocument();

        // A new message is sent on server, but socket is dead so NO broadcast / onSyncActivity fires
        mockMessagesByConv['conv-1'] = [
            ...mockMessagesByConv['conv-1'],
            {
                id: 'msg-recovered',
                conversationId: 'conv-1',
                authorPubkey: 'peer-pubkey',
                ciphertext: 'Recovered via 30s backstop poll',
                nonce: '00000',
                timestamp: '2026-09-14T00:00:10.000Z',
            },
        ];

        // Message should NOT be rendered yet (before backstop fires)
        expect(screen.queryByText('Recovered via 30s backstop poll')).not.toBeInTheDocument();

        // Advance past 30s (with ±20% jitter, max interval is 36s = 36000ms)
        await act(async () => {
            await vi.advanceTimersByTimeAsync(36000);
        });

        // Backstop poll executed and recovered the message
        expect(screen.getByText('Recovered via 30s backstop poll')).toBeInTheDocument();
    });

    it('3b. while the member\'s socket is alive the backstop reads every 120 s, not every 30 s (slice L0)', async () => {
        vi.useFakeTimers();
        socketAliveNow = true;

        render(
            <MessagesPage
                identity={mockIdentity}
                openConversationId="conv-1"
            />
        );
        await act(async () => {
            await vi.advanceTimersByTimeAsync(100);
        });
        expect(screen.getByText('Hello Alice!')).toBeInTheDocument();
        const reads = () => vi.mocked(getConversationMessages).mock.calls.filter(([id]) => id === 'conv-1').length;
        const opened = reads();

        mockMessagesByConv['conv-1'] = [
            ...mockMessagesByConv['conv-1'],
            {
                id: 'msg-late',
                conversationId: 'conv-1',
                authorPubkey: 'peer-pubkey',
                ciphertext: 'Missed by the doorbell, caught at 120 s',
                nonce: '00000',
                timestamp: '2026-09-14T00:00:20.000Z',
            },
        ];

        // Three ticks of the 30 s backstop (36 s each at most, jittered): none reads while the socket is alive.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(3 * 24_000);
        });
        expect(reads()).toBe(opened);
        expect(screen.queryByText('Missed by the doorbell, caught at 120 s')).not.toBeInTheDocument();

        // By 120 s and one tick more (at most 36 s), it has read once and found the line.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(120_000 + 36_000 - 3 * 24_000);
        });
        expect(reads()).toBe(opened + 1);
        expect(screen.getByText('Missed by the doorbell, caught at 120 s')).toBeInTheDocument();
    });

    it('3c. while the member\'s newest line waits for the other person\'s read, the backstop reads every 30 s, socket or not (review of #2558)', async () => {
        vi.useFakeTimers();
        socketAliveNow = true;
        mockMessagesByConv['conv-1'] = [
            ...mockMessagesByConv['conv-1'],
            {
                id: 'msg-mine',
                conversationId: 'conv-1',
                authorPubkey: 'my-pubkey',
                ciphertext: 'Is the ladder still free?',
                nonce: '00000',
                timestamp: '2026-09-14T00:00:30.000Z',
            },
        ];

        render(
            <MessagesPage
                identity={mockIdentity}
                openConversationId="conv-1"
            />
        );
        await act(async () => {
            await vi.advanceTimersByTimeAsync(100);
        });
        expect(screen.getByText('Is the ladder still free?')).toBeInTheDocument();
        expect(screen.getByLabelText('Sent')).toBeInTheDocument();
        const reads = () => vi.mocked(getConversationMessages).mock.calls.filter(([id]) => id === 'conv-1').length;
        const opened = reads();

        // Bob reads it. No doorbell rings for a read: the node broadcasts nothing on mark-read.
        mockConversationDetails['conv-1'] = {
            ...mockConversationDetails['conv-1'],
            readCursors: [{ publicKey: 'peer-pubkey', lastReadAt: '2026-09-14T00:01:00.000Z' }],
        } as any;

        // The next tick of the 30 s backstop (36 s at most, jittered) reads, and the ticks turn.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(36_000);
        });
        expect(reads()).toBe(opened + 1);
        expect(screen.getByLabelText('Read by recipient')).toBeInTheDocument();

        // Nothing waits on a read now: with the socket alive, back to 120 s.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(3 * 24_000);
        });
        expect(reads()).toBe(opened + 1);
    });

    /** Bob's line, on the node; the open DM shows it once a read of it works. */
    const BOBS_LINE = 'Read again on the next tick';
    const bobWrites = () => {
        mockMessagesByConv['conv-1'] = [
            ...mockMessagesByConv['conv-1'],
            { id: 'msg-retry', conversationId: 'conv-1', authorPubkey: 'peer-pubkey', ciphertext: BOBS_LINE, nonce: '00000', timestamp: '2026-09-14T00:00:40.000Z' },
        ];
    };
    /**
     * A read the node refuses: a 503 while it is full, or a request the network dropped. The socket stays up. A refusal
     * the test didn't use goes with it (the describe's beforeEach puts the reads back).
     */
    const nextReadFails = () => {
        vi.mocked(getConversationMessages).mockRejectedValueOnce(new Error('This community is busy right now.'));
        onTestFinished(() => { vi.mocked(getConversationMessages).mockReset(); });
    };
    /** The doorbell, under fake time: the page's read needs the clock to move (its IndexedDB answers on a timer). */
    const ring = () => act(async () => {
        const rang = Promise.all(syncActivityListeners.map((listener) => listener()));
        await vi.advanceTimersByTimeAsync(100);
        await rang;
    });

    it('3d. a doorbell whose read fails is read again on the next tick, not at the 120 s backstop (review of #2558)', async () => {
        vi.useFakeTimers();
        socketAliveNow = true;
        render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(100);
        });
        expect(screen.getByText('Hello Alice!')).toBeInTheDocument();
        const reads = () => vi.mocked(getConversationMessages).mock.calls.filter(([id]) => id === 'conv-1').length;
        const opened = reads();

        bobWrites();
        nextReadFails();
        await ring();
        expect(reads()).toBe(opened + 1);
        expect(screen.queryByText(BOBS_LINE)).not.toBeInTheDocument();

        // The next tick of the 30 s backstop (36 s at most, jittered) reads again and finds it.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(36_000);
        });
        expect(reads()).toBe(opened + 2);
        expect(screen.getByText(BOBS_LINE)).toBeInTheDocument();

        // That read worked: with the socket alive, back to 120 s.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(3 * 24_000);
        });
        expect(reads()).toBe(opened + 2);
    });

    it('3e. a read that fails is read again on each tick until one works (review of #2558)', async () => {
        vi.useFakeTimers();
        socketAliveNow = true;
        render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
        await act(async () => {
            await vi.advanceTimersByTimeAsync(100);
        });
        const reads = () => vi.mocked(getConversationMessages).mock.calls.filter(([id]) => id === 'conv-1').length;
        const opened = reads();

        bobWrites();
        nextReadFails();
        nextReadFails();
        await ring();
        // t≈37 s: the first tick (24–36 s) read, and failed too.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(37_000);
        });
        expect(reads()).toBe(opened + 2);
        expect(screen.queryByText(BOBS_LINE)).not.toBeInTheDocument();
        // t≈73 s: the second tick (48–72 s) read, and it worked.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(36_000);
        });
        expect(reads()).toBe(opened + 3);
        expect(screen.getByText(BOBS_LINE)).toBeInTheDocument();
        // t≈133 s: nothing more until 120 s after it.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(60_000);
        });
        expect(reads()).toBe(opened + 3);
    });

    it('4. unread counts update for a conversation that is not open', async () => {
        // Render conversation list view (no open conversation)
        render(
            <MessagesPage
                identity={mockIdentity}
            />
        );

        // Initial list renders Bob and Charlie
        await waitFor(() => {
            expect(screen.getByText('Bob')).toBeInTheDocument();
            expect(screen.getByText('Charlie')).toBeInTheDocument();
        });

        // Initially no unread badge '5'
        expect(screen.queryByText('5')).not.toBeInTheDocument();

        // Message arrives for conv-2 (unopened conversation)
        mockConversations = [
            {
                ...mockConversations[0],
                unreadCount: 0,
            },
            {
                ...mockConversations[1],
                unreadCount: 5,
            },
        ];

        // Trigger onSyncActivity (conversation list sync)
        await act(async () => {
            for (const listener of syncActivityListeners) {
                await listener();
            }
        });

        // Unread badge for conv-2 updates to 5
        await waitFor(() => {
            const badge = screen.getByText('5');
            expect(badge).toBeInTheDocument();
        });

        // conv-1 has unreadCount 0 (no unread badge)
        expect(screen.queryByText('1')).not.toBeInTheDocument();
    });

    it('5. out-of-order race protection: an older in-flight load cannot overwrite newer messages', async () => {
        let resolveFirstCall: ((val: any) => void) | null = null;
        const firstCallPromise = new Promise((resolve) => {
            resolveFirstCall = resolve;
        });

        let firstCallStartedResolve: (() => void) | null = null;
        const firstCallStartedPromise = new Promise<void>((resolve) => {
            firstCallStartedResolve = resolve;
        });

        const { getConversationMessages } = await import('../lib/api');
        const originalMock = vi.mocked(getConversationMessages);

        let callCount = 0;
        originalMock.mockImplementation(async (convId: string) => {
            callCount++;
            if (callCount === 1) {
                // Signal that first call has started
                firstCallStartedResolve?.();
                // First call stalls waiting for promise
                await firstCallPromise;
                return {
                    conversation: mockConversationDetails[convId],
                    messages: [
                        {
                            id: 'msg-old',
                            conversationId: convId,
                            authorPubkey: 'peer-pubkey',
                            ciphertext: 'Old Stale Message',
                            nonce: '00000',
                            timestamp: '2026-09-14T00:00:00.000Z',
                        },
                    ],
                };
            }
            // Second call completes immediately with newer message
            return {
                conversation: mockConversationDetails[convId],
                messages: [
                    {
                        id: 'msg-new',
                        conversationId: convId,
                        authorPubkey: 'peer-pubkey',
                        ciphertext: 'Fresh Push Message',
                        nonce: '00000',
                        timestamp: '2026-09-14T00:00:05.000Z',
                    },
                ],
            };
        });

        render(
            <MessagesPage
                identity={mockIdentity}
                openConversationId="conv-1"
            />
        );

        // Wait until first loadMessages call is in-flight
        await firstCallStartedPromise;

        // While first call is stalled, push broadcast arrives and starts second load
        await act(async () => {
            for (const listener of syncActivityListeners) {
                await listener();
            }
        });

        // Second call completed and rendered the fresh message
        await waitFor(() => {
            expect(screen.getByText('Fresh Push Message')).toBeInTheDocument();
        });

        // Now first call finally resolves later
        await act(async () => {
            resolveFirstCall!({} as any);
        });

        // The older out-of-order response was discarded and did not overwrite the fresh message!
        expect(screen.getByText('Fresh Push Message')).toBeInTheDocument();
        expect(screen.queryByText('Old Stale Message')).not.toBeInTheDocument();
    });

    it('6. listeners return promises so sync coordinator can await them', async () => {
        render(
            <MessagesPage
                identity={mockIdentity}
                openConversationId="conv-1"
            />
        );

        await waitFor(() => {
            expect(screen.getByText('Hello Alice!')).toBeInTheDocument();
        });

        expect(syncActivityListeners.length).toBeGreaterThan(0);
        for (const listener of syncActivityListeners) {
            let ret: any;
            await act(async () => {
                ret = listener();
            });
            // Each listener must return a Promise (or undefined when paused/hidden)
            if (ret !== undefined) {
                expect(ret).toBeInstanceOf(Promise);
            }
        }
    });
});

describe('MessagesPage: the two panes at 320px with 1.3x text', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockConversations = [];
    });

    it('Messages and Groups share one bar, and the tools are one row that never wraps', async () => {
        render(<MessagesPage identity={mockIdentity} />);

        const bar = await screen.findByTestId('conversation-filter-chips');
        expect(Array.from(bar.querySelectorAll('button')).map(b => b.textContent)).toEqual(['Messages', 'Groups']);
        expect(screen.getByTestId('chat-list-tools')).toHaveStyle({ flexWrap: 'nowrap' });
        expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
    });
});

describe("MessagesPage: Groups, as the phone's Talk → Groups (Marty, 16 Oct: \"no group button at the top\")", () => {
    const dm = (id: string, extra: Partial<Conversation> = {}): Conversation => ({
        id, type: 'dm', name: null, participants: ['my-pubkey', 'peer-pubkey'], createdBy: 'my-pubkey',
        peerCallsign: 'Bob', unreadCount: 0, createdAt: '2026-10-14T00:00:00Z', ...extra,
    });
    const group = (id: string, name: string, unreadCount = 0): Conversation => ({
        id, type: 'group_thread', name, participants: ['my-pubkey', 'peer-pubkey'], createdBy: 'my-pubkey',
        unreadCount, createdAt: '2026-10-15T00:00:00Z',
    });
    const chipRow = () => screen.findByTestId('conversation-filter-chips');
    const chip = async (name: string) => within(await chipRow()).getByText(name).closest('button')!;

    beforeEach(() => {
        vi.clearAllMocks();
        mockConversationDetails = {};
        mockMessagesByConv = {};
        mockConversations = [
            dm('dm-1'),
            dm('trade-1', { postId: 'post-1', postTitle: 'Lemons', peerCallsign: 'Carol' }),
            group('grp-1', 'Garden crew', 2),
            group('grp-2', 'Street choir', 3),
            { ...group('evt-1', 'Working bee'), type: 'event_thread' },
        ];
    });

    it('Groups lists only the group, enterprise and event chats; Messages lists only the chats between two people', async () => {
        render(<MessagesPage identity={mockIdentity} />);
        await screen.findByText('Bob');

        fireEvent.click(await chip('Groups'));
        expect(screen.getByText('Garden crew')).toBeInTheDocument();
        expect(screen.getByText('Street choir')).toBeInTheDocument();
        expect(screen.getByText('Working bee')).toBeInTheDocument();
        expect(screen.queryByText('Bob')).not.toBeInTheDocument();
        expect(screen.queryByText('Lemons')).not.toBeInTheDocument();

        fireEvent.click(await chip('Messages'));
        expect(screen.getByText('Bob')).toBeInTheDocument();
        expect(screen.getByText('Lemons')).toBeInTheDocument();
        expect(screen.queryByText('Garden crew')).not.toBeInTheDocument();
        expect(screen.queryByText('Street choir')).not.toBeInTheDocument();
        expect(screen.queryByText('Working bee')).not.toBeInTheDocument();
    });

    it("a group chat is drawn with the group's own picture, in the list and its chat's header, never a member's face (Pictures S4)", async () => {
        const face = '/api/avatar/peer-pubkey?v=1';
        mockConversations = [
            { ...group('grp-1', 'Garden crew'), avatarUrl: 'bundled://leaf', category: 'social', peerAvatar: face },
            // A group from before pictures were required: its category's emblem, as the phone draws it.
            { ...group('grp-2', 'Street choir'), avatarUrl: null, category: 'guild', peerAvatar: face },
        ];
        mockConversationDetails = { 'grp-1': mockConversations[0] };
        mockMessagesByConv = { 'grp-1': [] };
        const srcs = (root: ParentNode) => Array.from(root.querySelectorAll('img')).map((i) => i.getAttribute('src'));
        const { container } = render(<MessagesPage identity={mockIdentity} onNavigate={vi.fn()} />);
        fireEvent.click(await chip('Groups'));
        await screen.findByText('Garden crew');
        expect(srcs(container)).toEqual(expect.arrayContaining(['bundled://leaf', 'bundled://crystal']));
        expect(srcs(container)).not.toContain(face);
        expect(screen.queryByText('👥')).toBeNull();

        fireEvent.click(screen.getByText('Garden crew'));
        const header = await screen.findByTestId('chat-owner-header');
        expect(srcs(header)).toEqual(['bundled://leaf']);
    });

    it("the Groups chip carries the groups' unread total and says it to a screen reader", async () => {
        render(<MessagesPage identity={mockIdentity} />);
        await screen.findByText('Bob');

        expect(screen.getByTestId('conversation-filter-count-groups')).toHaveTextContent('5');
        expect(await chip('Groups')).toHaveAttribute('aria-label', 'Groups, 5 unread');
        expect(screen.queryByTestId('conversation-filter-count-messages')).not.toBeInTheDocument();
    });

    it('with groups, the Groups view offers Find groups and New group in place of the tool row', async () => {
        render(<MessagesPage identity={mockIdentity} />);
        await screen.findByText('Bob');
        expect(screen.getByRole('button', { name: 'New message' })).toBeInTheDocument();
        expect(screen.queryByText('New group')).not.toBeInTheDocument();

        fireEvent.click(await chip('Groups'));
        expect(screen.queryByTestId('chat-list-tools')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Find groups/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /New group/ })).toBeInTheDocument();
        expect(screen.queryByTestId('groups-empty')).not.toBeInTheDocument();
    });

    it('with none, the Groups view says what a group is and offers the two', async () => {
        mockConversations = [dm('dm-1')];
        render(<MessagesPage identity={mockIdentity} />);
        await screen.findByText('Bob');

        fireEvent.click(await chip('Groups'));
        const empty = screen.getByTestId('groups-empty');
        expect(within(empty).getByText('No groups yet')).toBeInTheDocument();
        expect(within(empty).getByText(/A group is a chat for some people rather than everyone/)).toBeInTheDocument();
        expect(within(empty).getByRole('button', { name: /New group/ })).toBeInTheDocument();
        expect(within(empty).getByRole('button', { name: 'Find a group to join →' })).toBeInTheDocument();
        // The empty view has its own two: none at the top as well.
        expect(screen.getAllByRole('button', { name: /New group/ })).toHaveLength(1);
        expect(screen.queryByTestId('conversation-filter-count-groups')).not.toBeInTheDocument();
    });

    it('Find groups and Find a group to join open Commons, which opens on its Groups', async () => {
        const onNavigate = vi.fn();
        render(<MessagesPage identity={mockIdentity} onNavigate={onNavigate} />);
        await screen.findByText('Bob');
        fireEvent.click(await chip('Groups'));

        fireEvent.click(screen.getByRole('button', { name: /Find groups/ }));
        expect(onNavigate).toHaveBeenCalledWith('projects');

        cleanup();
        onNavigate.mockClear();
        mockConversations = [];
        render(<MessagesPage identity={mockIdentity} onNavigate={onNavigate} />);
        fireEvent.click(await chip('Groups'));
        fireEvent.click(screen.getByRole('button', { name: 'Find a group to join →' }));
        expect(onNavigate).toHaveBeenCalledWith('projects');
    });

    it("New group opens the Commons form, and a group made there opens straight into its chat (the phone's decision 8)", async () => {
        vi.mocked(createGroup).mockResolvedValue({ id: 'grp-new', name: 'Bike fixers' } as any);
        mockConversations = [];
        render(<MessagesPage identity={mockIdentity} />);
        fireEvent.click(await chip('Groups'));

        fireEvent.click(within(screen.getByTestId('groups-empty')).getByRole('button', { name: /New group/ }));
        const dialog = await screen.findByRole('dialog');
        // The Beans hand-off belongs to Commons, where the project and enterprise forms are.
        expect(within(dialog).queryByTestId('create-group-with-beans')).not.toBeInTheDocument();
        // By its placeholder: the Picture row's file input comes first now (Pictures S4).
        const nameField = within(dialog).getByPlaceholderText('e.g. Riverside Garden Crew, Solar Guild');
        fireEvent.change(nameField, { target: { value: 'Bike fixers' } });
        fireEvent.submit(nameField.closest('form')!);

        await waitFor(() => expect(createGroup).toHaveBeenCalledWith(expect.objectContaining({ name: 'Bike fixers' })));
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
        await waitFor(() => expect(getGroupChat).toHaveBeenCalledWith('grp-new'));
        expect(screen.getByText('Bike fixers')).toBeInTheDocument();
    });

    it("Talk's Create a Group modal includes the bridge to Commons, and clicking it navigates to projects with start (Fable 5.1 §5 S6)", async () => {
        const onNavigate = vi.fn();
        mockConversations = [];
        render(<MessagesPage identity={mockIdentity} onNavigate={onNavigate} />);
        fireEvent.click(await chip('Groups'));

        fireEvent.click(within(screen.getByTestId('groups-empty')).getByRole('button', { name: /New group/ }));
        const dialog = await screen.findByRole('dialog');
        const bridge = within(dialog).getByRole('button', { name: /With Beans involved\?\s*Start a project or an enterprise →/ });
        expect(bridge).toBeInTheDocument();
        fireEvent.click(bridge);
        expect(onNavigate).toHaveBeenCalledWith('projects', 'start');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    const BRIDGE = /With Beans involved\?\s*Start a project or an enterprise →/;
    const openNewGroup = async () => {
        mockConversations = [];
        render(<MessagesPage identity={mockIdentity} onNavigate={vi.fn()} />);
        fireEvent.click(await chip('Groups'));
        fireEvent.click(within(screen.getByTestId('groups-empty')).getByRole('button', { name: /New group/ }));
        return screen.findByRole('dialog');
    };
    const nodeSays = (features: Record<string, unknown>) => {
        vi.mocked(communityInfoOnce).mockResolvedValue({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: features.beans === false ? 'global' : 'local', features } as never);
        onTestFinished(() => { vi.mocked(communityInfoOnce).mockImplementation(async () => { throw new Error('offline'); }); });
    };

    it('the bridge to Start something stays where the node says Beans are on', async () => {
        nodeSays({ beans: true });
        const dialog = await openNewGroup();
        await waitFor(() => expect(communityInfoOnce).toHaveBeenCalled());
        expect(within(dialog).getByRole('button', { name: BRIDGE })).toBeInTheDocument();
    });

    it('no bridge on a node with Beans off (the global node): a project or an enterprise cannot be started there', async () => {
        nodeSays({ beans: false, decisions: false });
        const dialog = await openNewGroup();
        await waitFor(() => expect(communityInfoOnce).toHaveBeenCalled());
        // The node's answer lands after the form opens: the bridge goes, the form stays.
        await waitFor(() => expect(within(dialog).queryByRole('button', { name: BRIDGE })).not.toBeInTheDocument());
        expect(within(dialog).queryByText(/Start a project or an enterprise/)).not.toBeInTheDocument();
        expect(within(dialog).getByPlaceholderText('e.g. Riverside Garden Crew, Solar Guild')).toBeInTheDocument();
    });
});

describe('MessagesPage: event chat (docs/events-on-the-map.md §2.2, §3)', () => {
    const EVENT_ID = '8f14e45f-ceea-467a-9d3c-1a2b3c4d5e6f';
    const PUBKEY = 'a'.repeat(64);

    const chatView = {
        conversation: { id: EVENT_ID, type: 'event_thread', name: 'Working bee', participants: [], createdBy: 'host-pk', createdAt: '' },
        messages: [],
        readOnly: false,
        readOnlyReason: null,
        canPost: true,
        isHost: true,
        title: 'Working bee',
        eventEndAt: null,
        eventState: 'scheduled',
        privateNote: 'Gate code 1234',
        notice: "Visible to the host, everyone going, and this node's operator.",
    };

    beforeEach(() => {
        vi.clearAllMocks();
        mockConversations = [];
        mockConversationDetails = {};
        mockMessagesByConv = {};
    });

    it('opens an event chat by the event id, and never starts a DM with an id that is not a public key', async () => {
        // A host who has not tapped Going has no conversation row yet, so the id is not in the list.
        vi.mocked(getEventChat).mockResolvedValue(chatView as any);
        render(<MessagesPage identity={mockIdentity} openConversationId={EVENT_ID} />);

        expect(await screen.findByTestId('event-chat')).toBeInTheDocument();
        expect(await screen.findByTestId('event-chat-pinned-note')).toHaveTextContent('Gate code 1234');
        expect(createConversationApi).not.toHaveBeenCalled();
    });

    it('still starts a DM when the id IS a public key', async () => {
        vi.mocked(getEventChat).mockRejectedValue(new Error('Event not found'));
        render(<MessagesPage identity={mockIdentity} openConversationId={PUBKEY} />);

        await waitFor(() => expect(createConversationApi).toHaveBeenCalledWith('dm', ['my-pubkey', PUBKEY], 'my-pubkey'));
        expect(getEventChat).not.toHaveBeenCalled();
    });

    it("lists an event chat under the event's title", async () => {
        mockConversations = [{
            id: EVENT_ID, type: 'event_thread' as any, name: 'Working bee', participants: ['my-pubkey'],
            createdBy: 'host-pk', unreadCount: 2, createdAt: '2026-09-14T00:00:00Z',
        }];
        render(<MessagesPage identity={mockIdentity} />);
        fireEvent.click(await screen.findByRole('button', { name: /^Groups/ }));
        expect(await screen.findByText('Working bee')).toBeInTheDocument();
    });
});

describe("MessagesPage: the list goes by each chat's newest line, the member's own included (16 Nov 2026)", () => {
    const EVENT_ID = '9e107d9d-372b-4b6a-8f1e-2c3d4e5f6a7b';
    const NAMES = ['Bob', 'Garden crew', 'Working bee'];
    /** The rows' names in the order the list draws them. */
    const rowNames = () => {
        const list = screen.getByTestId('chat-list');
        const at = (name: string) => within(list).queryByText(name);
        return NAMES.filter((n) => at(n)).sort((a, b) => (at(a)!.compareDocumentPosition(at(b)!) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    };
    const bob = (extra: Partial<Conversation>): Conversation => ({
        id: 'conv-bob', type: 'dm', name: null, participants: ['my-pubkey', 'peer-pubkey'], createdBy: 'peer-pubkey', peerCallsign: 'Bob',
        unreadCount: 0, createdAt: '2026-10-01T00:00:00Z', ...extra,
    });
    const crew = (extra: Partial<Conversation>): Conversation => ({
        id: 'grp-crew', type: 'group_thread', name: 'Garden crew', participants: ['my-pubkey', 'peer-pubkey'], createdBy: 'my-pubkey',
        unreadCount: 0, createdAt: '2026-10-01T00:00:00Z', ...extra,
    });
    const workingBee = (extra: Partial<Conversation>): Conversation => ({
        id: EVENT_ID, type: 'event_thread', name: 'Working bee', participants: ['my-pubkey'], createdBy: 'host-pk', unreadCount: 0,
        createdAt: '2026-10-02T00:00:00Z', ...extra,
    });

    beforeEach(() => {
        vi.clearAllMocks();
        resetChatListSendsForTest();
        mockConversationDetails = {};
        mockMessagesByConv = {};
    });

    it('unread is the badge, not the order: a chat read a minute ago sits above one unread since last week, and creation decides nothing', async () => {
        mockConversations = [
            // Made last and three lines unread, but its newest line is a week old.
            bob({ unreadCount: 3, createdAt: '2026-11-16T09:00:00Z', lastMessageAt: '2026-11-09T09:00:00Z' }),
            { id: 'grp-fresh', type: 'group_thread', name: 'Garden crew', participants: ['my-pubkey', 'peer-pubkey'], createdBy: 'my-pubkey',
                unreadCount: 0, createdAt: '2026-09-01T00:00:00Z', lastMessageAt: '2026-11-16T09:59:00Z' },
            workingBee({ lastMessageAt: '2026-11-15T12:00:00Z' }),
        ];
        render(<MessagesPage identity={mockIdentity} />);
        fireEvent.click(await screen.findByRole('button', { name: /^Groups/ }));
        await screen.findByText('Garden crew');
        expect(rowNames()).toEqual(['Garden crew', 'Working bee']);
        fireEvent.click(screen.getByRole('button', { name: 'Messages' }));
        expect(rowNames()).toEqual(['Bob']);
    });

    it("a line the member sends moves that chat to the top of their own list at once, before the community's list has it", async () => {
        mockConversations = [crew({ lastMessageAt: '2026-11-16T09:59:00Z' }), workingBee({ lastMessageAt: '2026-11-15T12:00:00Z' })];
        vi.mocked(getEventChat).mockResolvedValue({
            conversation: { id: EVENT_ID, type: 'event_thread', name: 'Working bee', participants: [], createdBy: 'host-pk', createdAt: '' },
            messages: [], readOnly: false, readOnlyReason: null, canPost: true, isHost: false, title: 'Working bee', eventEndAt: null,
            eventState: 'scheduled', privateNote: null, notice: "Visible to the host, everyone going, and this node's operator.",
        } as any);
        vi.mocked(postEventChatMessage).mockResolvedValue({ success: true, message: {} } as any);
        render(<MessagesPage identity={mockIdentity} />);
        fireEvent.click(await screen.findByRole('button', { name: /^Groups/ }));
        await screen.findByText('Working bee');
        expect(rowNames()).toEqual(['Garden crew', 'Working bee']);

        fireEvent.click(screen.getByText('Working bee'));
        const box = await screen.findByPlaceholderText('Message everyone going…');
        fireEvent.change(box, { target: { value: 'Bringing gloves' } });
        await act(async () => { fireEvent.keyDown(box, { key: 'Enter' }); });
        await waitFor(() => expect(postEventChatMessage).toHaveBeenCalledWith(EVENT_ID, 'Bringing gloves'));
        fireEvent.click(screen.getByRole('button', { name: 'Back to chats' }));
        await screen.findByTestId('chat-list');
        // The community's list (this test's node) still knows no line of hers: the move is this tab's own, at once.
        await waitFor(() => expect(rowNames()).toEqual(['Working bee', 'Garden crew']));
    });

    it('two list loads overlapping: the older answer landing last never replaces the newer list (#3225 review)', async () => {
        syncActivityListeners = [];
        const older = [crew({ lastMessageAt: '2026-11-16T09:59:00Z' }), workingBee({ lastMessageAt: '2026-11-15T12:00:00Z' })];
        const newer = [crew({ lastMessageAt: '2026-11-16T09:59:00Z' }), workingBee({ lastMessageAt: '2026-11-16T10:01:00Z' })];
        mockConversations = older;
        render(<MessagesPage identity={mockIdentity} />);
        fireEvent.click(await screen.findByRole('button', { name: /^Groups/ }));
        await screen.findByText('Working bee');
        expect(rowNames()).toEqual(['Garden crew', 'Working bee']);
        // Two sync nudges: the first ask's answer is slow, the second's comes back first, with a new line in the event chat.
        let answerFirst!: (v: unknown) => void;
        vi.mocked(getConversations)
            .mockImplementationOnce(() => new Promise((resolve) => { answerFirst = resolve; }) as any)
            .mockImplementationOnce(async () => ({ conversations: newer, totalUnread: 0 }) as any);
        const nudge = () => Promise.all(syncActivityListeners.map((l) => l()));
        let first!: Promise<unknown>;
        await act(async () => { first = nudge(); await nudge(); });
        await waitFor(() => expect(rowNames()).toEqual(['Working bee', 'Garden crew']));
        // The first ask answers last, with the list from before that line.
        await act(async () => { answerFirst({ conversations: older, totalUnread: 0 }); await first; });
        expect(rowNames()).toEqual(['Working bee', 'Garden crew']);
    });
});

describe('MessagesPage: paste or drop a picture into a chat', () => {
    const GROUP_ID = 'group-1';

    /**
     * The photo path runs a picked file through an <img> and a <canvas>, neither of
     * which jsdom decodes. These stand in for them so the test exercises our code
     * rather than the browser's, and are restored after each test.
     */
    let restoreBrowserStubs: Array<() => void> = [];

    function stubImagePipeline() {
        const originalImage = window.Image;
        class FakeImage {
            onload: (() => void) | null = null;
            onerror: (() => void) | null = null;
            width = 800;
            height = 600;
            set src(_value: string) {
                setTimeout(() => this.onload?.(), 0);
            }
        }
        (window as any).Image = FakeImage;
        restoreBrowserStubs.push(() => { (window as any).Image = originalImage; });

        const originalGetContext = window.HTMLCanvasElement.prototype.getContext;
        const originalToDataUrl = window.HTMLCanvasElement.prototype.toDataURL;
        (window.HTMLCanvasElement.prototype as any).getContext = () => ({ drawImage: () => {} });
        (window.HTMLCanvasElement.prototype as any).toDataURL = () => 'data:image/jpeg;base64,resized';
        restoreBrowserStubs.push(() => {
            (window.HTMLCanvasElement.prototype as any).getContext = originalGetContext;
            (window.HTMLCanvasElement.prototype as any).toDataURL = originalToDataUrl;
        });

        const originalCreate = (URL as any).createObjectURL;
        const originalRevoke = (URL as any).revokeObjectURL;
        (URL as any).createObjectURL = () => 'blob:preview';
        (URL as any).revokeObjectURL = () => {};
        restoreBrowserStubs.push(() => {
            (URL as any).createObjectURL = originalCreate;
            (URL as any).revokeObjectURL = originalRevoke;
        });
    }

    function pictureFile(name = 'screenshot.png', type = 'image/png', size = 4096): File {
        const file = new File([new Uint8Array(1)], name, { type });
        Object.defineProperty(file, 'size', { value: size });
        return file;
    }

    /** A clipboard carrying a screenshot, as Chrome and Firefox present one. */
    function imageClipboard(file: File) {
        return {
            files: [file],
            items: [{ kind: 'file', type: file.type, getAsFile: () => file }],
            types: ['Files'],
        };
    }

    /**
     * Opens a conversation and waits until it is *fully* open, which is not the same thing as
     * the composer being on screen.
     *
     * The composer only renders once `activeConv` is set, so `findByPlaceholderText` resolves on
     * that very commit — before its passive effects have run. One of them, "leaving a conversation
     * drops anything it was holding" (MessagesPage.tsx), is keyed on `activeConv?.id` and so also
     * fires on the commit where that id first becomes non-null, clearing the pending image, the
     * notice and the drop highlight. A paste or a drop fired in that gap sets its state first and
     * the queued effect resets it afterwards; nothing re-renders, so the wait that follows polls a
     * DOM that will never change and burns the whole 15 s budget before failing.
     *
     * React schedules that flush as a macrotask, and RTL's async wrapper drains it with a
     * `setTimeout(…, 0)` before `findBy*` returns. The margin is ~1 ms on an idle box — measured
     * here as composer-in-DOM at +31 ms, effect at +41 ms, `findBy*` returning at +42 ms — and a
     * loaded CI runner loses it (#1073, where two different tests in this block failed on two
     * different runs). Draining the mount effects here closes the gap for every test in the block,
     * which is why they all open their chat through this helper.
     */
    async function openChat(conversationId: string) {
        render(<MessagesPage identity={mockIdentity} openConversationId={conversationId} />);
        const composer = await screen.findByPlaceholderText('Message...');
        await act(async () => {});   // let the mount effects land before anything is pasted or dropped
        return composer;
    }

    async function openDm() {
        return await openChat('conv-1');
    }

    beforeEach(() => {
        vi.clearAllMocks();
        restoreBrowserStubs = [];
        stubImagePipeline();
        window.alert = vi.fn();

        mockConversations = [
            {
                id: 'conv-1', type: 'dm', name: null,
                participants: ['my-pubkey', 'peer-pubkey'], createdBy: 'my-pubkey',
                peerCallsign: 'Bob', unreadCount: 0, createdAt: '2026-09-14T00:00:00Z',
            },
            {
                id: GROUP_ID, type: 'group_thread' as any, name: 'Garden crew',
                participants: ['my-pubkey', 'peer-pubkey', 'other-pubkey'], createdBy: 'my-pubkey',
                unreadCount: 0, createdAt: '2026-09-14T00:00:00Z',
            },
        ];
        mockConversationDetails = { 'conv-1': mockConversations[0], [GROUP_ID]: mockConversations[1] };
        mockMessagesByConv = { 'conv-1': [], [GROUP_ID]: [] };

        vi.mocked(getConversationMessages).mockImplementation(async (convId: string) => ({
            conversation: mockConversationDetails[convId],
            messages: mockMessagesByConv[convId] || [],
        }));
    });

    afterEach(() => {
        for (const restore of restoreBrowserStubs) restore();
        restoreBrowserStubs = [];
    });

    it('a pasted picture opens the preview, and Send puts it down the photo path with the typed caption', async () => {
        const composer = await openDm();
        const file = pictureFile();

        fireEvent.change(composer, { target: { value: 'the back fence' } });
        fireEvent.paste(composer, { clipboardData: imageClipboard(file) });

        const preview = await screen.findByTestId('chat-image-preview');
        expect(preview).toHaveTextContent('caption');

        fireEvent.click(screen.getByRole('button', { name: 'Send' }));

        await waitFor(() => expect(sendMessageApi).toHaveBeenCalledTimes(1));
        // The picture and its caption are sealed to the same new message id, each as its own part, and the id goes too.
        const [picture, caption] = vi.mocked(sealDmLine).mock.calls.map(c => c[2]);
        expect(picture).toMatchObject({ senderPubHex: 'my-pubkey', part: 'attachment' });
        expect(caption).toMatchObject({ senderPubHex: 'my-pubkey', part: 'body', messageId: picture.messageId });
        expect(sendMessageApi).toHaveBeenCalledWith(
            'conv-1', 'my-pubkey',
            'the back fence', '00000',        // the caption, encrypted into the message body
            'image',
            { data: 'data:image/jpeg;base64,resized', nonce: '00000', mime: 'image/jpeg' },
            undefined,   // nothing beside the line: each part's signature is in its own ciphertext (format 4)
            picture.messageId,
        );

        // Sent: the preview closes and the draft is cleared, as an ordinary send does.
        await waitFor(() => expect(screen.queryByTestId('chat-image-preview')).not.toBeInTheDocument());
        expect((composer as HTMLTextAreaElement).value).toBe('');
    });

    it('a text-only paste is left alone: nothing is prevented and no preview appears', async () => {
        const composer = await openDm();

        const paste = createEvent.paste(composer, {
            clipboardData: {
                files: [],
                items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }],
                types: ['text/plain'],
            },
        });
        fireEvent(composer, paste);

        expect(paste.defaultPrevented).toBe(false);
        expect(screen.queryByTestId('chat-image-preview')).not.toBeInTheDocument();
        expect(sendMessageApi).not.toHaveBeenCalled();
    });

    it('a dropped picture opens the same preview', async () => {
        const composer = await openDm();

        fireEvent.drop(composer, { dataTransfer: imageClipboard(pictureFile('dropped.jpg', 'image/jpeg')) });

        expect(await screen.findByTestId('chat-image-preview')).toBeInTheDocument();
        expect(sendMessageApi).not.toHaveBeenCalled();
    });

    it('a dropped file that is not a picture is still swallowed, not opened by the browser', async () => {
        const composer = await openDm();
        const pdf = pictureFile('minutes.pdf', 'application/pdf');

        // The chat asked for this drop in onDragOver, so it owes it a
        // preventDefault. Without one the browser navigates the tab to the file
        // and the whole session — chat, unsent draft — goes with it.
        const drop = createEvent.drop(composer, {
            dataTransfer: {
                files: [pdf],
                items: [{ kind: 'file', type: 'application/pdf', getAsFile: () => pdf }],
                types: ['Files'],
            },
        });
        fireEvent(composer, drop);

        expect(drop.defaultPrevented).toBe(true);
        expect(screen.queryByTestId('chat-image-preview')).not.toBeInTheDocument();
        expect(sendMessageApi).not.toHaveBeenCalled();
    });

    it('a dropped picture prevents the browser default too', async () => {
        const composer = await openDm();

        const drop = createEvent.drop(composer, {
            dataTransfer: imageClipboard(pictureFile('dropped.jpg', 'image/jpeg')),
        });
        fireEvent(composer, drop);

        expect(drop.defaultPrevented).toBe(true);
        expect(await screen.findByTestId('chat-image-preview')).toBeInTheDocument();
    });

    it('a text-only drop is left to the composer: nothing is prevented', async () => {
        const composer = await openDm();

        const drop = createEvent.drop(composer, {
            dataTransfer: {
                files: [],
                items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }],
                types: ['text/plain'],
            },
        });
        fireEvent(composer, drop);

        expect(drop.defaultPrevented).toBe(false);
        expect(screen.queryByTestId('chat-image-preview')).not.toBeInTheDocument();
    });

    it("in an old node's group chat, never locked here, a pasted picture gets one line of explanation and nothing is sent", async () => {
        const composer = await openChat(GROUP_ID);

        fireEvent.paste(composer, { clipboardData: imageClipboard(pictureFile()) });

        // A group's photo is sealed in this browser; a node from before locked chats would read it (DESIGN-group-chat-photos-fable.md §2.6).
        const notice = await screen.findByTestId('chat-image-notice');
        expect(notice).toHaveTextContent("This community's node is older and can read this group's chat. It will be locked once the node is updated.");
        expect(screen.queryByTestId('chat-image-preview')).not.toBeInTheDocument();
        expect(sendMessageApi).not.toHaveBeenCalled();
        expect(window.alert).not.toHaveBeenCalled();
    });

    it('Cancel closes the preview and sends nothing', async () => {
        const composer = await openDm();
        fireEvent.paste(composer, { clipboardData: imageClipboard(pictureFile()) });
        await screen.findByTestId('chat-image-preview');

        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        await waitFor(() => expect(screen.queryByTestId('chat-image-preview')).not.toBeInTheDocument());
        expect(sendMessageApi).not.toHaveBeenCalled();
    });

    it('Escape closes the preview and sends nothing', async () => {
        const composer = await openDm();
        fireEvent.paste(composer, { clipboardData: imageClipboard(pictureFile()) });
        await screen.findByTestId('chat-image-preview');

        fireEvent.keyDown(composer, { key: 'Escape' });

        await waitFor(() => expect(screen.queryByTestId('chat-image-preview')).not.toBeInTheDocument());
        expect(sendMessageApi).not.toHaveBeenCalled();
    });

    /**
     * With a photo waiting, a key belongs to what is open in front of it. Two listeners on the window hear it, the page's and
     * the open menu's, in the order they were added: the page adds its own again each time it draws. So each case runs both
     * ways: the menu opened last, and the page drawn last. A real browser lets React draw between two listeners, so by the
     * second one the menu may be gone from the page: `draws` does that here, where a test's event would hold it back.
     */
    describe('what is open in front of a waiting photo has the keys', () => {
        const LINE = 'the back fence';
        const row = (testId: string) => fireEvent.click(screen.getByTestId(testId));
        const inFront: Array<[string, { open: () => void; shown: () => Element | null }]> = [
            ['a message\'s menu', { open: () => { openMessageMenu(screen.getByText(LINE)); }, shown: () => screen.queryByTestId('message-menu') }],
            ['the chat\'s own menu', { open: () => row('dm-chat-menu-toggle'), shown: () => screen.queryByTestId('chat-menu') }],
            ['how long to mute for, in that menu', { open: () => { row('dm-chat-menu-toggle'); row('chat-menu-mute'); }, shown: () => screen.queryByTestId('chat-menu') }],
            ['Delete for everyone?', { open: () => { openMessageMenu(screen.getByText(LINE)); row('message-menu-delete'); }, shown: () => screen.queryByRole('heading', { name: 'Delete for everyone?' }) }],
        ];
        /** Closes on Escape and marks the key as nobody's, as a group's page does (GroupDetailModal.tsx). */
        function Sheet() {
            const [open, setOpen] = React.useState(true);
            React.useEffect(() => {
                const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
                window.addEventListener('keydown', onKey);
                return () => window.removeEventListener('keydown', onKey);
            }, []);
            return open ? <div role="dialog" aria-modal="true" data-testid="sheet" /> : null;
        }
        /** A page App draws over the chat, as a member's profile (held to its source below): it closes on Escape, and is no dialog, as the side menu beside it stays in use. */
        function PageOver() {
            const [open, setOpen] = React.useState(true);
            React.useEffect(() => {
                const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); } };
                window.addEventListener('keydown', onKey);
                return () => window.removeEventListener('keydown', onKey);
            }, []);
            return open ? <div className="page-overlay z-[110]" data-testid="page-over"><h2>Bob</h2></div> : null;
        }
        it('the pages App draws over a chat are marked so, by the class that places them', () => {
            for (const page of ['PublicProfilePage', 'TreasuryDetailPage', 'ShopDetailPage', 'ToolsPage']) expect(readFileSync(path.join(__dirname, `${page}.tsx`), 'utf8').includes(' className="page-overlay z-[110]'), page).toBe(true);
            expect(readFileSync(path.join(__dirname, '../App.tsx'), 'utf8')).toMatch(/data-testid="settings-overlay" className="page-overlay"/);
        });
        const draws = () => flushSync(() => {});
        afterEach(() => window.removeEventListener('keydown', draws));

        for (const last of ['opened', 'page'] as const) {
            for (const [name, front] of [...inFront, ['a sheet that marks no key', { open: () => { render(<Sheet />); }, shown: () => screen.queryByTestId('sheet') }] as const,
                ['a member\'s profile over the chat', { open: () => { render(<PageOver />); }, shown: () => screen.queryByTestId('page-over') }] as const]) {
                it(`${name}, ${last === 'opened' ? 'opened last' : 'the page drawn last'}: Escape closes only that, Enter sends nothing, and the next Escape drops the photo`, async () => {
                    mockMessagesByConv['conv-1'] = [{ id: 'm-1', conversationId: 'conv-1', authorPubkey: 'my-pubkey', ciphertext: LINE, nonce: '00000', timestamp: new Date(Date.now() - 60_000).toISOString() } as ApiMessage];
                    const view = render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
                    const composer = await screen.findByPlaceholderText('Message...');
                    await screen.findByText(LINE);
                    await act(async () => {});
                    fireEvent.paste(composer, { clipboardData: imageClipboard(pictureFile()) });
                    await screen.findByTestId('chat-image-preview');

                    front.open();
                    expect(front.shown()).not.toBeNull();
                    window.addEventListener('keydown', draws);
                    if (last === 'page') view.rerender(<MessagesPage identity={{ ...mockIdentity }} openConversationId="conv-1" />);

                    // Enter with the keys on what is no button: a dialog's heading, where they start.
                    const heading = front.shown()!.querySelector('h2') ?? front.shown()!;
                    fireEvent.keyDown(heading, { key: 'Enter' });
                    await act(async () => {});
                    expect(sendMessageApi).not.toHaveBeenCalled();
                    expect(front.shown()).not.toBeNull();

                    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
                    await act(async () => {});
                    expect(front.shown()).toBeNull();
                    expect(screen.getByTestId('chat-image-preview')).toBeInTheDocument();

                    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
                    await waitFor(() => expect(screen.queryByTestId('chat-image-preview')).not.toBeInTheDocument());
                    expect(sendMessageApi).not.toHaveBeenCalled();
                });
            }
        }
    });

    it('Enter sends the previewed picture instead of the text underneath it', async () => {
        const composer = await openDm();
        fireEvent.change(composer, { target: { value: 'look at this' } });
        fireEvent.paste(composer, { clipboardData: imageClipboard(pictureFile()) });
        await screen.findByTestId('chat-image-preview');

        fireEvent.keyDown(composer, { key: 'Enter' });

        await waitFor(() => expect(sendMessageApi).toHaveBeenCalledTimes(1));
        expect(vi.mocked(sendMessageApi).mock.calls[0][4]).toBe('image');
        expect(vi.mocked(sendMessageApi).mock.calls[0][2]).toBe('look at this');
    });

    it("a DM whose other person's key isn't known yet: the picture isn't sent, the preview and caption stay, one line says why", async () => {
        mockConversationDetails = { ...mockConversationDetails, 'conv-1': { ...mockConversations[0], participants: ['my-pubkey'] } };
        mockConversations = [mockConversationDetails['conv-1'], mockConversations[1]];
        const composer = await openDm();
        fireEvent.change(composer, { target: { value: 'the back fence' } });
        fireEvent.paste(composer, { clipboardData: imageClipboard(pictureFile()) });
        await screen.findByTestId('chat-image-preview');

        fireEvent.click(screen.getByRole('button', { name: 'Send' }));

        expect((await screen.findByTestId('chat-refusal')).querySelector('span')!.textContent).toBe(dmNotLockedLine('Bob'));
        expect(sendMessageApi).not.toHaveBeenCalled();
        expect(encodePlaintext).not.toHaveBeenCalled();
        expect(screen.getByTestId('chat-image-preview')).toBeInTheDocument();
        expect((composer as HTMLTextAreaElement).value).toBe('the back fence');
        expect(window.alert).not.toHaveBeenCalled();
    });

    it('refuses a picture past the size limit, in plain words, without opening the preview', async () => {
        const composer = await openDm();
        const huge = pictureFile('raw.tiff', 'image/tiff', 21 * 1024 * 1024);

        fireEvent.paste(composer, { clipboardData: imageClipboard(huge) });

        const notice = await screen.findByTestId('chat-image-notice');
        expect(notice).toHaveTextContent('20 MB');
        expect(screen.queryByTestId('chat-image-preview')).not.toBeInTheDocument();
        expect(sendMessageApi).not.toHaveBeenCalled();
    });

    it('shows a drop highlight while a file is being dragged over the chat', async () => {
        const composer = await openDm();

        fireEvent.dragEnter(composer, { dataTransfer: { files: [], items: [], types: ['Files'] } });
        expect(await screen.findByTestId('chat-drop-hint')).toBeInTheDocument();

        fireEvent.dragLeave(composer, { dataTransfer: { files: [], items: [], types: ['Files'] } });
        await waitFor(() => expect(screen.queryByTestId('chat-drop-hint')).not.toBeInTheDocument());
    });

    it('a photo carrying a caption shows it under the picture, as the phone does', async () => {
        mockMessagesByConv['conv-1'] = [{
            id: 'img-1', conversationId: 'conv-1', authorPubkey: 'peer-pubkey',
            ciphertext: 'the back fence', nonce: '00000', type: 'image',
            timestamp: '2026-09-14T00:00:00.000Z',
        } as ApiMessage];

        await openChat('conv-1');

        expect(await screen.findByText('the back fence')).toBeInTheDocument();
    });
});

describe("MessagesPage: the node's refusal in the composer (G11-e, design G11 §6)", () => {
    const NEW_PEOPLE = 'While your account is new you can message 10 new people in any 24 hours. You can message someone new again in about 3 hours. Replying to someone who wrote to you first is not limited. New accounts have these limits for their first 3 days, and until 3 of their posts have stayed up.';
    const MUTED = "Three of your posts were removed by the community's moderators in the last 30 days, so you can't post or send messages here until a moderator lifts this. You can still read, edit your profile and leave.";
    const PEER = 'a'.repeat(64);
    /** What `request` throws for a refusal: the node's `error` as the message, with its status and code. */
    const refusal = (status: number, code: string, message: string) => Object.assign(new Error(message), { status, code });

    beforeEach(() => {
        vi.clearAllMocks();
        window.alert = vi.fn();
        mockConversations = [{
            id: 'conv-1', type: 'dm', name: null,
            participants: ['my-pubkey', 'peer-pubkey'], createdBy: 'my-pubkey',
            peerCallsign: 'Bob', unreadCount: 0, createdAt: '2026-09-14T00:00:00Z',
        }];
        mockConversationDetails = { 'conv-1': mockConversations[0] };
        mockMessagesByConv = { 'conv-1': [] };
        vi.mocked(getConversationMessages).mockImplementation(async (convId: string) => ({
            conversation: mockConversationDetails[convId],
            messages: mockMessagesByConv[convId] || [],
        }));
    });

    async function typeAndSend(text: string) {
        render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
        const composer = await screen.findByPlaceholderText('Message...');
        await act(async () => {});
        fireEvent.change(composer, { target: { value: text } });
        await act(async () => { fireEvent.keyDown(composer, { key: 'Enter' }); });
        return composer as HTMLTextAreaElement;
    }

    it("429 probation_limit on a send: the node's words above the composer, word for word, and the draft kept", async () => {
        vi.mocked(sendMessageApi).mockRejectedValue(refusal(429, 'probation_limit', NEW_PEOPLE));
        const composer = await typeAndSend('hello there');
        const said = await screen.findByTestId('chat-refusal');
        expect(said).toHaveAttribute('role', 'alert');
        expect(said.querySelector('span')!.textContent).toBe(NEW_PEOPLE);
        expect(window.alert).not.toHaveBeenCalled();
        expect(composer.value).toBe('hello there');
    });

    // R1 (engine/request-limits.ts): reports cleared their requests, and the composer says so where it was refused.
    it("403 dm_requests_limited on a send: the node's words above the composer, word for word, and no alert", async () => {
        const LIMITED = "People you wrote to reported your message requests, so they were cleared and you can't send new ones until 2026-11-08. You can still answer people who wrote to you, and post.";
        vi.mocked(sendMessageApi).mockRejectedValue(refusal(403, 'dm_requests_limited', LIMITED));
        await typeAndSend('hello there');
        expect((await screen.findByTestId('chat-refusal')).querySelector('span')!.textContent).toBe(LIMITED);
        expect(window.alert).not.toHaveBeenCalled();
    });

    it('403 dm_requests_limited on a send, in Spanish: the rule worded by the app, still "no puedes" and still dated; the node\'s English is the fallback', async () => {
        const LIMITED = "People you wrote to reported your message requests, so they were cleared and you can't send new ones until 2026-11-08. You can still answer people who wrote to you, and post.";
        const es = JSON.parse(readFileSync(path.resolve(__dirname, '../../../../packages/beanpool-core/words/es.json'), 'utf8'));
        setLanguage('es', [es]);
        onTestFinished(() => setLanguage('en'));
        vi.mocked(sendMessageApi).mockRejectedValue(refusal(403, 'dm_requests_limited', LIMITED));
        await typeAndSend('hello there');
        const said = (await screen.findByTestId('chat-refusal')).querySelector('span')!.textContent;
        expect(said).toBe('Personas a las que escribiste denunciaron tus solicitudes de mensaje, así que se borraron y no puedes enviar nuevas hasta el 2026-11-08. Todavía puedes responder a quienes te escribieron y publicar.');
        expect(window.alert).not.toHaveBeenCalled();
    });

    it('403 dm_requests_limited in words the app does not know (another node\'s): shown as given, even in Spanish', async () => {
        const es = JSON.parse(readFileSync(path.resolve(__dirname, '../../../../packages/beanpool-core/words/es.json'), 'utf8'));
        setLanguage('es', [es]);
        onTestFinished(() => setLanguage('en'));
        vi.mocked(sendMessageApi).mockRejectedValue(refusal(403, 'dm_requests_limited', 'Message requests are paused here.'));
        await typeAndSend('hello there');
        expect((await screen.findByTestId('chat-refusal')).querySelector('span')!.textContent).toBe('Message requests are paused here.');
    });

    it("403 moderation_muted on a send: the node's words, word for word", async () => {
        vi.mocked(sendMessageApi).mockRejectedValue(refusal(403, 'moderation_muted', MUTED));
        await typeAndSend('hello there');
        expect((await screen.findByTestId('chat-refusal')).querySelector('span')!.textContent).toBe(MUTED);
        expect(window.alert).not.toHaveBeenCalled();
    });

    it('a send that goes through clears it, and any other failure is left as it was', async () => {
        vi.mocked(sendMessageApi).mockRejectedValueOnce(refusal(403, 'moderation_muted', MUTED));
        const composer = await typeAndSend('first');
        await screen.findByTestId('chat-refusal');
        vi.mocked(sendMessageApi).mockResolvedValueOnce({ success: true } as any);
        await act(async () => { fireEvent.keyDown(composer, { key: 'Enter' }); });
        await waitFor(() => expect(screen.queryByTestId('chat-refusal')).toBeNull());

        vi.mocked(sendMessageApi).mockRejectedValueOnce(new Error('Network down'));
        fireEvent.change(composer, { target: { value: 'second' } });
        await act(async () => { fireEvent.keyDown(composer, { key: 'Enter' }); });
        // A send asks the record of locked group chats first (lib/group-hold.ts): the failure comes a few ticks later.
        await waitFor(() => expect(window.alert).toHaveBeenCalledWith('Network down'));
        expect(screen.queryByTestId('chat-refusal')).toBeNull();
    });

    it("opening a conversation with someone new from New DM: the node's refusal in place, not an alert", async () => {
        vi.mocked(createConversationApi).mockRejectedValue(refusal(429, 'probation_limit', NEW_PEOPLE));
        render(<MessagesPage identity={mockIdentity} />);
        await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'New message' })); });
        await act(async () => { fireEvent.click(await screen.findByText('Charlie')); });
        expect((await screen.findByTestId('chat-refusal')).querySelector('span')!.textContent).toBe(NEW_PEOPLE);
        expect(window.alert).not.toHaveBeenCalled();
    });

    it("arriving to message someone by their key (a profile's Message): the refusal is shown, where it used to be dropped", async () => {
        vi.mocked(createConversationApi).mockRejectedValue(refusal(429, 'probation_limit', NEW_PEOPLE));
        render(<MessagesPage identity={mockIdentity} openConversationId={PEER} />);
        expect((await screen.findByTestId('chat-refusal')).querySelector('span')!.textContent).toBe(NEW_PEOPLE);
        // Offline stays quiet, as before.
        cleanup();
        vi.mocked(createConversationApi).mockClear();
        vi.mocked(createConversationApi).mockRejectedValue(new Error('Failed to fetch'));
        render(<MessagesPage identity={mockIdentity} openConversationId={PEER} />);
        await waitFor(() => expect(createConversationApi).toHaveBeenCalledTimes(1));
        await act(async () => {});
        expect(screen.queryByTestId('chat-refusal')).toBeNull();
        expect(window.alert).not.toHaveBeenCalled();
    });

    // A paused account opens no new conversation (removal by vote S1): the node answers 403 `paused` in its words. Each way
    // in by someone's key lands here with that key (App.tsx's onMessage, PeoplePage's onNavigate), a Collaborate or a Nudge
    // with its message waiting (lib/archetypes setChatPrefill).
    const PAUSED = 'Your account here is paused for now, so you can’t start a new conversation. You can still answer the ones you’re in.';
    it.each([
        { way: "Message on someone's profile", prefill: null },
        { way: 'Message on People', prefill: null },
        { way: "Collaborate on someone's profile", prefill: 'Hey Bob! Want to work on this together?' },
        { way: "Nudge in Chat on someone's profile", prefill: 'Hey Bob! Take the 60-second working style quiz on your profile.' },
    ])("403 paused arriving by $way: the node's words, never a tap that says nothing", async ({ prefill }) => {
        // clearAllMocks keeps an implementation, so the waiting message is put back to none whatever happens here.
        vi.mocked(consumeChatPrefill).mockImplementation(() => prefill);
        try {
            vi.mocked(createConversationApi).mockRejectedValue(refusal(403, 'paused', PAUSED));
            render(<MessagesPage identity={mockIdentity} openConversationId={PEER} />);
            const said = await screen.findByTestId('chat-refusal');
            expect(said).toHaveAttribute('role', 'alert');
            expect(said.querySelector('span')!.textContent).toBe(PAUSED);
            expect(createConversationApi).toHaveBeenCalledTimes(1);
            expect(window.alert).not.toHaveBeenCalled();
            // Nothing opened, so no composer holds the waiting message.
            expect(screen.queryByPlaceholderText('Message...')).toBeNull();
        } finally {
            vi.mocked(consumeChatPrefill).mockImplementation(() => null);
        }
    });

    it("403 paused from New DM: the node's words in place, as a new account's limit is", async () => {
        vi.mocked(createConversationApi).mockRejectedValue(refusal(403, 'paused', PAUSED));
        render(<MessagesPage identity={mockIdentity} />);
        await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'New message' })); });
        await act(async () => { fireEvent.click(await screen.findByText('Charlie')); });
        expect((await screen.findByTestId('chat-refusal')).querySelector('span')!.textContent).toBe(PAUSED);
        expect(window.alert).not.toHaveBeenCalled();
    });
});

describe('MessagesPage: a DM that cannot be locked is not sent (PR #1283 review)', () => {
    const LOCKED_NONCE = 'x25519-xc20p-v2:bG9ja2VkLWZvci10ZXN0cy1vbmx5LTI0Yg==';
    const BOB_LINE = dmNotLockedLine('Bob');
    const dmWith = (participants: string[]): Conversation => ({
        id: 'conv-1', type: 'dm', name: null, participants, createdBy: 'my-pubkey',
        peerCallsign: 'Bob', unreadCount: 0, createdAt: '2026-09-14T00:00:00Z',
    } as Conversation);

    beforeEach(() => {
        vi.clearAllMocks();
        window.alert = vi.fn();
        // Bob's key isn't known yet: the conversation, here and on the node, holds only me.
        mockConversations = [dmWith(['my-pubkey'])];
        mockConversationDetails = { 'conv-1': mockConversations[0] };
        mockMessagesByConv = { 'conv-1': [] };
        vi.mocked(getConversationMessages).mockImplementation(async (convId: string) => ({
            conversation: mockConversationDetails[convId],
            messages: mockMessagesByConv[convId] || [],
        }));
        vi.mocked(sealDmLine).mockImplementation((text: string) => ({ ciphertext: `locked:${text}`, nonce: LOCKED_NONCE }));
    });

    afterEach(() => {
        vi.mocked(sealDmLine).mockImplementation((text: string) => ({ ciphertext: text, nonce: '00000' }));
    });

    async function openDm() {
        render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
        const composer = await screen.findByPlaceholderText('Message...');
        await act(async () => {});
        return composer as HTMLTextAreaElement;
    }
    async function pressEnter(composer: HTMLElement) {
        await act(async () => { fireEvent.keyDown(composer, { key: 'Enter' }); });
    }
    const said = () => screen.queryByTestId('chat-refusal')?.querySelector('span')?.textContent ?? null;

    it("no key for Bob yet: nothing is sent, the words stay in the box, and one plain line says why", async () => {
        const composer = await openDm();
        fireEvent.change(composer, { target: { value: 'meet at the gate at 6' } });
        const fetchesBefore = vi.mocked(getConversationMessages).mock.calls.length;
        await pressEnter(composer);

        await waitFor(() => expect(said()).toBe(BOB_LINE));
        expect(sendMessageApi).not.toHaveBeenCalled();
        expect(encodePlaintext).not.toHaveBeenCalled();
        expect(composer.value).toBe('meet at the gate at 6');
        expect(window.alert).not.toHaveBeenCalled();
        // It asked the node for the conversation again before giving up.
        expect(vi.mocked(getConversationMessages).mock.calls.length).toBeGreaterThan(fetchesBefore);
    });

    it("Send again once Bob's key has arrived: it goes, locked, once, and the line goes with it", async () => {
        const composer = await openDm();
        fireEvent.change(composer, { target: { value: 'meet at the gate at 6' } });
        await pressEnter(composer);
        await waitFor(() => expect(said()).toBe(BOB_LINE));

        mockConversationDetails = { 'conv-1': dmWith(['my-pubkey', 'peer-pubkey']) };
        vi.mocked(sendMessageApi).mockResolvedValueOnce({ success: true } as any);
        await pressEnter(composer);

        await waitFor(() => expect(sendMessageApi).toHaveBeenCalledTimes(1));
        // Sealed as me, to a new message id, and that id goes to the node with it: the node stores the line under it.
        const sealedTo = vi.mocked(sealDmLine).mock.calls.at(-1)![2];
        expect(sealedTo.senderPubHex).toBe('my-pubkey');
        expect(sealedTo.messageId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
        expect(sendMessageApi).toHaveBeenCalledWith('conv-1', 'my-pubkey', 'locked:meet at the gate at 6', LOCKED_NONCE, undefined, undefined, undefined, sealedTo.messageId);
        expect(encodePlaintext).not.toHaveBeenCalled();
        await waitFor(() => expect(said()).toBeNull());
        expect(composer.value).toBe('');
    });

    it('the encryption throws: nothing is sent, and the same line', async () => {
        mockConversations = [dmWith(['my-pubkey', 'peer-pubkey'])];
        mockConversationDetails = { 'conv-1': mockConversations[0] };
        vi.mocked(sealDmLine).mockImplementation(() => { throw new Error('bad point'); });
        const composer = await openDm();
        fireEvent.change(composer, { target: { value: 'hello' } });
        await pressEnter(composer);

        await waitFor(() => expect(said()).toBe(BOB_LINE));
        expect(sendMessageApi).not.toHaveBeenCalled();
        expect(encodePlaintext).not.toHaveBeenCalled();
        expect(composer.value).toBe('hello');
        expect(window.alert).not.toHaveBeenCalled();
    });

    it('an edit follows the same rule: not sent, still editing, the new words kept; sent locked once the key is there', async () => {
        mockMessagesByConv = {
            'conv-1': [{
                id: 'msg-mine', conversationId: 'conv-1', authorPubkey: 'my-pubkey',
                ciphertext: 'meet at 6', nonce: '00000', timestamp: new Date().toISOString(),
            } as ApiMessage],
        };
        const composer = await openDm();
        await pressInMessageMenu(await screen.findByText('meet at 6'), 'edit');
        fireEvent.change(composer, { target: { value: 'actually 7' } });
        await pressEnter(composer);

        await waitFor(() => expect(said()).toBe(BOB_LINE));
        expect(editMessageApi).not.toHaveBeenCalled();
        expect(composer.value).toBe('actually 7');
        expect(composer).toHaveAttribute('placeholder', 'Edit message...');

        mockConversationDetails = { 'conv-1': dmWith(['my-pubkey', 'peer-pubkey']) };
        vi.mocked(editMessageApi).mockResolvedValueOnce({ success: true } as any);
        await pressEnter(composer);
        await waitFor(() => expect(editMessageApi).toHaveBeenCalledTimes(1));
        expect(editMessageApi).toHaveBeenCalledWith('msg-mine', 'my-pubkey', 'locked:actually 7', LOCKED_NONCE);
        // An edit is sealed to its own line's id.
        expect(vi.mocked(sealDmLine).mock.calls.at(-1)![2]).toMatchObject({ senderPubHex: 'my-pubkey', messageId: 'msg-mine' });
        expect(encodePlaintext).not.toHaveBeenCalled();
    });

    it('a group chat on a node from before locked chats, never seen locked here, still goes readable (§14.3), and the chat says so', async () => {
        mockConversations = [{
            id: 'group-1', type: 'group_thread' as any, name: 'Garden crew', participants: ['my-pubkey', 'peer-pubkey'],
            createdBy: 'my-pubkey', unreadCount: 0, createdAt: '2026-09-14T00:00:00Z',
        } as Conversation];
        mockConversationDetails = { 'group-1': mockConversations[0] };
        mockMessagesByConv = { 'group-1': [] };
        vi.mocked(sendMessageApi).mockResolvedValueOnce({ success: true } as any);
        // A browser whose lock store reads (with none, nothing readable goes: group-chat-lock-store fails closed).
        vi.stubGlobal('indexedDB', memoryIndexedDB());
        resetGroupChatLockStoreForTest();
        render(<MessagesPage identity={mockIdentity} openConversationId="group-1" />);
        const composer = await screen.findByPlaceholderText('Message...');
        await act(async () => {});
        fireEvent.change(composer, { target: { value: 'swap day on Saturday' } });
        await pressEnter(composer);

        await waitFor(() => expect(sendMessageApi).toHaveBeenCalledTimes(1));
        expect(encodePlaintext).toHaveBeenCalledWith('swap day on Saturday');
        expect(sealDmLine).not.toHaveBeenCalled();
        // The app's own words for such a chat, never the node's notice.
        expect(screen.getByTestId('group-chat-notice').textContent).toContain('This community\'s node is older and can read this group\'s chat.');
        vi.unstubAllGlobals();
    });

    describe('15-minute edit window explanation', () => {
        it('no sentence on old own messages until a menu is opened; it shows once there, under a greyed Edit that does nothing', async () => {
            mockMessagesByConv = {
                'conv-1': [
                    { id: 'm1', conversationId: 'conv-1', authorPubkey: 'my-pubkey', ciphertext: 'old msg 1', nonce: '00000', timestamp: new Date(Date.now() - 16 * 60 * 1000).toISOString() } as ApiMessage,
                    { id: 'm2', conversationId: 'conv-1', authorPubkey: 'my-pubkey', ciphertext: 'old msg 2', nonce: '00000', timestamp: new Date(Date.now() - 30 * 60 * 1000).toISOString() } as ApiMessage,
                    { id: 'm3', conversationId: 'conv-1', authorPubkey: 'my-pubkey', ciphertext: 'old msg 3', nonce: '00000', timestamp: new Date(Date.now() - 90 * 60 * 1000).toISOString() } as ApiMessage,
                    { id: 'm4', conversationId: 'conv-1', authorPubkey: 'my-pubkey', ciphertext: 'old msg 4', nonce: '00000', timestamp: new Date(Date.now() - 120 * 60 * 1000).toISOString() } as ApiMessage,
                ],
            };
            render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
            await screen.findByText('old msg 1');

            // 4 old messages: zero sentences before any click
            expect(screen.queryAllByText('You can edit a message for 15 minutes after sending it.')).toHaveLength(0);

            for (const n of [2, 3, 4]) expect(messageOffers(screen.getByText(`old msg ${n}`))).toContain('editClosed');
            const menu = openMessageMenu(screen.getByText('old msg 1'));
            const edit = within(menu).getByTestId('message-menu-edit-closed');
            expect(edit).toHaveAccessibleName('Edit You can edit a message for 15 minutes after sending it.');
            expect(edit).toHaveAttribute('aria-disabled', 'true');
            fireEvent.click(edit);
            expect(screen.getAllByText('You can edit a message for 15 minutes after sending it.')).toHaveLength(1);
            expect(screen.getByTestId('message-menu')).toBeInTheDocument();
            expect(screen.queryByPlaceholderText('Edit message...')).toBeNull();
        });

        it('offers Edit and no explanation when own DM message is 14 minutes old', async () => {
            mockMessagesByConv = {
                'conv-1': [{
                    id: 'msg-fresh', conversationId: 'conv-1', authorPubkey: 'my-pubkey',
                    ciphertext: 'within window text', nonce: '00000',
                    timestamp: new Date(Date.now() - 14 * 60 * 1000).toISOString(),
                } as ApiMessage],
            };
            render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
            await screen.findByText('within window text');

            const menu = openMessageMenu(screen.getByText('within window text'));
            expect(within(menu).getByTestId('message-menu-edit').textContent).toBe('Edit');
            expect(screen.queryByText('You can edit a message for 15 minutes after sending it.')).toBeNull();
        });

        it('offers no Edit and no explanation on someone else\'s message at 16 minutes old', async () => {
            mockMessagesByConv = {
                'conv-1': [{
                    id: 'msg-peer-old', conversationId: 'conv-1', authorPubkey: 'peer-pubkey',
                    ciphertext: 'peer old text', nonce: '00000',
                    timestamp: new Date(Date.now() - 16 * 60 * 1000).toISOString(),
                } as ApiMessage],
            };
            render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
            const offers = messageOffers(await screen.findByText('peer old text'));
            expect(offers).toContain('reply');
            expect(offers).not.toContain('edit');
            expect(offers).not.toContain('editClosed');
            expect(screen.queryByText('You can edit a message for 15 minutes after sending it.')).toBeNull();
        });

        it('shows the explanation when own group chat message is 16 minutes old and its menu is opened', async () => {
            mockConversations = [{
                id: 'group-1', type: 'group_thread' as any, name: 'Garden crew',
                participants: ['my-pubkey', 'peer-pubkey'], createdBy: 'my-pubkey',
                unreadCount: 0, createdAt: '2026-09-14T00:00:00Z',
            } as Conversation];
            mockConversationDetails = { 'group-1': mockConversations[0] };
            mockMessagesByConv = {
                'group-1': [{
                    id: 'msg-group-old', conversationId: 'group-1', authorPubkey: 'my-pubkey',
                    ciphertext: 'group past window text', nonce: '00000',
                    timestamp: new Date(Date.now() - 16 * 60 * 1000).toISOString(),
                } as ApiMessage],
            };
            render(<MessagesPage identity={mockIdentity} openConversationId="group-1" />);
            await screen.findByText('group past window text');

            expect(screen.queryByText('You can edit a message for 15 minutes after sending it.')).toBeNull();
            openMessageMenu(screen.getByText('group past window text'));
            expect(screen.getByText('You can edit a message for 15 minutes after sending it.')).toBeInTheDocument();
        });

        it('a deleted own message never shows the explanation or an edit button', async () => {
            mockMessagesByConv = {
                'conv-1': [{
                    id: 'msg-deleted', conversationId: 'conv-1', authorPubkey: 'my-pubkey',
                    ciphertext: 'deleted msg', nonce: '00000',
                    type: 'removed',
                    timestamp: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
                } as ApiMessage],
            };
            render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
            expect(messageOffers(await screen.findByText('deleted msg'))).toEqual([]);
            expect(screen.queryByText('You can edit a message for 15 minutes after sending it.')).toBeNull();
        });

        it('the sentence, muted on the menu it is drawn in, meets 4.5:1 in every set (Light, Classic, Dark)', async () => {
            mockMessagesByConv = {
                'conv-1': [{
                    id: 'msg-contrast', conversationId: 'conv-1', authorPubkey: 'my-pubkey',
                    ciphertext: 'contrast test text', nonce: '00000',
                    timestamp: new Date(Date.now() - 16 * 60 * 1000).toISOString(),
                } as ApiMessage],
            };
            render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
            await screen.findByText('contrast test text');

            const menu = openMessageMenu(screen.getByText('contrast test text'));
            // The ink and the ground are read off what is drawn, never a copied hex: the row's own colour (tailwind.config.js gives
            // text-text-muted and nature-900 the library's, per set), on the menu's white, or in the dark sets on nature-900.
            const row = screen.getByText('You can edit a message for 15 minutes after sending it.').closest('button')!;
            expect(row.className).toContain('text-text-muted');
            expect(row.className).not.toMatch(/(^| )(dark:)?(text-bp-ink-danger|opacity-)/);
            expect(menu.className).toMatch(/(^| )bg-white dark:bg-nature-900( |$)/);
            for (const set of BRAND_SETS) {
                const ground = set === 'light' ? '#ffffff' : brandGrounds(set).web.ramp['900'];
                expect(contrastRatio(brandGreys(set).text.web.muted, ground), `the reason in ${set}`).toBeGreaterThanOrEqual(4.5);
            }
        });

        it('an expired Edit keeps the keys in the menu, and once it closes they are the composer\'s to keep', async () => {
            mockMessagesByConv = {
                'conv-1': [{
                    id: 'msg-expired-edit', conversationId: 'conv-1', authorPubkey: 'my-pubkey',
                    ciphertext: 'expired edit text', nonce: '00000',
                    timestamp: new Date(Date.now() - 16 * 60 * 1000).toISOString(),
                } as ApiMessage],
            };
            const { container } = render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
            const words = await screen.findByText('expired edit text');

            const editBtn = within(openMessageMenu(words)).getByTestId('message-menu-edit-closed');
            editBtn.focus();
            fireEvent.click(editBtn);
            expect(document.activeElement).toBe(editBtn);
            fireEvent.keyDown(window, { key: 'Escape' });
            expect(document.activeElement).toBe(messageArrow(words));

            // Re-rendering (e.g. typing in composer) must not steal focus back to the message
            const textarea = container.querySelector('textarea')!;
            textarea.focus();
            expect(document.activeElement).toBe(textarea);
            fireEvent.change(textarea, { target: { value: 'drafting next message' } });
            expect(document.activeElement).toBe(textarea);

            // Focus falling to <body> later (the composer is disabled while a message sends) must not pull it back to the message
            textarea.blur();
            expect(document.activeElement).toBe(document.body);
            fireEvent.change(textarea, { target: { value: 'a re-render while focus is on body' } });
            expect(document.activeElement).toBe(document.body);
        });
    });
});

// G11-e (26 Sep) pinned "a new account is not handed clickable links" with a chat that was NOT a request: the web showed every
// link as plain words. On 9 Nov Marty made the web link as the phone does (core's chat-links.ts; PR #2990), and the phone links in
// an ordinary chat and leaves links out only while the chat is still a request (chat/[id].tsx: onPressUrl={requestMode === 'none' ? openUrl : undefined}).
// So the stranger rule is kept where the phone keeps it, with the original assertions unchanged; the ordinary chat links.
describe('MessagesPage: links in a message (plain text from someone who is only asking; links in a chat, as on the phone)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockConversations = [{
            id: 'conv-1', type: 'dm', name: null,
            participants: ['my-pubkey', 'peer-pubkey'], createdBy: 'my-pubkey',
            peerCallsign: 'Bob', unreadCount: 0, createdAt: '2026-09-14T00:00:00Z',
        }];
        mockConversationDetails = { 'conv-1': mockConversations[0] };
        mockMessagesByConv = {
            'conv-1': [{
                id: 'msg-link', conversationId: 'conv-1', authorPubkey: 'peer-pubkey',
                ciphertext: 'Cheap deals at https://phish.example/win and <a href="https://phish.example/x">click</a> www.phish.example',
                nonce: '00000', timestamp: '2026-09-14T00:00:00.000Z',
            } as ApiMessage],
        };
        vi.mocked(getConversationMessages).mockImplementation(async (convId: string) => ({
            conversation: mockConversationDetails[convId],
            messages: mockMessagesByConv[convId] || [],
        }));
    });

    it('in a request from someone the reader has not accepted: a URL, a www. address and an <a> tag are shown as text, never as a link', async () => {
        mockConversations = [{ ...mockConversations[0], request: { state: 'pending', from: 'peer-pubkey', at: '2026-09-14T00:00:00Z' } } as Conversation];
        mockConversationDetails = { 'conv-1': mockConversations[0] };
        const { container } = render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
        expect(await screen.findByText(/Cheap deals at https:\/\/phish\.example\/win/)).toBeInTheDocument();
        expect(container.textContent).toContain('<a href="https://phish.example/x">click</a>');
        expect(container.querySelectorAll('a[href*="phish.example"]')).toHaveLength(0);
        expect(Array.from(container.querySelectorAll('a')).filter(a => /phish/.test(a.textContent ?? ''))).toHaveLength(0);
    });

    it('in a chat that is not a request: the URL and the www. address are links, and an <a> tag typed into the words is still words, never an element', async () => {
        const { container } = render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
        await screen.findAllByTestId('chat-link');
        // The typed tag is shown character for character.
        expect(container.textContent).toContain('<a href="https://phish.example/x">click</a>');
        const anchors = Array.from(container.querySelectorAll('a'));
        // Every anchor is one this page drew from the words (ChatLinkedText), each one text only, none a tag the sender typed.
        expect(anchors.length).toBeGreaterThan(0);
        for (const a of anchors) {
            expect(a).toHaveAttribute('data-testid', 'chat-link');
            expect(a.childElementCount).toBe(0);
            expect(a).toHaveAttribute('rel', 'noopener noreferrer');
        }
        expect(anchors.map((a) => a.getAttribute('href'))).toContain('https://phish.example/win');
        expect(anchors.map((a) => a.getAttribute('href'))).toContain('https://www.phish.example');
        expect(anchors.filter((a) => a.textContent === 'click')).toHaveLength(0);
    });
});

describe('MessagesPage: a block or an unblock the community did not take is said, never shown as done', () => {
    const OFFLINE_BLOCK = 'Couldn’t reach your community, so they are not blocked. Check your connection and try again.';
    const OFFLINE_UNBLOCK = 'Couldn’t reach your community, so they are still blocked. Check your connection and try again.';

    beforeEach(() => {
        vi.clearAllMocks();
        window.alert = vi.fn();
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        mockConversations = [{
            id: 'conv-1', type: 'dm', name: null, participants: ['my-pubkey', 'peer-pubkey'], createdBy: 'my-pubkey',
            peerCallsign: 'Bob', unreadCount: 0, createdAt: '2026-09-14T00:00:00Z',
        } as Conversation];
        mockConversationDetails = { 'conv-1': mockConversations[0] };
        mockMessagesByConv = { 'conv-1': [] };
        vi.mocked(getConversationMessages).mockImplementation(async (convId: string) => ({
            conversation: mockConversationDetails[convId],
            messages: mockMessagesByConv[convId] || [],
        }));
    });
    afterEach(() => {
        vi.mocked(isUserBlocked).mockReturnValue(false);
        vi.restoreAllMocks();
    });

    it('Block in the chat menu that failed: the community\'s words, and the chat is not shown as blocked', async () => {
        vi.mocked(blockUser).mockRejectedValueOnce(new Error(OFFLINE_BLOCK));
        render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
        fireEvent.click(await screen.findByRole('button', { name: 'Chat menu' }));
        fireEvent.click(screen.getByRole('button', { name: 'Block' }));
        fireEvent.click(within(screen.getByTestId('member-sheet-block')).getByTestId('member-sheet-go'));
        await waitFor(() => expect(screen.getByTestId('member-sheet-error')).toHaveTextContent(OFFLINE_BLOCK));
        // A block alone sends no report (it sent 'Abusive user reported via Chat'), and the browser asks and says nothing.
        expect(blockUser).toHaveBeenCalledWith('peer-pubkey');
        expect(window.confirm).not.toHaveBeenCalled();
        expect(window.alert).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(screen.queryByText(/You have blocked this user/)).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Chat menu' }));
        expect(screen.getByRole('button', { name: 'Block' })).toBeInTheDocument();
    });

    it.each([['Report', 'report'], ['Block', 'block']] as const)('Child safety from %s in the chat menu reaches the owners at once', async (name, kind) => {
        render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
        fireEvent.click(await screen.findByRole('button', { name: 'Chat menu' }));
        fireEvent.click(screen.getByRole('button', { name }));
        await childSafetyGoesAtOnce(kind, 'peer-pubkey', vi.mocked(reportAbuse) as unknown as Mock, vi.mocked(blockUser) as unknown as Mock);
    });

    it('Unblock under a blocked chat that failed: the community\'s words, and it stays blocked', async () => {
        vi.mocked(isUserBlocked).mockReturnValue(true);
        vi.mocked(unblockUser).mockRejectedValueOnce(new Error(OFFLINE_UNBLOCK));
        render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
        const banner = await screen.findByText(/You have blocked this user/);
        fireEvent.click(within(banner.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: 'Unblock' }));
        fireEvent.click(within(screen.getByTestId('member-sheet-unblock')).getByTestId('member-sheet-go'));
        await waitFor(() => expect(screen.getByTestId('member-sheet-error')).toHaveTextContent(OFFLINE_UNBLOCK));
        expect(unblockUser).toHaveBeenCalledWith('peer-pubkey');
        expect(window.confirm).not.toHaveBeenCalled();
        expect(window.alert).not.toHaveBeenCalled();
        expect(screen.getByText(/You have blocked this user/)).toBeInTheDocument();
    });

    it("a DM that lists the blocked person's old key beside their new one is blocked, whichever comes first (review of #3268)", async () => {
        // The member blocked the old key; the list names the new key first. The phone holds the same rule (dm-blocked.ts).
        mockConversations = [{ ...mockConversations[0], participants: ['my-pubkey', 'peer-new', 'peer-old'] } as Conversation];
        mockConversationDetails = { 'conv-1': mockConversations[0] };
        vi.mocked(isUserBlocked).mockImplementation((k: string) => k === 'peer-old');
        render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
        expect(await screen.findByText(/You have blocked this user/)).toBeInTheDocument();
    });

    it('a blocked DM says so under the lines, never among them: the lines scroll, the words stay in view (deciding review of #3285)', async () => {
        // The guest and outside chats are pages that scroll whole (GuestChats/OutsideChats render tests); here the lines
        // scroll in their own box and what closes the chat sits below it, in view whatever the lines have scrolled to.
        vi.mocked(isUserBlocked).mockReturnValue(true);
        render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" />);
        const banner = (await screen.findByText(/You have blocked this user/)).closest('[role="alert"]') as HTMLElement;
        const thread = screen.getByTestId('chat-thread');
        expect(thread.style.overflowY).toBe('auto');
        expect(thread.contains(banner)).toBe(false);
        expect(thread.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
});

describe('MessagesPage: a chat with no picture has one ready-made face, the same in the list and in its header (#2511 review)', () => {
    // The resolver's ready-made face, told apart by what it is chosen from: the page must hand it a key, never a name, as
    // People, MemberAvatar and the phone do, or the same photoless person is one face in the list and another one tap later.
    const preset = (url: string | null | undefined, key?: string | null) => url || (key ? `/preset/${key}` : null);
    const srcs = (root: ParentNode) => Array.from(root.querySelectorAll('img')).map((i) => i.getAttribute('src'));
    const before = vi.mocked(resolveAvatarUrl).getMockImplementation()!;
    const chat = (id: string, extra: Partial<Conversation>): Conversation => ({
        id, type: 'dm', name: null, participants: ['my-pubkey', 'peer-pubkey'], createdBy: 'my-pubkey',
        peerCallsign: 'Bob', peerAvatar: null, unreadCount: 0, createdAt: '2026-10-14T00:00:00Z', ...extra,
    });

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(resolveAvatarUrl).mockImplementation(preset);
        mockConversations = [
            chat('dm-1', {}),
            chat('trade-1', { participants: ['my-pubkey', 'other-pubkey'], peerCallsign: 'Charlie', postId: 'post-1', postTitle: 'Lemons' }),
            // An enterprise's thread: its id is the enterprise's key, and the node names it after the enterprise.
            chat('ent-pubkey', { type: 'enterprise_thread' as Conversation['type'], name: 'Bakery', createdBy: 'peer-pubkey' }),
        ];
        mockConversationDetails = Object.fromEntries(mockConversations.map((c) => [c.id, c]));
        mockMessagesByConv = {};
    });
    afterEach(() => { vi.mocked(resolveAvatarUrl).mockImplementation(before); });

    it("a DM's row and its header both draw the other person's face from their key, never from their name", async () => {
        const { container } = render(<MessagesPage identity={mockIdentity} onOpenProfile={vi.fn()} />);
        await screen.findByText('Bob');
        expect(srcs(container)).toContain('/preset/peer-pubkey');
        expect(srcs(container).filter((src) => src?.startsWith('/preset/') && !src.endsWith('-pubkey'))).toEqual([]);

        fireEvent.click(screen.getByText('Bob'));
        expect(srcs(await screen.findByTestId('dm-header-profile'))).toEqual(['/preset/peer-pubkey']);
    });

    it("a listing's chat badges the other person with the face their own DM has", async () => {
        const { container } = render(<MessagesPage identity={mockIdentity} />);
        await screen.findByText('Bob');
        expect(srcs(container)).toContain('/preset/other-pubkey');
        expect(srcs(container)).not.toContain('/preset/Charlie');
    });

    it("an enterprise's thread is the enterprise's face, from its key, in the list and in its header", async () => {
        const { container } = render(<MessagesPage identity={mockIdentity} onNavigate={vi.fn()} />);
        fireEvent.click(await screen.findByRole('button', { name: /^Groups/ }));
        await screen.findByText('Bakery');
        expect(srcs(container)).toContain('/preset/ent-pubkey');
        expect(srcs(container)).not.toContain('/preset/Bakery');

        fireEvent.click(screen.getByText('Bakery'));
        expect(srcs(await screen.findByTestId('chat-owner-header'))).toEqual(['/preset/ent-pubkey']);
    });
});

describe('MessagesPage: private contacts in Chat (DESIGN-private-contacts-fable.md §3.1, slice C4)', () => {
    it('Import contacts sits left of New message with its hover line, leads New Message, and goes on Groups as New message does', async () => {
        render(<MessagesPage identity={mockIdentity} onNavigate={vi.fn()} />);
        const button = await screen.findByTestId('contacts-button');
        const hover = 'A private contacts list you take wherever you go. Only you can open it.';
        expect(button).toHaveAccessibleName('Import contacts');
        expect(button).toHaveAttribute('title', hover);
        expect(button).toHaveAttribute('aria-description', hover);
        const newMessage = screen.getByRole('button', { name: 'New message' });
        expect(button.compareDocumentPosition(newMessage) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'Groups' }));
        expect(screen.queryByTestId('contacts-button')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Messages' }));

        // The ⓘ is on the Contacts page's own header.
        fireEvent.click(screen.getByTestId('contacts-button'));
        fireEvent.click(await screen.findByRole('button', { name: 'About your private contacts' }));
        expect(screen.getByTestId('contacts-info')).toHaveTextContent('Your private contacts');
        fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
        expect(screen.queryByTestId('contacts-info')).toBeNull();
        cleanup();

        render(<MessagesPage identity={mockIdentity} onNavigate={vi.fn()} />);
        fireEvent.click(await screen.findByRole('button', { name: 'New message' }));
        const row = await screen.findByTestId('new-message-contacts');
        expect(row).toHaveTextContent('👥 Import contacts');
        fireEvent.click(row);
        expect(await screen.findByTestId('contacts-page')).toBeInTheDocument();
    });

    // #3354 review, final re-check: the page's own list had no deadline, so every Message in Contacts waited on it. How to ask for
    // it is handed on, and lib/message-anyone.ts gives it the one deadline (message-target-table.test.ts). Mutation: awaited here -> red.
    it('Message on a contact in another community before the list has come: not waited for here, and it can be tapped again after', async () => {
        const [anyone, contacts] = [await import('../lib/message-anyone'), await import('./ContactsPage')];
        const sent = vi.spyOn(anyone, 'messageOnWeb').mockResolvedValue({ elsewhere: 'https://faraway.example' });
        const answers: Array<string | null> = [];
        const page = vi.spyOn(contacts, 'ContactsPage').mockImplementation(({ onMessageAcross }) => (
            <button type="button" onClick={() => { void onMessageAcross?.([{ key: 'ab'.repeat(32), community: 'https://faraway.example' }], 'Ana').then((a) => answers.push(a)); }}>go</button>
        ));
        vi.mocked(getConversations).mockImplementation(() => new Promise<never>(() => {}));
        try {
            render(<MessagesPage identity={mockIdentity} onNavigate={vi.fn()} />);
            fireEvent.click(await screen.findByTestId('contacts-button'));
            fireEvent.click(await screen.findByRole('button', { name: 'go' }));
            await waitFor(() => expect(answers).toEqual(['https://faraway.example']));
            const listed = sent.mock.calls[0][2];
            expect(typeof listed).toBe('function');
            const asked = vi.mocked(getConversations).mock.calls.length;
            void (listed as () => unknown)();
            expect(vi.mocked(getConversations).mock.calls.length).toBe(asked + 1);
        } finally {
            sent.mockRestore(); page.mockRestore();
            vi.mocked(getConversations).mockReset();
        }
    });
});

describe('MessagesPage: the Chat tab\'s Chats · Forum switch (pages/ChatTabPage.tsx, slice T0)', () => {
    beforeEach(() => {
        mockConversations = [{
            id: 'conv-1', type: 'dm', name: null, participants: ['my-pubkey', 'peer-pubkey'], createdBy: 'my-pubkey',
            peerCallsign: 'Bob', unreadCount: 0, createdAt: '2026-09-14T00:00:00Z',
        } as Conversation];
        mockMessagesByConv = { 'conv-1': [] };
    });

    it('draws the switch it is handed first in the list, above the panes', async () => {
        render(<MessagesPage identity={mockIdentity} frame={<div data-testid="the-frame" />} />);
        const chips = await screen.findByTestId('conversation-filter-chips');
        const frame = screen.getByTestId('the-frame');
        expect(frame.parentElement!.firstElementChild).toBe(frame);
        expect(frame.compareDocumentPosition(chips) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('not over an open conversation, which keeps the whole height it has today', async () => {
        render(<MessagesPage identity={mockIdentity} openConversationId="conv-1" frame={<div data-testid="the-frame" />} />);
        await screen.findByPlaceholderText('Message...');
        expect(screen.queryByTestId('the-frame')).toBeNull();
        expect(screen.queryByTestId('conversation-filter-chips')).toBeNull();
    });

    it('with none handed to it (no forum here), the list is as it was', async () => {
        render(<MessagesPage identity={mockIdentity} />);
        const chips = await screen.findByTestId('conversation-filter-chips');
        expect(chips.parentElement!.querySelector('[role="tablist"]')).toBeNull();
        expect(chips.parentElement!.firstElementChild).toBe(chips);
    });
});
