// @vitest-environment jsdom
/**
 * "Send Beans" on an enterprise's page, phone (stall slice 3; DESIGN-stall-consignment-fable.md §6; Marty, 26 Nov 2026,
 * question 3: "A plain 'Send Beans' button on every enterprise's page, and nothing more"): app/treasury-detail.tsx rendered for
 * real, its stand-ins copied from treasury-detail-keeper-pause.test.ts. One table over the reader and the enterprise: a member
 * and a keeper see it; a visitor (the node gave a visitor's page), nobody signed in, Beans off, and an enterprise not open for
 * trade (paused, winding up, wound up, a project: Marty, 3 Dec 2026, "active enterprises only"; the node refuses the send) don't. A tap hands the enterprise's key over in memory (utils/send-handoff.ts, `enterprise`, no name)
 * and opens the Ledger, which names it from the node's read (ledger-send-start-render.test.ts). 320 dp at 1.3x, light and dark.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openInTheRootStack } from './root-stack-stand-in';
import Module from 'node:module';
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// The default banner (DefaultBanner) draws the bundled avatars, whose require(…jpg) vitest cannot load.
vi.mock('../bundled-avatars', () => ({ BUNDLED_AVATARS: [], resolveBundledAvatar: () => 1 }));
vi.mock('react-native', () => {
    const roles: Record<string, string> = { header: 'heading', button: 'button', menu: 'menu', menuitem: 'menuitem' };
    const flat = (style: unknown): Record<string, any> => Object.assign({}, ...[style].flat(4).filter((x) => x && typeof x === 'object'));
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, accessibilityRole, accessibilityState, testID, placeholder, onLayout, value, onChangeText, disabled, numberOfLines } = props;
        useEffect(() => { onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 288, height: 40 } } }); }, []);
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress && !disabled) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {}, nativeEvent: {} }); };
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityRole && roles[accessibilityRole]) attrs.role = roles[accessibilityRole];
        if (accessibilityState?.expanded !== undefined) attrs['aria-expanded'] = String(accessibilityState.expanded);
        if (numberOfLines !== undefined) attrs['data-lines'] = String(numberOfLines);
        if (placeholder) attrs.placeholder = placeholder;
        attrs['data-style'] = JSON.stringify(flat(props.style));
        return createElement(tag, attrs, children);
    };
    const listener = () => ({ remove() {} });
    return {
        Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
        Image: el('img'),
        Dimensions: { get: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }) },
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), TextInput: el('input'),
        TouchableOpacity: el('button'), SafeAreaView: el('div'), RefreshControl: () => null, ActivityIndicator: () => createElement('span', { 'data-spinner': 'true' }),
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? createElement('div', { 'data-modal': 'true' }, children as any) : null),
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {}, flatten: (s: unknown) => flat(s) },
        Alert: { alert: () => {} },
        Share: { share: async () => ({}) },
        Linking: { openURL: async () => {}, openSettings: async () => {} },
        DeviceEventEmitter: { addListener: listener, emit() {} },
        AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
        AccessibilityInfo: { announceForAccessibility: () => {}, isScreenReaderEnabled: async () => false, isReduceMotionEnabled: async () => false, addEventListener: () => ({ remove() {} }) },
        Keyboard: { addListener: listener, dismiss() {} },
        LayoutAnimation: { configureNext() {}, create: () => ({}), Presets: { easeInEaseOut: {} } },
        I18nManager: { getConstants: () => ({ localeIdentifier: 'en_US' }), allowRTL: () => {}, forceRTL: () => {} },
        NativeModules: {},
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
const params = vi.hoisted(() => ({ now: {} as Record<string, string> }));
const nav = vi.hoisted(() => ({ pushes: [] as unknown[], backTo: [] as unknown[] }));
vi.mock('expo-router', async () => {
    const { useEffect: effect } = await import('react');
    return {
        router: { push(to: unknown) { nav.pushes.push(to); }, dismissTo(to: unknown) { nav.backTo.push(to); }, navigate() {}, replace() {}, back() {}, setParams() {}, canGoBack: () => true },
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
vi.mock('expo-image', () => ({ Image: ({ source }: { source?: { uri?: string } }) => createElement('img', { src: source?.uri }) }));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-haptics', () => ({ impactAsync: async () => {}, notificationAsync: async () => {}, selectionAsync: async () => {}, ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {}, WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1, WHEN_UNLOCKED: 2, AFTER_FIRST_UNLOCK: 3 }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'a-uuid', getRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children?: unknown }) => createElement('div', null, children as any),
}));
vi.mock('react-native-keyboard-controller', () => {
    const pass = ({ children }: { children?: unknown }) => createElement('div', null, children as any);
    return {
        KeyboardAvoidingView: pass, KeyboardAwareScrollView: pass, KeyboardStickyView: pass,
        KeyboardController: { dismiss: async () => {} },
        useKeyboardState: (pick?: (s: { height: number; isVisible: boolean }) => unknown) => (pick ? pick({ height: 0, isVisible: false }) : { height: 0, isVisible: false }),
    };
});
const theme = vi.hoisted(() => ({ dark: false }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors, darkColors } = await import('../../constants/colors');
    const colors = () => (theme.dark ? darkColors : lightColors);
    return {
        useTheme: () => ({ theme: theme.dark ? 'dark' : 'light', colors: colors() }),
        useStyles: (make: (t: { theme: string; colors: unknown; patternEnabled: boolean }) => unknown) => make({ theme: theme.dark ? 'dark' : 'light', colors: colors(), patternEnabled: false }),
    };
});

const ME = '1'.repeat(64);
const KIM = '2'.repeat(64);
const ENT = '7'.repeat(64);
const me = vi.hoisted(() => ({ identity: { publicKey: '1'.repeat(64), callsign: 'Ana' } as Record<string, string> | null }));
vi.mock('../identity', () => ({ loadIdentity: async () => me.identity }));
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: me.identity }) }));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: ({ size }: { size?: number }) => createElement('span', { 'data-avatar': String(size ?? '') }) }));
vi.mock('../node-post', () => ({ signedGet: () => new Promise(() => {}), signedPost: () => new Promise(() => {}), anchorUrl: async () => store.map.get('beanpool_anchor_url') ?? null }));
const net = vi.hoisted(() => ({ calls: [] as string[], args: [] as Array<[string, unknown[]]>, answer: null as null | ((name: string, args: unknown[]) => Promise<unknown> | undefined) }));
vi.mock('../db', async () => (await import('./net-spy-db')).dbStandIn(net.calls, (name, args) => { net.args.push([name, args]); return net.answer?.(name, args); }));
vi.mock('../blocklist', () => ({ blockUser: async () => true, isUserBlocked: async () => false }));

import { setLanguage } from '@beanpool/core';
import { LanguageProvider } from '../../components/LanguageProvider';
import TreasuryDetailScreen from '../../app/treasury-detail';

const NODE = 'https://riverside.example';
const NAME = 'Riverside stall';
const SHOP_ID = 'shop-1';

const keepers = [
    { publicKey: ME, callsign: 'Ana', role: 'keeper', avatarUrl: null, tier: 'Resident', rating: { average: 5.0, count: 4 }, trades: 10, offerCategories: ['food'] },
    { publicKey: KIM, callsign: 'Kim', role: 'lead', avatarUrl: null, tier: 'Resident', rating: { average: 4.8, count: 9 }, trades: 14, offerCategories: ['food'] },
];

function enterpriseDetail(over: Record<string, unknown> = {}) {
    return {
        publicKey: ENT, name: NAME, purpose: 'A market stall for members\' goods.', lifecycle: 'ongoing', status: 'active', paused: false, goalAmount_c: null,
        balance: 12, creditLine: 50, liveOffers: 1, earnedSurplus: 4, workingCapitalCeiling: null,
        isLeadOrSoleKeeperOrAdmin: true, availableToBack: 0,
        about: 'Saturdays by the river.', since: '2026-09-03T10:00:00.000Z', offerCategories: ['food'],
        shop: { id: SHOP_ID, category: 'food', counts: { things: 2 }, name: NAME, ownerPublicKey: ENT, ownerName: NAME, enterprise: true, blurb: null, howToDeal: 'Pay at the table', paused: false, backOn: null, openedAt: new Date().toISOString() },
        keepers,
        keeperRequests: [], keeperChanges: [], deferredClaims: [],
        posts: [{ id: 'p1', type: 'offer', category: 'food', title: 'Stall preserves', credits: 6, price_type: 'fixed', status: 'active' }],
        flow: [], pendingBids: [], activeDeals: [],
        ...over,
    };
}

const LISTINGS = [
    { id: 'p1', type: 'offer', category: 'food', title: 'Stall preserves', credits: 6, priceType: 'fixed', status: 'active', shopId: SHOP_ID },
];

function community(keeperOf: string[], listings: unknown = LISTINGS, detailOver: Record<string, unknown> = {}): (name: string, args: unknown[]) => Promise<unknown> | undefined {
    const detail = enterpriseDetail(detailOver);
    const answers: Record<string, unknown> = {
        getTreasuryDetail: detail,
        getBalance: { balance: 10, keeperOf },
        getEnterpriseThread: { conversation: null, messages: [], readOnly: false },
        getEnterpriseLedger: null,
        getEnterpriseDecisions: null,
    };
    return (name, args) => {
        if (name === 'signedGet') {
            const path = String(args[0]);
            if (path.startsWith(`/api/marketplace/posts?author=${ENT}`)) {
                const isKeeper = path.includes('keeper=1');
                const allListings = Array.isArray(listings) ? listings : [];
                if (isKeeper) {
                    return Promise.resolve({ ok: true, status: 200, json: async () => allListings });
                }
                if (detail.paused || detail.status === 'winding_up' || detail.status === 'completed') {
                    return Promise.resolve({ ok: true, status: 200, json: async () => [] });
                }
                return Promise.resolve({ ok: true, status: 200, json: async () => allListings.filter((l: any) => l.status === 'active') });
            }
            return undefined;
        }
        return name in answers ? Promise.resolve(answers[name]) : undefined;
    };
}

const LOCAL = { beans: true, escrow: true, enterprises: true, decisions: true, invites: true, showcase: false };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    net.calls.length = 0;
    net.args.length = 0;
    params.now = { publicKey: ENT, name: NAME };
    nav.pushes.length = 0;
    nav.backTo.length = 0;
    openInTheRootStack('(tabs)', 'treasury-detail');
    theme.dark = false;
    me.identity = { publicKey: ME, callsign: 'Ana' };
    store.map.clear();
    store.map.set('beanpool_anchor_url', NODE);
    store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'local', features: LOCAL, checkedAt: new Date().toISOString() } }));
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 404 })) as typeof fetch;
});
afterEach(() => { act(() => root.unmount()); host.remove(); setLanguage('en'); });

const settle = async (n = 12) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function renderScreen() {
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'en' }, createElement(TreasuryDetailScreen)) as any); });
    await settle();
}
const byId = (id: string) => host.querySelector(`[data-testid="${id}"]`);
const click = async (el: Element | null | undefined, what: string) => {
    expect(el, what).toBeTruthy();
    await act(async () => { (el as HTMLElement).click(); });
    await settle(6);
};


import { takeSendRequest } from '../send-handoff';

describe('Send Beans on an enterprise\'s page (phone)', () => {
    beforeEach(() => { takeSendRequest(); });
    type Reader = 'a member' | 'a keeper of it' | 'a visitor (a visitor\'s page)' | 'nobody signed in';
    type Enterprise = 'active' | 'paused' | 'winding up' | 'wound up' | 'a project';
    const ENTERPRISES: Record<Enterprise, Record<string, unknown>> = {
        active: {},
        paused: { paused: true, pausedAt: '2026-11-30T00:00:00.000Z' },
        'winding up': { status: 'winding_up', windUpInitiatedAt: '2026-11-30T00:00:00.000Z' },
        'wound up': { status: 'completed' },
        'a project': { lifecycle: 'bounded', goalAmount_c: 50_000, deadlineAt: '2027-01-01T00:00:00.000Z' },
    };
    // (reader) x (enterprise) x (Beans on) -> the button. Only an enterprise open for trade (Marty, 3 Dec 2026: "active
    // enterprises only"): the node refuses a send to a paused one, one winding up or wound up, and a project
    // (test-enterprise-take-up.ts §16).
    const TABLE: Array<[Reader, Enterprise, boolean, boolean]> = [
        ['a member', 'active', true, true],
        ['a member', 'paused', true, false],
        ['a member', 'winding up', true, false],
        ['a member', 'wound up', true, false],
        ['a member', 'a project', true, false],
        ['a keeper of it', 'paused', true, false],
        ['a member', 'active', false, false],
        ['a keeper of it', 'active', true, true],
        ['a visitor (a visitor\'s page)', 'active', true, false],
        ['nobody signed in', 'active', true, false],
    ];
    it.each(TABLE)('%s, an enterprise %s, Beans on %s -> Send Beans shown: %s', async (reader, enterprise, beansOn, shown) => {
        if (reader === 'nobody signed in') me.identity = null;
        if (reader === 'a member' || reader === 'a visitor (a visitor\'s page)') me.identity = { publicKey: '3'.repeat(64), callsign: 'Ada' };
        if (!beansOn) store.map.set('beanpool_node_profiles', JSON.stringify({ [NODE]: { profile: 'local', features: { ...LOCAL, beans: false }, checkedAt: new Date().toISOString() } }));
        const over = { ...ENTERPRISES[enterprise], ...(reader === 'a visitor (a visitor\'s page)' ? { offerCategories: undefined } : {}) };
        net.answer = community(reader === 'a keeper of it' ? [ENT] : [], LISTINGS, over);
        await renderScreen();
        expect(host.textContent).toContain(NAME);
        // Red if the page offers Send Beans to a visitor, nobody, where Beans are off, or where the node refuses the send; or hides
        // it from a member or a keeper where the node would take it.
        expect(byId('enterprise-send-beans') !== null, `${reader} / ${enterprise} / Beans on ${beansOn}`).toBe(shown);
        if (shown) {
            expect(byId('enterprise-send-beans')?.textContent).toBe('Send Beans');
            await click(byId('enterprise-send-beans'), 'Send Beans');
            // Red if the tap hands over anything but this enterprise's key, as an enterprise, with no name; or opens anything but the Ledger.
            expect(takeSendRequest()).toEqual({ to: ENT, note: '', enterprise: true });
            expect(nav.backTo).toEqual(['/(tabs)/ledger']);
            expect(nav.pushes).toEqual([]);
        }
    });

    it.each([['light', false], ['dark', true]] as const)('%s: the button is whole at 320 dp and 1.3x, and says nothing about cash', async (_mode, dark) => {
        theme.dark = dark;
        me.identity = { publicKey: '3'.repeat(64), callsign: 'Ada' };
        net.answer = community([], LISTINGS);
        await renderScreen();
        const button = byId('enterprise-send-beans');
        expect(button).toBeTruthy();
        const style = JSON.parse(button!.getAttribute('data-style') ?? '{}');
        // A touch target of 48 dp, outlined in the brand colour on the card (token colours only, both themes).
        expect(style.minHeight).toBe(48);
        expect(style.borderWidth).toBe(2);
        // Red if the button's words grow a cash word (design §5.6: BeanPool says only how many Beans moved).
        expect(button!.textContent).not.toMatch(/cash|swap|tin\b|change|rate|\$|Ʀ/i);
    });
});
