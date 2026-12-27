// @vitest-environment jsdom
/**
 * A message's menu on the phone (DESIGN-chat-whatsapp-2612-fable.md §5.3, slice CH7): nothing to press beside or under a line
 * until a tap or a press and hold opens one sheet, and the sheet's rows are exactly what core's messageActions answers, in
 * every cell of core's table (message-actions-vectors), in the design's order. The row is the one every chat draws.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const clipboard = vi.hoisted(() => ({ setStringAsync: vi.fn(async (_text: string) => true) }));
vi.mock('expo-clipboard', () => clipboard);
const os = vi.hoisted(() => ({ name: 'android' as 'android' | 'ios' }));
const modal = vi.hoisted(() => ({ props: null as any }));

vi.mock('react-native', async () => {
    const { createElement: h } = await import('react');
    const el = (tag: string) => ({ children, onPress, onLongPress, accessibilityLabel, testID, accessibilityActions, onAccessibilityAction }: any) =>
        h(tag, {
            'data-testid': testID, 'aria-label': accessibilityLabel, onClick: onPress,
            onContextMenu: onLongPress ? (e: any) => { e.preventDefault(); onLongPress(e); } : undefined,
            ref: (node: any) => { if (node) { node.__actions = accessibilityActions; node.__onAction = onAccessibilityAction; } },
        }, children);
    return {
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'),
        Modal: (p: any) => { modal.props = p; return p.visible ? h('div', { 'data-modal': '' }, p.children) : null; },
        Platform: { get OS() { return os.name; } },
        StyleSheet: { create: (s: any) => s },
        AccessibilityInfo: { announceForAccessibility: () => {} },
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => null }));
vi.mock('../../app/ThemeContext', () => ({
    useTheme: () => ({ colors: { text: { body: '#111111', muted: '#666666' }, feedback: { danger: { fg: '#aa0000' } } } }),
}));

import { messageActionCells, offered, type ActionCell } from '@beanpool/core/message-actions-vectors';
import { ChatMessageRow } from '../../components/chat/ChatMessageRow';
import { COPIED_CLOSE_MS } from '../../components/chat/ChatMessageMenu';
import { hasAnyAction, messageActions, type ChatMessage, type MessageActions } from '../chat-actions';

const styles: any = new Proxy({}, { get: () => ({}) });
let host: HTMLDivElement;
let root: Root;
const done = { onReply: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onRemove: vi.fn(), onReport: vi.fn(), onPickEmoji: vi.fn() };
beforeEach(() => { os.name = 'android'; host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); Object.values(done).forEach((f) => f.mockClear()); clipboard.setStringAsync.mockClear(); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

/** A row as a screen holds it: a tap or a hold opens the menu when there is anything on offer. */
function Row({ item, actions }: { item: ChatMessage; actions: MessageActions }) {
    const [open, setOpen] = useState(false);
    return createElement(ChatMessageRow, {
        item, isMe: item.senderId === 'me-key', styles, kind: 'dm', actions, menuOpen: open,
        onPressBubble: () => { if (hasAnyAction(actions)) setOpen(true); }, onCloseMenu: () => setOpen(false), ...done,
    });
}
const show = (item: ChatMessage, actions: MessageActions) => act(() => { root.render(createElement(Row, { item, actions, key: Math.random() }) as unknown as Parameters<Root['render']>[0]); });
const bubble = () => host.querySelector('button') as HTMLButtonElement;
const tap = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const hold = (el: Element) => act(async () => { el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
const labelled = (label: string) => Array.from(host.querySelectorAll('button')).find((b) => b.getAttribute('aria-label') === label);
const rowNames = () => Array.from(host.querySelectorAll('button[data-testid^="message-menu-"]')).map((b) => b.getAttribute('data-testid')!.replace('message-menu-', ''));
const reactions = () => Array.from(host.querySelectorAll('button')).filter((b) => b.getAttribute('aria-label')?.startsWith('React with'));
/** Every button that acts on a message, by any name a menu or the old bar gave one. */
const ACTION_WORDS = /^(Reply|React|React with .*|Copy|Copy message|Edit|Edit message|Delete|Delete message|Remove|Remove this message|Report|Report message)$/;
const actionButtons = () => Array.from(host.querySelectorAll('button')).filter((b) => ACTION_WORDS.test(b.getAttribute('aria-label') ?? ''));
const ORDER = ['reply', 'copy', 'edit', 'delete', 'remove', 'report'] as const;

const cellItem = (cell: ActionCell): ChatMessage => ({ id: 'm1', timestamp: '14:00', ...(cell.message as object) } as ChatMessage);

describe("the sheet's rows are core's answer, in every cell", () => {
    it('no action button is in the tree until the menu is open; open, each allowed action and no other', async () => {
        const cells = messageActionCells(Date.now());
        expect(cells.length).toBeGreaterThan(100);
        let opened = 0;
        for (const cell of cells) {
            const actions = messageActions(cell.message, cell.viewer);
            expect(offered(actions), cell.name).toEqual(cell.offers);
            show(cellItem(cell), actions);
            expect(actionButtons(), cell.name).toEqual([]);
            if (!bubble()) continue; // a removed line is plain text
            await tap(bubble());
            if (!hasAnyAction(actions)) { expect(host.querySelector('[data-modal]'), cell.name).toBeNull(); continue; }
            opened++;
            expect(rowNames(), cell.name).toEqual(ORDER.filter((n) => actions[n]));
            expect(reactions().length, cell.name).toBe(actions.react ? 7 : 0);
            expect(!!host.querySelector('[data-testid="message-menu-edit-closed"]'), cell.name).toBe(!!actions.editClosed && !actions.edit);
        }
        expect(opened).toBeGreaterThan(40);
    });
});

const MINE: ChatMessage = { id: 'm1', senderId: 'me-key', text: 'Bring the ladder', timestamp: '14:00', rawTimestamp: new Date().toISOString() };
const ALL: MessageActions = { reply: true, react: true, edit: true, delete: true, remove: true, report: true, copy: true };

describe('the one sheet', () => {
    it('a press and hold opens it, quoting the line; a tap on the backdrop or Android Back closes it', async () => {
        show(MINE, ALL);
        await hold(bubble());
        expect(host.querySelector('[data-testid="message-menu-quote"]')!.textContent).toBe('You: Bring the ladder');
        await tap(labelled('Close menu')!);
        expect(host.querySelector('[data-modal]')).toBeNull();
        await tap(bubble());
        await act(async () => { modal.props.onRequestClose(); });
        expect(host.querySelector('[data-modal]')).toBeNull();
    });

    it('each row and reaction closes the sheet and takes its own step', async () => {
        for (const [label, fn] of [['Reply', done.onReply], ['Edit', done.onEdit], ['Delete', done.onDelete], ['Remove', done.onRemove], ['Report', done.onReport], ['React with 👍', done.onPickEmoji]] as const) {
            show(MINE, ALL);
            await tap(bubble());
            await tap(labelled(label)!);
            expect(fn, label).toHaveBeenCalledTimes(1);
            expect(host.querySelector('[data-modal]'), label).toBeNull();
        }
    });

    it('on iOS Delete, Remove and Report wait for the sheet to have gone before they open their own window', async () => {
        os.name = 'ios';
        for (const [label, fn] of [['Delete', done.onDelete], ['Remove', done.onRemove], ['Report', done.onReport]] as const) {
            show(MINE, ALL);
            await tap(bubble());
            await tap(labelled(label)!);
            expect(modal.props.visible, label).toBe(false);
            expect(fn, label).not.toHaveBeenCalled();
            await act(async () => { modal.props.onDismiss(); });
            expect(fn, label).toHaveBeenCalledTimes(1);
        }
    });

    it('Copy writes the line\'s words, says "Copied" on its row, then the sheet goes', async () => {
        vi.useFakeTimers();
        show(MINE, ALL);
        await tap(bubble());
        await tap(labelled('Copy')!);
        await act(async () => { await vi.advanceTimersByTimeAsync(0); });
        expect(clipboard.setStringAsync).toHaveBeenCalledWith('Bring the ladder');
        expect(labelled('Copied')).toBeTruthy();
        await act(async () => { await vi.advanceTimersByTimeAsync(COPIED_CLOSE_MS + 50); });
        expect(host.querySelector('[data-modal]')).toBeNull();
    });

    it('after 15 minutes Edit is greyed with its reason, and is not a button', async () => {
        show(MINE, { ...ALL, edit: false, editClosed: true });
        await tap(bubble());
        const closed = host.querySelector('[data-testid="message-menu-edit-closed"]')!;
        expect(closed.tagName).not.toBe('BUTTON');
        expect(closed.textContent).toContain('You can edit a message for 15 minutes after sending it.');
        expect(rowNames()).not.toContain('edit');
    });

    it('a screen reader gets the same actions on the bubble itself', async () => {
        show(MINE, ALL);
        const node = bubble() as any;
        expect(node.__actions.map((a: any) => a.name)).toEqual(['reply', 'react', 'copyMessage', 'edit', 'delete', 'remove', 'report']);
        await act(async () => { node.__onAction({ nativeEvent: { actionName: 'delete' } }); });
        expect(done.onDelete).toHaveBeenCalledTimes(1);
        await act(async () => { (bubble() as any).__onAction({ nativeEvent: { actionName: 'react' } }); });
        expect(reactions()).toHaveLength(7);
    });
});

// Keeps the React import used under the automatic JSX runtime.
void React;

// Deciding review of #3497, finding 2: the sheet went with the line, the outline stayed on "This message was deleted".
describe('a line removed while its menu is open', () => {
    it('loses the sheet and the outline at once', () => {
        const draw = (item: ChatMessage) => act(() => {
            root.render(createElement(ChatMessageRow, {
                item, isMe: false, styles, kind: 'dm', actions: messageActions(item, { kind: 'dm', myPubkey: 'me-key', canPost: true }),
                menuOpen: true, onPressBubble: () => {}, onCloseMenu: () => {}, ...done,
            }) as unknown as Parameters<Root['render']>[0]);
        });
        const line = { id: 'gone', senderId: 'kofi-key', type: 'text', text: 'Is the ladder free?', timestamp: '10:00', rawTimestamp: new Date().toISOString() } as ChatMessage;
        draw(line);
        expect(host.querySelector('[data-testid="message-menu"]')).not.toBeNull();
        expect(host.querySelector('[data-testid="bubble-highlight"]')).not.toBeNull();
        draw({ ...line, type: 'removed', text: 'This message was deleted', metadata: { removed: true } } as ChatMessage);
        expect(host.querySelector('[data-testid="message-menu"]')).toBeNull();
        expect(host.querySelector('[data-testid="bubble-highlight"]')).toBeNull();
    });
});
