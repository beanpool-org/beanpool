/**
 * A chat is one entry in the browser's history (slice CH3, DESIGN-chat-whatsapp-2612-fable.md §5.1 rule 4): below 768 px
 * there is no tab bar in a chat, so Back, the browser's and the phone's own, closes it to the list. Here, the real
 * MessagesPage over a stand-in node, for every kind of chat: Back closes it, words typed wait in its box, a sheet over it
 * closes first, and the arrow leaves no entry behind. And the day pills and the times on lines in the middle.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { MessagesPage } from './MessagesPage';
import { forgetDraftsForTests } from '../lib/chat-drafts';
import { getConversationMessages } from '../lib/api';
import type { BeanPoolIdentity } from '../lib/identity';
import type { Conversation, ApiMessage } from '../lib/api';

if (typeof window !== 'undefined' && window.HTMLElement) {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
}

vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
// Who this browser is, as a guest chat reads it for its own draft's key.
vi.mock('../lib/identity', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/identity')>()),
    loadIdentity: vi.fn(async () => ({ publicKey: 'member-ana', privateKey: 'k', callsign: 'Ana', createdAt: '2026-01-01T00:00:00.000Z' })),
}));
// How a line may go (lib/group-hold.ts): as typed, unless a row below holds the answer back or refuses it.
vi.mock('../lib/group-hold', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/group-hold')>()),
    sendRouteOf: vi.fn(async () => 'as-typed'),
}));
vi.mock('../lib/blocklist', () => ({
    isUserBlocked: vi.fn(() => false),
    blockUser: vi.fn(),
    unblockUser: vi.fn(),
    getBlockedUsers: vi.fn(() => []),
    onBlocklistUpdated: vi.fn(() => () => {}),
}));
vi.mock('../lib/archetypes', () => ({ consumeChatPrefill: vi.fn(() => null) }));
vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../components/ReportModal', () => ({ ReportModal: () => null }));
vi.mock('../components/ArchetypeQuizModal', () => ({ ArchetypeQuizModal: () => null }));
vi.mock('../components/ImageLightbox', () => ({ ImageLightbox: () => null }));
vi.mock('../lib/e2e-crypto', () => ({
    dmThreadInShownOrder: (msgs: unknown[]) => msgs,
    dmQuoteFrom: vi.fn(() => null),
    dmQuoteLabel: vi.fn(() => null),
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
    newDmMessageId: vi.fn(() => 'msg-1'),
    isEncryptedNonce: vi.fn(() => false),
    DM_LINE_NOT_VERIFIED_TEXT: "🔒 This message couldn't be verified, so it isn't shown.",
}));

const ME: BeanPoolIdentity = { publicKey: 'member-ana', privateKey: 'k', callsign: 'Ana', createdAt: '2026-01-01T00:00:00.000Z' };
const KOFI = 'member-kofi';
const GROUP_ID = 'group-crew-123';
const EVENT_ID = 'event-working-bee';

/** Someone in another community, in an open chat kept in this browser (lib/outside-chat-store.ts). */
const OUTSIDE = {
    id: 'outside-sol', peerKey: 'sol-key', peerName: 'Sol', peerHome: 'hills.example', state: 'open', lastText: 'see you there',
    lastAt: '2026-11-15T00:00:00.000Z', restored: false, unread: 0,
};
vi.mock('../lib/outside-mail', async (importOriginal) => {
    const real = await importOriginal<typeof import('../lib/outside-mail')>();
    const ctx = {
        nodeUrl: 'https://riverside.example', identity: { publicKey: 'member-ana', privateKey: 'k', callsign: 'Ana' },
        store: { chat: async () => OUTSIDE, lines: async () => [], changes: async () => [], chats: async () => [OUTSIDE] },
        isBlocked: async () => false, holds: () => true,
    };
    return {
        ...real,
        outsideContext: async () => ctx,
        chatsShown: async () => [OUTSIDE],
        syncOutsideMailNow: () => Promise.resolve(null),
    };
});

/** A group chat another community hosts, as its guest (lib/guest-chat-live.ts): in the list only for the tests that put it there. */
const guest = vi.hoisted(() => ({ chats: {} as Record<string, unknown> }));
vi.mock('../lib/guest-chat-live', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/guest-chat-live')>()),
    loadGuestChats: async () => guest.chats,
    syncGuestMailNow: async () => true,
}));

const conversations: Record<string, Conversation> = {
    'dm-kofi': {
        id: 'dm-kofi', type: 'dm', name: null, participants: [ME.publicKey, KOFI], createdBy: ME.publicKey,
        createdAt: '2026-10-01T00:00:00Z', peerCallsign: 'Kofi', peerAvatar: null,
    },
    [GROUP_ID]: {
        id: GROUP_ID, type: 'group_thread', name: 'Garden crew', participants: [ME.publicKey, KOFI], createdBy: ME.publicKey,
        createdAt: '2026-10-01T00:00:00Z',
    },
    [EVENT_ID]: {
        id: EVENT_ID, type: 'event_thread', name: 'Working bee', participants: [ME.publicKey], createdBy: KOFI,
        createdAt: '2026-10-01T00:00:00Z',
    } as Conversation,
};

vi.mock('../lib/api', () => ({
    getConversations: vi.fn(async () => ({
        conversations: Object.values(conversations),
        totalUnread: 0,
        // A request is waiting: the "Message requests" row shows and opens its own view.
        requests: { count: 1, conversations: [] },
    })),
    getConversationMessages: vi.fn(async (convId: string) => ({ conversation: conversations[convId], messages: [] as ApiMessage[] })),
    getMembers: vi.fn(async () => [{ publicKey: KOFI, callsign: 'Kofi' }]),
    getMyMarketplaceTransactions: vi.fn(async () => []),
    markConversationReadApi: vi.fn(async () => ({ success: true })),
    createConversationApi: vi.fn(),
    getEventChat: vi.fn(async () => ({
        conversation: conversations[EVENT_ID], messages: [], readOnly: false, readOnlyReason: null, canPost: true, isHost: false,
        title: 'Working bee', eventEndAt: '2030-09-28T12:00:00.000Z', eventState: 'scheduled', privateNote: null,
        notice: "Visible to the host, everyone going, and this node's operator.",
    })),
    sendMessageApi: vi.fn(),
    postEventChatMessage: vi.fn(),
    editMessageApi: vi.fn(),
    toggleMessageReactionApi: vi.fn(),
    getMessageAttachmentApi: vi.fn(),
    completeMarketplaceTransaction: vi.fn(),
    cancelMarketplaceTransaction: vi.fn(),
    getGroupChat: vi.fn(async (groupId: string) => ({ conversation: conversations[groupId], messages: [], canPost: true })),
    getGroupMembers: vi.fn(async () => [
        { groupId: GROUP_ID, memberPubkey: ME.publicKey, callsign: 'Ana', role: 'member', status: 'active', joinedAt: '' },
        { groupId: GROUP_ID, memberPubkey: KOFI, callsign: 'Kofi', role: 'member', status: 'active', joinedAt: '' },
    ]),
    getMemberProfile: vi.fn(async () => { throw new Error('Not found'); }),
    getMemberRatings: vi.fn(async () => ({ average: 0, count: 0, ratings: [] })),
    getMarketplacePosts: vi.fn(async () => []),
    getBalance: vi.fn(async () => ({ balance: 10, keeperOf: [] })),
    getRatingsGiven: vi.fn(async () => ({ ratings: [] })),
    getFriends: vi.fn(async () => []),
    getPublicChannels: vi.fn(async () => ({ channels: [] })),
    groupKeysNet: { get: vi.fn(), post: vi.fn() },
    getMyVouching: vi.fn(async () => null),
    // What Contacts asks of this community (lib/contacts-store.ts): nothing kept there.
    nodeAddress: () => 'https://riverside.example',
    signedFetchWithKey: vi.fn(async () => new Response('{}', { status: 404 })),
}));

const GUEST = {
    id: 'grp-tools@hills.example', host: 'hills.example', group: 'grp-tools', name: 'Tool Library', invitedBy: { key: KOFI, name: 'Kofi' },
    state: 'in', roster: { name: 'Tool Library', members: [], guests: [], epoch: null }, keys: {}, epochSent: null, why: null, updatedAt: 1, held: [],
    lines: [{ id: 'l1', author: KOFI, text: 'Welcome', at: new Date(2026, 8, 25, 10, 0).getTime() }],
};

const reported: boolean[] = [];
const onChatPage = (open: boolean) => { reported.push(open); };
let view: ReturnType<typeof render> | null = null;
const page = (props: { open?: string | null; shown?: boolean }) => (
    <MessagesPage identity={ME} openConversationId={props.open ?? null} shown={props.shown} onChatPage={onChatPage} onConversationOpened={() => {}} />
);
const settled = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
async function show(props: { open?: string | null; shown?: boolean } = {}) {
    if (!view) view = render(page(props));
    else view.rerender(page(props));
    await settled();
}
/** The browser's Back (Android's button does the same). */
async function back() {
    window.history.back();
    await settled();
}
const marked = () => !!(window.history.state as { bpChat?: boolean } | null)?.bpChat;
async function onTheList(where: string) {
    expect(await screen.findByTestId('conversation-filter-chips'), where).toBeInTheDocument();
    for (const chat of ['chat-back', 'event-chat', 'outside-chat', 'guest-chat']) expect(screen.queryByTestId(chat), `${where}: ${chat}`).toBeNull();
    expect(reported.at(-1) ?? false, where).toBe(false);
}
async function box(): Promise<HTMLTextAreaElement> {
    for (const id of ['outside-chat-input', 'guest-chat-input']) {
        const own = screen.queryByTestId(id);
        if (own) return own as HTMLTextAreaElement;
    }
    const event = screen.queryByTestId('event-chat');
    if (event) return within(event).getByRole('textbox') as HTMLTextAreaElement;
    await screen.findByTestId('chat-back');
    return document.querySelector('textarea') as HTMLTextAreaElement;
}

beforeEach(() => { vi.clearAllMocks(); forgetDraftsForTests(); reported.length = 0; guest.chats = { [GUEST.id]: GUEST }; });
afterEach(async () => { cleanup(); view = null; guest.chats = {}; await new Promise((r) => setTimeout(r, 30)); });

/** Each kind of chat, and how it is opened from the list. */
const CHATS: Array<{ where: string; open: () => Promise<void> }> = [
    { where: 'a DM', open: async () => { await show({ open: 'dm-kofi' }); await show(); } },
    { where: 'a group chat', open: async () => { await show({ open: GROUP_ID }); await show(); } },
    { where: 'an event chat', open: async () => { await show({ open: EVENT_ID }); await show(); } },
    { where: 'a chat with someone in another community', open: async () => { fireEvent.click(await screen.findByTestId('outside-chat-row')); await screen.findByTestId('outside-chat-input'); await settled(); } },
    { where: 'a group chat elsewhere, as a guest', open: async () => { fireEvent.click(await screen.findByTestId('guest-chat-row')); await screen.findByTestId('guest-chat-input'); await settled(); } },
];

describe("Back closes a chat to the list, and the words typed wait in its box", () => {
    for (const chat of CHATS) {
        it(`from ${chat.where}`, async () => {
            await show();
            await onTheList('before');
            expect(marked()).toBe(false);
            await chat.open();
            expect(reported.at(-1), 'the chat is on the screen').toBe(true);
            expect(marked(), 'it is one entry in the history').toBe(true);
            fireEvent.change(await waitFor(box), { target: { value: 'half a thought' } });
            await back();
            await onTheList(chat.where);
            await chat.open();
            expect((await waitFor(box)).value).toBe('half a thought');
        });

        it(`the arrow closes ${chat.where} and takes its entry out, so a later Back never does nothing`, async () => {
            await show();
            await chat.open();
            const length = window.history.length;
            fireEvent.click(screen.getByTestId('chat-back'));
            await settled();
            await onTheList(chat.where);
            expect(marked()).toBe(false);
            // Opened again: one entry again, never one for every time it was opened.
            await chat.open();
            expect(window.history.length).toBe(length);
        });
    }

    it('a sheet over the chat closes first, and the chat stays', async () => {
        await show();
        await show({ open: GROUP_ID });
        await show();
        fireEvent.click(screen.getByTestId('group-chat-menu-toggle'));
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        await settled();
        await back();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.getByTestId('chat-back')).toBeInTheDocument();
        expect(marked()).toBe(true);
        await back();
        await onTheList('after the second Back');
    });

    // Chrome's own Back skips an entry whose page put another on with no tap since, so a push from a Back loses the list.
    it('a Back never puts an entry on, so the next one goes to the list and not out of the app', async () => {
        await show();
        await show({ open: GROUP_ID });
        await show();
        const start = window.history.length;
        for (let round = 0; round < 2; round += 1) {
            fireEvent.click(screen.getByTestId('group-chat-menu-toggle'));
            await settled();
            expect(window.history.length, 'the menu is an entry of its own').toBe(start + 1);
            const push = vi.spyOn(window.history, 'pushState');
            await back();
            expect(screen.queryByRole('dialog')).toBeNull();
            expect(push, 'pushed from the Back').not.toHaveBeenCalled();
            push.mockRestore();
            expect(marked(), 'on the chat\'s own entry').toBe(true);
        }
        await back();
        await onTheList('the Back after');
        expect(marked()).toBe(false);
    });

    it('a menu closed by its own button takes its entry out: one Back goes to the list', async () => {
        await show();
        await show({ open: GROUP_ID });
        await show();
        fireEvent.click(screen.getByTestId('group-chat-menu-toggle'));
        await settled();
        fireEvent.click(screen.getByLabelText('Close menu'));
        await settled();
        expect(screen.queryByRole('dialog')).toBeNull();
        await back();
        await onTheList('one Back');
    });

    // Mute and Block wrapped under Back on a narrow screen: pinned with it, they covered a third of a 320 × 569 chat. They
    // are in the ⋮ (slice CH4), which is all the row holds beside Back.
    it('the row that stays at the top of a chat with another community holds Back and the ⋮, and nothing else', async () => {
        await show();
        await CHATS.find((c) => c.where === 'a chat with someone in another community')!.open();
        const pinned = screen.getByTestId('chat-top-row');
        expect(within(pinned).getAllByRole('button')).toEqual([screen.getByTestId('chat-back'), screen.getByTestId('outside-chat-menu-toggle')]);
        fireEvent.click(screen.getByTestId('outside-chat-menu-toggle'));
        expect(screen.getByTestId('outside-chat-quiet')).toBeInTheDocument();
        expect(screen.getByTestId('outside-chat-block')).toBeInTheDocument();
    });

    it('while the Chat tab shows its Forum side, a chat left open under it is not on the screen', async () => {
        await show();
        await show({ open: 'dm-kofi' });
        await show({ shown: false });
        expect(reported.at(-1)).toBe(false);
        expect(marked()).toBe(false);
        await show({ shown: true });
        expect(reported.at(-1)).toBe(true);
    });
});

describe('days and times in a chat', () => {
    // A pill says the year of a line from another year, and these lines are September 2026's: the day is read in that year.
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 8, 30, 12)); });
    afterEach(() => { vi.useRealTimers(); });

    const at = (day: number, hour: number) => new Date(2026, 8, day, hour, 5).toISOString();
    const line = (id: string, timestamp: string, more: Partial<ApiMessage> = {}): ApiMessage => ({
        id, conversationId: 'dm-kofi', authorPubkey: KOFI, ciphertext: `line ${id}`, nonce: '00000', type: 'text', timestamp, ...more,
    } as ApiMessage);

    it('a pill above the first line of each day, and the time under a system line', async () => {
        vi.mocked(getConversationMessages).mockResolvedValue({
            conversation: conversations['dm-kofi'],
            messages: [
                line('a', at(25, 9)), line('b', at(25, 10)),
                line('c', at(26, 11), { type: 'system', authorPubkey: 'SYSTEM', systemType: 'ESCROW_FUNDED' as ApiMessage['systemType'], metadata: JSON.stringify({ amount_c: 0 }) }),
            ],
        });
        await show({ open: 'dm-kofi' });
        expect((await screen.findAllByTestId('chat-day')).map((d) => d.textContent)).toEqual(['Fri 25 Sep', 'Sat 26 Sep']);
        expect(screen.getByText(/This one is free/)).toBeInTheDocument();
        expect(screen.getAllByTestId('chat-system-time').map((d) => d.textContent)).toEqual(['11:05']);
    });

    it('the other chats with days of their own: a group chat hosted elsewhere', async () => {
        await show();
        fireEvent.click(await screen.findByTestId('guest-chat-row'));
        expect((await screen.findAllByTestId('chat-day')).map((d) => d.textContent)).toEqual(['Fri 25 Sep']);
    });
});
