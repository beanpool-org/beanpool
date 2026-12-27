// @vitest-environment jsdom
/**
 * The phone's Commons card draws core's lines (enterpriseCardView, design §4.3), in core's order, and adds no words of its
 * own but the enterprise's name. The web's twin is apps/pwa/src/components/EnterpriseCard.lines.test.tsx. And Decide's
 * one row to the polls: the open ones this phone holds, without blocked members', opening the Market on Polls.
 *
 * The harness is commons-enterprises-render.test.ts's: React Native's host components are plain tags.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Module from 'node:module';
import { act, createElement, forwardRef, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const pushed = vi.hoisted(() => [] as unknown[]);
const alerts = vi.hoisted(() => ({ said: [] as string[] }));

vi.mock('react-native', () => {
    const roles: Record<string, string> = { header: 'heading', button: 'button', link: 'link', radio: 'radio', alert: 'alert', radiogroup: 'radiogroup' };
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, accessibilityRole, testID, placeholder, value, onChangeText, disabled } = props;
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress && !disabled) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {}, nativeEvent: {} }); };
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityRole && roles[accessibilityRole]) attrs.role = roles[accessibilityRole];
        if (placeholder) attrs.placeholder = placeholder;
        return createElement(tag, attrs, children);
    };
    const listener = () => ({ remove() {} });
    const FlatList = forwardRef(function FlatList(props: Record<string, any>, _ref) {
        const { data = [], renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent } = props;
        return createElement('div', null,
            ListHeaderComponent ?? null,
            data.length
                ? data.map((item: unknown, index: number) => createElement(Fragment, { key: keyExtractor ? keyExtractor(item, index) : index }, renderItem({ item, index })))
                : (ListEmptyComponent ?? null));
    });
    return {
        Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
        Image: el('img'),
        Dimensions: { get: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }) },
        View: el('div'), Text: el('span'), Pressable: el('button'), ScrollView: el('div'), TextInput: el('input'),
        TouchableOpacity: el('button'), TouchableWithoutFeedback: el('div'), SafeAreaView: el('div'), KeyboardAvoidingView: el('div'),
        ActivityIndicator: () => createElement('span', { 'data-spinner': 'true' }),
        FlatList, RefreshControl: () => null,
        Modal: ({ visible, children }: { visible: boolean; children?: unknown }) => (visible ? createElement('div', { 'data-modal': 'true' }, children as any) : null),
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {}, flatten: (s: unknown) => s },
        Alert: { alert: (title: string, body?: string) => { alerts.said.push(title); if (body) alerts.said.push(body); } },
        Share: { share: async () => ({}) },
        Linking: { openURL: async () => {}, openSettings: async () => {} },
        DeviceEventEmitter: { addListener: listener, emit() {} },
        AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
        AccessibilityInfo: { announceForAccessibility: () => {}, isScreenReaderEnabled: async () => false, addEventListener: () => ({ remove() {} }) },
        Keyboard: { addListener: listener, dismiss() {} },
        LayoutAnimation: { configureNext() {}, Presets: {}, create: () => ({}) },
        I18nManager: { getConstants: () => ({ localeIdentifier: 'en_US' }), allowRTL: () => {}, forceRTL: () => {} },
        NativeModules: {},
        useWindowDimensions: () => ({ width: 320, height: 569, scale: 1.5, fontScale: 1.3 }),
    };
});
vi.mock('expo-router', async () => {
    const { useEffect } = await import('react');
    return {
        router: { push: (to: unknown) => pushed.push(to), navigate() {}, replace() {}, back() {}, setParams() {}, canGoBack: () => true },
        useFocusEffect: (cb: () => void | (() => void)) => useEffect(() => cb(), [cb]),
        useLocalSearchParams: () => ({}),
        useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
        ErrorBoundary: () => null,
    };
});
const store = vi.hoisted(() => ({ map: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => store.map.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { store.map.set(k, v); }),
        removeItem: vi.fn(async (k: string) => { store.map.delete(k); }),
        getAllKeys: vi.fn(async () => [...store.map.keys()]),
        multiRemove: vi.fn(async (keys: string[]) => { keys.forEach((k) => store.map.delete(k)); }),
    },
}));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: ({ name }: { name: string }) => createElement('i', { 'data-icon': name }) }));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-image-picker', () => ({ launchImageLibraryAsync: async () => ({ canceled: true, assets: [] }) }));
vi.mock('expo-image-manipulator', () => ({ manipulateAsync: async () => ({}), SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children?: unknown }) => createElement('div', null, children as any),
}));
vi.mock('react-native-keyboard-controller', () => {
    const pass = ({ children }: { children?: unknown }) => createElement('div', null, children as any);
    return { KeyboardAvoidingView: pass, KeyboardAwareScrollView: pass, KeyboardController: { dismiss: async () => {} }, useKeyboardState: () => false };
});
vi.mock('expo-crypto', () => ({ randomUUID: () => 'a-uuid', getRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors } = await import('../../constants/colors');
    return {
        useTheme: () => ({ theme: 'light', colors: lightColors, themePreference: 'light', setThemePreference() {}, patternEnabled: false, setPatternEnabled() {} }),
        useStyles: (make: (t: { theme: string; colors: unknown; patternEnabled: boolean }) => unknown) => make({ theme: 'light', colors: lightColors, patternEnabled: false }),
    };
});
const KEY = 'ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12';
const who = vi.hoisted(() => ({ identity: null as any }));
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => ({ identity: who.identity, setIdentity() {} }) }));
vi.mock('../identity', () => ({ loadIdentity: async () => who.identity }));
vi.mock('../nodes', () => ({ getSavedNodes: async () => [] }));

// What the node says, as the cases set it: a local community with enterprises and Decisions on.
const LOCAL = { beans: true, escrow: true, enterprises: true, decisions: true };
const node = vi.hoisted(() => ({
    treasuries: [] as any[],
    getTreasuries: null as any,
    createDecision: null as any,
}));
vi.mock('../use-reader-features', () => ({
    useReaderFeatures: () => ({ node: LOCAL, reader: null, effective: LOCAL, known: true }),
}));
vi.mock('../use-node-profile', () => ({ useNodeProfile: () => ({ profile: 'local', features: LOCAL }) }));
const polls = vi.hoisted(() => ({ list: [] as any[], blocked: [] as string[] }));
vi.mock('../blocklist', () => ({ getBlockedUsers: async () => polls.blocked, BLOCKLIST_UPDATED_EVENT: 'blocklist' }));
vi.mock('../db', () => ({
    getPosts: async () => polls.list,
    getBalance: async () => ({ earnedCredit: 5, commons: 800 }),
    getTreasuries: (...args: unknown[]) => node.getTreasuries(...args),
    getDecisions: async () => ({ decisions: [], myPoolVoting: { voiceCredits: 4, hasCompletedTrade: true }, canPropose: true }),
    getAllCommunityMembers: async () => [{ publicKey: 'd'.repeat(64), callsign: 'Dave' }],
    fetchGroups: async () => [],
    fetchYourGroups: async () => [],
    castDecisionVote: async () => ({ success: true }),
    createDecision: (...args: unknown[]) => node.createDecision(...args),
}));

// Shared with other screens, and not what this checks: stand-ins.
vi.mock('../../components/YourGroupsPane', () => ({
    YourGroupsRows: () => null, YourGroupsLoading: () => null, YourGroupsError: () => null,
    useCreateGroupFlow: () => ({ open() {}, modal: null }),
}));
vi.mock('../../components/useYourGroups', () => ({
    useYourGroups: () => ({ items: [], error: null, refresh() {} }),
    yourGroupsStore: { refresh() {} },
}));
vi.mock('../../components/GroupDetailModal', () => ({ GroupDetailModal: () => null }));
vi.mock('../../components/MemberAvatar', () => ({
    MemberAvatar: ({ pubkey, avatarUrl }: { pubkey: string; avatarUrl?: string | null }) =>
        createElement('span', { 'data-avatar': 'true', 'data-pubkey': pubkey, 'data-avatar-url': avatarUrl ?? '' }),
}));
vi.mock('../../components/showcase/LocalCommunityMark', () => ({
    LocalCommunityMark: () => null,
    ExampleHeader: () => null,
    LocalCommunitySheet: () => null,
}));

import { beans, enterpriseCardView, pollsOpenLine } from '@beanpool/core';
import { LanguageProvider } from '../../components/LanguageProvider';
import ProjectsScreen from '../../app/(tabs)/projects';
import { EnterpriseCard } from '../../components/EnterpriseCard';
import { POLLS_HREF } from '../home-cards';

const NOW = Date.parse('2026-12-27T09:00:00.000Z');
const base = {
    publicKey: 'e'.repeat(64), name: 'Tool Library', callsign: 'toollibrary', purpose: 'Share tools across town',
    balance_c: 0, creditLine_c: 0, liveOffers: 2, goalAmount_c: null, currentAmount_c: null, lifecycle: 'ongoing', status: 'active', paused: false,
    keepers: [{ pubkey: 'k1', callsign: 'keeper1', role: 'lead' }], deadlineAt: null,
};
const CASES: Array<[string, any]> = [
    ['zero', base],
    ['owed', { ...base, balance_c: beans(5) }],
    ['owing', { ...base, balance_c: -beans(5) }],
    ['funded', { ...base, lifecycle: 'bounded', goalAmount_c: beans(100), currentAmount_c: beans(100), status: 'completed', earnedSurplus_c: beans(3) }],
    ['paused', { ...base, paused: true }],
    ['raising', { ...base, lifecycle: 'bounded', goalAmount_c: beans(500), currentAmount_c: beans(200), deadlineAt: new Date(NOW + 3 * 86400000).toISOString() }],
];

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    pushed.length = 0;
    polls.list = [];
    polls.blocked = [];
    store.map.clear();
    store.map.set('beanpool_anchor_url', 'https://riverside.example');
    who.identity = { publicKey: KEY, privateKey: 'me-priv', callsign: 'Me' };
    node.getTreasuries = vi.fn(async () => []);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

const settle = async (n = 10) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const draw = async (el: any) => {
    await act(async () => { root.render(createElement(LanguageProvider as any, { deviceTags: ['en-US'], initial: 'en' }, el) as any); });
    await settle();
};

describe("the phone's Commons card draws core's lines and no others", () => {
    it.each(CASES)('%s', async (_name, item) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(NOW);
        const view = enterpriseCardView(item, NOW);
        await draw(createElement(EnterpriseCard, { item }));

        const drawn = Array.from(host.querySelectorAll('[data-testid^="enterprise-line-"]'))
            .map(n => `${n.getAttribute('data-testid')!.replace('enterprise-line-', '')}: ${n.textContent}`);
        expect(drawn).toEqual(view.lines.map(l => `${l.id}: ${l.text}`));
        expect(Array.from(host.querySelectorAll('[data-testid^="enterprise-badge-"]')).map(n => n.textContent)).toEqual(view.badges.map(b => b.text));

        // Name, badges, then each line (a row's label, in capitals, before its figure; the hourglass is a mark): nothing else.
        const [meta, ...rest] = view.lines;
        const words = [item.name, ...view.badges.map(b => b.text), meta.text,
            ...rest.map(l => (l.label ?? '').toUpperCase() + (l.id === 'deadline' ? '⏳ ' : '') + l.text)];
        expect(host.textContent!.replace(/\s+/g, '')).toBe(words.join('').replace(/\s+/g, ''));
    });
});

describe("Decide points to the open polls and lists none", () => {
    const poll = (id: string, ms: number, author = 'a'.repeat(64)) =>
        ({ id, type: 'poll', status: 'active', author_pubkey: author, pollClosesAt: new Date(Date.now() + ms).toISOString() });

    const openDecide = async () => {
        await draw(createElement(ProjectsScreen));
        await act(async () => { (host.querySelector('[aria-label="Decide Section"]') as HTMLElement).click(); });
        await settle(6);
    };

    it('one row counts the open ones, without a blocked member\'s, and opens the Market on Polls', async () => {
        polls.blocked = ['b'.repeat(64)];
        polls.list = [poll('one', 60_000), poll('two', 60_000), poll('closed', -60_000), poll('blocked', 60_000, 'b'.repeat(64))];
        await openDecide();
        const row = host.querySelector('[data-testid="decide-polls"]') as HTMLElement;
        expect(row.textContent).toBe(pollsOpenLine(2));
        await act(async () => { row.click(); });
        expect(pushed).toContainEqual(POLLS_HREF);
    });

    it('no row when no poll is open', async () => {
        polls.list = [poll('closed', -60_000)];
        await openDecide();
        expect(host.querySelector('[data-testid="decide-polls"]')).toBeNull();
    });
});
