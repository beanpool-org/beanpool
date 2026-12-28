/**
 * The ⋮ menu of every kind of chat on the web (slice CH4, DESIGN-chat-whatsapp-2612-fable.md §5.2). One table: the kind of
 * chat x who the member is in it x blocked or not x muted or not x a connection or none. In every cell the real MessagesPage
 * over the real lib/api.ts and lib/blocklist.ts, with a stand-in community answering `fetch`:
 *   - the menu holds exactly the design's rows, in its order;
 *   - every action the header offered before this slice (BEFORE, read off main at 9d6ec791) is still there, for that cell only;
 *   - each row, pressed, does what it did: the same write to the same community, Report, Block and Leave asked first; with no
 *     connection the app's own sentence, nothing changed, and never the browser's words.
 * Then the menu by keyboard: where the focus goes, what closes it, and that the chat stays.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hiddenAtWidth } from '../hidden-at-width.test-support';
import { MessagesPage } from './MessagesPage';
import { OutsideChatThread } from '../components/OutsideChats';
import { memoryIndexedDB } from '../lib/memory-indexeddb';
import { blockUser, isUserBlocked, unblockUser } from '../lib/blocklist';
import { NO_ANSWER_WORDS } from '../lib/no-answer';
import type { BeanPoolIdentity } from '../lib/identity';

if (typeof window !== 'undefined' && window.HTMLElement) window.HTMLElement.prototype.scrollIntoView = vi.fn();

const ME = 'a1'.repeat(32), KOFI = 'bb'.repeat(32), SHOP = 'c3'.repeat(32), SOL = 'd4'.repeat(32);
const GROUP = '7c0e8a56-1111-4111-8111-111111111111', EVENT = '7c0e8a56-2222-4222-8222-222222222222';
const identity = { publicKey: ME, privateKey: '', callsign: 'Ana', createdAt: '2026-01-01T00:00:00.000Z' } as BeanPoolIdentity;

const here = vi.hoisted(() => ({
    offline: false,
    writes: [] as Array<{ host: string; path: string; body: Record<string, unknown> }>,
    /** What this community answers a read with. */
    chat: null as any, answer: null as any, requests: [] as any[], blocks: new Set<string>(),
    outside: null as any, quiet: false, guest: null as any,
}));

vi.mock('../lib/sync', () => ({ onSyncActivity: vi.fn(() => () => {}) }));
vi.mock('../lib/archetypes', () => ({ consumeChatPrefill: vi.fn(() => null) }));
vi.mock('../components/ArchetypeQuizModal', () => ({ ArchetypeQuizModal: () => null }));
vi.mock('../lib/identity', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/identity')>()),
    loadIdentity: vi.fn(async () => ({ publicKey: 'a1'.repeat(32), privateKey: '', callsign: 'Ana', createdAt: '2026-01-01T00:00:00.000Z' })),
}));
vi.mock('../lib/outside-mail', async (importOriginal) => {
    const real = await importOriginal<typeof import('../lib/outside-mail')>();
    const ctx = {
        nodeUrl: window.location.origin, identity: { publicKey: 'a1'.repeat(32), privateKey: '', callsign: 'Ana' },
        store: {
            chat: async () => here.outside, lines: async () => [], changes: async () => [], chats: async () => (here.outside ? [here.outside] : []),
            decide: async (_me: string, _id: string, state: string) => { here.outside = { ...here.outside, state }; },
        },
        isBlocked: async () => false, holds: () => true,
    };
    return {
        ...real,
        outsideContext: async () => ctx,
        chatsShown: async () => (here.outside ? [here.outside] : []),
        syncOutsideMailNow: () => Promise.resolve(null),
        heldReceiptsOn: async () => null,
        outsideQuiet: async () => here.quiet,
        // My own server is told, as the real one does (lib/outside-mail.test.ts holds what it sends).
        setOutsideQuiet: async (_ctx: unknown, key: string, quiet: boolean) => {
            await fetch(`${window.location.origin}/api/mail/quiet`, { method: 'POST', body: JSON.stringify({ key, quiet }) });
            here.quiet = quiet;
        },
    };
});
vi.mock('../lib/guest-chat-live', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/guest-chat-live')>()),
    loadGuestChats: async () => (here.guest ? { [here.guest.id]: here.guest } : {}),
    syncGuestMailNow: async () => true,
    leaveGuestChatNow: async (id: string) => { await fetch(`${window.location.origin}/leave`, { method: 'POST', body: JSON.stringify({ id }) }); },
}));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const blockList = () => ({ blocked: [...here.blocks].map((publicKey) => ({ publicKey, blockedAt: '2026-10-01T00:00:00Z' })), max: 500 });
async function community(input: unknown, init?: RequestInit): Promise<Response> {
    const url = new URL(String(input), window.location.origin);
    if ((init?.method ?? 'GET') !== 'GET') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        here.writes.push({ host: url.origin, path: url.pathname, body });
        if (here.offline) throw new TypeError('Failed to fetch');
        if (url.pathname === '/api/messages/mute') {
            here.chat = { ...here.chat, mute: body.duration === 'off' ? null : { mutedUntil: null, always: true } };
            return json({ success: true, mute: here.chat.mute });
        }
        if (url.pathname === '/api/blocks') here.blocks.add(body.targetPubkey);
        if (url.pathname === '/api/blocks/remove') here.blocks.delete(body.targetPubkey);
        return json({ success: true, ...blockList(), added: [body.targetPubkey], removed: true });
    }
    if (url.pathname === `/api/messages/conversations/${ME}`) {
        const listed = here.chat && here.requests.length === 0 ? [here.chat] : [];
        return json({ conversations: listed, totalUnread: 0, requests: { count: here.requests.length, conversations: here.requests } });
    }
    if (url.pathname === `/api/groups/${GROUP}/chat`) return json({ ...here.answer, mute: here.chat.mute ?? null });
    if (url.pathname === `/api/groups/${GROUP}/members`) return json([ME, KOFI].map((k) => ({ groupId: GROUP, memberPubkey: k, callsign: k === ME ? 'Ana' : 'Kofi', role: 'member', status: 'active', joinedAt: '' })));
    if (url.pathname === `/api/marketplace/posts/${EVENT}/chat`) return json(here.answer);
    if (here.chat && url.pathname === `/api/messages/${here.chat.id}`) return json({ conversation: here.chat, messages: [] });
    if (url.pathname === '/api/community/members') return json([{ publicKey: KOFI, callsign: 'Kofi' }]);
    if (url.pathname === '/api/marketplace/transactions') return json([]);
    if (url.pathname === '/api/blocks') return json(blockList());
    return json({ error: 'not here' }, 404);
}

const onNavigate = vi.fn(), onOpenProfile = vi.fn(), alerted = vi.fn(), confirmed = vi.fn(() => true);
const settled = () => act(async () => { await new Promise((r) => setTimeout(r, 15)); });

interface State { blocked: boolean; muted: boolean }
interface Kind {
    chat: string;
    role: string;
    /** The ⋮, or none where there is nothing to put in it. */
    menu: string | null;
    set: () => void;
    open?: 'outside-chat-row' | 'guest-chat-row';
    /** No list shows it (a chat across that was turned down): the thread itself is drawn. */
    alone?: boolean;
    /** The design's rows (§5.2), in order. */
    rows: (s: State) => string[];
    /** What the header itself offered before this slice, by the row that holds it now. */
    before: (s: State) => string[];
    /** The name at the top still opens this, as before. */
    name?: { testId: string; opens: () => void };
    blockable?: boolean;
    mutable?: boolean;
}

const mute = (s: State) => (s.muted ? 'Unmute' : 'Mute notifications');
const block = (s: State) => (s.blocked ? 'Unblock' : 'Block');
const dm = (id: string, others: string[], more: Record<string, unknown> = {}) => ({
    id, type: 'dm', name: null, participants: [ME, ...others], createdBy: ME, createdAt: '2026-10-01T00:00:00Z', peerCallsign: others.length ? 'Kofi' : null, peerAvatar: null, unreadCount: 0, mute: null, ...more,
});
const person = (role: string, key: string, more: Record<string, unknown> = {}, list: 'chats' | 'requests' = 'chats', testId = 'dm-header-profile'): Kind => ({
    chat: list === 'requests' || more.request ? 'request' : 'person', role, menu: 'dm-chat-menu-toggle', blockable: true, mutable: true,
    set: () => { here.chat = dm('dm-1', [key], more); here.requests = list === 'requests' ? [here.chat] : []; },
    rows: (s) => ['View profile', mute(s), 'Key code', 'Report', block(s)],
    before: (s) => ['View profile', 'Key code', 'Report', block(s)],
    name: { testId, opens: () => expect(onOpenProfile).toHaveBeenLastCalledWith(key) },
});
const group = (role: string, answer: Record<string, unknown>, invites: boolean): Kind => ({
    chat: 'group', role, menu: 'group-chat-menu-toggle', mutable: true,
    set: () => {
        here.chat = { id: GROUP, type: 'group_thread', name: 'Garden crew', participants: [ME, KOFI], createdBy: KOFI, createdAt: '2026-10-01T00:00:00Z', unreadCount: 0, mute: null };
        here.answer = { conversation: here.chat, messages: [], canPost: true, isConvenor: false, ...answer };
    },
    rows: (s) => ['Group info', ...(invites ? ['Invite people'] : []), mute(s), 'Search this chat'],
    before: (s) => ['Group info', mute(s), 'Search this chat'],
    name: { testId: 'chat-owner-header', opens: () => expect(onNavigate).toHaveBeenLastCalledWith('group', GROUP) },
});
const event = (role: string, answer: Record<string, unknown>, listed = true): Kind => ({
    chat: 'event', role, menu: 'event-chat-menu-toggle', mutable: listed,
    set: () => {
        const conv = { id: EVENT, type: 'event_thread', name: 'Working bee', participants: [ME], createdBy: KOFI, createdAt: '2026-10-01T00:00:00Z', unreadCount: 0, mute: null };
        here.chat = listed ? conv : null;
        here.answer = { conversation: conv, messages: [], readOnly: false, readOnlyReason: null, canPost: true, isHost: false, title: 'Working bee', eventEndAt: '2030-09-28T12:00:00.000Z', eventState: 'scheduled', privateNote: null, notice: 'Visible to the host.', ...answer };
    },
    rows: (s) => ['View event', ...(listed ? [mute(s)] : [])],
    before: () => ['View event'],
    name: { testId: 'event-chat-owner', opens: () => expect(onNavigate).toHaveBeenLastCalledWith('marketplace', EVENT) },
});
const outside = (state: 'request' | 'open' | 'declined'): Kind => ({
    chat: 'another community', role: state, menu: state === 'request' ? null : 'outside-chat-menu-toggle', open: 'outside-chat-row', mutable: state === 'open', alone: state === 'declined',
    set: () => { here.outside = { id: 'outside-sol', peerKey: SOL, peerName: 'Sol', peerHome: 'hills.example', state, lastText: 'hello', lastAt: '2026-11-15T00:00:00.000Z', restored: false, unread: 0, updatedAt: 1 }; },
    rows: (s) => (state === 'request' ? [] : [...(state === 'open' ? [mute(s)] : []), 'Block']),
    before: (s) => (state === 'request' ? [] : [...(state === 'open' ? [mute(s)] : []), 'Block']),
});
const guest = (state: 'in' | 'joining' | 'left' | 'removed'): Kind => ({
    chat: 'guest', role: state, menu: state === 'in' || state === 'joining' ? 'guest-chat-menu-toggle' : null, open: 'guest-chat-row',
    set: () => { here.guest = { id: 'grp-tools@hills.example', host: 'hills.example', group: 'grp-tools', name: 'Tool Library', invitedBy: { key: KOFI, name: 'Kofi' }, state, roster: null, keys: {}, epochSent: null, why: null, updatedAt: 1, held: [], lines: [{ id: 'l1', author: KOFI, text: 'Welcome', at: 1 }] }; },
    rows: () => (state === 'in' || state === 'joining' ? ['Leave this chat'] : []),
    before: () => (state === 'in' || state === 'joining' ? ['Leave this chat'] : []),
});

const ASKED = { state: 'pending', from: KOFI }, ASKING = { state: 'pending', from: ME, nextLineIsRequest: false };
const KINDS: Kind[] = [
    person('a member', KOFI),
    person('an enterprise', SHOP, { peerCallsign: 'Corner shop' }),
    {
        chat: 'person', role: 'nobody known on the other side', menu: 'dm-chat-menu-toggle', mutable: true, set: () => { here.chat = dm('dm-1', []); },
        rows: (s) => [mute(s), 'Key code'], before: () => ['Key code'],
    },
    person('sent to me', KOFI, { request: ASKED, createdBy: KOFI }, 'requests', 'request-header-profile'),
    person('mine, waiting', KOFI, { request: ASKING }),
    group('a member', {}, false),
    group('a convenor', { isConvenor: true }, true),
    group('an observer', { canPost: false }, false),
    group('the convenor of a closed group', { isConvenor: true, canPost: false }, false),
    event('going', {}),
    event('the host', { isHost: true }),
    event('after it ended', { readOnly: true, readOnlyReason: 'This event has ended.', canPost: false }),
    event('nobody has written yet', {}, false),
    {
        chat: 'enterprise', role: 'a member', menu: null, rows: () => [], before: () => [],
        set: () => { here.chat = { id: SHOP, type: 'enterprise_thread', name: 'Corner shop', participants: [], createdBy: KOFI, createdAt: '2026-10-01T00:00:00Z', unreadCount: 0 }; },
        name: { testId: 'chat-owner-header', opens: () => expect(onNavigate).toHaveBeenLastCalledWith('enterprise', SHOP) },
    },
    outside('request'), outside('open'), outside('declined'),
    guest('in'), guest('joining'), guest('left'), guest('removed'),
];

interface Cell extends State { kind: Kind; offline: boolean }
const CELLS: Cell[] = KINDS.flatMap((kind) => [false, true].flatMap((offline) =>
    (kind.blockable ? [false, true] : [false]).flatMap((blocked) => (kind.mutable ? [false, true] : [false]).map((muted) => ({ kind, offline, blocked, muted })))));

async function openChat(kind: Kind, s: State) {
    kind.set();
    if (s.muted && here.chat) here.chat = { ...here.chat, mute: { mutedUntil: null, always: true } };
    if (s.muted) here.quiet = true;
    if (here.requests.length) here.requests = [here.chat];
    const other = here.chat?.participants?.find((p: string) => p !== ME);
    if (s.blocked) await blockUser(other);
    here.writes = [];
    if (kind.alone) render(<OutsideChatThread chatId={here.outside.id} onBack={() => {}} />);
    else render(<MessagesPage identity={identity} openConversationId={kind.open ? null : (here.chat?.id ?? EVENT)} onNavigate={onNavigate} onOpenProfile={onOpenProfile} onConversationOpened={() => {}} />);
    if (kind.open && !kind.alone) {
        // A request from another community waits behind "Message requests".
        if (kind.chat === 'another community' && kind.role === 'request') {
            fireEvent.click(await screen.findByTestId('message-requests-row'));
            fireEvent.click(within(await screen.findByTestId('outside-request-card')).getByRole('button'));
        } else fireEvent.click(await screen.findByTestId(kind.open));
    }
    await screen.findByTestId('chat-back');
    await settled();
}
const openMenu = (kind: Kind) => { fireEvent.click(screen.getByTestId(kind.menu!)); return screen.getByTestId('chat-menu'); };
const rowsOf = (menu: HTMLElement) => [...menu.querySelectorAll('[data-chat-menu-row]')].map((b) => b.textContent);
const press = (kind: Kind, label: string) => fireEvent.click(within(openMenu(kind)).getByRole('button', { name: label }));

/** Each row pressed: what it asks, what goes to which community, and what the member reads when nothing answers. */
async function acts(label: string, cell: Cell) {
    const { kind, offline } = cell;
    const other = here.outside?.peerKey ?? here.chat?.participants?.find((p: string) => p !== ME);
    const wrote = (path: string, body: Record<string, unknown>) => {
        expect(here.writes.map((w) => [w.host, w.path]), label).toEqual([[window.location.origin, path]]);
        expect(here.writes[0].body).toMatchObject(body);
        here.writes = [];
    };
    press(kind, label);
    if (!['Mute notifications', 'Key code'].includes(label)) expect(screen.queryByTestId('chat-menu'), `${label} closes the menu`).toBeNull();
    switch (label) {
        case 'View profile': expect(onOpenProfile).toHaveBeenLastCalledWith(other); break;
        case 'Group info': expect(onNavigate).toHaveBeenLastCalledWith('group', GROUP); break;
        case 'View event': expect(onNavigate).toHaveBeenLastCalledWith('marketplace', EVENT); break;
        case 'Key code':
            expect(screen.getByRole('dialog', { name: 'Key code' })).toContainElement(screen.getByTestId(other ? 'dm-key-code' : 'dm-key-code-none'));
            fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
            break;
        case 'Search this chat':
            await waitFor(() => expect(screen.getByTestId('group-chat-search')).toHaveFocus());
            // Asked for again while it is open: the words typed stay, and the box has the keys again.
            fireEvent.change(screen.getByTestId('group-chat-search'), { target: { value: 'hall' } });
            press(kind, label);
            await waitFor(() => expect(screen.getByTestId('group-chat-search')).toHaveFocus());
            expect(screen.getByTestId('group-chat-search')).toHaveValue('hall');
            // Its ✕ goes with it: the ⋮ has the keys, never the page behind. Opened again, it starts empty.
            screen.getByRole('button', { name: 'Close search' }).focus();
            fireEvent.click(screen.getByRole('button', { name: 'Close search' }));
            expect(screen.queryByTestId('group-chat-search')).toBeNull();
            expect(screen.getByTestId(kind.menu!)).toHaveFocus();
            press(kind, label);
            await waitFor(() => expect(screen.getByTestId('group-chat-search')).toHaveFocus());
            expect(screen.getByTestId('group-chat-search')).toHaveValue('');
            fireEvent.click(screen.getByRole('button', { name: 'Close search' }));
            break;
        case 'Invite people': {
            const sheet = await screen.findByRole('dialog', { name: 'Invite people' });
            // It opens on an answer, so it can be drawn before it listens: focus and its Escape come in the same step (dialog-focus.ts).
            await waitFor(() => expect(sheet).toContainElement(document.activeElement as HTMLElement));
            fireEvent.keyDown(window, { key: 'Escape' });
            await waitFor(() => expect(sheet).not.toBeInTheDocument());
            break;
        }
        case 'Mute notifications':
        case 'Unmute': {
            const on = label === 'Mute notifications';
            const across = kind.chat === 'another community';
            if (on && !across) {
                const choices = within(screen.getByRole('dialog', { name: 'Mute notifications' }));
                expect(['For 8 hours', 'For a week', 'Always'].map((c) => !!choices.queryByRole('button', { name: c }))).toEqual([true, true, true]);
                // Only a group's mentions ring through.
                expect(!!choices.queryByText('@mentions still reach you.')).toBe(kind.chat === 'group');
                expect(here.writes).toEqual([]);
                fireEvent.click(choices.getByRole('button', { name: 'Always' }));
            }
            await settled();
            if (across) wrote('/api/mail/quiet', { key: SOL, quiet: on });
            else wrote('/api/messages/mute', { conversationId: here.chat.id, duration: on ? 'always' : 'off' });
            if (offline && across) expect(screen.getByRole('alert').textContent).toBe('That did not go through. Please try again.');
            else if (offline) expect(alerted).toHaveBeenLastCalledWith(NO_ANSWER_WORDS.writeLine);
            else expect(alerted).not.toHaveBeenCalled();
            // It changes only once the community has it; and back, for the rows after.
            const now = offline === on ? 'Mute notifications' : 'Unmute';
            expect(rowsOf(openMenu(kind)), 'the row after').toContain(now);
            fireEvent.keyDown(window, { key: 'Escape' });
            break;
        }
        case 'Report': {
            const sheet = within(screen.getByTestId('member-sheet-report'));
            fireEvent.click(sheet.getByRole('button', { name: 'Spam or scam' }));
            expect(here.writes, 'nothing goes before Submit').toEqual([]);
            fireEvent.click(sheet.getByTestId('member-sheet-go'));
            await settled();
            wrote('/api/reports', { reporterPubkey: ME, targetPubkey: other });
            if (offline) expect(sheet.getByTestId('member-sheet-error').textContent).toBe('Failed to submit report. Please try again.');
            else expect(sheet.getByTestId('member-sheet-done')).toBeInTheDocument();
            fireEvent.click(sheet.getByRole('button', { name: offline ? 'Cancel' : 'Done' }));
            break;
        }
        case 'Leave this chat': {
            const ask = within(screen.getByRole('dialog', { name: 'Leave this chat?' }));
            expect(here.writes, 'asks first').toEqual([]);
            fireEvent.click(ask.getByRole('button', { name: 'Leave' }));
            await settled();
            wrote('/leave', { id: here.guest.id });
            if (offline) expect(screen.getByRole('alert').textContent).not.toBe('');
            break;
        }
        case 'Block':
        case 'Unblock': {
            const across = kind.chat === 'another community';
            const ask = within(across ? screen.getByRole('dialog', { name: /^Block .*Sol.*\?$/ }) : screen.getByTestId(`member-sheet-${label.toLowerCase()}`));
            expect(here.writes, 'asks first').toEqual([]);
            fireEvent.click(across ? ask.getByRole('button', { name: 'Block' }) : ask.getByTestId('member-sheet-go'));
            await settled();
            wrote(label === 'Block' ? '/api/blocks' : '/api/blocks/remove', { targetPubkey: other });
            const words = label === 'Block' ? 'so they are not blocked' : 'so they are still blocked';
            if (offline) expect((across ? screen.getByRole('alert') : ask.getByTestId('member-sheet-error')).textContent).toContain(words);
            expect(isUserBlocked(other)).toBe((label === 'Block') !== offline);
            break;
        }
        default: throw new Error(`no check for the row "${label}"`);
    }
}

beforeEach(async () => {
    Object.assign(here, { offline: false, writes: [], chat: null, answer: null, requests: [], outside: null, quiet: false, guest: null, blocks: new Set() });
    vi.stubGlobal('fetch', vi.fn(community));
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    window.alert = alerted;
    window.confirm = confirmed;
    for (const key of [KOFI, SHOP, SOL]) await unblockUser(key);
    vi.clearAllMocks();
});
afterEach(async () => { cleanup(); await new Promise((r) => setTimeout(r, 15)); vi.unstubAllGlobals(); });

describe('every chat, every member, every state: the rows of the ⋮, and what each does', () => {
    it.each(CELLS.map((c) => [`${c.kind.chat}, ${c.kind.role}${c.blocked ? ', blocked' : ''}${c.muted ? ', muted' : ''}${c.offline ? ', no connection' : ''}`, c] as const))('%s', async (_what, cell) => {
        const { kind } = cell;
        await openChat(kind, cell);
        here.offline = cell.offline;

        // One row: Back, the name, the ⋮, and nothing red or flagged beside them.
        const back = screen.getByTestId('chat-back');
        const header = back.parentElement as HTMLElement;
        expect(within(header).getAllByRole('button').map((b) => b.dataset.testid)).toEqual(['chat-back', kind.name?.testId, kind.menu].filter(Boolean));
        if (kind.name) { fireEvent.click(screen.getByTestId(kind.name.testId)); kind.name.opens(); }
        // A label stands in for what the name's button holds: the small line is then its description, so it is still read out.
        const named = kind.name && screen.getByTestId(kind.name.testId);
        const line = named?.querySelector('span > span + span')?.textContent;
        if (named?.hasAttribute('aria-label') && line) expect(named).toHaveAccessibleDescription(line);
        // A muted group's or event's chat says so under its name, as the phone's does.
        if (['group', 'event'].includes(kind.chat)) expect(/ · muted/.test(header.textContent!), 'muted, under the name').toBe(cell.muted);

        const want = kind.rows(cell);
        if (!kind.menu) { expect(want).toEqual([]); expect(kind.before(cell)).toEqual([]); return; }
        const menu = openMenu(kind);
        expect(rowsOf(menu)).toEqual(want);
        expect(kind.before(cell).filter((row) => !want.includes(row)), 'offered before, gone now').toEqual([]);
        for (const b of menu.querySelectorAll('[data-chat-menu-row]')) {
            expect(b.className).toContain('min-h-[48px]');
            expect(b.className.includes('text-bp-ink-danger'), `${b.textContent}: only Block and Unblock are red`).toBe(/^(Unb|B)lock$/.test(b.textContent!));
        }
        fireEvent.keyDown(window, { key: 'Escape' });
        for (const row of want) await acts(row, cell);
        expect(confirmed, "never the browser's own question").not.toHaveBeenCalled();
        expect(`${document.body.textContent} ${alerted.mock.calls.join(' ')}`).not.toMatch(/failed to fetch/i);
    });

    it('covers each kind of chat', () => {
        expect(new Set(KINDS.map((k) => k.chat))).toEqual(new Set(['person', 'group', 'event', 'enterprise', 'request', 'another community', 'guest']));
    });
});

describe('the menu by keyboard, and what closes it', () => {
    const WITH_MENU = [KINDS[0], KINDS[6], KINDS[9], outside('open'), guest('in')];
    const back = async () => { window.history.back(); await settled(); await settled(); };

    let shownAgain = () => {};
    afterEach(() => shownAgain());

    it.each(WITH_MENU.flatMap((k) => [320, 1280].map((width) => [k.chat, width, k] as const)))('a chat of the kind "%s" at %i px', async (_what, width, kind) => {
        shownAgain = hiddenAtWidth(width);
        await openChat(kind, { blocked: false, muted: false });
        const dots = screen.getByTestId(kind.menu!);
        dots.focus();
        expect(dots).toHaveAttribute('aria-expanded', 'false');

        const menu = openMenu(kind);
        await settled();
        expect(dots).toHaveAttribute('aria-expanded', 'true');
        const rows = [...menu.querySelectorAll<HTMLElement>('[data-chat-menu-row]')];
        expect(rows[0]).toHaveFocus();
        // Tab goes round inside: past the last row to the first control, and back. The drop-down of a wide screen has no ✕, so
        // there the first control is the first row.
        const sheet = width < 768;
        const first = sheet ? within(menu).getByRole('button', { name: 'Close menu' }) : rows[0], last = rows[rows.length - 1];
        last.focus();
        fireEvent.keyDown(window, { key: 'Tab' });
        expect(first).toHaveFocus();
        fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
        expect(last).toHaveFocus();

        // Escape, the browser's Back, a press beside it, its ✕: the menu goes, the chat stays, the ⋮ has the keys.
        const closers: Array<[string, () => unknown]> = [
            ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
            ['Back', back],
            ['a press beside it', () => fireEvent.click(screen.getByTestId('chat-menu').parentElement!)],
            ...(sheet ? [['its ✕', () => fireEvent.click(screen.getByRole('button', { name: 'Close menu' }))] as [string, () => unknown]] : []),
        ];
        for (const [what, close] of closers) {
            if (!screen.queryByTestId('chat-menu')) { openMenu(kind); await settled(); }
            await close();
            await settled();
            expect(screen.queryByTestId('chat-menu'), what).toBeNull();
            expect(screen.getByTestId('chat-back'), `${what}: the chat stays`).toBeInTheDocument();
            expect(dots, what).toHaveFocus();
        }
    });

    it.each([['Report', KINDS[0]], ['Block', KINDS[0]], ['Block', outside('open')], ['Leave this chat', guest('in')]] as const)('%s put away gives the keys back to the ⋮, and one Back closes only it', async (label, kind) => {
        await openChat(kind, { blocked: false, muted: false });
        for (const close of [() => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })), back]) {
            press(kind, label);
            await settled();
            expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
            await close();
            await settled();
            expect(screen.queryByRole('dialog')).toBeNull();
            expect(screen.getByTestId(kind.menu!)).toHaveFocus();
        }
        expect(here.writes).toEqual([]);
    });
});
