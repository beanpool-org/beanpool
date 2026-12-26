/**
 * The web gives core's answer in every cell (slice CH6): what a chat message offers, chat x role x author x state, from the
 * one hand-written table the phone's screens are held to as well (@beanpool/core/message-actions-vectors). The real screens
 * are drawn (MessagesPage for a DM, a group and an enterprise's chat; EventChat for an event's) with real sealed lines, and
 * each line's own buttons are read off the page. An enterprise keeper's Remove is on the enterprise's page, in its Manage
 * tab (EnterpriseThread.test.tsx runs those cells).
 */
import { render, screen, act, cleanup, within, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ACTION_ORDER, ACTION_ROLES, messageActionCells, type ActionCell, type ActionName, type ActionRoleKey } from '@beanpool/core/message-actions-vectors';
import { MessagesPage } from './MessagesPage';
import { EventChat } from '../components/EventChat';
import type { BeanPoolIdentity } from '../lib/identity';
import * as api from '../lib/api';
import { lockForDm } from '../lib/dm-lock';
import { memoryIndexedDB } from '../lib/memory-indexeddb';
import { resetGroupChatLockStoreForTest } from '../lib/group-chat-lock-store';
import { forgetGroupKeys, groupKeyring, memoryGroupLockStore } from '../lib/group-chat-keys';
import { sealLine } from '../lib/group-chat-crypto';
import { fakeGroupNode, person, type FakeGroupNode } from '../lib/group-chat-fake-node.test-support';

if (typeof window !== 'undefined' && window.HTMLElement) window.HTMLElement.prototype.scrollIntoView = vi.fn();

vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
const chat = vi.hoisted(() => ({ blocked: false, conversation: null as any, messages: [] as any[], group: {} as any }));
vi.mock('../lib/blocklist', () => ({
    isUserBlocked: vi.fn(() => chat.blocked), blockUser: vi.fn(), unblockUser: vi.fn(), getBlockedUsers: vi.fn(() => []), onBlocklistUpdated: vi.fn(() => () => {}),
}));
vi.mock('../lib/archetypes', () => ({ consumeChatPrefill: vi.fn(() => null) }));
vi.mock('../lib/avatar', () => ({ resolveAvatarUrl: vi.fn((url) => url) }));
vi.mock('../components/ReportModal', () => ({ ReportModal: () => null }));
// The picture and the sound of a line are not its actions: neither is fetched here.
vi.mock('../components/ChatImageBubble', async (orig) => ({ ...(await orig<object>()), ChatImageBubble: () => null, GroupChatImageBubble: () => null }));
vi.mock('../components/VoiceBubble', () => ({ VoiceBubble: () => null }));

/** The chat on screen: a new one each time, since a browser that has seen a chat as a direct message keeps it one. */
let CHAT = '';
const ana = person(true);
const ben = person(true);
const me: BeanPoolIdentity = { publicKey: ana.publicKey, privateKey: ana.privateKey, callsign: 'Ana', createdAt: '2026-09-01T00:00:00Z' };
let node: FakeGroupNode;

vi.mock('../lib/api', () => ({
    getConversations: vi.fn(async () => ({ conversations: [chat.conversation], totalUnread: 0 })),
    getConversationMessages: vi.fn(async () => ({ conversation: chat.conversation, messages: chat.messages })),
    getMembers: vi.fn(async () => []),
    getMyMarketplaceTransactions: vi.fn(async () => []),
    markConversationReadApi: vi.fn(async () => ({ success: true })),
    createConversationApi: vi.fn(), getEventChat: vi.fn(), postEventChatMessage: vi.fn(), removeEventChatMessage: vi.fn(), sendMessageApi: vi.fn(), editMessageApi: vi.fn(),
    deleteMessageApi: vi.fn(), toggleMessageReactionApi: vi.fn(), getMessageAttachmentApi: vi.fn(), completeMarketplaceTransaction: vi.fn(), cancelMarketplaceTransaction: vi.fn(),
    getGroupChat: vi.fn(async () => ({ conversation: chat.conversation, messages: chat.messages, ...chat.group })),
    getGroupMembers: vi.fn(async () => [ana, ben].map((p) => ({ groupId: CHAT, memberPubkey: p.publicKey, callsign: p === ana ? 'Ana' : 'Ben', role: 'member', status: 'active', joinedAt: '' }))),
    groupKeysNet: {
        get: (p: string) => node.as(ana.publicKey).get(p),
        post: (p: string, b: unknown) => node.as(ana.publicKey).post(p, b),
    },
}));

const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));

/** The role's cells a screen can be shown: only a sealed chat (the ones that report a line) shows a line as nobody's. */
const cellsOf = (role: ActionRoleKey): ActionCell[] =>
    messageActionCells(Date.now()).filter((c) => c.role === role && !(c.state === 'nobodys' && !c.viewer.reportsLines));
/** A line on its way, or undelivered, is no row of the web's thread: it is drawn after the rows (the last test here). */
const rowsOf = (role: ActionRoleKey) => cellsOf(role).filter((c) => !c.message.sendState);

type Drawn = { cell: ActionCell; id: string };
let groupKey: { epoch: number; key: Uint8Array };
/** The node's row for a cell: sealed by its author as that chat seals a line, or readable where the chat is. */
function rowOf(cell: ActionCell): any {
    const author = cell.author === 'me' ? ana : ben;
    const id = crypto.randomUUID();
    const text = cell.state === 'nobodys' ? 'Altered on the way' : cell.message.text ?? '';
    const meta: Record<string, unknown> = { ...(cell.message.metadata as object | undefined), ...(cell.message.metadata ? { removedBy: author.publicKey } : {}) };
    let body: { ciphertext: string; nonce: string };
    if (cell.state === 'system') body = { ciphertext: text, nonce: '00000' };
    else if (cell.viewer.kind === 'dm') body = lockForDm(text, chat.conversation, author, { messageId: id, after: null });
    else if (cell.viewer.reportsLines) {
        body = sealLine(text, { myEdPrivHex: author.privateKey, groupKey: groupKey.key, groupId: CHAT, epoch: groupKey.epoch, messageId: id });
        Object.assign(meta, { epoch: groupKey.epoch, sender: author.publicKey });
    } else body = { ciphertext: b64(text), nonce: 'plaintext-v1' };
    if (cell.state === 'nobodys') body = { ...body, ciphertext: body.ciphertext.slice(0, -4) + 'AAAA' };
    return {
        id, conversationId: CHAT, authorPubkey: author.publicKey, ciphertext: body.ciphertext, nonce: body.nonce, type: cell.message.type,
        systemType: cell.message.systemType ?? null, metadata: Object.keys(meta).length ? JSON.stringify(meta) : undefined, timestamp: cell.message.rawTimestamp,
    };
}

const NAMES: [string, ActionName][] = [
    ['Reply to message', 'reply'], ['React to message', 'react'], ['Copy message', 'copy'], ['Delete message', 'delete'], ['Remove message', 'remove'], ['Report message', 'report'],
];
const CLOSED = 'You can edit a message for 15 minutes after sending it.';
/** The actions a line's own buttons offer. Edit past its 15 minutes is the same button, which then says why. */
function offeredBy(line: HTMLElement): ActionName[] {
    const got = new Set<ActionName>(NAMES.filter(([name]) => within(line).queryByRole('button', { name })).map(([, action]) => action));
    const edit = within(line).queryByRole('button', { name: 'Edit message' });
    if (edit) {
        fireEvent.click(edit);
        got.add(within(line).queryByText(CLOSED) ? 'editClosed' : 'edit');
    }
    return ACTION_ORDER.filter((a) => got.has(a));
}

/** Opens the page on a role's cells and gives what each line offers, by the cell's name. */
async function drawnOnThePage(role: ActionRoleKey): Promise<{ got: Record<string, ActionName[]>; want: Record<string, readonly ActionName[]> }> {
    const { viewer } = ACTION_ROLES[role];
    chat.blocked = role === 'dmBlocked';
    chat.conversation = {
        id: CHAT, type: { dm: 'dm', group: 'group_thread', enterprise: 'enterprise_thread', event: 'event_thread' }[viewer.kind], name: viewer.kind === 'dm' ? null : 'Riverside',
        participants: [ana.publicKey, ben.publicKey], createdBy: ben.publicKey, peerCallsign: 'Ben', unreadCount: 0, createdAt: '2026-09-01T00:00:00Z',
        ...(role === 'dmRequest' ? { request: { state: 'pending', from: ben.publicKey, at: '2026-09-01T00:00:00Z' } } : {}),
    };
    if (viewer.kind === 'group' && viewer.reportsLines) {
        node = fakeGroupNode(CHAT, [ana.publicKey, ben.publicKey]);
        groupKey = await groupKeyring(node.as(ben.publicKey), ben, CHAT, memoryGroupLockStore()).prepareToSeal();
        forgetGroupKeys();
    }
    const drawn: Drawn[] = [];
    chat.messages = rowsOf(role).map((cell) => {
        const row = rowOf(cell);
        drawn.push({ cell, id: row.id });
        return row;
    });
    chat.group = {
        canPost: viewer.canPost, isConvenor: !!viewer.isModerator, readOnly: role === 'groupClosedConvenor', mute: null,
        ...(viewer.reportsLines ? { encryption: { current: 1, stale: false, fromEpoch: 1 } } : {}),
    };
    render(<MessagesPage identity={me} openConversationId={CHAT} />);
    await waitFor(() => { expect(screen.getAllByText('Bring the ladder').length).toBe(2); }, { timeout: 5000 });
    await act(async () => {});
    const got: Record<string, ActionName[]> = {};
    const want: Record<string, readonly ActionName[]> = {};
    for (const { cell, id } of drawn) {
        const line = document.getElementById(`msg-${id}`);
        // The node's own line is drawn with no anchor of its own: it is there, and it is no bubble.
        if (!line) expect(cell.state, `${cell.name}: not drawn`).toBe('system');
        got[cell.name] = line ? offeredBy(line) : [];
        want[cell.name] = cell.offers;
    }
    return { got, want };
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    resetGroupChatLockStoreForTest();
    forgetGroupKeys();
    CHAT = crypto.randomUUID();
    node = fakeGroupNode(CHAT, [ana.publicKey, ben.publicKey]);
});
afterEach(() => {
    cleanup();
    chat.blocked = false;
    vi.unstubAllGlobals();
});

const ON_THE_PAGE = (Object.keys(ACTION_ROLES) as ActionRoleKey[]).filter((r) => ACTION_ROLES[r].viewer.kind !== 'event' && r !== 'enterpriseKeeper');
const ON_AN_EVENT = (Object.keys(ACTION_ROLES) as ActionRoleKey[]).filter((r) => ACTION_ROLES[r].viewer.kind === 'event');

describe('every line of a chat on the web offers what core says, and nothing else', () => {
    it.each(ON_THE_PAGE.map((r) => [ACTION_ROLES[r].name, r] as const))('%s', async (_name, role) => {
        const { got, want } = await drawnOnThePage(role);
        expect(Object.keys(want).length).toBeGreaterThanOrEqual(20);
        expect(got).toEqual(want);
    });

    it.each(ON_AN_EVENT.map((r) => [ACTION_ROLES[r].name, r] as const))('%s', async (_name, role) => {
        const { viewer } = ACTION_ROLES[role];
        const cells = rowsOf(role);
        const over = !viewer.canPost;
        vi.mocked(api.getEventChat).mockResolvedValue({
            conversation: { id: CHAT, type: 'event_thread', name: 'Working bee', participants: [], createdBy: ben.publicKey, createdAt: '' },
            messages: cells.map((c) => ({ ...rowOf(c), authorCallsign: c.author === 'me' ? 'Ana' : 'Ben', authorAvatar: null })),
            readOnly: over, readOnlyReason: over ? 'This event has ended. The chat is read-only.' : null, canPost: viewer.canPost, isHost: !!viewer.isModerator,
            title: 'Working bee', eventEndAt: '2030-09-28T12:00:00Z', eventState: 'scheduled', privateNote: null, notice: '',
        } as any);
        render(<EventChat postId={CHAT} identity={me} refreshMs={0} />);
        await waitFor(() => { expect(screen.getAllByText('Bring the ladder').length).toBe(2); });
        const lines = Array.from(screen.getByTestId('event-chat').querySelectorAll('li'));
        expect(lines).toHaveLength(cells.length);
        const got = Object.fromEntries(cells.map((c, i) => [c.name, ACTION_ORDER.filter((a) =>
            (a === 'copy' && within(lines[i]).queryByRole('button', { name: 'Copy message' }))
            || (a === 'remove' && within(lines[i]).queryByRole('button', { name: /^Remove message from / })))]));
        // Nothing else to press in any line.
        for (const [i, li] of lines.entries()) expect(within(li).queryAllByRole('button'), cells[i].name).toHaveLength(got[cells[i].name].length);
        expect(got).toEqual(Object.fromEntries(cells.map((c) => [c.name, c.offers])));
    });
});

describe('a line of mine that the node has not taken', () => {
    // The one difference left as it is, both answers' own words: the phone offers Reply and Copy on a line on its way and
    // Copy on one not delivered (core's answer); the web draws such a line after the rows, with Resend and Discard alone.
    it('on the web offers none of a message\'s actions: on its way nothing, not delivered Resend and Discard', async () => {
        chat.conversation = { id: CHAT, type: 'dm', name: null, participants: [ana.publicKey, ben.publicKey], createdBy: ana.publicKey, peerCallsign: 'Ben', unreadCount: 0, createdAt: '2026-09-01T00:00:00Z' };
        chat.messages = [];
        let refuse: (e: Error) => void = () => {};
        vi.mocked(api.sendMessageApi).mockImplementation(() => new Promise((_ok, no) => { refuse = no; }) as any);
        render(<MessagesPage identity={me} openConversationId={CHAT} />);
        const box = await screen.findByPlaceholderText('Message...');
        await act(async () => { fireEvent.change(box, { target: { value: 'Bring the ladder now' } }); });
        await act(async () => { fireEvent.keyDown(box, { key: 'Enter' }); });
        const line = await screen.findByTestId('chat-line-pending');
        expect(offeredBy(line)).toEqual([]);
        expect(within(line).queryAllByRole('button')).toHaveLength(0);
        await waitFor(() => { expect(api.sendMessageApi).toHaveBeenCalledTimes(1); });
        await act(async () => { refuse(new TypeError('Failed to fetch')); });
        await waitFor(() => { expect(within(screen.getByTestId('chat-line-pending')).getByTestId('chat-line-discard')).toBeInTheDocument(); });
        expect(offeredBy(screen.getByTestId('chat-line-pending'))).toEqual([]);
    });
});
