// @vitest-environment jsdom
/**
 * The Friends view's line for an off-grid add the community refused for good (components/FriendAddsRefusedLines.tsx,
 * follow-up 2512), rendered for real. The sync sets such an add aside (utils/db.ts resendUnsentFriendAdds) and the member
 * is told once, in plain words, until they tap OK:
 *   - one line each, who and why; nothing at all when there is none;
 *   - OK takes the line away and writes it down as told (dismissRefusedFriendAdd);
 *   - a refusal set aside while the view is open shows at once (FRIEND_ADDS_REFUSED_EVENT).
 * React Native's host components are plain tags in react-dom, as added-you-phone-block-render.test.ts does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const ME = 'c'.repeat(64);

// One emitter for the whole app, as React Native's DeviceEventEmitter is.
const events = vi.hoisted(() => {
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    return {
        addListener: (name: string, fn: (...args: unknown[]) => void) => {
            if (!listeners.has(name)) listeners.set(name, new Set());
            listeners.get(name)!.add(fn);
            return { remove: () => { listeners.get(name)?.delete(fn); } };
        },
        emit: (name: string, ...args: unknown[]) => { listeners.get(name)?.forEach((fn) => fn(...args)); },
    };
});
vi.mock('react-native', async () => {
    const { createElement: h } = await import('react');
    const el = (tag: string) => (props: Record<string, any>) => {
        const { children, onPress, accessibilityLabel, testID } = props;
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress) attrs.onClick = () => onPress();
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        return h(tag, attrs, children);
    };
    return {
        Platform: { OS: 'android' },
        View: el('div'), Text: el('span'), Pressable: el('button'),
        StyleSheet: { create: (s: unknown) => s },
        DeviceEventEmitter: { addListener: events.addListener, emit: events.emit },
    };
});
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    const ctx = { theme: 'light', colors: lightColors };
    return { useTheme: () => ctx, useStyles: (make: (c: typeof ctx) => unknown) => make(ctx) };
});
// This phone's friend_adds_refused, as utils/db.ts reads and clears it.
const kept = vi.hoisted(() => ({ rows: [] as { friendPubkey: string; name: string | null; code: 'blocked' | 'not_member' }[], dismissed: [] as string[] }));
vi.mock('../db', () => ({
    getRefusedFriendAdds: vi.fn(async (owner: string) => (owner === 'c'.repeat(64) ? [...kept.rows] : [])),
    dismissRefusedFriendAdd: vi.fn(async (_owner: string, friend: string) => {
        kept.dismissed.push(friend);
        kept.rows = kept.rows.filter((r) => r.friendPubkey !== friend);
    }),
}));

import { FriendAddsRefusedLines } from '../../components/FriendAddsRefusedLines';
import { FRIEND_ADDS_REFUSED_EVENT } from '../friends-mirror';

let host: HTMLDivElement;
let root: Root;
async function settle() {
    for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}
async function draw() {
    await act(async () => { root.render(createElement(FriendAddsRefusedLines, { myKey: ME }) as unknown as Parameters<Root['render']>[0]); });
    await settle();
}
const shown = () => host.textContent ?? '';
const oks = () => Array.from(host.querySelectorAll<HTMLElement>('[aria-label="OK"]'));

beforeEach(() => {
    kept.rows = [];
    kept.dismissed = [];
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});
afterEach(async () => {
    await act(async () => { root.unmount(); });
    host.remove();
});

describe('FriendAddsRefusedLines', () => {
    it('draws nothing when no add was refused', async () => {
        await draw();
        expect(host.querySelector('[data-testid="friend-adds-refused"]')).toBeNull();
        expect(shown()).toBe('');
    });

    it('says who and why, one line each, each with its OK', async () => {
        kept.rows = [
            { friendPubkey: 'b'.repeat(64), name: 'Bo', code: 'blocked' },
            { friendPubkey: 'd'.repeat(64), name: null, code: 'not_member' },
        ];
        await draw();
        expect(shown()).toContain('Bo wasn’t added as your friend: you have blocked them.');
        expect(shown()).toContain('Someone you added while offline wasn’t added as your friend: they aren’t a member of this community.');
        expect(oks()).toHaveLength(2);
    });

    it('OK takes the line away and writes it down as told: drawn again, it is gone', async () => {
        kept.rows = [{ friendPubkey: 'b'.repeat(64), name: 'Bo', code: 'blocked' }];
        await draw();
        await act(async () => { oks()[0].click(); });
        await settle();
        expect(kept.dismissed).toEqual(['b'.repeat(64)]);
        expect(shown()).not.toContain('Bo wasn’t added');
        await act(async () => { root.unmount(); });
        root = createRoot(host);
        await draw();
        expect(shown()).toBe('');
    });

    it('a refusal set aside while the view is open shows at once', async () => {
        await draw();
        expect(shown()).toBe('');
        kept.rows = [{ friendPubkey: 'b'.repeat(64), name: 'Bo', code: 'not_member' }];
        await act(async () => { events.emit(FRIEND_ADDS_REFUSED_EVENT); });
        await settle();
        expect(shown()).toContain('Bo wasn’t added as your friend: they aren’t a member of this community.');
    });
});
