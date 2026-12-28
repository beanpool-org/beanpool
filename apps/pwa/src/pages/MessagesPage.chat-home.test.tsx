/**
 * Chat chosen in the menu while Chat already shows (Marty, 16 Nov, inside an event chat: "clicking on chat in menu should take
 * you back to the main chat menu - not just need the tiny back arrow"). App bumps `homeNonce` (App.chatHomeNonce, its own test
 * in App.chatSideWaysIn.test.tsx); here, the real MessagesPage over a stand-in node, from every place inside Chat:
 *
 *   where you are     x  Chat chosen in the menu  ->  the chat list shows, the filter chip as the member left it, and
 *                                                     words typed and not sent are in the box when that chat opens again.
 *
 * Also: a way in that names a chat still opens it (openConversationId), and one still being found when the member chose Chat
 * does not open over the list; the back arrow keeps the draft too and is its own 44 x 48 target named "Back to chats".
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { MessagesPage } from './MessagesPage';
import { draftKey, forgetDraftsForTests, keepDraft, keptDraft } from '../lib/chat-drafts';
import { resetChatListSendsForTest } from '../lib/chat-list-order';
import { consumeChatPrefill } from '../lib/archetypes';
import { postEventChatMessage } from '../lib/api';
import { sendRouteOf } from '../lib/group-hold';
import type { ConversationTab } from '../lib/conversation-tabs';
import type { BeanPoolIdentity } from '../lib/identity';
import type { Conversation, ApiMessage } from '../lib/api';

if (typeof window !== 'undefined' && window.HTMLElement) {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
}

vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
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

type Props = { open: string | null; home: number; pane?: ConversationTab | null };
let view: ReturnType<typeof render> | null = null;
const draw = (p: Props) => <MessagesPage identity={ME} openConversationId={p.open} homeNonce={p.home} openPane={p.pane ?? null} onConversationOpened={() => {}} />;
async function show(p: Props) {
    if (!view) view = render(draw(p));
    else view.rerender(draw(p));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
}
/** The chat list: its panes, nothing open over it. */
async function onTheList(where: string) {
    expect(await screen.findByTestId('conversation-filter-chips'), where).toBeInTheDocument();
    expect(screen.queryByTestId('chat-back'), where).toBeNull();
    expect(screen.queryByTestId('event-chat'), where).toBeNull();
    expect(screen.queryByTestId('outside-chat'), where).toBeNull();
    expect(screen.queryByTestId('message-requests'), where).toBeNull();
}
/** The box of the chat on screen: the community chat's, an event chat's or an outside chat's. */
async function box(): Promise<HTMLTextAreaElement> {
    const outside = screen.queryByTestId('outside-chat-input');
    if (outside) return outside as HTMLTextAreaElement;
    const event = screen.queryByTestId('event-chat');
    if (event) return within(event).getByRole('textbox') as HTMLTextAreaElement;
    await screen.findByTestId('chat-back');
    return document.querySelector('textarea') as HTMLTextAreaElement;
}
async function type(words: string) {
    const b = await waitFor(box);
    fireEvent.change(b, { target: { value: words } });
    expect(b.value).toBe(words);
}

beforeEach(() => { vi.clearAllMocks(); forgetDraftsForTests(); });
afterEach(() => { cleanup(); view = null; });

/** Each place a chat opens, how it is opened, and how it is opened again to find its draft. */
const CHATS: Array<{ where: string; open: () => Promise<void> }> = [
    { where: 'a DM', open: () => show({ open: 'dm-kofi', home: nonce }) },
    { where: 'a group chat', open: () => show({ open: GROUP_ID, home: nonce }) },
    { where: 'an event chat', open: () => show({ open: EVENT_ID, home: nonce }) },
    {
        where: 'an outside chat', open: async () => {
            fireEvent.click(await screen.findByTestId('outside-chat-row'));
            await screen.findByTestId('outside-chat-input');
        },
    },
];
let nonce = 0;
const chooseChatInTheMenu = () => show({ open: null, home: ++nonce });

describe('Chat chosen in the menu while Chat shows: the chat list, the draft kept', () => {
    beforeEach(() => { nonce = 0; });

    for (const chat of CHATS) {
        it(`from ${chat.where}`, async () => {
            await show({ open: null, home: nonce });
            await onTheList('before');
            await chat.open();
            await type(`half a thought in ${chat.where}`);
            // The way in is spent (App clears it once the chat opened), then Chat is chosen in the menu.
            await chooseChatInTheMenu();
            await onTheList(chat.where);
            // Opened again: the words are still in its box.
            if (chat.where !== 'an outside chat') await show({ open: null, home: nonce });
            await chat.open();
            expect((await waitFor(box)).value, chat.where).toBe(`half a thought in ${chat.where}`);
        });
    }

    it('from Message requests', async () => {
        await show({ open: null, home: nonce });
        fireEvent.click(await screen.findByTestId('message-requests-row'));
        expect(await screen.findByTestId('message-requests')).toBeInTheDocument();
        await chooseChatInTheMenu();
        await onTheList('message requests');
        // The list on Messages, as the requests' own Back leaves it.
        expect(screen.getByRole('button', { name: 'Messages' })).toHaveAttribute('aria-pressed', 'true');
    });

    it('from New DM', async () => {
        await show({ open: null, home: nonce });
        fireEvent.click(await screen.findByRole('button', { name: 'New message' }));
        await waitFor(() => expect(screen.queryByTestId('conversation-filter-chips')).toBeNull());
        await chooseChatInTheMenu();
        await onTheList('new DM');
    });

    it('on the chat list: it stays, on the pane the member picked', async () => {
        await show({ open: null, home: nonce });
        fireEvent.click(await screen.findByRole('button', { name: 'Groups' }));
        await chooseChatInTheMenu();
        await onTheList('the list');
        expect(screen.getByRole('button', { name: 'Groups' })).toHaveAttribute('aria-pressed', 'true');
    });

    it('a chat sent from is not kept as a draft; an edit under way is never kept as one', async () => {
        await show({ open: 'dm-kofi', home: nonce });
        await type('typed, then cleared');
        await type('');
        await chooseChatInTheMenu();
        await onTheList('cleared');
        await show({ open: 'dm-kofi', home: nonce });
        expect((await waitFor(box)).value).toBe('');
    });
});

/**
 * A row in the bell, tapped while something is open over the list (review of #3508, F2: it changed the pane under the open
 * chat, so nothing showed until Back). One table, what is open x the way in: the list shows, on the pane the way in names,
 * and words typed are kept as Back keeps them. A request notice leaves Message requests as it is; unread messages do not.
 */
describe('a way in that names the list closes what is open over it', () => {
    const GUEST = {
        id: 'grp-tools@hills.example', host: 'hills.example', group: 'grp-tools', name: 'Tool Library', invitedBy: { key: KOFI, name: 'Kofi' },
        state: 'in', roster: { name: 'Tool Library', members: [], guests: [], epoch: null }, keys: {}, epochSent: null, why: null, updatedAt: 1, held: [],
        lines: [{ id: 'l1', author: KOFI, text: 'Welcome', at: 1 }],
    };
    beforeEach(() => { nonce = 0; guest.chats = { [GUEST.id]: GUEST }; });
    afterEach(() => { guest.chats = {}; });

    const press = (name: string) => async () => { fireEvent.click(await screen.findByRole('button', { name })); };
    /** What can be over the list: how it opens, what says it is open, and whether it has a box of its own here. */
    const OVER: Array<{ where: string; open: () => Promise<unknown>; shown: string; box?: boolean }> = [
        ...CHATS.map((c) => ({ ...c, shown: c.where === 'an event chat' ? 'event-chat' : c.where === 'an outside chat' ? 'outside-chat' : 'chat-back', box: true })),
        { where: 'a group chat elsewhere, as a guest', open: async () => { fireEvent.click(await screen.findByTestId('guest-chat-row')); }, shown: 'guest-chat' },
        { where: 'New message', open: press('New message'), shown: 'new-message-contacts' },
        { where: 'Contacts', open: press('Import contacts'), shown: 'contacts-page' },
    ];
    const WAYS: Array<{ way: string; go: () => Promise<void>; pane: 'Messages' | 'Groups' }> = [
        { way: "the bell's your groups", go: () => show({ open: null, home: nonce, pane: 'groups' }), pane: 'Groups' },
        { way: "the bell's unread messages", go: () => show({ open: null, home: nonce, pane: 'messages' }), pane: 'Messages' },
        { way: 'a request notice', go: () => show({ open: null, home: nonce, pane: 'requests' }), pane: 'Messages' },
    ];
    const picked = (pane: string) => expect(screen.getByRole('button', { name: pane })).toHaveAttribute('aria-pressed', 'true');

    for (const over of OVER) {
        for (const { way, go, pane } of WAYS) {
            it(`${over.where}, then ${way}: the list, on ${pane}`, async () => {
                await show({ open: null, home: nonce });
                await onTheList('before');
                await over.open();
                expect(await screen.findByTestId(over.shown)).toBeInTheDocument();
                if (over.box) await type(`half a thought in ${over.where}`);
                await go();
                await onTheList(over.where);
                expect(screen.queryByTestId(over.shown)).toBeNull();
                picked(pane);
                if (!over.box) return;
                await show({ open: null, home: nonce });
                if (pane === 'Groups') fireEvent.click(screen.getByRole('button', { name: 'Messages' }));
                await over.open();
                expect((await waitFor(box)).value).toBe(`half a thought in ${over.where}`);
            });
        }

        it(`${over.where}, then Chat in the menu: the list`, async () => {
            await show({ open: null, home: nonce });
            await over.open();
            await screen.findByTestId(over.shown);
            await chooseChatInTheMenu();
            await onTheList(over.where);
            expect(screen.queryByTestId(over.shown)).toBeNull();
        });

        it(`${over.where}, then a notice that names a chat: that chat, not held behind it`, async () => {
            await show({ open: null, home: nonce });
            await over.open();
            await screen.findByTestId(over.shown);
            await show({ open: null, home: nonce });
            await show({ open: 'dm-kofi', home: nonce });
            // A DM's own menu: Kofi's is the only DM here.
            expect(await screen.findByTestId('dm-chat-menu-toggle')).toBeInTheDocument();
            if (over.shown !== 'chat-back') expect(screen.queryByTestId(over.shown)).toBeNull();
        });
    }

    it.each([['groups', 'Groups'], ['messages', 'Messages'], ['requests', null]] as const)('from Message requests, the pane %s', async (pane, lands) => {
        await show({ open: null, home: nonce });
        fireEvent.click(await screen.findByTestId('message-requests-row'));
        await screen.findByTestId('message-requests');
        await show({ open: null, home: nonce, pane });
        if (lands) { await onTheList(pane); picked(lands); }
        else expect(screen.getByTestId('message-requests')).toBeInTheDocument();
    });

    it('a chat still being found when the pane is asked for does not open over it', async () => {
        await act(async () => { view = render(draw({ open: null, home: 0 })); });
        await screen.findByTestId('conversation-filter-chips');
        view!.rerender(draw({ open: 'dm-kofi', home: 0 }));
        view!.rerender(draw({ open: 'dm-kofi', home: 0, pane: 'groups' }));
        await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
        await onTheList('found late');
        picked('Groups');
    });
});

describe('ways in that name a chat still open it', () => {
    it('a deep link (openConversationId) opens its chat, after Chat was chosen in the menu too', async () => {
        await show({ open: null, home: 0 });
        await show({ open: null, home: 1 });
        await show({ open: 'dm-kofi', home: 1 });
        expect(await screen.findByTestId('chat-back')).toBeInTheDocument();
    });

    it('a chat still being found when the member chose Chat does not open over the list', async () => {
        await act(async () => { view = render(draw({ open: null, home: 0 })); });
        await screen.findByTestId('conversation-filter-chips');
        // The way in and Chat in the menu in one go: the way in's reads finish after the member's choice.
        view!.rerender(draw({ open: 'dm-kofi', home: 0 }));
        view!.rerender(draw({ open: 'dm-kofi', home: 1 }));
        await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
        await onTheList('found late');
    });
});

describe('the back arrow', () => {
    it('is its own 44 x 48 target named "Back to chats", and keeps the draft', async () => {
        await show({ open: 'dm-kofi', home: 0 });
        await type('back soon');
        const back = await screen.findByTestId('chat-back');
        expect(back).toHaveAccessibleName('Back to chats');
        expect(back.tagName).toBe('BUTTON');
        // The size every chat's Back has now (components/ChatHeader.tsx), an event chat's since 16 Nov: 44 wide, 48 tall.
        expect(back.className).toMatch(/min-w-\[44px\]/);
        expect(back.className).toMatch(/min-h-\[48px\]/);
        expect(back.style.minWidth).toBe('44px');
        expect(back.style.flexShrink).toBe('0');
        fireEvent.click(back);
        await onTheList('back');
        await show({ open: null, home: 0 });
        await show({ open: 'dm-kofi', home: 0 });
        expect((await waitFor(box)).value).toBe('back soon');
    });

    it('an event chat\'s is named "Back to chats" and at least 44 px wide', async () => {
        await show({ open: EVENT_ID, home: 0 });
        const back = await screen.findByTestId('chat-back');
        expect(back).toHaveAccessibleName('Back to chats');
        expect(back.className).toMatch(/min-w-\[44px\]/);
        expect(back.className).toMatch(/min-h-\[48px\]/);
    });
});

/**
 * The event chat's box (review of #3223 at 4c7916a5, measured there: "See you there" came back after Back mid-send). Send,
 * then before the node answers: stay, the back arrow, Chat in the menu, or another chat opened by a way in. Then the answer:
 *
 *   taken    -> the event chat opened again has an empty box (its words are its line now; a second Send would duplicate)
 *   refused  -> the words are still in its box (the line never went)
 *   failed   -> the words are still in its box
 *
 * and the other chat's box is never touched: its own kept words stay.
 */
describe('the event chat: a send that lands after the member left', () => {
    beforeEach(() => { nonce = 0; });
    const SENT = 'See you there';
    for (const outcome of ['taken', 'refused', 'failed'] as const) {
        for (const leave of ['stay', 'back arrow', 'Chat in the menu', 'another chat opened'] as const) {
            it(`${outcome}, ${leave} before the answer`, async () => {
                keepDraft(draftKey(ME.publicKey, 'chat', 'dm-kofi')!, 'for Kofi');
                let land: () => void = () => {};
                if (outcome === 'refused') {
                    // The answer that holds the line back (a group seen locked here) comes late.
                    vi.mocked(sendRouteOf).mockImplementationOnce(() => new Promise((r) => { land = () => r('group'); }));
                } else {
                    vi.mocked(postEventChatMessage).mockImplementationOnce(() => new Promise((resolve, reject) => {
                        land = () => (outcome === 'taken' ? resolve({} as never) : reject(new Error('offline')));
                    }));
                }
                await show({ open: EVENT_ID, home: nonce });
                await type(SENT);
                fireEvent.click(within(screen.getByTestId('event-chat')).getByRole('button', { name: 'Send' }));
                // The send is under way (its answer held) before the member does anything else.
                if (outcome === 'refused') await waitFor(() => expect(sendRouteOf).toHaveBeenCalled());
                else await waitFor(() => expect(postEventChatMessage).toHaveBeenCalled());
                if (leave === 'back arrow') fireEvent.click(await screen.findByTestId('chat-back'));
                if (leave === 'Chat in the menu') await chooseChatInTheMenu();
                if (leave === 'another chat opened') await show({ open: 'dm-kofi', home: nonce });
                await act(async () => { land(); await new Promise((r) => setTimeout(r, 20)); });
                const words = outcome === 'taken' ? '' : SENT;
                if (leave === 'stay') expect((await waitFor(box)).value, 'its box, still open').toBe(words);
                if (leave === 'another chat opened') {
                    expect((await waitFor(box)).value, "the other chat's box is never touched").toBe('for Kofi');
                }
                await show({ open: null, home: nonce });
                if (leave === 'stay' || leave === 'another chat opened') {
                    fireEvent.click(await screen.findByTestId('chat-back'));
                    await onTheList(leave);
                }
                await show({ open: EVENT_ID, home: nonce });
                expect((await waitFor(box)).value, 'the event chat opened again').toBe(words);
                expect(keptDraft(draftKey(ME.publicKey, 'chat', 'dm-kofi')!)).toBe('for Kofi');
                expect(vi.mocked(postEventChatMessage).mock.calls.length).toBe(outcome === 'refused' ? 0 : 1);
            });
        }
    }
});

/**
 * One send, both rules (#3223's kept drafts beside #3225's chat list order): an event chat's line the node takes after the
 * member went back to the list moves that chat to the top of the list AND leaves its box empty when it opens again; one that
 * fails does neither (the list as it was, the words still in the box).
 */
describe('the event chat: a line that lands after Back both lifts its chat and lets go of its words', () => {
    const SENT = 'Bringing gloves';
    const NAMES = ['Garden crew', 'Working bee'];
    /** The rows' names in the order Groups draws them. */
    const rowNames = () => {
        const list = screen.getByTestId('chat-list');
        const at = (name: string) => within(list).queryByText(name);
        return NAMES.filter((n) => at(n)).sort((a, b) => (at(a)!.compareDocumentPosition(at(b)!) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    };
    beforeEach(() => { nonce = 0; resetChatListSendsForTest(); });
    afterEach(() => { resetChatListSendsForTest(); });

    for (const outcome of ['taken', 'failed'] as const) {
        it(`${outcome}`, async () => {
            let land: () => void = () => {};
            vi.mocked(postEventChatMessage).mockImplementationOnce(() => new Promise((resolve, reject) => {
                land = () => (outcome === 'taken' ? resolve({} as never) : reject(new Error('offline')));
            }));
            await show({ open: null, home: 0 });
            fireEvent.click(await screen.findByRole('button', { name: 'Groups' }));
            await screen.findByTestId('chat-list');
            const before = await waitFor(() => {
                const names = rowNames();
                expect(names).toHaveLength(NAMES.length);
                return names;
            });
            // Neither has a line yet (made the same day, as listed): the event chat is below the group's.
            expect(before).toEqual(['Garden crew', 'Working bee']);

            await show({ open: EVENT_ID, home: 0 });
            await type(SENT);
            fireEvent.click(within(screen.getByTestId('event-chat')).getByRole('button', { name: 'Send' }));
            await waitFor(() => expect(postEventChatMessage).toHaveBeenCalledWith(EVENT_ID, SENT));
            fireEvent.click(await screen.findByTestId('chat-back'));
            await onTheList('back arrow');
            await act(async () => { land(); await new Promise((r) => setTimeout(r, 20)); });

            if (outcome === 'taken') await waitFor(() => expect(rowNames()[0], 'the event chat, at the top at once').toBe('Working bee'));
            else expect(rowNames(), 'a line that did not go moves nothing').toEqual(before);

            await show({ open: null, home: 0 });
            await show({ open: EVENT_ID, home: 0 });
            expect((await waitFor(box)).value, 'the event chat opened again').toBe(outcome === 'taken' ? '' : SENT);
        });
    }
});

describe('a way in that brings words for a chat', () => {
    it('its words win over the words kept for that chat, and are the chat\'s draft from then on', async () => {
        keepDraft(draftKey(ME.publicKey, 'chat', 'dm-kofi')!, 'older words');
        vi.mocked(consumeChatPrefill).mockReturnValueOnce('Is the bike still free?');
        await show({ open: null, home: 0 });
        await show({ open: 'dm-kofi', home: 0 });
        expect((await waitFor(box)).value).toBe('Is the bike still free?');
        fireEvent.click(await screen.findByTestId('chat-back'));
        await onTheList('back');
        await show({ open: null, home: 0 });
        await show({ open: 'dm-kofi', home: 0 });
        expect((await waitFor(box)).value).toBe('Is the bike still free?');
    });

    it('with no words brought, the kept words come back', async () => {
        keepDraft(draftKey(ME.publicKey, 'chat', 'dm-kofi')!, 'older words');
        await show({ open: null, home: 0 });
        await show({ open: 'dm-kofi', home: 0 });
        expect((await waitFor(box)).value).toBe('older words');
    });
});
