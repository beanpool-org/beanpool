import { render, screen, act, waitFor, cleanup, within, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { dmLineSigOf, toEd25519Pkcs8 } from '@beanpool/core';
import { MessagesPage } from './MessagesPage';
import type { BeanPoolIdentity } from '../lib/identity';
import type { ApiMessage } from '../lib/api';
import { decideMessageRequest, ignoreAllMessageRequests, getMessageAttachmentApi, reportDmLineApi, sendMessageApi, toggleMessageReactionApi, createConversationApi, getConversationMessages } from '../lib/api';
import { blockUser } from '../lib/blocklist';
import { resolveAvatarUrl } from '../lib/avatar';
import { lockForDm } from '../lib/dm-lock';
import { memoryIndexedDB } from '../lib/memory-indexeddb';
import { resetGroupChatLockStoreForTest } from '../lib/group-chat-lock-store';
import { forgetGroupKeys } from '../lib/group-chat-keys';
import { requestsSeenStoreKey } from '../lib/requests-seen';
import { messageOffers, pressInMessageMenu } from '../message-menu.test-support';

// Message requests in the web app (DESIGN-message-a-friend-fable.md §4, slice S3), against the server's answers as PR #2392
// gives them at 7d20c62d: every listing, read and refusal below was captured from that server on localhost (an open, a first
// line, both people's lists and reads, accept, ignore, ignore all, the refusals) and only its keys, ids and times are this
// suite's own. Real encryption, no crypto mocks: each line is sealed by this app's lib/dm-lock.ts as MessagesPage sends one.

if (typeof window !== 'undefined' && window.HTMLElement) {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
}
const doorbell = vi.hoisted(() => ({ listeners: [] as Array<() => void | Promise<void>> }));
vi.mock('../lib/sync', () => ({
    onSyncActivity: vi.fn((cb: () => void | Promise<void>) => {
        doorbell.listeners.push(cb);
        return () => { doorbell.listeners = doorbell.listeners.filter(l => l !== cb); };
    }),
}));
vi.mock('../lib/blocklist', () => ({
    isUserBlocked: vi.fn(() => false),
    blockUser: vi.fn(async () => true),
    unblockUser: vi.fn(),
    getBlockedUsers: vi.fn(() => []),
    onBlocklistUpdated: vi.fn(() => () => {}),
}));
vi.mock('../lib/archetypes', () => ({ consumeChatPrefill: vi.fn(() => null) }));
vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
// What waits on the global community: the page's answer is the test's, and the file itself is real, so loading it under this
// mock of the api (no copyIdFor) is part of what's tested: Chat loads it for every member (lib/show-on-global.ts).
const waitingOnGlobal = vi.hoisted(() => ({ answer: vi.fn() }));
vi.mock('../lib/show-on-global', async () => ({ ...(await vi.importActual('../lib/show-on-global')), requestsWaitingOnGlobal: waitingOnGlobal.answer }));

/** The node: each member's list, and each conversation as GET /api/messages/:id reads it. */
const node = vi.hoisted(() => ({ list: null as any, reads: {} as Record<string, { conversation: any; messages: any[] }>, gates: {} as Record<string, Promise<void> | undefined> }));
vi.mock('../lib/api', () => ({
    getConversations: vi.fn(async () => node.list),
    getConversationMessages: vi.fn(async (id: string) => {
        if (node.gates[id]) await node.gates[id];
        const read = node.reads[id];
        if (!read) throw Object.assign(new Error('Conversation not found'), { status: 404 });
        return read;
    }),
    getGroupChat: vi.fn(async () => { throw Object.assign(new Error('Not found'), { status: 404 }); }),
    getGroupMembers: vi.fn(async () => []),
    groupKeysNet: {
        get: async () => new Response(JSON.stringify({ error: 'Not found' }), { status: 404 }),
        post: async () => new Response(JSON.stringify({ error: 'Not found' }), { status: 404 }),
    },
    getMembers: vi.fn(async () => []),
    getFriends: vi.fn(async () => []),
    getMyMarketplaceTransactions: vi.fn(async () => []),
    markConversationReadApi: vi.fn(async () => ({ success: true })),
    createConversationApi: vi.fn(),
    getEventChat: vi.fn(),
    sendMessageApi: vi.fn(),
    editMessageApi: vi.fn(),
    reportDmLineApi: vi.fn(async () => ({ success: true })),
    toggleMessageReactionApi: vi.fn(),
    getMessageAttachmentApi: vi.fn(async () => { throw new Error('a photo in a request must not be fetched'); }),
    completeMarketplaceTransaction: vi.fn(),
    cancelMarketplaceTransaction: vi.fn(),
    decideMessageRequest: vi.fn(),
    ignoreAllMessageRequests: vi.fn(),
}));

function person(name: string) {
    const seed = ed25519.utils.randomSecretKey();
    return { name, seed, publicKey: bytesToHex(ed25519.getPublicKey(seed)), privateKey: bytesToHex(toEd25519Pkcs8(seed)) };
}
const ann = person('Ann');   // the person messaged
const bo = person('Bo');     // a stranger to her, who wrote first
const idOf = (p: typeof ann): BeanPoolIdentity => ({ publicKey: p.publicKey, privateKey: p.privateKey, callsign: p.name, createdAt: '2026-09-01T00:00:00Z' });

const CONV = '4c84e75a-0d3f-4a0e-99f1-dd9dfc2c19fc';
const OPENED_AT = '2026-10-23T01:31:26.614Z';
const REQUESTED_AT = '2026-10-23T01:31:26.627Z';   // the request is made by Bo's line (#2392: the 30 days run from it)
const LINE_AT = '2026-10-23T01:31:26.628Z';
const chat = { id: CONV, type: 'dm', participants: [ann.publicKey, bo.publicKey] };
const pending = (from = bo.publicKey) => ({ state: 'pending', from, at: REQUESTED_AT });
/**
 * Bo's own view of his request: the node says whether his next line is its line, by its own count (PR #2404 review 4356625513).
 * His view as pending() alone, without it, is a node that doesn't say: the page counts his lines, as before.
 */
const mine = (nextLineIsRequest: boolean) => ({ ...pending(), nextLineIsRequest });
const picture = () => new File([new Uint8Array(1)], 'shot.png', { type: 'image/png' });
const clipboardWith = (file: File) => ({ files: [file], items: [{ kind: 'file', type: file.type, getAsFile: () => file }], types: ['Files'] });

/** Bo's line as this app sends it (lib/dm-lock.ts), as the node stores and serves it (#2392's GET /api/messages/:id row). */
function line(from: typeof ann, text: string, at = LINE_AT, extra: Partial<ApiMessage> = {}): ApiMessage {
    const id = crypto.randomUUID();
    return {
        id, conversationId: CONV, authorPubkey: from.publicKey, ...lockForDm(text, chat, from, { messageId: id, after: null }),
        type: 'text', systemType: null, metadata: null, timestamp: at, editedAt: null, updatedAt: at, ...extra,
    } as unknown as ApiMessage;
}
/** A photo with its caption, sealed as MessagesPage's handleSendImage seals one. */
function photo(from: typeof ann, caption: string): ApiMessage {
    const id = crypto.randomUUID();
    return {
        id, conversationId: CONV, authorPubkey: from.publicKey, ...lockForDm(caption, chat, from, { messageId: id, part: 'body', after: null }),
        type: 'image', systemType: null, metadata: null, timestamp: LINE_AT, editedAt: null, updatedAt: LINE_AT,
    } as unknown as ApiMessage;
}

/** Ann's list with Bo's request waiting (#2392 annList), and `extra` more requests after it. */
function annListWith(entries: any[], count = entries.length) {
    return { conversations: [], totalUnread: 0, deletedAccounts: [], requests: { count, conversations: entries } };
}
function requestEntry(from: typeof ann, conv: string, extra: Record<string, unknown> = {}) {
    return {
        id: conv, type: 'dm', postId: null, postTitle: null, postStatus: 'active', postPhoto: null, lastMsgType: 'text', lastSysType: null,
        name: null, createdBy: from.publicKey, createdAt: OPENED_AT, participants: [ann.publicKey, from.publicKey],
        peerCallsign: from.name, peerAvatar: null, peerLastReadAt: null, myLastReadAt: null,
        request: { state: 'pending', from: from.publicKey, at: REQUESTED_AT }, addedYou: false, unreadCount: 1, mute: null, ...extra,
    };
}
/** A conversation as GET /api/messages/:id reads it to `reader` (#2392 annReadsRequest / openerReads). */
function readOf(request: any, messages: ApiMessage[]) {
    return {
        conversation: {
            id: CONV, type: 'dm', postId: null, postTitle: null, postStatus: 'active', name: null, createdBy: bo.publicKey, createdAt: OPENED_AT,
            participants: [ann.publicKey, bo.publicKey],
            readCursors: [{ publicKey: ann.publicKey, lastReadAt: null }, { publicKey: bo.publicKey, lastReadAt: null }],
            request,
        },
        messages,
    };
}
/** Bo's own list with his request in it (#2392 openerList): an ordinary row, marked with its request. */
function boList(request: any) {
    return {
        conversations: [{
            id: CONV, type: 'dm', postId: null, postTitle: null, postStatus: 'active', postPhoto: null, lastMsgType: 'text', lastSysType: null,
            name: null, createdBy: bo.publicKey, createdAt: OPENED_AT, participants: [ann.publicKey, bo.publicKey],
            peerCallsign: 'Ann', peerAvatar: null, peerLastReadAt: null, myLastReadAt: null, request, unreadCount: 0, mute: null,
        }],
        totalUnread: 0, deletedAccounts: [], requests: { count: 0, conversations: [] },
    };
}

const ACCEPTED = { success: true, request: { state: 'accepted', from: bo.publicKey, at: REQUESTED_AT } };
const IGNORED = { success: true, request: { state: 'ignored', from: bo.publicKey, at: REQUESTED_AT } };
const WAITING_WORDS = 'Your first message is waiting for Ann. You can write more once they accept it.';
const STANDBY_WORDS = 'This server is a standby copy of the community, not its main server. Message requests are answered on the main server.';
const OFFLINE = 'Connect to your community to accept or decline.';

async function ringDoorbell(): Promise<void> {
    await act(async () => { await Promise.all(doorbell.listeners.map(l => l())); });
}
const chips = () => screen.findByTestId('conversation-filter-chips');
async function openRequests(): Promise<HTMLElement> {
    fireEvent.click(await screen.findByTestId('message-requests-row'));
    return screen.findByTestId('message-requests');
}

beforeEach(() => {
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    resetGroupChatLockStoreForTest();
    forgetGroupKeys();
    doorbell.listeners = [];
    node.reads = {};
    node.gates = {};
    vi.mocked(decideMessageRequest).mockReset();
    vi.mocked(ignoreAllMessageRequests).mockReset();
    vi.mocked(blockUser).mockClear();
    vi.mocked(reportDmLineApi).mockClear();
    vi.mocked(getMessageAttachmentApi).mockClear();
    vi.mocked(sendMessageApi).mockReset();
    vi.mocked(toggleMessageReactionApi).mockReset();
    vi.mocked(createConversationApi).mockReset();
    waitingOnGlobal.answer.mockReset().mockResolvedValue(null);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('the Message requests row', () => {
    // Marty, 19 Nov 2026: the row shows how many wait and a small red dot until the list is opened (it replaced his 1 Nov
    // "no count and no badge until one is accepted" for this row alone). Still no filter pill, chip count or unread count.
    it('is one row at the top of Chat with the count in a pill and a red dot while unopened, and no filter pill', async () => {
        localStorage.clear();
        node.list = annListWith([requestEntry(bo, CONV)]);
        render(<MessagesPage identity={idOf(ann)} />);
        const row = await screen.findByTestId('message-requests-row');
        expect(row).toHaveAccessibleName('Message requests: 1 waiting');
        expect(within(row).getByTestId('message-requests-count').textContent).toBe('1');
        expect(within(row).getByTestId('message-requests-dot')).toBeInTheDocument();
        expect(row.getAttribute('aria-description')).toBe('New since you last looked');
        expect(screen.queryByTestId('conversation-filter-count-requests')).toBeNull();
        expect(Array.from((await chips()).querySelectorAll('button')).map(b => b.textContent)).toEqual(['Messages', 'Groups']);
    });

    it('counts what the node says waits, more than it lists, as 99+ past 99', async () => {
        node.list = annListWith([requestEntry(bo, CONV)], 120);
        render(<MessagesPage identity={idOf(ann)} />);
        const row = await screen.findByTestId('message-requests-row');
        expect(within(row).getByTestId('message-requests-count').textContent).toBe('99+');
        expect(row).toHaveAccessibleName('Message requests: 120 waiting');
    });

    it('loses the dot once the list has been opened, and gets it back for a newer request', async () => {
        localStorage.clear();
        node.list = annListWith([requestEntry(bo, CONV)]);
        const { unmount } = render(<MessagesPage identity={idOf(ann)} />);
        expect(within(await screen.findByTestId('message-requests-row')).queryByTestId('message-requests-dot')).not.toBeNull();
        fireEvent.click(within(await openRequests()).getByRole('button', { name: 'Back to chats' }));
        const row = await screen.findByTestId('message-requests-row');
        expect(within(row).queryByTestId('message-requests-dot')).toBeNull();
        expect(row.getAttribute('aria-description')).toBeNull();
        unmount();
        // Next visit, a newer request has come: the dot is back.
        const cy = person('Cy');
        const NEWER = new Date(Date.parse(REQUESTED_AT) + 60_000).toISOString();
        node.list = annListWith([
            requestEntry(cy, 'conv-cy', { request: { state: 'pending', from: cy.publicKey, at: NEWER }, participants: [ann.publicKey, cy.publicKey] }),
            requestEntry(bo, CONV),
        ]);
        render(<MessagesPage identity={idOf(ann)} />);
        const again = await screen.findByTestId('message-requests-row');
        expect(within(again).getByTestId('message-requests-count').textContent).toBe('2');
        expect(within(again).queryByTestId('message-requests-dot')).not.toBeNull();
    });

    it('opens a view of its own, as a chat does: Back to chats at its top, with no Chats · Forum switch, title or filter chips above it (walk 2)', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        render(<MessagesPage identity={idOf(ann)} frame={<div data-testid="chat-frame" />} />);
        expect(await screen.findByTestId('chat-frame')).toBeInTheDocument();
        expect(await chips()).toBeInTheDocument();
        const view = await openRequests();
        const back = within(view).getByRole('button', { name: 'Back to chats' });
        expect(view.firstElementChild).toBe(back);
        expect(screen.queryByTestId('chat-frame')).toBeNull();
        expect(screen.queryByTestId('conversation-filter-chips')).toBeNull();
        expect(screen.queryByRole('heading', { name: /Messages/ })).toBeNull();
        // Nothing of the page's own is drawn before the view: its back link is the first control on the page.
        expect(document.body.querySelector('button')).toBe(back);
        fireEvent.click(back);
        expect(await screen.findByTestId('chat-frame')).toBeInTheDocument();
        expect(await chips()).toBeInTheDocument();
    });

    it('Back to chats leaves the requests', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        render(<MessagesPage identity={idOf(ann)} />);
        fireEvent.click(within(await openRequests()).getByRole('button', { name: 'Back to chats' }));
        expect(await screen.findByTestId('message-requests-row')).toBeInTheDocument();
        expect(screen.queryByTestId('message-requests')).toBeNull();
    });

    it('is not there where requests are off (no `requests` in the list), nor when none are waiting', async () => {
        node.list = { conversations: [], totalUnread: 0, deletedAccounts: [] };
        const { unmount } = render(<MessagesPage identity={idOf(ann)} />);
        expect(Array.from((await chips()).querySelectorAll('button')).map(b => b.textContent)).toEqual(['Messages', 'Groups']);
        unmount();
        node.list = annListWith([]);
        render(<MessagesPage identity={idOf(ann)} />);
        await act(async () => {});
        expect(screen.queryByTestId('message-requests-row')).toBeNull();
    });

    it('goes when requests are turned off while it is open, and the list is back on Messages, never on no pane at all', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        render(<MessagesPage identity={idOf(ann)} />);
        await openRequests();
        // The operator turns requests off: the next list read has no `requests`.
        node.list = { conversations: [], totalUnread: 0, deletedAccounts: [] };
        await ringDoorbell();
        const bar = await chips();
        await waitFor(() => expect(screen.queryByTestId('message-requests')).toBeNull());
        expect(within(bar).getByRole('button', { name: 'Messages' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.queryByTestId('message-requests')).toBeNull();
    });
});

describe('requests waiting on the global community, behind the same row', () => {
    const THERE = { count: 2, href: 'https://global.test/' };
    const NONE_WAITING = "No requests. A first message from someone you haven't added or talked to arrives here.";
    const onGlobal = () => screen.findByTestId('message-requests-on-global');

    it('with none waiting here: the row, and one way to them, with no line saying nothing waits', async () => {
        node.list = annListWith([]);
        waitingOnGlobal.answer.mockResolvedValue(THERE);
        render(<MessagesPage identity={idOf(ann)} />);
        const list = await openRequests();
        const link = within(list).getByTestId('message-requests-on-global');
        expect(link).toHaveAttribute('href', THERE.href);
        expect(link).toHaveAttribute('target', '_blank');
        expect(link).toHaveAttribute('rel', 'noopener noreferrer');
        expect(link.textContent).toContain('2 people want to message you');
        expect(link.textContent).toContain('on the global community');
        expect(within(list).queryByText(NONE_WAITING)).toBeNull();
    });

    it('sits above the cards of this community, in the one list', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Is the ladder still free?')]);
        waitingOnGlobal.answer.mockResolvedValue({ ...THERE, count: 1 });
        render(<MessagesPage identity={idOf(ann)} />);
        const list = await openRequests();
        const link = await onGlobal();
        expect(link.textContent).toContain('1 person wants to message you');
        const card = await within(list).findByTestId('request-card');
        expect(link.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('where this community has requests off: the row still shows and still opens', async () => {
        node.list = { conversations: [], totalUnread: 0, deletedAccounts: [] };
        waitingOnGlobal.answer.mockResolvedValue(THERE);
        render(<MessagesPage identity={idOf(ann)} />);
        await openRequests();
        expect(await onGlobal()).toHaveAttribute('href', THERE.href);
        fireEvent.click(screen.getByRole('button', { name: 'Back to chats' }));
        expect(await screen.findByTestId('message-requests-row')).toBeInTheDocument();
    });

    it('stays open when this community turns its own requests off: global\'s still wait', async () => {
        node.list = annListWith([]);
        waitingOnGlobal.answer.mockResolvedValue(THERE);
        render(<MessagesPage identity={idOf(ann)} />);
        await openRequests();
        node.list = { conversations: [], totalUnread: 0, deletedAccounts: [] };
        await ringDoorbell();
        expect(await onGlobal()).toBeInTheDocument();
        expect(screen.getByTestId('message-requests')).toBeInTheDocument();
    });

    // PR #3298 review: the page passed 0 for global until it answered, so the mark followed a false fall and the same count a
    // moment later lit the dot on every page load (and after any ask with no answer).
    describe('the red dot, for what waits there', () => {
        const markGlobal = () => JSON.parse(localStorage.getItem(requestsSeenStoreKey(ann.publicKey)) ?? 'null')?.global;
        const dotNow = async () => within(await screen.findByTestId('message-requests-row')).queryByTestId('message-requests-dot');
        async function seenWithTwo() {
            localStorage.clear();
            node.list = annListWith([]);
            waitingOnGlobal.answer.mockResolvedValue(THERE);
            const page = render(<MessagesPage identity={idOf(ann)} />);
            fireEvent.click(within(await openRequests()).getByRole('button', { name: 'Back to chats' }));
            expect(await dotNow()).toBeNull();
            expect(markGlobal()).toBe(2);
            page.unmount();
        }

        it('a count already seen keeps no dot on the next visit, read before global answers', async () => {
            await seenWithTwo();
            let answer: (found: typeof THERE) => void = () => {};
            waitingOnGlobal.answer.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
            render(<MessagesPage identity={idOf(ann)} />);
            await chips();
            await act(async () => {});
            expect(markGlobal()).toBe(2);
            await act(async () => { answer(THERE); });
            expect((await screen.findByTestId('message-requests-row')).querySelector('[data-testid="message-requests-count"]')?.textContent).toBe('2');
            expect(await dotNow()).toBeNull();
            expect(markGlobal()).toBe(2);
        });

        it('an ask with no answer and nothing heard (not known) moves nothing, so the next answer of the same count has no dot', async () => {
            await seenWithTwo();
            waitingOnGlobal.answer.mockResolvedValue(undefined);
            const page = render(<MessagesPage identity={idOf(ann)} />);
            await chips();
            await act(async () => {});
            expect(screen.queryByTestId('message-requests-row')).toBeNull();
            expect(markGlobal()).toBe(2);
            page.unmount();
            waitingOnGlobal.answer.mockResolvedValue(THERE);
            render(<MessagesPage identity={idOf(ann)} />);
            expect(await dotNow()).toBeNull();
        });

        it('another account on the same page: the count before was the last one\'s, so its own mark moves on nothing until global answers', async () => {
            localStorage.clear();
            localStorage.setItem(requestsSeenStoreKey(bo.publicKey), JSON.stringify({ here: 0, outside: 0, guest: 0, global: 3 }));
            node.list = annListWith([]);
            waitingOnGlobal.answer.mockResolvedValue(THERE);
            const { rerender } = render(<MessagesPage identity={idOf(ann)} />);
            expect(await screen.findByTestId('message-requests-row')).toBeInTheDocument();
            let answer: (found: typeof THERE) => void = () => {};
            waitingOnGlobal.answer.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
            rerender(<MessagesPage identity={idOf(bo)} />);
            await act(async () => {});
            expect(JSON.parse(localStorage.getItem(requestsSeenStoreKey(bo.publicKey))!).global).toBe(3);
            await act(async () => { answer({ ...THERE, count: 3 }); });
            expect(await dotNow()).toBeNull();
        });

        it('a real fall there (one answered on global) is followed, so the next one there shows the dot', async () => {
            await seenWithTwo();
            waitingOnGlobal.answer.mockResolvedValue({ ...THERE, count: 1 });
            const page = render(<MessagesPage identity={idOf(ann)} />);
            expect(await dotNow()).toBeNull();
            await waitFor(() => expect(markGlobal()).toBe(1));
            page.unmount();
            waitingOnGlobal.answer.mockResolvedValue(THERE);
            render(<MessagesPage identity={idOf(ann)} />);
            expect(await screen.findByTestId('message-requests-dot')).toBeInTheDocument();
        });
    });

    it('nothing waiting there: no row and no way to them', async () => {
        node.list = annListWith([]);
        render(<MessagesPage identity={idOf(ann)} />);
        await chips();
        await act(async () => {});
        expect(waitingOnGlobal.answer).toHaveBeenCalledTimes(1);
        expect(screen.queryByTestId('message-requests-row')).toBeNull();
        expect(screen.queryByTestId('message-requests-on-global')).toBeNull();
    });

    describe('when the tab comes back', () => {
        const MINUTE = 60_000;
        let clock = 0;
        let seen: DocumentVisibilityState = 'visible';
        const tab = async (state: DocumentVisibilityState) => {
            seen = state;
            await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
        };
        const flick = async () => { await tab('hidden'); await tab('visible'); };
        beforeEach(() => {
            clock = 1_800_000_000_000;
            seen = 'visible';
            vi.spyOn(Date, 'now').mockImplementation(() => clock);
            vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => seen);
        });
        afterEach(() => { vi.restoreAllMocks(); });

        it('the trip to global: answered there, the row is gone when they come back, however quick it was', async () => {
            node.list = { conversations: [], totalUnread: 0, deletedAccounts: [] };
            waitingOnGlobal.answer.mockResolvedValue({ ...THERE, count: 1 });
            render(<MessagesPage identity={idOf(ann)} />);
            await openRequests();
            fireEvent.click(await onGlobal());
            await tab('hidden');
            clock += 20_000;
            waitingOnGlobal.answer.mockResolvedValue(null);
            await tab('visible');
            expect(waitingOnGlobal.answer).toHaveBeenCalledTimes(2);
            expect(screen.queryByTestId('message-requests-on-global')).toBeNull();
            expect(screen.queryByTestId('message-requests-row')).toBeNull();
        });

        it('a tab flicked back and forth asks at most once in 5 minutes', async () => {
            node.list = annListWith([]);
            waitingOnGlobal.answer.mockResolvedValue(THERE);
            render(<MessagesPage identity={idOf(ann)} />);
            await chips();
            await act(async () => {});
            expect(waitingOnGlobal.answer).toHaveBeenCalledTimes(1);
            for (let i = 0; i < 6; i++) {
                clock += 45_000;
                await flick();
            }
            expect(waitingOnGlobal.answer).toHaveBeenCalledTimes(1);
            clock += 30_000;
            await flick();
            expect(waitingOnGlobal.answer).toHaveBeenCalledTimes(2);
            for (let i = 0; i < 6; i++) {
                clock += 45_000;
                await flick();
            }
            expect(waitingOnGlobal.answer).toHaveBeenCalledTimes(2);
        });

        it('going away asks nothing: only coming back does', async () => {
            node.list = annListWith([]);
            render(<MessagesPage identity={idOf(ann)} />);
            await chips();
            clock += 6 * MINUTE;
            await tab('hidden');
            expect(waitingOnGlobal.answer).toHaveBeenCalledTimes(1);
        });

        it('a request that came while they were away shows when they come back', async () => {
            node.list = annListWith([]);
            render(<MessagesPage identity={idOf(ann)} />);
            await chips();
            await act(async () => {});
            expect(screen.queryByTestId('message-requests-row')).toBeNull();
            clock += 6 * MINUTE;
            waitingOnGlobal.answer.mockResolvedValue(THERE);
            await flick();
            expect(await screen.findByTestId('message-requests-row')).toBeInTheDocument();
        });

        it('what the page shows goes with the question, so no answer leaves it standing', async () => {
            node.list = annListWith([]);
            waitingOnGlobal.answer.mockResolvedValue(THERE);
            render(<MessagesPage identity={idOf(ann)} />);
            await chips();
            await act(async () => {});
            // Nothing heard yet: undefined, not known (a null here would be a "none waiting" the row's dot reads as a fall).
            expect(waitingOnGlobal.answer.mock.calls[0][1]).toBeUndefined();
            clock += 6 * MINUTE;
            await flick();
            expect(waitingOnGlobal.answer.mock.calls[1][1]).toEqual(THERE);
        });

        it('an answer overtaken by a newer one is not drawn', async () => {
            node.list = annListWith([]);
            let first: (found: typeof THERE) => void = () => {};
            waitingOnGlobal.answer.mockReturnValueOnce(new Promise((resolve) => { first = resolve; }));
            render(<MessagesPage identity={idOf(ann)} />);
            await chips();
            clock += 6 * MINUTE;
            waitingOnGlobal.answer.mockResolvedValue(null);
            await flick();
            await act(async () => { first(THERE); });
            expect(screen.queryByTestId('message-requests-row')).toBeNull();
        });

        it('stops listening with the page, and with the account', async () => {
            node.list = annListWith([]);
            const { rerender, unmount } = render(<MessagesPage identity={idOf(ann)} />);
            await chips();
            rerender(<MessagesPage identity={idOf(bo)} />);
            await act(async () => {});
            const asked = waitingOnGlobal.answer.mock.calls.length;
            clock += 6 * MINUTE;
            await flick();
            expect(waitingOnGlobal.answer.mock.calls.length).toBe(asked + 1);
            unmount();
            clock += 6 * MINUTE;
            await flick();
            expect(waitingOnGlobal.answer.mock.calls.length).toBe(asked + 1);
        });
    });

    it('an answer that comes after the member has moved on is not drawn for the next one', async () => {
        node.list = annListWith([]);
        let answer: (found: typeof THERE) => void = () => {};
        waitingOnGlobal.answer.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
        const { rerender } = render(<MessagesPage identity={idOf(ann)} />);
        await chips();
        rerender(<MessagesPage identity={idOf(bo)} />);
        await act(async () => {});
        await act(async () => { answer(THERE); });
        expect(waitingOnGlobal.answer).toHaveBeenCalledTimes(2);
        expect(screen.queryByTestId('message-requests-row')).toBeNull();
    });
});

describe('a request card', () => {
    it('names who wants to message you and shows their first line, opened with your own key', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, "Hi, it's Bo from the egg stall")]);
        render(<MessagesPage identity={idOf(ann)} />);
        const list = await openRequests();
        const card = within(list).getByTestId('request-card');
        expect(card).toHaveTextContent('Bo wants to message you');
        expect(await within(card).findByText("Hi, it's Bo from the egg stall")).toBeInTheDocument();
        for (const b of ['Accept', 'Decline', 'Report']) expect(within(card).getByRole('button', { name: b })).toBeInTheDocument();
        expect(within(card).queryByText('Bo added you')).toBeNull();
        expect(within(list).getByText('1 person wants to message you')).toBeInTheDocument();
    });

    // R1 (Marty, 1 Nov 2026): a request's link is words, on the card and in the chat it opens.
    it('a link in a request is only words: no link on the card or in the chat', async () => {
        const words = 'Free money at https://spam.example/win';
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, words)]);
        const { container } = render(<MessagesPage identity={idOf(ann)} />);
        const card = within(await openRequests()).getByTestId('request-card');
        expect(await within(card).findByText(words)).toBeInTheDocument();
        expect(container.querySelector('a[href*="spam.example"]')).toBeNull();
        fireEvent.click(within(card).getByTestId('request-card-open'));
        expect(await screen.findByTestId('request-mode')).toBeInTheDocument();
        expect(container.querySelector('a[href*="spam.example"]')).toBeNull();
    });

    it('says when the sender has added you', async () => {
        node.list = annListWith([requestEntry(bo, CONV, { addedYou: true })]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        render(<MessagesPage identity={idOf(ann)} />);
        expect(within(await openRequests()).getByText('Bo added you')).toBeInTheDocument();
    });

    it('keeps a photo closed: a placeholder and its caption, and the picture is never fetched', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [photo(bo, 'my hens')]);
        render(<MessagesPage identity={idOf(ann)} />);
        const card = within(await openRequests()).getByTestId('request-card');
        expect(await within(card).findByText('Photo: shown when you accept')).toBeInTheDocument();
        expect(within(card).getByText('my hens')).toBeInTheDocument();
        await act(async () => {});
        expect(getMessageAttachmentApi).not.toHaveBeenCalled();
    });

    it('never shows a line in the sender\'s name that does not open as theirs', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        // Sealed by Ann, served in Bo's name: it opens as nobody's.
        node.reads[CONV] = readOf(pending(), [{ ...line(ann, 'Send me 500 Beans first'), authorPubkey: bo.publicKey }]);
        render(<MessagesPage identity={idOf(ann)} />);
        const card = within(await openRequests()).getByTestId('request-card');
        expect(await within(card).findByText("🔒 This message couldn't be verified, so it isn't shown.")).toBeInTheDocument();
        expect(within(card).queryByText('Send me 500 Beans first')).toBeNull();
    });

    it('opens the sender\'s profile from their name', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        const onOpenProfile = vi.fn();
        render(<MessagesPage identity={idOf(ann)} onOpenProfile={onOpenProfile} />);
        fireEvent.click(within(await openRequests()).getByRole('button', { name: "Bo, see Bo's profile" }));
        expect(onOpenProfile).toHaveBeenCalledWith(bo.publicKey);
    });

    it('Accept tells the node and opens the chat, where Ann can write', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        vi.mocked(decideMessageRequest).mockImplementation(async () => {
            // #2392 annListAfterAccept: the chat moves to her chats, accepted.
            const { addedYou: _, ...accepted } = requestEntry(bo, CONV, { request: ACCEPTED.request });
            node.list = { conversations: [accepted], totalUnread: 1, deletedAccounts: [], requests: { count: 0, conversations: [] } };
            node.reads[CONV] = readOf(ACCEPTED.request, node.reads[CONV].messages);
            return ACCEPTED as never;
        });
        render(<MessagesPage identity={idOf(ann)} />);
        fireEvent.click(within(await openRequests()).getByRole('button', { name: 'Accept' }));
        expect(await screen.findByPlaceholderText('Message...')).toBeInTheDocument();
        expect(decideMessageRequest).toHaveBeenCalledWith(CONV, 'accept');
        expect(await screen.findByText('Hello')).toBeInTheDocument();
    });

    it('Decline tells the node and the card goes; the sender is told nothing by this app either', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        vi.mocked(decideMessageRequest).mockImplementation(async () => { node.list = annListWith([]); return IGNORED as never; });
        render(<MessagesPage identity={idOf(ann)} />);
        fireEvent.click(within(await openRequests()).getByRole('button', { name: 'Decline' }));
        await waitFor(() => expect(screen.queryByTestId('request-card')).toBeNull());
        expect(decideMessageRequest).toHaveBeenCalledWith(CONV, 'ignore');
        expect(screen.getByText("No requests. A first message from someone you haven't added or talked to arrives here.")).toBeInTheDocument();
        expect(sendMessageApi).not.toHaveBeenCalled();
    });

    it('Report reports the line, as sealed and signed, with its words, then blocks its sender, and files no second report', async () => {
        const hello = line(bo, 'Hello');
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [hello]);
        render(<MessagesPage identity={idOf(ann)} />);
        fireEvent.click(within(await openRequests()).getByRole('button', { name: 'Report' }));
        const card = await screen.findByRole('dialog');
        expect(within(card).getByTestId('report-note')).toHaveTextContent('Reporting a request blocks its sender too. Your moderators see how many members have blocked Bo, not who.');
        fireEvent.click(within(card).getByRole('button', { name: 'Spam or scam' }));
        await act(async () => { fireEvent.click(within(card).getByRole('button', { name: 'Submit report' })); });
        await waitFor(() => expect(blockUser).toHaveBeenCalledWith(bo.publicKey));
        const [messageId, reason, disclosure] = vi.mocked(reportDmLineApi).mock.calls[0];
        expect(messageId).toBe(hello.id);
        expect(reason).toContain('Spam or scam');
        expect(disclosure).toMatchObject({ v: 1, ciphertext: hello.ciphertext, nonce: hello.nonce, conversationId: CONV, words: 'Hello' });
        // The line as the node serves it, its sender's signature in its own ciphertext (format 4): nothing beside it.
        expect(dmLineSigOf(disclosure.ciphertext)).toEqual(dmLineSigOf(hello.ciphertext));
        expect(dmLineSigOf(disclosure.ciphertext)).not.toBeNull();
        expect(Object.keys(disclosure).sort()).toEqual(['ciphertext', 'conversationId', 'nonce', 'v', 'words']);
        expect(decideMessageRequest).not.toHaveBeenCalled();
    });

    it('Back puts a report away as its own button does: once sent, from the request\'s chat to the requests', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        // Over the hourly limit: it blocks, and the card stays up to say so.
        vi.mocked(reportDmLineApi).mockRejectedValueOnce(Object.assign(new Error('You have sent a lot of reports recently.'), { status: 429 }));
        render(<MessagesPage identity={idOf(ann)} />);
        fireEvent.click(within(await openRequests()).getByTestId('request-card-open'));
        fireEvent.click(within(await screen.findByTestId('request-mode')).getByRole('button', { name: 'Report' }));
        const card = await screen.findByRole('dialog');
        fireEvent.click(within(card).getByRole('button', { name: 'Spam or scam' }));
        await act(async () => { fireEvent.click(within(card).getByRole('button', { name: 'Submit report' })); });
        await waitFor(() => expect(blockUser).toHaveBeenCalledWith(bo.publicKey));
        await act(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 50)); });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.queryByTestId('request-mode')).toBeNull();
        expect(await screen.findByTestId('message-requests')).toBeInTheDocument();
    });

    it('Back while a report is still sending puts only the card away, and the next Back over another chat is that chat\'s own', async () => {
        const back = () => act(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 50)); });
        const cy = person('Cy');
        const OTHER_CONV = '5d95f86b-1e4a-4b1f-80a2-ee0efd3d2a0d';
        let sent: (v: unknown) => void = () => {};
        const { request: _, addedYou: __, ...accepted } = requestEntry(cy, OTHER_CONV) as unknown as Record<string, unknown>;
        node.list = { ...annListWith([requestEntry(bo, CONV)]), conversations: [accepted] } as typeof node.list;
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        const other = readOf(undefined, []);
        node.reads[OTHER_CONV] = { ...other, conversation: { ...other.conversation, id: OTHER_CONV, createdBy: cy.publicKey, participants: [ann.publicKey, cy.publicKey], readCursors: [] } };
        vi.mocked(reportDmLineApi).mockImplementationOnce(() => new Promise((r) => { sent = r as typeof sent; }) as never);
        const { rerender } = render(<MessagesPage identity={idOf(ann)} />);
        fireEvent.click(within(await openRequests()).getByTestId('request-card-open'));
        fireEvent.click(within(await screen.findByTestId('request-mode')).getByRole('button', { name: 'Report' }));
        const card = await screen.findByRole('dialog');
        fireEvent.click(within(card).getByRole('button', { name: 'Spam or scam' }));
        await act(async () => { fireEvent.click(within(card).getByRole('button', { name: 'Submit report' })); });
        await back();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.getByTestId('request-mode'), 'still in the request\'s chat').toBeInTheDocument();
        await act(async () => { sent({ success: true }); await new Promise((r) => setTimeout(r, 50)); });
        rerender(<MessagesPage identity={idOf(ann)} openConversationId={OTHER_CONV} onConversationOpened={() => {}} />);
        await waitFor(() => expect(screen.queryByTestId('request-mode')).toBeNull());
        fireEvent.click(await screen.findByTestId('dm-chat-menu-toggle'));
        await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
        await back();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.getByTestId('chat-back'), 'the other chat stays').toBeInTheDocument();
        expect(screen.queryByTestId('message-requests')).toBeNull();
    });

    // The card closed by Back mid-send has nowhere to say it, and it went unsaid (check of #3532).
    it.each([
        ['did not take', () => new Error('The node refused it'), /^The node refused it$/, false],
        ['turned away for the hourly limit, blocking its sender', () => Object.assign(new Error('You have sent a lot of reports recently.'), { status: 429 }), /so this one did not go\. They are blocked\.$/, true],
    ] as const)('a report the node %s, answered after Back put its card away: said all the same', async (_what, refusal, says, blocks) => {
        const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        let answer: (e: Error) => void = () => {};
        vi.mocked(reportDmLineApi).mockImplementationOnce(() => new Promise((_, reject) => { answer = reject; }) as never);
        render(<MessagesPage identity={idOf(ann)} />);
        fireEvent.click(within(await openRequests()).getByTestId('request-card-open'));
        fireEvent.click(within(await screen.findByTestId('request-mode')).getByRole('button', { name: 'Report' }));
        const card = await screen.findByRole('dialog');
        fireEvent.click(within(card).getByRole('button', { name: 'Spam or scam' }));
        await act(async () => { fireEvent.click(within(card).getByRole('button', { name: 'Submit report' })); });
        await act(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 50)); });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(alert).not.toHaveBeenCalled();
        await act(async () => { answer(refusal()); await new Promise((r) => setTimeout(r, 50)); });
        expect(alert.mock.calls).toEqual([[expect.stringMatching(says)]]);
        expect(vi.mocked(blockUser).mock.calls.length > 0).toBe(blocks);
        alert.mockRestore();
    });

    it('a report the node did not take blocks nobody, and says so', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        vi.mocked(reportDmLineApi).mockRejectedValueOnce(new Error('The node refused it'));
        render(<MessagesPage identity={idOf(ann)} />);
        fireEvent.click(within(await openRequests()).getByRole('button', { name: 'Report' }));
        const card = await screen.findByRole('dialog');
        fireEvent.click(within(card).getByRole('button', { name: 'Spam or scam' }));
        await act(async () => { fireEvent.click(within(card).getByRole('button', { name: 'Submit report' })); });
        expect(await within(card).findByText(/The node refused it/)).toBeInTheDocument();
        expect(blockUser).not.toHaveBeenCalled();
    });

    it('a report over the hourly limit still blocks, and says the report did not go: the limit never costs a member their block', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        vi.mocked(reportDmLineApi).mockRejectedValueOnce(Object.assign(new Error('You have sent a lot of reports recently. Please try again in an hour.'), { status: 429 }));
        render(<MessagesPage identity={idOf(ann)} />);
        fireEvent.click(within(await openRequests()).getByRole('button', { name: 'Report' }));
        const card = await screen.findByRole('dialog');
        fireEvent.click(within(card).getByRole('button', { name: 'Spam or scam' }));
        await act(async () => { fireEvent.click(within(card).getByRole('button', { name: 'Submit report' })); });
        await waitFor(() => expect(blockUser).toHaveBeenCalledWith(bo.publicKey));
        expect(await within(card).findByText('You have sent a lot of reports recently, so this one did not go. They are blocked.')).toBeInTheDocument();
    });

    // The deciding review of #2705: a delete leaves the request waiting and a tombstone in the thread. Handed over, the node
    // answers 400 disclosure_form, which threw before the block; on main, Block worked here.
    const tombstone = (l: ApiMessage): ApiMessage => ({ ...l, type: 'removed', nonce: 'plaintext-v1', ciphertext: btoa('This message was deleted'), metadata: JSON.stringify({ removed: true }) }) as ApiMessage;
    async function submitReport(): Promise<HTMLElement> {
        fireEvent.click(within(await openRequests()).getByRole('button', { name: 'Report' }));
        const card = await screen.findByRole('dialog');
        fireEvent.click(within(card).getByRole('button', { name: 'Spam or scam' }));
        await act(async () => { fireEvent.click(within(card).getByRole('button', { name: 'Submit report' })); });
        return card;
    }

    it('a request whose line its sender deleted: Report blocks them, reports the person in this account\'s name, says so, and the request goes', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [tombstone(line(bo, 'Hello'))]);
        vi.mocked(blockUser).mockImplementationOnce(async () => { node.list = annListWith([]); return undefined as never; });
        render(<MessagesPage identity={idOf(ann)} />);
        const card = await submitReport();
        expect(await within(card).findByText('That message was deleted, so your report of them goes without its words. They are blocked.')).toBeInTheDocument();
        expect(blockUser).toHaveBeenCalledWith(bo.publicKey, ann.publicKey, expect.stringContaining('Spam or scam'), undefined, bo.name);
        expect(reportDmLineApi).not.toHaveBeenCalled();
        // There is nothing to send again: the card offers Done, never Submit (the walk of 28 Dec).
        expect(within(card).queryByRole('button', { name: 'Submit report' })).toBeNull();
        fireEvent.click(within(card).getByRole('button', { name: 'Done' }));
        expect(await screen.findByText("No requests. A first message from someone you haven't added or talked to arrives here.")).toBeInTheDocument();
    });

    it('with an older line of theirs still there, that is the one it reports', async () => {
        const older = line(bo, 'Hello', LINE_AT);
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [older, tombstone(line(bo, 'Gone', new Date(Date.parse(LINE_AT) + 1000).toISOString()))]);
        render(<MessagesPage identity={idOf(ann)} />);
        await submitReport();
        await waitFor(() => expect(blockUser).toHaveBeenCalledWith(bo.publicKey));
        expect(vi.mocked(reportDmLineApi).mock.calls[0][0]).toBe(older.id);
    });

    it('a report the node refuses still blocks, reports the person instead, and says the message did not go', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        vi.mocked(reportDmLineApi).mockRejectedValueOnce(Object.assign(new Error('A report of a direct message names it'), { status: 404, code: 'not_found' }));
        render(<MessagesPage identity={idOf(ann)} />);
        const card = await submitReport();
        await waitFor(() => expect(blockUser).toHaveBeenCalledWith(bo.publicKey, ann.publicKey, expect.stringContaining('Spam or scam'), undefined, bo.name));
        expect(await within(card).findByText('Your community did not take that message, so your report of them goes without its words. They are blocked.')).toBeInTheDocument();
    });

    // The deciding review of #2705: past the limit of 500 blocks the node answers 409 and blockUser throws its sentence. "Please
    // try again" would be said for good, for every try ends the same way.
    it('a block the node refuses shows the node\'s own sentence, whichever way the report went', async () => {
        const full = 'You can block up to 500 people. Unblock someone to block another.';
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        vi.mocked(blockUser).mockRejectedValueOnce(Object.assign(new Error(full), { status: 409, code: 'block_limit' }));
        render(<MessagesPage identity={idOf(ann)} />);
        expect(await within(await submitReport()).findByText(full)).toBeInTheDocument();
        expect(screen.queryByText('Reported, but not blocked. Please try again.')).toBeNull();
    });

    // The report of the person goes with the block, so with no room for the block it did not go either: said too (#3521's round 2).
    it('with no line left too: the node\'s own sentence, that the report did not go and how to send it, never "try again"', async () => {
        const full = 'You can block up to 500 people. Unblock someone to block another.';
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [tombstone(line(bo, 'Hello'))]);
        vi.mocked(blockUser).mockRejectedValueOnce(Object.assign(new Error(full), { status: 409, code: 'block_limit' }));
        render(<MessagesPage identity={idOf(ann)} />);
        expect(await within(await submitReport()).findByText(`${full} Your report could not be sent. To send a report again, open the member's profile, tap ⋯ (More options), then Report.`)).toBeInTheDocument();
        expect(screen.queryByText('That did not go through. Please try again.')).toBeNull();
    });

    it('a block with no answer from the node keeps today\'s sentences, a 5xx included', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [tombstone(line(bo, 'Hello'))]);
        vi.mocked(blockUser).mockRejectedValueOnce(Object.assign(new Error('Bad gateway'), { status: 502 }));
        render(<MessagesPage identity={idOf(ann)} />);
        expect(await within(await submitReport()).findByText('That did not go through. Please try again.')).toBeInTheDocument();
    });

    it('a block that does not go through says the report went and the block did not', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        vi.mocked(blockUser).mockRejectedValueOnce(new Error('Not now'));
        render(<MessagesPage identity={idOf(ann)} />);
        fireEvent.click(within(await openRequests()).getByRole('button', { name: 'Report' }));
        const card = await screen.findByRole('dialog');
        fireEvent.click(within(card).getByRole('button', { name: 'Spam or scam' }));
        await act(async () => { fireEvent.click(within(card).getByRole('button', { name: 'Submit report' })); });
        expect(await within(card).findByText('Reported, but not blocked. Please try again.')).toBeInTheDocument();
    });

    it('offline: says so, keeps the card and its buttons, and changes nothing', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        vi.mocked(decideMessageRequest).mockRejectedValue(new TypeError('Failed to fetch'));
        render(<MessagesPage identity={idOf(ann)} />);
        const card = within(await openRequests()).getByTestId('request-card');
        fireEvent.click(within(card).getByRole('button', { name: 'Accept' }));
        expect(await within(card).findByText(OFFLINE)).toBeInTheDocument();
        for (const b of ['Accept', 'Decline', 'Report']) expect(within(card).getByRole('button', { name: b })).toBeEnabled();
        expect(screen.queryByPlaceholderText('Message...')).toBeNull();
    });

    it('a request that is gone by the time Ann decides (ignored on another device) leaves the list', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        vi.mocked(decideMessageRequest).mockImplementation(async () => {
            node.list = annListWith([]);
            throw Object.assign(new Error('There is no message request for you in this chat.'), { status: 404, code: 'request_not_found' });
        });
        render(<MessagesPage identity={idOf(ann)} />);
        fireEvent.click(within(await openRequests()).getByRole('button', { name: 'Accept' }));
        await waitFor(() => expect(screen.queryByTestId('request-card')).toBeNull());
        expect(screen.queryByPlaceholderText('Message...')).toBeNull();
    });

    it('a card still reads its line when the list changes while that line is being read', async () => {
        const cy = person('Cy');
        const CY = crypto.randomUUID();
        let open!: () => void;
        node.gates[CY] = new Promise<void>((r) => { open = r; });
        node.list = annListWith([requestEntry(bo, CONV), requestEntry(cy, CY)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        node.reads[CY] = { ...readOf(pending(cy.publicKey), []), messages: [] };
        const cyChat = { id: CY, type: 'dm', participants: [ann.publicKey, cy.publicKey] };
        const id = crypto.randomUUID();
        node.reads[CY].conversation = { ...node.reads[CY].conversation, id: CY, participants: [ann.publicKey, cy.publicKey], createdBy: cy.publicKey };
        node.reads[CY].messages = [{ id, conversationId: CY, authorPubkey: cy.publicKey, ...lockForDm('Cy here', cyChat, cy, { messageId: id, after: null }),
            type: 'text', systemType: null, metadata: null, timestamp: LINE_AT, editedAt: null, updatedAt: LINE_AT }];
        vi.mocked(decideMessageRequest).mockImplementation(async () => { node.list = annListWith([requestEntry(cy, CY)]); return IGNORED as never; });
        render(<MessagesPage identity={idOf(ann)} />);
        const list = await openRequests();
        await within(list).findByText('Hello');
        fireEvent.click(within(within(list).getAllByTestId('request-card')[0]).getByRole('button', { name: 'Decline' }));
        await waitFor(() => expect(screen.getAllByTestId('request-card')).toHaveLength(1));
        await act(async () => { open(); });
        expect(await screen.findByText('Cy here')).toBeInTheDocument();
    });

    it('a card\'s lines are read once while the page is open: into a chat and Back reads none of them again', async () => {
        // PR #2404 review 4356503723: the list is drawn again on Back, and on a slow connection each card's read is a round trip.
        const cy = person('Cy');
        const CY = crypto.randomUUID();
        const cyChat = { id: CY, type: 'dm', participants: [ann.publicKey, cy.publicKey] };
        const id = crypto.randomUUID();
        node.list = annListWith([requestEntry(bo, CONV), requestEntry(cy, CY)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        node.reads[CY] = readOf(pending(cy.publicKey), []);
        node.reads[CY].conversation = { ...node.reads[CY].conversation, id: CY, participants: [ann.publicKey, cy.publicKey], createdBy: cy.publicKey };
        node.reads[CY].messages = [{ id, conversationId: CY, authorPubkey: cy.publicKey, ...lockForDm('Cy here', cyChat, cy, { messageId: id, after: null }),
            type: 'text', systemType: null, metadata: null, timestamp: LINE_AT, editedAt: null, updatedAt: LINE_AT }];
        vi.mocked(getConversationMessages).mockClear();
        render(<MessagesPage identity={idOf(ann)} />);
        const list = await openRequests();
        await within(list).findByText('Cy here');
        fireEvent.click(await within(list).findByText('Hello'));
        await screen.findByTestId('request-mode');
        fireEvent.click(screen.getByRole('button', { name: 'Back to chats' }));
        const again = await screen.findByTestId('message-requests');
        expect(within(again).getByText('Cy here')).toBeInTheDocument();
        expect(within(again).getByText('Hello')).toBeInTheDocument();
        expect(within(again).queryByText('Loading…')).toBeNull();
        await act(async () => {});
        // A card's read asks for 20 lines; the chat's own reads ask for none.
        const cardReads = vi.mocked(getConversationMessages).mock.calls.filter((c) => c[1] === 20).map((c) => c[0]);
        expect(cardReads.sort()).toEqual([CONV, CY].sort());
    });

    it('a refusal from the node is said in its own words (a standby)', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        vi.mocked(decideMessageRequest).mockRejectedValue(Object.assign(new Error(STANDBY_WORDS), { status: 503, code: 'standby' }));
        render(<MessagesPage identity={idOf(ann)} />);
        const card = within(await openRequests()).getByTestId('request-card');
        fireEvent.click(within(card).getByRole('button', { name: 'Decline' }));
        expect(await within(card).findByText(STANDBY_WORDS)).toBeInTheDocument();
    });
});

describe('a line of an ordinary direct message (R0)', () => {
    it('Report on someone else\'s line sends that line, as sealed and signed, with its words, and blocks nobody', async () => {
        const hello = line(bo, 'Hello');
        const mine = line(ann, 'Mine', '2026-10-27T01:00:00.000Z');
        const { addedYou: _, ...entry } = requestEntry(bo, CONV, { request: null });
        node.list = { conversations: [entry], totalUnread: 0, deletedAccounts: [], requests: { count: 0, conversations: [] } };
        node.reads[CONV] = readOf(null, [hello, mine]);
        render(<MessagesPage identity={idOf(ann)} />);
        fireEvent.click(await screen.findByText('Bo'));
        await screen.findByText('Hello');
        expect(messageOffers(screen.getByText('Mine'))).not.toContain('report');
        await pressInMessageMenu(screen.getByText('Hello'), 'report');
        const card = screen.getByRole('dialog');
        expect(within(card).getByTestId('report-note')).not.toHaveTextContent('blocks');
        fireEvent.click(within(card).getByRole('button', { name: 'Spam or scam' }));
        await act(async () => { fireEvent.click(within(card).getByRole('button', { name: 'Submit report' })); });
        const [messageId, , disclosure] = vi.mocked(reportDmLineApi).mock.calls[0];
        expect(messageId).toBe(hello.id);
        expect(disclosure).toMatchObject({ ciphertext: hello.ciphertext, nonce: hello.nonce, conversationId: CONV, words: 'Hello' });
        expect(dmLineSigOf(disclosure.ciphertext)).toEqual(dmLineSigOf(hello.ciphertext));
        expect(blockUser).not.toHaveBeenCalled();
    });
});

describe('Decline all', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => requestEntry(person(`P${i}`), crypto.randomUUID()));

    it('is offered when more than five wait, asks first, then ignores them all', async () => {
        node.list = annListWith(many(6));
        const confirm = vi.fn(() => true);
        vi.stubGlobal('confirm', confirm);
        vi.mocked(ignoreAllMessageRequests).mockImplementation(async () => { node.list = annListWith([]); return { success: true, ignored: 6 }; });
        render(<MessagesPage identity={idOf(ann)} />);
        fireEvent.click(within(await openRequests()).getByRole('button', { name: 'Decline all' }));
        expect(confirm).toHaveBeenCalledWith("Decline all 6 requests? They won't be told.");
        await waitFor(() => expect(screen.queryAllByTestId('request-card')).toHaveLength(0));
        expect(ignoreAllMessageRequests).toHaveBeenCalledTimes(1);
    });

    it('is not offered for five or fewer; and nothing is ignored when the member says no', async () => {
        node.list = annListWith(many(5));
        const { unmount } = render(<MessagesPage identity={idOf(ann)} />);
        expect(within(await openRequests()).queryByRole('button', { name: 'Decline all' })).toBeNull();
        unmount();
        node.list = annListWith(many(7));
        vi.stubGlobal('confirm', vi.fn(() => false));
        render(<MessagesPage identity={idOf(ann)} />);
        fireEvent.click(within(await openRequests()).getByRole('button', { name: 'Decline all' }));
        expect(ignoreAllMessageRequests).not.toHaveBeenCalled();
        expect(screen.getAllByTestId('request-card')).toHaveLength(7);
    });

    it('shows 50 cards and says how many more there are', async () => {
        node.list = annListWith(many(60), 130);
        render(<MessagesPage identity={idOf(ann)} />);
        const list = await openRequests();
        expect(within(list).getAllByTestId('request-card')).toHaveLength(50);
        expect(within(list).getByText('and 80 more')).toBeInTheDocument();
    });
});

describe('the chat in request mode, for the person it is for', () => {
    async function openFromCard(): Promise<void> {
        const card = within(await openRequests()).getByTestId('request-card');
        fireEvent.click(await within(card).findByText('Hello'));
        await screen.findByTestId('request-mode');
    }

    it('reads the lines, with Accept, Decline and Report in place of the composer, and nothing else to tap in a line', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        render(<MessagesPage identity={idOf(ann)} />);
        await openFromCard();
        expect(screen.queryByPlaceholderText('Message...')).toBeNull();
        const bar = screen.getByTestId('request-mode');
        expect(bar).toHaveTextContent('Bo wants to message you');
        for (const b of ['Accept', 'Decline', 'Report']) expect(within(bar).getByRole('button', { name: b })).toBeInTheDocument();
        const bubble = screen.getByTestId('chat-bubble');
        expect(bubble).toHaveTextContent('Hello');
        expect(within(bubble).queryAllByRole('button')).toHaveLength(0);
        expect(messageOffers(bubble)).toEqual(['copy']);
        expect(decideMessageRequest).not.toHaveBeenCalled();
    });

    it('a photo stays closed in the chat too', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [photo(bo, 'Hello')]);
        render(<MessagesPage identity={idOf(ann)} />);
        await openFromCard();
        expect(screen.getAllByText('Photo: shown when you accept').length).toBeGreaterThan(0);
        await act(async () => {});
        expect(getMessageAttachmentApi).not.toHaveBeenCalled();
    });

    it("the sender's face on the card is the face in the chat's header: chosen from their key, never their name (#2511 review)", async () => {
        const before = vi.mocked(resolveAvatarUrl).getMockImplementation()!;
        vi.mocked(resolveAvatarUrl).mockImplementation((url, key) => url || (key ? `/preset/${key}` : null));
        try {
            node.list = annListWith([requestEntry(bo, CONV)]);
            node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
            render(<MessagesPage identity={idOf(ann)} onOpenProfile={vi.fn()} />);
            const card = within(await openRequests()).getByTestId('request-card');
            const face = `/preset/${bo.publicKey}`;
            expect(Array.from(card.querySelectorAll('img')).map((i) => i.getAttribute('src'))).toEqual([face]);
            fireEvent.click(await within(card).findByText('Hello'));
            await screen.findByTestId('request-mode');
            expect(Array.from(screen.getByTestId('request-header-profile').querySelectorAll('img')).map((i) => i.getAttribute('src'))).toEqual([face]);
        } finally {
            vi.mocked(resolveAvatarUrl).mockImplementation(before);
        }
    });

    it('the sender\'s name in the header opens their profile', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        const onOpenProfile = vi.fn();
        render(<MessagesPage identity={idOf(ann)} onOpenProfile={onOpenProfile} />);
        await openFromCard();
        fireEvent.click(screen.getByTestId('request-header-profile'));
        expect(onOpenProfile).toHaveBeenCalledWith(bo.publicKey);
    });

    it('Accept brings the composer back in the same chat, and a list read asked before it doesn\'t take it away', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        vi.mocked(decideMessageRequest).mockImplementation(async () => {
            // node.list is left as it was: the list the page reads next still names the request waiting, as a read asked
            // before the accept landed would. The node never takes an acceptance back.
            node.reads[CONV] = readOf(ACCEPTED.request, node.reads[CONV].messages);
            return ACCEPTED as never;
        });
        render(<MessagesPage identity={idOf(ann)} />);
        await openFromCard();
        fireEvent.click(within(screen.getByTestId('request-mode')).getByRole('button', { name: 'Accept' }));
        expect(await screen.findByPlaceholderText('Message...')).toBeInTheDocument();
        expect(screen.queryByTestId('request-mode')).toBeNull();
    });

    it('Decline goes back to the requests', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        vi.mocked(decideMessageRequest).mockImplementation(async () => { node.list = annListWith([]); return IGNORED as never; });
        render(<MessagesPage identity={idOf(ann)} />);
        await openFromCard();
        fireEvent.click(within(screen.getByTestId('request-mode')).getByRole('button', { name: 'Decline' }));
        expect(await screen.findByTestId('message-requests')).toBeInTheDocument();
        expect(screen.queryByTestId('request-mode')).toBeNull();
    });

    it('offline: the bar says so and keeps its buttons', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        vi.mocked(decideMessageRequest).mockRejectedValue(new TypeError('Failed to fetch'));
        render(<MessagesPage identity={idOf(ann)} />);
        await openFromCard();
        const bar = screen.getByTestId('request-mode');
        fireEvent.click(within(bar).getByRole('button', { name: 'Accept' }));
        expect(await within(bar).findByText(OFFLINE)).toBeInTheDocument();
        expect(within(bar).getByRole('button', { name: 'Accept' })).toBeEnabled();
    });

    it('after Cancel request, the person it was for cannot accept it, by Accept or by writing', async () => {
        // Marty, 28 Oct 2026 (PR #2540): the node's state is the authority. Bo cancels while Ann has his request open: the
        // node's next read has no line of his in it and still names his request, so the chat stays a request for her, with no
        // composer to write in (a line of hers would accept it). Her Accept finds no request (404), and the chat leaves.
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        vi.mocked(decideMessageRequest).mockImplementation(async () => {
            throw Object.assign(new Error('There is no message request for you in this chat.'), { status: 404, code: 'request_not_found' });
        });
        render(<MessagesPage identity={idOf(ann)} />);
        await openFromCard();
        node.list = annListWith([]);
        node.reads[CONV] = readOf(pending(), []);
        await ringDoorbell();
        await waitFor(() => expect(screen.queryAllByText('Hello')).toHaveLength(0));
        expect(screen.getByTestId('request-mode')).toHaveTextContent('Bo wants to message you');
        expect(screen.queryByPlaceholderText('Message...')).toBeNull();
        fireEvent.click(within(screen.getByTestId('request-mode')).getByRole('button', { name: 'Accept' }));
        await waitFor(() => expect(screen.queryByTestId('request-mode')).toBeNull());
        expect(decideMessageRequest).toHaveBeenCalledWith(CONV, 'accept');
        expect(screen.queryByPlaceholderText('Message...')).toBeNull();
        expect(sendMessageApi).not.toHaveBeenCalled();
    });

    it('a request opened by its id (a push) opens in request mode, never as a new chat', async () => {
        node.list = annListWith([requestEntry(bo, CONV)]);
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hello')]);
        render(<MessagesPage identity={idOf(ann)} openConversationId={CONV} />);
        expect(await screen.findByTestId('request-mode')).toBeInTheDocument();
        expect(createConversationApi).not.toHaveBeenCalled();
    });
});

describe('the sender\'s side', () => {
    const ANN_PEER = { ...boList(pending()).conversations[0] };

    it('before the first line, the composer says the message goes as a request', async () => {
        node.list = boList(pending());
        node.reads[CONV] = readOf(pending(), []);
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        expect(await screen.findByPlaceholderText('Message...')).toBeEnabled();
        // Said once the chat's lines are read, and none of Bo's is in it (until then it isn't known).
        expect(await screen.findByTestId('request-first-line')).toHaveTextContent('Your first message goes to Ann as a request. You can write more once they accept.');
        expect(ANN_PEER.peerCallsign).toBe('Ann');
    });

    it('after it, the composer waits, honestly, and says why', async () => {
        node.list = boList(pending());
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hi Ann')]);
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        expect(await screen.findByTestId('request-waiting')).toHaveTextContent('Sent as a message request. Ann will see it under Message requests, without a notification. You can write again once they accept.');
        expect(screen.queryByPlaceholderText('Message...')).toBeNull();
        const offers = messageOffers(screen.getByTestId('chat-bubble'));
        expect(offers).not.toContain('react');
        expect(offers).not.toContain('reply');
        // Nothing beyond what the node said: no "seen", no "ignored".
        expect(screen.queryByText(/ignored|blocked|seen/i)).toBeNull();
    });

    it('while the chat is still being read, it says neither: a line already sent is never offered as the first', async () => {
        // A slow connection: Bo's line is in, and his read of the chat hasn't come back yet.
        let open!: () => void;
        node.gates[CONV] = new Promise<void>((r) => { open = r; });
        node.list = boList(pending());
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hi Ann')]);
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        expect(await screen.findByPlaceholderText('Message...')).toBeInTheDocument();
        expect(screen.queryByTestId('request-first-line')).toBeNull();
        expect(screen.queryByTitle('Send photo')).toBeNull();
        await act(async () => { open(); });
        expect(await screen.findByTestId('request-waiting')).toHaveTextContent('Sent as a message request. Ann will see it under Message requests, without a notification. You can write again once they accept.');
        expect(screen.queryByTestId('request-first-line')).toBeNull();
    });

    it('a dragged photo is taken before the first line, and not while the chat is still being read (its 📎 is hidden then too)', async () => {
        const dragged = { dataTransfer: { files: [], items: [], types: ['Files'] } };
        node.list = boList(pending());
        node.reads[CONV] = readOf(pending(), []);
        const { unmount } = render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        await screen.findByTestId('request-first-line');
        fireEvent.dragEnter(screen.getByPlaceholderText('Message...'), dragged);
        expect(await screen.findByTestId('chat-drop-hint')).toBeInTheDocument();
        unmount();

        let open!: () => void;
        node.gates[CONV] = new Promise<void>((r) => { open = r; });
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hi Ann')]);
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        const composer = await screen.findByPlaceholderText('Message...');
        expect(screen.queryByTitle('Send photo')).toBeNull();
        fireEvent.dragEnter(composer, dragged);
        await act(async () => {});
        expect(screen.queryByTestId('chat-drop-hint')).toBeNull();
        await act(async () => { open(); });
        await screen.findByTestId('request-waiting');
    });

    it('a pasted photo is taken before the first line, and not while the chat is still being read: no preview, nor once it is', async () => {
        node.list = boList(mine(true));
        node.reads[CONV] = readOf(mine(true), []);
        const { unmount } = render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        await screen.findByTestId('request-first-line');
        fireEvent.paste(screen.getByPlaceholderText('Message...'), { clipboardData: clipboardWith(picture()) });
        expect(await screen.findByTestId('chat-image-preview')).toBeInTheDocument();
        unmount();

        let open!: () => void;
        node.gates[CONV] = new Promise<void>((r) => { open = r; });
        node.list = boList(mine(false));
        node.reads[CONV] = readOf(mine(false), [line(bo, 'Hi Ann')]);
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        const composer = await screen.findByPlaceholderText('Message...');
        fireEvent.paste(composer, { clipboardData: clipboardWith(picture()) });
        await act(async () => {});
        expect(screen.queryByTestId('chat-image-preview')).toBeNull();
        await act(async () => { open(); });
        await screen.findByTestId('request-waiting');
        expect(screen.queryByTestId('chat-image-preview')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
    });

    it('a photo waiting for Send goes when the node says his line is in (sent from another device): no Send under the waiting sentence', async () => {
        node.list = boList(mine(true));
        node.reads[CONV] = readOf(mine(true), []);
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        await screen.findByTestId('request-first-line');
        fireEvent.paste(screen.getByPlaceholderText('Message...'), { clipboardData: clipboardWith(picture()) });
        expect(await screen.findByTestId('chat-image-preview')).toBeInTheDocument();
        node.list = boList(mine(false));
        node.reads[CONV] = readOf(mine(false), [line(bo, 'Hi Ann')]);
        await ringDoorbell();
        await screen.findByTestId('request-waiting');
        expect(screen.queryByTestId('chat-image-preview')).toBeNull();
    });

    it('after a block is lifted, the line kept during it is no request\'s: the node says the next line is, and the composer is back', async () => {
        // Bo's line kept for him alone while Ann blocked him is in his read; it never reached her, and once she lifts the
        // block the node takes his next line as the request (#2392 review 4354388176). The page can't tell which line was
        // kept, and doesn't: it reads the node's word.
        node.list = boList(mine(true));
        node.reads[CONV] = readOf(mine(true), [line(bo, 'Hi Ann')]);
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        expect(await screen.findByTestId('request-first-line')).toHaveTextContent('Your first message goes to Ann as a request. You can write more once they accept.');
        expect(screen.getByPlaceholderText('Message...')).toBeEnabled();
        expect(screen.queryByTestId('request-waiting')).toBeNull();
        expect(await screen.findByText('Hi Ann')).toBeInTheDocument();
    });

    it('once the node takes that line, the composer waits, before the chat is read again or if that read fails', async () => {
        node.list = boList(mine(true));
        node.reads[CONV] = readOf(mine(true), [line(bo, 'Hi Ann')]);
        vi.mocked(sendMessageApi).mockResolvedValue({ success: true } as never);
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        await screen.findByTestId('request-first-line');
        // The read after the send never comes back (a dropped connection).
        node.gates[CONV] = new Promise<void>(() => {});
        fireEvent.change(screen.getByPlaceholderText('Message...'), { target: { value: 'Hello again' } });
        fireEvent.click(screen.getByTitle('Send message'));
        expect(await screen.findByTestId('request-waiting')).toHaveTextContent('Sent as a message request. Ann will see it under Message requests, without a notification. You can write again once they accept.');
        expect(sendMessageApi).toHaveBeenCalledTimes(1);
        expect(screen.queryByPlaceholderText('Message...')).toBeNull();
    });

    it('their own line can still be edited while it waits', async () => {
        node.list = boList(pending());
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hi Ann', new Date(Date.now() - 60_000).toISOString())]);
        // The line's time is a minute ago; the request is made by it.
        node.reads[CONV].conversation.request = { ...pending(), at: new Date(Date.now() - 61_000).toISOString() };
        node.list.conversations[0].request = node.reads[CONV].conversation.request;
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        await screen.findByTestId('request-waiting');
        await pressInMessageMenu(screen.getByTestId('chat-bubble'), 'edit');
        // The box comes with Edit, and the cursor is in it.
        await waitFor(() => expect(screen.getByPlaceholderText('Edit message...')).toHaveFocus());
    });

    it('a blocked member who reached out sees their request accepted when the blocker writes; nothing tells them they are blocked', async () => {
        // Marty, 28 Oct 2026 (PR #2540, "B: shows as accepted"): Ann cancelled her request to Bo and blocked him; Bo wrote (his
        // own request, kept for him alone, which he reads as his, waiting). Then Ann writes: the node answers Bo as it answers
        // a member nobody blocked (test-dm-request-cancel step 11), his own request accepted, at the time he reached out, and
        // her line an ordinary one in his chats. His page shows that and nothing else; hers shows her own request waiting.
        const REACHED_AT = '2026-10-23T02:00:00.000Z';
        const his = { state: 'pending', from: bo.publicKey, at: REACHED_AT, nextLineIsRequest: false };
        const accepted = { state: 'accepted', from: bo.publicKey, at: REACHED_AT };
        const hisLine = line(bo, 'Are you still there?', '2026-10-23T02:00:00.001Z');
        const herLine = line(ann, 'Sorry, yes', '2026-10-23T02:05:00.000Z');
        node.list = boList(his);
        node.reads[CONV] = readOf(his, [hisLine]);
        const first = render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        expect(await screen.findByTestId('request-waiting')).toBeInTheDocument();

        node.list = boList(accepted);
        node.reads[CONV] = readOf(accepted, [hisLine, herLine]);
        await ringDoorbell();
        expect(await screen.findByText('Sorry, yes')).toBeInTheDocument();
        expect(await screen.findByPlaceholderText('Message...')).toBeEnabled();
        expect(screen.queryByTestId('request-waiting')).toBeNull();
        expect(screen.queryByTestId('request-mode')).toBeNull();
        expect(screen.queryByTestId('request-first-line')).toBeNull();
        expect(screen.queryByText(/wants to message you|as a request|ignored|blocked/i)).toBeNull();
        first.unmount();

        // His list: the chat among his chats, and no Requests at all.
        const list = render(<MessagesPage identity={idOf(bo)} />);
        expect((await screen.findAllByText('Ann')).length).toBeGreaterThan(0);
        expect(screen.queryByTestId('message-requests-row')).toBeNull();
        list.unmount();

        // Ann, who blocks him, reads the request her line made as waiting: his lines never reach her.
        const hers = { state: 'pending', from: ann.publicKey, at: '2026-10-23T02:05:00.000Z', nextLineIsRequest: false };
        node.list = { ...boList(hers), conversations: [{ ...boList(hers).conversations[0], peerCallsign: 'Bo' }] };
        node.reads[CONV] = readOf(hers, [herLine]);
        render(<MessagesPage identity={idOf(ann)} openConversationId={CONV} />);
        expect(await screen.findByTestId('request-waiting')).toHaveTextContent('Sent as a message request. Bo will see it under Message requests, without a notification. You can write again once they accept.');
        expect(screen.queryByPlaceholderText('Message...')).toBeNull();
        expect(screen.queryByText('Are you still there?')).toBeNull();
    });

    it('when Ann accepts, the doorbell brings the composer back', async () => {
        node.list = boList(pending());
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hi Ann')]);
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        await screen.findByTestId('request-waiting');
        node.list = boList(ACCEPTED.request);
        node.reads[CONV] = readOf(ACCEPTED.request, node.reads[CONV].messages);
        await ringDoorbell();
        expect(await screen.findByPlaceholderText('Message...')).toBeEnabled();
        expect(screen.queryByTestId('request-waiting')).toBeNull();
    });

    it('shows Cancel request beside the waiting line and cancels it when clicked', async () => {
        node.list = boList(pending());
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hi Ann')]);
        vi.mocked(decideMessageRequest).mockResolvedValueOnce({
            success: true,
            request: { state: 'pending', from: bo.publicKey, at: REQUESTED_AT, nextLineIsRequest: true } as any,
        });
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        await screen.findByTestId('request-waiting');
        const cancelBtn = screen.getByTestId('request-cancel');
        expect(cancelBtn).toHaveTextContent('Cancel request');
        fireEvent.click(cancelBtn);
        await waitFor(() => {
            expect(decideMessageRequest).toHaveBeenCalledWith(CONV, 'cancel');
        });
        expect(await screen.findByPlaceholderText('Message...')).toBeEnabled();
        expect(screen.queryByTestId('request-waiting')).toBeNull();
    });

    it('cancelling a waiting request disables the button while in flight to prevent duplicate submissions', async () => {
        let resolveCancel!: (val: any) => void;
        const cancelPromise = new Promise((resolve) => { resolveCancel = resolve; });
        vi.mocked(decideMessageRequest).mockImplementationOnce(() => cancelPromise as any);

        node.list = boList(pending());
        node.reads[CONV] = readOf(pending(), [line(bo, 'Hi Ann')]);
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        await screen.findByTestId('request-waiting');
        const cancelBtn = screen.getByTestId('request-cancel');
        expect(cancelBtn).toBeEnabled();

        fireEvent.click(cancelBtn);
        expect(cancelBtn).toBeDisabled();
        fireEvent.click(cancelBtn);
        expect(decideMessageRequest).toHaveBeenCalledTimes(1);

        resolveCancel({
            success: true,
            request: { state: 'pending', from: bo.publicKey, at: REQUESTED_AT, nextLineIsRequest: true },
        });
        await waitFor(() => {
            expect(screen.queryByTestId('request-waiting')).toBeNull();
        });
    });

    it('30 days on (expired), the next line is a new request: the composer is back, saying so', async () => {
        const expired = { state: 'expired', from: bo.publicKey, at: REQUESTED_AT };
        node.list = boList(expired);
        node.reads[CONV] = readOf(expired, [line(bo, 'Hi Ann')]);
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        expect(await screen.findByPlaceholderText('Message...')).toBeEnabled();
        expect(screen.getByTestId('request-first-line')).toBeInTheDocument();
    });

    it('a second line the node refuses is said in its words in place, not in an alert', async () => {
        node.list = boList(pending());
        node.reads[CONV] = readOf(pending(), []);
        const alert = vi.fn();
        vi.stubGlobal('alert', alert);
        vi.mocked(sendMessageApi).mockRejectedValue(Object.assign(new Error(WAITING_WORDS), { status: 403, code: 'dm_request_pending' }));
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        await screen.findByTestId('request-first-line');
        const box = screen.getByPlaceholderText('Message...');
        fireEvent.change(box, { target: { value: 'Are you there?' } });
        fireEvent.click(screen.getByTitle('Send message'));
        expect(await screen.findByTestId('chat-refusal')).toHaveTextContent(WAITING_WORDS);
        expect(alert).not.toHaveBeenCalled();
    });

    it('their chat row carries a small request tag while it waits, and none once accepted', async () => {
        node.list = boList(pending());
        const { unmount } = render(<MessagesPage identity={idOf(bo)} />);
        expect(await screen.findByTestId('request-tag')).toHaveTextContent('request');
        unmount();
        node.list = boList(ACCEPTED.request);
        render(<MessagesPage identity={idOf(bo)} />);
        await screen.findByText('Ann');
        expect(screen.queryByTestId('request-tag')).toBeNull();
    });

    it('a chat opened but never written in is no row, so it carries no tag: nobody has been asked anything yet', async () => {
        // The node makes the request's row at the open, before a line (#2392: "the request is made by that line, not by the
        // open"), and lists the chat with no last line: `last_msg_type` from a LEFT JOIN on messages, null. A request the
        // opener cancelled reads to them the same way, and the walk of 25 Dec 2026 saw it as an empty row ("Pip · New ·
        // Started conversation"): a request of their own with no line in it is no row (core isOwnEmptyRequest). Before
        // that, this test listed it with no tag; the tag's rule is unchanged.
        node.list = boList(pending());
        node.list.conversations[0].lastMsgType = null;
        // A second chat with a line, so the list has drawn when it shows.
        node.list.conversations.push({ ...node.list.conversations[0], id: 'conv-cy', lastMsgType: 'text', request: null, peerCallsign: 'Cy', participants: ['cy-key', bo.publicKey] });
        render(<MessagesPage identity={idOf(bo)} />);
        await screen.findByText('Cy');
        expect(screen.queryByText('Ann')).toBeNull();
        expect(screen.queryByTestId('request-tag')).toBeNull();
    });

    it('the same chat once their line is in it is a row again, with its tag', async () => {
        node.list = boList(pending());
        render(<MessagesPage identity={idOf(bo)} />);
        await screen.findByText('Ann');
        expect(screen.getByTestId('request-tag')).toHaveTextContent('request');
    });
});

describe('where requests are off', () => {
    it('a chat with no `request` is an ordinary chat on both sides', async () => {
        const plain = { ...boList(null), requests: undefined };
        delete (plain.conversations[0] as any).request;
        node.list = plain;
        node.reads[CONV] = readOf(undefined, [line(bo, 'Hi Ann')]);
        delete (node.reads[CONV].conversation as any).request;
        render(<MessagesPage identity={idOf(bo)} openConversationId={CONV} />);
        expect(await screen.findByPlaceholderText('Message...')).toBeEnabled();
        expect(screen.queryByTestId('request-waiting')).toBeNull();
        expect(screen.queryByTestId('request-first-line')).toBeNull();
        expect(messageOffers(await screen.findByTestId('chat-bubble'))).toContain('react');
    });
});
