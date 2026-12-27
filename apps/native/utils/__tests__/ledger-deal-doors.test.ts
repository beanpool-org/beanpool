// @vitest-environment jsdom
/**
 * The Ledger's doors to deals (deals S6, scratch/fable-design/DESIGN-deals-fable.md §2.2 and §5): app/(tabs)/ledger.tsx
 * rendered for real, its Wallet tab at 320 dp × 1.3 text. The HELD IN TRUST total is one button that opens Your deals on
 * In Progress; a "Held in Trust" row whose deal the phone has is one button that opens that deal (the post, at its
 * transaction: what Your deals does for a card); a hold the phone has no deal for, and every other row, stay plain rows.
 *
 * React Native's host components are plain tags carrying their accessibility props and the layout props read here;
 * `router.push` is the spy. Components the Ledger shares with other screens are stand-ins, as in
 * ledger-words-render.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Module from 'node:module';
import { act, createElement, Fragment, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const pushed = vi.hoisted(() => [] as Array<{ pathname: string; params?: Record<string, string> }>);

vi.mock('react-native', () => {
    const roles: Record<string, string> = { header: 'heading', button: 'button', link: 'link' };
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(6).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, accessibilityHint, accessibilityRole, testID, placeholder, onLayout, value, onChangeText, disabled } = props;
        useEffect(() => { onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 288, height: 40 } } }); }, []);
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress && !disabled) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {}, nativeEvent: {} }); };
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityHint) attrs['data-hint'] = accessibilityHint;
        if (accessibilityRole && roles[accessibilityRole]) attrs.role = roles[accessibilityRole];
        if (placeholder) attrs.placeholder = placeholder;
        attrs['data-style'] = JSON.stringify(flat(props.style));
        return createElement(tag, attrs, children);
    };
    const listener = () => ({ remove() {} });
    return {
        Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
        Image: el('img'),
        Dimensions: { get: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }) },
        FlatList: ({ data, renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent }: Record<string, any>) => createElement('div', null,
            ListHeaderComponent,
            data.length
                ? data.map((item: unknown, index: number) => createElement(Fragment, { key: keyExtractor(item) }, renderItem({ item, index })))
                : ListEmptyComponent),
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), RefreshControl: () => null, TextInput: el('input'),
        TouchableOpacity: el('button'), TouchableWithoutFeedback: el('button'), SafeAreaView: el('div'),
        ActivityIndicator: () => createElement('span', { 'data-spinner': 'true' }),
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? createElement('div', { 'data-modal': 'true' }, children as any) : null),
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {}, flatten: (s: unknown) => flat(s) },
        Alert: { alert() {} },
        DeviceEventEmitter: { addListener: listener, emit() {} },
        AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
        Keyboard: { addListener: listener, dismiss() {} },
        LayoutAnimation: { configureNext() {}, create: () => ({}), Presets: { easeInEaseOut: {} } },
        I18nManager: { getConstants: () => ({ localeIdentifier: 'en_US' }), allowRTL: () => {}, forceRTL: () => {} },
        NativeModules: {},
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
vi.mock('expo-router', async () => {
    const { useEffect: effect } = await import('react');
    return {
        router: { push: (to: { pathname: string; params?: Record<string, string> }) => { pushed.push(to); }, navigate() {}, replace() {}, back() {} },
        useFocusEffect: (cb: () => void | (() => void)) => effect(() => cb(), [cb]),
        useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
        useLocalSearchParams: () => ({}),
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
vi.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: ({ children }: { children?: unknown }) => createElement('div', null, children as any) }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: ({ children }: { children?: unknown }) => createElement('div', null, children as any) }));
vi.mock('expo-file-system/legacy', () => ({ cacheDirectory: 'file:///cache/', EncodingType: { UTF8: 'utf8' }, writeAsStringAsync: async () => {} }));
vi.mock('expo-sharing', () => ({ shareAsync: async () => {} }));
vi.mock('../haptics', () => ({ hapticSuccess() {}, hapticWarning() {} }));
vi.mock('../blocklist', () => ({ getBlockedUsers: async () => [], BLOCKLIST_UPDATED_EVENT: 'blocklist_updated' }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return {
        useTheme: () => ({ theme: 'light', colors: lightColors }),
        useStyles: (make: (t: { theme: string; colors: unknown }) => unknown) => make({ theme: 'light', colors: lightColors }),
    };
});
const me = vi.hoisted(() => ({ identity: { publicKey: 'ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12', callsign: 'Ana' } }));
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => me }));
const net = vi.hoisted(() => ({ calls: [] as string[], answer: null as null | ((name: string, args: unknown[]) => Promise<unknown> | undefined) }));
vi.mock('../db', async () => (await import('./net-spy-db')).dbStandIn(net.calls, (name, args) => net.answer?.(name, args)));
vi.mock('../node-post', () => ({
    signedGet: () => new Promise(() => {}),
    signedPost: () => new Promise(() => {}),
    anchorUrl: async () => store.map.get('beanpool_anchor_url') ?? null,
}));
vi.mock('../../components/CreditBar', () => ({ CreditBar: () => createElement('span') }));
vi.mock('../../components/RepaymentCard', () => ({ RepaymentCard: () => createElement('span') }));
vi.mock('../../components/CommonsInfoModal', () => ({ CommonsInfoModal: () => null }));
vi.mock('../../components/showcase/LocalCommunityMark', () => ({
    LocalCommunityMark: () => createElement('button'),
    LocalCommunitySheet: () => null,
    ExampleHeader: () => null,
}));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => createElement('span') }));
vi.mock('../../components/TrustBadge', () => ({ TrustBadge: () => createElement('span') }));

import { setLanguage } from '@beanpool/core';
import { LanguageProvider } from '../../components/LanguageProvider';
import LedgerScreen from '../../app/(tabs)/ledger';

const NODE = 'https://mullum.example';
const LISTING = '123e4567-e89b-12d3-a456-426614174000';
const DEAL = 'deal-0001';
const DAY = Date.UTC(2026, 9, 3, 12);

/** Every figure in whole hundredths of a Bean, as getBalance and getTransactions answer them (db.ts). */
const RESIDENT = {
    balance_c: 120000, floor_c: -20000, usableFloor_c: -15000, liveOffers: 1, activated: true, frozen: false, creditFrozen: false, knownFrozen: false, knownGrant_c: 0,
    tier: { name: 'Resident', emoji: '🏠' }, tierCredit_c: 20000, earnedCredit_c: 15000, qualifiedValue_c: 30000, avgRating: 4.5, reviewCount: 3, commons_c: 1250,
    trustStats: { uniquePartners: 4 },
};
const base = { projectWallet: false, timestamp: '03/10/2026', at: DAY };
const ROWS = [
    // A hold the phone has the deal for: opens it.
    { ...base, id: 'h1', type: 'debit', amount_c: 3000, peer: '', peerPubkey: `escrow_${DEAL}`, memo: `Escrow hold for offer ${LISTING}`,
        deal: { dealId: DEAL, postId: LISTING, status: 'pending', title: 'Fix the gate', name: 'Mia', buyer: true } },
    // A hold with no deal known here and no listing in its note: a plain row.
    { ...base, id: 'h2', type: 'debit', amount_c: 500, peer: '', peerPubkey: 'escrow_unknown', memo: 'Adjust escrow for 3 hours', deal: null },
    // Beans from a member that names a listing: the "View Offer" link, as before.
    { ...base, id: 'p1', type: 'credit', amount_c: 4000, peer: 'Mia', peerPubkey: 'mia-key', memo: `Paid for ${LISTING} thanks`, deal: null },
];

const ledger = vi.hoisted(() => ({ rows: [] as any[], escrow: 0 }));
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    pushed.length = 0;
    net.calls.length = 0;
    ledger.rows = ROWS;
    ledger.escrow = 1500;
    store.map.clear();
    store.map.set('beanpool_anchor_url', NODE);
    store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'local', features: { beans: true, showcase: false }, checkedAt: new Date().toISOString() } }));
    net.answer = (name) => {
        if (name === 'getBalance') return Promise.resolve(RESIDENT);
        if (name === 'getTransactions') return Promise.resolve(ledger.rows);
        if (name === 'getMemberProfile') return Promise.resolve({ avatar_url: null });
        if (name === 'getAllCommunityMembers') return Promise.resolve([]);
        if (name === 'getEscrowTotal') return Promise.resolve(ledger.escrow);
        if (name === 'getPledgeHistory') return Promise.resolve([]);
        return undefined;
    };
    globalThis.fetch = vi.fn(async () => new Response('not json', { status: 500 })) as typeof fetch;
});
afterEach(() => { act(() => root.unmount()); host.remove(); setLanguage('en'); });

const realSetTimeout = setTimeout;
const settle = async (n = 8) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => realSetTimeout(r, 0)); }); };
async function openWallet() {
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'en' }, createElement(LedgerScreen)) as any); });
    await settle();
    await click(byTestId('ledger-wallet-tab'));
}
const click = async (el: Element | null | undefined) => {
    expect(el).toBeTruthy();
    await act(async () => { (el as HTMLElement).click(); });
    await settle(4);
};
const byTestId = (id: string) => host.querySelector(`[data-testid="${id}"]`);
const heldRows = () => Array.from(host.querySelectorAll('[data-testid="ledger-held-row"]'));
const styleOf = (el: Element | null | undefined) => JSON.parse(el?.getAttribute('data-style') || '{}');

describe('the Ledger opens the deals behind what is held in trust (deals S6)', () => {
    it('the Held in trust total is a button, at least 44 dp tall, that opens Your deals on In Progress', async () => {
        await openWallet();
        const total = byTestId('ledger-in-escrow');
        expect(total?.tagName).toBe('BUTTON');
        expect(total?.getAttribute('role')).toBe('button');
        // Its name is what it shows, and the hint says where it goes.
        // 15 Beans held (1500 hundredths), written as every figure is ("15.0" before).
        expect(total?.textContent).toBe('15 BeansHeld in trust');
        expect(total?.textContent).toContain('Held in trust');
        expect(total?.getAttribute('data-hint')).toBe('Opens your deals in progress');
        expect(styleOf(total).minHeight).toBeGreaterThanOrEqual(44);

        await click(total);
        // The Market's sheet on its In Progress tab ('pending'), the route the listing's "All your deals" and a push use.
        expect(pushed).toEqual([{ pathname: '/(tabs)/market', params: { tab: 'deals', dealsTab: 'pending' } }]);
    });

    it('nothing held: no total, so no door', async () => {
        ledger.escrow = 0;
        await openWallet();
        expect(byTestId('ledger-in-escrow')).toBeNull();
    });

    it('a hold row whose deal the phone has is one button, at least 44 dp, that opens that deal by its ids', async () => {
        await openWallet();
        expect(heldRows()).toHaveLength(1);
        const held = heldRows()[0];
        expect(held.tagName).toBe('BUTTON');
        expect(held.getAttribute('role')).toBe('button');
        expect(held.getAttribute('data-hint')).toBe('Opens the deal');
        // The name is the row's own words: who it was with, what it was for, the day, the Beans.
        expect(held.textContent).toContain('Held in trust: Fix the gate (for Mia)');
        expect(held.textContent).toContain('3 Oct 2026');
        expect(held.textContent).toContain('−30 Beans');
        expect(styleOf(held).minHeight).toBeGreaterThanOrEqual(44);

        await click(held);
        expect(pushed).toEqual([{ pathname: '/post/[id]', params: { id: LISTING, txId: DEAL } }]);
    });

    it('that row is the one door: no line made from the node note, no listing id and no View Offer link inside the button', async () => {
        await openWallet();
        const held = heldRows()[0];
        expect(held.textContent).not.toMatch(/escrow|for offer/i);
        expect(held.textContent).not.toContain(LISTING);
        expect(held.textContent).not.toContain('View Offer');
        expect(held.querySelectorAll('button')).toHaveLength(0);
    });

    it('a hold whose deal this phone lacks opens the listing its note names; an id that is not a listing\'s is never a door or a link', async () => {
        const KEY = '33333333-3333-4333-8333-333333333333';
        const row = (id: string, type: 'debit' | 'credit', peerPubkey: string, memo: string) => ({ ...base, id, type, amount_c: 3000, peer: '', peerPubkey, memo, deal: null });
        ledger.rows = [
            row('n1', 'debit', 'escrow_gone', `Escrow hold for offer ${LISTING}`),
            // A purchase in another community, and its Beans back: the id is the settlement's key.
            row('n2', 'debit', `escrow_xn-${KEY}`, `Cross-community purchase hold (xn-${KEY})`),
            row('n3', 'credit', `escrow_xn-${KEY}`, `Released cross-community hold (xn-${KEY})`),
            row('n4', 'credit', 'bridge_peer', `Cross-community sale (xn-${KEY})`),
            row('n5', 'credit', 'COMMONS_POOL', `Refunded cross-community fee (xn-${KEY})`),
            // A backer's own words about a listing: their note, and no door to it from a pledge.
            row('n6', 'debit', 'escrow_a-project', `Like ${LISTING}`),
        ];
        await openWallet();
        expect(heldRows()).toHaveLength(1);
        expect(heldRows()[0].textContent).toContain('Market deal');
        for (const name of ['Purchase in another community', 'Sent back to you: Purchase in another community', 'Another community', 'The Commons', 'Pledge to a project']) {
            // The row's title, the last of its name: the Wallet's Commons tile above the list says "The Commons" too.
            const title = Array.from(host.querySelectorAll('span')).filter((s) => s.textContent === name).at(-1);
            expect(title, name).toBeTruthy();
            expect(title?.closest('button'), name).toBeNull();
        }
        expect(host.textContent).not.toContain('View Offer');
        expect(host.textContent).not.toContain(KEY);
        await click(heldRows()[0]);
        expect(pushed).toEqual([{ pathname: '/post/[id]', params: { id: LISTING } }]);
    });

    it('a hold with no deal known here, and every other row, stay plain rows (the View Offer link still works)', async () => {
        await openWallet();
        // The hold with no deal (h2) reads "Market deal", never "Held in trust", and sits in no button.
        const unknown = Array.from(host.querySelectorAll('span')).find((s) => s.textContent === 'Market deal');
        expect(unknown).toBeTruthy();
        expect(unknown?.closest('button')).toBeNull();
        // The member's own Beans for a listing keep the inline link, and are not a door.
        const link = Array.from(host.querySelectorAll('span')).find((s) => s.textContent === 'View Offer');
        expect(link).toBeTruthy();
        await click(link);
        expect(pushed).toEqual([{ pathname: '/post/[id]', params: { id: LISTING } }]);
    });
});

describe('a row between two accounts names the other one, never by its key', () => {
    const KEY = '7d566ff8'.padEnd(64, 'a');
    it.each([
        ['a member', { peer: 'Mia', enterprise: false }, 'Mia'],
        ['an active enterprise', { peer: 'Riverside Eggs', enterprise: true }, 'Riverside Eggs'],
        ['a wound-up enterprise, whose name the node still gives', { peer: 'Old Mill', enterprise: true }, 'Old Mill'],
        ['an enterprise with no name', { peer: null, enterprise: true }, 'An enterprise'],
        ['a removed member', { peer: null, enterprise: false }, 'Someone'],
        ['an account no node has spoken of', { peer: null, enterprise: null }, 'A member or an enterprise'],
        ["a project's wallet", { peer: null, enterprise: null, projectWallet: true, peerPubkey: `project_${KEY}` }, 'Project Wallet'],
    ])('%s', async (_who, row, want) => {
        ledger.rows = [{ ...base, id: 'r1', type: 'debit', amount_c: 10, peerPubkey: KEY, memo: '', deal: null, ...row }];
        await openWallet();
        expect(Array.from(host.querySelectorAll('span')).filter((s) => s.textContent === want)).toHaveLength(1);
        expect(host.textContent?.toLowerCase()).not.toContain('7d566ff8');
    });
});

describe("each Ledger row says what happened, from the deal's state (design 2.8, sweep A7)", () => {
    const hold = (id: string, status: string, type: 'debit' | 'credit', buyer: boolean, memo: string) => ({
        ...base, id, type, amount_c: 3000, peer: '', peerPubkey: `escrow_${id}`, memo, deal: { dealId: id, postId: LISTING, status, title: 'Fix the gate', name: 'Mia', buyer },
    });
    const WANT: Array<[row: Record<string, unknown>, name: string, quiet: boolean]> = [
        [hold('d1', 'completed', 'debit', true, `Escrow hold for offer ${LISTING}`), 'Paid Mia: Fix the gate', false],
        [hold('d2', 'completed', 'credit', false, `Escrow payout for completed post ${LISTING}`), 'Mia paid you: Fix the gate', false],
        [hold('d3', 'cancelled', 'debit', true, `Escrow hold for offer ${LISTING}`), 'Held, then sent back: Fix the gate', true],
        [hold('d4', 'cancelled', 'credit', true, `Escrow refund for cancelled post ${LISTING}`), 'Sent back to you: Fix the gate', true],
        [{ ...base, id: 'g1', type: 'debit', amount_c: 100, peer: 'PROJECT', peerPubkey: 'escrow_a-project', memo: 'Project Pledge', deal: null }, 'Pledge to a project', false],
        [{ ...base, id: 'c1', type: 'debit', amount_c: 100, peer: 'COMMONS_', peerPubkey: 'COMMONS_POOL', memo: '', deal: null }, 'The Commons', false],
    ];

    it('the names, one row each, with no "Held in Trust" left on a finished deal and no node note under a deal row', async () => {
        ledger.rows = WANT.map(([row]) => row);
        await openWallet();
        const spans = Array.from(host.querySelectorAll('span'));
        for (const [, name, quiet] of WANT) {
            const title = spans.filter((s) => s.textContent === name).at(-1);
            expect(title, name).toBeTruthy();
            // A cancelled pair is drawn quiet: the title takes the muted colour the other rows' titles don't.
            expect(styleOf(title).color === styleOf(spans.find((s) => s.textContent === WANT[0][1])).color, `${name} quiet`).toBe(!quiet);
        }
        expect(host.textContent).not.toMatch(/Escrow|COMMONS_|PROJECT/);
        expect(host.textContent).not.toContain('Held in trust: Fix');
        expect(host.textContent).not.toContain('Project Pledge');
    });
});
