// @vitest-environment jsdom
/**
 * A pledge whose answer was lost, on a project opened again (review of #3476, treasury-detail.tsx:649): app/treasury-detail.tsx
 * rendered for real, its stand-ins copied from treasury-detail-send-beans.test.ts. Pledge 1 is answered (its txId), the
 * screen is left and the project opened again (a fresh mount), and pledge 2 of the same amount loses its answer and never
 * went. The member's Ledger then still holds pledge 1's row, stamped a minute ago: with nothing the fresh mount knew of it
 * (the phone's copy holds a pledge only once the Wallet reads again, so after a restart it may not), it said "Pledge
 * Successful!" for pledge 2. The screen reads the member's own rows when the pledge form can show, and a press reads them
 * itself when that read hasn't answered (core FormRows; review of #3477), so pledge 2 is not there and Pledge comes back on;
 * a pledge 2 that did go is found, as before; and with no read answered, nothing is pledged.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Module from 'node:module';
import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// The default banner (DefaultBanner) draws the bundled avatars, whose require(…jpg) vitest cannot load.
vi.mock('../bundled-avatars', () => ({ BUNDLED_AVATARS: [], resolveBundledAvatar: () => 1 }));
const alerts = vi.hoisted(() => ({ said: [] as string[] }));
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
        Alert: { alert: (title: string, message?: string) => { alerts.said.push(title, message ?? ''); } },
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
const nav = vi.hoisted(() => ({ pushes: [] as unknown[] }));
vi.mock('expo-router', async () => {
    const { useEffect: effect } = await import('react');
    return {
        router: { push(to: unknown) { nav.pushes.push(to); }, navigate() {}, replace() {}, back() {}, setParams() {}, canGoBack: () => true },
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
    theme.dark = false;
    me.identity = { publicKey: ME, callsign: 'Ana' };
    store.map.clear();
    alerts.said.length = 0;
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


const PROJECT = { lifecycle: 'bounded', goalAmount_c: 50_000, currentAmount_c: 0, deadlineAt: '2027-06-01T00:00:00.000Z', status: 'active' };
const lost = () => Object.assign(new Error('Service Unavailable'), { status: 503 });
const pledgeRow = (id: string, at: number) => ({ id, from_pubkey: ME, to_pubkey: `escrow_${ENT}`, amount_c: 2_500, timestamp: new Date(at).toISOString() });

describe('a pledge whose answer was lost, on a project opened again (or after a restart: the copy holds no pledge 1)', () => {
    const NOT_THERE = 'Your Ledger doesn’t show this payment, so it didn’t go through. You can pay again now.';
    const NOT_READ = 'Your community’s server didn’t answer, so nothing was sent. Try again when you have signal.';
    // What the node's Ledger holds once `pledges` have been pressed: pledge 1's row, and pledge 2's once it went. Never a
    // row before its pledge was pressed.
    const held = (went2: boolean) => (now: number, pledges: number) => [
        ...(went2 && pledges >= 2 ? [pledgeRow('tx-2', now)] : []),
        ...(pledges >= 1 ? [pledgeRow('tx-1', now - 60_000)] : []),
    ];
    // How each read after the project is opened again answers, in turn: the node's rows, no answer (null), or still out.
    type Read = 'rows' | 'none' | 'out';
    type Then = 'notThere' | 'went' | 'notRead';
    // [the case, pledge 2 went, the reads after the project is opened again (its opening read, then any press read, then
    // the hold's), what the screen says, reads made]
    const CASES: Array<[string, boolean, Read[], Then, number]> = [
        ['pledge 2 never went: only pledge 1\'s row', false, ['rows', 'rows'], 'notThere', 2],
        ['pledge 2 went: its own row beside pledge 1\'s', true, ['rows', 'rows'], 'went', 2],
        // Review of #3477 (the web's TreasuryDetailPage.tsx:598): the screen knew none of the member's rows at the press.
        ['the opening read got no answer: the press reads first, and pledge 2 never went', false, ['none', 'rows', 'rows'], 'notThere', 3],
        ['the opening read is still out at the press: the press reads first, and pledge 2 never went', false, ['out', 'rows', 'rows'], 'notThere', 3],
        ['the opening read got no answer, and nor did the press\'s: nothing is pledged', false, ['none', 'none'], 'notRead', 2],
    ];
    it.each(CASES)('%s', async (_case, went2, after, want, reads) => {
        let pledges = 0;
        let opened = false;
        const asked: Read[] = [];
        const base = community([], LISTINGS, PROJECT);
        net.answer = (name, args) => {
            if (name === 'treasuryPledge') {
                pledges += 1;
                return pledges === 1 ? Promise.resolve({ success: true, txId: 'tx-1' }) : Promise.reject(lost());
            }
            if (name === 'sentTransactionIds') return Promise.resolve([]);
            if (name === 'readNodeTransactions') {
                // Before the project is opened again, the node answers every read.
                const read: Read = opened ? (after[asked.length] ?? 'out') : 'rows';
                if (opened) asked.push(read);
                if (read === 'out') return new Promise(() => {});
                return Promise.resolve(read === 'none' ? null : held(went2)(Date.now(), pledges));
            }
            return base(name, args);
        };
        const pledge = async () => {
            const amount = host.querySelector('input[aria-label="Pledge amount"]') as HTMLInputElement;
            expect(amount, 'the pledge box').toBeTruthy();
            await act(async () => {
                const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
                set.call(amount, '25');
                amount.dispatchEvent(new Event('input', { bubbles: true }));
            });
            await settle(2);
            await click(byId('pledge-confirm'), 'Pledge');
        };

        // Pledge 1, answered.
        await renderScreen();
        await pledge();
        expect(alerts.said).toContain('Pledge Successful! 🌱');
        alerts.said.length = 0;

        // The screen is left, and the project opened again: a fresh mount, as after a restart.
        act(() => root.unmount());
        root = createRoot(host);
        opened = true;
        await renderScreen();
        expect(byId('pledge-held')).toBeNull();

        // Pledge 2 of the same amount: its answer is lost.
        await pledge();
        await settle();
        expect(asked.length, 'reads of the node\'s Ledger after it opened again').toBe(reads);
        if (want === 'notThere') {
            // Red if pledge 1's row reads as pledge 2 (the screen knew none of the member's rows at the press).
            expect(alerts.said).not.toContain('Pledge Successful! 🌱');
            expect(byId('pledge-not-there')?.textContent).toBe(NOT_THERE);
            expect(byId('pledge-held')).toBeNull();
            expect(pledges).toBe(2);
        } else if (want === 'went') {
            expect(alerts.said).toContain('Pledge Successful! 🌱');
            expect(byId('pledge-not-there')).toBeNull();
            expect(pledges).toBe(2);
        } else {
            // No read answered, so pledge 2 never went to the node: nothing to hold, and the words say nothing was sent.
            expect(pledges).toBe(1);
            expect(alerts.said).toEqual(['Pledge Failed', NOT_READ]);
            expect(byId('pledge-held')).toBeNull();
        }
    });
});
