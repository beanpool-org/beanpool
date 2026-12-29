// @vitest-environment jsdom
/**
 * Deals S4 (scratch/fable-design/DESIGN-deals-fable.md §3.2): app/post/[id].tsx rendered for real at 320 dp × 1.3, light
 * and dark, the listing as each of its people reads it. The author of a recurring Offer sees one row per deal under way;
 * a keeper of the enterprise that wrote a Need sees its deal (read for it from the node) with Release at the enterprise's
 * own door and no Cancel (the node has no door for that); a helper sees the Beans held for them; one who asked sees whom
 * they wait on; a stranger reached by a link is told it is taken. The words are core's (listingDealLines), the same on the
 * web (apps/pwa MarketplacePage.test.tsx "deals-s4").
 *
 * The listing page's harness is post-deal-open-render.test.ts's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../components/useKeepCaretVisible', () => ({ useKeepCaretVisible: () => ({ scrollRef: { current: null }, scrollProps: {} }) })); // the real one needs the keyboard library's native side
import Module from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// What each alert said, and the last one's buttons (a test presses one: "Cancel deal").
const alerts = vi.hoisted(() => ({ said: [] as string[], buttons: [] as Array<{ text?: string; onPress?: () => unknown }> }));
const events = vi.hoisted(() => ({ listeners: new Map<string, Set<(...args: unknown[]) => void>>() }));
vi.mock('react-native', () => {
    const roles: Record<string, string> = { header: 'heading', button: 'button', link: 'link' };
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(8).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, accessibilityRole, testID, placeholder, onLayout, value, onChangeText, disabled, numberOfLines } = props;
        useEffect(() => { onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 280, height: 40 } } }); }, []);
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress && !disabled) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {} }); };
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityRole && roles[accessibilityRole]) attrs.role = roles[accessibilityRole];
        if (placeholder) attrs.placeholder = placeholder;
        // What yoga-dom-layout.ts lays out (the DP3 cases): the host's style as it was given, and a Text's line limit.
        attrs['data-style'] = JSON.stringify(flat(typeof props.style === 'function' ? props.style({ pressed: false }) : props.style));
        if (numberOfLines) attrs['data-lines'] = String(numberOfLines);
        return createElement(tag, attrs, children);
    };
    // A scroll view around its content container, as the phone builds it: the page's column is the container's style.
    const Scroll = function Scroll(props: Record<string, any>) {
        return createElement('div', { 'data-style': JSON.stringify(flat(props.style)) },
            createElement('div', { 'data-testid': props.horizontal ? undefined : 'post-column', 'data-style': JSON.stringify(flat(props.contentContainerStyle)) }, props.children));
    };
    const listener = () => ({ remove() {} });
    const absolute = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
    return {
        Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
        Image: el('img'),
        Dimensions: { get: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }) },
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: Scroll, TextInput: el('input'), TouchableOpacity: el('button'),
        ActivityIndicator: () => createElement('span', { 'data-spinner': 'true' }),
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? createElement('div', { 'data-modal': 'true' }, children as any) : null),
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: absolute, absoluteFillObject: absolute, flatten: (s: unknown) => flat(s) },
        Alert: {
            alert: (title: string, body?: string, buttons?: Array<{ text?: string; onPress?: () => unknown }>) => {
                alerts.said.push(title);
                if (body) alerts.said.push(body);
                alerts.buttons = buttons ?? [];
            },
        },
        Linking: { openURL: async () => {} },
        // The sync's event is kept, so a test can let it land (the screen reloads on it).
        DeviceEventEmitter: {
            addListener: (name: string, fn: (...args: unknown[]) => void) => {
                const set = events.listeners.get(name) ?? new Set();
                set.add(fn);
                events.listeners.set(name, set);
                return { remove() { set.delete(fn); } };
            },
            emit: (name: string, ...args: unknown[]) => { for (const fn of events.listeners.get(name) ?? []) fn(...args); },
        },
        AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
        Keyboard: { addListener: listener, dismiss() {} },
        I18nManager: { getConstants: () => ({ localeIdentifier: 'en_US' }), allowRTL: () => {}, forceRTL: () => {} },
        NativeModules: {},
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
const params = vi.hoisted(() => ({ now: {} as Record<string, string> }));
const nav = vi.hoisted(() => ({ to: [] as unknown[] }));
vi.mock('expo-router', async () => {
    const { useEffect: effect } = await import('react');
    const router = {
        push(to: unknown) { nav.to.push(to); }, navigate(to: unknown) { nav.to.push(to); }, replace(to: unknown) { nav.to.push(to); },
        back() {}, canGoBack: () => true, setParams() {},
    };
    return {
        router,
        // A page of Local knowledge's screens (components/learn/KnowledgeDetail.tsx) read the same router through the hook.
        useRouter: () => router,
        useFocusEffect: (cb: () => void | (() => void)) => effect(() => cb(), [cb]),
        useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
        useLocalSearchParams: () => params.now,
        ErrorBoundary: () => null,
    };
});
const store = vi.hoisted(() => ({ map: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => store.map.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { store.map.set(k, v); }),
        removeItem: vi.fn(async (k: string) => { store.map.delete(k); }),
    },
}));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: ({ name }: { name: string }) => createElement('i', { 'data-icon': name }) }));
vi.mock('expo-image', () => ({ Image: (p: { accessibilityLabel?: string }) => createElement('img', p.accessibilityLabel ? { 'aria-label': p.accessibilityLabel } : null) }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {}, WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1, WHEN_UNLOCKED: 2, AFTER_FIRST_UNLOCK: 3 }));
vi.mock('expo-crypto', async () => {
    const { randomBytes } = await import('node:crypto');
    return { getRandomBytes: (len: number) => new Uint8Array(randomBytes(len)), randomUUID: () => 'a-uuid' };
});
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
vi.mock('expo-local-authentication', () => ({ SecurityLevel: { NONE: 0 }, hasHardwareAsync: async () => false, isEnrolledAsync: async () => false, authenticateAsync: async () => ({ success: false }) }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('expo-image-manipulator', () => ({}));
vi.mock('expo-location', () => ({ getForegroundPermissionsAsync: async () => ({ status: 'denied' }), getLastKnownPositionAsync: async () => null }));
vi.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: ({ children }: { children?: unknown }) => createElement('div', null, children as any), KeyboardAwareScrollView: ({ children }: { children?: unknown }) => createElement('div', null, children as any), KeyboardStickyView: ({ children }: { children?: unknown }) => createElement('div', null, children as any) }));
vi.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }) }));
vi.mock('@react-native-picker/picker', () => ({
    Picker: Object.assign(({ children }: { children?: unknown }) => createElement('select', null, children as any), {
        Item: ({ label }: { label: string }) => createElement('option', null, label),
    }),
}));
vi.mock('../haptics', () => ({ hapticTick: () => {}, hapticSuccess: () => {}, hapticWarning: () => {}, hapticLight: () => {} }));
const sync = vi.hoisted(() => ({ asked: 0 }));
vi.mock('../../services/pillar-sync', () => ({
    requestSync: async () => { sync.asked++; },
    isPillarSyncActive: () => false, syncLandedOnThisCopy: async () => false, PILLAR_SYNC_ENDED: 'pillar_sync_ended',
}));
const look = vi.hoisted(() => ({ theme: 'light' as 'light' | 'dark' }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors, darkColors } = await import('../../constants/colors');
    const colors = () => (look.theme === 'dark' ? darkColors : lightColors);
    return {
        useTheme: () => ({ theme: look.theme, colors: colors() }),
        useStyles: (make: (t: { theme: string; colors: unknown }) => unknown) => make({ theme: look.theme, colors: colors() }),
    };
});
const ME = { publicKey: 'me-key', callsign: 'Ana', privateKey: 'p' };
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: ME }) }));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => createElement('span', { 'data-avatar': 'true' }) }));
vi.mock('../../components/EventDetail', () => ({ EventDetail: () => null }));
// The carousel as the frame hands it (event-page-shell-render.test.ts's stand-in): the height and the corners it was given.
vi.mock('../../components/PhotoCarousel', () => ({
    PhotoCarousel: (p: { height?: number; borderRadius?: number }) => createElement('div', {
        'data-testid': 'post-carousel', 'data-height': String(p.height), 'data-radius': String(p.borderRadius), 'data-style': JSON.stringify({ height: p.height }),
    }),
}));
vi.mock('../blocklist', () => ({ blockUser: async () => {}, getBlockedUsers: async () => [], BLOCKLIST_UPDATED_EVENT: 'blocklist_updated' }));
vi.mock('../profile-status', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../profile-status')>()),
    getProfileStatus: async () => ({ complete: true, missingName: false, missingAvatar: false }),
}));
const net = vi.hoisted(() => ({ calls: [] as string[], answer: null as null | ((name: string, args: unknown[]) => Promise<unknown> | undefined) }));
vi.mock('../db', async () => (await import('./net-spy-db')).dbStandIn(net.calls, (name, args) => net.answer?.(name, args)));

import { LanguageProvider } from '../../components/LanguageProvider';
import PostDetailScreen from '../../app/post/[id]';
import { SHOWN_ON_GLOBAL_STORE_KEY } from '../storage-keys';
import { layOut } from './yoga-dom-layout';
import { MARKET_CARD_SHELL, chatAboutDrafts } from '@beanpool/core';
import { lightColors, darkColors } from '../../constants/colors';

const NODE = 'https://mullum.example';
const iso = (ms: number) => new Date(ms).toISOString();
const AT = '2026-10-24T10:00:00.000Z';
const ENT = 'farm-co-key';
const listing = (over: Record<string, unknown>) => ({
    id: 'p-1', type: 'offer', status: 'active', title: 'Pottery course', description: 'Six weeks on the wheel', category: 'education',
    author_pubkey: 'damo-key', author_callsign: 'Damo', price_c: 4500, price_type: 'fixed', photos: '[]', repeatable: 1,
    audience_scope: 'public', created_at: iso(Date.now() - 3 * 60 * 60_000), ...over,
});
/** A deal as utils/db.ts getMarketplaceTransactions and getDealsFor answer it (camelCase, the node's shape). */
const deal = (over: Record<string, unknown>) => ({
    id: 'tx-1', postId: 'p-1', status: 'pending', buyerPublicKey: ME.publicKey, buyerCallsign: ME.callsign, sellerPublicKey: 'damo-key',
    sellerCallsign: 'Damo', amount_c: 4500, hours: null, createdAt: AT, ...over,
});

const node = {
    mine: [] as Array<Record<string, unknown>>, kept: [] as Array<Record<string, unknown>>, keeperOf: [] as string[],
    /** Messages unread on this listing, by the one who wrote them; and every chat the page opened (its arguments). */
    unread: {} as Record<string, number>, chats: [] as unknown[][],
    /** The phone's cached balance (getBalance), and the node's own read (refreshBalanceFromServer; undefined: it never answers). */
    cached: null as Record<string, unknown> | null, fresh: undefined as unknown,
};
function answers(post: Record<string, unknown>) {
    // The phone's copy of a row (utils/db.ts applyDelta): a standing deal's current period keeps its phase in the `standing` column.
    const snake = (d: Record<string, any>) => ({ id: d.id, post_id: d.postId, status: d.status, buyer_pubkey: d.buyerPublicKey, buyer_callsign: d.buyerCallsign,
        seller_pubkey: d.sellerPublicKey, seller_callsign: d.sellerCallsign, amount_c: d.amount_c, hours: d.hours, created_at: d.createdAt,
        standing_id: d.standingId ?? null, period_no: d.periodNo ?? null,
        standing: d.standingId && d.standingPhase ? JSON.stringify({
            phase: d.standingPhase, beans_c: d.standingBeans_c ?? null, unit: d.standingUnit ?? null, max: d.standingMaxPeriods ?? null,
            nextDueAt: d.standingNextDueAt ?? null, startsAt: d.standingStartsAt ?? null, shortSince: d.standingShortSince ?? null, stopped: !!d.standingStopped,
        }) : null });
    const database = {
        getFirstAsync: async (sql: string, args: unknown[] = []) => {
            if (!sql.includes('FROM marketplace_transactions')) return null;
            const rows = node.mine.map(snake);
            // The deal a door named, by its id on its listing, whatever its status (the phone's copy keeps finished deals).
            if (sql.includes('WHERE t.id = ?')) return rows.find(d => d.id === args[0] && d.post_id === args[1]) ?? null;
            return rows.find(d => d.post_id === args[0] && d.status === 'pending'
                && (!sql.includes('t.buyer_pubkey=?') || d.buyer_pubkey === args[1] || d.seller_pubkey === args[2])) ?? null;
        },
        getAllAsync: async (sql: string, args: unknown[] = []) => (sql.includes("status='requested'")
            ? node.mine.map(snake).filter(d => d.post_id === args[0] && d.status === 'requested') : []),
    };
    const table: Record<string, unknown> = {
        getPost: post, getDb: database, getMemberRatings: { average: 4.5, count: 3 },
        getBalance: { isBlockedFromTrading: false, keeperOf: node.keeperOf, ...(node.cached ?? {}) }, fetchGroupDetails: { group: { viewerRole: null } },
        getMarketplaceTransactions: node.mine, getDealsFor: node.kept, treasuryComplete: { success: true }, completeMarketplaceTransaction: { success: true },
        treasuryReject: { success: true },
    };
    return (name: string, args: unknown[]) => {
        if (name === 'getUnreadCountForPost') return Promise.resolve(node.unread[String(args[2])] ?? 0);
        if (name === 'createConversationApi') { node.chats.push(args); return Promise.resolve({ id: 'conv-1' }); }
        if (name === 'refreshBalanceFromServer' && node.fresh !== undefined) return Promise.resolve(node.fresh);
        return name in table ? Promise.resolve(table[name]) : undefined;
    };
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    net.calls.length = 0;
    nav.to.length = 0;
    alerts.said.length = 0;
    alerts.buttons = [];
    node.mine = []; node.kept = []; node.keeperOf = []; node.unread = {}; node.chats = []; node.cached = null; node.fresh = undefined;
    chatAboutDrafts.clear();
    events.listeners.clear();
    store.map.clear();
    store.map.set('beanpool_anchor_url', NODE);
    store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: {
        profile: 'local', features: { beans: true, escrow: true, enterprises: true, decisions: true, invites: true, showcase: false }, checkedAt: new Date().toISOString(),
    } }));
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 404 })) as typeof fetch;
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const settle = async (n = 12) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function open(post: Record<string, unknown>, extra: Record<string, string> = {}, lang = 'en') {
    net.answer = answers(post);
    params.now = { id: String(post.id), ...extra };
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: lang }, createElement(PostDetailScreen)) as any); });
    await settle();
}
const row = (id: string) => host.querySelector(`[data-testid="deal-row-${id}"]`) as HTMLElement | null;
const press = async (scope: HTMLElement, text: string) => {
    const el = Array.from(scope.querySelectorAll('button')).find((b) => b.textContent?.includes(text));
    expect(el, text).toBeTruthy();
    await act(async () => { (el as HTMLElement).click(); });
    await settle(4);
};
/** Types into a field as a member does (React reads the input event, not a bare value change). */
const typeInto = async (input: HTMLInputElement, text: string) => {
    expect(input).toBeTruthy();
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setValue.call(input, text); input.dispatchEvent(new Event('input', { bubbles: true })); });
    await settle(2);
};
const buttons = () => Array.from(host.querySelectorAll('button')).map((b) => b.textContent ?? '');

for (const theme of ['light', 'dark'] as const) {
    describe(`a listing by who you are, at 320 dp × 1.3 (${theme})`, () => {
        beforeEach(() => { look.theme = theme; });

        it('the author of a recurring Offer with two deals under way: one row each, the one the alert named first', async () => {
            node.mine = [
                deal({ id: 'tx-a', buyerPublicKey: 'marty-key', buyerCallsign: 'Marty', sellerPublicKey: ME.publicKey, createdAt: '2026-10-26T10:00:00.000Z' }),
                deal({ id: 'tx-b', buyerPublicKey: 'kofi-key', buyerCallsign: 'Kofi', sellerPublicKey: ME.publicKey, amount_c: 3000, createdAt: AT }),
            ];
            await open(listing({ author_pubkey: ME.publicKey, author_callsign: ME.callsign }), { txId: 'tx-b' });
            const list = host.querySelector('[data-testid="deals-under-way"]') as HTMLElement;
            expect(list?.textContent).toContain('Deals under way: 2');
            expect(Array.from(list.querySelectorAll('[data-testid^="deal-row-"]')).map(r => r.getAttribute('data-testid'))).toEqual(['deal-row-tx-b', 'deal-row-tx-a']);
            expect(row('tx-a')?.textContent).toContain('Marty · 45 Beans held · since 26 Oct');
            expect(row('tx-b')?.textContent).toContain('Kofi · 30 Beans held · since 24 Oct');
            expect(row('tx-a')?.textContent).toContain('⏳ Pending Release by Marty');
            expect(host.textContent).not.toContain('✅ Release Beans');
            expect(host.textContent?.match(/Cancel deal/g)).toHaveLength(2);
            expect(host.textContent).not.toContain('🤝 Accept Offer');
        });

        it("a row's Cancel on a deal already over elsewhere: said so, the sync asked for, and that row gone at once", async () => {
            node.mine = [
                deal({ id: 'tx-a', buyerPublicKey: 'marty-key', buyerCallsign: 'Marty', sellerPublicKey: ME.publicKey, createdAt: '2026-10-26T10:00:00.000Z' }),
                deal({ id: 'tx-b', buyerPublicKey: 'kofi-key', buyerCallsign: 'Kofi', sellerPublicKey: ME.publicKey, amount_c: 3000, createdAt: AT }),
            ];
            await open(listing({ author_pubkey: ME.publicKey, author_callsign: ME.callsign }));
            // The node: Marty cancelled tx-a on his side a moment ago.
            const base = net.answer!;
            net.answer = (name, args) => (name === 'cancelMarketplaceTransaction'
                ? Promise.reject(Object.assign(new Error('That deal is no longer open.'), { code: 'transaction_gone' }))
                : base(name, args));
            const asked = sync.asked;
            await press(row('tx-a')!, 'Cancel deal');
            const yes = alerts.buttons.find(b => b.text === 'Cancel deal');
            expect(yes).toBeTruthy();
            await act(async () => { await yes!.onPress?.(); });
            await settle(4);
            expect(net.calls).toContain('db.cancelMarketplaceTransaction');
            expect(alerts.said).toContain('Already Updated');
            expect(alerts.said).not.toContain('Error');
            expect(alerts.said).not.toContain('That deal is no longer open.');
            expect(sync.asked).toBeGreaterThan(asked);
            expect(row('tx-a')).toBeNull();
            expect(row('tx-b')?.textContent).toContain('Kofi · 30 Beans held · since 24 Oct');
        });

        it("the author messages each deal's other side from its row (its unread on it), and reaches all their deals", async () => {
            node.mine = [
                deal({ id: 'tx-a', buyerPublicKey: 'marty-key', buyerCallsign: 'Marty', sellerPublicKey: ME.publicKey, createdAt: '2026-10-26T10:00:00.000Z' }),
                deal({ id: 'tx-b', buyerPublicKey: 'kofi-key', buyerCallsign: 'Kofi', sellerPublicKey: ME.publicKey, amount_c: 3000, createdAt: AT }),
            ];
            node.unread = { 'kofi-key': 2 };
            await open(listing({ author_pubkey: ME.publicKey, author_callsign: ME.callsign }));
            const list = host.querySelector('[data-testid="deals-under-way"]') as HTMLElement;
            const message = (id: string) => Array.from(row(id)!.querySelectorAll('button')).find(b => b.textContent?.startsWith('💬 Message'))?.textContent;
            expect(message('tx-a')).toBe('💬 Message Marty');
            expect(message('tx-b')).toBe('💬 Message Kofi2');
            expect(Array.from(list.querySelectorAll('button')).some(b => b.textContent === 'All your deals ›')).toBe(true);
            await press(row('tx-a')!, '💬 Message Marty');
            expect(node.chats).toEqual([['dm', ['marty-key', ME.publicKey], ME.publicKey, undefined, 'p-1']]);
            expect(nav.to).toContain('/chat/conv-1');
            // The chat opens with this listing above its composer (core chat-about.ts).
            expect(chatAboutDrafts.get('conv-1')).toMatchObject({ postId: 'p-1', title: 'Pottery course', kind: 'offer', price: '45 Beans' });
        });

        it('Message on a listing (the quiet row) opens the chat with the listing as the chip: a Need says Need, and Free', async () => {
            await open(listing({ id: 'p-apples', type: 'need', title: 'Apples needed', price_c: 0, author_pubkey: 'marty-key', author_callsign: 'Marty' }));
            await press(host.querySelector('[data-testid="post-quiet-row"]') as HTMLElement, 'Message Marty');
            expect(node.chats).toEqual([['dm', ['marty-key', ME.publicKey], ME.publicKey, undefined, 'p-apples']]);
            expect(nav.to).toContain('/chat/conv-1');
            expect(chatAboutDrafts.get('conv-1')).toMatchObject({ postId: 'p-apples', title: 'Apples needed', kind: 'need', price: 'Free' });
        });

        it('a lender with a free loan out: the row says no Beans are held, never "0 Beans held"', async () => {
            node.mine = [deal({ id: 'tx-l', amount_c: 0, buyerPublicKey: 'mo-key', buyerCallsign: 'Mo', sellerPublicKey: ME.publicKey, sellerCallsign: ME.callsign })];
            await open(listing({ title: 'Ladder', lendable: 1, repeatable: 0, price_c: 0, status: 'pending', author_pubkey: ME.publicKey, author_callsign: ME.callsign }));
            expect(row('tx-l')?.textContent).toContain('Mo · no Beans held · since 24 Oct');
            expect(host.textContent).not.toContain('0 Beans held');
        });

        it("a keeper of the enterprise on its Need: its deal read for it, Release at the enterprise's door, no Cancel", async () => {
            node.keeperOf = [ENT];
            node.kept = [deal({ id: 'tx-f', postId: 'p-1', buyerPublicKey: ENT, buyerCallsign: 'Farm Co-op', sellerPublicKey: 'mo-key', sellerCallsign: 'Mo', amount_c: 2000 })];
            await open(listing({ type: 'need', title: 'Mend the polytunnel', author_pubkey: ENT, author_callsign: 'Farm Co-op', price_c: 2000 }));
            expect(net.calls).toContain('db.getDealsFor');
            expect(host.textContent).toContain('You act for Farm Co-op here.');
            const r = row('tx-f')!;
            expect(r.textContent).toContain('Mo · 20 Beans held · since 24 Oct');
            expect(r.textContent).not.toContain('Cancel deal');
            // The keeper messages Mo as themselves (the panel this replaced did too).
            expect(r.textContent).toContain('💬 Message Mo');
            await press(r, '✅ Release Beans');
            await press(r, 'Release Beans');
            expect(net.calls).toContain('db.treasuryComplete');
            expect(net.calls).not.toContain('db.completeMarketplaceTransaction');
            // The enterprise's trade is not the keeper's to rate.
            expect(host.textContent).not.toContain('How was your experience');
        });

        it("a Need's author, who pays, releases from their row: then asked to rate the helper, as the web asks", async () => {
            node.mine = [deal({ id: 'tx-h', amount_c: 2000, buyerPublicKey: ME.publicKey, buyerCallsign: ME.callsign, sellerPublicKey: 'helper-key', sellerCallsign: 'Helper' })];
            await open(listing({ type: 'need', title: 'Fix the fence', author_pubkey: ME.publicKey, author_callsign: ME.callsign, price_c: 2000 }));
            const r = row('tx-h')!;
            expect(host.textContent).not.toContain('How was your experience');
            await press(r, '✅ Release Beans');
            await press(r, 'Release Beans');
            expect(net.calls).toContain('db.completeMarketplaceTransaction');
            expect(host.textContent).toContain('How was your experience with Helper?');
        });

        it("a daily Need's author releasing from their row is asked for DAYS, with what changing them does, as the panel asks", async () => {
            node.mine = [deal({ id: 'tx-d', amount_c: 6000, hours: 3, buyerPublicKey: ME.publicKey, buyerCallsign: ME.callsign, sellerPublicKey: 'helper-key', sellerCallsign: 'Helper' })];
            await open(listing({ type: 'need', title: 'Pick the olives', author_pubkey: ME.publicKey, author_callsign: ME.callsign, price_c: 2000, price_type: 'daily' }));
            const r = row('tx-d')!;
            await press(r, '✅ Release Beans');
            expect(r.textContent).toContain('CONFIRM ACTUAL DAYS WORKED');
            expect(r.textContent).toContain('Adjust the final time up or down if the scope changed.');
            expect((r.querySelector('input[aria-label="Actual time worked"]') as HTMLInputElement).value).toBe('3');
        });

        it("a daily Need's author changing 3 days to 5 on their row sees the 100 Beans that will go, not the 60 held, as the web says", async () => {
            node.mine = [deal({ id: 'tx-d', amount_c: 6000, hours: 3, buyerPublicKey: ME.publicKey, buyerCallsign: ME.callsign, sellerPublicKey: 'helper-key', sellerCallsign: 'Helper' })];
            await open(listing({ type: 'need', title: 'Pick the olives', author_pubkey: ME.publicKey, author_callsign: ME.callsign, price_c: 2000, price_type: 'daily' }));
            const r = row('tx-d')!;
            await press(r, '✅ Release Beans');
            const line = () => r.querySelector('[data-testid="release-line-tx-d"]')?.textContent;
            expect(line()).toBe('Releasing 60 Beans to Helper');
            await typeInto(r.querySelector('input[aria-label="Actual time worked"]') as HTMLInputElement, '5');
            expect(line()).toBe('Releasing 100 Beans to Helper');
            // A time that could mean two numbers says why, as the panel says it.
            await typeInto(r.querySelector('input[aria-label="Actual time worked"]') as HTMLInputElement, '1,000');
            expect(line()).toBe('Type the amount without thousands separators, like 1000.5.');
        });

        it("one who took up an hourly Offer releases from the panel: the deal's own total, to the one they pay", async () => {
            node.mine = [deal({ id: 'tx-h', amount_c: 3000, hours: 2 })];
            await open(listing({ title: 'Garden help', repeatable: 0, status: 'pending', accepted_by: ME.publicKey, price_c: 1500, price_type: 'hourly' }));
            await press(host, '✅ Release Beans');
            const line = () => host.querySelector('[data-testid="release-line-panel"]')?.textContent;
            expect(line()).toBe('Releasing 30 Beans to Damo');
            await typeInto(host.querySelector('input[aria-label="Actual time worked"]') as HTMLInputElement, '3');
            expect(line()).toBe('Releasing 45 Beans to Damo');
        });

        it("a keeper denies a request on the enterprise's Need at its door: it leaves the page at once", async () => {
            node.keeperOf = [ENT];
            node.kept = [deal({ id: 'tx-q', status: 'requested', buyerPublicKey: ENT, buyerCallsign: 'Farm Co-op', sellerPublicKey: 'mo-key', sellerCallsign: 'Mo', amount_c: 2000 })];
            await open(listing({ type: 'need', title: 'Mend the polytunnel', author_pubkey: ENT, author_callsign: 'Farm Co-op', price_c: 2000 }));
            expect(host.textContent).toContain('✋ Fulfillment Requests (1)');
            await press(host, 'Deny');
            // The modal's own Decline (its overlay is a button around it, which closes it).
            const decline = Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'Decline');
            expect(decline).toBeTruthy();
            await act(async () => { decline!.click(); });
            await settle(4);
            expect(net.calls).toContain('db.treasuryReject');
            expect(net.calls).not.toContain('db.rejectMarketplaceRequest');
            expect(host.textContent).not.toContain('✋ Fulfillment Requests');
            expect(Array.from(host.querySelectorAll('button')).some(b => b.textContent === 'Approve and hold in trust')).toBe(false);
        });

        it("a keeper's own offer to help on the enterprise's Need: theirs to withdraw, never on the farm's list to approve or deny", async () => {
            node.keeperOf = [ENT];
            const mine = deal({ id: 'tx-mine', status: 'requested', buyerPublicKey: ENT, buyerCallsign: 'Farm Co-op', sellerPublicKey: ME.publicKey, sellerCallsign: ME.callsign, amount_c: 2000 });
            node.mine = [mine];
            node.kept = [mine, deal({ id: 'tx-mo', status: 'requested', buyerPublicKey: ENT, buyerCallsign: 'Farm Co-op', sellerPublicKey: 'mo-key', sellerCallsign: 'Mo', amount_c: 2000 })];
            await open(listing({ type: 'need', title: 'Mend the polytunnel', author_pubkey: ENT, author_callsign: 'Farm Co-op', price_c: 2000 }));
            // Mo's offer is the farm's to answer; the keeper's own is not.
            expect(host.textContent).toContain('✋ Fulfillment Requests (1)');
            expect(Array.from(host.querySelectorAll('button')).filter(b => b.textContent === 'Approve and hold in trust')).toHaveLength(1);
            expect(Array.from(host.querySelectorAll('button')).filter(b => b.textContent === 'Deny')).toHaveLength(1);
            expect(host.textContent).toContain('You offered to help · waiting on Farm Co-op');
            await press(host, 'Withdraw Request');
            expect(net.calls).toContain('db.cancelMarketplaceRequest');
            expect(net.calls).not.toContain('db.treasuryReject');
        });

        // Standing deals (DESIGN-standing-deals-upfront-fable §3): each period is paid at its start and nothing is held, so the
        // payer sees the standing panel (Stop, Message), never a Release, Cancel or Hold back. Month 1 (9 Oct – 9 Nov) paid.
        const standing = (over: Record<string, unknown> = {}) => deal({
            id: 'tx-s', amount_c: 5000, status: 'completed', standingId: 'sd-1', periodNo: 1, standingPhase: 'paid', standingBeans_c: 5000, standingUnit: 'month',
            standingMaxPeriods: null, standingNextDueAt: '2026-11-09T08:00:00.000Z', standingStartsAt: '2026-10-09T08:00:00.000Z',
            standingShortSince: null, standingStopped: false, ...over,
        });
        const storage = { title: 'Vehicle Storage', repeatable: 0, status: 'pending', accepted_by: ME.publicKey, price_c: 5000, price_type: 'monthly' };
        it('one who took up a monthly Offer, running: its panel with Stop and Message, never Release, Cancel or Hold back', async () => {
            node.mine = [standing()];
            await open(listing(storage));
            const panel = host.querySelector('[data-testid="standing-panel-tx-s"]') as HTMLElement;
            expect(panel?.textContent).toContain('the next 50 go on 9 Nov');
            expect(buttons()).toEqual(expect.arrayContaining(['Stop…', 'Message Damo']));
            expect(buttons()).not.toContain('Hold back this month');
            expect(host.textContent).not.toContain('✅ Release Beans');
            expect(host.textContent).not.toContain('Cancel deal');
        });
        // Month 2 (9 Nov – 9 Dec, 30 days) unpaid: its grace is 15 days, to 24 Nov (the same day in every time zone at 08:00 UTC).
        const SHORT = { status: 'completed', standingPhase: 'short', standingShortSince: '2026-11-09T08:00:00.000Z', standingNextDueAt: '2026-11-09T09:00:00.000Z' };
        it("the same payer short of the month now due: the banner with the grace's end, Stop now, and no Release", async () => {
            node.mine = [standing(SHORT)];
            await open(listing(storage));
            expect(host.querySelector('[data-testid="standing-status"]')?.textContent).toBe("⚠️ This month's 50 Beans couldn't be paid · 50 Beans needed by 24 Nov or it ends");
            expect(buttons()).toContain('Stop now');
            expect(host.textContent).not.toContain('✅ Release Beans');
        });

        // Round 2 of #3000 (deciding review on e07a97d3).
        const repeatable = { ...storage, repeatable: 1, status: 'active', accepted_by: null };
        it('finding 5: the payer short on a repeatable monthly Offer (still on the board): the banner, and no Accept under it', async () => {
            node.mine = [standing(SHORT)];
            await open(listing(repeatable));
            expect(host.querySelector('[data-testid="standing-status"]')?.textContent).toBe("⚠️ This month's 50 Beans couldn't be paid · 50 Beans needed by 24 Nov or it ends");
            expect(buttons()).not.toContain('🤝 Accept Offer');
            expect(host.querySelector('[data-testid="post-take-up-area"]')).toBeNull();
        });
        it('finding 3: its payee, opened at the short row from Your deals: the panel and Stop now, never "That deal is done."', async () => {
            node.mine = [standing({ ...SHORT, buyerPublicKey: 'marty-key', buyerCallsign: 'Marty', sellerPublicKey: ME.publicKey, sellerCallsign: ME.callsign })];
            await open(listing({ ...repeatable, author_pubkey: ME.publicKey, author_callsign: ME.callsign }), { txId: 'tx-s' });
            expect(host.querySelector('[data-testid="standing-panel-tx-s"]')?.textContent).toContain("This month isn't paid yet · we'll keep trying until 24 Nov");
            expect(buttons()).toContain('Stop now');
            expect(host.textContent).not.toContain('That deal is done.');
        });
        it('the same link once it has ended says what became of it, as for any deal', async () => {
            node.mine = [standing({ ...SHORT, standingPhase: 'ended', buyerPublicKey: 'marty-key', buyerCallsign: 'Marty', sellerPublicKey: ME.publicKey, sellerCallsign: ME.callsign })];
            await open(listing({ ...repeatable, author_pubkey: ME.publicKey, author_callsign: ME.callsign }), { txId: 'tx-s' });
            expect(host.textContent).toContain('That deal is done.');
        });
        it('finding 1: a FREE monthly Offer: Accept opens the one-off box, never the take-up, and the accept carries no standing deal', async () => {
            await open(listing({ title: 'Vehicle Storage', price_type: 'monthly', price_c: 0 }));
            const asked: unknown[][] = [];
            const base = net.answer!;
            net.answer = (name, args) => {
                if (name === 'acceptMarketplacePost') { asked.push(args); return Promise.resolve({ transaction: { id: 'tx-new', amount_c: 0, status: 'pending' } }); }
                return base(name, args);
            };
            await press(host, '🤝 Accept Offer');
            expect(host.querySelector('[data-testid="standing-take-up"]')).toBeNull();
            expect(host.textContent).not.toContain('Agree and pay 0 Beans');
            expect(host.textContent).toContain('Accept this Offer?');
            await typeInto(host.querySelector('input[aria-label="Trust commitment in months"]') as HTMLInputElement, '2');
            await press(host, 'Confirm');
            expect(asked).toEqual([['p-1', ME.publicKey, 2]]);
        });
        it("finding 1: a FREE weekly Need: its author's Approve is the one-off approval, with no take-up to sign", async () => {
            node.mine = [deal({ id: 'tx-req', status: 'requested', buyerPublicKey: ME.publicKey, buyerCallsign: ME.callsign, sellerPublicKey: 'kofi-key', sellerCallsign: 'Kofi', amount_c: 0 })];
            await open(listing({ type: 'need', title: 'Dog minding', price_type: 'weekly', price_c: 0, author_pubkey: ME.publicKey, author_callsign: ME.callsign }));
            const base = net.answer!;
            net.answer = (name, args) => (name === 'approveMarketplaceRequest' ? Promise.resolve({ success: true }) : base(name, args));
            // Nothing is held on a free request, so its button doesn't say so.
            expect(buttons()).not.toContain('Approve and hold in trust');
            await press(host, 'Approve');
            expect(alerts.said).toContain('This one is free. No Beans move.');
            expect(host.querySelector('[data-testid="standing-take-up"]')).toBeNull();
            expect(net.calls).toContain('db.approveMarketplaceRequest');
        });

        // The take-up's room (#3032 round 2, the deciding review's inline): only the node's own balance read can disable Agree.
        // The phone's cached getBalance reads floor 0 when its copy is missing or stale, so a member with room on the node
        // (10 Beans, usable floor −200) would read 10 and be refused on a guess; unknown room leaves Agree, and the node checks.
        const MONTHLY = { title: 'Vehicle Storage', price_type: 'monthly', price_c: 5000 };
        const agree = () => host.querySelector('[data-testid="standing-agree"]') as HTMLElement;
        const agreeOff = () => JSON.parse(agree().getAttribute('data-style') ?? '{}').opacity === 0.6;
        const takeUp = async () => {
            await open(listing(MONTHLY));
            await press(host, '🤝 Accept Offer');
            expect(host.querySelector('[data-testid="standing-take-up"]'), 'the take-up').not.toBeNull();
        };
        const tapAgree = async () => { await act(async () => { agree().click(); }); await settle(4); };
        it("take-up room: the phone's cached balance alone (10 Beans, floor 0: a missing or stale copy) never disables Agree", async () => {
            node.cached = { balance_c: 1000, floor_c: 0, usableFloor_c: 0 };
            await takeUp();
            expect(host.querySelector('[data-testid="standing-no-room"]')).toBeNull();
            expect(agreeOff()).toBe(false);
            await tapAgree();
            expect(net.calls).toContain('db.signStandingStart');
        });
        it("take-up room: the node's read failed: room unknown, Agree stays", async () => {
            node.cached = { balance_c: 1000, floor_c: 0, usableFloor_c: 0 };
            node.fresh = null;
            await takeUp();
            expect(net.calls).toContain('db.refreshBalanceFromServer');
            expect(host.querySelector('[data-testid="standing-no-room"]')).toBeNull();
            expect(agreeOff()).toBe(false);
        });
        it("take-up room: the node's own read with room (10 Beans, usable floor −200) over a stale cache: Agree stays", async () => {
            node.cached = { balance_c: 1000, floor_c: 0, usableFloor_c: 0 };
            node.fresh = { balance_c: 1000, floor_c: -20000, usableFloor_c: -20000 };
            await takeUp();
            expect(host.querySelector('[data-testid="standing-no-room"]')).toBeNull();
            expect(agreeOff()).toBe(false);
        });
        it("take-up room: the node's own read with no room (10 Beans, usable floor 0): Agree disabled, the plain line under it", async () => {
            node.fresh = { balance_c: 1000, floor_c: 0, usableFloor_c: 0 };
            await takeUp();
            expect(host.querySelector('[data-testid="standing-no-room"]')?.textContent).toBe('You need 50 Beans of room; you have 10');
            expect(agreeOff()).toBe(true);
            await tapAgree();
            expect(net.calls).not.toContain('db.signStandingStart');
        });

        it('a helper on a Need, approved: the Beans held for them, the payer named, Cancel; no Release', async () => {
            node.mine = [deal({ buyerPublicKey: 'kofi-key', buyerCallsign: 'Kofi', sellerPublicKey: ME.publicKey, amount_c: 2000 })];
            await open(listing({ type: 'need', title: 'Stall help', author_pubkey: 'kofi-key', author_callsign: 'Kofi', price_c: 2000 }));
            expect(host.textContent).toContain("You're helping with this · 20 Beans held for you");
            expect(host.textContent).toContain('⏳ Pending Release by Kofi');
            expect(host.textContent).toContain('Cancel deal');
            expect(host.textContent).not.toContain('✅ Release Beans');
        });

        it('a helper on a free Need, approved: no Beans held, never "0 Beans held for you"', async () => {
            node.mine = [deal({ buyerPublicKey: 'kofi-key', buyerCallsign: 'Kofi', sellerPublicKey: ME.publicKey, amount_c: 0 })];
            await open(listing({ type: 'need', title: 'Carry chairs', author_pubkey: 'kofi-key', author_callsign: 'Kofi', price_c: 0 }));
            expect(host.textContent).toContain("You're helping with this · no Beans held");
            expect(host.textContent).not.toContain('0 Beans held');
        });

        it('one who asked to borrow: whom they wait on, and nothing held', async () => {
            node.mine = [deal({ status: 'requested' })];
            await open(listing({ title: 'Ladder', lendable: 1, repeatable: 0 }));
            expect(host.textContent).toContain('You asked to borrow it · nothing is held until Damo says yes');
        });

        it('a stranger reaching a one-off someone else has taken: told so, and shown nothing of their deal', async () => {
            await open(listing({ title: 'Lawn mower', repeatable: 0, status: 'pending', accepted_by: 'kofi-key' }));
            expect(host.querySelector('[data-testid="taken-by-other"]')?.textContent).toBe('Taken up by someone else for now.');
            expect(host.textContent).not.toContain('✅ Release Beans');
            expect(host.textContent).not.toContain('Cancel deal');
        });
    });
}

/**
 * A deal's alert opens its listing with the deal's id (push-notice-check.ts noticeRoute). The pushes for a deal that is over
 * (engine/escrow.ts: ❌ Request Declined, 🚫 Deal Cancelled, 🎉 Deal Completed!, ⚖️ Dispute Resolved as a refund or
 * a release) land on the listing as it stands for the member now, with what they may do on it, and one line on what
 * became of that deal; never a page with the deal over and no way to take the listing up again (review on #2588).
 */
describe("a finished deal's alert lands on the listing as it is now (review on #2588)", () => {
    beforeEach(() => { look.theme = 'light'; });
    const over = () => host.querySelector('[data-testid="pinned-deal-over"]')?.textContent ?? null;
    const kinds = [
        {
            push: '❌ Request Declined: a helper whose offer Kofi declined',
            post: { type: 'need', title: 'Stall help', author_pubkey: 'kofi-key', author_callsign: 'Kofi', price_c: 2000, repeatable: 0 },
            tx: { id: 'tx-r', status: 'rejected', buyerPublicKey: 'kofi-key', buyerCallsign: 'Kofi', sellerPublicKey: ME.publicKey, sellerCallsign: ME.callsign, amount_c: 2000 },
            takeUp: '✋ I can do this', said: 'That request was declined.',
        },
        {
            push: '🚫 Deal Cancelled: a taker whose one-off Offer deal was cancelled',
            post: { title: 'Lawn mower', repeatable: 0 },
            tx: { id: 'tx-c', status: 'cancelled' },
            takeUp: '🤝 Accept Offer', said: 'That deal was cancelled.',
        },
        {
            push: '🎉 Deal Completed!: a taker of a recurring Offer, released',
            post: { title: 'Pottery course', repeatable: 1 },
            tx: { id: 'tx-d', status: 'completed', completedAt: '2026-10-27T10:00:00.000Z' },
            takeUp: '🤝 Accept Offer', said: 'That deal is done.',
        },
        {
            push: '⚖️ Dispute Resolved, refunded: a borrower on a lendable Offer',
            post: { title: 'Ladder', lendable: 1, repeatable: 0, price_c: 500 },
            tx: { id: 'tx-x', status: 'cancelled', amount_c: 500 },
            takeUp: '📦 Ask to borrow', said: 'That deal was cancelled.',
        },
        {
            push: '⚖️ Dispute Resolved, released: a helper on a repeatable Need',
            post: { type: 'need', title: 'Weekly weeding', author_pubkey: 'kofi-key', author_callsign: 'Kofi', price_c: 2000, repeatable: 1 },
            tx: { id: 'tx-y', status: 'completed', buyerPublicKey: 'kofi-key', buyerCallsign: 'Kofi', sellerPublicKey: ME.publicKey, sellerCallsign: ME.callsign, amount_c: 2000, completedAt: '2026-10-27T10:00:00.000Z' },
            takeUp: '✋ I can do this', said: 'That deal is done.',
        },
    ];
    for (const k of kinds) {
        it(`${k.push}: the take-up button, as from the feed, and what became of the deal`, async () => {
            node.mine = [deal(k.tx)];
            // From the feed: the listing as it stands.
            await open(listing(k.post));
            const fromFeed = buttons();
            expect(fromFeed.some((b) => b.includes(k.takeUp))).toBe(true);
            expect(over()).toBeNull();
            act(() => root.unmount());
            root = createRoot(host);
            // From the alert, which names the deal: the same buttons, and one line on that deal.
            await open(listing(k.post), { txId: k.tx.id });
            expect(buttons().some((b) => b.includes(k.takeUp))).toBe(true);
            expect(buttons()).toEqual(fromFeed);
            expect(over()).toBe(k.said);
            expect(host.textContent).not.toContain('✅ Release Beans');
            expect(host.textContent).not.toContain('Cancel deal');
        });
    }

    // The line says what became of the deal the alert named, above a listing the member may take up again. Once they have (a deal
    // of their own held or asked for on it), the box of that deal is the page and the old line goes (review on #2588).
    it("a deal's alert for one that is over, the listing since taken up again: the new deal's box, and no line on the old one", async () => {
        node.mine = [
            deal({ id: 'tx-c', status: 'cancelled', createdAt: '2026-10-20T10:00:00.000Z' }),
            deal({ id: 'tx-n', status: 'pending', createdAt: '2026-10-27T10:00:00.000Z' }),
        ];
        await open(listing({ title: 'Lawn mower', repeatable: 0, status: 'pending', accepted_by: ME.publicKey }), { txId: 'tx-c' });
        expect(host.textContent).toContain('Cancel deal');
        expect(buttons().some((b) => b.includes('🤝 Accept Offer'))).toBe(false);
        expect(over()).toBeNull();
    });

    it("a deal's alert for one that is over, the member since asked to borrow it again: whom they wait on, Withdraw, and no line on the old deal", async () => {
        node.mine = [
            deal({ id: 'tx-c', status: 'cancelled', createdAt: '2026-10-20T10:00:00.000Z' }),
            deal({ id: 'tx-q', status: 'requested', createdAt: '2026-10-27T10:00:00.000Z' }),
        ];
        await open(listing({ title: 'Ladder', lendable: 1, repeatable: 0 }), { txId: 'tx-c' });
        expect(host.textContent).toContain('You asked to borrow it · nothing is held until Damo says yes');
        expect(buttons().some((b) => b.includes('Withdraw Request'))).toBe(true);
        expect(over()).toBeNull();
    });

    it('the line is there while the listing waits to be taken up, and goes the moment the member takes it up again', async () => {
        node.mine = [deal({ id: 'tx-c', status: 'cancelled', createdAt: '2026-10-20T10:00:00.000Z' })];
        await open(listing({ title: 'Lawn mower', repeatable: 1 }), { txId: 'tx-c' });
        expect(over()).toBe('That deal was cancelled.');
        expect(buttons().some((b) => b.includes('🤝 Accept Offer'))).toBe(true);
        // Taken up again: the phone's deals now hold the new one, and the app says so (afterDealStep, the sync).
        node.mine.push(deal({ id: 'tx-n', status: 'pending', createdAt: '2026-10-27T10:00:00.000Z' }));
        await act(async () => { for (const fn of events.listeners.get('sync_data_updated') ?? []) fn(); });
        await settle();
        expect(over()).toBeNull();
        expect(buttons().some((b) => b.includes('🤝 Accept Offer'))).toBe(false);
    });

    it("a stranger to the deal a link names (a deal that is not theirs): no line on it, and nothing of it", async () => {
        await open(listing({ title: 'Lawn mower', repeatable: 1 }), { txId: 'tx-someone-elses' });
        expect(buttons().some((b) => b.includes('🤝 Accept Offer'))).toBe(true);
        expect(over()).toBeNull();
    });

    it("a deal's alert while it is open still lands on it: an approved helper sees the Beans held for them, no take-up", async () => {
        node.mine = [deal({ id: 'tx-a', buyerPublicKey: 'kofi-key', buyerCallsign: 'Kofi', sellerPublicKey: ME.publicKey, amount_c: 2000 })];
        await open(listing({ type: 'need', title: 'Stall help', author_pubkey: 'kofi-key', author_callsign: 'Kofi', price_c: 2000, status: 'pending', accepted_by: ME.publicKey }), { txId: 'tx-a' });
        expect(host.textContent).toContain("You're helping with this · 20 Beans held for you");
        expect(host.textContent).toContain('Cancel deal');
        expect(buttons().some((b) => b.includes('✋ I can do this'))).toBe(false);
        expect(over()).toBeNull();
    });

    it('one who asked to borrow, opened on their request by its id (Your deals, Home): whom they wait on, and Withdraw', async () => {
        node.mine = [deal({ id: 'tx-q', status: 'requested' })];
        await open(listing({ title: 'Ladder', lendable: 1, repeatable: 0 }), { txId: 'tx-q' });
        expect(host.textContent).toContain('You asked to borrow it · nothing is held until Damo says yes');
        expect(buttons().some((b) => b.includes('Withdraw Request'))).toBe(true);
        expect(over()).toBeNull();
    });

    it("a recurring Offer's author opened on one finished deal by its alert: the other deal's row and Edit, and that one's line", async () => {
        node.mine = [
            deal({ id: 'tx-done', status: 'completed', buyerPublicKey: 'marty-key', buyerCallsign: 'Marty', sellerPublicKey: ME.publicKey, completedAt: '2026-10-27T10:00:00.000Z' }),
            deal({ id: 'tx-b', buyerPublicKey: 'kofi-key', buyerCallsign: 'Kofi', sellerPublicKey: ME.publicKey, amount_c: 3000, createdAt: AT }),
        ];
        await open(listing({ author_pubkey: ME.publicKey, author_callsign: ME.callsign }), { txId: 'tx-done' });
        expect(over()).toBe('That deal is done.');
        expect(row('tx-b')?.textContent).toContain('Kofi · 30 Beans held · since 24 Oct');
        expect(row('tx-done')).toBeNull();
        // Its own completed badge is for a one-off that is over, not for one deal of a recurring listing still under way.
        expect(host.textContent).not.toContain('✅ Deal Completed');
    });
});

/**
 * A member's copy of a listing on the global community, on the page itself (slice G1′): `eventCopyOf`'s return in post/[id].tsx,
 * and which listings are offered the tick. The components have their tests (show-on-global-render); this is the wiring.
 */
describe("a member's copy on the global community, on the listing's page (slice G1′)", () => {
    const LINE = "20 Beans in Mullumbimby · You can't buy or take this until Mullumbimby welcomes you.";
    const fromHome = JSON.stringify({ host: 'mullum.example', postId: 'home-1', name: 'Mullumbimby', url: 'https://mullum.example', door: 'ask', price: '2000 fixed' });
    const copy = (over: Record<string, unknown> = {}) => listing({ price_c: 0, repeatable: 0, author_pubkey: 'hidden', author_callsign: 'another member', shown_from: fromHome, ...over });
    const onGlobal = () => store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'global', features: { beans: false, escrow: false }, checkedAt: new Date().toISOString() } }));
    const offered = () => host.querySelector('[data-testid="show-on-global-host"]') !== null;
    const mine = (over: Record<string, unknown> = {}) => listing({ author_pubkey: ME.publicKey, author_callsign: ME.callsign, repeatable: 0, lat: -28.68731, lng: 153.52219, ...over });

    it('a member reads its own screen: the line and the door, nothing of a deal or a person', async () => {
        onGlobal();
        await open(copy());
        expect(host.querySelector('[data-testid="listing-copy"]')).not.toBeNull();
        expect(host.textContent).toContain(LINE);
        expect(host.textContent).toContain('Ask to join Mullumbimby');
        expect(host.querySelector('[data-testid="listing-copy-report"]')).not.toBeNull();
        for (const never of ['🤝 Accept Offer', 'Message', 'another member', 'hidden']) expect(host.textContent).not.toContain(never);
    });

    it('with Beans on too, where the page would draw a price and Accept: the same screen, and no 0', async () => {
        await open(copy());
        expect(host.querySelector('[data-testid="listing-copy"]')).not.toBeNull();
        expect(host.textContent).not.toContain('🤝 Accept Offer');
        expect(host.textContent).not.toMatch(/\b0 Beans\b/);
    });

    it('its author is told it is theirs, with Stop showing, and no door to their own community', async () => {
        onGlobal();
        await open(copy({ author_pubkey: ME.publicKey, author_callsign: ME.callsign }));
        expect(host.querySelector('[data-testid="listing-copy-own"]')).not.toBeNull();
        expect(host.querySelector('[data-testid="listing-copy-remove"]')).not.toBeNull();
        expect(host.textContent).not.toContain('Ask to join Mullumbimby');
        await press(host, 'Stop showing');
        expect(net.calls).toContain('db.deletePost');
    });

    it('the offer: on the member\'s own public listing with a place, on a local community', async () => {
        await open(mine());
        await settle();
        expect(offered()).toBe(true);
    });

    for (const [why, row, prep] of [
        ['group-only', () => mine({ audience_scope: 'group' }), () => {}],
        ['for one person', () => mine({ audience_scope: 'direct' }), () => {}],
        ['with no place', () => mine({ lat: null, lng: null }), () => {}],
        ['someone else\'s', () => listing({ repeatable: 0, lat: -28.68731, lng: 153.52219 }), () => {}],
        ['an enterprise\'s, to its keeper', () => listing({ repeatable: 0, author_pubkey: ENT, author_callsign: 'Farm Co', lat: -28.68731, lng: 153.52219 }), () => { node.keeperOf = [ENT]; }],
        ['from a linked community', () => mine({ origin_node: 'https://other.example' }), () => {}],
        ['already finished', () => mine({ status: 'completed' }), () => {}],
        ['paused', () => mine({ status: 'paused' }), () => {}],
        ['in a deal', () => mine({ status: 'pending' }), () => {}],
        ['on the global community itself', () => mine(), onGlobal],
    ] as const) {
        it(`no offer on a listing ${why}`, async () => {
            prep();
            await open(row());
            await settle();
            expect(host.textContent).toContain('Pottery course');
            expect(offered()).toBe(false);
        });
    }

    it('a paused listing with a copy resting keeps its row: Stop showing is still theirs', async () => {
        const row = mine({ status: 'paused' });
        store.map.set(SHOWN_ON_GLOBAL_STORE_KEY, JSON.stringify([{
            publicKey: ME.publicKey, home: NODE, homeId: row.id, copyId: 'copy-1', sent: '', sentAt: 0, photo: '', skips: [], resting: true,
        }]));
        await open(row);
        await settle();
        expect(offered()).toBe(true);
        expect(host.textContent).toContain('Stop showing');
        expect(host.textContent).not.toContain('Shown on the global community');
    });
});

// The person on an item's own screen is where their profile opens (Marty, 4 Nov 2026: "Once they are in the item and then they
// click on the person that is a good time to go to the profile"). The small cards that lead here open the listing and never its
// owner (cards-open-item-render.test.ts, map-preview-opens-render.test.ts).
describe("the listing's own page: the person on it opens their profile", () => {
    beforeEach(() => { look.theme = 'light'; });

    // A request opened before the person's card arrives: the row says plain words, and their profile is given no name.
    it('a request from someone this phone holds no name for: the row says plain words, and the profile is given none of them', async () => {
        node.mine = [deal({ status: 'requested', buyerPublicKey: 'kofi-key', buyerCallsign: null, sellerPublicKey: ME.publicKey, sellerCallsign: ME.callsign })];
        await open(listing({ author_pubkey: ME.publicKey, author_callsign: ME.callsign, repeatable: 0 }));
        await press(host, '🤝 A member or an enterprise');
        expect(nav.to).toContainEqual({ pathname: '/public-profile', params: { publicKey: 'kofi-key', callsign: '' } });
    });

    it('"Posted by" is a button, and a tap on it opens the poster\'s profile', async () => {
        await open(listing({ repeatable: 0 }));
        await press(host, 'POSTED BY');
        expect(nav.to).toContainEqual({ pathname: '/public-profile', params: { publicKey: 'damo-key', callsign: 'Damo' } });
    });
});

// Slice C1 (DESIGN-card-style-box-fable.md §2 row "Compact row, poll"): the Market's compact row opens /post/{id}, so a poll has
// a page. It is the poll's own card under Back, as the web's poll page is its card: the answers are here (never on the row), and
// its author's name opens their profile, from inside the item (Marty, 4 Nov).
describe('a poll has a page: its card under Back, the answers on it, its author opening their profile', () => {
    beforeEach(() => { look.theme = 'light'; });
    const POLL = {
        id: 'poll-1', type: 'poll', status: 'active', title: 'Where should the new tool shed go?', description: 'The working bee is on the 12th',
        author_pubkey: 'dee-key', author_callsign: 'Dee', created_at: iso(Date.now() - 60_000), poll_closes_at: iso(Date.now() + 3 * 86_400_000),
        poll_options: JSON.stringify([{ id: 'o1', text: 'North of the hall', votes: 2 }, { id: 'o2', text: 'Behind the south barn', votes: 1 }]),
        poll_open_vote: 0, photos: '[]',
    };

    it('the page is the poll card: its question, its answers to choose from, no price and no Offer or Need heading', async () => {
        await open(POLL);
        expect(host.querySelector('[data-testid="poll-page"]'), 'the poll page').not.toBeNull();
        expect(host.querySelector('[data-testid="poll-card"]'), 'the poll card on it').not.toBeNull();
        expect(host.textContent).toContain('Where should the new tool shed go?');
        expect(buttons().some(b => b.includes('North of the hall')), buttons().join(' | ')).toBe(true);
        expect(buttons().some(b => b.includes('Behind the south barn'))).toBe(true);
        expect(host.textContent).not.toContain('OFFER');
        expect(host.textContent).not.toContain('NEED');
    });

    it("the author's name opens their profile", async () => {
        await open(POLL);
        await press(host, 'Dee');
        expect(nav.to).toContainEqual({ pathname: '/public-profile', params: { publicKey: 'dee-key', callsign: 'Dee' } });
    });
});

/**
 * Slice DP3 (DESIGN-detail-pages-fable.md §3; DESIGN-detail-pages-frame-fable.md §1.7, §2 and §3; Marty, 6 Nov 2026, on the
 * item page beside the new event page: "Yes let's make them consistent"): app/post/[id].tsx in the event page's order, laid out
 * with Yoga (yoga-dom-layout.ts) at the floor: 320 dp wide, 569 tall, the text at 1.3×, the status bar's 24 in, light and dark.
 * The chips, the title, the terms box, the take-up, the 4:3 photo, the quiet row (Message, Share), the description, POSTED BY,
 * Report; nothing wider than the screen; the share button inside the page's 16 dp column (it ran edge to edge).
 *
 * The fixtures are Marty's apples (a Need on the global community: Beans off, so the terms box says IN RETURN with the long
 * note and the local community's line) and an Offer with Beans (45 B, a price and no note), each with a photo and without.
 */
describe('DP3: the listing page in the event page\'s order, at 320 × 569 and 1.3× text', () => {
    const DAY = 86_400_000;
    const PHOTO = JSON.stringify(['https://mullum.example/uploads/apples.webp']);
    const APPLES = (over: Record<string, unknown> = {}) => listing({
        id: 'p-apples', type: 'need', title: 'Apples needed', description: 'Looking for fresh apples', category: 'food',
        author_pubkey: 'marty-key', author_callsign: 'Marty', price_c: 0, repeatable: 1, photos: PHOTO, created_at: iso(Date.now() - 3 * DAY), ...over,
    });
    const POTTERY = (over: Record<string, unknown> = {}) => listing({ photos: PHOTO, ...over });
    /** The global community as Marty's shot has it: Beans off and shown as the local community's (showcase), deals on. */
    const onGlobalBeansOff = () => store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: {
        profile: 'global', features: { beans: false, escrow: true, showcase: true, invites: true, decisions: false }, checkedAt: new Date().toISOString(),
    } }));
    const byId = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
    const spanWith = (text: string) => Array.from(host.querySelectorAll('span')).find((s) => s.textContent === text) as HTMLElement | undefined;
    const styleOf = (el: Element | null | undefined): Record<string, any> => JSON.parse(el?.getAttribute('data-style') || '{}');
    const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    /** Yoga's layout of the whole screen, and an element's box in screen coordinates. */
    const screen = () => {
        const layout = layOut(host.firstElementChild!, { width: 320, height: 569 }, { fontScale: 1.3 });
        return (el: Element) => {
            const b = layout.box(el);
            let left = b.left; let top = b.top;
            for (let p = el.parentElement; p && p !== host; p = p.parentElement) {
                const pb = layout.box(p);
                left += pb.left; top += pb.top;
            }
            return { left, top, width: b.width, height: b.height };
        };
    };
    const takeUp = (abs: ReturnType<typeof screen>) => { const b = abs(byId('post-take-up')!); return { top: b.top, bottom: b.top + b.height }; };

    for (const [theme, colors] of [['light', lightColors], ['dark', darkColors]] as const) {
        it(`Marty's apples (${theme}): the chips, the title, IN RETURN, I can do this, the photo, Message and Share, then POSTED BY`, async () => {
            look.theme = theme;
            onGlobalBeansOff();
            await open(APPLES());
            // The chip row: the list card's chips, each its own node, the time at the right.
            const row = byId('post-chip-row')!;
            expect(Array.from(row.querySelectorAll(':scope > div > div')).map((c) => c.textContent)).toEqual(['NEED', '🥕 Food', '↻ RECURRING']);
            expect(styleOf(byId('post-type-chip'))).toMatchObject({ backgroundColor: colors.market.need.bg, borderRadius: 6 });
            expect(row.textContent).toContain('3d ago');
            expect(host.textContent).not.toContain('● NEED');
            // The title 22/800; the terms box on the page box, left-aligned, IN RETURN and the long note.
            expect(styleOf(byId('post-title'))).toMatchObject({ fontSize: 22, fontWeight: '800', color: colors.text.heading });
            const terms = byId('no-beans-terms')!;
            expect(styleOf(terms)).toMatchObject({ borderRadius: MARKET_CARD_SHELL.radius, padding: MARKET_CARD_SHELL.textPadding, backgroundColor: colors.surface.card, borderColor: colors.border.default });
            expect(styleOf(terms).alignItems).toBeUndefined();
            expect(styleOf(spanWith('IN RETURN'))).toMatchObject({ fontSize: 10, fontWeight: '800', letterSpacing: 1.5, color: colors.text.muted });
            expect(styleOf(byId('no-beans-terms-note')).textAlign).toBeUndefined();
            expect(byId('no-beans-terms-note')!.textContent).toContain('No Beans here yet. In a local community');

            // The order: chips → title → the terms box → the take-up → the photo → Message, Share → description → POSTED BY → Report.
            const take = byId('post-take-up')!;
            expect(take.textContent).toBe('✋ I can do this');
            const message = byId('post-message')!;
            const share = host.querySelector('[data-testid="share-open-button"]')!;
            const posted = spanWith('POSTED BY')!;
            const report = host.querySelector('[aria-label="Report Post"]')!;
            for (const [a, b, what] of [
                [row, byId('post-title')!, 'the chips, then the title'], [byId('post-title')!, terms, 'the title, then the terms'],
                [terms, take, 'the terms, then the take-up'], [take, byId('post-photo-frame')!, 'the take-up, then the photo'],
                [byId('post-photo-frame')!, message, 'the photo, then Message'], [message, share, 'Message, then Share'],
                [share, byId('post-description')!, 'Share, then the description'], [take, posted, 'the take-up before POSTED BY'],
                [byId('post-description')!, posted, 'the description, then POSTED BY'], [posted, report, 'POSTED BY, then Report'],
            ] as const) expect(before(a, b), what).toBe(true);
            expect(message.textContent).toBe('💬 Message Marty');

            const abs = screen();
            // The column pads 16: the share button sits inside it, never at the screen's edge.
            expect(abs(byId('share-post')!).left).toBeCloseTo(16, 1);
            expect(abs(byId('post-column')!).width).toBe(320);
            // The quiet row in the neutral outline, 48 tall at least, inside the column.
            for (const b of [message, share]) {
                expect(styleOf(b)).toMatchObject({ borderColor: colors.border.strong, backgroundColor: colors.surface.card, minHeight: 48, borderRadius: 12 });
                expect(abs(b).height).toBeGreaterThanOrEqual(48);
                expect(abs(b).left).toBeGreaterThanOrEqual(15.5);
                expect(abs(b).left + abs(b).width).toBeLessThanOrEqual(304.5);
            }
            // The take-up: the filled page button, the Need's orange, the column's width.
            expect(styleOf(take)).toMatchObject({ backgroundColor: colors.action.fab, minHeight: 48, borderRadius: 12 });
            expect(abs(take).width).toBeCloseTo(288, 0);
            // The photo: 4:3 of the 288 dp column, under the column's corners, handed its height.
            const frame = byId('post-photo-frame')!;
            expect(abs(frame).width).toBeCloseTo(288, 0);
            expect(abs(frame).height).toBeCloseTo(216, 0);
            expect(styleOf(frame)).toMatchObject({ borderRadius: MARKET_CARD_SHELL.radius, overflow: 'hidden' });
            expect(byId('post-carousel')!.getAttribute('data-height')).toBe('216');
            // POSTED BY in the column, the page box, no margin of its own a side.
            const postedBox = posted.parentElement!;
            expect(abs(postedBox).left).toBeCloseTo(16, 1);
            expect(abs(postedBox).width).toBeCloseTo(288, 0);
            expect(styleOf(postedBox)).toMatchObject({ borderRadius: MARKET_CARD_SHELL.radius, marginBottom: 16 });
            expect(styleOf(postedBox).marginHorizontal).toBeUndefined();
            // Nothing is wider than the screen.
            for (const el of Array.from(host.querySelectorAll('[data-style]'))) {
                if (el.closest('[data-modal]') || el.parentElement?.closest('span')) continue;
                const b = abs(el);
                if (b.width === 0 && b.height === 0) continue;
                expect(b.left + b.width, `${el.tagName} "${(el.textContent ?? '').slice(0, 40)}" ends at ${Math.round(b.left + b.width)}`).toBeLessThanOrEqual(320.5);
            }
            // The note clamps to three lines with "More" (the frame's first fallback); More shows it whole and goes.
            expect(byId('no-beans-terms-note')!.getAttribute('data-lines')).toBe('3');
            const more = byId('no-beans-terms-more')!;
            expect(more.textContent).toBe('More');
            expect(abs(more).height).toBeGreaterThanOrEqual(48);
            expect(styleOf(more.querySelector('span')).color).toBe(colors.text.link);
            await act(async () => { more.click(); });
            await settle(2);
            expect(byId('no-beans-terms-note')!.getAttribute('data-lines')).toBeNull();
            expect(byId('no-beans-terms-more')).toBeNull();
        });
    }

    it('an Offer with Beans: the price box left-aligned (45, its unit), Accept Offer on the brand fill, under it the photo', async () => {
        await open(POTTERY({ price_type: 'hourly', price_c: 3000 }));
        const terms = byId('price-terms')!;
        expect(terms.textContent).toContain('ASKING PRICE');
        expect(terms.textContent).toContain('30 Beans an hour');
        expect(byId('no-beans-terms')).toBeNull();
        const take = byId('post-take-up')!;
        expect(take.textContent).toBe('🤝 Accept Offer');
        expect(styleOf(take).backgroundColor).toBe(lightColors.brand.fill);
        expect(before(terms, take) && before(take, byId('post-photo-frame')!)).toBe(true);
        expect(before(take, spanWith('POSTED BY')!)).toBe(true);
    });

    /**
     * The stop (DESIGN-detail-pages-frame-fable.md §2): at 320 × 569 with the text at 1.3× (the status bar's 24 in), with a photo
     * and without, the take-up's top at or above 500 dp and its bottom on the 569 dp screen. The photo is under the take-up, so the
     * take-up does not move with the picture. Measured here, Yoga, from the screen's top:
     *
     *                                                   the take-up's top · its bottom
     *   Marty's apples (a Need, Beans off), as built      557.6   · 605.6   the note at eight lines: over the stop
     *   the same, the note clamped to three, "More"       488.6   · 536.6   the frame's first fallback (§1.7)
     *   an Offer with Beans (45 B, fixed)                315.65  · 363.65  a price and no note
     *
     * Each the same with a photo and without. The fixed top is the event page's: the status bar 24, the header 65, the column's 16.
     */
    const STOP = 500;
    const SCREEN = 569;
    const measured = async (row: Record<string, unknown>, prep: () => void) => {
        act(() => root.unmount());
        root = createRoot(host);
        prep();
        await open(row);
        return takeUp(screen());
    };
    const onLocalBeansOn = () => store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: {
        profile: 'local', features: { beans: true, escrow: true, enterprises: true, decisions: true, invites: true, showcase: false }, checkedAt: new Date().toISOString(),
    } }));
    for (const [name, row, prep, top] of [
        ["Marty's apples with a photo", APPLES(), onGlobalBeansOff, 488.6],
        ["Marty's apples without a photo", APPLES({ photos: '[]' }), onGlobalBeansOff, 488.6],
        ['an Offer with Beans with a photo', POTTERY(), onLocalBeansOn, 315.65],
        ['an Offer with Beans without a photo', POTTERY({ photos: '[]' }), onLocalBeansOn, 315.65],
    ] as const) {
        it(`${name}: the take-up's top at ${top} dp (≤ ${STOP}) and its bottom at ${top + 48} (≤ ${SCREEN})`, async () => {
            const t = await measured(row, prep);
            expect(t.top, `the take-up's top at ${t.top}`).toBeLessThanOrEqual(STOP);
            expect(t.bottom, `its bottom at ${t.bottom}`).toBeLessThanOrEqual(SCREEN);
            expect(t.top).toBeCloseTo(top, 1);
            expect(t.bottom).toBeCloseTo(top + 48, 1);
        });
    }
});

// A page of Local knowledge opens through this route too (PostRoute). A take-down pushes `post_removed`, which takes the page out of
// the phone's copy and lands as `sync_data_updated`; an open page must then leave the screen (review of #3070, finding 2).
describe('a page of Local knowledge open on the post route leaves when the copy no longer holds it', () => {
    const PAGE = {
        id: 'k-1', type: 'knowledge', title: 'Where the tip is', description: 'Off the Main Road, open every day.', category: 'local-services',
        status: 'active', active: 1, authorPublicKey: 'bea-key', authorCallsign: 'Bea', createdAt: AT, updatedAt: AT,
        knowledge: { sources: [], place: null, lang: 'en', checkedAt: AT, outdatedAt: null, outdatedNote: null, helped: 0, gathered: false },
    };
    const page = { copy: new Map<string, unknown>(), node: null as unknown[] | null, asked: [] as string[] };
    async function openPage(extra: Record<string, string>) {
        page.copy = new Map([[PAGE.id, PAGE]]);
        page.asked = [];
        const base = answers(listing({}));
        net.answer = (name, args) => {
            if (name === 'getKnowledgePost') return Promise.resolve(page.copy.get(String(args[0])) ?? null);
            if (name === 'signedGet') {
                page.asked.push(String(args[0]));
                return page.node === null ? Promise.reject(new TypeError('offline')) : Promise.resolve({ ok: true, json: async () => page.node });
            }
            return base(name, args);
        };
        params.now = { id: PAGE.id, ...extra };
        await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'en' }, createElement(PostDetailScreen)) as any); });
        await settle();
    }
    const takenDown = async () => {
        page.copy.delete(PAGE.id);
        await act(async () => { for (const fn of events.listeners.get('sync_data_updated') ?? []) fn(); });
        await settle();
    };
    const missing = () => host.querySelector('[data-testid="knowledge-missing"]');

    const ways: Array<[string, Record<string, string>, unknown[] | null]> = [
        ['opened from a Learn row (kind=knowledge), the node answering without it', { kind: 'knowledge' }, []],
        ['opened from a Learn row (kind=knowledge), the node out of reach', { kind: 'knowledge' }, null],
        ['opened from a pasted link (no kind)', {}, []],
    ];
    for (const [how, extra, node] of ways) {
        it(`${how}: the page turns into "This page isn't in Learn any more", never the listing screen`, async () => {
            page.node = node;
            await openPage(extra);
            expect(host.textContent).toContain('Where the tip is');
            expect(missing()).toBeNull();
            await takenDown();
            expect(missing()).toBeTruthy();
            expect(host.textContent).toContain('This page isn’t in Learn any more.');
            expect(host.textContent).not.toContain('Where the tip is');
            expect(host.textContent).not.toContain('Pottery course');
        });
    }

    it('a page the copy still holds stays open when a sync lands, and the node is asked nothing', async () => {
        page.node = [];
        await openPage({ kind: 'knowledge' });
        await act(async () => { for (const fn of events.listeners.get('sync_data_updated') ?? []) fn(); });
        await settle();
        expect(host.textContent).toContain('Where the tip is');
        expect(missing()).toBeNull();
        expect(page.asked).toEqual([]);
    });
});

// The deciding review of #3512, findings 2 and 3: a free Offer said its Beans were held once the hours box was emptied, and a
// helper was told the price of one hour as what they'd get while the deal was loading. One table over the price, the quantity
// box and the read of the deal (core heldFigure, takeUpFigure, offerStepWords); the web's twin is MarketplacePage.price-units.test.tsx.
describe('what is held, and how much: never said where nothing is, never a figure the deal does not hold', () => {
    const FREE = 'This one is free. No Beans move.';
    const PRICES = [
        { how: 'free, by the hour', price_c: 0, price_type: 'hourly', deal_c: 0, whole: true },
        { how: 'a fixed price', price_c: 4000, price_type: 'fixed', deal_c: 4000, whole: true },
        { how: 'by the hour', price_c: 4000, price_type: 'hourly', deal_c: 12000, whole: false },
        { how: 'by the kilo', price_c: 4000, price_type: 'per_kg', deal_c: 12000, whole: false },
    ];
    const text = (id: string) => host.querySelector(`[data-testid="${id}"]`)?.textContent ?? null;
    const paid = (n: string, net: string) => `You pay ${n} Beans. They are held in trust until you say the job is done. Then Damo gets ${net} Beans. The 1.5% market fee goes to the Commons.`;

    for (const type of ['offer', 'need'] as const) {
        it(`${type}: a price and a quantity that come to under 0.01 Beans is not called free`, async () => {
            await open(listing({ type, price_c: 1, price_type: 'hourly' }));
            await press(host, type === 'offer' ? '🤝 Accept Offer' : '✋ I can do this');
            await typeInto(host.querySelector('input') as HTMLInputElement, '0.5');
            expect(host.textContent).not.toMatch(/This one is free|for free/);
            expect(text('accept-hold-line')).toBeNull();
            expect(text('need-answer-line')).toBeNull();
        });
    }

    for (const { how, price_c, price_type, whole } of PRICES) {
        it(`taking an Offer up, ${how}: the quantity unread, emptied and typed`, async () => {
            await open(listing({ price_c, price_type }));
            await press(host, '🤝 Accept Offer');
            const box = host.querySelector('input') as HTMLInputElement | null;
            expect(!!box).toBe(price_type !== 'fixed');
            for (const typed of box ? ['abc', '', '0', '3'] : [null]) {
                if (box && typed !== null) await typeInto(box, typed);
                const line = !price_c ? FREE : whole ? paid('40', '39.40') : typed === '3' ? paid('120', '118.20') : 'The Beans are held in trust when you confirm.';
                expect(text('accept-hold-line'), `"${typed}"`).toBe(line);
                expect(text('accept-hold-title'), `"${typed}"`).toBe(price_c ? '🤝 Held in trust' : null);
                if (!price_c) expect(host.textContent, `"${typed}"`).not.toMatch(/held in trust/i);
            }
        });

        for (const read of ['loaded', 'loading', 'failed'] as const) {
            it(`a helper waiting for a Need's author to release, ${how}, the deal ${read}`, async () => {
                const { deal_c } = PRICES.find((p) => p.how === how)!;
                const post = listing({ type: 'need', title: 'Stall help', status: 'pending', author_pubkey: 'kofi-key', author_callsign: 'Kofi', price_c, price_type, repeatable: 0, accepted_by: ME.publicKey, pending_transaction_id: 'tx-1' });
                if (read === 'loaded') node.mine = [deal({ buyerPublicKey: 'kofi-key', buyerCallsign: 'Kofi', sellerPublicKey: ME.publicKey, sellerCallsign: ME.callsign, amount_c: deal_c, hours: 3 })];
                const base = answers(post);
                // Loading: the phone's own copy hasn't answered yet. Failed: the node's read is refused, and the copy holds no such deal.
                const never = new Promise<never>(() => {});
                net.answer = (name, args) => {
                    if (read === 'loaded') return base(name, args);
                    if (name === 'getMarketplaceTransactions') return read === 'loading' ? never : Promise.reject(new Error('no answer'));
                    if (name === 'getDb') return Promise.resolve({ getFirstAsync: () => (read === 'loading' ? never : Promise.resolve(null)), getAllAsync: async () => [] });
                    return base(name, args);
                };
                params.now = { id: 'p-1' };
                await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'en' }, createElement(PostDetailScreen)) as any); });
                await settle();
                // A free deal holds nothing, so nothing is released: it is marked done (walk of 27 Dec, also seen 4).
                expect(host.textContent).toContain(price_c ? '⏳ Pending Release by Kofi' : 'Waiting on Kofi to mark it done');
                const ask = 'Do what you agreed, then ask Kofi to release the Beans.';
                const says = !price_c ? FREE
                    : read === 'loaded' && !whole ? `${ask} After the 1.5% market fee you get 118.20 Beans.`
                        : whole ? `${ask} After the 1.5% market fee you get 39.40 Beans.` : ask;
                expect(Array.from(host.querySelectorAll('span')).map((s) => s.textContent)).toContain(says);
                // The price of one unit is never what a deal for three of them pays.
                if (!whole) expect(host.textContent).not.toContain('39.40');
                await press(host, 'Cancel deal');
                expect(alerts.said).toContain(price_c ? `Cancel this deal? The Beans held in trust go back to ${read === 'loaded' ? 'Kofi' : 'the buyer'}.` : 'Cancel this deal? It is free, so no Beans move.');
                if (!price_c) expect(`${host.textContent} ${alerts.said.join(' ')}`).not.toMatch(/held in trust|not had your Beans/i);
            });
        }
    }

    it('one who took a free Offer up is told when, never "0 Beans held in trust"', async () => {
        node.mine = [deal({ amount_c: 0 })];
        await open(listing({ price_c: 0, status: 'pending' }));
        expect(text('taker-line')).toBe('✅ You took this up on 24 Oct');
        expect(host.textContent).not.toMatch(/held in trust/i);
        // It says whose step it is; that no Beans move is the confirm box's answer, said once (review of #3535).
        expect(host.textContent).toContain('Waiting on you: mark it done');
        expect(host.textContent!.split(FREE)).toHaveLength(1);
        await press(host, '✅ Mark as done');
        expect(host.textContent!.split(FREE)).toHaveLength(2);
    });
});

// The deciding review of #3512, finding 4: beside Deny the label had 120 dp on one line shrunk to 0.7, so most languages lost its
// end. Measured with HarfBuzz in Roboto Bold and Noto Sans Bold at 13 × 1.3 (27 Dec): the longest single word of the label in any
// language is 156 dp (Tamil), so a label with less than that would break inside a word.
describe('Approve and hold in trust on a small phone (320 dp × 1.3), laid out by Yoga', () => {
    const LONGEST_WORD = 156;
    for (const lang of ['en', 'de', 'uk', 'el', 'ta']) {
        it(`${lang}: under Deny, with the width of the card, in as many lines as it needs`, async () => {
            node.mine = [deal({ id: 'tx-req', status: 'requested', buyerPublicKey: ME.publicKey, buyerCallsign: ME.callsign, sellerPublicKey: 'kofi-key', sellerCallsign: 'Kofi' })];
            await open(listing({ type: 'need', author_pubkey: ME.publicKey, author_callsign: ME.callsign }), {}, lang);
            const [deny, approve] = Array.from(host.querySelectorAll('[data-testid="request-answers"] > button'));
            const label = approve.querySelector('span')!;
            const words = lang === 'en' ? 'Approve and hold in trust'
                : JSON.parse(fs.readFileSync(path.resolve(__dirname, `../../../../packages/beanpool-core/words/${lang}.json`), 'utf8'))['Approve and hold in trust'];
            expect(label.textContent).toBe(words);
            const layout = layOut(host.firstElementChild!, { width: 320, height: 569 }, { fontScale: 1.3 });
            expect(layout.box(approve).top).toBeGreaterThanOrEqual(layout.box(deny).top + layout.height(deny));
            expect(layout.width(approve)).toBeCloseTo(layout.width(deny), 0);
            expect(layout.width(label)).toBeGreaterThan(LONGEST_WORD);
            expect(label.hasAttribute('data-lines')).toBe(false);
        });
    }

    it('a phone with room keeps the two side by side', async () => {
        node.mine = [deal({ id: 'tx-req', status: 'requested', buyerPublicKey: ME.publicKey, buyerCallsign: ME.callsign, sellerPublicKey: 'kofi-key', sellerCallsign: 'Kofi' })];
        await open(listing({ type: 'need', author_pubkey: ME.publicKey, author_callsign: ME.callsign }));
        const [deny, approve] = Array.from(host.querySelectorAll('[data-testid="request-answers"] > button'));
        const layout = layOut(host.firstElementChild!, { width: 411, height: 800 });
        expect(layout.box(approve).top).toBe(layout.box(deny).top);
        expect(layout.width(approve)).toBeGreaterThan(layout.width(deny));
    });
});

// A free Offer priced for each one can be taken up for an enterprise too: nobody was paid, so nothing says Beans were.
describe('an Offer taken up for an enterprise says what moved', () => {
    it.each([
        { price_c: 0, title: 'Done', said: 'This one is free. No Beans move.' },
        { price_c: 1000, title: 'Payment Released ✅', said: 'The Beans have been paid to the member.' },
    ])('at $price_c', async ({ price_c, title, said }) => {
        store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: {
            profile: 'local', features: { beans: true, escrow: true, enterprises: true, enterpriseTakeUp: true, showcase: false }, checkedAt: new Date().toISOString(),
        } }));
        node.keeperOf = [ENT];
        const post = listing({ price_c, price_type: 'each', unitsLeft: 5, units_left: 5 });
        const base = answers(post);
        await open(post);
        net.answer = (name, args) => (name === 'getEnterpriseStatuses' ? Promise.resolve([{ publicKey: ENT, name: 'Farm Co-op' }])
            : name === 'treasuryTakeUp' ? Promise.resolve({ success: true, released: true }) : base(name, args));
        act(() => root.unmount());
        root = createRoot(host);
        params.now = { id: String(post.id) };
        await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'en' }, createElement(PostDetailScreen)) as any); });
        await settle();
        const tap = async (testid: string) => {
            await act(async () => { (host.querySelector(`[data-testid="${testid}"]`) as HTMLElement).click(); });
            await settle(4);
        };
        await tap(`take-up-${ENT}`);
        await tap('take-up-confirm');
        expect(net.calls).toContain('db.treasuryTakeUp');
        expect(alerts.said).toEqual([title, said]);
    });
});

