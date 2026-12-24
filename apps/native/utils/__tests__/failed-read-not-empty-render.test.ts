// @vitest-environment jsdom
/**
 * A failed read is not an empty list (B4 of the 23 Dec 2026 sweep: S7 = P43, P44, P22), on the phone.
 *
 * The invariant: a read that did not answer is never drawn as its empty state ("No others yet", "No open decisions right
 * now", "Nothing here yet", "You currently have no blocked users."), and the Commons pool is never drawn as 0 while it is
 * not known. The screen says it couldn't reach the community (or read Learn), with Try again, and keeps what it had.
 *
 * One table: each row makes one read fail, opens the screen where that read shows, and checks that the empty state is
 * absent and the failed line present. The Commons and Learn are app/(tabs)/projects.tsx and app/learn.tsx rendered for
 * real (the harness of commons-enterprises-render.test.ts and learn-render.test.ts); the blocked list's row reads the
 * real utils/blocklist.ts over storage that fails (Settings draws "no blocked users" only from an answer it returned).
 * The control rows answer with nothing, so the empty states the rows look for are shown when they are true.
 * The web's table is apps/pwa/src/pages/FailedReadNotEmpty.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Module from 'node:module';
import { act, createElement, forwardRef, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };
(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('react-native', () => {
    const el = (tag: string) => function Host(props: Record<string, any>) {
        const { children, onPress, accessibilityLabel, accessibilityRole, testID, placeholder, value, onChangeText, disabled } = props;
        const attrs: Record<string, unknown> = {};
        if (testID) attrs['data-testid'] = testID;
        if (onPress && !disabled) attrs.onClick = (e: { stopPropagation(): void }) => { e.stopPropagation(); onPress({ stopPropagation() {}, nativeEvent: {} }); };
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityRole) attrs['data-role'] = accessibilityRole;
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
        Alert: { alert: () => {} },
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
const router = vi.hoisted(() => ({ push() {}, navigate() {}, replace() {}, back() {}, setParams() {}, canGoBack: () => true }));
vi.mock('expo-router', async () => {
    const { useEffect } = await import('react');
    return {
        router,
        useRouter: () => router,
        useFocusEffect: (cb: () => void | (() => void)) => useEffect(() => cb(), [cb]),
        useLocalSearchParams: () => ({}),
        useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
        ErrorBoundary: () => null,
    };
});
const store = vi.hoisted(() => ({ map: new Map<string, string>(), failReads: false }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => { if (store.failReads) throw new Error('storage is gone'); return store.map.get(k) ?? null; }),
        setItem: vi.fn(async (k: string, v: string) => { store.map.set(k, v); }),
        removeItem: vi.fn(async (k: string) => { store.map.delete(k); }),
        getAllKeys: vi.fn(async () => [...store.map.keys()]),
        multiRemove: vi.fn(async (keys: string[]) => { keys.forEach((k) => store.map.delete(k)); }),
    },
}));
vi.mock('expo-secure-store', () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6, getItemAsync: vi.fn(async () => null), setItemAsync: vi.fn(async () => {}), deleteItemAsync: vi.fn(async () => {}) }));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: ({ name }: { name: string }) => createElement('i', { 'data-icon': name }) }));
vi.mock('expo-status-bar', () => ({ StatusBar: () => null }));
vi.mock('expo-image-picker', () => ({ launchImageLibraryAsync: async () => ({ canceled: true, assets: [] }) }));
vi.mock('expo-image-manipulator', () => ({ manipulateAsync: async () => ({}), SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'a-uuid', getRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('react-native-keyboard-controller', () => {
    const pass = ({ children }: { children?: unknown }) => createElement('div', null, children as any);
    return { KeyboardAvoidingView: pass, KeyboardAwareScrollView: pass, KeyboardController: { dismiss: async () => {} }, useKeyboardState: () => false };
});
vi.mock('../../components/AuthorCard', () => ({ AuthorCard: () => null, useMemberRating: () => ({ average: null, count: 0 }) }));
vi.mock('../../components/PhotoCarousel', () => ({ PhotoCarousel: () => null }));
vi.mock('../../components/ReportReasonBox', () => ({ ReportReasonBox: () => null }));
vi.mock('../../components/chat/ChatPhoto', () => ({ ChatPhotoViewer: () => null }));
vi.mock('expo-modules-core', () => ({ requireNativeModule: vi.fn(() => ({})), requireOptionalNativeModule: vi.fn(() => null), EventEmitter: vi.fn(() => ({})), NativeModulesProxy: {} }));
vi.mock('react-native-safe-area-context', () => ({
    useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: ({ children }: { children?: unknown }) => createElement('div', null, children as any),
}));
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
vi.mock('../nodes', () => ({ getSavedNodes: async () => [], isGuestNode: async () => false }));
vi.mock('../node-post', () => ({
    anchorUrl: vi.fn(async () => 'https://riverside.example'),
    signedGet: vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })),
    signedPost: vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })),
}));

// A local community with enterprises and Decisions on; Learn live.
const LOCAL = { beans: true, escrow: true, enterprises: true, decisions: true, knowledge: true };
vi.mock('../use-reader-features', () => ({ useReaderFeatures: () => ({ node: LOCAL, reader: null, effective: LOCAL, known: true }) }));
vi.mock('../use-node-profile', () => ({ useNodeProfile: () => ({ profile: 'local', features: LOCAL }) }));
vi.mock('../use-learn-mode', () => ({ useLearnMode: () => 'live' }));
vi.mock('../../components/learn/useLearnWriter', () => ({ useLearnWriter: () => ({ checks: false, waiting: 0 }), readMyDrafts: vi.fn(async () => null) }));

/** The reads, as each row sets them: each answers with nothing unless the row makes it fail. */
const reads = vi.hoisted(() => ({ fail: new Set<string>() }));
const unreachable = (name: string) => { throw new Error(`${name}: the community didn't answer`); };
vi.mock('../db', () => ({
    getBalance: async () => { if (reads.fail.has('getBalance')) unreachable('getBalance'); return { earnedCredit_c: 500, commons_c: 12345 }; },
    getTreasuries: async () => { if (reads.fail.has('getTreasuries')) unreachable('getTreasuries'); return []; },
    getDecisions: async () => { if (reads.fail.has('getDecisions')) unreachable('getDecisions'); return { decisions: [], myPoolVoting: null, canPropose: true }; },
    getAllCommunityMembers: async () => [],
    // The groups fall back to the phone's own copy when the community can't be asked, and say so (onStale).
    fetchGroups: async (_filter: unknown, opts?: { onStale?: () => void }) => { if (reads.fail.has('fetchGroups')) opts?.onStale?.(); return []; },
    fetchYourGroups: async () => [],
    getKnowledgePosts: async () => { if (reads.fail.has('getKnowledgePosts')) unreachable('getKnowledgePosts'); return []; },
    getKnowledgePost: async () => null,
    signedGet: async () => { throw new Error('offline'); },
}));

// Shared with other screens, and not what this checks: stand-ins.
vi.mock('../../components/YourGroupsPane', () => ({
    YourGroupsRows: () => null, YourGroupsLoading: () => null, YourGroupsError: () => null,
    useCreateGroupFlow: () => ({ open() {}, modal: null }),
}));
vi.mock('../../components/useYourGroups', () => ({ useYourGroups: () => ({ items: [], error: null, refresh() {} }), yourGroupsStore: { refresh() {} } }));
vi.mock('../../components/GroupDetailModal', () => ({ GroupDetailModal: () => null }));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: () => createElement('span', { 'data-avatar': 'true' }) }));
vi.mock('../../components/showcase/LocalCommunityMark', () => ({
    LocalCommunityMark: () => null,
    ExampleHeader: () => null,
    LocalCommunitySheet: () => null,
    SHEET_ROUTES: { start: '/start-community', nearYou: '/find-community' },
    markTone: () => ({ fg: '#000', bg: '#fff', border: '#000' }),
}));
vi.mock('../../components/ListPhoto', () => ({ ListPhoto: ({ fallback }: any) => createElement('div', null, fallback) }));
vi.mock('../../components/signed-request-lines', () => ({ signedRequestWords: (m: string) => m }));

import ProjectsScreen from '../../app/(tabs)/projects';
import LearnScreen from '../../app/learn';
import { announceAccountOnPhone } from '../account-on-phone';
import { getBlockedPeople } from '../blocklist';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    store.map.clear();
    store.failReads = false;
    store.map.set('beanpool_anchor_url', 'https://riverside.example');
    who.identity = { publicKey: KEY, privateKey: 'me-priv', callsign: 'Me' };
    reads.fail.clear();
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const settle = async (n = 10) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const text = () => host.textContent ?? '';
const q = (id: string) => host.querySelector(`[data-testid="${id}"]`);
async function open(screen: 'commons-groups' | 'commons-decide' | 'learn') {
    await act(async () => { root.render(createElement((screen === 'learn' ? LearnScreen : ProjectsScreen) as any) as any); });
    await settle();
    if (screen === 'commons-groups') {
        const groups = host.querySelector('[aria-label="Groups Section"]') as HTMLElement;
        await act(async () => { groups.click(); });
        await settle(4);
    }
}

type Row = {
    name: string;
    fail: string[];
    screen: 'commons-groups' | 'commons-decide' | 'learn';
    never: string[];
    says: string;
    words: string;
    /** The voice credits card's figure, where the row checks it: a dash, never 0, while Decisions are not read. */
    credits?: string;
};
const REACH = "Couldn't reach your community. Check your connection and try again.";
const ROWS: Row[] = [
    { name: 'Commons, enterprises (S7 = P43): getTreasuries fails, never "No others yet"', fail: ['getTreasuries'], screen: 'commons-groups', never: ['No others yet'], says: 'commons-find-failed', words: REACH },
    { name: 'Commons, groups (S7): only the phone\'s copy answered, never "No others yet"', fail: ['fetchGroups'], screen: 'commons-groups', never: ['No others yet'], says: 'commons-find-failed', words: REACH },
    { name: 'Commons, Decide (S7): getDecisions fails, never "No open decisions right now"', fail: ['getDecisions'], screen: 'commons-decide', never: ['No open decisions right now'], says: 'decide-failed', words: REACH, credits: '—' },
    { name: 'Learn (P44): the copy will not open, never "Nothing here yet"', fail: ['getKnowledgePosts'], screen: 'learn', never: ['Nothing here yet'], says: 'learn-failed', words: "Couldn't load Learn. Check your connection and try again." },
];

describe('a failed read is not an empty list, on the phone (B4)', () => {
    it.each(ROWS)('$name', async (row) => {
        row.fail.forEach((r) => reads.fail.add(r));
        await open(row.screen);
        const failed = q(row.says);
        expect(failed, row.says).not.toBeNull();
        expect(failed!.textContent).toContain(row.words);
        expect(failed!.textContent).toContain('Try again');
        for (const words of row.never) expect(text(), words).not.toContain(words);
        if (row.credits !== undefined) expect(q('voice-credits-card')?.textContent).toContain(row.credits);
    });

    it('Commons, the pool (S7): getBalance fails, so the pool card shows a dash, never 0', async () => {
        reads.fail.add('getBalance');
        await open('commons-groups');
        expect(q('commons-pool-unknown')?.textContent).toBe('—');
    });

    it('Settings, blocked members (P22): a phone copy that will not open is an error to say, never "no blocked users" ([])', async () => {
        announceAccountOnPhone(KEY);
        store.failReads = true;
        await expect(getBlockedPeople()).rejects.toThrow();
        store.failReads = false;
        expect(await getBlockedPeople()).toEqual([]);
    });

    it('control: every read answers with nothing, so the real empty states show and nothing says it failed', async () => {
        await open('commons-groups');
        expect(text()).toContain('No others yet');
        expect(q('commons-find-failed')).toBeNull();
        expect(q('commons-pool-unknown')).toBeNull();
        act(() => root.unmount());
        root = createRoot(host);
        await open('commons-decide');
        expect(text()).toContain('No open decisions right now');
        expect(q('decide-failed')).toBeNull();
        act(() => root.unmount());
        root = createRoot(host);
        await open('learn');
        expect(text()).toContain('Nothing here yet');
        expect(q('learn-failed')).toBeNull();
    });
});
