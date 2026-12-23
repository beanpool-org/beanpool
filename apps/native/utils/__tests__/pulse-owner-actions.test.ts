// @vitest-environment jsdom
/**
 * The owner's actions on a Pulse card, as one table (sweep 23 Dec, bundle B17, finding P38).
 *
 * The rule (the same on the web, components/PulseFeedCard.tsx there):
 * - Hide and Delete show on the viewer's own item, read from a community, and on no other card: not someone else's, not
 *   signed out, not an item with no owner, not a fixture (which is on no node).
 * - Each asks first, one confirmation at a time. Confirming sends the server's own route once; cancelling sends nothing.
 * - Hide, Delete and Report go to the community the item came from (its nodeUrl), and to the phone's community only for
 *   an item that has none. The node checks the owner again; the phone adds no permission.
 *
 * Before this slice the phone had no Delete (no deletePulseItem in apps/native), opened a second confirmation on a second
 * tap, and sent Hide and Report to whichever community the phone was on now.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('expo', () => ({ requireNativeModule: vi.fn(() => ({})), requireOptionalNativeModule: vi.fn(() => null) }));
vi.mock('expo-modules-core', () => ({
    requireNativeModule: vi.fn(() => ({})),
    requireOptionalNativeModule: vi.fn(() => null),
    EventEmitter: vi.fn(() => ({ addListener: vi.fn(), removeListener: vi.fn() })),
    NativeModulesProxy: {},
    ProxyNativeModule: {},
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'test-uuid', digestStringAsync: vi.fn(), getRandomBytesAsync: vi.fn() }));

type AlertButton = { text?: string; style?: string; onPress?: () => void };
/** Every confirmation the card opened: its words, its buttons, and Android's options (a tap outside). */
const alerts = vi.hoisted(() => ({
    opened: [] as Array<{ title: string; body?: string; buttons: AlertButton[]; options?: { cancelable?: boolean; onDismiss?: () => void } }>,
}));

vi.mock('react-native', () => {
    const flat = (style: unknown): Record<string, any> => {
        const resolved = typeof style === 'function' ? (style as any)({ pressed: false }) : style;
        return Object.assign({}, ...[resolved].flat(4).filter((x) => x && typeof x === 'object'));
    };
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, accessibilityRole, testID, disabled } = props;
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress && !disabled) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {}, nativeEvent: {} }); };
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityRole === 'button') attrs.role = 'button';
        const s = flat(props.style);
        if (s.minHeight) attrs['data-min-height'] = String(s.minHeight);
        if (s.flexWrap) attrs['data-wrap'] = s.flexWrap;
        return createElement(tag, attrs, children);
    };
    return {
        Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
        Image: el('img'),
        View: el('div'),
        Text: el('span'),
        Pressable: el('button'),
        ActivityIndicator: el('span'),
        StyleSheet: { create: (s: unknown) => s, flatten: (s: unknown) => flat(s) },
        Alert: {
            alert: (title: string, body?: string, buttons?: AlertButton[], options?: { cancelable?: boolean; onDismiss?: () => void }) => {
                alerts.opened.push({ title, body, buttons: buttons ?? [], options });
            },
        },
        Linking: { openURL: vi.fn(async () => true) },
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
vi.mock('expo-image', () => ({ Image: () => createElement('img') }));
vi.mock('expo-router', () => ({ router: { push: vi.fn() } }));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => createElement('span') }));
vi.mock('../../components/PulseYouTubePlayer', () => ({ PulseYouTubePlayer: () => createElement('div') }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return {
        useTheme: () => ({ theme: 'light', colors: lightColors }),
        useStyles: (make: (t: { theme: string; colors: unknown; patternEnabled: boolean }) => unknown) =>
            make({ theme: 'light', colors: lightColors, patternEnabled: false }),
    };
});

/** The communities: the one the phone is on now, and what each signed POST was sent to. */
const node = vi.hoisted(() => ({
    now: 'https://hillside.example' as string | null,
    sent: [] as Array<{ url: string; path: string; body: unknown }>,
    answer: { status: 200, body: { success: true } as unknown },
}));
vi.mock('../node-post', () => ({
    anchorUrl: async () => node.now,
    signedPost: async (url: string, path: string, body: unknown) => {
        node.sent.push({ url, path, body });
        return { ok: node.answer.status < 400, status: node.answer.status, json: async () => node.answer.body };
    },
}));

import { PulseFeedCard } from '../../components/PulseFeedCard';
import { deletePulseItem, isOwnPulseItem, mutePulseItem, reportPulseItem, type PulseFeedItem } from '../pulse';

const OWNER = 'owner-key';
const OTHER = 'other-key';
const RIVERSIDE = 'https://riverside.example';
const identity = { publicKey: OWNER, privateKey: 'owner-priv' } as any;

const itemOf = (over: Partial<PulseFeedItem> = {}): PulseFeedItem => ({
    id: 'item_9f2c', ownerPubkey: OWNER, callsign: 'Kofi', avatarUrl: null, platform: 'youtube', category: 'craft',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Kiln firing at dawn', thumbnailUrl: null,
    publishedAt: new Date().toISOString(), source: 'manual', isVerified: false, nodeUrl: RIVERSIDE, ...over,
});

const HIDE = 'Hide this item from feed';
const DELETE = 'Delete this post';
const REPORT = 'Report this post';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    alerts.opened.length = 0;
    node.sent.length = 0;
    node.now = 'https://hillside.example';
    node.answer = { status: 200, body: { success: true } };
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const draw = (props: Record<string, unknown>) => act(() => { root.render(createElement(PulseFeedCard as any, props)); });
const byLabel = (label: string) => host.querySelector(`[aria-label="${CSS.escape(label)}"]`) as HTMLElement | null;
const tap = (label: string) => act(() => { byLabel(label)!.click(); });
const answer = (i: number, text: string) => act(() => { alerts.opened[i].buttons.find((b) => b.text === text)!.onPress?.(); });

// ── 1. Who sees what ───────────────────────────────────────────────────────────────────────────────────────────────────
type Row = { name: string; viewer: string | null; item: PulseFeedItem; hide: boolean; del: boolean; report: boolean };
const WHO: Row[] = [
    { name: 'your own item', viewer: OWNER, item: itemOf(), hide: true, del: true, report: false },
    { name: 'your own item with no address (none was read)', viewer: OWNER, item: itemOf({ nodeUrl: null }), hide: true, del: true, report: false },
    { name: "someone else's item", viewer: OTHER, item: itemOf(), hide: false, del: false, report: true },
    { name: 'signed out', viewer: null, item: itemOf(), hide: false, del: false, report: false },
    { name: 'an empty key on an item with no owner (a Local knowledge row)', viewer: '', item: itemOf({ ownerPubkey: '' }), hide: false, del: false, report: false },
    { name: 'an item with no owner', viewer: OWNER, item: itemOf({ ownerPubkey: '' }), hide: false, del: false, report: false },
    { name: 'your key on a fixture item (on no node)', viewer: OWNER, item: itemOf({ id: 'item_fix_01' }), hide: false, del: false, report: false },
    { name: "someone else's fixture item", viewer: OTHER, item: itemOf({ id: 'item_fix_01' }), hide: false, del: false, report: false },
];

describe('the Pulse card offers Hide and Delete on your own item only (P38)', () => {
    for (const row of WHO) {
        it(`${row.name}: Hide ${row.hide ? 'yes' : 'no'}, Delete ${row.del ? 'yes' : 'no'}, Report ${row.report ? 'yes' : 'no'}`, () => {
            draw({ item: row.item, currentPubkey: row.viewer, onMute: vi.fn(), onDelete: vi.fn(), onReport: vi.fn() });
            expect(!!byLabel(HIDE), 'Hide').toBe(row.hide);
            expect(!!byLabel(DELETE), 'Delete').toBe(row.del);
            expect(!!byLabel(REPORT), 'Report').toBe(row.report);
            expect(isOwnPulseItem(row.item, row.viewer), 'isOwnPulseItem').toBe(row.del);
        });
    }

    it('each owner button shows only when the screen gives its action; both 44 dp tall, on a row that wraps', () => {
        for (const [given, hide, del] of [[{ onMute: vi.fn() }, true, false], [{ onDelete: vi.fn() }, false, true], [{}, false, false]] as const) {
            draw({ item: itemOf(), currentPubkey: OWNER, ...given });
            expect(!!byLabel(HIDE), JSON.stringify(Object.keys(given))).toBe(hide);
            expect(!!byLabel(DELETE), JSON.stringify(Object.keys(given))).toBe(del);
        }
        draw({ item: itemOf(), currentPubkey: OWNER, onMute: vi.fn(), onDelete: vi.fn() });
        for (const label of [HIDE, DELETE]) {
            expect(byLabel(label)!.getAttribute('data-min-height'), label).toBe('44');
            expect(byLabel(label)!.parentElement!.getAttribute('data-wrap'), label).toBe('wrap');
        }
        expect(byLabel(DELETE)!.textContent).toBe('Delete');
        expect(byLabel(HIDE)!.textContent).toBe('Hide');
    });
});

// ── 2. Asking first, once ──────────────────────────────────────────────────────────────────────────────────────────────
const ACTIONS = [
    {
        action: 'Delete', label: DELETE, prop: 'onDelete', other: 'onMute',
        words: ['Delete this post?', '"Kiln firing at dawn" will be permanently removed from The Pulse.'], keep: 'Cancel', go: 'Delete permanently',
    },
    {
        action: 'Hide', label: HIDE, prop: 'onMute', other: 'onDelete',
        words: ['Hide this post from feed?', '"Kiln firing at dawn" will no longer be visible to your neighbours on the community feed.'], keep: 'Keep post', go: 'Hide from feed',
    },
] as const;
const FLOWS = [
    { flow: 'confirm', calls: 1, run: (a: (typeof ACTIONS)[number]) => { tap(a.label); answer(0, a.go); } },
    { flow: 'cancel', calls: 0, run: (a: (typeof ACTIONS)[number]) => { tap(a.label); answer(0, a.keep); } },
    { flow: 'a tap outside it (Android)', calls: 0, run: (a: (typeof ACTIONS)[number]) => { tap(a.label); act(() => alerts.opened[0].options!.onDismiss!()); } },
    { flow: 'two quick taps, then confirm', calls: 1, run: (a: (typeof ACTIONS)[number]) => { tap(a.label); tap(a.label); answer(0, a.go); } },
    { flow: 'two quick taps, then confirm, then the stacked second answered too', calls: 1, run: (a: (typeof ACTIONS)[number]) => { tap(a.label); tap(a.label); answer(0, a.go); alerts.opened[1]?.buttons.find((b) => b.text === a.go)?.onPress?.(); } },
    { flow: 'cancel, then tap again and confirm', calls: 1, run: (a: (typeof ACTIONS)[number]) => { tap(a.label); answer(0, a.keep); tap(a.label); answer(1, a.go); } },
] as const;

describe('Hide and Delete ask first, one confirmation at a time, and a confirmed tap acts once', () => {
    for (const a of ACTIONS) {
        for (const f of FLOWS) {
            it(`${a.action}: ${f.flow} → ${f.calls} call`, () => {
                const handlers = { onMute: vi.fn(), onDelete: vi.fn() };
                draw({ item: itemOf(), currentPubkey: OWNER, ...handlers });
                f.run(a);
                expect(handlers[a.prop]).toHaveBeenCalledTimes(f.calls);
                if (f.calls) expect(handlers[a.prop]).toHaveBeenCalledWith('item_9f2c');
                expect(handlers[a.other]).not.toHaveBeenCalled();
                const first = alerts.opened[0];
                expect([first.title, first.body]).toEqual(a.words);
                expect(first.buttons.map((b) => [b.text, b.style])).toEqual([[a.keep, 'cancel'], [a.go, 'destructive']]);
                expect(first.options?.cancelable).toBe(true);
                // Two quick taps open one confirmation.
                if (f.flow.startsWith('two quick taps')) expect(alerts.opened).toHaveLength(1);
            });
        }
    }

    it('a tap outside lets go of it: the next tap asks again', () => {
        const onDelete = vi.fn();
        draw({ item: itemOf(), currentPubkey: OWNER, onDelete });
        tap(DELETE);
        act(() => alerts.opened[0].options!.onDismiss!());
        tap(DELETE);
        expect(alerts.opened).toHaveLength(2);
        answer(1, 'Delete permanently');
        expect(onDelete).toHaveBeenCalledTimes(1);
    });

    it('an item with no title is named "This item", as on the web', () => {
        draw({ item: itemOf({ title: null }), currentPubkey: OWNER, onDelete: vi.fn() });
        tap(DELETE);
        expect(alerts.opened[0].body).toBe('"This item" will be permanently removed from The Pulse.');
    });
});

// ── 3. Where each action goes ──────────────────────────────────────────────────────────────────────────────────────────
const SENDS = [
    { action: 'delete', send: (it: PulseFeedItem) => deletePulseItem(it.id, identity, it.nodeUrl), path: '/api/member/pulse/items/item_9f2c/delete', body: {} },
    { action: 'hide', send: (it: PulseFeedItem) => mutePulseItem(it.id, true, identity, it.nodeUrl), path: '/api/member/pulse/items/item_9f2c/mute', body: { muted: true } },
    {
        action: 'report', send: (it: PulseFeedItem) => reportPulseItem({ ...it, ownerPubkey: OTHER }, 'Spam or scam', identity), path: '/api/reports',
        body: { reporterPubkey: OWNER, targetPubkey: OTHER, targetPulseItemId: 'item_9f2c', reason: 'Spam or scam' },
    },
] as const;
const ADDRESSES = [
    { where: "the item's own community, after the phone moved to another", nodeUrl: RIVERSIDE, to: RIVERSIDE },
    { where: "the item's own community, with spaces around it", nodeUrl: `  ${RIVERSIDE}  `, to: RIVERSIDE },
    { where: "the phone's community, for an item with no address", nodeUrl: null, to: 'https://hillside.example' },
    { where: "the phone's community, for an empty address", nodeUrl: '  ', to: 'https://hillside.example' },
] as const;

describe('each action on a card goes once, by its own route, to the community the item came from', () => {
    for (const s of SENDS) {
        for (const a of ADDRESSES) {
            it(`${s.action} → ${a.where}`, async () => {
                await s.send(itemOf({ nodeUrl: a.nodeUrl }));
                expect(node.sent).toEqual([{ url: a.to, path: s.path, body: s.body }]);
            });
        }
    }
});

describe('deletePulseItem says what went wrong, and pretends nothing', () => {
    const CASES = [
        { name: 'no identity', run: () => deletePulseItem('item_9f2c', null, RIVERSIDE), error: 'Identity required to delete items.', sent: 0 },
        { name: 'no item', run: () => deletePulseItem('', identity, RIVERSIDE), error: 'Item ID is required.', sent: 0 },
        { name: 'no community at all', run: () => { node.now = null; return deletePulseItem('item_9f2c', identity, null); }, error: 'Not connected to a node.', sent: 0 },
        { name: "the node's refusal (not yours)", run: () => { node.answer = { status: 403, body: { error: 'not_yours', message: 'That item belongs to another member.' } }; return deletePulseItem('item_9f2c', identity, RIVERSIDE); }, error: 'That item belongs to another member.', sent: 1 },
        { name: 'gone already', run: () => { node.answer = { status: 404, body: { error: 'not_found', message: 'Item not found.' } }; return deletePulseItem('item_9f2c', identity, RIVERSIDE); }, error: 'Item not found.', sent: 1 },
        { name: 'a status and no words', run: () => { node.answer = { status: 500, body: {} }; return deletePulseItem('item_9f2c', identity, RIVERSIDE); }, error: 'Failed to delete item (500)', sent: 1 },
    ];
    for (const c of CASES) {
        it(c.name, async () => {
            await expect(c.run()).rejects.toThrow(c.error);
            expect(node.sent).toHaveLength(c.sent);
        });
    }

    it('done: the node said so', async () => {
        await expect(deletePulseItem('item_9f2c', identity, RIVERSIDE)).resolves.toEqual({ success: true });
    });
});
