// @vitest-environment jsdom
/**
 * Every chat's message menu at 320 dp × 1.3 (DESIGN-chat-whatsapp-2612-fable.md §5.3, slice CH7). The menu is one sheet over
 * the screen (ChatMessageMenu.tsx), so what stands over a thread (a market DM's bars, a group's key line, the keyboard) no
 * longer decides what a member can reach: it was the round buttons beside a line that needed the thread's room (emulator walk
 * 146, 17 Nov). What is held here, laid out by Yoga (yoga-dom-layout.ts) at the phone's width and text size, both themes:
 * the sheet is inside the window; the quoting line and the seven reactions are whole, each reaction a finger's width; every
 * action the line allows is a row of at least 48 dp; and the rows that do not fit scroll, with at least two in view.
 *
 * The forum's ⋯ is its own sheet, laid out here too. The outside chat's actions sit under the line in its own list, and a
 * guest chat's lines have no menu. (Yoga's text is an estimate: the owed walk checks pixels.)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, forwardRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import * as fs from 'node:fs';
import * as path from 'node:path';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const flat = vi.hoisted(() => ({ props: null as null | Record<string, any>, window: { width: 320, height: 569, fontScale: 1.3 } }));
vi.mock('react-native', async () => {
    const { createElement: h } = await import('react');
    const flatten = (style: unknown): Record<string, unknown> => (Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : (style as Record<string, unknown>) ?? {});
    const el = (tag: string) => (props: Record<string, any>) => {
        const { children, onPress, accessibilityLabel, disabled, testID, style, numberOfLines } = props;
        const attrs: Record<string, unknown> = { 'data-style': JSON.stringify(flatten(style)) };
        if (testID) attrs['data-testid'] = testID;
        if (numberOfLines) attrs['data-lines'] = String(numberOfLines);
        if (onPress && !disabled) attrs.onClick = () => onPress();
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        return h(tag, attrs, typeof children === 'function' ? children({ pressed: false }) : children);
    };
    // The thread's FlatList: what ChatMessageList hands it is kept, so the table can lay it out and drag it as the phone does.
    const FlatList = forwardRef((props: Record<string, any>, _ref) => { flat.props = props; return h('div', { 'data-testid': 'flat-list' }); });
    return {
        // A Modal is a window of its own: the whole screen, over everything.
        View: el('div'), Text: el('span'), Pressable: el('div'),
        Modal: (p: Record<string, any>) => (p.visible ? el('div')({ children: p.children, style: { position: 'absolute', top: 0, left: 0, width: flat.window.width, height: flat.window.height } }) : null),
        Image: el('img'), ScrollView: el('div'), FlatList, Linking: {}, StyleSheet: { create: (s: unknown) => s },
        AccessibilityInfo: { announceForAccessibility: () => {} },
        useWindowDimensions: () => ({ ...flat.window, scale: 1.5 }),
    };
});
vi.mock('react-native-keyboard-controller', () => ({ useKeyboardHandler: () => {}, KeyboardController: { dismiss: vi.fn(async () => {}) } }));
vi.mock('react-native-worklets', () => ({ scheduleOnRN: (fn: (...a: unknown[]) => void, ...a: unknown[]) => fn(...a) }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('../../utils/keyboard-alert', () => ({ Alert: { alert: () => {} } }));
vi.mock('../../utils/forum', () => ({ forumPhotoUri: () => '' }));
vi.mock('../../utils/chat-photo', () => ({ chatPhotoDataUri: () => '', withinMs: () => true }));
vi.mock('../../utils/post-photo', () => ({ askPhotoSource: async () => null }));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => null }));
const theme = vi.hoisted(() => ({ colors: null as any, name: 'light' as 'light' | 'dark' }));
vi.mock('../../app/ThemeContext', () => ({
    useTheme: () => ({ colors: theme.colors, theme: theme.name }),
    useStyles: (make: (c: { colors: unknown; theme: string }) => unknown) => make({ colors: theme.colors, theme: theme.name }),
}));

import { lightColors, darkColors } from '../../constants/colors';
import { ChatMessageRow } from '../../components/chat/ChatMessageRow';
import { ForumMenu } from '../../components/forum/ForumBits';
import { makeChatStyles } from '../../components/chat/styles';
import type { ChatKind, ChatMessage, MessageActions } from '../chat-actions';
import { layOut } from './yoga-dom-layout';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

const PHONES = [
    { name: 'the walk\'s 320 × 569', width: 320, window: 569, column: 425, keyboard: 251 },
    { name: '320 × 533, 48-dp nav bar', width: 320, window: 533, column: 397, keyboard: 250 },
    { name: 'a tall phone, 412 × 915', width: 412, window: 915, column: 779, keyboard: 300 },
] as const;
type Phone = (typeof PHONES)[number];
type Scale = 1 | 1.3;

const LINE = 'The trays are ready on the back step. Come by after four, bring the twine if you have it, and the pots too.';
interface Line { name: string; kind: ChatKind; isMe: boolean; actions: MessageActions }
const LINES: Line[] = [
    { name: 'someone else\'s line in a locked group, a convenor\'s menu', kind: 'group', isMe: false, actions: { reply: true, react: true, edit: false, delete: false, remove: true, report: true, copy: true } },
    { name: 'my line', kind: 'dm', isMe: true, actions: { reply: true, react: true, edit: true, delete: true, remove: false, copy: true } },
    { name: 'my line past the edit window', kind: 'group', isMe: true, actions: { reply: true, react: true, edit: false, delete: true, remove: false, editClosed: true, copy: true } },
    { name: 'an event line, its host', kind: 'event', isMe: false, actions: { reply: false, react: false, edit: false, delete: false, remove: true, copy: true } },
];
const ROWS = ['reply', 'copy', 'edit', 'delete', 'remove', 'report'] as const;
const NAV_BAR = 48;

function openMenu(line: Line, p: Phone, s: Scale) {
    flat.window = { width: p.width, height: p.window, fontScale: s };
    const styles = makeChatStyles({ theme: theme.name, colors: theme.colors } as any) as any;
    const item = { id: 'line-1', text: LINE, senderId: line.isMe ? 'me' : 'ben', timestamp: '14:00' } as ChatMessage;
    act(() => root.render(createElement('div', { 'data-testid': 'window', 'data-style': JSON.stringify({ width: p.width, height: p.window }) },
        createElement(ChatMessageRow, {
            item, isMe: line.isMe, styles, kind: line.kind, actions: line.actions, menuOpen: true, onCloseMenu: () => {}, bottomInset: NAV_BAR,
            onPressBubble: () => {}, onReply: () => {}, onEdit: () => {}, onDelete: () => {}, onRemove: () => {}, onReport: () => {}, onPickEmoji: () => {},
        })) as Parameters<Root['render']>[0]));
    const win = host.querySelector('[data-testid="window"]')!;
    const layout = layOut(win, { width: p.width, height: p.window }, { fontScale: s });
    const box = (el: Element) => {
        let x = 0; let y = 0;
        // From the Modal's own corner: it is a window of its own on the phone, wherever its row is.
        const frame = host.querySelector('[data-testid="message-menu"]')!.parentElement;
        for (let e: Element | null = el; e && e !== frame; e = e.parentElement) { x += layout.box(e).left; y += layout.box(e).top; }
        return { left: x, top: y, width: layout.width(el), height: layout.height(el), bottom: y + layout.height(el) };
    };
    const one = (testid: string) => host.querySelector(`[data-testid="${testid}"]`);
    return { box, one };
}

describe.each([['light', lightColors], ['dark', darkColors]] as const)('every chat\'s message menu, %s: every action on the sheet, or a scroll away', (name, colors) => {
    beforeEach(() => { theme.colors = colors; theme.name = name; });
    for (const p of PHONES) for (const s of [1, 1.3] as const) for (const line of LINES) {
        it(`${p.name} at ${s}×: ${line.name}`, () => {
            const { box, one } = openMenu(line, p, s);
            const sheet = box(one('message-menu')!);
            expect(sheet.top, 'the sheet in the window').toBeGreaterThanOrEqual(0);
            expect(sheet.bottom).toBeLessThanOrEqual(p.window + 0.5);
            const quote = box(one('message-menu-quote')!);
            expect(quote.top).toBeGreaterThanOrEqual(sheet.top);

            const reactions = Array.from(host.querySelectorAll('[aria-label^="React with"]'));
            expect(reactions).toHaveLength(line.actions.react ? 7 : 0);
            for (const r of reactions) {
                const at = box(r);
                expect(at.width, 'a reaction\'s width').toBeGreaterThanOrEqual(44);
                expect(at.height).toBeGreaterThanOrEqual(48);
                expect(at.left).toBeGreaterThanOrEqual(0);
                expect(at.left + at.width).toBeLessThanOrEqual(p.width + 0.5);
                expect(at.bottom).toBeLessThanOrEqual(sheet.bottom);
            }

            const rows = ROWS.filter((r) => line.actions[r]);
            for (const r of rows) {
                const el = one(`message-menu-${r}`);
                expect(el, `${r} drawn`).not.toBeNull();
                expect(box(el!).height, `${r}'s height`).toBeGreaterThanOrEqual(48);
                expect(one('message-menu-rows')!.contains(el!), `${r} scrolls with the rows`).toBe(true);
            }
            const view = box(one('message-menu-rows')!);
            expect(view.height, 'two rows in view').toBeGreaterThanOrEqual(Math.min(96, 48 * rows.length));
            expect(view.bottom, 'the rows clear the navigation bar').toBeLessThanOrEqual(sheet.bottom - NAV_BAR + 0.5);
        });
    }
});

describe('the outside chat\'s actions and the forum\'s ⋯', () => {
    beforeEach(() => { theme.colors = darkColors; theme.name = 'dark'; });
    it('the outside chat draws a line\'s actions under it in its own list, which no drag closes', () => {
        const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'outside-chat', '[id].tsx'), 'utf8');
        const list = src.slice(src.indexOf('<FlatList'), src.indexOf('renderItem='));
        expect(list).toContain('testID=');
        expect(list).not.toMatch(/onScrollBeginDrag|onScroll=\{[^}]*set/);
        expect(src).toMatch(/\{reactions\}\s*\{actions\}\s*<\/View>/);
    });
    it('a guest chat\'s lines open no menu: their words are selectable', () => {
        const src = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'guest-chat', '[id].tsx'), 'utf8');
        expect(src).not.toMatch(/onLongPress|useMessageMenu|ChatMessageRow/);
        expect(src.match(/selectable>/g)?.length).toBeGreaterThanOrEqual(2);
    });
    // The most a post's ⋯ holds (forum/[id].tsx menuItems): Reply · Copy · Report · Block {name} · Cancel; a topic's writer's:
    // Mute · Close · Link · Make this a Need · Cancel.
    const POST = ['Reply', 'Copy', 'Report', 'Block Bartholomew Riverside-Hilltop', 'Cancel'];
    for (const p of PHONES) for (const s of [1, 1.3] as const) {
        it(`a forum post's ⋯ at ${p.name}, ${s}×: every row in the window, each a 48-dp target`, () => {
            flat.window = { width: p.width, height: p.window, fontScale: s };
            act(() => root.render(createElement('div', { 'data-testid': 'window', 'data-style': JSON.stringify({ width: p.width, height: p.window }) },
                createElement(ForumMenu, { label: 'Close', items: POST.map((w) => [w, () => {}] as any), onClose: () => {} })) as Parameters<Root['render']>[0]));
            const win = host.querySelector('[data-testid="window"]')!;
            const layout = layOut(win, { width: p.width, height: p.window }, { fontScale: s });
            const sheet = host.querySelector('[data-testid="forum-menu"]')!;
            const topIn = (el: Element) => { let y = 0; for (let e: Element | null = el; e && e !== win; e = e.parentElement) y += layout.box(e).top; return y; };
            expect(topIn(sheet)).toBeGreaterThanOrEqual(0);
            const rows = Array.from(sheet.children);
            expect(rows).toHaveLength(POST.length);
            for (const r of rows) {
                expect(topIn(r)).toBeGreaterThanOrEqual(0);
                expect(topIn(r) + layout.height(r)).toBeLessThanOrEqual(p.window);
                expect(layout.height(r)).toBeGreaterThanOrEqual(48);
            }
        });
    }
});

describe('every chat opens its menu the one way', () => {
    it('the DM, the group and the event chat open it through useMessageMenu, which closes the keyboard first', () => {
        for (const file of ['app/chat/[id].tsx', 'components/GroupChatView.tsx', 'components/EventChatView.tsx']) {
            const src = fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8');
            expect(src, file).toContain('useMessageMenu()');
            expect(src, file).toContain('menuOpen={messageMenu.openId === item.id}');
            expect(src, file).toContain('keepPlaceRef={messageMenu.keepPlaceRef}');
        }
        const hook = fs.readFileSync(path.join(__dirname, '..', '..', 'components', 'chat', 'useMessageMenu.ts'), 'utf8');
        expect(hook).toMatch(/KeyboardController\.dismiss\(\)[\s\S]*setOpenId\(id\)/);
    });
});
