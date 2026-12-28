// @vitest-environment jsdom
/**
 * Never a dead end, screen by screen (DESIGN-global-members-by-area §2.4, #1792, slice M2): People → Community, New
 * message, the chats list, Your deals and the public profile rendered for real at the floor's window (320 × 569 dp, text at
 * 1.3×), in the real light and dark palettes, online and offline, on a community that says `membersOnDemand`.
 *
 * The phone's own utils/db runs on its real schema in an in-memory SQLite (as pillar-sync-members-on-demand.test.ts), so
 * the chats and deals rows come from the real queries with no card held; the node is a fetch stand-in that answers the
 * three small forms of `/api/members` (`keys=`, `q=`, `lat&lng&limit=`) and records every request; offline, every request
 * fails as a phone with no network does. React Native's host components are plain tags carrying their accessibility props
 * and flattened style (as showcase-render.test.ts), so what is checked is the tree, its words, the requests it makes, and
 * the text-fit arithmetic below — nothing here draws a frame (the emulator check is separate).
 *
 * Each screen: (a) a card held shows what it shows today; (b) no card and online, the name within one request by key;
 * (c) no card and offline, the key's first 8 characters (or the name the caller passed) and a profile that says "Connect
 * to see more", never a spinner that never ends; (d) never a `membersComplete` delete — no screen asks the node for the
 * whole directory and no card is removed. Every empty state is worded as §2.3 says, never "Loading" for a list that won't.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
// The shipped pictures' requires (utils/bundled-avatars.ts, through MemberAvatar and the picture sheet) load as a number.
vi.hoisted(() => {
    const Loader = (process as any).getBuiltinModule('node:module');
    Loader._extensions['.jpg'] = (m: { exports: unknown }) => { m.exports = 1; };
});
import Module from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { act, createElement, Fragment, useEffect, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

(globalThis as any).__DEV__ = false;
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(Module as any)._extensions['.png'] = (m: { exports: unknown }) => { m.exports = 1; };

const { FONT_SCALE, WINDOW } = vi.hoisted(() => ({ FONT_SCALE: 1.3, WINDOW: { width: 320, height: 569, scale: 1.5, fontScale: 1.3 } }));
/** The screens' DeviceEventEmitter listeners, so a test can fire one (a sync finishing); `emit` from the code stays a no-op. */
const events = vi.hoisted(() => {
    const listeners = new Map<string, Set<() => void>>();
    return {
        listeners,
        addListener: (name: string, fn: () => void) => {
            if (!listeners.has(name)) listeners.set(name, new Set());
            listeners.get(name)!.add(fn);
            return { remove: () => { listeners.get(name)?.delete(fn); } };
        },
        fire: (name: string) => { for (const fn of [...(listeners.get(name) ?? [])]) fn(); },
    };
});

vi.mock('react-native', () => {
    const roles: Record<string, string> = { header: 'heading', button: 'button', link: 'link' };
    const flat = (style: unknown) => Object.assign({}, ...[style].flat(5).filter(s => s && typeof s === 'object'));
    const el = (tag: string) => (props: Record<string, any>) => {
        const { children, onPress, accessibilityLabel, accessibilityRole, testID, numberOfLines, disabled, value, onChangeText, allowFontScaling, adjustsFontSizeToFit } = props;
        const attrs: Record<string, unknown> = {};
        if (onPress && !disabled) attrs.onClick = (e: Event) => { e.stopPropagation(); onPress({ stopPropagation() {} }); };
        if (onChangeText) { attrs.onChange = (e: { target: { value: string } }) => onChangeText(e.target.value); attrs.value = value ?? ''; }
        if (accessibilityLabel) attrs['aria-label'] = accessibilityLabel;
        if (accessibilityRole && roles[accessibilityRole]) attrs.role = roles[accessibilityRole];
        if (testID) attrs['data-testid'] = testID;
        if (numberOfLines) attrs['data-lines'] = String(numberOfLines);
        if (allowFontScaling === false) attrs['data-noscale'] = 'true';
        if (adjustsFontSizeToFit) attrs['data-fit'] = 'true';
        const st = typeof props.style === 'function' ? props.style({ pressed: false }) : props.style;
        attrs['data-style'] = JSON.stringify(flat(st));
        if (tag === 'input') attrs.placeholder = props.placeholder;
        return createElement(tag, attrs, typeof children === 'function' ? children({ pressed: false }) : children);
    };
    const asNode = (c: unknown): ReactNode => (typeof c === 'function' ? createElement(c as any) : (c as ReactNode));
    const FlatList = ({ data, renderItem, keyExtractor, ListHeaderComponent, ListEmptyComponent, ListFooterComponent, style, contentContainerStyle }: Record<string, any>) =>
        createElement('div', { 'data-list': 'true', 'data-style': JSON.stringify(flat([style, contentContainerStyle])) },
            asNode(ListHeaderComponent),
            (data ?? []).length
                ? (data as unknown[]).map((item, index) => createElement(Fragment, { key: keyExtractor ? keyExtractor(item, index) : String(index) }, renderItem({ item, index })))
                : asNode(ListEmptyComponent),
            asNode(ListFooterComponent));
    class Value { constructor(public v: number) {} setValue(v: number) { this.v = v; } interpolate() { return 0; } }
    const anim = () => ({ start: (cb?: () => void) => cb?.(), stop: () => {} });
    return {
        Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
        View: el('div'), Text: el('span'), Pressable: el('button'), TouchableOpacity: el('button'), ScrollView: el('div'),
        TextInput: el('input'), Image: el('img'), Switch: el('button'), SafeAreaView: el('div'), KeyboardAvoidingView: el('div'),
        ActivityIndicator: () => createElement('span', { 'data-spinner': 'true' }),
        RefreshControl: () => null,
        FlatList, SectionList: FlatList,
        Modal: ({ visible, children }: { visible: boolean; children?: ReactNode }) => (visible ? createElement('div', { 'data-modal': 'true' }, children) : null),
        Animated: { View: el('div'), Text: el('span'), FlatList, Value, add: () => new Value(0), multiply: () => new Value(0), diffClamp: () => new Value(0), timing: anim, spring: anim, loop: anim, sequence: anim, parallel: anim, event: () => () => {}, createAnimatedComponent: (c: unknown) => c },
        StyleSheet: { create: (s: unknown) => s, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {}, flatten: flat },
        Dimensions: { get: () => WINDOW, addEventListener: () => ({ remove() {} }) },
        useWindowDimensions: () => WINDOW,
        PixelRatio: { getFontScale: () => FONT_SCALE, get: () => 1.5 },
        AccessibilityInfo: { isReduceMotionEnabled: async () => true, isScreenReaderEnabled: async () => false, announceForAccessibility: () => {}, addEventListener: () => ({ remove() {} }) },
        AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
        DeviceEventEmitter: { addListener: events.addListener, emit: () => {} },
        Keyboard: { dismiss: () => {}, addListener: () => ({ remove() {} }) },
        Alert: { alert: vi.fn() },
        Share: { share: vi.fn(async () => ({})) },
        Linking: { openURL: vi.fn(async () => {}) },
        I18nManager: { isRTL: false },
    };
});
const nav = vi.hoisted(() => ({ params: {} as Record<string, string>, pushed: [] as unknown[], focus: undefined as undefined | (() => void) }));
vi.mock('expo-router', () => ({
    router: { push: (to: unknown) => nav.pushed.push(to), navigate: (to: unknown) => nav.pushed.push(to), replace: (to: unknown) => nav.pushed.push(to), back: () => {}, setParams: () => {}, canGoBack: () => true },
    useLocalSearchParams: () => nav.params,
    useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true, setOptions: () => {} }),
    useFocusEffect: (cb: () => void | (() => void)) => {
        nav.focus = () => cb();
        useEffect(() => cb() ?? undefined, [cb]);
    },
    ErrorBoundary: () => null,
    Link: ({ children }: { children?: ReactNode }) => children,
}));
vi.mock('react-native-safe-area-context', () => ({
    SafeAreaView: ({ children }: { children?: ReactNode }) => createElement('div', null, children),
    useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('react-native-keyboard-controller', () => ({
    KeyboardAvoidingView: ({ children }: { children?: ReactNode }) => createElement('div', null, children),
    KeyboardAwareScrollView: ({ children }: { children?: ReactNode }) => createElement('div', null, children),
    useKeyboardState: (pick: (s: { height: number; isVisible: boolean }) => unknown) => pick({ height: 0, isVisible: false }),
}));
vi.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: ({ name }: { name: string }) => createElement('i', { 'data-icon': name }) }));
vi.mock('expo-image', () => ({ Image: () => createElement('img') }));
vi.mock('react-native-qrcode-svg', () => ({ default: () => createElement('div', { 'data-qr': 'true' }) }));
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn(async () => true) }));
vi.mock('expo-local-authentication', () => ({}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'test-uuid', getRandomBytes: (n: number) => new Uint8Array(n) }));
vi.mock('expo-secure-store', () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6, AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 3, getItemAsync: vi.fn(async () => null), setItemAsync: vi.fn(async () => {}), deleteItemAsync: vi.fn(async () => {}) }));
vi.mock('expo-file-system/legacy', () => ({
    cacheDirectory: '/tmp/cache/', getInfoAsync: vi.fn(async () => ({ exists: false })), makeDirectoryAsync: vi.fn(async () => {}), writeAsStringAsync: vi.fn(async () => {}),
}));
vi.mock('expo-constants', () => ({ default: { expoConfig: undefined } }));
vi.mock('expo-image-manipulator', () => ({ manipulateAsync: vi.fn(), SaveFormat: { JPEG: 'jpeg' } }));
// A locked group chat's photo button (GroupChatView): nothing here picks one.
vi.mock('expo-image-picker', () => ({ requestCameraPermissionsAsync: vi.fn(), launchCameraAsync: vi.fn(), launchImageLibraryAsync: vi.fn() }));
vi.mock('expo-apple-authentication', () => ({}));
vi.mock('expo-web-browser', () => ({ openAuthSessionAsync: vi.fn(), maybeCompleteAuthSession: () => {} }));
vi.mock('expo-linking', () => ({ createURL: (p: string) => `beanpool://${p}`, openURL: vi.fn() }));
vi.mock('expo-haptics', () => ({ impactAsync: vi.fn(async () => {}), notificationAsync: vi.fn(async () => {}), selectionAsync: vi.fn(async () => {}), ImpactFeedbackStyle: {}, NotificationFeedbackType: {} }));
vi.mock('expo-system-ui', () => ({ setBackgroundColorAsync: vi.fn(async () => {}) }));
vi.mock('expo-navigation-bar', () => ({ setBackgroundColorAsync: vi.fn(async () => {}), setButtonStyleAsync: vi.fn(async () => {}) }));

// The phone's database: the real utils/db on its real schema, in memory.
const sql = new DatabaseSync(':memory:');
const sqlParams = (p: unknown) => (p === undefined ? [] : Array.isArray(p) ? p : [p]) as any[];
// A read the test holds back: one whose statement matches `match` answers `ms` late (a slow phone's disk), or, with a
// `gate` (holdReads), only once the test opens it.
const slowRead: { match: RegExp | null; ms: number; gate: Promise<void> | null } = { match: null, ms: 0, gate: null };
/** Holds every read matching `match` until the returned function is called: no wall-clock race on a slow runner. */
function holdReads(match: RegExp): () => void {
    let open!: () => void;
    slowRead.match = match;
    slowRead.gate = new Promise<void>(r => { open = r; });
    return open;
}
const adapter = {
    runAsync: async (q: string, p?: unknown) => { const r = sql.prepare(q).run(...sqlParams(p)); return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) }; },
    execAsync: async (q: string) => { sql.exec(q); },
    getAllAsync: async (q: string, p?: unknown) => {
        if (slowRead.match?.test(q)) await (slowRead.gate ?? new Promise(r => setTimeout(r, slowRead.ms)));
        return sql.prepare(q).all(...sqlParams(p));
    },
    getFirstAsync: async (q: string, p?: unknown) => sql.prepare(q).get(...sqlParams(p)) ?? null,
    closeAsync: async () => {},
    withTransactionAsync: async (cb: () => Promise<void>) => { await cb(); },
};
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn(async () => adapter) }));
const mem = vi.hoisted(() => ({ store: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: vi.fn(async (k: string) => mem.store.get(k) ?? null),
        setItem: vi.fn(async (k: string, v: string) => { mem.store.set(k, String(v)); }),
        removeItem: vi.fn(async (k: string) => { mem.store.delete(k); }),
        getAllKeys: vi.fn(async () => [...mem.store.keys()]),
        multiGet: vi.fn(async (ks: string[]) => ks.map(k => [k, mem.store.get(k) ?? null])),
        multiRemove: vi.fn(async (ks: string[]) => { ks.forEach(k => mem.store.delete(k)); }),
    },
}));
const OWN = 'e'.repeat(64);
vi.mock('../identity', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    loadIdentity: vi.fn(async () => ({ publicKey: 'e'.repeat(64), privateKey: 'aa', callsign: 'Me' })),
}));
vi.mock('../crypto', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    buildSignedHeaders: vi.fn(async () => ({ 'X-Public-Key': 'e'.repeat(64), 'X-Signature': 'sig', 'X-Timestamp': '1' })),
}));
vi.mock('../nodes', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    getDatabaseFilenameForNode: vi.fn((url: string | null) => (url ? `beanpool_${new URL(url).hostname}.db` : 'beanpool_none.db')),
    addSavedNode: vi.fn(async () => {}),
}));
vi.mock('../canonical-profile', () => ({ getCanonicalProfile: vi.fn(async () => null), saveCanonicalProfile: vi.fn(async () => {}) }));
// Every DM start asks about notifications first (createConversationApi, front doors S3; its own suite is
// notification-permissions-s3): answered at once here, so a DM started from a search doesn't wait on loading the real
// expo-notifications, which outlasted this suite's presses and left the spinner turning (#2524's full run).
// No named line on these screens here (slice N2a draws it in its own suites): the rule answers no.
vi.mock('../notification-permission', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../notification-permission')>()),
    offerNamedLine: vi.fn(async () => false),
}));
// One object, as the provider holds one: a fresh identity each render would re-run every screen's focus effect forever.
const who = vi.hoisted(() => ({ value: { identity: { publicKey: 'e'.repeat(64), callsign: 'Me' } } }));
vi.mock('../../app/IdentityContext', () => ({ useIdentity: () => who.value }));
const theme = vi.hoisted(() => ({ dark: false }));
vi.mock('../../app/ThemeContext', async () => {
    const { lightColors, darkColors } = await import('../../constants/colors');
    const { useMemo } = await import('react');
    const colors = () => (theme.dark ? darkColors : lightColors);
    return {
        useTheme: () => ({ theme: theme.dark ? 'dark' : 'light', colors: colors(), isDark: theme.dark }),
        // Made once per theme, as the real hook keeps them (ThemeContext.tsx useStyles): a table made afresh each render would
        // hide a memo that forgot a dependency (New message's contacts row, PR #3157).
        useStyles: (make: (t: { theme: string; colors: unknown }) => unknown) => useMemo(() => make({ theme: theme.dark ? 'dark' : 'light', colors: colors() }), [theme.dark]),
    };
});
// Which community the phone is on: one that says `membersOnDemand` (the worldwide one) unless a test says otherwise.
// The screens read it through useNodeProfile, the db's syncMessages from the phone's copy (getCachedNodeProfile): one answer.
const community = vi.hoisted(() => ({
    membersOnDemand: true,
    // The worldwide community as it ships also shows its switched-off features from Example Valley (#1852).
    showcase: false,
    // On a real phone useNodeProfile starts null and answers a moment after the screen mounts; held, it answers only when
    // the test calls release(): a gate, never a timer, so a slow runner can't let it in early (review of #1899, B1).
    held: false,
    waiting: new Set<() => void>(),
    release() { this.held = false; for (const open of [...this.waiting]) open(); },
    area: { lat: -28.55, lng: 153.5 } as null | { lat: number; lng: number },
    profile() {
        const on = this.membersOnDemand;
        return {
            profile: on ? 'global' : 'local', checkedAt: new Date().toISOString(),
            features: { beans: !on, escrow: !on, invites: !on, decisions: !on, exampleListings: false, ...(on ? { membersOnDemand: true } : {}), ...(this.showcase ? { showcase: true } : {}) },
        };
    },
}));
vi.mock('../use-node-profile', async () => {
    const React = await import('react');
    const useNodeProfile = () => {
        const [, answered] = React.useReducer((n: number) => n + 1, 0);
        React.useEffect(() => {
            if (!community.held) return;
            community.waiting.add(answered);
            return () => { community.waiting.delete(answered); };
        }, []);
        return community.held ? null : community.profile();
    };
    // The showcase's hooks (#1852, use-reader-features.ts) read the same answer, with `copyRead` once it has come.
    const useNodeProfileState = () => {
        const profile = useNodeProfile();
        return { profile, copyRead: profile !== null };
    };
    return { useNodeProfile, useNodeProfileState };
});
vi.mock('../node-profile', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    getCachedNodeProfile: vi.fn(async () => community.profile()),
    fetchNodeProfile: vi.fn(async () => community.profile()),
}));
vi.mock('../nearby-area', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    readNearbyAreaCopy: vi.fn(async () => (community.area ? { area: community.area } : null)),
}));
vi.mock('../../components/MemberAvatar', () => ({ MemberAvatar: ({ callsign }: { callsign: string }) => createElement('span', { 'data-avatar': callsign }) }));
vi.mock('../../components/PageTitle', () => ({ PageTitle: ({ title }: { title: string }) => createElement('h1', null, title), useTabRetapScrollTop: () => {} }));
vi.mock('../../components/ReviewModal', () => ({ ReviewModal: () => null }));
vi.mock('../../components/ArchetypeQuizModal', () => ({ ArchetypeQuizModal: () => null }));
vi.mock('../../components/ChannelChips', () => ({ ChannelChips: () => null }));
vi.mock('../../components/WantsToJoin', () => ({ WantsToJoin: () => null }));
vi.mock('../../components/MyJoinRequests', () => ({ MyJoinRequests: () => null }));
vi.mock('../channels', () => ({ fetchPublicChannels: vi.fn(async () => []) }));

// The node: the three small forms of /api/members (M1), and nothing else this test needs. Every request is recorded.
const NODE_URL = 'https://global.example';
type NodeMember = { publicKey: string; callsign: string; joinedAt: string; avatarUrl: null; profileUpdatedAt: string; earnedCredit: number; nodeRole: null; archetype: null; distanceKm?: number };
const nodeMember = (publicKey: string, callsign: string, distanceKm?: number): NodeMember => ({
    publicKey, callsign, joinedAt: '2026-03-01T00:00:00.000Z', avatarUrl: null, profileUpdatedAt: '2026-09-01T00:00:00.000Z', earnedCredit: 0, nodeRole: null, archetype: null, ...(distanceKm !== undefined ? { distanceKm } : {}),
});
const RIVER = '1'.repeat(64);
const ROSA = '2'.repeat(64);
const KOFI = '3'.repeat(64);
const node = {
    online: true,
    members: [nodeMember(RIVER, 'Riverstone Bakehouse and Community Kitchen Collective', 1), nodeMember(ROSA, 'Rosa', 3), nodeMember(KOFI, 'Kofi', 12)],
    requests: [] as string[],
    // POST /api/trust/profile's answer; null (the default) refuses the reader, as the node does one who isn't its member
    // (routes/viewer.ts refuseMembersOnly: 403): no trust panel, as before. Its 404 now means "Member not found", which the
    // profile says instead of the member (walk of 25 Dec, row D), so it is not the default for the members it lists.
    trust: null as null | Record<string, unknown>,
};
/** Another member's trust profile as the worldwide node answers it (measured on it, 16 Oct audit): Newcomer, nothing earned. */
const NEWCOMER_TRUST = {
    tier: { name: 'Newcomer', emoji: '🌱' }, earnedCredit: 0, stats: { tradeCount: 0, uniquePartners: 0 }, completionRate: null,
    risk: { band: 'red', headline: 'New here — take normal precautions', reasons: ['New member with no completed trades yet.'], tips: ['Meet somewhere public the first time.'] },
    vouchedInBy: { kind: 'card', publicKey: null, callsign: null, avatarUrl: null, tier: null, role: null },
    mutualCount: 1, mutualConnections: [{ publicKey: ROSA, callsign: 'Rosa', avatarUrl: null }],
    joinedAt: '2026-10-01T00:00:00.000Z', lastActiveAt: null,
};
/** Words only the Beans half of the Trust & safety panel draws. */
const TRUST_PANEL_WORDS = ['Trust Points', 'Newcomer', 'New Member:', 'take normal precautions', 'Invited with an owner’s invite card', 'Completion', 'Calculating trust signals'];
/** The plain meeting advice another member's profile carries where Beans are off (director's call, 16 Oct 11:07). */
const MEETING_TIPS = ['Meet somewhere public the first time.', "Don't share your home address until you've met.", "Tell a friend where and when you're meeting."];
async function nodeFetch(input: unknown): Promise<Response> {
    const url = new URL(String(input));
    if (!node.online) throw new TypeError('Network request failed');
    node.requests.push(`${url.pathname}${url.search}`);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.pathname === '/api/trust/profile') return node.trust ? json(node.trust) : json({ error: 'This is for members of this community', code: 'members_only' }, 403);
    if (url.pathname === '/api/members') {
        const keys = url.searchParams.get('keys');
        const q = url.searchParams.get('q');
        if (keys) return json(keys.split(',').map(k => node.members.find(m => m.publicKey === k)).filter(Boolean));
        if (q) return json(node.members.filter(m => m.callsign.toLowerCase().startsWith(q.toLowerCase())).slice(0, 20));
        if (url.searchParams.get('lat') && url.searchParams.get('limit')) return json(node.members.slice(0, Number(url.searchParams.get('limit'))));
        return json({ error: 'the whole directory was asked for' }, 500);
    }
    return json({ error: 'not here' }, 404);
}

import { darkColors, lightColors, type AppColors } from '../../constants/colors';
import * as db from '../db';
// People asks where the member is to end a Show credit visit (utils/people-visit.ts; its own test and people-show-credit-visit-render.test.ts): nothing here leaves the tab.
vi.mock('../people-visit', () => ({ usePeopleVisitEnds: () => 0 }));
import PeopleScreen from '../../app/(tabs)/people';
import NewMessageScreen from '../../app/new-message';
import ChatsScreen from '../../app/(tabs)/chats';
import PublicProfileScreen from '../../app/public-profile';
import { meetingTips } from '../market-global';
import { MyDealsSheet } from '../../components/MyDealsSheet';
import { InvitePeopleSheet } from '../../components/InvitePeopleSheet';
import { splitRosterKeys } from '../../components/GroupChatView';
import { LOCAL_COMMUNITY_LINES, personAccountSql } from '@beanpool/core';
import { forgetRecentLookups } from '../members-lookup';
import { contactsRecordChanged, contactsSyncStoreKey, emptySyncState } from '../contacts-store';

const realLoad = (Module as any)._load;
beforeAll(() => {
    (Module as any)._load = function (request: string, ...rest: any[]) {
        if (request === 'react-native') return { DeviceEventEmitter: { emit: () => {}, addListener: () => ({ remove() {} }) }, Platform: { OS: 'android' } };
        return realLoad.call(this, request, ...rest);
    };
});
afterAll(() => { (Module as any)._load = realLoad; });

let host: HTMLDivElement;
let root: Root;
beforeEach(async () => {
    // Each case asks the node afresh: an answer kept from the last case (members-lookup's recent lookups) is another node's.
    forgetRecentLookups();
    events.listeners.clear();
    mem.store.clear();
    mem.store.set('beanpool_anchor_url', NODE_URL);
    node.online = true;
    node.requests.length = 0;
    node.trust = null;
    nav.params = {};
    nav.pushed.length = 0;
    community.membersOnDemand = true;
    community.showcase = false;
    community.held = false;
    community.waiting.clear();
    slowRead.match = null;
    slowRead.gate = null;
    community.area = { lat: -28.55, lng: 153.5 };
    globalThis.fetch = vi.fn(nodeFetch) as typeof fetch;
    const database = await db.getDb();
    for (const t of ['members', 'conversations', 'conversation_participants', 'messages', 'marketplace_transactions', 'friends', 'ratings']) {
        await database.runAsync(`DELETE FROM ${t}`).catch(() => {});
    }
    await database.runAsync('INSERT INTO members (public_key, callsign, joined_at) VALUES (?, ?, ?)', [OWN, 'Me', '2026-01-01T00:00:00.000Z']);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

const settle = async (ms = 0) => {
    for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, i === 0 ? ms : 0)); });
};
const render = async (node: unknown) => { await act(async () => { root.render(node as any); }); await settle(); };
const text = () => host.textContent ?? '';
const press = async (el: Element) => { await act(async () => { (el as HTMLElement).click(); }); await settle(); };
/** The node's profile, held at mount (community.held), answers now. */
const releaseProfile = async () => { await act(async () => { community.release(); }); await settle(); };
const type = async (value: string, wait = 450) => {
    const input = host.querySelector('input')!;
    await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle(wait); // by default past the 400 ms debounce the screens wait before asking
};
const styleOf = (el: Element) => JSON.parse(el.getAttribute('data-style') || '{}');
const membersRequests = () => node.requests.filter(r => r.startsWith('/api/members'));
const memberKeys = async () => (await (await db.getDb()).getAllAsync<{ public_key: string }>('SELECT public_key FROM members ORDER BY public_key')).map(r => r.public_key);

/**
 * Text that a fixed height would cut, estimated from the styles the screen gives it at 1.3× text: each Text is its lines
 * (numberOfLines, or the lines its words wrap to across the window) × its line height × the text scale; a column stacks
 * its children, a row takes the tallest; an element with a fixed `height` must hold what it holds. Returns the clipped
 * elements' text. An absolutely placed element floats over its parent and is held to its own height only.
 */
function clippedText(rootEl: Element): string[] {
    const clipped: string[] = [];
    const num = (v: unknown) => (typeof v === 'number' ? v : 0);
    const padV = (st: Record<string, unknown>) => num(st.paddingTop ?? st.paddingVertical ?? st.padding) + num(st.paddingBottom ?? st.paddingVertical ?? st.padding)
        + num(st.borderTopWidth ?? st.borderWidth) + num(st.borderBottomWidth ?? st.borderWidth);
    const marV = (st: Record<string, unknown>) => num(st.marginTop ?? st.marginVertical ?? st.margin) + num(st.marginBottom ?? st.marginVertical ?? st.margin);
    const textHeight = (el: Element, st: Record<string, any>): number => {
        const scale = el.getAttribute('data-noscale') ? 1 : FONT_SCALE;
        const size = (st.fontSize ?? 14) * scale;
        const line = st.lineHeight ? st.lineHeight * scale : size * 1.2;
        const fixedLines = Number(el.getAttribute('data-lines') || 0);
        const chars = (el.textContent ?? '').length;
        const wraps = Math.max(1, Math.ceil((chars * size * 0.55) / (WINDOW.width - 32)));
        return (fixedLines ? Math.min(fixedLines, wraps) : wraps) * line + padV(st);
    };
    const minHeight = (el: Element): number => {
        const st = styleOf(el);
        if (st.display === 'none') return 0;
        let content: number;
        if (el.tagName === 'SPAN' && el.textContent) {
            content = textHeight(el, st);
        } else {
            const kids = Array.from(el.children).filter(c => styleOf(c).position !== 'absolute');
            for (const c of Array.from(el.children)) if (styleOf(c).position === 'absolute') minHeight(c);
            const heights = kids.map(c => minHeight(c) + marV(styleOf(c)));
            const row = st.flexDirection === 'row' && st.flexWrap !== 'wrap';
            const gap = num(st.rowGap ?? st.gap) * Math.max(0, kids.length - 1);
            content = padV(st) + (row ? Math.max(0, ...heights) : heights.reduce((a, b) => a + b, 0) + gap);
        }
        if (typeof st.height === 'number') {
            if (content > st.height + 0.5 && el.textContent) clipped.push(`${(el.textContent ?? '').slice(0, 60)} (needs ${content.toFixed(1)}, has ${st.height})`);
            return st.height;
        }
        return Math.max(content, num(st.minHeight));
    };
    minHeight(rootEl);
    return clipped;
}

/**
 * Text placed over a row's text: inside a list's rows, an absolutely placed element carrying more than a badge's character
 * or two. (A screen's quick-return bar floats over the list on purpose, with the list padded beneath it: not a row's.)
 */
function textOverText(rootEl: Element): string[] {
    return Array.from(rootEl.querySelectorAll('[data-list] [data-style]'))
        .filter(e => styleOf(e).position === 'absolute' && (e.textContent ?? '').trim().length > 2)
        .map(e => (e.textContent ?? '').trim().slice(0, 60));
}

/** WCAG contrast of two #rrggbb colours. */
function contrast(a: string, b: string): number {
    const lum = (hex: string) => {
        const n = hex.replace('#', '');
        const [r, g, bl] = [0, 2, 4].map(i => parseInt(n.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    };
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
}
/** The span holding exactly `words`, its colour against the nearest background behind it (the screen's when none). */
function contrastOf(words: string, colors: AppColors): number {
    const span = Array.from(host.querySelectorAll('span')).find(s => s.textContent === words);
    if (!span) throw new Error(`no text "${words}" on screen`);
    const fg = styleOf(span).color as string;
    let bg: string | undefined;
    for (let e: Element | null = span; e && !bg; e = e.parentElement) {
        const c = styleOf(e).backgroundColor;
        if (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) bg = c;
    }
    return contrast(fg, bg ?? (colors.surface.app as string));
}

/** What every screen owes in every scheme and state: nothing cut, nothing over anything, no whole directory, no delete. */
async function fits(held: string[]) {
    expect(clippedText(host)).toEqual([]);
    expect(textOverText(host)).toEqual([]);
    expect(node.requests.filter(r => r === '/api/members' || r.startsWith('/api/members?updatedAfter') || r === '/api/community/members' || r.startsWith('/api/community/members?'))).toEqual([]);
    expect(await memberKeys()).toEqual(expect.arrayContaining(held));
    expect(host.querySelector('[data-spinner]')).toBeNull();
}

async function holdConversationWith(peer: string, id = `conv-${peer.slice(0, 4)}`) {
    const database = await db.getDb();
    await database.runAsync("INSERT INTO conversations (id, type, created_at) VALUES (?, 'dm', ?)", [id, '2026-10-01T00:00:00.000Z']);
    await database.runAsync('INSERT INTO conversation_participants (conversation_id, public_key) VALUES (?, ?)', [id, OWN]);
    await database.runAsync('INSERT INTO conversation_participants (conversation_id, public_key) VALUES (?, ?)', [id, peer]);
    return id;
}
async function holdCard(key: string, callsign: string) {
    await (await db.getDb()).runAsync('INSERT OR REPLACE INTO members (public_key, callsign, joined_at, card_fetched_at) VALUES (?, ?, ?, ?)', [key, callsign, '2026-03-01T00:00:00.000Z', new Date().toISOString()]);
}

for (const scheme of ['light', 'dark'] as const) {
    const colors: AppColors = scheme === 'dark' ? (darkColors as unknown as AppColors) : lightColors;
    describe(`members on demand, screen by screen, in ${scheme} at 320 × 569 and 1.3× text`, () => {
        beforeEach(() => { theme.dark = scheme === 'dark'; });

        describe('People → Community', () => {
            it('online with an area: the 50 nearest from one small read, each "about N km", and the line that says so', async () => {
                await render(createElement(PeopleScreen));
                await settle(450); // past the search's debounce: still the one read
                expect(membersRequests()).toEqual([`/api/members?lat=-28.55&lng=153.5&limit=50`]);
                expect(text()).toContain('Near you: the 50 closest members. Search a name to find anyone else.');
                expect(text()).toContain('Rosa');
                expect(text()).toContain('about 3 km');
                expect(text()).not.toMatch(/Loading community|members on this node/);
                expect(contrastOf('Near you: the 50 closest members. Search a name to find anyone else.', colors)).toBeGreaterThanOrEqual(4.5);
                expect(contrastOf(' · about 3 km', colors)).toBeGreaterThanOrEqual(4.5);
                await fits([OWN]);
                // An answer is shown, not kept: the cards held are still only the member's own.
                expect(await memberKeys()).toEqual([OWN]);
            });

            it('a sync finishing asks the node nothing: the nearest list is read when People opens, never in the background (#1939 review N1)', async () => {
                await render(createElement(PeopleScreen));
                await settle(450);
                expect(membersRequests()).toEqual([`/api/members?lat=-28.55&lng=153.5&limit=50`]);
                expect(events.listeners.get('sync_data_updated')?.size ?? 0).toBeGreaterThan(0);
                // Each listing pushed to the member and each card refresh ends in a sync: none spends a nearest read
                // of the day's budget, so an online member is never told "Connect to search everyone" by their own app.
                for (let i = 0; i < 5; i++) {
                    await act(async () => { events.fire('sync_data_updated'); });
                    await settle(450);
                }
                expect(membersRequests()).toEqual([`/api/members?lat=-28.55&lng=153.5&limit=50`]);
                expect(text()).toContain('Near you: the 50 closest members. Search a name to find anyone else.');
                expect(text()).not.toContain('Connect to search everyone');
                // A search the member typed still asks, once; a sync after it asks nothing more.
                await type('Ro');
                await act(async () => { events.fire('sync_data_updated'); });
                await settle(450);
                expect(membersRequests()).toEqual([`/api/members?lat=-28.55&lng=153.5&limit=50`, '/api/members?q=Ro&limit=20']);
            });

            it('online, a search of 2 letters asks the node; one letter asks it nothing; a long name ellipsises on one line', async () => {
                await render(createElement(PeopleScreen));
                node.requests.length = 0;
                await type('R');
                expect(membersRequests()).toEqual([]);
                await type('Ri');
                expect(membersRequests()).toEqual(['/api/members?q=Ri&limit=20']);
                expect(text()).toContain('Members whose name starts with “Ri”.');
                const name = Array.from(host.querySelectorAll('span')).find(s => s.textContent?.startsWith('Riverstone'))!;
                expect(name.getAttribute('data-lines')).toBe('1');
                await type('Zz');
                expect(text()).toContain('No members match your search.');
                expect(contrastOf('No members match your search.', colors)).toBeGreaterThanOrEqual(4.5);
                await fits([OWN]);
            });

            it('online, one letter typed: the cards held and "Type at least 2 letters", never "Connect" to a phone that is online', async () => {
                await render(createElement(PeopleScreen));
                node.requests.length = 0;
                await type('Z');
                expect(membersRequests()).toEqual([]);
                expect(text()).toContain("People you've dealt with. Type at least 2 letters to search everyone.");
                expect(text()).toContain('No one you have dealt with matches. Type at least 2 letters to search everyone.');
                expect(text()).not.toContain('Connect to search everyone');
                expect(contrastOf('No one you have dealt with matches. Type at least 2 letters to search everyone.', colors)).toBeGreaterThanOrEqual(4.5);
                await fits([OWN]);
            });

            it('online with no area: the search alone and "Set your area", never "Loading"', async () => {
                community.area = null;
                await render(createElement(PeopleScreen));
                expect(membersRequests()).toEqual([]);
                expect(text()).toContain("Set your area to see who's near you. Search a name to find anyone.");
                expect(text()).toContain('Type at least 2 letters of a name.');
                expect(contrastOf('Type at least 2 letters of a name.', colors)).toBeGreaterThanOrEqual(4.5);
                expect(text()).not.toContain('Loading');
                const setAreaBtn = host.querySelector('[data-testid="people-community-set-area"]');
                expect(setAreaBtn).not.toBeNull();
                expect(contrastOf('Set your area', colors)).toBeGreaterThanOrEqual(4.5);
                await press(setAreaBtn!);
                expect(nav.pushed).toContain('/your-area');
                await fits([OWN]);

                // Returning from /your-area with area now set refreshes the list on focus (L4)
                community.area = { lat: -28.55, lng: 153.5 };
                await act(async () => { nav.focus?.(); });
                await settle();
                expect(membersRequests().length).toBeGreaterThan(0);
                expect(host.querySelector('[data-testid="people-community-set-area"]')).toBeNull();
            });

            it("offline: the cards held under \"People you've dealt with\", searched on the phone, never \"Loading\"", async () => {
                await holdCard(ROSA, 'Rosa');
                node.online = false;
                await render(createElement(PeopleScreen));
                expect(text()).toContain("People you've dealt with. Connect to search everyone.");
                expect(text()).toContain('Rosa');
                expect(text()).not.toContain('Riverstone');
                await type('Ko');
                expect(text()).toContain('No one you have dealt with matches. Connect to search everyone.');
                expect(contrastOf('No one you have dealt with matches. Connect to search everyone.', colors)).toBeGreaterThanOrEqual(4.5);
                expect(text()).not.toContain('Loading');
                expect(contrastOf("People you've dealt with. Connect to search everyone.", colors)).toBeGreaterThanOrEqual(4.5);
                await fits([OWN, ROSA]);
            });

            it('the node profile known a moment after the screen mounts: no count of the cards held, before it or after', async () => {
                community.held = true;
                await render(createElement(PeopleScreen));
                // Before the profile: the list is the cards held, which are not the node's members (review of #1859, NB-1).
                expect(text()).not.toMatch(/members on this node/);
                expect(text()).toContain('Tap + Add to follow as a friend.');
                await releaseProfile();
                // Known, and the node's list not read yet: still no count.
                expect(text()).not.toMatch(/members on this node/);
                await fits([OWN]);
            });

            it('a local community whose profile comes a moment late: no count until it comes, then the count of the whole copy', async () => {
                community.membersOnDemand = false;
                community.held = true;
                await holdCard(ROSA, 'Rosa');
                await render(createElement(PeopleScreen));
                expect(text()).not.toMatch(/members on this node/);
                expect(text()).toContain('Rosa');
                await releaseProfile();
                expect(text()).toContain('2 members on this node. Tap + Add to follow as a friend.');
                expect(membersRequests()).toEqual([]);
            });

            it('a local community whose profile is known before its list is read: no count, never "0 members", until the list lands', async () => {
                community.membersOnDemand = false;
                await holdCard(ROSA, 'Rosa');
                // The phone's copy of the profile (one storage read) beats the whole-members read (review of #1899, NB-A 1).
                // Held by its statement, which reads core's one rule for who is a person (personAccountSql, the phone's copy
                // has no treasury column), never by a copy of the rule's words.
                const open = holdReads(new RegExp(`SELECT \\* FROM members WHERE ${personAccountSql('public_key', null).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
                await render(createElement(PeopleScreen));
                expect(text()).not.toMatch(/members on this node/);
                expect(text()).toContain('Tap + Add to follow as a friend.');
                await act(async () => { open(); });
                await settle();
                expect(text()).toContain('2 members on this node. Tap + Add to follow as a friend.');
            });

            it('a local community, a search typed: no count of the matches as the node\'s members; cleared, the count of the whole list again', async () => {
                community.membersOnDemand = false;
                await holdCard(ROSA, 'Rosa');
                await render(createElement(PeopleScreen));
                expect(text()).toContain('2 members on this node.');
                // Typed, before the search is read and after (review of #1899, NB-A 2).
                await type('Ro', 0);
                expect(text()).not.toMatch(/members on this node/);
                await settle(450);
                expect(text()).toContain('Rosa');
                expect(text()).not.toMatch(/members on this node/);
                expect(text()).toContain('Tap + Add to follow as a friend.');
                // Cleared, the matches still on screen until the whole list is read again: never their count.
                await type('', 0);
                expect(text()).not.toMatch(/\b1 members on this node/);
                await settle(450);
                expect(text()).toContain('2 members on this node.');
            });

            it('a local community (switch absent): the whole list from the copy as today, and nothing asked of /api/members', async () => {
                community.membersOnDemand = false;
                await holdCard(ROSA, 'Rosa');
                await render(createElement(PeopleScreen));
                expect(membersRequests()).toEqual([]);
                expect(text()).toContain('members on this node');
                expect(text()).toContain('Rosa');
                expect(text()).toContain('Newest');
            });
        });

        describe('New message', () => {
            it("recents and friends from the cards held, the heading and the empty line say what this list is", async () => {
                await render(createElement(NewMessageScreen));
                expect(text()).toContain("People you've dealt with");
                expect(text()).toContain('No one here yet');
                expect(text()).toContain('Type 2 letters of a name to find anyone in the community.');
                expect(text()).not.toMatch(/Sync with a node|Community Directory/);
                expect(contrastOf('Type 2 letters of a name to find anyone in the community.', colors)).toBeGreaterThanOrEqual(4.5);
                expect(membersRequests()).toEqual([]);
                await fits([OWN]);
            });

            it('online: a search asks the node, and a DM started from a result keeps that card, stamped', async () => {
                await render(createElement(NewMessageScreen));
                await type('Ro');
                expect(membersRequests()).toEqual(['/api/members?q=Ro&limit=20']);
                expect(text()).toContain('Rosa');
                // The DM itself is the node's to make: refused here, the card is kept all the same.
                const row = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('Rosa'))!;
                await press(row);
                // A DM start first asks about notifications through a lazy import (createConversationApi): a module load
                // can outlast press()'s few ticks on a busy machine, so wait for the start to finish, not for a tick count.
                await vi.waitFor(async () => {
                    await settle();
                    expect(host.querySelector('[data-spinner]')).toBeNull();
                }, { timeout: 20_000, interval: 50 });
                const kept = await (await db.getDb()).getFirstAsync<{ callsign: string; card_fetched_at: string | null }>('SELECT callsign, card_fetched_at FROM members WHERE public_key = ?', [ROSA]);
                expect(kept?.callsign).toBe('Rosa');
                expect(kept?.card_fetched_at).toBeTruthy();
                await fits([OWN, ROSA]);
            });

            // The contacts row (private contacts C3, PR #3157's deciding review): it follows the record beside the list
            // (use-contacts.ts useContactsRecord), read after the first render. Turns red when `hasContacts` leaves the
            // ListHeader memo's dependencies: the row keeps the words and the route of the first render.
            const contactsRow = () => host.querySelector('[data-testid="new-message-contacts"]')!;
            it('the contacts row says Import contacts until there is a list, and Your contacts once an import made one while New message stayed open', async () => {
                await render(createElement(NewMessageScreen));
                expect(contactsRow().textContent).toContain('Import contacts');
                await press(contactsRow());
                expect(nav.pushed).toEqual(['/contacts?start=import']);
                // The import, from the Contacts screen on top: the record is written and the screens are told, nothing else changes here.
                mem.store.set(contactsSyncStoreKey(OWN), JSON.stringify({ ...emptySyncState(), fileSeq: 1 }));
                await act(async () => { contactsRecordChanged(OWN); });
                await settle();
                expect(contactsRow().textContent).toContain('Your contacts');
                expect(contactsRow().textContent).not.toContain('Import contacts');
                nav.pushed.length = 0;
                await press(contactsRow());
                expect(nav.pushed).toEqual(['/contacts']);
            });

            it('a member who has a list sees Your contacts on opening New message, however the first render fell', async () => {
                mem.store.set(contactsSyncStoreKey(OWN), JSON.stringify({ ...emptySyncState(), fileSeq: 4 }));
                await render(createElement(NewMessageScreen));
                expect(contactsRow().textContent).toContain('Your contacts');
                await press(contactsRow());
                expect(nav.pushed).toEqual(['/contacts']);
            });

            it('offline: the held cards answer the search, and the empty line says to connect', async () => {
                await holdCard(KOFI, 'Kofi');
                node.online = false;
                await render(createElement(NewMessageScreen));
                expect(text()).toContain('Kofi');
                await type('Ro');
                expect(text()).toContain('No one you have dealt with matches');
                expect(text()).toContain('Connect to search everyone.');
                await type('Ko');
                expect(text()).toContain('Kofi');
                await fits([OWN, KOFI]);
            });
        });

        describe('Invite people to a group', () => {
            const sheet = () => createElement(InvitePeopleSheet, { isOpen: true, groupId: 'g1', groupName: 'Garden', existing: new Set<string>(), myPubkey: OWN, onClose: () => {}, onInvited: () => {} });

            it('online, no card held: the picker\'s words, never "Nobody else is in this community"; a search asks the node', async () => {
                await render(sheet());
                expect(text()).toContain('No one here yet');
                expect(text()).toContain('Type 2 letters of a name to find anyone in the community.');
                expect(text()).not.toContain('Nobody else is in this community yet.');
                expect(contrastOf('Type 2 letters of a name to find anyone in the community.', colors)).toBeGreaterThanOrEqual(4.5);
                node.requests.length = 0;
                await type('R');
                expect(membersRequests()).toEqual([]);
                expect(text()).toContain('Type at least 2 letters of a name to search everyone.');
                await type('Ro');
                expect(membersRequests()).toEqual(['/api/members?q=Ro&limit=20']);
                expect(text()).toContain('Rosa');
                await type('Zz');
                expect(text()).toContain('No members match your search');
                await fits([OWN]);
            });

            it('offline, a card held: the held card, and a search for anyone else says to connect', async () => {
                await holdCard(KOFI, 'Kofi');
                node.online = false;
                await render(sheet());
                expect(text()).toContain('Kofi');
                await type('Ro');
                expect(text()).toContain('No one you have dealt with matches');
                expect(text()).toContain('Connect to search everyone.');
                expect(text()).not.toContain('Nobody by that name.');
                await fits([OWN, KOFI]);
            });

            it('a local community (switch absent) keeps its words', async () => {
                community.membersOnDemand = false;
                await render(sheet());
                expect(text()).toContain('Nobody else is in this community yet.');
            });

            it('loadDetails split: active + invited + pending_approval -> memberKeys = active, invitedKeys = invited', () => {
                const roster = [
                    { memberPubkey: KOFI, status: 'active' },
                    { memberPubkey: ROSA, status: 'invited' },
                    { memberPubkey: 'pending-key', status: 'pending_approval' },
                    { memberPubkey: 'removed-key', status: 'removed' },
                ];
                const { memberKeys, invitedKeys } = splitRosterKeys(roster);
                expect(memberKeys).toEqual(new Set([KOFI]));
                expect(invitedKeys).toEqual(new Set([ROSA]));
            });

            it('active row says "In the group", invited row says "Invited", neither selectable, words fit at 320 dp × 1.3 font', async () => {
                await holdCard(KOFI, 'Kofi');
                await holdCard(ROSA, 'Rosa');
                await render(createElement(InvitePeopleSheet, {
                    isOpen: true,
                    groupId: 'g1',
                    groupName: 'Garden',
                    existing: new Set([KOFI]),
                    invited: new Set([ROSA]),
                    myPubkey: OWN,
                    onClose: () => {},
                    onInvited: () => {},
                }));
                expect(text()).toContain('Kofi');
                expect(text()).toContain('Rosa');
                expect(text()).toContain('In the group');
                expect(text()).toContain('Invited');

                const kofiBtn = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('Kofi'));
                const rosaBtn = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('Rosa'));
                expect(kofiBtn).toBeDefined();
                expect(rosaBtn).toBeDefined();
                expect(kofiBtn?.getAttribute('aria-label')).toBe('Kofi, already in the group');
                expect(rosaBtn?.getAttribute('aria-label')).toBe('Rosa, already invited');
                expect(host.querySelector('[data-icon="checkbox-marked-circle"]')).not.toBeNull();
                expect(host.querySelector('[data-icon="clock-outline"]')).not.toBeNull();

                // Neither is selectable: clicking does not select them
                await press(kofiBtn!);
                await press(rosaBtn!);
                expect(text()).toContain('Pick people to invite');

                await fits([OWN, KOFI, ROSA]);
            });
        });

        describe('Chats', () => {
            it('(a) a card held: the name; (c) none held: plain words, never a bit of the key or the conversation id', async () => {
                await holdCard(KOFI, 'Kofi');
                await holdConversationWith(KOFI, 'conv-kofi');
                await holdConversationWith(ROSA, 'conv-rosa');
                node.online = false;
                await render(createElement(ChatsScreen));
                expect(text()).toContain('Kofi');
                expect(text()).toContain('A member or an enterprise');
                expect(text()).not.toContain(ROSA.slice(0, 8));
                expect(text()).not.toContain('conv-ros');
                await fits([OWN, KOFI]);
                // The tap opens the conversation, whose header opens the profile by key (below).
                await press(Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('A member or an enterprise'))!);
                expect(nav.pushed).toContainEqual('/chat/conv-rosa');
            });

            it('(b) none held and online: the name after one request by key', async () => {
                await holdConversationWith(ROSA, 'conv-rosa');
                const got = await (await import('../members-lookup')).fetchCardByKey(ROSA);
                expect(got).toBe('fetched');
                expect(membersRequests()).toEqual([`/api/members?keys=${ROSA}`]);
                await render(createElement(ChatsScreen));
                expect(text()).toContain('Rosa');
                await fits([OWN, ROSA]);
            });
        });

        describe('Your deals', () => {
            async function holdDeal(partner: string) {
                await (await db.getDb()).runAsync(
                    "INSERT INTO marketplace_transactions (id, post_id, buyer_pubkey, seller_pubkey, amount_c, status, created_at, completed_at, post_title) VALUES ('tx-1', 'post-1', ?, ?, 1200, 'completed', ?, ?, 'Sourdough loaf')",
                    [OWN, partner, '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z']);
            }

            it("(c) none held and offline: the seller can be an enterprise too, never a blank or a bit of the key", async () => {
                await holdDeal(ROSA);
                node.online = false;
                await render(createElement(MyDealsSheet, { visible: true, identity: { publicKey: OWN }, onClose: () => {}, initialTab: 'history' }));
                expect(text()).toContain('Sourdough loaf');
                expect(text()).toContain('From A member or an enterprise');
                await fits([OWN]);
            });

            it('(a) a card held, and (b) the card fetched by key in one request: the name', async () => {
                await holdDeal(KOFI);
                await holdCard(KOFI, 'Kofi');
                await render(createElement(MyDealsSheet, { visible: true, identity: { publicKey: OWN }, onClose: () => {}, initialTab: 'history' }));
                expect(text()).toContain('From Kofi');
                await act(async () => root.render(null as any));
                await (await db.getDb()).runAsync("UPDATE marketplace_transactions SET seller_pubkey = ? WHERE id = 'tx-1'", [ROSA]);
                expect(await (await import('../members-lookup')).fetchCardByKey(ROSA)).toBe('fetched');
                expect(membersRequests()).toEqual([`/api/members?keys=${ROSA}`]);
                await render(createElement(MyDealsSheet, { visible: true, identity: { publicKey: OWN }, onClose: () => {}, initialTab: 'history' }));
                expect(text()).toContain('From Rosa');
                await fits([OWN, KOFI, ROSA]);
            });
        });

        describe('Public profile', () => {
            it('(c) none held and offline: the name the caller passed, "Connect to see more", and no spinner left turning', async () => {
                node.online = false;
                nav.params = { publicKey: ROSA, callsign: 'Rosa' };
                await render(createElement(PublicProfileScreen));
                expect(text()).toContain('Rosa');
                expect(text()).toContain('Connect to see more');
                expect(contrastOf('Connect to see more', colors)).toBeGreaterThanOrEqual(4.5);
                await fits([OWN]);
            });

            // A door passes a name it holds, or none: the card's name is the title once it is read, on any community.
            it('a card held and no name passed, where the phone holds the whole member list: the card\'s name', async () => {
                community.membersOnDemand = false;
                await holdCard(ROSA, 'Rosa');
                nav.params = { publicKey: ROSA, callsign: '' };
                await render(createElement(PublicProfileScreen));
                expect(text()).toContain('Rosa');
                expect(text()).not.toContain('A member or an enterprise');
            });

            it('no card and no name passed, where the phone holds the whole member list and the community answers: plain words, never a blank title', async () => {
                community.membersOnDemand = false;
                node.trust = NEWCOMER_TRUST;
                nav.params = { publicKey: ROSA, callsign: '' };
                await render(createElement(PublicProfileScreen));
                expect(host.querySelector('[data-avatar]')?.getAttribute('data-avatar')).toMatch(/^A member/);
            });

            it('(c) none held, offline, and no name passed: "A member"', async () => {
                node.online = false;
                nav.params = { publicKey: ROSA };
                await render(createElement(PublicProfileScreen));
                expect(text()).toContain('A member');
                expect(text()).toContain('Connect to see more');
                await fits([OWN]);
            });

            it('(b) none held and online: one request by key, the name, the card kept stamped, no "Connect to see more"', async () => {
                nav.params = { publicKey: KOFI };
                await render(createElement(PublicProfileScreen));
                expect(membersRequests()).toEqual([`/api/members?keys=${KOFI}`]);
                expect(text()).toContain('Kofi');
                expect(text()).not.toContain('Connect to see more');
                await fits([OWN, KOFI]);
            });

            it('the node profile known a moment after the screen mounts: each read once, the stale card fetched once', async () => {
                community.held = true;
                await holdCard(ROSA, 'Rosa');
                await (await db.getDb()).runAsync('UPDATE members SET card_fetched_at = ? WHERE public_key = ?', ['2026-01-01T00:00:00.000Z', ROSA]);
                nav.params = { publicKey: ROSA, callsign: 'Rosa' };
                await render(createElement(PublicProfileScreen));
                await releaseProfile();
                await settle(100);
                const byPath: Record<string, number> = {};
                for (const r of node.requests) { const p = r.split('?')[0].replace(/[0-9a-f]{64}/, ':key'); byPath[p] = (byPath[p] ?? 0) + 1; }
                expect(membersRequests()).toEqual([`/api/members?keys=${ROSA}`]);
                expect(Object.keys(byPath).length).toBeGreaterThan(1);
                for (const [path, n] of Object.entries(byPath)) expect(n, path).toBe(1);
                expect(text()).toContain('Rosa');
            });

            it('a card fetched by key before the screen\'s own read lands: the late read never puts the stale card back', async () => {
                await holdCard(ROSA, 'Old Name');
                await (await db.getDb()).runAsync('UPDATE members SET card_fetched_at = ? WHERE public_key = ?', ['2026-01-01T00:00:00.000Z', ROSA]);
                // The screen's first reads (the card, the listings) answer after the node's card has landed (review of #1859, NB-3).
                slowRead.match = /FROM posts\s+WHERE author_pubkey = \?/;
                slowRead.ms = 80;
                nav.params = { publicKey: ROSA };
                await render(createElement(PublicProfileScreen));
                await settle(20);
                expect(membersRequests()).toEqual([`/api/members?keys=${ROSA}`]);
                expect(text()).toContain('Rosa');
                await settle(120);
                expect(text()).toContain('Rosa');
                expect(text()).not.toContain('Old Name');
            });

            it('(a) a card held and fresh: no request for it, the name it holds', async () => {
                await holdCard(ROSA, 'Rosa');
                nav.params = { publicKey: ROSA };
                await render(createElement(PublicProfileScreen));
                expect(membersRequests()).toEqual([]);
                expect(text()).toContain('Rosa');
                expect(text()).not.toContain('Connect to see more');
                await fits([OWN, ROSA]);
            });

            it("another member on the worldwide community without the showcase: no Beans half of the trust panel, and no line", async () => {
                node.trust = NEWCOMER_TRUST;
                nav.params = { publicKey: KOFI, callsign: "Kofi" };
                await render(createElement(PublicProfileScreen));
                await settle(50);
                for (const w of TRUST_PANEL_WORDS) expect(text(), w).not.toContain(w);
                expect(text()).not.toContain(LOCAL_COMMUNITY_LINES.profile);
                expect(text()).toContain("1 connection in common");
            });

            it("another member on the worldwide community: the meeting tips as plain advice, with no verdict, tier, trades or vouching", async () => {
                node.trust = NEWCOMER_TRUST;
                nav.params = { publicKey: KOFI, callsign: "Kofi" };
                await render(createElement(PublicProfileScreen));
                await settle(50);
                const box = host.querySelector('[data-testid="meeting-tips"]')!;
                expect(box).not.toBeNull();
                expect(box.textContent).toContain(meetingTips().heading);
                for (const tip of MEETING_TIPS) expect(box.textContent, tip).toContain(tip);
                // Words true on a node where nobody trades or vouches; the verdict's ⚠️ alarm is not used.
                expect(box.textContent).not.toMatch(/trade|vouch|Trust|Newcomer|precaution|⚠️/i);
                for (const w of TRUST_PANEL_WORDS) expect(text(), w).not.toContain(w);
                await fits([OWN, KOFI]);
            });

            // Profile S1 (DESIGN-per-community-profile-fable.md §2): the header passed the phone-wide name, and it was shown.
            it("the member's own profile: this community's name for them, never the name the door passed", async () => {
                await (await db.getDb()).runAsync('UPDATE members SET callsign = ? WHERE public_key = ?', ['Marty of Mullum', OWN]);
                nav.params = { publicKey: OWN, callsign: 'Phone Wide Name' };
                await render(createElement(PublicProfileScreen));
                await settle(50);
                expect(text()).toContain('Marty of Mullum');
                expect(text()).not.toContain('Phone Wide Name');
                expect(host.querySelector('[data-avatar]')?.getAttribute('data-avatar')).toBe('Marty of Mullum');
            });

            it("the member's own profile on the worldwide community: no meeting tips", async () => {
                nav.params = { publicKey: OWN };
                await render(createElement(PublicProfileScreen));
                await settle(50);
                expect(host.querySelector('[data-testid="meeting-tips"]')).toBeNull();
            });

            it("another member on a local community (Beans on): the whole Trust & safety panel, as before, and no line", async () => {
                community.membersOnDemand = false;
                node.trust = NEWCOMER_TRUST;
                nav.params = { publicKey: KOFI, callsign: "Kofi" };
                await render(createElement(PublicProfileScreen));
                await settle(50);
                for (const w of ["Newcomer", "0 Trust Points", "New Member:", "take normal precautions", "Invited with an owner’s invite card", "Completion"]) expect(text(), w).toContain(w);
                expect(host.querySelector("[data-testid=\"trust-track-record\"]")).not.toBeNull();
                expect(text()).not.toContain(LOCAL_COMMUNITY_LINES.profile);
                expect(text()).toContain("Collaboration Chemistry");
                // The verdict's own tips, once: the plain box is for Beans-off nodes only.
                expect(host.querySelector('[data-testid="meeting-tips"]')).toBeNull();
                expect(text().split(MEETING_TIPS[0]).length - 1).toBe(1);
                expect(text()).toContain('Reciprocity Health');
            });

            it("the member's own profile on a local community (Beans on): the Reciprocity Health badge and the Trades count, as before", async () => {
                community.membersOnDemand = false;
                nav.params = { publicKey: OWN };
                await render(createElement(PublicProfileScreen));
                await settle(50);
                expect(text()).toContain('Reciprocity Health');
                expect(text()).toContain('Trades');
                expect(text()).toContain('Friends');
            });
        });

        // Both switches on, as the worldwide community ships: members on demand's live lists and the showcase's
        // preview lines on the same screens (#1859 merged with #1852).
        describe('The worldwide community with the showcase on too', () => {
            beforeEach(() => { community.showcase = true; });

            it('People → Community: still the 50 nearest from one small read, and no whole directory', async () => {
                await render(createElement(PeopleScreen));
                await settle(450);
                expect(membersRequests()).toEqual([`/api/members?lat=-28.55&lng=153.5&limit=50`]);
                expect(text()).toContain('Near you: the 50 closest members. Search a name to find anyone else.');
                expect(text()).toContain('about 3 km');
                await fits([OWN]);
            });

            it("People → Invites: the showcase's line, the member's codes never asked for, no whole directory", async () => {
                nav.params = { view: 'invites' };
                await render(createElement(PeopleScreen));
                await settle(100);
                expect(text()).toContain(LOCAL_COMMUNITY_LINES.invites);
                expect(node.requests.filter(r => r.startsWith('/api/invite/mine'))).toEqual([]);
                await fits([OWN]);
            });

            it("Public profile: the card by key in one request, and the showcase's trust line", async () => {
                nav.params = { publicKey: KOFI };
                await render(createElement(PublicProfileScreen));
                expect(membersRequests()).toEqual([`/api/members?keys=${KOFI}`]);
                expect(text()).toContain('Kofi');
                expect(text()).toContain(LOCAL_COMMUNITY_LINES.profile);
                await fits([OWN, KOFI]);
            });

            // Global previews audit, item 2: the panel had no Beans check, so a stranger read "🌱 Newcomer · 0 Trust Points"
            // and "complete a marketplace trade with them", which can't happen here. Gated like the own card now.
            it('Public profile, another member: no tier, Trust Points, verdict, track record or vouch; the trust line in their place; chemistry and connections in common stay', async () => {
                node.trust = NEWCOMER_TRUST;
                nav.params = { publicKey: KOFI, callsign: 'Kofi' };
                await render(createElement(PublicProfileScreen));
                await settle(50);
                expect(node.requests).toContain('/api/trust/profile');
                for (const w of TRUST_PANEL_WORDS) expect(text(), w).not.toContain(w);
                expect(host.querySelector('[data-testid="trust-track-record"]')).toBeNull();
                expect(text()).toContain(LOCAL_COMMUNITY_LINES.profile);
                expect(text()).toContain('Collaboration Chemistry');
                expect(text()).toContain('1 connection in common');
                // The plain meeting advice stays, above the trust line (director's call, 16 Oct 11:07).
                const box = host.querySelector('[data-testid="meeting-tips"]')!;
                for (const tip of MEETING_TIPS) expect(box.textContent, tip).toContain(tip);
                expect(box.textContent).not.toMatch(/trade|vouch|Trust|⚠️/i);
                expect(text().indexOf(MEETING_TIPS[0])).toBeLessThan(text().indexOf(LOCAL_COMMUNITY_LINES.profile));
                await fits([OWN, KOFI]);
            });

            // Pre-build phone check (16 Oct): the header's "100% Reciprocity Health" is the deal completion rate, and the
            // own "Trades" tile a count of deals. Nobody makes a deal here, so the badge read 100% for everyone (its
            // stand-in when there is no rate) and the tile 0, both live numbers beside the line that says trust is earned
            // in a local community. Gated like the rest of the trust panel now.
            it('Public profile, another member: no "Reciprocity Health" badge, a deal rate nobody can have here', async () => {
                node.trust = NEWCOMER_TRUST;
                nav.params = { publicKey: KOFI, callsign: 'Kofi' };
                await render(createElement(PublicProfileScreen));
                await settle(50);
                expect(text()).toContain(LOCAL_COMMUNITY_LINES.profile);
                expect(text()).not.toContain('Reciprocity Health');
                await fits([OWN, KOFI]);
            });

            it('Public profile, the member\'s own: no "Reciprocity Health" badge and no "Trades" count; Friends stays', async () => {
                nav.params = { publicKey: OWN };
                await render(createElement(PublicProfileScreen));
                await settle(50);
                expect(text()).toContain(LOCAL_COMMUNITY_LINES.profile);
                expect(text()).not.toContain('Reciprocity Health');
                expect(text()).not.toContain('Trades');
                expect(text()).toContain('Friends');
                await fits([OWN]);
            });

            it('Public profile offline with no card: "A member" and "Connect to see more", beside the trust line', async () => {
                node.online = false;
                nav.params = { publicKey: ROSA };
                await render(createElement(PublicProfileScreen));
                expect(text()).toContain('A member');
                expect(text()).toContain('Connect to see more');
                expect(text()).toContain(LOCAL_COMMUNITY_LINES.profile);
                await fits([OWN]);
            });
        });
    });
}

// Profile S2 (DESIGN-per-community-profile-fable.md §3-4): My Profile's name is this community's own row, whatever name
// the door passed (the header and the Ledger hand it one) and whatever the phone-wide name says (identity.callsign, which
// is only the join form's suggestion and can be the name chosen in another community).
describe('My Profile shows the community\'s own name, never the phone-wide one', () => {
    const PHONE_WIDE = 'Chosen in another community';
    const shownName = () => host.querySelector('[data-avatar]')?.getAttribute('data-avatar');
    const ownRow = (callsign: string | null) => async () => {
        const database = await db.getDb();
        if (callsign === null) await database.runAsync('DELETE FROM members WHERE public_key = ?', [OWN]);
        else await database.runAsync('UPDATE members SET callsign = ? WHERE public_key = ?', [callsign, OWN]);
    };

    beforeEach(() => {
        community.membersOnDemand = false;
        who.value.identity.callsign = PHONE_WIDE;
    });
    afterEach(() => { who.value.identity.callsign = 'Me'; });

    it('the row\'s name is the title when the name the door passed and the phone-wide name both differ', async () => {
        await ownRow('Marty of Mullum')();
        nav.params = { publicKey: OWN, callsign: PHONE_WIDE };
        await render(createElement(PublicProfileScreen));
        expect(shownName()).toBe('Marty of Mullum');
        expect(text()).toContain('Marty of Mullum');
        expect(text()).not.toContain(PHONE_WIDE);
    });

    it('a community that holds no row for you yet: "You", never the phone-wide name or the door\'s', async () => {
        await ownRow(null)();
        nav.params = { publicKey: OWN, callsign: PHONE_WIDE };
        await render(createElement(PublicProfileScreen));
        expect(shownName()).toBe('You');
        expect(text()).not.toContain('A member');
        expect(text()).not.toContain(PHONE_WIDE);
    });

    it('another member\'s profile still opens on the name the door passed', async () => {
        nav.params = { publicKey: ROSA, callsign: 'Rosa from the list' };
        node.online = false;
        await render(createElement(PublicProfileScreen));
        expect(shownName()).toBe('Rosa from the list');
    });
});
